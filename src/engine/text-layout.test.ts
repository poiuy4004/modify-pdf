// 텍스트 배치(3단계 계획 과제 7, 설계 결정 6·7): 실제 보유 글꼴로 줄을 나누고 글자마다 글꼴을 고른다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import type { FontKey, TextAlign } from "../core/objects.ts";
import { isEngineError } from "./errors.ts";
import { FONT_TAGS, FontShelf } from "./font-shelf.ts";
import { graphemeSegmenter } from "../core/graphemes.ts";
import { wrapText } from "../core/text-wrap.ts";
import { layoutText, printable } from "./text-layout.ts";
import type { TextLayout } from "./text-layout.ts";
import { fontPayload } from "./test-support/fonts.ts";

const ALL: FontKey[] = ["sans-400", "sans-700", "serif-400", "serif-700", "pen-400"];
const shelfP = FontShelf.create(fontPayload(...ALL));
const input = (text: string, over: Partial<{ font: FontKey; size: number; lineHeight: number; align: TextAlign; width: number }> = {}) => ({
  text, font: "sans-400" as FontKey, size: 12, lineHeight: 1.4, align: "left" as TextAlign, width: 200, ...over,
});
const runsOf = (l: TextLayout) => l.lines.map((line) => line.runs.map((r) => [r.font, r.text, r.missing]));

test("sans-400 12pt \"가\": 한 줄, 높이 = 12 × 1.4, 기준선 = h/2 − (pitch − (A + D))/2 − A, 왼쪽 정렬 x = −w/2", async () => {
  const shelf = await shelfP;
  const l = layoutText(input("가"), shelf);
  assert.equal(l.lines.length, 1);
  assert.equal(l.height, 12 * 1.4);
  const A = (1160 * 12) / 1000, D = (288 * 12) / 1000, pitch = 16.8; // docs/fonts.md: Sans ascent 1160 / descent −288
  assert.ok(Math.abs(l.lines[0]!.baseline - (l.height / 2 - (pitch - (A + D)) / 2 - A)) < 1e-9);
  assert.equal(l.lines[0]!.x, -100);
  assert.deepEqual(runsOf(l), [[["sans-400", "가", false]]]);
  assert.deepEqual([l.fallbackChars, l.missingChars], [0, 0]);
  assert.ok(Math.abs(l.lines[0]!.width - shelf.font("sans-400").layout("가").glyphs[0]!.advanceWidth * 12 / 1000) < 1e-9);
});

test("글꼴에 없는 글자: pen-400 의 \"…\" → sans-400 으로(fallbackChars 1), 어느 글꼴에도 없는 그림 글자 → 고른 글꼴 .notdef(missingChars 1)", async () => {
  const shelf = await shelfP;
  const a = layoutText(input("가…나", { font: "pen-400" }), shelf);
  assert.deepEqual(runsOf(a), [[["pen-400", "가", false], ["sans-400", "…", false], ["pen-400", "나", false]]]);
  assert.deepEqual([a.fallbackChars, a.missingChars], [1, 0]);
  const b = layoutText(input("\u{1F600}"), shelf);
  assert.deepEqual(runsOf(b), [[["sans-400", "\u{1F600}", true]]]);
  assert.deepEqual([b.fallbackChars, b.missingChars], [0, 1]);
  // 본고딕에도 없는 글자(docs/fonts.md): ✔ ł ∼ — pen 에서 고르면 고른 글꼴(pen)의 .notdef
  const c = layoutText(input("ł✔∼", { font: "pen-400" }), shelf);
  assert.deepEqual(runsOf(c), [[["pen-400", "ł✔∼", true]]]);
  assert.deepEqual([c.fallbackChars, c.missingChars], [0, 3]);
  // 공백(줄바꿈 없는 공백 포함)은 세지 않는다: pen 에는 U+00A0 이 없어 sans 로 찍지만 세지 않는다
  const d = layoutText(input("가\u00A0나 …", { font: "pen-400" }), shelf);
  assert.deepEqual([d.fallbackChars, d.missingChars], [1, 0]);
  assert.deepEqual(runsOf(d)[0]!.map((r) => r[0]), ["pen-400", "sans-400", "pen-400", "sans-400"]);
});

