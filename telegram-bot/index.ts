import { Bot, webhookCallback, GrammyError, HttpError, lazySession, LazySessionFlavor, Context } from "https://deno.land/x/grammy@v1.27.0/mod.ts";
import { createClient } from 'supabase';
import { createCompletion, createPhotoDescription, createImage, summarizeNotes } from "./openai.ts";
import { serve } from 'std/server'
import { storeDocument, matchDocuments, storeNote, storeImage } from "./vectors.ts";
import { createTextEmbeddings } from "./embeddings.ts";
import { supabaseAdapter } from "https://deno.land/x/grammy_storages@v2.4.0/supabase/src/mod.ts";
import { searchInternet, extractDatesISO, createDateInTimezone } from "./utils.ts";
import { TG_BOT_API_KEY, TG_SUPABASE_ANON_KEY, TG_SUPABASE_URL, QSTASH_API_KEY } from "./constants.ts";
import { transcribeAudio } from "./whisper.ts";

type MessageLLM = {
  role: string;
  content: string;
}

interface SessionData {
  messageList: MessageLLM[];
  userId: number;
  telegramID: number;
  timezone: number;
}


// Create a single supabase client for interacting with your database
const supabase = createClient(TG_SUPABASE_URL, TG_SUPABASE_ANON_KEY);
const storage = supabaseAdapter({
  supabase,
  table: 'session', // the defined table name you want to use to store your session
});

type MyContext = Context & LazySessionFlavor<SessionData>;


const addNewUser = async (telegramID: number, userName: string, firstName: string, lastName: string) => {

  const { data, error: _error } = await supabase
    .from('user')
    .insert({ telegram_id: telegramID, username: userName, first_name: firstName, last_name: lastName, chat_id: telegramID }).select();

  if (data) {
    return data[0].id;
  }
  else {
    return 0;
  }
}

const addToChatHistory = async (question: string, answer: string, session: SessionData, query_type = "text", userID = 0) => {
  console.log("adding to chat history");
  if (session.messageList.length > 8) {
    await session.messageList.splice(0, 2);
  }
  try {
    //Check for answers which signify that the conversation does not need to be recorded
    if (answer == "Something went wrong. Please try again.") {
      return "OK";
    }
    await session.messageList.push({ role: "user", content: question });
    await session.messageList.push({ role: "assistant", content: answer });
    const url = `https://qstash.upstash.io/v2/publish/${TG_SUPABASE_URL}/functions/v1/embed-store`;
    await fetch(
      url,
      {
        body: JSON.stringify({
          question: question,
          answer: answer,
          chatType: query_type,
          userId: userID,
          requestType: "record_chat_history"

        }),
        headers: {
          "content-type": "application/json",
          "Authorization": "Bearer "+QSTASH_API_KEY,
          'Upstash-Forward-x-region': 'us-east-1'
        },
        method: "POST",
      },
    );
    //console.log(response);
    return "OK";
  }
  catch (err) {
    console.log(err);
  }

}
if (!TG_BOT_API_KEY) {
  throw new Error("Missing TG_BOT_API_KEY");

}
const bot = new Bot<MyContext>(TG_BOT_API_KEY);
function initial(): SessionData {
  return { messageList: [], userId: 0, timezone: 0, telegramID: 0 };
}
bot.use(lazySession({ initial, storage: storage }));

bot.command("start", async (ctx) => {

  if (ctx.from == null) {
    return ctx.reply("Error: User is null");
  }
  const user = ctx.from;
  const user_id = user.id;
  const user_name = user.username;
  const user_first_name = user.first_name;
  const user_last_name = user.last_name;
  await addNewUser(user_id, user_name ?? "", user_first_name ?? "", user_last_name ?? "");
  return await bot.api.sendMessage(user_id, `Welcome to Alfred, ${ctx.from.username}! You can do a few things with this bot:

  1. Talk to it, ask questions, have conversation!
  2. Upload a photo and ask it what it sees
  3. You can upload a document as a File. It will be stored and you can search for it later by typing /find (description). Currently text files such as .txt, .md, .csv are supported.
  
  You can also use natural language instead of the commands:

  It's always helpful to add more details to your notes, such as date and time. This makes it easier to search for them later.
  When uploading photos, you should add a detailed description in the captain to make it easily searchable, such as "This is a performance by Jane at Apollo Theatre on 20/11/2023 at 7pm".

  To store notes/text/events:
  "Note that I have a meeting with John at 3pm tomorrow"
  "Record that I have lunch with Tom on Friday at 12pm".
  "Remember that I'm meeting Jeffrey at the bar on 12/11/2023 at 7pm".

  
  To create images:
  "Create a photo of a pink dog walking in a forest"

  Asking for information:
  "What do I have on my calendar tomorrow?"
  "What is my passport details?"
  "What's the latest news on Bitcoin?"

  Start by setting your timezone with:
  /timezone (timezone offset) - eg; 5 or -8
  `, { parse_mode: 'HTML' });
});


