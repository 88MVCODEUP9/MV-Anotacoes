// Exportação, contagens e backup (porta de NoteExport.kt + backup/importação do Memos).
import { htmlDocument } from './markdown.js';

export const ExportKind = Object.freeze({
  MARKDOWN: { key: 'md', extension: 'md', mimeType: 'text/markdown' },
  TEXT: { key: 'txt', extension: 'txt', mimeType: 'text/plain' },
  HTML: { key: 'html', extension: 'html', mimeType: 'text/html' },
});

export const DocKind = Object.freeze({
  MARKDOWN: 'md',
  HTML: 'html',
});

const h1Start = /^#\s/m;

export function markdown(title, body) {
  return h1Start.test(body) || !title ? body : `# ${title}\n\n${body}`;
}
export function text(title, body) {
  return !title ? body : title + '\n' + '='.repeat(Math.min(title.length, 60)) + '\n\n' + body;
}
export function html(title, body, opts) { return htmlDocument(title, body, opts); }

export function content(kind, title, body, opts) {
  if (kind === ExportKind.MARKDOWN) return markdown(title, body);
  if (kind === ExportKind.TEXT) return text(title, body);
  return html(title, body, opts);
}

export function slug(title) {
  const base = (title || '').trim() || 'nota';
  const s = base.toLowerCase().normalize('NFD').replace(/\p{Mn}+/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return s || 'nota';
}
export function fileName(title, kind) { return `${slug(title)}.${kind.extension}`; }

export function exportFileName(note) {
  if (note?.kind === 'html') return `${slug(note.title)}.html`;
  return `${slug(note.title)}.md`;
}

export function all(notes) {
  return notes.map(([t, b]) => markdown(t, b)).join('\n\n---\n\n');
}

function wordCount(s) {
  const t = s.trim();
  return t ? t.split(/\s+/).length : 0;
}
export { wordCount };

/** Palavras, caracteres e minutos de leitura (200 palavras/min), como no app original. */
export function counts(str) {
  const words = wordCount(str);
  const minutes = Math.max(words > 0 ? 1 : 0, Math.ceil(words / 200));
  return `${words} palavras · ${str.length} caracteres · ${minutes} min de leitura`;
}
export function selectionCounts(selected) {
  return `${wordCount(selected)} palavras · ${selected.length} caracteres selecionados`;
}

export function parseTags(raw) {
  return raw.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean).slice(0, 10);
}

// --------------------------------------------------------------- importação

/** Título e corpo a partir de um arquivo .md/.txt. */
export function importText(fileNameWithExt, raw) {
  const base = fileNameWithExt.replace(/^.*[\\/]/, '').replace(/\.(md|markdown|txt)$/i, '');
  const body = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const m = /^\s*#\s+(.+?)\s*(?:\n+|$)/.exec(body);
  if (m) return { title: m[1], body: body.slice(m[0].length) };
  return { title: base, body };
}

// ------------------------------------------------------------------- backup

export const BACKUP_FORMAT = 'mv-anotacoes-backup';

export async function blobToBase64(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < buf.length; i += CHUNK) bin += String.fromCharCode(...buf.subarray(i, i + CHUNK));
  return btoa(bin);
}
export function base64ToBlob(b64, type) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: type || 'application/octet-stream' });
}

/** Backup completo (.json): notas + anexos em base64. */
export async function makeBackup(notes, attachments) {
  const atts = [];
  for (const a of attachments) {
    atts.push({ id: a.id, name: a.name, type: a.type, size: a.size, created: a.created, data: await blobToBase64(a.blob) });
  }
  return JSON.stringify({ format: BACKUP_FORMAT, version: 2, exportedAt: Date.now(), notes, attachments: atts });
}

/** Lê um backup (.json). Aceita também uma lista simples de notas. */
export function parseBackup(jsonText) {
  const data = JSON.parse(jsonText);
  const rawNotes = Array.isArray(data) ? data : data.notes;
  if (!Array.isArray(rawNotes)) throw new Error('Arquivo de backup inválido.');
  const now = Date.now();
  const notes = rawNotes.map((n) => normalizeNote(n, now));
  const attachments = (Array.isArray(data.attachments) ? data.attachments : []).map((a) => ({
    id: a.id, name: a.name || 'anexo', type: a.type || 'application/octet-stream', size: a.size || 0,
    created: a.created || now, blob: base64ToBlob(a.data || '', a.type),
  }));
  return { notes, attachments };
}

export function normalizeNote(n, now = Date.now()) {
  const tags = Array.isArray(n.tags) ? n.tags : typeof n.tags === 'string' ? parseTags(n.tags) : [];
  const kind = n.kind === 'html' || n.kind === 'md' ? n.kind : inferKind(n);
  return {
    id: String(n.id || newId()),
    title: String(n.title || ''),
    body: String(n.body || ''),
    tags: tags.map(String),
    pinned: !!n.pinned,
    archived: !!n.archived,
    created: Number(n.created) || now,
    updated: Number(n.updated) || Number(n.created) || now,
    trashed: n.trashed ? Number(n.trashed) : null,
    kind,
  };
}

export function inferKind(n) {
  // Heuristic for legacy/imported notes without explicit kind.
  const name = String(n.name || n.fileName || n.filename || '');
  if (/\.html?$/i.test(name)) return 'html';
  const body = String(n.body || '').trimStart();
  if (!n.title && /<!doctype html/i.test(body)) return 'html';
  return 'md';
}

export function noteExtension(note) { return note?.kind === 'html' ? 'html' : 'md'; }
export function noteMime(note) { return note?.kind === 'html' ? 'text/html' : 'text/markdown'; }
export function noteFileName(note) { return `${slug(note.title)}.${noteExtension(note)}`; }

export function newId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
