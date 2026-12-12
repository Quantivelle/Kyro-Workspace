import { CONFIG } from './constants.js';
import { isGroqReduced } from './router.js';
import { estimateTokens } from './splitter.js';

/** Runs boundary repair, deterministic assembly, then a compact metadata index. */
export async function merge({ parts: inputParts, store, providers, keys = {}, models = {}, now = new Date(), onSeam = () => {}, onMasterIndex = () => {}, maxIndexTokens = 1700 } = {}) {
  const parts = (inputParts || await store?.getAllParts?.() || []).slice().sort((a, b) => a.index - b.index);
  if (!parts.length) throw new Error('There are no pipeline parts to merge.');

  // 4A: smooth every adjacent boundary once, retaining each response beside its left part.
  const reduced = isGroqReduced(now);
  const seamProvider = reduced ? 'gemini' : 'groq';
  const skippedSeams = [];
  for (let i = 0; i < parts.length - 1; i++) {
    if (parts[i].status === 'failed' || parts[i + 1].status === 'failed') { skippedSeams.push(i); parts[i].smoothedSeam = ''; continue; }
    const left = parts[i].processedText || '', right = parts[i + 1].processedText || '';
    const seam = `${lastWords(left, CONFIG.SEAM_WORDS)}\n${firstWords(right, CONFIG.SEAM_WORDS)}`.trim();
    if (seam) {
      const messages = [{ role: 'user', content: `Merge this overlapping boundary into one seamless transition. Keep 100% of facts, formulas, and definitions from both sides — delete only exact duplicate sentences caused by the overlap. Return only the merged text.\n\n${seam}` }];
      const response = await callProvider(providers, seamProvider, messages, { key: keys[seamProvider], model: models[seamProvider], stage: 'seam', part: i });
      parts[i].smoothedSeam = responseText(response).trim() || seam;
    } else parts[i].smoothedSeam = '';
    await store?.replacePart?.(parts[i].index, { smoothedSeam: parts[i].smoothedSeam });
    onSeam({ index: i, total: parts.length - 1 });
  }

  // 4B: remove repeated overlap prefix from each later part; keep its unique middle verbatim.
  const sections = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.status === 'failed') {
      sections.push(`<!-- PART ${part.index + 1} FAILED — retry available -->`);
    } else {
      const full = part.processedText || '';
      const overlap = i > 0 ? part.overlapTail || '' : '';
      const uniqueBody = overlap ? removeLeadingOverlap(full, overlap) : full;
      sections.push(uniqueBody);
      if (i < parts.length - 1 && part.smoothedSeam) sections.push(part.smoothedSeam);
    }
  }
  const stitched = sections.join('\n\n');

  // 4C: exactly one bounded call over metadata cards only.
  const cards = parts.map(p => p.metadataCard || { part: p.index, headings: [], key_formulas: [], summary: '' });
  const cardsJson = JSON.stringify(cards);
  if (estimateTokens(cardsJson) > maxIndexTokens) throw new Error('Metadata cards exceed the master-index token budget.');
  const indexMessages = [{ role: 'user', content: `Given these part cards, write a Master Introduction, a Master Table of Contents, and a cross-topic link map (e.g., "see Part 2 for the formula used in Part 11"). Keep it under 400 words. Return Markdown.\n\n${cardsJson}` }];
  const indexProvider = providers?.gemini ? 'gemini' : 'openrouter';
  const indexResult = await callProvider(providers, indexProvider, indexMessages, { key: keys[indexProvider], model: models[indexProvider], stage: 'master-index' });
  const masterIndex = responseText(indexResult).trim();
  onMasterIndex({ provider: indexProvider, tokenEstimate: estimateTokens(cardsJson) });
  const failedParts = parts.filter(p => p.status === 'failed').map(p => p.index);
  const failedSummary = failedParts.length ? `\n\n## Parts needing retry\n\n${failedParts.map(i => `- Part ${i + 1}: Re-run with a valid key to fill.`).join('\n')}` : '';
  const markdown = `${masterIndex}${failedSummary}\n\n${stitched}`;
  const metadata = { parts: cards, masterIndex, failedParts };
  return { markdown, metadata, json: JSON.stringify(metadata, null, 2), parts, skippedSeams };
}

async function callProvider(providers, name, messages, options) {
  const fn = providers?.[name];
  if (typeof fn !== 'function') throw new Error(`No ${name} provider configured for ${options.stage}.`);
  return fn(messages, options);
}
function responseText(response) {
  if (typeof response === 'string') return response;
  return response?.choices?.[0]?.message?.content || response?.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '';
}
function firstWords(text, n) { return (text.match(/\S+/g) || []).slice(0, n).join(' '); }
function lastWords(text, n) { return (text.match(/\S+/g) || []).slice(-n).join(' '); }
function removeLeadingOverlap(text, overlap) {
  const source = text.trimStart(), repeated = overlap.trim();
  if (source.startsWith(repeated)) return source.slice(repeated.length).replace(/^\s+/, '');
  // When the model has lightly edited the repeated prefix, trim only the estimated prefix length.
  const targetWords = (repeated.match(/\S+/g) || []).length;
  const words = [...source.matchAll(/\S+/g)];
  if (!targetWords || !words[targetWords - 1]) return source;
  return source.slice(words[targetWords - 1].index + words[targetWords - 1][0].length).replace(/^\s+/, '');
}
