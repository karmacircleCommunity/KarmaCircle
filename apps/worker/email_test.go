package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"
)

// fakeResend stands in for Resend through the mailer's HTTP client, so no test
// touches the network. It answers with the given statuses in turn, repeating
// the last one; status 0 means the connection fails.
type fakeResend struct {
	mu       sync.Mutex
	statuses []int
	requests []*http.Request
	bodies   [][]byte
}

func (f *fakeResend) RoundTrip(req *http.Request) (*http.Response, error) {
	body, err := io.ReadAll(req.Body)
	if err != nil {
		return nil, err
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	status := f.statuses[min(len(f.requests), len(f.statuses)-1)]
	f.requests = append(f.requests, req)
	f.bodies = append(f.bodies, body)
	if status == 0 {
		return nil, errors.New("connection refused")
	}
	return &http.Response{
		StatusCode: status,
		Body:       io.NopCloser(strings.NewReader("answer")),
		Header:     http.Header{},
		Request:    req,
	}, nil
}

func (f *fakeResend) calls() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.requests)
}

func nothingSent(context.Context) (int, error) { return 0, nil }

// testMailer is a production mailer that talks to the fake.
func testMailer(resend *fakeResend, dailyCap int, sentToday func(context.Context) (int, error)) *mailer {
	m := newMailer(config{
		resendKey:  "test-key",
		from:       "Test <test@example.com>",
		production: true,
		dailyCap:   dailyCap,
	}, sentToday)
	m.client = &http.Client{Transport: resend}
	return m
}

func emailJob(id int64, count int) *job {
	messages := make([]message, count)
	for i := range messages {
		messages[i] = message{To: "someone@example.com", Subject: "Hello", HTML: "<p>Hi</p>"}
	}
	payload, err := json.Marshal(emailPayload{messages})
	if err != nil {
		panic(err)
	}
	return &job{ID: id, Kind: "email", Payload: payload}
}

func isPermanent(err error) bool {
	var permanent permanentError
	return errors.As(err, &permanent)
}

func isDeferred(err error) bool {
	var deferred deferredError
	return errors.As(err, &deferred)
}

func TestEmailBadPayloadFailsForGood(t *testing.T) {
	tooMany := emailJob(1, maxBatch+1).Payload
	tests := map[string]json.RawMessage{
		"not JSON":        json.RawMessage(`{`),
		"no messages":     json.RawMessage(`{}`),
		"empty list":      json.RawMessage(`{"messages":[]}`),
		"too many":        tooMany,
		"no recipient":    json.RawMessage(`{"messages":[{"subject":"s","html":"h"}]}`),
		"no subject":      json.RawMessage(`{"messages":[{"to":"a@example.com","html":"h"}]}`),
		"no HTML":         json.RawMessage(`{"messages":[{"to":"a@example.com","subject":"s"}]}`),
		"one bad of many": json.RawMessage(`{"messages":[{"to":"a@example.com","subject":"s","html":"h"},{}]}`),
	}
	for name, payload := range tests {
		t.Run(name, func(t *testing.T) {
			resend := &fakeResend{statuses: []int{200}}
			err := testMailer(resend, 80, nothingSent).handle(t.Context(), &job{ID: 1, Payload: payload})
			if !isPermanent(err) {
				t.Errorf("error = %v, want a permanent one", err)
			}
			if resend.calls() != 0 {
				t.Error("a bad payload reached Resend")
			}
		})
	}
}

func TestEmailNotSentOutsideProduction(t *testing.T) {
	resend := &fakeResend{statuses: []int{200}}
	m := testMailer(resend, 80, func(context.Context) (int, error) {
		t.Error("the daily cap was consulted for an email that is not sent")
		return 0, nil
	})
	m.send = false

	if err := m.handle(t.Context(), emailJob(1, 2)); err != nil {
		t.Fatal(err)
	}
	if resend.calls() != 0 {
		t.Error("an email was sent outside production")
	}
}

func TestEmailRequest(t *testing.T) {
	resend := &fakeResend{statuses: []int{200}}
	if err := testMailer(resend, 80, nothingSent).handle(t.Context(), emailJob(7, 2)); err != nil {
		t.Fatal(err)
	}
	if resend.calls() != 1 {
		t.Fatalf("calls = %d, want 1", resend.calls())
	}

	req := resend.requests[0]
	if req.Method != http.MethodPost || req.URL.String() != resendBatchURL {
		t.Errorf("request = %s %s", req.Method, req.URL)
	}
	for header, want := range map[string]string{
		"Authorization":   "Bearer test-key",
		"Content-Type":    "application/json",
		"Idempotency-Key": "karmacircle-job-7",
	} {
		if got := req.Header.Get(header); got != want {
			t.Errorf("%s = %q, want %q", header, got, want)
		}
	}

	var sent []map[string]string
	if err := json.Unmarshal(resend.bodies[0], &sent); err != nil {
		t.Fatal(err)
	}
	if len(sent) != 2 || sent[0]["from"] != "Test <test@example.com>" ||
		sent[0]["to"] != "someone@example.com" || sent[0]["subject"] != "Hello" || sent[0]["html"] != "<p>Hi</p>" {
		t.Errorf("body = %s", resend.bodies[0])
	}
}

