// 숫자 읽기 대조(과제 8 수정 1): 같은 TJ 배열을 설치본 pdfjs-dist(연산자 목록의 showText)와 우리 parseShow 로 읽어 숫자가 같은지 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { parseShow } from "./text-show.ts";
import { lineDoc, simpleFont } from "./test-support/line-docs.ts";

const CASES = ["-50-30", "1.2.3", "--5", "-.5", "5-", "-\n7", "+.25", "12.5-3", "+1+2-3", "1.1.1"];

/** pdf.js 가 TJ 배열에서 읽은 숫자들(글자는 빼고) */
async function pdfjsNumbers(arrays: readonly string[]): Promise<number[][]> {
  const body = arrays.map((a) => `[(A) ${a} (A)] TJ`).join(" ");
  const doc = await lineDoc([`BT /F1 10 Tf 100 700 Td ${body} ET`], (c) => ({ F1: simpleFont(c, { embedded: false }) }));
  const task = getDocument({ data: await doc.save(), verbosity: 0 });
  const page = await (await task.promise).getPage(1);
  const list = await page.getOperatorList();
  await task.destroy();
  const out: number[][] = [];
  list.fnArray.forEach((fn, i) => {
    if (fn === OPS.showText) out.push((list.argsArray[i]![0] as unknown[]).filter((x): x is number => typeof x === "number"));
  });
  return out;
}
const ours = (a: string): number[] => {
  const bytes = Uint8Array.from(`[(A) ${a} (A)]`, (c) => c.charCodeAt(0));
  return parseShow(bytes, 0, bytes.length)!.flatMap((p) => (p.kind === "number" ? [p.value] : []));
};

test("TJ 숫자: 우리 읽기와 pdf.js 연산자 목록이 같다(가운데 -, 둘째 ., --, -., 끝 -, 부호 뒤 줄바꿈)", async () => {
  const theirs = await pdfjsNumbers(CASES);
  assert.equal(theirs.length, CASES.length);
  CASES.forEach((c, i) => assert.deepEqual(ours(c), theirs[i], JSON.stringify(c)));
});
