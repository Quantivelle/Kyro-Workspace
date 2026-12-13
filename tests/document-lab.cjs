// Browser adapters under controlled faults. No DOM polyfill or installed model needed.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

let readDocuments, pageText, installedModel, openBrowserModel;
before(async () => {
  ({ readDocuments, pageText } = await import('../assets/js/services/document-reader.js'));
  ({ installedModel, openBrowserModel } = await import('../assets/js/services/browser-inference.js'));
});

const file = name => ({ name, arrayBuffer: async () => name });
const reader = openPdf => ({ openPdf, yieldFrame: async () => {}, progress() {}, language: () => 'en' });

test('text layer retains numeric-only lines, repeated headings, symbols and PDF reading order', () => {
  const part = (str, x, y) => ({ str, width: 5, height: 10, transform: [1, 0, 0, 1, x, y] });
  assert.equal(pageText([part('2', 0, 90), part('kg', 10, 90), part('x²', 0, 80), part('=', 5, 80),
    { str: '4', hasEOL: true }, { type: 'beginMarkedContent' }, { str: '27', hasEOL: true },
    { str: 'Motion', hasEOL: true }, { str: 'Motion' }]), '2 kg\nx²=4\n27\nMotion\nMotion');
});

test('PDF inventory snapshots files, opens sequentially, releases pages and reports failures without raw errors', async () => {
  const files = ['A', 'broken', 'B'].map(file);
  const calls = [];
  const options = reader(async name => {
    files.length = 0;
    calls.push(name);
    if (name === 'broken') throw new Error('sensitive diagnostics');
    return {
      numPages: name === 'A' ? 3 : 1,
      async getPage(page) {
        calls.push(name + page);
        return {
          async getTextContent({ disableNormalization }) {
            assert.ok(disableNormalization);
            if (page === 3) throw new Error('sensitive diagnostics');
            return { items: page === 2 ? [] : [{ str: '42' }] };
          },
          cleanup() { calls.push('cleanup'); }
        };
      },
      async destroy() { calls.push('close'); }
    };
  });
  const source = await readDocuments(files, options);
  assert.deepEqual(calls, ['A', 'A1', 'cleanup', 'A2', 'cleanup', 'A3', 'cleanup', 'close', 'broken', 'B', 'B1', 'cleanup', 'close']);
  assert.deepEqual([...source.blocks.keys()], ['D1:P1:B1', 'D3:P1:B1']);
  assert.equal(source.gaps.length, 3);
  assert.equal(source.pages.size, 5);
  assert.doesNotMatch(JSON.stringify(source.gaps), /sensitive/);
});

test('PDF cancellation destroys the open document once and never opens the next one', async () => {
  const abort = new AbortController();
  let opened = 0, closed = 0;
  const options = reader(async () => {
    opened++;
    return { numPages: 3, destroy() { closed++; }, async getPage() {
      abort.abort();
      throw new Error('page cancelled');
    } };
  });
  await assert.rejects(readDocuments([file('A'), file('B')], { ...options, signal: abort.signal }), { name: 'AbortError' });
  assert.equal(opened, 1);
  assert.equal(closed, 1);
});

test('the existing mixed-language check runs before handing a Hindi PDF to the job', async () => {
  const options = reader(async () => ({ numPages: 1, destroy() {}, async getPage() {
    return { getTextContent: async () => ({ items: [{ str: 'गति' }] }) };
  } }));
  options.language = text => text === 'गति' ? 'hi' : 'en';
  await assert.rejects(readDocuments([file('A')], options), /Choose an English PDF/);
});

test('no local model means no creation, download, hidden cloud fallback or leaked error', async () => {
  for (const state of ['unavailable', 'downloadable', 'downloading']) {
    let created = false;
    const api = { availability: () => state, create() { created = true; } };
    assert.equal(await installedModel(api), false);
    await assert.rejects(openBrowserModel(api), /Source review/);
    assert.equal(created, false);
  }
  assert.equal(await installedModel(undefined), false);
  const api = { availability: () => 'available', create() { throw new Error('private failure'); } };
  await assert.rejects(openBrowserModel(api), e => /installed model/.test(e.message) && !/private/.test(e.message));
});

