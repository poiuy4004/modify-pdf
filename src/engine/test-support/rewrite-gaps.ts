// 시험 전용: 과제 2b 재검토(I1·I2)의 재현 입력 — 다시 쓴 파일(정규화본·저장본)에 원본의 고아 객체·선형화 사전·날바이트가 실려
// 뷰어가 엉뚱한 것을 읽는 길, 그리고 무효가 된 객체 스트림 안쪽을 가리키는 참조(Node 전용, 본 코드에서 가져오지 않는다).
// 검토자의 재현 스크립트(lin·linenc·recov·objstm2)를 옮겼다. 파일은 시험 중에 만들고 저장소에 두지 않는다.
import { PDFDocument, PDFName, PDFRef } from "@cantoo/pdf-lib";
import { textToBytes } from "./adversarial-encrypt.ts";

export const RG_REAL = "REAL TEXT";
export const RG_EVIL = "EVIL TEXT";
const content = (t: string) => `BT /F1 20 Tf 20 150 Td (${t}) Tj ET\n`;
const stream = (data: string) => `<< /Length ${data.length} >>\nstream\n${data}endstream`;
const page = (contents: number) =>
  `<< /Type /Page /Parent 3 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 5 0 R >> >> /Contents ${contents} 0 R >>`;

type Obj = readonly [num: number, gen: number, body: string];

/** 객체들을 고전 교차 참조 표로 잇는다(빈 번호는 free) */
function classic(objs: readonly Obj[], trailerExtra = ""): Uint8Array {
  let t = "%PDF-1.7\n%\xe2\xe3\xcf\xd3\n";
  const at = new Map<number, [number, number]>();
  for (const [n, g, b] of objs) {
    at.set(n, [t.length, g]);
    t += `${n} ${g} obj\n${b}\nendobj\n`;
  }
  const max = Math.max(...objs.map((o) => o[0]));
  const xref = t.length;
  t += `xref\n0 ${max + 1}\n0000000000 65535 f \n`;
  for (let n = 1; n <= max; n++) {
    const e = at.get(n);
    t += e ? `${String(e[0]).padStart(10, "0")} ${String(e[1]).padStart(5, "0")} n \n` : "0000000000 65535 f \n";
  }
  t += `trailer\n<< /Size ${max + 1} /Root 2 0 R ${trailerExtra}>>\nstartxref\n${xref}\n%%EOF\n`;
  return textToBytes(t);
}

