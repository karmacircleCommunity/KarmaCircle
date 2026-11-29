package main

import (
	"context"
	"log/slog"

	"github.com/jackc/pgx/v5/pgxpool"
)

// rollupViews adds profile views up into one row per organization per UTC day.
// It recounts from the day before the newest row onwards (everything, the first
// time) and overwrites what it finds, so running it twice changes nothing and a
// gap while the worker slept is filled by the next run.
func rollupViews(pool *pgxpool.Pool) handler {
	return func(ctx context.Context, j *job) error {
		tag, err := pool.Exec(ctx, `
			WITH since AS (
				SELECT COALESCE(max(day) - 1, DATE '1970-01-01')::timestamp
					AT TIME ZONE 'UTC' AS start
				FROM organization_view_daily
			)
			INSERT INTO organization_view_daily (organization_handle, day, views, demo_views)
			SELECT organization_handle,
				(occurred_at AT TIME ZONE 'UTC')::date,
				count(*),
				count(*) FILTER (WHERE is_demo)
			FROM organization_analytics_events
			WHERE event_type = 'profile_view'
				AND occurred_at >= (SELECT start FROM since)
			GROUP BY 1, 2
			ON CONFLICT (organization_handle, day)
			DO UPDATE SET views = EXCLUDED.views, demo_views = EXCLUDED.demo_views`)
		if err != nil {
			return err
		}
		slog.Info("profile views rolled up", "job", j.ID, "rows", tag.RowsAffected())
		return nil
	}
}
