package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const testDatabaseVar = "WORKER_TEST_DATABASE_URL"

// testPool creates a throwaway database from the API's migrations and drops it
// when the test ends. WORKER_TEST_DATABASE_URL names any database on a local
// server whose user may create databases. Without it the test is skipped,
// except in CI, where that would hide a missing setting.
func testPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	url := os.Getenv(testDatabaseVar)
	if url == "" {
		if os.Getenv("CI") != "" {
			t.Fatalf("%s is not set", testDatabaseVar)
		}
		t.Skipf("%s is not set", testDatabaseVar)
	}

	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		// The error can quote the address, which may hold a password.
		t.Fatalf("%s is not a valid connection string", testDatabaseVar)
	}
	hosts := []string{cfg.ConnConfig.Host}
	for _, fallback := range cfg.ConnConfig.Fallbacks {
		hosts = append(hosts, fallback.Host)
	}
	for _, host := range hosts {
		if host != "localhost" && host != "127.0.0.1" && host != "::1" && !strings.HasPrefix(host, "/") {
			t.Fatalf("%s must point at this computer: these tests create and drop databases", testDatabaseVar)
		}
	}

	ctx := context.Background()
	admin, err := pgx.ConnectConfig(ctx, cfg.ConnConfig.Copy())
	if err != nil {
		t.Fatal(err)
	}
	name := fmt.Sprintf("karmacircle_worker_test_%d", time.Now().UnixNano())
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := admin.Exec(ctx, "DROP DATABASE "+name+" WITH (FORCE)"); err != nil {
			t.Error(err)
		}
		admin.Close(ctx)
	})

	cfg.ConnConfig.Database = name
	// A zone far from UTC, so code that leans on the session's zone shows up.
	cfg.ConnConfig.RuntimeParams["timezone"] = "Asia/Kolkata"
	cfg.MaxConns = 10
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	// Cleanups run last first: the pool closes before the database is dropped.
	t.Cleanup(pool.Close)

	files, err := filepath.Glob("../api/migrations/*.sql")
	if err != nil || len(files) == 0 {
		t.Fatalf("no migrations found: %v", err)
	}
	for _, file := range files {
		sql, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, string(sql)); err != nil {
			t.Fatalf("%s: %v", file, err)
		}
	}
	return pool
}

func exec(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatal(err)
	}
}

func count(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) int {
	t.Helper()
	var n int
	if err := pool.QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// addJob queues an email job due the given time from now.
func addJob(t *testing.T, pool *pgxpool.Pool, due time.Duration) int64 {
	t.Helper()
	var id int64
	err := pool.QueryRow(context.Background(), `
		INSERT INTO jobs (kind, payload, run_at)
		VALUES ('email', $1, now() + make_interval(secs => $2))
		RETURNING id`,
		emailJob(0, 1).Payload, due.Seconds(),
	).Scan(&id)
	if err != nil {
		t.Fatal(err)
	}
	return id
}

type storedJob struct {
	status    string
	attempts  int
	dueIn     time.Duration
	lastError string
	finished  bool
	payload   json.RawMessage
}

func readJob(t *testing.T, pool *pgxpool.Pool, id int64) storedJob {
	t.Helper()
	var j storedJob
	var seconds float64
	err := pool.QueryRow(context.Background(), `
		SELECT status, attempts, EXTRACT(EPOCH FROM run_at - now())::float8,
			COALESCE(last_error, ''), finished_at IS NOT NULL, payload
		FROM jobs WHERE id = $1`, id,
	).Scan(&j.status, &j.attempts, &seconds, &j.lastError, &j.finished, &j.payload)
	if err != nil {
		t.Fatal(err)
	}
	j.dueIn = time.Duration(seconds * float64(time.Second))
	return j
}

func mustClaim(t *testing.T, q queue) *job {
	t.Helper()
	j, err := q.claim(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if j == nil {
		t.Fatal("no job was claimed")
	}
	return j
}

// near reports whether got is within a few seconds of want.
func near(got, want time.Duration) bool {
	return (got - want).Abs() < 5*time.Second
}
