import { test } from "node:test";
import assert from "node:assert/strict";
import { ownedKey, type GlyphFontKey } from "../core/glyph-font-key.ts";
import type { LineJudgement, LinePageInfo } from "../core/line-info.ts";
import type { DocState } from "../core/doc-state.ts";
import { createEngineClient, type EngineClient } from "../engine/client.ts";
import { EngineError } from "../engine/errors.ts";
import { referencedFontKeys } from "../engine/font-requests.ts";
import { EMPTY_ASSETS, type EngineRequest, type EngineResponse } from "../engine/protocol.ts";
import { FakeTransport, OPEN_RESULT, STATE, okBuild, tick } from "../engine/test-support/fake-transport.ts";
import { MissingAssetError } from "./engine-payload.ts";
import { withFontRetry, type FontBytesSource } from "./glyph-font-registry-client.ts";

const K = ownedKey("pen-400");
const K2 = ownedKey("sans-400");
const BYTES = new Uint8Array([1, 2, 3, 4]);
const FONT = { key: K, tag: "fallback" as const, name: "나눔손글씨 펜" };
const EDIT = { line: 0, print: "a", text: "b", font: FONT };

/** 가짜 엔진: 워커마다 등록소(known)가 비어 있고, 요청이 가리키는 열쇠(세션과 같은 referencedFontKeys)가 없으면 font-unknown 으로 답한다 */
class RegistryEngine extends FakeTransport {
  readonly known = new Set<GlyphFontKey>();
  /** font-register 를 받았을 때(답하기 전에) 부른다 — 다시 등록 중의 취소를 흉내 */
  onRegister: (() => void) | null = null;
  private readonly cap: number;
  constructor(forgetful: boolean, cap = 16) {
    super();
    this.cap = cap;
    this.onPost = (req) => {
      if (req.type === "font-register") this.onRegister?.();
      setImmediate(() => this.reply(this.answer(req, forgetful)));
    };
  }
  private answer(req: EngineRequest, forgetful: boolean): EngineResponse {
    const id = req.id;
    if (req.type === "open") return { id, ok: true, type: "open", result: OPEN_RESULT };
    if (req.type === "font-register") {
      if (req.fonts.length > this.cap) return { id, ok: false, error: { code: "font-limit", message: "많음", fonts: req.fonts.map((f) => f.key) } };
      if (!forgetful) for (const f of req.fonts) this.known.add(f.key);
      return { id, ok: true, type: "font-register" };
    }
    if (req.type === "font-forget") return { id, ok: true, type: "font-forget" };
    const missing = referencedFontKeys(req).filter((k) => !this.known.has(k));
    const held = referencedFontKeys(req).filter((k) => this.known.has(k));
    if (missing.length > 0) return { id, ok: false, error: { code: "font-unknown", message: "모름", fonts: missing, ...(held.length > 0 ? { held } : {}) } };
    switch (req.type) {
      case "build": return okBuild(id);
      case "preview": return { id, ok: true, type: "preview", result: { bytes: new ArrayBuffer(1), fallbackChars: 0, missingChars: 0 } };
      case "line-info": return { id, ok: true, type: "line-info", result: {} as LinePageInfo };
      case "line-judge": return { id, ok: true, type: "line-judge", result: {} as LineJudgement };
      case "line-replace": return { id, ok: true, type: "line-replace", result: { places: [], changes: null, block: null, truncated: false } };
      default: return { id, ok: false, error: { code: "internal", message: req.type } };
    }
  }
}

interface Rig { client: EngineClient; engines: RegistryEngine[]; respawns: { n: number } }
function rig(source: FontBytesSource = { bytes: (k) => (k === K || k === K2 ? BYTES : null) }, forgetful = false, cap = 16): Rig {
  const engines: RegistryEngine[] = [];
  const client = createEngineClient(
    () => {
      const t = new RegistryEngine(forgetful, cap);
      engines.push(t);
      return t;
    },
    async () => new Uint8Array(10).buffer as ArrayBuffer,
    { wrapSend: (send, register) => withFontRetry(send, register, source) },
  );
  const respawns = { n: 0 };
  client.onRespawn(() => respawns.n++);
  return { client, engines, respawns };
}
async function opened(r: Rig): Promise<void> {
  await r.client.open("s1", new Uint8Array(10).buffer as ArrayBuffer);
}
const types = (t: FakeTransport): string[] => t.types();

