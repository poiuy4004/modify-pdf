// 넣기 도구 줄의 그림(인라인 SVG, 글자색을 따른다 — edit-icons.tsx 와 같은 틀). 보조기기에는 숨기고 버튼 이름이 뜻을 전한다.
import type { ReactNode } from "react";
import type { ToolId } from "../app/app-store.ts";

const STROKE = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg className="toolbar__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

/** 도구마다 그림 하나. 선택: 화살 포인터, 텍스트: T, 이미지: 산과 해가 든 액자, 서명: 받침줄 위 흘림 획, 도형: 그 모양,
 * 그리기: 연필, 형광펜: 마커와 칠한 줄, 밑줄: U 와 밑줄, 취소선: S 를 지나는 줄, 메모: 말풍선 쪽지, 가리기: 빗금 친 상자(적용 전 영역의 모양) */
export const TOOL_ICONS: Readonly<Record<ToolId, () => ReactNode>> = {
  select: () => (
    <Icon>
      <path d="M5.5 3.5l9.5 6.2-4.3 1-2.2 4.3z" {...STROKE} />
    </Icon>
  ),
  text: () => (
    <Icon>
      <path d="M4.5 5V4h11v1M10 4v12M7.5 16h5" {...STROKE} />
    </Icon>
  ),
  image: () => (
    <Icon>
      <rect x="3" y="4" width="14" height="12" rx="1.5" {...STROKE} />
      <path d="M3.5 14l4-4 3 3 2-2 4 4" {...STROKE} />
      <circle cx="13" cy="7.5" r="1.2" {...STROKE} />
    </Icon>
  ),
  signature: () => (
    <Icon>
      <path d="M3 12.5c1.5-5 3.5-6 4-3.5s-.5 4 1 3.5 2-3.5 3.5-2.5 0 2.5 1.5 2.5 2-1.5 4-1.5M3 16.5h14" {...STROKE} />
    </Icon>
  ),
  rect: () => (
    <Icon>
      <rect x="3.5" y="5" width="13" height="10" rx="0.5" {...STROKE} />
    </Icon>
  ),
  ellipse: () => (
    <Icon>
      <ellipse cx="10" cy="10" rx="7" ry="5" {...STROKE} />
    </Icon>
  ),
  line: () => (
    <Icon>
      <path d="M4 16L16 4" {...STROKE} />
    </Icon>
  ),
  arrow: () => (
    <Icon>
      <path d="M4 16L16 4M10 4h6v6" {...STROKE} />
    </Icon>
  ),
  draw: () => (
    <Icon>
      <path d="M4 16l.8-3.6L13 4.2l2.8 2.8-8.2 8.2zM11.4 5.8l2.8 2.8" {...STROKE} />
    </Icon>
  ),
  highlight: () => (
    <Icon>
      <path d="M7 11.5l5.5-7 3 2.5-6 6.5zM7 11.5L5.5 14H9l.5-1M3 17h14" {...STROKE} />
    </Icon>
  ),
  underline: () => (
    <Icon>
      <path d="M6 3.5v5.5a4 4 0 0 0 8 0V3.5M4.5 16.5h11" {...STROKE} />
    </Icon>
  ),
  strike: () => (
    <Icon>
      <path d="M13.5 6c-.6-1.3-1.9-2-3.5-2-2 0-3.5 1-3.5 2.6 0 1 .6 1.8 1.6 2.4M12.4 11c.7.5 1.1 1.2 1.1 2.1 0 1.7-1.5 2.9-3.5 2.9-1.7 0-3.1-.7-3.6-2M3.5 10h13" {...STROKE} />
    </Icon>
  ),
  note: () => (
    <Icon>
      <path d="M3.5 4h13v9h-6l-3.5 3v-3H3.5z" {...STROKE} />
    </Icon>
  ),
  redact: () => (
    <Icon>
      <rect x="3.5" y="5" width="13" height="10" rx="0.5" {...STROKE} />
      <path d="M3.5 11.5L10 5M7.5 15l9-8M12.5 15l4-3.5" {...STROKE} />
    </Icon>
  ),
};
