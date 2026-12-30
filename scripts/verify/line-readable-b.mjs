// 4단계 B 기준 4(읽히는 글 — 스펙 8.1-4, 과제 12 수정 1 조정자 판정: 통과 기준). 편집마다 저장본에서:
//  - PDF.js 글자층(getTextContent 의 str 을 이은 쪽 글)에 새 줄 글이 있다.
//  - 앱 찾기(src/core/find.ts — 화면 찾기와 같은 접기: NFC·소문자)가 그 쪽 항목에서 새 줄 글을 찾는다. 항목·검색어 모두 공백을 뺀 글로 견준다
//    (줄 글의 가상 공백과 PDF.js 항목의 공백이 다를 수 있어 A 기준 4 와 같은 "공백 무시" 비교 — line-checks-flow.mjs bare).
//  - pdftotext: 원본 -layout 글에 원래 줄 글이 이어진 글로 있던 편집만 판정한다(스펙 문구). -layout 이 옆 단·옆 개체와 섞어 가르면 -layout 없는 읽기(-raw —
//    내용 스트림 차례)로 판정한다(archives-palgan-20100507 6쪽 줄 29: -layout·기본 읽기는 "재분류를 / 2 의무화했고," 로 갈랐고 -raw 는 이었다 — 확인).
// 견줄 글은 공백·부드러운 붙임표·U+200B(폭 없는 공백 — clik-nia-gdx 6쪽 줄 31: 줄 글에 둘, PDF.js 글자층에는 없음, 확인)를 뺀 글(norm).
// 예외 하나: 글자 원점이 쪽 상자 밖인 글자는 어느 뷰어도 글자층에 넣지 않는다(PDF.js pdf.worker.mjs compareWithLastPosition — viewBox 밖이면 버림).
// 그 글자는 엔진과 따로 짠 PDF.js 펜(line-pen.mjs — 원점·폭·쪽 상자 view)으로 가려 견줄 글에서 빼고 건수를 적는다. 뺀 줄이 엔진이 넘침을 알린 줄
// (verdict.overflow)과 맞는지 대조해 적는다. 줄 글자는 서식 묶음이면 원본 펜의 편집 줄 범위(글자 수가 같아 같은 색인), 바꾸기 묶음이면 저장본 펜에서
// 원본 줄 상자의 세로 띠에 든 글자다.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { join, resolve } from "node:path";
import { findInPage, prepareQuery } from "../../src/core/find.ts";
import { bare } from "./line-checks-flow.mjs";
import { penRange } from "./line-criteria-b.mjs";
import { penPages } from "./line-pen.mjs";
import { popplerTexts } from "./line-run.mjs";

const PDFJS = resolve(import.meta.dirname, "../../node_modules/pdfjs-dist");
const PATHS = { cMapUrl: `${join(PDFJS, "cmaps")}/`, cMapPacked: true, standardFontDataUrl: `${join(PDFJS, "standard_fonts")}/` };

/** 견줄 글: 공백·U+00AD·U+200B 를 뺀다 */
export const norm = (s) => bare(s).replace(/​/gu, "");

/** PDF.js 가 글자층에서 버리는 글자(가로 글 — 원점 x 가 오른쪽 밖, 원점 + 폭이 왼쪽 밖, y 가 위·아래 밖) */
export const offPage = (g, view) => g.x + g.w < view[0] || g.x > view[2] || g.y < view[1] || g.y > view[3];

/** 쪽 밖 글자를 뺀 견줄 글. 줄 끝의 쪽 밖 글자면 그 글을 끝에서 떼고, 아니면 쪽 안 글자만 잇는다. { want, off(뺀 글자 수) } */
export function expectedText(text, glyphs, view) {
  const want = norm(text);
  const out = (glyphs ?? []).filter((g) => offPage(g, view));
  if (out.length === 0) return { want, off: 0 };
  const tail = norm(out.map((g) => g.text).join(""));
  if (tail !== "" && want.endsWith(tail)) return { want: want.slice(0, want.length - tail.length), off: out.length };
  return { want: norm(glyphs.filter((g) => !offPage(g, view)).map((g) => g.text).join("")), off: out.length };
}

/** 앱 찾기: 공백을 뺀 항목에서 findInPage(화면과 같은 접기)로 */
const appFinds = (items, want, page) => findInPage(items.map((it) => ({ str: norm(it.str), hasEOL: false })), prepareQuery(want), page).length > 0;

/**
 * 편집 하나: e = { page, line, from, text, overflow, glyphs(줄의 저장본 펜 글자 또는 null), view, pdfjsBefore, items(저장본 쪽 항목), layoutBefore,
 * layoutAfter, rawAfter }. 결과: { page, line, text, empty, pdfjs, find, poppler("pass"|"fail"|"unchecked"), rawRescue, off, overflow, origMissing }
 */
export function judgeReadableEdit(e) {
  const base = { page: e.page, line: e.line, text: e.text, overflow: e.overflow === true };
  if (norm(e.text) === "") return { ...base, empty: true, pdfjs: true, find: true, poppler: "unchecked", rawRescue: false, off: 0, origMissing: false };
  const { want, off } = expectedText(e.text, e.glyphs, e.view);
  const has = (s) => want === "" || norm(s ?? "").includes(want);
  const pdfjs = has(e.items.map((it) => it.str).join(""));
  const find = want === "" || appFinds(e.items, want, e.page);
  const checked = norm(e.layoutBefore ?? "").includes(norm(e.from));
  const layoutOk = has(e.layoutAfter), rawOk = has(e.rawAfter);
  const poppler = !checked ? "unchecked" : layoutOk || rawOk ? "pass" : "fail";
  return { ...base, empty: false, pdfjs, find, poppler, rawRescue: checked && !layoutOk && rawOk, off, origMissing: !norm(e.pdfjsBefore ?? "").includes(norm(e.from)) };
}

