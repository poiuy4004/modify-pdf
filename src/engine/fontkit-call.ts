// fontkit 을 부르는 자리(3단계 과제 7, 검토 M7·재검토 M-d·m4): 잘리거나 망가진 글꼴은 fontkit 이 표를 처음 쓸 때 던진다 →
// EngineError("font-unavailable"). 우리 코드의 오류는 감싸지 않도록 fontkit 호출만 이것으로 감싼다(text-layout.ts·glyph-canon.ts·font-shelf.ts).
import { EngineError } from "./errors.ts";

export function fontkitCall<T>(f: () => T): T {
  try {
    return f();
  } catch (e) {
    if (e instanceof EngineError) throw e;
    throw new EngineError("font-unavailable", "글꼴 파일을 읽지 못했습니다");
  }
}
