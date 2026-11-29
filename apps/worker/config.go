package main

import (
	"errors"
	"os"
)

// The same fallback sender as the API's mailer.
const defaultFrom = "KarmaCircle <onboarding@resend.dev>"

type config struct {
	databaseURL string
	addr        string
	wakeSecret  string
	// production is the only mode in which real email is sent, as in the API.
	production bool
	resendKey  string
	from       string
}

func loadConfig() (config, error) {
	cfg := config{
		databaseURL: os.Getenv("DATABASE_URL"),
		wakeSecret:  os.Getenv("WORKER_WAKE_SECRET"),
		production:  os.Getenv("APP_ENV") == "production",
		resendKey:   os.Getenv("RESEND_API_KEY"),
		from:        os.Getenv("RESEND_FROM_EMAIL"),
	}
	if cfg.from == "" {
		cfg.from = defaultFrom
	}

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	cfg.addr = ":" + port

	if cfg.databaseURL == "" {
		return cfg, errors.New("DATABASE_URL is required")
	}
	if cfg.production && cfg.resendKey == "" {
		return cfg, errors.New("RESEND_API_KEY is required when APP_ENV=production")
	}
	if cfg.wakeSecret == "" {
		if cfg.production {
			return cfg, errors.New("WORKER_WAKE_SECRET is required when APP_ENV=production")
		}
		// With no secret, only this computer may reach the worker.
		cfg.addr = "127.0.0.1:" + port
	}
	return cfg, nil
}
