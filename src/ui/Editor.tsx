import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { initialDownload, type AppState, type ToolId, type EditScroll, type FindAction, type FindState, type InsertReport, type InsertState, type OpenDocument, type PageJump, type ViewState } from "../app/app-store.ts";
import type { Notice } from "../app/diagnosis-messages.ts";
import { docPageGeometry, type ObjectEdit } from "../app/object-edit.ts";
import type { PageGeometry } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { DismissibleNotice } from "./DismissibleNotice.tsx";
import { InsertToolbar } from "./InsertToolbar.tsx";
import { useImageListPopover } from "./ImageDrawList.tsx";
import { PropertiesPanel } from "./PropertiesPanel.tsx";
import { bracketScope, routeBracket, toolBlockReason } from "./tool-meta.ts";
import { orderEndReason } from "./panel-fields.ts";
import { useObjectAnnouncement } from "./useObjectAnnouncement.ts";
import { useToolEscape } from "./useToolEscape.ts";
import type { ObjectHost } from "./object-host.ts";
import { useKeyboardPlace } from "./useKeyboardPlace.ts";
import { useObjectClipboard } from "./useObjectClipboard.ts";
import { useObjectKeys, type ObjectEditHandler } from "./useObjectKeys.ts";
import { useImageCancelKey, useImagePicker, useImageProgress } from "./useImageTool.ts";
import { busyHistoryActions, IMAGE_HISTORY_CANCEL_TEXT } from "./image-busy.ts";
import { ImageWaitNote } from "./ImageWaitNote.tsx";
import { currentPageId } from "./object-scope.ts";
import { usePanelReveal } from "./usePanelReveal.ts";
import { pageCountOf } from "../app/doc-access.ts";
import { DiagnosisBanner } from "./DiagnosisBanner.tsx";
import { FormBar } from "./FormBar.tsx";
import { DownloadNotice } from "./DownloadNotice.tsx";
import { InsertReportNotice } from "./InsertReportNotice.tsx";
import { NoticeFocusHandoff } from "./notice-focus-handoff.ts";
import type { EditActions, EditStatus } from "./edit-actions.ts";
import { DocumentWorkspace } from "./DocumentWorkspace.tsx";
import type { PreviewSource } from "./usePreviewWiring.ts";
import type { EditNotice } from "../app/app-store.ts";
import type { ImageProgressState } from "../app/image-progress.ts";
import type { Selection } from "../core/selection.ts";
import { PageActionBarPlaceholder } from "./PageActionBar.tsx";
import { PageSkeleton } from "./Skeleton.tsx";
import type { PageEditUi } from "./usePageEdit.ts";
import { RejectionNotice } from "./RejectionNotice.tsx";
import type { Platform, ShortcutAction } from "../app/shortcuts.ts";
import { zoomIn, zoomOut } from "../core/zoom.ts";
import { EDITOR_TITLE_ID, Toolbar } from "./Toolbar.tsx";
import { useShortcuts } from "./useShortcuts.ts";
import { useLineEntry } from "./useLineEntry.ts";
import { useZoomAnnouncement } from "./useZoomAnnouncement.ts";
import type { ZoomActions } from "./zoom-actions.ts";
import "./button.css";
import "./Editor.css";
import "./ThumbnailPanel.css";
import { THUMB_PANEL_NAME } from "../app/edit-text.ts";
import { editText } from "./text-editing.ts";
import { editNote } from "./note-tool.ts";
import { MarkBar } from "./MarkBar.tsx";
import { useSignatureOpen } from "./useSignatureOpen.tsx";
import { useRedactTool } from "./useRedactTool.ts";
import type { RedactApplyButtonProps } from "./RedactApplyButton.tsx";
import { pendingCount } from "../core/redactions.ts";

const A4_RATIO = 210 / 297;
export { EDITOR_TITLE_ID } from "./Toolbar.tsx";

