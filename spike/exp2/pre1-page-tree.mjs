// 실험 ① 쪽 목록 다시 짜기: (A) 저수준 한 층 다시 쓰기 / (B) removePage·insertPage.
// 대상: rich + spike/fixtures/pdf 전부 + samples/public 에서 쪽 수 2 이상인 것 이름 순 앞 10개. 문서마다 자식 프로세스 하나.
// 순서는 pickOrder(쪽 수)(10쪽 이상은 [7,0,3,9]). 저장 옵션은 엔진 build.ts 와 같게(rewrite·objectsPerTick·updateFieldAppearances·addDefaultPage).
// 잰다: pdfinfo 쪽 수, 쪽마다 pdftotext 글자가 원본 해당 쪽과 같은가, 쪽 크기·회전이 같은가, 책갈피·링크·이름 있는 목적지가
// 남긴 쪽의 새 자리를 가리키는가(dest-survey), 양식 칸 이름, rich 의 MARK 차례·A·B2·f0·f38·dest7.
// 사용(spike/ 에서): node exp2/pre1-page-tree.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildRich } from "./lib/rich-pdf.mjs";
import { inChild, isChild, runChild } from "./lib/child.mjs";
import { flatRewrite, highlevelRewrite, orphanPages, pickOrder } from "./lib/page-tree.mjs";
import { compareSurveys, surveyDests } from "./lib/dest-survey.mjs";
import { allTargets, message, normText, outDir, pdfinfoBoxes, pdfinfoPages, pdftotext, rel, writeJson } from "./lib/tools.mjs";
import { loadPdf } from "../../src/engine/load.ts";

export const SAVE_OPTIONS = { rewrite: true, objectsPerTick: Infinity, updateFieldAppearances: false, addDefaultPage: false };

const fieldNames = (doc) => { try { return doc.getForm().getFields().map((f) => f.getName()); } catch (e) { return `getFields 예외: ${message(e)}`; } };

async function method(job, which, bytes, origSurvey, origBoxes, origTexts, order) {
  const r = { method: which };
  try {
    const doc = await loadPdf(bytes, job.password);
    r.extra = which === "A" ? (flatRewrite(doc, order), undefined) : highlevelRewrite(doc, order);
    const out = await doc.save(SAVE_OPTIONS);
    const file = join(job.dir, `${which}.pdf`);
    writeFileSync(file, out);
    r.file = rel(file);
    r.pages = pdfinfoPages(file);
    if (r.pages !== order.length) r.problems = [`쪽 수 ${r.pages} ≠ ${order.length}`];
    const boxes = pdfinfoBoxes(file, r.pages);
    r.boxMismatch = order.map((o, k) => ({ k, want: origBoxes[o], got: boxes[k] }))
      .filter(({ want, got }) => !got || want.w !== got.w || want.h !== got.h || want.rot !== got.rot);
    r.textMismatch = [];
    for (let k = 0; k < Math.min(order.length, r.pages); k++) {
      const t = normText(pdftotext(file, { first: k + 1 }));
      if (t !== origTexts[order[k]]) r.textMismatch.push({ k, orig: order[k], got: t.slice(0, 80), want: origTexts[order[k]].slice(0, 80) });
    }
    const re = await loadPdf(out, undefined);
    r.dests = compareSurveys(origSurvey, surveyDests(re, (k) => order[k]), order);
    r.fields = fieldNames(re);
    r.orphanPageObjects = orphanPages(re);
    if (job.rich) {
      const marks = pdftotext(file).match(/MARK-\d-[0-9a-f]{8}/g) ?? [];
      r.rich = {
        markOrder: marks.map((m) => Number(m[5])),
        f0: Array.isArray(r.fields) && r.fields.includes("f0"),
        f38: Array.isArray(r.fields) && r.fields.includes("f38"),
      };
      const after = surveyDests(re, (k) => order[k]);
      r.rich.outlineA = after["o:0:A"]; // 기대: 결과 1쪽(0) — 원본 쪽0 은 결과 자리 1
      r.rich.outlineB2 = after["o:1/1:B2"]; // 원본 쪽3 → 결과 자리 2
      r.rich.dest7 = after["n:dest7"]; // 원본 쪽7 → 결과 자리 0
    }
  } catch (e) {
    r.error = message(e);
  }
  return r;
}

async function child(job) {
  const bytes = new Uint8Array(readFileSync(job.path));
  const n = pdfinfoPages(job.path, job.password);
  const order = pickOrder(n);
  const origDoc = await loadPdf(bytes, job.password);
  const origSurvey = surveyDests(origDoc);
  const origFields = fieldNames(origDoc);
  const last = Math.max(...order) + 1;
  const origBoxes = pdfinfoBoxes(job.path, last, job.password);
  const origTexts = [];
  for (const o of order) origTexts[o] = normText(pdftotext(job.path, { first: o + 1, password: job.password }));
  const results = [];
  for (const which of ["A", "B"]) results.push(await method(job, which, bytes, origSurvey, origBoxes, origTexts, order));
  return { name: job.name, pagesBefore: n, order, origFields: Array.isArray(origFields) ? origFields.length : origFields, origDestCount: Object.keys(origSurvey).length, results };
}

/** 한 방법의 결과가 "맞음"인가 — 쪽 수·크기·회전·글자·남긴 쪽 목적지가 모두 맞고, rich 면 칸·목적지 조건까지 */
export function verdict(r, rich) {
  if (r.error) return false;
  const base = !r.problems && r.boxMismatch.length === 0 && r.textMismatch.length === 0 && r.dests.wrongCount === 0;
  if (!rich) return base;
  return base && r.rich.markOrder.join() === "7,0,3,9" && r.rich.outlineA === 1 && r.rich.outlineB2 === 2 && r.rich.dest7 === 0 && r.rich.f0 && r.rich.f38;
}

async function main() {
  const dir = outDir("pre1");
  const rich = await buildRich();
  const richPath = join(dir, "rich.pdf");
  writeFileSync(richPath, rich.bytes);
  const targets = allTargets();
  const fixtures = targets.filter((t) => t.name.startsWith("fixture/"));
  const pubs = targets.filter((t) => t.name.startsWith("public/")).filter((t) => pdfinfoPages(t.path) >= 2).slice(0, 10);
  const list = [{ name: "rich", path: richPath, rich: true }, ...fixtures, ...pubs];
  const all = [];
  for (const t of list) {
    const d = outDir("pre1", t.name.replace(/[/]/g, "_"));
    const r = await inChild(import.meta.url, { ...t, dir: d }, { timeoutMs: 300_000 });
    r.verdict = r.results ? Object.fromEntries(r.results.map((x) => [x.method, verdict(x, !!t.rich)])) : null;
    all.push(r);
    console.log(`${t.name}: ${r.error ?? JSON.stringify(r.verdict)} rss=${Math.round((r.selfMaxRss ?? 0) / 2 ** 20)}MiB`);
  }
  writeJson(join(dir, "results.json"), all);
  const count = (m) => all.filter((r) => r.verdict?.[m]).length;
  console.log(`대상 ${all.length}개: A 맞음 ${count("A")}, B 맞음 ${count("B")}`);
}

if (isChild()) runChild(child);
else main();
