// 앱 상태. 라이브러리 없이 reducer + 구독으로 만든다(React 쪽은 useStore 가 useSyncExternalStore 로 읽는다).
// 상태 전이는 app-reduce.ts 에 있다.
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { FormSummary } from "../core/form-fields.ts";
import type { DocState, PageId, SourceId } from "../core/doc-state.ts";
import { isDirty, type History, type MergeTag } from "../core/history.ts";
import type { ObjectId } from "../core/objects.ts";
import { EMPTY_SELECTION, type Selection } from "../core/selection.ts";
import type { ViewOnlyReason } from "./diagnosis-messages.ts";
import type { BuildDetail, BuildNotice, Diagnosis, PageInfo } from "../engine/protocol.ts";
import { reduceApp } from "./app-reduce.ts";
import { initialFind, type FindAction, type FindState } from "./find-reduce.ts";
import type { ObjectAction } from "./object-reduce.ts";
import type { LineAction, LineNotice } from "./line-reduce.ts";
import type { ParagraphAction } from "./paragraph-reduce.ts";
import type { ImageAction, ImageSelection } from "./image-reduce.ts";
import type { RedactAction } from "./redact-reduce.ts";
import type { FormAction } from "./form-reduce.ts";
import { initialRedactUi, type RedactUi } from "./redact-state.ts";
import type { FindMarkAction } from "./redact-find-reduce.ts";
import { initialFindMark, type FindMarkState } from "./redact-find-state.ts";

export { reduceApp } from "./app-reduce.ts";
export { initialFind, type FindAction, type FindState } from "./find-reduce.ts";

export type OpenFailure = "empty" | "not-pdf" | "damaged" | "undecryptable" | "read-failed" | "folder";

// 화면 한 장에 대응하는 단계
export type ScreenPhase =
  | { kind: "empty" }
  | { kind: "reading"; name: string; loaded: number; total: number }
  | { kind: "confirm-large"; name: string; size: number }
  // 변경이 있는 문서를 두고 새 파일을 열려 할 때의 질문(과제 14). 문서는 답할 때까지 그대로다
  | { kind: "confirm-discard"; name: string }
  | { kind: "opening"; name: string }
  // attempt: 암호를 물은 횟수. 화면이 물을 때마다 입력 창을 새로 시작하는 데 쓴다(암호 자체는 상태에 두지 않는다)
  | { kind: "password"; name: string; wrong: boolean; attempt: number }
  | { kind: "ready" }
  | { kind: "error"; reason: OpenFailure; name: string };

// checking: 파일 앞부분을 보며 PDF 인지 거르는 중. 그동안 화면은 under(직전에 보이던 화면)를 그대로 보인다.
export type AppPhase = ScreenPhase | { kind: "checking"; name: string; under: ScreenPhase };

/**
 * 화면이 쥔 원본 하나(바탕 문서 또는 끼워 넣은 문서). 원본 바이트의 주인은 엔진 워커이고, 화면은 사용자가 준 File(Blob)과
 * 그 원본을 그리는 PDF.js 문서만 들고 있는다. 편집 가능한 원본의 pdf 는 엔진의 정규화본으로 연 것이다(과제 2b).
 */
export interface LoadedSource {
  readonly id: SourceId;
  readonly name: string;
  readonly pdf: PDFDocumentProxy;
  /** 원본 쪽 번호 순서의 쪽 크기·회전(편집 상태와 무관) */
  readonly pages: readonly PageInfo[];
  /** 사용자가 준 파일. 변경 없는 내려받기와 엔진 재열기(reload)가 읽는다 */
  readonly original: Blob;
  /** 엔진이 본 암호·제한(끼워 넣은 문서의 안내용). 바탕 문서는 diagnosis 를 쓴다 */
  readonly encrypted: boolean;
  /** 큰 그림 상한에 걸린 원본 쪽 번호(OpenResult.largeImagePages). 모르면 null */
  readonly largeImagePages: readonly number[] | null;
  /** 엔진이 읽지 못해 저장 때 빠지는 객체 수(OpenResult.droppedObjects). 없거나 보기 전용이면 없음 */
  readonly droppedObjects?: number;
  /** 엔진이 읽은 양식 칸 요약(OpenResult.forms). 바탕 문서만 쓴다. AcroForm 이 없으면 없음 */
  readonly forms?: FormSummary;
}

