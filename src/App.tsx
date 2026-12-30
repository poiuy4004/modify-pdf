import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { acceptsFiles, goToPage, hasUnsavedChanges, type AppState, type AppStore, type FindAction, type ScreenPhase } from "./app/app-store.ts";
import { statusText } from "./app/status-text.ts";
import { wireApp, type App as Wired } from "./app/wire-app.ts";
import type { Notice } from "./app/diagnosis-messages.ts";
import { docNotices } from "./app/doc-notices.ts";
import { awaitingAnswer } from "./app/export-busy.ts";
import { INSERT_BUSY_DROP_TEXT, INSERT_DROP_TEXT, VIEW_ONLY_INSERT_REASON, insertLargeText } from "./app/insert-text.ts";
import { DropOverlay } from "./ui/DropOverlay.tsx";
import { DiscardConfirm, DownloadNoticesConfirm } from "./ui/EditDialogs.tsx";
import { SplitDialog } from "./ui/SplitDialog.tsx";
import { orderedSelection } from "./core/selection.ts";
import { EDITOR_TITLE_ID, Editor } from "./ui/Editor.tsx";
import { ErrorScreen } from "./ui/ErrorScreen.tsx";
import { LargeFileConfirm, LargeFileConfirmModal } from "./ui/LargeFileConfirm.tsx";
import { LiveStatus } from "./ui/LiveStatus.tsx";
import { MobileNotice } from "./ui/MobileNotice.tsx";
import { PasswordDialog } from "./ui/PasswordDialog.tsx";
import { ReadingScreen } from "./ui/ReadingScreen.tsx";
import { StartScreen } from "./ui/StartScreen.tsx";
import { useFileDrop } from "./ui/useFileDrop.ts";
import { useIsMobileLike } from "./ui/useIsMobileLike.ts";
import { usePasteFiles } from "./ui/usePasteFiles.ts";
import { useStatusAnnouncement } from "./ui/useStatusAnnouncement.ts";
import { useQuietOnClose } from "./ui/useQuietOnClose.ts";
import { useEditNoticeAnnouncement } from "./ui/useEditNoticeAnnouncement.ts";
import { useInsertAnnouncement } from "./ui/useInsertAnnouncement.ts";
import { useStore } from "./ui/useStore.ts";
import { useEditActions, useEditStatus } from "./ui/useEditActions.ts";
import { useWritingGate } from "./ui/useWritingGate.ts";
import { afterWritingOpen } from "./ui/writing-gate.ts";
import { useOpenShortcut } from "./ui/useOpenShortcut.ts";
import { usePageEdit } from "./ui/usePageEdit.ts";
import { useUnsavedWarning } from "./ui/useUnsavedWarning.ts";
import { PLATFORM } from "./ui/platform.ts";
import { DOWNLOAD_BUTTON_ID, EXTRACT_BUTTON_ID } from "./ui/edit-actions.ts";
import type { ZoomActions } from "./ui/zoom-actions.ts";
import type { PreviewSource } from "./ui/usePreviewWiring.ts";
import { createDraftStore } from "./ui/draft-store.ts";
import { followStoreCloses, sketchBitmaps } from "./ui/sketch-bitmaps.ts";
import { createTextFlow } from "./app/text-flow.ts";
import { docPageGeometry } from "./app/object-edit.ts";
import { getToolDefaults } from "./ui/tool-defaults.ts";
import { createTextSessionStore } from "./ui/text-session.ts";
import { createNoteSessionStore } from "./ui/note-session.ts";
import { createLineSession } from "./ui/line-session.ts";
import { createParagraphSession } from "./ui/paragraph-session.ts";
import { onDocumentChange } from "./app/asset-release.ts";
import { useTextLifecycle } from "./ui/useTextLifecycle.ts";
import { useFontFaces } from "./ui/useFontFaces.ts";
import type { ObjectHost, RedactEditAction } from "./ui/object-host.ts";
import { allImageFiles } from "./app/drop-files.ts";
import { currentPageId } from "./ui/object-scope.ts";
import { createImageBusy } from "./ui/image-draw-busy.ts";
import type { ImageSelection } from "./app/image-reduce.ts";
import { RedactApplySlot } from "./ui/RedactSlot.tsx";
import { toolBlockReason } from "./ui/tool-meta.ts";

