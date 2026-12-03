package main

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"
)

func TestBackoff(t *testing.T) {
	for attempts, want := range map[int]time.Duration{
		1: 30 * time.Second,
		2: 2 * time.Minute,
		3: 8 * time.Minute,
		4: 32 * time.Minute,
	} {
		if got := backoff(attempts); got != want {
			t.Errorf("backoff(%d) = %s, want %s", attempts, got, want)
		}
	}
	if backoff(100) != backoff(6) {
		t.Error("backoff must stop growing")
	}
}

func TestSignalNeverBlocks(t *testing.T) {
	r := newRunner(queue{}, nil)
	done := make(chan struct{})
	go func() {
		for range 100 {
			r.signal()
		}
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("signal blocked with nobody listening")
	}
}

func TestProcess(t *testing.T) {
	boom := errors.New("boom")
	later := time.Now().Add(3 * time.Hour)
	tests := []struct {
		name string
		// attempts already used before this claim
		used     int
		result   error
		status   string
		attempts int
		dueIn    time.Duration // checked when the job stays queued
		error    string
		finished bool
	}{
		{name: "success", status: "done", attempts: 1, finished: true},
		{name: "first failure", result: boom, status: "queued", attempts: 1, dueIn: 30 * time.Second, error: "boom"},
		{name: "second failure", used: 1, result: boom, status: "queued", attempts: 2, dueIn: 2 * time.Minute, error: "boom"},
		{name: "fourth failure", used: 3, result: boom, status: "queued", attempts: 4, dueIn: 32 * time.Minute, error: "boom"},
		{name: "fifth failure", used: 4, result: boom, status: "dead", attempts: 5, error: "boom", finished: true},
		{name: "permanent failure", result: permanentError{boom}, status: "dead", attempts: 1, error: "boom", finished: true},
		{name: "deferred", used: 2, result: deferredError{later}, status: "queued", attempts: 2, dueIn: 3 * time.Hour},
	}
	pool := testPool(t)
	q := queue{pool}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			exec(t, pool, `DELETE FROM jobs`)
			id := addJob(t, pool, 0)
			exec(t, pool, `UPDATE jobs SET attempts = $1`, tt.used)
			r := newRunner(q, map[string]handler{
				"email": func(context.Context, *job) error { return tt.result },
			})

			r.process(t.Context(), mustClaim(t, q))

			got := readJob(t, pool, id)
			if got.status != tt.status || got.attempts != tt.attempts ||
				got.lastError != tt.error || got.finished != tt.finished {
				t.Errorf("job = %+v", got)
			}
			if tt.status == "queued" && !near(got.dueIn, tt.dueIn) {
				t.Errorf("due in %s, want %s", got.dueIn, tt.dueIn)
			}
		})
	}
}

func TestProcessGivesUpWithoutRunning(t *testing.T) {
	pool := testPool(t)
	q := queue{pool}
	neverRuns := map[string]handler{
		"email": func(context.Context, *job) error {
			t.Error("the handler ran")
			return nil
		},
	}

	t.Run("lease expired on the last attempt", func(t *testing.T) {
		id := addJob(t, pool, 0)
		exec(t, pool, `UPDATE jobs SET attempts = max_attempts WHERE id = $1`, id)

		newRunner(q, neverRuns).process(t.Context(), mustClaim(t, q))

		if got := readJob(t, pool, id); got.status != "dead" {
			t.Errorf("job = %+v, want dead", got)
		}
	})

	t.Run("unknown kind", func(t *testing.T) {
		exec(t, pool, `DELETE FROM jobs`)
		exec(t, pool, `INSERT INTO jobs (kind) VALUES ('analytics_rollup')`)
		claimed := mustClaim(t, q)

		newRunner(q, neverRuns).process(t.Context(), claimed)

		if got := readJob(t, pool, claimed.ID); got.status != "dead" {
			t.Errorf("job = %+v, want dead", got)
		}
	})
}

func succeed(context.Context, *job) error { return nil }

