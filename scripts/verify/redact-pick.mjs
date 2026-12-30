// 5단계 B1 과제 13: 가리기 영역 고르기(결정적 — 난수 없이 쪽 차례·줄 차례·그리기 차례). 쪽마다 영역 셋까지: 줄 하나를 덮는 영역(줄 정보 상자),
// 쪽 수준 그림 하나를 다 덮는 영역(있으면), 쪽 가운데 50×50pt. 문서당 쪽 여섯까지 — 그림이 있는 쪽을 셋까지 먼저 고르고(그림 기준 ⑤ 를 빠뜨리지 않게)
// 나머지를 쪽 차례로 채운다. 좌표는 모두 상자 원점 기준 쪽 공간(상태의 가리기 영역과 같은 꼴 — core/redactions.ts).
// 5단계 B2 과제 11: 쪽 고르기와 B1 영역은 그대로 두고(B1 보고와 (문서, 쪽, 종류)로 견준다) 그 뒤에 B2 영역을 더한다 — PDF.js 연산 목록의 그림 그리기
// (paints — 인라인 여부는 pdfimages 짝)와 검증기가 읽은 폼 안 글자(formGlyphs)에서: image-half·form-line·inline-half·inline-full·form-image-half.
// 쪽당 영역 상한은 B1 셋을 포함해 여섯(스펙 9.1 B2 "B1 셋에 더해 여섯까지"를 합계 여섯으로 읽었다 — 과제 11 보고에 적음).
import { boxInside } from "../../src/core/redact-geometry.ts";
import { bboxOf } from "./box-util.mjs";
import { bare } from "./line-checks-flow.mjs";

export const MAX_PAGES = 6;
/** B1 영역 수 상한(줄·그림·가운데) */
export const B1_AREAS_PER_PAGE = 3;
/** 쪽당 영역 상한(B1 영역 포함 — 5단계 B2 과제 11) */
export const MAX_AREAS_PER_PAGE = 6;
/** image-half 가 고르는 그림의 가장 작은 넓이(쪽 넓이에 대한 비율) */
export const MIN_IMAGE_SHARE = 0.01;
/** 먼저 고르는 그림 쪽 수 */
export const IMAGE_PAGES = 3;
/** 가운데 영역의 한 변(pt) */
export const CENTER_SIZE = 50;
/** 그림을 다 덮는 영역이 그림 경계 상자보다 바깥으로 더 가는 길이(pt — 엔진의 "다 듦" 여유 0.01 보다 넉넉히) */
export const IMAGE_MARGIN = 1;
/** 먼저 고르는 줄의 가장 짧은 글(공백 뺀 글자 수) — 이보다 짧은 줄만 있으면 첫 줄 */
export const MIN_LINE_CHARS = 4;

const sized = (b) => b[2] - b[0] >= 1 && b[3] - b[1] >= 1;

/** 줄 영역: 글이 MIN_LINE_CHARS 이상인 첫 줄, 없으면 상자가 있는 첫 줄(lines 는 읽는 차례, box 는 쪽 공간) */
function lineArea(lines) {
  const ok = lines.filter((l) => sized(l.box));
  const l = ok.find((x) => bare(x.text).length >= MIN_LINE_CHARS) ?? ok[0];
  return l === undefined ? null : { kind: "line", rect: [...l.box] };
}

/** 그림 영역: 참조가 있고 넓이가 있는(퇴화 아님) 첫 그리기의 경계 상자 + IMAGE_MARGIN */
function imageArea(images) {
  for (const d of images) {
    const b = bboxOf(d.quad);
    if (d.ref === null || !sized(b)) continue;
    return { kind: "image", rect: [b[0] - IMAGE_MARGIN, b[1] - IMAGE_MARGIN, b[2] + IMAGE_MARGIN, b[3] + IMAGE_MARGIN], draw: d.draw, ref: d.ref };
  }
  return null;
}

const halfLeft = (b) => [b[0] - IMAGE_MARGIN, b[1] - IMAGE_MARGIN, (b[0] + b[2]) / 2, b[3] + IMAGE_MARGIN];
const whole = (b) => [b[0] - IMAGE_MARGIN, b[1] - IMAGE_MARGIN, b[2] + IMAGE_MARGIN, b[3] + IMAGE_MARGIN];