interface ScreenProps {
  app: Wired;
  state: AppState;
  shown: ScreenPhase; // 검사 중이면 그 아래 화면
  checking: boolean;
  notices: readonly Notice[];
  restoreFocus: boolean;
  onAnnounce: (text: string) => void;
  /** 아직 읽히지 않은 알림 글을 거둔다(개체 낭독 — 과제 11) */
  onRetract: (texts: readonly string[]) => void;
}

/** 끼워 넣기의 대화상자(과제 12): 넣을 파일의 암호 창([취소]는 그 파일만 건너뛴다), 열어 둔 파일까지 합친 크기 질문 */
function InsertDialogs({ app, state }: Pick<ScreenProps, "app" | "state">) {
  const { insert } = state;
  if (insert?.phase === "password") {
    return <PasswordDialog key={`insert-${insert.attempt}`} name={insert.name} wrong={insert.wrongPassword} onSubmit={app.insert.submitPassword} onCancel={app.insert.skipPassword} returnFocusId={EDITOR_TITLE_ID} />;
  }
  if (insert?.phase === "confirm-large" && insert.largeBytes !== undefined) {
    const name = insert.total > 1 ? `파일 ${insert.total}개` : insert.name;
    return <LargeFileConfirmModal name={name} size={insert.largeBytes} body={insertLargeText(insert.largeBytes)} dropBlocked={false} onContinue={app.insert.continueLarge} onCancel={app.insert.declineLarge} returnFocusId={EDITOR_TITLE_ID} />;
  }
  return null;
}

/** 끼워 넣기가 대화상자를 띄우는가 */
const insertAsks = (state: AppState) => state.insert?.phase === "password" || (state.insert?.phase === "confirm-large" && state.insert.largeBytes !== undefined);

// 문서 위에 뜨는 대화상자: 암호 창, 큰 파일 질문, 변경 경고(새 파일 열기), 내려받기 전 결과 안내, 나누기(과제 15), 끼워 넣기의 질문,
// [가리기 적용] 확인 창(5단계 B1 과제 12 — 끼워 넣기의 질문이 먼저: 그 질문에 답해야 끼워 넣기가 끝나고 적용 막힘이 풀린다)
function DocumentDialogs({ app, state, shown }: Pick<ScreenProps, "app" | "state" | "shown">) {
  const { intake, flow, downloader, extractor } = app;
  if (shown.kind === "password") {
    return <PasswordDialog key={shown.attempt} name={shown.name} wrong={shown.wrong} onSubmit={flow.submitPassword} onCancel={app.cancelOpen} returnFocusId={EDITOR_TITLE_ID} />;
  }
  if (shown.kind === "confirm-large") {
    return <LargeFileConfirmModal name={shown.name} size={shown.size} dropBlocked={state.dropBlocked} onContinue={intake.continueLarge} onCancel={intake.cancel} returnFocusId={EDITOR_TITLE_ID} />;
  }
  if (shown.kind === "confirm-discard") {
    return <DiscardConfirm name={shown.name} dropBlocked={state.dropBlocked} onContinue={intake.continueDiscard} onCancel={intake.cancel} returnFocusId={EDITOR_TITLE_ID} />;
  }
  if (shown.kind === "ready" && awaitingAnswer(state.download)) {
    return <DownloadNoticesConfirm job="download" lines={state.download.lines} onDownload={() => downloader.answer(true)} onCancel={downloader.cancel} returnFocusId={DOWNLOAD_BUTTON_ID} />;
  }
  if (shown.kind === "ready" && awaitingAnswer(state.extract)) {
    return <DownloadNoticesConfirm job="extract" lines={state.extract.lines} onDownload={() => extractor.answer(true)} onCancel={extractor.cancel} returnFocusId={EXTRACT_BUTTON_ID} />;
  }
  if (shown.kind === "ready" && state.split.open && state.doc !== null) {
    const order = state.doc.history.present.order;
    const starts = orderedSelection(state.selection, order).map((id) => order.indexOf(id));
    return <SplitDialog pageCount={order.length} starts={starts} split={state.split} splitter={app.splitter} />;
  }
  if (shown.kind === "ready" && !insertAsks(state) && redactAsks(state) && state.doc !== null) {
    return <RedactApplySlot apply={state.redactUi.apply} commitWhy={toolBlockReason(state.doc.viewOnly !== null, state.editLock !== null)} flow={app.redactApply} />;
  }
  if (shown.kind === "ready") return <InsertDialogs app={app} state={state} />;
  return null;
}

