// Quadro de desenho offline (inspirado nas anotações de desenho do Memos e na lousa do AFFiNE).
import { h, openSheet, iconButton, toast } from './dom.js';
import { icon } from './icons.js';

const COLORS = ['#ffffff', '#111111', '#2d6bff', '#ffc83d', '#ef4444', '#22c55e', '#a855f7', '#f97316'];
const BGS = [['Escuro', '#0f1218'], ['Branco', '#ffffff'], ['Transparente', null]];

export function openDraw({ onSave }) {
  const W = 1000;
  const H = 700;
  let color = '#2d6bff';
  let size = 4;
  let tool = 'pen';
  let bg = BGS[0][1];
  const undo = [];
  let drawing = false;
  let last = null;

  openSheet({
    title: 'Desenho', wide: true, className: 'draw-sheet',
    build: (body, close) => {
      const canvas = h('canvas', { class: 'draw-canvas', width: W, height: H, 'aria-label': 'Área de desenho' });
      const ctx = canvas.getContext('2d');
      const paintBg = () => { ctx.clearRect(0, 0, W, H); if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H); } };
      paintBg();
      const snapshot = () => { undo.push(ctx.getImageData(0, 0, W, H)); if (undo.length > 30) undo.shift(); };

      const pos = (e) => {
        const r = canvas.getBoundingClientRect();
        return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
      };
      canvas.addEventListener('pointerdown', (e) => {
        e.preventDefault(); canvas.setPointerCapture(e.pointerId);
        snapshot(); drawing = true; last = pos(e);
        stroke(last, last, e.pressure);
      });
      canvas.addEventListener('pointermove', (e) => {
        if (!drawing) return;
        const p = pos(e);
        stroke(last, p, e.pressure);
        last = p;
      });
      const end = () => { drawing = false; };
      canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);

      function stroke(a, b, pressure) {
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        const w = size * (pressure && pressure !== 0.5 ? 0.5 + pressure : 1);
        if (tool === 'eraser') {
          if (bg) { ctx.globalCompositeOperation = 'source-over'; ctx.strokeStyle = bg; } else { ctx.globalCompositeOperation = 'destination-out'; ctx.strokeStyle = '#000'; }
          ctx.lineWidth = w * 4;
        } else {
          ctx.globalCompositeOperation = 'source-over';
          ctx.strokeStyle = color;
          ctx.globalAlpha = tool === 'marker' ? 0.35 : 1;
          ctx.lineWidth = tool === 'marker' ? w * 4 : w;
        }
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x + 0.01, b.y + 0.01); ctx.stroke();
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      }

      const toolBtn = (id, label, ic) => h('button', { type: 'button', class: 'chip' + (tool === id ? ' active' : ''), html: icon(ic, 16) + `<span>${label}</span>`, onclick: (e) => { tool = id; refreshTools(e.currentTarget.parentElement); } });
      const toolRow = h('div', { class: 'draw-row' });
      const refreshTools = () => toolRow.replaceChildren(toolBtn('pen', 'Caneta', 'edit'), toolBtn('marker', 'Marca-texto', 'type'), toolBtn('eraser', 'Borracha', 'restore'));
      refreshTools();

      const colorRow = h('div', { class: 'draw-row colors' }, ...COLORS.map((c) => h('button', {
        type: 'button', class: 'swatch' + (c === color ? ' active' : ''), style: { background: c }, title: c, 'aria-label': 'Cor ' + c,
        onclick: (e) => { color = c; tool = tool === 'eraser' ? 'pen' : tool; colorRow.querySelectorAll('.swatch').forEach((s) => s.classList.remove('active')); e.currentTarget.classList.add('active'); refreshTools(); },
      })));
      const sizeInput = h('input', { type: 'range', min: '1', max: '24', value: String(size), 'aria-label': 'Espessura', oninput: (e) => { size = Number(e.target.value); } });
      const bgSel = h('select', { class: 'field sm', 'aria-label': 'Fundo', onchange: (e) => {
        const next = BGS[Number(e.target.value)][1];
        if (undo.length && !confirm('Trocar o fundo apaga o desenho atual. Continuar?')) { e.target.value = String(BGS.findIndex((b) => b[1] === bg)); return; }
        bg = next; undo.length = 0; paintBg();
      } }, ...BGS.map(([n], i) => h('option', { value: String(i), text: 'Fundo: ' + n })));

      const actions = h('div', { class: 'sheet-actions spread' },
        h('div', { class: 'draw-row' },
          iconButton('undo', 'Desfazer traço', () => { const s = undo.pop(); if (s) ctx.putImageData(s, 0, 0); }),
          h('button', { type: 'button', class: 'btn', text: 'Limpar', onclick: () => { snapshot(); paintBg(); } })),
        h('div', { class: 'draw-row' },
          h('button', { type: 'button', class: 'btn', text: 'Cancelar', onclick: () => close() }),
          h('button', { type: 'button', class: 'btn primary', text: 'Inserir na nota', onclick: () => {
            canvas.toBlob((blob) => {
              if (!blob) { toast('Não foi possível gerar a imagem.'); return; }
              onSave(blob); close();
            }, 'image/png');
          } })));
      body.append(toolRow, colorRow, h('div', { class: 'draw-row' }, h('span', { class: 'muted', text: 'Espessura' }), sizeInput, bgSel), h('div', { class: 'draw-stage' }, canvas), actions);
    },
  });
}
