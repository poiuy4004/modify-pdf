// 파일 바이트에서 /Encrypt 사전과 파일 ID 만 꺼낸다. 암호를 풀지 않고, 문서 전체를 해석하지도 않는다.
// 마지막 startxref 가 가리키는 트레일러(교차 참조 표의 trailer 또는 교차 참조 스트림의 사전)를 먼저 보고,
// 그것이 없거나 깨졌으면 파일의 마지막 "trailer" 를 본다. 사전 안의 간접 참조는 파일에서 마지막으로 나온
// "N G obj" 를 찾아 풀고, 찾은 객체는 따로 만든 PDFContext 에 등록해 둔다.
// 규격(ISO 32000-1 7.5.7)은 /Encrypt 사전을 객체 스트림에 넣지 못하게 하지만 PDF.js·poppler 는 객체 스트림 안의 사전도 읽는다.
// 그런 문서는 여기서 사전을 못 찾는다 — 글자 검사(mentionsEncryptKey)가 encryption-unverified 로, 그것까지 숨기면
// 암호 판정 맞대기(R3-1, encryption-mismatch)가 막는다. 같은 번호 객체가 여럿이라 「마지막 N G obj」가 교차 참조와 다른
// 정의(미끼 사전)이면 엔진 열기의 구조 확인(structure-check.ts, structure-mismatch)이 막는다.
import { PDFArray, PDFContext, PDFDict, PDFHexString, PDFName, PDFObjectParser, PDFRef, PDFStream, PDFString } from "@cantoo/pdf-lib";
import type { PDFObject } from "@cantoo/pdf-lib";

export interface FoundEncryptDict {
  /** 참조를 따라간 /Encrypt 사전. 안의 간접 참조 대상은 context 에 등록돼 있다 */
  readonly dict: PDFDict;
  readonly context: PDFContext;
  /** /Encrypt 가 간접 객체였으면 그 참조 */
  readonly ref: PDFRef | null;
  /** 트레일러 /ID 의 첫 원소 */
  readonly fileId: PDFHexString | PDFString | null;
}

const MAX_DEPTH = 8;