/** [가리기 적용] 확인 창이 열려 있다(계산 중·결과·오류 — 5단계 B1 과제 12) */
const redactAsks = (state: AppState) => state.doc !== null && state.redactUi.apply.kind !== "idle";

/** DocumentDialogs 가 무엇이든 띄우는가(배경 편집 화면을 막는다) */
function hasDialog(shown: ScreenPhase, state: AppState): boolean {
  return (
    shown.kind === "password" || shown.kind === "confirm-large" || shown.kind === "confirm-discard" ||
    (shown.kind === "ready" && (state.download.notices.length > 0 || state.extract.notices.length > 0 || state.split.open || insertAsks(state) || redactAsks(state)))
  );
}

// 문서 화면: 여는 중·암호 창·열린 뒤, 그리고 문서를 연 채 받은 큰 파일 질문·변경 경고. 같은 Editor 를 그대로 두어
// 포커스와 레이아웃이 흔들리지 않게 하고, 질문·암호 창은 그 위에 대화상자로 띄운다.
/** 편집 화면이 스토어로 보내는 동작들(그릴 때마다 새로 만들지 않는다) */
function useEditorDispatch(store: AppStore) {
  const onDismissNotice = useCallback((seq: number) => store.dispatch({ type: "edit-notice-dismiss", seq }), [store]);
  const onCurrentPage = useCallback((page: number) => store.dispatch({ type: "current-page", page }), [store]);
  const onGoToPage = useCallback((page: number) => store.dispatch(goToPage(page)), [store]);
  const onFind = useCallback((action: FindAction) => store.dispatch(action), [store]);
  const onDismissInsertReport = useCallback((seq: number) => store.dispatch({ type: "insert-report-dismiss", seq }), [store]);
  const onDismissObjectError = useCallback(() => store.dispatch({ type: "object-error-dismiss" }), [store]);
  const zoomActions = useMemo<ZoomActions>(
    () => ({
      change: (zoom) => store.dispatch({ type: "zoom-changed", zoom }),
      chooseFit: (fit) => store.dispatch({ type: "fit-chosen", fit }),
      applyFit: (zoom) => store.dispatch({ type: "fit-applied", zoom }),
    }),
    [store],
  );
  return { onDismissNotice, onCurrentPage, onGoToPage, onFind, zoomActions, onDismissInsertReport, onDismissObjectError };
}

/** 편집 화면의 문서 이름(여는 중·암호 창은 여는 파일 이름)과 보일 문서(열린 뒤의 단계에서만) */
function editorDoc(shown: ScreenProps["shown"], state: AppState): { name: string; doc: AppState["doc"] } {
  const name = shown.kind === "opening" || shown.kind === "password" ? shown.name : (state.doc?.name ?? "");
  const withDoc = shown.kind === "ready" || shown.kind === "confirm-large" || shown.kind === "confirm-discard";
  return { name, doc: withDoc ? state.doc : null };
}

/**
 * 편집 화면이 쓰는 3단계 부품: 미리보기 저장소·요청 함수(과제 10 — preview-flow, 앱이 하나 쥔다), 개체 층(과제 12)이 쪽마다 읽는 앱 부품,
 * 끄는 동안의 중간 판(쪽 → 내용 판 — 바뀌지 않으면 같은 지도). app 은 한 번 만들어지므로 객체도 한 번
 */
