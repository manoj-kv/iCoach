import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { loadTennisContext } from '../../../src/rag-tennis/ingest/loadTennisContext.js';
import { MemoryVectorStore } from "@langchain/classic/vectorstores/memory";
import { LocalFileStore } from "@langchain/classic/storage/file_system";
import { ValidatedCachedEmbeddings } from '../../rag-tennis/query/ValidatedCachedEmbeddings.js';
import { TennisEmbeddings } from '../../rag-tennis/query/TennisEmbeddings.js';
import { LocalEmbeddings } from '../../rag-tennis/query/LocalEmbeddings.js';

// Use local embeddings by default; set USE_LOCAL_EMBEDDINGS=false to use Gemini instead
const USE_LOCAL_EMBEDDINGS = process.env.USE_LOCAL_EMBEDDINGS?.toLowerCase() !== 'false';

let contextPromise: ReturnType<typeof prepareContext> | undefined;

export async function prepareContext() {
  const chunks = await loadTennisContext();
  
  const underlyingEmbeddings = USE_LOCAL_EMBEDDINGS 
    ? new LocalEmbeddings()
    : new TennisEmbeddings();
  
  console.error(`[Tennis query] Using embeddings: ${USE_LOCAL_EMBEDDINGS ? 'LOCAL (all-MiniLM-L6-v2)' : 'GEMINI (gemini-embedding-001)'}`);

  const cacheStore = new LocalFileStore({ rootPath: "./embedding-cache" });

  const cachedEmbeddings = ValidatedCachedEmbeddings.fromBytesStore(
    underlyingEmbeddings,
    cacheStore,
    { namespace: underlyingEmbeddings.model }
  );

  const vectorStore = await MemoryVectorStore.fromDocuments(
    chunks,
    cachedEmbeddings
  );
  return vectorStore;
}

const searchDocsSchema = z.object({
  query: z
    .string()
    .describe("Search query or keywords to look up in the tennis PDF documents"),
});

async function searchTennisDocs({ query }: z.infer<typeof searchDocsSchema>) {
  // 1. Call your existing PDF RAG retrieval function here
   const retrievedContext = await ragSearchFunction(query);
  console.error("Called searchTennisDocs by LLM");
 
  console.error("Sending retrievedContext to LLM");
  return {
    content: [
      {
        type: "text" as const,
        text: retrievedContext,
      },
    ],
  };
}

export function registerSearchTennisDocsTool(server: McpServer) {
  server.registerTool(
    "search_tennis_docs",
    {
      description:
        "Searches the local tennis PDF documents and returns relevant context to answer user questions. Always use this tool when the user asks a tennis question.",
      inputSchema: searchDocsSchema,
    },
    searchTennisDocs
  );
}

async function ragSearchFunction(question: string){
    if (!contextPromise) {
        console.error('[Tennis query] Starting PDF context loading.');
        contextPromise = prepareContext().catch((error) => {
          contextPromise = undefined;
          throw error;
        });
      } else {
        console.error('[Tennis query] Using existing PDF context (loading or cached).');
      }
    
      const vectorStore = await contextPromise;
      const scored = await vectorStore.similaritySearchWithScore(question, 10);
      const topScore = scored.length > 0 ? scored[0][1] : 0;
      if (scored.some(([, score]) => !Number.isFinite(score))) {
        throw new Error('PDF retrieval returned a non-finite similarity score.');
      }
      for (const [doc, score] of scored) {
        console.error(`score=${score.toFixed(3)} page=${doc.metadata.page ?? doc.metadata.loc?.pageNumber} source=${doc.metadata.source}`);
      }
    
      const matches = scored.slice(0, 4).map(([doc]) => doc);
     
      console.log(`[ragSearchFunction] socre and lengh = ${scored} ${matches.length}`);
      if (matches.length === 0) {
        return 'Try rephrasing your question.';
      }
    
      var response;
      var context;
      if (topScore > 0.60){
        console.error(`[ragSearchFunction] preparing context)`);
        context = matches
        .map((doc, index) =>
          `[${index + 1}] (${doc.metadata.source}, p. ${doc.metadata.page ?? doc.metadata.loc?.pageNumber ?? "?"})\n${doc.pageContent}`
        )
        .join('\n\n---\n\n');
    }
    return context;
}