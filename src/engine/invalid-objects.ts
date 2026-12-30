// pdf-lib 가 읽지 못한 객체(PDFInvalidObject)와, 다시 쓴 파일(정규화본·저장본)에 원본의 찌꺼기가 실리는 길(과제 2b 검토 I1, 재검토 I1·I2).
//
// pdf-lib 2.11.1(설치본 소스로 확인)은 읽다 실패한 간접 객체를 `obj`~첫 `endobj` 사이 날바이트로 남기고
// (src/core/parser/PDFParser.ts tryToParseInvalidIndirectObject — PDFInvalidObject 를 만드는 유일한 곳),
// 다시 쓸 때 해석 없이 그대로 싣는다(src/core/objects/PDFInvalidObject.ts copyBytesInto, src/core/writers/PDFStreamWriter.ts).
// 무효 객체가 생기는 길(모두 context.assign 을 거치므로 enumerateIndirectObjects 가 다 덮는다):
//  - 파일에 그대로 놓인 객체를 읽지 못함 → 그 객체.
//  - 객체 스트림 안을 읽지 못함 → 객체 스트림 자신. 안쪽에서 이미 읽은 것은 정상 객체로 남고, 나머지는 **없는 객체**가 된다
//    (그것을 가리키는 참조는 lookup 이 undefined — 미정의 참조).
//  - 교차 참조 스트림을 읽지 못함 → 그 스트림. 암호 문서는 pdf-lib 가 푸는 두 번째 읽기에서 교차 참조 스트림까지 "풀어"
//    읽다 실패하므로, 꾸미지 않은 암호 문서(교차 참조 스트림 꼴)에도 늘 하나 생긴다. PDFDocument.context 는 이 두 번째 읽기다.
//
// 뷰어는 트레일러에서 닿는 객체만 읽는 것이 아니다(재검토 I1 — 설치본 pdfjs-dist 6.5.438 legacy worker 로 확인):
//  - PDF.js 는 파일의 **첫 객체**가 /Linearized 사전이고 /L 이 파일 길이와 같으면 그것을 믿고(Linearization.create), 첫 쪽을 /O 로
//    고르며(#getLinearizationPage), startxref 를 첫 `endobj` 뒤에서 찾다가 없으면 복구 모드로 파일 전체를 훑는다. 그 객체는
//    트레일러에서 닿을 필요가 없다(고아여도 된다).
//  - 복구 모드에서는 닿지 않는 객체의 날바이트·스트림 내용 속 가짜 `N G obj` 정의가 진짜 정의를 이긴다.
// 그래서 다시 쓰기의 읽기(rewrite-io.ts reopenForRewrite — 정규화본과 저장본이 함께 쓴다)가
//  ① 모든 무효 객체를 PDFNull 로 바꾸고(nullifyInvalidObjects — 날바이트가 결과에 실리지 않는다),
//  ② 모든 간접 사전에서 /Linearized 키를 지우고(stripLinearized — 닿는 사전이어도 선형화 사전으로 읽히지 않는다),
//  만들기 끝의 버리기(build-sweep.ts sweepUnreachable)가 ③ 트레일러에서 닿지 않는 객체를 모두 지운다(고아 선형화 사전·가짜 정의를 품은 스트림).
// 열기 판정(structure-check.ts):
//  - 트레일러에서 닿는 미정의 참조가 **무효가 된 객체 스트림 안쪽**에 있어야 할 객체를 가리키면 보기 전용 — 그 안쪽(글꼴·자원·주석)이
//    빠지면 두 뷰어가 빈자리를 다르게 메운다(PDF.js 는 교차 참조로 객체 스트림을 읽어 글자를 내고 poppler·정규화본은 빈 쪽 — 재검토 I2).
//    "안쪽에 있어야 할 객체" = 교차 참조(PDF.js 와 같은 풀이, xref-resolve.ts)에서 type 2(객체 스트림 안) 항목이고 그 객체 스트림을
//    pdf-lib 가 읽지 못한 것. 교차 참조를 풀 수 없으면 무효 객체 가운데 객체 스트림(/Type /ObjStm — 사전을 읽지 못하면 그렇다고 본다)이
//    있을 때 모든 미정의 참조를 그렇게 본다(missingInObjectStreams).
//    그 밖의 미정의 참조는 두 뷰어 모두 없는 객체로 읽으므로 받아들인다 — 교차 참조 스트림 꼴 암호 문서는 교차 참조 스트림 자신이 늘
//    무효 객체라, 흔한 미정의 참조 하나로 막으면 거짓 보기 전용이 된다(재재검토 I1).
//  - 쪽에 보이는 것이 닿는 무효 객체는 보기 전용(invalid-visibility.ts).
import { PDFArray, PDFContext, PDFDict, PDFInvalidObject, PDFNull, PDFObjectParser, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import { N } from "./pdf-name.ts";
import { invalidHead } from "./invalid-raw.ts";
import { latin1 } from "./content-lexer.ts";
import { resolveXref } from "./xref-resolve.ts";

export interface InvalidObjectReport {
  /** 문서 안의 무효 객체 수(닿든 안 닿든) */
  readonly total: number;
  /** 트레일러(/Root·/Info)에서 닿는 무효 객체(번호 차례) — 다시 쓰면 null 이 된다 */
  readonly reachable: readonly PDFRef[];
  /** 트레일러에서 닿는 참조 가운데 대상이 없는 것(번호 차례). total 이 0 이면 훑지 않아 늘 비어 있다 */
  readonly missing: readonly PDFRef[];
}

const byNumber = (a: PDFRef, b: PDFRef): number => a.objectNumber - b.objectNumber || a.generationNumber - b.generationNumber;

/** 무효 객체가 있으면 트레일러에서 참조를 따라 훑어 닿는 무효 객체와 미정의 참조를 모은다(반복문, 방문 집합) */
export function inspectInvalidObjects(pdf: PDFDocument): InvalidObjectReport {
  const { context } = pdf;
  const total = context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFInvalidObject).length;
  if (total === 0) return { total, reachable: [], missing: [] };
  const reachable: PDFRef[] = [];
  const missing: PDFRef[] = [];
  const seen = new Set<PDFRef>(); // PDFRef.of 는 번호·세대마다 객체 하나(core/objects/PDFRef.ts pool)
  const stack: PDFObject[] = [context.trailerInfo.Root, context.trailerInfo.Info].filter((r): r is PDFObject => r !== undefined);
  while (stack.length > 0) {
    let o: PDFObject | undefined = stack.pop();
    if (o instanceof PDFRef) {
      if (seen.has(o)) continue;
      seen.add(o);
      const target = context.lookup(o);
      if (target === undefined) missing.push(o);
      else if (target instanceof PDFInvalidObject) reachable.push(o);
      o = target;
    }
    if (o instanceof PDFStream) o = o.dict;
    if (o instanceof PDFDict) for (const v of o.values()) stack.push(v);
    else if (o instanceof PDFArray) for (const v of o.asArray()) stack.push(v);
  }
  return { total, reachable: reachable.sort(byNumber), missing: missing.sort(byNumber) };
}

