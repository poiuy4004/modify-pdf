// 과제 15: 글꼴 받기(font-io.ts) — 가짜 fetch·Cache API 로 진행·해시 확인·캐시·취소를 본다. crypto.subtle 은 Node 것 그대로.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { FontFile } from "./font-manifest.ts";
import { FONT_CACHE_NAME } from "./font-manifest.ts";
import { FontFetchError, fetchFont } from "./font-io.ts";

const BYTES = new Uint8Array(Array.from({ length: 1000 }, (_, i) => (i * 7) % 251));
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

const FILE: FontFile = Object.freeze({
  key: "sans-400", label: "본고딕 보통", family: "MP 본고딕 보통", path: "/fonts/test.0000.otf", bytes: BYTES.byteLength, sha256: sha(BYTES), subset: true,
  psName: "T-Regular", fullName: "T", familyNames: ["T"],
});

const g = globalThis as unknown as Record<string, unknown>;
const saved = { fetch: g["fetch"], caches: g["caches"] };
afterEach(() => {
  g["fetch"] = saved.fetch;
  if (saved.caches === undefined) delete g["caches"];
  else g["caches"] = saved.caches;
});

/** 조각으로 나눠 흘려 보내는 응답 */
function chunked(bytes: Uint8Array, size: number, status = 200): Response {
  let at = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (at >= bytes.byteLength) return c.close();
      c.enqueue(bytes.slice(at, at + size));
      at += size;
    },
  });
  return new Response(body, { status });
}

interface FakeCache {
  readonly opened: string[];
  readonly entries: Map<string, Uint8Array>;
  puts: number;
}

function installCaches(): FakeCache {
  const fake: FakeCache = { opened: [], entries: new Map(), puts: 0 };
  g["caches"] = {
    open: async (name: string) => {
      fake.opened.push(name);
      return {
        match: async (url: string) => {
          const b = fake.entries.get(url);
          return b === undefined ? undefined : new Response(b.slice());
        },
        put: async (url: string, res: Response) => {
          fake.puts += 1;
          fake.entries.set(url, new Uint8Array(await res.arrayBuffer()));
        },
        delete: async (url: string) => fake.entries.delete(url),
      };
    },
  };
  return fake;
}

function installFetch(make: (url: string, init?: RequestInit) => Promise<Response>): { calls: string[] } {
  const rec = { calls: [] as string[] };
  g["fetch"] = (url: string, init?: RequestInit) => {
    rec.calls.push(url);
    return make(url, init);
  };
  return rec;
}

test("받기: 진행 콜백은 단조 증가하고 마지막이 (total, total), 받은 바이트를 캐시에 넣는다", async () => {
  const cache = installCaches();
  const net = installFetch(async () => chunked(BYTES, 128));
  const seen: [number, number][] = [];
  const got = await fetchFont(FILE, (r, t) => seen.push([r, t]), new AbortController().signal);
  assert.deepEqual([...got], [...BYTES]);
  assert.deepEqual(net.calls, [FILE.path]);
  assert.ok(seen.length >= 2);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i]![0] >= seen[i - 1]![0], "뒤로 가지 않는다");
  assert.ok(seen.every(([, t]) => t === FILE.bytes));
  assert.deepEqual(seen.at(-1), [FILE.bytes, FILE.bytes]);
  assert.ok(cache.opened.length >= 1 && cache.opened.every((n) => n === FONT_CACHE_NAME));
  assert.equal(cache.puts, 1);
  assert.deepEqual([...cache.entries.get(FILE.path)!], [...BYTES]);
});

test("해시가 다르면 integrity 오류이고 캐시에 넣지 않는다", async () => {
  const cache = installCaches();
  const bad = BYTES.slice();
  bad[10] = bad[10]! ^ 1;
  installFetch(async () => chunked(bad, 300));
  await assert.rejects(fetchFont(FILE, () => {}, new AbortController().signal), (e: unknown) => e instanceof FontFetchError && e.reason === "integrity");
  assert.equal(cache.puts, 0);
});

test("캐시에 있으면 fetch 를 부르지 않고 바로 준다(진행은 끝값 한 번)", async () => {
  const cache = installCaches();
  cache.entries.set(FILE.path, BYTES.slice());
  const net = installFetch(async () => chunked(BYTES, 128));
  const seen: [number, number][] = [];
  const got = await fetchFont(FILE, (r, t) => seen.push([r, t]), new AbortController().signal);
  assert.deepEqual([...got], [...BYTES]);
  assert.deepEqual(net.calls, []);
  assert.deepEqual(seen, [[FILE.bytes, FILE.bytes]]);
});

