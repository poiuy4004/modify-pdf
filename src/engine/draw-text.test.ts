// 텍스트 써넣기(3단계 계획 과제 7, 설계 결정 6·7·8, 스펙 5.2): 보유 글꼴의 부분 글꼴로 글자를 찍는다.
// 확인하는 것: 찾기·복사가 기대는 글(pdftotext·PDF.js getTextContent)이 줄 순서대로 같은가, 줄 나눔이 쓴 폭과 PDF 에 찍힌 글자 전진 폭이
// 같은가(PDF.js 가 읽은 조각 폭), /BaseFont = TAG+PostScript 이름, 같은 입력 → 같은 바이트, 글꼴 객체는 열쇠마다 하나, 그림이 상자 안에 나온다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import type { FontKey, PageObject, TextAlign, TextObject } from "../core/objects.ts";
import { isEngineError } from "./errors.ts";
import { FontShelf } from "./font-shelf.ts";
import { isNoLineStart } from "../core/text-wrap.ts";
import { layoutText } from "./text-layout.ts";
import type { TextLayout } from "./text-layout.ts";
import { pdftotext } from "./test-support/fixtures.ts";
import { fontPayload } from "./test-support/fonts.ts";
import { rasterPage } from "./test-support/pdfjs-raster.ts";
import { baseFonts, blankPage, pdftotextRaw, psNames, squash, textItems, textObj, writeText } from "./test-support/text-docs.ts";
import type { TextItem } from "./test-support/text-docs.ts";

const ALL: FontKey[] = ["sans-400", "sans-700", "serif-400", "serif-700", "pen-400"];
const FONTS = fontPayload(...ALL);
const shelfP = FontShelf.create(fontPayload(...ALL));
const code = (c: string) => (e: unknown) => isEngineError(e) && e.code === c;

/** 상태에 들어갈 텍스트 개체: 높이는 엔진이 잰 높이(설계 결정 6) */
async function fitted(text: string, over: Partial<Omit<TextObject, "kind">> = {}): Promise<{ obj: TextObject; layout: TextLayout }> {
  const base = textObj(text, over);
  const layout = layoutText({ text, font: base.font, size: base.size, lineHeight: base.lineHeight, align: base.align, width: base.frame.w }, await shelfP);
  return { obj: { ...base, frame: { ...base.frame, h: layout.height } }, layout };
}

/** 상자 로컬 좌표(가운데 원점, 결정 3 의 시계 방향 각의 역변환) */
function toLocal(o: TextObject, x: number, y: number): [number, number] {
  const t = (o.frame.angle * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  const dx = x - o.frame.cx, dy = y - o.frame.cy;
  return [c * dx - s * dy, s * dx + c * dy];
}

/** 쪽 위 점들을 0.5pt 간격으로 훑어 짙은 화소를 상자 안·밖으로 센다(쪽 회전과 무관하게 PDF 점 → 화소) */
async function inkInOut(bytes: Uint8Array, o: TextObject, pageW: number, pageH: number, margin = 3): Promise<{ inside: number; outside: number }> {
  const r = await rasterPage(bytes, 1, 2);
  let inside = 0, outside = 0;
  for (let x = 0.25; x < pageW; x += 0.5) {
    for (let y = 0.25; y < pageH; y += 0.5) {
      const [R, G, B] = r.at(x, y);
      if (R + G + B > 3 * 160) continue;
      const [u, v] = toLocal(o, x, y);
      if (Math.abs(u) <= o.frame.w / 2 + margin && Math.abs(v) <= o.frame.h / 2 + margin) inside++;
      else outside++;
    }
  }
  return { inside, outside };
}

/** 줄 끝에 매달린 줄 머리 금지 문자를 뺀 글(매달기는 상자 너비를 넘을 수 있다 — 그 앞까지는 넘지 않는다) */
function withoutHang(s: string): string {
  const g = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s)].map((x) => x.segment);
  while (g.length > 0 && (isNoLineStart(g.at(-1)!) || g.at(-1) === " ")) g.pop();
  return g.join("");
}

