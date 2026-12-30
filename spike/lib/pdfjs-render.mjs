// 세 엔진(PDF.js·poppler·macOS)으로 PDF 쪽 1을 같은 모양의 회색조 그림으로 그린다.
// 돌려주는 모양: { width, height, gray: Uint8Array(width*height), pxPerPt, engine }
//   gray 는 흰 바탕에 합성한 회색값(0=검정, 255=흰색), (r+g+b)/3 을 반올림한 값.
//   pxPerPt 는 PDF 좌표 1pt 가 몇 화소인지(상자를 화소로 바꿀 때 쓴다).
//
// PDF.js 는 Playwright 없이 헤드리스 Chrome 으로 돌린다:
//   1) node 로 127.0.0.1 의 빈 포트에 임시 HTTP 서버를 연다(pdfjs-dist, 그리기 페이지, 대상 PDF 를 내준다).
//   2) Chrome 을 --headless 로 띄워 그리기 페이지를 연다. 페이지는 할 일 목록(/jobs)을 받아 차례로 그리고
//      화소를 회색조로 바꿔 POST /result/<번호> 로 서버에 돌려보낸다.
//   3) 모든 결과가 오면 Chrome 을 끄고(남은 프로세스가 없는지 확인) 서버를 닫고 임시 프로필을 지운다.
// --dump-dom 을 쓰지 않은 이유: 그리기가 비동기라 DOM 을 내보내는 시점과 그리기 완료 시점을 맞출 수단을
// 확인하지 못했다. POST 로 받으면 완료 시점이 분명하다.
import { createServer } from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';
import { OUT_DIR, ROOT } from './targets.mjs';
import { renderPage, readPpm, quickLookImage } from './render.mjs';

const CHROME = process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const NODE_MODULES = join(ROOT, 'spike/node_modules');
const TMP = join(OUT_DIR, 'render-tmp');

// 그리기 페이지. 옵션 이름(cMapUrl, standardFontDataUrl, wasmUrl, password, disableFontFace)과
// render({canvas, viewport}), 로딩 작업의 destroy() 는 pdfjs-dist 6.5.438 의 types/src/display/api.d.ts 로 확인했다.
const PAGE = `<!doctype html><meta charset="utf-8"><title>pdfjs-render</title>
<script type="module">
import * as pdfjs from '/node_modules/pdfjs-dist/build/pdf.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.mjs';
const post = (path, body) => fetch(path, { method: 'POST', body });
try {
  await post('/meta', JSON.stringify({ userAgent: navigator.userAgent, pdfjsVersion: pdfjs.version, devicePixelRatio }));
  const jobs = await (await fetch('/jobs')).json();
  for (const job of jobs) {
    console.log('PDFJS-JOB ' + job.i + ' BEGIN');
    try {
      const options = {
        verbosity: pdfjs.VerbosityLevel.WARNINGS, // 경고를 콘솔로 받아 결과에 싣는다(기본값과 같음, 명시)
        url: '/pdf/' + job.i,
        cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
        standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
        wasmUrl: '/node_modules/pdfjs-dist/wasm/',
        disableFontFace: job.disableFontFace,
      };
      if (job.password) options.password = job.password;
      const task = pdfjs.getDocument(options);
      const doc = await task.promise;
      const page = await doc.getPage(1);
      const viewport = page.getViewport({ scale: job.dpi / 72 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const [cx, cy, cw, ch] = job.clip ?? [0, 0, canvas.width, canvas.height];
      const d = canvas.getContext('2d').getImageData(cx, cy, cw, ch).data;
      const gray = new Uint8Array(cw * ch);
      for (let i = 0, p = 0; i < d.length; i += 4, p++) {
        const a = d[i + 3] / 255;
        const c = (k) => d[i + k] * a + 255 * (1 - a); // 흰 바탕에 알파 합성
        gray[p] = Math.round((c(0) + c(1) + c(2)) / 3);
      }
      await task.destroy();
      console.log('PDFJS-JOB ' + job.i + ' END');
      canvas.width = canvas.height = 0; // 큰 캔버스 메모리를 바로 놓는다
      await post('/result/' + job.i + '?w=' + cw + '&h=' + ch, gray);
    } catch (e) {
      await post('/error/' + job.i, String(e && e.stack || e));
    }
  }
} catch (e) {
  await post('/error/all', String(e && e.stack || e));
}
</script>`;

const TYPES = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };

