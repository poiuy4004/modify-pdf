// 시험 전용: 같은 번호 객체를 파일에 여러 번 정의한 문서(과제 2 검토 C1, 「화면과 엔진이 다른 문서를 읽는다」).
// pdf-lib 는 파일을 차례로 읽어 뒤에 나온 정의를 쓰고, PDF.js·poppler 는 교차 참조가 가리키는 정의를 쓴다.
//  - BLOCKED: 교차 참조가 가리키지 않는 자리에 미끼를 둔 문서. 엔진이 열면 structure-mismatch 여야 한다.
//    화면(PDF.js)의 1쪽 글자는 REAL_TEXT(암호 미끼는 SECRET_TEXT), 미끼를 따른 pdf-lib 가 다시 쓰면 다른 글자가 된다.
//  - ALLOWED: 정상적인 증분 갱신·hybrid·선형화 문서. 덧붙인 정의를 교차 참조가 가리키므로 두 해석기가 같은 문서를 본다.
//    1쪽 글자는 expectedText 그대로다.
// 파일은 시험 중에 만들고 저장소에 두지 않는다.
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { bytesToText, textToBytes } from "./adversarial-encrypt.ts";
import { appendSection, PDF_HEAD } from "./pdf-sections.ts";
import type { ObjBody } from "./pdf-sections.ts";

export const REAL_TEXT = "REAL TEXT";
export const DECOY_TEXT = "DECOY TEXT";
export const UPDATED_TEXT = "UPDATED TEXT";
export const SECRET_TEXT = "Secret plain text page 1";

export type BlockedName =
  | "T13a" // 미끼 /Encrypt 사전(AES-256, 다른 파일 키)을 %%EOF 뒤에
  | "T13b" // 같은 미끼를 교차 참조 표 바로 앞에 끼움(startxref 는 표를 가리킨다)
  | "content-after-eof" // 암호 없음: 내용 스트림 미끼를 %%EOF 뒤에
  | "content-before-xref" // 암호 없음: 내용 스트림 미끼를 표 바로 앞에
  | "objstm-shadow" // 파일에 그대로 놓인 쪽 객체를, 뒤에 덧붙인 객체 스트림 안의 미끼가 덮음
  | "objstm-twice" // 쪽 객체가 든 객체 스트림 자체를 같은 번호로 한 번 더 정의
  | "trailer-root"; // 객체 중복 없이, 교차 참조에 없는 트레일러가 미끼 카탈로그를 가리킴

export type AllowedName = "inc-table" | "inc-stream" | "inc-objstm" | "hybrid" | "linearized" | "inc-encrypted";

export const BLOCKED_NAMES: readonly BlockedName[] = [
  "T13a",
  "T13b",
  "content-after-eof",
  "content-before-xref",
  "objstm-shadow",
  "objstm-twice",
  "trailer-root",
];
export const ALLOWED_NAMES: readonly AllowedName[] = ["inc-table", "inc-stream", "inc-objstm", "hybrid", "linearized", "inc-encrypted"];

const content = (text: string) => {
  const ops = `BT /F1 18 Tf 20 100 Td (${text}) Tj ET`;
  return `<< /Length ${ops.length} >>\nstream\n${ops}\nendstream`;
};
const page = (contents: number) =>
  `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents ${contents} 0 R >>`;

