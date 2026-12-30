// 5단계 B2 과제 11(계획 D25 — 검증의 독립): 그림 표본을 엔진의 풀개와 따로 얻는다.
// - poppler pdfimages: 쪽의 그림 그리기 목록(-list — 그리기 차례, 꼴·색·성분·깊이·형식·객체 번호, 폼 안 포함)과 풀린 표본(PPM/PGM/PBM — 무손실 원본의 칸 밖 대조,
//   손실 원본은 poppler 차 기록). 인라인 그림의 다시 쓴 AHx 도 poppler 가 따로 푼다(검증기가 AHx 를 손으로 풀지 않는다 — 과제 11 보고에 적음).
// - PDF.js 그리기 길: page.objs 의 그림 자료(pdfjs-image-paints.mjs paintData)를 RGBA(마스크는 한 채널 0/255)로 펴 손실 원본의 칸 밖을 견준다(개정 1 I15).
// 칸 단언의 셈(cellStats)은 두 길이 같이 쓴다.
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { LOSSY_LOCAL_DIFF } from "./decode-verdict.mjs";

const TIMEOUT_MS = 60_000;
/** 쪽 하나에서 표본까지 뽑는 그리기 수 상한(넘으면 목록만 — 파일을 수천 개 쓰지 않는다) */
export const MAX_EXTRACT_ROWS = 400;

/** PNM(P4·P5·P6, 최댓값 255 또는 65535 — 16비트는 위 바이트만, 스펙 9.1 B2 ③) → { width, height, channels(1|3), data }. P4 는 1(검정) → 0, 0 → 255 */
export function readPnm(bytes) {
  let pos = 0;
  const token = () => {
    for (;;) {
      if (bytes[pos] === 0x23) while (pos < bytes.length && bytes[pos] !== 0x0a) pos++;
      else if (pos < bytes.length && bytes[pos] <= 0x20) pos++;
      else break;
    }
    const start = pos;
    while (pos < bytes.length && bytes[pos] > 0x20) pos++;
    return String.fromCharCode(...bytes.subarray(start, pos));
  };
  const magic = token(), width = Number(token()), height = Number(token());
  if (magic === "P4") {
    pos++;
    const stride = (width + 7) >> 3, data = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * width + x] = (bytes[pos + y * stride + (x >> 3)] >> (7 - (x & 7))) & 1 ? 0 : 255;
    return { width, height, channels: 1, data };
  }
  if (magic !== "P5" && magic !== "P6") throw new Error(`PNM 형식이 아님: ${magic}`);
  const maxval = Number(token());
  if (maxval !== 255 && maxval !== 65535) throw new Error(`최댓값이 255·65535 가 아님: ${maxval}`);
  pos++;
  const channels = magic === "P5" ? 1 : 3, size = width * height * channels, bps = maxval === 255 ? 1 : 2;
  if (bytes.length - pos < size * bps) throw new Error(`화소 자료가 모자람: ${bytes.length - pos} < ${size * bps}`);
  if (bps === 1) return { width, height, channels, data: bytes.subarray(pos, pos + size) };
  const data = new Uint8Array(size);
  for (let i = 0; i < size; i++) data[i] = bytes[pos + i * 2];
  return { width, height, channels, data };
}

const pw = (password) => (password ? ["-upw", password] : []);

/** pdfimages -list 의 쪽(1부터 — null 이면 문서 전체) 줄들: { page, num, type, width, height, color, comp, bpc, enc, ref("N G" 또는 null = 인라인) }. 실패하면 null */
export function popplerImageList(path, pageNo, password) {
  const range = pageNo === null ? [] : ["-f", String(pageNo), "-l", String(pageNo)];
  const r = spawnSync("pdfimages", [...pw(password), "-list", ...range, path], { encoding: "utf8", timeout: TIMEOUT_MS * 3, maxBuffer: 1 << 28 });
  if (r.error || r.status !== 0) return null;
  const rows = [];
  for (const line of r.stdout.split("\n").slice(2)) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(?:(\d+)\s+(\d+)|\[inline\])/u.exec(line);
    if (m === null) continue;
    rows.push({ page: Number(m[1]), num: Number(m[2]), type: m[3], width: Number(m[4]), height: Number(m[5]), color: m[6], comp: Number(m[7]), bpc: Number(m[8]), enc: m[9], ref: m[11] === undefined ? null : `${m[11]} ${m[12]}` });
  }
  return rows;
}

/** pdfimages 로 쪽(1부터)의 그림 표본을 dir 에 뽑아 num → 파일 경로. 실패하면 null */
export function popplerImageFiles(path, pageNo, password, dir) {
  const r = spawnSync("pdfimages", [...pw(password), "-f", String(pageNo), "-l", String(pageNo), path, join(dir, "i")], { encoding: "utf8", timeout: TIMEOUT_MS * 3 });
  if (r.error || r.status !== 0) return null;
  const out = new Map();
  for (const f of readdirSync(dir)) {
    const m = /^i-(\d+)\.p[bgp]m$/u.exec(f);
    if (m) out.set(Number(m[1]), join(dir, f));
  }
  return out;
}

/** pdfimages 파일 하나를 읽는다(없거나 읽지 못하면 null) */
export function readImageFile(file) {
  if (file === undefined) return null;
  try { return readPnm(new Uint8Array(readFileSync(file))); } catch { return null; }
}