function useObjectWiring(app: Wired): { preview: PreviewSource; objectHost: ObjectHost; previewOverride: ReadonlyMap<string, string> } {
  const preview = useMemo<PreviewSource>(() => ({ store: app.previews, request: app.previewFlow.request }), [app]);
  const objectHost = useMemo<ObjectHost>(
    () => ({
      store: app.store, objects: app.objects, interim: app.interim, assets: app.assets, clipboardToken: app.clipboard.token, draft: createDraftStore(),
      images: app.images,
      // 5단계 A 과제 6: 기존 그림 고르기·끌기 — 목록 캐시·편집 흐름(wire-app)과 고르기, 판정 중 표시
      drawn: {
        draws: app.imageDraws, flow: app.imageEdits, busy: createImageBusy(),
        select: (sel: ImageSelection | null) => app.store.dispatch({ type: "image-select", sel }),
      },
      // 과제 15: 텍스트 상자 — 새 상자의 서식은 속성 패널의 도구 기본값(ui 모듈이라 여기서 잇는다)
      text: {
        flow: createTextFlow({
          store: app.store, objects: app.objects, engine: app.engine, fonts: app.fonts,
          geometryOf: (page) => docPageGeometry(app.store.getState(), page), defaults: () => getToolDefaults().text,
          // 글자 서명을 쪽에 맞춰 줄였을 때(고치기·손잡이 — 과제 17 수정 3회차). 패널 길은 restyle 이 돌려준 글을 패널이 알린다
          notify: (text) => app.store.dispatch({ type: "object-status", text }),
        }),
        fonts: app.fonts,
        session: createTextSessionStore(),
      },
      // 과제 16: 열린 메모 창(닫을 때 commit)
      notes: createNoteSessionStore(),
      // 과제 17: 서명 창 — 최근 서명과 그림 변환기(그림 넣기와 하나를 함께 쓴다)
      signatures: { recent: app.signatures, converter: app.imageConverter },
      // 4단계 A 과제 12: 기존 글 고치기 — 흐름·줄 정보 창고(wire-app)와 화면 세션, 상태 알림(line-status — 알림마다 새 객체라 같은 문구도 다시 읽힌다).
      // 4단계 B 과제 9: 찾아 바꾸기 흐름(replace — 찾기 창은 과제 11)
      // 4단계 C 과제 11: 입력 칸 아래 글꼴 고르기(글꼴 흐름 + 보유 글꼴 창고 — 대체 글꼴 받기)
      lines: {
        flow: app.lines, infos: app.lineInfos, session: createLineSession(), status: lineStatusSender(app.store), replace: app.replace,
        glyphFonts: { flow: app.fontFlow, owned: app.fonts },
      },
      // 5단계 B1 과제 11b: 가리기 영역 넣기·옮기기·지우기(redact-reduce.ts)
      // 5단계 B3 과제 16: 찾기 창 [찾은 곳 가리기 표시](redact-find-flow.ts)
      redact: { dispatch: (action: RedactEditAction) => app.store.dispatch(action), findMark: { flow: app.findMark, store: app.store } },
      // 5단계 C 과제 14: 양식 채우기 — 양식 모드 창고와 칸 값 사건
      forms: { store: app.forms, fonts: app.fonts, dispatch: (a) => app.store.dispatch(a) },
      // 5단계 D 과제 13: 문단 편집 — 흐름은 싣지 않는다(조각이 store·engine 으로 짓는다 — D38). 세션은 문서가 바뀌면 닫는다(아래 효과)
      paragraphs: { store: app.store, engine: app.engine, session: createParagraphSession() },
      report: (text: string) => app.store.dispatch({ type: "object-error", text }),
      status: (text: string) => app.store.dispatch({ type: "object-status", text }),
    }),
    [app],
  );
  const previewOverride = useSyncExternalStore(app.interim.subscribe, app.interim.contents);
  useFontFaces(app.fonts);
  useTextLifecycle(objectHost);
  useEffect(() => onDocumentChange(app.store, () => objectHost.paragraphs?.session.close()), [app, objectHost]);
  return { preview, objectHost, previewOverride };
}

/** 글 편집 상태 알림을 보내는 함수(번호는 이 함수의 것 — 리듀서는 객체가 바뀌면 새 알림으로 본다) */
function lineStatusSender(store: AppStore): (text: string) => void {
  let nonce = 0;
  return (text) => store.dispatch({ type: "line-status", status: { text, nonce: ++nonce } });
}

