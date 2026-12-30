// 앱 상태 전이. 같은 상태를 돌려주면 구독자에게 알리지 않는다.
import { clampZoom } from "../core/zoom.ts";
import { isFindAction, reduceFind, type FindAction } from "./find-reduce.ts";
import { isEditAction, reduceEdit } from "./edit-reduce.ts";
import { isDocViewAction, reduceDocView } from "./doc-reduce.ts";
import { isInsertAction, reduceInsert } from "./insert-reduce.ts";
import { isSplitAction, reduceSplit } from "./split-reduce.ts";
import { isObjectAction, reduceObject } from "./object-reduce.ts";
import { isLineAction, reduceLine } from "./line-reduce.ts";
import { isParagraphAction, reduceParagraph } from "./paragraph-reduce.ts";
import { isImageAction, reduceImage, settleImageSel } from "./image-reduce.ts";
import { isRedactAction, reduceRedact } from "./redact-reduce.ts";
import { isFormAction, reduceForm } from "./form-reduce.ts";
import { isFindMarkAction, reduceFindMark } from "./redact-find-reduce.ts";
import { pageCountOf } from "./doc-access.ts";
import {
  acceptsFiles, initialAppState, initialDownload, initialEditView, type AppAction, type AppPhase, type AppState, type ScreenPhase, type ViewState,
} from "./app-store.ts";

/** 문서에 딸린 상태의 처음 값(문서를 놓으면 모두 이 값으로). app-store 와 서로 가져오므로 모듈을 읽을 때가 아니라 부를 때 만든다 */
function docScoped(): Partial<AppState> {
  const { view, jump, find, download, extract } = initialAppState;
  return { view, jump, find, download, extract, ...initialEditView };
}

// 검사하는 동안 보일 화면. 여는 중·암호 단계는 새 파일이 오는 순간 버려지므로 첫 화면을 보인다.
function screenUnder(phase: AppPhase): ScreenPhase {
  switch (phase.kind) {
    case "checking":
      return phase.under;
    case "empty":
    case "error":
    case "ready":
      return phase;
    default:
      return { kind: "empty" };
  }
}

function reduceOpening(state: AppState, action: AppAction): AppState {
  const { phase } = state;
  if (isFindAction(action)) return withFind(state, action);
  switch (action.type) {
    case "password-needed": {
      if (phase.kind !== "opening" && phase.kind !== "password") return state;
      const attempt = phase.kind === "password" ? phase.attempt + 1 : 1;
      return { ...state, phase: { kind: "password", name: phase.name, wrong: action.wrong, attempt } };
    }
    case "password-accepted":
      return phase.kind === "password" ? { ...state, phase: { kind: "opening", name: phase.name } } : state;
    case "opened":
      return phase.kind === "opening" ? { ...initialAppState, phase: { kind: "ready" }, doc: action.doc } : state;
    case "doc-released": {
      if (state.doc === null) return state;
      if (phase.kind === "ready") return initialAppState;
      // 그 밖의 단계(검사 중·질문 중)는 단계는 두고 문서에 딸린 상태를 모두 처음으로 — 갈래마다 고르지 않는다(최종 검토: 검사 중
      // 갈래에서 내려받기·추출·찾기가 남던 비대칭)
      const under = phase.kind === "checking" && phase.under.kind === "ready" ? { phase: { ...phase, under: { kind: "empty" } as const } } : {};
      return { ...state, ...docScoped(), doc: null, ...under };
    }
    case "rejection-dismissed":
      return state.rejected === null ? state : { ...state, rejected: null };
    case "current-page":
      if (state.doc === null || state.view.currentPage === action.page) return state;
      return { ...state, view: { ...state.view, currentPage: action.page } };
    case "go-to-page": {
      // 원본 쪽 수가 아니라 지금 편집 상태의 쪽 수로 자른다
      const last = (state.doc === null ? 0 : pageCountOf(state.doc)) - 1;
      if (last < 0) return state;
      const page = Number.isFinite(action.page) ? Math.min(last, Math.max(0, Math.trunc(action.page))) : 0;
      const view = state.view.currentPage === page ? state.view : { ...state.view, currentPage: page };
      return { ...state, view, jump: { page, seq: (state.jump?.seq ?? 0) + 1 } };
    }
    default:
      return state.doc === null ? state : withView(state, reduceView(state.view, action));
  }
}

/** 찾기 동작(isFindAction 의 명시 목록)은 find-reduce 가 맡는다. 문서가 없으면 받지 않는다 */
function withFind(state: AppState, action: FindAction): AppState {
  if (state.doc === null) return state;
  const find = reduceFind(state.find, action);
  return find === state.find ? state : { ...state, find };
}

function withView(state: AppState, view: ViewState): AppState {
  return view === state.view ? state : { ...state, view };
}

