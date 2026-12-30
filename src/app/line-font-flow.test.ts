// 4단계 C 과제 10: 글꼴 고르는 흐름(D19·D16·D21·D23) — 기억 → 보유 후보 판정 → 묻기, 파일·이 PC 의 글꼴, 정책.
import { test } from "./test-support/timed-test.ts";
import assert from "node:assert/strict";
import { FONT_FILE_MAX_BYTES } from "../core/glyph-font-limits.ts";
import type { GlyphFontKey } from "../core/glyph-font-key.ts";
import type { GlyphNeed } from "../core/line-info.ts";
import type { InspectResult } from "../judge/judge-protocol.ts";
import { FONT_FILES } from "./font-manifest.ts";
import { createLineFontFlow, type FontChoiceState } from "./line-font-flow.ts";
import { face, fakeJudge, fakeOwned, flowDeps, PAGE, slot, STATE, type Verdicts } from "./test-support/font-flow-fakes.ts";

const S1 = slot("11 0", "ABCDEF+NotoSansKR-Regular");
const S2 = slot("12 0", "ABCDEF+NotoSansKR-Bold", { bold: true });
const need = (...slots: typeof S1[]): GlyphNeed[] => slots.map((s) => ({ slot: s, chars: ["가"] }));
const ONE_FACE: InspectResult = { faces: [face(0, "MyFont-Regular")] };
const file = (mark: number, size = 4): File => {
  const b = new Uint8Array(size);
  b[0] = mark;
  return new File([b], "my.ttf");
};
const SHA = async (mark: number, size = 4) => {
  const b = new Uint8Array(size);
  b[0] = mark;
  return Buffer.from(await crypto.subtle.digest("SHA-256", b)).toString("hex");
};

function setup(o: { verdicts?: Verdicts; inspect?: (b: Uint8Array) => InspectResult; loaded?: Parameters<typeof fakeOwned>[0]; ensureOk?: boolean } & Partial<Parameters<typeof flowDeps>[0]> = {}) {
  const j = fakeJudge(o.verdicts ?? {}, o.inspect ?? (() => ONE_FACE));
  const owned = fakeOwned(o.loaded ?? ["sans-400", "sans-700", "serif-400", "serif-700"], o.ensureOk);
  const f = flowDeps({ judge: j.client, owned: owned.store, ...(o.local ? { local: o.local } : {}), ...(o.available === undefined ? {} : { available: o.available }), ...(o.permission === undefined ? {} : { permission: o.permission }) });
  const states: FontChoiceState[] = [];
  return { ...f, j, owned, flow: createLineFontFlow(f.deps), states, onState: (s: FontChoiceState) => void states.push(s), signal: new AbortController().signal };
}
const lastState = (states: FontChoiceState[]) => states[states.length - 1]!;

test("① 기억이 있으면 판정 없이 그 선택", async () => {
  const t = setup();
  t.memory.setVerdict(S1.key, "owned:sans-400", "accept");
  t.memory.setChoice(S1.key, { key: "owned:sans-400", tag: "imported", name: "본고딕 보통" });
  const c = await t.flow.start(PAGE, need(S1), t.onState, t.signal);
  assert.deepEqual(c, { key: "owned:sans-400", tag: "imported", name: "본고딕 보통" });
  assert.equal(t.j.calls.judge.length, 0);
  assert.deepEqual(lastState(t.states), { step: "chosen", choice: c });
});

test("② 보유 후보가 이름으로 맞고 accept → imported, 기억에 남긴다. 판정 입력은 편집하는 쪽으로 조각마다 한 번", async () => {
  const t = setup({ verdicts: { 100: { [S1.key]: "accept" } } });
  const c = await t.flow.start(PAGE, need(S1), t.onState, t.signal);
  assert.deepEqual(c, { key: "owned:sans-400", tag: "imported", name: "본고딕 보통" });
  assert.deepEqual(t.memory.choice(S1.key), c);
  assert.deepEqual(t.engineCalls, [`${S1.key}@6`]);
  assert.ok(t.states.some((s) => s.step === "judging" && s.name === "본고딕 보통"));
  await t.flow.fromFile(file(7), need(S1), t.onState, t.signal);
  assert.deepEqual(t.engineCalls, [`${S1.key}@6`], "판정 입력은 기억에서");
  assert.equal(t.j.calls.sample.length, 1);
});

