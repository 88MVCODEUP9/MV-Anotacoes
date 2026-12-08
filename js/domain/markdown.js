// Parser de Markdown do MV Anotações.
// Portado de Markdown.kt / MarkdownHtml.kt (app Kotlin original) e estendido com
// tabelas, imagens, [[wikilinks]] e #etiquetas (recursos do Memos/AFFiNE que funcionam offline).

export const MAX_LEVEL = 5;
export const ESCAPABLE = '\\`*~[]#>-+.!()|';

const headingRe = /^(#{1,6})\s+(.*)/;
const ruleRe = /^\s{0,3}(-{3,}|\*{3,}|_{3,})\s*$/;
const quoteRe = /^\s{0,3}>\s?(.*)/;
const taskRe = /^(\s*)[-*+]\s+\[( |x|X)\]\s+(.*)/;
const bulletRe = /^(\s*)[-*+]\s+(.*)/;
const orderedRe = /^(\s*)(\d{1,9})[.)]\s+(.*)/;
const tableSepRe = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

export const linkRe = /\[([^\]]+)\]\(((?:https?:\/\/|att:|mailto:)[^)\s]+)\)/y;
export const imageRe = /!\[([^\]]*)\]\(((?:https?:\/\/|att:|data:image\/)[^)\s]+)\)/y;
export const wikiRe = /\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/y;
export const tagRe = /#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/uy;

function matchAt(re, s, i) {
  re.lastIndex = i;
  return re.exec(s);
}

function levelOf(indent) {
  let width = 0;
  for (const c of indent) width += c === '\t' ? 4 : 1;
  return Math.min(Math.floor(width / 2), MAX_LEVEL);
}

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue; }
    if (s[i] === '|') { cells.push(cur.trim()); cur = ''; continue; }
    cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
}

function alignOf(cell) {
  const left = cell.startsWith(':');
  const right = cell.endsWith(':');
  if (left && right) return 'center';
  if (right) return 'right';
  if (left) return 'left';
  return '';
}

/** Converte o texto em blocos (títulos, parágrafos, listas, tarefas, código, citação, régua, tabela). */
export function parseBlocks(source) {
  const out = [];
  let paragraph = [];
  let quote = [];
  let inCode = false;
  let codeLang = '';
  let code = '';
  const kinds = new Array(MAX_LEVEL + 1).fill('none');
  const counters = new Array(MAX_LEVEL + 1).fill(0);

  const endParagraph = () => {
    if (paragraph.length) { out.push({ type: 'paragraph', text: paragraph.join('\n') }); paragraph = []; }
  };
  const endQuote = () => {
    if (quote.length) { out.push({ type: 'quote', text: quote.join('\n') }); quote = []; }
  };
  const endText = () => { endParagraph(); endQuote(); };
  const resetLists = () => { kinds.fill('none'); counters.fill(0); };
  const resetDeeper = (level) => {
    for (let j = level + 1; j <= MAX_LEVEL; j++) { kinds[j] = 'none'; counters[j] = 0; }
  };

  const lines = source.split('\n');
  for (let ix = 0; ix < lines.length; ix++) {
    const line = lines[ix].replace(/\r+$/, '');
    const trimmed = line.replace(/^\s+/, '');

    if (trimmed.startsWith('```')) {
      endText(); resetLists();
      if (inCode) {
        out.push({ type: 'code', text: code.replace(/\n+$/, ''), language: codeLang });
        code = ''; codeLang = '';
      } else {
        codeLang = trimmed.slice(3).trim();
      }
      inCode = !inCode;
      continue;
    }
    if (inCode) { code += line + '\n'; continue; }

    let m = headingRe.exec(line);
    if (m) {
      endText(); resetLists();
      out.push({ type: 'heading', level: m[1].length, text: m[2].trim() });
      continue;
    }
    if (ruleRe.test(line)) { endText(); resetLists(); out.push({ type: 'rule' }); continue; }

    // tabela GFM: linha de cabeçalho + linha separadora
    if (line.includes('|') && ix + 1 < lines.length && tableSepRe.test(lines[ix + 1].replace(/\r+$/, '')) && lines[ix + 1].includes('-')) {
      const header = splitRow(line);
      const sep = splitRow(lines[ix + 1].replace(/\r+$/, ''));
      if (header.length === sep.length) {
        endText(); resetLists();
        const rows = [];
        let j = ix + 2;
        while (j < lines.length) {
          const l = lines[j].replace(/\r+$/, '');
          if (l.trim() === '' || !l.includes('|')) break;
          const r = splitRow(l);
          while (r.length < header.length) r.push('');
          rows.push(r.slice(0, header.length));
          j++;
        }
        out.push({ type: 'table', header, align: header.map((_, k) => alignOf(sep[k] || '')), rows });
        ix = j - 1;
        continue;
      }
    }

    m = quoteRe.exec(line);
    if (m) { endParagraph(); resetLists(); quote.push(m[1]); continue; }
    m = taskRe.exec(line);
    if (m) {
      endText();
      const level = levelOf(m[1]);
      kinds[level] = 'ul'; resetDeeper(level);
      out.push({ type: 'task', done: m[2] !== ' ', text: m[3], line: ix, level });
      continue;
    }
    m = bulletRe.exec(line);
    if (m) {
      endText();
      const level = levelOf(m[1]);
      kinds[level] = 'ul'; resetDeeper(level);
      out.push({ type: 'bullet', text: m[2], level });
      continue;
    }
    m = orderedRe.exec(line);
    if (m) {
      endText();
      const level = levelOf(m[1]);
      if (kinds[level] !== 'ol') counters[level] = parseInt(m[2], 10) - 1;
      counters[level]++;
      kinds[level] = 'ol'; resetDeeper(level);
      out.push({ type: 'ordered', number: counters[level], text: m[3], level });
      continue;
    }
    if (line.trim() === '') { endText(); resetLists(); continue; }
    endQuote(); resetLists();
    paragraph.push(line.trim());
  }

  endText();
  if (inCode) out.push({ type: 'code', text: code.replace(/\n+$/, ''), language: codeLang });
  return out;
}

