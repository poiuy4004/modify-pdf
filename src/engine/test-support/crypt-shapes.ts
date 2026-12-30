// 시험 전용(엔진 마무리 — fix5 검토 Minor 2·3·5·7): 암호 문서 다시 쓰기의 문자열 우회가 만나는 모양들.
//  - 압축하지 않은 교차 참조 스트림(Minor 7): 고전 교차 참조 표 파일의 표·트레일러를 /Filter 없는 교차 참조 스트림으로 바꾼다.
//    규격상 교차 참조 스트림은 암호화하지 않는다 — pdf-lib 의 푸는 읽기는 그 사전의 /ID 문자열까지 "풀어" 엉뚱한 값을 트레일러에 싣는다.
//  - 같은 쪽 잎이 쪽 트리에 두 번(Minor 5 M13): 엔진이 잎을 얕게 복제해 두 잎이 직접 사전을 나눠 쓴다.
//  - 나눠 쓰는 값(Minor 3)과 세대 0 이 아닌 간접 문자열 객체(Minor 2)를 든 문서.
import { PDFArray, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString } from "@cantoo/pdf-lib";
import type { SecurityOptions } from "@cantoo/pdf-lib";
import { encryptAllStrings, withSeededRandom } from "./string-crypt-docs.ts";
import type { StringDocAlgorithm } from "./string-crypt-docs.ts";

export const SHAPE_PASSWORD = "pw-shape";

export const securityFor = (algorithm: StringDocAlgorithm): SecurityOptions =>
  ({ userPassword: SHAPE_PASSWORD, ownerPassword: "owner-shape", algorithm, ...(algorithm === "RC4-128" ? { allowWeakCryptography: true } : {}) }) as SecurityOptions;

const latin1 = (b: Uint8Array): string => Buffer.from(b).toString("latin1");

/** 고전 교차 참조 표 파일(세대 0 객체만)을 /Filter 없는 교차 참조 스트림(/W [1 4 2]) 파일로. 트레일러 값(/Root·/Encrypt·/Info·/ID)은 그대로 옮긴다 */
export function toUncompressedXrefStream(bytes: Uint8Array): Uint8Array {
  const classic = latin1(bytes);
  const cut = classic.lastIndexOf("\nxref\n") + 1;
  const trailer = /trailer\s*<<([\s\S]*?)>>\s*startxref/.exec(classic.slice(cut))?.[1];
  if (cut === 0 || trailer === undefined) throw new Error("고전 교차 참조 표를 찾지 못했습니다");
  const offsets = new Map<number, number>();
  for (const m of classic.slice(0, cut).matchAll(/(^|\n)(\d+) 0 obj\b/g)) offsets.set(Number(m[2]), (m.index ?? 0) + (m[1] as string).length);
  const xrefNum = Math.max(...offsets.keys()) + 1;
  const rows: number[] = [];
  for (let n = 0; n <= xrefNum; n++) {
    const at = n === xrefNum ? cut : offsets.get(n);
    rows.push(...(at === undefined ? [0, 0, 0, 0, 0, 0xff, 0xff] : [1, (at >>> 24) & 255, (at >>> 16) & 255, (at >>> 8) & 255, at & 255, 0, 0]));
  }
  const head = `${xrefNum} 0 obj\n<< /Type /XRef /Size ${xrefNum + 1} /W [1 4 2] ${trailer.replace(/\/Size \d+/, "")} /Length ${rows.length} >>\nstream\n`;
  const text = `${classic.slice(0, cut)}${head}${String.fromCharCode(...rows)}\nendstream\nendobj\nstartxref\n${cut}\n%%EOF\n`;
  return Uint8Array.from(text, (ch) => ch.charCodeAt(0));
}

export const PIECE_VALUE = "piece (1";

/** 쪽 트리의 /Kids 에 같은 잎이 두 번인 두 쪽 문서. 잎의 직접 사전 /PieceInfo /X /S 에 문자열. 규격대로 건 암호(문자열도 암호화) */
export function duplicatedLeafDoc(algorithm: StringDocAlgorithm): Promise<Uint8Array> {
  return withSeededRandom(algorithm.charCodeAt(0) * 131 + algorithm.charCodeAt(4) * 7 + 5, async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const page = doc.addPage([100, 100]);
    page.node.set(PDFName.of("PieceInfo"), doc.context.obj({ X: { S: PDFString.of(PIECE_VALUE.replace("(", "\\(")) } }));
    const tree = doc.catalog.Pages();
    tree.lookup(PDFName.of("Kids"), PDFArray).push(page.ref);
    tree.set(PDFName.of("Count"), PDFNumber.of(2));
    doc.encrypt(securityFor(algorithm));
    encryptAllStrings(doc);
    return doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
  });
}

export interface SharedShapes {
  readonly doc: PDFDocument;
  /** 세대 1 간접 문자열 객체 */
  readonly gen1: PDFRef;
  /** 같은 사전 객체를 등록한 두 번호(/Type /Sig — 객체 스트림 밖) */
  readonly twins: readonly [PDFRef, PDFRef];
}

export const SHARED_VALUES = { shared: "shared (x)", inDict: "in-shared-dict", twin: "same-dict \\ end", gen1: "indirect gen1 (y", content: "q 1 0 0 1 0 0 cm Q % shared shapes" } as const;

/** 같은 PDFString 인스턴스·같은 직접 사전을 카탈로그와 쪽 잎이 나눠 쓰고, 같은 사전이 두 번호에, 세대 1 간접 문자열, 사전에 문자열이 든
 * 내용 스트림이 있는 메모리 문서(암호를 건 뒤) */
export async function sharedShapesDoc(algorithm: StringDocAlgorithm): Promise<SharedShapes> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const leaf = doc.addPage([100, 100]).node;
  leaf.set(PDFName.of("Contents"), ctx.register(ctx.flateStream(SHARED_VALUES.content, { Note: PDFHexString.fromText(SHARED_VALUES.inDict) })));
  const shared = PDFString.of("shared \\(x\\)"); // 리터럴(탈출) — SHARED_VALUES.shared
  const sharedDict = ctx.obj({ S: PDFHexString.fromText(SHARED_VALUES.inDict) });
  for (const holder of [doc.catalog, leaf]) {
    holder.set(PDFName.of("A"), shared);
    holder.set(PDFName.of("D"), sharedDict);
  }
  const same = ctx.obj({ Type: "Sig", N: PDFHexString.fromText(SHARED_VALUES.twin) });
  const twins = [PDFRef.of(900, 0), PDFRef.of(901, 0)] as const;
  for (const r of twins) ctx.assign(r, same);
  doc.catalog.set(PDFName.of("S1"), twins[0]);
  doc.catalog.set(PDFName.of("S2"), twins[1]);
  const gen1 = PDFRef.of(950, 1);
  ctx.assign(gen1, PDFString.of("indirect gen1 \\(y")); // SHARED_VALUES.gen1
  doc.catalog.set(PDFName.of("G"), gen1);
  doc.encrypt(securityFor(algorithm));
  return { doc, gen1, twins };
}