// 그리기 페이지와 대상 PDF 를 내주고, 페이지가 보낸 결과·오류를 받는 요청 처리기.
function jobHandler(jobs, { onMeta, onResult, onError }) {
  const send = (res, type, body) => { res.writeHead(200, { 'content-type': type }); res.end(body); };
  return (req, res) => {
    const url = new URL(req.url, 'http://x');
    const body = [];
    req.on('data', (c) => body.push(c));
    req.on('end', () => {
      try {
        const buf = Buffer.concat(body);
        const path = url.pathname;
        if (req.method === 'GET' && path === '/render.html') return send(res, 'text/html; charset=utf-8', PAGE);
        if (path === '/favicon.ico') { res.writeHead(204); return res.end(); } // 콘솔에 404 가 찍히지 않게
        if (req.method === 'GET' && path === '/jobs') {
          return send(res, 'application/json', JSON.stringify(jobs.map((j, i) => ({ i, dpi: j.dpi, disableFontFace: j.disableFontFace ?? false, password: j.password ?? null, clip: j.clipPt ? clipRectPx(j.clipPt, j.dpi / 72, pageSizePt(j.pdfPath)) : null }))));
        }
        if (req.method === 'GET' && path.startsWith('/pdf/')) return send(res, 'application/pdf', readFileSync(jobs[Number(path.slice(5))].pdfPath));
        if (req.method === 'GET' && path.startsWith('/node_modules/')) {
          const p = normalize(join(NODE_MODULES, decodeURIComponent(path.slice('/node_modules/'.length))));
          if (!p.startsWith(NODE_MODULES) || !existsSync(p)) { res.writeHead(404); return res.end(); }
          return send(res, TYPES[extname(p)] ?? 'application/octet-stream', readFileSync(p));
        }
        if (req.method === 'POST' && path === '/meta') { res.end(); return onMeta(JSON.parse(buf.toString('utf8'))); }
        if (req.method === 'POST' && path.startsWith('/result/')) {
          const width = Number(url.searchParams.get('w')), height = Number(url.searchParams.get('h'));
          if (buf.length !== width * height) throw new Error(`결과 크기 불일치 ${buf.length} != ${width}x${height}`);
          res.end();
          return onResult(Number(path.slice(8)), width, height, new Uint8Array(buf));
        }
        if (req.method === 'POST' && path.startsWith('/error/')) { res.end(); return onError(new Error(`PDF.js 그리기 실패(${path.slice(7)}): ${buf.toString('utf8')}`)); }
        res.writeHead(404); res.end();
      } catch (e) { res.writeHead(500); res.end(); onError(e); }
    });
  };
}

// 임시 프로필로 헤드리스 Chrome 을 띄운다. 플래그: --headless 는 developer.chrome.com/docs/chromium/headless 에서 확인.
// --user-data-dir 은 make-fixtures.mjs 가 이미 쓰는 것으로, 사용자의 Chrome 세션과 섞이지 않게 한다(항상 임시 프로필).
// --enable-logging=stderr --v=0: 페이지와 워커의 콘솔 출력이 stderr 에 "INFO:CONSOLE..." 줄로 나온다(이 PC 에서 실행해 확인,
// 공식 문서로는 확인하지 못함). PDF.js 경고는 워커에서도 나오므로 이 방법으로 모은다.
export function startChrome(url, profile) {
  rmSync(profile, { recursive: true, force: true });
  mkdirSync(profile, { recursive: true });
  const chrome = spawn(CHROME, ['--headless', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--enable-logging=stderr', '--v=0', url], { stdio: ['ignore', 'ignore', 'pipe'] });
  chrome.stderrText = '';
  chrome.stderr.on('data', (c) => { chrome.stderrText += c; });
  chrome.exited = new Promise((res) => chrome.on('exit', res));
  chrome.stderrClosed = new Promise((res) => chrome.stderr.on('close', res));
  return chrome;
}

// Chrome 을 끄고, 같은 프로필을 쓰는 프로세스가 남지 않았는지 확인한 뒤 프로필을 지운다.
export async function stopChrome(chrome, profile) {
  try {
    if (chrome.exitCode === null && chrome.signalCode === null) {
      chrome.kill('SIGTERM');
      const t = setTimeout(() => chrome.kill('SIGKILL'), 5000);
      await chrome.exited;
      clearTimeout(t);
    }
    await chrome.stderrClosed; // 콘솔 줄을 끝까지 받는다
  } finally {
    let left = '';
    try { left = execFileSync('pgrep', ['-f', profile], { encoding: 'utf8' }).trim(); } catch { left = ''; }
    if (left) { try { execFileSync('pkill', ['-9', '-f', profile]); } catch { /* 이미 끝남 */ } }
    rmSync(profile, { recursive: true, force: true });
    if (left) throw new Error(`Chrome 프로세스가 남아 강제로 끔: ${left}`);
  }
}

// stderr 의 콘솔 줄을 작업별로 나눈다. "PDFJS-JOB i BEGIN" ~ 다음 BEGIN 사이의 다른 콘솔 메시지는 작업 i 의 경고.
// 첫 BEGIN 앞의 메시지는 모든 작업에 붙인다(어느 작업 것인지 모르므로 엄격하게).
export function splitConsole(stderrText, n) {
  const perJob = Array.from({ length: n }, () => []);
  const before = [];
  let cur = null;
  for (const line of stderrText.split('\n')) {
    const m = /:CONSOLE[^\]]*\] "(.*)", source: /.exec(line);
    if (!m) continue;
    const mk = /^PDFJS-JOB (\d+) (BEGIN|END)$/.exec(m[1]);
    if (mk) { if (mk[2] === 'BEGIN') cur = Number(mk[1]); continue; }
    (cur === null ? before : perJob[cur]).push(m[1]);
  }
  return perJob.map((w) => [...before, ...w]);
}

