// 글꼴 고르기 훅(useLineFontChoice)의 상태 상자 — 순수 함수(4단계 C 과제 11 수정 1 Minor 8).
//  동작 하나 = 고르기 한 번: beginBox 가 동작 번호를 올리고 바닥값을 0 으로. 흐름이 낸 상태는 그 동작 번호가 지금 것일 때만 받는다(acceptState —
//  끊은 앞 동작의 늦은 상태는 버린다. [취소]는 같은 동작을 끊으므로 흐름이 내는 ask 를 받는다). chosen 은 끊기지 않은 지금 동작의 것만 초안에
//  담는다(chosenOf). 동작의 출처(자동 시작·단추)는 beginBox 의 인자로만 받아 단추 안 스피너(busy)를 정한다 — 상자에 남기지 않는다
//  (과제 13 수정 1 뒤 읽는 곳이 없어 과제 14 에서 필드를 뺐다).
import type { FontChoiceState } from "../app/line-font-flow.ts";
import type { LineFontChoice } from "../core/glyph-font-key.ts";
import type { FontKey } from "../core/objects.ts";
import type { GlyphNeed } from "../core/line-info.ts";
import { nextFloor, type AskButton } from "./line-font-view.ts";

export type ChoiceOrigin = "auto" | AskButton;

export interface ChoiceBox {
  readonly state: FontChoiceState;
  /** 이 고르기 동안 보인 가장 큰 진행(안전망) */
  readonly floor: number;
  /** 눌러서 첫 상태를 기다리는 단추(단추 안 스피너) */
  readonly busy: AskButton | null;
  /** 지금 동작 번호 */
  readonly act: number;
}

export const EMPTY_BOX: ChoiceBox = Object.freeze<ChoiceBox>({ state: { step: "idle" }, floor: 0, busy: null, act: 0 });

export const beginBox = (b: ChoiceBox, origin: ChoiceOrigin): ChoiceBox =>
  ({ state: b.state, floor: 0, busy: origin === "auto" ? null : origin, act: b.act + 1 });

export const acceptState = (b: ChoiceBox, act: number, s: FontChoiceState): ChoiceBox =>
  (act !== b.act ? b : { ...b, state: s, floor: nextFloor(b.floor, s), busy: null });

/** 초안에 담을 선택: 지금 동작이고 끊기지 않은 chosen 만 */
export const chosenOf = (b: ChoiceBox, act: number, s: FontChoiceState, aborted: boolean): LineFontChoice | null =>
  (act === b.act && !aborted && s.step === "chosen" ? s.choice : null);

export const retryBox = (b: ChoiceBox): ChoiceBox => ({ ...b, floor: 0 });

/** 화면이 상태를 직접 바꾼다([글꼴 바꾸기]): 새 동작 번호로 — 끊은 앞 동작이 늦게 낸 상태를 버린다 */
export const replaceBox = (b: ChoiceBox, s: FontChoiceState): ChoiceBox => ({ state: s, floor: 0, busy: null, act: b.act + 1 });

/** 초안에 담는 선택: 고른 글꼴과 고를 때 견준 조각 열쇠(과제 11 수정 2 I2). 걷을 때는 둘 다 */
export const choicePatch = (c: LineFontChoice | undefined, needs: readonly GlyphNeed[]): { font: LineFontChoice | undefined; fontSlots: readonly string[] | undefined } =>
  (c === undefined ? { font: undefined, fontSlots: undefined } : { font: c, fontSlots: needs.map((n) => n.slot.key) });

/**
 * [취소]가 함께 끊을 보유 글꼴 받기(과제 13 수정 1 m1): 판정 일의 받기 걸음이 끝나지 않았으면 그 열쇠. 따로 붙던 FontProgress 의 [취소](owned.cancel)와
 * 같은 동작이다 — 동작이 끊기는 다른 경우(글을 바꿈·칸 닫힘)는 공유 받기를 끊지 않는다(과제 10 수정 1 I1)
 */
export function fetchToCancel(s: FontChoiceState): FontKey | null {
  return s.step === "judging" && s.fetch !== undefined && s.fetch.received < s.fetch.total ? s.fetch.key : null;
}
