// Sandboxed HTML preview (iframe). No access to app storage/context.
import { h } from './dom.js';
import { icon } from './icons.js';

export class HtmlPreview {
  constructor({ loadAttachment } = {}) {
    this.loadAttachment = loadAttachment;
    this.root = h('div', { class: 'html-preview' });
    this.frameWrap = h('div', { class: 'html-frame-wrap' });
    this.frame = h('iframe', {
      class: 'html-frame',
      title: 'Pré-visualização HTML',
      sandbox: 'allow-scripts', // no allow-same-origin, no forms, no top-navigation
      referrerpolicy: 'no-referrer',
      loading: 'lazy',
    });
    this.bar = h('div', { class: 'html-preview-bar' },
      h('span', { class: 'muted small', text: 'Pré-visualização isolada (sandbox)' }),
      h('div', { class: 'grow' }),
      h('button', { type: 'button', class: 'btn sm', html: icon('restore', 14) + '<span>Recarregar</span>', onclick: () => this.reload() }),
      h('button', { type: 'button', class: 'btn sm', html: icon('focus', 14) + '<span>Tela cheia</span>', onclick: () => this.toggleFullscreen() }),
    );
    this.frameWrap.append(this.frame);
    this.root.append(this.bar, this.frameWrap);
    this._lastSrc = '';
    this._full = false;
    this._urls = new Map();
    this._token = 0;
  }

  async _resolveAtts(html) {
    if (!this.loadAttachment) return html;
    const ids = [...new Set([...String(html).matchAll(/att:([A-Za-z0-9_-]+)/g)].map((m) => m[1]))];
    for (const id of ids) {
      if (this.urlsHas(id)) continue;
      try {
        const att = await this.loadAttachment(id);
        if (att?.blob) this._urls.set(id, await this._blobToDataUrl(att.blob, att.type));
      } catch { /* ignore */ }
    }
    return String(html).replace(/att:([A-Za-z0-9_-]+)/g, (m, id) => this._urls.get(id) || m);
  }

  _blobToDataUrl(blob, type) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error || new Error('read error'));
      r.readAsDataURL(blob);
    });
  }
  urlsHas(id) { return this._urls.has(id); }

  async render(html) {
    const token = ++this._token;
    const resolved = await this._resolveAtts(html || '');
    if (token !== this._token) return;
    this._lastSrc = resolved;
    // Use srcdoc for isolation. No parent access.
    this.frame.srcdoc = this._lastSrc;
  }

  async reload() {
    const token = ++this._token;
    // Force reload by resetting srcdoc
    const s = this._lastSrc;
    this.frame.srcdoc = '';
    setTimeout(() => { if (token === this._token) this.frame.srcdoc = s; }, 0);
  }

  toggleFullscreen() {
    this._full = !this._full;
    this.root.classList.toggle('fullscreen', this._full);
    this.bar.querySelectorAll('button')[1].innerHTML = icon(this._full ? 'x' : 'focus', 14) + `<span>${this._full ? 'Sair da tela cheia' : 'Tela cheia'}</span>`;
  }
}
