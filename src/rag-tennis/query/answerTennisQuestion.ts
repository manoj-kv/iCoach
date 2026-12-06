import { tennisModel} from '../index.js';
import { createAgent } from "langchain";
import { ToolMessage } from "@langchain/core/messages";
import { getMcpTools } from "../../../src/mcp_client/mcp_client.js";


// Use local embeddings by default; set USE_LOCAL_EMBEDDINGS=false to use Gemini instead
const USE_LOCAL_EMBEDDINGS = process.env.USE_LOCAL_EMBEDDINGS?.toLowerCase() !== 'false';


export async function answerTennisQuestion( question: string): Promise<string> {
  
  const tools = await getMcpTools();
  
  const agent = createAgent({
    model: tennisModel,
    tools,
    systemPrompt:
      "You answer questions about tennis. Always call tennis_search_tennis_docs first to check local PDF documents. If the local search returns no relevant excerpts or cannot answer the question, then use the tennis_search_web tool to find the answer on the internet.",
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
