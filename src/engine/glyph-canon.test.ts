import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as fontkit from "@cantoo/fontkit";
import type { Font as FontkitFont } from "@cantoo/fontkit";
import type { FontKey } from "../core/objects.ts";
import { canonicalize } from "./glyph-canon.ts";
import { fontBytes } from "./test-support/fonts.ts";
import { cmapTable, groupSubtable, withCmap } from "./test-support/font-edits.ts";

const open = (b: Uint8Array): FontkitFont => fontkit.create(b) as FontkitFont;
const digest = (canon: ReadonlyMap<number, readonly number[]>): string => createHash("sha256").update(JSON.stringify([...canon])).digest("hex").slice(0, 32);
const cached = (f: FontkitFont): number[] => Object.keys((f as unknown as { _glyphs: object })._glyphs).map(Number);

// 4단계 C 과제 5 수정 1 앞의 구현(pick 이 그룹마다 O(n²))으로 잰 값 — 선형으로 바꾼 뒤에도 보유 글꼴의 결과가 같아야 한다
const BEFORE: Readonly<Record<FontKey, readonly [number, string, string]>> = {
  "sans-400": [22452, "e30eede2fbe24836193b11c212433e12", "2eb468a90f27138406989b0f6787d9ca"],
  "sans-700": [22452, "e30eede2fbe24836193b11c212433e12", "2eb468a90f27138406989b0f6787d9ca"],
  "serif-400": [22409, "7a9959d28211f98fbb02c41c966ea63c", "0c0d52071c2e2c57d4281c52582a6116"],
  "serif-700": [22409, "7a9959d28211f98fbb02c41c966ea63c", "0c0d52071c2e2c57d4281c52582a6116"],
  "pen-400": [11743, "ba48962b12ccc0d84036a2711195932e", "ba48962b12ccc0d84036a2711195932e"],
};

test("보유 글꼴 다섯: 글자열 표가 고치기 전과 같다(합자 있음·없음 모두)", () => {
  for (const [key, [size, shaped, plain]] of Object.entries(BEFORE) as [FontKey, readonly [number, string, string]][]) {
    const a = canonicalize(open(fontBytes(key)));
    assert.equal(a.size, size, key);
    assert.equal(digest(a), shaped, key);
    assert.equal(digest(canonicalize(open(fontBytes(key)), false)), plain, key);
  }
});

test("C1: 형식 13 그룹 하나가 65,535자를 글리프 하나에 몰아도 선형 시간(넉넉히 3초 안)에 끝난다", { timeout: 15_000 }, () => {
  const cmap = cmapTable([groupSubtable(13, [[0x4e00, 0x4e00 + 65534, 5]])], [[3, 10, 0]]);
  const f = open(withCmap(fontBytes("pen-400"), cmap));
  const t0 = performance.now();
  const canon = canonicalize(f, false);
  const ms = performance.now() - t0;
  assert.ok(ms < 3000, `${ms}ms`);
  assert.equal(canon.size, 2); // .notdef + 글리프 5
  assert.equal(canon.get(5)!.length, 1);
});

test("C2: cmap 이 글리프 수 밖의 번호를 내면 없는 글자로 버린다 — 글리프 객체·글자열 표는 numGlyphs 안", () => {
  const src = fontBytes("pen-400");
  const n = open(src).numGlyphs;
  const cmap = cmapTable([groupSubtable(12, [[0x41, 0x5a, 3], [0x10000, 0x10000 + 49_999, n - 10]])], [[3, 10, 0]]);
  const f = open(withCmap(src, cmap));
  const canon = canonicalize(f, false);
  assert.ok([...canon.keys()].every((id) => Number.isInteger(id) && id >= 0 && id < n));
  assert.equal(canon.size, 1 + 26 + 10); // .notdef + A~Z + 범위 안에 든 마지막 10개
  assert.ok(cached(f).every((id) => id < n), "범위 밖 글리프 객체가 캐시에 남지 않는다");
  assert.ok(cached(f).length <= n);
});

test("N1: 촘촘한 범위 안 앞부분 + 범위 밖 번호 24만 개도 짧은 시간(넉넉히 2초 안)에 끝나고 글리프 객체는 numGlyphs 안", { timeout: 15_000 }, () => {
  const src = fontBytes("pen-400");
  const n = open(src).numGlyphs;
  const groups: [number, number, number][] = [[0x10000, 0x10000 + n - 2, 1]]; // 글리프 1..n-1 을 빈틈없이
  for (let i = 0; i < 4; i++) groups.push([0x20000 + i * 60_000, 0x20000 + i * 60_000 + 59_999, n + i * 60_000]);
  const f = open(withCmap(src, cmapTable([groupSubtable(12, groups)], [[3, 10, 0]])));
  const t0 = performance.now();
  const canon = canonicalize(f, false);
  const ms = performance.now() - t0;
  assert.ok(ms < 2000, `${ms}ms`);
  assert.equal(canon.size, n); // .notdef + 글리프 1..n-1
  assert.ok(cached(f).every((id) => Number.isInteger(id) && id >= 0 && id < n));
  assert.ok(cached(f).length <= n);
});