// jobs: [{ pdfPath, dpi, disableFontFace = false, password }] → 같은 순서의 그림 배열. 그림마다 warnings(콘솔 메시지) 포함.
// 마지막 실행의 브라우저 정보는 lastPdfjsMeta 에 남는다.
export let lastPdfjsMeta = null;
export async function renderPdfjsMany(jobs, { timeoutMs = 60000 + 5000 * jobs.length } = {}) {
  const results = new Array(jobs.length);
  let pending = jobs.length;
  let done, fail;
  const finished = new Promise((res, rej) => { done = res; fail = rej; });
  const server = createServer(jobHandler(jobs, {
    onMeta: (m) => { lastPdfjsMeta = m; },
    onResult: (i, width, height, gray) => {
      if (!results[i]) pending--;
      const c = jobs[i].clipPt ? clipRectPx(jobs[i].clipPt, jobs[i].dpi / 72, pageSizePt(jobs[i].pdfPath)) : [0, 0];
      results[i] = { width, height, gray, pxPerPt: jobs[i].dpi / 72, engine: 'pdfjs', offsetX: c[0], offsetY: c[1] };
      if (pending === 0) done();
    },
    onError: (e) => fail(e),
  }));
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const profile = join(OUT_DIR, `chrome-profile-pdfjs-${process.pid}`);
  const chrome = startChrome(`http://127.0.0.1:${server.address().port}/render.html`, profile);
  // Ctrl+C 로 끊겨도 Chrome·프로필을 정리한다.
  const onSigint = () => { try { chrome.kill('SIGKILL'); } catch { /* 무시 */ } rmSync(profile, { recursive: true, force: true }); process.exit(130); };
  process.once('SIGINT', onSigint);
  chrome.exited.then((code) => fail(new Error(`Chrome 이 먼저 끝남(코드 ${code}): ${chrome.stderrText.slice(-2000)}`)));
  const timer = setTimeout(() => fail(new Error(`PDF.js 그리기 시간 초과 ${timeoutMs}ms, 남은 ${pending}개`)), timeoutMs);
  try {
    await finished;
  } finally {
    clearTimeout(timer);
    process.removeListener('SIGINT', onSigint);
    try {
      await stopChrome(chrome, profile);
    } finally {
      server.closeAllConnections?.();
      await new Promise((res) => server.close(res));
    }
  }
  const warnings = splitConsole(chrome.stderrText, jobs.length);
  results.forEach((r, i) => { r.warnings = warnings[i]; });
  return results;
}

export async function renderPdfjs(pdfPath, { dpi, disableFontFace = false, password } = {}) {
  if (!dpi) throw new Error('dpi 필요');
  return (await renderPdfjsMany([{ pdfPath, dpi, disableFontFace, password }]))[0];
}

const rgbToGray = ({ w, h, data }) => {
  const gray = new Uint8Array(w * h);
  for (let p = 0, i = 0; p < gray.length; p++, i += 3) gray[p] = Math.round((data[i] + data[i + 1] + data[i + 2]) / 3);
  return gray;
};
let seq = 0;
const tmpTag = () => `${process.pid}-${seq++}`;

