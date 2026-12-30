// 객체 단위 누출 검사(leak-objects.mjs)의 걷기: 원본 PDF 에서 어떤 뿌리(카탈로그·쪽)에서 닿는 스트림·문자열을 모은다.
// 다른 쪽 객체 안으로는 들어가지 않고, 쪽에서는 내용 스트림이 부르는 자원 이름(/F1 등)만 따라간다 — 자원 사전을 여러 쪽이 나눠 쓰는
// 문서에서 지운 쪽만 쓰던 그림·글꼴을 "남는 쪽에서도 닿는 것"으로 잘못 빼지 않기 위해서다(최종 검토 I2, 검토자의 audit.ts 방식).
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFPageLeaf, PDFRawStream, PDFRef, PDFStream, PDFString, decodePDFRawStream } from "@cantoo/pdf-lib";

export const N = (name) => PDFName.of(name);
export const isStr = (o) => o instanceof PDFString || o instanceof PDFHexString;
export const hexOf = (o) => Buffer.from(o.asBytes()).toString("hex");
export const isPage = (o) => o instanceof PDFPageLeaf || (o instanceof PDFDict && o.get(N("Type")) === N("Page"));

/** 자원 사전 안에서 이름으로 고르는 갈래 */
const CATS = new Set(["Font", "XObject", "ExtGState", "ColorSpace", "Pattern", "Shading", "Properties"]);
/** 이보다 큰 풀린 내용은 이름을 읽지 않는다(그 쪽은 자원을 전부 따라간다 — 남는 쪽 쪽으로 넓게) */
const MAX_TOKEN_BYTES = 30_000_000;

export const emptyWalked = () => ({ streams: new Set(), strings: new Set() });

/** 스트림 내용에 나오는 /이름 들(캐시). 그림은 이름이 없다(빈 집합). 풀지 못하면 null */
function streamNames(s, cache) {
  if (cache.has(s)) return cache.get(s);
  let names = new Set();
  if (s.dict.get(N("Subtype")) !== N("Image")) {
    try {
      const bytes = s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents();
      if (bytes.length > MAX_TOKEN_BYTES) names = null;
      else for (const m of Buffer.from(bytes).toString("latin1").matchAll(/\/([^\s/[\]<>(){}%]+)/g)) names.add(PDFName.of(m[1]).decodeText());
    } catch {
      names = null;
    }
  }
  cache.set(s, names);
  return names;
}

/** 사전의 열쇠 하나를 따라갈지(used 가 있으면 자원 갈래 사전에서는 쓰인 이름만) */
function follow(c, d, key, value, ctx) {
  if (ctx.skip.has(key)) return false;
  if (ctx.used && ctx.catDicts.has(d) && !ctx.used.has(key)) return false;
  if (ctx.used && key === "Resources") { const r = c.lookup(value); if (r) ctx.resDicts.add(r); }
  if (ctx.used && ctx.resDicts.has(d) && CATS.has(key)) { const r = c.lookup(value); if (r) ctx.catDicts.add(r); }
  return true;
}

/**
 * roots 에서 닿는 스트림·문자열(hex)을 into 에 더한다. 뿌리가 아닌 쪽 객체 안으로는 들어가지 않고 skip 열쇠는 따라가지 않는다.
 * used(이름 집합)를 주면 자원 갈래(Font·XObject…) 사전에서는 그 이름의 값만 따라간다
 */
export function walk(c, roots, skip, into = emptyWalked(), used = undefined) {
  const seen = new Set();
  const rootSet = new Set(roots);
  const ctx = { skip, used, resDicts: new Set(), catDicts: new Set() };
  const stack = [...roots];
  while (stack.length > 0) {
    let o = stack.pop();
    if (o instanceof PDFRef) {
      if (seen.has(o)) continue;
      seen.add(o);
      o = c.lookup(o);
      if (o === undefined) continue;
    }
    if (isStr(o)) { into.strings.add(hexOf(o)); continue; }
    if (!(o instanceof PDFDict || o instanceof PDFArray || o instanceof PDFStream) || seen.has(o)) continue;
    seen.add(o);
    if (isPage(o) && !rootSet.has(o)) continue;
    if (o instanceof PDFArray) { stack.push(...o.asArray()); continue; }
    if (o instanceof PDFStream) into.streams.add(o);
    const d = o instanceof PDFStream ? o.dict : o;
    for (const [k, v] of d.entries()) if (follow(c, d, k.decodeText(), v, ctx)) stack.push(v);
  }
  return into;
}

/**
 * 쪽에서 닿는 것 — 내용이 부르는 자원 이름만 따라간다(이름은 사슬 어디서든 쓴 것으로 넓게 본다: 양식 XObject·글꼴의 /이름도 더한다).
 * 내용을 읽지 못하면 전부 따라간다. roots: 쪽(과 물려받은 자원 사전을 쥔 임시 사전), cache: 스트림 → 이름 집합
 */
export function walkUsed(c, roots, skip, into, cache) {
  const names = new Set();
  let size = -1;
  for (let round = 0; round < 8 && names.size !== size; round++) {
    size = names.size;
    for (const s of walk(c, roots, skip, undefined, names).streams) {
      const found = streamNames(s, cache);
      if (found === null) return void walk(c, roots, skip, into);
      for (const n of found) names.add(n);
    }
  }
  walk(c, roots, skip, into, names);
}
