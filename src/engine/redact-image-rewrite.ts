// 다시 쓴 그림 XObject 사본 만들기(5단계 B2 과제 5 — 계획 D5·D7). 영역 안 표본 칸을 고정 값으로 채운 사본을 Flate 로 압축해
// 원래 사전의 사본에 싣는다. 원래 스트림·사전은 고치지 않는다(전체 설계 3.5). Flate 압축은 설치본 pdf-lib 의 PDFContext.flateStream 으로만 한다(GC3).
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import type { CellRect } from "../core/redact-image-cells.ts";
import { cellsHold, fillCells, fillValue } from "../core/redact-image-fill.ts";
import type { FillTarget } from "../core/redact-image-fill.ts";
import type { DecodedImage } from "./image-decode.ts";
import type { RewrittenBytes } from "./redact-image-store.ts";

/**
 * 출력 사전에 원래 사전에서 옮기는 열쇠 — 허용 목록(고침 1 I3). D7 의 취지("다른 표현·메타데이터는 원래 그림을 담을 수 있어 뺀다")를 지키려면
 * 모르는 열쇠를 남기지 않아야 한다: /AF(내장 파일 — 원본 래스터를 담을 수 있다)·/PieceInfo(응용 사적 자료)·/DL(예전 풀린 길이)·/Measure·/PtData·
 * /Metadata·/Alternates·/OPI·/ID·/Name·/StructParents 는 빠진다. Filter·DecodeParms·Length·SMaskInData 도 옮기지 않는다(Filter 는 새로 적고 길이는 쓸 때 적는다).
 * - 그리기 뜻: Type·Subtype·Width·Height·ColorSpace·BitsPerComponent(새로 적음)·Decode·ImageMask·Mask·SMask·Intent·Interpolate·Matte(SMask 사본 — D8 "/Matte 는 그대로")
 * - /OC: 보이기 여부(선택 내용)라 빼면 숨던 그림이 보인다 — 폼 사본도 OC 를 둔다(D15)
 * - /StructParent: 구조 트리의 ParentTree 고리. 과제 6c 가 OBJR 의 /Obj 를 이 사본으로 바꾸므로(D18 ②) 사본이 같은 열쇠를 지녀야 고리가 이어진다.
 *   OBJR 이 가리키지 않게 된 사본은 열쇠를 빼고, 원래 그림이 결과에 남으면 사본이 새 열쇠를 받는다(build-structure-swaps.ts settleCopyParents — 과제 5 N2)
 */
const KEPT = ["Type", "Subtype", "Width", "Height", "ColorSpace", "Decode", "ImageMask", "Mask", "SMask", "Intent", "Interpolate", "Matte", "OC", "StructParent"].map((k) => PDFName.of(k));
/** 사본이 옮기지 않지만 새로 적는(부호화) 열쇠 — 버려도 잃는 내용이 없다 */
const ENCODING = ["Filter", "DecodeParms", "Length", "BitsPerComponent", "SMaskInData"].map((k) => PDFName.of(k));
const COPIED = new Set<PDFName>([...KEPT, ...ENCODING]);

/**
 * 다시 쓰기 사본이 버릴 열쇠(KEPT·부호화 열쇠 밖 — /Alternates·/AF·/Metadata·/OPI 등)가 사전에 있는가(과제 12 앞 고침 2 — 재검토 N2).
 * 있으면 칸 표본이 이미 채움 값이어도 건너뛰지 않는다: 건너뛰면 원래 사전이 그 열쇠와 함께 남는데, 그것이 원래 그림의 다른 판을 담을 수 있다
 */
export function copyDrops(dict: PDFDict): boolean {
  return dict.keys().some((k) => !COPIED.has(k));
}

/**
 * 풀린 표본의 사본에 칸을 채운다(원래 표본은 건드리지 않는다). 채움 값은 갈래·출력 깊이·/Decode 로 정한다(D5).
 * 표본이 짧거나 /Decode 길이가 맞지 않으면 RangeError(core 가 던진다) — 부르는 쪽이 잡아 통째로 지움(decode-failed)으로 한다
 */
export function rewriteSamples(d: DecodedImage, cells: readonly CellRect[], target: FillTarget): Uint8Array {
  const copy = d.samples.slice();
  const value = fillValue(d.facts.family, d.comps, d.outBpc, d.facts.decode, target);
  fillCells(copy, d.facts.width, d.comps, d.outBpc, cells, value);
  return copy;
}

/** 칸을 채워도 바뀌는 표본이 없는가(rewriteSamples 와 같은 채움 값 — 검토 I5). 채움 값을 정하지 못하면(RangeError) 거짓 — 다시 쓰기 길이 그것을 가른다 */
export function samplesUnchanged(d: DecodedImage, cells: readonly CellRect[], target: FillTarget): boolean {
  try {
    return cellsHold(d.samples, d.facts.width, d.comps, d.outBpc, cells, fillValue(d.facts.family, d.comps, d.outBpc, d.facts.decode, target));
  } catch (e) {
    if (e instanceof RangeError) return false;
    throw e;
  }
}

