// 개체 층(3단계 과제 12)이 앱에서 받는 것 한 묶음과, 쪽 하나가 앱 상태에서 읽는 값. 개체 층은 쪽마다 하나라 앱 상태 전체를
// props 로 받으면 상태가 바뀔 때마다 모든 쪽이 다시 그려진다 — 대신 쪽마다 자기 쪽 개체·고름만 읽어(useSyncExternalStore) 값이
// 같으면 같은 배열을 돌려준다. 개체 200개인 쪽을 끄는 동안 다른 쪽·개체 요소 목록은 다시 그리지 않는다(과제 12 성능 규칙).
import { useCallback, useRef, useSyncExternalStore } from "react";
import type { AppAction, AppStore, ToolId } from "../app/app-store.ts";
import type { AssetStore } from "../app/asset-store.ts";
import type { ImageConverter } from "../app/image-client.ts";
import type { FontStore } from "../app/font-store.ts";
import type { ImageInsert } from "../app/image-insert.ts";
import type { ImageDrawStore } from "../app/image-draw-store.ts";
import type { ImageEditFlow } from "../app/image-edit-flow.ts";
import type { ImageSelection } from "../app/image-reduce.ts";
import type { LineFontFlow } from "../app/line-font-flow.ts";
import type { InterimStore } from "../app/interim-store.ts";
import type { LineFlow } from "../app/line-flow.ts";
import type { LineInfoStore } from "../app/line-info-store.ts";
import type { ObjectEdit } from "../app/object-edit.ts";
import type { RecentSignatures } from "../app/recent-signatures.ts";
import type { ReplaceFlow } from "../app/replace-flow.ts";
import type { RedactAction } from "../app/redact-reduce.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import { redactionsOn, type Redaction } from "../core/redactions.ts";
import type { ObjectId, PageObject } from "../core/objects.ts";
import type { DraftStore } from "./draft-store.ts";
import type { ImageBusyStore } from "./image-draw-busy.ts";
import type { LineSessionStore } from "./line-session.ts";
import type { NoteSessionStore } from "./note-session.ts";
import type { TextHost } from "./text-editing.ts";
import type { FormStore } from "../app/form-store.ts";
import type { FormAction } from "../app/form-reduce.ts";
import type { FindMarkWiring } from "./FindMarkButton.tsx";
import type { EngineClient } from "../engine/client.ts";
import type { ParagraphSessionStore } from "./paragraph-session.ts";

