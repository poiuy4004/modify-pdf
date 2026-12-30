// 4단계 A 검증(과제 15 수정 2, 조정자 판정): 화면 = 저장(8.1-5)에서 "지움 뒤 다시 묶임"을 실패와 따로 센다.
// 줄을 통째로 지우면 그 줄이 가르던 이웃이 저장본을 다시 열 때 한 줄로 묶일 수 있다(내용의 정직한 결과 — 줄 묶음은 다시 읽는 방법일 뿐).
// 다음을 모두 만족할 때만 허용한다: ① 쪽 화소 차 0 ② 펜 글자(글·원점 0pt)가 화면과 저장본에서 같다 — 합쳐진 줄의 글자열은 원래 이웃 줄 글자를
// 읽는 차례로 이은 것 ③ 합쳐진 줄들은 통째로 지운 줄과 맞닿은(읽는 차례 앞·뒤) 이웃뿐 ④ 그 밖의 줄 구성(지문·글)은 같다.
import { ORIGIN_TOL } from "./line-checks-keep.mjs";

const bare = (t) => t.replace(/\s+/gu, "");

/** ② 펜 글자 목록이 글·원점 모두 같은가(화면 미리보기 쪽 ↔ 저장본 쪽) */
function sameGlyphs(a, b) {
  if (a.length !== b.length) return false;
  return a.every((g, i) => g.text === b[i].text && Math.abs(g.x - b[i].x) <= ORIGIN_TOL && Math.abs(g.y - b[i].y) <= ORIGIN_TOL);
}

/**
 * 순수 판정. before = 편집을 적용한 줄 정보의 줄들(화면), saved = 저장본을 다시 연 줄들, edited = Map(줄 → 새 글, "" 은 통째로 지움),
 * pixels = 쪽 화소 차, screenPen·savedPen = 그 쪽의 펜 글자. 결과: { ok, regrouped(합쳐진 무리 수), reason }
 */
export function judgeRegroup({ before, saved, edited, pixels, screenPen, savedPen }) {
  const gone = new Set([...edited].filter(([, t]) => t === "").map(([n]) => n));
  if (gone.size === 0) return { ok: false, regrouped: 0, reason: "통째로 지운 줄 없음" };
  if (pixels !== 0) return { ok: false, regrouped: 0, reason: `화소 차 ${pixels}` };
  if (!sameGlyphs(screenPen, savedPen)) return { ok: false, regrouped: 0, reason: "펜 글자(글·원점)가 다름" };
  const order = before.map((l) => l.line); // 읽는 차례(줄 번호 차례)
  const rest = before.filter((l) => !gone.has(l.line));
  const textOf = (l) => (edited.has(l.line) ? edited.get(l.line) : l.text);
  let i = 0, regrouped = 0;
  for (const s of saved) {
    const first = rest[i];
    if (first === undefined) return { ok: false, regrouped, reason: `저장본 줄 ${s.line} 에 맞는 화면 줄 없음` };
    // ④ 한 줄 그대로: 편집하지 않은 줄은 지문, 편집한 줄은 글이 같다
    const single = edited.has(first.line) ? s.text === textOf(first) : s.print === first.print;
    if (single) { i++; continue; }
    // ②③ 여러 줄이 합쳐짐: 이어 붙인 글이 같아질 때까지 다음 줄을 더하되, 사이(읽는 차례)에 든 줄은 통째로 지운 줄뿐이어야 한다
    let j = i, joined = "";
    while (j < rest.length && bare(joined).length < bare(s.text).length) joined += textOf(rest[j++]);
    const group = rest.slice(i, j);
    if (group.length < 2 || bare(joined) !== bare(s.text)) return { ok: false, regrouped, reason: `저장본 줄 ${s.line} 이 화면 줄과 맞지 않음` };
    for (let k = 1; k < group.length; k++) {
      const between = order.slice(order.indexOf(group[k - 1].line) + 1, order.indexOf(group[k].line));
      if (between.length === 0 || !between.every((n) => gone.has(n))) return { ok: false, regrouped, reason: `줄 ${group[k - 1].line}·${group[k].line} 은 지운 줄의 이웃이 아닌데 합쳐짐` };
    }
    regrouped++;
    i = j;
  }
  if (i !== rest.length) return { ok: false, regrouped, reason: `화면 줄 ${rest.length - i}개가 저장본에 없음` };
  return regrouped > 0 ? { ok: true, regrouped, reason: null } : { ok: false, regrouped: 0, reason: "합쳐진 줄 없음" };
}