test("② reject·unknown 이면 다음 후보, 모두 아니면 ask(대체 = fallbackFor, 이 PC 의 글꼴 단추 여부)", async () => {
  const t = setup({ available: false });
  const c = await t.flow.start(PAGE, need(S2), t.onState, t.signal);
  assert.equal(c, null);
  assert.deepEqual(t.j.calls.judge.map((x) => x.mark), [101, 100], "굵기(bold)에 맞는 sans-700 먼저");
  assert.deepEqual(lastState(t.states), { step: "ask", fallback: { key: "owned:sans-700", name: "본고딕 굵게" }, localAvailable: false });
});

test("③ 보유 글꼴이 아직 없으면 판정 일의 받기 걸음(judging + fetch, 총량 = 글꼴 파일 크기), 받기가 취소되면 ask", async () => {
  const t = setup({ loaded: [], ensureOk: false });
  const c = await t.flow.start(PAGE, need(S1), t.onState, t.signal);
  assert.equal(c, null);
  assert.deepEqual(t.states[0], { step: "judging", at: 1, done: 0, total: 0, name: "본고딕 보통", unit: { at: 1, of: 2 }, fetch: { key: "sans-400", received: 0, total: FONT_FILES["sans-400"].bytes } });
  assert.equal(t.states.some((s) => s.step === "loading-owned"), false, "판정 길에서는 따로 받기 상태를 내지 않는다");
  assert.equal(lastState(t.states).step, "ask");
  assert.equal(t.j.calls.judge.length, 0);
});

test("④ 파일 거절 문구(살피기 거절·모든 얼굴 거절) — failed + 다시 시도는 ask 로", async () => {
  const cases: [InspectResult | "big", string][] = [
    ["big", "글꼴 파일이 너무 큽니다(64MB 까지)"],
    [{ refused: "format" }, "받는 형식은 .ttf·.otf·.ttc 입니다"],
    [{ refused: "broken" }, "글꼴 파일을 읽지 못했습니다"],
    [{ faces: [face(0, "A", { embed: "no-os2" })] }, "이 글꼴 파일에는 문서에 넣어도 되는지 표시가 없어 넣지 않습니다"],
    [{ faces: [face(0, "A", { embed: "restricted" }), face(1, "B", { embed: "no-subset" })] }, "이 글꼴은 문서에 넣는 것을 허락하지 않습니다"],
    [{ faces: [face(0, "A", { embed: "variable" })] }, "가변 글꼴은 넣을 수 없습니다"],
  ];
  for (const [r, text] of cases) {
    const t = setup({ inspect: () => (r === "big" ? ONE_FACE : r) });
    const c = await t.flow.fromFile(r === "big" ? file(1, FONT_FILE_MAX_BYTES + 1) : file(1), need(S1), t.onState, t.signal);
    assert.equal(c, null);
    const s = lastState(t.states);
    assert.ok(s.step === "failed" && s.text === text, `${JSON.stringify(s)} ≠ ${text}`);
    if (r === "big") assert.equal(t.j.calls.inspect, 0, "너무 크면 읽지 않는다");
    s.retry();
    assert.equal(lastState(t.states).step, "ask");
    assert.equal(t.userFonts.keys().length, 0);
  }
});

