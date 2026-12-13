// Optional, development-only open-weight experiment. This is not a server or
// an application dependency. No weights, prompts or outputs are written here.
// KYRO_GGUF=/absolute/path/to/model.gguf node --test tests/local-gguf.mjs
// Optionally set KYRO_GGUF_SHEETS=8 to place synthetic lab logs between
// the worked example and the correction. KYRO_GGUF_STUDY=1 enables the
// separate annotated notebook. Both are much slower than the smoke test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { SourceMemory } from '../assets/js/core/document-memory.js';
import { DocumentJob } from '../assets/js/core/document-engine.js';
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
    const job = new DocumentJob(source, { ai: true, task: 'Keep all figures and units.' });
    const result = await job.run({ runtime });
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
    t.diagnostic(JSON.stringify({ ...result, sourceTokens, measurements: sheets * 3, drafts, released }));
    for (const id of result.review) assert.equal(job.studyText(id), '', 'Flagged drafts must not reach the study download');
    assert.equal(result.written, source.blocks.size, 'Every source block needs a nonempty draft');
    if (sheets) {
        assert.ok(drafts.retained > 0, 'No annotated measurements survived in the drafts');
        assert.ok(released.retained > 0, 'No annotated measurements survived in released notes');
        assert.ok(released.attributed > 0, 'None of the measurements could be tied to the right sample');
    }
    assert.equal(result.checked, source.blocks.size);
    assert.equal(result.pending, 0);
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
    const job = new DocumentJob(source, { ai: true, task });
    // Audit actual inputs and returns, independently of the release path. A
    // released sentence must be the model's own text on the *current* visit.
    const visited = new Set();
    const replies = new Map();
    const initial = new Map();
    let active;
    const infer = runtime.infer;
    runtime.infer = async options => {
        const raw = await infer(options);
        if (options.phase === 'write') {
            visited.add(JSON.parse(options.prompt.split('\n').at(-1)).passage);
            try {
                const { notes } = JSON.parse(raw);
                const body = typeof notes === 'string' ? notes : [notes.condition, ...notes.observations].join('\n');
                replies.get(active).add(body.trim());
            } catch { /* A truncated reply is not an eligible body. */ }
        }
        return raw;
    };
    const start = performance.now();
    const result = await job.run({ runtime, onProgress({ id, checking, revisiting }) {
        if (checking) return;
        if (revisiting) initial.set(id, job.generation.entries.get(id).notes);
        active = id;
        replies.set(id, new Set());
    } });
    const seconds = Math.round((performance.now() - start) / 1000);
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
    assert.equal(result.outside, 0);
    for (const page of pages) assert.ok(visited.has(page), 'An original passage never reached the model');
    for (const id of job.ids) {
        const body = job.studyText(id);
        const draft = job.generation.entries.get(id).notes;
        if (draft) assert.ok(replies.get(id).has(draft), 'A draft was not written on this visit');
        if (body) assert.equal(body, draft, 'The released body differs from the selected draft');
        // Optional human check for unsupported additions outside the key.
        // This fixture is synthetic; never do this with a student's material.
        if (body && process.env.KYRO_GGUF_AUDIT === '1') t.diagnostic(JSON.stringify({ id, body }));
    }
    for (const id of uses) {
        assert.equal(job.generation.entries.get(id).revision, 2, 'Every use of the corrected term needs another visit');
    }
    assert.ok(result.peak > 0 && result.peak <= 8192);
    for (const id of result.review) assert.equal(job.studyText(id), '');
    assert.equal(released.wrongBindings + released.controlLeaks + released.obsolete, 0);
    assert.ok(released.consequences, 'No named subject carried its earlier rule into a conclusion');
    assert.ok(released.corrected >= 2 && released.conditions >= 2,
        'Require a corrected application beyond the gap and multiple attached exceptions in released notes');
});
