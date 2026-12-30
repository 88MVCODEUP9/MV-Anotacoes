// MV Anotações — aplicativo principal (estado, ações, layout e integração entre módulos).
import { h, $, iconButton, openMenu, closeAnyMenu, toast, confirmDialog, debounce, fmtDate, closeTopSheet, sheetDepth } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { Editor } from './ui/editor.js';
import { Preview } from './ui/preview.js';
import { HtmlPreview } from './ui/html-preview.js';
import { openTools, openCalendar, openStats, openSettings, openPalette } from './ui/sheets.js';
import { openDraw } from './ui/draw.js';
import { openStore, loadPrefs, savePrefs } from './store.js';
import * as platform from './platform.js';
import { importFiles as parseImport } from './importers.js';
import { compileQuery, noteTags, snippet } from './domain/search.js';
import { tagTree, dayKey } from './domain/stats.js';
import { normalizeNote, newId, content as exportContent, ExportKind, fileName, slug, markdown, all as allMarkdown, makeBackup, blobToBase64, noteFileName } from './domain/exporter.js';
import { defaultHtmlTemplate } from './domain/html.js';
import { toggleTaskLine, htmlDocument } from './domain/markdown.js';
import { fromTemplate, TEMPLATES, dailyTitle } from './domain/templates.js';
import { writeZip } from './domain/zip.js';
import { edit } from './domain/formatter.js';

const VERSION = '2.0.0';
const SNAP_EVERY_MS = 5 * 60 * 1000;
const MAX_VERSIONS = 20;
const PAGE = 300;

