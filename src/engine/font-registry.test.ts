import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as fontkit from "@cantoo/fontkit";
import { ownedKey, userKey, type GlyphFontKey } from "../core/glyph-font-key.ts";
import { REGISTRY_MAX_CMAP_CODES, REGISTRY_MAX_FONTS } from "../core/glyph-font-limits.ts";
import { readDirectory } from "../core/sfnt-directory.ts";
import { EngineError } from "./errors.ts";
import { FONT_TAGS } from "./font-shelf.ts";
import { forgetFonts, onFontsForgotten, pinFonts, registerFont, registerFonts, registeredFont, registryFontkit, resetRegistry } from "./font-registry.ts";
import { sha256Hex } from "./font-registry-open.ts";
import { createSession } from "./session.ts";
import { fontBytes } from "./test-support/fonts.ts";
import { collectionOf, setTag, tagIndex, withFsType } from "./test-support/font-edits.ts";

beforeEach(() => resetRegistry());

const PEN = (): Uint8Array => fontBytes("pen-400").slice();
const keyOf = async (b: Uint8Array, face = 0): Promise<GlyphFontKey> => userKey(await sha256Hex(b), face);
const isCode = (code: string, ...fonts: GlyphFontKey[]) => (e: unknown): boolean => {
  assert.ok(e instanceof EngineError, String(e));
  assert.equal(e.code, code, e.message);
  if (fonts.length > 0) assert.deepEqual(e.fonts, fonts);
  return true;
};
/** 등록 거절(font-unavailable)과 그 까닭 — 거절마다 제 검사가 잡았는지 본다 */
const refused = (why: string) => (e: unknown): boolean => {
  isCode("font-unavailable")(e);
  assert.ok((e as Error).message.endsWith(`(${why})`), (e as Error).message);
  return true;
};
/** DSIG 표(글꼴 동작과 무관)의 마지막 바이트만 바꾼 펜 글꼴 — 해시가 서로 다른 사용자 글꼴 n 벌 */
function variant(i: number): Uint8Array {
  const b = PEN();
  const t = readDirectory(b, 0)!.tables.get("DSIG")!;
  b[t.offset + t.length - 1] = i;
  return b;
}
async function registerUser(b: Uint8Array, face = 0): Promise<GlyphFontKey> {
  const k = await keyOf(b, face);
  await registerFont(k, b, fontkit);
  return k;
}
const known = (k: GlyphFontKey): boolean => {
  try {
    registeredFont(k);
    return true;
  } catch {
    return false;
  }
};

test("보유 글꼴 등록 → registeredFont: 얼굴·씨앗·trusted, 같은 바이트면 다시 풀지 않고 꾸러미가 같은 얼굴을 준다", async () => {
  const k = ownedKey("sans-400");
  const bytes = fontBytes("sans-400").slice();
  await registerFont(k, bytes, fontkit);
  const r = registeredFont(k);
  assert.equal(r.key, k);
  assert.equal(r.trusted, true);
  assert.equal(r.hash16, FONT_TAGS["sans-400"]);
  assert.ok(r.canon.size > 1000);
  await registerFont(k, bytes.slice(), fontkit); // 같은 내용, 다른 배열
  assert.equal(registeredFont(k).face, r.face);
  assert.equal(registryFontkit(k).create(r.bytes), r.face);
  assert.throws(() => registryFontkit(k).create(bytes.slice()), isCode("font-unavailable")); // 등록소 바이트(같은 배열)가 아니면 풀지 않는다
  assert.throws(() => registryFontkit(ownedKey("pen-400")).create(r.bytes), isCode("font-unknown", ownedKey("pen-400"))); // 다른 열쇠(등록 안 됨)
  forgetFonts([k]);
  assert.throws(() => registryFontkit(k).create(r.bytes), isCode("font-unknown", k)); // 잊은 뒤에는 풀지 않는다 — 다시 등록할 수 있게 font-unknown
});

