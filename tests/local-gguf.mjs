// Optional, development-only open-weight experiment. This is not a server or
// an application dependency. No weights, prompts or outputs are written here.
// KYRO_GGUF=/absolute/path/to/model.gguf node --test tests/local-gguf.mjs
// Optionally set KYRO_GGUF_SHEETS=8 to place synthetic lab logs between
// the worked example and the correction. KYRO_GGUF_STUDY=1 enables the
// separate annotated notebook; KYRO_GGUF_TABLE=1 tests a dense table.
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { SourceMemory } from '../assets/js/core/document-memory.js';
import { DocumentJob, documentText } from '../assets/js/core/document-engine.js';
import { pages, task, scoreStudy } from './retention-study.mjs';
import { responseSchemas } from '../assets/js/core/document-checks.js';

// Three labelled measurements at different depths in a dense sensor log.
// Score raw drafts and released notes separately against the same answer key,
// never the source, evidence ledger, review comments or calculation helpers.
function measurementSheet(index) {
    const values = [];
    let seed = index + 1;
    const trace = () => Array.from({ length: 360 }, () => {
        seed = seed * 16807 % 2147483647;
        return ['U', 'S', 'D'][seed % 3];
    }).join(' ');
    const lines = ['Lab log. Mass readings are reported in milligrams. Readings are not valid while the balance is moving. Each letter in a trace is one observation: U for rising, S for steady and D for falling.'];
    for (let i = 0; i < 3; i++) {
        const number = index * 3 + i;
        const mass = 101 + number * 7;
        const label = (number + 10).toString(36).toUpperCase();
        values.push({ label, mass });
        lines.push(`Sample ${label} has a measured mass of ${mass} mg.`, trace());
    }
    return { text: lines.join('\n'), values };
}

async function localRuntime(t, writeLimit) {
    const moduleFile = createRequire(import.meta.url).resolve('node-llama-cpp');
    const { getLlama, LlamaChatSession } = await import(pathToFileURL(moduleFile));
    const llama = await getLlama({ gpu: false, build: 'never', skipDownload: true });
    t.after(() => llama.dispose());
    const model = await llama.loadModel({ modelPath: process.env.KYRO_GGUF });
    const context = await model.createContext({ contextSize: 8192, batchSize: 128, threads: 2 });
    const session = new LlamaChatSession({ contextSequence: context.getSequence() });
    const grammar = {};
    for (const [phase, schema] of Object.entries(responseSchemas)) grammar[phase] = await llama.createGrammarForJsonSchema(schema);
    const runtime = {
        context: context.contextSize,
        measure: text => model.tokenize(text).length,
        infer({ phase, format = phase, prompt, output, signal }) {
            session.resetChatHistory();
            return session.prompt(prompt, { grammar: grammar[format], budgets: { thoughtTokens: 0 },
                maxTokens: Math.min(output, phase === 'write' ? writeLimit : 96), temperature: 0, signal });
        }
    };
    return { model, runtime };
}

