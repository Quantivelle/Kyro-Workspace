export const name = 'file_reader';
export const description = 'Read a user-selected local text file; file contents stay in the browser.';
export const parameters = { type: 'object', properties: {}, additionalProperties: false };
const MAX_FILE_SIZE = 10 * 1024 * 1024;
let warnedFallback = false;

export async function execute({ file } = {}) {
  let selected = file;
  if (!selected && globalThis.showOpenFilePicker) {
    const [handle] = await showOpenFilePicker({ multiple: false, types: [{ description: 'Text files', accept: { 'text/*': ['.txt', '.md', '.csv', '.json', '.html', '.xml'] } }] });
    selected = await handle.getFile();
  }
  if (!selected && globalThis.document) selected = await pickFile();
  if (!selected || typeof selected.text !== 'function') throw new Error('No readable file selected.');
  if (selected.size > MAX_FILE_SIZE) throw new RangeError('File exceeds the 10 MB safety limit.');
  if (typeof Worker !== 'undefined') {
    const worker = new Worker(new URL('./file-reader.worker.js', import.meta.url), { type: 'module' });
    try { return await workerRequest(worker, { file: selected }); } finally { worker.terminate(); }
  }
  warnFallback('file_reader');
  return readOnMainThread(selected);
}
async function readOnMainThread(file) { return { name: file.name || 'selected file', type: file.type || 'text/plain', size: file.size, text: await file.text() }; }
function workerRequest(worker, message) {
  return new Promise((resolve, reject) => {
    worker.onmessage = event => event.data?.ok ? resolve(event.data.result) : reject(new Error(event.data?.error || 'File worker failed.'));
    worker.onerror = event => reject(new Error(event.message || 'File worker failed.'));
    // Blob/File structured cloning is backed by immutable browser data, avoiding a duplicate large string.
    worker.postMessage(message);
  });
}
function warnFallback(tool) { if (warnedFallback) return; warnedFallback = true; console.warn(`${tool}: Web Workers unavailable; using the main-thread fallback.`); }
function pickFile() { return new Promise(resolve => { const input = document.createElement('input'); input.type = 'file'; input.accept = 'text/*,.md,.json,.csv'; input.addEventListener('change', () => resolve(input.files?.[0] || null), { once: true }); input.addEventListener('cancel', () => resolve(null), { once: true }); input.click(); }); }
