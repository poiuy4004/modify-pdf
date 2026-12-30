// 3단계 사전 실험(과제 1) 공용 도구: 결과 폴더, 표본 목록, 그림(PDF.js·poppler 72dpi), 시간 재기.
// 앱 코드는 읽기만 한다(src/engine/*.ts 를 import 해 쓴다). 문서 하나 = 자식 프로세스 하나(exp2/lib/child.mjs).
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { diffPixels, inkPixels, readPpm } from "../../../scripts/verify/raster.mjs";

export { inChild, isChild, runChild } from "../../exp2/lib/child.mjs";
export { diffPixels, inkPixels };

export const SPIKE = resolve(import.meta.dirname, "../..");
export const ROOT = resolve(SPIKE, "..");
// 결과 폴더: 기본은 spike/out/exp3. 고정된 사본(작업 트리 사본)에서 돌릴 때 EXP3_OUT 으로 바꾼다
export const OUT = process.env.EXP3_OUT ?? join(SPIKE, "out/exp3");

export function outDir(...parts) {
  const d = join(OUT, ...parts);
  mkdirSync(d, { recursive: true });
  return d;
}

export const message = (e) => (e instanceof Error ? e.message : String(e));
export const round1 = (x) => Math.round(x * 10) / 10;

export function writeJson(path, v) {
  writeFileSync(path, JSON.stringify(v, (k, x) => (x instanceof Uint8Array ? `<${x.length} bytes>` : x), 2));
}

/** 암호: ko-nanumgothic-open 은 열기 암호 test1234, restricted 는 빈 열기 암호(편집 제한만) — exp2/lib/tools.mjs 와 같은 규칙 */
function fixturePassword(f) {
  if (f === "ko-nanumgothic-open.pdf") return "test1234";
  if (f === "ko-nanumgothic-restricted.pdf") return "";
  return undefined;
}

/** 표본 전체: fixture(spike/fixtures/pdf) + samples/public, 이름 순. 실행할 때 다시 센다 */
export function allTargets() {
  const fx = readdirSync(join(SPIKE, "fixtures/pdf")).filter((f) => f.endsWith(".pdf")).sort()
    .map((f) => ({ name: `fixture/${f}`, path: join(SPIKE, "fixtures/pdf", f), password: fixturePassword(f) }));
  const pub = readdirSync(join(ROOT, "samples/public")).filter((f) => f.endsWith(".pdf")).sort()
    .map((f) => ({ name: `public/${f}`, path: join(ROOT, "samples/public", f) }));
  return [...fx, ...pub];
}

export const readBytes = (path) => new Uint8Array(readFileSync(path));

/** 여러 번 잰 값의 가운데 값 */
export function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** 비동기 함수 한 번의 시간(ms)과 결과 */
export async function timed(fn) {
  const t = performance.now();
  const value = await fn();
  return { ms: round1(performance.now() - t), value };
}

// ---- poppler(72dpi). scripts/verify/poppler.mjs 는 100dpi 고정이라 같은 방식으로 해상도만 바꿔 부른다 ----
export const POPPLER_DPI = 72;

/**
 * 쪽 하나(1부터)를 72dpi(기본)로 그려 RGB 그림으로. 임시 PPM 은 읽은 뒤 지운다.
 * -cropbox: pdftoppm 은 기본으로 MediaBox 를 그린다 — PDF.js 처럼 보이는 영역(CropBox)을 그리게 해 화소 자리를 맞춘다
 */
export function popplerRender(path, pageNo, prefix, password, dpi = POPPLER_DPI) {
  const args = [...(password ? ["-upw", password] : []), "-cropbox", "-r", String(dpi), "-f", String(pageNo), "-l", String(pageNo), "-singlefile", path, prefix];
  const r = spawnSync("pdftoppm", args, { encoding: "utf8", timeout: 120_000, maxBuffer: 1 << 24 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`pdftoppm 실패(${r.status ?? r.signal}): ${(r.stderr ?? "").trim().slice(0, 300)}`);
  const file = `${prefix}.ppm`;
  try {
    return { ...readPpm(new Uint8Array(readFileSync(file))), stderr: (r.stderr ?? "").trim() };
  } finally {
    rmSync(file, { force: true });
  }
}

/** pdftotext 로 글을 뽑는다(쪽 범위 없음) */
export function pdftotext(path) {
  const r = spawnSync("pdftotext", ["-enc", "UTF-8", path, "-"], { encoding: "utf8", timeout: 120_000, maxBuffer: 1 << 26 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`pdftotext 실패(${r.status ?? r.signal}): ${(r.stderr ?? "").trim().slice(0, 300)}`);
  return { text: r.stdout, stderr: (r.stderr ?? "").trim() };
}
