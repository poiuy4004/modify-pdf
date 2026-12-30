// 5단계 B1 과제 13(스펙 9.1 B1): verify:redact 의 기준 판정 함수. 값(글자 수·원점·추출 수·화소 차 수·해시 수)을 받아 { status, reason, … } 를 낸다.
// PDF 를 그리고 읽는 일은 redact-checks.mjs, 흐름은 redact-child.mjs 가 맡는다. 판정 꼴과 합치기는 A 의 image-criteria.mjs 를 그대로 쓴다.
// status: PASS / FAIL / SKIP(까닭) / INVALID(양성 대조 실패 — 그 행은 판정할 수 없음).
import { bare } from "./line-checks-flow.mjs";
import { combine, stats, verdict } from "./image-criteria.mjs";
import { LOSSY_POPPLER_MEAN } from "./decode-verdict.mjs";

export { combine, stats, verdict };

/**
 * 문서마다 표본으로 재는 기준: B1 ①~⑤·⑧(c*)과 5단계 B2 과제 11 의 B2 ②~⑦(b* — 스펙 9.1 B2: ② 폼 사본, ③ 다시 쓴 그림, ④ 옛 스트림 없음, ⑤ 통째로 지운 그림,
 * ⑥ 인라인, ⑦ 폼 안 글자). B1 ⑥⑦⑨⑩ 은 합성 fixture·변이로 대신한다(redact-report.mjs SYNTHETIC).
 * 5단계 B3 과제 17 의 r1~r4(심은 곳 찾음·지우기가 비움·링크 같은 곳·덮음 — 판정은 redact-b3-checks.mjs)
 */
export const CRITERIA = ["c1", "c2", "c3", "c4", "c5", "c8", "b2", "b3", "b4", "b5", "b6", "b7", "r1", "r2", "r3", "r4"];
/** 남은 글자 원점 "0pt"의 수치 여유(엔진 시험 redact-show.test.ts 와 같은 1e-6 — 보정 숫자를 전체 정밀도로 적어 부동소수 오차만 남는다) */
export const ORIGIN_TOL = 1e-6;
/**
 * 영역 안 "검정"의 채널 여유(0~255). PDF.js 의 반쯤 덮인 칸은 덜 덮인 몫이 BLACK_TOL/255(약 3%)를 넘어야 드러나므로, ④ 가 어느 격자 자리에서든 잡는
 * 빈틈은 PDF.js 약 1.28화소(1 + INSET_PX 0.25 + 8/255), poppler 1.25화소(화소 가운데 규칙이라 0 또는 255 — redact-paint.mjs)다. 100dpi 에서 1pt 는 1.39화소
 */
export const BLACK_TOL = 8;
/** 영역의 글로 추출을 견줄 가장 짧은 조각(공백 뺀 글자 수 — 더 짧으면 쪽의 다른 곳과 우연히 같아 견줄 수 없다) */
export const MIN_TEXT = 3;

/**
 * ① 결과를 다시 읽은 글자: hits = 판정 상자가 적용(안 막힌) 영역에 걸친 결과 글자 수(0 이어야), before·after = 가리기 없는 저장·결과의 그 쪽 글자 수,
 * union = 가리기 없는 저장에서 따로 셈한 걸친 글자의 합집합 수(줄어든 수와 같아야), reported·perArea = 보고된 영역별 glyphs 합과 따로 셈한 영역별 수의 합(같아야).
 * 두 영역에 걸친 글자는 영역마다 세므로 보고 합은 합집합보다 클 수 있다 — 그래서 줄어든 수는 합집합과, 보고는 영역별 따로 셈과 견준다.
 * 원본(가리기 없는 저장)을 읽지 못하면 SKIP, 원본은 읽히는데 결과를 읽지 못하면 FAIL(내용 패치가 스트림을 깨뜨렸을 수 있다 — 수정 1차, 검토 Important 2).
 * lineCount = 열린 줄 영역에 걸친 글자를 따로 센 수(줄 영역이 없으면 undefined). 0 이면 양성 대조 실패로 INVALID(엔진 보고·따로 셈이 함께 0 인 공허한 통과 — 검토 Minor 3)
 */