test("사용자 글꼴: 해시가 맞으면 등록(trusted 아님·씨앗은 해시 앞 16자), 바이트의 sha-256 과 다른 열쇠는 font-unavailable", async () => {
  const b = PEN();
  const k = await registerUser(b);
  const r = registeredFont(k);
  assert.equal(r.trusted, false);
  assert.equal(r.hash16, (await sha256Hex(b)).slice(0, 16));
  const wrong = userKey("0".repeat(64), 0);
  await assert.rejects(registerFont(wrong, b, fontkit), refused("hash"));
  assert.equal(known(wrong), false);
});

test("G9: 사용자 열쇠는 fsType 2·4·0x0100·0x0200·OS/2 없음·fvar 를 각각 거절, 보유 열쇠는 검사하지 않는다", async () => {
  const noOs2 = PEN();
  setTag(noOs2, tagIndex(noOs2, "OS/2"), "XS/2");
  const fvar = PEN();
  setTag(fvar, tagIndex(fvar, "DSIG"), "fvar");
  const bad = [withFsType(PEN(), 2), withFsType(PEN(), 4), withFsType(PEN(), 0x0100), withFsType(PEN(), 0x0200), noOs2, fvar];
  const why = ["restricted", "preview-print", "no-subset", "bitmap-only", "no-os2", "variable"];
  for (const [i, b] of bad.entries()) await assert.rejects(registerFont(await keyOf(b), b, fontkit), refused(why[i]!));
  await registerFont(ownedKey("pen-400"), withFsType(PEN(), 2), fontkit); // 보유 글꼴은 저장소에 든 신뢰하는 파일(D17·스펙 7.3)
  assert.equal(registeredFont(ownedKey("pen-400")).trusted, true);
  await registerUser(withFsType(PEN(), 8)); // 편집 가능 비트는 받는다
});

test("모음: 얼굴 번호가 범위 밖이면 거절, 다른 얼굴이 깨졌어도 성한 얼굴은 살피기와 같은 머리 복사본으로 연다", async () => {
  const c = collectionOf(PEN());
  await registerUser(c, 1);
  await assert.rejects(registerFont(await keyOf(c, 2), c, fontkit), refused("face-range"));
  await assert.rejects(registerFont(await keyOf(PEN(), 1), PEN(), fontkit), refused("face-range")); // 단일 글꼴의 얼굴 1
  const broken = c.slice();
  new DataView(broken.buffer).setUint32(16, 0x7fffffff); // 얼굴 1 의 디렉터리를 파일 밖으로
  const k0 = await registerUser(broken, 0);
  assert.equal(registeredFont(k0).face.postscriptName, "NanumPen-Regular");
  assert.equal(registryFontkit(k0).create(broken), registeredFont(k0).face); // 원본 바이트로 열쇠의 얼굴을 찾는다
  await assert.rejects(registerFont(await keyOf(broken, 1), broken, fontkit), refused("broken"));
});

test("cmap 구간을 겹쳐 펼친 수를 부풀린 사용자 글꼴은 fontkit 에 묻기 전에 거절", async () => {
  const b = PEN();
  const t = readDirectory(b, 0)!.tables.get("cmap")!;
  const v = new DataView(b.buffer);
  const sub = t.offset + v.getUint32(t.offset + 4 + 4); // 첫 부분 표(형식 4)
  assert.equal(v.getUint16(sub), 4);
  const seg = v.getUint16(sub + 6) >> 1;
  assert.ok((seg - 1) * 0xffff > REGISTRY_MAX_CMAP_CODES);
  for (let i = 0; i < seg - 1; i++) {
    v.setUint16(sub + 14 + i * 2, 0xfffe); // endCode
    v.setUint16(sub + 14 + seg * 2 + 2 + i * 2, 0); // startCode
  }
  await assert.rejects(registerFont(await keyOf(b), b, fontkit), refused("cmap"));
});

