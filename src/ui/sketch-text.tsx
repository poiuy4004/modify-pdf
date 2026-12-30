// 덧그리기 층의 텍스트 상자(3단계 과제 15, 계획 설계 결정 22): 등록한 보유 글꼴(useFontFaces)로 입력 칸과 같은 CSS(text-css.ts)의
// 글자 요소를 그린다 — 엔진 결과(캔버스) 전의 모습. 줄 나눔이 엔진과 조금 다를 수 있다(스펙 8장). 빈 글(끄는 중인 새 상자)은
// 점선 테두리만 보인다. 포인터·스크린 리더에서는 숨긴다(개체 요소가 이름을 준다).
import type { Matrix, Rotation } from "../core/coords.ts";
import type { TextObject } from "../core/objects.ts";
import { textBoxStyle } from "./text-css.ts";

export function SketchText({ o, matrix, drawRotation }: { o: TextObject; matrix: Matrix; drawRotation: Rotation }) {
  const style = textBoxStyle(o, matrix, drawRotation);
  if (o.text === "") {
    // 끄는 중인 새 상자: 한 줄 높이의 점선 테두리
    const h = typeof style.fontSize === "number" ? style.fontSize * o.lineHeight : 0;
    return <div className="object-sketch__text object-sketch__text--empty" style={{ ...style, height: h }} aria-hidden="true" />;
  }
  return (
    <div className="object-sketch__text" style={style} aria-hidden="true">
      {o.text}
    </div>
  );
}
