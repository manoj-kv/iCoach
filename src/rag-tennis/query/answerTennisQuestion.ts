import { tennisModel } from '../index.js';
import { loadTennisContext } from '../ingest/loadTennisContext.js';
import { MemoryVectorStore } from "@langchain/classic/vectorstores/memory";
import { LocalFileStore } from "@langchain/classic/storage/file_system";
import { ValidatedCachedEmbeddings } from './ValidatedCachedEmbeddings.js';
import { TennisEmbeddings } from './TennisEmbeddings.js';
import { LocalEmbeddings } from './LocalEmbeddings.js';

// Use local embeddings if USE_LOCAL_EMBEDDINGS is set to 'true'
const USE_LOCAL_EMBEDDINGS = process.env.USE_LOCAL_EMBEDDINGS?.toLowerCase() === 'true';


let contextPromise: ReturnType<typeof prepareContext> | undefined;

async function prepareContext() {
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
  if (scored.some(([, score]) => !Number.isFinite(score))) {
    throw new Error('PDF retrieval returned a non-finite similarity score.');
  }
  for (const [doc, score] of scored) {
    console.log(`score=${score.toFixed(3)} page=${doc.metadata.page ?? doc.metadata.loc?.pageNumber} source=${doc.metadata.source}`);
  }


  const matches = scored.slice(0, 4).map(([doc]) => doc);
 
  if (matches.length === 0) {
    return 'Try rephrasing your question.';
  }

  console.log(`[Tennis query] Sending question and ${matches.length} PDF excerpt(s) to (${tennisModel.model}).`);

  const context = matches
  .map((doc, index) =>
    `[${index + 1}] (${doc.metadata.source}, p. ${doc.metadata.page ?? doc.metadata.loc?.pageNumber ?? "?"})\n${doc.pageContent}`
  )
  .join('\n\n---\n\n');

  const response = await tennisModel.invoke([
    ['system', 'You answer questions about tennis using ONLY the reference excerpts provided'],
    ['human', `Question:\n${question}\n\nReference excerpts:\n${context}`],
  ]);
  
  console.log(`[Tennis query] Gemini response received.`);

  const answer = response.text;
  if (!answer.trim()) {
    throw new Error('Gemini returned no text answer');
  }

  return answer;
}
