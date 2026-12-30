// 4단계 C 검증(과제 14)의 기준 8 자식 프로세스 — G-a(가져온 글자의 원점)·G-b(음성 대조)를 시험 문서 넷(glyph-fixtures.mjs)에서 잰다.
// 판정은 앱과 같은 길이다: 엔진 line-judge(glyph-missing → needs) → line-font-sample(조각 폭 표) → 판정 워커의 처리기(judge-handler.ts —
// pdf-sample 은 PDF.js 글자표, judge 는 같은 글꼴 판정 R2) → 판정 기억으로 갈래(line-font-decide.ts decideTag) → 글꼴 선택을 실은 line-judge → build.
// 판정 워커의 PDF.js 는 Float16 을 끈 채 불러야 하므로(pdfjs-float32.ts) 이 자식은 loadPdfjsFloat32 를 맨 먼저 부르고, PDF.js 를 싣는 모듈
// (line-pen.mjs 등)은 그 뒤에 늦게 불러온다(같은 모듈을 함께 쓴다 — 펜은 경로 정밀도와 무관). 출력: 표준 출력 마지막 줄에 JSON 한 줄.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadPdfjsFloat32 } from "../../src/judge/pdfjs-float32.ts";
import { handleJudgeRequest } from "../../src/judge/judge-handler.ts";
import { samplePages } from "../../src/core/glyph-sample.ts";
import { createDocState } from "../../src/core/doc-state.ts";
import { putLineEdit } from "../../src/core/line-edits.ts";
import { ownedKey } from "../../src/core/glyph-font-key.ts";
import { decideTag } from "../../src/app/line-font-decide.ts";
import { FONT_FILES } from "../../src/app/font-manifest.ts";
import { GLYPH_DIR, GLYPH_FONTS, SENTENCE_A, SENTENCE_B, fixtureName } from "./glyph-fixtures.mjs";
import { engineSession } from "./object-session.mjs";

const out = (r) => process.stdout.write(`${JSON.stringify({ ...r, selfRss: process.resourceUsage().maxRSS * 1024 })}\n`);
const DIR = `${resolve(import.meta.dirname, "../../node_modules/pdfjs-dist")}/`;
const ASSETS = { cMapUrl: `${DIR}cmaps/`, standardFontDataUrl: `${DIR}standard_fonts/` };
const CANDIDATES = [...GLYPH_FONTS, "pen-400"];
const deps = { fontkit: () => import("@cantoo/fontkit"), pdfjs: loadPdfjsFloat32 };

/** 판정 워커 처리기에 요청 하나(답 하나 — step 은 버린다) */
function ask(req) {
  return new Promise((done, fail) => handleJudgeRequest({ id: 1, ...req }, (m) => { if (m.type === "error") fail(new Error(m.message)); else if (m.type !== "step") done(m.result); }, deps));
}

/** 조각 하나의 판정 입력(엔진 폭 표 + PDF.js 글자표). 판정할 수 없으면 null */
async function sampleOf(session, bytes, slot) {
  const side = await session.lineFontSample("a", 0, slot.key);
  if (!side.slot.judgeable) return { sample: null, counts: null };
  const r = await ask({ type: "pdf-sample", pdf: bytes, pages: samplePages(0, 1), side: { names: side.names, nonEmbeddedNames: side.nonEmbeddedNames, identity: side.identity, widths: side.widths }, assets: ASSETS });
  return { sample: r.sample.ok ? r.sample.sample : null, counts: r.counts, why: r.sample.ok ? null : r.sample.why };
}

/** 후보 글꼴 하나의 판정(시간 포함) */
async function judgeWith(sample, k) {
  const t0 = performance.now();
  const r = await ask({ type: "judge", sample, font: { bytes: new Uint8Array(readFileSync(join(import.meta.dirname, "../../public", FONT_FILES[k].path))), face: 0 } });
  return { candidate: k, verdict: r.verdict, why: r.why, compared: r.compared, missing: r.missing, rescued: r.rescued, widthMax: r.widthMax, outlineMax: Number.isFinite(r.outlineMax) ? r.outlineMax : String(r.outlineMax), ms: Math.round(performance.now() - t0) };
}