/** 열린 문서. 바탕 문서의 원본은 doc-access.ts 의 baseSource 로 읽는다 */
export interface OpenDocument {
  readonly name: string;
  /** 바탕 문서의 원본 번호(엔진과 재열기가 함께 쓰는 식별자, DocState.base 와 같다) */
  readonly sourceId: SourceId;
  /**
   * 화면이 쥔 원본들(바탕 문서 포함). 끼워 넣은 원본은 이력(past·present·future·base·saved)이 하나도 가리키지 않게 되면
   * source-release.ts 가 놓고 여기서 뺀다
   */
  readonly sources: ReadonlyMap<SourceId, LoadedSource>;
  /** 보기 전용 문서에서 첫 쪽 크기로 나머지 쪽을 어림했으면 참(그리는 과제가 실제 크기로 바꾼다) */
  readonly pagesEstimated: boolean;
  readonly history: History<DocState>;
  readonly diagnosis: Diagnosis | null;
  /** 엔진이 열지 못했거나 PDF.js 와 쪽 수가 달라 보기 전용일 때 그 이유 */
  readonly viewOnly: ViewOnlyReason | null;
}

/**
 * 편집 결과 알림(눈에 보이는 알림 + 상태 알림). seq 는 commit·undo·redo 마다 오른다 — 닫기(edit-notice-dismiss)는
 * 같은 seq 일 때만 받아 늦게 온 타이머가 새 알림을 지우지 않게 한다. undoable: 알림에 [실행 취소]를 둘지
 */
export interface EditNotice {
  readonly seq: number;
  readonly text: string;
  readonly undoable: boolean;
  /** 문구 앞에 든 끼워 넣은 파일의 이름(보이는 꼴). 화면이 이 부분만 <bdi> + 말줄임으로 감싼다. 끼워 넣기 알림에만 있다 */
  readonly fileName?: string;
}

/** 편집 뒤 스크롤 요청(seq 가 바뀔 때마다 한 번). keep 이 있으면 그 쪽을 보던 자리에 두고, 없으면 goTo 자리로 간다 */
export interface EditScroll {
  readonly seq: number;
  readonly keep: PageId | null;
  readonly goTo: number;
}

/** 쪽 편집·실행 취소·다시 실행을 막는 까닭(설계 결정 14: 끼워 넣는 동안). insert-state 가 켜고 끈다(insert-reduce.ts) */
export type EditLock = "inserting";

/** 끼워 넣기 한 번의 파일 하나가 거치는 단계 수(읽기 → 열기·확인 → 화면용 준비). 진행률의 분모는 total × 이 값 */
export const INSERT_STEPS = 3;

/**
 * 끼워 넣는 중(과제 12, insert-flow.ts). 있는 동안 editLock 이 "inserting" 이다.
 * index·total 은 PDF 로 보인 파일 기준(1부터). step 은 그 파일 안의 단계(1~INSERT_STEPS) — 진행률은
 * ((index - 1) × INSERT_STEPS + step - 1) / (total × INSERT_STEPS) 로 뒤로 가지 않는다.
 */
export interface InsertState {
  /** 지금 넣는 파일 이름 */
  readonly name: string;
  /** 1부터 */
  readonly index: number;
  readonly total: number;
  /** 이 쪽 뒤에 넣는다. null 은 맨 앞 */
  readonly afterId: PageId | null;
  readonly phase: "confirm-large" | "reading" | "checking" | "password";
  readonly wrongPassword: boolean;
  /** 암호를 물은 횟수(화면이 물을 때마다 입력 창을 새로 띄운다 — ScreenPhase 의 password 와 같은 쓰임) */
  readonly attempt: number;
  readonly step: number;
  /** confirm-large 에서 묻는 바이트 합(열린 원본 + 넣을 파일) */
  readonly largeBytes?: number;
}

/** 끼워 넣기가 끝난 뒤의 안내(닫을 수 있다). reason 은 화면 문구(insert-text.ts 의 insertRefusalReason) */
export interface InsertReport {
  readonly seq: number;
  readonly failures: readonly { name: string; reason: string }[];
  readonly warnings: readonly string[];
  /** 그 넣기로 들어간 쪽. 실행 취소 등으로 모두 문서에서 빠지면 안내를 걷는다(최종 검토 Minor 3). 넣은 쪽이 없으면 빈 목록 */
  readonly pages: readonly PageId[];
}