class EncryptDictReader {
  private readonly bytes: Uint8Array;
  private readonly text: string;
  readonly context = PDFContext.create();

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    // latin1 로 읽으면 한 바이트가 한 글자라 글자 위치가 바이트 위치와 같다
    this.text = new TextDecoder("latin1").decode(bytes);
  }

  parseAt(offset: number): PDFObject | undefined {
    if (offset < 0 || offset >= this.bytes.length) return undefined;
    try {
      return PDFObjectParser.forBytes(this.bytes.subarray(offset), this.context).parseObject();
    } catch {
      return undefined;
    }
  }

  /**
   * 트레일러 사전 후보: startxref 가 가리키는 곳, 마지막 "trailer" 뒤, 마지막 교차 참조 스트림(/Type /XRef)의 사전.
   * startxref 가 틀린 파일에서 교차 참조 스트림 문서는 대체할 "trailer" 가 없어 마지막 XRef 사전을 본다.
   */
  trailerCandidates(): PDFDict[] {
    const out: PDFDict[] = [];
    const sx = this.text.lastIndexOf("startxref");
    const m = sx >= 0 ? /^startxref\s+(\d+)/.exec(this.text.slice(sx, sx + 40)) : null;
    if (m?.[1] !== undefined) {
      const offset = Number(m[1]);
      const at = this.text.slice(offset, offset + 40);
      if (/^\s*xref/.test(at)) {
        const t = this.text.indexOf("trailer", offset);
        if (t >= 0) this.pushDict(out, this.parseAt(t + "trailer".length));
      } else {
        const head = /^\s*\d+\s+\d+\s+obj/.exec(at);
        if (head) this.pushDict(out, this.parseAt(offset + head[0].length));
      }
    }
    const t = this.text.lastIndexOf("trailer");
    if (t >= 0) this.pushDict(out, this.parseAt(t + "trailer".length));
    const xrefStream = this.lastXRefStreamStart();
    if (xrefStream >= 0) this.pushDict(out, this.parseAt(xrefStream));
    return out;
  }

  /** 마지막 "/Type /XRef" 를 담은 객체의 본문 시작 위치("N G obj" 바로 뒤). 없으면 -1 */
  private lastXRefStreamStart(): number {
    let typeAt = -1;
    for (const m of this.text.matchAll(/\/Type\s*\/XRef(?![A-Za-z0-9])/g)) typeAt = m.index;
    if (typeAt < 0) return -1;
    let start = -1;
    const before = this.text.slice(Math.max(0, typeAt - 4096), typeAt);
    for (const h of before.matchAll(/(?:^|[^0-9])\d+\s+\d+\s+obj\b/g)) start = h.index + h[0].length;
    return start < 0 ? -1 : Math.max(0, typeAt - 4096) + start;
  }

  private pushDict(out: PDFDict[], obj: PDFObject | undefined): void {
    // 교차 참조 스트림은 PDFRawStream 으로 읽힌다. 그 사전을 쓴다
    const dict = obj instanceof PDFDict ? obj : obj instanceof PDFStream ? obj.dict : undefined;
    if (dict) out.push(dict);
  }

  /** 간접 참조를 파일에서 찾아 풀고 context 에 등록한다 */
  resolve(obj: PDFObject | undefined): PDFObject | undefined {
    if (!(obj instanceof PDFRef)) return obj;
    const known = this.context.lookup(obj);
    if (known !== undefined) return known;
    const re = new RegExp(`(?:^|[^0-9])${obj.objectNumber}\\s+${obj.generationNumber}\\s+obj\\b`, "g");
    let end = -1;
    for (const m of this.text.matchAll(re)) end = m.index + m[0].length;
    const parsed = end >= 0 ? this.parseAt(end) : undefined;
    if (parsed !== undefined) this.context.assign(obj, parsed);
    return parsed;
  }

  /**
   * 사전·배열 안의 간접 참조를 모두 풀어 context 에 등록한다.
   * 이미 내려간 값은 다시 내려가지 않는다 — 자기 자신을 가리키는 항목이 여럿이면 방문 기록 없이는 지수 시간이 걸린다.
   */
  resolveDeep(obj: PDFObject | undefined, depth = 0, visited = new Set<PDFObject>()): void {
    if (depth > MAX_DEPTH) return;
    const value = this.resolve(obj);
    if (value === undefined || visited.has(value)) return;
    visited.add(value);
    if (value instanceof PDFDict) {
      for (const [, v] of value.entries()) this.resolveDeep(v, depth + 1, visited);
    } else if (value instanceof PDFArray) {
      for (const v of value.asArray()) this.resolveDeep(v, depth + 1, visited);
    }
  }
}

export function findEncryptDict(bytes: Uint8Array): FoundEncryptDict | null {
  const reader = new EncryptDictReader(bytes);
  for (const trailer of reader.trailerCandidates()) {
    const raw = trailer.get(PDFName.of("Encrypt"));
    if (raw === undefined) continue;
    const dict = reader.resolve(raw);
    if (!(dict instanceof PDFDict)) continue;
    reader.resolveDeep(dict);
    const ids = reader.resolve(trailer.get(PDFName.of("ID")));
    const first = ids instanceof PDFArray && ids.size() > 0 ? reader.resolve(ids.get(0)) : undefined;
    const fileId = first instanceof PDFHexString || first instanceof PDFString ? first : null;
    return { dict, context: reader.context, ref: raw instanceof PDFRef ? raw : null, fileId };
  }
  return null;
}

// /Encrypt 키 언급 검사는 encrypt-key-scan.ts(문자열 상태를 따라가는 보수적인 훑기)
export { mentionsEncryptKey } from "./encrypt-key-scan.ts";
