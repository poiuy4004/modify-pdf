// 줄 고치기의 화면 세션(4단계 A 과제 12): 줄 층이 켜진 쪽, 줄 층에서 포커스가 있는 줄, 고치는 중인 줄 하나(초안). 문서 상태가 아니다 —
// 이력에 들어가지 않고, 끝내기(line-flow finish)가 받아들여졌을 때만 이력 한 칸이 된다. 한 번에 한 줄만 고친다.
// 값은 한 덩어리 스냅숏으로 두어(useSyncExternalStore) 바뀔 때만 새 객체가 된다.
import type { PageId } from "../core/doc-state.ts";
import type { LineFontChoice } from "../core/glyph-font-key.ts";
import { sameFormat, type LineFormat } from "../core/line-format.ts";
import type { LineInfo, LineJudgement } from "../core/line-info.ts";

export type LineDraftStatus = "editing" | "judging" | "settling" | "refused" | "failed";

export interface LineDraft {
  readonly page: PageId;
  /** 들어갈 때의 줄 정보(지문·원래 글·상자) */
  readonly line: LineInfo;
  readonly text: string;
  readonly status: LineDraftStatus;
  /** 가장 최근 미리 판정(없으면 null). stale = 글이 그 뒤로 바뀌었다(흐리게 보인다) */
  readonly judgement: LineJudgement | null;
  readonly stale: boolean;
  /** 찍힌 글자 집합을 만드는 중이면 진행(아니면 null) */
  readonly progress: { readonly next: number; readonly total: number } | null;
  /** settling: 기다리는 내용 판(그 판이 그려지면 닫는다) */
  readonly awaiting: string | null;
  /**
   * 입력 중 서식(4단계 B 과제 10 — 계획 D21, 정규형). 들어갈 때 그 줄의 지금 서식(없으면 키가 없다). 미리 판정·끝내기에 함께 싣는다.
   * 글이 비면 싣지도 보이지도 않는다(D1 — line-format-view.ts draftFormat)
   */
  readonly format?: LineFormat;
  /**
   * 새 글자를 넣을 글꼴 선택(4단계 C 과제 11 — D2·D19). 입력 칸 아래 글꼴 고르기가 담고, 미리 판정·끝내기에 함께 싣는다(흐름이 새 글자가 있을 때만
   * 편집 값에 담는다). 들어갈 때는 없다
   */
  readonly font?: LineFontChoice;
  /** font 를 고를 때 견준 조각 열쇠(과제 11 수정 2 I2 — 판정의 새 글자가 이 밖의 조각에 들어가면 고르기를 다시 한다). font 와 함께 담고 걷는다 */
  readonly fontSlots?: readonly string[];
}

/** 세션 전체의 한 순간(바뀔 때만 새 객체) */
export interface LineSessionSnapshot {
  readonly layer: PageId | null;
  readonly focused: number | null;
  readonly draft: LineDraft | null;
}

export interface LineSessionStore {
  /** 줄 층이 켜진 쪽(없으면 null) */
  layer(): PageId | null;
  /** 줄 층에서 포커스가 있는 줄 번호(없으면 null) */
  focused(): number | null;
  get(): LineDraft | null;
  /** 세 값을 한 번에(화면이 구독해 읽는다) */
  snapshot(): LineSessionSnapshot;
  openLayer(page: PageId, focus?: number): void;
  closeLayer(): void;
  focus(line: number): void;
  /** 그 줄로 초안을 시작하고 초안 표지를 돌려준다(holds 로 "아직 같은 초안인가"를 묻는다) */
  start(page: PageId, line: LineInfo): LineDraftKey;
  /**
   * 비동기로 이어지는 곳(판정·끝내기 응답 등)이 "시작할 때의 초안이 아직 살아 있는가"를 묻는다. patch 로는 바뀌지 않고, end·다시 start
   * 하면 거짓(같은 줄을 다시 시작해도)
   */
  holds(key: LineDraftKey): boolean;
  /** 살아 있는 초안의 표지(없으면 null) — 초안을 시작하지 않은 곳(입력 칸·판정 훅)이 holds 로 물을 표지를 얻는다(과제 13) */
  key(): LineDraftKey | null;
  patch(next: Partial<Omit<LineDraft, "page" | "line">>): void;
  /** 초안을 닫는다. outcome: 끝내기로 닫으면 "done", 그 밖(Esc·원래대로·문서 바뀜)은 "dropped"(기본) */
  end(outcome?: LineEndOutcome): void;
  /**
   * 마지막 초안이 어떻게 끝났는가(시작하면 null) — 쓰는 중 문이 미뤄 둔 머리 단추·내려받기를 끝내기로 닫혔을 때만 돌린다(과제 13 수정 1 I1)
   */
  ended(): LineEndOutcome | null;
  subscribe(listener: () => void): () => void;
}

