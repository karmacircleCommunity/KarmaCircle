import crypto from "crypto";
import { SQL, and, desc, eq, ne, sql } from "drizzle-orm";
import Razorpay from "razorpay";
import { STATUS_CODE, STATUS_MESSAGE } from "../../constants/http-status";
import { db } from "../../config/database";
import { env } from "../../config/env";
import { AppError } from "../../middleware/error-handler";
import {
  creditPlatformRaised,
  findByHandle,
  findLiveByHandle,
} from "../organizations/organization.service";
import { ORDER_STATUS, paymentOrders } from "./order.model";

const CURRENCY = "INR";
const PAYMENT_CAPTURE = 1;

// Constructed lazily, not at module load — RAZORPAY_KEY_ID/SECRET are
// optional in env.ts (Razorpay isn't set up yet), and the `razorpay`
// package itself throws synchronously in its constructor if key_id is
// missing. Building the client eagerly at import time would crash the
// whole API on boot rather than just this one route on first use.
let razorpay: Razorpay | null = null;

function notConfigured() {
  return new AppError(
    STATUS_CODE.SERVICE_UNAVAILABLE,
    "Payments are not configured yet.",
  );
}

function getRazorpayClient(): Razorpay {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    throw notConfigured();
  }

  if (!razorpay) {
    razorpay = new Razorpay({
      key_id: env.RAZORPAY_KEY_ID,
      key_secret: env.RAZORPAY_KEY_SECRET,
    });
  }

  return razorpay;
}

export async function createOrder(amountInRupees: number) {
  const options = {
    amount: Math.round(amountInRupees * 100),
    currency: CURRENCY,
    receipt: crypto.randomUUID(),
    payment_capture: PAYMENT_CAPTURE,
  };

  const order = await getRazorpayClient().orders.create(options);

  return {
    id: order.id,
    currency: order.currency,
    amount: order.amount,
  };
}

/**
 * Creates a Razorpay order for one organization's "Support" button, and
 * persists it — unlike `createOrder` above (the pre-existing, still-used
 * generic route), which mints an order Razorpay knows about but this API
 * never writes down anywhere. That gap was a standing known issue: no
 * `Order`/`Payment` model meant no way to build an order history, and no
 * server-side record connecting an order to anything. This is the first
 * payment flow in the app that fixes it, scoped to sponsorship only.
 */
export async function createSponsorshipOrder(
  handle: string,
  amountInRupees: number,
  supporter?: { name?: string; email?: string },
) {
  const organization = await findLiveByHandle(handle);

  if (!organization) {
    throw new AppError(
      STATUS_CODE.NOT_FOUND,
      STATUS_MESSAGE.ORGANIZATION_NOT_FOUND,
    );
  }

  if (!organization.sponsorship?.enabled) {
    throw new AppError(
      STATUS_CODE.FORBIDDEN,
      STATUS_MESSAGE.SPONSORSHIP_NOT_ENABLED,
    );
  }

  const amountPaise = Math.round(amountInRupees * 100);
  // Assigned to a variable first, then passed, matching `createOrder`
  // above: passed as an inline object literal, TypeScript resolves this
  // call against the SDK's `(params, callback)` overload instead of the
  // single-argument one and reports the whole thing as `Promise<...> &
  // void` — a quirk of this particular overload pair, not a real type
  // error either way.
  const options = {
    amount: amountPaise,
    currency: CURRENCY,
    receipt: crypto.randomUUID(),
    payment_capture: PAYMENT_CAPTURE,
  };
  const razorpayOrder = await getRazorpayClient().orders.create(options);

  await db.insert(paymentOrders).values({
    organizationHandle: organization.handle,
    amountPaise,
    currency: CURRENCY,
    razorpayOrderId: razorpayOrder.id,
    supporterName: supporter?.name,
    supporterEmail: supporter?.email,
  });

  return {
    id: razorpayOrder.id,
    currency: razorpayOrder.currency,
    amount: razorpayOrder.amount,
    organizationName: organization.name,
  };
}

