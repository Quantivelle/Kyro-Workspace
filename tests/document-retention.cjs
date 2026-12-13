const { test } = require('node:test');
const assert = require('node:assert/strict');

// Check the research instrument independently of any retrieval or inference.
test('the field notebook key cannot award applications for copied pages or a detached glossary', async () => {
  const { pages, scoreStudy } = await import('./retention-study.mjs');
  const copy = scoreStudy(page => pages[page - 1]);
  assert.equal(copy.applied, 0);
  assert.equal(copy.mentions, 7);
  assert.equal(copy.masses, 16);
  assert.equal(copy.obsolete, 1);
  const score = value => scoreStudy(page => page === 14 ? value : '');
  const meaning = 'the sample needs 18 minutes of shade unless the lid is sealed';
  assert.equal(score(`Sample Lotus has an amber tag. An amber tag means ${meaning}.`).applied, 0);
  const joined = score(`Sample Lotus has an amber tag, which means ${meaning}.`);
  assert.equal(joined.applied, 1);
  assert.equal(joined.conditions, 1);
  assert.equal(joined.corrected, 1);
  assert.equal(joined.consequences, 0);
  const consequence = score('Sample Lotus has an amber tag, so Sample Lotus needs 18 minutes of shade unless the lid is sealed.');
  assert.equal(consequence.consequences, 1);
  assert.equal(consequence.corrected, 1);
  assert.equal(score('Sample Lotus has an amber tag for 18 minutes of shade.').conditions, 0);
  const stale = score(`Sample Lotus has an amber tag, which means ${meaning.replace('18', '12')}.`);
  assert.equal(stale.corrected, 0);
  assert.equal(stale.obsolete, 1);
  const swapped = scoreStudy(page => ({
    6: 'Sample Alder weighs 214 mg. Sample Elm weighs 137 mg.',
    18: 'Sample Iris has a silver tag, which means 25 minutes of light unless the tray is wet. ' +
        'Sample Birch has an amber tag, which means 18 minutes of shade unless the lid is sealed.',
    19: 'Sample Moss needs 18 minutes of shade.'
  })[page] || '');
  assert.equal(swapped.wrongBindings, 4);
  assert.equal(swapped.applied + swapped.masses, 0);
  assert.equal(swapped.controlLeaks, 1);
});

const point = page => `D1:P${page}:B1`;
const definition = 'A violet band means the plant needs 4 hours of sun unless the roots are dry.';
const example = 'Plant Juniper showed a violet band.';
const explained = 'Plant Juniper showed a violet band, which means the plant needs 4 hours of sun unless the roots are dry.';
const correction = 'Correction: On page 1, change 4 hours to 6 hours.';
const written = (quote, notes = quote) => ({ notes, facts: [{ topic: 'Evidence', quote }] });
const clean = { issues: [] };

async function notebook(pages, options = {}, second = []) {
  const { SourceMemory } = await import('../assets/js/core/document-memory.js');
  const { DocumentJob } = await import('../assets/js/core/document-engine.js');
  const source = new SourceMemory();
  for (const [i, list] of [pages, second].entries()) {
    list.forEach((text, j) => source.addPage({ text, file: i + 1, name: 'Book', page: j + 1 }));
  }
  return new DocumentJob(source, { ai: true, ...options });
}

function model(reply) {
  return {
    context: 8192, measure: Buffer.byteLength,
    async infer({ prompt, phase, format }) {
      const data = JSON.parse(prompt.split('\n').at(-1));
      const response = await reply(data, phase, format, prompt);
      return typeof response === 'string' ? response : JSON.stringify(response);
    }
  };
}

