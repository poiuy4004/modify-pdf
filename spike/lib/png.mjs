// 패키지 없이 PNG(8비트 RGB)를 쓴다. 압축은 Node 내장 zlib.deflateSync, CRC 는 zlib.crc32
// (이 Node v26.7.0 에서 zlib.crc32("IEND") = 0xAE426082 로 PNG 표준 값과 같음을 실행해 확인).
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td) >>> 0);
  return Buffer.concat([len, td, crc]);
}

// rgb: Uint8Array(width*height*3)
export function encodePngRgb(width, height, rgb) {
  if (rgb.length !== width * height * 3) throw new Error(`RGB 길이 불일치 ${rgb.length} != ${width}x${height}x3`);
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0; // 필터 없음
    Buffer.from(rgb.buffer, rgb.byteOffset + y * width * 3, width * 3).copy(raw, y * (width * 3 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; // 8비트, RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function writePngRgb(path, width, height, rgb) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, encodePngRgb(width, height, rgb));
}