/**
 * 맞춤 상태. "width"·"page" 가 켜져 있으면 문서 영역 크기가 바뀔 때 배율이 따라간다.
 * "initial" 은 문서를 막 연 상태: 문서 영역 크기를 알게 되면 폭 맞춤(100% 상한)을 한 번 적용하고 "none" 이 된다.
 */
export type FitMode = "none" | "width" | "page" | "initial";

/** 문서를 보는 상태. 문서를 열 때마다 처음 값으로 돌아간다 */
export interface ViewState {
  /** 배율. 1 = 100%(사용자 단위 1 = 96/72 CSS px, 설계 결정 1). ZOOM_MIN~ZOOM_MAX */
  readonly zoom: number;
  /** 화면 가운데에 걸친 쪽(0부터) */
  readonly currentPage: number;
  readonly fit: FitMode;
}

export const initialView: ViewState = { zoom: 1, currentPage: 0, fit: "initial" };

/** 쪽 이동 요청. 문서 영역이 받아 스크롤한다. seq 가 바뀔 때마다 한 번(같은 쪽으로 다시 이동해도 동작한다) */
export interface PageJump {
  readonly page: number;
  readonly seq: number;
}

/**
 * 결과 파일 만들기(내려받기 — 과제 14, 추출 — 2단계 과제 13)의 상태. busy: 결과를 만드는 중(버튼은 즉시 막는다). error: 화면에 보일
 * 실패 문구. notices: 결과 안내 — 비어 있지 않으면 저장 전에 확인 창을 띄운다. detail: 그 안내의 수치(엔진 BuildDetail).
 * lines: 확인 창에 보일 줄(noticeText — 만들기를 시작한 상태의 원본 이름으로 만든다). 문서를 새로 열거나 닫으면 처음 값.
 */
export interface DownloadState {
  readonly busy: boolean;
  readonly error: string | null;
  readonly notices: readonly BuildNotice[];
  readonly detail: BuildDetail | null;
  readonly lines: readonly string[];
}

export const initialDownload: DownloadState = { busy: false, error: null, notices: [], detail: null, lines: [] };

/** 나누기 방식의 종류(쪽마다·N쪽씩·선택한 쪽 앞에서) */
export type SplitKind = "each" | "every" | "before";

/** 대화상자에서 고른 방식과 N쪽씩 입력 글자(정수가 아니어도 그대로 둔다 — 막는 이유가 보인다) */
export interface SplitChoice {
  readonly kind: SplitKind;
  readonly nText: string;
}

/** 나누기(과제 15, 스펙 4.5). 상태 전이는 split-reduce.ts */
export interface SplitState {
  /** 대화상자가 떠 있다 */
  readonly open: boolean;
  /**
   * 고른 방식(과제 15 검토 B-1). 대화상자가 다른 창(바꿔 열기 경고)에 가려졌다 돌아오면 다시 그려지므로 화면 상태가 아니라 여기에 둔다 —
   * 만드는 중에 보이는 방식이 만드는 방식과 같다. 창을 새로 열면 처음 값
   */
  readonly choice: SplitChoice;
  /** 만드는 중(done 은 끝난 파일 수 — 뒤로 가지 않는다) */
  readonly progress: { readonly done: number; readonly total: number } | null;
  readonly error: string | null;
  /** 저장 전 확인할 알림 줄(없으면 null). 있는 동안은 답을 기다린다 */
  readonly notices: readonly string[] | null;
}

export const initialSplit: SplitState = { open: false, choice: { kind: "each", nText: "2" }, progress: null, error: null, notices: null };

/** 결과 파일을 저장했다는 일회성 알림(과제 15 검토 B-2 — 내려받기·추출·나누기). seq 가 바뀔 때마다 한 번 읽는다 */
export interface SavedNotice {
  readonly seq: number;
  readonly text: string;
}

/** 넣기 도구(3단계 스펙 4.1, 계획 설계 결정 27). 하나만 켜진다 */
export type ToolId =
  | "select" | "text" | "image" | "signature" | "rect" | "ellipse" | "line" | "arrow" | "draw" | "highlight" | "underline" | "strike" | "note"
  // 5단계 B1 과제 11a(D22): 가리기 영역 그리기. 영역은 개체가 아니라 DocState.redactions 다(redact-reduce.ts)
  | "redact";

/**
 * 개체를 하나 넣어도 선택 도구로 돌아가지 않는 이어 쓰는 도구(스펙 4.1). 가리기(5단계 B1)는 영역을 여럿 이어 그리므로 켜진 채 남는다 —
 * 영역 넣기(redact-add)는 개체 흐름을 거치지 않아 도구를 바꾸지 않지만, 같은 규칙임을 여기 적어 둔다
 */
