import { start } from './app.js';

start().catch((err) => {
  console.error(err);
  const el = document.getElementById('app');
  el.textContent = 'Não foi possível iniciar o MV Anotações: ' + (err && err.message ? err.message : err);
  el.className = 'boot error';
});
