// 줄 고치기 화면의 판단(4단계 A 과제 12 수정 1) — 순수 함수. 훅(useLineDoubleClick·useLineEntry)은 이것을 따른다.
//  - lineHitAccepts: 두 번 누르기의 줄 정보가 늦게 왔을 때, 그때도 받을 수 있는가(누른 순간이 아니라 응답 때 다시 본다 — 검토 I1)
//  - lineHitSkips: 단추·입력 칸·줄 층(GESTURE_SKIP) 안의 두 번 누르기는 줄로 넘기지 않는다(검토 I2)
//  - paragraphHoldsPage: 문단 세션이 열린 쪽에서는 줄 칸을 열지 않는다(5단계 D 과제 14 검토 I1)
//  - layerChange: 지금 쪽·도구·문서·막힘이 바뀌었을 때 줄 층을 어떻게 할지(쪽을 넘기면 따라간다 — 스펙 5.1 "쪽을 넘어가면 다음 쪽의 줄 정보를 읽는다")
import type { AppState, ToolId } from "../app/app-store.ts";
import type { LineInfoEntry } from "../app/line-info-store.ts";
import type { PageId } from "../core/doc-state.ts";
import { lineEditablePage } from "../core/line-edits.ts";
import { GESTURE_SKIP } from "./gesture-keys.ts";
import type { ParagraphWiring } from "./object-host.ts";
import { currentPageId } from "./object-scope.ts";

/** 줄 층이 지켜보는 값 */
export interface LineWatch {
  /** 보기의 지금 쪽 */
  readonly page: PageId | null;
  readonly tool: ToolId;
  /** 문서 표지(문서를 바꾸면 달라진다 — 열린 원본 번호) */
  readonly docKey: string | null;
  /** 글을 고칠 수 없다: 문서 없음·보기 전용·끼워 넣는 중(개체 편집과 같은 문) */
  readonly blocked: boolean;
}

export function lineWatch(state: AppState): LineWatch {
  const doc = state.doc;
  return { page: currentPageId(state), tool: state.tool, docKey: doc?.sourceId ?? null, blocked: doc === null || doc.viewOnly !== null || state.editLock !== null };
}

/**
 * 두 번 누른 뒤 늦게 온 줄 정보로 고치기를 시작해도 되는가: 아직 선택 도구, 막히지 않음, 같은 문서, 그 쪽이 지금 차례의 원본 쪽,
 * 고치는 중인 줄이 없음(같은 줄이어도 친 글을 원래 글로 덮지 않는다). 아니면 조용히 버린다
 */
export function lineHitAccepts(state: AppState, drafting: boolean, at: { readonly page: PageId; readonly docKey: string | null }): boolean {
  const w = lineWatch(state);
  return w.tool === "select" && !w.blocked && !drafting && w.docKey === at.docKey && lineEditablePage(state.doc?.history.present, at.page) !== null;
}

/** 두 번 누른 요소가 단추·입력 칸·줄 층 안인가(그러면 줄로 넘기지 않는다 — 누르기·넣기 도구와 같은 규칙) */
export function lineHitSkips(target: { closest(selector: string): unknown } | null): boolean {
  return target !== null && target.closest(GESTURE_SKIP) !== null;
}

export type LayerChange = "none" | "close" | "follow";

/**
 * 줄 층의 바뀜: 층이 없으면 none. 문서가 바뀌면 close(고치는 중이어도 — 앞 문서의 줄이다). 고치는 중이면 그 밖에는 none(쓰는 중 문이
 * 막는다). 도구 바꿈·막힘·지금 쪽 없음은 close, 지금 쪽이 층과 다르면 follow(새 쪽의 줄 정보를 읽어 옮긴다)
 */
export function layerChange(prev: LineWatch, now: LineWatch, s: { readonly layer: PageId | null; readonly drafting: boolean }): LayerChange {
  if (s.layer === null) return "none";
  if (now.docKey !== prev.docKey) return "close";
  if (s.drafting) return "none";
  if (now.tool !== prev.tool || now.blocked || now.page === null) return "close";
  return now.page !== s.layer ? "follow" : "none";
}