export function checkGlyphsGone({ hits, before, after, union, reported, perArea, lineCount }) {
  if (before === null) return verdict("SKIP", "그 쪽 글자를 읽지 못함(원본에 글 모형 없음)");
  if (after === null) return verdict("FAIL", "원본은 읽히는데 가린 결과의 글 모형을 읽지 못함");
  const drop = before - after;
  const problems = [
    hits > 0 && `영역에 걸친 글자가 ${hits}개 남음`,
    drop !== union && `글자 수 ${before} → ${after}(줄어든 ${drop}, 걸친 글자 ${union})`,
    reported !== perArea && `보고된 글자 ${reported} ≠ 따로 셈 ${perArea}`,
  ].filter(Boolean);
  const values = { hits, before, after, union, reported, perArea, lineCount };
  if (problems.length) return verdict("FAIL", problems.join(", "), values);
  if (lineCount === 0) return verdict("INVALID", "양성 대조 실패 — 열린 줄 영역에 걸친 글자를 따로 셈해 0", values);
  return verdict("PASS", null, values);
}

/** 겹치지 않는 나타남 수(빈 글은 0) */
export function occurrences(hay, needle) {
  if (needle.length === 0) return 0;
  let n = 0;
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + needle.length)) n++;
  return n;
}

/** 뺀 글자들({ k, text })을 찍힌 차례가 이어진 조각으로 묶은 글(공백·붙임표 뺌 — bare). 대응표가 없는 글자는 조각을 끊는다. min 글자보다 짧은 조각은 뺀다 */
export function textRuns(glyphs, min = MIN_TEXT) {
  const runs = [];
  let cur = "", last = -2;
  const close = () => { if (cur.length >= min) runs.push(cur); cur = ""; };
  for (const g of [...glyphs].sort((a, b) => a.k - b.k)) {
    if (g.k !== last + 1 || g.text === null) close();
    if (g.text !== null) cur += bare(g.text);
    last = g.k;
  }
  close();
  return runs;
}

/**
 * ② 추출: inside = 결과 쪽에서 원점(pdftotext 는 낱말 상자 가운데, PDF.js 는 글 조각 transform)이 적용 영역 안인 수(null = 추출하지 못함 → FAIL).
 * control = 같은 좌표 변환으로 가리기 없는 저장에서 센 수(양성 대조 — 수정 1차, 검토 Important 1). 기대(expected — 수정 2차)는 걸친 글자 가운데
 * 그 도구의 원점 규칙으로 영역 안인 것에서 나온 수다(redact-checks.mjs extractExpect — 판정 상자만 걸치고 원점은 밖인 글자는 원점 기준 추출에 안 잡힌다).
 * 기대 > 0 인데 control 0(또는 원본 추출 실패 — 기대 null)이면 INVALID, 기대 0 이면 그 도구는 대조 해당 없음(notApplicable 에 기록).
 * located = 원점이 영역 안인 걸친 글자 수(glyphs)와 그 원점을 pdftotext 낱말 상자에서 찾은 수(found): glyphs > 0 인데 found 0 이면 좌표 변환이 어긋난 것(INVALID).
 * texts = 영역의 글 조각마다 inArea(뺀 글자의 조각들에 나타난 수)와 [가리기 없는 저장, 결과] 의 나타남 수. 원본에서 찾았으면(≥ 1) 결과에서
 * min(inArea, 원본 수) 이상 줄어야 한다(검토 Minor 1 — 같은 조각이 영역에 두 번 있으면 둘 다). 원본에서도 못 찾은 조각은 unchecked 로 센다
 */
