// 4단계 C 검증(과제 14)의 표본 차례 — line-child.mjs 가 B 기준 뒤에 같은 자식·같은 세션에서 부른다(문서를 두 번 열지 않는다).
// 입력은 B 의 찍히지 않은 글자 바꾸기(판정만 — line-child-b.mjs replaceBatches 의 missing)의 쪽 답이다. 그 glyph-missing 곳에서:
//  G-c(기준 1·3·4·5·6): 많아야 5곳(line-criteria-c.mjs pickGlyphPlaces)을 대체 글꼴(D16 fallbackFor — 앱의 [다른 글꼴로 넣기]와 같은 fallbackChoice)로
//      [바꾸기] 한 곳(line-replace only + fonts)으로 넣고, 받아진 것을 한 상태에 모아 저장한다. 판정은 A·B 의 것을 그대로 쓴다: 편집 줄 밖 원점 0pt
//      (펜), 지운 코드 횟수(line-criteria.mjs erasedCounts)·닿지 않는 스트림(flowChecks), 읽히는 글(line-readable-b.mjs — G-d pdftotext 포함),
//      화면 = 저장(flowChecks byOrigin), 다른 쪽 불변. 암호 문서면 다시 암호로 열림(cryptCriterion).
//  기록: 받아들임(까닭별), 표본의 glyph-missing 모두를 [모두 바꾸기] 둘째 걸음(app/replace-font-pass.ts fontPass — "다른 글꼴로 넣기" 켬)으로 다시
//      물었을 때 받아지는 비율, 새 조각이 더한 파일 크기(쪽마다 복사 — D7).
// 내장되지 않은 폰트의 줄은 같은 이름 글꼴 길을 흉내 낼 사용자 글꼴이 없어 대체 길로만 잰다(그 곳 수를 적는다).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { putLineEdit, setLineEdits } from "../../src/core/line-edits.ts";
import { fallbackChoice } from "../../src/app/line-font-owned.ts";
import { fontPass } from "../../src/app/replace-font-pass.ts";
import { cryptCriterion, erasedCounts } from "./line-criteria.mjs";
import { flowChecks, mergeFlow } from "./line-criteria2.mjs";
import { newSubsetSize, outsideOrigins, pickGlyphLines, pickGlyphPlaces, replacedUnitK } from "./line-criteria-c.mjs";
import { glyphEditFor } from "./glyph-edit.mjs";
import { penRange } from "./line-criteria-b.mjs";
import { readableRowsB, readableVerdictB } from "./line-readable-b.mjs";
import { penPages } from "./line-pen.mjs";
import { openLib } from "./object-pdf.mjs";
import { seedOf } from "./line-picks.mjs";

const verdictOf = (failures, count, extra = {}) => ({ status: count === 0 ? "NONE" : failures.length ? "FAIL" : "PASS", count, failures, ...extra });

/** 글꼴 선택들이 가리키는 보유 글꼴을 한 번씩 등록한다(앱은 화면이 받은 뒤 withFontRetry 가 등록 — 여기서는 미리) */
function registrar(session) {
  const done = new Set();
  return async (choices) => {
    const keys = [...new Set(choices.map((c) => c.key.slice("owned:".length)))].filter((k) => !done.has(k));
    if (keys.length === 0) return;
    await session.registerOwned(keys);
    keys.forEach((k) => done.add(k));
  };
}

/** 쪽의 편집 목록에 바뀜(줄 단위)을 병합(edit null = 그 줄의 편집을 지움 — 앱의 mergeChanges 와 같은 뜻) */
const merged = (list, changes) => {
  const byLine = new Map(list.map((e) => [e.line, e]));
  for (const c of changes ?? []) { if (c.edit === null) byLine.delete(c.line); else byLine.set(c.line, c.edit); }
  return [...byLine.values()].sort((a, b) => a.line - b.line);
};