// Independent provenance check for these synthetic fixtures. A partial or
// rejected group cannot contribute to an assembled note. Keep both the full
// primary visits and actual writer/reviewer strings for the current visit.
async function runAudited(t, job, runtime) {
    const visited = new Set();
    const replies = new Map();
    const initial = new Map();
    const compact = text => text.trim().replace(/\s+/g, ' ');
    let codedRows = 0, symbols = 0;
    let current;
    const infer = runtime.infer;
    runtime.infer = async options => {
        const data = JSON.parse(options.prompt.split('\n').at(-1));
        const raw = await infer(options);
        if (process.env.KYRO_GGUF_AUDIT === '1') console.log('audit', JSON.stringify({ id: current.id,
            phase: options.phase, format: options.format, hash: createHash('sha256').update(options.prompt).digest('hex'), raw }));
        if (options.phase === 'write') {
            if (data.passage === job.source.blocks.get(current.id).text) visited.add(current.id);
            if (data.passage === job.knowledge.reading(current.id)) current.read = true;
        }
        let parsed;
        try { parsed = JSON.parse(raw); } catch { return raw; }
        if (options.format === 'comparison') {
            assert.equal(options.phase, 'check');
            assert.equal(data.passage, data.notes, 'Data review cannot substitute for a strict comparison');
            if (parsed.verdict === 'identical') current.reviewed.add(data.notes);
        } else if (options.phase === 'check') {
            if (Array.isArray(parsed.issues) && !parsed.issues.length) current.reviewed.add(data.notes);
        } else if (options.format === 'sequence') {
            // Independently account for exactly one complete returned run.
            const value = parsed.notes;
            if (typeof value === 'string') {
                let run = value;
                try {
                    const list = JSON.parse(value);
                    if (Array.isArray(list) && list.length === 1 && typeof list[0] === 'string') run = list[0];
                } catch { /* plain letter sequence */ }
                if (run.replaceAll(' ', '') === data.passage.replaceAll(' ', '')) current.codes.push(run.replaceAll(' ', ''));
            }
        } else if (options.format === 'points') {
            if (Array.isArray(parsed.notes) && parsed.notes.every(s => typeof s === 'string') &&
                compact(parsed.notes.join(' ')) === compact(data.passage.join(' ')) &&
                data.passage.includes(parsed.quote?.trim())) {
                current.parts.push(parsed.notes.map(line => line.trim()).join('\n'));
            }
        } else if (typeof parsed.notes === 'string') current.bodies.add(parsed.notes.trim());
        else if (Array.isArray(parsed.notes?.observations)) {
            current.bodies.add([parsed.notes.condition, ...parsed.notes.observations].join('\n').trim());
        }
        return raw;
    };
    const start = performance.now();
    const result = await job.run({ runtime, onProgress({ id, checking, revisiting }) {
        if (checking) return;
        if (revisiting) initial.set(id, job.generation.entries.get(id).notes);
        current = { id, read: false, parts: [], codes: [], bodies: new Set(), reviewed: new Set() };
        replies.set(id, current);
    } });
    const seconds = Math.round((performance.now() - start) / 1000);
    const download = [...documentText(job, { full: false })];
    const digest = createHash('sha256');
    for (const id of job.ids) {
        const record = job.generation.entries.get(id);
        const reply = replies.get(id);
        assert.ok(visited.has(id), 'An original passage never reached the model');
        assert.ok(reply.read, 'Missing primary reading on the current visit');
        if (record.packedRows) {
            const lines = record.notes.split('\n');
            const isCode = line => /^[A-Z]{32,}$/.test(line);
            assert.equal(lines.filter(isCode).length, record.packedRows);
            assert.equal(lines.filter(isCode).join(''), reply.codes.join(''), 'A code was not generated on this visit');
            assert.equal(compact(lines.filter(line => !isCode(line)).join(' ')), compact(reply.parts.join(' ')));
        } else if (record.recovered) assert.equal(record.notes, reply.parts.join('\n'));
        else if (record.notes) assert.ok(reply.bodies.has(record.notes), 'A draft was not written on this visit');
        const body = job.studyText(id);
        const rows = text => text.split('\n').map(line => line.trim().replace(/ /g, '')).filter(line => /^[A-Z]{32,}$/.test(line));
        const expected = rows(job.source.blocks.get(id).text);
        if (expected.length) {
            assert.deepEqual(rows(body), expected, `Missing or changed observation codes: ${id}`);
            codedRows += expected.length;
            symbols += expected.join('').length;
        }
        if (body) {
            const header = download.findIndex(part => part.startsWith(`\n[${id}] `));
            assert.ok(header >= 0, 'Missing study download entry');
            assert.equal(download[header + 1], body + '\n', 'Study download differs from the released note');
            digest.update(JSON.stringify([id, job.knowledge.reading(id), body]) + '\n');
            assert.equal(body, record.notes, 'The released body differs from the selected draft');
            assert.ok(reply.reviewed.has(body), 'The released body never received a clean review');
        }
        // Human audit only on this synthetic data, never a user's PDF.
        if (process.env.KYRO_GGUF_AUDIT === '1') t.diagnostic(JSON.stringify({ id, body, flags: record.flags,
            recovered: Boolean(record.recovered), restated: record.restated, rawRows: record.rawRows }));
    }
    t.diagnostic(JSON.stringify({ codedRows, symbols, digest: digest.digest('hex') }));
    return { result, seconds, initial };
}

