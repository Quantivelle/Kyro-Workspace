/* ============================================================
   Kyro saved-note title generator

   Pure, framework-free helpers used by the legacy app through
   assets/js/legacy-title-bridge.js. No DOM, network, storage, or
   application globals are read here; the AI transport is injected.
   ============================================================ */

export const TITLE_WORD_MIN = 4;
export const TITLE_WORD_MAX = 6;
export const TITLE_LENGTH_MAX = 80;
const TITLE_CONTENT_SCAN_LIMIT = 20000;

const CONNECTORS = new Set([
    'a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'from', 'in',
    'into', 'nor', 'of', 'on', 'onto', 'or', 'over', 'per', 'the',
    'to', 'up', 'via', 'with', 'within', 'without'
]);

const STOP_WORDS = new Set([
    'a', 'about', 'above', 'after', 'again', 'against', 'all', 'am',
    'an', 'and', 'any', 'are', 'as', 'at', 'be', 'because', 'been',
    'before', 'being', 'below', 'between', 'both', 'but', 'by', 'can',
    'could', 'did', 'do', 'does', 'doing', 'down', 'during', 'each',
    'few', 'for', 'from', 'further', 'had', 'has', 'have', 'having',
    'he', 'her', 'here', 'hers', 'herself', 'him', 'himself', 'his',
    'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its', 'itself',
    'just', 'me', 'more', 'most', 'my', 'myself', 'no', 'nor', 'not',
    'now', 'of', 'off', 'on', 'once', 'only', 'or', 'other', 'our',
    'ours', 'ourselves', 'out', 'over', 'own', 'same', 'she', 'should',
    'so', 'some', 'such', 'than', 'that', 'the', 'their', 'theirs',
    'them', 'themselves', 'then', 'there', 'these', 'they', 'this',
    'those', 'through', 'to', 'too', 'under', 'until', 'up', 'very',
    'was', 'we', 'were', 'what', 'when', 'where', 'which', 'while',
    'who', 'whom', 'why', 'will', 'with', 'would', 'you', 'your',
    'yours', 'yourself', 'yourselves'
]);

// Document-type, branding, workflow, and instruction language. These are
// rejected as whole words so legitimate topic words are not damaged by
// substring matching (for example, "notes" inside "denotes").
const GENERIC_TITLE_WORDS = new Set([
    'ai', 'aiflashcards', 'aiultra', 'answer', 'answers', 'assertion',
    'auto', 'balanced', 'blank', 'blanks', 'brand', 'bullet', 'bullets',
    'case', 'chapter', 'chapters', 'concise', 'concept', 'conceptual',
    'content', 'contents', 'cornell', 'cover', 'covers', 'create',
    'detailed', 'describe', 'discuss', 'document', 'documind', 'eli5',
    'explain', 'explanation', 'flashcard', 'flashcards', 'flow', 'footer',
    'generate', 'generated', 'general', 'header', 'heading', 'here',
    'hots', 'index', 'infinity', 'infinite', 'introduction', 'keyword',
    'keywords', 'kyro', 'list', 'map', 'master', 'material', 'mcq',
    'memory', 'mind', 'mindmap', 'mode', 'module', 'modules', 'note',
    'notes', 'openrouter', 'output', 'overview', 'page', 'pages',
    'pagination', 'paragraph', 'paragraphs', 'part', 'parts', 'plain',
    'please', 'prompt', 'question', 'questions', 'quiz', 'reason',
    'revision', 'revisionultra', 'section', 'sections', 'sheet', 'sheets',
    'short', 'simple', 'simplify', 'slide', 'slides', 'smart', 'study',
    'studymind', 'summarize', 'summary', 'task', 'teacher', 'these',
    'this', 'those', 'title', 'topic', 'true', 'false', 'ultra', 'unit',
    'units', 'untitled', 'using', 'workspace', 'write', 'you', 'your'
]);

function decodeEntities(value) {
    return String(value || '')
        .replace(/&#(\d+);/g, (_, code) => {
            const n = Number(code);
            return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
        })
        .replace(/&#x([\da-f]+);/gi, (_, code) => {
            const n = parseInt(code, 16);
            return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
        })
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&apos;|&#39;/gi, "'")
        .replace(/&lsquo;|&rsquo;/gi, "'")
        .replace(/&ldquo;|&rdquo;/gi, '"')
        .replace(/&ndash;|&mdash;/gi, '-');
}

