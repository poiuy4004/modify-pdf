import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { makePattern, searchFile, runPositiveControls, scanPdfBytes, unicodeForms, countSub, contentOps, shownBytes } from './residue-search.mjs';
import { parseContent } from './content-stream.mjs';

test('양성 대조: 모든 갈래(압축 안 한/Flate/객체 스트림/스트림 밖) x 표기에서 찾는다', () => {
  const rows = runPositiveControls();
  assert.ok(rows.length >= 40);
  for (const r of rows) assert.ok(r.ok, `${r.variant}/${r.form}/${r.pattern}: ${r.where} 적중 ${r.hits}`);
});

test('TJ 로 쪼개진 코드열도 논리 검색이 찾는다', () => {
  const { ops } = contentOps(Buffer.from('BT /F1 12 Tf [<0102> -5 <03>] TJ ET'));
  assert.deepEqual([...shownBytes(ops)], [1, 2, 3]);
  assert.equal(countSub(shownBytes(ops), Buffer.from([1, 2, 3])), 1);
});

test('유니코드 표현 네 가지를 만든다', () => {
  const u = unicodeForms('가');
  assert.deepEqual([...u.utf8], [0xea, 0xb0, 0x80]);
  assert.deepEqual([...u.utf16be], [0xac, 0x00]);
  assert.equal(u.utf16beHexLower.toString(), 'ac00');
  assert.equal(u.utf16beHexUpper.toString(), 'AC00');
});

const pdfWith = (streamsDict, data, extra = '') =>
  Buffer.concat([Buffer.from(`%PDF-1.7\n1 0 obj\n<< ${streamsDict} /Length ${data.length} >>\nstream\n`), data, Buffer.from(`\nendstream\nendobj\n${extra}`)]);

test('Flate 가 아닌 필터가 걸린 스트림은 풀지 못한 것으로 보고한다', () => {
  const rep = searchFile(pdfWith('/Filter /LZWDecode', Buffer.from('abc')), makePattern([1, 2, 3]));
  assert.equal(rep.undecodable.length, 1);
  assert.deepEqual(rep.undecodable[0].filters, ['LZWDecode']);
  assert.equal(rep.undecodable[0].objNum, 1);
});

test('BT 를 담았지만 내용 스트림으로 해석되지 않는 스트림을 보고한다', () => {
  // BT 가 문자열 안에만 있어 파서가 BT 명령으로 보지 못한다
  const rep = searchFile(pdfWith('', Buffer.from('(BT) Tj')), makePattern([1, 2, 3]));
  assert.equal(rep.btUnparsed.length, 1);
  assert.equal(rep.btUnparsed[0].objNum, 1);
});

test('폰트 프로그램 스트림만 판정 제외 대상으로 나눈다', () => {
  const font = pdfWith('', Buffer.from([9, 1, 2, 3, 9]), '2 0 obj\n<< /Type /FontDescriptor /FontFile2 1 0 R >>\nendobj\n');
  const rep = searchFile(font, makePattern([1, 2, 3]));
  assert.equal(rep.nonContent.fontPrograms.length, 1);
  assert.equal(rep.nonContent.fontPrograms[0].objNum, 1);
  assert.equal(rep.nonContent.matches.length, 0);
  const notFont = searchFile(pdfWith('', Buffer.from([9, 1, 2, 3, 9])), makePattern([1, 2, 3]));
  assert.equal(notFont.nonContent.matches.length, 1);
});

test('객체 스트림 안의 FontDescriptor 가 가리키는 스트림도 폰트 프로그램으로 본다', () => {
  const inner = Buffer.from('3 0 << /FontFile3 1 0 R >>');
  const objstm = `\n2 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode /Length ${deflateSync(inner).length} >>\nstream\n`;
  const file = Buffer.concat([pdfWith('', Buffer.from([1, 2, 3])), Buffer.from(objstm), deflateSync(inner), Buffer.from('\nendstream\nendobj\n')]);
  assert.equal(scanPdfBytes(file).fontNums.join(), '1');
});
