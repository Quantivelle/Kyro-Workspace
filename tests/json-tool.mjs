import test from 'node:test';
import assert from 'node:assert/strict';
import { execute, MAX_JSON_BYTES } from '../js/tools/json-tool.js';

test('happy path parses, queries nested dot and bracket paths, and stringifies', async () => {
  const source = '{"a":{"b":[{"c":7}]},"label":"ok"}';
  assert.deepEqual(await execute({ operation: 'parse', json: source }), { ok: true, result: { a: { b: [{ c: 7 }] }, label: 'ok' } });
  assert.deepEqual(await execute({ operation: 'query', json: source, path: 'a.b[0].c' }), { ok: true, result: 7 });
  assert.deepEqual(await execute({ operation: 'query', json: source, path: 'label' }), { ok: true, result: 'ok' });
  assert.deepEqual(await execute({ operation: 'stringify', value: { answer: 42 } }), { ok: true, result: '{"answer":42}' });
});

test('parse refuses prototype-related keys before path access', async () => {
  const result = await execute({ operation: 'parse', json: '{"__proto__":{"x":1}}' });
  assert.equal(result.ok, false);
  assert.match(result.error, /Forbidden object key: __proto__/);
});

test('stringify reports a named cyclic-reference error', async () => {
  const value = {}; value.self = value;
  const result = await execute({ operation: 'stringify', value });
  assert.equal(result.ok, false);
  assert.match(result.error, /^JsonCycleError:/);
});

test('oversized JSON input returns a named size error', async () => {
  const result = await execute({ operation: 'parse', json: `"${'x'.repeat(MAX_JSON_BYTES)}"` });
  assert.equal(result.ok, false);
  assert.match(result.error, /^JsonSizeError:/);
});

test('Function and eval text inside valid string values is accepted as data', async () => {
  const result = await execute({ operation: 'parse', json: '{"functionText":"Function(\\\"return 1\\\")()","evalText":"eval(\\\"1+1\\\")"}' });
  assert.equal(result.ok, true);
  assert.equal(result.result.functionText, 'Function("return 1")()');
  assert.equal(result.result.evalText, 'eval("1+1")');
});

test('stringify refuses non-JSON values with a named error and never throws', async () => {
  const result = await execute({ operation: 'stringify', value: { fn() {} } });
  assert.equal(result.ok, false);
  assert.match(result.error, /^JsonSerializationError:/);
});
