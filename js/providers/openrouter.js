import { postJSON, parseRateHeaders } from './shared.js';
export async function chat(messages, { key, model, fetchImpl, tools } = {}) { if (!key) throw new Error('OpenRouter API key is required.'); const body = { model, messages }; if (tools) body.tools = tools; const result = await postJSON('https://openrouter.ai/api/v1/chat/completions', key, body, fetchImpl); return { ...result.data, rateLimit: parseRateHeaders(result.headers) }; }
export async function testKey(options) { return chat([{ role: 'user', content: 'Reply OK.' }], { ...options, model: options.model || 'openrouter/auto' }); }
