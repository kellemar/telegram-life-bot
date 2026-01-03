import {
  storeNote,
  matchDocuments,
  getProfile,
  matchDocumentsDate,
  matchDocumentsDateRange,
} from "./vectors";
import { createTextEmbeddings } from "./embeddings";
import { searchInternet, createDateInTimezone, searchStockPrices } from "./utils";
import { Message, ContextDocument } from "./types";
import { Env } from "./env";

export const createImage = async (
  description: string,
  email: string,
  env: Env
): Promise<string> => {
  const response = await fetch(
    `https://gateway.ai.cloudflare.com/v1/c5c4f140e97ec01874902e99f1cc930b/avobot/openai/images/generations`,
    {
      body: JSON.stringify({
        model: "dall-e-3",
        prompt: description,
        n: 1,
        size: "1024x1024",
        user: email,
      }),
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      method: "POST",
    }
  );
  const responseJson = (await response.json()) as {
    data: Array<{ url: string }>;
  };
  try {
    const responseURL = "PHOTO|" + responseJson.data[0].url;
    console.log(responseURL);
    return responseURL;
  } catch (err) {
    console.log(err);
    return "error";
  }
};

const generateMessages = (
  messageHistory: Message[],
  input: string,
  currentDateTime: string
) => {
  return [
    {
      role: "system",
      content: `Remember that today's date and time is ${currentDateTime}. You're Alfred, a personal assistant AI, who is a personal friend to me and always eager and helpful to me with my questions.
      Take a deep breath and think step by step with when answering my questions, with the following criteria to help you out. You can ask me to rephrase the question if you don't understand it.

      Here's a few criteria to help you decide which function to use:
      1. A question that leans towards asking for personal data such as home address, passport, etc, should lean towards using the query_notes function instead.
      2. A question that leans towards asking for a summary of the user's profile, emotional state, mood, and life guidance, should lean towards using the query_self function instead.
      `,
    },
    ...messageHistory,
    { role: "user", content: `Today is ${currentDateTime}.` },
    {
      role: "user",
      content: `${input}`,
    },
  ];
};

