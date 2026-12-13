import { chapters } from './document-chapters.js';

export const grades = Object.freeze({
    explained: 'Clear, accurate explanation',
    facts: 'Accurate facts only',
    missing: 'Important detail missing',
    incorrect: 'Incorrect or unsupported claim'
});

export function pageRange({ page, lastPage }) {
    if (!page) return 'File unavailable';
    return page === lastPage ? `PDF page ${page}` : `PDF pages ${page}–${lastPage}`;
}

// Only flag specific risks seen in text layers. A run of controls between
// lines is a separator artefact (e.g. rules); a control, replacement glyph or
// private-use character touching words is damage. A detected line break after
// '=' might be a fraction whose bar vanished, not a division we can restore.
// Never try to infer an operator or alter the primary from this warning.
const bad = /[\u0000-\u0008\u000b\u000e-\u001f\u007f-\u009f\ufffd\p{Co}]/u;
export function layoutWarning(text) {
    for (let i = 0; i < text.length;) {
        if (!bad.test(text[i])) { i++; continue; }
        let end = i + 1;
        while (end < text.length && bad.test(text[end])) end++;
        if (/[\ufffd\p{Co}]/u.test(text.slice(i, end)) || /\S/.test(text[i - 1] || '') || /\S/.test(text[end] || '')) {
            return { kind: 'damaged', message: 'Some characters on this page may be unreadable or overprinted. Check them in the PDF.' };
        }
        i = end;
    }
    if (/=[ \t]*\r?\n[^\r\n]{1,70}\r?\n\s*[\p{L}\p{N}]/u.test(text)) {
        return { kind: 'formula', message: 'A formula spans several lines. A fraction, sign or power may be flattened in the extracted text. Check it in the PDF.' };
    }
    return null;
}

function counts() {
    return { pages: 0, unreadable: 0, layout: 0, damaged: 0, formulas: 0, ready: 0, outside: 0, pending: 0, margins: 0,
        withheld: 0, noDraft: 0, limited: 0, restated: 0, explained: 0, facts: 0, missing: 0, incorrect: 0 };
}

// Partition blocks using the *final release rule*, not draft text, prompts,
// citations, detected facts, headings or the contents of the source report.
function outcome(job, id) {
    const record = job.generation.entries.get(id);
    if (!record || job.generation.stale.has(id)) return 'pending';
    if (record.outside) return 'outside';
    if (job.studyText(id)) return 'ready';
    if (!job.knowledge.reading(id).trim()) return 'margins';
    return record.notes ? 'withheld' : 'noDraft';
}

export function coverage(stats, count, ai) {
    const fields = [`${stats.ready}/${count} blocks with ${ai ? 'notes' : 'text'}`];
    for (const [key, label] of [['outside', 'outside topic'], ['pending', 'pending'], ['margins', 'margin only'],
        ['withheld', 'withheld'], ['noDraft', 'without a draft'], ['restated', 'in source wording'], ['limited', 'limited']]) {
        if (stats[key]) fields.push(`${stats[key]} ${label}`);
    }
    return fields.join(' · ');
}

export function marked(stats) {
    return stats.explained + stats.facts + stats.missing + stats.incorrect;
}

export function assessment(stats) {
    const plural = (count, one) => `${count} ${count === 1 ? one : one + 's'}`;
    return `${marked(stats)}/${stats.ready} marked · ${plural(stats.explained, 'explanation')} · ` +
        `${stats.facts} facts only · ${plural(stats.missing, 'missing detail')} · ${stats.incorrect} incorrect`;
}

// One snapshot per pause/finish. Marks only exist after the final comparison,
// in the tab. They cannot clear a flag, release a draft or feed model prompts.
export class TextbookReview {
    #marks = new Map();
    totals = counts();
    warnings = new Map();

    constructor(job) {
        this.job = job;
        this.gradable = job.ai && job.finished;
        this.sections = chapters(job.source);
        const pages = job.source.pages.values();
        let page = pages.next().value;
        for (const section of this.sections) {
            const stats = counts();
            section.stats = stats;
            while (page && page.file === section.file && page.page <= section.lastPage) {
                if (page.page) {
                    stats.pages++;
                    if (!page.ids.some(id => job.knowledge.base(id).trim())) stats.unreadable++;
                    else {
                        const warning = layoutWarning(page.text);
                        if (warning) {
                            stats.layout++;
                            stats[warning.kind === 'formula' ? 'formulas' : 'damaged']++;
                            this.warnings.set(`D${page.file}:P${page.page}`, warning);
                        }
                    }
                }
                page = pages.next().value;
            }
            for (let i = section.start; i < section.start + section.count; i++) {
                const id = job.ids[i];
                const status = outcome(job, id);
                stats[status]++;
                if (status !== 'ready') continue;
                const record = job.generation.entries.get(id);
                if (record.resultsOnly || record.rawRows) stats.limited++;
                if (record.restated) stats.restated++;
            }
            for (const key of Object.keys(stats)) this.totals[key] += stats[key];
        }
    }

    sectionAt(position) {
        return this.sections.find(section => position >= section.start && position < section.start + section.count);
    }

    grade(id) { return this.#marks.get(id) || ''; }

    canExplain(id) {
        if (!this.gradable || !this.job.studyText(id)) return false;
        const record = this.job.generation.entries.get(id);
        return !record.restated && !record.question && !record.resultsOnly && !record.rawRows;
    }

    mark(position, grade) {
        const section = this.sectionAt(position);
        const id = this.job.ids[position];
        if (!this.gradable || !section || !this.job.studyText(id) || (grade && !Object.hasOwn(grades, grade)) ||
            (grade === 'explained' && !this.canExplain(id))) return false;
        const old = this.grade(id);
        for (const stats of [section.stats, this.totals]) {
            if (old) stats[old]--;
            if (grade) stats[grade]++;
        }
        if (grade) this.#marks.set(id, grade);
        else this.#marks.delete(id);
        return true;
    }

    nextUnmarked(position) {
        if (!this.gradable) return -1;
        const ids = this.job.ids;
        for (let step = 1; step <= ids.length; step++) {
            const target = (position + step) % ids.length;
            const id = ids[target];
            if (!this.#marks.has(id) && this.job.studyText(id)) return target;
        }
        return -1;
    }
}

export function* reviewText(review) {
    yield '\nTextbook review · physical PDF pages · chapter boundaries may be approximate\n';
    yield 'Counts describe availability, not accuracy. Check the PDF for images and missing text.\n';
    if (review.gradable) yield `Your checks (one per released block): ${assessment(review.totals)}\n`;
    for (const section of review.sections) {
        const { stats, label, title, file, count, estimated } = section;
        yield `D${file} · ${label}${title ? ': ' + title : ''} · ${pageRange(section)}${estimated ? ' (estimated)' : ''}\n`;
        yield `${coverage(stats, count, review.job.ai)} · ${stats.unreadable} pages without study text · ${stats.layout} page warnings\n`;
        if (review.gradable) yield `Your checks: ${assessment(stats)}\n`;
    }
    for (const [id, warning] of review.warnings) yield `! ${id}: ${warning.message}\n`;
}