test("17번째 등록이면 가장 오래 안 쓴 것을 잊는다(registeredFont 가 쓴 차례를 새로 한다)", async () => {
  const keys: GlyphFontKey[] = [];
  for (let i = 0; i < REGISTRY_MAX_FONTS; i++) keys.push(await registerUser(variant(i)));
  registeredFont(keys[0]!); // 0 을 가장 최근으로
  const k16 = await registerUser(variant(REGISTRY_MAX_FONTS));
  assert.equal(known(keys[0]!), true);
  assert.equal(known(keys[1]!), false);
  assert.equal(known(k16), true);
  assert.throws(() => registeredFont(keys[1]!), isCode("font-unknown", keys[1]!));
});

test("바이트 합이 상한을 넘어도 가장 오래 안 쓴 것을 잊는다", async () => {
  resetRegistry({ fonts: REGISTRY_MAX_FONTS, bytes: Math.floor(PEN().byteLength * 2.5) });
  const a = await registerUser(variant(1));
  const b = await registerUser(variant(2));
  const c = await registerUser(variant(3));
  assert.deepEqual([a, b, c].map(known), [false, true, true]);
});

test("pinFonts 안에서 가리키는 열쇠는 잊지 않고, 고정된 것만으로 상한을 넘으면 font-limit", async () => {
  resetRegistry({ fonts: 2, bytes: Number.MAX_SAFE_INTEGER });
  const a = await registerUser(variant(1));
  const b = await registerUser(variant(2));
  await pinFonts([a], async () => {
    const c = await registerUser(variant(3)); // a 는 고정 — 그다음 오래된 b 를 잊는다
    assert.deepEqual([a, b, c].map(known), [true, false, true]);
  });
  const d = await keyOf(variant(4));
  const [x, y] = [await registerUser(variant(5)), await registerUser(variant(6))];
  await pinFonts([x, y], async () => {
    await assert.rejects(registerFont(d, variant(4), fontkit), isCode("font-limit", d));
    assert.deepEqual([x, y, d].map(known), [true, true, false]);
  });
  resetRegistry();
  const many = await Promise.all(Array.from({ length: REGISTRY_MAX_FONTS + 1 }, (_, i) => keyOf(variant(i))));
  await assert.rejects(pinFonts(many, async () => 0), isCode("font-limit"));
});

test("G11: forgetFonts 뒤 registeredFont → font-unknown(열쇠를 싣는다). 고정 중 잊기는 요청이 끝난 뒤, 모르는 열쇠 고정은 font-unknown", async () => {
  const a = await registerUser(variant(1));
  forgetFonts([a]);
  assert.throws(() => registeredFont(a), isCode("font-unknown", a));
  await assert.rejects(pinFonts([a], async () => 0), isCode("font-unknown", a));
  const b = await registerUser(variant(2));
  await pinFonts([b], async () => {
    forgetFonts([b]);
    assert.equal(known(b), true);
  });
  assert.equal(known(b), false);
});

test("세션: font-register 뒤 그 열쇠의 줄 요청은 등록소를 지나고, 모르는 열쇠면 오류 응답에 font 가 실린다(문서 없이도 열쇠 확인이 먼저)", async () => {
  const session = createSession({ onInternalError: () => undefined });
  const k = ownedKey("pen-400");
  const edit = { line: 0, print: "a", text: "b", font: { key: k, tag: "fallback" as const, name: "나눔손글씨 펜" } };
  const before = await session.handle({ id: 1, type: "line-info", sourceId: "s", index: 0, rotation: 0, edits: [edit] });
  assert.deepEqual(before.response, { id: 1, ok: false, error: { code: "font-unknown", message: "엔진에 등록되지 않은 글꼴입니다", fonts: [k] } });
  const reg = await session.handle({ id: 2, type: "font-register", fonts: [{ key: k, bytes: PEN() }] });
  assert.deepEqual(reg.response, { id: 2, ok: true, type: "font-register" });
  const after = await session.handle({ id: 3, type: "line-info", sourceId: "s", index: 0, rotation: 0, edits: [edit] });
  assert.equal(after.response.ok, false);
  assert.notEqual(!after.response.ok && after.response.error.code, "font-unknown"); // 열쇠는 지났다(문서가 없어 다음 검사에서 멈춘다)
  const forget = await session.handle({ id: 4, type: "font-forget", keys: [k] });
  assert.deepEqual(forget.response, { id: 4, ok: true, type: "font-forget" });
  const bad = await session.handle({ id: 5, type: "font-register", fonts: [{ key: k, bytes: [1, 2] as unknown as Uint8Array }] });
  assert.equal(!bad.response.ok && bad.response.error.code, "internal");
  const two = { ...edit, line: 1, font: { ...edit.font, key: ownedKey("sans-400") } };
  const both = await session.handle({ id: 6, type: "line-info", sourceId: "s", index: 0, rotation: 0, edits: [edit, two] });
  assert.deepEqual(!both.response.ok && both.response.error.fonts, [k, ownedKey("sans-400")], "모르는 열쇠를 모두 싣는다(I1)");
});

