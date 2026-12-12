import test from 'node:test'; import assert from 'node:assert/strict'; import {execute} from '../js/tools/datetime.js';
test('datetime returns ISO and localized formatted date',async()=>{const result=await execute({date:'2025-01-02T03:04:05Z',locale:'en-US',timeZone:'UTC'});assert.equal(result.iso,'2025-01-02T03:04:05.000Z');assert.ok(result.formatted);});
test('datetime rejects invalid date',async()=>assert.rejects(()=>execute({date:'not-a-date'})));