/**
 * PDF.js 그리기들과 pdfimages 줄을 그리기 차례로 짝짓는다: 줄 가운데 smask·mask 는 바로 앞 그림 줄에 붙이고(smask·mask 줄), 그림 줄(image·stencil)을
 * 차례대로 훑어 크기가 같은 첫 줄을 그 그리기에 준다(PDF.js 가 내지 않는 그리기 — 넓이 없는 그림 등 — 은 건너뛴다). 돌려주는 것: 그리기마다 row(또는 null)
 */
export function alignRows(paints, rows) {
  const draws = [];
  for (const r of rows ?? []) {
    if ((r.type === "smask" || r.type === "mask") && draws.length > 0) draws.at(-1)[r.type] = r;
    else if (r.type !== "smask" && r.type !== "mask") draws.push({ ...r, smask: null, mask: null });
  }
  let at = 0;
  return paints.map((p) => {
    for (let j = at; j < draws.length; j++) {
      if (draws[j].width === p.width && draws[j].height === p.height) {
        at = j + 1;
        return draws[j];
      }
    }
    return null;
  });
}

/**
 * PDF.js 그림 자료 → { width, height, channels, data }: 마스크(kind 없음)는 한 채널 0/255(비트 1 → 255), 1비트 회색은 0/255, RGB·RGBA 는 RGB 세 채널
 * (알파 — SMask 를 PDF.js 가 그림 크기로 늘려 넣은 것 — 는 보지 않는다. SMask 는 pdfimages 로 따로 본다)
 */
export function pdfjsPixels(img, isMask) {
  if (img === null || img.data == null) return null;
  const { width, height } = img, n = width * height, src = img.data;
  if (isMask || img.kind === 1) {
    const stride = (width + 7) >> 3, data = new Uint8Array(n);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * width + x] = (src[y * stride + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
    return { width, height, channels: 1, data };
  }
  if (img.kind === 2) return { width, height, channels: 3, data: Uint8Array.from(src.subarray(0, n * 3)) };
  const data = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) { data[i * 3] = src[i * 4]; data[i * 3 + 1] = src[i * 4 + 1]; data[i * 3 + 2] = src[i * 4 + 2]; }
  return { width, height, channels: 3, data };
}

const inCells = (cells, x, y) => cells.some((c) => x >= c.c0 && x <= c.c1 && y >= c.r0 && y <= c.r1);

/**
 * 칸 단언의 셈: 결과(result)의 칸 안 화소 값 가짓수(insideValues — 2 이상이면 2 에서 멈춤, 칸이 그림 안에 없으면 0)와 칸 밖의 원본(orig)과의 차
 * — count(다른 화소), max(성분 차 최대), mean(성분 차 평균 — 칸 밖 모든 성분 값), over(성분 차 > LOSSY_LOCAL_DIFF 인 화소)·overRatio. 크기·채널이 다르면 sizeMismatch.
 * 칸 안은 "한 값인가"만 보고 그 값이 엔진의 채움 값(계획 D5·D8)인지는 보지 않는다(과제 12 앞 고침 1 검토 M4 — 이번에는 고치지 않음). 까닭: 견주는 표본은
 * pdfimages 의 PNM(갈래마다 /Decode·스텐실 극성·색 변환을 poppler 가 저마다 적용)과 PDF.js RGBA(색 공간을 RGB 로 바꿈)라, 그 공간의 채움 값을 셈하려면
 * 갈래(회색·RGB·CMYK·Lab·Indexed·Separation·DeviceN·스텐실)마다 /Decode 와 색 변환을 다시 구현해야 한다 — 엔진 D5 를 옮겨 적는 것이 되어 독립 검사가 아니다.
 * 남는 사각: 원래 칸이 이미 한 색인 그림을 엔진이 다시 쓰지 않고 두면(또는 다른 한 값으로 채우면) ③ 이 PASS 한다(stage5-notes 로 넘김 — 과제 12)
 */
export function cellStats(orig, result, cells) {
  if (orig === null || result === null) return null;
  if (orig.width !== result.width || orig.height !== result.height || orig.channels !== result.channels) return { sizeMismatch: true, insideValues: -1, outside: null };
  const { width, channels } = result;
  let first = -1, insideValues = 0, count = 0, max = 0, sum = 0, comps = 0, over = 0, pixels = 0;
  const same = (i, j) => { for (let k = 0; k < channels; k++) if (result.data[i + k] !== result.data[j + k]) return false; return true; };
  for (let i = 0, px = 0; i < result.data.length; i += channels, px++) {
    const x = px % width, y = (px - x) / width;
    if (inCells(cells, x, y)) {
      if (first < 0) { first = i; insideValues = 1; } else if (insideValues === 1 && !same(i, first)) insideValues = 2;
      continue;
    }
    let worst = 0;
    for (let k = 0; k < channels; k++) { const d = Math.abs(orig.data[i + k] - result.data[i + k]); sum += d; worst = Math.max(worst, d); }
    comps += channels;
    pixels++;
    if (worst > 0) count++;
    if (worst > LOSSY_LOCAL_DIFF) over++;
    max = Math.max(max, worst);
  }
  return { sizeMismatch: false, insideValues, outside: { count, max, mean: comps === 0 ? 0 : sum / comps, over, overRatio: pixels === 0 ? 0 : over / pixels, pixels } };
}
