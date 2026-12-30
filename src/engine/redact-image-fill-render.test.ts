// 채움 값의 뜻을 화면과 같은 해석기(PDF.js)로 확인한다(5단계 B2 과제 4 — 계획 D5).
// 스텐실(/ImageMask)·명시적 /Mask 의 "칠하지 않음"과 /SMask 의 "불투명"이 실제로 그렇게 그려지는지 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fillCells, fillValue } from "../core/redact-image-fill.ts";
import { areaCells } from "../core/redact-image-cells.ts";
import { rawPdf, type RawObj } from "./test-support/raw-pdf.ts";
import { near, rasterPage } from "./test-support/pdfjs-raster.ts";

const LEFT_TWO_COLS = [{ c0: 0, r0: 0, c1: 1, r1: 3 }] as const;
const WHITE = [255, 255, 255] as const;
const RED = [255, 0, 0] as const;
const BLUE = [0, 0, 255] as const;
const latin1 = (b: Uint8Array): string => String.fromCharCode(...b);
/** 4×4 1비트 표본(행 바이트 1) 모두 byte 로 */
const bits4x4 = (byte: number): Uint8Array => new Uint8Array(4).fill(byte);
/** 4×4 파랑 RGB 8비트 */
const blue4x4 = (): string => latin1(new Uint8Array(4 * 4 * 3).map((_, i) => (i % 3 === 2 ? 255 : 0)));

/** 100×100 쪽에 그림 객체 4 를 쪽 전체 크기로 그린다(extra = 더 넣을 객체) */
function pageWithImage(image: RawObj, extra: Readonly<Record<number, RawObj>> = {}, color = ""): Uint8Array {
  const content = `${color} q 100 0 0 100 0 0 cm /Im0 Do Q`;
  return rawPdf({
    1: "<< /Type /Catalog /Pages 2 0 R >>",
    2: "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    3: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 6 0 R >>",
    4: image,
    6: { dict: "", data: content },
    ...extra,
  });
}

/** 왼쪽 절반(25,50)·오른쪽 절반(75,50) 화소 */
async function halves(bytes: Uint8Array): Promise<[readonly number[], readonly number[]]> {
  const r = await rasterPage(bytes);
  return [r.at(25, 50), r.at(75, 50)];
}

for (const decode of [[0, 1], [1, 0]] as const) {
  test(`/ImageMask(Decode [${decode.join(" ")}]) 왼쪽 두 열을 unpainted 로 → 왼쪽 흰색, 오른쪽 빨강`, async () => {
    // 모두 칠함 = 풀린 값 0 → 날값은 Decode [0 1] 이면 0, [1 0] 이면 1
    const s = bits4x4(decode[0] === 0 ? 0x00 : 0xff);
    fillCells(s, 4, 1, 1, LEFT_TWO_COLS, fillValue("stencil", 1, 1, decode, "unpainted"));
    const dict = `/Type /XObject /Subtype /Image /Width 4 /Height 4 /ImageMask true /BitsPerComponent 1 /Decode [${decode.join(" ")}]`;
    const [left, right] = await halves(pageWithImage({ dict, data: latin1(s) }, {}, "1 0 0 rg"));
    assert.ok(near(left, WHITE), `왼쪽 ${left.join(",")}`);
    assert.ok(near(right, RED), `오른쪽 ${right.join(",")}`);
  });
}

test("명시적 /Mask 스트림 왼쪽 두 열을 unpainted 로 → 왼쪽 흰색, 오른쪽 파랑", async () => {
  const m = bits4x4(0x00);
  fillCells(m, 4, 1, 1, LEFT_TWO_COLS, fillValue("stencil", 1, 1, [0, 1], "unpainted"));
  const image = { dict: "/Type /XObject /Subtype /Image /Width 4 /Height 4 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Mask 5 0 R", data: blue4x4() };
  const mask = { dict: "/Type /XObject /Subtype /Image /Width 4 /Height 4 /ImageMask true /BitsPerComponent 1", data: latin1(m) };
  const [left, right] = await halves(pageWithImage(image, { 5: mask }));
  assert.ok(near(left, WHITE), `왼쪽 ${left.join(",")}`);
  assert.ok(near(right, BLUE), `오른쪽 ${right.join(",")}`);
});

test("/SMask(회색 0 = 투명) 왼쪽 두 열을 opaque 로 → 왼쪽 파랑, 오른쪽 흰색", async () => {
  const sm = new Uint8Array(16);
  fillCells(sm, 4, 1, 8, LEFT_TWO_COLS, fillValue("gray", 1, 8, [0, 1], "opaque"));
  const image = { dict: "/Type /XObject /Subtype /Image /Width 4 /Height 4 /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask 5 0 R", data: blue4x4() };
  const smask = { dict: "/Type /XObject /Subtype /Image /Width 4 /Height 4 /ColorSpace /DeviceGray /BitsPerComponent 8", data: latin1(sm) };
  const [left, right] = await halves(pageWithImage(image, { 5: smask }));
  assert.ok(near(left, BLUE), `왼쪽 ${left.join(",")}`);
  assert.ok(near(right, WHITE), `오른쪽 ${right.join(",")}`);
});

// 검토 탐침 2 의 한 경우: 행 방향(표본 첫 행 = 그림 공간 위)이 PDF.js 의 그리기와 맞는지 — 뒤집고 돌린 행렬, 검은 상자 없이 본다
test("뒤집고 90° 돌린 빨강 그림: areaCells 로 고른 칸을 dark 로 채우면 영역 안에 빨강이 없다(영역 밖에는 남는다)", async () => {
  const W = 5, H = 7;
  // u → 사용자 +y(80pt), v → 사용자 +x(60pt): 그림은 x 70~130, y 60~140, 행렬식 음수(뒤집힘)
  const m = [0, 80, 60, 0, 70, 60] as const;
  const area = [100, 110, 125, 135] as const;
  const s = new Uint8Array(W * H * 3).map((_, i) => (i % 3 === 0 ? 255 : 0));
  const cells = areaCells(m, W, H, area);
  assert.ok(cells !== null && cells !== "degenerate");
  fillCells(s, W, 3, 8, [cells], fillValue("rgb", 3, 8, [0, 1, 0, 1, 0, 1], "dark"));
  const bytes = rawPdf({
    1: "<< /Type /Catalog /Pages 2 0 R >>",
    2: "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    3: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>",
    4: { dict: `/Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8`, data: latin1(s) },
    5: { dict: "", data: `q ${m.join(" ")} cm /Im0 Do Q` },
  });
  const scale = 3;
  const r = await rasterPage(bytes, 1, scale);
  let redInside = 0, redOutside = 0, inside = 0;
  for (let py = 0; py < r.height; py++) {
    for (let px = 0; px < r.width; px++) {
      const x = (px + 0.5) / scale, y = 200 - (py + 0.5) / scale;
      const i = (py * r.width + px) * 4;
      const red = r.data[i]! > 160 && r.data[i + 1]! < 60 && r.data[i + 2]! < 60;
      // 영역 가장자리 1화소 안쪽만 센다(경계 화소의 앤티에일리어싱 제외)
      const isInside = x > area[0] + 1 / scale && x < area[2] - 1 / scale && y > area[1] + 1 / scale && y < area[3] - 1 / scale;
      if (isInside) { inside++; if (red) redInside++; } else if (red) redOutside++;
    }
  }
  assert.ok(inside > 0);
  assert.equal(redInside, 0);
  assert.ok(redOutside > 0, "대조: 영역 밖에는 빨강이 그려져야 한다");
});
