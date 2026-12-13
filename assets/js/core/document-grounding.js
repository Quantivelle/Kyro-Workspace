import { codedRow, literalOffsets, sentences, words } from './document-passages.js';

// A real citation is not permission to introduce vocabulary from a prompt,
// critique or unrelated page. Allow only small, source-licensed variations.
// Deliberately prefer a false alarm to guessing at an unfamiliar paraphrase.
const variants = [
    'appears looks', 'centre center', 'vapour vapor', 'test testing',
    'change changes changed vary varied', 'affect affected affects',
    'except unless', 'weigh weighs weighed weight mass', 'require requires required',
    'move moves moved moving', 'record recorded', 'measure measured measurement',
    'enter enters entering', 'name named called'
];
const forms = new Map();
for (const set of variants) {
    const family = words(set);
    for (const name of family) forms.set(name, family);
}

// A qualification can follow a reading on the same line. Keep it with
// that reading instead of a different row that uses similar language.
export const attachConditions = text => text.replace(/\.[ \t]+(?=(?:this|that|these|it)\b[^.?!;\n]{0,80}\b(?:unless|except)\b)/gi, ' ');

function vocabulary(text) {
    const allowed = words(text);
    for (const term of allowed) {
        for (const form of forms.get(term) || []) allowed.add(form);
    }
    return allowed;
}

