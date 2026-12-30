// stream-length 단위 테스트. 실행: node --test spike/lib/stream-length.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from '@cantoo/pdf-lib';
import { checkStreamLengths } from './stream-length.mjs';

const enc = (s) => new Uint8Array(Buffer.from(s, 'latin1'));

test('적힌 /Length 가 맞으면 어긋남 없음(직접 값·간접 참조 모두)', () => {
  const pdf = '%PDF-1.7\n1 0 obj\n<</Length 5>>\nstream\nhello\nendstream\nendobj\n2 0 obj\n<</Length 3 0 R>>\nstream\r\nabcdef\r\nendstream\nendobj\n3 0 obj\n6\nendobj\n';
  const r = checkStreamLengths(enc(pdf));
  assert.equal(r.streams, 2);
  assert.deepEqual(r.mismatches, []);
});

test('적힌 /Length 가 실제보다 짧거나 길면 객체 번호와 두 값을 알린다', () => {
  const pdf = '%PDF-1.7\n9 0 obj\n<</Length 3/Filter/FlateDecode>>\nstream\nhello\nendstream\nendobj\n10 0 obj\n<</Length 4 0 R>>\nstream\nab\nendstream\nendobj\n4 0 obj\n7\nendobj\n';
  const r = checkStreamLengths(enc(pdf));
  assert.equal(r.streams, 2);
  assert.deepEqual(r.mismatches, [{ obj: 9, declared: 3, toEndstream: 5 }, { obj: 10, declared: 7, toEndstream: 2 }]);
});

test('"endstream" 의 stream 은 스트림 시작으로 세지 않는다', () => {
  const pdf = '%PDF-1.7\n1 0 obj\n<</Length 2>>\nstream\nab\nendstream\nendobj\n';
  assert.equal(checkStreamLengths(enc(pdf)).streams, 1);
});

test('pdf-lib 가 만든 AES-256 문서는 어긋남이 없다', async () => {
  const d = await PDFDocument.create();
  d.addPage().drawText('hello');
  d.encrypt({ userPassword: 'u', ownerPassword: 'o' });
  const r = checkStreamLengths(await d.save({ useObjectStreams: false }));
  assert.ok(r.streams >= 1);
  assert.deepEqual(r.mismatches, []);
});
