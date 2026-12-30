import { useRef, type ReactNode } from "react";
import type { FitMode, OpenDocument } from "../app/app-store.ts";
import type { Platform } from "../app/shortcuts.ts";
import { engineWorking } from "../app/export-busy.ts";
import { DownloadButton } from "./DownloadButton.tsx";
import type { EditActions, EditStatus } from "./edit-actions.ts";
import { FindButton } from "./FindButton.tsx";
import { HistoryButtons } from "./HistoryButtons.tsx";
import { LineEditButton } from "./LineEditButton.tsx";
import type { LineEntry } from "./useLineEntry.ts";
import { OpenFileButton } from "./OpenFileButton.tsx";
import { useFocusOnMount } from "./useFocusOnMount.ts";
import { PageIndicator } from "./PageIndicator.tsx";
import { useRovingToolbar } from "./useRovingToolbar.ts";
import { ZoomControls } from "./ZoomControls.tsx";
import type { ZoomActions } from "./zoom-actions.ts";
import "./Toolbar.css";

export const EDITOR_TITLE_ID = "editor-title";

const noop = (): void => {};

interface Props {
  name: string;
  doc: OpenDocument | null;
  notice: string | null;
  onCancel: () => void;
  zoom: number;
  fit: FitMode;
  zoomActions: ZoomActions | null;
  platform: Platform;
  /** 현재 쪽(0부터)과 쪽 수(문서가 없으면 null) — 쪽 이동 입력란 */
  currentPage: number;
  pageCount: number | null;
  onGoToPage: (page: number) => void;
  /** 찾기 막대가 열려 있는가, [찾기] 버튼(열기·닫기) */
  findOpen: boolean;
  onFindToggle: () => void;
  /** 실행 취소·다시 실행·내려받기(과제 14). 문서가 없으면 null — 버튼을 비활성으로 보인다 */
  edit: EditStatus | null;
  editActions: EditActions;
  /** 그림을 넣는 중이면 [실행 취소]·[다시 실행]이 넣기 취소다 — 이름에 붙일 뜻(image-busy.ts). 아니면 null */
  historyCancel?: string | null;
  /** [글 고치기](4단계 A 과제 12). 없으면(앱 없이 그리는 시험) 비활성으로 보인다 */
  lineEdit?: LineEntry;
  /** 아랫줄에 둘 넣기 도구 줄(3단계 과제 11 — InsertToolbar). 없으면 아랫줄을 두지 않는다 */
  insertTools?: ReactNode;
}

// 편집 화면 위쪽 막대: 문서 이름·상태 표시, 그리고 도구 모음(role="toolbar").
// 도구 모음 안의 묶음(스펙 4.2 순서, 앞에 파일 묶음): [다른 파일 열기] [실행 취소·다시 실행] [쪽 이동 입력란] [확대·축소] [글 고치기] [찾기] [내려받기].
// [글 고치기]는 4단계 A(계획 D18 — [찾기] 앞).
// 아랫줄에는 두 번째 도구 모음 "넣기 도구"(insertTools)를 둔다 — 도구 모음마다 Tab 멈춤이 하나다.
// 키보드: Tab 으로 한 번 들어오고 ←·→·Home·End 로 버튼 사이를 옮긴다(useRovingToolbar). 버튼에 tabIndex 를 주지 않는다.
export function Toolbar(props: Props) {
  const { name, doc, notice, onCancel, zoom, fit, zoomActions, platform, currentPage, pageCount, onGoToPage, findOpen, onFindToggle, edit, editActions } = props;
  const headingRef = useFocusOnMount<HTMLHeadingElement>();
  const toolsRef = useRef<HTMLDivElement>(null);
  useRovingToolbar(toolsRef);
  return (
    <header className="editor__toolbar">
      <h1 id={EDITOR_TITLE_ID} className="editor__title" ref={headingRef} tabIndex={-1} title={name}>
        {name}
      </h1>
      {doc?.viewOnly && <span className="editor__badge">보기 전용</span>}
      {doc === null && notice && <span className="editor__muted">{notice}</span>}
      <div className="editor__tools">
        <div ref={toolsRef} className="toolbar" role="toolbar" aria-label="문서 도구">
          <OpenFileButton disabled={edit === null || edit.exporting !== null} platform={platform} onFiles={editActions.openFiles} />
          <HistoryButtons canUndo={edit?.canUndo ?? false} canRedo={edit?.canRedo ?? false} locked={edit?.locked ?? null} cancels={props.historyCancel ?? null} platform={platform} onUndo={editActions.undo} onRedo={editActions.redo} />
          <PageIndicator current={currentPage} count={pageCount} onGoTo={onGoToPage} />
          <ZoomControls zoom={zoom} fit={fit} actions={zoomActions} platform={platform} />
          <LineEditButton pressed={props.lineEdit?.pressed ?? false} busy={props.lineEdit?.busy ?? false} disabled={props.lineEdit?.disabled ?? true}
            platform={platform} onPress={props.lineEdit?.toggle ?? noop} />
          <FindButton open={findOpen} disabled={doc === null} platform={platform} onToggle={onFindToggle} />
          <DownloadButton disabled={edit === null} blocked={edit?.downloadBlocked ?? null} busy={edit?.download.busy ?? false} working={edit !== null && engineWorking(edit.download)} platform={platform} onPress={editActions.download} />
        </div>
      </div>
      {doc === null && (
        <button type="button" className="btn" onClick={onCancel}>
          취소
        </button>
      )}
      {props.insertTools !== undefined && <div className="editor__insert">{props.insertTools}</div>}
    </header>
  );
}
