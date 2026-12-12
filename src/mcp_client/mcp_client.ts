import path from "node:path";
import { MCPAdapter } from "@langchain/mcp-adapters";

let adapter: MCPAdapter | null = null;
let toolsCache: any[] | null = null;

export async function getMcpAdapter() {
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
  return adapter;
}

export async function getMcpTools() {
  if (!toolsCache) {
    const adapter = await getMcpAdapter();
    toolsCache = await adapter.listTools();
  }
  return toolsCache;
}

export async function callMcpTool(toolName: string, input: any = {}) {
  const tools = await getMcpTools();
  const tool = tools.find((t: any) => t.name === toolName);
  
  if (!tool) {
    throw new Error(`Tool '${toolName}' not found. Available tools: ${tools.map((t: any) => t.name).join(", ")}`);
  }
  
  return await tool.invoke(input);
}

export async function closeMcpClient() {
  if (adapter) {
    await adapter.close();
    adapter = null;
    toolsCache = null;
  }
}