package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"
)

const (
	// concurrency is how many jobs run at once. Email stays paced whatever the
	// number (see mailer).
	concurrency = 2
	// errorPause is the wait before trying again when the database fails.
	errorPause = 30 * time.Second
)

// permanentError marks a failure that no retry can fix.
type permanentError struct{ err error }

func (e permanentError) Error() string { return e.err.Error() }
func (e permanentError) Unwrap() error { return e.err }

// deferredError means the job did not run and is not at fault: it waits until
// the given time without using up an attempt.
type deferredError struct{ until time.Time }

func (e deferredError) Error() string {
	return "deferred until " + e.until.Format(time.RFC3339)
}

type handler func(ctx context.Context, j *job) error

type runner struct {
	queue    queue
	handlers map[string]handler
	// wake holds at most one pending signal; one is enough, because a drain
	// takes every due job.
	wake     chan struct{}
	schedule chan struct{}
}

func newRunner(q queue, handlers map[string]handler) *runner {
	return &runner{
		queue:    q,
		handlers: handlers,
		wake:     make(chan struct{}, 1),
		schedule: make(chan struct{}, 1),
	}
}

// signal asks the loop to schedule the periodic work and drain the queue. It
// never blocks.
func (r *runner) signal() {
	for _, ch := range []chan struct{}{r.schedule, r.wake} {
		select {
		case ch <- struct{}{}:
		default:
		}
	}
}

// run drains the queue, then sleeps until it is signalled or the next job is
// due. It never polls an idle queue, so a database that scales to zero is left
// asleep.
func (r *runner) run(ctx context.Context) {
	r.signal()
	var due <-chan time.Time
	for {
		select {
		case <-ctx.Done():
			return
		case <-r.wake:
		case <-due:
		}

		select {
		case <-r.schedule:
			if err := r.queue.scheduleRollup(ctx); err != nil {
				slog.Error("schedule rollup", "error", err)
			}
		default:
		}

		r.drain(ctx)
		if ctx.Err() != nil {
			return
		}

		due = nil
		wait, ok, err := r.queue.untilNext(ctx)
		switch {
		case err != nil:
			slog.Error("find next job", "error", err)
			due = time.After(errorPause)
		case ok:
			due = time.After(wait)
		}
	}
}

// drain runs due jobs until none is left.
func (r *runner) drain(ctx context.Context) {
	var wg sync.WaitGroup
	for range concurrency {
		wg.Go(func() {
			for ctx.Err() == nil {
				j, err := r.queue.claim(ctx)
				if err != nil {
					slog.Error("claim job", "error", err)
					return
				}
				if j == nil {
					return
				}
				// A shutdown lets the job in hand finish and be recorded.
				r.process(context.WithoutCancel(ctx), j)
			}
		})
	}
	wg.Wait()
}

func (r *runner) process(ctx context.Context, j *job) {
	log := slog.With("job", j.ID, "kind", j.Kind, "attempt", j.Attempts)

	var err error
	switch handle, known := r.handlers[j.Kind]; {
	case j.Attempts > j.MaxAttempts:
		// Only reachable when the process died during the last attempt.
		err = permanentError{errors.New("lease expired on the last attempt")}
	case !known:
		err = permanentError{fmt.Errorf("unknown job kind %q", j.Kind)}
	default:
		jobCtx, cancel := context.WithTimeout(ctx, jobTimeout)
		err = handle(jobCtx, j)
		cancel()
	}

	var saveErr error
	var permanent permanentError
	var deferred deferredError
	switch {
	case err == nil:
		log.Info("job done")
		saveErr = r.queue.complete(ctx, j)
	case errors.As(err, &deferred):
		log.Warn("job deferred: daily email cap reached", "until", deferred.until)
		saveErr = r.queue.postpone(ctx, j, deferred.until)
	case errors.As(err, &permanent) || j.Attempts >= j.MaxAttempts:
		log.Error("job dead", "error", err)
		reportDeadJob(j, err)
		saveErr = r.queue.kill(ctx, j, err)
	default:
		delay := backoff(j.Attempts)
		log.Warn("job will retry", "error", err, "in", delay)
		saveErr = r.queue.retry(ctx, j, err, delay)
	}
	if saveErr != nil {
		// The lease runs out and the job is claimed again.
		log.Error("save job result", "error", saveErr)
	}
}

// backoff waits 30s, 2m, 8m, then 32m after attempts one to four.
func backoff(attempts int) time.Duration {
	return 30 * time.Second << (2 * (min(attempts, 6) - 1))
}
