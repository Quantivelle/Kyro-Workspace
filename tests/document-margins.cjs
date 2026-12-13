// Publisher stamps that appear alone on a scanned page must not become study
// text or a negative instruction. Trimming is a view of the immutable page.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
let SourceMemory, DocumentJob, TextbookReview;
before(async () => {
    ({ SourceMemory } = await import('../assets/js/core/document-memory.js'));
    ({ DocumentJob } = await import('../assets/js/core/document-engine.js'));
    ({ TextbookReview } = await import('../assets/js/core/document-review.js'));
});
const book = (texts, limit) => {
    const source = new SourceMemory(limit);
    texts.forEach((text, index) => source.addPage({ file: 1, name: 'Book', page: index + 1, text }));
    return source;
};
const stamp = '© NCERT\nnot to be republished\n';

test('a paired publisher stamp at the page edge is not study text, but the original is unchanged', async () => {
    const source = book([stamp + 'Water boils at 100 °C.', 'Body text', 'More body']);
    const job = new DocumentJob(source);
    await job.run();
    const id = source.pages.get('D1:P1').ids[0];
    assert.equal(source.blocks.get(id).text, stamp + 'Water boils at 100 °C.');
    assert.equal(job.knowledge.base(id), 'Water boils at 100 °C.');
    assert.equal(job.studyText(id), 'Water boils at 100 °C.');
});

test('an unpaired copyright line, an interior notice and ordinary negative text stay in the reading', async () => {
    const source = book(['© NCERT 2006\nDo not heat the sample.', 'First line\nnot to be republished\nSecond line',
        'Keep the lid closed.']);
    const job = new DocumentJob(source);
    await job.run();
    assert.equal(job.knowledge.base(source.pages.get('D1:P1').ids[0]), '© NCERT 2006\nDo not heat the sample.',
        'a credit without the paired notice may be a real attribution');
    assert.equal(job.knowledge.base(source.pages.get('D1:P2').ids[0]), 'First line\nnot to be republished\nSecond line',
        'trimming removes edge lines only, never an interior line');
    assert.equal(job.knowledge.base(source.pages.get('D1:P3').ids[0]), 'Keep the lid closed.');
});

test('a page with only the stamp is unreadable rather than an instruction, and a split page keeps offsets', async () => {
    const only = book([stamp.trim()]);
    const job = new DocumentJob(only);
    await job.run();
    assert.equal(job.knowledge.base(only.pages.get('D1:P1').ids[0]), '');
    const review = new TextbookReview(job);
    assert.equal(review.totals.unreadable, 1);
    assert.equal(review.totals.margins, 1);

    const text = stamp + 'A car travels 120 km in 2 hours.';
    const split = book([text], 40);
    const splitJob = new DocumentJob(split);
    await splitJob.run();
    for (const id of split.pages.get('D1:P1').ids) {
        const block = split.blocks.get(id);
        assert.equal(split.pages.get('D1:P1').text.slice(block.offset, block.offset + block.text.length), block.text);
        assert.ok(!splitJob.knowledge.base(id).includes('not to be republished'));
    }
    assert.equal(split.pages.get('D1:P1').ids.map(id => splitJob.knowledge.base(id)).join(''), 'A car travels 120 km in 2 hours.');
});

test('a stamp repeated on every page still leaves the lesson text and never enters prompts', async () => {
    const source = book([stamp + 'Do not mix the samples.', stamp + 'The mass is 42 mg.', stamp + 'Cool slowly.']);
    const job = new DocumentJob(source, { ai: true });
    const seen = [];
    const runtime = {
        context: 8192, measure: Buffer.byteLength,
        async infer({ phase, prompt }) {
            const data = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1));
            if (data.passage) seen.push(data.passage);
            return JSON.stringify(phase === 'check' ? { issues: [] } : { notes: data.passage, facts: [{ topic: 'Text', quote: data.passage }] });
        }
    };
    await job.run({ runtime });
    for (const passage of seen) assert.doesNotMatch(passage, /republished|©/);
    const lesson = ['Do not mix the samples.', 'The mass is 42 mg.', 'Cool slowly.'];
    assert.ok(seen.every(passage => lesson.includes(passage)), 'retries reuse the cleaned reading');
    for (const passage of lesson) assert.ok(seen.includes(passage));
});
