import { DocumentError, DocumentJob, checkStop, documentText } from '../core/document-engine.js';
import { SourceMemory } from '../core/document-memory.js';
import { installedModel, openBrowserModel } from '../services/browser-inference.js';
import { readDocuments } from '../services/document-reader.js';

function exampleBook() {
    const source = new SourceMemory();
    const pages = [
        'Average speed is defined as distance divided by travel time.\nA car travels 120 km in 2 hours.',
        'Speed measures how far an object travels per unit of time. Velocity also describes direction.',
        'Correction: On page 1, change 2 hours to 3 hours.'
    ];
    pages.forEach((text, index) => source.addPage({ file: 1, name: 'Motion (sample)', page: index + 1, text }));
    return source;
}

// Keep one block in the DOM even when the output is much larger than a screen.
function renderBlock(host, job, id, jump) {
    host.replaceChildren();
    const add = (parent, tag, text, cls) => {
        const node = host.ownerDocument.createElement(tag);
        node.textContent = text;
        if (cls) node.className = 'doc-lab__' + cls;
        parent.append(node);
        return node;
    };
    const block = job.source.blocks.get(id);
    const record = job.generation.entries.get(id);
    const current = record && !job.generation.stale.has(id);
    add(host, 'p', `${block.name} · Page ${block.page} · ${id}`, 'eyebrow');
    if (!current) add(host, 'p', 'Pending processing or recheck. Showing the original text.');
    const body = current && record.notes;
    if (current && !body) add(host, 'p', 'No usable model output. Showing the original text.', 'warning');
    add(host, 'p', body || block.text, 'text');
    if (!current) return;
    if (record.speed) add(host, 'p', 'Speed check: ' + record.speed.calculation);
    const changes = job.knowledge.changes.get(id) || [];
    for (const change of changes.slice(0, 10)) add(host, 'p', `Correction from ${change.source}: ${change.before} → ${change.after}`);
    if (changes.length > 10) add(host, 'p', 'Download the text for the full correction history.');
    if (record.revision > 1) add(host, 'p', 'Revisited after a possible correction.', 'hint');
    if (record.flags.length) add(host, 'p', 'Review: ' + record.flags.join(' '), 'warning');
    const facts = job.knowledge.evidence(id);
    if (facts.length) {
        const evidence = add(host, 'details', '');
        add(evidence, 'summary', `${changes.length ? 'Corrected evidence' : 'Source evidence'} (${facts.length})`);
        add(evidence, 'p', facts.map(fact => {
            const label = fact.origin === 'citation' ? 'Model citation · ' : 'Detected · ';
            return `${job.ai ? label : ''}${fact.topic} · ${fact.quote}`;
        }).join('\n'), 'text');
    }
    if (job.ai && changes.length) {
        const adjusted = add(host, 'details', '');
        add(adjusted, 'summary', 'Corrected reading');
        add(adjusted, 'p', job.knowledge.reading(id), 'text');
    }
    if (body && (job.ai || changes.length)) {
        const original = add(host, 'details', '');
        add(original, 'summary', 'Original passage');
        add(original, 'p', block.text, 'text');
    }
    const links = new Set([...changes.slice(0, 10).map(c => c.source), ...record.links]);
    if (record.conflict && record.conflict !== id) links.add(record.conflict);
    if (links.size) {
        const group = add(host, 'div', 'Related blocks', 'buttons');
        for (const link of links) {
            const button = add(group, 'button', link);
            button.type = 'button';
            button.addEventListener('click', () => jump(link));
        }
    }
}