/** 원래 사전에 색 공간이 없을 때(색 공간 없는 JPX) 적을 장치 색 공간. 스텐실·색 공간이 있는 그림은 null */
function neededSpace(d: DecodedImage): RewrittenBytes["colorSpaceNeeded"] {
  if (d.facts.hasColorSpace || d.facts.family === "stencil") return null;
  return d.comps === 1 ? "DeviceGray" : d.comps === 3 ? "DeviceRGB" : "DeviceCMYK";
}

/**
 * 채운 표본을 Flate 로 압축해 세션 기억에 담을 꼴로 만든다. ctx.flateStream 으로 한 번 만든 스트림의 contents 만 꺼낸다
 * (만든 스트림은 등록하지 않는다 — 파일에 들어가지 않는다)
 */
export function packRewritten(ctx: PDFContext, d: DecodedImage, filled: Uint8Array): RewrittenBytes {
  return { flate: ctx.flateStream(filled).getContents(), bpc: d.outBpc, comps: d.comps, colorSpaceNeeded: neededSpace(d) };
}

/** 원래 사전의 열쇠 값이 스트림인가(참조를 푼다) */
const isStream = (ctx: PDFContext, d: PDFDict, key: string): boolean => ctx.lookup(d.get(PDFName.of(key))) instanceof PDFStream;

/**
 * 부르는 쪽 실수를 막는다 — 반쯤 맞는 그림을 조용히 만들지 않게 RangeError(고침 1 I4·I5).
 * 원래 /SMask·/Mask 가 스트림이면 마스크도 지운 모양을 담으므로 사본 ref 가 있어야 한다(D8). 색 키 /Mask 배열은 원래 깊이의 날값이라 깊이가 바뀌면 안 된다
 */
function checkMasks(ctx: PDFContext, original: PDFDict, bytes: RewrittenBytes, masks: { readonly smask: PDFRef | null; readonly mask: PDFRef | null }): void {
  if (masks.smask === null && isStream(ctx, original, "SMask")) throw new RangeError("원래 /SMask 스트림의 사본 ref 가 없음");
  if (masks.mask === null && isStream(ctx, original, "Mask")) throw new RangeError("원래 /Mask 스트림의 사본 ref 가 없음");
  const bpc = ctx.lookup(original.get(PDFName.of("BitsPerComponent")));
  if (ctx.lookup(original.get(PDFName.of("Mask"))) instanceof PDFArray && bpc instanceof PDFNumber && bpc.asNumber() !== bytes.bpc) {
    throw new RangeError("깊이가 바뀐 그림에 색 키 /Mask 배열");
  }
}

/**
 * 다시 쓴 그림을 새 객체로 싣고 그 ref 를 돌려준다(D7). 새 사전에 원래 사전의 KEPT 열쇠만 옮기고 /Filter /FlateDecode·/BitsPerComponent(출력 깊이)·
 * 필요하면 /ColorSpace 를 적는다. /Decode 는 원래 것을 둔다(16→8 도 정규화 값이라 그대로). 다만 색 공간을 새로 적는 그림(색 공간 없는 JPX)은
 * /Decode 를 뺀다 — 설치본 PDF.js 가 원본에서 무시하고(image-decode.ts resolvedFacts), 표본도 기본 Decode 로 채웠다(고침 1 M4).
 * masks 의 ref 는 원래 /SMask·/Mask 자리에 넣는 다시 쓴 마스크 사본이고, null 은 원래 값이 스트림이 아닐 때만(checkMasks).
 * 이미 압축된 bytes.flate 는 다시 압축하지 않고 복사해 싣는다(기억의 바이트를 문서가 나눠 갖지 않게)
 */
export function writeRewrittenImage(ctx: PDFContext, original: PDFDict, bytes: RewrittenBytes, masks: { readonly smask: PDFRef | null; readonly mask: PDFRef | null }): PDFRef {
  checkMasks(ctx, original, bytes, masks);
  const dict = PDFDict.withContext(ctx);
  for (const k of KEPT) {
    const v = original.get(k);
    if (v !== undefined) dict.set(k, v);
  }
  dict.set(PDFName.of("Filter"), PDFName.of("FlateDecode"));
  dict.set(PDFName.of("BitsPerComponent"), ctx.obj(bytes.bpc));
  if (bytes.colorSpaceNeeded !== null) {
    dict.set(PDFName.of("ColorSpace"), PDFName.of(bytes.colorSpaceNeeded));
    dict.delete(PDFName.of("Decode"));
  }
  if (masks.smask !== null) dict.set(PDFName.of("SMask"), masks.smask);
  if (masks.mask !== null) dict.set(PDFName.of("Mask"), masks.mask);
  return ctx.register(PDFRawStream.of(dict, bytes.flate.slice()));
}