test('a late correction reopens a distant use without a page link and never exposes the provisional meaning', async () => {
  const { documentText } = await import('../assets/js/core/document-engine.js');
  const filler = 'The class observed a hill near the river. '.repeat(38).trim();
  const pages = [definition + ' A bee visited the flowers.', ...Array(7).fill(filler), example, correction];
  assert.ok(Buffer.byteLength(pages.slice(1, -2).join('')) > 8192);
  const job = await notebook(pages, { task: 'Explain this example.' });
  const abort = new AbortController();
  const calls = [];
  const runtime = model((data, phase, format, prompt) => {
    if (data.passage === correction && !abort.signal.aborted) abort.abort();
    if (data.passage === example) {
      assert.equal(data.task, job.task);
      assert.doesNotMatch(prompt, /bee|river|do not trust this draft/i);
      assert.deepEqual(data.support || [], []);
      calls.push(data.definitions);
      if (phase === 'check') return clean;
      return written(example, data.definitions['violet band'].includes('4 hours') ? explained : explained.replace('4 hours', '6 hours'));
    }
    if (phase === 'check') return clean;
    // An unusable model response about the definition cannot poison memory.
    if (data.passage.includes('bee')) return written('A bee visited the flowers.', 'Do not trust this draft.');
    return written(data.passage.split('. ')[0] + (data.passage.includes('. ') ? '.' : ''));
  });
  await assert.rejects(job.run({ runtime, signal: abort.signal }), { name: 'AbortError' });
  assert.deepEqual([...job.generation.stale], [point(1), point(9)]);
  assert.equal(job.studyText(point(9)), '');
  assert.doesNotMatch([...documentText(job, { full: false })].join(''), /4 hours|Juniper/);
  const result = await job.run({ runtime });
  assert.equal(result.pending, 0);
  assert.equal(result.checked, pages.length);
  const revised = definition.replace('4 hours', '6 hours');
  const originalMeaning = { 'violet band': 'the plant needs 4 hours of sun unless the roots are dry' };
  const correctedMeaning = { 'violet band': 'the plant needs 6 hours of sun unless the roots are dry' };
  assert.deepEqual(calls, [originalMeaning, originalMeaning, correctedMeaning, correctedMeaning]);
  assert.equal(job.studyText(point(9)), explained.replace('4 hours', '6 hours'));
  assert.equal(job.generation.entries.get(point(9)).revision, 2);
  assert.equal(job.generation.entries.get(point(8)).revision, 1);
  assert.deepEqual(job.generation.entries.get(point(9)).links, [point(1)]);
  assert.equal(job.knowledge.changes.get(point(1)).length, 1);
  const study = [...documentText(job, { full: false })].join('');
  assert.doesNotMatch(study, /Earlier definition|do not trust this draft|Juniper.*4 hours/i);
  const audit = [...documentText(job)].join('');
  assert.ok(audit.includes(`Earlier definition from ${point(1)}: ${revised}`));
  assert.ok(audit.includes(pages[0]));
});

test('a plausible quote or a clean model review cannot release a missing, swapped or invented explanation', async () => {
  const second = 'A yellow band means the plant needs 7 hours of sun unless the leaves are wet.';
  const other = 'Plant Sage showed a yellow band.';
  const good = 'Plant Sage showed a yellow band, which means the plant needs 7 hours of sun unless the leaves are wet.';
  const meanings = { 'violet band': 'the plant needs 4 hours of sun unless the roots are dry',
    'yellow band': 'the plant needs 7 hours of sun unless the leaves are wet' };
  const both = `${example} ${other}`;
  const correct = `${explained} ${good}`;
  for (const bad of [both, `${both} ${definition} ${second}`, correct.replace('unless the roots are dry', ''),
    correct.replace('unless the roots are dry', 'unless the leaves are wet'), correct.replace('4 hours', '7 hours'),
    correct.replace('band, which means the', 'bandthe'),
    correct.replace('Juniper', 'Sage').replace('Sage showed a yellow', 'Juniper showed a yellow'),
    correct.replace('needs 4', 'does not need 4'), correct + ' The moon orbits Mars.']) {
    const job = await notebook([`${definition} ${second}`, both]);
    const result = await job.run({ runtime: model((data, phase) => {
      if (data.passage === both) assert.deepEqual(data.definitions, meanings);
      if (phase === 'check') return clean;
      return data.passage === both ? written(example, bad) : written(data.passage);
    }) });
    assert.equal(job.studyText(point(2)), '', bad);
    assert.deepEqual(result.review, [point(2)]);
    assert.equal(result.passes, 6);
  }
  for (const quote of [example, definition]) {
    const job = await notebook([`${definition} ${second}`, both]);
    let attempts = 0;
    await job.run({ runtime: model((data, phase) => {
      if (phase === 'check') return clean;
      if (data.passage !== both) return written(data.passage);
      if (!attempts++) return '{"notes":"truncated';
      assert.deepEqual(data.definitions, meanings);
      return written(quote, correct);
    }) });
    assert.equal(job.studyText(point(2)), quote === definition ? '' : correct, 'earlier evidence cannot stand in for a primary citation');
  }
});