/**
 * 무효 객체가 객체 스트림이었을 수 있는가: 날바이트 맨 앞 사전이 /Type /ObjStm 이거나 사전을 읽지 못함.
 * 앞부분(invalid-raw.ts invalidHead)만 꺼내고, 스트림이면 `>> stream` 앞에서 잘라 사전만 읽는다 — 날바이트가 커도 그 크기만큼
 * 메모리를 쓰지 않는다(과제 6 재검토 r3 Minor 5). 앞부분에 사전이 다 들어 있지 않으면 읽지 못함으로 본다(보수적).
 */
export function mayBeObjectStream(obj: PDFInvalidObject): boolean {
  const head = invalidHead(obj);
  const text = latin1(head.bytes, 0, head.bytes.length);
  const cut = /^\s*<<[\s\S]*?>>\s*stream(?:\r\n|\r|\n)/.exec(text);
  const dictBytes = cut !== null ? head.bytes.subarray(0, cut[0].lastIndexOf(">>") + 2) : head.whole ? head.bytes : null;
  if (dictBytes === null) return true;
  try {
    const parsed = PDFObjectParser.forBytes(dictBytes, PDFContext.create()).parseObject(); // 잘리지 않았으면 사전 뒤 stream 까지 스트림으로 읽힌다
    const dict = parsed instanceof PDFStream ? parsed.dict : parsed;
    return dict instanceof PDFDict && dict.get(N("Type")) === N("ObjStm");
  } catch {
    return true;
  }
}

/** 미정의 참조(missing) 가운데 무효가 된 객체 스트림 안쪽에 있어야 할 것(범위는 머리 주석) */
export function missingInObjectStreams(bytes: Uint8Array, pdf: PDFDocument, missing: readonly PDFRef[]): PDFRef[] {
  if (missing.length === 0) return [];
  const { context } = pdf;
  const xref = resolveXref(bytes);
  if (xref === null) {
    const invalid = context.enumerateIndirectObjects().map(([, o]) => o).filter((o): o is PDFInvalidObject => o instanceof PDFInvalidObject);
    return invalid.some(mayBeObjectStream) ? [...missing] : [];
  }
  return missing.filter((ref) => {
    const entry = xref.entries.get(ref.objectNumber);
    return entry?.kind === "packed" && !(context.lookup(PDFRef.of(entry.stream, 0)) instanceof PDFStream);
  });
}

/** 모든 무효 객체를 PDFNull 로 바꾼다. 바꾼 수 */
export function nullifyInvalidObjects(pdf: PDFDocument): number {
  let count = 0;
  for (const [ref, obj] of pdf.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFInvalidObject)) continue;
    pdf.context.assign(ref, PDFNull);
    count++;
  }
  return count;
}

const LINEARIZED = N("Linearized");

/** 모든 간접 사전(스트림 사전 포함)에서 /Linearized 키를 지운다. 지운 수 */
export function stripLinearized(pdf: PDFDocument): number {
  let count = 0;
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFStream ? obj.dict : obj instanceof PDFDict ? obj : null;
    if (dict === null || !dict.has(LINEARIZED)) continue;
    dict.delete(LINEARIZED);
    count++;
  }
  return count;
}
