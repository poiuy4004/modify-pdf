// 5단계 B3 과제 17 고침 2 N7: r2 코퍼스의 elsewhere(지울 주인 밖에도 있는 값)가 어느 종류 객체에서 나왔는지 기록한다 —
// content(쪽 /Contents·폼 XObject 스트림 — 쪽 글로 그려진 값), struct(구조 요소·구조 나무 뿌리), other(그 밖). 판정은 바꾸지 않는다(기록).
import { PDFArray, PDFDict, PDFName, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import { appearsInObjectsMany } from "../../src/engine/test-support/leak-search.ts";
import { valueNeedles } from "./redact-b3-values.mjs";

const N = (k) => PDFName.of(k);
const HOLDER_KINDS = ["content", "struct", "other"];

/** 간접 객체 참조(문자열) → "content" | "struct"(그 밖은 없음 — other) */
export function holderKinds(doc) {
  const c = doc.context, out = new Map();
  for (const page of doc.getPages()) {
    const v = page.node.get(N("Contents"));
    for (const r of v instanceof PDFArray ? v.asArray() : [v]) if (r instanceof PDFRef) out.set(r.toString(), "content");
  }
  for (const [ref, o] of c.enumerateIndirectObjects()) {
    if (o instanceof PDFStream && o.dict.get(N("Subtype"))?.toString() === "/Form") out.set(ref.toString(), "content");
    else if (o instanceof PDFDict && !(o instanceof PDFStream)) {
      const type = o.get(N("Type"))?.toString();
      if (type === "/StructTreeRoot" || type === "/StructElem" || (o.get(N("S")) instanceof PDFName && (o.has(N("P")) || o.has(N("K"))))) out.set(ref.toString(), "struct");
    }
  }
  return out;
}

/** 값마다 { 종류: 1 }(그 종류 객체에 나옴 — 주인 닫힘 owners 는 뺀다). values = [{ value, raw }] */
export async function elsewhereByKind(bytes, password, values, owners, kinds) {
  const needles = values.map((v) => valueNeedles(v.value, v.raw));
  const flat = needles.flat(), start = needles.map((_, i) => needles.slice(0, i).reduce((s, n) => s + n.length, 0));
  const out = values.map(() => ({}));
  for (const kind of HOLDER_KINDS) {
    const found = await appearsInObjectsMany(bytes, flat, password, (ref) => owners.has(ref.toString()) || (kinds.get(ref.toString()) ?? "other") !== kind);
    needles.forEach((ns, i) => { if (ns.some((_, j) => found.has(start[i] + j))) out[i][kind] = 1; });
  }
  return out;
}
