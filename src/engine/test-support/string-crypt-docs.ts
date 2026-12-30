// 시험 전용: 문자열이 든 암호 문서(엔진 고침 5 — 암호 문서 다시 쓰기의 문자열 결함).
// 문자열 값에 괄호 하나·역빗금·CR·UTF-16BE 한글(0x5C 바이트가 든 「한」 = D5 5C)을 넣어, 푼 바이트를 그대로 리터럴 문자열에 실으면
// 문법이 깨지는 경우를 만든다. 두 꼴:
//  - "proper": 규격대로 건 암호 — 스트림과 함께 모든 문자열도 객체 열쇠로 암호화한다(pdf-lib 의 PDFSecurity.getEncryptFn 을 쓴다.
//    pdf-lib 의 저장은 문자열을 암호화하지 않으므로 저장 전에 여기서 바꿔 둔다). 암호문은 모든 바이트를 8진 탈출(\ddd)로 적은 리터럴.
//  - "pdflib": pdf-lib 의 encrypt()+save 그대로(문자열이 평문으로 남는 결함 있는 입력 — 뷰어는 그 평문을 "풀어" 엉뚱한 바이트를 본다).
// 엔진 마무리(fix5 검토 Minor 5·6): 내용 스트림 사전의 문자열(/Note)과 32~48 바이트 리터럴 24개(/Long — AES 로 "풀면" 비지 않는 쓰레기가
// 되어, 고치기 전 코드의 pdflib × AES 결과가 늘 달라진다)를 더했고, 입력을 만드는 동안 난수(crypto.getRandomValues)를 씨앗 고정으로 바꿔
// 입력 바이트를 결정적으로 만든다(/ID·열쇠·IV).
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFStream, PDFString } from "@cantoo/pdf-lib";
import type { PDFObject, PDFRef, SecurityOptions } from "@cantoo/pdf-lib";

export const STRING_DOC_PASSWORD = "pw-5678";

/** 문서에 넣는 평문 값(PDF.js 가 읽어 견줄 것) */
export const STRING_DOC_VALUES = {
  lang: "ko-KR",
  title: "한글 (제목) \\ 끝",
  label: "부록(",
  urls: ["https://example.com/x)y", "https://example.com/p(q\\r"],
  contents: "주석 (괄호\r줄",
  note: "note (stream dict",
} as const;

/** 32~48 바이트 리터럴 글 24개(ASCII — 탈출할 것 없음) */
export const LONG_STRINGS: readonly string[] = Array.from({ length: 24 }, (_, i) => `long-${i}-`.padEnd(32 + (i % 17), "abcdefghij"[i % 10]));

export type StringDocKind = "proper" | "pdflib";
export type StringDocAlgorithm = "AES-256" | "AES-128" | "RC4-128";

/** 바이트를 모두 8진 탈출로 적은 리터럴 문자열 값(괄호 안) */
const octalLiteral = (bytes: Uint8Array): string => Array.from(bytes, (b) => "\\" + b.toString(8).padStart(3, "0")).join("");

/** 쪽 둘(각 쪽에 링크 주석 하나)·카탈로그 /Lang·/PageLabels·문서 정보 /Title 이 든 평문 문서 */
async function plainStringDoc(): Promise<PDFDocument> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const font = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" }));
  STRING_DOC_VALUES.urls.forEach((url, i) => {
    const page = doc.addPage([300, 200]);
    page.node.set(PDFName.of("Resources"), ctx.obj({ Font: { F1: font } }));
    const note = PDFString.of(STRING_DOC_VALUES.note.replace(/[\\()]/g, (c) => "\\" + c));
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.flateStream(`BT /F1 14 Tf 20 100 Td (Page ${i + 1} text) Tj ET`, { Note: note })));
    const annot = ctx.obj({ Type: "Annot", Subtype: "Link", Rect: [20, 20, 200, 60], Border: [0, 0, 0] });
    annot.set(PDFName.of("A"), ctx.obj({ S: "URI", URI: PDFString.of(url.replace(/[\\()]/g, (c) => "\\" + c)) }));
    annot.set(PDFName.of("Contents"), PDFHexString.fromText(STRING_DOC_VALUES.contents));
    page.node.set(PDFName.of("Annots"), ctx.obj([ctx.register(annot)]));
  });
  doc.catalog.set(PDFName.of("Lang"), PDFString.of(STRING_DOC_VALUES.lang));
  doc.catalog.set(PDFName.of("Long"), ctx.obj(LONG_STRINGS.map((t) => PDFString.of(t))));
  doc.catalog.set(PDFName.of("PageLabels"), ctx.obj({ Nums: [0, ctx.obj({ S: "D", P: PDFHexString.fromText(STRING_DOC_VALUES.label) })] }));
  const info = ctx.register(ctx.obj({ Title: PDFHexString.fromText(STRING_DOC_VALUES.title) }));
  ctx.trailerInfo.Info = info;
  return doc;
}

