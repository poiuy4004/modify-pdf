// 쪽의 보이는 영역·회전·UserUnit 을 화면의 PDF.js 와 같은 규칙으로 읽는다.
// 규칙의 근거: 설치본 pdfjs-dist 6.5.438 legacy/build/pdf.worker.mjs 의 Page.getBoundingBox·mediaBox·cropBox·
// view·rotate·userUnit, getInheritableProperty, lookupNormalRect, Util.intersect.
//  - MediaBox·CropBox: 쪽에서 위로 올라가며 처음 만난 키의 값(상속, 값이 null·없는 객체여도 거기서 멈춤). 숫자 4개 배열이면 정규화하고, 폭·높이가 0 이하이면 없는 것으로 본다.
//    MediaBox 가 없으면 Letter [0 0 612 792], CropBox 가 없으면 MediaBox.
//  - 보이는 영역: CropBox 와 MediaBox 가 다르면 교차. 교차의 폭·높이가 0 이하이면 MediaBox.
//  - Rotate: 상속. 90 의 배수가 아니면 0, 그 밖에는 0~359 로 정리.
//  - UserUnit: 상속하지 않는다. 양수가 아니면 1.
// pdf-lib 의 getCropBox 는 MediaBox 와 교차시키지 않으므로 쓰지 않는다.
import { PDFArray, PDFDict, PDFName, PDFNull, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFObject } from "@cantoo/pdf-lib";
import { normalizeRotation } from "../core/coords.ts";
import type { Box, PageGeometry } from "../core/coords.ts";

const LETTER_SIZE_MEDIABOX: Box = [0, 0, 612, 792];
const PARENT = PDFName.of("Parent");

/**
 * 상속 값을 찾아 /Parent 를 올라가는 단계(거치는 사전 수) 상한. 실문서 쪽 트리 깊이는 한 자릿수다.
 * 쪽 크기(여기)와 스캔 진단의 /Resources(scan-detect.ts)가 함께 쓴다(최종 검토 F13: 10만 단계 사슬에서 열기 2.3~2.5초).
 */
export const MAX_PARENT_STEPS = 256;

/**
 * 쪽에서 쪽 트리를 따라 올라가며 처음 만난 키의 값. PDF.js 처럼 키가 있으면 값이 null 이거나 없는 객체를
 * 가리켜도 거기서 멈춘다(그때는 undefined — 부모 값을 쓰지 않는다). 순환하면 거기서 멈춘다.
 * MAX_PARENT_STEPS 를 넘으면 RangeError — PDF.js 에는 상한이 없어 같은 값을 낸다고 말할 수 없으므로, 열기가 구조 문제
 * (damaged → 보기 전용, 쪽 크기는 PDF.js 값)로 처리한다.
 */
function inherited(node: PDFDict, key: string): PDFObject | undefined {
  const raw = inheritedRaw(node, key);
  if (raw === undefined) return undefined;
  const value = node.context.lookup(raw);
  return value === PDFNull ? undefined : value;
}

/**
 * inherited 와 같은 규칙으로 찾되 값을 풀지 않고(참조는 참조 그대로) 준다. 키가 어디에도 없으면 undefined.
 * 저장(build-pages.ts)이 상속되던 값을 쪽에 그대로 내려 적을 때 쓴다 — 나눠 쓰던 사전이 참조로 남아 한 벌로 유지된다.
 */
export function inheritedRaw(node: PDFDict, key: string): PDFObject | undefined {
  const name = PDFName.of(key);
  const visited = new Set<PDFDict>();
  let dict: PDFDict | undefined = node;
  while (dict !== undefined && !visited.has(dict)) {
    if (visited.size >= MAX_PARENT_STEPS) throw new RangeError("쪽 트리가 너무 깊음");
    visited.add(dict);
    const raw = dict.get(name, true);
    if (raw !== undefined) return raw;
    dict = dict.lookupMaybe(PARENT, PDFDict);
  }
  return undefined;
}

function numberArray4(value: PDFObject | undefined): [number, number, number, number] | null {
  if (!(value instanceof PDFArray) || value.size() !== 4) return null;
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const item = value.lookup(i);
    if (!(item instanceof PDFNumber)) return null;
    out.push(item.asNumber());
  }
  const [a = 0, b = 0, c = 0, d = 0] = out;
  return [a, b, c, d];
}

function boundingBox(node: PDFDict, key: string): Box | null {
  const r = numberArray4(inherited(node, key));
  if (r === null) return null;
  const box: Box = [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
  return box[2] - box[0] > 0 && box[3] - box[1] > 0 ? box : null;
}

function intersect(a: Box, b: Box): Box | null {
  const xLow = Math.max(Math.min(a[0], a[2]), Math.min(b[0], b[2]));
  const xHigh = Math.min(Math.max(a[0], a[2]), Math.max(b[0], b[2]));
  if (xLow > xHigh) return null;
  const yLow = Math.max(Math.min(a[1], a[3]), Math.min(b[1], b[3]));
  const yHigh = Math.min(Math.max(a[1], a[3]), Math.max(b[1], b[3]));
  return yLow > yHigh ? null : [xLow, yLow, xHigh, yHigh];
}

function sameBox(a: Box, b: Box): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

function viewBox(node: PDFDict): Box {
  const mediaBox = boundingBox(node, "MediaBox") ?? LETTER_SIZE_MEDIABOX;
  const cropBox = boundingBox(node, "CropBox") ?? mediaBox;
  if (!sameBox(cropBox, mediaBox)) {
    const box = intersect(cropBox, mediaBox);
    if (box !== null && box[2] - box[0] > 0 && box[3] - box[1] > 0) return box;
  }
  return mediaBox;
}

function rotation(node: PDFDict): PageGeometry["rotation"] {
  const value = inherited(node, "Rotate");
  const deg = value instanceof PDFNumber ? value.asNumber() : 0;
  if (!Number.isInteger(deg) || deg % 90 !== 0) return 0;
  return normalizeRotation(deg);
}

function userUnit(node: PDFDict): number {
  const value = node.lookup(PDFName.of("UserUnit"));
  const unit = value instanceof PDFNumber ? value.asNumber() : NaN;
  return unit > 0 ? unit : 1;
}

/** 쪽 사전(pdf-lib 의 PDFPage.node)에서 PDF.js page.view·rotate·userUnit 과 같은 값을 만든다 */
export function pageGeometry(node: PDFDict): PageGeometry {
  return { box: viewBox(node), rotation: rotation(node), userUnit: userUnit(node) };
}