interface Props {
  name: string;
  /** null 이면 여는 중(암호 창 포함) */
  doc: OpenDocument | null;
  notices: readonly Notice[];
  notice: string | null;
  /** 모달이 떠 있으면 배경을 막는다 */
  inert: boolean;
  onCancel: () => void;
  /** 문서가 열린 채 거절한 새 파일 */
  rejected: AppState["rejected"];
  onDismissRejected: () => void;
  view: ViewState;
  jump: PageJump | null;
  /** 편집 뒤 스크롤 요청(과제 8) */
  editScroll: EditScroll | null;
  zoomActions: ZoomActions;
  platform: Platform;
  onCurrentPage: (pageIndex: number) => void;
  onGoToPage: (pageIndex: number) => void;
  /** 앱 수준 상태 알림에 일회성 문구를 넣는다 */
  onAnnounce: (text: string) => void;
  /** 아직 읽히지 않은 알림 글을 거둔다(useStatusAnnouncement.retract — 개체 낭독의 마지막 것만·롤백). 없으면 거두지 않는다 */
  onRetract?: (texts: readonly string[]) => void;
  /** 찾기(과제 13) */
  find: FindState;
  onFind: (action: FindAction) => void;
  /** 실행 취소·다시 실행·내려받기(과제 14). 문서가 없으면 null */
  edit: EditStatus | null;
  editActions: EditActions;
  /** 쪽 편집(과제 10): 작업 줄·썸네일 선택·회전 단축키 */
  pageUi: PageEditUi;
  selection: Selection;
  editNotice: EditNotice | null;
  onDismissNotice: (seq: number) => void;
  /** 끼워 넣기(과제 12): 넣는 중, 끝난 뒤 안내 */
  insert: InsertState | null;
  insertReport: InsertReport | null;
  onDismissInsertReport: (seq: number) => void;
  /** 개체 있는 쪽의 미리보기 저장소와 요청 함수(3단계 — 앱의 preview-flow, 과제 10) */
  preview?: PreviewSource | null;
  /** 3단계(과제 11): 앱 상태 전체(넣기 도구·고른 개체·개체 알림 — 속성 패널이 읽는다)와 개체 편집 묶음(과제 10) */
  appState: AppState;
  objects: ObjectEdit;
  onDismissObjectError: () => void;
  /** 3단계(과제 12): 개체 층이 앱에서 받는 것(쪽마다 개체 층이 읽는다)과 끄는 동안의 중간 판(쪽 → 내용 판 — interim.contents()) */
  objectHost?: ObjectHost | null;
  previewOverride?: ReadonlyMap<PageId, string>;
  /** 5단계 B1 과제 11a: [가리기 적용 (N)]이 계산을 시작한다(app.redactApply.start). 없으면 단추를 두지 않는다 */
  onRedactApply?: () => void;
}

const editorTitle = () => document.getElementById(EDITOR_TITLE_ID);

/** 찾기 단축키: Ctrl/⌘+F 는 막대를 열거나(이미 열려 있으면 입력란에 다시 포커스·전체 선택), Ctrl/⌘+G·Shift+는 다음·이전.
 * 막대가 닫혀 있으면 열고(기억한 검색어로 다시 찾는다 — 첫 결과로 간다) 옮기지는 않는다 */
function findKey(action: "find" | "find-next" | "find-prev", find: FindState, currentPage: number, onFind: (a: FindAction) => void): void {
  if (action === "find" || !find.open) return onFind({ type: "find-open" });
  onFind({ type: "find-move", dir: action === "find-next" ? 1 : -1, fromPage: currentPage });
}

// 파일 열기(Ctrl/⌘+O)는 첫 화면에서도 동작해야 해 App(useOpenShortcut)이 맡는다
const EDITOR_SCOPE = { except: ["open"] } as const satisfies { except: readonly ShortcutAction[] };

/**
 * ⌘/Ctrl+[ ] (스펙 4.2, 계획 결정 26·덧붙임 A10): 개체를 골랐고 포커스가 문서 영역 또는 열린 속성 패널 안이면 개체 순서(뒤로·앞으로),
 * 아니면 2단계 쪽 회전. 개체 편집이 막혔으면(보기 전용·끼워 넣는 중) 그 까닭을 읽는다(쪽 회전이 막힌 까닭을 읽는 것과 같다)
 */
