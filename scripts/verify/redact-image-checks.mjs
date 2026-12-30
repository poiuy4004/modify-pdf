// 5단계 B2 과제 11(스펙 9.1 B2 ③④⑤⑥·공허 검사): 그림 검사의 판정 함수. 값(칸 셈·짝·셈)을 받아 { status, reason, … } 를 낸다(판정 꼴은 redact-criteria.mjs 와 같다).
// 쪽에서 값을 모으는 일은 redact-image-page.mjs, 표본 얻기는 redact-decode.mjs.
// 칸(D6 — 엔진 core/redact-image-cells.ts 와 같은 스펙을 따로 셈): 영역 네 꼭짓점을 그리기 transform 의 역행렬로 단위 정사각형에 옮긴 경계 상자와 닫힌 구간으로 겹치는 칸.
// 칸 (열 i, 행 j) = u ∈ [i/W, (i+1)/W], v ∈ [1−(j+1)/H, 1−j/H] — 표본 첫 행이 그림 공간 위(ISO 32000-1 8.9.5).
// 손실 원본의 문턱(조정자 결정 — 정책 개정): PDF.js 그리기 길(node)의 칸 밖 차 0 이고 poppler(pdfimages) 칸 밖 성분 차 평균 ≤ 2. 최대·큰 차 비율은 기록만.
import { invertMatrix, applyMatrix } from "../../src/core/coords.ts";
import { LOSSY_POPPLER_MEAN } from "./decode-verdict.mjs";
import { verdict } from "./redact-criteria.mjs";

/** 칸 셈의 ε(칸 단위 — 부동소수 끝자리. 엔진 REDACT_CELL_EPS 와 같은 크기를 따로 둔다) */
export const CELL_EPS = 1e-6;
/** transform 을 같다고 볼 여유(사용자 공간 성분 — 내용 바이트가 바뀌어도 cm 숫자는 그대로 옮긴다) */
export const TRANSFORM_TOL = 1e-4;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** 영역 하나(사용자 공간 상자)의 칸(닫힌 열·행 범위 { c0, r0, c1, r1 }) — 그림과 겹치지 않거나 행렬이 넓이 0 이면 null */
export function areaCell(t, width, height, area) {
  const det = t[0] * t[3] - t[1] * t[2];
  if (det === 0 || !Number.isFinite(det)) return null;
  const inv = invertMatrix(t);
  if (!inv.every(Number.isFinite)) return null;
  const pts = [[area[0], area[1]], [area[2], area[1]], [area[2], area[3]], [area[0], area[3]]].map(([x, y]) => applyMatrix(inv, { x, y }));
  const u0 = Math.min(...pts.map((p) => p.x)), u1 = Math.max(...pts.map((p) => p.x)), v0 = Math.min(...pts.map((p) => p.y)), v1 = Math.max(...pts.map((p) => p.y));
  // 만나는지는 그림 공간(단위 정사각형) ε — 그림 크기와 무관(과제 12 앞 고침, 엔진과 같은 스펙). 칸 색인의 ε 은 칸 단위 그대로
  if (u1 < -CELL_EPS || u0 > 1 + CELL_EPS || v1 < -CELL_EPS || v0 > 1 + CELL_EPS) return null;
  const t0 = 1 - clamp(v1, 0, 1), t1 = 1 - clamp(v0, 0, 1);
  return {
    c0: clamp(Math.floor(clamp(u0, 0, 1) * width - CELL_EPS), 0, width - 1), c1: clamp(Math.ceil(clamp(u1, 0, 1) * width + CELL_EPS) - 1, 0, width - 1),
    r0: clamp(Math.floor(t0 * height - CELL_EPS), 0, height - 1), r1: clamp(Math.ceil(t1 * height + CELL_EPS) - 1, 0, height - 1),
  };
}

