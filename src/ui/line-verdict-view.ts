// 줄 입력 칸 아래 판정 자리(4단계 A 과제 13, 스펙 5.6 — 같은 자리에 표시 하나)가 초안 상태에서 무엇을 보일지 — 순수 함수.
//  progress(판정 중, 찍힌 글자 집합을 처음 만드는 중) → 진행률 바 / failed → "고치지 못했습니다" + [다시 시도] /
//  그 밖에는 마지막 판정(통과면 갈래 문구, 거절이면 까닭). 판정 중이면 앞 판정을 흐리게 두고 스피너(busy), 글이 그 뒤로 바뀌었거나(stale)
//  끝내는 중(settling — 스피너는 칸 옆)이면 흐리게.
import { LINE_TEXT, refusalText, verdictLines } from "../app/line-text.ts";
import type { PageBlock } from "../core/line-info.ts";
import type { LineDraft } from "./line-session.ts";

export type VerdictView =
  | { readonly kind: "progress"; readonly next: number; readonly total: number }
  | { readonly kind: "failed" }
  | { readonly kind: "lines"; readonly lines: readonly string[]; readonly dim: boolean; readonly busy: boolean }
  | { readonly kind: "refused"; readonly text: string; readonly dim: boolean; readonly busy: boolean };

/** 판정 자리의 내용. pageBlock: 그 쪽 줄 정보의 쪽 까닭(block 없는 blocked 의 문구) */
export function verdictView(d: LineDraft, pageBlock?: PageBlock): VerdictView {
  // 진행은 판정 중에만(판정은 준비부터 judging — 끊긴 준비가 남긴 진행을 끝내는 중에 보이지 않는다, 과제 13 수정 1)
  if (d.progress !== null && d.status === "judging") return { kind: "progress", next: d.progress.next, total: d.progress.total };
  if (d.status === "failed") return { kind: "failed" };
  const busy = d.status === "judging";
  const dim = d.stale || busy || d.status === "settling";
  const j = d.judgement;
  if (j === null) return { kind: "lines", lines: [], dim, busy };
  if (!j.ok) return { kind: "refused", text: refusalText(j, pageBlock), dim, busy };
  if (j.unchanged) return { kind: "lines", lines: [], dim, busy };
  // 접힌 글(text): 겹친 공백은 하나로 남는다 — 칸의 글은 그대로 두고 알리기만 한다(조정자 판정)
  const lines = j.text === undefined ? verdictLines(j.verdict) : [...verdictLines(j.verdict), LINE_TEXT.spacesFolded];
  return { kind: "lines", lines, dim, busy };
}
