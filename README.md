# Supabase Telegram Bot

This is a powerful Telegram bot that leverages the capabilities of Supabase and OpenAI to provide a wide range of features. The bot can engage in conversations, store and retrieve notes, search the web, analyze images, transcribe audio messages, and generate images.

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

## Getting Started

### Prerequisites

- [Deno](https://deno.land/)
- [Supabase](https://supabase.com/) account
- [OpenAI](https://openai.com/) API key
- A Telegram Bot API Key from [BotFather](https://t.me/botfather)
- [QStash](https://upstash.com/qstash) account (optional, for background processing)

### Installation

1.  **Clone the repository:**

    ```bash
    git clone https://github.com/your-username/supabase-tg-bot.git
    cd supabase-tg-bot
    ```

2.  **Set up Supabase:**
    - Create a new project on Supabase.
    - Enable the `vector` extension. You can do this by running `CREATE EXTENSION IF NOT EXISTS vector;` in the Supabase SQL Editor.
    - In your Supabase project, go to the SQL Editor and run the following queries to set up the necessary tables:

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

    - You will also need to create the `match_documents` function in your Supabase SQL Editor. The definition for this function will depend on your specific needs, but it should take a `query_embedding`, `match_threshold`, `match_count`, and `user_id` as arguments and return a set of documents. Here are some examples:
    ```sql
    --Function to match documents
    CREATE OR REPLACE FUNCTION match_documents(query_embedding vector(1536), match_threshold float, match_count int, user_id int)
    RETURNS TABLE(
        id bigint,
        content text,
        title text,
        content_type text,
        similarity float)
    LANGUAGE plpgsql
    AS $$
    BEGIN
        RETURN QUERY
        SELECT
            documents.id,
            documents.content,
            documents.title,
            documents.content_type,
            1 - (documents.embedding <=>query_embedding) AS similarity
        FROM
            documents
        WHERE
            documents.user_id = user_id AND 1 - (documents.embedding <=>query_embedding) > match_threshold
        ORDER BY
            similarity DESC
        LIMIT match_count;
    END;
    $$;

    --Function to match documents with date
    create
    or replace function match_documents_date (
      query_embedding vector(1536),
      match_threshold float,
      match_count int,
      user_id int,
      dates_check text
    ) returns table (
      id bigint,
      content text,
      title text,
      content_type text,
      similarity float
    ) language plpgsql as $$
    begin
    return query
    select
      documents.id,
      documents.content,
      documents.title,
      documents.content_type,
      1 - (documents.embedding <=> query_embedding) as similarity
    from
      documents
    where
      documents.user_id = user_id and 1 - (documents.embedding <=> query_embedding) > match_threshold
      and documents.sig_dates = dates_check
    order by
      similarity desc
    limit match_count;
    end;
    $$;

    --Function to match documents with date range
    create
    or replace function match_documents_date_range (
      query_embedding vector(1536),
      match_threshold float,
      match_count int,
      user_id int,
      dates_check1 text,
      dates_check2 text
    ) returns table (
      id bigint,
      content text,
      title text,
      content_type text,
      similarity float
    ) language plpgsql as $$
    begin
    return query
    select
      documents.id,
      documents.content,
      documents.title,
      documents.content_type,
      1 - (documents.embedding <=> query_embedding) as similarity
    from
      documents
    where
      documents.user_id = user_id and 1 - (documents.embedding <=> query_embedding) > match_threshold
      and documents.sig_dates between dates_check1 and dates_check2
    order by
      similarity desc
    limit match_count;
    end;
    $$;
    ```
    - Get your Supabase project URL and anon key.

3.  **Environment Variables:**
    Create a `constants.ts` file in the `telegram-bot` directory and add the following environment variables:

    ```typescript
    export const TG_BOT_API_KEY = "YOUR_TELEGRAM_BOT_API_KEY";
    export const TG_SUPABASE_URL = "YOUR_SUPABASE_URL";
    export const TG_SUPABASE_ANON_KEY = "YOUR_SUPABASE_ANON_KEY";
    export const OPENAI_API_KEY = "YOUR_OPENAI_API_KEY";
    export const QSTASH_API_KEY = "YOUR_QSTASH_API_KEY"; // Optional
    ```
    Or you can set them as environment variables in your deployment environment.

4.  **Run the bot:**

    ```bash
    deno run --allow-net --allow-env telegram-bot/index.ts
    ```

## Usage

Once the bot is running, you can interact with it on Telegram.

### Commands

-   `/start`: Initialize the bot and see the welcome message.
-   `/help`: Display the help message with all available commands and features.
-   `/note <your note>`: Save a text note.
-   `/find <search query>`: Search through your notes and documents.
-   `/imagine <image description>`: Generate an image based on your description.
-   `/web <search query>`: Search the web for information.
-   `/timezone <offset>`: Set your timezone (e.g., `/timezone 5` or `/timezone -8`).

### Other Interactions

-   **Send a photo**: The bot will analyze the image and describe it. You can add a caption for more context.
-   **Send a document**: The bot will store the document for future retrieval.
-   **Send a voice message**: The bot will transcribe the audio.

## How It Works

-   **Telegram Bot Framework**: The bot is built using the `grammy` library for Deno.
-   **Database and Embeddings**: `Supabase` is used as the database. The `pgvector` extension is used to store and search for text embeddings generated by OpenAI.
-   **AI Functionality**: All AI-powered features are provided by the `OpenAI API`.
-   **Background Jobs**: `QStash` is used to trigger a Supabase Edge Function to process and store chat history and embeddings in the background, preventing delays in the bot's response time. 

## Additional Notes

-   You can update the model to the new GPT-4.1 or o3 ones if needed. This was previously run with a combination of GPT-3.5 and GPT-4 Turbo and it still runs well with either. 