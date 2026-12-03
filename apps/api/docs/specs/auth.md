# Auth Module

[src/modules/auth/](../../src/modules/auth/) — email/password signup and signin, password change, forgot/reset password, Google OAuth, logout, and the `Token` JWT cookie that every other protected route relies on.
This module owns no table of its own; it reads and writes accounts through `users`' `user.service.ts` (see [users.md](./users.md#the-users-table-is-shared-across-modules)).

## Two parallel login mechanisms, one resulting cookie shape

There are two distinct ways a client ends up authenticated, and as of August 2026 they set the **same** cookie:

1. **Email/password** (`signup`/`signin`) sets only `Token`, via `httpOnlyCookieOptions()`.
2. **Google OAuth** (`googleInitiate` -> Google -> `googleCallback` -> `loginSuccess`) sets the same `Token` via `httpOnlyCookieOptions()`, plus a short-lived, deliberately readable `OAuthLoginInitiated` flag that tells the frontend it has just come back from Google.

Both paths return the user object in the response body, so nothing needs to read a cookie to learn who is signed in.

**Previously these disagreed**, and it was a real vulnerability rather than a curiosity: `signup`/`signin` issued `Token` through `readableCookieOptions()` (`httpOnly: false`), so for every email/password user the session JWT was readable by any script on the page, while the same token from OAuth was protected.
OAuth additionally set readable `userName`/`isLoggedIn`/`userType` cookies.
All of that is gone: `Token` is `httpOnly` on both paths, and the three readable cookies were dropped as redundant because the same data already arrives in the JSON body.
`logout` still clears the three legacy names so sessions predating the change get cleaned up rather than leaving stale cookies behind.

## `POST /auth/signup`

`authLimiter` → `signupLimiter` (10 an hour per address) → `validate(signupSchema)` → `authController.signup`.

