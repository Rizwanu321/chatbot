import { z } from "zod";

const approvalNoteSchema = z
  .string()
  .trim()
  .max(500, "Should contain max of 500 characters!")
  .optional();

export const ApproveApprovalSchema = z.object({
  approve: z.literal(true),
  note: approvalNoteSchema,
});

export type ApproveApprovalInput = z.infer<typeof ApproveApprovalSchema>;

export const RejectApprovalSchema = z.object({
  approve: z.literal(false),
  note: approvalNoteSchema,
});

export type RejectApprovalInput = z.infer<typeof RejectApprovalSchema>;

export const DecisionApprovalSchema = z.object({
  note: approvalNoteSchema,
});

export type DecisionApprovalInput = z.infer<typeof DecisionApprovalSchema>;

export const UpdateApprovalSchema = z.object({
  approve: z.boolean(),
  note: approvalNoteSchema,
});

export type UpdateApprovalInput = z.infer<typeof UpdateApprovalSchema>;
