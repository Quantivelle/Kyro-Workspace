import { chat as geminiChat } from './gemini.js';
export const MODEL = 'gemma-4';
export async function chat(messages, options = {}) { return geminiChat(messages, { ...options, model: options.model || MODEL, gemmaModel: MODEL }); }
