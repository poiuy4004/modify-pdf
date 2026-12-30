// 4단계 B 검증(과제 12, 스펙 8.1-1 B "줄 밖 글자의 색도 같아야 한다"): 편집 엔진과 따로 짠 글자 채움 색 읽기. line-pen.mjs 의 펜 걷기(PDF.js 연산자
// 목록) 그대로에 채움 색만 더한 것이다 — 걷기는 line-pen.mjs 하나에 두고(같은 걷기), 여기서는 쪽 하나를 꺼내 견준다. 엔진 코드를 쓰지 않는다.
// 과제 12 수정 1: 획 색(stroke)도 싣고, strokeFixed 인 글자(줄 밖 글자)의 획 색이 그대로인지 견준다 — Tr 1·2 줄의 획이 줄 밖으로 새는 것을 펜으로 잡는다.
// 색의 꼴: 워커가 보낸 setFillRGBColor 의 "#rrggbb"(DeviceGray·RGB·CMYK·이름 색 공간 모두 RGB 로 바꿔 보낸다), 무늬면 "pattern", 투명이면 "transparent".
import { penPages } from "./line-pen.mjs";

/** 쪽 하나(0부터)의 글자마다 { k, text, x, y, fill, stroke } — 원점은 line-pen 과 같다 */
export async function penColors(pdfBytes, pageIndex, password = null) {
  return (await penPages(pdfBytes, [pageIndex], password)).get(pageIndex).map((g) => ({ k: g.k, text: g.text, x: g.x, y: g.y, fill: g.fill, stroke: g.stroke }));
}

/**
 * 두 색 목록을 차례로 견준다. map(앞 색인) → 뒤 색인(null 이면 견주지 않는다). expect(앞 색인) → 그 글자에 기대하는 새 색, null 이면 "앞과 같은 색".
 * strokeFixed(앞 색인)가 참인 글자는 획 색도 앞과 같아야 한다(어긋나면 wrong 에 "획 …" 으로).
 * 결과: { same, firstDiff(처음 어긋난 앞 색인), changed(앞과 색이 다른 뒤 글자 수), wrong: [{ k, want, got }](앞 20개) }
 */
export function compareColors(before, after, { map, expect, strokeFixed = () => false }) {
  let firstDiff = null, changed = 0;
  const wrong = [];
  for (const g of before) {
    const j = map(g.k);
    if (j === null) continue;
    const got = after[j]?.fill ?? null;
    const want = expect(g.k) ?? g.fill;
    if (got !== g.fill) changed++;
    const strokeGot = after[j] === undefined ? null : after[j].stroke;
    const bad = got !== want ? { want, got } : strokeFixed(g.k) && strokeGot !== g.stroke ? { want: `획 ${g.stroke}`, got: `획 ${strokeGot}` } : null;
    if (bad === null) continue;
    if (firstDiff === null) firstDiff = g.k;
    if (wrong.length < 20) wrong.push({ k: g.k, ...bad });
  }
  return { same: firstDiff === null, firstDiff, changed, wrong };
}
