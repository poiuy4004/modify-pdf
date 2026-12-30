// 엔진 테스트 전용: 지운 내용이 결과 파일 어디에든 남았는지 찾는다(Node 전용, 본 코드에서 가져오지 않는다).
// 찾는 곳(사전 검증 spike/exp2/lib/residue.mjs 와 같은 세 겹 + 객체 값):
//  ① 파일 날바이트 ② 파일의 모든 `stream … endstream` 을 Flate 로 풀어 본 것(객체 스트림 포함, pdf-lib 를 거치지 않는다)
//  ③ pdf-lib 로 다시 읽어(암호 문서는 암호로 풀어) 모든 스트림을 decodePDFRawStream 으로 푼 것, 스트림이 아닌 간접 객체는
//     PDF 문법으로 적은 글(풀린 문자열 — 메모 /Contents·칸 /V 등)
import { inflateSync } from "node:zlib";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFRawStream, PDFString, decodePDFRawStream } from "@cantoo/pdf-lib";
import type { PDFObject, PDFRef } from "@cantoo/pdf-lib";

const toBuffer = (b: Uint8Array): Buffer => Buffer.from(b.buffer, b.byteOffset, b.byteLength);

/** ② 파일의 모든 `stream … endstream` 을 Flate 로 풀어 본 것(풀리지 않는 것 — 압축 아님·암호문 — 은 뺀다). 주석 시험(과제 8)도 쓴다 */
export function inflatedStreams(bytes: Uint8Array): Buffer[] {
  const buf = toBuffer(bytes);
  const s = buf.toString("latin1");
  const out: Buffer[] = [];
  for (const m of s.matchAll(/stream\r?\n/g)) {
    const start = (m.index ?? 0) + m[0].length;
    const end = s.indexOf("endstream", start);
    if (end < 0) continue;
    try {
      out.push(inflateSync(buf.subarray(start, end), { finishFlush: 2 }));
    } catch {
      // 압축이 아니거나 암호문
    }
  }
  return out;
}

/** 객체 안의 모든 문자열 값(풀린 바이트). 사전·배열을 반복문으로 따라간다(간접 참조는 따라가지 않는다 — 간접 객체는 따로 돈다) */
function stringValues(root: PDFObject, out: Buffer[]): void {
  const stack: PDFObject[] = [root];
  while (stack.length > 0) {
    const o = stack.pop() as PDFObject;
    if (o instanceof PDFString || o instanceof PDFHexString) out.push(Buffer.from(o.asBytes()));
    else if (o instanceof PDFDict) for (const [, v] of o.entries()) stack.push(v);
    else if (o instanceof PDFArray) stack.push(...o.asArray());
  }
}

/** parsedParts 가 건너뛸 간접 객체(같은 load 결과의 객체로 묻는다) */
export type SkipObject = (ref: PDFRef, obj: PDFObject, doc: PDFDocument) => boolean;

async function parsedParts(bytes: Uint8Array, password?: string, skip?: SkipObject): Promise<Buffer[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false, ...(password !== undefined ? { password } : {}) });
  const out: Buffer[] = [];
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (skip?.(ref, obj, doc)) continue;
    if (obj instanceof PDFRawStream) {
      out.push(Buffer.from(obj.dict.toString(), "latin1"));
      stringValues(obj.dict, out);
      try {
        out.push(Buffer.from(decodePDFRawStream(obj).decode()));
      } catch {
        out.push(toBuffer(obj.contents));
      }
    } else {
      out.push(Buffer.from(obj.toString(), "latin1"));
      stringValues(obj, out);
    }
  }
  return out;
}

const toNeedle = (needle: string | Uint8Array): Buffer => (typeof needle === "string" ? Buffer.from(needle, "latin1") : toBuffer(needle));

/** 결과의 날바이트와, 모든 스트림을 푼 내용에서 needle 을 찾는다(암호 문서는 password 로 연다) */
export async function appearsAnywhere(bytes: Uint8Array, needle: string | Uint8Array, password?: string): Promise<boolean> {
  const n = toNeedle(needle);
  if (toBuffer(bytes).includes(n)) return true;
  if (inflatedStreams(bytes).some((b) => b.includes(n))) return true;
  return (await parsedParts(bytes, password)).some((b) => b.includes(n));
}

/**
 * 같은 세 겹에서 여러 needle 을 한 번에 찾는다(파일을 한 번만 풀고 읽는다 — 큰 문서에서 줄마다 다시 읽지 않게, verify-edits).
 * 돌려주는 것: 어딘가에서 나온 needle 의 번호
 */
export async function appearsAnywhereMany(bytes: Uint8Array, needles: readonly (string | Uint8Array)[], password?: string): Promise<Set<number>> {
  return foundIn([toBuffer(bytes), ...inflatedStreams(bytes), ...(await parsedParts(bytes, password))], needles);
}

/** parts 어딘가에 나온 needle 의 번호 */
function foundIn(parts: Buffer[], needles: readonly (string | Uint8Array)[]): Set<number> {
  const found = new Set<number>();
  needles.forEach((needle, i) => {
    const n = toNeedle(needle);
    if (parts.some((b) => b.includes(n))) found.add(i);
  });
  return found;
}

/**
 * ③(pdf-lib 로 다시 읽은 객체)에서만, skip 이 고른 간접 객체를 빼고 needle 들을 찾는다(verify-edits 의 문서 수준 글 면제를 좁히기 —
 * 최종 검토 m6: 문서 정보·XMP 등 "문서 수준 객체 안에만" 있는 줄만 면제한다). 돌려주는 것: 나온 needle 의 번호
 */
export async function appearsInObjectsMany(bytes: Uint8Array, needles: readonly (string | Uint8Array)[], password: string | undefined, skip: SkipObject): Promise<Set<number>> {
  return foundIn(await parsedParts(bytes, password, skip), needles);
}
