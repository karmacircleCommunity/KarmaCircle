import { z } from "zod";
import { atLeast, atMost } from "../../utils/validation";

export const createReportSchema = z.object({
  firstName: z
    .string()
    .refine(...atLeast(1))
    .refine(...atMost(100)),
  lastName: z
    .string()
    .refine(...atLeast(1))
    .refine(...atMost(100)),
  email: z
    .string()
    .email()
    .refine(...atMost(254)),
  reportmessage: z
    .string()
    .refine(...atLeast(1))
    .refine(...atMost(5000)),
});

export type CreateReportInput = z.infer<typeof createReportSchema>;
