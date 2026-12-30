// 문단 잇기 규칙과 입력 정리(5단계 D — 스펙 8.2, 계획 D16·D21). 잇기 규칙은 측정(과제 2)으로 바뀔 수 있다 — 사용자는 입력란에서 고친다.
import { graphemeSegmenter } from "./graphemes.ts";
import { MAX_PARAGRAPH_CHARS } from "./paragraph-limits.ts";
import { stripControls } from "./text-input.ts";
import { isCjk } from "./text-wrap.ts";

const lastChar = (s: string): string => [...s].at(-1) ?? "";
const firstChar = (s: string): string => [...s][0] ?? "";

/** 앞 줄 a 와 뒷줄 b 사이에 넣을 것: "" (붙임) / " " / 하이픈을 빼고 붙이면 a 를 자른다. a·b 는 앞뒤 공백을 이미 걷은 글이다 */
function joint(a: string, b: string, explicit: boolean): { readonly head: string; readonly gap: string } {
  if (explicit) return { head: a, gap: " " }; // 앞 줄 글이 공백으로 끝나면 그 공백이 이음이다(하나만 — 붙이거나 하이픈을 빼지 않는다)
  if (isCjk(lastChar(a)) && isCjk(firstChar(b))) return { head: a, gap: "" };
  if (a.endsWith("-") && /^[a-z]/u.test(b)) return { head: a.slice(0, -1), gap: "" };
  return { head: a, gap: " " };
}

/** 줄 글들을 한 글로 잇는다(위 → 아래). 줄 끝·머리의 공백은 걷고 이음 자리에는 공백을 많아야 하나만 둔다 */
export function joinLines(texts: readonly string[]): string {
  let out = "", explicit = false;
  for (const raw of texts) {
    const t = raw.trim();
    if (t === "") continue;
    if (out !== "") {
      const j = joint(out, t, explicit);
      out = `${j.head}${j.gap}${t}`;
    } else out = t;
    explicit = /\s$/u.test(raw);
  }
  return out;
}

/** 문단 입력 거르기: 줄바꿈·탭 → 공백, 제어·방향 문자 빼기, 공백(U+0020) 연속을 하나로, 앞뒤 공백 빼기, MAX_PARAGRAPH_CHARS 에서 자름 */
export function cleanParagraphText(raw: string): { readonly text: string; readonly clipped: boolean } {
  const text = stripControls(raw).replace(/\n/g, " ").replace(/ {2,}/g, " ").trim();
  if (text.length <= MAX_PARAGRAPH_CHARS) return { text, clipped: false };
  let end = 0;
  for (const { index, segment } of graphemeSegmenter.segment(text)) {
    if (index + segment.length > MAX_PARAGRAPH_CHARS) break;
    end = index + segment.length;
  }
  return { text: text.slice(0, end).trimEnd(), clipped: true };
}
