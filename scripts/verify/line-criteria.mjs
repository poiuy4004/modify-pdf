// 4단계 A 검증(과제 15)의 기준 1·2·3·10 을 문서 하나에서 판정한다(line-child.mjs 가 차례로 부른다). 판정은 line-checks*.mjs 의 함수가,
// 편집 묶음은 line-run.mjs 가 만든다. 결과 꼴: { status: "PASS"|"FAIL"|"NONE", count, failures: [{ page, line, reason }], note, ... }
import { readFileSync } from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { dropLineEdit, putLineEdit } from "../../src/core/line-edits.ts";
import { codeBytes } from "./line-facts.mjs";
import { checkErased, checkKeepOrigins, checkNoOrphanContent, checkOutsidePixels, checkRetypeBytes, traceCount, withOrphan } from "./line-checks.mjs";
import { penPages } from "./line-pen.mjs";
import { contentsOf, openLib } from "./object-pdf.mjs";
import { message, newStats, tally } from "./line-run.mjs";
import { editBox, inkNote, inkUnknownLines, unembedded } from "./line-edit-box.mjs";

const joined = (list) => Buffer.concat(list.map((b) => Buffer.from(b)));
const verdictOf = (failures, count, extra = {}) => ({ status: count === 0 ? "NONE" : failures.length ? "FAIL" : "PASS", count, failures, ...extra });
const refusedNote = (batch) => {
  const by = {};
  for (const r of batch.refused) by[r.reason] = (by[r.reason] ?? 0) + 1;
  return Object.keys(by).length ? `받지 않음 ${JSON.stringify(by)}` : "";
};
const pagesOf = (accepted) => [...new Set(accepted.map((e) => e.page))].sort((a, b) => a - b);

/**
 * 기준 1: 원점 유지 편집 묶음 — 갈래가 빈 것, 펜 원점 모두 같음, 편집 상자(줄 잉크 상자 — line-edit-box.mjs) 밖 화소 0(PDF.js·poppler).
 * 내장 안 된 폰트의 줄과 윤곽을 읽지 못한 줄(inkKnown false)을 따로 센다
 */
export async function keepCriterion(doc, job, batch, original) {
  if (!batch.saved) return verdictOf([], 0, { note: refusedNote(batch) });
  const failures = batch.accepted.filter((e) => e.verdict.tags.length > 0).map((e) => ({ page: e.page + 1, line: e.line, reason: `갈래가 비지 않음 ${JSON.stringify(e.verdict.tags)}` }));
  const pages = pagesOf(batch.accepted);
  const origins = checkKeepOrigins(await penPages(original, pages, job.password), await penPages(batch.saved.bytes, pages, job.password));
  for (const p of origins.detail.pages.filter((x) => !x.same)) failures.push({ page: p.page + 1, line: null, reason: `펜 원점 최대 ${p.worst}pt(글자 ${p.firstDiff})` });
  const boxes = pages.map((index) => ({ index, boxes: batch.accepted.filter((e) => e.page === index).map((e) => editBox(doc, index, e.line)).filter(Boolean) }));
  const pixels = await checkOutsidePixels({ ref: doc.bare, out: batch.saved, password: job.password, pages: boxes, workDir: job.workDir });
  const inkUnknown = inkUnknownLines(doc, batch.accepted);
  for (const p of pixels.detail.pages.filter((x) => x.pdfjs !== 0 || x.poppler !== 0)) failures.push({ page: p.page, line: null, reason: `상자 밖 화소 PDF.js ${p.pdfjs}·poppler ${p.poppler} ${JSON.stringify(p.bbox)}` });
  const plain = batch.accepted.filter((e) => unembedded(doc, e));
  const plainFailed = plain.filter((e) => failures.some((f) => f.page === e.page + 1)).length;
  return verdictOf(failures, batch.accepted.length, {
    unembedded: plain.length, unembeddedFailed: plainFailed, inkUnknown, worst: Math.max(0, ...origins.detail.pages.map((p) => p.worst)),
    note: [refusedNote(batch), plain.length ? `내장 안 된 폰트 줄 ${plain.length}(실패 쪽에 든 것 ${plainFailed})` : "", inkNote(inkUnknown)].filter(Boolean).join(" · "),
  });
}

