// Structural checks for canonical metadata, local assets, landmarks and JSON-LD.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const pages = ['index.html','app.html','privacy.html','trademarks.html','license.html'];
const base = 'https://quantivelle.github.io/Kyro-Workspace/';
for (const page of pages) test(`${page}: metadata, landmarks and assets`, () => {
  const html = fs.readFileSync(page, 'utf8');
  assert.match(html, /<html\s+lang="en"/i);
  assert.match(html, /<meta name="viewport"/i);
  assert.match(html, /<meta name="description" content="[^\"]+"/i);
  assert.ok(html.includes(`rel="canonical" href="${base}${page === 'index.html' ? '' : page}"`));
  assert.equal((html.match(/<h1\b/gi) || []).length, 1);
  assert.match(html, /<main\b/i);
  assert.match(html, /class="skip-link"/);
  const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  const ids = [...markup.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate IDs');
  for (const match of markup.matchAll(/<(?:link|img|a)\b[^>]*\s(?:src|href)="([^"#?]+)(?:#[^"]*)?"/gi)) {
    const url = match[1];
    if (/^(?:https?:|mailto:|tel:|data:|\/\/)/i.test(url)) continue;
    assert.ok(fs.existsSync(decodeURIComponent(url)), `${page}: missing ${url}`);
  }
  for (const match of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)) assert.doesNotThrow(()=>JSON.parse(match[1]));
});
test('sitemap contains the canonical HTML pages only', () => {
  const sitemap = fs.readFileSync('sitemap.xml','utf8');
  const locations = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
  assert.deepEqual(locations.sort(), pages.map(p=>base+(p==='index.html'?'':p)).sort());
});
test('product branding and README launch assets stay consistent', () => {
  for (const page of [...pages, 'README.md', 'llms.txt', 'robots.txt']) {
    const text = fs.readFileSync(page, 'utf8');
    assert.doesNotMatch(text, /Kyro-Workspace I\b/i, `${page}: outdated product name`);
  }
  for (const page of pages) {
    const text = fs.readFileSync(page, 'utf8');
    assert.doesNotMatch(text, /kyro-workspace-i\b/i, `${page}: outdated hyphenated name`);
  }
  const app = fs.readFileSync('app.html', 'utf8');
  assert.match(app, /<h1>Kyro-Workspace<\/h1>/);
  assert.match(app, /class="splash-title">Kyro-Workspace<\/div>/);
  for (const page of ['app.html', 'index.html', 'legal.css']) {
    assert.match(fs.readFileSync(page, 'utf8'), /img\[src\*="Branding\/logo-mark\.png"\]\s*\{\s*border-radius:\s*12%/);
  }
  const readme = fs.readFileSync('README.md', 'utf8');
  assert.ok(readme.includes(`href="${base}"`));
  assert.ok(readme.includes('Branding/launch-button.svg'));
  assert.ok(fs.existsSync('Branding/launch-button.svg'));
  assert.ok(fs.existsSync('Branding/Logo horizontal curved.png'));
});
