// verify:paragraphs 의 판정(5단계 D — 스펙 9.1 D ①~⑥, 계획 D26). 순수 함수만 — 사실(facts)은 paragraph-child.mjs 가 엔진과 독립인 읽기(PDF.js 펜·poppler)로 모은다.
// ① 은 엔진이 나눈 줄(flow)이 아니라 **입력 글**과 견준다(개정 1 I5 — 엔진의 답을 엔진의 답으로 확인하지 않는다). ⑤ 의 독립 계산은 원본 렌더의 화소다.
// ⑥ 은 문서 단위로 기록만 한다(편집마다는 "-"). 글은 보고에 싣지 않는다(GC20) — 여기 함수들은 불리언·수만 돌려준다.
import { PARAGRAPH_STAMP_TOL_PT } from "../../src/core/paragraph-limits.ts";
import { isNoLineStart } from "../../src/core/text-wrap.ts";

export const PARAGRAPH_CRITERIA = ["①", "②", "③", "④", "⑤", "⑥", "⑦"];
export const PARAGRAPH_LABELS = {
  "①": "다시 연 문단 글 = 입력 글", "②": "다시 흘린 줄이 문단 폭 안", "③": "문단 밖 글자 원점 0pt·화소 불변",
  "④": "늘어난 줄 간격 0.1pt 안", "⑤": "겹침 알림 = 실제 겹침", "⑥": "거절 비율 기록",
  "⑦": "찍은 줄 상자마다 저장본 렌더에 잉크(클립에 잘리지 않았다 — D34)",
};

export const squashText = (s) => s.replace(/\s+/gu, "");
export const textMatches = (penLines, expected) => penLines.length > 0 && squashText(penLines.join("")) === squashText(expected);
/** 매다는 줄 머리 금지 문자의 수(core text-wrap.ts MAX_HANG 과 같은 규칙 — 엔진의 줄 나눔이 그 너머로 매단다) */
const MAX_HANG = 2;
/**
 * ② 펜 줄 하나의 양 끝(글자 { text, x, ex, isSpace }): x0 = 첫 보이는 글자 원점, x1 = 마지막 보이는 글자 끝, hung = 끝의 줄 머리 금지 문자를 둘까지 뺀 끝
 * (줄의 첫 보이는 글자는 빼지 않는다 — text-wrap hangLength 와 같다)
 */
export function rowEnds(glyphs) {
  const ink = glyphs.filter((g) => !g.isSpace && g.text.trim() !== "").sort((a, b) => a.x - b.x);
  let end = ink.length;
  for (let hung = 0; hung < MAX_HANG && end > 1 && isNoLineStart(ink[end - 1].text); hung++) end--;
  return { x0: ink[0].x, x1: Math.max(...ink.map((g) => g.ex)), hung: Math.max(...ink.slice(0, end).map((g) => g.ex)) };
}
export const withinWidth = (penLines, left, right, tol) => penLines.every((l) => l.x0 >= left - tol && l.x1 <= right + tol);

/** 상자 안: PDF.js 가 float32 로 읽은 원점이 상자 변에 꼭 걸린 글자(316.79998… vs 316.8)를 밖으로 치지 않게 다시 읽기 잡음(PARAGRAPH_STAMP_TOL_PT)만큼 넓힌다 */
const EPS = PARAGRAPH_STAMP_TOL_PT;
const inside = (g, box) => g.x >= box[0] - EPS && g.x <= box[2] + EPS && g.y >= box[1] - EPS && g.y <= box[3] + EPS;

/** 상자 밖 글자: before 의 글자마다 after 에 같은 글·원점(± tol)의 짝이 있어야 한다(짝은 한 번만 쓴다). 짝 없는 수 */
export function outsideOrigins(before, after, box, tol) {
  const rest = after.filter((g) => !inside(g, box));
  let missing = 0;
  for (const g of before.filter((x) => !inside(x, box))) {
    const k = rest.findIndex((h) => h.text === g.text && Math.abs(h.x - g.x) <= tol && Math.abs(h.y - g.y) <= tol);
    if (k < 0) missing++;
    else rest.splice(k, 1);
  }
  return missing;
}

export const pitchOk = (baselines, pitch, tol) => baselines.slice(1).every((y, i) => Math.abs(baselines[i] - y - pitch) <= tol);
export const boxesOverlap = (a, b) => Math.max(a[0], b[0]) < Math.min(a[2], b[2]) && Math.max(a[1], b[1]) < Math.min(a[3], b[3]);
export const overlapAgrees = (reported, grownBoxes, obstacles) => reported === grownBoxes.some((g) => obstacles.some((o) => boxesOverlap(g, o)));
/** ⑤ 한 방향 판정: 독립 계산(원본 렌더에서 늘어난 줄 상자 안에 잉크가 있다)이 참이면 알림도 참이어야 한다. 알림만 참인 것(상자만 겹침)은 어긋남이 아니다 */
export const overlapCovers = (reported, inkUnderGrown) => !inkUnderGrown || reported;

const verdict = (ok) => (ok === null || ok === undefined ? "-" : ok ? "PASS" : "FAIL");

/** 편집 하나의 사실 → 기준별 판정. grown 이 0 이면 ④·⑤ 는 해당 없음 */
export function checkParagraph(f) {
  const criteria = {
    "①": verdict(f.textOk), "②": verdict(f.widthOk), "③": verdict(f.moved === 0 && f.pixelsPoppler === 0 && f.pixelsPdfjs === 0),
    "④": verdict(f.grown > 0 ? f.pitchOk : null), "⑤": verdict(f.grown > 0 ? f.overlapOk : null), "⑥": "-", "⑦": verdict(f.inkOk),
  };
  return { criteria, counts: { moved: f.moved, pixelsPoppler: f.pixelsPoppler, pixelsPdfjs: f.pixelsPdfjs, grown: f.grown, boxOnlyOverlap: f.boxOnlyOverlap ?? 0 } };
}

/** ①~⑤·⑦ 가운데 어느 편집에서도 판정되지 않은 기준 */
export function vacuity(docs) {
  const seen = new Set(docs.flatMap((d) => d.edits.flatMap((e) => Object.entries(e.criteria).filter(([, v]) => v !== "-").map(([k]) => k))));
  return PARAGRAPH_CRITERIA.filter((k) => k !== "⑥" && !seen.has(k));
}

/** 0 = FAIL 없음·공허 기준 없음·거절 비율이 기록됨(시도 > 0)·던진 후보 없음, 1 = 그 밖 */
export function paragraphExitCode(report) {
  const failed = report.docs.some((d) => d.edits.some((e) => Object.values(e.criteria).includes("FAIL")));
  return failed || report.vacuity.length > 0 || report.refusals.tried === 0 || (report.errors ?? 0) > 0 ? 1 : 0;
}
