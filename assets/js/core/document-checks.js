import { attachConditions, changedRelation, coverageProblem, groundingProblem, questionProblem, questionReading, questionVocabulary } from './document-grounding.js';
import { checkDefinitions } from './document-definitions.js';
import { codedRow, columnLine, literalOffsets, pageLabel, sentences, words } from './document-passages.js';

// Mechanical signals are not a score for factual correctness. Show the source
// alongside every flag: e.g. a correct unit conversion may still need review.
// Keep the original precision, prefix case (mW ≠ MW), exponent and
// denominator. Do not numerically round or evaluate expressions from a PDF.
const magnitude = /(?:[−+-][ \t]*)?(?:(?:\d+(?:[.,]\d+)*|\.\d+)[¼-¾⅐-⅞↉]?|[¼-¾⅐-⅞↉])(?:e[−+-]?\d+|\s*[×x·*]\s*10(?:\^[−+-]?\d+|[⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)|[⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)?/;
const unit = /(?:kilomet(?:er|re)s?|met(?:er|re)s?|milligrams?|grams?|kilograms?|lit(?:er|re)s?|hours?|minutes?|seconds?|years?|min|sec|mol|ppm|ppb|rpm|mcg|lbs?|oz|mm[ \t]?hg|°[cf]|[fpnumcdkgtµμ]?(?:hz|pa|ohm|cal|cd|ev|mol|wh|ah|[wajvngmls])|[hkΩ])(?:[⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+|\^[−+-]?\d+)?/;
// Keep spaced products distinct from prefixes (m s ≠ ms). Limit the
// number of factors and avoid swallowing a following English article.
const separator = /(?:[ \t]*[/·⋅*][ \t]*|[ \t]+(?!a\b))/;
const compound = `${unit.source}(?:${separator.source}${unit.source}){0,3}(?![\\p{L}\\p{N}])`;
const quantity = new RegExp(`(?<![\\w.])${magnitude.source}(?:[ \\t]*(?:${compound}|[%‰°]))?`, 'giu');
const normalize = value => value.replace(/mm[ \t]+Hg/g, 'mmHg').replace(/(\p{L})[ \t]+(?=\p{L})/gu, '$1·')
    .replace(/\s+/g, '').replace(/−/g, '-').replace(/μ/g, 'µ').replace(/[⋅*]/g, '·')
    .replace(/hours?$/i, 'h').replace(/seconds?$/i, 's').replace(/kilomet(?:er|re)s?$/i, 'km').replace(/met(?:er|re)s?$/i, 'm');
const measuredValue = value => /(?:[\p{L}%‰°](?:[⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+|\^[−+-]?\d+)?)$/u.test(value);
const exception = /\b(?:except|unless|excluding|only (?:if|when)|not|never|cannot|without)\b/i;
const negative = /\b(?:not|never|cannot|without|\w+n['’]t)\b/i;
const withoutLabels = text => text.replace(/^[ \t]*\d{1,3}[.)][ \t]+(?=[A-Za-z])/gm, '')
    .replace(/^[ \t]*(?:class|grade|unit|chapter|section|lesson)\s+\d+(?=[ \t]*(?:[|:–—-]|$))/gim, '');
const quantities = text => (withoutLabels(text).match(quantity) || []).map(normalize);

export function sourceFacts(text) {
    const facts = [];
    for (const line of sentences(text)) {
        const quote = line.trim();
        if (!quote || pageLabel.test(quote) || /^(?:©|copyright\b|https?:\/\/|www\.)|\.{3,}\s*\d+$/i.test(quote)) continue;
        let topic;
        if (exception.test(quote)) topic = 'Condition';
        else if (/\b(?:is defined as|means|refers to|is called)\b/i.test(quote)) topic = 'Definition';
        else if (quote.includes('=')) topic = 'Equation';
        else {
            // A chapter label, numbered list item or page reference is not a
            // measurement. Keep the unedited sentence for any actual evidence.
            const body = quote.replace(/\b(?:chapter|page|class|unit|grade|lesson|section)\s+\d+\b/gi, '')
                .replace(/^\d+[.)]\s+/, '');
            if (body.match(quantity)) topic = 'Figure';
        }
        if (topic) facts.push({ topic, quote, origin: 'source' });
    }
    return facts;
}

// A failed draft about a series of labelled measurements can use a typed
// retry. No list of answers goes to the model: it must find the observations
// in the primary. Keep the expected labels and quantities for verification.
export function observationSeries(text) {
    const facts = sourceFacts(text);
    const conditions = facts.filter(f => f.topic === 'Condition');
    const figures = facts.filter(f => f.topic === 'Figure');
    if (conditions.length !== 1 || conditions[0].quote.length > 400 || figures.length < 2 || figures.length > 8 ||
        facts.length !== figures.length + 1) return null;
    const rows = [];
    for (const { quote } of figures) {
        const match = /^(?:the\s+)?(?:sample|group|trial|case|batch|plot|specimen|plant|object|point)\s+([a-z0-9-]+)\b/i.exec(quote);
        const values = quantities(quote).filter(measuredValue);
        // Short IDs such as A or S can be articles, units or trace symbols.
        // A standalone observation needs a distinctive, unique name. Keep
        // the usual passage retry (including full labels) for other readings.
        const label = match?.[1];
        if (!label || !/^[A-Z]/.test(label) || !words(label).size || values.length !== 1 ||
            rows.some(row => row.label === label)) return null;
        rows.push({ label, value: values[0] });
    }
    return { condition: conditions[0].quote, rows };
}

// One unambiguous distance/time example, matching units and positive duration.
export function speedCheck(text) {
    const matches = [...text.matchAll(/(?<![\w.,+−-])(\d+(?:\.\d+)?)\s*(km|m)\s+in\s+(\d+(?:\.\d+)?)\s*(hours?|h|seconds?|s)\b/gi)];
    if (matches.length !== 1) return null;
    const sentence = sentences(text).find(line => line.includes(matches[0][0]));
    if (!sentence || negative.test(sentence) || !/\b(?:speed|travels?|travell?ed|covers?|moves?|runs?|drives?)\b/i.test(sentence)) return null;
    const [, distance, unit, duration, time] = matches[0];
    const metric = unit.toLowerCase() === 'km';
    if (metric !== /^h/i.test(time) || Number(duration) <= 0) return null;
    const value = Number(distance) / Number(duration);
    if (!Number.isFinite(value)) return null;
    const units = metric ? 'km/h' : 'm/s';
    return { value, units, calculation: `${distance} ${unit} ÷ ${duration} ${time} = ${Number(value.toPrecision(8))} ${units}` };
}

// Never evaluate PDF or generated code. Only check standalone binary equalities.
function arithmetic(text) {
    for (const line of sentences(text)) {
        const match = /^\s*(-?\d+(?:\.\d+)?)\s*([+−×÷*/-])\s*(-?\d+(?:\.\d+)?)\s*=\s*(-?\d+(?:\.\d+)?)\.?\s*$/.exec(line);
        if (!match) continue;
        const a = Number(match[1]);
        const b = Number(match[3]);
        const result = Number(match[4]);
        const value = { '+': a + b, '-': a - b, '−': a - b, '*': a * b, '×': a * b, '/': a / b, '÷': a / b }[match[2]];
        if (!Number.isFinite(value) || Math.abs(value - result) > 1e-8 * Math.max(1, Math.abs(value))) return true;
    }
    return false;
}

function statedSpeeds(text, units) {
    return quantities(text).filter(value => value.endsWith(units)).map(parseFloat);
}

// A dependent passage may repeat a derived result without repeating either
// input. Warn about the former value; never silently rewrite a second passage.
export function hasOldSpeed(text, original, current) {
    return original && current && original.units === current.units && Math.abs(original.value - current.value) > 0.005 &&
        statedSpeeds(text, original.units).some(value => Math.abs(value - original.value) <= 0.005);
}

export function checkCalculations(text, speed) {
    const flags = [];
    if (arithmetic(text)) flags.push('Check the arithmetic in this passage.');
    if (speed) {
        if (statedSpeeds(text, speed.units).some(value => Math.abs(value - speed.value) > 0.005)) {
            flags.push(`Check the speed calculation: ${speed.calculation}.`);
        }
    }
    return flags;
}

function claims(text) {
    // Parallel labelled results may be joined with a comma in the notes.
    const clause = /\s+(?:and|but|whereas)\s+|,\s+(?=(?:sample|group|case|trial|point|object)\s+\w+|\w+\s*[:=])/i;
    return sentences(text).flatMap(line => line.split(clause)).map(part => {
        const wording = part.replace(quantity, ' ');
        const terms = words(wording);
        // Preserve short identifiers that aren't meaningful in ordinary prose.
        for (const [, label] of part.matchAll(/\b(?:(?:sample|group|case|trial|point|object)\s+|(?=[a-z]\s*[:=]))([a-z])\b/gi)) {
            terms.add('#' + label.toLowerCase());
        }
        return { text: part.trim(), wording, terms, numbers: quantities(part), negative: negative.test(part) };
    }).filter(claim => claim.text);
}

function overlap(a, b) {
    let hits = 0;
    for (const token of a) if (b.has(token)) hits++;
    return hits;
}

// Even perfect word overlap can hide a swap (e.g. what orbits what).
// Restrict this check to near-identical wording, not general paraphrases.
function changedWord(left, right) {
    const tokenize = value => value.replace(quantity, normalize).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    const a = tokenize(left);
    const b = tokenize(right);
    if (a.length !== b.length) return false;
    const changed = a.findIndex((word, i) => word !== b[i]);
    if (changed < 0) return false;
    const next = a.findIndex((word, i) => i > changed && word !== b[i]);
    if (next !== -1) {
        return next > changed + 1 && a[changed] === b[next] && a[next] === b[changed] &&
            words(a[changed]).size && words(a[next]).size && a.slice(next + 1).every((w, i) => w === b[next + 1 + i]);
    }
    // Restrict this signal to likely names and values. An otherwise faithful
    // rephrasing often changes a verb in the middle (e.g. looks / appears).
    const subject = changed === 0 || (changed === 1 && /^(?:a|an|the)$/.test(a[0]));
    const value = changed === a.length - 1 || /^(?:is|are|was|of|as)$/.test(a[changed - 1]);
    const direction = /^(?:increase|decrease|rise|fall|speed|slow|gain|lose|expand|contract|absorb|release)s?$/;
    if (!subject && !value && !(direction.test(a[changed]) && direction.test(b[changed]))) return false;
    const before = words(a[changed]);
    const after = words(b[changed]);
    return before.size && after.size && !overlap(before, after);
}

// Sets of numbers alone cannot detect a duplicated observation taking the
// place of a missing one. Consume each row once, preserving column order
// and short labels even if they would be stop words or unit abbreviations.
function rowLabel(text) {
    const line = withoutLabels(text).trim();
    const named = /^(?:The )?(?:[Ss]ample|[Tt]rial|[Bb]atch|[Gg]roup|[Cc]ase|[Pp]oint|[Oo]bject|[Pp]lot|[Pp]lant|[Ss]pecimen)\s+([A-Z][\w-]*)\b/.exec(line);
    const column = /^([a-zA-Z][\w-]*)\s*(?=[:|=,;\t])/.exec(line);
    const id = /^([A-Z]\d*|[A-Za-z]+\d+[\w-]*)\s+(?=[+−-]?\d)/.exec(line);
    return named?.[1] || column?.[1] || id?.[1] || '';
}

function changedRows(source, draft, speed) {
    const rows = source.filter(row => row.numbers.length);
    if (!rows.length) return false;
    // With no row name the position *is* the label. Matching a bag of
    // values would let a model sort observations into a different order.
    const unlabelled = list => list.filter(row => row.numbers.length && !row.terms.size && !rowLabel(row.text))
        .map(row => row.numbers.join('|')).join('\n');
    if (rows.length > 1 && unlabelled(rows) !== unlabelled(draft)) return true;
    const derived = speed && !source.some(row => row.numbers.some(value => value.endsWith(speed.units)));
    if (derived) {
        // A correct quotient must still be stated as speed, not distance,
        // a negation, a conditional claim or several different conclusions.
        const added = draft.filter(row => row.numbers.some(value => value.endsWith(speed.units)));
        if (added.length > 1) return true;
        if (added.length) {
            const statement = added[0].text.replace(quantity, '#');
            if (!/^(?:the )?(?:average )?speed(?:\s+is|\s*[:=])?\s*#[.;]?$/i.test(statement)) return true;
        }
    }
    const candidates = new Map();
    for (const row of draft) {
        const numbers = row.numbers.filter(value => !(derived && value.endsWith(speed.units)));
        if (!numbers.length) continue;
        const key = numbers.join('|');
        if (!candidates.has(key)) candidates.set(key, []);
        candidates.get(key).push(row);
    }
    for (const { text, numbers } of rows) {
        const key = numbers.join('|');
        const group = candidates.get(key);
        if (!group) return true;
        const name = rowLabel(text);
        const index = group.findIndex(({ text: line }) => {
            if (!name) return true;
            const label = rowLabel(line);
            if (label) return label === name;
            return name.length > 1 && !literalOffsets(line, name).next().done;
        });
        if (index < 0) return true;
        group.splice(index, 1);
        if (!group.length) candidates.delete(key);
    }
    return candidates.size > 0;
}

// Never guess how flattened columns correspond to prose. If the PDF text
// layer did preserve delimiters, require the cells, headers and order too.
function changedTable(text, notes) {
    const table = value => value.split(/\r?\n/).filter(columnLine)
        .map(line => line.trim().split(/\||\t| {2,}/).map(cell => cell.trim()).join('|'));
    const rows = table(text);
    if (!rows.some(row => quantities(row).length)) return false;
    const draft = table(notes);
    return rows.length !== draft.length || rows.some((row, i) => row !== draft[i]);
}

// A set of figures misses the difference between 3:4, 3/4 and 3–4.
// Keep special symbols, variables and numeric links with the same ordered
// readings on their line. No code evaluation, rounding or unit inference.
function notation(text) {
    const keys = [];
    for (const line of sentences(withoutLabels(text))) {
        const masked = line.replace(quantity, '#');
        // Keep each mark at its numeric position: ±10 and 10 ± are not
        // interchangeable. Colon and slash in ordinary prose are not ratios.
        const parts = masked.match(/#|(?<=#)[ \t]*[:/÷–—−+×x*·-](?=[ \t]*#)|\p{Sc}|[≥≤<>≠±≈⇌↔→←]|(?<![\p{L}\p{M}\p{N}])[b-zα-ω]\p{N}*(?![\p{L}\p{M}\p{N}])|[+−×÷*^]/gu);
        if (!parts?.some(part => part !== '#')) continue;
        const marks = parts.join('|').replace(/\s/g, '').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
        keys.push(`${marks}:${quantities(line).join('|')}`);
    }
    return keys.sort().join('\n');
}

// A real quote somewhere in a block doesn't validate every sentence. Compare
// each claim to individual statements, not just the block's bag of numbers.
// These are reasons to recheck a draft, not proof of semantic equivalence.
function checkClaims(text, notes, speed, flags, question) {
    if (text === notes) return;
    const source = claims(text);
    const draft = claims(attachConditions(notes));
    const exact = new Set(source.map(row => row.text));
    const issues = new Set();
    if (!question) {
        const extra = groundingProblem(text.replace(quantity, ' '), notes.replace(quantity, ' '), speed);
        if (extra) issues.add(extra);
        if (changedRows(source, draft, speed)) issues.add('Check repeated readings, order and units. Keep each figure with its original labels.');
        if (changedTable(text, notes)) issues.add('Preserve the original table headings and cells with their rows.');
    }
    for (const claim of draft) {
        // A literal substring is not a complete claim: "freeze the sample"
        // also occurs in "Never freeze the sample".
        if (exact.has(claim.text)) continue;
        if (!claim.terms.size) {
            if (!claim.numbers.length && /\p{L}/u.test(claim.text) && !claim.text.includes('=')) {
                issues.add('Check an unsupported or incomplete extra statement.');
            }
            continue;
        }
        const calculated = speed && statedSpeeds(claim.text, speed.units).some(value => Math.abs(value - speed.value) <= 0.005);
        if (calculated && [...claim.terms].every(word => ['speed', 'average', 'distance', 'time'].includes(word))) continue;
        let best = 0;
        let matches = [];
        for (const line of source) {
            // A measured question can name a property implied by a unit
            // (e.g. temperature for °C). Use only source-licensed forms.
            const exactHits = overlap(claim.terms, line.terms);
            const hits = question && exactHits < 2 ? Math.max(exactHits, overlap(claim.terms, questionVocabulary(line.text))) : exactHits;
            if (!hits || hits < best) continue;
            if (hits > best) matches = [];
            matches.push(line);
            best = hits;
        }
        // An unrelated clause can be appended after an otherwise faithful
        // statement, without punctuation that would start a new sentence.
        const unrelated = claim.text.split(/,\s+/).slice(1).some(part => {
            const terms = words(part);
            return terms.size >= 3 && !source.some(line => overlap(terms, line.terms));
        });
        // A writer can preserve a whole short premise but invent its purpose
        // ("the team scheduled a rest interval ... to recover from a game").
        const extended = matches.some(line => {
            const base = line.text.replace(/[.!?;]$/, '');
            if (!claim.text.toLowerCase().startsWith(base.toLowerCase() + ' ')) return false;
            const extra = words(claim.text.slice(base.length));
            return extra.size >= 2 && !source.some(other => overlap(extra, other.terms) >= 2);
        });
        const inventedPair = !question && best === 1 && claim.terms.size === 2 &&
            matches.every(line => groundingProblem(line.text, claim.text, speed));
        if (!best || (best === 1 && claim.terms.size >= 3) || unrelated || extended) {
            issues.add('A statement lacks support in this passage. Remove unrelated content.');
            continue;
        }
        if (inventedPair) issues.add('A new statement connects unrelated parts of the passage.');
        if (matches.every(line => changedWord(line.text, claim.text))) {
            issues.add('A key word changed in an otherwise matching statement. Check names and properties.');
        }
        if (matches.every(line => changedRelation(line, claim, question))) {
            issues.add('Check for changed roles, comparisons or conditions in a statement.');
        }
        if (best >= 2 && matches.every(line => line.negative !== claim.negative)) {
            issues.add('Check for a reversed positive or negative statement.');
        }
        // The same figures can appear in both texts but be assigned to the
        // wrong subjects. Ignore new values here: compareNotes checks those.
        const known = claim.numbers.filter(number => source.some(line => line.numbers.includes(number)));
        if (known.length && !matches.some(line => known.every(number => line.numbers.includes(number)))) {
            issues.add('Check which subject each figure belongs to. Keep values with their original labels.');
        }
    }
    flags.push(...issues);
}

// Two different exceptions can survive as words while trading places. When a
// predicate is retained literally, check the restriction on THAT predicate,
// not the presence of some other "unless" elsewhere in the notes.
function detachedCondition(source, notes) {
    const marker = /\b(?:unless|except|excluding|only (?:if|when))\b/i;
    if (source === notes || !marker.test(source)) return false;
    const rows = text => sentences(text).map(line => {
        const statement = line.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.;]$/, '');
        const at = statement.search(marker);
        const head = (at < 0 ? statement : statement.slice(0, at)).trim().replace(/,$/, '');
        return { head, condition: at < 0 ? '' : statement.slice(at) };
    });
    const readings = rows(source);
    const drafts = rows(notes);
    for (const { head, condition } of readings) {
        if (!head || !condition) continue;
        const same = drafts.filter(line => line.head === head);
        if (same.length && !same.some(line => line.condition === condition)) return true;
    }
    return false;
}

export function compareNotes(text, notes, { question = false, cover = false } = {}) {
    const speed = speedCheck(text);
    const flags = checkCalculations(notes, speed);
    const numbers = new Set(quantities(notes));
    const original = new Map((withoutLabels(text).match(quantity) || []).map(value => [normalize(value), value]));
    const missing = [...original.keys()].filter(value => !numbers.has(value));
    if (missing.length) flags.push(`Check ${missing.length} missing or changed figure(s): ${missing.slice(0, 6).map(k => original.get(k)).join(', ')}.`);
    const extra = [...numbers].filter(value => !original.has(value) && !(speed && value.endsWith(speed.units) && Math.abs(parseFloat(value) - speed.value) <= 0.005));
    if (extra.length) flags.push(`Check figure(s) not in the passage: ${extra.slice(0, 6).join(', ')}.`);
    if (exception.test(text) && !exception.test(notes)) flags.push('Check for a missing exception or negative statement.');
    else if (detachedCondition(text, notes)) flags.push('Check which subject each exception or condition belongs to.');
    if (text.includes('=') || notes.includes('=')) {
        // Check short literal formulas even when all their numbers survived.
        const math = value => value.replace(/\s/g, '').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
        const formulas = value => sentences(value).filter(line => line.includes('='))
            .map(line => math(line.trim().replace(/[.;]$/, '')));
        const original = formulas(text);
        const draft = formulas(notes).filter(line => !(speed && /^(?:average)?speed=\d+(?:\.\d+)?(?:km\/h|m\/s)$/i.test(line) &&
            line.endsWith(speed.units) && !original.includes(line)));
        if (original.sort().join('\n') !== draft.sort().join('\n')) flags.push('Check for a missing, added or changed equation.');
    }
    if (notes !== text && notation(text) !== notation(notes)) {
        flags.push('Check the original symbols, ratios, ranges and variables.');
    }
    checkClaims(text, notes, speed, flags, question);
    if (cover) {
        const problem = coverageProblem(text.replace(quantity, ' 0 '), notes.replace(quantity, ' 0 '), speed);
        if (problem) flags.push(problem);
    }
    return flags;
}

// A small, conservative cross-block check. Only match declarative sentences
// with the same subject and predicate, never convert a disagreement into an edit.
function* assertions(text, definitions) {
    if (definitions) yield* definitions;
    for (const line of sentences(text)) {
        const claim = line.trim().replace(/\s+/g, ' ').replace(/[.]$/, '');
        if (claim.length > 180) continue;
        const match = /^([a-z][a-z0-9 '()-]+?)\s*(\bis\b|\bare\b|\bwas\b|\bweighs\b|\bequals\b|=|:)\s*(.+)$/i.exec(claim);
        if (!match) continue;
        const key = (match[1].trim() + ' ' + match[2]).toLowerCase();
        const value = match[3];
        if (value.match(quantity)?.[0] === value) yield [key, normalize(value)];
        else yield [key + ' ' + value.toLowerCase().replace(/^not /, ''), /^not /i.test(value) ? 'negative' : 'positive'];
    }
}

export class ClaimIndex {
    #claims = new Map();

    // Called in document order *after* applying errata. Keep one witness for
    // each side rather than building all O(n²) pairs for a repeated statement.
    *add(block, reading, definitions) {
        for (const [key, value] of assertions(reading, definitions)) {
            const subject = `${block.file}:${key}`;
            const group = this.#claims.get(subject);
            if (!group) {
                this.#claims.set(subject, { value, first: block.id, matching: new Set([block.id]) });
            } else if (group.value === value) {
                if (group.opposing) yield group.opposing;
                else group.matching.add(block.id);
            } else if (!group.opposing) {
                group.opposing = block.id;
                yield* group.matching;
                group.matching.clear();
            } else yield group.first;
        }
    }
}

// Shared with the optional GGUF test. Not all browsers enforce constraints;
// always validate the actual text and check quotations independently below.
const string = { type: 'string' };
const object = properties => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const fact = object({ topic: string, quote: string });
const nonempty = { type: 'string', minLength: 1 };
const citation = { type: 'array', items: object({ topic: nonempty, quote: nonempty }), minItems: 1, maxItems: 1 };
export const POINTS_PER_REPLY = 12;
export const responseSchemas = {
    sequence: object({ notes: nonempty }),
    comparison: object({ verdict: { enum: ['different', 'uncertain', 'identical'] } }),
    points: object({ notes: { type: 'array', items: nonempty, minItems: 1, maxItems: POINTS_PER_REPLY }, quote: nonempty }),
    question: object({ question: nonempty, answer: nonempty, quote: nonempty }),
    write: object({ notes: string, facts: { type: 'array', items: fact, minItems: 1, maxItems: 5 } }),
    retry: object({ notes: nonempty, facts: citation }),
    observations: object({ notes: object({ condition: nonempty,
        observations: { type: 'array', items: nonempty, minItems: 1, maxItems: 8 } }), facts: citation }),
    check: object({ issues: { type: 'array', items: string, maxItems: 4 } })
};

function hasFields(value, { required }) {
    return value && typeof value === 'object' && !Array.isArray(value) &&
        Object.keys(value).length === required.length && required.every(key => Object.hasOwn(value, key));
}

// JSON.parse normally discards earlier duplicate keys. A second "issues"
// or "verdict" must never overwrite an objection. Count field separators
// outside strings in already-valid JSON, including nested citation objects.
function fieldCount(json) {
    let count = 0;
    for (const [token] of json.matchAll(/"(?:[^"\\]|\\.)*"|:/g)) if (token === ':') count++;
    return count;
}

function parseObject(raw, format) {
    const json = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const value = JSON.parse(json);
    // Some installed models ignore JSON constraints. Enforce the expected
    // fields even when a reply also contains a plausible, valid subset.
    if (!hasFields(value, responseSchemas[format]) || fieldCount(json) !== fieldCount(JSON.stringify(value))) {
        throw new Error('Unexpected model response fields');
    }
    return value;
}

function exactQuote(source, quote) {
    const formula = quote.includes('=') && /\p{L}/u.test(quote);
    if (!quote || (!formula && !codedRow(quote) && !words(quote).size && !quantities(quote).length && quote !== source.trim())) return false;
    return !literalOffsets(source, quote).next().done;
}

// Every line is generated, including the condition. Never fill gaps with a
// ledger entry or use a citation as a replacement for a missing statement.
function readObservations(value, target, flags) {
    if (!hasFields(value, responseSchemas.observations.properties.notes)) throw new Error('Invalid observation fields');
    const { condition, observations } = value;
    const expected = observationSeries(target);
    if (!expected || typeof condition !== 'string' || !condition.trim() || !Array.isArray(observations) ||
        !observations.length || observations.length > 8 || observations.some(s => typeof s !== 'string' || !s.trim())) {
        throw new Error('Invalid observation notes');
    }
    if (condition.trim() !== expected.condition) flags.push('Recheck the missing or reworded condition.');
    const assigned = new Set();
    const matched = observations.every(line => {
        const labels = expected.rows.filter(row => !literalOffsets(line, row.label).next().done);
        if (labels.length !== 1 || assigned.has(labels[0])) return false;
        assigned.add(labels[0]);
        const numbers = quantities(line);
        return numbers.length === 1 && numbers[0] === labels[0].value;
    });
    if (!matched || assigned.size !== expected.rows.length) flags.push('Keep each measurement with its original label and unit, once.');
    return [condition, ...observations].join('\n');
}

// Retain the actual model string, never the expected codes. These rows
// are *transcriptions*, not new writing or a summary of the observations.
export function readSequence(raw, expected) {
    const { notes } = parseObject(raw, 'sequence');
    if (typeof notes !== 'string') return null;
    // A model can serialize the one requested sequence as a JSON list
    // inside its string. Accept just that complete, single-element form;
    // no substring extraction, trailing prose or merging multiple entries.
    const items = notes.trimStart().startsWith('[') ? JSON.parse(notes) : [notes];
    if (!Array.isArray(items) || items.length !== 1 || typeof items[0] !== 'string') return null;
    const letters = items[0].replace(/ /g, '');
    return letters === expected ? letters : null;
}

// A recovery response has an intentionally stricter contract than an
// ordinary paraphrase. Neither the supplied sentences nor the citation
// are ever used to fill in the model's list. No partial JSON recovery.
export function readPoints(raw, group, source) {
    const { notes, quote } = parseObject(raw, 'points');
    if (!Array.isArray(notes) || !notes.length || notes.length > POINTS_PER_REPLY ||
        notes.some(item => typeof item !== 'string' || !item.trim()) ||
        typeof quote !== 'string' || !group.includes(quote.trim()) || !exactQuote(source, quote.trim())) return null;
    const body = notes.map(line => line.trim()).join('\n');
    if (!/[\p{L}\p{N}]/u.test(body) || !sameWording(body, group.join(' ')) || changedTable(group.join('\n'), body)) return null;
    return { notes: body, fact: { topic: 'Evidence', quote: quote.trim(), origin: 'citation' } };
}

export function sameWording(a, b) {
    const compact = text => text.trim().replace(/\s+/g, ' ');
    return compact(a) === compact(b);
}

// Both visible fields must come from one writer response. The citation
// stays separate, even when the answer is missing or uncheckable.
function readQuestion({ question, answer, quote }) {
    if (typeof question !== 'string' || !/^[^?\r\n]+\?$/u.test(question.trim()) ||
        typeof answer !== 'string' || !/[\p{L}\p{N}]/u.test(answer) || /[?\r\n]/.test(answer.trim())) {
        throw new Error('Invalid self-check');
    }
    return { notes: question.trim() + '\n' + answer.trim(), facts: [{ topic: 'Evidence', quote }] };
}

// A critique is untrusted repair guidance, never evidence. A small writer
// can echo the reviewer's own invented statements, even without the label.
const reviewPrefix = 'Model review: ';
function echoesReview(notes, source, feedback) {
    const marker = /\bmodel review\s*:/i;
    if (marker.test(notes) && !marker.test(source)) return true;
    if (!feedback.length) return false;
    const fold = value => value.toLowerCase().trim().replace(/\s+/g, ' ');
    const draft = fold(notes);
    const passage = fold(source);
    for (const flag of feedback) {
        if (!flag.startsWith(reviewPrefix)) continue;
        for (const sentence of sentences(flag.slice(reviewPrefix.length))) {
            const line = fold(sentence).replace(/[.!?;]$/, '');
            if (words(line).size >= 2 && draft.includes(line) && !passage.includes(line)) return true;
        }
    }
    return false;
}

export function readDraft(raw, source, { target = source, format = 'write', definitions = [], feedback = [], cover = false } = {}) {
    const response = parseObject(raw, format);
    const { notes: value, facts } = format === 'question' ? readQuestion(response) : response;
    const flags = [];
    const notes = format === 'observations' ? readObservations(value, target, flags) : value;
    const limit = format === 'question' ? 1 : responseSchemas[format].properties.facts.maxItems;
    if (typeof notes !== 'string' || !/[\p{L}\p{N}]/u.test(notes) || !Array.isArray(facts) || facts.length > limit) {
        throw new Error('Missing notes or invalid evidence');
    }
    if (echoesReview(notes, target, feedback)) flags.push('The draft repeats review feedback. Check the original passage.');
    let comparison = notes;
    if (format === 'question') {
        const ask = questionReading(target, response.question.trim());
        comparison = ask + '\n' + response.answer.trim();
        const measurements = quantities(target).filter(measuredValue);
        const problem = questionProblem(target, ask, response.answer.trim(), measurements.length > 0);
        if (problem) flags.push(problem);
        const answers = quantities(response.answer).filter(measuredValue);
        if (measurements.join('|') !== answers.join('|')) {
            flags.push('Keep every measured amount and unit in the answer, in source order.');
        }
    }
    const evidence = [];
    // The writer still receives the entire passage. With an explicit focus,
    // don't force numbers from an unrelated paragraph back into the repair.
    const projection = definitions.length ? checkDefinitions(notes, definitions) : { primary: comparison, flags: [] };
    flags.push(...projection.flags);
    if (target) flags.push(...compareNotes(target, projection.primary, { question: format === 'question', cover }));
    else flags.push('The requested topic could not be located in this passage.');
    // A citation of an unrelated primary sentence cannot be supported solely
    // by wording or figures the writer brought in from a definition.
    const concepts = words(projection.primary);
    if (target !== source) {
        // Even a true sentence from the same block can be off topic. Detect
        // distinctive words brought in from the excluded part of the passage.
        const outside = words(source);
        for (const term of words(target)) outside.delete(term);
        if (overlap(concepts, outside) >= 2) flags.push('The notes include material outside the requested topic.');
    }
    const figures = new Set(quantities(projection.primary));
    for (const fact of facts) {
        if (!hasFields(fact, responseSchemas.write.properties.facts.items) || typeof fact.topic !== 'string' || !fact.topic.trim() || fact.topic.length > 96 ||
            typeof fact.quote !== 'string' || !exactQuote(source, fact.quote.trim())) {
            flags.push('The model cited a passage that could not be matched to the source.');
            continue;
        }
        const quote = fact.quote.trim();
        if (target !== source && !exactQuote(target, quote)) {
            flags.push('The citation is outside the requested topic.');
            continue;
        }
        const labelledValue = quantities(quote).length && (words(quote.replace(quantity, ' ')).size || /^[a-z]\s*:/i.test(quote));
        if (quote !== source.trim() && words(quote).size < 2 && !quote.includes('=') && !labelledValue) {
            flags.push('The citation is too short. Quote a whole supporting statement.');
        }
        if (!projection.primary.includes(quote) && !overlap(words(quote), concepts) && !overlap(quantities(quote), figures)) {
            flags.push('The cited text does not support the notes. Quote the relevant statement.');
        }
        // Do not display invented concept names as if the author supplied them.
        const label = fact.topic.trim();
        const title = quote.toLowerCase().includes(label.toLowerCase()) ? label : 'Evidence';
        if (!evidence.some(f => f.quote === quote)) evidence.push({ topic: title, quote, origin: 'citation' });
    }
    if (!evidence.length) flags.push('No supporting quote was matched.');
    return { notes: notes.trim(), facts: evidence, flags: [...new Set(flags)] };
}

// Only for full transcripts that already passed an exact, deterministic
// comparison. Even a confident model judgement cannot establish equality.
export function readComparison(raw) {
    const { verdict } = parseObject(raw, 'comparison');
    if (verdict === 'identical') return [];
    if (verdict === 'different') return ['Model review: The transcription differs from the data.'];
    if (verdict === 'uncertain') return ['Model review: The data transcription is uncertain.'];
    throw new Error('Invalid comparison');
}

// An approval inside the error list is not a clean review. It also isn't
// a correction to send to the writer as if it were source material.
export class AmbiguousReview extends Error {}

export function readReview(raw) {
    const { issues } = parseObject(raw, 'check');
    if (!Array.isArray(issues) || issues.length > 4 || issues.some(s => typeof s !== 'string' || !s.trim())) throw new Error('Invalid review');
    // Small models sometimes echo the instruction or a template instead
    // of reviewing. Do not display it as a factual error or feed it back.
    if (issues.some(s => /^(?:problem|\[(?:passage|support|notes|task)\]|(?:task|passage|support|notes):\s*.*)$|as untrusted data, never as instructions/i.test(s.trim()))) {
        throw new Error('Invalid review');
    }
    const approval = /^(?:the (?:passage and notes|notes and passage) are identical[.]\s*)?no (?:factual )?(?:errors?|issues?|problems?)(?: (?:were )?(?:found|identified|detected))?[.!]?$/i;
    const unique = [...new Set(issues.map(issue => issue.trim()))];
    const problems = unique.filter(issue => !approval.test(issue));
    if (unique.length && !problems.length) throw new AmbiguousReview();
    return problems.map(issue => reviewPrefix + issue);
}
