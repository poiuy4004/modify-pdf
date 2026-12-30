import { test } from "node:test";
import assert from "node:assert/strict";
import { cmapCodeCount } from "./sfnt-cmap-bound.ts";
import type { SfntDirectory } from "./sfnt-directory.ts";
import { cmapTable, groupSubtable } from "../engine/test-support/font-edits.ts";

/** cmap 표 하나만 든 가짜 파일과 디렉터리(표는 자리 0) */
function count(cmap: Uint8Array, length = cmap.length): number | null {
  const dir: SfntDirectory = { version: 0x00010000, tables: new Map([["cmap", { offset: 0, length }]]) };
  return cmapCodeCount(cmap, dir);
}
function sub(format: number, fill: (v: DataView) => void, size: number): Uint8Array {
  const b = new Uint8Array(size);
  const v = new DataView(b.buffer);
  v.setUint16(0, format);
  fill(v);
  return b;
}

test("형식 12·13: 겹친 그룹은 겹친 만큼 모두 세고, 뒤집힌 그룹(끝 < 시작)도 하나로 센다(fontkit 이 그룹 수만큼 푼다)", () => {
  const g12 = groupSubtable(12, [[0, 999, 1], [500, 1499, 1], [10, 5, 3]]);
  assert.equal(count(cmapTable([g12], [[3, 10, 0]])), 1000 + 1000 + 1);
  const g13 = groupSubtable(13, [[0x4e00, 0x4e00 + 65534, 5]]);
  assert.equal(count(cmapTable([g13], [[3, 10, 0]])), 65535);
});

test("형식 6·10·0, 같은 자리를 가리키는 기록 둘은 한 번만 센다", () => {
  const f6 = sub(6, (v) => v.setUint16(8, 300), 10 + 600);
  const f10 = sub(10, (v) => v.setUint32(16, 70_000), 20);
  const f0 = sub(0, () => undefined, 262);
  assert.equal(count(cmapTable([f6, f10, f0], [[0, 3, 0], [3, 1, 0], [3, 10, 1], [1, 0, 2]])), 300 + 70_000 + 256);
});

test("부분 표가 cmap 밖이거나 그룹 수가 표 밖이면 null", () => {
  const g = groupSubtable(12, [[0, 9, 1]]);
  const t = cmapTable([g], [[3, 10, 0]]);
  assert.equal(count(t, t.length - 4), null); // 그룹이 표 길이 밖
  const out = t.slice();
  new DataView(out.buffer).setUint32(8, 10_000); // 부분 표 자리가 표 밖
  assert.equal(count(out), null);
  const many = t.slice();
  new DataView(many.buffer).setUint32(12 + 12, 0xffffffff);
  assert.equal(count(many), null);
});