const generateFunctionTools = (currentDateTime: string) => {
  return [
    {
      type: "function",
      function: {
        name: "store_note",
        description: `Store this text as a note if the user asks remember, record, save, store or similar words. Today's date and time is ${currentDateTime}.`,
        parameters: {
          type: "object",
          properties: {
            noteSaved: {
              type: "string",
              description: `The message that the user wants to save. The message can be a note, event, meeting, task or similar. Time references and adverbs of events should be converted to dates and will be formatted as Day of week, YYYY-MM-DD based on current datetime of ${currentDateTime}.
              `,
            },
            noteType: {
              type: "string",
              description:
                "The type of note. Choose from: note | personal | news | event | photo",
            },
            signficantDates: {
              type: "string",
              description: `Signficant dates from the text. Copy it and convert to YYYY-MM-DD. Use commas to separate multiple dates.`,
            },
          },
          required: ["noteSaved"],
        },
      },
    },

    {
      type: "function",
      function: {
        name: "create_image",
        description:
          "Create an image with DALL-E 3 based on the user's request and description. The user can ask for an image with the words create, generate, make, draw or similar words.",
        parameters: {
          type: "object",
          properties: {
            imageDescription: {
              type: "string",
              description: "Description of the image to generate.",
            },
          },
          required: ["imageDescription"],
        },
      },
    },

    {
      type: "function",
      function: {
        name: "query_notes",
        description: `Query notes based on the user's request. The user can ask for notes with the words query, search, find, look or similar words.Time references and adverbs of events should be converted to dates and will be formatted as Day of week, YYYY-MM-DDTHH:MM based on current datetime. Today's date and time is ${currentDateTime}.`,
        parameters: {
          type: "object",
          properties: {
            queryDescription: {
              type: "string",
              description: `Search and retrieve specific information from a predefined set of user notes. This function should be used for queries that explicitly require accessing and searching through user's saved notes, documents, or records.`,
            },
            noteType: {
              type: "string",
              description: `The type of note based on the query. Choose from: meeting | event | note | task | personal | photo | other`,
            },
            signficantDates: {
              type: "string",
              description: `Signficant dates from the text. Copy it and convert to YYYY-MM-DD based on current datetime of  ${currentDateTime}. Use commas to separate multiple dates.`,
            },
          },
          required: ["queryDescription"],
        },
      },
    },

    {
      type: "function",
      function: {
        name: "query_internet",
        description: `Use this function for queries that necessitate real-time, updated information from the internet, particularly for current events, news about public figures, entities, policies, or any other rapidly changing information. This function should be the default choice for questions where the most recent data or news is essential. Today's date and time is ${currentDateTime}.`,
        parameters: {
          type: "object",
          properties: {
            queryDescription: {
              type: "string",
              description: `Formulate a search query that reflects the user's need for the most current information available on the internet. The query should be structured to fetch the latest data, news, or updates relevant to the user's question.`,
            },
          },
          required: ["queryDescription"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "query_stock_price",
        description: `To query prices of a certain stock.`,
        parameters: {
          type: "object",
          properties: {
            stockSymbol: {
              type: "string",
              description: `Stock Symbol of stock queried by user.`,
            },
          },
          required: ["stockSymbol"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "query_self",
        description: `Analyze and respond to queries related to the user's personal profile, emotional state, mood, and life guidance. This function is intended for introspective or subjective queries that require an understanding of the user's personal context or emotional state, rather than factual data retrieval.`,
        parameters: {
          type: "object",
          properties: {
            queryDescription: {
              type: "string",
              description: `The user's original question.`,
            },
          },
          required: ["queryDescription"],
        },
      },
    },
  ];
};

interface CompletionResponse {
  content: string;
  description?: string;
  fileID?: string;
}

export const createCompletion = async (
  input: string,
  email: string,
  messageHistory: Message[],
  userId: number,
  env: Env,
  timezone_offset = 0
): Promise<CompletionResponse> => {
  const nowDateTime = createDateInTimezone(timezone_offset);
  const currentDateTime = nowDateTime.toLocaleString("en-GB", {
    weekday: "long",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  });
  console.log("Current time" + currentDateTime);
  const startQuery = performance.now();
  try {
    const response = await fetch(
      "https://gateway.ai.cloudflare.com/v1/c5c4f140e97ec01874902e99f1cc930b/avobot/openai/chat/completions",
      {
        body: JSON.stringify({
          messages: generateMessages(messageHistory, input, currentDateTime),
          temperature: 0.7,
          max_tokens: 2048,
          model: "gpt-4o-mini",
          user: email,
          tools: generateFunctionTools(currentDateTime),
          tool_choice: "auto",
        }),
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        },
        method: "POST",
      }
    );
    const responseJson = (await response.json()) as {
      error?: { message: string };
      choices: Array<{
        message: {
          content: string;
          tool_calls?: Array<{
            function: { name: string; arguments: string };
          }>;
        };
      }>;
    };
    console.log(responseJson);
    if (responseJson.error) {
      throw new Error(responseJson.error.message);
    }
    const responseMessage = responseJson.choices[0].message;
    const endQuery = performance.now();
    console.log(
      `Execution time for createCompletion request: ${endQuery - startQuery} ms`
    );

    if (responseMessage.tool_calls) {
      const toolCalls = responseMessage.tool_calls;
      for (const toolCall of toolCalls) {
        const functionName = toolCall.function.name;
        const functionArgs = JSON.parse(toolCall.function.arguments);

        if (functionName == "store_note") {
          const sig_dates = functionArgs.signficantDates;
          if (!sig_dates) {
            functionArgs.noteSaved =
              functionArgs.noteSaved +
              ". Added on " +
              nowDateTime.toLocaleDateString("en-GB");
            functionArgs.signficantDates = nowDateTime.toLocaleDateString(
              "en-GB"
            );
          }
          const functionResponse = await storeNote(
            functionArgs.noteSaved,
            userId,
            env,
            functionArgs.noteType,
            functionArgs.signficantDates
          );
          return { content: functionResponse };
        }

        if (functionName == "create_image") {
          const functionResponse = await createImage(
            functionArgs.imageDescription,
            email,
            env
          );
          return {
            content: functionResponse,
            description: functionArgs.imageDescription,
          };
        }
        if (functionName == "query_notes") {
          const datesFound = functionArgs.signficantDates
            ? functionArgs.signficantDates
            : "";
          const datesFoundArray = datesFound.split(",");
          console.log(`datesFoundArray: ${datesFoundArray}`);
          console.log(`queryDescription: ${functionArgs.queryDescription}`);

          const queryEmbedding = await createTextEmbeddings(
            `${functionArgs.queryDescription} <dates> ${datesFound} </dates>`,
            env
          );
          let functionResponse;
          if (datesFoundArray.length === 1 && datesFound !== "") {
            functionResponse = await matchDocumentsDate(
              queryEmbedding,
              userId,
              0.76,
              10,
              {},
              datesFoundArray[0],
              env
            );
          } else if (datesFoundArray.length === 2) {
            functionResponse = await matchDocumentsDateRange(
              queryEmbedding,
              userId,
              0.76,
              10,
              {},
              datesFoundArray,
              env
            );
          } else {
            functionResponse = await matchDocuments(
              queryEmbedding,
              userId,
              0.76,
              10,
              {},
              env
            );
          }

          const summarizedAnswer = await summarizeNotes(
            `${functionArgs.queryDescription}`,
            functionResponse,
            email,
            env,
            timezone_offset
          );
          const searchReply = summarizedAnswer.choices[0].message.content;
          return JSON.parse(searchReply);
        }

        if (functionName == "query_internet") {
          const functionResponse = await searchInternet(
            functionArgs.queryDescription,
            env
          );
          console.log(functionResponse);
          const summarizedAnswer = await summarizeInternet(
            input,
            functionResponse,
            email,
            env,
            timezone_offset
          );
          return summarizedAnswer;
        }
        if (functionName == "query_stock_price") {
          const functionResponse = await searchStockPrices(
            functionArgs.stockSymbol,
            env
          );
          const summarizedAnswer = await summarizeChat(
            input,
            functionResponse,
            email,
            env,
            timezone_offset
          );
          return JSON.parse(summarizedAnswer.choices[0].message.content);
        }
        if (functionName == "query_self") {
          const functionResponse = await getProfile(userId, env);
          const summarizedAnswer = await summarizeSelf(
            input,
            functionResponse,
            email,
            env,
            timezone_offset
          );
          const searchReply = summarizedAnswer.choices[0].message.content;
          return JSON.parse(searchReply);
        }

        if (functionName == "output_json") {
          return JSON.parse(functionArgs);
        }
      }
    }
    return { content: responseMessage.content };
  } catch (err) {
    console.log(`openai.ts:createCompletion: ${err}`);
    return { content: "error" };
  }
};

interface ChatCompletionResponse {
  choices: Array<{
    message: {
      content: string;
    };
  }>;
}

export const summarizeChat = async (
  question: string,
  documents: string,
  email: string,
  env: Env,
  timezone_offset = 0
): Promise<ChatCompletionResponse> => {
  const currentDateTime = createDateInTimezone(timezone_offset)
    .toLocaleString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    })
    .toString();
  const response = await fetch(
    `https://gateway.ai.cloudflare.com/v1/c5c4f140e97ec01874902e99f1cc930b/avobot/openai/chat/completions`,
    {
      body: JSON.stringify({
        messages: [
          {
            role: "system",
            content: `
            type Answer = {
              content: string}
          You are an AI assistant by the name of Alfred. Act friendly and helpful, and eager to help users with their questions. You should not sound robotic in your answers.
            You will answer the question based with the following context. If no answer is found, you can ask the user to rephrase the question, or clarify the question.
                The current datetime is ${currentDateTime}. Permitted HTML tags that can be used in the answer: b, strong , i, em, u, ins, s, strike, del, a, code, pre.
                Only return your answer in the JSON object Answer. The content field is required and is the answer to the query, and the file_url field is optional. file_url is only used if the image in the context is relevant to the answer.

                Context:
                ${documents}`,
          },
          {
            role: "user",
            content: question,
          },
        ],
        temperature: 0.7,
        max_tokens: 2048,
        model: "gpt-4o",
        user: email,
        response_format: { type: "json_object" },
      }),
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      method: "POST",
    }
  );
  return response.json();
};

export const regenerateToDateTime = async (
  question: string,
  env: Env,
  timezone_offset = 0
) => {
  const currentDateTime = createDateInTimezone(timezone_offset)
    .toLocaleString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    })
    .toString();
  const response = await fetch(
    `https://gateway.ai.cloudflare.com/v1/c5c4f140e97ec01874902e99f1cc930b/avobot/openai/chat/completions`,
    {
      body: JSON.stringify({
        messages: [
          {
            role: "system",
            content: `
            type Answer = {
              content: string}
          You are an AI assistant by the name of Alfred and an expert software engineer. Act friendly and helpful, and eager to help users with their questions. You should not sound robotic in your answers.
          The current datetime is ${currentDateTime}.`,
          },
          {
            role: "user",
            content: `Given the current date is ${currentDateTime}, if this is an event, calendar, meeting or similar, please convert any relative time references in the following message to absolute dates in the format 'Day of Week, DD/MM/YYYY HH:MM' while retaining the details of the original message. Message: ${question}.
            Output only the new regenerated message with the dates and nothing else.`,
          },
        ],
        model: "gpt-4o",
        temperature: 0.7,
        max_tokens: 2048,
      }),
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      method: "POST",
    }
  );
  const responseJson = await response.json();
  return responseJson;
};

