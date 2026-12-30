// 4단계 B 성능(과제 12 — 스펙 8.2 [모두 바꾸기] 100곳, 계획 D15·D16, 사전 검토 I6·M15): 앱과 같은 엔진 요청으로 [모두 바꾸기]의 요약·적용을 잰다.
//  요약(D16 범위) = 화면 찾기(PDF.js 글 + findInPage — 앱의 찾기와 같은 셈)에 일치가 있는 쪽마다 line-replace(judge)를 차례로 부른 합. 문서를 연 직후부터
//                  (쪽 줄 정보 처음 읽기·찍힌 글자 집합 만들기 포함 — cold). 같은 문서를 다시 열어 집합을 먼저 만든 뒤(lines.prepare — 앱이 요약 앞에서 하는 단계)의
//                  요약(warm)도 따로 잰다. 목표 3초.
//  적용 = 앱 리듀서의 line-set(쪽마다 병합한 목록 — replaceChanges, 이력 한 칸) + 지금 쪽 한 장 미리보기(preview 요청). 목표 3초.
//  문서 전체 요약(I6) = 화면 일치와 관계없이 모든 원본 쪽에 line-replace(judge)를 부른 합(새로 연 세션).
// 기존 편집(existing: 쪽 → 편집 입력 목록)이 있으면 요약·전체 요약 모두 그 편집을 싣는다(느린 길 — D15 의 빠른 길이 실패하는 문서).
import { createHistory } from "../../src/core/history.ts";
import { putLineEdit } from "../../src/core/line-edits.ts";
import { findInPage, prepareQuery } from "../../src/core/find.ts";
import { replaceChanges } from "../../src/core/line-replace-summary.ts";
import { reduceApp } from "../../src/app/app-reduce.ts";
import { initialAppState } from "../../src/app/app-store.ts";
import { makeOpenDoc } from "../../src/app/test-support/open-doc.ts";
import { eachPageItems } from "./line-criteria-b.mjs";
import { engineSession } from "./object-session.mjs";

const now = () => performance.now();
const round = (x) => Math.round(x * 10) / 10;

/** 화면 찾기(PDF.js 글 + findInPage — 앱의 찾기와 같은 셈): screen = Map(쪽 → 일치 수, 일치가 있는 쪽만), pageTotal, asked(일치가 있는 쪽 — 차례). 4단계 C 성능(perf-c.mjs)도 쓴다 */
export async function screenFind(bytes, password, query) {
  const screen = new Map(), q = prepareQuery(query);
  let pageTotal = 0;
  await eachPageItems(bytes, Infinity, password, async (i, items) => { pageTotal = i + 1; const n = findInPage(items, q, i).length; if (n > 0) screen.set(i, n); });
  return { screen, pageTotal, asked: [...screen.keys()].sort((a, b) => a - b) };
}

/** 쪽마다 line-replace(judge) 를 차례로: { ms, results: [{ page, ms, result }] } */
async function summarize(session, pages, body, existing) {
  const t0 = now(), results = [];
  for (const i of pages) {
    const t1 = now();
    const result = await session.lineReplace("base", i, { ...body, judge: true, edits: existing.get(i)?.map((e) => e.input) ?? [] });
    results.push({ page: i, ms: round(now() - t1), result });
  }
  return { ms: round(now() - t0), results };
}

/** 요약 결과의 셈: 곳·받은 곳·conflict 곳·conflict 가 있는 쪽(빠른 길이 실패한 것이 확실한 쪽 — 하한) */
function countOf(results) {
  const places = results.flatMap((r) => r.result.places);
  const conflictPages = results.filter((r) => r.result.places.some((p) => p.outcome?.ok === false && p.outcome.reason === "conflict")).length;
  return { places: places.length, accepted: places.filter((p) => p.outcome?.ok).length, conflicts: places.filter((p) => p.outcome?.ok === false && p.outcome.reason === "conflict").length, conflictPages };
}

