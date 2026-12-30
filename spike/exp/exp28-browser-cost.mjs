// 1A-2 Task 8 — 브라우저 안에서의 비용(헤드리스 Chrome, Web Worker 안) — Node 와 나란히.
// 사용:
//   node spike/exp/exp28-browser-cost.mjs            준비(문서 만들기) → Node 측정 → 브라우저 측정 → 표
//   node spike/exp/exp28-browser-cost.mjs --step4    (따로) Task 3 의 4.29 GiB 실행(exp12 step4, 캐시 비움)을 /usr/bin/time -l 로 다시 잰다
// 통과 기준은 없다(스펙에 수치 요구가 없음 — 보고서 참고). 재는 목록·문서·반복 횟수는 아래 PLAN 에 측정 전에 고정했다.
// 반복은 모두 5번, 중앙값·최댓값·첫 번째 값을 적고 아무것도 버리지 않는다.
import { createServer } from 'node:http';
import { execFileSync, execFile, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, cpSync, rmSync, statSync, readdirSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';
import { promisify } from 'node:util';
import vm from 'node:vm';
import { ROOT, OUT_DIR } from '../lib/targets.mjs';
import { startChrome, stopChrome } from '../lib/pdfjs-render.mjs';
import { writePngRgb } from '../lib/png.mjs';

const SELF = new URL(import.meta.url).pathname;
const OUT = join(OUT_DIR, 'exp28');
const DOCS = join(OUT, 'docs');
const NM = join(ROOT, 'spike/node_modules');
const FONTS = join(OUT_DIR, 'fonts-ext');
const REPS = 5;

// ---------- 측정 전에 고정한 목록 ----------
// 폰트: Task 3 에서 받은 파일(spike/out/fonts-ext/). 가장 큰 한글 폰트는 실제 파일 크기로 고른 SourceHanSansK-Regular.otf(16,525,428 B, 65,535 글리프).
const INPUT_FILES = {
  nanum: join(FONTS, 'dl-gf-nanumgothic/NanumGothic-Regular.ttf'),
  pretendard: join(FONTS, 'dl-pretendard-1.3.9/x/public/static/Pretendard-Regular.otf'),
  shs: join(FONTS, 'dl-source-han-sans/x/OTF/Korean/SourceHanSansK-Regular.otf'),
  d1: join(DOCS, 'd1.pdf'), // = spike/fixtures/pdf/ko-nanumgothic.pdf 복사(1쪽, LibreOffice, NanumGothic 부분 내장)
  d100: join(DOCS, 'd100.pdf'), // d1 의 쪽을 100번 복사(pdf-lib copyPages 한 번 호출)
  d50: join(DOCS, 'd50.pdf'), // d1 쪽 1에 3400×3400 무작위 잡음 JPEG(sips 품질 100) 하나를 얹음. 45,000,000~50,000,000 B 여야 함
  'text-archives': join(ROOT, 'samples/public/archives-palgan-20060628.pdf'), // 비내장 글꼴 쪽(Task 5 R3)
  'text-nanum': join(ROOT, 'spike/fixtures/pdf/ko-nanumgothic.pdf'), // 내장 글꼴 쪽
};
const D50_RANGE = [45e6, 50e6];
const D50_PX = 3400;
const WORKER_INPUTS = ['nanum', 'pretendard', 'shs', 'd1', 'd100', 'd50'];
const FRAG_N = [2, 50, 500];
const FONT_KEYS = ['nanum', 'pretendard', 'shs'];
const E = (name, args, keepAs) => ({ name, op: 'editCycle', args: { fast: false, extract: false, chars: 0, pageIndex: 0, ...args }, keepAs });
const GROUPS = [
  ...FONT_KEYS.map((f) => ({ name: `font-open-${f}`, op: 'fontOpen', args: { font: f } })),
  ...['nanum', 'shs'].map((f) => ({ name: `glyph-paths-${f}`, op: 'allGlyphPaths', args: { font: f } })),
  ...FONT_KEYS.flatMap((f) => FRAG_N.map((n) => E(`frag-${f}-${n}`, { doc: 'd1', font: f, chars: n }))),
  E('d1-open-save', { doc: 'd1' }),
  E('d1-edit', { doc: 'd1', font: 'nanum', chars: 2, extract: true }, 'd1'),
  E('d100-open-save', { doc: 'd100' }),
  E('d100-edit', { doc: 'd100', font: 'nanum', chars: 2, pageIndex: 49, extract: true }, 'd100'),
  E('d100-edit-fast', { doc: 'd100', font: 'nanum', chars: 2, pageIndex: 49, extract: true, fast: true }),
  E('d50-open-save', { doc: 'd50' }),
  E('d50-edit', { doc: 'd50', font: 'nanum', chars: 2, extract: true }, 'd50'),
  E('d50-edit-fast', { doc: 'd50', font: 'nanum', chars: 2, extract: true, fast: true }),
];
const TRANSFERS = ['d1', 'd100', 'd50'].flatMap((key) => ['pageBytes', 'saved'].map((field) => ({ key, field })));
const RENDERS = [
  { name: 'd1-orig', input: 'd1', pageNo: 1 }, { name: 'd1-saved', from: 'd1.saved', pageNo: 1 }, { name: 'd1-page', from: 'd1.pageBytes', pageNo: 1 },
  { name: 'd100-orig', input: 'd100', pageNo: 50 }, { name: 'd100-saved', from: 'd100.saved', pageNo: 50 }, { name: 'd100-page', from: 'd100.pageBytes', pageNo: 1 },
  { name: 'd50-orig', input: 'd50', pageNo: 1 }, { name: 'd50-saved', from: 'd50.saved', pageNo: 1 }, { name: 'd50-page', from: 'd50.pageBytes', pageNo: 1 },
];
const MEMORY = [
  { name: 'idle', kind: 'idle' },
  { name: 'hold-d100-edited', kind: 'doc', args: { doc: 'd100', font: 'nanum', pageIndex: 49 } },
  { name: 'hold-d50-edited', kind: 'doc', args: { doc: 'd50', font: 'nanum', pageIndex: 0 } },
  { name: 'hold-font-shs', kind: 'font', args: { font: 'shs' } },
  { name: 'control-alloc-512MiB', kind: 'alloc', args: { mib: 512 } }, // 양성 대조: 붙잡은 512 MiB 가 보여야 함
];
const TEXT = [{ name: 'archives-p1(비내장)', input: 'text-archives', pageNo: 1 }, { name: 'ko-nanumgothic-p1(내장)', input: 'text-nanum', pageNo: 1 }];
const RENDER_SCALE = 1.5;
const CONTROL_BLOCK_MS = 500;
const SAMPLE_MS = 100; // Chrome 프로세스 RSS 표본 간격

const PLAN = {
  reps: REPS, renderScale: RENDER_SCALE, controlBlockMs: CONTROL_BLOCK_MS,
  inputs: WORKER_INPUTS.map((name) => ({ name, url: `/data/${name}` })),
  groups: GROUPS, transfers: TRANSFERS, renders: RENDERS, memory: MEMORY,
  text: TEXT.map((t) => ({ name: t.name, url: `/data/${t.input}`, pageNo: t.pageNo })),
};

// ---------- 공통 ----------
const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const median = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  return { median, max: s.at(-1), first: xs[0], n: xs.length };
};
// 같은 배포 파일을 일반 스크립트로 불러온다(워커의 importScripts 와 같은 방식).
function loadClassicLibs() {
  for (const f of ['@cantoo/pdf-lib/dist/pdf-lib.js', '@cantoo/fontkit/dist/fontkit.umd.js']) vm.runInThisContext(readFileSync(join(NM, f), 'utf8'), { filename: f });
  vm.runInThisContext(readFileSync(join(ROOT, 'spike/lib/browser-cost-ops.js'), 'utf8'), { filename: 'browser-cost-ops.js' });
  return { PDFLib: globalThis.PDFLib, fontkit: globalThis.fontkit, ops: globalThis.BrowserCostOps };
}

