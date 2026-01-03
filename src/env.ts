/**
 * Environment bindings for Cloudflare Workers
 *
 * These are injected by Cloudflare Workers runtime.
 * Set secrets using: wrangler secret put SECRET_NAME
 */
export interface Env {
  // Telegram
  TG_BOT_API_KEY: string;

  // Supabase
  TG_SUPABASE_URL: string;
  TG_SUPABASE_ANON_KEY: string;

  // OpenAI
  OPENAI_API_KEY: string;

  // QStash (Upstash)
  QSTASH_API_KEY: string;

  // Optional: Tavily for web search
  TAVILY_API_KEY?: string;

  // Optional: RapidAPI for stock prices
  RAPID_API_KEY?: string;

  // Optional: Azure OpenAI
  AZURE_OPENAI_API_KEY?: string;
  AZURE_OPENAI_API_KEY_GPT4?: string;

  // Optional: Alternative providers
  TOGETHER_API_KEY?: string;
  ANYSCALE_API?: string;

  // Optional: Cloudflare AI binding (if using Workers AI for embeddings)
  // AI?: Ai;
}

// Model constants
export const MODEL_GPT35 = "gpt-3.5-turbo";
export const MODEL_GPT4 = "gpt-4-turbo-preview";
export const MODEL_GPT4O = "gpt-4o";
export const MODEL_GPT4O_MINI = "gpt-4o-mini";
