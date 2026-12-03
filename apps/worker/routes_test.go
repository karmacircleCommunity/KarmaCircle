package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRoutes(t *testing.T) {
	tests := []struct {
		name          string
		secret        string
		method, path  string
		authorization string
		body          string
		status        int
		wakes         int
	}{
		{name: "health check", secret: "s", method: "GET", path: "/healthz", status: http.StatusOK},
		{name: "wake with the secret", secret: "s", method: "POST", path: "/wake", authorization: "Bearer s", status: http.StatusAccepted, wakes: 1},
		{name: "wake without a header", secret: "s", method: "POST", path: "/wake", status: http.StatusUnauthorized},
		{name: "wake with a wrong secret", secret: "s", method: "POST", path: "/wake", authorization: "Bearer x", status: http.StatusUnauthorized},
		{name: "wake without the Bearer prefix", secret: "s", method: "POST", path: "/wake", authorization: "s", status: http.StatusUnauthorized},
		{name: "wake with a body", secret: "s", method: "POST", path: "/wake", authorization: "Bearer s", body: "{}", status: http.StatusRequestEntityTooLarge},
		{name: "wake when no secret is set", method: "POST", path: "/wake", status: http.StatusAccepted, wakes: 1},
		{name: "wake with the wrong method", secret: "s", method: "GET", path: "/wake", authorization: "Bearer s", status: http.StatusMethodNotAllowed},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			wakes := 0
			handler := routes(tt.secret, func() { wakes++ })

			req := httptest.NewRequest(tt.method, tt.path, nil)
			if tt.body != "" {
				req = httptest.NewRequest(tt.method, tt.path, strings.NewReader(tt.body))
			}
			if tt.authorization != "" {
				req.Header.Set("Authorization", tt.authorization)
			}
			res := httptest.NewRecorder()
			handler.ServeHTTP(res, req)

			if res.Code != tt.status {
				t.Errorf("status = %d, want %d", res.Code, tt.status)
			}
			if wakes != tt.wakes {
				t.Errorf("woke %d times, want %d", wakes, tt.wakes)
			}
		})
	}
}
