// Localizar e substituir dentro da nota (porta de FindReplace.kt). Intervalos são [start, end).

export function findAll(text, query, ignoreCase = true) {
  if (!query) return [];
  const hay = ignoreCase ? text.toLowerCase() : text;
  const needle = ignoreCase ? query.toLowerCase() : query;
  // toLowerCase pode mudar o comprimento em casos raros (ex.: İ); nesse caso busca sem normalizar
  if (hay.length !== text.length) return findAll(text, query, false);
  const out = [];
  let from = 0;
  for (;;) {
    const i = hay.indexOf(needle, from);
    if (i < 0) break;
    out.push({ start: i, end: i + needle.length });
    from = i + needle.length;
  }
  return out;
}

export function replaceAt(text, range, replacement) {
  return text.slice(0, range.start) + replacement + text.slice(range.end);
}

/** Devolve [novoTexto, quantidade]. */
export function replaceAll(text, query, replacement, ignoreCase = true) {
  const matches = findAll(text, query, ignoreCase);
  if (!matches.length) return [text, 0];
  let out = '';
  let last = 0;
  for (const m of matches) { out += text.slice(last, m.start) + replacement; last = m.end; }
  out += text.slice(last);
  return [out, matches.length];
}
