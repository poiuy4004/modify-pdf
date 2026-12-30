import { test } from "node:test";
import assert from "node:assert/strict";
import { createCMapLoader } from "./cmap-loader.ts";
import { CMAP_BYTES_LIMIT, CMAP_NAME_LIMIT } from "./line-limits.ts";

const fake = (bodies: Record<string, number[] | "throw" | 404>) => {
  const calls: string[] = [];
  const fetcher = async (url: string) => {
    calls.push(url);
    const body = bodies[url];
    if (body === "throw") throw new Error("network");
    return { ok: Array.isArray(body), arrayBuffer: async () => Uint8Array.from(Array.isArray(body) ? body : []).buffer };
  };
  return { calls, fetcher };
};

test("같은 출처의 bcmap 을 이름마다 한 번 받는다", async () => {
  const { calls, fetcher } = fake({ "https://app.test/base/pdfjs/cmaps/KSCms-UHC-H.bcmap": [1, 2, 3] });
  const load = createCMapLoader("https://app.test/base/pdfjs/cmaps/", fetcher);
  assert.deepEqual([...(await load("KSCms-UHC-H"))!], [1, 2, 3]);
  assert.deepEqual([...(await load("KSCms-UHC-H"))!], [1, 2, 3]);
  assert.equal(calls.length, 1);
});

test("없는 이름·끊긴 받기는 null 이고 다시 받지 않는다", async () => {
  const { calls, fetcher } = fake({ "https://app.test/pdfjs/cmaps/B.bcmap": "throw" });
  const load = createCMapLoader("https://app.test/pdfjs/cmaps/", fetcher);
  assert.equal(await load("A"), null);
  assert.equal(await load("B"), null);
  assert.equal(await load("B"), null);
  assert.equal(calls.length, 2);
});

test("경로 문자가 든 이름은 받지 않는다", async () => {
  const { calls, fetcher } = fake({});
  const load = createCMapLoader("https://app.test/pdfjs/cmaps/", fetcher);
  for (const name of ["../secret", "a/b", "a\\b", "", "http://x", "a?b", "a#b", "%2e%2e"]) assert.equal(await load(name), null, name);
  assert.equal(calls.length, 0);
});

test("받는 이름의 가짓수는 CMAP_NAME_LIMIT 까지(그 뒤 새 이름은 받지 않고 null, 받아 둔 이름은 그대로)", async () => {
  const { calls, fetcher } = fake({ "https://app.test/c/N0.bcmap": [7] });
  const load = createCMapLoader("https://app.test/c/", fetcher);
  for (let i = 0; i < CMAP_NAME_LIMIT; i++) await load(`N${i}`);
  assert.equal(calls.length, CMAP_NAME_LIMIT);
  assert.equal(await load("Later"), null);
  assert.equal(calls.length, CMAP_NAME_LIMIT);
  assert.deepEqual([...(await load("N0"))!], [7]);
});

test("응답이 CMAP_BYTES_LIMIT 를 넘으면 null 이고 다시 받지 않는다(알린 길이·받은 길이 둘 다)", async () => {
  const calls: string[] = [];
  const big = new ArrayBuffer(CMAP_BYTES_LIMIT + 1);
  let reads = 0;
  const load = createCMapLoader("https://app.test/c/", async (url) => {
    calls.push(url);
    const declared = url.endsWith("Declared.bcmap") ? String(CMAP_BYTES_LIMIT + 1) : null;
    return { ok: true, headers: { get: (n: string) => (n === "content-length" ? declared : null) }, arrayBuffer: async () => (reads++, url.endsWith("Exact.bcmap") ? new ArrayBuffer(CMAP_BYTES_LIMIT) : big) };
  });
  assert.equal(await load("Declared"), null);
  assert.equal(reads, 0, "알린 길이가 넘으면 본문을 읽지 않는다");
  assert.equal(await load("Silent"), null);
  assert.equal(await load("Silent"), null);
  assert.equal((await load("Exact"))!.length, CMAP_BYTES_LIMIT);
  assert.equal(calls.length, 3);
});
