
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const TMP = os.tmpdir();
const URL_BASE = process.env.MV_URL || 'http://localhost:5173/';
// Simula o ambiente Capacitor (Android) para testar a ponte platform.js e o botão voltar.
import { launch, watch } from './lib.mjs';
const b = await launch();
const page = await (await b.createBrowserContext()).newPage();
const errors = []; watch(page, errors);
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.evaluateOnNewDocument(() => {
  window.__calls = []; window.__listeners = {};
  const plugins = {
    Filesystem: { requestPermissions: async () => { __calls.push(['fs.perm']); }, mkdir: async (o) => { __calls.push(['fs.mkdir', o.path]); }, writeFile: async (o) => { __calls.push(['fs.write', o.path, o.directory, o.data.length]); if (window.__failDocs && o.directory === 'DOCUMENTS') throw new Error('perm'); return { uri: 'file:///x/' + o.path }; } },
    Share: { share: async (o) => { __calls.push(['share', o.title, !!o.text, o.url || '']); } },
    App: { addListener: async (n, cb) => { __listeners[n] = cb; }, exitApp: async () => { __calls.push(['exitApp']); } },
    StatusBar: { setStyle: async (o) => { __calls.push(['sb.style', o.style]); }, setBackgroundColor: async (o) => { __calls.push(['sb.bg', o.color]); } },
  };
  window.Capacitor = { isNativePlatform: () => true, isPluginAvailable: (n) => n in plugins, registerPlugin: (n) => plugins[n], Plugins: {} };
});
await page.goto(URL_BASE, { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 600));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const res = [];
const ok = (n, c, x = '') => res.push([c ? 'PASS' : 'FAIL', n, c ? '' : x]);
ok('status bar configurada', (await page.evaluate(() => __calls)).some(c => c[0] === 'sb.bg' && c[1] === '#0b0d12'));
ok('SW não registra no app nativo', !(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()))));
await page.click('.note-item'); await sleep(300);
await page.click('.ed-topbar .icon-btn[title="Mais ações"]'); await sleep(150);
await page.evaluate(() => [...document.querySelectorAll('.menu-item')].find(b => b.textContent.includes('Markdown (.md)')).click()); await sleep(500);
let calls = await page.evaluate(() => __calls);
ok('exportar grava em Documentos/MV Anotações', calls.some(c => c[0] === 'fs.write' && c[1].startsWith('MV Anotações/') && c[2] === 'DOCUMENTS'), JSON.stringify(calls));
await page.evaluate(() => { window.__failDocs = true; __calls.length = 0; });
await page.click('.ed-topbar .icon-btn[title="Mais ações"]'); await sleep(150);
await page.evaluate(() => [...document.querySelectorAll('.menu-item')].find(b => b.textContent.includes('Texto (.txt)')).click()); await sleep(500);
calls = await page.evaluate(() => __calls);
ok('sem permissão → cache + menu Compartilhar', calls.some(c => c[0] === 'fs.write' && c[2] === 'CACHE') && calls.some(c => c[0] === 'share'), JSON.stringify(calls));
await page.evaluate(() => { __calls.length = 0; });
await page.click('.ed-topbar .icon-btn[title="Mais ações"]'); await sleep(150);
await page.evaluate(() => [...document.querySelectorAll('.menu-item')].find(b => b.textContent.includes('Compartilhar')).click()); await sleep(400);
ok('compartilhar usa Share nativo', (await page.evaluate(() => __calls)).some(c => c[0] === 'share' && c[2] === true));
// botão voltar do Android
const back = () => page.evaluate(() => window.__listeners.backButton());
await page.evaluate(() => { __calls.length = 0; });
ok('voltar: editor → lista', await (async () => { await back(); await sleep(200); return page.$eval('.app', e => e.dataset.pane === 'list'); })());
await page.click('.list-head .icon-btn.only-narrow'); await sleep(250);
await back(); await sleep(250);
ok('voltar: fecha o menu lateral', await page.$eval('.app', e => e.dataset.drawer === 'closed'));
await page.click('.fab'); await sleep(400);
await page.evaluate(() => [...document.querySelectorAll('.icon-btn')].find(b => b.title === 'Voltar para a lista').click()); await sleep(300);
await page.click('.list-head .icon-btn.only-narrow'); await sleep(250);
await page.evaluate(() => [...document.querySelectorAll('.nav-item')].find(b => b.textContent.includes('Calendário')).click()); await sleep(300);
await back(); await sleep(300);
ok('voltar: fecha painel aberto', !(await page.$('.sheet')));
await back(); await sleep(200);
ok('voltar na lista sai do app', (await page.evaluate(() => __calls)).some(c => c[0] === 'exitApp'));
for (const r of res) console.log(...r);
console.log('erros:', errors);
await b.close();
