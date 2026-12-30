// 실험 ④ 끼워 넣은 문서의 양식 모양.
// (A) 새로 읽은 사본에서 getForm().flatten({ updateFieldAppearances: false }) 뒤 copyPages
// (B) 그대로 copyPages 한 뒤 위젯 주석에서 칸 정보(/Parent·/FT·/T·/V·/DV·/Ff·/DA·/Q·/MaxLen·/Opt·/Kids·/AA·/TU·/TM)를 떼어 모양(/AP)만 남김
// (C) B 와 같되 /Subtype 을 /Stamp 로 바꾼다(B 가 macOS 에서 그려지지 않아 더해 본 대안)
// 잰다: ① 바탕 문서(rich, 따로 만든 것)에 끼워 넣은 결과의 /AcroForm /Fields 에 끼워 넣은 칸이 없는가(getFields 이름·Fields 개수)
//       ② 끼워 넣은 쪽만 담은 문서에서 세 뷰어가 모양을 그리는가 — 위젯을 아예 뺀 대조 문서와 그림이 다르면 "보인다"
//          (rich 쪽1: f0, 쪽4: f3·f38, 쪽9: f38). 쪽 수가 같아야 PDF.js 비교 페이지가 돌므로 끼워 넣은 쪽만 담은 문서로 잰다.
//       ③ (A) 가 실패하는 경우: 모양 없는 칸(rich 의 f3 위젯에서 /AP 를 뺀 것), 서명 칸(rich signed), samples/public·fixture 에서 칸이 있는 표본.
//          flatten 은 위젯 하나가 실패해도 던지지 않고 console.error 만 남긴 뒤 칸을 지운다(PDFForm.ts:782-809) — 그래서 console.error 를 가로채 센다.
// 함께: A·B 결과를 원본 문서의 같은 쪽과 poppler·macOS 로 비교(원본에서 보이던 것이 그대로 보이는가).
// 사용(spike/ 에서): node exp2/pre4-inserted-forms.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PDFArray, PDFDict, PDFDocument, PDFName } from "./lib/pdflib.mjs";
import { buildRich } from "./lib/rich-pdf.mjs";
import { inChild, isChild, runChild } from "./lib/child.mjs";
import { pdfjsClose, pdfjsCompare, pdfjsOpen } from "./lib/pdfjs-stage.mjs";
import { allTargets, compareMac, comparePoppler, message, outDir, pdftotext, rel, writeJson } from "./lib/tools.mjs";
import { loadPdf } from "../../src/engine/load.ts";

const SAVE = { rewrite: true, objectsPerTick: Infinity, updateFieldAppearances: false, addDefaultPage: false };
const N = (s) => PDFName.of(s);
const FIELD_KEYS = ["Parent", "FT", "T", "TU", "TM", "V", "DV", "Ff", "DA", "Q", "MaxLen", "Opt", "Kids", "AA", "I", "TI", "SV", "Lock"];

function widgetsOf(doc, page) {
  const a = page.node.lookup(N("Annots"));
  if (!(a instanceof PDFArray)) return [];
  return a.asArray().map((r) => doc.context.lookup(r)).filter((d) => d instanceof PDFDict && d.get(N("Subtype")) === N("Widget"));
}

/** (A) 사본 문서에 flatten. console.error 를 가로채 위젯별 실패를 센다 */
function flattenCapturing(doc) {
  const errors = [];
  const orig = console.error;
  console.error = (...a) => errors.push(a.map((x) => (x instanceof Error ? x.message : String(x))).join(" ").slice(0, 200));
  let thrown = null;
  try { doc.getForm().flatten({ updateFieldAppearances: false }); } catch (e) { thrown = message(e); } finally { console.error = orig; }
  return { thrown, consoleErrors: errors };
}

/** asStamp: 위젯을 /Subtype /Stamp 주석으로 바꾼다(C — 과제 1에서 B 가 macOS 에서 안 보여 더해 본 대안) */
function stripFields(doc, pages, asStamp = false) {
  let stripped = 0;
  for (const p of pages) for (const w of [...widgetsOf(doc, p)]) {
    for (const k of FIELD_KEYS) if (w.get(N(k)) !== undefined) w.delete(N(k));
    if (asStamp) { w.set(N("Subtype"), N("Stamp")); w.delete(N("MK")); }
    stripped++;
  }
  return stripped;
}

