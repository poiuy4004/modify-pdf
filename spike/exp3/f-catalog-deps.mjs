// 실험 (f) 카탈로그에 기대는 그림 — 결정 S1(copy 길)의 조건(과제 1 수정 1회차, 검토 I1).
// copy 길(PDFDocument.create() + copyPages)은 쪽 사전과 거기서 닿는 객체만 옮기고 정규화본 카탈로그(/OCProperties·/AcroForm 등)는
// 옮기지 않는다. 표본 78개에는 꺼진 층·NeedAppearances 가 없어 실험 (a) 가 이 경우를 보지 못했으므로, 합성 문서로 직접 잰다.
// 합성 문서(200×200 쪽 하나, 검정 사각형 하나는 늘 보인다)는 이 스크립트가 만들어 spike/out/exp3/f/ 에만 둔다:
//   ocg-off            : /OC /oc1 BDC 빨강 80×80 EMC, 카탈로그 /OCProperties /D /OFF [oc1]
//   ocg-on             : 같은 층을 켠 상태(/D 에 /OFF 없음) — 대조군
//   ocg-off-userunit2  : ocg-off + 쪽 /UserUnit 2
//   userunit2          : 층 없이 빨강 사각형 + /UserUnit 2
//   widget-noap        : /AP 없는 글 칸 위젯(값 있음), /DA·/DR 은 카탈로그 /AcroForm 에만, NeedAppearances 없음
//   widget-noap-need   : widget-noap + /AcroForm /NeedAppearances true
//   widget-local-need  : /DA·/DR 을 위젯(필드) 자체에 두고 /AcroForm 에는 /Fields·/NeedAppearances 만 — 깃발 하나만으로 갈리는지
// 길 셋은 실험 (a) 와 같다(덧붙이는 써넣기만 뺐다): full = rewritePipeline(전체) → saveRewrite, copy = 정규화본에서 copyPages,
// subset = subsetState(그 쪽) → rewritePipeline → saveRewrite. 비교: 원본·full·copy·subset 의 1쪽 그림을 PDF.js(Node, 1배)와
// poppler(72dpi, -cropbox)로 그려 full 과 화소 비교, 원본과 full 도 비교한다. 정규화본·copy 결과 카탈로그의 키도 적는다.
// 사용(spike/ 에서): node exp3/f-catalog-deps.mjs
// 표본 훑기: node exp3/f-catalog-deps.mjs scan — 표본 78개(문서 하나 = 자식 프로세스 하나)를 loadPdf 로 파싱만 해서 카탈로그 키,
//   /OCProperties /D /OFF 수, /AcroForm /NeedAppearances, 쪽 /UserUnit, 위젯 수(/AP 없는 위젯 수)를 센다 → spike/out/exp3/f/scan.json
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { allTargets, diffPixels, inChild, inkPixels, isChild, message, outDir, popplerRender, readBytes, runChild, writeJson } from "./lib/tools.mjs";
import { pdfjsRenderBytes } from "./lib/pdfjs-render.mjs";
import { PDFArray, PDFBool, PDFDict, PDFDocument, PDFName, PDFNumber, PDFString } from "../exp2/lib/pdflib.mjs";
import { openDocument } from "../../src/engine/open.ts";
import { loadPdf } from "../../src/engine/load.ts";
import { normalizeDocument, saveRewrite } from "../../src/engine/rewrite.ts";
import { rewritePipeline } from "../../src/engine/build.ts";
import { createDocState } from "../../src/core/doc-state.ts";
import { subsetState } from "../../src/core/page-ops.ts";

const NOW = new Date("2026-12-13T00:00:00Z");
const SID = "f";
const N = (s) => PDFName.of(s);

const CASES = {
  "ocg-off": { ocg: "off" },
  "ocg-on": { ocg: "on" },
  "ocg-off-userunit2": { ocg: "off", userUnit: 2 },
  "userunit2": { userUnit: 2 },
  "widget-noap": { widget: "catalog" },
  "widget-noap-need": { widget: "catalog", need: true },
  "widget-local-need": { widget: "local", need: true },
};