// 1 카탈로그, 2 쪽 트리, 3 쪽, 4 글꼴, 5 내용
const CATALOG: ObjBody = [1, "<< /Type /Catalog /Pages 2 0 R >>"];
const PAGES: ObjBody = [2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>"];
const PAGE: ObjBody = [3, page(5)];
const FONT: ObjBody = [4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
const CONTENT: ObjBody = [5, content(REAL_TEXT)];
const PLAIN: readonly ObjBody[] = [CATALOG, PAGES, PAGE, FONT, CONTENT];
const ROOT = "/Root 1 0 R";

/** 교차 참조 표 문서 */
const plainTable = () => appendSection(PDF_HEAD, { objs: PLAIN, xref: "table", trailer: ROOT, size: 6 }, null);

/** 교차 참조 스트림 문서. 쪽 객체(3)는 객체 스트림 6 안에, 교차 참조 스트림은 7 */
const plainStream = () =>
  appendSection(
    PDF_HEAD,
    { objs: [CATALOG, PAGES, FONT, CONTENT], packed: { num: 6, objs: [PAGE] }, xref: "stream", trailer: ROOT, size: 8, xrefNum: 7 },
    null,
  );

const insertBeforeXref = (w: { text: string; xrefAt: number }, ins: string) => {
  const t = w.text.slice(0, w.xrefAt) + ins + w.text.slice(w.xrefAt);
  return t.replace(/startxref\n\d+/, `startxref\n${w.xrefAt + ins.length}`);
};

// ── 암호 미끼(T13): pdf-lib 로 암호 건 표 문서를 객체 본문으로 쪼개 다시 짠다(과제 2 검토의 재현 그대로) ──

export interface Split {
  objs: ObjBody[];
  trailer: string;
  encryptNum: number;
}

/** pdf-lib 로 암호(AES-256, 빈 열기 암호)를 건 한 쪽 문서를 객체 본문·트레일러 글로 쪼갠다(parser-gaps.ts 도 쓴다) */
export async function encryptedSplit(ownerPassword: string): Promise<Split> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const pg = doc.addPage([300, 200]);
  const font = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" }));
  pg.node.set(PDFName.of("Resources"), ctx.obj({ Font: { F1: font } }));
  // 필터 없는 내용 스트림(풀어 보기가 볼 것이 없게)
  pg.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(`BT /F1 18 Tf 20 100 Td (${SECRET_TEXT}) Tj ET`)));
  doc.encrypt({ userPassword: "", ownerPassword, algorithm: "AES-256" });
  const text = bytesToText(await doc.save({ useObjectStreams: false, addDefaultPage: false }));
  const xrefAt = Number(/startxref\s+(\d+)/.exec(text.slice(text.lastIndexOf("startxref")))?.[1]);
  const objs: ObjBody[] = [];
  for (const m of text.slice(0, xrefAt).matchAll(/(?:^|\n)(\d+) 0 obj\n?/g)) {
    const start = m.index + m[0].length;
    objs.push([Number(m[1]), text.slice(start, text.indexOf("endobj", start)).replace(/\s+$/, "")]);
  }
  const t = text.indexOf("trailer", xrefAt);
  const dict = text.slice(t + "trailer".length, text.indexOf("startxref", t)).trim();
  const trailer = dict.slice(2, -2).replace(/\/Size \d+/, "");
  const enc = /\/Encrypt (\d+) 0 R/.exec(trailer);
  if (enc === null) throw new Error("암호 사전 참조를 찾지 못했습니다");
  objs.sort((a, b) => a[0] - b[0]);
  return { objs, trailer, encryptNum: Number(enc[1]) };
}

async function encryptDecoy(where: "after-eof" | "before-xref"): Promise<string> {
  const real = await encryptedSplit("owner-5678");
  const other = await encryptedSplit("another-owner"); // 같은 방식, 다른 파일 키
  const decoy = other.objs.find(([n]) => n === other.encryptNum)?.[1];
  if (decoy === undefined) throw new Error("미끼 사전이 없습니다");
  const size = Math.max(...real.objs.map(([n]) => n)) + 1;
  const w = appendSection(PDF_HEAD, { objs: real.objs, xref: "table", trailer: real.trailer, size }, null);
  const ins = `${real.encryptNum} 0 obj\n${decoy}\nendobj\n`;
  return where === "after-eof" ? w.text + ins : insertBeforeXref(w, ins);
}

// ── 그 밖의 미끼 ──

function blockedText(name: Exclude<BlockedName, "T13a" | "T13b">): string {
  switch (name) {
    case "content-after-eof":
      return plainTable().text + `5 0 obj\n${content(DECOY_TEXT)}\nendobj\n`;
    case "content-before-xref":
      return insertBeforeXref(plainTable(), `5 0 obj\n${content(DECOY_TEXT)}\nendobj\n`);
    case "objstm-shadow": {
      // 교차 참조 없이 덧붙인 객체 스트림 9 안에 미끼 쪽 3(내용 8)
      const base = plainTable().text;
      const w = appendSection("", { objs: [[8, content(DECOY_TEXT)]], packed: { num: 9, objs: [[3, page(8)]] }, xref: "stream", trailer: ROOT, size: 11, xrefNum: 10 }, null);
      return base + w.text.slice(0, w.text.indexOf("10 0 obj"));
    }
    case "objstm-twice": {
      // 객체 스트림 6 을 한 번 더 정의(미끼 쪽 3 → 내용 8)
      const base = plainStream().text;
      const w = appendSection("", { objs: [[8, content(DECOY_TEXT)]], packed: { num: 6, objs: [[3, page(8)]] }, xref: "stream", trailer: ROOT, size: 11, xrefNum: 10 }, null);
      return base + w.text.slice(0, w.text.indexOf("10 0 obj"));
    }
    case "trailer-root": {
      // 미끼 카탈로그 10 → 쪽 트리 11 → 쪽 12 → 내용 13. 같은 번호 객체는 없다
      const decoy: ObjBody[] = [
        [10, "<< /Type /Catalog /Pages 11 0 R >>"],
        [11, "<< /Type /Pages /Kids [12 0 R] /Count 1 >>"],
        [12, page(13).replace("/Parent 2 0 R", "/Parent 11 0 R")],
        [13, content(DECOY_TEXT)],
      ];
      return plainTable().text + decoy.map(([n, b]) => `${n} 0 obj\n${b}\nendobj\n`).join("") + "trailer\n<< /Root 10 0 R /Size 14 >>\n";
    }
  }
}

export async function blockedDoc(name: BlockedName): Promise<Uint8Array> {
  if (name === "T13a") return textToBytes(await encryptDecoy("after-eof"));
  if (name === "T13b") return textToBytes(await encryptDecoy("before-xref"));
  return textToBytes(blockedText(name));
}

