// 4단계 A 검증(과제 15)의 문서 하나 준비와 편집 묶음 돌리기: 앱과 같은 엔진 요청(line-info → line-judge → build/preview)으로만 편집한다.
// line-child.mjs(검사 차례)가 쓴다. 묶음 = 한 갈래의 편집을 쪽마다 판정해(같은 쪽의 앞서 받은 편집을 others 로) 한 상태에 넣고 한 번 저장한 것.
// 4단계 B(과제 12): 편집에 서식(format)이 있으면 판정·상태·줄 정보 요청에 그대로 싣는다(앱의 toLineInput 과 같다 — 없으면 A 그대로).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createDocState } from "../../src/core/doc-state.ts";
import { putLineEdit } from "../../src/core/line-edits.ts";
import { engineSession } from "./object-session.mjs";
import { openFacts } from "./line-facts.mjs";
import { poppler } from "./edit-checks.mjs";
import { openLib } from "./object-pdf.mjs";
import { PDFArray, PDFDict, PDFName } from "@cantoo/pdf-lib";

export const MAX_PAGES = 50;
export const message = (e) => (e instanceof Error ? e.message : String(e));
const pw = (p) => (p ? ["-upw", p] : []);

/** 쪽 n 개 가운데 고르게 흩어진 많아야 MAX_PAGES 개(결정적) */
export const spreadPages = (n) => (n <= MAX_PAGES ? [...Array(n).keys()] : [...new Set(Array.from({ length: MAX_PAGES }, (_, i) => Math.floor((i * n) / MAX_PAGES)))]);

/** pdftotext 의 쪽 글들(쪽 나눔 \f). layout 이 참이면 -layout(보이는 행을 한 줄로), "raw" 면 -raw(내용 스트림 차례 — 4단계 B 기준 4 의 단 섞임 판정) */
export function popplerTexts(path, password, layout = false) {
  const r = poppler("pdftotext", [...pw(password), ...(layout === "raw" ? ["-raw"] : layout ? ["-layout"] : []), path, "-"]);
  return r.ok ? r.stdout.split("\f") : [];
}

/** 문서를 연다: 세션·사실·상태·고른 쪽들의 줄 정보(편집 없음)와 단위. 열지 못하면 { skip } */
export async function openDoc(job, bytes) {
  const session = engineSession();
  let info;
  try {
    info = await session.open("base", bytes, job.password);
  } catch (e) {
    return { skip: `엔진이 열지 못함(${message(e)})` };
  }
  const facts = await openFacts(bytes, job.password);
  const state = createDocState({ id: "base", name: job.name, byteLength: bytes.length, pageCount: info.pages.length });
  const pages = [], units = new Map(), models = new Map();
  for (const index of spreadPages(info.pages.length)) {
    const lineInfo = await session.lineInfo("base", index);
    const model = await facts.model(index);
    pages.push({ index, lines: lineInfo.lines, block: lineInfo.block, info: lineInfo });
    if (model === null) continue;
    models.set(index, model);
    for (const l of model.lines) units.set(`${index}:${l.n}`, facts.unitsOf(model, l));
  }
  const bare = await session.build(state, true);
  const barePath = join(job.workDir, "bare.pdf");
  writeFileSync(barePath, bare.bytes);
  return { session, facts, state, pages, units, models, pageCount: info.pages.length, bare: { bytes: bare.bytes, path: barePath } };
}

/** 판정 결과 세기(까닭별, blocked 는 LineBlock 마다 — block 이 없으면 쪽 수준 "") */
export function tally(stats, j) {
  stats.total++;
  if (j.ok) { stats.ok++; return; }
  stats.refusals[j.reason] = (stats.refusals[j.reason] ?? 0) + 1;
  if (j.reason === "blocked") stats.blocks[j.block ?? ""] = (stats.blocks[j.block ?? ""] ?? 0) + 1;
}
export const newStats = () => ({ total: 0, ok: 0, refusals: {}, blocks: {} });
/** 엔진 요청의 편집 입력(서식·글꼴 선택이 있으면 싣는다 — 글꼴은 4단계 C 과제 14) */
export const inputOf = (e) => ({ line: e.line, print: e.print, text: e.text, ...(e.format !== undefined ? { format: e.format } : {}), ...(e.font !== undefined ? { font: e.font } : {}) });

