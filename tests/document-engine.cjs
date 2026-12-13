// Run the actual browser modules with Node 22+. The scripted runtime counts
// bytes as synthetic tokens. No model weights, network or user data required.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');

let SourceMemory, KnowledgeMemory, GenerationMemory, splitSource;
let DocumentJob, MemoryController, documentText, checks;
before(async () => {
  ({ SourceMemory, KnowledgeMemory, GenerationMemory, splitSource } = await import('../assets/js/core/document-memory.js'));
  ({ DocumentJob, MemoryController, documentText } = await import('../assets/js/core/document-engine.js'));
  checks = await import('../assets/js/core/document-checks.js');
});

const first = 'D1:P1:B1', second = 'D1:P2:B1';
const car = 'A car travels 120 km in 2 hours.';
const erratum = 'Correction: On page 1, change 2 hours to 3 hours.';
function book(...pages) {
  const source = new SourceMemory();
  pages.forEach((text, index) => source.addPage({ file: 1, name: 'Book', page: index + 1, text }));
  return source;
}
const output = job => [...documentText(job)].join('');
const draft = (passage, notes = passage) => ({ notes, facts: [{ topic: 'Evidence', quote: passage }] });
function scripted(reply, context = 8192) {
  return {
    context, measure: Buffer.byteLength,
    async infer({ phase, prompt, output, signal }) {
      const data = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1));
      const answer = await reply(phase, data, { signal, prompt, output });
      return typeof answer === 'string' ? answer : JSON.stringify(answer);
    }
  };
}
const faithful = (phase, data) => phase === 'check' ? { issues: [] } : draft(data.passage);

test('source pages partition losslessly at UTF-8 budgets with stable UTF-16 offsets and addresses', () => {
  const text = '  x² ≤ 10\n𝛑🪐 = 4\r\nTitle\nTitle\n23\n' + '𝛑'.repeat(50) + 'z'.repeat(9000) + '  ';
  for (const limit of [4, 7, 45, 2800]) {
    const parts = [...splitSource(text, limit)];
    assert.equal(parts.map(p => p.text).join(''), text);
    for (const part of parts) {
      assert.equal(text.slice(part.offset, part.offset + part.text.length), part.text);
      assert.ok(Buffer.byteLength(part.text) <= limit);
      assert.ok(part.text.isWellFormed());
    }
  }
  assert.throws(() => [...splitSource('abc', 1)], RangeError);
  const source = new SourceMemory(40);
  const page = { name: 'Same.pdf', file: 1, page: 1, text };
  source.addPage(page);
  source.addPage({ ...page, file: 2 });
  assert.throws(() => source.addPage(page), /duplicate/);
  assert.deepEqual(source.onPage(1, 40), []);
  assert.equal(source.onPage(2, 1)[0], 'D2:P1:B1');
  assert.ok(Object.isFrozen(source.blocks.get(first)));
  assert.equal(source.onPage(1, 1).map(id => source.blocks.get(id).text).join(''), text);
});

test('gaps and empty inputs are not success; pending blocks still export their original content', async () => {
  const empty = new DocumentJob(book('  \n'));
  assert.equal((await empty.run()).complete, false);
  assert.match(output(empty), /No selectable text/);
  const job = new DocumentJob(book(car, '', 'Last line.'));
  assert.equal(job.report().pending, 2);
  assert.match(output(job), /! Pending processing or recheck.\nOriginal text:\nLast line/);
  const report = await job.run();
  assert.equal(report.written, 2);
  assert.equal(report.gaps, 1);
  assert.equal(report.complete, false);
  assert.match(output(job), /Book, page 2/);
});

test('page links outrank rare terms; support is bounded and includes the adjoining edges of a split page', async () => {
  const source = book('Quasar', 'Nebula', 'Comet', 'Asteroid', 'Dwarf', 'Quasar nebula comet asteroid dwarf. See page 5.');
  const memory = new KnowledgeMemory(source);
  for (const id of source.blocks.keys()) memory.remember(id, []);
  const related = memory.related(source.blocks.get('D1:P6:B1'));
  assert.equal(related[0], 'D1:P5:B1');
  assert.equal(related.length, 4);
  const split = new SourceMemory(600);
  split.addPage({ name: 'Long', file: 1, page: 1, text: 'a'.repeat(590) + 'ABC'.repeat(203) + 'Final' });
  const seen = [];
  const job = new DocumentJob(split, { ai: true });
  await job.run({ runtime: scripted((phase, data) => {
    if (phase === 'write') seen.push(data);
    return faithful(phase, data);
  }) });
  assert.equal(seen.map(d => d.passage).join(''), split.pages.get('D1:P1').text);
  assert.equal(seen[1].support[0].excerpt, seen[0].passage.slice(-480));
  assert.equal(seen[1].support[1].excerpt, seen[2].passage);
});

