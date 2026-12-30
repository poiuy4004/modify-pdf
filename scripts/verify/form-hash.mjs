// 5단계 C 과제 17: verify:forms c4(바꾸지 않은 칸의 /V·/DA·/AP 그대로)의 칸 해시. 객체 번호가 아니라 내용을 해시한다(다시 쓰면 번호가 바뀐다).
// 모양은 스트림 풀린 내용 + 스트림 사전의 /BBox·/Matrix·/Resources 열쇠 요약(과제 17 고침 M5), 상태 사전은 열쇠 차례로 따라간다(깊이 4).
import { createHash } from "node:crypto";
import { PDFDict, PDFName, PDFRawStream, PDFRef, decodePDFRawStream } from "@cantoo/pdf-lib";
import { inherited } from "../../src/engine/form-walk.ts";
import { lookupAs } from "../../src/engine/pdf-lookup.ts";
import { N } from "../../src/engine/pdf-name.ts";

/** 모양 스트림 사전의 /BBox·/Matrix 와 /Resources 열쇠 요약(분류 → 이름들 — 과제 17 고침 M5: 내용이 같아도 상자·자원이 바뀌면 다르게) */
function streamKeys(ctx, dict, h) {
  for (const k of ["BBox", "Matrix"]) h.update(`${k}=${ctx.lookup(dict.get(N(k)))?.toString() ?? "-"}`);
  const res = lookupAs(ctx, dict.get(N("Resources")), PDFDict);
  for (const [cat, v] of [...(res?.entries() ?? [])].sort(([a], [b]) => a.decodeText().localeCompare(b.decodeText()))) {
    const names = lookupAs(ctx, v, PDFDict)?.keys().map((x) => x.decodeText()).sort().join(",") ?? "";
    h.update(`${cat.decodeText()}:${names}`);
  }
}

/** 모양 사전·스트림의 내용 해시(번호가 아니라 내용 — 다시 쓰면 객체 번호가 바뀐다). 깊이 4 까지 */
function apDigest(ctx, obj, h, depth = 0) {
  const o = ctx.lookup(obj);
  if (depth > 4 || o === undefined) return void h.update("-");
  if (o instanceof PDFRawStream) {
    let body;
    try { body = decodePDFRawStream(o).decode(); } catch { body = o.contents; }
    h.update(body);
    return void streamKeys(ctx, o.dict, h);
  }
  if (o instanceof PDFDict) {
    for (const [k, v] of [...o.entries()].sort(([a], [b]) => a.decodeText().localeCompare(b.decodeText()))) { h.update(k.decodeText()); apDigest(ctx, v, h, depth + 1); }
    return;
  }
  h.update(o instanceof PDFName || !(o instanceof PDFRef) ? o.toString() : "ref");
}

/** c4: 칸 하나의 /V·위젯마다 /DA·/AP 해시 */
export function fieldHash(at, name) {
  const f = at.fields.get(name);
  if (f === undefined) return null;
  const h = createHash("sha256");
  h.update(String(inherited(at.ctx, f.walked.chain, "V") ?? "-"));
  for (const p of f.placed) { h.update(String(at.ctx.lookup(p.w.dict.get(N("DA"))) ?? "-")); apDigest(at.ctx, p.w.dict.get(N("AP")), h); }
  return h.digest("hex");
}
