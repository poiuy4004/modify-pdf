// 같은 글꼴 판정의 단계별 구현(same-font.ts 가 차례대로 부른다).
import type { EmPath } from "../core/em-path.ts";
import { dropDegenerate, hasInk } from "../core/em-path.ts";
import { JUDGE_OUTLINE_TOL, JUDGE_WIDTH_TOL, OUTLINE_STOP, PERMILLE } from "../core/glyph-font-limits.ts";
import { buildFaceIndex, nearestGlyph, type Aborter } from "./face-index.ts";
import { emDistance } from "./outline-distance.ts";
import type { FontSample, JudgeFace, JudgeStep, SampleGlyph } from "./same-font.ts";

export interface JudgeStats {
  compared: number;
  missing: number;
  unreadable: number;
  rescued: number;
  widthMax: number;
  outlineMax: number;
}
export interface Pair {
  readonly width: number; // 조각 쪽 폭(1/1000em)
  readonly candWidth: number; // 후보 쪽 폭(1/1000em)
  readonly path: EmPath; // 조각 쪽 윤곽(퇴화 부분 경로 제거)
  readonly cand: EmPath | null; // 후보 윤곽(퇴화 부분 경로 제거), 읽지 못했으면 null
}
type Mapped = { readonly kind: "pair"; readonly pair: Pair } | { readonly kind: "unreadable" } | { readonly kind: "missing" };
type OnStep = (s: JudgeStep) => void;

// 글리프 폭을 1/1000em 으로 환산한다(단위 수가 정상이어야 한다 — judgeSameFont 가 먼저 확인).
export const permilleWidth = (face: JudgeFace, id: number): number => face.advance(id) * (PERMILLE / face.unitsPerEm);

const singleCodePoint = (t: string | null): number | null => {
  if (t === null) return null;
  const cps = [...t];
  return cps.length === 1 ? cps[0]!.codePointAt(0)! : null;
};

function mapGlyph(g: SampleGlyph, sample: FontSample, face: JudgeFace): Mapped {
  let id: number;
  const cp = singleCodePoint(g.text);
  if (cp !== null) {
    const cg = face.glyphForCodePoint(cp);
    if (!cg || cg.id === 0) return { kind: "missing" };
    id = cg.id;
  } else {
    const cid = g.cid ?? g.code;
    if (!sample.identity || !Number.isInteger(cid) || cid <= 0 || cid >= face.numGlyphs) return { kind: "unreadable" };
    // 잉크 없는 글자(공백류)는 CID 로 대응을 정할 근거가 없다 — 부분 글꼴은 CID 를 새로 매기고(pdf-lib), 구제도 잉크가 있어야 돈다(과제 11b).
    // 남는 한계: 번호를 새로 매긴 부분 글꼴에서 잉크 있는 text null 글자는 여전히 엉뚱한 글리프와 견줄 수 있다 — 거짓 reject 쪽(안전 쪽)이다.
    if (g.path === null || !hasInk(dropDegenerate(g.path))) return { kind: "unreadable" };
    id = cid;
  }
  // 폭 근거(유한한 수)나 윤곽이 없는 글자는 견줄 수 없다
  if (g.width === null || !Number.isFinite(g.width) || g.path === null) return { kind: "unreadable" };
  const raw = face.path(id);
  const pair: Pair = {
    width: g.width, candWidth: permilleWidth(face, id), path: dropDegenerate(g.path), cand: raw === null ? null : dropDegenerate(raw),
  };
  return { kind: "pair", pair };
}

// 단계 1 읽기: 글자마다 후보 글리프를 정한다. 취소되면 null.
export function mapAll(sample: FontSample, face: JudgeFace, stats: JudgeStats, onStep: OnStep, signal?: Aborter): Pair[] | null {
  const pairs: Pair[] = [];
  const total = sample.glyphs.length;
  onStep({ at: 1, done: 0, total });
  for (let i = 0; i < total; i++) {
    if (signal?.aborted) return null;
    const m = mapGlyph(sample.glyphs[i]!, sample, face);
    if (m.kind === "pair") pairs.push(m.pair);
    else if (m.kind === "unreadable") stats.unreadable++;
    else stats.missing++;
    onStep({ at: 1, done: i + 1, total });
  }
  stats.compared = pairs.length;
  return pairs;
}

