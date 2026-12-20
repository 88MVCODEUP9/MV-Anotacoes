// Realce de sintaxe ao vivo no editor (porta de MarkdownHighlighter.kt).
// O texto não muda; só são calculados os trechos a estilizar.
import { ESCAPABLE, linkRe, imageRe, wikiRe, tagRe, urlAt } from './markdown.js';

const headingRe = /^(#{1,6})(\s+)(.*)$/;
const ruleRe = /^\s{0,3}(-{3,}|\*{3,}|_{3,})\s*$/;
const quoteRe = /^(\s{0,3}>\s?)(.*)$/;
const taskRe = /^(\s*[-*+]\s+\[([ xX])\]\s?)(.*)$/;
const bulletRe = /^(\s*[-*+]\s+)(.*)$/;
const orderedRe = /^(\s*\d{1,9}[.)]\s+)(.*)$/;

function matchAt(re, s, i) { re.lastIndex = i; return re.exec(s); }

export function spans(text) {
  const out = [];
  let pos = 0;
  let inFence = false;
  while (pos <= text.length) {
    const nl = text.indexOf('\n', pos);
    const end = nl === -1 ? text.length : nl;
    const line = text.slice(pos, end).replace(/\r+$/, '');
    const lineEnd = pos + line.length;

    if (line.replace(/^\s+/, '').startsWith('```')) {
      out.push({ start: pos, end: lineEnd, kind: 'FENCE' });
      inFence = !inFence;
    } else if (inFence) {
      if (lineEnd > pos) out.push({ start: pos, end: lineEnd, kind: 'CODE_BLOCK' });
    } else {
      block(line, pos, lineEnd, out);
    }
    if (nl === -1) break;
    pos = nl + 1;
  }
  return out;
}

function block(line, pos, end, out) {
  let m = headingRe.exec(line);
  if (m) {
    const level = m[1].length;
    const kind = level === 1 ? 'H1' : level === 2 ? 'H2' : level === 3 ? 'H3' : 'H4';
    const markerLen = level + m[2].length;
    out.push({ start: pos, end, kind });
    out.push({ start: pos, end: pos + markerLen, kind: 'MARKER' });
    inline(line.slice(markerLen), pos + markerLen, out);
    return;
  }
  if (ruleRe.test(line)) { out.push({ start: pos, end, kind: 'RULE' }); return; }
  m = quoteRe.exec(line);
  if (m) {
    const markerLen = m[1].length;
    out.push({ start: pos, end, kind: 'QUOTE' });
    out.push({ start: pos, end: pos + markerLen, kind: 'MARKER' });
    inline(m[2], pos + markerLen, out);
    return;
  }
  m = taskRe.exec(line);
  if (m) {
    const markerLen = m[1].length;
    out.push({ start: pos, end: pos + markerLen, kind: 'LIST_MARKER' });
    if (m[2] !== ' ' && end > pos + markerLen) out.push({ start: pos + markerLen, end, kind: 'TASK_DONE' });
    inline(m[3], pos + markerLen, out);
    return;
  }
  m = bulletRe.exec(line) || orderedRe.exec(line);
  if (m) {
    const markerLen = m[1].length;
    out.push({ start: pos, end: pos + markerLen, kind: 'LIST_MARKER' });
    inline(m[2], pos + markerLen, out);
    return;
  }
  if (line.includes('|') && /^\s*\|/.test(line)) out.push({ start: pos, end, kind: 'TABLE' });
  inline(line, pos, out);
}

function pair(s, base, start, end, markerLen, kind, out) {
  out.push({ start: base + start, end: base + start + markerLen, kind: 'MARKER' });
  out.push({ start: base + start + markerLen, end: base + end, kind });
  out.push({ start: base + end, end: base + end + markerLen, kind: 'MARKER' });
  inline(s.slice(start + markerLen, end), base + start + markerLen, out);
}

