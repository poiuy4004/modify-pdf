// 맞춤 버튼의 그림(인라인 SVG, 글자색을 따른다). 보조기기에는 숨기고 버튼 이름이 뜻을 전한다.

/** 폭 맞춤: 쪽 안에 좌우 화살표 */
export function FitWidthIcon() {
  return (
    <svg className="toolbar__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <rect x="3.5" y="2.5" width="13" height="15" rx="1" fill="none" stroke="currentColor" />
      <path d="M6 10h8M6 10l2-2M6 10l2 2M14 10l-2-2M14 10l-2 2" fill="none" stroke="currentColor" strokeLinecap="round" />
    </svg>
  );
}

/** 쪽 맞춤: 쪽 하나와 네 모서리 */
export function FitPageIcon() {
  return (
    <svg className="toolbar__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <rect x="6" y="5" width="8" height="10" rx="0.5" fill="none" stroke="currentColor" />
      <path d="M2.5 5.5v-3h3M14.5 2.5h3v3M17.5 14.5v3h-3M5.5 17.5h-3v-3" fill="none" stroke="currentColor" strokeLinecap="round" />
    </svg>
  );
}
