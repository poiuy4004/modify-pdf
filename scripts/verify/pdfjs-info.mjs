// 암호 결과의 문자열을 화면과 같은 해석기(PDF.js legacy, Node)로 읽는다(최종 검토 I3). pdf-lib 는 객체 스트림 밖의 문자열(카탈로그 /Lang,
// 쪽·쪽 나무·스트림 사전의 문자열)을 암호화하지 않으므로(엔진이 encrypt-strings.ts 로 우회) 그 우회가 빠지면 PDF.js 는 /Lang 을 엉뚱한 글로
// 읽는다 — poppler 의 pdfinfo 는 /Lang 을 보여 주지 않으므로 PDF.js 로 본다.
import { readFileSync } from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

/** 카탈로그 /Lang 과 문서 정보 칸(PDF.js 가 읽은 값) — 날짜는 엔진이 ModDate 를 바꾸므로 뺀다 */
export async function pdfjsInfo(path, password) {
  const task = getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0, ...(password ? { password } : {}) });
  try {
    const pdf = await task.promise;
    const { info } = await pdf.getMetadata();
    const pick = ["Language", "Title", "Subject", "Keywords", "Author", "Creator", "Producer"];
    return Object.fromEntries(pick.filter((k) => info[k] !== undefined).map((k) => [k, info[k]]));
  } finally {
    await task.destroy();
  }
}