bot.command("help", async (ctx) => {
  console.log("bot command help");
  if (ctx.from == null) {
    return ctx.reply("Error: User is null");
  }
  const user = ctx.from.id;
  //const walletAddress = await getWalletAddress(user);

  return await bot.api.sendMessage(user, `Welcome to Alfred, ${ctx.from.username}! You can do a few things with this bot:

  1. Talk to it, ask questions, have conversation!
  2. Upload a photo and ask it what it sees
  3. You can upload a document as a File. It will be stored and you can search for it later by typing /find (description). Currently text files such as .txt, .md, .csv are supported.
  
  You can also use natural language instead of the commands:

  It's always helpful to add more details to your notes, such as date and time. This makes it easier to search for them later.
  When uploading photos, you should add a detailed description in the captain to make it easily searchable, such as "This is a performance by Jane at Apollo Theatre on 20/11/2023 at 7pm".

  To store notes/text/events:
  "Note that I have a meeting with John at 3pm tomorrow"
  "Record that I have lunch with Tom on Friday at 12pm".
  "Remember that I'm meeting Jeffrey at the bar on 12/11/2023 at 7pm".

  
  To create images:
  "Create a photo of a pink dog walking in a forest"

  Asking for information:
  "What do I have on my calendar tomorrow?"
  "What is my passport details?"
  "What's the latest news on Bitcoin?"

  Start by setting your timezone with:
  /timezone (timezone offset) - eg; 5 or -8
  `, { parse_mode: 'HTML' });


});

bot.command('web', async (ctx) => {
  const msg = ctx.message;
  const query = msg!.text.trim();
  if (query == "/web" || query == "" || query == null) {

    return await ctx.reply("Please write what you wish to search for on the internet.", {
      // Make Telegram clients automatically show a reply interface to the user.
      reply_markup: { force_reply: true },
    });
  }
  try {
    await ctx.reply("Received your search. I am analysing it now. Please wait a moment.");
    await ctx.replyWithChatAction("typing");
    /*
    const userId = await getUser(telegramID, ctx);
    const response = await storeNote(ctx.msg.text.replace(/^\/note\s/, '') , userId);
    await addToChatHistory(msg.text, response, ctx, "note"); 
    */
    const response = await searchInternet(query);
    return await ctx.reply(response.answer);
    /*
    const photoResponse = response.choices[0].message.content;
    await ctx.session.messageList.push({ role: "assistant", content: photoResponse });
    return await ctx.reply(photoResponse);*/
  }
  catch (err) {
    console.log(err);
    return await ctx.reply("Something went wrong. Please try again.");
  }

})

bot.command('timezone', async (ctx) => {
  const msg = ctx.message;
  const telegramID = ctx.from!.id;
  const query = msg!.text.trim();
  if (query == "/timezone" || query == "" || query == null) {

    return await ctx.reply("Please enter a timezone. (eg; 5 or -8)", {
      // Make Telegram clients automatically show a reply interface to the user.
      reply_markup: { force_reply: true },
    });
  }
  try {
    const timezone = query.split(" ")[1].trim();
    await ctx.replyWithChatAction("typing");

    const timezoneOffset = parseInt(timezone, 10)
    
    const { data: _data, error: _error } = await supabase
      .from('user')
      .update({ timezone_offset: timezoneOffset.toString() })
      .eq('telegram_id', telegramID)
      .select();

    if(_data){
      const session = await ctx.session;
      session.timezone = timezoneOffset;
    }
    return ctx.reply("Your timezone has been changed to " + timezoneOffset.toString());
   }
  catch (err) {
    console.log(err);
    return await ctx.reply("Something went wrong. Please try again.");
  }

})


