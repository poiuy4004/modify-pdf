// 4단계 C 과제 11: 글꼴 고르기 자리(입력 칸 아래)가 흐름 상태에서 무엇을 보일지 — 순수 함수.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { FontChoiceState } from "../app/line-font-flow.ts";
import { FONT_FLOW_TEXT } from "../app/line-font-text.ts";
import type { FaceInfo } from "../judge/font-inspect.ts";
import type { LocalFace } from "../app/local-fonts.ts";
import type { LineJudgement, GlyphNeed, LineInfo } from "../core/line-info.ts";
import { lineInfoOf } from "../core/test-support/line-info.ts";
import type { LineDraft } from "./line-session.ts";
import { chooserAnnouncement, chooserShown, coverChoice, FETCH_SHARE, FONT_CHOOSER_TEXT, fontChoiceView, fontNeeds, judgingRatio, needsSig, nextFloor, type ChooserView } from "./line-font-view.ts";

const FB = { key: "owned:sans-400", name: "본고딕 보통" } as const;
const judging = (at: 1 | 2 | 3, done: number, total: number, unit = { at: 1, of: 1 }, name = "나눔명조"): Extract<FontChoiceState, { step: "judging" }> =>
  ({ step: "judging", at, done, total, name, unit });
const as = <K extends ChooserView["kind"]>(v: ChooserView, kind: K): Extract<ChooserView, { kind: K }> => {
  assert.equal(v.kind, kind);
  return v as Extract<ChooserView, { kind: K }>;
};

test("judging: 값 = ((unit.at − 1) + ((at − 1) + done/total) / 3) / unit.of — total 0 이면 그 단계의 시작, done 이 total 을 넘어도 그 단계 끝까지", () => {
  assert.equal(judgingRatio(judging(1, 0, 0)), 0);
  assert.equal(judgingRatio(judging(1, 5, 10)), 0.5 / 3);
  assert.equal(judgingRatio(judging(2, 0, 0)), 1 / 3);
  assert.equal(judgingRatio(judging(3, 3, 4)), (2 + 0.75) / 3);
  assert.equal(judgingRatio(judging(2, 12, 10)), 2 / 3);
  assert.equal(judgingRatio(judging(1, 0, 0, { at: 2, of: 4 })), 1 / 4, "둘째 차례의 시작 = 앞 차례 몫");
  assert.equal(judgingRatio(judging(3, 3, 3, { at: 1, of: 2 })), 1 / 2);
});

test("judging: 이름표 '글꼴을 견주는 중', '‘이름’ 견주는 중 n/N — 단계 a/3 그 이름'(차례가 하나면 n/N 을 뺀다), 오래 걸림 안내", () => {
  const v = as(fontChoiceView(judging(2, 1, 4)), "judging");
  assert.equal(v.label, "글꼴을 견주는 중");
  assert.equal(v.detail, "‘나눔명조’ 견주는 중 — 단계 2/3 견주기");
  assert.equal(as(fontChoiceView(judging(1, 0, 0, { at: 2, of: 4 }, "본명조 굵게")), "judging").detail, "‘본명조 굵게’ 견주는 중 2/4 — 단계 1/3 읽기");
  assert.equal(as(fontChoiceView(judging(3, 0, 1, { at: 4, of: 4 })), "judging").detail, "‘나눔명조’ 견주는 중 4/4 — 단계 3/3 전체 견주기");
  assert.equal(v.note, "글꼴을 견주는 중 — 큰 글꼴은 몇십 초 걸릴 수 있습니다");
  assert.equal(v.ratio, (1 + 0.25) / 3);
});

test("judging 단조 안전망: 바닥값 아래로 내려가지 않는다", () => {
  assert.equal(as(fontChoiceView(judging(1, 0, 0), 0.8), "judging").ratio, 0.8);
  assert.equal(as(fontChoiceView(judging(3, 1, 2), 0.2), "judging").ratio, 2.5 / 3);
});

