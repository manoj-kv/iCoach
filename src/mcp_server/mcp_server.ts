import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";
import { registerSearchTennisDocsTool } from "./tools/search-tennis-docs.js";
import { registerSearchWebTool } from "./tools/search-web.js";

const server = new McpServer({
  name: "icoah-mcp-server",
  version: "1.0.0",
});

registerSearchTennisDocsTool(server);
registerSearchWebTool(server);

// 3. Connect over stdio
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("MCP v2 Server running on stdio...");
}

main().catch(console.error);