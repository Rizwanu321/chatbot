type ApprovalActionPayload = {
  type?: string;
  agent?: string;
  to?: string;
  subject?: string;
  body?: string;
  document_id: string | null;
  document_title: string | null;
  content_query: string | null;
  delivery_status?: "pending_approval" | "sent" | "simulated" | "failed" | string;
  provider?: string;
  provider_message_id: string | null;
  error: string | null;
};

type ApprovalItem = {
  id: string;
  requester: string;
  requester_name: string | null;
  requester_email: string | null;
  question: string;
  status: "pending" | "approved" | "rejected";
  trigger_reason?: string;
  decision_note?: string;
  reviewer: string | null;
  reviewer_name: string | null;
  reviewer_email: string | null;
  conversation_id: string | null;
  document_id: string | null;
  message_id: number | null;
  executed?: boolean;
  result_answer: string | null;
  result_sources?: ChatSource[];
  action_payload: ApprovalActionPayload | null;
  created_at: string;
  reviewed_at: string | null;
};

type ApprovalSummary = {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
};

type ApprovalsResponse = {
  approvals: ApprovalItem[];
  total: number;
  page?: number;
  size?: number;
  summary?: ApprovalSummary;
};

type ApprovalDecisionResponse = {
  id: string;
  status: "approved" | "rejected";
  executed: boolean;
  decision_note?: string;
  action_payload: ApprovalActionPayload | null;
  result_answer: string | null;
  result_sources?: ChatSource[];
  conversation_id: string | null;
  message_id: number | null;
  execution_error?: string;
};