/**
 * PDF.js 가 읽은 조각을 기준선으로 줄에 나눠, 줄마다 [시작 u, 폭, 글] — 상자 로컬. PDF.js 는 줄 머리 공백을 조각에서 빼고(시작이 그만큼
 * 밀린다) 공백 덩어리를 따로 조각으로 내므로, 폭은 조각 합이 아니라 "가장 오른쪽 끝 − 줄 왼쪽 끝(계산 x)" 으로 잰다. 시작은 줄 머리가
 * 공백이 아닐 때만 견준다(lead: 줄 머리 공백이 있는가)
 */
function itemLines(items: readonly TextItem[], o: TextObject, layout: TextLayout): { start: number; width: number; text: string; lead: boolean }[] {
  return layout.lines.map((line) => {
    const mine = items.filter((it) => {
      const [, v] = toLocal(o, it.transform[4]!, it.transform[5]!);
      return Math.abs(v - line.baseline) < 0.01 && it.str !== "";
    });
    const starts = mine.map((it) => toLocal(o, it.transform[4]!, it.transform[5]!)[0]);
    const end = Math.max(...mine.map((it, k) => starts[k]! + it.width));
    const lead = (line.runs[0]?.text ?? "").startsWith(" ");
    return { start: lead ? line.x : Math.min(...starts), width: end - line.x, text: mine.map((it) => it.str).join(""), lead };
  });
}

test("pdftotext 로 넣은 글 그대로(한글·라틴·기호), /BaseFont 태그+NotoSansKR-Regular, 같은 입력 두 번 → 같은 바이트, 상자 안 잉크", async () => {
  const text = "안녕하세요 PDF 편집기 1234\n기호 ①※→★ “인용” 「낫표」 € © …";
  const { obj } = await fitted(text, { frame: { cx: 150, cy: 200, w: 260, h: 1, angle: 0 } });
  const a = await writeText(await blankPage(), [obj], FONTS);
  const b = await writeText(await blankPage(), [obj], FONTS);
  assert.deepEqual(a.bytes, b.bytes);
  assert.deepEqual([a.report.fallbackChars, a.report.missingChars], [0, 0]);
  assert.deepEqual(pdftotext(a.bytes).trim().split("\n").map(squash), text.split("\n").map(squash));
  assert.deepEqual(await psNames(a.bytes), ["NotoSansKR-Regular"]);
  const ink = await inkInOut(a.bytes, obj, 300, 300);
  assert.ok(ink.inside > 400, `잉크 ${ink.inside}`);
  assert.equal(ink.outside, 0);
});

const SAMPLES: Readonly<Record<FontKey, string>> = {
  "sans-400": "가나다 한글 ABC xyz 0123 ()[]%&@#*+=“”‘’①※",
  "sans-700": "굵은 본고딕 Bold 456 !?;:,. ・《》『』【】",
  "serif-400": "본명조 보통 Serif 789 ©®™°±×÷ ← ↑",
  "serif-700": "본명조 굵게 QRST 2026 ㈜ ㉠ ⑳ ■ □",
  // 나눔펜글씨에 없는 …(sans 로 찍힘) 하나
  "pen-400": "나눔펜 손글씨 Pen 0987 ¢£¥§ … 끝",
};

