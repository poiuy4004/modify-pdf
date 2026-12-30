// 5단계 B2 과제 11(스펙 9.1 B2 ②⑦·④ 폼 줄): 폼 안 글자의 판정 상자(D38 — 엔진의 글자 행렬 없이), 쪽이 그리는 폼의 목록(검증기의 따로 걷기),
// 폼 사본 판정(원래 폼의 해시 수·formObjectsKept·다른 쪽 그대로).
// 폼 목록은 내용의 `/이름 Do` 를 낱말로 찾아(문자열 안의 우연한 글은 자원에 없어 걸러진다) 자원 사전의 /Subtype /Form 으로 풀고 안쪽 폼으로 내려간다(자기 /Resources 가
// 없으면 부른 쪽 자원). 폼은 날바이트 SHA-256 으로 센다 — 원본·결과의 객체 번호가 같다고 가정하지 않는다.
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { pageResources } from "../../src/engine/build-resource-graph.ts";
import { sha256 } from "./object-checks.mjs";
import { contentsOf } from "./object-pdf.mjs";
import { verdict } from "./redact-criteria.mjs";

/** 판정 상자 위·아래 여유(em — 스펙 9.1 B2 ⑦·D38: 위 1.0em·아래 0.25em) */
export const ABOVE_EM = 1.0;
export const BELOW_EM = 0.25;
/** 폼 걷기 깊이 상한 */
export const FORM_WALK_DEPTH = 12;

/**
 * 글자 공간 전진 tx(과제 12 앞 고침 — D38 상자의 글자 방향): (w/1000 × Tfs + Tc + Tw(공백 한 바이트 32 만)) × Th — ISO 32000-1 9.4.4 를 엔진 행렬 없이 따로 셈.
 * g: 엔진 글자({ unit, font: { width, isSpace }, state: { size, tc, tw, hScale } }). 폭을 모르면 w = 0
 */
export function textAdvance(g) {
  const w = g.font.width(g.unit) ?? 0;
  return ((w / 1000) * g.state.size + g.state.tc + (g.font.isSpace(g.unit) ? g.state.tw : 0)) * g.state.hScale;
}

/**
 * D38 상자의 글자 방향·폭·부호(과제 12 앞 고침, 그 고침 1 검토 I4): sign = 글자 공간 전진의 부호, widthPt = 글리프 폭(pt — w × unitPt, 모르면 0),
 * hs = sign(크기 × 가로 배율)(가로 몫 — 폭·FontBBox 가로), vs = sign(크기)(세로 몫 — 위아래 em·FontBBox 세로). 엔진 글자의 unitPt·sizePt 는 절댓값이다
 */
export function formAdvance(g) {
  const { size, hScale } = g.state;
  return { sign: Math.sign(textAdvance(g)) || 1, widthPt: Math.max(0, (g.font.width(g.unit) ?? 0) * g.unitPt), hs: Math.sign(size * hScale) || 1, vs: Math.sign(size) || 1 };
}

/**
 * 폼 안 글자의 판정 상자(D38): 원점·원점 + 전진 선분을 글자 방향의 수직으로 위 ABOVE_EM·아래 BELOW_EM × sizePt 넓힌 상자와, FontBBox(1/1000 글자 공간 —
 * 가로는 unitPt, 세로는 sizePt/1000 배)를 원점 기준으로 옮긴 상자의 합. g: { x, y, ax, ay, sizePt, unitPt }, bb: [x0, y0, x1, y1] 또는 null.
 * adv(과제 12 앞 고침 — samsung-sr-2025-kr): sign = 글자 공간 전진 tx 의 부호(textAdvance — 음수면 전진이 글자 방향의 반대다), widthPt = 글리프 폭(pt, Tc·Tw 없이).
 * 글자 방향 = sign × 전진 방향(그 전에는 전진 방향을 글자 방향으로 써 전진이 음수인 글자의 상자가 원점을 두고 180° 뒤집혔다 — 엔진 판정 상자보다 좁고 엉뚱한 곳).
 * 가로는 [0, 전진]·[0, 폭] 을 모두 담는다(엔진 판정 상자 D5 ① 의 몫 — 4단계 상자의 진행 방향 [min(0, 전진, 폭), max]).
 * 글자 방향 u = 행렬 가로축이고, 그 위의 몫은 부호를 지닌다(검토 I4 — 음수 크기·음수 Tz 면 폭·FontBBox 가 원점 반대쪽, 음수 크기면 위아래도 뒤집힌다).
 * 글자 공간 행렬 자체가 뒤집힌 경우(행렬식 < 0 — 법선이 −n)는 보지 않는다(D38 의 가정 그대로 — 보고에 적음)
 */