/** method: "A" | "B" | "control"(위젯을 모두 뺀 대조). into: 바탕 문서 바이트(없으면 빈 문서) */
async function build(insertBytes, password, method, intoBytes) {
  const src = await loadPdf(insertBytes, password);
  const info = { method };
  if (method === "A") Object.assign(info, flattenCapturing(src));
  if (method === "control") {
    for (const p of src.getPages()) {
      const a = p.node.lookup(N("Annots"));
      if (a instanceof PDFArray) p.node.set(N("Annots"), src.context.obj(a.asArray().filter((r) => src.context.lookup(r)?.get?.(N("Subtype")) !== N("Widget"))));
    }
  }
  const dest = intoBytes ? await loadPdf(intoBytes, undefined) : await PDFDocument.create({ updateMetadata: false });
  const copied = await dest.copyPages(src, src.getPageIndices());
  for (const p of copied) dest.addPage(p);
  if (method === "B" || method === "C") info.stripped = stripFields(dest, copied, method === "C");
  info.widgetsAfter = copied.reduce((n, p) => n + widgetsOf(dest, p).length, 0);
  const bytes = await dest.save(SAVE);
  const re = await loadPdf(bytes, undefined);
  const af = re.catalog.lookup(N("AcroForm"));
  info.fieldsInAcroForm = af instanceof PDFDict && af.lookup(N("Fields")) instanceof PDFArray ? af.lookup(N("Fields")).size() : 0;
  try { info.fieldNames = re.getForm().getFields().map((f) => f.getName()); } catch (e) { info.fieldNames = `getFields 예외: ${message(e)}`; }
  return { bytes, info };
}

async function child(job) {
  const bytes = new Uint8Array(readFileSync(job.path));
  const probe = await loadPdf(bytes, job.password);
  const af = probe.catalog.lookup(N("AcroForm"));
  const fields = af instanceof PDFDict && af.lookup(N("Fields")) instanceof PDFArray ? af.lookup(N("Fields")).size() : 0;
  const widgets = probe.getPages().reduce((n, p) => n + widgetsOf(probe, p).length, 0);
  if (!job.always && fields === 0 && widgets === 0) return { name: job.name, skip: "칸·위젯 없음" };
  const intoBytes = job.base ? new Uint8Array(readFileSync(job.base)) : null;
  const out = { name: job.name, fields, widgets, pages: probe.getPageCount(), methods: {} };
  for (const m of ["A", "B", "C", "control"]) {
    try {
      // 끼워 넣은 쪽만 담은 문서(그림 비교용)와 바탕 rich 에 끼워 넣은 문서(칸 목록 확인용)
      const only = await build(bytes, job.password, m, null);
      writeFileSync(join(job.dir, `${m}-only.pdf`), only.bytes);
      const merged = intoBytes ? await build(bytes, job.password, m, intoBytes) : null;
      if (merged) writeFileSync(join(job.dir, `${m}-merged.pdf`), merged.bytes);
      out.methods[m] = { only: only.info, merged: merged?.info, file: rel(join(job.dir, `${m}-only.pdf`)) };
    } catch (e) {
      out.methods[m] = { error: message(e) };
    }
  }
  // 그림: A·B 각각을 대조(위젯 없음)와 비교 — 다르면 모양이 그려진 것
  // 표본은 위젯이 있는 쪽 앞 3개(최대 20쪽까지 — PDF.js 비교가 1쪽부터 그 쪽까지 그리므로)
  const withWidgets = probe.getPages().map((p, i) => (widgetsOf(probe, p).length ? i + 1 : 0)).filter((x) => x && x <= 20).slice(0, 3);
  const pagesToCheck = job.checkPages ?? (withWidgets.length ? withWidgets : [1]);
  out.checkPages = pagesToCheck;
  const ctl = join(job.dir, "control-only.pdf");
  out.visual = {};
  for (const m of ["A", "B", "C"]) {
    const f = join(job.dir, `${m}-only.pdf`);
    if (out.methods[m]?.error) continue;
    out.visual[m] = {
      poppler: comparePoppler(ctl, f, pagesToCheck.map((p) => [p, p]), job.dir).map((x) => ({ page: x.a, differsFromControl: !x.same, count: x.count, error: x.error })),
      mac: compareMac(ctl, f, Math.max(...pagesToCheck), job.dir),
      // PDFKit(미리보기 앱이 쓰는 틀)으로 주석까지 그린 것
      macKit: compareMac(ctl, f, Math.max(...pagesToCheck), job.dir, undefined, true),
      // 원본(끼워 넣기 전 문서)의 같은 쪽과도 비교한다 — 같으면 원본에서 보이던 모양이 그대로 보인다
      popplerVsOriginal: comparePoppler(job.path, f, pagesToCheck.map((p) => [p, p]), job.dir, job.password).map((x) => ({ page: x.a, same: x.same, count: x.count, error: x.error })),
      macKitVsOriginal: (() => { const m = compareMac(job.path, f, Math.max(...pagesToCheck), job.dir, job.password, true); return { error: m.error, pages: (m.pages ?? []).filter((p) => pagesToCheck.includes(p.page)) }; })(),
      text: Object.fromEntries(pagesToCheck.map((p) => [p, pdftotext(f, { first: p }).replace(/\s+/g, " ").trim().slice(0, 80)])),
    };
  }
  return out;
}

