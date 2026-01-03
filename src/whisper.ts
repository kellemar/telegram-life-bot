import OpenAI from "openai";
import { Env } from "./env";

export const transcribeAudio = async (
  fileUrl: string,
  env: Env
): Promise<string> => {
  const oai = new OpenAI({
    apiKey: env.OPENAI_API_KEY,
  });

  // Fetch the audio file from Telegram
  const file = await fetch(fileUrl, {
    headers: {
      "content-type": "audio/ogg",
    },
    method: "GET",
  });

  const transcription = await oai.audio.transcriptions.create({
    file: file,
    model: "whisper-1",
  });

  return transcription.text;
};
