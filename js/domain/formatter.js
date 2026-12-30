// Operações de formatação do editor (porta de TextFormatter.kt).
// Comportamento de Word/Docs/Obsidian:
//  - negrito/itálico/tachado/código alternam (aplicar de novo remove);
//  - sem seleção, atuam na palavra sob o cursor;
//  - listas, citação e títulos valem para todas as linhas selecionadas e também alternam;
//  - Enter dentro de uma lista continua a lista; Enter em item vazio sai dela.

export const FormatAction = Object.freeze({
  PARAGRAPH: 'PARAGRAPH', H1: 'H1', H2: 'H2', H3: 'H3',
  BOLD: 'BOLD', ITALIC: 'ITALIC', STRIKE: 'STRIKE',
  BULLET: 'BULLET', ORDERED: 'ORDERED', TASK: 'TASK', QUOTE: 'QUOTE',
  CODE: 'CODE', LINK: 'LINK', RULE: 'RULE', TABLE: 'TABLE', IMAGE: 'IMAGE',
  INDENT: 'INDENT', OUTDENT: 'OUTDENT',
});

/** TextEdit = { text, selStart, selEnd } */
export const edit = (text, selStart, selEnd = selStart) => ({ text, selStart, selEnd });

/** Insere texto colado no cursor (ou substituindo a seleção), sem qualquer limite de tamanho. */
export function pasteText(input, text) {
  const s = Math.min(input.selStart, input.selEnd);
  const e = Math.max(input.selStart, input.selEnd);
  const str = String(text ?? '').replace(/\r\n?/g, '\n');
  return edit(input.text.slice(0, s) + str + input.text.slice(e), s + str.length, s + str.length);
}
const min = (e) => Math.min(e.selStart, e.selEnd);
const max = (e) => Math.max(e.selStart, e.selEnd);
const collapsed = (e) => e.selStart === e.selEnd;

const headingRe = /^(#{1,6})\s+(.*)$/;
const taskRe = /^(\s*)[-*+]\s+\[[ xX]\]\s(.*)$/;
const bulletRe = /^(\s*)[-*+]\s(.*)$/;
const orderedRe = /^(\s*)(\d+)[.)]\s(.*)$/;
const quoteRe = /^(\s*)>\s?(.*)$/;
const urlRe = /^https?:\/\/\S+$/;
const isWordChar = (c) => /[\p{L}\p{N}]/u.test(c);

function parseLine(line) {
  let m = headingRe.exec(line);
  if (m) return { indent: '', kind: 'HEADING', level: m[1].length, content: m[2] };
  m = taskRe.exec(line);
  if (m) return { indent: m[1], kind: 'TASK', level: 0, content: m[2] };
  m = bulletRe.exec(line);
  if (m) return { indent: m[1], kind: 'BULLET', level: 0, content: m[2] };
  m = orderedRe.exec(line);
  if (m) return { indent: m[1], kind: 'ORDERED', level: 0, content: m[3] };
  m = quoteRe.exec(line);
  if (m) return { indent: m[1], kind: 'QUOTE', level: 0, content: m[2] };
  const trimmed = line.replace(/^\s+/, '');
  return { indent: line.slice(0, line.length - trimmed.length), kind: 'NONE', level: 0, content: trimmed };
}

export function apply(input, action) {
  const len = input.text.length;
  const clamp = (v) => Math.max(0, Math.min(len, v));
  const e = edit(input.text, clamp(input.selStart), clamp(input.selEnd));
  switch (action) {
    case FormatAction.BOLD: return toggleWrap(expandToWord(e), '**', '**', 'negrito', false);
    case FormatAction.ITALIC: return toggleWrap(expandToWord(e), '*', '*', 'itálico', true);
    case FormatAction.STRIKE: return toggleWrap(expandToWord(e), '~~', '~~', 'tachado', false);
    case FormatAction.CODE: return code(e);
    case FormatAction.LINK: return link(expandToWord(e));
    case FormatAction.IMAGE: return image(e);
    case FormatAction.RULE: return rule(e);
    case FormatAction.TABLE: return table(e);
    case FormatAction.PARAGRAPH: return heading(e, 0);
    case FormatAction.H1: return heading(e, 1);
    case FormatAction.H2: return heading(e, 2);
    case FormatAction.H3: return heading(e, 3);
    case FormatAction.BULLET: return toggleList(e, 'BULLET');
    case FormatAction.ORDERED: return toggleList(e, 'ORDERED');
    case FormatAction.TASK: return toggleList(e, 'TASK');
    case FormatAction.QUOTE: return toggleList(e, 'QUOTE');
    case FormatAction.INDENT: return transformLines(e, (lines) => lines.map((l) => (l.trim() === '' ? l : '  ' + l)));
    case FormatAction.OUTDENT: return transformLines(e, (lines) => lines.map(outdentLine));
    default: return e;
  }
}

// ---------------------------------------------------------------- inline

