// 5단계 A 과제 12(스펙 9.1 A): verify:images 의 기준 판정 함수. 값(꼭짓점·화소 차 수·글자 원점·해시 유무)을 받아 { status, reason, … } 를 낸다.
// PDF 를 그리고 읽는 일은 image-checks.mjs, 흐름은 image-child.mjs 가 맡는다. 점은 { x, y }, 사각형은 단위 정사각형 (0,0)(1,0)(1,1)(0,1) 의 상 차례.
// status: PASS / FAIL / SKIP(까닭) / INVALID(양성 대조 실패 — 그 행은 판정할 수 없음).

/** 문서마다 재는 기준(스펙 9.1 A①~⑥ — ⑦ 은 부모가 기록만) */
export const CRITERIA = ["c1", "c2", "c3", "c4", "c5", "c6"];
/** 꼭짓점 허용 오차(pt — 스펙 9.1 A②) */
export const CORNER_TOL = 0.1;
/** 갈기 가로세로 비율 오차(0.5% — brief ④) */
export const RATIO_TOL = 0.005;
/** 화소 비교에서 빼는 상자의 여유(pt — brief ①) */
export const EXTENT_MARGIN = 2;
/** 글자 원점 "0pt"의 수치 여유(부동소수 표기 차만 — 실제로는 같은 바이트를 읽어 같은 값이어야 한다) */
const GLYPH_EPS = 1e-9;

export const verdict = (status, reason = null, extra = {}) => ({ status, reason, ...extra });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** 같은 차례의 꼭짓점 사이 최대 거리 */
export const cornerError = (a, b) => Math.max(...a.map((p, i) => dist(p, b[i])));

/** 차례와 무관한 네 점 대응 오차: 양쪽에서 가장 가까운 점까지의 거리의 최대 */
export function setError(a, b) {
  const one = (xs, ys) => Math.max(...xs.map((p) => Math.min(...ys.map((q) => dist(p, q)))));
  return Math.max(one(a, b), one(b, a));
}

/** ② 결과 꼭짓점이 행렬 기대(effectiveMatrix)와 같은 차례로 0.1pt 안, 손잡이 상자(frame — 있으면)의 네 모서리와도 0.1pt 안 */
export function checkCorners(actual, expected, frame) {
  const err = cornerError(actual, expected);
  const frameErr = frame === null ? null : setError(actual, frame);
  const bad = err > CORNER_TOL || (frameErr !== null && frameErr > CORNER_TOL);
  return verdict(bad ? "FAIL" : "PASS", bad ? `꼭짓점 오차 ${err.toFixed(4)}pt, 손잡이 상자 ${frameErr?.toFixed(4) ?? "-"}pt` : null, { err, frameErr });
}

const bboxOf = (pts) => [Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y))];
const centerOf = (q) => ({ x: (q[0].x + q[2].x) / 2, y: (q[0].y + q[2].y) / 2 });

/**
 * ④ 갈기 맞춤: 새 그림 사각형(next — 사용자 공간)이 원래 사각형(orig)의 축 정렬 상자 안(0.1pt 여유), 변 길이 비(그림 가로 변 / 세로 변)가 새 그림의
 * 비율과 0.5% 안, 가운데가 원래 사각형 가운데와 0.1pt 안. screen(화면 좌표 사각형, 기울인 그림은 null)을 주면 그림 왼쪽 위(차례 3)가 화면 왼쪽 위(D3′)
 */
export function checkFit(next, orig, ratio, screen) {
  const [x0, y0, x1, y1] = bboxOf(orig);
  const inside = next.every((p) => p.x >= x0 - CORNER_TOL && p.x <= x1 + CORNER_TOL && p.y >= y0 - CORNER_TOL && p.y <= y1 + CORNER_TOL);
  const ratioErr = Math.abs(dist(next[0], next[1]) / dist(next[0], next[3]) / ratio - 1);
  const centerErr = dist(centerOf(next), centerOf(orig));
  let upright = true;
  if (screen !== null) {
    const [sx0, sy0] = bboxOf(screen);
    upright = Math.abs(screen[3].x - sx0) <= CORNER_TOL && Math.abs(screen[3].y - sy0) <= CORNER_TOL;
  }
  const problems = [!inside && "상자 밖", ratioErr > RATIO_TOL && `비율 오차 ${(ratioErr * 100).toFixed(3)}%`, centerErr > CORNER_TOL && `가운데 ${centerErr.toFixed(3)}pt`, !upright && "화면에서 바로 서지 않음"].filter(Boolean);
  return verdict(problems.length ? "FAIL" : "PASS", problems.join(", ") || null, { inside, ratioErr, centerErr, upright });
}

