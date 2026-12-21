// Pré-visualização HTML isolada.
// O HTML do usuário roda em um <iframe sandbox> (sem allow-same-origin) DENTRO de uma página-ponte (preview-frame.html),
// que não herda o CSP restritivo do app — por isso <script> inline, CDNs, fontes e fetch() funcionam na prévia
// sem dar ao código do usuário acesso às notas, ao armazenamento ou à origem do app.
import { h, toast } from './dom.js';
import { icon } from './icons.js';

/* global __MV_SINGLE__, __MV_SHIM__ */
const SINGLE = typeof __MV_SINGLE__ !== 'undefined' && __MV_SINGLE__;
const SHIM_SRC = typeof __MV_SHIM__ !== 'undefined' ? __MV_SHIM__ : '';
const MAX_LOG = 300;

const DEVICES = [
  ['', 'Responsivo'],
  ['390', 'Celular (390)'],
  ['768', 'Tablet (768)'],
  ['1280', 'Desktop (1280)'],
];

function shimDocument() {
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<style>html,body{margin:0;height:100%;background:#fff;overflow:hidden}iframe{position:absolute;inset:0;width:100%;height:100%;border:0;background:#fff;display:block}</style>'
    + '</head><body><script>' + SHIM_SRC.replace(/<\/script/gi, '<\\/script') + '<\/script></body></html>';
}

export class HtmlPreview {
  constructor({ loadAttachment, onJump } = {}) {
    this.loadAttachment = loadAttachment;
    this.onJump = onJump;
    this._urls = new Map();
    this._token = 0;
    this._raw = '';
    this._resolved = null;
    this._key = null;
    this._ready = false;
    this._queued = null;
    this._auto = true;
    this._full = false;
    this._errors = 0;
    this._logs = 0;
    this.popup = null;

    this.frame = h('iframe', { class: 'html-frame', title: 'Pré-visualização HTML', referrerpolicy: 'no-referrer' });
    this.stage = h('div', { class: 'html-stage' }, this.frame);
    this.frameWrap = h('div', { class: 'html-frame-wrap' }, this.stage);

    // barra
    this.autoBtn = h('button', { type: 'button', class: 'btn sm toggle active', title: 'Atualizar a prévia enquanto você digita', 'aria-pressed': 'true', onclick: () => this.setAuto(!this._auto) }, h('span', { text: 'Auto' }));
    this.deviceSel = h('select', { class: 'ed-heading html-device', 'aria-label': 'Largura da prévia', title: 'Largura da prévia' }, ...DEVICES.map(([v, t]) => h('option', { value: v, text: t })));
    this.deviceSel.addEventListener('change', () => this.setWidth(this.deviceSel.value));
    this.badge = h('span', { class: 'badge', hidden: true });
    this.consoleBtn = h('button', { type: 'button', class: 'btn sm', title: 'Console: mensagens e erros do seu código', onclick: () => this.toggleConsole() }, h('span', { html: icon('terminal', 14) }), h('span', { text: 'Console' }), this.badge);
    this.fullBtn = h('button', { type: 'button', class: 'btn sm', title: 'Tela cheia', onclick: () => this.toggleFullscreen() });
    this.bar = h('div', { class: 'html-preview-bar' },
      h('span', { class: 'muted small html-bar-label', text: 'Prévia isolada' }),
      h('div', { class: 'grow' }),
      this.autoBtn, this.deviceSel, this.consoleBtn,
      h('button', { type: 'button', class: 'btn sm', title: 'Recarregar a prévia do zero', onclick: () => this.reload() }, h('span', { html: icon('restore', 14) }), h('span', { class: 'lbl', text: 'Recarregar' })),
      h('button', { type: 'button', class: 'btn sm', title: 'Abrir em uma nova aba', onclick: () => this.openTab() }, h('span', { html: icon('external', 14) }), h('span', { class: 'lbl', text: 'Nova aba' })),
      this.fullBtn);
    this._paintFull();

    // console
    this.logBox = h('div', { class: 'html-log', role: 'log', 'aria-live': 'polite' });
    this.consolePanel = h('div', { class: 'html-console', hidden: true },
      h('div', { class: 'html-console-head' }, h('strong', { text: 'Console' }), h('div', { class: 'grow' }),
        h('button', { type: 'button', class: 'btn sm', text: 'Limpar', onclick: () => this.clearLog() }),
        h('button', { type: 'button', class: 'icon-btn sm', title: 'Fechar console', 'aria-label': 'Fechar console', html: icon('x', 16), onclick: () => this.toggleConsole(false) })),
      this.logBox);

    this.root = h('div', { class: 'html-preview' }, this.bar, this.frameWrap, this.consolePanel);

    window.addEventListener('message', (e) => this.onMessage(e));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this._full) { e.preventDefault(); e.stopPropagation(); this.toggleFullscreen(false); } }, true);

    if (SINGLE) this.frame.srcdoc = shimDocument();
    else this.frame.src = new URL('preview-frame.html', document.baseURI).href;
  }

  // ------------------------------------------------------------ ponte
  _send(target, msg) { try { target.postMessage({ mvHost: 1, ...msg }, '*'); } catch { /* quadro ainda não existe */ } }

  onMessage(e) {
    const d = e.data;
    if (!d || !d.mvPreviewMsg) return;
    const fromFrame = e.source === this.frame.contentWindow;
    const fromPopup = !!this.popup && e.source === this.popup;
    if (!fromFrame && !fromPopup) return;
    if (d.type === 'ready') {
      if (fromFrame) { this._ready = true; if (this._queued) { const q = this._queued; this._queued = null; this._push(q); } }
      else if (this._resolved != null) this._send(this.popup, { type: 'render', html: this._resolved, reset: true });
      return;
    }
    if (!fromFrame) return;
    if (d.type === 'start') { this.clearLog(); return; }
    if (d.type === 'clear') { this.clearLog(); return; }
    if (d.type === 'log') this.addLog(d.data.level, d.data.text, d.data.line);
  }

  _push(msg) {
    if (!this._ready) { this._queued = msg; return; }
    this._send(this.frame.contentWindow, msg);
    if (this.popup && !this.popup.closed) this._send(this.popup, msg);
  }

  // ------------------------------------------------------------ anexos (att:ID → data URL)
  async _resolveAtts(html) {
    if (!this.loadAttachment) return html;
    const ids = [...new Set([...String(html).matchAll(/att:([A-Za-z0-9_-]+)/g)].map((m) => m[1]))];
    for (const id of ids) {
      if (this._urls.has(id)) continue;
      try {
        const att = await this.loadAttachment(id);
        if (att?.blob) this._urls.set(id, await this._blobToDataUrl(att.blob));
      } catch { /* anexo ausente: mantém o att:ID */ }
    }
    return String(html).replace(/att:([A-Za-z0-9_-]+)/g, (m, id) => this._urls.get(id) || m);
  }

  _blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error || new Error('Falha ao ler o anexo'));
      r.readAsDataURL(blob);
    });
  }

  // ------------------------------------------------------------ API
  /** Mostra o HTML agora. `key` identifica a nota: ao mudar, a rolagem e o console recomeçam. */
  async render(html, { key = this._key, reset = false } = {}) {
    this._raw = html || '';
    const newDoc = key !== this._key;
    this._key = key;
    if (newDoc) this.clearLog();
    const token = ++this._token;
    const resolved = await this._resolveAtts(this._raw);
    if (token !== this._token) return;
    this._resolved = resolved;
    this._push({ type: 'render', html: resolved, reset: reset || newDoc });
  }

  /** Atualização vinda da digitação: respeita o botão "Auto" e agrupa teclas. */
  update(html) {
    this._raw = html || '';
    if (!this._auto) return;
    clearTimeout(this._t);
    this._t = setTimeout(() => this.render(this._raw), 220);
  }

  reload() { this.clearLog(); this.render(this._raw, { reset: true }); }

  setAuto(on) {
    this._auto = !!on;
    this.autoBtn.classList.toggle('active', this._auto);
    this.autoBtn.setAttribute('aria-pressed', String(this._auto));
    if (this._auto) this.render(this._raw);
  }

  setWidth(px) {
    this.deviceSel.value = px || '';
    this.stage.style.width = px ? px + 'px' : '';
    this.stage.classList.toggle('device', !!px);
  }

  openTab() {
    if (SINGLE) {
      const url = URL.createObjectURL(new Blob([this._resolved ?? this._raw], { type: 'text/html' }));
      const w = window.open(url, '_blank');
      if (!w) toast('O navegador bloqueou a nova aba. Permita pop-ups para este site.');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      return;
    }
    const w = window.open(new URL('preview-frame.html', document.baseURI).href + '#standalone', '_blank');
    if (!w) { toast('O navegador bloqueou a nova aba. Permita pop-ups para este site.'); return; }
    this.popup = w;
  }

  toggleFullscreen(on = !this._full) {
    this._full = !!on;
    this.root.classList.toggle('fullscreen', this._full);
    this._paintFull();
  }

  _paintFull() {
    this.fullBtn.replaceChildren(h('span', { html: icon(this._full ? 'x' : 'focus', 14) }), h('span', { class: 'lbl', text: this._full ? 'Sair' : 'Tela cheia' }));
    this.fullBtn.title = this._full ? 'Sair da tela cheia (Esc)' : 'Tela cheia';
  }

  // ------------------------------------------------------------ console
  toggleConsole(on = this.consolePanel.hidden) {
    this.consolePanel.hidden = !on;
    this.root.classList.toggle('console-open', on);
    if (on) this.logBox.scrollTop = this.logBox.scrollHeight;
  }

  addLog(level, text, line) {
    const lvl = ['error', 'warn', 'info', 'debug'].includes(level) ? level : 'log';
    const row = h('div', { class: 'log-row ' + lvl }, h('span', { class: 'log-text', text: String(text) }));
    if (line > 0 && this.onJump) row.append(h('button', { type: 'button', class: 'log-line', text: 'linha ' + line, title: 'Ir para esta linha no código', onclick: () => this.onJump(line) }));
    this.logBox.append(row);
    while (this.logBox.childElementCount > MAX_LOG) this.logBox.firstElementChild.remove();
    this._logs++; if (lvl === 'error') this._errors++;
    this._paintBadge();
    if (!this.consolePanel.hidden) this.logBox.scrollTop = this.logBox.scrollHeight;
  }

  clearLog() {
    this.logBox.replaceChildren();
    this._logs = 0; this._errors = 0;
    this._paintBadge();
  }

  _paintBadge() {
    const n = this._logs;
    this.badge.hidden = !n;
    this.badge.textContent = n > 99 ? '99+' : String(n);
    this.badge.classList.toggle('err', this._errors > 0);
  }
}
