import { DefinitionIndex, definitionSources } from './document-definitions.js';
import { literalOffsets, marginReadings, statementSpans, words } from './document-passages.js';

// The source is immutable. In particular a later erratum changes the reading
// used by the writer, never the text a reader can inspect at the cited address.
const pageId = (file, page) => `D${file}:P${page}`;

// Very short rows can exceed the recovery budget long before the byte
// ceiling. Allow at most six full groups of twelve, leaving room for a
// retry of each. A self-check instead starts with one statement at a time.
const STATEMENTS_PER_BLOCK = 72;
// A short passage is a few whole sentences, not a single PDF line. Keep the
// reading large enough to carry an idea and small enough that a 0.5B model can
// still answer inside a 512-token reply instead of stalling on a whole page.
export const SHORT_PASSAGE_BYTES = 700;
const SHORT_PASSAGE_STATEMENTS = 4;
export function* splitSource(text, limit, perStatement = false, shortBytes = 0) {
    if (!Number.isSafeInteger(limit) || limit < 4) throw new RangeError('Invalid source budget');
    if (shortBytes) {
        if (!Number.isSafeInteger(shortBytes) || shortBytes < 4) throw new RangeError('Invalid source budget');
        yield* shortGroups(text, limit, Math.min(shortBytes, limit));
        return;
    }
    const width = perStatement ? 1 : STATEMENTS_PER_BLOCK;
    // Keep the boundary until we actually see the next statement. This
    // preserves separators, trailing space and exact offsets on repeated rows
    // without keeping a second list of all statements on a very long page.
    let start = 0, boundary = 0, used = 0;
    for (const { end } of statementSpans(text)) {
        if (used === width) {
            yield* byteSlices(text, limit, start, boundary);
            start = boundary;
            used = 0;
        }
        boundary = end;
        used++;
    }
    yield* byteSlices(text, limit, start, text.length);
}

// statementSpans() ends a statement at every PDF line break, so grouping a few
// of them joins wrapped lines back into sentences while preserving exact
// offsets. A group never crosses the block ceiling either.
function* shortGroups(text, limit, maxBytes) {
    let start = 0, end = 0, used = 0, count = 0;
    for (const span of statementSpans(text)) {
        const size = byteLength(text.slice(span.start, span.end));
        if (count && (used + size > maxBytes || count >= SHORT_PASSAGE_STATEMENTS)) {
            yield* byteSlices(text, limit, start, end);
            // Keep the separator before the next statement in the next group:
            // every part must join back into the original page byte for byte.
            start = end;
            used = 0;
            count = 0;
        }
        end = span.end;
        used += size;
        count++;
    }
    // statementSpans() ends the last span before trailing whitespace, so a
    // final slice must still carry the page's exact tail. Never yield a
    // whitespace-only block just to reach it.
    if (end < text.length) end = text.length;
    if (end > start && text.slice(start, end).trim()) yield* byteSlices(text, limit, start, end);
}

function byteLength(text) {
    let bytes = 0;
    for (const ch of text) {
        const cp = ch.codePointAt(0);
        bytes += cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
    }
    return bytes;
}

// Bound even a single uninterrupted line. Prefer a paragraph/line boundary,
// preserve separators and never split a surrogate pair. Byte counts here are
// just for partitioning: inference additionally measures the actual prompt.
function* byteSlices(text, limit, start, stop) {
    while (start < stop) {
        let end = start;
        let bytes = 0;
        let sentence = 0;
        let line = 0;
        let word = 0;
        while (end < stop) {
            const cp = text.codePointAt(end);
            bytes += cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
            if (bytes > limit) break;
            end += cp < 65536 ? 1 : 2;
            if (bytes > limit / 2) {
                if ((cp === 32 || cp === 10) && /[.!?]/.test(text[end - 2])) sentence = end;
                if (cp === 10) line = end;
                if (cp === 32) word = end;
            }
        }
        if (end < stop) end = sentence || line || word || end;
        yield { offset: start, text: text.slice(start, end) };
        start = end;
    }
}

export class SourceMemory {
    pages = new Map();
    blocks = new Map();
    gaps = [];

    constructor(blockBytes = 2800, { perStatement = false, shortBytes = 0 } = {}) {
        this.blockBytes = blockBytes;
        this.perStatement = perStatement;
        this.shortBytes = shortBytes;
    }

    addPage({ file, page, name, text = '', error = '' }) {
        const key = pageId(file, page);
        if (!Number.isSafeInteger(file) || file < 1 || !Number.isSafeInteger(page) || page < 0 ||
            (!page && !error) || typeof name !== 'string' || typeof text !== 'string' ||
            typeof error !== 'string' || this.pages.has(key)) throw new Error('Invalid or duplicate source page');
        const ids = [];
        const problem = error || (text.trim() ? '' : 'No selectable text. Check this page for images or scans.');
        if (problem) this.gaps.push(Object.freeze({ file, page, name, problem }));
        if (text.trim()) {
            for (const part of splitSource(text, this.blockBytes, this.perStatement, this.shortBytes)) {
                const id = `${key}:B${ids.length + 1}`;
                ids.push(id);
                this.blocks.set(id, Object.freeze({ ...part, id, file, name, page, index: ids.length - 1 }));
            }
        }
        this.pages.set(key, Object.freeze({ file, page, name, text, error, ids: Object.freeze(ids) }));
    }

