import test from 'node:test';
import assert from 'node:assert/strict';
import * as md from '../js/domain/markdown.js';
import * as fmt from '../js/domain/formatter.js';
import { History, EditCoalescing, EditKind } from '../js/domain/history.js';
import * as fr from '../js/domain/findreplace.js';
import { spans, highlightHtml, lineHtmlList } from '../js/domain/highlighter.js';
import * as ex from '../js/domain/exporter.js';

const { edit, FormatAction: A } = fmt;
const f = (t, s, e, a) => fmt.apply(edit(t, s, e), a);
const T = (t) => md.parseInline(t);

test('parser: parágrafos, citação, régua, títulos', () => {
  assert.deepEqual(md.parseBlocks('# Título\nlinha 1\nlinha 2\n\n> citação\n---'), [
    { type: 'heading', level: 1, text: 'Título' },
    { type: 'paragraph', text: 'linha 1\nlinha 2' },
    { type: 'quote', text: 'citação' },
    { type: 'rule' },
  ]);
  assert.deepEqual(md.parseBlocks('um\n\n\n  dois\ntrês  '), [
    { type: 'paragraph', text: 'um' }, { type: 'paragraph', text: 'dois\ntrês' }]);
  assert.deepEqual(md.parseBlocks('> a\n> b'), [{ type: 'quote', text: 'a\nb' }]);
  assert.deepEqual(md.parseBlocks('###### x'), [{ type: 'heading', level: 6, text: 'x' }]);
  assert.deepEqual(md.parseBlocks('## Oi\r\n- x\r\n'), [
    { type: 'heading', level: 2, text: 'Oi' }, { type: 'bullet', text: 'x', level: 0 }]);
});

test('parser: listas, tarefas, aninhamento e código', () => {
  assert.deepEqual(md.parseBlocks('- a\n* b\n- [ ] fazer\n- [x] feito\n\n1. um\n2. dois\n\n7. outro'), [
    { type: 'bullet', text: 'a', level: 0 }, { type: 'bullet', text: 'b', level: 0 },
    { type: 'task', done: false, text: 'fazer', line: 2, level: 0 },
    { type: 'task', done: true, text: 'feito', line: 3, level: 0 },
    { type: 'ordered', number: 1, text: 'um', level: 0 }, { type: 'ordered', number: 2, text: 'dois', level: 0 },
    { type: 'ordered', number: 7, text: 'outro', level: 0 }]);
  assert.deepEqual(md.parseBlocks('1. a\n   1. x\n   2. y\n2. b').map((b) => [b.number, b.level]), [[1, 0], [1, 1], [2, 1], [2, 0]]);
  assert.deepEqual(md.parseBlocks('```kotlin\nval x = 1\n# não é título\n```'), [{ type: 'code', text: 'val x = 1\n# não é título', language: 'kotlin' }]);
  assert.deepEqual(md.parseBlocks('```\naberto'), [{ type: 'code', text: 'aberto', language: '' }]);
});

test('parser: tabela GFM', () => {
  const [t] = md.parseBlocks('| A | B |\n| :-- | --: |\n| 1 | 2 |\n| 3 |');
  assert.deepEqual(t, { type: 'table', header: ['A', 'B'], align: ['left', 'right'], rows: [['1', '2'], ['3', '']] });
  assert.equal(md.parseBlocks('a | b\n---')[0].type !== 'table', true);
});

