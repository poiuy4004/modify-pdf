// 5단계 B2 과제 11(스펙 9.1 B2 ②~⑦·공허 검사): 고른 쪽의 B2 값과 문서 수준의 ②④·공허 검사 셈. redact-judge.mjs(쪽)·redact-child.mjs(문서)가 부른다.
// 쪽 기준: b3 ③ 다시 쓴 그림(칸 단언 — 인라인 아닌 것), b5 ⑤ 통째로 지운 그림의 수, b6 ⑥ 인라인(칸 단언·다 덮은 인라인 없음), b7 ⑦ 폼 안 글자(양성 대조 + 남은 수 0).
// 문서 기준: b4 ④ 옛 스트림(그림·SMask 해시 수와 폼 줄), b2 ② 폼 사본(다른 쪽 그대로).
import { PDFName, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { resolve, join } from "node:path";
import { message } from "./box-util.mjs";
import { diffOutside } from "./object-checks.mjs";
import { SCALE } from "./object-criteria.mjs";
import { popplerPage, rasterPdfjs } from "./object-pdf.mjs";
import { WASM } from "./redact-paint.mjs";
import { imagePaints } from "./pdfjs-image-paints.mjs";
import { combine, verdict } from "./redact-criteria.mjs";
import { popplerImageList } from "./redact-decode.mjs";
import { checkFormGone, checkFormOtherPages, formDraws, pageFormCopies } from "./redact-form-checks.mjs";
import { checkWholeCount } from "./redact-image-checks.mjs";
import { imagePageValues } from "./redact-image-page.mjs";
import { hitsOf, popplerWords, streamHash } from "./redact-checks.mjs";
import { VACUITY_PATHS } from "./redact-report.mjs";

const PDFJS = resolve(import.meta.dirname, "../../node_modules/pdfjs-dist");
const PATHS = { cMapUrl: `${join(PDFJS, "cmaps")}/`, cMapPacked: true, standardFontDataUrl: `${join(PDFJS, "standard_fonts")}/` };
/** ② 에서 보는 다른 쪽 수 상한(문서마다) */
export const MAX_OTHER_PAGES = 3;

/** PDF.js 로 문서를 한 번 열어 쪽(0부터)마다 그림 그리기를 내는 책 */
export async function pdfjsBook(bytes, password) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0, ...PATHS, ...WASM, ...(password ? { password } : {}) });
  const doc = await task.promise;
  return {
    async paints(i) { const page = await doc.getPage(i + 1); return { page, paints: await imagePaints(page) }; },
    destroy: () => task.destroy(),
  };
}

const sum = (o) => Object.values(o ?? {}).reduce((s, n) => s + n, 0);
const rowsVerdict = (list, none) => (list.length === 0 ? verdict("SKIP", none) : combine(list));

/** ⑦ 폼 안 글자: 열린 form-line 영역이 있으면 가리기 없는 저장에서 걸친 폼 안 글자 > 0(양성 대조)이고 결과에서 열린 영역에 걸친 폼 안 글자 0 */
function formGlyphVerdict(open, users, bg, og) {
  const idx = open.flatMap((a, i) => (a.kind === "form-line" ? [i] : []));
  if (idx.length === 0) return verdict("SKIP", "열린 form-line 영역 없음");
  if (bg === null) return verdict("SKIP", "그 쪽 글자를 읽지 못함");
  const form = (list) => list.filter((x) => x.inForm);
  const before = hitsOf(form(bg), idx.map((i) => users[i])).union.size;
  if (before === 0) return verdict("INVALID", "양성 대조 실패 — form-line 영역에 걸친 폼 안 글자를 따로 셈해 0", { before });
  if (og === null) return verdict("FAIL", "결과의 글 모형을 읽지 못함");
  const after = hitsOf(form(og), users).union.size;
  return verdict(after === 0 ? "PASS" : "FAIL", after === 0 ? null : `열린 영역에 걸친 폼 안 글자 ${after} 남음`, { before, after });
}

/** 칸 단언 기록(큰 자료를 빼고) */
const brief = (w) => ({ status: w.status, reason: w.reason, humanCheck: w.humanCheck || undefined, format: w.format, inline: w.inline, lossy: w.cls.lossy, inForm: w.origin.inForm, cells: w.cells.length, size: [w.origin.width, w.origin.height], values: { poppler: w.values.poppler ?? null, pdfjs: w.values.pdfjs ?? null }, smask: w.smask?.status ?? (w.smask?.record ? "record" : null), mask: w.mask?.status ?? (w.mask?.record ? "record" : null), reduced: w.reduced, limited: w.values.limited ?? undefined, unchanged: w.unchanged || undefined });

