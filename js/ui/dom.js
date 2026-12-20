// Utilitários de interface: h(), toast, menu suspenso, caixas de diálogo e folhas (sheets).
import { icon } from './icons.js';

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function iconButton(name, label, onClick, extra = {}) {
  return h('button', { type: 'button', class: 'icon-btn' + (extra.class ? ' ' + extra.class : ''), title: label, 'aria-label': label, html: icon(name, extra.size || 20), onclick: onClick, ...(extra.attrs || {}) });
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ------------------------------------------------------------------ toast
let toastTimer;
export function toast(message, action) {
  let box = $('#toast');
  if (!box) { box = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(box); }
  box.replaceChildren(h('span', { text: message }));
  if (action) box.append(h('button', { type: 'button', class: 'toast-action', text: action.label, onclick: () => { action.onClick(); box.classList.remove('show'); } }));
  box.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), action ? 6000 : 2600);
}

// ------------------------------------------------------------ menu suspenso
let closeMenu = null;
export function closeAnyMenu() { if (closeMenu) closeMenu(); }

/** items: [{label, icon, onClick, danger, checked, disabled, separator, header}] */
export function openMenu(anchor, items, { align = 'right' } = {}) {
  closeAnyMenu();
  const menu = h('div', { class: 'menu', role: 'menu' });
  for (const it of items) {
    if (it.separator) { menu.append(h('div', { class: 'menu-sep' })); continue; }
    if (it.header) { menu.append(h('div', { class: 'menu-header', text: it.header })); continue; }
    menu.append(h('button', {
      type: 'button', role: 'menuitem', class: 'menu-item' + (it.danger ? ' danger' : '') + (it.checked ? ' checked' : ''),
      disabled: it.disabled, onclick: () => { closeAnyMenu(); it.onClick?.(); },
    }, h('span', { class: 'mi-ic', html: it.icon ? icon(it.icon, 18) : '' }), h('span', { class: 'mi-label', text: it.label }),
    it.checked ? h('span', { class: 'mi-check', html: icon('check', 16) }) : null));
  }
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  let left = align === 'right' ? r.right - mw : r.left;
  left = Math.max(8, Math.min(left, window.innerWidth - mw - 8));
  let top = r.bottom + 6;
  if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
  menu.style.maxHeight = (window.innerHeight - 16) + 'px';
  const onDoc = (e) => { if (!menu.contains(e.target)) closeAnyMenu(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeAnyMenu(); } };
  setTimeout(() => document.addEventListener('pointerdown', onDoc, true), 0);
  document.addEventListener('keydown', onKey, true);
  closeMenu = () => {
    document.removeEventListener('pointerdown', onDoc, true);
    document.removeEventListener('keydown', onKey, true);
    menu.remove(); closeMenu = null;
  };
  menu.querySelector('.menu-item:not([disabled])')?.focus({ preventScroll: true });
  return closeMenu;
}

// ------------------------------------------------------------- folhas / diálogos
const sheetStack = [];
export function sheetDepth() { return sheetStack.length; }
export function closeTopSheet() { const s = sheetStack[sheetStack.length - 1]; if (s) { s.close(); return true; } return false; }

/** Abre uma folha modal. build(container, close) preenche o conteúdo. */
export function openSheet({ title, wide = false, build, onClose, className = '' }) {
  const body = h('div', { class: 'sheet-body' });
  const closeBtn = iconButton('x', 'Fechar', () => close());
  const sheet = h('div', { class: 'sheet' + (wide ? ' wide' : '') + (className ? ' ' + className : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'sheet-head' }, h('h2', { text: title }), closeBtn), body);
  const backdrop = h('div', { class: 'backdrop', onpointerdown: (e) => { if (e.target === backdrop) close(); } }, sheet);
  const prevFocus = document.activeElement;
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    const i = sheetStack.indexOf(entry);
    if (i >= 0) sheetStack.splice(i, 1);
    backdrop.classList.remove('open');
    setTimeout(() => backdrop.remove(), 160);
    onClose?.();
    if (prevFocus && document.contains(prevFocus)) prevFocus.focus?.({ preventScroll: true });
  }
  const entry = { close };
  sheetStack.push(entry);
  document.body.append(backdrop);
  requestAnimationFrame(() => backdrop.classList.add('open'));
  build(body, close, sheet);
  return { close, body, sheet };
}

export function confirmDialog({ title, message, confirmLabel = 'Confirmar', danger = false, cancelLabel = 'Cancelar' }) {
  return new Promise((resolve) => {
    let answered = false;
    const done = (v, close) => { answered = true; resolve(v); close(); };
    openSheet({
      title, className: 'small',
      onClose: () => { if (!answered) resolve(false); },
      build: (body, close) => {
        body.append(h('p', { class: 'confirm-msg', text: message }),
          h('div', { class: 'sheet-actions' },
            h('button', { type: 'button', class: 'btn', text: cancelLabel, onclick: () => done(false, close) }),
            h('button', { type: 'button', class: 'btn ' + (danger ? 'danger' : 'primary'), text: confirmLabel, onclick: () => done(true, close) })));
      },
    });
  });
}

export function promptDialog({ title, label, value = '', confirmLabel = 'OK' }) {
  return new Promise((resolve) => {
    let answered = false;
    openSheet({
      title, className: 'small',
      onClose: () => { if (!answered) resolve(null); },
      build: (body, close) => {
        const input = h('input', { type: 'text', class: 'field', value, 'aria-label': label, placeholder: label });
        const ok = () => { answered = true; resolve(input.value.trim()); close(); };
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); });
        body.append(input, h('div', { class: 'sheet-actions' },
          h('button', { type: 'button', class: 'btn', text: 'Cancelar', onclick: () => close() }),
          h('button', { type: 'button', class: 'btn primary', text: confirmLabel, onclick: ok })));
        setTimeout(() => { input.focus(); input.select(); }, 60);
      },
    });
  });
}

export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  d.cancel = () => clearTimeout(t);
  return d;
}

export function fmtDate(ts, withTime = false) {
  const d = new Date(ts);
  const now = new Date();
  const same = d.toDateString() === now.toDateString();
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toDateString() === d.toDateString();
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (same) return 'Hoje ' + time;
  if (y) return 'Ontem ' + time;
  const date = d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  return withTime ? `${date} ${time}` : date;
}
