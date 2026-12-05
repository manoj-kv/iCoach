import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";
import { registerSearchTennisDocsTool } from "./tools/search-tennis-docs.js";

const server = new McpServer({
  name: "math-server",
  version: "1.0.0",
});

registerSearchTennisDocsTool(server);

// 3. Connect over stdio
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("MCP v2 Server running on stdio...");
}

main().catch(console.error);