test("④ 파일 accept → imported(user:<sha256>:<얼굴>), 창고에 넣고 아직 이력에 없는 동안 붙잡는다", async () => {
  const t = setup({ verdicts: { 7: { [S1.key]: "accept" } } });
  const c = await t.flow.fromFile(file(7), need(S1), t.onState, t.signal);
  const key = `user:${await SHA(7)}:0` as GlyphFontKey;
  assert.deepEqual(c, { key, tag: "imported", name: "MyFont Regular" });
  assert.notEqual(t.userFonts.bytes(key), null);
  assert.deepEqual([...t.flow.pending()], [key]);
  t.flow.clearPending();
  assert.deepEqual([...t.flow.pending()], []);
});

test("④ 파일 reject → 사용자 파일로 넣되 fallback. 내장되지 않은 조각 + 같은 이름 → same-name, 이름이 다르면 fallback", async () => {
  const t = setup();
  assert.equal((await t.flow.fromFile(file(7), need(S1), t.onState, t.signal))?.tag, "fallback");
  const free = slot("20 0", "MyFont", { embedded: false, judgeable: false });
  assert.equal((await t.flow.fromFile(file(7), need(free), t.onState, t.signal))?.tag, "same-name");
  const other = slot("21 0", "Batang", { embedded: false, judgeable: false });
  assert.equal((await t.flow.fromFile(file(7), need(other), t.onState, t.signal))?.tag, "fallback");
  assert.equal(t.j.calls.judge.length, 1, "판정할 수 없는 조각은 판정하지 않는다");
});

test("④ 얼굴이 여럿이면 조각 이름과 같은 얼굴, 없으면 목록에서 고르기", async () => {
  const faces: InspectResult = { faces: [face(0, "Other-Regular"), face(1, "NotoSansKR-Regular"), face(2, "NotoSansKR-Bold", { embed: "restricted" })] };
  const t = setup({ inspect: () => faces, verdicts: { 7: { [S1.key]: "accept" } } });
  const c = await t.flow.fromFile(file(7), need(S1), t.onState, t.signal);
  assert.equal(c?.key.endsWith(":1"), true);
  const other = slot("30 0", "Gulim");
  const p = t.flow.fromFile(file(7), need(other), t.onState, t.signal);
  await new Promise((r) => setTimeout(r, 0));
  const s = lastState(t.states);
  assert.ok(s.step === "pick-face");
  assert.deepEqual(s.faces.map((f) => f.index), [0, 1], "쓸 수 없는 얼굴은 목록에 없다");
  s.pick(0);
  assert.equal((await p)?.key.endsWith(":0"), true);
});

test("⑤ 여러 조각이면 조각마다 판정하고 갈래는 가장 약한 것 — ⑧ 판정 기억에 accept 가 없는 조각이 있으면 imported 를 담지 않는다", async () => {
  const t = setup({ verdicts: { 7: { [S1.key]: "accept", [S2.key]: "accept" } } });
  const key = `user:${await SHA(7)}:0` as GlyphFontKey;
  t.memory.setVerdict(S2.key, key, "reject"); // 앞서 판정한 기억(같은 파일)
  const c = await t.flow.fromFile(file(7), need(S1, S2), t.onState, t.signal);
  assert.equal(c?.tag, "fallback");
  assert.deepEqual(t.j.calls.judge.map((x) => x.slot), [S1.key], "기억에 있는 조각은 다시 판정하지 않는다");
  assert.deepEqual(t.memory.choice(S2.key), c);
});

test("① 기억의 선택도 판정 기억으로 갈래를 다시 정한다(앱 쪽 방어), 조각마다 다른 선택이면 기억을 쓰지 않는다", async () => {
  const t = setup();
  t.memory.setChoice(S1.key, { key: "owned:serif-400", tag: "imported", name: "본명조 보통" });
  const c = await t.flow.start(PAGE, need(S1), t.onState, t.signal);
  assert.equal(c, null, "accept 기억이 없는 imported 기억은 쓰지 않는다 → 후보 판정 → ask");
  const u = setup({ verdicts: { 100: { [S1.key]: "accept", [S2.key]: "accept" } } });
  u.memory.setChoice(S1.key, { key: "owned:sans-700", tag: "fallback", name: "본고딕 굵게" });
  assert.equal((await u.flow.start(PAGE, need(S1, S2), u.onState, u.signal))?.key, "owned:sans-400", "S2 는 기억이 없다 — 후보 판정으로");
});

