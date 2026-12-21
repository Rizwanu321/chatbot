type MetricCountItem = {
  status?: string;
  rating?: number;
  total: number;
};

type AdminMetricsSummary = {
  total_users: number;
  active_users: number;
  total_conversations: number;
  total_messages: number;
  assistant_messages: number;
  total_chunks: number;
  pending_approvals: number;
  approved_approvals: number;
  rejected_approvals: number;
  satisfaction_rate: number | null;
};

type AdminSystemInfo = {
  db_healthy: boolean;
  chat_model: string;
  embed_provider: string;
  embed_model: string;
  email_provider: string;
  hitl_enabled: boolean;
  email_require_approval: boolean;
  web_search_enabled?: boolean;
};

type AdminAuditActivityItem = {
  id: number;
  actor: string;
  action: string;
  created_at: string;
  user_name: string | null;
  user_email: string | null;
};

type AdminTestEmailResponse = {
  provider: string;
  simulated: boolean;
  message_id: string | null;
  to: string;
};

type AdminMetricsResponse = {
  documents: MetricCountItem[];
  feedback: MetricCountItem[];
  summary?: AdminMetricsSummary;
  system?: AdminSystemInfo;
  recent_audit?: AdminAuditActivityItem[];
};
