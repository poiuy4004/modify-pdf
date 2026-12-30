// 가리기 계획 요청(5단계 B1 과제 7 — 계획 D19′·D20, 개정 1 I6·I7·M5): [가리기 적용] 확인 창의 셈.
// 상태에서 후보 영역을 적용된 것으로 친 상태를 만들고, 저장과 같은 다시 쓰기(build.ts rewritePipeline)를 **전체 쪽 차례로** report 모드로 돌린다 —
// 셈은 저장 때와 같은 함수(redact-write.ts writeRedactions)가 내고, 남는 그림 객체 수도 저장 알림과 같은 쓸기 뒤 셈이다(영역 없는 다른 쪽이 같은 그림을
// 그리면 남는다). report 모드도 문서를 고치지만 rewritePipeline 은 원본 바이트에서 새로 연 사본(reopenForRewrite)을 고치고 그 사본은 저장하지 않고 버린다 —
// 세션이 든 원본(held.sources)은 읽기만 한다(redact-write.ts 머리말의 약속).
// 진행(redact-plan-progress)은 차례에 서지 않고 바로 답한다(session.ts handle). 계획은 걸음마다 양보해(Turn.check) 진행 묻기와 그만두기를 받는다.
import type { PageId } from "../core/doc-state.ts";
import { REDACT_AREAS_PER_PAGE } from "../core/redact-limits.ts";
import type { RedactPlanResult } from "../core/redact-report.ts";
import { hasApplied, markApplied } from "../core/redactions.ts";
import { EMPTY_REMNANTS } from "../core/remnant-report.ts";
import { rewritePipeline } from "./build.ts";
import { remnantStep } from "./remnant-plan.ts";
import { remnantUnits } from "./remnant-search.ts";
import { isIndex, isRecord, malformed } from "./line-requests.ts";
import type { RedactPlanProgress, RedactPlanProgressRequest, RedactPlanRequest } from "./protocol.ts";
import type { Held, SessionReply } from "./session.ts";
import type { Turn } from "./turn.ts";

/** 돌고 있는 계획의 진행(요청 번호 → 진행). 세션이 하나 들고, 계획이 시작할 때 넣고 끝날 때(성공·실패·취소) 뺀다 */
export type RedactProgressBoard = Map<number, RedactPlanProgress>;

const isAreaId = (v: unknown): boolean => typeof v === "number" && Number.isInteger(v) && v >= 1;

/** 후보의 꼴: 배열이 아닌 객체, 값마다 영역 id(1 이상 정수) 배열 — 쪽당 상한 이하. 어긋나면 MALFORMED. 없는 쪽·id 는 markApplied 가 건너뛴다 */
function checkCandidates(v: unknown): Readonly<Record<PageId, readonly number[]>> {
  if (!isRecord(v) || Array.isArray(v)) throw malformed();
  for (const ids of Object.values(v)) {
    if (!Array.isArray(ids) || ids.length > REDACT_AREAS_PER_PAGE || !ids.every(isAreaId)) throw malformed();
  }
  return v as Readonly<Record<PageId, readonly number[]>>;
}

/**
 * redact-plan: 모양·바탕 확인(checkTarget — isRedactionList 포함)은 session.ts 가 먼저 한다. 진행 칸(D23·5단계 B3 D14): 처음 { 0, 0, "open" } → 쪽 훑기 동안
 * { 0, 0, "survey" } → 훑기 뒤 { 1, total, "work" }(images = 풀 그림 수 — 과제 10) → 그림 하나 풀 때·쪽 하나 쓸 때마다 next 가 하나씩 오른다(open·survey 의 images 는 0)
 * → 다시 쓰기의 나머지(정리·쓸기 — 마무리 1)가 끝나면 next 하나 → "remnant"(남은 곳 찾기 — remnant-plan.ts): 결과 쪽 하나·출처 걸음 하나마다 next 하나.
 * total 은 처음부터 전체를 잡는다(값이 되돌아가지 않게): total = n + 1 + remnantUnits(결과 쪽 수), n = 쓰기의 총량(1 + 영역 쪽 수 + 풀 그림 수 + 1 — 끝의 1 은
 * 결과가 나올 때 클라이언트가 채우는 칸). 엔진의 next 는 total - 1 에서 멈춘다(최종 고침 — 과제 10 M7: 100% 는 결과가 준비되었을 때만).
 * 걸음마다(쪽 하나 훑을 때 포함) 양보한다(그만두면 cancelled 로 던진다)
 */