test("I1: pinFonts 는 모르는 열쇠를 모두 모아 font-unknown 하나로 낸다", async () => {
  const a = await keyOf(variant(1));
  const b = await registerUser(variant(2));
  const c = await keyOf(variant(3));
  await assert.rejects(pinFonts([a, b, c], async () => 0), isCode("font-unknown", a, c));
});

test("I1: 묶음 등록 — 한 요청으로 여럿을 넣고 묶음끼리는 서로 잊지 않는다. 묶음이 상한을 넘으면 font-limit(아무것도 넣지 않는다)", async () => {
  resetRegistry({ fonts: 2, bytes: Number.MAX_SAFE_INTEGER });
  const old = await registerUser(variant(9));
  const items = await Promise.all([1, 2].map(async (i) => ({ key: await keyOf(variant(i)), bytes: variant(i) })));
  await registerFonts(items, fontkit);
  assert.deepEqual([old, ...items.map((x) => x.key)].map(known), [false, true, true]);
  const three = await Promise.all([3, 4, 5].map(async (i) => ({ key: await keyOf(variant(i)), bytes: variant(i) })));
  await assert.rejects(registerFonts(three, fontkit), isCode("font-limit"));
  assert.deepEqual(three.map((x) => known(x.key)), [false, false, false]);
  resetRegistry({ fonts: 16, bytes: Math.floor(PEN().byteLength * 1.5) });
  await assert.rejects(registerFonts(items, fontkit), isCode("font-limit")); // 바이트 합이 넘는다
});

test("C2: 모음 머리 복사본(healCollection)도 등록소 바이트 셈에 든다", async () => {
  const c = collectionOf(PEN());
  const broken = c.slice();
  new DataView(broken.buffer).setUint32(16, 0x7fffffff);
  resetRegistry({ fonts: 16, bytes: Math.floor(c.byteLength * 1.5) });
  await registerUser(c, 0); // 성한 모음은 복사본이 없다 — 한 벌
  resetRegistry({ fonts: 16, bytes: Math.floor(c.byteLength * 1.5) });
  const k = await keyOf(broken, 0);
  await assert.rejects(registerFont(k, broken, fontkit), isCode("font-limit", k)); // 원본 + 복사본 두 벌
});

test("N2: font-unknown 은 그 요청의 이미 등록된 열쇠를 held 로 싣는다", async () => {
  const a = await keyOf(variant(1));
  const b = await registerUser(variant(2));
  await assert.rejects(pinFonts([a, b], async () => 0), (e: unknown) => isCode("font-unknown", a)(e) && assert.deepEqual((e as EngineError).held, [b]) === undefined);
  await assert.rejects(pinFonts([a], async () => 0), (e: unknown) => isCode("font-unknown", a)(e) && (e as EngineError).held === undefined);
});

test("N2: 묶음 등록은 keep(요청의 이미 등록된 열쇠)을 넣는 동안 고정한다 — LRU 가 keep 이 아닌 것을 잊는다", async () => {
  resetRegistry({ fonts: 2, bytes: Number.MAX_SAFE_INTEGER });
  const a = await registerUser(variant(1)); // 가장 오래된 것
  const b = await registerUser(variant(2));
  const c = await keyOf(variant(3));
  await registerFonts([{ key: c, bytes: variant(3) }], fontkit, [a]);
  assert.deepEqual([a, b, c].map(known), [true, false, true]);
});

