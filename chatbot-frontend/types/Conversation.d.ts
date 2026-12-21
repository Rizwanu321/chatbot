type ConversationItem = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  matched_excerpt?: string | null;
};

type ConversationsResponse = {
  conversations: ConversationItem[];
  total: number;
};

type ConversationMessagesResponse = {
  conversation_id: string;
  messages: ChatMessageItem[];
};
