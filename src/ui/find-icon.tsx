// 찾기 그림(돋보기, 인라인 SVG, 글자색을 따른다). 도구 모음의 [찾기] 버튼과 찾기 막대 입력란 앞에 쓴다. 보조기기에는 숨긴다.
export function FindIcon() {
  return (
    <svg className="toolbar__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <circle cx="8.5" cy="8.5" r="5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M12.3 12.3l4.7 4.7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