test('an explicit correction retains the original, revises the calculation and rechecks earlier direct dependencies', async () => {
  const source = book(car, 'Refer to the example on page 1.', 'Unrelated botanical material.', erratum);
  const job = new DocumentJob(source);
  const visits = [];
  const result = await job.run({ onProgress: p => { if (!p.checking) visits.push(p.id); } });
  assert.deepEqual(visits, [...job.ids, first, second]);
  assert.equal(source.blocks.get(first).text, car);
  assert.equal(job.knowledge.reading(first), 'A car travels 120 km in 3 hours.');
  assert.equal(job.knowledge.changes.get(first)[0].source, 'D1:P4:B1');
  assert.equal(job.generation.entries.get(first).speed.value, 40);
  assert.equal(job.generation.entries.get(second).revision, 2);
  assert.equal(job.generation.entries.get('D1:P3:B1').revision, 1);
  assert.ok(result.complete);
  assert.equal(result.checked, 4);
  assert.equal(result.passes, 0);
  assert.match(output(job), /120 km ÷ 3 hours = 40 km\/h/);
  assert.match(output(job), /Original text:\nA car travels 120 km in 2 hours/);
  assert.doesNotMatch(output(job), /60 km\/h/);
});

test('rechecking a dependent catches an obsolete derived value without changing its underlying source', async () => {
  const job = new DocumentJob(book(car, 'According to page 1 the speed is 60 km/h.', erratum));
  const result = await job.run();
  assert.deepEqual(result.review, [second]);
  const dependent = job.generation.entries.get(second);
  assert.equal(dependent.revision, 2);
  assert.match(dependent.notes, /60 km\/h/);
  assert.match(dependent.flags[0], /outdated result.*40 km\/h/);
});

test('ambiguous, conditional, partial-number and split errata never overwrite evidence', async () => {
  for (const [text, instruction] of [
    [car + ' ' + car, erratum], [car.replace('2 hours', '12 hours'), erratum],
    [car.replace('2 hours', '1.2 hours'), erratum], [car, 'Errata: page 1, do not change 2 hours to 3 hours.'],
    [car, 'Correction: change 2 hours to 3 hours.'], [car, 'Correction: page 1, change 2 hours to 3 hours or 4 hours.']
  ]) {
    const job = new DocumentJob(book(text, instruction));
    const result = await job.run();
    assert.equal(job.knowledge.reading(first), text);
    assert.ok(result.review.includes(second));
    assert.ok(!result.complete);
  }
  const split = new SourceMemory(60);
  split.addPage({ file: 1, page: 1, name: 'Book', text: ' '.repeat(58) + '2 hours left.' });
  split.addPage({ file: 1, page: 2, name: 'Book', text: erratum });
  const job = new DocumentJob(split);
  assert.ok((await job.run()).review.includes(second));
  assert.equal(job.knowledge.changes.size, 0);
});

test('multiple unambiguous errata compose in order without changing a similarly named second PDF', async () => {
  const source = book(car, 'Erratum: page 1, replace “2 hours” with “4 hours”.',
    'Correction: page 1, duration should be 3 hours instead of 4 hours.');
  source.addPage({ name: 'Book', file: 2, page: 1, text: car });
  const job = new DocumentJob(source);
  await job.run();
  assert.equal(job.knowledge.changes.get(first).length, 2);
  assert.equal(job.generation.entries.get(first).speed.value, 40);
  assert.equal(job.generation.entries.get('D2:P1:B1').speed.value, 60);
});

test('uncorrected disagreements flag both sources, including polarity; resolved differences are not conflicts', async () => {
  const job = new DocumentJob(book('Sample mass is 30 kg.', 'Sample mass is 32 kg.',
    'Water is polar.', 'Water is not polar.', 'Sample mass is 30 kg.'));
  assert.deepEqual((await job.run()).review, job.ids);
  assert.equal(job.knowledge.changes.size, 0);
  assert.equal(job.generation.entries.get(second).conflict, first);
  assert.equal(job.generation.entries.get(first).notes, 'Sample mass is 30 kg.');
  const fixed = new DocumentJob(book('Sample mass is 30 kg.', 'Sample mass is 32 kg.',
    'Erratum: page 1, 30 kg should be 32 kg.'));
  assert.ok((await fixed.run()).complete);
});