test("이 PC 의 글꼴: 하나면 곧바로(모음이면 PS 이름의 얼굴), 여럿이면 고르기, 없음·거절·API 없음은 ask + 문구", async () => {
  const faces: InspectResult = { faces: [face(0, "AppleSDGothicNeo-Regular"), face(1, "AppleSDGothicNeo-Bold")] };
  const local = (ps: string) => ({ postscriptName: ps, fullName: ps, family: "Apple SD Gothic Neo", style: "", read: async () => new Uint8Array([7, 0x74, 0x74, 0x63]) });
  const one = setup({ inspect: () => faces, local: { kind: "found", fonts: [local("AppleSDGothicNeo-Bold")] } });
  assert.equal((await one.flow.fromLocal(need(S1), one.onState, one.signal))?.key.endsWith(":1"), true);
  const many = setup({ inspect: () => faces, local: { kind: "found", fonts: [local("AppleSDGothicNeo-Regular"), local("AppleSDGothicNeo-Bold")] } });
  const p = many.flow.fromLocal(need(S1), many.onState, many.signal);
  await new Promise((r) => setTimeout(r, 0));
  const s = lastState(many.states);
  assert.ok(s.step === "pick-local" && s.faces.length === 2);
  s.pick(s.faces[0]!);
  assert.equal((await p)?.key.endsWith(":0"), true);
  for (const [r, note] of [["none", "이 PC 에서 같은 이름의 글꼴을 찾지 못했습니다"], ["denied", "이 PC 의 글꼴을 읽을 권한이 없습니다 — 글꼴 파일을 올려 주세요"], ["unsupported", "이 브라우저는 이 PC 의 글꼴을 읽지 못합니다 — 글꼴 파일을 올려 주세요"]] as const) {
    const t = setup({ local: { kind: r } });
    assert.equal(await t.flow.fromLocal(need(S1), t.onState, t.signal), null);
    const a = lastState(t.states);
    assert.ok(a.step === "ask" && a.note === note, JSON.stringify(a));
  }
});

test("취소(signal)하면 판정을 멈추고 ask", async () => {
  const t = setup();
  const ac = new AbortController();
  const p = t.flow.fromFile(file(7), need(S1), t.onState, ac.signal);
  ac.abort();
  assert.equal(await p, null);
  assert.equal(lastState(t.states).step, "ask");
});

test("fallback: 대체 글꼴 선택(갈래 fallback)을 기억에 남긴다", () => {
  const t = setup();
  const c = t.flow.fallback(need(slot("40 0", "HYMyeongjo-Medium")));
  assert.deepEqual(c, { key: "owned:serif-400", tag: "fallback", name: "본명조 보통" });
  assert.deepEqual(t.memory.choice("doc-1:40 0"), c);
});

test("⑦ replacePolicy 는 묻지 않는다: 기억 → 보유 후보 → (켜졌을 때만) 대체. 진행은 0..1 의 유한한 값", async () => {
  const t = setup({ verdicts: { 100: { [S1.key]: "accept" } } });
  const progress: number[] = [];
  const pol = t.flow.replacePolicy(false);
  assert.equal(pol.allowFallback, false);
  assert.equal((await pol.choose(need(S1), t.signal, (r) => progress.push(r)))?.key, "owned:sans-400");
  assert.ok(progress.length > 0 && progress.every((r) => Number.isFinite(r) && r >= 0 && r <= 1));
  assert.equal(await pol.choose(need(slot("50 0", "Gulim")), t.signal), null);
  const fb = await t.flow.replacePolicy(true).choose(need(slot("50 0", "Gulim")), t.signal);
  assert.deepEqual(fb, { key: "owned:sans-400", tag: "fallback", name: "본고딕 보통" });
  assert.equal(t.memory.choice("doc-1:50 0"), undefined, "정책의 대체는 기억에 남기지 않는다(사용자가 고르지 않았다)");
  assert.equal(t.states.length, 0);
});

