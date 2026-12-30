// 남은 곳 찾기의 진행 단계(5단계 B3 과제 2 — 계획 D14): 가리기 계획의 남은 곳 구간("remnant")과 찾기 창 요청의 단계.
// 앱(redact-apply-reduce.ts)·클라이언트(client.ts)·워커 경계(engine-connection.ts)가 "총량을 아는 단계"를 같게 다루도록 한 곳에 둔다.
// 찾기 창 요청 redact-find 의 요청·응답 꼴(과제 14 — 계획 D21)도 여기 둔다. 질의는 사용자 입력이라 응답에 싣지 않는다(GC29 — 쪽 번호·사각형·셈만).
import type { Box } from "../core/coords.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import type { AssetPayload } from "./protocol.ts";

/** 가리기 계획의 남은 곳 찾기 구간(protocol.ts REDACT_PLAN_PHASES 의 마지막) */
export const REMNANT_PHASE = "remnant" as const;

/** 찾기 창 [찾은 곳 가리기 표시] 요청의 진행 단계 — 가리기 계획의 단계와 따로 둔다("find" 는 계획 진행에 넣지 않는다) */
export const REDACT_FIND_PHASES = ["open", "survey", "work", "find"] as const;
export type RedactFindPhase = (typeof REDACT_FIND_PHASES)[number];

/** 찾기 창 요청의 진행: next·total 은 0 이상 정수, 총량을 아는 단계에서만 total 이 0 이 아니다 */
export interface RedactFindProgress { readonly next: number; readonly total: number; readonly phase: RedactFindPhase }

/** 총량을 아는 단계인가(앱·클라이언트가 같이 쓴다) */
export const knowsTotal = (phase: string): boolean => phase === "work" || phase === "remnant" || phase === "find";

/**
 * 찾기 창 [찾은 곳 가리기 표시](D21): state 를 report 모드로 다시 쓴 결과 문서(적용된 영역은 적용된 대로, 적용 안 한 영역은 무시)에서 query 를 찾기 창 접기로 찾는다.
 * sourceId·assets 는 redact-plan 과 같다. type 인 까닭은 RedactPlanRequest 와 같다(세션의 isRecord 좁히기)
 */
export type RedactFindRequest = {
  readonly id: number; readonly type: "redact-find"; readonly sourceId: string; readonly state: DocState; readonly query: string; readonly assets: AssetPayload;
};
/** 돌고 있는 찾기(job = 그 redact-find 요청 번호)의 진행을 묻는다. 차례에 서지 않고 바로 답한다 */
export type RedactFindProgressRequest = { readonly id: number; readonly type: "redact-find-progress"; readonly job: number };

/** 한 쪽의 찾은 곳 사각형(상자 원점 기준 쪽 공간 — 엔진 판정 상자의 합집합, 정규형·유한, 1개 이상) */
export interface RedactFindPage { readonly page: PageId; readonly rects: readonly Box[] }
/**
 * 찾기 결과: 쪽마다 사각형, matches = 찾은 곳 수(사각형을 싣지 못한 곳 포함), capped = 쪽당 영역 상한 때문에 싣지 못한 곳,
 * unplaced = 자리를 다 정하지 못한 곳(쪽 상자 밖·정규형 불가인 줄이 있음 — 보이는 줄의 사각형은 pages 에 들 수 있다), unreadPages = 읽지 못했거나 일부만 읽은 쪽 수(GC17 — 찾지 못한 곳은 셈으로 보인다)
 */
export interface RedactFindResult {
  readonly pages: readonly RedactFindPage[]; readonly matches: number; readonly capped: number; readonly unplaced: number; readonly unreadPages: number;
}