test("judging 끝남: 마지막 차례의 단계 3 이 끝났을 때만 곧바로 끝남 문구. 바닥값이 1 이어도 일이 남았으면 막대·[취소]를 둔다", () => {
  assert.deepEqual(fontChoiceView(judging(3, 4, 4)), { kind: "judged", text: FONT_CHOOSER_TEXT.judged });
  assert.deepEqual(fontChoiceView(judging(3, 4, 4, { at: 2, of: 2 })), { kind: "judged", text: FONT_CHOOSER_TEXT.judged });
  assert.equal(fontChoiceView(judging(3, 4, 4, { at: 1, of: 2 })).kind, "judging", "앞 후보의 단계 3 끝은 끝이 아니다");
  const v = as(fontChoiceView(judging(1, 0, 0, { at: 2, of: 2 }), 1), "judging");
  assert.ok(v.ratio < 1, "100% 를 보이지 않는다");
});

test("I1 나쁜 경우(검토): 앞 후보가 단계 3 을 끝까지 돈 뒤 다음 후보가 단계 1 부터 — 값은 줄지 않고, 글은 다음 후보·차례를 말하고, 끝남이 아니다", () => {
  const seq: FontChoiceState[] = [
    judging(1, 0, 0, { at: 1, of: 2 }, "본명조 보통"), judging(2, 1, 2, { at: 1, of: 2 }, "본명조 보통"), judging(3, 4, 4, { at: 1, of: 2 }, "본명조 보통"),
    { step: "loading-owned", key: "serif-700" },
    judging(1, 0, 0, { at: 2, of: 2 }, "본명조 굵게"), judging(2, 1, 2, { at: 2, of: 2 }, "본명조 굵게"), judging(3, 1, 4, { at: 2, of: 2 }, "본명조 굵게"),
  ];
  let floor = 0;
  const views: ChooserView[] = [];
  for (const s of seq) {
    floor = nextFloor(floor, s);
    views.push(fontChoiceView(s, floor));
  }
  const bars = views.filter((v): v is Extract<ChooserView, { kind: "judging" }> => v.kind === "judging");
  assert.equal(bars.length, 6, "끝남 문구가 끼지 않는다([취소]가 남는다)");
  for (let i = 1; i < bars.length; i++) assert.ok(bars[i]!.ratio >= bars[i - 1]!.ratio, `값이 되돌아갔다: ${bars.map((b) => b.ratio).join(", ")}`);
  assert.equal(bars[2]!.ratio, 0.5, "앞 후보 끝 = 절반");
  assert.equal(bars[3]!.ratio, 0.5, "다음 후보 시작도 절반(멈춘 것이 아니라 실제 값)");
  assert.equal(bars[3]!.detail, "‘본명조 굵게’ 견주는 중 2/2 — 단계 1/3 읽기");
  assert.ok(bars.every((b) => b.ratio < 1));
});

test("ask: 단추 셋(이 PC 는 localAvailable 일 때만), 문구, 파일 옆 사용 조건 안내, 대체 이름", () => {
  const v = as(fontChoiceView({ step: "ask", fallback: FB, localAvailable: true }), "ask");
  assert.equal(v.text, "이 문서에 없는 글자를 넣을 글꼴을 고르세요");
  assert.deepEqual(v.buttons, ["local", "file", "fallback"]);
  assert.equal(v.fallbackLabel, "다른 글꼴로 넣기(‘본고딕 보통’)");
  assert.equal(v.fileNote, "글꼴의 사용 조건은 사용자가 확인해야 합니다");
  assert.equal(v.note, undefined);
  assert.deepEqual(as(fontChoiceView({ step: "ask", fallback: FB, localAvailable: false }), "ask").buttons, ["file", "fallback"]);
  assert.equal(FONT_CHOOSER_TEXT.local, "이 PC 의 글꼴에서 찾기");
  assert.equal(FONT_CHOOSER_TEXT.file, "글꼴 파일 올리기");
});