function EditorScreen({ app, state, shown, notices, onAnnounce, onRetract }: Omit<ScreenProps, "checking" | "restoreFocus">) {
  const { store } = app;
  const { name, doc } = editorDoc(shown, state);
  const dialogOpen = hasDialog(shown, state);
  const pageUi = usePageEdit(store, app.pageEdit, onAnnounce, app.insert);
  const { onDismissNotice, onCurrentPage, onGoToPage, onFind, zoomActions, onDismissInsertReport, onDismissObjectError } = useEditorDispatch(store);
  const { preview, objectHost, previewOverride } = useObjectWiring(app);
  // 텍스트 상자를 쓰는 중의 실행 취소·다시 실행 막기와 머리 단추 "먼저 끝낸 뒤 실행"(과제 15 수정 1회차 I1)
  const { actions: editActions, status: editStatus } = useWritingGate(objectHost, useEditActions(store, app, app.intake.open), useEditStatus(state));
  return (
    <>
      <Editor
        name={name}
        doc={doc}
        notices={notices}
        notice={state.notice}
        inert={dialogOpen}
        onCancel={app.cancelOpen}
        rejected={state.rejected}
        onDismissRejected={() => store.dispatch({ type: "rejection-dismissed" })}
        view={state.view}
        jump={state.jump}
        editScroll={state.editScroll}
        zoomActions={zoomActions}
        platform={PLATFORM}
        onCurrentPage={onCurrentPage} onGoToPage={onGoToPage}
        onAnnounce={onAnnounce} onRetract={onRetract}
        find={state.find} onFind={onFind}
        edit={doc === null ? null : editStatus}
        editActions={editActions}
        pageUi={pageUi}
        selection={state.selection}
        editNotice={state.editNotice}
        onDismissNotice={onDismissNotice}
        insert={doc === null ? null : state.insert}
        insertReport={doc === null ? null : state.insertReport}
        onDismissInsertReport={onDismissInsertReport}
        preview={preview}
        appState={state}
        objects={app.objects}
        onDismissObjectError={onDismissObjectError}
        objectHost={objectHost}
        previewOverride={previewOverride}
        onRedactApply={app.redactApply.start}
      />
      <DocumentDialogs app={app} state={state} shown={shown} />
    </>
  );
}

// 단계별 화면
function Screen({ app, state, shown, checking, notices, restoreFocus, onAnnounce, onRetract }: ScreenProps) {
  const { intake } = app;
  switch (shown.kind) {
    case "empty":
      return <StartScreen onFiles={intake.open} restoreFocus={restoreFocus} checking={checking} />;
    case "reading":
      return <ReadingScreen name={shown.name} loaded={shown.loaded} total={shown.total} notice={state.notice} dropBlocked={state.dropBlocked} onCancel={intake.cancel} />;
    case "confirm-large":
      if (state.doc !== null) return <EditorScreen app={app} state={state} shown={shown} notices={notices} onAnnounce={onAnnounce} onRetract={onRetract} />;
      return <LargeFileConfirm name={shown.name} size={shown.size} dropBlocked={state.dropBlocked} onContinue={intake.continueLarge} onCancel={intake.cancel} />;
    case "error":
      return <ErrorScreen reason={shown.reason} name={shown.name} onFiles={intake.open} onRetry={intake.retry} checking={checking} />;
    case "opening":
    case "password":
    case "ready":
    case "confirm-discard":
      return <EditorScreen app={app} state={state} shown={shown} notices={notices} onAnnounce={onAnnounce} onRetract={onRetract} />;
  }
}

/** 창에 파일을 끌고 왔을 때 썸네일 패널 위의 끼워 넣기 자리(과제 12). 문서가 열려 있을 때만 */
function insertZoneOf(state: AppState): { text: string; blocked: boolean } | null {
  if (state.doc === null || state.phase.kind !== "ready") return null;
  if (state.doc.viewOnly !== null) return { text: VIEW_ONLY_INSERT_REASON, blocked: true };
  if (state.insert !== null) return { text: INSERT_BUSY_DROP_TEXT, blocked: true };
  return { text: INSERT_DROP_TEXT, blocked: false };
}

/**
 * 놓거나 붙여넣은 파일의 길(과제 14): 문서가 열려 있고(준비됨) 모두 그림이면 그림 넣기(지금 쪽 가운데 — 쪽 위에 놓은 그림은 개체 층이
 * 먼저 맡아 놓은 점에 넣는다), 아니면 2단계 길(열기). 문서가 없으면 그림도 2단계 길 그대로(PDF 가 아니라는 거절)
 */
function useFileRouting(app: Wired, openFiles: (files: File[], options?: { folders?: number }) => void) {
  const imageTarget = useCallback((files: readonly File[], folders: number) => {
    const s = app.store.getState();
    if (folders > 0 || s.doc === null || s.phase.kind !== "ready" || !allImageFiles(files)) return null;
    return currentPageId(s);
  }, [app]);
  const onDrop = useCallback((files: File[], folders: number) => {
    const page = imageTarget(files, folders);
    if (page !== null) void app.images.run(files, { page, at: null });
    else openFiles(files, { folders });
  }, [app, imageTarget, openFiles]);
  const onPaste = useCallback((files: File[]) => {
    const page = imageTarget(files, 0);
    if (page !== null) void app.images.run(files, { page, at: null });
    else openFiles(files);
  }, [app, imageTarget, openFiles]);
  return { onDrop, onPaste };
}

