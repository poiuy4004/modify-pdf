// 형제 q/Q 블록 줄의 서식을 PDF.js 로 그려 본다(4단계 B 과제 12a — 조정자 판정 (가)): 굵게의 획이 CTM 이 다른 블록 사이에 고른지(글자 대비 잉크),
// 색은 줄 글자만 바뀌고 줄 밖 화소는 그대로인지. 글꼴은 보유 글꼴(public/fonts/ 의 본고딕 보통)을 부분 글꼴로 내장한다(내려받지 않는다).
// 문서는 표본의 Quartz 꼴(글 조각마다 `q a 0 0 a x y cm BT s 0 0 s 0 0 Tm /F 1 Tf … ET Q`)을 손으로 줄여 만든다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import fontkit from "@cantoo/fontkit";
import { relayoutLine } from "./line-apply.ts";
import { applyLineFormats } from "./line-format-apply.ts";
import { readPageContent, writePageContent } from "./page-content.ts";
import { modelOf } from "./test-support/line-docs.ts";
import { fontBytes } from "./test-support/fonts.ts";
import { diffPixels, rasterPage, type Raster } from "./test-support/pdfjs-raster.ts";
import type { LineFormat } from "../core/line-format.ts";
import type { Patch } from "./line-patch.ts";
import { boldWidth } from "./line-format-bold.ts";

const SCALE = 4;

/** 한 줄 두 조각("HH" — 보이는 크기 20): 앞 조각은 CTM 0.25·Tm 80, 뒤 조각은 기본 CTM 0.5·Tm 40(back 으로 바꾼다). 아래 줄(y 650)은 서식을 걸지 않는다 */
async function quartzDoc(back = { cm: "0.5 0 0 0.5", tm: "40 0 0 40" }, bold?: { front: number; back: number }): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const page = pdf.addPage([612, 792]);
  const font = await pdf.embedFont(fontBytes("sans-400"), { subset: true });
  const name = page.node.newFontDictionary(font.name, font.ref).asString();
  const hh = font.encodeText("HH").toString();
  const stroke = (w: number | undefined) => (w === undefined ? "" : `0 G ${w} w 1 j [] 0 d 2 Tr `);
  const piece = (cm: string, x: number, y: number, tm: string, w?: number) => `q ${cm} ${x} ${y} cm ${stroke(w)}BT ${tm} 0 0 Tm ${name} 1 Tf ${hh} Tj ET Q`;
  const content = `${piece("0.25 0 0 0.25", 100, 700, "80 0 0 80", bold?.front)} ${piece(back.cm, 140, 700, back.tm, bold?.back)} ${piece("1 0 0 1", 100, 650, "20 0 0 20")}`;
  page.node.set(PDFName.of("Contents"), pdf.context.register(pdf.context.stream(content)));
  return pdf.save({ useObjectStreams: false });
}

/** 원본에 서식을 걸어 저장한 바이트. change 는 패치를 고치는 변이(대조용) */
async function formatted(base: Uint8Array, format: LineFormat, change: (p: Patch[]) => Patch[] = (p) => p): Promise<Uint8Array> {
  const doc = await PDFDocument.load(base, { updateMetadata: false });
  const m = await modelOf(doc);
  const line = m.lines.findIndex((l) => Math.abs(m.read.glyphs[l.first]!.y - 700) < 0.01);
  const r = applyLineFormats(m, [{ line, print: m.lines[line]!.print, text: m.lines[line]!.text, format }], relayoutLine);
  assert.ok(r.outcomes[0]!.ok, JSON.stringify(r.outcomes));
  const leaf = doc.getPage(0).node;
  writePageContent(doc.context, leaf, readPageContent(doc.context, leaf)!, change([...r.patches]));
  return doc.save({ useObjectStreams: false });
}

/** PDF 상자 [x0, y0, x1, y1] 안 잉크 화소(밝기 합 < 3·128) */
function ink(r: Raster, [x0, y0, x1, y1]: readonly number[]): number {
  const [a, b] = r.pixelOf(x0!, y1!), [c, d] = r.pixelOf(x1!, y0!);
  let n = 0;
  for (let py = b; py < d; py++) for (let px = a; px < c; px++) {
    const i = (py * r.width + px) * 4;
    if (r.data[i]! + r.data[i + 1]! + r.data[i + 2]! < 3 * 128) n++;
  }
  return n;
}
const FRONT = [96, 694, 136, 722], BACK = [136, 694, 176, 722];

