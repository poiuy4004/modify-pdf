// 5단계 B3 과제 17 r2 코퍼스(D27): 지우기를 켜면 사라져야 할 원래 값을 저장 전 결과(적용만 한 저장)에서 엔진과 따로 읽는다(pdf-lib 걷기).
// /Info 의 Title·Author·Subject·Keywords 는 늘(D16), 그 밖은 엔진의 말(termList — 자식 안에서만)을 품은 값만: /Info 다른 열쇠, 주석 /Contents·/T·/Subj·/RC(글),
// 위젯과 그 부모 칸의 /V·/DV·/TU·/Contents·/RV(글)·/Opt(고침 1 M9), 책갈피 /Title, OCG /Name, 쪽 레이블 /P, 구조 요소 /Alt·/ActualText·/E. 이름 목적지는 r3 가 본다.
// 너무 짧은 값(공백 뺀 4글자 미만)은 다른 곳과 우연히 같아 쓰지 않는다. 값은 자식 밖으로 내지 않는다 — 보고에는 출처·차례·해시만(GC29).
import { createHash, randomBytes } from "node:crypto";
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRef, PDFString } from "@cantoo/pdf-lib";
import { foldRemnant } from "../../src/core/remnant-text.ts";

const N = (k) => PDFName.of(k);
const INFO_ALWAYS = new Set(["Title", "Author", "Subject", "Keywords"]);
/** 책갈피·레이블 나무 걷기 상한(신뢰하지 않는 표본 — GC18) */
const WALK_MAX = 50_000;

/** 값 하나를 찾을 바이트 꼴: 날 바이트(PDF 문자열 그대로), UTF-16BE, UTF-8, (라틴1 범위면) 라틴1 */
export function valueNeedles(value, raw) {
  const out = [raw, Buffer.from(value, "utf16le").swap16(), Buffer.from(value, "utf8")];
  if (/^[\u0000-ÿ]*$/u.test(value)) out.push(Buffer.from(value, "latin1"));
  return out.map((b) => new Uint8Array(b));
}

/** 보고의 값 해시에 섞는 소금(자식 프로세스마다 새로 — 짧은 값을 낱낱이 대어 되짚지 못하게, 고침 1 M4) */
const SALT = randomBytes(16);
export const valueHash = (value) => createHash("sha256").update(SALT).update(value, "utf8").digest("hex").slice(0, 12);

/** 값을 모으는 도구: add(출처, 주인 참조들, 객체(간접이면 그 참조도 주인), 늘 지우는가) */
function collector(c, terms) {
  const out = [];
  const seen = new Map();
  const add = (source, owners, v, always = false) => {
    const o = c.lookup(v);
    if (!(o instanceof PDFString || o instanceof PDFHexString)) return;
    const value = o.decodeText(), key = `${source}\n${value}`;
    const mine = [...owners, ...(v instanceof PDFRef ? [v] : [])].filter(Boolean);
    if (seen.has(key)) return void seen.get(key).owners.push(...mine); // 같은 값의 다른 주인도 다른 곳 확인에서 뺀다
    if ([...value.replace(/\s/gu, "")].length < 4) return;
    const f = foldRemnant(value).text;
    if (!always && !terms.some((t) => f.includes(t))) return;
    const entry = { source, owners: mine, value, raw: o.asBytes() };
    seen.set(key, entry);
    out.push(entry);
  };
  return { out, add };
}

/** 사슬(/First·/Next — 책갈피) 또는 나무(/Kids — 레이블)를 상한 안에서 걷는다: visit(사전, 그 참조) */
function walk(c, start, next, visit) {
  const stack = [start], seen = new Set();
  while (stack.length > 0 && seen.size < WALK_MAX) {
    const ref = stack.pop();
    const d = c.lookup(ref);
    if (!(d instanceof PDFDict) || seen.has(d)) continue;
    seen.add(d);
    visit(d, ref instanceof PDFRef ? ref : null);
    for (const k of next) { const v = d.get(N(k)); if (v instanceof PDFArray) stack.push(...v.asArray()); else if (v !== undefined) stack.push(v); }
  }
}

/** 주석·칸의 글 열쇠(고침 1 M9 — /RC·/RV 는 글일 때만. 스트림 /RC 는 모으지 않는다) */
const ANNOT_KEYS = ["Contents", "T", "Subj", "RC"];
const FIELD_KEYS = ["V", "DV", "TU", "Contents", "RV"];

/** 칸 /Opt 의 글(항목 또는 [내보낼 값, 보일 값] 짝) */
function optValues(c, add, owners, d) {
  for (const item of c.lookup(d.get(N("Opt")))?.asArray?.() ?? []) {
    const it = c.lookup(item);
    if (it instanceof PDFArray) for (const x of it.asArray()) add("field", owners, x);
    else add("field", owners, item);
  }
}

/** 저장 전 문서(pdf-lib)에서 지우기를 켜면 사라져야 할 값들: [{ source, owners(참조 — 다른 곳 확인에서 뺄 주인), value, raw }] */
export function scrubValues(doc, terms) {
  const c = doc.context, { out, add } = collector(c, terms);
  const infoRef = c.trailerInfo.Info, info = c.lookup(infoRef);
  if (info instanceof PDFDict) for (const [k, v] of info.entries()) add("info", [infoRef], v, INFO_ALWAYS.has(k.decodeText()));
  for (const page of doc.getPages()) {
    for (const a of page.node.lookupMaybe(N("Annots"), PDFArray)?.asArray() ?? []) {
      const d = c.lookup(a);
      if (!(d instanceof PDFDict)) continue;
      const owner = a instanceof PDFRef ? a : page.ref;
      const widget = d.get(N("Subtype"))?.toString() === "/Widget";
      for (const k of widget ? FIELD_KEYS : ANNOT_KEYS) add(widget ? "field" : "annot", [owner], d.get(N(k)));
      if (widget) optValues(c, add, [owner], d);
      const parent = d.get(N("Parent"));
      if (widget && c.lookup(parent) instanceof PDFDict) {
        for (const k of FIELD_KEYS) add("field", [parent], c.lookup(parent).get(N(k)));
        optValues(c, add, [parent], c.lookup(parent));
      }
    }
  }
  const outlines = c.lookup(doc.catalog.get(N("Outlines")));
  if (outlines instanceof PDFDict) walk(c, outlines.get(N("First")), ["First", "Next"], (d, ref) => add("outline", [ref], d.get(N("Title"))));
  const oc = c.lookup(doc.catalog.get(N("OCProperties")));
  for (const g of (oc instanceof PDFDict ? c.lookup(oc.get(N("OCGs"))) : null)?.asArray?.() ?? []) if (c.lookup(g) instanceof PDFDict) add("layer", [g], c.lookup(g).get(N("Name")));
  walk(c, doc.catalog.get(N("PageLabels")), ["Kids"], (d, ref) => {
    const nums = c.lookup(d.get(N("Nums")));
    for (const v of nums instanceof PDFArray ? nums.asArray() : []) if (c.lookup(v) instanceof PDFDict) add("label", [ref ?? c.trailerInfo.Root, v instanceof PDFRef ? v : null], c.lookup(v).get(N("P")));
  });
  for (const [ref, o] of c.enumerateIndirectObjects()) {
    if (o instanceof PDFDict && o.get(N("S")) instanceof PDFName && (o.has(N("P")) || o.has(N("K")))) for (const k of ["Alt", "ActualText", "E"]) add("alt", [ref], o.get(N(k)));
  }
  return out;
}
