// Armazenamento 100% local: IndexedDB (notas, anexos, versões). Sem rede, sem login.
// MemoryStore tem a mesma API e serve de reserva (navegação privada) e para testes.

const DB_NAME = 'mv-anotacoes';
const DB_VERSION = 1;

export class MemoryStore {
  constructor() { this.notes = new Map(); this.atts = new Map(); this.versions = new Map(); this.kind = 'memory'; }
  async open() { return this; }
  async allNotes() { return [...this.notes.values()]; }
  async putNote(n) { this.notes.set(n.id, n); }
  async putNotes(list) { list.forEach((n) => this.notes.set(n.id, n)); }
  async deleteNote(id) { this.notes.delete(id); }
  async putAttachment(a) { this.atts.set(a.id, a); }
  async getAttachment(id) { return this.atts.get(id) || null; }
  async allAttachments() { return [...this.atts.values()]; }
  async deleteAttachment(id) { this.atts.delete(id); }
  async putVersion(v) { this.versions.set(v.key, v); }
  async versionsOf(noteId) { return [...this.versions.values()].filter((v) => v.noteId === noteId).sort((a, b) => b.ts - a.ts); }
  async deleteVersion(key) { this.versions.delete(key); }
  async deleteVersionsOf(noteId) { for (const v of await this.versionsOf(noteId)) this.versions.delete(v.key); }
  async clearAll() { this.notes.clear(); this.atts.clear(); this.versions.clear(); }
}

export class IdbStore {
  constructor(factory = globalThis.indexedDB) { this.factory = factory; this.db = null; this.kind = 'indexeddb'; }

  open() {
    return new Promise((resolve, reject) => {
      const req = this.factory.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('notes')) db.createObjectStore('notes', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('attachments')) db.createObjectStore('attachments', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('versions')) {
          const vs = db.createObjectStore('versions', { keyPath: 'key' });
          vs.createIndex('noteId', 'noteId');
        }
      };
      req.onsuccess = () => { this.db = req.result; resolve(this); };
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('Banco de dados bloqueado por outra aba.'));
    });
  }

  tx(stores, mode, fn) {
    return new Promise((resolve, reject) => {
      const t = this.db.transaction(stores, mode);
      let result;
      Promise.resolve(fn(t)).then((r) => { result = r; }, reject);
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Transação cancelada.'));
    });
  }
  static wrap(req) { return new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); }); }

  allNotes() { return this.tx(['notes'], 'readonly', (t) => IdbStore.wrap(t.objectStore('notes').getAll())); }
  putNote(n) { return this.tx(['notes'], 'readwrite', (t) => { t.objectStore('notes').put(n); }); }
  putNotes(list) { return this.tx(['notes'], 'readwrite', (t) => { const s = t.objectStore('notes'); list.forEach((n) => s.put(n)); }); }
  deleteNote(id) { return this.tx(['notes'], 'readwrite', (t) => { t.objectStore('notes').delete(id); }); }
  putAttachment(a) { return this.tx(['attachments'], 'readwrite', (t) => { t.objectStore('attachments').put(a); }); }
  getAttachment(id) { return this.tx(['attachments'], 'readonly', (t) => IdbStore.wrap(t.objectStore('attachments').get(id))).then((r) => r || null); }
  allAttachments() { return this.tx(['attachments'], 'readonly', (t) => IdbStore.wrap(t.objectStore('attachments').getAll())); }
  deleteAttachment(id) { return this.tx(['attachments'], 'readwrite', (t) => { t.objectStore('attachments').delete(id); }); }
  putVersion(v) { return this.tx(['versions'], 'readwrite', (t) => { t.objectStore('versions').put(v); }); }
  async versionsOf(noteId) {
    const list = await this.tx(['versions'], 'readonly', (t) => IdbStore.wrap(t.objectStore('versions').index('noteId').getAll(noteId)));
    return list.sort((a, b) => b.ts - a.ts);
  }
  deleteVersion(key) { return this.tx(['versions'], 'readwrite', (t) => { t.objectStore('versions').delete(key); }); }
  async deleteVersionsOf(noteId) { for (const v of await this.versionsOf(noteId)) await this.deleteVersion(v.key); }
  clearAll() {
    return this.tx(['notes', 'attachments', 'versions'], 'readwrite', (t) => {
      t.objectStore('notes').clear(); t.objectStore('attachments').clear(); t.objectStore('versions').clear();
    });
  }
}

/** Abre IndexedDB; se não existir ou falhar, cai para memória (e avisa pelo campo .kind). */
export async function openStore() {
  try {
    if (!globalThis.indexedDB) throw new Error('sem IndexedDB');
    return await new IdbStore().open();
  } catch (err) {
    console.warn('IndexedDB indisponível, usando memória:', err);
    return new MemoryStore().open();
  }
}

// ---------------------------------------------------------------- preferências

export const DEFAULT_PREFS = Object.freeze({
  theme: 'dark',        // system | light | dark
  accent: 'blue',       // blue | gold
  sort: 'updated',      // updated | created | title
  fontSize: 16,
  editorFont: 'sans',   // sans | serif | mono
  mode: 'edit',         // edit | split | preview
  spellcheck: true,
  autosaveVersions: true,
});

const PREFS_KEY = 'mv-anotacoes.prefs';

export function loadPrefs(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(PREFS_KEY);
    return { ...DEFAULT_PREFS, ...(raw ? JSON.parse(raw) : {}) };
  } catch { return { ...DEFAULT_PREFS }; }
}
export function savePrefs(prefs, storage = globalThis.localStorage) {
  try { storage?.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignora */ }
}