test('one installed base session, an isolated clone per pass, constrained responses and cleanup on overflow', async () => {
  const abort = new AbortController();
  let created = 0, cloned = 0, released = 0, destroyed = 0;
  const base = {
    inputQuota: 16384,
    measureInputUsage(text) { assert.equal(this, base); return text.length; },
    async clone({ signal }) {
      assert.equal(signal, abort.signal);
      cloned++;
      const child = new EventTarget();
      child.prompt = async (prompt, options) => {
        assert.equal(options.signal, signal);
        assert.equal(options.responseConstraint.type, 'object');
        assert.ok(options.omitResponseConstraintInput);
        if (prompt === 'overflow') child.dispatchEvent(new Event('quotaoverflow'));
        if (prompt === 'stop') abort.abort();
        return 'result';
      };
      child.destroy = () => { released++; };
      return child;
    },
    destroy() { destroyed++; }
  };
  const api = { availability: () => 'available', create() { created++; return base; } };
  const runtime = await openBrowserModel(api, abort.signal);
  assert.equal(runtime.context, 16384);
  assert.equal(await runtime.measure('abc'), 3);
  const call = (phase, prompt) => runtime.infer({ phase, prompt, signal: abort.signal });
  assert.equal(await call('write', 'empty'), 'result');
  await assert.rejects(call('check', 'overflow'), /exceeded/);
  await assert.rejects(call('write', 'stop'), { name: 'AbortError' });
  runtime.close();
  assert.deepEqual({ created, cloned, released, destroyed }, { created: 1, cloned: 3, released: 3, destroyed: 1 });
});

test('an unmeasurable or undersized installed model is released without prompting', async () => {
  let destroyed = 0;
  for (const config of [{}, { maxTokens: 8192, clone() {} }, { contextWindow: 2048, clone() {}, measureInputUsage() {} }]) {
    const api = { availability: () => 'available', create: () => ({ ...config, destroy() { destroyed++; } }) };
    await assert.rejects(openBrowserModel(api), /measurable/);
  }
  assert.equal(destroyed, 3);
});

