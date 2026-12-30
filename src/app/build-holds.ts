// 진행 중인 결과 파일 만들기(내려받기·추출·나누기)가 쓰는 상태를 붙잡아, 그 상태의 그림을 끝날 때까지 놓지 않게 한다(과제 10 수정 1회차 —
// 검토 Minor 1·3). 만드는 동안 실행 취소 + 새 commit 으로 그 상태가 이력에서 빠져도 바이트가 남는다:
//  - 내려받기가 끝나 그 상태가 저장 지점(history.saved)이 될 때 창고에 그림이 있다(창고 ⊇ assetsInHistory). 풀기는 저장 지점을 옮긴 뒤다.
//  - 나누기는 조각마다 늦게 짐을 만드므로, 뒤 조각의 그림이 도중에 놓이지 않는다.
// asset-release.ts 의 watchAssetRelease 가 assets() 를 extraKeep 에 더하고 subscribe 로 풀림을 듣는다.
import { assetsOf } from "../core/asset-usage.ts";
import type { DocState } from "../core/doc-state.ts";
import type { AssetId } from "../core/objects.ts";

export interface BuildHolds {
  /** 만들기를 시작할 때 그 상태를 붙잡는다. 돌려준 함수로 푼다(두 번 불러도 한 번만) */
  hold(state: DocState): () => void;
  /** 붙잡힌 상태들이 쓰는 그림. 붙잡기·풀기 사이에는 같은 집합 객체 */
  assets(): ReadonlySet<AssetId>;
  /** 붙잡기·풀기를 알린다 */
  subscribe(listener: () => void): () => void;
}

export function createBuildHolds(): BuildHolds {
  const held = new Map<symbol, DocState>();
  const listeners = new Set<() => void>();
  let cached: ReadonlySet<AssetId> = new Set();
  const changed = () => {
    cached = new Set([...held.values()].flatMap((state) => [...assetsOf(state)]));
    for (const cb of [...listeners]) cb();
  };
  return {
    hold(state) {
      const token = Symbol("build");
      held.set(token, state);
      changed();
      return () => {
        if (held.delete(token)) changed();
      };
    },
    assets: () => cached,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
