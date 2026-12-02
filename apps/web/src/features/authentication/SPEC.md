# Authentication — Feature Spec

Colocated, implementation-level companion to [docs/specs/authentication.md](../../../../../docs/specs/authentication.md).
That file is the short cross-feature summary meant to be read alongside the other features; this file is the deep reference meant to be read by an AI agent that is about to edit code inside `src/features/authentication/`.
Read [docs/specs/state-management.md](../../../../../docs/specs/state-management.md) and [docs/specs/api-integration.md](../../../../../docs/specs/api-integration.md) first if you haven't — this feature is the primary writer of Redux user state and a primary caller of the auth endpoints described there.
Read [docs/specs/known-issues.md](../../../../../docs/specs/known-issues.md) too; several items below are duplicated from it on purpose so this file is self-contained.

## What this feature is responsible for

Everything involved in turning an anonymous visitor into a session with a `Token` cookie and a populated Redux `user` slice: the unified sign-in/sign-up form, the forgot-password/reset-password flow, Google OAuth kickoff, the client-side field validation that runs before any of these paths' network calls, and the route guard that keeps an already-authenticated visitor off `/auth/signin`, `/auth/signup`, `/auth/forgot-password`, and `/auth/reset-password/:token`.
Logout is **not** owned by this feature — there is no `useLogout` hook or logout button here.
`Logout()` (the API call) lives in `src/services/KarmaCircleApi.ts` and is invoked by the routed `components/Navbar.tsx` plus the unrouted legacy `features/onboarding-profile/pages/UserProfile.tsx` prototype. The active navbar owns the user-facing logout flow; see [state-management.md](../../../../../docs/specs/state-management.md).
If you're asked to fix or centralize logout, you'll be working outside this folder.

## Why it's shaped this way

