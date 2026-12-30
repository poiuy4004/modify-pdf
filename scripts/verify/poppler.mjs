// poppler(pdfinfo·pdftoppm·pdftotext) 호출. 견주기용 그림은 PNG 가 아니라 PPM 으로 받아 디코더 없이 읽는다
// (pdftoppm 의 기본 출력이 PPM 이다 — -png 를 주지 않으면 P6). 해상도는 스펙·brief 의 -r 100.
// 5단계 D 과제 2: 쪽 글(pdftotext — popplerText), 사람 확인 장의 PNG(pdftoppm -png — popplerPng), 쪽 상자·회전(pdfinfo -box — popplerBoxInfo)도 낸다.
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { readPpm } from "./raster.mjs";

export const POPPLER_DPI = 100;
const TOOL_TIMEOUT_MS = 60_000;
const pw = (password) => (password ? ["-upw", password] : []);

function run(tool, args) {
  const r = spawnSync(tool, args, { encoding: "utf8", timeout: TOOL_TIMEOUT_MS, maxBuffer: 1 << 24 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${tool} 실패(${r.status ?? r.signal}): ${(r.stderr ?? "").trim().slice(0, 300)}`);
  return r.stdout;
}

/** poppler 가 읽은 쪽 수. 열지 못하면 던진다. */
export function popplerPageCount(path, password) {
  const m = /Pages:\s+(\d+)/.exec(run("pdfinfo", [...pw(password), path]));
  if (!m) throw new Error("pdfinfo 출력에 Pages 가 없음");
  return Number(m[1]);
}

/** 쪽 하나(1부터)를 그려 RGB 그림으로 돌려준다. 임시 PPM 은 읽은 뒤 지운다. */
export function popplerRender(path, pageNo, prefix, password) {
  run("pdftoppm", [...pw(password), "-r", String(POPPLER_DPI), "-f", String(pageNo), "-l", String(pageNo), "-singlefile", path, prefix]);
  const file = `${prefix}.ppm`;
  try {
    return readPpm(new Uint8Array(readFileSync(file)));
  } finally {
    rmSync(file, { force: true });
  }
}

/** 쪽 하나(1부터)의 글(pdftotext 기본 배치 — 빈 줄이 문단 사이, 5단계 D 과제 2). 실패하면 던진다 */
export function popplerText(path, pageNo, password) {
  return run("pdftotext", [...pw(password), "-f", String(pageNo), "-l", String(pageNo), "-enc", "UTF-8", path, "-"]);
}

/** 쪽 하나(1부터)를 PNG 파일 `${prefix}.png` 로 남긴다(사람 확인 장 — 5단계 D 과제 2). 실패하면 던진다 */
export function popplerPng(path, pageNo, prefix, password) {
  run("pdftoppm", [...pw(password), "-png", "-r", String(POPPLER_DPI), "-f", String(pageNo), "-l", String(pageNo), "-singlefile", path, prefix]);
  return `${prefix}.png`;
}

/** 쪽 하나(1부터)의 pdfinfo -box 출력(CropBox·rot 를 읽는 쪽은 paragraph-sheet.mjs parseBoxInfo). 실패하면 던진다 */
export function popplerBoxInfo(path, pageNo, password) {
  return run("pdfinfo", [...pw(password), "-f", String(pageNo), "-l", String(pageNo), "-box", path]);
}

/** 설치 여부 확인(없으면 원인이 분명한 문구로 던진다) */
export function requirePoppler() {
  for (const tool of ["pdfinfo", "pdftoppm"]) {
    const r = spawnSync(tool, ["-v"], { encoding: "utf8" });
    if (r.error?.code === "ENOENT") throw new Error(`poppler 의 ${tool} 가 필요합니다(macOS: brew install poppler).`);
  }
}