/** ① 화소: PDF.js·poppler 의 (상자 밖) 다른 화소 수가 둘 다 0. 한쪽이라도 그리지 못했으면(null·count < 0) FAIL */
export function checkPixels(pdfjs, poppler) {
  const n = (d) => (d === null || d === undefined || d.count < 0 ? null : d.count);
  const a = n(pdfjs), b = n(poppler);
  const bad = a !== 0 || b !== 0;
  return verdict(bad ? "FAIL" : "PASS", bad ? `상자 밖 다른 화소 PDF.js ${a ?? "그리지 못함"}·poppler ${b ?? "그리지 못함"}` : null, { pdfjs: a, poppler: b });
}

/** ① 다른 글자 원점 0pt: 편집 전·뒤 그 쪽 글자(차례대로)의 원점이 같다. 어느 쪽이든 읽지 못하면 SKIP */
export function checkGlyphs(before, after) {
  if (before === null || after === null) return verdict("SKIP", "그 쪽 글자를 읽지 못함(글 모형 없음)");
  if (before.length !== after.length) return verdict("FAIL", `글자 수 ${before.length} → ${after.length}`);
  let moved = 0, max = 0;
  before.forEach((g, i) => {
    const d = dist(g, after[i]);
    if (d > GLYPH_EPS) moved++;
    max = Math.max(max, d);
  });
  return verdict(moved ? "FAIL" : "PASS", moved ? `움직인 글자 ${moved}개(최대 ${max.toFixed(4)}pt)` : null, { glyphs: before.length, moved, max });
}

/**
 * ③ 지운 그림의 원래 스트림 해시를 수로 판정한다(같은 바이트의 다른 그림 객체가 있을 수 있다 — 과제 12 수정 1, ecma-404·icbc 실측).
 * before·after = 편집 없는 저장(양성 대조 — 0 이면 INVALID)·편집 저장에서 그 해시를 가진 스트림 객체 수, removed = 지운 그림 객체 가운데 그 해시인 수.
 * expectGone(그 그리기뿐): before − after = removed, dataKept 0, 판정이 알리지 않음. 아니면(다른 곳에서도 그림): 수가 그대로, dataKept ≥ 1, 판정이 알림
 */
export function checkHash({ before, after, removed, expectGone, dataKept, shared }) {
  if (!(before > 0)) return verdict("INVALID", "양성 대조 실패 — 편집 없는 저장에서 그 그림 스트림 해시를 찾지 못함");
  const drop = before - after;
  const problems = expectGone
    ? [drop < removed && `지운 그림 자료가 결과에 남음(같은 해시 ${before} → ${after})`, drop > removed && `지운 것보다 더 빠짐(같은 해시 ${before} → ${after}, 지운 것 ${removed})`, dataKept !== 0 && `dataKept ${dataKept}`, shared && "판정이 다른 곳에 남는다고 알림"]
    : [drop !== 0 && `다른 곳에서도 그리는 그림 자료의 수가 바뀜(같은 해시 ${before} → ${after})`, !(dataKept >= 1) && `dataKept ${dataKept}`, !shared && "판정이 다른 곳에 남는다고 알리지 않음"];
  const list = problems.filter(Boolean);
  return verdict(list.length ? "FAIL" : "PASS", list.join(", ") || null, { before, after, removed, dataKept, shared });
}

const RANK = { FAIL: 3, INVALID: 2, PASS: 1, SKIP: 0 };

/** 한 행의 여러 판정(고른 그리기마다)을 하나로: FAIL > INVALID > PASS > SKIP. 까닭은 가장 높은 갈래의 것을 잇는다 */
export function combine(list) {
  if (list.length === 0) return verdict("SKIP", "판정할 그리기 없음");
  const top = list.reduce((a, b) => (RANK[b.status] > RANK[a.status] ? b : a));
  const reasons = list.filter((v) => v.status === top.status && v.reason).map((v) => v.reason);
  return verdict(top.status, reasons.length ? [...new Set(reasons)].join("; ") : null);
}

/** 사각형들의 축 정렬 상자 + margin([x0, y0, x1, y1]) */
export function extentOf(quads, margin = EXTENT_MARGIN) {
  const [x0, y0, x1, y1] = bboxOf(quads.flat());
  return [x0 - margin, y0 - margin, x1 + margin, y1 + margin];
}

/** 시간 목록의 수·중앙값·최대(빈 목록은 null) */
export function stats(list) {
  if (list.length === 0) return { n: 0, median: null, max: null };
  const s = [...list].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return { n: s.length, median: s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2, max: s[s.length - 1] };
}
