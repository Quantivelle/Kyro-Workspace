// Run with: node --test tests/*.cjs
//
// Exercises the shipped extraction feedback module through a data URL with a small
// DOM fake, matching the generation-feedback test approach.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const moduleSource = fs.readFileSync('assets/js/modules/extraction-feedback.js', 'utf8');
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(moduleSource).toString('base64');
const feedbackModule = import(moduleUrl);

class ClassList {
    constructor() { this.values = new Set(); }
    add(...names) { names.forEach(name => this.values.add(name)); }
    remove(...names) { names.forEach(name => this.values.delete(name)); }
    contains(name) { return this.values.has(name); }
    toggle(name, force) {
        const on = force === undefined ? !this.contains(name) : !!force;
        if (on) this.values.add(name); else this.values.delete(name);
        return on;
    }
}

class FakeNode {
    constructor(tagName, doc) {
        this.tagName = String(tagName).toUpperCase();
        this.doc = doc;
        this.children = [];
        this.parentNode = null;
        this.className = '';
        this.classList = new ClassList();
        this.style = {};
        this.attributes = Object.create(null);
        this.textContent = '';
        this.innerHTML = '';
        this.hidden = false;
        this.offsetHeight = 24;
    }
    appendChild(child) {
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = this;
        this.children.push(child);
        return child;
    }
    removeChild(child) {
        const index = this.children.indexOf(child);
        if (index >= 0) this.children.splice(index, 1);
        child.parentNode = null;
        return child;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    removeAttribute(name) { delete this.attributes[name]; }
}

function fakeDocument() {
    const doc = {
        body: new FakeNode('body', null),
        createElement(tag) { return new FakeNode(tag, doc); }
    };
    doc.body.doc = doc;
    return doc;
}

function find(node, predicate) {
    if (predicate(node)) return node;
    for (const child of node.children) {
        const found = find(child, predicate);
        if (found) return found;
    }
    return null;
}

function text(node) { return node ? node.textContent : ''; }

test('extraction card starts with honest indeterminate, accessible progress', async t => {
    const { createExtractionProgress } = await feedbackModule;
    const doc = fakeDocument();
    const progress = createExtractionProgress({ doc, title: 'Processing 2 PDFs' });
    t.after(() => progress.destroy());

    assert.equal(progress.node.tagName, 'SECTION');
    assert.equal(progress.node.attributes.role, 'region');
    assert.equal(progress.node.attributes['aria-label'], 'Processing 2 PDFs progress');
    assert.ok(doc.body.classList.contains('extraction-open'));
    assert.match(fs.readFileSync('app.html', 'utf8'), /body\.extraction-open \.extraction-inline \{ display:none; \}/,
      'the card and inline fallback must not duplicate the live region');
    const status = find(progress.node, node => node.className === 'extraction-progress__status');
    const percent = find(progress.node, node => node.className === 'extraction-progress__percent');
    const bar = find(progress.node, node => node.className === 'extraction-progress__bar');
    const activity = find(progress.node, node => node.className === 'extraction-progress__activity');
    assert.equal(status.attributes['aria-live'], 'polite');
    assert.equal(status.attributes['aria-atomic'], 'true');
    assert.equal(text(percent), '…');
    assert.equal(percent.attributes['aria-hidden'], 'true');
    assert.equal(bar.attributes.role, 'progressbar');
    assert.equal(bar.attributes['aria-valuemin'], '0');
    assert.equal(bar.attributes['aria-valuemax'], '100');
    assert.equal(bar.attributes['aria-valuenow'], undefined);
    assert.equal(activity.attributes['aria-hidden'], 'true');
    const local = find(progress.node, node => node.className === 'extraction-progress__local');
    assert.ok(local.children.some(child => child.textContent === 'Processed on your device'));
});

test('page progress is monotonic, idempotent, and stage changes never reset it', async t => {
    const { createExtractionProgress } = await feedbackModule;
    const progress = createExtractionProgress({ doc: fakeDocument() });
    t.after(() => progress.destroy());
    const percent = find(progress.node, node => node.className === 'extraction-progress__percent');
    const bar = find(progress.node, node => node.className === 'extraction-progress__bar');
    const detail = find(progress.node, node => node.className === 'extraction-progress__detail');
    const status = find(progress.node, node => node.className === 'extraction-progress__status');

    progress.stage('Opening file 1 of 2…', 'first.pdf');
    assert.equal(text(percent), '…');
    progress.progress(0.25, 'File 1 of 2 · Page 5 of 10');
    assert.equal(text(percent), '25%');
    assert.equal(bar.attributes['aria-valuenow'], '25');
    assert.equal(text(detail), 'File 1 of 2 · Page 5 of 10');
    progress.progress(0.1, 'late update');
    assert.equal(text(percent), '25%', 'progress must never move backward');
    progress.progress(0.25, 'duplicate update');
    assert.equal(text(percent), '25%', 'duplicate completion must be idempotent');
    progress.stage('Opening file 2 of 2…', 'second.pdf');
    assert.equal(text(percent), '25%', 'a new file must preserve completed work');
    assert.equal(text(status), 'Opening file 2 of 2…');
    assert.equal(text(detail), 'second.pdf');
    progress.progress(2, 'invalid ratio');
    assert.equal(text(percent), '99%', 'only explicit completion may show 100%');
    progress.complete();
    assert.equal(text(percent), '100%');
    assert.equal(bar.attributes['aria-valuenow'], '100');
    assert.ok(progress.node.classList.contains('done'));
});

test('long pages get heartbeat feedback without percentage churn', async t => {
    const { createExtractionProgress } = await feedbackModule;
    t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
    const progress = createExtractionProgress({ doc: fakeDocument() });
    t.after(() => progress.destroy());
    progress.progress(0.42, 'Page 7 of 20');
    const status = find(progress.node, node => node.className === 'extraction-progress__status');
    const percent = find(progress.node, node => node.className === 'extraction-progress__percent');
    t.mock.timers.tick(6_500);
    assert.match(text(status), /Still working/);
    assert.equal(text(percent), '42%');
    t.mock.timers.tick(6_000);
    assert.match(text(status), /slower devices/);
    assert.equal(text(percent), '42%');
});

test('failure is terminal and cannot be turned into a false success', async t => {
    const { createExtractionProgress } = await feedbackModule;
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 2_000_000 });
    const progress = createExtractionProgress({ doc: fakeDocument() });
    t.after(() => progress.destroy());
    progress.progress(0.6, 'Page 3 of 5');
    progress.fail('This PDF is password protected.');
    progress.complete();
    const percent = find(progress.node, node => node.className === 'extraction-progress__percent');
    const status = find(progress.node, node => node.className === 'extraction-progress__status');
    const bar = find(progress.node, node => node.className === 'extraction-progress__bar');
    assert.equal(text(percent), '—');
    assert.equal(text(status), 'This PDF is password protected.');
    assert.equal(bar.attributes['aria-valuenow'], undefined);
    assert.ok(progress.node.classList.contains('error'));
    assert.ok(!progress.node.classList.contains('done'));
    t.mock.timers.tick(3_300);
    assert.equal(progress.node.parentNode, null);
});

test('completion and destroy release timers and body state', async t => {
    const { createExtractionProgress } = await feedbackModule;
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 3_000_000 });
    const doc = fakeDocument();
    let destroyed = 0;
    const progress = createExtractionProgress({ doc, onDestroy: () => { destroyed++; } });
    progress.complete('Extraction complete');
    assert.equal(find(progress.node, node => node.className === 'extraction-progress__percent').textContent, '100%');
    t.mock.timers.tick(1_100);
    assert.equal(progress.node.parentNode, null);
    assert.equal(destroyed, 1);
    assert.ok(!doc.body.classList.contains('extraction-open'));
    progress.destroy();
    assert.equal(destroyed, 1, 'destroy must be idempotent');
});

test('legacy bridge exposes only the narrow extraction API', () => {
    const bridge = fs.readFileSync('assets/js/legacy-extraction-bridge.js', 'utf8');
    assert.match(bridge, /from '\.\/modules\/extraction-feedback\.js'/);
    assert.match(bridge, /window\.KyroExtractionFeedback = Object\.freeze/);
    assert.match(bridge, /kyro:extractionfeedbackready/);
    assert.doesNotMatch(bridge, /DocuMindSave|callAPI|localStorage|indexedDB|pdfjsLib/i);
});
