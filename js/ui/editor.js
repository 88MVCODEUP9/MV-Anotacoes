// Editor Markdown: textarea + camada de realce ao vivo, barra de formatação, localizar/substituir,
// menu "/", desfazer/refazer com agrupamento de digitação, Enter inteligente e etiquetas.
import { h, debounce, promptDialog } from './dom.js';
import { icon } from './icons.js';
import { apply, tab, smartEnter, pasteText, FormatAction as A, edit } from '../domain/formatter.js';
import { History, EditCoalescing } from '../domain/history.js';
import { spans, lineHtmlList } from '../domain/highlighter.js';
import { stateKind, openTagName, VOID_TAGS } from '../domain/htmlsyntax.js';
import { defaultHtmlTemplate } from '../domain/html.js';
import { CodeView } from './codeview.js';
import { findAll, replaceAt, replaceAll } from '../domain/findreplace.js';
import { counts, selectionCounts, parseTags } from '../domain/exporter.js';
import { norm } from '../domain/search.js';

const PLAIN_AT = 400000; // acima disso o realce é desligado para manter a digitação fluida
const DEFER_HL_AT = 150000; // acima disso o realce sai do caminho da colagem para não travar nem cortar texto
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

const PAIRS = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" };
const CLOSERS = new Set([')', ']', '}', '"', "'"]);
const WORD = /[\p{L}\p{N}_]/u;
const nf = new Intl.NumberFormat('pt-BR');

function ins(e, str) {
  const t = e.text.slice(0, e.selStart) + str + e.text.slice(e.selEnd);
  const p = e.selStart + str.length;
  return edit(t, p, p);
}

