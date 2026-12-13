// A reading is a view of a source block, never a replacement for the PDF text.
// In particular, a bare number in the middle of a page can be important data.
export const pageLabel = /^(?:page|pg\.?|p\.)\s*\d+(?:\s*(?:of|\/)\s*\d+)?$/i;

// Long runs of independent single-letter codes are data, not headings.
export function codedRow(line) {
    return /^(?:[A-Z][ \t]+){31,}[A-Z]$/.test(line.trim());
}

// Preserve simple printed rows, not just Markdown tables. Don't guess
// what a comma between digits means: compare the cells as written.
export function columnLine(line) {
    if (/[|\t]/.test(line)) return true;
    const start = /^ *[\p{L}\p{N}_-]{1,32}(?: [\p{L}\p{N}_-]{1,24})?(?: *[,;] *| {2,})/u.exec(line);
    if (!start) return false;
    const next = line.slice(start[0].length);
    return /^[+−.\p{Sc}-]?\d/u.test(next) || /^[\p{L}][\p{L}\p{N}_.%°/-]{0,24}(?: *[,;]| {2,}| *$)/u.test(next);
}

function marginKey(line, page, adjacent) {
    // Repeated column headings label a fresh set of numbers on each page.
    if (codedRow(line) || columnLine(line) && columnLine(adjacent || '')) return '';
    const title = line.trim().replace(/\s+/g, ' ').replace(/\s*[-|·—–]\s*page\s+\d+(?:\s+of\s+\d+)?$/i, '');
    if (title === String(page)) return '#';
    if (title.length > 80) return '';
    if (/^(?:©|copyright\b|https?:\/\/|www\.)/i.test(title)) return title;
    // Be conservative: keep repeated statements, precautions, equations and
    // measurements. A running title must also repeat at the same page edge.
    const heading = title.replace(/\b(class|chapter|grade|unit|lesson|part) \d+\b/gi, '$1');
    if (/[\p{N}=<>.!?%]/u.test(heading) || /\b(is|are|was|must|if|not|never|unless|except|without)\b/i.test(title)) return '';
    if (/\b(class|chapter|grade|unit|lesson|study notes)\b|[|·]/i.test(title) || /^[A-Z][A-Z &:-]+$/.test(title)) return title;
    return '';
}

// A scan can have a selectable publisher stamp and *nothing else*. Treat
// this narrow two-line notice like a page label, not a lesson or a negative
// instruction. The caller only trims edges: a notice inside the text and
// the complete original page (including all offsets) are still available.
function* readingLines(text) {
    let credit;
    for (const line of text.matchAll(/[^\r\n]+/g)) {
        const value = line[0].trim();
        if (!value) continue;
        if (credit) {
            const prior = credit;
            credit = null;
            if (/^(?:not to be republished|all rights reserved)\.?$/i.test(value)) continue;
            yield prior;
        }
        if (/^©[ \t]*[\p{L}][\p{L} .&-]{0,60}$/u.test(value)) credit = line;
        else if (!pageLabel.test(value)) yield line;
    }
    if (credit) yield credit;
}

// Only remove whole edge lines, within a single file. Record slices against
// original offsets so even a long, split page keeps all its existing addresses.
export function marginReadings(source) {
    const counts = new Map();
    const pages = [];
    for (const page of source.pages.values()) {
        if (!page.ids.length) continue;
        // Keep just the two outer lines on each side, even for a long
        // single-page export. Page labels inside the body are left alone.
        let first, second, penultimate, last;
        for (const line of readingLines(page.text)) {
            if (!first) first = line;
            else second ??= line;
            penultimate = last;
            last = line;
        }
        if (!first) {
            pages.push({ page, start: 0, end: 0 });
            continue;
        }
        const endOf = line => line.index + line[0].length;
        const start = page.text.slice(0, first.index).trim() ? first.index : 0;
        const end = page.text.slice(endOf(last)).trim() ? endOf(last) : page.text.length;
        const range = { page, start, end };
        for (const edge of ['start', 'end']) {
            const top = edge === 'start';
            const title = marginKey((top ? first : last)[0], page.page, (top ? second : penultimate)?.[0]);
            if (!title) continue;
            const key = `${page.file}:${edge}:${title}`;
            // A page with only a title cannot, on its own, establish a
            // recurring margin. It can still match one seen elsewhere.
            if (second) counts.set(key, (counts.get(key) || 0) + 1);
            const offset = top ? second?.index ?? end : penultimate ? endOf(penultimate) : start;
            range[edge + 'Cut'] = { key, offset };
        }
        pages.push(range);
    }
    const readings = new Map();
    for (const { page, start, end, startCut, endCut } of pages) {
        const left = startCut && counts.get(startCut.key) >= 3 ? startCut.offset : start;
        const right = endCut && counts.get(endCut.key) >= 3 ? endCut.offset : end;
        if (left === 0 && right === page.text.length) continue;
        for (const id of page.ids) {
            const { text, offset } = source.blocks.get(id);
            const slice = text.slice(Math.max(0, left - offset), Math.max(0, right - offset));
            if (slice !== text) readings.set(id, slice);
        }
    }
    return readings;
}