test("그림 글자 묶음(ZWJ)·변이 선택자: 묶음 하나가 한 글자로 세어진다. 변이 선택자는 고른 글꼴 판정에서 빠진다", async () => {
  const shelf = await shelfP;
  const fam = layoutText(input("\u{1F468}\u200D\u{1F469}"), shelf);
  assert.equal(fam.missingChars, 1);
  const vs = layoutText(input("a\uFE0F가"), shelf);
  assert.deepEqual([vs.fallbackChars, vs.missingChars], [0, 0]);
});

test("폭 0 글자(ZWSP·ZWJ·BOM·줄 바꿀 수 있는 하이픈)는 찍지 않고 세지 않는다. 제어 문자는 .notdef 로 세어진다", async () => {
  const shelf = await shelfP;
  const z = layoutText(input("가\u200B나\uFEFF다\u00AD라\u200D"), shelf);
  assert.deepEqual(runsOf(z), [[["sans-400", "가나다라", false]]]);
  assert.deepEqual([z.fallbackChars, z.missingChars], [0, 0]);
  const plain = layoutText(input("가나다라"), shelf);
  assert.equal(z.lines[0]!.width, plain.lines[0]!.width);
  const ctl = layoutText(input("a\u0007b"), shelf);
  assert.deepEqual(runsOf(ctl), [[["sans-400", "a", false], ["sans-400", "\u0007", true], ["sans-400", "b", false]]]);
  assert.equal(ctl.missingChars, 1);
});

test("NFD 로 들어온 한글은 찍을 때 NFC(나눔펜에도 찍힌다). 호환 한자는 그대로 둔다(NFC 가 통합 한자로 바꾸지 않게)", async () => {
  const shelf = await shelfP;
  const nfd = "\u1112\u1161\u11AB\u1100\u1173\u11AF"; // 한글
  const l = layoutText(input(nfd, { font: "pen-400" }), shelf);
  assert.deepEqual(runsOf(l), [[["pen-400", "한글", false]]]);
  assert.equal(l.fallbackChars, 0);
  const compat = layoutText(input("\uF95F"), shelf); // KS X 1001 호환 한자 — sans 에 없음(docs/fonts.md)
  assert.deepEqual(runsOf(compat), [[["sans-400", "\uF95F", true]]]);
});

test("오른쪽에서 왼쪽 글자(범위 밖): 깨지지 않고 글자마다 .notdef 로 센다", async () => {
  const shelf = await shelfP;
  const l = layoutText(input("ab שלום"), shelf);
  assert.equal(l.missingChars, 4);
  assert.equal(l.lines.length, 1);
});

test("정렬·줄 간격·빈 줄: x 는 왼쪽 −w/2, 가운데 −width/2, 오른쪽 w/2 − width. 기준선은 줄마다 pitch 씩 내려간다", async () => {
  const shelf = await shelfP;
  for (const align of ["left", "center", "right"] as const) {
    const l = layoutText(input("가나다\n\n라", { align, width: 120, lineHeight: 2, size: 10 }), shelf);
    assert.equal(l.lines.length, 3);
    assert.equal(l.height, 3 * 20);
    for (const [i, line] of l.lines.entries()) {
      const x = align === "left" ? -60 : align === "center" ? -line.width / 2 : 60 - line.width;
      assert.equal(line.x, x, `${align} ${i}`);
      if (i > 0) assert.ok(Math.abs(l.lines[i - 1]!.baseline - line.baseline - 20) < 1e-9);
    }
    assert.deepEqual(l.lines[1]!.runs, []);
    assert.equal(l.lines[1]!.width, 0);
  }
  // 빈 글도 한 줄 높이
  assert.equal(layoutText(input(""), shelf).height, 12 * 1.4);
});

test("pen-400 의 ascent·descent(800/−200)로 기준선", async () => {
  const shelf = await shelfP;
  const l = layoutText(input("가", { font: "pen-400", size: 20, lineHeight: 1 }), shelf);
  // pitch 20 = A 16 + D 4 → 기준선 = 10 − 0 − 16
  assert.ok(Math.abs(l.lines[0]!.baseline - -6) < 1e-9);
});

