// A navigational view of the immutable inventory. Chapter labels are not
// evidence, prompt context or a reason to skip any part of the PDF.
const clean = line => line.replace(/[\s\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim();
const heading = /^(chapter|unit|appendix)\s*[-–—]?\s*([1-9]\d{0,2})(?:[.:\s–—-]+(.+))?$/i;
const contents = /^(?:table of )?contents\b[ :]*$/i;
const back = /^(glossary|answers(?:\s*\/\s*hints)?|bibliography|index)$/i;
const capital = word => word[0].toUpperCase() + word.slice(1).toLowerCase();

function label(text) {
    const match = heading.exec(text);
    if (match) return { label: `${capital(match[1])} ${match[2]}`, title: match[3] || '' };
    if (back.test(text)) return { label: capital(text.split('/')[0].trim()), title: '' };
}

function topLines(page) {
    return page.text.slice(0, 1400).split(/\r?\n/, 12).map(clean).filter(Boolean).slice(0, 6);
}

// A contents row is not a chapter start. Only consult printed page numbers
// inside a named contents list. Support wrapped rows and dot leaders, not
// subheadings like 2.1, exercise numbers or a lone list of page references.
function contentsRows(page) {
    const rows = [];
    const lines = page.text.slice(0, 16000).split(/\r?\n/).map(clean).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
        let line = lines[i];
        if (line.length > 160) continue;
        if (/^(?:chapter|unit) \d+$/i.test(line) && lines[i + 1]?.length <= 140) line += ' ' + lines[++i];
        const entry = /^(.+?)(?:\s*\.{2,}\s*|\s+)([1-9]\d{0,4})(?:(?:\s*[-–—]\s*| \S )\d+)?$/.exec(line);
        if (!entry) continue;
        const name = entry[1].replace(/^(\d+)[.)] +/, 'Chapter $1 ');
        const row = label(name);
        if (row) rows.push({ ...row, printed: Number(entry[2]) });
        // The first chapter label can be missing or damaged. A lone title
        // on printed page 1 is only usable if followed by Chapter 2 below.
        else if ((!rows.length || rows.at(-1).implicit) && entry[2] === '1' && /^\p{Lu}[^\d.]{2,90}$/u.test(name)) {
            if (rows.length) rows.pop();
            rows.push({ label: 'Chapter 1', title: name, printed: 1, implicit: true });
        }
    }
    return rows;
}

function table(pages) {
    const first = pages.slice(0, 32).findIndex(page => topLines(page).some(line => contents.test(line)));
    if (first < 0) return { rows: [], end: -1 };
    const rows = [];
    let end = first;
    for (let i = first; i < Math.min(first + 8, pages.length); i++) {
        const part = contentsRows(pages[i]);
        if (!part.length) break;
        rows.push(...part);
        end = i;
    }
    if (rows[0]?.implicit && rows[1]?.label !== 'Chapter 2') rows.shift();
    const labels = new Set(rows.map(row => row.label));
    if (labels.size !== rows.length || rows.filter(row => /^(Chapter|Unit) /.test(row.label)).length < 2 ||
        rows.some((row, i) => i && row.printed <= rows[i - 1].printed)) return { rows: [], end };
    return { rows, end };
}

// Running titles and folios in the body supply independent observations of
// the difference between printed and physical numbering. A single numeral,
// table cell or chapter number cannot establish a page offset.
function folio(line) {
    if (/^(?:chapter|unit|appendix)\b/i.test(line)) return;
    const match = /^(?:page\s*)?([1-9]\d{0,4})(?:\s+\p{Lu}[\p{L} &’'–—-]{2,80})?$/iu.exec(line) ||
        /^\p{Lu}[\p{L} &’'–—/-]{2,80} ([1-9]\d{0,4})$/u.exec(line) ||
        /^[A-Z]{4,}([1-9]\d{0,4})$/.exec(line);
    if (match) return Number(match[1]);
}

function explicit(lines) {
    let found;
    for (const [i, line] of lines.entries()) {
        if (line.length > 120) continue;
        const item = label(line);
        if (!item || /[.!;]$/.test(line) || (item.title && !/^\p{Lu}/u.test(item.title))) continue;
        if (!item.title && heading.test(line)) {
            const next = lines[i + 1] || '';
            if (/^\p{Lu}.{0,89}$/u.test(next) && !/[.!;:]$/.test(next) && !heading.test(next)) item.title = next;
        }
        if (found && found.label !== item.label) return; // a list, not a title page
        found = item;
    }
    return found;
}

function starts(pages) {
    const { rows, end } = table(pages);
    const direct = new Map();
    const index = new Map(rows.map(row => [row.label, row.printed]));
    const locations = new Map();
    const votes = new Map();
    for (let i = end + 1; i < pages.length; i++) {
        const page = pages[i];
        const lines = topLines(page);
        const item = explicit(lines);
        if (item && !direct.has(item.label)) direct.set(item.label, { ...item, page: page.page });
        if (!rows.length) continue;
        const footer = clean(page.text.slice(-160).trim().split(/\r?\n/).at(-1));
        const numbers = new Set([folio(lines[0] || ''), folio(footer)]);
        for (const n of numbers) {
            if (n) locations.set(n, locations.has(n) ? null : page.page);
        }
        const printed = index.get(item?.label);
        if (printed) numbers.add(printed);
        for (const n of numbers) {
            if (!n || n > page.page) continue;
            const delta = page.page - n;
            votes.set(delta, (votes.get(delta) || 0) + 1);
        }
    }
    const [[offset, hits] = [], [, runnerUp = 0] = []] = [...votes].sort((a, b) => b[1] - a[1]);
    if (hits >= 2 && hits > runnerUp) {
        const mapped = rows.map(row => {
            const page = row.printed + offset;
            // A printed list can be off by a page. Prefer a nearby actual
            // heading, never a distant reference in a set of answers.
            const actual = direct.get(row.label);
            if (actual && Math.abs(actual.page - page) <= 1) return actual;
            const physical = locations.get(row.printed);
            return { label: row.label, title: row.title, estimated: true,
                page: physical && Math.abs(physical - page) <= 1 ? physical : page };
        });
        if (mapped[0].page > pages[end].page && mapped.at(-1).page <= pages.at(-1).page &&
            mapped.every((item, i) => !i || item.page > mapped[i - 1].page)) return mapped;
    }
    return [...direct.values()];
}

// SourceMemory is populated sequentially. Section intervals partition pages
// (including empty ones) and the corresponding contiguous block positions.
export function chapters(source) {
    const files = new Map();
    for (const page of source.pages.values()) {
        if (!files.has(page.file)) files.set(page.file, []);
        files.get(page.file).push(page);
    }
    const result = [];
    let position = 0;
    for (const pages of files.values()) {
        const markers = new Map(starts(pages).map(marker => [marker.page, marker]));
        let section;
        for (const { file, name, page, ids } of pages) {
            const marker = markers.get(page);
            if (!section || marker) {
                section = { file, name, label: markers.size ? 'Opening pages' : 'Whole PDF', title: '',
                    estimated: false, ...marker, page, lastPage: page, start: position, count: 0 };
                result.push(section);
            }
            position += ids.length;
            section.count += ids.length;
            section.lastPage = page;
        }
    }
    return result;
}
