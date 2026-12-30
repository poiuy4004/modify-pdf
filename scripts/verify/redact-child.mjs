// 5단계 B1 과제 13: verify:redact 에서 문서 하나를 맡는 자식 프로세스(문서마다 새로 띄워 끝날 때 메모리를 모두 돌려준다 — image-child.mjs 와 같다).
// 입력: argv[2] 의 JSON { path, password, name, workDir }. 출력: 표준 출력 마지막 줄에 JSON 한 줄.
// 흐름: 열기 → 정규화(앱과 같다) → 앞 100쪽의 줄 정보·그림 목록 → 영역 고르기(redact-pick.mjs) → 쪽마다 redact-plan(시간) → 전체 계산(막힘 셈 ⑧)
// → 막히지 않은 영역만 적용(앱의 [적용]과 같은 appliableIds) → 가리기 없는 저장(bare)·가린 저장·가린 쪽 미리보기(시간) → ①~⑤
// → 계산과 같은 report 다시 쓰기의 바이트로 막힌 쪽 ⑧(조용히 일부만 지우지 않았는지 — 저장 길은 막힌 영역이 있으면 던지므로 report 길을 직접 부른다).
// 5단계 B2 과제 11: 고른 쪽에 PDF.js 그림 그리기·폼 안 글자를 읽어 B2 영역을 더하고(redact-pick.mjs), 쪽마다 B2 ③⑤⑥⑦·문서마다 ②④·길 단위 공허 검사의 셈을 낸다
// (redact-b2-judge.mjs). 성능: 그림 다시 쓰기가 있는 쪽·없는 쪽의 계획 시간을 나누고, 같은 쪽 두 번째 미리보기를 잰다.
// 5단계 B3 과제 17: 전체 계산에서 남은 곳 구간 시간(remnantMs)을 재고, 문서마다 r1~r4(redact-b3-corpus.mjs)를 더한다. job.b3 이면 B3 합성 문서 길(redact-b3-synthetic-run.mjs).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appliableIds, pendingCandidates } from "../../src/app/redact-state.ts";
import { normalizeRotation } from "../../src/core/coords.ts";
import { createDocState } from "../../src/core/doc-state.ts";
import { placeInPage, quadOf } from "../../src/core/image-matrix.ts";
import { inReadingOrder } from "../../src/core/line-info.ts";
import { addRedaction, hasApplied, markApplied } from "../../src/core/redactions.ts";
import { rewritePipeline } from "../../src/engine/build.ts";
import { LineShelf } from "../../src/engine/line-shelf.ts";
import { openDocument } from "../../src/engine/open.ts";
import { RedactImageStore } from "../../src/engine/redact-image-store.ts";
import { saveRewrite } from "../../src/engine/rewrite-io.ts";
import { NODE_DECODER_ENV } from "../../src/engine/test-support/decoder-env.ts";
import { message } from "./box-util.mjs";
import { normalizeOrSkip } from "./image-open.mjs";
import { imageUsage } from "./image-usage.mjs";
import { openLib } from "./object-pdf.mjs";
import { engineSession, nodeCMapLoader } from "./object-session.mjs";
import { glyphBook, hashTable, toPage } from "./redact-checks.mjs";
import { CRITERIA, blockedStats, combine, stats } from "./redact-criteria.mjs";
import { judgeBlockedPages, judgePage, markOpen } from "./redact-judge.mjs";
import { pickAreas } from "./redact-pick.mjs";
import { addVacuity, b2Doc, pdfjsBook } from "./redact-b2-judge.mjs";
import { alignRows, popplerImageList } from "./redact-decode.mjs";
import { paintBox } from "./redact-image-checks.mjs";
import { b3Corpus } from "./redact-b3-corpus.mjs";
import { timedPlan } from "./redact-b3-session.mjs";
import { b3Synthetic } from "./redact-b3-synthetic-run.mjs";
import { guardTerms, termHolder } from "./redact-b3-guard.mjs";

/** 줄 정보·그림 목록을 읽는 쪽 수 상한(앞에서부터 — A 와 같은 상한. 고르기도 이 쪽들에서만) */
const TIMED_PAGES = 100;
/** 세션 시계(object-session.mjs engineSession 의 기본값과 같다 — report 다시 쓰기도 같은 시각으로) */
const NOW = new Date(Date.UTC(2026, 11, 20));