The backend ([apps/api](../../../../../apps/api), this repo's other app) is the actual source of truth for whether credentials are valid; client-side validation here exists purely to reduce round-trips for obviously-bad input (empty fields, malformed email, weak password) and to give inline field-level feedback rather than a single toast.

As of the unified-auth-flow change (August 2026), there is exactly **one** live auth page, `pages/Auth.tsx`, instead of separate `SignIn.tsx`/`SignUp.tsx` pages — see "One unified flow, two entry routes" in [docs/specs/authentication.md](../../../../../docs/specs/authentication.md) for the product rationale (the visitor shouldn't have to know or say up front whether they already have an account; the app checks their email and routes them itself).
The codebase still carries two competing *validation* designs — a minimal one wired into `Auth.tsx` (`useAuth.ts`) and a much fuller one that never got wired in (`useValidation.ts` + `useFormLogic.ts`, see below) — which is the most important thing to understand before touching this folder beyond the page itself: **there are two parallel, non-interoperating auth-validation systems here, and only one of them runs in production.**
Do not assume both are exercised by any given change.

## File manifest

| File | Role | Actually used by a live page? |
|---|---|---|
| `pages/Auth.tsx` | The single unified sign-in/sign-up flow — three steps (`"email"` → `"signin"` or `"signup"`) driven by local `step` state, not three separate routes/pages | ✅ yes — routed at both `/auth/signin` and `/auth/signup` |
| `hooks/useAuth.ts` | The validator + submit handler `Auth.tsx` calls for the final `"signin"`/`"signup"` step submit | ✅ yes |
| `hooks/useValidation.ts` | Fuller, unused validator (individual + organization shapes) | ❌ no |
| `hooks/useFormLogic.ts` | Unused generic submit-handler hook built on `useValidation.ts`; also the only place `individualInitialFormState`/`organizationInitialFormState` are defined | ❌ no |
| `pages/ForgotPassword.tsx` | Step 1 of the reset flow — email field, calls `ForgotPassword()` (`KarmaCircleApi.ts`), always shows the same "check your inbox" confirmation regardless of whether the email had an account | ✅ yes — routed at `/auth/forgot-password` |
| `pages/ResetPassword.tsx` | Step 2 of the reset flow, opened from the emailed link — reads the raw token from the `:token` route param, new-password + confirm-password fields, calls `ResetPassword()` (`KarmaCircleApi.ts`) | ✅ yes — routed at `/auth/reset-password/:token` |
| `utils/validateEmail.ts` | The single email-format check (`validateEmail(email)`) shared by `Auth.tsx`, `useAuth.ts`, and `ForgotPassword.tsx` — wraps `emailRegex` from `statics/Constants.ts` | ✅ yes |
| `utils/returnPath.ts` | The way back after sign-in: `safeReturnPath`, `returnPathFromState`, `destinationAfterAuth` (a new organization still goes to setup), `rememberReturnPath`, `takeReturnPath` (unit tested in `returnPath.test.ts`) | ✅ yes, used by `Auth.tsx` and `landing-home`'s `Home.tsx` |
| `utils/passwordStrength.ts` | `getPasswordStrength()` + `PASSWORD_STRENGTH_META`, the live password-strength meter logic — shared by `Auth.tsx`'s `"signup"` step and `ResetPassword.tsx` (extracted out of `Auth.tsx` when `ResetPassword.tsx` needed the identical meter, so the two can't drift) | ✅ yes |
| `components/AuthFieldKit.tsx` | `inputClasses` (the shared text-input Tailwind class string) + `RequiredMark` (the label asterisk) — shared by all three live pages so their fields can't visually drift apart | ✅ yes |
| `components/DonotRenderWhenLoggedIn.tsx` | Route-guard HOC wrapping `Auth`, `ForgotPassword`, and `ResetPassword` in `routesConfig.tsx` | ✅ yes |
| `components/AuthLayout.tsx` | Auth's half of the shared page shell: account-aware left-panel copy/value props and the `--auth-accent` CSS vars. `Auth.tsx` passes its selected `UserType` until the email check identifies an existing account; sign-in then returns the generic panel copy. The frame itself (dark panel, cream form surface, wordmark placement, the 900px breakpoint where the left panel drops) is `@components/layouts/SplitPanelLayout`, shared with organization setup. `Auth.tsx`/`ForgotPassword.tsx`/`ResetPassword.tsx` each pass their current form as `children`. Its root `<div>` also carries an `auth-page` class, which `styles/index.css` uses to scope the autofill-background override below. | ✅ yes |
| `components/AuthButton.tsx` | Unused alternate submit-button + "switch mode" component | ❌ no |
| `components/RenderErrorMessage.tsx` | Unused helper for rendering `useValidation`-shaped error arrays | ❌ no (only meaningful once `useValidation` is wired in) |
| `utils/PasswordToggle.ts` | Unused `password ⇄ text` input-type togglers | ❌ no (`Auth.tsx`/`ResetPassword.tsx` inline their own toggle logic instead) |
| `types/` (`enums.ts`, `interfaces.ts`, `types.ts`, re-exported by `index.ts`) | `AuthType` enum, `Credentials`/`AuthErrors`/`ValidationError`/`SignupFormState`/`ForgotPasswordPayload`/`ResetPasswordPayload`/`ResetPasswordResponse` interfaces, etc. — see "Types" below | ✅ yes — imported by every other file in this folder |

Five non-type files in this folder (`useValidation.ts`, `useFormLogic.ts`, `AuthButton.tsx`, `RenderErrorMessage.tsx`, `PasswordToggle.ts`) are not imported by anything that runs in the live app.
Per [known-issues.md](../../../../../docs/specs/known-issues.md), treat these as **the design to converge toward**, not dead code to delete on sight, if you're ever asked to build out the fuller organization-signup flow (tagline, description, address, slug/username, iframe) — that flow doesn't exist in the live page at all today, and this scaffolding is the closest thing to a spec for it.

## Types

This folder is fully TypeScript (`.ts`/`.tsx`) as of the auth+organizations conversion pass — see `apps/web/tsconfig.json`.
`types/` (split into `enums.ts`, `interfaces.ts` and `types.ts` behind an `index.ts` barrel) holds everything specific to this feature: the `AuthType` enum (`SignIn`/`SignUp`, passed into `useAuth`), `Auth.tsx`'s `Credentials`/`AuthErrors` shapes, `ForgotPasswordPayload`/`ResetPasswordPayload` (the request bodies `ForgotPassword()`/`ResetPassword()` in `KarmaCircleApi.ts` send — `ResetPassword.tsx` builds a `ResetPasswordPayload`-shaped object locally rather than importing the type there, since `KarmaCircleApi.ts` is shared code and shouldn't import a feature-specific type back), `ResetPasswordResponse` (the `POST /auth/reset-password` response shape — `ResetPassword.tsx` casts `response.data` to it locally for the same reason, rather than typing `KarmaCircleApi.ts`'s `Axios.post` generic), and the unused system's `ValidationError`/`ValidationResult`/`ValidatableCredentials`/`IndividualFormState`/`OrganizationFormState`/`SignupFormState` shapes.
`UserType` (the `"individual" | "organization"` enum) and `AuthTypeOption` (the `{ value, label }` option shape) live in `src/types/user/` instead, since `organizations` needs `UserType` too.
This feature's shared dependencies are all typed directly now, following the app shell and shared-layer conversion passes (see `docs/specs/architecture.md#typescript`): `src/statics/Constants.ts` (`authTypeOptions` types as `AuthTypeOption[]`), `src/utils/Toasts.ts`/`CheckInternetConnection.ts`, `src/services/KarmaCircleApi.ts`, the shared `Button` component, and the Redux `userSlice.ts`/Zustand `useAuth.ts` store.

## `pages/Auth.tsx`

Default export, function component, no props (rendered directly by the router — mounted at both `/auth/signin` and `/auth/signup`, see `docs/specs/authentication.md`).

**Local state:**
- `step` — `"email" | "signin" | "signup"`. Drives which of the three form bodies renders; starts at `"email"` regardless of which route mounted the page.
- `credentials` — `{ name: "", email: "", password: "", userType: authTypeOptions[0] }`. Defaults to **"Individual"** (`authTypeOptions[0]`) — a deliberate change from the old `SignUp.tsx`, which defaulted to "Organization" (`authTypeOptions[1]`) and had an open question in this file about whether that was intentional; "Individual" is the more common case and there's no product reason on record to default the other way.
- The email step's account-type tabs update `AuthLayout`'s left-panel message and value props. Existing accounts retain their saved type when the visitor signs in. `SplitPanelLayout` hides its left panel below 900px; the account-type tabs remain available on narrow screens.
- `errors` — `{}`, keyed by field name (`email`, `password`, `name`), populated by `useAuth`'s `authenticateUser` and (on the `"signup"` step) the local name-format check.
- `showPassword` — boolean, toggles the password `<input>`'s `type` between `"password"`/`"text"` and swaps the `FaEye`/`FaEyeSlash` icon. Shared across the `"signin"`/`"signup"` steps' password fields (only one is ever mounted at a time, so one boolean is enough).
- `checkingEmail` — boolean, drives the `"email"` step's Continue button loading state while `CheckEmailExists` is in flight. Kept separate from `useAuth`'s own `loading`, which only covers the final `"signin"`/`"signup"` submit.

**`returnTo`:** `returnPathFromState(location.state)`, set when a page sent the visitor here to sign in (the event page's join button), otherwise `null`.

**The `useAuth` call:** `const authType = step === "signup" ? AuthType.SignUp : AuthType.SignIn; const { authenticateUser, loading } = useAuth(authType, returnTo);` - called unconditionally on every render (same hook, same position), just with an argument that changes as `step` changes. This is what makes `useAuth`'s branching (password-strength gate vs. plain non-empty check, `LoginUser` vs. `RegisterUser`) automatically follow whichever step the flow is on, without the page needing two separate hook instances.

**Step `"email"`:** heading "Welcome to KarmaCircle"; a `role="tablist"` pair (Individual/Organization, `setUserType`) identical in markup to the old `SignUp.tsx` step 1's tabs; an email input; a Continue button (`disabled={!credentials.email || !isEmailFormatValid || checkingEmail}`, `isLoading={checkingEmail}`); an "or" divider; a "Continue with Google" button (`handleGoogle`, passes `credentials.userType?.value` the same way the old `SignUp.tsx` did; it does nothing more when no URL comes back, and otherwise calls `rememberReturnPath(returnTo)` before redirecting). Google is rendered **only** on this step - it's a parallel entry point, not something that belongs layered onto a password or name field the visitor is already committed to.

Submitting this step (`handleContinue`) runs, in order: `validateEmail()` (sets `errors.email` and stops on failure) → `CheckEmailExists(credentials.email)` (`KarmaCircleApi.ts`) with `checkingEmail` toggling around it → with a `200` and a boolean `exists`, `setStep("signin")` or `setStep("signup")`; a failed or malformed check shows an error toast and stays on `"email"`.

**Step `"signin"`:** a Back button (`← Back`, `handleBack`) above the heading; heading "Enter your password"; the email input, `value={credentials.email}`, `disabled`; a password input (`autoComplete="current-password"`) with the show/hide eye icon and a "Forgot password?" `Link` to `/auth/forgot-password` (a real link now — see `pages/ForgotPassword.tsx` below; it used to be inert `<span>` text with no route to point at); a "Sign In" button (`disabled={loading || !credentials.password}`). No "Sign up instead" link — landing here already means the app determined this email has an account, so there's nothing to choose.

**Step `"signup"`:** same Back button; heading swaps on `isIndividual` ("What's your name?" / "What's your organization called?"), which reads `credentials.userType` set back on the `"email"` step; the disabled, pre-filled email input; a name input (letters/spaces-only sanitization on every keystroke, same as old `SignUp.tsx` step 2); a password input with the live strength meter (`getPasswordStrength`, same file); a "Sign Up" button (`disabled={loading || !credentials.password || !credentials.name}`). No "Log in instead" link for the same reason as above.

**`handleBack()`:** `setStep("email")`, clears `credentials.password` (so a half-typed password from a previous attempt doesn't linger if the visitor comes back through a different step), clears `errors`. Deliberately does **not** clear `credentials.email`/`credentials.name`/`credentials.userType` — the point of Back is to let someone correct their email without losing anything else they'd already entered.

**The step-revert effect:** `useEffect(() => { if (step === "signup" && errors.email) setStep("email"); }, [step, errors.email])` — same purpose as the old `SignUp.tsx`'s identical effect: if the final signup submit comes back with a 409 the live check missed, the email field isn't on screen on the `"signup"` step, so step back to where it is.

**Disabled-field styling:** the shared `inputClasses` constant now carries `disabled:cursor-not-allowed disabled:border-gray-200 disabled:bg-gray-100 disabled:text-gray-500` so the locked-in email input on `"signin"`/`"signup"` reads as visibly non-interactive without a second, parallel class string to keep in sync.

## `hooks/useAuth.ts` — the live validator + submit handler

```js
export function useAuth(authType, returnTo = null) // authType: "signin" | "signup"
  → { authenticateUser(credentials, setErrors), loading }
```

Unchanged by the unified-flow change except for who calls it and how `authType` is chosen — see "The `useAuth` call" above. `authenticateUser` still runs, **in this exact order, each step short-circuiting the rest on failure**:

1. **Connectivity check.** `checkInternetConnection()` (`src/utils/CheckInternetConnection.ts`) — if `navigator.onLine === false`, **the function itself fires a raw `toast.error("Please check your internet connection")` directly** (not via `showErrorToast`) and returns `false`; `authenticateUser` then returns immediately with no field-level `errors` set.
2. **Email format.** `validateEmail(credentials.email)` (`utils/validateEmail.ts`), wrapping `emailRegex` from `src/statics/Constants.ts`. On failure: `setErrors(prev => ({...prev, email: emailError}))`, then return — no network call is made. (By the time `authenticateUser` runs from either `"signin"`/`"signup"` step, the email step has already validated format and existence once, so this branch is mostly a defensive re-check rather than something a normal user hits.)
3. **Password.** Branches on `authType`:
   - `authType === "signin"`: only checks `credentials.password` is non-empty, setting `errors.password = "Password is required"` on failure.
   - `authType === "signup"`: checks `credentials.password` against `passwordRegex` from `statics/Constants.ts` — `` /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z]).{8,}$/ ``, requiring 8+ characters, at least one digit, one lowercase, one uppercase letter. On failure: `setErrors`, field `password`, then return.
   Either branch short-circuits before any network call on failure.
4. **Sets `loading = true`**, then calls exactly one of:
   - `LoginUser(credentials)` (`KarmaCircleApi.ts`, `POST /auth/signin`, `withCredentials: true`) when `authType === "signin"`.
   - `RegisterUser({ ...credentials, userType: credentials.userType.value })` (`KarmaCircleApi.ts`, `POST /auth/signup`, `withCredentials: true`) when `authType === "signup"` — `userType` is unwrapped from its `{value, label}` option shape into a bare string **only here**.
5. **On `response.status === 200 || 201`:** `showSuccessToast(response?.data?.message)`, then `dispatch(updateUserData({ ...response.data.user, isLoggedIn: true }))`, then `setLoading(false)` and `navigate(...)` to whatever `destinationAfterAuth(returnTo, isNewOrganization)` returns (a brand-new organization to `/organization/setup`, otherwise `returnTo` with `replace`, otherwise `/`) - `isNewOrganization` being a signup whose `userType.value === UserType.Organization`. The navigate runs right after the dispatch, with no timer; the app-level Toaster preserves the success toast across the route change.
Superseded: this step said that navigating in the same tick was what stopped `DonotRenderWhenLoggedIn`'s `<Navigate to="/" />` from winning the race.
It did not; the guard now reads `isLoggedIn` only at mount (see the route guard below).
6. **Otherwise:** `showErrorToast(response?.data?.message)`, `setLoading(false)`. Maps a Zod-shaped `response.data.errors` array's `email`/`password` entries onto `setErrors`, and on `authType === "signup"` specifically, maps an exact `USER_ALREADY_EXISTS` message onto `errors.email` too (this is what triggers `Auth.tsx`'s step-revert effect above).

