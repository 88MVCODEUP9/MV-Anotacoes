// Ponte web ⇄ Android (Capacitor). Funciona no navegador sem nenhum plugin;
// dentro do app Android usa Filesystem/Share/App nativos.

const cap = () => globalThis.Capacitor;
export const isNative = () => !!(cap()?.isNativePlatform?.());

// Sem bundler: os plugins nativos (já instalados no projeto Android) são obtidos pelo nome.
const pluginCache = new Map();
function plugin(name) {
  const c = cap();
  if (!c) return null;
  if (pluginCache.has(name)) return pluginCache.get(name);
  let p = c.Plugins?.[name] || null;
  if (!p && c.registerPlugin && (c.isPluginAvailable ? c.isPluginAvailable(name) : true)) {
    try { p = c.registerPlugin(name); } catch { p = null; }
  }
  pluginCache.set(name, p);
  return p;
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function browserDownload(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Salva um arquivo. No Android grava em Documentos/MV Anotações e abre o menu de compartilhar. */
export async function saveFile(name, blob) {
  if (isNative() && plugin('Filesystem')) {
    const data = await blobToBase64(blob);
    const fs = plugin('Filesystem');
    try {
      await fs.requestPermissions?.().catch(() => {}); // só pede em Android 9 ou anterior
      await fs.mkdir({ path: 'MV Anotações', directory: 'DOCUMENTS', recursive: true }).catch(() => {});
      const saved = await fs.writeFile({ path: `MV Anotações/${name}`, data, directory: 'DOCUMENTS', recursive: true });
      return { where: 'Documentos/MV Anotações/' + name, uri: saved.uri };
    } catch {
      // Android 10+: sem permissão em Documentos → grava no cache e compartilha
      const saved = await fs.writeFile({ path: name, data, directory: 'CACHE' });
      if (plugin('Share')) await plugin('Share').share({ title: name, url: saved.uri, dialogTitle: 'Salvar ou enviar' });
      return { where: 'compartilhado', uri: saved.uri };
    }
  }
  browserDownload(name, blob);
  return { where: 'Downloads' };
}

/** Compartilha texto (ou arquivo, se o sistema permitir). */
export async function shareText(title, text) {
  if (isNative() && plugin('Share')) {
    await plugin('Share').share({ title, text, dialogTitle: 'Compartilhar nota' });
    return true;
  }
  if (navigator.share) {
    try { await navigator.share({ title, text }); return true; } catch (e) { if (e?.name === 'AbortError') return true; }
  }
  return false;
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* continua */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

/** Abre o seletor de arquivos e devolve os escolhidos. */
export function pickFiles({ accept = '', multiple = true } = {}) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = accept; input.multiple = multiple;
    input.style.display = 'none';
    input.addEventListener('change', () => { resolve([...input.files]); input.remove(); });
    input.addEventListener('cancel', () => { resolve([]); input.remove(); });
    document.body.appendChild(input);
    input.click();
  });
}

/** Botão voltar do Android: chama handler(); se devolver false, fecha o app. */
export function onBackButton(handler) {
  const App = plugin('App');
  if (isNative() && App) {
    App.addListener('backButton', () => {
      const handled = handler();
      if (handled === false) App.exitApp();
    });
    return;
  }
  webBackButton(handler);
}

// Equivalente web do botão voltar (celular ou PWA instalado): o "voltar" do sistema/navegador passa a
// fechar painéis e voltar para a lista, igual ao app Android; só quando não há mais nada a fechar
// (handler devolve false) ele sai do site. Usa uma entrada "guarda" no histórico. No desktop não faz nada.
function webBackButton(handler) {
  try {
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    const touch = matchMedia('(pointer: coarse)').matches;
    if (!(standalone || touch) || !/^(https?|file):$/.test(location.protocol)) return;
    const guard = () => history.pushState({ mvGuard: true }, '');
    const st = history.state || {};
    if (!st.mvGuard) { history.replaceState({ ...st, mvBase: true }, ''); guard(); } // recarga já tem guarda
    addEventListener('popstate', () => {
      if (!history.state?.mvBase) return; // só reage ao voltar para a base
      if (handler() === false) history.back(); else guard();
    });
  } catch { /* histórico indisponível: segue sem a ajuda */ }
}

export async function setupNativeChrome(isDark) {
  const SB = plugin('StatusBar');
  if (!isNative() || !SB) return;
  try {
    await SB.setStyle({ style: isDark ? 'DARK' : 'LIGHT' });
    await SB.setBackgroundColor({ color: isDark ? '#0b0d12' : '#f4f6fa' });
  } catch { /* alguns aparelhos não suportam */ }
}

/** Pede ao navegador que não apague os dados locais por falta de espaço. */
export async function requestPersistence() {
  try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; }
}