/** 영역들의 칸(겹치지 않는 영역은 뺀다) */
export const imageCells = (t, width, height, areas) => areas.map((a) => areaCell(t, width, height, a)).filter((c) => c !== null);

/** 단위 정사각형의 네 꼭짓점을 transform 으로 옮긴 사용자 공간 경계 상자 */
export function paintBox(t) {
  const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => ({ x: t[0] * x + t[2] * y + t[4], y: t[1] * x + t[3] * y + t[5] }));
  return [Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y))];
}

/** 칸 범위(그림 크기 width×height)를 한 칸 넓혀 그 그리기의 사용자 공간 상자로(D24 — 채운 칸 둘레 1칸) */
export function cellBox(t, width, height, c) {
  const u0 = Math.max(0, c.c0 - 1) / width, u1 = Math.min(width, c.c1 + 2) / width;
  const v0 = 1 - Math.min(height, c.r1 + 2) / height, v1 = 1 - Math.max(0, c.r0 - 1) / height;
  const pts = [[u0, v0], [u1, v0], [u0, v1], [u1, v1]].map(([x, y]) => ({ x: t[0] * x + t[2] * y + t[4], y: t[1] * x + t[3] * y + t[5] }));
  return [Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y))];
}

const sameTransform = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= TRANSFORM_TOL * Math.max(1, Math.abs(v)));
/** 크기가 같은가(고침 1 M3): pdfimages 줄이 둘 다 있으면 그 크기(PDF.js 가 줄여 푼 JPX 도 원래 크기로), 아니면 PDF.js 그리기 크기. 다시 쓴 그림은 크기가 같다 */
const sameSize = (a, b) => (a.row && b.row ? a.row.width === b.row.width && a.row.height === b.row.height : a.width === b.width && a.height === b.height);

/**
 * 원본·결과 그리기를 transform 과 크기가 같은 것끼리 차례로 짝짓는다(지운 그리기는 원본에만 남는다 — 같은 자리에 겹쳐 그린 그림·스텐실 가운데 앞 것이 지워져도
 * 뒤 것과 잘못 짝짓지 않게 크기도 본다). { pairs: [[원본, 결과]], removed: [원본], added: [결과] }
 */
export function pairPaints(orig, res) {
  const used = new Set(), pairs = [];
  let from = 0;
  for (const r of res) {
    let found = -1;
    for (let i = from; i < orig.length; i++) if (!used.has(i) && sameTransform(orig[i].transform, r.transform) && sameSize(orig[i], r)) { found = i; break; }
    if (found < 0) continue;
    used.add(found);
    pairs.push([orig[found], r]);
    from = found + 1;
  }
  const paired = new Set(pairs.map(([, r]) => r));
  return { pairs, removed: orig.filter((_, i) => !used.has(i)), added: res.filter((r) => !paired.has(r)) };
}

/**
 * ③⑥ 다시 쓴 그리기 하나의 칸 단언. poppler = pdfimages 로 푼 원본·결과의 cellStats(무손실 원본의 판정 길, 손실 원본은 기록), pdfjs = PDF.js 그리기 길의 cellStats
 * (손실 원본의 판정 길). 칸 안: 판정 길의 결과가 한 값(칸이 그림에 없으면 0 도 됨). 칸 밖: 무손실 = poppler 다른 화소 0(poppler 가 없으면 PDF.js 0),
 * 손실 = PDF.js 다른 화소 0 이고 poppler 평균 ≤ LOSSY_POPPLER_MEAN(최대·큰 차 비율은 값에 기록). 판정 길을 얻지 못하면 FAIL
 */