test("줄 너비 = pdf-lib 가 찍는 폭(widthOfTextAtSize, 덩어리마다 같은 글꼴로): 임의 글 여러 개", async () => {
  const shelf = await shelfP;
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(shelf.fontkit());
  const fonts = new Map<FontKey, Awaited<ReturnType<PDFDocument["embedFont"]>>>();
  for (const k of ALL) fonts.set(k, await pdf.embedFont(shelf.bytes(k), { subset: true, customName: `${FONT_TAGS[k]}+X` }));
  const samples = [
    "PDF 편집기는 fi·fl 합자와 AV·To 커닝이 있는 글에서도 폭이 같아야 합니다. 1,234.56%!",
    "  여러   공백과\t탭,  끝 공백   \n줄바꿈\n\n빈 줄 — “따옴표” ‘작은’ (괄호) [대괄호] 「낫표」 ①②③ ※ → ★",
    "Supercalifragilisticexpialidocious가나다라마바사아자차카타파하ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
    "日本語のテキスト、カタカナー。漢字混じり文。",
  ];
  for (const font of ALL) {
    for (const text of samples) {
      for (const width of [30, 77.7, 160]) {
        const l = layoutText(input(text, { font, size: 13, width }), shelf);
        for (const line of l.lines) {
          const sum = line.runs.reduce((acc, r) => acc + fonts.get(r.font)!.widthOfTextAtSize(r.text, 13), 0);
          assert.ok(Math.abs(sum - line.width) < 1e-9, `${font} ${width}: ${JSON.stringify(line.runs)} ${sum} ≠ ${line.width}`);
        }
      }
    }
  }
});

test("고른 글꼴 또는 대체 글꼴(sans-400)이 짐에 없으면 font-unavailable", async () => {
  const code = (e: unknown) => isEngineError(e) && e.code === "font-unavailable";
  const onlyPen = await FontShelf.create(fontPayload("pen-400"));
  assert.throws(() => layoutText(input("가", { font: "pen-400" }), onlyPen), code);
  const onlySans = await FontShelf.create(fontPayload("sans-400"));
  assert.throws(() => layoutText(input("가", { font: "serif-400" }), onlySans), code);
  assert.equal(layoutText(input("가"), onlySans).lines.length, 1);
  await assert.rejects(FontShelf.create({ "sans-400": new Uint8Array([1, 2, 3, 4]) }), code);
});

test("FontShelf: 같은 열쇠·같은 바이트면 푼 글꼴을 다시 쓰고(워커 안 캐시), 바이트가 다르면 새로 푼다. has 는 이번 짐에 있는 열쇠만", async () => {
  const a = await FontShelf.create(fontPayload("sans-400", "pen-400"));
  const b = await FontShelf.create(fontPayload("sans-400"));
  assert.equal(a.font("sans-400"), b.font("sans-400"));
  assert.equal(b.has("pen-400"), false);
  assert.equal(a.has("pen-400"), true);
  // 다른 바이트를 같은 열쇠로(앱에서는 생기지 않는다 — 열쇠마다 한 파일) → 새로 푼다
  const c = await FontShelf.create({ "sans-400": fontPayload("serif-400")["serif-400"]! });
  assert.notEqual(c.font("sans-400"), a.font("sans-400"));
  assert.equal(c.font("sans-400").postscriptName, "NotoSerifKR-Regular");
  // 감싼 fontkit: 짐의 바이트(같은 배열)를 받으면 푼 글꼴을 그대로 돌려준다
  const d = await FontShelf.create(fontPayload("sans-400"));
  assert.equal(await d.fontkit().create(d.bytes("sans-400")), d.font("sans-400"));
  assert.equal(FONT_TAGS["sans-400"], "MPSNSR");
  assert.deepEqual(Object.values(FONT_TAGS), ["MPSNSR", "MPSNSB", "MPSRFR", "MPSRFB", "MPPENR"]);
});

// ── 수정 1회차(과제 7 검토 I1·M3·M7) ──

test("끝 공백 뒤 폭 0 글자: 줄 너비에 공백이 들지 않는다(오른쪽 정렬이 밀리지 않는다) — 검토 M3", async () => {
  const shelf = await shelfP;
  const plain = layoutText(input("끝.", { align: "right" }), shelf);
  for (const t of ["끝. \u00AD", "끝. \u200B", "끝. \u200D"]) {
    const l = layoutText(input(t, { align: "right" }), shelf);
    assert.equal(l.lines.length, 1, JSON.stringify(t));
    assert.equal(l.lines[0]!.width, plain.lines[0]!.width, JSON.stringify(t));
    assert.equal(l.lines[0]!.x, plain.lines[0]!.x, JSON.stringify(t));
  }
});