// ---------- 준비: 문서 만들기 ----------
function noiseJpeg(path) {
  const png = join(DOCS, 'noise.png');
  const rgb = new Uint8Array(D50_PX * D50_PX * 3);
  let s = 2463534242; // xorshift32, 고정 씨앗
  for (let i = 0; i < rgb.length; i++) { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; rgb[i] = s & 255; }
  writePngRgb(png, D50_PX, D50_PX, rgb);
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '100', png, '--out', path], { stdio: 'ignore' });
  rmSync(png);
}
async function setup() {
  mkdirSync(DOCS, { recursive: true });
  const { PDFLib, fontkit, ops } = loadClassicLibs();
  copyFileSync(join(ROOT, 'spike/fixtures/pdf/ko-nanumgothic.pdf'), INPUT_FILES.d1);
  const src = await PDFLib.PDFDocument.load(readFileSync(INPUT_FILES.d1));
  const d100 = await PDFLib.PDFDocument.create();
  for (const p of await d100.copyPages(src, Array(100).fill(0))) d100.addPage(p);
  writeFileSync(INPUT_FILES.d100, await d100.save());
  const jpg = join(DOCS, 'noise.jpg');
  noiseJpeg(jpg);
  const d50 = await PDFLib.PDFDocument.load(readFileSync(INPUT_FILES.d1));
  const img = await d50.embedJpg(readFileSync(jpg));
  d50.getPage(0).drawImage(img, { x: 300, y: 40, width: 250, height: 250 });
  writeFileSync(INPUT_FILES.d50, await d50.save());
  const size = statSync(INPUT_FILES.d50).size;
  if (size < D50_RANGE[0] || size > D50_RANGE[1]) throw new Error(`d50 크기 ${size} 가 범위 밖`);
  // 넣을 글자가 세 폰트 모두에 있는지(없으면 측정 전제가 깨짐)
  const text = [...ops.hangulText(500).replace(/\n/g, '')];
  for (const f of FONT_KEYS) {
    const face = fontkit.create(readFileSync(INPUT_FILES[f]));
    const miss = text.filter((ch) => face.glyphForCodePoint(ch.codePointAt(0)).id === 0);
    if (miss.length) throw new Error(`${f} 에 없는 글자 ${miss.length}개`);
  }
  const info = Object.fromEntries(Object.entries(INPUT_FILES).map(([k, p]) => [k, statSync(p).size]));
  info.jpegBytes = statSync(jpg).size;
  return info;
}

// ---------- Node 쪽 측정(자식 프로세스 하나 = 묶음 하나, 같은 코드·같은 라이브러리 파일) ----------
async function nodeGroupChild(name) {
  const g = GROUPS.find((x) => x.name === name);
  const { PDFLib, fontkit, ops } = loadClassicLibs();
  const inputs = Object.fromEntries(WORKER_INPUTS.map((k) => [k, new Uint8Array(readFileSync(INPUT_FILES[k]))]));
  const rssStart = process.memoryUsage().rss;
  const reps = [];
  for (let r = 0; r < REPS; r++) {
    let res;
    if (g.op === 'fontOpen') res = ops.fontOpen(fontkit, inputs[g.args.font]);
    else if (g.op === 'allGlyphPaths') res = ops.allGlyphPaths(fontkit, inputs[g.args.font]);
    else { const x = await ops.editCycle(PDFLib, fontkit, { ...g.args, docBytes: inputs[g.args.doc], fontBytes: g.args.font ? inputs[g.args.font] : null }); res = { ms: x.ms, info: x.info }; }
    reps.push({ ...res, rssAfter: process.memoryUsage().rss });
  }
  console.log(JSON.stringify({ name, reps, rssStart, maxRss: process.resourceUsage().maxRSS * 1024 }));
}
// Task 3 의 65,535 글리프 색인(font-match.mjs faceBoxes)을 같은 방식(exp12d 와 같은 openFace → faceBoxes)으로 다시 잰다.
async function nodeFmChild() {
  const { ext } = await import('../lib/exp12-candidates.mjs');
  const { openFace, faceBoxes } = await import('../lib/font-match.mjs');
  globalThis.gc(); const heap0 = process.memoryUsage().heapUsed;
  let t = performance.now();
  const entry = openFace(ext('source-han-sans-k-regular'));
  const tOpen = performance.now() - t; t = performance.now();
  const nBoxes = faceBoxes(entry).length;
  const tIndex = performance.now() - t;
  globalThis.gc();
  console.log(JSON.stringify({ numGlyphs: entry.face.numGlyphs, nBoxes, tOpen, tIndex, heapRetainedMiB: (process.memoryUsage().heapUsed - heap0) / 2 ** 20, maxRssMiB: process.resourceUsage().maxRSS / 1024 }));
}
// Node 의 PDF.js(legacy 빌드, 이 프로젝트의 Node 도구가 쓰던 것)로 같은 쪽의 getTextContent.
async function nodeTextChild() {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const P = join(NM, 'pdfjs-dist');
  const out = [];
  for (const tc of TEXT) {
    const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(INPUT_FILES[tc.input])), cMapUrl: `${P}/cmaps/`, standardFontDataUrl: `${P}/standard_fonts/`, wasmUrl: `${P}/wasm/`, verbosity: 0 });
    const doc = await task.promise;
    const c = await (await doc.getPage(tc.pageNo)).getTextContent();
    out.push({ name: tc.name, items: c.items.map((it) => ({ str: it.str, dir: it.dir, transform: it.transform, width: it.width, height: it.height, fontName: it.fontName, hasEOL: it.hasEOL })) });
    await task.destroy();
  }
  console.log(JSON.stringify(out));
}
const runChild = (args, extra = []) => JSON.parse(execFileSync(process.execPath, [...extra, SELF, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 }).trim().split('\n').at(-1));

// ---------- 브라우저 쪽: 서버·Chrome·RSS 표본 ----------
const TYPES = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.html': 'text/html; charset=utf-8', '.wasm': 'application/wasm', '.json': 'application/json', '.pdf': 'application/pdf' };
const STATIC = new Set(['/spike/exp/browser-cost.html', '/spike/exp/browser-cost.worker.js', '/spike/lib/browser-cost-ops.js',
  '/spike/exp/browser-module-probe.html', '/spike/exp/browser-adapters/node-stub.mjs', '/spike/exp/browser-adapters/fontkit.mjs']);
