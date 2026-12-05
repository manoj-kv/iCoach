import path from "node:path";
import { MCPAdapter } from "@langchain/mcp-adapters";

let adapter: MCPAdapter | null = null;

export async function getMcpTools() {
  if (!adapter) {
    const mcpServerPath = path.resolve(process.cwd(), "mcp_server/mcp_server.ts");

    adapter = new MCPAdapter({
      servers: {
        tennis: {
          transport: "stdio",
          command: "npx",
          args: ["tsx", mcpServerPath],
        },
      },
    });
  }

  return await adapter.listTools();
}

export async function closeMcpClient() {
  if (adapter) {
    await adapter.close();
    adapter = null;
  }
}