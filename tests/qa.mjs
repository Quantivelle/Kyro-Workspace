import test from 'node:test';
import assert from 'node:assert/strict';
import { answerQuestion, retrieve } from '../js/pipeline/qa.js';

test('retrieval fallback exposes the matched source parts in its answer', async () => {
  const parts = Array.from({ length: 10 }, (_, index) => ({ index, status: 'processed', processedText: index === 2 ? 'Photosynthesis chlorophyll converts sunlight into chemical energy.' : index === 6 ? 'Chlorophyll absorbs blue and red wavelengths during photosynthesis.' : `Unrelated subject matter for section ${index} about ancient history and geography.` }));
  const calls = [];
  const result = await answerQuestion({ question: 'How does chlorophyll contribute to photosynthesis?', parts, contextLimit: 100, outputReserve: 0, minParts: 2, maxParts: 4, provider: 'mock', providers: { mock: async messages => { calls.push(messages); return { choices: [{ message: { content: 'It absorbs light energy.' } }] }; } } });
  assert.equal(calls.length, 1);
  assert.match(result.answer, /^Answered from Parts 3, 7 \(most relevant\)\./);
  assert.deepEqual(result.sources, [3, 7]);
});

test('BM25-lite prioritizes exact query matches', () => {
  const parts = [{ index: 0, processedText: 'ordinary notes' }, { index: 3, processedText: 'mitochondria cellular respiration ATP production' }, { index: 7, processedText: 'ATP is produced in mitochondria through respiration' }];
  const selected = retrieve('mitochondria ATP respiration', parts, { contextLimit: 1000, outputReserve: 0 }).map(p => p.index);
  assert.deepEqual(selected.sort((a, b) => a - b), [0, 3, 7]);
  assert.ok(selected.includes(3) && selected.includes(7));
});