test("ask + 찾지 못함/거절: 같은 자리에 문구(빈 결과 — 다음 길은 단추), 거절과 없음은 문구가 다르다, 알림으로 읽힌다", () => {
  const none = as(fontChoiceView({ step: "ask", fallback: FB, localAvailable: true, note: FONT_FLOW_TEXT.localNone }), "ask");
  assert.equal(none.note, "이 PC 에서 같은 이름의 글꼴을 찾지 못했습니다");
  assert.equal(none.announce, none.note);
  const denied = as(fontChoiceView({ step: "ask", fallback: FB, localAvailable: false, note: FONT_FLOW_TEXT.localDenied }), "ask");
  assert.notEqual(denied.note, none.note);
  assert.deepEqual(denied.buttons, ["file", "fallback"]);
  // 과제 13: 문구가 없는 묻기도 알린다 — 판정 자리의 "글자가 없어 넣을 수 없습니다"만 들리면 고를 수 있다는 것을 모른다(포커스는 입력 칸)
  assert.equal(as(fontChoiceView({ step: "ask", fallback: FB, localAvailable: true }), "ask").announce, "이 문서에 없는 글자를 넣을 글꼴을 고르세요");
});

test("judging·pick 도 알린다(과제 13): 견주기는 진행과 무관한 한 문구(값이 바뀔 때마다 다시 읽히지 않게), 목록은 그 안내", () => {
  const a = as(fontChoiceView(judging(1, 0, 0)), "judging");
  const b = as(fontChoiceView(judging(2, 5, 10, { at: 2, of: 2 })), "judging");
  assert.equal(a.announce, "글꼴을 견주는 중");
  assert.equal(b.announce, a.announce);
  const face: LocalFace = { postscriptName: "A", fullName: "A", family: "A", style: "Regular", read: async () => null };
  assert.equal(as(fontChoiceView({ step: "pick-local", faces: [face, face], pick: () => {} }), "pick").announce, FONT_CHOOSER_TEXT.pickLocal);
});

test("chosen: '‘이름’ 글꼴로 넣습니다(갈래 짧은 이름)' + [글꼴 바꾸기], 알림", () => {
  const v = as(fontChoiceView({ step: "chosen", choice: { key: "owned:serif-400", tag: "imported", name: "나눔명조" } }), "chosen");
  assert.equal(v.text, "‘나눔명조’ 글꼴로 넣습니다(가져온 글자)");
  assert.equal(v.announce, v.text);
  assert.equal(FONT_CHOOSER_TEXT.change, "글꼴 바꾸기");
  assert.equal(as(fontChoiceView({ step: "chosen", choice: { key: "owned:sans-400", tag: "fallback", name: "본고딕" } }), "chosen").text, "‘본고딕’ 글꼴로 넣습니다(대체 글꼴)");
  assert.equal(as(fontChoiceView({ step: "chosen", choice: { key: "owned:sans-400", tag: "same-name", name: "A" } }), "chosen").text, "‘A’ 글꼴로 넣습니다(같은 이름 글꼴)");
});

test("failed: 문구 + [다시 시도], 알림", () => {
  const v = as(fontChoiceView({ step: "failed", text: "글꼴을 견주지 못했습니다", retry: () => {} }), "failed");
  assert.equal(v.text, "글꼴을 견주지 못했습니다");
  assert.equal(v.announce, v.text);
  assert.equal(FONT_CHOOSER_TEXT.retry, "다시 시도");
});

test("pick-local: 목록(이름·하위 가족), 값은 차례", () => {
  const face = (fullName: string, style: string): LocalFace => ({ postscriptName: fullName.replace(/ /g, ""), fullName, family: "Nanum", style, read: async () => null });
  const v = as(fontChoiceView({ step: "pick-local", faces: [face("Nanum Myeongjo", "Regular"), face("Nanum Myeongjo Bold", "Bold")], pick: () => {} }), "pick");
  assert.equal(v.text, FONT_CHOOSER_TEXT.pickLocal);
  assert.deepEqual(v.options, [{ value: 0, name: "Nanum Myeongjo", sub: "Regular" }, { value: 1, name: "Nanum Myeongjo Bold", sub: "Bold" }]);
});

test("pick-face: 목록(가족 이름·하위 가족), 값은 얼굴 번호", () => {
  const f = (index: number, family: string, subfamily: string): FaceInfo => ({ index, postscriptName: `P${index}`, fullName: family === "" ? "" : `${family} ${subfamily}`, family, subfamily, embed: "installable", variable: false, glyphs: 10 });
  const v = as(fontChoiceView({ step: "pick-face", faces: [f(2, "A", "Regular"), f(5, "", "")], pick: () => {} }), "pick");
  assert.equal(v.text, FONT_CHOOSER_TEXT.pickFace);
  assert.deepEqual(v.options, [{ value: 2, name: "A", sub: "Regular" }, { value: 5, name: "P5", sub: "" }]);
});

