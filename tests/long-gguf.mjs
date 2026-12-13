// Optional, CPU-only throughput test of the actual DocumentJob release path.
// Never load weights in the site. Never log real PDFs, prompts or responses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { SourceMemory } from '../assets/js/core/document-memory.js';
import { weatherPages, matches } from './scale-study.mjs';
import { DocumentJob, documentText } from '../assets/js/core/document-engine.js';
import { responseSchemas } from '../assets/js/core/document-checks.js';

// Three fixed demonstrations in the user's task. None is an input station.
// No answer vocabulary, labels, values or output templates in the grammar.
const task = `Make one revision question and answer per observation. Examples:
Input: {"passage":"The mass of the brass cylinder during trial 4 was 16 g."}
Output: {"question":"How much did the brass cylinder weigh during trial 4?","answer":"The cylinder weighed 16 g.","quote":"brass cylinder"}
Input: {"passage":"The annual snowfall recorded at Elm Point station for the calendar year 2003 was 30 cm."}
Output: {"question":"How much snow fell at Elm Point station in 2003?","answer":"Elm Point station received 30 cm of snow that year.","quote":"Elm Point station"}
Input: {"passage":"The annual rainfall recorded at Silver Ridge station for the calendar year 2001 was 821 mm."}
Output: {"question":"How much rain fell at Silver Ridge station in 2001?","answer":"Silver Ridge station received 821 mm of rain that year.","quote":"Silver Ridge station"}`;

function workbook() {
    const source = new SourceMemory(2800, { perStatement: true });
    const key = new Map();
    let page = 0;
    for (const records of weatherPages()) {
        source.addPage({ file: 1, name: 'Weather archive', page: ++page, text: records.map(r => r.passage).join('\n') });
        const ids = source.onPage(1, page);
        assert.equal(ids.length, records.length);
        ids.forEach((id, i) => key.set(id, records[i]));
    }
    return { source, key };
}

