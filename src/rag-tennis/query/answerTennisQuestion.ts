import { tennisModel, webModel, searchTool } from '../index.js';
import { loadTennisContext } from '../ingest/loadTennisContext.js';
import { MemoryVectorStore } from "@langchain/classic/vectorstores/memory";
import { LocalFileStore } from "@langchain/classic/storage/file_system";
import { ValidatedCachedEmbeddings } from './ValidatedCachedEmbeddings.js';
import { TennisEmbeddings } from './TennisEmbeddings.js';
import { LocalEmbeddings } from './LocalEmbeddings.js';
import { match } from 'assert';
import { ToolMessage } from "@langchain/core/messages";

// Use local embeddings by default; set USE_LOCAL_EMBEDDINGS=false to use Gemini instead
const USE_LOCAL_EMBEDDINGS = process.env.USE_LOCAL_EMBEDDINGS?.toLowerCase() !== 'false';


let contextPromise: ReturnType<typeof prepareContext> | undefined;

export async function prepareContext() {
  const chunks = await loadTennisContext();
  
  const underlyingEmbeddings = USE_LOCAL_EMBEDDINGS 
    ? new LocalEmbeddings()
    : new TennisEmbeddings();
  
  console.log(`[Tennis query] Using embeddings: ${USE_LOCAL_EMBEDDINGS ? 'LOCAL (all-MiniLM-L6-v2)' : 'GEMINI (gemini-embedding-001)'}`);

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


export async function answerTennisQuestion( question: string): Promise<string> {
  if (!contextPromise) {
    console.log('[Tennis query] Starting PDF context loading.');
    contextPromise = prepareContext().catch((error) => {
      contextPromise = undefined;
      throw error;
    });
  } else {
    console.log('[Tennis query] Using existing PDF context (loading or cached).');
  }

  const vectorStore = await contextPromise;
  const scored = await vectorStore.similaritySearchWithScore(question, 10);
  const topScore = scored.length > 0 ? scored[0][1] : 0;
  if (scored.some(([, score]) => !Number.isFinite(score))) {
    throw new Error('PDF retrieval returned a non-finite similarity score.');
  }
  for (const [doc, score] of scored) {
    console.log(`score=${score.toFixed(3)} page=${doc.metadata.page ?? doc.metadata.loc?.pageNumber} source=${doc.metadata.source}`);
  }

  const matches = scored.slice(0, 4).map(([doc]) => doc);
 
  console.log(`[Tennis query] socre and lengh = ${scored} ${match.length}`);
  if (matches.length === 0) {
    return 'Try rephrasing your question.';
  }

  var response;
  if (topScore > 0.60){
    console.log(`[Tennis query] Sending question and ${matches.length} PDF excerpt(s) to (${tennisModel.model}).`);
    const context = matches
    .map((doc, index) =>
      `[${index + 1}] (${doc.metadata.source}, p. ${doc.metadata.page ?? doc.metadata.loc?.pageNumber ?? "?"})\n${doc.pageContent}`
    )
    .join('\n\n---\n\n');

    response = await tennisModel.invoke([
      ['system', 'You answer questions about tennis using ONLY the reference excerpts provided'],
      ['human', `Question:\n${question}\n\nReference excerpts:\n${context}`],
    ]);
     console.log(`[Tennis query] Gemini response received from Pdfs.`);
  }
  else{
    console.log(`[Tennis query] Sending question to webModel with tool name).`);
    response = await answerFromWeb(question);
  }
  const answer = String(response);
  if (!answer.trim()) {
    throw new Error('Gemini returned no text answer');
  }
  return answer;
}

export async function answerFromWeb(question: string): Promise<string> {
  const messages: any[] = [{ role: "user", content: question }];
  let response = await webModel.invoke(messages);
  if (response.tool_calls?.length) {
    messages.push(response);
    for (const call of response.tool_calls) {
      const results = await searchTool.invoke(call.args as any);
      messages.push(new ToolMessage({
        content: typeof results === "string" ? results : JSON.stringify(results),
        tool_call_id: call.id!,
      }));
    }
    console.log(`[answerFromWeb] Sending tool answer to webModel`)
    response = await webModel.invoke(messages);
  }
  console.log(`[answerFromWeb] Response received from internet ${response.content.toString()}`);
  return response.content.toString();
}
