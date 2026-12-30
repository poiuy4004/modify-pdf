// 도구 모음·작업 줄 버튼의 그림(인라인 SVG, 글자색을 따른다): 다른 파일 열기·실행 취소·다시 실행·내려받기·쪽 회전·삭제·빈 쪽·끼워 넣기. 보조기기에는 숨기고 버튼 이름이 뜻을 전한다.

/** 실행 취소: 왼쪽으로 돌아가는 화살표 */
export function UndoIcon() {
  return (
    <svg className="toolbar__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M7.5 5.5L4 9l3.5 3.5M4.5 9h7a4 4 0 0 1 0 8H9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 다시 실행: 오른쪽으로 나아가는 화살표 */
export function RedoIcon() {
  return (
    <svg className="toolbar__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M12.5 5.5L16 9l-3.5 3.5M15.5 9h-7a4 4 0 0 0 0 8H11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 내려받기: 아래 화살표와 받침 */
export function DownloadIcon() {
  return (
    <svg className="toolbar__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M10 3v10M6 9.5l4 4 4-4M4 16.5h12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 다른 파일 열기: 열린 폴더 */
export function OpenIcon() {
  return (
    <svg className="toolbar__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M3 15.5V5a1 1 0 0 1 1-1h3.5l1.5 1.5h5a1 1 0 0 1 1 1V8M3 15.5L5.2 9h12.3l-2.2 6.5z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 왼쪽으로 회전: 시계 반대 방향 화살표 */
export function RotateLeftIcon() {
  return (
    <svg className="toolbar__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M4.5 4.5v4h4M4.9 8.3A6 6 0 1 1 5 13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 오른쪽으로 회전: 시계 방향 화살표 */
export function RotateRightIcon() {
  return (
    <svg className="toolbar__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M15.5 4.5v4h-4M15.1 8.3A6 6 0 1 0 15 13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 삭제: 휴지통 */
export function DeleteIcon() {
  return (
    <svg className="toolbar__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M3.5 5.5h13M8 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M5.5 5.5l.8 10.6a1 1 0 0 0 1 .9h5.4a1 1 0 0 0 1-.9l.8-10.6M8.5 8.5v5.5M11.5 8.5v5.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 빈 쪽 추가: 접힌 모서리의 빈 종이와 더하기 */
export function BlankPageIcon() {
  return (
    <svg className="toolbar__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M11.5 3H5.5a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V7l-4-4zM11.5 3v4h4M10 9.5v5M7.5 12h5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** PDF 끼워 넣기: 겹친 두 장과 들어가는 화살표 */
export function InsertPdfIcon() {
  return (
    <svg className="toolbar__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M7 5.5V4a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-1.5M4 7h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM8 9.5v5M5.5 12L8 14.5 10.5 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 추출(과제 13): 쪽 한 장에서 화살표가 밖으로 나간다 */
/** [나누기]: 한 장이 두 장으로 갈라지는 모양 */
export function SplitIcon() {
  return (
    <svg className="toolbar__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M4 3h5v6H4zM11 11h5v6h-5zM9 6h3a2 2 0 0 1 2 2v1M11 14H8a2 2 0 0 1-2-2v-1" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ExtractIcon() {
  return (
    <svg className="toolbar__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M11 3H5a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-3M8 10h9M14 7l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
