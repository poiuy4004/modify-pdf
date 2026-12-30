// 쪽별 그림 그리기 목록의 캐시(5단계 A 과제 5 — 계획 D9·D18′). 화면(그림 누르기·「이 쪽의 그림」)이 구독해 네 상태(idle·loading·ready·
// error + retry)를 그린다.
//  - 열쇠는 (원본, 원본 쪽 번호): 목록은 원본 쪽의 원래 내용에서 셈해 편집·회전과 무관하다. 끼워 넣은 문서의 쪽도 원본 쪽이면 받는다.
//    빈 쪽은 엔진에 묻지 않고 빈 목록, 차례에 없는 쪽은 idle(읽으면 빈 목록).
//  - 같은 열쇠의 동시 읽기는 한 번(진행 중인 읽기를 함께 기다린다). 오류는 error 로 남고 자동으로 되풀이하지 않는다(retry 만).
//    끊긴 읽기(cancelled·source-missing — 문서를 바꿨거나 원본을 다시 여는 중)는 칸을 지우고 던진다(다음에 다시 읽는다).
//  - 문서가 바뀌면 clear(wire-app 의 onDocumentChange) — 진행 중인 읽기의 늦은 답은 넣지 않는다(판 번호).
//  - prefetch: 선택 도구에서 지금 쪽을 미리 읽는다(D18′ — 과제 6 이 부른다). 오류는 삼킨다(칸에 error 로 남는다).
//  - 5단계 B1(D28): 그 쪽에 적용된 가리기 영역이 있으면 요청에 적용 영역(쪽 공간)과 그 쪽 그림 편집을 싣고(지금 자리가 영역에 걸친 그리기는 엔진이
//    redacted 로 막는다), 열쇠 뒤에 appliedKey 와 그림 편집 일련번호를 붙인다 — 가리기 전 목록을 다시 쓰지 않고, 편집으로 자리가 바뀌면 다시 읽는다.
//    적용 영역이 없는 쪽은 열쇠·요청이 지금과 같다.
import type { DocState, PageId, SourcePage } from "../core/doc-state.ts";
import type { ImageDrawList } from "../core/image-draw-info.ts";
import { lineEditablePage } from "../core/line-edits.ts";
import type { EngineClient, ImageDrawsRedact } from "../engine/client.ts";
import { imageEditsKey, imageEditsOn, toImageInput } from "../core/image-edits.ts";
import { appliedKey, redactionsOn } from "../core/redactions.ts";
import { redactInputsOf } from "./redact-inputs.ts";
import { isInterruption } from "../engine/errors.ts";
import type { AppStore } from "./app-store.ts";

export type ImageDrawEntry =
  | { readonly state: "idle" }
  | { readonly state: "loading" }
  | { readonly state: "ready"; readonly list: ImageDrawList }
  | { readonly state: "error"; readonly retry: () => void };

export interface ImageDrawStore {
  /** 그 쪽(지금 상태)의 목록 칸 */
  get(page: PageId): ImageDrawEntry;
  /** 그 쪽의 목록을 읽는다(이미 있으면 그대로). 오류 칸이면 다시 묻지 않고 던진다(retry 가 다시 읽는다) */
  load(page: PageId): Promise<ImageDrawList>;
  /** 미리 읽기(결과·오류를 기다리지 않는다) */
  prefetch(page: PageId): void;
  /** 모두 비운다(문서가 바뀜) */
  clear(): void;
  subscribe(listener: () => void): () => void;
}

export interface ImageDrawDeps {
  readonly store: Pick<AppStore, "getState">;
  readonly engine: Pick<EngineClient, "imageDraws">;
}

/** 기본 상한(원본 쪽 수). 넘으면 가장 오래 쓰지 않은 칸을 내보낸다(LRU) — 줄 정보 창고(LINE_INFO_LIMIT)와 같은 크기 */
export const IMAGE_DRAW_CACHE_LIMIT = 64;

const IDLE: ImageDrawEntry = Object.freeze({ state: "idle" });
const LOADING: ImageDrawEntry = Object.freeze({ state: "loading" });
const EMPTY_LIST: ImageDrawList = Object.freeze({ draws: Object.freeze([]) });
const EMPTY_READY: ImageDrawEntry = Object.freeze({ state: "ready", list: EMPTY_LIST });

/** 쪽 하나를 묻는 데 필요한 것: 원본 쪽과(적용 영역이 있으면) 가리기 부분 */
interface Ask { readonly p: SourcePage; readonly redact: ImageDrawsRedact | undefined }