bot.command('note', async (ctx) => {
  const msg = ctx.message;
  const telegramID = ctx.from!.id;
  const query = msg!.text.trim();
  if (query == "/note" || query == "" || query == null) {

    return await ctx.reply("Please write a note that you wish to keep.", {
      // Make Telegram clients automatically show a reply interface to the user.
      reply_markup: { force_reply: true },
    });
  }
  try {
    await ctx.reply("Received your note. I am analysing it now. Please wait a moment.");
    await ctx.replyWithChatAction("upload_document");
    //const userId = await getUser(telegramID, session);
    const response = await storeNote(ctx.msg.text.replace(/^\/note\s/, ''), telegramID);
    
    const session = await ctx.session;
    await addToChatHistory(msg!.text, response, session, "note", telegramID);
    return await ctx.reply(response);
    /*
    const photoResponse = response.choices[0].message.content;
    await ctx.session.messageList.push({ role: "assistant", content: photoResponse });
    return await ctx.reply(photoResponse);*/
  }
  catch (err) {
    console.log(err);
    return await ctx.reply("Something went wrong. Please try again.");
  }

})

bot.command('find', async (ctx) => {
  if (ctx.from == null) {
    return ctx.reply("Error: User is null");
  }
  const msg = ctx.message;
  const telegramID = ctx.from.id;
  const query = msg.text.replace("/find", "").trim();

  if (query == "" || query == null) {

    return await ctx.reply("Please type a description of what you want to search in your documents and notes.", {
      // Make Telegram clients automatically show a reply interface to the user.
      reply_markup: { force_reply: true },
    });
  }
  await ctx.replyWithChatAction("typing");
  //const userId = await getUser(telegramID, session);
  const queryEmbedding = await createTextEmbeddings(query);
  const matchedDocuments = await matchDocuments(queryEmbedding, telegramID, 0.76, 10);
  //return await ctx.reply("OK");
  await ctx.replyWithChatAction("typing");
  
  const session = await ctx.session;
  const summarizedAnswer = await summarizeNotes(query, matchedDocuments, ctx.from.username ?? "", session.timezone);
  const answer = summarizedAnswer.choices[0].message.content;
  await addToChatHistory(query, answer, session, "docs_search", telegramID);
  return await ctx.reply(answer, { parse_mode: 'HTML' });

})

bot.command('imagine', async (ctx) => {
  const user = ctx.from;
  const msg = ctx.message;
  const query = msg!.text;
  const param = query.split(" ")[1];

  if (param == "" || param == null) {

    return await ctx.reply("Please add a description of the image that you want to create.", {
      // Make Telegram clients automatically show a reply interface to the user.
      reply_markup: { force_reply: true },
    });
  }

  await ctx.reply("Please wait a few seconds as the image gets generated.");
  try {
    const response = await createImage(query, user!.username ?? "");
    await ctx.replyWithChatAction('upload_photo');
    const photoUrl = response;
    if (response == "error") {
      return await ctx.reply("Something went wrong. Please try again.");
    }
    const session = await ctx.session;
    await addToChatHistory(query, photoUrl, session, "image_generation", user!.id);
    return await ctx.replyWithPhoto(photoUrl);
    //return ctx.reply(response.choices[0].message.content);
  }
  catch (err) {
    console.log(err);
    return await ctx.reply("Something went wrong. Please try again.");
  }
});

bot.on("message:photo", async (ctx) => {
  const msg = ctx.message;
  const userId = msg.from.id;
  await ctx.reply("Received your image. I am analysing it now. Please wait a moment.");
  await ctx.replyWithChatAction("typing");


  const photo = ctx.msg.photo[2];
  const caption = ctx.msg.caption ?? "What is in this photo?";

  const fileId = photo.file_id;
  //await ctx.reply("The file identifier of your voice message is: " + fileId);

  const file = await ctx.api.getFile(fileId); // valid for at least 1 hour
  //console.log(file);
  const path = file.file_path; // file path on Bot API server
  const imageUrl = "https://api.telegram.org/file/bot" + TG_BOT_API_KEY + "/" + path;
  try {
    const session = await ctx.session;
    const response = await createPhotoDescription(imageUrl, msg.from.username ?? "", caption, session.timezone);
    const photoResponse = JSON.parse(response.choices[0].message.content);


    const currentDateTime = createDateInTimezone(session.timezone);
    const datesFound = extractDatesISO(photoResponse.short_description + " " + photoResponse.description);
    addToChatHistory(`${caption} fileID: ${fileId}`, `${photoResponse.description}`, session, "image_recognition", userId);
    await storeImage(`${ctx.msg.caption+"." ?? ""} ${photoResponse.short_description}  ${photoResponse.description}`, fileId, (ctx.msg.caption+"." ?? "")+photoResponse.short_description, userId, datesFound != "" ? datesFound : currentDateTime.toISOString().split('T')[0]);
    return ctx.reply(photoResponse.description);
  }
  catch (err) {
    console.log(err);
    return await ctx.reply("Something went wrong. Please try again.");
  }

});