test('one resident GGUF model reads, writes, checks and revisits a corrected passage', {
    skip: !process.env.KYRO_GGUF && 'Set KYRO_GGUF to a local instruction model'
}, async t => {
    const sheets = Number(process.env.KYRO_GGUF_SHEETS || 0);
    assert.ok(Number.isSafeInteger(sheets) && sheets >= 0 && sheets <= 1000);
    const { model, runtime } = await localRuntime(t, sheets ? 256 : 192);
    const source = new SourceMemory();
    const page = (number, text) => source.addPage({ file: 1, name: 'Motion', page: number, text });
    page(1, 'Average speed is defined as distance divided by travel time. A car travels 120 km in 2 hours.');
    const keys = new Map();
    for (let i = 0; i < sheets; i++) {
        const sheet = measurementSheet(i);
        page(i + 2, sheet.text);
        keys.set(i + 2, sheet.values);
    }
    page(sheets + 2, 'Correction: On page 1, change 2 hours to 3 hours.');
    const job = new DocumentJob(source, { ai: true, detailed: true, task: 'Keep all figures and units.' });
    const { result, seconds } = await runAudited(t, job, runtime);
    const sourceTokens = model.tokenize([...source.pages.values()].map(p => p.text).join('\n')).length;
    const score = read => {
        let retained = 0;
        let attributed = 0;
        let restrictions = 0;
        for (const [page, values] of keys) {
            const notes = source.onPage(1, page).map(read).join('\n');
            if (/readings are not valid while the balance is moving/i.test(notes)) restrictions++;
            for (const { label, mass } of values) {
                if (new RegExp(`\\b${mass}\\s*mg\\b`, 'i').test(notes)) retained++;
                // Stop at the next subject even for two readings on one line.
                const own = new RegExp(`\\bsample ${label}\\b((?:(?!\\bsample\\b)[^.!?;\\n])*)`, 'i').exec(notes);
                const amounts = own?.[1].match(/\d+\s*mg\b/gi) || [];
                if (amounts.length === 1 && parseInt(amounts[0], 10) === mass) attributed++;
            }
        }
        return { tokens: model.tokenize(job.ids.map(read).filter(Boolean).join('\n')).length, retained, attributed, restrictions };
    };
    const drafts = score(id => job.generation.entries.get(id).notes);
    const released = score(id => job.studyText(id));
    t.diagnostic(JSON.stringify({ ...result, seconds, peakProcessKiB: process.resourceUsage().maxRSS, sourceTokens, measurements: sheets * 3, drafts, released }));
    for (const id of result.review) assert.equal(job.studyText(id), '', 'Flagged drafts must not reach the study download');
    assert.equal(result.written, source.blocks.size, 'Every source block needs a nonempty draft');
    assert.equal(result.ready, source.blocks.size, 'A withheld measurement or correction is not a successful note');
    if (sheets) {
        for (const score of [drafts, released]) {
            assert.equal(score.retained, sheets * 3, 'A measurement or unit was lost');
            assert.equal(score.attributed, sheets * 3, 'A measurement could not be tied to its original sample');
            assert.equal(score.restrictions, sheets, 'A restriction was lost');
        }
    }
    assert.equal(result.checked, source.blocks.size);
    assert.equal(result.pending, 0);
    assert.equal(result.complete, true);
    assert.ok(result.peak > 0 && result.peak <= 8192);
    const first = job.generation.entries.get('D1:P1:B1');
    assert.equal(first.revision, 2);
    assert.equal(first.speed.value, 40);
    assert.match(first.notes, /3\s*(hours?|h)\b/i);
    assert.doesNotMatch(first.notes, /60\s*km\/h/i);
    assert.equal(job.studyText(first.id), first.notes, 'The corrected example must also pass the release checks');
});

