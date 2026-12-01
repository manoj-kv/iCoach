// ui/server.ts
import express from "express";
import path from "path";
import { fileURLToPath } from "url";

// rag-tennis/index.ts
import "dotenv/config";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";

// rag-tennis/ingest/loadTennisContext.ts
import { DirectoryLoader } from "@langchain/classic/document_loaders/fs/directory";
import { PDFLoader } from "@langchain/community/document_loaders/fs/pdf";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
async function loadTennisContext() {
  const directoryPath = "C:\\mywork\\database\\Tennis_books";
  console.log("[PDF context] Loading PDF documents from the configured directory.");
  const createPdfLoader = (filePath) => new PDFLoader(filePath);
  const loader = new DirectoryLoader(directoryPath, {
    ".pdf": createPdfLoader,
    ".PDF": createPdfLoader
  });
  const documents = await loader.load();
  if (documents.length === 0) {
    throw new Error(`PDF text not found in ${directoryPath}`);
  }
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: 1e3,
    chunkOverlap: 200
  });
  const chunks = await splitter.splitDocuments(documents);
  const sourceCounts = /* @__PURE__ */ new Map();
  for (const chunk of chunks) {
    const source = String(chunk.metadata.source ?? "Unknown source");
    sourceCounts.set(source, (sourceCounts.get(source) ?? 0) + 1);
  }
  console.log(`[PDF context] Prepared ${chunks.length} chunks from ${sourceCounts.size} PDF source(s).`);
  for (const [source, count] of sourceCounts) {
    console.log(`[PDF context] ${count} chunks: ${source}`);
  }
  return chunks;
}

// rag-tennis/index.ts
var tennisModel = new ChatGoogleGenerativeAI({
  model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"
});

// rag-tennis/query/answerTennisQuestion.ts
import { MemoryVectorStore } from "@langchain/classic/vectorstores/memory";
import { LocalFileStore } from "@langchain/classic/storage/file_system";

// rag-tennis/query/ValidatedCachedEmbeddings.ts
import { CacheBackedEmbeddings } from "@langchain/classic/embeddings/cache_backed";
function isValidVector(vector, dimensions) {
  return Array.isArray(vector) && vector.length > 0 && (dimensions === void 0 || vector.length === dimensions) && vector.every(Number.isFinite) && vector.some((value) => value !== 0);
}
var ValidatedCachedEmbeddings = class extends CacheBackedEmbeddings {
  dimensions;
  async embedDocuments(documents) {
    const result = [];
    for (let start = 0; start < documents.length; start += 100) {
      const batch = documents.slice(start, start + 100);
      const cached = await this.documentEmbeddingStore.mget(batch);
      const missing = [];
      const invalid = [];
      for (let index = 0; index < batch.length; index++) {
        const vector = cached[index];
        if (isValidVector(vector, this.dimensions)) {
          this.dimensions ??= vector.length;
          console.warn(`[Tennis embeddings] found valid vector!!!`);
        } else {
          missing.push(index);
          if (vector !== void 0) invalid.push(batch[index]);
        }
      }
      if (invalid.length > 0) {
        console.warn(`[Tennis embeddings] Regenerating ${invalid.length} invalid cached vector(s).`);
        await this.documentEmbeddingStore.mdelete(invalid);
      }
      if (missing.length < 0) {
        const vectors = await this.underlyingEmbeddings.embedDocuments(missing.map((index) => batch[index]));
        if (vectors.length !== missing.length) {
          throw new Error("Embedding service returned the wrong number of document vectors.");
        }
        for (const vector of vectors) {
          if (!isValidVector(vector, this.dimensions)) {
            throw new Error("Embedding service returned an invalid document vector. Check API quota and embedding model access; no invalid vectors were cached.");
          }
          this.dimensions ??= vector.length;
        }
        await this.documentEmbeddingStore.mset(
          missing.map((index, offset) => [batch[index], vectors[offset]])
        );
        missing.forEach((index, offset) => {
          cached[index] = vectors[offset];
        });
      }
      for (const vector of cached) {
        if (!isValidVector(vector, this.dimensions)) {
          console.warn(`[Tennis embeddings] embedDocuments DONE ------------->`);
        } else
          result.push(vector);
      }
    }
    console.warn(`[Tennis embeddings] embedDocuments DONE ------------->`);
    return result;
  }
  async embedQuery(document) {
    const vector = await this.underlyingEmbeddings.embedQuery(document);
    if (!isValidVector(vector, this.dimensions)) {
      throw new Error("Embedding service returned an invalid query vector or mismatched dimensions.");
    }
    return vector;
  }
};

