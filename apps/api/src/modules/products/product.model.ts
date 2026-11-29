import {
  doublePrecision,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productType: text("product_type").notNull(),
    productName: text("product_name").notNull(),
    productPrice: doublePrecision("product_price").notNull(),
    productDescription: text("product_description").notNull(),
    productImage: text("product_image").notNull(),
    productQty: doublePrecision("product_qty").notNull(),
    productSlug: text("product_slug").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index("products_created_at_idx").on(table.createdAt, table.id)],
);
