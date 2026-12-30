// 스트림을 믿을 수 있는가 — pdf-lib(편집 엔진)가 읽은 스트림 바이트가 PDF.js(화면·다른 뷰어)가 읽는 것과 같은가(4단계 A 과제 16 A-1,
// 과제 3 재검토 5 N1·N2·M1 을 한 검사로. 과제 16 수정 1 에서 "/Length 와 다름" 이 아니라 "두 해석기가 다른 바이트를 읽음" 으로 좁힘). 갈리는 곳은 둘이다:
//  ① 파서의 스트림 끝 찾기(설치본에서 확인한 것):
//     - pdf-lib 2.11.1(cjs/core/parser/PDFObjectParser.js parseDictOrStream·findEndOfStreamFallback): /Length 가 **직접 수**이고 그 자리 뒤에
//       (공백·주석을 건너) `endstream` 이 있을 때만 그 길이를 쓴다. 간접 참조이거나 자리가 맞지 않으면 첫 `endstream` 까지 읽되, 도중의
//       `stream` 낱말은 중첩으로 세어 그만큼 뒤의 `endstream` 까지 간다.
//     - PDF.js(pdfjs-dist legacy/build/pdf.worker.mjs Parser.makeStream·#findStreamLength): /Length 를 간접이면 풀어서 그 자리 뒤의 토큰이
//       `endstream` 이면 그 길이를 쓴다. 아니면 처음 나오는 `end`+`stream`(또는 `end`+`steam`·`strea` 뒤에 공백)을 끝으로 본다 — 중첩을 세지 않는다.
//     → 간접 /Length: PDF.js 는 맞는 값을 믿고 pdf-lib 는 늘 끝 찾기라, 내용 안의 `endstream` 낱말이면 pdf-lib 만 앞에서 자른다(과제 16 재기:
//       두 줄 쪽에서 뒤 줄이 사라지고, 한 줄을 고쳐 저장하면 뒤 줄이 파일에서 빠졌다). 그래서 읽은 바이트 수를 풀린 /Length 와 견준다.
//     → 그 밖(직접 /Length 가 1바이트라도 어긋남, /Length 가 없거나 수가 아님 = 둘 다 끝 찾기를 탔다 — 수정 2): 둘의 끝 찾기가 갈리는 낱말
//       (`stream` — pdf-lib 만 중첩으로 셈, `endsteam`·`endstrea`+공백 — PDF.js 만 끝으로 봄)이 pdf-lib 가 읽은 바이트 안에 없으면 같은 바이트다.
//       틀린 직접 /Length 는 흔한 결함이라(검토 I1) 2단계처럼 연다. 간접 수가 2바이트 안으로 다를 때도 낱말을 본다.
//       `stream` 낱말이 있으면 객체 전체를 읽지 못하는 때도 있다(PDFInvalidObject — 그것은 invalid-visibility.ts 가 열기에서 막고, 폰트 읽기는 bad).
//     받아들인 한계: 간접 /Length 의 값 자체가 틀려 PDF.js 도 끝 찾기를 타는 문서는 같은 바이트여도 믿지 않는다(원본 파일의 그 자리를
//     여기서는 볼 수 없다). 암호 문서는 푼 바이트만 있어 낱말을 볼 수 없으므로 길이로만 본다(직접 /Length 가 허용 밖이면 믿지 않고, 허용 안이나
//     /Length 가 없으면 믿는다). 시작 자리도 갈릴 수 있다: `stream` 뒤에 공백·탭이 오고 줄바꿈이 오면 pdf-lib 는 공백부터, PDF.js 는 다음 줄부터
//     읽는다(2단계부터 — 평문 내용은 앞 공백만 달라 같은 글, Flate 는 풀기 판정이 막는다. 조용한 어긋남은 아니다 — 재검토 m-b).
//     표본 58개의 원시 스트림 19,715개 가운데 길이가 다른 것은 14개이고 모두 /Length 가 1 크다(허용치 2 안).
//  ② 필터: pdf-lib 는 /Predictor·/DP·/F 등을 보지 않는다(line-font-filters.ts filtersAgree). Predictor 가 걸린 내용 스트림은 PDF.js 는 바르게
//     그리는데 엔진은 예측을 풀지 않은 바이트를 읽는다(과제 16 재기: 줄이 하나도 없고, 자원을 나눠 쓰는 쪽을 지우고 저장하면 그 쪽이 쓰던
//     글꼴이 자원에서 빠졌다).
// 쓰는 곳: 풀기 한 곳(scan-decode.ts decodeCapped — 내용 스트림(2·3단계의 스캔 판정·감싸기·자원 정리, 이 묶음의 쪽 읽기)과 폰트 스트림
// (line-font-dict.ts streamBytes)이 모두 거친다)은 ①·②를 다 보고, 열기(structure-check.ts assertStreamLengths)는 트레일러에서 닿는 모든
// 스트림의 ①을 본다 — 정규화본(화면)과 저장은 pdf-lib 가 읽은 바이트를 다시 쓰므로, 풀기에서만 막으면 화면과 저장에서 잘린 내용이 그대로 남는다.
import { PDFNumber, PDFRawStream } from "@cantoo/pdf-lib";
import type { PDFStream } from "@cantoo/pdf-lib";
import { filtersAgree } from "./line-font-filters.ts";
import { N } from "./pdf-name.ts";
import { readByFixedParser } from "./decrypted-strings.ts";

