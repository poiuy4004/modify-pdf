// 찾기 창 [찾은 곳 가리기 표시]의 영역 더하기(5단계 B3 과제 16 — 계획 D7·D21). redact-find-reduce.ts 가 redact-find-commit 에서 부른다.
//  - 사각형은 상태의 found.result(워커 경계에서 거른 엔진 결과)에서만 읽는다 — 동작 값으로 받지 않는다(과제 3 고침 1 I1).
//  - findMarkFresh 일 때만 더한다: 지금 상태가 시작할 때의 상태(쪽 차례 포함)이고, 찾기 질의 지문이 시작 때와 같고, 가리기 적용 확인 창이
//    계산·검토 중이 아니다(고침 1 I4 — 확인 창이 낡은 계획을 보이지 않게). 아니면 버리고 stale(옛 답 버리기 — 과제 14 에서 넘어옴).
//  - 쪽마다 addRedactionsBulk(…, "found")(쪽당 상한은 기존 영역과 합쳐 센다)를 이어 붙여 이력 한 칸으로 넣는다. 그 쪽의 기존 영역과 같은 사각형은
//    더하지 않고 already 로 센다(사각형 단위 — 고침 1 I2, core/redact-fresh-rects.ts). 이번 결과 안에서 서로 같은 사각형은 하나만 더하고 세지 않는다.
//  - 더했으면 끝 문구를 commit 이 부르는 다시 찾기의 lead 로 넘긴다 — 찾기 창의 결과 알림이 끝 문구를 덮지 않고 이어 읽는다(고침 1 I3).
import type { DocState } from "../core/doc-state.ts";
import { addRedactionsBulk } from "../core/redact-add-bulk.ts";
import { freshRects } from "../core/redact-fresh-rects.ts";
import type { AppState, OpenDocument } from "./app-store.ts";
import { refind } from "./find-reduce.ts";
import { commitBlocked } from "./object-reduce.ts";
import { committed } from "./redact-apply-reduce.ts";
import { queryFingerprint, type FindMarkCounts, type FindMarkKey, type FindMarkState } from "./redact-find-state.ts";
import { findMarkLines } from "./redact-find-text.ts";

type Found = Extract<FindMarkState, { kind: "found" }>;

/** 그 열쇠의 답을 아직 받아도 되는가(문서 상태·질의 지문 같음, 확인 창이 계산·검토 중이 아님) */
export function findMarkFresh(state: AppState, key: FindMarkKey): boolean {
  const apply = state.redactUi.apply.kind;
  return state.doc?.history.present === key.expected && queryFingerprint(state.find.query) === key.fp && apply !== "review" && apply !== "planning";
}

export function commitFound(state: AppState, doc: OpenDocument, fm: Found): AppState {
  const { key, result, run } = fm;
  const failed = (why: "error" | "stale"): AppState => ({ ...state, findMark: { kind: "failed", run, fp: queryFingerprint(state.find.query), why } });
  if (!findMarkFresh(state, key)) return failed("stale");
  if (commitBlocked(state, doc)) return failed("error");
  let next: DocState = doc.history.present;
  let added = 0, already = 0, bulkCapped = 0;
  for (const p of result.pages) {
    const picked = freshRects(next, p.page, p.rects);
    const r = addRedactionsBulk(next, p.page, picked.rects, "found");
    [next, added, already, bulkCapped] = [r.state, added + r.added, already + picked.already, bulkCapped + r.capped];
  }
  // bulkCapped 는 방어용이다(findMarkFresh 로 상태가 엔진이 본 것과 같아 늘 0). 단위는 사각형이지만 놓친 것을 숨기지 않으려고 상한 셈에 더한다(고침 1 M1)
  const counts: FindMarkCounts = {
    matches: result.matches, added, already, capped: result.capped + bulkCapped, unplaced: result.unplaced, unreadPages: result.unreadPages, pdfjs: key.pdfjs, truncated: key.truncated,
  };
  const lead = findMarkLines(counts).join(". ");
  const after = next === doc.history.present ? null : committed(state, doc, next);
  const base = after === null ? state : { ...after, find: refind(state.find, lead) };
  const spoken = after !== null && base.find.lead === lead; // 다시 찾지 않으면(찾기 창이 닫힘 등) 화면이 직접 알린다
  return { ...base, findMark: { kind: "done", run, fp: key.fp, counts, present: base.doc!.history.present, spoken } };
}
