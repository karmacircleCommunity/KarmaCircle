import { z } from "zod";

export const createReportSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  email: z.string().email().max(254),
  reportmessage: z.string().min(1).max(5000),
});

export type CreateReportInput = z.infer<typeof createReportSchema>;