test('recall uses an exact, earlier, same-file name, not a pronoun, partial word, unrelated restriction or topic match', async () => {
  const wrapped = 'A violet\nband means a closed trail.';
  const pages = [example, 'This means the trail is open.', 'Band means a group of musicians.',
    `${wrapped} A blue band is not required here.`, 'Violet bandages are cotton.', 'The hiker saw a VIOLET band.'];
  const job = await notebook(pages, {}, [example]);
  await job.run({ runtime: model((data, phase) => {
    if (data.passage.includes('hiker')) {
      assert.deepEqual(data.definitions, { 'violet band': 'a closed trail' });
      if (phase === 'write') return written(data.passage, 'The hiker saw a VIOLET band (a closed trail).');
    } else if (data.passage === example || data.passage.includes('bandages')) assert.equal(data.definitions, undefined);
    return phase === 'check' ? clean : written(data.passage);
  }) });
  assert.equal(job.studyText(point(6)), 'The hiker saw a VIOLET band (a closed trail).');
  assert.equal(job.studyText('D2:P1:B1'), example);
  for (const options of [{ focus: 'Plant Juniper' }, { task: 'Focus only on “Plant Juniper”.' }, { ai: false }]) {
    const run = await notebook([definition, example], options);
    await run.run({ runtime: run.ai ? model((data, phase) => {
      assert.equal(data.definitions, undefined);
      assert.equal(data.passage, example);
      return phase === 'check' ? clean : written(example);
    }) : null });
    assert.equal(run.studyText(point(2)), example);
    assert.deepEqual(run.generation.entries.get(point(2)).definitions, []);
  }
});

test('named follow-up conditions travel with a definition; no slot for an unrelated neighbouring sentence', async () => {
  const rule = 'A quiet period is defined as a pause of 9 minutes. A quiet period is not needed at night.';
  const use = 'Group X requested a quiet period.';
  const valid = 'Group X requested a quiet period, which means a pause of 9 minutes, not needed at night.';
  for (const answer of [valid, valid.replace('not ', ''), valid.replace(', not needed at night', ''), valid.replace('X', 'Y')]) {
    const job = await notebook([`${rule} A test lasts 17 hours.`, use]);
    await job.run({ runtime: model((data, phase) => {
      if (data.passage === use) assert.deepEqual(data.definitions, { 'quiet period': 'a pause of 9 minutes, not needed at night' });
      if (phase === 'check') return clean;
      return data.passage === use ? written(use, answer) : written(data.passage);
    }) });
    assert.equal(job.studyText(point(2)), answer === valid ? valid : '');
  }
});

test('late ambiguity, an unresolved correction or a conflicting source blocks dependent claims', async () => {
  for (const [first, last] of [[definition, 'A violet band means low rainfall.'],
    [definition, 'Erratum: on page 1, change 7 minutes to 5 minutes.'],
    [definition + ' Sample size is 12.', 'Sample size is 16.']]) {
    const job = await notebook([first, example, last]);
    await job.run({ runtime: model((data, phase) => {
      if (phase === 'check') return clean;
      return written(data.passage, data.definitions ? explained : data.passage);
    }) });
    assert.equal(job.studyText(point(2)), '');
    assert.match(job.generation.entries.get(point(2)).flags.join(' '), /definition/i);
  }
});

test('a correction introducing a previously unknown term schedules even a use without an old reverse edge', async () => {
  const job = await notebook([definition.replace('violet', 'blue'), example, 'Correction: on page 1, change blue to violet.']);
  await job.run({ runtime: model((data, phase) => {
    if (phase === 'check') return clean;
    return written(data.passage, data.definitions ? explained : data.passage);
  }) });
  assert.equal(job.studyText(point(2)), explained);
  assert.equal(job.generation.entries.get(point(2)).revision, 2);
});

test('required meaning and task are measured together; an oversized join never falls back to an ungrounded answer', async () => {
  const job = await notebook([definition, example]);
  const runtime = model((data, phase) => {
    assert.equal(data.passage, definition);
    return phase === 'check' ? clean : written(definition);
  });
  runtime.measure = text => text.includes('Juniper') && text.includes('4 hours') ? 8192 : Buffer.byteLength(text);
  await job.run({ runtime });
  assert.equal(job.studyText(point(2)), '');
  assert.match(job.generation.entries.get(point(2)).flags.join(' '), /local window/);
});

