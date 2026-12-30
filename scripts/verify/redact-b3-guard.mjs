// 5단계 B3 과제 17 고침 1 I7·고침 2 N1(GC29): 자식 프로세스가 출력하기 직전에 자기 결과의 문자열 값(오류 문구 포함)에서 그 문서의 말(termList)을 찾는다.
// 감시하는 말은 watchOf(최종 고침 — 두 글자 말은 토막 정확 일치, 숫자만인 말은 6 자리 이상). 말을 감시에서 빼지 않고 문자열을 고치지 않는다 —
// 거르는 것은 열쇠 구조뿐이다: 열거 값만 드는 열쇠(ENUM_KEYS)는 값이 닫힌 꼴일 때만 보지 않고, 까닭 문구는 검증기 틀과 정확히 같을 때만 건너뛴다
// (redact-b3-guard-templates.mjs). 걸린 문자열은 "[가림]" 으로 바꾸고 그 수를 낸다(보고 쪽 judgeRedactDoc 이 FAIL 로 둔다). 말은 이 함수 밖으로 나가지 않는다.
import { foldRemnant } from "../../src/core/remnant-text.ts";
import { isTemplate } from "./redact-b3-guard-templates.mjs";

const LETTER = /\p{L}/u;
const DIGITS = /^\p{N}+$/u;
const TOKENS = /[\p{L}\p{N}]+/gu;
/** 이 자식 프로세스의 말(계획이 끝나면 redact-b3-session.mjs timedPlan 이 넣는다 — 출력 직전 guardTerms 가 쓴다) */
export const termHolder = { terms: [] };
/** 검증기가 정한 열거 값만 드는 열쇠(자식 출력 전수 조사 — 고침 2 N1)와 문서 이름 */
const ENUM_KEYS = new Set(["name", "status", "kind", "reasons", "pageBlocked", "group", "format", "mask", "smask", "notApplicable", "lossySkipped", "why", "phase", "side"]);
/** 열거 열쇠의 닫힌 값 꼴(최종 고침 T17 m2 — 이 꼴이 아니면 열거 열쇠 아래라도 본다): 소문자 낱말(-·숫자), 대문자 표지, 문서 파일 이름(name) */
const CLOSED = /^[a-z][a-z0-9-]*$|^[A-Z][A-Z0-9_]*$/;
const closedValue = (key, v) => CLOSED.test(v) || (key === "name" && /^[\w.-]+\.pdf$/i.test(v));

/**
 * 감시할 말 셋(최종 고침 T17 m1·M-13): 글자를 품은 3 글자 묶음 이상(포함 대조), 숫자만인 6 자리 이상(포함 대조),
 * 글자를 품은 2 글자 묶음(토막 정확 일치 — "to" ⊂ "token" 같은 오탐 없이). 그 밖(숫자 5 자리 이하·한 글자)은 쪽 번호·셈과 겹쳐 보지 않는다
 */
function watchOf(terms) {
  const len = (t) => [...t].length;
  return {
    inside: terms.filter((t) => (len(t) >= 3 && LETTER.test(t)) || (len(t) >= 6 && DIGITS.test(t))),
    exact: new Set(terms.filter((t) => len(t) === 2 && LETTER.test(t))),
  };
}

const hit = (w, v) => {
  const f = foldRemnant(v).text;
  return w.inside.some((t) => f.includes(t)) || (w.exact.size > 0 && (v.match(TOKENS) ?? []).some((x) => w.exact.has(foldRemnant(x).text)));
};

/** result 의 문자열 값에서 terms(접은 말)를 찾아 가린 사본과 가린 문자열 수 */
export function guardTerms(result, terms) {
  const w = watchOf(terms);
  if (w.inside.length === 0 && w.exact.size === 0) return { result, leaks: 0 };
  let leaks = 0;
  const walk = (v, key) => {
    if (typeof v === "string") {
      if ((ENUM_KEYS.has(key) && closedValue(key, v)) || isTemplate(v) || !hit(w, v)) return v;
      leaks++;
      return "[가림]";
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, key));
    if (v !== null && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
    return v;
  };
  return { result: walk(result, null), leaks };
}