export async function start(root = document.getElementById('app'), opts = {}) {
  const store = opts.store || await openStore();
  const notes = new Map((await store.allNotes()).map((n) => [n.id, normalizeNote(n)]));
  let prefs = loadPrefs();
  const view = { filter: 'all', tag: null, day: null, query: '' };
  let selectedId = null;
  let mode = prefs.mode;
  let shown = PAGE;
  const expanded = new Set();
  const pending = new Set();
  const snap = new Map();

  // =================================================================== utilidades
  const list = () => [...notes.values()];
  const isBlank = (n) => !n.title.trim() && !n.body.trim() && !(n.tags || []).length;
  const narrow = () => window.matchMedia('(max-width: 860px)').matches;
  const current = () => (selectedId ? notes.get(selectedId) || null : null);

  const markSaving = () => editor.setSaveState('saving');
  const flush = debounce(async () => {
    const ids = [...pending]; pending.clear();
    try {
      for (const id of ids) {
        const n = notes.get(id);
        if (n) { await store.putNote(n); maybeSnapshot(n).catch(() => {}); }
      }
      editor.setSaveState('saved');
    } catch (err) {
      console.error('Falha ao salvar nota:', err);
      editor.setSaveState('error');
      toast('Não foi possível salvar a nota. Verifique o espaço disponível no navegador.');
    }
  }, 400);
  const scheduleSave = (n) => { pending.add(n.id); markSaving(); flush(); };
  const flushNow = async () => {
    flush.cancel(); const ids = [...pending]; pending.clear();
    try {
      for (const id of ids) { const n = notes.get(id); if (n) await store.putNote(n); }
      editor.setSaveState('saved');
    } catch (err) {
      console.error('Falha ao salvar nota:', err);
      editor.setSaveState('error');
      toast('Não foi possível salvar a nota. Verifique o espaço disponível no navegador.');
    }
  };

  function patchNote(id, patch, touch = true) {
    const n = notes.get(id);
    if (!n) return;
    Object.assign(n, patch);
    if (touch) n.updated = Date.now();
    scheduleSave(n);
    renderListSoon();
    renderSidebarSoon();
  }

  // ---------------------------------------------------------------- versões
  async function initSnap(n) {
    if (snap.has(n.id)) return;
    snap.set(n.id, { ts: 0, body: n.body });
    const v = await store.versionsOf(n.id);
    if (v.length) snap.set(n.id, { ts: v[0].ts, body: v[0].body });
  }
  async function maybeSnapshot(n, force = false) {
    let s = snap.get(n.id);
    if (!s) return;
    const now = Date.now();
    if (s.ts === 0 && s.body.trim() && s.body !== n.body && (prefs.autosaveVersions || force)) {
      // ponto de partida: o texto como estava ao abrir a nota, antes da primeira edição
      await store.putVersion({ key: `${n.id}:${now - 1}`, noteId: n.id, ts: now - 1, title: n.title, body: s.body });
      s = { ts: now - 1, body: s.body };
      snap.set(n.id, s);
    }
    if (!prefs.autosaveVersions && !force) return;
    if (!n.body.trim() || (!force && (now - s.ts < SNAP_EVERY_MS || s.body === n.body)) || (force && s.body === n.body && s.ts)) return;
    await store.putVersion({ key: `${n.id}:${now}`, noteId: n.id, ts: now, title: n.title, body: n.body });
    snap.set(n.id, { ts: now, body: n.body });
    const all = await store.versionsOf(n.id);
    for (const old of all.slice(MAX_VERSIONS)) await store.deleteVersion(old.key);
  }

  // ===================================================================== tema
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    const dark = prefs.theme === 'dark' || (prefs.theme === 'system' && mq.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.accent = prefs.accent;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0b0d12' : '#f4f6fa');
    platform.setupNativeChrome(dark);
  }
  mq.addEventListener?.('change', () => { if (prefs.theme === 'system') applyTheme(); });

  function setPref(key, value) {
    prefs = { ...prefs, [key]: value };
    savePrefs(prefs);
    if (key === 'theme' || key === 'accent') applyTheme();
    if (['fontSize', 'editorFont', 'spellcheck'].includes(key)) editor.setPrefs(prefs);
    if (key === 'sort') renderList();
  }

  // ================================================================== layout
  const app = h('div', { class: 'app', dataset: { pane: 'list', drawer: 'closed', focus: 'off' } });
  root.replaceChildren(app);

  // --- barra lateral
  const sidebar = h('aside', { class: 'sidebar', 'aria-label': 'Navegação' });
  const scrim = h('div', { class: 'scrim', onclick: () => setDrawer(false) });
  function setDrawer(open) { app.dataset.drawer = open ? 'open' : 'closed'; }

  // --- lista
  const searchInput = h('input', { type: 'search', class: 'search', placeholder: 'Buscar notas…', title: 'Operadores: tag:nome  is:fixada  has:tarefa  "frase"  -excluir  after:2026-01-01', 'aria-label': 'Buscar nas notas', autocomplete: 'off', enterkeyhint: 'search' });
  searchInput.addEventListener('input', debounce(() => { view.query = searchInput.value; shown = PAGE; renderList(); }, 120));
  const newBtn = h('button', { type: 'button', class: 'btn primary new-btn', html: icon('plus', 18) + '<span>Nova</span>', onclick: (e) => openNewMenu(e.currentTarget) });
  const tplBtn = iconButton('down', 'Modelos de nota', (e) => openTemplates(e.currentTarget), { class: 'tpl-btn' });
  const chipsBox = h('div', { class: 'filter-chips' });
  const listMeta = h('div', { class: 'list-meta' });
  const listBox = h('div', { class: 'note-list', role: 'list' });
  const listPane = h('section', { class: 'listpane', 'aria-label': 'Lista de notas' },
    h('div', { class: 'list-head' },
      iconButton('menu', 'Abrir menu', () => setDrawer(true), { class: 'only-narrow' }),
      h('div', { class: 'search-wrap' }, h('span', { class: 'search-ic', html: icon('search', 16) }), searchInput),
      h('div', { class: 'new-group' }, newBtn, tplBtn)),
    chipsBox, listMeta, listBox,
    h('button', { type: 'button', class: 'fab', 'aria-label': 'Nova nota', html: icon('plus', 26), onclick: (e) => openNewMenu(e.currentTarget) }));
  listPane.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  listPane.addEventListener('drop', async (e) => { const f = [...(e.dataTransfer?.files || [])]; if (f.length) { e.preventDefault(); await runImport(f); } });

  // --- editor
  const editor = new Editor({
    onBody: (text) => { const n = current(); if (!n) return; patchNote(n.id, { body: text }); if (effectiveMode() !== 'edit') { if (n.kind === 'html') htmlPreview.update(text); else renderPreviewSoon(); } updateTopbar(); },
    onTitle: (t) => { const n = current(); if (n) { patchNote(n.id, { title: t }); if (mode === 'preview') renderPreviewSoon(); } },
    onTags: (tags) => { const n = current(); if (n) patchNote(n.id, { tags }); },
    onExternal: (what) => (what === 'attach' ? attachFiles() : drawNote()),
    onFiles: (files) => attachFiles(files),
    onSelectionInfo: () => updateTopbar(),
  });
  editor.setPrefs(prefs);

  const preview = new Preview({
    loadAttachment: (id) => store.getAttachment(id),
    wikiExists: (title) => !!findByTitle(title),
    onToggleTask: (line, checked) => { const n = current(); if (n) editor.commit(edit(toggleTaskLine(n.body, line, checked), 0)); },
    onTag: (t) => { closeSheets(); setTag(t); },
    onWiki: (title) => openWiki(title),
    onAttachment: (id) => saveAttachment(id),
  });
  const htmlPreview = new HtmlPreview({ loadAttachment: (id) => store.getAttachment(id), onJump: (line) => { if (effectiveMode() === 'preview') setMode('edit'); editor.revealLine(line); } });

  const modeBtns = {};
  const modeSeg = h('div', { class: 'seg mode-seg', role: 'radiogroup', 'aria-label': 'Modo de visualização' });
  for (const [id, label, ic] of [['edit', 'Editar', 'edit'], ['split', 'Dividido', 'columns'], ['preview', 'Visualizar', 'eye']]) {
    modeBtns[id] = h('button', { type: 'button', role: 'radio', class: 'seg-btn' + (id === 'split' ? ' only-wide' : ''), title: label, 'aria-label': label, html: icon(ic, 16) + `<span>${label}</span>`, onclick: () => setMode(id) });
    modeSeg.append(modeBtns[id]);
  }
  const undoBtn = iconButton('undo', 'Desfazer (Ctrl+Z)', () => editor.undo());
  const redoBtn = iconButton('redo', 'Refazer (Ctrl+Y)', () => editor.redo());
  const pinBtn = iconButton('pin', 'Fixar nota', () => togglePin(), { class: 'hide-narrow' });
  const findBtn = iconButton('search', 'Localizar e substituir (Ctrl+F)', () => openFind());
  const toolsBtn = iconButton('tree', 'Ferramentas da nota', () => openTools(ctx), { class: 'hide-narrow' });
  const moreBtn = iconButton('more', 'Mais ações', (e) => openNoteMenu(e.currentTarget));
  const focusBtn = iconButton('focus', 'Modo foco', () => setFocus(true), { class: 'hide-narrow' });
  const topbar = h('div', { class: 'ed-topbar' },
    iconButton('back', 'Voltar para a lista', () => goList(), { class: 'only-narrow' }),
    h('div', { class: 'tb-group' }, undoBtn, redoBtn),
    h('div', { class: 'grow' }), modeSeg,
    h('div', { class: 'tb-group' }, findBtn, pinBtn, toolsBtn, focusBtn, moreBtn));
  const trashBanner = h('div', { class: 'banner', hidden: true });
  const paneBody = h('div', { class: 'pane-body', dataset: { mode } }, editor.root, preview.root, htmlPreview.root);
  const emptyEditor = h('div', { class: 'empty-editor' },
    h('div', { class: 'logo-big', html: icon('book', 56) }), h('h2', { text: 'MV Anotações' }),
    h('p', { text: 'Selecione uma nota ou crie uma nova. Tudo é salvo neste aparelho, sem internet.' }),
    h('div', { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn primary', html: icon('plus', 16) + '<span>Nova nota</span>', onclick: (e) => openNewMenu(e.currentTarget) }),
      h('button', { type: 'button', class: 'btn', html: icon('code', 16) + '<span>Novo HTML</span>', onclick: () => createNote({ kind: 'html' }) }),
      h('button', { type: 'button', class: 'btn', html: icon('book', 16) + '<span>Diário de hoje</span>', onclick: () => openDaily() })),
    h('p', { class: 'muted small', text: 'Dica: Ctrl+K abre a paleta de comandos. Crie notas em Markdown ou HTML na mesma biblioteca.' }));
  const focusExit = h('button', { type: 'button', class: 'focus-exit', title: 'Sair do modo foco (Esc)', 'aria-label': 'Sair do modo foco', html: icon('x', 18), onclick: () => setFocus(false) });
  const editorPane = h('main', { class: 'editorpane', 'aria-label': 'Editor' }, topbar, trashBanner, paneBody, emptyEditor, focusExit);

  app.append(sidebar, scrim, listPane, editorPane);

  // ============================================================== renderização
  const renderListSoon = debounce(() => renderList(), 80);
  const renderSidebarSoon = debounce(() => renderSidebar(), 120);
  const renderPreviewSoon = debounce(() => renderPreview(), 150);

  function filtered() {
    const q = compileQuery(view.query);
    let arr = list().filter((n) => {
      if (view.filter === 'trash') { if (n.trashed == null) return false; }
      else if (n.trashed != null) return false;
      else if (view.filter === 'archived') { if (!n.archived) return false; }
      else if (n.archived) return false;
      else if (view.filter === 'pinned' && !n.pinned) return false;
      if (view.tag) { const t = view.tag.toLowerCase(); if (!noteTags(n).some((x) => { const l = x.toLowerCase(); return l === t || l.startsWith(t + '/'); })) return false; }
      if (view.day && dayKey(n.updated) !== view.day) return false;
      return q(n);
    });
    const sort = prefs.sort;
    arr.sort((a, b) => {
      if (view.filter !== 'trash' && a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (sort === 'title') return (a.title || '~').localeCompare(b.title || '~', 'pt-BR', { sensitivity: 'base' });
      if (sort === 'created') return b.created - a.created;
      return b.updated - a.updated;
    });
    return arr;
  }

  const FILTERS = { all: 'Todas as notas', pinned: 'Fixadas', archived: 'Arquivadas', trash: 'Lixeira' };

  function renderList() {
    const arr = filtered();
    // chips de filtro ativo
    chipsBox.replaceChildren(
      ...(view.tag ? [h('button', { type: 'button', class: 'chip active', html: icon('tag', 14) + `<span>${view.tag}</span>` + icon('x', 12), onclick: () => setTag(null) })] : []),
      ...(view.day ? [h('button', { type: 'button', class: 'chip active', html: icon('calendar', 14) + `<span>${view.day.split('-').reverse().join('/')}</span>` + icon('x', 12), onclick: () => setDay(null) })] : []));
    chipsBox.hidden = !chipsBox.children.length;

    const trashExtra = view.filter === 'trash' && arr.length
      ? h('button', { type: 'button', class: 'btn sm danger', text: 'Esvaziar lixeira', onclick: () => emptyTrash() }) : null;
    listMeta.replaceChildren(...[h('strong', { text: FILTERS[view.filter] }), h('span', { class: 'muted', text: `${arr.length} nota${arr.length === 1 ? '' : 's'}` }), trashExtra].filter(Boolean));

    if (!arr.length) {
      const q = view.query || view.tag || view.day;
      listBox.replaceChildren(h('div', { class: 'empty-list' }, h('div', { html: icon(q ? 'search' : view.filter === 'trash' ? 'trash' : 'inbox', 40) }),
        h('p', { text: q ? 'Nenhuma nota encontrada.' : view.filter === 'trash' ? 'A lixeira está vazia.' : view.filter === 'archived' ? 'Nenhuma nota arquivada.' : view.filter === 'pinned' ? 'Nenhuma nota fixada.' : 'Nenhuma nota ainda.' }),
        !q && view.filter === 'all' ? h('button', { type: 'button', class: 'btn primary', text: 'Criar primeira nota', onclick: () => createNote() }) : null));
      return;
    }
    const frag = arr.slice(0, shown).map((n) => noteItem(n));
    if (arr.length > shown) frag.push(h('button', { type: 'button', class: 'btn more-btn', text: `Mostrar mais (${arr.length - shown})`, onclick: () => { shown += PAGE; renderList(); } }));
    listBox.replaceChildren(...frag);
  }

  function noteItem(n) {
    const tags = noteTags(n).slice(0, 3);
    const rawTitle = n.title.trim() || (n.body.trim().split('\n')[0] || '').replace(/^#+\s*/, '').replace(/<[^>]+>/g, '').slice(0, 60) || 'Sem título';
    const kindBadge = h('span', { class: 'kind-badge ' + (n.kind === 'html' ? 'html' : 'md'), text: n.kind === 'html' ? 'HTML' : 'MD' });
    return h('button', {
      type: 'button', role: 'listitem', class: 'note-item' + (n.id === selectedId ? ' active' : ''), dataset: { id: n.id },
      onclick: () => openNote(n.id, { focus: false }),
      oncontextmenu: (e) => { e.preventDefault(); openNoteMenu(e.currentTarget, n.id); },
    },
    h('div', { class: 'ni-top' }, n.pinned ? h('span', { class: 'ni-pin', html: icon('pin', 14) }) : null, kindBadge, h('strong', { class: 'ni-title', text: rawTitle })),
    h('div', { class: 'ni-snip', text: snippet(n, view.query) || (n.kind === 'html' ? 'Documento HTML vazio' : 'Nota vazia') }),
    h('div', { class: 'ni-meta' }, h('span', { text: fmtDate(n.updated) }), ...tags.map((t) => h('span', { class: 'ni-tag', text: '#' + t }))));
  }

  function renderSidebar() {
    const act = list().filter((n) => n.trashed == null);
    const counts = {
      all: act.filter((n) => !n.archived).length, pinned: act.filter((n) => n.pinned && !n.archived).length,
      archived: act.filter((n) => n.archived).length, trash: list().filter((n) => n.trashed != null).length,
    };
    const navBtn = (id, label, ic) => h('button', { type: 'button', class: 'nav-item' + (view.filter === id && !view.tag && !view.day ? ' active' : ''), onclick: () => { setFilter(id); setDrawer(false); } },
      h('span', { class: 'nav-ic', html: icon(ic, 18) }), h('span', { class: 'nav-label', text: label }), h('span', { class: 'nav-count', text: String(counts[id]) }));
    const tool = (label, ic, fn) => h('button', { type: 'button', class: 'nav-item', onclick: () => { setDrawer(false); fn(); } }, h('span', { class: 'nav-ic', html: icon(ic, 18) }), h('span', { class: 'nav-label', text: label }));

    const tree = tagTree(act.filter((n) => !n.archived));
    const renderNode = (node, depth) => {
      const open = expanded.has(node.path);
      const hasKids = node.list.length > 0;
      const row = h('div', { class: 'tag-row' + (view.tag === node.path ? ' active' : ''), style: { paddingLeft: 6 + depth * 14 + 'px' } },
        hasKids ? h('button', { type: 'button', class: 'tag-caret' + (open ? ' open' : ''), 'aria-label': open ? 'Recolher' : 'Expandir', 'aria-expanded': String(open), html: icon('right', 14), onclick: () => { open ? expanded.delete(node.path) : expanded.add(node.path); renderSidebar(); } }) : h('span', { class: 'tag-caret ph' }),
        h('button', { type: 'button', class: 'tag-name', onclick: () => { setTag(view.tag === node.path ? null : node.path); setDrawer(false); } }, h('span', { text: '#' + node.name }), h('span', { class: 'nav-count', text: String(node.count) })));
      return [row, ...(hasKids && open ? node.list.flatMap((c) => renderNode(c, depth + 1)) : [])];
    };

    sidebar.replaceChildren(
      h('div', { class: 'brand' }, h('div', { class: 'brand-logo', html: icon('book', 22) }), h('div', {}, h('strong', { text: 'MV Anotações' }), h('small', { text: 'Markdown · offline' }))),
      h('nav', { class: 'nav' }, navBtn('all', 'Todas', 'file'), navBtn('pinned', 'Fixadas', 'pin'), navBtn('archived', 'Arquivadas', 'archive'), navBtn('trash', 'Lixeira', 'trash')),
      h('div', { class: 'side-title', text: 'Ferramentas' }),
      h('nav', { class: 'nav' }, tool('Diário de hoje', 'book', openDaily), tool('Calendário', 'calendar', () => openCalendar(ctx)), tool('Estatísticas', 'chart', () => openStats(ctx)), tool('Importar', 'upload', importFiles), tool('Backup', 'download', exportBackup)),
      h('div', { class: 'side-title', text: 'Etiquetas' }),
      h('div', { class: 'tag-tree' }, ...(tree.length ? tree.flatMap((n) => renderNode(n, 0)) : [h('p', { class: 'muted small pad', text: 'Use #etiqueta no texto ou o campo de etiquetas.' })])),
      h('div', { class: 'grow' }),
      h('div', { class: 'side-foot' }, h('span', { class: 'offline-pill', html: icon('wifioff', 14) + '<span>Dados locais</span>' }),
        h('div', { class: 'side-foot-btns' },
          iconButton('moon', 'Alternar tema claro/escuro', () => setPref('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')),
          iconButton('settings', 'Configurações', () => { setDrawer(false); openSettings(ctx); }))));
  }

  function updateTopbar() {
    const n = current();
    undoBtn.disabled = !editor.canUndo || !!(n && n.trashed != null);
    redoBtn.disabled = !editor.canRedo || !!(n && n.trashed != null);
    pinBtn.classList.toggle('active', !!n?.pinned);
    pinBtn.title = n?.pinned ? 'Desafixar' : 'Fixar nota';
    for (const [id, b] of Object.entries(modeBtns)) { b.classList.toggle('active', id === effectiveMode()); b.setAttribute('aria-checked', id === effectiveMode() ? 'true' : 'false'); }
  }

  const effectiveMode = () => (mode === 'split' && narrow() ? 'edit' : mode);

  function renderChrome() {
    const n = current();
    const has = !!n;
    topbar.hidden = !has; paneBody.hidden = !has; emptyEditor.hidden = has;
    paneBody.dataset.mode = effectiveMode();
    paneBody.dataset.kind = n?.kind || 'md';
    trashBanner.hidden = !(n && n.trashed != null);
    if (n && n.trashed != null) {
      trashBanner.replaceChildren(h('span', { html: icon('trash', 16) + '<span>Esta nota está na lixeira (somente leitura).</span>' }),
        h('button', { type: 'button', class: 'btn sm', text: 'Restaurar', onclick: () => restoreNote(n.id) }),
        h('button', { type: 'button', class: 'btn sm danger', text: 'Excluir para sempre', onclick: () => deleteForever(n.id) }));
    }
    updateTopbar();
  }

  async function renderPreview() {
    const n = current();
    if (!n) return;
    if (n.kind === 'html') {
      await htmlPreview.render(n.body || '', { key: n.id });
      return;
    }
    await preview.render(effectiveMode() === 'preview' ? (n.title || '') : '', n.body);
  }

  // ================================================================== ações
  function setFilter(f) { view.filter = f; view.tag = null; view.day = null; shown = PAGE; renderSidebar(); renderList(); app.dataset.pane = 'list'; }
  function setTag(t) { view.tag = t; shown = PAGE; if (t) view.filter = view.filter === 'trash' ? 'all' : view.filter; renderSidebar(); renderList(); app.dataset.pane = 'list'; }
  function setDay(k) { view.day = k; shown = PAGE; renderList(); renderSidebar(); app.dataset.pane = 'list'; }

  function setMode(m) {
    mode = m;
    renderChrome();
    if (m !== 'edit') renderPreview();
    if (m === 'edit' && current()) editor.focus();
  }

  function setFocus(on) {
    app.dataset.focus = on ? 'on' : 'off';
    if (on) { if (mode === 'preview') setMode('edit'); editor.focus(); toast('Modo foco — Esc para sair'); }
  }

  function goList() { flushNow(); app.dataset.pane = 'list'; discardIfBlank(); }

  function discardIfBlank() {
    const n = current();
    if (n && isBlank(n) && n.trashed == null) {
      notes.delete(n.id); store.deleteNote(n.id); selectedId = null; renderChrome(); renderList(); renderSidebar();
    }
  }

  async function openNote(id, { focus = false } = {}) {
    const n = notes.get(id);
    if (!n) return;
    if (selectedId && selectedId !== id) { await flushNow(); const prev = current(); if (prev && isBlank(prev) && prev.trashed == null) { notes.delete(prev.id); store.deleteNote(prev.id); } }
    selectedId = id;
    initSnap(n);
    editor.load(n);
    mode = prefs.mode;
    app.dataset.pane = 'editor';
    renderChrome();
    renderList(); renderSidebar();
    editor.afterChange(false);
    if (effectiveMode() !== 'edit') renderPreview();
    if (focus && n.trashed == null) editor.focus();
    updateTopbar();
    list_scrollActive();
  }
  function list_scrollActive() { listBox.querySelector('.note-item.active')?.scrollIntoView({ block: 'nearest' }); }

  async function createNote(init = {}, { open = true } = {}) {
    if (view.filter === 'trash' || view.filter === 'archived') view.filter = 'all';
    const tags = init.tags?.length ? init.tags : view.tag ? [view.tag] : [];
    const kind = init.kind === 'html' ? 'html' : 'md';
    const body = init.body || (kind === 'html' ? defaultHtmlTemplate(init.title || 'Novo projeto') : '');
    const n = normalizeNote({ id: newId(), title: init.title || (kind === 'html' ? 'Novo projeto' : ''), body, tags, kind, created: Date.now(), updated: Date.now() });
    notes.set(n.id, n);
    await store.putNote(n);
    if (open) { view.query = ''; searchInput.value = ''; await openNote(n.id, { focus: true }); if (n.body) editor.ta.setSelectionRange(n.body.length, n.body.length); }
    renderSidebar();
    return n;
  }

  function openNewMenu(anchor) {
    openMenu(anchor, [
      { header: 'Criar novo documento' },
      { label: 'Markdown (.md)', icon: 'file', onClick: () => createNote({ kind: 'md' }) },
      { label: 'HTML (.html)', icon: 'code', onClick: () => createNote({ kind: 'html' }) },
    ], { align: 'left' });
  }

  function openTemplates(anchor) {
    openMenu(anchor, [{ header: 'Criar a partir de modelo (Markdown)' }, ...TEMPLATES.map((t) => ({ label: t.name, icon: t.id === 'daily' ? 'book' : 'file', onClick: () => (t.id === 'daily' ? openDaily() : createNote({ ...fromTemplate(t.id), kind: 'md' })) }))], { align: 'right' });
  }

  async function openDaily() {
    const title = dailyTitle();
    const found = list().find((n) => n.title === title && n.trashed == null);
    if (found) { if (found.archived) patchNote(found.id, { archived: false }, false); view.filter = 'all'; return openNote(found.id, { focus: true }); }
    return createNote(fromTemplate('daily'));
  }

  const findByTitle = (title) => { const t = title.trim().toLowerCase(); return list().find((n) => n.trashed == null && n.title.trim().toLowerCase() === t) || null; };
  async function openWiki(title) {
    const n = findByTitle(title);
    if (n) { closeSheets(); return openNote(n.id); }
    if (await confirmDialog({ title: 'Criar nota?', message: `A nota “${title}” ainda não existe. Deseja criá-la?`, confirmLabel: 'Criar' })) { closeSheets(); return createNote({ title }); }
    return null;
  }

  function togglePin() { const n = current(); if (n) { patchNote(n.id, { pinned: !n.pinned }, false); updateTopbar(); } }
  function trashNote(id) {
    const n = notes.get(id); if (!n) return;
    patchNote(id, { trashed: Date.now(), pinned: false }, false);
    if (id === selectedId) { if (narrow()) app.dataset.pane = 'list'; editor.setReadOnly(true); }
    toast('Nota movida para a lixeira', { label: 'Desfazer', onClick: () => restoreNote(id) });
    renderChrome();
  }
  function restoreNote(id) { patchNote(id, { trashed: null }, false); if (id === selectedId) { editor.setReadOnly(false); renderChrome(); } toast('Nota restaurada'); }
  async function deleteForever(id) {
    const n = notes.get(id); if (!n) return;
    if (!(await confirmDialog({ title: 'Excluir para sempre?', message: `“${n.title || 'Sem título'}” será apagada definitivamente.`, confirmLabel: 'Excluir', danger: true }))) return;
    notes.delete(id); pending.delete(id);
    await store.deleteNote(id); await store.deleteVersionsOf(id);
    if (id === selectedId) { selectedId = null; app.dataset.pane = 'list'; renderChrome(); }
    renderList(); renderSidebar();
  }
  async function emptyTrash() {
    const t = list().filter((n) => n.trashed != null);
    if (!t.length || !(await confirmDialog({ title: 'Esvaziar lixeira?', message: `${t.length} nota(s) serão apagadas para sempre.`, confirmLabel: 'Esvaziar', danger: true }))) return;
    for (const n of t) { notes.delete(n.id); await store.deleteNote(n.id); await store.deleteVersionsOf(n.id); if (n.id === selectedId) selectedId = null; }
    renderChrome(); renderList(); renderSidebar();
  }
  function archiveNote(id) { const n = notes.get(id); if (!n) return; patchNote(id, { archived: !n.archived, pinned: false }, false); toast(n.archived ? 'Nota arquivada' : 'Nota desarquivada'); if (id === selectedId && narrow()) app.dataset.pane = 'list'; }
  async function duplicateNote(id) {
    const n = notes.get(id); if (!n) return;
    const copy = await createNote({ title: (n.title || 'Sem título') + ' (cópia)', body: n.body, tags: [...n.tags], kind: n.kind || 'md' });
    toast('Nota duplicada'); return copy;
  }

  // --------------------------------------------------------------- menus
  function openNoteMenu(anchor, id = selectedId) {
    const n = notes.get(id); if (!n) return;
    const trashed = n.trashed != null;
    const items = trashed ? [
      { label: 'Restaurar', icon: 'restore', onClick: () => restoreNote(id) },
      { label: 'Excluir para sempre', icon: 'trash', danger: true, onClick: () => deleteForever(id) },
    ] : [
      { label: n.pinned ? 'Desafixar' : 'Fixar', icon: 'pin', onClick: () => { if (id === selectedId) togglePin(); else patchNote(id, { pinned: !n.pinned }, false); } },
      { label: 'Duplicar', icon: 'copy', onClick: () => duplicateNote(id) },
      { label: n.archived ? 'Desarquivar' : 'Arquivar', icon: 'archive', onClick: () => archiveNote(id) },
      { separator: true },
      { label: 'Compartilhar', icon: 'share', onClick: () => shareNote(id) },
      { label: n.kind === 'html' ? 'Copiar código HTML' : 'Copiar texto (Markdown)', icon: 'copy', onClick: () => copy(n.kind === 'html' ? (n.body || '') : markdown(n.title, n.body), n.kind === 'html' ? 'Código HTML copiado' : 'Texto copiado') },
      { header: 'Exportar' },
      ...(n.kind === 'html' ? [
        { label: 'HTML (.html)', icon: 'code', onClick: () => exportNote(id, ExportKind.HTML) },
        { label: 'Texto (.txt)', icon: 'file', onClick: () => exportNote(id, ExportKind.TEXT) },
        { label: 'Abrir/salvar para navegador', icon: 'download', onClick: () => printNote(id) },
      ] : [
        { label: 'Markdown (.md)', icon: 'file', onClick: () => exportNote(id, ExportKind.MARKDOWN) },
        { label: 'Texto (.txt)', icon: 'file', onClick: () => exportNote(id, ExportKind.TEXT) },
        { label: 'Página web (.html)', icon: 'file', onClick: () => exportNote(id, ExportKind.HTML) },
        { label: platform.isNative() ? 'PDF (via página web)' : 'PDF / Imprimir', icon: 'download', onClick: () => printNote(id) },
      ]),
      { separator: true },
      { label: 'Aumentar fonte', icon: 'type', onClick: () => setPref('fontSize', Math.min(28, prefs.fontSize + 1)) },
      { label: 'Diminuir fonte', icon: 'type', onClick: () => setPref('fontSize', Math.max(12, prefs.fontSize - 1)) },
      { label: 'Fonte: ' + ({ sans: 'sem serifa', serif: 'serifada', mono: 'monoespaçada' })[prefs.editorFont], icon: 'type', onClick: () => setPref('editorFont', ({ sans: 'serif', serif: 'mono', mono: 'sans' })[prefs.editorFont]) },
      { label: 'Modo foco', icon: 'focus', onClick: () => setFocus(true) },
      { label: 'Ferramentas da nota', icon: 'tree', onClick: () => { if (id !== selectedId) openNote(id).then(() => openTools(ctx)); else openTools(ctx); } },
      { label: 'Mover para a lixeira', icon: 'trash', danger: true, onClick: () => trashNote(id) },
    ];
    openMenu(anchor, items);
  }

  // ----------------------------------------------------------- compartilhar/exportar
  async function copy(text, msg) { toast((await platform.copyText(text)) ? msg : 'Não foi possível copiar'); }
  async function shareNote(id) {
    const n = notes.get(id); if (!n) return;
    const text = n.kind === 'html' ? (n.body || '') : markdown(n.title, n.body);
    const ok = await platform.shareText(n.title || 'Nota', text);
    if (!ok) copy(text, 'Compartilhamento indisponível — texto copiado');
  }
  async function dataUris(body) {
    const map = new Map();
    for (const m of body.matchAll(/att:([A-Za-z0-9_-]+)/g)) {
      if (map.has(m[1])) continue;
      const a = await store.getAttachment(m[1]);
      if (a && a.type.startsWith('image/')) map.set(m[1], `data:${a.type};base64,${await blobToBase64(a.blob)}`);
    }
    return map;
  }
  async function exportNote(id, kind) {
    const n = notes.get(id); if (!n) return;
    let text;
    let name;
    let mime;
    if (n.kind === 'html') {
      // For HTML notes, export raw source for .html; wrap as text for others
      if (kind === ExportKind.HTML || kind.key === 'html') { text = n.body || ''; mime = 'text/html'; name = `${slug(n.title)}.html`; }
      else if (kind === ExportKind.TEXT) { text = (n.body || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); mime = 'text/plain'; name = `${slug(n.title)}.txt`; }
      else { text = n.body || ''; mime = 'text/html'; name = `${slug(n.title)}.html`; }
    } else {
      if (kind === ExportKind.HTML) { const uris = await dataUris(n.body); text = exportContent(kind, n.title, n.body, { resolveSrc: (s) => (s.startsWith('att:') ? uris.get(s.slice(4)) || null : s) }); }
      else text = exportContent(kind, n.title, n.body);
      name = fileName(n.title, kind);
      mime = kind.mimeType;
    }
    const r = await platform.saveFile(name, new Blob([text], { type: mime + ';charset=utf-8' }));
    toast('Salvo em ' + r.where);
  }
  async function printNote(id) {
    const n = notes.get(id); if (!n) return;
    if (n.kind === 'html') {
      const name = `${slug(n.title)}.html`;
      const r = await platform.saveFile(name, new Blob([n.body || ''], { type: 'text/html;charset=utf-8' }));
      toast('Arquivo HTML salvo em ' + r.where + '. Abra no navegador para imprimir.');
      return;
    }
    if (platform.isNative()) return exportNote(id, ExportKind.HTML);
    const uris = await dataUris(n.body);
    const doc = htmlDocument(n.title, n.body, { resolveSrc: (s) => (s.startsWith('att:') ? uris.get(s.slice(4)) || null : s) });
    const body = new DOMParser().parseFromString(doc, 'text/html').body;
    let pr = $('#print-root');
    if (!pr) { pr = h('div', { id: 'print-root', class: 'md' }); document.body.append(pr); }
    pr.replaceChildren(...body.childNodes);
    document.body.classList.add('printing');
    const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 50);
    return null;
  }
  async function exportBackup() {
    const att = await store.allAttachments();
    const json = await makeBackup(list(), att);
    const r = await platform.saveFile(`mv-anotacoes-backup-${dayKey(Date.now()).replace(/-/g, '')}.json`, new Blob([json], { type: 'application/json' }));
    toast('Backup salvo em ' + r.where);
  }
  async function exportAllMarkdown() {
    const act = list().filter((n) => n.trashed == null && (n.kind || 'md') === 'md').sort((a, b) => b.updated - a.updated);
    if (!act.length) { toast('Não há notas Markdown para exportar'); return; }
    const r = await platform.saveFile(`mv-anotacoes-${dayKey(Date.now())}.md`, new Blob([allMarkdown(act.map((n) => [n.title, n.body]))], { type: 'text/markdown;charset=utf-8' }));
    toast('Exportado em ' + r.where);
  }
  async function exportZip() {
    const act = list().filter((n) => n.trashed == null);
    if (!act.length) { toast('Não há notas para exportar'); return; }
    const atts = new Map((await store.allAttachments()).map((a) => [a.id, a]));
    const files = []; const used = new Set(); const usedNames = new Set();
    for (const n of act) {
      const ext = n.kind === 'html' ? 'html' : 'md';
      let body = n.body || '';
      if (ext === 'md') {
        body = body.replace(/(!?\[[^\]]*\]\()att:([A-Za-z0-9_-]+)(\))/g, (m, a, id, c) => {
          const att = atts.get(id); if (!att) return m;
          used.add(id); return `${a}attachments/${id.slice(0, 8)}-${att.name.replace(/[^\w.\-]+/g, '_')}${c}`;
        });
      } else {
        body = body.replace(/(att:)([A-Za-z0-9_-]+)/g, (m, p, id) => {
          const att = atts.get(id); if (!att) return m;
          used.add(id); return `attachments/${id.slice(0, 8)}-${att.name.replace(/[^\w.\-]+/g, '_')}`;
        });
      }
      let base = slug(n.title); let k = 2;
      while (usedNames.has(base + '.' + ext)) base = `${slug(n.title)}-${k++}`;
      usedNames.add(base + '.' + ext);
      const data = ext === 'md' ? markdown(n.title, body) : body;
      files.push({ name: `${base}.${ext}`, data });
    }
    for (const id of used) { const a = atts.get(id); files.push({ name: `attachments/${id.slice(0, 8)}-${a.name.replace(/[^\w.\-]+/g, '_')}`, data: new Uint8Array(await a.blob.arrayBuffer()) }); }
    const r = await platform.saveFile(`mv-anotacoes-${dayKey(Date.now())}.zip`, writeZip(files));
    toast('ZIP salvo em ' + r.where);
  }

  // --------------------------------------------------------------- importação
  async function importFiles() { const files = await platform.pickFiles({ accept: '.md,.markdown,.txt,.html,.htm,.json,.zip,text/*', multiple: true }); if (files.length) await runImport(files); }
  async function runImport(files) {
    const res = await parseImport(files);
    let added = 0; let updated = 0;
    for (const a of res.attachments) await store.putAttachment(a);
    for (const n of res.notes) {
      const cur = notes.get(n.id);
      if (cur && cur.updated >= n.updated) continue;
      cur ? updated++ : added++;
      notes.set(n.id, n);
    }
    await store.putNotes(res.notes.filter((n) => notes.get(n.id) === n));
    renderList(); renderSidebar();
    const parts = [];
    if (added) parts.push(`${added} importada${added > 1 ? 's' : ''}`);
    if (updated) parts.push(`${updated} atualizada${updated > 1 ? 's' : ''}`);
    if (res.skipped.length) parts.push(`${res.skipped.length} ignorado${res.skipped.length > 1 ? 's' : ''} (${res.skipped.map((s) => s.name + ': ' + s.reason).join('; ')})`);
    toast(parts.length ? 'Importação: ' + parts.join(', ') : 'Nada novo para importar');
  }

  // ------------------------------------------------------------------ anexos
  async function addAttachment(blob, name) {
    const a = { id: newId().replace(/-/g, '').slice(0, 16), name, type: blob.type || 'application/octet-stream', size: blob.size, created: Date.now(), blob };
    await store.putAttachment(a);
    return a;
  }
  async function attachFiles(files) {
    const n = current(); if (!n || n.trashed != null) return;
    const picked = files || await platform.pickFiles({ accept: '*/*', multiple: true });
    if (!picked.length) return;
    for (const f of picked) {
      if (f.size > 40 * 1024 * 1024) { toast(`“${f.name}” é grande demais (máx. 40 MB).`); continue; }
      const name = f.name && f.name !== 'image.png' ? f.name : `imagem-${Date.now()}.png`;
      const a = await addAttachment(f, name);
      if (n.kind === 'html') {
        if (a.type.startsWith('image/')) editor.insertAtCursor(`<img src="att:${a.id}" alt="${a.name.replace(/["<>&]/g,'')}">`);
        else editor.insertAtCursor(`<a href="att:${a.id}">${a.name.replace(/[<>&]/g,'')}</a>`);
      } else {
        editor.insertAtCursor((a.type.startsWith('image/') ? '!' : '') + `[${a.name.replace(/[\[\]]/g, '')}](att:${a.id})`);
      }
    }
    toast('Anexo adicionado');
  }
  function drawNote() {
    const n = current();
    if (!n || n.trashed != null) return;
    openDraw({ onSave: async (blob) => {
      const a = await addAttachment(blob, `desenho-${dayKey(Date.now())}-${Date.now() % 100000}.png`);
      if (n.kind === 'html') editor.insertAtCursor(`<img src="att:${a.id}" alt="desenho">`);
      else editor.insertAtCursor(`![desenho](att:${a.id})`);
      toast('Desenho inserido');
    } });
  }
  async function saveAttachment(id) {
    const a = await store.getAttachment(id);
    if (!a) { toast('Anexo não encontrado'); return; }
    const r = await platform.saveFile(a.name, a.blob);
    toast('Salvo em ' + r.where);
  }
  async function cleanOrphans() {
    const used = new Set();
    for (const n of list()) for (const m of n.body.matchAll(/att:([A-Za-z0-9_-]+)/g)) used.add(m[1]);
    for (const n of list()) for (const v of await store.versionsOf(n.id)) for (const m of v.body.matchAll(/att:([A-Za-z0-9_-]+)/g)) used.add(m[1]);
    let removed = 0; let bytes = 0;
    for (const a of await store.allAttachments()) if (!used.has(a.id)) { await store.deleteAttachment(a.id); preview.forget(a.id); removed++; bytes += a.size; }
    toast(removed ? `${removed} anexo(s) removido(s) (${(bytes / 1024).toFixed(0)} KB)` : 'Nenhum anexo sem uso');
  }
  async function storageInfo() {
    let txt = `Banco local: ${store.kind === 'indexeddb' ? 'IndexedDB' : 'memória (temporário — dados não persistem!)'} · ${notes.size} notas`;
    try {
      const est = await navigator.storage?.estimate?.();
      if (est) txt += ` · usando ${(est.usage / 1048576).toFixed(1)} MB de ${(est.quota / 1048576).toFixed(0)} MB`;
      const p = await navigator.storage?.persisted?.();
      if (p != null) txt += p ? ' · armazenamento protegido' : ' · armazenamento não protegido';
    } catch { /* ignora */ }
    return txt;
  }
  async function wipeAll() {
    await store.clearAll(); notes.clear(); pending.clear(); snap.clear(); selectedId = null;
    renderChrome(); renderList(); renderSidebar(); toast('Todos os dados foram apagados');
  }

  function openFind() { if (!current()) return; if (effectiveMode() === 'preview') setMode('edit'); editor.openFind(); }
  function closeSheets() { while (closeTopSheet()) { /* fecha todas */ } }

  const commands = () => [
    { label: 'Nova nota', icon: 'plus', run: () => createNote() },
    { label: 'Diário de hoje', icon: 'book', run: openDaily },
    ...TEMPLATES.filter((t) => !['blank', 'daily'].includes(t.id)).map((t) => ({ label: 'Novo: ' + t.name, icon: 'file', run: () => createNote(fromTemplate(t.id)) })),
    { label: 'Localizar na nota', icon: 'search', run: openFind },
    { label: 'Alternar editar / visualizar', icon: 'eye', run: () => setMode(mode === 'preview' ? 'edit' : 'preview') },
    { label: 'Modo dividido (editar + visualizar)', icon: 'columns', run: () => setMode('split') },
    { label: 'Modo foco', icon: 'focus', run: () => setFocus(true) },
    { label: 'Ferramentas da nota (estrutura, links, anexos, versões)', icon: 'tree', run: () => openTools(ctx) },
    { label: 'Anexar arquivo', icon: 'clip', run: () => attachFiles() },
    { label: 'Novo desenho', icon: 'draw', run: drawNote },
    { label: 'Fixar / desafixar nota', icon: 'pin', run: togglePin },
    { label: 'Ir para: Todas', icon: 'file', run: () => setFilter('all') },
    { label: 'Ir para: Fixadas', icon: 'pin', run: () => setFilter('pinned') },
    { label: 'Ir para: Arquivadas', icon: 'archive', run: () => setFilter('archived') },
    { label: 'Ir para: Lixeira', icon: 'trash', run: () => setFilter('trash') },
    { label: 'Calendário', icon: 'calendar', run: () => openCalendar(ctx) },
    { label: 'Estatísticas', icon: 'chart', run: () => openStats(ctx) },
    { label: 'Importar arquivos', icon: 'upload', run: importFiles },
    { label: 'Backup completo (.json)', icon: 'download', run: exportBackup },
    { label: 'Exportar todas as notas (.md)', icon: 'file', run: exportAllMarkdown },
    { label: 'Exportar .zip (um .md por nota)', icon: 'archive', run: exportZip },
    { label: 'Aumentar fonte', icon: 'type', run: () => setPref('fontSize', Math.min(28, prefs.fontSize + 1)) },
    { label: 'Diminuir fonte', icon: 'type', run: () => setPref('fontSize', Math.max(12, prefs.fontSize - 1)) },
    { label: 'Alternar tema claro / escuro', icon: 'moon', run: () => setPref('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark') },
    { label: 'Cor de destaque: azul elétrico', icon: 'sun', run: () => setPref('accent', 'blue') },
    { label: 'Cor de destaque: dourado', icon: 'sun', run: () => setPref('accent', 'gold') },
    { label: 'Configurações', icon: 'settings', run: () => openSettings(ctx) },
  ];

  // ==================================================================== ctx
  const ctx = {
    store, get prefs() { return prefs; }, setPref, commands, copy,
    notes: list, currentNote: current, openNote: (id) => openNote(id, { focus: false }), openWiki, createNote,
    setDay, setTag, closeAllSheets: closeSheets,
    goToHeading(it) {
      if (effectiveMode() === 'preview') { preview.scrollToHeading(it.index); return; }
      const lines = editor.getText().split('\n');
      let off = 0; for (let i = 0; i < it.line; i++) off += lines[i].length + 1;
      editor.focus(); editor.revealOffset(off);
      if (effectiveMode() === 'split' && (ctx.currentNote()?.kind || 'md') === 'md') preview.scrollToHeading(it.index);
    },
    attachFiles: () => attachFiles(), draw: drawNote, saveAttachment,
    snapshotNow: async (force) => { const n = current(); if (n) { await flushNow(); await initSnap(n); await maybeSnapshot(n, force); } },
    restoreVersion: (v) => { const n = current(); if (!n) return; editor.title.value = v.title; editor.sizeTitle(); patchNote(n.id, { title: v.title }); editor.replaceAllText(v.body); },
    exportBackup, exportAllMarkdown, exportZip, importFiles, cleanOrphans, storageInfo, wipeAll,
  };

  // ===================================================== eventos globais
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (e.key === 'Escape') {
      if (closeTopSheet()) { e.preventDefault(); return; }
      if (editor.find.open) { editor.closeFind(); e.preventDefault(); return; }
      if (app.dataset.focus === 'on') { setFocus(false); e.preventDefault(); return; }
      if (app.dataset.drawer === 'open') { setDrawer(false); e.preventDefault(); return; }
      return;
    }
    if (!mod) return;
    if (k === 'k' && !e.shiftKey) { e.preventDefault(); closeAnyMenu(); openPalette(ctx); }
    else if (k === 'p' && e.shiftKey) { e.preventDefault(); openPalette(ctx); }
    else if (k === 'n' && (e.altKey || !e.shiftKey)) { e.preventDefault(); createNote(); }
    else if (k === 'd' && e.altKey) { e.preventDefault(); openDaily(); }
    else if (k === 'f' && !e.shiftKey && current()) { e.preventDefault(); openFind(); }
    else if (k === 'f' && e.shiftKey) { e.preventDefault(); searchInput.focus(); searchInput.select(); }
    else if (k === '/' && current()) { e.preventDefault(); setMode(mode === 'preview' ? 'edit' : 'preview'); }
    else if (k === 's') { e.preventDefault(); flushNow().then(() => toast('Salvo')); }
  });
  const saveAll = () => { flush.cancel(); for (const id of pending) { const n = notes.get(id); if (n) store.putNote(n); } pending.clear(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveAll(); });
  window.addEventListener('pagehide', saveAll);
  window.addEventListener('resize', debounce(() => { renderChrome(); editor.afterChange(false); if (effectiveMode() !== 'edit' && current()?.kind !== 'html') renderPreview(); }, 150));
  platform.onBackButton(() => {
    if (sheetDepth()) { closeTopSheet(); return true; }
    if (editor.find.open) { editor.closeFind(); return true; }
    if (app.dataset.focus === 'on') { setFocus(false); return true; }
    if (app.dataset.drawer === 'open') { setDrawer(false); return true; }
    if (narrow() && app.dataset.pane === 'editor') { goList(); return true; }
    if (view.tag || view.day || view.query) { searchInput.value = ''; view.query = ''; view.tag = null; view.day = null; renderList(); renderSidebar(); return true; }
    return false;
  });

  // ================================================================ início
  applyTheme();
  for (const n of list()) if (isBlank(n) && n.trashed == null && !n.pinned) { notes.delete(n.id); await store.deleteNote(n.id); }
  if (!notes.size && !localStorage.getItem('mv.welcomed')) {
    localStorage.setItem('mv.welcomed', '1');
    const n = normalizeNote({ id: newId(), title: 'Bem-vindo ao MV Anotações', body: WELCOME, tags: ['guia'], pinned: true, created: Date.now(), updated: Date.now() });
    notes.set(n.id, n); await store.putNote(n);
  }
  renderSidebar(); renderList(); renderChrome();
  if (!narrow() && notes.size) {
    const first = filtered()[0];
    if (first) await openNote(first.id);
  }
  platform.requestPersistence();
  if ('serviceWorker' in navigator && !platform.isNative() && /^https?:$/.test(location.protocol) && !opts.noSw) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  return { ctx, notes, editor, preview, createNote, openNote, setMode, view, store };
}

