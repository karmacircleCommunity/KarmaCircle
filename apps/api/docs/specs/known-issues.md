# Known Issues & Inconsistencies

A catalog of the cross-cutting bugs, gaps, and unresolved inconsistencies found while writing these specs (August 2026), gathered from static reading of the code — none of this has been verified by running the app. Each item also appears inline in its relevant module spec; this file exists so an agent can get the full picture in one read before making changes near any of these areas. Treat entries here as **things to be aware of**, not necessarily things to fix unless you were asked to.

## Pagination

**Resolved.** Every "list everything" endpoint (`GET /user`, `GET /organizations`, `GET /display/users`, `GET /display/organizations`, `GET /events`, `GET /product/allproducts`) now takes `?page=&limit=` and returns `{ data, pagination: { page, limit, total, totalPages } }` instead of a bare array — see [architecture.md](./architecture.md#pagination). This is a **response-shape change** on the listed routes. Per [api-contract.md](./api-contract.md), the only currently-reachable frontend caller of any of them was `GetAllOrganizations()` (`GET /organizations`, no `userName`), and per the frontend's own `donate-shop-trending/SPEC.md` that function is only invoked from `Donate.tsx` — a page with no registered route in the frontend today — so this shipped with **no live frontend breakage**. It will still need `GetAllOrganizations()`'s caller updated to read `response.data.data` (and the frontend's own specs updated) whenever `Donate.tsx`/that call site is fixed or routed.

Superseded: the caller analysis above describes the web app when pagination shipped; for today's callers see [api-contract.md](./api-contract.md#full-route-inventory).

## Move to PostgreSQL (2026-11-29)

The whole API is on PostgreSQL; see [architecture.md](./architecture.md#data-layer).

Open:

- **Browser tests have no recorded run since the move.**
  The Jest suite and the web unit tests passed in CI, in the production API deploy from `main` on 2026-11-29, which also applied the migrations and deployed the Vercel functions.
  A manual `curl` pass on 2026-11-29 exercised accounts, organizations, events, registrations, products, reports, payment verification, local uploads and the dashboard against a local database, and found no faults.
  Google sign-in, Razorpay order creation, production email and Docker Compose have no recorded check; see [testing.md](./testing.md).
- **No queued email is sent yet (2026-11-30).**
  The production worker runs with `APP_ENV=development`, so it marks email jobs done without sending them, and the dev environment has no worker.
- Old MongoDB data was not copied.
  PostgreSQL starts fresh.
- `GET /health` queries PostgreSQL on every call, so frequent uptime checks belong on `GET /health/live` ([DatabaseHosting.md](../../../../docs/DatabaseHosting.md#scale-to-zero)).

Superseded: the earlier "Indexing", "User discriminator" and "Mongoose discriminator-key bulk updates silently no-op" entries described MongoDB, which PostgreSQL replaced.

## Cross-repo contract breaks

**Resolved (all four).** Was the single most important category in this file — see [api-contract.md](./api-contract.md) for the historical trace of each break, now updated to reflect the fix.

1. **`POST /user/update` vs. the frontend's `PATCH` call — fixed.** The route now registers as `router.patch("/update", ...)`, matching what the frontend's `updateUserProfile()` always sent; the old `POST` registration is gone (nothing else called it). Its body shape was fixed in the same change — see #1b below.
   - **1b. Body shape — fixed.** `updateProfileSchema` now accepts `{ name?, description?, coverImage?, address?: { line1?, line2?, city?, state?, country?, pincode? } }`, matching exactly what `ProfileUpdate.tsx` sends. `coverImage` is translated onto `IUser.bannerPicture` in `user.service.ts`'s `toUserUpdate` — the schema has no `coverImage` field, `bannerPicture` is what it's describing.
2. **`GET /user/profile` — fixed.** Added (`requireAuth`-gated), backed by the same "look the caller up by `req.auth.email`" pattern the earlier `GET /organizations/dashboard` implementation used, wrapped as `{ user: <sanitized> }` to match `Dashboard.tsx`'s former `profileData?.user` read.
3. **`GET /auth/login/success` — fixed.** The real fix was moving session issuance (signing the JWT, setting `Token`/`userName`/`isLoggedIn`/`userType`) into `googleCallback`, the one request in the OAuth handshake that legitimately has `req.user` from Passport. `loginSuccess` is now `requireAuth`-gated instead of depending on `req.user` directly, and reads the `Token` cookie `googleCallback` already set on its redirect response. Verified live via Supertest (`tests/auth.test.ts`), not just reasoned about statically.
4. **`PATCH /user/complete` — fixed.** Added (`requireAuth`-gated, same body shape as `PATCH /user/update`), always sets `config.hasCompletedProfile: true` server-side on success regardless of what the client's body claims about that field.

See [users.md](./users.md) and [auth.md](./auth.md) for the full per-route detail, and `tests/users.test.ts` / `tests/auth.test.ts` for the regression coverage.

## Auth

- **JWT expiry + session revocation: resolved.** `signToken` used to issue a JWT with no expiry at all - only the cookie carrying it expired (30 days), and there was no way to kill a session early. Fixed: the JWT now carries its own `expiresIn` (tied to the same `THIRTY_DAYS_MS` constant the cookie uses, so both lapse together), and every `User` has a `tokenVersion` embedded in the token and checked on every `requireAuth`-gated request - bumped on logout and on password change, so either one invalidates the token immediately rather than waiting out its expiry. This was a deliberate architecture trade-off, not a free change: `requireAuth` now does one DB read (the account's `tokenVersion`) per authenticated request, where it previously did zero. See [auth.md](./auth.md#signtoken-and-session-revocation).
- **`Token` cookie `httpOnly` inconsistency: resolved (August 2026).** `signup`/`signin` issued the session JWT through `readableCookieOptions()` (`httpOnly: false`) while the Google OAuth path used `httpOnlyCookieOptions()`, so the identical credential was exposed to page JavaScript for every email/password user. `Token` is now `httpOnly` on both paths, and the readable `userName`/`isLoggedIn`/`userType` cookies were dropped as redundant (login responses already return the user object). Verified end-to-end against the dev deployment. See [auth.md](./auth.md#two-parallel-login-mechanisms-one-resulting-cookie-shape).
- `POST /auth/update` (password change) is unauthenticated — it trusts `{ email, oldPassword }` in the body rather than the caller's own session/token. Anyone who knows an account's email and current password can change it without being logged in as that account, which is a reasonable design if that's the intended UX (a locked-out user changing their password), but worth confirming it's intentional rather than a missed `requireAuth`. **Now superseded as the recommended "I can't sign in" path** by `POST /auth/forgot-password` + `POST /auth/reset-password` ([auth.md](./auth.md#post-authforgot-password-and-post-authreset-password)), which verifies inbox ownership via an emailed single-use token rather than trusting a password the caller already has to supply anyway — left as-is rather than removed/gated, since no frontend caller of `/auth/update` exists today (see [api-contract.md](./api-contract.md#full-route-inventory)) and changing its auth model wasn't asked for.
- `POST /auth/update`'s wrong-old-password branch responds `401` with `STATUS_MESSAGE.USER_NOT_FOUND` — status code and message constant don't match; should likely be `INVALID_CREDENTIALS` or a dedicated message.
- Google OAuth's `state` param carries `userType` through the redirect round-trip but is never validated against what `googleInitiate` originally issued — no CSRF protection on this flow, despite `state` conventionally serving that purpose in OAuth.
- **Hardcoded `secure: true; sameSite: "none"`: resolved (August 2026).** All three cookie helpers now share one `baseCookieOptions()` that derives its flags from the environment: `sameSite` is `"lax"` (the frontend and API share one registrable domain in every environment, so requests between them are same-site, and `Lax` restores the CSRF protection `"none"` disables), `secure` follows `ORIGIN_URL`'s scheme, and `domain` is omitted entirely when `ORIGIN_DOMAIN` is empty. That last part is what makes local dev work: cookies are host-only over plain `http://localhost`, and an explicit `Domain=localhost` (which Chrome rejects) is no longer set. See [auth.md](./auth.md#cookie-option-builders-authcookiests).
- `env.SECRET_KEY` is validated as required at startup but not read anywhere else in the codebase — likely vestigial.

## Users

- `GET /user`, `GET /user?userName=`, `GET /organizations?userName=`, `GET /display/users` and `GET /display/organizations` need no sign-in and return the `toPublicUser` shape: email address, any phone and address, the cart and the account flags. Anyone can page through every account's email address.
- `config.hasCompletedProfile` defaults to `false`; `PATCH /user/complete` is now the one route that sets it `true` — see contract break #4 above.
- `sanitize()` drops the id along with `password`, so the user object returned from signup/signin/dashboard has no id field at all; only the lookup and list routes include `_id`. A frontend or future backend feature that needs a stable per-user id from a sanitized response has to use `email`/`userName` instead - there is currently no id in that shape.
- **`userName` uniqueness: resolved (2026-11-23).** The column is unique; `generateUniqueUsername`'s pre-check stays, and a race that slips past it ends as a `409` from the error handler.
- **There is no way to delete a user account: the API has no route for it.** So a user cannot close their account, and an operator cannot remove one through the API; the only route to deletion today is editing the database directly. Worth treating as a real gap rather than a curiosity: "delete my account" is a baseline expectation for a product handling names, emails and profile data, and it's a standing obligation under GDPR/DPDP-style right-to-erasure rules for a platform with Indian and potentially EU users. Deciding this also means deciding the semantics, hard delete versus anonymise-in-place, since a user's cart, registrations and any organization they own would be affected (foreign keys decide what cascades, so check each one in the `.model.ts` files). Not a quick add; scope it deliberately.

## Events

No open issues specific to this module are cataloged.
The event `uid` create race was fixed in November 2026 (a taken address is a `409`), and `platform`/`platformLink` are required to publish an online event.
Editing (`PATCH /events/:uid`, PG-1), cancelling (`POST /events/:uid/cancel`, PG-2), leaving (`DELETE /events/:uid/registration`, PG-3), capacity (PG-5), the host attendee list with check-in and CSV (PG-6) the optional detail fields (PG-7), Hybrid mode (PG-10), the event kind and tags (PG-9) and drafts with publish, unpublish and delete (PG-15) shipped in November 2026.
Access levels, approval requests, the waitlist and invitations (PG-4, PG-14), event list indexes, and cover images in object storage (DB-1) shipped in November 2026 too.
Emails about edits, cancellations, declines and new requests, private meeting links and lighter draft rules shipped in November 2026 as well.
Left undone on purpose: postponed events.
Open work is tracked in [docs/events-to-do-list.md](../../../../docs/events-to-do-list.md).

A deliberate limit, recorded so it is not mistaken for a bug: a cancelled event cannot be reinstated, and only a draft can be deleted.

Known limits of the November 2026 additions: the organizer notice sends one email per registration with no opt-out or digest, so a very popular event is noisy; the attendee list is paged (100 maximum) and the CSV loads every registration into memory, which is fine at the 100000 capacity ceiling but would want streaming past that; check-in has no time window (an organizer can check anyone in at any time before the event is cancelled); and `fundraiser` and the government-backed badge still cannot be set through the API.
Drafts: a draft still needs its name, address, mode and a future start, a published event with any registration can only be cancelled, never taken offline, and `GET /events` reads the cookie through `optionalAuth` on a public route, so a signed-in caller can get a different (larger) answer than a visitor does (an organization's own drafts and request counts, and meeting links).
A timezone is optional in the API (older events have none and are shown in each viewer's own zone, as they always were), and it cannot be removed once set; the formatted write-up is stored as typed text and only the web interprets the formatting, so any other client sees the raw marks.
The event kind is optional in the API (older events have none, and an API client may omit it) while the web form requires it, so a legacy event opened in the edit form must be given a kind before it can be saved.

Limits of the event emails and the draft rules:

- Email needs the worker: with none running, jobs wait in the table.
- `emailSent` on a join can be `true` when a daily cap dropped the confirmation, because the result of queuing it is not checked.
- Resend refuses a whole batch when it rejects any one message in it, so one address it will not accept loses that notice for up to 99 others (the worker marks the job `dead`).
- A very large cancel or update renders every message inside the request and its transaction.
- Every qualifying edit sends its own email, with no digest and no opt-out.
- Moving only the `timezone` of a published event sends nothing, although the clock time people read changes.
- `startDate` and `endDate` are still required on a draft, beside `startTime` and `endTime`.
- Optional fields outside the eight draft fields (for example `contactEmail`, `timezone` and `eventType`) still refuse an empty string.
- The web keeps its own copy of the reserved event addresses, which has to be changed together with `RESERVED_EVENT_UIDS`.
- An `IEvent` holds the private meeting link, so a new route must send events through `event.presenter.ts`.

## Products

- **`POST /product/cart/add`'s auth/ownership gap is fixed.** It used to identify whose cart to mutate purely by an `email` string in the request body - anyone who knew a user's email could push an arbitrary `productId` into that user's cart with no token, no session, nothing tying the caller to the account being modified. It's now `requireAuth`-gated and always mutates `req.auth.email`'s own cart; the body no longer has an `email` field at all. See [products.md](./products.md#productservicets--routes) and `tests/products.test.ts` for the regression test.
- `productId` in that same call is still never checked against `products` - a cart can reference ids that don't exist.
- No de-duplication and no remove/clear operation exist for the cart — `cart` can only ever grow, including duplicate entries for the same product.
- `POST /product/addproduct` has no auth. Since 2026-11-29 it answers `404` in production; outside production any caller can create products, pending an admin role that does not exist yet.

## Payments

- **`Order`/`Payment` model: resolved for the organization sponsorship flow (September 2026).** `POST /payment/organizations/:handle/order` + `.../verify` persist an `Order` per attempt and only credit `Organization.raisedViaPlatformPaise` after verifying Razorpay's own signature - see [payments.md](./payments.md#the-organization-sponsorship-flow-september-2026). The original, still-uncalled `POST /payment/razorpay` route is unchanged: it still mints a Razorpay order with nothing persisted on this side. No "my order history" feature exists yet either way - the model exists now, but nothing reads it back as a list.
- `POST /payment/organizations/{handle}/verify` does not check that `RAZORPAY_KEY_SECRET` is set. The key is optional, and without it the expected signature is computed with an empty key, so an unpaid order that already exists could be marked paid by anyone who knows its order id.
- **No webhook endpoint, still.** The sponsorship flow's verification is client-callback-driven (Razorpay Checkout's `handler` calling `.../verify`), which is cryptographically real (a client can't forge the HMAC signature) but has one gap: a payment that succeeds after the browser closes or loses connectivity before `.../verify` fires leaves its `Order` stuck at `"created"` forever, with no way for this API to learn otherwise. A `POST /payment/webhook/razorpay` listening for Razorpay's `payment.captured` event (verified against `RAZORPAY_WEBHOOK_SECRET`) would close this gap and is the natural next step, deliberately not built in this pass to keep it scoped to the client-driven flow.
- Real file upload for organization logos/covers/team photos also doesn't exist - see [organizations.md](./organizations.md#what-a-real-file-upload-would-still-need) / the frontend's own known-issues entry. Every organization image field (`logo`, `cover`, `gallery`, leadership `photo`) is a pasted URL, by deliberate choice, not because it's forgotten; only event covers can be uploaded.
- Currency is hardcoded to `"INR"` throughout — no multi-currency support.

## Reports

- The 2-hour report cooldown is per email, so a different email gets past it. A limit of 5 reports an hour per address also applies ([limits](./architecture.md#limits-against-abuse)). Reports are never deleted.
- Sign-up does not verify the email address, so anyone can open an account for an address they do not own. The daily email budgets only bound what that costs.
- Uploaded cover images that no event uses are never deleted.

## Build / config

- **The deployed `/docs` page is blank until the next API deploy (2026-11-30).** Its stylesheet and scripts returned the page's HTML. The explicit asset routes in `app.ts` fix this but had not been deployed when this was written.
- Swagger's `@openapi` JSDoc blocks are hand-maintained next to each route and are not derived from (or checked against) the Zod validation schemas sitting right next to them in the same module — the two can silently drift; don't treat the `/docs` UI as authoritative over actually reading a module's `.validation.ts` file.

## Keep this file honest

If you fix something this file calls out, remove that entry (and the matching note in the relevant module spec) in the same change. If a fix touches a cross-repo contract break, update the frontend's own specs too — see [api-contract.md](./api-contract.md#keeping-this-file-honest). If you notice something new and wrong while working nearby, add it here rather than leaving it undocumented.
