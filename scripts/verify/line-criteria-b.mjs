// 4단계 B 검증(과제 12)의 서식(F-color·F-bold·F-size)·찾아 바꾸기(P) 기준을 문서 하나에서 판정·기록한다(line-child-b.mjs 가 차례로 부른다).
// 원점·색·밀린 끝은 편집 엔진과 따로 짠 PDF.js 펜(line-pen.mjs·line-pen-color.mjs)에서만 읽는다. 엔진 쪽 사실(줄의 단위)은 "어느 글자가 편집 줄인가"를
// 찾는 데만 쓴다(A 의 7② 와 같은 방식 — line-measure.mjs penIndex). 기준 3·4·5·6 은 A 의 판정(flowChecks·mergeFlow)을 B 묶음에 그대로 쓴다.
// 결과 꼴: { status: "PASS"|"FAIL"|"NONE"|"RECORD", count, failures: [{ page, line, reason }], note, ... }
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { join, resolve } from "node:path";
import { findInPage, prepareQuery } from "../../src/core/find.ts";
import { scanSpan } from "../../src/engine/line-format-span.ts";
import { ORIGIN_TOL, checkOutsidePixels, penIndex, PUSH_TOL_PT } from "./line-checks.mjs";
import { compareOrigins, penPages } from "./line-pen.mjs";
import { compareColors } from "./line-pen-color.mjs";
import { editBox, inkNote, inkUnknownLines, unembedded } from "./line-edit-box.mjs";

const PDFJS = resolve(import.meta.dirname, "../../node_modules/pdfjs-dist");
const PATHS = { cMapUrl: `${join(PDFJS, "cmaps")}/`, cMapPacked: true, standardFontDataUrl: `${join(PDFJS, "standard_fonts")}/` };
const verdictOf = (failures, count, extra = {}) => ({ status: count === 0 ? "NONE" : failures.length ? "FAIL" : "PASS", count, failures, ...extra });
const pagesOf = (accepted) => [...new Set(accepted.map((e) => e.page))].sort((a, b) => a - b);
const refusedNote = (batch) => {
  const by = {};
  for (const r of batch.refused) by[r.reason] = (by[r.reason] ?? 0) + 1;
  return Object.keys(by).length ? `받지 않음 ${JSON.stringify(by)}` : "";
};
const fmt = (n) => (Number.isFinite(n) ? n.toFixed(4) : String(n));

/** 줄 단위(엔진 사실)의 첫·끝 글자 → 원본 펜 색인 범위 { a, b }(못 찾으면 null — 판정은 실패 쪽으로) */
export function penRange(pen, units) {
  const glyphs = (units ?? []).filter((u) => u.kind === "glyph");
  if (glyphs.length === 0) return null;
  const a = penIndex(pen, glyphs[0].x, glyphs[0].y, glyphs[0].text), b = penIndex(pen, glyphs.at(-1).x, glyphs.at(-1).y, glyphs.at(-1).text);
  return a < 0 || b < a ? null : { a, b };
}

/**
 * 8.1-1 B(펜만): 글자 수가 같고 모든 원점이 0pt(ORIGIN_TOL) 안, ranges 안 글자는 그 색(color 가 없으면 원래 색), 밖 글자는 원래 색.
 * 밖 글자는 획 색도 원래 색이어야 한다(과제 12 수정 1 — Tr 1·2 줄의 획이 새는 것). 범위 안 글자의 획은 견주지 않는다(굵게·색이 획을 바꾼다).
 * ranges: [{ a, b, color? }](원본 펜 색인). 결과: { pass, reason, colored(새 색을 기대한 글자 수), worst }
 */
export function colorJudge(before, after, ranges) {
  if (before.length !== after.length) return { pass: false, reason: `글자 수 ${before.length} → ${after.length}`, colored: 0, worst: Infinity };
  const want = new Map(), inRange = new Set();
  for (const r of ranges) for (let k = r.a; k <= r.b; k++) { inRange.add(k); if (r.color !== undefined) want.set(k, r.color); }
  const origins = compareOrigins(before, after, { map: (k) => k, tol: ORIGIN_TOL });
  const colors = compareColors(before, after, { map: (k) => k, expect: (k) => want.get(k) ?? null, strokeFixed: (k) => !inRange.has(k) });
  const reasons = [];
  if (!origins.same) reasons.push(`원점 최대 ${fmt(origins.worst)}pt(글자 ${origins.firstDiff})`);
  if (!colors.same) reasons.push(`색 어긋남 ${colors.wrong.length}+(글자 ${colors.firstDiff}: 기대 ${colors.wrong[0].want} · 읽음 ${colors.wrong[0].got})`);
  return { pass: reasons.length === 0, reason: reasons.join(", "), colored: want.size, worst: origins.worst };
}

