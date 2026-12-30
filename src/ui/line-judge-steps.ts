// 줄 입력 칸 미리 판정(useLineJudge — 4단계 A 과제 13)의 판단을 순수 함수로(과제 13 수정 1 — 훅의 판단을 시험한다).
import type { GlyphSetProgress, LineFlow } from "../app/line-flow.ts";
import type { LineFontChoice } from "../core/glyph-font-key.ts";
import { sameFormat } from "../core/line-format.ts";
import { coverChoice } from "./line-font-view.ts";
import { draftFormat } from "./line-format-view.ts";
import type { LineDraft, LineSessionStore } from "./line-session.ts";

/**
 * 글이 바뀐 초안에 무엇을 할지: 쓰는 중·판정 중이 아니면(끝내는 중·거절·실패 — 끝내기의 판정이 우선) idle, 글과 서식이 들어갈 때와
 * 같으면 묻지 않고 판정을 지운다(clear), 아니면 판정한다(judge). 서식은 빈 글이면 보지 않는다(D1 — 4단계 B 과제 10)
 */
export function judgeStart(d: LineDraft | null): "idle" | "clear" | "judge" {
  if (d === null || (d.status !== "editing" && d.status !== "judging")) return "idle";
  const same = d.text === d.line.text && sameFormat(draftFormat(d), draftFormat({ text: d.line.text, format: d.line.format ?? undefined }));
  return same ? "clear" : "judge";
}

/** 찍힌 글자 집합 진행 → 초안의 진행: 같은 총량이면 줄지 않게, 다 차면 바로 걷는다(null — 100% 로 머무르지 않는다) */
export function nextProgress(prev: LineDraft["progress"], p: GlyphSetProgress): LineDraft["progress"] {
  if (p.next >= p.total) return null;
  return { next: prev !== null && prev.total === p.total ? Math.max(prev.next, p.next) : p.next, total: p.total };
}

/** 글꼴 선택이 있을 때만 뒤 인자로(없으면 인자를 늘리지 않는다 — 4단계 C 과제 11) */
export const fontArg = (d: Pick<LineDraft, "font">): [LineFontChoice] | [] => (d.font === undefined ? [] : [d.font]);
/** 끝내기에는 고를 때의 조각 열쇠도(있을 때만 — 흐름이 견준 적 없는 조각이면 갈래를 낮춘다, 과제 11 수정 2 I2) */
export const finishFontArgs = (d: Pick<LineDraft, "font" | "fontSlots">): [font?: LineFontChoice, fontSlots?: readonly string[]] =>
  (d.font === undefined ? [] : d.fontSlots === undefined ? [d.font] : [d.font, d.fontSlots]);

/**
 * 미리 판정 한 번(타이머가 다 센 뒤): 곧바로 판정 중(judging — 판정 자리의 지연 스피너·aria-busy, 과제 13 수정 1 I3: 첫 묶음 진행이 오기
 * 전에도 표시가 있다) → 찍힌 글자 집합 준비(진행이 오면 진행률 바가 스피너를 이긴다 — line-verdict-view.ts) → 판정 → 쓰는 중 + 판정.
 * 끊겼거나(signal) 초안이 바뀌었으면(holds) 아무것도 적지 않는다 — 스스로 끊은 요청의 cancelled 는 실패가 아니다. 던지면 failed
 */
export async function runJudge(
  flow: Pick<LineFlow, "prepare" | "judge">, session: LineSessionStore, d: Pick<LineDraft, "page" | "line" | "text" | "format" | "font" | "fontSlots">, signal: AbortSignal,
): Promise<void> {
  const key = session.key();
  if (key === null) return;
  const live = () => !signal.aborted && session.holds(key);
  session.patch({ status: "judging" });
  try {
    await flow.prepare(d.page, (p) => void (live() && session.patch({ progress: nextProgress(session.get()?.progress ?? null, p) })), signal);
    if (!live()) return;
    session.patch({ progress: null });
    const judged = await flow.judge(d.page, d.line, d.text, signal, draftFormat(d), ...fontArg(d)); // 글꼴 선택(4단계 C 과제 11) — 흐름이 빈 글이면 싣지 않는다
    const j = coverChoice(d, judged); // 견준 적 없는 조각에 새 글자면 glyph-missing 으로 — 고르기를 다시(과제 11 수정 2 I2)
    if (live() && session.get()?.status === "judging") session.patch({ status: "editing", judgement: j, stale: false });
  } catch {
    if (live()) session.patch({ status: "failed", progress: null });
  }
}