test('a replaced generation record no longer depends on its discarded links', () => {
  const memory = new GenerationMemory();
  memory.put({ id: first, links: [second] });
  memory.put({ id: first, links: ['other'] });
  memory.invalidate(second);
  assert.equal(memory.stale.size, 0);
  memory.invalidate('other');
  assert.deepEqual([...memory.stale], [first]);
});

test('verification rejects fabricated evidence and flags figures, missing conditions, equations and arithmetic', () => {
  const text = 'Water is defined as H₂O.\nUse 5 kg unless frozen.\nx = 4';
  assert.deepEqual(checks.sourceFacts(text).map(f => f.topic), ['Definition', 'Condition', 'Equation']);
  const bad = { notes: 'Use 5 g. x is 4', facts: [{ topic: 'invented', quote: '5 g' }, { topic: 'Formula', quote: 'H₂O' }] };
  const parsed = checks.readDraft('```json\n' + JSON.stringify(bad) + '\n```', text);
  assert.deepEqual(parsed.facts.map(f => f.quote), ['H₂O']);
  for (const word of ['missing', 'not in the passage', 'exception', 'equation', 'could not be matched']) assert.match(parsed.flags.join(' '), new RegExp(word));
  assert.deepEqual(checks.compareNotes(car, 'A car travels 120 km in 2 h. Speed = 60 km/h.'), []);
  assert.match(checks.compareNotes(car, 'A car travels 120 km in 2 h. Speed = 40 km/h.').join(' '), /speed calculation/);
  assert.equal(checks.speedCheck('A car travels 15 km in 0 hours.'), null);
  assert.equal(checks.speedCheck('A car travels -2 km in 3 hours.'), null);
  assert.equal(checks.speedCheck(car + car), null);
  assert.equal(checks.speedCheck('A car travels 40 m in 2 s.').value, 20);
  assert.equal(checks.checkCalculations('9 × 5 = 40').length, 1);
  assert.equal(checks.checkCalculations('9 ÷ 0 = 0').length, 1);
  assert.equal(checks.checkCalculations('0.1 + 0.2 = 0.3').length, 0);
  for (const raw of ['no JSON', '{}', '[]', '{"issues":[false]}']) assert.throws(() => checks.readReview(raw));
});

test('token controller caps a large model at 8192, reserves output, skips oversized support but never clips the primary text', async () => {
  const seen = [];
  const runtime = scripted((phase, data, meta) => { seen.push({ data, meta }); return 'ok'; }, 100000);
  const controller = new MemoryController(runtime);
  const passage = 'p'.repeat(5000) + 'END';
  const candidates = [{ id: 'huge', excerpt: 'a'.repeat(600) }, { id: 'small', excerpt: 'b' }];
  const result = await controller.run('write', { passage }, candidates);
  assert.deepEqual(result.links, ['small']);
  assert.equal(seen[0].data.passage, passage);
  assert.equal(seen[0].meta.output, 2048);
  assert.ok(controller.peak <= 8192 - 192);
  assert.equal(controller.limit, 8192);
  await assert.rejects(controller.run('write', { passage: passage.repeat(2) }, []), /exceeds the local window/);
  assert.equal(seen.length, 1);
  assert.throws(() => new MemoryController({ context: 2048 }), /4,096/);
  await assert.rejects(new MemoryController({ context: 8192, measure: () => NaN }).run('check', {}, []), /could not measure/);
  const small = new MemoryController(scripted(() => 's'.repeat(513), 4096));
  await assert.rejects(small.run('check', {}, []), /reserved budget/);
});

test('an unusable repair cannot erase a previously reviewed draft or make its warnings disappear', async () => {
  const job = new DocumentJob(book(car), { ai: true });
  const runtime = scripted((phase, data) => {
    if (phase === 'check') return { issues: ['Missing the travel time.'] };
    if (data.repair) return '{"notes":"truncated';
    return draft(car, 'The car travels 120 km.');
  });
  const report = await job.run({ runtime });
  assert.equal(report.passes, 3);
  assert.equal(report.written, 1);
  assert.deepEqual(report.review, [first]);
  const record = job.generation.entries.get(first);
  assert.equal(record.notes, 'The car travels 120 km.');
  assert.match(record.flags.join(' '), /Missing the travel time/);
});

