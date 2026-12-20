// Utilitários dos testes de interface (Chrome headless).
// Uso:  npm i -D puppeteer-core @sparticuz/chromium   (ou defina CHROME_PATH para um Chrome/Chromium instalado)
//       npm run dev   (em outro terminal)   →   node tests/e2e/app.e2e.mjs
import puppeteer from 'puppeteer-core';

export async function launch() {
  if (process.env.CHROME_PATH) {
    return puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: 'shell', args: ['--no-sandbox'] });
  }
  const { default: chromium } = await import('@sparticuz/chromium');
  return puppeteer.launch({ args: [...chromium.args, '--no-sandbox'], executablePath: await chromium.executablePath(), headless: 'shell' });
}

export function watch(page, errors) {
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.type() + ': ' + m.text()); });
  page.on('requestfailed', (r) => errors.push('REQFAIL ' + r.url()));
}
