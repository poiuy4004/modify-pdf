import { useRef, type KeyboardEvent } from "react";
import type { FindAction, FindState } from "../app/app-store.ts";
import { shortcutHint, type Platform } from "../app/shortcuts.ts";
import { findCountText, findMessage, findProgressText } from "../core/find-messages.ts";
import { highlightsSupported } from "../viewer/find-highlights.ts";
import { FindIcon } from "./find-icon.tsx";
import { Spinner } from "./Spinner.tsx";
import { toolbarButtonProps } from "./toolbar-button.ts";
import { useDelayGate } from "./useDelayGate.ts";
import { findSummary, useFindAnnouncement } from "./useFindAnnouncement.ts";
import { useFindInput } from "./useFindInput.ts";
import type { PageFrame, ReplaceWiring } from "./replace-jobs.ts";
import { REPLACE_ROW_ID, ReplaceRow } from "./ReplaceRow.tsx";
import { FindMarkButton, type FindMarkWiring } from "./FindMarkButton.tsx";
import "./Toolbar.css";
import "./FindBar.css";

export const FIND_BAR_ID = "find-bar";

interface Props {
  find: FindState;
  pageCount: number;
  /** 이전·다음의 기준이 되는 현재 쪽(현재 일치가 없을 때) */
  currentPage: number;
  platform: Platform;
  onFind: (action: FindAction) => void;
  /** 앱의 공용 상태 알림(role=status 하나)에 문구를 넣는다 */
  onAnnounce: (text: string) => void;
  /** 찾아 바꾸기(4단계 B 과제 11). 없으면 바꾸기 줄·토글이 없다 */
  replace?: { readonly wiring: ReplaceWiring; readonly frame: PageFrame } | null;
  /** [찾은 곳 가리기 표시](5단계 B3 과제 16). 없으면 단추가 없다 */
  mark?: FindMarkWiring | null;
}

// [바꾸기 보이기] 토글(▾): 찾기 줄 끝. 단축키 표기는 플랫폼별(D19)
function ReplaceToggle({ open, platform, onFind }: { open: boolean; platform: Platform; onFind: (action: FindAction) => void }) {
  return (
    <button type="button" className="toolbar__btn" aria-label="바꾸기 보이기" aria-expanded={open} aria-controls={open ? REPLACE_ROW_ID : undefined}
      title={`바꾸기 (${shortcutHint("replace", platform)})`} onClick={() => onFind({ type: open ? "find-replace-close" : "find-replace-open" })}>
      <span aria-hidden="true">{open ? "▴" : "▾"}</span>
    </button>
  );
}

// 막대 아래 줄: 찾는 동안 진행 문구(스피너와 같은 지연), 다 찾은 뒤 안내(없음·글자 정보 없음·일부 실패 + 다시 시도),
// 강조를 못 하는 브라우저 안내
function FindNotes({ find, pageCount, busy, onRetry }: { find: FindState; pageCount: number; busy: boolean; onRetry: () => void }) {
  const message = findMessage(findSummary(find));
  return (
    <>
      {busy && <p className="find-bar__note">{findProgressText(find.searchedPages, pageCount)} · Esc 로 멈춤</p>}
      {message !== null && (
        <p className="find-bar__note">
          {message.text}
          {message.retry && (
            <button type="button" className="btn find-bar__retry" onClick={onRetry}>
              다시 시도
            </button>
          )}
        </p>
      )}
      {!highlightsSupported() && <p className="find-bar__note">이 브라우저에서는 찾은 곳이 강조되지 않습니다</p>}
    </>
  );
}

// Esc: 찾는 중이면 검색만 멈추고(지금까지의 결과·강조 유지), 아니면 막대를 닫는다 — 긴 검색을 멈추려다 결과를 잃지 않게.
// 요약 자리가 먼저 받은 Esc(defaultPrevented)는 그쪽 일이다(과제 11)
function barKey(searching: boolean, onFind: (action: FindAction) => void, close: () => void) {
  return (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== "Escape" || e.nativeEvent.isComposing || e.defaultPrevented) return;
    e.preventDefault();
    if (searching) onFind({ type: "find-stop" });
    else close();
  };
}

