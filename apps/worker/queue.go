package main

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	// lease is how long a claimed job stays hidden from other claims. If the
	// process dies mid-job, the job becomes due again once the lease runs out.
	// It must stay longer than jobTimeout.
	lease      = 2 * time.Minute
	jobTimeout = time.Minute

	// retention is how long finished jobs are kept. Their payloads hold email
	// addresses, so they do not stay for ever.
	retention = 7 * 24 * time.Hour
	// deadRetention is how long failed jobs are kept to be looked at.
	deadRetention = 30 * 24 * time.Hour
)

type job struct {
	ID          int64
	Kind        string
	Payload     json.RawMessage
	Attempts    int
	MaxAttempts int
}

type queue struct {
	pool *pgxpool.Pool
}

// claim takes the oldest due job, or returns nil when none is due. SKIP LOCKED
// lets any number of workers claim at once without waiting on each other or
// taking the same row. The row lock lasts only for this statement; afterwards
// the pushed-forward run_at is what keeps the job to its claimer, so no
// transaction stays open while an email is sent.
func (q queue) claim(ctx context.Context) (*job, error) {
	var j job
	err := q.pool.QueryRow(ctx, `
		UPDATE jobs
		SET attempts = attempts + 1, run_at = now() + make_interval(secs => $1)
		WHERE id = (
			SELECT id FROM jobs
			WHERE status = 'queued' AND run_at <= now()
			ORDER BY run_at, id
			FOR UPDATE SKIP LOCKED
			LIMIT 1
		)
		RETURNING id, kind, payload, attempts, max_attempts`,
		lease.Seconds(),
	).Scan(&j.ID, &j.Kind, &j.Payload, &j.Attempts, &j.MaxAttempts)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &j, nil
}

// The three writes below match on attempts as well as id. A worker that
// overran its lease therefore cannot overwrite the result of a newer claim.

func (q queue) complete(ctx context.Context, j *job) error {
	_, err := q.pool.Exec(ctx, `
		UPDATE jobs SET status = 'done', finished_at = now(), last_error = NULL
		WHERE id = $1 AND attempts = $2 AND status = 'queued'`,
		j.ID, j.Attempts)
	return err
}

func (q queue) retry(ctx context.Context, j *job, cause error, delay time.Duration) error {
	_, err := q.pool.Exec(ctx, `
		UPDATE jobs SET run_at = now() + make_interval(secs => $3), last_error = $4
		WHERE id = $1 AND attempts = $2 AND status = 'queued'`,
		j.ID, j.Attempts, delay.Seconds(), cause.Error())
	return err
}

// postpone moves a job to a later time and gives back the attempt the claim
// took.
func (q queue) postpone(ctx context.Context, j *job, until time.Time) error {
	_, err := q.pool.Exec(ctx, `
		UPDATE jobs SET attempts = attempts - 1, run_at = $3
		WHERE id = $1 AND attempts = $2 AND status = 'queued'`,
		j.ID, j.Attempts, until)
	return err
}

// emailsSentToday counts the emails in the jobs finished since midnight UTC.
func (q queue) emailsSentToday(ctx context.Context) (int, error) {
	var total int
	err := q.pool.QueryRow(ctx, `
		SELECT COALESCE(sum(jsonb_array_length(payload->'messages')), 0)::int
		FROM jobs
		WHERE kind = 'email' AND status = 'done'
			AND finished_at >= date_trunc('day', now(), 'UTC')`,
	).Scan(&total)
	return total, err
}

// kill parks a job as dead. It stays in the table for a month to be looked at; setting
// status back to 'queued' and attempts to 0 runs it again.
func (q queue) kill(ctx context.Context, j *job, cause error) error {
	_, err := q.pool.Exec(ctx, `
		UPDATE jobs SET status = 'dead', finished_at = now(), last_error = $3
		WHERE id = $1 AND attempts = $2 AND status = 'queued'`,
		j.ID, j.Attempts, cause.Error())
	return err
}

// untilNext reports how long until the next queued job is due. ok is false
// when nothing is queued.
func (q queue) untilNext(ctx context.Context) (wait time.Duration, ok bool, err error) {
	var seconds *float64
	err = q.pool.QueryRow(ctx, `
		SELECT EXTRACT(EPOCH FROM min(run_at) - now())::float8
		FROM jobs WHERE status = 'queued'`,
	).Scan(&seconds)
	if err != nil || seconds == nil {
		return 0, false, err
	}
	// The floor stops a busy loop if another worker holds a due row's lock.
	return max(time.Duration(*seconds*float64(time.Second)), time.Second), true, nil
}

// scheduleRollup queues an analytics rollup, at most one per ten minutes however
// often it is called, and clears out old finished jobs.
func (q queue) scheduleRollup(ctx context.Context) error {
	slot := time.Now().UTC().Truncate(10 * time.Minute).Format(time.RFC3339)
	if _, err := q.pool.Exec(ctx, `
		INSERT INTO jobs (kind, dedupe_key) VALUES ('analytics_rollup', $1)
		ON CONFLICT (dedupe_key) DO NOTHING`,
		"analytics_rollup:"+slot,
	); err != nil {
		return err
	}
	_, err := q.pool.Exec(ctx, `
		DELETE FROM jobs
		WHERE (status = 'done' AND finished_at < now() - make_interval(secs => $1))
			OR (status = 'dead' AND finished_at < now() - make_interval(secs => $2))`,
		retention.Seconds(), deadRetention.Seconds())
	return err
}