const job = JSON.parse(process.argv[2]);
/** 출력 직전 문자열 값(오류 문구 포함)에서 이 문서의 말을 찾아 가리고 센다(고침 1 I7 — GC29) */
const out = (result) => {
  const g = guardTerms(result, termHolder.terms);
  const body = g.leaks > 0 ? { ...g.result, b3: { ...g.result.b3, termLeak: g.leaks } } : g.result;
  process.stdout.write(`${JSON.stringify({ ...body, selfRss: process.resourceUsage().maxRSS * 1024 })}\n`);
};
const ms1 = (list) => list.map((t) => Math.round(t * 10) / 10);

/**
 * 앞 TIMED_PAGES 쪽의 줄(읽는 차례, 쪽 공간 상자)과 쪽 수준 그림 그리기(쪽 공간 네 점). 요청이 던진 쪽은 빈 목록으로 두되 errors 에 세어(첫 문구도)
 * 문서 판정이 FAIL 로 드러낸다 — 줄 정보 요청 회귀가 조용히 "글 줄도 그림도 없음"이 되지 않게(수정 1차, 검토 Important 3)
 */
async function listPages(session, info) {
  const pages = [], errors = [];
  for (let i = 0; i < Math.min(info.pages.length, TIMED_PAGES); i++) {
    const { box, rotation } = info.pages[i];
    let lines = [], images = [];
    try { lines = inReadingOrder((await session.lineInfo("base", i, [], normalizeRotation(rotation))).lines).map((l) => ({ text: l.text, box: toPage(l.box, box) })); } catch (e) { errors.push(`${i + 1}쪽 줄 정보: ${message(e)}`); }
    try {
      const d = await session.imageDraws("base", i);
      if (!d.block) images = d.draws.map((x) => ({ draw: x.draw, ref: x.ref, quad: quadOf(placeInPage(x.ctm, box)) }));
    } catch (e) { errors.push(`${i + 1}쪽 그림 목록: ${message(e)}`); }
    pages.push({ index: i, size: [box[2] - box[0], box[3] - box[1]], lines, images });
  }
  return { pages, errors };
}

/**
 * 고른 쪽(picks — B1 고르기)마다 원본의 PDF.js 그림 그리기(쪽 공간 상자, 인라인 여부는 pdfimages 짝 — 짝이 없으면 PDF.js 의 인라인 연산만)와 폼 안 글자(쪽 공간)를 읽어
 * pages 에 단다 — 쪽 고르기는 B1 과 같고 영역만 더한다(redact-pick.mjs)
 */
async function addB2Data(bytes, password, info, pages, picks) {
  const book = await pdfjsBook(bytes, password);
  const glyphs = await glyphBook(bytes, password, "orig");
  try {
    for (const pk of picks) {
      const pg = pages[pk.index], box = info.pages[pk.index].box;
      const { page, paints } = await book.paints(pk.index);
      const rows = alignRows(paints, popplerImageList(job.path, pk.index + 1, password));
      pg.paints = paints.map((d, i) => ({ kind: d.kind, inForm: d.inForm, inSoftMask: d.inSoftMask, inline: d.kind === "inline" || (rows[i] !== null && rows[i].ref === null), box: toPage(paintBox(d.transform), box) })).filter((d) => !d.inSoftMask);
      page.cleanup();
      pg.formGlyphs = ((await glyphs(pk.index)) ?? []).filter((x) => x.inForm).map((x) => ({ k: x.k, formRun: x.formRun, x: x.x - box[0], y: x.y - box[1], ax: x.ax, ay: x.ay, sizePt: x.sizePt, text: x.text }));
    }
  } finally {
    await book.destroy();
  }
}

/** 고른 영역을 적용하지 않은 영역으로 상태에 넣는다. 돌려주는 것: { state, placed: [{ index, page, areas: [{ id, kind, rect, ref? }] }] } */
function place(base, picks) {
  let state = base;
  const placed = picks.map((p) => {
    const page = base.order[p.index];
    const areas = p.areas.map((a) => {
      const r = addRedaction(state, page, a.rect);
      state = r.state;
      return { ...a, id: r.id };
    });
    return { index: p.index, page, areas };
  });
  return { state, placed };
}