export function checkExtract({ inside, control, expected, located, texts }) {
  const problems = [], invalid = [], notApplicable = [];
  for (const tool of ["pdftotext", "pdfjs"]) {
    if (inside[tool] === null) problems.push(`${tool} 로 추출하지 못함`);
    else if (inside[tool] > 0) problems.push(`${tool} 원점이 영역 안인 글 ${inside[tool]}`);
    if (expected[tool] === null) invalid.push(`${tool} 원본을 추출하지 못함`);
    else if (expected[tool] === 0) notApplicable.push(tool);
    else if (!(control[tool] > 0)) invalid.push(`${tool} 원본에서 원점이 영역 안인 글 ${control[tool]}(기대 ${expected[tool]})`);
  }
  if (located.glyphs > 0 && located.found === 0) invalid.push(`원점이 영역 안인 걸친 글자 ${located.glyphs}개를 pdftotext 낱말에서 찾지 못함(좌표 변환 불일치)`);
  let checked = 0, unchecked = 0;
  for (const t of texts) {
    for (const tool of ["pdftotext", "pdfjs"]) {
      const [before, after] = t[tool];
      if (!(before >= 1)) { unchecked++; continue; }
      checked++;
      const need = Math.min(t.inArea, before);
      if (before - after < need) problems.push(`${tool} 에 영역의 글 「${t.text.slice(0, 20)}」 이 남음(${before} → ${after}, 영역 안 ${t.inArea})`);
    }
  }
  const values = { inside, control, expected, located, notApplicable, checked, unchecked };
  if (problems.length) return verdict("FAIL", problems.join(", "), values);
  if (invalid.length) return verdict("INVALID", `양성 대조 실패 — ${invalid.join(", ")}`, values);
  return verdict("PASS", null, values);
}

/** ③ 남은 글자의 원점(차례대로 — 기대 = 가리기 없는 저장에서 뺄 글자를 걸러 낸 것)이 ORIGIN_TOL 안. 원본을 읽지 못하면 SKIP, 결과만 읽지 못하면 FAIL */
export function checkOriginsKept(expected, actual) {
  if (expected === null) return verdict("SKIP", "그 쪽 글자를 읽지 못함(원본에 글 모형 없음)");
  if (actual === null) return verdict("FAIL", "원본은 읽히는데 가린 결과의 글 모형을 읽지 못함");
  if (expected.length !== actual.length) return verdict("FAIL", `남은 글자 수 ${expected.length} ≠ 결과 ${actual.length}`);
  let moved = 0, max = 0;
  expected.forEach((g, i) => {
    const d = Math.hypot(g.x - actual[i].x, g.y - actual[i].y);
    if (d > ORIGIN_TOL) moved++;
    max = Math.max(max, d);
  });
  return verdict(moved ? "FAIL" : "PASS", moved ? `움직인 글자 ${moved}개(최대 ${max.toFixed(4)}pt)` : null, { glyphs: expected.length, moved, max });
}

/**
 * ④ black = 그리개마다 영역 안(실제 그림의 소수 화소 좌표에서 INSET_PX(0.5화소) 이상 안쪽인 칸 — 수정 1차, 조사 Class A) 화소 수 total 과 검정이 아닌 수 light
 * (null = 그리지 못함). 안 화소가 하나도 없으면 견줄 것이 없어 FAIL(공허한 통과가 아님).
 * outside = 그리개마다 { strict, loose, recheck }(null = 그리지 못함): strict = (영역 ∪ 뺀 것의 상자 ∪ 흔들림 구역) 밖 다른 화소 — 문턱 0,
 * loose = 흔들림 구역(뺀 글자가 든 찍기 묶음에서 그 뒤에 남은 글자의 상자 — jitterGlyphs) 안 다른 화소, recheck = loose > 0 일 때 다른 해상도로 다시 그린
 * (영역 ∪ 뺀 것) 밖 다른 화소 수(null = 다시 그리지 못함). 흔들림 구역 안의 차이는 그리개의 글리프 양자화 경계(조사 Class B)일 수 있으므로,
 * ③ 이 PASS(originsExact — 남은 원점이 모형에서 같다)이고 다른 해상도에서 0 일 때만 PASS + 기록(jitter). 실제로 움직였으면 두 해상도 모두 다르다.
 * lossy(5단계 B2 과제 11 — D24·조정자 결정): 그리개마다 손실 원본을 다시 쓴 그리기 상자 안(채운 칸 밖)의 { mean, max, over } — 평균 > LOSSY_POPPLER_MEAN 이면 FAIL,
 * 최대·큰 차는 기록만. 재지 못했으면(null) FAIL. 상자 안이 모두 뺀 칸이라 잰 화소가 0 이면 PASS 로 세지 않고 lossySkipped 에 기록한다(고침 1 M1 —
 * ④ 의 다른 판정은 그대로라 기준 전체를 SKIP 으로 하지는 않는다)
 */