test("PDF.js: 형제 블록 굵게의 획은 CTM 이 다른 두 블록에서 글자 대비 고르다(w 를 CTM 배율까지 넣어 셈하면 어긋난다)", async () => {
  const base = await quartzDoc();
  const plain = await rasterPage(base, 1, SCALE);
  assert.ok(Math.abs(ink(plain, FRONT) / ink(plain, BACK) - 1) < 0.02, "원본은 두 조각이 같은 모양");
  const bold = await rasterPage(await formatted(base, { bold: true }), 1, SCALE);
  const front = ink(bold, FRONT), back = ink(bold, BACK);
  assert.ok(front > ink(plain, FRONT) * 1.05, `굵게가 잉크를 늘린다: ${front} / ${ink(plain, FRONT)}`);
  assert.ok(Math.abs(front / back - 1) < 0.02, `블록 사이 고름: ${front} / ${back}`);
  // 대조: 뒤 조각의 w 를 CTM 배율(0.5)까지 넣어 셈한 꼴(1.2 → 0.6)로 바꾸면 뒤 조각만 얇아진다 — 이 재기가 그 차이를 가려낸다
  const wrong = await rasterPage(await formatted(base, { bold: true }, (ps) => ps.map((p) => {
    const t = String.fromCharCode(...p.bytes);
    return t.includes("1.2 w") && !t.includes("2.4 w") ? { ...p, bytes: Uint8Array.from(t.replace("1.2 w", "0.6 w"), (c) => c.charCodeAt(0)) } : p;
  })), 1, SCALE);
  assert.ok(ink(wrong, FRONT) / ink(wrong, BACK) > 1.03, `CTM 을 넣은 w 는 블록 사이가 어긋난다: ${ink(wrong, FRONT)} / ${ink(wrong, BACK)}`);
});

test("PDF.js: 형제 블록 줄의 색은 줄 글자만 바뀌고 줄 상자 밖 화소는 그대로", async () => {
  const base = await quartzDoc();
  const before = await rasterPage(base, 1, SCALE);
  const after = await rasterPage(await formatted(base, { color: "#ff0000" }), 1, SCALE);
  const [a, b] = before.pixelOf(96, 722), [c, d] = before.pixelOf(176, 694);
  assert.equal(diffPixels(before, after, (px, py) => px >= a && px < c && py >= b && py < d), 0);
  assert.ok(diffPixels(before, after) > 100, "줄 글자는 바뀐다");
  // 줄 글자 화소는 빨강
  let red = 0;
  for (let py = b; py < d; py++) for (let px = a; px < c; px++) {
    const i = (py * after.width + px) * 4;
    if (after.data[i]! > 200 && after.data[i + 1]! < 60 && after.data[i + 2]! < 60) red++;
  }
  assert.ok(red > 100, `빨간 화소 ${red}`);
});

test("PDF.js: 블록 CTM 이 비균등이면 굵게는 거절 — 같은 w 셈(글자 행렬)으로 손으로 굵게를 넣으면 블록마다 굵기가 달라진다(과제 12a 수정 1 — 검토 I1)", async () => {
  // 뒤 조각: CTM 0.5×0.25 를 Tm 40×80 이 되돌려 원본 글자 모양은 앞 조각과 같다
  const back = { cm: "0.5 0 0 0.25", tm: "40 0 0 80" };
  const base = await quartzDoc(back);
  const plain = await rasterPage(base, 1, SCALE);
  assert.ok(Math.abs(ink(plain, FRONT) / ink(plain, BACK) - 1) < 0.02, "원본은 두 조각이 같은 모양");
  const doc = await PDFDocument.load(base, { updateMetadata: false });
  const m = await modelOf(doc);
  const line = m.lines.findIndex((l) => Math.abs(m.read.glyphs[l.first]!.y - 700) < 0.01);
  assert.deepEqual(applyLineFormats(m, [{ line, print: m.lines[line]!.print, text: m.lines[line]!.text, format: { bold: true } }], relayoutLine).outcomes, [{ ok: false, reason: "format-mode" }]);
  assert.equal(applyLineFormats(m, [{ line, print: m.lines[line]!.print, text: m.lines[line]!.text, format: { color: "#ff0000" } }], relayoutLine).outcomes[0]!.ok, true, "색은 받는다");
  // 거절하지 않았다면: 엔진의 w 셈(BOLD_STROKE_EM × Tf × √|det Tm|)을 블록마다 그대로 적은 그림 — 앞·뒤 잉크 증가가 어긋난다
  const w = (tm: readonly [number, number]) => boldWidth(1, [tm[0], 0, 0, tm[1], 0, 0]);
  const forced = await rasterPage(await quartzDoc(back, { front: w([80, 80]), back: w([40, 80]) }), 1, SCALE);
  const grow = (box: readonly number[]) => ink(forced, box) / ink(plain, box);
  assert.ok(Math.abs(grow(FRONT) / grow(BACK) - 1) > 0.03, `비균등 블록의 굵기 어긋남: ${grow(FRONT).toFixed(3)} / ${grow(BACK).toFixed(3)}`);
});
