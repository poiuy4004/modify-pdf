// 칸 값 하나 보내기(5단계 C 최종 고침 보완 R2 — 글 칸 useFormDraft·고르기 FormChoice 가 함께 쓴다). form-set 을 보내고, 창고가 받지 않았으면
// (끼워 넣는 중 등 commitBlocked — 보류 T15 M4) 값을 되돌려 못 보낸 값으로 남긴다(FormBar 의 [다시 시도]). 칸 값은 로그·알림에 싣지 않는다(GC21).
import type { FieldValue } from "../core/form-values.ts";
import type { FormWiring } from "./object-host.ts";
import type { DraftSlot } from "./useDraftSlot.ts";

export interface SendSpec {
  readonly forms: Pick<FormWiring, "dispatch">; readonly slot: DraftSlot;
  readonly name: string; readonly value: FieldValue;
  /** 값을 넣기 시작한 문서(A1 — 창고가 지금 문서와 다르면 버린다). null 이면 보내지 않는다 */ readonly sourceId: string | null;
  /** 보낸 뒤: 창고가 그 값을 받았거나(지금 값이 같음) 다른 문서라 버린 것인가 */ readonly landed: () => boolean;
  /** 받지 않았을 때 초안·고른 값을 되돌린다 */ readonly restore: () => void;
}

/** 보냈거나 버렸으면 true, 창고가 받지 않아 값을 되돌려 걸어 두었으면 false */
export function dispatchOrHold(s: SendSpec): boolean {
  if (s.sourceId === null) return true;
  s.forms.dispatch({ type: "form-set", name: s.name, value: s.value, sourceId: s.sourceId });
  if (s.landed()) return true;
  s.restore();
  s.slot.hold();
  s.slot.unsent(true);
  return false;
}