export interface ObjectHost {
  readonly store: Pick<AppStore, "getState" | "subscribe">;
  readonly objects: ObjectEdit;
  readonly interim: InterimStore;
  readonly assets: Pick<AssetStore, "get" | "subscribe">;
  /** 앱 클립보드의 세션 토큰(시스템 클립보드에는 이것만 — 설계 결정 25) */
  readonly clipboardToken: string;
  /** 아직 넣지 않은 개체의 모습(키보드 그리기·과제 13~16 도구) */
  readonly draft: DraftStore;
  /** 넣기 도구가 하지 못한 일의 까닭을 화면에 알린다(개체 오류 알림 — 과제 13: objects.add 거절·막힌 편집) */
  readonly report: (text: string) => void;
  /** 개체 편집의 상태 알림(object-status — 낭독만 하는 짧은 글: 끌기·그리기 취소, 키보드 그리기 시작·버림 — 과제 12 수정 1회차) */
  readonly status: (text: string) => void;
  /** 그림 넣기(과제 14): 쪽에 끌어 놓은 그림을 넣고(run), 놓일 자리의 스켈레톤을 읽고(progress), Esc·[취소]로 멈춘다(cancel). 없으면 쪽 끌어 놓기를 받지 않는다 */
  readonly images?: Pick<ImageInsert, "run" | "progress" | "cancel">;
  /** 기존 그림 편집(5단계 A 과제 5 — 화면은 과제 6·7): 쪽별 그림 목록 캐시와 편집 흐름. 없으면 기존 그림을 고르지 않는다 */
  readonly drawn?: ImageDrawWiring;
  /** 가리기 영역 편집(5단계 B1 과제 11b — 영역 넣기·옮기기·지우기 사건을 보낸다). 없으면 가리기 영역 층·패널이 아무것도 하지 않는다 */
  readonly redact?: RedactWiring;
  /** 양식 채우기(5단계 C 과제 14): 양식 모드 창고와 칸 값 사건 보내기. 없으면 알림 줄(FormBar)이 없다 */
  readonly forms?: FormWiring;
  /** 5단계 D — 문단 편집 연결. 없으면 [문단으로 편집] 단추·문단 자리가 그려지지 않는다 */
  readonly paragraphs?: ParagraphWiring;
  /** 텍스트 상자(과제 15): 흐름(text-flow)·글꼴 창고·쓰는 중인 상자. 없으면 텍스트 도구·고치기가 아무것도 하지 않는다 */
  readonly text?: TextHost;
  /** 열린 메모 창(과제 16). 없으면 메모 도구·메모 열기가 아무것도 하지 않는다 */
  readonly notes?: NoteSessionStore;
  /** 서명 창(과제 17): 최근 서명(세션 메모리)과 그림 넣기와 함께 쓰는 그림 변환기. 없으면(또는 text 가 없으면) [서명]이 창을 열지 않는다 */
  readonly signatures?: { readonly recent: RecentSignatures; readonly converter: () => ImageConverter };
  /**
   * 기존 글 고치기(4단계 A 과제 12): 흐름·줄 정보 창고·화면 세션, 그리고 상태 알림(line-status — 고칠 수 없는 줄의 까닭·줄 층 안내).
   * 없으면 [글 고치기]·줄 층·글 두 번 누르기가 없다. replace: 찾아 바꾸기 흐름(4단계 B 과제 9 — 찾기 창의 바꾸기는 과제 11 이 단다. 없으면 바꾸기가 없다).
   * glyphFonts: 4단계 C 과제 11 의 글꼴 고르기
   */
  readonly lines?: {
    readonly flow: LineFlow; readonly infos: LineInfoStore; readonly session: LineSessionStore; readonly status: (text: string) => void;
    readonly replace?: ReplaceFlow;
    /** 새 글자를 넣을 글꼴 고르기(4단계 C 과제 11 — 글꼴 흐름·보유 글꼴 창고). 없으면 입력 칸 아래 글꼴 고르기가 없다 */
    readonly glyphFonts?: GlyphFontWiring;
  };
}

/**
 * 기존 그림 편집 연결(ObjectHost.drawn): 그림 목록 캐시(get·load·prefetch·subscribe)와 편집 흐름, 그림 고르기(image-select 를 보낸다 — 과제 6),
 * 판정 중 표시(끌기·키가 함께 쓴다 — image-draw-busy.ts)
 */
export interface ImageDrawWiring {
  readonly draws: Pick<ImageDrawStore, "get" | "load" | "prefetch" | "subscribe">;
  readonly flow: ImageEditFlow;
  readonly select: (sel: ImageSelection | null) => void;
  readonly busy: ImageBusyStore;
}

/** 양식 채우기 연결(ObjectHost.forms) */
export interface FormWiring {
  readonly store: FormStore;
  /** 보유 글꼴 창고: 대체 한글 글꼴(sans-400)을 받고(ensure) 진행·오류를 보인다(FontProgress). 한글 값은 글꼴이 와야 보낸다(P1) */
  readonly fonts: FontStore;
  /** 칸 값 바꿈과, Tab 이 다른 쪽 칸으로 갈 때의 쪽 이동(go-to-page) */
  readonly dispatch: (a: FormAction | Extract<AppAction, { readonly type: "go-to-page" }>) => void;
}

/** 문단 편집 연결(ObjectHost.paragraphs). 흐름은 싣지 않는다 — 조각이 받은 뒤 store·engine 으로 짓는다(paragraphFlowOf — D38) */
export interface ParagraphWiring { readonly store: AppStore; readonly engine: Pick<EngineClient, "paragraphCandidate" | "paragraphJudge">; readonly session: ParagraphSessionStore }