test("다섯 글꼴 각각: 그림이 나오고 pdftotext·PDF.js 글이 넣은 글과 줄 순서대로 같다. /BaseFont 는 태그+PostScript 이름", async () => {
  const names: Record<FontKey, string[]> = {
    "sans-400": ["NotoSansKR-Regular"], "sans-700": ["NotoSansKR-Bold"], "serif-400": ["NotoSerifKR-Regular"],
    "serif-700": ["NotoSerifKR-Bold"], "pen-400": ["NanumPen-Regular", "NotoSansKR-Regular"],
  };
  for (const font of ALL) {
    const text = `${SAMPLES[font]}\n둘째 줄 ${font}`;
    const { obj } = await fitted(text, { font, size: 11, frame: { cx: 150, cy: 150, w: 280, h: 1, angle: 0 } });
    const { bytes, report } = await writeText(await blankPage(), [obj], FONTS);
    assert.equal(report.fallbackChars, font === "pen-400" ? 1 : 0, font);
    assert.equal(report.missingChars, 0, font);
    assert.deepEqual(pdftotext(bytes).trim().split("\n").map(squash), text.split("\n").map(squash), font);
    assert.equal(squash((await textItems(bytes)).map((i) => i.str).join(" ")), squash(text), font);
    assert.deepEqual((await psNames(bytes)).sort(), names[font].sort(), font);
    const ink = await inkInOut(bytes, obj, 300, 300);
    assert.ok(ink.inside > 300 && ink.outside === 0, `${font} ${JSON.stringify(ink)}`);
  }
});

/** 0 이상 1 미만 수열(시드 고정) */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
const POOL_SYMBOLS = ".,;:!?()[]{}%&@#*/+=~-“”‘’…·①※→★「」『』《》、。";
function randomText(rnd: () => number, n: number): string {
  let out = "";
  for (let i = 0; i < n; i++) {
    const k = rnd();
    if (k < 0.45) out += String.fromCharCode(0xac00 + Math.floor(rnd() * 11172));
    else if (k < 0.65) out += String.fromCharCode((rnd() < 0.5 ? 65 : 97) + Math.floor(rnd() * 26));
    else if (k < 0.72) out += String(Math.floor(rnd() * 10));
    else if (k < 0.82) out += POOL_SYMBOLS[Math.floor(rnd() * POOL_SYMBOLS.length)];
    else if (k < 0.93) out += " ".repeat(1 + Math.floor(rnd() * 3));
    else if (k < 0.97) out += "\t";
    else out += "\n";
  }
  return out;
}

test("줄 나눔 폭 = 찍힌 폭: 임의 글(한글·라틴·숫자·기호·공백 여럿·탭·줄바꿈)의 줄마다 PDF.js 조각 폭 합이 계산한 줄 너비와 0.01pt 이내, 시작 자리가 정렬대로, 줄 끝이 상자를 넘지 않는다(매단 줄 머리 금지 문자 앞까지)", async () => {
  const shelf = await shelfP;
  let lines = 0, worst = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const rnd = lcg(seed);
    const font = (["sans-400", "serif-700", "pen-400"] as const)[seed % 3]!;
    const align = (["left", "center", "right"] as const)[seed % 3 === 0 ? 1 : seed % 2 === 0 ? 2 : 0] as TextAlign;
    const w = 60 + Math.floor(rnd() * 180);
    const text = randomText(rnd, 60 + Math.floor(rnd() * 120));
    // 쪽 밖으로 나간 줄은 PDF.js 가 읽지 않으므로 긴 쪽 가운데에 둔다
    const { obj, layout } = await fitted(text, { font, align, size: 9 + Math.floor(rnd() * 6), frame: { cx: 150, cy: 1000, w, h: 1, angle: 0 } });
    const { bytes } = await writeText(await blankPage(300, 2000), [obj], FONTS);
    const got = itemLines(await textItems(bytes), obj, layout);
    layout.lines.forEach((line, i) => {
      if (line.runs.length === 0) return;
      const g = got[i]!;
      const d = Math.abs(g.width - line.width);
      worst = Math.max(worst, d);
      assert.ok(d < 0.01, `seed ${seed} 줄 ${i}: PDF.js ${g.width} ≠ 계산 ${line.width} (${JSON.stringify(g.text)})`);
      assert.ok(Math.abs(g.start - line.x) < 0.01, `seed ${seed} 줄 ${i}: 시작 ${g.start} ≠ ${line.x}`);
      const text = line.runs.map((r) => r.text).join("");
      const core = withoutHang(text);
      const coreWidth = core === "" ? 0 : layoutText({ text: core, font, size: obj.size, lineHeight: 1.4, align: "left", width: 1e6 }, shelf).lines[0]!.width;
      assert.ok(coreWidth <= w + 1e-6, `seed ${seed} 줄 ${i}: ${JSON.stringify(core)} ${coreWidth} > ${w}`);
      if (core === text) assert.ok(g.start + g.width <= w / 2 + 0.01, `seed ${seed} 줄 ${i}: 끝 ${g.start + g.width} > ${w / 2}`);
      lines++;
    });
  }
  assert.ok(lines > 100, `본 줄 수 ${lines}`);
  console.log(`[draw-text] 줄 ${lines}개, PDF.js 폭과 계산 폭의 가장 큰 차이 ${worst}pt`);
});

