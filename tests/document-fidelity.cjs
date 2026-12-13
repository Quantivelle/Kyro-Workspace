// Node 22+, scripted runtimes. Counts here are UTF-8 bytes, not real tokens.
// The optional GGUF studies exercise the same production modules separately.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');

let SourceMemory, splitSource, DocumentJob, documentText, compareNotes, readDocuments, readPoints;
before(async () => {
  ({ SourceMemory, splitSource } = await import('../assets/js/core/document-memory.js'));
  ({ DocumentJob, documentText } = await import('../assets/js/core/document-engine.js'));
  ({ compareNotes, readPoints } = await import('../assets/js/core/document-checks.js'));
  ({ readDocuments } = await import('../assets/js/services/document-reader.js'));
});

const block = 'D1:P1:B1';
const clean = { issues: [] };
const cite = (notes, quote) => ({ notes, facts: [{ topic: 'Evidence', quote }] });
const study = job => [...documentText(job, { full: false })].join('');
const audit = job => [...documentText(job)].join('');
function book(pages, options = {}) {
  const source = new SourceMemory(2800, { perStatement: options.questions });
  pages.forEach((text, index) => source.addPage({ file: 1, name: 'Text', page: index + 1, text }));
  return new DocumentJob(source, { ai: true, ...options });
}
function model(reply) {
  return {
    context: 8192, measure: Buffer.byteLength,
    async infer({ format, phase, prompt }) {
      const input = prompt.endsWith('Output:') ? prompt.split('\nInput: ').at(-1).split('\n')[0] : prompt.split('\n').at(-1);
      const answer = await reply(format, JSON.parse(input), prompt, phase);
      return typeof answer === 'string' ? answer : JSON.stringify(answer);
    }
  };
}

test('a literal citation plus a rubber stamp cannot authorize a new explanation, quantity, property, relation or certainty', async () => {
  for (const [source, bad] of [
    ['Heat flows from the Sun to Earth.', 'Heat flows to the Sun from Earth.'],
    ['A car moved from Agra to Delhi.', 'The car moved from Delhi to Agra.'],
    ['Team X won the match.', 'Team Y won the match.'],
    ['The wire carries electricity.', 'The wire carries electricity. It does not.'],
    ['The frog is green. The leaf is green.', 'The frog is green. The leaf is green. A frog is a leaf.'],
    ['Iron forms rust when exposed to water.', 'Iron forms rust exposed to water.'],
    ['A metal wire carries electric current.', 'A metal wire always carries electric current because sparks generate energy.'],
    ['The Moon orbits Earth.', 'The Moon rapidly orbits Earth every week.'],
    ['A leaf produces starch.', 'A leaf produces starch. The leaf produces poison.'],
    ['Rina collected two apples.', 'Rina collected six full apples.'],
    ['The sun warms the soil.', 'Soil warms the sun.'],
    ['The pump sends water from tank A to tank B.', 'The pump sends water from tank B to tank A.'],
    ['At room temperature, water can evaporate.', 'At room temperature, water must evaporate.'],
    ['Plants may grow slowly.', 'Plants grow slowly.'],
    ['Rivers can flood.', 'All rivers can flood.'],
    ['Do not heat the metal. Do not cool the stone.', 'Do not heat the metal. Cool the stone.'],
    ['A leaf has a green surface. A root has a brown surface.', 'A leaf has a brown surface. A root has a green surface.']
  ]) {
    const job = book([source]);
    const report = await job.run({ runtime: model(format => format === 'check' ? clean : cite(bad, source)) });
    assert.deepEqual(report.review, [block], bad);
    assert.equal(job.studyText(block), '');
    assert.equal(report.tokens.released, 0);
    assert.ok(!study(job).includes(bad));
  }
});

test('an approved draft must account for a second non-numeric statement, not just the quoted first one', async () => {
  const first = 'Iron expands when heated.';
  const second = 'Copper conducts electricity.';
  for (const repaired of [false, true]) {
    const job = book([`${first} ${second}`]);
    const result = await job.run({ runtime: model((format, data) => {
      if (format === 'check') return clean;
      if (data.repair) assert.match(data.repair, /missing/);
      return cite(data.repair && repaired ? `${second} ${first}` : first, first);
    }) });
    assert.equal(result.complete, repaired);
    assert.equal(result.passes, 4);
    assert.equal(job.studyText(block), repaired ? `${second} ${first}` : '');
  }
});

test('numeric obligations include repeated readings, short labels, column order, precision, prefix case and exponents', () => {
  const samples = 'Sample A weighs 10 mg. Sample B weighs 10 mg.';
  const table = 'Station | Morning | Evening\nX | 5.5 g | 4 g\nY | 8 g | 7 g';
  for (const [source, bad] of [
    [samples, 'Sample A weighs 10 mg.'], [samples, samples.replace('B', 'A')],
    [samples, `${samples} Sample B weighs 10 mg.`],
    [table, table.replace('5.5 g | 4 g', '4 g | 5.5 g')],
    [table, table.replace('Morning | Evening', 'Evening | Morning')],
    [table, table.replace('X |', 'Z |')],
    ['Temperature rose from 20 °C to 45 °C.', 'Temperature rose from 45 °C to 20 °C.'],
    ['A: 5.00 µg. B: 5.0 µg.', 'A: 5.0 µg. B: 5.00 µg.'],
    ['Light intensity: 2.0 mW.', 'Light intensity: 2.0 MW.'],
    ['Rate: 4.5 × 10⁻⁶ mol/L.', 'Rate: 4.5 × 10⁻⁷ mol/L.'],
    ['Concentration: 1.2e-4 mg/mL.', 'Concentration: 1.2e-4 mg/L.'],
    ['Density: 10 kg m⁻³.', 'Density: 10 kg m⁻².'], ['Work: 40 N·m.', 'Work: 40 N·s.'],
    ['Acceleration: 9.8 m·s⁻².', 'Acceleration: 9.8 m·s⁻¹.'], ['T: 9 m s.', 'T: 9 ms.'],
    ['Pressure: 200 mm Hg.', 'Pressure: 200 mm hg.'],
    ['Volume: 180 cm³.', 'Volume: 180 cm².'], ['Mass: .5 g.', 'Mass: 5 g.'],
    ['Pressure: −320 kPa.', 'Pressure: 320 kPa.'], ['Gain: 9%.', 'Gain: 9‰.']
  ]) assert.ok(compareNotes(source, bad).length, bad);
  for (const [source, good] of [[samples, 'Sample B: 10 mg. Sample A: 10 mg.'], [table, table],
    ['Mass: 0.005 µg.', 'Mass: 0.005 μg.'], ['Time: 2 hours.', 'Time: 2 h.']]) {
    assert.deepEqual(compareNotes(source, good), [], good);
  }
});

