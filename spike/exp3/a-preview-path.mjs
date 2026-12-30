// 실험 (a) 미리보기 길 — 결정 S1(계획 설계 결정 9).
// 표본 20개마다 첫 쪽·가운데 쪽에 사각형 하나를 q … Q 로 감싸 덧붙이는 실험용 써넣기(lib/append.mjs)를 두 길로 한다:
//  - copy  : 정규화본(normalizeDocument)을 한 번 파싱해 두고 PDFDocument.create() + copyPages(정규화본, [i]) 에 써넣고 saveRewrite
//  - subset: subsetState(상태, [그 쪽]) 로 rewritePipeline → 써넣기 → saveRewrite
//  - full  : 전체 상태로 rewritePipeline → 두 쪽에 같은 써넣기 → saveRewrite (buildDocument 와 같은 길. 써넣기 자리는 계획 결정 10 처럼
//            다시 짜기 뒤 — buildDocument 에는 끼울 자리가 없어 그 몸통 rewritePipeline·saveRewrite 를 직접 부른다. 암호 다시 걸기는
//            그림과 무관해 하지 않는다)
// 잰다: 두 길의 그 쪽 그림이 full 의 그 쪽 그림과 PDF.js(Node, 1배) 화소까지 같은가, 한 번 만드는 시간(3번 잰 가운데 값과 가장 짧은 값).
// 사용(spike/ 에서): node exp3/a-preview-path.mjs [표본 이름,…]   (문서 하나 = 자식 프로세스 하나, 한 번에 하나씩)
// 보충: 20개에 /Rotate 가 있는 쪽이 없어 public/archives-palgan-20100507.pdf(144쪽 모두 270°)를 따로 돌린다
import { join } from "node:path";
import { allTargets, diffPixels, inChild, inkPixels, isChild, median, message, outDir, readBytes, round1, runChild, timed, writeJson } from "./lib/tools.mjs";
import { appendWrapped, rectBody } from "./lib/append.mjs";
import { pdfjsRenderBytes } from "./lib/pdfjs-render.mjs";
import { PDFDocument } from "../exp2/lib/pdflib.mjs";
import { openDocument } from "../../src/engine/open.ts";
import { loadPdf } from "../../src/engine/load.ts";
import { normalizeDocument, saveRewrite } from "../../src/engine/rewrite.ts";
import { rewritePipeline } from "../../src/engine/build.ts";
import { createDocState } from "../../src/core/doc-state.ts";
import { subsetState } from "../../src/core/page-ops.ts";

const NOW = new Date("2026-12-13T00:00:00Z");
const RUNS = 3;
const SID = "a";

// 쪽 수·크기가 다른 20개(fixture 4 + samples 16). 1MB·10MB·23MB 안팎을 포함한다
const PICK = [
  "fixture/en-times.pdf", "fixture/ko-chrome-pretendard.pdf", "fixture/ko-nanumgothic-open.pdf", "fixture/ko-nanumgothic-restricted.pdf",
  "public/local-quartz-ko.pdf", "public/irs-fw9.pdf", "public/postech-reg3089.pdf", "public/cau-grad-2025.pdf", "public/ecma-404-2nd.pdf",
  "public/kebhana-notice_1526221.pdf", "public/nabo-fid1345.pdf", "public/inha-2013-07.pdf", "public/arxiv-1706.03762.pdf",
  "public/rfc9110.pdf", "public/govinfo-FR-1936-03-14.pdf", "public/canonical-libreoffice-odf-2025.pdf", "public/samsung-sr-2025-kr.pdf",
  "public/nps-2024-sr-kor.pdf", "public/kostat-lib-000000011832.pdf", "public/kostat-lib-000000001921.pdf",
];

/** 쪽 가운데쯤 사각형(쪽 공간, 보이는 영역 크기의 비율) */
function drawRect(pdf, leaf, geom) {
  const [x0, y0, x1, y1] = geom.box;
  const w = x1 - x0, h = y1 - y0;
  return appendWrapped(pdf, leaf, (names) => rectBody(names, pdf.context, geom.box, [w * 0.3, h * 0.4, w * 0.4, h * 0.2]));
}

async function viaCopy(normPdf, i, geom) {
  const d = await PDFDocument.create();
  const [p] = await d.copyPages(normPdf, [i]);
  d.addPage(p);
  const r = drawRect(d, p.node, geom);
  return { bytes: await saveRewrite(d), append: r };
}

