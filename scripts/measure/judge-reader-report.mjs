// 판정 경로 재측정(4단계 C 과제 2 — 계획 D3, 개정 1 의 새 문)의 순수 셈: 행 비교, 문 판정, 거리 분포, 요약 글.
// 문: ⓪ 표본 ⓐ 판정 같음 ⓑ 두 길(제품 길 / 선행 측정 꼴) 거리 0.5‰ 안 ≥ 99% + 제품 길 경로가 모두 Float32(Float16 하나라도 → 막힘)
// + 판정 가능(unknown 아님) 행 수 ≥ 선행 측정 판정 가능 행 수의 95%(다시 열 수 있는 행 가운데 — 범위가 다시 줄지 않았는가).
// 파일을 읽지 않는다(judge-reader.test.mjs 가 이 함수들만 시험한다). 수치는 조정자가 고정한 그대로다 — 고치지 않는다.
import { dropDegenerate, hasInk } from "../../src/core/em-path.ts";
import { OUTLINE_STOP } from "../../src/core/glyph-font-limits.ts";
import { emDistance } from "../../src/judge/outline-distance.ts";

/** D3 ⓪: 다시 열 수 있고 글리프 수가 같은 행이 이만큼 있어야 문을 판정한다 */
export const GATE_SAMPLE = Object.freeze({ same: 10, neighbor: 15, other: 30 });
/** D3 ⓑ: 두 길 거리가 이 값(‰em) 이하인 글자가 GATE_GLYPH_RATIO 이상 */
export const GATE_GLYPH_TOL = 0.5;
export const GATE_GLYPH_RATIO = 0.99;
/** 분포를 보일 문턱(‰em) */
export const DIST_STEPS = Object.freeze([0.1, 0.25, 0.5, 1, 2]);
export const GATE_GROUPS = Object.freeze(["same", "same-assumed", "neighbor", "other"]);
/** 개정 1: 판정 가능 행 수가 선행 측정의 이 비율 이상 */
export const GATE_JUDGEABLE_RATIO = 0.95;

const isSame = (g) => g === "same" || g === "same-assumed";

/**
 * 행 하나의 비교. status: ok(다시 열었고 글리프 수 같음) | missing(다시 열 수 없음) | changed(파일이 바뀜) | error.
 * 돌려줌: equal(이번 R2 = 선행 측정 R2), breach(ⓐ 를 깨는가 — same 계열은 다르면, neighbor·other 는 reject → accept 이면), note(기록할 변화)
 */
export function compareRow({ group, status, recorded, now }) {
  if (status !== "ok") return { equal: null, breach: false, note: null };
  const equal = recorded === now;
  let breach = false;
  if (isSame(group)) breach = !equal;
  else if (group === "neighbor" || group === "other") breach = recorded === "reject" && now === "accept";
  const note = equal ? null : `${recorded} → ${now}`;
  return { equal, breach, note };
}

/** 두 길(엔진 / PDF.js)의 글자 경로 거리(‰em). 둘 다 잉크가 없으면 0, 한쪽만이면 ∞, 한쪽이라도 모름(null)이면 ∞ */
export function twoPathDistance(a, b) {
  if (a === null || b === null) return Infinity;
  const pa = dropDegenerate(a), pb = dropDegenerate(b);
  const ia = hasInk(pa), ib = hasInk(pb);
  if (!ia && !ib) return 0;
  if (ia !== ib) return Infinity;
  return emDistance(pa, pb, OUTLINE_STOP);
}

/** 거리 분포: 글자 수, 문턱마다 그 이하 비율, 최댓값 */
export function distribution(ds) {
  const n = ds.length;
  const le = Object.fromEntries(DIST_STEPS.map((t) => [String(t), n === 0 ? null : ds.filter((d) => d <= t).length / n]));
  return { n, le, max: n === 0 ? null : Math.max(...ds) };
}

