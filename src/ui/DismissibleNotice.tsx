import "./DiagnosisBanner.css";

interface Props {
  text: string;
  tone: "info" | "warn";
  /** 나타나자마자 읽혀야 하면 "alert". 다른 곳(공용 상태 알림)에서 이미 읽힌다면 주지 않는다 */
  role?: "alert";
  /** 바깥 틀에 더할 클래스(위치 등) */
  className?: string;
  onDismiss: () => void;
  /** 닫기 버튼이 사라진 뒤 포커스를 받을 요소 */
  focusAfter: () => HTMLElement | null;
}

// 문서 화면 위의 닫을 수 있는 안내 하나(거절 안내·복사 빠진 쪽 안내가 함께 쓴다). 모양은 DiagnosisBanner.css 의 .notice.
export function DismissibleNotice({ text, tone, role, className, onDismiss, focusAfter }: Props) {
  return (
    <div className={className === undefined ? "notices" : `notices ${className}`}>
      <div className={`notice notice--${tone}`} role={role}>
        <p className="notice__text">{text}</p>
        <button
          type="button"
          className="notice__close"
          aria-label="이 안내 닫기"
          onClick={() => {
            onDismiss();
            requestAnimationFrame(() => focusAfter()?.focus());
          }}
        >
          <svg viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}
