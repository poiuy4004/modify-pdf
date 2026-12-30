// 선택 도구에서 쪽의 글을 두 번 누르면 그 줄을 고치기 시작(4단계 A 과제 12, 스펙 5.1). 개체가 먼저다: useTextDoubleClick 이 그 자리에서
// 개체를 찾지 못했을 때만(onMiss) 여기로 온다 — 같은 dblclick 듣기 하나라 둘이 함께 뜨지 않는다.
// 누른 자리를 PDF 좌표로 바꿔(lineMatrix 의 역) 그 쪽의 지금 판 줄 정보에서 줄을 찾는다(lineAt). 줄 정보를 읽는 동안에는 누른 자리에
// 작은 스피너(LineHitWait — 200ms 지연·300ms 유지, 쪽 내용은 그대로). 고칠 수 없는 줄이면 까닭을 상태 알림으로, 줄이 없으면 아무 일도 없다.
// 보기 전용·끼워 넣는 중·다른 도구·고치는 줄이 있을 때는 듣지 않고, 줄 정보가 늦게 오면 그때 다시 본다(line-entry-rules lineHitAccepts).
// 끊긴 읽기(문서를 바꿈)는 조용히 끝난다.
import { useCallback, useRef, useState, type RefObject } from "react";
import { LINE_BLOCK_TEXT, LINE_TEXT, PAGE_BLOCK_TEXT } from "../app/line-text.ts";
import type { LineInfoEntry } from "../app/line-info-store.ts";
import type { Point } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { LineInfo } from "../core/line-info.ts";
import { lineHitAccepts, paragraphHoldsPage } from "./line-entry-rules.ts";
import { hitMinPt, layerToPdf, lineAt, lineMatrix } from "./line-hit.ts";
import type { GestureCtx } from "./object-gesture.ts";
import type { LineWiring, ObjectHost } from "./object-host.ts";
import { reopenParagraph } from "./paragraph-reopen.ts";
import { useTextDoubleClick, type DoubleClickMiss } from "./useTextDoubleClick.ts";

/**
 * 줄 정보가 왔다: 누른 PDF 자리의 줄을 찾아 고치기를 시작한다. 고칠 수 없으면 까닭, 줄이 없으면 아무 일도 없다. 줄이 잡혀 고치기를 시작할
 * 때만 첫 누름이 고른 기존 그림 고름을 되돌린다(revertPick — 5단계 A 과제 6 수정 1: 글 없는 그림을 두 번 눌러도 고름이 남는다).
 * reopen(5단계 D 과제 15): 문단 편집에 든 줄이면 줄 칸 대신 그 문단을 다시 연다 — 그 기다림(약속)을 돌려준다(부른 쪽이 스피너를 그동안 둔다)
 */
export function catchLine(
  entry: LineInfoEntry, pdf: Point, minPt: number, lines: Pick<LineWiring, "session" | "status">, page: PageId, revertPick: (() => void) | null,
  reopen?: (line: LineInfo, infos: readonly LineInfo[]) => Promise<void> | null,
): Promise<void> | void {
  if (entry.status === "failed") return lines.status(LINE_TEXT.failed);
  if (entry.status !== "ready") return;
  const { block } = entry.info;
  if (block !== null && block !== "no-text") return lines.status(PAGE_BLOCK_TEXT[block]);
  // 줄 단추와 같은 넓힌 자리로 맞춘다(좁은 줄도 누를 수 있게 — 수정 1)
  const line = lineAt(entry.info.lines, pdf.x, pdf.y, minPt);
  if (line === null) return;
  if (line.block !== null) return lines.status(LINE_BLOCK_TEXT[line.block]);
  revertPick?.();
  const run = reopen?.(line, entry.info.lines);
  if (run != null) return run;
  lines.session.start(page, line);
  if (lines.session.layer() === page) lines.session.focus(line.line);
}

/** 텍스트 상자 두 번 누르기(useTextDoubleClick)에 줄 고치기를 잇는다. 돌려주는 값 = 줄 정보를 기다리는 자리(층 px, 없으면 null) */
export function useLineDoubleClick(hostRef: RefObject<HTMLElement | null>, ctxRef: RefObject<GestureCtx | null>, host: ObjectHost): Point | null {
  const [wait, setWait] = useState<Point | null>(null);
  const seq = useRef(0);
  const lines = host.lines;
  const onMiss = useCallback<DoubleClickMiss>(
    (client, ctx, revertPick) => {
      if (lines === undefined) return;
      // 누른 순간과 줄 정보가 온 때 두 번 본다: 선택 도구·막히지 않음·같은 문서·그 쪽이 원본 쪽·고치는 줄 없음(line-entry-rules — 수정 1 I1)
      const at = { page: ctx.page, docKey: host.store.getState().doc?.sourceId ?? null };
      const still = () => lineHitAccepts(host.store.getState(), lines.session.get() !== null, at);
      if (!still() || paragraphHoldsPage(host.paragraphs, ctx.page, lines.status)) return; // 문단을 고치는 쪽(과제 14 검토 I1)
      // 그 자리의 브라우저 낱말 선택은 곧바로 걷는다(고칠 수 없는 줄·빈 자리에서도 — 스펙 5.1, 수정 1 Minor 5)
      window.getSelection()?.removeAllRanges();
      const r = ctx.layer.getBoundingClientRect();
      const px = { x: client.x - r.left, y: client.y - r.top };
      const m = lineMatrix(ctx.geometry, ctx.scale);
      const pdf = layerToPdf(m, px);
      const n = ++seq.current;
      setWait(px);
      const done = () => void (n === seq.current && setWait(null));
      lines.flow.load(ctx.page).then((entry) => {
        // 문단을 다시 여는 동안은 같은 스피너를 그대로 둔다(5단계 D 과제 15 — 조각 받기·후보 계산)
        const run = n === seq.current && still() ? catchLine(entry, pdf, hitMinPt(m), lines, ctx.page, revertPick, (l, infos) => reopenParagraph(host, ctx.page, l.line, infos)) : undefined;
        if (run instanceof Promise) void run.finally(done);
        else done();
      }, done);
    },
    [host, lines],
  );
  useTextDoubleClick(hostRef, ctxRef, host, lines === undefined ? undefined : onMiss);
  return wait;
}
