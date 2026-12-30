// 균형 세기(content-balance.ts)의 시간과 결과 — 재검토 M2: 열린 것이 많아도 선형 시간이고, 닫는 목록은 고치기 전 구현(아래 참조 구현)과 같다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import { contentBalance, joinedBalance } from "./content-balance.ts";
import { fastest } from "../core/test-support/timing.ts";

const enc = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, "latin1"));

async function streamsOf(parts: readonly string[]) {
  const doc = await PDFDocument.create();
  return parts.map((p) => doc.context.flateStream(enc(p)));
}

test("M2: q n개 + /X BMC n개 + Q n개(n=70,000, 약 770KB) — 0.2초 목표, 시험 한도 1초", async () => {
  const n = 70_000;
  const streams = await streamsOf(["q ".repeat(n) + "/X BMC ".repeat(n) + "Q ".repeat(n)]);
  // 세 번 중 가장 빠른 값(과제 6 검토 M3 — 부하에 흔들리지 않게. 고치기 전의 제곱 시간 구현은 회차마다 수 초다)
  const { ms, out: bal } = fastest(() => contentBalance(streams), 3);
  assert.ok(bal !== null);
  assert.equal(bal.closing.length, n);
  assert.ok(bal.closing.every((op) => op === "EMC"));
  assert.ok(ms < 1000, `${ms.toFixed(0)}ms`);
});

// ── 참조 구현: 수정 2회차 전의 BalanceCounter(열린 것 한 줄 + 닫을 때 lastIndexOf·splice — 제곱 시간) ──
const OPENS = new Map([["q", "q"], ["BT", "BT"], ["BMC", "MC"], ["BDC", "MC"], ["BX", "BX"]]);
const CLOSES = new Map([["Q", "q"], ["ET", "BT"], ["EMC", "MC"], ["EX", "BX"]]);
const CLOSE_OP: Record<string, string> = { q: "Q", BT: "ET", MC: "EMC", BX: "EX" };

/** 공백 하나로 이은 낱말들의 닫는 목록과 짝 없는 Q 의 바이트 자리 */
function reference(words: readonly string[]): { closing: string[]; excessAt: number[] } {
  const open: string[] = [];
  const excessAt: number[] = [];
  let at = 0;
  for (const w of words) {
    const opened = OPENS.get(w);
    const closed = CLOSES.get(w);
    if (opened !== undefined) open.push(opened);
    else if (closed !== undefined) {
      const i = open.lastIndexOf(closed);
      if (i >= 0) open.splice(i, 1);
      else if (closed === "q") excessAt.push(at);
    }
    at += w.length + 1;
  }
  return { closing: open.map((k) => CLOSE_OP[k]!).reverse(), excessAt };
}

/** 결정적인 의사 난수(시험이 매번 같은 입력을 쓴다) */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const VOCAB = ["q", "Q", "BT", "ET", "/X BMC", "/P <<>> BDC", "EMC", "BX", "EX", "0 0 1 rg", "0 0 5 5 re f"];

test("M2: 무작위 내용 500가지 — 닫는 목록·짝 없는 Q 자리가 참조 구현(고치기 전)과 같다(하나씩·이어 붙여 셈 모두)", async () => {
  const rand = lcg(20261213);
  for (let round = 0; round < 500; round++) {
    const words: string[] = [];
    const count = 1 + Math.floor(rand() * 40);
    for (let i = 0; i < count; i++) words.push(...VOCAB[Math.floor(rand() * VOCAB.length)]!.split(" "));
    const want = reference(words);
    const text = words.join(" ");
    for (const bal of [contentBalance(await streamsOf([text])), joinedBalance(await streamsOf([text]))]) {
      assert.ok(bal !== null, text);
      assert.deepEqual(bal.closing, want.closing, text);
      assert.deepEqual([...(bal.excess.get(0)?.at ?? [])], want.excessAt, text);
    }
  }
});