test("같은 입력의 배치는 워커 캐시에서 같은 결과를 돌려준다. 너비·크기·정렬·글·글꼴이 하나라도 다르면 새로 잰다 — 검토 I1", async () => {
  const shelf = await shelfP;
  const i = input("캐시 시험 글 가나다라마바사 abc", { width: 60 });
  const a = layoutText(i, shelf);
  assert.equal(layoutText({ ...i }, shelf), a, "같은 입력 → 같은 결과 객체");
  // 앞 시험이 같은 열쇠에 다른 바이트를 넣었을 수 있어 선반 둘을 여기서 잇달아 만든다
  const s1 = await FontShelf.create(fontPayload(...ALL));
  const b = layoutText(i, s1);
  assert.equal(layoutText(i, await FontShelf.create(fontPayload(...ALL))), b, "선반을 새로 만들어도(같은 바이트) 캐시");
  for (const over of [{ width: 61 }, { size: 13 }, { align: "center" as const }, { lineHeight: 1.5 }, { text: "캐시 시험 글 가나다라마바사 abd" }, { font: "sans-700" as const }]) {
    const b = layoutText({ ...i, ...over }, shelf);
    assert.notEqual(b, a, JSON.stringify(over));
  }
});

test("리가처가 있는 라틴 낱말(office·ffi·ﬁ)도 줄 너비 = pdf-lib 가 찍는 폭 — 줄 나눔이 낱말 단위로 재는 어림과 맞춘다", async () => {
  const shelf = await shelfP;
  const doc = await PDFDocument.create();
  doc.registerFontkit(shelf.fontkit());
  for (const font of ["sans-400", "serif-700"] as const) {
    const pdfFont = await doc.embedFont(shelf.bytes(font), { subset: true });
    for (const w of [40, 80, 160, 1000]) {
      const l = layoutText(input("office affine ﬁx waffle fjord efficient 가나 ffi", { font, width: w }), shelf);
      for (const line of l.lines) {
        const want = line.runs.reduce((acc, r) => acc + pdfFont.widthOfTextAtSize(r.text, 12), 0);
        assert.ok(Math.abs(line.width - want) < 1e-9, `${font} ${w}: ${line.width} ≠ ${want}`);
        assert.ok(line.width <= w + 1e-9 || line.runs.map((r) => r.text).join("").length <= 2, `${font} ${w}: ${line.width}`);
      }
    }
  }
});

test("잘리거나 망가진 글꼴 바이트 → font-unavailable(fontkit 이 표를 쓸 때 풀며 던지는 오류도) — 검토 M7", async () => {
  const code = (e: unknown) => isEngineError(e) && e.code === "font-unavailable";
  const full = fontPayload("sans-400")["sans-400"]!;
  for (const cut of [5_000, 200_000, full.byteLength - 100_000]) {
    const bytes = full.slice(0, cut);
    await assert.rejects(
      (async () => layoutText(input("가나다 abc ①"), await FontShelf.create({ "sans-400": bytes })))(),
      code,
      String(cut),
    );
  }
});

// ── 수정 2회차(과제 7 재검토 M-a·M-b·M-d·M-e) ──

