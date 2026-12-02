# Reports Module (removed)

Superseded 2026-12-02: the `reports` module (`src/modules/reports/`), its route `POST /user/report`, its rate limiter, the `problem_reports` table and the web app's unused `ReportProblem()` client function were removed.
Migration `0006_drop_unused_data.sql` drops the table.

Why: no screen of the website sent a report, yet the route collected a name, an email address and a free-text message from anyone, with no sign-in.
KarmaCircle's rule is that every piece of stored data has a stated purpose, and this had none.

A future "report a problem" form needs a page that sends it, a stated purpose for each field, and a plan for who reads the reports and when they are deleted.
