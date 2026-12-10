/* ============================================================
   Generation feedback UI

   Framework-free, dependency-injected controllers for the two
   loading surfaces used by app.html:
   - a stable, accessible progress card with Stop support
   - a lightweight first-response skeleton

   The module has no application-global, storage, network, or
   framework dependencies. The legacy bridge is the only adapter.
   ============================================================ */

export const STEP_MESSAGES = Object.freeze({
    'Understanding content': 'Reading and understanding your document…',
    'Building topic map': 'Mapping the important topics and connections…',
    'Generating content': 'Writing your study material…',
    'AI self-review': 'Checking accuracy and completeness…',
    'Fixing issues': 'Improving sections that need attention…',
    'Rechecking fixes': 'Rechecking the revised study material…',
    'Validating output': 'Validating the structure and answers…',
    'Creating final output': 'Preparing the final result…',
    'Polishing output': 'Polishing clarity and formatting…',
    'Finalizing output': 'Finishing your study material…'
});

const ICONS = Object.freeze({
    idle: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="8" cy="8" r="5"/></svg>',
    pending: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.42" aria-hidden="true"><circle cx="8" cy="8" r="5"/></svg>',
    active: '<svg viewBox="0 0 16 16" fill="none" class="asp" aria-hidden="true"><circle cx="8" cy="8" r="5.2" stroke="var(--tx1)" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="9 32.7"/></svg>',
    done: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="#047857"/><path d="M4.7 8.3l2.2 2.2 4.4-4.6" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    error: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="#dc2626"/><path d="M8 4.5v4.2M8 11.2v.1" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>'
});

function element(doc, tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
}

