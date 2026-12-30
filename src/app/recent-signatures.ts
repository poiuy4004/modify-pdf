// 최근 서명(3단계 과제 17, 스펙 4.3 서명): 이 세션에서 넣은 서명 셋을 기억해 서명 창 맨 위에서 다시 넣게 한다.
//  - 세션 메모리에만 둔다 — 서명은 민감한 자료라 브라우저 저장소(localStorage·IndexedDB·Cache)에 쓰지 않는다. 문서를 바꿔도 남는다.
//  - 같은 내용을 다시 넣으면 새로 더하지 않고 맨 앞으로 옮긴다. 넷째는 빠진다.
//  - 그림 서명의 그림은 자산 창고에 있고 틀은 자산 번호만 가리킨다. assets() 가 그 번호들을 자산 놓기의 extraKeep 에 넣어(wire-app.ts)
//    이력에서 사라져도·문서를 바꿔도 세션 동안 놓지 않는다. 집합은 목록이 바뀔 때만 새로 만든다(덧붙임 A9).
//  - 틀과 목록은 얼려 내준다(밖에서 고쳐도 기억이 바뀌지 않게 넣을 때 복사한다).
//  - push 는 되돌리기 함수를 돌려준다: 넣기가 미리보기 실패로 롤백되면(A12) 그 push 전 목록으로 돌린다 — 그 뒤 목록이 또 바뀌었으면
//    (다른 서명을 넣었으면) 아무것도 하지 않는다(signature-insert.ts watchRollback — 과제 17 수정 1회차, 검토 Minor 2).
import type { AssetId } from "../core/objects.ts";

export type SignatureTemplate =
  | { readonly kind: "ink"; readonly strokes: readonly (readonly number[])[]; readonly aspect: number } // 비율 좌표, 가로/세로
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "image"; readonly asset: AssetId; readonly aspect: number };

export const RECENT_SIGNATURE_MAX = 3;

export interface RecentSignatures {
  list(): readonly SignatureTemplate[];
  /** 맨 앞에 둔다. 돌려주는 함수는 이 push 를 거둔다(목록이 이 push 뒤 그대로일 때만) */
  push(t: SignatureTemplate): () => void;
  assets(): ReadonlySet<AssetId>;
  subscribe(l: () => void): () => void;
}

const sameStrokes = (a: readonly (readonly number[])[], b: readonly (readonly number[])[]): boolean =>
  a.length === b.length && a.every((s, i) => s.length === b[i]!.length && s.every((v, j) => v === b[i]![j]));

/** 같은 서명인가: 그린 서명은 획·비율, 글자는 글, 그림은 자산 번호(같은 그림을 다시 넣으면 같은 자산이다) */
export function sameTemplate(a: SignatureTemplate, b: SignatureTemplate): boolean {
  if (a.kind === "ink" && b.kind === "ink") return a.aspect === b.aspect && sameStrokes(a.strokes, b.strokes);
  if (a.kind === "text" && b.kind === "text") return a.text === b.text;
  if (a.kind === "image" && b.kind === "image") return a.asset === b.asset;
  return false;
}

/** 얼린 사본 */
function frozen(t: SignatureTemplate): SignatureTemplate {
  if (t.kind === "ink") return Object.freeze({ kind: "ink", strokes: Object.freeze(t.strokes.map((s) => Object.freeze([...s]))), aspect: t.aspect });
  return Object.freeze({ ...t });
}

export function createRecentSignatures(): RecentSignatures {
  let items: readonly SignatureTemplate[] = Object.freeze([]);
  let assets: ReadonlySet<AssetId> = new Set();
  const listeners = new Set<() => void>();
  const set = (next: readonly SignatureTemplate[]): void => {
    items = next;
    const ids = new Set(items.flatMap((x) => (x.kind === "image" ? [x.asset] : [])));
    if (ids.size !== assets.size || [...ids].some((id) => !assets.has(id))) assets = ids;
    for (const l of [...listeners]) l();
  };
  return {
    list: () => items,
    push(t) {
      if (items[0] !== undefined && sameTemplate(items[0], t)) return () => {}; // 이미 맨 앞 — 앞선 넣기로 들어온 것이라 거두지 않는다
      const before = items;
      set(Object.freeze([frozen(t), ...items.filter((x) => !sameTemplate(x, t))].slice(0, RECENT_SIGNATURE_MAX)));
      const pushed = items;
      return () => void (items === pushed && set(before));
    },
    assets: () => assets,
    subscribe(l) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}