function bracketKey(action: "rotate-left" | "rotate-right", state: AppState, objects: ObjectEdit, pageUi: PageEditUi, onAnnounce: (text: string) => void): void {
  const sel = state.objectSel;
  const route = routeBracket(action, sel.ids.length > 0, bracketScope(document.activeElement));
  if (route === "page-rotate") return pageUi.rotateByShortcut(action === "rotate-right" ? 90 : -90);
  const why = objects.blockReason();
  if (why !== null) return onAnnounce(why);
  const move = route === "object-backward" ? "backward" : "forward";
  const present = state.doc?.history.present;
  // 이미 맨 끝이면 순서가 바뀌지 않는다 — 아무 일 없이 지나가지 않게 까닭을 읽는다(속성 패널의 순서 단추도 같은 판정으로 막힌다)
  const layer = present !== undefined && sel.page !== null && Object.hasOwn(present.layers, sel.page) ? (present.layers[sel.page] ?? []) : [];
  const end = orderEndReason(layer, sel.ids, move);
  if (end !== null) return onAnnounce(end);
  objects.reorder(sel.ids, move);
}

// 배율 알림을 얹은 동작 묶음과 단축키(문서가 열려 있을 때만. 대화상자가 열려 있으면 useShortcuts 가 거른다).
// F2(line-edit)는 [글 고치기]를 누른 것과 같은 함수(onLineEdit — useLineEntry)
function useEditorKeys(props: Props, enabled: boolean, onLineEdit: () => void): ZoomActions {
  const { view, platform, onAnnounce, find, onFind, editActions, pageUi, edit, objects } = props;
  const appState = props.appState;
  const { zoom } = view;
  const actions = useZoomAnnouncement(zoom, props.zoomActions, onAnnounce);
  const onAction = useCallback(
    (action: ShortcutAction) => {
      if (action === "zoom-in") actions.change(zoomIn(zoom));
      else if (action === "zoom-out") actions.change(zoomOut(zoom));
      else if (action === "zoom-reset") actions.change(1);
      else if (action === "undo") editActions.undo();
      else if (action === "redo") editActions.redo();
      else if (action === "download") {
        // 다른 결과 파일(추출·나누기)을 만드는 중이거나 끼워 넣는 중이면 막힌 까닭을 읽는다(버튼은 이름표에 이유가 있다 — 과제 13
        // 검토 Minor 6, 최종 검토 I-1)
        const blocked = edit?.downloadBlocked ?? null;
        if (blocked !== null) onAnnounce(blocked);
        else editActions.download();
      }
      else if (action === "rotate-left" || action === "rotate-right") bracketKey(action, appState, objects, pageUi, onAnnounce);
      else if (action === "open") return; // EDITOR_SCOPE 가 빼므로 오지 않는다(App 의 useOpenShortcut 이 맡는다)
      else if (action === "line-edit") onLineEdit();
      else if (action === "replace") onFind({ type: "find-replace-open" }); // 4단계 B 과제 11(D19): 찾기 창을 열고 바꿀 말 칸으로
      else findKey(action, find, view.currentPage, onFind);
    },
    [actions, zoom, find, view.currentPage, onFind, editActions, pageUi, edit, onAnnounce, appState, objects, onLineEdit],
  );
  useShortcuts(enabled, platform, onAction, EDITOR_SCOPE);
  return actions;
}

const OPENING_THUMBS = 4;

// 여는 중(암호 창 포함): 쪽 수·크기를 아직 모른다. 썸네일 자리 몇 개와 문서 자리에 A4 비율 스켈레톤
function OpeningWorkspace({ notices }: { notices: ReactNode }) {
  return (
    <>
      <aside className="editor__thumbs" aria-label={THUMB_PANEL_NAME} aria-busy="true">
        <PageActionBarPlaceholder />
        <div className="thumbs-pane">
          <div className="thumbs">
            {Array.from({ length: OPENING_THUMBS }, (_, i) => (
              <PageSkeleton key={i} className="thumbs__placeholder" />
            ))}
          </div>
        </div>
      </aside>
      <main className="editor__main" aria-labelledby={EDITOR_TITLE_ID}>
        {notices}
        <div className="editor__opening" aria-busy="true">
          <PageSkeleton aspectRatio={A4_RATIO} />
        </div>
      </main>
    </>
  );
}

