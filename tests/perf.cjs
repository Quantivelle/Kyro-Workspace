// Run with: node --test tests/*.cjs
//
// Static guard rails for LEDM smoothness work in app.html.
//
// These tests exist because the smoothness problems that were actually shipped were not
// stylistic: a startup animation rebuilt the DOM of elements that hold live controls, a
// toggle rebuilt its own contents, and several effects forced layout on every frame. None
// of that shows up in a DOM-free unit test, so it is pinned here instead.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const html = fs.readFileSync('app.html', 'utf8');

function inlineScripts() {
  return [...html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi)];
}

function blurTextBlock() {
  const start = html.indexOf('(function initBlurText()');
  assert.ok(start > 0, 'initBlurText is missing');
  const end = html.indexOf('\n        })();', start);
  assert.ok(end > start, 'initBlurText terminator not found');
  return html.slice(start, end);
}

test('app.html contains no replacement or control characters', () => {
  const bad = [];
  for (let i = 0; i < html.length; i++) {
    const code = html.charCodeAt(i);
    const isControl = (code >= 0x00 && code <= 0x08) || code === 0x0b || code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) || (code >= 0x80 && code <= 0x9f);
    if (code === 0xfffd || isControl) {
      bad.push({ index: i, code, context: html.slice(Math.max(0, i - 40), i + 10) });
    }
  }
  assert.deepEqual(bad, [], 'corrupted bytes in app.html: ' + JSON.stringify(bad.slice(0, 5)));
});

test('every inline script block parses', () => {
  const blocks = inlineScripts();
  assert.ok(blocks.length >= 5, 'expected at least 5 inline script blocks');
  const failures = [];
  for (const [, attrs, body] of blocks) {
    if (/application\/ld\+json/.test(attrs || '')) {
      try { JSON.parse(body); } catch (e) { failures.push('JSON-LD: ' + e.message); }
      continue;
    }
    try { new Function(body); } catch (e) { failures.push(e.message); }
  }
  assert.deepEqual(failures, [], 'inline script syntax errors: ' + failures.join(' | '));
});

test('page-load text animation never rebuilds elements that contain markup', () => {
  const block = blurTextBlock();
  // The original bug: wrapping every text node and reassigning innerHTML destroyed the
  // controls living inside .card-title (#toggleBtn), orphaning cached references.
  assert.ok(/if \(el\.children\.length > 0\) return;/.test(block),
    'initBlurText must skip elements that contain element children');
  assert.ok(!/hasElChildren/.test(block),
    'initBlurText must not wrap text around element children');
});

