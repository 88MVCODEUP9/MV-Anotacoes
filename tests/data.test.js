import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { compileQuery, noteTags, snippet } from '../js/domain/search.js';
import * as st from '../js/domain/stats.js';
import { readZip, writeZip } from '../js/domain/zip.js';
import { makeBackup, parseBackup, normalizeNote } from '../js/domain/exporter.js';
import { fromTemplate } from '../js/domain/templates.js';

const N = (o) => normalizeNote({ id: Math.random().toString(36), created: 1, updated: 1, ...o });

test('busca com operadores', () => {
  const a = N({ title: 'Ação rápida', body: '- [ ] comprar pão\n#casa', tags: ['trabalho/ideias'], pinned: true, updated: new Date(2026, 5, 10).getTime() });
  const b = N({ title: 'Receita', body: 'farinha https://x.com\n```\ncode\n```', archived: true, updated: new Date(2026, 0, 2).getTime() });
  const q = (s) => [a, b].filter(compileQuery(s)).map((n) => n.title);
  assert.deepEqual(q(''), ['Ação rápida', 'Receita']);
  assert.deepEqual(q('acao'), ['Ação rápida']);
  assert.deepEqual(q('tag:trabalho'), ['Ação rápida']);
  assert.deepEqual(q('#casa'), ['Ação rápida']);
  assert.deepEqual(q('is:arquivada'), ['Receita']);
  assert.deepEqual(q('is:pinned has:open'), ['Ação rápida']);
  assert.deepEqual(q('has:code'), ['Receita']);
  assert.deepEqual(q('-farinha'), ['Ação rápida']);
  assert.deepEqual(q('"comprar pão"'), ['Ação rápida']);
  assert.deepEqual(q('after:2026-03-01'), ['Ação rápida']);
  assert.deepEqual(q('before:2026-03-01'), ['Receita']);
  assert.deepEqual(noteTags(a).sort(), ['casa', 'trabalho/ideias']);
  assert.ok(snippet(b, 'farinha').includes('farinha'));
});

test('estatísticas, árvore de etiquetas e links', () => {
  const day = (d) => new Date(2026, 6, d, 10).getTime();
  const notes = [
    N({ title: 'A', body: '[[B]] #x/y', created: day(1), updated: day(1) }),
    N({ title: 'B', body: '- [x] a\n- [ ] b', tags: ['x'], created: day(2), updated: day(2) }),
    N({ title: 'C', created: day(3), updated: day(3), trashed: day(4) }),
  ];
  const tree = st.tagTree(notes);
  assert.equal(tree[0].name, 'x'); assert.equal(tree[0].count, 2); assert.equal(tree[0].list[0].path, 'x/y');
  const act = st.activityByDay(notes);
  assert.equal(act.get('2026-07-01'), 1);
  assert.equal(st.streak(act, day(3)), 3);
  assert.equal(st.monthGrid(2026, 6).length, 6);
  const o = st.overview(notes);
  assert.equal(o.notes, 2); assert.equal(o.tasks, 2); assert.equal(o.done, 1); assert.equal(o.trashed, 1);
  assert.deepEqual(st.backlinks(notes, notes[1]).map((n) => n.title), ['A']);
  assert.equal(st.outgoing(notes, notes[0])[0].note.title, 'B');
  assert.equal(st.notesPerMonth(notes, 3, day(15)).at(-1).count, 3);
});

test('ZIP: ida e volta (sem compressão e com deflate)', async () => {
  const files = [{ name: 'a/ç.md', data: '# oi' }, { name: 'b.bin', data: new Uint8Array([1, 2, 3]) }];
  for (const opts of [{}, { deflate: (d) => zlib.deflateRawSync(d) }]) {
    const blob = writeZip(files, opts);
    const entries = readZip(new Uint8Array(await blob.arrayBuffer()));
    assert.deepEqual(entries.map((e) => e.name), ['a/ç.md', 'b.bin']);
    assert.equal(await entries[0].text(), '# oi');
    assert.deepEqual([...await entries[1].bytes()], [1, 2, 3]);
  }
  const bad = new Uint8Array(await writeZip([{ name: '../x', data: 'x' }]).arrayBuffer());
  assert.throws(() => readZip(new Uint8Array(0)));
  assert.throws(() => readZip(bad), /inseguro/);
});

test('backup completo com anexos', async () => {
  const notes = [N({ title: 'T', body: 'b', tags: ['a'] })];
  const att = { id: 'x1', name: 'f.png', type: 'image/png', size: 3, created: 5, blob: new Blob([new Uint8Array([9, 8, 7])]) };
  const json = await makeBackup(notes, [att]);
  const back = parseBackup(json);
  assert.equal(back.notes[0].title, 'T');
  assert.deepEqual([...new Uint8Array(await back.attachments[0].blob.arrayBuffer())], [9, 8, 7]);
  assert.throws(() => parseBackup('{"x":1}'));
  assert.equal(parseBackup('[{"title":"só","tags":"a, b"}]').notes[0].tags.length, 2);
});

test('modelos', () => {
  const t = fromTemplate('daily', new Date(2026, 11, 5));
  assert.equal(t.title, 'Diário 2026-12-05');
  assert.ok(t.body.includes('sábado, 5 de dezembro de 2026'));
});
