// Chapter navigation, release-gated review and the exported audit use the
// real modules. Navigation is never prompt context or a reason to skip pages.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');

let SourceMemory, DocumentJob, documentText, chapters, review;
before(async () => {
    ({ SourceMemory } = await import('../assets/js/core/document-memory.js'));
    ({ DocumentJob, documentText } = await import('../assets/js/core/document-engine.js'));
    ({ chapters } = await import('../assets/js/core/document-chapters.js'));
    review = await import('../assets/js/core/document-review.js');
});

const book = (name, texts, file = 1) => {
    const source = new SourceMemory();
    texts.forEach((text, index) => source.addPage({ file, name, page: index + 1, text }));
    return source;
};
const draft = (passage, notes = passage) => ({ notes, facts: [{ topic: 'Evidence', quote: passage }] });
const scripted = reply => ({
    context: 8192, measure: Buffer.byteLength,
    async infer({ phase, prompt }) {
        const data = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1));
        return JSON.stringify(await reply(phase, data));
    }
});
const faithful = (phase, data) => phase === 'check' ? { issues: [] } : draft(data.passage);
const sections = source => chapters(source).map(({ file, label, title, page, lastPage, start, count, estimated }) =>
    ({ file, label, title, page, lastPage, start, count, estimated }));

test('contents rows and real headings map through printed folios without skipping a blank page', () => {
    const source = book('Economics', ['Cover\nECONOMICS',
        'Contents\n1. The Story of Village Palampur 1\n2. People as Resource 4\n3. Poverty as a Challenge 7',
        'Chapter 1\nThe Story of Village Palampur\nIntroduction', 'Village text', '',
        'Chapter 2\nPeople as Resource\nIntroduction', 'People text', 'More text',
        'Chapter 3\nPoverty as a Challenge\nIntroduction', 'Poverty text']);
    assert.deepEqual(sections(source), [
        { file: 1, label: 'Opening pages', title: '', page: 1, lastPage: 2, start: 0, count: 2, estimated: false },
        { file: 1, label: 'Chapter 1', title: 'The Story of Village Palampur', page: 3, lastPage: 5, start: 2, count: 2, estimated: false },
        { file: 1, label: 'Chapter 2', title: 'People as Resource', page: 6, lastPage: 8, start: 4, count: 3, estimated: false },
        { file: 1, label: 'Chapter 3', title: 'Poverty as a Challenge', page: 9, lastPage: 10, start: 7, count: 2, estimated: false }
    ]);
    const all = chapters(source);
    assert.equal(all.reduce((sum, s) => sum + s.count, 0), source.blocks.size);
    assert.equal(all[0].start, 0);
    all.slice(1).forEach((section, i) => assert.equal(section.start, all[i].start + all[i].count));
    assert.equal(source.pages.get('D1:P5').ids.length, 0, 'a blank page contributes no blocks');
    assert.equal(chapters(source)[1].lastPage, 5, 'a blank page still belongs to its chapter interval');
});

test('a contents page without body headings maps by repeated folio votes and marks pages estimated', () => {
    const texts = ['Cover'];
    texts.push('Contents\n1. The First Unit 1\n2. The Second Unit 5\n3. The Third Unit 9');
    for (let page = 3; page <= 12; page++) texts.push(`The Book Title\nBody prose without headings.\n${page - 2}`);
    assert.deepEqual(sections(book('Book', texts)).map(s => [s.label, s.page, s.lastPage, s.estimated]), [
        ['Opening pages', 1, 2, false], ['Chapter 1', 3, 6, true], ['Chapter 2', 7, 10, true], ['Chapter 3', 11, 12, true]
    ]);
    // A lone number is not a chapter, a table cell or a page offset.
    assert.deepEqual(sections(book('Book', ['Cover', '59', 'Chapter 1\nMotion'])), [
        { file: 1, label: 'Opening pages', title: '', page: 1, lastPage: 2, start: 0, count: 2, estimated: false },
        { file: 1, label: 'Chapter 1', title: 'Motion', page: 3, lastPage: 3, start: 2, count: 1, estimated: false }
    ]);
});