// Audio transcription and response
bot.on("message:voice", async (ctx) => {
  const msg = ctx.message;
  const userId = msg.from.id;
  //await ctx.reply("Received your audio. Analysing and planning response...");
  
  const voice = ctx.msg.voice;
  const fileId = voice.file_id;
  
  const file = await ctx.getFile(); // valid for at least 1 hour
  const path = file.file_path; // file path on Bot API server
  
  const voiceUrl = "https://api.telegram.org/file/bot" + TG_BOT_API_KEY + "/" + path;
  //await ctx.reply("The file url of your voice message is: " + voiceUrl);
  await ctx.replyWithChatAction("typing");

  try {
    const session = await ctx.session;
    const response = await transcribeAudio(voiceUrl);
    const realUserId = ctx.from.id;
    ctx.replyWithChatAction("typing");
    const textResponse = await createCompletion(response, msg.from.username ?? "", session.messageList, realUserId, session.timezone);
    console.log(`createCompletion response ${JSON.stringify(response)}`);
    return await ctx.reply(textResponse.content || textResponse, { parse_mode: 'HTML' });

    //console.log(response);

    //return await ctx.reply(response);

    /*
    const currentDateTime = createDateInTimezone(session.timezone);
    const datesFound = extractDatesISO(photoResponse.short_description + " " + photoResponse.description);
    addToChatHistory(`${caption} fileID: ${fileId}`, `${photoResponse.description}`, session, "image_recognition", userId);
    await storeImage(`${ctx.msg.caption+"." ?? ""} ${photoResponse.short_description}  ${photoResponse.description}`, fileId, (ctx.msg.caption+"." ?? "")+photoResponse.short_description, userId, datesFound != "" ? datesFound : currentDateTime.toISOString().split('T')[0]);
    return ctx.reply(photoResponse.description);
    */
  }
  catch (err) {
    console.log(err);
    return await ctx.reply("Something went wrong. Please try again.");
  }

});

bot.on("message:document", async (ctx) => {
  const user = ctx.from;
  const userId = user.id;
  const fileId = ctx.msg.document.file_id;
  const fileName = ctx.msg.document.file_name || "";
  //const fileSize = ctx.msg.document.file_size;

  //console.log(ctx.msg);
  await ctx.reply("Received your document. I am analysing it now. Please wait a moment.");
  await ctx.replyWithChatAction("typing");

  const file = await ctx.api.getFile(fileId); // valid for at least 1 hour
  //console.log(file);
  const path = file.file_path; // file path on Bot API server
  const fileUrl = "https://api.telegram.org/file/bot" + TG_BOT_API_KEY + "/" + path;
  //console.log(fileUrl);
  try {
    await ctx.replyWithChatAction("upload_document");
    const session = await ctx.session;
    const response = await storeDocument(fileUrl, fileName, ctx.msg.text || fileName, userId);
    await addToChatHistory(ctx.msg.text || fileName, `FileID: ${fileId}`, session, "store_document", userId);
    return await ctx.reply(response);
    /*
    const photoResponse = response.choices[0].message.content;
    await ctx.session.messageList.push({ role: "assistant", content: photoResponse });
    return await ctx.reply(photoResponse);*/
  }
  catch (err) {
    console.log(err);
    return await ctx.reply("Something went wrong. Please try again.");
  }


});