export function createDocumentLab({ dialog, modelAPI, acquire, release, openPdf, language, yieldFrame }) {
    const get = name => dialog.querySelector('#lab' + name);
    const start = get('Start');
    const pause = get('Pause');
    const status = get('Status');
    const progress = get('Progress');
    const input = get('Files');
    const ai = get('AI');
    const index = get('Index');
    const lifetime = new AbortController();
    const listen = (target, event, fn) => target.addEventListener(event, fn, { signal: lifetime.signal });
    let selected = [];
    let example = false;
    let job = null;
    let current = 0;
    let running = null;
    let review = [];

    function setup() {
        get('Selection').textContent = example ? 'Motion · 3 sample pages'
            : selected.length > 1 ? `${selected.length} files selected` : selected[0]?.name || 'No PDFs selected';
        get('TaskWrap').hidden = !ai.checked;
        start.textContent = ai.checked ? 'Generate local notes' : 'Review sources';
        start.disabled = !selected.length && !example;
    }

    function display(position) {
        if (!job?.ids.length) return;
        const active = dialog.ownerDocument.activeElement;
        current = Math.max(0, Math.min(job.ids.length - 1, position));
        index.value = current + 1;
        index.max = job.ids.length;
        get('Of').textContent = `of ${job.ids.length}`;
        get('Prev').disabled = current === 0;
        get('Next').disabled = current === job.ids.length - 1;
        const id = job.ids[current];
        const block = job.source.blocks.get(id);
        get('Position').textContent = `Block ${current + 1} of ${job.ids.length}, ${block.name}, page ${block.page}`;
        if (active?.disabled && (active === get('Prev') || active === get('Next'))) index.focus();
        renderBlock(get('Record'), job, id, target => {
            display(job.ids.indexOf(target));
            index.focus();
            index.scrollIntoView({ block: 'nearest' });
        });
    }

    function results() {
        const report = job.report();
        const flagged = new Set(report.review);
        review = [];
        job.ids.forEach((id, position) => { if (flagged.has(id)) review.push(position); });
        get('Flag').hidden = !review.length;
        get('Reader').hidden = !report.total;
        const stats = [job.ai ? 'On-device AI' : 'Source review · No AI',
            `${report.written}/${report.total} blocks with output`, `${report.pending} pending`,
            `${review.length} flagged`, `${report.gaps} source gaps`];
        if (!job.finished && !report.pending) stats.push(`${report.checked}/${report.total} readings cross-checked`);
        if (job.ai) stats.push(`${report.passes} local passes`, `peak measured prompt + reply: ${report.peak} tokens`);
        get('Stats').textContent = stats.join(' · ');
        const gaps = get('Gaps');
        gaps.replaceChildren();
        if (report.gaps) {
            const list = dialog.ownerDocument.createElement('details');
            list.className = 'doc-lab__warning';
            const header = dialog.ownerDocument.createElement('summary');
            header.textContent = 'Unreadable pages or files';
            list.append(header);
            for (const gap of job.source.gaps.slice(0, 20)) {
                const p = dialog.ownerDocument.createElement('p');
                p.textContent = `${gap.name}${gap.page ? ` · Page ${gap.page}` : ''}: ${gap.problem}`;
                list.append(p);
            }
            if (report.gaps > 20) list.append('Download the text for the full list.');
            gaps.append(list);
        }
        get('Privacy').hidden = true;
        get('Results').hidden = false;
        display(current);
        if (report.complete) return 'Finished. Check the output against the original PDF.';
        if (!report.total) return 'No readable source text. Check the files or try a text PDF.';
        return job.finished ? 'Processing finished with items to review.' : 'Paused. Resume to continue from the last completed block.';
    }

    function reset() {
        if (running) return;
        job = null;
        current = 0;
        review = [];
        selected = [];
        example = false;
        input.value = '';
        get('Task').value = '';
        if (ai.disabled) get('Source').checked = true;
        get('Setup').hidden = get('Privacy').hidden = false;
        get('Results').hidden = true;
        get('Record').replaceChildren();
        get('Gaps').replaceChildren();
        get('Stats').textContent = '';
        get('Position').textContent = '';
        get('Reset').hidden = get('Export').hidden = true;
        start.hidden = false;
        status.textContent = '';
        setup();
    }

    async function run() {
        if (running || (!job && !example && !selected.length) || !acquire()) return;
        running = new AbortController();
        const { signal } = running;
        let runtime;
        let heartbeat;
        let failure = '';
        const announce = text => {
            clearTimeout(heartbeat);
            status.textContent = text;
            heartbeat = setTimeout(() => {
                if (!signal.aborted) status.textContent = `${text} Still working on this device.`;
            }, 10000);
        };
        const useAI = job ? job.ai : ai.checked;
        try {
            get('Setup').hidden = get('Results').hidden = true;
            get('Privacy').hidden = false;
            get('Reset').hidden = get('Export').hidden = start.hidden = true;
            pause.hidden = progress.hidden = false;
            pause.disabled = false;
            pause.textContent = 'Stop';
            pause.focus();
            progress.removeAttribute('value');
            get('Body').scrollTop = 0;
            announce(useAI ? 'Opening the installed model…' : 'Preparing source text…');
            if (useAI) runtime = await openBrowserModel(modelAPI, signal);
            if (!job) {
                let lastPage = 0;
                const source = example ? exampleBook() : await readDocuments(selected, {
                    openPdf, language, yieldFrame, signal,
                    progress(text) {
                        // Rapidly parsed pages should not flood the live region.
                        if (Date.now() - lastPage < 300) return;
                        lastPage = Date.now();
                        announce(text);
                    }
                });
                checkStop(signal);
                job = new DocumentJob(source, { ai: useAI, task: useAI ? get('Task').value.trim() : '' });
            }
            pause.textContent = 'Pause';
            progress.max = job.ids.length + 1;
            let painted = 0;
            await job.run({ runtime, signal, yieldFrame, onProgress: ({ id, total, completed, revisiting, stale, checking, checked }) => {
                if (Date.now() - painted < 200) return;
                painted = Date.now();
                progress.value = completed + (checking ? checked / total : 0);
                if (checking) announce(`Checking for conflicting statements · ${checked} of ${total}…`);
                else if (revisiting) announce(`Rechecking ${id} · ${stale} remaining…`);
                else announce(`${useAI ? 'Writing and checking' : 'Reviewing'} ${id} · ${completed} of ${total} blocks processed…`);
            } });
        } catch (error) {
            if (!signal.aborted) failure = error instanceof DocumentError ? error.message
                : 'Processing interrupted. Check the PDF and available device memory, then try again.';
            else if (!job) failure = 'Stopped before processing. Your selection is still available.';
        } finally {
            clearTimeout(heartbeat);
            try { runtime?.close(); } finally { release(); }
            running = null;
            pause.hidden = progress.hidden = true;
            start.hidden = Boolean(job?.finished);
            get('Reset').hidden = get('Export').hidden = !job;
            if (job) {
                start.textContent = 'Resume';
                const message = dialog.open ? results() : '';
                status.textContent = failure || message;
            } else {
                get('Setup').hidden = false;
                setup();
                status.textContent = failure;
            }
            if (dialog.open) (start.hidden ? get('Export') : start).focus({ preventScroll: true });
        }
    }

    function stop() {
        if (running) {
            pause.disabled = true;
            status.textContent = 'Stopping…';
            running.abort();
        }
    }

    listen(input, 'change', () => {
        if (!input.files.length) return;
        selected = [...input.files];
        example = false;
        setup();
    });
    listen(get('Example'), 'click', () => { input.value = ''; example = true; setup(); start.focus(); });
    listen(get('Source'), 'change', setup);
    listen(ai, 'change', setup);
    listen(start, 'click', run);
    listen(pause, 'click', stop);
    listen(get('Reset'), 'click', () => { reset(); input.focus(); });
    listen(get('Prev'), 'click', () => display(current - 1));
    listen(get('Next'), 'click', () => display(current + 1));
    listen(index, 'change', () => display(Math.trunc(Number(index.value)) - 1));
    listen(get('Flag'), 'click', () => {
        display(review.find(position => position > current) ?? review[0]);
    });
    listen(get('Export'), 'click', () => {
        const link = dialog.ownerDocument.createElement('a');
        try {
            const url = URL.createObjectURL(new Blob([...documentText(job)], { type: 'text/plain;charset=utf-8' }));
            link.href = url;
            link.download = 'kyro-document.txt';
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch { status.textContent = 'Could not export. Free up device memory and try again.'; }
    });
    listen(get('Close'), 'click', () => { stop(); dialog.close(); });
    listen(dialog, 'cancel', stop);
    listen(dialog, 'close', stop);
    listen(dialog, 'keydown', event => event.stopPropagation());

    return {
        async open(files) {
            if (!job && !running) {
                input.value = '';
                selected = files.slice();
                example = false;
                status.textContent = '';
                setup();
            }
            dialog.showModal();
            if (job && !running && get('Results').hidden) {
                const message = results();
                if (!status.textContent) status.textContent = message;
            }
            const ready = await installedModel(modelAPI);
            ai.disabled = !ready;
            get('Capability').textContent = ready
                ? 'Use your installed browser model. Multiple local passes may take a while.'
                : 'Requires a browser with an installed LanguageModel. No automatic downloads.';
            if (!job && !running) {
                if (!ready) get('Source').checked = true;
                setup();
            }
        },
        reset,
        destroy() {
            stop();
            lifetime.abort();
            dialog.remove();
        }
    };
}