`useAuth` does not distinguish "email already exists" from "wrong password" from "server error" at the hook level — whatever `response?.data?.message` the backend sent is shown verbatim in the toast; there's no client-side mapping to friendlier copy.

## `pages/ForgotPassword.tsx` — reset flow, step 1

Default export, function component, no props, routed at `/auth/forgot-password` (wrapped in `DonotRenderWhenLoggedIn`, same as `Auth`). Reached from `Auth.tsx`'s `"signin"` step's "Forgot password?" link, which passes the email already entered there in router `state` (`<Link state={{ email }}>`) — never a query param, since it's the visitor's email.

**Local state:** `email` (seeded from `location.state.email` when the "signin" step handed one over, so the visitor doesn't retype the address they entered a step ago; `""` on a hand-typed visit to the route), `error` (single string, this page has exactly one field), `loading`, `submitted` (boolean — swaps the form for a confirmation message once the request has gone through).

**Submit (`handleSubmit`):** `validateEmail(email)` (same shared util `Auth.tsx` uses) → on failure, `setError` and stop, no network call. Otherwise `ForgotPassword(email)` (`KarmaCircleApi.ts`, `POST /auth/forgot-password`, no `withCredentials` — this endpoint sets no cookie). On `response.status === STATUSCODE.OK`, sets `submitted = true` regardless of whether the email actually had an account — the backend's response is deliberately identical either way (see `apps/api/docs/specs/auth.md`), and this page mirrors that rather than branching on it. On any other status, shows `response?.data?.message` as an inline field error (a malformed email past client validation, a `429` from `authLimiter` or `passwordResetLimiter`, or a server error if the email could not be sent — see that same spec).

**Confirmation view:** once `submitted`, replaces the form with "Check your inbox" copy naming the email that was submitted and the 1-hour expiry window. No auto-redirect — the visitor is expected to go check their email, not stay on this page.

A "← Back to sign in" link (`/auth/signin`) sits above both the form and the confirmation view.

## `pages/ResetPassword.tsx` — reset flow, step 2

Default export, function component, no props, routed at `/auth/reset-password/:token` (wrapped in `DonotRenderWhenLoggedIn`). Only ever reached by following the link `apps/api`'s `requestPasswordReset` emails — `:token` is read via `useParams()`, never typed in by a visitor.

**Local state:** `newPassword`, `confirmPassword`, `errors` (`{ newPassword?, confirmPassword?, token? }` — `token` doubles as the "this whole attempt failed" slot, rendered as a banner above the form rather than under a specific field, since an invalid/expired token isn't about either password field), `showPassword`, `loading`, `succeeded`.

**Submit (`handleSubmit`):** `passwordRegex.test(newPassword)` (same rule `useAuth.ts`'s `"signup"` branch uses) → on failure, `errors.newPassword`, stop. `newPassword !== confirmPassword` → `errors.confirmPassword`, stop. Neither check makes a network call. Otherwise `ResetPassword({ token, newPassword })` (`KarmaCircleApi.ts`, `POST /auth/reset-password`). On `STATUSCODE.OK`: `showSuccessToast`, `succeeded = true`, then a **1500ms `setTimeout`** navigates to `/auth/signin` (this page's success state is a full-sentence confirmation, not just a toast, so it stays on screen for a beat before the redirect), passing `response.data?.email` through router `state` (October 2026) — the backend resolves this off the token and hands it back in the same `200` response, since this page otherwise never has the visitor's email on hand. `Auth.tsx` reads that state and opens straight to its `"signin"` step with the email locked in, instead of the blank `"email"` step a bare `navigate("/auth/signin")` used to land on. On `STATUSCODE.BAD_REQUEST` (invalid/expired/already-used token — see `apps/api/docs/specs/auth.md`): `errors.token` is set from the backend's message, rendered in the banner alongside a "Request a new link" link back to `/auth/forgot-password`. Any other status falls into the same `errors.token` banner with a generic message.

Renders the same live password-strength meter as `Auth.tsx`'s `"signup"` step (`getPasswordStrength`/`PASSWORD_STRENGTH_META`, now shared via `utils/passwordStrength.ts` — see below), under the "New password" field only, plus a second, unmeddled "Confirm new password" field. `Auth.tsx`'s own signup step still has no confirm-password field; this page adds one specifically because a mistyped brand-new password here has no immediate way to notice (there's no existing password to double against, and the "fix" is having to request an entirely new reset link) — a UX gap the signup step doesn't share, since a mistyped signup password just fails the next sign-in attempt.

## `utils/passwordStrength.ts` — the shared password-strength meter

`getPasswordStrength(password)` and `PASSWORD_STRENGTH_META` — extracted out of `Auth.tsx` (where this logic used to live inline) once `ResetPassword.tsx` needed the exact same meter, so the two pages read from one definition instead of two copies that could drift. Both still treat this purely as a UX hint layered over `passwordRegex` (`statics/Constants.ts`) — the real pass/fail gate is always the regex check each page's own submit handler runs (`useAuth.ts` for `Auth.tsx`, inline in `ResetPassword.tsx`'s `handleSubmit`), not this function.

## `components/AuthFieldKit.tsx` — the shared field styling

`inputClasses` (the Tailwind class string every text/password `<input>` across `Auth.tsx`/`ForgotPassword.tsx`/`ResetPassword.tsx` uses) and `RequiredMark` (the small red-asterisk span rendered after a required field's label) — extracted out of `Auth.tsx` for the same reason as `passwordStrength.ts` above: once two more pages needed the identical input styling, keeping one copy became worth it over three that could quietly diverge.

## `hooks/useValidation.ts` + `hooks/useFormLogic.ts` — the unused, fuller system

These two files are not imported by `Auth.tsx` today, but they are the more complete design and are worth understanding in full if you're ever asked to build out real organization-signup fields (tagline, description, address, slug, iframe) that the live page doesn't currently collect at all.

**`useValidation(credentials, userSignup, organizationSignup)`** — a plain function (not a hook despite the `use` prefix; called directly, not via the Hooks runtime) that returns either `[]`-shaped array of `{ error: true, message, field }` objects, or `{ error: false, message: "" }` if nothing failed. Always validates `email` (its own copy of the regex, identical today to `emailRegex` in `statics/Constants.ts`) and `password` (present + 6+ chars — looser than `useAuth.ts`'s 8-char/mixed-case/digit rule) and, if `confirmPassword` is present, that it matches `password`. If `userSignup` is true: validates `firstName`/`lastName` (letters only, 3–30 chars). If `organizationSignup` is true: validates `name` (letters+spaces, 3–30), `tagLine` (20–220 chars), `description` (100–1000 chars), and requires `iframe` to be present (no format check beyond truthiness). If either signup flag is true: also validates `website` (optional, but must match a URL regex if provided), `slug` (required, must not start/end with `/`, must be `[a-zA-Z0-9-]` only, 3–30 chars), `city`/`state`/`country` (required, presence only), `address` (20–200 chars), `pincode` (required, must stringify to length 5 or 6).

**`useFormLogic(initialState, submitCallback, redirectPath, isSignup, userType)`** — a hook wrapping generic form state (`formState`, `handleChange`, `handleSubmit`) around the validator above, driven by the Zustand `isLoading` flag (`useAuthStore`, shared with `AuthButton.tsx`) rather than local `useState` loading. `handleSubmit` calls `useValidation` with `userType === "individual"` ⇒ `(formState, true, false)` or otherwise `(formState, false, true)`. On validation success it awaits `submitCallback(formState)` and handles the response the same 200/201-success shape as `useAuth.ts`, but with a **2000ms** timeout before navigating and does **not** dispatch anything to Redux itself.

Also exports `individualInitialFormState` and `organizationInitialFormState` — these are the two form shapes `useValidation` expects, and are the best available reference for "what fields does a complete organization/individual signup need" since no live UI collects them all today.

## `components/DonotRenderWhenLoggedIn.tsx` — the route guard

A higher-order component: `DonotRenderWhenLoggedIn(Component) → WrappedComponent`.
Applied in [routesConfig.tsx](../../app/routes/routesConfig.tsx) to `Auth` (the one wrapped component is mounted at both `/auth/signup` and `/auth/signin`), `ForgotPassword` and `ResetPassword`.
Guard condition: the value of `useSelector(selectIsLoggedIn)` **at mount**, kept in a `useRef`, redirects (`<Navigate to="/" replace />`).
A sign-in or sign-up that succeeds while the page is mounted does not trigger it; `useAuth.ts` navigates for that case.
Previously also required `Cookies.get("Token")` - dropped August 2026, since that cookie is `httpOnly` for Google OAuth sessions and so can never be read here, meaning a Google-signed-in user would fail this guard and land back on the sign-in page. See [state-management.md](../../../../../docs/specs/state-management.md#authentication-checks-across-routed-ui).
This HOC covers the authentication routes only.
The opposite guard is `components/RequireSignIn.tsx`, which redirects signed-out visitors away from `/user/setup`, `/events/mine`, `/organization/events/new` and an event's edit and attendee pages.
Superseded, 2026-11-30: this section said the app had no "require login" guard.

## `components/AuthButton.tsx` — unused

A self-contained submit button + "switch mode" link, meant to replace bespoke inline markup.
Reads `window.location.pathname.includes("signup")` to decide which copy/link to show — a pattern that only worked when sign-in and sign-up were two separate routes/pages with different markup; it has no obvious equivalent now that `Auth.tsx` decides sign-in vs. sign-up from a live email check rather than from the URL.
**Pre-existing bug, still latent:** the "switch mode" link navigates to `navigate("/auth/login")` — there is no `/auth/login` route (the real routes are `/auth/signin` and `/auth/signup`). Since this component is not currently rendered anywhere, the bug is latent; fix it (and reconsider whether "switch mode" is even a meaningful concept for this component to offer anymore) before wiring it into a page.

## `components/RenderErrorMessage.tsx` — unused

`renderErrorMessage(fieldName, formState)` renders every entry in `formState.errors` (the `useValidation.ts`-shaped array) whose `.field` matches `fieldName`, wrapped in `.authpage_error-div` / `.authpage_error-message`.
Only meaningful paired with `useFormLogic`'s `formState.errors` array shape — `Auth.tsx`'s `errors` object (`{ email: "...", password: "...", name: "..." }`, one string per field) is a different shape and is rendered with plain `<p>{errors.email}</p>` inline instead.

## `utils/PasswordToggle.ts` — unused

`passwordToggle(passwordType, setPasswordType)` / `confirmPasswordToggle(...)` are generic `"password" ⇄ "text"` flippers meant to be paired with a `useState` pair per input.
`Auth.tsx` instead inlines its own `showPassword` boolean and swaps `FaEye`/`FaEyeSlash` directly rather than calling these.
If you add a confirm-password field, prefer wiring these in over writing a third copy of the same toggle logic.

## Data flow summary

```
Auth.tsx step "email"
        │  Continue → handleContinue()
        │    1. validateEmail() → setErrors + stop on fail
        │    2. CheckEmailExists(email)  [KarmaCircleApi.ts]
        ▼
   exists? ──yes──► step "signin" (email locked in, password only)
        │
        no          (check failed: error toast, stay on "email")
        ▼
   step "signup" (email locked in, name + password)
        │
        ▼  onSubmit (either step)
useAuth(authType).authenticateUser(credentials, setErrors)
        │  1. connectivity check → connectivity toast and stop if offline
        │  2. validateEmail() (defensive re-check)
        │  3. password: signin → non-empty check only | signup → passwordRegex (Constants.ts)
        │                → setErrors + return on fail, either way
        ▼
LoginUser(credentials) / RegisterUser({...credentials, userType: userType.value})   [KarmaCircleApi.ts]
        │  POST /auth/signin or /auth/signup, withCredentials: true
        ▼
response.status 200/201 ──► showSuccessToast → dispatch(updateUserData({...user, isLoggedIn:true}))
                              → setLoading(false) + navigate(destinationAfterAuth(returnTo, newOrg))  [same tick, not deferred]
        │
        └── else ──► showErrorToast(response?.data?.message)
                       └── signup 409 USER_ALREADY_EXISTS → errors.email → step reverts to "email"
```

Google OAuth is a separate, parallel path that bypasses `useAuth.ts` entirely, reachable only from the `"email"` step:

```
Auth.tsx step "email"  handleGoogle()
        ▼
GoogleAuth(userType)  [KarmaCircleApi.ts, GET /auth/google]  →  rememberReturnPath(returnTo)  →  window.location.href = <backend-provided URL>
        │   (full page navigation — leaves the React app)
        ▼
[user authenticates with Google on the backend's redirect target]
        ▼
backend redirects back to the frontend and sets an `OAuthLoginInitiated` cookie
        ▼
Home.tsx (features/landing-home) checks that cookie on mount
        │  if present: successCallback()  [KarmaCircleApi.ts, GET /auth/login/success]
        ▼
dispatch(updateUserData(...)) + dispatch(toggleUserLogin())   ← two separate dispatches, done in Home.tsx, not here
        ▼
takeReturnPath() → navigate there (replace) if a path was kept
        (a Google sign-up as an organization cannot be told from a sign-in here, so it also returns to the page, not to /organization/setup)
```

Because completion of Google OAuth is handled by `Home.tsx` (a different feature) rather than anything in this folder, **a Google sign-in only "completes" on the frontend if the user's redirect lands back on `/`** — this feature has no way to finish the OAuth handshake on its own. See [landing-home/SPEC.md](../landing-home/SPEC.md) for the other half of this flow.

The forgot-password/reset-password flow is a third, separate path — reachable from `Auth.tsx`'s `"signin"` step, but not routed through `useAuth.ts` at all:

```
Auth.tsx step "signin"  "Forgot password?" Link
        ▼
ForgotPassword.tsx  (/auth/forgot-password)
        │  handleSubmit(): validateEmail() → setError + stop on fail
        ▼
ForgotPassword(email)  [KarmaCircleApi.ts, POST /auth/forgot-password]
        │  always the same response whether or not the email has an account
        ▼
status OK ──► submitted = true → "Check your inbox" confirmation (no redirect)
        │
        └── else ──► inline field error (response?.data?.message)

[visitor opens the emailed link]
        ▼
ResetPassword.tsx  (/auth/reset-password/:token)
        │  handleSubmit(): passwordRegex.test(newPassword) → errors.newPassword + stop on fail
        │                  newPassword !== confirmPassword → errors.confirmPassword + stop on fail
        ▼
ResetPassword({ token, newPassword })  [KarmaCircleApi.ts, POST /auth/reset-password]
        │
status OK ────► showSuccessToast → succeeded = true → setTimeout 1500ms →
                navigate("/auth/signin", { state: { email: response.data?.email } })
        │
400 ─────────► errors.token banner (message from the backend) + "Request a new link" → /auth/forgot-password
        │
else ────────► errors.token banner (generic message)

[Auth.tsx mounts at /auth/signin with that router state]
        ▼
location.state.email is a non-empty string ──► step starts at "signin",
                                                 credentials.email pre-filled
                                                 (CheckEmailExists is skipped —
                                                 a successful reset already
                                                 proves the account exists)
```

Neither page dispatches anything to Redux or sets a cookie — resetting a password doesn't sign the visitor in, it only lets them sign in normally afterward at `/auth/signin`. See [auth.md](../../../../../apps/api/docs/specs/auth.md) for the backend half of this flow (the reset token's lifetime, single-use behavior, and why the response shape is identical for a registered vs. unregistered email).

## Field metadata: `autoComplete`, `name`, and the required-field asterisk

Every editable `<input>` on `Auth.tsx` carries an explicit `name` and `autoComplete` token, chosen per-field rather than left blank or set to `"off"` (`"off"` is unreliable — Chromium-family browsers largely ignore it on a form they've decided looks like a login):

- Step `"email"`: email → `name="email"` `autoComplete="email"`.
- Step `"signin"`: (disabled) email → `name="email"` `autoComplete="username"`; password → `name="password"` `autoComplete="current-password"`.
- Step `"signup"`: (disabled) email → `name="email"` `autoComplete="email"`; name → `name="name"` `autoComplete={isIndividual ? "name" : "organization"}`; password → `name="new-password"` `autoComplete="new-password"`.

This exists to fix a real bug: without these, browsers/password managers (observed in Brave) would treat an unlabeled text field sitting directly above a password field as a login username and pop up saved email/password suggestions on it, including on the "Organization name" field. Tagging the password field `new-password` and the name field `name`/`organization` is what signals "this is a signup, not a login" and suppresses that.

The disabled email inputs on the `"signin"`/`"signup"` steps intentionally **don't** get the `RequiredMark` asterisk — the field is already answered and isn't being input right now, so a "required" cue there would be noise, not a cue.
Each editable field has the shared `RequiredMark` component (`components/AuthFieldKit.tsx`) (`<span className="ml-0.5 align-top text-xs text-error" aria-hidden="true">*</span>`) rendered after its label — a presentational cue only, not wired to HTML's own `required` attribute; the actual required/format gating is still whatever `errors` + the current step's submit button `disabled` expression already do.

`styles/index.css` also has a `.auth-page input:-webkit-autofill` rule (scoped via `AuthLayout.tsx`'s root `auth-page` class) that forces an autofilled input back to the same white background/ink text color as a normal input — without it, Chromium browsers repaint an autofilled field with a forced light-blue/yellow fill the instant autofill runs.

## Known issues specific to this feature (superset of known-issues.md's auth entries)

- **The return target is lost through Forgot password:** the `"signin"` step's link passes only `email`, and neither reset page carries `returnTo`.
- **Two validation systems, only one live** (see above) — don't assume a fix to `useValidation.ts` affects real sign-in/sign-up behavior; it doesn't, today.
- **`useAuth.ts`'s email check still re-runs on the final `"signin"`/`"signup"` submit** (not just at the `"email"` step) — mostly a defensive re-check by the time a real user reaches it, since the `"email"` step has already validated format once.
- **Offline feedback is generic, not field-specific** — step 1 of `authenticateUser` shows a connectivity toast (via `checkInternetConnection()`) but never a field-level `email`/`password` error.
- **`AuthButton.tsx` links to a nonexistent `/auth/login` route** (should be `/auth/signin`), and its `window.location.pathname`-based mode inference has no clean equivalent under the unified flow — fix both before wiring this component into a page.
- **No server-side format check on `name`** — `signupSchema` (`apps/api`) checks the email format, requires a password and caps the length of `name` and the other profile fields, but accepts any characters, so `nameRegex` (and `passwordRegex` at sign-up) is a client-only gate; a direct API call (curl, a future non-web client) can still write a name containing digits/punctuation. Low risk today since `name` isn't used anywhere security-sensitive, but worth knowing if that changes.
- **`ForgotPassword.tsx`/`ResetPassword.tsx` don't reuse `utils/PasswordToggle.ts`** — same pre-existing pattern as `Auth.tsx` (see above), not a new gap introduced by these pages.

## If you're asked to...

- **"Fix a sign-in/sign-up bug users are hitting"** → almost certainly `hooks/useAuth.ts` or `pages/Auth.tsx`; `useValidation.ts`/`useFormLogic.ts` are not in the live path.
- **"Fix a forgot-password/reset-password bug"** → `pages/ForgotPassword.tsx` or `pages/ResetPassword.tsx`, both self-contained (neither goes through `useAuth.ts`). See their sections above and [auth.md](../../../../../apps/api/docs/specs/auth.md) for the matching backend behavior (token lifetime, single-use, why the forgot-password response never reveals whether the email existed).
- **"Add an organization-specific signup field" (tagline, description, address, etc.)** → the live `Auth.tsx` collects none of these today. Converge on `useValidation.ts` + `useFormLogic.ts` + `organizationInitialFormState` as the target design rather than inventing new field-handling from scratch; you'll need to actually wire `useFormLogic` into `Auth.tsx`'s `"signup"` step (or a new step) to make it live.
- **"Standardize the password show/hide toggle"** → adopt `utils/PasswordToggle.ts` instead of leaving `Auth.tsx`/`ResetPassword.tsx` with their own inline copies.
- **"Make the Google button match the shared Button style"** → `Auth.tsx` currently uses a raw `<button>` with Tailwind classes, not the shared `Button` component; ui-kit.md's shared `Button` supports an `onClickfunction` prop pattern to follow if you convert it.
- **"Centralize logout"** → out of scope for this folder; the two `Logout()` callers are `components/Navbar.tsx` and the unrouted `UserProfile.tsx` (see `docs/specs/state-management.md`).

## Session bootstrap and private profile editing

`SessionBootstrap.tsx` wraps the app inside `PersistGate` and checks a remembered login through `utils/restoreSession.ts` in the background.
Public pages and the navbar render at once; only `RequireSignIn` and `DonotRenderWhenLoggedIn` show the shared `AppLoading` until the check ends, through `useSessionChecking()` in `utils/sessionStatus.ts`.
Superseded 2026-12-02: the check used to withhold the whole app.
It fills the viewport with the existing warm surface, dot wordmark, and a small brand spinner, with screen-reader loading status and reduced-motion support.
It adds no artificial delay and exposes no session-checking jargon.
`GET /user/profile` refreshes Redux on success; a 401 clears it through the shared fetcher.
`clearRejectedSession()` also handles later fetcher reads and profile saves, without allowing an older request to reset a newer Redux user snapshot.
Offline and server errors preserve login.
`RequireSignIn.tsx` redirects signed-out visits to `/user/setup`, `/events/mine`, `/organization/events/new` and the event edit and attendee pages to `/auth/signin` with history replacement.
The existing mount-time auth-page redirect now receives startup state after verification.
