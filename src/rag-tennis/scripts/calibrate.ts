import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prepareContext } from "../index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ⚠️ EDIT THIS SECTION — your questions
const QUESTIONS: { q: string; answerable: boolean }[] = [
  // ---- ANSWERABLE (pick from your PDFs) ----
  { q: "how many types of stretches are there", answerable: true },
  { q: "how to improve backhand in tennis", answerable: true },
  { q: "why does singles strategy matter", answerable: true },
  { q: "what is footwork in tennis", answerable: true },
  { q: "how to hit a topspin serve", answerable: true },
  { q: "what grip is recommended for a serve", answerable: true },
  { q: "how to improve my forehand", answerable: true },
  { q: "what are the key tennis techniques", answerable: true },

  // ---- UNANSWERABLE (not in your PDFs) ----
  { q: "who won AO 2025", answerable: false },
  { q: "who won Wimbledon 2024", answerable: false },
  { q: "what is the best racket brand", answerable: false },
  { q: "how much does a tennis coach cost", answerable: false },
  { q: "what is Djokovic's ranking", answerable: false },
];

// Determine embedding model based on environment variable (local by default)
const USE_LOCAL_EMBEDDINGS = process.env.USE_LOCAL_EMBEDDINGS?.toLowerCase() !== 'false';
const EMBEDDING_MODEL = USE_LOCAL_EMBEDDINGS ? "all-MiniLM-L6-v2" : "gemini-embedding-001";

// ---------- run calibration ----------
const vectorStore = await prepareContext();
const rows: { q: string; answerable: boolean; top: number; allScores: number[] }[] = [];

console.log("score   label            question");
console.log("-----   --------------   --------");
for (const { q, answerable } of QUESTIONS) {
  const scored = await vectorStore.similaritySearchWithScore(q, 5);
  const top = scored[0][1];
  const allScores = scored.map(([, score]) => score);
  
  rows.push({ q, answerable, top, allScores });
  console.log(`${top.toFixed(3)}   ${answerable ? "✅ answerable  " : "❌ unanswerable"}   ${q}`);
  
  // Log all retrieved documents with scores
  console.log(`  └─ Top matches:`);
  for (let i = 0; i < scored.length; i++) {
    const [doc, score] = scored[i];
    const preview = doc.pageContent.substring(0, 80).replace(/\n/g, ' ');
    console.log(`     [${i + 1}] ${score.toFixed(3)} - ${preview}...`);
  }
  console.log('');
}

const answerable   = rows.filter(r => r.answerable).map(r => r.top);
const unanswerable = rows.filter(r => !r.answerable).map(r => r.top);

const minAnswerable    = Math.min(...answerable);
const maxUnanswerable  = Math.max(...unanswerable);
const gap              = minAnswerable - maxUnanswerable;
const threshold        = (minAnswerable + maxUnanswerable) / 2;

console.log("\n--- summary ---");
console.log(`Answerable floor:     ${minAnswerable.toFixed(3)}`);
console.log(`Unanswerable ceiling: ${maxUnanswerable.toFixed(3)}`);
console.log(`Gap:                  ${gap.toFixed(3)}`);
console.log(`Suggested threshold:  ${threshold.toFixed(3)}`);

if (gap <= 0.05) {
  console.warn("\n Overlap detected (gap ≤ 0.05). Score alone may not separate");
  console.warn("   answerable from unanswerable. You will need the LLM-judge gate.");
}

// ---------- write config ----------
const configPath = path.join(__dirname, "..", "threshold.json");
const reportPath = path.join(__dirname, "..", "calibration-report.json");

const config = {
  threshold: Number(threshold.toFixed(3)),
  embeddingModel: EMBEDDING_MODEL,
  calibratedAt: new Date().toISOString(),
  gap: {
    answerableFloor: Number(minAnswerable.toFixed(3)),
    unanswerableCeiling: Number(maxUnanswerable.toFixed(3)),
    margin: Number(gap.toFixed(3)),
  },
  sampleSize: { answerable: answerable.length, unanswerable: unanswerable.length },
  notes: gap <= 0.05
    ? "Overlap detected — LLM judge required as second gate."
    : "Clean separation — score gate sufficient.",
};

// Save detailed report with all scores
const report = {
  ...config,
  allQueries: rows.map(r => ({
    question: r.q,
    answerable: r.answerable,
    topScore: Number(r.top.toFixed(3)),
    allScores: r.allScores.map(s => Number(s.toFixed(3))),
  })),
};

fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n");
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
console.log(`\n✅ Wrote ${configPath} (threshold=${config.threshold})`);
console.log(`✅ Wrote ${reportPath} (detailed scores)`);
