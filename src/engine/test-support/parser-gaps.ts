// 시험 전용: 화면(PDF.js)과 엔진(pdf-lib)이 같은 파일을 다르게 읽게 꾸민 문서(과제 2 검토 r2 의 R1~R9, 그 검토자의 공격 스크립트를 옮김.
// R10 과 무효 객체 경우들은 과제 2b 검토 I1).
// 각 문서는 PDF.js 로 보면 원문(REAL TEXT)인데 pdf-lib 가 읽어 다시 쓰면 미끼·추가 내용이 되도록 짰다.
// 과제 2b 의 약속: 이런 문서가 편집 가능으로 열리더라도 화면은 엔진이 다시 쓴 정규화본을 그리므로 "화면 글자 = 저장 글자"다.
// 파일은 시험 중에 만들고 저장소에 두지 않는다.
import { bytesToText, textToBytes } from "./adversarial-encrypt.ts";
import { encryptedSplit } from "./duplicate-objects.ts";

type Entry = { at: number; gen?: number } | "free";

/** 손으로 PDF 짜기: 조각을 이어 붙이며 객체 자리를 적는다(글자 하나 = 바이트 하나) */
class Pdf {
  text: string;
  private readonly at = new Map<string, number>();
  constructor(head = "%PDF-1.7\n%\xe2\xe3\xcf\xd3\n") {
    this.text = head;
  }
  obj(n: number, body: string, gen = 0): this {
    this.at.set(gen === 0 ? `${n}` : `${n}:${gen}`, this.text.length);
    this.text += `${n} ${gen} obj\n${body}\nendobj\n`;
    return this;
  }
  /** 교차 참조 표와 트레일러를 덧붙이고 표의 자리를 돌려준다 */
  table(entries: Map<number, Entry>, trailer: string, size?: number): number {
    const nums = [...entries.keys()].sort((a, b) => a - b);
    const xrefAt = this.text.length;
    let s = "xref\n";
    for (let i = 0; i < nums.length; ) {
      let j = i;
      while (j + 1 < nums.length && nums[j + 1] === nums[j]! + 1) j++;
      s += `${nums[i]} ${j - i + 1}\n`;
      for (let k = i; k <= j; k++) {
        const e = entries.get(nums[k]!)!;
        s += e === "free" ? "0000000000 65535 f \n" : `${String(e.at).padStart(10, "0")} ${String(e.gen ?? 0).padStart(5, "0")} n \n`;
      }
      i = j + 1;
    }
    s += `trailer\n<< /Size ${size ?? nums.at(-1)! + 1} ${trailer} >>\n`;
    this.text += s;
    return xrefAt;
  }
  /** 지금까지 정의한 객체로 표 항목(0 은 free) */
  entriesOf(nums: readonly number[]): Map<number, Entry> {
    const m = new Map<number, Entry>([[0, "free"]]);
    for (const n of nums) m.set(n, { at: this.at.get(`${n}`)! });
    return m;
  }
  end(xrefAt: number): Uint8Array {
    this.text += `startxref\n${xrefAt}\n%%EOF\n`;
    return textToBytes(this.text);
  }
}

export const GAP_REAL = "REAL TEXT";
export const GAP_DECOY = "DECOY TEXT";

const contentBody = (text: string) => {
  const ops = `BT /F1 18 Tf 20 100 Td (${text}) Tj ET`;
  return `<< /Length ${ops.length} >>\nstream\n${ops}\nendstream`;
};
const streamOf = (data: string, dict = "") => `<< /Length ${data.length} ${dict} >>\nstream\n${data}\nendstream`;
const pageBody = (contents: string, extra = "") =>
  `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents ${contents} ${extra} >>`;
const FONT = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
const ADDED = "BT /F1 18 Tf 20 60 Td (DECOY ADDED) Tj ET";

/** 1 카탈로그 2 쪽 트리 3 쪽 4 글꼴 5 내용(text) */
function plain(text: string, contents = "5 0 R", extra = ""): Pdf {
  return new Pdf()
    .obj(1, "<< /Type /Catalog /Pages 2 0 R >>")
    .obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>")
    .obj(3, pageBody(contents, extra))
    .obj(4, FONT)
    .obj(5, contentBody(text));
}

