import 'dotenv/config';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';

export { loadTennisContext } from './ingest/loadTennisContext.js';
export { prepareContext } from './query/answerTennisQuestion.js';

// Model to search from pdf
export const tennisModel = new ChatGoogleGenerativeAI({
  model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
});

