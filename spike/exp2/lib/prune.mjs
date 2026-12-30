// 실험 ③ 나눠 쓰는 자원 사전 정리: 원본에서 쪽 둘 이상이 같은 /Resources 사전(직접 또는 상속)을 쓰면, 결과에 남은 쪽들의
// 내용 스트림(자기 /Resources 가 없는 양식 XObject 안 포함)에서 Do·Tf·gs·sh·scn/SCN 이 쓰는 이름을 모아, 쓰지 않는 이름을
// 그 사전의 /XObject·/Font·/ExtGState·/Shading·/Pattern 에서 뺀다. 내용을 읽지 못하면 그 사전은 손대지 않고 원인을 센다.
// 하위 사전이 간접 객체이면 다른 곳과 나눠 쓸 수 있으므로 복사본(직접 객체)으로 바꾼 뒤 뺀다.
// 내용 읽기는 본 코드의 src/engine/content-tokens.ts(iterateContentOps), 스트림 풀기는 pdf-lib decodePDFRawStream.
import { PDFArray, PDFDict, PDFName, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream } from "./pdflib.mjs";
import { iterateContentOps } from "../../../src/engine/content-tokens.ts";

const N = (s) => PDFName.of(s);
export const CATEGORIES = { Do: "XObject", Tf: "Font", gs: "ExtGState", sh: "Shading", scn: "Pattern", SCN: "Pattern" };
const MAX_DECODED = 64 * 1024 * 1024;

function decodeStream(s) {
  if (s instanceof PDFRawStream) return decodePDFRawStream(s).decode();
  if (s instanceof PDFStream && typeof s.getContents === "function") return s.getContents();
  throw new Error("스트림이 아님");
}

/** 쪽의 내용 바이트(스트림 여러 개는 줄바꿈으로 잇는다) */
export function pageContentBytes(ctx, node) {
  const c = node.get(N("Contents"));
  const list = [];
  const one = ctx.lookup(c);
  if (one instanceof PDFArray) for (const r of one.asArray()) list.push(ctx.lookup(r));
  else if (one !== undefined) list.push(one);
  const parts = list.map(decodeStream);
  const total = parts.reduce((n, p) => n + p.length + 1, 0);
  if (total > MAX_DECODED) throw new Error("내용이 너무 큼");
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; out[at++] = 0x0a; }
  return out;
}

/** 내용 바이트에서 쓰는 이름을 모은다. 자기 자원 없는 양식 XObject 는 같은 사전으로 따라 들어간다 */
function collectNames(ctx, bytes, resDict, used, visiting, depth, handled) {
  if (depth > 32) throw new Error("양식 XObject 중첩이 너무 깊음");
  for (const op of iterateContentOps(bytes)) {
    const cat = CATEGORIES[op.op];
    if (!cat) continue;
    const nameOperand = op.op === "Tf" ? op.operands.find((o) => o.kind === "name") : op.operands[op.operands.length - 1];
    if (!nameOperand || nameOperand.kind !== "name") continue;
    const name = nameOperand.value;
    used[cat].add(name);
    if (cat === "Font") {
      const font = ctx.lookup(ctx.lookup(resDict.get(N("Font")))?.get?.(N(name)));
      if (font instanceof PDFDict && font.get(N("Subtype")) === N("Type3") && font.get(N("Resources")) === undefined) {
        throw new Error("자원 없는 Type3 글꼴(글리프가 쪽 자원을 씀)");
      }
    }
    if (cat === "XObject") {
      const ref = ctx.lookup(resDict.get(N("XObject")))?.get?.(N(name));
      const xo = ctx.lookup(ref);
      const own = xo instanceof PDFStream ? xo.dict.get(N("Resources")) : undefined;
      // 자기 자원이 없거나, 자기 자원이 바로 이 사전인 양식은 따라 들어간다
      if (xo instanceof PDFStream && xo.dict.get(N("Subtype")) === N("Form") && (own === undefined || ctx.lookup(own) === resDict)) {
        const key = ref instanceof PDFRef ? ref.toString() : null;
        if (key && visiting.has(key)) continue;
        if (key) { visiting.add(key); handled.add(key); }
        collectNames(ctx, decodeStream(xo), resDict, used, visiting, depth + 1, handled);
        if (key) visiting.delete(key);
      }
    }
  }
}

