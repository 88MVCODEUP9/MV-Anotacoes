// Folhas (painéis) do app: ferramentas da nota, calendário, estatísticas, configurações e paleta de comandos.
import { h, openSheet, confirmDialog, fmtDate, toast, iconButton } from './dom.js';
import { icon } from './icons.js';
import { outline } from '../domain/markdown.js';
import { backlinks, outgoing, activityByDay, streak, monthGrid, overview, notesPerMonth, flatTags, dayKey } from '../domain/stats.js';
import { counts, wordCount } from '../domain/exporter.js';
import { norm } from '../domain/search.js';

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

function fmtBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1048576).toFixed(1) + ' MB';
}

// ============================================================ ferramentas da nota
export function openTools(ctx, startTab = 'outline') {
  const note = ctx.currentNote();
  if (!note) { toast('Abra uma nota primeiro.'); return; }
  const tabs = [
    ['outline', 'Estrutura', 'tree'], ['links', 'Links', 'link'], ['files', 'Anexos', 'clip'],
    ['versions', 'Versões', 'clock'], ['info', 'Informações', 'info'],
  ];
  openSheet({
    title: 'Ferramentas da nota',
    build: (body, close) => {
      const nav = h('div', { class: 'tabs', role: 'tablist' });
      const pane = h('div', { class: 'tab-pane' });
      const show = async (id) => {
        nav.querySelectorAll('.tab').forEach((t) => { t.classList.toggle('active', t.dataset.id === id); t.setAttribute('aria-selected', t.dataset.id === id ? 'true' : 'false'); });
        pane.replaceChildren();
        await ({ outline: outlineTab, links, files, versions, info })[id](pane, close);
      };
      for (const [id, label, ic] of tabs) {
        nav.append(h('button', { type: 'button', role: 'tab', class: 'tab', dataset: { id }, html: icon(ic, 16) + `<span>${label}</span>`, onclick: () => show(id) }));
      }
      body.append(nav, pane);
      show(startTab);

      function fresh() { return ctx.currentNote(); }

      function outlineTab(el, closeSheet) {
        const items = outline(fresh().body || '');
        if (!items.length) { el.append(h('p', { class: 'empty', text: 'Use títulos (#, ##, ###) para criar a estrutura da nota.' })); return; }
        el.append(h('ul', { class: 'plain-list' }, ...items.map((it) => h('li', {},
          h('button', { type: 'button', class: 'row-btn', style: { paddingLeft: (it.level - 1) * 14 + 8 + 'px' }, onclick: () => { closeSheet(); ctx.goToHeading(it); } },
            h('span', { class: 'lvl', text: 'H' + it.level }), h('span', { text: it.text || '(sem texto)' }))))));
      }
      function links(el, closeSheet) {
        const n = fresh();
        const all = ctx.notes();
        const out = outgoing(all, n);
        const back = backlinks(all, n);
        el.append(h('h3', { text: 'Esta nota cita' }));
        if (!out.length) el.append(h('p', { class: 'empty', text: 'Digite [[Título de outra nota]] para criar um link entre notas.' }));
        else el.append(h('ul', { class: 'plain-list' }, ...out.map((o) => h('li', {}, h('button', { type: 'button', class: 'row-btn', onclick: () => { closeSheet(); ctx.openWiki(o.title); } },
          h('span', { class: o.note ? '' : 'muted', text: o.title }), o.note ? null : h('span', { class: 'pill', text: 'criar' }))))));
        el.append(h('h3', { text: 'Citada por (backlinks)' }));
        if (!back.length) el.append(h('p', { class: 'empty', text: 'Nenhuma outra nota cita esta.' }));
        else el.append(h('ul', { class: 'plain-list' }, ...back.map((b) => h('li', {}, h('button', { type: 'button', class: 'row-btn', onclick: () => { closeSheet(); ctx.openNote(b.id); } }, h('span', { text: b.title || 'Sem título' }))))));
      }

      async function files(el, closeSheet) {
        const all = await ctx.store.allAttachments();
        const used = new Set([...(fresh().body || '').matchAll(/att:([A-Za-z0-9_-]+)/g)].map((m) => m[1]));
        const mine = all.filter((a) => used.has(a.id));
        el.append(h('div', { class: 'sheet-actions spread' },
          h('button', { type: 'button', class: 'btn primary', html: icon('clip', 16) + '<span>Anexar arquivo</span>', onclick: () => { closeSheet(); ctx.attachFiles(); } }),
          h('button', { type: 'button', class: 'btn', html: icon('draw', 16) + '<span>Novo desenho</span>', onclick: () => { closeSheet(); ctx.draw(); } })));
        if (!mine.length) { el.append(h('p', { class: 'empty', text: 'Esta nota ainda não tem anexos. Cole ou arraste imagens no editor, ou use os botões acima.' })); return; }
        el.append(h('ul', { class: 'plain-list' }, ...mine.map((a) => h('li', { class: 'file-row' },
          h('span', { class: 'file-name', text: a.name }), h('span', { class: 'muted', text: fmtBytes(a.size) }),
          iconButton('download', 'Salvar ' + a.name, () => ctx.saveAttachment(a.id)),
          iconButton('copy', 'Copiar código de inserção', () => ctx.copy((a.type.startsWith('image/') ? '!' : '') + `[${a.name}](att:${a.id})`, 'Código copiado'))))));
      }

      async function versions(el, closeSheet) {
        const list = await ctx.store.versionsOf(fresh().id);
        el.append(h('div', { class: 'sheet-actions spread' },
          h('span', { class: 'muted', text: list.length ? `${list.length} versão(ões) guardada(s) neste aparelho` : 'Nenhuma versão guardada ainda.' }),
          h('button', { type: 'button', class: 'btn', text: 'Guardar versão agora', onclick: async () => { await ctx.snapshotNow(true); closeSheet(); toast('Versão guardada.'); } })));
        if (!list.length) { el.append(h('p', { class: 'empty', text: 'Versões são guardadas automaticamente enquanto você escreve (no máximo 1 a cada 5 minutos).' })); return; }
        el.append(h('ul', { class: 'plain-list' }, ...list.map((v) => h('li', { class: 'file-row' },
          h('div', { class: 'ver-info' }, h('strong', { text: fmtDate(v.ts, true) }), h('span', { class: 'muted', text: `${wordCount(v.body)} palavras · ${v.title || 'Sem título'}` })),
          h('button', { type: 'button', class: 'btn sm', text: 'Restaurar', onclick: async () => {
            if (await confirmDialog({ title: 'Restaurar versão', message: 'O texto atual será substituído (você pode desfazer com Ctrl+Z).', confirmLabel: 'Restaurar' })) { closeSheet(); ctx.restoreVersion(v); }
          } }),
          iconButton('trash', 'Excluir versão', async () => { await ctx.store.deleteVersion(v.key); show('versions'); })))));
      }

      function info(el) {
        const n = fresh();
        const rows = [
          ['Criada', fmtDate(n.created, true)], ['Editada', fmtDate(n.updated, true)],
          ['Contagem', counts(n.body || '')], ['Etiquetas', (n.tags || []).join(', ') || '—'],
          ['Identificador', n.id],
        ];
        el.append(h('dl', { class: 'info-grid' }, ...rows.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])));
      }
    },
  });
}

