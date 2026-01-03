# Telegram Life Bot (Alfred)

A powerful Telegram bot that leverages Cloudflare Workers, Supabase, and OpenAI to provide a wide range of features. The bot can engage in conversations, store and retrieve notes, search the web, analyze images, transcribe audio messages, and generate images.

## Features

- **Conversational AI**: Chat with the bot, ask questions, and get intelligent responses powered by OpenAI's GPT models.
- **Note Taking**: Store and retrieve notes, documents, and important information.
- **Semantic Search**: Use the `/find` command to search through your stored notes and documents using natural language.
- **Image Recognition**: Upload a photo, and the bot will describe what it sees.
- **Image Generation**: Create unique images from a text description using the `/imagine` command.
- **Web Search**: Get up-to-date information from the internet with the `/web` command.
- **Audio Transcription**: Send a voice message, and the bot will transcribe it for you.
- **User-Specific Context**: The bot remembers your conversation history and timezone for a personalized experience.
- **Supabase Integration**: Uses Supabase for the database, session storage, and vector search (pgvector).
- **OpenAI Integration**: Leverages various OpenAI APIs for text generation, image analysis, and embeddings.
- **Cloudflare Workers**: Runs on Cloudflare's edge network for low-latency responses worldwide.

## Architecture

```
┌─────────────────┐     ┌─────────────────────┐     ┌──────────────┐
│  Telegram API   │────▶│  Cloudflare Workers │────▶│   Supabase   │
└─────────────────┘     └─────────────────────┘     └──────────────┘
                                  │                        │
                                  ▼                        │
                        ┌─────────────────┐               │
                        │  OpenAI API     │               │
                        │  (via CF Gateway)│               │
                        └─────────────────┘               │
                                  │                        │
                                  ▼                        │
                        ┌─────────────────┐               │
                        │    QStash       │───────────────┘
                        │  (Background)   │
                        └─────────────────┘
```

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v18 or later)
- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/) (`npm install -g wrangler`)
- [Cloudflare Account](https://dash.cloudflare.com/sign-up)
- [Supabase](https://supabase.com/) account
- [OpenAI](https://openai.com/) API key
- A Telegram Bot API Key from [BotFather](https://t.me/botfather)
- [QStash](https://upstash.com/qstash) account (for background processing)

### Installation

1. **Clone the repository:**

   ```bash
   git clone https://github.com/your-username/telegram-life-bot.git
   cd telegram-life-bot
   ```

2. **Install dependencies:**

   ```bash
   npm install
   ```

3. **Set up Supabase:**

   - Create a new project on Supabase.
   - Enable the `vector` extension by running `CREATE EXTENSION IF NOT EXISTS vector;` in the Supabase SQL Editor.
   - Run the following SQL to set up the necessary tables:

   ```sql
   -- Create user table
   CREATE TABLE "public"."user" (
       "id" bigint NOT NULL,
       "telegram_id" bigint,
       "username" "text",
       "first_name" "text",
       "last_name" "text",
       "chat_id" bigint,
       "timezone_offset" "text"
   );
   ALTER TABLE "public"."user" OWNER TO "postgres";
   CREATE SEQUENCE "public"."user_id_seq"
       START WITH 1
       INCREMENT BY 1
       NO MINVALUE
       NO MAXVALUE
       CACHE 1;
   ALTER TABLE "public"."user_id_seq" OWNER TO "postgres";
   ALTER SEQUENCE "public"."user_id_seq" OWNED BY "public"."user"."id";
   ALTER TABLE ONLY "public"."user" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."user_id_seq"'::"regclass");
   ALTER TABLE ONLY "public"."user" ADD CONSTRAINT "user_pkey" PRIMARY KEY ("id");
   ALTER TABLE ONLY "public"."user" ADD CONSTRAINT "user_telegram_id_key" UNIQUE ("telegram_id");

   -- Create session table (for grammY)
   CREATE TABLE "public"."session" (
       "key" "text" NOT NULL,
       "value" "jsonb" NOT NULL
   );
   ALTER TABLE "public"."session" OWNER TO "postgres";
   ALTER TABLE ONLY "public"."session" ADD CONSTRAINT "session_pkey" PRIMARY KEY ("key");

   -- Create documents table
   CREATE TABLE "public"."documents" (
       "id" bigint NOT NULL,
       "content" "text",
       "embedding" "public"."vector"(1536),
       "user_id" bigint,
       "file_url" "text",
       "title" "text",
       "content_type" "text",
       "sig_dates" "date"
   );
   ALTER TABLE "public"."documents" OWNER TO "postgres";
   CREATE SEQUENCE "public"."documents_id_seq"
       START WITH 1
       INCREMENT BY 1
       NO MINVALUE
       NO MAXVALUE
       CACHE 1;
   ALTER TABLE "public"."documents_id_seq" OWNER TO "postgres";
   ALTER SEQUENCE "public"."documents_id_seq" OWNED BY "public"."documents"."id";
   ALTER TABLE ONLY "public"."documents" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."documents_id_seq"'::"regclass");
   ALTER TABLE ONLY "public"."documents" ADD CONSTRAINT "documents_pkey" PRIMARY KEY ("id");
   ALTER TABLE ONLY "public"."documents" ADD CONSTRAINT "documents_user_id_fkey" FOREIGN KEY (user_id) REFERENCES "user"(id);

   -- Create profile table
   CREATE TABLE "public"."profile" (
       "id" bigint NOT NULL,
       "fk_user_id" bigint,
       "generated_profile" "text"
   );
   ALTER TABLE "public"."profile" OWNER TO "postgres";
   CREATE SEQUENCE "public"."profile_id_seq"
       AS integer
       START WITH 1
       INCREMENT BY 1
       NO MINVALUE
       NO MAXVALUE
       CACHE 1;
   ALTER TABLE "public"."profile_id_seq" OWNER TO "postgres";
   ALTER SEQUENCE "public"."profile_id_seq" OWNED BY "public"."profile"."id";
   ALTER TABLE ONLY "public"."profile" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."profile_id_seq"'::"regclass");
   ALTER TABLE ONLY "public"."profile" ADD CONSTRAINT "profile_pkey" PRIMARY KEY ("id");
   ALTER TABLE ONLY "public"."profile" ADD CONSTRAINT "profile_fk_user_id_fkey" FOREIGN KEY (fk_user_id) REFERENCES "user"(id);
   ```

   - Create the required PostgreSQL functions:

   ```sql
   -- Function to match documents
   CREATE OR REPLACE FUNCTION match_documents(
       query_embedding vector(1536),
       match_threshold float,
       match_count int,
       user_id int,
       filter jsonb DEFAULT '{}'::jsonb
   )
   RETURNS TABLE(
       id bigint,
       content text,
       title text,
       content_type text,
       similarity float,
       metadata jsonb
   )
   LANGUAGE plpgsql
   AS $$
   BEGIN
       RETURN QUERY
       SELECT
           documents.id,
           documents.content,
           documents.title,
           documents.content_type,
           1 - (documents.embedding <=> query_embedding) AS similarity,
           jsonb_build_object('sig_dates', documents.sig_dates, 'file_url', documents.file_url) AS metadata
       FROM
           documents
       WHERE
           documents.user_id = match_documents.user_id
           AND 1 - (documents.embedding <=> query_embedding) > match_threshold
       ORDER BY
           similarity DESC
       LIMIT match_count;
   END;
   $$;

   -- Function to match documents with date
   CREATE OR REPLACE FUNCTION match_documents_date(
       query_embedding vector(1536),
       match_threshold float,
       match_count int,
       user_id int,
       filter jsonb DEFAULT '{}'::jsonb,
       dates_check text
   )
   RETURNS TABLE(
       id bigint,
       content text,
       title text,
       content_type text,
       similarity float,
       metadata jsonb
   )
   LANGUAGE plpgsql
   AS $$
   BEGIN
       RETURN QUERY
       SELECT
           documents.id,
           documents.content,
           documents.title,
           documents.content_type,
           1 - (documents.embedding <=> query_embedding) AS similarity,
           jsonb_build_object('sig_dates', documents.sig_dates, 'file_url', documents.file_url) AS metadata
       FROM
           documents
       WHERE
           documents.user_id = match_documents_date.user_id
           AND 1 - (documents.embedding <=> query_embedding) > match_threshold
           AND documents.sig_dates::text = dates_check
       ORDER BY
           similarity DESC
       LIMIT match_count;
   END;
   $$;

   -- Function to match documents with date range
   CREATE OR REPLACE FUNCTION match_documents_date_range(
       query_embedding vector(1536),
       match_threshold float,
       match_count int,
       user_id int,
       filter jsonb DEFAULT '{}'::jsonb,
       dates_check1 text,
       dates_check2 text
   )
   RETURNS TABLE(
       id bigint,
       content text,
       title text,
       content_type text,
       similarity float,
       metadata jsonb
   )
   LANGUAGE plpgsql
   AS $$
   BEGIN
       RETURN QUERY
       SELECT
           documents.id,
           documents.content,
           documents.title,
           documents.content_type,
           1 - (documents.embedding <=> query_embedding) AS similarity,
           jsonb_build_object('sig_dates', documents.sig_dates, 'file_url', documents.file_url) AS metadata
       FROM
           documents
       WHERE
           documents.user_id = match_documents_date_range.user_id
           AND 1 - (documents.embedding <=> query_embedding) > match_threshold
           AND documents.sig_dates BETWEEN dates_check1::date AND dates_check2::date
       ORDER BY
           similarity DESC
       LIMIT match_count;
   END;
   $$;
   ```

4. **Configure Cloudflare Workers Secrets:**

   Login to Cloudflare:
   ```bash
   wrangler login
   ```

   Add your secrets:
   ```bash
   wrangler secret put TG_BOT_API_KEY
   wrangler secret put TG_SUPABASE_URL
   wrangler secret put TG_SUPABASE_ANON_KEY
   wrangler secret put OPENAI_API_KEY
   wrangler secret put QSTASH_API_KEY

   # Optional secrets
   wrangler secret put TAVILY_API_KEY
   wrangler secret put RAPID_API_KEY
   ```

5. **Deploy to Cloudflare Workers:**

   ```bash
   npm run deploy
   ```

6. **Set up the Telegram Webhook:**

   After deploying, set up the webhook with Telegram. Replace the values below:

   ```bash
   curl "https://api.telegram.org/bot<YOUR_BOT_TOKEN>/setWebhook?url=https://<YOUR_WORKER_NAME>.<YOUR_SUBDOMAIN>.workers.dev?secret=<YOUR_BOT_TOKEN>"
   ```

   Example:
   ```bash
   curl "https://api.telegram.org/bot123456789:ABC-DEF/setWebhook?url=https://telegram-life-bot.myaccount.workers.dev?secret=123456789:ABC-DEF"
   ```

## Development

Run the bot locally for development:

```bash
npm run dev
```

This starts a local development server. You can use a tool like [ngrok](https://ngrok.com/) to expose your local server to the internet for webhook testing.

## Usage

Once the bot is deployed and the webhook is set up, you can interact with it on Telegram.

### Commands

- `/start`: Initialize the bot and see the welcome message.
- `/help`: Display the help message with all available commands and features.
- `/note <your note>`: Save a text note.
- `/find <search query>`: Search through your notes and documents.
- `/imagine <image description>`: Generate an image based on your description.
- `/web <search query>`: Search the web for information.
- `/timezone <offset>`: Set your timezone (e.g., `/timezone 5` or `/timezone -8`).

### Other Interactions

- **Send a photo**: The bot will analyze the image and describe it. You can add a caption for more context.
- **Send a document**: The bot will store the document for future retrieval.
- **Send a voice message**: The bot will transcribe the audio.

## Project Structure

```
telegram-life-bot/
├── package.json          # npm dependencies and scripts
├── wrangler.toml         # Cloudflare Workers configuration
├── tsconfig.json         # TypeScript configuration
├── src/
│   ├── index.ts          # Main worker entry point
│   ├── openai.ts         # OpenAI API interactions
│   ├── vectors.ts        # Vector database operations
│   ├── embeddings.ts     # Text embeddings generation
│   ├── utils.ts          # Utility functions
│   ├── whisper.ts        # Audio transcription
│   ├── types.ts          # TypeScript type definitions
│   └── env.ts            # Environment bindings interface
└── README.md             # This file
```

## Migration from Supabase Edge Functions

This project was migrated from Supabase Edge Functions (Deno) to Cloudflare Workers. Key changes:

| Aspect | Before (Deno) | After (Cloudflare Workers) |
|--------|--------------|---------------------------|
| Runtime | Deno | Cloudflare Workers (Node.js compat) |
| Imports | Deno URL imports | npm packages |
| Entry Point | `serve()` from std/server | Workers `fetch()` handler |
| Embeddings | Transformers.js (local) | OpenAI API |
| Environment | `Deno.env.get()` | Workers env bindings |

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `TG_BOT_API_KEY` | Yes | Telegram Bot API token from BotFather |
| `TG_SUPABASE_URL` | Yes | Supabase project URL |
| `TG_SUPABASE_ANON_KEY` | Yes | Supabase anonymous key |
| `OPENAI_API_KEY` | Yes | OpenAI API key |
| `QSTASH_API_KEY` | Yes | Upstash QStash API key |
| `TAVILY_API_KEY` | No | Tavily API key for web search |
| `RAPID_API_KEY` | No | RapidAPI key for stock prices |

## License

MIT
