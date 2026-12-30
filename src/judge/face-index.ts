// 후보 얼굴의 전체 글리프 상자 색인과 "가장 가까운 글리프 찾기"(R2 구제, 단계 3 "전체 견주기").
// 두 경로의 거리는 상자 네 변 차이의 최댓값보다 작을 수 없다 — 그 값으로 후보를 거르고, 거친 표본으로 한 번 더 거른 뒤 정밀하게 잰다.
import type { EmPath } from "../core/em-path.ts";
import { hasInk } from "../core/em-path.ts";
import {
  OUTLINE_CELL, OUTLINE_STEP, RESCUE_BOX_SLACK, RESCUE_BOX_STEP, RESCUE_COARSE_SLACK, RESCUE_COARSE_STEP, RESCUE_INDEX_REPORT,
} from "../core/glyph-font-limits.ts";
import { directedMax, emDistance, makeGrid, pathBox, samplePermille } from "./outline-distance.ts";

export interface FaceGlyphPaths {
  readonly numGlyphs: number;
  path(id: number): EmPath | null;
}
export interface BoxEntry {
  readonly id: number;
  readonly box: readonly [number, number, number, number];
}
export interface FaceIndex {
  readonly boxes: readonly BoxEntry[];
}
export interface Aborter {
  readonly aborted: boolean;
}

// 글리프 1..numGlyphs-1 가운데 윤곽이 있는 것의 상자를 모은다. 취소되면 null.
// onProgress(훑은 수, 훑을 수): RESCUE_INDEX_REPORT 개마다와 끝에서 — 큰 글꼴은 몇 초 걸려 진행률 바가 멈춰 보이지 않게(과제 13)
export function buildFaceIndex(face: FaceGlyphPaths, signal?: Aborter, onProgress?: (done: number, total: number) => void): FaceIndex | null {
  const boxes: BoxEntry[] = [];
  const total = Math.max(0, face.numGlyphs - 1);
  for (let id = 1; id < face.numGlyphs; id++) {
    if (signal?.aborted) return null;
    if (id % RESCUE_INDEX_REPORT === 0) onProgress?.(id - 1, total);
    const p = face.path(id);
    if (!p || !hasInk(p)) continue;
    const box = pathBox(p, RESCUE_BOX_STEP);
    if (box) boxes.push({ id, box });
  }
  onProgress?.(total, total);
  return { boxes };
}

export interface NearestHit {
  readonly id: number;
  readonly dist: number;
}

// pdfPath 에 가장 가까운 글리프(거리 ≤ cap ‰ 인 것 중 최소). 없으면 null. 취소되면 null.
export function nearestGlyph(
  index: FaceIndex, face: FaceGlyphPaths, pdfPath: EmPath, cap: number, signal?: Aborter,
): NearestHit | null {
  const ob = pathBox(pdfPath, RESCUE_BOX_STEP);
  if (!ob) return null;
  const cands: { id: number; diff: number }[] = [];
  for (const { id, box } of index.boxes) {
    const diff = Math.max(
      Math.abs(box[0] - ob[0]), Math.abs(box[1] - ob[1]), Math.abs(box[2] - ob[2]), Math.abs(box[3] - ob[3]),
    );
    if (diff <= cap + RESCUE_BOX_SLACK) cands.push({ id, diff });
  }
  cands.sort((a, b) => a.diff - b.diff);
  const fine = samplePermille(pdfPath, OUTLINE_STEP);
  if (!fine || fine.length === 0) return null;
  const grid = makeGrid(fine, OUTLINE_CELL);
  let best: NearestHit | null = null;
  for (const c of cands) {
    if (signal?.aborted) return null;
    const lim = best ? best.dist : cap;
    if (c.diff - RESCUE_BOX_SLACK > lim) break; // 차례대로라 뒤는 모두 더 멀다
    const gp = face.path(c.id);
    if (!gp) continue;
    const coarse = samplePermille(gp, RESCUE_COARSE_STEP);
    if (!coarse) continue;
    // 후보 → PDF 방향 거리의 하한이 이미 lim 을 넘으면 정밀하게 재지 않는다
    if (directedMax(coarse, grid, lim + RESCUE_COARSE_SLACK) - RESCUE_COARSE_SLACK > lim) continue;
    const d = emDistance(pdfPath, gp, lim);
    if (d <= lim && (!best || d < best.dist)) best = { id: c.id, dist: d };
  }
  return best;
}
