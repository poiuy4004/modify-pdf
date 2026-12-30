// 검증의 "편집 상자"(4단계 B 과제 12b — 조정자 판정 「bColor ink」): 고친 줄 밖 화소를 셀 때 빼는 자리는 그 줄의 잉크 상자(LineInfo.ink —
// 줄 상자 ∪ 글자마다의 글리프 윤곽 경계)다. 줄 상자(box)는 전진폭으로 셈해 결합 점(전진 0)·꼬리의 잉크를 덮지 못한다.
// 판정의 독립성: 화소는 PDF.js·poppler 가 따로 그리고, 상자는 폰트 윤곽(엔진 값)에서 온다 — 엔진 시험(src/engine/line-ink.test.ts)이 PDF.js 잉크 ⊆ ink 를 본다.
// 기준 1(line-criteria.mjs)·1 B(line-criteria-b.mjs)·기준 10(object-lines.mjs)이 함께 쓴다.

const infoOf = (doc, page, line) => doc.pages.find((p) => p.index === page)?.lines.find((l) => l.line === line);

/** 그 쪽(0부터)·줄의 편집 상자 = 잉크 상자. 없으면 undefined */
export const editBox = (doc, page, line) => infoOf(doc, page, line)?.ink;

/** 받은 편집 가운데 윤곽을 읽지 못한 줄(inkKnown false — 내장 안 된 폰트 등, 그 글자 자리는 줄 상자로 대신했다). 쪽은 1부터 */
export const inkUnknownLines = (doc, accepted) =>
  accepted.filter((e) => infoOf(doc, e.page, e.line)?.inkKnown === false).map((e) => ({ page: e.page + 1, line: e.line }));

/** 그 편집 줄에 내장 안 된 폰트의 글자가 있는가(엔진 사실 doc.units) */
export const unembedded = (doc, e) => (doc.units.get(`${e.page}:${e.line}`) ?? []).some((u) => u.kind === "glyph" && !u.embedded);

/** 기록 문구: 윤곽을 읽지 못한 줄(없으면 "") */
export const inkNote = (lines) => (lines.length ? `윤곽 모름(inkKnown false) 줄 ${lines.length}: ${lines.slice(0, 8).map((x) => `${x.page}쪽 ${x.line}`).join(", ")}${lines.length > 8 ? " …" : ""}` : "");

/**
 * 두 상자(PDF 좌표 [x0, y0, x1, y1])의 합. 한쪽이 없으면 다른 쪽(4단계 C 과제 14 수정 1 — 기준 10 의 새 글자 편집은 다시 놓기로 줄이 넓어지거나
 * 대체 글꼴의 잉크가 옛 줄 잉크 밖으로 나갈 수 있어, 고친 줄의 뺄 자리를 옛 잉크 ∪ 저장본의 새 줄 잉크로 잡는다. 다른 자리는 그대로 0 화소)
 */
export function unionBox(a, b) {
  if (!a) return b ?? null;
  if (!b) return a;
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/**
 * 저장본 줄 정보(lines)에서 편집 글 text 와 같은 글(공백 무시)이고 옛 잉크 old 와 세로·가로로 겹치는 첫 줄의 잉크. 없으면 null.
 * 가로 겹침(수정 2 m1c): 같은 높이의 다른 단에 같은 글이 있어도 두 단을 잇는 상자가 되지 않게
 */
export function savedLineInk(lines, text, old) {
  const bare = (s) => s.replace(/\s+/gu, "");
  const overlaps = (k) => k[1] <= old[3] && k[3] >= old[1] && k[0] <= old[2] && k[2] >= old[0];
  const hit = lines.find((l) => bare(l.text) === bare(text) && l.ink && overlaps(l.ink));
  return hit ? hit.ink : null;
}

/**
 * 기준 10 의 고친 줄에서 뺄 자리(수정 2 m1): 옛 잉크 ∪ 저장본 새 잉크와 늘어난 폭 grow = [왼, 아래, 오른, 위](pt, 0 이상 — 결과에 싣는다).
 * 엔진이 넘침(verdict.overflow — 밀린 끝이 옆 줄 첫 글자나 쪽을 넘음)을 준 편집은 넓히지 않는다: 넓힌 상자가 덮인 이웃 화소를 가리지 않게
 * 옛 잉크만 빼고 overflow 로 따로 적는다(받아진 편집에도 참일 수 있다 — src/engine/line-apply.ts 가 ok 결과의 verdict 에 싣는다)
 */
export function excludeBox(oldInk, newInk, overflow) {
  const box = overflow ? oldInk : unionBox(oldInk, newInk);
  const grow = [oldInk[0] - box[0], oldInk[1] - box[1], box[2] - oldInk[2], box[3] - oldInk[3]].map((v) => Math.max(0, Math.round(v * 1000) / 1000));
  return { box, grow, widened: grow.some((v) => v > 0), overflow };
}
