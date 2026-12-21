type ChatSource = {
  index: number;
  document_id: string;
  title: string;
  page: number;
  excerpt: string;
  score: number | null;
  retrieval_mode?: "semantic" | "sequential" | string;
};

type ChatMessageItem = {
  id?: number;
  role: "user" | "assistant";
  content: string;
  created_at?: string;
  sources?: ChatSource[];
  status?: string;
  agent?: string;
  guardrail_reason?: string;
  approval_id?: string;
  approval_status?: "pending" | "approved" | "rejected";
  approval_note?: string;
  approval_trigger_reason?: string;
  feedback_rating?: number;
  feedback_note?: string;
  isStreaming?: boolean;
  streamingLabel?: string;
};

type ChatResponse = {
  answer: string;
  sources: ChatSource[];
  status: string;
  agent?: string;
  guardrail_reason?: string;
  conversation_id?: string;
  message_id?: number;
  approval_id?: string;
  approval_status?: "pending" | "approved" | "rejected";
  approval_note: string | null;
  approval_trigger_reason: string | null;
  action_payload: ApprovalActionPayload | null;
};

type StreamChatPayload = {
  question: string;
  conversation_id?: string;
  document_id?: string;
};

type StreamStatusEvent = {
  stage: string;
  label: string;
};

type StreamMetaEvent = {
  conversation_id?: string;
  agent?: string;
};

type StreamChatCallbacks = {
  onStatus?: (status: StreamStatusEvent) => void;
  onMeta?: (meta: StreamMetaEvent) => void;
  onDelta?: (text: string) => void;
  onDone?: (response: ChatResponse) => void;
};