function inline(s, base, out) {
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '\\' && i + 1 < s.length && ESCAPABLE.includes(s[i + 1])) { i += 2; continue; }
    if (c === '`') {
      const end = s.indexOf('`', i + 1);
      if (end > i + 1) {
        out.push({ start: base + i, end: base + end + 1, kind: 'CODE' });
        out.push({ start: base + i, end: base + i + 1, kind: 'MARKER' });
        out.push({ start: base + end, end: base + end + 1, kind: 'MARKER' });
        i = end + 1; continue;
      }
    } else if (c === '*' && s.startsWith('**', i)) {
      const end = s.indexOf('**', i + 2);
      if (end > i + 2) { pair(s, base, i, end, 2, 'BOLD', out); i = end + 2; continue; }
    } else if (c === '~' && s.startsWith('~~', i)) {
      const end = s.indexOf('~~', i + 2);
      if (end > i + 2) { pair(s, base, i, end, 2, 'STRIKE', out); i = end + 2; continue; }
    } else if (c === '*') {
      const end = s.indexOf('*', i + 1);
      if (end > i + 1 && s[i + 1] !== '*') { pair(s, base, i, end, 1, 'ITALIC', out); i = end + 1; continue; }
    } else if (c === '!') {
      const m = matchAt(imageRe, s, i);
      if (m) {
        const labelStart = i + 2;
        const labelEnd = labelStart + m[1].length;
        const urlStart = labelEnd + 2;
        const urlEnd = urlStart + m[2].length;
        out.push({ start: base + i, end: base + labelStart, kind: 'MARKER' });
        out.push({ start: base + labelStart, end: base + labelEnd, kind: 'LINK_LABEL' });
        out.push({ start: base + labelEnd, end: base + urlStart, kind: 'MARKER' });
        out.push({ start: base + urlStart, end: base + urlEnd, kind: 'LINK_URL' });
        out.push({ start: base + urlEnd, end: base + i + m[0].length, kind: 'MARKER' });
        i += m[0].length; continue;
      }
    } else if (c === '[') {
      let m = matchAt(wikiRe, s, i);
      if (m) {
        out.push({ start: base + i, end: base + i + m[0].length, kind: 'WIKI' });
        out.push({ start: base + i, end: base + i + 2, kind: 'MARKER' });
        out.push({ start: base + i + m[0].length - 2, end: base + i + m[0].length, kind: 'MARKER' });
        i += m[0].length; continue;
      }
      m = matchAt(linkRe, s, i);
      if (m) {
        const labelStart = i + 1;
        const labelEnd = labelStart + m[1].length;
        const urlStart = labelEnd + 2;
        const urlEnd = urlStart + m[2].length;
        out.push({ start: base + i, end: base + labelStart, kind: 'MARKER' });
        out.push({ start: base + labelStart, end: base + labelEnd, kind: 'LINK_LABEL' });
        out.push({ start: base + labelEnd, end: base + urlStart, kind: 'MARKER' });
        out.push({ start: base + urlStart, end: base + urlEnd, kind: 'LINK_URL' });
        out.push({ start: base + urlEnd, end: base + i + m[0].length, kind: 'MARKER' });
        i += m[0].length; continue;
      }
    } else if (c === '#') {
      if (i === 0 || /\s/.test(s[i - 1])) {
        const m = matchAt(tagRe, s, i);
        if (m) { out.push({ start: base + i, end: base + i + m[0].length, kind: 'TAG' }); i += m[0].length; continue; }
      }
    } else if (c === 'h') {
      const url = urlAt(s, i);
      if (url) { out.push({ start: base + i, end: base + i + url.length, kind: 'URL' }); i += url.length; continue; }
    }
    i++;
  }
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Varre os trechos (marks) sobre o texto e devolve HTML com <span class="hl-..."> (sem quebra final). */
function sweep(text, marks) {
  if (!marks.length) return esc(text);
  const cuts = new Set([0, text.length]);
  for (const m of marks) { cuts.add(Math.max(0, m.start)); cuts.add(Math.min(text.length, m.end)); }
  const points = [...cuts].sort((a, b) => a - b);
  const byStart = new Map();
  for (const m of marks) {
    if (m.end > m.start) {
      const list = byStart.get(m.start);
      if (list) list.push(m); else byStart.set(m.start, [m]);
    }
  }
  let active = [];
  let html = '';
  for (let k = 0; k < points.length - 1; k++) {
    const a = points[k];
    const b = points[k + 1];
    active = active.filter((m) => m.end > a);
    const starting = byStart.get(a);
    if (starting) active.push(...starting);
    if (b <= a) continue;
    const chunk = esc(text.slice(a, b));
    if (!active.length) { html += chunk; continue; }
    const classes = [...new Set(active.map((m) => 'hl-' + m.kind.toLowerCase().replace(/_/g, '-')))].join(' ');
    html += `<span class="${classes}">${chunk}</span>`;
  }
  return html;
}

function withFinds(spanList, finds, current) {
  if (!finds.length) return spanList;
  return spanList.concat(finds.map((f, i) => ({ start: f.start, end: f.end, kind: i === current ? 'FIND_CUR' : 'FIND', idx: i })));
}

/**
 * HTML da camada de realce do texto inteiro (mesmo texto do textarea).
 * finds: [{start,end}] resultados da busca; current: índice do resultado atual.
 */
export function highlightHtml(text, spanList, finds = [], current = -1) {
  return sweep(text, withFinds(spanList, finds, current)) + '\n';
}

/**
 * HTML por linha — permite atualizar só as linhas que mudaram (digitação rápida em notas grandes).
 * lines = text.split('\n'); spanList vem de spans(text).
 */
export function lineHtmlList(lines, spanList, finds = [], current = -1) {
  const starts = new Array(lines.length);
  let o = 0;
  for (let i = 0; i < lines.length; i++) { starts[i] = o; o += lines[i].length + 1; }
  const lineOf = (pos) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= pos) lo = mid; else hi = mid - 1;
    }
    return lo;
  };
  const buckets = new Array(lines.length);
  for (const m of withFinds(spanList, finds, current)) {
    if (m.end <= m.start) continue;
    const i = lineOf(m.start);
    const len = lines[i].length;
    const rel = { start: m.start - starts[i], end: Math.min(m.end - starts[i], len), kind: m.kind };
    if (rel.end <= rel.start) continue;
    (buckets[i] || (buckets[i] = [])).push(rel);
  }
  return lines.map((line, i) => sweep(line, buckets[i] || []));
}
