// Helpers for HTML document editing/preview (no external deps).

export function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const VOID = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);

// Very small HTML syntax highlighter -> spans for overlay rendering (line-based).
export function htmlLineHtml(line) {
  // Tokenize conservatively; output escaped HTML with span classes.
  let out = '';
  let i = 0;
  const esc = (s) => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  while (i < line.length) {
    // comment
    if (line.startsWith('<!--', i)) {
      const end = line.indexOf('-->', i + 4);
      const j = end === -1 ? line.length : end + 3;
      out += `<span class="hl-hc">${esc(line.slice(i, j))}</span>`;
      i = j; continue;
    }
    // doctype
    if (/^<!doctype\b/i.test(line.slice(i))) {
      const end = line.indexOf('>', i);
      const j = end === -1 ? line.length : end + 1;
      out += `<span class="hl-hd">${esc(line.slice(i, j))}</span>`;
      i = j; continue;
    }
    // tag
    if (line[i] === '<') {
      const m = /^<\/?([A-Za-z][A-Za-z0-9:-]*)/.exec(line.slice(i));
      if (m) {
        let j = i + m[0].length;
        out += `<span class="hl-hb">&lt;${i+1 < line.length && line[i+1] === '/' ? '/' : ''}</span><span class="hl-ht">${esc(m[1])}</span>`;
        // attributes
        while (j < line.length) {
          const rest = line.slice(j);
          // end of tag
          const endm = /^\s*\/?>/.exec(rest);
          if (endm) { out += `<span class="hl-hb">${esc(endm[0])}</span>`; j += endm[0].length; break; }
          // whitespace
          const ws = /^\s+/.exec(rest);
          if (ws) { out += esc(ws[0]); j += ws[0].length; continue; }
          // attribute name
          const am = /^[^\s=<>\/]+/.exec(rest);
          if (am) {
            out += `<span class="hl-ha">${esc(am[0])}</span>`;
            j += am[0].length;
            const eq = /^\s*=\s*/.exec(line.slice(j));
            if (eq) {
              out += esc(eq[0]); j += eq[0].length;
              // value
              if (line[j] === '"' || line[j] === "'") {
                const q = line[j];
                const endq = line.indexOf(q, j + 1);
                const vj = endq === -1 ? line.length : endq + 1;
                out += `<span class="hl-hv">${esc(line.slice(j, vj))}</span>`;
                j = vj;
              } else {
                const um = /^[^\s<>]+/.exec(line.slice(j));
                if (um) { out += `<span class="hl-hv">${esc(um[0])}</span>`; j += um[0].length; }
              }
            }
            continue;
          }
          // fallback char
          out += esc(line[j]); j++;
        }
        i = j; continue;
      }
    }
    out += esc(line[i]); i++;
  }
  return out || '';
}

export function htmlHighlightLines(text) {
  const lines = text.split('\n');
  // Handle multi-line comments by state.
  let inComment = false;
  return lines.map((line) => {
    if (inComment) {
      const end = line.indexOf('-->');
      if (end === -1) return `<span class="hl-hc">${line.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</span>`;
      inComment = false;
      const before = line.slice(0, end + 3);
      const after = line.slice(end + 3);
      return `<span class="hl-hc">${before.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</span>` + htmlLineHtml(after);
    }
    // detect comment start without end on same line
    const cStart = line.indexOf('<!--');
    if (cStart !== -1 && line.indexOf('-->', cStart + 4) === -1) {
      const before = line.slice(0, cStart);
      const after = line.slice(cStart);
      inComment = true;
      return htmlLineHtml(before) + `<span class="hl-hc">${after.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</span>`;
    }
    return htmlLineHtml(line);
  });
}

export function defaultHtmlTemplate(title = 'Meu projeto') {
  const safe = String(title || 'Meu projeto').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safe}</title>
  <style>
    body {
      font-family: system-ui, sans-serif;
      margin: 0;
      padding: 24px;
      background: #111;
      color: #f5f5f5;
    }
  </style>
</head>
<body>
  <h1>${safe}</h1>
  <p>Comece a editar este projeto.</p>
</body>
</html>`;
}