/**
 * 가리기 계산과 같은 report 다시 쓰기(rewritePipeline 의 report 길 — redact-requests.ts runRedactPlan 과 같다)의 바이트와 쪽 보고.
 * 그림 기억은 세션처럼 풀개 환경을 가진 것을 넘긴다(5단계 B2 과제 6b 고침 1 — 없으면 일부만 걸친 그림에서 internal)
 */
async function reportRewrite(bytes, password, state) {
  const doc = await openDocument(bytes.slice(), password ?? undefined);
  const images = new RedactImageStore(NODE_DECODER_ENV);
  const { pdf, report } = await rewritePipeline(new Map([["base", doc]]), state, NOW, undefined, null, new LineShelf(nodeCMapLoader), { mode: "report" }, images);
  return { bytes: await saveRewrite(pdf), reports: report.redactions?.reports ?? [] };
}

/** 쪽마다 redact-plan 시간(그 쪽 후보만 — 앱이 그 쪽만 적용할 때와 같은 요청 — 그림을 다시 쓰는 쪽과 아닌 쪽을 나눔)과 전체 계산 */
async function plans(session, state, placed) {
  const times = [], plain = [], rewrite = [];
  for (const p of placed) {
    const t0 = performance.now();
    const r = await session.redactPlan(state, { [p.page]: p.areas.map((a) => a.id) });
    const t = performance.now() - t0;
    times.push(t);
    (r.pages.some((x) => x.rewrite?.images > 0) ? rewrite : plain).push(t);
  }
  const timed = await timedPlan(session, state, pendingCandidates(state));
  return { times, plain, rewrite, result: timed.result, timed };
}

/** 저장 둘(bare·가린 것)과 가린 쪽 미리보기 시간. 적용할 영역이 없으면 out 은 null */
async function builds(session, base, applied, placed) {
  const save = async (state, force, file) => {
    const b = await session.build(state, force);
    const path = join(job.workDir, file);
    writeFileSync(path, b.bytes);
    return { bytes: b.bytes, path, detail: b.detail };
  };
  const bare = await save(base, true, "bare.pdf");
  if (!hasApplied(applied)) return { bare, out: null, preview: [], preview2: [] };
  const outFile = await save(applied, false, "redacted.pdf");
  const preview = [], preview2 = [];
  for (const p of placed) {
    if (!applied.redactions[p.page]?.some((r) => r.applied)) continue;
    for (const list of [preview, preview2]) {
      const t0 = performance.now();
      await session.preview(applied, p.page);
      list.push(performance.now() - t0);
    }
  }
  return { bare, out: outFile, preview, preview2 };
}

/** 고를 영역이 없을 때의 까닭 — 앞 TIMED_PAGES 쪽만 보았으면 그렇게 적는다(A 과제 12 수정 1 과 같은 규칙) */
const skipReason = (pageCount) => (pageCount > TIMED_PAGES ? `앞 ${TIMED_PAGES}쪽(전체 ${pageCount}쪽)에 글 줄도 그림도 없음 — 그 뒤 쪽은 보지 않음` : "글 줄도 그림도 없음");

