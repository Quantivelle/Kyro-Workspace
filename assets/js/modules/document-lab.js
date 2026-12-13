import { DocumentError, DocumentJob, checkStop, documentText, noteScope } from '../core/document-engine.js';
import { SHORT_PASSAGE_BYTES, SourceMemory } from '../core/document-memory.js';
import { topicReading } from '../core/document-passages.js';
import { installedModel, openBrowserModel } from '../services/browser-inference.js';
import { readDocuments } from '../services/document-reader.js';
import { createTextbookPanel } from './textbook-panel.js';

const formats = {
    detailed: 'The model can retry in the source’s own words. Long tables and coded observations can take several passes.',
    concise: 'Up to two writing attempts per passage. Some dense passages may show only measurements and a condition.',
    questions: 'Best for standalone facts. Write a question and answer for each statement. Linked examples stay as notes. This can take much longer.'
};

function exampleBook({ perStatement = false, shortBytes = 0 } = {}) {
    const source = new SourceMemory(2800, { perStatement, shortBytes });
    const pages = [
        'Average speed is defined as distance divided by travel time.\nA car travels 120 km in 2 hours.',
        'In the example on page 1, speed measures how far an object travels per unit of time. Velocity also describes direction.',
        'Correction: On page 1, change 2 hours to 3 hours.'
    ];
    pages.forEach((text, index) => source.addPage({ file: 1, name: 'Motion (sample)', page: index + 1, text }));
    return source;
}