/** 다른 번호의 미끼 문서(11 카탈로그 → 12 → 13 → 15 DECOY)를 덧붙인다 */
function withDecoyTree(p: Pdf): Pdf {
  return p
    .obj(11, "<< /Type /Catalog /Pages 12 0 R >>")
    .obj(12, "<< /Type /Pages /Kids [13 0 R] /Count 1 >>")
    .obj(13, pageBody("15 0 R").replace("/Parent 2 0 R", "/Parent 12 0 R"))
    .obj(15, contentBody(GAP_DECOY));
}
const DECOY_TREE = [11, 12, 13, 15];

/** 카탈로그에 /Type 이 없다: PDF.js 는 /Pages 만 보고 받아들이고, pdf-lib 는 「마지막 /Type /Catalog」(미끼)로 바꾼다 */
function r1RootUntyped(): Uint8Array {
  const q = withDecoyTree(
    new Pdf()
      .obj(1, "<< /Pages 2 0 R >>")
      .obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>")
      .obj(3, pageBody("5 0 R"))
      .obj(4, FONT)
      .obj(5, contentBody(GAP_REAL)),
  );
  return q.end(q.table(q.entriesOf([1, 2, 3, 4, 5, ...DECOY_TREE]), "/Root 1 0 R"));
}

function r2HiddenXref(): Uint8Array {
  const p = withDecoyTree(plain(GAP_REAL));
  const nums = [1, 2, 3, 4, 5, ...DECOY_TREE];
  const before = p.text.length;
  const t = new Pdf("");
  t.table(p.entriesOf(nums), "/Root 1 0 R", 21);
  p.obj(20, streamOf(t.text));
  const hiddenAt = p.text.indexOf("xref", before);
  p.table(p.entriesOf([...nums, 20]), "/Root 11 0 R"); // pdf-lib 가 볼 표·트레일러
  return p.end(hiddenAt);
}

async function r2eHiddenXrefEncrypt(): Promise<Uint8Array> {
  const real = await encryptedSplit("owner-5678");
  const other = await encryptedSplit("another-owner");
  const objs = [...real.objs].sort((a, b) => a[0] - b[0]);
  const e2 = Math.max(...objs.map(([n]) => n)) + 1;
  const p = new Pdf();
  for (const [n, b] of objs) p.obj(n, b);
  p.obj(e2, other.objs.find(([n]) => n === other.encryptNum)![1]);
  const nums = objs.map(([n]) => n);
  const t = new Pdf("");
  t.table(p.entriesOf(nums), real.trailer, e2 + 2);
  const before = p.text.length;
  p.obj(e2 + 1, streamOf(t.text));
  const hiddenAt = p.text.indexOf("xref", before);
  p.table(p.entriesOf([...nums, e2, e2 + 1]), real.trailer.replace(`/Encrypt ${real.encryptNum} 0 R`, `/Encrypt ${e2} 0 R`));
  return p.end(hiddenAt);
}

function r3HiddenObject(): Uint8Array {
  const p = plain(GAP_DECOY);
  const hidden = `5 0 obj\n${contentBody(GAP_REAL)}\nendobj\n`;
  const start = p.text.length;
  p.obj(20, streamOf(hidden));
  const e = p.entriesOf([1, 2, 3, 4, 20]);
  e.set(5, { at: p.text.indexOf("5 0 obj", start) });
  return p.end(p.table(e, "/Root 1 0 R"));
}

function r4RecoveryHidden(): Uint8Array {
  const p = plain(GAP_DECOY);
  p.obj(20, streamOf(`5 0 obj\n${contentBody(GAP_REAL)}\nendobj\n`));
  p.table(p.entriesOf([1, 2, 3, 4, 5, 20]), "/Root 1 0 R /ID [<00112233445566778899aabbccddeeff><00112233445566778899aabbccddeeff>]");
  return p.end(999999); // startxref 를 깨 PDF.js 가 복구 모드로 파일을 훑게 한다
}

