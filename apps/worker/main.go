// Command worker runs KarmaCircle's background jobs from a PostgreSQL queue:
// it sends the emails the API queues and rolls profile views up by day.
package main

import (
	"context"
	"crypto/subtle"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/getsentry/sentry-go"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	if err := run(); err != nil {
		slog.Error("worker stopped", "error", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := loadConfig()
	if err != nil {
		return err
	}

	if cfg.sentryDSN != "" {
		if err := sentry.Init(sentry.ClientOptions{
			Dsn:         cfg.sentryDSN,
			Environment: cfg.environment,
		}); err != nil {
			return err
		}
		defer sentry.Flush(5 * time.Second)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	poolConfig, err := pgxpool.ParseConfig(cfg.databaseURL)
	if err != nil {
		return err
	}
	// One connection per job slot and one for the loop itself.
	poolConfig.MaxConns = concurrency + 1
	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		return err
	}
	defer pool.Close()

	store := queue{pool}
	jobs := newRunner(store, map[string]handler{
		"email":            newMailer(cfg, store.emailsSentToday).handle,
		"analytics_rollup": rollupViews(pool),
	})

	server := &http.Server{
		Addr:              cfg.addr,
		Handler:           routes(cfg.wakeSecret, jobs.signal),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       time.Minute,
		MaxHeaderBytes:    8 << 10,
	}
	serverErr := make(chan error, 1)
	go func() {
		serverErr <- server.ListenAndServe()
		stop()
	}()

	slog.Info("worker started", "addr", cfg.addr, "sendsEmail", cfg.production)
	jobs.run(ctx)

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		return err
	}
	if err := <-serverErr; !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

// routes serves the health check and the wake call. The API calls /wake after
// it queues a job, and a scheduled call to it is the safety net; both also wake
// a host that sleeps when idle. Neither route waits for any job.
func routes(wakeSecret string, wake func()) http.Handler {
	mux := http.NewServeMux()

	// No database query here, so health checks do not keep the database awake.
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})

	mux.HandleFunc("POST /wake", func(w http.ResponseWriter, r *http.Request) {
		want := "Bearer " + wakeSecret
		got := r.Header.Get("Authorization")
		if wakeSecret != "" && subtle.ConstantTimeCompare([]byte(got), []byte(want)) != 1 {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		// The call carries nothing, so a body is refused unread.
		if r.ContentLength != 0 {
			w.WriteHeader(http.StatusRequestEntityTooLarge)
			return
		}
		wake()
		w.WriteHeader(http.StatusAccepted)
	})

	return mux
}
