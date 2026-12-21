import { isUUID } from "validator";
import { z } from "zod";

const ratingSchema = z
  .number()
  .int()
  .refine((val) => val === -1 || val === 0 || val === 1, "Rating must be -1, 0, or 1");

const noteSchema = z.string().trim().max(500, "Note must be at most 500 characters").default("");

const optionalUuidSchema = (label: string) =>
  z
    .string()
    .optional()
    .refine((val) => !val || isUUID(val), `Invalid ${label} ID`);

export const CreateFeedbackSchema = z.object({
  rating: ratingSchema,
  note: noteSchema,
  document_id: optionalUuidSchema("document"),
  conversation_id: optionalUuidSchema("conversation"),
});

export type CreateFeedbackInput = z.infer<typeof CreateFeedbackSchema>;

export const UpdateFeedbackSchema = z.object({
  rating: ratingSchema,
  note: noteSchema,
});

export type UpdateFeedbackInput = z.infer<typeof UpdateFeedbackSchema>;

export const InlineFeedbackSchema = z.object({
  note: z.string().trim().max(500, "Note must be at most 500 characters"),
});

export type InlineFeedbackInput = z.infer<typeof InlineFeedbackSchema>;