// 찾기 막대(스펙 4.3): 문서 영역 오른쪽 위에 뜨는 패널. [입력란][스피너][개수][이전][다음][닫기], 그 아래 진행 문구·안내.
// 찾는 동안 이미 나온 결과는 그대로 두고 개수가 는다. 스피너·진행 문구는 지연 규칙(200ms 뒤, 최소 300ms — useDelayGate).
// 키: Enter 다음, Shift+Enter 이전(한글 조합 중 Enter 는 조합 확정이라 거른다), Esc 는 찾는 중이면 멈춤, 아니면 닫기
// (강조 지움, 열기 전 포커스 자리로).
// 4단계 B 과제 11: 찾기 줄 끝 [바꾸기 보이기](▾) 토글과 그 아래 바꾸기 줄(ReplaceRow — 바꾸기 흐름이 있을 때만).
export function FindBar({ find, pageCount, currentPage, platform, onFind, onAnnounce, replace = null, mark = null }: Props) {
  const replaceRef = useRef<HTMLInputElement>(null);
  const showReplace = replace !== null && find.replace;
  const input = useFindInput(find.query, find.focus, onFind, () => (find.focusReplace ? replaceRef.current : null));
  const searching = find.status === "searching";
  const showBusy = useDelayGate(searching);
  useFindAnnouncement(find, onAnnounce);
  const none = find.matches.length === 0;
  const move = (dir: 1 | -1) => onFind({ type: "find-move", dir, fromPage: currentPage });
  const onInputKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    if (!input.flush()) move(e.shiftKey ? -1 : 1); // 기다리던 입력이 있으면 먼저 찾는다(첫 결과로 간다)
  };
  // 다시 시도 버튼은 찾는 동안 사라지므로 포커스를 입력란으로 옮긴 뒤 다시 찾는다
  const retry = () => {
    input.inputRef.current?.focus();
    onFind({ type: "find-retry" });
  };
  const onBarKey = barKey(searching, onFind, input.close);
  return (
    <form id={FIND_BAR_ID} className="find-bar" role="search" aria-label="문서에서 찾기" aria-busy={searching || undefined} onKeyDown={onBarKey} onSubmit={(e) => e.preventDefault()}>
      <div className="find-bar__row">
        <span className="find-bar__field">
          <FindIcon />
          <input ref={input.inputRef} className="find-bar__input" type="text" aria-label="찾을 내용" placeholder="찾을 내용" autoComplete="off" spellCheck={false}
            value={input.text} onChange={(e) => input.setText(e.target.value)} onKeyDown={onInputKey} />
        </span>
        <span className="find-bar__spinner">{showBusy && <Spinner />}</span>
        <span className="find-bar__count">{findCountText(findSummary(find))}</span>
        <button type="button" className="toolbar__btn" aria-label="이전 찾기" title={`이전 (Shift+Enter, ${shortcutHint("find-prev", platform)})`} {...toolbarButtonProps({ disabled: none, onPress: () => move(-1) })}>
          <span aria-hidden="true">↑</span>
        </button>
        <button type="button" className="toolbar__btn" aria-label="다음 찾기" title={`다음 (Enter, ${shortcutHint("find-next", platform)})`} {...toolbarButtonProps({ disabled: none, onPress: () => move(1) })}>
          <span aria-hidden="true">↓</span>
        </button>
        <button type="button" className="toolbar__btn" aria-label="찾기 닫기" title="닫기 (Esc)" onClick={input.close}>
          <span aria-hidden="true">×</span>
        </button>
        {replace !== null && <ReplaceToggle open={find.replace} platform={platform} onFind={onFind} />}
      </div>
      <FindNotes find={find} pageCount={pageCount} busy={searching && showBusy} onRetry={retry} />
      {mark !== null && <FindMarkButton wiring={mark} onAnnounce={onAnnounce} />}
      {showReplace && <ReplaceRow find={find} typed={input.text} wiring={replace.wiring} frame={replace.frame} onFind={onFind} inputRef={replaceRef} onFocusFind={() => input.inputRef.current?.focus()} />}
    </form>
  );
}