/**
 * 편집 묶음: 편집마다 판정(같은 쪽의 앞서 받은 편집을 others 로)해 받은 것(그대로가 아닌 것)을 상태에 넣고 저장한다. 판정에 text(접힌 공백)가 있으면
 * 그 글을 편집 값으로(과제 8 보강 4 — 화면과 같다). 받은 것이 없으면 saved 는 null
 */
export async function runBatch(doc, job, edits, label, stats = newStats()) {
  const accepted = [], refused = [];
  let state = doc.state;
  const onPage = new Map();
  for (const e of edits) {
    const others = onPage.get(e.page) ?? [];
    const j = await doc.session.lineJudge("base", e.page, inputOf(e), others.map(inputOf));
    tally(stats, j);
    if (!j.ok) { refused.push({ ...e, reason: j.reason, block: j.block ?? null, char: j.char ?? null }); continue; }
    if (j.unchanged) { refused.push({ ...e, reason: "unchanged" }); continue; }
    const edit = { line: e.line, print: e.print, text: j.text ?? e.text, ...(e.format !== undefined ? { format: e.format } : {}), ...(e.font !== undefined ? { font: e.font } : {}), verdict: j.verdict };
    state = putLineEdit(state, `base:${e.page}`, edit);
    onPage.set(e.page, [...others, edit]);
    accepted.push({ ...e, text: edit.text, verdict: j.verdict });
  }
  if (accepted.length === 0) return { label, accepted, refused, stats, saved: null, state };
  const built = await doc.session.build(state);
  const path = join(job.workDir, `${label}.pdf`);
  writeFileSync(path, built.bytes);
  return { label, accepted, refused, stats, state, saved: { bytes: built.bytes, path }, notices: built.notices };
}

/** 미리보기가 처음부터 subset 길로 가는 쪽인가(page-preview.ts 머리말: 카탈로그의 /OCProperties·/AcroForm 또는 그 쪽의 위젯) */
export function plannedSubset(pdf, index) {
  const cat = pdf.catalog;
  if (cat.get(PDFName.of("OCProperties")) !== undefined || cat.get(PDFName.of("AcroForm")) !== undefined) return true;
  const annots = pdf.getPage(index).node.lookup(PDFName.of("Annots"));
  if (!(annots instanceof PDFArray)) return false;
  return annots.asArray().some((a) => { const d = pdf.context.lookup(a); return d instanceof PDFDict && d.get(PDFName.of("Subtype")) === PDFName.of("Widget"); });
}

/** 묶음의 편집한 쪽마다 화면 미리보기·줄 정보 요청·저장본을 다시 연 줄 정보(8.1-5 의 입력) */
export async function screenInputs(doc, batch, job) {
  const byPage = Map.groupBy(batch.accepted, (e) => e.page);
  const reopened = engineSession();
  await reopened.open("saved", batch.saved.bytes, job.password);
  const barePdf = await openLib(doc.bare.bytes, job.password);
  // 미리보기 길: copy 길은 /Info 를 만들지 않고 subset 길은 바탕에 /Info 가 있으면 적는다 — 바탕에 /Info 가 있는 문서에서만 가를 수 있다
  const hasInfo = barePdf.context.trailerInfo.Info !== undefined;
  const out = [];
  for (const [index, edits] of byPage) {
    const id = `base:${index}`;
    const inputs = (batch.state.lineEdits[id] ?? []).map(inputOf);
    const info = await doc.session.lineInfo("base", index, inputs);
    const preview = await doc.session.preview(batch.state, id);
    const previewDoc = await openLib(preview.bytes);
    const subset = hasInfo ? previewDoc.context.trailerInfo.Info !== undefined : null;
    const subsetFallback = subset === null ? null : subset && !plannedSubset(barePdf, index);
    out.push({ id, index, info, preview, savedInfo: await reopened.lineInfo("saved", index), edited: new Map(edits.map((e) => [e.line, e.text])), subsetFallback });
  }
  return out;
}
