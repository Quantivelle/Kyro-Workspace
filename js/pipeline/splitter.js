import { CONFIG } from './constants.js';
import { getProviderForSlot } from './router.js';

export function estimateTokens(text) { return Math.ceil(String(text).length / 4); }
export function split(content, tokenCount = estimateTokens(content), { now = new Date(), storage, logger = console } = {}) {
  const text = String(content ?? '');
  if (!text.trim()) return [];
  const reduced = (() => { try { return storage?.getItem(CONFIG.GROQ_REDUCED_MANUAL_KEY) === '1'; } catch { return false; } })() || new Date(now) >= new Date(CONFIG.GROQ_REDUCED_ACTIVATION_ISO);
  const providers = Array.from({ length: CONFIG.TOTAL_PARTS_CAP }, (_, i) => getProviderForSlot(i, now, storage));
  const smallestBudget = providers.includes('groq') ? CONFIG.GROQ_MAX_PART_TOKENS : CONFIG.GEMINI_MAX_PART_TOKENS;
  const count = Math.max(1, Math.min(CONFIG.TOTAL_PARTS_CAP, Math.ceil(Math.max(1, Number(tokenCount) || estimateTokens(text)) / smallestBudget)));
  const chunks = splitByParagraphs(text, count);
  const parts = chunks.map((chunk, index) => {
    let provider = providers[index];
    const tokenEstimate = estimateTokens(chunk);
    if (provider === 'groq' && tokenEstimate > CONFIG.GROQ_MAX_PART_TOKENS) { logger?.info?.(`Part ${index} reassigned from Groq to Gemini (estimated ${tokenEstimate} tokens).`); provider = 'gemini'; }
    const overlapTail = index ? trailingWords(chunks[index - 1], Math.max(1, Math.ceil(wordCount(chunks[index - 1]) * CONFIG.OVERLAP_RATIO))) : '';
    return { index, provider, text: overlapTail ? `${overlapTail}\n${chunk}` : chunk, tokenEstimate: tokenEstimate + estimateTokens(overlapTail), overlapTail, status: 'unprocessed', attempts: 0 };
  });
  return parts;
}
function splitByParagraphs(text, n) {
  if (n === 1) return [text];
  const paragraphs = text.split(/(\n\s*\n)/);
  const total = estimateTokens(text), target = total / n, chunks = [];
  let current = '', weight = 0;
  for (const segment of paragraphs) {
    const w = estimateTokens(segment);
    if (chunks.length < n - 1 && current && weight + w > target && /\n\s*\n/.test(segment)) { chunks.push(current); current = ''; weight = 0; }
    current += segment; weight += w;
  }
  if (current) chunks.push(current);
  while (chunks.length < n) { let largest = chunks.reduce((a, b, i) => b.length > chunks[a].length ? i : a, 0); const piece = chunks[largest]; const mid = Math.floor(piece.length / 2); const boundary = piece.indexOf(' ', mid); if (boundary < 0) break; chunks.splice(largest, 1, piece.slice(0, boundary), piece.slice(boundary + 1)); }
  return chunks;
}
function wordCount(s) { return (s.match(/\S+/g) || []).length; }
function trailingWords(s, n) { const words = s.match(/\S+/g) || []; return words.slice(-n).join(' '); }
