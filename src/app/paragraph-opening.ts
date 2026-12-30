// 문단을 열 때의 처음 줄·처음 글(5단계 D — 계획 D10·D15·D40). 순수 계산. 문단 조각에만 든다(D38).
import type { LineInfo } from "../core/line-info.ts";
import { cleanParagraphText, joinLines } from "../core/paragraph-join.ts";

/** 처음 상자(D15): 자동 제안이면 엔진 후보 전체, 아니면 누른 줄과 다음 줄(누른 줄이 사슬의 마지막이면 앞 줄) */
export function initialLines(chain: readonly number[], line: number, auto: boolean): number[] {
  const at = chain.indexOf(line);
  if (auto || at < 0) return [...chain];
  return at + 1 < chain.length ? [chain[at]!, chain[at + 1]!] : [chain[at - 1]!, chain[at]!];
}

/** 처음 글(D10): 그 줄들의 지금 글(줄 편집이 있으면 편집 값)을 잇기 규칙으로 이은 것 */
export function initialText(infos: readonly LineInfo[], lines: readonly number[]): string {
  const by = new Map(infos.map((l) => [l.line, l.text] as const));
  return cleanParagraphText(joinLines(lines.map((n) => by.get(n) ?? ""))).text;
}

/** 사슬에서 다른 문단 편집에 든 줄을 뺀, 누른 줄을 품은 이어진 토막(D40) */
export function freeRun(chain: readonly number[], line: number, taken: ReadonlySet<number>): number[] {
  const at = chain.indexOf(line);
  if (at < 0 || taken.has(line)) return [];
  let a = at, b = at;
  while (a > 0 && !taken.has(chain[a - 1]!)) a--;
  while (b + 1 < chain.length && !taken.has(chain[b + 1]!)) b++;
  return chain.slice(a, b + 1);
}
