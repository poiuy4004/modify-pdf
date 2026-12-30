// 5단계 B1 과제 13: 고른 쪽 하나의 기준 ①~⑤ 와 막힌 쪽 ⑧ 의 값을 모아(redact-checks.mjs) 판정 함수(redact-criteria.mjs)에 넘긴다. redact-child.mjs 가 부른다.
// ctx: { info, password, workDir, base, pages(줄·그림 목록), placed, built: { bare, out }, original·bareDoc·outDoc(pdf-lib), bareGlyphs·outGlyphs(쪽 → 글자),
//        usage(그림 객체별 그리기 수), bareHashes·outHashes(스트림 해시 셈표) }.
// 따로 셈: 걸친 글자·남을 글자·지울 그림은 가리기 없는 저장을 다시 읽어 엔진의 판정 상자(judgeOf)로 센다 — 엔진의 보고 셈과 결과 파일을 둘 다 이 셈과 견준다.
import { boxesOverlap } from "../../src/core/redact-geometry.ts";
import { bare } from "./line-checks-flow.mjs";
import { contentsOf, openLib } from "./object-pdf.mjs";
import { bboxOf, message } from "./box-util.mjs";
import { drawsOf } from "./image-usage.mjs";
import { annotBoxes, extractExpect, glyphBook, hitsOf, insideCounts, pdfjsItems, popplerWords, streamHash, toPage, toUser } from "./redact-checks.mjs";
import { checkBlockedPage, checkExtract, checkGlyphsGone, checkImageGone, checkOriginsKept, checkPaint, jitterGlyphs, occurrences, textRuns, verdict } from "./redact-criteria.mjs";
import { paintValues } from "./redact-paint.mjs";
import { b2Page } from "./redact-b2-judge.mjs";

/** 판정 상자(없으면 선분의 경계) — 사용자 공간 */
const judgeBox = (j) => j.box ?? [j.segment[0].x, j.segment[0].y, j.segment[1].x, j.segment[1].y];

/**
 * ② 의 값: 결과 쪽 추출의 영역 안 원점 수, 같은 셈을 가리기 없는 저장에 한 양성 대조(control — 수정 1차, 검토 Important 1)와 그 기대(수정 2차 — extractExpect),
 * 뺀 글자의 조각마다 inArea(조각들에 나타난 수)와 [가리기 없는 저장, 결과] 나타남 수
 */
async function extractValues(ctx, n, g, rects, crossed) {
  const [wb, wo] = [popplerWords(ctx.built.bare.path, n, ctx.password), popplerWords(ctx.built.out.path, n, ctx.password)];
  const [ib, io] = [await pdfjsItems(ctx.built.bare.bytes, n, ctx.password), await pdfjsItems(ctx.built.out.bytes, n, ctx.password)];
  const flat = (list) => (list === null ? "" : bare(list.map((x) => x.text).join("")));
  const [pb, po, jb, jo] = [flat(wb), flat(wo), flat(ib), flat(io)];
  const runs = textRuns(crossed);
  const texts = [...new Set(runs)].map((text) => ({
    text, inArea: runs.reduce((s, r) => s + occurrences(r, text), 0),
    pdftotext: [occurrences(pb, text), occurrences(po, text)], pdfjs: [occurrences(jb, text), occurrences(jo, text)],
  }));
  return { inside: insideCounts(wo, io, g, rects), control: insideCounts(wb, ib, g, rects), ...extractExpect(crossed, wb, ib, g, rects), texts };
}

/**
 * 그림 객체별로 안 막힌 적용 영역이 그 객체를 더는 그리지 않게 한 그리기 수 — 고른 쪽들의 쪽 수준 그림 목록에서 따로 센다. B1 은 다 덮은(지운) 그리기만이었고,
 * 5단계 B2 과제 11 부터는 일부만 걸친 그리기도 사본으로 다시 쓰거나 통째로 지워 원래 객체를 그리지 않으므로 겹치면 센다(엔진 D10 — 다 듦과 걸침 둘 다)
 */