/** 묶음들([{ label, rows }])의 행 → 기준 결과(통과 기준). 쪽 밖 글자·넘침 대조·pdftotext 판정 수를 적는다 */
export function readableVerdictB(batches) {
  const failures = [], all = batches.flatMap((b) => b.rows.map((r) => ({ ...r, label: b.label })));
  for (const r of all) {
    const at = { page: r.page + 1, line: r.line };
    if (!r.pdfjs) failures.push({ ...at, reason: `${r.label}: PDF.js 글자층에 새 글 없음 ${JSON.stringify(r.text)}` });
    if (!r.find) failures.push({ ...at, reason: `${r.label}: 앱 찾기가 새 글을 찾지 못함 ${JSON.stringify(r.text)}` });
    if (r.poppler === "fail") failures.push({ ...at, reason: `${r.label}: pdftotext(-layout·-raw)에 새 글 없음 ${JSON.stringify(r.text)}` });
  }
  const offRows = all.filter((r) => r.off > 0);
  const off = { lines: offRows.length, glyphs: offRows.reduce((n, r) => n + r.off, 0), withOverflow: offRows.filter((r) => r.overflow).length, withoutOverflow: offRows.filter((r) => !r.overflow).length, overflowNotOff: all.filter((r) => r.overflow && r.off === 0).length };
  const live = all.filter((r) => !r.empty);
  const poppler = { checked: live.filter((r) => r.poppler !== "unchecked").length, unchecked: live.filter((r) => r.poppler === "unchecked").length, rawRescued: live.filter((r) => r.rawRescue).length };
  const origMissing = live.filter((r) => r.origMissing).length;
  const status = all.length === 0 ? "NONE" : failures.length ? "FAIL" : "PASS";
  return {
    status, count: all.length, failures, off, poppler, origMissing,
    note: `편집 ${all.length}(줄 전부 지움 ${all.length - live.length}) · 쪽 밖 글자를 뺀 줄 ${off.lines}(글자 ${off.glyphs}; 엔진 넘침 표시와 같음 ${off.withOverflow}, 표시 없음 ${off.withoutOverflow}; 넘침 표시인데 쪽 밖 글자 없음 ${off.overflowNotOff}) · pdftotext 판정 ${poppler.checked}(-raw 로 이은 것 ${poppler.rawRescued}) · 기록만 ${poppler.unchecked} · 원본 글자층에 원래 줄 글이 없던 것 ${origMissing}`,
  };
}

/** 저장본 쪽들의 getTextContent 항목 { str, hasEOL }: Map(쪽 → 항목) */
async function itemsOf(bytes, pages, password) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0, ...PATHS, ...(password ? { password } : {}) });
  try {
    const pdf = await task.promise, out = new Map();
    for (const i of pages) {
      const page = await pdf.getPage(i + 1);
      out.set(i, (await page.getTextContent()).items.flatMap((it) => ("str" in it && typeof it.str === "string" ? [{ str: it.str, hasEOL: it.hasEOL === true }] : [])));
      page.cleanup();
    }
    return out;
  } finally {
    await task.destroy();
  }
}

/** 편집 줄의 저장본 펜 글자: 서식이면 원본 펜의 줄 범위(같은 색인), 바꾸기면 원본 줄 상자의 세로 띠 */
function lineGlyphs(doc, e, beforePen, afterPen, replace) {
  if (!replace) {
    const r = penRange(beforePen, doc.units.get(`${e.page}:${e.line}`));
    return r === null ? null : afterPen.slice(r.a, r.b + 1);
  }
  const box = doc.pages.find((p) => p.index === e.page)?.lines.find((l) => l.line === e.line)?.box;
  return box ? afterPen.filter((g) => g.y >= box[1] && g.y <= box[3]) : null;
}

/** 묶음 하나의 행. texts = { pdfjsBefore: Map, layoutBefore: Map }(A 와 같은 원본 글) */
export async function readableRowsB(doc, job, batch, texts, original) {
  const pages = [...new Set(batch.accepted.map((e) => e.page))].sort((a, b) => a - b);
  const replace = batch.label === "b-replace";
  const [items, afterPen, beforePen] = [await itemsOf(batch.saved.bytes, pages, job.password), await penPages(batch.saved.bytes, pages, job.password), replace ? null : await penPages(original, pages, job.password)];
  const layoutAfter = popplerTexts(batch.saved.path, job.password, true), rawAfter = popplerTexts(batch.saved.path, job.password, "raw");
  return batch.accepted.map((e) => judgeReadableEdit({
    page: e.page, line: e.line, from: e.from, text: e.text, overflow: e.verdict?.overflow, view: afterPen.get(e.page).view,
    glyphs: lineGlyphs(doc, e, beforePen?.get(e.page), afterPen.get(e.page), replace),
    pdfjsBefore: texts.pdfjsBefore.get(e.page), items: items.get(e.page), layoutBefore: texts.layoutBefore.get(e.page), layoutAfter: layoutAfter[e.page], rawAfter: rawAfter[e.page],
  }));
}