// 배율·맞춤. 같은 값이면 같은 객체를 돌려준다
function reduceView(view: ViewState, action: AppAction): ViewState {
  switch (action.type) {
    case "zoom-changed": {
      const zoom = clampZoom(action.zoom);
      return zoom === view.zoom && view.fit === "none" ? view : { ...view, zoom, fit: "none" };
    }
    case "fit-chosen":
      return { ...view, fit: view.fit === action.fit ? "none" : action.fit };
    case "fit-applied": {
      if (view.fit === "none") return view; // 맞춤을 푼 뒤 늦게 온 값
      const zoom = clampZoom(action.zoom);
      const fit = view.fit === "initial" ? "none" : view.fit;
      return zoom === view.zoom && fit === view.fit ? view : { ...view, zoom, fit };
    }
    default:
      return view;
  }
}

// 열린 문서가 있으면 그 화면으로 돌아간다(새 파일 거절·큰 파일 질문 취소). 문서는 읽기를 시작할 때에야 놓는다.
// 보던 자리(배율·현재 쪽)와 찾기 상태, 진행 중인 내려받기, 선택·편집 알림·스크롤 요청·편집 잠금·끼워 넣기, 넣기 도구·개체 편집 상태
// (initialEditView 의 칸 전부)는 그대로 둔다.
function backToDocument(state: AppState, rejected: AppState["rejected"]): AppState {
  const { doc, view, jump, find, download, extract } = state;
  const edit = Object.fromEntries(Object.keys(initialEditView).map((k) => [k, state[k as keyof typeof initialEditView]])) as Pick<AppState, keyof typeof initialEditView>;
  return { ...initialAppState, phase: { kind: "ready" }, doc, rejected, view, jump, find, download, extract, ...edit };
}

/** 상태 전이. 모든 전이 뒤에 그림 고름을 정리한다(image-reduce.ts settleImageSel — 쪽 지움·개체 고름·도구 바뀜) */
export function reduceApp(state: AppState, action: AppAction): AppState {
  const next = reduceAction(state, action);
  return next === state ? state : settleImageSel(state, next);
}

function reduceAction(state: AppState, action: AppAction): AppState {
  const { phase } = state;
  switch (action.type) {
    case "check-started":
      return { ...state, phase: { kind: "checking", name: action.name, under: screenUnder(phase) }, notice: null, dropBlocked: false, rejected: null };
    case "read-started":
      return {
        phase: { kind: "reading", name: action.name, loaded: 0, total: action.total },
        notice: action.notice ?? null,
        dropBlocked: false,
        doc: null,
        rejected: null,
        view: initialAppState.view,
        jump: null,
        find: initialAppState.find,
        download: initialDownload,
        extract: initialDownload,
        ...initialEditView,
      };
    case "read-progress": {
      // 취소 뒤에 늦게 도착한 값, 줄어드는 값, 숫자가 아닌 값은 버린다(진행률은 단조 증가)
      if (phase.kind !== "reading" || !Number.isFinite(action.loaded)) return state;
      const loaded = Math.min(Math.max(action.loaded, phase.loaded), phase.total);
      return loaded === phase.loaded ? state : { ...state, phase: { ...phase, loaded } };
    }
    case "large-confirm":
      return { ...state, phase: { kind: "confirm-large", name: action.name, size: action.size }, dropBlocked: false };
    case "discard-confirm":
      return state.doc === null ? state : { ...state, phase: { kind: "confirm-discard", name: action.name }, dropBlocked: false };
    case "read-finished":
      return phase.kind === "reading" ? { ...state, phase: { kind: "opening", name: phase.name } } : state;
    case "failed":
      if (state.doc !== null) return backToDocument(state, { reason: action.reason, name: action.name });
      return { ...initialAppState, phase: { kind: "error", reason: action.reason, name: action.name } };
    case "drop-blocked": {
      const busy = !acceptsFiles(phase.kind);
      return busy && !state.dropBlocked ? { ...state, dropBlocked: true } : state;
    }
    case "reset":
      if (state.doc !== null) return phase.kind === "ready" && state.rejected === null ? state : backToDocument(state, null);
      return state === initialAppState || (phase.kind === "empty" && state.notice === null) ? state : initialAppState;
    default:
      if (isEditAction(action)) return reduceEdit(state, action);
      if (isInsertAction(action)) return reduceInsert(state, action);
      if (isSplitAction(action)) return reduceSplit(state, action);
      if (isObjectAction(action)) return reduceObject(state, action);
      if (isLineAction(action)) return reduceLine(state, action);
      if (isParagraphAction(action)) return reduceParagraph(state, action);
      if (isImageAction(action)) return reduceImage(state, action);
      if (isRedactAction(action)) return reduceRedact(state, action);
      if (isFormAction(action)) return reduceForm(state, action);
      if (isFindMarkAction(action)) return reduceFindMark(state, action); // 찾기 창 [찾은 곳 가리기 표시](5단계 B3 과제 16)
      return isDocViewAction(action) ? reduceDocView(state, action) : reduceOpening(state, action);
  }
}
