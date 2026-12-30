// dist 의 첫 화면 JS 재기 — 3단계 perf-stage3.mjs 와 4단계 A perf-stage4.mjs 가 같이 쓴다(perf-stage3.mjs 에서 옮겼다).
import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

/** fontkit 에만 있는 문구(@cantoo/fontkit 2.0.12 의 오류 문구 — 압축해도 글 그대로 남는다) */
export const FONTKIT_MARKERS = ["Unknown font format", "Could not find a supported cmap table", "Error decoding compressed data in WOFF2"];

/** dist 의 첫 화면 JS: 진입 스크립트·modulepreload 와, 그 정적 import 를 따라간 것(동적 import() 는 따라가지 않는다) */
export function firstScreenJs(dist) {
  const html = readFileSync(join(dist, "index.html"), "utf8");
  const start = [...html.matchAll(/<script[^>]+src="([^"]+\.js)"|<link[^>]+rel="modulepreload"[^>]+href="([^"]+\.js)"/g)].map((m) => m[1] ?? m[2]);
  const seen = new Set();
  const todo = start.map((p) => join(dist, p.replace(/^\//, "")));
  while (todo.length) {
    const file = todo.pop();
    if (seen.has(file) || !existsSync(file)) continue;
    seen.add(file);
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/(?:^|[;}\s)])import\s*(?:[\w$*{}\s,]+?from\s*)?["'](\.{1,2}\/[^"']+\.js)["']/g)) todo.push(resolve(file, "..", m[1]));
  }
  return [...seen].map((file) => {
    const buf = readFileSync(file);
    const text = buf.toString("utf8");
    return { file: basename(file), bytes: buf.length, gzip: gzipSync(buf).length, fontkit: FONTKIT_MARKERS.filter((s) => text.includes(s)), fontFiles: [...new Set(text.match(/[\w./-]+\.(?:ttf|otf)\b/g) ?? [])] };
  });
}

