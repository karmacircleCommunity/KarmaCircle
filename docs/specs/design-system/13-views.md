# 13 — Views

Route table from [app/routes/routesConfig.tsx](../../../apps/web/src/app/routes/routesConfig.tsx).
All routes render inside `App.tsx`, which mounts `SmoothScroll`, `SkipLink`, `ScrollProgress` (outside the router, so it survives navigation), the toast container and the router.
Inside the router, `RouteErrorBoundary` and `Suspense` wrap the routes, and every routed page except `Home` is lazy-loaded.

| Path | Component | Shell | Chrome |
| --- | --- | --- | --- |
| `/` | `Home` | Standard page | Navbar (with `hideSignUpForHeroCta`), Footer |
| `/brand` | `BrandRedirect` | none | Immediately `window.location.replace("https://brand.karmacircle.org")` |
| `/auth/signup` | `Auth` (lazy, behind `DonotRenderWhenLoggedIn`) | `AuthLayout` -> `SplitPanelLayout` | **No navbar, no footer** |
| `/auth/signin` | `Auth` (same component) | `AuthLayout` | No navbar, no footer |
| `/auth/forgot-password` | `ForgotPassword` (lazy, protected) | `AuthLayout` | No navbar, no footer |
| `/auth/reset-password/:token` | `ResetPassword` (lazy, protected) | `AuthLayout` | No navbar, no footer |
| `/user/setup` | `ProfileSetup` (behind `RequireSignIn`) | `SetupLayout` -> `SplitPanelLayout` | No navbar, no footer |
| `/organizations` | `Organizations` | Standard page + `DirectoryToolbar` | Navbar, Footer |
| `/organization/setup` | `OrganizationSetup` | Draft: `SetupLayout` -> `SplitPanelLayout`. Live: standard page (`OrganizationProfileEditor`) | Draft: no navbar, no footer. Live: Navbar, Footer |
| `/organization/events` | redirect to `/events/mine?tab=hosting` | - | - |
| `/organization/:userName` | `OrganizationProfile` | Standard page | Navbar, Footer |
| `/dashboard` | `Dashboard` | Standard page | Navbar; no footer on the dashboard itself (the setup gate's panel has one) |
| `/events` | `Events` | Standard page + `DirectoryToolbar` | Navbar, Footer |
| `/events/mine` | `MyEvents` (behind `RequireSignIn`): Attending for everyone, plus Hosting for organizations | Standard page | Navbar, Footer |
| `/organization/events/new` | `CreateEvents` (behind `RequireSignIn`) | Standard page, gated by account type | Navbar, Footer |
| `/organization/events/:eventId/edit` | `EditEvent` (behind `RequireSignIn`) | Standard page | Navbar, Footer |
| `/organization/events/:eventId/attendees` | `EventAttendees` (behind `RequireSignIn`) | Standard page, gated by account type | Navbar, Footer |
| `/events/:eventId` | `DetailedEvent` | Standard page | Navbar, Footer |
| `*` | `Error404` | Standard page | Navbar, Footer |

## Notes an agent needs

- **One auth component backs both `/auth/signup` and `/auth/signin`.** Which of "sign in" / "sign up" the visitor sees is decided at runtime by a live duplicate-email check, not by the path they arrived on. Both paths are kept so existing links and bookmarks still work.
- **`/brand` is a redirect, not a page.** The in-app design-system page (`features/brand-kit`) was deleted in September 2026 and split out into `karmacircleCommunity/karmacircle-brand`, deployed at `brand.karmacircle.org`, so its design and content can grow independently. Its tokens are a **manual, unenforced copy** of this app's `@theme` block.
- **`/organization/setup` is declared before `/organization/:userName`** purely for readability. React Router already ranks a static segment above a dynamic one.
- **The old `/user/:userName` page was removed.** Individuals edit their profile at `/user/setup`; the public `/organization/:userName` route remains a distinct organization profile.
- **Navbar links follow account type.** Organization accounts get Dashboard and individuals get Edit profile at `/user/setup`; both get My Events at `/events/mine`.
- `/organization/events` is the old "Your events" address and redirects to My Events' Hosting view.
- The four auth routes are wrapped in `DonotRenderWhenLoggedIn`.
- `:eventId` is an event's API `uid`, despite the route parameter's generic name.
- `:token` on the reset route is the raw single-use token from the emailed link.

## Shell decision rule

| The user is | Shell |
| --- | --- |
| Browsing (landing, directories, profiles, detail, 404) | Standard page: Navbar + content + Footer |
| Mid-flow and must not wander off (auth, draft organization setup, profile setup) | `SplitPanelLayout`, no navbar, no footer |

There is no third shell. If a new flow needs one, it needs `SplitPanelLayout` with a different `aside`, not a new layout component.

## Ambiguity warning

`apps/web` has several places where two components do overlapping things: two profile-edit modals (neither is mounted), and two auth-validation systems.
Superseded, 2026-11-30: the retired event form `CreateEvent.tsx` has been deleted, and `CreateEvents.tsx` is the one event form.
`UserProfile.tsx` is an unrouted legacy profile prototype; the only routed public profile is the organization profile.
All are catalogued in [docs/specs/known-issues.md](../known-issues.md).

**If a request is ambiguous about which one it means ("add a field to the create-event form", "fix the profile page"), ask before writing code.** Do not guess, and do not edit both.
