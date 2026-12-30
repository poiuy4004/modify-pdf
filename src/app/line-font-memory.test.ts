// 4단계 C 과제 10: 글꼴 흐름의 세션 기억(D4·D19·D21) — 조각 판정 입력, (조각, 글꼴) 판정, 조각마다 고른 글꼴.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { GlyphFontKey, LineFontChoice } from "../core/glyph-font-key.ts";
import { createLineFontMemory } from "./line-font-memory.ts";

const K = `user:${"a".repeat(64)}:0` as GlyphFontKey;
const O = "owned:sans-400" as GlyphFontKey;
const C: LineFontChoice = { key: K, tag: "imported", name: "A" };

test("판정은 (조각, 글꼴) 열쇠로, 고른 글꼴은 조각마다. 바이트를 놓으면 그 열쇠를 고른 기억만 지우고 판정은 남긴다", () => {
  const m = createLineFontMemory();
  m.setVerdict("s:1 0", K, "accept");
  m.setVerdict("s:1 0", O, "reject");
  m.setChoice("s:1 0", C);
  m.setChoice("s:2 0", { key: O, tag: "imported", name: "본고딕 보통" });
  assert.equal(m.verdict("s:1 0", K), "accept");
  assert.equal(m.verdict("s:2 0", K), undefined);
  m.forgetChoices([K]);
  assert.equal(m.choice("s:1 0"), undefined);
  assert.equal(m.choice("s:2 0")?.key, O);
  assert.equal(m.verdict("s:1 0", K), "accept", "판정 기억은 남는다(D21)");
});

test("판정 입력은 조각마다 한 번 두고, clear 는 모두 비운다", () => {
  const m = createLineFontMemory();
  const sample = { ok: false as const, why: "x" };
  m.setSample("s:1 0", sample);
  assert.equal(m.sample("s:1 0"), sample);
  m.setVerdict("s:1 0", K, "unknown");
  m.setChoice("s:1 0", C);
  m.clear();
  assert.equal(m.sample("s:1 0"), undefined);
  assert.equal(m.verdict("s:1 0", K), undefined);
  assert.equal(m.choice("s:1 0"), undefined);
});
