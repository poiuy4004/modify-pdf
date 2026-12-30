// 가리기 쪽 훑기(redact-scan.ts)가 쪽 자원에서 읽는 것(5단계 B1 과제 4 — 계획 D8·D11, 개정 1 I16/D29): XObject 갈래(그림·폼과 폼의 /BBox·/Matrix),
// 무늬 갈래(타일링·셰이딩), ExtGState 의 선 굵기·미터 한계, BDC 인라인 속성 사전의 맨 위 이름들.
// 모르는 것은 늘 안전 쪽으로 읽는다: 풀리지 않는 무늬는 타일링(영역을 막는다), 숫자가 아닌 /LW·/ML 은 모름(획 상자가 모든 곳).
// pdf-lib 설치본(2.11.1) 확인: PDFContext.lookup, PDFDict.get·lookup·has, PDFArray.size·get, PDFNumber.asNumber, PDFStream.dict
// (image-draws.ts·build-resource-graph.ts 가 이미 쓰는 것만 쓴다).
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRef, PDFStream, type PDFContext, type PDFObject } from "@cantoo/pdf-lib";
import type { Box, Matrix } from "../core/coords.ts";
import { subdict } from "./build-resource-graph.ts";
import { GREATER, LEFT_PAREN, LESS, SOLIDUS, readName, skipSpace, skipStringOrDict, type Cursor } from "./content-lexer.ts";
import { N } from "./pdf-name.ts";

/**
 * XObject 이름의 갈래. 그림의 ref 는 자원 사전 값이 간접 참조일 때 그것(직접 스트림이면 null — 5단계 B2 과제 6a, 다시 쓸 출처가 없다).
 * 폼의 ref 도 같고(5단계 B2 과제 7), bbox·matrix 는 읽지 못하면 null(matrix 는 없으면 단위 행렬)
 */
export type XObjectKind = { readonly kind: "image"; readonly ref: PDFRef | null } | { readonly kind: "form"; readonly ref: PDFRef | null; readonly bbox: Box | null; readonly matrix: Matrix | null };
export type PatternKind = "tiling" | "shading";
/** gs 가 바꾸는 획 값: 없으면 그대로(undefined), 숫자가 아니면 모름(null) */
export interface GsStroke { readonly lw?: number | null; readonly ml?: number | null }

export interface ScanResources {
  xobject(name: string): XObjectKind | null;
  pattern(name: string): PatternKind;
  gsStroke(name: string): GsStroke;
}

/** 유한한 수 n 개의 배열이면 그 값들, 아니면 null */
function finiteArray(ctx: PDFContext, v: PDFObject | undefined, n: number): number[] | null {
  const a = ctx.lookup(v);
  if (!(a instanceof PDFArray) || a.size() !== n) return null;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = ctx.lookup(a.get(i));
    if (!(x instanceof PDFNumber) || !Number.isFinite(x.asNumber())) return null;
    out.push(x.asNumber());
  }
  return out;
}

function formKind(ctx: PDFContext, dict: PDFDict, ref: PDFRef | null): XObjectKind {
  const b = finiteArray(ctx, dict.get(N("BBox")), 4);
  const bbox: Box | null = b === null ? null : [Math.min(b[0]!, b[2]!), Math.min(b[1]!, b[3]!), Math.max(b[0]!, b[2]!), Math.max(b[1]!, b[3]!)];
  const matrix = dict.has(N("Matrix")) ? (finiteArray(ctx, dict.get(N("Matrix")), 6) as Matrix | null) : [1, 0, 0, 1, 0, 0] as const;
  return { kind: "form", ref, bbox, matrix };
}

/** 값이 있으면 숫자 또는 모름(null), 없으면 undefined */
function gsNumber(ctx: PDFContext, gs: PDFDict, key: string): number | null | undefined {
  if (!gs.has(N(key))) return undefined;
  const v = ctx.lookup(gs.get(N(key)));
  return v instanceof PDFNumber && Number.isFinite(v.asNumber()) ? v.asNumber() : null;
}

export function scanResources(ctx: PDFContext, resources: PDFDict | undefined): ScanResources {
  const xobjects = subdict(ctx, resources, "XObject");
  const patterns = subdict(ctx, resources, "Pattern");
  const states = subdict(ctx, resources, "ExtGState");
  return {
    xobject(name) {
      const value = xobjects?.get(PDFName.of(name));
      const s = ctx.lookup(value);
      if (!(s instanceof PDFStream)) return null;
      // /Subtype 이 아예 없으면 폼으로 본다(너그러운 뷰어가 폼으로 그릴 수 있다 — 막는 쪽, 과제 4 수정 1). /PS 등 다른 갈래는 그리지 않으므로 무시
      const subtype = s.dict.lookup(N("Subtype"));
      if (subtype === N("Image")) return { kind: "image", ref: value instanceof PDFRef ? value : null };
      return subtype === N("Form") || subtype === undefined ? formKind(ctx, s.dict, value instanceof PDFRef ? value : null) : null;
    },
    pattern(name) {
      const p = ctx.lookup(patterns?.get(PDFName.of(name)));
      const dict = p instanceof PDFStream ? p.dict : p instanceof PDFDict ? p : undefined;
      const type = dict === undefined ? undefined : ctx.lookup(dict.get(N("PatternType")));
      return type instanceof PDFNumber && type.asNumber() === 2 ? "shading" : "tiling";
    },
    gsStroke(name) {
      const gs = ctx.lookup(states?.get(PDFName.of(name)));
      if (!(gs instanceof PDFDict)) return {}; // 찾지 못한 이름은 그대로(PDF.js 도 무시한다)
      return { lw: gsNumber(ctx, gs, "LW"), ml: gsNumber(ctx, gs, "ML") };
    },
  };
}

/**
 * BDC 인라인 속성 사전 << … >>(바이트 [start, end))의 맨 위 수준 이름들(속 사전·문자열은 건너뛴다). 열쇠와 이름 값을 가르지 않고 모두 싣는다 —
 * 대체 글 열쇠(/ActualText·/Alt·/E)를 놓치지 않는 보수적 상위 집합(line-glyph-ops.ts inlineDictMarked 와 같은 읽기)
 */
export function inlineDictNames(bytes: Uint8Array, start: number, end: number): string[] {
  const cur: Cursor = { bytes, pos: start + 2 };
  const out: string[] = [];
  while (cur.pos < end - 2) {
    skipSpace(cur);
    const c = bytes[cur.pos];
    if (c === GREATER && bytes[cur.pos + 1] === GREATER) break;
    if (c === SOLIDUS) out.push(readName(cur));
    else if (c === LEFT_PAREN || c === LESS) skipStringOrDict(cur);
    else cur.pos++;
  }
  return out;
}