/** 쪽 주석의 모양 스트림들(/AP 의 /N·/D·/R, 상태별 사전 포함) */
function appearanceStreams(ctx, node) {
  const out = [];
  const annots = ctx.lookup(node.get(N("Annots")));
  if (!(annots instanceof PDFArray)) return out;
  const add = (v) => {
    const o = ctx.lookup(v);
    if (o instanceof PDFStream) out.push({ stream: o, ref: v instanceof PDFRef ? v : null });
    else if (o instanceof PDFDict) for (const [, x] of o.entries()) { const s = ctx.lookup(x); if (s instanceof PDFStream) out.push({ stream: s, ref: x instanceof PDFRef ? x : null }); }
  };
  for (const a of annots.asArray()) {
    const ap = ctx.lookup(ctx.lookup(a)?.get?.(N("AP")));
    if (ap instanceof PDFDict) for (const k of ["N", "D", "R"]) if (ap.get(N(k)) !== undefined) add(ap.get(N(k)));
  }
  return out;
}

/** 이 사전을 /Resources 로 가리키는 객체 가운데 남은 쪽·읽은 스트림·쪽 트리 노드·쪽 목록 밖 쪽(껍데기가 될 것)이 아닌 것 */
function otherUsers(doc, dict, users, handled) {
  const ctx = doc.context;
  const userRefs = new Set(users.map((p) => p.ref.toString()));
  const out = [];
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    const d = obj instanceof PDFStream ? obj.dict : obj instanceof PDFDict ? obj : null;
    if (!d) continue;
    const r = d.get(N("Resources"));
    if (r === undefined || ctx.lookup(r) !== dict) continue;
    const key = ref.toString();
    const type = d.get(N("Type"));
    if (userRefs.has(key) || handled.has(key) || type === N("Pages") || type === N("Page")) continue;
    out.push(`${key} ${type?.decodeText?.() ?? d.get(N("Subtype"))?.decodeText?.() ?? "?"}`);
  }
  return out;
}

/** 원본에서 쪽 둘 이상이 쓰는 자원 사전: Map<PDFDict, 쪽 번호[]> */
export function sharedResourceDicts(doc) {
  const ctx = doc.context;
  const users = new Map();
  doc.getPages().forEach((p, i) => {
    const r = ctx.lookup(p.node.getInheritableAttribute(N("Resources")));
    if (r instanceof PDFDict) { if (!users.has(r)) users.set(r, []); users.get(r).push(i); }
  });
  return new Map([...users].filter(([, list]) => list.length >= 2));
}

/**
 * shared: sharedResourceDicts(원본에서 같은 doc 으로 미리 구한 것 — 다시 쓰기 뒤에도 사전 객체는 같다).
 * 결과: { dicts, pruned: 뺀 이름 수, removed: [이름…], unreadable: [원인…] }
 */
