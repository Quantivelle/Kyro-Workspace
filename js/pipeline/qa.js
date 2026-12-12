import { estimateTokens } from './splitter.js';

export async function answerQuestion({ question, parts, provider = 'gemini', providers, key, model, contextLimit = 12000, outputReserve = 1000, minParts = 3, maxParts = 8, providerFallbacks = [], mode = 'whole-document', partIndex, onSource = () => {} } = {}) {
  const available = (parts || []).filter(p => p.status === 'processed' && p.processedText);
  if (mode === 'specific-part') {
    const selected = available.find(p => p.index === partIndex);
    if (!selected) throw new Error(`Processed part ${partIndex} is unavailable.`);
    return call(providers, provider, [{ role: 'user', content: `Answer only from this part. If the answer is not present, say so.\n\n${selected.processedText}\n\nQuestion: ${question}` }], { key, model, sources: [selected.index] }, onSource);
  }
  if (mode === 'quiz' || mode === 'flashcards') throw new Error('Quiz and flashcard generation must use runScopePipeline() before generation.');
  const combined = available.map(p => `PART ${p.index + 1}\n${p.processedText}`).join('\n\n');
  const wholePrompt = `${combined}\n\nQuestion: ${question}`;
  if (estimateTokens(wholePrompt) <= contextLimit) return call(providers, provider, [{ role: 'user', content: `Answer using all provided study material.\n\n${wholePrompt}` }], { key, model, sources: available.map(p => p.index) }, onSource);
  const selected = retrieve(question, available, { contextLimit, outputReserve, minParts, maxParts });
  const sourceNumbers = selected.map(p => p.index + 1);
  const prompt = `Answer the question using only the most relevant excerpts below. State uncertainty if information is missing.\n\n${selected.map(p => `PART ${p.index + 1}\n${p.processedText}`).join('\n\n')}\n\nQuestion: ${question}`;
  let result, usedProvider = provider;
  try { result = await call(providers, usedProvider, [{ role: 'user', content: prompt }], { key, model, sources: selected.map(p => p.index), retrieval: true }, onSource); }
  catch (error) { let recovered = false; for (const fallback of providerFallbacks) { try { usedProvider = fallback.provider || fallback; result = await call(providers, usedProvider, [{ role: 'user', content: prompt }], { key: fallback.key || key, model: fallback.model, sources: selected.map(p => p.index), retrieval: true }, onSource); recovered = true; break; } catch {} } if (!recovered) throw error; }
  const answer = result?.choices?.[0]?.message?.content || result?.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || String(result ?? '');
  const tooLarge = selected.length === 1 && estimateTokens(selected[0].processedText || '') + estimateTokens(question) + outputReserve > contextLimit;
  const sourceNote = tooLarge ? `Answered from Part ${sourceNumbers[0]} only — content exceeds available context; ask a narrower question for more.` : `Answered from Parts ${sourceNumbers.join(', ')} (most relevant).`;
  return { ...asObject(result), answer: `${sourceNote}\n\n${answer}`, sources: sourceNumbers, retrieval: true, provider: usedProvider };
}

/** MCQ/quiz/flashcards must start with the exact same splitter + dispatcher path. */
export async function generateStudySet({ scope, tokenCount, split, store, dispatch, generate, kind = 'quiz', pipelineOptions = {} } = {}) {
  if (typeof split !== 'function' || typeof dispatch !== 'function' || typeof generate !== 'function') throw new TypeError('split, dispatch, and generate functions are required.');
  const parts = split(scope, tokenCount);
  await store.putParts(parts);
  await dispatch(pipelineOptions);
  const processed = await store.getAllParts();
  return generate({ kind, parts: processed.filter(p => p.status === 'processed') });
}

export function retrieve(question, parts, { contextLimit = 12000, outputReserve = 1000, minParts = 3, maxParts = 8 } = {}) {
  const terms = tokenize(question);
  const docs = parts.map(part => ({ part, terms: tokenize(part.processedText || '') }));
  const df = new Map();
  for (const term of new Set(terms)) df.set(term, docs.reduce((n, d) => n + (d.terms.includes(term) ? 1 : 0), 0));
  const scored = docs.map(({ part, terms: doc }) => {
    const frequencies = new Map(); for (const term of doc) frequencies.set(term, (frequencies.get(term) || 0) + 1);
    const score = terms.reduce((sum, term) => {
      const tf = frequencies.get(term) || 0, n = docs.length, docFreq = df.get(term) || 0;
      return sum + (tf ? (tf / (tf + 1.2)) * Math.log(1 + (n - docFreq + 0.5) / (docFreq + 0.5)) : 0);
    }, 0);
    return { part, score, tokens: estimateTokens(part.processedText || '') };
  }).sort((a, b) => b.score - a.score || a.part.index - b.part.index);
  const average = docs.length ? docs.reduce((sum, d) => sum + (d.part.tokenEstimate || estimateTokens(d.part.processedText || '')), 0) / docs.length : 0;
  const available = Math.max(0, contextLimit - estimateTokens(question) - outputReserve - 40);
  const dynamicK = average ? Math.floor(available / average) : maxParts;
  const cap = Math.min(docs.length, Math.max(minParts, Math.min(maxParts, dynamicK)));
  const selected = []; let used = estimateTokens(question) + 40;
  for (const item of scored) {
    if (selected.length >= cap) break;
    if (selected.length >= minParts && used + item.tokens > contextLimit) continue;
    if (used + item.tokens + outputReserve <= contextLimit) { selected.push(item.part); used += item.tokens; }
  }
  if (!selected.length && scored.length) selected.push(scored[0].part);
  return selected.sort((a, b) => a.index - b.index);
}

async function call(providers, provider, messages, options, onSource) {
  const fn = providers?.[provider]; if (typeof fn !== 'function') throw new Error(`No ${provider} provider configured.`);
  const response = await fn(messages, options); onSource(options.sources || []); return response;
}
function asObject(value) { return value && typeof value === 'object' ? value : {}; }
function tokenize(text) { return String(text).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []; }