/** 참조: 정확한 폭만 쓰는 줄 나눔. 글자마다 글꼴을 고르고 같은 글꼴 덩어리를 fontkit layout 으로 찍은 advanceWidth 합(엔진과 따로 짬) */
function referenceLines(text: string, font: FontKey, size: number, width: number, shelf: FontShelf): { drawn: string; width: number }[] {
  const IGN = /\p{Default_Ignorable_Code_Point}/u;
  const sel = (c: string): boolean => /[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/u.test(c);
  const chosen = shelf.font(font), fb = shelf.font("sans-400");
  const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const runs = (s: string): { f: FontKey; t: string; miss: boolean }[] => {
    const out: { f: FontKey; t: string; miss: boolean }[] = [];
    for (const { segment: g } of seg.segment(s)) {
      const chars = Array.from(g);
      const kept = chars.filter((c) => !IGN.test(c));
      if (kept.length === 0) continue;
      const drawn = chars.filter((c) => sel(c) || !IGN.test(c)).join("");
      const has = (f: typeof chosen): boolean => kept.every((c) => f.hasGlyphForCodePoint(c.codePointAt(0)!));
      const [f, miss]: [FontKey, boolean] = has(chosen) ? [font, false] : has(fb) ? ["sans-400", false] : [font, true];
      const last = out.at(-1);
      if (last && last.f === f && last.miss === miss) last.t += drawn;
      else out.push({ f, t: drawn, miss });
    }
    return out;
  };
  const exact = (s: string): number => runs(s).reduce((acc, r) => {
    const f = shelf.font(r.f);
    return acc + f.layout(r.t).glyphs.reduce((a, g) => a + g.advanceWidth * (1000 / f.unitsPerEm), 0) * (size / 1000);
  }, 0);
  return wrapText(printable(text), width, exact).map((l) => ({ drawn: runs(l.text).map((r) => r.t).join(""), width: l.width }));
}

const engineLines = (l: TextLayout) => l.lines.map((x) => ({ drawn: x.runs.map((r) => r.text).join(""), width: x.width }));

test("엔진 줄 나눔 = 정확한 폭만 쓴 참조(어림이 갈리는 글자: 낱자 종성 \u11A8·\u1161, 합자, 커닝, 공백) — 재검토 M-a·M-b", async () => {
  const shelf = await shelfP;
  // 재검토가 찾은 사례: 어림 28.40, 정확 19.20 — 한 줄에 든다
  const junction = layoutText({ text: "가豈\u11A8", font: "sans-400", size: 10, lineHeight: 1.4, align: "left", width: 19.21 }, shelf);
  assert.deepEqual(engineLines(junction), referenceLines("가豈\u11A8", "sans-400", 10, 19.21, shelf));
  assert.equal(junction.lines.length, 1);
  let s = 11;
  const rnd = (n: number): number => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32) * n | 0;
  const pool = ["가", "豈", "\u11A8", "\u1161", "l", "낙", "AV", "To", "office", "ﬁ", " ", " ", "…", "。", "カ", "①", "😀", "e\u0301", "\u200B", "!!!", "W", "가 나"];
  for (let k = 0; k < 600; k++) {
    const font = ALL[rnd(ALL.length)]!;
    const size = 6 + rnd(30);
    let text = "";
    for (let i = rnd(30); i > 0; i--) text += pool[rnd(pool.length)];
    const width = rnd(2000) / 10;
    const got = engineLines(layoutText({ text, font, size, lineHeight: 1.4, align: "left", width }, shelf));
    assert.deepEqual(got, referenceLines(text, font, size, width, shelf), JSON.stringify({ text, font, size, width }));
  }
});

test("배치 결과는 얼려서 내준다(캐시를 나눠 쓰는 다음 요청이 오염되지 않게) — 재검토 M-e", async () => {
  const shelf = await shelfP;
  const l = layoutText(input("얼림 시험 abc 가나다", { width: 50 }), shelf);
  assert.ok(Object.isFrozen(l) && Object.isFrozen(l.lines) && l.lines.every((x) => Object.isFrozen(x) && Object.isFrozen(x.runs) && x.runs.every(Object.isFrozen)));
});

test("fontkit 호출이 던진 오류만 font-unavailable 이고, 우리 코드의 오류(글꼴과 무관)는 그대로 나간다 — 재검토 M-d", async () => {
  const shelf = await shelfP;
  const font = shelf.font("pen-400") as unknown as { layout: (t: string) => unknown };
  const origLayout = font.layout;
  font.layout = () => {
    throw new TypeError("글꼴 표가 망가짐");
  };
  try {
    assert.throws(() => layoutText(input("fontkit 오류 시험 1", { font: "pen-400" }), shelf), (e: unknown) => isEngineError(e) && e.code === "font-unavailable");
  } finally {
    font.layout = origLayout;
  }
  const seg = graphemeSegmenter as unknown as { segment: (s: string) => unknown };
  const origSegment = seg.segment;
  seg.segment = () => {
    throw new RangeError("우리 쪽 버그");
  };
  try {
    assert.throws(() => layoutText(input("우리 오류 시험 2", { font: "pen-400" }), shelf), (e: unknown) => e instanceof RangeError);
  } finally {
    seg.segment = origSegment;
  }
});

test("FontShelf: fontkit 이 던진 오류만 font-unavailable, 글리프 맞추기(우리 코드)의 오류는 그대로 나간다 — 재검토 m4", async () => {
  // 다른 바이트를 같은 열쇠로 주어 새로 풀게 한다. 대표 글자 고르기가 부르는 String.prototype.normalize 를 잠시 망가뜨린다
  const orig = String.prototype.normalize;
  String.prototype.normalize = function () {
    throw new RangeError("우리 쪽 버그");
  };
  try {
    await assert.rejects(FontShelf.create({ "pen-400": fontPayload("sans-400")["sans-400"] }), (e: unknown) => e instanceof RangeError);
  } finally {
    String.prototype.normalize = orig;
  }
});