// Keep one block in the DOM even when the output is much larger than a screen.
function renderBlock(host, job, id, section, jump) {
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
    const group = section.label === 'Whole PDF' ? '' : section.label + ' · ';
    add(host, 'p', `${block.name} · ${group}Page ${block.page} · ${id}`, 'eyebrow');
    if (!current) {
        add(host, 'p', 'Pending processing or recheck. Showing the original text.');
        add(host, 'p', block.text, 'text');
        return;
    }
    const body = job.studyText(id);
    const changes = job.knowledge.changes.get(id) || [];
    const cleaned = job.knowledge.base(id) !== block.text;
    const feedback = record.flags.filter(item => item.startsWith('Model review: '));
    if (record.flags.length) {
        const label = job.ai && !record.outside ? (record.notes ? 'AI draft withheld. ' : 'No usable AI notes. ') : '';
        const warnings = record.flags.filter(item => !item.startsWith('Model review: '));
        add(host, 'p', label + (warnings.join(' ') || 'Compare the model feedback with the source.'), 'warning');
    }
    if (job.ai && !job.finished && record.notes && !record.flags.length) add(host, 'p', 'Resume to finish checking this draft.');
    if (record.outside) add(host, 'p', 'This passage does not mention the requested topic.');
    if (body) {
        const label = ['AI notes', noteScope(record)].filter(Boolean).join(' · ');
        add(host, 'p', job.ai ? label : job.focus ? 'Matching sentences' : changes.length ? 'Corrected reading' : 'Source text', 'eyebrow');
        if (record.question) {
            const [question, answer] = body.split('\n');
            add(host, 'p', question, 'question');
            const section = add(host, 'details', '', 'answer');
            const summary = add(section, 'summary', 'Show answer');
            section.addEventListener('toggle', () => { summary.textContent = section.open ? 'Hide answer' : 'Show answer'; });
            add(section, 'p', answer, 'text');
        } else if (record.packedRows) {
            let index = 0;
            for (const part of body.split(/^([A-Z]{32,})$/gm)) {
                if (!part.trim()) continue;
                if (/^[A-Z]{32,}$/.test(part)) {
                    const row = add(host, 'details', '', 'codes');
                    add(row, 'summary', `Coded row ${++index} · ${part.length} letters`);
                    add(row, 'p', part, 'text');
                } else add(host, 'p', part.trim(), 'text');
            }
        } else add(host, 'p', body, 'text');
        if (record.rawRows) add(host, 'p', 'For the raw letter sequences, open Original passage below.', 'hint');
    }
    if (record.speed && !job.ai) add(host, 'p', 'Speed check: ' + record.speed.calculation);
    for (const change of changes.slice(0, 10)) add(host, 'p', `Correction from ${change.source}: ${change.before} → ${change.after}`);
    if (changes.length > 10) add(host, 'p', 'Download the full report for the correction history.');
    if (record.revision > 1) add(host, 'p', 'Revisited after a possible correction.', 'hint');
    if (cleaned) add(host, 'p', 'Page labels or repeated margins are hidden. Compare the original passage below.', 'hint');
    const details = (title, text) => {
        const section = add(host, 'details', '');
        add(section, 'summary', title);
        add(section, 'p', text, 'text');
    };
    if (job.ai && record.speed) details('Speed check from source', record.speed.calculation);
    if (feedback.length) details('Model feedback · check against the passage', feedback.join('\n'));
    const facts = job.knowledge.evidence(id);
    const citations = facts.filter(fact => fact.origin === 'citation');
    const detected = facts.filter(fact => fact.origin === 'source' && topicReading(fact.quote, job.focus));
    const page = sourceId => job.source.blocks.get(sourceId).page;
    for (const definition of record.definitions) {
        details(`Earlier definition: ${definition.term} · Page ${page(definition.id)}`, definition.quote);
        if (definition.condition) details(`Condition · Page ${page(definition.conditionId)}`, definition.condition);
    }
    if (body && citations.length) details(`Quoted from the passage (${citations.length})`, citations.map(f => f.quote).join('\n'));
    if (detected.length) details(`Detected in the source (${detected.length})`, detected.map(f => `${f.topic} · ${f.quote}`).join('\n'));
    if ((job.ai || job.focus) && changes.length) details('Corrected reading', job.knowledge.reading(id));
    if (job.ai || job.focus || changes.length || cleaned || !body) details('Original passage', block.text);
    const links = new Set([...changes.slice(0, 10).map(c => c.source), ...record.related]);
    if (record.conflict && record.conflict !== id) links.add(record.conflict);
    if (links.size) {
        const group = add(host, 'div', 'Related blocks', 'buttons');
        for (const link of links) {
            const target = job.source.blocks.get(link);
            const button = add(group, 'button', `Page ${target.page} · Block ${target.index + 1}`);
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
    const format = get('Format');
    const short = get('Short');
    const index = get('Index');
    const fullReport = get('FullReport');
    const lifetime = new AbortController();
    const listen = (target, event, fn) => target.addEventListener(event, fn, { signal: lifetime.signal });
    let uploads = [];
    let selected = [];
    let example = false;
    let job = null;
    let jobFiles = [];
    let current = 0;
    let running = null;
    let review = [];
    let limited = [];
    let matches = [];
    let activeMs = 0;
    const book = createTextbookPanel({ get, listen, jump, current: () => current, openPdf });

    const staleSelection = () => Boolean(job) && (jobFiles.length !== selected.length ||
        jobFiles.some((file, index) => file !== selected[index]));

    function setup() {
        get('Previous').hidden = !staleSelection();
        get('Selection').textContent = example ? 'Motion · 3 sample pages'
            : selected.length > 1 ? `${selected.length} files selected` : selected[0]?.name || 'No PDFs selected';
        get('TaskWrap').hidden = !ai.checked;
        short.disabled = !ai.checked;
        get('FormatHint').textContent = formats[format.value];
        start.textContent = !ai.checked ? 'Review sources' : format.value === 'questions' ? 'Generate self-checks' : 'Generate local notes';
        start.disabled = !selected.length && !example;
    }

    function jump(position) {
        display(position);
        index.focus();
        index.scrollIntoView({ block: 'nearest' });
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
        const section = book.select(current);
        renderBlock(get('Record'), job, id, section, target => jump(job.ids.indexOf(target)));
    }

    function exportLabel() {
        get('Export').textContent = fullReport.checked ? 'Download report' : job.ai ? 'Download notes' : 'Download text';
    }

    function results() {
        const report = job.report();
        const flagged = new Set(report.review);
        const pages = book.load(job, jobFiles);
        review = [];
        limited = [];
        matches = [];
        job.ids.forEach((id, position) => {
            const entry = job.generation.entries.get(id);
            if (flagged.has(id)) review.push(position);
            if ((entry?.resultsOnly || entry?.rawRows) && job.studyText(id)) limited.push(position);
            if ((job.focus || entry?.definitions.length) && job.studyText(id)) matches.push(position);
        });
        get('Match').textContent = job.focus ? 'Next match' : 'Next linked note';
        get('Match').hidden = !matches.length || report.total < 2;
        get('Flag').hidden = !review.length;
        get('Limited').hidden = !limited.length;
        get('Reader').hidden = !report.total;
        fullReport.checked = fullReport.disabled = !report.ready;
        exportLabel();
        const stats = [job.ai ? 'On-device AI' : 'Source review · No AI',
            `${report.ready}/${report.total} blocks with ${job.ai ? 'notes' : 'text'}`];
        if (job.focus) stats.push(`Topic: “${job.focus}”`, `${report.outside} outside topic`);
        else if (matches.length) stats.push(`${matches.length} using earlier definitions`);
        if (report.pairs) stats.push(`${report.pairs} self-check${report.pairs === 1 ? '' : 's'}`);
        if (report.restated) stats.push(`${report.restated} in source wording`);
        if (report.partial) stats.push(`${report.partial} limited in scope`);
        if (report.pending) stats.push(`${report.pending} pending`);
        if (flagged.size) stats.push(`${flagged.size} flagged`);
        if (report.gaps) stats.push(`${report.gaps} source gap${report.gaps === 1 ? '' : 's'}`);
        if (report.withheld) stats.push(`${report.withheld} draft${report.withheld === 1 ? '' : 's'} withheld`);
        if (!job.finished && !report.pending) stats.push(`${report.checked}/${report.total} readings cross-checked`);
        if (job.ai) stats.push(`${report.passes} local passes`);
        if (pages.unreadable) stats.push(`${pages.unreadable} PDF page${pages.unreadable === 1 ? '' : 's'} without study text`);
        if (pages.layout) stats.push(`${pages.layout} page layout${pages.layout === 1 ? '' : 's'} to check`);
        const seconds = Math.floor(activeMs / 1000);
        stats.push(seconds ? `${Math.floor(seconds / 60)}m ${seconds % 60}s active` : 'Under 1s active');
        get('Stats').textContent = stats.join(' · ');
        const { primary, released, restated } = report.tokens;
        get('Counts').hidden = !primary;
        get('Tokens').textContent = `${primary.toLocaleString()} input · ${released.toLocaleString()} released (${restated.toLocaleString()} match source wording)`;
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
        display(matches.length && !job.studyText(job.ids[current]) ? matches[0] : current);
        if (report.complete && pages.layout) return 'Finished. Use the page guide to check possible text or formula errors in the PDF.';
        if (report.complete) return 'Finished. Check the output against the original PDF.';
        if (job.finished && report.partial && !flagged.size && !report.gaps) {
            return 'Some notes cover only part of a passage. Use Next limited note to compare with the original.';
        }
        if (!report.total) return 'No readable source text. Check the files or try a text PDF.';
        if (job.finished && report.outside === report.total) return 'No passages mention that topic. Try a different phrase or leave the topic blank.';
        if (job.finished && job.ai && !report.ready) return 'No AI notes passed the checks. Review the original passages in the report.';
        if (job.finished && job.ai && pages.noDraft > job.ids.length / 2) {
            return 'Most passages produced no study note. Try a larger installed model or a shorter PDF, or use Source review.';
        }
        return job.finished ? 'Processing finished with items to review.' : 'Paused. Resume to continue from the last completed block.';
    }

    function reset(files = []) {
        if (running) return;
        book.reset();
        activeMs = 0;
        job = null;
        jobFiles = [];
        current = 0;
        review = [];
        limited = [];
        matches = [];
        uploads = files;
        selected = files.slice();
        example = false;
        get('Previous').hidden = true;
        input.value = '';
        get('Task').value = '';
        format.value = 'detailed';
        short.checked = false;
        get('Counts').open = false;
        get('Tokens').textContent = '';
        get('Focus').value = '';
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
        book.closePage();
        if (!job) activeMs = 0;
        const started = performance.now();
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
                const questions = useAI && format.value === 'questions';
                const shortBytes = useAI && short.checked ? SHORT_PASSAGE_BYTES : 0;
                const files = example ? [] : selected.slice();
                const source = example ? exampleBook({ perStatement: questions, shortBytes }) : await readDocuments(files, {
                    openPdf, language, yieldFrame, signal, perStatement: questions, shortBytes,
                    progress(text) {
                        // Rapidly parsed pages should not flood the live region.
                        if (Date.now() - lastPage < 300) return;
                        lastPage = Date.now();
                        announce(text);
                    }
                });
                checkStop(signal);
                job = new DocumentJob(source, { ai: useAI, questions, detailed: format.value === 'detailed', focus: get('Focus').value,
                    task: useAI ? get('Task').value.trim() : '' });
                // Keep the opened files with the job: a later selection must
                // never supply the PDF behind an older set of notes.
                jobFiles = files;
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
            activeMs += performance.now() - started;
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
        book.closePage();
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
    listen(get('Example'), 'click', () => { input.value = ''; selected = []; example = true; setup(); start.focus(); });
    listen(get('Source'), 'change', setup);
    listen(ai, 'change', setup);
    listen(format, 'change', setup);
    listen(start, 'click', run);
    listen(pause, 'click', stop);
    listen(get('Reset'), 'click', () => { reset(uploads); input.focus(); });
    listen(get('Prev'), 'click', () => display(current - 1));
    listen(get('Next'), 'click', () => display(current + 1));
    listen(index, 'change', () => display(Math.trunc(Number(index.value)) - 1));
    const jumpNext = positions => display(positions.find(p => p > current) ?? positions[0]);
    listen(get('Match'), 'click', () => jumpNext(matches));
    listen(get('Flag'), 'click', () => jumpNext(review));
    listen(get('Limited'), 'click', () => jumpNext(limited));
    listen(fullReport, 'change', exportLabel);
    listen(get('Export'), 'click', () => {
        const link = dialog.ownerDocument.createElement('a');
        try {
            const url = URL.createObjectURL(new Blob([...documentText(job, { full: fullReport.checked, summary: true, review: book.review })], { type: 'text/plain;charset=utf-8' }));
            link.href = url;
            link.download = fullReport.checked ? 'kyro-report.txt' : job.ai ? 'kyro-notes.txt' : 'kyro-document.txt';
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
            uploads = files.slice();
            get('Previous').hidden = !staleSelection() && (!job || !uploads.length ||
                (uploads.length === selected.length && uploads.every((file, i) => file === selected[i])));
            if (!job && !running) {
                input.value = '';
                selected = files.slice();
                example = false;
                status.textContent = '';
                setup();
            }
            dialog.showModal();
            if (!get('Previous').hidden) get('Body').scrollTop = 0;
            if (job && !running && get('Results').hidden) {
                const message = results();
                if (!status.textContent) status.textContent = message;
            }
            const ready = await installedModel(modelAPI);
            ai.disabled = !ready;
            get('Capability').textContent = ready
                ? 'Use your installed model. Drafts with unresolved checks stay out of your notes.'
                : 'Requires a browser with an installed LanguageModel. No automatic downloads.';
            if (!job && !running) {
                if (!ready) get('Source').checked = true;
                setup();
            }
        },
        reset,
        destroy() {
            stop();
            book.reset();
            lifetime.abort();
            dialog.remove();
        }
    };
}
