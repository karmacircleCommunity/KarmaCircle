package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"sync"
	"time"
)

const (
	resendBatchURL = "https://api.resend.com/emails/batch"
	// maxBatch is the most messages Resend accepts in one batch request.
	maxBatch = 100
	// sendGap spaces requests out to stay inside Resend's request rate.
	sendGap = 600 * time.Millisecond
)

// message is one email as the API queues it, already rendered.
type message struct {
	To      string `json:"to"`
	Subject string `json:"subject"`
	HTML    string `json:"html"`
}

type emailPayload struct {
	Messages []message `json:"messages"`
}

type resendMessage struct {
	From string `json:"from"`
	message
}

type mailer struct {
	apiKey string
	from   string
	// send is false outside production: messages are logged and dropped.
	send   bool
	client *http.Client

	mu   sync.Mutex
	last time.Time

	// The daily cap. sentToday reads what finished jobs sent since midnight UTC;
	// used also counts this process's sends that are still being recorded.
	dailyCap  int
	sentToday func(context.Context) (int, error)
	capMu     sync.Mutex
	day       time.Time
	used      int
}

func newMailer(cfg config, sentToday func(context.Context) (int, error)) *mailer {
	return &mailer{
		apiKey:    cfg.resendKey,
		from:      cfg.from,
		send:      cfg.production,
		client:    &http.Client{Timeout: 20 * time.Second},
		dailyCap:  cfg.dailyCap,
		sentToday: sentToday,
	}
}

// reserve takes n emails from today's allowance, or says when to try again. The
// first batch of a day always goes, so a batch larger than the cap is not stuck
// for ever (a batch holds at most 100).
func (m *mailer) reserve(ctx context.Context, n int) error {
	m.capMu.Lock()
	defer m.capMu.Unlock()

	today := time.Now().UTC().Truncate(24 * time.Hour)
	if !today.Equal(m.day) {
		m.day, m.used = today, 0
	}
	recorded, err := m.sentToday(ctx)
	if err != nil {
		return err
	}
	m.used = max(m.used, recorded)
	if m.used > 0 && m.used+n > m.dailyCap {
		// A few minutes past midnight, when the provider's day has turned too.
		return deferredError{until: today.Add(24*time.Hour + 5*time.Minute)}
	}
	m.used += n
	return nil
}

// release gives back what a failed send reserved.
func (m *mailer) release(n int) {
	m.capMu.Lock()
	defer m.capMu.Unlock()
	m.used = max(m.used-n, 0)
}

func (m *mailer) handle(ctx context.Context, j *job) error {
	var payload emailPayload
	if err := json.Unmarshal(j.Payload, &payload); err != nil {
		return permanentError{fmt.Errorf("bad email payload: %w", err)}
	}
	if n := len(payload.Messages); n == 0 || n > maxBatch {
		return permanentError{fmt.Errorf("email job holds %d messages, want 1 to %d", n, maxBatch)}
	}

	batch := make([]resendMessage, len(payload.Messages))
	for i, msg := range payload.Messages {
		if msg.To == "" || msg.Subject == "" || msg.HTML == "" {
			return permanentError{errors.New("email message needs to, subject and html")}
		}
		batch[i] = resendMessage{From: m.from, message: msg}
	}

	if !m.send {
		slog.Info("email not sent outside production", "job", j.ID, "messages", len(batch))
		return nil
	}
	if err := m.reserve(ctx, len(batch)); err != nil {
		return err
	}
	if err := m.sendBatch(ctx, fmt.Sprintf("karmacircle-job-%d", j.ID), batch); err != nil {
		m.release(len(batch))
		return err
	}
	return nil
}

// sendBatch posts one batch. The idempotency key is the same on every attempt
// of a job, so when Resend accepted a batch but the job was not marked done,
// the retry does not send it twice (Resend remembers a key for 24 hours).
func (m *mailer) sendBatch(ctx context.Context, idempotencyKey string, batch []resendMessage) error {
	body, err := json.Marshal(batch)
	if err != nil {
		return permanentError{err}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, resendBatchURL, bytes.NewReader(body))
	if err != nil {
		return permanentError{err}
	}
	req.Header.Set("Authorization", "Bearer "+m.apiKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "karmacircle-worker")
	req.Header.Set("Idempotency-Key", idempotencyKey)

	m.pace()
	res, err := m.client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()

	if res.StatusCode < 300 {
		return nil
	}
	detail, _ := io.ReadAll(io.LimitReader(res.Body, 1024))
	failure := fmt.Errorf("resend answered %d: %s", res.StatusCode, detail)
	// A rejected message stays rejected. Everything else (rate limit, outage,
	// a wrong key that can be corrected) is worth another try.
	if res.StatusCode == http.StatusBadRequest || res.StatusCode == http.StatusUnprocessableEntity {
		return permanentError{failure}
	}
	return failure
}

func (m *mailer) pace() {
	m.mu.Lock()
	defer m.mu.Unlock()
	time.Sleep(time.Until(m.last.Add(sendGap)))
	m.last = time.Now()
}