// ---- 과제 10 수정 1 I1: 보유 글꼴을 받는 동안에도 signal 취소가 듣는다(공유 받기는 끊지 않는다) ----
function hangingOwned() {
  let cancels = 0;
  const store = { bytes: () => null, state: () => ({ status: "loading", received: 0, total: 10 }) as const, ensure: () => new Promise<boolean>(() => {}), subscribe: () => () => {}, cancel: () => void cancels++ };
  return { store, cancels: () => cancels };
}

test("I1 start: 받기가 끝나지 않는 동안 끊으면 ask 로 끝나고 공유 받기(cancel)는 부르지 않는다", async () => {
  const owned = hangingOwned();
  const t = setup();
  const f = flowDeps({ judge: t.j.client, owned: owned.store });
  const flow = createLineFontFlow(f.deps);
  const ac = new AbortController();
  const states: FontChoiceState[] = [];
  const p = flow.start(PAGE, need(S1), (s) => void states.push(s), ac.signal);
  await new Promise((r) => setTimeout(r, 5));
  const last = states.at(-1);
  assert.ok(last?.step === "judging" && last.fetch?.key === "sans-400", "받는 중은 판정 일의 받기 걸음");
  ac.abort();
  assert.equal(await p, null);
  assert.equal(states.at(-1)?.step, "ask");
  assert.equal(owned.cancels(), 0);
});

test("I1 replacePolicy: 대체 글꼴을 받는 동안 끊으면 AbortError 로 끝난다", async () => {
  const owned = hangingOwned();
  const t = setup();
  const f = flowDeps({ judge: t.j.client, owned: owned.store });
  const policy = createLineFontFlow(f.deps).replacePolicy(true);
  const ac = new AbortController();
  const p = policy.choose(need(S1), ac.signal);
  await new Promise((r) => setTimeout(r, 5));
  ac.abort();
  await assert.rejects(p, (e: unknown) => e instanceof DOMException && e.name === "AbortError");
  assert.equal(owned.cancels(), 0);
});

// ---- 과제 10 수정 1 m2·m5 ----
test("m2 기억을 맞힌 선택이 사용자 글꼴이면 붙잡는다(입력 칸이 열린 동안 놓이지 않게)", async () => {
  const t = setup();
  const k = `user:${"c".repeat(64)}:0` as GlyphFontKey;
  t.userFonts.put(k, new Uint8Array([1]), { face: face(0, "MyFont-Regular"), name: "MyFont" });
  t.memory.setVerdict(S1.key, k, "accept");
  t.memory.setChoice(S1.key, { key: k, tag: "imported", name: "MyFont" });
  const c = await t.flow.start(PAGE, need(S1), t.onState, t.signal);
  assert.equal(c?.key, k);
  assert.deepEqual([...t.flow.pending()], [k]);
});

test("m5 이 PC 의 글꼴이 상한을 넘으면(read 가 null) 살피지 않고 too-large 문구", async () => {
  const t = setup({ local: { kind: "found", fonts: [{ postscriptName: "Big", fullName: "Big", family: "Big", style: "Regular", read: async () => null }] } });
  const c = await t.flow.fromLocal(need(S1), t.onState, t.signal);
  assert.equal(c, null);
  const s = lastState(t.states);
  assert.equal(s.step, "failed");
  assert.ok(s.step === "failed" && s.text.includes("64"), s.step === "failed" ? s.text : "");
  assert.equal(t.j.calls.inspect, 0);
});