/** 그룹별 표본 수(status ok 인 행) */
function sampleCounts(rows) {
  const ok = rows.filter((r) => r.status === "ok");
  return {
    same: ok.filter((r) => isSame(r.group)).length,
    neighbor: ok.filter((r) => r.group === "neighbor").length,
    other: ok.filter((r) => r.group === "other").length,
  };
}

/** 판정 가능 행: 다시 열 수 있는 행(status ok) 가운데 선행 측정·이번이 unknown 이 아닌 수 */
export function judgeableCounts(rows) {
  const ok = rows.filter((r) => r.status === "ok");
  const recorded = ok.filter((r) => r.recorded !== "unknown").length;
  const now = ok.filter((r) => r.now !== null && r.now !== "unknown").length;
  return { recorded, now, ratio: recorded === 0 ? null : now / recorded, pass: recorded > 0 && now >= GATE_JUDGEABLE_RATIO * recorded };
}

/**
 * 문 판정(개정 1, 검토 수정 1): rows = [{ group, status, recorded, now }], glyphDistances = 두 길 거리 목록(짝 없는 코드는 ∞ 로 넣는다),
 * arrays = 제품 길 경로 배열 꼴 { float16, float32 }, hadFloat16 = 제품 길 자식마다 지우기 전에 Float16Array 가 있었는가(true/false, 재지 못했으면 null).
 * 문 그룹의 오류 행(자식 실패·시간 초과·RSS 상한)이 하나라도 있으면 막힘 — 말없이 빼지 않는다(다시 열 수 없음·바뀜만 뺀다).
 * Float16Array 가 처음부터 없던 자식이 있거나 하나도 재지 못했으면 "Float32 만 나옴" 이 증명이 아니므로 판정 불가.
 */
export function gateVerdict(rows, glyphDistances, arrays = { float16: 0, float32: 0 }, hadFloat16 = [true]) {
  const counts = sampleCounts(rows);
  const enough = counts.same >= GATE_SAMPLE.same && counts.neighbor >= GATE_SAMPLE.neighbor && counts.other >= GATE_SAMPLE.other;
  const breaches = rows.filter((r) => compareRow(r).breach).length;
  const within = glyphDistances.filter((d) => d <= GATE_GLYPH_TOL).length;
  const ratio = glyphDistances.length === 0 ? null : within / glyphDistances.length;
  const a = breaches === 0;
  const b = ratio !== null && ratio >= GATE_GLYPH_RATIO;
  const precision = { pass: arrays.float16 === 0 && arrays.float32 > 0, ...arrays };
  const judgeable = judgeableCounts(rows);
  const errors = rows.filter((r) => r.status === "error" && GATE_GROUPS.includes(r.group)).length;
  const measured = hadFloat16.filter((v) => v !== null);
  const float16Env = measured.length > 0 && measured.every((v) => v === true);
  const verdict = !enough ? "판정 불가(표본 부족)" : !float16Env ? "판정 불가(Float16Array 없는 환경)"
    : a && b && precision.pass && judgeable.pass && errors === 0 ? "통과" : "막힘";
  return { verdict, sample: { ...counts, enough }, a: { pass: a, breaches }, b: { pass: b, ratio, within, n: glyphDistances.length }, precision, judgeable,
    errors: { pass: errors === 0, n: errors }, float16Env: { pass: float16Env, measured: measured.length, missing: measured.filter((v) => v === false).length } };
}

/** 그룹별 표: 그룹 → { rows, ok, missing, changed, error, equal, differ, breach, 판정 분포(이번) } */
export function groupTable(rows) {
  const out = {};
  for (const r of rows) {
    const t = (out[r.group] ??= { rows: 0, ok: 0, missing: 0, changed: 0, error: 0, equal: 0, differ: 0, breach: 0, now: {} });
    t.rows++;
    t[r.status] = (t[r.status] ?? 0) + 1;
    const c = compareRow(r);
    if (c.equal === true) t.equal++;
    if (c.equal === false) t.differ++;
    if (c.breach) t.breach++;
    if (r.status === "ok") t.now[r.now] = (t.now[r.now] ?? 0) + 1;
  }
  return out;
}

