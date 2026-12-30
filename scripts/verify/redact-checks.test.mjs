// 5단계 B1 과제 13 수정 1차: verify:redact 의 좌표·화소 값(redact-checks.mjs·redact-paint.mjs)을 합성 PDF 와 실측 좌표로 본다.
// 조사 Class A(PDF.js 그림의 반올림 압축)·Class B(글리프 양자화 경계)·검토 Important 1(pdftotext 는 UserUnit 을 모른다)·Minor 4(NoRotate 주석).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDict, PDFDocument, PDFName, StandardFonts, rgb } from "@cantoo/pdf-lib";
import { annotBoxes, extractExpect, insideCounts } from "./redact-checks.mjs";
import { paintValues } from "./redact-paint.mjs";

/** 쪽 하나짜리 PDF: draw(page, doc) 로 그린다 */
async function pdf(size, draw) {
  const doc = await PDFDocument.create();
  const page = doc.addPage(size);
  await draw(page, doc);
  return { doc, bytes: await doc.save() };
}

/** 바이트를 workDir 에 써서 paintValues 의 { bytes, path } 로 */
function saved(dir, name, bytes) {
  const path = join(dir, name);
  writeFileSync(path, bytes);
  return { bytes, path };
}

/** Helvetica 로 raw 내용 스트림 하나를 쓴 쪽(글자 원점을 소수 끝자리까지 정한다) */
const textAt = (x) => async (page, doc) => {
  const f = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText("r", { x: 10, y: 10, size: 12, font: f });
  const key = page.node.Resources().lookup(PDFName.of("Font"), PDFDict).keys()[0].asString();
  page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream(`BT ${key} 12 Tf ${x} 500 Td (rarer) Tj ET`)));
};

const A4 = [595, 841];
const G = { box: [0, 0, 595, 841], rotation: 0, userUnit: 1 };

