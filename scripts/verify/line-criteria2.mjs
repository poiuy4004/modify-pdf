// 4단계 A 검증(과제 15)의 기준 4·5·6(편집 묶음마다 — 모아서 한 판정)·7①②·12 를 문서 하나에서 판정·기록한다(line-child.mjs 가 부른다).
import { PUSH_TOL_PT, penIndex, checkNoOrphanContent, checkOtherPages, checkReadable, checkScreenEqualsSave, forceRelayout, measureGrouping, measurePush, measureRelayout, pdfjsTexts } from "./line-checks.mjs";
import { penPages } from "./line-pen.mjs";
import { savedFirsts, unitFirsts } from "./line-first-origin.mjs";
import { popplerTexts, screenInputs } from "./line-run.mjs";

const pagesOf = (accepted) => [...new Set(accepted.map((e) => e.page))].sort((a, b) => a - b);
const asMap = (texts) => new Map(texts.map((t, i) => [i, t]));

/**
 * 기준 4·5·6(과 ⓑ 닿지 않는 스트림 — 모든 묶음)을 묶음 하나에서 잰다. 결과: { readable, screen, others, orphans } 의 { pass, detail }.
 * byOrigin: 기준 5 의 저장본 줄을 번호·글·원점으로(지문 다름은 기록 — 4단계 B, checkScreenEqualsSave)
 */
export async function flowChecks(doc, job, batch, { pdfjsBefore, layoutBefore }, timed = (_k, fn) => fn(), { byOrigin = false } = {}) {
  const pages = pagesOf(batch.accepted);
  const edits = batch.accepted.map((e) => ({ page: e.page, line: e.line, from: e.from, text: e.text }));
  const readable = await timed("readable", async () => checkReadable(edits, pdfjsBefore, await pdfjsTexts(batch.saved.bytes, pages, job.password), layoutBefore, asMap(popplerTexts(batch.saved.path, job.password, true))));
  const screen = await timed("screen", async () => checkScreenEqualsSave(await withFirsts(doc, job, batch, await screenInputs(doc, batch, job), byOrigin), batch.saved.bytes, job.password, { byOrigin }));
  const others = await timed("others", () => checkOtherPages(doc.bare.bytes, batch.saved.bytes, job.password, new Set(pages)));
  const orphans = await timed("orphans", () => checkNoOrphanContent(batch.saved.bytes, job.password));
  return { readable, screen, others, orphans };
}

/** byOrigin 이면 쪽 입력마다 줄 첫 글자 원점(원본 — doc.units, 저장본 — 다시 읽음)을 붙인다(4단계 B 기준 5 — savedLinesByOrigin) */
async function withFirsts(doc, job, batch, inputs, byOrigin) {
  if (!byOrigin) return inputs;
  const saved = await savedFirsts(batch.saved.bytes, job.password, inputs.map((p) => p.index));
  return inputs.map((p) => ({ ...p, firsts: { before: unitFirsts(doc, p.index), saved: saved.get(p.index) } }));
}

