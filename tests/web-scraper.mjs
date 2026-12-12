import test from 'node:test';
import assert from 'node:assert/strict';
import { execute } from '../js/tools/web-scraper.js';

test('web scraper validates schemes before network access', async () => {
  await assert.rejects(() => execute({ url: 'file:///etc/passwd' }), /Only http and https/);
  await assert.rejects(() => execute({ url: 'not url' }), /valid http or https/);
});

test('web scraper fallback uses injected fetch when Worker is unavailable', async () => {
  const original = globalThis.Worker; globalThis.Worker = undefined;
  try {
    const result = await execute({ url: 'https://example.test', fetchImpl: async () => new Response('<html><body>hello</body></html>') });
    assert.match(result.text, /hello/);
  } finally { globalThis.Worker = original; }
});

test('web scraper selects the module worker and terminates after response', async () => {
  const originalWorker = globalThis.Worker, originalFetch = globalThis.fetch;
  let terminated = false, posted, workerUrl;
  globalThis.fetch = async () => { throw new Error('main-thread fetch should not be used'); };
  globalThis.Worker = class MockWorker {
    constructor(url, options) { workerUrl = String(url); assert.equal(options.type, 'module'); }
    postMessage(data) { posted = data; queueMicrotask(() => this.onmessage({ data: { ok: true, result: { url: data.url, title: 'Worker', text: 'worker extracted' } } })); }
    terminate() { terminated = true; }
  };
  try {
    const result = await execute({ url: 'https://example.test/article' });
    assert.equal(result.text, 'worker extracted'); assert.deepEqual(posted, { url: 'https://example.test/article', useProxy: true });
    assert.match(workerUrl, /web-scraper\.worker\.js/); assert.equal(terminated, true);
  } finally { globalThis.Worker = originalWorker; globalThis.fetch = originalFetch; }
});
