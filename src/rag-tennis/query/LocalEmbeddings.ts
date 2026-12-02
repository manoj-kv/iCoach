import { Embeddings } from '@langchain/core/embeddings';
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Local embeddings using Python HuggingFaceEmbeddings.
 * Uses the Python venv from C:\mywork\venv
 */
export class LocalEmbeddings extends Embeddings {
  readonly model = 'all-MiniLM-L6-v2';
  private pythonScriptPath: string;
  private pythonExecutable: string;

  constructor() {
    super({});
    // Use absolute path - esbuild bundling can change __dirname
    this.pythonScriptPath = 'C:\\mywork\\smart_calculator\\src\\rag-tennis\\embeddings_server.py';
    this.pythonExecutable = 'C:\\mywork\\venv\\Scripts\\python.exe';
    console.log(`[LocalEmbeddings] Python: ${this.pythonExecutable}`);
    console.log(`[LocalEmbeddings] Script: ${this.pythonScriptPath}`);
  }

  private runPythonEmbedding(texts: string[], isQuery: boolean = false): Promise<number[][]> {
    return new Promise((resolve, reject) => {
      try {
        const args = [this.pythonScriptPath];
        if (isQuery) args.push('--query');
        
        console.log(`[LocalEmbeddings] Starting Python for ${texts.length} texts`);
        
        const python = spawn(this.pythonExecutable, args, {
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        
        let stdout = '';
        let stderr = '';
        let hasError = false;

        python.stdout?.on('data', (data) => {
          stdout += data.toString();
        });

        python.stderr?.on('data', (data) => {
          const msg = data.toString();
          stderr += msg;
          console.log(`[Python] ${msg}`);
        });

        python.on('error', (error) => {
          hasError = true;
          console.error('[LocalEmbeddings] Process error:', error);
          reject(new Error(`Failed to spawn Python: ${error.message}`));
        });

        python.on('close', (code) => {
          if (hasError) return;
          
          if (code !== 0) {
            console.error('[LocalEmbeddings] Python exit code:', code);
            reject(new Error(`Python failed: ${stderr}`));
            return;
          }

          try {
            const result = JSON.parse(stdout);
            
            // Validate result
            if (!Array.isArray(result) || result.length === 0) {
              throw new Error(`Invalid result format: ${stdout.substring(0, 100)}`);
            }
            
            // Log first vector for debugging
            const firstVec = result[0];
            console.log(`[LocalEmbeddings] First vector: ${Array.isArray(firstVec) ? firstVec.length + ' dims' : 'invalid'}`);
            if (Array.isArray(firstVec)) {
              const nonZeroCount = firstVec.filter(v => v !== 0).length;
              console.log(`[LocalEmbeddings] Non-zero values: ${nonZeroCount}/${firstVec.length}`);
            }
            
            resolve(result);
          } catch (error) {
            reject(new Error(`JSON parse error: ${error}\nStdout: ${stdout.substring(0, 200)}`));
          }
        });

        const inputJson = JSON.stringify(texts);
        console.log(`[LocalEmbeddings] Sending ${texts.length} texts (${inputJson.length} bytes)`);
        
        python.stdin?.write(inputJson, 'utf8', (err) => {
          if (err) console.error('[LocalEmbeddings] Write error:', err);
        });
        
        python.stdin?.end();
      } catch (error) {
        reject(new Error(`Setup error: ${error}`));
      }
    });
  }

  override async embedDocuments(documents: string[]): Promise<number[][]> {
    console.log(`[LocalEmbeddings] Embedding ${documents.length} documents`);
    
    const cleanedDocs = documents.map((doc, idx) => {
      if (typeof doc !== 'string') {
        console.warn(`[LocalEmbeddings] Converting non-string at index ${idx}`);
        return String(doc);
      }
      return doc.replace(/\n/g, ' ').trim();
    });

    // Send in smaller batches to avoid memory issues
    const batchSize = 10;
    const allVectors: number[][] = [];
    
      for (let i = 0; i < cleanedDocs.length; i += batchSize) {
    const batch = cleanedDocs.slice(i, i + batchSize);
    const batchNum = Math.floor(i / batchSize) + 1;
    const totalBatches = Math.ceil(cleanedDocs.length / batchSize);
        
    console.log(`[LocalEmbeddings] Batch ${batchNum}/${totalBatches} (${batch.length} docs)`);
        
    try {
      const vectors = await this.runPythonEmbedding(batch, false);
      
      // Check for placeholder vectors (small non-zero values)
      const placeholders = vectors.filter(v => v && v[0] === 0.1).length;
      if (placeholders > 0) {
        console.warn(`[LocalEmbeddings] Batch has ${placeholders} placeholder vectors`);
      }
          
      allVectors.push(...vectors);
      console.log(`[LocalEmbeddings] Batch complete. Total: ${allVectors.length}/${cleanedDocs.length}`);
    } catch (error) {
      console.error(`[LocalEmbeddings] Batch error:`, error);
      throw error;
    }
      }
    
    console.log(`[LocalEmbeddings] Completed ${allVectors.length} embeddings`);
    return allVectors;
  }

  override async embedQuery(query: string): Promise<number[]> {
    if (typeof query !== 'string') {
      query = String(query);
    }

    const cleanText = query.replace(/\n/g, ' ').trim();
    
    try {
      const result = await this.runPythonEmbedding([cleanText], true);
      return result[0];
    } catch (error) {
      console.error('[LocalEmbeddings] Error:', error);
      throw error;
    }
  }
}