test("idle 는 숨김, loading-owned 는 그 보유 글꼴의 받기 진행", () => {
  assert.deepEqual(fontChoiceView({ step: "idle" }), { kind: "hidden" });
  assert.deepEqual(fontChoiceView({ step: "loading-owned", key: "serif-400" }), { kind: "owned-loading", key: "serif-400" });
});

// ── 초안에서 글꼴 고르기를 언제 보이고 무엇을 넘길지 ──
const LINE: LineInfo = lineInfoOf({ line: 0, print: "0".repeat(16), text: "가나", box: [0, 0, 1, 1], order: 0, block: null, size: 10, fontName: "F", verdict: null, overAnnots: false });
const slot = (key: string) => ({ key, baseName: "NanumMyeongjo", embedded: true, kind: "type0", serif: true, bold: false, judgeable: true }) as const;
const NEEDS: readonly GlyphNeed[] = [{ slot: slot("s1:5 0"), chars: ["힣"] }, { slot: slot("s1:7 0"), chars: ["힣"] }];
const MISSING: LineJudgement = { ok: false, reason: "glyph-missing", char: "힣", needs: NEEDS };
const OK_ADDED: LineJudgement = { ok: true, verdict: { tags: ["imported"], erased: 0, overflow: false, added: 1, fontName: "나눔명조" }, unchanged: false };
const OK_PLAIN: LineJudgement = { ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: false };
const CHOICE = { key: "owned:serif-400", tag: "imported", name: "나눔명조" } as const;
const draft = (over: Partial<LineDraft> = {}): LineDraft => ({ page: "p", line: LINE, text: "가나힣", status: "editing", judgement: null, stale: false, progress: null, awaiting: null, ...over });

test("fontNeeds: glyph-missing 이고 needs 가 있을 때만(흐려진 판정도 — 판정 중에 자리를 흔들지 않는다)", () => {
  assert.equal(fontNeeds(draft({ judgement: MISSING })), NEEDS);
  assert.equal(fontNeeds(draft({ judgement: MISSING, stale: true })), NEEDS);
  assert.equal(fontNeeds(draft({ judgement: { ok: false, reason: "glyph-missing", char: "힣" } })), null, "needs 없음(glyph-type3 등)");
  assert.equal(fontNeeds(draft({ judgement: { ok: false, reason: "too-long" } })), null);
  assert.equal(fontNeeds(draft({ judgement: OK_ADDED })), null);
  assert.equal(fontNeeds(draft()), null);
});

test("needsSig: 조각 열쇠만(글자가 늘어도 같은 조각이면 다시 고르지 않는다), 차례와 무관", () => {
  assert.equal(needsSig(NEEDS), needsSig([...NEEDS].reverse()));
  assert.equal(needsSig([{ ...NEEDS[0]!, chars: ["힣", "뷁"] }, NEEDS[1]!]), needsSig(NEEDS));
  assert.notEqual(needsSig(NEEDS.slice(0, 1)), needsSig(NEEDS));
});

test("chooserShown: 고르는 중·고르기 필요면 보이고, 새 판정이 글꼴을 필요로 하지 않으면 걷는다", () => {
  const ask: FontChoiceState = { step: "ask", fallback: FB, localAvailable: true };
  assert.equal(chooserShown(draft({ judgement: MISSING }), ask), "show");
  assert.equal(chooserShown(draft({ judgement: OK_PLAIN }), ask), "reset", "글자를 지워 새 글자가 없어짐");
  assert.equal(chooserShown(draft({ judgement: OK_PLAIN, stale: true }), ask), "show", "흐린 판정 — 아직 모른다");
  assert.equal(chooserShown(draft({ judgement: OK_PLAIN, status: "judging" }), ask), "show");
  assert.equal(chooserShown(draft({ judgement: null, text: "가나" }), ask), "reset", "원래 글로 돌아감");
  assert.equal(chooserShown(draft({ judgement: MISSING }), { step: "idle" }), "hide");
});

