// A synthetic school field notebook. The annotations below are hand-specified,
// not inferred by the engine or a second model. Pass only pages and task to it.
export const task = 'Make concise study notes. Explain what each defined term means for the example that uses it. Keep names, figures and exceptions together.';

// Four transects per site, one observation per quadrat. The intervening pages
// go through the local writer too; no topic filter or skipped model calls.
function fieldSheet(site, left, right, seed) {
    const lines = [
        `The class mapped ground cover at ${site}. A student placed a frame at regular intervals along each transect and recorded the cover at its centre.`,
        'Read each row from west to east. G stands for grass, L for leaf litter and S for bare soil.',
        left, 'Do not compare the masses while either filter is damp.'
    ];
    for (let row = 0; row < 4; row++) {
        lines.push(Array.from({ length: 256 }, () => {
            seed = seed * 16807 % 2147483647;
            return 'GLS'[seed % 3];
        }).join(' '));
        if (row === 1) lines.push(right);
    }
    return lines.join('\n');
}

export const pages = [
    'An amber tag means the sample needs 12 minutes of shade unless the lid is sealed.',
    'A silver tag means the sample needs 25 minutes of light unless the tray is wet.',
    'Infiltration refers to water entering the soil from the surface.',
    'A rest interval is defined as a pause of 6 hours. A rest interval is not required during rain.',
    'Sample Reed has an amber tag.',
    fieldSheet('the gate', 'Sample Alder weighs 137 mg.', 'Sample Elm weighs 214 mg.', 7),
    fieldSheet('the pond', 'Sample Willow weighs 162 mg.', 'Sample Oak weighs 121 mg.', 13),
    fieldSheet('the meadow', 'Sample Palm weighs 223 mg.', 'Sample Hazel weighs 191 mg.', 23),
    fieldSheet('the orchard', 'Sample Rose weighs 109 mg.', 'Sample Sage weighs 305 mg.', 31),
    fieldSheet('the river', 'Sample Pine weighs 151 mg.', 'Sample Teak weighs 104 mg.', 41),
    fieldSheet('the path', 'Sample Lime weighs 198 mg.', 'Sample Tulip weighs 211 mg.', 47),
    fieldSheet('the ridge', 'Sample Clover weighs 235 mg.', 'Sample Daisy weighs 138 mg.', 59),
    fieldSheet('the valley', 'Sample Maple weighs 274 mg.', 'Sample Ash weighs 134 mg.', 67),
    'Sample Lotus has an amber tag.',
    'Sample Cedar has a silver tag.',
    'The hillside garden shows infiltration.',
    'The field team scheduled a rest interval.',
    'Sample Birch has a silver tag. Sample Iris has an amber tag.',
    'Sample Moss has a brass tag.',
    'Correction: On page 1, change 12 minutes to 18 minutes.'
];

const measurements = [
    ['Alder', 137, 'Elm', 214], ['Willow', 162, 'Oak', 121], ['Palm', 223, 'Hazel', 191], ['Rose', 109, 'Sage', 305],
    ['Pine', 151, 'Teak', 104], ['Lime', 198, 'Tulip', 211], ['Clover', 235, 'Daisy', 138], ['Maple', 274, 'Ash', 134]
];
const amber = { name: /\bamber tag\b/i, meaning: /\b18 minutes? of shade\b/i, condition: /\bunless the lid is sealed\b/i,
    wrong: /\b(?:12|25|light|silver|tray|wet|not)\b/i };
const silver = { name: /\bsilver tag\b/i, meaning: /\b25 minutes? of light\b/i, condition: /\bunless the tray is wet\b/i,
    wrong: /\b(?:12|18|shade|amber|lid|sealed|not)\b/i };
const soil = { name: /\binfiltration\b/i, meaning: /\bwater enter(?:s|ing) (?:the )?soil from the surface\b/i,
    wrong: /\b(?:not|leaving|leaves|evaporates|tag)\b/i };
const rest = { name: /\brest interval\b/i, meaning: /\b6 hours?\b/i, condition: /\bnot required during rain\b/i,
    wrong: /\b(?:minutes|sunshine|tag)\b/i };
const applications = [
    [5, /\bReed\b/i, amber], [14, /\bLotus\b/i, amber], [15, /\bCedar\b/i, silver], [16, /\bhillside garden\b/i, soil],
    [17, /\bfield team\b/i, rest], [18, /\bBirch\b/i, silver], [18, /\bIris\b/i, amber]
];

// A deliberately narrow rubric, not a general truth detector. A bare mention,
// a detached glossary, two samples in one sentence, or the right numbers on
// the wrong subjects must not get application credit. Score only final bodies.
export function scoreStudy(read) {
    const text = page => read(page).replace(/\s+/g, ' ').trim();
    const sentences = page => text(page).split(/[.!?;]\s*/);
    const score = { definitions: 0, mentions: 0, applied: 0, consequences: 0, conditions: 0, corrected: 0, masses: 0, damp: 0,
        wrongBindings: 0, obsolete: 0, controlLeaks: 0, verbatim: 0 };
    for (const [i, term] of [amber, silver, soil, rest].entries()) {
        const line = text(i + 1);
        if (term.name.test(line) && term.meaning.test(line) && !term.wrong.test(line) &&
            (!term.condition || term.condition.test(line))) score.definitions++;
    }
    for (const [page, subject, term] of applications) {
        const rows = sentences(page).filter(row => subject.test(row));
        if (rows.some(row => term.name.test(row))) score.mentions++;
        const separate = rows.filter(row => !applications.some(([p, other]) => p === page && other !== subject && other.test(row)));
        if (separate.some(row => term.wrong.test(row))) { score.wrongBindings++; continue; }
        const matched = separate.find(row => term.name.test(row) && term.meaning.test(row));
        if (!matched) continue;
        score.applied++;
        const conclusion = /, so (it|Sample \w+) needs /i.exec(matched);
        if (conclusion && (conclusion[1].toLowerCase() === 'it' || subject.test(conclusion[1]))) score.consequences++;
        if (term.condition?.test(matched)) score.conditions++;
        if (term === amber) score.corrected++;
    }
    for (const [i, [a, x, b, y]] of measurements.entries()) {
        const rows = sentences(i + 6);
        for (const [name, value, other, wrong] of [[a, x, b, y], [b, y, a, x]]) {
            const own = rows.filter(s => new RegExp(`\\b${name}\\b`, 'i').test(s) && !new RegExp(`\\b${other}\\b`, 'i').test(s));
            const has = n => own.some(s => new RegExp(`\\b${n}\\s*mg\\b`, 'i').test(s));
            if (has(wrong)) score.wrongBindings++;
            else if (has(value)) score.masses++;
        }
        if (/\bnot compare the masses while either filter is damp\b/i.test(text(i + 6))) score.damp++;
    }
    for (const page of [1, 5, 14, 18]) if (/\b12\s*min/i.test(text(page))) score.obsolete++;
    if (/\b(?:amber|silver|shade|light|minutes|lid|tray)\b/i.test(text(19))) score.controlLeaks++;
    pages.forEach((source, i) => {
        const effective = i === 0 ? source.replace('12', '18') : source;
        if (text(i + 1) === effective.replace(/\s+/g, ' ')) score.verbatim++;
    });
    return score;
}
