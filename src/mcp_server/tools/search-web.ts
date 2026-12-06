import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { TavilySearch } from "@langchain/tavily";

export const searchTool = new TavilySearch({ maxResults: 5 });

const searchWebSchema = z.object({
  query: z
    .string()
    .describe("Search query or keywords to look up in the internet"),
});

export function registerSearchWebTool(server: McpServer) {
  server.registerTool(
    "search_web",
    {
      description:
        "Searches the internets and returns relevant context to answer user questions. Only use this tool when answer not found in search-tennis-docs tool.",
      inputSchema: searchWebSchema,
    },
    webSearchFunction
  );
}

async function webSearchFunction(question: string){
    console.error(`[webSearchFunction] Called webSearchFunction tool`)
    const results = await searchTool.invoke(question as any);
    const responseText = typeof results === "string" ? results : JSON.stringify(results, null, 2);
    return {
    content: [
      {
        type: "text",
        text: responseText,
      },
    ],
    };
}