test("회전된 상자(30°·90°)·회전된 쪽(/Rotate 90)·가운데·오른쪽 정렬·줄 간격: 글은 줄 순서대로, 글자 방향은 상자 각도대로, 잉크는 상자 안", async () => {
  const text = "회전한 상자의 첫 줄입니다\n둘째 줄 Second line\n\n넷째 줄(빈 줄 뒤)   ";
  const cases: { angle: number; align: TextAlign; rotate: number; lineHeight: number }[] = [
    { angle: 30, align: "left", rotate: 0, lineHeight: 1.4 },
    { angle: 90, align: "center", rotate: 0, lineHeight: 2 },
    { angle: 0, align: "right", rotate: 90, lineHeight: 1 },
    { angle: 300, align: "center", rotate: 270, lineHeight: 3 },
  ];
  for (const c of cases) {
    const { obj, layout } = await fitted(text, { align: c.align, lineHeight: c.lineHeight, frame: { cx: 150, cy: 150, w: 170, h: 1, angle: c.angle } });
    const { bytes } = await writeText(await blankPage(300, 300, c.rotate), [obj], FONTS);
    // 기울어진 글은 pdftotext 보통 모드가 자리로 다시 묶어 섞으므로 -raw(내용 흐름 차례)로 본다. 줄 차례·자리는 아래 PDF.js 로 본다
    assert.equal(pdftotextRaw(bytes), text.replace(/\s+/g, ""), JSON.stringify(c));
    const items = (await textItems(bytes)).filter((i) => i.str.trim() !== "");
    for (const it of items) {
      const [a, b] = it.transform as [number, number];
      const deg = (((Math.atan2(-b, a) * 180) / Math.PI) % 360 + 360) % 360;
      // 행렬을 소수 넷째 자리로 적으므로(content-ops fmt) 0.01° 안
      assert.ok(Math.abs(deg - c.angle) < 0.01 || Math.abs(deg - c.angle) > 360 - 0.01, `${JSON.stringify(c)} 글자 방향 ${deg}`);
    }
    const got = itemLines(items, obj, layout);
    layout.lines.forEach((line, i) => {
      if (line.runs.length > 0) assert.ok(Math.abs(got[i]!.start - line.x) < 0.01 && Math.abs(got[i]!.width - line.width) < 0.01, `${JSON.stringify(c)} 줄 ${i}`);
    });
    const ink = await inkInOut(bytes, obj, 300, 300);
    assert.ok(ink.inside > 300 && ink.outside === 0, `${JSON.stringify(c)} ${JSON.stringify(ink)}`);
  }
});

