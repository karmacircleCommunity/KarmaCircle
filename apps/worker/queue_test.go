package main

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"
)

func TestClaim(t *testing.T) {
	pool := testPool(t)
	q := queue{pool}
	ctx := t.Context()

	if j, err := q.claim(ctx); err != nil || j != nil {
		t.Fatalf("claim on an empty queue = %v, %v", j, err)
	}

	newer := addJob(t, pool, -time.Minute)
	older := addJob(t, pool, -time.Hour)
	addJob(t, pool, time.Hour)
	exec(t, pool, `INSERT INTO jobs (kind, status) VALUES ('email', 'done'), ('email', 'dead')`)

	first := mustClaim(t, q)
	if first.ID != older || first.Attempts != 1 || first.MaxAttempts != 5 || first.Kind != "email" {
		t.Errorf("first claim = %+v, want job %d on attempt 1", first, older)
	}
	if got := readJob(t, pool, older); !near(got.dueIn, lease) {
		t.Errorf("claimed job due in %s, want the %s lease", got.dueIn, lease)
	}
	if second := mustClaim(t, q); second.ID != newer {
		t.Errorf("second claim = job %d, want %d", second.ID, newer)
	}
	if j, err := q.claim(ctx); err != nil || j != nil {
		t.Errorf("claim = %v, %v: only future and finished jobs are left", j, err)
	}
}

// A row another worker is holding is passed over, not waited for.
func TestClaimSkipsLockedRows(t *testing.T) {
	pool := testPool(t)
	locked := addJob(t, pool, -time.Hour)
	free := addJob(t, pool, -time.Minute)

	tx, err := pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	if _, err := tx.Exec(t.Context(), `SELECT 1 FROM jobs WHERE id = $1 FOR UPDATE`, locked); err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	j, err := queue{pool}.claim(ctx)
	if err != nil {
		t.Fatalf("claim waited on a locked row: %v", err)
	}
	if j == nil || j.ID != free {
		t.Errorf("claim = %+v, want job %d", j, free)
	}
}

func TestConcurrentClaimsNeverShareAJob(t *testing.T) {
	pool := testPool(t)
	q := queue{pool}
	const total = 200
	exec(t, pool, `INSERT INTO jobs (kind) SELECT 'email' FROM generate_series(1, $1)`, total)

	var mu sync.Mutex
	claims := map[int64]int{}
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			for {
				j, err := q.claim(context.Background())
				if err != nil {
					t.Error(err)
					return
				}
				if j == nil {
					return
				}
				mu.Lock()
				claims[j.ID]++
				mu.Unlock()
			}
		})
	}
	wg.Wait()

	if len(claims) != total {
		t.Errorf("%d jobs claimed, want %d", len(claims), total)
	}
	for id, times := range claims {
		if times != 1 {
			t.Errorf("job %d claimed %d times", id, times)
		}
	}
}

// A worker that dies mid-job leaves the job to the next one once the lease ends,
// and if it comes back it cannot overwrite the newer claim.
func TestExpiredLeaseIsReclaimedAndFenced(t *testing.T) {
	pool := testPool(t)
	q := queue{pool}
	ctx := t.Context()
	id := addJob(t, pool, 0)

	stale := mustClaim(t, q)
	exec(t, pool, `UPDATE jobs SET run_at = now() WHERE id = $1`, id)
	current := mustClaim(t, q)
	if current.ID != id || current.Attempts != 2 {
		t.Fatalf("reclaim = %+v, want job %d on attempt 2", current, id)
	}

	boom := errors.New("boom")
	writes := map[string]func() error{
		"complete": func() error { return q.complete(ctx, stale) },
		"retry":    func() error { return q.retry(ctx, stale, boom, time.Hour) },
		"postpone": func() error { return q.postpone(ctx, stale, time.Now().Add(time.Hour)) },
		"kill":     func() error { return q.kill(ctx, stale, boom) },
	}
	for name, write := range writes {
		if err := write(); err != nil {
			t.Fatal(err)
		}
		got := readJob(t, pool, id)
		if got.status != "queued" || got.attempts != 2 || got.lastError != "" || !near(got.dueIn, lease) {
			t.Errorf("a stale %s changed the job: %+v", name, got)
		}
	}

	if err := q.complete(ctx, current); err != nil {
		t.Fatal(err)
	}
	if got := readJob(t, pool, id); got.status != "done" || !got.finished {
		t.Errorf("job = %+v, want done", got)
	}
}

func TestEmailsSentToday(t *testing.T) {
	pool := testPool(t)
	exec(t, pool, `
		INSERT INTO jobs (kind, status, finished_at, payload) VALUES
			('email', 'done', now(), '{"messages":[{},{},{}]}'),
			('email', 'done', date_trunc('day', now(), 'UTC'), '{"messages":[{},{}]}'),
			('email', 'done', date_trunc('day', now(), 'UTC') - interval '1 second', '{"messages":[{}]}'),
			('email', 'dead', now(), '{"messages":[{}]}'),
			('email', 'queued', NULL, '{"messages":[{}]}'),
			('analytics_rollup', 'done', now(), '{}')`)

	got, err := queue{pool}.emailsSentToday(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if got != 5 {
		t.Errorf("sent today = %d, want 5", got)
	}
}

func TestUntilNext(t *testing.T) {
	pool := testPool(t)
	q := queue{pool}
	ctx := t.Context()

	if _, ok, err := q.untilNext(ctx); err != nil || ok {
		t.Fatalf("empty queue: ok = %v, err = %v", ok, err)
	}
	addJob(t, pool, time.Hour)
	if wait, ok, err := q.untilNext(ctx); err != nil || !ok || !near(wait, time.Hour) {
		t.Errorf("wait = %s, %v, %v, want about an hour", wait, ok, err)
	}
	addJob(t, pool, -time.Hour)
	if wait, ok, err := q.untilNext(ctx); err != nil || !ok || wait != time.Second {
		t.Errorf("wait = %s, %v, %v, want the one second floor", wait, ok, err)
	}
}

func TestScheduleRollup(t *testing.T) {
	pool := testPool(t)
	q := queue{pool}
	slot := func() time.Time { return time.Now().UTC().Truncate(10 * time.Minute) }

	before := slot()
	for range 3 {
		if err := q.scheduleRollup(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	if slot() != before {
		t.Skip("a ten minute slot turned over during the test")
	}
	if n := count(t, pool, `SELECT count(*) FROM jobs WHERE kind = 'analytics_rollup'`); n != 1 {
		t.Errorf("%d rollups queued, want 1", n)
	}
}

func TestScheduleRollupClearsOldJobs(t *testing.T) {
	pool := testPool(t)
	exec(t, pool, `
		INSERT INTO jobs (kind, status, finished_at, last_error) VALUES
			('email', 'done', now() - interval '8 days', 'drop'),
			('email', 'done', now() - interval '6 days', 'keep'),
			('email', 'dead', now() - interval '31 days', 'drop'),
			('email', 'dead', now() - interval '29 days', 'keep'),
			('email', 'queued', NULL, 'keep')`)

	if err := (queue{pool}).scheduleRollup(t.Context()); err != nil {
		t.Fatal(err)
	}
	if n := count(t, pool, `SELECT count(*) FROM jobs WHERE last_error = 'drop'`); n != 0 {
		t.Errorf("%d old jobs were kept", n)
	}
	if n := count(t, pool, `SELECT count(*) FROM jobs WHERE last_error = 'keep'`); n != 3 {
		t.Errorf("%d of 3 jobs that should stay are left", n)
	}
}