/** 창에 놓기·붙여넣기로 받은 파일(그림이면 넣기, 아니면 열기 — useFileRouting). blockedDrops: 받지 않는 단계에서 놓기가 되풀이되면 같은
 * 안내를 다시 읽히도록 올리는 번호 */
function useFileInput(app: Wired, enabled: boolean, accepting: boolean) {
  const [blockedDrops, setBlockedDrops] = useState(0);
  const openFiles = useCallback(
    (files: File[], options?: { folders?: number }) => {
      if (!acceptsFiles(app.store.getState().phase.kind)) setBlockedDrops((n) => n + 1);
      // 텍스트 상자·메모 창을 쓰는 중이면 끝낸(commit) 뒤 연다(writing-gate.ts afterWritingOpen — 과제 16 수정 1회차)
      afterWritingOpen(() => app.intake.open(files, options));
    },
    [app],
  );
  const { onDrop, onPaste } = useFileRouting(app, openFiles);
  const { dragging, kind: draggingKind } = useFileDrop({ enabled, accepting, onDrop });
  usePasteFiles(enabled, onPaste);
  return { blockedDrops, dragging, draggingKind };
}

export function App() {
  const [app] = useState(wireApp);
  // 창고가 그림을 놓을 때 덧그리기용 줄인 비트맵도 닫는다(asset-store.ts onClose — app 층이 ui 를 가져오지 않게 여기서 잇는다, 4단계 A 과제 16.
  // 잇기 자체는 sketch-bitmaps.test.ts 가 지킨다 — 수정 1)
  useEffect(() => followStoreCloses(app.assets, sketchBitmaps), [app]);
  const state = useStore(app.store);
  const { phase, doc } = state;
  const mobile = useIsMobileLike();
  const checking = phase.kind === "checking";
  const shown = phase.kind === "checking" ? phase.under : phase;
  const accepting = acceptsFiles(phase.kind);
  const notices = useMemo(() => (doc ? docNotices(doc) : []), [doc]);
  useUnsavedWarning(hasUnsavedChanges(state)); // 변경이 있을 때만 창 닫기 경고
  useOpenShortcut(!mobile); // Ctrl/⌘+O: 화면의 파일 선택 버튼을 누른다(첫 화면·편집 화면)

  const { blockedDrops, dragging, draggingKind } = useFileInput(app, !mobile, accepting);

  // 첫 화면 밖으로 한 번이라도 나갔다 돌아온 경우에만 첫 화면이 포커스를 가져간다(렌더 중 상태 조정 패턴)
  const [leftStart, setLeftStart] = useState(false);
  if (!leftStart && shown.kind !== "empty") setLeftStart(true);

  // 화면 상태 문구에 쪽 그리기 실패 같은 일회성 알림을 끼운다
  const status = useStatusAnnouncement(statusText(state, notices.length));
  useEditNoticeAnnouncement(state.editNotice, status.announce); // 편집 알림은 새로 생길 때 한 번 읽는다
  // 넣는 중 진행 문구도 바뀔 때 한 번씩(바탕 문구는 그대로), 끝나면 걷는다(넣지 않은 파일의 이유는 보이는 넣기 안내가 읽는다)
  useInsertAnnouncement(state.insert, status.announce, status.retract);
  useEditNoticeAnnouncement(state.savedNotice, status.announce); // 결과 파일을 저장하면 한 번(과제 15 검토 B-2)
  useQuietOnClose(state.find.open, status.quiet); // 찾기 막대를 닫으면 남은 찾기 문구를 걷는다(최종 검토 Minor 8)

  if (mobile) return <MobileNotice />;
  return (
    <>
      <Screen app={app} state={state} shown={shown} checking={checking} notices={notices} restoreFocus={leftStart} onAnnounce={status.announce} onRetract={status.retract} />
      {dragging && (
        <DropOverlay phase={phase.kind} blocked={!accepting} replacing={doc !== null}
          insertZone={draggingKind === "images" && doc !== null ? null : insertZoneOf(state)}
          dragged={doc !== null && phase.kind === "ready" ? draggingKind : "other"} />
      )}
      <LiveStatus text={status.text} nonce={blockedDrops + status.nonce} withdrawn={status.withdrawn} withdrawNonce={status.withdrawNonce} />
    </>
  );
}
