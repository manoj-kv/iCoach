import 'dotenv/config';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { TavilySearch } from "@langchain/tavily";

export { loadTennisContext } from './ingest/loadTennisContext.js';
export { prepareContext } from './query/answerTennisQuestion.js';

// Model to search from pdf
export const tennisModel = new ChatGoogleGenerativeAI({
  model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
});

export const searchTool = new TavilySearch({ maxResults: 5 });

export const webModel = new ChatGoogleGenerativeAI({
  model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
}).bindTools([searchTool]);