test('headings without a contents page and each file keep independent chapter intervals', () => {
    const source = book('Science', ['Cover photo', 'Chapter 1\nMotion\nText', 'Chapter 2\nForce\nText']);
    source.addPage({ file: 2, name: 'Workbook', page: 1, text: 'Workbook cover' });
    source.addPage({ file: 2, name: 'Workbook', page: 2, text: 'Unit 1\nPractice\nQuestions' });
    assert.deepEqual(sections(source).map(s => [s.file, s.label, s.page, s.lastPage, s.start, s.count]), [
        [1, 'Opening pages', 1, 1, 0, 1], [1, 'Chapter 1', 2, 2, 1, 1], [1, 'Chapter 2', 3, 3, 2, 1],
        [2, 'Opening pages', 1, 1, 3, 1], [2, 'Unit 1', 2, 2, 4, 1]
    ]);
    assert.deepEqual(sections(book('Notes', ['just prose', 'more prose'])), [
        { file: 1, label: 'Whole PDF', title: '', page: 1, lastPage: 2, start: 0, count: 2, estimated: false }
    ]);
});

test('layout warnings separate damaged characters from flattened multi-line formulas', () => {
    assert.equal(review.layoutWarning('Ordinary text\nwith a second line.'), null);
    assert.equal(review.layoutWarning('\u001f\u001f\u001f\u001f\n1. Question'), null, 'a run between lines is a separator');
    assert.equal(review.layoutWarning('mass\u001fof water').kind, 'damaged');
    assert.equal(review.layoutWarning('the mass\ufffd value').kind, 'damaged');
    assert.equal(review.layoutWarning('a value \ufffd here').kind, 'damaged', 'a lone replacement glyph is still damage');
    assert.equal(review.layoutWarning('average speed = \nTotal distance travelled\nTotal time taken').kind, 'formula');
    assert.match(review.layoutWarning('x\u0092s value').message, /PDF/);
});

test('the review counts readable pages, margins, damage and withheld drafts from released text only', async () => {
    const source = book('Book', ['The mass of the sample is 42 mg.', 'The mass\ufffd is 42 mg.',
        'average speed = \nTotal distance\nTotal time', 'Page 4 of 4']);
    const job = new DocumentJob(source, { ai: true });
    const report = await job.run({ runtime: scripted((phase, data) => {
        if (phase === 'check') return data.passage.includes('mass') ? { issues: ['Missing the unit.'] } : { issues: [] };
        if (data.repair) return '{"notes":"truncated';
        return draft(data.passage);
    }) });
    assert.equal(report.withheld, 2, 'both mass passages keep a draft the checks reject');
    const snapshot = new review.TextbookReview(job);
    assert.equal(snapshot.gradable, true);
    assert.equal(snapshot.totals.pages, 4);
    assert.equal(snapshot.totals.unreadable, 1, 'a page with nothing beyond margins has no study text');
    assert.equal(snapshot.totals.margins, 1);
    assert.equal(snapshot.totals.withheld, 2);
    assert.equal(snapshot.totals.ready, 1);
    assert.equal(snapshot.totals.damaged, 1);
    assert.equal(snapshot.totals.formulas, 1);
    assert.equal(snapshot.totals.layout, 2);
    assert.deepEqual([...snapshot.warnings.keys()], ['D1:P2', 'D1:P3']);
    assert.match(review.coverage(snapshot.totals, 4, true), /1\/4 blocks with notes · 1 margin only · 2 withheld/);
    assert.match(review.assessment(snapshot.totals), /^0\/1 marked/);
    assert.equal(review.pageRange(snapshot.sections[0]), 'PDF pages 1–4');
    assert.equal(review.pageRange({ page: 7, lastPage: 7 }), 'PDF page 7');
    assert.equal(review.pageRange({ page: 0 }), 'File unavailable');
    const text = [...review.reviewText(snapshot)].join('');
    assert.match(text, /Counts describe availability, not accuracy/);
    assert.match(text, /1 margin only · 2 withheld/);
    assert.match(text, /2 page warnings/);
    assert.match(text, /D1:P2: Some characters on this page may be unreadable/);
    assert.doesNotMatch(text, /\[object Object\]/);
    assert.match(review.assessment({ ready: 2, explained: 1, facts: 1, missing: 0, incorrect: 0 }),
        /1 explanation · 1 facts only · 0 missing details/);
});

