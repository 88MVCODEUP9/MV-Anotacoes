// Helpers for HTML document editing/preview (no external deps).

export function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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