test("모르는 열쇠(k) → 등록 한 번 → 같은 요청 다시 → 성공. 등록 바이트는 복사로 보낸다(transfer 없음)", async () => {
  const r = rig();
  await opened(r);
  await r.client.lineInfo("s1", 0, 0, [EDIT]);
  const t = r.engines[0]!;
  assert.deepEqual(types(t), ["open", "line-info", "font-register", "line-info"]);
  const reg = t.posted[2] as Extract<EngineRequest, { type: "font-register" }>;
  assert.deepEqual(reg.fonts.map((f) => f.key), [K]);
  assert.equal(reg.fonts[0]!.bytes, BYTES);
  assert.deepEqual(t.transfers[2], []);
  await r.client.lineJudge("s1", 0, EDIT, []); // 이제 알려진 열쇠 — 다시 등록하지 않는다
  assert.deepEqual(types(t).slice(4), ["line-judge"]);
});

test("다시 보낸 요청도 font-unknown 이면 그 오류를 던진다(등록은 한 번뿐 — 무한 되풀이 없음)", async () => {
  const r = rig(undefined, true);
  await opened(r);
  await assert.rejects(r.client.lineInfo("s1", 0, 0, [EDIT]), (e: unknown) => e instanceof EngineError && e.code === "font-unknown" && e.fonts?.[0] === K);
  assert.deepEqual(types(r.engines[0]!), ["open", "line-info", "font-register", "line-info"]);
});

test("바이트가 없으면(source.bytes null) MissingAssetError, 등록을 보내지 않는다", async () => {
  const r = rig({ bytes: () => null });
  await opened(r);
  await assert.rejects(r.client.lineInfo("s1", 0, 0, [EDIT]), MissingAssetError);
  assert.deepEqual(types(r.engines[0]!), ["open", "line-info"]);
});

test("font-unknown 이 아닌 오류는 감싸기가 건드리지 않는다", async () => {
  const calls: number[] = [];
  const send = withFontRetry(async (q: number) => {
    calls.push(q);
    throw new EngineError("internal", "x");
  }, async () => assert.fail("등록하면 안 된다"), { bytes: () => BYTES });
  await assert.rejects(send(7), (e: unknown) => e instanceof EngineError && e.code === "internal");
  assert.deepEqual(calls, [7]);
});

const withEdit: DocState = { ...STATE, lineEdits: { [STATE.order[0]!]: [EDIT] } } as unknown as DocState;
const REQUESTS: Record<string, (c: EngineClient) => Promise<unknown>> = {
  "line-info": (c) => c.lineInfo("s1", 0, 0, [EDIT]),
  preview: (c) => c.preview(withEdit, EMPTY_ASSETS),
  build: (c) => c.build(withEdit, undefined, EMPTY_ASSETS),
  "line-replace": (c) => c.lineReplace({ sourceId: "s1", index: 0, rotation: 0, query: "a", replacement: "b", edits: [EDIT], judge: true }),
};

for (const [type, call] of Object.entries(REQUESTS)) {
  test(`워커가 다시 뜬 뒤(등록소 비움) ${type} 가 한 번 다시 등록하고 성공한다 — 감싸기가 엔진 클라이언트 한 곳에 있다`, async () => {
    const r = rig();
    await opened(r);
    await r.client.registerFonts([{ key: K, bytes: BYTES }]);
    r.engines[0]!.crash();
    await tick();
    await call(r.client);
    assert.equal(r.respawns.n, 1);
    assert.equal(r.engines.length, 2);
    assert.deepEqual(types(r.engines[1]!), ["open", type, "font-register", type]);
  });
}

test("forgetFonts: 워커가 없으면 보내지 않고, 있으면 font-forget 을 보낸다", async () => {
  const r = rig();
  await r.client.forgetFonts([K]);
  assert.equal(r.engines.length, 0);
  await opened(r);
  await r.client.forgetFonts([K]);
  assert.deepEqual(types(r.engines[0]!), ["open", "font-forget"]);
});

