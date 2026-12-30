import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { DrawSource } from "../viewer/render-slots.ts";
import { keepsTextLayer } from "../core/text-layer-plan.ts";
import { isTextLayerCancelled, renderPageTextLayer, type TextLayerHandle } from "../viewer/text-layer.ts";

interface Input {
  /**
   * 보이는 쪽 그림을 그린 원천(PageRenderView.src — 3단계 과제 9): 그 PDF.js 문서·쪽·회전·내용 판으로 글자층을 만들어 그림과 글자가
   * 같은 문서(개체 있는 쪽은 미리보기 PDF — 넣은 글도 선택된다)에서 온다. 그림이 없으면 null(글자층 없음)
   */
  src: DrawSource | null;
  /** 쪽 그림이 있다(그리기 관리자의 칸이 "그려짐"이 된 뒤 = view.canvas 가 있다) */
  drawn: boolean;
  /** 지금 배율(scaleForZoom). 글자층을 만들 때의 글꼴 측정에만 쓴다 — 배치는 CSS 변수가 따라간다 */
  scale: number;
  /** 선택의 시작·끝이 이 쪽에 있다 */
  holdsSelection: boolean;
}

// 쪽의 글자층 수명. 그리기 관리자(page-renderer)의 수명 신호에 얹는다 — 닫힘·취소·늦은 결과를 따로 판정하지 않는다:
//  - 쪽 그림이 생기면(drawn) 만든다. 그림보다 먼저 뜨지 않는다(글자만 있고 그림이 없는 쪽을 보이지 않게).
//  - 그림이 없어지면(범위 밖으로 나가 놓음, 문서를 닫아 관리자가 사라짐) 버린다. 단 선택이 걸친 쪽은 둔다.
//  - 버릴 때 진행 중인 읽기를 끊고(AbortSignal), 끊긴 뒤 온 결과는 버린다.
// 배율이 바뀌어도 다시 만들지 않는다(PageView 가 CSS 변수만 바꾼다). 실패·글자 없는 쪽은 글자층 없이 조용히 둔다.
// 2단계: 그릴 곳(원본 문서·원본 쪽·회전)이 같으면 편집 순서의 자리가 바뀌어도 그대로 둔다. 돌리면 다시 만든다(회전한 viewport).
// 3단계: 그림의 원천이 미리보기로 바뀌면(새 판이 그려지면) 그 미리보기로 다시 만든다.
export function useTextLayer({ src, drawn, scale, holdsSelection }: Input): {
  /** 글자층 틀을 둘 때 참(틀을 그린 뒤 hostRef 에 글자층을 붙인다) */
  on: boolean;
  hostRef: RefObject<HTMLDivElement | null>;
  handle: TextLayerHandle | null;
} {
  const hostRef = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  const [handle, setHandle] = useState<TextLayerHandle | null>(null);
  const next = keepsTextLayer({ drawn, hasLayer: on, holdsSelection });
  if (next !== on) setOn(next); // 렌더 중 상태 맞추기(React 의 "이전 값에 따라 상태 조정" 방식)

  const scaleRef = useRef(scale);
  useLayoutEffect(() => {
    scaleRef.current = scale;
  }, [scale]);

  // 원천은 그릴 때마다 새 객체일 수 있어 값으로 견준다(같은 문서·쪽·회전·판이면 글자층을 다시 만들지 않는다)
  const pdf = src?.pdf ?? null;
  const pageIndex = src?.pageIndex ?? 0;
  const rotation = src?.rotation ?? 0;
  const content = src?.content ?? "";
  useEffect(() => {
    const host = hostRef.current;
    if (!on || host === null || pdf === null) return;
    const container = document.createElement("div");
    host.append(container);
    const abort = new AbortController();
    let made: TextLayerHandle | null = null;
    renderPageTextLayer({ pdf, pageIndex, rotation, content }, container, scaleRef.current, abort.signal).then(
      (h) => {
        if (abort.signal.aborted) return h.cancel();
        made = h;
        setHandle(h);
      },
      (e: unknown) => {
        if (!abort.signal.aborted && !isTextLayerCancelled(e) && import.meta.env.DEV) console.warn(`[글자층] 원본 ${pageIndex + 1}쪽을 만들지 못했다:`, e);
        container.replaceChildren();
      },
    );
    return () => {
      abort.abort();
      made?.cancel();
      container.remove();
      setHandle(null);
    };
  }, [pdf, pageIndex, rotation, content, on]);

  return { on, hostRef, handle };
}