/** 정상 문서의 1쪽 글자 */
export const ALLOWED_TEXT: Readonly<Record<AllowedName, string>> = {
  "inc-table": UPDATED_TEXT,
  "inc-stream": UPDATED_TEXT,
  "inc-objstm": UPDATED_TEXT,
  hybrid: UPDATED_TEXT,
  linearized: REAL_TEXT,
  "inc-encrypted": SECRET_TEXT,
};

/**
 * 선형화 문서: 선형화 사전(10)과 첫 쪽 교차 참조가 앞에, 주 교차 참조가 끝에. 숫자는 10자리로 채워 길이가 바뀌지 않게 한다.
 * /T 는 규격대로 주 교차 참조의 첫 항목 앞 공백 자리, 첫 쪽 트레일러의 /Prev 는 주 교차 참조 위치.
 */
function linearized(): string {
  const p10 = (n: number) => String(n).padStart(10, "0");
  const build = (len: number, mainAt: number, firstAt: number) => {
    let out = PDF_HEAD;
    const at10 = out.length;
    out += `10 0 obj\n<< /Linearized 1 /L ${p10(len)} /H [ 1 1 ] /O 3 /E 1 /N 1 /T ${p10(mainAt + "xref\n0 6".length)} >>\nendobj\n`;
    const first = out.length;
    out += `xref\n10 1\n${p10(at10)} 00000 n \ntrailer\n<< /Size 11 ${ROOT} /Prev ${p10(mainAt)} >>\nstartxref\n0\n%%EOF\n`;
    const offsets = new Map<number, number>();
    for (const [n, b] of PLAIN) {
      offsets.set(n, out.length);
      out += `${n} 0 obj\n${b}\nendobj\n`;
    }
    const main = out.length;
    out += "xref\n0 6\n0000000000 65535 f \n";
    for (let n = 1; n <= 5; n++) out += `${p10(offsets.get(n) ?? 0)} 00000 n \n`;
    out += `trailer\n<< /Size 6 >>\nstartxref\n${p10(firstAt)}\n%%EOF\n`;
    return { out, main, first };
  };
  let r = build(0, 0, 0);
  r = build(r.out.length, r.main, r.first);
  return build(r.out.length, r.main, r.first).out;
}

/** 암호 문서(AES-256, 빈 열기 암호)에 객체 없는 증분 갱신을 덧붙인 것 — 트레일러가 둘이고 둘 다 /Encrypt 를 가리킨다 */
async function encryptedIncrement(): Promise<string> {
  const real = await encryptedSplit("owner-5678");
  const size = Math.max(...real.objs.map(([n]) => n)) + 1;
  const w = appendSection(PDF_HEAD, { objs: real.objs, xref: "table", trailer: real.trailer, size }, null);
  return appendSection(w.text, { objs: [], xref: "table", trailer: real.trailer, size }, w.xrefAt).text;
}

function allowedText(name: Exclude<AllowedName, "inc-encrypted">): string {
  const updated: ObjBody = [5, content(UPDATED_TEXT)];
  switch (name) {
    case "inc-table": {
      const b = plainTable();
      return appendSection(b.text, { objs: [updated], xref: "table", trailer: ROOT, size: 6 }, b.xrefAt).text;
    }
    case "inc-stream": {
      // 객체 스트림 안에 있던 쪽 3 을 파일에 그대로 놓인 새 정의로, 내용 5 도 새로
      const b = plainStream();
      const objs: ObjBody[] = [[3, page(5).replace("300 200", "300 201")], updated];
      // 덧붙인 교차 참조 스트림은 실제 문서처럼 PNG 예측 + FlateDecode
      return appendSection(b.text, { objs, xref: "stream", trailer: ROOT, size: 9, xrefNum: 8, predicted: true }, b.xrefAt).text;
    }
    case "inc-objstm": {
      // 파일에 그대로 놓였던 쪽 3 을 새 객체 스트림 7 안의 정의로(내용 6), 교차 참조 스트림 8
      const b = plainTable();
      const spec = { objs: [[6, content(UPDATED_TEXT)]] as ObjBody[], packed: { num: 7, objs: [[3, page(6)]] as ObjBody[] } };
      return appendSection(b.text, { ...spec, xref: "stream", trailer: ROOT, size: 9, xrefNum: 8 }, b.xrefAt).text;
    }
    case "hybrid": {
      // 표 구역 + /XRefStm: 쪽 3 은 객체 스트림 7 안, 새 내용 6 과 객체 스트림은 표에
      const b = plainTable();
      const spec = { objs: [[6, content(UPDATED_TEXT)]] as ObjBody[], packed: { num: 7, objs: [[3, page(6)]] as ObjBody[] } };
      return appendSection(b.text, { ...spec, xref: "hybrid", trailer: ROOT, size: 9, xrefNum: 8 }, b.xrefAt).text;
    }
    case "linearized":
      return linearized();
  }
}

/** inc-encrypted 는 빈 열기 암호("")로 연다 */
export async function allowedDoc(name: AllowedName): Promise<Uint8Array> {
  return textToBytes(name === "inc-encrypted" ? await encryptedIncrement() : allowedText(name));
}