/** 가리기 영역 편집 사건(redact-reduce.ts 의 넣기·옮기기·지우기) */
export type RedactEditAction = Extract<RedactAction, { readonly type: "redact-add" | "redact-move" | "redact-remove" }>;

/** 가리기 영역 편집 연결(ObjectHost.redact) */
export interface RedactWiring {
  readonly dispatch: (action: RedactEditAction) => void;
  /** 찾기 창 [찾은 곳 가리기 표시](5단계 B3 과제 16). 없으면 찾기 창에 그 단추가 없다 */
  readonly findMark?: FindMarkWiring;
}

/** 입력 칸 아래 글꼴 고르기가 받는 것(4단계 C 과제 11): 글꼴 흐름과 보유 글꼴 창고(대체 글꼴 받기·받기 진행) */
export interface GlyphFontWiring {
  readonly flow: LineFontFlow;
  readonly owned: FontStore;
}

/** 줄 고치기 연결(ObjectHost.lines — 있을 때). 줄 층·상자가 함께 쓴다(과제 14 수정 1 — 두 파일의 같은 타입을 하나로) */
export type LineWiring = NonNullable<ObjectHost["lines"]>;

export interface PageItem {
  readonly id: ObjectId;
  readonly obj: PageObject;
}

const NO_ITEMS: readonly PageItem[] = Object.freeze([]);
const NO_IDS: readonly ObjectId[] = Object.freeze([]);

/** state 의 그 쪽 개체(그리는 순서). 앞 값과 번호·개체가 모두 같으면 앞 배열 그대로 */
export function pageItems(state: DocState | undefined, page: PageId, prev: readonly PageItem[]): readonly PageItem[] {
  const ids = state !== undefined && Object.hasOwn(state.layers, page) ? state.layers[page]! : NO_IDS;
  if (ids.length === 0) return NO_ITEMS;
  const same = prev.length === ids.length && ids.every((id, i) => prev[i]!.id === id && prev[i]!.obj === state!.objects[id]);
  return same ? prev : ids.map((id) => ({ id, obj: state!.objects[id]! }));
}

/** 그 쪽 개체(지금 상태) — 그 쪽이 바뀌지 않으면 같은 배열 */
export function usePageItems(host: ObjectHost, page: PageId): readonly PageItem[] {
  const prev = useRef<readonly PageItem[]>(NO_ITEMS);
  const get = useCallback(() => (prev.current = pageItems(host.store.getState().doc?.history.present, page, prev.current)), [host, page]);
  return useSyncExternalStore(host.store.subscribe, get);
}

/** 그 쪽에서 고른 개체 번호(다른 쪽을 골랐으면 빈 배열) */
export function usePageSelection(host: ObjectHost, page: PageId): readonly ObjectId[] {
  const get = useCallback(() => {
    const sel = host.store.getState().objectSel;
    return sel.page === page ? sel.ids : NO_IDS;
  }, [host, page]);
  return useSyncExternalStore(host.store.subscribe, get);
}

/** 지금 넣기 도구 */
export function useHostTool(host: ObjectHost): ToolId {
  const get = useCallback(() => host.store.getState().tool, [host]);
  return useSyncExternalStore(host.store.subscribe, get);
}

/** 그 쪽의 아직 넣지 않은 개체 모습 */
export function usePageDraft(host: ObjectHost, page: PageId): PageObject | null {
  const get = useCallback(() => host.draft.get(page), [host, page]);
  return useSyncExternalStore(host.draft.subscribe, get);
}

const NO_REDACTIONS: readonly Redaction[] = Object.freeze([]);

/** 그 쪽의 가리기 영역(지금 상태, id 차례). 그 쪽 목록이 바뀌지 않으면 같은 배열(상태의 목록은 불변이다) */
export function usePageRedactions(host: Pick<ObjectHost, "store">, page: PageId): readonly Redaction[] {
  const get = useCallback(() => {
    const present = host.store.getState().doc?.history.present;
    return present === undefined ? NO_REDACTIONS : redactionsOn(present, page);
  }, [host, page]);
  return useSyncExternalStore(host.store.subscribe, get);
}
