// Cria arquivos de exemplo para os testes de importação (Memos .zip, Markdown .zip, backup .json, .md).
import fs from 'node:fs';
import os from 'node:os';
import zlib from 'node:zlib';
import { writeZip } from '../../js/domain/zip.js';

const TMP = os.tmpdir();
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const zipDeflate = async (files) => Buffer.from(await writeZip(files, { deflate: (d) => zlib.deflateRawSync(d) }).arrayBuffer());

fs.writeFileSync(`${TMP}/memos-export.zip`, await zipDeflate([
  { name: 'manifest.json', data: JSON.stringify({ format: 'memos-export', version: '1.0' }) },
  { name: 'memos/abc.json', data: JSON.stringify({ name: 'memos/abc', uid: 'abc', state: 'ARCHIVED', createTime: '2026-03-01T10:00:00Z', updateTime: '2026-03-02T10:00:00Z', pinned: true, tags: ['trabalho'], attachments: [{ filename: 'foto.png', path: 'attachments/foto.png' }], contentPath: 'memos/abc.md' }) },
  { name: 'memos/abc.md', data: '# Nota do Memos\n\nConteúdo #trabalho vindo do Memos' },
  { name: 'attachments/foto.png', data: new Uint8Array(PNG) },
]));
fs.writeFileSync(`${TMP}/md-export.zip`, await zipDeflate([
  { name: 'Pasta/Receita.md', data: '# Receita de bolo\n\n![bolo](img/bolo.png)\n\nMisture tudo.' },
  { name: 'Pasta/img/bolo.png', data: new Uint8Array(PNG) },
]));
fs.writeFileSync(`${TMP}/solta.md`, '# Nota solta\n\ncorpo da nota solta');
fs.writeFileSync(`${TMP}/backup.json`, JSON.stringify({ format: 'mv-anotacoes-backup', version: 2, notes: [{ id: 'b1', title: 'Do backup', body: 'texto do backup', tags: ['bk'], created: 1700000000000, updated: 1700000000000 }], attachments: [] }));
console.log('fixtures criadas em', TMP);
