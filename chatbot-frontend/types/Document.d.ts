type DocumentStatus = "pending" | "processing" | "ready" | "failed" | "retired";

type DocumentItem = {
  id: string;
  title: string;
  status: DocumentStatus;
  current_version: number;
  chunk_count: number;
  created_at: string;
};

type DocumentDetail = DocumentItem & {
  view_url: string | null;
  download_url: string | null;
  content_type: string | null;
};

type DocumentsResponse = {
  documents: DocumentItem[];
  total: number;
  page?: number;
  size?: number;
};

type PresignedUploadResponse = {
  document_id: string;
  upload_url: string;
  headers: Record<string, string>;
};
