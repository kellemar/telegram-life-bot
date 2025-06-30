import { env, pipeline } from 'transformers'
//import { pipeline, env } from 'npm:@xenova/transformers';

// Preparation for Deno runtime
env.useBrowserCache = false
env.allowLocalModels = false
const AZURE_OPENAI_API_KEY = Deno.env.get('AZURE_OPENAI_API_KEY')!;
  
const pipe = await pipeline(
    'feature-extraction',
    'Supabase/gte-small',
  );

export const createTextEmbeddings = async (text: string) => {

const output = await pipe(text, {
    pooling: 'mean',
    normalize: true,
  });

  // Extract the embedding output
  const embedding = Array.from(output.data);
  return embedding as number[];

};
export const createOpenAIEmbeddings = async (sanitizedQuery: string) => {

  const embeddingResponse = await fetch('https://avg-openai.openai.azure.com/openai/deployments/embedding-ada-002/embeddings?api-version=2023-08-01-preview', {
    method: 'POST',
    headers: {
      'api-key': AZURE_OPENAI_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      input: sanitizedQuery,
    }),
  })

  if (embeddingResponse.status !== 200) {
    throw new Error(await embeddingResponse.text());
  }
  const embeddingJSON = await embeddingResponse.json()
  return embeddingJSON.data[0].embedding as number[];

}