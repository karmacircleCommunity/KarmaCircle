# Historical handoff — backend hardening backlog

*Written before the monorepo migration, when this was still the separate `KarmaCircle-BE` repo — kept below for historical accuracy. The code it describes now lives at `apps/api` in the unified `KarmaCircle` repo; follow root [AGENTS.md](../../../../AGENTS.md) for shared workflow rules and [CLAUDE.md](../../../../CLAUDE.md) for supplementary navigation.*

**Status: superseded historical handoff.** Its backlog and process notes record an earlier state and may be stale.
For current work, follow the repo-root [AGENTS.md](../../../../AGENTS.md); [CLAUDE.md](../../../../CLAUDE.md) is a supplemental navigation guide.
Current branch, commit, push, review, and testing rules there replace any conflicting instructions below.

Nothing below describes the current code.
Among the things replaced since: MongoDB and Mongoose gave way to PostgreSQL and Drizzle on 2026-11-29, so the discriminator, the index checks and the in-memory Mongo tests are gone; sponsorship payments are now stored ([payments.md](./payments.md)); the commands are `pnpm`, not `npm`; and Git hooks live at the repository root.
Read the [spec map](./README.md) and [known-issues.md](./known-issues.md) for the current state.

At the time of this handoff, the backend was `KarmaCircle-BE` (`karmacircle-api`), a sibling of the frontend repo.
The rounds below were committed and pushed to `origin/main` then; that historical activity does not authorize future actions.

## How this started

A prior session read every module in this backend end-to-end and wrote a full spec suite at `docs/specs/` (module-by-module reference, `architecture.md`, `api-contract.md` cross-checking every route against what the frontend actually calls, `known-issues.md`), mirroring the frontend repo's own `docs/specs/` convention. `CLAUDE.md` and `AGENTS.md` were updated/added to point at it. **Read `docs/specs/README.md` first** — it's the map of everything, and it's kept honest: whichever items below are marked "resolved" in `known-issues.md` really are.

That same session gave the codebase an informal architecture rating (~7/10: good layering/validation/error-handling habits, but real scalability/security gaps) and produced a backlog.
The historical work below proceeded one item at a time, with a plan, live verification, and documentation updates.

## Backlog status (historical)

