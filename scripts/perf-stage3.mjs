// 3단계 성능 재기(스펙 7.2)의 Node 쪽 수치와 번들 확인. 화면 수치(결과 표시 300ms·끌기 긴 작업·200개 쪽 그리기)는 브라우저에서 따로 잰다
// (docs/verification/stage3.md 의 성능 절).
//  1) 저장 시간: 문서마다 "2단계 저장"(첫 쪽을 지운 저장)과 같은 상태에 개체 100개(그림 10개 — 쪽 10개에 10개씩)를 더한 저장을, 앱과 같은
//     엔진 세션 요청(build + payloadForState)으로 5회씩 재고 중앙값을 견준다(한도 +1초). 첫 회는 워커의 그림·글꼴 준비가 들어간다.
//  2) 미리보기: 개체 200개인 쪽과 개체 12개(묶음 하나)인 쪽의 엔진 미리보기(preview, 5회 중앙값 — 개체 없는 쪽은 엔진이 원본 그림 길로
//     돌려 0ms 라 견줄 수 없다) — 화면 그리기의 2배 한도를 브라우저에서 재기 전의 엔진 몫.
//  3) 번들: dist/index.html 이 처음 싣는 JS(진입 스크립트·modulepreload·그 정적 import 를 따라간 것)에 fontkit 고유 문구가 없는지,
//     그 안의 .ttf/.otf 이름(글꼴 목록의 경로 — 적기만 한다), 그 크기(날·gzip). --base=<다른 빌드의 dist 경로> 를 주면 그 빌드와 크기를 견준다(2단계 병합 0b3beb3 의 worktree 빌드).
// 사용: node scripts/perf-stage3.mjs [--skip-save] [--base=<dist 경로>] [PDF 경로...]   결과: verification-out/perf/stage3-perf.json
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pageSpaceSize } from "../src/core/coords.ts";
import { createDocState } from "../src/core/doc-state.ts";
import { addObjects } from "../src/core/object-ops.ts";
import { deletePages } from "../src/core/page-ops.ts";
import { pageBundle } from "./verify/object-bundle.mjs";
import { photoJpeg, strokePng, toPayload } from "./verify/object-images.mjs";
import { engineSession } from "./verify/object-session.mjs";
import { firstScreenJs } from "./verify/first-screen.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, "verification-out/perf");
const RUNS = 5;
// 쾌적 범위(100쪽·50MB)에 가까운 표본 셋 + 2단계 합성 문서(perf-stage2.mjs 가 만든다)
const DEFAULT_DOCS = [join(OUT, "perf-100.pdf"), ...["samsungsdi-sr-2025-kr.pdf", "archives-palgan-20100507.pdf", "nps-2024-sr-kor.pdf"].map((f) => join(ROOT, "samples/public", f))];

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const timed = async (fn) => { const t0 = performance.now(); await fn(); return Math.round(performance.now() - t0); };

/** 쪽 10개에 10개씩: 묶음(12개) 가운데 그림 1개 + 나머지 9개(메모 빼고) — 그림은 쪽마다 다른 사진(10개) */
async function hundred(session, state, info) {
  let s = state;
  const pages = s.order.slice(0, 10);
  for (const [i, id] of pages.entries()) {
    session.putImage(`perf-photo-${i}`, await toPayload(photoJpeg(1600 + i, 1200)));
    const size = pageSpaceSize(info.pages[state.order.indexOf(id)]);
    const b = await pageBundle({ page: i, k: i % 3, size, assets: { photo: `perf-photo-${i}`, signature: "perf-sign" }, measure: (x) => session.layoutText(x) });
    const items = b.items.filter((it) => it.obj.kind !== "note" && !(it.obj.kind === "image" && it.obj.asset === "perf-sign")).slice(0, 10);
    s = addObjects(s, id, items.map((it) => ({ ...it, id: `p${i}-${it.id}` })));
  }
  return s;
}

async function saveTimes(path) {
  const session = engineSession();
  const bytes = new Uint8Array(readFileSync(path));
  const info = await session.open("base", bytes, null);
  session.putImage("perf-sign", await toPayload(strokePng()));
  const base = createDocState({ id: "base", name: basename(path), byteLength: bytes.length, pageCount: info.pages.length });
  const stage2 = deletePages(base, [base.order.at(-1)]);
  const withObjects = await hundred(session, stage2, info);
  const objects = Object.keys(withObjects.objects).length;
  const images = Object.values(withObjects.objects).filter((o) => o.kind === "image").length;
  const plain = [], heavy = [];
  for (let i = 0; i < RUNS; i++) {
    plain.push(await timed(() => session.build(stage2)));
    heavy.push(await timed(() => session.build(withObjects)));
  }
  const delta = median(heavy) - median(plain);
  return { file: basename(path), pages: info.pages.length, bytes: bytes.length, objects, images, stage2Ms: plain, objectsMs: heavy, medianDeltaMs: delta, withinLimit: delta <= 1000 };
}