export function stripHtml(value) {
    return decodeEntities(String(value || '')
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/<\/?(?:h[1-6]|p|div|li|tr|td|th|section|article)\b[^>]*>/gi, ' ')
        .replace(/<[^>]+>/g, ' '));
}

export function normalizeText(value) {
    return decodeEntities(String(value || ''))
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, ' ')
        .replace(/[\u200b-\u200d\ufeff]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function rawWords(value) {
    return normalizeText(value)
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[^A-Za-z'\s]/g, ' ')
        .split(/\s+/)
        .filter(word => /^[A-Za-z]+(?:'[A-Za-z]+)?$/.test(word));
}

function normalizedWord(word) {
    return String(word || '').toLowerCase().replace(/'s$/, '');
}

function isGenericWord(word) {
    return GENERIC_TITLE_WORDS.has(normalizedWord(word));
}

function isConnector(word) {
    return CONNECTORS.has(normalizedWord(word));
}

export function cleanTitleWords(value) {
    return rawWords(value).filter(word => !isGenericWord(word));
}

export function formatTitle(words) {
    const list = Array.isArray(words) ? words : rawWords(words);
    return list.map((word, index) => {
        const lower = word.toLowerCase();
        if (isConnector(word) && index !== 0 && index !== list.length - 1) return lower;
        if (/^[A-Z]{2,5}$/.test(word)) return word;
        return lower.charAt(0).toUpperCase() + lower.slice(1);
    }).join(' ');
}

function tokenVariants(word) {
    const base = normalizedWord(word);
    const variants = new Set([base]);
    if (base.length > 4 && base.endsWith('ies')) variants.add(base.slice(0, -3) + 'y');
    if (base.length > 3 && base.endsWith('s') && !base.endsWith('ss')) variants.add(base.slice(0, -1));
    if (base.length > 5 && base.endsWith('ing')) {
        variants.add(base.slice(0, -3));
        variants.add(base.slice(0, -3) + 'e');
    }
    if (base.length > 4 && base.endsWith('ed')) {
        variants.add(base.slice(0, -2));
        variants.add(base.slice(0, -1));
    }
    return variants;
}

function contentTokenSet(value) {
    const set = new Set();
    for (const word of rawWords(value)) {
        for (const variant of tokenVariants(word)) set.add(variant);
    }
    return set;
}

function titleContentWords(title) {
    return rawWords(title).filter(word => !isConnector(word) && !STOP_WORDS.has(normalizedWord(word)));
}

export function titleRelevance(title, content) {
    const words = titleContentWords(title);
    if (!words.length) return { matched: 0, total: 0, ratio: 0 };
    const pool = contentTokenSet(String(content || '').slice(0, TITLE_CONTENT_SCAN_LIMIT));
    let matched = 0;
    for (const word of words) {
        for (const variant of tokenVariants(word)) {
            if (pool.has(variant)) { matched++; break; }
        }
    }
    return { matched, total: words.length, ratio: matched / words.length };
}

export function isRelevantTitle(title, content) {
    const relevance = titleRelevance(title, content);
    return relevance.total > 0 &&
        relevance.matched >= Math.min(2, relevance.total) &&
        relevance.ratio >= 0.5;
}

export function isCleanTitle(title) {
    const value = normalizeText(title);
    const words = rawWords(value);
    if (words.length < TITLE_WORD_MIN || words.length > TITLE_WORD_MAX) return false;
    if (value.length < 5 || value.length > TITLE_LENGTH_MAX) return false;
    if (!/^[A-Za-z]+(?:'[A-Za-z]+)?(?: [A-Za-z]+(?:'[A-Za-z]+)?)*$/.test(value)) return false;
    if (formatTitle(words) !== value) return false;
    if (words.some(isGenericWord)) return false;

    const seen = new Set();
    for (const word of words) {
        const key = normalizedWord(word);
        if (seen.has(key)) return false;
        seen.add(key);
    }

    const contentWords = titleContentWords(value);
    if (contentWords.length < 2) return false;
    if (words.filter(isConnector).length > 2) return false;
    return true;
}

export function isBadTitle(title, record) {
    if (!isCleanTitle(title)) return true;
    if (!record) return false;
    const content = normalizeText([
        record.markdown || '',
        stripHtml(record.html || ''),
        record.preview || ''
    ].join(' '));
    return !!content && !isRelevantTitle(title, content);
}

function cleanHeading(value) {
    return normalizeText(stripHtml(value))
        .replace(/^\s*(?:master\s+study\s+notes|title|topic|subject|heading)\s*[:\-–—]\s*/i, '')
        .replace(/^\s*(?:chapter|section|unit|lesson|module|part)\s+\d+\s*[:\-–—]?\s*/i, '')
        .replace(/^\s*\d+(?:\.\d+)*[.)]?\s+/, '')
        .trim();
}

export function extractHeadings(value) {
    const input = String(value || '');
    const headings = [];

    for (const match of input.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi)) {
        const heading = cleanHeading(match[1]);
        if (heading) headings.push(heading);
    }

    const lines = input.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const atx = lines[i].match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
        if (atx) {
            const heading = cleanHeading(atx[1]);
            if (heading) headings.push(heading);
            continue;
        }
        if (i + 1 < lines.length && /^\s*(?:=+|-+)\s*$/.test(lines[i + 1])) {
            const heading = cleanHeading(lines[i]);
            if (heading) headings.push(heading);
        }
    }

    return headings;
}

function trimLeadingConnectors(words) {
    const list = words.slice();
    while (list.length && isConnector(list[0])) list.shift();
    return list;
}

export function extractPhraseCandidates(value) {
    const text = normalizeText(stripHtml(value));
    if (!text) return [];
    const candidates = [];
    const chunks = text.split(/[.!?]+|\r?\n+/);

    for (const chunk of chunks) {
        let phrase = chunk.trim();
        phrase = phrase
            .replace(/^(?:this\s+)?(?:document|section|chapter|material|content)\s+(?:explains|discusses|covers|provides|contains|focuses\s+on)\s+/i, '')
            .replace(/^(?:here\s+is|here\s+are|the\s+following|in\s+this\s+(?:section|chapter|document))\s+/i, '')
            .replace(/^(?:overview|introduction)\s+of\s+/i, '');
        const words = trimLeadingConnectors(rawWords(phrase).filter(word => !isGenericWord(word)));
        if (words.length >= 2) candidates.push(words.slice(0, TITLE_WORD_MAX));
    }

    return candidates;
}

function combinePhrases(first, second) {
    const left = cleanTitleWords(first);
    const right = cleanTitleWords(second);
    if (!left.length || !right.length) return null;
    const seen = new Set(left.map(normalizedWord));
    const uniqueRight = right.filter(word => {
        const key = normalizedWord(word);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
    if (!uniqueRight.length) return null;
    const joined = left.concat(['and'], uniqueRight);
    return joined.length >= TITLE_WORD_MIN && joined.length <= TITLE_WORD_MAX ? joined : null;
}

function firstRelevantTitle(candidates, content) {
    for (const candidate of candidates) {
        const words = cleanTitleWords(candidate);
        if (!words.length) continue;
        const title = formatTitle(words);
        if (isCleanTitle(title) && isRelevantTitle(title, content)) return title;
    }
    return null;
}

export function generateFallbackTitle({ generated = '', source = '', noteType = '' } = {}) {
    const generatedText = normalizeText(stripHtml(generated));
    const sourceText = normalizeText(stripHtml(source));
    const content = normalizeText(generatedText + ' ' + sourceText);
    if (!content) return null;

    const headings = extractHeadings(generated).concat(extractHeadings(source));
    const phrases = extractPhraseCandidates(generatedText).concat(extractPhraseCandidates(sourceText));

    // Prefer real headings over a sentence fragment. Short headings are then
    // expanded with a related heading before any phrase fallback is considered.
    const directHeading = firstRelevantTitle(headings, content);
    if (directHeading) return directHeading;

    const shortHeadings = headings
        .map(cleanTitleWords)
        .filter(words => words.length > 0 && words.length < TITLE_WORD_MIN);
    for (const base of shortHeadings) {
        for (const other of headings) {
            const combined = combinePhrases(base, other);
            if (!combined) continue;
            const title = formatTitle(combined);
            if (isCleanTitle(title) && isRelevantTitle(title, content)) return title;
        }
    }

    const directPhrase = firstRelevantTitle(phrases, content);
    if (directPhrase) return directPhrase;

    // Finally, expand a short heading with a phrase from the material.
    for (const base of shortHeadings) {
        for (const other of phrases) {
            const combined = combinePhrases(base, other);
            if (!combined) continue;
            const title = formatTitle(combined);
            if (isCleanTitle(title) && isRelevantTitle(title, content)) return title;
        }
    }

    return null;
}

export function prepareTitle({ title = '', generated = '', source = '', noteType = '' } = {}) {
    const content = normalizeText(stripHtml(generated) + ' ' + stripHtml(source));
    const supplied = cleanTitleWords(title);
    if (supplied.length) {
        const formatted = formatTitle(supplied);
        if (isCleanTitle(formatted) && (!content || isRelevantTitle(formatted, content))) return formatted;

        const headings = extractHeadings(generated).concat(extractHeadings(source));
        const phrases = extractPhraseCandidates(generated).concat(extractPhraseCandidates(source));
        for (const other of headings.concat(phrases)) {
            const combined = combinePhrases(supplied, other);
            if (!combined) continue;
            const expanded = formatTitle(combined);
            if (isCleanTitle(expanded) && (!content || isRelevantTitle(expanded, content))) return expanded;
        }
    }

    return generateFallbackTitle({ generated, source, noteType });
}

function withTimeout(promise, milliseconds) {
    return new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            reject(new Error('Title generation timed out'));
        }, milliseconds);
        Promise.resolve(promise).then(value => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(value);
        }, error => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(error);
        });
    });
}