export function pruneSharedResources(doc, shared) {
  const ctx = doc.context;
  const pages = doc.getPages();
  const result = { dicts: shared.size, pruned: 0, removed: [], unreadable: [] };
  for (const [dict] of shared) {
    const users = pages.filter((p) => ctx.lookup(p.node.get(N("Resources"))) === dict || ctx.lookup(p.node.getInheritableAttribute(N("Resources"))) === dict);
    const used = { XObject: new Set(), Font: new Set(), ExtGState: new Set(), Shading: new Set(), Pattern: new Set() };
    const handled = new Set(); // 이 사전을 쓰는 것으로 이미 읽은 스트림 ref
    try {
      for (const p of users) {
        collectNames(ctx, pageContentBytes(ctx, p.node), dict, used, new Set(), 0, handled);
        for (const ap of appearanceStreams(ctx, p.node)) {
          const own = ap.stream.dict.get(N("Resources"));
          if (own !== undefined && ctx.lookup(own) !== dict) continue;
          if (ap.ref) handled.add(ap.ref.toString());
          collectNames(ctx, decodeStream(ap.stream), dict, used, new Set(), 1, handled);
        }
      }
      const other = otherUsers(doc, dict, users, handled);
      if (other.length) throw new Error(`쪽·읽은 양식 밖의 객체도 이 사전을 가리킴(${other.slice(0, 3).join(", ")})`);
    } catch (e) {
      result.unreadable.push(e instanceof Error ? e.message : String(e));
      continue;
    }
    for (const cat of Object.keys(used)) {
      const sub = ctx.lookup(dict.get(N(cat)));
      if (!(sub instanceof PDFDict)) continue;
      const drop = sub.keys().filter((k) => !used[cat].has(k.decodeText()));
      if (drop.length === 0) continue;
      const copy = sub.clone(ctx); // 하위 사전을 다른 곳과 나눠 쓸 수 있으므로 복사본에서 뺀다
      for (const k of drop) { copy.delete(k); result.pruned++; if (result.removed.length < 50) result.removed.push(`${cat}/${k.decodeText()}`); }
      dict.set(N(cat), copy);
    }
  }
  return result;
}

/**
 * 쪽 내용이 실제로 그리는 XObject 의 ref(문자열) 모음. 양식 XObject 안은 그 양식의 자원(없으면 쪽 자원)으로 따라간다.
 * 내용을 읽지 못하면 던진다. 남은 쪽들이 그리지 않고 지운 쪽만 그리던 그림을 찾는 데 쓴다(실험 ③의 잔여 검사).
 */
export function drawnXObjects(ctx, node, out = new Set()) {
  const pageRes = ctx.lookup(node.getInheritableAttribute ? node.getInheritableAttribute(N("Resources")) : node.get(N("Resources")));
  const walk = (bytes, res, depth) => {
    if (depth > 32) return;
    const xd = ctx.lookup(res?.get?.(N("XObject")));
    for (const op of iterateContentOps(bytes)) {
      if (op.op !== "Do") continue;
      const name = op.operands[op.operands.length - 1];
      if (name?.kind !== "name") continue;
      const ref = xd?.get?.(N(name.value));
      if (!(ref instanceof PDFRef) || out.has(ref.toString())) continue;
      out.add(ref.toString());
      const xo = ctx.lookup(ref);
      if (xo instanceof PDFStream && xo.dict.get(N("Subtype")) === N("Form")) {
        const own = ctx.lookup(xo.dict.get(N("Resources")));
        walk(decodeStream(xo), own instanceof PDFDict ? own : res, depth + 1);
      }
    }
  };
  walk(pageContentBytes(ctx, node), pageRes, 0);
  return out;
}

/** 범주 하위 사전(/XObject·/Font…)이 간접 객체 하나로 여러 쪽에 나눠 쓰이는 경우의 수 */
export function sharedSubdicts(doc) {
  const ctx = doc.context;
  const users = new Map();
  for (const p of doc.getPages()) {
    const r = ctx.lookup(p.node.getInheritableAttribute(N("Resources")));
    if (!(r instanceof PDFDict)) continue;
    for (const cat of ["XObject", "Font", "ExtGState", "Shading", "Pattern"]) {
      const v = r.get(N(cat));
      if (v instanceof PDFRef) { const k = `${cat}:${v}`; users.set(k, (users.get(k) ?? 0) + 1); }
    }
  }
  return [...users].filter(([, n]) => n >= 2).map(([k, n]) => `${k}×${n}`);
}