// words() intentionally ignores many of these for retrieval. They can
// reverse or change a claim even when every topical word is identical.
const operator = /\b(?:not|no|never|none|cannot|\w+n['’]t|without|only|except|excluding|unless|if|when|while|until|before|after|since|always|sometimes|often|rarely|usually|every|each|all|some|any|must|can|could|may|might|would|should|will|possibly|perhaps|more|less|most|least|above|below|about|approximately|exactly|because|therefore|instead|either|neither|or|at most|at least)\b|[<>≤≥≠±]/gi;
const operators = text => (text.replace(/\bexcept(?: when)?\b/gi, 'unless').match(operator) || []).join(' ').toLowerCase();

// Single-letter identifiers are otherwise invisible to the topic index.
// Ignore an opening article, but not a letter used as a label (A: or A |).
const identifiers = text => text.replace(/^\s*A\s+(?=[a-zA-Z])/, '').match(/\b[A-Z]\b/g) || [];

// "from X to Y" and "to X from Y" even have the same content-word order.
function endpoints(text) {
    return [...text.toLowerCase().matchAll(/\b(from|into|towards?|than)\s+(?:(?:a|an|the)\s+)?([\p{L}\p{N}-]+)/gu)]
        .map(([, direction, object]) => direction + ' ' + object).join('|');
}

// A new presupposition in the question is just as important as a false answer.
const questionForms = [
    'rainfall rain rained', 'snowfall snow snowed', 'length long', 'depth deep',
    'height high tall', 'annual annually year yearly', 'distance far'
];
const questionWords = new Set('much many where when who whose whom amount'.split(' '));
const label = /\b(?:[A-Z][a-z]+ ){1,3}[A-Z][a-z]+\b/g;

export function questionVocabulary(text) {
    const allowed = vocabulary(text);
    for (const group of questionForms) {
        const family = [...words(group)];
        if (family.some(form => allowed.has(form))) for (const form of family) allowed.add(form);
    }
    if (allowed.has('rain') || allowed.has('snow')) {
        for (const term of ['fell', 'fall', 'receive', 'received']) allowed.add(term);
    }
    if (/\d\s*(?:km|m|cm|mm|(?:kilo)?met(?:er|re)s?)\b(?!\s*[/·])/i.test(text)) {
        allowed.add('distance').add('far');
        if (allowed.has('cover') || allowed.has('travel')) allowed.add('cover').add('travel');
    }
    if (/\d\s*(?:°[CF]|K)\b/.test(text)) allowed.add('temperature');
    if (/\bfrom\b.+\bto\b/i.test(text)) allowed.add('direction');
    if (/\b(?:green|red|blue|white|black|brown|yellow|grey|orange|purple|violet)\b/i.test(text)) {
        allowed.add('colour').add('color');
    }
    return allowed;
}

// For comparison only: "What did Ravi collect?" uses the root of the
// source verb "collected". Preserve its position when checking the roles;
// don't add every possible tense to the set of permitted answer words.
export function questionReading(source, question) {
    return question.replace(/^(.*\bdid\s+.+\s+)([a-z]{3,})\?$/i, (all, prefix, verb) => {
        for (const past of [verb + 'ed', verb + 'd', verb.replace(/y$/, 'ied')]) {
            if (past !== verb && !literalOffsets(source, past).next().done) return prefix + past + '?';
        }
        return all;
    });
}

export function questionProblem(source, question, answer, measured) {
    const names = source.replace(/^(?:The|In|At|From|On|During) /, '').match(label) || [];
    const body = question + '\n' + answer;
    if (/^(?:what|which|who|how|why)\b/i.test(answer.trim())) return 'Write an answer, not another question.';
    if (sentences(question).length !== 1 || sentences(answer).length !== 1) {
        return 'Use one question and one short answer, without extra statements.';
    }
    const allowed = questionVocabulary(source);
    for (const term of words(question.replace(/^what happens (?:if|when) /i, ''))) {
        if (!allowed.has(term) && !questionWords.has(term)) return 'Check a new term or assumption in the question.';
    }
    for (const term of words(answer)) {
        if (!allowed.has(term)) return 'Check a new term or assumption in the answer.';
    }
    const covered = questionVocabulary(body);
    const dated = /\b(?:1[5-9]|20)\d\d\b/.test(source);
    for (const word of words(source)) {
        if (dated && ['annual', 'calendar', 'year'].includes(word)) continue;
        if (measured && ['recorded', 'measured'].includes(word)) continue;
        if (!covered.has(word)) return 'A detail from the statement is missing from this self-check.';
    }
    for (const [id] of source.matchAll(/\b(?:Sample|Trial|Group|Point|Plot|Site|Case|Batch|Object|Specimen) [A-Z0-9]\b/g)) names.push(id);
    const expected = new Set(identifiers(source));
    const mentioned = new Set([...identifiers(question), ...identifiers(answer)]);
    if (expected.size !== mentioned.size || [...expected].some(id => !mentioned.has(id))) return 'Check the labels and symbols in this self-check.';
    if (operators(source) !== operators(body.replace(/^when\b/i, ''))) return 'Keep the restrictions and uncertainty of the original statement.';
    for (const name of names) {
        // A measured answer should still be identifiable when revised alone.
        const fields = measured ? [question, answer] : [body];
        if (fields.some(field => literalOffsets(field, name).next().done)) return 'Keep each name with its original reading.';
    }
    if (measured) {
        for (const [year] of source.matchAll(/\b(?:1[5-9]|20)\d\d\b/g)) {
            if (literalOffsets(question, year).next().done) return 'Retain the date of the observation in the question.';
        }
    }
    return '';
}

// Measurements may be shortened to a label and its reading. Check number,
// unit, multiplicity and row association separately in document-checks.
const caption = new Set(['result', 'apply', 'enough']);
const measurement = new Set(['trial', 'sample', 'group', 'weigh', 'weighed', 'mass', 'measured', 'measurement']);

export function groundingProblem(source, notes, speed) {
    if (source.trim() === notes.trim()) return '';
    const allowed = vocabulary(source);
    if (speed) for (const term of ['speed', 'average', 'distance', 'time']) allowed.add(term);
    for (const term of words(notes)) {
        if (!allowed.has(term) && !caption.has(term)) return 'A new word or explanation is not supported by this passage.';
    }
    return '';
}

// When only function words differ, a bag of terms loses the difference
// between "increased by 10 W" and "increased to 10 W", or the scope of
// "only". Compare these links in place for otherwise identical claims.
const joins = text => text.match(/\b(?:and|but|whereas)\b/gi)?.length || 0;
const link = /^(?:with|in|at|by|to|for|on|between|through|over|under|as|and|but|whereas|his|her|their|its|our|he|she|they|them|we|you)$/;
function relation(text) {
    const parts = [];
    let position = 0;
    for (const [word] of text.toLowerCase().matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
        if (link.test(word) || operators(word)) parts.push(`${word}:${position}`);
        else if (words(word).size) position++;
    }
    return parts.join(' ') + ':' + position;
}

// The topic index folds case. For identifiers and abbreviations it can
// mask a substitution (CO vs Co, pH vs PH or C01 vs c01).
function changedCase(left, right) {
    if (!/[\p{L}\p{N}][\p{Lu}\p{N}]/u.test(left + ' ' + right)) return false;
    const labels = value => value.match(/\p{L}[\p{L}\p{M}\p{N}]*/gu) || [];
    const original = new Set(labels(left));
    const draft = new Set(labels(right));
    const different = (from, to) => [...from].some(word => /.[\p{Lu}\p{N}]/u.test(word) && !to.has(word) &&
        [...to].some(other => other.toLowerCase() === word.toLowerCase()));
    return different(original, draft) || different(draft, original);
}

// Even if the same set of words appears in both, check their roles in each
// individual statement. An exchange either side of a common predicate is
// especially risky ("the sun warms the soil" vs "soil warms the sun").
export function changedRelation(source, note, question) {
    if (changedCase(source.wording, note.wording)) return true;
    if (!question && (operators(source.text) !== operators(note.text) || endpoints(source.text) !== endpoints(note.text) ||
        identifiers(source.text).join('') !== identifiers(note.text).join(''))) return true;
    const common = [...source.terms].filter(term => note.terms.has(term));
    const identical = common.length === source.terms.size && common.length === note.terms.size;
    if (!question && identical) {
        if (relation(source.wording) !== relation(note.wording)) return true;
        const tense = text => text.match(/\b(?:is|are|was|were|has|have|had)\b/i)?.[0].toLowerCase();
        if (tense(source.text) && tense(note.text) && tense(source.text) !== tense(note.text)) return true;
    }
    if (common.length < 2) return false;
    const rank = new Map(common.map((term, index) => [term, index]));
    const order = [...note.terms].filter(term => rank.has(term)).map(term => rank.get(term));
    // A question can legitimately put the requested property first. Still
    // reject a completely reversed subject–predicate–object subsequence.
    if (question) {
        // "What warms the Sun?" cannot be supported by "The Sun warms
        // Earth", even if the answer repeats the source verbatim.
        const direct = /^(?:who|what|which|is|are|was|were)\b/i.test(note.text);
        if ((direct || !note.text.endsWith('?') && identical) && order[0] > order[1]) return true;
        let high = -1;
        let middle = -1;
        for (const position of order) {
            if (position < middle) return true;
            if (position < high) middle = position;
            else high = position;
        }
        return false;
    }
    // Keep harmless noun phrases such as "plant roots" / "roots of plants".
    if (identical && order.some((position, i) => position !== i)) {
        const nounPhrase = common.length >= 3 && order[0] === 1 && order[1] === 0 &&
            order.slice(2).every((position, i) => position === i + 2) && /\bof\b/i.test(source.text + ' ' + note.text);
        if (!nounPhrase) return true;
    }
    return order.some((position, i) => Math.abs(i - position) >= 2);
}

// Reverse the usual check: each distinct in-scope statement needs support in
// the output, not just the other way around. This is a backstop for omissions,
// not semantic entailment. Use the primary after validating any definitions.
export function coverageProblem(source, notes, speed) {
    if (source.trim() === notes.trim()) return '';
    const lines = sentences(attachConditions(source));
    const rows = sentences(attachConditions(notes)).map(line => ({ line, tokens: vocabulary(line), scope: operators(line) }));
    for (const line of lines) {
        if (codedRow(line) || !literalOffsets(notes, line.trim()).next().done) continue;
        const terms = words(line);
        const numeric = /\d/.test(line);
        const essential = [...terms].filter(word => !numeric || !measurement.has(word));
        // Checking the whole block as one bag of words lets the writer
        // transfer a property (or a restriction) to a different subject.
        const scope = operators(line);
        if (!rows.some(row => row.scope === scope && essential.every(term => row.tokens.has(term)))) {
            return 'A detail or condition from the passage is missing. Cover every statement.';
        }
    }
    // The inverse matters too: both original statements can survive but
    // a third one can combine a subject from one with an unrelated object.
    const sources = lines.map(line => ({ line, tokens: vocabulary(line) }));
    let claims = 0;
    for (const { line } of rows) {
        const terms = [...words(line)].filter(term => !caption.has(term));
        if (speed && terms.length && terms.every(term => ['speed', 'average', 'distance', 'time'].includes(term))) continue;
        // Even when a second statement uses nothing but source terms it
        // can assert a new relation: "Birds eat seeds. Birds ARE seeds."
        if (++claims > lines.length) return 'Check an additional statement not found in the passage.';
        if (!sources.some(({ line: original, tokens }) => {
            if (line === original) return true;
            if (terms.some(term => !tokens.has(term))) return false;
            if (line.endsWith('?') !== original.endsWith('?')) return false;
            // Extra coordinated predicates are not separate sentences. If
            // all terms survive, also preserve the position of their join.
            const joined = joins(line);
            if (!joined) return true;
            const originalTerms = words(original);
            return joined <= joins(original) && (!terms.every(term => originalTerms.has(term)) ||
                relation(line) === relation(original));
        })) return 'A statement combines details that do not appear together in the passage.';
    }
    return '';
}
