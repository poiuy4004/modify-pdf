// 암호를 다시 건 저장에서 문자열도 암호화한다(엔진 고침 5 — @cantoo/pdf-lib 2.11.1 결함 우회).
//
// 결함(설치본 소스로 확인 — core/writers/PDFWriter.js encrypt, PDFStreamWriter.js computeBufferSize): encrypt() 뒤 저장은 파일에
// 그대로 놓는 간접 객체마다 writer.encrypt(ref, object, security) 를 부르는데, 그 함수는 스트림 내용만 암호화하고 문자열은 평문으로 둔다
// (pdf-lib 에 문자열을 암호화하는 곳이 없다). 객체 스트림 안 객체는 객체 스트림째 암호화되므로 맞지만(규격상 그 안 문자열은 따로
// 암호화하지 않는다), 객체 스트림에 넣지 않는 것 — 카탈로그(/Lang 등)·쪽·쪽 트리·스트림 사전·서명 사전·세대 0 이 아닌 객체, 그리고
// 객체 스트림 없이 쓸 때(PDF/A-1 등)는 모든 객체 — 의 문자열은 뷰어가 "풀어" 엉뚱한 값을 본다. 1단계부터 있던 결함이다.
// pdf-lib 가 암호를 건 파일(arxiv 재현 입력)도 같은 까닭으로 문자열이 평문이다.
//
// 우회: 엔진의 저장(saveRewrite — rewrite-io.ts)이 고른 문서(context)에 한해, 저장이 만드는 writer 의 encrypt 를 덧씌워 그 객체의
// **저장 시점 사본**을 만든다 — 모든 문자열(리터럴·16진, 스트림 사전 포함)을 그 객체 열쇠의 암호 함수(pdf-lib 의 security.getEncryptFn —
// 스트림과 같은 함수: 규격 7.6.2 알고리즘 1, /StrF = /StmF = /StdCF)로 암호화한 16진 문자열로, 스트림이면 내용도 같은 함수로 암호화한다.
// writer 는 저장하는 동안 context.enumerateIndirectObjects() 가 준 [ref, 객체] 짝을 들고 크기 계산·쓰기를 하므로, 그 짝의 객체를 사본으로
// 바꿔 넣는다(엔진 마무리 — fix5 검토 Minor 2·3):
//  - 메모리 문서는 평문 그대로다(pdf-lib 의 스트림 암호화도 제자리 대신 사본으로) → 같은 문서를 두 번 저장해도, 같은 문자열 인스턴스·같은
//    사전을 여러 객체 번호가 나눠 써도 객체마다 자기 열쇠로 한 번씩만 암호화된다(제자리 고침은 이중 암호화로 값을 깨고, AES 는 크기가
//    어긋나 파일이 잘렸다).
//  - 세대 0 이 아닌 간접 문자열 객체(writer 가 객체 스트림 밖에 둔다)도 16진 암호문 사본으로 바꿔 적는다.
// 암호 사전(트레일러 /Encrypt)은 그대로 두고, 객체 스트림에 든 객체는 writer 가 encrypt 를 부르지 않으므로 손대지 않는다. writer 가 저장
// 중에 새로 만든 객체 스트림(우리 목록에 없음)만 원래 encrypt 로 제자리에서 암호화한다(저장이 끝나면 지워지는 객체다).
// 갈고리가 실제로 돌았는지 확인한다(Minor 4): 저장이 끝났는데 목록의 객체를 한 번도 처리하지 않았으면(암호 사전은 늘 객체 스트림 밖이라
// 반드시 지나간다 — 문자열이 없는 문서도) 설치본 모양이 바뀐 것이므로 결과를 버리고 오류로 멈춘다. 감싸는 자리는 save() 가 부르는
// 공개 정적 속성 PDFWriter/PDFStreamWriter.forContext 다.
import { PDFArray, PDFDict, PDFHexString, PDFObjectStream, PDFRawStream, PDFStream, PDFStreamWriter, PDFString, PDFWriter } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject, PDFRef } from "@cantoo/pdf-lib";
import { EngineError } from "./errors.ts";

type EncryptFn = (bytes: Uint8Array) => Uint8Array;
interface Security {
  getEncryptFn(obj: number, gen: number): EncryptFn;
}
interface WriterInternals {
  context: PDFContext;
  encrypt(ref: PDFRef, object: PDFObject, security: Security): void;
}
type Entry = [PDFRef, PDFObject];

const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const shapeError = (what: string): EngineError => new EngineError("internal", `pdf-lib ${what}의 모양이 달라 암호 문서의 문자열을 암호화할 수 없습니다`);

/** 사전의 사본(값마다 문자열을 암호문으로). 원본은 고치지 않는다 */
function encryptedDict(o: PDFDict, enc: EncryptFn, ctx: PDFContext): PDFDict {
  const copy = PDFDict.withContext(ctx);
  for (const [k, v] of o.entries()) copy.set(k, encryptedValue(v, enc, ctx));
  return copy;
}

