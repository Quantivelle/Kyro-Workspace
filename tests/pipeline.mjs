import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/pipeline/constants.js';
import { getProviderForSlot } from '../js/pipeline/router.js';
import { split } from '../js/pipeline/splitter.js';
import { dispatch } from '../js/pipeline/dispatcher.js';

test('provider routing uses pre/post activation split and forced reduced mode', () => {
  const storage = { getItem: () => null };
  assert.deepEqual(Array.from({length:17}, (_,i)=>getProviderForSlot(i, new Date('2026-12-13T23:59:59Z'), storage)).reduce(count, {}), { openrouter:2, groq:5, gemini:10 });
  assert.deepEqual(Array.from({length:17}, (_,i)=>getProviderForSlot(i, new Date('2026-12-14T00:00:00Z'), storage)).reduce(count, {}), { openrouter:2, groq:2, gemini:13 });
  assert.equal(getProviderForSlot(4, new Date('2026-12-13'), { getItem: ()=>'1' }), 'gemini');
});
function count(acc, p) { acc[p]=(acc[p]||0)+1; return acc; }

test('splitter uses one part for small input and never exceeds 17', () => {
  assert.equal(split('Short paragraph.').length, 1);
  const giant = ('Paragraph with many words and facts. '.repeat(100000));
  const parts = split(giant, 10000000, { now: new Date('2026-12-14'), logger: { info(){} } });
  assert.equal(parts.length, CONFIG.TOTAL_PARTS_CAP);
  assert.equal(new Set(parts.map(p=>p.index)).size, 17);
  assert.ok(parts.every(p=>p.status === 'unprocessed'));
});

test('dispatcher handles all assignments with no history, caps concurrent workers at providers, persists processed records', async () => {
  const parts = split('alpha facts\n\n'.repeat(100), 800, { now: new Date('2026-12-14'), logger: { info(){} } });
  const records = new Map(parts.map(p=>[p.index,p])); let active=0, max=0, calls=0;
  const store = { getAllParts: async()=>[...records.values()], replacePart: async(i, patch)=>records.set(i,{...records.get(i),...patch}) };
  const fake = async messages => { assert.ok(messages.length <= 2); active++; max=Math.max(max,active); calls++; await Promise.resolve(); active--; return { choices:[{message:{content:'REFINED TEXT: facts preserved\nMETADATA CARD (3 lines, JSON):\n{"part":0,"headings":[],"key_formulas":[],"summary":"Facts."}'}}] }; };
  const result = await dispatch({ store, providers:{openrouter:fake,groq:fake,gemini:fake}, quota:{beforeCall:async p=>({allowed:true,provider:p}),record:async()=>{}}, sleep:async()=>{}, now:()=>Date.now() });
  assert.equal(result.length, parts.length); assert.equal(result.filter(r=>r.status==='processed').length, parts.length);
  assert.ok(max <= 3); assert.equal(calls, parts.length); assert.ok([...records.values()].every(p=>p.status==='processed' && p.processedText));
});