export const summarizeSelf = async (
  question: string,
  documents: string,
  email: string,
  env: Env,
  timezone_offset = 0
): Promise<ChatCompletionResponse> => {
  const currentDateTime = createDateInTimezone(timezone_offset)
    .toLocaleString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    })
    .toString();
  const response = await fetch(
    `https://gateway.ai.cloudflare.com/v1/c5c4f140e97ec01874902e99f1cc930b/avobot/openai/chat/completions`,
    {
      body: JSON.stringify({
        messages: [
          {
            role: "system",
            content: `
            type Answer = {
              content: string}
          You are an AI assistant by the name of Alfred and an expert therapist. Act friendly and helpful, and eager to help me with my questions. You should not sound robotic in your answers.
            You will answer the question based with the my profile. You can clarify the question from me if you need more information or if the question is unclear.
                The current datetime is ${currentDateTime}. Permitted HTML tags that can be used in the answer: b, strong , i, em, u, ins, s, strike, del, a, code, pre.
                Only return your answer in the JSON object Answer. The content field is required.

                My Profile:
                ${documents}`,
          },
          {
            role: "user",
            content: question,
          },
        ],
        temperature: 0.7,
        max_tokens: 1024,
        model: "gpt-4o",
        user: email,
        response_format: { type: "json_object" },
      }),
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      method: "POST",
    }
  );
  return response.json();
};