function titleFromAiResponse(value) {
    const firstLine = String(value || '').split(/\r?\n/).map(line => line.trim()).find(Boolean) || '';
    const stripped = firstLine
        .replace(/^\s*(?:title|suggested\s+title)\s*[:\-–—]\s*/i, '')
        .replace(/^["'`]+|["'`]+$/g, '')
        .trim();
    if (!/^[A-Za-z]+(?:'[A-Za-z]+)?(?: [A-Za-z]+(?:'[A-Za-z]+)?)*$/.test(stripped)) return null;
    const words = rawWords(stripped);
    if (words.length < TITLE_WORD_MIN || words.length > TITLE_WORD_MAX) return null;
    return formatTitle(words);
}

export function buildTitlePrompt({ generated = '', source = '', noteType = '' } = {}) {
    const generatedText = normalizeText(stripHtml(generated)).slice(0, 700);
    const sourceText = normalizeText(stripHtml(source)).slice(0, 1600);
    const mode = normalizeText(noteType).split(',')[0].slice(0, 60);
    return [
        'Write one title for the study material below.',
        'Requirements:',
        '- Exactly 4 to 6 words.',
        '- Accurately name the main subject and its most important specific focus.',
        '- Use natural, professional Title Case that is clean and easy to understand.',
        '- Use specific wording supported by the source material; do not invent facts.',
        '- Do not name the document type, generation mode, workflow, or brand.',
        '- Do not start with Summary, Notes, Quiz, Study Pack, Overview, Introduction, or similar labels.',
        '- No instructions, metadata, numbers, punctuation, quotes, markdown, or emojis.',
        mode ? '- The material type is ' + mode + '; never include that type in the title.' : '',
        '',
        'SOURCE MATERIAL (authoritative):',
        sourceText || '(not available)',
        '',
        'GENERATED MATERIAL (context only):',
        generatedText || '(not available)',
        '',
        'Return only the title.'
    ].filter(Boolean).join('\n');
}

export async function generateAiTitle({ generated = '', source = '', noteType = '', callAPI, signal } = {}) {
    if (typeof callAPI !== 'function') return null;
    const content = normalizeText(stripHtml(generated) + ' ' + stripHtml(source));
    if (content.length < 10) return null;

    const system = [
        'You write accurate, professional titles for study material.',
        'Return only one plain-text Title Case title of exactly 4 to 6 words.',
        'Name the actual subject, not the document type or generation mode.',
        'Never include branding, instructions, metadata, numbers, punctuation, quotes, markdown, or emojis.'
    ].join(' ');

    let response;
    try {
        response = await withTimeout(callAPI(
            buildTitlePrompt({ generated, source, noteType }),
            system,
            null,
            { temperature: 0.1, skipVerify: true, signal }
        ), 3500);
    } catch (error) {
        if (signal && signal.aborted) throw error;
        if (/stopped|abort/i.test(String(error && error.message || ''))) throw error;
        return null;
    }

    const candidate = titleFromAiResponse(response);
    if (!candidate) return null;
    const prepared = prepareTitle({ title: candidate, generated, source, noteType });
    return prepared && isCleanTitle(prepared) && isRelevantTitle(prepared, content) ? prepared : null;
}

export function deriveTitle(record = {}) {
    const generated = record.markdown || stripHtml(record.html || '');
    return generateFallbackTitle({ generated, noteType: record.noteType || '' });
}
