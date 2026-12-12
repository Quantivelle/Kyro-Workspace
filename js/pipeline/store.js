const DB_NAME = 'kyro-pipeline';
const DB_VERSION = 1;
export class PipelineStore {
  constructor({ indexedDB = globalThis.indexedDB } = {}) { this.indexedDB = indexedDB; this.dbPromise = null; this.listeners = new Set(); }
  subscribe(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  #publish(event) { for (const listener of this.listeners) { try { listener(event); } catch (error) { console.error('Pipeline store subscriber failed.', error); } } }
  open() {
    if (!this.indexedDB) return Promise.reject(new Error('IndexedDB is unavailable in this browser.'));
    if (!this.dbPromise) this.dbPromise = new Promise((resolve, reject) => {
      const req = this.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains('parts')) db.createObjectStore('parts', { keyPath: 'index' }); if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' }); };
      req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
    return this.dbPromise;
  }
  async #request(store, mode, action) { const db = await this.open(); return new Promise((resolve, reject) => { const tx = db.transaction(store, mode); const req = action(tx.objectStore(store)); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); tx.onabort = () => reject(tx.error); }); }
  async putPart(part) { const result = await this.#request('parts', 'readwrite', s => s.put(part)); this.#publish({ store: 'parts', index: part.index }); return result; }
  async putParts(parts) { const db = await this.open(); return new Promise((resolve, reject) => { const tx = db.transaction('parts', 'readwrite'); for (const p of parts) tx.objectStore('parts').put(p); tx.oncomplete = () => { this.#publish({ store: 'parts', bulk: true }); resolve(); }; tx.onerror = tx.onabort = () => reject(tx.error); }); }
  getPart(index) { return this.#request('parts', 'readonly', s => s.get(index)); }
  getAllParts() { return this.#request('parts', 'readonly', s => s.getAll()); }
  async replacePart(index, changes) { const current = await this.getPart(index); if (!current) throw new Error(`Part ${index} not found.`); return this.putPart({ ...current, ...changes, index }); }
  async getMeta(key) { return (await this.#request('meta', 'readonly', s => s.get(key)))?.value; }
  async setMeta(key, value) { const result = await this.#request('meta', 'readwrite', s => s.put({ key, value })); this.#publish({ store: 'meta', key }); return result; }
  async clearParts() { const db = await this.open(); return new Promise((resolve, reject) => { const tx = db.transaction('parts', 'readwrite'); tx.objectStore('parts').clear(); tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error); }); }
}
export const createPipelineStore = options => new PipelineStore(options);