/**
 * 고른 쪽 하나의 B2 값과 판정(b3·b5·b6·b7): io(imagePageValues 의 io), n(쪽 번호), g(기하), users·open(열린 영역 — open[i].user = users[i]),
 * report(저장 보고의 그 쪽), bg·og(글자). 돌려주는 것: { criteria, skipBoxes, lossyBoxes, affected, rewrittenOut, copies, record, vacuity }
 */
export async function b2Page(ctx, io, n, g, open, users, report, bg, og) {
  const criteria = {};
  const sameImage = (o, r) => unchangedDraw(ctx.bareDoc, o.row?.ref, ctx.outDoc, r.row?.ref);
  const v = await imagePageValues({ ...io, sameImage }, n, g, users, open.map((a, i) => ({ kind: a.kind, user: users[i] })));
  const main = v.rewrites.filter((w) => !w.inline), inl = v.rewrites.filter((w) => w.inline);
  const listed = v.listed ? [] : [verdict("FAIL", "pdfimages -list 를 읽지 못함")];
  criteria.b3 = rowsVerdict([...listed, ...main, ...v.problems.map((p) => verdict("FAIL", p))], "일부만 걸친 인라인 아닌 그리기 없음");
  criteria.b5 = checkWholeCount({ reported: sum(report.whole), counted: v.wholeCounted, byReason: report.whole });
  const fullRows = v.inlineFull.map((f) => (f.inlines === 0 ? verdict("INVALID", "양성 대조 실패 — inline-full 영역에 다 든 인라인이 없음") : verdict(f.kept === 0 ? "PASS" : "FAIL", f.kept === 0 ? null : `다 덮은 인라인 ${f.kept} 이 결과에 남음`, f)));
  criteria.b6 = rowsVerdict([...inl, ...fullRows], "일부 걸친 인라인·열린 inline-full 영역 없음");
  criteria.b7 = formGlyphVerdict(open, users, bg, og);
  const fb = formDraws(ctx.bareDoc, n - 1), fo = formDraws(ctx.outDoc, n - 1);
  const copies = fb === null || fo === null ? null : pageFormCopies(fb, fo, ctx.bareHashes);
  const vacuity = pageVacuity(v, report, fb, copies, formTargetsOf(v.rows, bg, users, fb));
  return { criteria, skipBoxes: v.skipBoxes, lossyBoxes: v.lossyBoxes, affected: v.affected, rewrittenOut: v.rewrittenOut, copies, vacuity, record: { rewrites: v.rewrites.map(brief), wholeCounted: v.wholeCounted, whole: report.whole, rewrite: report.rewrite, formCopies: copies && { copies: copies.copies, twice: copies.twice, copied: copies.copied.length } } };
}

/** 공허 검사 셈의 빈 꼴: 길마다 { present(고른 쪽 원본에 그 갈래의 그리기 수 — 기록), target(대상 — 셀 수 없으면 null), stepped(밟은 수) } */
export const emptyVacuity = () => Object.fromEntries(VACUITY_PATHS.map((k) => [k, { present: 0, target: k === "whole.decode-failed" || k === "whole.copy-limit" ? null : 0, stepped: 0 }]));

/**
 * 폼 사본 길의 대상(고침 1 I1 — 원본에서 따로 셈): 열린 영역에 걸친 폼 안 글자(bg — 가리기 없는 저장의 글자, 판정 상자 = D38 상자)가 있는 폼 실행과,
 * 열린 영역과 만나는(다 듦·걸침) 폼 안 그림 그리기(rows — PDF.js 연산 목록)가 있는 폼 실행. 하나마다 { key, depth }(depth > 1 이면 formCopy.nested 에도).
 * 글자의 깊이는 그 실행 번호 차례의 원본 폼 그리기(fb — formDraws 는 엔진 글자 읽기와 같은 앞 차례 깊이 우선)에서, 그리기는 PDF.js 의 깊이에서 읽는다.
 * 같은 폼 실행에 글자와 그림이 함께 걸리면 둘로 센다(두 셈의 실행 번호가 같은 차례라는 보장이 없다 — 대상이 한둘 많아도 판정은 "밟음 > 0" 이라 바뀌지 않는다)
 */