test('100k source tokens from distinct observations and 100k released, non-verbatim, independently scored self-check tokens', {
    skip: (!process.env.KYRO_GGUF || process.env.KYRO_GGUF_SCALE !== '1') && 'Set KYRO_GGUF and KYRO_GGUF_SCALE=1'
}, async t => {
    const moduleFile = createRequire(import.meta.url).resolve('node-llama-cpp');
    const { getLlama, LlamaCompletion } = await import(pathToFileURL(moduleFile));
    const llama = await getLlama({ gpu: false, build: 'never', skipDownload: true });
    t.after(() => llama.dispose());
    const model = await llama.loadModel({ modelPath: process.env.KYRO_GGUF });
    const count = text => model.tokenize(text).length;
    // One resident model, serial inference. Separate 4096-token sequences
    // only reuse an identical prompt prefix, never previous chat messages.
    const context = await model.createContext({ contextSize: 4096, sequences: 2, batchSize: 256, threads: 2 });
    const writer = new LlamaCompletion({ contextSequence: context.getSequence() });
    const reviewer = new LlamaCompletion({ contextSequence: context.getSequence() });
    const grammars = {};
    for (const name of ['question', 'check']) grammars[name] = await llama.createGrammarForJsonSchema(responseSchemas[name]);
    const { source, key } = workbook();
    const job = new DocumentJob(source, { ai: true, questions: true, task });
    const input = [...key.values()].map(row => row.passage);
    assert.equal(new Set(input).size, key.size);
    const inputTokens = count(input.join('\n'));
    const primaryTokens = input.reduce((total, passage) => total + count(passage), 0);
    assert.ok(inputTokens >= 100000 && primaryTokens >= 100000);
    const visited = new Set();
    const replies = new Map();
    const checked = new Map();
    let id, decoded = 0;
    const runtime = {
        context: context.contextSize, measure: count,
        async infer({ prompt, phase, format, output, signal }) {
            const writing = phase === 'write';
            const payload = JSON.parse(prompt.split('\nInput: ').at(-1).split('\n')[0]);
            assert.equal(payload.passage, key.get(id).passage);
            if (writing) visited.add(id);
            const raw = await (writing ? writer : reviewer).generateCompletion(prompt, {
                grammar: grammars[format], temperature: 0, maxTokens: Math.min(output, writing ? 112 : 64),
                disableContextShift: true, signal, onToken(tokens) { if (writing) decoded += tokens.length; }
            });
            // Optional reproducibility audit for this synthetic fixture only.
            if (process.env.KYRO_GGUF_AUDIT === '1') console.log('audit', JSON.stringify({ id, phase, format,
                hash: createHash('sha256').update(prompt).digest('hex'), raw }));
            let reply;
            try { reply = JSON.parse(raw); } catch { return raw; }
            const pair = writing ? reply : payload;
            const body = `${pair.question?.trim()}\n${pair.answer?.trim()}`;
            if (writing) replies.get(id).add(body);
            else if (Array.isArray(reply.issues) && !reply.issues.length) checked.get(id).add(body);
            return raw;
        }
    };
    const start = performance.now();
    const seconds = () => Math.round((performance.now() - start) / 1000);
    const result = await job.run({ runtime, onProgress(p) {
        if (p.checking) return;
        id = p.id;
        replies.set(id, new Set());
        checked.set(id, new Set());
        if (p.completed % 256 === 0) {
            const clean = [...job.generation.entries.values()].filter(e => e.reviewed && !e.flags.length);
            console.log(JSON.stringify({ processed: p.completed, total: p.total, provisional: clean.length, decoded, seconds: seconds() }));
        }
    } });
    const scored = new Set();
    const questions = new Set();
    const answers = new Set();
    const phrasing = new Set();
    const digest = createHash('sha256');
    const released = [];
    let mismatches = 0, copied = 0, duplicate = 0, scoredTokens = 0;
    for (const [id, row] of key) {
        const body = job.studyText(id);
        if (!body) continue;
        assert.ok(replies.get(id).has(body) && checked.get(id).has(body));
        released.push(body);
        if (!matches(row, body)) { mismatches++; continue; }
        const [question, answer] = body.split('\n');
        if (row.passage.includes(question) || row.passage.includes(answer)) { copied++; continue; }
        if (questions.has(question) || answers.has(answer)) { duplicate++; continue; }
        questions.add(question);
        answers.add(answer);
        scored.add(body);
        digest.update(JSON.stringify([id, row.passage, body]) + '\n');
        // These are distinct observations, not thousands of writing styles.
        phrasing.add(body.replaceAll(row.station, '<station>').replace(/\d+/g, '<number>'));
        // Do not count even the newline separating two generated fields.
        scoredTokens += count(question) + count(answer);
    }
    t.diagnostic(JSON.stringify({ inputTokens, primaryTokens, visited: visited.size, checked: result.checked, released: released.length,
        releasedTokens: count(released.join('\n')), mismatches, copied, duplicate, scored: scored.size, scoredTokens,
        distinctQuestions: questions.size, distinctAnswers: answers.size, phrasingPatterns: phrasing.size,
        digest: digest.digest('hex'), decoded, passes: result.passes,
        peak: result.peak, seconds: seconds(), peakProcessKiB: process.resourceUsage().maxRSS }));
    const study = [...documentText(job, { full: false })].filter(part => part.includes('?\n')).map(part => part.trim());
    assert.deepEqual(study, released, 'The study download must contain exactly the released pairs, in order');
    assert.equal(visited.size, key.size);
    assert.equal(result.checked, key.size);
    assert.equal(result.pairs, released.length);
    assert.equal(result.ready, key.size);
    assert.equal(result.complete, true);
    assert.equal(result.tokens.primary, primaryTokens);
    assert.equal(result.tokens.released, scoredTokens);
    assert.equal(result.tokens.restated, 0);
    assert.equal(result.pending + result.outside + result.gaps, 0);
    assert.ok(result.peak > 0 && result.peak <= 4096);
    assert.equal(mismatches + copied + duplicate, 0);
    assert.equal(scored.size, key.size);
    assert.ok(scoredTokens >= 100000 && count([...scored].join('\n')) >= 100000 && decoded >= scoredTokens);
});
