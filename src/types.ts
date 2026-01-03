export type ChatHistory = {
  content: string;
  chat_role: ChatRole;
  query_type: QueryType;
  fk_user_id: number;
  timezone: number;
};

export type ChatHistoryRoles = {
  input: string;
  output: string;
};

export type QueryType =
  | "text"
  | "note"
  | "image_generation"
  | "store_document"
  | "image_recognition";
export type ChatRole = "user" | "assistant";

export type Document = {
  content: string;
  embedding: number[];
  metadata: DocumentMetadata;
  fk_user_id: number;
  content_type: string;
  timezone: number;
  sig_dates: string;
};

type DocumentMetadata = {
  title: string;
  file_url: string;
  sig_dates: string | "";
};

export type ContextDocument = {
  content: string;
  metadata: DocumentMetadata | null;
  content_type: string | null;
};

export type Message = {
  role: string;
  content: string;
};

export type Messages = {
  messages: Message[];
};

type OpenAIResponse = {
  content: string;
  sources: Array<string>;
};

export type HTTPResponseAnswer = {
  answer: OpenAIResponse;
  question_uuid: number | null;
};

export type HTTPStatusCodes = 200 | 500 | 503;

export type TavilyResult = {
  title: string;
  url: string;
  content: string;
};

type User = {
  telegram_id: number;
  first_name: string;
  username: string;
  timezone_offset: number;
};

export type Profile = {
  fk_user_id: number;
  generated_profile: string;
  news_query: string;
  user: User | null;
};

export type QueryContext = {
  intents: Array<string>;
  game: string;
  data_source: string;
  token_name: string;
  question: string;
};

export type GeneratedAnswer = {
  answer: OpenAIResponse;
};

export type ProcessedCampaignData = {
  name: string | null;
  type: string | null;
  status: string | null;
  description: string | null;
  chain: string | null;
  start_time: string | null;
  end_time: string | null;
  thumbnail: string | null;
  total_participants: number | null;
  reward_name: string | null;
  reward_type: string | null;
  reward_token: string | null;
  lp: number | null;
  source_id: string | null;
  source_name: string | null;
  distribution_type: string | null;
  brand: string | null;
  alias: string | null;
};

// Session types for grammY
export type MessageLLM = {
  role: string;
  content: string;
};

export interface SessionData {
  messageList: MessageLLM[];
  userId: number;
  telegramID: number;
  timezone: number;
}
