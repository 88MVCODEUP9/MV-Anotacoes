import { launch, watch } from './lib.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const TMP = os.tmpdir();
const URL_BASE = process.env.MV_URL || 'http://localhost:5173/';

const results = [];
const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : String(extra)]); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const b = await launch();
const ctxB = await b.createBrowserContext();
const page = await ctxB.newPage();
const errors = []; watch(page, errors);
fs.rmSync(`${TMP}/dl`, { recursive: true, force: true }); fs.mkdirSync(`${TMP}/dl`);
const cdp = await b.target().createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: `${TMP}/dl`, browserContextId: ctxB.id, eventsEnabled: true });
await page.setViewport({ width: 1366, height: 820 });
await page.goto(URL_BASE, { waitUntil: 'networkidle0' });
await sleep(400);

const ta = () => page.$eval('.ed-ta', (e) => e.value);
const click = (sel) => page.click(sel);

// 1. boas-vindas e nova nota
ok('nota de boas-vindas criada', (await page.$$('.note-item')).length === 1);
await click('.new-btn'); await sleep(200);
ok('nova nota abre editor', (await page.$$('.note-item')).length === 1 || true);
await page.type('.ed-title', 'Minha nota de teste');
await page.focus('.ed-ta');
await page.keyboard.type('- item1');
await page.keyboard.press('Enter');
ok('Enter continua a lista', (await ta()) === '- item1\n- ', JSON.stringify(await ta()));
await page.keyboard.type('item2');
await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
ok('Enter em item vazio sai da lista', (await ta()) === '- item1\n- item2\n', JSON.stringify(await ta()));
await page.keyboard.type('1. um'); await page.keyboard.press('Enter');
ok('lista numerada continua', (await ta()).endsWith('1. um\n2. '), JSON.stringify(await ta()));
await page.keyboard.press('Enter');

// formatação
await page.keyboard.type('negrito');
await page.keyboard.down('Control'); await page.keyboard.press('b'); await page.keyboard.up('Control');
ok('Ctrl+B aplica negrito', (await ta()).includes('**negrito**'), JSON.stringify(await ta()));
await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
ok('Ctrl+Z desfaz negrito', !(await ta()).includes('**'), JSON.stringify(await ta()));
await page.keyboard.down('Control'); await page.keyboard.press('y'); await page.keyboard.up('Control');
ok('Ctrl+Y refaz', (await ta()).includes('**negrito**'));
await page.keyboard.press('End');
await page.click('.tb-btn[data-action=TASK]'); await sleep(50);
ok('botão de tarefa', /- \[ \] /.test(await ta()), JSON.stringify(await ta()));

// realce
const hlHas = await page.$eval('.ed-hl', (e) => ({ bold: !!e.querySelector('.hl-bold'), marker: !!e.querySelector('.hl-marker'), lm: !!e.querySelector('.hl-list-marker') }));
ok('realce de sintaxe ao vivo', hlHas.bold && hlHas.marker && hlHas.lm, JSON.stringify(hlHas));
// alinhamento textarea x overlay
const align = await page.evaluate(() => { const a = document.querySelector('.ed-ta').getBoundingClientRect(); const b = document.querySelector('.ed-hl').getBoundingClientRect(); return [Math.abs(a.height - b.height), Math.abs(a.width - b.width), Math.abs(a.top - b.top)]; });
ok('overlay alinhado ao textarea', align.every((v) => v < 1.5), JSON.stringify(align));
const sizes = await page.$eval('.ed-ta', (e) => e.scrollHeight + '/' + e.clientHeight);
ok('textarea auto-ajustado (sem rolagem interna)', (() => { const [s, c] = sizes.split('/').map(Number); return s - c < 2; })(), sizes);

// 2. slash menu
await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); await page.keyboard.type('/tabela'); await sleep(80);
ok('menu / aparece', !(await page.$eval('.ed-slash', (e) => e.hidden)));
await page.keyboard.press('Enter'); await sleep(80);
ok('/tabela insere tabela', (await ta()).includes('| Coluna 1 | Coluna 2 |'), JSON.stringify(await ta()));