export function formTargetsOf(rows, bg, users, fb) {
  const out = new Map();
  for (const g of bg === null ? [] : hitsOf((bg ?? []).filter((x) => x.inForm), users).per.flat()) out.set(`g${g.formRun}`, { key: `g${g.formRun}`, depth: fb?.[g.formRun - 1]?.depth ?? 1 });
  for (const r of rows) if (r.inForm && r.rel !== null) out.set(`p${r.formRun}`, { key: `p${r.formRun}`, depth: r.formDepth });
  return [...out.values()];
}

/**
 * 쪽 하나의 공허 검사 셈. 대상 = 그 길을 타야 하는 그리기(검증기가 따로 셈 — 열린 영역에 일부만 걸친 원본 그리기의 분류, inline.full 은 열린 영역에 다 든 인라인,
 * formCopy 는 formTargets — 원본에서 셈), 밟은 수 = 칸 단언까지 간 다시 쓰기·결과에서 사라진 다 든 인라인·엔진 whole 셈·결과의 사본 수.
 * present = 고른 쪽 원본에 그 갈래의 그리기가 있는 수(기록 — 고르기가 그 갈래에 닿았는지 보는 값)
 */
export function pageVacuity(v, report, fb, copies, formTargets) {
  const out = emptyVacuity();
  const add = (k, field, n = 1) => { if (out[k][field] !== null) out[k][field] += n; };
  // 풀기 실패·사본 상한(decode-failed·copy-limit)은 풀어 봐야 아는 결과라 검증기가 미리 셀 수 없다 — 그 쪽의 엔진 셈만큼, 지원 형식인데 통째로 지운
  // 일부 걸친 그리기를 rewrite.* 대상에서 뺀다(고침 1 — 합성 문서의 깨진 DCT 가 rewrite.dct 의 공허로 잘못 잡혔다). 그 길 자체는 whole.* 의 밟음으로 센다
  let unpredictable = (report.whole?.["decode-failed"] ?? 0) + (report.whole?.["copy-limit"] ?? 0);
  for (const r of v.rows) {
    const keys = r.cls.inline ? ["inline.half"] : r.cls.format !== null && !r.cls.supported ? ["whole.unsupported"] : r.cls.supported && r.cls.tooLarge ? ["whole.too-large"] : r.cls.paths;
    const excused = r.rel === "partial" && !r.paired && !r.cls.inline && r.cls.paths.length > 0 && unpredictable > 0;
    if (excused) unpredictable--;
    for (const k of keys) { add(k, "present"); if (r.rel === "partial" && !excused) add(k, "target"); }
    if (r.cls.inline) { add("inline.full", "present"); if (r.rel === "inside") { add("inline.full", "target"); if (!r.paired) add("inline.full", "stepped"); } }
  }
  for (const w of v.rewrites) {
    if (w.inline) add("inline.half", "stepped");
    else for (const k of w.cls.paths) add(k, "stepped");
  }
  for (const k of ["decode-failed", "unsupported", "too-large", "copy-limit"]) add(`whole.${k}`, "stepped", report.whole?.[k] ?? 0);
  add("formCopy", "present", (fb ?? []).filter((x) => x.depth === 1).length);
  add("formCopy.nested", "present", (fb ?? []).filter((x) => x.depth > 1).length);
  add("formCopy", "target", formTargets.length);
  add("formCopy.nested", "target", formTargets.filter((t) => t.depth > 1).length);
  const copied = copies?.copied ?? [];
  add("formCopy", "stepped", copies?.copies ?? 0);
  add("formCopy.nested", "stepped", copied.filter((c) => c.depth > 1).reduce((s, c) => s + c.copied, 0));
  return out;
}

/** 쪽들의 공허 검사 셈 합 */
export function addVacuity(list) {
  const out = emptyVacuity();
  for (const v of list) for (const [k, x] of Object.entries(v)) {
    out[k].present += x.present ?? 0;
    if (out[k].target !== null && x.target !== null) out[k].target += x.target;
    out[k].stepped += x.stepped;
  }
  return out;
}

/**
 * 그림 ref("n g")의 /SMask·/Mask 스트림 ref 들. pdfimages -list 의 smask·mask 줄은 마스크 자신이 아니라 부모 그림의 객체 번호를 내므로(poppler 26.08 에서 확인 —
 * 고침 1: 합성 문서의 /Mask 쪽에서 ④ 가 마스크 객체를 보지 못한 것이 드러났다) 사전에서 직접 읽는다
 */