export function formGlyphBox(g, bb, adv = { sign: 1, widthPt: 0, hs: 1, vs: 1 }) {
  const len = Math.hypot(g.ax, g.ay), s = adv.sign < 0 ? -1 : 1, hs = adv.hs ?? 1, vs = adv.vs ?? 1;
  const u = len > 0 ? { x: (s * g.ax) / len, y: (s * g.ay) / len } : { x: 1, y: 0 }, n = { x: -u.y, y: u.x };
  const at = (h, v) => ({ x: g.x + h * u.x + v * n.x, y: g.y + h * u.y + v * n.y });
  const pts = [];
  for (const h of [0, s * len, hs * adv.widthPt]) pts.push(at(h, vs * ABOVE_EM * g.sizePt), at(h, -vs * BELOW_EM * g.sizePt));
  if (bb !== null) for (const [h, v] of [[bb[0], bb[1]], [bb[2], bb[1]], [bb[0], bb[3]], [bb[2], bb[3]]]) pts.push(at(hs * h * g.unitPt, (vs * v * g.sizePt) / 1000));
  return [Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y))];
}

const num4 = (ctx, raw) => {
  const a = ctx.lookup(raw);
  if (!(a instanceof PDFArray) || a.size() < 4) return null;
  const v = a.asArray().slice(0, 4).map((x) => ctx.lookup(x));
  return v.every((x) => x instanceof PDFNumber) ? v.map((x) => x.asNumber()) : null;
};
const dictOf = (ctx, d, key) => { const v = ctx.lookup(d?.get(PDFName.of(key))); return v instanceof PDFDict ? v : null; };

/**
 * 글꼴 사전(id "N G R" — 엔진 LineFont.id, 직접 사전이면 null)의 /FontBBox 를 1/1000 글자 공간으로 직접 읽는다(D38): 단순 글꼴 = /FontDescriptor,
 * Type0 = /DescendantFonts[0] 의 서술자, Type3 = 글꼴 사전의 /FontBBox 를 /FontMatrix 로 옮겨 1000 배. 없으면 null
 */
export function fontBBoxOf(ctx, id) {
  const m = /^(\d+) (\d+) R$/u.exec(id ?? "");
  if (m === null) return null;
  const font = ctx.lookup(PDFRef.of(Number(m[1]), Number(m[2])));
  if (!(font instanceof PDFDict)) return null;
  const sub = font.lookup(PDFName.of("Subtype"));
  if (sub === PDFName.of("Type3")) {
    const b = num4(ctx, font.get(PDFName.of("FontBBox"))), fm = ctx.lookup(font.get(PDFName.of("FontMatrix")));
    const mat = fm instanceof PDFArray && fm.size() === 6 ? fm.asArray().map((x) => ctx.lookup(x)).map((x) => (x instanceof PDFNumber ? x.asNumber() : NaN)) : [0.001, 0, 0, 0.001, 0, 0];
    if (b === null || mat.some(Number.isNaN)) return null;
    const pts = [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].map(([x, y]) => [1000 * (mat[0] * x + mat[2] * y + mat[4]), 1000 * (mat[1] * x + mat[3] * y + mat[5])]);
    return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
  }
  let owner = font;
  if (sub === PDFName.of("Type0")) {
    const kids = ctx.lookup(font.get(PDFName.of("DescendantFonts")));
    owner = kids instanceof PDFArray && kids.size() > 0 ? ctx.lookup(kids.get(0)) : null;
  }
  return num4(ctx, dictOf(ctx, owner, "FontDescriptor")?.get(PDFName.of("FontBBox")));
}

const decoded = (s) => (s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents());

/** 내용(bytes)이 자원(res)으로 그리는 폼을 out 에 모은다(안쪽까지 — 깊이 depth 부터). 같은 스트림이 조상에 있으면 내려가지 않는다 */
function walkForms(ctx, res, bytes, depth, ancestors, out) {
  const xo = dictOf(ctx, res, "XObject");
  if (xo === null) return;
  for (const m of Buffer.from(bytes).toString("latin1").matchAll(/\/([^\s/[\]<>(){}%]+)\s*Do\b/gu)) {
    const raw = xo.get(PDFName.of(PDFName.of(m[1]).decodeText()));
    const s = ctx.lookup(raw);
    if (!(s instanceof PDFStream) || s.dict.lookup(PDFName.of("Subtype")) !== PDFName.of("Form")) continue;
    let body = null;
    try { body = decoded(s); } catch { /* 풀지 못한 폼 — 해시만 */ }
    out.push({ hash: sha256(s instanceof PDFRawStream ? s.contents : s.getContents()), contentHash: body === null ? null : sha256(body), ref: raw instanceof PDFRef ? raw.toString() : null, depth });
    if (body !== null && depth < FORM_WALK_DEPTH && !ancestors.includes(s)) walkForms(ctx, dictOf(ctx, s.dict, "Resources") ?? res, body, depth + 1, [...ancestors, s], out);
  }
}