// ---- 과제 10 수정 2 n1: 보유 후보가 없는 조각 — 대체 글꼴 받기(fallbackReady) 중 취소 ----
test("n1 replacePolicy: 보유 후보가 없는 조각(Gulim)은 곧바로 대체 받기로 가고, 그 받기 중 끊으면 AbortError", async () => {
  const owned = hangingOwned();
  const t = setup();
  const f = flowDeps({ judge: t.j.client, owned: owned.store });
  const policy = createLineFontFlow(f.deps).replacePolicy(true);
  const ac = new AbortController();
  const p = policy.choose(need(slot("50 0", "Gulim")), ac.signal);
  await new Promise((r) => setTimeout(r, 5));
  ac.abort();
  await assert.rejects(p, (e: unknown) => e instanceof DOMException && e.name === "AbortError");
  assert.equal(t.j.calls.judge.length, 0, "판정 없이 대체로");
  assert.equal(owned.cancels(), 0);
});

// ── 과제 11 수정 1(I1·Minor 1·3) ──
type Judging = Extract<FontChoiceState, { step: "judging" }>;
const judgings = (states: FontChoiceState[]) => states.filter((s): s is Judging => s.step === "judging");

test("I1: 보유 후보 판정은 바깥 차례 unit(후보 × 조각)을 싣는다 — 앞 후보가 단계 3 을 끝까지 돈 뒤 다음 후보는 unit.at 이 늘어난다", async () => {
  const t = setup({ available: false });
  const base = t.j.client.judge;
  t.j.client.judge = async (sample, font, onStep, signal) => {
    onStep({ at: 2, done: 1, total: 2 });
    onStep({ at: 3, done: 4, total: 4 }); // 앞 후보의 전체 견주기가 끝까지
    return base(sample, font, onStep, signal);
  };
  await t.flow.start(PAGE, need(S2), t.onState, t.signal); // 후보 sans-700, sans-400 · 조각 하나
  const js = judgings(t.states);
  assert.ok(js.length > 0);
  assert.deepEqual([...new Set(js.map((s) => `${s.unit.at}/${s.unit.of}`))], ["1/2", "2/2"]);
  assert.ok(js.some((s) => s.unit.at === 1 && s.at === 3 && s.done === 4), "앞 후보의 단계 3 끝");
  const afterFirst = js.findIndex((s) => s.unit.at === 2);
  assert.equal(js[afterFirst]!.at, 1, "다음 후보는 단계 1 부터");
});

test("I1: 여러 조각이면 unit.of = 후보 수 × 조각 수, 사용자 글꼴 판정은 후보 하나(조각 수)", async () => {
  const t = setup({ available: false });
  await t.flow.start(PAGE, need(S1, S2), t.onState, t.signal); // 두 조각 모두의 후보 = sans-400·sans-700(이름이 맞는 것)
  const of = new Set(judgings(t.states).map((s) => s.unit.of));
  assert.equal(of.size, 1);
  assert.equal([...of][0]! % 2, 0, "조각 둘의 배수");
  const u = setup({ available: false });
  await u.flow.fromFile(file(9), need(S1, S2), u.onState, u.signal);
  assert.deepEqual([...new Set(judgings(u.states).map((s) => `${s.unit.at}/${s.unit.of}`))], ["1/1", "1/2", "2/2"], "살피기(1/1) → 조각마다");
});

test("Minor 1: 자동 길의 보유 글꼴 받기가 실패하면 ask 가 아니라 failed(받지 못함) + 다시 시도 = 처음부터 다시", async () => {
  const t = setup({ loaded: [], ensureOk: false });
  t.owned.store.state = () => ({ status: "failed", reason: "network" }) as never;
  const c = await t.flow.start(PAGE, need(S1), t.onState, t.signal);
  assert.equal(c, null);
  const last = lastState(t.states);
  assert.equal(last.step, "failed");
  assert.equal(last.step === "failed" && last.text, "글꼴을 받지 못했습니다");
  const n = t.owned.ensured.length;
  if (last.step === "failed") last.retry();
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(t.owned.ensured.length > n, "다시 시도는 받기부터 다시");
});

