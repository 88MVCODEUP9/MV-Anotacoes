// Superfície de edição de código: <textarea> transparente por cima de uma camada de realce VIRTUALIZADA.
// - Altura de linha FIXA em pixels inteiros (sem quebra automática) → numeração e realce nunca desalinham.
// - Só as linhas visíveis (+ margem) existem no DOM → milhares ou milhões de linhas, sem travar.
// - O próprio textarea rola; realce, numeração e marcas só acompanham por transform.
import { h } from './dom.js';
import { SyntaxIndex, lexLine, lastHtml } from '../domain/htmlsyntax.js';

const PAD_TOP = 10;   // px acima da primeira linha
const BUF = 30;       // linhas extras renderizadas acima/abaixo da janela visível
const LONG_LINE = 3000; // linhas maiores que isso são desenhadas sem realce

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const IOS = typeof navigator !== 'undefined' && /iP(hone|ad|od)/.test(navigator.userAgent);

export class CodeView {
  constructor() {
    this.idx = new SyntaxIndex();
    this.size = 15;
    this.lh = 26;
    this.matches = [];
    this.cur = -1;
    this.activeLine = 0;
    this.rf = 0; this.rl = -1;
    this._digits = 0;
    this._raf = 0;

    this.ta = h('textarea', {
      class: 'cv-ta', wrap: 'off', spellcheck: 'false', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off',
      'aria-label': 'Código HTML', placeholder: 'Escreva seu HTML aqui…',
    });
    this.hl = h('pre', { class: 'cv-layer cv-hl', 'aria-hidden': 'true' });
    this.marks = h('pre', { class: 'cv-layer cv-marks', 'aria-hidden': 'true' });
    this.curLine = h('div', { class: 'cv-cur', 'aria-hidden': 'true' });
    this.gIn = h('pre', { class: 'cv-gutter-in', 'aria-hidden': 'true' });
    this.gutter = h('div', { class: 'cv-gutter', title: 'Clique para selecionar a linha' }, this.gIn);
    this.main = h('div', { class: 'cv-main' }, this.curLine, this.marks, this.hl, this.ta);
    this.root = h('div', { class: 'codeview' }, this.gutter, this.main);

    this.ta.addEventListener('scroll', () => this.renderWindow(false), { passive: true });
    this.gutter.addEventListener('wheel', (e) => { this.ta.scrollTop += e.deltaY; this.ta.scrollLeft += e.deltaX; e.preventDefault(); }, { passive: false });
    this.gutter.addEventListener('pointerdown', (e) => this.onGutterDown(e));
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (this.main.clientHeight) this.renderWindow(true); }).observe(this.main);
  }

  // ------------------------------------------------------------ medidas
  setSize(px) {
    const size = IOS ? Math.max(16, px) : px; // iOS dá zoom ao focar campos com fonte < 16px
    this.size = size;
    this.lh = Math.round(size * 1.7);
    this.root.style.setProperty('--cv-size', size + 'px');
    this.root.style.setProperty('--cv-lh', this.lh + 'px');
    this.root.style.setProperty('--cv-pad', PAD_TOP + 'px');
    this.renderWindow(true);
  }

  get lineCount() { return this.idx.length; }

  // ------------------------------------------------------------ texto
  /** Reindexa o texto atual do textarea e redesenha. Chamar após qualquer mudança de conteúdo. */
  refresh() {
    this.idx.update(this.ta.value);
    const digits = Math.max(2, String(this.idx.length).length);
    if (digits !== this._digits) { this._digits = digits; this.gutter.style.width = `calc(${digits}ch + 24px)`; }
    this.activeLine = this.lineOfOffset(this.caretOffset());
    this.renderWindow(true);
  }

  lineOfOffset(off) { return this.idx.lineOf(Math.max(0, off)); }
  lineCol(off) { const l = this.idx.lineOf(off); return { line: l, col: off - this.idx.starts[l] }; }
  lineStart(line) { return this.idx.starts[Math.max(0, Math.min(line, this.idx.length - 1))]; }
  lineEnd(line) { const l = Math.max(0, Math.min(line, this.idx.length - 1)); return this.idx.starts[l] + this.idx.lines[l].length; }
  caretOffset() { const t = this.ta; return t.selectionDirection === 'backward' ? t.selectionStart : t.selectionEnd; }

  // ------------------------------------------------------------ desenho
  renderWindow(force) {
    const total = this.idx.length;
    const lh = this.lh;
    const st = this.ta.scrollTop;
    const sl = this.ta.scrollLeft;
    const vh = this.ta.clientHeight || this.main.clientHeight || 600;
    const vFirst = Math.max(0, Math.floor((st - PAD_TOP) / lh));
    const vLast = Math.min(total - 1, Math.ceil((st + vh - PAD_TOP) / lh));
    const inside = this.rl >= this.rf && vFirst >= this.rf + (this.rf === 0 ? 0 : 3) && vLast <= this.rl - (this.rl >= total - 1 ? 0 : 3);
    if (force || !inside) {
      this.rf = Math.max(0, vFirst - BUF);
      this.rl = Math.min(total - 1, vLast + BUF);
      this.paint();
    }
    const y = PAD_TOP + this.rf * lh - st;
    const t = `translate(${-sl}px, ${y}px)`;
    this.hl.style.transform = t;
    this.marks.style.transform = t;
    this.gIn.style.transform = `translateY(${y}px)`;
    this.curLine.style.transform = `translateY(${PAD_TOP + this.activeLine * lh - st}px)`;
  }

  paint() {
    const { idx, rf, rl } = this;
    let code = ''; let nums = '';
    for (let i = rf; i <= rl; i++) {
      const line = idx.lines[i];
      if (line.length > LONG_LINE) code += esc(line) + '\n';
      else { lexLine(line, idx.states[i], true); code += lastHtml() + '\n'; }
      nums += (i === this.activeLine ? '<span class="a">' : '<span>') + (i + 1) + '</span>\n';
    }
    this.hl.innerHTML = code;
    this.gIn.innerHTML = nums;
    this.paintMarks();
  }

  paintMarks() {
    const ms = this.matches;
    if (!ms.length) { if (this.marks.firstChild) this.marks.textContent = ''; return; }
    const { idx, rf, rl } = this;
    // primeiro resultado que termina depois do começo da janela (busca binária)
    const winStart = idx.starts[rf];
    let lo = 0; let hi = ms.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (ms[mid].end <= winStart) lo = mid + 1; else hi = mid; }
    let mi = lo;
    let html = '';
    for (let i = rf; i <= rl; i++) {
      const ls = idx.starts[i]; const line = idx.lines[i]; const le = ls + line.length;
      while (mi < ms.length && ms[mi].end <= ls) mi++;
      let p = 0; let row = '';
      for (let j = mi; j < ms.length && ms[j].start < le; j++) {
        const a = Math.max(0, ms[j].start - ls); const b = Math.min(line.length, ms[j].end - ls);
        if (b <= a || a < p) continue;
        row += esc(line.slice(p, a)) + `<mark class="${j === this.cur ? 'mc' : 'm'}">${esc(line.slice(a, b))}</mark>`;
        p = b;
      }
      html += row + '\n';
    }
    this.marks.innerHTML = html;
  }

  setMarks(matches, cur) {
    this.matches = matches || [];
    this.cur = cur;
    this.paintMarks();
  }

  /** Atualiza a linha ativa (destaque da linha e do número). */
  updateActive() {
    const line = this.lineOfOffset(this.caretOffset());
    if (line === this.activeLine) return;
    this.activeLine = line;
    this.renderWindow(true);
  }

  // ------------------------------------------------------------ navegação
  revealLine(line, { center = false } = {}) {
    const lh = this.lh; const vh = this.ta.clientHeight;
    const top = PAD_TOP + line * lh;
    if (center) this.ta.scrollTop = Math.max(0, top - vh / 2 + lh / 2);
    else if (top < this.ta.scrollTop + lh) this.ta.scrollTop = Math.max(0, top - lh);
    else if (top + lh * 2 > this.ta.scrollTop + vh) this.ta.scrollTop = top + lh * 2 - vh;
    this.renderWindow(false);
  }

  /** Garante que o cursor esteja visível (após edições feitas por código). */
  ensureCaretVisible() { this.revealLine(this.lineOfOffset(this.caretOffset())); }

  onGutterDown(e) {
    if (e.button > 0) return;
    e.preventDefault();
    const rect = this.gutter.getBoundingClientRect();
    const line = Math.min(this.idx.length - 1, Math.max(0, Math.floor((e.clientY - rect.top + this.ta.scrollTop - PAD_TOP) / this.lh)));
    const a = this.lineStart(line);
    const b = line + 1 < this.idx.length ? a + this.idx.lines[line].length + 1 : this.lineEnd(line);
    this.ta.focus({ preventScroll: true });
    this.ta.setSelectionRange(a, b);
    this.ta.dispatchEvent(new Event('select'));
  }
}
