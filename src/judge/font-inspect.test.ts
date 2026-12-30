import { test } from "node:test";
import assert from "node:assert/strict";
import * as fontkit from "@cantoo/fontkit";
import { FONT_KEYS } from "../core/objects.ts";
import { OWNED_FONT_NAMES } from "../core/owned-font-names.ts";
import { FONT_FILE_MAX_BYTES } from "../core/glyph-font-limits.ts";
import { FONT_FILES } from "../app/font-manifest.ts";
import { fontBytes } from "../engine/test-support/fonts.ts";
import { inspectFont, type FaceInfo } from "./font-inspect.ts";
import { readDirectory } from "../core/sfnt-directory.ts";
import { collectionOf, setTag, tagIndex, withFsType } from "../engine/test-support/font-edits.ts";

const faces = (b: Uint8Array): readonly FaceInfo[] => {
  const r = inspectFont(fontkit, b);
  assert.ok("faces" in r, JSON.stringify(r));
  return r.faces;
};

test("보유 글꼴 다섯: 얼굴 1개, 이름이 매니페스트·이름표와 같고 삽입이 거절되지 않는다", () => {
  for (const key of FONT_KEYS) {
    const [f, ...rest] = faces(fontBytes(key));
    assert.equal(rest.length, 0, key);
    assert.ok(f !== undefined);
    const m = FONT_FILES[key];
    assert.equal(f.postscriptName, m.psName, key);
    assert.equal(f.fullName, m.fullName, key);
    assert.deepEqual([f.family], m.familyNames, key);
    assert.equal(OWNED_FONT_NAMES[key].psName, f.postscriptName);
    assert.ok(f.embed === "editable" || f.embed === "installable", `${key} ${f.embed}`);
    assert.equal(f.variable, false);
    assert.ok(f.glyphs > 1000);
  }
});

test("거절: 64MB 초과·woff·CFF2 만·잘림·빈 바이트", () => {
  assert.deepEqual(inspectFont(fontkit, new Uint8Array(FONT_FILE_MAX_BYTES + 1)), { refused: "too-large" });
  assert.deepEqual(inspectFont(fontkit, new Uint8Array([0x77, 0x4f, 0x46, 0x46, 0, 0, 0, 0])), { refused: "format" });
  assert.deepEqual(inspectFont(fontkit, new Uint8Array(0)), { refused: "broken" });
  assert.deepEqual(inspectFont(fontkit, fontBytes("sans-400").slice(0, 100)), { refused: "broken" }); // 표 디렉터리가 바이트 밖
  assert.deepEqual(inspectFont(fontkit, fontBytes("pen-400").slice(0, 2000)), { refused: "broken" });
  // OTTO + 표 디렉터리에 CFF2 하나뿐
  const b = new Uint8Array(12 + 16);
  const v = new DataView(b.buffer);
  v.setUint32(0, 0x4f54544f);
  v.setUint16(4, 1);
  b.set([0x43, 0x46, 0x46, 0x32], 12);
  assert.deepEqual(inspectFont(fontkit, b), { refused: "format" });
});

test("표 수가 크게 적힌 머리는 길이로 막혀 broken(무한 반복 없음)", () => {
  const b = new Uint8Array(64);
  new DataView(b.buffer).setUint32(0, 0x00010000);
  new DataView(b.buffer).setUint16(4, 0xffff);
  assert.deepEqual(inspectFont(fontkit, b), { refused: "broken" });
});

test("OS/2 fsType 만 고친 보유 TrueType: 값마다 embed 가 달라진다", () => {
  const src = fontBytes("pen-400");
  assert.equal(faces(withFsType(src, 2))[0]!.embed, "restricted");
  assert.equal(faces(withFsType(src, 4))[0]!.embed, "preview-print");
  assert.equal(faces(withFsType(src, 8))[0]!.embed, "editable");
  assert.equal(faces(withFsType(src, 0x0100))[0]!.embed, "no-subset");
  assert.equal(faces(withFsType(src, 0x0200))[0]!.embed, "bitmap-only");
});