export function maskRefsOf(doc, ref) {
  const [num, gen] = ref.split(" ").map(Number);
  const s = doc.context.lookup(PDFRef.of(num, gen));
  if (!(s instanceof PDFStream)) return [];
  return ["SMask", "Mask"].map((k) => s.dict.get(PDFName.of(k))).filter((v) => v instanceof PDFRef && doc.context.lookup(v) instanceof PDFStream).map((v) => `${v.objectNumber} ${v.generationNumber}`);
}

/** 문서 전체 pdfimages -list(가리기 없는 저장)에서 ref → 그리기 수: 그림·스텐실 줄마다 그 ref 와, 그 그림 사전의 SMask·Mask ref(마스크는 그것을 쓰는 그림의 그리기 수 합) */
function usageOf(path, password, doc) {
  const rows = popplerImageList(path, null, password);
  if (rows === null) return null;
  const use = new Map(), bump = (r) => use.set(r, (use.get(r) ?? 0) + 1);
  for (const r of rows) if (r.ref !== null && r.type !== "smask" && r.type !== "mask") { bump(r.ref); for (const m of maskRefsOf(doc, r.ref)) bump(m); }
  return use;
}

/**
 * 다시 쓰기 사본(과제 12 앞 고침, 그 고침 1 검토 I3 로 좁힘): rewrittenOut = 결과에서 다시 쓴 자리의 그리기마다 { ref(결과 pdfimages 줄), pass(③ 본체 판정이 PASS),
 * masks: [{ ref, pass(그 마스크의 ③ 판정이 PASS — 무손실만, 기록·SKIP 은 아님) }] }. 그리는 객체와 그 마스크 가운데 결과 문서 전체 그리기 수(outUse — 마스크는 부모의 합)가
 * 다시 쓴 자리의 수와 같고(다시 쓴 자리에서만 그림 — 이번 가리기가 만든 사본) 그 모든 자리에서 ③ 이 PASS 한 것만 해시마다 센다.
 * 엔진은 칸 표본이 이미 채움 값인 그리기를 다시 쓰지 않으므로(검토 I5) 그림 전체가 같은 사본은 생기지 않는다. 남는 것은 한 부분만 같은 사본(예: 마스크만 바뀌고
 * 본체 표본은 그대로라 다시 부호화한 본체가 원래와 바이트까지 같음)이고, ③ 이 그 부분을 실제로 견준 것만 뺀다. 사본이 원래 손실 마스크를 그대로 가리키는 잘못은
 * 그 마스크 판정이 기록이라 빼지 않아 ④ 가 FAIL 한다
 */
export function rewriteCopies(outDoc, rewrittenOut, outUse, hashOf = streamHash) {
  const at = new Map(), bump = (r, pass) => { const e = at.get(r) ?? { k: 0, pass: true }; at.set(r, { k: e.k + 1, pass: e.pass && pass }); };
  for (const row of rewrittenOut) {
    if (!row?.ref) continue;
    bump(row.ref, row.pass === true);
    for (const m of maskRefsOf(outDoc, row.ref)) bump(m, row.masks?.some((x) => x.ref === m && x.pass === true) ?? false);
  }
  const out = new Map();
  for (const [ref, e] of at) {
    if (e.k < (outUse.get(ref) ?? 0) || !e.pass) continue; // 다시 쓰지 않은 자리에서도 그린다(사본이 아님)·③ 이 견주지 못한 자리가 있다
    const h = hashOf(outDoc, ref);
    if (h !== null) out.set(h, (out.get(h) ?? 0) + 1);
  }
  return out;
}

/**
 * 바뀐 것 없는 그리기(과제 12 앞 고침 1 검토 I5): 일부 걸친 원래 그리기(oRef — 가리기 없는 저장)와 짝지은 결과 그리기(rRef)가 같은 스트림을 그리는가 — 본체 해시와
 * /SMask·/Mask 해시가 모두 같다. 엔진은 칸 표본이 이미 채움 값이면 그리기를 그대로 둔다. 그런 그리기는 ④ 의 "손댄 그리기"가 아니고(원래 그림이 남는다)
 * ③ 이 원래 칸이 한 값인지 본다. ref 가 없으면(인라인) 거짓
 */
export function unchangedDraw(bareDoc, oRef, outDoc, rRef, hashOf = streamHash) {
  if (!oRef || !rRef) return false;
  const h = hashOf(bareDoc, oRef);
  if (h === null || h !== hashOf(outDoc, rRef)) return false;
  const masks = (doc, ref) => maskRefsOf(doc, ref).map((m) => hashOf(doc, m)).sort().join(",");
  return masks(bareDoc, oRef) === masks(outDoc, rRef);
}