export const STICKY_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>(["draw", "highlight", "underline", "strike", "redact"]);

/** 고른 개체(이력에 넣지 않는 화면 상태 — 스펙 3.2). 개체는 한 쪽에서만 고른다. 없으면 page null·ids 빈 배열 */
export interface ObjectSelection {
  readonly page: PageId | null;
  readonly ids: readonly ObjectId[];
}

export const EMPTY_OBJECT_SELECTION: ObjectSelection = Object.freeze({ page: null, ids: Object.freeze([]) as readonly ObjectId[] });

/** 개체 쪽 알림 하나. seq 는 새 알림마다 오른다(같은 문구가 되풀이되어도 다시 읽는다) */
export interface ObjectNotice {
  readonly seq: number;
  readonly text: string;
}

/** 결과 파일을 만드는 일의 종류. 상태는 AppState 의 같은 이름 칸(download·extract)에 있다 */
export type ExportJob = "download" | "extract";

export interface AppState {
  readonly phase: AppPhase;
  // 진행 화면 위에 잠깐 보이는 안내(예: 여러 파일 중 하나만 연다는 알림)
  readonly notice: string | null;
  // 읽는 중에 놓은 파일을 받지 않았다는 표시(화면이 안내 문구를 띄운다)
  readonly dropBlocked: boolean;
  readonly doc: OpenDocument | null;
  /** 문서가 열린 채 새 파일을 거절했을 때의 이유. 문서는 그대로 두고 문서 화면 위에 알린다 */
  readonly rejected: { reason: OpenFailure; name: string } | null;
  readonly view: ViewState;
  /** 마지막 쪽 이동 요청(문서를 새로 열면 null) */
  readonly jump: PageJump | null;
  /** 찾기(과제 13). 문서를 새로 열거나 닫으면 처음 값(검색어도 지운다) */
  readonly find: FindState;
  readonly download: DownloadState;
  /** 고른 쪽만 내려받기(추출, 과제 13). 내려받기와 같은 꼴 — 저장 지점은 옮기지 않는다 */
  readonly extract: DownloadState;
  /** 썸네일 선택. 이력에 넣지 않는 화면 상태(스펙 3장). 문서를 새로 열거나 닫으면 비운다 */
  readonly selection: Selection;
  readonly editNotice: EditNotice | null;
  readonly editScroll: EditScroll | null;
  readonly editLock: EditLock | null;
  /** 끼워 넣는 중(과제 12). 문서를 새로 열거나 닫으면 null */
  readonly insert: InsertState | null;
  readonly insertReport: InsertReport | null;
  /** 나누기(과제 15). 문서를 새로 열거나 닫으면 처음 값 */
  readonly split: SplitState;
  /** 마지막으로 저장한 결과 파일의 알림(상태 알림으로 한 번 읽는다). 문서를 새로 열거나 닫으면 null */
  readonly savedNotice: SavedNotice | null;
  // ── 3단계(과제 10): 넣기 도구·개체 편집. 모두 문서를 새로 열거나 닫으면 처음 값(initialEditView) ──
  /** 켜진 넣기 도구 */
  readonly tool: ToolId;
  /** 고른 개체 */
  readonly objectSel: ObjectSelection;
  /** 마지막 합칠 수 있는 개체 commit 의 태그와 그 결과 상태(commitMerged 의 last). 실행 취소·다시 실행·선택·도구·다른 commit 이 지운다 */
  readonly mergeTail: { readonly tag: MergeTag; readonly state: DocState } | null;
  /** 마지막 개체 commit 이 만든 상태(롤백 조건 — 설계 결정 20). 실행 취소·다시 실행·쪽 편집 commit 이 지운다 */
  readonly lastObjectCommit: DocState | null;
  /** 개체 편집 결과의 상태 알림(눈에 보이는 알림 없음 — 설계 결정 19) */
  readonly objectStatus: ObjectNotice | null;
  /** 눈에 보이는 개체 오류 알림(롤백·그림 실패 등 — 과제 11 이 보인다) */
  readonly objectError: ObjectNotice | null;
  // ── 4단계 A(과제 11): 기존 글 고치기 ──
  /** 글 편집의 상태 알림(판정·거절·원래대로 — 문구는 line-text.ts). 문서를 새로 열거나 닫으면 null */
  readonly lineStatus: LineNotice | null;
  // ── 5단계 A(과제 5): 기존 그림 편집 ──
  /** 고른 그림(D16 — 개체 고름과 함께 있지 않다). 문서를 새로 열거나 닫으면, 그 쪽이 사라지면 null */
  readonly imageSel: ImageSelection | null;
  // ── 5단계 B1(과제 9): 가리기 ──
  /** 가리기 앱 기억(막힘 까닭·적용 단계·적용 때의 셈 — redact-state.ts). 이력에 넣지 않는다. 문서를 새로 열거나 닫으면 처음 값 */
  readonly redactUi: RedactUi;
  /** 찾기 창 [찾은 곳 가리기 표시](5단계 B3 과제 16 — redact-find-state.ts). 이력에 넣지 않는다. 문서를 새로 열거나 닫으면 처음 값 */
  readonly findMark: FindMarkState;
}

