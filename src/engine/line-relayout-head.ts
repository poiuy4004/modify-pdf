// 다시 놓기 계획의 머리(과제 8): 첫 다시 놓기 구간 앞의 치환 구간 가운데 원점 유지로 갈 수 있는 것(폭 검사 — 구간마다와 머리 누적)을 떼어
// 과제 7 의 원점 유지 패치로 적는다. 그 글자는 계획의 replaced 로 실제로 찍는 폰트·코드·폭을 약속하고 편집 뒤 확인이 본다(moved 밖).
// 머리를 뗄 수 없으면(첫 구간부터 다시 놓기) from = 0. 모든 구간이 원점 유지인데 여기 왔으면(keepPatchesAll 이 null) 머리 없이 전부 다시 놓는다.
import type { PageModel } from "./line-apply.ts";
import type { Line } from "./line-group.ts";
import type { Segment } from "./line-diff.ts";
import type { Encoded } from "./line-encode.ts";
import type { KeepChange } from "./line-keep.ts";
import { widthDiff } from "./line-encode.ts";
import { encodedKey, glyphAt, keepable, type Replacement } from "./line-plan.ts";

export interface Head { readonly from: number; readonly changes: readonly KeepChange[]; readonly replaced: ReadonlyMap<number, Replacement> }

export function headKeep(model: PageModel, line: Line, segments: readonly Segment[], encoded: ReadonlyMap<string, Encoded | "gap">): Head {
  const changes: KeepChange[] = [], replaced = new Map<number, Replacement>();
  let total = 0, from = 0;
  for (; from < segments.length; from++) {
    const s = segments[from]!;
    if (!(s.del > 0 && s.del === s.ins.length)) break;
    const diffs: number[] = [], mine: (KeepChange & { readonly char: string })[] = [];
    let ok = true;
    for (let i = 0; i < s.del && ok; i++) {
      const g = glyphAt(model, line, s.at + i), enc = encoded.get(encodedKey(from, i));
      if (g === null || enc === undefined || enc === "gap") ok = false;
      else if (s.ins[i] !== g.text) {
        diffs.push(widthDiff(g, enc));
        mine.push({ target: g, to: enc, char: s.ins[i]! });
      }
    }
    const sum = diffs.reduce((a, d) => a + d, 0);
    if (!ok || !keepable(diffs, total + sum)) break;
    total += sum;
    for (const c of mine) {
      changes.push({ target: c.target, to: c.to });
      replaced.set(c.target.k, { text: c.char, font: c.to.font, unit: c.to.unit, width: c.to.width });
    }
  }
  if (from === segments.length) return { from: 0, changes: [], replaced: new Map() };
  return { from, changes, replaced };
}