/** G-c 의 넣기: 고른 곳마다 [바꾸기] 한 곳. 결과 { accepted, tally, unembedded, state } */
async function insertPicks(doc, query, picks, register) {
  const pageEdits = new Map(), tally = { total: 0, ok: 0, refusals: {} }, accepted = [];
  let unembedded = 0;
  for (const p of picks) {
    const choice = fallbackChoice(p.needs);
    if (p.needs.some((n) => !n.slot.embedded)) unembedded++;
    await register([choice]);
    const fonts = Object.fromEntries(p.needs.map((n) => [n.slot.key, choice]));
    const r = await doc.session.lineReplace("base", p.page, { query: query.query, replacement: query.missing, judge: true, only: { line: p.line, start: p.start, end: p.end }, fonts, edits: pageEdits.get(p.page) ?? [] });
    const o = r.places[0]?.outcome;
    tally.total++;
    if (o?.ok !== true || !r.changes) { const why = o?.reason ?? "no-place"; tally.refusals[why] = (tally.refusals[why] ?? 0) + 1; continue; }
    tally.ok++;
    pageEdits.set(p.page, merged(pageEdits.get(p.page) ?? [], r.changes));
    const edit = pageEdits.get(p.page).find((e) => e.line === p.line);
    const from = doc.pages.find((x) => x.index === p.page)?.lines.find((l) => l.line === p.line)?.text ?? "";
    const k = replacedUnitK(doc.units.get(`${p.page}:${p.line}`), p.start, p.end);
    accepted.push({ page: p.page, line: p.line, print: edit.print, from, text: edit.text, verdict: edit.verdict, font: edit.font, erased: k === null ? [] : [k], tag: choice.tag, fontName: choice.name });
  }
  let state = doc.state;
  for (const [page, list] of pageEdits) state = setLineEdits(state, `base:${page}`, list);
  return { accepted, tally, unembedded, state, pageEdits };
}

/**
 * 찾을 말이 없는 문서(암호 시험 문서 등 — B 의 바꾸기 묶음이 없다)의 G-c 넣기: 고른 줄마다 가운데 글자를 찍히지 않은 글자로 바꾼 편집을 판정해
 * (glyph-edit.mjs glyphEditFor — 찍힌 글자면 다음 RARE, glyph-missing → needs) 대체 글꼴 선택을 실어 다시 판정한다(앱의 [다른 글꼴로 넣기] — 같은 쪽의
 * 앞서 받은 편집을 others 로). 결과는 insertPicks 와 같은 꼴(picked — 실제로 판정한 편집, 고른 곳 표시용)
 */
async function insertLines(doc, lines, register) {
  const tally = { total: 0, ok: 0, refusals: {} }, accepted = [], onPage = new Map(), picked = [];
  let unembedded = 0, state = doc.state;
  const refuse = (why) => { tally.refusals[why] = (tally.refusals[why] ?? 0) + 1; };
  for (const l of lines) {
    tally.total++;
    const others = onPage.get(l.page) ?? [];
    const g = await glyphEditFor(l, (e) => doc.session.lineJudge("base", l.page, e, others));
    if (g === null) { refuse("no-glyph-missing"); continue; }
    const p = { page: l.page, line: l.line, start: g.edit.start, end: g.edit.end, needs: g.needs };
    picked.push(p);
    const choice = fallbackChoice(g.needs);
    if (g.needs.some((n) => !n.slot.embedded)) unembedded++;
    await register([choice]);
    const input = { line: l.line, print: l.print, text: g.edit.text };
    const j = await doc.session.lineJudge("base", l.page, { ...input, font: choice }, others);
    if (!j.ok || j.unchanged) { refuse(j.ok ? "unchanged" : j.reason); continue; }
    tally.ok++;
    const edit = { ...input, text: j.text ?? input.text, font: choice, verdict: j.verdict };
    onPage.set(l.page, [...others, edit]);
    state = putLineEdit(state, `base:${l.page}`, edit);
    const k = replacedUnitK(doc.units.get(`${l.page}:${l.line}`), p.start, p.end);
    accepted.push({ page: l.page, line: l.line, print: l.print, from: l.text, text: edit.text, verdict: j.verdict, font: choice, erased: k === null ? [] : [k], tag: choice.tag, fontName: choice.name });
  }
  return { accepted, tally, unembedded, state, picked };
}

