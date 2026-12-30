// 시험 전용: 암호 판정 맞대기(R3-1)의 재현 입력. 교차 참조 스트림 문서의 트레일러 사전(교차 참조 스트림 객체의 사전)에서
// `/Encrypt N 0 R` 을 배열·값 자리의 `>> stream` 뒤에 숨겨, 1단계의 두 겹(글자 검사·풀어 보기)을 지나가게 만든 문서다.
// 내용 스트림은 필터가 없어 풀어 보기가 볼 것이 없다. PDF.js·poppler 는 교차 참조 스트림 사전을 제대로 읽어 암호 문서로 연다.
// 만드는 법은 과제 2 글 그대로(docs/superpowers/spike/2026-12-07-stage2-precheck-results.md 6절의 실험과 같다).
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { bytesToText, OPEN_PASSWORD, textToBytes } from "./adversarial-encrypt.ts";

/** XS0 은 기준(꾸미지 않은 교차 참조 스트림 암호 문서), U- 는 빈 열기 암호, Upw- 는 열기 암호 OPEN_PASSWORD */
export type XrefStreamName = "XS0" | "U-XSA" | "U-XSV" | "Upw-XSA";

export const XS_NAMES: readonly XrefStreamName[] = ["XS0", "U-XSA", "U-XSV", "Upw-XSA"];

/** 재현 입력의 바이트. Upw-XSA 는 OPEN_PASSWORD 로 연다 */
export async function xrefStreamEncryptDoc(name: XrefStreamName): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  for (let n = 1; n <= 2; n++) {
    const page = doc.addPage([300, 200]);
    const font = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" }));
    page.node.set(PDFName.of("Resources"), ctx.obj({ Font: { F1: font } }));
    // 필터 없는 내용 스트림(풀어 보기가 볼 것이 없게)
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(`BT /F1 18 Tf 20 100 Td (Secret plain text page ${n}) Tj ET`)));
  }
  doc.encrypt({ userPassword: name === "Upw-XSA" ? OPEN_PASSWORD : "", ownerPassword: "owner-5678" });
  const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false });
  if (name === "XS0") return bytes;
  const text = bytesToText(bytes);
  const at = Number(/startxref\s+(\d+)/.exec(text.slice(text.lastIndexOf("startxref")))?.[1]);
  // 마지막 startxref 가 가리키는 교차 참조 스트림 객체(파일의 마지막 객체)의 사전에서만 바꾼다 — startxref 값은 그대로다
  const tail = text.slice(at);
  const m = /\/Encrypt (\d+) 0 R/.exec(tail);
  if (m === null) throw new Error("교차 참조 스트림 사전에서 /Encrypt 를 찾지 못했습니다");
  const ref = `/Encrypt ${m[1]} 0 R`;
  const hidden = name === "U-XSV" ? `/X >> stream\n${ref} /Y endstream` : `/X [ >> stream\n ] ${ref} /Y [endstream]`;
  return textToBytes(text.slice(0, at) + tail.replace(m[0], hidden));
}