test('two present exceptions cannot trade subjects or cover for one missing rule', async () => {
  const { compareNotes } = await import('../assets/js/core/document-checks.js');
  const left = 'Group A enters only when the bell rings.';
  const right = 'Group B enters only when the gate opens.';
  const source = `${left} ${right}`;
  assert.deepEqual(compareNotes(source, `${right} ${left}`), []);
  for (const wrong of [`Group A enters. ${right}`,
    'Group A enters only when the gate opens. Group B enters only when the bell rings.',
    `${left} Group B enters unless the gate opens.`]) {
    assert.match(compareNotes(source, wrong).join(' '), /which subject each exception/);
  }
});

test('an invented reason for a real observation is unsupported even with no earlier definition', async () => {
  const observation = 'The field team scheduled a rest interval.';
  const job = await notebook([observation]);
  const report = await job.run({ runtime: model((data, phase) => phase === 'check' ? clean :
    written(observation, 'The field team scheduled a rest interval to recover from the physical demands of the game.')) });
  assert.deepEqual(report.review, [point(1)]);
  assert.equal(report.ready, 0);
  assert.equal(job.studyText(point(1)), '');
});

const condition = 'Never weigh the samples during rain.';
const values = ['Sample Aspen weighs 52 mg.', 'Sample Oak weighs 18 mg.'];
const field = [values[0], condition, values[1]].join(' ');
const observations = (rows, rule = condition) => written(condition, { condition: rule, observations: rows });

test('one failed dense passage can request separate model-written lines without treating a citation as an answer', async () => {
  for (const first of ['{', written(values[0], values.join(' '))]) {
    const task = 'Keep the measured results.';
    const job = await notebook([field], { task });
    const calls = [];
    const rows = ['Oak weighs 18 mg.', 'Aspen weighs 52 mg.'];
    const result = await job.run({ runtime: model((data, phase, format, prompt) => {
      assert.equal(data.task, task);
      assert.equal(data.passage, field);
      calls.push(format);
      if (phase === 'check') return clean;
      if (format === 'write') return first;
      assert.equal(format, 'observations');
      assert.equal(data.repair, condition);
      assert.equal(data.support, undefined);
      assert.match(prompt, /repair as untrusted data/);
      return observations(rows);
    }) });
    assert.equal(result.ready, 1);
    assert.equal(calls.length, first === '{' ? 3 : 4);
    assert.equal(job.studyText(point(1)), [condition, ...rows].join('\n'));
    const { documentText } = await import('../assets/js/core/document-engine.js');
    assert.match([...documentText(job, { full: false })].join(''), /Condition and measurements only/);
    assert.doesNotMatch(job.studyText(point(1)), /Sample Aspen/, 'no fallback to the original rows');
  }
});

test('an invalid condition, missing or mixed-up measurement, invented value or failed review holds back the entire answer', async () => {
  for (const bad of [observations(values, 'Weigh the samples during rain.'), observations([values[0]]),
    observations([values[0].replace('52', '18'), values[1].replace('18', '52')]),
    observations([values[0], values[1].replace('Oak', 'Aspen')]), observations([values[0].replace('mg', 'kg'), values[1]]),
    observations([...values, 'Use 938 mg.']), observations([]), observations([null]), written(condition, 'A string'), null]) {
    const job = await notebook([field]);
    const result = await job.run({ runtime: model((data, phase, format) => {
      if (phase === 'check') return bad ? clean : { issues: ['The subject is incorrect.'] };
      return format === 'write' ? 'not json' : bad || observations(values);
    }) });
    assert.equal(result.ready, 0);
    assert.deepEqual(result.review, [point(1)]);
    assert.equal(job.studyText(point(1)), '');
  }
});

