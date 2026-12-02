# Authentication

Covers sign in, sign up, forgot/reset password, Google OAuth, logout, and the route guard that keeps logged-in users off the auth pages.
For where the resulting session state is stored, see [state-management.md](./state-management.md).

## One unified flow, two entry routes

There is a single page, [apps/web/src/features/authentication/pages/Auth.tsx](../../apps/web/src/features/authentication/pages/Auth.tsx), that handles both signing in and signing up.
It is lazy-loaded and mounted at both `/auth/signin` and `/auth/signup` in [routesConfig.tsx](../../apps/web/src/app/routes/routesConfig.tsx), wrapped in `DonotRenderWhenLoggedIn` (see below).
Both routes are kept only so existing links/bookmarks to either still work — which route a visitor arrives on has no effect on the flow itself, since the page always starts at the same first step.

The flow has three steps, tracked as local state (`step: "email" | "signin" | "signup"`), not three separate pages:

1. **`"email"`** — the step every visitor sees first by default, regardless of which route they landed on. Choose "Individual" or "Organization" (`userType`, one shared tab control — defaults to "Individual"), enter an email, and press Continue.
   The auth page's left panel shifts its account-specific message and benefits with this choice.
   An existing account keeps its saved type when the visitor signs in.
   **Exception (October 2026):** arriving with an `email` string in router `state` — currently only `ResetPassword.tsx`'s post-reset redirect does this — skips `"email"` entirely and mounts straight onto `"signin"` with that email locked in, on the reasoning that a successful reset already proves the account exists, so there's nothing left for `CheckEmailExists` to tell the flow.
   See "Forgot password / reset password" below.
2. Continue calls `CheckEmailExists(email)` (`KarmaCircleApi.ts`, `GET /auth/check-email`, no auth). Only a clean `200` response with a boolean `exists` field is trusted to pick a step: `true` advances to **`"signin"`**, `false` advances to **`"signup"`**. A broken or unreachable check (bad status, missing/non-boolean `exists`) shows an error toast and leaves the flow on `"email"` instead of guessing — it used to fail open to `"signup"`, which silently sent existing users through account creation whenever the check itself was broken (e.g. a misconfigured `VITE_API_URL` resolving every endpoint to a relative, same-origin URL).
3. **`"signin"`** shows the email, already filled in and disabled (not editable — a Back button returns to `"email"` to change it), plus a password field and a "Sign In" button.
4. **`"signup"`** shows the same disabled, pre-filled email, plus a name field (labeled "Full name" or "Organization name" depending on the step-1 tab choice) and a password field with a live strength meter, and a "Sign Up" button.

Neither of steps 2/3 renders a "Don't have an account? Sign up" / "Already have an account? Log in" link — the point of checking the email first is that the visitor never has to make that choice themselves.
A duplicate the live check missed (e.g. a race with another signup for the same email) can still come back from the final signup submit as a 409; `useAuth.ts` maps that onto `errors.email`, and the page reacts by stepping back to `"email"` so the error has somewhere to render.

The `"signin"` step's "Forgot password?" is a real link to `/auth/forgot-password`, and passes the email already entered on that step along in router `state` (not a query param — it's personal data) so the reset page opens with it pre-filled — see "Forgot password / reset password" below.

## The `useAuth` hook

[apps/web/src/features/authentication/hooks/useAuth.ts](../../apps/web/src/features/authentication/hooks/useAuth.ts) is the single entry point `Auth.tsx` calls for the final submit on both the `"signin"` and `"signup"` steps: `useAuth("signin", returnTo)` or `useAuth("signup", returnTo)`, selected by whichever step the flow is currently on.
`returnTo` is an already-checked path or `null` (see "Returning after sign-in").
It returns `{ authenticateUser, loading }`.