/** 기준 2: 고른 줄마다 같은 글로 판정 → unchanged, 그리고 "바꿨다가 되돌린" 상태(편집 없음)의 저장에서 그 쪽들의 풀린 내용 = 원본의 것 */
export async function retypeCriterion(doc, job, lines, original) {
  const failures = [];
  for (const l of lines) {
    const j = await doc.session.lineJudge("base", l.page, { line: l.line, print: l.print, text: l.from });
    if (!j.ok || !j.unchanged) failures.push({ page: l.page + 1, line: l.line, reason: `같은 글 판정 ${JSON.stringify(j)}` });
  }
  if (lines.length === 0) return verdictOf([], 0);
  const first = lines[0];
  const id = `base:${first.page}`;
  const back = dropLineEdit(putLineEdit(doc.state, id, { line: first.line, print: first.print, text: `${first.from}X`, verdict: { tags: ["shifted"], erased: 0, overflow: false } }), id, first.line);
  const built = await doc.session.build(back, true);
  const [a, b] = [await openLib(original, job.password), await openLib(built.bytes, job.password)];
  const pages = pagesOf(lines);
  for (const i of pages) {
    const c = checkRetypeBytes(joined(contentsOf(a, i)), joined(contentsOf(b, i)));
    if (!c.pass) failures.push({ page: i + 1, line: null, reason: `풀린 내용 바이트가 다름 ${JSON.stringify(c.detail)}` });
  }
  return verdictOf(failures, lines.length + pages.length);
}

/**
 * 지운 글자들을 같은 조각 안에서 이어진 덩어리로(코드 바이트를 이은 것). font = 쪽 자원의 폰트 이름(그 폰트로 찍은 문자열만 센다 — 한 쪽에 1바이트·
 * 2바이트 폰트가 섞이면 다른 폰트 문자열 안의 같은 바이트를 세게 된다), step = 그 폰트가 이 쪽에서 쓴 코드가 모두 같은 길이면 그 길이, 아니면 1
 */
function erasedRuns(model, units, erasedKs) {
  const gs = units.filter((u) => u.kind === "glyph" && erasedKs.includes(u.k)).sort((a, b) => a.k - b.k);
  const runs = [];
  let cur = null;
  for (const g of gs) {
    if (cur && cur.show === g.show && cur.piece === g.piece && cur.end === g.offset) { cur.bytes.push(...g.code); cur.end = g.offset + g.code.length; continue; }
    cur = { show: g.show, piece: g.piece, end: g.offset + g.code.length, bytes: [...g.code], font: g.fontName };
    runs.push(cur);
  }
  return runs.map((r) => {
    const lengths = new Set(model.read.glyphs.filter((g) => g.fontName === r.font).map((g) => g.unit.bytes));
    return { bytes: Uint8Array.from(r.bytes), font: r.font, step: lengths.size === 1 ? [...lengths][0] : 1 };
  });
}

/**
 * 지울 것으로 기대하는 횟수: 원본 쪽의 조각(찍기 명령의 한 문자열) 가운데 그 폰트로 찍은 것마다 글자 코드를 이어, 덩어리 r 이 글자 경계에서 시작해
 * 글자 경계에서 끝나는 자리(왼쪽부터 겹치지 않게)를 찾고, 그 가운데 지운 글자를 하나라도 품은 것의 수. 지운 덩어리 자신뿐 아니라 다른 편집이 일부를
 * 지운 같은 바이트 열(". " 의 "." 를 지운 줄 끝 지우기 등)도 사라지기 때문이다. 조각의 글자 배치는 엔진이 읽은 쪽 모형(show·piece·offset)에서 얻는다
 */
function expectedRemovals(model, erased, r) {
  const pieces = Map.groupBy(model.read.glyphs.filter((g) => g.show >= 0 && g.fontName === r.font), (g) => `${g.show}:${g.piece}`);
  let n = 0;
  for (const list of pieces.values()) {
    const gs = list.sort((a, b) => a.offset - b.offset).map((g) => ({ k: g.k, code: codeBytes(g.unit) }));
    for (let i = 0; i < gs.length; i++) {
      let len = 0, j = i, hit = false;
      while (j < gs.length && len < r.bytes.length && gs[j].code.every((b, t) => r.bytes[len + t] === b)) { len += gs[j].code.length; hit ||= erased.has(gs[j].k); j++; }
      if (len !== r.bytes.length) continue;
      if (hit) n++;
      i = j - 1;
    }
  }
  return n;
}