test("다시 보내기 전에 신호가 끊기면 다시 보내지 않고 cancelled", async () => {
  const ac = new AbortController();
  const r = rig({ bytes: () => (ac.abort(), BYTES) });
  await opened(r);
  await assert.rejects(r.client.lineInfo("s1", 0, 0, [EDIT], ac.signal), (e: unknown) => e instanceof EngineError && e.code === "cancelled");
  assert.deepEqual(types(r.engines[0]!), ["open", "line-info", "font-register"]);
});

const EDIT2 = { ...EDIT, line: 1, font: { ...FONT, key: K2 } };

test("I1: 모르는 열쇠 둘을 가리키는 build 는 워커가 다시 뜬 뒤 묶음 등록 한 번 → 한 번 다시 보내 성공한다", async () => {
  const r = rig();
  await opened(r);
  r.engines[0]!.crash();
  await tick();
  const state = { ...STATE, lineEdits: { [STATE.order[0]!]: [EDIT, EDIT2] } } as unknown as DocState;
  await r.client.build(state, undefined, EMPTY_ASSETS);
  const t = r.engines[1]!;
  assert.deepEqual(types(t), ["open", "build", "font-register", "build"]);
  const reg = t.posted[2] as Extract<EngineRequest, { type: "font-register" }>;
  assert.deepEqual(reg.fonts.map((f) => f.key), [K, K2]);
});

test("I1: 묶음이 상한을 넘으면 font-limit 그대로(다시 보내지 않는다)", async () => {
  const r = rig(undefined, false, 1);
  await opened(r);
  await assert.rejects(r.client.lineInfo("s1", 0, 0, [EDIT, EDIT2]), (e: unknown) => e instanceof EngineError && e.code === "font-limit");
  assert.deepEqual(types(r.engines[0]!), ["open", "line-info", "font-register"]);
});

test("I2: 다시 등록하는 사이에 cancelBuild 하면 build 를 다시 보내지 않고 cancelled", async () => {
  const r = rig();
  await opened(r);
  r.engines[0]!.onRegister = () => r.client.cancelBuild();
  await assert.rejects(r.client.build(withEdit, undefined, EMPTY_ASSETS), (e: unknown) => e instanceof EngineError && e.code === "cancelled");
  await tick();
  assert.deepEqual(types(r.engines.at(-1)!).filter((x) => x === "build").length, 1);
  assert.deepEqual(r.engines.flatMap((t) => types(t)).filter((x) => x === "build"), ["build"]);
});

test("N2: 다시 등록 묶음은 다시 보낼 요청의 이미 등록된 열쇠(held)를 keep 으로 함께 싣는다", async () => {
  const r = rig();
  await opened(r);
  await r.client.registerFonts([{ key: K, bytes: BYTES }]);
  await r.client.lineInfo("s1", 0, 0, [EDIT, EDIT2]);
  const t = r.engines[0]!;
  assert.deepEqual(types(t), ["open", "font-register", "line-info", "font-register", "line-info"]);
  const reg = t.posted[3] as Extract<EngineRequest, { type: "font-register" }>;
  assert.deepEqual(reg.fonts.map((f) => f.key), [K2]);
  assert.deepEqual(reg.keep, [K]);
  assert.equal((t.posted[1] as Extract<EngineRequest, { type: "font-register" }>).keep, undefined); // 직접 등록에는 keep 이 없다
});

test("N2: held 에서 겹침·모르는 열쇠와 겹친 것은 빼고 넘긴다", async () => {
  const got: unknown[] = [];
  let first = true;
  const send = withFontRetry(async () => {
    if (!first) return 1;
    first = false;
    throw new EngineError("font-unknown", "모름", { fonts: [K2], held: [K, K, K2] });
  }, async (fonts, keep) => void got.push([fonts.map((f) => f.key), keep]), { bytes: () => BYTES });
  assert.equal(await send(0), 1);
  assert.deepEqual(got, [[[K2], [K]]]);
});