`authenticateUser(credentials, setErrors)` does, in order:
1. Bails out (no-op) if `checkInternetConnection()` reports offline.
2. Validates `credentials.email` via `validateEmail()` (`features/authentication/utils/validateEmail.ts` — a thin wrapper around `emailRegex` from `statics/Constants.ts`). On failure, sets a field-level error via `setErrors` and returns.
3. Validates `credentials.password`, differently per `authType`:
   - **Sign-in:** only checks the field is non-empty (`"Password is required"` on failure). Actual credential correctness is left entirely to the backend's `LoginUser` response.
   - **Sign-up:** checks `credentials.password` against `passwordRegex` (`statics/Constants.ts` — 8+ chars, at least one digit, one lowercase, one uppercase letter; exported so `Auth.tsx`'s live strength meter can read the same rule).
   Either way, this client check happens before any network call is made.
4. Sets `loading = true`, then calls `LoginUser(credentials)` or `RegisterUser({ ...credentials, userType: credentials.userType.value })` from `KarmaCircleApi.ts`. `userType` is only unwrapped from its `{value, label}` shape for sign-up.
5. On `response.status` 200/201: shows a success toast, dispatches `updateUserData({ ...response.data.user, isLoggedIn: true })` to Redux, then clears `loading` and navigates.
   `destinationAfterAuth(returnTo, isNewOrganization)` in `utils/returnPath.ts` decides: a brand-new organization always goes to `/organization/setup`, everyone else goes back to the `returnTo` page (history replaced) when there is one.
   With no `returnTo` the destination is `/` in every case **except a brand-new organization sign-up, which goes to `/organization/setup`** - its record exists but is in draft, so it is invisible everywhere else until the required details are filled.
   The navigate used to sit behind a fixed 1000ms `setTimeout` (to let the toast breathe); a later fix moved it to fire in the same tick as the dispatch instead, reasoning that a synchronous navigate would change the route (and unmount `Auth`) before `DonotRenderWhenLoggedIn`'s guard — which fires `<Navigate to="/" />` the instant Redux `isLoggedIn` flips true — ever got a chance to re-evaluate. **That didn't hold**: same-tick ordering of a `dispatch()` and a `navigate()` call doesn't guarantee which one's resulting render (or, worse, which one's effect) commits last, and `<Navigate>` fires its own redirect from an unguarded `useEffect` regardless of source order — instrumenting `history.pushState` showed the guard's `navigate("/")` landing a couple of milliseconds *after* this one, silently overwriting it. Fixed at the guard instead (see below): `DonotRenderWhenLoggedIn` now only redirects based on the `isLoggedIn` value it saw at mount, so a login/signup succeeding while it's already mounted can no longer race this navigate — this call is once again just a plain, unguarded `navigate()`, no ordering trick required. The app-level Toaster keeps the success toast on screen across the navigation regardless.
That page opens by *asking* whether the organization wants to do this now rather than by presenting the form: setting the profile up is optional, and "Maybe later" returns to `/` (see [organizations.md](./organizations.md)).
6. Otherwise: shows an error toast with `response?.data?.message` and clears `loading`. On sign-up specifically, if that message is exactly the backend's `409 USER_ALREADY_EXISTS` text, also sets `errors.email` to it — see "the `"signup"` step reverting to `"email"`" above.

`Auth.tsx` disables the current step's submit `<Button>` while `loading` is true or while any required field for that step is empty, and shows a `ClipLoader` spinner via the shared `Button` component's `isLoading` prop.

## The `"email"` step's live duplicate check

Validates `credentials.email` via the same shared `validateEmail()` (`features/authentication/utils/validateEmail.ts`), then — if the format passes — calls `CheckEmailExists(email)` before deciding which of `"signin"`/`"signup"` to advance to. The Continue button is disabled whenever `credentials.email` is empty **or** fails `validateEmail()` — a malformed but non-empty address (e.g. `tamal@semen333`, no TLD) can't even be clicked through — and shows a loading state while the check-email call is in flight.

## The `"signup"` step

Before calling `authenticateUser`, the form trims `credentials.name` and validates it against `nameRegex` (`statics/Constants.ts` — letters and single spaces only, no digits or punctuation); on failure it sets `errors.name` and does not call `authenticateUser` at all. The name input also strips any non-letter/space character out of every keystroke (and pasted text) as it's typed. The actual pass/fail gate on the password is still `useAuth.ts`'s `passwordRegex` check — `Auth.tsx` additionally renders a live strength meter (`getPasswordStrength`, same file) under the password field: "Weak" (doesn't yet meet `passwordRegex`'s 8-char/upper/lower/digit minimum), "Medium" (meets it), or "Strong" (meets it, 12+ chars, and has a symbol) — a UX hint layered on top of the one real rule, not a second gate.

## Field-level validation display

Neither this page nor `useAuth.ts` uses [useValidation.ts](../../apps/web/src/features/authentication/hooks/useValidation.ts) — that hook is a much more thorough validator (see below) that's actually wired into [useFormLogic.ts](../../apps/web/src/features/authentication/hooks/useFormLogic.ts), a hook nothing currently calls (see [known-issues.md](./known-issues.md)).
`Auth.tsx` instead just renders whatever `errors.email`/`errors.password` the checks inside `useAuth.authenticateUser` set (plus `errors.name`, set locally by the `"signup"` step's own check above), directly under each input as a `<p>`.

## `useValidation.ts` and `useFormLogic.ts` (currently unused)

[apps/web/src/features/authentication/hooks/useValidation.ts](../../apps/web/src/features/authentication/hooks/useValidation.ts) is a much richer form validator supporting both an "individual" signup shape and a "organization" signup shape (name/tagline/description length bounds, slug format rules, address/pincode checks, website URL format).
It returns an array of `{ error, message, field }` objects, or `{ error: false, message: "" }` if clean.
[apps/web/src/features/authentication/hooks/useFormLogic.ts](../../apps/web/src/features/authentication/hooks/useFormLogic.ts) wraps a generic submit handler around this validator, driven by the Zustand `isLoading` flag, and exports two ready-made initial-state shapes: `individualInitialFormState` and `organizationInitialFormState`.
Together these look like the intended, more complete signup flow (with organization-specific fields like `tagLine`) — but `Auth.tsx` does not use either of them today.
Treat this pair as the design to converge toward if you're asked to build out full organization-signup fields, not as dead code to delete without checking with the team first.

## Forgot password / reset password

Two pages, both lazy-loaded and routed under `DonotRenderWhenLoggedIn` alongside `Auth`:

1. **`/auth/forgot-password`** ([apps/web/src/features/authentication/pages/ForgotPassword.tsx](../../apps/web/src/features/authentication/pages/ForgotPassword.tsx)) — reached from `Auth.tsx`'s `"signin"` step, which passes the already-entered email through router `state` so this page's email field starts pre-filled (a hand-typed visit to the route just starts empty). A single email field; on submit, `ForgotPassword(email)` (`KarmaCircleApi.ts`, `POST /auth/forgot-password`) always resolves the same way whether or not that email has an account (see [apps/api/docs/specs/auth.md](../../apps/api/docs/specs/auth.md)), so this page always swaps to a "check your inbox" confirmation on success rather than branching on account existence.
2. **`/auth/reset-password/:token`** ([apps/web/src/features/authentication/pages/ResetPassword.tsx](../../apps/web/src/features/authentication/pages/ResetPassword.tsx)) — the destination of the link the backend emails. `:token` is the raw, single-use reset token, read via `useParams()`, never typed in by hand. New-password + confirm-password fields (`passwordRegex`, same rule as sign-up), a live strength meter shared with `Auth.tsx`'s `"signup"` step, and on success a redirect to `/auth/signin` after a short delay. **The redirect carries `email` in router `state`** (October 2026) — `POST /auth/reset-password`'s `200` response now includes the account's `email` (resolved server-side off the token, which is all this page otherwise has), and `Auth.tsx`'s `"email"` step reads that state to open straight to `"signin"` with the email already locked in, instead of landing the visitor back on a blank email field one step before the one they actually need. See [apps/api/docs/specs/auth.md](../../apps/api/docs/specs/auth.md#post-authforgot-password-and-post-authreset-password). An invalid/expired/already-used token comes back as a `400`, shown as a banner with a link back to `/auth/forgot-password` to request a new one.

Neither page touches Redux or sets a cookie — resetting a password only lets the visitor sign in normally afterward, it doesn't sign them in itself. See [apps/web/src/features/authentication/SPEC.md](../../apps/web/src/features/authentication/SPEC.md#pagesforgotpasswordtsx--reset-flow-step-1) for the full client-side detail, and [apps/api/docs/specs/auth.md](../../apps/api/docs/specs/auth.md) for the reset token's server-side lifetime, storage, and single-use behavior.

## Returning after sign-in

A page that needs a visitor to sign in first navigates to `/auth/signin` with `{ returnTo: "/path" }` in router state.
Today the one caller is the event page's join button (see [events.md](./events.md#a-signed-out-visitor-presses-join)).
`utils/returnPath.ts` owns the rules.
`safeReturnPath` accepts only a path on this site: it refuses another origin, a protocol-relative address, a scheme, a backslash or control character, and any `/auth` page.
`returnPathFromState` applies it to what `Auth.tsx` was opened with.

- **Email sign-in or sign-up:** `useAuth` navigates through `destinationAfterAuth`: to the path with `replace`, so Back does not return to the form, except that a brand-new organization signing up goes to `/organization/setup` instead of the page.
- **Google:** the redirect leaves the site and drops router state, so `handleGoogle` calls `rememberReturnPath`, which keeps the path in `sessionStorage` under `karmacircle:auth-return-path` (this tab only), or removes an older one when there is none.
  `Home.tsx` calls `takeReturnPath` after a successful OAuth completion, which reads, removes and re-checks it.
  Blocked storage just means ending on the home page.
  A Google sign-up as an organization cannot be told from a sign-in at that point, so it returns to the event and does not reach `/organization/setup`.
- **Forgot password:** the target is not carried to the reset pages, so a visitor who resets a password does not return to it (see [known-issues.md](./known-issues.md#events---open-points-2026-11-26)).

## Google OAuth

`handleGoogle()`, rendered only on the `"email"` step (it's a parallel entry point, not something layered onto the password/name steps), calls `GoogleAuth()` (`KarmaCircleApi.ts`, `GET /auth/google`) and full-page-redirects (`window.location.href = response`) to the URL the backend returns.
If no URL comes back it stops there (`GoogleAuth` has already alerted the visitor); otherwise it remembers any `returnTo` first.
The backend is expected to redirect back to the frontend after auth and set an `OAuthLoginInitiated` cookie; [Home.tsx](../../apps/web/src/features/landing-home/pages/Home.tsx) checks for that cookie on mount and, if present, calls `successCallback()` (`GET /auth/login/success`) to fetch the now-authenticated user and dispatch `updateUserData(...)` + `toggleUserLogin()` into Redux.
This means a Google sign-in only "completes" on the frontend if the user lands back on `/` — landing anywhere else after the OAuth redirect would skip this step.

## Logout

`Logout()` remains available from `Navbar.tsx` and the unrouted `UserProfile.tsx` prototype.
The removed sparse profile page no longer adds a logout path.
Navbar clears local storage and dispatches `resetUserData()` on success.
There is no shared `useLogout()` hook — consider extracting one if you need to touch this again, so the cleanup steps stay consistent.

## Route guard: `DonotRenderWhenLoggedIn`

[apps/web/src/features/authentication/components/DonotRenderWhenLoggedIn.tsx](../../apps/web/src/features/authentication/components/DonotRenderWhenLoggedIn.tsx) is a HOC (`DonotRenderWhenLoggedIn(Component)`) applied to `Auth` (both `/auth/signin` and `/auth/signup`), `ForgotPassword` (`/auth/forgot-password`), and `ResetPassword` (`/auth/reset-password/:token`) in `routesConfig.tsx`.
It redirects to `/` (`<Navigate to="/" replace />`) if the Redux `isLoggedIn` selector was truthy **at mount** — captured once into a `useRef` on the first render, not read live on every render. That distinction matters: `useAuth.ts`'s `authenticateUser` also flips `isLoggedIn` to `true` on a successful login/signup while this guard is already mounted (the user is sitting on `/auth/signin` or `/auth/signup`), and it already calls its own `navigate()` for that transition (to `/` or, for a new organization, `/organization/setup`). An earlier version of this guard read `isLoggedIn` live, so that same state flip also made it render `<Navigate to="/">` — and since `<Navigate>` fires its own redirect from an unguarded `useEffect`, the two navigations raced, with the guard's `navigate("/")` frequently landing a couple of milliseconds after `useAuth.ts`'s and winning, silently bouncing every new organization signup back to `/` instead of `/organization/setup` (see the note in "The flow, step by step" above). Reading `isLoggedIn` only at mount fixes this at the source: the guard's job is "redirect someone who *arrived* here already authenticated" (e.g. a Google OAuth redirect back to `/auth/signin` with the session cookie already set), not "react to every future authentication that happens while mounted" — the latter is already `useAuth.ts`'s job. One tradeoff worth knowing: if `isLoggedIn` flips true via some other means entirely while this page is sitting open (e.g. another tab logging in and a cross-tab storage sync) rather than through this page's own `useAuth` call, this guard will no longer catch that and redirect — an accepted, currently-unhit edge case.
Previously also required `Cookies.get("Token")`, dropped August 2026 — that cookie is `httpOnly` for Google OAuth sessions (see `issueOAuthSession` in `apps/api/src/modules/auth/auth.controller.ts`), so it's never visible to client JS and the old condition could never pass for a Google-authenticated user, letting them land back on the sign-in page. See [state-management.md](./state-management.md#authentication-checks-across-routed-ui).
It applies to the authentication pages only.
[RequireSignIn](../../apps/web/src/features/authentication/components/RequireSignIn.tsx) is the opposite guard: it redirects a signed-out visitor to `/auth/signin` on `/user/setup`, `/events/mine`, `/organization/events/new`, and an event's edit and attendee pages.
`/dashboard` and `/organization/setup` carry no route guard, so those pages handle a signed-out visitor themselves.
Superseded, 2026-11-30: this section said there was no "require login" guard.

## Small auth-adjacent utilities

- [PasswordToggle.ts](../../apps/web/src/features/authentication/utils/PasswordToggle.ts) exports `passwordToggle`/`confirmPasswordToggle`, simple `"password" ↔ "text"` togglers for an input's `type`. Not currently used by `Auth.tsx` — it inlines its own `showPassword` state and swaps `FaEye`/`FaEyeSlash` icons directly instead.
- [RenderErrorMessage.tsx](../../apps/web/src/features/authentication/components/RenderErrorMessage.tsx) exports `renderErrorMessage(fieldName, formState)`, meant to render all `formState.errors` matching a given field (the shape `useValidation.ts` produces). Only meaningful once a page adopts `useValidation`/`useFormLogic`; not used by `Auth.tsx`.
- [AuthButton.tsx](../../apps/web/src/features/authentication/components/AuthButton.tsx) is a reusable "Sign In ⇄ Sign Up" submit button + toggle link that infers which mode it's in from `window.location.pathname`. Not currently rendered by `Auth.tsx` (it builds its own submit button inline, and doesn't need a mode-toggle link at all now that the flow decides the mode itself) — it appears to be an earlier version of the same UI.

## Types

This entire folder is TypeScript. See [authentication/SPEC.md](../../apps/web/src/features/authentication/SPEC.md#types) for the full breakdown — the feature's own `AuthType`/`Credentials`/`SignupFormState` types, and the shared `UserType`/`AuthTypeOption` in `apps/web/src/types/user/`.

## Persisted session validation

`SessionBootstrap` runs after `PersistGate` and checks a remembered login in the background.
Public pages and the navbar render at once from the remembered state.
Only the route guards (`RequireSignIn`, `DonotRenderWhenLoggedIn`) show the shared `AppLoading` until the check ends, read through `useSessionChecking()` in `utils/sessionStatus.ts`.
Superseded 2026-12-02: the whole app used to wait on this check, which showed a spinner for several seconds when the database was waking up.
It fills the viewport with the existing warm surface, dot wordmark, and a small brand spinner, with screen-reader loading status and reduced-motion support.
It adds no artificial delay and exposes no session-checking jargon.
`restoreSession()` verifies remembered login through `GET /user/profile`, refreshing Redux on success.
A 401 clears stale login through `clearRejectedSession()`; connection and server errors preserve login.
The shared fetcher and `updateUserProfile()` also clear sessions rejected during use, unless Redux has already moved to a newer user snapshot.
`RequireSignIn` redirects signed-out visits to `/user/setup` and the other guarded routes (listed under the route guard above) to `/auth/signin` with history replacement.
