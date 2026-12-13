// Optional, development-only evaluation on a local PDF. Never fetch a book,
// write a transcript or include the marking key in a prompt.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { SourceMemory } from '../assets/js/core/document-memory.js';
import { DocumentJob } from '../assets/js/core/document-engine.js';
import { readDocuments } from '../assets/js/services/document-reader.js';
import { localRuntime } from './gguf-runtime.mjs';

const task = 'Make Class 9 revision notes. Explain each idea simply and keep the facts, numbers, formulas and exceptions.';
const vendor = name => fileURLToPath(new URL('../vendor/' + name, import.meta.url));
const seconds = start => Math.round(performance.now() - start) / 1000;

async function readBook(path, { shortBytes = 0 } = {}) {
    const pdfjs = createRequire(import.meta.url)(vendor('pdf.min.js'));
    pdfjs.GlobalWorkerOptions.workerSrc = vendor('pdf.worker.min.js');
    const bytes = new Uint8Array(await readFile(path));
    const hash = createHash('sha256').update(bytes).digest('hex');
    // Same text-layer reader and options as the browser. Do not load fonts,
    // follow URLs, evaluate PDF code or expose a student's filename in logs.
    const source = await readDocuments([{ name: 'Textbook', arrayBuffer: () => bytes }], {
        openPdf: data => pdfjs.getDocument({ data, isEvalSupported: false, disableFontFace: true,
            stopAtErrors: false, verbosity: 0, cMapUrl: vendor('cmaps/'), cMapPacked: true,
            standardFontDataUrl: vendor('standard_fonts/') }).promise, shortBytes,
        language: text => (text.match(/[\u0900-\u097F]/g) || []).length > (text.match(/[a-zA-Z]/g) || []).length * 0.3 ? 'hi' : 'en',
        yieldFrame: async () => {}, progress() {}
    });
    if (!source.blocks.size) throw new Error('No text layer');
    return { source, hash };
}

// A page range keeps the original physical page numbers and block offsets.
// It is for targeted development checks, not a replacement for the full book.
export async function runBook(path, progress = () => {}, { pages, shortBytes = 0 } = {}) {
    const start = performance.now();
    let { source, hash } = await readBook(path, { shortBytes });
    let slice = false;
    if (pages) {
        const [from, to] = pages;
        if (![from, to].every(Number.isSafeInteger) || from < 1 || to < from) throw new RangeError('Invalid page range');
        const part = new SourceMemory(2800, { shortBytes });
        for (const page of source.pages.values()) if (page.page >= from && page.page <= to) part.addPage(page);
        source = part;
        slice = true;
        if (!source.blocks.size) throw new Error('No text in that page range');
    }
    const readSeconds = seconds(start);
    const ai = Boolean(process.env.KYRO_GGUF);
    const job = new DocumentJob(source, { ai, detailed: ai, task: ai ? task : '' });
    let close;
    try {
        const { runtime } = ai ? await localRuntime(fn => { close = fn; }, 512, 4096) : {};
        const opened = performance.now();
        const result = await job.run({ runtime, onProgress: ({ completed, total, checking, revisiting }) => {
            if (!checking && !revisiting && completed % 10 === 0) progress({ completed, total, seconds: seconds(opened) });
        } });
        const stats = { readSeconds, processingSeconds: seconds(opened), totalSeconds: seconds(start),
            peakProcessKiB: process.resourceUsage().maxRSS };
        return { job, hash, result, stats, slice, shortBytes };
    } finally {
        await close?.();
    }
}