function expandToWord(e) {
  if (!collapsed(e)) return e;
  let l = min(e);
  let r = max(e);
  while (l > 0 && isWordChar(e.text[l - 1])) l--;
  while (r < e.text.length && isWordChar(e.text[r])) r++;
  return l < r ? edit(e.text, l, r) : e;
}

function toggleWrap(e, a, b, placeholder, italic) {
  const text = e.text;
  const s = min(e);
  const en = max(e);
  const sel = text.slice(s, en);
  const isStar = (i) => i >= 0 && i < text.length && text[i] === '*';
  const singleStar = (i) => !isStar(i - 1) && !isStar(i + 1);

  // "**texto**" selecionado por inteiro -> remove os marcadores
  if (sel.length >= a.length + b.length && sel.startsWith(a) && sel.endsWith(b) &&
      (!italic || (singleStar(s) && singleStar(en - 1)))) {
    const inner = sel.slice(a.length, sel.length - b.length);
    return edit(text.slice(0, s) + inner + text.slice(en), s, s + inner.length);
  }

  // marcadores logo ao redor da seleção -> remove
  const before = text.slice(0, s);
  const after = text.slice(en);
  if (before.endsWith(a) && after.startsWith(b) && (!italic || (singleStar(s - a.length) && singleStar(en)))) {
    return edit(before.slice(0, before.length - a.length) + sel + after.slice(b.length), s - a.length, en - a.length);
  }

  const inner = sel || placeholder;
  return edit(before + a + inner + b + after, s + a.length, s + a.length + inner.length);
}

function code(e) {
  const sel = e.text.slice(min(e), max(e));
  if (sel.includes('\n')) {
    const open = '```\n';
    const close = '\n```';
    if (sel.startsWith(open) && sel.endsWith(close) && sel.length >= open.length + close.length) {
      const inner = sel.slice(open.length, sel.length - close.length);
      return edit(e.text.slice(0, min(e)) + inner + e.text.slice(max(e)), min(e), min(e) + inner.length);
    }
    return edit(e.text.slice(0, min(e)) + open + sel + close + e.text.slice(max(e)),
      min(e) + open.length, min(e) + open.length + sel.length);
  }
  return toggleWrap(expandToWord(e), '`', '`', 'código', false);
}

function link(e) {
  const s = min(e);
  const en = max(e);
  const sel = e.text.slice(s, en);
  const before = e.text.slice(0, s);
  const after = e.text.slice(en);
  if (sel === '') {
    const label = 'texto do link';
    return edit(`${before}[${label}](https://)${after}`, s + 1, s + 1 + label.length);
  }
  if (urlRe.test(sel)) return edit(`${before}[](${sel})${after}`, s + 1, s + 1);
  const urlStart = s + 1 + sel.length + 2;
  return edit(`${before}[${sel}](https://)${after}`, urlStart, urlStart + 'https://'.length);
}

function image(e) {
  const s = min(e);
  const en = max(e);
  const sel = e.text.slice(s, en);
  const before = e.text.slice(0, s);
  const after = e.text.slice(en);
  if (urlRe.test(sel)) return edit(`${before}![imagem](${sel})${after}`, s + 2, s + 8);
  const alt = sel || 'imagem';
  const urlStart = s + 2 + alt.length + 2;
  return edit(`${before}![${alt}](https://)${after}`, urlStart, urlStart + 'https://'.length);
}

function rule(e) {
  const before = e.text.slice(0, min(e));
  const after = e.text.slice(max(e));
  const prefix = before === '' || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const suffix = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const block = `${prefix}---${suffix}`;
  const cursor = before.length + block.length;
  return edit(before + block + after, cursor, cursor);
}

function table(e) {
  const before = e.text.slice(0, min(e));
  const after = e.text.slice(max(e));
  const prefix = before === '' || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const suffix = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const head = '| Coluna 1 | Coluna 2 |\n| --- | --- |\n| ';
  const block = `${prefix}${head}  |   |${suffix}`;
  const sel = before.length + prefix.length + head.length;
  return edit(before + block + after, sel, sel + 1);
}

// ----------------------------------------------------------------- linhas

/** Intervalo [início, fim) das linhas tocadas pela seleção. */
function lineRange(text, s, e) {
  const start = s === 0 ? 0 : text.lastIndexOf('\n', s - 1) + 1;
  const probe = e > s && e > 0 && text[e - 1] === '\n' ? e - 1 : e;
  const nl = text.indexOf('\n', probe);
  return [start, nl === -1 ? text.length : nl];
}

function transformLines(e, f) {
  const [start, end] = lineRange(e.text, min(e), max(e));
  const oldBlock = e.text.slice(start, end);
  const oldLines = oldBlock.split('\n');
  const newLines = f(oldLines);
  const newBlock = newLines.join('\n');
  const newText = e.text.slice(0, start) + newBlock + e.text.slice(end);
  const firstDelta = newLines[0].length - oldLines[0].length;
  const s = Math.max(start, min(e) + firstDelta);
  const en = collapsed(e) ? s : Math.max(s, Math.min(newText.length, max(e) + newBlock.length - oldBlock.length));
  return edit(newText, s, en);
}

