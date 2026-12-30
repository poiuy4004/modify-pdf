import { test } from "node:test";
import assert from "node:assert/strict";
import { jpxHeader } from "./image-headers.ts";
import { JPX_GRAY_16PX } from "./test-support/image-codec-fixtures.ts";

/** 성분 하나짜리 주 머리 + 타일 파트 하나(타일 머리에 COD 하나)의 최소 코드스트림. mainT·tileT = 웨이블릿 변환(1 = 5/3, 0 = 9/7) */
function codestream(mainT: number, tileT: number | null): Uint8Array {
  const siz = [0xff, 0x51, 0, 41, 0, 0, ...Array(32).fill(0), 0, 1, 7, 1, 1];
  const cod = (t: number): number[] => [0xff, 0x52, 0, 12, 0, 0, 0, 1, 0, 1, 4, 4, 0, t];
  const tileHead = tileT === null ? [] : cod(tileT);
  const body = [0xff, 0x93, 0xab];
  const psot = 12 + tileHead.length + body.length;
  const sot = [0xff, 0x90, 0, 10, 0, 0, 0, 0, 0, psot, 0, 1];
  return Uint8Array.from([0xff, 0x4f, ...siz, ...cod(mainT), ...sot, ...tileHead, ...body, 0xff, 0xd9]);
}

test("JPX 손실 판정: 주 머리 5/3 이고 타일 머리 COD 가 9/7 이면 손실", () => {
  assert.deepEqual(jpxHeader(codestream(1, null)), { depths: [8], lossy: false });
  assert.deepEqual(jpxHeader(codestream(1, 0)), { depths: [8], lossy: true });
  assert.deepEqual(jpxHeader(codestream(0, null)), { depths: [8], lossy: true });
});

test("JPX 픽스처(가역 5/3, 8비트)는 무손실", () => {
  assert.deepEqual(jpxHeader(JPX_GRAY_16PX), { depths: [8], lossy: false });
});