test('inline: estilos, imagem, wikilink, tag, escape, url', () => {
  assert.deepEqual(T('a **b** *c* ~~d~~ `e` [f](https://x.com)'), [
    { type: 'text', text: 'a ' }, { type: 'bold', children: [{ type: 'text', text: 'b' }] }, { type: 'text', text: ' ' },
    { type: 'italic', children: [{ type: 'text', text: 'c' }] }, { type: 'text', text: ' ' },
    { type: 'strike', children: [{ type: 'text', text: 'd' }] }, { type: 'text', text: ' ' },
    { type: 'code', text: 'e' }, { type: 'text', text: ' ' }, { type: 'link', label: 'f', url: 'https://x.com' }]);
  assert.deepEqual(T('**abc'), [{ type: 'text', text: '**abc' }]);
  assert.deepEqual(T('2 * 3'), [{ type: 'text', text: '2 * 3' }]);
  assert.deepEqual(T('[x](ftp://a)'), [{ type: 'text', text: '[x](ftp://a)' }]);
  assert.deepEqual(T('\\*não\\*'), [{ type: 'text', text: '*não*' }]);
  assert.deepEqual(T('veja https://x.com/a, ok'), [
    { type: 'text', text: 'veja ' }, { type: 'link', label: 'https://x.com/a', url: 'https://x.com/a' }, { type: 'text', text: ', ok' }]);
  assert.deepEqual(T('![foto](att:abc)'), [{ type: 'image', alt: 'foto', src: 'att:abc' }]);
  assert.deepEqual(T('[[Minha nota|ver]]'), [{ type: 'wiki', title: 'Minha nota', label: 'ver' }]);
  assert.deepEqual(T('oi #a/b-c fim'), [{ type: 'text', text: 'oi ' }, { type: 'tag', name: 'a/b-c' }, { type: 'text', text: ' fim' }]);
  assert.deepEqual(T('a#b'), [{ type: 'text', text: 'a#b' }]);
});

test('html: escapa, listas, tarefas, código, documento', () => {
  assert.equal(md.renderHtml('# <b>Oi</b>\n- um\n- **dois**\n\n1. a'),
    '<h1>&lt;b&gt;Oi&lt;/b&gt;</h1><ul><li>um</li><li><strong>dois</strong></li></ul><ol><li value="1">a</li></ol>');
  assert.equal(md.renderHtml('a\nb\n\nc'), '<p>a<br>b</p><p>c</p>');
  assert.ok(md.renderHtml('- a\n  - b').includes('<li style="margin-left:20px;">b</li>'));
  const h = md.renderHtml('- [x] ok\n```\na < b\n```');
  assert.ok(h.includes('<input type="checkbox" disabled checked>'));
  assert.ok(h.includes('<pre><code>a &lt; b</code></pre>'));
  assert.ok(md.htmlDocument('Minha & nota', 'texto').includes('<title>Minha &amp; nota</title>'));
  assert.ok(md.renderHtml('- [ ] x', { interactive: true }).includes('data-line="0"'));
  assert.ok(md.renderHtml('<script>alert(1)</script>').includes('&lt;script&gt;'));
  assert.ok(!md.renderHtml('[x](javascript:alert(1))').includes('href'));
  assert.ok(md.renderHtml('![a](att:1)', { resolveSrc: () => 'blob:u' }).includes('<img src="blob:u"'));
});

test('outline, tags inline, wikilinks, toggleTask', () => {
  assert.deepEqual(md.outline('# A\n```\n# x\n```\n## B').map((o) => [o.level, o.text, o.line]), [[1, 'A', 0], [2, 'B', 4]]);
  assert.deepEqual(md.inlineTags('oi #a #b/c\n```\n#x\n```\n# Título'), ['a', 'b/c']);
  assert.deepEqual(md.wikiTargets('[[A]] e [[B|x]]'), ['A', 'B']);
  assert.equal(md.toggleTaskLine('- [ ] a\n- [ ] b', 0, true), '- [x] a\n- [ ] b');
  assert.equal(md.toggleTaskLine('x', 5, true), 'x');
});

