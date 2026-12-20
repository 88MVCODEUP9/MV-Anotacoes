// Editor Markdown: textarea + camada de realce ao vivo, barra de formatação, localizar/substituir,
// menu "/", desfazer/refazer com agrupamento de digitação, Enter inteligente e etiquetas.
import { h, debounce } from './dom.js';
import { icon } from './icons.js';
import { apply, tab, smartEnter, FormatAction as A, edit } from '../domain/formatter.js';
import { History, EditCoalescing } from '../domain/history.js';
import { spans, lineHtmlList } from '../domain/highlighter.js'
import { htmlHighlightLines } from '../domain/html.js';
import { findAll, replaceAt, replaceAll } from '../domain/findreplace.js';
import { counts, selectionCounts, parseTags } from '../domain/exporter.js';
import { norm } from '../domain/search.js';

const PLAIN_AT = 400000; // acima disso o realce é desligado para manter a digitação fluida
const NATIVE_SIZING = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');

const TOOLS = [
  ['BOLD', 'bold', 'Negrito (Ctrl+B)'], ['ITALIC', 'italic', 'Itálico (Ctrl+I)'], ['STRIKE', 'strike', 'Tachado'],
  null,
  ['BULLET', 'list', 'Lista'], ['ORDERED', 'ordered', 'Lista numerada'], ['TASK', 'task', 'Lista de tarefas'], ['QUOTE', 'quote', 'Citação'],
  ['OUTDENT', 'outdent', 'Diminuir recuo (Shift+Tab)'], ['INDENT', 'indent', 'Aumentar recuo (Tab)'],
  null,
  ['CODE', 'code', 'Código (Ctrl+E)'], ['LINK', 'link', 'Link (Ctrl+Shift+K)'], ['TABLE', 'table', 'Tabela'], ['RULE', 'rule', 'Linha divisória'],
  null,
  ['ATTACH', 'image', 'Anexar imagem ou arquivo'], ['DRAW', 'draw', 'Desenhar'],
];

const SLASH = [
  { key: 'h1', label: 'Título 1', icon: 'type', run: (e) => apply(e, A.H1) },
  { key: 'h2', label: 'Título 2', icon: 'type', run: (e) => apply(e, A.H2) },
  { key: 'h3', label: 'Título 3', icon: 'type', run: (e) => apply(e, A.H3) },
  { key: 'lista', label: 'Lista', icon: 'list', run: (e) => apply(e, A.BULLET) },
  { key: 'numerada', label: 'Lista numerada', icon: 'ordered', run: (e) => apply(e, A.ORDERED) },
  { key: 'tarefas', label: 'Lista de tarefas', icon: 'task', run: (e) => apply(e, A.TASK) },
  { key: 'citacao', label: 'Citação', icon: 'quote', run: (e) => apply(e, A.QUOTE) },
  { key: 'codigo', label: 'Bloco de código', icon: 'code', run: (e) => { const t = e.text.slice(0, e.selStart) + '```\n\n```' + e.text.slice(e.selEnd); const p = e.selStart + 4; return edit(t, p, p); } },
  { key: 'tabela', label: 'Tabela', icon: 'table', run: (e) => apply(e, A.TABLE) },
  { key: 'divisoria', label: 'Linha divisória', icon: 'rule', run: (e) => apply(e, A.RULE) },
  { key: 'link', label: 'Link', icon: 'link', run: (e) => apply(e, A.LINK) },
  { key: 'data', label: 'Data de hoje', icon: 'calendar', run: (e) => ins(e, new Date().toLocaleDateString('pt-BR')) },
  { key: 'hora', label: 'Hora agora', icon: 'clock', run: (e) => ins(e, new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })) },
  { key: 'anexo', label: 'Anexar imagem/arquivo', icon: 'image', external: 'attach' },
  { key: 'desenho', label: 'Desenhar', icon: 'draw', external: 'draw' },
];

function ins(e, str) {
  const t = e.text.slice(0, e.selStart) + str + e.text.slice(e.selEnd);
  const p = e.selStart + str.length;
  return edit(t, p, p);
}

export class Editor {
  constructor({ onBody, onTitle, onTags, onExternal, onFiles, onSelectionInfo }) {
    this.cb = { onBody, onTitle, onTags, onExternal, onFiles, onSelectionInfo };
    this.hist = new History(edit('', 0, 0));
    this.plain = false;
    this.hlLines = [];
    this.prevKind = null;
    this.lastEditAt = 0;
    this.readOnly = false;
    this.find = { open: false, query: '', replace: '', matches: [], cur: -1 };
    this.slash = { open: false, items: [], index: 0, start: 0 };
    this.tags = [];
    this.composing = false;
    this.docKind = 'md';
    this.build();
  }