// (수정 1차) 편집 모듈을 브라우저에서 불러 보는 시도용: spike/lib 의 .mjs 를 그대로 내준다(읽기 전용).
const isLibModule = (path) => /^\/spike\/lib\/[a-z0-9-]+\.mjs$/.test(path);
function makeHandler(state) {
  // 교차 출처 격리(COOP/COEP)를 켜야 performance.measureUserAgentSpecificMemory 를 쓸 수 있다(플래그가 아니라 헤더).
  const H = { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'cross-origin-resource-policy': 'same-origin', 'cache-control': 'no-store' };
  const send = (res, type, body) => { res.writeHead(200, { ...H, 'content-type': type }); res.end(body); };
  return (req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const path = new URL(req.url, 'http://x').pathname;
        const body = () => JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (req.method === 'GET' && path === '/plan') return send(res, 'application/json', JSON.stringify(state.plan));
        if (req.method === 'GET' && (STATIC.has(path) || isLibModule(path))) return send(res, TYPES[extname(path)], readFileSync(join(ROOT, path)));
        if (req.method === 'GET' && path.startsWith('/data/')) return send(res, 'application/octet-stream', readFileSync(state.files?.[path.slice(6)] ?? INPUT_FILES[path.slice(6)]));
        if (req.method === 'GET' && path.startsWith('/node_modules/')) {
          const p = normalize(join(NM, decodeURIComponent(path.slice('/node_modules/'.length))));
          if (!p.startsWith(NM + '/') || !existsSync(p)) { res.writeHead(404, H); return res.end(); }
          return send(res, TYPES[extname(p)] ?? 'application/octet-stream', readFileSync(p));
        }
        if (req.method === 'POST' && path === '/mark') { const b = body(); state.marks.push({ ...b, t: performance.now() }); res.writeHead(204, H); return res.end(); }
        if (req.method === 'POST' && path === '/result') { res.writeHead(204, H); res.end(); return state.done(body()); }
        if (req.method === 'POST' && path === '/error') { res.writeHead(204, H); res.end(); return state.fail(new Error(JSON.stringify(body()))); }
        res.writeHead(404, H); res.end();
      } catch (e) { res.writeHead(500, H); res.end(); state.fail(e); }
    });
  };
}
// 띄운 Chrome 의 자손 프로세스 RSS 를 SAMPLE_MS 마다 ps 로 적는다(바이트). type = --type= 값(없으면 browser).
function startSampler(rootPid) {
  const samples = [];
  let stop = false;
  const pexec = promisify(execFile);
  const loop = (async () => {
    while (!stop) {
      const t = performance.now();
      const { stdout } = await pexec('ps', ['-A', '-o', 'pid=,ppid=,rss=,command=']);
      const rows = stdout.split('\n').filter(Boolean).map((l) => { const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(l); return m && { pid: +m[1], ppid: +m[2], rss: +m[3] * 1024, type: /--type=(\S+)/.exec(m[4])?.[1] ?? 'browser' }; }).filter(Boolean);
      const keep = new Set([rootPid]);
      for (let grew = true; grew;) { grew = false; for (const r of rows) if (!keep.has(r.pid) && keep.has(r.ppid)) { keep.add(r.pid); grew = true; } }
      samples.push({ t, procs: rows.filter((r) => keep.has(r.pid)).map(({ pid, type, rss }) => ({ pid, type, rss })) });
      await new Promise((r) => setTimeout(r, Math.max(0, SAMPLE_MS - (performance.now() - t))));
    }
  })();
  return { samples, stop: async () => { stop = true; await loop; } };
}
// 표시 구간마다: 시작 직전 표본과 구간 안 최대(렌더러 하나의 최대 RSS, Chrome 전체 합).
function windows(marks, samples) {
  const out = {};
  for (const b of marks.filter((m) => m.phase === 'begin')) {
    const e = marks.find((m) => m.phase === 'end' && m.label === b.label && m.t >= b.t);
    if (!e) continue;
    const rend = (s) => Math.max(0, ...s.procs.filter((p) => p.type === 'renderer').map((p) => p.rss));
    const total = (s) => s.procs.reduce((a, p) => a + p.rss, 0);
    const before = samples.filter((s) => s.t <= b.t).at(-1);
    const inside = samples.filter((s) => s.t >= b.t && s.t <= e.t);
    out[b.label] = { ms: e.t - b.t, nSamples: inside.length, rendererBefore: before ? rend(before) : null, rendererPeak: inside.length ? Math.max(...inside.map(rend)) : null, totalBefore: before ? total(before) : null, totalPeak: inside.length ? Math.max(...inside.map(total)) : null };
  }
  return out;
}
async function runBrowser(plan, { page = 'browser-cost.html', files = null } = {}) {
  const state = { marks: [], plan, files };
  const finished = new Promise((res, rej) => { state.done = res; state.fail = rej; });
  const server = createServer(makeHandler(state));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  if (port === 8081 || port === 8082) throw new Error(`포트 ${port} 을 받음(쓰지 않기로 한 포트)`);
  const profile = join(OUT_DIR, `chrome-profile-exp28-${process.pid}`);
  const chrome = startChrome(`http://127.0.0.1:${port}/spike/exp/${page}`, profile);
  const sampler = startSampler(chrome.pid);
  chrome.exited.then((c) => state.fail(new Error(`Chrome 이 먼저 끝남(${c}): ${chrome.stderrText.slice(-2000)}`)));
  const timer = setTimeout(() => state.fail(new Error('브라우저 측정 시간 초과(30분)')), 30 * 60 * 1000);
  try {
    const result = await finished;
    return { port, result, marks: state.marks, windows: windows(state.marks, sampler.samples), nSamples: sampler.samples.length };
  } finally {
    clearTimeout(timer);
    await sampler.stop();
    try { await stopChrome(chrome, profile); } finally { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); }
  }
}