/** 묶음들의 기준 4·5·6 을 하나로: 실패 목록에 묶음 이름을 붙인다 */
export function mergeFlow(results) {
  const pick = (key, failuresOf) => {
    const rows = results.filter((r) => r.flow);
    const failures = rows.flatMap((r) => failuresOf(r.flow[key].detail, r.label));
    const count = rows.reduce((n, r) => n + (key === "readable" ? r.flow.readable.detail.edits : key === "screen" ? r.flow.screen.detail.pages.length : r.flow.others.detail.checked), 0);
    return { status: rows.length === 0 ? "NONE" : failures.length ? "FAIL" : "PASS", count, failures, detail: rows.map((r) => ({ batch: r.label, ...r.flow[key].detail })) };
  };
  const readable = pick("readable", (d, label) => [...d.misses.map((m) => ({ page: m.page + 1, line: m.line, reason: `${label}: PDF.js 글에 새 글 없음 ${JSON.stringify(m.text)}` })), ...d.popplerMisses.map((m) => ({ page: m.page + 1, line: m.line, reason: `${label}: pdftotext 에 새 글 없음 ${JSON.stringify(m.text)}` }))]);
  readable.note = `PDF.js 확인 ${readable.detail.reduce((n, d) => n + d.edits - d.empty, 0)}(원본 글자층에 원래 줄 글이 없던 것 ${readable.detail.reduce((n, d) => n + d.pdfjsOrigMissing, 0)}) · 줄 전부 지움 ${readable.detail.reduce((n, d) => n + d.empty, 0)} · pdftotext 통과 조건 ${readable.detail.reduce((n, d) => n + d.popplerChecked, 0)} · pdftotext 기록만 ${readable.detail.reduce((n, d) => n + d.popplerUnchecked, 0)}`;
  const screen = pick("screen", (d, label) => d.pages.filter((p) => !p.ok).map((p) => ({ page: p.page, line: null, reason: `${label}: 화소 ${p.pixels}, 미리보기 줄 정보 ${p.viaPreview ? "같음" : "다름"}, 저장본 줄 ${p.savedOk ? "같음" : `다름(${p.regroup?.reason ?? ""})`}` })));
  const fallback = screen.detail.flatMap((d) => d.pages).filter((p) => p.subsetFallback === true).length;
  const unknown = screen.detail.flatMap((d) => d.pages).filter((p) => p.subsetFallback === null).length;
  const regrouped = screen.detail.flatMap((d) => d.pages.map((p) => ({ batch: d.batch, ...p }))).filter((p) => p.regroup?.ok);
  screen.regrouped = regrouped.map((p) => ({ batch: p.batch, page: p.page, groups: p.regroup.regrouped }));
  const printDiffs = screen.detail.flatMap((d) => d.pages.filter((p) => p.printDiffs?.length).map((p) => ({ batch: d.batch, page: p.page, lines: p.printDiffs })));
  if (printDiffs.length) screen.printDiffs = printDiffs;
  screen.note = `copy 길에서 subset 으로 넘어간 쪽 ${fallback}(가를 수 없는 쪽 ${unknown} — 바탕에 /Info 없음) · 지움 뒤 다시 묶임 ${regrouped.length}쪽(합쳐진 무리 ${regrouped.reduce((n, p) => n + p.regroup.regrouped, 0)})` +
    (printDiffs.length ? ` · 지문만 다른 줄(기록 — 0.01pt 격자 반 지점의 부동소수 갈림) ${printDiffs.map((p) => `${p.batch} ${p.page}쪽 ${p.lines.length}줄`).join(", ")}` : "");
  const others = pick("others", (d, label) => d.bad.map((b) => ({ page: b.page, line: null, reason: `${label}: 내용 ${b.content ? "같음" : "다름"}, 그림 ${b.images ? "같음" : "다름"}` })));
  const orphanFails = results.filter((r) => r.flow && !r.flow.orphans.pass).map((r) => ({ page: null, line: null, reason: `${r.label}: 닿지 않는 스트림 ${r.flow.orphans.detail.orphans.length}` }));
  return { readable, screen, others, orphanFails };
}

/** 엔진 단위 → 펜 색인(어느 글자인지 찾는 데만 쓴다 — 값은 펜에서 읽는다) */
const penOf = (pen, u) => penIndex(pen, u.x, u.y, u.text);

/** 편집 하나의 7② 측정: 바꾼 단위 at 의 앞 글자·뒤 글자(같은 줄)를 펜에서 찾아 measurePush 로 */
function pushOne(before, after, units, e) {
  const at = e.at[0];
  const first = penOf(before, units[at]);
  if (first < 0) return { status: "NONE", exception: false, why: "바꾼 글자의 펜 짝 없음", checked: 0 };
  const prevUnit = units.slice(0, at).findLast((u) => u.kind === "glyph");
  const follow = units.slice(at + 1).filter((u) => u.kind === "glyph").map((u) => penOf(before, u));
  if (follow.some((i) => i < 0)) return { status: "FAIL", exception: false, why: "뒤 글자의 펜 짝 없음", worst: Infinity, own: null, expected: null, checked: 0 };
  return measurePush(before, after, { first, prev: prevUnit ? penOf(before, prevUnit) : -1, follow, newChars: e.chars });
}

/**
 * 기준 7②: 폭이 다른 찍힌 글자로 바꾼 묶음 — 받은 편집마다 (a) 바꾼 글자 원점 유지 (b) 뒤 글자 민 양 = 구간 길이 차(± 0.1pt). 모두 PDF.js 펜에서.
 * 가상 공백 예외는 따로 세고(기준 밖), 뒤 글자 없는 편집은 NONE. 예외 아닌 편집이 하나도 재지 못하면 NONE
 */
