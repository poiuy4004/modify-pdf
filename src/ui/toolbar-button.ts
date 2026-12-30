// 도구 모음 버튼의 비활성 규칙(과제 10 검토 I2). 도구 모음 안 버튼은 disabled 대신 aria-disabled 를 쓴다:
//  - 포커스가 그 자리에 남는다(disabled 가 되면 브라우저가 포커스를 body 로 놓아 키보드 사용자가 자리를 잃는다).
//  - 화살표 이동이 비활성 버튼에서도 멈춘다 — 무엇이 있는지 알 수 있다(WAI-ARIA APG toolbar 패턴).
//  - 누르면 아무 일도 하지 않는다(onClick 에서 걸러낸다). 모양은 Toolbar.css 의 [aria-disabled="true"].
// 과제 13(찾기)·14(실행 취소·다시 실행·내려받기)의 도구 모음 버튼도 이것을 쓴다. 입력란(쪽 번호)은 disabled 그대로다.

export interface PressEventLike {
  preventDefault(): void;
}

export interface ToolbarButtonProps {
  "aria-disabled": true | undefined;
  onClick: (e: PressEventLike) => void;
}

export function toolbarButtonProps({ disabled, onPress }: { disabled: boolean; onPress: () => void }): ToolbarButtonProps {
  return {
    "aria-disabled": disabled ? true : undefined,
    onClick: (e) => {
      if (disabled) {
        e.preventDefault();
        return;
      }
      onPress();
    },
  };
}
