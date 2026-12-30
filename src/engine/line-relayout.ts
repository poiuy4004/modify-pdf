// 다시 놓기와 지우기(스펙 3.2·6.2 — 계획 과제 8, D16·D17): planLineEdit 가 다시 놓기가 필요하다고 본 줄을 맡는다.
// 차례: 앞쪽의 원점 유지 구간(머리)을 떼고 → 서식 섞임 → 꼬리(첫 다시 놓기 구간 ~ 줄 끝)를 편다 → 목표 자리(간격 규칙) → 배치 타당성 →
// 내용 차례로 걸으며 고칠 것을 모은다 → 꼬리·되돌림 범위의 명령 훑기 → 줄 끝 되돌리기 → 패치. 하나라도 안전하게 할 수 없으면 거절한다
// (틀리게 고치느니 거절). 바뀌지 않은 글자의 바이트는 다시 적지 않는다. 줄 밖 글자는 commitPlans 의 편집 뒤 확인(검사 3)이 본다.
import type { PageModel } from "./line-apply.ts";
import type { Line } from "./line-group.ts";
import type { Segment } from "./line-diff.ts";
import type { Encoded } from "./line-encode.ts";
import type { Patch } from "./line-patch.ts";
import type { LineTag } from "../core/line-edits.ts";
import { encodedKey, type LinePlan, type PlanResult, type Relayout, type Replacement } from "./line-plan.ts";
import { disjoint, keepPatchesAll } from "./line-keep.ts";
import { spacingRule } from "./line-spacing.ts";
import { tailOf, type Tail } from "./line-relayout-tail.ts";
import { place } from "./line-relayout-place.ts";
import { elemKey, walk, type Walk } from "./line-relayout-sim.ts";
import { restoreOf, scanTail } from "./line-relayout-restore.ts";
import { collect } from "./line-relayout-bytes.ts";
import { opPatches, type Keyed } from "./line-relayout-emit.ts";
import { movePatches } from "./line-relayout-moves.ts";
import { mixedState, saneLayout } from "./line-relayout-checks.ts";
import { headKeep, type Head } from "./line-relayout-head.ts";

/** 다시 놓기의 결과와 거절 세부(표본 대조용 — 부르는 쪽에는 bad-layout 하나로 간다): 갈래, tail-op 이면 ":걸린 연산자". 모듈 상태를 두지 않고 값으로 돌려준다 */
export interface Explained { readonly result: PlanResult; readonly why: string | null }
export type RelayoutWhy = "tail-op" | "layout" | "shape" | "bytes";
const bad = (why: RelayoutWhy, op?: string): Explained => ({ result: { ok: false, reason: "bad-layout" }, why: op === undefined ? why : `${why}:${op}` });
const plain = (result: PlanResult): Explained => ({ result, why: null });

/** 옮긴 범위의 새 글자들의 글(새 색인 차례 = 내용 차례): 살아남은 글자는 원래 글, 새 글자는 친 글 */
function movedTextOf(tail: Tail): (string | null)[] {
  const drawn = tail.elems.flatMap((e) => {
    const key = elemKey(e);
    return key !== null && e.kind !== "del" ? [{ key, text: e.kind === "keep" ? e.g.text : e.kind === "new" ? e.char : null }] : [];
  });
  drawn.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2] || a.key[3] - b.key[3]);
  return drawn.map((d) => d.text);
}

/** 갈래(스펙 3.2): 지운 수(가상의 공백 포함), 다시 놓기 구간에 넣는 글자가 있거나 그 뒤에 살아남은 줄 글자가 있으면 자리 달라짐 */
function tagsOf(segments: readonly Segment[], from: number, tail: Tail): { tags: LineTag[]; erased: number } {
  const erased = segments.reduce((t, s) => t + Math.max(0, s.del - s.ins.length), 0);
  const shifted = segments.slice(from).some((s) => s.ins.length > 0) || tail.elems.some((e) => e.kind === "keep");
  return { tags: [...(erased > 0 ? (["erased"] as const) : []), ...(shifted ? (["shifted"] as const) : [])], erased };
}