// 문서 위 안내 줄: 내려받기·추출 안내(실패·오래 걸림), 끼워 넣기 보고, 거절 안내, 진단 안내. 문서도 거절도 없으면 그리지 않는다
function EditorNotices(props: Props & { imageProgress: ImageProgressState }) {
  const { doc, notices, rejected, onDismissRejected, onAnnounce, edit, editActions } = props;
  // 넣기 안내가 보고마다 새로 끼워질 때 포커스를 넘기는 기록 — 안내들이 함께 쥔다(과제 0 재검토 R-I1)
  const [insertNoticeFocus] = useState(() => new NoticeFocusHandoff());
  if (rejected === null && doc === null) return null;
  return (
    <div className="editor__notices">
      {edit !== null && (
        <>
          <DownloadNotice job="download" download={edit.download} onRetry={editActions.download} onCancel={editActions.cancelDownload}
            onDismiss={editActions.dismissDownloadError} onAnnounce={onAnnounce} />
          <DownloadNotice job="extract" download={edit.extract} onRetry={editActions.extract} onCancel={editActions.cancelExtract}
            onDismiss={editActions.dismissExtractError} onAnnounce={onAnnounce} />
        </>
      )}
      {doc !== null && props.insertReport !== null && (
        <InsertReportNotice key={props.insertReport.seq} report={props.insertReport} onDismiss={props.onDismissInsertReport} focusAfter={editorTitle}
          focusHandoff={insertNoticeFocus} />
      )}
      {doc !== null && props.appState.objectError !== null && (
        <DismissibleNotice key={props.appState.objectError.seq} text={props.appState.objectError.text} tone="warn" onDismiss={props.onDismissObjectError}
          focusAfter={editorTitle} />
      )}
      {doc !== null && props.objectHost?.images !== undefined && (
        <ImageWaitNote progress={props.imageProgress} onCancel={() => props.objectHost?.images?.cancel()} focusAfter={editorTitle} />
      )}
      {rejected !== null && <RejectionNotice rejected={rejected} onDismiss={onDismissRejected} fallbackFocusId={EDITOR_TITLE_ID} />}
      {doc !== null && <DiagnosisBanner key={doc.sourceId} notices={notices} fallbackFocusId={EDITOR_TITLE_ID} />}
      {doc !== null && props.objectHost?.forms !== undefined && <FormBar key={`form:${doc.sourceId}`} doc={doc} forms={props.objectHost.forms} />}
    </div>
  );
}

/**
 * 넣기 도구·개체(3단계 과제 11): 막힌 까닭, 막히면 도구를 선택으로 되돌리기(보기 전용은 리듀서도 막는다 — 끼워 넣는 동안은 여기서),
 * 개체 알림 읽기(상태 알림·오류), 문서 영역·도구 줄의 Esc, 속성 패널이 쓰는 쪽 크기
 */
const noRetract = (): void => {};

function useEditorObjects(props: Props) {
  const { doc, appState, objects, onAnnounce } = props;
  const { tool } = appState;
  const blocked = doc === null ? null : toolBlockReason(doc.viewOnly !== null, appState.editLock !== null);
  useEffect(() => {
    if (blocked !== null && tool !== "select") objects.setTool("select");
  }, [blocked, tool, objects]);
  const quietStatus = useObjectAnnouncement(appState.objectStatus, appState.objectError, tool, appState.doc?.sourceId ?? null, blocked, onAnnounce, props.onRetract ?? noRetract);
  useToolEscape(doc !== null, tool, appState.objectSel, objects, onAnnounce);
  const geometryOf = useCallback((page: PageId): PageGeometry | undefined => docPageGeometry(appState, page), [appState]);
  const onKeyboardPress = useObjectInput(props, doc !== null, quietStatus);
  return { blocked, geometryOf, onKeyboardPress, quietStatus };
}

