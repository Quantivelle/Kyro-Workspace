import { CONFIG } from './constants.js';
import { QuotaGuard } from './quota.js';

export const PART_PROMPT = `You are refining one slice of a larger study document. You do not see the other slices. Preserve every fact, formula, definition, example, and number in your output — do not summarize, do not omit, do not add.\n\nReturn two things:\n1. REFINED TEXT: the slice, cleaned, in Markdown.\n2. METADATA CARD (3 lines, JSON):\n{"part":<n>,"headings":[...],"key_formulas":[...],"summary":"<1 sentence>"}\n\nSlice:\n<<<SLICE>>>`;

export async function dispatch({ store, providers, keys = {}, models = {}, now = () => Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms)), quota = new QuotaGuard(store), onProgress = () => {}, signal } = {}) {
  const all = await store.getAllParts();
  const queue = all.filter(p => p.status === 'unprocessed' || p.status === 'failed' && (p.attempts || 0) < 3).sort((a,b) => a.index-b.index);
  const assigned = Object.fromEntries(['openrouter','groq','gemini'].map(p => [p, queue.filter(x => x.provider === p)]));
  const results = [];
  const runProvider = async original => {
    let lastCall = 0;
    while (assigned[original].length) {
      if (signal?.aborted) throw signal.reason || new DOMException('Aborted','AbortError');
      let part = assigned[original].shift(), provider = original;
      const guard = await quota.beforeCall(provider, part.tokenEstimate || 0);
      if (!guard.allowed) provider = guard.provider;
      const started = now(), wait = CONFIG.STAGGER_MS[original] - (started - lastCall);
      if (lastCall && wait > 0) await sleep(wait);
      let success = false, error;
      for (let attempt = Math.max(0, part.attempts || 0); attempt < 3; attempt++) {
        try {
          const messages = [{ role: 'user', content: PART_PROMPT.replace('<<<SLICE>>>', part.text) }];
          console.assert(messages.length <= 2, 'Pipeline request must be stateless');
          const response = await providers[provider](messages, { key: keys[provider], model: models[provider], part, signal });
          const parsed = extractResult(response);
          await quota.record(provider, part.tokenEstimate || 0);
          await store.replacePart(part.index, { status: 'processed', processedText: parsed.text, metadataCard: parsed.card, attempts: attempt + 1, lastError: null });
          results.push({ index: part.index, status: 'processed', provider }); onProgress({ index: part.index, status: 'processed' }); success = true; break;
        } catch (e) {
          error = e;
          if (e?.isDailyLimit && provider === 'openrouter') { assigned.openrouter = []; for (const p of all) if (p.provider === 'openrouter' && p.index > part.index) await store.replacePart(p.index, { provider: 'gemini' }); }
          if (attempt < 2 && isRetryable(e)) await sleep(2000 * (2 ** attempt)); else break;
        }
      }
      lastCall = now();
      if (!success) { await store.replacePart(part.index, { status: 'failed', attempts: Math.min(3, (part.attempts || 0) + 3), lastError: safeError(error) }); results.push({ index: part.index, status: 'failed', error: safeError(error) }); onProgress({ index: part.index, status: 'failed' }); }
    }
    if (assigned[original].length === 0) console.info(`provider exhausted: ${original}`);
  };
  await Promise.all(['openrouter','groq','gemini'].filter(p => assigned[p].length).map(runProvider));
  await awaitQuotaRecovery(providers, { keys, models, sleep, signal });
  return results.sort((a,b) => a.index-b.index);
}
export async function awaitQuotaRecovery(providers, { keys = {}, models = {}, sleep = ms => new Promise(r => setTimeout(r, ms)), signal, maxPolls = 0 } = {}) {
  // Providers may expose their last rate-limit state; absent headers mean no known block.
  let polls = 0;
  while (['openrouter','groq','gemini'].some(p => providers[p]?.rateLimitState?.retryAfter > Date.now())) {
    if (signal?.aborted) throw signal.reason;
    if (maxPolls && ++polls >= maxPolls) return;
    await sleep(1000);
  }
}
function extractResult(raw) {
  const text = typeof raw === 'string' ? raw : raw?.choices?.[0]?.message?.content || raw?.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '';
  const match = text.match(/\{\s*"part"\s*:[\s\S]*?\}/);
  let card = { headings: [], key_formulas: [], summary: '' };
  if (match) { try { card = JSON.parse(match[0]); } catch {} }
  const refined = text.replace(/METADATA CARD[\s\S]*$/i, '').replace(/^\s*REFINED TEXT\s*:?/i, '').trim();
  return { text: refined || text, card };
}
function isRetryable(e) { return !e?.status || e.status === 429 || e.status >= 500; }
function safeError(e) { return String(e?.message || 'Provider request failed').slice(0, 300); }
