// 5단계 B3 과제 17 고침 2 N1: 검증기가 지은 까닭 문구의 틀. verify:redact 소스(시험·합성 문서 제외)의 문자열 리터럴 가운데 공백을 품은 문구만 모은다 —
// 주석은 읽지 않는다. 틀 글자("…${x}…")의 구멍은 수·쪽 목록 꼴(숫자·공백·구두점·p·쪽)이거나 그 자체가 틀인 글만 맞춘다(문서에서 온 글이 들어갈 자리는 틀로 보지 않는다).
// 심은 글(PLANTED_NEEDLES)을 품은 리터럴은 빼서, 심은 글과 같은 문구가 틀로 건너뛰어지지 않게 한다.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PLANTED_NEEDLES } from "./redact-b3-checks.mjs";

/** 틀 구멍이 맞출 수 있는 글(수·쪽 목록·셈 꼴). 그 밖의 구멍 글은 그 자체가 다른 틀과 같아야 한다(틀 안의 틀 — 예: 까닭 안의 `${why}`) */
const HOLE = /^[\d\s.,:;()%/+\-→·p쪽개곳]*$/u;
const NEST_MAX = 2;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/** 소스 하나의 문자열 리터럴: [{ parts(구멍으로 나뉜 글 조각들) }] — 주석은 건너뛴다 */
export function literalsOf(src) {
  const out = [];
  for (let i = 0; i < src.length; ) {
    const ch = src[i];
    if (ch === "/" && src[i + 1] === "/") { i = src.indexOf("\n", i); if (i < 0) break; continue; }
    if (ch === "/" && src[i + 1] === "*") { i = src.indexOf("*/", i + 2); if (i < 0) break; i += 2; continue; }
    if (ch !== "\"" && ch !== "'" && ch !== "`") { i++; continue; }
    const parts = [""];
    for (i++; i < src.length && src[i] !== ch; i++) {
      if (src[i] === "\\") { parts[parts.length - 1] += { n: "\n", t: "\t" }[src[i + 1]] ?? src[i + 1]; i++; continue; }
      if (ch === "`" && src[i] === "$" && src[i + 1] === "{") {
        let depth = 1;
        for (i += 2; i < src.length && depth > 0; i++) depth += src[i] === "{" ? 1 : src[i] === "}" ? -1 : 0;
        i--;
        parts.push("");
        continue;
      }
      if (ch !== "`" && src[i] === "\n") break; // 따옴표 글은 줄을 넘지 않는다(정규식 안 따옴표 등)
      parts[parts.length - 1] += src[i];
    }
    i++;
    out.push(parts);
  }
  return out;
}

let cached = null;
/** 까닭 틀: { exact: Set(구멍 없는 문구), patterns: RegExp[](구멍 있는 문구) } */
export function reasonTemplates() {
  if (cached !== null) return cached;
  const dir = import.meta.dirname;
  const files = [...readdirSync(dir).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs") && !f.includes("synthetic")).map((f) => join(dir, f)), join(dir, "..", "verify-redact.mjs")];
  const planted = (s) => PLANTED_NEEDLES.some((n) => s.toLowerCase().includes(n.toLowerCase()));
  const exact = new Set(), patterns = [];
  for (const parts of files.flatMap((f) => literalsOf(readFileSync(f, "utf8")))) {
    const text = parts.join("");
    if (!/\s/u.test(text) || text.trim().length < 4 || planted(text)) continue;
    if (parts.length === 1) exact.add(text);
    else patterns.push(new RegExp(`^${parts.map(escape).join("([\\s\\S]*?)")}$`, "u"));
  }
  cached = { exact, patterns };
  return cached;
}

/** 문자열이 검증기 까닭 틀과 정확히 같은가(구멍은 수·쪽 꼴이거나 그 자체가 틀 — 깊이 NEST_MAX) */
export function isTemplate(s, depth = 0) {
  const t = reasonTemplates();
  if (t.exact.has(s)) return true;
  return t.patterns.some((re) => {
    const m = re.exec(s);
    return m !== null && m.slice(1).every((g) => HOLE.test(g) || (depth < NEST_MAX && isTemplate(g, depth + 1)));
  });
}
