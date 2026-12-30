// 4단계 C 검증(과제 14)의 묶음 G 판정과 고르기 — 순수 함수(시험: line-criteria-c.test.mjs). 엔진·PDF.js 를 부르는 쪽은 glyph-child.mjs(G-a·G-b —
// 기준 8 시험 문서)와 line-child-c.mjs(G-c·G-d — 표본)다. 원점은 모두 편집 엔진과 따로 짠 PDF.js 펜(line-pen.mjs)의 값이다.
import { PDFDict, PDFName, PDFRef } from "@cantoo/pdf-lib";
import { compareOrigins } from "./line-pen.mjs";
import { editableLine } from "./glyph-edit.mjs";
import { mulberry32 } from "./line-picks.mjs";
import { shuffled } from "./line-picks-b.mjs";

/** 기준 8: 새 글자 원점이 정답과 이만큼 안(pt — 스펙 8.1-8), 다시 놓기의 뒤 글자 밀기도 같은 값(스펙 8.1-7 의 0.1pt) */
export const NEW_TOL_PT = 0.1;
/** 원점 0pt 의 부동소수 허용(line-checks-keep.mjs ORIGIN_TOL 과 같은 값) */
export const ZERO_TOL_PT = 1e-3;
/** 문서마다 고르는 G-c 곳 수(브리프 — "문서마다 최대 5") */
export const PLACES_PER_DOC = 5;

const dist = (g, h) => (g === undefined || h === undefined ? Infinity : Math.max(Math.abs(g.x - h.x), Math.abs(g.y - h.y)));

/** 펜 글자를 기준선(y, 0.5pt 안)으로 묶어 위 → 아래 차례의 줄 목록(줄마다 펜 색인 오름차순) */
export function lineGroups(pen) {
  const groups = [];
  for (const g of pen) {
    const row = groups.find((r) => Math.abs(r.y - g.y) < 0.5);
    if (row) row.ks.push(g.k); else groups.push({ y: g.y, ks: [g.k] });
  }
  return groups.sort((p, q) => q.y - p.y).map((r) => r.ks.sort((m, n) => m - n));
}

/**
 * G-a(기준 8)의 원점 판정. a = 원본 펜, b = 정답 펜, saved = 엔진이 A → B 로 고친 저장본 펜(셋 다 같은 쪽), tags = 위 → 아래 줄마다 판정 갈래
 * (고치지 않은 줄은 null). 새 글자 = 원본과 정답의 글이 다른 색인. 원점 유지 줄(shifted 없음)은 줄 글자 모두 원본과 0pt, 다시 놓기 줄은 첫 새 글자
 * 앞은 원본과 0pt·새 글자와 뒤 글자는 정답과 0.1pt, 고치지 않은 줄은 원본과 0pt. 새 글자는 어느 길이든 정답과 0.1pt 안이어야 한다.
 * 결과: { pass, reasons, newCount, newMax, keepMax, pushMax }
 */
export function fixtureJudge(a, b, saved, tags) {
  if (a.length !== b.length || a.length !== saved.length) return { pass: false, reasons: [`글자 수 원본 ${a.length} · 정답 ${b.length} · 저장본 ${saved.length}`], newCount: 0, newMax: Infinity, keepMax: Infinity, pushMax: Infinity };
  const fresh = new Set(a.filter((g, k) => g.text !== b[k].text).map((g) => g.k));
  const rows = lineGroups(a);
  let newMax = 0, keepMax = 0, pushMax = 0;
  rows.forEach((ks, n) => {
    const shifted = tags[n]?.includes("shifted") === true;
    const first = ks.findIndex((k) => fresh.has(k));
    ks.forEach((k, i) => {
      if (fresh.has(k)) newMax = Math.max(newMax, dist(saved[k], b[k]));
      if (shifted && first >= 0 && i >= first) pushMax = Math.max(pushMax, dist(saved[k], b[k]));
      else keepMax = Math.max(keepMax, dist(saved[k], a[k]));
    });
  });
  const reasons = [];
  if (fresh.size === 0) reasons.push("새 글자가 없음");
  if (newMax > NEW_TOL_PT) reasons.push(`새 글자 원점 − 정답 최대 ${newMax.toFixed(4)}pt`);
  if (pushMax > NEW_TOL_PT) reasons.push(`밀린 글자 원점 − 정답 최대 ${pushMax.toFixed(4)}pt`);
  if (keepMax > ZERO_TOL_PT) reasons.push(`다른 글자 원점 − 원본 최대 ${keepMax.toFixed(4)}pt`);
  return { pass: reasons.length === 0, reasons, newCount: fresh.size, newMax, keepMax, pushMax };
}

/** G-b 의 판정 행([{ verdict }]) 셈 — 모두 reject 여야 통과 */
export function judgeTally(rows) {
  const by = { reject: 0, accept: 0, unknown: 0 };
  for (const r of rows) by[r.verdict] = (by[r.verdict] ?? 0) + 1;
  return { total: rows.length, ...by, pass: rows.length > 0 && by.reject === rows.length };
}

/**
 * G-c 고르기(결정적 — line-picks-b.mjs 의 고르게 띄우기를 잇는다): B 의 찍히지 않은 글자 바꾸기(판정만)의 쪽 답 results([{ page, places }])에서
 * glyph-missing(needs 있음) 곳을 쪽마다 섞어 두고, 그런 쪽 가운데 많아야 perDoc 쪽을 고르게 띄워 고른 뒤 한 바퀴에 쪽마다 하나씩 perDoc 곳까지.
 * 결과: [{ page, line, start, end, needs }](쪽 차례)
 */
