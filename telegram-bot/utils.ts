import { TavilyResult } from "./types.ts";
import { RAPID_API_KEY } from "./constants.ts";

const TAVILY_API_KEY = Deno.env.get('TAVILY_API_KEY')!;
export const searchInternet = async (query: string) => {

  console.log("search internet");
  const startQuery = performance.now();
 
  const response = await fetch(
    `https://api.tavily.com/search`,
    {
      body: JSON.stringify({
        "api_key": TAVILY_API_KEY,
        "query": query,
        "search_depth": "basic",
        "include_answer": true,
        "include_images": false,
        "include_raw_content": false,
        "max_results": 4,
        "include_domains": [],
        "exclude_domains": [],
      
      }),
      headers: {
        "content-type": "application/json",
      },
      method: "POST",
    },
  );

  const responseJson = await response.json();
  //console.log(JSON.stringify(responseJson));
  const resultsList = responseJson.results.map((result: TavilyResult) => ({
    content: `<article><title>${result.title.trim()}</title><article_url>${result.url.trim()}</article_url><content>${result.content.trim()}</content></article>`
  }));

  const endQuery = performance.now();
  console.log(`Execution time for tavily request: ${endQuery - startQuery} ms`);
  //console.log(JSON.stringify(resultsList));
  return resultsList;

};


export const searchStockPrices = async (query: string) => {

  console.log("search stockprices");
  const startQuery = performance.now();
 
  const url = `https://alpha-vantage.p.rapidapi.com/query?interval=5min&function=TIME_SERIES_DAILY&symbol=${query}&datatype=json&output_size=compact`;
const options = {
  method: 'GET',
  headers: {
    'X-RapidAPI-Key': RAPID_API_KEY,
    'X-RapidAPI-Host': 'alpha-vantage.p.rapidapi.com'
  }
};
try {
	const response = await fetch(url, options);
	const responseJson = await response.json();
	//console.log(JSON.stringify(responseJson));
  const timeSeries = responseJson["Time Series (Daily)"];

    // Get the first key in the time series
    const firstDate = Object.keys(timeSeries)[0];

    // Get the 'close' value for the first date
    const closeValue = `${query} Price for today is: ${timeSeries[firstDate]["4. close"]}`;
  const endQuery = performance.now();
  console.log(`Execution time for stockprices request: ${endQuery - startQuery} ms`);
  return closeValue;

} catch (error) {
	console.error(error);
  return "";
}
}

const getCoinID = async (title: string): Promise<string|null> => {
  let data;
  const redisKey = `coingecko:coinid:${title}`;
  try {
    //const cachedData = await redis.get(redisKey);
    //if (cachedData) {
      //console.log("cache found "+redisKey+" with data "+cachedData);  
      //data = cachedData;
    //}
    //else{
    const response = await fetch(
      `https://api.coingecko.com/api/v3/search?query=${title.toLowerCase()}`,
      {
        method: "GET",
      },
    );
    const responseData = await response.json();
    data = responseData['coins'][0]['api_symbol'];
    //await redis.set(redisKey, data, {ex: 60*60*24*7});
  //}
}
  catch (err) {
    console.log(err);
    data = null;
  }
  return data;
}

const getCoinPrice = async (input: string): Promise<string|null> => {
  const query = input.trim();
  let data;
  const redisKey = `coingecko:price:${query}`;
  try{
   
      const response = await fetch(
        `https://api.coingecko.com/api/v3/simple/price?ids=${query}&vs_currencies=usd&include_market_cap=true&include_24hr_vol=true`,
        {
          method: "GET",
        },
      );
      
      const responseData = await response.json();
      data = JSON.stringify(responseData);
     
  
  }
  catch (err) {
    console.log(err);
    data = null;
  }
  return data;
}

export const getMarketData = async (input: any): Promise<string> => {
  const startMatch = performance.now();
  const game = input.game.toLowerCase();
  const tokenNames = input.token_name.toLowerCase().split(',');
  const priceList = [];
  for (const tokenName of tokenNames) {
    let coinID;
    
    coinID = await getCoinID(tokenName);
    if(coinID){
      //console.log(coinID);
      try{
        const coinPrice = await getCoinPrice(coinID);
        if (coinPrice !== null && game) {
          const newCoinPrice = { "Token": game, "Token also used": coinPrice};
          priceList.push(newCoinPrice);
        }
        else{
          priceList.push(coinPrice);
        }
       
      }
      catch (err){
        console.log(err);
      }
    }
    

  }
  const endMatch = performance.now();
  console.log(`Execution time for Coingecko: ${endMatch - startMatch} ms`);
  //console.log(JSON.stringify(priceList));
  return "Price Data: "+JSON.stringify(priceList);
}


export function createDateInTimezone(userTimezoneOffset: number) {
  const date = new Date();
  const localOffset = date.getTimezoneOffset();
  const totalOffset = (userTimezoneOffset * 60) - localOffset;
  date.setMinutes(date.getMinutes() + totalOffset);
  return date;
}
export function extractDates(inputString: string): string {
  const regex = /\d{2}\/\d{2}\/\d{4}/g; // Notice the 'g' flag for global search
  const matches = inputString.match(regex);
  if(matches !== null && matches.length > 0) {
    return matches.join(',');
  }
  return "";
}

export function extractDatesISO(inputString: string): string {
  console.log(`String to match ${inputString}`);
  /*
  const regex = /^\d{4}-\d{2}-\d{2}$/; // Notice the 'g' flag for global search
  const matches = inputString.match(regex);
  console.log(`matches ${matches}`);
  if(matches !== null && matches.length > 0) {
    return matches.join(',');
  }
  return "";
  */
  const regex = /\d{4}-\d{2}-\d{2}/;
  const matches = inputString.match(regex);
  return matches ? matches[0] : "";
}

export function isValidDate(dateString: string): boolean {
  const [day, month, year] = dateString.split('/').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}
