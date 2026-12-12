import test from 'node:test';
import assert from 'node:assert/strict';
import { merge } from '../js/pipeline/merge.js';

test('failed part is positioned inline, listed in the summary and metadata, and adjacent seams are skipped', async () => {
  const parts = [
    { index: 0, status: 'processed', processedText: 'First successful section.', metadataCard: { part: 0, headings: [], key_formulas: [], summary: '' } },
    { index: 1, status: 'failed', metadataCard: { part: 1, headings: [], key_formulas: [], summary: '' } },
    { index: 2, status: 'processed', processedText: 'Last successful section.', metadataCard: { part: 2, headings: [], key_formulas: [], summary: '' } }
  ];
  let seams = 0;
  const result = await merge({ parts, providers: { groq: async () => { seams++; return 'seam'; }, gemini: async () => '# Index' }, now: new Date('2026-12-13') });
  assert.equal(seams, 0);
  assert.deepEqual(result.skippedSeams, [0, 1]);
  assert.ok(result.markdown.indexOf('First successful section.') < result.markdown.indexOf('<!-- PART 2 FAILED — retry available -->'));
  assert.match(result.markdown, /## Parts needing retry[\s\S]*Part 2: Re-run with a valid key to fill/);
  assert.deepEqual(JSON.parse(result.json).failedParts, [1]);
});
