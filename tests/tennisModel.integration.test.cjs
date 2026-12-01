const { createRequire } = require('node:module');
const path = require('node:path');

const sourceDirectory = path.join(__dirname, '..', 'src');
const requireFromSource = createRequire(path.join(sourceDirectory, 'package.json'));
const { Agent, getGlobalDispatcher, setGlobalDispatcher } = requireFromSource('undici');
const previousDispatcher = getGlobalDispatcher();
const testDispatcher = new Agent({
  headersTimeout: 330_000,
  bodyTimeout: 660_000,
  keepAliveTimeout: 60_000,
  connections: 20,
});
setGlobalDispatcher(testDispatcher);

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { buildSync } = requireFromSource('esbuild');

test('configured tennisModel can connect to Gemini', { timeout: 150_000 }, async (context) => {
  context.after(async () => {
    setGlobalDispatcher(previousDispatcher);
    await testDispatcher.destroy();
  });

  const startedAt = Date.now();
  const log = (message) => {
    console.log(`[Gemini integration +${Date.now() - startedAt}ms] ${message}`);
  };

  process.env.DOTENV_CONFIG_PATH = path.join(sourceDirectory, '.env');
  process.env.LANGCHAIN_TRACING_V2 = 'false';
  process.env.LANGSMITH_TRACING = 'false';

  try {
    log('Starting connection test. No PDFs will be loaded or sent.');
    log(`Source directory: ${sourceDirectory}`);
    log('Undici configured: headers 330s, body 660s, keep-alive 60s, connections 20.');
    log('Compiling the model module...');
    // Compile the actual TypeScript module in memory without generating files.
    const result = buildSync({
      entryPoints: [path.join(sourceDirectory, 'rag-tennis', 'index.ts')],
      bundle: true,
      platform: 'node',
      format: 'cjs',
      packages: 'external',
      write: false,
    });
    const modelModule = { exports: {} };
    log('Loading environment configuration and initializing the model...');
    new Function('require', 'module', 'exports', result.outputFiles[0].text)(
      requireFromSource,
      modelModule,
      modelModule.exports
    );

    const { tennisModel } = modelModule.exports;
    log(`API key configured: ${Boolean(process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY)} (value hidden).`);
    log(`Model: ${tennisModel.model}`);

    const signal = AbortSignal.timeout(120_000);
    const onAbort = () => log('120-second request deadline reached; cancellation requested.');
    signal.addEventListener('abort', onAbort, { once: true });

    log('Sending a small prompt to Gemini; waiting for a response...');
    let response;
    try {
      response = await tennisModel.invoke(
        'Reply with the single word OK.',
        { signal }
      );
    } finally {
      signal.removeEventListener('abort', onAbort);
    }

    log('Response received. Checking for non-empty text...');
    assert.ok(response.text.trim(), 'Gemini must return a non-empty text answer');
    log('PASS: Gemini returned a non-empty text answer.');
  } catch (error) {
    let message = error instanceof Error ? error.message : String(error);
    for (const name of ['GOOGLE_API_KEY', 'GEMINI_API_KEY']) {
      const key = process.env[name];
      if (key) {
        message = message.split(key).join('[REDACTED]');
      }
    }
    log(`FAIL: ${message}`);
    throw new Error(message);
  }
});