function clock(milliseconds) {
    const seconds = Math.max(0, Math.round(milliseconds / 1000));
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function friendlyLabel(label) {
    return STEP_MESSAGES[label] || ('Working on ' + label + '…');
}

export function createGenerationSkeleton(doc = document) {
    const root = element(doc, 'div', 'generation-skeleton');
    root.setAttribute('role', 'status');
    root.setAttribute('aria-label', 'Waiting for the first AI response');
    root.setAttribute('aria-live', 'off');

    const sizes = [
        'generation-skeleton__line--heading',
        'generation-skeleton__line--full',
        'generation-skeleton__line--full',
        'generation-skeleton__line--short',
        'generation-skeleton__line--block',
        'generation-skeleton__line--full',
        'generation-skeleton__line--medium'
    ];
    for (const size of sizes) {
        const line = element(doc, 'span', 'generation-skeleton__line ' + size);
        line.setAttribute('aria-hidden', 'true');
        root.appendChild(line);
    }
    return root;
}

export function createProgressController({
    doc = document,
    title = 'Working',
    steps = [],
    onCancel = null,
    onCollapse = null,
    onDestroy = null
} = {}) {
    const body = doc && doc.body;
    if (!body) throw new Error('Generation progress requires a document body');

    const node = element(doc, 'div', 'status-panel');
    node.setAttribute('role', 'group');
    node.setAttribute('aria-label', (title || 'Working') + ' progress');

    const header = element(doc, 'div', 'sp-hd');
    header.setAttribute('role', 'button');
    header.setAttribute('tabindex', '0');
    header.setAttribute('aria-expanded', 'true');
    header.setAttribute('aria-label', 'Show or hide progress details');

    const orb = element(doc, 'span', 'sp-orb');
    orb.innerHTML =
        '<svg class="sp-spark" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.4l1.35 4.05 4.05 1.35-4.05 1.35L8 12.2 6.65 8.15 2.6 6.8l4.05-1.35z" fill="#fff" opacity="0.94"/></svg>' +
        '<svg class="sp-check" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 8.4l2.4 2.4 5.2-5.4" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    const headerText = element(doc, 'span', 'sp-htxt');
    const titleNode = element(doc, 'span', 'sp-title', title || 'Working');
    titleNode.title = titleNode.textContent;
    const sub = element(doc, 'span', 'sp-sub', 'Starting…');
    sub.setAttribute('aria-live', 'polite');
    sub.setAttribute('aria-atomic', 'true');
    headerText.appendChild(titleNode);
    headerText.appendChild(sub);

    const meta = element(doc, 'span', 'sp-meta');
    const percent = element(doc, 'span', 'sp-pct', '0%');
    percent.setAttribute('aria-hidden', 'true');
    const chevron = element(doc, 'span', 'sp-chev');
    chevron.innerHTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 10l4-4 4 4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    meta.appendChild(percent);
    meta.appendChild(chevron);
    header.appendChild(orb);
    header.appendChild(headerText);
    header.appendChild(meta);

    const bar = element(doc, 'div', 'sp-bar');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', (title || 'Working') + ' progress');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    const fill = element(doc, 'span', 'sp-fill');
    fill.setAttribute('aria-hidden', 'true');
    const activity = element(doc, 'span', 'sp-activity');
    activity.setAttribute('aria-hidden', 'true');
    bar.appendChild(fill);
    bar.appendChild(activity);

    const list = element(doc, 'div', 'sp-list');
    list.setAttribute('role', 'list');

    const footer = element(doc, 'div', 'sp-ft');
    const footerMeta = element(doc, 'span', 'sp-ft-meta');
    const count = element(doc, 'span', 'sp-count', 'Starting');
    const time = element(doc, 'span', 'sp-time', '0:00');
    time.setAttribute('aria-hidden', 'true');
    footerMeta.appendChild(count);
    footerMeta.appendChild(time);
    footer.appendChild(footerMeta);

    const cancelButton = element(doc, 'button', 'sp-cancel', 'Stop');
    cancelButton.type = 'button';
    cancelButton.setAttribute('aria-label', 'Stop generation');
    cancelButton.hidden = typeof onCancel !== 'function';
    footer.appendChild(cancelButton);

    node.appendChild(header);
    node.appendChild(bar);
    node.appendChild(list);
    node.appendChild(footer);

    const state = {
        rows: Object.create(null),
        order: [],
        done: new Set(),
        total: 0,
        start: Date.now(),
        activeSince: Date.now(),
        activeLabel: null,
        heartbeat: 0,
        finished: false,
        failed: false,
        destroyed: false,
        maxProgress: 0,
        fill,
        percent,
        list,
        sub,
        count,
        time,
        cancelButton,
        orb
    };
    node._sp = state;

    let intervalId = null;
    let removeTimer = null;

    function activeStep() {
        for (let i = state.order.length - 1; i >= 0; i--) {
            const row = state.rows[state.order[i]];
            if (row && row.state === 'active') return row;
        }
        return null;
    }

    function paint() {
        const active = !!activeStep();
        const completed = state.done.size + (active && !state.finished ? 1 : 0);
        let progress = state.finished ? 1 : (state.total ? Math.min(1, completed / state.total) : 0);
        if (!state.finished && progress >= 1) progress = 0.99;
        if (progress > state.maxProgress) state.maxProgress = progress;
        progress = state.maxProgress;

        state.count.textContent = state.total
            ? state.done.size + ' / ' + state.total + (state.total === 1 ? ' step' : ' steps')
            : 'Starting';
        state.percent.textContent = state.failed ? '—' : Math.round(progress * 100) + '%';
        state.fill.style.transform = 'scaleX(' + progress.toFixed(4) + ')';
        if (state.failed) {
            bar.removeAttribute('aria-valuenow');
            bar.setAttribute('aria-valuetext', state.sub.textContent);
        } else {
            bar.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
            bar.setAttribute('aria-valuetext', state.sub.textContent + ' ' + Math.round(progress * 100) + ' percent');
        }
    }

    function renderRow(row, nextState) {
        if (row.state === nextState) return;
        row.state = nextState;
        row.node.className = 'sp-step ' + nextState;
        row.dot.innerHTML = ICONS[nextState] || ICONS.idle;
    }

    function addRow(label) {
        if (state.rows[label]) return state.rows[label];
        const rowNode = element(doc, 'div', 'sp-step');
        rowNode.setAttribute('role', 'listitem');
        const dot = element(doc, 'span', 'sp-dot');
        dot.innerHTML = ICONS.pending;
        const text = element(doc, 'span', 'sp-step-text', label);
        rowNode.appendChild(dot);
        rowNode.appendChild(text);
        list.appendChild(rowNode);
        const row = { label, node: rowNode, dot, state: 'pending' };
        state.rows[label] = row;
        state.order.push(label);
        state.total++;
        return row;
    }

    function setMessage(message, resetHeartbeat = true) {
        const text = String(message || '').trim();
        if (!text) return;
        state.sub.textContent = text;
        if (resetHeartbeat) {
            state.activeSince = Date.now();
            state.heartbeat = 0;
        }
    }

    function syncActiveMessage() {
        const row = activeStep();
        const label = row ? row.label : null;
        if (label === state.activeLabel) return;
        state.activeLabel = label;
        state.activeSince = Date.now();
        state.heartbeat = 0;
        if (label) setMessage(friendlyLabel(label));
    }

    function step(label, nextState) {
        if (state.finished || state.failed || node.classList.contains('stopping')) return;
        const cleanLabel = String(label == null ? '' : label).trim();
        if (!cleanLabel) return;
        const allowed = nextState === 'done' || nextState === 'active' || nextState === 'pending' ? nextState : 'idle';
        const row = addRow(cleanLabel);
        if (row.state === 'done' && allowed !== 'done') return;
        renderRow(row, allowed);
        if (allowed === 'done') state.done.add(cleanLabel);
        syncActiveMessage();
        if (allowed === 'active') {
            state.activeSince = Date.now();
            state.heartbeat = 0;
            setMessage(friendlyLabel(cleanLabel));
            const listHeight = list.clientHeight;
            if (row.node.offsetTop + row.node.offsetHeight > list.scrollTop + listHeight) {
                list.scrollTop = row.node.offsetTop + row.node.offsetHeight - listHeight;
            }
        }
        paint();
    }

    function message(text) {
        if (state.finished || state.failed || node.classList.contains('stopping')) return;
        setMessage(text);
    }

    function streaming() {
        if (state.finished || state.failed || node.classList.contains('stopping')) return;
        state.activeSince = Date.now();
        state.heartbeat = 0;
        const message = 'Streaming your study material…';
        if (state.sub.textContent !== message) state.sub.textContent = message;
    }

    function stopping() {
        if (state.finished || state.failed || node.classList.contains('stopping')) return;
        node.classList.add('stopping');
        cancelButton.disabled = true;
        setMessage('Stopping generation…');
    }

    function complete() {
        if (state.failed || state.destroyed) return;
        if (node.classList.contains('stopping')) { destroy(); return; }
        if (state.finished) return;
        state.finished = true;
        for (const label of state.order) {
            const row = state.rows[label];
            renderRow(row, 'done');
            state.done.add(label);
        }
        state.activeLabel = null;
        node.classList.add('done');
        state.sub.textContent = 'Complete';
        cancelButton.hidden = true;
        paint();
        if (removeTimer) clearTimeout(removeTimer);
        removeTimer = setTimeout(destroy, 900);
    }

    function fail(errorMessage) {
        if (state.finished || state.destroyed) return;
        state.failed = true;
        node.classList.add('error');
        state.orb.innerHTML = ICONS.error;
        state.sub.textContent = String(errorMessage || 'Generation could not be completed.');
        cancelButton.hidden = true;
        paint();
        if (removeTimer) clearTimeout(removeTimer);
        removeTimer = setTimeout(destroy, 2600);
    }

    function setCollapsed(collapsed) {
        const next = !!collapsed;
        node.classList.toggle('min', next);
        header.setAttribute('aria-expanded', next ? 'false' : 'true');
        if (typeof onCollapse === 'function') {
            try { onCollapse(next); } catch (error) {}
        }
    }

    function toggleCollapsed() {
        setCollapsed(!node.classList.contains('min'));
    }

    function destroy() {
        if (state.destroyed) return;
        state.destroyed = true;
        if (intervalId) clearInterval(intervalId);
        if (removeTimer) clearTimeout(removeTimer);
        intervalId = null;
        removeTimer = null;
        if (node.parentNode) node.parentNode.removeChild(node);
        if (body.classList) body.classList.remove('sp-open');
        if (typeof onDestroy === 'function') {
            try { onDestroy(); } catch (error) {}
        }
    }

    function hide(immediate) {
        if (immediate || state.failed || state.finished) destroy();
        else complete();
    }

    function tick() {
        if (state.destroyed) return;
        state.time.textContent = clock(Date.now() - state.start);
        if (state.finished || state.failed || !activeStep()) return;
        const elapsed = Date.now() - state.activeSince;
        if (elapsed >= 12000 && state.heartbeat < 2) {
            state.heartbeat = 2;
            setMessage('Still working — you can stop this generation anytime.', false);
        } else if (elapsed >= 5000 && state.heartbeat < 1) {
            state.heartbeat = 1;
            setMessage('Still working — this step can take a moment on long documents.', false);
        }
    }

    header.addEventListener('click', toggleCollapsed);
    header.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
            event.preventDefault();
            toggleCollapsed();
        } else if (event.key === 'Escape' && !node.classList.contains('min')) {
            event.preventDefault();
            toggleCollapsed();
        }
    });
    cancelButton.addEventListener('click', () => {
        if (cancelButton.disabled || state.finished || state.failed || node.classList.contains('stopping')) return;
        stopping();
        if (typeof onCancel === 'function') {
            try { onCancel(); } catch (error) {}
        }
    });

    for (const label of steps) {
        if (label) addRow(String(label));
    }
    paint();

    body.appendChild(node);
    body.classList.add('sp-open');
    void node.offsetHeight;
    node.classList.add('s');
    intervalId = setInterval(tick, 500);

    return Object.freeze({
        node,
        step,
        message,
        streaming,
        stopping,
        complete,
        fail,
        setCollapsed,
        hide,
        destroy
    });
}