/** (4단계 C 과제 14 — line-child-c.mjs 도 쓴다) 기준 3 ⓐ: 쪽마다 지운 덩어리(폰트·바이트가 같은 것끼리 하나로)의 그 폰트 문자열 안 횟수 = 원본 − 지울 것으로 기대하는 횟수(expectedRemovals) */
export async function erasedCounts(doc, job, batch, original) {
  const [a, b] = [await openLib(original, job.password), await openLib(batch.saved.bytes, job.password)];
  const failures = [];
  for (const page of pagesOf(batch.accepted)) {
    const model = doc.models.get(page);
    const edits = batch.accepted.filter((e) => e.page === page);
    const runs = edits.flatMap((e) => erasedRuns(model, doc.units.get(`${page}:${e.line}`), e.erased)).filter((r) => r.font !== null);
    const erased = new Set(edits.flatMap((e) => e.erased));
    const distinct = new Map(runs.map((r) => [`${r.font}:${r.step}:${Buffer.from(r.bytes).toString("hex")}`, r]));
    for (const [key, r] of distinct) {
      const c = checkErased(joined(contentsOf(a, page)), joined(contentsOf(b, page)), r.bytes, expectedRemovals(model, erased, r), r.step, r.font);
      if (!c.pass) failures.push({ page: page + 1, line: null, reason: `코드 열 ${key} 횟수 ${JSON.stringify(c.detail)}` });
    }
  }
  return failures;
}

/** 기준 3: ⓐ 코드 열 횟수, ⓑ 닿지 않는 내용 스트림 없음, ⓒ 양성 대조(옛 내용을 남긴 파일을 ⓑ 가 잡음), 6.4 "남을 수 있는 것"(기록) */
export async function eraseCriterion(doc, job, batch, original) {
  if (!batch.saved) return verdictOf([], 0, { note: refusedNote(batch) });
  const failures = await erasedCounts(doc, job, batch, original);
  const orphans = await checkNoOrphanContent(batch.saved.bytes, job.password);
  if (!orphans.pass) failures.push({ page: null, line: null, reason: `닿지 않는 스트림 ${JSON.stringify(orphans.detail.orphans.slice(0, 5))}` });
  const page = batch.accepted[0].page;
  const old = joined(contentsOf(await openLib(original, job.password), page));
  const control = await checkNoOrphanContent(await withOrphan(batch.saved.bytes, old, job.password));
  if (control.pass) failures.push({ page: page + 1, line: null, reason: "양성 대조: 옛 내용을 남긴 파일을 잡지 못함" });
  const traces = await traceCount(batch.saved.bytes, batch.accepted.map((e) => [...e.from].filter((_, i) => e.at.includes(i)).join("")), job.password);
  const kinds = {};
  for (const e of batch.accepted) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
  return verdictOf(failures, batch.accepted.length, { kinds, traces, controlCaught: !control.pass, note: [refusedNote(batch), `갈래 ${JSON.stringify(kinds)} · 남을 수 있는 곳의 지운 글 ${JSON.stringify(traces)}`].filter(Boolean).join(" · ") });
}

/** 기준 10(암호 문서): 결과가 암호 없이는 열리지 않고 그 암호로는 열린다(PDF.js) */
export async function cryptCriterion(job, saved) {
  if (!job.password || !saved) return verdictOf([], 0);
  const opens = async (password) => {
    const task = getDocument({ data: saved.bytes.slice(), verbosity: 0, ...(password ? { password } : {}) });
    try { await task.promise; return true; } catch (e) { return message(e); } finally { await task.destroy(); }
  };
  const [without, withPw] = [await opens(null), await opens(job.password)];
  const failures = [];
  if (without === true) failures.push({ page: null, line: null, reason: "암호 없이 열림" });
  if (withPw !== true) failures.push({ page: null, line: null, reason: `암호로 열리지 않음: ${withPw}` });
  return verdictOf(failures, 1, { note: `암호 없이: ${without === true ? "열림" : "열리지 않음"}` });
}

/** 판정만 하는 갈래(7③·8): 까닭별 수. violation(j, e) 이 참인 판정은 실패 목록에(기록 기준이라 종료 코드에는 들지 않는다) */
export async function judgeOnly(doc, edits, violation = () => null) {
  const stats = newStats();
  const failures = [];
  for (const e of edits) {
    const j = await doc.session.lineJudge("base", e.page, { line: e.line, print: e.print, text: e.text });
    tally(stats, j);
    const v = violation(j, e);
    if (v) failures.push({ page: e.page + 1, line: e.line, reason: v });
  }
  return { status: edits.length ? (failures.length ? "FAIL" : "RECORD") : "NONE", count: edits.length, failures, stats, note: `받음 ${stats.ok}/${stats.total} ${JSON.stringify(stats.refusals)}${Object.keys(stats.blocks).length ? ` blocked ${JSON.stringify(stats.blocks)}` : ""}` };
}

export const readOriginal = (path) => new Uint8Array(readFileSync(path));