const unit = (g) => {
  const len = Math.hypot(g.ex - g.x, g.ey - g.y);
  return len > 1e-9 ? [(g.ex - g.x) / len, (g.ey - g.y) / len] : [1, 0];
};

/**
 * 크기 밀기(펜만): 줄 [a, b] 를 배율 k 로 — 첫 글자 원점 그대로(ORIGIN_TOL), 다른 줄(그리고 others 범위 밖) 글자 원점 0pt, 밀린 끝이 기대와 0.1pt 안.
 * 기대 길이(줄 방향) = Σ(k × 글자 폭 + 간격 몫(Tc·Tw — 배율 없음, 계획 D8)) + Σ 틈 × k(같은 찍기 명령의 틈은 TJ 숫자, 찍기 명령 사이 틈은 줄 안 Td —
 * 과제 5 수정 2 가 낱말 틈도 k 배로 다시 적는다, src/engine/line-format-size.ts 머리말). "원본 폭 × k" 를 펜에서 나눠 셈한 것이다.
 * 결과: { pass, reason, first, outside, end: { want, got } }
 */
export function sizeJudge(before, after, { a, b, k }, others = []) {
  if (before.length !== after.length) return { pass: false, reason: `글자 수 ${before.length} → ${after.length}`, first: Infinity, outside: Infinity, end: null };
  const dir = unit(before[a]);
  const along = (dx, dy) => dx * dir[0] + dy * dir[1];
  const moved = (i) => Math.max(Math.abs(after[i].x - before[i].x), Math.abs(after[i].y - before[i].y));
  const skip = (i) => (i >= a && i <= b) || others.some((r) => i >= r.a && i <= r.b);
  let want = 0, outside = 0;
  for (let i = a; i <= b; i++) {
    const g = before[i];
    want += k * g.w + (along(g.ex - g.x, g.ey - g.y) - g.w);
    if (i < b) want += along(before[i + 1].x - g.ex, before[i + 1].y - g.ey) * k;
  }
  for (let i = 0; i < before.length; i++) if (!skip(i)) outside = Math.max(outside, moved(i));
  const got = along(after[b].ex - after[a].x, after[b].ey - after[a].y), first = moved(a);
  const reasons = [];
  if (first > ORIGIN_TOL) reasons.push(`첫 글자 원점 ${fmt(first)}pt`);
  if (outside > ORIGIN_TOL) reasons.push(`다른 줄 글자 원점 최대 ${fmt(outside)}pt`);
  if (Math.abs(got - want) > PUSH_TOL_PT) reasons.push(`밀린 끝 ${fmt(got)} ≠ 기대 ${fmt(want)}pt`);
  return { pass: reasons.length === 0, reason: reasons.join(", "), first, outside, end: { want, got } };
}

/** 묶음의 편집 쪽마다 원본·결과 펜과 편집 줄의 펜 범위. 범위를 못 찾은 편집은 failures 에 */
async function penSets(doc, job, batch, original) {
  const pages = pagesOf(batch.accepted);
  const [before, after] = [await penPages(original, pages, job.password), await penPages(batch.saved.bytes, pages, job.password)];
  const failures = [], ranged = new Map();
  for (const page of pages) {
    const list = [];
    for (const e of batch.accepted.filter((x) => x.page === page)) {
      const r = penRange(before.get(page), doc.units.get(`${page}:${e.line}`));
      if (r === null) failures.push({ page: page + 1, line: e.line, reason: "편집 줄의 펜 글자를 찾지 못함" });
      else list.push({ ...r, e });
    }
    ranged.set(page, list);
  }
  return { pages, before, after, failures, ranged };
}

const tagFailures = (batch, ok) => batch.accepted.filter((e) => !ok(e.verdict.tags)).map((e) => ({ page: e.page + 1, line: e.line, reason: `갈래 ${JSON.stringify(e.verdict.tags)}` }));

