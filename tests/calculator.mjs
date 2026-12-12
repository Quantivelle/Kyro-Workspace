import test from 'node:test';
import assert from 'node:assert/strict';
import { execute } from '../js/tools/calculator.js';

test('calculator evaluates the allowlisted arithmetic grammar', async () => {
  assert.deepEqual(await execute({ expression: '2 + 3 * (4 - 1)' }), { result: 11 });
  assert.equal((await execute({ expression: '2 ** 3 ** 2' })).result, 512);
  assert.equal((await execute({ expression: '-.5 + 1e2' })).result, 99.5);
});

test('calculator rejects execution, imports, property access, and constructor escape vectors', async () => {
  const blocked = [
    'Function("return 1")()', 'eval("1+1")', 'import("node:fs")',
    '({}).prototype', '({}).constructor.constructor("return 1")()',
    'globalThis.process', '1; alert(1)', 'Math.max(1,2)', '1 / 0'
  ];
  for (const expression of blocked) await assert.rejects(() => execute({ expression }), undefined, expression);
});

test('calculator bounds work and rejects malformed expressions', async () => {
  await assert.rejects(() => execute({ expression: '2 ** 1001' }));
  await assert.rejects(() => execute({ expression: '1 + ' }));
  await assert.rejects(() => execute({ expression: '1'.repeat(501) }));
});