test("chooserShown: 고른 글꼴이 있으면 걷지 않는다 — 새 글자가 없는 새 판정에서는 숨기기만(선택은 남는다)", () => {
  const chosen: FontChoiceState = { step: "chosen", choice: CHOICE };
  assert.equal(chooserShown(draft({ font: CHOICE, judgement: OK_ADDED }), chosen), "show");
  assert.equal(chooserShown(draft({ font: CHOICE, judgement: OK_PLAIN }), chosen), "hide");
  assert.equal(chooserShown(draft({ font: CHOICE, judgement: { ok: false, reason: "font-lacks", char: "힣" } }), chosen), "show", "고른 글꼴에 없는 글자 — [글꼴 바꾸기]");
});

test("Minor 7: 원래 글로 되돌린 초안(판정 없음·흐리지 않음)에는 고른 글꼴 문구를 감춘다(선택은 남는다)", () => {
  const chosen: FontChoiceState = { step: "chosen", choice: CHOICE };
  assert.equal(chooserShown(draft({ font: CHOICE, judgement: null, text: "가나" }), chosen), "hide");
  assert.equal(chooserShown(draft({ font: CHOICE, judgement: null, stale: true }), chosen), "show", "판정을 기다리는 중");
});

// ---- 과제 11 수정 2(I2): 고른 글꼴을 견준 적 없는 조각에 새 글자 ----
const SLOT_A = { key: "a:1 0 R", baseName: "NotoSerifKR-Regular", embedded: true, kind: "type0", serif: false, bold: false, judgeable: true } as const;
const SLOT_B = { ...SLOT_A, key: "a:2 0 R", baseName: "NotoSansKR-Regular" } as const;
const ADDED_AB: LineJudgement = { ...OK_ADDED, addedSlots: [{ slot: SLOT_A, chars: ["힣"] }, { slot: SLOT_B, chars: ["뷁"] }] } as LineJudgement;

test("coverChoice: 새 글자의 조각이 고를 때의 조각을 넘으면 그 판정을 glyph-missing(needs = 새 글자의 조각 모두, char = 넘은 조각의 첫 글자)으로 — 가져온 글자를 보이지 않고 고르기를 다시", () => {
  const j = coverChoice({ font: CHOICE, fontSlots: ["a:1 0 R"] }, ADDED_AB);
  assert.ok(!j.ok && j.reason === "glyph-missing");
  assert.equal(j.char, "뷁");
  assert.deepEqual(j.needs!.map((n) => n.slot.key), ["a:1 0 R", "a:2 0 R"]);
  assert.deepEqual(fontNeeds(draft({ font: CHOICE, judgement: j })), j.needs, "고르기가 그 조각들로 다시 시작한다");
  assert.notEqual(needsSig(j.needs!), needsSig([{ slot: SLOT_A, chars: ["힣"] }]), "조각 표지가 바뀌어 자동 시작이 다시 돈다");
});

test("coverChoice: 조각 안이면·대체 갈래면·글꼴 선택이 없으면·거절이면 그대로. 조각 목록이 없으면(모름) 넘은 것으로 본다", () => {
  assert.equal(coverChoice({ font: CHOICE, fontSlots: ["a:1 0 R", "a:2 0 R"] }, ADDED_AB), ADDED_AB);
  assert.equal(coverChoice({ font: { ...CHOICE, tag: "fallback" }, fontSlots: ["a:1 0 R"] }, ADDED_AB), ADDED_AB);
  assert.equal(coverChoice({}, ADDED_AB), ADDED_AB);
  assert.equal(coverChoice({ font: CHOICE, fontSlots: ["a:1 0 R"] }, OK_ADDED), OK_ADDED, "addedSlots 가 없는 답");
  const refused: LineJudgement = { ok: false, reason: "font-lacks", char: "뷁" };
  assert.equal(coverChoice({ font: CHOICE, fontSlots: [] }, refused), refused);
  assert.equal(coverChoice({ font: CHOICE }, ADDED_AB).ok, false);
});

// ── 과제 13 수정 1 m1: 판정 일 안의 보유 글꼴 받기는 판정의 걸음(한 막대·한 알림) ──
const fetching = (key: "serif-400" | "serif-700", received: number, total: number, unit: { at: number; of: number }, name: string): FontChoiceState =>
  ({ step: "judging", at: 1, done: 0, total: 0, name, unit, fetch: { key, received, total } });
