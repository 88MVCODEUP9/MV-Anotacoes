// Árvore de etiquetas, atividade por dia, estatísticas e links entre notas.
import { noteTags } from './search.js';
import { wikiTargets } from './markdown.js';
import { wordCount } from './exporter.js';

/** Árvore de etiquetas aninhadas (a/b/c) com contagem de notas (inclui descendentes). */
export function tagTree(notes) {
  const root = { name: '', path: '', count: 0, children: new Map(), own: new Set() };
  for (const n of notes) {
    const seen = new Set();
    for (const tag of noteTags(n)) {
      const parts = tag.split('/').filter(Boolean);
      let node = root;
      let path = '';
      for (const part of parts) {
        path = path ? `${path}/${part}` : part;
        if (!node.children.has(part)) node.children.set(part, { name: part, path, count: 0, children: new Map(), own: new Set() });
        node = node.children.get(part);
        if (!seen.has(path)) { seen.add(path); node.count++; }
      }
    }
  }
  const sort = (node) => {
    node.list = [...node.children.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR'));
    node.list.forEach(sort);
  };
  sort(root);
  return root.list;
}

export function flatTags(notes) {
  const map = new Map();
  for (const n of notes) for (const t of noteTags(n)) map.set(t, (map.get(t) || 0) + 1);
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'));
}

export function dayKey(ts) {
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Mapa 'AAAA-MM-DD' -> nº de notas criadas ou editadas no dia. */
export function activityByDay(notes, field = 'updated') {
  const map = new Map();
  for (const n of notes) {
    const k = dayKey(n[field] || n.updated);
    map.set(k, (map.get(k) || 0) + 1);
  }
  return map;
}

/** Dias seguidos (até hoje ou ontem) com alguma atividade. */
export function streak(activity, now = Date.now()) {
  let day = new Date(now);
  day.setHours(12, 0, 0, 0);
  if (!activity.has(dayKey(day.getTime()))) day = new Date(day.getTime() - 86400000);
  let n = 0;
  while (activity.has(dayKey(day.getTime()))) { n++; day = new Date(day.getTime() - 86400000); }
  return n;
}

/** Matriz do mês: semanas (domingo..sábado) com dias {date, key, inMonth}. */
export function monthGrid(year, month) {
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - first.getDay());
  const weeks = [];
  for (let w = 0; w < 6; w++) {
    const row = [];
    for (let d = 0; d < 7; d++) {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d);
      row.push({ date, key: dayKey(date.getTime()), inMonth: date.getMonth() === month });
    }
    weeks.push(row);
  }
  return weeks;
}

export function overview(notes) {
  const active = notes.filter((n) => n.trashed == null && !n.archived);
  let words = 0;
  let tasks = 0;
  let done = 0;
  for (const n of active) {
    words += wordCount(n.body || '');
    for (const m of (n.body || '').matchAll(/^\s*[-*+]\s+\[( |x|X)\]/gm)) { tasks++; if (m[1] !== ' ') done++; }
  }
  return {
    notes: active.length,
    pinned: active.filter((n) => n.pinned).length,
    archived: notes.filter((n) => n.trashed == null && n.archived).length,
    trashed: notes.filter((n) => n.trashed != null).length,
    words, tasks, done,
    tags: flatTags(active).length,
  };
}

/** Notas por mês (últimos `months` meses, mais antigo primeiro). */
export function notesPerMonth(notes, months = 12, now = Date.now()) {
  const d = new Date(now);
  const out = [];
  for (let i = months - 1; i >= 0; i--) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push({ year: m.getFullYear(), month: m.getMonth(), count: 0 });
  }
  for (const n of notes) {
    const c = new Date(n.created);
    const slot = out.find((o) => o.year === c.getFullYear() && o.month === c.getMonth());
    if (slot) slot.count++;
  }
  return out;
}

/** Notas que citam [[título]] da nota alvo. */
export function backlinks(notes, target) {
  const t = (target.title || '').trim().toLowerCase();
  if (!t) return [];
  return notes.filter((n) => n.id !== target.id && n.trashed == null &&
    wikiTargets(n.body || '').some((w) => w.toLowerCase() === t));
}

/** Notas citadas pela nota (resolve [[título]] -> nota). */
export function outgoing(notes, source) {
  const titles = new Map();
  for (const n of notes) if (n.trashed == null && n.title) titles.set(n.title.trim().toLowerCase(), n);
  const out = [];
  const seen = new Set();
  for (const w of wikiTargets(source.body || '')) {
    const key = w.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title: w, note: titles.get(key) || null });
  }
  return out;
}