export function pickGlyphPlaces(results, seed, perDoc = PLACES_PER_DOC) {
  const rng = mulberry32(seed ^ 0x0c14_91f5);
  const pages = (results ?? [])
    .map((r) => ({ page: r.page, places: (r.places ?? []).filter((p) => p.outcome?.ok === false && p.outcome.reason === "glyph-missing" && (p.outcome.needs?.length ?? 0) > 0) }))
    .filter((p) => p.places.length > 0).sort((p, q) => p.page - q.page);
  const m = pages.length;
  const chosen = m <= perDoc ? pages : Array.from({ length: perDoc }, (_, i) => pages[Math.floor((i * m) / perDoc)]);
  const queues = chosen.map((p) => ({ page: p.page, q: shuffled(rng, p.places) }));
  const out = [];
  while (out.length < perDoc && queues.some((x) => x.q.length > 0)) {
    for (const x of queues) if (out.length < perDoc && x.q.length > 0) { const p = x.q.shift(); out.push({ page: x.page, line: p.line, start: p.start, end: p.end, needs: p.outcome.needs }); }
  }
  return out.sort((p, q) => p.page - q.page || p.line - q.line || p.start - q.start);
}

/**
 * 찾을 말이 없는 문서(되풀이되는 낱말이 없음 — 암호 시험 문서 등)의 G-c 고르기: 고칠 수 있는 줄(glyph-edit.mjs editableLine)을 쪽 차례로 고르게 띄워
 * perDoc 줄까지. 결과: [{ page, line, print, text, block }]. 가운데 글자를 찍히지 않은 글자로 바꾸는 일은 glyph-edit.mjs glyphEditFor 가 판정하며 한다
 * (수정 2 — I2: 기준 10·성능과 같은 규칙 — 찍힌 글자면 다음 RARE)
 */
export function pickGlyphLines(pageInfo, perDoc = PLACES_PER_DOC) {
  const lines = (pageInfo ?? []).flatMap((p) => p.lines.filter(editableLine).map((l) => ({ page: p.index, line: l.line, print: l.print, text: l.text, block: l.block })));
  const m = lines.length;
  return m <= perDoc ? lines : Array.from({ length: perDoc }, (_, i) => lines[Math.floor((i * m) / perDoc)]);
}

/** 편집 줄 밖 글자의 원점(G-c — 기준 1): 글자 수가 같아야 하고, ranges([{ a, b }] 원본 펜 색인 — 편집 줄) 밖 글자는 모두 0pt. { pass, worst, reason } */
export function outsideOrigins(before, after, ranges) {
  if (before.length !== after.length) return { pass: false, worst: Infinity, reason: `글자 수 ${before.length} → ${after.length}` };
  const inside = (k) => ranges.some((r) => k >= r.a && k <= r.b);
  const c = compareOrigins(before, after, { map: (k) => (inside(k) ? null : k), tol: ZERO_TOL_PT });
  return { pass: c.same, worst: c.worst, reason: c.same ? "" : `줄 밖 글자 원점 최대 ${c.worst.toFixed(4)}pt(글자 ${c.firstDiff})` };
}

/**
 * 바꾼 곳 [start, end)(UTF-16, 줄 글)의 마지막 글자가 든 단위의 k — 단위 글은 글자 단위의 text, 가상 공백(gap)은 " "(line-picks.mjs unitText 와 같다).
 * 기준 3 ⓐ 의 지운 글자(바꾼 말은 찾을 말과 마지막 글자만 다르다 — line-picks-b.mjs pickQuery). 못 찾으면 null
 */
export function replacedUnitK(units, start, end) {
  let at = 0;
  for (const u of units ?? []) {
    const t = u.kind === "gap" ? " " : u.text;
    if (u.kind === "glyph" && at < end && at + t.length >= end && at >= start) return u.k;
    at += t.length;
  }
  return null;
}

const MPFG = /^MPFg\d+$/;

/** 객체 하나와 그것이 가리키는 간접 객체들의 직렬화 바이트 합(이미 센 번호는 빼고) */
function closureBytes(ctx, root, seen) {
  let bytes = 0;
  const stack = [root];
  while (stack.length > 0) {
    let o = stack.pop();
    if (o instanceof PDFRef) {
      if (seen.has(o.tag)) continue;
      seen.add(o.tag);
      o = ctx.lookup(o);
      if (o === undefined) continue;
      bytes += o.sizeInBytes();
    }
    const dict = o instanceof PDFDict ? o : o?.dict instanceof PDFDict ? o.dict : null;
    if (dict) stack.push(...dict.values());
    else if (typeof o?.asArray === "function") stack.push(...o.asArray());
  }
  return bytes;
}

/** 저장본(pdf-lib 문서)의 새 조각(쪽 /Font 의 MPFg 이름 — D8)이 더한 바이트: { pages(새 조각이 있는 쪽), fonts(이름 수), bytes, perPage } */
export function newSubsetSize(pdf) {
  const ctx = pdf.context, seen = new Set(), perPage = [];
  for (const [i, page] of pdf.getPages().entries()) {
    const fonts = page.node.Resources()?.lookup(PDFName.of("Font"));
    if (!(fonts instanceof PDFDict)) continue;
    const names = fonts.keys().filter((k) => MPFG.test(k.decodeText()));
    if (names.length === 0) continue;
    perPage.push({ page: i, fonts: names.length, bytes: names.reduce((n, k) => n + closureBytes(ctx, fonts.get(k), seen), 0) });
  }
  return { pages: perPage.length, fonts: perPage.reduce((n, p) => n + p.fonts, 0), bytes: perPage.reduce((n, p) => n + p.bytes, 0), perPage };
}