// ---------- 비교·표 ----------
// getTextContent 두 결과 비교: 항목 수, 글자·글꼴 이름 일치, transform·width·height 의 최대 절대 차이.
// (수정 1) fontName 은 PDF.js 가 붙이는 내부 이름(g_d<문서 번호>_f<글꼴 번호>)이라 두 실행에서 번호가 다르다(run1 에서 확인:
// 브라우저 g_d46_f1… / Node g_d0_f1…). 그래서 이름 자체가 아니라 "처음 나온 순서로 짝지은 대응이 한결같은가"를 본다.
export function compareText(a, b) {
  if (a.length !== b.length) return { sameCount: false, nA: a.length, nB: b.length };
  let strDiff = 0, fontDiff = 0, maxNum = 0;
  const ab = new Map(), ba = new Map();
  for (let i = 0; i < a.length; i++) {
    if (a[i].str !== b[i].str || a[i].dir !== b[i].dir || a[i].hasEOL !== b[i].hasEOL) strDiff++;
    const fa = a[i].fontName, fb = b[i].fontName;
    if (!ab.has(fa) && !ba.has(fb)) { ab.set(fa, fb); ba.set(fb, fa); }
    if (ab.get(fa) !== fb || ba.get(fb) !== fa) fontDiff++;
    const na = [...a[i].transform, a[i].width, a[i].height], nb = [...b[i].transform, b[i].width, b[i].height];
    for (let k = 0; k < na.length; k++) maxNum = Math.max(maxNum, Math.abs(na[k] - nb[k]));
  }
  return { sameCount: true, n: a.length, fonts: ab.size, strDiff, fontDiff, maxNumDiff: maxNum, identical: strDiff === 0 && fontDiff === 0 && maxNum === 0 };
}
const MAIN_METRIC = { fontOpen: 'open', allGlyphPaths: 'paths', editCycle: 'total' };
const f0 = (v) => (v === null || v === undefined ? '-' : v >= 100 ? v.toFixed(0) : v.toFixed(1));
const mib = (b) => (b === null || b === undefined ? '-' : (b / 2 ** 20).toFixed(0));
function printTables(R) {
  const B = Object.fromEntries(R.browser.result.groups.map((g) => [g.name, g]));
  const N = Object.fromEntries(R.node.groups.map((g) => [g.name, g]));
  console.log('\n[묶음별] 브라우저(워커) | Node — ms 중앙값/최댓값/첫 번째, 메모리 MiB(브라우저: 렌더러 최대 RSS(시작 전→구간 최대), Node: 자식 최대 RSS)');
  for (const g of GROUPS) {
    const k = MAIN_METRIC[g.op];
    const b = stats(B[g.name].reps.map((r) => r.ms[k])), n = stats(N[g.name].reps.map((r) => r.ms[k]));
    const w = R.browser.windows[g.name] ?? {};
    const gap = Math.max(...B[g.name].reps.map((r) => r.mainGapMs));
    console.log(`  ${g.name.padEnd(22)} 브라우저 ${f0(b.median)}/${f0(b.max)}/${f0(b.first)} | Node ${f0(n.median)}/${f0(n.max)}/${f0(n.first)} | 배율 ${(b.median / n.median).toFixed(2)} | 메모리 브 ${mib(w.rendererBefore)}→${mib(w.rendererPeak)} Node ${mib(N[g.name].maxRss)} | 메인 최대 간격 ${f0(gap)}ms`);
    if (g.op === 'editCycle') {
      const ph = ['load', 'embed', 'draw', 'flush', 'extract', 'save'];
      console.log(`  ${''.padEnd(22)}   단계 중앙값(브/Node): ${ph.map((p) => `${p} ${f0(stats(B[g.name].reps.map((r) => r.ms[p])).median)}/${f0(stats(N[g.name].reps.map((r) => r.ms[p])).median)}`).join(' ')} | 저장 ${B[g.name].reps[0].info.savedBytes}B${B[g.name].reps[0].info.pageBytes ? ` 쪽PDF ${B[g.name].reps[0].info.pageBytes}B` : ''}`);
    }
  }
}
function printBrowserOnly(R) {
  const res = R.browser.result;
  console.log('\n[워커 → 페이지 전달] ms 중앙값/최댓값/첫 번째');
  for (const t of res.transfers) { const s = stats(t.reps.map((r) => r.ms)); console.log(`  ${`${t.key}.${t.field}`.padEnd(18)} ${t.mode.padEnd(8)} ${String(t.reps[0].bytes).padStart(10)}B  ${f0(s.median)}/${f0(s.max)}/${f0(s.first)}`); }
  console.log(`\n[PDF.js 열기·그리기, 배율 ${RENDER_SCALE}, 메인 스레드] 세션 첫 열기(${res.renderCold.name}): 합계 ${f0(res.renderCold.ms.total)}ms (열기 ${f0(res.renderCold.ms.open)} 쪽 ${f0(res.renderCold.ms.getPage)} 그리기 ${f0(res.renderCold.ms.render)})`);
  for (const r of res.renders) {
    const s = (k) => stats(r.reps.map((x) => x.ms[k]));
    console.log(`  ${r.name.padEnd(11)} ${String(r.bytes).padStart(10)}B 쪽${r.pageNo} | 열기 ${f0(s('open').median)} 쪽 ${f0(s('getPage').median)} 그리기 ${f0(s('render').median)} | 합계 ${f0(s('total').median)}/${f0(s('total').max)}/${f0(s('total').first)} | 메인 최대 간격 ${f0(Math.max(...r.reps.map((x) => x.mainGapMs)))}ms | 메모리 ${mib(R.browser.windows['render-' + r.name]?.rendererBefore)}→${mib(R.browser.windows['render-' + r.name]?.rendererPeak)}`);
  }
  console.log('\n[붙잡아 둔 상태의 메모리] measureUserAgentSpecificMemory(MiB) / 렌더러 RSS 최대(MiB) / performance.memory used(페이지·워커, MiB)');
  for (const m of res.memory) console.log(`  ${m.name.padEnd(22)} UASM ${m.uasm ? mib(m.uasm.bytes) : `없음(${m.uasmError ?? '지원 안 됨'})`} ${m.uasm ? JSON.stringify(Object.fromEntries(Object.entries(m.uasm.byScope).map(([k, v]) => [k, +mib(v)]))) : ''} (기다림 ${m.uasm ? f0(m.uasm.waitedMs) : '-'}ms) | RSS ${mib(R.browser.windows['mem-' + m.name]?.rendererPeak)} | heap ${mib(m.pageHeap?.used)}·${mib(m.workerHeap?.heap)}`);
  console.log(`\n[대조] 가만히 있을 때 메인 최대 간격 ${f0(res.controls.idleGapMs)}ms, 일부러 ${CONTROL_BLOCK_MS}ms 막았을 때 ${f0(res.controls.blockedGapMs)}ms (양성 대조: ${res.controls.blockedGapMs >= CONTROL_BLOCK_MS ? '잡힘' : '못 잡음'})`);
}
// "편집 한 번에 사용자가 기다리는 시간" — 브라우저 중앙값의 합(조각별 중앙값을 더한 것이지 한 번에 잰 값이 아니다).
function userWait(R) {
  const res = R.browser.result;
  const g = (n, k) => stats(res.groups.find((x) => x.name === n).reps.map((r) => r.ms[k])).median;
  const tr = (key, field) => stats(res.transfers.find((t) => t.key === key && t.field === field && t.mode === 'transfer').reps.map((r) => r.ms)).median;
  const rd = (n) => stats(res.renders.find((r) => r.name === n).reps.map((r) => r.ms.total)).median;
  const rows = ['d1', 'd100', 'd50'].map((d) => {
    const e = `${d}-edit`;
    return { doc: d, open: g(e, 'load') + rd(`${d}-orig`), loadPart: g(e, 'load'), renderOrig: rd(`${d}-orig`),
      edit: g(e, 'embed') + g(e, 'draw') + g(e, 'flush') + g(e, 'extract') + tr(d, 'pageBytes') + rd(`${d}-page`),
      embed: g(e, 'embed'), draw: g(e, 'draw') + g(e, 'flush'), extract: g(e, 'extract'), sendPage: tr(d, 'pageBytes'), renderPage: rd(`${d}-page`),
      download: g(e, 'save') + tr(d, 'saved'), save: g(e, 'save'), sendSaved: tr(d, 'saved') };
  });
  console.log('\n[편집 한 번에 사용자가 기다리는 시간 — 브라우저 중앙값의 합, ms]');
  for (const r of rows) console.log(`  ${r.doc.padEnd(5)} 열기 ${f0(r.open)} (엔진 열기 ${f0(r.loadPart)} + 첫 그리기 ${f0(r.renderOrig)}) | 편집 한 번 ${f0(r.edit)} (폰트 내장 ${f0(r.embed)} + 그리기·flush ${f0(r.draw)} + 쪽 PDF ${f0(r.extract)} + 전달 ${f0(r.sendPage)} + 다시 그리기 ${f0(r.renderPage)}) | 내려받기 ${f0(r.download)} (저장 ${f0(r.save)} + 전달 ${f0(r.sendSaved)})`);
  return rows;
}
function textCheck(R) {
  const rows = TEXT.map((t) => {
    const a = R.node.text.find((x) => x.name === t.name).items, b = R.browser.result.text.find((x) => x.name === t.name).items;
    return { name: t.name, ...compareText(a, b) };
  });
  // 양성 대조: 브라우저 결과의 첫 항목 x 를 0.01 옮긴 사본은 "다름"으로 잡혀야 한다.
  const b0 = R.browser.result.text[0].items.map((it, i) => (i === 0 ? { ...it, transform: [...it.transform.slice(0, 4), it.transform[4] + 0.01, it.transform[5]] } : it));
  const ctl = compareText(R.node.text[0].items, b0);
  console.log('\n[Node(legacy) 와 브라우저(build) 의 getTextContent]');
  for (const r of rows) console.log(`  ${r.name.padEnd(24)} ${JSON.stringify(r)}`);
  console.log(`  양성 대조(x 0.01 옮김): ${JSON.stringify(ctl)} → ${ctl.identical === false && ctl.maxNumDiff > 0.005 ? '잡힘' : '못 잡음'}`);
  return { rows, control: ctl };
}

function machine() {
  const sh = (c, a) => { try { return execFileSync(c, a, { encoding: 'utf8' }).trim(); } catch (e) { return `실패: ${e.message}`; } };
  return { cpu: sh('sysctl', ['-n', 'machdep.cpu.brand_string']), cores: sh('sysctl', ['-n', 'hw.ncpu']), memBytes: sh('sysctl', ['-n', 'hw.memsize']), os: sh('sw_vers', []), chrome: sh('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--version']), node: process.version };
}

