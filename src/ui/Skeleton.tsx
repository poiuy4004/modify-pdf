import "./Skeleton.css";

interface Props {
  /** 가로 / 세로. 자리를 미리 잡아 데이터가 와도 레이아웃이 밀리지 않게 한다. 없으면 감싼 자리를 채운다(className 으로 크기를 준다) */
  aspectRatio?: number;
  className?: string;
  /** 버튼 안처럼 구문 콘텐츠만 둘 수 있는 곳에서는 span(CSS 로 display: block) */
  as?: "div" | "span";
}

// 쪽 자리 스켈레톤. 도형 자체는 보조기기에 숨기고, 기다린다는 사실은 감싼 영역의 aria-busy 가 전한다.
export function PageSkeleton({ aspectRatio, className = "", as: Tag = "div" }: Props) {
  return (
    <Tag
      className={`skeleton skeleton--page ${className}`.trim()}
      style={aspectRatio === undefined ? undefined : { aspectRatio }}
      aria-hidden="true"
    />
  );
}
