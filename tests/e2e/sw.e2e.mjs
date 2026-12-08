// Service worker (site hospedado): cache completo, atualização online e abertura offline.
// Este teste sobe o próprio servidor (porta 5174) e o derruba para simular offline de verdade.
import { launch, watch } from './lib.mjs';
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '../..');
const MAIN = path.join(ROOT, 'js/main.js');
import { spawn } from 'node:child_process';
const srv = spawn('node',['scripts/serve.mjs'],{cwd:ROOT,env:{...process.env,BASE:'/MV-Anotacoes/',PORT:'5174'},stdio:'ignore'});
await new Promise(r=>setTimeout(r,1000));
const URL_BASE = 'http://localhost:5174/MV-Anotacoes/';
const marker = '/js/main.js';
const orig = fs.readFileSync(MAIN,'utf8');
const b = await launch(); const errors=[]; const page = await b.newPage(); watch(page, errors);
let ok=0, bad=0; const t=(n,c)=>{ console.log((c?'PASS ':'FAIL ')+n); c?ok++:bad++; };
await page.goto(URL_BASE, {waitUntil:'networkidle0'});
await page.evaluate(() => navigator.serviceWorker.ready);
await new Promise(r=>setTimeout(r,800)); await page.reload({waitUntil:'networkidle0'});
const cached = await page.evaluate(async () => { const keys = await caches.keys(); const c = await caches.open(keys[0]); return { keys, urls: (await c.keys()).map(r=>new URL(r.url).pathname) }; });
t('cache criado com nome novo', cached.keys.length===1 && cached.keys[0]==='mv-anotacoes-web-v2.0.0');
t('css/app.css está no cache (faltava na lista original)', cached.urls.includes('/MV-Anotacoes/css/app.css'));
t('todos os arquivos js estão no cache', ['js/app.js','js/store.js','js/ui/editor.js','js/domain/zip.js','js/platform.js'].every(f=>cached.urls.includes('/MV-Anotacoes/'+f)));
// simula nova publicação: muda main.js no servidor e recarrega ONLINE
fs.writeFileSync(MAIN, orig + '\nwindow.__versao_nova = true;\n');
await page.reload({waitUntil:'networkidle0'});
t('online: recebe a versão nova publicada (sem trocar nome do cache)', await page.evaluate(()=>window.__versao_nova===true));
// volta ao original e vai offline
fs.writeFileSync(MAIN, orig);
srv.kill(); await new Promise(r=>setTimeout(r,800));
await page.reload({waitUntil:'load'});
await new Promise(r=>setTimeout(r,1500));
t('offline: app abre com a última versão em cache', await page.evaluate(()=>window.__versao_nova===true && !!document.querySelector('#app') && !document.querySelector('#app .boot.error')));
t('offline: interface renderizada (barra lateral)', !!(await page.$('#app aside, #app .sidebar, #app [class*=side]')));
await b.close(); srv.kill();
console.log(`\n${ok}/${ok+bad} ok`, errors.filter(e=>!/ERR_INTERNET_DISCONNECTED/.test(e)));
fs.writeFileSync(MAIN, orig);
