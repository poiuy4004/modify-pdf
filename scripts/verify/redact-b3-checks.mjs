// 5단계 B3 과제 17(스펙 9.1 B3): verify:redact 의 남은 곳 찾기 기준 r1~r4 판정 함수·공허 검사·보고의 말 찾기(GC29). 값은 자식(redact-b3-corpus.mjs·
// redact-b3-synthetic-run.mjs)이 만든다. 판정 꼴은 B1·B2 와 같다(verdict — PASS / FAIL / SKIP / INVALID, judged = 판정한 대상 수).
// 보고에는 셈·쪽 번호·사각형·id 만 둔다 — 찾은 글·말·질의는 이 함수들에 들어오지 않는다(GC29).
import { verdict } from "./image-criteria.mjs";

export const B3_CRITERIA = Object.freeze(["r1", "r2", "r3", "r4"]);
export const B3_LABELS = Object.freeze({ r1: "B3① 심은 곳 찾음", r2: "B3② 지우기가 비움", r3: "B3③ 링크 같은 곳", r4: "B3④ 덮음" });
/** 합성 문서에 심은 말의 꼴(보고 JSON·Markdown 에 나오면 안 된다 — GC29 의 기계 확인) */
export const PLANTED_NEEDLES = Object.freeze([
  "KIM-7731", "kim-7731", "kim7731", "KIM 7731", "KIM#2D7731",
  Buffer.from("KIM-7731", "latin1").toString("hex"), Buffer.from("KIM-7731", "utf16le").swap16().toString("hex"), // 16진 꼴(고침 1 M4 — 비교는 대소문자 무시)
]);

/**
 * r1 심은 곳 찾음: expected = 판정한 대상 수(합성 — 심은 줄, 코퍼스 — 영역 밖 같은 낱말이 있는 쪽), missing = 셈·쪽 목록에서 빠진 대상(id·쪽 번호),
 * explained = 셈으로 설명된 것(읽지 못한 쪽 등 — 기록만). 대상이 없으면 INVALID(판정할 수 없음)
 */
export function judgeR1({ expected, missing, explained = [] }) {
  if (!(expected > 0)) return verdict("INVALID", "판정할 대상 없음(심은 곳·영역 밖 같은 낱말 0)", { judged: 0, explained });
  if (missing.length > 0) return verdict("FAIL", `셈에서 빠짐: ${missing.join(",")}`, { judged: expected, missing, explained });
  return verdict("PASS", null, { judged: expected, explained });
}

/** 출처마다 허용 수(allow — limited 면 Infinity, 아니면 unreadable 수, 고침 1 I4)를 넘어 남은 값 id 와 면제한 수(출처별 keptBy — 최종 고침 M-12, 기준선과 견준다) */
function leftOver(values, allow) {
  const used = new Map(), left = [];
  let kept = 0;
  for (const v of values.filter((x) => x.before && x.after)) {
    const n = used.get(v.source) ?? 0;
    if (n < (allow[v.source] ?? 0)) { used.set(v.source, n + 1); kept++; }
    else left.push(v.id);
  }
  return { left, kept, keptBy: Object.fromEntries(used) };
}

/**
 * r2 지우기가 비움(D27 — 독립 바이트 검사): values = [{ id, source, before(저장 전 바이트에 있음 — 양성 대조), after(지우기를 켠 저장 바이트에 있음) }],
 * allow = 출처마다 남아도 되는 수(셈에 든 한도·읽지 못함 — GC17), counts = [{ flag, same(확인 창 scrubsIf = 저장 detail.scrubs) }], metaEmpty = pdfinfo -meta 가 비었나,
 * pristine = 적용 영역 없고 깃발을 끈 저장이 원본 그대로인가(16-① — 최종 고침 판정 1, null 은 견주지 못함: 암호 문서만 허용, 고침 1 I5), offSame = 깃발을 다 끈 저장이 B2 출력과 같은가(16-②)
 */