const rows = ['Sample A weighs 124 mg.', 'Never weigh the samples during rain.', 'Sample B weighs 124 mg.',
  'The class records a second measurement after drying.'];
const trace = 'A B C '.repeat(50).trim();
const recover = (format, data) => {
  if (format === 'comparison') return { verdict: 'identical' };
  if (format === 'check') return clean;
  if (format === 'points') return { notes: data.passage, quote: data.passage[0] };
  return '{"notes":"incomplete';
};

test('detailed recovery uses every written group, with its own exact evidence and a final review of the joined body', async () => {
  const source = rows.join(' ');
  const task = 'Keep all figures and conditions.';
  const job = book([source], { detailed: true, task });
  const calls = [];
  const result = await job.run({ runtime: model((format, data) => {
    calls.push(format);
    assert.equal(data.task, task);
    if (format === 'write') {
      assert.equal(data.passage, source);
      return cite(rows[0], rows[0]);
    }
    assert.equal(data.support, undefined);
    if (format === 'check') {
      assert.equal(data.notes, rows.join('\n'));
      assert.equal(data.passage, data.notes);
      return clean;
    }
    if (data.passage.length === rows.length) return { notes: [rows[0]], quote: rows[0] };
    return recover(format, data);
  }) });
  assert.deepEqual(calls, ['write', 'points', 'points', 'points', 'check']);
  assert.equal(result.recovered, 1);
  assert.equal(result.partial, 0);
  assert.equal(result.complete, true);
  assert.equal(job.studyText(block), rows.join('\n'));
  assert.deepEqual(job.knowledge.facts.get(block).map(f => f.quote), [rows[0], rows[2]]);
  assert.deepEqual(result.tokens, { primary: Buffer.byteLength(source), released: Buffer.byteLength(rows.join('\n')),
    restated: Buffer.byteLength(rows.join('\n')) });
  assert.match(study(job), /Source wording/);
  assert.doesNotMatch(study(job), /Evidence|incomplete/);
});

test('raw letter sequences are scoped out explicitly; numerical rows and surrounding prose are never thrown away', async () => {
  const values = Array.from({ length: 55 }, (_, n) => `${n + 20} mg`).join(' ');
  const source = [rows[0], trace, rows[1], values, trace, rows[2], rows[3]].join('\n');
  const job = book([source], { detailed: true });
  const result = await job.run({ runtime: model(recover) });
  assert.equal(result.ready, 1);
  assert.equal(result.partial, 1);
  assert.equal(result.complete, false, 'a scoped note is not a complete transcription');
  assert.equal(job.studyText(block), [rows[0], rows[1], values, rows[2], rows[3]].join('\n'));
  assert.match(study(job), /2 coded rows in original/);
  assert.ok(!study(job).includes(trace));
  assert.ok(audit(job).includes(source));
});

test('no shortened, mixed, fabricated, uncited or rejected replacement can escape the study gate', async () => {
  const source = rows.join(' ');
  for (const kind of ['lost', 'extra', 'swap', 'duplicate', 'case', 'quote', 'malformed', 'veto', 'review']) {
    const job = book([source], { detailed: true });
    const report = await job.run({ runtime: model((format, data) => {
      if (format === 'write') return '{';
      if (format === 'check') return kind === 'veto' ? { issues: ['Incorrect meaning.'] } : kind === 'review' ? '{' : clean;
      if (!data.passage.includes(rows[2])) return recover(format, data);
      let notes = [...data.passage];
      if (kind === 'lost') notes.pop();
      if (kind === 'swap') notes = notes.map(line => line.replace('B', 'A'));
      if (kind === 'case') notes = notes.map(line => line.toLowerCase());
      if (kind === 'extra') notes.push('Sample C weighs 77 mg.');
      if (kind === 'duplicate') notes.push(rows[2]);
      if (kind === 'malformed') return '{';
      return { notes, quote: kind === 'quote' ? 'Sample B' : data.passage[0] };
    }) });
    assert.equal(report.ready, 0, kind);
    assert.equal(report.tokens.released, 0, kind);
    assert.deepEqual(report.review, [block]);
    assert.doesNotMatch(study(job), /Sample|weigh|124|77 mg/);
    assert.ok(audit(job).includes(source));
  }
  assert.equal(readPoints(JSON.stringify({ notes: [], quote: rows[0] }), rows, source), null);
});

test('one bounded recovery budget cannot explode on long lists, or replace a definition-linked application', async () => {
  const dense = Array.from({ length: 200 }, (_, i) => `R${i}: ${300 + i}.`).join('\n');
  for (const corrupt of [true, false]) {
    const job = book([dense], { detailed: true });
    const result = await job.run({ runtime: model(corrupt ? () => '{' : recover) });
    assert.equal(result.ready, corrupt ? 0 : job.ids.length);
    assert.equal(result.complete, !corrupt);
    assert.ok(job.ids.length > 1);
    assert.ok(result.passes <= job.ids.length * 14);
    assert.equal(job.ids.map(id => job.source.blocks.get(id).text).join(''), dense);
    if (!corrupt) assert.equal(job.ids.map(id => job.studyText(id)).join('\n'), dense);
  }
  const linked = book(['A club tag means extra library access.', 'Group Indigo earned a club tag.'], { detailed: true });
  const seen = [];
  await linked.run({ runtime: model((format, data) => {
    if (data.definitions) {
      seen.push(format);
      assert.notEqual(format, 'points');
      return format === 'check' ? clean : cite(data.passage, data.passage);
    }
    return recover(format, data);
  }) });
  assert.equal(linked.studyText('D1:P2:B1'), '');
  assert.equal(seen.length, 4);
});

