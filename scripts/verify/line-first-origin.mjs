// 4단계 B 기준 5(과제 12 수정 1 — 스펙 판정 문구 "줄 번호 + 글 + 첫 글자 원점"): 줄마다 첫 글자 원점. 원본은 이미 연 사실(doc.units — line-facts.mjs
// unitsOf), 저장본은 같은 엔진 읽기(openDocument → LineShelf 쪽 모형)로 한 번 더 연다. 줄 번호는 line-info 의 번호(쪽 모형의 줄 n)와 같다.
// 원점은 줄 단위의 첫 글자(kind "glyph")의 x·y(기본 사용자 공간) — 줄 지문(src/engine/line-print.ts)이 반올림하는 그 원점이다.
import { openDocument } from "../../src/engine/open.ts";
import { LineShelf } from "../../src/engine/line-shelf.ts";
import { nodeCMapLoader } from "./object-session.mjs";

/** 줄 단위 목록의 첫 글자 원점 [x, y](글자가 없으면 undefined) */
export const firstOf = (units) => {
  const g = (units ?? []).find((u) => u.kind === "glyph");
  return g === undefined ? undefined : [g.x, g.y];
};

/** 원본 쪽 index 의 줄마다 첫 글자 원점: Map(줄 번호 → [x, y]) — doc.units 에서 */
export function unitFirsts(doc, index) {
  const out = new Map();
  for (const [key, units] of doc.units) {
    const [page, line] = key.split(":").map(Number);
    const at = firstOf(units);
    if (page === index && at !== undefined) out.set(line, at);
  }
  return out;
}

/** 저장본 bytes 의 쪽들(0부터)에서 줄마다 첫 글자 원점: Map(쪽 → Map(줄 번호 → [x, y])). 모형이 없는 쪽은 빈 Map */
export async function savedFirsts(bytes, password, indices) {
  const doc = await openDocument(bytes.slice(), password ?? undefined);
  const lines = await new LineShelf(nodeCMapLoader).of("saved-firsts", doc);
  const out = new Map();
  for (const index of indices) {
    const model = (await lines.page(index)).model;
    const map = new Map();
    for (const l of model?.lines ?? []) {
      const g = l.units.find((u) => u.kind !== "gap");
      if (g !== undefined) map.set(l.n, [model.read.glyphs[g.k].x, model.read.glyphs[g.k].y]);
    }
    out.set(index, map);
  }
  return out;
}