// Both errata and quoted evidence need an exact span, not a substring of a
// word, a signed value or a decimal (e.g. "2 hours" inside "12 hours").
export function* literalOffsets(text, phrase) {
    if (!phrase) return;
    const word = /[\p{L}\p{N}]/u;
    for (let i = text.indexOf(phrase); i !== -1; i = text.indexOf(phrase, i + 1)) {
        const end = i + phrase.length;
        if (word.test(phrase[0]) && word.test(text[i - 1] || '')) continue;
        if (word.test(phrase.at(-1)) && word.test(text[end] || '')) continue;
        if (/^\d/.test(phrase) && /(?:[.,+−±\p{Sc}-]|\d[:/–])$/u.test(text.slice(Math.max(0, i - 2), i))) continue;
        const tail = text.slice(end, end + 24);
        if (/\d$/.test(phrase) && /^(?:[.,:/–]\d|[%‰°]|\s*[×·x*]\s*10(?:\^|[⁻⁺⁰¹²³⁴⁵⁶⁷⁸⁹]))/.test(tail)) continue;
        if (/\d\s*[\p{L}µ]+$/u.test(phrase) && /^(?:\s*[/·⋅*]\s*[\p{L}\d]|\^[−+\d-]|[⁻⁺]|[ \t]+\p{L}{1,3}(?:\^|[⁻⁺⁰¹²³⁴⁵⁶⁷⁸⁹]))/u.test(tail)) continue;
        yield i;
    }
}

// Function words, classroom boilerplate and units alone don't establish a
// topic. Quantities and units are checked separately, with their original text.
const common = new Set(('a about above after all also an and another are as at be been before below between by can chapter class could did do does each example for from had has have he her here his how if in into is it its may more must not of on only or page passage question should so some such than that the their them then there these they this those through to use using was we were what when where which will with would you your ' +
    'answer card figure key lesson note notes remember section student study text topic unit kg mg km cm mm ml').split(' '));

export function words(text, minimum = 2, limit = Infinity) {
    const found = new Set();
    for (const [word] of text.toLowerCase().matchAll(/\p{L}[\p{L}\p{M}\p{N}]*/gu)) {
        if (word.length < minimum || common.has(word)) continue;
        // Allow simple singular/plural matches without a dictionary or model.
        found.add(word.length > 4 ? word.replace(/ies$/, 'y').replace(/(?<![siu])s$/, '') : word);
        if (found.size === limit) break;
    }
    return found;
}

// A column of short readings is not one paragraph. Inspect only the two
// edges of a possible wrap, leaving "a car travels\n120 km" intact.
function adjacentReadings(text, end, next) {
    const value = /\d[ \t]*[\p{L}°/%·⁻⁰¹²³⁴⁵⁶⁷⁸⁹]{1,12}$/u;
    const row = /^[ \t]*(?:[\p{L}][\w-]*[ \t:]+)?[+−-]?(?:\d|\.\d)/u;
    return value.test(text.slice(Math.max(0, end - 32), end)) && row.test(text.slice(next, next + 64));
}

// Keep source offsets intact: a wrapped clause still needs to be an exact
// quote. Do not join independent rows, headings, list items or equations.
export function* statementSpans(text) {
    let start = 0, tail = 0, lineEnd = -1, table = false;
    for (const boundary of text.matchAll(/(?<=[.!?;])\s+|\r?\n/g)) {
        const end = boundary.index;
        const next = end + boundary[0].length;
        if (!boundary[0].includes('\n')) {
            // A semicolon or abbreviated heading inside a printed row is
            // not the end of a statement. Scan each physical line once.
            if (end >= lineEnd) {
                lineEnd = text.indexOf('\n', end);
                if (lineEnd < 0) lineEnd = text.length;
                table = columnLine(text.slice(tail, lineEnd));
            }
            if (table || /(?:^\s*\d+|\b(?:p|pg|e\.g|i\.e))\.$/i.test(text.slice(start, end))) continue;
        }
        // Only inspect the new part for table delimiters, not every earlier
        // line of a paragraph that's wrapped hundreds of times in a PDF.
        if (/^[a-z ,]$/.test(text[end - 1]) && !text.slice(tail, end).includes('=') &&
            !columnLine(text.slice(tail, end)) && !adjacentReadings(text, end, next) &&
            /^[ \t]*(?:[a-z]{2,}\b|\d+(?:\.\d+)?\s+[a-z])/u.test(text.slice(next))) {
            tail = next;
            continue;
        }
        if (text.slice(start, end).trim()) yield { start, end };
        start = tail = next;
    }
    if (start < text.length && text.slice(start).trim()) yield { start, end: text.length };
}

export function sentences(text) {
    return Array.from(statementSpans(text), ({ start, end }) => text.slice(start, end));
}

// Only a deliberately quoted task can act like the exact-topic field. Do not
// guess which details to drop for free-form tasks like “explain simply”.
export function requestedTopic(task = '') {
    const match = /^\s*(?:please\s+)?(?:focus (?:only )?on|only (?:on|about)|(?:explain|cover|describe) only)\s+["“]([^"”\n]+)["”](?=\s*(?:[.!?]|$))/im.exec(task);
    return match?.[1].trim() || '';
}

// Match across a PDF line wrap, but not across a sentence boundary. Return
// the original spans (including internal whitespace), not normalized text.
export function topicReading(passage, topic) {
    if (!topic) return passage;
    const key = text => text.toLowerCase().replace(/\s+/g, ' ');
    const phrase = key(topic);
    return sentences(passage).filter(line => !literalOffsets(key(line), phrase).next().done)
        .map(line => line.trim()).join('\n');
}