  // ------------------------------------------------------------------ DOM
  build() {
    this.title = h('textarea', { class: 'ed-title', rows: '1', placeholder: 'Título da nota', 'aria-label': 'Título da nota', autocomplete: 'off', enterkeyhint: 'next', spellcheck: 'true' });
    this.title.addEventListener('input', () => {
      if (this.title.value.includes('\n')) this.title.value = this.title.value.replace(/\s*\n+\s*/g, ' ');
      this.sizeTitle();
      this.cb.onTitle?.(this.title.value);
    });
    this.title.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.focus(); } });

    this.tagBox = h('div', { class: 'ed-tags' });
    this.tagInput = h('input', { class: 'tag-input', type: 'text', placeholder: 'Etiqueta…', 'aria-label': 'Adicionar etiqueta', enterkeyhint: 'done' });
    this.tagInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); this.addTagFromInput(); }
      else if (e.key === 'Backspace' && !this.tagInput.value && this.tags.length) { this.setTags(this.tags.slice(0, -1), true); }
    });
    this.tagInput.addEventListener('blur', () => this.addTagFromInput());

    this.headingSelect = h('select', { class: 'ed-heading', 'aria-label': 'Estilo do parágrafo', title: 'Estilo do parágrafo' },
      h('option', { value: '', text: 'Estilo' }), h('option', { value: 'PARAGRAPH', text: 'Texto normal' }),
      h('option', { value: 'H1', text: 'Título 1' }), h('option', { value: 'H2', text: 'Título 2' }), h('option', { value: 'H3', text: 'Título 3' }));
    this.headingSelect.addEventListener('change', () => { const v = this.headingSelect.value; this.headingSelect.value = ''; if (v) this.format(v); });

    this.toolbar = h('div', { class: 'ed-toolbar', role: 'toolbar', 'aria-label': 'Formatação' }, this.headingSelect);
    for (const t of TOOLS) {
      if (!t) { this.toolbar.append(h('span', { class: 'tb-sep' })); continue; }
      const [action, ic, label] = t;
      this.toolbar.append(h('button', {
        type: 'button', class: 'tb-btn', title: label, 'aria-label': label, html: icon(ic, 18), dataset: { action },
        onmousedown: (e) => e.preventDefault(),
        onclick: () => this.format(action),
      }));
    }

    this.htmlToolbar = h('div', { class: 'ed-toolbar html-toolbar', role: 'toolbar', 'aria-label': 'Ferramentas HTML' },
      h('span', { class: 'tb-label', text: 'HTML' }),
      h('button', { type: 'button', class: 'tb-btn', title: 'Recuar (Shift+Tab)', 'aria-label': 'Recuar', html: icon('outdent', 18), onmousedown: (e) => e.preventDefault(), onclick: () => this.indentSelection(true) }),
      h('button', { type: 'button', class: 'tb-btn', title: 'Avançar (Tab)', 'aria-label': 'Avançar', html: icon('indent', 18), onmousedown: (e) => e.preventDefault(), onclick: () => this.indentSelection(false) }),
      h('button', { type: 'button', class: 'tb-btn', title: 'Inserir <div>', 'aria-label': 'Inserir div', html: icon('code', 18), onmousedown: (e) => e.preventDefault(), onclick: () => this.wrapSelection('<div>\n', '\n</div>') }),
      h('button', { type: 'button', class: 'tb-btn', title: 'Inserir parágrafo', 'aria-label': 'Inserir parágrafo', html: icon('type', 18), onmousedown: (e) => e.preventDefault(), onclick: () => this.wrapSelection('<p>', '</p>') }),
      h('button', { type: 'button', class: 'tb-btn', title: 'Inserir link', 'aria-label': 'Inserir link', html: icon('link', 18), onmousedown: (e) => e.preventDefault(), onclick: () => this.wrapSelection('<a href=\"https://\">', '</a>') }),
      h('button', { type: 'button', class: 'tb-btn', title: 'Inserir imagem', 'aria-label': 'Inserir imagem', html: icon('image', 18), onmousedown: (e) => e.preventDefault(), onclick: () => this.insertSnippet('<img src=\"\" alt=\"\">') }),
      h('span', { class: 'tb-sep' }),
      h('span', { class: 'muted small', text: 'Editor de código (HTML/CSS/JS)' }));

    // localizar e substituir
    this.findInput = h('input', { class: 'field sm', type: 'search', placeholder: 'Localizar', 'aria-label': 'Localizar', enterkeyhint: 'search' });
    this.replaceInput = h('input', { class: 'field sm', type: 'text', placeholder: 'Substituir por', 'aria-label': 'Substituir por' });
    this.findCount = h('span', { class: 'find-count', text: '' });
    this.findbar = h('div', { class: 'ed-findbar', hidden: true },
      h('div', { class: 'fb-row' }, this.findInput, this.findCount,
        h('button', { type: 'button', class: 'icon-btn sm', title: 'Resultado anterior', 'aria-label': 'Resultado anterior', html: icon('up', 18), onclick: () => this.findStep(-1) }),
        h('button', { type: 'button', class: 'icon-btn sm', title: 'Próximo resultado', 'aria-label': 'Próximo resultado', html: icon('down', 18), onclick: () => this.findStep(1) }),
        h('button', { type: 'button', class: 'icon-btn sm', title: 'Fechar busca', 'aria-label': 'Fechar busca', html: icon('x', 18), onclick: () => this.closeFind() })),
      h('div', { class: 'fb-row' }, this.replaceInput,
        h('button', { type: 'button', class: 'btn sm', text: 'Substituir', onclick: () => this.replaceOne() }),
        h('button', { type: 'button', class: 'btn sm', text: 'Todas', onclick: () => this.replaceEvery() })));
    this.findInput.addEventListener('input', () => { this.find.query = this.findInput.value; this.refreshFind(true); });
    this.replaceInput.addEventListener('input', () => { this.find.replace = this.replaceInput.value; });
    this.findInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.findStep(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') this.closeFind(); });
    this.replaceInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.replaceOne(); } if (e.key === 'Escape') this.closeFind(); });

    // área de texto com camada de realce
    this.gutter = h('pre', { class: 'ed-gutter', 'aria-hidden': 'true' });
    this.hl = h('pre', { class: 'ed-hl', 'aria-hidden': 'true' });
    this.ta = h('textarea', {
      class: 'ed-ta', 'aria-label': 'Texto da nota', spellcheck: 'true', autocapitalize: 'sentences', autocomplete: 'off', autocorrect: 'on', rows: '1',
      placeholder: 'Escreva em Markdown… (digite / para comandos)',
    });
    this.codeStack = h('div', { class: 'ed-code' }, this.hl, this.ta);
    this.wrap = h('div', { class: 'ed-wrap' }, this.gutter, this.codeStack);
    this.slashBox = h('div', { class: 'ed-slash', role: 'listbox', hidden: true });
    this.scroll = h('div', { class: 'ed-scroll' }, this.wrap);
    this.scroll.addEventListener('pointerdown', (e) => {
      if (e.target === this.scroll && !this.readOnly) { e.preventDefault(); this.ta.focus(); const n = this.ta.value.length; this.ta.setSelectionRange(n, n); }
    });

    this.status = h('div', { class: 'ed-status' }, h('span', { class: 'st-counts' }), h('span', { class: 'st-save', text: 'Salvo' }));
    this.stCounts = this.status.firstChild;
    this.stSave = this.status.lastChild;

    this.head = h('div', { class: 'ed-head' }, this.title, this.tagBox);
    this.root = h('div', { class: 'editor' }, this.head, this.toolbar, this.htmlToolbar, this.findbar, this.scroll, this.slashBox, this.status);

    this.bindTextarea();
    this.renderTags();
    if (!NATIVE_SIZING && typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (this.scroll.clientWidth) this.autosize(); }).observe(this.scroll);
  }

  bindTextarea() {
    const ta = this.ta;
    ta.addEventListener('input', (e) => this.onInput(e));
    ta.addEventListener('compositionstart', () => { this.composing = true; });
    ta.addEventListener('compositionend', () => { this.composing = false; this.onInput({ inputType: 'insertCompositionText' }); });
    ta.addEventListener('beforeinput', (e) => {
      if (e.inputType === 'historyUndo') { e.preventDefault(); this.undo(); }
      else if (e.inputType === 'historyRedo') { e.preventDefault(); this.redo(); }
    });
    ta.addEventListener('keydown', (e) => this.onKey(e));
    for (const ev of ['keyup', 'pointerup', 'select', 'focus']) ta.addEventListener(ev, () => this.onSelection());
    ta.addEventListener('blur', () => this.closeSlash());
    ta.addEventListener('paste', (e) => {
      const files = [...(e.clipboardData?.files || [])];
      if (files.length && this.cb.onFiles) { e.preventDefault(); this.cb.onFiles(files); }
    });
    ta.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
    ta.addEventListener('drop', (e) => {
      const files = [...(e.dataTransfer?.files || [])];
      if (files.length && this.cb.onFiles) { e.preventDefault(); this.cb.onFiles(files); }
    });
    ta.addEventListener('scroll', () => this.syncScroll());
    this.scheduleHl = debounce(() => this.renderHl(), 16);
  }

  // ------------------------------------------------------------ estado/carga
  setDocKind(kind = 'md') {
    this.docKind = kind === 'html' ? 'html' : 'md';
    const isHtml = this.docKind === 'html';
    this.root.classList.toggle('kind-html', isHtml);
    this.root.classList.toggle('kind-md', !isHtml);
    this.toolbar.hidden = isHtml;
    this.htmlToolbar.hidden = !isHtml;
    this.ta.placeholder = isHtml ? 'Escreva seu HTML aqui…' : 'Escreva em Markdown… (digite / para comandos)';
    this.ta.spellcheck = isHtml ? false : this.ta.spellcheck;
    this.ta.setAttribute('autocapitalize', isHtml ? 'off' : 'sentences');
    this.ta.setAttribute('autocorrect', isHtml ? 'off' : 'on');
  }

  load(note) {
    this.setDocKind(note?.kind || 'md');
    this.title.value = note.title || '';
    const text = (note.body || '').replace(/\r\n?/g, '\n');
    this.ta.value = text;
    this.hist = new History(edit(text, 0, 0));
    this.prevKind = null;
    this.find.matches = []; this.find.cur = -1;
    this.setTags(note.tags || [], false);
    this.closeSlash();
    this.afterChange(false);
    this.setReadOnly(note.trashed != null);
    this.ta.scrollTop = 0;
    this.scroll.scrollTop = 0;
    if (this.find.open) this.refreshFind(false);
  }

  setReadOnly(ro) {
    this.readOnly = ro;
    this.ta.readOnly = ro;
    this.title.readOnly = ro;
    this.tagInput.disabled = ro;
    this.toolbar.classList.toggle('disabled', ro);
    for (const b of this.toolbar.querySelectorAll('button,select')) b.disabled = ro;
    this.root.classList.toggle('readonly', ro);
  }

  setPrefs(prefs) {
    this.root.style.setProperty('--ed-size', prefs.fontSize + 'px');
    this.root.dataset.font = prefs.editorFont;
    this.ta.spellcheck = !!prefs.spellcheck;
  }

  setSaveState(s) { this.stSave.textContent = s === 'saving' ? 'Salvando…' : 'Salvo'; this.stSave.dataset.state = s; }
  getText() { return this.ta.value; }
  focus() { if (!this.readOnly) this.ta.focus({ preventScroll: false }); }
  get canUndo() { return this.hist.canUndo; }
  get canRedo() { return this.hist.canRedo; }

  // ---------------------------------------------------------------- edição
  read() { return edit(this.ta.value, this.ta.selectionStart, this.ta.selectionEnd); }
  write(e) {
    this.ta.value = e.text;
    this.ta.setSelectionRange(e.selStart, e.selEnd);
  }

  /** Aplica uma edição programática (formatação, substituição…) como passo de desfazer. */
  commit(next, { merge = false } = {}) {
    this.write(next);
    this.hist.push(next, merge);
    this.prevKind = null;
    this.afterChange(true);
  }

  onInput(e) {
    if (this.readOnly) return;
    if (this.composing || e.isComposing) { this.scheduleHl(); this.autosize(); return; }
    const oldState = this.hist.current;
    let next = this.read();
    let continued = false;
    // Enter dentro de lista/citação continua a lista (apenas Markdown) / indentação HTML
    if (this.docKind === 'md') {
      const cont = smartEnter(oldState, next);
      if (cont) { next = cont; this.write(next); continued = true; }
    } else {
      const cont = this.smartEnterHtml(oldState, next);
      if (cont) { next = cont; this.write(next); continued = true; }
    }
    const now = performance.now();
    const kind = EditCoalescing.classify(oldState.text, next.text);
    const merge = !continued && EditCoalescing.canMerge(this.prevKind, oldState.text, next.text, now - this.lastEditAt);
    this.hist.push(next, merge);
    this.prevKind = kind;
    this.lastEditAt = now;
    this.afterChange(true);
    if (this.docKind === 'md') this.detectSlash();
  }

  afterChange(notify) {
    this.autosize();
    this.renderHl();
    this.updateStatus();
    if (this.find.open) this.refreshFind(false);
    if (notify) this.cb.onBody?.(this.ta.value);
  }

  sizeTitle() {
    if (NATIVE_SIZING) return;
    this.title.style.height = 'auto';
    this.title.style.height = this.title.scrollHeight + 'px';
  }

  // Com field-sizing (Chrome/WebView 123+) o navegador ajusta a altura sozinho; senão medimos aqui.
  autosize() {
    if (NATIVE_SIZING) return;
    this.sizeTitle();
    this.ta.style.height = 'auto';
    this.ta.style.height = this.ta.scrollHeight + 'px';
  }

  syncScroll() {
    // gutter is in normal flow but should stay aligned visually via same line metrics;
    // nothing to sync horizontally because both are in same wrap.
  }

  /** Atualiza a camada de realce trocando só as linhas que mudaram. */
  renderHl() {
    const text = this.ta.value;
    const plain = this.docKind !== 'html' && text.length > PLAIN_AT;
    if (plain !== this.plain) {
      this.plain = plain;
      this.root.classList.toggle('plain', plain);
      this.hlLines = [];
      this.hl.replaceChildren();
    }
    this.renderGutter();
    if (plain) {
      this.hl.replaceChildren();
      return;
    }
    const lines = text.split('\n');
    let next;
    if (this.docKind === 'html') {
      next = this.htmlLineHtmlList(lines);
    } else {
      next = lineHtmlList(lines, spans(text), this.find.open ? this.find.matches : [], this.find.cur);
    }
    const prev = this.hlLines || [];
    let a = 0;
    while (a < prev.length && a < next.length && prev[a] === next[a]) a++;
    let pe = prev.length;
    let ne = next.length;
    while (pe > a && ne > a && prev[pe - 1] === next[ne - 1]) { pe--; ne--; }
    const kids = this.hl.children;
    for (let i = pe - 1; i >= a; i--) kids[i].remove();
    if (ne > a) {
      const frag = document.createDocumentFragment();
      for (let i = a; i < ne; i++) { const d = document.createElement('div'); d.innerHTML = next[i] || '<br>'; frag.append(d); }
      this.hl.insertBefore(frag, kids[a] || null);
    }
    this.hlLines = next;
    // memória do desfazer: menos passos guardados em notas muito grandes
    this.hist.limit = Math.max(40, Math.min(500, Math.floor(4e6 / Math.max(1, text.length))));
  }

  htmlLineHtmlList(lines) {
    // apply find highlights by wrapping matches after syntax highlighting? Simpler: do syntax then overlay find markers via string replace on plain segments is hard.
    // We'll do: compute syntax html per line, then if find open, overlay by rebuilding from raw line with find spans.
    const base = htmlHighlightLines(lines.join('\n'));
    if (!this.find.open || !this.find.matches.length) return base;
    // For simplicity/correctness with find, fall back to plain escaped + find marks when searching in HTML mode.
    const text = lines.join('\n');
    return this.plainFindLines(lines, this.find.matches, this.find.cur, text);
  }

  plainFindLines(lines, finds, current, full) {
    // Build per-line ranges
    const starts = [];
    let o = 0;
    for (let i = 0; i < lines.length; i++) { starts.push(o); o += lines[i].length + 1; }
    const esc = (s) => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    return lines.map((line, li) => {
      const ls = starts[li]; const le = ls + line.length;
      const lineFinds = [];
      finds.forEach((f, idx) => { if (f.end > ls && f.start < le) lineFinds.push({ start: Math.max(0, f.start - ls), end: Math.min(line.length, f.end - ls), cur: idx === current }); });
      if (!lineFinds.length) return esc(line);
      lineFinds.sort((a,b)=>a.start-b.start);
      let out = ''; let p = 0;
      for (const f of lineFinds) { if (f.start < p) continue; out += esc(line.slice(p, f.start)); out += `<span class="${f.cur ? 'hl-find-cur' : 'hl-find'}">${esc(line.slice(f.start, f.end))}</span>`; p = f.end; }
      out += esc(line.slice(p));
      return out;
    });
  }

  renderGutter() {
    const n = (this.ta.value.match(/\n/g)?.length || 0) + 1;
    if (this._gutterCount === n) return;
    this._gutterCount = n;
    let out = '';
    for (let i = 1; i <= n; i++) out += `<span>${i}</span>`;
    this.gutter.innerHTML = out;
  }

  updateStatus() {
    const a = this.ta.selectionStart;
    const b = this.ta.selectionEnd;
    this.stCounts.textContent = (a !== b ? selectionCounts(this.ta.value.slice(a, b)) : counts(this.ta.value)) + (this.plain ? ' · realce desligado (nota muito grande)' : '');
  }

  onSelection() {
    const e = this.read();
    if (e.text === this.hist.current.text) this.hist.replaceCurrent(e);
    this.updateStatus();
    this.cb.onSelectionInfo?.(e);
  }

  format(action) {
    if (this.readOnly) return;
    if (action === 'ATTACH' || action === 'DRAW') { this.cb.onExternal?.(action.toLowerCase()); return; }
    const next = apply(this.read(), action);
    this.ta.focus({ preventScroll: true });
    this.commit(next);
    this.cb.onSelectionInfo?.(next);
  }

  /** Insere texto no cursor (usado para anexos e desenhos). */
  insertAtCursor(str) {
    if (this.readOnly) return;
    let e = this.read();
    // coloca em linha própria se o cursor estiver no meio de um texto
    const before = e.text.slice(0, e.selStart);
    const needsBreak = before.length > 0 && !before.endsWith('\n');
    e = ins(e, (needsBreak ? '\n' : '') + str + '\n');
    this.commit(e);
    this.ta.focus({ preventScroll: true });
  }

  undo() {
    const prev = this.hist.undo();
    if (!prev) return;
    this.write(prev); this.prevKind = null; this.afterChange(true);
  }
  redo() {
    const next = this.hist.redo();
    if (!next) return;
    this.write(next); this.prevKind = null; this.afterChange(true);
  }

  /** Rola o editor até a posição (caractere) indicada, medindo a camada de realce. */
  revealOffset(off) {
    const probe = this.hl.cloneNode(false);
    probe.textContent = this.ta.value.slice(0, off) + '\u200b';
    probe.style.visibility = 'hidden';
    probe.style.height = 'auto';
    probe.style.inset = 'auto';
    probe.style.top = '0';
    this.wrap.append(probe);
    const y = probe.offsetHeight;
    probe.remove();
    this.ta.setSelectionRange(off, off);
    this.scroll.scrollTo({ top: Math.max(0, y - 80), behavior: 'smooth' });
  }

  replaceAllText(text) {
    this.commit(edit(text, Math.min(this.ta.selectionStart, text.length)));
  }

  // --------------------------------------------------------------- teclado
  onKey(e) {
    if (this.slash.open) {
      if (e.key === 'ArrowDown') { e.preventDefault(); this.moveSlash(1); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); this.moveSlash(-1); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); this.runSlash(this.slash.index); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.closeSlash(); return; }
    }
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && !e.altKey) {
      if (this.docKind === 'md') {
        let action = null;
        if (k === 'b' && !e.shiftKey) action = A.BOLD;
        else if (k === 'i' && !e.shiftKey) action = A.ITALIC;
        else if (k === 'e' && !e.shiftKey) action = A.CODE;
        else if (k === 'x' && e.shiftKey) action = A.STRIKE;
        else if (k === 'k' && e.shiftKey) action = A.LINK;
        if (action) { e.preventDefault(); this.format(action); return; }
      }
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); this.undo(); return; }
      if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); this.redo(); return; }
    }
    if (e.key === 'Tab' && !mod && !e.altKey && !this.readOnly) {
      e.preventDefault();
      if (this.docKind === 'html') this.indentSelection(e.shiftKey);
      else this.commit(tab(this.read(), e.shiftKey));
    }
  }

  // ------------------------------------------------------------- menu "/"
  detectSlash() {
    if (this.readOnly || this.docKind !== 'md') return;
    const e = this.read();
    if (!e.text || e.selStart !== e.selEnd) { this.closeSlash(); return; }
    const lineStart = e.text.lastIndexOf('\n', e.selStart - 1) + 1;
    const lineBefore = e.text.slice(lineStart, e.selStart);
    const m = /^(\s*)\/([\p{L}\p{N}]*)$/u.exec(lineBefore);
    if (!m) { this.closeSlash(); return; }
    const q = norm(m[2]);
    const items = SLASH.filter((s) => !q || norm(s.key).includes(q) || norm(s.label).includes(q));
    if (!items.length) { this.closeSlash(); return; }
    this.slash = { open: true, items, index: 0, start: lineStart + m[1].length };
    this.renderSlash();
  }

  renderSlash() {
    this.slashBox.hidden = false;
    this.slashBox.replaceChildren(...this.slash.items.map((s, i) => h('button', {
      type: 'button', role: 'option', class: 'slash-item' + (i === this.slash.index ? ' active' : ''),
      'aria-selected': i === this.slash.index ? 'true' : 'false',
      onmousedown: (ev) => ev.preventDefault(),
      onclick: () => this.runSlash(i),
    }, h('span', { class: 'mi-ic', html: icon(s.icon, 18) }), h('span', { text: s.label }), h('kbd', { text: '/' + s.key }))));
    this.slashBox.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }
  moveSlash(d) {
    const n = this.slash.items.length;
    this.slash.index = (this.slash.index + d + n) % n;
    this.renderSlash();
  }
  closeSlash() { if (this.slash.open) { this.slash.open = false; this.slashBox.hidden = true; } }
  runSlash(i) {
    const item = this.slash.items[i];
    if (!item) return;
    const start = this.slash.start;
    const e = this.read();
    const cleaned = edit(e.text.slice(0, start) + e.text.slice(e.selStart), start, start);
    this.closeSlash();
    if (item.external) { this.commit(cleaned); this.cb.onExternal?.(item.external); return; }
    this.commit(item.run(cleaned));
    this.ta.focus({ preventScroll: true });
  }

  // --------------------------------------------------------------- etiquetas
  renderTags() {
    this.tagBox.replaceChildren(
      h('span', { class: 'tag-ic', html: icon('tag', 16) }),
      ...this.tags.map((t, i) => h('span', { class: 'tag-chip' }, h('span', { text: t }),
        this.readOnly ? null : h('button', { type: 'button', class: 'tag-x', title: `Remover ${t}`, 'aria-label': `Remover etiqueta ${t}`, html: icon('x', 12), onclick: () => this.setTags(this.tags.filter((_, k) => k !== i), true) }))),
      this.tagInput);
  }
  setTags(tags, notify) {
    this.tags = [...new Set(tags)].slice(0, 10);
    this.renderTags();
    if (notify) this.cb.onTags?.(this.tags);
  }
  addTagFromInput() {
    const raw = this.tagInput.value;
    if (!raw.trim()) return;
    this.tagInput.value = '';
    this.setTags([...this.tags, ...parseTags(raw.replace(/\s+/g, '-'))], true);
  }

  // -------------------------------------------------------- HTML helpers
  smartEnterHtml(old, next) {
    // auto-indent on Enter: keep indentation of previous line; add extra indent if previous line ends with opening tag
    if (next.selStart !== next.selEnd) return null;
    const pos = next.selStart;
    if (pos < 1 || next.text[pos - 1] !== '\n') return null;
    // ensure single-char insertion
    if (next.text.length !== old.text.length + 1) return null;
    if (next.text.slice(0, pos - 1) + next.text.slice(pos) !== old.text) return null;
    const before = next.text.slice(0, pos - 1);
    const lineStart = before.lastIndexOf('\n') + 1;
    const prevLine = before.slice(lineStart);
    const indent = (prevLine.match(/^\s*/) || [''])[0];
    const opens = /<([A-Za-z][A-Za-z0-9:-]*)(?:\s[^<>]*?)?>\s*$/.exec(prevLine);
    const closesNext = /^\s*<\//.test(next.text.slice(pos));
    if (opens && !/^<\//.test(prevLine.trim()) && !/\/>$/.test(prevLine.trim())) {
      const tag = opens[1].toLowerCase();
      const voids = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
      if (!voids.has(tag)) {
        const inner = indent + '  ';
        if (closesNext) {
          const ins = inner + '\n' + indent;
          const t = next.text.slice(0, pos) + ins + next.text.slice(pos);
          return edit(t, pos + inner.length, pos + inner.length);
        }
        const ins = inner;
        const t = next.text.slice(0, pos) + ins + next.text.slice(pos);
        return edit(t, pos + ins.length, pos + ins.length);
      }
    }
    if (indent) {
      const t = next.text.slice(0, pos) + indent + next.text.slice(pos);
      return edit(t, pos + indent.length, pos + indent.length);
    }
    return null;
  }

  indentSelection(outdent = false) {
    if (this.readOnly) return;
    const e = this.read();
    const text = e.text;
    const s = Math.min(e.selStart, e.selEnd);
    const en = Math.max(e.selStart, e.selEnd);
    const ls = text.lastIndexOf('\n', s - 1) + 1;
    const le = text.indexOf('\n', en);
    const end = le === -1 ? text.length : le;
    const block = text.slice(ls, end);
    const lines = block.split('\n');
    let deltaFirst = 0;
    const nextLines = lines.map((line, i) => {
      if (outdent) {
        const m = line.match(/^  ?/); // remove up to 2 spaces
        if (i === 0) deltaFirst = -(m ? m[0].length : 0);
        return line.slice(m ? m[0].length : 0);
      }
      if (i === 0) deltaFirst = 2;
      return '  ' + line;
    });
    const replaced = nextLines.join('\n');
    const nt = text.slice(0, ls) + replaced + text.slice(end);
    const ns = Math.max(ls, s + deltaFirst);
    const ne = Math.max(ns, en + (replaced.length - block.length));
    this.commit(edit(nt, ns, ne));
    this.ta.focus({ preventScroll: true });
  }

  wrapSelection(before, after) {
    if (this.readOnly) return;
    const e = this.read();
    const s = Math.min(e.selStart, e.selEnd);
    const en = Math.max(e.selStart, e.selEnd);
    const sel = e.text.slice(s, en);
    const nt = e.text.slice(0, s) + before + sel + after + e.text.slice(en);
    this.commit(edit(nt, s + before.length, s + before.length + sel.length));
    this.ta.focus({ preventScroll: true });
  }

  insertSnippet(snippet) {
    if (this.readOnly) return;
    const e = this.read();
    const s = Math.min(e.selStart, e.selEnd);
    const en = Math.max(e.selStart, e.selEnd);
    const nt = e.text.slice(0, s) + snippet + e.text.slice(en);
    const cursor = s + snippet.length;
    this.commit(edit(nt, cursor, cursor));
    this.ta.focus({ preventScroll: true });
  }

  // -------------------------------------------------------- localizar/substituir
  openFind(selectionAsQuery = true) {
    this.find.open = true;
    this.findbar.hidden = false;
    const sel = this.ta.value.slice(this.ta.selectionStart, this.ta.selectionEnd);
    if (selectionAsQuery && sel && !sel.includes('\n')) { this.find.query = sel; this.findInput.value = sel; }
    this.refreshFind(true);
    this.findInput.focus(); this.findInput.select();
  }
  closeFind() {
    if (!this.find.open) return;
    this.find.open = false;
    this.findbar.hidden = true;
    this.renderHl();
    this.ta.focus({ preventScroll: true });
  }
  refreshFind(jump) {
    this.find.matches = findAll(this.ta.value, this.find.query);
    if (!this.find.matches.length) this.find.cur = -1;
    else if (this.find.cur < 0 || this.find.cur >= this.find.matches.length || jump) this.find.cur = jump ? this.nearestMatch() : Math.min(this.find.cur, this.find.matches.length - 1);
    this.findCount.textContent = !this.find.query ? '' : this.find.matches.length ? `${this.find.cur + 1}/${this.find.matches.length}` : 'Sem resultados';
    this.renderHl();
    if (jump) this.scrollToMatch();
  }
  nearestMatch() {
    const pos = this.ta.selectionStart;
    const i = this.find.matches.findIndex((m) => m.start >= pos);
    return i < 0 ? 0 : i;
  }
  findStep(dir) {
    const n = this.find.matches.length;
    if (!n) return;
    this.find.cur = (this.find.cur + dir + n) % n;
    this.findCount.textContent = `${this.find.cur + 1}/${n}`;
    this.renderHl();
    this.scrollToMatch();
  }
  scrollToMatch() {
    const m = this.find.matches[this.find.cur];
    if (!m) return;
    this.ta.setSelectionRange(m.start, m.end);
    this.hl.querySelector('.hl-find-cur')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  replaceOne() {
    const m = this.find.matches[this.find.cur];
    if (!m || this.readOnly) return;
    const text = replaceAt(this.ta.value, m, this.find.replace);
    const keep = this.find.cur;
    this.commit(edit(text, m.start + this.find.replace.length));
    this.find.cur = keep;
    this.refreshFind(false);
    this.scrollToMatch();
  }
  replaceEvery() {
    if (this.readOnly || !this.find.query) return 0;
    const [text, n] = replaceAll(this.ta.value, this.find.query, this.find.replace);
    if (n) { this.commit(edit(text, 0)); this.refreshFind(false); }
    this.findCount.textContent = n ? `${n} substituídos` : 'Sem resultados';
    return n;
  }
}
