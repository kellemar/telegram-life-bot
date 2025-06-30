import { pipeline, env } from 'transformers';
import { OPENAI_API_KEY } from "./constants.ts";
import OpenAI from 'https://deno.land/x/openai@v4.28.0/mod.ts';


const oai = new OpenAI({
    apiKey: OPENAI_API_KEY ?? undefined,
  })

export const transcribeAudio = async (fileUrl: string) => {
    //const transcriber = await pipeline('automatic-speech-recognition', 'distil-whisper/distil-small.en');
    /*
    const response = await fetch(
        `https://api.openai.com/v1/audio/transcriptions`,
        {
          body: JSON.stringify({
            "file": fileUrl,
            "model": "whisper-1",
            //user: email
    
    
          }),
          headers: {
            "Authorization": `Bearer ${OPENAI_API_KEY}`
          },
          method: "POST",
        },
      );
      const responseJson = await response.json();
      */
        const file = await fetch(
            fileUrl,
            {
                headers: {
                    "content-type": "audio/ogg",
                },
                method: "GET",
            },
        );
        
      
      const transcription = await oai.audio.transcriptions.create({
        file: file,
        model: "whisper-1",
      });
      return transcription.text;
      

    
}