export async function pushCriterion(doc, job, batch, original) {
  if (!batch.saved) return { status: "NONE", count: 0, failures: [] };
  const pages = pagesOf(batch.accepted);
  const [before, after] = [await penPages(original, pages, job.password), await penPages(batch.saved.bytes, pages, job.password)];
  const failures = [], exceptions = [];
  const tally = { pass: 0, fail: 0, none: 0, excPass: 0, excFail: 0, excNone: 0, ownOver: 0 };
  let worst = 0;
  for (const e of batch.accepted) {
    const r = pushOne(before.get(e.page), after.get(e.page), doc.units.get(`${e.page}:${e.line}`), e);
    const key = r.exception ? { PASS: "excPass", FAIL: "excFail", NONE: "excNone" }[r.status] : r.status.toLowerCase();
    tally[key]++;
    const row = { page: e.page + 1, line: e.line, reason: `${r.exception ? `예외(${r.why}) ` : ""}바꾼 글자 이동 ${r.own?.toFixed(3) ?? "—"}pt, 뒤 글자 민 양 − 구간 길이 차 최대 ${Number.isFinite(r.worst) ? r.worst.toFixed(3) : r.worst ?? "—"}pt(구간 길이 차 ${r.expected?.toFixed(3) ?? "—"}pt, 뒤 글자 ${r.checked})${!r.exception && r.why ? ` ${r.why}` : ""}`, own: r.own ?? null, worst: r.worst ?? null };
    if (r.exception) { if (r.status === "FAIL") exceptions.push(row); continue; }
    if (r.status !== "FAIL") continue;
    worst = Math.max(worst, r.worst ?? 0);
    if (r.own !== null && r.own !== undefined && Math.abs(r.own) > PUSH_TOL_PT) tally.ownOver++;
    failures.push(row);
  }
  const by = {};
  for (const r of batch.refused) by[r.reason] = (by[r.reason] ?? 0) + 1;
  const status = tally.fail ? "FAIL" : tally.pass ? "PASS" : "NONE";
  return {
    status, count: batch.accepted.length, failures, exceptions: exceptions.slice(0, 20), tally, worst,
    note: `받음 ${batch.accepted.length} · 기준 통과 ${tally.pass}/실패 ${tally.fail}(바꾼 글자 자신이 0.1pt 넘게 ${tally.ownOver}) · 뒤 글자 없음 ${tally.none} · 가상 공백 예외 ${tally.excPass + tally.excFail + tally.excNone}(맞음 ${tally.excPass}, 어긋남 ${tally.excFail}, 뒤 글자 없음 ${tally.excNone}) · 받지 않음 ${JSON.stringify(by)}`,
  };
}

/** 기준 7①(기록): 같은 글자 다시 치기를 다시 놓기 길로 강제 */
export function relayoutCriterion(doc, picks) {
  const results = picks.map((p) => {
    const model = doc.models.get(p.page);
    const line = model?.lines[p.line];
    return line ? { page: p.page, line: p.line, ...forceRelayout(model, line, p.at[0]) } : { ok: false, reason: "no-model" };
  });
  const m = measureRelayout(results);
  return { status: picks.length ? "RECORD" : "NONE", count: picks.length, failures: [], ...m, note: `다시 놓음 ${m.done}/${m.count} · 넘은 수 ${JSON.stringify(m.over)} · 최대 ${m.max.toFixed(4)}pt · 거절 ${JSON.stringify(m.refused)}` };
}

/** 기준 12(기록): 고른 쪽마다 줄 묶기 */
export function groupingCriterion(doc, popplerBefore) {
  const sum = { lines: 0, wide: [], splits: 0, spaced: 0, agree: 0, spaceOnly: 0 };
  for (const [index, model] of doc.models) {
    const g = measureGrouping(model, popplerBefore.get(index) ?? "", (l) => doc.units.get(`${index}:${l.n}`));
    sum.lines += g.lines; sum.splits += g.splits; sum.spaced += g.spaced; sum.agree += g.agree; sum.spaceOnly += g.spaceOnly;
    sum.wide.push(...g.wide.map((w) => ({ page: index + 1, ...w, text: w.text.slice(0, 80) })));
  }
  return { status: sum.lines ? "RECORD" : "NONE", count: sum.lines, failures: [], ...sum, wideCount: sum.wide.length, wide: sum.wide.slice(0, 20), note: `줄 ${sum.lines} · 0.75em 넘는 가상 공백 줄 ${sum.wide.length} · 같은 기준선 1.5~3em 으로 갈린 이웃 ${sum.splits} · 공백 든 줄 ${sum.spaced} 가운데 pdftotext 와 낱말 나눔 같음 ${sum.agree}, 공백만 다름 ${sum.spaceOnly}` };
}
