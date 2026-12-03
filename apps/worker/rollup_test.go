package main

import (
	"context"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

// views returns "views/demo views" for each day of the test organization.
func views(t *testing.T, pool *pgxpool.Pool) map[string]string {
	t.Helper()
	rows, err := pool.Query(context.Background(), `
		SELECT day::text, views || '/' || demo_views
		FROM organization_view_daily WHERE organization_handle = 'test-org'`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	got := map[string]string{}
	for rows.Next() {
		var day, totals string
		if err := rows.Scan(&day, &totals); err != nil {
			t.Fatal(err)
		}
		got[day] = totals
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return got
}

func addView(t *testing.T, pool *pgxpool.Pool, at string, demo bool) {
	t.Helper()
	exec(t, pool, `
		INSERT INTO organization_analytics_events (organization_handle, event_type, is_demo, occurred_at)
		VALUES ('test-org', 'profile_view', $1, $2::text::timestamptz)`, demo, at)
}

func TestRollupViews(t *testing.T) {
	pool := testPool(t)
	exec(t, pool, `
		INSERT INTO users (user_name, email, password)
		VALUES ('test-owner', 'owner@example.com', 'not-a-real-hash')`)
	exec(t, pool, `
		INSERT INTO organizations (handle, name, owner_email)
		VALUES ('test-org', 'Test', 'owner@example.com')`)
	rollup := rollupViews(pool)
	run := func() {
		t.Helper()
		if err := rollup(t.Context(), &job{ID: 1}); err != nil {
			t.Fatal(err)
		}
	}
	check := func(want map[string]string) {
		t.Helper()
		got := views(t, pool)
		if len(got) != len(want) {
			t.Fatalf("rows = %v, want %v", got, want)
		}
		for day, totals := range want {
			if got[day] != totals {
				t.Errorf("%s = %q, want %q", day, got[day], totals)
			}
		}
	}

	run()
	check(map[string]string{})

	// Either side of midnight UTC, which is mid-morning in the session's zone.
	addView(t, pool, "2026-03-01T00:00:00Z", false)
	addView(t, pool, "2026-03-01T23:59:59Z", true)
	addView(t, pool, "2026-03-02T00:00:00Z", false)
	addView(t, pool, "2026-03-05T12:00:00Z", false)
	run()
	want := map[string]string{"2026-03-01": "2/1", "2026-03-02": "1/0", "2026-03-05": "1/0"}
	check(want)

	run()
	check(want)

	// A late view the day before the newest row is picked up. One from before
	// that is not: the documented limit of recounting.
	addView(t, pool, "2026-03-05T13:00:00Z", false)
	addView(t, pool, "2026-03-04T00:00:00Z", false)
	addView(t, pool, "2026-03-02T12:00:00Z", false)
	run()
	check(map[string]string{"2026-03-01": "2/1", "2026-03-02": "1/0", "2026-03-04": "1/0", "2026-03-05": "2/0"})
}
