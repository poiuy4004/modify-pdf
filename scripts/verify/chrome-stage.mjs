// PDF.js 비교 단계: 127.0.0.1 의 빈 포트에 작은 HTTP 서버를 열고, 문서마다 임시 프로필의 헤드리스 Chrome 을
// 새로 띄워 비교 페이지를 연 뒤 결과를 받으면 Chrome 을 끄고 프로필을 지운다(문서마다 메모리를 돌려준다).
// 띄우는 방법(--headless, --user-data-dir 임시 프로필)은 spike/lib/pdfjs-render.mjs 를 따랐다.
// puppeteer·playwright 를 들이지 않으려고 페이지가 결과를 POST 로 돌려주는 방식을 쓴다.
// --disable-gpu: GPU 로 그리는 캔버스는 같은 파일을 두 번 그려도 화소가 자주 달랐다(2026-12-06 이 PC, 원본을 원본과 비교:
// 표본 10개 중 7개 문서에서 6~4,243화소). GPU 를 끈 소프트웨어 그리기에서는 훨씬 드물지만 흔들림이 남는다(원본 대 원본
// 58개 묶음에서 실행마다 0~1개 문서, 안티에일리어싱 가장자리 ±1) — 그 처리는 retry.mjs. 비교 기준(화소 하나)은 그대로다.
// 그래서 이 검증은 소프트웨어 그리기 경로 기준이고, 사용자 화면의 GPU 경로는 이 스크립트로 확인하지 않는다.
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { COMPARE_PAGE } from "./compare-page.mjs";
import { watchRss } from "./proc.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const PDFJS_ROOT = join(ROOT, "node_modules/pdfjs-dist");
const PDFJS_FOLDERS = ["build", "cmaps", "standard_fonts", "wasm", "iccs"];
const TYPES = { ".mjs": "text/javascript", ".js": "text/javascript", ".wasm": "application/wasm", ".json": "application/json" };

/** node_modules/pdfjs-dist 안의 허용된 폴더만 내준다(경로 벗어나기 막음) */
function pdfjsFile(rel) {
  const p = normalize(join(PDFJS_ROOT, rel));
  const inside = PDFJS_FOLDERS.some((f) => p.startsWith(join(PDFJS_ROOT, f) + "/"));
  return inside && existsSync(p) ? p : null;
}

function handler(jobs) {
  return (req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const send = (type, body) => { res.writeHead(200, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
      const path = new URL(req.url, "http://x").pathname;
      const [, kind, id, which] = path.split("/");
      const job = jobs.get(id);
      if (path === "/compare.html") return send("text/html; charset=utf-8", COMPARE_PAGE);
      if (path === "/verify/raster.mjs") return send("text/javascript", readFileSync(join(import.meta.dirname, "raster.mjs")));
      if (kind === "pdfjs-dist") {
        const file = pdfjsFile(decodeURIComponent(path.slice("/pdfjs-dist/".length)));
        if (file) return send(TYPES[extname(file)] ?? "application/octet-stream", readFileSync(file));
      }
      if (job && kind === "job") {
        const { password, maxPages, scale } = job;
        // pairs(편집 열 검증): 결과 쪽 ↔ 원본 파일(files 의 이름)의 쪽·절대 회전. passwords 는 원본 파일마다의 암호
        const pairs = job.pairs ?? null;
        const extra = pairs ? { pairs, passwords: job.passwords ?? {}, expectPages: job.expectPages, fileKeys: Object.keys(job.files ?? {}) } : {};
        return send("application/json", JSON.stringify({ password, maxPages, pages: job.pages ?? null, scale, selfCheck: job.selfCheck ?? null, ...extra }));
      }
      if (job && kind === "file" && (which === "a" || which === "b") && job[which]) return send("application/pdf", readFileSync(job[which]));
      if (job && kind === "file" && job.files && Object.hasOwn(job.files, which)) return send("application/pdf", readFileSync(job.files[which]));
      if (job && req.method === "POST" && (kind === "done" || kind === "fail")) {
        res.writeHead(204); res.end();
        const body = Buffer.concat(chunks).toString("utf8");
        return kind === "done" ? job.resolve(JSON.parse(body)) : job.resolve({ error: body });
      }
      res.writeHead(404); res.end();
    });
  };
}

export async function startCompareServer() {
  const jobs = new Map();
  const server = createServer(handler(jobs));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  if (port === 8081 || port === 8082) throw new Error(`쓰지 않기로 한 포트 ${port} 를 받음`);
  return { port, jobs, close: () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); } };
}

async function stopChrome(chrome, profile) {
  if (chrome.exitCode === null && chrome.signalCode === null) {
    chrome.kill("SIGTERM");
    const t = setTimeout(() => chrome.kill("SIGKILL"), 5000);
    await chrome.exited;
    clearTimeout(t);
  }
  // 같은 프로필을 쓰는 프로세스가 남았으면 끈다(임시 프로필 경로로만 찾는다 — 사용자의 Chrome 은 건드리지 않는다)
  try { execFileSync("pkill", ["-9", "-f", profile]); } catch { /* 남은 것 없음 */ }
  rmSync(profile, { recursive: true, force: true });
}

/**
 * a·b 를 PDF.js 로 비교한다(chrome: 실행 파일 경로). pages 를 주면 그 쪽만(다시 그리기), 아니면 1~maxPages 쪽.
 * 쪽 짝 비교(편집 열 검증): pairs([{ page, file, filePage, rotation }]) 와 files({ 이름: 경로 })·passwords·expectPages 를 주면
 * 결과 b 의 page 쪽(기본 회전)을 원본 files[file] 의 filePage 쪽을 절대 회전 rotation 으로 그린 것과 비교한다(화면과 같은 길).
 * selfCheck(그리는 횟수)를 주면 비교 대신 자체 대조(retry.mjs, compare-page.mjs) — 결과 pages 가 [{ page, self }].
 * 결과: { result, timedOut, rssExceeded, maxRss }
 */
export async function comparePdfjs(server, { chrome: chromePath, id, a, b, password, maxPages, pages, scale, timeoutMs, rssLimitBytes, pairs, files, passwords, expectPages, selfCheck }) {
  const profile = mkdtempSync(join(tmpdir(), "modifypdf-verify-chrome-"));
  let resolve;
  const done = new Promise((r) => { resolve = r; });
  server.jobs.set(id, { a, b, password, maxPages, pages, scale, pairs, files, passwords, expectPages, selfCheck, resolve });
  const url = `http://127.0.0.1:${server.port}/compare.html?job=${encodeURIComponent(id)}`;
  const chrome = spawn(chromePath, ["--headless", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-gpu", url], { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  chrome.stderr.on("data", (c) => { stderr = (stderr + c).slice(-2000); });
  chrome.exited = new Promise((r) => chrome.on("exit", r));
  let timedOut = false, rssExceeded = false;
  const watch = watchRss(chrome.pid, rssLimitBytes, () => { rssExceeded = true; resolve({ error: "메모리 상한 초과" }); });
  const timer = setTimeout(() => { timedOut = true; resolve({ error: "시간 제한 초과" }); }, timeoutMs);
  chrome.exited.then((code) => resolve({ error: `Chrome 이 먼저 끝남(${code}): ${stderr}` }));
  const result = await done;
  clearTimeout(timer);
  server.jobs.delete(id);
  const maxRss = await watch.stop();
  await stopChrome(chrome, profile);
  return { result, timedOut, rssExceeded, maxRss };
}
