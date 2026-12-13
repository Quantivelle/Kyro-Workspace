// This is deliberately a structured, synthetic scale workload, not evidence
// of reasoning over unfamiliar textbooks. One page per station and year group.
export function* weatherPages() {
    let seed = 73;
    const next = () => (seed = seed * 16807 % 2147483647);
    for (const region of ['River', 'Lake', 'Park', 'Hill', 'Field', 'Valley', 'Forest', 'Bay']) {
        for (const compass of ['North', 'South', 'East', 'West']) {
            const station = `${compass} ${region} station`;
            const taken = new Set();
            for (let from = 1958; from <= 2025; from += 17) {
                const records = [];
                for (let year = from; year < from + 17; year++) {
                    for (const kind of ['rain', 'snow']) {
                        const unit = kind === 'snow' ? 'cm' : 'mm';
                        let value;
                        do {
                            value = kind === 'snow' ? 11 + next() % 89 : 110 + next() % 880;
                        } while (taken.has(value));
                        taken.add(value);
                        const passage = `The annual ${kind}fall recorded at ${station} for the calendar year ${year} was ${value} ${unit}.`;
                        records.push({ station, year, kind, unit, value, passage });
                    }
                }
                yield records;
            }
        }
    }
}

// Hand-specified rubric, independent of the engine, tokenizer and reviewer.
// Score the published pair only. Require the exact station and year in the
// question, and the original subject, quantity and unit in the answer.
export function matches({ station, year, value, unit, kind }, body) {
    const fields = body.split('\n');
    const [question, answer] = fields;
    if (fields.length !== 2 || !answer || !question.endsWith('?')) return false;
    if (!question.includes(station) || !answer.includes(station) || !question.includes(String(year)) ||
        !answer.includes(`${value} ${unit}`)) return false;
    // Intentionally narrow: a correct value plus an unscored extra claim
    // isn't a pass. This whitelist is used only *after* release; it is never
    // available to a prompt, a JSON grammar or the application checks.
    const ask = question.replace(station, '@').replace(String(year), '#');
    const reply = answer.replace(station, '@').replace(`${value} ${unit}`, '#');
    const q = /^How much (rain|snow)(?:fall)? (?:fell at @|did (?:the )?@ receive) in #\?$/.exec(ask);
    const a = /^@ received # of (rain|snow)(?:fall)?(?: that year)?\.$/.exec(reply);
    return q?.[1] === kind && a?.[1] === kind;
}