async function main() {
  const session = engineSession(NOW);
  const bytes = new Uint8Array(readFileSync(job.path));
  const password = job.password ?? null;
  if (job.b3) return out(await b3Synthetic(session, bytes, job));
  let info;
  // 엔진이 열지 못한 문서는 SKIP 이되 요약에 따로 센다(수정 1차 — 검토 Minor 8: 앞 단계에서 열리던 문서의 회귀가 SKIP 에 묻히지 않게)
  try { info = await session.open("base", bytes, job.password); } catch (e) { return out({ skip: `엔진이 열지 못함(${message(e)})`, openFailed: true }); }
  const unnormalized = await normalizeOrSkip(session, "base");
  if (unnormalized !== null) return out(unnormalized);
  const base = createDocState({ id: "base", name: job.name, byteLength: bytes.length, pageCount: info.pages.length });
  const { pages, errors } = await listPages(session, info);
  const b1Picks = pickAreas(pages);
  await addB2Data(bytes, password, info, pages, b1Picks);
  const picks = pickAreas(pages);
  // areasCut(고침 1 M9): 쪽당 상한에 잘린 B2 영역 종류
  const head = { pageCount: info.pages.length, timedPages: pages.length, listErrors: errors.length, listError: errors[0] ?? null, areasCut: picks.flatMap((p) => (p.dropped ?? []).map((kind) => ({ page: p.index + 1, kind }))) };
  if (picks.length === 0) return out({ ...head, skip: skipReason(info.pages.length), picks: [] });
  const { state, placed } = place(base, picks);
  const planned = await plans(session, state, placed);
  const applied = markApplied(state, appliableIds(planned.result, pendingCandidates(state)));
  const built = await builds(session, base, applied, placed);
  const ctx = {
    info, password, workDir: job.workDir, base, pages, placed, built, session, applied,
    original: await openLib(bytes, password), bareDoc: await openLib(built.bare.bytes, password),
    outDoc: built.out === null ? null : await openLib(built.out.bytes, password),
    bareGlyphs: await glyphBook(built.bare.bytes, password, "bare"),
    outGlyphs: built.out === null ? null : await glyphBook(built.out.bytes, password, "redacted"),
  };
  ctx.usage = imageUsage(ctx.original);
  ctx.bareHashes = hashTable(ctx.bareDoc);
  ctx.outHashes = ctx.outDoc === null ? null : hashTable(ctx.outDoc);
  const reports = built.out?.detail?.redactionReports ?? [];
  markOpen(placed, reports, planned.result.pages);
  const rows = await judgeAll(ctx, placed, reports);
  const report = await reportRewrite(bytes, password, markApplied(state, pendingCandidates(state)));
  const c8 = await judgeBlockedPages(ctx, report);
  const doc = ctx.outDoc === null ? { criteria: {}, formTwice: 0, formRows: null } : await b2Doc(ctx, rows.filter((r) => r.b2).map((r) => r.page - 1), rows.flatMap((r) => r.b2?.affected ?? []), rows.map((r) => r.b2?.copies ?? null), rows.flatMap((r) => r.b2?.rewrittenOut ?? []));
  const pageKeys = (k) => (k === "c8" ? c8.rows : doc.criteria[k] ? [doc.criteria[k]] : rows.map((r) => r.criteria[k]).filter(Boolean));
  const b3 = await b3Corpus(ctx, job, planned.timed);
  const criteria = Object.fromEntries(CRITERIA.map((k) => [k, b3.criteria[k] ?? combine(pageKeys(k))]));
  out({
    ...head, picks: rows.map(({ b2, ...r }) => ({ ...r, b2: b2?.record ?? null })), judgedAreas: rows.reduce((s, r) => s + r.judged, 0), blockedPages: c8.pages, criteria,
    blocked: blockedStats(planned.result.pages), imageObjectsKept: built.out?.detail?.redactions?.imageObjectsKept ?? null,
    formObjectsKept: built.out?.detail?.redactions?.formObjectsKept ?? null, formTwice: doc.formTwice, formRows: doc.formRows,
    vacuity: addVacuity(rows.map((r) => r.b2?.vacuity).filter(Boolean)), b3: b3.b3,
    perf: {
      plan: { ...stats(planned.times), times: ms1(planned.times) }, preview: { ...stats(built.preview), times: ms1(built.preview) },
      planPlain: ms1(planned.plain), planRewrite: ms1(planned.rewrite), preview2: ms1(built.preview2),
    },
  });
}

/** 고른 쪽마다 판정(B2 는 PDF.js 로 연 두 저장을 함께 쓴다 — 끝나면 닫는다) */
async function judgeAll(ctx, placed, reports) {
  if (ctx.outDoc !== null) {
    ctx.b2io = { bareBook: await pdfjsBook(ctx.built.bare.bytes, ctx.password), outBook: await pdfjsBook(ctx.built.out.bytes, ctx.password), bare: ctx.built.bare, out: ctx.built.out, password: ctx.password, workDir: ctx.workDir };
  }
  try {
    const rows = [];
    for (const p of placed) rows.push(await judgePage(ctx, p, reports.find((r) => r.page === p.page) ?? null));
    return rows;
  } finally {
    await ctx.b2io?.bareBook.destroy();
    await ctx.b2io?.outBook.destroy();
  }
}

main().catch((e) => out({ fail: `검증 자식 프로세스 오류: ${e instanceof Error ? e.stack : e}` }));