test("N2: 묶음 + keep 이 열쇠 수·바이트 상한을 넘으면 font-limit — 아무것도 넣지 않고 잊지도 않는다", async () => {
  resetRegistry({ fonts: 2, bytes: Number.MAX_SAFE_INTEGER });
  const a = await registerUser(variant(1));
  const b = await registerUser(variant(2));
  const c = await keyOf(variant(3));
  await assert.rejects(registerFonts([{ key: c, bytes: variant(3) }], fontkit, [a, b]), isCode("font-limit", c, a, b));
  assert.deepEqual([a, b, c].map(known), [true, true, false]);
  resetRegistry({ fonts: 16, bytes: Math.floor(PEN().byteLength * 2.5) }); // 열쇠 수는 넉넉하고 바이트 합만 넘는다(재검토의 예)
  const d = await registerUser(variant(4));
  const e = await registerUser(variant(5));
  await assert.rejects(registerFonts([{ key: c, bytes: variant(3) }], fontkit, [d, e]), isCode("font-limit", c, d, e));
  assert.deepEqual([d, e, c].map(known), [true, true, false]);
  await registerFonts([{ key: c, bytes: variant(3) }], fontkit, [d, await keyOf(variant(6))]); // 등록되지 않은 keep 은 셈하지 않는다
  assert.deepEqual([d, e, c].map(known), [true, false, true]);
});

test("N2: 세션 — font-unknown 오류 응답에 held 가 실리고, font-register 의 keep 모양이 틀리면 MALFORMED(internal)", async () => {
  const session = createSession({ onInternalError: () => undefined });
  const k = ownedKey("pen-400");
  const k2 = ownedKey("sans-400");
  const font = { tag: "fallback" as const, name: "글꼴" };
  const edits = [{ line: 0, print: "a", text: "b", font: { ...font, key: k } }, { line: 1, print: "a", text: "b", font: { ...font, key: k2 } }];
  await session.handle({ id: 1, type: "font-register", fonts: [{ key: k, bytes: PEN() }] });
  const res = await session.handle({ id: 2, type: "line-info", sourceId: "s", index: 0, rotation: 0, edits });
  assert.deepEqual(res.response, { id: 2, ok: false, error: { code: "font-unknown", message: "엔진에 등록되지 않은 글꼴입니다", fonts: [k2], held: [k] } });
  const bad = await session.handle({ id: 3, type: "font-register", fonts: [], keep: ["nope"] as never });
  assert.equal(!bad.response.ok && bad.response.error.code, "internal");
  const ok = await session.handle({ id: 4, type: "font-register", fonts: [], keep: [k] });
  assert.deepEqual(ok.response, { id: 4, ok: true, type: "font-register" });
});

test("열쇠의 꾸러미: 같은 배열을 나눈 모음의 두 얼굴도 등록소 차례와 무관하게 그 열쇠의 얼굴", async () => {
  const c = collectionOf(PEN());
  const k0 = await registerUser(c, 0), k1 = await registerUser(c, 1);
  registeredFont(k1); // 차례 k0, k1
  assert.equal(registryFontkit(k1).create(c), registeredFont(k1).face);
  assert.equal(registryFontkit(k0).create(c), registeredFont(k0).face);
  assert.notEqual(registeredFont(k0).face, registeredFont(k1).face);
});