export function checkCells({ poppler, pdfjs, isLossy }) {
  const problems = [];
  const main = isLossy ? pdfjs : (poppler ?? pdfjs);
  const tag = main === poppler ? "poppler" : "PDF.js";
  if (main == null || main.sizeMismatch) problems.push(`${isLossy ? "PDF.js 그리기 길" : "표본"}을 견주지 못함${main?.sizeMismatch ? "(크기가 다름)" : ""}`);
  else {
    if (main.insideValues > 1) problems.push(`${tag} 칸 안 값이 둘 이상`);
    if (main.outside.count > 0) problems.push(`${tag} 칸 밖 다른 표본 ${main.outside.count}(최대 ${main.outside.max})`);
  }
  if (isLossy) {
    if (poppler == null || poppler.sizeMismatch) problems.push("poppler 표본을 견주지 못함");
    else if (poppler.outside.mean > LOSSY_POPPLER_MEAN) problems.push(`poppler 칸 밖 평균 ${poppler.outside.mean.toFixed(3)} > ${LOSSY_POPPLER_MEAN}`);
  }
  return verdict(problems.length ? "FAIL" : "PASS", problems.join(", ") || null, { isLossy, poppler: rec(poppler), pdfjs: rec(pdfjs) });
}

const rec = (s) => (s == null || s.sizeMismatch ? null : { insideValues: s.insideValues, ...s.outside });

/**
 * 고침 1 I3(조정자 결정): node PDF.js 가 원본 JPX 를 줄여 풀어(한 변 > 2048) PDF.js 그리기 길을 견줄 수 없는 갈래. "PDF.js 칸 밖 0" 을 대신할 근거가 없으므로
 * PASS 로 세지 않는다 — poppler 로 볼 수 있는 결함(값을 얻지 못함·칸 안 값 둘 이상·칸 밖 평균 > LOSSY_POPPLER_MEAN)은 FAIL, 그 밖은
 * SKIP + humanCheck(기록 — 사람 확인 목록에 오른다). poppler 칸 밖 수(다른 표본 수·최대·평균·큰 차)는 덮어쓰지 않고 그대로 남긴다
 */
export function checkReducedCells({ poppler }) {
  const problems = [];
  if (poppler == null || poppler.sizeMismatch) problems.push("poppler 표본을 견주지 못함(PDF.js 는 JPX 를 줄여 풀었음)");
  else {
    if (poppler.insideValues > 1) problems.push("poppler 칸 안 값이 둘 이상");
    if (poppler.outside.mean > LOSSY_POPPLER_MEAN) problems.push(`poppler 칸 밖 평균 ${poppler.outside.mean.toFixed(3)} > ${LOSSY_POPPLER_MEAN}`);
  }
  if (problems.length) return verdict("FAIL", problems.join(", "), { isLossy: true, poppler: rec(poppler), pdfjs: null });
  const o = poppler.outside;
  return verdict("SKIP", `기록 — 사람 확인: PDF.js 가 JPX 를 줄여 풀어 PDF.js 칸 밖 0 을 볼 수 없음(poppler 칸 밖 다른 표본 ${o.count}·최대 ${o.max}·평균 ${o.mean.toFixed(3)})`, { isLossy: true, humanCheck: true, poppler: rec(poppler), pdfjs: null });
}

/**
 * 과제 12 앞 고침(clik-nia-gdx-2024 3쪽 — 그리기 15,808): 쪽의 pdfimages 줄(rows)이 표본 뽑기 상한(MAX_EXTRACT_ROWS)을 넘어 poppler 표본을 뽑지 않은 갈래.
 * 검증기의 한계이지 엔진 결과의 결함이 아니므로 그것만으로 FAIL 하지 않는다. 무손실은 스펙대로 PDF.js 그리기 길(poppler 가 없으면 PDF.js 0)로 판정하고,
 * 손실은 poppler 칸 밖 평균을 볼 수 없어 PDF.js 가 깨끗해도 SKIP + humanCheck(기록 — 사람 확인 목록). PDF.js 로 보이는 결함(칸 안 값 둘 이상·칸 밖 다름)은 FAIL.
 * PDF.js 값도 얻지 못하면 SKIP + humanCheck. masks = 그 그리기의 마스크(SMask·/Mask) 수 — PDF.js 길로 따로 얻을 수 없어, 본체가 깨끗해도 있으면 SKIP + humanCheck
 */
