import { tennisModel, webModel, searchTool } from '../index.js';
import { loadTennisContext } from '../ingest/loadTennisContext.js';
import { MemoryVectorStore } from "@langchain/classic/vectorstores/memory";
import { LocalFileStore } from "@langchain/classic/storage/file_system";
import { ValidatedCachedEmbeddings } from './ValidatedCachedEmbeddings.js';
import { TennisEmbeddings } from './TennisEmbeddings.js';
import { LocalEmbeddings } from './LocalEmbeddings.js';
import { match } from 'assert';
import { createAgent } from "langchain";
import { ToolMessage } from "@langchain/core/messages";
import { createReactAgent } from "@langchain/langgraph/prebuilt";
import { getMcpTools } from "../../../src/mcp_client/mcp_client.js";


// Use local embeddings by default; set USE_LOCAL_EMBEDDINGS=false to use Gemini instead
const USE_LOCAL_EMBEDDINGS = process.env.USE_LOCAL_EMBEDDINGS?.toLowerCase() !== 'false';


export async function answerTennisQuestion( question: string): Promise<string> {
  
  const tools = await getMcpTools();
  
  const agent = createAgent({
    model: tennisModel,
    tools,
    systemPrompt:
      "You answer questions about tennis using ONLY the reference excerpts returned by the tennis_search_tennis_docs tool. Always call tennis_search_tennis_docs first before answering.",
  });

  const result = await agent.invoke({
    messages: [{ role: "user", content: question }],
  });

  const lastMessage = result.messages[result.messages.length - 1];
  console.log(`[Tennis query] Gemini response received via MCP.`);

  return typeof lastMessage.content === "string"
    ? lastMessage.content
    : JSON.stringify(lastMessage.content);
  
 /* else{
    console.log(`[Tennis query] Sending question to webModel with tool name).`);
    response = await answerFromWeb(question);
  }
  const answer = String(response);
  if (!answer.trim()) {
    throw new Error('Gemini returned no text answer');
  }*/
}

export async function answerFromWeb(question: string): Promise<string> {
  const messages: any[] = [{ role: "user", content: question }];
  let response = await webModel.invoke(messages);
  if (response.tool_calls?.length) {
    messages.push(response);
    for (const call of response.tool_calls) {
      const results = await searchTool.invoke(call.args as any);
      messages.push(new ToolMessage({
        content: typeof results === "string" ? results : JSON.stringify(results),
        tool_call_id: call.id!,
      }));
    }
    console.log(`[answerFromWeb] Sending tool answer to webModel`)
    response = await webModel.invoke(messages);
  }
  console.log(`[answerFromWeb] Response received from internet ${response.content.toString()}`);
  return response.content.toString();
}
