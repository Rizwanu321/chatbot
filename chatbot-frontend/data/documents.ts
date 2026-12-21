export const ALLOWED_UPLOAD_EXTENSIONS = [".pdf", ".docx", ".txt", ".md"] as const;

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export const DOCUMENT_STATUS_META: Record<
  DocumentStatus,
  { label: string; tone: "default" | "secondary" | "destructive" | "outline" }
> = {
  pending: { label: "Pending", tone: "secondary" },
  processing: { label: "Processing", tone: "secondary" },
  ready: { label: "Ready", tone: "default" },
  failed: { label: "Failed", tone: "destructive" },
  retired: { label: "Retired", tone: "outline" },
};