test('formatter: negrito/itálico/link/código', () => {
  assert.deepEqual(f('a bc d', 2, 4, A.BOLD), edit('a **bc** d', 4, 6));
  assert.deepEqual(f('a **bc** d', 4, 6, A.BOLD), edit('a bc d', 2, 4));
  assert.deepEqual(f('a **bc** d', 2, 8, A.BOLD), edit('a bc d', 2, 4));
  assert.deepEqual(f('hello world', 2, 2, A.BOLD), edit('**hello** world', 2, 7));
  assert.deepEqual(f('**bc**', 2, 4, A.ITALIC), edit('***bc***', 3, 5));
  assert.deepEqual(f('a *bc* d', 3, 5, A.ITALIC), edit('a bc d', 2, 4));
  assert.deepEqual(f('', 0, 0, A.BOLD), edit('**negrito**', 2, 9));
  assert.deepEqual(f('', 0, 0, A.LINK), edit('[texto do link](https://)', 1, 14));
  assert.deepEqual(f('site', 0, 4, A.LINK), edit('[site](https://)', 7, 15));
  assert.deepEqual(f('https://x.com', 0, 13, A.LINK), edit('[](https://x.com)', 1, 1));
  assert.deepEqual(f('x', 0, 1, A.CODE), edit('`x`', 1, 2));
  assert.deepEqual(f('a\nb', 0, 3, A.CODE), edit('```\na\nb\n```', 4, 7));
  assert.deepEqual(f('```\na\nb\n```', 0, 11, A.CODE), edit('a\nb', 0, 3));
});

test('formatter: títulos, listas, recuo, régua, tabela', () => {
  assert.deepEqual(f('um\ndois', 5, 5, A.H2), edit('um\n## dois', 8, 8));
  assert.deepEqual(f('## dois', 4, 4, A.H2), edit('dois', 1, 1));
  assert.equal(f('## x', 4, 4, A.H1).text, '# x');
  assert.equal(f('### x', 5, 5, A.PARAGRAPH).text, 'x');
  assert.equal(f('', 0, 0, A.H1).text, '# ');
  assert.deepEqual(f('a\nb\nc', 0, 5, A.BULLET), edit('- a\n- b\n- c', 2, 11));
  assert.deepEqual(f('- a\n- b\n- c', 2, 11, A.BULLET), edit('a\nb\nc', 0, 5));
  assert.equal(f('a\nb', 0, 3, A.ORDERED).text, '1. a\n2. b');
  assert.equal(f('a\nb', 0, 3, A.TASK).text, '- [ ] a\n- [ ] b');
  assert.equal(f('a\nb', 0, 3, A.QUOTE).text, '> a\n> b');
  assert.equal(f('- a\n- b', 0, 7, A.ORDERED).text, '1. a\n2. b');
  assert.equal(f('a\n\nb', 0, 4, A.BULLET).text, '- a\n\n- b');
  assert.deepEqual(f('a\nb', 0, 3, A.INDENT), edit('  a\n  b', 2, 7));
  assert.deepEqual(f('  a\n  b', 2, 7, A.OUTDENT), edit('a\nb', 0, 3));
  assert.deepEqual(f('a b', 1, 2, A.RULE), edit('a\n\n---\n\nb', 8, 8));
  assert.deepEqual(f('abc', 3, 3, A.RULE), edit('abc\n\n---\n\n', 10, 10));
  assert.ok(md.parseBlocks(f('', 0, 0, A.TABLE).text)[0].type === 'table');
});

test('formatter: Enter inteligente, Tab', () => {
  const se = (o, os, n, ns) => fmt.smartEnter(edit(o, os), edit(n, ns));
  assert.deepEqual(se('- a', 3, '- a\n', 4), edit('- a\n- ', 6));
  assert.deepEqual(se('1. a', 4, '1. a\n', 5), edit('1. a\n2. ', 8));
  assert.deepEqual(se('- [x] a', 7, '- [x] a\n', 8), edit('- [x] a\n- [ ] ', 14));
  assert.deepEqual(se('> a', 3, '> a\n', 4), edit('> a\n> ', 6));
  assert.deepEqual(se('  - a', 5, '  - a\n', 6), edit('  - a\n  - ', 10));
  assert.deepEqual(se('- a\n- ', 6, '- a\n- \n', 7), edit('- a\n', 4));
  assert.deepEqual(se('1. ', 3, '1. \n', 4), edit('', 0));
  assert.deepEqual(se('- ab', 3, '- a\nb', 4), edit('- a\n- b', 6));
  assert.equal(se('abc', 3, 'abc\n', 4), null);
  assert.equal(se('- a', 3, '- ab', 4), null);
  assert.equal(se('- a', 3, '- a\n\n', 5), null);
  assert.deepEqual(fmt.tab(edit('- a', 2), false), edit('  - a', 4));
  assert.deepEqual(fmt.tab(edit('  - a', 4), true), edit('- a', 2));
  assert.deepEqual(fmt.tab(edit('abc', 2), false), edit('ab  c', 4));
  assert.deepEqual(fmt.tab(edit('abc', 2), true), edit('abc', 2));
});

