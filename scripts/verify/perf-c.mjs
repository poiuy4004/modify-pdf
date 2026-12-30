// 4단계 C 성능(과제 14 — 스펙 8.2)의 Node 쪽 수치. perf-stage4.mjs 가 부른다(브라우저 몫 ⓓ 판정 워커 시간·메모리는 Playwright 로 따로 — verification-out/stage4c/perf-browser.json).
//  ⓐ 글꼴: 등록(엔진 font-register 요청 — canonicalize 포함, 새 등록소마다 처음 한 번)과 부분 집합 만들기(glyphSubset — 글자 1·10·100, 캐시를 비우고)를
//     본고딕 보통·본명조 보통으로. 문서마다 line-font-sample 한 번(엔진이 앞 쪽들에서 코드 상한까지 모은다 — glyph-sample.ts)
//  ⓑ 새 글자 미리 판정: 쪽마다 고칠 줄 하나의 가운데 글자를 문서에 찍히지 않은 글자로 바꾸고(glyph-missing → needs) 대체 글꼴(앱의 [다른 글꼴로 넣기]
//     — fallbackChoice)을 실은 line-judge 의 시간. 문서의 첫 판정(그 글자 집합의 부분 집합을 처음 만든다)과 뒤 쪽들(같은 집합 — 캐시)을 갈라 적는다. 목표 중앙값 150ms
//  ⓒ 끝낸 뒤 결과까지: 같은 판정 + 그 쪽 preview. 목표 중앙값 300ms
//  ⓔ [모두 바꾸기] 요약 + 둘째 걸음: 화면 찾기에 일치가 있는 쪽마다 첫 걸음(line-replace judge) + 둘째 걸음(app/replace-font-pass.ts fontPass — 정책은 대체 글꼴, 켬).
//     대상(수정 2 — I1) = 100곳 문서(line-fixture.mjs buildReplaceFixture — 내장 안 된 ArialMT, "alpha" → "알파" — 한글이 없는 글꼴이라 모두 glyph-missing)와
//     B 의 [모두 바꾸기] 표본(perf-b.mjs replaceTargets — 엔진 곳 100 이상) 가운데 찍히지 않은 글자를 넣은 바꿀 말(missing)이 있는 문서. 문서마다 새 자식.
//     목표 3초는 100곳 문서 하나만 판정한다(glyphReplaceVerdict — B 관례). 표본은 판정 없이 기록만(glyphReplaceSampleRecord — 100곳당 ms 포함). 앱의 정책이 받는 시간(글꼴 받기·판정)은 들지 않는다(ⓓ 와 FontProgress 몫)
import * as fontkit from "@cantoo/fontkit";
import { createDocState } from "../../src/core/doc-state.ts";
import { putLineEdit } from "../../src/core/line-edits.ts";
import { ownedKey } from "../../src/core/glyph-font-key.ts";
import { fallbackChoice } from "../../src/app/line-font-owned.ts";
import { fontPass } from "../../src/app/replace-font-pass.ts";
import { registerFont, registeredFont, resetRegistry } from "../../src/engine/font-registry.ts";
import { glyphSubset, resetGlyphSubsets } from "../../src/engine/line-glyph-subset.ts";
import { readFileSync, statSync } from "node:fs";
import { CHILD_LIMITS, lastJsonLine } from "./common.mjs";
import { glyphEditFor } from "./glyph-edit.mjs";
import { replaceTargets } from "./perf-b.mjs";
import { screenFind } from "./perf-replace.mjs";
import { runWatched } from "./proc.mjs";
import { engineSession } from "./object-session.mjs";

const now = () => performance.now();
const round = (x) => Math.round(x * 10) / 10;
const timed = async (fn) => { const t0 = now(); const r = await fn(); return [round(now() - t0), r]; };
export const C_TARGETS = Object.freeze({ glyphJudgeMedian: 150, glyphResultMedian: 300, glyphReplace100: 3000 });

/** ⓐ 등록·부분 집합(이 프로세스의 등록소를 비우고 잰다 — 자식에서만 부른다) */
export async function measureGlyphFonts(session) {
  const out = [];
  for (const k of ["sans-400", "serif-400"]) {
    const bytes = session.ownedBytes(k);
    resetRegistry();
    resetGlyphSubsets();
    const [registerMs] = await timed(() => registerFont(ownedKey(k), bytes, fontkit));
    const font = registeredFont(ownedKey(k));
    const subset = {};
    for (const n of [1, 10, 100]) {
      resetGlyphSubsets();
      const ids = Array.from({ length: n }, (_, i) => font.face.glyphForCodePoint(0xac00 + i * 97).id);
      subset[n] = (await timed(() => glyphSubset(font, ids)))[0];
    }
    out.push({ font: k, bytes: bytes.length, registerMs, subsetMs: subset });
  }
  resetRegistry();
  resetGlyphSubsets();
  const t0 = now();
  await session.registerOwned(["serif-400"]);
  out.push({ font: "serif-400", via: "font-register 요청", registerMs: round(now() - t0) });
  return out;
}

