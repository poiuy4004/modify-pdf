// 찾기 창 [찾은 곳 가리기 표시] 요청(5단계 B3 과제 14 — 계획 D21): state 를 계획 요청과 같은 report 모드로 다시 쓴 결과 문서에서 질의를 찾기 창 접기로 찾아
// 엔진 판정 상자의 쪽 공간 사각형을 낸다(redact-find-pages.ts). 질의는 사용자 입력이라 응답·알림·기록에 싣지 않는다(GC29).
// 진행(redact-find-progress)은 차례에 서지 않고 바로 답한다(session.ts handle). 단계 REDACT_FIND_PHASES: open → survey → work(가리기 걸음) → find(쪽마다).
// total 은 총량을 알 때 한 번에 잡는다(값이 되돌아가지 않게): 적용 영역이 있으면 n + 1(마무리) + 결과 쪽 수(n = 가리기 걸음의 총량 — 끝의 1 은 클라이언트가
// 결과와 함께 채우는 칸), 없으면 가리기 걸음이 돌지 않아 1(열기) + 결과 쪽 수 + 1(끝 칸). 엔진의 next 는 total - 1 에서 멈춘다(redact-requests.ts 와 같은 약속).
import { prepareQuery } from "../core/find.ts";
import { rewritePipeline } from "./build.ts";
import { isIndex, malformed } from "./line-requests.ts";
import type { RedactFindPhase, RedactFindProgress, RedactFindProgressRequest, RedactFindRequest } from "./protocol-remnant.ts";
import { findPages } from "./redact-find-pages.ts";
import type { Held, SessionReply } from "./session.ts";
import type { Turn } from "./turn.ts";

/** 돌고 있는 찾기의 진행(요청 번호 → 진행). 세션이 하나 들고, 찾기가 시작할 때 넣고 끝날 때(성공·실패·취소) 뺀다 */
export type RedactFindBoard = Map<number, RedactFindProgress>;

/** redact-find: 모양·바탕 확인(checkTarget)은 session.ts 가 먼저 한다. 질의는 찾기 창과 같은 prepareQuery — 빈 질의는 MALFORMED */
export async function runRedactFind(held: Held, req: RedactFindRequest, now: Date, turn: Turn, board: RedactFindBoard): Promise<SessionReply> {
  const needle = typeof req.query === "string" ? prepareQuery(req.query) : "";
  if (needle === "") throw malformed();
  const pages = req.state.order.length;
  let next = 0, total = 0;
  const put = async (phase: RedactFindPhase): Promise<void> => {
    board.set(req.id, { next, total, phase });
    await turn.check();
  };
  board.set(req.id, { next: 0, total: 0, phase: "open" });
  try {
    await turn.check();
    const opts = {
      mode: "report" as const,
      onPhase: () => put("survey"),
      onTotal: (n: number) => ((total = n + 1 + pages), (next = 1), put("work")),
      onProgress: (done: number) => ((next = 1 + done), put("work")),
    };
    const { pdf, report } = await rewritePipeline(held.sources, req.state, now, req.assets, held.images, held.lines, opts, held.redactImages);
    if (total === 0) [total, next] = [1 + pages + 1, 1]; // 가리기 걸음이 돌지 않았다 — 열기 칸
    else next++; // 마무리 칸(정리·쓸기)
    await put("find");
    const result = await findPages(pdf, report.rebuilt.kept, req.state, needle, held.lines.cmapLoader, () => (next++, put("find")));
    return { response: { id: req.id, ok: true, type: "redact-find", result }, transfer: [] };
  } finally {
    board.delete(req.id);
  }
}

/** redact-find-progress: 그 찾기의 진행(돌고 있지 않으면 0/0 "open"). job 이 0 이상 정수가 아니면 MALFORMED */
export function runRedactFindProgress(req: RedactFindProgressRequest, board: RedactFindBoard): SessionReply {
  if (!isIndex(req.job)) throw malformed();
  const p = board.get(req.job);
  const result: RedactFindProgress = p === undefined ? { next: 0, total: 0, phase: "open" } : { next: p.next, total: p.total, phase: p.phase };
  return { response: { id: req.id, ok: true, type: "redact-find-progress", result }, transfer: [] };
}