const pct = (v) => (v === null ? "—" : `${(v * 100).toFixed(2)}%`);
const num = (v) => (v === null ? "—" : Number.isFinite(v) ? v.toFixed(4) : "∞");

/** summary.md 글. 첫 줄은 늘 "문: 통과/막힘/판정 불가(표본 부족)" */
export function summaryMarkdown(s) {
  const g = s.gate;
  const lines = [`문: ${g.verdict}`, "", `- ⓪ 표본(같음·같음 가정 / 이웃 / 남): ${g.sample.same} / ${g.sample.neighbor} / ${g.sample.other} (하한 ${GATE_SAMPLE.same} / ${GATE_SAMPLE.neighbor} / ${GATE_SAMPLE.other}) — ${g.sample.enough ? "충분" : "부족"}`,
    `- ⓐ 판정 어긋남(같음 계열 R2 다름 + 이웃·남 reject → accept): ${g.a.breaches} — ${g.a.pass ? "통과" : "막힘"}`,
    `- ⓑ 두 길(제품 / 선행 측정 꼴) 거리 ≤ ${GATE_GLYPH_TOL}‰ 글자: ${g.b.within}/${g.b.n} = ${pct(g.b.ratio)} (하한 ${GATE_GLYPH_RATIO * 100}%) — ${g.b.pass ? "통과" : "막힘"}`,
    `- ⓑ 제품 길 경로 배열: Float32 ${g.precision.float32}, Float16 ${g.precision.float16} — ${g.precision.pass ? "통과" : "막힘"}`,
    `- 판정 가능 행(다시 엶 가운데 unknown 아님): 이번 ${g.judgeable.now} / 선행 측정 ${g.judgeable.recorded} = ${pct(g.judgeable.ratio)} (하한 ${GATE_JUDGEABLE_RATIO * 100}%) — ${g.judgeable.pass ? "통과" : "막힘"}`,
    `- 문 그룹의 오류 행(자식 실패·시간 초과·RSS 상한): ${g.errors.n} — ${g.errors.pass ? "통과" : "막힘"}`,
    `- 제품 길 자식이 지우기 전에 Float16Array 가 있었음: 잰 자식 ${g.float16Env.measured}, 없던 자식 ${g.float16Env.missing} — ${g.float16Env.pass ? "확인" : "판정 불가"}`,
    "", "## 그룹별", "", "| 그룹 | 행 | 다시 엶 | 열 수 없음 | 바뀜 | 오류 | 같음 | 다름 | 어긋남 | 이번 판정 |", "|---|---|---|---|---|---|---|---|---|---|"];
  for (const [group, t] of Object.entries(s.groups)) {
    lines.push(`| ${group} | ${t.rows} | ${t.ok} | ${t.missing} | ${t.changed} | ${t.error} | ${t.equal} | ${t.differ} | ${t.breach} | ${Object.entries(t.now).map(([k, v]) => `${k} ${v}`).join(", ")} |`);
  }
  const d = s.distances;
  lines.push("", "## 두 길 거리 분포", "", `글자 ${d.n}, 최댓값 ${num(d.max)}‰`, "", "| ≤ | 비율 |", "|---|---|", ...DIST_STEPS.map((t) => `| ${t}‰ | ${pct(d.le[String(t)])} |`));
  lines.push("", "## 바뀐 행", "", ...(s.changed.length === 0 ? ["없음"] : s.changed.map((c) => `- ${c.doc} · ${c.group} · ${c.file}(${c.label}): ${c.note}${c.breach ? " **어긋남**" : ""} — ${c.why}`)));
  lines.push("", "## 그 밖", "", ...s.notes.map((n) => `- ${n}`));
  return `${lines.join("\n")}\n`;
}
