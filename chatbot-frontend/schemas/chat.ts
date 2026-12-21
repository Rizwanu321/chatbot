import { isAlphanumeric, isEmpty } from "validator";
import { z } from "zod";

export const CreateMessageSchema = z.object({
  question: z
    .string()
    .trim()
    .min(3, "Question must be at least 3 characters")
    .max(2000, "Question must be at most 2000 characters")
    .refine((val) => !isEmpty(val.trim()), "Question cannot be empty"),
});

export type CreateMessageInput = z.infer<typeof CreateMessageSchema>;

export const UpdateConversationSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Conversation title is required")
    .max(120, "Title must be at most 120 characters")
    .refine(
      (val) => isAlphanumeric(val, "en-US", { ignore: " ._-(),:&'\"/+#[]!?" }),
      "Invalid characters found in title",
    ),
});

export type UpdateConversationInput = z.infer<typeof UpdateConversationSchema>;