/** 쪽의 고칠 줄 가운데 처음 새 글자 편집이 나오는 줄(glyph-edit.mjs — 기준 10·G-c 와 같은 규칙): { edit: { line, print, text }, needs } 또는 null */
async function glyphEditOn(session, i, lines) {
  for (const l of lines) {
    const g = await glyphEditFor(l, (e) => session.lineJudge("base", i, e));
    if (g !== null) return { edit: { line: g.edit.line, print: g.edit.print, text: g.edit.text }, needs: g.needs };
  }
  return null;
}

/** ⓑ·ⓒ + line-font-sample: 문서 하나(쪽 pages, 줄 정보 lines — perf-stage4 measureDoc 이 읽은 것) */
export async function glyphTimes(session, name, pageCount, pages, lines) {
  const out = { judgeFirst: null, judge: [], repeat: [], result: [], sample: null, registerMs: null, refused: {} };
  let state = createDocState({ id: "base", name, byteLength: 0, pageCount });
  for (const i of pages.slice(0, 20)) {
    const g = await glyphEditOn(session, i, lines.get(i));
    if (g === null) continue;
    const font = fallbackChoice(g.needs);
    if (out.registerMs === null) out.registerMs = (await timed(() => session.registerOwned([font.key.slice("owned:".length)])))[0];
    if (out.sample === null) {
      const [ms, r] = await timed(() => session.lineFontSample("base", 0, g.needs[0].slot.key));
      out.sample = { ms, judgeable: r.slot.judgeable, codes: Object.keys(r.widths ?? {}).length };
    }
    const input = { ...g.edit, font };
    const [jms, j] = await timed(() => session.lineJudge("base", i, input));
    if (!j.ok || j.unchanged) { const why = j.ok ? "unchanged" : j.reason; out.refused[why] = (out.refused[why] ?? 0) + 1; continue; }
    if (out.judgeFirst === null) out.judgeFirst = jms; else out.judge.push(jms);
    const [rms] = await timed(() => session.lineJudge("base", i, input));
    out.repeat.push(rms);
    const s = putLineEdit(state, `base:${i}`, { ...input, text: j.text ?? input.text, verdict: j.verdict });
    const [pms] = await timed(() => session.preview(s, `base:${i}`));
    out.result.push(round(rms + pms));
  }
  return out;
}

/** ⓔ 의 대상: 100곳 문서(바꿀 말 "알파") + B 표본 가운데 missing 이 있는 것(바꿀 말 = missing). 느린 길 문서는 뺀다(기존 편집 몫 — B 의 측정) */
export function glyphReplaceTargets(bTargets) {
  const out = [];
  for (const { missing, ...t } of bTargets) {
    if (t.kind === "fixture") out.push({ ...t, replacement: "알파" });
    else if (t.kind === "sample" && missing) out.push({ ...t, replacement: missing });
  }
  return out;
}

/** ⓔ 문서 하나(자식에서): 화면 찾기 → 첫 걸음 → 둘째 걸음. ms 는 Node 의 엔진 세션 몫 */
export async function measureGlyphReplace(bytes, password, { query, replacement }) {
  const { screen, asked } = await screenFind(bytes, password, query);
  const session = engineSession();
  await session.open("base", bytes, password);
  const body = { query, replacement, judge: true };
  const results = new Map();
  const t0 = now();
  for (const i of asked) results.set(i, await session.lineReplace("base", i, body));
  const firstMs = round(now() - t0);
  const missing = [...results.values()].flatMap((r) => r.places).filter((p) => p.outcome?.ok === false && p.outcome.reason === "glyph-missing").length;
  let registerMs = 0, secondPages = 0;
  const policy = { allowFallback: true, choose: async (needs) => { const c = fallbackChoice(needs); const t = now(); await session.registerOwned([c.key.slice("owned:".length)]); registerMs += now() - t; return c; } };
  const ask = async (page, fonts) => { secondPages++; results.set(page, await session.lineReplace("base", page, { ...body, fonts })); };
  const t1 = now();
  await fontPass(results, { policy, signal: new AbortController().signal, ask, progress: () => {}, check: () => {} });
  const secondMs = round(now() - t1);
  await session.close();
  const places = [...results.values()].flatMap((r) => r.places);
  return {
    askedPages: asked.length, screenTotal: [...screen.values()].reduce((a, b) => a + b, 0), places: places.length, glyphMissing: missing,
    accepted: places.filter((p) => p.outcome?.ok).length, secondPages, firstMs, secondMs, registerMs: round(registerMs), totalMs: round(firstMs + secondMs),
  };
}