/** 합성 문서 하나 */
async function makeDoc({ ocg, userUnit, widget, need }) {
  const d = await PDFDocument.create();
  const page = d.addPage([200, 200]);
  const c = d.context;
  const res = c.obj({});
  page.node.set(N("Resources"), res);
  let ops = "0 0 0 rg 20 20 60 60 re f\n";
  if (ocg !== undefined) {
    const oc = c.register(c.obj({ Type: "OCG", Name: PDFString.of("Layer") }));
    res.set(N("Properties"), c.obj({ oc1: oc }));
    d.catalog.set(N("OCProperties"), c.obj({ OCGs: [oc], D: c.obj({ Order: [oc], ...(ocg === "off" ? { OFF: [oc] } : {}) }) }));
    ops += "/OC /oc1 BDC 1 0 0 rg 100 100 80 80 re f EMC\n";
  } else {
    ops += "1 0 0 rg 100 100 80 80 re f\n";
  }
  page.node.set(N("Contents"), c.register(c.stream(ops)));
  if (userUnit !== undefined) page.node.set(N("UserUnit"), PDFNumber.of(userUnit));
  if (widget !== undefined) {
    const helv = c.register(c.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }));
    const da = { DA: PDFString.of("/Helv 14 Tf 0 0 1 rg"), DR: c.obj({ Font: c.obj({ Helv: helv }) }) };
    const w = c.register(c.obj({
      Type: "Annot", Subtype: "Widget", FT: "Tx", T: PDFString.of("f1"), V: PDFString.of("Hello 123"),
      Rect: [30, 120, 170, 150], F: 4, P: page.ref, ...(widget === "local" ? da : {}),
    }));
    page.node.set(N("Annots"), c.obj([w]));
    d.catalog.set(N("AcroForm"), c.obj({ Fields: [w], ...(widget === "catalog" ? da : {}), ...(need ? { NeedAppearances: PDFBool.True } : {}) }));
  }
  return d.save({ useObjectStreams: false });
}

const catalogKeys = (pdf) => pdf.catalog.keys().map((k) => k.asString()).sort();

async function run(name, spec, dir) {
  const original = await makeDoc(spec);
  const doc = await openDocument(original);
  const sources = new Map([[SID, doc]]);
  const state = createDocState({ id: SID, name: "", byteLength: original.length, pageCount: doc.pages.length });

  const fullRun = await rewritePipeline(sources, state, NOW);
  const full = await saveRewrite(fullRun.pdf);

  const norm = await normalizeDocument(doc, { now: NOW });
  const normPdf = await loadPdf(norm, undefined);
  const cd = await PDFDocument.create();
  const [p] = await cd.copyPages(normPdf, [0]);
  cd.addPage(p);
  const copyKeys = catalogKeys(cd);
  const copy = await saveRewrite(cd);

  const subRun = await rewritePipeline(sources, subsetState(state, [state.order[0]]), NOW);
  const subset = await saveRewrite(subRun.pdf);

  const files = { original, full, copy, subset };
  const pdfjs = {}, poppler = {};
  for (const [k, bytes] of Object.entries(files)) {
    const path = join(dir, `${name}.${k}.pdf`);
    writeFileSync(path, bytes);
    pdfjs[k] = await pdfjsRenderBytes(bytes, 1);
    poppler[k] = popplerRender(path, 1, join(dir, `${name}.${k}`));
  }
  const cmp = (imgs, a, b) => { const r = diffPixels(imgs[a], imgs[b]); return { same: r.same, count: r.count, sizeMismatch: r.sizeMismatch }; };
  const side = (imgs) => ({
    ink: Object.fromEntries(Object.keys(files).map((k) => [k, inkPixels(imgs[k])])),
    size: `${imgs.full.width}×${imgs.full.height}`,
    fullVsOriginal: cmp(imgs, "original", "full"),
    copyVsFull: cmp(imgs, "full", "copy"),
    subsetVsFull: cmp(imgs, "full", "subset"),
  });
  return { name, spec, normCatalog: catalogKeys(normPdf), copyCatalog: copyKeys, pdfjs: side(pdfjs), poppler: side(poppler) };
}