// ================================================================== calendário
export function openCalendar(ctx) {
  const now = new Date();
  let year = now.getFullYear();
  let month = now.getMonth();
  openSheet({
    title: 'Calendário de notas',
    build: (body, close) => {
      const grid = h('div', { class: 'cal' });
      const label = h('strong', { class: 'cal-title' });
      const draw = () => {
        const act = activityByDay(ctx.notes().filter((n) => n.trashed == null), 'updated');
        label.textContent = `${MONTHS[month]} de ${year}`;
        const max = Math.max(1, ...[...act.values()]);
        grid.replaceChildren(...WEEK.map((d) => h('div', { class: 'cal-h', text: d })));
        const today = dayKey(Date.now());
        for (const week of monthGrid(year, month)) {
          for (const day of week) {
            const c = act.get(day.key) || 0;
            const level = c ? Math.min(4, Math.ceil((c / max) * 4)) : 0;
            grid.append(h('button', {
              type: 'button', class: `cal-d l${level}` + (day.inMonth ? '' : ' out') + (day.key === today ? ' today' : ''),
              title: c ? `${c} nota(s) em ${day.date.toLocaleDateString('pt-BR')}` : day.date.toLocaleDateString('pt-BR'),
              'aria-label': `${day.date.getDate()} de ${MONTHS[day.date.getMonth()]}${c ? `, ${c} nota(s)` : ''}`,
              onclick: () => { close(); ctx.setDay(day.key); },
            }, h('span', { text: String(day.date.getDate()) }), c ? h('i', { class: 'cal-n', text: String(c) }) : null));
          }
        }
      };
      const nav = h('div', { class: 'cal-nav' },
        iconButton('left', 'Mês anterior', () => { month--; if (month < 0) { month = 11; year--; } draw(); }),
        label,
        iconButton('right', 'Próximo mês', () => { month++; if (month > 11) { month = 0; year++; } draw(); }),
        h('button', { type: 'button', class: 'btn sm', text: 'Hoje', onclick: () => { year = now.getFullYear(); month = now.getMonth(); draw(); } }));
      body.append(nav, grid, h('p', { class: 'muted small', text: 'Toque em um dia para ver as notas criadas ou editadas nele.' }));
      draw();
    },
  });
}

