// 줄 입력 칸의 끝내기(4단계 A 과제 13, 스펙 5.1·5.2·6.5). Enter·칸 밖 누르기·쓰는 중 문(머리 단추·내려받기)이 같은 함수를 부른다.
//  1. 글과 서식이 들어갈 때(지금 값)와 같으면 그냥 닫는다(4단계 B 과제 10 — 서식만 바꾼 초안은 끝내기 흐름을 탄다).
//  2. 끝내는 중(settling)으로 — 칸은 즉시 읽기 전용(포커스를 지킨다), 칸 옆 스피너(지연·유지).
//  3. 흐름의 finish(판정 → 이력 한 칸 — 초안의 서식을 함께 싣는다, 빈 글이면 싣지 않는다 — D1): 통과면 그 쪽의 지금 내용 판을 기다린다(awaiting — 그 판의 미리보기가 그려지면 닫는다, 실패하면
//     failed: awaitStep). unchanged(편집이 없어짐·그대로)면 곧바로 닫는다. 거절이면 refused + 까닭(칸이 다시 쓸 수 있게). 던지면 failed.
//  기다리는 사이 초안이 끝났거나 다시 시작됐으면(holds 가 거짓) 아무것도 하지 않는다.
import type { AppStore } from "../app/app-store.ts";
import type { LineFlow } from "../app/line-flow.ts";
import { contentKey } from "../core/content-key.ts";
import { LINE_SETTLE_MAX_MS } from "../core/limits.ts";
import type { PageId } from "../core/doc-state.ts";
import { sameFormat } from "../core/line-format.ts";
import { draftFormat } from "./line-format-view.ts";
import { finishFontArgs } from "./line-judge-steps.ts";
import type { LineDraft, LineSessionStore } from "./line-session.ts";

export interface FinishDeps {
  readonly flow: Pick<LineFlow, "finish">;
  readonly session: LineSessionStore;
  /** 지금 상태의 그 쪽 내용 판(contentKey — 없으면 null) */
  readonly contentOf: (page: PageId) => string | null;
  /** 초안을 닫는다(포커스를 옮기는 일 포함 — 입력 칸이 준다) */
  readonly close: () => void;
}

/**
 * 끝낼 수 없는 상태: 끝내는 중이거나, 지금 글의 판정이 거절(글을 고치지 않았다 — stale 이 아니다)이다. 판정 까닭 stale(그 사이 문서가
 * 바뀜)은 같은 글로 다시 끝내면 될 수 있어 막지 않는다(과제 11 수정 1)
 */
export function finishBlocked(d: LineDraft): boolean {
  if (d.status === "settling") return true;
  const j = d.judgement;
  return j !== null && !j.ok && !d.stale && j.reason !== "stale";
}

export async function finishLineDraft(deps: FinishDeps): Promise<void> {
  const { flow, session } = deps;
  const d = session.get(), key = session.key();
  if (d === null || key === null || finishBlocked(d)) return;
  const format = draftFormat(d);
  if (d.text === d.line.text && sameFormat(format, draftFormat({ text: d.line.text, format: d.line.format ?? undefined }))) return deps.close();
  session.patch({ status: "settling" });
  let j;
  try {
    j = await flow.finish(d.page, d.line, d.text, undefined, format, ...finishFontArgs(d)); // 글꼴 선택(4단계 C 과제 11) — 새 글자가 있을 때만 편집 값에 담긴다. 고를 때의 조각 밖이면 흐름이 갈래를 낮춘다
  } catch {
    if (session.holds(key)) session.patch({ status: "failed" });
    return;
  }
  if (!session.holds(key)) return;
  if (!j.ok) return session.patch({ status: "refused", judgement: j, stale: false });
  const content = j.unchanged ? null : deps.contentOf(d.page);
  if (content === null) return deps.close();
  session.patch({ awaiting: content, judgement: j, stale: false });
}

