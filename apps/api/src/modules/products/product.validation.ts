import { z } from "zod";
import { paginationQuerySchema } from "../../utils/pagination";
import { atLeast } from "../../utils/validation";

export const listProductsQuerySchema = paginationQuerySchema;

export const addProductSchema = z.object({
  productType: z.string().refine(...atLeast(1)),
  productName: z.string().refine(...atLeast(1)),
  productPrice: z.number().nonnegative(),
  productDescription: z.string().refine(...atLeast(1)),
  productImage: z.string().refine(...atLeast(1)),
  productQty: z.number().nonnegative(),
  productSlug: z.string().refine(...atLeast(1)),
});

export const addToCartSchema = z.object({
  productId: z.string().refine(...atLeast(1)),
});

export type AddProductInput = z.infer<typeof addProductSchema>;
export type AddToCartInput = z.infer<typeof addToCartSchema>;
export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;
