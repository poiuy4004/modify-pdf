import { test } from "node:test";
import assert from "node:assert/strict";
import { loadNamedCMap, parseBinaryCMap, parseEmbeddedCMap, usedCMapName } from "./line-cmap.ts";
import { nodeCMaps } from "./test-support/line-docs.ts";

const bytes = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const u1 = (code: number) => ({ code, bytes: 1 });
const u2 = (code: number) => ({ code, bytes: 2 });

const BASE = `%!PS-Adobe-3.0 Resource-CMap
/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CMapName /Base def /CMapType 1 def /WMode 0 def
2 begincodespacerange
<00> <7F>
<8140> <FEFE>
endcodespacerange
2 begincidchar
<41> 100
<8141> 300
endcidchar
1 begincidrange
<8150> <8152> 500
endcidrange
endcmap CMapName currentdict /CMap defineresource pop end end`;

test("내장 CMap: codespace·cidchar·cidrange, 코드 → CID 와 역방향", () => {
  const cm = parseEmbeddedCMap(bytes(BASE), null);
  assert.equal(cm.vertical, false);
  assert.deepEqual(cm.split(bytes("A\x81\x51B")), [u1(0x41), u2(0x8151), u1(0x42)]);
  assert.equal(cm.cid(0x41, 1), 100);
  assert.equal(cm.cid(0x8141, 2), 300);
  assert.deepEqual([cm.cid(0x8150, 2), cm.cid(0x8151, 2), cm.cid(0x8152, 2)], [500, 501, 502]);
  assert.equal(cm.cid(0x8153, 2), null);
  assert.equal(cm.cid(0x42, 1), null); // codespace 안이지만 대응이 없다
  assert.equal(cm.cid(0x0041, 2), null); // 바이트 수가 다르면 다른 코드다
  assert.deepEqual(cm.codesOf(501), [u2(0x8151)]);
  assert.deepEqual(cm.codesOf(999), []);
});

test("내장 CMap: usecmap 으로 받은 CMap 은 자기 항목이 이기고, 자기 codespace 가 없으면 받은 것을 쓴다", () => {
  const own = `/Base usecmap
/CMapName /Own def /WMode 1 def
2 begincidchar
<41> 7
<42> 8
endcidchar
endcmap`;
  const base = parseEmbeddedCMap(bytes(BASE), null);
  const cm = parseEmbeddedCMap(bytes(own), base);
  assert.equal(cm.vertical, true);
  assert.equal(cm.cid(0x41, 1), 7);
  assert.equal(cm.cid(0x42, 1), 8);
  assert.equal(cm.cid(0x8141, 2), 300);
  assert.deepEqual(cm.codesOf(100), []); // 41 은 이제 7 이다
  assert.deepEqual(cm.codesOf(7), [u1(0x41)]);
  assert.deepEqual(cm.split(bytes("A\x81\x41")), [u1(0x41), u2(0x8141)]);
});

test("split: 겹치는 codespace 에서는 짧은 범위가 먼저 맞고, 어느 범위에도 맞지 않으면 null", () => {
  const cm = parseEmbeddedCMap(bytes("2 begincodespacerange <00> <7F> <0000> <FFFF> endcodespacerange endcmap"), null);
  assert.deepEqual(cm.split(bytes("AB")), [u1(0x41), u1(0x42)]);
  assert.deepEqual(cm.split(bytes("\x90AB")), [u2(0x9041), u1(0x42)]);
  assert.equal(cm.split(bytes("\x90")), null); // 2바이트 범위의 앞 바이트뿐
  const narrow = parseEmbeddedCMap(bytes("1 begincodespacerange <20> <7E> endcodespacerange endcmap"), null);
  assert.equal(narrow.split(bytes("A\x10")), null);
  assert.deepEqual(narrow.split(new Uint8Array(0)), []);
});

test("bcmap: 머리의 usecmap 이름, 세로쓰기, usecmap 을 따라 읽기", async () => {
  const v = (await nodeCMaps("KSCms-UHC-V"))!;
  const h = (await nodeCMaps("KSCms-UHC-H"))!;
  assert.equal(usedCMapName(v), "KSCms-UHC-H");
  assert.equal(usedCMapName(h), null);
  const hm = parseBinaryCMap(h, null);
  assert.equal(hm.vertical, false);
  const vm = (await loadNamedCMap("KSCms-UHC-V", nodeCMaps))!;
  assert.equal(vm.vertical, true);
  // V 는 H 를 받아 몇 글자(구두점 등)만 세로 글리프로 바꾼다 — 한글 "가"(B0A1)는 같은 CID
  assert.equal(vm.cid(0xb0a1, 2), hm.cid(0xb0a1, 2));
  assert.ok((hm.cid(0xb0a1, 2) ?? 0) > 0);
  assert.deepEqual(vm.split(bytes("A\xb0\xa1")), [u1(0x41), u2(0xb0a1)]);
});

test("loadNamedCMap: Identity 는 로더 없이, 이름 꼴이 틀리면 로더를 부르지 않고 null", async () => {
  const asked: string[] = [];
  const spy = async (name: string) => { asked.push(name); return nodeCMaps(name); };
  const ih = (await loadNamedCMap("Identity-H", spy))!;
  assert.equal(ih.vertical, false);
  assert.deepEqual(ih.split(Uint8Array.of(0, 1, 0xff, 0xfe)), [u2(1), u2(0xfffe)]);
  assert.equal(ih.split(Uint8Array.of(0, 1, 2)), null);
  assert.equal(ih.cid(0x1234, 2), 0x1234);
  assert.equal(ih.cid(0x12, 1), null);
  assert.deepEqual(ih.codesOf(7), [u2(7)]);
  assert.equal((await loadNamedCMap("Identity-V", spy))!.vertical, true);
  for (const bad of ["../x", "a/b", "", ".hidden", "x".repeat(65), "a b"]) assert.equal(await loadNamedCMap(bad, spy), null, bad);
  assert.equal(await loadNamedCMap("No-Such-CMap", spy), null);
  assert.deepEqual(asked, ["No-Such-CMap"]);
});

test("loadNamedCMap: 로더가 준 바이트가 깨졌거나 usecmap 이 돌면 null(던지지 않는다)", async () => {
  assert.equal(await loadNamedCMap("Broken", async () => Uint8Array.of(0, 0x02)), null); // 끝난 데 없이 멈춘 이진
  // usecmap 이 자기 자신을 가리키는 bcmap: 머리 0, 레코드 0xE1(usecmap) + 길이 4 + "Loop"
  const loop = Uint8Array.of(0, 0xe1, 4, ..."Loop".split("").map((c) => c.charCodeAt(0)));
  assert.equal(usedCMapName(loop), "Loop");
  assert.equal(await loadNamedCMap("Loop", async () => loop), null);
});
