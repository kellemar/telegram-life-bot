import { Document } from "langchain/document";
import { TokenTextSplitter } from "langchain/text_splitter";
import { createClient } from 'supabase';
import { fileExtension } from "https://deno.land/x/file_extension@v2.1.0/mod.ts";

const TG_SUPABASE_URL = Deno.env.get('TG_SUPABASE_URL')!;
const TG_SUPABASE_ANON_KEY = Deno.env.get('TG_SUPABASE_ANON_KEY')!;
const TG_BOT_API_KEY = Deno.env.get('TG_BOT_API_KEY')!;
const QSTASH_API_KEY = Deno.env.get('QSTASH_API_KEY')!;

const supabase = createClient(TG_SUPABASE_URL, TG_SUPABASE_ANON_KEY);

const fetchFile = async (url: string) => {
    const response = await fetch(
        url,
        {
            headers: {
                "content-type": "text/plain",
            },
            method: "GET",
        },
    );
    return (await response.text()).trim();

}



export const splitTextFile = async (fileUrl: string) => {
    const splitter = new TokenTextSplitter({
        encodingName: "gpt2",
        chunkSize: 512,
        chunkOverlap: 50,
    });
    const response = await fetchFile(fileUrl);
    const output: Document[] = await splitter.createDocuments([response]);
    //console.log(output);
    return JSON.stringify(output);

}



export const splitText = async (text: string) => {
    const splitter = new TokenTextSplitter({
        encodingName: "gpt2",
        chunkSize: 512,
        chunkOverlap: 50,
    });

    const output = await splitter.createDocuments([text]);
    //console.log(JSON.stringify(output));
    return JSON.stringify(output);

}

const sendEmbedStore = async (fileUrl: string, userId: number, content: string, title: string, content_type: string, apiKey: string, sig_dates = "") => {
    const url = `https://qstash.upstash.io/v2/publish/${TG_SUPABASE_URL}/functions/v1/embed-store`;
    const _response = await fetch(
        url,
        {
            body: JSON.stringify({
                fileUrl: fileUrl,
                userId: userId,
                content: content,
                title: title,
                content_type: content_type,
                apiKey: apiKey,
                sig_dates: sig_dates
            }),
            headers: {
                "content-type": "application/json",
                "Authorization": "Bearer "+QSTASH_API_KEY,
                'Upstash-Forward-x-region': 'us-east-1'
            },
            method: "POST",
        },
    );
    //console.log(response.headers);
    return "OK";

}
export const getProfile = async (userId: number) => {
    console.log("Searching documents");
   //console.log(searchVector);
    const { data, error } = await supabase.from('profile').select('generated_profile').eq('fk_user_id', userId).limit(1);
    if(data){
        return data[0].generated_profile;
    }
    if(error){
        return "error";
    }

}

export const matchDocuments = async (searchVector: number[], userId: number, matchThreshold = 0.8, matchCount = 4, filterWith = {} ) => {
    console.log("Searching documents");
   //console.log(searchVector);
    const { error: matchError, data: resultData } = await supabase.rpc('match_documents', {
        query_embedding: searchVector,
        match_threshold: matchThreshold,
        match_count: matchCount,
        user_id: userId,
        filter: filterWith
    });
    if (matchError) {
        console.log(`Error in vectors.ts: matchDocuments: ${JSON.stringify(matchError)}`);
        return "error";
    }
    else {
        console.log(`vector.ts: matchDocuments: ${JSON.stringify(resultData)}`);
        return resultData;
    }

}

export const matchDocumentsDate = async (searchVector: number[], userId: number, matchThreshold = 0.8, matchCount = 4, filterWith = {}, datesCheck: string ) => {
    console.log("Searching documents with date");
   //console.log(searchVector);
    const { error: matchError, data: resultData } = await supabase.rpc('match_documents_date', {
        query_embedding: searchVector,
        match_threshold: matchThreshold,
        match_count: matchCount,
        user_id: userId,
        filter: filterWith,
        dates_check: datesCheck
    });
    if (matchError) {
        console.log(`Error in vectors.ts: matchDocumentsDate: ${JSON.stringify(matchError)}`);
        return "error";
    }
    else {
        console.log(`vector.ts: matchDocumentsDate: ${JSON.stringify(resultData)}`);
        return resultData;
    }

}

export const matchDocumentsDateRange = async (searchVector: number[], userId: number, matchThreshold = 0.8, matchCount = 4, filterWith = {}, datesCheck: string ) => {
    console.log("Searching documents with date range");
   //console.log(searchVector);
    const { error: matchError, data: resultData } = await supabase.rpc('match_documents_date_range', {
        query_embedding: searchVector,
        match_threshold: matchThreshold,
        match_count: matchCount,
        user_id: userId,
        filter: filterWith,
        dates_check1: datesCheck[0],
        dates_check2: datesCheck[1]
    });
    if (matchError) {
        console.log(`Error in vectors.ts: matchDocumentsDate: ${JSON.stringify(matchError)}`);
        return "error";
    }
    else {
        console.log(`vector.ts: matchDocumentsDate: ${JSON.stringify(resultData)}`);
        return resultData;
    }

}

export const storeNote = async (note: string , userId: number, noteType = "note", sig_dates = "") => {
    console.log("Storing note");
    const splitDocs = JSON.parse(await splitText(note)); 
    for (const doc of splitDocs) {
        //console.log(doc.pageContent);
        sendEmbedStore("",userId, doc.pageContent, "", noteType,TG_BOT_API_KEY, sig_dates);
    }
    console.log("Storing into database");
    return "Note stored successfully.";
}

export const storeDocument = async (fileUrl: string, fileName: string, title: string, userId: number) => {
    console.log("Storing documents");
    const fileExt = fileExtension(fileName);
    let splitDocs;
    if (fileExt == "pdf") {
       
        return "PDFs are not supported at the moment. Check back again later.";
    }
    
    else if (fileExt == "txt" || fileExt == "md" || fileExt == "html" || fileExt == "csv"){
        splitDocs = JSON.parse(await splitTextFile(fileUrl)); 
    }
    if(fileExt == "jpeg" || fileExt == "jpg" || fileExt == "png" || fileExt == "gif" || fileExt == "svg" || fileExt == "bmp"){
        return "Please upload via photos instead.";
    }
   
    for (const doc of splitDocs) {
        //console.log(doc.pageContent);
        sendEmbedStore(fileName,userId, doc.pageContent, title, "document",TG_BOT_API_KEY);
    }
    console.log("Storing into database");
    return "Document stored successfully.";
}

export const storeImage = async (longDescription: string, fileName: string, title: string, userId: number, sig_dates = "") => {
    console.log("Storing image information");
    //const fileExt = fileExtension(fileName);
    try{
    const newText = JSON.parse(await splitText(longDescription)); 
    for (const doc of newText) {
        sendEmbedStore(fileName,userId, doc.pageContent, title, "photo",TG_BOT_API_KEY, sig_dates);
    }
    console.log("Storing into database");
    return "Image stored successfully.";
    }
    catch(err){
        console.log(err);
        return "Error storing image.";
    }

}