func TestEmailAnswers(t *testing.T) {
	tests := []struct {
		name              string
		status            int
		failed, permanent bool
	}{
		{"accepted", 200, false, false},
		{"bad request", 400, true, true},
		{"invalid message", 422, true, true},
		{"wrong key", 401, true, false},
		{"rate limited", 429, true, false},
		{"outage", 500, true, false},
		{"no connection", 0, true, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			resend := &fakeResend{statuses: []int{tt.status}}
			m := testMailer(resend, 80, nothingSent)

			err := m.handle(t.Context(), emailJob(1, 3))
			if (err != nil) != tt.failed {
				t.Fatalf("error = %v, want failure: %v", err, tt.failed)
			}
			if isPermanent(err) != tt.permanent {
				t.Errorf("permanent = %v, want %v", isPermanent(err), tt.permanent)
			}
			want := 3
			if tt.failed {
				want = 0 // a failed send gives its reservation back
			}
			if m.used != want {
				t.Errorf("allowance used = %d, want %d", m.used, want)
			}
		})
	}
}

// A retry of a batch Resend already accepted must carry the same key, or the
// emails would go out twice.
func TestEmailRetryKeepsIdempotencyKey(t *testing.T) {
	resend := &fakeResend{statuses: []int{500, 200}}
	m := testMailer(resend, 80, nothingSent)

	if err := m.handle(t.Context(), emailJob(42, 1)); err == nil {
		t.Fatal("the first attempt should fail")
	}
	if err := m.handle(t.Context(), emailJob(42, 1)); err != nil {
		t.Fatal(err)
	}
	first := resend.requests[0].Header.Get("Idempotency-Key")
	second := resend.requests[1].Header.Get("Idempotency-Key")
	if first == "" || first != second {
		t.Errorf("keys = %q then %q, want the same", first, second)
	}
}

func TestDailyCapDefers(t *testing.T) {
	resend := &fakeResend{statuses: []int{200}}
	m := testMailer(resend, 10, func(context.Context) (int, error) { return 8, nil })

	if err := m.handle(t.Context(), emailJob(1, 2)); err != nil {
		t.Fatalf("a batch that just fits was refused: %v", err)
	}
	err := m.handle(t.Context(), emailJob(2, 1))
	var deferred deferredError
	if !errors.As(err, &deferred) {
		t.Fatalf("error = %v, want a deferral", err)
	}
	until := deferred.until.UTC()
	if !until.After(time.Now()) || until.Hour() != 0 || until.Minute() != 5 {
		t.Errorf("deferred until %s, want 00:05 UTC on the next day", until)
	}
	if resend.calls() != 1 {
		t.Errorf("calls = %d: a deferred batch must not be sent", resend.calls())
	}
}

func TestDailyCapFirstBatchAlwaysGoes(t *testing.T) {
	m := testMailer(&fakeResend{statuses: []int{200}}, 10, nothingSent)

	if err := m.reserve(t.Context(), 50); err != nil {
		t.Fatalf("the first batch of a day was refused: %v", err)
	}
	if err := m.reserve(t.Context(), 1); !isDeferred(err) {
		t.Errorf("error = %v, want a deferral after an oversized first batch", err)
	}
}

func TestDailyCapReleaseAndNewDay(t *testing.T) {
	m := testMailer(&fakeResend{statuses: []int{200}}, 10, nothingSent)
	ctx := t.Context()

	if err := m.reserve(ctx, 10); err != nil {
		t.Fatal(err)
	}
	m.release(10)
	if err := m.reserve(ctx, 10); err != nil {
		t.Errorf("a released allowance was not given back: %v", err)
	}
	m.release(99)
	if m.used != 0 {
		t.Errorf("used = %d, want no lower than 0", m.used)
	}

	m.day, m.used = m.day.Add(-24*time.Hour), 10
	if err := m.reserve(ctx, 10); err != nil {
		t.Errorf("yesterday's sends counted against today: %v", err)
	}
}

// Sends that are reserved but not yet recorded still count.
func TestDailyCapHoldsUnderConcurrency(t *testing.T) {
	m := testMailer(&fakeResend{statuses: []int{200}}, 80, nothingSent)

	var wg sync.WaitGroup
	var mu sync.Mutex
	granted := 0
	for range 20 {
		wg.Go(func() {
			if m.reserve(context.Background(), 10) == nil {
				mu.Lock()
				granted += 10
				mu.Unlock()
			}
		})
	}
	wg.Wait()

	if granted != 80 {
		t.Errorf("granted %d emails against a cap of 80", granted)
	}
}

func TestDailyCapUnknownSendsNothing(t *testing.T) {
	broken := errors.New("database is down")
	resend := &fakeResend{statuses: []int{200}}
	m := testMailer(resend, 80, func(context.Context) (int, error) { return 0, broken })

	err := m.handle(t.Context(), emailJob(1, 1))
	if !errors.Is(err, broken) || isPermanent(err) {
		t.Errorf("error = %v, want the database error, retryable", err)
	}
	if resend.calls() != 0 {
		t.Error("an email was sent without knowing the day's count")
	}
}
