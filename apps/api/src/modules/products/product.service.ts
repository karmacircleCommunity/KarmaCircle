import { asc, eq } from "drizzle-orm";
import { db } from "../../config/database";
import { STATUS_CODE, STATUS_MESSAGE } from "../../constants/http-status";
import { AppError } from "../../middleware/error-handler";
import { addCartItem } from "../users/user.service";
import { products } from "./product.model";
import { AddProductInput } from "./product.validation";

/** A product as a client receives it. `__v` is kept for older clients. */
function toResponse({ id, ...product }: typeof products.$inferSelect) {
  return { _id: id, ...product, __v: 0 };
}

export async function addProduct(data: AddProductInput) {
  // The unique constraint on the slug decides, so two requests cannot both win.
  const [row] = await db
    .insert(products)
    .values(data)
    .onConflictDoNothing({ target: products.productSlug })
    .returning();
  if (!row) {
    throw new AppError(
      STATUS_CODE.CONFLICT,
      STATUS_MESSAGE.PRODUCT_SLUG_ALREADY_EXISTS,
    );
  }
  return toResponse(row);
}

export async function findAll(pagination: { skip: number; limit: number }) {
  const [rows, total] = await Promise.all([
    db
      .select()
      .from(products)
      .orderBy(asc(products.createdAt), asc(products.id))
      .offset(pagination.skip)
      .limit(pagination.limit),
    db.$count(products),
  ]);
  return { data: rows.map(toResponse), total };
}

export async function findBySlug(productSlug: string) {
  const [row] = await db
    .select()
    .from(products)
    .where(eq(products.productSlug, productSlug))
    .limit(1);
  return row ? toResponse(row) : null;
}

export async function addToCart(
  email: string,
  productId: string,
): Promise<boolean> {
  return addCartItem(email, productId);
}