/** Linhas afetadas por títulos/listas: todas, exceto vazias quando há mais de uma. */
function considered(lines) {
  if (lines.length === 1) return [0];
  return lines.map((_, i) => i).filter((i) => lines[i].trim() !== '');
}

function heading(e, level) {
  return transformLines(e, (lines) => {
    const idx = new Set(considered(lines));
    const parsed = lines.map(parseLine);
    const allSame = level > 0 && [...idx].every((i) => parsed[i].kind === 'HEADING' && parsed[i].level === level);
    return lines.map((line, i) => {
      if (!idx.has(i)) return line;
      if (level === 0 || allSame) return (parsed[i].kind !== 'HEADING' ? parsed[i].indent : '') + parsed[i].content;
      return '#'.repeat(level) + ' ' + parsed[i].content;
    });
  });
}

function toggleList(e, kind) {
  return transformLines(e, (lines) => {
    const idx = considered(lines);
    const parsed = lines.map(parseLine);
    const allSame = idx.every((i) => parsed[i].kind === kind);
    const order = new Map(idx.map((lineIndex, n) => [lineIndex, n + 1]));
    return lines.map((line, i) => {
      if (!order.has(i)) return line;
      const p = parsed[i];
      const indent = p.kind === 'HEADING' ? '' : p.indent;
      if (allSame) return indent + p.content;
      const prefix = kind === 'BULLET' ? '- ' : kind === 'TASK' ? '- [ ] ' : kind === 'QUOTE' ? '> ' : kind === 'ORDERED' ? `${order.get(i)}. ` : '';
      return indent + prefix + p.content;
    });
  });
}

function outdentLine(line) {
  if (line.startsWith('\t')) return line.slice(1);
  if (line.startsWith('  ')) return line.slice(2);
  if (line.startsWith(' ')) return line.slice(1);
  return line;
}

// --------------------------------------------------------------- teclado

/** Tab / Shift+Tab: recua/avança itens de lista e linhas selecionadas; fora de lista, insere 2 espaços. */
export function tab(input, outdent) {
  const multi = input.text.slice(min(input), max(input)).includes('\n');
  const [ls, le] = lineRange(input.text, min(input), max(input));
  const first = input.text.slice(ls, le).split('\n')[0];
  const kind = parseLine(first).kind;
  const inBlock = kind === 'BULLET' || kind === 'ORDERED' || kind === 'TASK' || kind === 'QUOTE';
  if (multi || inBlock) return apply(input, outdent ? FormatAction.OUTDENT : FormatAction.INDENT);
  if (outdent) return input;
  return edit(input.text.slice(0, min(input)) + '  ' + input.text.slice(max(input)), min(input) + 2, min(input) + 2);
}

/**
 * Chamado quando o texto muda por digitação. Se foi um único Enter dentro de uma lista/citação,
 * devolve o texto já com o marcador do próximo item (ou sem marcador, se o item estava vazio).
 */
export function smartEnter(old, next) {
  if (!collapsed(next) || next.text.length !== old.text.length + 1) return null;
  const p = next.selStart;
  if (p < 1 || p > next.text.length || next.text[p - 1] !== '\n') return null;
  if (next.text.slice(0, p - 1) + next.text.slice(p) !== old.text) return null;

  const lineStart = p - 2 < 0 ? 0 : next.text.lastIndexOf('\n', p - 2) + 1;
  const line = next.text.slice(lineStart, p - 1);
  const rest = next.text.slice(p).split('\n')[0];

  let prefix;
  let content;
  const task = taskRe.exec(line);
  const bullet = bulletRe.exec(line);
  const ordered = orderedRe.exec(line);
  const quote = quoteRe.exec(line);
  if (task) {
    const marker = /^\s*([-*+])/.exec(line)[1];
    prefix = task[1] + marker + ' [ ] ';
    content = task[2];
  } else if (bullet) {
    const marker = /^\s*([-*+])/.exec(line)[1];
    prefix = bullet[1] + marker + ' ';
    content = bullet[2];
  } else if (ordered) {
    const delimiter = /^\s*\d+([.)])/.exec(line)[1];
    prefix = ordered[1] + ((parseInt(ordered[2], 10) || 0) + 1) + delimiter + ' ';
    content = ordered[3];
  } else if (quote) {
    prefix = quote[1] + '> ';
    content = quote[2];
  } else {
    return null;
  }

  if (content.trim() === '' && rest === '') {
    // item vazio: sai da lista (remove o marcador e a quebra de linha recém-criada)
    return edit(next.text.slice(0, lineStart) + next.text.slice(p), lineStart, lineStart);
  }
  const text = next.text.slice(0, p) + prefix + next.text.slice(p);
  return edit(text, p + prefix.length, p + prefix.length);
}
