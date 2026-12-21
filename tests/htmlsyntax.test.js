import test from 'node:test';
import assert from 'node:assert/strict';
import { lexLine, lastHtml, SyntaxIndex, stateKind, openTagName } from '../js/domain/htmlsyntax.js';

const html = (line, st = 'T') => { const out = lexLine(line, st, true); return [lastHtml(), out]; };

test('htmlsyntax: tag, atributo, valor e entidade', () => {
  const [h, st] = html('<a href="x" class=y>oi &amp; tchau</a>');
  assert.ok(h.includes('<span class="hl-ht">a</span>'));
  assert.ok(h.includes('<span class="hl-ha">href</span>'));
  assert.ok(h.includes('<span class="hl-hv">"x"</span>'));
  assert.ok(h.includes('<span class="hl-hv">y</span>'));
  assert.ok(h.includes('<span class="hl-he">&amp;amp;</span>'));
  assert.equal(st, 'T');
});

test('htmlsyntax: nunca produz HTML cru (tudo escapado)', () => {
  const [h] = html('<div title="<script>alert(1)</script>">&lt;b>x</div>');
  assert.ok(!/<script>/.test(h));
  assert.ok(!/<b>/.test(h));
});

test('htmlsyntax: comentário e valor de atributo em várias linhas', () => {
  assert.equal(lexLine('<!-- abre', 'T', false), 'C');
  assert.equal(lexLine('ainda comentário', 'C', false), 'C');
  assert.equal(lexLine('fecha --> <b>', 'C', false), 'T');
  assert.equal(lexLine('<div class="a', 'T', false), 'Gdiv|"');
  assert.equal(lexLine('b">', 'Gdiv|"', false), 'T');
});

test('htmlsyntax: <style> e <script> mudam de linguagem', () => {
  assert.equal(lexLine('<style>', 'T', false), 'S0');
  assert.equal(lexLine('a { color: red;', 'S0', false), 'S1');
  assert.equal(lexLine('}', 'S1', false), 'S0');
  assert.equal(lexLine('</style>', 'S0', false), 'T');
  assert.equal(lexLine('<script>', 'T', false), 'J');
  assert.equal(lexLine('/* abre', 'J', false), 'L');
  assert.equal(lexLine('fecha */ let a = `x', 'L', false), 'Q');
  assert.equal(lexLine('y` ;</script> <p>', 'Q', false), 'T');
  const [css] = html('  color: #fff; margin: 10px;', 'S1');
  assert.ok(css.includes('hl-ha">color') && css.includes('hl-hn">#fff') && css.includes('hl-hn">10px'));
  const [js] = html('const a = 1 < 2; foo("x");', 'J');
  assert.ok(js.includes('hl-hk">const') && js.includes('hl-hn">1') && js.includes('hl-hf">foo') && !js.includes('hl-ht'));
});

test('htmlsyntax: classifica estados e nomes de tag', () => {
  assert.equal(stateKind('T'), 'text'); assert.equal(stateKind('Gdiv|'), 'tag'); assert.equal(stateKind('Gdiv|"'), 'attr');
  assert.equal(stateKind('S2'), 'css'); assert.equal(stateKind('Q'), 'js'); assert.equal(stateKind('C'), 'comment');
  assert.equal(openTagName('Gdiv|'), 'div'); assert.equal(openTagName('G/div|'), '');
});

test('SyntaxIndex incremental == análise completa (edições aleatórias)', () => {
  const pieces = ['<div>', '</div>', '<!--', '-->', '<style>', '</style>', '<script>', '</script>', 'a { b: c;', '}', 'let x = `', '`', '/*', '*/', '\n', '\n', '<p class="x', '">', ' txt ', '&amp;'];
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const idx = new SyntaxIndex();
  let text = '';
  for (let step = 0; step < 400; step++) {
    const pos = rnd(text.length + 1);
    if (rnd(4) === 0 && text.length) text = text.slice(0, pos) + text.slice(Math.min(text.length, pos + 1 + rnd(12)));
    else text = text.slice(0, pos) + pieces[rnd(pieces.length)] + text.slice(pos);
    idx.update(text);
    const fresh = new SyntaxIndex(); fresh.reset(text);
    assert.deepEqual(idx.states, fresh.states, 'estados divergiram no passo ' + step);
    assert.deepEqual(idx.starts, fresh.starts);
    assert.deepEqual(idx.lines, fresh.lines);
  }
});

test('SyntaxIndex: lineOf e arquivos enormes', () => {
  const idx = new SyntaxIndex();
  idx.update('ab\ncde\n\nf');
  assert.deepEqual([0, 2, 3, 6, 7, 8, 9].map((o) => idx.lineOf(o)), [0, 0, 1, 1, 2, 3, 3]);
  const big = Array.from({ length: 200000 }, (_, i) => `<p class="a">linha ${i}</p>`).join('\n');
  const t0 = Date.now(); idx.update(big); const full = Date.now() - t0;
  const t1 = Date.now(); idx.update(big.slice(0, 5000) + 'X' + big.slice(5000)); const inc = Date.now() - t1;
  assert.equal(idx.length, 200000);
  assert.ok(full < 4000 && inc < 4000, `lento: ${full}ms / ${inc}ms`);
  console.log(`  200 mil linhas: análise completa ${full} ms, edição incremental ${inc} ms`);
});
