// 찾아 바꾸기가 그 쪽의 문단 편집을 싣고 올 때(5단계 D 과제 10 — 계획 D7, GC19): 문단에 든 줄의 바꾸기는 conflict, 받아들이기 계산은 문단을 함께 넣고
// 받아지던 문단을 밀어내는 바꾸기도 conflict 로 친다 — 먼저 받은 문단이 이긴다("상태의 편집은 함께 계산하면 모두 받아진다"를 지킨다).
// 4단계 계산(applyWithParagraphs)은 줄 편집이 문단을 이기게 하므로(D7) 여기서 거꾸로 막는다. 문단이 없으면 line-replace.ts 는 이 파일을 부르지 않는다.
import type { LineJudgement } from "../core/line-info.ts";
import type { Box } from "../core/coords.ts";
import type { Patch } from "./line-patch.ts";
import { byLine, computeLines } from "./line-requests.ts";
import type { LineCompute } from "./line-replace.ts";
import type { SourceLines } from "./line-shelf.ts";
import { lostParagraph } from "./paragraph-request-info.ts";
import type { LineEditInput, ParagraphEditInput, ReplaceOutcome } from "./protocol.ts";

const CONFLICT = { ok: false, reason: "conflict" } as const;

/** 바꾸기를 넣을 줄(wanted) 가운데 문단 편집에 든 줄은 빼고 conflict 로 정한다(fixed). 문단이 없으면 그대로 */
export function withheldParagraphLines<T extends { wanted: Map<number, LineEditInput>; fixed: Map<number, ReplaceOutcome> }>(w: T, paragraphs: readonly ParagraphEditInput[]): T {
  for (const n of paragraphs.flatMap((p) => p.lines)) {
    if (!w.wanted.delete(n)) continue;
    w.fixed.set(n, CONFLICT);
  }
  return w;
}

/**
 * 문단을 함께 넣은 받아들이기 계산: 바탕 편집(base — 그 쪽의 지금 줄 편집)만일 때 받아지던 문단이 어떤 편집 목록에서 거절되면, 그 목록의 새 편집(base 에
 * 없는 편집 객체)을 모두 conflict 로 답한다 — acceptLines 가 덩어리를 줄여 가며 범인 바꾸기 하나만 conflict 로 남긴다
 */
export async function paragraphCompute(
  lines: SourceLines, index: number, base: readonly LineEditInput[], images: readonly Patch[], paragraphs: readonly ParagraphEditInput[], redactions: readonly Box[],
): Promise<LineCompute> {
  const before = (await computeLines(lines, index, base, images, paragraphs, redactions)).paragraphs;
  const known = new Set(base);
  return async (edits) => {
    const { result, paragraphs: now } = await computeLines(lines, index, edits, images, paragraphs, redactions);
    const order = byLine(edits);
    const out = new Map<number, LineJudgement>(result === null ? [] : order.map((e, i) => [e.line, result.outcomes[i]!] as const));
    if (lostParagraph(now, before, paragraphs.length)) for (const e of edits) if (!known.has(e)) out.set(e.line, CONFLICT);
    return out;
  };
}
