// (라) 지운 내용 없음의 객체 단위 검사(최종 검토 I2 — 객체 수 비교를 대신한다): 원본마다 "지운 쪽에서만 닿는" 스트림의 내용 해시와
// 문자열이 결과의 어느 간접 객체에도 없을 것. 남는 쪽은 내용이 부르는 자원 이름만 따라가므로(leak-walk.mjs) 여러 쪽이 나눠 쓰는 자원
// 사전에 매달린 지운 쪽 전용 그림·글꼴도 본다. 같은 내용이 다른 원본(같은 파일의 사본 등)의 남는 쪽에 있으면 누출이 아니다.
// 함께: 결과에서 쪽 나무 밖의 쪽 객체가 빈 껍데기인지, 구조 요소 /Pg 가 결과에 없는 쪽을 가리키지 않는지.
// 3단계 지적 2: "남는 쪽에서 닿는 것"(면제 말뭉치)은 남는 쪽에서 닿는 객체(walkUsed)만이다 — 카탈로그·/Info·XMP 는 넣지 않는다.
// 예전에는 넣어서, 지운 쪽 줄이 문서 제목과 같고 그 줄이 주석·책갈피로 새면 면제되었다. 대신 결과에서 찾을 때 결과의 문서 정보(/Info)·
// 카탈로그 /Metadata 안은 보지 않고, 양식 기본 자리(/AcroForm /DR·/DA)에서 나온 것은 원본 바탕의 같은 자리에 있던 것일 때만 면제한다
// (inventory·formDefaults). 칸 사슬과 구조 요소는 쪽에 딸린 조각으로 양쪽에 넣는다(walkPageAttachments).
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import { PDFArray, PDFDict, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { N, emptyWalked, hexOf, isPage, isStr, walk, walkUsed } from "./leak-walk.mjs";
import { namedDests } from "./pdf-dests.mjs";

const PAGE_SKIP = new Set(["Parent", "P", "Pg"]);
/** 이보다 짧은 스트림·문자열(hex 글자 수)은 우연히 같을 수 있어 보지 않는다 */
const MIN_STREAM_BYTES = 24;
const MIN_STRING_HEX = 20;

const sha = (s) => createHash("sha1").update(s.getContents()).digest("hex");
const describe = (s) => `${String(s.dict.get(N("Type")) ?? "")}${String(s.dict.get(N("Subtype")) ?? "")} ${s.getContents().length}B`;

/** 결과의 AcroForm 사전에서 양식 기본 자리로 따로 모으는 열쇠(inventory) */
const ACRO_FORM_KEYS = new Set(["DA", "DR"]);
/** 칸을 걸을 때 따라가지 않는 열쇠: 다른 위젯(/Kids)·부모·쪽 */
const FIELD_SKIP = new Set(["Kids", "Parent", "P", "Pg"]);

/**
 * 쪽의 위젯이 속한 칸 사슬(/Parent 를 따라 위로)에서 닿는 것을 into 에 더한다. 칸 자신의 값(/T·/DA·/V 등)만 보고 /Kids 는 따라가지 않는다 —
 * 같은 칸의 다른 위젯(지운 쪽에 있을 수 있다)을 남는 쪽 몫으로 세지 않기 위해서다. 남는 위젯의 부모 칸은 결과에 남는 것이 맞다
 * (stage2-rich 의 칸 43 — 3단계 과제 0 의 ZIP 조사)
 */
function walkFieldChains(c, page, into) {
  const annots = c.lookup(page.get(N("Annots")));
  if (!(annots instanceof PDFArray)) return;
  for (const a of annots.asArray()) {
    let field = c.lookup(c.lookup(a) instanceof PDFDict ? c.lookup(a).get(N("Parent")) : undefined);
    for (let depth = 0; field instanceof PDFDict && depth < 32; depth++) {
      walk(c, [field], FIELD_SKIP, into);
      field = c.lookup(field.get(N("Parent")));
    }
  }
}

/** 구조 요소 자신의 값만 볼 때 따라가지 않는 열쇠: 아이(/K)·부모(/P)·쪽(/Pg)·다른 요소(/Ref) */
const STRUCT_SKIP = new Set(["K", "P", "Pg", "Parent", "Ref"]);
/** 구조 나무를 훑는 한도(diagnose.ts 의 양식 칸 한도와 같은 크기) */
const STRUCT_MAX_NODES = 100_000;
const STRUCT_MAX_DEPTH = 64;

/**
 * 구조 나무(/StructTreeRoot)의 요소마다 그 요소가 걸친 쪽(자기 /Pg 와 아이 — 하위 요소·표시 내용 참조·객체 참조 — 의 /Pg)
 * → [{ elem, pages: Set<쪽 사전> }]. 한도를 넘으면 거기까지만 본다(검사가 덜 볼 뿐 오탐은 만들지 않는다)
 */
function structElements(pdf) {
  const c = pdf.context;
  const out = [];
  const memo = new Map();
  const visit = (ref, depth) => {
    const elem = c.lookup(ref);
    if (!(elem instanceof PDFDict) || depth > STRUCT_MAX_DEPTH || memo.size >= STRUCT_MAX_NODES) return new Set();
    const known = memo.get(elem);
    if (known !== undefined) return known;
    const pages = new Set();
    memo.set(elem, pages);
    const own = c.lookup(elem.get(N("Pg")));
    if (own instanceof PDFDict) pages.add(own);
    const k = c.lookup(elem.get(N("K")));
    for (const kid of k instanceof PDFArray ? k.asArray() : k === undefined ? [] : [elem.get(N("K"))]) {
      const kd = c.lookup(kid);
      if (!(kd instanceof PDFDict)) continue;
      const type = kd.get(N("Type"));
      if (type === N("MCR") || type === N("OBJR")) { const pg = c.lookup(kd.get(N("Pg"))); if (pg instanceof PDFDict) pages.add(pg); }
      else for (const pg of visit(kid, depth + 1)) pages.add(pg);
    }
    if (elem.has(N("S"))) out.push({ elem, pages });
    return pages;
  };
  const root = c.lookup(pdf.catalog.get(N("StructTreeRoot")));
  if (root instanceof PDFDict) {
    const k = c.lookup(root.get(N("K")));
    for (const kid of k instanceof PDFArray ? k.asArray() : k === undefined ? [] : [root.get(N("K"))]) visit(kid, 0);
  }
  return out;
}

/**
 * 원본 pdf 의 쪽 묶음(on: 쪽 번호 → 참이면 그 쪽)에 딸린 문서 수준 조각을 into 에 더한다: 그 쪽 위젯의 칸 사슬(walkFieldChains), 그리고
 * 구조 요소 자신의 값(STRUCT_SKIP 밖 — /ActualText·/Alt·/T 등). 구조 요소는 which 가 "kept" 면 남는 쪽에 하나라도 걸친 것,
 * "removed" 면 걸친 쪽이 모두 지운 쪽인 것(스펙 7장의 받아들인 한계 — 걸친 요소 — 는 남는 쪽 몫이 된다). 3단계 과제 0 검토 M1
 */
function walkPageAttachments(pdf, kept, which, into) {
  const c = pdf.context;
  const pages = pdf.getPages();
  const keptNodes = new Set(pages.filter((_, i) => kept.has(i)).map((p) => p.node));
  pages.forEach((p, i) => { if (kept.has(i) === (which === "kept")) walkFieldChains(c, p.node, into); });
  for (const { elem, pages: on } of structElements(pdf)) {
    if (on.size === 0) continue;
    const touchesKept = [...on].some((pg) => keptNodes.has(pg));
    if (touchesKept === (which === "kept")) walk(c, [elem], STRUCT_SKIP, into);
  }
}

/**
 * 원본 pdf 에서 남는 쪽(kept: 쪽 번호 집합)에서 닿는 것(내용이 부르는 자원만 — walkUsed)과 그 쪽에 딸린 칸 사슬·구조 요소
 * (walkPageAttachments). 문서 수준(카탈로그·/Info·XMP)은 넣지 않는다
 */
function keptReach(pdf, kept, cache) {
  const c = pdf.context;
  const into = emptyWalked();
  pdf.getPages().forEach((p, i) => {
    if (!kept.has(i)) return;
    // 물려받은 자원은 쪽 사전에 없으므로 그 자원 사전과 내용을 쥔 임시 사전으로 함께 걷는다
    const inherited = p.node.get(N("Resources")) === undefined ? p.node.Resources() : undefined;
    const roots = inherited ? [p.node, c.obj({ Resources: inherited, Contents: p.node.get(N("Contents")) ?? c.obj([]) })] : [p.node];
    walkUsed(c, roots, PAGE_SKIP, into, cache);
  });
  walkPageAttachments(pdf, kept, "kept", into);
  return into;
}

/** 원본에서 뺀 쪽에서만 닿는 스트림(내용 해시 → 설명)·문자열(hex), 그리고 남는 쪽에서 닿는 것의 해시·문자열 */
export function exclusiveOf(pdf, kept) {
  const c = pdf.context;
  const keptW = keptReach(pdf, kept, new Map());
  const removedW = emptyWalked();
  pdf.getPages().forEach((p, i) => { if (!kept.has(i)) walk(c, [p.node], PAGE_SKIP, removedW); });
  // 지운 쪽 위젯의 칸 사슬과 지운 쪽에만 걸친 구조 요소 — 남는 쪽 몫(keptW)과 겹치는 것은 아래에서 빠진다
  walkPageAttachments(pdf, kept, "removed", removedW);
  const keptHashes = new Set([...keptW.streams].map(sha));
  const hashes = new Map();
  for (const s of removedW.streams) {
    if (keptW.streams.has(s) || s.getContents().length < MIN_STREAM_BYTES) continue;
    const h = sha(s);
    if (!keptHashes.has(h)) hashes.set(h, describe(s));
  }
  const strings = new Set([...removedW.strings].filter((x) => x.length >= MIN_STRING_HEX && !keptW.strings.has(x)));
  // 이름 있는 목적지의 이름은 이름 집합 비교(targets)가 따로 본다
  const keptStrings = new Set(keptW.strings);
  for (const k of namedDests(pdf).keys()) keptStrings.add(Buffer.from(k, "latin1").toString("hex"));
  return { hashes, strings, keptHashes, keptStrings };
}

/** 스트림을 풀어 본 바이트(pdf-lib 로 못 풀면 Flate 를 끝까지 풀리는 데까지, 그것도 안 되면 날바이트) */
function opened(s) {
  try {
    return Buffer.from(s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents());
  } catch {
    try { return inflateSync(s.getContents(), { finishFlush: 2 }); } catch { return Buffer.from(s.getContents()); }
  }
}

/**
 * 원본들의 남는 쪽에서 닿는 것의 내용(그림 밖 스트림을 푼 것과 문자열). 지운 쪽의 줄이 결과 "파일 안에서만" 나왔을 때 그 줄이
 * 여기에도 있으면 남는 쪽의 몫이다(예: 남는 그림의 Illustrator 사사로운 자료 속 `pgmk.registration` 의 "registration")
 */
export function keptContents(files) {
  const out = [];
  for (const f of files) {
    const w = keptReach(f.pdf, f.kept, new Map());
    for (const s of w.streams) if (s.dict.get(N("Subtype")) !== N("Image")) out.push(opened(s));
    for (const h of w.strings) out.push(Buffer.from(h, "hex"));
  }
  return out;
}

/** root 에서 닿는 간접 객체들(쪽 객체 안과 /Parent·/P·/Pg 는 따라가지 않는다) */
function reachableObjects(c, root) {
  const out = new Set();
  const stack = [root];
  while (stack.length > 0) {
    let o = stack.pop();
    if (o instanceof PDFRef) {
      o = c.lookup(o);
      if (o === undefined || out.has(o) || isPage(o)) continue;
      out.add(o);
    }
    const d = o instanceof PDFStream ? o.dict : o;
    if (d instanceof PDFDict) for (const [k, v] of d.entries()) { if (!PAGE_SKIP.has(k.decodeText())) stack.push(v); }
    else if (d instanceof PDFArray) stack.push(...d.asArray());
  }
  return out;
}

const acroFormOf = (pdf) => {
  const acro = pdf.context.lookup(pdf.catalog.get(N("AcroForm")));
  return acro instanceof PDFDict ? acro : undefined;
};

/**
 * pdf 의 양식 기본 자리 — /AcroForm /DR(양식 기본 자원)·/DA(기본 모양 글) — 에서 닿는 스트림 해시와 문자열(hex).
 * 결과의 이 자리에서 나온 것은 원본 바탕의 이 자리에서 닿는 것과 같을 때만 누출이 아니다(objectLeaks)
 */
export function formDefaults(pdf) {
  const acro = acroFormOf(pdf);
  const roots = acro ? ["DR", "DA"].map((k) => acro.get(N(k))).filter((v) => v !== undefined) : [];
  const w = walk(pdf.context, roots, PAGE_SKIP);
  return { hashes: new Set([...w.streams].map(sha)), strings: w.strings };
}

/**
 * 결과의 간접 스트림 해시(→ 객체 번호)와 문자열(hex)을 두 자리로 나눠 모은다. main: 그 밖의 모든 객체. form: 양식 기본 자리 —
 * /AcroForm /DR 에서 닿는 간접 객체와 AcroForm 사전의 /DR·/DA 값. 문서 정보(/Info)·카탈로그 /Metadata(XMP)는 보지 않는다(스펙 5.2 로
 * 남는 문서 수준 글).
 * 3단계 과제 0: /DR 은 2단계 설계 문서 5.2 표의 「지운 쪽의 내용」 행이 "모든 이름을 쓰는 것으로" 보아 원본의 것을 그대로 남기므로, 지운 쪽
 * 위젯만 쓰던 /DR 글꼴도 결과에 남는다(uscourts-ao240.pdf 의 Times New Roman). /DA 도 남은 칸을 위해 남는다(stage2-rich 나누기 조각의
 * "/F1 10 Tf 0 g"). 그러나 지운 쪽의 그림·글·주석이 이 자리 아래로 옮겨 가면 누출이므로(검토 I1), form 자리는 통째로 빼지 않고
 * 원본 바탕의 같은 자리(formDefaults)와 비교한다.
 */
export function inventory(pdf) {
  const c = pdf.context;
  const main = { hashes: new Map(), strings: new Set() };
  const form = { hashes: new Map(), strings: new Set() };
  const docInfo = new Set([c.lookup(c.trailerInfo.Info), c.lookup(pdf.catalog.get(N("Metadata")))].filter((o) => o !== undefined));
  const acro = acroFormOf(pdf);
  const dr = acro?.get(N("DR"));
  const formObjects = dr === undefined ? new Set() : reachableObjects(c, dr);
  for (const [ref, obj] of c.enumerateIndirectObjects()) {
    if (docInfo.has(obj)) continue;
    const at = formObjects.has(obj) ? form : main;
    if (obj instanceof PDFStream) at.hashes.set(sha(obj), ref.tag);
    const stack = [[obj instanceof PDFStream ? obj.dict : obj, at]];
    while (stack.length > 0) {
      const [o, into] = stack.pop();
      if (isStr(o)) into.strings.add(hexOf(o));
      else if (o instanceof PDFDict) for (const [k, v] of o.entries()) stack.push([v, o === acro && ACRO_FORM_KEYS.has(k.decodeText()) ? form : into]);
      else if (o instanceof PDFArray) for (const v of o.asArray()) stack.push([v, into]);
    }
  }
  return { main, form };
}

/** 쪽 나무 밖 쪽 객체에 열쇠가 남았거나(빈 껍데기가 아님), /Pg 가 결과에 없는 쪽을 가리키는 곳 */
export function strayPages(pdf, liveRefs) {
  const bad = [];
  const live = new Set(liveRefs.map((r) => pdf.context.lookup(r)));
  for (const [ref, obj] of pdf.context.enumerateIndirectObjects()) {
    if (isPage(obj) && !live.has(obj) && obj.keys().length > 1) bad.push(`쪽 나무 밖 쪽 객체 ${ref.tag}(열쇠 ${obj.keys().map(String).join("")})`);
    const d = obj instanceof PDFStream ? obj.dict : obj;
    const pg = d instanceof PDFDict && !isPage(d) ? d.get(N("Pg")) : undefined;
    if (pg instanceof PDFRef && !live.has(pdf.context.lookup(pg))) bad.push(`${ref.tag} 의 /Pg 가 결과에 없는 쪽 ${pg.tag}`);
  }
  return bad;
}

/**
 * originals: [{ file, pdf, kept }] — 결과에 쓰인 원본 파일마다(같은 파일의 사본은 하나로, kept 는 결과에 남은 그 파일의 쪽 번호).
 * originals[0] 은 바탕 문서다: 결과의 /AcroForm 은 바탕의 것이다(끼워 넣은 문서의 양식은 칸으로 가져오지 않고 굳힌다 — build-flatten.ts).
 * → { removedStreams, removedStrings(지운 쪽 전용으로 본 수), streams·strings(결과에서 찾은 누출 설명), stray }
 */
export function objectLeaks(originals, resultPdf, liveRefs) {
  const all = originals.map((o) => ({ file: o.file, removed: o.kept.size < o.pdf.getPageCount(), ...exclusiveOf(o.pdf, o.kept) }));
  const ex = all.filter((e) => e.removed);
  const keptHashes = new Set(all.flatMap((e) => [...e.keptHashes]));
  const keptStrings = new Set(all.flatMap((e) => [...e.keptStrings]));
  const baseForm = originals.length > 0 ? formDefaults(originals[0].pdf) : { hashes: new Set(), strings: new Set() };
  const { main, form } = inventory(resultPdf);
  // 결과에서 h 가 나온 자리(객체 번호). 양식 기본 자리에서 나온 것은 바탕의 같은 자리에 있던 것이면 세지 않는다
  const streamAt = (h) => main.hashes.get(h) ?? (baseForm.hashes.has(h) ? undefined : form.hashes.get(h));
  const stringIn = (x) => main.strings.has(x) || (form.strings.has(x) && !baseForm.strings.has(x));
  const streams = [];
  const strings = [];
  for (const e of ex) {
    for (const [h, d] of e.hashes) { const at = streamAt(h); if (at !== undefined && !keptHashes.has(h)) streams.push(`${e.file}: ${d} @${at}`); }
    for (const s of e.strings) if (stringIn(s) && !keptStrings.has(s)) strings.push(`${e.file}: ${JSON.stringify(Buffer.from(s, "hex").toString("latin1").slice(0, 60))}`);
  }
  const count = (k) => ex.reduce((n, e) => n + e[k].size, 0);
  return { removedStreams: count("hashes"), removedStrings: count("strings"), streams, strings, stray: strayPages(resultPdf, liveRefs) };
}
