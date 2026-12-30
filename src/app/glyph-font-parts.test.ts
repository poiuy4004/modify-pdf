// 4단계 C 과제 10: 글꼴 흐름 묶음(glyph-font-parts.ts) — 엔진 다시 등록의 바이트 출처, 놓기·문서 바뀜 잇기, 원본 바이트·암호.
import { test } from "./test-support/timed-test.ts";
import assert from "node:assert/strict";
import { createDocState, type DocState } from "../core/doc-state.ts";
import type { GlyphFontKey } from "../core/glyph-font-key.ts";
import { commit, createHistory, type History } from "../core/history.ts";
import type { FaceInfo } from "../judge/font-inspect.ts";
import { createGlyphFontParts, glyphFontSource } from "./glyph-font-parts.ts";
import { createGlyphFontStore } from "./glyph-font-store.ts";
import type { JudgeClient, JudgeLanes } from "./judge-client.ts";
import { face, fakeJudge, slot } from "./test-support/font-flow-fakes.ts";

const K = `user:${"a".repeat(64)}:0` as GlyphFontKey;
const FACE: FaceInfo = { index: 0, postscriptName: "A", fullName: "A", family: "A", subfamily: "", embed: "installable", variable: false, glyphs: 3 };
const S = createDocState({ id: "doc-1", name: "a.pdf", byteLength: 10, pageCount: 2 });

function fakeStore(h: History<DocState>) {
  const listeners = new Set<() => void>();
  let doc: { history: History<DocState>; sourceId: string } | null = { history: h, sourceId: "doc-1" };
  return {
    getState: () => ({ doc }) as never,
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    dispatch: () => {},
    set(next: History<DocState> | null, sourceId = "doc-1") {
      doc = next === null ? null : { history: next, sourceId };
      for (const l of [...listeners]) l();
    },
  };
}

function setup(o: { owned?: Parameters<typeof createGlyphFontParts>[0]["owned"] } = {}) {
  const store = fakeStore(createHistory(S));
  const forgotten: GlyphFontKey[][] = [];
  let disposed = 0;
  // 판정 워커 묶음: lane() 마다 따로 센다(줄 고르기·정책이 서로 다른 소유자인지 본다)
  const lanes: ReturnType<typeof fakeJudge>[] = [];
  const judgeLanes = (): JudgeLanes => ({
    lane: (): JudgeClient => {
      const j = fakeJudge({ 100: { "doc-1:3 0": "accept" } }, () => ({ faces: [face(0, "MyFont-Regular")] }));
      lanes.push(j);
      return j.client;
    },
    dispose: () => void disposed++,
  });
  const parts = createGlyphFontParts({
    store: store as never,
    engine: { lineFontSample: async (_id, _i, font) => ({ slot: slot(font.slice(font.indexOf(":") + 1), "MyFont-Regular"), names: ["3 0"], nonEmbeddedNames: [], identity: true, widths: [], unreadable: 0 }), forgetFonts: async (keys) => void forgotten.push([...keys]), passwordOf: (id) => (id === "doc-1" ? "pw" : undefined) },
    owned: o.owned ?? { bytes: () => null, ensure: async () => false, state: () => ({ status: "idle" }), subscribe: () => () => {} },
    reload: async (id) => (id === "doc-1" ? new Uint8Array([1, 2]).buffer : null),
    judgeLanes,
    local: { available: () => false, find: async () => ({ kind: "unsupported" }) },
    assets: { cMapUrl: "c/", standardFontDataUrl: "s/" },
  });
  return { store, parts, forgotten, disposed: () => disposed, lanes };
}

test("glyphFontSource: 보유 글꼴은 보유 창고에서(받은 것만), 사용자 글꼴은 사용자 창고에서", () => {
  const user = createGlyphFontStore();
  const owned = new Uint8Array([9]);
  user.put(K, new Uint8Array([1]), { face: FACE, name: "A" });
  const src = glyphFontSource({ bytes: (k) => (k === "sans-400" ? owned : null) }, user);
  assert.equal(src.bytes("owned:sans-400"), owned);
  assert.equal(src.bytes("owned:serif-400"), null);
  assert.deepEqual([...src.bytes(K)!], [1]);
  assert.equal(src.bytes(`user:${"b".repeat(64)}:0` as GlyphFontKey), null);
});

test("원본 바이트·암호: 화면이 쥔 파일을 다시 읽고 엔진이 기억한 암호를 함께", async () => {
  const { parts } = setup();
  assert.deepEqual(await parts.pdf("doc-1"), { bytes: new Uint8Array([1, 2]), password: "pw" });
  assert.equal(await parts.pdf("doc-9"), null);
});

