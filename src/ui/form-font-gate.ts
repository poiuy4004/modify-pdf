// 대체 한글 글꼴(sans-400) 기다리기(5단계 C 과제 15 고침 — 조정자 판정 P1). 대체 글꼴이 필요한 값은 글꼴이 도착한 뒤에만 form-set 을 보낸다 —
// 글꼴 짐(pageFonts)이 sans-400 을 요구하는데 창고에 없으면 미리보기·내려받기가 MissingAssetError 로 깨진다.
import type { FontStore } from "../app/font-store.ts";
import { FALLBACK_FONT } from "../core/objects.ts";

/** 채운 칸의 대체 한글 글꼴(D10 의 sans-400 — 글꼴 짐이 요구하는 열쇠) */
export const SANS_KEY = FALLBACK_FONT;

export interface FontGate {
  /** 이미 받았는가 */ ready(): boolean;
  /** 받는다(받았으면 true, 취소·실패면 false) */ ensure(): Promise<boolean>;
}

export const fontGate = (fonts: Pick<FontStore, "state" | "ensure">): FontGate => ({
  ready: () => fonts.state(SANS_KEY).status === "ready",
  ensure: () => fonts.ensure(SANS_KEY),
});

/** 보낼 값이 대체 글꼴을 요구하는데 아직 없으면 참(기다려야 한다) */
export const fontPending = (needsSans: boolean, gate: FontGate): boolean => needsSans && !gate.ready();

/**
 * 보내기: false 를 돌려주면 창고가 받지 않은 것이다(끼워 넣는 중 등 — 보류 T15 M4). 그 밖의 값(undefined 등)은 보낸 것.
 * 받지 않은 값은 부르는 쪽이 초안으로 되돌려 못 보낸 값으로 남긴다(FormBar 의 [다시 시도])
 */
export type SendValue = () => unknown;

/** 글꼴을 받은 뒤에만 send 를 부른다. 못 받거나 send 가 false 면 false(오류·[다시 시도]는 FontProgress·FormBar 가 보인다) */
export async function sendAfterFont(gate: FontGate, send: SendValue): Promise<boolean> {
  if (!(await gate.ensure())) return false;
  return send() !== false;
}

/**
 * 값 하나를 보낸다: 글꼴이 필요 없거나 이미 있으면 바로 send 하고 true, 아니면 받은 뒤(받는 동안 stale 이 되면 보내지 않는다) 그 결과 약속.
 * 돌려준 값이 false 면 보내지 못한 것이다(못 받음·창고가 받지 않음)
 */
export function submitWithFont(needsSans: boolean, gate: FontGate, send: SendValue, stale: () => boolean): boolean | Promise<boolean> {
  if (!fontPending(needsSans, gate)) return send() !== false;
  return sendAfterFont(gate, () => (stale() ? true : send())); // 낡은 값은 버린 것(실패 아님)
}
