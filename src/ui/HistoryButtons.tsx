import { shortcutHint, type Platform } from "../app/shortcuts.ts";
import { RedoIcon, UndoIcon } from "./edit-icons.tsx";
import { toolbarButtonProps } from "./toolbar-button.ts";
import { WRITING_BLOCK_ATTR } from "./writing-gate.ts";

interface Props {
  canUndo: boolean;
  canRedo: boolean;
  /** 막는 이유(끼워 넣는 중). 있으면 둘 다 막고 이름표에 이유를 붙인다 */
  locked?: string | null;
  /** 그림을 넣는 중: 두 단추가 넣기 취소로 동작한다(막지 않는다). 이름표에 붙일 뜻(image-busy.ts). 없으면 null */
  cancels?: string | null;
  platform: Platform;
  onUndo: () => void;
  onRedo: () => void;
}

// 도구 모음의 묶음 [실행 취소] [다시 실행]. 묶음 이름은 "편집 기록"(첫 버튼 이름과 겹쳐 "실행 취소 그룹, 실행 취소 버튼"으로 읽히지 않게). 할 것이 없으면 aria-disabled(toolbar-button.ts — 포커스가 남고 눌러도
// 아무 일 없음). 1단계에는 이력을 만드는 편집이 없어 늘 비활성으로 보인다.
// 그림을 넣는 중(cancels)에는 두 단추가 넣기 취소다 — 막지 않고 이름표에 그 뜻을 붙인다(과제 14 검토 I2).
export function HistoryButtons({ canUndo, canRedo, locked = null, cancels = null, platform, onUndo, onRedo }: Props) {
  const why = cancels !== null ? ` — ${cancels}` : locked === null ? "" : ` — ${locked}`;
  const off = (can: boolean) => (cancels !== null ? false : !can || locked !== null);
  return (
    <div className="toolbar__group" role="group" aria-label="편집 기록" {...{ [WRITING_BLOCK_ATTR]: "" }}>
      <button type="button" className="toolbar__btn" aria-label={`실행 취소${why}`} title={`실행 취소 (${shortcutHint("undo", platform)})${why}`}
        {...toolbarButtonProps({ disabled: off(canUndo), onPress: onUndo })}>
        <UndoIcon />
      </button>
      <button type="button" className="toolbar__btn" aria-label={`다시 실행${why}`} title={`다시 실행 (${shortcutHint("redo", platform)})${why}`}
        {...toolbarButtonProps({ disabled: off(canRedo), onPress: onRedo })}>
        <RedoIcon />
      </button>
    </div>
  );
}
