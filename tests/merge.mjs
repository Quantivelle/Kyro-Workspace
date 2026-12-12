import test from 'node:test';
import assert from 'node:assert/strict';
import { merge } from '../js/pipeline/merge.js';

const response = content => ({ choices: [{ message: { content } }] });

test('merge runs N-1 seams, preserves every untouched middle byte, and sends one bounded metadata call', async () => {
  const parts = Array.from({ length: 4 }, (_, index) => {
    const middle = `PART-${index}-UNTOUCHED-${'x'.repeat(1200)}`;
    const overlapTail = index ? 'same repeated overlap sentence.' : '';
    return { index, processedText: index ? `${overlapTail}\n${middle}` : `${middle} ${overlapTail}`, overlapTail, status: 'processed', metadataCard: { part: index, headings: [`H${index}`], key_formulas: [], summary: `Card ${index}` } };
  });
  const calls = { seams: 0, master: 0, masterTokenEstimate: null };
  const providers = {
    groq: async (messages, opts) => { assert.equal(messages.length, 1); assert.equal(opts.stage, 'seam'); calls.seams++; return response('seam repaired'); },
    gemini: async (messages, opts) => { assert.equal(messages.length, 1); assert.equal(opts.stage, 'master-index'); calls.master++; calls.masterTokenEstimate = Math.ceil(messages[0].content.length / 4); return response('# Master Introduction\n\n## Contents\n'); }
  };
  const records = new Map(parts.map(p => [p.index, p]));
  const store = { getAllParts: async () => [...records.values()], replacePart: async (i, changes) => records.set(i, { ...records.get(i), ...changes }) };
  const result = await merge({ parts, store, providers, now: new Date('2026-12-13T00:00:00Z') });
  assert.equal(calls.seams, parts.length - 1);
  assert.equal(calls.master, 1);
  assert.ok(calls.masterTokenEstimate <= 1700);
  for (let i = 0; i < parts.length; i++) {
    const unique = `PART-${i}-UNTOUCHED-${'x'.repeat(1200)}`;
    assert.ok(result.markdown.includes(unique), `part ${i} unique content is byte-identical and present`);
    const original = parts[i].processedText;
    const middle = original.slice(Math.floor(original.length * 0.05), Math.ceil(original.length * 0.95));
    assert.ok(result.markdown.includes(middle), `part ${i} middle 90% remains byte-identical`);
  }
  assert.deepEqual(Object.keys(JSON.parse(result.json)).sort(), ['failedParts', 'masterIndex', 'parts']);
  assert.deepEqual(JSON.parse(result.json).failedParts, []);
  assert.equal(JSON.stringify(JSON.parse(result.json)).includes('UNTOUCHED'), false);
});
