// Run with: node --test tests/*.cjs
//
// The title generator is a browser-native ES module with no imports. Load the
// same source through a data URL so these tests exercise the shipped module
// without adding a build step or changing the repository's CommonJS test setup.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const moduleSource = fs.readFileSync('assets/js/core/title-generator.js', 'utf8');
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(moduleSource).toString('base64');
const titleModule = import(moduleUrl);

function wordCount(title) {
  return String(title || '').trim().split(/\s+/).filter(Boolean).length;
}

test('fallback titles use meaningful headings and contain four to six words', async () => {
  const { generateFallbackTitle } = await titleModule;
  const title = generateFallbackTitle({
    generated: '<h1>Photosynthesis</h1><h2>Light Dependent Reactions</h2><p>Plants convert light energy into chemical energy during photosynthesis.</p>',
    source: 'Photosynthesis in green plants uses chlorophyll to capture light energy.'
  });
  assert.equal(title, 'Photosynthesis and Light Dependent Reactions');
  assert.ok(wordCount(title) >= 4 && wordCount(title) <= 6);
});

test('fallback titles preserve professional punctuation such as possessives', async () => {
  const { generateFallbackTitle } = await titleModule;
  const title = generateFallbackTitle({
    generated: "## Newton's Laws of Motion\nNewton described the relationship between force and motion.",
    source: 'Newton laws explain motion and forces.'
  });
  assert.equal(title, "Newton's Laws of Motion");
  assert.equal(wordCount(title), 4);
});

test('polluted mode headings are replaced by the actual content topic', async () => {
  const { generateFallbackTitle } = await titleModule;
  const title = generateFallbackTitle({
    generated: 'MASTER STUDY NOTES - AI Ultra Short Revision\n## Causes of the French Revolution\nSocial inequality and financial crisis led to revolution.',
    source: 'The French Revolution began in 1789.'
  });
  assert.equal(title, 'Causes of the French Revolution');
  assert.doesNotMatch(title, /ultra|revision|master|study|notes/i);
});

test('phrase fallback removes boilerplate instead of ranking frequent words', async () => {
  const { generateFallbackTitle } = await titleModule;
  const title = generateFallbackTitle({
    generated: 'This document explains photosynthesis in green plants. Plants use sunlight to make food.',
    source: ''
  });
  assert.equal(title, 'Photosynthesis in Green Plants');
  assert.equal(wordCount(title), 4);
});

test('generic, branded, malformed, and off-topic titles are rejected', async () => {
  const { isBadTitle, isCleanTitle } = await titleModule;
  const record = {
    markdown: 'Photosynthesis in green plants converts light energy into chemical energy.',
    html: ''
  };
  for (const title of [
    'Summary Notes Quiz',
    'Kyro Workspace AI Tool',
    'Untitled Note',
    'Photosynthesis',
    'Causes of French Revolution 2026',
    'Causes of French Revolution!',
    'causes of the french revolution',
    'Quantum Entanglement in Stars',
    'Causes of the French Revolution and Social Inequality'
  ]) {
    assert.equal(isBadTitle(title, record), true, title);
  }
  assert.equal(isCleanTitle('Photosynthesis in Green Plants'), true);
  assert.equal(isCleanTitle('Summary Notes Quiz'), false);
});

test('short supplied titles are expanded from related content headings', async () => {
  const { prepareTitle } = await titleModule;
  const title = prepareTitle({
    title: 'Photosynthesis',
    generated: '<h1>Photosynthesis</h1><h2>Light Dependent Reactions</h2><p>Plants convert light energy.</p>'
  });
  assert.equal(title, 'Photosynthesis and Light Dependent Reactions');
});

test('AI titles must be four to six words and grounded in the material', async () => {
  const { generateAiTitle } = await titleModule;
  const generated = '<h1>Causes of the French Revolution</h1><p>Social inequality and financial crisis led to revolution.</p>';
  const source = 'The French Revolution began in 1789 because of social inequality and financial crisis.';

  const accepted = await generateAiTitle({
    generated,
    source,
    noteType: 'Notes',
    callAPI: async () => 'Causes of the French Revolution'
  });
  assert.equal(accepted, 'Causes of the French Revolution');

  const rejected = await generateAiTitle({
    generated,
    source,
    noteType: 'Notes',
    callAPI: async () => 'Quantum Entanglement in Stars'
  });
  assert.equal(rejected, 'Causes of the French Revolution', 'off-topic AI output must fall back to the content heading');

  const malformed = await generateAiTitle({
    generated,
    source,
    noteType: 'Notes',
    callAPI: async () => 'French Revolution in 1789 Causes'
  });
  assert.equal(malformed, null, 'numbers and malformed AI output must be rejected before cleaning');
});

test('AI title prompts request accurate four-to-six-word subject titles', async () => {
  const { buildTitlePrompt } = await titleModule;
  const prompt = buildTitlePrompt({
    generated: '<h1>Causes of the French Revolution</h1>',
    source: 'Social inequality and financial crisis led to revolution.',
    noteType: 'Notes'
  });
  assert.match(prompt, /Exactly 4 to 6 words/);
  assert.match(prompt, /Accurately name the main subject/);
  assert.match(prompt, /SOURCE MATERIAL \(authoritative\)/);
  assert.match(prompt, /never include that type in the title/);
  assert.doesNotMatch(prompt, /use ONLY alphabetic words that appear verbatim/i);
});

test('empty material does not invent a title', async () => {
  const { generateFallbackTitle, generateAiTitle, deriveTitle } = await titleModule;
  assert.equal(generateFallbackTitle({ generated: '', source: '' }), null);
  assert.equal(deriveTitle({ markdown: '', html: '' }), null);
  assert.equal(await generateAiTitle({ generated: '', source: '', callAPI: async () => 'Four Word Fake Title' }), null);
});

test('AI title generation forwards cancellation instead of silently falling back', async () => {
  const { generateAiTitle } = await titleModule;
  const controller = new AbortController();
  let receivedSignal;
  const pending = generateAiTitle({
    generated: '<h1>Causes of the French Revolution</h1><p>Social inequality led to revolution.</p>',
    source: 'The French Revolution began in 1789 because of social inequality.',
    callAPI: (prompt, system, onProgress, opts) => {
      receivedSignal = opts.signal;
      return new Promise((resolve, reject) => {
        opts.signal.addEventListener('abort', () => reject(new Error('Generation stopped')), { once: true });
      });
    },
    signal: controller.signal
  });
  assert.equal(receivedSignal, controller.signal);
  controller.abort();
  await assert.rejects(pending, /Generation stopped/);
});

test('legacy bridge exposes only the narrow title API', () => {
  const bridge = fs.readFileSync('assets/js/legacy-title-bridge.js', 'utf8');
  assert.match(bridge, /from '\.\/core\/title-generator\.js'/);
  assert.match(bridge, /window\.KyroTitleGenerator = api/);
  assert.match(bridge, /kyro:titlegeneratorready/);
  assert.doesNotMatch(bridge, /DocuMindSave|callAPI|localStorage|indexedDB/i);
});