export type AppAction =
  | { type: "check-started"; name: string }
  | { type: "read-started"; name: string; total: number; notice?: string | null }
  | { type: "read-progress"; loaded: number }
  | { type: "large-confirm"; name: string; size: number }
  | { type: "discard-confirm"; name: string }
  | { type: "read-finished" }
  | { type: "password-needed"; wrong: boolean }
  | { type: "password-accepted" }
  | { type: "opened"; doc: OpenDocument }
  | { type: "doc-released" }
  // 문서가 열려 있으면 오류 화면 대신 문서로 돌아가 거절 이유만 남긴다
  | { type: "failed"; reason: OpenFailure; name: string }
  | { type: "rejection-dismissed" }
  | { type: "current-page"; page: number }
  // 썸네일·쪽 번호 입력란: 그 쪽으로 이동한다(범위 밖은 가까운 쪽). 현재 쪽도 바로 그 쪽이 된다
  | { type: "go-to-page"; page: number }
  // 사용자가 배율을 바꿨다(버튼·휠·단축키): 맞춤을 푼다
  | { type: "zoom-changed"; zoom: number }
  // 맞춤 버튼: 켜거나(다른 것을 고르면 바꾸고) 켜진 것을 다시 누르면 끈다. 배율은 문서 영역이 계산해 fit-applied 로 준다
  | { type: "fit-chosen"; fit: "width" | "page" }
  // 문서 영역이 맞춤으로 계산한 배율(처음 열 때·맞춤을 켰을 때·영역 크기가 바뀔 때)
  | { type: "fit-applied"; zoom: number }
  | { type: "drop-blocked" }
  // 썸네일 선택(selection.ts). range 의 기준 쪽이 없으면 fallbackAnchor, 그것도 없으면 지금 쪽
  | { type: "select"; mode: "only" | "toggle" | "range"; id: PageId; fallbackAnchor?: PageId }
  | { type: "select-all" }
  | { type: "select-clear" }
  // 편집 알림 닫기: 지금 알림의 seq 와 같을 때만
  | { type: "edit-notice-dismiss"; seq: number }
  // 놓은 끼워 넣은 원본을 sources 에서 뺀다(source-release.ts). 바탕 번호는 무시
  | { type: "sources-released"; ids: readonly SourceId[] }
  // 결과 파일(내려받기·추출·나누기)을 저장했다: 완료 알림을 남긴다(name 은 저장한 파일 이름)
  | { type: "file-saved"; name: string }
  | InsertAction
  | SplitAction
  | FindAction
  | EditAction
  | ObjectAction
  | LineAction
  | ParagraphAction
  | ImageAction
  | RedactAction
  | FormAction
  | FindMarkAction
  // 문서가 열려 있으면 문서 화면으로, 없으면 첫 화면으로
  | { type: "reset" };

/** 끼워 넣기(과제 12). 상태 전이는 insert-reduce.ts */
export type InsertAction =
  | { type: "insert-state"; insert: InsertState | null }
  // 원본을 sources 에 더하고 commit 을 한 번에(이력이 가리키는 원본은 늘 sources 에 있다 — source-release.ts). 끼워 넣는 중에도 받는다
  | { type: "insert-commit"; source: LoadedSource; next: DocState }
  // 여러 파일을 넣고 끝남: 첫 파일의 첫 새 쪽으로 가고 넣은 것 전부를 알린다(과제 12 검토 Minor 5). files: 파일마다 새 쪽 번호
  | { type: "insert-landed"; files: readonly (readonly PageId[])[]; hadSelection: boolean }
  | { type: "insert-report"; failures: InsertReport["failures"]; warnings: InsertReport["warnings"]; pages?: InsertReport["pages"] }
  | { type: "insert-report-dismiss"; seq: number };

