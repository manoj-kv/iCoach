const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');
const { test } = require('node:test');

const sourceDirectory = path.join(__dirname, '..', 'src');
const requireFromSource = createRequire(path.join(sourceDirectory, 'package.json'));
const { buildSync } = requireFromSource('esbuild');
const { InMemoryStore } = requireFromSource('@langchain/core/stores');
const { CacheBackedEmbeddings } = requireFromSource('@langchain/classic/embeddings/cache_backed');

function createQuery(loadDocuments, options = {}) {
  const byteStore = options.byteStore ?? new InMemoryStore();
  const embeddingCalls = [];
  const queryCalls = [];
  const prompts = [];
  const mocks = {
    'dotenv/config': {},
    '@langchain/core/embeddings': requireFromSource('@langchain/core/embeddings'),
    '@langchain/classic/vectorstores/memory': requireFromSource('@langchain/classic/vectorstores/memory'),
    '@langchain/classic/embeddings/cache_backed': { CacheBackedEmbeddings },
    '@langchain/classic/storage/file_system': {
      LocalFileStore: class { constructor() { return byteStore; } },
    },
    '@langchain/google-genai': {
      ChatGoogleGenerativeAI: class {
        model = 'test-model';
        async invoke(prompt) { prompts.push(prompt); return { text: 'answer' }; }
      },
    },
    '@google/generative-ai': {
      GoogleGenerativeAI: class {
        getGenerativeModel() {
          return {
            async batchEmbedContents({ requests }) {
              const texts = requests.map((request) => request.content.parts[0].text);
              embeddingCalls.push(texts);
              const vectors = options.embedDocuments
                ? await options.embedDocuments(texts) : texts.map(() => [1, 0]);
              return { embeddings: vectors.map((values) => ({ values })) };
            },
            async embedContent(question) {
              queryCalls.push(question);
              const values = options.embedQuery ? await options.embedQuery(question) : [1, 0];
              return { embedding: { values } };
            },
          };
        }
      },
    },
    '@langchain/classic/document_loaders/fs/directory': {
      DirectoryLoader: class {
        constructor(directoryPath, loaders) { this.load = () => loadDocuments(loaders); }
      },
    },
    '@langchain/community/document_loaders/fs/pdf': { PDFLoader: class {} },
    '@langchain/textsplitters': {
      RecursiveCharacterTextSplitter: class {
        async splitDocuments(documents) { return documents; }
      },
    },
  };
  const result = buildSync({
    entryPoints: [path.join(sourceDirectory, 'rag-tennis', 'query', 'answerTennisQuestion.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    write: false,
  });
  const modelModule = { exports: {} };
  new Function('require', 'module', 'exports', result.outputFiles[0].text)(
    (name) => {
      assert.ok(Object.hasOwn(mocks, name), `Unexpected dependency: ${name}`);
      return mocks[name];
    },
    modelModule, modelModule.exports
  );
  return {
    async answerQuestion(question) {
      // The SDK is mocked; no real key or network request is used.
      const previousKey = process.env.GOOGLE_API_KEY;
      process.env.GOOGLE_API_KEY = 'test-key';
      try {
        return await modelModule.exports.answerTennisQuestion(question);
      } finally {
        if (previousKey === undefined) delete process.env.GOOGLE_API_KEY;
        else process.env.GOOGLE_API_KEY = previousKey;
      }
    },
    byteStore, embeddingCalls, queryCalls, prompts,
  };
}

function doc(pageContent, source = 'first.pdf', pageNumber = 1) {
  return { pageContent, metadata: { source, loc: { pageNumber } } };
}

test('registers lowercase and uppercase PDF loaders', async () => {
  const { answerQuestion } = createQuery(async (loaders) => {
    assert.ok(loaders['.pdf']('one.pdf'));
    assert.ok(loaders['.PDF']('two.PDF'));
    return [doc('serve')];
  });
  assert.equal(await answerQuestion('serve'), 'answer');
});

test('ranks later PDFs with finite scores, reuses context, and embeds each question once', async (context) => {
  const logs = [];
  context.mock.method(console, 'log', (message) => logs.push(message));
  let loads = 0;
  const query = createQuery(async () => {
    loads++;
    return [
      ...Array.from({ length: 10 }, (_, index) => doc(`introduction ${index}`)),
      doc('volley footwork', 'second.PDF', 7),
    ];
  }, {
    embedDocuments: (texts) => texts.map((text) => text.includes('volley') ? [0, 1] : [1, 0]),
    embedQuery: (question) => question === 'volley' ? [0, 1] : [1, 0],
  });
  assert.equal(await query.answerQuestion('volley'), 'answer');
  assert.equal(await query.answerQuestion('introduction'), 'answer');
  assert.equal(loads, 1);
  assert.equal(query.embeddingCalls.length, 1);
  assert.deepEqual(query.queryCalls, ['volley', 'introduction']);
  assert.match(query.prompts[0][1][1], /\[1\] \(second.PDF, p. 7\)\nvolley footwork/);
  assert.match(query.prompts[1][1][1], /\[1\] \(first.pdf, p. 1\)\nintroduction/);
  assert.equal((query.prompts[0][1][1].match(/\[\d+\]/g) || []).length, 4);
  const scores = logs.filter((line) => line.startsWith('score='));
  assert.ok(scores.length > 0);
  assert.ok(scores.every((line) => Number.isFinite(Number(line.match(/^score=(\S+)/)[1]))));
  assert.ok(logs.some((line) => line.includes('10 chunks: first.pdf')));
  assert.ok(logs.some((line) => line.includes('1 chunks: second.PDF')));
});

test('repairs invalid cached embeddings without re-embedding valid entries', async () => {
  const byteStore = new InMemoryStore();
  const seeder = CacheBackedEmbeddings.fromBytesStore({
    embedDocuments: async () => [[], [0, 0], [1, 0]],
    embedQuery: async () => [1, 0],
  }, byteStore, { namespace: 'gemini-embedding-001' });
  await seeder.embedDocuments(['broken', 'zero', 'valid']);
  const query = createQuery(async () => [doc('broken'), doc('zero'), doc('valid')], { byteStore });
  assert.equal(await query.answerQuestion('serve'), 'answer');
  assert.deepEqual(query.embeddingCalls, [['broken', 'zero']]);
  assert.deepEqual(await seeder.embedDocuments(['broken', 'zero', 'valid']), [[1, 0], [1, 0], [1, 0]]);
});

test('invalid service vectors fail before caching or invoking the answer model and can be retried', async () => {
  for (const invalid of [[], [0, 0], [NaN, 1], [Infinity, 1], [1, 0, 0]]) {
    let failed = false;
    const query = createQuery(async () => [doc('one'), doc('two')], {
      embedDocuments: () => {
        if (!failed) { failed = true; return [[1, 0], invalid]; }
        return [[1, 0], [0, 1]];
      },
    });
    await assert.rejects(query.answerQuestion('serve'), /invalid document vector/);
    assert.equal(query.prompts.length, 0);
    assert.equal(await query.answerQuestion('serve'), 'answer');
    assert.deepEqual(query.embeddingCalls, [['one', 'two'], ['one', 'two']]);
  }
});

test('rejects missing document vectors and invalid query vectors', async () => {
  const missing = createQuery(async () => [doc('serve')], { embedDocuments: () => [] });
  await assert.rejects(missing.answerQuestion('serve'), /wrong number/);
  for (const vector of [[], [0, 0], [NaN, 1], [1, 0, 0]]) {
    const query = createQuery(async () => [doc('serve')], { embedQuery: () => vector });
    await assert.rejects(query.answerQuestion('serve'), /invalid query vector/);
    assert.equal(query.prompts.length, 0);
  }
});

test('preserves the original embedding API error and does not cache failed batches', async () => {
  const apiError = Object.assign(new Error('Embedding API: permission denied for this model'), { status: 403 });
  const query = createQuery(async () => [doc('serve')], {
    embedDocuments: () => { throw apiError; },
  });
  await assert.rejects(query.answerQuestion('serve'), (error) => error === apiError);
  assert.equal(query.prompts.length, 0);
  const keys = [];
  for await (const key of query.byteStore.yieldKeys()) keys.push(key);
  assert.deepEqual(keys, []);
});

test('embeds document batches sequentially and caches completed batches', async () => {
  let active = 0;
  const query = createQuery(
    async () => Array.from({ length: 205 }, (_, index) => doc(`chunk ${index}`)),
    {
      embedDocuments: async (texts) => {
        assert.equal(++active, 1);
        await new Promise((resolve) => setImmediate(resolve));
        active--;
        return texts.map(() => [1, 0]);
      },
    }
  );
  assert.equal(await query.answerQuestion('serve'), 'answer');
  assert.deepEqual(query.embeddingCalls.map((batch) => batch.length), [100, 100, 5]);
});

test('retries PDF loading after a failure', async () => {
  let loads = 0;
  const { answerQuestion } = createQuery(async () => {
    if (++loads === 1) throw new Error('PDF loading failed');
    return [doc('serve')];
  });
  await assert.rejects(answerQuestion('serve'), /PDF loading failed/);
  assert.equal(await answerQuestion('serve'), 'answer');
  assert.equal(loads, 2);
});
