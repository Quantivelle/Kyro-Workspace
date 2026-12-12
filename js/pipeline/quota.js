import { CONFIG } from './constants.js';

const DAY = 86400000;
export class QuotaGuard {
  constructor(store, { now = () => Date.now() } = {}) { this.store = store; this.now = now; }
  async beforeCall(provider, estimate = 0) {
    if (provider !== 'groq') return { allowed: true, provider };
    const counters = await this.getCounters('groq');
    if (counters.requestsToday >= CONFIG.GROQ_DAILY_LIMIT - CONFIG.GROQ_DAILY_SAFETY_MARGIN ||
        counters.tokensThisMinute + estimate > CONFIG.GROQ_TPM_LIMIT - CONFIG.GROQ_TPM_HEADROOM) {
      return { allowed: false, provider: 'gemini', reason: 'groq-quota-guard' };
    }
    return { allowed: true, provider };
  }
  async record(provider, tokens = 0) {
    const all = await this.store.getMeta('quota') || {};
    const entry = normalize(all[provider], this.now());
    entry.requestsToday += 1;
    entry.tokenEvents.push({ at: this.now(), tokens });
    all[provider] = entry;
    await this.store.setMeta('quota', all);
    return snapshot(entry, this.now());
  }
  async getCounters(provider) {
    const all = await this.store.getMeta('quota') || {};
    return snapshot(normalize(all[provider], this.now()), this.now());
  }
  async dashboard() {
    const all = await this.store.getMeta('quota') || {};
    return Object.fromEntries(['openrouter', 'groq', 'gemini', 'gemma'].map(p => [p, snapshot(normalize(all[p], this.now()), this.now())]));
  }
}
function normalize(value, now) {
  const date = new Date(now).toLocaleDateString();
  const fresh = !value || value.day !== date;
  const events = (fresh ? [] : value.tokenEvents || []).filter(e => now - e.at < 60000);
  return { day: date, requestsToday: fresh ? 0 : value.requestsToday || 0, tokenEvents: events };
}
function snapshot(entry, now) { return { requestsToday: entry.requestsToday, tokensThisMinute: entry.tokenEvents.reduce((sum, e) => sum + e.tokens, 0), tokenEvents: entry.tokenEvents, at: now }; }
