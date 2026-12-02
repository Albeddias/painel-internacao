const { test } = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const PainelCore = require('../painel-core.js');

const TODAY = '2026-12-02';

// Lê o zip "stored" que o core gera: { nome: { text, crcOk } }.
function unzip(bytes) {
  const buf = Buffer.from(bytes);
  const out = {};
  let pos = 0;
  while (buf.readUInt32LE(pos) === 0x04034b50) {
    assert.strictEqual(buf.readUInt16LE(pos + 8), 0, 'sem compressão');
    const crc = buf.readUInt32LE(pos + 14);
    const size = buf.readUInt32LE(pos + 18);
    const nameLen = buf.readUInt16LE(pos + 26);
    const name = buf.toString('utf8', pos + 30, pos + 30 + nameLen);
    const data = buf.subarray(pos + 30 + nameLen, pos + 30 + nameLen + size);
    out[name] = { text: data.toString('utf8'), crcOk: zlib.crc32(data) === crc };
    pos += 30 + nameLen + size;
  }
  // diretório central e fim do zip apontam para o lugar certo
  const eocd = buf.length - 22;
  assert.strictEqual(buf.readUInt32LE(eocd), 0x06054b50);
  assert.strictEqual(buf.readUInt16LE(eocd + 10), Object.keys(out).length);
  assert.strictEqual(buf.readUInt32LE(eocd + 16), pos);
  return out;
}

function estado() {
  return { beds: [
    { bedNumber: '1012-B', patientName: 'Bruna Costa', age: 70, admitDate: '2026-11-30', alergias: 'Dipirona',
      problems: [{ descricao: 'PAC', status: 'ativo' }, { descricao: 'DM2', status: 'cronico' }, { descricao: 'ITU', status: 'resolvido' }],
      condutas: [{ text: 'Colher hemoculturas', done: false }, { text: 'TC de tórax hoje', done: true }, { text: '  ', done: false }] },
    { bedNumber: '1010', patientName: 'Ana Lima', age: '', admitDate: '', problems: [], condutas: [] },
    { bedNumber: '1020', patientName: 'Arquivada', isArchived: true },
    { bedNumber: '1030', patientName: '' },
    { bedNumber: '1040', patientName: 'Externo', externalDoctor: { active: true, name: 'Dr X' } },
  ] };
}

test('passagemEnfermagem: leitos ativos, ocupados e próprios, em ordem de leito', () => {
  const itens = PainelCore.passagemEnfermagem(estado(), TODAY);
  assert.deepStrictEqual(itens.map((i) => i.leito), ['1010', '1012-B']);
});

test('passagemEnfermagem: só problemas ativos; todas as condutas com texto', () => {
  const b = PainelCore.passagemEnfermagem(estado(), TODAY)[1];
  assert.strictEqual(b.paciente, 'Bruna Costa');
  assert.strictEqual(b.detalhes, '70 anos, D3 de internação');
  assert.strictEqual(b.alergia, 'Dipirona');
  assert.deepStrictEqual(b.problemas, ['PAC']);
  assert.deepStrictEqual(b.condutas, ['Colher hemoculturas', 'TC de tórax hoje']);
  const a = PainelCore.passagemEnfermagem(estado(), TODAY)[0];
  assert.strictEqual(a.detalhes, '');
  assert.strictEqual(a.alergia, '');
});

test('buildPassagemDocx: zip válido com as partes do Word e o conteúdo escapado', () => {
  const itens = PainelCore.passagemEnfermagem(estado(), TODAY);
  itens[0].condutas.push('K < 3,5 & Mg > 2');
  const files = unzip(PainelCore.buildPassagemDocx(itens, '02/12/2026'));
  assert.deepStrictEqual(Object.keys(files).sort(),
    ['[Content_Types].xml', '_rels/.rels', 'word/_rels/document.xml.rels', 'word/document.xml', 'word/styles.xml']);
  Object.values(files).forEach((f) => assert.ok(f.crcOk, 'crc32 confere'));
  const doc = files['word/document.xml'].text;
  assert.match(doc, /Passagem de plantão — Enfermagem — 02\/12\/2026/);
  assert.match(doc, /Observações/);
  assert.match(doc, /Bruna Costa/);
  assert.match(doc, /Alergia: Dipirona/);
  assert.match(doc, /• Colher hemoculturas/);
  assert.match(doc, /K &lt; 3,5 &amp; Mg &gt; 2/);
  assert.doesNotMatch(doc, /DM2|ITU/);
  assert.match(doc, /w:orient="landscape"/);
});

test('crc32: confere com o zlib', () => {
  const b = new TextEncoder().encode('Passagem ção');
  assert.strictEqual(PainelCore.crc32(b), zlib.crc32(b));
});