// ================================================================ estatísticas
export function openStats(ctx) {
  openSheet({
    title: 'Estatísticas', wide: true,
    build: (body) => {
      const notes = ctx.notes();
      const o = overview(notes);
      const act = activityByDay(notes.filter((n) => n.trashed == null));
      const card = (v, l) => h('div', { class: 'stat' }, h('strong', { text: String(v) }), h('span', { text: l }));
      body.append(h('div', { class: 'stat-grid' },
        card(o.notes, 'notas'), card(o.words.toLocaleString('pt-BR'), 'palavras'), card(`${o.done}/${o.tasks}`, 'tarefas feitas'),
        card(o.tags, 'etiquetas'), card(o.pinned, 'fixadas'), card(streak(act) + ' d', 'dias seguidos')));

      // mapa de atividade: últimas 26 semanas
      const weeks = 26;
      const end = new Date(); end.setHours(12, 0, 0, 0);
      const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - end.getDay() - (weeks - 1) * 7, 12);
      const max = Math.max(1, ...[...act.values()]);
      const heat = h('div', { class: 'heat', role: 'img', 'aria-label': 'Mapa de atividade das últimas 26 semanas' });
      for (let w = 0; w < weeks; w++) {
        const col = h('div', { class: 'heat-col' });
        for (let d = 0; d < 7; d++) {
          const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d, 12);
          if (date > end) { col.append(h('i', { class: 'heat-c none' })); continue; }
          const c = act.get(dayKey(date.getTime())) || 0;
          col.append(h('i', { class: 'heat-c l' + (c ? Math.min(4, Math.ceil((c / max) * 4)) : 0), title: `${date.toLocaleDateString('pt-BR')}: ${c} nota(s)` }));
        }
        heat.append(col);
      }
      body.append(h('h3', { text: 'Atividade (26 semanas)' }), heat);

      // barras por mês
      const months = notesPerMonth(notes, 12);
      const top = Math.max(1, ...months.map((m) => m.count));
      const bars = h('div', { class: 'bars', role: 'img', 'aria-label': 'Notas criadas por mês' },
        ...months.map((m) => h('div', { class: 'bar' },
          h('span', { class: 'bar-n', text: m.count ? String(m.count) : '' }),
          h('i', { style: { height: Math.max(2, (m.count / top) * 100) + '%' } }),
          h('span', { class: 'bar-l', text: MONTHS_SHORT[m.month] }))));
      body.append(h('h3', { text: 'Notas criadas por mês' }), bars);

      const tags = flatTags(notes.filter((n) => n.trashed == null && !n.archived)).slice(0, 12);
      if (tags.length) {
        body.append(h('h3', { text: 'Etiquetas mais usadas' }), h('div', { class: 'chips' }, ...tags.map(([t, n]) => h('button', { type: 'button', class: 'chip', text: `#${t} · ${n}`, onclick: () => { ctx.closeAllSheets(); ctx.setTag(t); } }))));
      }
    },
  });
}