test("Minor 3: ask(needs) 하나로 묻기 상태를 만든다 — 이 PC 의 글꼴이 거절·API 없음이 된 뒤에는 그 단추를 다시 보이지 않는다", async () => {
  const t = setup({ local: { kind: "denied" } });
  assert.equal((t.flow.ask(need(S1)) as { localAvailable: boolean }).localAvailable, true);
  await t.flow.fromLocal(need(S1), t.onState, t.signal);
  assert.deepEqual(t.flow.ask(need(S1)), { step: "ask", fallback: { key: "owned:sans-400", name: "본고딕 보통" }, localAvailable: false });
  const u = setup({ local: { kind: "none" } });
  await u.flow.fromLocal(need(S1), u.onState, u.signal);
  assert.equal((u.flow.ask(need(S1)) as { localAvailable: boolean }).localAvailable, true, "찾지 못함은 다시 찾을 수 있다");
});

test("과제 11 수정 2 Minor: 거절로 뺀 [이 PC] 는 다음 시작 때 권한 질의가 granted 면 되돌린다(다시 불러오지 않아도). granted 가 아니면 그대로", async () => {
  let state = "denied";
  const t = setup({ local: { kind: "denied" }, permission: async () => state });
  await t.flow.fromLocal(need(S1), t.onState, t.signal);
  assert.equal((t.flow.ask(need(S1)) as { localAvailable: boolean }).localAvailable, false);
  await t.flow.start(PAGE, need(S1), t.onState, t.signal);
  assert.equal((t.flow.ask(need(S1)) as { localAvailable: boolean }).localAvailable, false, "아직 denied");
  state = "granted";
  await t.flow.start(PAGE, need(S1), t.onState, t.signal);
  assert.equal((t.flow.ask(need(S1)) as { localAvailable: boolean }).localAvailable, true);
});

// ---- 과제 13 수정 1 m1: 받기를 판정 일에 접는다 ----
test("m1 받고 판정하는 동안 상태는 모두 judging 이고(받기 진행은 바이트), 받은 글꼴의 판정 상태는 받기 몫을 채운 채로 온다", async () => {
  const t = setup({ loaded: ["sans-700"], verdicts: { 100: { [S1.key]: "reject" } } });
  await t.flow.start(PAGE, need(S1), t.onState, t.signal);
  const before = t.states.slice(0, t.states.findIndex((s) => s.step === "ask"));
  assert.ok(before.length > 0 && before.every((s) => s.step === "judging"), before.map((s) => s.step).join(","));
  const fetched = before.filter((s) => s.step === "judging" && s.fetch?.key === "sans-400" && s.fetch.received < s.fetch.total);
  assert.ok(fetched.length > 0, "받아야 하는 글꼴은 받기 걸음부터");
  const loaded = before.find((s) => s.step === "judging" && s.fetch?.key === "sans-700");
  assert.ok(loaded?.step === "judging" && loaded.fetch?.received === loaded.fetch?.total, "이미 받은 글꼴은 받기 몫을 채운 채로");
});

test("m1 받기 실패는 같은 자리의 failed(글꼴을 받지 못했습니다) + 다시 시도 = 자동 길 처음부터", async () => {
  let fail = true;
  const owned = fakeOwned([], true);
  const store = { ...owned.store, state: (k: Parameters<typeof owned.store.state>[0]) => (fail ? { status: "failed", reason: "network" } as const : owned.store.state(k)), ensure: async (k: Parameters<typeof owned.store.ensure>[0]) => (fail ? false : owned.store.ensure(k)) };
  const t = setup();
  const f = flowDeps({ judge: t.j.client, owned: store });
  const states: FontChoiceState[] = [];
  await createLineFontFlow(f.deps).start(PAGE, need(S1), (s) => void states.push(s), new AbortController().signal);
  const last = states.at(-1)!;
  assert.ok(last.step === "failed" && last.text === "글꼴을 받지 못했습니다");
  fail = false;
  last.retry();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(states.some((s, i) => i > states.indexOf(last) && s.step === "judging" && s.fetch?.received === s.fetch?.total), true, "다시 시도는 받기부터 다시");
});

