// 지운 쪽의 내용이 결과에 남았는지(스펙 6.2 "지운 내용 없음")의 글 줄 검사. 지운 쪽마다 "남는 쪽 어디에도 없는" 긴 글자 줄을 골라,
// 결과의 글자 추출(pdftotext)과 파일 안(날바이트·모든 스트림을 푼 것·문자열 값 — appearsAnywhere)에서 찾는다.
// 글자 줄이 없는 쪽(그림만 있는 쪽)은 이 방법으로 확인하지 못한다 — 부르는 쪽이 그 수를 세고, 객체 단위 검사(leak-objects.mjs)가 본다.
import { appearsAnywhereMany, appearsInObjectsMany } from "../../src/engine/test-support/leak-search.ts";

/** 이보다 짧은 줄은 다른 쪽·끼워 넣은 문서에도 우연히 나올 수 있어 쓰지 않는다 */
export const MIN_LINE_CHARS = 12;

/** 앞뒤 공백을 떼고 안쪽의 연속 공백을 하나로(pdftotext 의 배치 차이를 무시) */
const clean = (line) => line.replace(/\s+/g, " ").trim();

const longLines = (lines) => [...new Set(lines.map(clean).filter((l) => [...l].length >= MIN_LINE_CHARS))];

/**
 * 지운 쪽(kept 에 없는 쪽)마다 "남는 쪽 어디에도 없는" 글자 줄(공백을 다듬은 12자 이상, 쪽 안에서 겹친 것은 하나). 남는 쪽의 글 어디에든
 * (더 긴 줄 안이라도, 줄 바뀜을 건너서도) 들어 있는 줄은 뺀다 — 그 쪽이 남으므로 결과에 나와도 지운 내용이 아니다. 다른 지운 쪽에도
 * 있는 줄은 센다(최종 검토 m6). otherKept: 다른 원본의 남는 쪽 글(쪽마다 하나). string[][] → string[][](남는 쪽은 빈 배열)
 */
export function removedLines(pageTexts, kept, otherKept = []) {
  const keptTexts = [...pageTexts.filter((_, i) => kept.has(i)).map((lines) => clean(lines.join(" "))), ...otherKept.map(clean)];
  return pageTexts.map((lines, i) => (kept.has(i) ? [] : longLines(lines).filter((l) => !keptTexts.some((t) => t.includes(l)))));
}

/** 파일 안에서 찾을 바이트 꼴: ASCII 줄은 그대로, 그 밖은 UTF-8 과 UTF-16BE(문자열 값의 흔한 꼴) */
function needles(line) {
  if (/^[\x20-\x7e]*$/.test(line)) return [line];
  const utf16 = new Uint8Array(line.length * 2);
  for (let i = 0; i < line.length; i++) {
    utf16[2 * i] = line.charCodeAt(i) >> 8;
    utf16[2 * i + 1] = line.charCodeAt(i) & 0xff;
  }
  return [new TextEncoder().encode(line), utf16];
}

/** 같은 줄 안의 연속 공백 차이(pdftotext 의 배치)를 무시하고 견주기 위한 꼴 */
const squash = (s) => s.replace(/\s+/g, " ");

/** lines 를 찾을 바이트 꼴로 펴고, 찾기(find)가 돌려준 번호를 다시 줄로 */
async function linesFound(lines, find) {
  const flat = lines.flatMap((line) => needles(line).map((n) => ({ line, n })));
  if (flat.length === 0) return new Set();
  return new Set([...(await find(flat.map((x) => x.n)))].map((i) => flat[i].line));
}

/**
 * 지운 쪽의 줄 가운데 결과에서 나온 것(글자 추출 또는 파일 안). resultText 는 pdftotext 출력(쪽 사이 \f). 파일 안은 한 번만 풀어 모든 줄을 함께 찾는다.
 * docLevel(doc-level.mjs docLevelOf — 결과의 문서 정보·XMP·첨부·글꼴 프로그램): 파일 안에서만 나온 줄이 그 글에 들어 있으면, 그 객체들을
 * 뺀 나머지 객체에서 다시 찾아 거기서도 나올 때만 센다. keptContents(() => Buffer[] — leak-objects.mjs keptContents): 파일 안에서만 나온 줄이
 * 원본의 남는 쪽 내용에도 있으면 세지 않는다. 글자 추출에서 나온 줄은 언제나 센다
 */
export async function leakedLines({ resultBytes, resultText, deletedLines, password, docLevel = null, keptContents = null }) {
  // 쪽(\f)마다 따로 견준다 — 이어 붙이면 앞 쪽 끝과 다음 쪽 머리가 우연히 지운 줄을 이룰 수 있다
  const pages = resultText.split("\f").map(squash);
  const inText = new Set(deletedLines.filter((line) => pages.some((page) => page.includes(squash(line)))));
  const rest = deletedLines.filter((line) => !inText.has(line));
  const inFile = rest.length === 0 ? new Set() : await linesFound(rest, (n) => appearsAnywhereMany(resultBytes, n, password ?? undefined));
  const exemptable = docLevel ? [...inFile].filter((l) => squash(docLevel.text).includes(squash(l))) : [];
  const elsewhere = exemptable.length === 0 ? new Set() : await linesFound(exemptable, (n) => appearsInObjectsMany(resultBytes, n, password ?? undefined, docLevel.skip));
  // 파일 안에서만 나온 줄이 원본의 남는 쪽 내용(keptContents — 늦게 만든다)에도 있으면 남는 쪽의 몫이다
  const fileOnly = [...inFile].filter((l) => !exemptable.includes(l) || elsewhere.has(l));
  const corpus = fileOnly.length > 0 && keptContents ? keptContents() : [];
  const kept = new Set(fileOnly.filter((l) => needles(l).some((n) => corpus.some((b) => b.includes(Buffer.from(n))))));
  const leaked = (l) => inText.has(l) || (fileOnly.includes(l) && !kept.has(l));
  return deletedLines.filter(leaked);
}