test('pausing during a re-read commits no temporary groups and corrections replace, not add to, token totals', async () => {
  const source = 'Trial X lasted 12 hours. Trial Y lasted 9 hours.';
  const fix = 'Correction: On page 1, change 12 hours to 18 hours.';
  const job = book([source, fix], { detailed: true });
  const stop = new AbortController();
  await assert.rejects(job.run({ signal: stop.signal, runtime: model((format, data) => {
    if (format === 'points' && data.passage.length > 1) return '{';
    if (format === 'points' && data.passage[0].startsWith('Trial Y')) stop.abort();
    return recover(format, data);
  }) }), { name: 'AbortError' });
  assert.equal(job.generation.entries.size, 0);
  assert.equal(job.report().tokens.primary, 0);
  const result = await job.run({ runtime: model(recover) });
  assert.equal(result.complete, true);
  assert.equal(result.tokens.primary, Buffer.byteLength(source + fix));
  assert.equal(result.tokens.released, Buffer.byteLength(source + fix));
  assert.equal(job.generation.entries.get(block).revision, 2);
  assert.match(job.studyText(block), /18 hours/);
  assert.doesNotMatch(job.studyText(block), /12 hours/);
});

test('per-statement partition is lossless with repeated rows, separators, decimals, wrapped prose, UTF-8 and a hard byte budget', async () => {
  const text = ' \tA: 1.25 g.  A: 1.25 g.\r\n\r\nThe solar\nsystem is large.\n' + '🪐'.repeat(80) + '  ';
  for (const budget of [4, 19, 60, 2800]) {
    const pieces = [...splitSource(text, budget, true)];
    assert.equal(pieces.map(piece => piece.text).join(''), text);
    for (const piece of pieces) {
      assert.ok(piece.text.isWellFormed() && Buffer.byteLength(piece.text) <= budget);
      assert.equal(text.slice(piece.offset, piece.offset + piece.text.length), piece.text);
    }
  }
  const contents = 'The first rainfall measurement was 98 mm. The second was 150 mm.';
  const source = await readDocuments([{ name: 'Water', arrayBuffer() {} }], { perStatement: true, yieldFrame() {}, progress() {},
    openPdf: () => ({ numPages: 1, destroy() {}, getPage: () => ({ getTextContent: () => ({ items: [{ str: contents }] }) }) }) });
  assert.equal(source.blocks.size, 2);
  assert.equal([...source.blocks.values()].map(b => b.text).join(''), contents);
});

const reading = 'The annual rainfall recorded at North River station for the calendar year 2001 was 321 mm.';
const question = 'How much rain fell at North River station in 2001?';
const answer = 'North River station received 321 mm of rain that year.';
const pair = { question, answer, quote: 'North River station' };

test('both visible self-check fields must be generated on this visit and reviewed together; totals exclude retries, separators and citations', async () => {
  const job = book([reading], { questions: true, task: 'Please write revision cards.' });
  const calls = [];
  const result = await job.run({ runtime: model((format, data, prompt) => {
    calls.push(format);
    assert.equal(data.passage, reading);
    assert.match(prompt, /Please write revision cards/);
    assert.doesNotMatch(prompt, /reviewer invention/);
    if (format === 'question') return calls.length === 1 ? { ...pair, answer: answer.replace('321', '123') } : pair;
    assert.equal(data.question, question);
    assert.equal(data.answer, calls.length === 2 ? answer.replace('321', '123') : answer);
    return calls.length === 2 ? { issues: ['reviewer invention'] } : clean;
  }) });
  assert.equal(result.complete, true);
  assert.equal(result.pairs, 1);
  assert.equal(job.studyText(block), question + '\n' + answer);
  assert.deepEqual(calls, ['question', 'check', 'question', 'check']);
  assert.deepEqual(result.tokens, { primary: Buffer.byteLength(reading), released: Buffer.byteLength(question + answer), restated: 0 });
  assert.match(study(job), /Self-check/);
  assert.doesNotMatch(study(job), /Evidence|calendar|123 mm|reviewer invention/);
});

test('false premises, dropped dates, switched names, wrong units, missing answer fields and bad reviews block self-checks', async () => {
  for (const bad of [{ question: question.replace('rain', 'acid rain') }, { question: question.replace('in 2001', '') },
    { answer: answer.replace('River', 'Lake') }, { answer: answer.replace('321 mm', '321 cm') },
    { answer: 'North River station received rain.' }, { answer: '2001 year of rainfall' }, { answer: '321 mm.' },
    { answer: answer.replace('received', 'never received') },
    { answer: answer + '\nStudy hard!' }, { answer: null }, { question: '' }, { quote: 'station only' }, null]) {
    const job = book([reading], { questions: true });
    const result = await job.run({ runtime: model(format => format === 'question' ? { ...pair, ...bad } : bad ? clean : '{') });
    assert.equal(result.ready, 0, JSON.stringify(bad));
    assert.equal(result.pairs, 0);
    assert.equal(result.tokens.released, 0);
    assert.doesNotMatch(study(job), /station|rain|321/);
  }
});

test('a self-check is a question and an answer about the same statement, not merely a shared set of words', async () => {
  for (const [passage, ask, reply, valid] of [
    ['The Sun warms Earth.', 'What warms the Sun?', 'Earth warms the Sun.', false],
    ['The Sun warms Earth.', 'What warms the Sun?', 'Earth.', false],
    ['The Sun warms Earth.', 'What warms the Sun?', 'The Sun warms Earth.', false],
    ['Sample A weighs 100 mg.', 'How much does Sample A weigh?', 'Sample A weighs 100 mg and 100 mg.', false],
    ['Iron expands when heated.', 'What expands?', 'Iron expands.', false],
    ['Sample A weighs 77 mg.', 'How much does Sample B weigh?', 'Sample B weighs 77 mg.', false],
    ['The coil has a length of 11 cm.', 'How long is the coil?', 'The coil has a length of 12 cm.', false],
    ['Chlorophyll is green.', 'What colour is chlorophyll?', 'It is green.', true],
    ['The annual snowfall recorded at North River station for the calendar year 2019 was 23 cm.',
      'How much snow fell at North River station in 2019?', 'North River station received 23 cm of snow that year.', true]
  ]) {
    const job = book([passage], { questions: true });
    const report = await job.run({ runtime: model(format => format === 'question' ? { question: ask, answer: reply, quote: passage } : clean) });
    assert.equal(report.ready, Number(valid), ask);
    assert.equal(job.studyText(block), valid ? `${ask}\n${reply}` : '');
  }
});