test("캐시의 바이트가 틀렸으면(망가짐) 버리고 새로 받는다", async () => {
  const cache = installCaches();
  cache.entries.set(FILE.path, new Uint8Array(10));
  const net = installFetch(async () => chunked(BYTES, 500));
  const got = await fetchFont(FILE, () => {}, new AbortController().signal);
  assert.deepEqual([...got], [...BYTES]);
  assert.deepEqual(net.calls, [FILE.path]);
  assert.deepEqual([...cache.entries.get(FILE.path)!], [...BYTES]);
});

test("caches 가 없거나 열지 못하면 메모리로만(알리지 않고 받기는 된다)", async () => {
  delete g["caches"];
  installFetch(async () => chunked(BYTES, 400));
  assert.deepEqual([...(await fetchFont(FILE, () => {}, new AbortController().signal))], [...BYTES]);
  g["caches"] = { open: async () => { throw new Error("SecurityError"); } };
  assert.deepEqual([...(await fetchFont(FILE, () => {}, new AbortController().signal))], [...BYTES]);
});

test("응답이 실패(404)거나 네트워크가 끊기면 network", async () => {
  installCaches();
  installFetch(async () => new Response("no", { status: 404 }));
  await assert.rejects(fetchFont(FILE, () => {}, new AbortController().signal), (e: unknown) => e instanceof FontFetchError && e.reason === "network");
  installFetch(async () => {
    throw new TypeError("Failed to fetch");
  });
  await assert.rejects(fetchFont(FILE, () => {}, new AbortController().signal), (e: unknown) => e instanceof FontFetchError && e.reason === "network");
});

test("취소하면 cancelled(받는 도중이어도)", async () => {
  installCaches();
  const ac = new AbortController();
  installFetch(async (_url, init) => {
    // 첫 조각을 준 뒤 멈춰 있는 본문 — 신호가 오면 끊는다
    let sent = false;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (!sent) {
          sent = true;
          c.enqueue(BYTES.slice(0, 100));
          return;
        }
        return new Promise<void>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))));
      },
    });
    return new Response(body);
  });
  const p = fetchFont(FILE, (r) => void (r > 0 && ac.abort()), ac.signal);
  await assert.rejects(p, (e: unknown) => e instanceof FontFetchError && e.reason === "cancelled");
  // 이미 취소된 신호면 시작도 하지 않는다
  await assert.rejects(fetchFont(FILE, () => {}, ac.signal), (e: unknown) => e instanceof FontFetchError && e.reason === "cancelled");
});

test("M7(M2): 캐시 바이트가 길이는 같고 내용만 틀렸어도(한 바이트 뒤집힘) 해시로 알아보고 새로 받는다", async () => {
  const cache = installCaches();
  const bad = BYTES.slice();
  bad[500] = bad[500]! ^ 0xff;
  cache.entries.set(FILE.path, bad);
  const net = installFetch(async () => chunked(BYTES, 500));
  const got = await fetchFont(FILE, () => {}, new AbortController().signal);
  assert.deepEqual([...got], [...BYTES]);
  assert.deepEqual(net.calls, [FILE.path]);
});

test("M7(M3): 망가진 캐시는 새로 받지 못해도 지운다(다음 세션에 다시 꺼내 쓰지 않게)", async () => {
  const cache = installCaches();
  const bad = BYTES.slice();
  bad[0] = bad[0]! ^ 1;
  cache.entries.set(FILE.path, bad);
  installFetch(async () => new Response("", { status: 503 }));
  await assert.rejects(fetchFont(FILE, () => {}, new AbortController().signal), (e: unknown) => e instanceof FontFetchError && e.reason === "network");
  assert.equal(cache.entries.has(FILE.path), false);
});

test("M8·M7(M20): 본문이 목록 크기를 넘으면 그 자리에서 읽기를 끊고 integrity, 진행은 total 을 넘지 않는다", { timeout: 5000 }, async () => {
  installCaches();
  let pulls = 0;
  const endless = new ReadableStream<Uint8Array>({
    pull(c) {
      pulls += 1;
      c.enqueue(new Uint8Array(300));
    },
  });
  installFetch(async () => new Response(endless));
  const seen: number[] = [];
  await assert.rejects(fetchFont(FILE, (r) => seen.push(r), new AbortController().signal), (e: unknown) => e instanceof FontFetchError && e.reason === "integrity");
  assert.ok(pulls <= 6, `끝없는 본문을 끝까지 읽지 않는다(읽은 조각 ${pulls})`);
  assert.ok(seen.every((r) => r <= FILE.bytes));
});