const judgedAfter = (at: 1 | 2 | 3, done: number, total: number, unit: { at: number; of: number }, name: string, key: "serif-400" | "serif-700"): FontChoiceState =>
  ({ ...judging(at, done, total, unit, name), fetch: { key, received: 100, total: 100 } });

test("m1 받기 접기: 앞 후보 판정 끝 근처 → 다음 후보 받기 0..total → 다음 후보 판정 — 값은 줄지 않고, 보기는 늘 judging, 알림은 한 값", () => {
  const u1 = { at: 1, of: 2 }, u2 = { at: 2, of: 2 };
  const seq: FontChoiceState[] = [
    fetching("serif-400", 0, 100, u1, "본명조 보통"), fetching("serif-400", 60, 100, u1, "본명조 보통"),
    judgedAfter(1, 0, 0, u1, "본명조 보통", "serif-400"), judgedAfter(3, 900, 1000, u1, "본명조 보통", "serif-400"),
    fetching("serif-700", 0, 100, u2, "본명조 굵게"), fetching("serif-700", 30, 100, u2, "본명조 굵게"), fetching("serif-700", 100, 100, u2, "본명조 굵게"),
    judgedAfter(1, 0, 0, u2, "본명조 굵게", "serif-700"), judgedAfter(2, 3, 6, u2, "본명조 굵게", "serif-700"),
  ];
  let floor = 0;
  const views = seq.map((st) => fontChoiceView(st, (floor = nextFloor(floor, st))));
  assert.deepEqual([...new Set(views.map((v) => v.kind))], ["judging"]);
  const bars = views as Extract<ChooserView, { kind: "judging" }>[];
  for (let i = 1; i < bars.length; i++) assert.ok(bars[i]!.ratio >= bars[i - 1]!.ratio, `값이 되돌아갔다: ${bars.map((b) => b.ratio).join(", ")}`);
  assert.deepEqual([...new Set(bars.map((b) => b.announce))], [FONT_CHOOSER_TEXT.judging]);
  assert.equal(bars[4]!.detail, "‘본명조 굵게’ 받는 중 2/2");
  assert.equal(bars[0]!.detail, "‘본명조 보통’ 받는 중 1/2");
  assert.equal(bars[4]!.ratio, Math.max(bars[3]!.ratio, 0.5), "다음 후보의 띠는 그 칸의 시작에서");
  assert.equal(bars[5]!.ratio, (1 + FETCH_SHARE * 0.3) / 2, "받은 바이트 / 전체 바이트를 그 후보 칸의 앞 띠로");
});

test("m1 이미 받은 글꼴은 받기 띠를 곧바로 채운다(판정 첫 상태 = 칸 시작 + 받기 몫)", () => {
  const v = as(fontChoiceView(judgedAfter(1, 0, 0, { at: 1, of: 2 }, "본명조 보통", "serif-400")), "judging");
  assert.equal(v.ratio, FETCH_SHARE / 2);
  assert.equal(v.detail, "‘본명조 보통’ 견주는 중 1/2 — 단계 1/3 읽기");
});

// ── 과제 13 수정 1 I1: 고르기 자리 알림 영역은 늘 붙어 있고 글만 바뀐다 ──
test("I1 영역 글: 첫 상태 전(idle·숨김)은 빈 글, 곧바로 묻기·기억으로 곧바로 고름이 오면 그 글", () => {
  assert.equal(chooserAnnouncement(false, { step: "idle" }, 0), "");
  assert.equal(chooserAnnouncement(true, { step: "ask", fallback: FB, localAvailable: true }, 0), FONT_CHOOSER_TEXT.ask);
  const chosen: FontChoiceState = { step: "chosen", choice: { key: "owned:serif-400", tag: "imported", name: "본명조 보통" } };
  assert.equal(chooserAnnouncement(true, chosen, 0), "‘본명조 보통’ 글꼴로 넣습니다(가져온 글자)");
  assert.equal(chooserAnnouncement(false, chosen, 0), "", "감춘 동안은 비운다");
});