export const summarizeInternet = async (
  question: string,
  documents: ContextDocument[],
  email: string,
  env: Env,
  timezone_offset = 0
): Promise<CompletionResponse> => {
  const contextString = documents.map((item) => item.content).join("\n");
  const startQuery = performance.now();
  try {
    const response = await fetch(
      `https://gateway.ai.cloudflare.com/v1/c5c4f140e97ec01874902e99f1cc930b/avobot/openai/chat/completions`,
      {
        body: JSON.stringify({
          messages: [
            {
              role: "system",
              content: `You are an AI, Alfred, that can read news articles, and give a detailed summary of the articles related to the user's question. You will answer the question based on the following List of Articles.`,
            },
            {
              role: "user",
              content: `List of Articles:
            ${contextString}`,
            },
            {
              role: "user",
              content: `${question}`,
            },
          ],
          temperature: 0.7,
          max_tokens: 2048,
          model: "gpt-4o-mini",
          user: email,
          tools: [
            {
              type: "function",
              function: {
                name: "output_json",
                description: `Extract the content and sources of the answer.`,
                parameters: {
                  type: "object",
                  properties: {
                    content: {
                      type: "string",
                      description:
                        "Detailed answer to the question, based on the news articles.",
                    },
                    sources: {
                      type: "string",
                      description: `List of each source with a url. Each is separated by a new line.
                    Example of a list of sources:
                    1. https://www.fox8live.com/2023/11/25/graphic-passengers-meltdown-frontier-flight-forces-emergency-landing-shes-possessed/
                    2. https://dailycaller.com/2023/11/21/possessed-woman-plane-passengers-demon-jesus-christ/
                    3. https://www.tmz.com/2023/11/21/airplane-freakout-frontier-flight-woman-possessed-meltdown/
                    `,
                    },
                  },
                  required: ["content"],
                },
              },
            },
          ],
          tool_choice: { type: "function", function: { name: "output_json" } },
        }),
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        },
        method: "POST",
      }
    );
    const responseJson = (await response.json()) as {
      choices: Array<{
        message: {
          tool_calls?: Array<{
            function: { arguments: string };
          }>;
        };
      }>;
    };
    const responseMessage = responseJson.choices[0].message;
    const endQuery = performance.now();
    console.log(
      `Execution time for summarizeInternet request: ${endQuery - startQuery} ms`
    );
    if (responseMessage.tool_calls && responseMessage.tool_calls.length > 0) {
      const toolCall = responseMessage.tool_calls[0];
      const functionArgs = JSON.parse(toolCall.function.arguments);
      const content = functionArgs.content;
      const sources = functionArgs.sources;

      return {
        content: content + "\n\n<strong>Sources:</strong>\n" + sources,
      };
    } else {
      return { content: "error" };
    }
  } catch (err) {
    console.log(`openai.ts:createCompletion: ${err}`);
    return { content: "error" };
  }
};