test('focused questions are local to the target; a linked use still requires an explained note, not a bare question', async () => {
  const job = book([reading + ' Cotton grows in warm regions.'], { focus: 'rainfall', questions: true });
  const result = await job.run({ runtime: model((format, data) => {
    assert.equal(data.focus, 'rainfall');
    assert.equal(data.passage, reading);
    return format === 'check' ? clean : pair;
  }) });
  assert.equal(result.pairs, 1);
  assert.equal(result.outside, 1);
  assert.equal(result.tokens.primary, Buffer.byteLength(reading));
  assert.doesNotMatch(study(job), /Cotton/);
  const meaning = 'A new label means a blue square.';
  const use = 'The class saw a new label.';
  const linked = book([meaning, use], { questions: true });
  await linked.run({ runtime: model((format, data) => {
    if (format === 'check') return clean;
    if (data.passage === use) {
      assert.equal(format, 'retry');
      assert.equal(data.definitions['new label'], 'a blue square');
      return cite('The class saw a new label (a blue square).', use);
    }
    return { question: 'What does a new label mean?', answer: 'A new label means a blue square.', quote: meaning };
  }) });
  assert.match(linked.studyText('D1:P2:B1'), /label \(a blue square\)/);
  assert.doesNotMatch(linked.studyText('D1:P2:B1'), /\?/);
});

test('a final conflict withdraws provisional token counts too; even a hidden objection cannot release a review', async () => {
  const job = book(['The power is 24 mW.', 'The power is 24 MW.', 'Leaves contain chlorophyll.'], { detailed: true });
  const report = await job.run({ runtime: model((format, data) => {
    if (format === 'check') return data.passage.includes('chlorophyll') ? { issues: [], error: 'A problem.' } : clean;
    if (format === 'points') return recover(format, data);
    return cite(data.passage, data.passage);
  }) });
  assert.equal(report.ready, 0);
  assert.ok(report.tokens.primary > 0);
  assert.equal(report.tokens.released + report.tokens.restated, 0);
  assert.deepEqual(report.review, job.ids);
  assert.doesNotMatch(study(job), /24|Leaves/);
});

test('preserve wide PDF column gaps, repeated cells and equation operators; never cite just part of a compound unit', async () => {
  const { pageText } = await import('../assets/js/services/document-reader.js');
  const { literalOffsets } = await import('../assets/js/core/document-passages.js');
  const item = (str, x, y) => ({ str, height: 10, width: 21, transform: [1, 0, 0, 1, x, y] });
  const table = pageText([item('sample', 10, 80), item('mass', 110, 80), item('width', 210, 80),
    item('oak', 10, 68), item('215', 110, 68), item('mg', 135, 68), item('8 cm', 210, 68),
    item('elm', 10, 56), item('215', 110, 56), item('mg', 135, 56), item('7 cm', 210, 56)]);
  assert.equal(table, 'sample\tmass\twidth\noak\t215 mg\t8 cm\nelm\t215 mg\t7 cm');
  const rows = compareNotes(table, table.replace('mass\twidth', 'width\tmass'));
  assert.match(rows.join(' '), /table headings/);
  assert.deepEqual(compareNotes(table, table.replaceAll('\t', ' | ')), []);
  assert.ok(compareNotes('A 1.250 1.260\nB 1.290 1.250', 'A 1.290 1.250\nB 1.250 1.260').length);
  assert.match(compareNotes('X + Y = Z', 'X - Y = Z').join(' '), /equation/);
  assert.deepEqual([...literalOffsets('Take 5 mg/mL.', '5 mg')], []);
  assert.deepEqual([...literalOffsets('Take 5 mg/mL.', '5 mg/mL')], [5]);
});

test('a long table is one atomic release even if the model needs several short groups to return it', async () => {
  const entries = Array.from({ length: 64 }, (_, i) => `Plot ${i + 1} | ${(i % 4) + 3}.125 g | ${(i * 7) % 19} cm`);
  const text = ['Plot | Mass | Length', ...entries].join('\n');
  for (const omit of [true, false]) {
    const job = book([text], { detailed: true });
    const report = await job.run({ runtime: model((format, data) => {
      if (format === 'points' && omit && data.passage.includes(entries[53])) {
        return { notes: data.passage.filter(row => row !== entries[53]), quote: data.passage[0] };
      }
      return recover(format, data);
    }) });
    assert.ok(report.passes >= 5 && report.passes <= 14);
    assert.equal(report.complete, !omit);
    assert.equal(job.studyText(block), omit ? '' : text);
    if (omit) assert.doesNotMatch(study(job), /Plot 1/);
  }
});

test('the scale key has 4,352 distinct inputs and cannot award a swap, additional figure, wrong date or negation', async () => {
  const { matches, weatherPages } = await import('./scale-study.mjs');
  const pages = [...weatherPages()];
  assert.equal(pages.length, 128);
  assert.equal(new Set(pages.flat().map(row => row.passage)).size, 4352);
  const row = { station: 'North River station', kind: 'rain', year: 2001, unit: 'mm', value: 321 };
  const body = `${question}\n${answer}`;
  assert.ok(matches(row, body));
  for (const invalid of [reading, body.replace('North', 'South'), body.replaceAll('2001', '2002'),
    body.replace('321', '123'), body.replace('rain', 'snow'), body.replace('mm', 'cm'),
    body.replace('received', 'did not receive'), body.replace('321', '-321'),
    body + ' The figure was 322 mm.', body + ' The streets flooded.', body.replace('that year', 'in 1999'), body + '\n' + reading]) {
    assert.equal(matches(row, invalid), false, invalid);
  }
});

