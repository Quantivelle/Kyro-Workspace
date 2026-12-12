const KEY_NAMES = Object.freeze({ openrouter: 'kyro.openrouterKey', groq: 'kyro.groqKey', gemini: 'kyro.geminiKey' });
export function saveKeys(values, storage = localStorage) { for (const [provider, key] of Object.entries(KEY_NAMES)) { if (typeof values[provider] === 'string' && values[provider]) storage.setItem(key, values[provider]); else if (values[provider] === '') storage.removeItem(key); } }
export function loadKeys(storage = localStorage) { return Object.fromEntries(Object.entries(KEY_NAMES).map(([provider, key]) => [provider, storage.getItem(key) || ''])); }
export function setForceGroqReduced(enabled, storage = localStorage) { const key='kyro.forceGroqReduced'; if(enabled) storage.setItem(key,'1'); else storage.removeItem(key); }
export async function testProviderKeys({ keys, providers, models = {} }) { const result={}; for (const provider of ['openrouter','groq','gemini']) { const start=performance.now(); try { await providers[provider]([{role:'user',content:'Reply OK.'}],{key:keys[provider],model:models[provider]}); result[provider]={ok:true,latencyMs:Math.round(performance.now()-start)}; } catch(error) { result[provider]={ok:false,latencyMs:Math.round(performance.now()-start),error:error.message}; } } return result; }
export async function readQuotaDashboard(quota) { return quota.dashboard(); }
export function subscribeQuota(quota, listener, store) { return store.subscribe(event => { if(event.store==='meta' && event.key==='quota') quota.dashboard().then(listener); }); }
export { KEY_NAMES };
