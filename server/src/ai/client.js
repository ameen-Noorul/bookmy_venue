const { GoogleGenAI } = require('@google/genai');

if (!process.env.GEMINI_API_KEY) console.warn('[ai] GEMINI_API_KEY is not set');

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const MODEL = process.env.AI_MODEL || 'gemini-3.5-flash-lite';
const TIMEOUT_MS = 25000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Retries 429/503 with backoff; every attempt has a hard timeout so nothing hangs forever.
async function generate(params, tries = 3) {
  let wait = 1500;
  for (let i = 0; ; i++) {
    const started = Date.now();
    try {
      const res = await ai.models.generateContent({
        ...params,
        config: { ...params.config, httpOptions: { timeout: TIMEOUT_MS } },
      });
      console.log(`[ai] ${params.model} ok in ${Date.now() - started}ms`);
      return res;
    } catch (e) {
      const timedOut = e.name === 'AbortError' || /timeout|timed out|aborted/i.test(String(e.message));
      console.warn(`[ai] attempt ${i + 1} failed after ${Date.now() - started}ms: ${e.status || ''} ${String(e.message).slice(0, 120)}`);
      if (timedOut) { e.name = 'ApiError'; e.status = 504; throw e; }
      const retryable = e.status === 429 || e.status === 503;
      if (!retryable || i >= tries - 1) throw e;
      await sleep(wait + Math.random() * 500);
      wait *= 2;
    }
  }
}

// Our tool schemas are plain JSON Schema (lowercase types); Gemini wants uppercase types.
function toGeminiSchema(s) {
  if (Array.isArray(s)) return s.map(toGeminiSchema);
  if (s && typeof s === 'object') {
    return Object.fromEntries(Object.entries(s).map(([k, v]) =>
      [k, k === 'type' && typeof v === 'string' ? v.toUpperCase() : toGeminiSchema(v)]));
  }
  return s;
}

const toDeclarations = (tools) =>
  tools.map((t) => ({ name: t.name, description: t.description, parameters: toGeminiSchema(t.input_schema) }));

module.exports = { generate, MODEL, toDeclarations };