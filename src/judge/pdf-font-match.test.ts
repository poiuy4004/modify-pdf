// 4단계 C 과제 2(계획 개정 1, 검토 수정 1): PDF.js 폰트 → 조각 잇기와 판정 입력 짓기(sampleFromPdf).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SlotSide } from "../core/glyph-sample.ts";
import { NO_FONT_WHY, sampleFromPdf, PRECISION_WHY, type PdfFont, type PdfGlyphTable } from "./pdf-font-match.ts";

const sq = [["M", 0, 0], ["L", 0.5, 0], ["L", 0.5, 0.5], ["Z"]] as const;
const font = (loadedName: string, name: string | null, widths: readonly number[], missingFile = false): PdfFont => ({
  loadedName, name, missingFile, glyphs: widths.map((w, i) => ({ code: 10 + i, unicode: String.fromCharCode(65 + i), width: w, path: sq as never })),
});
const table = (fonts: PdfFont[], float16 = 0): PdfGlyphTable => ({ fonts, float16, float32: 4 });
const slot = (widths: readonly (number | null)[], o: { identity?: boolean; names?: string[]; nonEmbedded?: string[] } = {}): SlotSide => ({
  names: o.names ?? ["AAAAAA+Nanum"], nonEmbeddedNames: o.nonEmbedded ?? [], identity: o.identity ?? false,
  widths: widths.map((width, i) => ({ code: 10 + i, bytes: o.identity ? 2 : 1, width })),
});
const linked = (r: ReturnType<typeof sampleFromPdf>) => (r.ok ? r.font : r.why);

test("정확히 같은 이름이 있으면 그것만 — 폭은 폭 표 값", () => {
  const r = sampleFromPdf(table([font("g1", "BBBBBB+Nanum", [500, 510, 520, 530]), font("g2", "AAAAAA+Nanum", [600, 600, 600, 600]), font("g3", "Other", [500, 510, 520, 530])]), slot([500.4, 510, 520, 530]));
  assert.ok(r.ok);
  assert.deepEqual([r.font, r.agree, r.total], ["g2", 0, 4]);
  assert.deepEqual(r.sample.glyphs.map((g) => g.width), [500.4, 510, 520, 530]);
  assert.deepEqual(r.sample.glyphs.map((g) => [g.code, g.bytes, g.text]), [[10, 1, "A"], [11, 1, "B"], [12, 1, "C"], [13, 1, "D"]]);
  assert.equal(r.sample.identity, false);
  assert.equal(r.sample.glyphs[0]!.cid, undefined);
});

test("부분 글꼴 둘(꼬리표만 다름)·폭 같음: 정확히 같은 이름의 것 — PDF.js 가 먼저 낸 다른 부분 글꼴이 아니다", () => {
  const fonts = [font("g1", "BBBBBB+Foo", [1000, 1000]), font("g2", "AAAAAA+Foo", [1000, 1000])];
  assert.equal(linked(sampleFromPdf(table(fonts), slot([1000, 1000], { names: ["AAAAAA+Foo"] }))), "g2");
  assert.equal(linked(sampleFromPdf(table(fonts), slot([1000, 1000], { names: ["BBBBBB+Foo"] }))), "g1");
});

test("내장 ABCDEF+Arial 조각 vs 내장되지 않은 Arial 만: unknown — 대체 글꼴로 잇지 않는다", () => {
  assert.deepEqual(sampleFromPdf(table([font("g1", "Arial", [500, 510])]), slot([500, 510], { names: ["ABCDEF+Arial"] })), { ok: false, why: NO_FONT_WHY });
  // 엔진이 내장되지 않은 사전 이름으로 알려 준 것은 꼬리표가 같아도 잇지 않는다(이름이 꼬리표까지 같으면 가릴 수 없어 unknown)
  const both = [font("g1", "Arial", [500, 510]), font("g2", "ABCDEF+Arial", [500, 510])];
  assert.equal(linked(sampleFromPdf(table(both), slot([500, 510], { names: ["ABCDEF+Arial"], nonEmbedded: ["Arial"] }))), "g2");
  assert.equal(linked(sampleFromPdf(table([font("g1", "Arial", [500])]), slot([500], { names: ["Arial"], nonEmbedded: ["Arial"] }))), NO_FONT_WHY);
  assert.equal(linked(sampleFromPdf(table([font("g1", "ABCDEF+Arial", [500], true)]), slot([500], { names: ["ABCDEF+Arial"] }))), NO_FONT_WHY, "missingFile");
});

