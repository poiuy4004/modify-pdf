// 남는 편집 다시 묶기의 거르기(4단계 B — 계획 D24, A 최종 검토 N3). 편집을 빼는 길이 남는 편집으로 물은 줄 정보로 거른다: 받아지지 않게 된 편집
// (줄 정보의 verdict 가 null, 또는 지문이 다른 줄)은 빼고, 갈래가 달라진 편집은 값의 verdict 를 새 판정으로 고친다(검사 6 이 서게). 같으면 같은 객체
// (일련번호 그대로). 되돌리기 연쇄(line-revert-flow.ts — 과제 8)와 찾아 바꾸기(replace-flow.ts — 과제 9, 편집이 "그대로"가 된 줄)가 함께 쓴다.
import { sameVerdict, type LineEdit } from "../core/line-edits.ts";
import type { LinePageInfo } from "../core/line-info.ts";

/** 남는 편집을 새 줄 정보로 거른다. dropped = 뺀 편집 수 */
export function recheck(rest: readonly LineEdit[], info: LinePageInfo): { kept: LineEdit[]; dropped: number } {
  const verdictOf = new Map(info.lines.map((l) => [l.line, l] as const));
  const kept: LineEdit[] = [];
  for (const e of rest) {
    const now = verdictOf.get(e.line);
    // 지문이 다른 줄은 같은 줄이 아니다(엔진은 지문이 맞지 않는 편집을 받지 않는다 — 그 줄의 verdict 는 null)
    if (now === undefined || now.verdict === null || now.print !== e.print) continue;
    // 새 판정을 통째로 쓴다(added·fontName 포함). 새 판정에 새 글자가 있는데 편집의 글꼴 선택과 맞지 않으면(이름·갈래가 다르거나 선택이 없음)
    // 그 글자를 넣은 글꼴을 편집 값이 말하지 못하므로 편집을 통째로 뺀다(4단계 C 과제 7 — 조정자 판정). 새 글자가 사라졌으면 정규형대로 font 만 뺀다
    const fontMatches = e.font !== undefined && now.verdict.fontName === e.font.name && now.verdict.tags.includes(e.font.tag);
    if (now.verdict.added !== undefined && !fontMatches) continue;
    if (sameVerdict(now.verdict, e.verdict)) kept.push(e);
    else if (e.font === undefined || now.verdict.added !== undefined) kept.push({ ...e, verdict: now.verdict });
    else { const { font: _drop, ...rest2 } = e; kept.push({ ...rest2, verdict: now.verdict }); }
  }
  return { kept, dropped: rest.length - kept.length };
}
