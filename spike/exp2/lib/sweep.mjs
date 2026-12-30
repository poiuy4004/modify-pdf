// 실험 ③ 닿지 않는 객체 버리기.
// 1) shellOrphanPages: 쪽 목록에 없는 /Type /Page 객체를 { /Type /Page } 만 남긴 빈 껍데기로 바꾼다(어디서 가리켜도 내용에 닿지 못한다).
// 2) sweepUnreachable: 트레일러의 Root·Info·Encrypt 에서 ref 를 따라 닿는 간접 객체만 남기고 나머지를 context.delete 한다.
// 근거(설치본): PDFWriter 는 context.enumerateIndirectObjects() 전부를 쓴다(node_modules/@cantoo/pdf-lib/src/core/writers/PDFWriter.ts:230, PDFStreamWriter.ts:90),
// PDFContext.delete(ref)(src/core/PDFContext.ts:119-122), trailerInfo(같은 파일 :62).
import { PDFArray, PDFDict, PDFName, PDFRef, PDFStream } from "./pdflib.mjs";

const N = (s) => PDFName.of(s);

export function shellOrphanPages(doc) {
  const ctx = doc.context;
  const live = new Set(doc.getPages().map((p) => p.ref.toString()));
  let shelled = 0;
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (obj instanceof PDFDict && obj.get(N("Type")) === N("Page") && !live.has(ref.toString())) {
      ctx.assign(ref, ctx.obj({ Type: "Page" }));
      shelled++;
    }
  }
  return shelled;
}

/** 닿는 ref 의 집합(문자열). 한도(maxObjects)를 넘으면 던진다 */
export function reachable(doc, maxObjects = 5_000_000) {
  const ctx = doc.context;
  const seen = new Set();
  const stack = [];
  const push = (o) => { if (o !== undefined && o !== null) stack.push(o); };
  const t = ctx.trailerInfo;
  push(t.Root); push(t.Info); push(t.Encrypt);
  let steps = 0;
  while (stack.length) {
    if (++steps > maxObjects * 4) throw new Error("훑기 한도 초과");
    const o = stack.pop();
    if (o instanceof PDFRef) {
      const key = o.toString();
      if (seen.has(key)) continue;
      seen.add(key);
      if (seen.size > maxObjects) throw new Error("훑기 한도 초과");
      push(ctx.lookup(o));
    } else if (o instanceof PDFDict) {
      for (const [, v] of o.entries()) push(v);
    } else if (o instanceof PDFArray) {
      for (let i = 0; i < o.size(); i++) push(o.get(i));
    } else if (o instanceof PDFStream) {
      push(o.dict);
    }
  }
  return seen;
}

export function sweepUnreachable(doc) {
  const ctx = doc.context;
  const all = ctx.enumerateIndirectObjects();
  const keep = reachable(doc);
  let deleted = 0;
  for (const [ref] of all) if (!keep.has(ref.toString())) { ctx.delete(ref); deleted++; }
  return { before: all.length, after: all.length - deleted, deleted };
}
