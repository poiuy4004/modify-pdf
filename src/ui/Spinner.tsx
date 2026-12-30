import "./Spinner.css";

// 장식용 표시. 의미는 옆의 role="status" 문구가 전달한다. 색은 --spinner-color·--spinner-track 로 바꿀 수 있다. 언제 보일지는 useDelayGate 가 정한다.
export function Spinner() {
  return (
    <svg className="spinner" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="var(--spinner-track, var(--skeleton))" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
