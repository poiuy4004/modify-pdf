// 겹쳐 찍은 글자 찾기(line-overprint.ts)의 빠른 격자가 옛 구현(test-support/overprint-reference.ts)과 같은 줄 집합을 내는가 — 5단계 A 과제 11.
// 겹쳐 찍기의 뜻(문턱·방향·뺄 글자)은 line-group-edge.test.ts 가 실제 문서로 지킨다. 여기서는 정해진 씨앗의 무작위 쪽 수백 개로 두 구현을 견준다:
// 등급이 다른 em(같은 글), 문턱 가까운 어긋남, 음수 자리, 뺄 글자(공백·대응표 없음·전진 0·폭 0), 그리고 후보 상한(OVERPRINT_PROBE_LIMIT)에
// 닿는 빽빽한 묶음(같은 자리·같은 글·방향만 다름 — 겹침이 아니라 상한에 닿아야 겹침으로 본다. 상한에서 고르는 짝은 훑는 차례가 정한다).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Glyph } from "./line-glyphs.ts";
import { OVERPRINT_PROBE_LIMIT } from "./line-limits.ts";
import { overprintLines } from "./line-overprint.ts";
import { referenceOverprintLines } from "./test-support/overprint-reference.ts";

/** 정해진 씨앗의 0 이상 1 미만 수열(선형 합동) */
function random(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
}

interface Spec { readonly text: string | null; readonly x: number; readonly y: number; readonly em: number; readonly dir: number; readonly width: number; readonly advance: number }

/** 견주기에 쓰는 필드만 채운 글자(emOf·advanceDir·inkWidth 가 읽는 것) */
const glyphOf = (k: number, s: Spec): Glyph =>
  ({ k, unit: 0, text: s.text, x: s.x, y: s.y, ax: Math.cos(s.dir) * s.advance, ay: Math.sin(s.dir) * s.advance, unitPt: 0.01, sizePt: s.em, font: { emScale: 1, width: () => s.width } }) as unknown as Glyph;

const TEXTS = ["A", "A", "B", "가", " ", "­", "", null] as const;
const EMS = [0.5, 3, 7.99, 8, 10, 12, 16, 33];

/** 쪽 하나: 흩어진 글자 + 겹쳐 찍은 사본(문턱 안·문턱 가까이) + 가끔 상한에 닿는 묶음 */
function page(rnd: () => number): { glyphs: Glyph[]; lineOf: number[] } {
  const specs: Spec[] = [];
  const n = 20 + Math.floor(rnd() * 300);
  for (let i = 0; i < n; i++) {
    const s: Spec = {
      text: TEXTS[Math.floor(rnd() * TEXTS.length)]!, x: (rnd() - 0.3) * 60, y: (rnd() - 0.3) * 60, em: EMS[Math.floor(rnd() * EMS.length)]!,
      dir: rnd() < 0.9 ? 0 : Math.PI / 2, width: rnd() < 0.05 ? 0 : 500, advance: rnd() < 0.05 ? 0 : 5,
    };
    specs.push(s);
    // 사본: 두 축 어긋남을 문턱(0.1 × 작은 em)의 0.5~1.5 배로 — 칸 경계를 넘나든다
    if (rnd() < 0.3) specs.push({ ...s, x: s.x + (rnd() - 0.5) * 0.3 * s.em, y: s.y + (rnd() - 0.5) * 0.3 * s.em, em: rnd() < 0.5 ? s.em : s.em * (0.6 + rnd()) });
  }
  if (rnd() < 0.2) {
    const x = rnd() * 40, y = rnd() * 40, count = OVERPRINT_PROBE_LIMIT + 2 + Math.floor(rnd() * 20);
    // 이웃 칸들에 흩고(em 10 의 칸 1.6pt) 등급 둘(em 10·17)을 섞는다 — 상한에서 고르는 후보가 훑는 차례(등급·dx·dy)에 달리게
    for (let i = 0; i < count; i++) {
      specs.push({ text: "C", x: x + (rnd() - 0.5) * 4, y: y + (rnd() - 0.5) * 4, em: rnd() < 0.5 ? 10 : 17, dir: (i * 2 * Math.PI) / count, width: 500, advance: 5 });
    }
  }
  const order = specs.map((s, i) => ({ s, r: rnd(), i })).sort((a, b) => a.r - b.r || a.i - b.i);
  const glyphs = order.map(({ s }, k) => glyphOf(k, s));
  return { glyphs, lineOf: glyphs.map(() => Math.floor(rnd() * 400)) };
}

const sorted = (s: Set<number>): number[] => [...s].sort((a, b) => a - b);

test("무작위 쪽 400개에서 옛 구현과 같은 줄 집합(후보 상한에 닿는 묶음 포함)", () => {
  const rnd = random(20261227);
  let marked = 0, dense = 0;
  for (let i = 0; i < 400; i++) {
    const { glyphs, lineOf } = page(rnd);
    const want = referenceOverprintLines(glyphs, lineOf);
    assert.deepEqual(sorted(overprintLines(glyphs, lineOf)), sorted(want), `쪽 ${i}`);
    if (want.size > 0) marked++;
    if (glyphs.some((g) => g.text === "C")) dense++;
  }
  // 견주기가 헛돌지 않았는가: 겹침이 있는 쪽과 상한 묶음이 있는 쪽이 넉넉히 나왔다
  assert.ok(marked > 300 && dense > 40, `${marked}/${dense}`);
});

test("상한에 닿는 묶음: 방향만 다른 같은 글자는 상한을 넘으면 겹침으로 보고, 상한 안이면 아니다", () => {
  const cluster = (count: number) => Array.from({ length: count }, (_, k) => glyphOf(k, { text: "C", x: 0, y: 0, em: 10, dir: (k * 2 * Math.PI) / count, width: 500, advance: 5 }));
  const over = cluster(OVERPRINT_PROBE_LIMIT + 2), under = cluster(OVERPRINT_PROBE_LIMIT);
  assert.deepEqual(sorted(overprintLines(over, over.map((_, k) => k))), sorted(referenceOverprintLines(over, over.map((_, k) => k))));
  assert.ok(overprintLines(over, over.map((_, k) => k)).size > 0);
  assert.equal(overprintLines(under, under.map((_, k) => k)).size, 0);
});