type Encrypt = (bytes: Uint8Array) => Uint8Array;

/** 직접 값 하나의 문자열을 암호문 리터럴로 바꾼 것(바뀐 곳이 없으면 그대로) */
function encryptValue(o: PDFObject, enc: Encrypt): PDFObject {
  if (o instanceof PDFString || o instanceof PDFHexString) return PDFString.of(octalLiteral(enc(o.asBytes())));
  if (o instanceof PDFArray) {
    for (let i = 0; i < o.size(); i++) o.set(i, encryptValue(o.get(i), enc));
  } else if (o instanceof PDFDict) {
    for (const [k, v] of o.entries()) o.set(k, encryptValue(v, enc));
  } else if (o instanceof PDFStream) {
    encryptValue(o.dict, enc);
  }
  return o;
}

/** 규격대로: 암호 사전 밖의 모든 간접 객체의 문자열을 그 객체 열쇠로 암호화한다(저장은 객체 스트림 없이 — 모든 객체가 파일에 그대로) */
export function encryptAllStrings(doc: PDFDocument): void {
  const security = doc.context.security;
  if (security === undefined) throw new Error("암호를 걸지 않았습니다");
  const encryptRef = doc.context.trailerInfo.Encrypt as PDFRef | undefined;
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (encryptRef !== undefined && ref === encryptRef) continue;
    encryptValue(obj, security.getEncryptFn(ref.objectNumber, ref.generationNumber));
  }
}

/** run 하는 동안 crypto.getRandomValues 를 씨앗 고정 난수로(시험 입력을 결정적으로 — pdf-lib 는 부를 때마다 globalThis.crypto 를 읽는다) */
export async function withSeededRandom<T>(seed: number, run: () => Promise<T>): Promise<T> {
  const target = globalThis.crypto;
  let x = seed >>> 0 || 1;
  Object.defineProperty(target, "getRandomValues", {
    configurable: true,
    value: <A extends ArrayBufferView | null>(array: A): A => {
      if (array === null) return array;
      const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
      for (let i = 0; i < bytes.length; i++) {
        x ^= x << 13; x ^= x >>> 17; x ^= x << 5; // xorshift32
        bytes[i] = x & 0xff;
      }
      return array;
    },
  });
  try {
    return await run();
  } finally {
    delete (target as { getRandomValues?: unknown }).getRandomValues; // 원형의 함수로 돌아간다
  }
}

/** 문자열이 든 암호 문서(바이트는 인자마다 늘 같다). restricted: 빈 열기 암호(편집 제한만) */
export function stringCryptDoc(kind: StringDocKind, algorithm: StringDocAlgorithm, opts?: { objectStreams?: boolean; restricted?: boolean }): Promise<Uint8Array> {
  const seed = [...`${kind} ${algorithm} ${opts?.objectStreams === true} ${opts?.restricted === true}`].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261);
  return withSeededRandom(seed, () => makeStringCryptDoc(kind, algorithm, opts));
}

async function makeStringCryptDoc(kind: StringDocKind, algorithm: StringDocAlgorithm, opts?: { objectStreams?: boolean; restricted?: boolean }): Promise<Uint8Array> {
  const doc = await plainStringDoc();
  const options: SecurityOptions = {
    userPassword: opts?.restricted === true ? "" : STRING_DOC_PASSWORD,
    ownerPassword: "owner-9999",
    algorithm,
    ...(algorithm === "RC4-128" ? { allowWeakCryptography: true } : {}),
    ...(opts?.restricted === true ? { permissions: { modifying: false } } : {}),
  } as SecurityOptions;
  doc.encrypt(options);
  if (kind === "proper") {
    encryptAllStrings(doc);
    return doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
  }
  return doc.save({ useObjectStreams: opts?.objectStreams === true, addDefaultPage: false, updateFieldAppearances: false });
}