/**
 * ④ 그림 줄의 판정(값만): touched = ref → 이 실행이 손댄 그리기 수(그 ref 의 SMask·Mask 포함), use = ref → 가리기 없는 저장의 문서 전체 그리기 수,
 * hashOf = ref → 해시(없으면 null), before·after = 해시 → 가리기 없는 저장·결과의 스트림 수, copies = 해시 → 이번 다시 쓰기 사본 수(rewriteCopies).
 * 해시마다 (before − (after − copies)) = 사라질 ref 가운데 그 해시인 수. before 0 이면 INVALID
 */
export function checkImageHashes({ touched, use, hashOf, before, after, copies }) {
  const byHash = new Map();
  for (const [ref, k] of touched) {
    const h = hashOf(ref);
    if (h === null) continue;
    const e = byHash.get(h) ?? { refs: [], gone: 0 };
    e.refs.push(`${ref}:${k}/${use.get(ref) ?? 0}`);
    if (k >= (use.get(ref) ?? 0)) e.gone++;
    byHash.set(h, e);
  }
  const rows = [...byHash].map(([h, e]) => ({ refs: e.refs, before: before.get(h) ?? 0, after: after.get(h) ?? 0, copies: copies.get(h) ?? 0, gone: e.gone }));
  const bad = rows.filter((r) => !(r.before > 0));
  if (bad.length > 0) return verdict("INVALID", "양성 대조 실패 — 가리기 없는 저장에서 원래 그림 해시를 찾지 못함", { rows });
  const wrong = rows.filter((r) => r.before - (r.after - r.copies) !== r.gone);
  const same = rows.reduce((s, r) => s + r.copies, 0);
  const text = (r) => `같은 해시 ${r.before} → ${r.after}${r.copies ? `(표본이 같은 다시 쓰기 사본 ${r.copies} 뺌)` : ""}(사라질 것 ${r.gone} — ${r.refs.join(" ")})`;
  return verdict(wrong.length ? "FAIL" : "PASS", wrong.length ? wrong.map(text).join(", ") : null, { hashes: rows.length, gone: rows.reduce((s, r) => s + r.gone, 0), copiesSameBytes: same });
}

/**
 * ④ 그림 줄: 다시 쓰거나 지운 원본 그리기(affected — pdfimages 줄)의 ref 와 그 사전의 SMask·Mask ref 마다, 이 실행이 손댄 그리기 수가 문서 전체 그리기 수 이상이면
 * 사라져야 한다(checkImageHashes). rewrittenOut = 결과에서 다시 쓴 자리의 그리기 줄(표본이 같은 사본을 빼려고 — rewriteCopies)
 */
export function imageHashVerdict(ctx, affected, rewrittenOut = []) {
  if (affected.length === 0) return verdict("SKIP", "다시 쓰거나 지운 그림 없음");
  const use = usageOf(ctx.built.bare.path, ctx.password, ctx.bareDoc);
  if (use === null) return verdict("FAIL", "pdfimages -list(문서 전체)를 읽지 못함");
  const outUse = rewrittenOut.length === 0 ? new Map() : usageOf(ctx.built.out.path, ctx.password, ctx.outDoc);
  if (outUse === null) return verdict("FAIL", "pdfimages -list(결과 문서 전체)를 읽지 못함");
  const touched = new Map();
  for (const row of affected) if (row.ref) for (const ref of [row.ref, ...maskRefsOf(ctx.bareDoc, row.ref)]) touched.set(ref, (touched.get(ref) ?? 0) + 1);
  return checkImageHashes({
    touched, use, hashOf: (ref) => streamHash(ctx.bareDoc, ref), before: ctx.bareHashes, after: ctx.outHashes,
    copies: rewriteCopies(ctx.outDoc, rewrittenOut, outUse),
  });
}

/** 문서 전체 가리기 없는 저장의 폼 그리기: 해시 → 그리는 쪽(0부터) 집합, ref → 그리기 수 */
function formScan(doc) {
  const pages = new Map(), count = new Map();
  for (let j = 0; j < doc.getPageCount(); j++) {
    for (const f of formDraws(doc, j) ?? []) {
      count.set(f.ref, (count.get(f.ref) ?? 0) + 1);
      if (!pages.has(f.hash)) pages.set(f.hash, new Set());
      pages.get(f.hash).add(j);
    }
  }
  return { pages, count };
}

