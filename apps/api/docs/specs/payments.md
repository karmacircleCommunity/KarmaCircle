# Payments Module

[src/modules/payments/](../../src/modules/payments/) — Razorpay order creation, plus (September 2026) the platform's first *persisted* payment flow: an organization's own "Support" button. Razorpay itself is still the system of record for the payment's own lifecycle; this module now keeps its own record of what it asked Razorpay to do and whether that was ever actually verified.

## `POST /payment/razorpay`

No auth; `orderLimiter` allows 10 order requests in 15 minutes per client address, counted across both order routes. `validate(createOrderSchema)` - `{ amount: number (positive, max 1,000,000) }`, in **rupees** (see below). `paymentController.createOrder` → `paymentService.createOrder(amount)`:

```ts
razorpay.orders.create({
  amount: Math.round(amountInRupees * 100),   // Razorpay's API wants the smallest currency unit (paise for INR)
  currency: "INR",                 // hardcoded — no multi-currency support anywhere in this module
  receipt: crypto.randomUUID(),    // a fresh random receipt id per request, not tied to any order/product record in this DB
  payment_capture: 1,              // auto-capture on payment success, no manual-capture flow
})
```

Response: `200 { id, currency, amount }` — a deliberately narrowed subset of Razorpay's full order object. **Still writes nothing to this API's own database** — unlike the sponsorship flow below, this generic route has no caller today (`donate-shop-trending`'s `Donate.tsx` is unrouted and separately broken — see that feature's own spec) and was left as-is rather than retrofitted with persistence it has no consumer to exercise.

## The organization sponsorship flow (September 2026)

An organization can turn on `sponsorship.enabled` (see [organizations.md](./organizations.md)), which puts a real "Support {name}" button on its public profile.
This is the one payment flow backed by a stored record: the `payment_orders` table ([order.model.ts](../../src/modules/payments/order.model.ts)).
An order points at its organization with a restricting foreign key, so an organization with orders cannot be deleted.

| Field | Notes |
|---|---|
| `organizationHandle` | Indexed. Which organization this order/payment is for. |
| `amountPaise` | The amount actually sent to Razorpay, in paise. |
| `currency` | `"INR"`, same hardcoded constant as the generic route. |
| `razorpayOrderId` | Unique. What ties this row to Razorpay's own order. |
| `razorpayPaymentId` | Set once verification succeeds. |
| `status` | `"created" \| "paid" \| "failed"`. |
| `supporterName` | Optional, typed by whoever is paying - no account is required to sponsor an organization. Shown on the organization's supporter list, with "Anonymous supporter" when it is blank. |

Superseded 2026-12-02: the optional `supporterEmail` input and the `supporter_email` column were removed.
The website never sent an email address, so nothing was stored for any purpose.
A field sent anyway is stripped by validation and not saved.

### `POST /payment/organizations/{handle}/order`

No auth - a supporter doesn't need a KarmaCircle account. `orderLimiter` (shared with the generic route), `validate(organizationHandleParamSchema, "params")` + `validate(createSponsorshipOrderSchema)` (`{ amount, supporterName? }`). `paymentService.createSponsorshipOrder`:

1. `404` if the handle isn't a **live** organization (`findLiveByHandle` — the same lookup `GET /organizations/{handle}` uses, so a draft can't be sponsored any more than it can be viewed).
2. `403` (`SPONSORSHIP_NOT_ENABLED`) if the organization hasn't turned `sponsorship.enabled` on.
3. Otherwise creates the Razorpay order exactly like the generic route does, **and** stores an order with `status: "created"`.

Response: `200 { id, currency, amount, organizationName }`.

### `POST /payment/organizations/{handle}/verify`

No auth. `validate(verifySponsorshipPaymentSchema)` — the three fields Razorpay Checkout's own success `handler` callback hands back: `razorpay_order_id`, `razorpay_payment_id`, `razorpay_signature`. `paymentService.verifySponsorshipPayment`:

If `RAZORPAY_KEY_SECRET` is unset or empty it answers `503` ("Payments are not configured yet.") before reading or changing any order.

1. Looks up the `Order` by `razorpayOrderId` **and** `organizationHandle` together — a signature that's valid for one organization's order can't be replayed against a different handle in the URL. `404` (`PAYMENT_ORDER_NOT_FOUND`) if nothing matches.
2. Recomputes the HMAC-SHA256 of `"{order_id}|{payment_id}"` keyed with `RAZORPAY_KEY_SECRET` (Razorpay's documented verification step) and compares it to the supplied signature with `crypto.timingSafeEqual`. A mismatch marks an unpaid order `"failed"` and responds `400` (`PAYMENT_VERIFICATION_FAILED`); it never changes a paid one.
3. On a match, one transaction flips an unpaid order to `"paid"`, stores `razorpayPaymentId`, and adds the amount to the organization's `raisedViaPlatformPaise`, the only place that column is written. Re-verifying a paid order changes nothing, and two concurrent calls credit it once.

Response: `200 { status, raisedViaPlatform }` (`raisedViaPlatform` in rupees, for the frontend to show immediately without a second fetch).

**This is a client-callback-verified flow, not a webhook-verified one** — the browser's own Checkout success handler is what calls `.../verify`. That is a real, secure verification step (the signature can't be forged without the key secret), but it has one known gap: if the browser is closed or loses connectivity between Razorpay confirming payment and this endpoint being called, the `Order` stays `"created"` forever even though the payment went through. No webhook endpoint (`RAZORPAY_WEBHOOK_SECRET`, Razorpay's `payment.captured` event) exists yet to catch that case — see [known-issues.md](./known-issues.md#payments).

## Configuration is optional, not launch-blocking

`RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET` (`env.ts`) are optional, not required — deployments that haven't set up Razorpay yet still boot normally. `paymentService`'s Razorpay client is constructed lazily on first use rather than at module load; if the keys aren't set, both order-creation routes respond `503`, as does the verify route when the secret is missing, (`AppError`, "Payments are not configured yet.") instead of the whole API crashing on startup. Every other route is unaffected either way.

Which payment **methods** a supporter sees (cards, UPI, netbanking, wallets, international cards) is a Razorpay dashboard/KYC setting on the merchant account, not something either route or the frontend's Checkout options restrict — see `RazorpayCheckoutOptions.method`'s own doc comment in `apps/web/src/features/donate-shop-trending/types/interfaces.ts`.

## What's known-broken here

- The generic `POST /payment/razorpay` route still has no persisted record and no live caller — informational, not a regression.
- No Razorpay webhook — see the client-callback-verification gap above.
- Currency is hardcoded to `"INR"` throughout, both routes.

See [known-issues.md](./known-issues.md#payments).
