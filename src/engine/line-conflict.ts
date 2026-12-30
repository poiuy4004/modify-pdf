// 한 쪽의 두 계획이 함께 적용될 수 있는가(applyLineEdits 의 conflict — 한 찍기 명령을 두 줄이 나눠 쓰는 드문 경우).
// 각 계획은 원본을 전제로 패치를 만든다. 그래서 ① 패치가 겹치거나 맞닿으면 ② 한 찍기 명령을 두 계획이
// 건드리는데 어느 하나가 그 명령의 구조를 바꾸면(조각 가르기·폰트 바꾸기·Tj→TJ 등 — 코드 바이트 패치가 아닌 것) 뒤의 계획을 거절한다.
import type { Patch } from "./line-patch.ts";
import type { ShowOp } from "./line-glyphs.ts";
import { isCodePatch } from "./line-keep.ts";

/** 패치가 든 찍기 명령의 색인(명령 [start, end] 안 — 없으면 -1). shows 는 자리 차례 */
function showOf(shows: readonly ShowOp[], p: Patch): number {
  let lo = 0, hi = shows.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (shows[mid]!.start <= p.start) (found = mid), (lo = mid + 1);
    else hi = mid - 1;
  }
  return found >= 0 && p.end <= shows[found]!.end ? found : -1;
}

/**
 * 두 패치가 부딪히는가: 겹치거나 맞닿음(같은 자리의 끼워 넣기 포함). 코드 바이트 패치끼리 맞닿아도 부딪힌다고 본다(수정 1) — 따로 부른
 * splicePiece 의 맞닿은 패치는 함께 적용하면 틀릴 수 있다(text-show.ts). 한 계획 안의 맞닿은 편집은 line-keep 이 한 번에 넘긴다
 */
function clash(a: Patch, b: Patch): boolean {
  return a.start <= b.end && b.start <= a.end;
}

/** 받아들인 계획들의 패치 기록: 패치 목록과 찍기 명령마다 (건드린 계획 수, 구조를 바꾼 계획이 있는가) */
export class PatchLedger {
  private readonly shows: readonly ShowOp[];
  private readonly patches: Patch[] = [];
  private readonly touched = new Map<number, { structural: boolean }>();
  /** 명령의 자리 범위만 쓴다(자리 차례로 늘어놓은 사본 — 색인은 이 기록 안에서만 뜻이 있다) */
  constructor(shows: readonly ShowOp[]) { this.shows = [...shows].sort((a, b) => a.start - b.start); }

  /** 이 계획의 패치가 받아들인 것들과 함께 적용될 수 있는가 */
  fits(patches: readonly Patch[]): boolean {
    for (const p of patches) if (this.patches.some((q) => clash(p, q))) return false;
    for (const [s, structural] of this.byShow(patches)) {
      const was = this.touched.get(s);
      if (was !== undefined && (was.structural || structural)) return false;
    }
    return true;
  }

  add(patches: readonly Patch[]): void {
    this.patches.push(...patches);
    for (const [s, structural] of this.byShow(patches)) this.touched.set(s, { structural: structural || (this.touched.get(s)?.structural ?? false) });
  }

  private byShow(patches: readonly Patch[]): Map<number, boolean> {
    const out = new Map<number, boolean>();
    for (const p of patches) {
      const s = showOf(this.shows, p);
      if (s >= 0) out.set(s, (out.get(s) ?? false) || !isCodePatch(p));
    }
    return out;
  }
}