/** 폼 안 글자 셋(같은 폼 실행에서 찍힌 차례가 이어진 첫 셋, 글이 있음)의 원점·전진 선분 경계 상자를 글자 크기만큼 위아래로 넓힌 영역 */
function formLineArea(glyphs) {
  for (let i = 0; i + 2 < glyphs.length; i++) {
    const run = glyphs.slice(i, i + 3);
    if (!run.every((g, j) => g.formRun === run[0].formRun && g.k === run[0].k + j && g.text !== null && g.text.trim() !== "")) continue;
    const pts = run.flatMap((g) => [{ x: g.x, y: g.y }, { x: g.x + g.ax, y: g.y + g.ay }]);
    const b = bboxOf(pts), size = Math.max(...run.map((g) => g.sizePt));
    if (!(size > 0) || b[2] - b[0] <= 0) continue;
    return { kind: "form-line", rect: [b[0], b[1] - size, b[2], b[3] + size] };
  }
  return null;
}

/**
 * B2 영역(쪽 공간): paints = [{ kind, inline, inForm, box }](연산 목록 차례), formGlyphs = 폼 안 글자(찍힌 차례). b1 = 그 쪽 B1 영역 — 그 영역에 다 든 그리기는
 * 엔진이 통째로 지우므로(D10 — 다 듦이 먼저) 그림 영역의 대상에서 뺀다(빼지 않으면 B1 그림 영역의 그림 절반을 덮어 다시 쓰기 길을 밟지 못한다)
 */
function b2Areas(p, b1) {
  const covered = (b) => b1.some((a) => boxInside(b, a.rect));
  const paints = (p.paints ?? []).filter((d) => d.kind !== "solid-mask" && sized(d.box) && !covered(d.box));
  const area = (b) => (b[2] - b[0]) * (b[3] - b[1]);
  const big = paints.find((d) => !d.inline && area(d.box) >= MIN_IMAGE_SHARE * p.size[0] * p.size[1]);
  const inlines = paints.filter((d) => d.inline);
  const formImage = paints.find((d) => d.inForm && !d.inline && d !== big);
  return [
    big && { kind: "image-half", rect: halfLeft(big.box) },
    formLineArea(p.formGlyphs ?? []),
    inlines[0] && { kind: "inline-half", rect: halfLeft(inlines[0].box) },
    inlines[1] && { kind: "inline-full", rect: whole(inlines[1].box) },
    formImage && { kind: "form-image-half", rect: halfLeft(formImage.box) },
  ].filter(Boolean);
}

/**
 * pages: [{ index, size: [너비, 높이](쪽 상자), lines: [{ text, box }](읽는 차례), images: [{ draw, quad(쪽 공간 네 점), ref }] }](쪽 차례).
 * paints·formGlyphs(B2 — 없으면 B2 영역 없음)는 b2Areas. 돌려주는 것: [{ index, areas: [{ kind: "line" | "image" | "center" | B2 종류, rect, draw?, ref? }] }](쪽 차례).
 * 줄도 그림도 없는 쪽은 고르지 않는다(B1 과 같은 쪽 고르기)
 */
export function pickAreas(pages) {
  const made = [];
  for (const p of pages) {
    const line = lineArea(p.lines), image = imageArea(p.images);
    if (line === null && image === null) continue;
    const [w, h] = p.size, r = CENTER_SIZE / 2;
    const center = { kind: "center", rect: [w / 2 - r, h / 2 - r, w / 2 + r, h / 2 + r] };
    const b1 = [line, image, center].filter(Boolean).slice(0, B1_AREAS_PER_PAGE);
    const all = [...b1, ...b2Areas(p, b1)];
    made.push({ index: p.index, areas: all.slice(0, MAX_AREAS_PER_PAGE), dropped: all.slice(MAX_AREAS_PER_PAGE).map((a) => a.kind), image: image !== null });
  }
  const first = made.filter((m) => m.image).slice(0, IMAGE_PAGES);
  const rest = made.filter((m) => !first.includes(m)).slice(0, MAX_PAGES - first.length);
  // dropped(고침 1 M9 — 쪽당 상한에 잘린 B2 영역 종류)는 잘린 것이 있을 때만 단다
  return [...first, ...rest].sort((a, b) => a.index - b.index).map(({ index, areas, dropped }) => ({ index, areas, ...(dropped.length ? { dropped } : {}) }));
}
