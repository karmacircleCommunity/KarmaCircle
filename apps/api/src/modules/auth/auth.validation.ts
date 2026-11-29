import { z } from "zod";

/**
 * Profile text as signup accepts it: a number or boolean is saved as text.
 * Bounded, because anyone can sign up and the database is small.
 */
const boundedText = (max: number) =>
  z.preprocess(
    (value) =>
      typeof value === "number" || typeof value === "boolean"
        ? String(value)
        : value === null
          ? undefined
          : value,
    z.string().max(max).optional(),
  );
const profileText = boundedText(200);
const profileLink = boundedText(2048);

const profileAddress = z.preprocess(
  (value) => (value === null ? undefined : value),
  z
    .object({
      line1: profileText,
      line2: profileText,
      city: profileText,
      state: profileText,
      country: profileText,
      pincode: profileText,
    })
    .optional(),
);

export const signupSchema = z
  .object({
    email: z.string().email().max(254),
    password: z.string().min(1, "Password is required").max(200),
    name: boundedText(120),
    phone: profileText,
    description: boundedText(5000),
    profilePicture: profileLink,
    bannerPicture: profileLink,
    address: profileAddress,
  })
  .passthrough();

export const signinSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1, "Password is required"),
});

export const updatePasswordSchema = z.object({
  email: z.string().email(),
  oldPassword: z.string().min(1, "Old password is required"),
  newPassword: z
    .string()
    .min(5, "Password Length must be greater than 5 characters"),
});

export const checkEmailSchema = z.object({
  email: z.string().email(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1, "Token is required"),
  newPassword: z
    .string()
    .min(5, "Password Length must be greater than 5 characters"),
});

export type SignupInput = z.infer<typeof signupSchema>;
export type SigninInput = z.infer<typeof signinSchema>;
export type UpdatePasswordInput = z.infer<typeof updatePasswordSchema>;
export type CheckEmailInput = z.infer<typeof checkEmailSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
