package main

import (
	"fmt"
	"time"

	"github.com/getsentry/sentry-go"
)

// reportDeadJob sends a dead job to Sentry, which emails an alert. It does
// nothing when SENTRY_DSN is not set, because sentry.Init was never called.
// The report carries the job's id and kind, never its payload, which holds
// email addresses.
func reportDeadJob(j *job, err error) {
	sentry.WithScope(func(scope *sentry.Scope) {
		scope.SetLevel(sentry.LevelError)
		scope.SetTag("job_kind", j.Kind)
		scope.SetContext("job", sentry.Context{
			"id":           fmt.Sprint(j.ID),
			"attempts":     j.Attempts,
			"max_attempts": j.MaxAttempts,
		})
		// One Sentry issue per job kind, not one per job.
		scope.SetFingerprint([]string{"dead-job", j.Kind})
		sentry.CaptureException(fmt.Errorf("job %s dead: %w", j.Kind, err))
	})
	// The host can sleep right after the queue empties, so send it now.
	sentry.Flush(2 * time.Second)
}
