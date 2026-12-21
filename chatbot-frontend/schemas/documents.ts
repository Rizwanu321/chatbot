import { isAlphanumeric } from "validator";
import { z } from "zod";

import { ALLOWED_UPLOAD_EXTENSIONS, MAX_UPLOAD_BYTES } from "@data";

export const CreateDocumentSchema = z.object({
  file: z
    .custom<File>((val) => typeof File !== "undefined" && val instanceof File, {
      message: "Please select a document file to upload",
    })
    .refine((file) => {
      const lower = file.name.toLowerCase();
      return ALLOWED_UPLOAD_EXTENSIONS.some((ext) => lower.endsWith(ext));
    }, "Allowed file types: PDF, DOCX, TXT, MD")
    .refine(
      (file) => file.size > 0 && file.size <= MAX_UPLOAD_BYTES,
      "File must be non-empty and under 10 MB",
    ),
});

export type CreateDocumentInput = z.infer<typeof CreateDocumentSchema>;

export const UpdateDocumentSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Document title is required")
    .max(180, "Title must be at most 180 characters")
    .refine(
      (val) => isAlphanumeric(val, "en-US", { ignore: " ._-(),:&'\"/+#[]!?" }),
      "Invalid characters found in title",
    ),
});

export type UpdateDocumentInput = z.infer<typeof UpdateDocumentSchema>;