/**
 * 개체 키·복사 붙여넣기·키보드로 넣기·좁은 창에서 패널이 가린 개체 보이기(과제 12). 문서가 열려 있고 개체 층이 있을 때만.
 * 고른 텍스트 상자 하나에서 Enter 는 고치기(과제 15 — editText), 고른 메모 하나에서 Enter 는 메모 창 열기(과제 16 — editNote).
 * 돌려주는 함수는 넣기 도구 줄의 키보드 누르기
 */
/** Enter 로 고치기: 텍스트 상자(과제 15)·메모(과제 16) */
function editTextOrNote(host: ObjectHost): ObjectEditHandler {
  const text = editText(host), note = editNote(host);
  return (sel) => text(sel) || note(sel);
}

function useObjectInput(props: Props, open: boolean, quietStatus: () => void): ((tool: ToolId) => void) | undefined {
  const { objectHost = null, platform, onAnnounce, appState } = props;
  const host = open ? objectHost : null;
  useObjectKeys(host, platform, onAnnounce, host === null ? null : editTextOrNote(host), quietStatus);
  useObjectClipboard(host);
  const place = useKeyboardPlace(host, appState.tool, onAnnounce);
  usePanelReveal(host !== null, appState.objectSel, appState.tool);
  return host === null ? undefined : place;
}

/** 가리기(5단계 B1 과제 11a): 도구 단추의 늦게 불러오기와 [가리기 적용 (N)]의 값 */
function useRedactInput(props: Props) {
  const { doc, appState, objects, onAnnounce, onRedactApply } = props;
  const tool = useRedactTool(doc?.sourceId ?? null, objects.setTool, onAnnounce);
  const present = appState.doc?.history.present;
  const apply: RedactApplyButtonProps | undefined = onRedactApply === undefined || doc === null ? undefined
    : { pending: present === undefined ? 0 : pendingCount(present), planning: appState.redactUi.apply.kind === "planning", onPress: onRedactApply };
  return { tool, apply };
}

/**
 * 그림 넣기(과제 14): [이미지] 단추의 파일 창(고를 때의 지금 쪽 가운데), 넣는 동안의 Esc 멈춤, 진행 상태(단추 막기·스피너·10초 안내).
 * 문서가 열려 있고 개체 층에 그림 넣기가 있을 때만
 */
function useImageInput(props: Props, open: boolean) {
  const images = open ? (props.objectHost?.images ?? null) : null;
  const progress = useImageProgress(images);
  const appState = props.appState;
  const currentPage = useCallback(() => currentPageId(appState), [appState]);
  const pick = useImagePicker(images, currentPage);
  useImageCancelKey(images, progress.busy);
  // 넣는 중의 [실행 취소]·[다시 실행](도구 모음·알림의 단추)은 넣기 취소(image-busy.ts — 검토 I2)
  const busy = images !== null && progress.busy;
  const editActions = useMemo(() => busyHistoryActions(props.editActions, busy, () => void images?.cancel()), [props.editActions, busy, images]);
  return { progress, onImage: images === null ? undefined : pick, editActions, historyCancel: busy ? IMAGE_HISTORY_CANCEL_TEXT : null };
}

