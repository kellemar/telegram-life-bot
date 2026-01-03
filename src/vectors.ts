import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { Env } from "./env";

// Text splitter - simple implementation replacing langchain
function splitText(text: string, chunkSize = 512, overlap = 50): string[] {
  const words = text.split(/\s+/);
  const chunks: string[] = [];
  let currentChunk: string[] = [];
  let currentSize = 0;

  for (const word of words) {
    // Rough token estimation (words ≈ tokens * 0.75)
    const wordTokens = Math.ceil(word.length / 4);
    if (currentSize + wordTokens > chunkSize && currentChunk.length > 0) {
      chunks.push(currentChunk.join(" "));
      // Keep overlap words
      const overlapWords = Math.floor(overlap / 4);
      currentChunk = currentChunk.slice(-overlapWords);
      currentSize = currentChunk.reduce(
        (acc, w) => acc + Math.ceil(w.length / 4),
        0
      );
    }
    currentChunk.push(word);
    currentSize += wordTokens;
  }

  if (currentChunk.length > 0) {
    chunks.push(currentChunk.join(" "));
  }

  return chunks;
}

const fetchFile = async (url: string): Promise<string> => {
  const response = await fetch(url, {
    headers: {
      "content-type": "text/plain",
    },
    method: "GET",
  });
  return (await response.text()).trim();
};

const getSupabaseClient = (env: Env): SupabaseClient => {
  return createClient(env.TG_SUPABASE_URL, env.TG_SUPABASE_ANON_KEY);
};

const sendEmbedStore = async (
  fileUrl: string,
  userId: number,
  content: string,
  title: string,
  content_type: string,
  env: Env,
  sig_dates = ""
): Promise<string> => {
  const url = `https://qstash.upstash.io/v2/publish/${env.TG_SUPABASE_URL}/functions/v1/embed-store`;
  await fetch(url, {
    body: JSON.stringify({
      fileUrl: fileUrl,
      userId: userId,
      content: content,
      title: title,
      content_type: content_type,
      apiKey: env.TG_BOT_API_KEY,
      sig_dates: sig_dates,
    }),
    headers: {
      "content-type": "application/json",
      Authorization: "Bearer " + env.QSTASH_API_KEY,
      "Upstash-Forward-x-region": "us-east-1",
    },
    method: "POST",
  });
  return "OK";
};

export const getProfile = async (
  userId: number,
  env: Env
): Promise<string> => {
  console.log("Searching documents");
  const supabase = getSupabaseClient(env);
  const { data, error } = await supabase
    .from("profile")
    .select("generated_profile")
    .eq("fk_user_id", userId)
    .limit(1);
  if (data && data.length > 0) {
    return data[0].generated_profile;
  }
  if (error) {
    console.log(`Error in getProfile: ${JSON.stringify(error)}`);
    return "error";
  }
  return "";
};

export const matchDocuments = async (
  searchVector: number[],
  userId: number,
  matchThreshold = 0.8,
  matchCount = 4,
  filterWith = {},
  env: Env
) => {
  console.log("Searching documents");
  const supabase = getSupabaseClient(env);
  const { error: matchError, data: resultData } = await supabase.rpc(
    "match_documents",
    {
      query_embedding: searchVector,
      match_threshold: matchThreshold,
      match_count: matchCount,
      user_id: userId,
      filter: filterWith,
    }
  );
  if (matchError) {
    console.log(
      `Error in vectors.ts: matchDocuments: ${JSON.stringify(matchError)}`
    );
    return "error";
  } else {
    console.log(`vector.ts: matchDocuments: ${JSON.stringify(resultData)}`);
    return resultData;
  }
};

export const matchDocumentsDate = async (
  searchVector: number[],
  userId: number,
  matchThreshold = 0.8,
  matchCount = 4,
  filterWith = {},
  datesCheck: string,
  env: Env
) => {
  console.log("Searching documents with date");
  const supabase = getSupabaseClient(env);
  const { error: matchError, data: resultData } = await supabase.rpc(
    "match_documents_date",
    {
      query_embedding: searchVector,
      match_threshold: matchThreshold,
      match_count: matchCount,
      user_id: userId,
      filter: filterWith,
      dates_check: datesCheck,
    }
  );
  if (matchError) {
    console.log(
      `Error in vectors.ts: matchDocumentsDate: ${JSON.stringify(matchError)}`
    );
    return "error";
  } else {
    console.log(`vector.ts: matchDocumentsDate: ${JSON.stringify(resultData)}`);
    return resultData;
  }
};

export const matchDocumentsDateRange = async (
  searchVector: number[],
  userId: number,
  matchThreshold = 0.8,
  matchCount = 4,
  filterWith = {},
  datesCheck: string[],
  env: Env
) => {
  console.log("Searching documents with date range");
  const supabase = getSupabaseClient(env);
  const { error: matchError, data: resultData } = await supabase.rpc(
    "match_documents_date_range",
    {
      query_embedding: searchVector,
      match_threshold: matchThreshold,
      match_count: matchCount,
      user_id: userId,
      filter: filterWith,
      dates_check1: datesCheck[0],
      dates_check2: datesCheck[1],
    }
  );
  if (matchError) {
    console.log(
      `Error in vectors.ts: matchDocumentsDate: ${JSON.stringify(matchError)}`
    );
    return "error";
  } else {
    console.log(`vector.ts: matchDocumentsDate: ${JSON.stringify(resultData)}`);
    return resultData;
  }
};

export const storeNote = async (
  note: string,
  userId: number,
  env: Env,
  noteType = "note",
  sig_dates = ""
): Promise<string> => {
  console.log("Storing note");
  const splitDocs = splitText(note);
  for (const doc of splitDocs) {
    sendEmbedStore("", userId, doc, "", noteType, env, sig_dates);
  }
  console.log("Storing into database");
  return "Note stored successfully.";
};

export const storeDocument = async (
  fileUrl: string,
  fileName: string,
  title: string,
  userId: number,
  env: Env
): Promise<string> => {
  console.log("Storing documents");

  // Get file extension
  const fileExt = fileName.split(".").pop()?.toLowerCase() || "";

  if (fileExt === "pdf") {
    return "PDFs are not supported at the moment. Check back again later.";
  }

  if (["jpeg", "jpg", "png", "gif", "svg", "bmp"].includes(fileExt)) {
    return "Please upload via photos instead.";
  }

  if (!["txt", "md", "html", "csv"].includes(fileExt)) {
    return "Unsupported file format. Supported formats: txt, md, html, csv";
  }

  const fileContent = await fetchFile(fileUrl);
  const splitDocs = splitText(fileContent);

  for (const doc of splitDocs) {
    sendEmbedStore(fileName, userId, doc, title, "document", env);
  }
  console.log("Storing into database");
  return "Document stored successfully.";
};

export const storeImage = async (
  longDescription: string,
  fileName: string,
  title: string,
  userId: number,
  env: Env,
  sig_dates = ""
): Promise<string> => {
  console.log("Storing image information");
  try {
    const splitDocs = splitText(longDescription);
    for (const doc of splitDocs) {
      sendEmbedStore(fileName, userId, doc, title, "photo", env, sig_dates);
    }
    console.log("Storing into database");
    return "Image stored successfully.";
  } catch (err) {
    console.log(err);
    return "Error storing image.";
  }
};