// Task 3 의 4.29 GiB 실행을 다시 잰다. exp12 의 결과 폴더를 덮어쓰므로 앞뒤로 보관·복원한다.
function step4() {
  const dir = join(OUT_DIR, 'exp12');
  const bak = join(OUT, 'exp12-backup');
  rmSync(bak, { recursive: true, force: true });
  cpSync(dir, bak, { recursive: true });
  const r = spawnSync('/usr/bin/time', ['-l', process.execPath, join(ROOT, 'spike/exp/exp12-font-variants.mjs'), 'step4'], { cwd: ROOT, env: { ...process.env, EXP12_CLEAR_FACE_CACHE: '1' }, encoding: 'utf8', maxBuffer: 1 << 28 });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'step4-rerun.stdout.txt'), r.stdout);
  writeFileSync(join(OUT, 'step4-rerun.stderr.txt'), r.stderr);
  copyFileSync(join(dir, 'results.json'), join(OUT, 'step4-rerun.exp12-results.json'));
  rmSync(dir, { recursive: true, force: true });
  cpSync(bak, dir, { recursive: true });
  rmSync(bak, { recursive: true, force: true });
  console.log(`종료 코드 ${r.status}`);
  console.log(r.stderr.split('\n').filter((l) => /real|maximum resident|peak memory footprint/.test(l)).join('\n'));
  console.log(r.stdout.split('\n').filter((l) => /heapUsed|results\.json/.test(l)).join('\n'));
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const R = { at: new Date().toISOString(), machine: machine(), plan: PLAN };
  R.files = await setup();
  console.log('기계:', JSON.stringify(R.machine));
  console.log('입력 크기(B):', JSON.stringify(R.files));
  R.node = { groups: GROUPS.map((g) => runChild(['--node-group', g.name])), fm: Array.from({ length: REPS }, () => runChild(['--node-fm'], ['--expose-gc'])), text: runChild(['--node-text']) };
  console.log('Node 측정 끝. 브라우저 측정 시작');
  R.browser = await runBrowser(PLAN);
  writeFileSync(join(OUT, 'results.json'), JSON.stringify(R, null, 1));
  report(R);
  writeFileSync(join(OUT, 'results.json'), JSON.stringify(R, null, 1));
}
function report(R) {
  console.log(`포트 ${R.browser.port}, RSS 표본 ${R.browser.nSamples}개, 브라우저: ${JSON.stringify(R.browser.result.meta)}`);
  printTables(R);
  printBrowserOnly(R);
  R.userWait = userWait(R);
  R.textCheck = textCheck(R);
  const fm = R.node.fm;
  console.log(`\n[Node 다시 잼] 65,535 글리프 색인(faceBoxes) ms ${JSON.stringify(stats(fm.map((x) => x.tIndex)))} 남은 heap MiB ${JSON.stringify(stats(fm.map((x) => x.heapRetainedMiB)))} 최대 RSS MiB ${JSON.stringify(stats(fm.map((x) => x.maxRssMiB)))}`);
}

// ---------- 덧붙인 측정(수정 1, run1 결과를 본 뒤 추가하고 측정 전에 커밋) ----------
// run1 의 PDF.js 열기는 아주 작은 문서도 약 25ms 였다. 문서마다 PDF.js 워커를 새로 띄운 탓인지 가리려고,
// 그리고 큰 그림 쪽에서 메인 스레드가 최대 291ms 멈춘 것이 워커 그리기(rendererSrc)로 줄어드는지 보려고 잰다.
// 판정은 없다. 같은 세 문서(원본)만 쓴다(편집 결과 쪽 PDF 는 크기가 원본과 거의 같다: run1 기록).
const PLAN_ADD = {
  addendum: true, reps: REPS, renderScale: RENDER_SCALE, controlBlockMs: CONTROL_BLOCK_MS,
  modes: ['fresh', 'shared', 'shared-offscreen'],
  inputs: ['d1', 'd100', 'd50'].map((name) => ({ name, url: `/data/${name}` })),
  renders: [{ name: 'd1', input: 'd1', pageNo: 1 }, { name: 'd100-p50', input: 'd100', pageNo: 50 }, { name: 'd50', input: 'd50', pageNo: 1 }],
};
async function addendum() {
  if (!existsSync(INPUT_FILES.d50)) throw new Error('먼저 본 측정(인자 없음)으로 문서를 만들 것');
  const A = { at: new Date().toISOString(), machine: machine(), plan: PLAN_ADD, browser: await runBrowser(PLAN_ADD) };
  writeFileSync(join(OUT, 'results-addendum.json'), JSON.stringify(A, null, 1));
  const res = A.browser.result;
  console.log(`[덧붙인 측정] 대조: 가만히 ${f0(res.controls.idleGapMs)}ms, ${CONTROL_BLOCK_MS}ms 막음 ${f0(res.controls.blockedGapMs)}ms`);
  for (const r of res.renders) {
    const s = (k) => stats(r.reps.map((x) => x.ms[k]));
    console.log(`  ${r.mode.padEnd(16)} ${r.name.padEnd(9)} 열기 ${f0(s('open').median)} 그리기 ${f0(s('render').median)} | 합계 ${f0(s('total').median)}/${f0(s('total').max)}/${f0(s('total').first)} | 메인 최대 간격 ${r.reps.map((x) => f0(x.mainGapMs)).join(',')}ms`);
  }
}

// =====================================================================================
// 수정 1차(검토 지적 r1): 실제 큰 문서·편집 엔진 경로·"두 번 올린" 메모리. 아래 목록·규칙·반복 횟수는 측정 전에 커밋한다.
// 표본 PDF 는 신뢰하지 않는 자료다: 로컬 서버로 내주어 라이브러리로 읽기만 한다(실행·외부 전송 없음).
// =====================================================================================
const SAMPLE_DIR = join(ROOT, 'samples/public');
// 문서 고르는 규칙(고정): 검토가 잰 네 문서 + 표본 58개 중 쪽 수·바이트·간접 객체 수 각각 상위 2개(이미 고른 것과 암호 문서는 건너뛰고 다음).
const REAL_NAMED = ['kostat-lib-000000001921.pdf', 'kostat-lib-000000011832.pdf', 'samsungsdi-sr-2025-kr.pdf', 'rfc9110.pdf'];
const REAL_TOP_PER_KEY = 2;
// 편집 엔진(Node) 쪽 고르기(고정): 고른 문서마다 글자가 있는 쪽의 쪽당 글자 수로 10% 분위·중앙·최대 쪽(겹치면 하나로).
// 낱말 고르기(고정): candidateWords(Task 6 와 같은 함수)의 가운데 낱말, 거절·오류면 다음 낱말로, 최대 5개까지.
const ENGINE_WORD_TRIES = 5;
const ENGINE_LIGHT = { d1: join(ROOT, 'spike/fixtures/pdf/ko-nanumgothic.pdf'), d50: join(DOCS, 'd50.pdf') };
const NEW_CHAR = '뷁'; // editAddFont 용 새 글자(쪽 폰트에 없어야 함; 있으면 editAddFont 가 던지고 그대로 기록)
// 실제 문서 브라우저 측정에서 붙잡아 재는 "두 번 올린" 상태 대상: 합성 50 MB 와 고른 문서 중 가장 큰 것.
const PROFILE_FUNCS = ['replaceWidth', 'settle', 'pageMoved', 'lineContext', 'checkOverlap', 'emitEdit', 'placeNew', 'checkPageFollowers', 'extractRuns', 'flatGlyphs'];

// 표본 목록: 바이트·쪽 수·간접 객체 수·암호 여부(같은 UMD pdf-lib 로 열어 셈).
async function inventory() {
  const { PDFLib } = loadClassicLibs();
  const rows = [];
  for (const f of readdirSync(SAMPLE_DIR).filter((x) => x.endsWith('.pdf')).sort()) {
    const path = join(SAMPLE_DIR, f);
    try {
      const doc = await PDFLib.PDFDocument.load(new Uint8Array(readFileSync(path)), { ignoreEncryption: true, parseSpeed: PDFLib.ParseSpeeds.Fastest });
      rows.push({ name: f, path, bytes: statSync(path).size, pages: doc.getPageCount(), objects: doc.context.enumerateIndirectObjects().length, encrypted: doc.isEncrypted });
    } catch (e) { rows.push({ name: f, path, bytes: statSync(path).size, error: String(e.message).slice(0, 120) }); }
  }
  return rows;
}
function selectReal(rows) {
  const ok = rows.filter((r) => !r.error && !r.encrypted);
  const chosen = REAL_NAMED.map((n) => ok.find((r) => r.name === n) ?? (() => { throw new Error(`정한 문서를 쓸 수 없음: ${n}`); })());
  for (const key of ['pages', 'bytes', 'objects']) {
    let added = 0;
    for (const r of [...ok].sort((a, b) => b[key] - a[key])) {
      if (added >= REAL_TOP_PER_KEY) break;
      if (!chosen.includes(r)) { chosen.push(r); added++; }
    }
  }
  return chosen.map((r, i) => ({ ...r, key: `r${i}` }));
}

