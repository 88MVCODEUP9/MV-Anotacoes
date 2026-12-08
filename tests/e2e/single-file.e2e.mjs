
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const TMP = os.tmpdir();
const URL_BASE = process.env.MV_URL || 'http://localhost:5173/';
// Testa o arquivo único dist/MV-Anotacoes.html aberto direto do disco (file://), sem servidor.
import { launch, watch } from './lib.mjs';
const b = await launch();
const page = await (await b.createBrowserContext()).newPage();
const errors = []; watch(page, errors);
await page.setViewport({ width: 1366, height: 820 });
const url = pathToFileURL(path.resolve(import.meta.dirname, '../../dist/MV-Anotacoes.html')).href;
await page.goto(url, { waitUntil: 'networkidle0' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
await sleep(500);
console.log('lista:', await page.$$eval('.note-item', e => e.length), '| armazenamento:', await page.evaluate(() => (typeof indexedDB !== 'undefined') ? 'IndexedDB disponível' : 'sem IDB'));
await page.click('.new-btn'); await sleep(200);
await page.type('.ed-title', 'Arquivo único');
await page.focus('.ed-ta'); await page.keyboard.type('# oi **mundo**');
await sleep(700);
await page.reload({ waitUntil: 'networkidle0' }); await sleep(500);
const titles = await page.$$eval('.ni-title', e => e.map(x => x.textContent));
console.log('persistiu após recarregar:', titles.includes('Arquivo único'), titles);
const storageKind = await page.evaluate(async () => (await navigator.storage?.estimate?.()) ? 'ok' : 'n/d');
console.log('erros:', errors);
await page.screenshot({ path: `${TMP}/s9-single.png` });
await b.close();
