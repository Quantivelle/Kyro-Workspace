// Run with: node --test tests/regression.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('app.html', 'utf8');
function section(start, end) {
  const a = html.indexOf(start), b = html.indexOf(end, a);
  assert.ok(a >= 0 && b > a, `Missing section: ${start}`);
  return html.slice(a, b);
}
function storage() {
  const data = new Map();
  return { getItem: k => data.has(k) ? data.get(k) : null,
    setItem: (k,v) => data.set(k,String(v)), removeItem: k => data.delete(k),
    key: i => [...data.keys()][i], get length() { return data.size; } };
}
test('free models require explicit zero pricing', () => {
  const ctx = vm.createContext({});
  vm.runInContext(section('        function isFullyFree(m)', '        var NON_TEXT_ID_RE'), ctx);
  assert.equal(ctx.isFullyFree({id:'x:free', pricing:{prompt:'0', completion:'0'}}), true);
  for (const model of [{id:'x:free'}, {pricing:{}}, {pricing:{prompt:'0',completion:'1'}}, {pricing:{prompt:'',completion:'0'}}, {pricing:{prompt:'bad',completion:'0'}}])
    assert.equal(ctx.isFullyFree(model), false);
});
test('fallback note storage can be cleared without touching unrelated data', async () => {
  const localStorage = storage();
  localStorage.setItem('unrelated', 'keep');
  const ctx = vm.createContext({ window:{}, localStorage, Blob, setTimeout, clearTimeout, Promise });
  vm.runInContext(section('        (function () {\n            \'use strict\';\n\n            var DB_NAME', '    </script>'), ctx);
  await ctx.window.DocuMindSave.save({title:'Test note', markdown:'Hello world'});
  assert.equal((await ctx.window.DocuMindSave.getAll()).length, 1);
  await ctx.window.DocuMindSave.clear();
  assert.equal((await ctx.window.DocuMindSave.getAll()).length, 0);
  assert.equal(localStorage.getItem('unrelated'), 'keep');
  assert.equal(localStorage.getItem('documind_saved_notes_v1'), null);
});
test('saved-note repair replaces off-topic AI titles with content-grounded titles', async () => {
  const moduleSource = fs.readFileSync('assets/js/core/title-generator.js', 'utf8');
  const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(moduleSource).toString('base64');
  const titleApi = await import(moduleUrl);
  const localStorage = storage();
  localStorage.setItem('documind_saved_notes_v1', JSON.stringify([{
    id: 'n-title-fix',
    title: 'Quantum Entanglement in Stars',
    markdown: '## Causes of the French Revolution\nSocial inequality and financial crisis led to revolution.',
    html: '',
    noteType: 'Notes',
    tags: [],
    createdAt: Date.now(),
    updatedAt: Date.now()
  }]));
  const ctx = vm.createContext({
    window: { KyroTitleGenerator: titleApi },
    localStorage,
    Blob,
    setTimeout,
    clearTimeout,
    Promise,
    confirm: () => true
  });
  vm.runInContext(section('        (function () {\n            \'use strict\';\n\n            var DB_NAME', '    </script>'), ctx);
  assert.equal(await ctx.window.DocuMindSave.fixBadTitles(), 1);
  const note = await ctx.window.DocuMindSave.get('n-title-fix');
  assert.equal(note.title, 'Causes of the French Revolution');
  assert.doesNotMatch(note.title, /quantum|entanglement|stars/i);
});

test('aborting after response headers cancels a stalled stream', async () => {
  let started;
  const ready = new Promise(r => { started = r; });
  const ctx = vm.createContext({ AbortController, ReadableStream, TextDecoder, setTimeout, clearTimeout,
    getApiKey: () => 'key', truncateContent: p => p, getOrderedModels: () => ['test'],
    KEY:'key', API:'https://example.test', SYS:'', location:{href:'https://example.test'},
    window:{}, toast:()=>{}, fetch: async (url, opts) => ({ok:true, body:{getReader:()=>({read:()=>new Promise((resolve,reject)=>{
      started(); opts.signal.addEventListener('abort',()=>reject(Object.assign(new Error('aborted'),{name:'AbortError'})),{once:true});
    })})}}) });
  vm.runInContext(section('        async function callAPI(prompt, systemPrompt, onProgress, opts)', '        function advancedMarkdownProcess'), ctx);
  const controller = new AbortController();
  const result = ctx.callAPI('hello', '', null, {signal:controller.signal});
  await ready; controller.abort();
  await assert.rejects(result, /Generation stopped/);
});
