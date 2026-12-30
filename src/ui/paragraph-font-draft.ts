// 문단 입력 칸의 글꼴 고르기 잇기(5단계 D 과제 14 — 브리프 ③, GC7). 새 글자를 넣을 글꼴 고르기는 줄 입력 칸의 것(LineFontChoiceSlot·useLineFontChoice
// — 받기 진행률 바·[이 PC]·파일·대체 글꼴)을 그대로 쓴다. 그 고르기는 줄 초안(LineDraft)의 판정·흐림·상태·글꼴만 읽고 patch 로 글꼴만 담으므로,
// 문단 판정을 그 꼴로 옮기고(fontDraftOf) 담는 글꼴을 문단 세션의 font 로 보낸다(fontPatchTo). 문단 조각에만 든다.
//  - 줄 판정의 덧셈 하나(고른 글꼴이 견준 적 없는 조각에 새 글자가 들어가면 다시 고르기 — 과제 11 수정 2 I2)는 문단에는 아직 없다(보고에 적음).
import type { LineFontChoice } from "../core/glyph-font-key.ts";
import type { LineInfo, LineJudgement } from "../core/line-info.ts";
import type { ParagraphJudgement } from "../core/paragraph-info.ts";
import type { LineDraft, LineSessionStore } from "./line-session.ts";
import type { ParagraphSessionStore } from "./paragraph-session.ts";

/** 고르기가 보는 것만 옮긴다: 받아짐의 새 글자 수(added), 없는 글자(glyph-missing + needs). 그 밖의 거절은 「글꼴과 무관한 거절」 하나로 */
function lineJudgementOf(j: ParagraphJudgement | null): LineJudgement | null {
  if (j === null) return null;
  if (j.ok) return { ok: true, verdict: { tags: [], erased: 0, overflow: false, ...(j.verdict.added !== undefined ? { added: j.verdict.added } : {}) }, unchanged: j.unchanged };
  if (j.reason === "glyph-missing") return { ok: false, reason: "glyph-missing", ...(j.needs !== undefined ? { needs: j.needs } : {}) };
  return { ok: false, reason: "verify" };
}

interface DraftParts {
  readonly page: string; readonly line: LineInfo; readonly text: string; readonly judgement: ParagraphJudgement | null;
  /** 판정 중(앞 판정은 흐리게) */
  readonly pending: boolean;
  /** 끝내는 중(고르기 단추를 막는다) */
  readonly settling: boolean;
  readonly font?: LineFontChoice;
}

/** 고르기가 읽는 줄 초안 꼴. line = 문단의 첫 줄(고르기는 쪽만 쓴다 — 줄은 꼴을 채울 뿐이다) */
export function fontDraftOf(p: DraftParts): LineDraft {
  return {
    page: p.page, line: p.line, text: p.text, status: p.settling ? "settling" : "editing", judgement: lineJudgementOf(p.judgement), stale: p.pending,
    progress: null, awaiting: null, ...(p.font !== undefined ? { font: p.font } : {}),
  };
}

/** 고르기의 patch 가운데 글꼴만 문단 세션에 담는다(걷기 = undefined). 담을 때 touched — 끝내기가 남긴 낡은 거절을 걷는다(과제 14 검토 m1) */
export function fontPatchTo(store: ParagraphSessionStore, touched: () => void): Pick<LineSessionStore, "patch"> {
  return {
    patch: (p) => {
      if (!Object.hasOwn(p, "font")) return;
      touched();
      store.update({ font: p.font });
    },
  };
}
