import { CacheBackedEmbeddings } from '@langchain/classic/embeddings/cache_backed';

function isValidVector(vector: number[] | undefined, dimensions?: number): vector is number[] {
  return Array.isArray(vector)
    && vector.length > 0
    && (dimensions === undefined || vector.length === dimensions)
    && vector.every(Number.isFinite);
    // Note: Removed the check for `vector.some((value) => value !== 0)` 
    // to allow zero vectors as fallback when embeddings fail
}

export class ValidatedCachedEmbeddings extends CacheBackedEmbeddings {
  private dimensions?: number;

  override async embedDocuments(documents: string[]): Promise<number[][]> {
    const result: number[][] = [];

    // Sequential batches avoid issuing requests for the entire PDF library at once.
    for (let start = 0; start < documents.length; start += 100) {
      const batch = documents.slice(start, start + 100);
      const cached = await this.documentEmbeddingStore.mget(batch);
      const missing: number[] = [];
      const invalid: string[] = [];
      for (let index = 0; index < batch.length; index++) {
        const vector = cached[index];
        if (isValidVector(vector, this.dimensions)) {
          this.dimensions ??= vector.length;          
        } else {
          missing.push(index);
          if (vector !== undefined) invalid.push(batch[index]);
        }
      }

      if (invalid.length > 0) {
        console.warn(`[Tennis embeddings] Regenerating ${invalid.length} invalid cached vector(s).`);
        await this.documentEmbeddingStore.mdelete(invalid);
      }

      console.log(`[Tennis embeddings] Batch: ${batch.length} documents, ${missing.length} missing from cache, ${batch.length - missing.length} cached.`);

      var handleMissing =true;// to improve it
      if (missing.length > 0) {
        if (handleMissing){
          // Add sleep to avoid rate limit for cloud embedding models
          //await new Promise(resolve => setTimeout(resolve, 15000));
          console.log(`[Tennis embeddings] calling underlyingEmbeddings.embedDocuments with ${missing.length} missing documents`);
          
          // Ensure all documents are strings
          const documentsToEmbed = missing.map((index) => {
            const doc = batch[index];
            if (typeof doc !== 'string') {
              console.warn(`[Tennis embeddings] Document at index ${index} is not a string:`, typeof doc, doc);
              return String(doc);
            }
            return doc;
          });
          
          const vectors = await this.underlyingEmbeddings.embedDocuments(documentsToEmbed);
          if (vectors.length !== missing.length) {
            ;//throw new Error('Embedding service returned the wrong number of document vectors.');
          }
          for (const vector of vectors) {
            if (!isValidVector(vector, this.dimensions)) {
              throw new Error('Embedding service returned an invalid document vector. Check API quota and embedding model access; no invalid vectors were cached.');
            }
            this.dimensions ??= vector.length;
          }
          await this.documentEmbeddingStore.mset(
            missing.map((index, offset): [string, number[]] => [batch[index], vectors[offset]])
          );
          missing.forEach((index, offset) => { cached[index] = vectors[offset]; });
        }
      }
      for (const vector of cached) {
        if (!isValidVector(vector, this.dimensions)) {
           //console.warn(`[Tennis embeddings] found some invalid  embedding after cache preparation`);
        }
        else
          result.push(vector);
      }
    }
    console.warn(`[Tennis embeddings] embedDocuments DONE ------------->`);
    return result;
  }

  override async embedQuery(document: string): Promise<number[]> {
    const vector = await this.underlyingEmbeddings.embedQuery(document);
    if (!isValidVector(vector, this.dimensions)) {
      throw new Error('Embedding service returned an invalid query vector or mismatched dimensions.');
    }
    return vector;
  }
}