/** URL solta (http/https) que começa em i, sem pontuação final; null se não houver. */
export function urlAt(s, i) {
  let scheme;
  if (s.startsWith('https://', i)) scheme = 8;
  else if (s.startsWith('http://', i)) scheme = 7;
  else return null;
  if (i > 0 && /[\p{L}\p{N}]/u.test(s[i - 1])) return null;
  let end = i;
  while (end < s.length && !/\s/.test(s[end]) && s[end] !== '<' && s[end] !== '>') end++;
  while (end > i && '.,;:!?)]}\'"'.includes(s[end - 1])) end--;
  return end - i > scheme ? s.slice(i, end) : null;
}

/** Trechos inline: código, negrito, tachado, itálico, link, imagem, [[wikilink]], #etiqueta e URL solta. */
export function parseInline(s) {
  const out = [];
  let plain = '';
  const flush = () => { if (plain) { out.push({ type: 'text', text: plain }); plain = ''; } };

  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '\\' && i + 1 < s.length && ESCAPABLE.includes(s[i + 1])) {
      plain += s[i + 1]; i += 2; continue;
    }
    if (c === '`') {
      const end = s.indexOf('`', i + 1);
      if (end > i + 1) { flush(); out.push({ type: 'code', text: s.slice(i + 1, end) }); i = end + 1; continue; }
    } else if (c === '*' && s.startsWith('**', i)) {
      const end = s.indexOf('**', i + 2);
      if (end > i + 2) { flush(); out.push({ type: 'bold', children: parseInline(s.slice(i + 2, end)) }); i = end + 2; continue; }
    } else if (c === '~' && s.startsWith('~~', i)) {
      const end = s.indexOf('~~', i + 2);
      if (end > i + 2) { flush(); out.push({ type: 'strike', children: parseInline(s.slice(i + 2, end)) }); i = end + 2; continue; }
    } else if (c === '*') {
      const end = s.indexOf('*', i + 1);
      if (end > i + 1 && s[i + 1] !== '*' && !s.slice(i + 1, end).includes('\n')) {
        flush(); out.push({ type: 'italic', children: parseInline(s.slice(i + 1, end)) }); i = end + 1; continue;
      }
    } else if (c === '!') {
      const m = matchAt(imageRe, s, i);
      if (m) { flush(); out.push({ type: 'image', alt: m[1], src: m[2] }); i += m[0].length; continue; }
    } else if (c === '[') {
      let m = matchAt(wikiRe, s, i);
      if (m) {
        flush();
        out.push({ type: 'wiki', title: m[1].trim(), label: (m[2] || m[1]).trim() });
        i += m[0].length; continue;
      }
      m = matchAt(linkRe, s, i);
      if (m) { flush(); out.push({ type: 'link', label: m[1], url: m[2] }); i += m[0].length; continue; }
    } else if (c === '#') {
      if (i === 0 || /\s/.test(s[i - 1])) {
        const m = matchAt(tagRe, s, i);
        if (m) { flush(); out.push({ type: 'tag', name: m[1] }); i += m[0].length; continue; }
      }
    } else if (c === 'h') {
      const url = urlAt(s, i);
      if (url) { flush(); out.push({ type: 'link', label: url, url }); i += url.length; continue; }
    }
    plain += c;
    i++;
  }
  flush();
  return out;
}

