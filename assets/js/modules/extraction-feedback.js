/* ============================================================
   PDF extraction feedback UI

   Framework-free, dependency-injected progress card for local
   pdf.js work. It owns its DOM, heartbeat timer, terminal states,
   and teardown. The legacy bridge is the only application adapter.
   ============================================================ */

function element(doc, tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
}

function clampRatio(value) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : 0;
}

export function createExtractionProgress({
    doc = document,
    title = 'Processing PDF',
    onDestroy = null
} = {}) {
    const body = doc && doc.body;
    if (!body) throw new Error('Extraction progress requires a document body');

    const node = element(doc, 'section', 'extraction-progress');
    node.setAttribute('role', 'region');
    node.setAttribute('aria-label', (title || 'Processing PDF') + ' progress');

    const header = element(doc, 'div', 'extraction-progress__header');
    const orb = element(doc, 'span', 'extraction-progress__orb');
    orb.setAttribute('aria-hidden', 'true');
    orb.innerHTML =
        '<svg class="extraction-progress__spark" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 2.5h5.5L13 6v7.5H4z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M9.5 2.5V6H13M6.5 8.5h4M6.5 11h2.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>' +
        '<svg class="extraction-progress__check" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 8.4l2.4 2.4 5.2-5.4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    const text = element(doc, 'div', 'extraction-progress__text');
    const titleNode = element(doc, 'span', 'extraction-progress__title', title || 'Processing PDF');
    titleNode.title = titleNode.textContent;
    const status = element(doc, 'p', 'extraction-progress__status', 'Starting…');
    status.setAttribute('aria-live', 'polite');
    status.setAttribute('aria-atomic', 'true');
    text.appendChild(titleNode);
    text.appendChild(status);

    const percent = element(doc, 'span', 'extraction-progress__percent', '…');
    percent.setAttribute('aria-hidden', 'true');
    header.appendChild(orb);
    header.appendChild(text);
    header.appendChild(percent);

    const bar = element(doc, 'div', 'extraction-progress__bar');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'PDF extraction progress');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    const fill = element(doc, 'span', 'extraction-progress__fill');
    fill.setAttribute('aria-hidden', 'true');
    const activity = element(doc, 'span', 'extraction-progress__activity');
    activity.setAttribute('aria-hidden', 'true');
    bar.appendChild(fill);
    bar.appendChild(activity);

    const detail = element(doc, 'p', 'extraction-progress__detail', 'Preparing the local PDF reader');
    const local = element(doc, 'div', 'extraction-progress__local');
    local.innerHTML = '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.5" stroke="currentColor" stroke-width="1.3"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';
    local.appendChild(element(doc, 'span', null, 'Processed on your device'));

    node.appendChild(header);
    node.appendChild(bar);
    node.appendChild(detail);
    node.appendChild(local);

    const state = {
        maxRatio: 0,
        indeterminate: true,
        finished: false,
        failed: false,
        destroyed: false,
        stageMessage: 'Starting…',
        heartbeat: 0,
        activeSince: Date.now()
    };

    let intervalId = null;
    let removeTimer = null;

    function setStatus(message) {
        const next = String(message || '').trim();
        if (!next || status.textContent === next) return;
        status.textContent = next;
    }

    function paint() {
        const ratio = state.finished ? 1 : (state.indeterminate ? 0 : state.maxRatio);
        fill.style.transform = 'scaleX(' + ratio.toFixed(4) + ')';
        percent.textContent = state.failed ? '—' : (state.indeterminate ? '…' : Math.round(ratio * 100) + '%');
        node.classList.toggle('indeterminate', state.indeterminate);
        if (state.indeterminate || state.failed) {
            bar.removeAttribute('aria-valuenow');
            bar.setAttribute('aria-valuetext', status.textContent);
        } else {
            bar.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
            bar.setAttribute('aria-valuetext', status.textContent + ' ' + Math.round(ratio * 100) + ' percent');
        }
    }

    function stage(message, nextDetail) {
        if (state.finished || state.failed || state.destroyed) return;
        // Before the first completed page the total is unknown. Once real progress
        // exists, stage changes must preserve it instead of resetting the bar to zero.
        state.indeterminate = state.maxRatio === 0;
        state.stageMessage = String(message || 'Working…').trim() || 'Working…';
        state.activeSince = Date.now();
        state.heartbeat = 0;
        setStatus(state.stageMessage);
        if (nextDetail) detail.textContent = String(nextDetail);
        paint();
    }

    function progress(ratio, nextDetail) {
        if (state.finished || state.failed || state.destroyed) return;
        state.indeterminate = false;
        state.maxRatio = Math.max(state.maxRatio, Math.min(0.99, clampRatio(ratio)));
        state.activeSince = Date.now();
        if (state.heartbeat) setStatus(state.stageMessage);
        state.heartbeat = 0;
        if (nextDetail) detail.textContent = String(nextDetail);
        paint();
    }

    function complete(message) {
        if (state.failed || state.finished || state.destroyed) return;
        state.finished = true;
        state.indeterminate = false;
        state.maxRatio = 1;
        node.classList.add('done');
        setStatus(message || 'Extraction complete');
        paint();
        if (removeTimer) clearTimeout(removeTimer);
        removeTimer = setTimeout(destroy, 1000);
    }

    function fail(message) {
        if (state.finished || state.failed || state.destroyed) return;
        state.failed = true;
        state.indeterminate = false;
        node.classList.add('error');
        setStatus(message || 'Extraction could not be completed.');
        paint();
        if (removeTimer) clearTimeout(removeTimer);
        removeTimer = setTimeout(destroy, 3200);
    }

    function tick() {
        if (state.destroyed || state.finished || state.failed) return;
        const elapsed = Date.now() - state.activeSince;
        if (elapsed >= 12000 && state.heartbeat < 2) {
            state.heartbeat = 2;
            setStatus('Still processing — long PDFs can take a while on slower devices.');
        } else if (elapsed >= 6000 && state.heartbeat < 1) {
            state.heartbeat = 1;
            setStatus('Still working — your PDF is being read locally.');
        }
    }

    function destroy() {
        if (state.destroyed) return;
        state.destroyed = true;
        if (intervalId) clearInterval(intervalId);
        if (removeTimer) clearTimeout(removeTimer);
        intervalId = null;
        removeTimer = null;
        if (node.parentNode) node.parentNode.removeChild(node);
        if (body.classList) body.classList.remove('extraction-open');
        if (typeof onDestroy === 'function') {
            try { onDestroy(); } catch (error) {}
        }
    }

    body.appendChild(node);
    body.classList.add('extraction-open');
    void node.offsetHeight;
    node.classList.add('s');
    paint();
    intervalId = setInterval(tick, 1000);

    return Object.freeze({
        node,
        stage,
        progress,
        complete,
        fail,
        destroy
    });
}
