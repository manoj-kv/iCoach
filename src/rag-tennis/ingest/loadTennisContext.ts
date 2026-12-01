import { DirectoryLoader } from '@langchain/classic/document_loaders/fs/directory';
import { PDFLoader } from '@langchain/community/document_loaders/fs/pdf';
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';

export async function loadTennisContext() {
  const directoryPath = 'C:\\mywork\\database\\Tennis_books';
  
  console.log('[PDF context] Loading PDF documents from the configured directory.');

  const createPdfLoader = (filePath: string) => new PDFLoader(filePath);
  const loader = new DirectoryLoader(directoryPath, {
    '.pdf': createPdfLoader,
    '.PDF': createPdfLoader,
  });
  const documents = await loader.load();

  if (documents.length === 0) {
    throw new Error(`PDF text not found in ${directoryPath}`);
  }

  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: 1000,
    chunkOverlap: 200,
  });

  const chunks = await splitter.splitDocuments(documents);
  const sourceCounts = new Map<string, number>();
  for (const chunk of chunks) {
    const source = String(chunk.metadata.source ?? 'Unknown source');
    sourceCounts.set(source, (sourceCounts.get(source) ?? 0) + 1);
  }
  console.log(`[PDF context] Prepared ${chunks.length} chunks from ${sourceCounts.size} PDF source(s).`);
  for (const [source, count] of sourceCounts) {
    console.log(`[PDF context] ${count} chunks: ${source}`);
  }
  return chunks;
}
