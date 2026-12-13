// Offline measurement, NOT a pass/fail quality test. Run with a local PDF:
// KYRO_TEXTBOOK=/path/to/book.pdf node tests/evaluate-textbook.mjs
// Add KYRO_GGUF and NODE_PATH for real CPU inference (may take hours).
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { SHORT_PASSAGE_BYTES } from '../assets/js/core/document-memory.js';
import { TextbookReview } from '../assets/js/core/document-review.js';
import { editions } from './textbook-key.mjs';
import { runBook } from './textbook-study.mjs';

const digest = text => createHash('sha256').update(text).digest('hex');
const prose = text => text.trim().replace(/\s+/g, ' ');

// A reference must still occur at the annotated offset in the same book,
// page and block. A citation or a matching statement somewhere else doesn't
// count. A changed body needs independent marking, NOT automatic credit for
// originality or a penalty for rephrasing. Never infer a missing fraction bar.
export function checkpoint(job, [page, start, end, hash, name, kind]) {
    const location = { page, name };
    const sheet = job.source.pages.get(`D1:P${page}`);
    const span = sheet?.text.slice(start, end);
    if (!span || span.length !== end - start || !digest(span).startsWith(hash)) {
        return { ...location, status: 'sourceMismatch' };
    }
    const primary = sheet.ids.map(id => job.source.blocks.get(id)).find(block =>
        block.offset <= start && end <= block.offset + block.text.length);
    if (!primary) return { ...location, status: 'splitReference' };
    const { id } = primary;
    const result = status => ({ ...location, id, status });
    const record = job.generation.entries.get(id);
    if (!job.finished || !record || job.generation.stale.has(id)) return result('pending');
    if (record.outside) return result('outside');
    const reading = job.knowledge.reading(id);
    if (!reading.includes(span)) return result('sourceChanged');
    const body = job.studyText(id);
    if (!body) return result(record.notes ? 'withheld' : 'noDraft');
    if (kind === 'visual') return result('checkPrintedFormula');
    if (!job.ai) return result('sourceOnly');
    const matched = kind === 'table' ? body.includes(span) : prose(body).includes(prose(span));
    if (matched && prose(body) === prose(reading)) return result('sourceWording');
    return result('needsIndependentMark');
}

export function summarize({ job, result, hash, stats, slice = false, shortBytes = 0 }) {
    const { sections, totals } = new TextbookReview(job);
    const key = editions.get(hash);
    const chapters = sections.filter(s => s.label.startsWith('Chapter '));
    const boundariesMatch = !key || slice ? null :
        key.pages === totals.pages && chapters.length === key.starts.length &&
        key.starts.every((page, i) => chapters[i].label === `Chapter ${i + 1}` && chapters[i].page === page);
    const points = key?.points.filter(([page]) => job.source.pages.has(`D1:P${page}`)).map(point => checkpoint(job, point)) || [];
    const counts = {};
    for (const { status } of points) counts[status] = (counts[status] || 0) + 1;
    const study = createHash('sha256');
    for (const id of job.ids) study.update(JSON.stringify([id, job.knowledge.reading(id), job.studyText(id)]) + '\n');
    return {
        book: key?.name || 'Unrecognized edition: no marking key', slice, short: !!shortBytes, mode: job.ai ? 'CPU detailed notes' : 'Source review (no AI)',
        pages: totals.pages, withoutText: totals.unreadable, layoutWarnings: totals.layout,
        damagedPages: totals.damaged, formulaPages: totals.formulas, boundariesMatch,
        blocks: result.total, checked: result.checked, pending: result.pending, flagged: result.review.length,
        ready: result.ready, withheld: totals.withheld, noDraft: totals.noDraft, margins: totals.margins,
        sourceWording: totals.restated, limited: totals.limited, tokens: result.tokens, passes: result.passes,
        peakTokens: result.peak, ...stats, digest: study.digest('hex'),
        sections: sections.map(s => ({ file: s.file, label: s.label, title: s.title, estimated: s.estimated,
            page: s.page, end: s.lastPage, blocks: s.count, ready: s.stats.ready,
            restated: s.stats.restated, withheld: s.stats.withheld, noDraft: s.stats.noDraft,
            damaged: s.stats.damaged, formulas: s.stats.formulas })),
        checkpoints: { total: points.length, counts, points }
    };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    if (!process.env.KYRO_TEXTBOOK) {
        console.error('Set KYRO_TEXTBOOK to a local text PDF. Add KYRO_GGUF to run the CPU model.');
        process.exitCode = 1;
    } else if (process.env.KYRO_TEXTBOOK_PAGES && !/^\d{1,4}-\d{1,4}$/.test(process.env.KYRO_TEXTBOOK_PAGES)) {
        console.error('Set KYRO_TEXTBOOK_PAGES to a physical page range such as 15-19.');
        process.exitCode = 1;
    } else {
        try {
            const pages = process.env.KYRO_TEXTBOOK_PAGES?.split('-').map(Number);
            const shortBytes = process.env.KYRO_TEXTBOOK_SHORT === '1' ? SHORT_PASSAGE_BYTES : 0;
            const result = await runBook(process.env.KYRO_TEXTBOOK, progress => console.error(JSON.stringify(progress)), { pages, shortBytes });
            console.log(JSON.stringify(summarize(result), null, 2));
        } catch {
            console.error('Evaluation interrupted. Check the PDF, local model path, binding and available memory.');
            process.exitCode = 1;
        }
    }
}
