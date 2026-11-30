# Reports Module

[src/modules/reports/](../../src/modules/reports/) - "report a problem" form submission, rate-limited per email address. Owns the `problem_reports` table. Mounted at `/user/report` (see [architecture.md](./architecture.md#routing-table) - this module's router is mounted onto the same `/user` base path as the `users` module, in `src/routes/index.ts`, even though the two are otherwise unrelated).

## `report.model.ts`

`problem_reports`: `firstName`, `lastName`, `email`, `reportmessage` (lowercase on purpose, to match the web form's field name), all required, plus `createdAt`.
An index on `(email, created_at)` backs the cooldown lookup.

## `POST /user/report`

No auth. `reportLimiter` (5 an hour per client address) runs first, then `validate(createReportSchema)`, which requires all four fields: `firstName` and `lastName` at most 100 characters, `email` a valid address of at most 254, `reportmessage` at most 5000. Flow:

1. `reportService.hasReportedRecently(email)` - looks for any report from this exact `email` with `createdAt >= now - 2h`. If one exists: `429 { success: false, message: STATUS_MESSAGE.TOO_MANY_REQUESTS }` (note this is a `200`-shaped-looking body but with `429` as the actual HTTP status - matches the frontend's own `response.data.success` check).
2. Otherwise: `reportService.createReport(data)` stores it and responds `200 { success: true }`.

The cooldown is **per email, not per IP/session** - nothing stops a caller from reporting once per email address across many different emails in rapid succession; the rate limit here is specifically an anti-spam-per-identity measure, not a general abuse throttle (the global `apiLimiter` and this route's `reportLimiter` are the address-based throttles, see [architecture.md](./architecture.md#limits-against-abuse)). There's also no auth requirement tying the report to the currently logged-in user (if any) - `email` is just a free-text field in the body, unverified against any account.

## What's known-broken here

The web app defines `ReportProblem()` in `KarmaCircleApi.ts`, but nothing calls it, so no screen sends a report today.
That function also checks for `response.data.message === "tryagain"`, which this backend never sends.