test("이력이 바뀌어 아무도 가리키지 않으면 놓고 엔진에 잊게 한다", () => {
  const { store, parts, forgotten } = setup();
  parts.userFonts.put(K, new Uint8Array([1]), { face: FACE, name: "A" });
  store.set(commit(createHistory(S), S));
  assert.equal(parts.userFonts.bytes(K), null);
  assert.deepEqual(forgotten, [[K]]);
});

test("문서가 바뀌면 창고·기억을 비우고 판정 워커를 끝낸다. dispose 뒤에는 듣지 않는다", () => {
  const { store, parts, disposed } = setup();
  parts.memory.setVerdict("doc-1:3 0", K, "accept");
  parts.judge();
  store.set(createHistory(S), "doc-2");
  assert.equal(parts.memory.verdict("doc-1:3 0", K), undefined);
  assert.equal(disposed(), 1);
  parts.dispose();
  assert.equal(disposed(), 2);
  parts.memory.setVerdict("doc-1:3 0", K, "accept");
  store.set(createHistory(S), "doc-3");
  assert.equal(parts.memory.verdict("doc-1:3 0", K), "accept");
});

// ---- 과제 10 수정 1 I2: 흐름이 붙잡은 사용자 글꼴(pending)을 놓기·문서 바뀜에 잇는다 ----
const NEED = [{ slot: slot("3 0", "MyFont-Regular"), chars: ["가"] }];
const fontFile = (mark: number): File => new File([new Uint8Array([mark, 0, 0, 0])], "my.ttf");
const signal = new AbortController().signal;

test("붙잡은 글꼴은 이력이 바뀌어도 남고, clearPending 하면 놓고 엔진에 잊게 한다", async () => {
  const { store, parts, forgotten } = setup();
  const c = await parts.fontFlow.fromFile(fontFile(7), NEED, () => {}, signal);
  assert.ok(c !== null && c.key.startsWith("user:"));
  const k = c.key;
  assert.deepEqual([...parts.fontFlow.pending()], [k]);
  store.set(commit(createHistory(S), S));
  assert.ok(parts.userFonts.bytes(k) !== null, "extraKeep = pending");
  assert.deepEqual(forgotten, []);
  parts.fontFlow.clearPending();
  assert.equal(parts.userFonts.bytes(k), null, "pending 이 바뀌면(onPendingChange) 곧바로 다시 본다");
  assert.deepEqual(forgotten, [[k]]);
});

test("다른 글꼴을 새로 고르면 앞 글꼴을 이력 바뀜 없이 놓는다(onPendingChange)", async () => {
  const { parts, forgotten } = setup();
  const a = (await parts.fontFlow.fromFile(fontFile(7), NEED, () => {}, signal))!.key;
  const b = (await parts.fontFlow.fromFile(fontFile(8), NEED, () => {}, signal))!.key;
  assert.notEqual(a, b);
  assert.equal(parts.userFonts.bytes(a), null);
  assert.ok(parts.userFonts.bytes(b) !== null);
  assert.deepEqual(forgotten, [[a]]);
});

test("문서가 바뀌면 붙잡은 글꼴도 비운다(pending 빈 집합)", async () => {
  const { store, parts } = setup();
  await parts.fontFlow.fromFile(fontFile(7), NEED, () => {}, signal);
  store.set(createHistory(S), "doc-2");
  assert.equal(parts.fontFlow.pending().size, 0);
  assert.deepEqual(parts.userFonts.keys(), []);
});

// ---- 4단계 C 최종 수정 2(검토 Minor 2): 줄 고르기와 [모두 바꾸기] 정책은 한 워커 묶음의 서로 다른 소유자 ----
test("줄 고르기(judge)와 [모두 바꾸기] 정책은 같은 묶음에서 서로 다른 소유자를 쓴다 — 겹쳐도 서로 끊지 않는다", async () => {
  const owned = { bytes: (k: string) => (k === "sans-400" ? new Uint8Array([100]) : null), ensure: async () => false, state: () => ({ status: "ready" as const }), subscribe: () => () => {} };
  const { parts, lanes } = setup({ owned });
  const line = parts.judge();
  assert.equal(parts.judge(), line, "줄 고르기는 늘 같은 소유자");
  const c = await parts.fontFlow.replacePolicy(false).choose([{ slot: slot("3 0", "NotoSansKR-Regular"), chars: ["가"] }], signal);
  assert.equal(c?.key, "owned:sans-400");
  assert.equal(lanes.length, 2, "소유자 둘");
  assert.equal(lanes[0]!.client, line);
  assert.equal(lanes[0]!.calls.judge.length, 0, "정책은 줄 고르기의 소유자로 판정하지 않는다");
  assert.equal(lanes[1]!.calls.judge.length, 1);
});
