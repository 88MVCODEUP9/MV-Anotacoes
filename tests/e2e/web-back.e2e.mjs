// Botão voltar no navegador do celular (equivalente web do botão voltar do Android).
import { launch, watch } from './lib.mjs';
const URL_BASE = process.env.MV_URL || 'http://localhost:5173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await launch();
const page = await (await b.createBrowserContext()).newPage();
const errors = []; watch(page, errors);
const res = []; const ok = (n, c, x = '') => res.push([c ? 'PASS' : 'FAIL', n, c ? '' : String(x)]);
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.goto('about:blank');
await page.goto(URL_BASE, { waitUntil: 'networkidle0' }); await sleep(500);
const pane = () => page.$eval('.app', (e) => e.dataset.pane);
const drawer = () => page.$eval('.app', (e) => e.dataset.drawer);
ok('celular: pointer coarse detectado', await page.evaluate(() => matchMedia('(pointer: coarse)').matches));
await page.click('.note-item'); await sleep(400);
ok('abre o editor', (await pane()) === 'editor');
await page.goBack(); await sleep(400);
ok('voltar: editor → lista (sem sair do site)', (await pane()) === 'list' && page.url().startsWith(URL_BASE));
await page.click('.list-head .icon-btn.only-narrow'); await sleep(400);
ok('abre menu lateral', (await drawer()) === 'open');
await page.goBack(); await sleep(400);
ok('voltar: fecha o menu lateral (sem sair do site)', (await drawer()) !== 'open' && page.url().startsWith(URL_BASE));
await page.click('.note-item'); await sleep(300);
await page.reload({ waitUntil: 'networkidle0' }); await sleep(500);
const len = await page.evaluate(() => history.length);
await page.goBack(); await sleep(500); // na lista, sem nada para fechar → sai do site
ok('voltar na lista (após recarregar) sai do app/site, sem entradas fantasma', page.url() === 'about:blank', page.url() + ' hist=' + len);
// desktop não é afetado
const d = await (await b.createBrowserContext()).newPage();
await d.setViewport({ width: 1366, height: 820 });
await d.goto(URL_BASE, { waitUntil: 'networkidle0' }); await sleep(400);
ok('desktop: sem entrada extra no histórico', (await d.evaluate(() => history.length)) <= 2 && !(await d.evaluate(() => history.state?.mvGuard)));
for (const r of res) console.log(r.join(' '));
console.log('erros:', errors);
await b.close();
process.exit(res.some((r) => r[0] === 'FAIL') ? 1 : 0);