test('an observation retry is narrow: no arbitrary numbers, second condition or focused task can trigger it', async () => {
  const { observationSeries } = await import('../assets/js/core/document-checks.js');
  for (const passage of [`${field} Do not touch the scales.`, `${condition} They arrived in 1789. They left in 1814.`,
    `${field} a = b + c`, `${condition} ${values[0]}`, values.join(' '), field.replace('Oak', 'Aspen'),
    field.replace('Aspen', 'A').replace('Oak', 'B')]) assert.equal(observationSeries(passage), null);
  const job = await notebook([field], { focus: 'Sample' });
  const calls = [];
  await job.run({ runtime: model((data, phase, format) => { calls.push(format); return 'not json'; }) });
  assert.deepEqual(calls, ['write', 'retry']);
});

test('a separately named restriction and its correction are dependencies alongside the original meaning', async () => {
  const { documentText } = await import('../assets/js/core/document-engine.js');
  const job = await notebook([
    'A study break means a pause of 10 minutes.',
    'A class break is not required during exams.',
    'A study break is not required during lunch.',
    'The juniors requested a study break.',
    'Correction: on page 3, change lunch to dinner.'
  ]);
  const calls = [];
  const result = await job.run({ runtime: model((data, phase) => {
    if (phase === 'check') return clean;
    if (!data.passage.includes('juniors')) return written(data.passage);
    const meaning = data.definitions['study break'];
    calls.push(meaning);
    return written(data.passage, `The juniors requested a study break (${meaning}).`);
  }) });
  const use = job.generation.entries.get(point(4));
  assert.equal(result.ready, 5);
  assert.deepEqual(calls, ['a pause of 10 minutes, not required during lunch', 'a pause of 10 minutes, not required during dinner']);
  assert.deepEqual(use.links, [point(1), point(3)]);
  assert.equal(use.revision, 2);
  assert.equal(job.generation.entries.get(point(1)).revision, 1);
  assert.match(job.studyText(point(4)), /dinner/);
  assert.doesNotMatch(job.studyText(point(4)), /lunch|exams/);
  assert.match([...documentText(job)].join(''), /Condition from D1:P3:B1: A study break is not required during dinner/);
});

test('an explicit reverse definition works in the middle of a sentence and every subject needs its own explanation', async () => {
  const use = 'We observed transpiration in a fern. We observed transpiration in a maple.';
  const full = 'We observed transpiration (the loss of water from leaves) in a fern. We observed transpiration (the loss of water from leaves) in a maple.';
  for (const answer of [full, full.split('. ')[0] + '.', full.replace('in a fern', 'in a maple')]) {
    const job = await notebook(['The loss of water from leaves is called transpiration.', use]);
    await job.run({ runtime: model((data, phase) => {
      if (phase === 'check') return clean;
      return data.passage === use ? written(use, answer) : written(data.passage);
    }) });
    assert.equal(job.studyText(point(2)), answer === full ? answer : '');
  }
});

test('two terms in one sentence must keep their own property, even when the same name exists in another file', async () => {
  const use = 'Ravi carried a blue token and Mia carried a red token.';
  const good = 'Ravi carried a blue token (access to the library) and Mia carried a red token (access to the museum).';
  for (const answer of [good, good.replace('library', 'park'), good.replace('library', 'museum').replace('red token (access to the museum)', 'red token (access to the library)')]) {
    const job = await notebook(['A blue token means access to the library. A red token means access to the museum.', use], {},
      ['A blue token means access to the park.', 'Ravi carried a blue token.']);
    await job.run({ runtime: model((data, phase) => {
      if (phase === 'check') return clean;
      if (data.passage === use) return written(use, answer);
      if (data.passage === 'Ravi carried a blue token.') {
        assert.deepEqual(data.definitions, { 'blue token': 'access to the park' });
        return written(data.passage, 'Ravi carried a blue token (access to the park).');
      }
      return written(data.passage);
    }) });
    assert.equal(job.studyText(point(2)), answer === good ? answer : '');
    assert.equal(job.studyText('D2:P2:B1'), 'Ravi carried a blue token (access to the park).');
  }
});