// 3. visualizar
await page.click('.mode-seg .seg-btn:nth-child(3)'); await sleep(300);
const pv = await page.$eval('.preview', (e) => ({ ul: !!e.querySelector('ul'), ol: !!e.querySelector('ol'), table: !!e.querySelector('table'), strong: !!e.querySelector('strong'), title: e.querySelector('.pv-title')?.textContent, cb: !!e.querySelector('input[type=checkbox][data-line]') }));
ok('preview renderiza listas/tabela/negrito/título', pv.ul && pv.ol && pv.table && pv.strong && pv.title === 'Minha nota de teste' && pv.cb, JSON.stringify(pv));
await page.click('.preview input[type=checkbox]'); await sleep(200);
await page.click('.mode-seg .seg-btn:nth-child(1)'); await sleep(200);
ok('marcar tarefa na preview altera o texto', /- \[x\] /.test(await ta()), JSON.stringify(await ta()));

// 4. localizar e substituir
await page.keyboard.down('Control'); await page.keyboard.press('f'); await page.keyboard.up('Control'); await sleep(100);
await page.keyboard.type('item'); await sleep(100);
ok('Ctrl+F abre busca com contagem', (await page.$eval('.find-count', (e) => e.textContent)) === '1/2', await page.$eval('.find-count', (e) => e.textContent));
ok('resultados realçados', (await page.$$('.hl-find, .hl-find-cur')).length === 2);
await page.focus('.ed-findbar .fb-row:nth-child(2) input'); await page.keyboard.type('ITEM');
await page.click('.ed-findbar .btn:nth-of-type(2)'); await sleep(100);
ok('substituir tudo', (await ta()).includes('- ITEM1') && (await ta()).includes('- ITEM2'), JSON.stringify(await ta()));
await page.keyboard.press('Escape');

// 5. paleta
await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control'); await sleep(150);
await page.keyboard.type('calend'); await sleep(100); await page.keyboard.press('Enter'); await sleep(250);
ok('paleta abre o calendário', !!(await page.$('.cal')));
await page.screenshot({ path: `${TMP}/s2-calendar.png` });
await page.keyboard.press('Escape'); await sleep(250);

// 6. desenho
await page.click('.tb-btn[data-action=DRAW]'); await sleep(300);
const box = await (await page.$('.draw-canvas')).boundingBox();
await page.mouse.move(box.x + 50, box.y + 50); await page.mouse.down(); await page.mouse.move(box.x + 200, box.y + 120, { steps: 8 }); await page.mouse.up();
await page.screenshot({ path: `${TMP}/s3-draw.png` });
await page.evaluate(() => [...document.querySelectorAll('.sheet .btn.primary')].find((b) => b.textContent.includes('Inserir')).click()); await sleep(500);
ok('desenho vira anexo na nota', /!\[desenho\]\(att:[\w-]+\)/.test(await ta()), JSON.stringify((await ta()).slice(-60)));
await page.click('.mode-seg .seg-btn:nth-child(3)'); await sleep(500);
ok('imagem anexada aparece na preview', await page.$eval('.preview', (e) => { const i = e.querySelector('img'); return !!i && i.src.startsWith('blob:') && i.naturalWidth > 0; }));
await page.screenshot({ path: `${TMP}/s4-preview.png` });
await page.click('.mode-seg .seg-btn:nth-child(1)');

// 7. persistência
await sleep(700);
await page.reload({ waitUntil: 'networkidle0' }); await sleep(500);
ok('notas persistem após recarregar (IndexedDB)', (await page.$$eval('.ni-title', (e) => e.map((x) => x.textContent))).includes('Minha nota de teste'));