`signupSchema` (a `.passthrough()` object) only *requires* `email` (valid format, at most 254 characters) and `password` (1 to 200 characters - **no strength check server-side**, unlike the frontend's client-side 8-char/mixed-case/digit regex; nothing stops a 1-character password from reaching this endpoint directly, e.g. via curl or a future non-web client). `.passthrough()` means extra body fields survive *validation*, but `authService.signup` does not spread them into the account row: only the `SIGNUP_PROFILE_FIELDS` allowlist (`name`, `phone`, `description`, `address`, `profilePicture`, `bannerPicture`) plus `userType` (reduced to `individual` or `organization`) are copied. Those profile fields must be text (`address` an object of text); a number or boolean is saved as text, `null` is ignored, and anything else is a `400`. So is a value over its limit: `name` 120 characters, `description` 5000, `profilePicture` and `bannerPicture` 2048, `phone` and each address line 200. Before September 2026 the whole body was spread, so a caller could set `tokenVersion`, `resetPasswordToken`/`Expires`, `cart`, and `config.hasCompletedProfile` on their own account. Add a new signup-settable field by adding it to that allowlist, never by spreading. See [docs/specs/security.md](../../../../docs/specs/security.md).

`authService.signup`: reject with `409 USER_ALREADY_EXISTS` if `email` is already taken, whatever its capitals (`userService.findByEmail`, which signin, `check-email`, password reset and Google sign-in share, see [users.md](./users.md)) → `bcrypt.hash(password, 10)` → `userService.generateUniqueUsername(email)` (see [users.md](./users.md)) → insert the account (and, for an organization, its draft record, in one transaction) → respond `201` with `{ message: SIGNUP_SUCCESS, user: <sanitized> }` and a `Token` cookie (`httpOnly`, 30-day expiry, `SameSite=Lax`, `Secure` off localhost, scoped to `env.ORIGIN_DOMAIN` when that is set).

**Organization sign-ups also get one email**: the signup transaction queues `renderOrganizationSetupReminder` ([config/mailer.ts](../../src/config/mailer.ts)) with the account, telling them they can host events now and that their public page stays a draft until they add their details, with a link to `/organization/setup`. The worker sends it, in production only ([jobs.md](./jobs.md)); there is no schedule, so it goes once. Individuals get no such email, and neither does an organization created through Google sign-in, which does not go through signup.

## `POST /auth/signin`

`authLimiter` → `validate(signinSchema)` → `authController.signin`. `signinSchema` takes only `email` (valid format) and `password` (non-empty). `authService.signin`: `404`-shaped as `401 INVALID_CREDENTIALS` (not `404`) if the email isn't found - an existing-email check doesn't leak which part was wrong, both "no such user" and "wrong password" return the identical `401 INVALID_CREDENTIALS`. Same `Token` cookie/response shape as signup, `200` instead of `201`.

## `GET /auth/check-email`

`authLimiter` → `validate(checkEmailSchema, "query")` → `authController.checkEmail`. Takes `?email=` (must be a valid email format), calls `authService.emailExists` (a thin wrapper over `userService.findByEmail`), and responds `200 { exists: boolean }` — no other account data. Added so the frontend's sign-up form can tell a user their email already has an account right after they type it, before they invest time filling in a name/password, rather than only finding out via `signup`'s own `409 USER_ALREADY_EXISTS` at the very end. This is deliberately not a new information leak: `signup`'s 409 already reveals the identical "does this email exist" signal today, just later in the flow; this route only surfaces the same signal earlier, and sits behind the same `authLimiter` as every other route here.

## `POST /auth/update` — password change

`authLimiter` → `validate(updatePasswordSchema)` → `authController.updatePassword`. Body: `{ email, oldPassword, newPassword }` (`newPassword` must be 5+ chars — the *only* password-strength rule enforced anywhere server-side, and it's looser than the frontend's own 8-char/mixed-case/digit signup rule). Looks the user up **by `email` in the body**, not by the `Token` cookie/session — **this endpoint is unauthenticated**; nothing requires the caller to be logged in as the account they're changing the password for, only that they know the current email + old password. `404 USER_NOT_FOUND` if the email doesn't exist; **`401 USER_NOT_FOUND`** (not `INVALID_CREDENTIALS`) if `oldPassword` doesn't match — the status code (401) and message constant (`USER_NOT_FOUND`) are mismatched here, worth fixing together if you touch this path so callers aren't told "user not found" for a wrong-password case. On success: `201 PASSWORD_UPDATE_SUCCESS`, no cookie set/refreshed — the caller's existing `Token` (if any) is untouched, but it no longer works: this also increments `tokenVersion` (see `signToken` below), which invalidates **every** `Token` cookie issued for this account, including whichever session made this exact call. There is no re-issuance here to compensate — a client that calls this while already logged in should expect to need to sign in again afterward.

## `POST /auth/forgot-password` and `POST /auth/reset-password`

The proper, self-service way for a locked-out user to regain access — unlike `POST /auth/update` above (which needs the *current* password), this pair only needs proof of owning the account's inbox. Both are `authLimiter`-gated like every other route in this module, and unauthenticated (you can't require a token to recover from not having one).

This is the one email the API still sends itself, inside the request.
Real delivery requires `RESEND_API_KEY` and happens only when `NODE_ENV=production` (see [config/mailer.ts](../../src/config/mailer.ts) and `.env.example`).
Development and test never call Resend, even if a key is present: password-reset links are captured in an in-memory outbox instead.
Development can read a captured link through loopback-only `GET /__dev__/last-reset-url?email=...`; the test suite uses `GET /__test__/last-reset-url?email=...`.

**`POST /auth/forgot-password`** - `authLimiter` → `passwordResetLimiter` (5 an hour per address) → `validate(forgotPasswordSchema)` → `authController.forgotPassword`. Body: `{ email }`. Always responds `200 { message: PASSWORD_RESET_EMAIL_SENT }`, whether or not `email` has an account - `authService.requestPasswordReset` resolves without error when there is no such user, and also, without sending anything, when the account was sent a link in the last 10 minutes or the day's 20 reset emails are used up.
The matching answer is deliberate, though hiding existence here protects little, since `GET /auth/check-email` already answers "does this email exist" directly, just for a different purpose - see that route's own doc comment above.
In production a missing Resend key or a failed send does surface as an error (`503` or `500`), and only for a real account.

