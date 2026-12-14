// Mechanical signals are not a score for factual correctness. Show the source
// alongside every flag: e.g. a correct unit conversion may still need review.
const quantity = /(?<![\w.])[−+-]?\d+(?:[.,]\d+)*(?:\s*(?:km\/h|m\/s|km|kilomet(?:er|re)s?|met(?:er|re)s?|hours?|minutes?|seconds?|years?|kg|mg|cm|mm|ml|°[cf]|g|h|s|m)\b|\s*%)?/gi;
const normalize = value => value.toLowerCase().replace(/\s+/g, '').replace(/−/g, '-')
    .replace(/hours?$/, 'h').replace(/seconds?$/, 's').replace(/kilomet(?:er|re)s?$/, 'km').replace(/met(?:er|re)s?$/, 'm');
const exception = /\b(?:except|unless|excluding|only if|not|never|cannot|without)\b/i;
const sentences = text => text.split(/\n|(?<=[.!?])\s+/);

export function sourceFacts(text) {
    const facts = [];
    for (const line of sentences(text)) {
        const quote = line.trim();
        if (!quote) continue;
        let topic;
        if (exception.test(quote)) topic = 'Condition';
        else if (/\b(?:is defined as|means|refers to|is called)\b/i.test(quote)) topic = 'Definition';
        else if (quote.includes('=')) topic = 'Equation';
        else if (/\d/.test(quote)) topic = 'Figure';
        if (topic) facts.push({ topic, quote, origin: 'source' });
    }
    return facts;
}

// One unambiguous distance/time example, matching units and positive duration.
export function speedCheck(text) {
    const matches = [...text.matchAll(/(?<![\w.,+−-])(\d+(?:\.\d+)?)\s*(km|m)\s+in\s+(\d+(?:\.\d+)?)\s*(hours?|h|seconds?|s)\b/gi)];
    if (matches.length !== 1 || !/\b(?:speed|travels?|travell?ed|covers?|moves?|runs?|drives?)\b/i.test(text)) return null;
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
    return (text.match(quantity) || []).map(normalize).filter(value => value.endsWith(units)).map(parseFloat);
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

export function compareNotes(text, notes) {
    const speed = speedCheck(text);
    const flags = checkCalculations(notes, speed);
    const numbers = new Set((notes.match(quantity) || []).map(normalize));
    const original = new Map((text.match(quantity) || []).map(value => [normalize(value), value]));
    const missing = [...original.keys()].filter(value => !numbers.has(value));
    if (missing.length) flags.push(`Check ${missing.length} missing or changed figure(s): ${missing.slice(0, 6).map(k => original.get(k)).join(', ')}.`);
    const extra = [...numbers].filter(value => !original.has(value) && !(speed && value.endsWith(speed.units) && Math.abs(parseFloat(value) - speed.value) <= 0.005));
    if (extra.length) flags.push(`Check figure(s) not in the passage: ${extra.slice(0, 6).join(', ')}.`);
    if (exception.test(text) && !exception.test(notes)) flags.push('Check for a missing exception or negative statement.');
    if (text.includes('=') && !notes.includes('=')) flags.push('Check for a missing equation.');
    return flags;
}

// A small, conservative cross-block check. Only match declarative sentences
// with the same subject and predicate, never convert a disagreement into an edit.
function* assertions(text) {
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
    *add(block, reading) {
        for (const [key, value] of assertions(reading)) {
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
export const responseSchemas = {
    write: object({ notes: string, facts: { type: 'array', items: fact, minItems: 1, maxItems: 5 } }),
    check: object({ issues: { type: 'array', items: string, maxItems: 4 } })
};

function parseObject(raw) {
    const value = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an object');
    return value;
}

export function readDraft(raw, source) {
    const { notes, facts } = parseObject(raw);
    if (typeof notes !== 'string' || !notes.trim() || !Array.isArray(facts) || facts.length > 5) throw new Error('Missing notes or evidence');
    const evidence = [];
    const flags = compareNotes(source, notes);
    for (const fact of facts) {
        if (typeof fact?.topic !== 'string' || !fact.topic.trim() || fact.topic.length > 96 ||
            typeof fact.quote !== 'string' || !fact.quote.trim() || !source.includes(fact.quote)) {
            flags.push('The model cited a passage that could not be matched to the source.');
            continue;
        }
        evidence.push({ topic: fact.topic.trim(), quote: fact.quote, origin: 'citation' });
    }
    if (!evidence.length) flags.push('No supporting quote was matched.');
    return { notes: notes.trim(), facts: evidence, flags: [...new Set(flags)] };
}

export function readReview(raw) {
    const { issues } = parseObject(raw);
    if (!Array.isArray(issues) || issues.length > 4 || issues.some(s => typeof s !== 'string' || !s.trim())) throw new Error('Invalid review');
    return issues.map(issue => `Model review: ${issue}`);
}
