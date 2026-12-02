package main

import (
	"errors"
	"os"
	"strconv"
)

// The same fallback sender as the API's mailer.
const defaultFrom = "KarmaCircle <onboarding@resend.dev>"

// defaultDailyCap leaves room under Resend's free limit of 100 emails a day
// (3,000 a month) for the password resets the API sends itself.
const defaultDailyCap = 80

type config struct {
	databaseURL string
	addr        string
	wakeSecret  string
	// production is the only mode in which real email is sent, as in the API.
	production bool
	resendKey  string
	from       string
	// dailyCap is the most emails sent in one UTC day.
	dailyCap int
	// sentryDSN turns on error reporting: every dead job is sent to Sentry,
	// which emails an alert. Empty means no reporting, as in development.
	sentryDSN string
	// environment labels Sentry reports, such as "production" or "development".
	environment string
}

func loadConfig() (config, error) {
	cfg := config{
		databaseURL: os.Getenv("DATABASE_URL"),
		wakeSecret:  os.Getenv("WORKER_WAKE_SECRET"),
		production:  os.Getenv("APP_ENV") == "production",
		resendKey:   os.Getenv("RESEND_API_KEY"),
		from:        os.Getenv("RESEND_FROM_EMAIL"),
		sentryDSN:   os.Getenv("SENTRY_DSN"),
		environment: os.Getenv("APP_ENV"),
	}
	if cfg.environment == "" {
		cfg.environment = "development"
	}
	if cfg.from == "" {
		cfg.from = defaultFrom
	}
	cfg.dailyCap = defaultDailyCap
	if raw := os.Getenv("EMAIL_DAILY_CAP"); raw != "" {
		limit, err := strconv.Atoi(raw)
		if err != nil || limit < 1 {
			return cfg, errors.New("EMAIL_DAILY_CAP must be a positive number")
		}
		cfg.dailyCap = limit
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
