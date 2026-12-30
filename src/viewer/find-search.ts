// 검색 실행기(과제 13): 쪽 글자를 한 쪽씩 읽어 일치를 찾고 쪽마다 알린다. PDF.js 에 직접 기대지 않는다 — 쪽 글자 읽기
// (page-text-cache)와 차례 기다리기(find-turn: 화면 스레드에 양보, 문서 영역 그리기 먼저)를 주입받아 node:test 로 시험한다.
//  - 순서: 시작 쪽(현재 쪽)부터 끝까지, 그다음 처음부터 시작 쪽 앞까지.
//  - 끊기(signal): 검색어가 바뀌거나 막대를 닫거나 문서가 바뀌면 부르는 쪽이 끊는다. 끊긴 뒤에는 더 읽지 않고 아무것도
//    알리지 않는다(상태의 판 번호가 한 번 더 거른다).
//  - 읽기 실패한 쪽은 onFailed 로 알리고 건너뛴다(끝에 "일부 쪽을 읽지 못했습니다" + 다시 시도).
//  - 가린 쪽의 미리보기가 없으면(5단계 B1 과제 10) 원본 글로 찾지 않고 onSkipped 로 알리고 건너뛴다(끝에 "가린 쪽 N개는 … 찾지 못했습니다").
//  - 일치 상한(max): 닿으면 상한까지만 넣고 멈춘다(onDone(true)).
//  - 2단계(과제 9): 쪽 번호는 편집 순서의 자리다(Match.page 도 자리). 자리 → 그릴 쪽(ViewPage) → 그 원본의 원본 쪽 글자로
//    잇는 것은 viewPageItems 가 한다. 빈 쪽은 읽지 않고 "글자 없음"으로 바로 답한다.
import type { SourceId } from "../core/doc-state.ts";
import { findInPrepared, prepareText, type Match, type PreparedText, type TextItem } from "../core/find.ts";
import { previewTextKey, redactedView, type ViewPage } from "../core/view-pages.ts";
// 일치 상한 MAX_FIND_MATCHES 는 core/limits.ts(엔진의 줄 안 찾기와 함께 쓴다 — 4단계 B 과제 7)
import { MAX_FIND_MATCHES } from "../core/limits.ts";

export interface SearchDeps {
  /** 자리(0부터)의 쪽 글자 */
  getItems(page: number): Promise<TextItem[]>;
  /** 다음 쪽을 읽기 전에 기다린다(화면 스레드에 양보, 문서 영역 그리기가 바쁘면 잠깐 미룬다) */
  waitTurn(signal: AbortSignal): Promise<void>;
}

export interface SearchCallbacks {
  onPage(page: number, matches: Match[], hasText: boolean): void;
  onFailed(page: number): void;
  /** 가린 쪽을 건너뛰었다(미리보기가 없어 원본 글로 찾지 않는다 — 5단계 B1 과제 10). 없으면 조용히 건너뛴다 */
  onSkipped?(page: number): void;
  onDone(truncated: boolean): void;
}

export interface SearchInput {
  /** prepareQuery 결과 */
  query: string;
  pageCount: number;
  /** 0부터. 범위 밖이면 가까운 쪽 */
  startPage: number;
  signal: AbortSignal;
  max?: number;
}

// 접은 쪽 본문: 같은 항목 배열(캐시가 들고 있는 동안)이면 검색어가 바뀌어도 다시 접지 않는다.
// 캐시가 쪽을 버리면 항목 배열과 함께 사라진다(WeakMap).
const prepared = new WeakMap<readonly TextItem[], PreparedText>();

function prepareCached(items: readonly TextItem[]): PreparedText {
  let p = prepared.get(items);
  if (p === undefined) {
    p = prepareText(items);
    prepared.set(items, p);
  }
  return p;
}

const NO_TEXT: Promise<TextItem[]> = Promise.resolve([]);

/**
 * 가린 쪽(적용된 가리기 영역이 있는 쪽)의 미리보기를 얻지 못해 그 쪽을 찾지 않는다(5단계 B1 과제 10 — 약속 ⑩·D24). 읽기 실패가 아니다:
 * runSearch 가 onSkipped 로 따로 알린다. 원본 쪽 글로 돌아가면 가린 글이 찾기 일치로 드러난다
 */
export class RedactedPageSkipped extends Error {
  constructor() {
    super("가린 쪽의 미리보기가 없어 찾지 않았습니다");
    this.name = "RedactedPageSkipped";
  }
}

/**
 * 자리 → 쪽 글자(SearchDeps.getItems). pages 는 검색을 시작할 때의 편집 순서(편집하면 찾기를 처음부터 다시 한다).
 * 빈 쪽·범위 밖은 글자 없음. 원본 쪽 글자는 get(원본, 원본 쪽 번호)로 읽는다(쪽 글자 캐시).
 * 3단계(과제 9): 개체 있는 쪽(content 가 "" 아님)은 preview 로 그 쪽 미리보기를 기다려(preview-wait.ts), 준비되면 미리보기의 글
 * (원래 글 + 넣은 텍스트 상자 — get(previewTextKey, 0))로, 실패하면 원래 쪽 글로 찾는다. preview 가 없으면 원래 쪽 글
 * 5단계 B1 과제 10: 가린 쪽(redactedView)은 미리보기를 얻지 못하면 원래 쪽 글로 가지 않고 RedactedPageSkipped 를 던진다(건너뜀)
 */
export function viewPageItems(
  pages: readonly ViewPage[],
  get: (source: SourceId, index: number) => Promise<TextItem[]>,
  preview?: (page: ViewPage) => Promise<boolean>,
): (page: number) => Promise<TextItem[]> {
  const original = (p: ViewPage) => (p.source === null ? NO_TEXT : get(p.source, p.sourceIndex));
  return async (page) => {
    const p = pages[page];
    if (p === undefined) return NO_TEXT;
    if (p.content !== "" && preview !== undefined && (await preview(p))) return get(previewTextKey(p.id, p.rotation, p.content), 0);
    if (redactedView(p)) throw new RedactedPageSkipped();
    return original(p);
  };
}

/** 찾을 쪽 순서 */
export function searchOrder(pageCount: number, startPage: number): number[] {
  if (pageCount <= 0) return [];
  const start = Math.min(pageCount - 1, Math.max(0, Math.trunc(startPage) || 0));
  return Array.from({ length: pageCount }, (_, i) => (start + i) % pageCount);
}

export async function runSearch(input: SearchInput, deps: SearchDeps, cb: SearchCallbacks): Promise<void> {
  const { query, signal } = input;
  const max = input.max ?? MAX_FIND_MATCHES;
  if (query === "") return cb.onDone(false);
  let total = 0;
  for (const page of searchOrder(input.pageCount, input.startPage)) {
    await deps.waitTurn(signal);
    if (signal.aborted) return;
    let items: TextItem[];
    try {
      items = await deps.getItems(page);
    } catch (e) {
      if (!signal.aborted) {
        if (e instanceof RedactedPageSkipped) cb.onSkipped?.(page);
        else cb.onFailed(page);
      }
      continue;
    }
    if (signal.aborted) return;
    const p = prepareCached(items);
    // 하나 더 찾아 보아 상한을 정말 넘는지 안다(딱 상한이면 "이상"이 아니다)
    const found = findInPrepared(p, query, page, max - total + 1);
    const over = total + found.length > max;
    if (over) found.length = max - total;
    total += found.length;
    cb.onPage(page, found, /\S/.test(p.text));
    if (over) return cb.onDone(true);
  }
  if (!signal.aborted) cb.onDone(false);
}
