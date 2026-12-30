// 문단 입력 칸의 글꼴 고르기 잇기 시험(5단계 D 과제 14 — paragraph-font-draft.ts): 줄 입력 칸의 고르기(useLineFontChoice)가 읽는 초안 꼴로 옮긴다
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FontChoiceState } from "../app/line-font-flow.ts";
import type { LineFontChoice } from "../core/glyph-font-key.ts";
import type { GlyphNeed, LineInfo } from "../core/line-info.ts";
import type { ParagraphJudgement } from "../core/paragraph-info.ts";
import { chooserShown, fontNeeds } from "./line-font-view.ts";
import { fontDraftOf, fontPatchTo } from "./paragraph-font-draft.ts";
import { createParagraphSession } from "./paragraph-session.ts";

const LINE = { line: 3, print: "a".repeat(16), text: "가나" } as LineInfo;
const NEEDS: readonly GlyphNeed[] = [{ slot: { key: "a:1 0 R", baseName: "Batang", embedded: true, kind: "type0", serif: true, bold: null, judgeable: true }, chars: ["힣"] }];
const FONT = { key: "owned:sans-400", tag: "fallback", name: "대체" } as unknown as LineFontChoice;
const ASKING = { step: "ask" } as unknown as FontChoiceState;
const base = { page: "p1", line: LINE, text: "가나 힣", pending: false, settling: false };

test("없는 글자(glyph-missing + needs)면 고르기가 그 조각들을 읽는다 — 다른 거절·판정 없음에는 없다", () => {
  const missing: ParagraphJudgement = { ok: false, reason: "glyph-missing", char: "힣", needs: NEEDS };
  assert.deepEqual(fontNeeds(fontDraftOf({ ...base, judgement: missing })), NEEDS);
  assert.equal(fontNeeds(fontDraftOf({ ...base, judgement: { ok: false, reason: "grows" } })), null);
  assert.equal(fontNeeds(fontDraftOf({ ...base, judgement: null })), null);
});

test("판정 중이면 흐림(stale), 끝내는 중이면 settling — 고르기는 새 판정이 올 때까지 그대로 보인다", () => {
  const missing: ParagraphJudgement = { ok: false, reason: "glyph-missing", needs: NEEDS };
  assert.equal(fontDraftOf({ ...base, judgement: missing, pending: true }).stale, true);
  assert.equal(fontDraftOf({ ...base, judgement: missing, settling: true }).status, "settling");
  assert.equal(chooserShown(fontDraftOf({ ...base, judgement: { ok: false, reason: "grows" }, pending: true, font: FONT }), ASKING), "show");
});

test("고른 글꼴로 새 글자를 넣는 받아짐이면 보이고, 새 글자가 없는 받아짐이면 감춘다(줄 입력 칸과 같다)", () => {
  const ok = (added?: number): ParagraphJudgement => ({ ok: true, verdict: { lines: 2, grown: 0, overlap: false, ...(added === undefined ? {} : { added }) }, unchanged: false, flow: [], overlaps: [], box: [0, 0, 1, 1] });
  assert.equal(chooserShown(fontDraftOf({ ...base, judgement: ok(1), font: FONT }), ASKING), "show");
  assert.equal(chooserShown(fontDraftOf({ ...base, judgement: ok(), font: FONT }), ASKING), "hide");
  assert.equal(chooserShown(fontDraftOf({ ...base, judgement: ok() }), ASKING), "reset");
});

test("고르기가 담는 글꼴은 문단 세션의 font 로 간다(걷으면 지운다)", () => {
  const store = createParagraphSession();
  store.open({ page: "p1", chain: [3, 4], lines: [3, 4], text: "가나", taken: [], reopened: false });
  let touched = 0;
  const patch = fontPatchTo(store, () => touched++);
  patch.patch({ font: FONT, fontSlots: ["a:1 0 R"] });
  assert.equal(store.getState()?.font, FONT);
  assert.equal(touched, 1); // 끝내기가 남긴 낡은 거절(glyph-missing)을 걷는다(과제 14 검토 m1)
  patch.patch({ stale: true }); // 글꼴이 없는 고침은 건드리지 않는다
  assert.equal(store.getState()?.font, FONT);
  assert.equal(touched, 1);
  patch.patch({ font: undefined, fontSlots: undefined, stale: true });
  assert.equal(store.getState()?.font, undefined);
  assert.equal(touched, 2);
});
