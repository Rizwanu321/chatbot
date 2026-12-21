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

export const CreateUserSchema = z.object({
  full_name: fullNameSchema,
  email: z
    .string()
    .trim()
    .min(1, "Email is required")
    .refine((val) => isEmail(val), "Enter a valid email address"),
  password: strongPasswordSchema,
  role: z.enum(["user", "admin"]),
  is_active: z.boolean(),
});

export type CreateUserInput = z.infer<typeof CreateUserSchema>;

export const UpdateUserSchema = z.object({
  full_name: fullNameSchema,
  role: z.enum(["user", "admin"]),
  is_active: z.boolean(),
});

export type UpdateUserInput = z.infer<typeof UpdateUserSchema>;