/** 직접 값 하나에서 문자열을 암호문(16진)으로 바꾼 값. 바꿀 것이 없으면 같은 값(원본은 어느 경우에도 고치지 않는다) */
function encryptedValue(o: PDFObject, enc: EncryptFn, ctx: PDFContext): PDFObject {
  if (o instanceof PDFString || o instanceof PDFHexString) return PDFHexString.of(hex(enc(o.asBytes())));
  if (o instanceof PDFArray) {
    const items = o.asArray().map((x) => encryptedValue(x, enc, ctx));
    if (items.every((x, i) => x === o.get(i))) return o;
    const copy = PDFArray.withContext(ctx);
    for (const x of items) copy.push(x);
    return copy;
  }
  if (o instanceof PDFDict) {
    const copy = encryptedDict(o, enc, ctx);
    return copy.entries().every(([k, v]) => v === o.get(k)) ? o : copy;
  }
  return o;
}

/** 파일에 그대로 놓는 간접 객체 하나의 암호화한 사본(스트림은 사전 사본 + 암호화한 내용 — pdf-lib encrypt 와 같은 getContents) */
function encryptedObject(ref: PDFRef, object: PDFObject, security: Security, ctx: PDFContext): PDFObject {
  const enc = security.getEncryptFn(ref.objectNumber, ref.generationNumber);
  if (object instanceof PDFStream) return PDFRawStream.of(encryptedDict(object.dict, enc, ctx), enc(object.getContents()));
  return encryptedValue(object, enc, ctx);
}

/** 저장 하나의 기록: writer 가 받은 [ref, 객체] 짝(ref 마다 — 목록을 여러 번 받았으면 모두)과 처리한 객체 수 */
interface SaveRun {
  readonly entries: Map<PDFRef, Entry[]>;
  handled: number;
}

const runs = new WeakMap<PDFContext, SaveRun>();
let installed: boolean | null = null;

function hookWriter(writer: WriterInternals): void {
  const encrypt = writer.encrypt;
  if (typeof encrypt !== "function") throw shapeError("writer ");
  writer.encrypt = function (this: WriterInternals, ref, object, security) {
    const run = runs.get(this.context);
    const mine = run?.entries.get(ref)?.filter((e) => e[1] === object) ?? [];
    if (run === undefined || mine.length === 0) {
      if (object instanceof PDFObjectStream) return encrypt.call(this, ref, object, security); // writer 가 이 저장에서 새로 만든 객체 스트림
      throw shapeError("writer ");
    }
    run.handled++;
    if (ref === this.context.trailerInfo.Encrypt) return; // 암호 사전은 암호화하지 않는다(규격)
    const copy = encryptedObject(ref, object, security, this.context);
    for (const e of mine) e[1] = copy;
  };
}

/** PDFWriter·PDFStreamWriter 의 forContext 를 한 번만 감싼다. 감싸지 못하면 false */
function install(): boolean {
  if (installed !== null) return installed;
  const classes = [PDFWriter, PDFStreamWriter] as unknown as { forContext: (ctx: PDFContext, ...rest: unknown[]) => WriterInternals }[];
  if (!classes.every((c) => typeof c.forContext === "function")) return (installed = false);
  for (const c of classes) {
    const original = c.forContext;
    c.forContext = (ctx, ...rest) => {
      const writer = original(ctx, ...rest);
      if (runs.has(ctx)) hookWriter(writer);
      return writer;
    };
  }
  return (installed = true);
}

/** 저장하는 동안 ctx.enumerateIndirectObjects 가 준 짝을 run 에 모은다. 되돌리는 함수를 돌려준다 */
function recordEntries(ctx: PDFContext, run: SaveRun): () => void {
  const own = Object.getOwnPropertyDescriptor(ctx, "enumerateIndirectObjects");
  const enumerate = ctx.enumerateIndirectObjects;
  if (typeof enumerate !== "function") throw shapeError("문서 ");
  ctx.enumerateIndirectObjects = function (this: PDFContext): Entry[] {
    const list = enumerate.call(this) as Entry[];
    for (const e of list) run.entries.set(e[0], [...(run.entries.get(e[0]) ?? []), e]);
    return list;
  };
  return () => {
    if (own !== undefined) Object.defineProperty(ctx, "enumerateIndirectObjects", own);
    else delete (ctx as { enumerateIndirectObjects?: unknown }).enumerateIndirectObjects;
  };
}

/** pdf 를 저장하는 동안(save 가 끝날 때까지) 그 writer 가 문자열도 암호화하게 한다. 암호를 걸지 않은 문서면 그냥 저장한다 */
export async function withStringEncryption<T>(ctx: PDFContext, save: () => Promise<T>): Promise<T> {
  if (ctx.security === undefined) return save();
  if (!install()) throw shapeError("writer ");
  if (runs.has(ctx)) throw new EngineError("internal", "같은 문서를 동시에 두 번 저장하려 합니다");
  const run: SaveRun = { entries: new Map(), handled: 0 };
  runs.set(ctx, run);
  const restore = recordEntries(ctx, run);
  try {
    const result = await save();
    if (run.handled === 0) throw shapeError("저장 경로"); // 갈고리가 한 번도 돌지 않았다 — 문자열이 평문인 결과를 내지 않는다
    return result;
  } finally {
    restore();
    runs.delete(ctx);
  }
}