/** 줄 밖 화소 차가 실패가 되는 채널 차(0~255) — 이것을 넘어야 실패(1/255 는 안티에일리어스 한 단계, 조정자 판정) */
const PIXEL_FAIL_ABOVE = 1;

/**
 * 1 B 의 줄 밖 화소(조정자 판정 — 스펙 기준 3 의 판정은 펜 원점, 화소는 보조 기록): checkOutsidePixels 의 쪽 행 → { failures, records }.
 * 렌더러마다 다른 화소가 있으면 기록 행(쪽·렌더러·화소 수·채널 차 최대), 채널 차 최대가 PIXEL_FAIL_ABOVE 를 넘거나 그리지 못했으면(-1) 실패
 */
export function outsidePixelVerdict(rows) {
  const failures = [], records = [];
  for (const r of rows) {
    for (const [renderer, count, max] of [["PDF.js", r.pdfjs, r.pdfjsMax], ["poppler", r.poppler, r.popplerMax]]) {
      if (count === 0) continue;
      if (count < 0 || max > PIXEL_FAIL_ABOVE) failures.push({ page: r.page, line: null, reason: count < 0 ? `상자 밖 화소: ${renderer} 로 그리지 못함` : `상자 밖 화소 ${renderer} ${count}화소 · 최대 차 ${max}/255` });
      else records.push({ page: r.page, renderer, count, max });
    }
  }
  return { failures, records };
}

/**
 * 1 B(통과 기준): 색만 — 갈래 [](그대로), 원점(ORIGIN_TOL — 따로 짠 PDF.js 펜), 편집 줄은 새 색·밖은 그대로(펜). 편집 상자(줄 잉크 상자 — line-edit-box.mjs) 밖 화소(PDF.js·poppler)는
 * 보조 기록이고 채널 차가 1/255 를 넘을 때만 실패(outsidePixelVerdict). 기록에는 그 쪽 펜 원점의 최대 차를 함께 적는다(원인 — 찍기 가르기 뒤 펜 누적의
 * 부동소수 차가 안티에일리어스 한 단계로 보이는 것인지). 내장 안 된 폰트 줄을 따로 센다
 */
export async function colorCriterion(doc, job, batch, original) {
  if (!batch.saved) return verdictOf([], 0, { note: refusedNote(batch) });
  const failures = tagFailures(batch, (t) => t.length === 0);
  const s = await penSets(doc, job, batch, original);
  failures.push(...s.failures);
  let colored = 0;
  const worstOf = new Map();
  for (const page of s.pages) {
    const r = colorJudge(s.before.get(page), s.after.get(page), s.ranged.get(page).map((x) => ({ a: x.a, b: x.b, color: x.e.format.color })));
    colored += r.colored;
    worstOf.set(page + 1, r.worst);
    if (!r.pass) failures.push({ page: page + 1, line: null, reason: r.reason });
  }
  const boxes = s.pages.map((index) => ({ index, boxes: batch.accepted.filter((e) => e.page === index).map((e) => editBox(doc, index, e.line)).filter(Boolean) }));
  const pixels = await checkOutsidePixels({ ref: doc.bare, out: batch.saved, password: job.password, pages: boxes, workDir: job.workDir });
  const px = outsidePixelVerdict(pixels.detail.pages);
  const inkUnknown = inkUnknownLines(doc, batch.accepted);
  failures.push(...px.failures);
  const pixelRecords = px.records.map((r) => ({ ...r, penWorst: worstOf.get(r.page) ?? null }));
  const plain = batch.accepted.filter((e) => unembedded(doc, e)).length;
  const pxNote = pixelRecords.map((r) => `${r.page}쪽 ${r.renderer} ${r.count}화소·최대 ${r.max}/255(펜 원점 최대 차 ${Number.isFinite(r.penWorst) ? r.penWorst.toExponential(1) : "모름"}pt)`).join(", ");
  return verdictOf(failures, batch.accepted.length, {
    colored, unembedded: plain, inkUnknown, pixelRecords,
    note: [refusedNote(batch), `새 색 글자 ${colored}`, plain ? `내장 안 된 폰트 줄 ${plain}` : "", inkNote(inkUnknown), pxNote ? `줄 밖 화소 기록: ${pxNote}` : ""].filter(Boolean).join(" · "),
  });
}

