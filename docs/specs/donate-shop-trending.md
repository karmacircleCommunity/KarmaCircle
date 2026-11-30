# Donate, Shop & Trending

Three low-priority/incomplete areas grouped together because none of them represent a finished feature today.

## Donate (currently unroutable)

[apps/web/src/features/donate-shop-trending/pages/Donate.tsx](../../apps/web/src/features/donate-shop-trending/pages/Donate.tsx) exists but **has no entry in `routesConfig.tsx`** — it cannot be reached by navigating the live app.
It also imports two components that don't resolve: `../../components/Cards/SingleOrganizationEvent/SingleOrganizationEvent` doesn't exist in the current file tree, and `../../components/Loading` is off by one directory level (the real `Loading` component now lives at `apps/web/src/components/Loading.tsx`, exported from the shared barrel).
**Importing this file today will fail the build** — it is stale code from before a component reorganization, not a working feature.
It fetches organizations via `GetAllOrganizations()` (`KarmaCircleApi.ts`, `GET /organizations`), loads the Razorpay checkout script (`https://checkout.razorpay.com/v1/checkout.js`) via a hand-rolled `loadScript` helper, and checks Redux `selectIsLoggedIn` for its login gate.
The file remains unrouted and has unresolved imports, so this check is not part of a live user flow.

If asked to "fix the donate page," treat this as a near-full rewrite (fix imports, register a route, and verify the full donation and payment flow) rather than a small patch — confirm scope before starting.

## `PaymentGateway.ts` (Razorpay integration — standalone, unused and buggy)

[apps/web/src/features/donate-shop-trending/services/PaymentGateway.ts](../../apps/web/src/features/donate-shop-trending/services/PaymentGateway.ts) exports `displayRazorpay(money)`, the one part of the donate flow that is self-contained: it `POST`s to `/payment/razorpay` with `{ amount: money }`, then opens Razorpay's checkout widget (`window.Razorpay`) configured with `VITE_RAZORPAY_KEY_ID`.
It reads `currency` and `order_id` off the Axios response instead of its `data` payload, so both are `undefined` (details in the colocated spec).
Its `prefill` block hardcodes one person's real contact details rather than the logged-in user's — remove them, and use the signed-in user's data before this ships to donors.
Its success `handler` only shows a thank-you toast; it doesn't confirm the payment with the backend or update any order or donation record.
The API has no webhook route either, so a payment made this way would not be verified.
The live way to give money is an organization's Support dialog, which creates and verifies an order through `/payment/organizations/:handle/order` and `/verify` ([organizations.md](./organizations.md)).
Not currently imported by any component (since `Donate.tsx` can't build) — the Razorpay checkout script itself is loaded separately, by `Donate.tsx`'s own `loadScript` call, not by this file.

## Shop and Trending - deleted (August 2026)

Neither page exists any more, and neither does the component they shared.
Deleted: `pages/Shop.tsx`, `pages/Trending.tsx`, the `/shop` and `/trending` entries in `routesConfig.tsx`, the `Shop` re-export in `route.ts`, both `Navbar` links ("Shops", "Trending"), the "Trending Events" link in `footerLinksConfig.ts`, and - because these two pages were its only consumers - `src/components/ComingSoon.tsx`, its `@components` barrel export, and `src/assets/pictures/comingsoon.svg`.
Both `/shop` and `/trending` now render `Error404`.

They were removed because the `ComingSoon` illustration looked cartoony and off-theme, and there was no product behind either page worth restyling it for.
There is no "coming soon" component in this app now; if one is needed again, write it fresh against the design tokens in [ui-kit.md](./ui-kit.md) rather than restoring the deleted one.

## Types

This entire folder is TypeScript, including `Donate.tsx` — its two broken imports and `PaymentGateway.ts`'s known `data.x`/`data.data.x` bug are preserved behind documented `@ts-expect-error` suppressions rather than fixed. See [donate-shop-trending/SPEC.md](../../apps/web/src/features/donate-shop-trending/SPEC.md#types) for details.