test("빈 글·공백만·끝 공백·아주 긴 낱말(글자 단위)·줄 머리 금지 문자·글자 하나보다 좁은 상자: 깨지지 않고 줄대로 찍힌다", async () => {
  const shelf = await shelfP;
  for (const [text, w] of [["", 100], ["     ", 100], ["끝 공백   ", 100], ["Pneumonoultramicroscopicsilicovolcanoconiosis", 60], ["가나다라。마바사」아자", 30], ["좁은상자", 3]] as const) {
    const { obj, layout } = await fitted(text, { frame: { cx: 150, cy: 150, w, h: 1, angle: 0 } });
    const { bytes } = await writeText(await blankPage(), [obj], FONTS);
    const want = layout.lines.map((l) => l.runs.map((r) => r.text).join("")).filter((l) => l !== "");
    assert.deepEqual(pdftotext(bytes).split("\n").map((l) => l.trim()).filter((l) => l !== "").map(squash), want.map(squash), text);
    if (text === "좁은상자") assert.equal(layout.lines.length, 4);
    if (text.startsWith("Pneumono")) assert.ok(layout.lines.length > 4 && layout.lines.every((l) => l.width <= 60 + 1e-9));
  }
  void shelf;
});

test("글꼴에 없는 글자: pen 에 없는 …·— 는 sans-400 으로, 어디에도 없는 ✔·😀 는 고른 글꼴 .notdef 로(알림 수가 맞다). 결합 문자·NFD 한글·대행 쌍·오른쪽에서 왼쪽 글자·폭 0 글자·제어 문자", async () => {
  const text = "가…나—다✔라\u{1F600}마 e\u0301 \u1112\u1161\u11AB \u{20000} שלום x\u200By z\u0007";
  const { obj } = await fitted(text, { font: "pen-400", frame: { cx: 150, cy: 150, w: 280, h: 1, angle: 0 } });
  const { bytes, report } = await writeText(await blankPage(), [obj], FONTS);
  // …·— → sans(2). é: pen 에 없음 → sans(1). ✔·😀·𠀀(sans 에 없는 확장 B 한자)·ש·ל·ו·ם·U+0007 → .notdef(8)
  assert.deepEqual([report.fallbackChars, report.missingChars], [3, 8]);
  assert.deepEqual((await psNames(bytes)).sort(), ["NanumPen-Regular", "NotoSansKR-Regular"]);
  const out = squash(pdftotext(bytes));
  for (const s of ["가…나—다", "é", "한", "xy"]) assert.ok(out.includes(s), `${s} in ${JSON.stringify(out)}`);
  const ink = await inkInOut(bytes, obj, 300, 300);
  assert.ok(ink.inside > 300 && ink.outside === 0, JSON.stringify(ink));
});

test("같은 글꼴을 쓰는 텍스트 상자 여럿 → 글꼴 객체(Type0) 하나. 쓰지 않은 짐의 글꼴은 넣지 않는다", async () => {
  const objs: PageObject[] = [];
  for (const [k, s] of ["하나", "둘", "셋"].entries()) objs.push((await fitted(s, { font: "serif-400", frame: { cx: 100, cy: 60 + 60 * k, w: 80, h: 1, angle: 0 } })).obj);
  const { bytes } = await writeText(await blankPage(), objs, FONTS);
  assert.deepEqual(await psNames(bytes), ["NotoSerifKR-Regular"]);
  const doc = await PDFDocument.load(bytes);
  const fontRes = doc.getPages()[0]!.node.lookup(PDFName.of("Resources"), PDFDict).lookup(PDFName.of("Font"), PDFDict);
  assert.deepEqual(fontRes.keys().map((k) => k.decodeText()), ["MPFt0"]);
});

test("결정성: 같은 글리프를 나눠 쓰는 다른 글자(➀ U+2780 과 ① U+2460)를 앞 요청에서 먼저 찾아도 결과 바이트·ToUnicode 가 같다", async () => {
  const { obj } = await fitted("번호 ① 테스트");
  const first = await writeText(await blankPage(), [obj], FONTS);
  const other = await FontShelf.create(fontPayload("sans-400"));
  layoutText({ text: "➀", font: "sans-400", size: 12, lineHeight: 1.4, align: "left", width: 100 }, other);
  const { obj: o2 } = await fitted("➀");
  await writeText(await blankPage(), [o2], FONTS);
  const again = await writeText(await blankPage(), [obj], FONTS);
  assert.deepEqual(again.bytes, first.bytes);
  // 대표 글자 규칙(glyph-canon.ts): 둘 다 NFC 로 안 바뀌고 서로의 NFKC 도 아니므로 작은 번호 ① — 검토 M5
  assert.ok(pdftotext(again.bytes).includes("①"));
});

