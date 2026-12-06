import { Annotation, StateGraph, START, END } from "@langchain/langgraph";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { z } from "zod";

// 1. Define Typed Graph State with Reducers
const CoachState = Annotation.Root({
  question: Annotation<string>(),
  route: Annotation<"pdf_only" | "web_only" | "both">(),
  pdfFindings: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => "",
  }),
  pdfFoundAnswer: Annotation<boolean>({
    reducer: (_prev, next) => next,
    default: () => false,
  }),
  webFindings: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => "",
  }),
  sourcesUsed: Annotation<string[]>({
    // Array reducer merges sources when PDF & Web nodes run in parallel
    reducer: (prev, next) => Array.from(new Set([...prev, ...next])),
    default: () => [],
  }),
  finalAnswer: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => "",
  }),
});

export interface CoachGraphTools {
  pdfTool: StructuredToolInterface;
  webTool: StructuredToolInterface;
}

export function createCoachGraph({ pdfTool, webTool }: CoachGraphTools) {
  const llm = new ChatGoogleGenerativeAI({
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    temperature: 0.1,
  });

  // Node 1: Supervisor / Router (Structured decision)
  async function routeQuestion(state: typeof CoachState.State) {
    const router = llm.withStructuredOutput(
      z.object({
        route: z.enum(["pdf_only", "web_only", "both"]),
      })
    );

    const decision = await router.invoke(
      `Classify this tennis coaching query: "${state.question}"\n` +
      `- "pdf_only": Technique, grips, footwork, serves, or practice drills.\n` +
      `- "web_only": Live ATP/WTA rankings, recent tournament results, or current gear prices.\n` +
      `- "both": Comparing textbook technique/drills with a current pro player's style or live stats.`
    );

    return { route: decision.route };
  }

  // Node 2: PDF Manual Specialist
  async function manualSpecialist(state: typeof CoachState.State) {
    // Invoke your MCP PDF tool directly (adjust input key if your MCP schema differs)
    const rawDocs = await pdfTool.invoke({ query: state.question });

    const evaluator = llm.withStructuredOutput(
      z.object({
        foundAnswer: z.boolean().describe("True only if the retrieved text actually answers the question"),
        summary: z.string().describe("Extracted coaching notes from the manual, or empty if not found"),
      })
    );

    const check = await evaluator.invoke(
      `Question: ${state.question}\nRetrieved PDF Excerpts:\n${String(rawDocs)}`
    );

    return {
      pdfFoundAnswer: check.foundAnswer,
      pdfFindings: check.summary,
      sourcesUsed: check.foundAnswer ? ["Local Tennis Manual (PDF)"] : [],
    };
  }

  // Node 3: Live Web Specialist
  async function webSpecialist(state: typeof CoachState.State) {
    // Invoke your MCP Web Search tool directly
    const rawWeb = await webTool.invoke({ query: state.question });

    const res = await llm.invoke([
      ["system", "Summarize the relevant live tennis information concisely from these search results."],
      ["human", `Question: ${state.question}\nSearch Results:\n${String(rawWeb)}`],
    ]);

    return {
      webFindings: String(res.content),
      sourcesUsed: ["Live Web Search"],
    };
  }

  // Node 4: Final Synthesizer
  async function synthesizer(state: typeof CoachState.State) {
    const res = await llm.invoke([
      [
        "system",
        "You are iCoach, an expert tennis coach. Synthesize the specialist findings into a clear, actionable answer. " +
        "Cite which sources were used at the end.",
      ],
      [
        "human",
        `Question: ${state.question}\n` +
        `Manual Findings: ${state.pdfFindings || "None"}\n` +
        `Web Findings: ${state.webFindings || "None"}\n` +
        `Sources: ${state.sourcesUsed.join(", ") || "General Knowledge"}`,
      ],
    ]);

    return { finalAnswer: String(res.content) };
  }

  // 2. Assemble the StateGraph Topology
  const workflow = new StateGraph(CoachState)
    .addNode("router", routeQuestion)
    .addNode("manual_specialist", manualSpecialist)
    .addNode("web_specialist", webSpecialist)
    .addNode("synthesizer", synthesizer)
    .addEdge(START, "router")
    // Upfront branching (supports single branch OR parallel fan-out)
    .addConditionalEdges(
      "router",
      (state) => {
        if (state.route === "pdf_only") return ["manual_specialist"];
        if (state.route === "web_only") return ["web_specialist"];
        return ["manual_specialist", "web_specialist"]; // Parallel execution
      },
      ["manual_specialist", "web_specialist"]
    )
    // Mid-flight fallback: if PDF missed on a "pdf_only" route, recover via Web
    .addConditionalEdges(
      "manual_specialist",
      (state) => {
        if (!state.pdfFoundAnswer && state.route === "pdf_only") {
          return "web_specialist";
        }
        return "synthesizer";
      },
      ["web_specialist", "synthesizer"]
    )
    .addEdge("web_specialist", "synthesizer")
    .addEdge("synthesizer", END);

  return workflow.compile();
}