/** 같은 줄에 곳이 둘 이상이면 앞 편집을 덮어쓴 줄 하나로(저장본 판정은 줄마다) */
const lastPerLine = (accepted) => [...new Map(accepted.map((e) => [`${e.page}:${e.line}`, e])).values()].map((e) => ({ ...e, erased: accepted.filter((x) => x.page === e.page && x.line === e.line).flatMap((x) => x.erased) }));

/** 편집 줄 밖 원점(쪽마다) */
async function originsOf(doc, job, batch, original) {
  const pages = [...new Set(batch.accepted.map((e) => e.page))].sort((a, b) => a - b);
  const [before, after] = [await penPages(original, pages, job.password), await penPages(batch.saved.bytes, pages, job.password)];
  const failures = [];
  let worst = 0;
  for (const page of pages) {
    const ranges = batch.accepted.filter((e) => e.page === page).map((e) => penRange(before.get(page), doc.units.get(`${page}:${e.line}`)));
    if (ranges.some((r) => r === null)) { failures.push({ page: page + 1, line: null, reason: "편집 줄의 펜 짝 없음" }); continue; }
    const r = outsideOrigins(before.get(page), after.get(page), ranges);
    worst = Math.max(worst, r.worst);
    if (!r.pass) failures.push({ page: page + 1, line: null, reason: r.reason });
  }
  return verdictOf(failures, batch.accepted.length, { worst, note: `줄 밖 글자 원점 최대 ${Number.isFinite(worst) ? worst.toFixed(4) : worst}pt` });
}

/** 표본의 glyph-missing 모두를 [모두 바꾸기] 둘째 걸음(대체 켬)으로 다시 묻는다 — 기록 */
async function fallbackAll(doc, query, missing, register) {
  const results = new Map(missing.results.map((r) => [r.page, r]));
  const policy = { allowFallback: true, choose: async (needs) => { const c = fallbackChoice(needs); await register([c]); return c; } };
  const ask = async (page, fonts) => { results.set(page, { page, ...(await doc.session.lineReplace("base", page, { query: query.query, replacement: query.missing, judge: true, fonts })) }); };
  await fontPass(new Map([...results].map(([p, r]) => [p, r])), { policy, signal: new AbortController().signal, ask, progress: () => {}, check: () => {} });
  const before = { places: 0 }, after = { places: 0, ok: 0, tags: {}, refusals: {} };
  for (const r of missing.results) before.places += r.places.filter((p) => p.outcome?.ok === false && p.outcome.reason === "glyph-missing").length;
  for (const r of results.values()) {
    for (const p of r.places) {
      const o = p.outcome;
      if (!o) continue;
      after.places++;
      if (o.ok) { after.ok++; for (const t of o.verdict.tags.filter((x) => ["fallback", "imported", "same-name"].includes(x))) after.tags[t] = (after.tags[t] ?? 0) + 1; } else after.refusals[o.reason] = (after.refusals[o.reason] ?? 0) + 1;
    }
  }
  return { glyphMissingBefore: before.places, ...after };
}

