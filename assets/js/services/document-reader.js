import { SourceMemory } from '../core/document-memory.js';
import { checkStop, DocumentError } from '../core/document-engine.js';

// Keep the PDF text layer in extraction order, including numeric-only lines and
// repeated text, BEFORE the legacy formula/heading cleanup used by cloud modes.
export function pageText(items) {
    let text = '';
    let previous;
    for (const item of items) {
        if (typeof item.str !== 'string' || (!item.str && !item.hasEOL)) continue;
        const columnGap = Math.max(18, (previous?.height || 0) * 2);
        // pdf.js can express a change of baseline as an empty EOL item at
        // the *next* line's coordinates. Don't insert the same break twice.
        if (item.str && previous && !previous.hasEOL && !text.endsWith('\n')) {
            const a = previous.transform;
            const b = item.transform;
            // A trailing space does not mean the next item is on the same
            // baseline. Merging a footer into a sentence changes its meaning.
            if (a && b && Math.abs(b[5] - a[5]) > Math.max(3, previous.height * 0.6)) text += '\n';
            else if (a && b) {
                const gap = b[4] - (a[4] + previous.width);
                // Keep wide horizontal gaps distinguishable from word spaces.
                // Never reorder cells or infer the contents of a missing cell.
                if (gap > columnGap && previous.str.trim() && item.str.trim()) text += '\t';
                else if (gap > 1 && !/\s$/.test(text) && !/^\s/.test(item.str)) text += ' ';
            }
        }
        // A wide gap is also often represented as a zero-height synthetic
        // space. Its width, not the distance to the next glyph, is the gap.
        const spacer = item.str === ' ' && item.height === 0 && item.width > columnGap;
        text += spacer ? '\t' : item.str;
        if (item.hasEOL) text += '\n';
        previous = item;
    }
    return text;
}

export async function readDocuments(files, { openPdf, yieldFrame, signal, progress, language, perStatement = false, shortBytes = 0 }) {
    const source = new SourceMemory(2800, { perStatement, shortBytes });
    let hasDevanagari = false;
    const snapshot = Array.from(files);
    for (const [index, file] of snapshot.entries()) {
        checkStop(signal);
        const info = { file: index + 1, name: file.name };
        progress(`Opening file ${info.file} of ${snapshot.length}…`);
        await yieldFrame();
        let pdf;
        let closing;
        const close = () => {
            if (pdf && !closing) closing = Promise.resolve().then(() => pdf.destroy()).catch(() => {});
            return closing;
        };
        try {
            checkStop(signal);
            const data = await file.arrayBuffer();
            checkStop(signal);
            pdf = await openPdf(data);
            checkStop(signal);
            if (!Number.isSafeInteger(pdf.numPages) || pdf.numPages < 1) throw new Error('Empty PDF');
        } catch {
            await close();
            checkStop(signal);
            source.addPage({ ...info, page: 0, error: 'Could not open this PDF. Check its password or try a new copy.' });
            continue;
        }
        signal?.addEventListener('abort', close, { once: true });
        try {
            for (let page = 1; page <= pdf.numPages; page++) {
                checkStop(signal);
                progress(`File ${info.file} of ${snapshot.length} · Reading page ${page} of ${pdf.numPages}…`);
                let text;
                let current;
                try {
                    current = await pdf.getPage(page);
                    checkStop(signal);
                    const content = await current.getTextContent({ disableNormalization: true });
                    checkStop(signal);
                    text = pageText(content.items);
                } catch {
                    checkStop(signal);
                    source.addPage({ ...info, page, error: 'This page could not be read.' });
                    await yieldFrame();
                    continue;
                } finally {
                    try { current?.cleanup?.(); } catch { /* Keep readable content. */ }
                }
                hasDevanagari ||= /[\u0900-\u097F]/.test(text);
                source.addPage({ ...info, page, text });
                await yieldFrame();
            }
        } finally {
            signal?.removeEventListener('abort', close);
            await close();
        }
    }
    checkStop(signal);
    // Avoid materializing and counting every letter a second time for the
    // usual English book. Keep the existing mixed-language threshold otherwise.
    if (hasDevanagari && language([...source.pages.values()].map(p => p.text).join('\n')) === 'hi') {
        throw new DocumentError('Hindi documents are not yet supported. Choose an English PDF.');
    }
    return source;
}
