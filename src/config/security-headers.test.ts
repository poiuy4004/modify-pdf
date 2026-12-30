import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HEADER_CSP, META_CSP, SECURITY_HEADERS, vercelConfig } from "./security-headers.ts";

const ROOT = join(import.meta.dirname, "../..");

test("헤더 CSP 는 meta CSP 에 frame-ancestors 'none' 만 더한 것이다(meta 로는 frame-ancestors 를 걸 수 없음)", () => {
  assert.equal(HEADER_CSP, `${META_CSP}; frame-ancestors 'none'`);
  assert.doesNotMatch(META_CSP, /frame-ancestors/);
});

test("CSP 는 같은 출처 밖으로의 전송을 막는다(connect-src·default-src 'self', 외부 출처 없음)", () => {
  const directives = new Map(META_CSP.split(";").map((d) => {
    const [name = "", ...values] = d.trim().split(/\s+/);
    return [name, values] as const;
  }));
  assert.deepEqual(directives.get("connect-src"), ["'self'"]);
  assert.deepEqual(directives.get("default-src"), ["'self'"]);
  assert.deepEqual(directives.get("form-action"), ["'none'"]);
  // 워커 안의 wasm(PDF.js 디코더)을 위해 script-src 에 'wasm-unsafe-eval' — 'unsafe-eval' 은 넣지 않는다
  assert.deepEqual(directives.get("script-src"), ["'self'", "'wasm-unsafe-eval'"]);
  assert.doesNotMatch(META_CSP, /https?:|\*/);
});

test("CSP 는 쓰지 않는 허용을 두지 않는다: 인라인 스타일·blob 워커·blob 그림·글꼴 예외 없음, data: 는 파비콘 그림에만", () => {
  const directives = new Map(META_CSP.split(";").map((d) => {
    const [name = "", ...values] = d.trim().split(/\s+/);
    return [name, values] as const;
  }));
  assert.deepEqual(directives.get("style-src"), ["'self'"]);
  assert.deepEqual(directives.get("img-src"), ["'self'", "data:"]);
  for (const gone of ["worker-src", "font-src", "style-src-attr"]) assert.equal(directives.has(gone), false, gone);
  assert.doesNotMatch(META_CSP, /unsafe-inline|blob:/);
});

test("응답 헤더 묶음: CSP·nosniff·no-referrer·COOP·Permissions-Policy·X-Frame-Options", () => {
  assert.equal(SECURITY_HEADERS["Content-Security-Policy"], HEADER_CSP);
  assert.equal(SECURITY_HEADERS["X-Content-Type-Options"], "nosniff");
  assert.equal(SECURITY_HEADERS["Referrer-Policy"], "no-referrer");
  assert.equal(SECURITY_HEADERS["Cross-Origin-Opener-Policy"], "same-origin");
  assert.equal(SECURITY_HEADERS["X-Frame-Options"], "DENY");
  assert.match(SECURITY_HEADERS["Permissions-Policy"] ?? "", /camera=\(\)/);
});

test("vercel.json 은 vercelConfig() 와 글자 그대로 같다(node scripts/write-vercel-json.mjs 로 다시 만든다)", () => {
  const onDisk = readFileSync(join(ROOT, "vercel.json"), "utf8");
  assert.equal(onDisk, `${JSON.stringify(vercelConfig(), null, 2)}\n`);
});

test("vercelConfig: 모든 경로에 보안 헤더, 해시 자산은 immutable, index.html·pdfjs 자산은 다시 확인", () => {
  const config = vercelConfig();
  const find = (source: string) => config.headers.find((h) => h.source === source)?.headers;
  const all = find("/(.*)");
  assert.deepEqual(all, Object.entries(SECURITY_HEADERS).map(([key, value]) => ({ key, value })));
  assert.deepEqual(find("/assets/(.*)"), [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }]);
  for (const s of ["/", "/index.html", "/pdfjs/(.*)"]) {
    assert.deepEqual(find(s), [{ key: "Cache-Control", value: "no-cache" }], s);
  }
});

test("글꼴 파일은 /fonts/(.*) 에서 1년 immutable 캐시(파일 이름에 sha256 앞 8자리가 있어 내용이 바뀌면 이름이 바뀐다)", () => {
  const config = vercelConfig();
  const rule = config.headers.find((h) => h.source === "/fonts/(.*)");
  assert.deepEqual(rule?.headers, [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }]);
});

test("/fonts/ 경로에 맞는 규칙 전부에서 Cache-Control 은 하나뿐이고 1년 immutable 이다(첫 규칙만 보지 않는다 — 과제 18 검토 Minor 2)", () => {
  // vercel.json 의 source 는 이 저장소에서 "(.*)" 꼴만 쓴다 — 그것을 정규식으로 바꿔 실제 경로에 맞는지 본다
  const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = (source: string, path: string) => new RegExp(`^${source.split("(.*)").map(escape).join(".*")}$`).test(path);
  const rules = vercelConfig().headers;
  assert.ok(rules.every((r) => !/[:[]/.test(r.source)), "모르는 경로 문법이 생기면 이 시험을 고친다");
  for (const path of ["/fonts/noto-sans-kr-400.69975a0a.otf", "/fonts/OFL-noto-sans-kr.txt"]) {
    const hit = rules.filter((r) => matches(r.source, path));
    assert.ok(hit.some((r) => r.source === "/(.*)") && hit.some((r) => r.source === "/fonts/(.*)"), `${path}: ${hit.map((r) => r.source)}`);
    const cache = hit.flatMap((r) => r.headers).filter((h) => h.key.toLowerCase() === "cache-control");
    assert.deepEqual(cache, [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }], path);
  }
});

test("CSP 지시어는 글꼴 캐시 규칙을 더하면서 바뀌지 않았다(문자열 그대로 고정)", () => {
  assert.equal(
    HEADER_CSP,
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'",
  );
});
