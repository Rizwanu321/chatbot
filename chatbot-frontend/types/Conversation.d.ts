type ConversationItem = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

type ConversationsResponse = {
  conversations: ConversationItem[];
  total: number;
};

type ConversationMessagesResponse = {
  conversation_id: string;
  messages: ChatMessageItem[];
};