export function renderPoppler(pdfPath, { dpi, password, clipPt } = {}) {
  if (!dpi) throw new Error('dpi 필요');
  const prefix = join(TMP, `poppler-${tmpTag()}`);
  // 잘라 그리기는 pdftoppm -x -y -W -H(화소)로 한다.
  const clip = clipPt ? clipRectPx(clipPt, dpi / 72, pageSizePt(pdfPath)) : null;
  // rendererWarnings: pdftoppm stderr 줄(예: Chrome Type 3 의 "Bad bounding box in Type 3 glyph"). ERROR 로 만들지 않고
  // judgeSpan 이 'renderer-warning' 한계로 표시한다(수정 3차). warnings(PDF.js 경고, ERROR 대상)와 따로 둔다.
  let rendererWarnings = [];
  const ppm = renderPage(pdfPath, 1, prefix, { dpi, password, crop: clip, onStderr: (lines) => { rendererWarnings = lines; } });
  const img = readPpm(ppm);
  rmSync(ppm, { force: true });
  return { width: img.w, height: img.h, gray: rgbToGray(img), pxPerPt: dpi / 72, engine: 'poppler', warnings: [], rendererWarnings, offsetX: clip?.[0] ?? 0, offsetY: clip?.[1] ?? 0 };
}

// 잘라 그리기(수정 2차): clipPt = [x0, top, x1, bottom] (pt, 쪽 왼쪽 위 기준, 아래로 +). 화소 사각형 [x, y, w, h] 로
// 바꾼다(바깥쪽으로 반올림, 쪽 그림 안으로 자름). 그림의 offsetX/offsetY 가 쪽 전체 그림에서의 위치다.
export function clipRectPx(clipPt, pxPerPt, page) {
  const W = Math.round(page.width * pxPerPt), H = Math.round(page.height * pxPerPt);
  const x = Math.max(0, Math.floor(clipPt[0] * pxPerPt)), y = Math.max(0, Math.floor(clipPt[1] * pxPerPt));
  const x1 = Math.min(W, Math.ceil(clipPt[2] * pxPerPt)), y1 = Math.min(H, Math.ceil(clipPt[3] * pxPerPt));
  return [x, y, x1 - x, y1 - y];
}
function cropGray(gray, width, [x, y, w, h]) {
  const out = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) out.set(gray.subarray((y + j) * width + x, (y + j) * width + x + w), j * w);
  return out;
}

// PDF 쪽 1의 크기(pt). pdfinfo 의 "Page size: W x H pts".
export function pageSizePt(pdfPath) {
  const out = execFileSync('pdfinfo', ['-f', '1', '-l', '1', pdfPath], { encoding: 'utf8' });
  const m = /Page\s+1 size:\s+([\d.]+) x ([\d.]+) pts/.exec(out) ?? /Page size:\s+([\d.]+) x ([\d.]+) pts/.exec(out);
  if (!m) throw new Error(`쪽 크기를 읽지 못함: ${pdfPath}`);
  return { width: Number(m[1]), height: Number(m[2]) };
}

// macOS Quick Look 은 긴 변 화소 수(size, qlmanage -s)만 고를 수 있다. pxPerPt 는 그림 높이 ÷ 쪽 높이.
export function renderMac(pdfPath, { size = 1600, clipPt } = {}) {
  const tag = `ql-${tmpTag()}`;
  const { png, img } = quickLookImage(pdfPath, { pngDir: TMP, workDir: TMP, tag, size });
  for (const f of [png, join(TMP, `${tag}.pdf`), join(TMP, `${tag}.bmp`)]) rmSync(f, { force: true });
  const page = pageSizePt(pdfPath);
  const pxPerPt = img.h / page.height;
  const wantW = page.width * pxPerPt;
  if (Math.abs(wantW - img.w) > 1.5) throw new Error(`Quick Look 그림의 가로세로 비율이 쪽과 다름: ${img.w}x${img.h}, 쪽 ${page.width}x${page.height}`);
  const full = { width: img.w, height: img.h, gray: rgbToGray(img), pxPerPt, engine: 'mac', warnings: [], offsetX: 0, offsetY: 0 };
  if (!clipPt) return full;
  // Quick Look 은 잘라 그릴 수 없어 그린 뒤 자른다. 화소 배율은 그림 높이 ÷ 쪽 높이라 쪽 크기를 그 배율에 맞춰 넘긴다.
  const c = clipRectPx(clipPt, pxPerPt, { width: img.w / pxPerPt, height: img.h / pxPerPt });
  return { ...full, width: c[2], height: c[3], gray: cropGray(full.gray, img.w, c), offsetX: c[0], offsetY: c[1] };
}
