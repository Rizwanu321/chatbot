type GuardrailEventItem = {
  action: string;
  total: number;
};

type AdminGuardrailsResponse = {
  events: GuardrailEventItem[];
  mode: string;
  managed_bedrock_guardrails: boolean;
};

type GuardrailAuditItem = {
  id: number;
  actor: string;
  user_name: string | null;
  user_email: string | null;
  action: "guardrail_input_blocked" | "guardrail_output_blocked" | string;
  reason: string;
  prompt: string;
  created_at: string;
};

type GuardrailAuditSummary = {
  total: number;
  input_blocked: number;
  output_blocked: number;
  top_reason: string | null;
};

type GuardrailAuditResponse = {
  events: GuardrailAuditItem[];
  total: number;
  page?: number;
  size?: number;
  summary?: GuardrailAuditSummary;
};