test('colagem inserta texto inteiro sem limite', () => {
  assert.deepEqual(fmt.pasteText(edit('ab', 1, 1), 'X'), edit('aXb', 2));
  assert.deepEqual(fmt.pasteText(edit('ab', 0, 2), 'X'), edit('X', 1));
  assert.deepEqual(fmt.pasteText(edit('ab', 2), 'a\r\nb'), edit('aba\nb', 5));
  const big = '# Projeto\n\n' + 'parágrafo longo com tabelas e links\n'.repeat(20000);
  const r = fmt.pasteText(edit('', 0), big);
  assert.equal(r.text.length, big.length);
  assert.equal(r.text, big);
  assert.equal(r.selStart, big.length);
  assert.equal(r.selEnd, big.length);
});

test('histórico e agrupamento de digitação', () => {
  const h = new History('');
  h.push('a', false); h.push('ab', false);
  assert.equal(h.undo(), 'a'); assert.equal(h.undo(), ''); assert.equal(h.undo(), null);
  assert.equal(h.redo(), 'a'); assert.equal(h.redo(), 'ab'); assert.equal(h.redo(), null);
  const m = new History('');
  m.push('a', false); m.push('ab', true); m.push('abc', true);
  assert.equal(m.undo(), ''); assert.equal(m.canUndo, false); assert.equal(m.redo(), 'abc');
  const l = new History(0, 2);
  l.push(1, false); l.push(2, false); l.push(3, false);
  assert.equal(l.undo(), 2); l.push(9, false); assert.equal(l.canRedo, false);
  assert.equal(l.undo(), 2); assert.equal(l.undo(), 1); assert.equal(l.undo(), null);
  const r = new History('a'); r.replaceCurrent('a*'); assert.equal(r.canUndo, false); assert.equal(r.current, 'a*');
  const I = EditKind.INSERT;
  assert.ok(EditCoalescing.canMerge(I, 'ab', 'abc', 100));
  assert.ok(!EditCoalescing.canMerge(I, 'ab', 'ab ', 100));
  assert.ok(EditCoalescing.canMerge(I, 'ab ', 'ab c', 100));
  assert.ok(!EditCoalescing.canMerge(I, 'ab', 'abc', 1500));
  assert.ok(!EditCoalescing.canMerge(EditKind.DELETE, 'ab', 'abc', 100));
  assert.ok(!EditCoalescing.canMerge(I, 'ab', 'abcdef', 100));
  assert.ok(!EditCoalescing.canMerge(null, 'ab', 'abc', 0));
  assert.ok(EditCoalescing.canMerge(EditKind.DELETE, 'abc', 'ab', 100));
});

test('localizar e substituir', () => {
  assert.deepEqual(fr.findAll('Ab ab xx AB', 'ab').map((r) => [r.start, r.end]), [[0, 2], [3, 5], [9, 11]]);
  assert.deepEqual(fr.findAll('abc', ''), []);
  assert.equal(fr.replaceAt('abc', { start: 1, end: 2 }, '-'), 'a-c');
  assert.deepEqual(fr.replaceAll('a A a', 'a', 'x'), ['x x x', 3]);
  assert.deepEqual(fr.replaceAll('abc', 'z', 'x'), ['abc', 0]);
});