/** 초안이 끝난 까닭: 끝내기(받아들여짐·그대로)로 닫힘 / 버림 */
export type LineEndOutcome = "done" | "dropped";

/** 초안 표지(start 마다 새 값) */
export type LineDraftKey = number;

type DraftPatch = Partial<Omit<LineDraft, "page" | "line">>;

const sameChoice = (a: LineFontChoice | undefined, b: LineFontChoice | undefined) =>
  a === b || (a !== undefined && b !== undefined && a.key === b.key && a.tag === b.tag && a.name === b.name);

const sameSlots = (a: readonly string[] | undefined, b: readonly string[] | undefined) =>
  a === b || (a !== undefined && b !== undefined && a.length === b.length && a.every((k, i) => k === b[i]));

const sameProgress = (a: LineDraft["progress"], b: LineDraft["progress"]) => a === b || (a !== null && b !== null && a.next === b.next && a.total === b.total);

/**
 * patch 가 초안을 실제로 바꾸는가(진행은 값으로, 서식·글꼴 선택은 값으로 — 키가 있으면 undefined 도 "걷음"이다, 나머지는 같은 값·같은 객체로
 * 견준다)
 */
function changes(d: LineDraft, next: DraftPatch): boolean {
  return (Object.keys(next) as (keyof DraftPatch)[]).some((k) =>
    k === "progress" ? !sameProgress(d.progress, next.progress ?? null)
      : k === "format" ? !sameFormat(d.format, next.format)
        : k === "font" ? !sameChoice(d.font, next.font)
          : k === "fontSlots" ? !sameSlots(d.fontSlots, next.fontSlots)
            : next[k] !== undefined && next[k] !== d[k],
  );
}

const EMPTY: LineSessionSnapshot = Object.freeze({ layer: null, focused: null, draft: null });

export function createLineSession(): LineSessionStore {
  let snap = EMPTY;
  let serial = 0;
  let live: LineDraftKey | null = null;
  let outcome: LineEndOutcome | null = null;
  const listeners = new Set<() => void>();
  const put = (next: Partial<LineSessionSnapshot>) => {
    const merged = { ...snap, ...next };
    if (merged.layer === snap.layer && merged.focused === snap.focused && merged.draft === snap.draft) return;
    snap = merged;
    for (const l of [...listeners]) l();
  };
  return {
    layer: () => snap.layer,
    focused: () => snap.focused,
    get: () => snap.draft,
    snapshot: () => snap,
    openLayer: (page, focus) => put({ layer: page, focused: focus ?? null }),
    closeLayer: () => put({ layer: null, focused: null }),
    focus: (line) => put({ focused: line }),
    start(page, line) {
      live = ++serial;
      outcome = null;
      const format = line.format === null ? {} : { format: line.format };
      put({ draft: { page, line, text: line.text, status: "editing", judgement: null, stale: false, progress: null, awaiting: null, ...format } });
      return live;
    },
    holds: (key) => key === live && snap.draft !== null,
    key: () => (snap.draft === null ? null : live),
    patch(next) {
      const d = snap.draft;
      if (d !== null && changes(d, next)) put({ draft: { ...d, ...next } });
    },
    ended: () => outcome,
    end(how = "dropped") {
      live = null;
      outcome = how;
      put({ draft: null });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