bot.on('message:text', async (ctx) => {
  console.log(ctx);
  const startQuery = performance.now();

  const msg = ctx.message;
  const session = await ctx.session;
  //Check if this is a reply to a message
  const realUserId = ctx.from.id;
  if (msg.reply_to_message != null) {

    // Create an image
    if (msg.reply_to_message.text == "Please add a description of the image that you want to create.") {
      session.messageList.push({ role: "user", content: "create an image of " + msg.text });
      await ctx.reply("Please wait a few seconds as the image gets generated.");
      try {
        const response = await createImage(msg.text, msg.from.username ?? "");
        await ctx.replyWithChatAction('upload_photo');
        const photoUrl = response;
        if (response == "error") {
          return ctx.reply("Something went wrong. Please try again.");
        }
        await addToChatHistory(msg.text, photoUrl, session, "image_generation", realUserId);
        return ctx.replyWithPhoto(photoUrl);

      }
      catch (err) {
        console.log(err);
        return ctx.reply("Something went wrong. Please try again.");
      }

    }
    // Write a note to store in database
    else if (msg.reply_to_message.text == "Please write a note that you wish to keep.") {
      await ctx.replyWithChatAction("typing");
      await ctx.reply("Received your note. I am analysing it now. Please wait a moment.");
      try {
        await ctx.replyWithChatAction("upload_document");
        const response = await storeNote(msg.text, realUserId);
        await addToChatHistory(msg.text, "Received your note. I am analysing it now. Please wait a moment.", session, "note", realUserId);
        return ctx.reply(response);

      }
      catch (err) {
        console.log(err);
        return await ctx.reply("Something went wrong. Please try again.");
      }

    }
    // Search for a document or note in the database
    else if (msg.reply_to_message.text == "Please type a description of what you want to search in your documents and notes.") {
      await ctx.replyWithChatAction("typing");
      const queryEmbedding = await createTextEmbeddings(msg.text);
      const matchedDocuments = await matchDocuments(queryEmbedding, realUserId, 0.76, 10);
      const summarizedAnswer = await summarizeNotes(msg.text.trim(), matchedDocuments, msg.from.username ?? "", session.timezone);
      const searchReply = summarizedAnswer.choices[0].message.content;
      await addToChatHistory(msg.text, searchReply, session, "text");
      return ctx.reply(JSON.parse(searchReply), { parse_mode: 'HTML' });

    }
    else if (msg.reply_to_message.text == "Please enter a timezone. (eg; 5 or -8)") {
      const timezone = msg.text;
      await ctx.replyWithChatAction("typing");
      const timezoneOffset = parseInt(timezone, 10)
      session.timezone = timezoneOffset;
      await supabase
        .from('user')
        .update({ timezone_offset: timezoneOffset.toString() })
        .eq('telegram_id', msg.from.id)
        .select();
      return ctx.reply("Your timezone has been changed to " + timezoneOffset.toString());

    }

  }

  await ctx.replyWithChatAction("typing");
  if (msg.text == null) {
    return await ctx.reply("Please send a text message.");
  }

  const response = await createCompletion(msg.text, msg.from.username ?? "", session.messageList, realUserId, session.timezone);
  console.log(`createComplition response ${JSON.stringify(response)}`);
  ctx.replyWithChatAction("typing");

  //If request was for an image generation
  if (response.content.slice(0, 5) == "PHOTO") {
    addToChatHistory(`create an image of ${response.description}`, response.content, session, "image_generation", realUserId);
    return ctx.replyWithPhoto(response.content.split("|")[1]);

  }
  else if (response == "error") {
    return ctx.reply("Something went wrong. Please try again.");
  }
  addToChatHistory(msg.text, response.content || response, session, "text", realUserId);
  const endQuery = performance.now();

  if (response.fileID) {
    console.log(`Execution time for message:text reply with photo request: ${endQuery - startQuery} ms`);
    return await ctx.replyWithPhoto(response.fileID, { caption: response.content, parse_mode: 'HTML' })
  }
  console.log(`Execution time for message:text reply with text request: ${endQuery - startQuery} ms`);
  return await ctx.reply(response.content || response, { parse_mode: 'HTML', disable_web_page_preview: false });
});


bot.catch((err) => {
  const ctx = err.ctx;
  console.error(`Error while handling update ${ctx.update.update_id}:`);
  const e = err.error;
  if (e instanceof GrammyError) {
    console.error("Error in request:", e.description);
  } else if (e instanceof HttpError) {
    console.error("Could not contact Telegram:", e);
  } else {
    console.error("Unknown error:", e);
  }
});
const handleUpdate = webhookCallback(bot, "std/http");
serve(async (req) => {
  try {
    console.log(req.headers);

    const url = new URL(req.url);
    if (url.searchParams.get("secret") !== bot.token) {
      return new Response("not allowed", { status: 405 });
    }
    return await handleUpdate(req);
  } catch (err) {
    console.error(err);
  }
  return new Response();
});