/** 굵게 자리(기록 — 실패는 보고): 갈래 [bold], 모든 원점 0pt, 채움 색 그대로(펜) — 엔진 D10 ③ 을 따로 짠 읽기로 */
export async function boldCriterion(doc, job, batch, original) {
  if (!batch.saved) return verdictOf([], 0, { note: refusedNote(batch) });
  const failures = tagFailures(batch, (t) => t.length === 1 && t[0] === "bold");
  const s = await penSets(doc, job, batch, original);
  for (const page of s.pages) {
    const r = colorJudge(s.before.get(page), s.after.get(page), s.ranged.get(page).map((x) => ({ a: x.a, b: x.b })));
    if (!r.pass) failures.push({ page: page + 1, line: null, reason: r.reason });
  }
  return verdictOf(failures, batch.accepted.length, { note: refusedNote(batch) });
}

/** 크기 밀기(통과 기준): 갈래에 shifted, 편집 줄마다 sizeJudge(같은 쪽의 다른 편집 줄은 "다른 줄"에서 뺀다) */
export async function sizeCriterion(doc, job, batch, original) {
  if (!batch.saved) return verdictOf([], 0, { note: refusedNote(batch) });
  const failures = tagFailures(batch, (t) => t.includes("shifted"));
  const s = await penSets(doc, job, batch, original);
  failures.push(...s.failures);
  let worstEnd = 0;
  for (const page of s.pages) {
    const list = s.ranged.get(page);
    for (const x of list) {
      const r = sizeJudge(s.before.get(page), s.after.get(page), { a: x.a, b: x.b, k: x.e.format.scale }, list.filter((y) => y !== x));
      if (r.end) worstEnd = Math.max(worstEnd, Math.abs(r.end.got - r.end.want));
      if (!r.pass) failures.push({ page: page + 1, line: x.e.line, reason: `×${x.e.format.scale}: ${r.reason}` });
    }
  }
  const overflow = batch.accepted.filter((e) => e.verdict.overflow).length;
  return verdictOf(failures, batch.accepted.length, { worstEnd, overflow, note: [refusedNote(batch), `밀린 끝 최대 어긋남 ${fmt(worstEnd)}pt`, `넘침 표시 ${overflow}`].filter(Boolean).join(" · ") });
}

/** 판정 셈(갈래마다 newStats 꼴) → 갈래마다 { total, ok, okRatio, reasons: { 까닭: { count, ratio } } } */
export function rateTable(byKind) {
  const r4 = (n, d) => (d ? Math.round((n / d) * 1e4) / 1e4 : null);
  return Object.fromEntries(Object.entries(byKind).map(([kind, s]) => [kind, {
    total: s.total, ok: s.ok, okRatio: r4(s.ok, s.total),
    reasons: Object.fromEntries(Object.entries(s.refusals).map(([r, n]) => [r, { count: n, ratio: r4(n, s.total) }])),
  }]));
}

/** 서식 거절(format-ops)의 원인 — 엔진의 범위 훑기(scanSpan)가 거절한 첫 명령(과제 5 탐침과 같은 길). 범위를 지나면 "계획" */
export function formatCause(doc, e) {
  const model = doc.models.get(e.page), line = model?.lines[e.line];
  if (!line) return "모형 없음";
  const trace = {};
  const need = { color: e.format.color !== undefined, bold: e.format.bold === true, size: e.format.scale !== undefined };
  const r = scanSpan(model.content, model.read, line.first, line.last, need, line.n, trace);
  return r.ok ? "계획(범위는 받음)" : (trace.cause ?? "?");
}

/** P(기록): 쪽마다 line-replace 결과 → 곳 수, 받은 갈래(그대로·자리 달라짐·지움), 거절 까닭(blocked 는 줄 까닭과 함께), 쪽 수준 까닭 */
export function replaceTally(results) {
  const t = { places: 0, kept: 0, shifted: 0, erased: 0, refused: {}, pageBlocks: {} };
  for (const r of results) {
    if (r.block !== null) { t.pageBlocks[r.block] = (t.pageBlocks[r.block] ?? 0) + 1; continue; }
    for (const p of r.places) {
      t.places++;
      const o = p.outcome;
      if (o?.ok) { const tags = o.verdict.tags; t[tags.includes("shifted") ? "shifted" : tags.includes("erased") ? "erased" : "kept"]++; continue; }
      const key = o === undefined ? "판정 없음" : o.reason === "blocked" ? `blocked:${o.block ?? "(쪽)"}` : o.reason;
      t.refused[key] = (t.refused[key] ?? 0) + 1;
    }
  }
  return t;
}

