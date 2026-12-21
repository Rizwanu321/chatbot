import { isEmail } from "validator";
import { z } from "zod";

export const SendTestEmailSchema = z.object({
  to: z
    .string()
    .trim()
    .min(1, "This field is required!")
    .refine((val) => isEmail(val), "Enter a valid email address!"),
});

export type SendTestEmailInput = z.infer<typeof SendTestEmailSchema>;