test("④ Class A: viewport 가 정수가 아닌 쪽에서 영역을 꼭 맞게 칠한 결과는 두 그리개 모두 영역 안이 검정 — 덜 칠하면 검정 아닌 화소", async () => {
  const dir = mkdtempSync(join(tmpdir(), "redact-checks-"));
  try {
    const area = [56.25, 794.4, 95.78, 804.3];
    const bare = saved(dir, "bare.pdf", (await pdf(A4, () => {})).bytes);
    const fill = (w) => async (page) => page.drawRectangle({ x: area[0], y: area[1], width: w, height: area[3] - area[1], color: rgb(0, 0, 0) });
    const full = saved(dir, "full.pdf", (await pdf(A4, fill(area[2] - area[0]))).bytes);
    const v = await paintValues({ bare, out: full, n: 1, password: null, g: G, areas: [area], skip: [], workDir: dir });
    assert.ok(v.black.pdfjs.total > 0 && v.black.poppler.total > 0);
    assert.equal(v.black.pdfjs.light, 0); // 고치기 전: 12(가장자리 한 열)
    assert.equal(v.black.poppler.light, 0);
    assert.deepEqual(v.outside.pdfjs, { strict: 0, loose: 0, recheck: null });
    // 음성 대조: 오른쪽을 1pt 덜 칠한 결과 — 인셋이 실제 빈틈을 숨기지 않는다
    const short = saved(dir, "short.pdf", (await pdf(A4, fill(area[2] - area[0] - 1))).bytes);
    const s = await paintValues({ bare, out: short, n: 1, password: null, g: G, areas: [area], skip: [], workDir: dir });
    assert.ok(s.black.pdfjs.light > 0);
    assert.ok(s.black.poppler.light > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("④ Class B: 원점이 100dpi 화소 경계(352.8pt)에 걸린 남은 글자의 1e-11pt 차이는 흔들림 구역 차이로 따로 세고 101dpi 에서 0 — 0.5pt 옮기면 둘 다 다르다", async () => {
  const dir = mkdtempSync(join(tmpdir(), "redact-checks-"));
  try {
    const bare = saved(dir, "bare.pdf", (await pdf(A4, textAt("352.8"))).bytes);
    const jitterOut = saved(dir, "jitter.pdf", (await pdf(A4, textAt("352.79999999999"))).bytes);
    const zone = [[352, 495, 386, 512]];
    const args = { bare, n: 1, password: null, g: G, areas: [], skip: [], workDir: dir };
    // 흔들림 구역 없이(고치기 전과 같은 셈)는 상자 밖 다른 화소
    const before = await paintValues({ ...args, out: jitterOut });
    assert.ok(before.outside.poppler.strict > 0);
    const v = await paintValues({ ...args, out: jitterOut, jitter: zone });
    assert.equal(v.outside.poppler.strict, 0);
    assert.ok(v.outside.poppler.loose > 0);
    assert.equal(v.outside.poppler.recheck, 0);
    // 음성 대조: 실제로 0.5pt 움직인 결과
    const moved = saved(dir, "moved.pdf", (await pdf(A4, textAt("353.3"))).bytes);
    const m = await paintValues({ ...args, out: moved, jitter: zone });
    assert.ok(m.outside.poppler.loose > 0);
    assert.ok(m.outside.poppler.recheck > 0);
    assert.ok(m.outside.pdfjs.recheck > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("② 좌표(검토 Important 1): pdftotext 낱말 좌표는 UserUnit 을 곱하지 않고 /Rotate 는 PDF.js viewport 와 같은 축 — 2026-12-28 pdftotext 실측값", () => {
  const area = [45, 95, 100, 125];
  // UserUnit 2, 300×200 쪽, (50, 100)에 20pt "Hello" → pdftotext 낱말 상자
  assert.equal(insideCounts([{ text: "Hello", box: [50, 85.64, 95.56, 104.14] }], null, { box: [0, 0, 300, 200], rotation: 0, userUnit: 2 }, [area]).pdftotext, 1);
  // /Rotate 90·270
  assert.equal(insideCounts([{ text: "Hello", box: [95.86, 50, 114.36, 95.56] }], null, { box: [0, 0, 300, 200], rotation: 90, userUnit: 1 }, [area]).pdftotext, 1);
  assert.equal(insideCounts([{ text: "Hello", box: [85.64, 204.44, 104.14, 250] }], null, { box: [0, 0, 300, 200], rotation: 270, userUnit: 1 }, [area]).pdftotext, 1);
  // 영역 밖이면 0
  assert.equal(insideCounts([{ text: "Hello", box: [50, 85.64, 95.56, 104.14] }], null, { box: [0, 0, 300, 200], rotation: 0, userUnit: 2 }, [[200, 10, 250, 40]]).pdftotext, 0);
});

test("④ 주석 상자(검토 Minor 4): 돌린 쪽의 NoRotate 주석은 /Rect 왼쪽 위 꼭짓점 둘레로 돌린 보이는 상자도 겹침에 넣는다", async () => {
  const { doc } = await pdf([300, 300], (page, d) => {
    const annot = d.context.register(d.context.obj({ Type: "Annot", Subtype: "Square", Rect: [100, 100, 120, 120], F: 16 }));
    page.node.set(PDFName.of("Annots"), d.context.obj([annot]));
  });
  const area = [81, 101, 99, 119]; // /Rect 와는 겹치지 않고 270° 로 돌린 상자 [80, 100, 100, 120] 와 겹친다
  assert.deepEqual(annotBoxes(doc, 0, [area], 0), []);
  const boxes = annotBoxes(doc, 0, [area], 90);
  assert.deepEqual(boxes, [[100, 100, 120, 120], [100, 120, 120, 140], [80, 100, 100, 120]]);
});

test("② 기대(수정 2차): 걸친 글자 가운데 원점이 영역 안인 것 — pdftotext 는 그 글자를 담은 낱말의 상자 가운데, PDF.js 는 그 글자에서 시작하는 조각 원점(ko-chrome 실측값)", () => {
  const g = { box: [0, 0, 594.95996, 841.91998], rotation: 0, userUnit: 1 };
  const line = [63, 760.38, 199.58, 766.83];
  const glyph = (k, text, x) => ({ k, text, x, y: 761.7 });
  const crossed = [glyph(0, "계", 63), glyph(1, "약", 73.4), glyph(2, " ", 83.7), glyph(3, "기", 86.8)];
  const words = [{ text: "계약", box: [63, 57.4, 83.7, 88.6] }, { text: "기간은", box: [86.8, 57.4, 117.9, 88.6] }];
  const items = [{ text: "계약 기간은", x: 63, y: 761.7 }];
  const e = extractExpect(crossed, words, items, g, [line]);
  // 낱말 상자(57.4~88.6)의 가운데 73 이 줄 상자(화면 75.1~81.5) 밖 → pdftotext 기대 0(해당 없음), 글자는 모두 낱말에서 찾음
  assert.deepEqual(e, { expected: { pdftotext: 0, pdfjs: 1 }, located: { glyphs: 3, found: 3 } });
  // 영역을 낱말 가운데까지 넓히면 기대 2
  assert.equal(extractExpect(crossed, words, items, g, [[63, 750, 199.58, 770]]).expected.pdftotext, 2);
  // 좌표 변환이 어긋나면(UserUnit 2 로 잘못 곱한 꼴의 낱말 좌표) 글자를 낱말에서 찾지 못한다
  const far = words.map((w) => ({ ...w, box: w.box.map((v) => v * 2) }));
  assert.equal(extractExpect(crossed, far, items, g, [line]).located.found, 0);
  // 원점이 영역 밖인 걸친 글자(판정 상자만 걸침)는 기대에 들지 않는다
  assert.deepEqual(extractExpect([glyph(0, "1", 451.7)], words, [], g, [[395.95, 755, 445.95, 770]]), { expected: { pdftotext: 0, pdfjs: 0 }, located: { glyphs: 0, found: 0 } });
  // 추출하지 못하면 null
  assert.equal(extractExpect(crossed, null, null, g, [line]).expected.pdftotext, null);
});
