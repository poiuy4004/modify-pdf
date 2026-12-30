// 4단계 C 과제 10: 이 PC 의 글꼴(D22 — window.queryLocalFonts, 거르기 없이 불러 이름 접기로 고른다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { FONT_FILE_MAX_BYTES } from "../core/glyph-font-limits.ts";
import { findLocalFonts, localFontsAvailable, localFontsPermission, type FontDataLike, type LocalFontsEnv } from "./local-fonts.ts";

const data = (postscriptName: string, fullName: string, family: string, style: string, bytes = [1, 2, 3]): FontDataLike => ({
  postscriptName, fullName, family, style, blob: async () => new Blob([new Uint8Array(bytes)]),
});
const ALL = [
  data("ArialMT", "Arial", "Arial", "Regular"),
  data("Arial-BoldMT", "Arial Bold", "Arial", "Bold", [0x74, 0x74, 0x63, 0x66]),
  data("ArialNarrow", "Arial Narrow", "Arial Narrow", "Regular"),
  data("NanumGothic", "나눔고딕", "Nanum Gothic", "Regular"),
];
const env = (query: LocalFontsEnv["query"], permission: LocalFontsEnv["permission"] = async () => "granted"): LocalFontsEnv => ({ query, permission });

test("localFontsAvailable: 창에 queryLocalFonts 가 있을 때만", () => {
  assert.equal(localFontsAvailable({}), false);
  assert.equal(localFontsAvailable({ queryLocalFonts: () => Promise.resolve([]) }), true);
});

test("API 없음 → unsupported, NotAllowedError·SecurityError → denied, 다른 오류는 던진다", async () => {
  assert.deepEqual(await findLocalFonts("Arial", env(undefined)), { kind: "unsupported" });
  const reject = (name: string) => env(() => Promise.reject(new DOMException("x", name)));
  assert.deepEqual(await findLocalFonts("Arial", reject("NotAllowedError")), { kind: "denied" });
  assert.deepEqual(await findLocalFonts("Arial", reject("SecurityError")), { kind: "denied" });
  await assert.rejects(findLocalFonts("Arial", env(() => Promise.reject(new Error("이상")))), /이상/);
});

test("빈 결과: 권한이 거절이면 denied(실제 Chrome 은 거절에도 빈 배열을 준다 — 과제 10 Step 0), 아니면 none", async () => {
  assert.deepEqual(await findLocalFonts("Arial", env(async () => [], async () => "denied")), { kind: "denied" });
  assert.deepEqual(await findLocalFonts("Arial", env(async () => [], async () => "granted")), { kind: "none" });
  assert.deepEqual(await findLocalFonts("Arial", env(async () => [], async () => { throw new Error("모름"); })), { kind: "none" });
});

test("이름이 접기로 맞는 얼굴만 found, 정확히 같은 이름이 있으면 그것만. 하나도 없으면 none", async () => {
  const exact = await findLocalFonts("ABCDEF+Arial-BoldMT", env(async () => ALL));
  assert.equal(exact.kind, "found");
  assert.deepEqual(exact.kind === "found" && exact.fonts.map((f) => f.postscriptName), ["Arial-BoldMT"]);
  const family = await findLocalFonts("Arial,Italic", env(async () => ALL));
  assert.deepEqual(family.kind === "found" && family.fonts.map((f) => f.postscriptName), ["ArialMT", "Arial-BoldMT"], "가족 이름 + 꼴 낱말, ArialNarrow 는 다른 가족");
  assert.deepEqual(await findLocalFonts("Helvetica", env(async () => ALL)), { kind: "none" });
});

test("read(): blob 바이트를 그대로(모음이면 앞 4바이트 ttcf — 얼굴 고르기는 흐름의 살피기가)", async () => {
  const r = await findLocalFonts("Arial-BoldMT", env(async () => ALL));
  assert.ok(r.kind === "found");
  const f = r.fonts[0]!;
  assert.deepEqual([f.fullName, f.family, f.style], ["Arial Bold", "Arial", "Bold"]);
  assert.deepEqual([...(await f.read())!], [0x74, 0x74, 0x63, 0x66]);
});

test("queryLocalFonts 는 await 앞에서 곧바로 부른다(사용자 활성화가 살아 있을 때)", () => {
  let called = false;
  void findLocalFonts("Arial", env(() => {
    called = true;
    return Promise.resolve([]);
  }));
  assert.equal(called, true);
});

// ---- 과제 10 수정 1 m5 ----
test("read(): blob 이 상한(FONT_FILE_MAX_BYTES)을 넘으면 읽지 않고 null", async () => {
  let read = 0;
  const big = { size: FONT_FILE_MAX_BYTES + 1, arrayBuffer: async () => (read++, new ArrayBuffer(0)) } as unknown as Blob;
  const r = await findLocalFonts("Arial", env(async () => [{ ...data("ArialMT", "Arial", "Arial", "Regular"), blob: async () => big }]));
  assert.ok(r.kind === "found");
  assert.equal(await r.fonts[0]!.read(), null);
  assert.equal(read, 0);
});

test("queryLocalFonts 가 동기로 던져도 약속으로: 거절 예외면 denied, 그 밖은 거절된 약속", async () => {
  const sync = (e: unknown): LocalFontsEnv["query"] => () => { throw e; };
  assert.deepEqual(await findLocalFonts("Arial", env(sync(new DOMException("x", "SecurityError")))), { kind: "denied" });
  let p: Promise<unknown> | undefined;
  assert.doesNotThrow(() => { p = findLocalFonts("Arial", env(sync(new Error("이상")))); });
  await assert.rejects(p!, /이상/);
});

test("localFontsPermission(과제 11 수정 2): 권한 상태를 그대로, 묻지 못하면(던짐) unknown", async () => {
  assert.equal(await localFontsPermission({ permission: async () => "granted" }), "granted");
  assert.equal(await localFontsPermission({ permission: async () => { throw new TypeError("no"); } }), "unknown");
});