export function checkPaint({ black, outside, originsExact, lossy = {} }) {
  const problems = [];
  const jitter = {};
  for (const tool of ["pdfjs", "poppler"]) {
    const b = black[tool];
    if (b === null || b === undefined) problems.push(`${tool} 영역 안을 그리지 못함`);
    else if (b.total === 0) problems.push(`${tool} 영역 안 화소 없음`);
    else if (b.light > 0) problems.push(`${tool} 영역 안 검정 아닌 화소 ${b.light}/${b.total}`);
    const o = outside[tool];
    if (o === null || o === undefined || o.strict < 0) { problems.push(`${tool} 상자 밖을 견주지 못함`); continue; }
    if (o.strict > 0) problems.push(`${tool} 상자 밖 다른 화소 ${o.strict}`);
    if (o.loose === 0) continue;
    jitter[tool] = o.loose;
    if (!originsExact) problems.push(`${tool} 흔들림 구역 다른 화소 ${o.loose}(③ 이 PASS 가 아님)`);
    else if (o.recheck === null || o.recheck === undefined) problems.push(`${tool} 흔들림 구역 다른 화소 ${o.loose} — 다른 해상도로 다시 그리지 못함`);
    else if (o.recheck > 0) problems.push(`${tool} 흔들림 구역 다른 화소 ${o.loose}, 다른 해상도에서도 ${o.recheck}`);
  }
  const lossySkipped = [];
  for (const [tool, st] of Object.entries(lossy)) {
    if (st === null) problems.push(`${tool} 손실 원본 그리기 상자를 견주지 못함`);
    else if (st.pixels === 0) lossySkipped.push(tool);
    else if (st.mean > LOSSY_POPPLER_MEAN) problems.push(`${tool} 손실 원본 그리기 상자 평균 차 ${st.mean.toFixed(3)} > ${LOSSY_POPPLER_MEAN}`);
  }
  return verdict(problems.length ? "FAIL" : "PASS", problems.join(", ") || null, { black, outside, jitter, lossy, ...(lossySkipped.length ? { lossySkipped } : {}) });
}

/**
 * 흔들림 구역의 글자(조사 Class B): 뺀 글자(removed — k 집합)가 든 글자 묶음(BT…ET — block)마다, 그 묶음의 첫 뺀 글자보다 뒤에 찍힌 남은 글자.
 * 찍기 다시 쓰기는 뺀 글자의 전진 합을 TJ 숫자로 바꾸므로 그 뒤 글자의 x 가 부동소수 끝자리만큼 달라질 수 있다(redact-show.ts).
 * 5단계 B2 과제 11: 폼 안 글자도 폼 사본의 찍기를 같은 방법으로 다시 쓰므로 본다 — 묶음 번호는 "f" + 폼 실행 번호(redact-checks.mjs glyphBook). 묶음이 없으면(null) 뺀다
 */
export function jitterGlyphs(glyphs, removed) {
  const first = new Map();
  for (const g of glyphs) if (removed.has(g.k) && g.block !== null && g.block !== undefined && !(first.get(g.block) <= g.k)) first.set(g.block, g.k);
  return glyphs.filter((g) => !removed.has(g.k) && first.has(g.block) && g.k > first.get(g.block));
}

/**
 * ⑤ 다 덮은 그림의 원래 스트림 해시를 수로 판정한다(A 넘김 교훈 — 같은 바이트의 다른 객체가 있을 수 있다). before·after = 가리기 없는 저장(양성 대조 — 0 이면
 * INVALID)·결과에서 그 해시를 가진 스트림 수, removed = 사라져야 할 그림 객체 가운데 그 해시인 수, kept = 저장 알림의 남은 그림 객체 수(문서 전체 — D19′).
 * 두 갈래 모두 수가 removed 만큼 줄어야 한다. expectGone(문서의 모든 그리기를 지움): 지운 그림이 모두 사라져야 하면(allGone) kept 0.
 * 아니면(다른 곳에서도 그림): 그 바이트가 결과에 남고(after ≥ 1) kept ≥ 1. 다른 곳에서 쓰는 그림은 남되, 같은 바이트의 다른 객체(그 쪽만 쓰던 사본)는
 * 정당하게 지워질 수 있다 — removed 는 그런 사본까지 센다(수정 1차, 조사 Class C: ecma-404 같은 해시 12 → 10).
 * elsewhere = 객체 단위 확인(수정 2차 — 수끼리 상쇄되는 오류를 막는다): 원본에서 그 그림을 (지우지 않는 그리기로) 그리는 쪽 수(pages)와, 결과의
 * 그 쪽에서도 같은 바이트의 그림을 그리는 쪽 수(kept). pages 가 0 이면(폼 안에서만 그림) 볼 것이 없어 기록만
 */