test('realce de sintaxe', () => {
  const has = (list, s, e, k) => list.some((x) => x.start === s && x.end === e && x.kind === k);
  let sp = spans('# Título');
  assert.ok(has(sp, 0, 8, 'H1') && has(sp, 0, 2, 'MARKER'));
  sp = spans('a **b** c');
  assert.ok(has(sp, 2, 4, 'MARKER') && has(sp, 4, 5, 'BOLD') && has(sp, 5, 7, 'MARKER'));
  sp = spans('[ab](https://x.com)');
  assert.ok(has(sp, 1, 3, 'LINK_LABEL') && has(sp, 5, 18, 'LINK_URL'));
  sp = spans('- [x] feito');
  assert.ok(has(sp, 0, 6, 'LIST_MARKER') && has(sp, 6, 11, 'TASK_DONE'));
  sp = spans('```\n# x\n```');
  assert.ok(has(sp, 0, 3, 'FENCE') && has(sp, 4, 7, 'CODE_BLOCK') && !sp.some((x) => x.kind === 'H1'));
  const text = '# a\n- b **c** `d` [e](https://f.g) https://h.i #t [[w]] ![i](att:1)\n> q\n```\nx\n```\n| a | b |\n';
  for (const s of spans(text)) assert.ok(s.start >= 0 && s.end <= text.length && s.start <= s.end);
});

test('exportação e contagens', () => {
  assert.equal(ex.markdown('T', 'corpo'), '# T\n\ncorpo');
  assert.equal(ex.markdown('T', '# Outro\ncorpo'), '# Outro\ncorpo');
  assert.equal(ex.markdown('', 'corpo'), 'corpo');
  assert.equal(ex.text('Oi', 'corpo'), 'Oi\n==\n\ncorpo');
  assert.equal(ex.slug('  Lista de Compras! 2026 '), 'lista-de-compras-2026');
  assert.equal(ex.slug('Ação e Reação'), 'acao-e-reacao');
  assert.equal(ex.slug('???'), 'nota');
  assert.equal(ex.fileName('', ex.ExportKind.MARKDOWN), 'nota.md');
  assert.equal(ex.counts(''), '0 palavras · 0 caracteres · 0 min de leitura');
  assert.equal(ex.counts('um dois três'), '3 palavras · 12 caracteres · 1 min de leitura');
  assert.equal(ex.counts(Array(450).fill('x').join(' ')), '450 palavras · 899 caracteres · 3 min de leitura');
  assert.equal(ex.selectionCounts('ab cdef'), '2 palavras · 7 caracteres selecionados');
  assert.deepEqual(ex.parseTags(' #a, b c ,, #d '), ['a', 'b c', 'd']);
  assert.equal(ex.parseTags(Array.from({ length: 15 }, (_, i) => i + 1).join(',')).length, 10);
  assert.equal(ex.all([['A', 'x'], ['B', 'y']]), '# A\n\nx\n\n---\n\n# B\n\ny');
  assert.deepEqual(ex.importText('ideias.md', '# Meu título\n\ncorpo'), { title: 'Meu título', body: 'corpo' });
  assert.deepEqual(ex.importText('ideias.txt', 'só texto'), { title: 'ideias', body: 'só texto' });
});

test('realce por linha é idêntico ao realce do texto inteiro', () => {
  const samples = [
    '# a\n- b **c** `d`\n\n```\nx < y\n```\n> q [e](https://f.g) #t\n| a | b |\n| - | - |\n',
    '', '\n\n', 'só uma linha com <b>html</b> & mais',
  ];
  for (const t of samples) {
    const sp = spans(t);
    assert.equal(lineHtmlList(t.split('\n'), sp).join('\n') + '\n', highlightHtml(t, sp));
    const first = t.split('\n')[0];
    const finds = first.length >= 2 ? [{ start: 0, end: 2 }] : []; // buscas nunca atravessam quebras de linha
    assert.equal(lineHtmlList(t.split('\n'), sp, finds, 0).join('\n') + '\n', highlightHtml(t, sp, finds, 0));
  }
  assert.ok(highlightHtml('a x b', [], [{ start: 2, end: 3 }], 0).includes('<span class="hl-find-cur">x</span>'));
});