// ================================================================ configurações
export function openSettings(ctx) {
  openSheet({
    title: 'Configurações', wide: true,
    build: (body, close) => {
      const P = ctx.prefs;
      const seg = (label, key, options) => h('div', { class: 'set-row' }, h('span', { class: 'set-label', text: label }),
        h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label }, ...options.map(([v, text]) => h('button', {
          type: 'button', role: 'radio', class: 'seg-btn' + (ctx.prefs[key] === v ? ' active' : ''), 'aria-checked': ctx.prefs[key] === v ? 'true' : 'false', text,
          onclick: (e) => { ctx.setPref(key, v); e.currentTarget.parentElement.querySelectorAll('.seg-btn').forEach((b) => { b.classList.remove('active'); b.setAttribute('aria-checked', 'false'); }); e.currentTarget.classList.add('active'); e.currentTarget.setAttribute('aria-checked', 'true'); },
        }))));
      const toggle = (label, key, hint) => {
        const input = h('input', { type: 'checkbox', checked: !!ctx.prefs[key], onchange: (e) => ctx.setPref(key, e.target.checked) });
        return h('label', { class: 'set-row switch' }, h('span', { class: 'set-label' }, label, hint ? h('small', { text: hint }) : null), input);
      };
      const sizeLabel = h('span', { class: 'muted', text: P.fontSize + ' px' });
      const size = h('input', { type: 'range', min: '12', max: '28', step: '1', value: String(P.fontSize), 'aria-label': 'Tamanho da fonte', oninput: (e) => { ctx.setPref('fontSize', Number(e.target.value)); sizeLabel.textContent = e.target.value + ' px'; } });

      body.append(
        h('h3', { text: 'Aparência' }),
        seg('Tema', 'theme', [['dark', 'Escuro'], ['light', 'Claro'], ['system', 'Sistema']]),
        seg('Cor de destaque', 'accent', [['blue', 'Azul elétrico'], ['gold', 'Dourado']]),
        h('div', { class: 'set-row' }, h('span', { class: 'set-label', text: 'Tamanho do texto' }), h('div', { class: 'range-wrap' }, size, sizeLabel)),
        seg('Fonte', 'editorFont', [['sans', 'Sem serifa'], ['serif', 'Serifada'], ['mono', 'Monoespaçada']]),
        h('h3', { text: 'Editor' }),
        seg('Modo ao abrir uma nota', 'mode', [['edit', 'Editar'], ['split', 'Dividido'], ['preview', 'Visualizar']]),
        seg('Ordenar notas por', 'sort', [['updated', 'Mais recentes'], ['created', 'Criação'], ['title', 'Título A–Z']]),
        toggle('Corretor ortográfico', 'spellcheck'),
        toggle('Guardar versões automaticamente', 'autosaveVersions', 'No máximo 1 versão a cada 5 minutos, até 20 por nota.'),
        h('h3', { text: 'Dados (tudo fica neste aparelho)' }),
        h('div', { class: 'btn-grid' },
          h('button', { type: 'button', class: 'btn', html: icon('download', 16) + '<span>Backup completo (.json)</span>', onclick: () => ctx.exportBackup() }),
          h('button', { type: 'button', class: 'btn', html: icon('upload', 16) + '<span>Importar / restaurar</span>', onclick: () => { close(); ctx.importFiles(); } }),
          h('button', { type: 'button', class: 'btn', html: icon('file', 16) + '<span>Exportar todas (.md)</span>', onclick: () => ctx.exportAllMarkdown() }),
          h('button', { type: 'button', class: 'btn', html: icon('archive', 16) + '<span>Exportar .zip (um .md por nota)</span>', onclick: () => ctx.exportZip() }),
          h('button', { type: 'button', class: 'btn', html: icon('trash', 16) + '<span>Limpar anexos sem uso</span>', onclick: () => ctx.cleanOrphans() })),
        (() => { const box = h('p', { class: 'muted small storage-info', text: 'Calculando uso de espaço…' }); ctx.storageInfo().then((t) => { box.textContent = t; }); return box; })(),
        h('button', { type: 'button', class: 'btn danger', html: icon('trash', 16) + '<span>Apagar todos os dados</span>', onclick: async () => {
          if (await confirmDialog({ title: 'Apagar tudo?', message: 'Todas as notas, anexos e versões deste aparelho serão apagados para sempre. Faça um backup antes.', confirmLabel: 'Apagar tudo', danger: true })) { close(); ctx.wipeAll(); }
        } }),
        h('h3', { text: 'Busca avançada' }),
        h('div', { class: 'shortcuts' }, ...[
          ['tag:estudo', 'Notas com a etiqueta (inclui sub-etiquetas)'], ['is:fixada · is:arquivada', 'Por situação'], ['has:tarefa · has:pendente', 'Com tarefas / tarefas abertas'],
          ['has:imagem · has:link · has:codigo · has:tabela', 'Pelo conteúdo'], ['"frase exata"  -excluir', 'Frase e exclusão'], ['after:2026-01-01 · before:2026-12-31', 'Por data de edição'],
        ].map(([k, v]) => h('div', { class: 'sc' }, h('kbd', { text: k }), h('span', { text: v })))),
        h('h3', { text: 'Atalhos' }),
        h('div', { class: 'shortcuts' }, ...[
          ['Ctrl+N', 'Nova nota'], ['Ctrl+K', 'Paleta de comandos'], ['Ctrl+F', 'Localizar na nota'], ['Ctrl+/', 'Alternar editar/visualizar'],
          ['Ctrl+B / I / E', 'Negrito / itálico / código'], ['Ctrl+Shift+K', 'Link'], ['Ctrl+Z / Y', 'Desfazer / refazer'], ['Tab / Shift+Tab', 'Recuar / avançar item'],
          ['Ctrl+Alt+D', 'Diário de hoje'], ['/', 'Menu de comandos no editor'], ['Esc', 'Fechar painel / modo foco'],
        ].map(([k, v]) => h('div', { class: 'sc' }, h('kbd', { text: k }), h('span', { text: v })))),
        h('p', { class: 'muted small about', text: 'MV Anotações 2.0 · funciona 100% offline, sem conta e sem servidor. Suas notas ficam apenas neste aparelho.' }));
    },
  });
}

