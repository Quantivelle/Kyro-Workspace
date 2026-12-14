// Optional, development-only open-weight experiment. This is not a server or
// an application dependency. No weights, prompts or outputs are written here.
// KYRO_GGUF=/absolute/path/to/model.gguf node --test tests/local-gguf.mjs
// Optionally set KYRO_GGUF_SHEETS=8 to place synthetic lab logs between
// the worked example and the correction. This is much slower than the smoke test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { SourceMemory } from '../assets/js/core/document-memory.js';
import { DocumentJob } from '../assets/js/core/document-engine.js';
import { responseSchemas } from '../assets/js/core/document-checks.js';

// Three labelled measurements at different depths in a dense sensor log.
// Score only the final notes against this independent answer key, not evidence,
// copied sources, model reviews or any claim of semantic equivalence.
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
        values.push(mass);
        const label = (number + 10).toString(36).toUpperCase();
        lines.push(`Sample ${label} has a measured mass of ${mass} mg.`, trace());
    }
    return { text: lines.join('\n'), values };
}

test('one resident GGUF model reads, writes, checks and revisits a corrected passage', {
    skip: !process.env.KYRO_GGUF && 'Set KYRO_GGUF to a local instruction model'
}, async t => {
    const sheets = Number(process.env.KYRO_GGUF_SHEETS || 0);
    assert.ok(Number.isSafeInteger(sheets) && sheets >= 0 && sheets <= 1000);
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
        infer({ phase, prompt, output, signal }) {
            session.resetChatHistory();
            return session.prompt(prompt, { grammar: grammar[phase], budgets: { thoughtTokens: 0 },
                maxTokens: Math.min(output, phase === 'write' ? (sheets ? 256 : 192) : 96), temperature: 0, signal });
        }
    };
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
    const noteTokens = model.tokenize([...job.generation.entries.values()].map(r => r.notes).join('\n')).length;
    let retained = 0;
    for (const [page, values] of keys) {
        const notes = source.onPage(1, page).map(id => job.generation.entries.get(id).notes).join('\n');
        retained += values.filter(value => new RegExp(`\\b${value}\\s*mg\\b`, 'i').test(notes)).length;
    }
    t.diagnostic(JSON.stringify({ ...result, sourceTokens, noteTokens, measurements: sheets * 3, retained }));
    assert.equal(result.written, source.blocks.size, 'Every source block needs a usable draft');
    if (sheets) assert.ok(retained > 0, 'No annotated measurements survived in the notes');
    assert.equal(result.checked, source.blocks.size);
    assert.equal(result.pending, 0);
    assert.ok(result.peak > 0 && result.peak <= 8192);
    const first = job.generation.entries.get('D1:P1:B1');
    assert.equal(first.revision, 2);
    assert.equal(first.speed.value, 40);
    assert.match(first.notes, /3\s*(hours?|h)\b/i);
    assert.doesNotMatch(first.notes, /60\s*km\/h/i);
});