export function checkImageGone({ before, after, removed, expectGone, kept, allGone, elsewhere }) {
  if (!(before > 0)) return verdict("INVALID", "양성 대조 실패 — 가리기 없는 저장에서 그 그림 스트림 해시를 찾지 못함");
  const drop = before - after;
  const problems = expectGone
    ? [drop !== removed && `지운 그림 자료의 수(같은 해시 ${before} → ${after}, 사라질 것 ${removed})`, allGone && kept !== 0 && `남은 그림 객체 ${kept}`]
    : [
        drop !== removed && `다른 곳에서도 그리는 그림 자료의 수(같은 해시 ${before} → ${after}, 사라질 사본 ${removed})`,
        !(after >= 1) && "다른 곳에서도 그리는 그림 자료가 결과에 없음",
        !(kept >= 1) && `남은 그림 객체 ${kept}`,
        elsewhere?.pages > 0 && elsewhere.kept < elsewhere.pages && `다른 곳에서 그리는 쪽 ${elsewhere.pages} 가운데 결과에서도 같은 그림을 그리는 쪽 ${elsewhere.kept}`,
      ];
  const list = problems.filter(Boolean);
  return verdict(list.length ? "FAIL" : "PASS", list.join(", ") || null, { before, after, removed, expectGone, kept, elsewhere: elsewhere ?? null });
}

/**
 * ⑧ 막힌 영역이 있는 쪽(가리기 계산과 같은 report 다시 쓰기의 결과): 모든 영역이 막혔으면 그 쪽 내용(풀린 바이트)이 가리기 없는 저장과 같아야 하고,
 * 일부만 막혔으면 줄어든 글자 수(before − after) = 안 막힌 영역에 걸친 글자의 합집합(막힌 영역에만 걸친 글자를 조용히 지우지 않았다).
 * 원본 글자를 읽지 못하면 SKIP, 원본은 읽히는데 결과를 읽지 못하면 FAIL(수정 1차 — 검토 Important 2)
 */
export function checkBlockedPage({ allBlocked, sameContent, before, after, union }) {
  if (allBlocked) return verdict(sameContent ? "PASS" : "FAIL", sameContent ? null : "모든 영역이 막혔는데 그 쪽 내용이 바뀜");
  if (before === null || before === undefined) return verdict("SKIP", "그 쪽 글자를 읽지 못함(원본에 글 모형 없음)");
  if (after === null || after === undefined) return verdict("FAIL", "원본은 읽히는데 report 결과의 글 모형을 읽지 못함");
  const drop = before - after;
  return verdict(drop === union ? "PASS" : "FAIL", drop === union ? null : `막힌 영역이 있는 쪽에서 줄어든 글자 ${drop} ≠ 안 막힌 영역의 걸친 글자 ${union}`, { drop, union });
}

/**
 * 가리기 계산 결과(쪽 보고 목록)의 영역 수·막힌 수·까닭별 수(byReason — 쪽 전체 까닭이 먼저, app/redact-state.ts areaReason 과 같다 — B1 보고와 견주는 셈)와
 * 영역의 까닭 모두를 센 수(byReasonAll — 5단계 B2 과제 11 ⑧: 쪽 전체 까닭과 영역 reasons 를 겹치지 않게 모두)
 */
export function blockedStats(pages) {
  const byReason = {}, byReasonAll = {};
  let areas = 0, blocked = 0;
  for (const p of pages) {
    for (const a of p.areas) {
      areas++;
      const why = p.pageBlocked ?? a.blocked;
      if (why === null) continue;
      blocked++;
      byReason[why] = (byReason[why] ?? 0) + 1;
      for (const r of new Set([p.pageBlocked, ...(a.reasons ?? [a.blocked])].filter((x) => x !== null && x !== undefined))) byReasonAll[r] = (byReasonAll[r] ?? 0) + 1;
    }
  }
  return { areas, blocked, byReason, byReasonAll };
}