const WELCOME = `# Bem-vindo ao MV Anotações

Um editor **Markdown** que funciona 100% *offline*: suas notas ficam neste aparelho, sem conta e sem servidor.

## O que você pode fazer
- [x] Escrever com realce de sintaxe ao vivo e barra de formatação
- [x] Alternar entre **Editar**, **Dividido** e **Visualizar**
- [ ] Marcar tarefas direto na visualização (toque na caixinha)
- [ ] Digitar \`/\` numa linha vazia para abrir o menu de comandos

## Organização
Use # no texto para criar etiquetas, inclusive aninhadas, como #estudo/matemática, fixe notas, arquive, use a lixeira e o calendário.
Crie links entre notas com [[Bem-vindo ao MV Anotações]] — o link aparece em *Ferramentas › Links*.

## Tabelas, código e imagens
| Recurso | Como |
| :-- | :--: |
| Tabela | botão de tabela ou \`/tabela\` |
| Imagem | colar, arrastar ou botão de anexo |
| Desenho | botão de caneta |

\`\`\`js
console.log('Olá, MV!');
\`\`\`

## Dados seguros
Em *Configurações* você faz **backup completo** (.json), exporta todas as notas (.md ou .zip) e importa arquivos .md/.txt, backups e exportações do Memos.

> Dica: **Ctrl+K** abre a paleta de comandos; **Ctrl+F** localiza e substitui.
`;