function planReal(docs) {
  const biggest = [...docs].sort((a, b) => b.bytes - a.bytes)[0];
  const inputs = [...docs.map((d) => ({ name: d.key, url: `/data/${d.key}` })), { name: 'd50', url: '/data/d50' }];
  const groups = docs.flatMap((d) => [false, true].map((fast) => ({ name: `${d.key}-${fast ? 'fast' : 'default'}`, op: 'realCycle', args: { doc: d.key, fast }, keepAs: fast ? undefined : d.key })));
  const transfers = docs.flatMap((d) => ['pageBytes', 'saved'].map((field) => ({ key: d.key, field })));
  const realRenders = docs.flatMap((d) => [
    { name: d.key, input: d.key, pageNos: [1, Math.floor(d.pages / 2) + 1] },
    { name: `${d.key}-page`, from: `${d.key}.pageBytes`, pageNos: [1] },
  ]);
  return {
    real: true, reps: REPS, renderScale: RENDER_SCALE, controlBlockMs: CONTROL_BLOCK_MS, inputs, groups, transfers, realRenders,
    twice: [{ doc: 'd50' }, { doc: biggest.key }],
    probeModules: ['content-stream.mjs', 'pdf-io.mjs', 'cmap.mjs', 'pdfjs-data.mjs', 'font-info.mjs', 'text-run.mjs', 'edit-context.mjs', 'grid-model.mjs', 'spacing-model.mjs', 'edit-width.mjs', 'edit.mjs', 'outline.mjs', 'type3-font.mjs', 'add-font-edit.mjs', 'width-retype.mjs', 'font-match.mjs', 'pdf-outline.mjs'],
    probeDocUrl: '/data/d1', probeFind: '기간',
  };
}

// ---------- Node: 실제 편집 경로 단계별 시간(엔진이 Node 에서 쓰는 빌드: @cantoo/pdf-lib es, @cantoo/fontkit module) ----------
async function engineMods() {
  const pdfLib = await import('@cantoo/pdf-lib');
  const L = (m) => import(`../lib/${m}`);
  const [io, cs, fi, tr, ed, sp, ec, wr, afe] = await Promise.all(['pdf-io.mjs', 'content-stream.mjs', 'font-info.mjs', 'text-run.mjs', 'edit.mjs', 'spacing-model.mjs', 'edit-context.mjs', 'width-retype.mjs', 'add-font-edit.mjs'].map(L));
  return { pdfLib, io, cs, fi, tr, ed, sp, ec, wr, afe };
}
const glyphCount = (runs) => runs.reduce((a, r) => a + r.codes.length, 0);
function pickPages(counts) {
  const nz = counts.map((n, i) => ({ i, n })).filter((x) => x.n > 0).sort((a, b) => a.n - b.n || a.i - b.i);
  if (!nz.length) return [];
  const at = (q) => nz[Math.floor(q * (nz.length - 1))];
  const picks = [['p10', at(0.1)], ['median', at(0.5)], ['max', nz.at(-1)]];
  const seen = new Set();
  return picks.filter(([, x]) => !seen.has(x.i) && seen.add(x.i)).map(([label, x]) => ({ label, pageIndex: x.i, glyphs: x.n }));
}
// 프로파일(inspector, 50µs 표본): 함수 이름별 포함 시간(ms). 표본 방식이라 근사값이고, 프로파일을 켠 실행은 느려진다.
async function profiled(session, fn) {
  await session.post('Profiler.setSamplingInterval', { interval: 50 });
  await session.post('Profiler.start');
  let value, error = null;
  try { value = await fn(); } catch (e) { error = e; }
  const { profile } = await session.post('Profiler.stop');
  const parent = new Map(), byId = new Map(profile.nodes.map((n) => [n.id, n]));
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const incl = {};
  profile.samples.forEach((id, k) => {
    const dt = (profile.timeDeltas[k] ?? 0) / 1000;
    const names = new Set();
    for (let cur = id; cur !== undefined; cur = parent.get(cur)) { const f = byId.get(cur).callFrame.functionName; if (PROFILE_FUNCS.includes(f)) names.add(f); }
    for (const f of names) incl[f] = (incl[f] ?? 0) + dt;
  });
  return { value, error, incl };
}
// 쪽 하나의 편집 한 번(새로 연 문서에서). variant: 'same-count'(1A 길: 글자 수 같게, 순서만 뒤집음) | 'width'(Task 6 길: 끝 글자 하나 더함).
async function engineOnce(M, bytes, pageIndex, wordIndex, variant, session) {
  const T = {}; let t = performance.now();
  const lap = (k) => { const n = performance.now(); T[k] = n - t; t = n; };
  const doc = await M.pdfLib.PDFDocument.load(bytes, { ignoreEncryption: true }); lap('load');
  const page = doc.getPage(pageIndex);
  const content = M.io.readPageContent(page); lap('read');
  const parsed = M.cs.parseContent(content); lap('parse');
  const fonts = M.fi.pageFonts(page); lap('fonts');
  const runs = M.tr.extractRuns(parsed.ops, fonts); lap('runs');
  const words = M.wr.candidateWords(runs); lap('words');
  const word = words[wordIndex];
  if (!word) return { T, outcome: 'no-word', words: words.length };
  const text = word.glyphs.map((g) => g.text).join('');
  const span = word.glyphs.map((g) => ({ runIndex: g.ri, glyphIndex: g.gi }));
  let opts = {};
  if (variant === 'width') {
    const pageRuns = M.tr.extractPageRuns(page).runs; lap('pageRuns');
    const spacing = M.sp.pageSpacingV2(runs, { grid: true }); lap('spacing');
    const annots = M.ec.pageAnnotRects(page); lap('annots');
    opts = { forceWidthPath: true, spacing, pageRuns, annots };
  }
  const newText = variant === 'width' ? text + [...text].at(-1) : [...text].reverse().join('');
  const run = () => M.ed.replaceSpan(parsed, runs, fonts, span, newText, opts);
  const r = session ? await profiled(session, run) : await (async () => { try { return { value: run() }; } catch (e) { return { error: e }; } })();
  lap('replace');
  if (r.error) return { T, outcome: r.error.code ? 'refused' : 'error', code: r.error.code ?? null, detail: String(r.error.message).slice(0, 120), text, incl: r.incl ?? null, words: words.length };
  const out = M.cs.serializeContent(parsed); lap('serialize');
  M.io.writePageContent(page, out); lap('write');
  const one = await M.pdfLib.PDFDocument.create();
  const [p] = await one.copyPages(doc, [pageIndex]); one.addPage(p);
  const pageBytes = await one.save(); lap('extract');
  return { T, outcome: 'edited', path: r.value.path, text, newText, incl: r.incl ?? null, words: words.length, pageBytes: pageBytes.length };
}
// 낱말 고르기 규칙: 가운데 낱말부터, 거절·오류면 다음으로(최대 ENGINE_WORD_TRIES 개). 고른 낱말로 5번 + 프로파일 5번.
async function enginePage(M, bytes, pageIndex, variant, session) {
  const probe = await engineOnce(M, bytes, pageIndex, 0, variant, null).catch((e) => ({ outcome: 'error', detail: String(e.message) }));
  const nWords = probe.words ?? 0;
  const tries = [];
  for (let k = 0; k < ENGINE_WORD_TRIES && k < nWords; k++) {
    const wi = (Math.floor(nWords / 2) + k) % nWords;
    const first = await engineOnce(M, bytes, pageIndex, wi, variant, null);
    tries.push({ wordIndex: wi, outcome: first.outcome, code: first.code ?? null, text: first.text });
    if (first.outcome !== 'edited') continue;
    const reps = [first];
    for (let r = 1; r < REPS; r++) reps.push(await engineOnce(M, bytes, pageIndex, wi, variant, null));
    const prof = [];
    if (variant === 'width') for (let r = 0; r < REPS; r++) prof.push((await engineOnce(M, bytes, pageIndex, wi, variant, session)).incl);
    return { variant, wordIndex: wi, tries, reps, prof };
  }
  return { variant, tries, reps: [], prof: [], words: nWords };
}
// 새 폰트로 글자 넣기(editAddFont 는 쪽 1만 다룬다 — 쪽 1 한정 측정). 찾을 낱말 = 쪽 1 의 가운데 후보 낱말.
async function engineAddFont(M, bytes, fontBytes) {
  const fontkit = await import('@cantoo/fontkit');
  const reps = [];
  for (let r = 0; r < REPS; r++) {
    const t0 = performance.now();
    const doc = await M.pdfLib.PDFDocument.load(bytes, { ignoreEncryption: true });
    doc.registerFontkit(fontkit);
    const t1 = performance.now();
    const page = doc.getPage(0);
    const words = M.wr.candidateWords(M.tr.extractRuns(M.cs.parseContent(M.io.readPageContent(page)).ops, M.fi.pageFonts(page)));
    if (!words.length) return { outcome: 'no-word' };
    const text = words[Math.floor(words.length / 2)].glyphs.map((g) => g.text).join('');
    const t2 = performance.now();
    try { await M.afe.editAddFont(doc, { find: text, replace: text + NEW_CHAR, fontBytes }); } catch (e) { return { outcome: 'error', detail: String(e.message).slice(0, 160), text }; }
    const t3 = performance.now();
    reps.push({ load: t1 - t0, pick: t2 - t1, editAddFont: t3 - t2, text });
  }
  return { outcome: 'edited', reps };
}
async function engineChild(path) {
  const M = await engineMods();
  const { Session } = await import('node:inspector/promises');
  const session = new Session(); session.connect(); await session.post('Profiler.enable');
  const bytes = new Uint8Array(readFileSync(path));
  let t = performance.now();
  const doc0 = await M.pdfLib.PDFDocument.load(bytes, { ignoreEncryption: true });
  const counts = doc0.getPages().map((p) => { try { return glyphCount(M.tr.extractPageRuns(p).runs); } catch { return -1; } });
  const countMs = performance.now() - t;
  const pages = pickPages(counts);
  const out = { path, pageCount: counts.length, countMs, unreadable: counts.filter((n) => n < 0).length, textPages: counts.filter((n) => n > 0).length, pages: [] };
  for (const pg of pages) out.pages.push({ ...pg, sameCount: await enginePage(M, bytes, pg.pageIndex, 'same-count', null), width: await enginePage(M, bytes, pg.pageIndex, 'width', session) });
  out.addFont = await engineAddFont(M, bytes, new Uint8Array(readFileSync(INPUT_FILES.nanum)));
  out.maxRssMiB = process.resourceUsage().maxRSS / 1024;
  console.log(JSON.stringify(out));
}