/** 쪽 i(0부터)가 그리는 폼들: [{ hash(날바이트), contentHash(풀린 내용), ref, depth(쪽 수준 1) }]. 읽지 못하면 null */
export function formDraws(doc, i) {
  try {
    const ctx = doc.context, out = [];
    const res = pageResources(ctx, doc.getPage(i).node);
    walkForms(ctx, res, Buffer.concat(contentsOf(doc, i).map((b) => Buffer.from(b))), 1, [], out);
    return out;
  } catch {
    return null;
  }
}

const countBy = (list, key) => { const m = new Map(); for (const x of list) m.set(x[key], (m.get(x[key]) ?? 0) + 1); return m; };

/**
 * 쪽 하나의 폼 사본(원본 bare·결과 out 의 formDraws): 원래 폼(날바이트 해시)마다 줄어든 그리기 수(copied — 사본으로 바뀐 수), 그 폼의 깊이, 그 쪽에서 그 해시를
 * 그리는 원래 객체들(refs — 그리기마다, 겹침 있음)과 모두 사본이 되었는가(all — 아니면 어느 객체인지 모른다), 결과에만 있는 폼(사본)을 풀린 내용으로 묶어
 * 같은 내용 사본이 둘 이상인 묶음 수(twice — 과제 8a 검토 M6 기록)
 */
export function pageFormCopies(bare, out, bareHashes) {
  const b = countBy(bare, "hash"), o = countBy(out, "hash");
  const copied = [];
  for (const [h, n] of b) {
    const k = n - (o.get(h) ?? 0);
    if (k > 0) copied.push({ hash: h, copied: k, all: k === n, depth: Math.max(...bare.filter((x) => x.hash === h).map((x) => x.depth)), refs: bare.filter((x) => x.hash === h).map((x) => x.ref) });
  }
  const fresh = out.filter((x) => !bareHashes.has(x.hash));
  const twice = [...countBy(fresh, "contentHash").values()].filter((n) => n >= 2).length;
  return { copied, copies: fresh.length, twice };
}

/**
 * ④ 폼 줄(개정 1 C1): 사본을 뜬 원래 폼의 날바이트 해시마다 before·after = 가리기 없는 저장·결과의 그 해시 스트림 수, gone = 그 해시의 원래 폼 객체 가운데
 * 사본으로만 그리던 것(문서 전체 그리기 수 ≤ 사본으로 바뀐 수)의 수, kept = 사본을 떴지만 다른 곳에서도 그려 남는 객체 수. 수가 gone 만큼 줄어야 하고(같은 바이트의
 * 다른 객체는 남는다), kept 의 합이 보고 formObjectsKept 와 같아야 한다. ambiguous = 한 쪽에서 같은 바이트의 폼 가운데 일부만 사본이 되어 어느 객체인지 모를 때
 * 그 사본 수 — 줄어든 수가 0~ambiguous 면 통과하고, 그런 줄이 있으면 남는 수는 견주지 않는다. before 0 이면 INVALID
 */
export function checkFormGone({ rows, reportedKept }) {
  const problems = [];
  for (const r of rows) {
    if (!(r.before > 0)) return verdict("INVALID", "양성 대조 실패 — 가리기 없는 저장에서 원래 폼 해시를 찾지 못함", { rows, reportedKept });
    const drop = r.before - r.after;
    if (r.ambiguous !== undefined) { if (drop < 0 || drop > r.ambiguous) problems.push(`원래 폼 수 ${r.before} → ${r.after}(같은 바이트 폼 가운데 사본 ${r.ambiguous})`); }
    else if (drop !== r.gone) problems.push(`원래 폼 수 ${r.before} → ${r.after}(사라질 것 ${r.gone})`);
  }
  const exact = rows.every((r) => r.ambiguous === undefined);
  const kept = rows.reduce((s, r) => s + (r.kept ?? 0), 0);
  if (exact && reportedKept !== null && kept !== reportedKept) problems.push(`남는 원래 폼 ${kept} ≠ 보고 formObjectsKept ${reportedKept}`);
  return verdict(problems.length ? "FAIL" : "PASS", problems.join(", ") || null, { rows, kept: exact ? kept : null, reportedKept });
}

/** ② 같은 원래 폼을 그리는 다른 쪽(rows: [{ page, pdfjs, poppler(다른 화소 수 — -1 은 그리지 못함), text(추출 글이 같은가) }])이 가리기 없는 저장과 같음 */
export function checkFormOtherPages(rows) {
  if (rows.length === 0) return verdict("SKIP", "사본을 뜬 원래 폼을 그리는 다른 쪽이 없음");
  const problems = rows.flatMap((r) => [
    r.pdfjs !== 0 && `${r.page}쪽 PDF.js 다른 화소 ${r.pdfjs}`, r.poppler !== 0 && `${r.page}쪽 poppler 다른 화소 ${r.poppler}`, !r.text && `${r.page}쪽 추출 글이 다름`,
  ]).filter(Boolean);
  return verdict(problems.length ? "FAIL" : "PASS", problems.join(", ") || null, { rows });
}