/** 적용: 리듀서 line-set(병합 포함) + 바뀐 첫 쪽의 미리보기 */
async function applyOf(session, state, pageCount, name, results, screen) {
  const app = { ...initialAppState, doc: makeOpenDoc({ sourceId: "base", name, pageCount, history: createHistory(state) }) };
  const pages = results.map((r) => ({ page: `base:${r.page}`, screen: screen.get(r.page) ?? 0, result: r.result }));
  const t0 = now();
  const changes = replaceChanges(state, pages);
  const next = reduceApp(app, { type: "line-set", changes, expected: state });
  const reducerMs = now() - t0;
  const present = next.doc.history.present;
  if (changes.length === 0 || present === state) return { reducerMs: round(reducerMs), previewMs: null, applyMs: round(reducerMs), changedPages: changes.length, applied: false };
  const t1 = now();
  await session.preview(present, changes[0].page);
  const previewMs = now() - t1;
  return { reducerMs: round(reducerMs), previewMs: round(previewMs), applyMs: round(reducerMs + previewMs), changedPages: changes.length, applied: true };
}

/** 세션을 새로 열고 기존 편집을 판정해 둔다: existing = Map(쪽 → [{ input, edit }]) */
async function opened(bytes, password, setup) {
  const session = engineSession();
  const info = await session.open("base", bytes, password);
  const existing = setup ? await setup(session, info.pages.length) : new Map();
  return { session, pageCount: info.pages.length, existing };
}

/**
 * 문서 하나: query·replacement 로 요약(cold·warm)·적용·문서 전체 요약. setup(session, 쪽 수) → Map(쪽 → [{ input, edit }]) 은 기존 편집을 만든다(느린 길 문서 — 판정이 찍힌 글자 집합을 먼저 만들므로 그 문서의 cold 요약에는 집합 만들기가 들지 않는다).
 * 결과 ms 는 모두 Node 의 엔진 세션 몫이다(워커 전달·화면 그리기는 브라우저 몫 — browser.json)
 */
export async function measureReplace(bytes, password, name, { query, replacement }, setup = null) {
  const { screen, pageTotal, asked } = await screenFind(bytes, password, query);
  const body = { query, replacement };
  const cold = await opened(bytes, password, setup);
  const summary = await summarize(cold.session, asked, body, cold.existing);
  let state = makeOpenDoc({ sourceId: "base", name, pageCount: cold.pageCount }).history.present;
  for (const [page, list] of cold.existing) for (const e of list) state = putLineEdit(state, `base:${page}`, e.edit);
  const apply = await applyOf(cold.session, state, cold.pageCount, name, summary.results, screen);
  // 겹친 계산(조정자 요구 1): runLineReplace 는 줄 정보용 computeLines(기존 편집)와 acceptLines 의 S₀ 계산(같은 기존 편집)을 따로 한다 — 그 한 번의 몫을
  // 같은 편집의 line-info 시간으로 잰다(line-info 는 computeLines + 줄 정보 엮기라 위쪽 어림). 기존 편집이 없으면 computeLines 는 계산하지 않는다 —
  // 그때의 값은 줄 정보 엮기 시간이다(summarizeReplace 가 existingEdits 로 갈라 싣는다)
  let doubleMs = 0;
  for (const i of asked) {
    const t1 = now();
    await cold.session.lineInfo("base", i, cold.existing.get(i)?.map((e) => e.input) ?? []);
    doubleMs += now() - t1;
  }
  const warm = await opened(bytes, password, setup);
  const t0 = now();
  let r;
  do r = await warm.session.lineGlyphs("base"); while (r.next < r.total);
  const prepareMs = round(now() - t0);
  const warmSummary = await summarize(warm.session, asked, body, warm.existing);
  const full = await opened(bytes, password, setup);
  const all = await summarize(full.session, [...Array(full.pageCount).keys()], body, full.existing);
  const perPage = summary.results.map((x) => x.ms).sort((a, b) => a - b);
  return {
    pages: pageTotal, askedPages: asked.length, screenTotal: [...screen.values()].reduce((a, b) => a + b, 0), ...countOf(summary.results),
    summaryMs: summary.ms, perPageMedian: perPage[Math.floor(perPage.length / 2)] ?? null, perPageMax: perPage.at(-1) ?? null,
    prepareMs, warmSummaryMs: warmSummary.ms, doubleMs: round(doubleMs), existingEdits: [...cold.existing.values()].reduce((n, l) => n + l.length, 0), ...apply,
    full: { pages: full.pageCount, ms: all.ms, ...countOf(all.results) },
  };
}