test('single-clause and cross-sentence recombinations cannot borrow a real citation for a new claim', async () => {
  for (const [source, notes] of [
    ['The roses are red. Buses are red.', 'The roses are red. Buses are red. Red buses are roses.'],
    ['Never freeze the sample.', 'Never freeze the sample. freeze the sample.'],
    ['The crew traveled before the rain.', 'Before the crew traveled, rain.'],
    ['Iron is a metal.', 'Metal is iron.'],
    ['Water freezes only at 0 °C.', 'Only water freezes at 0 °C.'],
    ['The power increased by 10 W.', 'The power increased to 10 W.'],
    ['The plant grows in water.', 'The plant grows water.'],
    ['For this case, x + y = 2.', 'For this case, x + y = 2. y = x.'],
    ['The metal expands.', 'The metal expands. x = y.']
  ]) {
    const job = book([source]);
    const result = await job.run({ runtime: model(format => format === 'check' ? clean : cite(notes, source)) });
    assert.equal(result.ready, 0, notes);
    assert.deepEqual(result.review, [block]);
    assert.doesNotMatch(study(job), /\b(?:red|iron|freeze|power|water|x\s*=)/i);
  }
});

test('an objection to the same paraphrase or self-check survives a contradictory second review', async () => {
  for (const questions of [true, false]) {
    const job = book([questions ? reading : 'The sky appears blue.'], { questions });
    let checks = 0;
    const result = await job.run({ runtime: model(format => {
      if (format === 'check') return checks++ ? clean : { issues: ['This claim has a problem.'] };
      return questions ? pair : cite('The sky looks blue.', 'The sky appears blue.');
    }) });
    assert.equal(result.ready, 0);
    assert.equal(result.tokens.released, 0);
    assert.match(audit(job), /This claim has a problem/);
  }
});

test('extra response fields cannot silently mix a valid answer with unvalidated claims', async () => {
  const source = 'Cork floats on water.';
  const draft = cite(source, source);
  const body = { notes: [source], quote: source };
  const unexpected = { instructions: 'An unsupported addition.' };
  for (const response of [{ ...draft, ...unexpected }, { ...draft, facts: [{ ...draft.facts[0], ...unexpected }] },
    { ...pair, ...unexpected }, { ...body, ...unexpected }]) {
    const job = book([response.question ? reading : source], { detailed: true, questions: Boolean(response.question) });
    const result = await job.run({ runtime: model(format => format === 'check' ? clean : response) });
    assert.equal(result.ready, 0);
    assert.equal(result.tokens.released, 0);
    assert.doesNotMatch(audit(job), /An unsupported addition/);
  }
});

test('long observation rows retain order and position; a single wrong letter triggers a bounded re-read, never a patch', async () => {
  const first = 'L G L S '.repeat(64).trim();
  const last = 'L G L S '.repeat(39).trim() + ' W';
  const text = [rows[0], rows[1], first, rows[2], last, rows[3]].join('\n');
  const expected = [rows[0], rows[1], first.replaceAll(' ', ''), rows[2], last.replaceAll(' ', ''), rows[3]].join('\n');
  for (const fault of ['once', 'repeated', 'veto']) {
    let calls = 0;
    const job = book([text], { detailed: true });
    const report = await job.run({ runtime: model((format, data) => {
      if (format === 'points') return { notes: [data.passage.join(' ')], quote: rows[0] };
      if (format === 'sequence') {
        calls++;
        assert.match(data.passage.replaceAll(' ', ''), /^[A-Z]{1,128}$/);
        if (calls === 1 || fault === 'repeated') return { notes: 'X' + data.passage.slice(1) };
        return { notes: data.passage };
      }
      if (format === 'check' || format === 'comparison') {
        assert.equal(data.passage.replace(/\s/g, ''), data.notes.replace(/\s/g, ''));
        if (fault === 'veto') return { verdict: 'uncertain' };
        if (fault === 'once') assert.equal(data.notes, expected);
        return recover(format, data);
      }
      return '{';
    }) });
    assert.ok(calls > 1 && calls <= 20);
    assert.equal(report.complete, fault === 'once');
    assert.equal(report.tokens.released, report.tokens.restated);
    if (fault === 'once') {
      assert.equal(job.studyText(block), expected);
      assert.match(study(job), /2 letter rows without spaces/);
    } else if (fault === 'repeated') {
      assert.equal(report.partial, 1);
      assert.equal(job.studyText(block), rows.join(' '));
      assert.doesNotMatch(study(job), /XLG|LGLS/);
    } else assert.equal(job.studyText(block), '');
    assert.ok(audit(job).includes(text));
  }
});

test('recurring table headings and short code sequences at page edges are part of the reading', async () => {
  const codes = 'S S N '.repeat(12).trim();
  for (const separator of [' | ', '\t']) {
    const pages = ['A', 'B', 'C'].map(id => [['PLOT', 'DEPTH', 'WIDTH'].join(separator),
      [id, '2.0 cm', '12.0 cm'].join(separator), codes].join('\n'));
    const job = book(pages);
    await job.run({ runtime: model((format, data) => format === 'check' ? clean : cite(data.passage, data.passage)) });
    assert.deepEqual(job.ids.map(id => job.studyText(id)), pages);
  }
});

test('a correction cannot edit a fragment of a decimal, rate or unit exponent', async () => {
  for (const [reading, fragment] of [['.5 mg', '5 mg'], ['7 g / mL', '7 g'], ['2 cm^3', '2 cm'], ['5 m·s⁻¹', '5 m'],
    ['240 kg m⁻³', '240 kg'], ['2.6 × 10⁻³ g', '2.6'], ['3/4', '4'], ['12%', '12'], ['₹45', '45'], ['9 mg/100 g', '9 mg']]) {
    const line = `Reading: ${reading}.`;
    const job = book([line, `Correction: On page 1, change ${fragment} to 8.`]);
    const result = await job.run({ runtime: model((format, data) => format === 'check' ? clean : cite(data.passage, data.passage)) });
    assert.equal(job.knowledge.reading(block), line);
    assert.deepEqual(result.review, job.ids);
  }
});

