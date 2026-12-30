// 그림 받기 전 구조 검사(draw-images.ts jpegWhole) — 재검토 M3: 표지 구간을 길이 필드로 걸어 본 그림의 SOS·EOI 를 찾는다.
// EXIF 썸네일(APP1 안의 온전한 JPEG)에 든 FF DA·FF D9 에 속아 잘린 본 그림을 받으면 저장본에 회색·흰 그림이 들어간다.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ImagePayload } from "./draw-images.ts";
import { isEngineError } from "./errors.ts";
import { near, rasterPage } from "./test-support/pdfjs-raster.ts";
import { BLUE, RED, image, jpegOf, noAssets, pagesBytes, writeOne } from "./test-support/object-docs.ts";
import { PROGRESSIVE_JPEG, PROGRESSIVE_RESTART_JPEG } from "./test-support/jpeg-fixtures.ts";

const code = (c: string) => (e: unknown) => isEngineError(e) && e.code === c;
const cat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const jpeg = (bytes: Uint8Array): ImagePayload => ({ format: "jpeg", bytes, width: 16, height: 16 });
const put = async (p: ImagePayload) => writeOne(await pagesBytes([""]), [image("x")], { ...noAssets, images: new Map([["x", p]]) });

/** SOI 바로 뒤에 APP1(Exif + 온전한 JPEG 썸네일)을 넣는다 */
function withThumbnail(main: Uint8Array, thumb: Uint8Array): Uint8Array {
  const data = cat(Uint8Array.from("Exif\0\0", (c) => c.charCodeAt(0)), thumb);
  const app1 = cat(Uint8Array.of(0xff, 0xe1, (data.length + 2) >> 8, (data.length + 2) & 0xff), data);
  return cat(main.subarray(0, 2), app1, main.subarray(2));
}

/**
 * 첫 SOS 표지 앞과 끝 EOI 앞에 채움 바이트 FF 를 하나씩 더 넣는다(규격 B.1.1.2 — 표지 앞의 FF 는 몇 개든 된다). SOF 앞에는 넣지 않는다:
 * pdf-lib 의 JPEG 머리 읽기(설치본 JpegEmbedder)가 SOF 까지 표지를 2바이트씩 읽어 채움 바이트를 모르므로 우리 검사와 무관하게 거절한다.
 */
function withFillBytes(b: Uint8Array): Uint8Array {
  let sos = 2;
  while (!(b[sos] === 0xff && b[sos + 1] === 0xda)) sos++;
  return cat(b.subarray(0, sos), Uint8Array.of(0xff), b.subarray(sos, b.length - 2), Uint8Array.of(0xff), b.subarray(b.length - 2));
}

test("M3: 썸네일이 온전해도 본 그림이 잘린 JPEG → object-unwritable", async () => {
  const main = jpegOf("#ff0000", 16, 16).bytes, thumb = jpegOf("#0000ff", 8, 8).bytes;
  for (const cut of [2, 4, 200]) {
    const bytes = withThumbnail(main, thumb).subarray(0, withThumbnail(main, thumb).length - cut);
    await assert.rejects(put(jpeg(bytes)), code("object-unwritable"), `끝 ${cut}바이트 자름`);
  }
  // 썸네일 안에서 잘림(APP1 길이가 파일 끝을 넘음)
  await assert.rejects(put(jpeg(withThumbnail(main, thumb).subarray(0, 40))), code("object-unwritable"));
});

test("M3: 정상 JPEG 변형은 받는다 — 썸네일·끝 쓰레기·EOI 뒤 여분·프로그레시브(SOS 여럿)·RSTn·채움 바이트 FF FF", async () => {
  const base = jpegOf("#ff0000", 16, 16).bytes, thumb = jpegOf("#0000ff", 8, 8).bytes;
  const garbage = Uint8Array.from({ length: 300 }, (_, i) => (i * 37) & 0xff);
  const cases: [string, Uint8Array][] = [
    ["기준선", base],
    ["EXIF 썸네일", withThumbnail(base, thumb)],
    ["끝 쓰레기(FF D9·FF DA 섞임)", cat(base, garbage, Uint8Array.of(0xff, 0xda, 0xff, 0xd9))],
    ["프로그레시브", PROGRESSIVE_JPEG],
    ["프로그레시브 + RSTn", PROGRESSIVE_RESTART_JPEG],
    ["채움 바이트", withFillBytes(base)],
    ["채움 바이트 + 프로그레시브 + RSTn", withFillBytes(PROGRESSIVE_RESTART_JPEG)],
  ];
  for (const [label, bytes] of cases) await assert.doesNotReject(put(jpeg(bytes)), label);
});

test("M3: 프로그레시브 + RSTn JPEG 는 받아 제대로 그린다(왼쪽 빨강·오른쪽 파랑)", async () => {
  const { bytes } = await put(jpeg(PROGRESSIVE_RESTART_JPEG));
  const r = await rasterPage(bytes);
  // 그림 40×40 이 (100,100) 가운데 — 왼쪽 절반 빨강, 오른쪽 절반 파랑(가장자리 번짐을 피해 안쪽을 본다)
  assert.ok(near(r.at(88, 100), RED, 40), String(r.at(88, 100)));
  assert.ok(near(r.at(112, 100), BLUE, 40), String(r.at(112, 100)));
});
