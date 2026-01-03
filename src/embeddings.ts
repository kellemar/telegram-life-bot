import { Env } from "./env";

/**
 * Create text embeddings using OpenAI's text-embedding-3-small model
 *
 * Note: The original Deno version used Transformers.js with Supabase/gte-small,
 * but that doesn't work in Cloudflare Workers. We use OpenAI's embedding API instead,
 * which produces 1536-dimensional vectors compatible with the existing database schema.
 */
export const createTextEmbeddings = async (
  text: string,
  env: Env
): Promise<number[]> => {
  const response = await fetch(
    "https://gateway.ai.cloudflare.com/v1/c5c4f140e97ec01874902e99f1cc930b/avobot/openai/embeddings",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        input: text,
        model: "text-embedding-3-small",
      }),
    }
  );

  if (!response.ok) {
    throw new Error(`Embedding API error: ${await response.text()}`);
  }

  const embeddingJSON = (await response.json()) as {
    data: Array<{ embedding: number[] }>;
  };
  return embeddingJSON.data[0].embedding;
};

/**
 * Alternative: Create embeddings using Azure OpenAI
 */
export const createAzureEmbeddings = async (
  sanitizedQuery: string,
  env: Env
): Promise<number[]> => {
  if (!env.AZURE_OPENAI_API_KEY) {
    throw new Error("AZURE_OPENAI_API_KEY not configured");
  }

  const embeddingResponse = await fetch(
    "https://avg-openai.openai.azure.com/openai/deployments/embedding-ada-002/embeddings?api-version=2023-08-01-preview",
    {
      method: "POST",
      headers: {
        "api-key": env.AZURE_OPENAI_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        input: sanitizedQuery,
      }),
    }
  );

  if (embeddingResponse.status !== 200) {
    throw new Error(await embeddingResponse.text());
  }
  const embeddingJSON = (await embeddingResponse.json()) as {
    data: Array<{ embedding: number[] }>;
  };
  return embeddingJSON.data[0].embedding;
};
