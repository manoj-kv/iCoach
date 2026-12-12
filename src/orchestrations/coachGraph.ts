import { Annotation, StateGraph, START, END } from "@langchain/langgraph";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { getMcpTools, callMcpTool } from "../../src/mcp_client/mcp_client.js";



// 1. Define Typed Graph State with Reducers
const CoachState = Annotation.Root({
  question: Annotation<string>(),
  route: Annotation<"pdf_only" | "web_only" | "both">(),
  pdfFindings: Annotation<string>(), 
  webFindings: Annotation<string>(), 
  finalAnswer: Annotation<string>(),
  sourcesUsed: Annotation<string[]>({
    reducer: (prev, next) => Array.from(new Set([...prev, ...next])),
    default: () => [],
  }),
});

export async function createCoachGraph() {
  const llm = new ChatGoogleGenerativeAI({
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    temperature: 0.1,
  });
  const tools = await getMcpTools();
  //const llmWithTools = llm.bindTools(tools);

  async function llmNode(state: typeof CoachState.State) {
    console.error("[coachGraph] node: llm_node_key");
    const hasPdfFindings = state.pdfFindings.trim().length > 0;
    const activeContext = hasPdfFindings
      ? state.pdfFindings
      : "No matching context found in local PDFs or web search.";
    const sourceLabel = hasPdfFindings ? "Local Tennis PDF" : "General Tennis Knowledge";
    console.error(
      `[llmNode] start | source=${sourceLabel} | pdfChars=${state.pdfFindings.length} | question="${state.question.slice(0, 80)}"`
    );
    if (!hasPdfFindings) {
      console.error("[llmNode] warning: pdfFindings empty; falling back to general knowledge");
    }
    const startedAt = Date.now();
    const res = await llm.invoke([
      [
        "system",
        `You are iCoach, an expert tennis coach. Answer accurately using the ${sourceLabel} below. If no reference context was found, state that clearly and answer carefully from general tennis coaching knowledge.\n\nContext:\n${activeContext}`,
      ],
     ["human", state.question],
    ]);
    const outputText = String(res.content ?? "");
    const elapsedMs = Date.now() - startedAt;
    console.error(
      `[llmNode] done | durationMs=${elapsedMs} | outputChars=${outputText.length}`
    );
    console.error("[coachGraph] edge: llm_node_key -> END");
    return {
      finalAnswer: outputText,
    };
  }
 
  // Node 2: PDF Manual Specialist
  async function searchLocalPdfs(state: typeof CoachState.State) {
    console.error("[coachGraph] edge: START -> pdf_node_key");
    console.error("[coachGraph] node: pdf_node_key");
    const response = await callMcpTool("tennis_search_tennis_docs", { query: state.question });
    if (typeof response !== "string") {
      throw new Error("Unexpected PDF search response: expected a string");
    }
    const context = response.trim();
    //console.error(`[coachGraph] PDF response received | chars=${context.length}`);
    const hasContext = context.length > 0;
    return {
      context,
      pdfFindings: context,
      sourcesUsed: hasContext ? ["pdf search"] : [],
    };    
  }

  // Node 3: Live Web Specialist
  async function webSearch(state: typeof CoachState.State) {
    console.error("[coachGraph] node: web_node_key");
    const response = await callMcpTool("tennis_search_web", { query: state.question });
    console.error("[coachGraph] edge: web_node_key -> llm_node_key");
   
    return {
      webFindings: String(response),
      sourcesUsed: ["web search"],
    };
  }

  // StateGraph Topology
  const workflow = new StateGraph(CoachState)
   .addNode("pdf_node_key", searchLocalPdfs)
   .addNode("web_node_key", webSearch)
   .addNode("llm_node_key", llmNode)
   
   .addEdge(START, "pdf_node_key")
   .addConditionalEdges(
    "pdf_node_key",
    (state) => {
      const nextNode = state.pdfFindings.trim().length > 0 ? "llm_node_key" : "web_node_key";
      console.error(`[coachGraph] edge: pdf_node_key -> ${nextNode}`);
      return nextNode;
    },
    ["llm_node_key", "web_node_key"]
   )
   .addEdge("web_node_key", "llm_node_key")
   .addEdge("llm_node_key", END)
   return workflow.compile();
}