// Pré-visualização do Markdown (tarefas clicáveis, links entre notas, etiquetas, anexos locais).
import { h } from './dom.js';
import { renderHtml } from '../domain/markdown.js';

export class Preview {
  constructor({ loadAttachment, wikiExists, onToggleTask, onTag, onWiki, onAttachment }) {
    this.opts = { loadAttachment, wikiExists, onToggleTask, onTag, onWiki, onAttachment };
    this.urls = new Map();
    this.token = 0;
    this.root = h('article', { class: 'preview md', 'aria-label': 'Visualização da nota' });
    this.root.addEventListener('change', (e) => {
      const el = e.target;
      if (el instanceof HTMLInputElement && el.dataset.line != null) this.opts.onToggleTask(Number(el.dataset.line), el.checked);
    });
    this.root.addEventListener('click', (e) => {
      const a = e.target.closest?.('a');
      if (!a) return;
      if (a.classList.contains('tag')) { e.preventDefault(); this.opts.onTag(a.dataset.tag); }
      else if (a.classList.contains('wikilink')) { e.preventDefault(); this.opts.onWiki(a.dataset.title); }
      else if (a.classList.contains('att-link')) { e.preventDefault(); this.opts.onAttachment(a.dataset.att); }
    });
  }

  async ensureUrls(source) {
    for (const m of source.matchAll(/att:([A-Za-z0-9_-]+)/g)) {
      const id = m[1];
      if (this.urls.has(id)) continue;
      const att = await this.opts.loadAttachment(id);
      if (att) this.urls.set(id, URL.createObjectURL(att.blob));
    }
  }

  async render(title, source) {
    const token = ++this.token;
    await this.ensureUrls(source);
    if (token !== this.token) return;
    const html = renderHtml(source, {
      interactive: true, ids: true,
      resolveSrc: (src) => (src.startsWith('att:') ? this.urls.get(src.slice(4)) || null : src),
      wikiExists: this.opts.wikiExists,
    });
    const scroll = this.root.scrollTop;
    this.root.innerHTML = (title ? `<h1 class="pv-title"></h1>` : '') + (html || '<p class="pv-empty">Nada para mostrar ainda.</p>');
    if (title) this.root.querySelector('.pv-title').textContent = title;
    this.root.scrollTop = scroll;
  }

  scrollToHeading(index) {
    const el = this.root.querySelector(`#h${index}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  forget(id) {
    const u = this.urls.get(id);
    if (u) { URL.revokeObjectURL(u); this.urls.delete(id); }
  }
}