function removedDraws(ctx) {
  const n = new Map();
  for (const p of ctx.placed) {
    const rects = p.areas.filter((a) => a.open).map((a) => a.rect);
    for (const d of ctx.pages[p.index].images) {
      if (d.ref !== null && rects.some((r) => boxesOverlap(bboxOf(d.quad), r))) n.set(d.ref, (n.get(d.ref) ?? 0) + 1);
    }
  }
  return n;
}

/** 객체 단위로 볼 "다른 곳에서 그리는 쪽" 수 상한(문서 앞에서부터) */
const MAX_ELSEWHERE = 3;

/**
 * ⑤ 객체 단위 확인(수정 2차 — 수끼리 상쇄되는 오류를 막는다): 원본에서 area.ref 를 지우지 않는 그리기로 그리는 쪽(앞에서부터 MAX_ELSEWHERE 쪽)마다,
 * 결과의 그 쪽에 원래 바이트(해시 h)의 그림을 그리는 그리기가 남았는지. 고른 쪽의 그리기는 열린 영역과 겹치면 지우거나 사본으로 바꾸는 것이라 뺀다(removedDraws 와 같은 판정)
 */
function elsewhereKept(ctx, ref, h) {
  const pages = [];
  for (let j = 0; j < ctx.info.pages.length && pages.length < MAX_ELSEWHERE; j++) {
    const picked = ctx.placed.find((p) => p.index === j);
    const rects = picked === undefined ? [] : picked.areas.filter((a) => a.open).map((a) => a.rect);
    const draws = j < ctx.pages.length ? ctx.pages[j].images : (drawsOf(ctx.original, j).draws ?? []).map((d) => ({ ref: d.ref, quad: null }));
    if (draws.some((d) => d.ref === ref && !(d.quad !== null && rects.some((r) => boxesOverlap(bboxOf(d.quad), r))))) pages.push(j);
  }
  const kept = pages.filter((j) => (drawsOf(ctx.outDoc, j).draws ?? []).some((d) => d.ref !== null && streamHash(ctx.outDoc, d.ref) === h)).length;
  return { pages: pages.length, kept };
}

/** ⑤ 다 덮은 그림 하나(고른 그림 영역이 막히지 않았을 때) */
function imageVerdict(ctx, area) {
  const { usage, unread } = ctx.usage;
  const uses = usage.get(area.ref);
  if (uses === undefined || (unread > 0 && uses === 1)) return verdict("SKIP", "그 그림의 그리기 수를 믿을 수 없음(읽지 못한 쪽)");
  const removed = removedDraws(ctx);
  const gone = (ref) => Number.isFinite(usage.get(ref)) && (removed.get(ref) ?? 0) >= usage.get(ref);
  const h = streamHash(ctx.original, area.ref);
  if (h === null) return verdict("INVALID", "원래 그림 스트림을 찾지 못함");
  return checkImageGone({
    before: ctx.bareHashes.get(h) ?? 0, after: ctx.outHashes.get(h) ?? 0, expectGone: gone(area.ref),
    removed: [...removed.keys()].filter((ref) => gone(ref) && streamHash(ctx.original, ref) === h).length,
    kept: ctx.built.out.detail?.redactions?.imageObjectsKept ?? null, allGone: [...removed.keys()].every(gone),
    elsewhere: gone(area.ref) ? null : elsewhereKept(ctx, area.ref, h),
  });
}

/** B2 값(5단계 B2 과제 11 — b3·b5·b6·b7 과 ④ 화소의 D24 제외). 던지면 b3 FAIL 로 드러내고 제외 상자는 비운다 */
async function b2Values(ctx, n, g, open, users, report, bg, og) {
  try {
    return await b2Page(ctx, ctx.b2io, n, g, open, users, report, bg, og);
  } catch (e) {
    return { criteria: { b3: verdict("FAIL", `검사 오류: ${message(e)}`) }, skipBoxes: [], lossyBoxes: [], affected: [], rewrittenOut: [], copies: null, vacuity: null, record: null };
  }
}

