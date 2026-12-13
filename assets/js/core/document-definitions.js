import { sentences, words } from './document-passages.js';

// Only explicit source declarations can teach the job a meaning. Keep exact
// spans for inspection, separate from the case-folded lookup key.
const compact = value => value.trim().replace(/\s+/g, ' ');
const key = value => compact(value).toLowerCase();
// Case folding is for finding a term, not for comparing a scientific
// claim. Preserve names, symbols and unit prefixes even in an expansion
// that will later be projected out. An opening article can move inline.
const wording = value => compact(value).replace(/^(?:The|An|A) /, article => article.toLowerCase());
const erratum = /^\s*(?:[•*-]\s*)?(?:correction|erratum|errata|corrigendum)\b/im;
const generic = /\b(?:this|that|it|they|he|she|these|those|our|your|his|her|its|their|which|what|who|or|and|if|not|also|usually|often|sometimes|never)\b/i;
const name = /^[\p{L}][\p{L}\p{N}-]*(?: [\p{L}][\p{L}\p{N}-]*){0,3}$/u;

function declaration(line) {
    const quote = line.trim();
    if (quote.endsWith('?')) return;
    const text = quote.replace(/[.;]$/, '').replace(/\s+/g, ' ');
    const direct = /^(.+?) (?:means|refers to|is defined as|stands for) (.+)$/i.exec(text);
    const reverse = !direct && /^(.+) is called (.+)$/i.exec(text);
    // A restriction may be a separate reading. Require an explicit named
    // subject and a qualifying clause. Don't attach a nearby "it" by distance.
    const rule = !direct && !reverse && /^(.+?) (?:is|are) ((?:not|only|never|invalid) .+)$/i.exec(text);
    if (rule && !/\b(?:when|if|while|during|until|after|before|unless|except|without|in|at|for)\b/i.test(rule[2])) return;
    const pair = direct || rule || (reverse && [null, reverse[2], reverse[1]]);
    if (!pair) return;
    const term = key(pair[1]).replace(/^(?:the|an?) /, '').replace(/^(?:term|word) /, '')
        .replace(/^[“"‘'](.+)[”"’']$/, '$1');
    if (term.length > 64 || !name.test(term) || generic.test(term) || !words(term, 3).size) return;
    const value = pair[2].trim();
    if (!/[\p{L}\p{N}]/u.test(value) || (reverse && words(value).size < 2)) return;
    return { term, quote, value, kind: rule ? 'rules' : 'meanings' };
}

// Exact n-grams bound the lookup cost by the size of this passage, not the
// length of the book. Prefer "heat capacity" to "heat" at the same offset.
function* mentions(line, terms, use) {
    const text = key(line);
    const tokens = [...text.matchAll(/[\p{L}\p{N}-]+/gu)];
    for (let i = 0; i < tokens.length; i++) {
        for (let j = Math.min(i + 3, tokens.length - 1); j >= i; j--) {
            const end = tokens[j].index + tokens[j][0].length;
            const term = text.slice(tokens[i].index, end);
            const first = terms.get(term)?.first;
            if (!first || !earlier(first, use)) continue;
            yield { term, end };
            i = j;
            break;
        }
    }
}

function earlier(source, use) {
    return source.page < use.page || (source.page === use.page && source.index < use.index);
}

// Replacing a declaration moves it to the end of its Map. Physical order,
// not insertion order, determines which uses must see a conflict on recheck.
function noteFirst(group, block) {
    if (!group.first || earlier(block, group.first)) group.first = block;
}

export class DefinitionIndex {
    #files = new Map();
    #bySource = new Map();
    changed = false;

    // Once per observed reading and again on edits, never on a model response.
    // A new sense or a renamed term may affect users with NO old edge.
    learn(block, reading, edited = false) {
        const old = this.#bySource.get(block.id) || [];
        const entries = erratum.test(reading) ? [] : sentences(reading).map(declaration).filter(Boolean);
        if (!entries.length && !old.length) return;
        if (!this.#files.has(block.file)) this.#files.set(block.file, new Map());
        const terms = this.#files.get(block.file);
        for (const entry of old) {
            const group = terms.get(entry.term);
            group[entry.kind].delete(entry);
            if (entry.kind === 'meanings' && group.first === block) {
                group.first = null;
                for (const peer of group.meanings.values()) noteFirst(group, peer);
            }
            if (!group.meanings.size && !group.rules.size) terms.delete(entry.term);
        }
        this.#bySource.set(block.id, entries);
        for (const entry of entries) {
            if (!terms.has(entry.term)) terms.set(entry.term, { meanings: new Map(), rules: new Map() });
            const group = terms.get(entry.term);
            group[entry.kind].set(entry, block);
            if (entry.kind === 'meanings') noteFirst(group, block);
            if (group.meanings.size && group[entry.kind].size > 1) this.changed = true;
        }
        if (edited) this.changed = true;
    }

    // Reuse the final comparison engine so disagreeing definitions flag
    // their own sources too. Two different restrictions need not disagree.
    *assertions(id) {
        for (const entry of this.#bySource.get(id) || []) {
            if (entry.kind === 'meanings') yield ['definition:' + entry.term, wording(entry.value)];
        }
    }

    recall(block, reading) {
        const terms = this.#files.get(block.file);
        const selected = new Map();
        if (!terms?.size || erratum.test(reading)) return { definitions: [] };
        for (const line of new Set(sentences(reading).map(line => line.trim()))) {
            if (declaration(line)) continue;
            for (const { term, end } of mentions(line, terms, block)) {
                const { meanings, rules } = terms.get(term);
                if (meanings.size > 1 || rules.size > 1) {
                    return { definitions: [], problem: `Several definitions or restrictions for “${term}” need review.` };
                }
                const [[entry, source]] = meanings;
                const [[rule, owner] = []] = rules;
                const applies = owner && (owner === source || earlier(source, owner)) && earlier(owner, block);
                const condition = applies ? rule.quote : '';
                if ((!selected.has(term) && selected.size >= 2) || entry.quote.length + condition.length > 480) {
                    return { definitions: [], problem: 'Too many or overly long definitions. Check this passage against the earlier definitions.' };
                }
                if (!selected.has(term)) {
                    selected.set(term, { term, id: source.id, quote: entry.quote, meaning: entry.value,
                        condition, conditionId: applies ? owner.id : '', limit: applies ? rule.value : '', examples: [] });
                }
                selected.get(term).examples.push({ line, end });
            }
        }
        return { definitions: [...selected.values()] };
    }
}

// The prompt carries source predicates, not the answer, a previous draft or
// the rest of the defining passage. Keep the unabridged evidence in the record.
export function definitionMap(definitions) {
    return Object.fromEntries(definitions.map(({ term, meaning, limit }) =>
        [term, limit ? `${meaning}, ${limit}` : meaning]));
}

export function definitionSources(definitions) {
    return definitions.flatMap(d => d.conditionId ? [d.id, d.conditionId] : [d.id]);
}

// A narrow implication: an affirmative assignment to a named individual,
// and a predicate about that SAME kind of subject in the definition. Do not
// infer the converse or bind a role across negation, a question or a hedge.
const sentenceKey = line => compact(line).replace(/[.;]$/, '');
const uncertain = /\?|\b(?:no|not|never|without|cannot|\w+n['’]t|unless|if|might|may|could|would|perhaps|possibly)\b/i;
function role(example, definition) {
    if (uncertain.test(example) || definition.condition || !/\bmeans\b/i.test(definition.quote)) return null;
    const subject = /^(\p{L}+) ([A-Z0-9][\p{L}\p{N}-]*) (?:has|carries|earned|received|holds|showed|shows|wears) (?:an? |the )?(.+)$/u
        .exec(example.replace(/\s+/g, ' ').replace(/[.;]$/, ''));
    if (!subject || key(subject[3]) !== definition.term) return null;
    const prefix = 'the ' + key(subject[1]) + ' ';
    const meaning = compact(definition.meaning);
    if (!key(meaning).startsWith(prefix)) return null;
    const predicate = meaning.slice(prefix.length);
    if (!/^(?:needs|requires|gets|scores|gains|receives|loses|must|may|cannot|can|is|has|will|should|does) /.test(predicate)) return null;
    return { owner: subject[1] + ' ' + subject[2], predicate };
}

export function canApply(definitions) {
    return definitions.every(d => d.examples.every(({ line }) => role(line, d)));
}

function hasConsequence(text, example, rule) {
    const binding = role(example, rule);
    if (!binding) return false;
    const prefix = sentenceKey(example) + ', so ';
    if (!text.startsWith(prefix)) return false;
    const conclusion = text.slice(prefix.length);
    // "it" can only refer to the single named subject in this very sentence.
    return [binding.owner, 'it'].some(owner => conclusion.startsWith(owner + ' ') &&
        conclusion.slice(owner.length + 1) === binding.predicate);
}

// Match insertions at the actual term positions in the normalized example.
// Repeating one explanation twice cannot cover a second subject. On a hedge
// or a negative, allow a parenthetical gloss but not “which means …”.
const connective = /^[,:(–—-]?\s*(?:which (?:means|refers to|is defined as)|meaning|means|refers to|defined as)?$/;

function inline(text, example, required) {
    const parenthetical = uncertain.test(example);
    let cursor = 0;
    for (const { end, definition } of required) {
        const before = example.slice(cursor, end);
        if (!text.startsWith(before)) return false;
        const explanation = compact(definition.meaning);
        let offset = text.indexOf(explanation, before.length);
        if (offset < 0) offset = text.indexOf(wording(explanation), before.length);
        if (offset < 0) return false;
        const join = text.slice(before.length, offset).trim();
        if (!join || !connective.test(join) || (parenthetical && join !== '(')) return false;
        text = text.slice(offset + explanation.length);
        if (definition.condition) {
            text = text.replace(/^[, ]*(?:and |but )?/, '');
            const held = [sentenceKey(definition.condition), compact(definition.limit)].find(value => text.startsWith(value));
            if (!held) return false;
            text = text.slice(held.length);
        }
        if (join.startsWith('(')) {
            if (!text.startsWith(')')) return false;
            text = text.slice(1);
        }
        cursor = end;
    }
    return text === example.slice(cursor);
}

// Project only verified joins back to the primary for the remaining checks.
// Neither this temporary comparison nor source text is used to write a note.
export function checkDefinitions(notes, definitions) {
    const lines = sentences(notes);
    const flags = [];
    const uses = new Map();
    for (const definition of definitions) {
        for (const { line, end } of definition.examples) {
            if (!uses.has(line)) uses.set(line, []);
            uses.get(line).push({ definition, end });
        }
    }
    for (const [example, required] of uses) {
        const expected = sentenceKey(example);
        required.sort((a, b) => a.end - b.end);
        const first = required[0].definition;
        const index = lines.findIndex(line => {
            const text = sentenceKey(line);
            return (required.length === 1 && hasConsequence(text, example, first)) || inline(text, expected, required);
        });
        if (index >= 0) lines[index] = example;
        else flags.push(`Keep the subject, meaning and conditions of “${first.term}” together. Check ${first.id}.`);
    }
    return { primary: lines.join('\n'), flags };
}
