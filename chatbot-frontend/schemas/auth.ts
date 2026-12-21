import { isAlphanumeric, isEmail } from "validator";
import { z } from "zod";

const strongPasswordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(72, "Password must be at most 72 characters")
  .refine((val) => /[A-Z]/.test(val), "Password must include at least one uppercase letter")
  .refine((val) => /[a-z]/.test(val), "Password must include at least one lowercase letter")
  .refine((val) => /\d/.test(val), "Password must include at least one number");

const fullNameSchema = z
  .string()
  .trim()
  .min(2, "Full name must be at least 2 characters")
  .max(100, "Full name must be at most 100 characters")
  .refine(
    (val) => isAlphanumeric(val, "en-US", { ignore: " .'-" }),
    "Invalid characters found in name",
  );

export const LoginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Email is required")
    .refine((val) => isEmail(val), "Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

export type LoginInput = z.infer<typeof LoginSchema>;

export const CreateAccountSchema = z
  .object({
    full_name: fullNameSchema,
    email: z
      .string()
      .trim()
      .min(1, "Email is required")
      .refine((val) => isEmail(val), "Enter a valid email address"),
    password: strongPasswordSchema,
    confirm_password: z.string().min(1, "Please confirm your password"),
  })
  .refine((data) => data.password === data.confirm_password, {
    message: "Passwords do not match",
    path: ["confirm_password"],
  });

export type CreateAccountInput = z.infer<typeof CreateAccountSchema>;

export const UpdateProfileSchema = z.object({
  full_name: fullNameSchema,
});

export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;

export const UpdatePasswordSchema = z
  .object({
    current_password: z.string().min(1, "Current password is required"),
    new_password: strongPasswordSchema,
    confirm_new_password: z.string().min(1, "Confirm your new password"),
  })
  .refine((data) => data.new_password === data.confirm_new_password, {
    message: "New passwords do not match",
    path: ["confirm_new_password"],
  })
  .refine((data) => data.new_password !== data.current_password, {
    message: "New password must be different from your current password",
    path: ["new_password"],
  });

export type UpdatePasswordInput = z.infer<typeof UpdatePasswordSchema>;
