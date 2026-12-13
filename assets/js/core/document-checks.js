import { checkDefinitions } from './document-definitions.js';
import { literalOffsets, pageLabel, sentences, words } from './document-passages.js';

// Mechanical signals are not a score for factual correctness. Show the source
// alongside every flag: e.g. a correct unit conversion may still need review.
const quantity = /(?<![\w.])[−+-]?\d+(?:[.,]\d+)*(?:\s*(?:km\/h|m\/s|km|kilomet(?:er|re)s?|met(?:er|re)s?|hours?|minutes?|seconds?|years?|kg|mg|cm|mm|ml|°[cf]|g|h|s|m)\b|\s*%)?/gi;
const normalize = value => value.toLowerCase().replace(/\s+/g, '').replace(/−/g, '-')
    .replace(/hours?$/, 'h').replace(/seconds?$/, 's').replace(/kilomet(?:er|re)s?$/, 'km').replace(/met(?:er|re)s?$/, 'm');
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
        const values = quantities(quote).filter(value => /[a-z%]$/i.test(value));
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
        const terms = words(part.replace(quantity, ' '));
        // Preserve short identifiers that aren't meaningful in ordinary prose.
        for (const [, label] of part.matchAll(/\b(?:(?:sample|group|case|trial|point|object)\s+|(?=[a-z]\s*[:=]))([a-z])\b/gi)) {
            terms.add('#' + label.toLowerCase());
        }
        return { text: part.trim(), terms, numbers: quantities(part), negative: negative.test(part) };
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
    const tokenize = value => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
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

// A real quote somewhere in a block doesn't validate every sentence. Compare
// each claim to individual statements, not just the block's bag of numbers.
// These are reasons to recheck a draft, not proof of semantic equivalence.
function checkClaims(text, notes, speed, flags) {
    if (text.trim() === notes.trim()) return;
    const source = claims(text);
    const issues = new Set();
    for (const claim of claims(notes)) {
        if (!claim.terms.size || !literalOffsets(text, claim.text).next().done) continue;
        const calculated = speed && statedSpeeds(claim.text, speed.units).some(value => Math.abs(value - speed.value) <= 0.005);
        if (calculated && [...claim.terms].every(word => ['speed', 'average', 'distance', 'time'].includes(word))) continue;
        let best = 0;
        let matches = [];
        for (const line of source) {
            const hits = overlap(claim.terms, line.terms);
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
        if (!best || (best === 1 && claim.terms.size >= 3) || unrelated || extended) {
            issues.add('A statement lacks support in this passage. Remove unrelated content.');
            continue;
        }
        if (matches.every(line => changedWord(line.text, claim.text))) {
            issues.add('A key word changed in an otherwise matching statement. Check names and properties.');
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

export function compareNotes(text, notes) {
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
    if (text.includes('=')) {
        // Check short literal formulas even when all their numbers survived.
        const math = value => value.replace(/\s/g, '').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
        const formulas = sentences(text).map(line => line.trim().replace(/\.$/, ''))
            .filter(line => /^[a-zA-Z]\s*=\s*[a-zA-Z0-9+*/×÷·−().²³^ -]+$/.test(line));
        const draft = math(notes);
        if (!draft.includes('=') || formulas.some(line => !draft.includes(math(line)))) flags.push('Check for a missing or changed equation.');
    }
    checkClaims(text, notes, speed, flags);
    return flags;
}

// A small, conservative cross-block check. Only match declarative sentences
// with the same subject and predicate, never convert a disagreement into an edit.
function* assertions(text, definitions) {
    if (definitions) yield* definitions;
    for (const line of sentences(text)) {
        const claim = line.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.]$/, '');
        if (claim.length > 180) continue;
        const match = /^([a-z][a-z0-9 '()-]+?)\s*(\bis\b|\bare\b|\bwas\b|\bweighs\b|\bequals\b|=|:)\s*(.+)$/.exec(claim);
        if (!match) continue;
        const key = match[1].trim() + ' ' + match[2];
        const value = match[3];
        if (value.match(quantity)?.[0] === value) yield [key, normalize(value)];
        else yield [key + ' ' + value.replace(/^not /, ''), value.startsWith('not ') ? 'negative' : 'positive'];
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
export const responseSchemas = {
    write: object({ notes: string, facts: { type: 'array', items: fact, minItems: 1, maxItems: 5 } }),
    retry: object({ notes: nonempty, facts: citation }),
    observations: object({ notes: object({ condition: nonempty,
        observations: { type: 'array', items: nonempty, minItems: 1, maxItems: 8 } }), facts: citation }),
    check: object({ issues: { type: 'array', items: string, maxItems: 4 } })
};

function parseObject(raw) {
    const value = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an object');
    return value;
}

function exactQuote(source, quote) {
    const formula = quote.includes('=') && /\p{L}/u.test(quote);
    if (!quote || (!formula && !words(quote).size && !quantities(quote).length && quote !== source.trim())) return false;
    return !literalOffsets(source, quote).next().done;
}

// Every line is generated, including the condition. Never fill gaps with a
// ledger entry or use a citation as a replacement for a missing statement.
function readObservations(value, target, flags) {
    const { condition, observations } = value || {};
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

export function readDraft(raw, source, { target = source, format = 'write', definitions = [], feedback = [] } = {}) {
    const { notes: value, facts } = parseObject(raw);
    const flags = [];
    const notes = format === 'observations' ? readObservations(value, target, flags) : value;
    const limit = responseSchemas[format].properties.facts.maxItems;
    if (typeof notes !== 'string' || !/[\p{L}\p{N}]/u.test(notes) || !Array.isArray(facts) || facts.length > limit) {
        throw new Error('Missing notes or invalid evidence');
    }
    if (echoesReview(notes, target, feedback)) flags.push('The draft repeats review feedback. Check the original passage.');
    const evidence = [];
    // The writer still receives the entire passage. With an explicit focus,
    // don't force numbers from an unrelated paragraph back into the repair.
    const projection = definitions.length ? checkDefinitions(notes, definitions) : { primary: notes, flags: [] };
    flags.push(...projection.flags);
    if (target) flags.push(...compareNotes(target, projection.primary));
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
        if (typeof fact?.topic !== 'string' || !fact.topic.trim() || fact.topic.length > 96 ||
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

// An approval inside the error list is not a clean review. It also isn't
// a correction to send to the writer as if it were source material.
export class AmbiguousReview extends Error {}

export function readReview(raw) {
    const { issues } = parseObject(raw);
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