// ---- 4단계 C 최종 수정 2(검토 Minor 2): 정책은 줄 고르기와 다른 소유자(replaceJudge)로 판정한다 ----
test("replacePolicy 는 replaceJudge 가 있으면 그것으로 판정하고, 줄 고르기의 judge 는 쓰지 않는다", async () => {
  const t = setup({ verdicts: { 100: { [S1.key]: "accept" } } });
  const other = fakeJudge({ 100: { [S1.key]: "accept" } }, () => ONE_FACE);
  const flow = createLineFontFlow({ ...t.deps, replaceJudge: () => other.client });
  assert.equal((await flow.replacePolicy(false).choose(need(S1), t.signal))?.key, "owned:sans-400");
  assert.equal(other.calls.judge.length, 1);
  assert.equal(t.j.calls.judge.length + t.j.calls.sample.length, 0, "줄 고르기의 클라이언트는 건드리지 않는다");
});

// 5단계 A 과제 8(D24): 고르기 전에 등록소 상한을 미리 센다 — 지금 문서가 가리키는 글꼴 열쇠 ∪ 새 열쇠
const LIMIT_TEXT = "넣은 글꼴이 너무 많아 더 넣을 수 없습니다 — 쓰지 않는 글꼴 편집을 되돌린 뒤 다시 고르세요";
function fullState(n = 16) {
  const edits = Array.from({ length: n }, (_, i) => ({
    line: i, print: "p", text: "가", verdict: { added: 1, tags: ["imported"] },
    font: { key: `user:${(i + 1).toString(16).padStart(64, "0")}:0` as GlyphFontKey, tag: "imported" as const, name: "글꼴" },
  }));
  return { ...STATE, lineEdits: { [PAGE]: edits } } as unknown as typeof STATE;
}

test("과제 8: 문서가 이미 글꼴 16개를 가리키면 새 글꼴(기억·보유 후보 판정)은 chosen 대신 failed(D24 문구)", async () => {
  const t = setup({ verdicts: { 100: { [S1.key]: "accept" } } });
  const flow = createLineFontFlow({ ...t.deps, present: () => fullState() });
  assert.equal(await flow.start(PAGE, need(S1), t.onState, t.signal), null);
  const last = lastState(t.states);
  assert.equal(last.step, "failed");
  assert.equal(last.step === "failed" && last.text, LIMIT_TEXT);
  assert.equal(t.states.some((s) => s.step === "chosen"), false);
  t.states.length = 0;
  assert.equal(await flow.start(PAGE, need(S1), t.onState, t.signal), null, "기억에서 꺼낸 선택도 같다");
  assert.equal(lastState(t.states).step, "failed");
  assert.equal(t.states.some((s) => s.step === "chosen"), false);
  assert.equal(flow.admit(flow.fallback(need(S1)), () => {}).step, "failed", "[다른 글꼴로 넣기]도 같은 검사를 지난다");
});

test("과제 8: 이미 가리키는 열쇠를 다시 고르면 받고, 15개면 새 열쇠도 받는다", async () => {
  const t = setup({ verdicts: { 100: { [S1.key]: "accept" } } });
  const c = await createLineFontFlow({ ...t.deps, present: () => fullState(15) }).start(PAGE, need(S1), t.onState, t.signal);
  assert.deepEqual(lastState(t.states), { step: "chosen", choice: c });
  const full = fullState();
  const again = (full.lineEdits[PAGE]![0]!.font)!;
  const flow = createLineFontFlow({ ...t.deps, present: () => full });
  assert.deepEqual(flow.admit(again, () => {}), { step: "chosen", choice: again });
});