async function viaSubset(sources, state, i, geom) {
  const sub = subsetState(state, [state.order[i]]);
  const { pdf, report } = await rewritePipeline(sources, sub, NOW);
  const r = drawRect(pdf, pdf.context.lookup(report.rebuilt.kept[0]), geom);
  return { bytes: await saveRewrite(pdf), append: r };
}

async function repeat(fn) {
  const ms = [];
  let last;
  for (let k = 0; k < RUNS; k++) {
    const t = await timed(fn);
    ms.push(t.ms);
    last = t.value;
  }
  return { ms, median: median(ms), min: Math.min(...ms), value: last };
}

async function child(job) {
  const bytes = readBytes(job.path);
  const open = await timed(() => openDocument(bytes, job.password));
  const doc = open.value;
  const n = doc.pages.length;
  const pages = [...new Set([0, Math.floor(n / 2)])];
  const sources = new Map([[SID, doc]]);
  const state = createDocState({ id: SID, name: "", byteLength: bytes.length, pageCount: n });

  const normalize = await timed(() => normalizeDocument(doc, { now: NOW }));
  const parse = await timed(() => loadPdf(normalize.value, undefined));
  const normPdf = parse.value;

  // 전체 저장: 두 쪽에 같은 써넣기
  const full = await timed(async () => {
    const { pdf, report } = await rewritePipeline(sources, state, NOW);
    const appends = pages.map((i) => drawRect(pdf, pdf.context.lookup(report.rebuilt.kept[i]), doc.pages[i]));
    return { bytes: await saveRewrite(pdf), appends };
  });

  const out = [];
  for (const i of pages) {
    const geom = doc.pages[i];
    const copy = await repeat(() => viaCopy(normPdf, i, geom));
    const subset = await repeat(() => viaSubset(sources, state, i, geom));
    const want = await pdfjsRenderBytes(full.value.bytes, i + 1);
    const gotCopy = await pdfjsRenderBytes(copy.value.bytes, 1);
    const gotSubset = await pdfjsRenderBytes(subset.value.bytes, 1);
    const dc = diffPixels(want, gotCopy), ds = diffPixels(want, gotSubset);
    out.push({
      page: i + 1,
      rotate: geom.rotation, box: geom.box,
      ink: inkPixels(want),
      copy: { same: dc.same, count: dc.count, bbox: dc.bbox, sizeMismatch: dc.sizeMismatch, ms: copy.ms, median: copy.median, min: copy.min, outBytes: copy.value.bytes.length, append: copy.value.append },
      subset: { same: ds.same, count: ds.count, bbox: ds.bbox, sizeMismatch: ds.sizeMismatch, ms: subset.ms, median: subset.median, min: subset.min, outBytes: subset.value.bytes.length, append: subset.value.append },
    });
  }
  return {
    bytes: bytes.length, pageCount: n,
    openMs: open.ms, normalizeMs: normalize.ms, normParseMs: parse.ms, normBytes: normalize.value.length,
    fullMs: full.ms, fullAppends: full.value.appends, pages: out,
  };
}

async function main() {
  const dir = outDir("a");
  const byName = new Map(allTargets().map((t) => [t.name, t]));
  // 인자로 이름(쉼표)을 주면 그 표본만(보충 실행 — 결과 파일 이름이 다르다)
  const names = process.argv[2] ? process.argv[2].split(",") : PICK;
  const results = [];
  for (const name of names) {
    const t = byName.get(name);
    if (t === undefined) { results.push({ name, error: "표본 없음" }); console.log(`${name}: 표본 없음`); continue; }
    const r = await inChild(import.meta.url, t, { timeoutMs: 900_000 });
    results.push({ name, ...r });
    if (r.error) { console.log(`${name}: 오류 ${message(r.error)}`); continue; }
    for (const p of r.pages) {
      console.log(`${name} p${p.page}/${r.pageCount} ${round1(r.bytes / 2 ** 20)}MB  copy ${p.copy.same ? "같음" : `다름(${p.copy.count})`} ${p.copy.median}ms  subset ${p.subset.same ? "같음" : `다름(${p.subset.count})`} ${p.subset.median}ms  (정규화 ${r.normalizeMs}ms·파싱 ${r.normParseMs}ms) maxRSS ${Math.round((r.selfMaxRss ?? 0) / 2 ** 20)}MiB`);
    }
  }
  writeJson(join(dir, process.argv[2] ? "results-extra.json" : "results.json"), results);
}

if (isChild()) runChild(child);
else main();
