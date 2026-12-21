// Ponte da pré-visualização HTML. Roda DENTRO de preview-frame.html (ou do equivalente embutido no arquivo único).
// - Recebe o HTML do app por postMessage e o mostra em um <iframe sandbox> descartável (sem allow-same-origin:
//   o código do usuário nunca enxerga as notas, o armazenamento ou a origem do app).
// - Injeta no HTML um pequeno "runtime" (console, erros, links #âncora, localStorage em memória, rolagem).
// - Troca o quadro só depois de carregado (sem piscar) e mantém a posição de rolagem entre atualizações.
(function () {
  'use strict';
  var SANDBOX = 'allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads allow-pointer-lock';
  var host = window.opener && window.opener !== window ? window.opener : (window.parent !== window ? window.parent : null);
  var token = 'mv' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  var cur = null; var pending = null; var scroll = { x: 0, y: 0 }; var lastHtml = '';

  // ---- código que roda dentro da página do usuário (serializado em UMA linha para não deslocar os números de linha)
  function inner(T, SC) {
    var P = parent;
    function send(type, data) { try { P.postMessage({ mvPreview: T, type: type, data: data }, '*'); } catch (e) {} }
    function fmt(v) {
      if (typeof v === 'string') return v;
      if (v instanceof Error) return v.stack || (v.name + ': ' + v.message);
      if (typeof v === 'function') return 'ƒ ' + (v.name || '');
      if (typeof v === 'undefined') return 'undefined';
      if (v && typeof v === 'object') {
        try {
          var seen = [];
          return JSON.stringify(v, function (k, x) {
            if (typeof x === 'function') return 'ƒ';
            if (x && typeof x === 'object') { if (seen.indexOf(x) >= 0) return '[Circular]'; seen.push(x); }
            return x;
          }, 2);
        } catch (e) { return String(v); }
      }
      return String(v);
    }
    ['log', 'info', 'warn', 'error', 'debug'].forEach(function (k) {
      var o = console[k];
      console[k] = function () {
        send('log', { level: k, text: [].slice.call(arguments).map(fmt).join(' ') });
        if (o) o.apply(console, arguments);
      };
    });
    var oc = console.clear;
    console.clear = function () { send('clear'); if (oc) oc.call(console); };
    window.addEventListener('error', function (e) {
      var t = e.target;
      if (t && t !== window && (t.src || t.href)) send('log', { level: 'warn', text: 'Falha ao carregar: ' + (t.src || t.href) });
      else send('log', { level: 'error', text: e.message || 'Erro desconhecido', line: e.lineno || 0 });
    }, true);
    window.addEventListener('unhandledrejection', function (e) { send('log', { level: 'error', text: 'Promise rejeitada: ' + fmt(e.reason) }); });
    try { window.localStorage.getItem('__mv'); } catch (e) {
      var mk = function () {
        var d = {};
        return {
          getItem: function (k) { return Object.prototype.hasOwnProperty.call(d, k) ? d[k] : null; },
          setItem: function (k, v) { d[k] = String(v); },
          removeItem: function (k) { delete d[k]; },
          clear: function () { d = {}; },
          key: function (i) { return Object.keys(d)[i] || null; },
          get length() { return Object.keys(d).length; }
        };
      };
      try { Object.defineProperty(window, 'localStorage', { value: mk(), configurable: true }); Object.defineProperty(window, 'sessionStorage', { value: mk(), configurable: true }); } catch (e2) {}
    }
    document.addEventListener('click', function (e) {
      if (e.defaultPrevented) return;
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var hr = a.getAttribute('href') || '';
      if (hr.charAt(0) === '#') {
        e.preventDefault();
        var id = ''; try { id = decodeURIComponent(hr.slice(1)); } catch (x) { id = hr.slice(1); }
        var el = id ? (document.getElementById(id) || document.getElementsByName(id)[0]) : null;
        if (el) el.scrollIntoView({ behavior: 'smooth' }); else if (!id) window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (/^(https?:|mailto:|tel:)/i.test(hr)) {
        if (/^https?:/i.test(hr) && a.target !== '_blank') { a.target = '_blank'; a.rel = 'noopener'; }
      } else if (hr && !/^(javascript|data|blob):/i.test(hr)) {
        e.preventDefault();
        send('log', { level: 'warn', text: 'Link relativo "' + hr + '" não funciona na pré-visualização (a nota é um único arquivo).' });
      }
    }, false);
    document.addEventListener('submit', function (e) {
      if (e.defaultPrevented) return;
      e.preventDefault();
      send('log', { level: 'info', text: 'Formulário enviado — o envio real é bloqueado na pré-visualização.' });
    }, false);
    var tm;
    window.addEventListener('scroll', function () { clearTimeout(tm); tm = setTimeout(function () { send('scroll', { x: window.scrollX, y: window.scrollY }); }, 120); }, { passive: true });
    if (SC && (SC.x || SC.y)) {
      var n = 0;
      var iv = setInterval(function () {
        window.scrollTo(SC.x, SC.y);
        if (++n > 12 || (n > 2 && Math.abs(window.scrollY - SC.y) < 2)) clearInterval(iv);
      }, 60);
    }
    send('start');
  }

  function runtime() {
    var src = '(' + inner.toString().replace(/\s*\n\s*/g, ' ') + ')(' + JSON.stringify(token) + ',' + JSON.stringify(scroll) + ');';
    return '<script>' + src.replace(/<\/script/gi, '<\\/script') + '<\/script>';
  }

  function inject(html) {
    var rt = runtime(); var m; var at;
    m = /<head(\s[^>]*)?>/i.exec(html);
    if (m) { at = m.index + m[0].length; return html.slice(0, at) + rt + html.slice(at); }
    m = /<html(\s[^>]*)?>/i.exec(html);
    if (m) { at = m.index + m[0].length; return html.slice(0, at) + rt + html.slice(at); }
    m = /^\s*<!doctype[^>]*>/i.exec(html);
    if (m) { at = m[0].length; return html.slice(0, at) + rt + html.slice(at); }
    // fragmento sem <html>/<head>: vira um documento padrão (evita o modo de compatibilidade)
    return '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">' + rt + html;
  }

  function swap(next) {
    if (pending !== next) return;
    var old = cur; cur = next; pending = null;
    next.style.visibility = '';
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }

  function render(html, resetScroll) {
    lastHtml = html;
    if (resetScroll) scroll = { x: 0, y: 0 };
    var t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    if (window.opener) document.title = (t && t[1].trim()) || 'Pré-visualização';
    if (pending && pending.parentNode) pending.parentNode.removeChild(pending);
    var next = document.createElement('iframe');
    next.setAttribute('sandbox', SANDBOX);
    next.setAttribute('referrerpolicy', 'no-referrer');
    next.setAttribute('allow', 'fullscreen; clipboard-write');
    next.style.visibility = 'hidden';
    pending = next;
    next.addEventListener('load', function () { swap(next); });
    setTimeout(function () { swap(next); }, 1500); // recurso lento não deixa a prévia parada
    next.srcdoc = inject(html);
    document.body.appendChild(next);
  }

  function toHost(msg) { if (host) { try { host.postMessage(msg, '*'); } catch (e) {} } }

  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!d || typeof d !== 'object') return;
    if (e.source === host && d.mvHost) {
      if (d.type === 'render') render(String(d.html || ''), !!d.reset);
      return;
    }
    if (d.mvPreview === token && ((cur && e.source === cur.contentWindow) || (pending && e.source === pending.contentWindow))) {
      if (d.type === 'scroll') { scroll = d.data; return; }
      toHost({ mvPreviewMsg: true, type: d.type, data: d.data });
    }
  });

  if (!host) {
    var p = document.createElement('p');
    p.style.cssText = 'font:14px system-ui,sans-serif;color:#555;padding:24px';
    p.textContent = 'Esta página é usada internamente pela pré-visualização do MV Anotações.';
    document.body.appendChild(p);
  }
  toHost({ mvPreviewMsg: true, type: 'ready' });
})();