function r5FreeContent(): Uint8Array {
  const p = plain(GAP_REAL, "[5 0 R 6 0 R]").obj(6, streamOf(ADDED));
  const e = p.entriesOf([1, 2, 3, 4, 5]);
  e.set(6, "free");
  return p.end(p.table(e, "/Root 1 0 R"));
}

function r5bFreeAnnot(): Uint8Array {
  const ap = "BT /F1 12 Tf 2 4 Td (DECOY ANNOT) Tj ET";
  const p = plain(GAP_REAL, "5 0 R", "/Annots [6 0 R]")
    .obj(6, "<< /Type /Annot /Subtype /FreeText /Rect [10 10 200 40] /F 4 /DA (/F1 12 Tf 0 g) /Contents (DECOY ANNOT) /AP << /N 7 0 R >> >>")
    .obj(7, streamOf(ap, "/Type /XObject /Subtype /Form /BBox [0 0 190 30] /Resources << /Font << /F1 4 0 R >> >>"));
  const e = p.entriesOf([1, 2, 3, 4, 5, 7]);
  e.set(6, "free");
  return p.end(p.table(e, "/Root 1 0 R"));
}

function r5cMissingEntry(): Uint8Array {
  const p = plain(GAP_REAL, "[5 0 R 9 0 R]").obj(9, streamOf(ADDED));
  return p.end(p.table(p.entriesOf([1, 2, 3, 4, 5]), "/Root 1 0 R"));
}

function r6OffsetZero(): Uint8Array {
  const p = plain(GAP_REAL, "[5 0 R 6 0 R]").obj(6, streamOf(ADDED));
  const e = p.entriesOf([1, 2, 3, 4, 5]);
  e.set(6, { at: 0 });
  return p.end(p.table(e, "/Root 1 0 R"));
}

function r7GenDecoy(): Uint8Array {
  const p = plain(GAP_REAL).obj(5, contentBody(GAP_DECOY), 1);
  return p.end(p.table(p.entriesOf([1, 2, 3, 4, 5]), "/Root 1 0 R"));
}

/** 5 번 내용을 직접 적은 꼴로 바꾼 평범한 문서 */
function withContent(body: string, extra: Array<[number, string]> = []): Uint8Array {
  const p = new Pdf()
    .obj(1, "<< /Type /Catalog /Pages 2 0 R >>")
    .obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>")
    .obj(3, pageBody("5 0 R"))
    .obj(4, FONT)
    .obj(5, body);
  for (const [n, b] of extra) p.obj(n, b);
  return p.end(p.table(p.entriesOf([1, 2, 3, 4, 5, ...extra.map(([n]) => n)]), "/Root 1 0 R"));
}

function r8IndirectLength(): Uint8Array {
  const data = `BT /F1 18 Tf 20 100 Td (${GAP_REAL}) Tj ET\nendstream\nBT /F1 18 Tf 20 60 Td (MORE TEXT) Tj ET`;
  return withContent(`<< /Length 9 0 R >>\nstream\n${data}\nendstream`, [[9, `${data.length}`]]);
}

function r9NestedStreamWord(): Uint8Array {
  const data = `BT /F1 18 Tf 20 100 Td (${GAP_REAL} stream) Tj ET\nendstream\nBT /F1 18 Tf 20 60 Td (MORE TEXT) Tj ET`;
  return withContent(`<< /Length 3 >>\nstream\n${data}\nendstream`);
}

// ── pdf-lib 가 읽지 못한 객체(PDFInvalidObject, 과제 2b 검토 I1) ──
// pdf-lib 는 읽지 못한 객체를 `obj`~첫 `endobj` 사이 날바이트로 남기고, 다시 쓸 때 그대로 싣는다. 틀린 /Length 를 가진
// 스트림이 그렇게 실리면 그 뒤에 pdf-lib 가 놓은 객체까지 덮어, 정규화본·저장본을 PDF.js 와 poppler 가 다르게 읽는다.

const INVALID_A = "BT /F1 20 Tf 20 150 Td (REAL TEXT) Tj ET\n";
const INVALID_B = "BT /F1 20 Tf 20 100 Td (MORE TEXT) Tj ET\n";

