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
    '.generation-skeleton__line::after', '.ai-typing-dot', '.extraction-progress__orb::after',
    '.extraction-progress__activity']) {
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
  assert.ok(/\.sp-orb::after, \.sp-step\.active \.sp-dot svg, \.generation-skeleton__line::after \{ animation:none !important; \}/.test(html),
    'reduced motion must stop every activity-card loop');
});

test('side-panel loading circles stay visibly animated in lite mode without decorative loops', () => {
  const start = html.indexOf('/* ===== Floating Activity Card (generation status) =====');
  const end = html.indexOf('/* ===== Local PDF extraction progress =====', start);
  assert.ok(start > 0 && end > start, 'side-panel styles are missing');
  const card = html.slice(start, end);
  assert.equal((card.match(/animation:[^;]*infinite[^;]*;/g) || []).length, 2,
    'the card should have one small loop per active circle, with no competing pulse/sweep layers');
  assert.ok(/\.sp-orb::after \{[^}]*border-top-color:#171e19;[^}]*animation:spSpin 1\.1s linear infinite;[^}]*will-change:transform/.test(card),
    'the header circle needs a high-contrast rotating ring promoted as a transform layer');
  assert.ok(/\.sp-step\.active \.sp-dot svg \{[^}]*animation:spSpin 1s linear infinite;[^}]*transform-box:fill-box;[^}]*transform-origin:center;[^}]*will-change:transform/.test(card),
    'the active step arc must rotate around its own center on a compositor layer');
  assert.ok(/\.sp-step\.active \.sp-dot \{ box-shadow:0 0 0 3px rgba\(255,225,124,0\.58\); \}/.test(card),
    'the active step needs a static focus halo when motion is unavailable');
  assert.ok(!/spPulse|spActivity|sp-step\.active \.sp-dot::after/.test(card),
    'the essential motion must not be obscured by a second pulse/sweep loop');

  const spin = card.match(/@keyframes spSpin \{([^\n]*)/);
  assert.ok(spin && /from \{ transform:rotate\(0deg\); \}/.test(spin[1]) &&
    /to \{ transform:rotate\(360deg\); \}/.test(spin[1]),
    'both circles must use a clear full-turn transform animation');
  assert.ok(!/(?:width|height|top|left|margin|padding|filter|opacity|box-shadow|background):/.test(spin[1]),
    'the spinner keyframe must never animate layout or paint properties');
  assert.ok(/html\.lite \.sp-orb::after \{ animation-duration:1\.5s; \}/.test(html) &&
    /html\.lite \.sp-step\.active \.sp-dot svg \{ animation-duration:1\.5s; \}/.test(html),
    'lite mode must keep both essential cues at a visible, calmer speed');
  assert.ok(/html\.lite \.sp-fill,/.test(html),
    'lite mode must snap side-panel progress instead of transitioning it');

  assert.ok(/\.status-panel\.stopping \.sp-orb::after \{ animation-play-state:paused;/.test(card) &&
    /\.status-panel\.stopping \.sp-step\.active \.sp-dot svg \{ animation-play-state:paused;/.test(card),
    'stopping must freeze both circles rather than imply ongoing work');
  assert.ok(/\.status-panel\.done \.sp-orb::after \{ animation:none;/.test(card) &&
    /\.status-panel\.error \.sp-orb::after \{ animation:none;/.test(card) &&
    /\.status-panel\.error \.sp-step\.active \.sp-dot svg \{ animation:none;/.test(card),
    'completion and failure must stop activity motion');
  assert.ok(/\.sp-progress \.sp-step\.active \{[^}]*animation:pulseGlow/.test(html) &&
    !/(?:^|\n)\s*\.sp-step\.active\s*\{[^}]*animation:pulseGlow/.test(html),
    'Study Pack chip styles must not leak their row pulse into generation steps');
});

test('extraction activity remains compositor-only and motion-safe', () => {
  const keyframes = html.match(/@keyframes extractionActivity \{([^}]*)\}/);
  assert.ok(keyframes, 'extraction activity keyframes are missing');
  assert.ok(/transform:/.test(keyframes[1]), 'extraction activity must animate transform');
  assert.ok(!/(?:width|height|top|left|margin|padding|filter|box-shadow):/.test(keyframes[1]),
    'extraction activity must never animate layout or paint properties');
  assert.ok(/\.extraction-progress__orb::after, \.extraction-progress__activity \{ animation:none !important; \}/.test(html),
    'reduced motion must stop extraction activity loops');
  assert.ok(/html\.lite \.extraction-progress__activity \{ display:none; \}/.test(html),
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
