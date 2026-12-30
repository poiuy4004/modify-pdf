import { test } from "node:test";
import assert from "node:assert/strict";
import type { Font as FontkitFont } from "@cantoo/fontkit";
import { ligatureInputs } from "./gsub-ligatures.ts";

// 보유 글꼴 다섯의 GSUB lookup 종류는 1·3·4·6 뿐이라(최종 검토 A2.M8 실측) 확장 lookup(7) 가지는 실제 글꼴로 돌지 않는다 — 합성 표로 지킨다
const ligSub = { coverage: { version: 1, glyphs: [10] }, ligatureSets: [[{ glyph: 99, components: [11, 12] }]] };

test("합자 표: lookup 4 와 확장 lookup 7 이 감싼 lookup 4 를 모두 읽는다(최종 검토 A2.M8 — 변이 A10)", () => {
  const font = {
    GSUB: {
      lookupList: [
        { lookupType: 4, subTables: [ligSub] },
        { lookupType: 7, subTables: [{ lookupType: 4, extension: { coverage: { version: 2, rangeRecords: [{ start: 20, end: 20 }] }, ligatureSets: [[{ glyph: 98, components: [21] }]] } }] },
        { lookupType: 7, subTables: [{ lookupType: 1, extension: { coverage: { version: 1, glyphs: [30] } } }] }, // 확장이어도 합자가 아니면 뺀다
      ],
    },
  } as unknown as FontkitFont;
  assert.deepEqual([...ligatureInputs(font)], [[99, [[10, 11, 12]]], [98, [[20, 21]]]]);
});
