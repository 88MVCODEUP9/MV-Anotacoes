// Gera dist/MV-Anotacoes.html: o app inteiro em UM arquivo (HTML + CSS + JS + ícone),
// que abre com duplo clique, sem servidor e sem internet.
//   npm run build:single
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const www = root; // o site fica na raiz do repositório

const shim = fs.readFileSync(path.join(www, 'js/preview-shim.js'), 'utf8');
const result = await build({
  define: { __MV_SINGLE__: 'true', __MV_SHIM__: JSON.stringify(shim) },
  entryPoints: [path.join(www, 'js/main.js')],
  bundle: true, minify: true, format: 'iife', target: ['chrome100', 'safari15'], write: false, legalComments: 'none',
});
const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = fs.readFileSync(path.join(www, 'css/app.css'), 'utf8');
const icon = 'data:image/png;base64,' + fs.readFileSync(path.join(www, 'icons/favicon-32.png')).toString('base64');

let html = fs.readFileSync(path.join(www, 'index.html'), 'utf8');
html = html
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https:; style-src 'unsafe-inline' https:; img-src blob: data: https:; font-src data: https:; media-src blob: data: https:; connect-src https:; frame-src blob: data: about:; object-src 'none'; base-uri 'none'; form-action 'none'">`)
  .replace(/<link rel="manifest"[^>]*>\s*/, '')
  .replace(/<link rel="apple-touch-icon"[^>]*>\s*/, '')
  .replace(/<link rel="icon"[^>]*>/, `<link rel="icon" type="image/png" href="${icon}">`)
  .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`)
  .replace(/<script type="module"[^>]*><\/script>/, () => `<script>${js}</script>`);

fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const out = path.join(root, 'dist/MV-Anotacoes.html');
fs.writeFileSync(out, html);
console.log(`✔ ${path.relative(root, out)} (${(html.length / 1024).toFixed(0)} KB)`);
