// Busca em todas as notas, com operadores (inspirado no filtro do Memos):
//   termo  "frase exata"  -excluir  tag:trabalho  #trabalho  title:ideia
//   is:pinned|fixada  is:archived|arquivada  is:trash|lixeira
//   has:task|tarefa  has:open|pendente  has:link  has:image|imagem  has:code|codigo  has:table|tabela
//   before:2026-12-31  after:2026-01-01   (data de atualização)
import { inlineTags } from './markdown.js';

export function norm(s) {
  return (s || '').toLowerCase().normalize('NFD').replace(/\p{Mn}+/gu, '');
}

/** Todas as etiquetas de uma nota (campo + #inline), sem repetição. */
export function noteTags(note) {
  const set = new Set((note.tags || []).map((t) => t.trim()).filter(Boolean));
  for (const t of inlineTags(note.body || '')) set.add(t);
  return [...set];
}

export function tokenize(q) {
  const out = [];
  const re = /(-?)(?:([a-zA-Z]+):)?(?:"([^"]*)"|(\S+))/g;
  let m;
  while ((m = re.exec(q))) {
    const negate = m[1] === '-';
    const op = m[2] ? m[2].toLowerCase() : null;
    const value = m[3] !== undefined ? m[3] : m[4];
    if (value === undefined || value === '') continue;
    out.push({ negate, op, value, quoted: m[3] !== undefined });
  }
  return out;
}

function parseDate(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3]).getTime();
}

const HAS = {
  task: (b) => /^\s*[-*+]\s+\[[ xX]\]/m.test(b),
  tarefa: (b) => /^\s*[-*+]\s+\[[ xX]\]/m.test(b),
  open: (b) => /^\s*[-*+]\s+\[ \]/m.test(b),
  pendente: (b) => /^\s*[-*+]\s+\[ \]/m.test(b),
  link: (b) => /https?:\/\/|\]\(|\[\[/.test(b),
  image: (b) => /!\[[^\]]*\]\(/.test(b),
  imagem: (b) => /!\[[^\]]*\]\(/.test(b),
  code: (b) => /```/.test(b),
  codigo: (b) => /```/.test(b),
  table: (b) => /^\s*\|.*\|\s*$/m.test(b) && /^\s*\|?\s*:?-{3,}/m.test(b),
  tabela: (b) => /^\s*\|.*\|\s*$/m.test(b) && /^\s*\|?\s*:?-{3,}/m.test(b),
};

function tokenMatch(note, t, tags) {
  const v = norm(t.value);
  switch (t.op) {
    case 'tag':
      return tags.some((x) => { const n = norm(x); return n === v || n.startsWith(v + '/'); });
    case 'title': return norm(note.title).includes(v);
    case 'is':
      if (v === 'pinned' || v === 'fixada') return !!note.pinned;
      if (v === 'archived' || v === 'arquivada') return !!note.archived;
      if (v === 'trash' || v === 'lixeira') return note.trashed != null;
      return false;
    case 'has': return HAS[v] ? HAS[v](note.body || '') : false;
    case 'before': { const d = parseDate(t.value); return d != null && note.updated < d; }
    case 'after': { const d = parseDate(t.value); return d != null && note.updated >= d + 86400000; }
    case null: default: {
      if (t.value.startsWith('#') && !t.quoted) {
        const tv = norm(t.value.slice(1));
        return tags.some((x) => { const n = norm(x); return n === tv || n.startsWith(tv + '/'); });
      }
      return norm(note.title).includes(v) || norm(note.body).includes(v) || tags.some((x) => norm(x).includes(v));
    }
  }
}

/** Devolve um predicado (nota) => boolean para a consulta q. Consulta vazia = tudo. */
export function compileQuery(q) {
  const tokens = tokenize(q || '');
  if (!tokens.length) return () => true;
  return (note) => {
    const tags = noteTags(note);
    return tokens.every((t) => tokenMatch(note, t, tags) !== t.negate);
  };
}

/** Trecho do corpo ao redor da primeira ocorrência do termo (para a lista de resultados). */
export function plainText(md) {
  return (md || '')
    .replace(/```[^\n]*\n?/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (m, a, b) => b || a)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|>\s?)/gm, '')
    .replace(/^\s*\|?\s*:?-{3,}[-:| ]*$/gm, ' ')
    .replace(/[*_~`|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function snippet(note, query, max = 110) {
  const flat = plainText(note.body);
  const terms = tokenize(query || '').filter((t) => !t.negate && (t.op === null)).map((t) => norm(t.value.replace(/^#/, '')));
  if (terms.length) {
    const n = norm(flat);
    for (const term of terms) {
      const i = n.indexOf(term);
      if (i >= 0 && n.length === flat.length) {
        const start = Math.max(0, i - 30);
        return (start > 0 ? '…' : '') + flat.slice(start, start + max);
      }
    }
  }
  return flat.slice(0, max);
}