export function judgeR2({ values, allow = {}, counts, metaEmpty, pristine, offSame = null, encrypted = false }) {
  if (values.length === 0 && counts.length === 0) return verdict("SKIP", "지울 값·셈 없음", { judged: 0, valuesJudged: 0 });
  const control = values.filter((v) => !v.before).map((v) => v.id);
  const { left, kept, keptBy } = leftOver(values, allow);
  const problems = [
    left.length > 0 && `남음: ${left.join(",")}`,
    counts.some((c) => !c.same) && `확인 창 셈 ≠ 저장 셈: ${counts.filter((c) => !c.same).map((c) => c.flag).join(",")}`,
    metaEmpty === false && "pdfinfo -meta 가 비지 않음",
    pristine === false && "적용 영역이 없고 깃발을 끈 저장 바이트가 원본과 다름(16-①)",
    pristine === null && !encrypted && "16-① 을 견주지 못함(암호 문서가 아닌데 저장이 결정적이지 않음)",
    offSame === false && "깃발을 다 끈 저장이 지우기 없는 적용 저장과 다름(16-②)",
  ].filter(Boolean);
  const valuesJudged = values.length - control.length;
  const extra = { judged: valuesJudged + counts.length, valuesJudged, left, kept, keptBy, pristineNull: pristine === null };
  if (problems.length > 0) return verdict("FAIL", problems.join(", "), extra);
  if (control.length > 0) return verdict("INVALID", `양성 대조 실패 — 저장 전 바이트에 없음: ${control.join(",")}`, extra);
  return verdict("PASS", null, extra);
}

/**
 * r3 링크 같은 곳: items = [{ id, named(이름 목적지인가), before, after }](목적지 쪽 번호 — 0부터, null = 풀리지 않음). expect = 이름을 바꿨으니 대상이 있어야 함.
 * 모든 짝을 견주되 judged 는 이름 목적지만 센다(고침 1 M6)
 */
export function judgeR3({ items, expect }) {
  const resolved = items.filter((x) => x.before !== null);
  const named = resolved.filter((x) => x.named !== false).length;
  if (named === 0 && resolved.every((x) => x.after === x.before)) {
    return expect ? verdict("INVALID", "이름을 바꿨는데 판정할 이름 목적지가 없음", { judged: 0, arrays: resolved.length }) : verdict("SKIP", "이름을 바꾼 목적지 없음", { judged: 0, arrays: resolved.length });
  }
  const moved = resolved.filter((x) => x.after !== x.before).map((x) => `${x.id}(${x.before}→${x.after ?? "풀리지 않음"})`);
  return verdict(moved.length ? "FAIL" : "PASS", moved.length ? `목적지 쪽이 바뀜: ${moved.join(", ")}` : null, { judged: named, arrays: resolved.length - named, unresolvedBefore: items.length - resolved.length });
}

/** r4 덮음: glyphs = 따로 찾은 일치 글자 수, uncovered = [{ page(1부터), n }] 영역이 품지 못한 구간, explained = 상한·자리 못 정함으로 설명된 구간(기록), mismatch = 허용 안이지만 구간 수가 엔진과 다른 곳(고침 2 N3) */
export function judgeR4({ glyphs, uncovered, explained = 0, mismatch = [], expect }) {
  if (glyphs === 0) return expect ? verdict("INVALID", "양성 대조 실패 — 따로 찾은 일치 글자 0", { judged: 0 }) : verdict("SKIP", "따로 찾은 일치 없음", { judged: 0 });
  const n = uncovered.reduce((s, u) => s + u.n, 0);
  const by = (s) => mismatch.filter((m) => m.side === s).length;
  const why = n ? `품지 못한 구간 ${n}개(${uncovered.map((u) => `${u.page}쪽 ${u.n}`).join(", ")})${mismatch.length ? ` — 상한 허용 안이지만 구간 수 ≠ 엔진 곳 수 ${mismatch.length}건(엔진이 덜 찾음 ${by("engine-fewer")} · 검증기가 덜 찾음 ${by("verifier-fewer")})` : ""}` : null;
  return verdict(n ? "FAIL" : "PASS", why, { judged: glyphs, explained, mismatch });
}

/** 판정한 대상 수(PASS·FAIL 만 — r2 는 값 판정 수) */
export const judgedOf = (d, k) => (["PASS", "FAIL"].includes(d.criteria?.[k]?.status) ? (k === "r2" ? d.criteria[k].valuesJudged : d.criteria[k].judged) ?? 0 : 0);

/** 갈래(코퍼스·합성)마다 판정한 대상이 0 인 기준("갈래:기준" — 종료 코드 1, "판정한 것이 없습니다". 고침 1 I6 — 늘 도는 합성 문서가 코퍼스의 공허를 덮지 않게) */
export function vacuityB3(docs) {
  const groups = { corpus: docs.filter((d) => d.group !== "synthetic"), synthetic: docs.filter((d) => d.group === "synthetic") };
  return Object.entries(groups).flatMap(([g, list]) => B3_CRITERIA.filter((k) => list.reduce((s, d) => s + judgedOf(d, k), 0) === 0).map((k) => `${g}:${k}`));
}

/** 보고 글에 나온 심은 말의 꼴(대소문자 무시) */
export function plantedLeaks(text) {
  const low = text.toLowerCase();
  return PLANTED_NEEDLES.filter((n) => low.includes(n.toLowerCase()));
}
