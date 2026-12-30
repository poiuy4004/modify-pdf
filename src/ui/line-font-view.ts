// 글꼴 고르기 자리(4단계 C 과제 11 — 계획 D19·D22·Global 7, 스펙 5.2·5.6·7.3)가 흐름 상태(FontChoiceState)에서 무엇을 보일지 — 순수 함수.
//  judging → 진행률 바. 값은 고르기 한 번 전체 기준: 흐름이 바깥 차례 unit(보유 후보 × 조각 — 수정 1 I1)을 실어 주므로
//  ((unit.at − 1) + ((at − 1) + done/total) / 3) / unit.of 로 센다 — 후보·조각이 바뀌어 단계가 1 부터 다시 와도 값은 줄지 않는다. 바닥값(floor)은
//  안전망으로만 둔다. 글은 "‘이름’ 견주는 중 n/N — 단계 a/3 읽기·견주기·전체 견주기"(차례가 하나면 n/N 을 뺀다). 끝남 문구는 마지막 차례의
//  단계 3 이 끝났을 때만 — 일이 남았으면 막대(1 미만)와 [취소]를 둔다
//  / ask → 단추 셋(이 PC 는 localAvailable 일 때만) + 찾지 못함·거절 문구 / pick-local·pick-face → 목록 / chosen → 고른 글꼴 + [글꼴 바꾸기]
//  / failed → 문구 + [다시 시도] / loading-owned → 대체 글꼴 받기(FontProgress) / idle → 숨김. 보유 후보 판정의 받기는 judging 의 fetch 걸음
//  (그 후보 칸의 앞 띠 FETCH_SHARE, 글 "‘이름’ 받는 중 n/N", 알림은 판정 일 전체에서 한 문구 — 과제 13 수정 1).
// 초안 쪽: 미리 판정이 glyph-missing + needs 일 때 고르기를 시작하고(fontNeeds·needsSig), 새 판정이 글꼴을 필요로 하지 않으면 걷는다(chooserShown).
import type { FontChoiceState } from "../app/line-font-flow.ts";
import { LINE_TAG_TEXT } from "../app/line-text.ts";
import type { FontTag } from "../core/glyph-font-key.ts";
import type { GlyphNeed } from "../core/line-info.ts";
import type { FontKey } from "../core/objects.ts";
import { faceName } from "../app/line-font-decide.ts";
import type { LineDraft } from "./line-session.ts";
import type { LineJudgement } from "../core/line-info.ts";
import { uncoveredSlots } from "../app/line-font-cover.ts";

export const FONT_CHOOSER_TEXT = {
  judging: "글꼴을 견주는 중",
  judgingNote: "글꼴을 견주는 중 — 큰 글꼴은 몇십 초 걸릴 수 있습니다",
  steps: ["읽기", "견주기", "전체 견주기"] as const,
  judged: "글꼴 견주기를 마쳤습니다",
  ask: "이 문서에 없는 글자를 넣을 글꼴을 고르세요",
  local: "이 PC 의 글꼴에서 찾기",
  file: "글꼴 파일 올리기",
  fallback: (name: string) => `다른 글꼴로 넣기(‘${name}’)`,
  fileNote: "글꼴의 사용 조건은 사용자가 확인해야 합니다",
  chosen: (name: string, tag: FontTag) => `‘${name}’ 글꼴로 넣습니다(${LINE_TAG_TEXT[tag]})`,
  change: "글꼴 바꾸기",
  retry: "다시 시도",
  cancel: "취소",
  pickLocal: "이 PC 에서 찾은 글꼴 가운데 고르세요",
  pickFace: "글꼴 파일에 든 글꼴 가운데 고르세요",
  region: "새 글자를 넣을 글꼴",
  working: "처리하는 중",
} as const;

export type AskButton = "local" | "file" | "fallback";
export interface PickOption { readonly value: number; readonly name: string; readonly sub: string }

export type ChooserView =
  | { readonly kind: "hidden" }
  | { readonly kind: "owned-loading"; readonly key: FontKey }
  | { readonly kind: "judging"; readonly ratio: number; readonly label: string; readonly detail: string; readonly note: string; readonly announce: string }
  | { readonly kind: "judged"; readonly text: string }
  | { readonly kind: "ask"; readonly text: string; readonly buttons: readonly AskButton[]; readonly fallbackLabel: string; readonly fileNote: string; readonly note?: string; readonly announce: string }
  | { readonly kind: "pick"; readonly text: string; readonly options: readonly PickOption[]; readonly announce: string }
  | { readonly kind: "chosen"; readonly text: string; readonly announce: string }
  | { readonly kind: "failed"; readonly text: string; readonly announce: string };