/** C 기준 모두. missing = B 의 찍히지 않은 글자 바꾸기(판정만) 묶음, query = 그 찾을 말. tools = line-child.mjs 의 { guarded, withReason, timed } */
export async function runC(doc, job, original, texts, tools, query, missing) {
  const { guarded, withReason, timed } = tools;
  const register = registrar(doc.session);
  const byPlace = Boolean(query && missing?.results);
  const chosen = byPlace ? pickGlyphPlaces(missing.results, seedOf(job.name)) : pickGlyphLines(doc.pages);
  const ins = await timed("c-insert", () => (byPlace ? insertPicks(doc, query, chosen, register) : insertLines(doc, chosen, register)));
  const picks = byPlace ? chosen : ins.picked;
  const criteria = { cAccept: { status: chosen.length ? "RECORD" : "NONE", count: chosen.length, failures: [], tally: ins.tally, unembedded: ins.unembedded, how: byPlace ? "replace-only" : "line-judge", note: `${byPlace ? "고른 곳(바꾸기 한 곳)" : "고른 줄(찾을 말 없음 — 가운데 글자를 찍히지 않은 글자로)"} ${chosen.length}: 받음 ${ins.tally.ok} · 거절 ${JSON.stringify(ins.tally.refusals)} · 내장 안 된 조각 곳 ${ins.unembedded}(대체 길로만)` } };
  let size = null;
  if (ins.accepted.length > 0) {
    const built = await doc.session.build(ins.state);
    const path = join(job.workDir, "c-glyph.pdf");
    writeFileSync(path, built.bytes);
    const batch = { label: "c-glyph", accepted: lastPerLine(ins.accepted), refused: [], state: ins.state, saved: { bytes: built.bytes, path } };
    batch.flow = await timed("c-flow", () => guarded(() => flowChecks(doc, job, batch, texts, timed, { byOrigin: true }))).then((f) => (f.status === "FAIL" ? (batch.flowError = f.reason, null) : f));
    const flow = mergeFlow([batch]), flowErr = batch.flowError ? [{ page: null, line: null, reason: `c-glyph: ${batch.flowError}` }] : [];
    const rows = await timed("c-readable", () => guarded(async () => ({ status: "PASS", rows: await readableRowsB(doc, job, batch, texts, original) })));
    criteria.cOrigins = withReason(await guarded(() => originsOf(doc, job, batch, original)));
    const erase = await guarded(async () => ({ status: "PASS", failures: await erasedCounts(doc, job, batch, original) }));
    const eraseFails = [...(erase.failures ?? []), ...flow.orphanFails, ...flowErr];
    criteria.cErase = withReason(verdictOf(eraseFails, batch.accepted.length, { note: `지운 코드 열 횟수 + 닿지 않는 스트림(${erase.reason ?? "검사함"})` }));
    criteria.cReadable = withReason(rows.rows ? readableVerdictB([{ label: "c-glyph", rows: rows.rows }]) : { status: "FAIL", count: 0, failures: [{ page: null, line: null, reason: `기준 4 ${rows.reason}` }] });
    criteria.cScreen = withReason(flowErr.length ? { ...flow.screen, status: "FAIL", failures: [...flowErr, ...flow.screen.failures] } : flow.screen);
    criteria.cOthers = withReason(flow.others);
    criteria.cCrypt = withReason(await guarded(() => cryptCriterion(job, batch.saved)));
    size = newSubsetSize(await openLib(built.bytes, job.password));
  }
  const all = byPlace ? await timed("c-fallback-all", () => guarded(async () => ({ status: "RECORD", ...(await fallbackAll(doc, query, missing, register)) }))) : { status: "NONE" };
  criteria.cFallbackAll = { status: all.status === "FAIL" ? "FAIL" : all.glyphMissingBefore ? "RECORD" : "NONE", count: all.glyphMissingBefore ?? 0, failures: all.failures ?? [], ...all, note: all.status === "NONE" ? "찾을 말이 없는 문서 — [모두 바꾸기] 둘째 걸음을 물을 곳이 없음" : all.reason ?? `glyph-missing ${all.glyphMissingBefore} → 둘째 걸음 뒤 곳 ${all.places}: 받음 ${all.ok} ${JSON.stringify(all.tags)} · 거절 ${JSON.stringify(all.refusals)}` };
  criteria.cSize = { status: size ? "RECORD" : "NONE", count: size?.pages ?? 0, failures: [], ...(size ?? {}), note: size ? `새 조각 쪽 ${size.pages} · 이름 ${size.fonts} · ${size.bytes}B(쪽당 평균 ${Math.round(size.bytes / Math.max(1, size.pages))}B)` : "" };
  return { criteria, extraC: { picked: picks.map((p) => ({ page: p.page + 1, line: p.line, start: p.start, slots: p.needs?.map((n) => n.slot.baseName) ?? null })), accepted: ins.accepted.map((e) => ({ page: e.page + 1, line: e.line, tags: e.verdict.tags, added: e.verdict.added, fontName: e.verdict.fontName })) } };
}
