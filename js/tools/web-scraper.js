export const name = 'web_scraper';
export const description = 'Fetch a public web page and extract readable text; remote pages may block browser CORS.';
export const parameters = { type: 'object', properties: { url: { type: 'string' }, useProxy: { type: 'boolean' } }, required: ['url'], additionalProperties: false };
let warnedFallback = false;

export async function execute({ url, useProxy = true, fetchImpl = globalThis.fetch } = {}) {
  const parsed = validateUrl(url);
  if (typeof Worker !== 'undefined' && fetchImpl === globalThis.fetch) {
    const worker = new Worker(new URL('./web-scraper.worker.js', import.meta.url), { type: 'module' });
    try { return await requestWorker(worker, { url: parsed.href, useProxy }); } finally { worker.terminate(); }
  }
  if (typeof Worker === 'undefined') warnFallback();
  return scrapeOnMainThread(parsed, { useProxy, fetchImpl });
}
async function scrapeOnMainThread(parsed, { useProxy, fetchImpl }) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 12000);
  try {
    let response;
    try { response = await fetchImpl(parsed.href, { signal: controller.signal, mode: 'cors' }); }
    catch (error) { if (!useProxy) throw new Error(`Direct fetch blocked by CORS: ${error.message}`); response = await fetchImpl(`https://api.allorigins.win/raw?url=${encodeURIComponent(parsed.href)}`, { signal: controller.signal }); }
    if (!response.ok) throw new Error(`Fetch failed with status ${response.status}.`);
    const html = (await response.text()).slice(0, 2 * 1024 * 1024);
    if (typeof DOMParser === 'undefined') return { url: parsed.href, text: stripHtml(html) };
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script,style,noscript,svg,nav,footer,header').forEach(el => el.remove());
    return { url: parsed.href, title: doc.title, text: (doc.body?.textContent || '').replace(/\s+/g, ' ').trim() };
  } finally { clearTimeout(timer); }
}
function validateUrl(url) { let parsed; try { parsed = new URL(url); } catch { throw new TypeError('A valid http or https URL is required.'); } if (!['http:', 'https:'].includes(parsed.protocol)) throw new TypeError('Only http and https URLs are supported.'); return parsed; }
function requestWorker(worker, payload) { return new Promise((resolve, reject) => { worker.onmessage = event => event.data?.ok ? resolve(event.data.result) : reject(new Error(event.data?.error || 'Web scraper worker failed.')); worker.onerror = event => reject(new Error(event.message || 'Web scraper worker failed.')); worker.postMessage(payload); }); }
function stripHtml(html) { return html.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(); }
function warnFallback() { if (warnedFallback) return; warnedFallback = true; console.warn('web_scraper: Web Workers unavailable; using the main-thread fallback.'); }
