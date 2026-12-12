import test from 'node:test';
import assert from 'node:assert/strict';
import { execute } from '../js/tools/file-reader.js';

test('file reader fallback reads an injected text file when Worker is unavailable', async () => {
  const original = globalThis.Worker; globalThis.Worker = undefined;
  try {
    const file = { name: 'notes.txt', type: 'text/plain', size: 5, text: async () => 'hello' };
    assert.deepEqual(await execute({ file }), { name: 'notes.txt', type: 'text/plain', size: 5, text: 'hello' });
  } finally { globalThis.Worker = original; }
});

test('file reader selects the module worker and terminates it after a result', async () => {
  const original = globalThis.Worker; let posted; let terminated = false; let workerUrl;
  globalThis.Worker = class MockWorker {
    constructor(url, options) { workerUrl = String(url); assert.equal(options.type, 'module'); }
    postMessage(data) { posted = data; queueMicrotask(() => this.onmessage({ data: { ok: true, result: { name: data.file.name, text: 'worker text' } } })); }
    terminate() { terminated = true; }
  };
  try {
    const file = { name: 'large.txt', size: 1, text: async () => 'fallback' };
    const result = await execute({ file });
    assert.equal(result.text, 'worker text'); assert.equal(posted.file, file);
    assert.match(workerUrl, /file-reader\.worker\.js/); assert.equal(terminated, true);
  } finally { globalThis.Worker = original; }
});

test('file reader enforces size cap', async () => assert.rejects(() => execute({ file: { size: 10 * 1024 * 1024 + 1, text: async () => '' } }), /10 MB/));