export interface ToRescue {
  readonly pair: Pair;
  readonly widthFail: boolean;
  readonly d: number;
}
export interface Compared {
  widthFails: number;
  outlineFails: number;
  readonly toRescue: ToRescue[];
}

// 윤곽 거리: 양쪽 다 잉크 없음 0, 한쪽만 또는 후보를 읽지 못함 Infinity.
function outlineOf(p: Pair): number {
  const a = hasInk(p.path);
  if (p.cand === null) return Infinity;
  const b = hasInk(p.cand);
  if (!a && !b) return 0;
  return a && b ? emDistance(p.path, p.cand, OUTLINE_STOP) : Infinity;
}

// 단계 2 견주기. 폭 차가 수가 아니면(NaN) 어긋난 것으로 센다. 취소되면 null.
export function compareAll(pairs: readonly Pair[], stats: JudgeStats, onStep: OnStep, signal?: Aborter): Compared | null {
  const out: Compared = { widthFails: 0, outlineFails: 0, toRescue: [] };
  onStep({ at: 2, done: 0, total: pairs.length });
  for (let i = 0; i < pairs.length; i++) {
    if (signal?.aborted) return null;
    const p = pairs[i]!;
    const wd = Math.abs(p.width - p.candWidth);
    stats.widthMax = Math.max(stats.widthMax, Number.isFinite(wd) ? wd : Infinity);
    const widthFail = !(wd <= JUDGE_WIDTH_TOL);
    const d = outlineOf(p);
    if (d <= JUDGE_OUTLINE_TOL) {
      stats.outlineMax = Math.max(stats.outlineMax, d);
      if (widthFail) out.widthFails++;
    } else if (hasInk(p.path)) {
      out.toRescue.push({ pair: p, widthFail, d }); // 구제를 시도할 글자(조각 글자에 잉크가 있다)
    } else {
      if (widthFail) out.widthFails++;
      out.outlineFails++;
      stats.outlineMax = Math.max(stats.outlineMax, d);
    }
    onStep({ at: 2, done: i + 1, total: pairs.length });
  }
  return out;
}

// 단계 3 전체 견주기: 윤곽이 어긋난 글자만, 후보 전체 글리프에서 가장 가까운 것으로 구제한다. 취소되면 false.
export function rescueAll(
  c: Compared, face: JudgeFace, stats: JudgeStats, onStep: OnStep, signal?: Aborter,
): boolean {
  const list = c.toRescue;
  // 총량 = 색인으로 훑을 글리프 수 + 구제할 글자 수(색인 만들기가 대부분의 시간이다 — 과제 13). 값은 되돌아가지 않는다
  const scan = Math.max(0, face.numGlyphs - 1);
  const total = scan + list.length;
  onStep({ at: 3, done: 0, total });
  const index = buildFaceIndex(face, signal, (done) => onStep({ at: 3, done, total }));
  if (!index) return false;
  for (let i = 0; i < list.length; i++) {
    if (signal?.aborted) return false;
    const { pair: p, widthFail, d } = list[i]!;
    const hit = nearestGlyph(index, face, p.path, JUDGE_OUTLINE_TOL, signal);
    if (signal?.aborted) return false;
    if (hit && Math.abs(p.width - permilleWidth(face, hit.id)) <= JUDGE_WIDTH_TOL) {
      stats.rescued++; // 구제되면 폭·윤곽 모두 맞은 것으로 본다
      stats.outlineMax = Math.max(stats.outlineMax, hit.dist);
    } else {
      if (widthFail) c.widthFails++;
      c.outlineFails++;
      stats.outlineMax = Math.max(stats.outlineMax, d);
    }
    onStep({ at: 3, done: scan + i + 1, total });
  }
  return true;
}