// ===================================================================== paleta
export function openPalette(ctx) {
  openSheet({
    title: 'Comandos e notas', className: 'palette',
    build: (body, close) => {
      const input = h('input', { type: 'search', class: 'field', placeholder: 'Buscar comando ou nota…', 'aria-label': 'Buscar comando ou nota', autocomplete: 'off' });
      const list = h('div', { class: 'pal-list', role: 'listbox' });
      let items = [];
      let index = 0;
      const build = () => {
        const q = norm(input.value.trim());
        const cmds = ctx.commands().filter((c) => !q || norm(c.label).includes(q)).map((c) => ({ ...c, kind: 'cmd' }));
        const notes = ctx.notes().filter((n) => n.trashed == null && (q ? norm(n.title + ' ' + (n.tags || []).join(' ')).includes(q) || norm(n.body).includes(q) : false))
          .sort((a, b) => b.updated - a.updated).slice(0, 12).map((n) => ({ label: n.title || 'Sem título', icon: 'file', hint: fmtDate(n.updated), run: () => ctx.openNote(n.id), kind: 'note' }));
        items = [...cmds, ...notes];
        index = Math.min(index, Math.max(0, items.length - 1));
        list.replaceChildren(...(items.length ? items.map((it, i) => h('button', {
          type: 'button', role: 'option', class: 'pal-item' + (i === index ? ' active' : ''),
          onclick: () => { close(); it.run(); },
        }, h('span', { class: 'mi-ic', html: icon(it.icon || 'file', 18) }), h('span', { class: 'mi-label', text: it.label }), it.hint ? h('span', { class: 'muted small', text: it.hint }) : null))
          : [h('p', { class: 'empty', text: 'Nada encontrado.' })]));
        list.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
      };
      input.addEventListener('input', () => { index = 0; build(); });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); index = Math.min(items.length - 1, index + 1); build(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); index = Math.max(0, index - 1); build(); }
        else if (e.key === 'Enter') { e.preventDefault(); const it = items[index]; if (it) { close(); it.run(); } }
      });
      body.append(input, list);
      build();
      setTimeout(() => input.focus(), 60);
    },
  });
}