/** 12 B(기록): 쪽별 { page, screen, engine } → 합과 엔진이 더 적은 쪽·더 많은 쪽 */
export function findDiffSummary(rows) {
  const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
  return { pages: rows.length, screen: sum("screen"), engine: sum("engine"), same: rows.filter((r) => r.screen === r.engine).length, engineFewer: rows.filter((r) => r.engine < r.screen), engineMore: rows.filter((r) => r.engine > r.screen) };
}

/** PDF.js getTextContent 의 { str, hasEOL } — 앱의 찾기 글자 캐시(src/viewer/page-text-cache.ts)가 남기는 두 필드와 같다. 앞 count 쪽(넘으면 문서 끝까지)마다 fn(쪽, 항목) */
export async function eachPageItems(bytes, count, password, fn) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0, ...PATHS, ...(password ? { password } : {}) });
  try {
    const pdf = await task.promise;
    for (let i = 0; i < Math.min(count, pdf.numPages); i++) {
      const page = await pdf.getPage(i + 1);
      const items = (await page.getTextContent()).items.flatMap((it) => ("str" in it && typeof it.str === "string" ? [{ str: it.str, hasEOL: it.hasEOL === true }] : []));
      await fn(i, items);
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
}

/** 12 B(기록): 문서 전체 쪽에서 화면 찾기 셈(PDF.js 글 + findInPage)과 엔진 곳 셈(line-replace judge false) */
export async function findDiffRecord(doc, job, original, query) {
  if (query === null) return { status: "NONE", count: 0, failures: [], note: "되풀이되는 낱말 없음" };
  const q = prepareQuery(query.query), rows = [];
  await eachPageItems(original, doc.pageCount, job.password, async (i, items) => {
    const r = await doc.session.lineReplace("base", i, { query: query.query, replacement: query.replacement, judge: false });
    rows.push({ page: i, screen: findInPage(items, q, i).length, engine: r.places.length });
  });
  const s = findDiffSummary(rows);
  const top = (list) => list.sort((x, y) => Math.abs(y.screen - y.engine) - Math.abs(x.screen - x.engine)).slice(0, 10).map((r) => ({ ...r, page: r.page + 1 }));
  return { status: "RECORD", count: s.pages, failures: [], query: query.query, ...s, engineFewer: top(s.engineFewer), engineMore: top(s.engineMore), fewerPages: s.engineFewer.length, morePages: s.engineMore.length, note: `"${query.query}" 쪽 ${s.pages}: 화면 ${s.screen} · 엔진 ${s.engine} · 같은 쪽 ${s.same} · 엔진이 적은 쪽 ${s.engineFewer.length} · 많은 쪽 ${s.engineMore.length}` };
}

/** N3(기록): 받아진 편집이 둘 이상인 쪽에서 하나씩 빼고 남는 편집으로 line-info → 판정이 null 이 되는(받아지지 않게 된) 남은 편집 수. 많아야 limit 번 */
export async function revertProbe(doc, states, limit = 200) {
  let probes = 0, dropped = 0;
  const cases = [];
  for (const { label, state } of states) {
    for (const [id, edits] of Object.entries(state.lineEdits)) {
      if (edits.length < 2) continue;
      const index = Number(id.split(":")[1]);
      for (const gone of edits) {
        if (probes >= limit) break;
        probes++;
        const rest = edits.filter((e) => e !== gone);
        const info = await doc.session.lineInfo("base", index, rest.map((e) => ({ line: e.line, print: e.print, text: e.text, ...(e.format ? { format: e.format } : {}) })));
        const lost = rest.filter((e) => info.lines.find((l) => l.line === e.line)?.verdict == null).length;
        if (lost > 0) { dropped += lost; cases.push({ batch: label, page: index + 1, removed: gone.line, lost }); }
      }
    }
  }
  return { status: probes ? "RECORD" : "NONE", count: probes, failures: [], dropped, cases: cases.slice(0, 20), note: `되돌려 본 수 ${probes} · 함께 받아지지 않게 된 편집 ${dropped}(경우 ${cases.length})` };
}
