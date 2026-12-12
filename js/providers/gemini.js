import { parseRateHeaders, apiError } from './shared.js';
export const GEMINI_DEFAULT_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_GEMINI_MODEL = GEMINI_DEFAULT_MODEL;
const URL = 'https://generativelanguage.googleapis.com/v1beta/models/';
async function request(messages, { key, model, fetchImpl = fetch }) {
  const prompt = messages.map(m => `${m.role === 'system' ? 'System' : 'User'}: ${m.content}`).join('\n\n');
  const response = await fetchImpl(`${URL}${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }] }) });
  if (!response.ok) throw apiError(response, await response.text());
  return { data: await response.json(), headers: response.headers };
}
export async function chat(messages, { key, model = GEMINI_DEFAULT_MODEL, fetchImpl, gemmaModel = 'gemma-4', onRequeue } = {}) {
  if (!key) throw new Error('Gemini API key is required.');
  try { const r = await request(messages, { key, model, fetchImpl }); return { ...r.data, rateLimit: parseRateHeaders(r.headers), wireModel: model }; }
  catch (error) {
    if (!(error.isRateLimit && /flash-lite/i.test(model))) throw error;
    try { const r = await request(messages, { key, model: gemmaModel, fetchImpl }); return { ...r.data, rateLimit: parseRateHeaders(r.headers), wireModel: gemmaModel, overflowed: true }; }
    catch (gemmaError) { if (gemmaError.status === 429) { await onRequeue?.(gemmaError); } throw gemmaError; }
  }
}
export async function testKey(options) { return chat([{ role: 'user', content: 'Reply OK.' }], options); }