/** 기준 ①~⑤ 의 값과 판정(B1)과 쪽 수준 B2 기준. open: 안 막힌 적용 영역들 */
async function pageCriteria(ctx, p, open, report) {
  const n = p.index + 1, g = ctx.info.pages[p.index];
  const rects = open.map((a) => a.rect), users = rects.map((r) => toUser(r, g.box));
  const [bg, og] = [await ctx.bareGlyphs(p.index), await ctx.outGlyphs(p.index)];
  const { per, union } = bg === null ? { per: open.map(() => []), union: new Set() } : hitsOf(bg, users);
  const b2 = await b2Values(ctx, n, g, open, users, report, bg, og);
  const c = { ...b2.criteria };
  const check = async (key, fn) => { try { c[key] = await fn(); } catch (e) { c[key] = verdict("FAIL", `검사 오류: ${message(e)}`); } };
  const reported = report.areas.filter((a) => a.blocked === null).reduce((s, a) => s + a.counts.glyphs, 0);
  // 양성 대조(검토 Minor 3): 열린 줄 영역이 있으면 그 영역들에 걸친 글자를 따로 센 수 — 줄 영역은 줄 상자라 글자가 걸려야 한다
  const lineIdx = open.flatMap((a, i) => (a.kind === "line" ? [i] : []));
  const lineCount = bg === null || lineIdx.length === 0 ? undefined : lineIdx.reduce((s, i) => s + per[i].length, 0);
  await check("c1", () => checkGlyphsGone({ hits: og === null ? 0 : hitsOf(og, users).union.size, before: bg?.length ?? null, after: og?.length ?? null, union: union.size, reported, perArea: per.reduce((s, l) => s + l.length, 0), lineCount }));
  await check("c2", async () => checkExtract(await extractValues(ctx, n, g, rects, bg === null ? [] : bg.filter((x) => union.has(x.k)))));
  await check("c3", () => checkOriginsKept(bg === null ? null : bg.filter((x) => !union.has(x.k)).map(({ x, y }) => ({ x, y })), og === null ? null : og.map(({ x, y }) => ({ x, y }))));
  const skip = [...per.flat().map((x) => toPage(judgeBox(x.judge), g.box)), ...annotBoxes(ctx.bareDoc, p.index, users, g.rotation).map((b) => toPage(b, g.box)), ...b2.skipBoxes];
  // 흔들림 구역(조사 Class B): 뺀 글자가 든 글자 묶음에서 그 뒤에 남은 글자의 판정 상자
  const jitter = bg === null ? [] : jitterGlyphs(bg, union).filter((x) => x.judge !== null).map((x) => toPage(judgeBox(x.judge), g.box));
  await check("c4", async () => checkPaint({ ...(await paintValues({ bare: ctx.built.bare, out: ctx.built.out, n, password: ctx.password, g, areas: rects, skip, jitter, lossy: b2.lossyBoxes, workDir: ctx.workDir })), originsExact: c.c3?.status === "PASS" }));
  const images = open.filter((a) => a.kind === "image");
  if (images.length > 0) await check("c5", () => imageVerdict(ctx, images[0])); // 고르기는 쪽마다 그림 영역 하나
  return {
    criteria: c, judged: open.length, glyphs: { before: bg?.length ?? null, after: og?.length ?? null, union: union.size, reported, lineCount, jitter: jitter.length },
    b2: { affected: b2.affected, rewrittenOut: b2.rewrittenOut, copies: b2.copies, vacuity: b2.vacuity, record: b2.record },
  };
}