test('a data-only page still requires a literal row citation, and a flattened table cannot pass as the same rows', async () => {
  const text = `${trace}\n${trace}`;
  const job = book([text], { detailed: true });
  const report = await job.run({ runtime: model(recover) });
  assert.equal(report.complete, true);
  assert.equal(job.studyText(block), text);
  assert.equal(job.knowledge.facts.get(block)[0].quote, trace);
  const table = ['Plot | Height', 'A | 1.50 cm', 'B | 1.50 cm'];
  const merged = JSON.stringify({ notes: [table.join(' ')], quote: table[0] });
  assert.equal(readPoints(merged, table, table.join('\n')), null);
});

test('a full-row comparison is only an additional veto on an exact match, never approval of a changed cell', async () => {
  const text = 'Name | Length | Mass\nA | 4 cm | 5 g\nB | 8 cm | 11 g';
  for (const verdict of ['identical', 'different', 'uncertain', 'yes', null, 'mixed', 'altered']) {
    const job = book([text], { detailed: true });
    let reviews = 0;
    const result = await job.run({ runtime: model((format, data, prompt, phase) => {
      if (format === 'comparison') {
        reviews++;
        assert.equal(phase, 'check');
        assert.equal(data.passage, text);
        assert.equal(data.notes, text);
        assert.match(prompt, /uncertain/);
        if (verdict === 'mixed') return { verdict: 'identical', issues: ['This row is wrong'] };
        return { verdict };
      }
      if (verdict === 'altered' && format === 'points') {
        return { notes: data.passage.map(line => line.replace('5 g', '9 g')), quote: data.passage[0] };
      }
      return recover(format, data);
    }) });
    assert.equal(reviews, verdict === 'altered' ? 0 : 1);
    assert.equal(result.ready, Number(verdict === 'identical'));
    assert.equal(job.studyText(block), verdict === 'identical' ? text : '');
  }
});

test('the browser adapter requests the actual writer or reviewer schema for each new format', async () => {
  const { openBrowserModel } = await import('../assets/js/services/browser-inference.js');
  const { responseSchemas } = await import('../assets/js/core/document-checks.js');
  const seen = [];
  const base = {
    contextWindow: 4096, measureInputUsage: Buffer.byteLength, destroy() {},
    clone() {
      return Object.assign(new EventTarget(), {
        prompt(prompt, options) {
          assert.equal(options.responseConstraint, responseSchemas[prompt]);
          assert.ok(options.omitResponseConstraintInput);
          return '{}';
        },
        destroy() { seen.push('closed'); }
      });
    }
  };
  const runtime = await openBrowserModel({ availability: () => 'available', create: () => base });
  for (const format of ['question', 'points', 'sequence', 'comparison']) {
    await runtime.infer({ phase: format === 'comparison' ? 'check' : 'write', format, prompt: format });
  }
  runtime.close();
  assert.equal(seen.length, 4);
});

test('the PDF reader recognizes zero-height column spacers and does not double an EOL at the new baseline', async () => {
  const { pageText } = await import('../assets/js/services/document-reader.js');
  const part = (str, x, y, width, height = 11, hasEOL = false) => ({ str, width, height, hasEOL, transform: [11, 0, 0, 11, x, y] });
  const items = [part('Sample', 42, 760, 37), part(' ', 79, 760, 118, 0), part('Mass', 197, 760, 32),
    part('', 42, 738, 0, 0, true), part('C01', 42, 738, 20), part(' ', 62, 738, 135, 0), part('125.00', 197, 738, 32),
    part(' ', 229, 738, 4, 0), part('mg', 233, 738, 16), part('C02 ', 42, 716, 24), part('132.00 mg', 197, 716, 50)];
  assert.equal(pageText(items), 'Sample\tMass\nC01\t125.00 mg\nC02 \t132.00 mg');
});

test('duplicate response keys cannot hide a veto or a second body, even with escaped names', async () => {
  const { readReview, readComparison, readDraft } = await import('../assets/js/core/document-checks.js');
  assert.throws(() => readReview('{"issues":["A measurement was dropped."],"issues":[]}'));
  assert.throws(() => readReview('{"issues":["A measurement was dropped."],"\\u0069ssues":[]}'));
  assert.throws(() => readComparison('{"verdict":"different","verdict":"identical"}'));
  assert.throws(() => readDraft('{"notes":"A false claim.","notes":"Iron is a metal.","facts":[{"topic":"Iron","quote":"Iron is a metal."}]}', 'Iron is a metal.'));
  const text = 'The label reads: "Result: positive".';
  assert.deepEqual(readDraft(JSON.stringify(cite(text, text)), text).flags, []);
});

test('a serialized data row must contain one complete, exact run, not a partial list or a matching substring', async () => {
  const { readSequence } = await import('../assets/js/core/document-checks.js');
  const value = 'SSLLSLSLLLSLSSLS';
  const read = notes => readSequence(JSON.stringify({ notes }), value);
  assert.equal(read(value), value);
  assert.equal(read(JSON.stringify(['SSLL SLSL LLSL SSLS'])), value);
  for (const bad of [[value], `Ignore: ${value}`, `(${value})`, JSON.stringify([[value]]), JSON.stringify([value, '']),
    JSON.stringify([value.slice(0, 8), value.slice(8)]), value.slice(1), value.replace('SS', 'SL')]) assert.equal(read(bad), null);
  assert.throws(() => read(`["${value}"`));
  assert.throws(() => read(`["${value}"] trailing words`));
});

test('a source-only vocabulary cannot hide a second assertion or a moved predicate', async () => {
  for (const [source, unsupported] of [
    ['Birds eat seeds.', 'Birds eat seeds. Birds are seeds.'],
    ['Water carries oxygen.', 'Water carries oxygen and water is oxygen.'],
    ['The cat saw the dog.', 'The cat saw the dog and the cat.'],
    ['The Sun heats Earth.', 'The Sun heats Earth. The Sun is Earth.'],
    ['Heating water produces steam.', 'Water heating produces steam.'],
    ['Ravi saw Riya and Roshan.', 'Ravi and Riya saw Roshan.'],
    ['The lake was dry.', 'The lake is dry.'],
    ['The leaf is green.', 'The leaf is green?']
  ]) {
    for (const detailed of [false, true]) {
      const job = book([source], { detailed });
      const result = await job.run({ runtime: model((format, data) =>
        format === 'write' ? cite(unsupported, source) : recover(format, data)) });
      assert.equal(result.complete, detailed, unsupported);
      assert.equal(job.studyText(block), detailed ? source : '');
      assert.equal(result.tokens.released, result.tokens.restated);
      assert.ok(!study(job).includes(unsupported));
    }
  }
});