/** 간접 /Length 와 읽은 길이의 차 허용치(이 안이면 낱말을 본다 — 줄 끝까지 /Length 에 넣은 파일, 표본의 "/Length 가 1 큼" 14개) */
export const LENGTH_SLACK = 2;
/**
 * 암호 문서에서 읽은 길이가 /Length 보다 짧아도 되는 양. 설치본은 파서에서 복호한 바이트를 contents 로 두는데, AES 는 앞 16바이트(IV)와
 * 끝 채움(1~16바이트)이 빠진다. 스트림마다 암호 방식(crypt filter)이 다를 수 있어 문서 단위로 넉넉히 둔다.
 */
export const AES_SHRINK = 32;

const ascii = (t: string): Uint8Array => Uint8Array.from(t, (c) => c.charCodeAt(0));
const STREAM = ascii("stream");
const END_PARTIALS = [ascii("endsteam"), ascii("endstrea")];
const S = 0x73, E = 0x65;
const isWhite = (c: number | undefined): boolean => c === 0x09 || c === 0x0a || c === 0x0d || c === 0x20;

/** b[i..] 가 word 로 시작하는가(바이트 비교) */
function startsAt(b: Uint8Array, i: number, word: Uint8Array): boolean {
  if (i + word.length > b.length) return false;
  for (let k = 0; k < word.length; k++) if (b[i + k] !== word[k]) return false;
  return true;
}

/**
 * 두 해석기의 끝 찾기가 갈리는 낱말(①)이 있는가: `stream`, 또는 `endsteam`·`endstrea` 뒤에 공백(PDF.js 의 공백 판정 — 0x09·0x0A·0x0D·0x20).
 * 한 번 훑으며 첫 바이트가 s·e 인 자리만 견준다(최종 검토 Minor 7 — 바이트마다 함수를 만들지 않는다)
 */
function hasSplittingWord(b: Uint8Array): boolean {
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === S && startsAt(b, i, STREAM)) return true;
    if (c === E) for (const w of END_PARTIALS) if (startsAt(b, i, w) && isWhite(b[i + w.length])) return true;
  }
  return false;
}

/**
 * pdf-lib 가 읽은 바이트가 PDF.js 가 읽는 것과 같은가(①). pdf-lib 가 /Length 를 그대로 쓴 것은 **직접 수이고 읽은 길이와 같을 때뿐**이다
 * (parseDictOrStream — 그 자리 뒤에 endstream 이 있을 때만 쓰므로 길이가 같다. 끝 찾기로 읽은 것이 우연히 같은 길이면 그 자리에 endstream 이
 * 있었다는 뜻이라 결과가 같다). 그 밖은 pdf-lib 가 끝 찾기를 탔으므로 끝 찾기가 갈리는 낱말이 없어야 같은 바이트다(수정 2 — 재검토 R-I1:
 * 직접 /Length 가 1·2바이트 다를 때, /Length 가 없거나 수가 아닐 때도 PDF.js 도 끝 찾기를 탄다). 간접 수이면 PDF.js 는 그 값을 믿을 수 있으므로
 * 읽은 길이와도 견준다. 암호 문서는 푼 바이트만 있어 낱말을 볼 수 없다 — 길이로만 본다(받아들인 한계).
 * parsed: 파서가 읽은 그대로의 스트림(열기 검사). 아니면 /Length 가 없는 스트림은 우리가 만든 것일 수 있어(pdf-lib 는 쓸 때 채운다 — 그 내용의
 * 낱말은 화면과 무관하다) 같은 것으로 본다. 원본의 /Length 없는 스트림은 열기 검사가 이미 보았다.
 */
export function sameBytesAsPdfJs(stream: PDFStream, opts: { readonly parsed?: boolean } = {}): boolean {
  if (!(stream instanceof PDFRawStream)) return true;
  const ctx = stream.dict.context;
  const raw = stream.dict.get(N("Length"));
  // 암호 문서: 설치본은 풀어 읽은 뒤 트레일러의 /Encrypt 를 지우므로(es/api/PDFDocument.js 생성자) 푼 파서로 읽었는지(load.ts 가 거는
  // 갈고리 — decrypted-strings.ts)로 안다. 풀지 않고 읽은 문서는 /Encrypt 가 남는다
  const encrypted = readByFixedParser(ctx) || ctx.trailerInfo.Encrypt !== undefined;
  const length = ctx.lookup(raw);
  if (!(length instanceof PDFNumber)) {
    if (opts.parsed !== true || encrypted) return true; // 받아들인 한계: 암호 문서의 /Length 없는 원본 스트림
    return !hasSplittingWord(stream.contents);
  }
  const diff = stream.contents.length - length.asNumber();
  if (diff === 0) return true;
  // 허용 2: pdf-lib 의 끝 찾기는 endstream 앞의 줄 끝(\r\n·\r·\n — Keywords EOF1~3endstream)을 빼고 읽는데, 그 줄 끝까지 /Length 에 넣은 파일이
  // 흔하다(표본의 "/Length 가 1 큼" 14개). 암호 문서는 AES 의 IV·채움만큼 더 짧아질 수 있다
  const near = diff <= LENGTH_SLACK && diff >= -(LENGTH_SLACK + (encrypted ? AES_SHRINK : 0));
  if (encrypted) return near;
  if (!(raw instanceof PDFNumber) && !near) return false; // 간접 수: PDF.js 가 그 값을 믿었을 수 있다
  return !hasSplittingWord(stream.contents);
}

/** pdf-lib 가 이 스트림을 PDF.js 와 같은 바이트로 읽고 푸는가(①·② 모두). 아니면 그 스트림은 읽지 못한 것이다 */
export function streamTrusted(stream: PDFStream): boolean {
  if (!(stream instanceof PDFRawStream)) return true;
  return sameBytesAsPdfJs(stream) && filtersAgree(stream.dict);
}