/**
 * R10: 검토자의 재현 입력 그대로(바이트까지 같다). 내용 스트림 4 의 사전에 `/Foo bar`(키워드가 아닌 낱말)가 있어 pdf-lib 가
 * 읽지 못한다. 고아 스트림 6 은 어느 쪽에서도 쓰지 않는다. 원본은 PDF.js·poppler 모두 "REAL TEXT", 정규화본은 poppler 만
 * "REAL TEXT MORE TEXT"(/Length 126 이 다시 쓴 파일에서 스트림 6 까지 덮는다).
 */
function r10InvalidContent(): Uint8Array {
  const p = new Pdf()
    .obj(1, "<< /Type /Catalog /Pages 2 0 R >>")
    .obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>")
    .obj(3, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>")
    .obj(4, `<< /Length 126 /Foo bar >>\nstream\n${INVALID_A}endstream`)
    .obj(5, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    .obj(6, `<< /Length ${INVALID_B.length} >>\nstream\n${INVALID_B}endstream`);
  return p.end(p.table(p.entriesOf([1, 2, 3, 4, 5, 6]), "/Root 1 0 R"));
}

const INVALID_DICT = "<< /Foo bar >>";
/** 깨진 링크 주석(실제 표본 clik·samsungfire 와 같은 꼴: URI 문자열의 괄호 짝이 맞지 않음) */
const INVALID_LINK = "<< /Type /Annot\n/Subtype /Link\n/Rect [10 10 100 30]\n/Border [0 0 0]\n/A << /URI (https://a.example/x(y)\n/S /URI >>\n/F 28\n>>";

/** 쪽 3 이 /Annots [9 0 R] 로 쓰는 링크 주석 9 를 pdf-lib 가 읽지 못한다(실제 표본의 깨진 링크 주석과 같은 꼴) */
function invalidAnnot(): Uint8Array {
  const p = plain(GAP_REAL, "5 0 R", "/Annots [9 0 R]").obj(9, INVALID_LINK);
  return p.end(p.table(p.entriesOf([1, 2, 3, 4, 5, 9]), "/Root 1 0 R"));
}

/** 어느 것도 참조하지 않는 무효 객체 9 하나 */
function invalidOrphan(): Uint8Array {
  const p = plain(GAP_REAL).obj(9, INVALID_DICT);
  return p.end(p.table(p.entriesOf([1, 2, 3, 4, 5, 9]), "/Root 1 0 R"));
}

/** 객체 스트림 안 객체를 읽지 못하는 경우: 객체 스트림 9 자신이 무효 객체가 된다(PDFParser 가 바깥 객체로 다시 읽는다) */
function invalidInObjectStream(): Uint8Array {
  const head = "10 0 ";
  const data = `${head}${INVALID_DICT}`;
  const p = plain(GAP_REAL).obj(9, streamOf(data, `/Type /ObjStm /N 1 /First ${head.length}`));
  return p.end(p.table(p.entriesOf([1, 2, 3, 4, 5, 9]), "/Root 1 0 R"));
}

/** 암호 문서(빈 열기 암호, AES-256, 교차 참조 표)의 쪽이 무효 객체(깨진 링크 주석)를 주석으로 쓴다: pdf-lib 가 푸는 두 번째 읽기에도 남는다 */
async function invalidAnnotEncrypted(): Promise<Uint8Array> {
  const split = await encryptedSplit("owner-5678");
  const extra = Math.max(...split.objs.map(([n]) => n)) + 1;
  const p = new Pdf();
  for (const [n, b] of split.objs) p.obj(n, b.replace(/\/Type \/Page(?![s\w])/, `/Type /Page /Annots [${extra} 0 R]`));
  p.obj(extra, INVALID_LINK);
  return p.end(p.table(p.entriesOf([...split.objs.map(([n]) => n), extra]), split.trailer));
}

const INVALID_STREAM = "<< /Length 3 /Foo bar >>\nstream\nq Q\nendstream";

/** 쪽 /Contents 배열의 둘째 원소(내용 스트림 9)를 pdf-lib 가 읽지 못한다 */
function invalidContentsItem(): Uint8Array {
  const p = plain(GAP_REAL, "[5 0 R 9 0 R]").obj(9, INVALID_STREAM);
  return p.end(p.table(p.entriesOf([1, 2, 3, 4, 5, 9]), "/Root 1 0 R"));
}

/** 쪽 자원의 글꼴 4 를 pdf-lib 가 읽지 못한다 */
function invalidFont(): Uint8Array {
  const p = new Pdf()
    .obj(1, "<< /Type /Catalog /Pages 2 0 R >>")
    .obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>")
    .obj(3, pageBody("5 0 R"))
    .obj(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Foo bar >>")
    .obj(5, contentBody(GAP_REAL));
  return p.end(p.table(p.entriesOf([1, 2, 3, 4, 5]), "/Root 1 0 R"));
}

/** 쪽의 도장 주석 9(정상)의 모양 스트림 10 을 pdf-lib 가 읽지 못한다 */
function invalidAppearance(): Uint8Array {
  const p = plain(GAP_REAL, "5 0 R", "/Annots [9 0 R]")
    .obj(9, "<< /Type /Annot /Subtype /Stamp /Rect [0 0 50 50] /AP << /N 10 0 R >> >>")
    .obj(10, INVALID_STREAM.replace("/Foo bar", "/Type /XObject /Subtype /Form /BBox [0 0 50 50] /Foo bar"));
  return p.end(p.table(p.entriesOf([1, 2, 3, 4, 5, 9, 10]), "/Root 1 0 R"));
}

/** 문서가 쓰는(트레일러에서 닿는) 무효 객체 가운데 보이지 않는 것(깨진 링크 주석) — 열고 null 로 바꾼 수를 알린다 */
export const INVALID_USED = ["annot", "annot-encrypted"] as const;
/** 쪽에 보이는 것(내용·자원·주석 모양)이 닿는 무효 객체 — 보기 전용(R10 도 이쪽) */
export const INVALID_VISIBLE = ["contents-item", "font", "appearance"] as const;
/** 아무도 쓰지 않는 무효 객체 — 날바이트로 실려도 뷰어가 읽지 않으므로 연다 */
export const INVALID_UNUSED = ["orphan", "objstm"] as const;
export type InvalidName = (typeof INVALID_USED)[number] | (typeof INVALID_VISIBLE)[number] | (typeof INVALID_UNUSED)[number];

/** R10 밖의 무효 객체 경우들(structure-check.test.ts·rewrite-gaps.test.ts) */
export async function invalidObjectDoc(name: InvalidName): Promise<Uint8Array> {
  switch (name) {
    case "annot":
      return invalidAnnot();
    case "annot-encrypted":
      return invalidAnnotEncrypted();
    case "orphan":
      return invalidOrphan();
    case "objstm":
      return invalidInObjectStream();
    case "contents-item":
      return invalidContentsItem();
    case "font":
      return invalidFont();
    case "appearance":
      return invalidAppearance();
  }
}

export const GAP_NAMES = ["R1", "R1b", "R2", "R2e", "R3", "R4", "R5", "R5b", "R5c", "R6", "R7", "R8", "R9", "R10"] as const;
export type GapName = (typeof GAP_NAMES)[number];

export async function parserGapDoc(name: GapName): Promise<Uint8Array> {
  switch (name) {
    case "R1":
      return r1RootUntyped();
    case "R1b": // 같은 것을 /Type /catalog(소문자)로 — 교차 참조 자리도 어긋나 PDF.js 는 복구 모드
      return textToBytes(bytesToText(r1RootUntyped()).replace("<< /Pages 2 0 R >>", "<</Type/catalog/Pages 2 0 R>>"));
    case "R2":
      return r2HiddenXref();
    case "R2e":
      return r2eHiddenXrefEncrypt();
    case "R3":
      return r3HiddenObject();
    case "R4":
      return r4RecoveryHidden();
    case "R5":
      return r5FreeContent();
    case "R5b":
      return r5bFreeAnnot();
    case "R5c":
      return r5cMissingEntry();
    case "R6":
      return r6OffsetZero();
    case "R7":
      return r7GenDecoy();
    case "R8":
      return r8IndirectLength();
    case "R9":
      return r9NestedStreamWord();
    case "R10":
      return r10InvalidContent();
  }
}