/** 꼬리 from 부터 다시 놓는 계획. 머리 패치가 꼬리와 같은 찍기 명령을 건드리면 "head" */
function attempt(model: PageModel, line: Line, segments: readonly Segment[], encoded: ReadonlyMap<string, Encoded | "gap">, head: Head): Explained | "head" {
  if (mixedState(model, line, segments, head.from, encoded)) return plain({ ok: false, reason: "mixed-state" });
  const tail = tailOf(model, line, segments, head.from, encoded);
  if (tail === null) return bad("shape");
  const gone = new Set<number>(), gapGone = new Set<number>();
  for (const s of segments.slice(head.from)) {
    for (const u of line.units.slice(s.at, s.at + s.del)) if (u.kind === "glyph") gone.add(u.k); else gapGone.add(u.before - 1);
  }
  const placed = place(model, line, tail, spacingRule(model, gone));
  if (!saneLayout(placed.ruled)) return bad("layout");
  const w = walk(model, line, tail, placed, gone, gapGone);
  if (typeof w === "string") return bad("tail-op", w);
  const restore = restoreOf(model, line, w);
  const startShow = Math.min(...tail.elems.flatMap((e) => (e.kind === "keep" || e.kind === "del" ? [e.g.show] : e.kind === "new" ? [e.site.at.show] : [])), model.read.glyphs[line.last]!.show);
  const stray = scanTail(model.content, model.read.shows[startShow]!.start, restore.end);
  if (stray !== null) return bad("tail-op", stray);
  const patches = tailPatches(model, line, tail, w, restore);
  if (patches === null) return bad("bytes");
  const touched = new Set(patches.shows);
  if (head.changes.some((c) => touched.has(c.target.show))) return "head";
  const keep = head.changes.length === 0 ? [] : keepPatchesAll(model, head.changes);
  if (keep === null) return "head";
  const all = [...keep, ...patches.list].sort((a, b) => a.start - b.start || a.end - b.end);
  if (!disjoint(all)) return bad("bytes");
  const delta = segments.slice(head.from).reduce((t, s, i) => t + s.ins.filter((_, j) => encoded.get(encodedKey(head.from + i, j)) !== "gap").length - line.units.slice(s.at, s.at + s.del).filter((u) => u.kind === "glyph").length, 0);
  const moved: readonly [number, number] = tail.firstK === null ? [line.last + 1, line.last] : [tail.firstK, line.last];
  const replaced = head.replaced as ReadonlyMap<number, Replacement>;
  const plan: LinePlan = { line: line.n, patches: all, ...tagsOf(segments, head.from, tail), moved, delta, replaced, movedText: movedTextOf(tail) };
  return plain({ ok: true, plan });
}

/** 꼬리의 모든 패치(찍기 명령·자리 명령), 자리 차례(같은 자리는 논리 차례) */
function tailPatches(model: PageModel, line: Line, tail: Tail, w: Walk, restore: ReturnType<typeof restoreOf>): { list: Patch[]; shows: number[] } | null {
  const ops = collect(model, line, tail, w, restore);
  if (ops === null) return null;
  const keyed: Keyed[] = [];
  for (const [s, op] of ops) {
    const out = opPatches(model.content, s, model.read.shows[s]!, op);
    if (out === null) return null;
    keyed.push(...out);
  }
  const fixes = [...w.moves.map((f) => [f, false] as const), ...(restore.move ? [[restore.move, false] as const] : []), ...(restore.before ? [[restore.before, true] as const] : [])];
  for (const [f, insertBefore] of fixes) {
    const out = movePatches(model.content, model.deps.rotate, f, insertBefore);
    if (out === null) return null;
    keyed.push(...out.map((patch) => ({ patch, key: [Infinity] })));
  }
  const cmp = (a: readonly number[], b: readonly number[]): number => {
    for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0) ? -1 : 1;
    return 0;
  };
  keyed.sort((a, b) => a.patch.start - b.patch.start || a.patch.end - b.patch.end || cmp(a.key, b.key));
  return { list: keyed.map((k) => k.patch), shows: [...ops.keys()] };
}

/** 다시 놓기와 거절 세부(진단·표본 대조용) */
export function relayoutExplained(...[model, line, segments, encoded]: Parameters<Relayout>): Explained {
  const head = headKeep(model, line, segments, encoded);
  const r = attempt(model, line, segments, encoded, head);
  if (r !== "head") return r;
  const all = attempt(model, line, segments, encoded, { from: 0, changes: [], replaced: new Map() });
  return all === "head" ? bad("bytes") : all;
}

/** 다시 놓기(과제 8 이 채운 기본 Relayout) */
export const relayoutLine: Relayout = (model, line, segments, encoded) => relayoutExplained(model, line, segments, encoded).result;