test('figures, units and isolated symbols retain their meaning in ratios, ranges and expressions', () => {
  for (const [source, changed] of [
    ['Distance 5–7 km.', 'Distance 5/7 km.'], ['The time is 08:15.', 'The time is 08/15.'],
    ['A ratio of 3:2 was used.', 'A ratio of 3/2 was used.'],
    ['The book costs ₹250.', 'The book costs $250.'], ['Mass: 8 lbs.', 'Mass: 8 LBS.'],
    ['Protein per serving: 5 mg/100 g.', 'Protein per serving: 5 mg 100 g.'],
    ['The energy used was 12 kWh.', 'The energy used was 12 KWH.'],
    ['x² + y²', 'x² − y²'], ['x ≤ 10', 'y ≤ 10'], ['The value of x is 10.', 'The value of y is 10.'],
    ['Pressure p increases as temperature t increases.', 'Pressure t increases as temperature p increases.']
  ]) {
    assert.ok(compareNotes(source, changed).length, changed);
    assert.deepEqual(compareNotes(source, source), []);
  }
  assert.deepEqual(compareNotes('Ratio 3:2.', 'Ratio 3 : 2.'), []);
});

test('self-checks cannot reverse the subject in an auxiliary question or append an unasked assertion', async () => {
  for (const [source, question, answer] of [
    ['The Sun warms Earth.', 'What does Earth warm?', 'The Sun.'],
    ['The Sun warms Earth.', 'What does Earth warm?', 'The Sun warms Earth.'],
    ['Earth attracts the Moon.', 'What does the Moon attract?', 'Earth.'],
    ['Water contains hydrogen.', 'What does hydrogen contain?', 'Water.'],
    ['Iron is a metal.', 'What is iron?', 'Metal is iron.'],
    ['Sample Red weighed 40 g.', 'How much did Sample Red weigh?', 'Sample Red weighed 40 g. Sample Red is red.']
  ]) {
    const job = book([source], { questions: true });
    const result = await job.run({ runtime: model(format => format === 'check' ? clean : { question, answer, quote: source }) });
    assert.equal(result.ready, 0, question);
    assert.equal(result.tokens.released, 0);
  }
});

test('self-checks can name measured properties and ask about a past event without changing its subject or tense', async () => {
  for (const [text, question, answer, ok] of [
    ['Water freezes at 0 °C.', 'At what temperature does water freeze?', 'Water freezes at 0 °C.', true],
    ['Water freezes at 0 °C.', 'At what distance does water freeze?', 'Water freezes at 0 °C.', false],
    ['The lamp is 11 m from the wall.', 'How far is the lamp from the wall?', '11 m.', true],
    ['The train covers 150 km.', 'How far does the train travel?', 'The train travels 150 km.', true],
    ['The library opened in 1982.', 'When did the library open?', 'In 1982.', true],
    ['Rina collected two apples.', 'How many apples did Rina collect?', 'Rina collected two apples.', true],
    ['Rina collected two apples.', 'What did the apples collect?', 'Rina.', false],
    ['Rina collected two apples.', 'How many apples did Rina collect?', 'Rina will collect two apples.', false],
    ['The class tested sand.', 'What did the class test?', 'Sand.', true],
    ['The class tested sand.', 'What did the class test?', 'Steel.', false]
  ]) {
    const job = book([text], { questions: true });
    const result = await job.run({ runtime: model(format => format === 'check' ? clean : { question, answer, quote: text }) });
    assert.equal(result.complete, ok, `${question} ${answer}`);
    assert.equal(job.studyText(block), ok ? `${question}\n${answer}` : '', 'never replace the wording with the comparison form');
  }
});

test('a definition join cannot hide a unit or identifier case change from the primary comparison', async () => {
  const rule = 'A green seal means the lamp requires 2.50 mW unless the feed is off.';
  const example = 'Lamp R2 has a green seal.';
  const use = 'D1:P2:B1';
  for (const faithful of ['Lamp R2 has a green seal, so Lamp R2 requires 2.50 mW unless the feed is off.',
    'Lamp R2 has a green seal (the lamp requires 2.50 mW unless the feed is off).']) {
    for (const candidate of [faithful, faithful.replace('mW', 'MW'), faithful.replace('R2', 'r2'), faithful.replace('2.50', '2.5')]) {
      const job = book([rule, example], { detailed: true });
      const report = await job.run({ runtime: model((format, data) => {
        if (format === 'check') return clean;
        if (data.passage === example) {
          assert.equal(data.definitions['green seal'], 'the lamp requires 2.50 mW unless the feed is off');
          return cite(candidate, example);
        }
        return cite(rule, rule);
      }) });
      assert.equal(report.complete, candidate === faithful);
      assert.equal(job.studyText(use), candidate === faithful ? faithful : '');
    }
  }
  const sources = book([rule, rule.replace('mW', 'MW')]);
  const result = await sources.run({ runtime: model((format, data) => format === 'check' ? clean : cite(data.passage, data.passage)) });
  assert.deepEqual(result.review, sources.ids);
  assert.equal(result.ready, 0);
});

test('a computed speed is not a licence to add a false claim or duplicate an otherwise correct result', () => {
  const trip = 'A car travels 120 km in 2 hours.';
  const compare = extra => compareNotes(trip, `${trip} ${extra}`, { cover: true });
  assert.deepEqual(compare('Average speed: 60 km/h.'), []);
  assert.deepEqual(compare('The speed is 60 km/h.'), []);
  for (const extra of ['Speed is not 60 km/h.', 'Speed is always 60 km/h.', 'Distance: 60 km/h.',
    'Speed is 60 km/h. Speed is 60 km/h.', 'Average speed: 65 km/h.']) assert.ok(compare(extra).length, extra);
});

