// The evaluation script marks a reference claim only at its annotated page,
// block and offset. These tests use synthetic books: no textbook is bundled.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

let SourceMemory, DocumentJob, checkpoint, summarize;
before(async () => {
    ({ SourceMemory } = await import('../assets/js/core/document-memory.js'));
    ({ DocumentJob } = await import('../assets/js/core/document-engine.js'));
    ({ checkpoint, summarize } = await import('./evaluate-textbook.mjs'));
});

const digest = text => createHash('sha256').update(text).digest('hex');
const draft = (passage, notes = passage) => ({ notes, facts: [{ topic: 'Evidence', quote: passage }] });
const scripted = reply => ({
    context: 8192, measure: Buffer.byteLength,
    async infer({ phase, prompt }) {
        const data = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1));
        return JSON.stringify(await reply(phase, data));
    }
});
const faithful = (phase, data) => phase === 'check' ? { issues: [] } : draft(data.passage);
const claim = (source, page = 1) => {
    const text = source.pages.get(`D1:P${page}`).text;
    return [page, 0, text.length, digest(text).slice(0, 16), 'claim'];
};
const book = (texts, options = {}) => {
    const source = new SourceMemory();
    texts.forEach((text, index) => source.addPage({ file: 1, name: 'Book', page: index + 1, text }));
    return { source, job: new DocumentJob(source, options) };
};

test('a reference is located by page, block and offset, not by matching text elsewhere', async () => {
    const { source, job } = book(['The mass of the sample is 42 mg.', 'The mass of the sample is 42 mg.'], { ai: true });
    await job.run({ runtime: scripted(faithful) });
    const point = claim(source);
    assert.equal(checkpoint(job, point).status, 'sourceWording');
    assert.equal(checkpoint(job, point).id, 'D1:P1:B1');
    assert.equal(checkpoint(job, claim(source, 2)).status, 'sourceWording');
    assert.equal(checkpoint(job, [2, 0, 34, digest('another sentence').slice(0, 16), 'claim']).status, 'sourceMismatch');
    assert.equal(checkpoint(job, [1, 5, 999, point[3], 'claim']).status, 'sourceMismatch');
    assert.equal(checkpoint(job, [9, 0, 34, point[3], 'claim']).status, 'sourceMismatch');
    const split = new SourceMemory(30);
    split.addPage({ file: 1, name: 'Book', page: 1, text: 'The mass of the sample is 42 mg and it is dry.' });
    const splitJob = new DocumentJob(split, { ai: true });
    await splitJob.run({ runtime: scripted(faithful) });
    const cut = split.blocks.get('D1:P1:B1').text.length;
    const crossing = split.pages.get('D1:P1').text.slice(cut - 3, cut + 2);
    assert.equal(checkpoint(splitJob, [1, cut - 3, cut + 2, digest(crossing).slice(0, 16), 'claim']).status,
        'splitReference', 'a span crossing blocks is not credited to one of them');
});

test('pending, withheld, outside, source-only and formula references are never counted as released evidence', async () => {
    const pending = book(['The mass of the sample is 42 mg.'], { ai: true });
    assert.equal(checkpoint(pending.job, claim(pending.source)).status, 'pending');

    const withheld = book(['The mass of the sample is 42 mg.'], { ai: true });
    await withheld.job.run({ runtime: scripted((phase, data) => {
        if (phase === 'check') return { issues: ['Missing the unit.'] };
        if (data.repair) return '{"notes":"truncated';
        return draft(data.passage);
    }) });
    assert.equal(checkpoint(withheld.job, claim(withheld.source)).status, 'withheld');

    const outside = book(['The mass of the sample is 42 mg.'], { ai: true, focus: 'photosynthesis' });
    await outside.job.run({ runtime: scripted(faithful) });
    assert.equal(checkpoint(outside.job, claim(outside.source)).status, 'outside');

    const plain = book(['The mass of the sample is 42 mg.']);
    await plain.job.run();
    assert.equal(checkpoint(plain.job, claim(plain.source)).status, 'sourceOnly');

    const { source, job } = book(['average speed = \nTotal distance\nTotal time'], { ai: true });
    await job.run({ runtime: scripted(faithful) });
    assert.equal(checkpoint(job, [...claim(source), 'visual']).status,
        'checkPrintedFormula', 'a flattened fraction cannot be credited from extracted text');
});

test('a corrected reading is not the original, independent rephrasing needs a human mark, and a visual formula needs the PDF', async () => {
    const { source, job } = book(['The mass of the sample is 42 mg.', 'Correction: page 1, change 42 mg to 43 mg.'], { ai: true });
    await job.run({ runtime: scripted(faithful) });
    assert.equal(checkpoint(job, claim(source)).status, 'sourceChanged');
    const id = 'D1:P1:B1';
    assert.match(job.knowledge.reading(id), /43 mg/);

    const independent = book(['The mass of the sample is 42 mg.'], { ai: true });
    await independent.job.run({ runtime: scripted(faithful) });
    const record = independent.job.generation.entries.get(id);
    record.notes = 'A sample mass of 42 mg.';
    record.restated = false;
    assert.equal(independent.job.studyText(id), 'A sample mass of 42 mg.');
    assert.equal(checkpoint(independent.job, claim(independent.source)).status, 'needsIndependentMark',
        'released wording that differs from the source is not automatically correct or copied');

    const visual = book(['average speed = \nTotal distance\nTotal time'], { ai: true });
    await visual.job.run({ runtime: scripted(faithful) });
    assert.equal(checkpoint(visual.job, [...claim(visual.source), 'visual']).status, 'checkPrintedFormula');
});

test('the summary reports navigation, counts and a stable digest without claiming accuracy', async () => {
    const { job } = book(['The mass is 42 mg.', 'Page 2 of 2'], { ai: true });
    const result = await job.run({ runtime: scripted(faithful) });
    const stats = { readSeconds: 0.1, processingSeconds: 0.1, totalSeconds: 0.2 };
    const summary = summarize({ job, result, hash: 'f'.repeat(64), stats });
    assert.equal(summary.book, 'Unrecognized edition: no marking key');
    assert.equal(summary.boundariesMatch, null);
    assert.equal(summary.pages, 2);
    assert.equal(summary.blocks, 2);
    assert.equal(summary.ready, result.ready);
    assert.equal(summary.withheld, 0);
    assert.equal(summary.checkpoints.total, 0);
    assert.equal(summary.slice, false);
    assert.equal(summary.sections.length, 1);
    assert.match(summary.sections[0].label, /Whole PDF/);
    assert.equal(summary.mode, 'CPU detailed notes');
    const again = summarize({ job, result, hash: 'f'.repeat(64), stats });
    assert.equal(again.digest, summary.digest);
    assert.equal(summarize({ job, result, hash: 'f'.repeat(64), stats, slice: true }).boundariesMatch, null);
    assert.match(summary.digest, /^[0-9a-f]{64}$/);
    assert.equal(summary.totalSeconds, 0.2);
});