For a real account, `requestPasswordReset`:
1. Generates a raw 32-byte random token (`crypto.randomBytes(32).toString("hex")`).
2. Stores only its **SHA-256 hash** on the account row as `resetPasswordToken`, plus `resetPasswordExpires` (now + 1 hour) - same reasoning as storing a bcrypt password hash rather than the password itself: a DB read/leak alone shouldn't be enough to take over an account.
3. Passes the **raw** token (never the hash) as a link — `${ORIGIN_URL}/auth/reset-password/<rawToken>` — to `sendPasswordResetEmail` ([config/mailer.ts](../../src/config/mailer.ts)).
   Production sends it through Resend; development and test capture it locally.
   `ORIGIN_URL` is the same env var CORS already uses for the frontend's origin, reused here rather than adding a second "what's the frontend's URL" config value.

**`POST /auth/reset-password`** - `authLimiter` → `validate(resetPasswordSchema)` → `authController.resetPassword`. Body: `{ token, newPassword }` (`newPassword` 5+ chars, same rule as `POST /auth/update`). `authService.resetPassword` re-hashes the incoming `token` and looks up a user by `resetPasswordToken` equal to that hash **and** `resetPasswordExpires` still in the future - `400 INVALID_RESET_TOKEN` if no such user (covers wrong token, expired token, and an already-used token identically, since a used token's fields are cleared, not just expired). On success: hashes `newPassword`, and in one statement conditional on the token still being live, clears `resetPasswordToken`/`resetPasswordExpires` (so the same link can't be replayed - single-use), bumps `tokenVersion` (same as `POST /auth/update` - a password reset should invalidate every existing session, including whichever one happened to make this exact call), and responds `200 { message: PASSWORD_RESET_SUCCESS, email }` - `email` is the account's own address, resolved server-side off the token (the frontend never had it; the token is opaque to the caller), and lets `ResetPassword.tsx` hand it to `/auth/signin` so that page can open straight to the password field (October 2026 - see [authentication.md](../../../../docs/specs/authentication.md#forgot-password--reset-password)).

**`POST /auth/update` also now clears a pending reset token on success** — closes a gap where a forgot-password link issued but not yet used could otherwise still work for up to its full 1-hour window even after the account's password had already legitimately changed through the other path.

