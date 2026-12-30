import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sfntFaceOffsets, readFsType, describeFsType } from './sfnt-os2.mjs';

// 표 하나(OS/2)만 든 sfnt 를 만든다. fsType 은 OS/2 시작에서 8바이트 뒤(OpenType 명세 OS/2 표).
function sfnt(fsType, version = 4, tag = 0x00010000) {
  const os2 = Buffer.alloc(16);
  os2.writeUInt16BE(version, 0);
  os2.writeUInt16BE(fsType, 8);
  const head = Buffer.alloc(12 + 16);
  head.writeUInt32BE(tag, 0);
  head.writeUInt16BE(1, 4);
  head.write('OS/2', 12, 'latin1');
  head.writeUInt32BE(28, 12 + 8); // 오프셋(파일 시작 기준)
  head.writeUInt32BE(16, 12 + 12);
  return Buffer.concat([head, os2]);
}
// sfnt 두 개를 담은 ttcf. 표 오프셋은 파일 시작 기준이므로 둘째 얼굴의 오프셋을 고쳐 쓴다.
function ttc(a, b) {
  const hdr = Buffer.alloc(12 + 8);
  hdr.write('ttcf', 0, 'latin1');
  hdr.writeUInt32BE(0x00010000, 4);
  hdr.writeUInt32BE(2, 8);
  const offA = hdr.length, offB = offA + a.length;
  hdr.writeUInt32BE(offA, 12);
  hdr.writeUInt32BE(offB, 16);
  const A = Buffer.from(a), B = Buffer.from(b);
  A.writeUInt32BE(A.readUInt32BE(20) + offA, 20);
  B.writeUInt32BE(B.readUInt32BE(20) + offB, 20);
  return Buffer.concat([hdr, A, B]);
}

test('sfntFaceOffsets: 단일 sfnt 는 [0], ttcf 는 얼굴마다 오프셋, sfnt 가 아니면 []', () => {
  assert.deepEqual(sfntFaceOffsets(sfnt(0)), [0]);
  assert.deepEqual(sfntFaceOffsets(sfnt(0, 4, 0x4f54544f)), [0]); // 'OTTO'
  assert.deepEqual(sfntFaceOffsets(ttc(sfnt(0), sfnt(8))), [20, 64]);
  assert.deepEqual(sfntFaceOffsets(Buffer.from('%!PS-AdobeFont')), []);
});

test('readFsType: 단일·ttc 얼굴별 값과 OS/2 판, OS/2 가 없으면 null', () => {
  assert.deepEqual(readFsType(sfnt(0x0008, 3)), { raw: 8, version: 3 });
  const t = ttc(sfnt(0x0004, 2), sfnt(0x0102, 4));
  assert.deepEqual(readFsType(t, 0), { raw: 4, version: 2 });
  assert.deepEqual(readFsType(t, 1), { raw: 0x0102, version: 4 });
  const noOs2 = sfnt(0); noOs2.write('cmap', 12, 'latin1');
  assert.equal(readFsType(noOs2), null);
  assert.equal(readFsType(Buffer.alloc(4)), null);
});

test('describeFsType: 사용 권한 갈래와 우리 쓰임(편집한 문서에 넣고 저장)의 허용', () => {
  assert.deepEqual(describeFsType(0, 4), { usage: 'installable', noSubsetting: false, bitmapOnly: false, multipleBits: false, embedForEdit: true });
  assert.equal(describeFsType(8, 4).usage, 'editable');
  assert.equal(describeFsType(8, 4).embedForEdit, true);
  assert.equal(describeFsType(4, 4).usage, 'preview-print');
  assert.equal(describeFsType(4, 4).embedForEdit, false);
  assert.equal(describeFsType(2, 4).usage, 'restricted');
  assert.equal(describeFsType(2, 4).embedForEdit, false);
  // 부분 집합 금지: 우리는 부분 집합으로 넣으므로 허용하지 않는다
  assert.equal(describeFsType(0x0100, 4).noSubsetting, true);
  assert.equal(describeFsType(0x0100, 4).embedForEdit, false);
  // 비트맵만: 윤곽을 넣을 수 없다
  assert.equal(describeFsType(0x0208, 4).embedForEdit, false);
  // 판 0~2 는 여러 비트가 서면 덜 제한적인 것(명세 version differences), 판 3+ 는 규격 위반이라 가장 제한적인 것으로 본다
  assert.equal(describeFsType(0x000c, 2).usage, 'editable');
  assert.equal(describeFsType(0x000c, 2).multipleBits, true);
  assert.equal(describeFsType(0x000c, 4).usage, 'preview-print');
  // 판 0·1 은 4~15 비트를 무시한다
  assert.equal(describeFsType(0x0100, 1).noSubsetting, false);
});