test('the lab is a lazy, consent- and busy-gated bridge with no provider, persistence or HTML rendering path', () => {
  const html = fs.readFileSync('app.html', 'utf8');
  assert.match(html, /type="module" src="assets\/js\/legacy-document-bridge\.js"/);
  assert.match(html, /<template id="documentLabTemplate">\s*<dialog/);
  assert.equal((html.match(/data-open-lab/g) || []).length, 2);
  const load = name => fs.readFileSync('assets/js/' + name + '.js', 'utf8');
  const bridge = load('legacy-document-bridge');
  assert.match(bridge, /await import\('\.\/modules\/document-lab\.js'\)/);
  assert.match(bridge, /KyroConsent.*isAccepted/);
  assert.match(bridge, /tryAcquireLock\('Long document lab'\)/);
  assert.match(bridge, /release: releaseGenLock/);
  assert.match(bridge, /pc-locked/);
  const lab = ['modules/document-lab', 'core/document-memory', 'core/document-engine', 'core/document-checks', 'core/document-passages', 'core/document-definitions', 'core/document-grounding',
    'services/document-reader', 'services/browser-inference'].map(load).join('\n');
  assert.doesNotMatch(lab, /\b(?:window|globalThis)(?:\?*\.[\w$]|\[)|\bopenPdfDoc\b|\bgenLocked\b/);
  assert.doesNotMatch(bridge + lab, /innerHTML|insertAdjacentHTML|\bfetch\s*\(|localStorage|indexedDB|callAPI|DocuMind|\bKEY\b|console\./);
});

test('a lab-only startup does not schedule provider discovery; normal Extract still schedules it once', () => {
  const html = fs.readFileSync('app.html', 'utf8');
  const start = html.indexOf("if (eb) eb.addEventListener('click', function () {");
  assert.ok(start > 0);
  let click, pending, resume;
  let refreshed = 0, intervals = 0;
  const lab = { open: true, addEventListener(name, fn) { assert.equal(name, 'close'); resume = fn; } };
  vm.runInNewContext(html.slice(start, html.indexOf('        })();', start)), {
    eb: { addEventListener(name, fn, options) { assert.equal(name, 'click'); assert.ok(options.once); click = fn; } },
    document: { getElementById: () => lab }, window: { requestIdleCallback(fn) { pending = fn; } },
    setInterval() { intervals++; }, MODELS_UPDATED_AT: 0, MODELS_CACHE_TTL: 1,
    refreshLiveModels() { refreshed++; }
  });
  assert.equal(pending, undefined);
  assert.equal(intervals, 0);
  click();
  pending();
  assert.equal(refreshed, 0);
  lab.open = false;
  resume();
  assert.equal(refreshed, 1);
  assert.equal(intervals, 1);
});

test('an active local dialog defers further endpoint checks without discarding the regular verifier queue', async () => {
  const html = fs.readFileSync('app.html', 'utf8');
  const start = html.indexOf('async function verifyLiveModels(ids, meta)');
  const end = html.indexOf('        try {\n            var _mc =', start);
  assert.ok(start > 0 && end > start);
  const dialog = new EventTarget();
  dialog.open = true;
  const calls = [];
  const ctx = vm.createContext({
    document: { getElementById: () => dialog }, MODELS_VERIFYING: false, MODELS: ['a', 'b', 'c', 'd'],
    checkModelEndpoints: id => { calls.push(id); return 'alive'; }, setTimeout: fn => queueMicrotask(fn)
  });
  vm.runInContext(html.slice(start, end), ctx);
  const pending = ctx.verifyLiveModels(ctx.MODELS, {});
  assert.deepEqual(calls, []);
  dialog.open = false;
  dialog.dispatchEvent(new Event('close'));
  await pending;
  assert.equal(ctx.MODELS_VERIFYING, false);
  assert.deepEqual(calls, ['a', 'b', 'c', 'd']);
});

test('trailing and leading PDF spaces cannot fuse a footer or heading into a sentence', () => {
  const part = (str, y) => ({ str, width: 50, height: 10, transform: [1, 0, 0, 1, 0, y] });
  const text = pageText([part('Chapter 4 ', 100), part(' Mass is conserved. ', 70), part(' Page 5', 10)]);
  assert.equal(text, 'Chapter 4 \n Mass is conserved. \n Page 5');
});

test('a malformed model answer is retried once with one citation, the full primary and no optional context', async () => {
  const { SourceMemory } = await import('../assets/js/core/document-memory.js');
  const { DocumentJob, documentText } = await import('../assets/js/core/document-engine.js');
  const source = new SourceMemory();
  const first = 'Moss absorbs water.';
  // Although this passage contains a condition, a truncated response gives
  // no evidence that this condition in particular was missed.
  const second = 'On page 1, moss absorbs water. Do not submerge the whole plant.';
  for (const [index, text] of [first, second].entries()) source.addPage({ file: 1, page: index + 1, name: 'Study', text });
  const calls = [];
  const model = {
    inputQuota: 8192, measureInputUsage: Buffer.byteLength, destroy() {},
    clone() {
      const child = new EventTarget();
      child.destroy = () => {};
      child.prompt = (prompt, { responseConstraint }) => {
        const data = JSON.parse(prompt.split('\n').at(-1));
        const shape = responseConstraint.properties;
        if (data.passage === second) calls.push({ data, shape });
        if (shape.issues) return '{"issues":[]}';
        if (data.passage === second && calls.length === 1) return '{"notes":"Unrelated partial answer';
        return JSON.stringify({ notes: data.passage, facts: [{ topic: 'Moss', quote: data.passage }] });
      };
      return child;
    }
  };
  const runtime = await openBrowserModel({ availability: () => 'available', create: () => model });
  const job = new DocumentJob(source, { ai: true, task: 'Keep examples.' });
  const result = await job.run({ runtime });
  runtime.close();
  assert.equal(result.passes, 5);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0].data.support, [{ id: 'D1:P1:B1', excerpt: first }]);
  assert.equal(calls[1].shape.facts.maxItems, 1);
  assert.equal(calls[1].shape.facts.minItems, 1);
  assert.deepEqual(calls[1].data, { task: 'Keep examples.', passage: second });
  assert.ok(calls[2].shape.issues);
  assert.equal(result.ready, 2);
  assert.equal(result.withheld, 0);
  assert.ok(result.complete);
  assert.doesNotMatch([...documentText(job)].join(''), /Unrelated partial/);
});