type Judging = Extract<FontChoiceState, { step: "judging" }>;
/** 일이 남았을 때 막대가 넘지 않는 값(100% 는 끝났을 때만 — ProgressBar 는 내림으로 % 를 보인다) */
const BELOW_DONE = 0.999;

/** 보유 후보 칸 안에서 글꼴 받기가 차지하는 앞 띠(과제 13 수정 1 — 받기는 판정 일의 걸음). 받기가 없는 판정(사용자 글꼴)에는 띠가 없다 */
export const FETCH_SHARE = 0.25;

const stepIn = (s: Pick<Judging, "done" | "total">): number => (s.total > 0 ? Math.min(1, Math.max(0, s.done / s.total)) : 0);
const fetchIn = (f: NonNullable<Judging["fetch"]>): number => (f.total > 0 ? Math.min(1, Math.max(0, f.received / f.total)) : 1);
/** 받는 중(받기 걸음) */
const isFetching = (s: Judging): boolean => s.fetch !== undefined && fetchIn(s.fetch) < 1;

/** 판정 진행(0..1, 고르기 한 번 전체 기준 — 후보·조각·받기·단계마다 되감지 않는다) */
export function judgingRatio(s: Judging): number {
  const of = Math.max(1, s.unit.of);
  const at = Math.min(of, Math.max(1, s.unit.at));
  const steps = (s.at - 1 + stepIn(s)) / 3;
  const inner = s.fetch === undefined ? steps : FETCH_SHARE * fetchIn(s.fetch) + (1 - FETCH_SHARE) * steps;
  return (at - 1 + inner) / of;
}

/** 마지막 차례의 단계 3 이 끝났다 */
const judgingDone = (s: Judging): boolean => s.unit.at >= s.unit.of && s.at === 3 && s.total > 0 && s.done >= s.total;

const unitText = (unit: Judging["unit"]): string => (unit.of > 1 ? ` ${unit.at}/${unit.of}` : "");
const judgingDetail = (s: Judging): string =>
  (isFetching(s) ? `‘${s.name}’ 받는 중${unitText(s.unit)}` : `‘${s.name}’ 견주는 중${unitText(s.unit)} — 단계 ${s.at}/3 ${FONT_CHOOSER_TEXT.steps[s.at - 1]}`);

const barView = (ratio: number, detail: string): ChooserView =>
  ({ kind: "judging", ratio: Math.min(BELOW_DONE, ratio), label: FONT_CHOOSER_TEXT.judging, detail, note: FONT_CHOOSER_TEXT.judgingNote, announce: FONT_CHOOSER_TEXT.judging });

function judgingView(s: Judging, floor: number): ChooserView {
  if (judgingDone(s)) return { kind: "judged", text: FONT_CHOOSER_TEXT.judged };
  return barView(Math.max(floor, judgingRatio(s)), judgingDetail(s));
}

function askView(s: Extract<FontChoiceState, { step: "ask" }>): ChooserView {
  const buttons: AskButton[] = s.localAvailable ? ["local", "file", "fallback"] : ["file", "fallback"];
  const base = { kind: "ask", text: FONT_CHOOSER_TEXT.ask, buttons, fallbackLabel: FONT_CHOOSER_TEXT.fallback(s.fallback.name), fileNote: FONT_CHOOSER_TEXT.fileNote } as const;
  // 문구가 없어도 알린다(과제 13 — 판정 자리의 "넣을 수 없습니다"만 들리면 고를 수 있다는 것을 모른다)
  return s.note === undefined ? { ...base, announce: FONT_CHOOSER_TEXT.ask } : { ...base, note: s.note, announce: s.note };
}