The `resetPasswordToken`/`resetPasswordExpires` fields live on `IUser` ([users.md](./users.md#the-users-table-is-shared-across-modules)), dropped by `sanitize()` and `toPublicUser()` the same way `password`/`tokenVersion` are - never returned to a client.

## Google OAuth flow

```
Frontend  GET /auth/google?userType=<individual|organization>
              │  googleInitiate: builds a Google OAuth URL, `state=<userType>`, returns { url } (201 — unusual for a GET, see known-issues.md)
              ▼
Frontend redirects the browser to that Google URL (full page nav, out of this API's control)
              │  user authenticates with Google
              ▼
Google redirects to  GET /auth/google/callback?code=...&state=<userType>
              │  passport.authenticate("google", { session: false, failureRedirect: "auth/login/failed" })
              │    → passport.ts's GoogleStrategy verify callback:
              │      - extracts email from the Google profile (no email ⇒ done(Error))
              │      - re-reads `req.query.state` as `userType` (the same value googleInitiate embedded)
              │      - authService.findOrCreateGoogleUser({ email, name, userType }):
              │          existing account with this email? return it as-is (userType from THIS login is discarded if the account already existed)
              │          else: create one with toUserType(userType) (see users.md), with a random unusable
              │            bcrypt-hashed password (crypto.randomBytes(20))
              ▼
googleCallback: issueOAuthSession(res, req.user) signs the REAL Token (httpOnly),
              │  THEN sets `OAuthLoginInitiated=true` (5-min expiry, NOT httpOnly, SameSite=Lax), redirects (302) to env.successURL
              ▼
Frontend's landing page (per its own spec) detects OAuthLoginInitiated on mount, calls  GET /auth/login/success
              │  loginSuccess is now requireAuth-gated: the Token cookie googleCallback just set on the redirect response
              │    is already present on this next request (browsers store Set-Cookie headers from redirect responses
              │    same as any other response), so requireAuth resolves req.auth.email from it like any other protected route
              │  looks the user back up by req.auth.email, clears OAuthLoginInitiated
              ▼
200 { message: LOGIN_SUCCESS, user: <sanitized> }
```

`GoogleStrategy` is registered with `passReqToCallback: true` specifically so the verify callback can reach `req.query.state` — that's the only reason `req` is threaded through. `state` is used here purely as a way to smuggle `userType` through Google's redirect round-trip, not as a CSRF nonce (Google's OAuth `state` param is conventionally for CSRF protection; this app repurposes it for a different, unrelated value, and does **not** validate the callback's `state` against what `googleInitiate` originally issued — there is no CSRF check on this flow).

**`GET /auth/login/success` reachability: fixed.** It used to call `authService.signToken(...)` directly off `req.user`, assuming Passport's auth artifact from the *earlier* `/auth/google/callback` request was still available - it never was, since `session: false` means nothing persists `req.user` across the redirect to a fresh request, so this route always hit its `401` branch in real traffic. The actual session issuance (`issueOAuthSession` - signs the JWT and sets `Token`; the readable `userName`/`isLoggedIn`/`userType` cookies it also set at first were later dropped) moved into `googleCallback`, the one request in this handshake that legitimately has `req.user`. `loginSuccess` is now just another `requireAuth`-gated route, reading the `Token` cookie `googleCallback` already set rather than depending on `req.user` at all. Verified live (not just read from source) - see `tests/auth.test.ts`'s "GET /auth/login/success" tests, which confirm the route is reachable given a valid `Token` cookie and 401s without one.

## `signToken` and session revocation

```ts
jwt.sign({ User: { id: email }, tokenVersion }, env.JWT_SECRET, { expiresIn: THIRTY_DAYS_MS / 1000 })
```

The JWT now expires — `expiresIn` is derived from `THIRTY_DAYS_MS` (exported from [auth.cookies.ts](../../src/modules/auth/auth.cookies.ts), the same constant the `Token` cookie's own `expires` is built from), so the token and the cookie carrying it always lapse at the exact same instant. This alone only bounds how long a leaked token stays valid (up to 30 days); actually killing a session on demand needed something more, which is what `tokenVersion` is for.

Every account has a `tokenVersion` (default `0` - see [users.md](./users.md#the-users-table-is-shared-across-modules)), embedded in the JWT payload at sign time. [`requireAuth`](../../src/middleware/auth.ts) compares the token's `tokenVersion` against the DB's current value on every request and rejects a mismatch - so bumping a user's `tokenVersion` immediately invalidates every token issued before that point, not just ones that have naturally expired. Three things bump it:
- **`POST /auth/update`** (password change) — see above; always bumps, unconditionally logging out every existing session on that account.
- **`POST /auth/reset-password`** — see above; same reasoning as `/auth/update`, a password change should never leave old sessions alive.
- **`GET /auth/logout`** — see below; bumps only the account the cookie being cleared actually belonged to.

Nothing else bumps it — signing in on a second device, for instance, does not invalidate the first device's session; `tokenVersion` is a blunt "kill everything" tool, not per-device session tracking.

The payload's nested shape (`{ User: { id: <email> }, tokenVersion }`) is decoded as `decoded.User.id`, and that value - despite the field name `id` - **is the user's email**, not the account's `id`. `requireAuth` exposes it as `req.auth.email`, which is the correctly-named surface; the `User.id` naming inside the JWT payload itself is the confusing part, worth knowing if you're ever debugging a decoded token by hand.

**Shipping this logs every existing session out.** A `Token` cookie issued before this change has no `tokenVersion` in its payload at all (`undefined`), which never equals a real user's `0`-or-higher `tokenVersion` — so `requireAuth`'s comparison fails for every pre-existing cookie the first time it's checked post-deploy. That's the intended, one-time cost of turning on revocation, not a bug to patch around.

## `requireAuth` middleware

[src/middleware/auth.ts](../../src/middleware/auth.ts), now `async`: reads `req.cookies.Token` → `401 UNAUTHORIZED` if absent → `jwt.verify(token, env.JWT_SECRET)` → `401` (generic, same message) if verification fails for any reason (expired, malformed, wrong secret) → **`userService.findTokenVersion(decoded.User.id)`** → `401` if there is no such account, or its `tokenVersion` differs from the token's → sets `req.auth = { email: decoded.User.id }` → `next()`. Consumers type their handler as `asyncHandler<AuthenticatedRequest>(...)` to get `req.auth.email` without an assertion, same as before.

**This is now the one DB read on every authenticated request** - a deliberate architecture trade-off (a few ms of latency per protected call) chosen specifically to get real, on-demand revocation instead of only a time-boxed token; see [known-issues.md](./known-issues.md#auth) for the reasoning. The query selects only `token_version`.

Protected routes using it include the `/user` profile routes ([users.md](./users.md)), the organization `/me`, dashboard and follow routes ([organizations.md](./organizations.md)), every event route except `GET /events` ([events.md](./events.md)), `POST /uploads/event-covers` and `GET /auth/login/success`. `GET /events` uses `optionalAuth`, which reads the same cookie but never rejects. In `auth`, only `GET /auth/login/success` requires it (you can't require a token to sign in).

## `GET /auth/logout`

No auth check required, no body — but now `async` and does real work: `authService.verifyTokenLoosely(req.cookies?.Token)` tries to decode the cookie (swallowing any failure — missing, expired, malformed, all treated the same as "nothing to revoke"); if it decodes to a real email, `authService.bumpTokenVersion(email)` runs **before** the cookies are cleared, so that account's `tokenVersion` moves and every outstanding token for it (including the one just used to call logout) stops passing `requireAuth`. Then, same as before: overwrites `Token`/`userName`/`isLoggedIn`/`userType` with `clearedCookieOptions(...)` (`expires: new Date(0)`) — `Token` cleared `httpOnly: true`, the other three `httpOnly: false`, matching how OAuth's `loginSuccess` originally set them. It clears `userName`/`isLoggedIn`/`userType` even though no login path sets them any more, which is deliberate: it cleans up sessions that predate those cookies being dropped. Always `200`, regardless of whether the caller was actually logged in — logout never fails, it just has nothing to revoke server-side if the cookie was already garbage or absent.

## Cookie option builders (`auth.cookies.ts`)

All three (`httpOnlyCookieOptions`, `readableCookieOptions`, `clearedCookieOptions`) build on one `baseCookieOptions()` so their flags cannot drift apart again.
That base derives its values from the environment rather than hardcoding them:

- `sameSite: "lax"` everywhere, **not** `"none"`.
  The frontend and this API share one registrable domain in every environment (`www`/`api` under `karmacircle.org`, `dev`/`api.dev` under it too, and `localhost:3000`/`localhost:5050`, where differing ports do not make requests cross-site).
  Same-site requests carry `Lax` cookies normally, and `Lax` keeps the CSRF protection that `"none"` switches off.
  The Google OAuth callback still works, because `Lax` cookies may be *set* on a top-level navigation and every later call is a same-site XHR.
- `secure` follows `ORIGIN_URL`'s scheme, so it is on for every deployment and off for plain-HTTP localhost.
  This removes the old "login works but nothing persists" trap where `Secure` cookies were silently dropped over `http://localhost`.
- `domain` is set from `env.ORIGIN_DOMAIN` and **omitted entirely when that is empty**, producing a host-only cookie.
  Local dev must leave `ORIGIN_DOMAIN` empty: Chrome rejects an explicit `Domain=localhost`.
  Deployments set it to the shared registrable domain (`.karmacircle.org`) so one cookie covers the frontend and API subdomains.

## What's known-broken here

See [known-issues.md](./known-issues.md#auth) for the full list. JWT expiry and session revocation, and `GET /auth/login/success`'s reachability, are **fixed** (see above), as are the `Token` cookie's split `httpOnly` behaviour and the hardcoded `Secure`/`SameSite=None` flags that made local cookie testing impossible. The frontend's profile-completion and profile-update calls now have matching backend routes too, see [users.md](./users.md) and [api-contract.md](./api-contract.md).