/** 개체 200개 쪽과 12개 쪽의 엔진 미리보기 시간 */
async function previewTimes(path) {
  const session = engineSession();
  const bytes = new Uint8Array(readFileSync(path));
  const info = await session.open("base", bytes, null);
  session.putImage("perf-sign", await toPayload(strokePng()));
  session.putImage("perf-photo", await toPayload(photoJpeg()));
  const base = createDocState({ id: "base", name: basename(path), byteLength: bytes.length, pageCount: info.pages.length });
  const id = base.order[0];
  const size = pageSpaceSize(info.pages[0]);
  let s = base;
  let few = null;
  for (let r = 0; Object.keys(s.objects).length < 200 && r < 17; r++) {
    const b = await pageBundle({ page: r, k: r % 3, size, assets: { photo: "perf-photo", signature: "perf-sign" }, measure: (x) => session.layoutText(x) });
    const room = 200 - Object.keys(s.objects).length;
    s = addObjects(s, id, b.items.slice(0, room).map((it) => ({ ...it, id: `r${r}-${it.id}` })));
    few ??= s;
  }
  const count = Object.keys(s.objects).length;
  const empty = [], full = [];
  for (let i = 0; i < RUNS; i++) {
    empty.push(await timed(() => session.preview(few, id, true)));
    full.push(await timed(() => session.preview(s, id, true)));
  }
  return { file: basename(path), objects: count, fewObjects: Object.keys(few.objects).length, fewMs: empty, objectsMs: full, ratio: +(median(full) / Math.max(1, median(empty))).toFixed(2) };
}

function bundle(dist, base) {
  const files = firstScreenJs(dist);
  const total = (fs) => ({ bytes: fs.reduce((n, f) => n + f.bytes, 0), gzip: fs.reduce((n, f) => n + f.gzip, 0) });
  // 글꼴 파일 이름은 글꼴 목록(src/app/font-manifest.ts)이 경로로 갖고 있어 나올 수 있다 — 이름이 있다고 받는 것은 아니므로 따로 적고,
  // 첫 화면에서 실제로 받지 않는지는 브라우저의 네트워크 기록으로 본다(docs/verification/stage3.md)
  const out = { files, total: total(files), fontkitFree: files.every((f) => f.fontkit.length === 0), fontRefs: [...new Set(files.flatMap((f) => f.fontFiles))] };
  if (base) {
    const b = firstScreenJs(base);
    out.base = { files: b.map((f) => f.file), total: total(b) };
    out.delta = { bytes: out.total.bytes - out.base.total.bytes, gzip: out.total.gzip - out.base.total.gzip };
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const base = args.find((a) => a.startsWith("--base="))?.slice("--base=".length) ?? null;
  const docs = args.filter((a) => !a.startsWith("--"));
  mkdirSync(OUT, { recursive: true });
  const result = { node: process.version, runs: RUNS };
  if (!args.includes("--skip-save")) {
    result.save = [];
    for (const path of docs.length ? docs : DEFAULT_DOCS.filter(existsSync)) {
      const r = await saveTimes(path);
      result.save.push(r);
      console.log(`${r.file} (${r.pages}쪽): 2단계 저장 ${r.stage2Ms.join("/")}ms · 개체 ${r.objects}개(그림 ${r.images}) ${r.objectsMs.join("/")}ms · 중앙값 차 ${r.medianDeltaMs}ms ${r.withinLimit ? "(한도 안)" : "(**한도 1초 넘음**)"}`);
    }
    const first = (docs.length ? docs : DEFAULT_DOCS.filter(existsSync))[0];
    result.preview = await previewTimes(first);
    const p = result.preview;
    console.log(`${p.file} 첫 쪽 미리보기: 개체 ${p.fewObjects}개 ${p.fewMs.join("/")}ms · 개체 ${p.objects}개 ${p.objectsMs.join("/")}ms · 배율 ${p.ratio}`);
  }
  if (existsSync(join(ROOT, "dist/index.html"))) {
    result.bundle = bundle(join(ROOT, "dist"), base);
    const b = result.bundle;
    console.log(`첫 화면 JS ${b.files.length}개 ${b.total.bytes}B(gzip ${b.total.gzip}B) · fontkit ${b.fontkitFree ? "없음" : "**있음**"} · 글꼴 파일 이름 ${b.fontRefs.length}개${b.delta ? ` · 기준 빌드 대비 ${b.delta.bytes}B(gzip ${b.delta.gzip}B)` : ""}`);
  } else console.log("dist/index.html 없음 — 번들 확인은 npm run build 뒤에");
  result.maxRssMiB = Math.round(process.resourceUsage().maxRSS / 1024);
  writeFileSync(join(OUT, "stage3-perf.json"), JSON.stringify(result, null, 2));
  console.log(`최대 RSS ${result.maxRssMiB} MiB (Node ${process.version}) → verification-out/perf/stage3-perf.json`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.stack : e);
  process.exitCode = 1;
});