/** 글꼴 하나: 고칠 줄들의 needs → 판정(자기·다른 넷) → 갈래 → 넣기 → 저장 → 펜 판정 */
async function oneFont(font, pen) {
  const bytes = new Uint8Array(readFileSync(join(GLYPH_DIR, fixtureName(font, "a")))), answer = new Uint8Array(readFileSync(join(GLYPH_DIR, fixtureName(font, "b"))));
  const session = engineSession();
  await session.open("a", bytes);
  await session.registerOwned(GLYPH_FONTS);
  const lines = (await session.lineInfo("a", 0)).lines.filter((l) => l.block === null);
  const changed = lines.map((l, n) => ({ l, n })).filter(({ n }) => SENTENCE_A[n] !== SENTENCE_B[n]);
  const missing = [];
  for (const { l, n } of changed) missing.push(await session.lineJudge("a", 0, { line: l.line, print: l.print, text: SENTENCE_B[n] }));
  const needs = missing.flatMap((j) => j.needs ?? []);
  const slots = [...new Map(needs.map((x) => [x.slot.key, x.slot])).values()];
  const memory = new Map();
  const judged = [];
  for (const slot of slots) {
    const { sample, counts, why } = await sampleOf(session, bytes, slot);
    for (const k of CANDIDATES) {
      const r = sample === null ? { candidate: k, verdict: "unknown", why: why ?? "판정할 수 없는 조각" } : await judgeWith(sample, k);
      memory.set(`${slot.key}|${ownedKey(k)}`, r.verdict);
      judged.push({ slot: slot.baseName, counts, ...r });
    }
  }
  const tag = decideTag(needs, ownedKey(font), [], { verdict: (s, key) => memory.get(`${s}|${key}`) });
  const choice = { key: ownedKey(font), tag, name: FONT_FILES[font].label };
  let state = createDocState({ id: "a", name: fixtureName(font, "a"), byteLength: bytes.length, pageCount: 1 });
  const others = [], verdicts = [];
  for (const { l, n } of changed) {
    const edit = { line: l.line, print: l.print, text: SENTENCE_B[n], font: choice };
    const j = await session.lineJudge("a", 0, edit, others);
    verdicts.push({ line: n, ok: j.ok, reason: j.reason ?? null, tags: j.verdict?.tags ?? null, added: j.verdict?.added ?? null });
    if (!j.ok) continue;
    const e = { ...edit, text: j.text ?? edit.text, verdict: j.verdict };
    others.push(e);
    state = putLineEdit(state, "a:0", e);
  }
  const saved = (await session.build(state)).bytes;
  writeFileSync(join(GLYPH_DIR, `glyph-${font}-edited.pdf`), saved);
  const [pa, pb, ps] = [await pen.penOrigins(bytes, 0), await pen.penOrigins(answer, 0), await pen.penOrigins(saved, 0)];
  const tags = lines.map((_, n) => verdicts.find((v) => v.line === n)?.tags ?? null);
  const origins = pen.fixtureJudge(pa, pb, ps, tags);
  const size = pen.newSubsetSize(await pen.openLib(saved));
  const text = await pen.pdfjsText(saved);
  return { font, slots: slots.map((s) => ({ baseName: s.baseName, kind: s.kind, judgeable: s.judgeable })), judged, tag, verdicts, origins, size, bytes: { original: bytes.length, saved: saved.length }, readsBack: SENTENCE_B.every((s) => pen.bare(text).includes(pen.bare(s))) };
}

/** G-a·G-b 판정. judgeTally — line-criteria-c.mjs 의 셈(그 모듈은 PDF.js 를 Float32 로 바꾼 뒤 main 이 동적으로 불러 넘긴다) */
function criteriaOf(fonts, judgeTally) {
  const aFail = fonts.flatMap((f) => {
    const self = f.judged.filter((j) => j.candidate === f.font);
    const why = [];
    if (self.length === 0 || self.some((j) => j.verdict !== "accept")) why.push(`자기 글꼴 판정 ${self.map((j) => j.verdict).join(",") || "없음"}`);
    if (f.tag !== "imported") why.push(`갈래 ${f.tag}`);
    if (f.verdicts.some((v) => !v.ok || !v.tags?.includes("imported"))) why.push(`넣기 ${JSON.stringify(f.verdicts)}`);
    if (!f.origins.pass) why.push(f.origins.reasons.join(", "));
    if (!f.readsBack) why.push("저장본 글자층에 문장 B 가 없음");
    return why.length ? [{ page: 1, line: null, reason: `${f.font}: ${why.join("; ")}` }] : [];
  });
  const neg = fonts.flatMap((f) => f.judged.filter((j) => j.candidate !== f.font).map((j) => ({ ...j, font: f.font })));
  const tally = judgeTally(neg); // 모두 reject 일 때만 pass(unknown·accept 는 실패, 빈 목록도 실패)
  const bFail = neg.filter((j) => j.verdict !== "reject").map((j) => ({ page: 1, line: null, reason: `${j.font} 조각 ↔ ${j.candidate}: ${j.verdict}(${j.why})` }));
  const worst = (key) => Math.max(...fonts.map((f) => f.origins[key]));
  return {
    gA: { status: aFail.length ? "FAIL" : "PASS", count: fonts.length, failures: aFail, note: `글꼴 ${fonts.length} · 새 글자 원점 − 정답 최대 ${worst("newMax").toFixed(4)}pt · 밀린 글자 최대 ${worst("pushMax").toFixed(4)}pt · 다른 글자 − 원본 최대 ${worst("keepMax").toFixed(4)}pt` },
    gB: { status: tally.pass ? "PASS" : "FAIL", count: neg.length, failures: bFail, tally, note: `조각 넷 × 후보 넷(다른 보유 셋 + 나눔펜글씨): reject ${tally.reject} · accept ${tally.accept} · unknown ${tally.unknown}` },
  };
}

async function main() {
  const hadFloat16 = typeof globalThis.Float16Array === "function"; // 지우기 전에 있었는가(없었으면 "Float32 만 나옴"은 증명이 아니다 — 과제 2 와 같은 확인)
  await loadPdfjsFloat32(); // 맨 먼저(머리 주석)
  const lineCriteria = await import("./line-criteria-c.mjs");
  const linePen = await import("./line-pen.mjs");
  const { openLib } = await import("./object-pdf.mjs");
  const { pdfjsTexts, bare } = await import("./line-checks-flow.mjs");
  const pen = { ...lineCriteria, penOrigins: linePen.penOrigins, openLib, bare, pdfjsText: async (b) => (await pdfjsTexts(b, [0])).get(0) ?? "" };
  const t0 = performance.now();
  const fonts = [];
  for (const font of GLYPH_FONTS) fonts.push(await oneFont(font, pen));
  out({ criteria: criteriaOf(fonts, lineCriteria.judgeTally), fonts, ms: Math.round(performance.now() - t0), hadFloat16 });
}

main().catch((e) => out({ fail: `기준 8 자식 오류: ${e instanceof Error ? e.stack : e}` }));