test("잊음 알림: forgetFonts·상한 밀어내기·다른 바이트로 다시 등록·고정 풀린 뒤·reset 마다 그 열쇠를 알린다", async () => {
  const heard: GlyphFontKey[] = [];
  const off = onFontsForgotten((k) => heard.push(k));
  try {
    resetRegistry({ fonts: 2, bytes: Number.MAX_SAFE_INTEGER });
    const a = await registerUser(variant(1)), b = await registerUser(variant(2));
    await registerUser(variant(3)); // a 가 밀려난다
    assert.deepEqual(heard, [a]);
    forgetFonts([b]);
    assert.deepEqual(heard, [a, b]);
    forgetFonts([b]); // 없는 열쇠는 알리지 않는다
    assert.deepEqual(heard, [a, b]);
    const k = ownedKey("pen-400");
    await registerFont(k, PEN(), fontkit);
    await registerFont(k, PEN(), fontkit); // 같은 바이트 — 그대로
    assert.deepEqual(heard, [a, b]);
    await registerFont(k, withFsType(PEN(), 8), fontkit); // 다른 바이트 — 옛 등록을 잊는다
    assert.deepEqual(heard, [a, b, k]);
    await pinFonts([k], async () => {
      forgetFonts([k]);
      assert.deepEqual(heard, [a, b, k]); // 고정 동안은 잊지 않는다
    });
    assert.deepEqual(heard, [a, b, k, k]);
    const c = await registerUser(variant(4));
    heard.length = 0;
    resetRegistry();
    assert.ok(heard.includes(c));
  } finally {
    off();
  }
  heard.length = 0;
  forgetFonts([ownedKey("sans-400")]);
  await registerFont(ownedKey("sans-400"), fontBytes("sans-400"), fontkit);
  forgetFonts([ownedKey("sans-400")]);
  assert.deepEqual(heard, []); // 끈 뒤에는 듣지 않는다
});

test("5단계 A 과제 8(D24): 같은 파일(모음)의 얼굴 둘은 바이트 셈을 한 번만 — 다른 파일 둘이면 상한을 넘는다", async () => {
  const c = collectionOf(PEN());
  resetRegistry({ fonts: 16, bytes: Math.floor(c.byteLength * 1.5) });
  const k0 = await registerUser(c, 0);
  const k1 = await registerUser(c, 1);
  assert.deepEqual([k0, k1].map(known), [true, true], "같은 파일 두 얼굴은 한 벌로 센다");
  resetRegistry({ fonts: 16, bytes: Math.floor(c.byteLength * 1.5) });
  await registerFonts([{ key: await keyOf(c, 0), bytes: c }, { key: await keyOf(c, 1), bytes: c.slice() }], fontkit); // 묶음 미리 셈도 같은 규칙
  resetRegistry({ fonts: 16, bytes: Math.floor(PEN().byteLength * 1.5) });
  const a = await registerUser(variant(1));
  const b = await registerUser(variant(2));
  assert.deepEqual([a, b].map(known), [false, true], "다른 파일은 따로 센다 — 오래된 것을 잊는다");
});

test("5단계 A 과제 8 수정 1: 같은 파일의 얼굴을 따로 받은 사본으로 등록해도 바이트 배열 하나를 나눠 쓰고, 한 얼굴을 잊어도 셈이 맞다", async () => {
  const c = collectionOf(PEN());
  resetRegistry({ fonts: 16, bytes: Math.floor(c.byteLength * 1.2) }); // 모음(c)은 펜 글꼴 두 벌 크기 — 펜 하나(0.5c)를 더하면 넘는다
  const k0 = await registerUser(c, 0);
  const k1 = await registerUser(c.slice(), 1); // 다른 요청 — 워커가 따로 받은 사본
  assert.equal(registeredFont(k1).bytes, registeredFont(k0).bytes, "같은 배열(===)");
  assert.equal(registryFontkit(k1).create(registeredFont(k1).bytes), registeredFont(k1).face);
  forgetFonts([k0]);
  assert.deepEqual([k0, k1].map(known), [false, true]);
  const k2 = await registerUser(c.slice(), 0); // 남은 얼굴의 배열을 다시 나눈다 — 여전히 한 벌로 센다
  assert.deepEqual([k1, k2].map(known), [true, true]);
  assert.equal(registeredFont(k2).bytes, registeredFont(k1).bytes);
  const other = await registerUser(variant(1)); // 다른 파일이 더해지면 상한을 넘어 가장 오래된 것을 잊는다
  assert.equal(known(other), true);
  assert.equal(known(k1), false);
});
