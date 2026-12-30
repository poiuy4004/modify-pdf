// 사전 검증 공용 도구: poppler·macOS 엔진 호출, 그림 비교, 결과 폴더, 표본 목록.
// poppler 그리기·화소 비교는 scripts/verify 의 것을 그대로 가져다 쓴다(읽기만, 고치지 않는다).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { popplerRender } from "../../../scripts/verify/poppler.mjs";
import { diffPixels, inkPixels } from "../../../scripts/verify/raster.mjs";

export const SPIKE = resolve(import.meta.dirname, "../..");
export const ROOT = resolve(SPIKE, "..");
export const OUT = join(SPIKE, "out/exp2");
export const MAC_BIN = join(OUT, "bin/mac-render");
export { diffPixels, inkPixels, popplerRender };

/** 저장소 기준 상대 경로(보고서에 절대 경로를 쓰지 않으려고) */
export const rel = (p) => p.startsWith(ROOT + "/") ? p.slice(ROOT.length + 1) : p;

export function outDir(...parts) {
  const d = join(OUT, ...parts);
  mkdirSync(d, { recursive: true });
  return d;
}

export const message = (e) => (e instanceof Error ? e.message : String(e));

function run(tool, args, timeout = 120_000) {
  const r = spawnSync(tool, args, { encoding: "utf8", timeout, maxBuffer: 1 << 28 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${tool} 실패(${r.status ?? r.signal}): ${(r.stderr ?? "").trim().slice(0, 300)}`);
  return r.stdout;
}
const pw = (password) => (password ? ["-upw", password] : []);

export function pdfinfoPages(path, password) {
  const m = /Pages:\s+(\d+)/.exec(run("pdfinfo", [...pw(password), path]));
  return m ? Number(m[1]) : NaN;
}

/** 쪽마다 { w, h, rot } (poppler 가 읽은 값, 1..last) */
export function pdfinfoBoxes(path, last, password) {
  const t = run("pdfinfo", [...pw(password), "-f", "1", "-l", String(last), path]);
  const out = [];
  for (const m of t.matchAll(/Page\s+(\d+) size:\s+([\d.]+) x ([\d.]+)/g)) out[Number(m[1]) - 1] = { w: Number(m[2]), h: Number(m[3]) };
  for (const m of t.matchAll(/Page\s+(\d+) rot:\s+(\d+)/g)) if (out[Number(m[1]) - 1]) out[Number(m[1]) - 1].rot = Number(m[2]);
  return out;
}

export function pdftotext(path, { first, last, password } = {}) {
  const range = first ? ["-f", String(first), "-l", String(last ?? first)] : [];
  return run("pdftotext", [...pw(password), ...range, path, "-"]);
}

/** 쪽 글자를 비교용으로 고른다(공백 정규화) */
export const normText = (s) => s.replace(/\s+/g, " ").trim();

/** macOS 엔진: { cgPages, kitPages, texts, images:[{page,width,height,file}] } */
export function macRender(path, maxPages, dir, password, kit = false) {
  if (dir) mkdirSync(dir, { recursive: true });
  const r = spawnSync(MAC_BIN, [path, password ?? "-", dir ?? "-", String(maxPages), ...(kit ? ["kit"] : [])], { encoding: "utf8", timeout: 180_000, maxBuffer: 1 << 28 });
  if (r.error) return { error: message(r.error) };
  if (r.status !== 0) return { error: `mac-render 실패(${r.status ?? r.signal}): ${(r.stderr ?? "").slice(0, 300)}` };
  try { return JSON.parse(r.stdout.trim().split("\n").pop()); } catch (e) { return { error: `JSON 아님: ${r.stdout.slice(0, 200)}` }; }
}

export function readGray(img) {
  return { width: img.width, height: img.height, channels: 1, data: new Uint8Array(readFileSync(img.file)) };
}

/** 두 파일의 앞 n 쪽을 macOS 엔진으로 그려 비교한다(kit: PDFKit 으로 주석까지 그림). 결과: { pages:[{page,same,count}], error? } */
export function compareMac(a, b, n, dir, password, kit = false) {
  const ra = macRender(a, n, join(dir, "mac-a"), password, kit);
  const rb = macRender(b, n, join(dir, "mac-b"), password, kit);
  try {
    if (ra.error || rb.error) return { error: ra.error ?? rb.error, aPages: ra.cgPages, bPages: rb.cgPages };
    const pages = [];
    for (let i = 0; i < Math.min(ra.images.length, rb.images.length); i++) {
      const d = diffPixels(readGray(ra.images[i]), readGray(rb.images[i]));
      pages.push({ page: i + 1, same: d.same, count: d.count, sizeMismatch: d.sizeMismatch });
    }
    return { aPages: ra.cgPages, bPages: rb.cgPages, kitPagesB: rb.kitPages, pages };
  } finally {
    rmSync(join(dir, "mac-a"), { recursive: true, force: true });
    rmSync(join(dir, "mac-b"), { recursive: true, force: true });
  }
}

/** 두 파일의 쪽 목록(1부터)을 poppler 로 그려 비교한다. pairs: [[aPage, bPage], …] */
export function comparePoppler(a, b, pairs, dir, password) {
  const out = [];
  for (const [pa, pb] of pairs) {
    try {
      const ia = popplerRender(a, pa, join(dir, "pa"), password);
      const ib = popplerRender(b, pb, join(dir, "pb"), password);
      const d = diffPixels(ia, ib);
      out.push({ a: pa, b: pb, same: d.same, count: d.count, sizeMismatch: d.sizeMismatch, ink: inkPixels(ia) });
    } catch (e) {
      out.push({ a: pa, b: pb, same: false, error: message(e) });
    }
  }
  return out;
}

/** 표본: fixture(spike/fixtures/pdf) + samples/public. 이름 순. 암호가 필요한 것은 password 를 싣는다 */
export function allTargets() {
  const fx = readdirSync(join(SPIKE, "fixtures/pdf")).filter((f) => f.endsWith(".pdf")).sort()
    .map((f) => ({ name: `fixture/${f}`, path: join(SPIKE, "fixtures/pdf", f), password: f === "ko-nanumgothic-open.pdf" ? "test1234" : f === "ko-nanumgothic-restricted.pdf" ? "" : undefined }));
  // restricted 는 빈 열기 암호 + 편집 제한 — pdf-lib 는 password "" 를 줘야 연다(src/engine/open.ts 와 같은 처리)
  const pub = readdirSync(join(ROOT, "samples/public")).filter((f) => f.endsWith(".pdf")).sort()
    .map((f) => ({ name: `public/${f}`, path: join(ROOT, "samples/public", f) }));
  return [...fx, ...pub];
}

export function writeJson(path, v) {
  writeFileSync(path, JSON.stringify(v, (k, x) => (x instanceof Uint8Array ? `<${x.length} bytes>` : x), 2));
}

export const exists = existsSync;
