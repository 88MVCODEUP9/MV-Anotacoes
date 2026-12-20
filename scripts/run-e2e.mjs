// Roda os testes de interface: sobe o servidor em /MV-Anotacoes/ (como no GitHub Pages) e executa cada teste.
//   npm i --no-save puppeteer-core @sparticuz/chromium     (ou defina CHROME_PATH)
//   npm run test:e2e
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...process.env, BASE: '/MV-Anotacoes/', PORT: '5173', MV_URL: 'http://localhost:5173/MV-Anotacoes/' };
const srv = spawn('node', ['scripts/serve.mjs'], { cwd: root, env, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
let failed = 0;
for (const t of ['fixtures', 'app', 'tools', 'web-back', 'native-bridge', 'single-file', 'sw']) {
  console.log(`\n=== ${t} ===`);
  const r = spawnSync('node', [`tests/e2e/${t}${t === 'fixtures' ? '' : '.e2e'}.mjs`], { cwd: root, env, stdio: 'inherit' });
  if (r.status !== 0) { failed++; console.log(`✖ ${t} saiu com código ${r.status}`); }
}
srv.kill();
console.log(failed ? `\n${failed} arquivo(s) de teste com falha` : '\nTodos os testes de interface passaram');
process.exit(failed ? 1 : 0);