test('only released blocks can be marked, explanations need independent wording, and marks change no output', async () => {
    const source = book('Book', ['The mass of the sample is 42 mg.', 'Do not heat the sample.', 'Page 3 of 3']);
    const job = new DocumentJob(source, { ai: true });
    await job.run({ runtime: scripted(faithful) });
    assert.ok(job.studyText(job.ids[0]));
    const snapshot = new review.TextbookReview(job);
    assert.equal(snapshot.gradable, true);
    const before = [...documentText(job, { review: snapshot })].join('');
    assert.equal(snapshot.canExplain(job.ids[0]), false, 'notes copied from the source are not an explanation');
    assert.equal(snapshot.mark(0, 'explained'), false);
    assert.equal(snapshot.mark(0, 'bogus'), false);
    assert.equal(job.studyText(job.ids[2]), '');
    assert.equal(snapshot.mark(2, 'facts'), false, 'a margin-only block has no released text to mark');
    assert.equal(snapshot.mark(0, 'facts'), true);
    assert.equal(snapshot.mark(0, 'missing'), true, 'a mark can be revised');
    assert.equal(snapshot.grade(job.ids[0]), 'missing');
    assert.equal(snapshot.totals.missing, 1);
    assert.equal(snapshot.totals.facts, 0);
    assert.equal(snapshot.sectionAt(0).stats.missing, 1);
    assert.equal(snapshot.mark(0, ''), true);
    assert.equal(snapshot.totals.missing, 0);
    assert.equal(snapshot.grade(job.ids[0]), '');
    assert.equal(snapshot.nextUnmarked(-1), 0, 'the released block is unmarked again');
    assert.equal(job.studyText(job.ids[0]), 'The mass of the sample is 42 mg.');
    snapshot.mark(0, 'incorrect');
    assert.equal(snapshot.nextUnmarked(0), 1);
    snapshot.mark(1, 'facts');
    assert.equal(snapshot.nextUnmarked(0), -1);
    assert.equal(job.report().ready, 2, 'marks never change which blocks are released');
});

test('the downloaded audit names each chapter, warning and manual mark without relabelling notes as accurate', async () => {
    const source = book('Book', ['Chapter 1\nMotion\nA car travels 120 km in 2 hours.',
        'Chapter 2\nForce\nA mass of 42 mg is used.']);
    const job = new DocumentJob(source, { ai: true });
    await job.run({ runtime: scripted(faithful) });
    const snapshot = new review.TextbookReview(job);
    assert.equal(snapshot.mark(0, 'facts'), true);
    const text = [...documentText(job, { review: snapshot })].join('');
    assert.match(text, /--- D1 · Chapter 1 · PDF page 1 ---/);
    assert.match(text, /Your check: Accurate facts only/);
    assert.match(text, /--- Source report · not generated notes ---/);
    assert.match(text, /Your checks \(one per released block\): 1\/2 marked/);
    assert.ok(text.indexOf('Chapter 2') < text.indexOf('Source report'));
    assert.throws(() => [...documentText(job, { review: new review.TextbookReview(new DocumentJob(book('Other', ['x']))) })],
        /Start a new report/);
    const ungraded = new review.TextbookReview(job);
    assert.doesNotMatch([...documentText(job, { summary: true, review: ungraded })].join(''), /Your check:/);
    assert.equal(ungraded.mark(0, 'facts'), true, 'a fresh snapshot can mark a finished job again');
    const short = [...documentText(job, { full: false, summary: true, review: ungraded })].join('');
    assert.match(short, /Source report · not generated notes/);
    assert.match(short, /Textbook review/);
    assert.match(short, /Your check: Accurate facts only/);
    assert.doesNotMatch(short, /Original text:/);
    assert.doesNotMatch([...documentText(job, { full: false })].join(''), /Textbook review/,
        'the default export remains the notes or original text alone');
});

test('an unfinished or source-only job offers navigation but no marking', async () => {
    const source = book('Book', ['The mass is 42 mg.', 'Chapter 1\nMotion']);
    const reviewOnly = new review.TextbookReview(new DocumentJob(source));
    assert.equal(reviewOnly.gradable, false);
    assert.equal(reviewOnly.mark(0, 'facts'), false);
    assert.equal(reviewOnly.nextUnmarked(0), -1);
    assert.match([...review.reviewText(reviewOnly)].join(''), /^[\s\S]*Textbook review/);
    assert.doesNotMatch([...review.reviewText(reviewOnly)].join(''), /Your checks \(one per released block\)/);
    const pending = new DocumentJob(source, { ai: true });
    const snapshot = new review.TextbookReview(pending);
    assert.equal(snapshot.gradable, false);
    assert.equal(snapshot.totals.pending, snapshot.job.ids.length);
    assert.equal(snapshot.mark(0, 'facts'), false);
});
