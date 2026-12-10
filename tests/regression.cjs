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

test('document generation exposes Stop and a first-response skeleton', () => {
  assert.ok(/legacy-generation-bridge\.js/.test(html), 'generation feedback bridge must be loaded');
  assert.ok(/createGenerationSkeleton\(\)/.test(html), 'generation needs a first-token skeleton');
  assert.ok(/onFirstPaint: function\(\)[\s\S]*?firstTokenSkeleton/.test(html), 'skeleton must leave on first real paint');
  assert.ok(/onCancel: function\(\)[\s\S]*?cancelPipeline\(\)/.test(html), 'progress card Stop must abort the pipeline');
  assert.ok(/function cancelPipeline\(\) \{ markStatusStopping\(\);/.test(html), 'programmatic cancellation must update the card');
  assert.ok(/runSelfReview\(correctedResult[\s\S]*?signal: controller\.signal/.test(html), 'final AI review must receive the abort signal');
  assert.ok(/callAPI\(reviewPrompt[\s\S]*?signal:signal/.test(html), 'final review transport must forward the abort signal');
  assert.ok(/ai-stream-status/.test(html) && /Date\.now\(\) - lastStreamActivity < 8000/.test(html),
    'chat needs stalled-stream feedback after the first token');
  assert.ok(/function renderStoppedGeneration\(outEl\)/.test(html) && /renderStoppedGeneration\(outEl\)/.test(html),
    'stopping before token one must remove the skeleton instead of leaving a loading-looking output');
});

test('PDF extraction has visible, phase-independent feedback and honest terminal states', () => {
  assert.ok(/legacy-extraction-bridge\.js/.test(html), 'extraction feedback bridge must be loaded');
  assert.ok(/id="extractionInline"/.test(html) && /id="extractionInlineText"/.test(html),
    'upload phase needs an immediate inline fallback while the module loads');
  assert.ok(/await showExtractionPanel\(fileCount\)/.test(html), 'extraction must show its progress card before loading pdf.js');
  assert.ok(/function ensureExtractionFeedback\(\)/.test(html) && /legacy-extraction-bridge\.js/.test(html),
    'extraction feedback needs a feature-detected legacy boundary');
  assert.ok(/completeExtractionPanel\('Extraction complete'\)/.test(html), 'success needs an explicit completion state');
  assert.ok(/failExtractionPanel\(userMessage\)/.test(html), 'failure must be visible in the extraction card');
  assert.ok(/if \(extractingFlag\) \{ toast\('Please wait for PDF processing to finish\.'/.test(html),
    'Clear must not race an active extraction');
  assert.ok(/if \(extractingFlag\) \{\s+toast\('Please wait for PDF processing to finish\.'/.test(html) && /function tryAcquireLock/.test(html),
    'generation must not start while extraction is active');
  assert.ok(/extractionPanel\.destroy\(\)/.test(html) && /statusPanel\.destroy\(\)/.test(html),
    'generation and extraction cards must not coexist');
  assert.ok(/const jobFiles = files\.slice\(\)/.test(html) && /files\.splice\(i, 1\)/.test(html),
    'row removal must remain available without mutating the active extraction snapshot');
});

test('generation failures do not celebrate completion and retries respect aborts', () => {
  assert.ok(/failStatusPanel\(friendlyMsg\)/.test(html), 'pipeline errors need a terminal error state');
  assert.ok(/failStatusPanel\('Study Pack could not be completed:/.test(html), 'Study Pack errors need a terminal error state');
  assert.ok(/if \(opts\.signal && opts\.signal\.aborted\) throw new Error\('Generation stopped'\);/.test(html),
    'an aborted retry must not continue');
  assert.ok(/await generationWait\(900 \* Math\.pow\(2, a\), opts\.signal\)/.test(html),
    'retry backoff must be cancellable');
});

test('Study Pack cancellation reaches shared analysis and every component request', () => {
  const start = html.indexOf('        async function generateStudyPack(');
  const end = html.indexOf('        // === COMBINED CONFIG BUILDER ===', start);
  assert.ok(start > 0 && end > start, 'Study Pack section missing');
  const pack = html.slice(start, end);
  assert.ok(/const controller = new AbortController\(\)/.test(pack), 'Study Pack needs its own abort controller');
  assert.ok(/signal: controller\.signal/.test(pack), 'component context must carry the abort signal');
  assert.ok(/runWithConcurrency\(spTasks, 3, controller\.signal\)/.test(pack), 'workers must stop scheduling after abort');
  assert.ok(/selfReviewGeneratedContent\([\s\S]*?signal: controller\.signal/.test(pack), 'review requests must be abortable');
  assert.ok(/reviseGeneratedContent\([\s\S]*?signal: controller\.signal/.test(pack), 'revision requests must be abortable');
  assert.ok(/throw new GenerationError\('Generation stopped'\)/.test(pack), 'aborted Study Packs must not render as success');
});

test('title generation participates in pipeline cancellation', () => {
  assert.ok(/generateContentTitle\(understood, revised, signal\)/.test(html), 'pipeline title request must receive the signal');
  assert.ok(/\{ temperature: 0\.1, skipVerify: true, signal \}/.test(fs.readFileSync('assets/js/core/title-generator.js', 'utf8')),
    'pure title generator must forward the signal to callAPI');
});

test('review frame waits abort promptly even when animation frames are starved', async () => {
  const controller = new AbortController();
  const ctx = vm.createContext({
    AbortController, setTimeout, clearTimeout, Promise,
    requestAnimationFrame: () => {}
  });
  vm.runInContext(section('        function generationFrame(signal)', '        async function callAPIWithRetry'), ctx);
  const frame = ctx.generationFrame(controller.signal);
  controller.abort();
  await assert.rejects(frame, /Generation stopped/);
});

test('retry backoff aborts promptly instead of leaving Stop unresponsive', async () => {
  const controller = new AbortController();
  let calls = 0;
  const ctx = vm.createContext({
    AbortController, setTimeout, clearTimeout, Promise,
    MAX_API_RETRIES: 2,
    setStatusMessage: () => {},
    callAPI: async () => { calls++; throw new Error('network failed'); }
  });
  vm.runInContext(section('        function generationWait(ms, signal)', '        const SYSTEM_PROMPTS'), ctx);
  const result = ctx.callAPIWithRetry('prompt', 'system', null, { signal: controller.signal });
  await Promise.resolve();
  controller.abort();
  await assert.rejects(result, /Generation stopped/);
  assert.equal(calls, 1, 'an aborted retry must not start another request');
});