test("짐에 글꼴이 없으면 font-unavailable(고른 글꼴 또는 대체 글꼴 sans-400)", async () => {
  const { obj } = await fitted("가", { font: "pen-400" });
  await assert.rejects(writeText(await blankPage(), [obj], {}), code("font-unavailable"));
  await assert.rejects(writeText(await blankPage(), [obj], fontPayload("pen-400")), code("font-unavailable"));
  await assert.rejects(writeText(await blankPage(), [obj], fontPayload("sans-400")), code("font-unavailable"));
});

// ── 수정 1회차(과제 7 검토 M1·M4·M5·M6) ──

test("찍지 못한 글자(.notdef): PDF 의 폭(/W 의 CID 0)이 배치 폭과 같고(나눔펜 940), 되읽으면 U+FFFD(PDF.js·pdftotext -raw) — 검토 M1·M4", async () => {
  for (const font of ["pen-400", "sans-400"] as const) {
    const text = "aאb\u{1F600}c";
    const { obj, layout } = await fitted(text, { font, size: 100, frame: { cx: 150, cy: 150, w: 280, h: 1, angle: 0 } });
    const { bytes, report } = await writeText(await blankPage(300, 300), [obj], FONTS);
    assert.equal(report.missingChars, 2, font);
    const items = (await textItems(bytes)).filter((i) => i.str !== "");
    const got = itemLines(items, obj, layout)[0]!;
    assert.ok(Math.abs(got.width - layout.lines[0]!.width) < 0.01, `${font}: PDF.js ${got.width} ≠ 계산 ${layout.lines[0]!.width}`);
    assert.equal(items.map((i) => i.str).join(""), "a�b�c", font);
    assert.equal(pdftotextRaw(bytes), "a�b�c", font);
  }
});

test("한 글리프를 나눠 쓰는 글자의 되읽기는 글 순서·앞 요청과 무관하게 대표 글자(정규화로 안 바뀌는 글자) — 검토 M5", async () => {
  // U+2011(NFKC → U+2010) 과 U+002D, 호환 한자 U+F900 과 통합 한자 U+8C48, ① 과 ➀
  const orders = ["x‑y x-y \uF900 豈 ① ➀", "x-y x‑y 豈 \uF900 ➀ ①"];
  const outs: string[] = [];
  for (const t of orders) {
    const { obj } = await fitted(t, { frame: { cx: 150, cy: 150, w: 280, h: 1, angle: 0 } });
    const { bytes } = await writeText(await blankPage(), [obj], FONTS);
    outs.push(squash(pdftotext(bytes)));
    const items = (await textItems(bytes)).map((i) => i.str).join("");
    assert.ok(!items.includes("‑") && !items.includes("\uF900") && !items.includes("➀"), JSON.stringify(items));
  }
  assert.equal(outs[0], "x-y x-y 豈 豈 ① ①");
  assert.equal(outs[1], "x-y x-y 豈 豈 ① ①");
});

test("부분 글꼴 태그는 글리프 집합에서 결정적으로 뽑는다: 글자 집합이 다르면 다른 태그, 같으면 같은 태그(앞 요청과 무관) — 검토 M6", async () => {
  const tagOf = async (t: string): Promise<string> => {
    const { obj } = await fitted(t);
    const [name] = await baseFonts((await writeText(await blankPage(), [obj], FONTS)).bytes);
    assert.match(name!, /^[A-Z]{6}\+NotoSansKR-Regular$/);
    return name!.slice(0, 6);
  };
  const a = await tagOf("가나다");
  const b = await tagOf("가나라");
  assert.notEqual(a, b);
  await tagOf("완전히 다른 글자들 ABC");
  assert.equal(await tagOf("가나다"), a);
});

