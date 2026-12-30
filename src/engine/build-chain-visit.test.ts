// 엔진 재검토 r4 Minor 1: 이름 찾기 사슬의 방문 열쇠(VisitLog — 스트림·사슬·글꼴)가 사슬을 담는지 지킨다.
// 같은 양식 F 를 두 남긴 쪽이 서로 다른 부모 자원으로 부른다(쪽 A: 이름 X = 그림1, 쪽 B: X = 그림2). F 는 X 를 자기 자원에서 찾지 못해
// 부른 쪽 자원으로 되짚는다. 방문 열쇠에 사슬이 없으면 두 번째 부름을 건너뛰어 쪽 B 의 그림2 가 "안 쓰임"으로 지워진다(변이 M4).
import { test } from "node:test";
import assert from "node:assert/strict";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { renderPage } from "./test-support/build-check.ts";
import { pdfjsDeepOps } from "./test-support/pdfjs-view.ts";
import { keepPages } from "./test-support/build7.ts";
import { rawPdf } from "./test-support/raw-pdf.ts";

const hex = (b: Uint8Array): string => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const img = (seed: number): Uint8Array => Uint8Array.from({ length: 48 }, (_, k) => (k * seed + 101) & 0xff);
const imgObj = (seed: number): { dict: string; data: string } =>
  ({ dict: "/Type /XObject /Subtype /Image /Width 4 /Height 4 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /ASCIIHexDecode", data: `${hex(img(seed))}>` });
const DRAW = (n: string): string => `q 100 0 0 100 20 20 cm /${n} Do Q`;

/** 1 카탈로그, 2 쪽 묶음, 3 쪽A·4 쪽B(남김), 5 쪽C(지움 — 비밀 그림), 6 그림1, 7 그림2, 8 비밀, 9 양식 F(자원 formRes), 10~12 내용 */
const chainDoc = (formRes: string): Uint8Array => rawPdf({
  1: "<< /Type /Catalog /Pages 2 0 R >>",
  2: "<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>",
  3: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /XObject << /F 9 0 R /X 6 0 R >> >> /Contents 10 0 R >>",
  4: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /XObject << /F 9 0 R /X 7 0 R >> >> /Contents 11 0 R >>",
  5: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /XObject << /S 8 0 R /X1 6 0 R /X2 7 0 R >> >> /Contents 12 0 R >>",
  6: imgObj(29), 7: imgObj(31), 8: imgObj(13),
  9: { dict: `/Type /XObject /Subtype /Form /BBox [0 0 200 200] ${formRes}`, data: DRAW("X") },
  10: { dict: "", data: "/F Do" }, 11: { dict: "", data: "/F Do" }, 12: { dict: "", data: DRAW("S") + DRAW("X1") + DRAW("X2") },
});

for (const [label, formRes] of [["자원 없음(물려받음)", ""], ["자원에 X 없음(부분)", "/Resources << /ProcSet [/PDF] >>"]] as const) {
  test(`이름 사슬: 같은 양식을 두 부모 사슬에서 부름 — ${label}. 두 남긴 쪽 화소가 같고 지운 쪽 비밀 그림은 없다`, async () => {
    const src = chainDoc(formRes);
    const out = await keepPages(src, [0, 1]);
    for (const p of [1, 2]) assert.ok(renderPage(src, p).equals(renderPage(out.bytes, p)), `poppler 쪽 ${p}`);
    for (const p of [1, 2]) assert.deepEqual(await pdfjsDeepOps(out.bytes, p), await pdfjsDeepOps(src, p), `PDF.js 쪽 ${p}`);
    assert.equal(await appearsAnywhere(out.bytes, img(31)), true); // 쪽 B 의 그림2
    assert.equal(await appearsAnywhere(out.bytes, img(13)), false);
  });
}
