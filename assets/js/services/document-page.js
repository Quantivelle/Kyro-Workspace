import { checkStop, DocumentError } from '../core/document-engine.js';

// Visual reference only. Re-open one selected file on request; never hold a
// PDF worker or a book's worth of bitmaps alongside the model. Render no
// annotation layer, links or PDF actions. Limit the bitmap even on high DPI.
export async function renderDocumentPage({ file, number, openPdf, canvas, signal }) {
    let pdf, page, render, closing;
    const close = () => {
        if (pdf && !closing) closing = Promise.resolve().then(() => pdf.destroy()).catch(() => {});
        return closing;
    };
    const cancel = () => {
        try { render?.cancel(); } catch { /* already finished */ }
        close();
    };
    try {
        checkStop(signal);
        const data = await file.arrayBuffer();
        checkStop(signal);
        pdf = await openPdf(data);
        checkStop(signal);
        signal.addEventListener('abort', cancel, { once: true });
        page = await pdf.getPage(number);
        checkStop(signal);
        const { width, height } = page.getViewport({ scale: 1 });
        if (![width, height].every(size => Number.isFinite(size) && size > 0)) throw new Error();
        const scale = Math.min(1200 / width, 1800 / height, Math.sqrt(1500000 / (width * height)));
        const viewport = page.getViewport({ scale });
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        render = page.render({ canvasContext: canvas.getContext('2d'), viewport, annotationMode: 0 });
        await render.promise;
        checkStop(signal);
    } catch {
        checkStop(signal);
        throw new DocumentError('Could not display this page. Open the original PDF to check it.');
    } finally {
        signal.removeEventListener('abort', cancel);
        try { page?.cleanup(); } catch { /* closed by cancellation */ }
        await close();
    }
}
