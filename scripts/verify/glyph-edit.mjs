// 4단계 C 검증의 새 글자 편집 만들기(과제 14 수정 2 — I2): 고칠 수 있는 줄의 가운데 글자를 문서에 찍히지 않은 글자(line-picks-b.mjs RARE)로 바꾼다.
// 기준 10(object-lines.mjs)·G-c 의 줄 길(line-child-c.mjs)·성능(perf-c.mjs)이 같은 규칙으로 쓴다: RARE 를 차례로 넣어 판정하고, glyph-missing 에
// needs 가 실린 첫 것을 쓴다(받아지면 그 글자가 이미 찍혀 있다는 뜻이고, 다른 거절이면 그 글자로는 넣을 수 없다 — 둘 다 다음 RARE 로).
import { RARE } from "./line-picks-b.mjs";

/** 막히지 않고(block null) 공백 아닌 글자가 3자 이상인 줄 */
export const editableLine = (l) => l.block === null && [...l.text.replace(/\s/gu, "")].length >= 3;

/**
 * 앞에서 절반 뒤 첫 공백 아닌 글자를 rare 로 바꾼 편집: { line, print, text, start, end }(start·end — 줄 글의 UTF-16 자리, 바꾼 원래 글자).
 * 그런 글자가 없으면 null
 */
export function rareEdit(l, rare) {
  const cs = [...l.text];
  const mid = cs.findIndex((c, i) => i >= Math.floor(cs.length / 2) && /\S/u.test(c));
  if (mid < 0) return null;
  const start = cs.slice(0, mid).join("").length;
  return { line: l.line, print: l.print, text: [...cs.slice(0, mid), rare, ...cs.slice(mid + 1)].join(""), start, end: start + cs[mid].length };
}

/** 줄 하나의 새 글자 편집(머리 주석의 규칙). judge({ line, print, text }) → 엔진 판정. 결과 { edit, needs } 또는 null */
export async function glyphEditFor(l, judge, rares = RARE) {
  if (!editableLine(l)) return null;
  for (const rare of rares) {
    const edit = rareEdit(l, rare);
    if (edit === null) return null;
    const j = await judge({ line: edit.line, print: edit.print, text: edit.text });
    if (!j.ok && j.reason === "glyph-missing" && (j.needs?.length ?? 0) > 0) return { edit, needs: j.needs };
  }
  return null;
}