// ---------- 수정 1차 진행·표 ----------
async function realMain() {
  if (!existsSync(INPUT_FILES.d50)) throw new Error('먼저 본 측정(인자 없음)으로 문서를 만들 것');
  const inv = await inventory();
  const docs = selectReal(inv);
  console.log('고른 실제 문서:');
  for (const d of docs) console.log(`  ${d.key} ${d.name} 쪽 ${d.pages} ${d.bytes}B 객체 ${d.objects}`);
  const plan = planReal(docs);
  const R = { at: new Date().toISOString(), machine: machine(), inventory: inv, docs, plan };
  R.browser = await runBrowser(plan, { files: Object.fromEntries(docs.map((d) => [d.key, d.path])) });
  writeFileSync(join(OUT, 'results-r1.json'), JSON.stringify(R, null, 1));
  R.probe = await runBrowser({ probeModules: plan.probeModules, probeDocUrl: plan.probeDocUrl, probeFind: plan.probeFind }, { page: 'browser-module-probe.html' });
  writeFileSync(join(OUT, 'results-r1.json'), JSON.stringify(R, null, 1));
  R.engine = [];
  for (const [key, path] of [...docs.map((d) => [d.key, d.path]), ['d1', ENGINE_LIGHT.d1], ['d50', ENGINE_LIGHT.d50]]) {
    R.engine.push({ key, ...runChild(['--engine-child', path]) });
    writeFileSync(join(OUT, 'results-r1.json'), JSON.stringify(R, null, 1));
  }
  reportReal(R);
}
const med = (xs) => (xs.length ? stats(xs).median : null);
function reportRealBrowser(R) {
  const res = R.browser.result;
  console.log(`\n[수정 1차 브라우저] 대조: 가만히 ${f0(res.controls.idleGapMs)}ms, ${CONTROL_BLOCK_MS}ms 막음 ${f0(res.controls.blockedGapMs)}ms`);
  console.log('[워커 pdf-lib] 문서 | 틱 | 열기 / 쪽 PDF / 전체 저장 / 합계 (ms 중앙값/최댓값/첫 번째) | 메인 최대 간격 | 렌더러 RSS MiB 시작 전→최대');
  for (const g of res.groups) {
    const s = (k) => stats(g.reps.map((r) => r.ms[k]));
    const w = R.browser.windows[g.name] ?? {};
    console.log(`  ${g.name.padEnd(12)} 쪽 ${g.reps[0].info.pages} | 열기 ${f0(s('load').median)}/${f0(s('load').max)}/${f0(s('load').first)} 쪽PDF ${f0(s('extract').median)}/${f0(s('extract').max)} 저장 ${f0(s('save').median)}/${f0(s('save').max)}/${f0(s('save').first)} 합계 ${f0(s('total').median)} | 메인 ${f0(Math.max(...g.reps.map((r) => r.mainGapMs)))}ms | ${mib(w.rendererBefore)}→${mib(w.rendererPeak)} | 저장 ${g.reps[0].info.savedBytes}B 쪽PDF ${g.reps[0].info.pageBytes}B`);
  }
  console.log('[워커 → 페이지] transfer / clone ms 중앙값/최댓값');
  for (let i = 0; i < res.transfers.length; i += 2) {
    const [c, t] = [res.transfers[i], res.transfers[i + 1]];
    const s = (x) => stats(x.reps.map((r) => r.ms));
    console.log(`  ${`${c.key}.${c.field}`.padEnd(14)} ${String(c.reps[0].bytes).padStart(9)}B transfer ${f0(s(t).median)}/${f0(s(t).max)} clone ${f0(s(c).median)}/${f0(s(c).max)}`);
  }
  console.log('[PDF.js, 워커 하나 다시 씀, 메인 스레드 그리기, 배율 1.5] 열기 | 쪽별 그리기 ms 중앙값/최댓값(메인 최대 간격 최댓값)');
  for (const r of res.renders) {
    const open = stats(r.reps.map((x) => x.openMs));
    const pages = r.pageNos.map((n, k) => { const s = stats(r.reps.map((x) => x.pages[k].ms)); return `쪽${n} ${f0(s.median)}/${f0(s.max)}(${f0(Math.max(...r.reps.map((x) => x.pages[k].mainGapMs)))})`; });
    console.log(`  ${r.name.padEnd(8)} ${String(r.bytes).padStart(9)}B 열기 ${f0(open.median)}/${f0(open.max)}/${f0(open.first)} (메인 ${f0(Math.max(...r.reps.map((x) => x.openGapMs)))}) | ${pages.join(' | ')}`);
  }
  console.log('[두 번 올린 상태] UASM MiB(영역별) | 렌더러 RSS 최대 MiB');
  for (const m of res.memory) console.log(`  ${m.name.padEnd(24)} ${m.uasm ? `${mib(m.uasm.bytes)} ${JSON.stringify(Object.fromEntries(Object.entries(m.uasm.byScope).map(([k, v]) => [k, +mib(v)])))}` : `없음 ${m.uasmError}`} | RSS ${mib(R.browser.windows['mem-' + m.name]?.rendererPeak)}`);
  console.log('[편집 모듈 그대로 불러오기(import map 없음)]');
  for (const p of res.probeRaw) console.log(`  ${p.module.padEnd(18)} ${p.ok ? '성공' : `실패: ${p.error.slice(0, 140)}`}`);
}
function reportProbe(R) {
  const p = R.probe.result;
  console.log('[편집 모듈, import map + 얇은 어댑터(node:* 는 부르면 던짐, fontkit 은 UMD 를 ESM 이름으로)]');
  for (const m of p.modules) console.log(`  불러오기 ${m.module.padEnd(18)} ${m.ok ? '성공' : `실패: ${m.error.slice(0, 140)}`}`);
  for (const s of p.steps) console.log(`  실행 ${s.step.padEnd(32)} ${s.ok ? `성공 ${f0(s.ms)}ms 값 ${JSON.stringify(s.value)}` : `실패: ${s.error.slice(0, 140)}`}`);
}
const STAGES_W = ['read', 'parse', 'fonts', 'runs', 'pageRuns', 'spacing', 'annots', 'replace', 'serialize', 'write'];
const STAGES_S = ['read', 'parse', 'fonts', 'runs', 'replace', 'serialize', 'write'];
const editSum = (rep, stages) => stages.reduce((a, k) => a + (rep.T[k] ?? 0), 0);
function reportEngine(R) {
  console.log('\n[Node — 실제 편집 경로(엔진 빌드 es), ms 중앙값] 문서·쪽(글자 수) | 변형 | 단계… | 편집 합(load·낱말 고르기·쪽 PDF 제외) | 결과');
  for (const e of R.engine) {
    console.log(`  ${e.key} ${e.path.split('/').at(-1)}: 쪽 ${e.pageCount}, 글자 있는 쪽 ${e.textPages}, 못 읽은 쪽 ${e.unreadable}, 쪽별 글자 세기 ${f0(e.countMs)}ms, 최대 RSS ${f0(e.maxRssMiB)}MiB`);
    for (const pg of e.pages) for (const v of [pg.sameCount, pg.width]) {
      const stages = v.variant === 'width' ? STAGES_W : STAGES_S;
      if (!v.reps.length) { console.log(`    쪽${pg.pageIndex + 1}(${pg.label}, ${pg.glyphs}자) ${v.variant}: 편집 못 함 ${JSON.stringify(v.tries)}`); continue; }
      const st = [...stages, 'load', 'extract'].map((k) => `${k} ${f0(med(v.reps.map((r) => r.T[k] ?? 0)))}`).join(' ');
      const sum = stats(v.reps.map((r) => editSum(r, stages)));
      const prof = v.prof.length ? ' | 프로파일 포함시간 중앙값 ' + PROFILE_FUNCS.map((f) => `${f} ${f0(med(v.prof.map((p) => p?.[f] ?? 0)))}`).join(' ') : '';
      console.log(`    쪽${pg.pageIndex + 1}(${pg.label}, ${pg.glyphs}자) ${v.variant.padEnd(10)} ${st} | 편집 합 ${f0(sum.median)}/${f0(sum.max)}/${f0(sum.first)} | ${v.reps[0].path} '${v.reps[0].text}'→'${v.reps[0].newText}' 시도 ${v.tries.length}${prof}`);
    }
    const a = e.addFont;
    console.log(`    editAddFont(쪽 1): ${a.outcome === 'edited' ? `load ${f0(med(a.reps.map((r) => r.load)))} editAddFont ${f0(med(a.reps.map((r) => r.editAddFont)))}/${f0(stats(a.reps.map((r) => r.editAddFont)).max)} '${a.reps[0].text}'` : `${a.outcome} ${a.detail ?? ''}`}`);
  }
}
// 편집 한 번 기다림 — (가) 파싱한 문서를 워커에 들고 있음 / (나) 편집마다 원본을 다시 load.
// 엔진 편집 = Node 실제 경로(중앙 쪽, 폭 변경 길; 못 했으면 같은 수 길)의 단계 합. 나머지는 브라우저.
function engineEditMs(e) {
  const pg = e?.pages.find((p) => p.label === 'median') ?? e?.pages[0];
  if (!pg) return null;
  const v = pg.width.reps.length ? pg.width : pg.sameCount;
  if (!v.reps.length) return null;
  return { ms: med(v.reps.map((r) => editSum(r, v.variant === 'width' ? STAGES_W : STAGES_S))), variant: v.variant, page: pg.pageIndex + 1, glyphs: pg.glyphs };
}
function waitRows(R, run1) {
  const res = R.browser.result;
  const g = (name, k) => med(res.groups.find((x) => x.name === name).reps.map((r) => r.ms[k]));
  const tr = (key, field) => med(res.transfers.find((t) => t.key === key && t.field === field && t.mode === 'transfer').reps.map((r) => r.ms));
  const rpage = (name) => { const r = res.renders.find((x) => x.name === name); return med(r.reps.map((x) => x.openMs + x.pages[0].ms)); };
  const rows = R.docs.map((d) => {
    const eng = engineEditMs(R.engine.find((e) => e.key === d.key));
    const show = g(`${d.key}-default`, 'extract') + tr(d.key, 'pageBytes') + rpage(`${d.key}-page`);
    const kept = eng ? eng.ms + show : null;
    return { doc: d.key, name: d.name, pages: d.pages, eng, show, kept, reloadDefault: kept === null ? null : kept + g(`${d.key}-default`, 'load'), reloadFast: kept === null ? null : kept + g(`${d.key}-fast`, 'load'), downloadDefault: g(`${d.key}-default`, 'save') + tr(d.key, 'saved'), downloadFast: g(`${d.key}-fast`, 'save') + tr(d.key, 'saved') };
  });
  if (run1) for (const key of ['d1', 'd50']) {
    const b = run1.browser.result;
    const gg = (k) => med(b.groups.find((x) => x.name === `${key}-edit`).reps.map((r) => r.ms[k]));
    const t1 = med(b.transfers.find((t) => t.key === key && t.field === 'pageBytes' && t.mode === 'transfer').reps.map((r) => r.ms));
    const rp = med(b.renders.find((x) => x.name === `${key}-page`).reps.map((x) => x.ms.total));
    const eng = engineEditMs(R.engine.find((e) => e.key === key));
    const show = gg('extract') + t1 + rp;
    const kept = eng ? eng.ms + show : null;
    rows.push({ doc: key, name: `${key}(합성, run1 브라우저 값: PDF.js 문서마다 새 워커)`, pages: null, eng, show, kept, reloadDefault: kept === null ? null : kept + gg('load'), reloadFast: null, downloadDefault: gg('save') + med(b.transfers.find((t) => t.key === key && t.field === 'saved' && t.mode === 'transfer').reps.map((r) => r.ms)), downloadFast: null });
  }
  console.log('\n[편집 한 번 기다림, ms — 엔진 편집은 Node 수치, 나머지는 브라우저 중앙값; 조각 중앙값의 합]');
  for (const r of rows) console.log(`  ${r.doc.padEnd(4)} ${r.name.slice(0, 40).padEnd(40)} 엔진 편집(Node) ${r.eng ? `${f0(r.eng.ms)} [쪽${r.eng.page} ${r.eng.glyphs}자 ${r.eng.variant}]` : '-'} + 보이기(쪽 PDF·넘기기·PDF.js) ${f0(r.show)} → (가) 들고 있음 ${f0(r.kept)} | (나) 다시 load 기본 ${f0(r.reloadDefault)} / 틱 끔 ${f0(r.reloadFast)} | 내려받기 기본 ${f0(r.downloadDefault)} / 틱 끔 ${f0(r.downloadFast)}`);
  return rows;
}
function reportReal(R) {
  reportRealBrowser(R);
  reportProbe(R);
  reportEngine(R);
  const run1 = existsSync(join(OUT, 'results.json')) ? JSON.parse(readFileSync(join(OUT, 'results.json'), 'utf8')) : null;
  R.waitRows = waitRows(R, run1);
}

const mode = process.argv[2];
if (mode === '--node-group') await nodeGroupChild(process.argv[3]);
else if (mode === '--node-fm') await nodeFmChild();
else if (mode === '--node-text') await nodeTextChild();
else if (mode === '--step4') step4();
else if (mode === '--addendum') await addendum();
else if (mode === '--real') await realMain();
else if (mode === '--engine-child') await engineChild(process.argv[3]);
else if (mode === '--report-real') reportReal(JSON.parse(readFileSync(join(OUT, 'results-r1.json'), 'utf8')));
else if (mode === '--report') report(JSON.parse(readFileSync(join(OUT, 'results.json'), 'utf8'))); // 측정 없이 저장된 결과로 표만 다시
else if (!mode) await main();
else { console.error('사용: (인자 없음) | --step4 | --addendum | --report | --real | --report-real'); process.exit(2); }
