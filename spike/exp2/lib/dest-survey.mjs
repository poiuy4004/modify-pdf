// 문서 안의 "쪽을 가리키는 것"(책갈피·이동 링크·이름 있는 목적지)을 모아 각 대상이 쪽 목록의 몇 번째 쪽인지 푼다.
// 결과 값: 0 이상 = 쪽 목록 안의 쪽 번호, "orphan" = 쪽 목록에 없는 객체, "missing" = 없는 객체, "unresolved" = 이름을 못 풂,
// "external" = 쪽이 아닌 대상(URI 등). 링크 열쇠의 쪽 번호는 pageKey(k) 로 바꿔 적는다(다시 짠 문서를 원본 번호로 맞대려고).
import { PDFArray, PDFDict, PDFName, PDFRef, PDFString, PDFHexString } from "./pdflib.mjs";

const N = (s) => PDFName.of(s);
const text = (o) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : o instanceof PDFName ? o.decodeText() : null);

export function surveyDests(doc, pageKey = (k) => k) {
  const ctx = doc.context;
  const pageRefs = doc.getPages().map((p) => p.ref.toString());
  const look = (o) => (o instanceof PDFRef ? ctx.lookup(o) : o);
  const named = new Map();
  // 이름 트리(/Names /Dests)
  const walkTree = (node, depth = 0) => {
    node = look(node);
    if (!(node instanceof PDFDict) || depth > 32) return;
    const names = look(node.get(N("Names")));
    if (names instanceof PDFArray) for (let i = 0; i + 1 < names.size(); i += 2) named.set(text(look(names.get(i))), names.get(i + 1));
    const kids = look(node.get(N("Kids")));
    if (kids instanceof PDFArray) for (const k of kids.asArray()) walkTree(k, depth + 1);
  };
  const namesDict = look(doc.catalog.get(N("Names")));
  if (namesDict instanceof PDFDict) walkTree(namesDict.get(N("Dests")));
  const oldDests = look(doc.catalog.get(N("Dests")));
  const oldNamed = new Map();
  if (oldDests instanceof PDFDict) for (const [k, v] of oldDests.entries()) oldNamed.set(k.decodeText(), v);

  const resolveExplicit = (d, depth = 0) => {
    d = look(d);
    if (d instanceof PDFDict) d = look(d.get(N("D")));
    if (d instanceof PDFArray) {
      const target = d.get(0);
      if (!(target instanceof PDFRef)) return "external";
      if (ctx.lookup(target) === undefined) return "missing";
      const at = pageRefs.indexOf(target.toString());
      return at >= 0 ? at : "orphan";
    }
    const name = text(d);
    if (name !== null && depth < 4) {
      const v = named.get(name) ?? oldNamed.get(name);
      return v === undefined ? "unresolved" : resolveExplicit(v, depth + 1);
    }
    return "external";
  };
  const resolveAction = (dict) => {
    const dest = dict.get(N("Dest"));
    if (dest !== undefined) return resolveExplicit(dest);
    const a = look(dict.get(N("A")));
    if (a instanceof PDFDict && look(a.get(N("S"))) === N("GoTo")) return resolveExplicit(a.get(N("D")));
    return null; // 쪽 이동이 아님
  };

  const out = {};
  // 책갈피
  const outlines = look(doc.catalog.get(N("Outlines")));
  const seen = new Set();
  const walkOutline = (ref, path) => {
    let i = 0;
    for (let cur = ref; cur instanceof PDFRef && !seen.has(cur.toString()) && seen.size < 100000; i++) {
      seen.add(cur.toString());
      const item = ctx.lookup(cur);
      if (!(item instanceof PDFDict)) break;
      const r = resolveAction(item);
      const title = text(look(item.get(N("Title"))));
      if (r !== null) out[`o:${path}${i}:${title}`] = r;
      walkOutline(item.get(N("First")), `${path}${i}/`);
      cur = item.get(N("Next"));
    }
  };
  if (outlines instanceof PDFDict) walkOutline(outlines.get(N("First")), "");
  // 링크
  doc.getPages().forEach((p, k) => {
    const annots = look(p.node.get(N("Annots")));
    if (!(annots instanceof PDFArray)) return;
    annots.asArray().forEach((a, j) => {
      const d = look(a);
      if (!(d instanceof PDFDict) || look(d.get(N("Subtype"))) !== N("Link")) return;
      const r = resolveAction(d);
      if (r !== null) out[`l:${pageKey(k)}:${j}`] = r;
    });
  });
  for (const [name, v] of named) out[`n:${name}`] = resolveExplicit(v);
  for (const [name, v] of oldNamed) out[`d:${name}`] = resolveExplicit(v);
  return out;
}

/**
 * 원본 조사(before)와 결과 조사(after)를 맞댄다. order[k] = 결과 k 쪽의 원본 쪽 번호.
 * 기대: 원본에서 남긴 쪽을 가리키던 것은 결과에서 그 쪽의 새 자리를 가리킨다.
 * 결과: { checked, ok, wrong: [{ key, before, after, expected }] , toDeleted: 지운 쪽을 가리키던 것의 결과 값별 개수 }
 */
export function compareSurveys(before, after, order) {
  const wrong = [];
  const toDeleted = {};
  let checked = 0, ok = 0;
  for (const [key, b] of Object.entries(before)) {
    if (key.startsWith("l:") && !order.includes(Number(key.split(":")[1]))) continue; // 지운 쪽 위의 링크
    if (typeof b !== "number") continue;
    const at = order.indexOf(b);
    if (at < 0) { const v = String(after[key]); toDeleted[v] = (toDeleted[v] ?? 0) + 1; continue; }
    checked++;
    if (after[key] === at) ok++;
    else wrong.push({ key, before: b, after: after[key], expected: at });
  }
  return { checked, ok, wrong: wrong.slice(0, 20), wrongCount: wrong.length, toDeleted };
}