    onPage(file, page) {
        return this.pages.get(pageId(file, page))?.ids || [];
    }
}

function continues(left, right) {
    if (!left.trim() || !right.trim() || /[.!?;][”"')\]]?\s*$/.test(left)) return false;
    return !/\n\s*$/.test(left) || /^\s*[a-z]/.test(right);
}

function references(text) {
    return [...text.matchAll(/\b(?:page|p\.)\s*(\d+)\b/gi)].map(match => Number(match[1]));
}

// Only an explicit, unambiguous literal replacement on a specified page can
// change a reading. A later claim or a model's suggestion is not an erratum.
function correction(text) {
    // A question, negated instruction or choice isn't an authoritative change.
    if (/\?|\b(?:do not|don't|no correction|not a correction|never|possibly|perhaps|could|might|or|if)\b/i.test(text) ||
        [...text.matchAll(/\b(?:replace|change|should)\b/gi)].length !== 1) return null;
    const forward = /\b(?:replace|change)\s+(.{1,100}?)\s+(?:with|to)\s+(.{1,100}?)(?=[.;](?:\s|$)|$)/i.exec(text);
    const reverse = /\bshould\s+(?:be|read)\s+(.{1,100}?)\s+(?:instead of|rather than|not)\s+(.{1,100}?)(?=[.;](?:\s|$)|$)/i.exec(text);
    const direct = /\b(?:page|p\.)\s*\d+[,:]?\s+(.{1,100}?)\s+should\s+(?:be|read)\s+(.{1,100}?)(?=[.;](?:\s|$)|$)/i.exec(text);
    const edit = forward || (reverse && [null, reverse[2], reverse[1]]) || direct;
    if (!edit) return null;
    const clean = part => part.trim().replace(/,$/, '').replace(/^["“']|["”']$/g, '');
    const before = clean(edit[1]);
    const after = clean(edit[2]);
    return before && after && before !== after ? { before, after } : null;
}

// Search the whole *effective* page, including words spanning block boundaries.
// Don't change part of a number or silently edit just one half of a split phrase.
function uniqueMatch(ids, reading, before) {
    const parts = ids.map(reading);
    const page = parts.join('');
    let offset = -1;
    for (const i of literalOffsets(page, before)) {
        if (offset >= 0) return null;
        offset = i;
    }
    if (offset < 0) return null;
    for (const [index, part] of parts.entries()) {
        if (offset < part.length) return offset + before.length <= part.length ? { id: ids[index], offset } : null;
        offset -= part.length;
    }
}

export class KnowledgeMemory {
    // Evidence quotes always refer to the current reading of a specific block.
    facts = new Map();
    changes = new Map();
    concerns = new Map();
    #uncited = new Map();
    #terms = new Map();
    #base;
    #readings = new Map();
    #seen = new Set();

    constructor(source, { definitions = false } = {}) {
        this.source = source;
        if (definitions) this.definitions = new DefinitionIndex();
        this.#base = marginReadings(source);
    }

    base(id) { return this.#base.get(id) ?? this.source.blocks.get(id).text; }
    reading(id) { return this.#readings.get(id) ?? this.base(id); }

    // Never index model labels, generated text or a different file's terms.
    *#keywords(id) {
        const { file } = this.source.blocks.get(id);
        for (const word of words(this.reading(id), 4, 48)) yield `${file}:${word}`;
    }

    #flag(id, message) {
        if (!this.concerns.has(id)) this.concerns.set(id, new Set());
        this.concerns.get(id).add(message);
    }

    #forget(id) {
        if (!this.facts.has(id)) return;
        for (const word of this.#keywords(id)) {
            this.#terms.get(word)?.delete(id);
        }
        this.facts.delete(id);
        this.#uncited.delete(id);
    }

    // Retain mechanically detected facts even if the draft missed them. Do not
    // pass those off as model citations or add them to subsequent prompts.
    evidence(id) {
        return [...(this.facts.get(id) || []), ...(this.#uncited.get(id) || [])];
    }

    remember(id, facts, detected = []) {
        this.#forget(id);
        this.facts.set(id, facts);
        if (detected.length) {
            const quoted = new Set(facts.map(f => f.quote));
            this.#uncited.set(id, detected.filter(f => !quoted.has(f.quote)));
        }
        for (const keyword of this.#keywords(id)) {
            if (!this.#terms.has(keyword)) this.#terms.set(keyword, new Set());
            const posting = this.#terms.get(keyword);
            // Permanently ignore a saturated posting instead of storing the
            // same high-frequency header once for every page in the book.
            if (posting?.size >= 64) this.#terms.set(keyword, null);
            else posting?.add(id);
        }
    }

    // Only explicit references and actual continuations are dependencies.
    context(block) {
        const direct = new Set();
        for (const page of new Set(references(this.reading(block.id)))) {
            for (const id of this.source.onPage(block.file, page)) {
                if (id !== block.id) direct.add(id);
                if (direct.size === 4) return [...direct];
            }
        }
        const siblings = this.source.onPage(block.file, block.page);
        const previous = siblings[block.index - 1];
        const next = siblings[block.index + 1];
        const text = this.reading(block.id);
        if (previous && continues(this.reading(previous), text)) direct.add(previous);
        if (next && continues(text, this.reading(next))) direct.add(next);
        return [...direct].slice(0, 4);
    }

    // Topic matches are for navigation only, not evidence for another passage.
    related(block, links = this.context(block)) {
        if (links.length >= 4) return links;
        const direct = new Set(links);
        const scores = new Map();
        for (const word of this.#keywords(block.id)) {
            const ids = this.#terms.get(word);
            if (!ids) continue;
            for (const id of ids) {
                if (id === block.id || direct.has(id)) continue;
                const score = scores.get(id) || { hits: 0, weight: 0 };
                score.hits++;
                score.weight += 1 / ids.size;
                scores.set(id, score);
            }
        }
        // One shared word does not make two passages related. A single-word
        // heading is the exception when the passage explicitly names it.
        const ranked = [...scores].filter(([id, score]) => score.hits >= 2 || /^\p{L}+$/u.test(this.reading(id).trim()))
            .sort((a, b) => b[1].weight - a[1].weight);
        return [...direct, ...ranked.map(([id]) => id)].slice(0, 4);
    }

    // Idempotence matters when stopping and resuming in the middle of a window.
    observe(block) {
        if (this.#seen.has(block.id)) return [];
        this.#seen.add(block.id);
        const changed = new Set();
        for (const line of this.base(block.id).split(/\r?\n/)) {
            if (!/^\s*(?:[•*-]\s*)?(?:correction|erratum|errata|corrigendum)\b/i.test(line)) continue;
            const pages = references(line);
            const edit = correction(line);
            const ids = pages.length === 1 ? this.source.onPage(block.file, pages[0]) : [];
            const match = edit && uniqueMatch(ids, id => this.reading(id), edit.before);
            if (!match || match.id === block.id) {
                this.#flag(block.id, 'Check this correction: no unique matching passage.');
                for (const id of ids) {
                    this.#flag(id, `Check the possible correction in ${block.id}.`);
                    changed.add(id);
                }
                continue;
            }
            const { id, offset } = match;
            const value = this.reading(id);
            this.#forget(id);
            this.#readings.set(id, value.slice(0, offset) + edit.after + value.slice(offset + edit.before.length));
            if (!this.changes.has(id)) this.changes.set(id, []);
            this.changes.get(id).push(Object.freeze({ ...edit, offset, source: block.id }));
            changed.add(id);
        }
        for (const id of changed) {
            if (id !== block.id && this.#seen.has(id)) {
                this.definitions?.learn(this.source.blocks.get(id), this.reading(id), true);
            }
        }
        this.definitions?.learn(block, this.reading(block.id));
        return changed;
    }

    recall(block) {
        const result = this.definitions?.recall(block, this.reading(block.id)) || { definitions: [] };
        const uncertain = definitionSources(result.definitions).find(id => this.concerns.has(id));
        return uncertain ? { definitions: [], problem: `Check the possible correction to the definition in ${uncertain}.` } : result;
    }
}

export class GenerationMemory {
    entries = new Map();
    stale = new Set();
    #usedBy = new Map();

    put(record) {
        const old = this.entries.get(record.id);
        for (const id of old?.links || []) this.#usedBy.get(id)?.delete(record.id);
        for (const id of record.links) {
            if (!this.#usedBy.has(id)) this.#usedBy.set(id, new Set());
            this.#usedBy.get(id).add(record.id);
        }
        this.entries.set(record.id, { ...record, revision: (old?.revision || 0) + 1 });
        this.stale.delete(record.id);
    }

    flagConflict(id, witness) {
        const record = this.entries.get(id);
        if (record.conflict) return;
        record.conflict = witness;
        for (const dependent of this.#usedBy.get(id) || []) {
            const user = this.entries.get(dependent);
            if (user.definitions?.some(d => d.id === id || d.conditionId === id)) user.flags.push(`Check the conflicting source of a definition in ${id}.`);
        }
        record.flags.push(id === witness ? 'Check for conflicting statements in this passage.'
            : `Possible conflict with ${witness}. Compare the two sources.`);
    }

    // Only direct readers need invalidation: support contains source evidence,
    // not other generated drafts. There is no recursive summary of summaries.
    invalidate(id) {
        if (this.entries.has(id)) this.stale.add(id);
        for (const dependent of this.#usedBy.get(id) || []) this.stale.add(dependent);
    }
}
