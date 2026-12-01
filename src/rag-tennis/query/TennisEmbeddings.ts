import { GoogleGenerativeAI, type GenerativeModel } from '@google/generative-ai';
import { Embeddings } from '@langchain/core/embeddings';
import "dotenv/config";

export class TennisEmbeddings extends Embeddings {
  readonly model = 'gemini-embedding-001';
  private readonly client: GenerativeModel;

  constructor() {
    super({});
    const apiKey = process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('Set GOOGLE_API_KEY or GEMINI_API_KEY before generating tennis embeddings.');
    }
    this.client = new GoogleGenerativeAI(apiKey).getGenerativeModel({ model: this.model });
  }

  override async embedDocuments(documents: string[]): Promise<number[][]> {
    const vectors: number[][] = [];
    for (let start = 0; start < documents.length; start += 100) {
      const requests = documents.slice(start, start + 100).map((text) => ({
        content: { role: 'user', parts: [{ text: text.replace(/\n/g, ' ') }] },
      }));
      // Unlike the LangChain adapter, propagate rejected batches instead of returning empty vectors.
      console.warn(`[Tennis embeddings] using API key for batchEmbedContents`);
      const response = await this.caller.call(() => this.client.batchEmbedContents({ requests }));
      vectors.push(...response.embeddings.map((embedding) => embedding.values));
    }
    return vectors;
  }

  override async embedQuery(document: string): Promise<number[]> {
    const response = await this.caller.call(() => this.client.embedContent(document.replace(/\n/g, ' ')));
    return response.embedding.values;
  }
}
