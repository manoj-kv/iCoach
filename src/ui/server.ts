import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { runTennisAgent } from './tennisagent.js';
//import { startMcpClient } from "../mcp_client/mcp_client.js";
import { getMcpTools } from "../mcp_client/mcp_client.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;
let nextRequestId = 0;

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Define response type
interface AskResponse {
  answer: string;
}

// API endpoint
app.post('/api/ask', async (req: Request, res: Response): Promise<void> => {
  const startedAt = Date.now();
  const requestId = ++nextRequestId;
  const log = (message: string) => console.log(`[Request ${requestId} +${Date.now() - startedAt}ms] ${message}`);
  log('Received question.');
  const progressTimer = setInterval(() => log('Still processing.'), 30_000);
  try {
    const { prompt } = req.body;

    if (!prompt || typeof prompt !== 'string') {
      log('Rejected invalid prompt.');
      res.status(400).json({ error: 'Invalid prompt' });
      return;
    }

    const answer = await runTennisAgent(prompt);

    res.json({ answer } as AskResponse);
    log('Response sent.');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    let safeMessage = message;
    for (const name of ['GOOGLE_API_KEY', 'GEMINI_API_KEY']) {
      const key = process.env[name];
      if (key) {
        safeMessage = safeMessage.split(key).join('[REDACTED]');
      }
    }
    console.error(`[Request ${requestId} +${Date.now() - startedAt}ms] Failed: ${safeMessage}`);
    res.status(500).json({ error: message });
  } finally {
    clearInterval(progressTimer);
  }
});

// Serve index.html for root path
app.get('/', (req: Request, res: Response) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

async function startServer() {
  try {
    const tools = await getMcpTools();
    console.log("🎾 Loaded MCP tools:", tools.map((t) => t.name));
  } catch (err) {
    console.error("Failed to start MCP client:", err);
  }
  app.listen(PORT, () => {
    console.log(`i-Coah server running at http://localhost:${PORT}`);
  });
}

startServer();