/** 지금 상태의 그 쪽을 묻는 것과 열쇠. 원본 쪽이 아니면 null */
function askOf(state: DocState | undefined, page: PageId): { ask: Ask; key: string } | null {
  const p = lineEditablePage(state, page);
  if (p === null) return null;
  const base = `${p.source}\u0000${p.sourceIndex}`;
  const redactions = redactInputsOf(state, page);
  if (state === undefined || redactions === undefined) return { ask: { p, redact: undefined }, key: base };
  const edits = imageEditsOn(state, page);
  const key = `${base}\u0000r${appliedKey(redactionsOn(state, page))}\u0000i${imageEditsKey(edits)}`;
  return { ask: { p, redact: { redactions, images: edits.map(toImageInput) } }, key };
}

/** 캐시 한 벌의 상태(칸·진행 중 읽기·오류 원인·판 번호) */
interface Cache {
  readonly deps: ImageDrawDeps;
  readonly limit: number;
  readonly entries: Map<string, ImageDrawEntry>;
  readonly inflight: Map<string, Promise<ImageDrawList>>;
  readonly errors: Map<string, unknown>;
  readonly listeners: Set<() => void>;
  generation: number;
}

function notify(c: Cache): void {
  for (const cb of [...c.listeners]) cb();
}

/** 칸을 넣거나(null 이면 뺀다) 맨 뒤(가장 최근)로 옮기고 상한을 넘으면 가장 오래된 칸을 내보낸다 */
function put(c: Cache, key: string, entry: ImageDrawEntry | null): void {
  c.entries.delete(key);
  if (entry !== null) c.entries.set(key, entry);
  while (c.entries.size > Math.max(1, c.limit)) c.entries.delete(c.entries.keys().next().value!);
  notify(c);
}

/** 엔진에서 읽어 칸에 둔다. 그 사이 clear 됐으면(판이 바뀜) 칸을 건드리지 않는다 */
function read(c: Cache, ask: Ask, key: string): Promise<ImageDrawList> {
  const gen = c.generation;
  put(c, key, LOADING);
  const { p, redact } = ask;
  const run = (async () => {
    try {
      const list = await (redact === undefined ? c.deps.engine.imageDraws(p.source, p.sourceIndex) : c.deps.engine.imageDraws(p.source, p.sourceIndex, undefined, redact));
      if (gen === c.generation) put(c, key, { state: "ready", list });
      return list;
    } catch (e) {
      if (gen === c.generation) failed(c, ask, key, e);
      throw e;
    }
  })();
  const cleared = () => void (c.inflight.get(key) === run && c.inflight.delete(key));
  run.then(cleared, cleared);
  c.inflight.set(key, run);
  return run;
}

/** 끊김이면 칸을 지우고, 그 밖에는 error 칸(retry 가 다시 읽는다) */
function failed(c: Cache, ask: Ask, key: string, e: unknown): void {
  if (isInterruption(e)) return put(c, key, null);
  c.errors.set(key, e);
  const retry = (): void => {
    if (c.entries.get(key)?.state !== "error") return;
    c.errors.delete(key);
    read(c, ask, key).catch(() => {});
  };
  put(c, key, { state: "error", retry });
}

function load(c: Cache, page: PageId): Promise<ImageDrawList> {
  const at = askOf(present(c), page);
  if (at === null) return Promise.resolve(EMPTY_LIST);
  const { ask, key } = at;
  const have = c.entries.get(key);
  if (have?.state === "ready") return Promise.resolve(have.list);
  if (have?.state === "error") return Promise.reject(c.errors.get(key));
  return c.inflight.get(key) ?? read(c, ask, key);
}

const present = (c: Cache): DocState | undefined => c.deps.store.getState().doc?.history.present;

export function createImageDrawStore(deps: ImageDrawDeps, limit = IMAGE_DRAW_CACHE_LIMIT): ImageDrawStore {
  const c: Cache = { deps, limit, entries: new Map(), inflight: new Map(), errors: new Map(), listeners: new Set(), generation: 0 };
  return {
    get(page) {
      const state = present(c);
      const at = askOf(state, page);
      if (at === null) return state !== undefined && state.order.includes(page) ? EMPTY_READY : IDLE;
      return c.entries.get(at.key) ?? IDLE;
    },
    load: (page) => load(c, page),
    prefetch: (page) => void load(c, page).catch(() => {}),
    clear() {
      c.generation += 1;
      c.entries.clear();
      c.inflight.clear();
      c.errors.clear();
      notify(c);
    },
    subscribe(listener) {
      c.listeners.add(listener);
      return () => void c.listeners.delete(listener);
    },
  };
}