// 편집 화면의 틀: 도구 모음·왼쪽 썸네일·가운데 문서·오른쪽 속성 패널(스펙 4.2).
// 여는 중(암호 창 포함)에는 썸네일 자리와 문서 자리에 A4 비율 스켈레톤, 열린 뒤에는 DocumentWorkspace 가 썸네일과
// 쪽을 그린다. 문서가 바뀌면(key) 새로 만들어 앞 문서의 그리기를 모두 취소·정리한다.
export function Editor(props: Props) {
  const { name, doc, notice, inert, onCancel, view, jump, editScroll, platform, onCurrentPage, onGoToPage, onAnnounce, find, onFind, edit } = props;
  const lineEdit = useLineEntry(doc === null ? null : (props.objectHost ?? null), props.appState, onAnnounce); // 4단계 A 과제 12
  const zoomActions = useEditorKeys(props, doc !== null, lineEdit.toggle);
  const { blocked, geometryOf, onKeyboardPress, quietStatus } = useEditorObjects(props);
  const image = useImageInput(props, doc !== null);
  const signature = useSignatureOpen(doc === null ? null : (props.objectHost ?? null), doc?.sourceId ?? null); // 과제 17
  const imageList = useImageListPopover(doc === null ? null : (props.objectHost ?? null), props.appState); // 5단계 A 과제 7
  const redact = useRedactInput(props); // 5단계 B1 과제 11a
  const editActions = image.editActions;
  const { appState, objects } = props;
  const noticeArea = <EditorNotices {...props} imageProgress={image.progress} />;
  return (
    <>
      <div className="editor" inert={inert || signature.open}>
        <Toolbar name={name} doc={doc} notice={notice} onCancel={onCancel} zoom={view.zoom} fit={view.fit} zoomActions={doc === null ? null : zoomActions}
          platform={platform} currentPage={view.currentPage} pageCount={doc === null ? null : pageCountOf(doc)} onGoToPage={onGoToPage}
          findOpen={find.open} onFindToggle={() => onFind({ type: find.open ? "find-close" : "find-open" })}
          edit={edit} editActions={editActions} historyCancel={image.historyCancel} lineEdit={lineEdit}
          insertTools={<InsertToolbar tool={appState.tool} disabled={doc === null} blocked={blocked} onTool={objects.setTool} onKeyboardPress={onKeyboardPress}
            onImage={image.onImage} imageBusy={image.progress.busy} imageSpinner={image.progress.spinner} onSignature={signature.onSignature}
            imageList={imageList.button} redact={redact.tool} redactApply={redact.apply} />}
        />
        {doc === null ? (
          <OpeningWorkspace notices={noticeArea} />
        ) : (
          <DocumentWorkspace key={doc.sourceId} doc={doc} notices={noticeArea} zoom={view.zoom} fit={view.fit} currentPage={view.currentPage} jump={jump}
            editScroll={editScroll} zoomActions={zoomActions} onCurrentPage={onCurrentPage} onGoToPage={onGoToPage} onAnnounce={onAnnounce} find={find} onFind={onFind} platform={platform}
            pageUi={props.pageUi} selection={props.selection} editNotice={props.editNotice} onDismissNotice={props.onDismissNotice} onUndo={editActions.undo}
            insert={props.insert} extracting={edit?.extract ?? initialDownload} onExtract={editActions.extract} onSplit={editActions.openSplit}
            preview={props.preview ?? null} previewOverride={props.previewOverride} objectHost={props.objectHost ?? null} />
        )}
        {/* 여는 중(doc null)에는 앞 문서의 개체를 보이지 않게 문서 없는 상태로 그린다(접힘) */}
        <PropertiesPanel state={doc === null ? { ...appState, doc: null } : appState} objects={objects} geometryOf={geometryOf} onAnnounce={onAnnounce} onQuietStatus={quietStatus}
          onGoToPage={onGoToPage}
          {...(props.objectHost?.lines === undefined ? {} : { lines: props.objectHost.lines })}
          {...(props.objectHost == null ? {} : { assets: props.objectHost.assets })}
          {...(props.objectHost?.text === undefined ? {} : { text: props.objectHost.text })}
          {...(props.objectHost == null ? {} : { redactHost: props.objectHost })} />
        {/* 글자 표시 막대(과제 16): 선택 도구에서 한 쪽의 글을 고르면 선택 끝 가까이 */}
        <MarkBar host={doc === null ? null : (props.objectHost ?? null)} />
        {/* 「이 쪽의 그림」 팝오버(5단계 A 과제 7) */}
        {imageList.popover}
      </div>
      {signature.dialog}
    </>
  );
}