/** Converte HTML da área de transferência em texto simples preservando parágrafos/quebras. */
function htmlToPlainText(html) {
  const box = document.createElement('div');
  box.innerHTML = html;
  box.querySelectorAll('style,script,head,noscript').forEach((n) => n.remove());
  box.querySelectorAll('br').forEach((n) => n.replaceWith('\n'));
  box.querySelectorAll('p,div,li,tr,h1,h2,h3,h4,h5,h6,blockquote,pre,section,article,table').forEach((n) => n.append('\n'));
  return (box.textContent || '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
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

  /** Área de texto ativa: a do Markdown ou a do editor de código (HTML). */
  get ta() { return this.docKind === 'html' ? this.code.ta : this.mta; }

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

    const hb = (ic, label, fn) => h('button', { type: 'button', class: 'tb-btn', title: label, 'aria-label': label, html: icon(ic, 18), onmousedown: (e) => e.preventDefault(), onclick: fn });
    this.htmlToolbar = h('div', { class: 'ed-toolbar html-toolbar', role: 'toolbar', 'aria-label': 'Ferramentas HTML' },
      h('span', { class: 'tb-label', text: 'HTML' }),
      hb('outdent', 'Recuar (Shift+Tab)', () => this.indentSelection(true)),
      hb('indent', 'Avançar (Tab)', () => this.indentSelection(false)),
      h('span', { class: 'tb-sep' }),
      hb('comment', 'Comentar / descomentar (Ctrl+/)', () => this.toggleComment()),
      hb('copy', 'Duplicar linha (Ctrl+D)', () => this.duplicateLines()),
      hb('hash', 'Ir para a linha (Ctrl+G)', () => this.goToLine()),
      h('span', { class: 'tb-sep' }),
      hb('code', 'Envolver em <div>', () => this.wrapSelection('<div>\n', '\n</div>')),
      hb('type', 'Envolver em <p>', () => this.wrapSelection('<p>', '</p>')),
      hb('link', 'Inserir link', () => this.wrapSelection('<a href="https://">', '</a>')),
      hb('image', 'Inserir imagem', () => this.insertSnippet('<img src="" alt="">')),
      h('span', { class: 'tb-sep' }),
      h('span', { class: 'muted small tb-hint', text: 'HTML · CSS · JS' }));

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

    // Markdown: textarea com camada de realce (cresce com o texto; quem rola é a coluna .ed-scroll)
    this.hl = h('pre', { class: 'ed-hl', 'aria-hidden': 'true' });
    this.mta = h('textarea', {
      class: 'ed-ta', 'aria-label': 'Texto da nota', spellcheck: 'true', autocapitalize: 'sentences', autocomplete: 'off', autocorrect: 'on', rows: '1',
      placeholder: 'Escreva em Markdown… (digite / para comandos)',
    });
    this.wrap = h('div', { class: 'ed-wrap' }, this.hl, this.mta);
    this.scroll = h('div', { class: 'ed-scroll' }, this.wrap);
    this.scroll.addEventListener('pointerdown', (e) => {
      if (e.target === this.scroll && !this.readOnly && this.docKind === 'md') { e.preventDefault(); this.mta.focus(); const n = this.mta.value.length; this.mta.setSelectionRange(n, n); }
    });
    // HTML: editor de código virtualizado (sem limite de linhas)
    this.code = new CodeView();
    this.codeBox = h('div', { class: 'ed-codebox', hidden: true }, this.code.root);
    this.slashBox = h('div', { class: 'ed-slash', role: 'listbox', hidden: true });

    this.status = h('div', { class: 'ed-status' }, h('span', { class: 'st-counts' }), h('span', { class: 'st-save', text: 'Salvo' }));
    this.stCounts = this.status.firstChild;
    this.stSave = this.status.lastChild;

    this.head = h('div', { class: 'ed-head' }, this.title, this.tagBox);
    this.root = h('div', { class: 'editor' }, this.head, this.toolbar, this.htmlToolbar, this.findbar, this.scroll, this.codeBox, this.slashBox, this.status);

    this.scheduleHl = debounce(() => this.paintHl(), 16);
    this.bindTextarea(this.mta);
    this.bindTextarea(this.code.ta);
    this.setDocKind('md');
    this.renderTags();
    if (!NATIVE_SIZING && typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (this.scroll.clientWidth) this.autosize(); }).observe(this.scroll);
  }

  bindTextarea(ta) {
    ta.removeAttribute('maxlength'); // colagem sempre sem limite de caracteres
    ta.addEventListener('input', (e) => this.onInput(e));
    ta.addEventListener('compositionstart', () => { this.composing = true; });
    ta.addEventListener('compositionend', () => { this.composing = false; this.onInput({ inputType: 'insertCompositionText' }); });
    ta.addEventListener('beforeinput', (e) => {
      if (e.inputType === 'historyUndo') { e.preventDefault(); this.undo(); }
      else if (e.inputType === 'historyRedo') { e.preventDefault(); this.redo(); }
      else if (this.docKind === 'html') this.htmlBeforeInput(e);
    });
    ta.addEventListener('keydown', (e) => this.onKey(e));
    for (const ev of ['keyup', 'pointerup', 'select', 'focus']) ta.addEventListener(ev, () => this.onSelection());
    ta.addEventListener('blur', () => this.closeSlash());
    ta.addEventListener('paste', (e) => this.onPaste(e));
    ta.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
    ta.addEventListener('drop', (e) => {
      const files = [...(e.dataTransfer?.files || [])];
      if (files.length && this.cb.onFiles) { e.preventDefault(); this.cb.onFiles(files); }
    });
  }

  /**
   * Colagem sem limite de tamanho: lê o texto inteiro da área de transferência e insere
   * tudo num único passo de edição, sem depender de como o navegador/WebView entrega o paste.
   */
  onPaste(e) {
    if (this.readOnly) return;
    const data = e.clipboardData;
    const files = [...(data?.files || [])];
    let text = data?.getData('text/plain') || '';
    if (!text) {
      const html = data?.getData('text/html');
      if (html) text = htmlToPlainText(html);
    }
    if (!text && !files.length) return; // sem dados: mantém o comportamento padrão do navegador
    e.preventDefault();
    if (text) {
      this.commit(pasteText(this.read(), text));
      this.ta.focus({ preventScroll: true });
    }
    if (files.length && this.cb.onFiles) this.cb.onFiles(files);
  }

  // ------------------------------------------------------------ estado/carga
  setDocKind(kind = 'md') {
    this.docKind = kind === 'html' ? 'html' : 'md';
    const isHtml = this.docKind === 'html';
    this.root.classList.toggle('kind-html', isHtml);
    this.root.classList.toggle('kind-md', !isHtml);
    this.toolbar.hidden = isHtml;
    this.htmlToolbar.hidden = !isHtml;
    this.scroll.hidden = isHtml;
    this.codeBox.hidden = !isHtml;
    this.plain = false; this.root.classList.remove('plain');
    this.closeSlash();
    for (const b of this.htmlToolbar.querySelectorAll('button')) b.disabled = this.readOnly;
  }

  load(note) {
    this.setDocKind(note?.kind || 'md');
    this.title.value = note.title || '';
    const text = (note.body || '').replace(/\r\n?/g, '\n');
    const other = this.docKind === 'html' ? this.mta : this.code.ta;
    other.value = '';
    this.hlLines = []; this.hl.replaceChildren();
    this.ta.value = text;
    this.hist = new History(edit(text, 0, 0));
    this.prevKind = null;
    this.find.matches = []; this.find.cur = -1;
    this.setTags(note.tags || [], false);
    this.closeSlash();
    this.sizeTitle();
    this.afterChange(false);
    this.setReadOnly(note.trashed != null);
    this.ta.scrollTop = 0; this.ta.scrollLeft = 0;
    this.scroll.scrollTop = 0;
    if (this.docKind === 'html') this.code.renderWindow(true);
    if (this.find.open) this.refreshFind(false);
  }

  setReadOnly(ro) {
    this.readOnly = ro;
    this.mta.readOnly = ro; this.code.ta.readOnly = ro;
    this.title.readOnly = ro;
    this.tagInput.disabled = ro;
    this.toolbar.classList.toggle('disabled', ro);
    for (const b of this.toolbar.querySelectorAll('button,select')) b.disabled = ro;
    for (const b of this.htmlToolbar.querySelectorAll('button')) b.disabled = ro;
    this.root.classList.toggle('readonly', ro);
  }

  setPrefs(prefs) {
    this.root.style.setProperty('--ed-size', prefs.fontSize + 'px');
    this.root.dataset.font = prefs.editorFont;
    this.mta.spellcheck = !!prefs.spellcheck;
    this.code.setSize(Math.round(prefs.fontSize * 0.95 * 10) / 10);
  }

  setSaveState(s) { this.stSave.textContent = s === 'saving' ? 'Salvando…' : s === 'error' ? 'Erro ao salvar' : 'Salvo'; this.stSave.dataset.state = s; }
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
    if (this.docKind === 'html') this.code.ensureCaretVisible();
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
      const cont = this.htmlEnter(oldState, next);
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

  // Com field-sizing (Chrome/WebView 123+) o navegador ajusta a altura sozinho; senão medimos aqui. (Só Markdown.)
  autosize() {
    if (NATIVE_SIZING) return;
    this.sizeTitle();
    if (this.docKind === 'html') return;
    this.mta.style.height = 'auto';
    this.mta.style.height = this.mta.scrollHeight + 'px';
  }

  /** Atualiza a camada de realce trocando só as linhas que mudaram. */
  renderHl() {
    const text = this.ta.value;
    // memória do desfazer: menos passos guardados em notas muito grandes
    this.hist.limit = Math.max(5, Math.min(500, Math.floor(4e6 / Math.max(1, text.length))));
    if (this.docKind === 'html') {
      this.code.refresh();
      this.code.setMarks(this.find.open ? this.find.matches : [], this.find.cur);
      return;
    }
    // colagens muito grandes não bloqueiam o evento de paste; o realce é pintado logo depois
    if (text.length > DEFER_HL_AT) {
      if (!this.paintPending) {
        this.paintPending = true;
        setTimeout(() => { this.paintPending = false; this.paintHl(); }, 60);
      }
      return;
    }
    this.paintHl();
  }

  paintHl() {
    const text = this.ta.value;
    const plain = text.length > PLAIN_AT;
    if (plain !== this.plain) {
      this.plain = plain;
      this.root.classList.toggle('plain', plain);
      this.hlLines = [];
      this.hl.replaceChildren();
    }
    if (plain) {
      this.hl.replaceChildren();
      return;
    }
    const lines = text.split('\n');
    const next = lineHtmlList(lines, spans(text), this.find.open ? this.find.matches : [], this.find.cur);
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
  }

  updateStatus() {
    const ta = this.ta;
    const a = ta.selectionStart;
    const b = ta.selectionEnd;
    if (this.docKind === 'html') {
      const { line, col } = this.code.lineCol(this.code.caretOffset());
      let txt = `Ln ${nf.format(line + 1)}, Col ${nf.format(col + 1)}`;
      if (a !== b) txt += ` · ${nf.format(b - a)} selecionados`;
      txt += ` · ${nf.format(this.code.lineCount)} linhas · ${nf.format(ta.value.length)} caracteres`;
      this.stCounts.textContent = txt;
      return;
    }
    this.stCounts.textContent = (a !== b ? selectionCounts(ta.value.slice(a, b)) : counts(ta.value)) + (this.plain ? ' · realce desligado (nota muito grande)' : '');
  }

  onSelection() {
    const e = this.read();
    if (e.text === this.hist.current.text) this.hist.replaceCurrent(e);
    if (this.docKind === 'html') this.code.updateActive();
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
    if (this.docKind === 'html') this.code.ensureCaretVisible();
  }
  redo() {
    const next = this.hist.redo();
    if (!next) return;
    this.write(next); this.prevKind = null; this.afterChange(true);
    if (this.docKind === 'html') this.code.ensureCaretVisible();
  }

  /** Rola o editor até a posição (caractere) indicada, medindo a camada de realce. */
  revealOffset(off) {
    if (this.docKind === 'html') {
      this.ta.setSelectionRange(off, off);
      this.code.updateActive();
      this.code.revealLine(this.code.lineOfOffset(off), { center: true });
      return;
    }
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

  /** Vai até a linha (1 = primeira) no editor de código e põe o cursor lá. */
  revealLine(n) {
    if (this.docKind !== 'html') return;
    const line = Math.max(0, Math.min(this.code.lineCount - 1, (parseInt(n, 10) || 1) - 1));
    const a = this.code.lineStart(line);
    this.ta.focus({ preventScroll: true });
    this.ta.setSelectionRange(a, this.code.lineEnd(line));
    this.code.updateActive();
    this.code.revealLine(line, { center: true });
    this.updateStatus();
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
    if (this.docKind === 'html' && !this.readOnly && this.onKeyHtml(e, mod, k)) return;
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
      if (this.docKind === 'html') this.htmlTab(e.shiftKey);
      else this.commit(tab(this.read(), e.shiftKey));
    }
  }

  /** Atalhos do editor de código. Devolve true se tratou a tecla. */
  onKeyHtml(e, mod, k) {
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (mod && !e.altKey) {
      if (k === '/' && !e.shiftKey) { stop(); this.toggleComment(); return true; }
      if (k === 'd' && !e.shiftKey) { stop(); this.duplicateLines(); return true; }
      if (k === 'k' && e.shiftKey) { stop(); this.deleteLines(); return true; }
      if (k === 'g' && !e.shiftKey) { stop(); this.goToLine(); return true; }
      if (k === 'enter') { stop(); this.insertLineBreak(e.shiftKey); return true; }
      if (k === ']') { stop(); this.indentSelection(false); return true; }
      if (k === '[') { stop(); this.indentSelection(true); return true; }
    }
    if (e.altKey && !mod && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { stop(); this.moveLines(e.key === 'ArrowUp' ? -1 : 1); return true; }
    return false;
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

  // -------------------------------------------------------- editor de código (HTML)
  /** Tipo de contexto no deslocamento `off`: text | tag | attr | comment | css | js. */
  ctxAt(off) {
    const { line, col } = this.code.lineCol(off);
    return stateKind(this.code.idx.stateAt(line, col));
  }

  /** Enter: mantém o recuo da linha anterior e abre um nível após tag/chave de abertura. */
  htmlEnter(old, next) {
    if (next.selStart !== next.selEnd) return null;
    const pos = next.selStart;
    const text = next.text;
    if (pos < 1 || text[pos - 1] !== '\n' || text.length !== old.text.length + 1) return null;
    if (text.slice(0, pos - 1) + text.slice(pos) !== old.text) return null;
    const ls = text.lastIndexOf('\n', pos - 2) + 1;
    const prevLine = text.slice(ls, pos - 1);
    const eol = text.indexOf('\n', pos);
    const after = text.slice(pos, eol < 0 ? undefined : eol);
    const indent = /^[ \t]*/.exec(prevLine)[0];
    const kind = this.ctxAt(old.selStart);
    let opener = false; let closer = false;
    const tag = /<([A-Za-z][A-Za-z0-9:-]*)(?:\s[^<>]*)?>\s*$/.exec(prevLine);
    if (tag && !/\/>\s*$/.test(prevLine) && !VOID_TAGS.has(tag[1].toLowerCase())
        && (kind !== 'css' && kind !== 'js' || /^(script|style)$/i.test(tag[1]))) {
      opener = true;
      closer = after.trimStart().toLowerCase().startsWith('</' + tag[1].toLowerCase());
    } else if ((kind === 'css' || kind === 'js') && /[{\[(]\s*$/.test(prevLine)) {
      opener = true;
      closer = /^\s*[}\])]/.test(after);
    }
    if (!opener && !indent) return null;
    const inner = opener ? indent + '  ' : indent;
    const ins = closer ? inner + '\n' + indent : inner;
    const t = text.slice(0, pos) + ins + text.slice(pos);
    return edit(t, pos + inner.length, pos + inner.length);
  }

  /** Tab: expande "!" em um documento HTML5; senão recua. */
  htmlTab(outdent) {
    const e = this.read();
    if (!outdent && e.selStart === e.selEnd) {
      const ls = e.text.lastIndexOf('\n', e.selStart - 1) + 1;
      if (e.text.slice(ls, e.selStart) === '!' && !e.text.slice(e.selStart, e.text.indexOf('\n', e.selStart) < 0 ? undefined : e.text.indexOf('\n', e.selStart)).trim()) {
        const tpl = defaultHtmlTemplate(this.title.value || 'Documento');
        const t = e.text.slice(0, ls) + tpl + e.text.slice(e.selStart);
        const caret = ls + tpl.indexOf('<p>') + 3;
        this.commit(edit(t, caret, caret + 'Comece a editar este projeto.'.length));
        return;
      }
      const col = e.selStart - ls; // sem seleção: avança até a próxima coluna par
      const sp = ' '.repeat(2 - (col % 2));
      this.commit(edit(e.text.slice(0, e.selStart) + sp + e.text.slice(e.selEnd), e.selStart + sp.length, e.selStart + sp.length));
      return;
    }
    this.indentSelection(outdent);
  }

  /** Pares automáticos, sobrescrita do fechamento, fechamento de tags e apagar par vazio. */
  htmlBeforeInput(e) {
    if (this.readOnly || this.composing || e.isComposing) return;
    const ta = this.ta;
    const a = ta.selectionStart; const b = ta.selectionEnd;
    const v = ta.value;
    if (e.inputType === 'deleteContentBackward') {
      if (a === b && a > 0 && PAIRS[v[a - 1]] && v[a] === PAIRS[v[a - 1]] && this.ctxAt(a) !== 'text') {
        e.preventDefault();
        this.commit(edit(v.slice(0, a - 1) + v.slice(a + 1), a - 1, a - 1));
      }
      return;
    }
    if (e.inputType !== 'insertText' || !e.data || e.data.length !== 1) return;
    const ch = e.data;
    const { line, col } = this.code.lineCol(a);
    const st = this.code.idx.stateAt(line, col);
    const kind = stateKind(st);
    if (kind === 'comment') return;
    if (a === b && CLOSERS.has(ch) && v[a] === ch && kind !== 'text') { // sobrescreve o fechamento já existente
      e.preventDefault(); ta.setSelectionRange(a + 1, a + 1); this.onSelection(); return;
    }
    if (ch === '>' && a === b && kind === 'tag') {
      const name = openTagName(st);
      if (name && !VOID_TAGS.has(name) && v[a - 1] !== '/' && !v.slice(a, a + name.length + 3).toLowerCase().startsWith('</' + name)) {
        e.preventDefault();
        this.commit(edit(v.slice(0, a) + '></' + name + '>' + v.slice(b), a + 1, a + 1));
      }
      return;
    }
    const close = PAIRS[ch];
    if (!close) return;
    const quote = ch === '"' || ch === "'";
    const allowed = kind === 'css' || kind === 'js' || (kind === 'tag' && quote);
    if (!allowed) return;
    if (a !== b) { // envolve a seleção
      e.preventDefault();
      this.commit(edit(v.slice(0, a) + ch + v.slice(a, b) + close + v.slice(b), a + 1, b + 1));
      return;
    }
    const prev = v[a - 1] || ''; const nxt = v[a] || '';
    if (quote && (WORD.test(prev) || WORD.test(nxt))) return;      // don't, it's, "a"b…
    if (!quote && nxt && !/[\s)\]}>,;]/.test(nxt)) return;         // só fecha antes de espaço/fim/fechamento
    e.preventDefault();
    this.commit(edit(v.slice(0, a) + ch + close + v.slice(b), a + 1, a + 1));
  }

  /** Linhas tocadas pela seleção: [início da 1ª, fim da última (sem \n), índices]. */
  selectedLines() {
    const e = this.read();
    const a = Math.min(e.selStart, e.selEnd); let b = Math.max(e.selStart, e.selEnd);
    if (b > a && e.text[b - 1] === '\n') b--; // seleção que termina no começo da linha seguinte
    const first = this.code.lineOfOffset(a); const last = this.code.lineOfOffset(b);
    return { e, a, b, first, last, ls: this.code.lineStart(first), le: this.code.lineEnd(last) };
  }

  toggleComment() {
    if (this.readOnly || this.docKind !== 'html') return;
    const { e, a, b, first, last, ls, le } = this.selectedLines();
    const text = e.text;
    const kind = stateKind(this.code.idx.states[first] || 'T');
    const lines = text.slice(ls, le).split('\n');
    let next;
    if (kind === 'js') {
      const all = lines.filter((l) => l.trim()).every((l) => /^\s*\/\//.test(l));
      next = lines.map((l) => (!l.trim() ? l : all ? l.replace(/^(\s*)\/\/ ?/, '$1') : l.replace(/^(\s*)/, '$1// '))).join('\n');
    } else if (kind === 'css') {
      const all = lines.filter((l) => l.trim()).every((l) => /^\s*\/\*.*\*\/\s*$/.test(l));
      next = lines.map((l) => (!l.trim() ? l : all ? l.replace(/^(\s*)\/\* ?/, '$1').replace(/ ?\*\/\s*$/, '') : l.replace(/^(\s*)(.*?)\s*$/, '$1/* $2 */'))).join('\n');
    } else {
      const block = lines.join('\n');
      const t = block.trim();
      if (t.startsWith('<!--') && t.endsWith('-->')) next = block.replace(/<!-- ?/, '').replace(/ ?-->(\s*)$/, '$1');
      else if (a !== b && e.text.slice(a, b).trim()) { // seleção parcial: comenta só o trecho
        const sel = text.slice(a, b);
        const t2 = text.slice(0, a) + '<!-- ' + sel + ' -->' + text.slice(b);
        this.commit(edit(t2, a + 5, b + 5));
        return;
      } else next = block.replace(/^(\s*)/, '$1<!-- ').replace(/(\s*)$/, ' -->$1');
    }
    const nt = text.slice(0, ls) + next + text.slice(le);
    const firstDelta = next.split('\n')[0].length - lines[0].length;
    const total = next.length - (le - ls);
    const na = Math.max(ls, a + firstDelta);
    this.commit(edit(nt, na, a === b ? na : Math.max(na, b + total)));
    this.ta.focus({ preventScroll: true });
  }

  duplicateLines() {
    if (this.readOnly || this.docKind !== 'html') return;
    const e = this.read();
    if (e.selStart !== e.selEnd) { // duplica o trecho selecionado logo depois
      const a = Math.min(e.selStart, e.selEnd); const b = Math.max(e.selStart, e.selEnd);
      const sel = e.text.slice(a, b);
      this.commit(edit(e.text.slice(0, b) + sel + e.text.slice(b), b, b + sel.length));
      return;
    }
    const { ls, le } = this.selectedLines();
    const row = e.text.slice(ls, le);
    this.commit(edit(e.text.slice(0, le) + '\n' + row + e.text.slice(le), e.selStart + row.length + 1, e.selStart + row.length + 1));
  }

  deleteLines() {
    if (this.readOnly || this.docKind !== 'html') return;
    const { e, ls, le } = this.selectedLines();
    const hasNext = le < e.text.length;
    const from = hasNext ? ls : Math.max(0, ls - 1);
    const to = hasNext ? le + 1 : le;
    const t = e.text.slice(0, from) + e.text.slice(to);
    const caret = Math.min(t.length, hasNext ? ls : from);
    this.commit(edit(t, caret, caret));
  }

  moveLines(dir) {
    if (this.readOnly || this.docKind !== 'html') return;
    const { e, a, b, first, last, ls, le } = this.selectedLines();
    const text = e.text;
    if (dir < 0 && first === 0) return;
    if (dir > 0 && last >= this.code.lineCount - 1) return;
    const block = text.slice(ls, le);
    let nt; let shift;
    if (dir < 0) {
      const ps = this.code.lineStart(first - 1); const pe = this.code.lineEnd(first - 1);
      nt = text.slice(0, ps) + block + '\n' + text.slice(ps, pe) + text.slice(le);
      shift = -(pe - ps + 1);
    } else {
      const ns = this.code.lineStart(last + 1); const ne = this.code.lineEnd(last + 1);
      nt = text.slice(0, ls) + text.slice(ns, ne) + '\n' + block + text.slice(ne);
      shift = ne - ns + 1;
    }
    this.commit(edit(nt, a + shift, b + shift));
  }

  insertLineBreak(above) {
    if (this.readOnly || this.docKind !== 'html') return;
    const { e, first, ls, le } = this.selectedLines();
    const row = e.text.slice(this.code.lineStart(first), this.code.lineEnd(first));
    const indent = /^[ \t]*/.exec(row)[0];
    const at = above ? ls : le;
    const t = above ? e.text.slice(0, at) + indent + '\n' + e.text.slice(at) : e.text.slice(0, at) + '\n' + indent + e.text.slice(at);
    const caret = above ? at + indent.length : at + 1 + indent.length;
    this.commit(edit(t, caret, caret));
  }

  async goToLine() {
    if (this.docKind !== 'html') return;
    const total = this.code.lineCount;
    const cur = this.code.lineCol(this.code.caretOffset()).line + 1;
    const v = await promptDialog({ title: 'Ir para a linha', label: `Número da linha (1–${nf.format(total)})`, value: String(cur), confirmLabel: 'Ir' });
    if (v == null || v === '') { this.focus(); return; }
    this.revealLine(v);
  }

  indentSelection(outdent = false) {
    if (this.readOnly) return;
    const e = this.read();
    const text = e.text;
    const s = Math.min(e.selStart, e.selEnd);
    const en = Math.max(e.selStart, e.selEnd);
    const ls = text.lastIndexOf('\n', s - 1) + 1;
    const le = text.indexOf('\n', en > s && text[en - 1] === '\n' ? en - 1 : en);
    const end = le === -1 ? text.length : le;
    const block = text.slice(ls, end);
    const lines = block.split('\n');
    let deltaFirst = 0;
    const nextLines = lines.map((line, i) => {
      if (outdent) {
        const m = /^(?:\t| {1,2})/.exec(line);
        const n = m ? m[0].length : 0;
        if (i === 0) deltaFirst = -n;
        return line.slice(n);
      }
      if (i === 0) deltaFirst = 2;
      return line ? '  ' + line : line;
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
    if (this.docKind === 'html') { this.code.updateActive(); this.code.revealLine(this.code.lineOfOffset(m.start), { center: true }); return; }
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
