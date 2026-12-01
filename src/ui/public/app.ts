interface AskResponse {
  answer: string;
}

const answerEl = document.getElementById('answer') as HTMLPreElement | null;
const promptEl = document.getElementById('prompt') as HTMLInputElement | null;
const askBtn = document.getElementById('ask') as HTMLButtonElement | null;

if (!answerEl || !promptEl || !askBtn) {
  throw new Error('Required DOM elements not found');
}

let isLoading = false;

async function handleAsk(): Promise<void> {
  if (isLoading) return;

  const prompt = promptEl.value.trim();
  if (!prompt) return;

  isLoading = true;
  askBtn.disabled = true;

  // Append the prompt and thinking message
  answerEl.textContent += `> ${prompt}\nThinking...\n`;
  promptEl.value = '';

  try {
    const response = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data: AskResponse = await response.json();

    // Replace "Thinking..." with the actual answer
    answerEl.textContent = answerEl.textContent.replace(
      /Thinking\.\.\.\n$/,
      `${data.answer}\n\n`
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    answerEl.textContent = answerEl.textContent.replace(
      /Thinking\.\.\.\n$/,
      `Error: ${message}\n\n`
    );
  } finally {
    isLoading = false;
    askBtn.disabled = false;
    promptEl.focus();
  }
}

askBtn.addEventListener('click', handleAsk);
promptEl.addEventListener('keydown', (event: KeyboardEvent) => {
  if (event.key === 'Enter' && !isLoading) {
    handleAsk();
  }
});