test("정확히 같은 이름의 폰트가 있는데 모두 빠지면(내장되지 않은 이름과 같음) 꼬리표 뗀 이름으로 내려가지 않는다 — 다른 부분 글꼴로 잇지 않는다", () => {
  const tagged = [font("g1", "ABCDEF+Arial", [500, 510]), font("g2", "XYZXYZ+Arial", [500, 510])];
  assert.deepEqual(sampleFromPdf(table(tagged), slot([500, 510], { names: ["ABCDEF+Arial"], nonEmbedded: ["ABCDEF+Arial"] })), { ok: false, why: NO_FONT_WHY });
  const untagged = [font("g1", "Arial", [500, 510]), font("g2", "XYZXYZ+Arial", [500, 510])];
  assert.deepEqual(sampleFromPdf(table(untagged), slot([500, 510], { names: ["Arial"], nonEmbedded: ["Arial"] })), { ok: false, why: NO_FONT_WHY });
});

test("정확히 같은 이름이 없으면 꼬리표를 뗀 이름으로 — Type0 자손 이름도 받는다", () => {
  assert.equal(linked(sampleFromPdf(table([font("g1", "CCCCCC+Nanum", [500])]), slot([500]))), "g1", "꼬리표만 다른 하나");
  assert.equal(linked(sampleFromPdf(table([font("g1", "ABCDEF+Foo", [500])]), slot([500], { names: ["ABCDEF+Foo-Identity-H", "ABCDEF+Foo"] }))), "g1");
  assert.equal(linked(sampleFromPdf(table([font("g1", "Nanum", [500])]), slot([500], { names: ["Nanum"] }))), "g1", "꼬리표 없는 조각은 꼬리표 없는 이름도");
});

test("같은 이름 폰트가 하나면 폭이 안 맞아도 잇는다 — FontMatrix 로 바뀐 PDF.js 폭(Type1)도 폭은 폭 표에서", () => {
  const r = sampleFromPdf(table([font("g1", "AAAAAA+Nanum", [1769.48, 1769.48, 512])]), slot([864, 864, 250]));
  assert.ok(r.ok);
  assert.deepEqual([r.font, r.agree, r.total], ["g1", 0, 3]);
  assert.deepEqual(r.sample.glyphs.map((g) => g.width), [864, 864, 250]);
});

test("여럿이면 폭이 가장 많이 맞는 것, 같으면 먼저 낸 것", () => {
  const most = sampleFromPdf(table([font("g1", "AAAAAA+Nanum", [600, 600, 600]), font("g2", "AAAAAA+Nanum", [500, 510, 999])]), slot([500, 510, 520]));
  assert.equal(linked(most), "g2");
  const tie = sampleFromPdf(table([font("g1", "AAAAAA+Nanum", [500, 999]), font("g2", "AAAAAA+Nanum", [999, 510])]), slot([500, 510]));
  assert.equal(linked(tie), "g1");
});

test("폭 표에 없는 코드는 PDF.js 폭, Identity 는 cid = 코드", () => {
  const r = sampleFromPdf(table([font("g1", "AAAAAA+Nanum", [500, 510, 520])]), slot([500, 510, null], { identity: true }));
  assert.ok(r.ok);
  assert.deepEqual(r.sample.glyphs.map((g) => [g.width, g.cid, g.bytes]), [[500, 10, 2], [510, 11, 2], [520, 12, 2]]);
});

test("같은 이름이 없으면 unknown, Float16 경로가 하나라도 있으면 unknown(경로 정밀도)", () => {
  assert.deepEqual(sampleFromPdf(table([font("g1", "Other", [500])]), slot([500])), { ok: false, why: NO_FONT_WHY });
  assert.deepEqual(sampleFromPdf(table([font("g1", "AAAAAA+Nanum", [500])], 1), slot([500])), { ok: false, why: PRECISION_WHY });
});