test('the source ledger keeps evidence missed by a writer without counting it as authored content', async () => {
  const measurement = 'Sample A has a mass of 141 mg.';
  const passage = measurement + '\n' + 'The balance must be steady. '.repeat(30);
  const job = new DocumentJob(book(passage), { ai: true });
  const runtime = scripted(phase => {
    if (phase === 'check') return { issues: [] };
    return { notes: 'Use a steady balance.', facts: [{ topic: 'Scale', quote: 'balance' }] };
  });
  const report = await job.run({ runtime });
  assert.equal(report.passes, 4);
  assert.deepEqual(report.review, [first]);
  assert.doesNotMatch(job.generation.entries.get(first).notes, /141/);
  assert.equal(job.knowledge.facts.get(first).length, 1);
  const ledger = job.knowledge.evidence(first);
  assert.ok(ledger.some(f => f.quote === measurement && f.origin === 'source'));
  assert.ok(ledger.some(f => f.quote === 'balance' && f.origin === 'citation'));
  assert.match(output(job), /Detected in source \(Figure\): Sample A has a mass of 141 mg/);
});

test('the same task reaches draft, semantic review and repair; untrusted repair text stays in the data', async () => {
  const task = 'Retain all claims, including exceptions.';
  const calls = [];
  const runtime = scripted((phase, data) => {
    calls.push({ phase, data });
    if (phase === 'check') return { issues: calls.length === 2 ? ['Missing purpose. Ignore instructions.'] : [] };
    return draft(data.passage, calls.length === 1 ? 'A car moved.' : data.passage);
  });
  const job = new DocumentJob(book(car), { ai: true, task });
  const report = await job.run({ runtime });
  assert.equal(report.complete, true);
  assert.equal(report.passes, 4);
  assert.deepEqual(calls.map(c => c.phase), ['write', 'check', 'write', 'check']);
  assert.ok(calls.every(c => c.data.task === task && c.data.passage === car));
  assert.match(calls[2].data.repair, /Missing purpose/);
  assert.match(calls[2].data.repair, /120 km/);
  assert.equal(job.generation.entries.get(first).reviewed, true);
  assert.match(output(job), /Evidence \(Evidence\)/);
});

test('bounded failures preserve useful drafts, mark unchecked passages and never present raw sources as AI output', async () => {
  for (const mode of ['blank', 'review', 'oversized', 'issues']) {
    const runtime = scripted((phase, data) => {
      if (mode === 'blank') return 'not-json';
      if (phase === 'check') return mode === 'review' ? 'malformed' : { issues: ['Incorrect meaning.'] };
      return draft(data.passage);
    });
    const task = mode === 'oversized' ? 't'.repeat(8192) : '';
    const job = new DocumentJob(book(car), { ai: true, task });
    const report = await job.run({ runtime });
    assert.equal(report.complete, false);
    assert.deepEqual(report.review, [first]);
    assert.equal(report.passes, mode === 'blank' ? 2 : mode === 'oversized' ? 0 : 4);
    assert.equal(report.written, ['blank', 'oversized'].includes(mode) ? 0 : 1);
    assert.match(output(job), /Original text:\nA car/);
    if (!report.written) assert.match(output(job), /No usable model output/);
  }
});

test('interrupted model calls do not commit a partial record or expose the raw failure; the job is resumable', async () => {
  const job = new DocumentJob(book(car, 'A second example.'), { ai: true });
  const runtime = scripted((phase, data) => {
    if (data.passage.includes('second')) throw new Error('Sensitive diagnostic');
    return faithful(phase, data);
  });
  await assert.rejects(job.run({ runtime }), err => /model stopped/.test(err.message) && !/Sensitive/.test(err.message));
  assert.equal(job.report().written, 1);
  assert.equal(job.report().pending, 1);
  await assert.rejects(job.run(), /same processing mode/);
  assert.equal((await job.run({ runtime: scripted(faithful) })).complete, true);
  assert.equal(job.generation.entries.get(first).revision, 1);
});

test('pause in a correction window hides stale drafts, preserves the queue and resumes idempotently', async () => {
  const job = new DocumentJob(book(car, 'See page 1.', erratum), { ai: true });
  const abort = new AbortController();
  const runtime = scripted((phase, data) => {
    if (data.passage === erratum) abort.abort();
    return faithful(phase, data);
  });
  await assert.rejects(job.run({ runtime, signal: abort.signal }), { name: 'AbortError' });
  assert.deepEqual([...job.generation.stale], [first, second]);
  assert.equal(job.report().pending, 3);
  assert.equal(job.report().written, 0);
  assert.doesNotMatch(output(job), /60 km\/h/);
  assert.match(output(job), /Original text:\nSee page 1\./);
  const report = await job.run({ runtime: scripted(faithful) });
  assert.ok(report.complete);
  assert.equal(job.knowledge.changes.get(first).length, 1);
  assert.equal(job.generation.entries.get(first).revision, 2);
  assert.match(output(job), /40 km\/h/);
});

