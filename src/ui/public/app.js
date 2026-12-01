(() => {
  var __async = (__this, __arguments, generator) => {
    return new Promise((resolve, reject) => {
      var fulfilled = (value) => {
        try {
          step(generator.next(value));
        } catch (e) {
          reject(e);
        }
      };
      var rejected = (value) => {
        try {
          step(generator.throw(value));
        } catch (e) {
          reject(e);
        }
      };
      var step = (x) => x.done ? resolve(x.value) : Promise.resolve(x.value).then(fulfilled, rejected);
      step((generator = generator.apply(__this, __arguments)).next());
    });
  };

  // ui/public/app.ts
  var answerEl = document.getElementById("answer");
  var promptEl = document.getElementById("prompt");
  var askBtn = document.getElementById("ask");
  if (!answerEl || !promptEl || !askBtn) {
    throw new Error("Required DOM elements not found");
  }
  var isLoading = false;
  function handleAsk() {
    return __async(this, null, function* () {
      if (isLoading) return;
      const prompt = promptEl.value.trim();
      if (!prompt) return;
      isLoading = true;
      askBtn.disabled = true;
      answerEl.textContent += `> ${prompt}
Thinking...
`;
      promptEl.value = "";
      try {
        const response = yield fetch("/api/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt })
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        const data = yield response.json();
        answerEl.textContent = answerEl.textContent.replace(
          /Thinking\.\.\.\n$/,
          `${data.answer}

`
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        answerEl.textContent = answerEl.textContent.replace(
          /Thinking\.\.\.\n$/,
          `Error: ${message}

`
        );
      } finally {
        isLoading = false;
        askBtn.disabled = false;
        promptEl.focus();
      }
    });
  }
  askBtn.addEventListener("click", handleAsk);
  promptEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !isLoading) {
      handleAsk();
    }
  });
})();