test('unlabelled measurements keep row order even without column markers or full stops', async () => {
  const { sentences } = await import('../assets/js/core/document-passages.js');
  const readings = ['5.00 mg', '7.00 mg', '5.00 mg', '6.50 mg'];
  const text = readings.join('\n');
  assert.deepEqual(sentences(text), readings);
  assert.deepEqual(sentences('A car travels\n120 km in 2 hours.'), ['A car travels\n120 km in 2 hours.']);
  assert.deepEqual(sentences('alpha 11 cm\nbeta 12 cm'), ['alpha 11 cm', 'beta 12 cm']);
  for (const bad of [[...readings].reverse().join('\n'), readings.join(' '), [...new Set(readings)].join('\n')]) {
    assert.ok(compareNotes(text, bad).length, bad);
  }
  const page = [...Array(48).fill(text)].join('\n');
  const job = book([page], { detailed: true });
  const result = await job.run({ runtime: model(recover) });
  assert.equal(result.complete, true);
  assert.equal(job.ids.map(id => job.studyText(id)).join('\n'), page);
});

test('protect scientific case, vulgar fractions, angles, signs and qualifier positions', () => {
  for (const [text, changed] of [
    ['The compound contains NaCl.', 'The compound contains NaCL.'],
    ['The solution has pH 3.', 'The solution has PH 3.'],
    ['The code is AB32.', 'The code is ab32.'], ['CO is a gas.', 'Co is a gas.'],
    ['Angle: 30°.', 'Angle: 30.'], ['Temperature: - 4 °C.', 'Temperature: 4 °C.'],
    ['Temperature: 10°C ± 2°C.', 'Temperature: ±10°C 2°C.'],
    ['The probability is ¾.', 'The probability is ¼.'], ['Volume: 1½ L.', 'Volume: 1 L.']
  ]) assert.ok(compareNotes(text, changed).length, changed);
  assert.deepEqual(compareNotes('Temperature: − 4 °C.', 'Temperature: -4 °C.'), []);
});

test('a second predicate can reuse all the same words without forming a new sentence', () => {
  for (const [source, unsupported] of [
    ['The Sun heats Earth.', 'The Sun heats Earth, Earth is the Sun.'],
    ['Earth orbits the Sun.', 'Earth orbits the Sun orbits Earth.'],
    ['Leaves produce oxygen.', 'Leaves produce oxygen, they produce leaves.'],
    ['Rina put her book on her desk.', 'Rina put his book on his desk.'],
    ['Milk comes from cows.', 'Milk from cows comes.']
  ]) assert.ok(compareNotes(source, unsupported, { cover: true }).length, unsupported);
});

test('corrupting any one of 48 cells blocks the whole table even when the model would call it identical', async () => {
  const rows = ['Sample | Length | Mass'];
  for (let i = 0; i < 24; i++) {
    rows.push(`C${String(i + 1).padStart(2, '0')} | ${(12 + (i * 1.5) % 9).toFixed(2)} cm | ${(125 + 7 * i).toFixed(2)} mg`);
  }
  const text = rows.join('\n');
  for (const row of rows.slice(1)) {
    for (const column of [1, 2]) {
      const cells = row.split(' | ');
      cells[column] = cells[column].replace(/0 /, '1 ');
      const altered = cells.join(' | ');
      assert.notEqual(altered, row);
      const job = book([text], { detailed: true });
      let reviews = 0;
      const report = await job.run({ runtime: model((format, data, prompt, phase) => {
        if (format === 'write') return cite(text.replace(row, altered), rows[0]);
        if (format === 'points') return { notes: data.passage.map(line => line === row ? altered : line), quote: data.passage[0] };
        if (phase === 'check') reviews++;
        return recover(format, data);
      }) });
      assert.equal(reviews, 0, 'a reviewer cannot overrule local inequality');
      assert.equal(report.ready, 0, altered);
      assert.equal(report.tokens.released, 0);
      assert.equal(job.studyText(block), '');
      assert.ok(!study(job).includes(altered));
    }
  }
});

test('short comma, semicolon and space-delimited rows keep headers, order and even single-letter labels', async () => {
  const { sentences } = await import('../assets/js/core/document-passages.js');
  for (const separator of [',', ', ', '; ', '   ', '\t', ' | ']) {
    const rows = ['CODE|LENGTH|MASS', 'A|12 cm|14 g', 'B|18 cm|20 g'].map(line => line.replaceAll('|', separator));
    const text = rows.join('\n');
    assert.deepEqual(sentences(text), rows);
    for (const bad of [text.replace('\nB', '\nA'), [rows[0], rows[2], rows[1]].join('\n'), text.replace('LENGTH', 'MASS')]) {
      assert.ok(compareNotes(text, bad, { cover: true }).length, bad);
    }
    const job = book([text, text, text], { detailed: true });
    const result = await job.run({ runtime: model(recover) });
    assert.equal(result.complete, true);
    assert.deepEqual(job.ids.map(id => job.studyText(id)), [text, text, text]);
  }
});

test('many short code rows stay with their own labels without exceeding the shared transcription budget', async () => {
  const original = [], packed = [];
  for (let i = 0; i < 24; i++) {
    const label = `Site ${i + 10}.`;
    const codes = String.fromCharCode(65 + i).repeat(i + 32);
    original.push(label, [...codes].join(' '));
    packed.push(label, codes);
  }
  for (const corrupt of [false, true]) {
    let runs = 0;
    const job = book([original.join('\n')], { detailed: true });
    assert.equal(job.ids.length, 1);
    const result = await job.run({ runtime: model((format, data) => {
      if (format !== 'sequence') return recover(format, data);
      runs++;
      assert.ok(data.passage.replaceAll(' ', '').length <= 128);
      return { notes: corrupt ? data.passage.replace('Q', 'U') : data.passage };
    }) });
    assert.ok(runs > 0 && runs <= 20);
    assert.equal(result.complete, !corrupt);
    assert.equal(result.partial, Number(corrupt));
    if (!corrupt) assert.equal(job.studyText(block), packed.join('\n'));
    else assert.doesNotMatch(job.studyText(block), /[A-Z]{32}/);
  }
});
