type FeedbackItem = {
  id: number;
  document_id: string | null;
  conversation_id: string | null;
  message_id: number | null;
  rating: number;
  note: string;
  created_at: string;
  document_title: string | null;
  conversation_title: string | null;
  message_excerpt: string | null;
};

type FeedbackSummary = {
  total: number;
  positive: number;
  neutral: number;
  negative: number;
  satisfaction_rate: number | null;
};

type FeedbackResponse = {
  feedback: FeedbackItem[];
  total: number;
  page?: number;
  size?: number;
  summary?: FeedbackSummary;
};