test("배치 결과 캐시와 무관하게 같은 바이트: 처음 보는 글(캐시 없음)과 두 번째(캐시)가 같다", async () => {
  const t = `캐시 시험 ${Date.now()} ① x‑y`;
  const { obj } = await fitted(t);
  const one = await writeText(await blankPage(), [obj], FONTS);
  const two = await writeText(await blankPage(), [{ ...obj }], FONTS);
  assert.deepEqual(one.bytes, two.bytes);
});

// ── 수정 2회차(과제 7 재검토 I2·M-c) ──

test("합자 글리프: 앞 요청에서 ﬀ·ﬁ 를 써도 같은 글의 바이트·되읽기가 같고, file 은 file 로, 직접 친 ﬁ 는 fi 로 되읽힌다(다섯 글꼴) — 재검토 I2", async () => {
  for (const font of ALL) {
    const write = async (t: string) => (await writeText(await blankPage(), [textObj(t, { font })], FONTS)).bytes;
    const a = await write("office file waffle flow");
    await write("ﬀ ﬁ ﬂ ﬃ ﬄ");
    const b = await write("office file waffle flow");
    assert.deepEqual(b, a, font);
    assert.equal(squash(pdftotext(b)), "office file waffle flow", font);
    assert.equal((await textItems(b)).map((i) => i.str).join(""), "office file waffle flow", font);
    const typed = await write("ﬁle ﬂow");
    assert.equal(squash(pdftotext(typed)), "file flow", font);
  }
});

test("결정성: 합자 글자를 섞은 글 30개를 무작위 차례로 미리보기·저장·배치 재기 한 뒤에도 목표 글의 저장·미리보기 바이트가 새 프로세스와 같다(다섯 글꼴) — 재검토 I2", async () => {
  const script = join(import.meta.dirname, "test-support", "text-history.ts");
  const runIt = (font: string, mode: string) =>
    new Promise<string>((res, rej) => execFile(process.execPath, [script, font, mode], { encoding: "utf8" }, (e, out) => (e ? rej(e) : res(out.trim()))));
  const rows = await Promise.all(ALL.map(async (font) => [font, await runIt(font, "fresh"), await runIt(font, "3"), await runIt(font, "4")] as const));
  for (const [font, fresh, s3, s4] of rows) {
    assert.equal(s3, fresh, `${font} 씨앗 3`);
    assert.equal(s4, fresh, `${font} 씨앗 4`);
  }
});

test("한국어 입력기가 내는 글자(KS X 1001)는 그대로 되읽힌다: ～ ／ 晩 — 재검토 M-c", async () => {
  for (const font of ["sans-400", "serif-400"] as const) {
    const { bytes } = await writeText(await blankPage(), [textObj("～〜 ／∕ 晩晚", { font })], FONTS);
    const want = font === "sans-400" ? "～～ ／／ 晩晩" : "～～ ／／ 晩晚";
    assert.equal(squash(pdftotext(bytes)), want, font);
  }
});

test("글꼴의 합자 표가 cmap 글리프를 내면 되읽기는 그 구성 글자열: —— ——— 〳〵 (앞 요청과 무관), 직접 친 ⸺ 는 —— 로 — 재검토 m1", async () => {
  for (const font of ALL) {
    const write = async (t: string) => (await writeText(await blankPage(), [textObj(t, { font })], FONTS)).bytes;
    const a = await write("a——b ———c 〳〵");
    await write("⸺ ⸻ 〱");
    const b = await write("a——b ———c 〳〵");
    assert.deepEqual(b, a, font);
    assert.equal(squash(pdftotext(b)), "a——b ———c 〳〵", font);
    assert.equal((await textItems(b)).map((i) => i.str).join(""), "a——b ———c 〳〵", font);
    assert.equal(squash(pdftotext(await write("⸺"))), "——", font);
  }
});
