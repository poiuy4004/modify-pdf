// 문단 막음 표지의 소스 검사(5단계 D 과제 14 고침 4회차 — 검토 m3). 표지는 첫 화면 바이트를 아끼려고 JSX 에 글자로 쓴다(import 없음).
// 철자가 틀리거나 표지가 빠지면 문단을 고치는 동안 그 단추가 조용히 풀리므로, 표지를 단 파일·단추를 여기서 고정한다.
// 표지를 새로 달거나 떼면 이 표도 함께 고친다.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { PARAGRAPH_BLOCK_ATTR } from "./writing-gate.ts";

const src = new URL("../", import.meta.url);
const MARK = `${PARAGRAPH_BLOCK_ATTR}=`;

/** 파일(src 기준) → 표지가 붙은 줄마다 그 단추를 알아보는 글(같은 줄에 있어야 한다), 줄 차례대로 */
const EXPECTED: Readonly<Record<string, readonly string[]>> = {
  "ui/ImageDrawBar.tsx": ["image-bar__btn"], // [삭제]·[바꾸기](BarBtn)
  "ui/ImageDrawList.tsx": ["image-list__revert"],
  "ui/LineFormatRows.tsx": ['className="line-format"'],
  "ui/LineMarkTip.tsx": ["LINE_TEXT.revert"],
  // 출력 묶음([추출]·[나누기])은 5단계 D 최종 검토 m1 — 열린 문단 초안이 빠진 파일을 말없이 만들지 않게(내려받기 거절과 같은 규칙)
  "ui/PageActionBar.tsx": ["PAGE_ACTION_GROUP_NAME.edit", "PAGE_ACTION_GROUP_NAME.add", "PAGE_ACTION_GROUP_NAME.output"],
  "ui/ParagraphMarks.tsx": ["paragraph-mark__revert"], // 받아지지 않는 문단 편집의 [원래대로](과제 15)
  "ui/RedactApplyButton.tsx": ["REDACT_APPLY_BUTTON_ID"],
  "ui/RedactApplyDialog.tsx": ["REDACT_APPLY_WHY_ID"],
  "ui/RedactList.tsx": ["redact-list__remove"],
  "ui/ReplaceRow.tsx": ["find-bar__row"],
  "ui/ReplaceSummary.tsx": ["btn--primary"],
};

/** src 아래의 화면 소스(.ts·.tsx, 시험 제외) */
function sources(): string[] {
  return (readdirSync(src, { recursive: true }) as string[])
    .map((f) => f.split("\\").join("/"))
    .filter((f) => /\.tsx?$/u.test(f) && !f.endsWith(".test.ts"))
    .sort();
}

test("표지 이름은 writing-gate.ts 의 PARAGRAPH_BLOCK_ATTR 와 같다", () => {
  assert.equal(PARAGRAPH_BLOCK_ATTR, "data-paragraph-block");
});

test("표지(data-paragraph-block=)를 단 파일과 단추가 표와 같다 — 철자가 틀리거나 빠지거나 늘면 붉다", () => {
  const found: Record<string, string[]> = {};
  for (const f of sources()) {
    const hits = readFileSync(new URL(f, src), "utf8").split("\n").filter((l) => l.includes(MARK));
    if (hits.length > 0) found[f] = hits;
  }
  assert.deepEqual(Object.keys(found).sort(), Object.keys(EXPECTED).sort());
  for (const [f, ids] of Object.entries(EXPECTED)) {
    const hits = found[f]!;
    assert.equal(hits.length, ids.length, f);
    ids.forEach((id, i) => assert.ok(hits[i]!.includes(id), `${f}: ${id}`));
  }
});

test("비슷한 철자의 표지가 없다(data-paragraph-blocks·data-paragraphblock 등)", () => {
  for (const f of sources()) {
    const text = readFileSync(new URL(f, src), "utf8");
    const odd = text.match(/data-paragraph[-_]?block[a-z_-]+=|data-paragraphblock|data-paragraph_block/giu);
    assert.equal(odd, null, f);
  }
});
