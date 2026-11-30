# Error Handling & Misc Pages

## 404

[apps/web/src/features/error-handling/pages/Error404.tsx](../../apps/web/src/features/error-handling/pages/Error404.tsx), matched by the `*` catch-all route in `routesConfig.tsx`.

**Rebuilt August 2026.** It is now a typographic page carrying the normal site chrome: `<Helmet>` (title "KarmaCircle | Page not found" + meta description), `<Navbar />`, an eyebrow chip, an `<h1>`, one sentence of explanation, a primary `Button` (`to="/"`) back to home, quiet text links to `/organizations` and `/events`, and `<Footer />`.
Its layout is deliberately the same shape as `EventNotFound` in [apps/web/src/features/events/pages/DetailedEvent.tsx](../../apps/web/src/features/events/pages/DetailedEvent.tsx), so the global 404 and the in-page not-found state read as one product.
All styling is Tailwind utilities in `className`; the page owns no CSS file.

The version it replaced was a full-bleed Freepik illustration (`error404.svg`) plus a bare `Button`, styled by a hand-written `Error404.css`. Four things were wrong with it, all fixed and all worth not reintroducing:
- The `Button` was passed no `className`, and the shared `Button` component ships **no** padding, radius, or typography of its own (see [ui-kit.md](./ui-kit.md#styling-conventions)) - every call site supplies those. It rendered as a bare brand-coloured rectangle clamped to its own text.
- Its wrapper used a `.button-wrapper` class that was never defined anywhere in the repo, so nothing centred or padded it and the link sat flush against the left viewport edge.
- The illustration was `width: 60%` with no `max-width`, against a 750x500 viewBox - roughly 2.4x its design size on a wide monitor.
- It rendered neither `<Navbar />` nor `<Footer />`, unlike every other page in the app, and set no `<title>`.

`error404.svg` and `Error404.css` were both deleted along with it.

## API/network error feedback

[RouteErrorBoundary](../../apps/web/src/features/error-handling/components/RouteErrorBoundary.tsx) wraps the routes (2026-11-29).
A page that throws while rendering, or whose chunk cannot be downloaded, shows "This page could not load" with a Reload button, and moving to another address clears it.
Errors thrown outside the routes (providers, `SkipLink`, the toast container) are not caught.
Network/API errors are instead surfaced per-call via toasts — see [Toasts.ts conventions](./api-integration.md#toast-conventions) and [CheckInternetConnection.ts](../../apps/web/src/utils/CheckInternetConnection.ts).
Whenever `navigator.onLine === false`, the success and error toast helpers drop their own message, and `checkInternetConnection()` shows a generic "Please check your internet connection" toast instead.
There is no offline banner.
Superseded, 2026-11-30: this section said the user sees nothing while offline.

## `Test.tsx` (dev leftover, not routed)

[apps/web/src/features/error-handling/pages/Test.tsx](../../apps/web/src/features/error-handling/pages/Test.tsx) is **not** wired into `routesConfig.tsx`, so it isn't reachable via any path, but it does still exist in the tree: on mount it immediately redirects the browser to `https://www.google.com`.
Almost certainly a debugging scratch file — safe to delete unless someone confirms otherwise, but flag it rather than silently removing it if you weren't specifically asked to clean up dead files.

## Playwright E2E

See [testing.md](./testing.md) — the full picture (both apps, how the e2e API server and the two dedicated ports work, migration notes from Cypress) now lives there rather than here. Briefly: `e2e/smoke.spec.ts` is a minimal smoke test, the feature folders under `e2e/` hold the rest, and `pnpm test` (from `apps/web` or the repo root) runs the unit tests and then the browser tests headlessly against a self-contained stack.
A local PostgreSQL server must be running; Playwright starts the web and API servers itself.
Pull requests currently skip the browser tests in CI ([testing.md](./testing.md#continuous-integration)).

## Types

This entire folder is TypeScript. Nothing here had any state or props worth a `types/index.ts` — see [error-handling/SPEC.md](../../apps/web/src/features/error-handling/SPEC.md#types).