// Opt in separately: this runs every page of the notebook, including the gap.
test('earlier meanings, conditions and revised facts in later study notes', {
    skip: (!process.env.KYRO_GGUF || process.env.KYRO_GGUF_STUDY !== '1') && 'Set KYRO_GGUF and KYRO_GGUF_STUDY=1'
}, async t => {
    const { model, runtime } = await localRuntime(t, 256);
    const tokens = lines => model.tokenize(lines.filter(Boolean).join('\n')).length;
    const gapTokens = tokens(pages.slice(5, 13));
    assert.ok(gapTokens > 8192, 'The intervening observations must exceed a full context');
    const source = new SourceMemory();
    pages.forEach((text, i) => source.addPage({ file: 1, name: 'Field notebook', page: i + 1, text }));
    const job = new DocumentJob(source, { ai: true, detailed: true, task });
    const { result, seconds, initial } = await runAudited(t, job, runtime);
    const score = read => ({ tokens: tokens(job.ids.map(read)),
        ...scoreStudy(page => source.onPage(1, page).map(read).join('\n')) });
    const drafts = score(id => job.generation.entries.get(id).notes);
    const released = score(id => job.studyText(id));
    // Separately count actual old-to-new transitions, not just the presence
    // of the final value. Withholding a control is not a true negative.
    const uses = [5, 14, 18].map(page => source.onPage(1, page)[0]);
    const updated = uses.filter(id => /\b12 minutes\b/i.test(initial.get(id) || '') && /\b18 minutes\b/i.test(job.studyText(id))).length;
    const controlReleased = Boolean(job.studyText(source.onPage(1, 19)[0]));
    t.diagnostic(JSON.stringify({ ...result, sourceTokens: tokens(pages), gapTokens, seconds,
        peakProcessKiB: process.resourceUsage().maxRSS, updated, controlReleased, drafts, released }));
    assert.equal(result.checked, source.blocks.size);
    assert.equal(result.pending, 0);
    assert.equal(result.complete, true);
    assert.equal(result.outside, 0);
    for (const id of uses) {
        assert.equal(job.generation.entries.get(id).revision, 2, 'Every use of the corrected term needs another visit');
    }
    assert.ok(result.peak > 0 && result.peak <= 8192);
    for (const id of result.review) assert.equal(job.studyText(id), '');
    assert.equal(released.wrongBindings + released.controlLeaks + released.obsolete, 0);
    assert.ok(released.consequences, 'No named subject carried its earlier rule into a conclusion');
    assert.equal(result.ready, source.blocks.size, 'Every in-scope passage must have a released note');
    assert.equal(released.definitions, 4);
    assert.equal(released.applied, 7);
    assert.equal(released.corrected, 3);
    assert.equal(updated, 3);
    assert.equal(released.conditions, 6);
    assert.equal(released.masses, 16);
    assert.equal(released.damp, 8);
    assert.ok(controlReleased, 'Holding back the control is not a true negative');
});

// No long letter sequences here: every row contains two labelled numbers.
test('the released table preserves all cells, row associations, units, repetitions and precision', {
    skip: (!process.env.KYRO_GGUF || process.env.KYRO_GGUF_TABLE !== '1') && 'Set KYRO_GGUF and KYRO_GGUF_TABLE=1'
}, async t => {
    const { model, runtime } = await localRuntime(t, 256);
    const lines = ['Sample | Length | Mass'];
    for (let i = 0; i < 24; i++) {
        const label = `C${String(i + 1).padStart(2, '0')}`;
        lines.push(`${label} | ${(12 + (i * 1.5) % 9).toFixed(2)} cm | ${(125 + 7 * i).toFixed(2)} mg`);
    }
    const text = lines.join('\n');
    const source = new SourceMemory();
    source.addPage({ file: 1, name: 'Readings', page: 1, text });
    const job = new DocumentJob(source, { ai: true, detailed: true, task: 'Keep all figures and units.' });
    const { result, seconds } = await runAudited(t, job, runtime);
    const body = job.studyText(job.ids[0]);
    const cells = row => row.split('|').map(s => s.trim());
    t.diagnostic(JSON.stringify({ ...result, sourceTokens: model.tokenize(text).length, seconds, peakProcessKiB: process.resourceUsage().maxRSS }));
    assert.equal(job.ids.length, 1);
    assert.deepEqual(body.split('\n').map(cells), lines.map(cells));
    assert.equal(result.complete, true);
    assert.equal(result.ready, 1);
    assert.ok(result.peak > 0 && result.peak <= 8192);
});