// ------------------------------------------------------------------ HTML

export function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
export function escapeAttr(s) {
  return escapeHtml(s).replace(/"/g, '&quot;');
}

/**
 * Opções:
 *  - interactive: checkboxes clicáveis (data-line), tags/wikilinks/anexos clicáveis
 *  - ids: adiciona id="h<n>" nos títulos (para o índice)
 *  - resolveSrc(src): converte "att:ID" em URL/data URI (ou null se faltar)
 *  - wikiExists(title): true/false para marcar wikilinks sem nota
 */
export function inlineHtml(nodes, opts = {}) {
  let out = '';
  for (const n of nodes) {
    switch (n.type) {
      case 'text': out += escapeHtml(n.text); break;
      case 'code': out += `<code>${escapeHtml(n.text)}</code>`; break;
      case 'bold': out += `<strong>${inlineHtml(n.children, opts)}</strong>`; break;
      case 'strike': out += `<s>${inlineHtml(n.children, opts)}</s>`; break;
      case 'italic': out += `<em>${inlineHtml(n.children, opts)}</em>`; break;
      case 'link':
        if (n.url.startsWith('att:')) {
          out += opts.interactive
            ? `<a class="att-link" href="#" data-att="${escapeAttr(n.url.slice(4))}">${escapeHtml(n.label)}</a>`
            : `<span class="att-link">${escapeHtml(n.label)}</span>`;
        } else {
          out += `<a href="${escapeAttr(n.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(n.label)}</a>`;
        }
        break;
      case 'image': {
        const src = opts.resolveSrc ? opts.resolveSrc(n.src) : (n.src.startsWith('att:') ? null : n.src);
        out += src
          ? `<img src="${escapeAttr(src)}" alt="${escapeAttr(n.alt)}" loading="lazy">`
          : `<span class="img-missing">[imagem: ${escapeHtml(n.alt || 'sem nome')}]</span>`;
        break;
      }
      case 'wiki':
        if (opts.interactive) {
          const exists = opts.wikiExists ? opts.wikiExists(n.title) : true;
          out += `<a class="wikilink${exists ? '' : ' missing'}" href="#" data-title="${escapeAttr(n.title)}">${escapeHtml(n.label)}</a>`;
        } else {
          out += `<span class="wikilink">${escapeHtml(n.label)}</span>`;
        }
        break;
      case 'tag':
        out += opts.interactive
          ? `<a class="tag" href="#" data-tag="${escapeAttr(n.name)}">#${escapeHtml(n.name)}</a>`
          : `<span class="tag">#${escapeHtml(n.name)}</span>`;
        break;
      default: break;
    }
  }
  return out;
}

function inlineText(text, opts) {
  return inlineHtml(parseInline(text), opts).replace(/\n/g, '<br>');
}

function liOpen(level, extraStyle = '') {
  const style = (level > 0 ? `margin-left:${level * 20}px;` : '') + extraStyle;
  return style ? `<li style="${style}">` : '<li>';
}

/** Converte Markdown em HTML (pré-visualização e exportação .html). */
export function renderHtml(source, opts = {}) {
  let out = '';
  let open = null;
  let headingIndex = 0;
  const close = () => { if (open) out += `</${open}>`; open = null; };
  const ensure = (tag) => { if (open !== tag) { close(); out += `<${tag}>`; open = tag; } };

  for (const b of parseBlocks(source)) {
    switch (b.type) {
      case 'bullet':
        ensure('ul'); out += liOpen(b.level) + inlineText(b.text, opts) + '</li>'; break;
      case 'task':
        ensure('ul');
        out += liOpen(b.level, 'list-style:none;');
        out += '<input type="checkbox"' + (opts.interactive ? ` data-line="${b.line}"` : ' disabled') + (b.done ? ' checked' : '') + '> ';
        out += '<span' + (b.done ? ' class="task-done"' : '') + '>' + inlineText(b.text, opts) + '</span></li>';
        break;
      case 'ordered':
        ensure('ol');
        out += `<li value="${b.number}"` + (b.level > 0 ? ` style="margin-left:${b.level * 20}px"` : '') + '>' + inlineText(b.text, opts) + '</li>';
        break;
      case 'heading': {
        close();
        const id = opts.ids ? ` id="h${headingIndex}"` : '';
        headingIndex++;
        out += `<h${b.level}${id}>${inlineText(b.text, opts)}</h${b.level}>`;
        break;
      }
      case 'paragraph': close(); out += `<p>${inlineText(b.text, opts)}</p>`; break;
      case 'quote': close(); out += `<blockquote>${inlineText(b.text, opts)}</blockquote>`; break;
      case 'code':
        close();
        out += '<pre><code' + (b.language ? ` class="language-${escapeAttr(b.language)}"` : '') + `>${escapeHtml(b.text)}</code></pre>`;
        break;
      case 'rule': close(); out += '<hr>'; break;
      case 'table': {
        close();
        const al = (k) => (b.align[k] ? ` style="text-align:${b.align[k]}"` : '');
        out += '<div class="table-wrap"><table><thead><tr>';
        b.header.forEach((h, k) => { out += `<th${al(k)}>${inlineText(h, opts)}</th>`; });
        out += '</tr></thead><tbody>';
        for (const r of b.rows) {
          out += '<tr>';
          r.forEach((cell, k) => { out += `<td${al(k)}>${inlineText(cell, opts)}</td>`; });
          out += '</tr>';
        }
        out += '</tbody></table></div>';
        break;
      }
      default: break;
    }
  }
  close();
  return out;
}

const DOC_CSS =
  'body{max-width:720px;margin:40px auto;padding:0 20px;font:16px/1.7 system-ui,sans-serif;color:#1b1e27}' +
  'p{margin:0 0 1em}h1,h2,h3{line-height:1.3;margin:1.4em 0 .5em}' +
  'pre{background:#f3f4f7;padding:12px;border-radius:8px;overflow:auto}' +
  'code{background:#f3f4f7;padding:1px 4px;border-radius:4px}' +
  'blockquote{border-left:3px solid #2d6bff;margin:0 0 1em;padding-left:12px;color:#6a7183}' +
  'table{border-collapse:collapse;margin:0 0 1em}th,td{border:1px solid #d5d9e3;padding:6px 10px}th{background:#f3f4f7}' +
  'img{max-width:100%}.task-done{text-decoration:line-through;color:#6a7183}.tag{color:#2d6bff}';

/** Documento HTML completo (exportação "Página web .html"). */
export function htmlDocument(title, source, opts = {}) {
  const t = title || '';
  return '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    `<title>${escapeHtml(t || 'Nota')}</title><style>${DOC_CSS}</style>` +
    `</head><body><h1>${escapeHtml(t || 'Sem título')}</h1>${renderHtml(source, opts)}</body></html>`;
}

/** Marca/desmarca a tarefa na linha line. */
export function toggleTaskLine(text, line, checked) {
  const lines = text.split('\n');
  if (line < 0 || line >= lines.length) return text;
  lines[line] = lines[line].replace(/\[( |x|X)\]/, checked ? '[x]' : '[ ]');
  return lines.join('\n');
}

/** Índice (outline) do texto: títulos fora de blocos de código. */
export function outline(source) {
  const out = [];
  let inFence = false;
  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r+$/, '');
    if (line.replace(/^\s+/, '').startsWith('```')) { inFence = !inFence; continue; }
    if (inFence) continue;
    const m = headingRe.exec(line);
    if (m) out.push({ level: m[1].length, text: m[2].trim(), line: i, index: out.length });
  }
  return out;
}

/** Etiquetas #inline do texto (fora de código). */
export function inlineTags(source) {
  const found = new Set();
  let inFence = false;
  for (const raw of source.split('\n')) {
    const line = raw.replace(/\r+$/, '');
    if (line.replace(/^\s+/, '').startsWith('```')) { inFence = !inFence; continue; }
    if (inFence) continue;
    const noCode = line.replace(/`[^`]*`/g, ' ');
    const re = /(^|\s)#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu;
    let m;
    while ((m = re.exec(noCode))) found.add(m[2]);
  }
  return [...found];
}

/** Títulos citados em [[wikilinks]]. */
export function wikiTargets(source) {
  const out = [];
  const re = /\[\[([^\]|\n]+)(?:\|[^\]\n]+)?\]\]/g;
  let m;
  while ((m = re.exec(source))) out.push(m[1].trim());
  return out;
}