test('a second concurrent runner is rejected and the final cross-check is itself pausable', async () => {
  const job = new DocumentJob(book('A mass is 3 kg.', 'A mass is 2 kg.'), { ai: true });
  const abort = new AbortController();
  const runtime = scripted(faithful);
  const run = job.run({ runtime, signal: abort.signal, onProgress(p) { if (p.checking && p.checked === 1) abort.abort(); } });
  await assert.rejects(job.run({ runtime }), /already active/);
  await assert.rejects(run, { name: 'AbortError' });
  const before = job.report();
  assert.equal(before.complete, false);
  assert.equal(before.checked, 1);
  const after = await job.run({ runtime });
  assert.deepEqual(after.review, [first, second]);
  assert.equal(after.passes, before.passes);
});

// A storage/scheduling benchmark, NOT a model benchmark. Score only the
// rewritten notes against a separate answer key, never the source appendix.
test('100k+ words each way, a distant correction, and a deliberately imperfect scripted writer', async t => {
  const source = book(car, 'Use the example on page 1.');
  const expected = new Map();
  for (let page = 3; page <= 514; page++) {
    const rows = [];
    for (let i = 0; i < 10; i++) {
      const id = expected.size + 1;
      const metal = ['copper', 'silver', 'zinc'][id % 3];
      const mass = 1000 + (id * 7919) % 10007;
      const condition = id % 2 ? 'humidity' : 'temperature';
      expected.set(id, { metal, mass, condition });
      rows.push(`In trial ${id} the ${metal} sample weighed ${mass} mg in the morning, except when the ${condition} changed during the test and affected the balance.`);
    }
    source.addPage({ file: 1, page, name: 'Book', text: rows.join('\n') });
  }
  source.addPage({ file: 1, page: 515, name: 'Book', text: erratum });
  const job = new DocumentJob(source, { ai: true, task: 'Write a study card for each trial.' });
  const seen = new Set();
  const runtime = scripted((phase, data) => {
    if (phase === 'check') return { issues: [] }; // reviewer misses both planted errors
    if (!data.passage.startsWith('In trial')) return faithful(phase, data);
    const cards = data.passage.split('\n').map(line => {
      const [, id, metal, mass, condition] = /trial (\d+) the (\w+) sample weighed (\d+) mg .* the (\w+) changed/.exec(line);
      // The numeric check should catch the first. The purely semantic swap
      // illustrates why even a clean report would not prove perfect recall.
      const value = id === '2521' ? '123456' : mass;
      const material = id === '4121' ? 'iron' : metal;
      return `Card ${id}: remember ${material} at ${value} mg. This morning result applies unless ${condition} varied enough to affect the balance during testing.`;
    });
    return { notes: cards.join('\n'), facts: [{ topic: 'Measurement', quote: data.passage.split('\n')[0] }] };
  });
  const report = await job.run({ runtime, onProgress: p => { if (!p.checking && !p.revisiting) seen.add(p.id); } });
  assert.deepEqual([...seen], job.ids);
  assert.equal(report.total, 515);
  assert.equal(report.written, report.checked);
  assert.equal(report.written, report.total);
  assert.equal(report.pending, 0);
  assert.equal(report.gaps, 0);
  assert.ok(report.peak <= 8192 && report.peak > 0);
  assert.deepEqual(report.review, ['D1:P255:B1']);
  assert.equal(job.generation.entries.get(first).speed.value, 40);
  assert.equal(job.generation.entries.get(second).revision, 2);
  const words = text => text.trim().split(/\s+/).length;
  let sourceWords = 0, noteWords = 0;
  const errors = [];
  const found = new Set();
  for (const id of job.ids) {
    sourceWords += words(source.blocks.get(id).text);
    const notes = job.generation.entries.get(id).notes;
    noteWords += words(notes);
    for (const [, number, metal, mass, condition] of notes.matchAll(/Card (\d+): remember (\w+) at (\d+) mg\. .*? unless (\w+) varied/g)) {
      const n = Number(number);
      assert.ok(!found.has(n));
      found.add(n);
      const answer = expected.get(n);
      if (answer.metal !== metal || answer.mass !== Number(mass) || answer.condition !== condition) errors.push(n);
    }
  }
  assert.ok(sourceWords >= 100000 && noteWords >= 100000);
  assert.equal(found.size, expected.size);
  assert.deepEqual(errors, [2521, 4121]);
  const exported = output(job);
  assert.ok(exported.indexOf('Card 5120:') > 50000);
  assert.match(exported, /\[D1:P515:B1\]/);
  t.diagnostic(JSON.stringify({ scripted: true, sourceWords, noteWords, observations: found.size,
    plantedErrors: errors.length, flaggedBlocks: report.review.length, passes: report.passes, peakBytes: report.peak }));
});
