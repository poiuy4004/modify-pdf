// "빈 암호로 열리는가" 를 문서 내용을 풀지 않고 알아낸다.
// /Encrypt 사전과 파일 ID 만 담은 작은 PDF 를 만들어 pdf-lib 에 빈 암호로 열게 한다. pdf-lib 는 암호 사전의
// /O·/U(·/OE·/UE·/Perms)로 암호를 검사한 뒤에야 내용을 푸는데, 이 작은 PDF 에는 풀 내용이 없다.
// 암호 검사(MD5·RC4·SHA-2·AES)는 직접 구현하지 않고 pdf-lib 의 검증된 구현을 그대로 쓴다.
import { PDFDocument, ParseSpeeds } from "@cantoo/pdf-lib";
import type { FoundEncryptDict } from "./encrypt-dict.ts";

/** 작은 PDF 의 바이트. 모든 글자는 0~255 범위라 한 글자를 한 바이트로 쓴다 */
export function buildProbePdf(found: FoundEncryptDict): Uint8Array | null {
  if (found.fileId === null) return null;
  const ctx = found.context;
  // 간접 /Encrypt 는 찾을 때 이미 context 에 등록됐다. 직접 사전이면 여기서 등록한다
  const encRef = found.ref ?? ctx.register(found.dict);
  const objects = ctx.enumerateIndirectObjects();
  const catalogNum = ctx.largestObjectNumber + 1;
  const pagesNum = catalogNum + 1;

  let out = "%PDF-1.7\n";
  const entries: [number, number, number][] = []; // [번호, 세대, 위치]
  const add = (num: number, gen: number, body: string) => {
    entries.push([num, gen, out.length]);
    out += `${num} ${gen} obj\n${body}\nendobj\n`;
  };
  for (const [ref, obj] of objects) add(ref.objectNumber, ref.generationNumber, obj.toString());
  add(catalogNum, 0, `<< /Type /Catalog /Pages ${pagesNum} 0 R >>`);
  add(pagesNum, 0, "<< /Type /Pages /Kids [] /Count 0 >>");

  const xrefAt = out.length;
  out += "xref\n0 1\n0000000000 65535 f \n";
  for (const [num, gen, at] of entries) {
    out += `${num} 1\n${String(at).padStart(10, "0")} ${String(gen).padStart(5, "0")} n \n`;
  }
  const id = found.fileId.toString();
  out += `trailer\n<< /Size ${pagesNum + 1} /Root ${catalogNum} 0 R /Encrypt ${encRef.toString()} /ID [${id} ${id}] >>\n`;
  out += `startxref\n${xrefAt}\n%%EOF\n`;

  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}

/**
 * 빈 암호로 열리면 true. 열기 암호가 필요하면 false.
 * pdf-lib 가 이 암호 방식을 다루지 못하거나 파일 ID 가 없어 검사할 수 없으면 false(빈 암호로 열리지 않음)로 본다.
 */
export async function acceptsEmptyPassword(found: FoundEncryptDict): Promise<boolean> {
  const probe = buildProbePdf(found);
  if (probe === null) return false;
  try {
    await PDFDocument.load(probe, { password: "", updateMetadata: false, parseSpeed: ParseSpeeds.Fastest });
    return true;
  } catch {
    // pdf-lib 가 빈 암호를 거부하면 "NEEDS PASSWORD" 를 던진다. 그 밖의 실패도 빈 암호로 열리지 않은 것이다
    return false;
  }
}