/** ⓔ 자식(문서 하나) */
export async function runGlyphReplaceChild(t) {
  const r = await measureGlyphReplace(new Uint8Array(readFileSync(t.path)), t.password, t);
  return { ...r, rssMiB: Math.round(process.resourceUsage().maxRSS / 1024) };
}

/** ⓔ 어미: 대상마다 새 자식(script --glyph-replace, 시간·RSS 한도)으로 하나씩 */
export async function measureGlyphReplaceAll(script, fixtureDir, fixturesOnly) {
  const rows = [];
  for (const t of glyphReplaceTargets(await replaceTargets(fixtureDir, fixturesOnly))) {
    if (statSync(t.path).size > CHILD_LIMITS.maxBytes) { rows.push({ name: t.name, kind: t.kind, skip: "크기 한도" }); continue; }
    const run = await runWatched(process.execPath, [script, "--glyph-replace", JSON.stringify(t)], { timeoutMs: CHILD_LIMITS.baseTimeoutMs * 2, rssLimitBytes: CHILD_LIMITS.engineRss });
    const r = run.timedOut || run.rssExceeded ? { skip: run.timedOut ? "시간 한도" : "메모리 한도" } : lastJsonLine(run.stdout) ?? { skip: `출력 없음: ${run.stderr.trim().slice(-200)}` };
    rows.push({ name: t.name, kind: t.kind, query: t.query, replacement: t.replacement, ...r });
    console.log(`[모두 바꾸기 + 둘째 걸음] ${t.name} … ${r.skip ?? `곳 ${r.places}(glyph-missing ${r.glyphMissing} → 받음 ${r.accepted}) · 첫 걸음 ${r.firstMs}ms + 둘째 ${r.secondMs}ms = ${r.totalMs}ms`}`);
  }
  return rows;
}

/** ⓔ 3초 판정: 100곳 문서 하나만(스펙 8.2 "[모두 바꾸기] 100곳: 요약 3초", B 관례 — perf-stage4.mjs 의 replaceSummary100). 없거나 건너뛰면 null */
export function glyphReplaceVerdict(rows, target) {
  const fixture = rows.find((r) => r.kind === "fixture" && !r.skip);
  return fixture ? fixture.totalMs <= target : null;
}

/** ⓔ 표본 행의 기록(판정 없음 — 수정 2 보충): 곳·합·첫/둘째 걸음과 각각의 100곳당 ms. 건너뛴 행은 이름과 까닭만 */
export function glyphReplaceSampleRecord(rows) {
  const per100 = (ms, n) => (n > 0 ? Math.round((ms * 100) / n) : null);
  return rows.filter((r) => r.kind === "sample").map((r) => (r.skip ? { name: r.name, skip: r.skip } : {
    name: r.name, places: r.places, glyphMissing: r.glyphMissing, accepted: r.accepted, totalMs: r.totalMs, firstMs: r.firstMs, secondMs: r.secondMs,
    per100Ms: per100(r.totalMs, r.places), firstPer100Ms: per100(r.firstMs, r.places), secondPer100Ms: per100(r.secondMs, r.places),
  }));
}

/** 문서들의 ⓑ·ⓒ 묶음 */
export function summarizeGlyph(docs, stats) {
  const ok = docs.filter((d) => d.glyph);
  return {
    judgeFirst: stats(ok.map((d) => d.glyph.judgeFirst).filter((x) => x !== null)),
    judge: stats(ok.flatMap((d) => d.glyph.judge)),
    judgeAll: stats(ok.flatMap((d) => [...(d.glyph.judgeFirst === null ? [] : [d.glyph.judgeFirst]), ...d.glyph.judge])),
    repeat: stats(ok.flatMap((d) => d.glyph.repeat)),
    result: stats(ok.flatMap((d) => d.glyph.result)),
    sample: stats(ok.map((d) => d.glyph.sample?.ms).filter((x) => x !== undefined)),
    docs: ok.filter((d) => d.glyph.judgeFirst !== null).length,
  };
}