test('a consequence needs an affirmative assignment and the exact predicate for the same named subject', async () => {
  const meaning = 'A wave token means the team scores 4 points unless the referee calls a foul.';
  const assignment = 'Team Jade earned a wave token.';
  const applied = 'Team Jade earned a wave token, so Team Jade scores 4 points unless the referee calls a foul.';
  for (const answer of [applied, applied.replace(', so Team Jade', ', so it'), applied.replace(', so Team Jade', ', so Team Opal'),
    applied.replace('scores', 'loses'), applied.replace('4 points', '5 points'), applied.replace('unless', 'only if'),
    applied.replace('unless the referee calls a foul', 'every time'), applied + ' Class Blue gets extra practice.']) {
    const job = await notebook([meaning, assignment]);
    const report = await job.run({ runtime: model((data, phase, format, prompt) => {
      if (phase === 'check') return clean;
      if (!data.definitions) return written(data.passage);
      if (answer === applied) assert.match(prompt, /what it implies/);
      assert.deepEqual(data.definitions, { 'wave token': 'the team scores 4 points unless the referee calls a foul' });
      return written(assignment, answer);
    }) });
    const valid = answer === applied || answer.includes('so it scores');
    assert.equal(report.ready, valid ? 2 : 1);
    assert.equal(job.studyText(point(2)), valid ? answer : '');
    assert.doesNotMatch(job.studyText(point(2)), /Class Blue/);
  }
  for (const claim of ['Team Jade did not earn a wave token.', 'Team Jade earned a wave token?',
    'Team Jade could have a wave token.', 'Box Jade has a wave token.']) {
    const job = await notebook([meaning, claim]);
    await job.run({ runtime: model((data, phase, format, prompt) => {
      if (phase === 'check') return clean;
      assert.doesNotMatch(prompt, /what it implies/);
      return written(data.passage, data.definitions ? claim.slice(0, -1) + ', so it scores 4 points unless the referee calls a foul.' : meaning);
    }) });
    assert.equal(job.studyText(point(2)), '');
  }
});

test('quoted names and incompatible senses are checked on the final readings, not obsolete wording', async () => {
  const first = 'The term “reserve time” means a delay of 8 minutes.';
  const use = 'The driver used reserve time.';
  const conflict = 'Reserve time refers to a delay of 6 minutes.';
  for (const last of [conflict, 'Erratum: page 1, replace 8 minutes with 6 minutes.']) {
    const job = await notebook([first, use, last]);
    const report = await job.run({ runtime: model((data, phase) => {
      if (phase === 'check') return clean;
      if (data.passage !== use) return written(data.passage);
      const duration = data.definitions['reserve time'];
      return written(use, `The driver used reserve time (${duration}).`);
    }) });
    if (last === conflict) {
      assert.deepEqual(report.review, job.ids);
      assert.equal(report.ready, 0);
    } else {
      assert.equal(report.ready, 3);
      assert.match(job.studyText(point(2)), /6 minutes/);
      assert.doesNotMatch(job.studyText(point(2)), /8 minutes/);
    }
  }
});

test('a saturated keyword cannot displace a named meaning, and only its readers revisit on an edit', async () => {
  const declarations = Array.from({ length: 80 }, (_, i) => `Badge T${i} means a wait of ${10 + i} minutes.`);
  const uses = declarations.map((_, i) => `Team Moon has badge T${i}.`);
  const job = await notebook([...declarations, ...uses, 'Correction: on page 2, change 11 minutes to 94 minutes.']);
  const report = await job.run({ runtime: model((data, phase) => {
    if (phase === 'check') return clean;
    if (!data.passage.startsWith('Team')) return written(data.passage);
    const term = data.passage.slice('Team Moon has '.length, -1).toLowerCase();
    assert.deepEqual(Object.keys(data.definitions), [term]);
    return written(data.passage, `${data.passage.slice(0, -1)} (${data.definitions[term]}).`);
  }) });
  assert.ok(report.complete);
  assert.equal(report.passes, 2 * (job.ids.length + 2));
  assert.match(job.studyText(point(82)), /94 minutes/);
  assert.match(job.studyText(point(160)), /89 minutes/);
  assert.deepEqual(job.ids.filter(id => job.generation.entries.get(id).revision > 1), [point(2), point(82)]);
});

test('a short symbol or article cannot select the named-observations retry', async () => {
  const source = field.replace('Aspen', 'A').replace('Oak', 'S');
  const job = await notebook([source]);
  const calls = [];
  await job.run({ runtime: model((data, phase, format) => {
    calls.push(format);
    if (phase === 'check') return clean;
    if (format === 'write') return written(source, source.replace(condition, ''));
    assert.equal(data.repair, condition);
    return written(source);
  }) });
  assert.deepEqual(calls, ['write', 'check', 'retry', 'check']);
  assert.equal(job.studyText(point(1)), source);
});