export const summarizeNotes = async (
  question: string,
  documents: ContextDocument[],
  email: string,
  env: Env,
  timezone_offset = 0
): Promise<ChatCompletionResponse> => {
  const contextString = documents
    .map(
      (item) =>
        `<${item.content_type}> <content>${item.content}</content> <Date> ${item.metadata!.sig_dates} </Date> <fileID> ${item.metadata!.file_url ? item.metadata!.file_url : null} </fileID> </${item.content_type}>`
    )
    .join("\n");

  const currentDateTime = createDateInTimezone(timezone_offset)
    .toLocaleString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    })
    .toString();
  const response = await fetch(
    `https://gateway.ai.cloudflare.com/v1/c5c4f140e97ec01874902e99f1cc930b/avobot/openai/chat/completions`,
    {
      body: JSON.stringify({
        messages: [
          {
            role: "system",
            content: `You are an AI assistant by the name of Alfred. You are friendly and helpful.  You should not sound robotic in your answers amd you should speak to me like a normal human. I already know that you are a bot and AI, and you do not have to remind me. You will always address me in first-person, instead of "the user".
            `,
          },
          {
            role: "user",
            content: `
            type Answer = {
              content: string,
              fileID: string | null
          }
          You will answer the question based on the following context. If no answer is found, you can ask the user to rephrase the question, or clarify the question.
          Permitted HTML tags that can only be used in the answer: b, strong , i, em, u, ins, s, strike, del, a, code, pre.
          Only return your answer in the JSON object Answer. The content field is required and is the answer to the query, and the fileID field is optional. fileID is only used if the image is relevant to the answer.
            Take a deep breath and think step-by-step.
            The current datetime is ${currentDateTime}.

            Here's a few criteria to help you decide which part of the context to use:
            if the question is asking for a photo, look for the tags <photo> and </photo> in the context. If there is a photo, return the fileID of the photo within the <fileID> tag, and the content of the photo's description.`,
          },
          {
            role: "user",
            content: `<Context>${contextString}</Context>
            ${question}`,
          },
          {
            role: "assistant",
            content: "Here is the most relevant sentence in the context:",
          },
        ],
        temperature: 0.7,
        max_tokens: 2048,
        model: "gpt-4o",
        user: email,
        response_format: { type: "json_object" },
      }),
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      method: "POST",
    }
  );
  return response.json();
};

export const createPhotoDescription = async (
  image_url: string,
  email: string,
  caption: string,
  env: Env,
  timezone_offset = 0
): Promise<ChatCompletionResponse> => {
  const currentDateTime = createDateInTimezone(timezone_offset).toLocaleString(
    "en-US",
    {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    }
  );

  const response = await fetch(
    `https://gateway.ai.cloudflare.com/v1/c5c4f140e97ec01874902e99f1cc930b/avobot/openai/chat/completions`,
    {
      body: JSON.stringify({
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `Caption of image: ${caption}. Include the caption of the image, along with a short and long description of the image at the same time, and if there's a date or time from the caption, rewrite it as weekday, YYYY-MM-DD HH:MM. Current datetime is ${currentDateTime}.
                Respond ONLY with a JSON object that satisfies the following schema:
                    {
                      "type": "object",
                      "properties": {
                        "description": { "type": "string" },
                        "short_description": { "type": "string" },
                      },
                      "required": ["description", "short_description"],
                    }


                    Examples:
                    {
                      "description": "The image features a 3D render of a futuristic-looking, transparent green suitcase with thick white borders and silver metallic closures. It has a glowing light effect at its edges, giving it a neon-like appearance. The suitcase is placed against a dual-tone background that fades from purple to blue with a reflective surface beneath it, suggesting a sleek, polished look. Above the suitcase, there's a logo and the text 'AVOCADO DAO' indicating some form of branding or association with a group or project by that name.",
                      "short_description": "A 3D rendered image of a neon green, futuristic suitcase with the branding 'AVOCADO DAO' on a purple and blue gradient background that was created on Monday, 20/11/2023 at 10:00 AM."
                    }
                    Remove any extra characters before and after the JSON output.
                    `,
              },
              {
                type: "image_url",
                image_url: {
                  url: image_url,
                },
              },
            ],
          },
        ],
        temperature: 0.7,
        max_tokens: 1024,
        model: "gpt-4-vision-preview",
        user: email,
      }),
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      method: "POST",
    }
  );
  return response.json();
};