test("OS/2 표 이름을 바꾼 TrueType 은 no-os2", () => {
  const b = fontBytes("pen-400").slice();
  const dir = readDirectory(b, 0)!;
  assert.ok(dir.tables.has("OS/2"));
  const n = new DataView(b.buffer).getUint16(4);
  for (let i = 0; i < n; i++) {
    const r = 12 + i * 16;
    if (String.fromCharCode(b[r]!, b[r + 1]!, b[r + 2]!, b[r + 3]!) === "OS/2") b[r] = 0x58; // "XS/2"
  }
  assert.equal(faces(b)[0]!.embed, "no-os2");
});

test("모음(ttcf): 같은 이름의 얼굴 둘을 번호로 읽는다", () => {
  const r = faces(collectionOf(fontBytes("pen-400")));
  assert.equal(r.length, 2);
  assert.deepEqual(r.map((f) => f.index), [0, 1]);
  for (const f of r) {
    assert.equal(f.postscriptName, "NanumPen-Regular");
    assert.ok(f.embed === "editable" || f.embed === "installable");
  }
});

test("모음 머리가 깨졌으면(얼굴 수 0·너무 많음·오프셋 밖) 거절", () => {
  const c = collectionOf(fontBytes("pen-400"));
  const zero = c.slice();
  new DataView(zero.buffer).setUint32(8, 0);
  assert.deepEqual(inspectFont(fontkit, zero), { refused: "broken" });
  const many = c.slice();
  new DataView(many.buffer).setUint32(8, 0xffffffff);
  assert.deepEqual(inspectFont(fontkit, many), { refused: "broken" });
  const out = c.slice();
  new DataView(out.buffer).setUint32(12, 0x7fffffff);
  new DataView(out.buffer).setUint32(16, 0x7fffffff);
  assert.deepEqual(inspectFont(fontkit, out), { refused: "broken" });
});

test("표 꼬리표가 겹치면(OS/2 기록 둘) broken — fsType·경계 검사를 우회시키지 못한다", () => {
  const b = fontBytes("pen-400").slice();
  setTag(b, tagIndex(b, "DSIG"), "OS/2");
  assert.equal(readDirectory(b, 0), null);
  assert.deepEqual(inspectFont(fontkit, b), { refused: "broken" });
});

test("wOF2 는 format, fvar 표가 있으면 variable(거절 사유)", () => {
  assert.deepEqual(inspectFont(fontkit, new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0, 0, 0, 0])), { refused: "format" });
  const b = fontBytes("pen-400").slice();
  setTag(b, tagIndex(b, "DSIG"), "fvar");
  const f = faces(b)[0]!;
  assert.equal(f.embed, "variable");
  assert.equal(f.variable, true);
});

test("OS/2 v0~1 표의 4~15번 비트는 무시, v3 에서 배타 비트가 겹치면 restricted", () => {
  const src = fontBytes("pen-400");
  const t = readDirectory(src, 0)!.tables.get("OS/2")!;
  const make = (version: number, fs: number): Uint8Array => {
    const b = src.slice();
    new DataView(b.buffer).setUint16(t.offset, version);
    new DataView(b.buffer).setUint16(t.offset + 8, fs);
    return b;
  };
  assert.equal(faces(make(1, 0x0100))[0]!.embed, "installable");
  assert.equal(faces(make(3, 8 | 2))[0]!.embed, "restricted");
});

test("모음 안 한 얼굴의 디렉터리만 깨졌으면 나머지 얼굴 하나만 남고, 모두 깨졌으면 broken", () => {
  const c = collectionOf(fontBytes("pen-400"));
  const one = c.slice();
  new DataView(one.buffer).setUint32(16, 0x7fffffff);
  const r = faces(one);
  assert.deepEqual(r.map((f) => f.index), [0]);
  const all = c.slice();
  new DataView(all.buffer).setUint32(12, 0x7fffffff);
  new DataView(all.buffer).setUint32(16, 0x7fffffff);
  assert.deepEqual(inspectFont(fontkit, all), { refused: "broken" });
});