/** 자식: 표본 하나의 카탈로그·쪽 훑기(파싱만) */
async function scanOne(job) {
  const pdf = await loadPdf(readBytes(job.path), job.password);
  const c = pdf.context;
  const look = (v) => (v === undefined ? undefined : c.lookup(v));
  const oc = look(pdf.catalog.get(N("OCProperties")));
  const d = oc instanceof PDFDict ? look(oc.get(N("D"))) : undefined;
  const off = d instanceof PDFDict ? look(d.get(N("OFF"))) : undefined;
  const form = look(pdf.catalog.get(N("AcroForm")));
  const need = form instanceof PDFDict ? look(form.get(N("NeedAppearances"))) : undefined;
  let userUnit = 0, widgets = 0, widgetsNoAp = 0;
  for (const page of pdf.getPages()) {
    if (page.node.get(N("UserUnit")) !== undefined) userUnit++;
    const annots = look(page.node.get(N("Annots")));
    if (!(annots instanceof PDFArray)) continue;
    for (let i = 0; i < annots.size(); i++) {
      const a = look(annots.get(i));
      if (!(a instanceof PDFDict) || look(a.get(N("Subtype")))?.toString() !== "/Widget") continue;
      widgets++;
      if (a.get(N("AP")) === undefined) widgetsNoAp++;
    }
  }
  return {
    catalog: catalogKeys(pdf), ocProperties: oc !== undefined, ocOff: off instanceof PDFArray ? off.size() : 0,
    baseStateOff: d instanceof PDFDict && look(d.get(N("BaseState")))?.toString() === "/OFF",
    acroForm: form !== undefined, needAppearances: need === PDFBool.True, pages: pdf.getPageCount(), userUnit, widgets, widgetsNoAp,
  };
}

async function scan() {
  const out = [];
  for (const t of allTargets()) {
    const r = await inChild(import.meta.url, { scan: true, path: t.path, password: t.password }, { timeoutMs: 300_000 });
    out.push({ name: t.name, ...r });
  }
  const count = (f) => out.filter(f).length;
  console.log(`표본 ${out.length}개, 오류 ${count((r) => r.error)}`);
  console.log(`/OCProperties 있음 ${count((r) => r.ocProperties)}, /D /OFF 가 빈 배열 아님 ${count((r) => r.ocOff > 0)}, /BaseState /OFF ${count((r) => r.baseStateOff)}`);
  console.log(`/AcroForm 있음 ${count((r) => r.acroForm)}: ${out.filter((r) => r.acroForm).map((r) => r.name).join(", ")}`);
  console.log(`/NeedAppearances true ${count((r) => r.needAppearances)}, 쪽 /UserUnit 있는 문서 ${count((r) => r.userUnit > 0)}`);
  console.log(`위젯 있는 문서 ${count((r) => r.widgets > 0)}: ${out.filter((r) => r.widgets > 0).map((r) => `${r.name}(${r.widgets}, AP 없음 ${r.widgetsNoAp})`).join(", ")}`);
  const keys = new Map();
  for (const r of out) for (const k of r.catalog ?? []) keys.set(k, (keys.get(k) ?? 0) + 1);
  console.log(`카탈로그 키(문서 수): ${[...keys].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ")}`);
  writeJson(join(outDir("f"), "scan.json"), out);
}

async function synthetic() {
  const dir = outDir("f");
  const results = [];
  for (const [name, spec] of Object.entries(CASES)) {
    try {
      const r = await run(name, spec, dir);
      results.push(r);
      const s = (x) => (x.same ? "같음" : `다름(${x.count}${x.sizeMismatch ? ", 크기 다름" : ""})`);
      for (const eng of ["pdfjs", "poppler"]) {
        const v = r[eng];
        console.log(`${name} [${eng} ${v.size}] full↔원본 ${s(v.fullVsOriginal)}  copy↔full ${s(v.copyVsFull)}  subset↔full ${s(v.subsetVsFull)}  잉크 ${JSON.stringify(v.ink)}`);
      }
      console.log(`  정규화본 카탈로그 ${r.normCatalog.join(",")} / copy 카탈로그 ${r.copyCatalog.join(",")}`);
    } catch (e) {
      results.push({ name, spec, error: message(e) });
      console.log(`${name}: 오류 ${message(e)}`);
    }
  }
  writeJson(join(dir, "results.json"), results);
}

if (isChild()) runChild(scanOne);
else if (process.argv[2] === "scan") await scan();
else await synthetic();