// start runs the loop until the returned stop is called, which waits for it.
func start(t *testing.T, r *runner) (cancel context.CancelFunc, stopped <-chan struct{}) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		r.run(ctx)
		close(done)
	}()
	t.Cleanup(func() {
		cancel()
		<-done
	})
	return cancel, done
}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for deadline := time.Now().Add(10 * time.Second); time.Now().Before(deadline); {
		if ok() {
			return
		}
		<-time.After(20 * time.Millisecond)
	}
	t.Fatalf("timed out waiting until %s", what)
}

func TestRunDrainsAndWakesForLaterJobs(t *testing.T) {
	pool := testPool(t)
	for range 5 {
		addJob(t, pool, 0)
	}
	addJob(t, pool, 1500*time.Millisecond)

	start(t, newRunner(queue{pool}, map[string]handler{"email": succeed, "analytics_rollup": succeed}))

	eventually(t, "every job is done, the delayed one included", func() bool {
		return count(t, pool, `SELECT count(*) FROM jobs WHERE kind = 'email' AND status = 'done'`) == 6
	})
}

// A shutdown lets the jobs in hand finish and be recorded, and starts no more.
func TestShutdownFinishesJobsInHand(t *testing.T) {
	pool := testPool(t)
	for range concurrency + 1 {
		addJob(t, pool, 0)
	}
	started := make(chan struct{}, concurrency+1)
	release := make(chan struct{})
	var cancelled atomic.Bool
	r := newRunner(queue{pool}, map[string]handler{
		"email": func(ctx context.Context, _ *job) error {
			started <- struct{}{}
			<-release
			if ctx.Err() != nil {
				cancelled.Store(true)
			}
			return nil
		},
		"analytics_rollup": succeed,
	})
	// The rollup the loop queues for itself must not take a job slot first.
	exec(t, pool, `
		INSERT INTO jobs (kind, status, finished_at, dedupe_key)
		VALUES ('analytics_rollup', 'done', now(), $1)`,
		"analytics_rollup:"+time.Now().UTC().Truncate(10*time.Minute).Format(time.RFC3339))

	cancel, stopped := start(t, r)
	for range concurrency {
		select {
		case <-started:
		case <-time.After(10 * time.Second):
			t.Fatal("the jobs did not start")
		}
	}
	cancel()
	close(release)
	select {
	case <-stopped:
	case <-time.After(10 * time.Second):
		t.Fatal("the loop did not stop")
	}

	if cancelled.Load() {
		t.Error("shutdown cancelled a job in hand")
	}
	if n := count(t, pool, `SELECT count(*) FROM jobs WHERE kind = 'email' AND status = 'done'`); n != concurrency {
		t.Errorf("%d jobs recorded as done, want %d", n, concurrency)
	}
	if n := count(t, pool, `SELECT count(*) FROM jobs WHERE kind = 'email' AND status = 'queued' AND attempts = 0`); n != 1 {
		t.Errorf("%d jobs left untouched, want 1", n)
	}
}

// The whole path: a send fails, the retry succeeds under the same key.
func TestEmailRetriedToSuccess(t *testing.T) {
	pool := testPool(t)
	q := queue{pool}
	id := addJob(t, pool, 0)
	resend := &fakeResend{statuses: []int{500, 200}}
	r := newRunner(q, map[string]handler{"email": testMailer(resend, 80, q.emailsSentToday).handle})

	r.drain(t.Context())
	if got := readJob(t, pool, id); got.status != "queued" || got.attempts != 1 {
		t.Fatalf("after a failed send: %+v", got)
	}
	exec(t, pool, `UPDATE jobs SET run_at = now()`)
	r.drain(t.Context())

	if got := readJob(t, pool, id); got.status != "done" || got.attempts != 2 || got.lastError != "" {
		t.Errorf("after the retry: %+v", got)
	}
	if resend.calls() != 2 || resend.requests[0].Header.Get("Idempotency-Key") != resend.requests[1].Header.Get("Idempotency-Key") {
		t.Errorf("calls = %d, want two under one key", resend.calls())
	}
	if sent, err := q.emailsSentToday(t.Context()); err != nil || sent != 1 {
		t.Errorf("sent today = %d, %v, want 1", sent, err)
	}
}