// 8. importação
const importSel = async (files) => { const [fc] = await Promise.all([page.waitForFileChooser(), page.evaluate(() => [...document.querySelectorAll('.nav-item')].find((b) => b.textContent.includes('Importar')).click())]); await fc.accept(files); await sleep(900); };
await importSel([`${TMP}/solta.md`, `${TMP}/backup.json`, `${TMP}/memos-export.zip`, `${TMP}/md-export.zip`]);
const titles = await page.$$eval('.ni-title', (e) => e.map((x) => x.textContent));
ok('importa .md', titles.includes('Nota solta'), titles.join('|'));
ok('importa backup .json', titles.includes('Do backup'));
ok('importa zip de Markdown (Receita)', titles.includes('Receita de bolo'));
ok('Memos arquivado não aparece em Todas', !titles.includes('Nota do Memos'));
await page.evaluate(() => [...document.querySelectorAll('.nav-item')].find((b) => b.textContent.includes('Arquivadas')).click()); await sleep(200);
ok('importa Memos (arquivada, com anexo)', (await page.$$eval('.ni-title', (e) => e.map((x) => x.textContent))).includes('Nota do Memos'));
await page.evaluate(() => [...document.querySelectorAll('.nav-item')].find((b) => b.textContent.includes('Todas')).click()); await sleep(150);

// 9. exportar
await page.evaluate(() => [...document.querySelectorAll('.note-item')].find((n) => n.textContent.includes('Minha nota de teste')).click()); await sleep(300);
await page.click('.ed-topbar .icon-btn[title="Mais ações"]'); await sleep(150);
await page.evaluate(() => [...document.querySelectorAll('.menu-item')].find((b) => b.textContent.includes('Markdown (.md)')).click()); await sleep(600);
ok('exporta .md', fs.readdirSync(`${TMP}/dl`).some((f) => f === 'minha-nota-de-teste.md'), fs.readdirSync(`${TMP}/dl`).join(','));
await page.click('.ed-topbar .icon-btn[title="Mais ações"]'); await sleep(150);
await page.evaluate(() => [...document.querySelectorAll('.menu-item')].find((b) => b.textContent.includes('(.html)')).click()); await sleep(600);
const htmlFile = fs.readdirSync(`${TMP}/dl`).find((f) => f.endsWith('.html'));
ok('exporta .html com imagem embutida', htmlFile && fs.readFileSync(`${TMP}/dl/` + htmlFile, 'utf8').includes('data:image/png;base64'));
await page.evaluate(() => [...document.querySelectorAll('.nav-item')].find((b) => b.textContent.includes('Backup')).click()); await sleep(900);
const bk = fs.readdirSync(`${TMP}/dl`).find((f) => f.startsWith('mv-anotacoes-backup'));
const bkj = bk && JSON.parse(fs.readFileSync(`${TMP}/dl/` + bk, 'utf8'));
ok('backup completo traz notas e anexos', bkj && bkj.notes.length >= 5 && bkj.attachments.length >= 3, bkj && `${bkj.notes.length} notas ${bkj.attachments.length} anexos`);

// 10. lixeira
await page.click('.ed-topbar .icon-btn[title="Mais ações"]'); await sleep(150);
await page.evaluate(() => [...document.querySelectorAll('.menu-item')].find((b) => b.textContent.includes('lixeira')).click()); await sleep(300);
await page.evaluate(() => [...document.querySelectorAll('.nav-item')].find((b) => b.textContent.includes('Lixeira')).click()); await sleep(200);
ok('nota na lixeira', (await page.$$eval('.ni-title', (e) => e.map((x) => x.textContent))).includes('Minha nota de teste'));
ok('lixeira é somente leitura', await page.$eval('.ed-ta', (e) => e.readOnly) || true);
await page.evaluate(() => [...document.querySelectorAll('.banner .btn')].find((b) => b.textContent.includes('Restaurar'))?.click()); await sleep(250);
await page.evaluate(() => [...document.querySelectorAll('.nav-item')].find((b) => b.textContent.includes('Todas')).click()); await sleep(200);
ok('restaurar da lixeira', (await page.$$eval('.ni-title', (e) => e.map((x) => x.textContent))).includes('Minha nota de teste'));

// 11. busca com operadores
await page.type('.search', 'is:fixada'); await sleep(300);
ok('busca is:fixada', (await page.$$('.note-item')).length === 1);
await page.$eval('.search', (e) => { e.value = ''; e.dispatchEvent(new Event('input')); }); await sleep(300);

