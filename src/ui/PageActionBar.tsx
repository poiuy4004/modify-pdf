import { useRef, type ReactNode } from "react";
import { NO_DOC_REASON, PAGE_ACTIONS_NAME, PAGE_ACTION_GROUP_NAME } from "../app/edit-text.ts";
import { initialDownload, type DownloadState } from "../app/app-store.ts";
import { engineWorking } from "../app/export-busy.ts";
import type { PageActionKind, PageActionState, PageEdit } from "../app/page-edit.ts";
import { BlankPageIcon, DeleteIcon, RotateLeftIcon, RotateRightIcon } from "./edit-icons.tsx";
import { ExtractButton } from "./ExtractButton.tsx";
import { SPLIT_BUTTON_ID } from "./edit-actions.ts";
import { SplitIcon } from "./edit-icons.tsx";
import { InsertButton } from "./InsertButton.tsx";
import { toolbarButtonProps } from "./toolbar-button.ts";
import { useRovingToolbar } from "./useRovingToolbar.ts";
import "./Toolbar.css";
import "./PageActionBar.css";

interface Props {
  edit: PageEdit;
  /** [PDF 끼워 넣기]로 고른 파일(넣을 자리는 edit.insertPoint — 과제 12) */
  onInsertFiles: (files: File[]) => void;
  /** 추출 상태(과제 13): busy 면 막고, 엔진이 만드는 동안만 스피너 */
  extracting: DownloadState;
  /** [추출]: 대상(선택, 없으면 지금 쪽)만 담은 PDF 를 내려받는다 */
  onExtract: () => void;
  /** [나누기](과제 15): 방식을 고르는 대화상자를 연다 */
  onSplit: () => void;
  /** 여는 중의 자리표시: 같은 막대를 보이지 않게(visibility) 그려 자리만 잡는다 — 보조기기·포커스에서도 뺀다 */
  placeholder?: boolean;
}

interface ButtonProps {
  edit: PageEdit;
  kind: PageActionKind;
  icon: ReactNode;
  onPress: () => void;
}

/** 작업 줄 버튼: 이름(aria-label)과 제목(title)은 대상이 드러난 이름표("3쪽 삭제"), 막혔으면 "이름표 — 이유" */
function ActionButton({ edit, kind, icon, onPress }: ButtonProps) {
  const { label, blocked } = edit.describe(kind);
  const name = blocked === null ? label : `${label} — ${blocked}`;
  return (
    <button type="button" className="toolbar__btn" aria-label={name} title={name} {...toolbarButtonProps({ disabled: blocked !== null, onPress })}>
      {icon}
    </button>
  );
}

// 썸네일 패널 위의 작업 줄(스펙 4.1, role="toolbar" "쪽 편집"). 묶음: [왼쪽으로 회전] [오른쪽으로 회전] [삭제]
// | [빈 쪽 추가] [PDF 끼워 넣기](과제 12) | [추출](과제 13) [나누기](과제 15 — 대화상자를 연다)(묶음 사이 구분선은
// Toolbar.css 의 .toolbar__group + .toolbar__group). 대상은 선택(없으면 지금 보는 쪽)이고 이름표에 드러난다.
// 막힌 버튼은 aria-disabled(포커스가 남고 눌러도 아무 일 없음 — toolbar-button.ts). 키보드는 Tab 한 번 + ←→·Home·End(useRovingToolbar).
// 부모가 상태가 바뀔 때마다 다시 그리므로 이름표는 그릴 때 edit.describe 로 읽는다.
export function PageActionBar({ edit, onInsertFiles, extracting, onExtract, onSplit, placeholder = false }: Props) {
  const blank = edit.describeBlank();
  const split = edit.describeSplit();
  const splitName = split.blocked === null ? split.label : `${split.label} — ${split.blocked}`;
  const extract = edit.describe("extract");
  const blankName = blank.blocked === null ? blank.label : `${blank.label} — ${blank.blocked}`;
  const ref = useRef<HTMLDivElement>(null);
  useRovingToolbar(ref);
  return (
    <div ref={ref} className={placeholder ? "toolbar page-actions page-actions--placeholder" : "toolbar page-actions"} role="toolbar"
      aria-label={PAGE_ACTIONS_NAME} aria-hidden={placeholder || undefined} inert={placeholder || undefined}>
      {/* data-paragraph-block: 문단을 고치는 동안 막는다(writing-gate.ts PARAGRAPH_BLOCK_ATTR — 쪽 자리·회전을 바꾼다) */}
      <div className="toolbar__group" role="group" aria-label={PAGE_ACTION_GROUP_NAME.edit} data-paragraph-block="">
        <ActionButton edit={edit} kind="rotate-left" icon={<RotateLeftIcon />} onPress={() => edit.rotate(-90)} />
        <ActionButton edit={edit} kind="rotate-right" icon={<RotateRightIcon />} onPress={() => edit.rotate(90)} />
        <ActionButton edit={edit} kind="delete" icon={<DeleteIcon />} onPress={() => edit.remove()} />
      </div>
      <div className="toolbar__group" role="group" aria-label={PAGE_ACTION_GROUP_NAME.add} data-paragraph-block="">
        <button type="button" className="toolbar__btn" aria-label={blankName} title={blankName}
          {...toolbarButtonProps({ disabled: blank.blocked !== null, onPress: () => edit.addBlank() })}>
          <BlankPageIcon />
        </button>
        <InsertButton state={edit.describeInsert()} onFiles={onInsertFiles} />
      </div>
      {/* 출력([추출]·[나누기])도 막는다 — 열린 문단 초안이 빠진 파일을 말없이 만들지 않게, 내려받기 거절과 같은 규칙(5단계 D 최종 검토 m1) */}
      <div className="toolbar__group" role="group" aria-label={PAGE_ACTION_GROUP_NAME.output} data-paragraph-block="">
        <ExtractButton label={extract.label} blocked={extract.blocked} busy={extracting.busy} working={engineWorking(extracting)} onPress={onExtract} />
        <button type="button" id={SPLIT_BUTTON_ID} className="toolbar__btn" aria-label={splitName} title={splitName} aria-haspopup="dialog"
          {...toolbarButtonProps({ disabled: split.blocked !== null, onPress: onSplit })}>
          <SplitIcon />
        </button>
      </div>
    </div>
  );
}

/** 자리표시가 그리는 막대의 상태: 모두 막힘(문서 없음). 누를 수 없으므로 동작은 아무것도 하지 않는다 */
const NO_DOC: PageActionState = { label: "", blocked: NO_DOC_REASON };
const nothing = () => {};
const PLACEHOLDER_EDIT: PageEdit = {
  describe: () => NO_DOC, rotate: nothing, remove: nothing, move: nothing, moveByKey: nothing, addBlank: nothing,
  insertPoint: () => ({ afterId: "", label: "" }), describeInsert: () => NO_DOC, describeBlank: () => NO_DOC, describeSplit: () => NO_DOC,
};

/**
 * 여는 중: 실제 작업 줄과 같은 컴포넌트를 보이지 않게 그려 같은 높이를 잡는다(열린 뒤 썸네일이 밀려 내려가지 않게). 높이를 상수로
 * 따로 두지 않으므로 묶음·버튼 수나 패널 폭이 바뀌어도 함께 맞는다(과제 15 검토 B-10)
 */
export function PageActionBarPlaceholder() {
  return <PageActionBar edit={PLACEHOLDER_EDIT} onInsertFiles={nothing} extracting={initialDownload} onExtract={nothing} onSplit={nothing} placeholder />;
}
