// Realce de sintaxe HTML (com CSS dentro de <style> e JavaScript dentro de <script>), linha a linha e com ESTADO.
// O estado no começo de cada linha (dentro de comentário, de uma tag, de <style>, de <script>, de template string…)
// permite desenhar só as linhas visíveis — o editor aguenta arquivos de qualquer tamanho.
//
// Estados (string curta):
//   T  texto HTML            C  comentário <!-- -->
//   G<nome>|<aspas>  dentro de uma tag (nome com "/" no início = tag de fechamento; aspas = valor aberto)
//   S<n> CSS (n = profundidade de chaves)   K<n> comentário CSS
//   J  JavaScript            L  comentário de bloco JS     Q  template string (crase)

const MAX_LEX = 200000; // linhas maiores que isso não são analisadas (estado inalterado)

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

const JS_KW = new Set(('const let var function return if else for while do switch case break continue new delete typeof instanceof in of class extends super this '
  + 'import export from default async await try catch finally throw yield static get set void with debugger').split(' '));
const JS_LIT = new Set(['true', 'false', 'null', 'undefined', 'NaN', 'Infinity']);

const RE_ENT = /&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/gi;
const RE_DOCTYPE = /<![a-z][^>]*(?:>|$)/iy;
const RE_TAG = /<(\/?)([A-Za-z][A-Za-z0-9:-]*)/y;
const RE_WS = /\s+/y;
const RE_ATTR = /[^\s=<>\/"']+/y;
const RE_EQ = /\s*=\s*/y;
const RE_UNQ = /[^\s<>"']+/y;
const RE_COLON = /\s*:(?!:)/y;
const RE_CSS = /\/\*|"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|#[\da-fA-F]{3,8}\b|(?:\d*\.)?\d+(?:%|[a-zA-Z]+)?|@[\w-]+|!\s*important|[\w-]+(?=\s*\()|-?[A-Za-z_][\w-]*|[.#][\w-]+|\s+|[\s\S]/y;
const RE_JS = /\/\/.*|\/\*|"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`|0[xX][\da-fA-F_]+n?|\d[\d_]*\.?\d*(?:[eE][+-]?\d+)?n?|[A-Za-z_$][\w$]*|\s+|[\s\S]/y;

let want = false;
let out = '';

function put(cls, s) {
  if (!want) return;
  out += cls ? `<span class="${cls}">${esc(s)}</span>` : esc(s);
}

function putText(s) {
  if (!want) return;
  if (s.indexOf('&') < 0) { out += esc(s); return; }
  let p = 0; let m;
  RE_ENT.lastIndex = 0;
  while ((m = RE_ENT.exec(s))) {
    if (m.index > p) out += esc(s.slice(p, m.index));
    out += `<span class="hl-he">${esc(m[0])}</span>`;
    p = m.index + m[0].length;
  }
  out += esc(s.slice(p));
}

/** Posição de "</nome" (sem diferenciar maiúsculas) a partir de i, ou -1. */
function indexOfClose(line, i, name) {
  let p = line.indexOf('</', i);
  while (p >= 0) {
    if (line.substr(p + 2, name.length).toLowerCase() === name) return p;
    p = line.indexOf('</', p + 2);
  }
  return -1;
}

function lexCss(line, i, end, st) {
  let depth = parseInt(st.slice(1), 10) || 0;
  let comment = st.charCodeAt(0) === 75;
  while (i < end) {
    if (comment) {
      const e = line.indexOf('*/', i);
      if (e < 0 || e + 2 > end) { put('hl-hc', line.slice(i, end)); return 'K' + depth; }
      put('hl-hc', line.slice(i, e + 2)); i = e + 2; comment = false; continue;
    }
    RE_CSS.lastIndex = i;
    const m = RE_CSS.exec(line);
    let t = m[0];
    if (i + t.length > end) t = t.slice(0, end - i);
    const c0 = t.charCodeAt(0);
    if (t === '/*') { put('hl-hc', t); comment = true; i += 2; continue; }
    if (c0 === 34 || c0 === 39) put('hl-hv', t);
    else if (c0 === 123) { depth++; put(null, t); }
    else if (c0 === 125) { depth = Math.max(0, depth - 1); put(null, t); }
    else if (c0 === 64 || (c0 === 33 && t.length > 1)) put('hl-hk', t);
    else if (c0 === 35 && t.length >= 4 && /^#[\da-fA-F]+$/.test(t)) put(depth > 0 ? 'hl-hn' : 'hl-ht', t);
    else if ((c0 === 46 || c0 === 35) && t.length > 1 && !/^\.\d/.test(t)) put('hl-ht', t);
    else if ((c0 >= 48 && c0 <= 57) || (c0 === 46 && t.length > 1)) put('hl-hn', t);
    else if (/^-?[A-Za-z_]/.test(t)) {
      const after = i + t.length;
      if (line.charCodeAt(after) === 40 || /^\s*\(/.test(line.slice(after, after + 4))) put('hl-hf', t);
      else {
        RE_COLON.lastIndex = after;
        if (depth > 0 && RE_COLON.test(line)) put('hl-ha', t);
        else put(depth === 0 ? 'hl-ht' : null, t);
      }
    } else put(null, t);
    i += t.length;
  }
  return 'S' + depth;
}

function lexJs(line, i, end, st) {
  let k = st.charCodeAt(0); // 74 J, 76 L, 81 Q
  while (i < end) {
    if (k === 76) {
      const e = line.indexOf('*/', i);
      if (e < 0 || e + 2 > end) { put('hl-hc', line.slice(i, end)); return 'L'; }
      put('hl-hc', line.slice(i, e + 2)); i = e + 2; k = 74; continue;
    }
    if (k === 81) {
      let e = -1;
      for (let j = i; j < end; j++) {
        const c = line.charCodeAt(j);
        if (c === 92) { j++; continue; }
        if (c === 96) { e = j; break; }
      }
      if (e < 0) { put('hl-hv', line.slice(i, end)); return 'Q'; }
      put('hl-hv', line.slice(i, e + 1)); i = e + 1; k = 74; continue;
    }
    RE_JS.lastIndex = i;
    const m = RE_JS.exec(line);
    let t = m[0];
    if (i + t.length > end) t = t.slice(0, end - i);
    const c0 = t.charCodeAt(0);
    if (c0 === 47 && t.charCodeAt(1) === 47) put('hl-hc', t);
    else if (t === '/*') { put('hl-hc', t); k = 76; }
    else if (c0 === 34 || c0 === 39) put('hl-hv', t);
    else if (c0 === 96) { put('hl-hv', t); k = 81; }
    else if (c0 >= 48 && c0 <= 57) put('hl-hn', t);
    else if (/^[A-Za-z_$]/.test(t)) {
      if (JS_KW.has(t)) put('hl-hk', t);
      else if (JS_LIT.has(t)) put('hl-hn', t);
      else if (line.charCodeAt(i + t.length) === 40) put('hl-hf', t);
      else put(null, t);
    } else put(null, t);
    i += t.length;
  }
  return String.fromCharCode(k);
}

/**
 * Analisa UMA linha a partir do estado `st`. Devolve o estado do fim da linha.
 * Com `wantHtml`, o HTML realçado fica disponível em lastHtml(); sem ele, só o estado é calculado (rápido).
 */
export function lexLine(line, st, wantHtml) {
  want = !!wantHtml; out = '';
  const n = line.length;
  if (n > MAX_LEX) { if (want) out = esc(line); return st; }
  let i = 0;
  while (i < n) {
    const k = st.charCodeAt(0);
    if (k === 84) { // T
      const lt = line.indexOf('<', i);
      if (lt < 0) { putText(line.slice(i)); i = n; break; }
      if (lt > i) putText(line.slice(i, lt));
      i = lt;
      if (line.startsWith('<!--', i)) {
        const e = line.indexOf('-->', i + 4);
        if (e < 0) { put('hl-hc', line.slice(i)); i = n; st = 'C'; } else { put('hl-hc', line.slice(i, e + 3)); i = e + 3; }
        continue;
      }
      RE_DOCTYPE.lastIndex = i;
      let m = RE_DOCTYPE.exec(line);
      if (m) { put('hl-hd', m[0]); i += m[0].length; continue; }
      RE_TAG.lastIndex = i;
      m = RE_TAG.exec(line);
      if (m) { put('hl-hb', '<' + m[1]); put('hl-ht', m[2]); i += m[0].length; st = 'G' + m[1] + m[2].toLowerCase() + '|'; continue; }
      put(null, '<'); i++;
    } else if (k === 67) { // C
      const e = line.indexOf('-->', i);
      if (e < 0) { put('hl-hc', line.slice(i)); i = n; } else { put('hl-hc', line.slice(i, e + 3)); i = e + 3; st = 'T'; }
    } else if (k === 71) { // G (dentro de uma tag)
      const bar = st.indexOf('|');
      const name = st.slice(1, bar);
      const q = st.slice(bar + 1);
      if (q) {
        const e = line.indexOf(q, i);
        if (e < 0) { put('hl-hv', line.slice(i)); i = n; } else { put('hl-hv', line.slice(i, e + 1)); i = e + 1; st = 'G' + name + '|'; }
        continue;
      }
      RE_WS.lastIndex = i;
      let m = RE_WS.exec(line);
      if (m) { put(null, m[0]); i += m[0].length; continue; }
      const c = line.charCodeAt(i);
      if (c === 62 || (c === 47 && line.charCodeAt(i + 1) === 62)) { // > ou />
        const len = c === 62 ? 1 : 2;
        put('hl-hb', line.slice(i, i + len)); i += len;
        st = c === 47 ? 'T' : name === 'style' ? 'S0' : name === 'script' ? 'J' : 'T';
        continue;
      }
      if (c === 60) { st = 'T'; continue; } // "<" dentro de tag: tag malformada, recomeça
      RE_ATTR.lastIndex = i;
      m = RE_ATTR.exec(line);
      if (m) {
        put('hl-ha', m[0]); i += m[0].length;
        RE_EQ.lastIndex = i;
        const eq = RE_EQ.exec(line);
        if (eq) {
          put(null, eq[0]); i += eq[0].length;
          const qc = line[i];
          if (qc === '"' || qc === "'") {
            const e = line.indexOf(qc, i + 1);
            if (e < 0) { put('hl-hv', line.slice(i)); i = n; st = 'G' + name + '|' + qc; } else { put('hl-hv', line.slice(i, e + 1)); i = e + 1; }
          } else {
            RE_UNQ.lastIndex = i;
            const u = RE_UNQ.exec(line);
            if (u) { put('hl-hv', u[0]); i += u[0].length; }
          }
        }
        continue;
      }
      put(null, line[i]); i++;
    } else if (k === 83 || k === 75) { // S / K (CSS)
      const e = indexOfClose(line, i, 'style');
      const end = e < 0 ? n : e;
      st = lexCss(line, i, end, st);
      i = end;
      if (e >= 0) st = 'T';
    } else if (k === 74 || k === 76 || k === 81) { // J / L / Q (JS)
      const e = indexOfClose(line, i, 'script');
      const end = e < 0 ? n : e;
      st = lexJs(line, i, end, st);
      i = end;
      if (e >= 0) st = 'T';
    } else { st = 'T'; }
  }
  return st;
}

export function lastHtml() { return out; }

/** Classifica o estado: 'text' | 'tag' | 'attr' | 'comment' | 'css' | 'js'. */
export function stateKind(st) {
  switch (st[0]) {
    case 'T': return 'text';
    case 'C': return 'comment';
    case 'G': return st.endsWith('|') ? 'tag' : 'attr';
    case 'S': case 'K': return 'css';
    default: return 'js';
  }
}

/** Nome da tag aberta em um estado G (vazio para tags de fechamento). */
export function openTagName(st) {
  if (st[0] !== 'G') return '';
  const name = st.slice(1, st.indexOf('|'));
  return name[0] === '/' ? '' : name;
}

/** Índice de linhas com estados, atualizado de forma incremental a cada edição. */
export class SyntaxIndex {
  constructor() { this.reset(''); }

  reset(text) {
    this.text = text;
    this.lines = text.split('\n');
    this.states = new Array(this.lines.length + 1);
    this.starts = new Array(this.lines.length);
    this.states[0] = 'T';
    let o = 0;
    for (let i = 0; i < this.lines.length; i++) {
      this.starts[i] = o; o += this.lines[i].length + 1;
      this.states[i + 1] = lexLine(this.lines[i], this.states[i], false);
    }
  }

  /** Atualiza o índice para `text`, reanalisando só o trecho alterado (e o que ele afeta). */
  update(text) {
    if (text === this.text) return;
    const old = this.lines;
    const oldStates = this.states;
    const lines = text.split('\n');
    const nOld = old.length; const nNew = lines.length;
    let a = 0;
    const lim = Math.min(nOld, nNew);
    while (a < lim && old[a] === lines[a]) a++;
    let s = 0;
    while (s < lim - a && old[nOld - 1 - s] === lines[nNew - 1 - s]) s++;
    const states = new Array(nNew + 1);
    for (let i = 0; i <= a && i <= nNew; i++) states[i] = oldStates[i];
    let cur = states[a];
    let i = a;
    for (; i < nNew; i++) {
      states[i] = cur;
      const afterChanged = i >= nNew - s; // já dentro do trecho que não mudou
      if (afterChanged) {
        const oi = i - (nNew - nOld);
        if (oldStates[oi] === cur) { for (let j = i; j <= nNew; j++) states[j] = oldStates[j - (nNew - nOld)]; cur = null; break; }
      }
      cur = lexLine(lines[i], cur, false);
    }
    if (cur !== null) states[nNew] = cur;
    const starts = new Array(nNew);
    let o = 0;
    for (let k = 0; k < nNew; k++) { starts[k] = o; o += lines[k].length + 1; }
    this.text = text; this.lines = lines; this.states = states; this.starts = starts;
  }

  get length() { return this.lines.length; }

  /** HTML realçado de uma linha. */
  lineHtml(i) { lexLine(this.lines[i], this.states[i], true); return out; }

  /** Estado no meio da linha i, na coluna `col`. */
  stateAt(i, col) {
    const line = this.lines[i] ?? '';
    return lexLine(col >= line.length ? line : line.slice(0, col), this.states[i] || 'T', false);
  }

  /** Linha que contém o deslocamento `off` (busca binária). */
  lineOf(off) {
    const st = this.starts;
    let lo = 0; let hi = st.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (st[mid] <= off) lo = mid; else hi = mid - 1;
    }
    return lo;
  }
}