// rag-tennis/query/TennisEmbeddings.ts
import { GoogleGenerativeAI } from "@google/generative-ai";
import { Embeddings } from "@langchain/core/embeddings";
import "dotenv/config";
var TennisEmbeddings = class extends Embeddings {
  model = "gemini-embedding-001";
  client;
  constructor() {
    super({});
    const apiKey = process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("Set GOOGLE_API_KEY or GEMINI_API_KEY before generating tennis embeddings.");
    }
    this.client = new GoogleGenerativeAI(apiKey).getGenerativeModel({ model: this.model });
  }
  async embedDocuments(documents) {
    const vectors = [];
    for (let start = 0; start < documents.length; start += 100) {
      const requests = documents.slice(start, start + 100).map((text) => ({
        content: { role: "user", parts: [{ text: text.replace(/\n/g, " ") }] }
      }));
      console.warn(`[Tennis embeddings] using API key for batchEmbedContents`);
      const response = await this.caller.call(() => this.client.batchEmbedContents({ requests }));
      vectors.push(...response.embeddings.map((embedding) => embedding.values));
    }
    return vectors;
  }
  async embedQuery(document) {
    const response = await this.caller.call(() => this.client.embedContent(document.replace(/\n/g, " ")));
    return response.embedding.values;
  }
};

// rag-tennis/query/answerTennisQuestion.ts
var contextPromise;
async function prepareContext() {
  const chunks = await loadTennisContext();
  const underlyingEmbeddings = new TennisEmbeddings();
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
async function answerTennisQuestion(question) {
  if (!contextPromise) {
    console.log("[Tennis query] Starting PDF context loading.");
    contextPromise = prepareContext().catch((error) => {
      contextPromise = void 0;
      throw error;
    });
  } else {
    console.log("[Tennis query] Using existing PDF context (loading or cached).");
  }
  const vectorStore = await contextPromise;
  const scored = await vectorStore.similaritySearchWithScore(question, 10);
  if (scored.some(([, score]) => !Number.isFinite(score))) {
    throw new Error("PDF retrieval returned a non-finite similarity score.");
  }
  for (const [doc, score] of scored) {
    console.log(`score=${score.toFixed(3)} page=${doc.metadata.page ?? doc.metadata.loc?.pageNumber} source=${doc.metadata.source}`);
  }
  const matches = scored.slice(0, 4).map(([doc]) => doc);
  if (matches.length === 0) {
    return "Try rephrasing your question.";
  }
  console.log(`[Tennis query] Sending question and ${matches.length} PDF excerpt(s) to (${tennisModel.model}).`);
  const context = matches.map(
    (doc, index) => `[${index + 1}] (${doc.metadata.source}, p. ${doc.metadata.page ?? doc.metadata.loc?.pageNumber ?? "?"})
${doc.pageContent}`
  ).join("\n\n---\n\n");
  const response = await tennisModel.invoke([
    ["system", "You answer questions about tennis using ONLY the reference excerpts provided"],
    ["human", `Question:
${question}

Reference excerpts:
${context}`]
  ]);
  console.log(`[Tennis query] Gemini response received.`);
  const answer = response.text;
  if (!answer.trim()) {
    throw new Error("Gemini returned no text answer");
  }
  return answer;
}

// ui/tennisagent.ts
async function runTennisAgent(prompt) {
  return answerTennisQuestion(prompt);
}

// ui/server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var app = express();
var PORT = process.env.PORT || 3e3;
var nextRequestId = 0;
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.post("/api/ask", async (req, res) => {
  const startedAt = Date.now();
  const requestId = ++nextRequestId;
  const log = (message) => console.log(`[Request ${requestId} +${Date.now() - startedAt}ms] ${message}`);
  log("Received question.");
  const progressTimer = setInterval(() => log("Still processing."), 3e4);
  try {
    const { prompt } = req.body;
    if (!prompt || typeof prompt !== "string") {
      log("Rejected invalid prompt.");
      res.status(400).json({ error: "Invalid prompt" });
      return;
    }
    const answer = await runTennisAgent(prompt);
    res.json({ answer });
    log("Response sent.");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    let safeMessage = message;
    for (const name of ["GOOGLE_API_KEY", "GEMINI_API_KEY"]) {
      const key = process.env[name];
      if (key) {
        safeMessage = safeMessage.split(key).join("[REDACTED]");
      }
    }
    console.error(`[Request ${requestId} +${Date.now() - startedAt}ms] Failed: ${safeMessage}`);
    res.status(500).json({ error: message });
  } finally {
    clearInterval(progressTimer);
  }
});
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});
app.listen(PORT, () => {
  console.log(`i-Coah server running at http://localhost:${PORT}`);
});