/** 흐름 상태 → 보일 것. floor: 이 고르기 한 번 동안 보인 가장 큰 진행(되돌아가지 않게 — 부르는 쪽이 들고 있다) */
export function fontChoiceView(s: FontChoiceState, floor = 0): ChooserView {
  switch (s.step) {
    case "idle": return { kind: "hidden" };
    case "loading-owned": return { kind: "owned-loading", key: s.key };
    case "judging": return judgingView(s, floor);
    case "ask": return askView(s);
    case "pick-local": return { kind: "pick", text: FONT_CHOOSER_TEXT.pickLocal, announce: FONT_CHOOSER_TEXT.pickLocal, options: s.faces.map((f, i) => ({ value: i, name: f.fullName || f.postscriptName, sub: f.style })) };
    case "pick-face": return { kind: "pick", text: FONT_CHOOSER_TEXT.pickFace, announce: FONT_CHOOSER_TEXT.pickFace, options: s.faces.map((f) => ({ value: f.index, name: f.family || faceName(f), sub: f.family === "" ? "" : f.subfamily })) };
    case "chosen": {
      const text = FONT_CHOOSER_TEXT.chosen(s.choice.name, s.choice.tag);
      return { kind: "chosen", text, announce: text };
    }
    case "failed": return { kind: "failed", text: s.text, announce: s.text };
  }
}

/**
 * 고르기 자리의 알림 영역 글(과제 13 수정 1 I1): 영역은 Slot 이 늘 붙여 두고 글만 바꾼다(글을 든 채 새로 붙은 영역은 읽히지 않는다 — LiveStatus 관례).
 * 감춘 동안·첫 상태 전은 빈 글
 */
export function chooserAnnouncement(shown: boolean, s: FontChoiceState, floor: number): string {
  if (!shown) return "";
  const v = fontChoiceView(s, floor);
  return "announce" in v ? v.announce : "";
}

/** 미리 판정이 새 글자 때문에 거절됐고 어느 조각에 무엇이 없는지 안다(D20) — 흐려진 판정도(판정 중에 자리를 흔들지 않는다) */
export function fontNeeds(d: LineDraft): readonly GlyphNeed[] | null {
  const j = d.judgement;
  return j !== null && !j.ok && j.reason === "glyph-missing" && j.needs !== undefined && j.needs.length > 0 ? j.needs : null;
}

/** 고르기를 다시 시작할지 가르는 표지: 조각 열쇠들(글자가 늘어도 같은 조각이면 같은 고르기) */
export const needsSig = (needs: readonly GlyphNeed[]): string => needs.map((n) => n.slot.key).sort().join("|");

/**
 * 고르기 자리를 보일까: show / hide(그대로 두고 감춤) / reset(멈추고 처음으로). 새(흐리지 않은·쓰는 중) 판정이 글꼴을 필요로 하지 않으면 —
 * 고른 글꼴이 없으면 걷고, 있으면 새 글자가 없는 통과일 때만 감춘다(선택은 초안에 남는다 — 글을 다시 바꾸면 쓰인다)
 */
export function chooserShown(d: LineDraft, s: FontChoiceState): "show" | "hide" | "reset" {
  if (s.step === "idle") return "hide";
  const fresh = !d.stale && d.status === "editing";
  if (!fresh || fontNeeds(d) !== null) return "show";
  const j = d.judgement;
  if (d.font === undefined) return "reset";
  if (j === null) return "hide"; // 원래 글로 되돌렸다(판정을 걷음) — 고른 글꼴 문구를 감춘다(선택은 남는다, 수정 1 Minor 7)
  return j.ok && !((j.verdict.added ?? 0) > 0) ? "hide" : "show";
}

/** 고르기 한 번 동안의 진행 바닥: judging 이 오면 그 값과 견줘 큰 쪽(다른 상태는 그대로 — 후보 사이의 받기·판정이 이어 적는다) */
export const nextFloor = (floor: number, s: FontChoiceState): number => (s.step === "judging" ? Math.max(floor, judgingRatio(s)) : floor);

/**
 * 고른 글꼴이 견준 적 없는 조각에 새 글자가 들어간 판정(과제 11 수정 2 I2): 그 판정을 glyph-missing 으로 바꾼다 — needs 는 새 글자를 넣은 조각
 * 모두(고를 때의 조각 + 넘은 조각), char 는 넘은 조각의 첫 글자. 판정 자리는 "가져온 글자"를 보이지 않고 끝내기는 막히며(finishBlocked), 조각 표지가
 * 바뀌어 고르기가 그 조각들로 다시 시작한다(기억·판정이 갈래를 정한다 — D19). 넘지 않았으면 j 그대로
 */
export function coverChoice(d: Pick<LineDraft, "font" | "fontSlots">, j: LineJudgement): LineJudgement {
  const out = uncoveredSlots(j, d.font, d.fontSlots);
  if (out === null || !j.ok) return j;
  return { ok: false, reason: "glyph-missing", char: out[0]!.chars[0]!, needs: j.addedSlots! };
}
