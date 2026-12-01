import { answerTennisQuestion } from '../rag-tennis/query/answerTennisQuestion.js';

export async function runTennisAgent(prompt: string): Promise<string> {
  return answerTennisQuestion(prompt);
}
