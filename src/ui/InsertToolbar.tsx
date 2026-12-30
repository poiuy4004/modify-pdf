import { Fragment, useRef } from "react";
import type { ToolId } from "../app/app-store.ts";
import { TOOL_ICONS } from "./tool-icons.tsx";
import { showRedactApply, TOOLS, toolButtonState } from "./tool-meta.ts";
import { toolbarButtonProps } from "./toolbar-button.ts";
import { useRovingToolbar } from "./useRovingToolbar.ts";
import { Spinner } from "./Spinner.tsx";
import { useDelayGate } from "./useDelayGate.ts";
import { SIGNATURE_BUTTON_ID } from "./signature-logic.ts";
import { ImageListButton, type ImageListButtonProps } from "./ImageDrawList.tsx";
import { RedactApplyButton, type RedactApplyButtonProps } from "./RedactApplyButton.tsx";
import type { RedactTool } from "./useRedactTool.ts";
import { REDACT_TOOL_TEXT } from "../app/redact-text.ts";
import "./InsertToolbar.css";

interface Props {
  tool: ToolId;
  /** 문서가 없으면(여는 중) 모두 비활성(이유 없이 — 다른 도구 모음 버튼과 같다) */
  disabled: boolean;
  /** 선택 말고 모든 도구를 막는 이유(toolBlockReason). 막히지 않았으면 null */
  blocked: string | null;
  onTool: (tool: ToolId) => void;
  /** 키보드로 누른 단추(click 의 detail === 0 — 과제 12 의 키보드로 넣기). 도구를 바꾼 뒤 부른다 */
  onKeyboardPress?: (tool: ToolId) => void;
  /**
   * 과제 14: [이미지]는 도구를 켜지 않고 파일 창을 연다(onImage). 그림을 넣는 동안(imageBusy)은 즉시 aria-disabled + 이름표에 까닭,
   * 머리로 크기를 모르는 그림을 읽는 동안(imageSpinner)은 단추 안 스피너(200ms 뒤 등장·300ms 유지 — 크기는 그대로)
   */
  onImage?: () => void;
  imageBusy?: boolean;
  imageSpinner?: boolean;
  /** 과제 17: [서명]은 도구를 켜지 않고 서명 창을 연다(이미지와 같은 일반 단추 — 창을 닫으면 포커스가 이 단추로 돌아온다) */
  onSignature?: () => void;
  /** 5단계 A 과제 7: 오른쪽 끝 [이 쪽의 그림](선택 도구일 때만 — 지금 쪽의 그림 목록 팝오버를 연다). 없으면 두지 않는다 */
  imageList?: ImageListButtonProps;
  /**
   * 5단계 B1 과제 11a: [가리기]는 처음 누를 때 화면 덩어리를 받은 뒤 켜진다(useRedactTool — 받는 동안 즉시 aria-disabled + 단추 안 지연 스피너,
   * 실패하면 단추 옆 알림·다시 누르면 다시 시도). 없으면(앱 없이 그리는 시험) 다른 도구처럼 바로 켠다
   */
  redact?: RedactTool;
  /** 오른쪽 끝 [가리기 적용 (N)] — 가리기 도구이거나 적용하지 않은 영역이 있을 때만 둔다(showRedactApply) */
  redactApply?: RedactApplyButtonProps;
}

/** 이 도구 앞에 나눔선: 선택 | 텍스트·이미지·서명 | 도형·그리기 | 글자 표시·메모 | 가리기 */
const GROUP_STARTS: ReadonlySet<ToolId> = new Set<ToolId>(["text", "rect", "highlight", "redact"]);