/** 나누기(과제 15). 상태 전이는 split-reduce.ts. 문서가 없으면 받지 않는다 */
export type SplitAction =
  | { type: "split-open" }
  // 고른 방식·입력(만드는 중에는 받지 않는다)
  | { type: "split-choice"; choice: SplitChoice }
  // 닫기(저장을 마쳤거나 사용자가 닫음): 처음 값으로
  | { type: "split-close" }
  // 방식 고르기로 돌아간다(취소·알림에서 그만둠). 창은 열린 채
  | { type: "split-reset" }
  | { type: "split-progress"; done: number; total: number }
  | { type: "split-notices"; lines: readonly string[] }
  | { type: "split-failed"; error: string };

/** 편집 기록(실행 취소 구조)과 내려받기. 상태 전이는 edit-reduce.ts */
export type EditAction =
  | { type: "commit"; next: DocState }
  | { type: "undo" }
  | { type: "redo" }
  // job 이 없으면 내려받기(download), "extract" 면 추출 상태(AppState.extract)를 바꾼다
  | { type: "download-started"; job?: ExportJob }
  | { type: "download-notices"; job?: ExportJob; notices: readonly BuildNotice[]; detail?: BuildDetail; lines?: readonly string[] }
  // 저장했거나 사용자가 취소했다: 처음 값으로
  | { type: "download-finished"; job?: ExportJob }
  // 저장(내려받기 시작)이 끝났다: 그 문서의 저장 지점을 build 를 시작한 때의 상태로 옮기고 내려받기 상태를 처음으로(내려받기만)
  | { type: "download-saved"; sourceId: string; saved: DocState }
  | { type: "download-failed"; job?: ExportJob; error: string }
  | { type: "download-error-dismissed"; job?: ExportJob };

// 새 파일을 받는 단계. 읽는 중·큰 파일 질문·변경 경고에서는 받지 않고 막았다고 알린다(취소 버튼·질문이 있는 화면이다).
// 검사 중·여는 중·암호 창·편집 화면에서는 받아서 앞의 일을 버린다.
export function acceptsFiles(kind: AppPhase["kind"]): boolean {
  return kind !== "reading" && kind !== "confirm-large" && kind !== "confirm-discard";
}

/** 문서에 딸린 편집 화면 상태의 처음 값. 문서를 새로 열거나 닫을 때 이 값으로 돌린다 */
export const initialEditView = {
  selection: EMPTY_SELECTION,
  editNotice: null,
  editScroll: null,
  editLock: null,
  insert: null,
  insertReport: null,
  split: initialSplit,
  savedNotice: null,
  tool: "select",
  objectSel: EMPTY_OBJECT_SELECTION,
  mergeTail: null,
  lastObjectCommit: null,
  objectStatus: null,
  objectError: null,
  lineStatus: null,
  imageSel: null,
  redactUi: initialRedactUi,
  findMark: initialFindMark,
} as const satisfies Pick<
  AppState,
  "selection" | "editNotice" | "editScroll" | "editLock" | "insert" | "insertReport" | "split" | "savedNotice" | "tool" | "objectSel" | "mergeTail" |
  "lastObjectCommit" | "objectStatus" | "objectError" | "lineStatus" | "imageSel" | "redactUi" | "findMark"
>;

export const initialAppState: AppState = {
  phase: { kind: "empty" }, notice: null, dropBlocked: false, doc: null, rejected: null, view: initialView, jump: null, find: initialFind, download: initialDownload,
  extract: initialDownload,
  ...initialEditView,
};

/** 열린 문서에 저장하지 않은 변경이 있는가(닫기 경고·새 파일 열기 경고) */
export function hasUnsavedChanges(state: AppState): boolean {
  return state.doc !== null && isDirty(state.doc.history);
}

/** 스토어 액션: 그 쪽(0부터)으로 이동 */
export function goToPage(index: number): AppAction {
  return { type: "go-to-page", page: index };
}

export interface AppStore {
  getState(): AppState;
  subscribe(cb: () => void): () => void;
  dispatch(action: AppAction): void;
}

export function createAppStore(): AppStore {
  let state = initialAppState;
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    subscribe(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    dispatch(action) {
      const next = reduceApp(state, action);
      if (next === state) return;
      state = next;
      for (const cb of [...listeners]) cb();
    },
  };
}
