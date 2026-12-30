// 헤드리스 Chrome 이 여는 비교 페이지. 이 앱이 쓰는 pdfjs-dist(저장소 node_modules, 6.5.438)를 그대로 불러
// 앱과 같은 열기 옵션(src/viewer/load-document.ts)·같은 그리기 방식(src/viewer/render-page.ts, 출력 배율 1)으로
// 원본(a)과 결과(b)를 쪽마다 캔버스에 그리고, RGBA 를 scripts/verify/raster.mjs 의 diffPixels 로 비교한다.
// job.selfCheck(그리는 횟수)를 주면 비교 대신 자체 대조(retry.mjs)를 한다 — 고른 쪽마다 원본·결과를 여러 번 그린 그림의 해시.
// 화소를 Node 로 보내지 않고 브라우저 안에서 비교해 쪽마다 수 MB 를 옮기지 않는다.
// 옵션 이름(getDocument 의 data·worker·cMapUrl·cMapPacked·standardFontDataUrl·wasmUrl·iccUrl·password·verbosity·
// disableWorkerRendering, PDFWorker.create, render 의 canvas·viewport·transform)은 앱 코드와 같고, 앱 코드가
// 설치본 types/src/display/api.d.ts 로 확인한 것이다.
export const COMPARE_PAGE = `<!doctype html><meta charset="utf-8"><title>verify-roundtrip</title>
<script type="module">
import * as pdfjs from "/pdfjs-dist/build/pdf.mjs";
import { diffPixels, inkPixels } from "/verify/raster.mjs";
pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs-dist/build/pdf.worker.min.mjs";
const id = new URLSearchParams(location.search).get("job");
const post = (path, body) => fetch(path, { method: "POST", body });
const text = (e) => String((e && e.message) || e);

async function open(which, job, worker, password = job.password) {
  const data = new Uint8Array(await (await fetch("/file/" + id + "/" + encodeURIComponent(which))).arrayBuffer());
  const options = {
    data, worker, cMapUrl: "/pdfjs-dist/cmaps/", cMapPacked: true, standardFontDataUrl: "/pdfjs-dist/standard_fonts/",
    wasmUrl: "/pdfjs-dist/wasm/", iccUrl: "/pdfjs-dist/iccs/", verbosity: pdfjs.VerbosityLevel.ERRORS, disableWorkerRendering: true,
  };
  if (password) options.password = password;
  const task = pdfjs.getDocument(options);
  return { task, pdf: await task.promise };
}

async function draw(pdf, pageNo, scale, rotation) {
  const page = await pdf.getPage(pageNo);
  const viewport = rotation === undefined ? page.getViewport({ scale }) : page.getViewport({ scale, rotation });
  const width = Math.max(1, Math.round(viewport.width));
  const height = Math.max(1, Math.round(viewport.height));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  await page.render({ canvas, viewport, transform: [width / viewport.width, 0, 0, height / viewport.height, 0, 0] }).promise;
  const data = canvas.getContext("2d").getImageData(0, 0, width, height).data;
  canvas.width = canvas.height = 0; // 캔버스 화소 메모리를 바로 놓는다
  page.cleanup();
  return { width, height, channels: 4, data };
}

// 그림 해시(FNV-1a 32, 크기 포함) — 자체 대조에서 그림끼리 화소까지 같은지만 본다
function hashOf(img) {
  let h = 2166136261 ^ img.width ^ (img.height << 16);
  for (let i = 0; i < img.data.length; i++) h = Math.imul(h ^ img.data[i], 16777619);
  return (h >>> 0).toString(16) + ":" + img.width + "x" + img.height;
}

// 자체 대조(retry.mjs): 원본 쪽과 결과 쪽을 각각 n 번 그려 해시와, 원본 첫 그림 대비 다른 화소 수를 낸다
async function selfCheck(n, drawA, drawB) {
  const orig = [], result = [], origDiffs = [];
  let first = null;
  for (let k = 0; k < n; k++) {
    const ia = await drawA();
    orig.push(hashOf(ia));
    if (first === null) { first = ia; origDiffs.push(0); } else origDiffs.push(diffPixels(first, ia).count);
    result.push(hashOf(await drawB()));
  }
  return { orig, result, origDiffs };
}

// 쪽 짝 비교(편집 열 검증): 결과(b)의 쪽마다 원본 파일의 쪽을 절대 회전으로 그린 것과 비교한다
async function runPairs(job, worker, opened) {
  let b;
  try { b = await open("b", job, worker); opened.push(b); } catch (e) { return { openError: "b", error: text(e) }; }
  if (b.pdf.numPages !== job.expectPages) return { pageCount: job.expectPages, pageCountB: b.pdf.numPages };
  const sources = {};
  for (const key of job.fileKeys) {
    try { sources[key] = await open(key, job, worker, job.passwords[key]); opened.push(sources[key]); } catch (e) { return { openError: "a", error: key + ": " + text(e) }; }
  }
  const want = job.pages ? new Set(job.pages) : null;
  const pages = [];
  for (const pair of job.pairs) {
    if (want && !want.has(pair.page)) continue;
    if (job.selfCheck) {
      try {
        pages.push({ page: pair.page, self: await selfCheck(job.selfCheck, () => draw(sources[pair.file].pdf, pair.filePage, job.scale, pair.rotation), () => draw(b.pdf, pair.page, job.scale)) });
      } catch (e) {
        pages.push({ page: pair.page, self: { error: text(e) } });
      }
      continue;
    }
    try {
      const ia = await draw(sources[pair.file].pdf, pair.filePage, job.scale, pair.rotation);
      pages.push({ page: pair.page, pdfjs: { ...diffPixels(ia, await draw(b.pdf, pair.page, job.scale)), ink: inkPixels(ia) } });
    } catch (e) {
      pages.push({ page: pair.page, pdfjs: { same: false, error: text(e) } });
    }
  }
  return { pageCount: b.pdf.numPages, pages };
}

async function run() {
  const job = await (await fetch("/job/" + id)).json();
  if (job.pairs) {
    const worker = pdfjs.PDFWorker.create({ name: "verify" });
    const opened = [];
    try { return await runPairs(job, worker, opened); } finally {
      for (const o of opened) await o.task.destroy();
      worker.destroy();
    }
  }
  const worker = pdfjs.PDFWorker.create({ name: "verify" });
  const opened = [];
  try {
    let a, b;
    try { a = await open("a", job, worker); opened.push(a); } catch (e) { return { openError: "a", error: text(e) }; }
    try { b = await open("b", job, worker); opened.push(b); } catch (e) { return { openError: "b", error: text(e) }; }
    if (a.pdf.numPages !== b.pdf.numPages) return { pageCount: a.pdf.numPages, pageCountB: b.pdf.numPages };
    const pages = [];
    const last = Math.min(a.pdf.numPages, job.maxPages);
    const list = job.pages ?? Array.from({ length: last }, (_, i) => i + 1); // pages: 다시 그릴 쪽만(retry.mjs)
    for (const p of list) {
      if (job.selfCheck) {
        try {
          pages.push({ page: p, self: await selfCheck(job.selfCheck, () => draw(a.pdf, p, job.scale), () => draw(b.pdf, p, job.scale)) });
        } catch (e) {
          pages.push({ page: p, self: { error: text(e) } });
        }
        continue;
      }
      try {
        const ia = await draw(a.pdf, p, job.scale);
        pages.push({ page: p, pdfjs: { ...diffPixels(ia, await draw(b.pdf, p, job.scale)), ink: inkPixels(ia) } });
      } catch (e) {
        pages.push({ page: p, pdfjs: { same: false, error: text(e) } });
      }
    }
    return { pageCount: a.pdf.numPages, pages };
  } finally {
    for (const o of opened) await o.task.destroy();
    worker.destroy();
  }
}

run().then((r) => post("/done/" + id, JSON.stringify(r)), (e) => post("/fail/" + id, text(e)));
</script>`;
