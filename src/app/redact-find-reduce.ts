// 찾기 창 [찾은 곳 가리기 표시]의 상태 전이(5단계 B3 과제 16 — 계획 D21). 흐름(redact-find-flow.ts)이 보내고, 꼴은 redact-find-state.ts.
//  idle·done·failed --start--> loading-chunk --running--> running --progress--> running --result--> found --commit--> done
//  어느 단계든 error → failed, cancel → idle. run 이 다른 늦은 동작은 받지 않는다. 같은 상태면 같은 객체를 돌려준다.
//  - start: 열쇠(지금 상태·질의 지문·찾기 창 일치 수)를 상태에서 잡는다 — 동작은 값을 싣지 않는다.
//  - running·result·commit: 그 사이 문서·질의가 바뀌었으면(findMarkFresh) stale. commit 은 found 의 결과만 읽는다(redact-find-commit.ts).
//  - stale: 흐름이 도는 사이 질의가 바뀐 것을 보면 곧바로 끝낸다(고침 1 I1·M7 — 다시 같은 질의로 돌아와도 받아들이지 않는다).
//  - 가리기 적용 확인 창이 열려 있으면(apply 가 idle 이 아님) 누를 수 없다(고침 1 I4 — 낡은 계획을 보이지 않게).
import { prepareQuery } from "../core/find.ts";
import type { RedactFindProgress, RedactFindResult } from "../engine/protocol-remnant.ts";
import { REDACT_FIND_PHASES } from "../engine/protocol-remnant.ts";
import type { AppAction, AppState } from "./app-store.ts";
import { commitBlocked } from "./object-reduce.ts";
import { commitFound, findMarkFresh } from "./redact-find-commit.ts";
import { findMarkBusy, queryFingerprint, type FindMarkState } from "./redact-find-state.ts";

export type FindMarkAction =
  | { readonly type: "redact-find-start" }
  | { readonly type: "redact-find-running"; readonly run: number }
  | { readonly type: "redact-find-progress"; readonly run: number; readonly progress: RedactFindProgress }
  | { readonly type: "redact-find-result"; readonly run: number; readonly result: RedactFindResult }
  | { readonly type: "redact-find-commit"; readonly run: number }
  | { readonly type: "redact-find-error"; readonly run: number }
  /** 도는 사이 질의가 바뀌었다(흐름이 보낸다) */
  | { readonly type: "redact-find-stale"; readonly run: number }
  | { readonly type: "redact-find-cancel" }
  /** 끝·실패 문구를 걷는다(질의가 바뀜) */
  | { readonly type: "redact-find-reset" };

const TYPES = {
  "redact-find-start": true, "redact-find-running": true, "redact-find-progress": true, "redact-find-result": true, "redact-find-commit": true,
  "redact-find-error": true, "redact-find-stale": true, "redact-find-cancel": true, "redact-find-reset": true,
} as const satisfies Record<FindMarkAction["type"], true>;

export const isFindMarkAction = (action: AppAction): action is FindMarkAction => Object.hasOwn(TYPES, action.type);

/** 단추를 누를 수 없는 까닭: 도는 중·막힘(편집 막힘·가리기 적용 확인 창)·찾은 곳 없음(질의 없음·일치 0·찾는 중). 누를 수 있으면 null */
export function findMarkBlock(state: AppState): "busy" | "blocked" | "none" | null {
  const { doc, find } = state;
  if (findMarkBusy(state.findMark)) return "busy";
  if (doc === null || !find.open || find.status !== "done" || find.matches.length === 0 || prepareQuery(find.query) === "") return "none";
  return commitBlocked(state, doc) || state.redactUi.apply.kind !== "idle" ? "blocked" : null;
}

const RANK: Readonly<Record<string, number>> = Object.fromEntries(REDACT_FIND_PHASES.map((p, i) => [p, i]));

/** 앞선 진행인가(단계가 뒤거나 같은 단계에서 next 가 큼 — 값이 되돌아가지 않는다) */
const advances = (p: RedactFindProgress, last: RedactFindProgress): boolean =>
  RANK[p.phase]! > RANK[last.phase]! || (p.phase === last.phase && p.next > last.next);

const withMark = (state: AppState, findMark: FindMarkState): AppState => ({ ...state, findMark });

function start(state: AppState): AppState {
  if (findMarkBlock(state) !== null) return state;
  const { find } = state;
  const key = { expected: state.doc!.history.present, fp: queryFingerprint(find.query), pdfjs: find.matches.length, truncated: find.truncated };
  return withMark(state, { kind: "loading-chunk", run: state.findMark.run + 1, key });
}

/** 버린 알림은 지금 질의에 딸린다(질의가 다시 바뀌면 걷힌다) */
const stale = (state: AppState, run: number): AppState => withMark(state, { kind: "failed", run, fp: queryFingerprint(state.find.query), why: "stale" });

function running(state: AppState, fm: Extract<FindMarkState, { kind: "loading-chunk" }>): AppState {
  if (!findMarkFresh(state, fm.key)) return stale(state, fm.run);
  return withMark(state, { kind: "running", run: fm.run, key: fm.key, progress: { next: 0, total: 0, phase: "open" } });
}

function result(state: AppState, fm: Extract<FindMarkState, { kind: "running" }>, r: RedactFindResult): AppState {
  return findMarkFresh(state, fm.key) ? withMark(state, { kind: "found", run: fm.run, key: fm.key, result: r }) : stale(state, fm.run);
}

export function reduceFindMark(state: AppState, action: FindMarkAction): AppState {
  const fm = state.findMark;
  if (action.type === "redact-find-start") return start(state);
  if (action.type === "redact-find-cancel") return findMarkBusy(fm) ? withMark(state, { kind: "idle", run: fm.run }) : state;
  if (action.type === "redact-find-reset") return fm.kind === "done" || fm.kind === "failed" ? withMark(state, { kind: "idle", run: fm.run }) : state;
  if (action.run !== fm.run || !findMarkBusy(fm)) return state;
  switch (action.type) {
    case "redact-find-running":
      return fm.kind === "loading-chunk" ? running(state, fm) : state;
    case "redact-find-progress":
      return fm.kind === "running" && advances(action.progress, fm.progress) ? withMark(state, { ...fm, progress: action.progress }) : state;
    case "redact-find-result":
      return fm.kind === "running" ? result(state, fm, action.result) : state;
    case "redact-find-commit":
      return fm.kind === "found" && state.doc !== null ? commitFound(state, state.doc, fm) : state;
    case "redact-find-error":
      return fm.kind === "found" ? state : withMark(state, { kind: "failed", run: fm.run, fp: fm.key.fp, why: "error" });
    case "redact-find-stale":
      return stale(state, fm.run);
  }
}