/** 끊긴 읽기 뒤 다시 읽는 상한 — 끊김이 이어지면 멈춘다(그동안 층 자리에는 아무것도 덮지 않는다) */
export const RELOAD_TRIES = 3;

/**
 * 다시 읽은 횟수: 그 판의 읽기를 마친 칸(ready·failed)을 받았을 때만 0 으로 되돌린다. 읽는 중(loading) 칸은 읽기를 부르자마자 들어오므로
 * 그것으로 되돌리면 상한이 걸리지 않는다(수정 2 — 재검토 I-N1)
 */
export function reloadTries(tries: number, status: LineInfoEntry["status"] | undefined): number {
  return status === "ready" || status === "failed" ? 0 : tries;
}

/** 켜진 층의 줄 정보 칸이 없고(판이 바뀜·끊긴 읽기로 지워짐) 상한 전이면 읽는다 */
export function shouldReload(open: boolean, status: LineInfoEntry["status"] | undefined, tries: number): boolean {
  return open && status === undefined && tries < RELOAD_TRIES;
}

/** [글 고치기]를 막는가: 글을 고칠 수 없을 때, 그리고 층을 켜려고 읽는 동안. 층이 켜진 채 새 쪽을 읽는 동안(따라가기)은 끌 수 있게 열어 둔다 */
export function lineButtonBlocked(disabled: boolean, busy: boolean, pressed: boolean): boolean {
  return disabled || (busy && !pressed);
}

/**
 * 포커스가 줄 층 안에 있었는가(useLineFocus 가 단추가 새로 생길 때 포커스를 옮길지 정한다): 층이 새로 켜지면(닫힘 → 켜짐) 참으로 되돌린다.
 * 고친 줄이 있는 쪽은 표시 때문에 몸통이 층이 닫혀도 붙어 있어, Esc 로 나갈 때의 거짓이 다음 F2 까지 남았다(과제 14 수정 1 I1)
 */
export function insideAfter(wasOpen: boolean, open: boolean, inside: boolean): boolean {
  return open && !wasOpen ? true : inside;
}

/** 문단을 고치는 쪽에서 줄 칸을 열려 할 때의 까닭(5단계 D 과제 14 검토 I1 — 줄 층·두 번 누르기가 함께 쓴다) */
export const PARAGRAPH_HOLDS_TEXT = "고치던 문단을 끝내거나 취소한 뒤 줄을 고쳐 주세요.";
/**
 * 그 쪽에 문단 세션이 열려 있으면 그 쪽의 줄 칸을 열지 않고 까닭을 알린다(참 = 막음). 열어 두면 줄 편집을 끝낼 때 그 쪽 줄 정보 판이 바뀌어 지킴이
 * 고치던 문단 글을 말없이 닫는다(과제 14 검토 I1 — c3 의 거울). 다른 쪽은 막지 않는다(그 쪽 편집은 지킴을 울리지 않는다)
 */
export function paragraphHoldsPage(paragraphs: ParagraphWiring | undefined, page: PageId, status: (text: string) => void): boolean {
  if (paragraphs?.session.getState()?.page !== page) return false;
  status(PARAGRAPH_HOLDS_TEXT);
  return true;
}

/**
 * 줄 층 몸통을 둘 쪽인가: 층이 켜졌거나, 고치는 줄·문단 세션이 이 쪽이거나, 표시할 편집이 있거나(marking — 편집 표시 보기), 문단 편집이 있다.
 * 문단 편집은 설정과 상관없이 — 받아지지 않는 문단 편집의 표시와 [원래대로] 는 늘 보인다(5단계 D 과제 15 고침 1 — 검토 I2)
 */
export const layerBodyNeeded = (page: PageId, layer: PageId | null, draft: PageId | null | undefined, marking: boolean, paragraphOn: boolean, paragraphEdits: boolean): boolean =>
  layer === page || draft === page || marking || paragraphOn || paragraphEdits;
