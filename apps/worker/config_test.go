package main

import (
	"strings"
	"testing"
)

// setEnv sets every variable loadConfig reads, so the machine's own
// environment cannot leak into a test. Variables not named are empty.
func setEnv(t *testing.T, vars map[string]string) {
	t.Helper()
	for _, name := range []string{
		"DATABASE_URL", "PORT", "APP_ENV", "RESEND_API_KEY", "RESEND_FROM_EMAIL",
		"EMAIL_DAILY_CAP", "SENTRY_DSN", "WORKER_WAKE_SECRET",
	} {
		t.Setenv(name, vars[name])
	}
}

func TestLoadConfigDefaults(t *testing.T) {
	setEnv(t, map[string]string{"DATABASE_URL": "postgresql://localhost/db"})

	cfg, err := loadConfig()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.production {
		t.Error("an unset APP_ENV must not count as production")
	}
	if cfg.environment != "development" {
		t.Errorf("environment = %q, want development", cfg.environment)
	}
	if cfg.from != defaultFrom {
		t.Errorf("from = %q, want the default sender", cfg.from)
	}
	if cfg.dailyCap != defaultDailyCap {
		t.Errorf("daily cap = %d, want %d", cfg.dailyCap, defaultDailyCap)
	}
	if cfg.addr != "127.0.0.1:8080" {
		t.Errorf("addr = %q: without a secret the worker must listen on this computer only", cfg.addr)
	}
}

func TestLoadConfigProduction(t *testing.T) {
	setEnv(t, map[string]string{
		"DATABASE_URL":       "postgresql://localhost/db",
		"APP_ENV":            "production",
		"RESEND_API_KEY":     "test-key",
		"RESEND_FROM_EMAIL":  "Test <test@example.com>",
		"WORKER_WAKE_SECRET": "test-secret",
		"EMAIL_DAILY_CAP":    "12",
		"PORT":               "9000",
	})

	cfg, err := loadConfig()
	if err != nil {
		t.Fatal(err)
	}
	if !cfg.production || cfg.dailyCap != 12 || cfg.addr != ":9000" || cfg.from != "Test <test@example.com>" {
		t.Errorf("unexpected config: production=%v cap=%d addr=%q from=%q",
			cfg.production, cfg.dailyCap, cfg.addr, cfg.from)
	}
}

func TestLoadConfigRejects(t *testing.T) {
	valid := map[string]string{
		"DATABASE_URL":       "postgresql://localhost/db",
		"APP_ENV":            "production",
		"RESEND_API_KEY":     "test-key",
		"WORKER_WAKE_SECRET": "test-secret",
	}
	tests := []struct {
		name, variable, value, want string
	}{
		{"no database", "DATABASE_URL", "", "DATABASE_URL"},
		{"production without a Resend key", "RESEND_API_KEY", "", "RESEND_API_KEY"},
		{"production without a wake secret", "WORKER_WAKE_SECRET", "", "WORKER_WAKE_SECRET"},
		{"cap that is not a number", "EMAIL_DAILY_CAP", "many", "EMAIL_DAILY_CAP"},
		{"cap of zero", "EMAIL_DAILY_CAP", "0", "EMAIL_DAILY_CAP"},
		{"negative cap", "EMAIL_DAILY_CAP", "-1", "EMAIL_DAILY_CAP"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			vars := map[string]string{tt.variable: tt.value}
			for name, value := range valid {
				if name != tt.variable {
					vars[name] = value
				}
			}
			setEnv(t, vars)

			_, err := loadConfig()
			if err == nil || !strings.Contains(err.Error(), tt.want) {
				t.Errorf("error = %v, want one naming %s", err, tt.want)
			}
		})
	}
}