async function main() {
  const dir = outDir("pre4");
  const base = await buildRich();
  const basePath = join(dir, "base-rich.pdf");
  writeFileSync(basePath, base.bytes);
  const rich = await buildRich();
  const richPath = join(dir, "rich.pdf");
  writeFileSync(richPath, rich.bytes);
  const signed = await buildRich({ signed: true });
  const signedPath = join(dir, "rich-signed.pdf");
  writeFileSync(signedPath, signed.bytes);
  // 모양 없는 칸: f3 위젯의 /AP 를 뺀 rich
  const noAp = await PDFDocument.load(rich.bytes, { updateMetadata: false });
  for (const w of widgetsOf(noAp, noAp.getPage(3))) if (w.lookup(N("T"))?.decodeText?.() === "f3") w.delete(N("AP"));
  const noApPath = join(dir, "rich-noap-f3.pdf");
  writeFileSync(noApPath, await noAp.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false }));

  const checkPages = [1, 4, 9];
  const jobs = [
    { name: "rich", path: richPath, base: basePath, checkPages, always: true, pdfjs: true },
    { name: "rich-noap-f3", path: noApPath, base: basePath, checkPages, always: true, pdfjs: true },
    { name: "rich-signed", path: signedPath, base: basePath, checkPages, always: true, pdfjs: true },
    ...allTargets().map((t) => ({ ...t, base: basePath })),
  ];
  await pdfjsOpen();
  const all = [];
  try {
    for (const j of jobs) {
      const d = outDir("pre4", j.name.replace(/[/]/g, "_"));
      const r = await inChild(import.meta.url, { ...j, dir: d }, { timeoutMs: 600_000 });
      if (!r.skip && r.methods) {
        r.visual = r.visual ?? {};
        for (const m of ["A", "B", "C"]) {
          if (!r.visual[m]) continue;
          try {
            const res = await pdfjsCompare(join(d, "control-only.pdf"), join(d, `${m}-only.pdf`), Math.max(...r.checkPages));
            r.visual[m].pdfjs = (res.pages ?? []).filter((p) => r.checkPages.includes(p.page)).map((p) => ({ page: p.page, differsFromControl: !p.same && !p.sameOnRetry, count: p.count })).concat(res.error || res.openError ? [{ error: res.error ?? res.openError }] : []);
          } catch (e) { r.visual[m].pdfjs = [{ error: message(e) }]; }
        }
      }
      all.push(r);
      if (!r.skip) console.log(`${j.name}: ${line(r)}`);
    }
  } finally {
    await pdfjsClose();
  }
  writeJson(join(dir, "results.json"), all);
  console.log(`칸 없음으로 건너뜀: ${all.filter((r) => r.skip).length}개`);
}

function line(r) {
  if (r.error) return `오류 ${r.error}`;
  const m = (k) => {
    const x = r.methods[k];
    if (!x || x.error) return `${k}:오류(${x?.error})`;
    const v = r.visual?.[k];
    const seen = (list) => (list ?? []).map((p) => (p.error ? "E" : p.differsFromControl ? "보임" : "안보임")).join(",");
    return `${k}: 던짐=${x.only.thrown ?? "-"} 콘솔오류=${x.only.consoleErrors?.length ?? "-"} 위젯=${x.only.widgetsAfter} 바탕Fields=${x.merged?.fieldsInAcroForm} 칸이름=${Array.isArray(x.merged?.fieldNames) ? x.merged.fieldNames.join("/") : x.merged?.fieldNames} | poppler[${seen(v?.poppler)}] mac[${seen((v?.mac?.pages ?? []).filter((p) => (r.visual?.[k]?.poppler ?? []).some((q) => q.page === p.page)).map((p) => ({ differsFromControl: !p.same })))}] pdfjs[${seen(v?.pdfjs)}]`;
  };
  return `칸${r.fields} 위젯${r.widgets} || ${m("A")} || ${m("B")}`;
}

if (isChild()) runChild(child);
else main();