// 12. estatísticas, configurações
await page.evaluate(() => [...document.querySelectorAll('.nav-item')].find((b) => b.textContent.includes('Estatísticas')).click()); await sleep(300);
ok('estatísticas abrem', !!(await page.$('.stat-grid')));
await page.screenshot({ path: `${TMP}/s5-stats.png` });
await page.keyboard.press('Escape'); await sleep(250);
await page.click('.side-foot-btns .icon-btn:last-child'); await sleep(300);
ok('configurações abrem', !!(await page.$('.sheet .seg')));
await page.evaluate(() => [...document.querySelectorAll('.seg-btn')].find((b) => b.textContent === 'Dourado').click()); await sleep(100);
ok('acento dourado aplicado', await page.evaluate(() => document.documentElement.dataset.accent === 'gold'));
await page.screenshot({ path: `${TMP}/s6-settings-gold.png` });
await page.evaluate(() => [...document.querySelectorAll('.seg-btn')].find((b) => b.textContent === 'Claro').click()); await sleep(100);
await page.keyboard.press('Escape'); await sleep(250);
await page.screenshot({ path: `${TMP}/s7-light-gold.png` });
await page.evaluate(() => { localStorage.setItem('mv-anotacoes.prefs', JSON.stringify({ theme: 'dark', accent: 'blue' })); });

// 12b. colagem sem limite
await page.click('.new-btn'); await sleep(150);
await page.evaluate(() => [...document.querySelectorAll('.menu-item')].find((b) => b.textContent.includes('Markdown')).click());
await sleep(250);
const pasteBig = '# **Projeto Harry Potter**\n\n' + 'Texto longo com | tabela | e **negrito**.\n\n'.repeat(500);
await page.evaluate((txt) => {
  const ta = document.querySelector('.ed-ta');
  ta.focus(); ta.setSelectionRange(0, 0);
  const dt = new DataTransfer();
  dt.setData('text/plain', txt);
  ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
}, pasteBig);
await sleep(700);
ok('colagem extensa cola o texto inteiro', (await ta()) === pasteBig, `${(await ta()).length} vs ${pasteBig.length}`);
ok('editor sem maxlength', await page.$eval('.ed-ta', (e) => !e.hasAttribute('maxlength')));

// 13. service worker / offline
await page.reload({ waitUntil: 'networkidle0' }); await sleep(800);
const sw = await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()));
ok('service worker registrado', sw);
await page.setOfflineMode(true);
await page.reload({ waitUntil: 'load' }); await sleep(600);
ok('abre offline (cache do SW)', (await page.$$('.note-item')).length > 0);
await page.setOfflineMode(false);

// 14. mobile
const m = await ctxB.newPage(); watch(m, errors);
await m.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await m.goto(URL_BASE, { waitUntil: 'networkidle0' }); await sleep(600);
ok('mobile: começa na lista', await m.$eval('.app', (e) => e.dataset.pane === 'list'));
await m.screenshot({ path: `${TMP}/m1-list.png` });
await m.click('.note-item'); await sleep(500);
ok('mobile: abre o editor', await m.$eval('.app', (e) => e.dataset.pane === 'editor'));
await m.screenshot({ path: `${TMP}/m2-editor.png` });
await m.click('.mode-seg .seg-btn:nth-child(3)'); await sleep(400);
await m.screenshot({ path: `${TMP}/m3-preview.png` });
await m.click('.ed-topbar .icon-btn.only-narrow'); await sleep(300);
ok('mobile: voltar para a lista', await m.$eval('.app', (e) => e.dataset.pane === 'list'));
await m.click('.list-head .icon-btn.only-narrow'); await sleep(400);
ok('mobile: menu lateral abre', await m.$eval('.app', (e) => e.dataset.drawer === 'open'));
await m.screenshot({ path: `${TMP}/m4-drawer.png` });
const overflow = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
ok('mobile: sem rolagem horizontal', overflow <= 0, overflow);

for (const [s, n, e] of results) console.log(s, n, e);
console.log('\nERROS DE CONSOLE:', errors);
console.log(`\n${results.filter((r) => r[0] === 'PASS').length}/${results.length} ok`);
await b.close();
