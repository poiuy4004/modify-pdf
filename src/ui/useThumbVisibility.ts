import { useEffect, useState, type RefObject } from "react";

/** 보이는 곳 위아래로 이만큼 앞서 그린다(스펙: 여유 200px) */
const MARGIN_PX = 200;

export interface ThumbVisibility {
  /** 보이는(여유 포함) 항목의 순번 — 그릴 것 */
  near: readonly number[];
  /** 그 가운데 실제로 패널 안에 보이는 항목의 순번 — 기다림(aria-busy)을 알릴 것 */
  onScreen: readonly number[];
  /**
   * 이 순번들을 잰 항목 목록(부르는 쪽이 준 items). 지금 목록과 다르면 아직 다시 재지 않은 것이다(편집으로 순서가 바뀐 직후의
   * 한 프레임) — 순번이 옛 순서라 새 목록에 대면 엉뚱한 쪽이다(과제 9 검토 Minor 4)
   */
  items: unknown;
}

const NONE: ThumbVisibility = { near: [], onScreen: [], items: undefined };

function same(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * 썸네일 목록에서 보이는(여유 포함) 항목의 순번. 항목은 data-thumb-pos 속성을 가진다.
 * IntersectionObserver 한 개가 모든 항목을 보고, 바뀐 결과는 한 프레임에 한 번 상태로 낸다(정렬된 새 배열).
 * 실제로 보이는지(onScreen)는 여유 안의 몇 개만 그 프레임에 위치를 재어 가린다(스크롤해도 다시 잰다 — 여유 안에서
 * 화면 안으로 들어오는 것은 관찰자가 알리지 않는다). 항목 목록이 바뀌면(mounted: 붙은 항목 수, items: 목록 자체) 다시 붙는다.
 * 2단계: 편집으로 항목의 순서가 바뀌면 같은 요소의 순번이 달라진다 — 보이는 요소를 기억하고 순번은 낼 때마다 그 요소의
 * data-thumb-pos 에서 읽는다(교차가 바뀌지 않아 관찰자가 다시 알리지 않아도 새 순번이 나간다).
 */
export function useThumbVisibility(rootRef: RefObject<HTMLElement | null>, mounted: number, items: unknown): ThumbVisibility {
  const [vis, setVis] = useState<ThumbVisibility>(NONE);
  useEffect(() => {
    const root = rootRef.current;
    if (root === null) return;
    const seen = new Set<HTMLElement>();
    let frame = 0;
    const flush = () => {
      frame = 0;
      const box = root.getBoundingClientRect();
      const at = [...seen].filter((el) => el.isConnected).map((el) => ({ el, pos: Number(el.dataset.thumbPos) }));
      at.sort((a, b) => a.pos - b.pos);
      const near = at.map((x) => x.pos);
      const onScreen = at
        .filter(({ el }) => {
          const r = el.getBoundingClientRect();
          return r.bottom > box.top && r.top < box.bottom;
        })
        .map((x) => x.pos);
      setVis((prev) => (prev.items === items && same(prev.near, near) && same(prev.onScreen, onScreen) ? prev : { near, onScreen, items }));
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(flush);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const el = e.target as HTMLElement;
          if (e.isIntersecting) seen.add(el);
          else seen.delete(el);
        }
        schedule();
      },
      { root, rootMargin: `${MARGIN_PX}px 0px` },
    );
    for (const el of root.querySelectorAll("[data-thumb-pos]")) observer.observe(el);
    root.addEventListener("scroll", schedule, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      root.removeEventListener("scroll", schedule);
    };
  }, [rootRef, mounted, items]);
  return vis;
}