/** 끝낸 뒤 기다림이 보는 그 쪽의 지금 */
export interface AwaitPage {
  /** 보이는 그림의 내용 판(그림이 없으면 null) */
  readonly drawn: string | null;
  /** 그 쪽의 지금 내용 판 */
  readonly content: string;
  /** 지금 판의 미리보기가 실패했다 */
  readonly failed: boolean;
  /** 그 쪽이 화면에 보인다(아니면 그리지 않는다) */
  readonly onScreen: boolean;
  /** 그 쪽 그리기가 실패했다(PageView 의 failed — 쪽 오류 안내와 [다시 시도]가 보인다) */
  readonly drawFailed: boolean;
  /** 기다리기 시작할 때 보이던 그림의 내용 판(null 이면 그림이 없었다) */
  readonly drawnBefore: string | null;
  /** 기다린 시간(ms) */
  readonly waited: number;
}

/**
 * 끝낸 뒤 기다림의 한 걸음(PageView 가 넘긴 그 쪽의 그림). 기다리는 판이 그려졌으면 close, 그 판의 미리보기가 실패했으면 failed
 * (스펙 6.5 — 실패한 편집이 화면에 조용히 남지 않는다: [다시 시도]·[원래대로]), 아니면 기다림(null). 편집은 이미 이력에 있으므로 그 판을
 * 기다릴 까닭(원래 글이 입력 글과 겹쳐 비치지 않게 — 스펙 5.2)이 없거나 이룰 수 없으면 닫는다 — 기다리는 동안은 쓰는 중 문이 앱 전체를 묶는다:
 *  - 그 쪽이 화면 밖(쪽은 보이는 것만 그린다 — 과제 13 수정 1 I2). 그 판의 미리보기 실패는 다시 보일 때 쪽의 미리보기 오류 표시가 맡는다.
 *  - 그 쪽 그리기가 실패(수정 2 N1① — 쪽의 오류 안내와 [다시 시도]가 맡는다. 칸이 닫혀야 문이 그 단추를 먹지 않는다).
 *  - 기다리기 시작한 뒤 새 그림이 그려졌다(N1② — 그 판이든 다른 흐름이 바꾼 더 새 판이든. 판 문자열의 대소가 아니라 바뀜으로).
 *  - 상한(LINE_SETTLE_MAX_MS)을 넘었다(N1③ — 쪽의 기다림 표시·긴 기다림 문구가 이어 맡는다).
 */
export function awaitStep(d: Pick<LineDraft, "awaiting" | "status">, page: AwaitPage): "close" | "failed" | null {
  if (d.awaiting === null || d.status !== "settling") return null;
  if (page.drawn === d.awaiting || !page.onScreen) return "close";
  if (page.failed && page.content === d.awaiting) return "failed";
  if (page.drawFailed || (page.drawn !== null && page.drawn !== page.drawnBefore)) return "close";
  return page.waited >= LINE_SETTLE_MAX_MS ? "close" : null;
}

/** 닫은 뒤 포커스: 칸 안에 있었을 때만(다른 곳의 포커스는 빼앗지 않는다) — 줄 층이 켜져 있으면 그 줄 단추, 아니면 문서 영역 */
export function closeFocus(hadFocus: boolean, layerOn: boolean): "none" | "line" | "pane" {
  return !hadFocus ? "none" : layerOn ? "line" : "pane";
}

/**
 * 판정 자리 [다시 시도]: 미리보기 실패면 그 쪽의 지금 판을 다시 기다리며(settling) 미리보기를 다시 요청한다(refetch). 판정·끝내기
 * 실패면 쓰는 중으로 — 미리 판정이 다시 묻는다
 */
export function retryPlan(
  previewFail: boolean, content: string | null,
): { readonly patch: { readonly status: "settling"; readonly awaiting: string | null } | { readonly status: "editing" }; readonly refetch: boolean } {
  return previewFail ? { patch: { status: "settling", awaiting: content }, refetch: true } : { patch: { status: "editing" }, refetch: false };
}

/** FinishDeps.contentOf 의 앱 판: 지금 상태의 그 쪽 내용 판(입력 칸과 쓰는 중 문이 함께 쓴다) */
export function contentOfStore(store: Pick<AppStore, "getState">): (page: PageId) => string | null {
  return (page) => {
    const s = store.getState().doc?.history.present;
    return s === undefined ? null : contentKey(s, page);
  };
}