/** ④ 폼 줄의 해시별 줄(checkFormGone): 사본이 된 원래 객체(쪽에서 모두 사본이 된 해시의 그리기 ref)마다 문서 전체 그리기 수와 견주어 사라질 것·남을 것을 센다 */
function formRows(ctx, all, scan) {
  const byRef = new Map(), ambiguous = new Map(), hashOf = new Map();
  for (const c of all) {
    if (!c.all) { ambiguous.set(c.hash, (ambiguous.get(c.hash) ?? 0) + c.copied); continue; }
    for (const ref of c.refs) { byRef.set(ref, (byRef.get(ref) ?? 0) + 1); hashOf.set(ref, c.hash); }
  }
  const rows = new Map();
  const row = (h) => rows.get(h) ?? rows.set(h, { before: ctx.bareHashes.get(h) ?? 0, after: ctx.outHashes.get(h) ?? 0, gone: 0, kept: 0 }).get(h);
  for (const [ref, k] of byRef) {
    const r = row(hashOf.get(ref));
    if (ref !== null && (scan.count.get(ref) ?? 0) <= k) r.gone++;
    else r.kept++;
  }
  for (const [h, k] of ambiguous) row(h).ambiguous = (row(h).ambiguous ?? 0) + k + row(h).gone + row(h).kept;
  return [...rows.values()];
}

/** ② 다른 쪽 하나(0부터)가 가리기 없는 저장과 같은지 — 두 그리개 다른 화소 수(-1 은 그리지 못함)·pdftotext 글 */
async function otherPage(ctx, j) {
  const n = j + 1, { bare, out } = ctx.built;
  const [a, b] = [await rasterPdfjs(bare.bytes, n, SCALE, ctx.password, WASM), await rasterPdfjs(out.bytes, n, SCALE, ctx.password, WASM)];
  const pa = popplerPage(bare.path, n, ctx.password, `${ctx.workDir}/o2a`).raster, pb = popplerPage(out.path, n, ctx.password, `${ctx.workDir}/o2b`).raster;
  const d = (x, y) => (x === null || y === null ? -1 : diffOutside(x, y, []).count);
  const t = (path) => (popplerWords(path, n, ctx.password) ?? []).map((w) => w.text).join(" ");
  return { page: n, pdfjs: d(a, b), poppler: d(pa, pb), text: t(bare.path) === t(out.path) };
}

/** 문서 수준 B2 판정: b4(그림 해시 + 폼 줄), b2(폼 사본의 다른 쪽). judged = 열린 영역이 있는 쪽(0부터), copies = 쪽마다 pageFormCopies, rewrittenOut = 결과의 다시 쓴 자리 그리기 줄 */
export async function b2Doc(ctx, judged, affected, copies, rewrittenOut = []) {
  const criteria = {};
  const all = copies.filter(Boolean).flatMap((c) => c.copied);
  let form = verdict("SKIP", "사본을 뜬 폼 없음"), other = verdict("SKIP", "사본을 뜬 폼 없음"), twice = copies.filter(Boolean).reduce((s, c) => s + c.twice, 0);
  let formRowCount = { rows: 0, ambiguous: 0 };
  if (all.length > 0) {
    try {
      const scan = formScan(ctx.bareDoc), rows = formRows(ctx, all, scan);
      // 고침 1 M5: ④ 폼 줄 가운데 어느 객체인지 몰라 0~ambiguous 범위로만 본 줄(느슨한 곳)의 수를 남긴다
      formRowCount = { rows: rows.length, ambiguous: rows.filter((r) => r.ambiguous !== undefined).length };
      form = checkFormGone({ rows, reportedKept: ctx.built.out.detail?.redactions?.formObjectsKept ?? null });
      const others = [...new Set(all.flatMap((c) => [...(scan.pages.get(c.hash) ?? [])]))].filter((j) => !judged.includes(j)).sort((a, b) => a - b).slice(0, MAX_OTHER_PAGES);
      const list = [];
      for (const j of others) list.push(await otherPage(ctx, j));
      other = checkFormOtherPages(list);
    } catch (e) {
      form = verdict("FAIL", `검사 오류: ${message(e)}`);
    }
  }
  const four = [imageHashVerdict(ctx, affected, rewrittenOut), form].filter((x) => x.status !== "SKIP");
  criteria.b4 = four.length ? combine(four) : verdict("SKIP", "다시 쓴 그림·사본 뜬 폼 없음");
  criteria.b2 = other;
  return { criteria, formTwice: twice, formRows: formRowCount };
}
