import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync, crc32 } from 'node:zlib';
import { encodePngRgb } from './png.mjs';

test('PNG: 서명·IHDR·CRC·화소가 맞다', () => {
  const rgb = new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 10, 20, 30]);
  const png = encodePngRgb(2, 2, rgb);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  // 조각을 차례로 읽으며 CRC 를 확인한다
  let pos = 8;
  const chunks = {};
  while (pos < png.length) {
    const len = png.readUInt32BE(pos);
    const type = png.toString('latin1', pos + 4, pos + 8);
    const data = png.subarray(pos + 8, pos + 8 + len);
    assert.equal(png.readUInt32BE(pos + 8 + len), crc32(png.subarray(pos + 4, pos + 8 + len)) >>> 0, `${type} CRC`);
    chunks[type] = data;
    pos += 12 + len;
  }
  assert.equal(chunks.IHDR.readUInt32BE(0), 2);
  assert.equal(chunks.IHDR.readUInt32BE(4), 2);
  assert.equal(chunks.IHDR[9], 2); // RGB
  const raw = inflateSync(chunks.IDAT);
  assert.deepEqual([...raw], [0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 10, 20, 30]);
  assert.ok('IEND' in chunks);
});

test('PNG: 길이가 틀리면 오류', () => {
  assert.throws(() => encodePngRgb(2, 2, new Uint8Array(5)), /길이/);
});
