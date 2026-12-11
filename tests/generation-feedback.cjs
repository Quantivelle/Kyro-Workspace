// Run with: node --test tests/*.cjs
//
// Exercises the shipped browser module through a data URL with a deliberately
// small DOM fake. No build step, browser download, or application dependency.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const moduleSource = fs.readFileSync('assets/js/modules/generation-feedback.js', 'utf8');
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(moduleSource).toString('base64');
const feedbackModule = import(moduleUrl);

class ClassList {
    constructor() { this.values = new Set(); }
    add(...names) { names.forEach(name => this.values.add(name)); }
    remove(...names) { names.forEach(name => this.values.delete(name)); }
    contains(name) { return this.values.has(name); }
    toggle(name, force) {
        const on = force === undefined ? !this.values.has(name) : !!force;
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
        this.listeners = Object.create(null);
        this.textContent = '';
        this.innerHTML = '';
        this.hidden = false;
        this.disabled = false;
        this.type = '';
        this.title = '';
        this.clientHeight = 200;
        this.offsetHeight = 24;
        this.offsetTop = 0;
        this.scrollTop = 0;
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
    addEventListener(name, fn) { (this.listeners[name] || (this.listeners[name] = [])).push(fn); }
    click() { (this.listeners.click || []).forEach(fn => fn({})); }
    get offsetHeight() { return this._offsetHeight; }
    set offsetHeight(value) { this._offsetHeight = value; }
    get textContent() { return this._textContent; }
    set textContent(value) { this._textContent = String(value); }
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

function text(node) {
    return node ? node.textContent : '';
}

test('first-response skeleton is static, labelled, and decoration-free for assistive tech', async () => {
    const { createGenerationSkeleton } = await feedbackModule;
    const skeleton = createGenerationSkeleton(fakeDocument());
    assert.equal(skeleton.className, 'generation-skeleton');
    assert.equal(skeleton.attributes.role, 'status');
    assert.equal(skeleton.attributes['aria-live'], 'off');
    assert.equal(skeleton.children.length, 7);
    assert.ok(skeleton.children.every(child => child.attributes['aria-hidden'] === 'true'));
});

test('progress is monotonic, idempotent, and completes with an active row', async t => {
    const { createProgressController } = await feedbackModule;
    const doc = fakeDocument();
    const progress = createProgressController({ doc, title: 'Notes', steps: ['Understand', 'Map', 'Write'] });
    t.after(() => progress.destroy());

    const percent = find(progress.node, node => node.className === 'sp-pct');
    const count = find(progress.node, node => node.className === 'sp-count');
    const sub = find(progress.node, node => node.className === 'sp-sub');

    assert.equal(text(percent), '0%');
    const bar = find(progress.node, node => node.className === 'sp-bar');
    assert.equal(bar.attributes.role, 'progressbar');
    assert.equal(bar.attributes['aria-valuenow'], '0');
    assert.equal(bar.children.length, 1, 'the progress bar must not add an extra animated sweep layer');
    progress.step('Understand', 'active');
    assert.equal(text(percent), '33%');
    const activeDot = find(progress.node, node => node.className === 'sp-dot');
    assert.match(activeDot.innerHTML, /<circle cx="8" cy="8" r="3\.2" fill="var\(--tx1\)"\/>/,
        'the active step uses a static filled marker, not a partial-circle spinner');
    assert.doesNotMatch(activeDot.innerHTML, /stroke-dasharray|animation|spin/i);
    assert.match(text(sub), /Reading and understanding|Understand/);
    progress.step('Understand', 'done');
    assert.equal(text(percent), '33%');
    progress.step('Understand', 'done');
    assert.equal(text(count), '1 / 3 steps');
    assert.equal(text(percent), '33%');

    progress.step('Map', 'active');
    assert.equal(text(percent), '67%');
    progress.step('Late discovered row', 'active');
    assert.equal(text(percent), '67%', 'a newly discovered row must not move progress backward');

    progress.complete();
    assert.equal(text(percent), '100%');
    assert.equal(text(count), '4 / 4 steps');
    assert.equal(text(sub), 'Complete');
    assert.ok(progress.node.classList.contains('done'));
    assert.ok(find(progress.node, node => node.className === 'sp-cancel').hidden);
});

test('Stop is keyboard-reachable, disables itself, and invokes cancellation once', async t => {
    const { createProgressController } = await feedbackModule;
    let cancellations = 0;
    const progress = createProgressController({
        doc: fakeDocument(), title: 'Study Pack', steps: ['One'],
        onCancel: () => { cancellations++; }
    });
    t.after(() => progress.destroy());
    const cancel = find(progress.node, node => node.className === 'sp-cancel');
    assert.equal(cancel.tagName, 'BUTTON');
    assert.equal(cancel.type, 'button');
    assert.equal(cancel.attributes['aria-label'], 'Stop generation');
    cancel.click();
    cancel.click();
    assert.equal(cancellations, 1);
    assert.equal(cancel.disabled, true);
    assert.ok(progress.node.classList.contains('stopping'));
    progress.step('Late stage', 'active');
    progress.message('Late message');
    progress.complete();
    assert.equal(progress.node.parentNode, null, 'a stopped job must tear down instead of celebrating completion');
    assert.ok(!progress.node.classList.contains('done'));
});

test('failure is terminal, visible, and cannot be turned into a false success', async t => {
    const { createProgressController } = await feedbackModule;
    const progress = createProgressController({ doc: fakeDocument(), steps: ['One'] });
    t.after(() => progress.destroy());
    progress.step('One', 'active');
    progress.fail('Network unavailable');
    progress.complete();
    const percent = find(progress.node, node => node.className === 'sp-pct');
    const sub = find(progress.node, node => node.className === 'sp-sub');
    assert.equal(text(percent), '—');
    assert.equal(find(progress.node, node => node.className === 'sp-bar').attributes['aria-valuenow'], undefined);
    assert.equal(text(sub), 'Network unavailable');
    assert.ok(progress.node.classList.contains('error'));
    assert.ok(!progress.node.classList.contains('done'));
});

test('long AI steps get patient heartbeat feedback without percentage churn', async t => {
  const { createProgressController } = await feedbackModule;
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
  const progress = createProgressController({ doc: fakeDocument(), steps: ['AI self-review'] });
  t.after(() => progress.destroy());
  progress.step('AI self-review', 'active');
  const sub = find(progress.node, node => node.className === 'sp-sub');
  const percent = find(progress.node, node => node.className === 'sp-pct');
  const initialPercent = text(percent);
  t.mock.timers.tick(5_500);
  assert.match(text(sub), /Still working/);
  t.mock.timers.tick(7_000);
  assert.match(text(sub), /stop this generation anytime/);
  assert.equal(text(percent), initialPercent);
});

test('a stalled stream gets heartbeat feedback and fresh tokens restore the streaming message', async t => {
  const { createProgressController } = await feedbackModule;
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 2_000_000 });
  const progress = createProgressController({ doc: fakeDocument(), steps: ['Generating content'] });
  t.after(() => progress.destroy());
  progress.step('Generating content', 'active');
  progress.streaming();
  const sub = find(progress.node, node => node.className === 'sp-sub');
  t.mock.timers.tick(5_500);
  assert.match(text(sub), /Still working/);
  progress.streaming();
  assert.equal(text(sub), 'Streaming your study material…');
  t.mock.timers.tick(5_500);
  assert.match(text(sub), /Still working/);
});