/** 카탈로그 2 → 쪽 트리 3 → 쪽 4(REAL, 내용 6). 쪽 7(EVIL, 내용 8)은 쪽 트리 밖 */
const BODY: readonly Obj[] = [
  [2, 0, "<< /Type /Catalog /Pages 3 0 R >>"],
  [3, 0, "<< /Type /Pages /Kids [4 0 R] /Count 1 >>"],
  [4, 0, page(6)],
  [5, 0, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"],
  [6, 0, stream(content(RG_REAL))],
  [7, 0, page(8)],
  [8, 0, stream(content(RG_EVIL))],
];

export type LinearizedMode = "orphan" | "invalid" | "info";

/**
 * 선형화 사전(첫 객체, /O 7 — 쪽 트리 밖의 EVIL 쪽)을 둔 문서. length: 사전의 /L(다시 쓴 파일 길이와 같으면 PDF.js 가 그 사전을 믿는다).
 *  - orphan: 아무도 가리키지 않는 정상 객체(1 1 obj)
 *  - invalid: 아무도 가리키지 않는, pdf-lib 가 읽지 못하는 객체(1 0 obj, `/Foo bar`)
 *  - info: 트레일러 /Info 가 가리키는 정상 객체(닿는 사전 — 버리기로는 사라지지 않는다)
 */
export function linearizedDoc(mode: LinearizedMode, length: number): Uint8Array {
  const dict = `<< /Linearized 1 /L ${length} /H [ 1 1 ] /O 7 /E 1 /N 1 /T 1${mode === "invalid" ? " /Foo bar" : ""} >>`;
  return classic([[1, mode === "invalid" ? 0 : 1, dict], ...BODY], mode === "info" ? "/Info 1 1 R " : "");
}

export const RG_PASSWORD = "pw";

/** linearizedDoc("orphan") 에 열기 암호(AES-256)를 건 것 */
export async function linearizedEncryptedDoc(length: number): Promise<Uint8Array> {
  const doc = await PDFDocument.load(linearizedDoc("orphan", length), { updateMetadata: false });
  doc.encrypt({ userPassword: RG_PASSWORD, ownerPassword: "own", algorithm: "AES-256" } as never);
  return doc.save({ useObjectStreams: false, addDefaultPage: false });
}

/**
 * 닿지 않는 객체 9 의 날바이트 속에 가짜 객체 정의·교차 참조·트레일러를 넣고, 선형화 사전(/O 4)으로 PDF.js 를 복구 모드로 민다.
 *  - invalid: 객체 9 는 pdf-lib 가 읽지 못하는 객체(그 뒤 날바이트에 가짜가 이어진다)
 *  - stream: 객체 9 는 정상 고아 스트림이고 그 내용이 가짜
 */
export function recoveryDoc(variant: "invalid" | "stream", length: number): Uint8Array {
  const fake = `6 0 obj\n${stream(content(RG_EVIL))}\nxref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 10 /Root 2 0 R >>\nstartxref\n0\n%%EOF\n`;
  return classic([
    [1, 1, `<< /Linearized 1 /L ${length} /H [ 1 1 ] /O 4 /E 1 /N 1 /T 1 >>`],
    ...BODY.slice(0, 5),
    [9, 0, variant === "invalid" ? `<< /Foo bar >>\n${fake}` : `<< /Length ${fake.length} >>\nstream\n${fake}endstream`],
  ]);
}

/**
 * 무효가 된 객체 스트림 9 안의 객체를 쪽이 쓴다: 안쪽 10(링크 주석, pdf-lib 가 읽지 못함)과 12(쪽 자원 — 글꼴).
 * pdf-lib 는 객체 스트림 자신을 무효 객체로 두고 10·12 는 없는 객체가 된다(미정의 참조). 교차 참조 스트림 11.
 */
export function objectStreamInnerDoc(): Uint8Array {
  let t = "%PDF-1.7\n%\xe2\xe3\xcf\xd3\n";
  const off: Record<number, number> = {};
  const put = (n: number, b: string) => {
    off[n] = t.length;
    t += `${n} 0 obj\n${b}\nendobj\n`;
  };
  const real = content(RG_REAL);
  put(1, "<< /Type /Catalog /Pages 2 0 R >>");
  put(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  put(3, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources 12 0 R /Contents 4 0 R /Annots [10 0 R] >>");
  put(4, `<< /Length ${real.length} >>\nstream\n${real}endstream`);
  put(5, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const annot = "<< /Type /Annot /Subtype /Link /Rect [0 0 100 100] /A << /S /URI /URI (http://a.example/x) >> /Foo bar >>";
  const head = `10 0 12 ${annot.length + 1} `;
  const data = `${head}${annot} << /Font << /F1 5 0 R >> >>`;
  put(9, `<< /Type /ObjStm /N 2 /First ${head.length} /Length ${data.length} >>\nstream\n${data}\nendstream`);
  const rows: number[] = [];
  const row = (type: number, a: number, b: number) => rows.push(type, (a >>> 24) & 255, (a >>> 16) & 255, (a >>> 8) & 255, a & 255, (b >> 8) & 255, b & 255);
  row(0, 0, 65535);
  for (const n of [1, 2, 3, 4, 5]) row(1, off[n]!, 0);
  for (let n = 6; n <= 8; n++) row(0, 0, 0);
  row(1, off[9]!, 0);
  row(2, 9, 0);
  off[11] = t.length;
  row(1, off[11], 0);
  row(2, 9, 1);
  const raw = String.fromCharCode(...rows);
  t += `11 0 obj\n<< /Type /XRef /Size 13 /W [1 4 2] /Root 1 0 R /Length ${raw.length} >>\nstream\n${raw}\nendstream\nendobj\nstartxref\n${off[11]}\n%%EOF\n`;
  return textToBytes(t);
}

/** 무효 객체는 없고, 쪽의 /Annots 가 파일에 없는 객체 99 를 가리킨다(원본부터 그런 흔한 실수 — 막지 않는다) */
export function danglingRefDoc(): Uint8Array {
  return classic([...BODY.slice(0, 2), [4, 0, page(6).replace(/>>$/, "/Annots [99 0 R] >>")], ...BODY.slice(3, 5)]);
}

/** objectStreamInnerDoc 의 startxref 를 틀리게 해 교차 참조를 풀 수 없게 한 것(무효 객체가 객체 스트림이었는지를 사전으로 가린다) */
export function objectStreamInnerNoXrefDoc(): Uint8Array {
  const t = String.fromCharCode(...objectStreamInnerDoc());
  return textToBytes(t.replace(/startxref\n\d+/, "startxref\n7"));
}

/** objectStreamInnerNoXrefDoc 에서 객체 스트림 9 의 사전을 pdf-lib 도 해석기도 읽지 못하게(/Type /ObjStm 자리에 `/Foo bar`) 한 것 */
export function objectStreamUnreadableDictNoXrefDoc(): Uint8Array {
  const t = String.fromCharCode(...objectStreamInnerNoXrefDoc());
  return textToBytes(t.replace("<< /Type /ObjStm /N 2", "<< /Foo bar /N 2"));
}

/**
 * 편집 제한만 걸린(빈 열기 암호) 교차 참조 스트림 꼴 암호 문서의 쪽이 파일에 없는 객체 999 를 /Annots 로 가리킨다(과제 2b 재검토 I1).
 * pdf-lib 가 푸는 두 번째 읽기에서 교차 참조 스트림 자신이 늘 무효 객체가 되지만, 객체 스트림은 무효가 아니다 — 편집 가능으로 열려야 한다.
 */
export async function danglingEncryptedXrefStreamDoc(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const p = doc.addPage([300, 200]);
  p.node.set(PDFName.of("Resources"), ctx.obj({ Font: { F1: ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" })) } }));
  p.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(`BT /F1 18 Tf 20 100 Td (${RG_REAL}) Tj ET`)));
  p.node.set(PDFName.of("Annots"), ctx.obj([PDFRef.of(999, 0)]));
  doc.encrypt({ userPassword: "", ownerPassword: "owner-5678", permissions: { modifying: false } });
  return doc.save({ useObjectStreams: true, addDefaultPage: false });
}