export async function runRedactPlan(held: Held, req: RedactPlanRequest, now: Date, turn: Turn, board: RedactProgressBoard): Promise<SessionReply> {
  const state = markApplied(req.state, checkCandidates(req.candidates));
  board.set(req.id, { next: 0, total: 0, phase: "open", images: 0 });
  try {
    await turn.check();
    let result: RedactPlanResult = { pages: [], imageObjectsKept: 0, formObjectsKept: 0, remnants: EMPTY_REMNANTS };
    if (hasApplied(state)) {
      let total = 0, images = 0, next = 0;
      const onPhase = async (): Promise<void> => {
        board.set(req.id, { next: 0, total: 0, phase: "survey", images: 0 });
        await turn.check();
      };
      const onTotal = async (n: number, decoded: number): Promise<void> => {
        total = n + 1 + remnantUnits(state.order.length); // 마무리 1 + 남은 곳 걸음(D14)
        images = decoded;
        board.set(req.id, { next: (next = 1), total, phase: "work", images });
        await turn.check();
      };
      const onProgress = async (done: number): Promise<void> => {
        board.set(req.id, { next: (next = 1 + done), total, phase: "work", images });
        await turn.check();
      };
      const tick = async (): Promise<void> => {
        board.set(req.id, { next: ++next, total, phase: "remnant", images });
        await turn.check();
      };
      const opts = { mode: "report" as const, onProgress, onTotal, onPhase };
      const { pdf, report } = await rewritePipeline(held.sources, state, now, req.assets, held.images, held.lines, opts, held.redactImages);
      ({ total, next } = remnantStart(total, next, state.order.length));
      await tick(); // 마무리 칸(정리·쓸기 — D14) — 이어서 남은 곳 구간
      const remnants = await remnantStep(pdf, report, state, tick, held.lines.cmapLoader);
      result = { pages: report.redactions?.reports ?? [], imageObjectsKept: report.redactionsKept, formObjectsKept: report.redactionFormsKept, remnants };
    }
    return { response: { id: req.id, ok: true, type: "redact-plan", result }, transfer: [] };
  } finally {
    board.delete(req.id);
  }
}

/**
 * 남은 곳 구간에 들기 전의 총량(최종 고침 M7 — redact-find.ts 처럼 total === 0 갈래를 명시). 쓰기 총량(onTotal)을 받지 못했으면 열기 칸 1 + 결과 칸 1 +
 * 마무리 1 + 남은 곳 걸음으로 잡는다 — total 0 인 { next, 0, "remnant" } 가 경계 검사에 걸려 진행이 버려지지 않게
 */
export function remnantStart(total: number, next: number, pages: number): { total: number; next: number } {
  return total === 0 ? { total: 3 + remnantUnits(pages), next: 1 } : { total, next };
}

/** redact-plan-progress: 그 계획의 진행(돌고 있지 않으면 0/0 "open" — protocol.ts RedactPlanProgress). job 이 0 이상 정수가 아니면 MALFORMED */
export function runRedactProgress(req: RedactPlanProgressRequest, board: RedactProgressBoard): SessionReply {
  if (!isIndex(req.job)) throw malformed();
  const p = board.get(req.job);
  const result: RedactPlanProgress = p === undefined ? { next: 0, total: 0, phase: "open", images: 0 } : { next: p.next, total: p.total, phase: p.phase, images: p.images };
  return { response: { id: req.id, ok: true, type: "redact-plan-progress", result }, transfer: [] };
}
