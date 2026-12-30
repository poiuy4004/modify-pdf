// 줄 정보 창고(4단계 A 과제 11): 쪽·판마다 엔진이 준 줄 정보(또는 읽는 중·실패). 화면(줄 층·입력 칸)이 구독해 네 상태를 그린다.
// 판(lineVersion)은 줄 정보를 정하는 것만 담는다 — 쪽 고유 번호(원본·원본 쪽 번호가 든다)와 더한 회전과 그 쪽의 글 편집 목록.
// 개체를 옮기거나 바꿔도 줄 정보는 같으므로 다시 읽지 않는다. 상한을 넘으면 가장 오래 쓰지 않은 판을 내보낸다(LRU).
import type { DocState, PageId } from "../core/doc-state.ts";
import { imageEditsKey, imageEditsOn } from "../core/image-edits.ts";
import { lineEditsKey, lineEditsOn } from "../core/line-edits.ts";
import { paragraphEditsKey, paragraphEditsOn } from "../core/paragraph-edits.ts";
import type { LinePageInfo } from "../core/line-info.ts";
import { appliedKey, redactionsOn } from "../core/redactions.ts";

export type LineInfoEntry =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly info: LinePageInfo }
  | { readonly status: "failed"; readonly reason: string };

export interface LineInfoStore {
  /** 열쇠 = 쪽 고유 번호 + 판(더한 회전 + 그 쪽 글 편집 — lineVersion). 읽으면 쓴 차례를 새로 적는다 */
  get(page: PageId, version: string): LineInfoEntry | undefined;
  set(page: PageId, version: string, entry: LineInfoEntry): void;
  /** 그 칸을 뺀다(끊긴 읽기 — 다음에 다시 읽는다). 없으면 알리지 않는다 */
  delete(page: PageId, version: string): void;
  clear(): void;
  subscribe(listener: () => void): () => void;
}

/** 기본 상한(판 수). 엔진은 쪽 32개의 줄 정보를 든다(스펙 6.1) — 화면은 판마다 들어 그보다 넉넉히 */
export const LINE_INFO_LIMIT = 64;

const keyOf = (page: PageId, version: string) => `${page}\u0000${version}`;

export function createLineInfoStore(limit = LINE_INFO_LIMIT): LineInfoStore {
  // Map 은 넣은 차례를 지킨다 — 쓸 때마다 빼고 다시 넣어 맨 뒤를 가장 최근으로 둔다
  const entries = new Map<string, LineInfoEntry>();
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const cb of [...listeners]) cb();
  };
  return {
    get(page, version) {
      const key = keyOf(page, version);
      const entry = entries.get(key);
      if (entry !== undefined) {
        entries.delete(key);
        entries.set(key, entry);
      }
      return entry;
    },
    set(page, version, entry) {
      const key = keyOf(page, version);
      entries.delete(key);
      entries.set(key, entry);
      while (entries.size > Math.max(1, limit)) entries.delete(entries.keys().next().value!);
      notify();
    },
    delete(page, version) {
      if (entries.delete(keyOf(page, version))) notify();
    },
    clear() {
      entries.clear();
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/**
 * 그 상태의 그 쪽 줄 정보 판: `${더한 회전}#${글 편집 일련번호들}`, 그 쪽에 그림 편집이 있으면 뒤에 `#i${그림 편집 일련번호들}`(5단계 A D12′ — 줄 정보 요청이
 * 그림 편집을 실어 결과가 달라질 수 있다. 없으면 지금 판 그대로), 적용된 가리기 영역이 있으면 그 뒤에 `#r${appliedKey}`(5단계 B1 C2 — 가리기 전의 줄 정보를
 * 다시 쓰면 가린 글이 줄 층에 남는다. 적용하지 않은 영역만이면 판 그대로), 문단 편집이 있으면 맨 뒤에 `#p…`(5단계 D — paragraphEditsKey 가 이미 p 로 시작한다). 개체가 바뀌어도 같다. 상태에 없는 쪽은 회전 0 으로 본다
 */
export function lineVersion(state: DocState, page: PageId): string {
  const p = Object.hasOwn(state.pages, page) ? state.pages[page] : undefined;
  const images = imageEditsOn(state, page);
  const redacted = appliedKey(redactionsOn(state, page)), paraKey = paragraphEditsKey(paragraphEditsOn(state, page));
  return `${p?.rotation ?? 0}#${lineEditsKey(lineEditsOn(state, page))}${images.length === 0 ? "" : `#i${imageEditsKey(images)}`}${redacted === "" ? "" : `#r${redacted}`}${paraKey === "" ? "" : `#${paraKey}`}`;
}
