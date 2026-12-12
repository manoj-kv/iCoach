import { tennisModel} from '../index.js';
import { createAgent } from "langchain";
import { ToolMessage } from "@langchain/core/messages";
import { getMcpTools } from "../../../src/mcp_client/mcp_client.js";
import { createCoachGraph } from '../../orchestrations/coachGraph.js';


// Use local embeddings by default; set USE_LOCAL_EMBEDDINGS=false to use Gemini instead
const USE_LOCAL_EMBEDDINGS = process.env.USE_LOCAL_EMBEDDINGS?.toLowerCase() !== 'false';

const graph = await createCoachGraph();
 
export async function answerTennisQuestion( question: string): Promise<string> {
  
  const result = await graph.invoke({
  question: question,
  route: "both",
  pdfFindings: "",
  webFindings: "",
  finalAnswer: "",
  sourcesUsed: [],
  });
  console.log(`[Tennis query] Gemini response received via coach graph`);

  return result.finalAnswer;

  /*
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
  */
 }