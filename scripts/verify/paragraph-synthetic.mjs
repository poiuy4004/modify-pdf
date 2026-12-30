// verify:paragraphs 의 합성 문서 셋(5단계 D 과제 16 — 계획 D26): 표본에서 ④(늘어난 줄 간격)·⑤(겹침)·⑦(클립)이 공허해지지 않게 과제 8 시험의 문서를 짓는다.
// 시험 보조 lineDoc 으로 짓고 글꼴은 내장하지 않은 Courier(폭 600 — 두 렌더러가 대체 글꼴로 그려 잉크가 난다. 시험의 FontFile2 한 바이트짜리는 그려지지 않는다).
// grow: 세 줄 문단(기준선 700·688·676) — 늘리면 664·652 에 찍힌다. overlap: 같은 문단 + 기준선 660 의 다른 글(늘어난 줄 상자와 겹친다 — 알림이 참이어야 한다).
// clip: 같은 문단을 사각형 클립(90 600 200 115 — 늘어도 클립 안) 안에 둔다(⑦ 이 클립이 걸린 문서에서 PASS 하는지).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { lineDoc, simpleFont, widthsOf } from "../../src/engine/test-support/line-docs.ts";

const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET";
const BODIES = Object.freeze({
  grow: PARA,
  overlap: `${PARA} BT /F1 10 Tf 100 660 Td (ABC) Tj ET`,
  clip: `q 90 600 200 115 re W n ${PARA} Q`,
});

/** 합성 문서를 dir 에 쓰고 대상 목록을 돌려준다(이름 synthetic-paragraph-<갈래>.pdf) */
export async function paragraphSyntheticTargets(dir) {
  const W = widthsOf({}, 32, 126, 600);
  const out = [];
  for (const [kind, body] of Object.entries(BODIES)) {
    const doc = await lineDoc([body], (c) => ({ F1: simpleFont(c, { base: "Courier", widths: W }) }));
    const name = `synthetic-paragraph-${kind}.pdf`, path = join(dir, name);
    writeFileSync(path, await doc.save({ useObjectStreams: false }));
    out.push({ name, group: "synthetic", path, password: null, synthetic: kind });
  }
  return out;
}
