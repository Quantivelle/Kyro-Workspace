import { postJSON, parseRateHeaders } from './shared.js';
export async function chat(messages, { key, model = 'llama-3.3-70b-versatile', fetchImpl } = {}) { if (!key) throw new Error('Groq API key is required.'); const result = await postJSON('https://api.groq.com/openai/v1/chat/completions', key, { model, messages }, fetchImpl); return { ...result.data, rateLimit: parseRateHeaders(result.headers) }; }
export async function testKey(options) { return chat([{ role: 'user', content: 'Reply OK.' }], options); }