1. ✅ **Pagination** — every unbounded list endpoint now returns `{ data, pagination: { page, limit, total, totalPages } }`. Shared utility: `src/utils/pagination.ts`.
2. ✅ **Cart auth gap** — `POST /product/cart/add` used to identify whose cart to mutate by an `email` string in the body with zero auth. Now `requireAuth`-gated, mutates `req.auth.email`'s own cart only; body no longer has an `email` field.
3. ✅ **JWT expiry + real session revocation** — JWTs used to never expire. Now: `expiresIn` (30d, same constant the cookie uses), plus a `User.tokenVersion` embedded in the token and checked on every `requireAuth`-gated request (one DB read per authenticated request now — a deliberate, explicitly-chosen trade-off). Logout and password-change both bump it, so either one kills a session immediately. **Shipping this logged out every pre-existing session** — expected, one-time, documented.
4. ✅ **Indexes** — checked every query filter against every model's actual indexes (verified live via `Model.collection.indexes()` against real in-memory Mongo). `User.email`/`Event.uid`/`Product.productSlug` were already indexed. Added: `User.userName` (plain, not unique — see below), `User.userType` (plain), `ReportProblem.{email,createdAt}` (compound).
5. ⬜ **No admin/role concept** - `POST /product/addproduct` and other mutations have no ownership/role check. **Deliberately skipped for now** - user chose to do items 7/8 first instead; still open. (Superseded 2026-12-02: the products module, the cart and the reports module were removed, so items 2 and 5 no longer apply to products - see [products.md](./products.md) and [reports.md](./reports.md).)
6. ⬜ **Payments persist nothing** — a Razorpay order is created but never saved server-side; no `Order` model, no webhook, no order history possible. **Not started.**
7. ✅ **Individuals/organizations share one undiscriminated `User` collection** — `user.model.ts` now uses a Mongoose discriminator (`discriminatorKey: "userType"`, `Individual`/`Organization` models off the same `user` collection, neither adding fields yet). `auth.service.ts`'s two construction sites (`signup`, `findOrCreateGoogleUser`) go through the new `getUserModel(userType)` helper instead of `new User(...)`/`User.create(...)` directly. See `docs/specs/known-issues.md#user-discriminator`, `users.md`, `organizations.md`, and the new "userType discriminator" tests in `tests/auth.test.ts`.
8. ✅ **Cross-repo contract breaks** — all four fixed, backend-only (no frontend repo edits — its specs already deferred to this repo as source of truth, so nothing there needed correcting): `PATCH /user/update` (method + body shape now match `ProfileUpdate.tsx`'s actual payload, including a `coverImage`→`bannerPicture` field-name translation), `GET /user/profile` (new, `requireAuth`-gated, `{ user: <sanitized> }` to match `Dashboard.tsx`'s SWR read), `PATCH /user/complete` (new, always sets `config.hasCompletedProfile: true` server-side), `GET /auth/login/success` (real fix: session issuance moved into `googleCallback`, the one request that legitimately has Passport's `req.user`; `loginSuccess` is now `requireAuth`-gated instead of depending on `req.user`). See `docs/specs/known-issues.md#cross-repo-contract-breaks`, `users.md`, `auth.md`, `api-contract.md`, and the new/expanded tests in `tests/users.test.ts` / `tests/auth.test.ts`.

Full narrative detail for rounds 1–4 (design reasoning, alternatives considered, exact file lists) is in the plan file: `/Users/tamalcodes/.claude/plans/toasty-giggling-snowflake.md`. Worth reading before starting #5+ — it's the closest thing to a design log.

## Decisions made at the time (historical)

- Pagination envelope is `{ data, pagination }`, not a bare array + headers.
- This backlog work is **backend-only** — no KarmaCircle (frontend) repo edits, even where a fix would need one (e.g. item 8). Flag what the frontend would need; don't implement it there without being asked.
- Session revocation uses a `tokenVersion` counter + one DB read per authenticated request (chosen over a stateless-only expiry, explicitly trading latency for real revocation).
- `User.userName`'s new index is deliberately **plain, not unique** — a `unique: true` index build fails outright against a live collection with an existing duplicate, and no one has checked production data for that. Don't add `unique: true` to `userName` without that check happening first.

## Historical process notes (superseded)

- The earlier workflow used a quick plan (or a question for a real design decision), implementation, `npm run typecheck && npm run lint && npm test`, and documentation updates in the same commit.
- Its direct-to-`main` commit and push instructions are superseded by root `AGENTS.md` and must not be followed for current work.
- This repo has a Husky pre-commit hook (`lint-staged`: `eslint --fix` + `prettier --write`) that reformats staged files on commit — expect files to look slightly different on disk right after a commit than what was last `Read`; that's normal, re-run the test suite once more against the reformatted state to be sure nothing broke, don't re-diff against the pre-format version.
- There's also a **post-commit Husky hook** that auto-rebuilds `graphify-out/` (AST-only, no LLM, resets community labels to generic). It fires after every commit and typically needs a small follow-up `chore: graphify post-commit AST rebuild` commit (sometimes two — it can take 2 cycles to converge; `git status --short` should go clean before moving on). This is expected repo behavior, not something to fix.
- Prefer verifying behavior live (a Supertest test against real in-memory Mongo, or a disposable throwaway script) over trusting a diff looks right — this has caught real things twice already: a rate-limiter false-positive that looked exactly like a DB-state-leak bug (traced via response body, not the misleading stack trace), and confirming indexes actually got created rather than assuming the schema change was enough.
- At the time of writing, a push to `origin/main` failed once because the expected SSH key was not loaded; that old machine-specific diagnosis is not current setup guidance.

## Original next-step note (historical; verify current status before acting)

Item 5 (admin/role concept) is the only thing left open. It was deliberately deferred earlier in favor of doing 7/8 first (explicit user request), not because it's unimportant. The real design question to raise before implementing: does this need a full role system (`admin`/`user` enum on `User`, checked via a new `requireAdmin` middleware alongside the existing `requireAuth`), or is "does this event/product belong to the caller" (ownership-based, no roles at all) actually what's being asked for? `POST /product/addproduct` has no natural "owner" concept today (products aren't tied to a user), so that specifically would need an actual admin flag; event mutations, if ever extended beyond create, would be ownership-based instead. A prior `AskUserQuestion` pass on this offered: (a) a boolean `isAdmin` flag granted DB-only, (b) a `userRole` enum for future growth, or (c) skip for now — worth re-raising the same choice before implementing.