test('entrance reveals can never leave content invisible', () => {
  const block = blurTextBlock();
  const fallbacks = block.match(/setTimeout\(/g) || [];
  assert.ok(fallbacks.length >= 2,
    'text and card reveals each need an unconditional reveal fallback');
  assert.ok(/'revealed'/.test(block) && /'in'/.test(block),
    'both reveal classes must be reachable from the fallbacks');
});

test('advanced-feature toggles never rewrite their own contents', () => {
  for (const id of ['globalAdvToggle', 'quizAdvToggle']) {
    assert.ok(!new RegExp(id + '\\.innerHTML').test(html),
      id + ' must not replace its own innerHTML (that destroys the counter span)');
  }
  assert.ok(/id="globalAdvToggle"[^>]*aria-expanded="false"/.test(html), 'global toggle needs aria-expanded');
  assert.ok(/id="quizAdvToggle"[^>]*aria-expanded="false"/.test(html), 'quiz toggle needs aria-expanded');
});

test('upload phase can return to Smart Content Generation', () => {
  const uploadStart = html.indexOf('<div id="uploadCard"');
  const aiStart = html.indexOf('<div id="aiCard"', uploadStart);
  const navigationStart = html.indexOf('// === TOGGLE UPLOAD ===');
  const navigationEnd = html.indexOf('function esc(s)', navigationStart);
  assert.ok(uploadStart > 0 && aiStart > uploadStart && navigationStart > 0 && navigationEnd > navigationStart,
    'upload and generation views or their navigation logic are missing');
  const uploadMarkup = html.slice(uploadStart, aiStart);
  const navigation = html.slice(navigationStart, navigationEnd);
  const hideStart = navigation.indexOf('function hideUploadCard()');
  const showStart = navigation.indexOf('function showUploadCard()', hideStart);
  const hideLogic = navigation.slice(hideStart, showStart);
  assert.ok(/id="backToGenerationBtn"[^>]*aria-label="Back to Smart Content Generation"/.test(uploadMarkup) &&
    /Back to Smart Content Generation/.test(uploadMarkup),
    'the upload view needs an accessible return button');
  assert.ok(/function syncUploadBackButton\(\)[\s\S]*?uploadReturnToGeneration[\s\S]*?phase-upload/.test(navigation),
    'the return button should only appear when upload was opened from generation');
  assert.ok(/function showUploadCard\(\)[\s\S]*?if \(mc\.classList\.contains\('cl'\)\) uploadReturnToGeneration = true;/.test(navigation),
    'opening upload from Smart Content Generation must remember the return destination');
  assert.ok(/function hideUploadCard\(\) \{\s*if \(!uc \|\| !mc \|\| extractingFlag\) return;/.test(navigation) &&
    /backToGenerationBtn\.disabled = visible && extractingFlag/.test(navigation),
    'return navigation must not interrupt active PDF extraction');
  assert.ok(/backToGenerationBtn\.addEventListener\('click',[\s\S]*?hideUploadCard\(\)/.test(html),
    'the return button must restore the Smart Content Generation view');
  assert.ok(/function hideUploadCard\(\)[\s\S]*?uploadReturnToGeneration = false/.test(navigation) &&
    /function finishHide\(\)[\s\S]*?if \(restoreFocus\) focusGenerationToggle\(\)/.test(navigation),
    'return navigation must reset its context and restore keyboard focus');
  assert.ok(!/\bfiles\s*=\s*\[\s*\]|\bfiles\.length\s*=\s*0|clearSelectedFiles\s*\(/.test(hideLogic),
    'switching views must retain the selected document state');
});

test('no full-viewport backdrop blur', () => {
  const uses = html.match(/backdrop-filter\s*:\s*blur\(/g) || [];
  assert.deepEqual(uses, [],
    'backdrop-filter blur is too expensive for full-screen overlays on low-end GPUs');
  assert.ok(/html\.lite #privacyConsent \{ -webkit-backdrop-filter: none; backdrop-filter: none; \}/.test(html),
    'lite mode must keep an explicit no-blur override as a guard');
});

test('the app shell does not animate layout properties', () => {
  const header = html.match(/^ {8}header \{([^}]*)\}/m);
  assert.ok(header, 'header rule not found');
  assert.ok(!/transition/.test(header[1]), 'header must not transition padding/margin');

  const h1 = html.match(/^ {8}h1 \{([^}]*)\}/m);
  assert.ok(h1, 'h1 rule not found');
  assert.ok(!/transition\s*:\s*font-size/.test(h1[1]), 'h1 must not transition font-size');

  const card = html.match(/\.upload-card \{([^}]*)\}/);
  assert.ok(card, '.upload-card rule not found');
  assert.ok(!/transform/.test(card[1]),
    '.upload-card must not transition transform, which its collapse state never changes');
});

test('lite mode disables the perpetual decorative animations', () => {
  const start = html.indexOf('/* Lite mode: actually drop the non-essential work.');
  assert.ok(start > 0, 'lite-mode performance block is missing');
  const end = html.indexOf('.oc { contain:layout style', start);
  const block = html.slice(start, end);
  for (const selector of ['.badge', '#toggleBtn.show-mode',
    '.btn.gen-active::after', '.splash-sheen', '.splash-track i', '.ai-chip-dot', '.skel',
    '.generation-skeleton__line::after', '.ai-typing-dot', '.extraction-progress__activity']) {
    assert.ok(block.includes(selector), 'lite mode must neutralise ' + selector);
  }
  assert.ok(/animation: none !important;/.test(block), 'lite mode must stop animations outright');
  assert.ok(/opacity: 1 !important/.test(block), 'lite mode must force entrance-reveal content visible');
});

test('generation loading loops animate compositor properties and honour reduced motion', () => {
  const sweep = html.match(/@keyframes generationSweep \{([^\n]*)\}/);
  assert.ok(sweep, 'generation skeleton sweep is missing');
  assert.ok(/transform:/.test(sweep[1]), 'skeleton sweep must use transform');
  assert.ok(!/(?:width|height|top|left|margin|padding):/.test(sweep[1]),
    'skeleton sweep must never animate layout properties');
  assert.ok(/\.generation-skeleton__line::after \{ animation:none !important; \}/.test(html),
    'reduced motion must stop the skeleton sweep');
  assert.ok(/\.generation-skeleton__line::after \{ animation:none !important; \}/.test(html),
    'reduced motion must stop the skeleton sweep; status cards have no circular loader loops');
});

test('generation and processing side panels contain no circular loading animations', () => {
  const start = html.indexOf('/* ===== Floating Activity Card (generation status) =====');
  const extractionStart = html.indexOf('/* ===== Local PDF extraction progress =====', start);
  const skeletonStart = html.indexOf('/* First-response skeleton:', extractionStart);
  assert.ok(start > 0 && extractionStart > start && skeletonStart > extractionStart,
    'generation and extraction panel styles are missing');
  const generationCard = html.slice(start, extractionStart);
  const extractionCard = html.slice(extractionStart, skeletonStart);

  assert.doesNotMatch(generationCard, /\.sp-orb::after\s*\{|\.sp-step\.active\s+\.sp-dot\s+svg\s*\{[^}]*animation/i,
    'the header and active-step circles must not be animated loaders');
  assert.doesNotMatch(generationCard, /@keyframes\s+spSpin|animation\s*:[^;]*(?:spSpin|spin)\b/i,
    'the generation card must not define or reference a circular spin loop');
  assert.ok(/\.sp-step\.active \.sp-dot \{ box-shadow:0 0 0 3px rgba\(255,225,124,0\.58\); \}/.test(generationCard),
    'the active step should keep a static focus halo');
  assert.ok(/\.sp-progress \.sp-step\.active \{[^}]*animation:pulseGlow/.test(html) &&
    !/(?:^|\n)\s*\.sp-step\.active\s*\{[^}]*animation:pulseGlow/.test(html),
    'Study Pack chip styles must not leak their row pulse into generation steps');
  assert.ok(/html\.lite \.sp-fill,/.test(html),
    'lite mode must snap side-panel progress instead of transitioning it');

  assert.doesNotMatch(extractionCard, /\.extraction-progress__orb::after\s*\{|animation\s*:\s*spin\b/i,
    'the processing card must not have a rotating ring around its icon');
  assert.ok(/\.extraction-progress__activity \{[^}]*animation:extractionActivity/.test(extractionCard),
    'the non-circular processing progress sweep may remain separate from the factual fill');
  assert.doesNotMatch(html, /@keyframes\s+(?:spSpin|spin)\b|animation\s*:\s*spSpin\b/i,
    'no circular spinner keyframes should remain for side-panel loading');
});

test('extraction activity remains compositor-only and motion-safe', () => {
  const keyframes = html.match(/@keyframes extractionActivity \{([^}]*)\}/);
  assert.ok(keyframes, 'extraction activity keyframes are missing');
  assert.ok(/transform:/.test(keyframes[1]), 'extraction activity must animate transform');
  assert.ok(!/(?:width|height|top|left|margin|padding|filter|box-shadow):/.test(keyframes[1]),
    'extraction activity must never animate layout or paint properties');
  assert.ok(/\.extraction-progress__activity \{ animation:none !important; \}/.test(html),
    'reduced motion must stop the remaining non-circular extraction sweep');
  assert.ok(/html\.lite \.extraction-progress__activity \{ animation: none !important; display:none; \}/.test(html),
    'lite mode must remove the extraction sweep from the paint tree');
});

test('PDF extraction paints status before heavy work and advances per page', () => {
  const start = html.indexOf('        async function extract() {');
  const end = html.indexOf('        function cleanExtracted(results)', start);
  assert.ok(start > 0 && end > start, 'extraction function missing');
  const extract = html.slice(start, end);
  assert.ok(/await showExtractionPanel\(fileCount\)/.test(extract), 'extraction must mount visible feedback before PDF work');
  assert.ok(/await generationFrame\(\)/.test(extract), 'extraction must yield a paint before parsing');
  assert.ok(/const jobFiles = files\.slice\(\)/.test(extract), 'extraction must snapshot files before async work');
  assert.ok(/for \(let p = 1; p <= totalPages; p\+\+\)/.test(extract), 'pages must be processed individually');
  assert.ok(/extractionProgress\(progress,/.test(extract), 'each completed page must update real progress');
  assert.ok(!/CHUNK_SIZE\s*=\s*10/.test(extract), 'ten-page batches must not hide progress on slow devices');
  assert.ok(/extractionSucceeded = true/.test(extract) && /if \(extractionSucceeded\)/.test(extract),
    'only a successful extraction may show 100% and collapse the upload card');
  assert.ok(/hasSelectableText/.test(extract), 'scanned PDFs must be detected from real lines, not page markers');
});

function cssRuleBody(selector) {
  const i = html.indexOf(selector);
  assert.ok(i > 0, 'style rule not found: ' + selector);
  const open = html.indexOf('{', i);
  const close = html.indexOf('}', open);
  assert.ok(open > i && close > open, 'malformed rule: ' + selector);
  return html.slice(open, close);
}

test('the PDF engine is fetched on demand instead of on load', () => {
  assert.ok(!/<script[^>]+src="vendor\/pdf\.min\.js"/i.test(html),
    'pdf.min.js must not be a startup script: it is the largest dependency and is unused until a PDF is opened');
  assert.ok(/function ensurePdfJs\(\)/.test(html), 'ensurePdfJs() loader is required');
  assert.ok(/await ensurePdfJs\(\)/.test(html), 'PDF entry points must await the loader');
});

test('app init does not wait for deferred vendor scripts', () => {
  assert.ok(!/addEventListener\('DOMContentLoaded',\s*init\)/.test(html),
    'init() must not be gated on DOMContentLoaded: that event waits for every deferred vendor script');
  assert.ok(/^\s{8}init\(\);$/m.test(html), 'init() must be called directly during parse');
});

test('window scroll and document touch listeners are passive', () => {
  const s = html.indexOf("window.addEventListener('scroll'");
  assert.ok(s > 0, 'window scroll listener missing');
  assert.ok(/passive:\s*true/.test(html.slice(s, s + 420)),
    'a non-passive scroll listener forces main-thread scrolling for the whole page');

  const t = html.indexOf("document.addEventListener('touchstart'");
  assert.ok(t > 0, 'touchstart listener missing');
  assert.ok(/passive:\s*true/.test(html.slice(t, t + 420)),
    'a non-passive touchstart listener blocks the compositor scroll fast-path');
});

test('closed panels are removed from the paint tree', () => {
  for (const selector of ['.saved-panel', '.settings-panel']) {
    const body = cssRuleBody(selector);
    assert.ok(/visibility:\s*hidden/.test(body),
      selector + ' must be visibility:hidden when closed, not merely opacity:0');
  }
});

test('overlay keydown listeners are released on every close path', () => {
  assert.ok(/pvKeys\.push/.test(html) && /pvKeys\.pop/.test(html),
    'the PDF viewer must track and release its keydown handlers');
  const removals = html.match(/document\.removeEventListener\('keydown'/g) || [];
  assert.ok(removals.length >= 3,
    'full-screen, saved-note and PDF overlays must each remove their keydown handler');
});
