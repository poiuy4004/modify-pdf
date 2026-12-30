// 사람 확인 장(스펙 8.4 의 1차 근거 — 계획 D30): 후보마다 그 쪽 그림(poppler PNG, POPPLER_DPI)에 후보 상자를 그린 SVG, 상자 좌표, 빈 결과 표.
// 결과 칸은 사람이 채운다 — 이 스크립트는 비워 두고, 엔진 일치 여부도 싣지 않는다(사람 판정이 기대에 끌리지 않게). 글은 싣지 않는다(GC20).
// 과제 2 고침 2(검토 I1): 상자를 화소로 바꿀 때 pdftoppm 과 같은 CropBox 원점·쪽 회전(pdfinfo -box)을 쓴다.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { POPPLER_DPI, popplerBoxInfo, popplerPng } from "./poppler.mjs";

/** pdfinfo -box 출력 → 그 쪽의 { crop: [x0, y0, x1, y1], rot }. 그 쪽 줄이 없으면 null */
export function parseBoxInfo(text, pageNo) {
  const at = (key) => new RegExp(`^Page\\s+${pageNo}\\s+${key}:\\s+(.+)$`, "m").exec(text)?.[1].trim().split(/\s+/).map(Number);
  const crop = at("CropBox"), rot = at("rot");
  return crop?.length === 4 && rot?.length === 1 ? { crop, rot: rot[0] } : null;
}

/**
 * PDF 사용자 공간 상자 [x0, y0, x1, y1] → 그림 화소 상자 { x, y, w, h }(왼쪽 위 원점). crop = 그린 영역(CropBox), rot = 쪽 회전(시계 방향, 90 의 배수),
 * s = 화소/pt. 회전 90 이면 그림의 왼쪽 위가 쪽 상자의 왼쪽 아래다(pdftoppm 이 /Rotate 를 적용해 그린다)
 */
export function pixelRect(box, crop, rot, s) {
  const W = crop[2] - crop[0], H = crop[3] - crop[1];
  const u0 = box[0] - crop[0], u1 = box[2] - crop[0], v0 = box[1] - crop[1], v1 = box[3] - crop[1];
  const r = ((rot % 360) + 360) % 360;
  const [x0, x1, y0, y1] = r === 90 ? [v0, v1, u0, u1] : r === 180 ? [W - u1, W - u0, v0, v1] : r === 270 ? [H - v1, H - v0, W - u1, W - u0] : [u0, u1, H - v1, H - v0];
  return { x: x0 * s, y: y0 * s, w: (x1 - x0) * s, h: (y1 - y0) * s };
}

/** PNG 머리(IHDR)의 너비·높이 */
const pngSize = (file) => { const b = readFileSync(file); return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }; };

/** 쪽 그림 NN.png 와 그 위에 후보 상자를 그린 NN.svg(그림은 상대 경로로 끼운다). 실패하면 던진다 */
function drawRow(c, images, id) {
  const png = popplerPng(c.path, c.page + 1, join(images, id));
  const info = parseBoxInfo(popplerBoxInfo(c.path, c.page + 1), c.page + 1);
  if (info === null) throw new Error("pdfinfo 에 쪽 상자가 없음");
  const { width, height } = pngSize(png), r = pixelRect(c.box, info.crop, info.rot, POPPLER_DPI / 72);
  const f = (v) => v.toFixed(1);
  writeFileSync(join(images, `${id}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    + `<image href="${id}.png" width="${width}" height="${height}"/>`
    + `<rect x="${f(r.x - 2)}" y="${f(r.y - 2)}" width="${f(r.w + 4)}" height="${f(r.h + 4)}" fill="none" stroke="#e00" stroke-width="2"/></svg>\n`);
  return info;
}

export function writeSheet({ dir, stem, picks }) {
  const images = join(dir, stem);
  mkdirSync(images, { recursive: true });
  const rows = picks.map((c, i) => {
    const id = String(i + 1).padStart(2, "0");
    let image = "(그리지 못함)", page = "";
    try { const info = drawRow(c, images, id); image = `${stem}/${id}.svg`; page = `회전 ${info.rot}`; } catch { /* 그림 없이 좌표만 */ }
    const box = c.box.map((v) => v.toFixed(1)).join(", ");
    return `| ${id} | ${c.name} | ${c.page + 1} ${page} | ${c.lines[0]}–${c.lines.at(-1)} (${c.lines.length}줄) | [${box}] | ${image} | | ${c.lines.length - 1} | | |`;
  });
  writeFileSync(join(dir, `${stem}.md`), [
    "# 문단 후보 사람 확인 장", "",
    `후보 ${picks.length}개(측정 표본에서 씨앗 고정 무작위). **결과 칸은 비어 있다 — 아직 아무도 확인하지 않았다.**`, "",
    `쪽 그림 칸의 SVG 는 ${POPPLER_DPI}dpi 쪽 그림(같은 폴더의 NN.png)에 후보 상자를 빨간 테두리로 그린 것이다(CropBox 원점·쪽 회전 반영, 테두리는 상자보다 2화소 바깥).`,
    "후보 상자 칸은 PDF 기본 좌표(pt, 왼쪽 아래 원점)다.", "",
    "판정: 빨간 상자가 눈으로 본 문단 하나와 같으면 O, 아니면 X(까닭을 메모에 적는다).",
    "낱말 중간 칸: 후보의 줄 경계(줄 경계 칸의 수) 가운데 원래 줄 끝이 낱말 중간이었던 경계의 수를 적는다(스펙 8.4 — D16 잇기 규칙의 근거).", "",
    "| # | 문서 | 쪽 | 줄 번호 | 후보 상자 | 쪽 그림(상자) | 판정(O/X) | 줄 경계 | 원래 줄 끝이 낱말 중간이었는가(수) | 메모 |",
    "|---|---|---|---|---|---|---|---|---|---|", ...rows, "",
  ].join("\n"));
}