/**
 * 고른 쪽마다 영역에 open(저장 보고에서 막히지 않고 적용됨)을 단다 — ⑤ 의 지운 그리기 셈이 모든 쪽을 보므로 판정 전에 한 번에.
 * reasons(5단계 B2 과제 11 — B1 과 견주는 막힘 목록): 가리기 계산(planned — 모든 후보) 결과의 그 영역 까닭 모두(쪽 전체 까닭 포함)
 */
export function markOpen(placed, reports, planned = []) {
  for (const p of placed) {
    const r = reports.find((x) => x.page === p.page);
    const openIds = new Set(r === undefined || r.pageBlocked !== null ? [] : r.areas.filter((a) => a.blocked === null).map((a) => a.id));
    const q = planned.find((x) => x.page === p.page);
    for (const a of p.areas) {
      a.open = openIds.has(a.id);
      const qa = q?.areas.find((x) => x.id === a.id);
      a.reasons = [...new Set([q?.pageBlocked, ...(qa?.reasons ?? [qa?.blocked])].filter((x) => x !== null && x !== undefined))];
    }
  }
}

/** 고른 쪽 하나: 저장 보고(report — 그 쪽에 적용된 영역이 없으면 null)에서 막히지 않은 영역만 판정한다(open 은 markOpen 이 달았다) */
export async function judgePage(ctx, p, report) {
  const areas = p.areas.map((a) => ({ id: a.id, kind: a.kind, rect: a.rect.map((v) => Math.round(v * 100) / 100), open: a.open, reasons: a.reasons ?? [], glyphs: report?.areas.find((x) => x.id === a.id)?.counts.glyphs ?? null }));
  const open = p.areas.filter((a) => a.open);
  if (open.length === 0 || ctx.built.out === null) return { page: p.index + 1, areas, criteria: {}, judged: 0 };
  return { page: p.index + 1, areas, ...(await pageCriteria(ctx, p, open, report)) };
}

const joined = (list) => Buffer.concat(list.map((b) => Buffer.from(b)));

/**
 * ⑧ 막힌 영역이 있는 쪽마다(계산과 같은 report 다시 쓰기 — rep: { bytes, reports }): 모두 막혔으면 그 쪽 내용이 가리기 없는 저장과 같은지, 일부만 막혔으면
 * 줄어든 글자 수 = 안 막힌 영역에 걸친 글자의 합집합인지. 돌려주는 것: { rows(판정), pages(기록) }
 */
export async function judgeBlockedPages(ctx, rep) {
  const doc = await openLib(rep.bytes, null);
  const glyphs = await glyphBook(rep.bytes, null, "report");
  const rows = [], pages = [];
  for (const r of rep.reports) {
    const blocked = r.areas.filter((a) => r.pageBlocked !== null || a.blocked !== null);
    if (blocked.length === 0) continue;
    const index = ctx.base.order.indexOf(r.page), g = ctx.info.pages[index];
    const allBlocked = blocked.length === r.areas.length;
    let v;
    try {
      if (allBlocked) v = checkBlockedPage({ allBlocked, sameContent: joined(contentsOf(ctx.bareDoc, index)).equals(joined(contentsOf(doc, index))) });
      else {
        const p = ctx.placed.find((x) => x.page === r.page);
        const users = p.areas.filter((a) => r.areas.find((x) => x.id === a.id)?.blocked === null).map((a) => toUser(a.rect, g.box));
        const [bg, rg] = [await ctx.bareGlyphs(index), await glyphs(index)];
        v = checkBlockedPage({ allBlocked, before: bg?.length ?? null, after: rg?.length ?? null, union: bg === null ? 0 : hitsOf(bg, users).union.size });
      }
    } catch (e) {
      v = verdict("FAIL", `검사 오류: ${message(e)}`);
    }
    rows.push(v);
    pages.push({ page: index + 1, pageBlocked: r.pageBlocked, reasons: blocked.map((a) => r.pageBlocked ?? a.blocked), status: v.status, reason: v.reason });
  }
  return { rows, pages };
}
