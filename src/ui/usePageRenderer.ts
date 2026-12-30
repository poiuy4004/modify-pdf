import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { PageId } from "../core/doc-state.ts";
import { sourceCloseHooks } from "../viewer/close-hooks.ts";
import { createPageRenderer, type PageRenderer, type RenderRequest, type ResolveDraw } from "../viewer/page-renderer.ts";
import { renderDeps } from "../viewer/render-page.ts";
import { noSubscribe } from "./no-subscribe.ts";

const notBusy = () => false;

// 열린 문서 하나의 그리기 관리자를 만들고, 그릴 쪽·배율이 바뀔 때마다 알린다. request 가 null 이면 아직 알리지 않는다
// (처음 맞춤 전 — 첫 요청은 바로 그리므로 맞춤 뒤 배율로 시작하게 한다).
// 관리자는 resolve 가 바뀔 때만(= 문서가 바뀔 때만 — useDrawSources 의 찾기 함수는 문서 동안 그대로) 새로 만든다.
// 편집으로 순서·쪽 수가 바뀌어도 그대로 두고 요청만 보낸다(과제 9 규칙 3).
// 끼워 넣은 원본을 닫기 직전(source-release → close-hooks)에는 그 원본의 그림·진행 중 그리기를 버린다(규칙 4).
// 문서가 바뀌거나 화면이 사라지면 destroy 로 진행 중인 그리기를 모두 취소하고 캔버스를 놓는다.
// onFailed 는 바뀌어도 관리자를 다시 만들지 않는다(마지막 값을 부른다). resolveBase 는 개체 있는 쪽의 원래 쪽 밑그림(과제 12 수정 1회차 —
// resolve 와 함께 문서 동안 그대로다).
export function usePageRenderer(
  resolve: ResolveDraw,
  request: RenderRequest | null,
  onFailed: (id: PageId) => void,
  resolveBase?: ResolveDraw,
): { renderer: PageRenderer | null; busy: boolean } {
  const [renderer, setRenderer] = useState<PageRenderer | null>(null);
  const onFailedRef = useRef(onFailed);
  useEffect(() => {
    onFailedRef.current = onFailed;
  }, [onFailed]);

  useEffect(() => {
    const r = createPageRenderer(resolve, renderDeps, { onFailed: (id) => onFailedRef.current(id), ...(resolveBase === undefined ? {} : { resolveBase }) });
    const off = sourceCloseHooks.onBeforeClose((pdf) => r.forget(r.idsOn(pdf)));
    setRenderer(r);
    return () => {
      off();
      r.destroy();
      setRenderer(null);
    };
  }, [resolve, resolveBase]);

  useEffect(() => {
    if (request !== null) renderer?.update(request);
  }, [renderer, request]);

  const busy = useSyncExternalStore(renderer?.subscribe ?? noSubscribe, renderer?.busy ?? notBusy);
  return { renderer, busy };
}