// 넣기 도구 줄(3단계 스펙 4.1, 계획 결정 27): "문서 도구" 아래 줄의 두 번째 도구 모음. 도구는 하나만 켜지고(aria-pressed), Tab 으로 한 번
// 들어와 ←·→·Home·End 로 옮긴다(useRovingToolbar). 막히면 선택 말고 모두 aria-disabled + 이름표 "{이름} — {이유}".
// 이 과제(11)는 도구를 고르는 것까지다: 고른 도구로 쪽에 넣는 동작(누르기·끌기·파일 창·서명 창·키보드로 넣기)은 과제 12~17 이 붙인다.
// 과제 12: 키보드로 누른 단추(detail === 0)는 onKeyboardPress 로도 알린다(useKeyboardPlace).
// 과제 14: [이미지]는 켜지는 도구가 아니라 파일 창을 여는 일반 단추다(aria-pressed 없음 — 스펙 4.3 "도구를 누르면 파일 창"). 지금 도구
// (appState.tool)는 바꾸지 않고, 자리 옮기기(roving)는 다른 단추와 같다.
// 5단계 A 과제 7: 선택 도구일 때 오른쪽 끝에 [이 쪽의 그림](일반 단추 — aria-expanded, 팝오버는 ImageDrawList).
// 5단계 B1 과제 11a: 맨 끝 묶음 [가리기](처음 누를 때 화면 덩어리를 받는다 — useRedactTool)와 오른쪽 끝 [가리기 적용 (N)](RedactApplyButton).
// 과제 17: [서명]도 같은 일반 단추다 — 누르면 서명 창(onSignature). 쓰는 중인 텍스트 상자·메모가 있으면 쓰기 문(writing-gate)이 먼저 끝낸다.
export function InsertToolbar({ tool, disabled, blocked, onTool, onKeyboardPress, onImage, imageBusy = false, imageSpinner = false, onSignature, imageList, redact, redactApply }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useRovingToolbar(ref);
  const spin = useDelayGate(imageSpinner);
  const redactLoad = redact?.load ?? "idle";
  const redactSpin = useDelayGate(redactLoad === "loading");
  const ctx = { disabled, blocked, imageBusy: onImage !== undefined && imageBusy, redactLoad };
  return (
    <div ref={ref} className="toolbar insert-tools" role="toolbar" aria-label="넣기 도구" data-insert-tools="">
      {TOOLS.map(({ id, label }) => {
        const image = id === "image" && onImage !== undefined;
        const signature = id === "signature" && onSignature !== undefined;
        const action = image || signature;
        // 가리기는 덩어리를 받은 뒤 켜지므로 키보드로 누른 단추 알림(onKeyboardPress — 키보드로 넣기)을 보내지 않는다. 키보드 영역 그리기는 과제 11b
        const lazy = id === "redact" && redact !== undefined;
        const { off, suffix, busy } = toolButtonState(id, ctx);
        const Glyph = TOOL_ICONS[id];
        const button = toolbarButtonProps({ disabled: off, onPress: () => (image ? onImage() : signature ? onSignature() : lazy ? redact.press() : onTool(id)) });
        const spinning = (image && spin) || (lazy && redactSpin);
        return (
          <Fragment key={id}>
            {GROUP_STARTS.has(id) && <span className="insert-tools__divider" aria-hidden="true" />}
            <button type="button" className="toolbar__btn" id={id === "signature" ? SIGNATURE_BUTTON_ID : undefined} aria-pressed={action ? undefined : tool === id}
              aria-label={`${label}${suffix}`} title={`${label}${suffix}`} aria-busy={busy || undefined}
              {...button} onClick={(e) => {
                button.onClick(e);
                if (!off && !action && !lazy && e.detail === 0) onKeyboardPress?.(id);
              }}>
              {spinning ? <span className="insert-tools__spin"><Spinner /></span> : <Glyph />}
            </button>
            {lazy && redactLoad === "failed" && <span className="insert-tools__note" aria-hidden="true">{REDACT_TOOL_TEXT.loadFailed}</span>}
          </Fragment>
        );
      })}
      {imageList !== undefined && tool === "select" && <ImageListButton {...imageList} disabled={disabled} />}
      {redactApply !== undefined && showRedactApply(tool, redactApply.pending) && <RedactApplyButton {...redactApply} disabled={disabled} blocked={blocked} />}
    </div>
  );
}