/**
 * Verifies the three fields Razorpay Checkout's `handler` callback hands
 * back on success, the way Razorpay's own docs describe: an HMAC-SHA256
 * of `"{order_id}|{payment_id}"`, keyed with the account's key secret,
 * must equal the signature Razorpay sent. This is the only step that
 * turns "the browser said it worked" into a payment this API actually
 * trusts: a client can claim anything over the wire, but cannot forge
 * this signature without the secret.
 *
 * On a match, the matching order (looked up by `razorpayOrderId`, the one
 * value that can't be spoofed usefully since it's what the signature itself
 * covers) flips to `paid` and the organization's counted total grows by exactly
 * this order's amount, both in one transaction and nowhere else, so
 * `raisedViaPlatformPaise` can never move without a verified signature behind
 * it. Re-verifying an already-paid order is a no-op rather than double-crediting
 * it, and a bad signature never takes a paid order back.
 */
export async function verifySponsorshipPayment(
  handle: string,
  input: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  },
) {
  // A signature can only be checked with the secret, so refuse without it,
  // before touching any order.
  const keySecret = env.RAZORPAY_KEY_SECRET;
  if (!keySecret) {
    throw notConfigured();
  }

  const [order] = await db
    .select()
    .from(paymentOrders)
    .where(
      and(
        eq(paymentOrders.razorpayOrderId, input.razorpay_order_id),
        eq(paymentOrders.organizationHandle, handle),
      ),
    )
    .limit(1);

  if (!order) {
    throw new AppError(
      STATUS_CODE.NOT_FOUND,
      STATUS_MESSAGE.PAYMENT_ORDER_NOT_FOUND,
    );
  }

  const expectedSignature = crypto
    .createHmac("sha256", keySecret)
    .update(`${input.razorpay_order_id}|${input.razorpay_payment_id}`)
    .digest("hex");

  const signaturesMatch =
    expectedSignature.length === input.razorpay_signature.length &&
    crypto.timingSafeEqual(
      Buffer.from(expectedSignature),
      Buffer.from(input.razorpay_signature),
    );

  const unpaid = and(
    eq(paymentOrders.id, order.id),
    ne(paymentOrders.status, ORDER_STATUS.Paid),
  );

  if (!signaturesMatch) {
    await db
      .update(paymentOrders)
      .set({ status: ORDER_STATUS.Failed })
      .where(unpaid);
    throw new AppError(
      STATUS_CODE.BAD_REQUEST,
      STATUS_MESSAGE.PAYMENT_VERIFICATION_FAILED,
    );
  }

  await db.transaction(async (tx) => {
    // Only the call that flips the status wins the right to credit it, so two
    // verify calls for the same order cannot both count it.
    const claimed = await tx
      .update(paymentOrders)
      .set({
        status: ORDER_STATUS.Paid,
        razorpayPaymentId: input.razorpay_payment_id,
      })
      .where(unpaid)
      .returning({ id: paymentOrders.id });

    if (claimed.length > 0) {
      await creditPlatformRaised(
        order.organizationHandle,
        order.amountPaise,
        tx,
      );
    }
  });

  const organization = await findByHandle(order.organizationHandle);

  return {
    status: ORDER_STATUS.Paid,
    raisedViaPlatform: Math.floor(
      (organization?.raisedViaPlatformPaise ?? 0) / 100,
    ),
  };
}

/** The support (payments) half of the organization owner dashboard. */
export async function findSupportSummary(handle: string, listSize: number) {
  const paid = and(
    eq(paymentOrders.organizationHandle, handle),
    eq(paymentOrders.status, ORDER_STATUS.Paid),
  );
  const sumOf = (rows: SQL) =>
    sql<number>`coalesce(sum(${paymentOrders.amountPaise}) filter (where ${rows}), 0)`.mapWith(
      Number,
    );
  const countOf = (rows: SQL) =>
    sql<number>`count(*) filter (where ${rows})`.mapWith(Number);
  const real = sql`not ${paymentOrders.isDemo}`;
  const demo = sql`${paymentOrders.isDemo}`;

  const [latest, [totals]] = await Promise.all([
    db
      .select()
      .from(paymentOrders)
      .where(paid)
      .orderBy(desc(paymentOrders.createdAt))
      .limit(listSize),
    db
      .select({
        verifiedCount: countOf(real),
        verifiedPaise: sumOf(real),
        demoCount: countOf(demo),
        demoPaise: sumOf(demo),
      })
      .from(paymentOrders)
      .where(paid),
  ]);

  return { latest, ...totals };
}