export function checkLimitedCells({ pdfjs, isLossy, rows, masks = 0 }) {
  const why = `쪽 그림 줄 ${rows} 이 표본 뽑기 상한을 넘어 poppler 표본을 뽑지 않음`;
  if (pdfjs == null || pdfjs.sizeMismatch) return verdict("SKIP", `기록 — 사람 확인: ${why}, PDF.js 그리기 길도 견주지 못함`, { isLossy, humanCheck: true, limited: rows, poppler: null, pdfjs: null });
  const problems = [];
  if (pdfjs.insideValues > 1) problems.push("PDF.js 칸 안 값이 둘 이상");
  if (pdfjs.outside.count > 0) problems.push(`PDF.js 칸 밖 다른 표본 ${pdfjs.outside.count}(최대 ${pdfjs.outside.max})`);
  if (problems.length) return verdict("FAIL", `${problems.join(", ")}(${why})`, { isLossy, limited: rows, poppler: null, pdfjs: rec(pdfjs) });
  if (masks > 0) return verdict("SKIP", `기록 — 사람 확인: ${why} — 마스크 ${masks} 의 표본을 견줄 길이 없음(본체 PDF.js 칸 밖 0)`, { isLossy, humanCheck: true, limited: rows, poppler: null, pdfjs: rec(pdfjs) });
  if (!isLossy) return verdict("PASS", null, { isLossy, limited: rows, poppler: null, pdfjs: rec(pdfjs) });
  return verdict("SKIP", `기록 — 사람 확인: ${why} — 손실 원본의 poppler 칸 밖 평균을 볼 수 없음(PDF.js 칸 밖 0)`, { isLossy, humanCheck: true, limited: rows, poppler: null, pdfjs: rec(pdfjs) });
}

/**
 * ⑤ 통째로 지운 그리기: 보고의 whole 합(reported)과 원본 연산 목록에서 일부만 걸쳤는데 결과에 짝이 없는 그리기 수(counted).
 * 둘 다 0 이면 판정할 것이 없어 SKIP(고침 1 I2 — 0 = 0 을 PASS 로 세지 않는다)
 */
export function checkWholeCount({ reported, counted, byReason }) {
  if (reported === 0 && counted === 0) return verdict("SKIP", "통째로 지운 그리기 없음", { reported, counted, byReason });
  const same = reported === counted;
  return verdict(same ? "PASS" : "FAIL", same ? null : `보고의 통째로 지움 ${reported} ≠ 짝 없는 일부 걸친 그리기 ${counted}`, { reported, counted, byReason });
}

/**
 * 길 단위 공허 검사(B1 교훈 — 양성 대조): paths = { 길: { target(코퍼스에 그 대상이 있는 수 — null 이면 따로 셀 수 없음), stepped(실제로 밟은 수) } }.
 * 대상이 있는데 밟은 수 0 → FAIL, 대상 0 → NO-TARGET(PASS 아님 — 사람 확인 목록), 대상을 셀 수 없음 → RECORD. 하나라도 FAIL 이면 전체 FAIL.
 * short = 대상 − 밟은 수(0 아래는 0 — 고침 1 M10: 일부가 엉뚱한 길로 갔는지 보는 기록, 판정은 바꾸지 않는다)
 */
export function checkVacuity(paths) {
  const out = {};
  for (const [k, { target, stepped }] of Object.entries(paths)) {
    const status = target === null ? "RECORD" : target === 0 ? "NO-TARGET" : stepped > 0 ? "PASS" : "FAIL";
    out[k] = { ...paths[k], target, stepped, status, short: target === null ? 0 : Math.max(0, target - stepped) };
  }
  return { status: Object.values(out).some((p) => p.status === "FAIL") ? "FAIL" : "PASS", paths: out };
}
