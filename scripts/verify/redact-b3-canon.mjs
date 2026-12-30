// 5단계 B3 과제 17 고침 1 I5: 두 저장이 "같은지" — 평문 저장은 바이트로, 암호 저장은(무작위 IV 로 바이트가 저장마다 다르다) 같은 암호로 열어 푼 객체 내용으로 견준다.
// 간접 객체를 번호 차례로 정규 직렬화(사전·배열 글 + 푼 스트림)하고 /Encrypt 객체와 트레일러 /ID 는 뺀다(암호화 자체에 딸린 것). 해시만 견준다.
import { createHash } from "node:crypto";
import { PDFDict, PDFName, PDFRawStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { readEncryptionInfo } from "../../src/engine/encryption.ts";
import { openLib } from "./object-pdf.mjs";

/** 바이트가 암호 문서인가(엔진 열기와 같은 암호 정보 읽기 — 고침 2 N8. 글 안의 "/Encrypt" 글자로 판단하지 않는다) */
export const isEncrypted = async (bytes) => (await readEncryptionInfo(new Uint8Array(bytes))) !== null;

/** 암호 사전(/Filter /Standard·/O·/U — 열면 트레일러에서 빠지므로 모양으로 알아본다. /O·/U 는 저장마다 다시 만든다) */
const isEncryptDict = (o) => o instanceof PDFDict && !(o instanceof PDFRawStream) && o.get(PDFName.of("Filter"))?.toString() === "/Standard" && o.has(PDFName.of("O")) && o.has(PDFName.of("U"));

/** 푼 객체 내용의 해시(암호 사전 제외) */
async function contentHash(bytes, password) {
  const doc = await openLib(bytes, password);
  const c = doc.context;
  const h = createHash("sha256");
  const objs = c.enumerateIndirectObjects().sort(([a], [b]) => a.objectNumber - b.objectNumber || a.generationNumber - b.generationNumber);
  for (const [ref, obj] of objs) {
    if (isEncryptDict(obj)) continue;
    h.update(`${ref}\n`);
    if (obj instanceof PDFRawStream) {
      h.update(obj.dict.toString());
      let body;
      try { body = decodePDFRawStream(obj).decode(); } catch { body = obj.contents; }
      h.update(Buffer.from(body));
    } else h.update(obj.toString());
    h.update("\n");
  }
  for (const k of ["Root", "Info"]) h.update(`${k}=${c.trailerInfo[k] ?? "-"}\n`);
  return h.digest("hex");
}

/** 두 저장이 같은가: 평문이면 바이트, 암호면 푼 내용(encrypted 는 바탕 문서가 암호 문서인가) */
export async function sameSave(a, b, { encrypted, password }) {
  if (!encrypted) return a.length === b.length && Buffer.from(a).equals(Buffer.from(b));
  return (await contentHash(a, password)) === (await contentHash(b, password));
}