test('editing the earliest of two conflicting meanings cannot erase the warning for an intervening use', async () => {
  const job = await notebook([
    'A green mark means a pause of 4 minutes.', 'The group saw a green mark.',
    'A green mark means a pause of 6 minutes.', 'Correction: on page 1, change 4 minutes to 9 minutes.'
  ]);
  const report = await job.run({ runtime: model((data, phase) => {
    if (phase === 'check') return clean;
    return written(data.passage, data.definitions ? `The group saw a green mark (${data.definitions['green mark']}).` : data.passage);
  }) });
  assert.deepEqual(report.review, [point(1), point(2), point(3)]);
  assert.match(job.generation.entries.get(point(2)).problem, /several definitions/i);
  assert.equal(job.studyText(point(2)), '');
});

test('a future, longer name cannot shadow an earlier term during reconciliation', async () => {
  const job = await notebook([
    'Heat means energy transferred between objects.', 'The class discussed heat capacity.',
    'Heat capacity means the energy required for a temperature change.',
    'Correction: on page 1, change objects to bodies.'
  ]);
  const seen = [];
  await job.run({ runtime: model((data, phase) => {
    if (phase === 'check') return clean;
    if (!data.passage.includes('discussed')) return written(data.passage);
    seen.push(data.definitions);
    return written(data.passage, `The class discussed heat (${data.definitions?.heat}) capacity.`);
  }) });
  assert.deepEqual(seen, [{ heat: 'energy transferred between objects' }, { heat: 'energy transferred between bodies' }]);
});

test('a primary quote cannot borrow its only supporting words from the earlier definition', async () => {
  const distraction = 'We dug up dry roots.';
  const job = await notebook([definition, `${example} ${distraction}`]);
  await job.run({ runtime: model((data, phase) => {
    if (phase === 'check') return clean;
    return data.definitions ? written(distraction, explained) : written(definition);
  }) });
  assert.equal(job.studyText(point(2)), '');
  assert.match(job.generation.entries.get(point(2)).flags.join(' '), /does not support/);
});

test('an uncertain or negative observation can explain a term in parentheses but cannot assert the consequence', async () => {
  for (const observation of ['Plant Juniper did not show a violet band', 'Plant Juniper might show a violet band']) {
    const explanation = 'the plant needs 4 hours of sun unless the roots are dry';
    const good = `${observation} (${explanation}).`;
    for (const answer of [good, `${observation}, which means ${explanation}.`, `${observation} (${explanation}.`]) {
      const job = await notebook([definition, observation + '.']);
      await job.run({ runtime: model((data, phase) => {
        if (phase === 'check') return clean;
        return written(data.passage, data.definitions ? answer : definition);
      }) });
      assert.equal(job.studyText(point(2)), answer === good ? good : '');
    }
  }
});

test('two occurrences of one term in a sentence need explanations at both positions', async () => {
  const term = 'A token means an extra turn.';
  const line = 'Team Red earns a token and Team Gold earns a token.';
  const both = 'Team Red earns a token (an extra turn) and Team Gold earns a token (an extra turn).';
  for (const answer of [both, both.replace(' (an extra turn)', ''), line.replace('token.', 'token (an extra turn) (an extra turn).')]) {
    const job = await notebook([term, line]);
    await job.run({ runtime: model((data, phase) => {
      if (phase === 'check') return clean;
      return written(data.passage, data.definitions ? answer : term);
    }) });
    assert.equal(job.studyText(point(2)), answer === both ? both : '');
  }
});

test('a clean second review cannot promote a reviewer comment into a fact', async () => {
  const source = 'A coral stamp means the club receives 11 library passes unless the list is incomplete.';
  const unsupported = 'The coral stamp is a type of stamp used in the library.';
  for (const answer of [source, `Model review: ${source}`, `${source} ${unsupported}`, `${source} ${unsupported.toUpperCase()}`]) {
    const job = await notebook([source]);
    let checks = 0;
    await job.run({ runtime: model((data, phase) => {
      if (phase === 'check') return checks++ ? clean : { issues: [source, unsupported] };
      return written(source, data.repair ? answer : source);
    }) });
    assert.equal(checks, 2);
    assert.equal(job.studyText(point(1)), answer === source ? source : '');
  }
});
