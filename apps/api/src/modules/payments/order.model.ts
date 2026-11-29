import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { organizations } from "../organizations/organization.model";

/**
 * A record of one Razorpay order created for an organization's
 * "Support"/sponsorship flow. Nothing about a generic donation exists here yet;
 * this is scoped to the one payment flow this app has today.
 */
export const ORDER_STATUS = {
  Created: "created",
  Paid: "paid",
  Failed: "failed",
} as const;

export type OrderStatus = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];

export const paymentOrders = pgTable(
  "payment_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // `restrict`: money records are never removed as a side effect of removing
    // something else.
    organizationHandle: text("organization_handle")
      .notNull()
      .references(() => organizations.handle, {
        onDelete: "restrict",
        onUpdate: "cascade",
      }),
    /** Paise, matching the amount Razorpay itself was given. */
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    currency: text("currency").notNull().default("INR"),
    razorpayOrderId: text("razorpay_order_id").notNull().unique(),
    razorpayPaymentId: text("razorpay_payment_id"),
    status: text("status", { enum: ["created", "paid", "failed"] })
      .notNull()
      .default(ORDER_STATUS.Created),
    supporterName: text("supporter_name"),
    supporterEmail: text("supporter_email"),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("payment_orders_organization_idx").on(
      table.organizationHandle,
      table.status,
      table.createdAt.desc(),
    ),
    check("payment_orders_amount_check", sql`${table.amountPaise} >= 100`),
    check(
      "payment_orders_status_check",
      sql`${table.status} in ('created', 'paid', 'failed')`,
    ),
  ],
);
