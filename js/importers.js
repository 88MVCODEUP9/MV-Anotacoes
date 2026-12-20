// Importação: .md/.txt, backup .json, ZIP do Memos (formato 1.0), ZIP de exportação Markdown (AFFiNE/Obsidian…).
import { importText, parseBackup, normalizeNote, newId } from './domain/exporter.js';
import { readZip } from './domain/zip.js';

const IMG = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif', pdf: 'application/pdf' };

function mimeOf(name) { return MIME[(name.split('.').pop() || '').toLowerCase()] || 'application/octet-stream'; }
function baseName(p) { return p.replace(/^.*\//, ''); }
function stripExt(n) { return n.replace(/\.[^.]+$/, ''); }

/** Resultado: { notes, attachments, skipped:[{name,reason}] } */
export async function importFiles(files) {
  const result = { notes: [], attachments: [], skipped: [] };
  const now = Date.now();
  for (const file of files) {
    const name = file.name;
    try {
      if (/\.json$/i.test(name)) {
        const b = parseBackup(await file.text());
        result.notes.push(...b.notes); result.attachments.push(...b.attachments);
      } else if (/\.zip$/i.test(name)) {
        const r = await importZip(new Uint8Array(await file.arrayBuffer()), now);
        result.notes.push(...r.notes); result.attachments.push(...r.attachments); result.skipped.push(...r.skipped);
      } else if (/\.(md|markdown|txt)$/i.test(name) || file.type.startsWith('text/')) {
        const { title, body } = importText(name, await file.text());
        const kind = /\.html?$/i.test(name) ? 'html' : 'md';
        result.notes.push(normalizeNote({ id: newId(), title, body, kind, created: file.lastModified || now, updated: file.lastModified || now }, now));
      } else if (/\.html?$/i.test(name) || file.type === 'text/html') {
        const raw = (await file.text()).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
        const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw);
        const base = name.replace(/^.*[\\/]/, '').replace(/\.html?$/i, '');
        const title = (m ? m[1].replace(/<[^>]+>/g, '').trim() : '') || base;
        result.notes.push(normalizeNote({ id: newId(), title, body: raw, kind: 'html', created: file.lastModified || now, updated: file.lastModified || now }, now));
      } else {
        result.skipped.push({ name, reason: 'formato não suportado' });
      }
    } catch (e) {
      result.skipped.push({ name, reason: e.message || 'erro ao ler' });
    }
  }
  return result;
}

async function importZip(bytes, now) {
  const entries = readZip(bytes);
  const byName = new Map(entries.map((e) => [e.name, e]));
  const manifest = byName.get('manifest.json');
  if (manifest) {
    try {
      const m = JSON.parse(await manifest.text());
      if (String(m.format || '').toLowerCase().includes('memos')) return importMemos(entries, byName, now);
    } catch { /* trata como zip comum */ }
  }
  return importMarkdownZip(entries, byName, now);
}

async function makeAttachment(entry, name) {
  const bytes = await entry.bytes();
  const type = mimeOf(name);
  return { id: newId(), name: baseName(name), type, size: bytes.length, created: Date.now(), blob: new Blob([bytes], { type }) };
}

/** Exportação do Memos (memos/<uid>.json + .md + attachments/...). */
async function importMemos(entries, byName, now) {
  const out = { notes: [], attachments: [], skipped: [] };
  for (const e of entries) {
    if (!/^memos\/[^/]+\.json$/.test(e.name)) continue;
    let rec;
    try { rec = JSON.parse(await e.text()); } catch { out.skipped.push({ name: e.name, reason: 'JSON inválido' }); continue; }
    const contentEntry = byName.get(rec.contentPath || e.name.replace(/\.json$/, '.md'));
    let body = contentEntry ? (await contentEntry.text()).replace(/\r\n?/g, '\n') : '';
    const created = Date.parse(rec.createTime) || now;
    const updated = Date.parse(rec.updateTime) || created;
    const extra = [];
    for (const a of rec.attachments || []) {
      const entry = a.path ? byName.get(a.path) : null;
      if (!entry) { if (a.externalLink) extra.push(`[${a.filename}](${a.externalLink})`); continue; }
      const att = await makeAttachment(entry, a.filename || a.path);
      out.attachments.push(att);
      extra.push((att.type.startsWith('image/') ? '!' : '') + `[${att.name}](att:${att.id})`);
    }
    if (extra.length) body = body.replace(/\s+$/, '') + '\n\n' + extra.join('\n');
    const tags = Array.isArray(rec.tags) ? [...rec.tags] : [];
    if (rec.parent) tags.push('comentário');
    const first = body.split('\n').find((l) => l.trim()) || '';
    const title = first.replace(/^#+\s*/, '').replace(/[#*_`>\[\]]/g, '').trim().slice(0, 80);
    out.notes.push(normalizeNote({
      id: newId(), title, body, tags, created, updated, pinned: !!rec.pinned, archived: rec.state === 'ARCHIVED',
    }, now));
  }
  return out;
}

/** ZIP com vários .md (AFFiNE, Obsidian, outros): imagens relativas viram anexos. */
async function importMarkdownZip(entries, byName, now) {
  const out = { notes: [], attachments: [], skipped: [] };
  const attByPath = new Map();
  for (const e of entries) {
    if (!/\.(md|markdown|txt)$/i.test(e.name)) continue;
    const dir = e.name.includes('/') ? e.name.slice(0, e.name.lastIndexOf('/') + 1) : '';
    let raw = await e.text();
    const refs = [...raw.matchAll(/(!?)\[([^\]]*)\]\((?!https?:|att:|data:|mailto:)([^)\s]+)\)/g)];
    for (const m of refs) {
      let rel;
      try { rel = decodeURIComponent(m[3]); } catch { rel = m[3]; }
      const full = normalizePath(dir + rel);
      const target = byName.get(full);
      if (!target || /\.(md|markdown|txt)$/i.test(full)) continue;
      let att = attByPath.get(full);
      if (!att) { att = await makeAttachment(target, full); attByPath.set(full, att); out.attachments.push(att); }
      raw = raw.split(m[0]).join(`${m[1]}[${m[2] || att.name}](att:${att.id})`);
    }
    const { title, body } = importText(baseName(e.name), raw);
    out.notes.push(normalizeNote({ id: newId(), title: title || stripExt(baseName(e.name)), body, created: now, updated: now }, now));
  }
  if (!out.notes.length) out.skipped.push({ name: 'ZIP', reason: 'nenhum arquivo .md/.txt dentro' });
  return out;
}

function normalizePath(p) {
  const parts = [];
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') parts.pop(); else parts.push(seg);
  }
  return parts.join('/');
}
export { IMG };
