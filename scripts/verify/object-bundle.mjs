// 3단계 검증(과제 19, 스펙 7.1-1)이 쪽마다 넣는 개체 묶음: 쪽 하나에 12개 — 그림 1(사진 JPEG, 메타데이터를 숨김) + 텍스트 5(보유 글꼴
// 다섯, 나눔펜글씨는 글자 서명) + 사각형 + 선(화살표) + 그리기(그린 서명) + 글자 표시 + 메모, 그리고 12번째 자리는 쪽 차례 k 에 따라
// 첫 쪽(k 0)은 그림 서명(PNG, 메타데이터를 숨김), 가운데·끝 쪽(k 1·2)은 타원. 각도 0·37·90°, 불투명도 0.4, 서로 겹침. 종류 일곱과
// 서명 셋(그린·글자·그림)은 첫 쪽 하나에 모두 들어간다. 화살표는 k 0, 선은 k 1·2, 글자 표시는 형광펜·밑줄·취소선이 k 0·1·2 —
// 쪽이 하나뿐인 문서(fixture 모두)는 화살표·형광펜만, 쪽이 셋 이상인 문서에서 모두 나온다.
// 좌표는 쪽 공간(보이는 영역 왼쪽 아래 원점, 돌리기 전). 크기는 짧은 변의 1%(u)로 정해 작은 쪽·큰 쪽에서 같은 꼴이다.
// 텍스트 상자의 높이는 엔진 layout-text 로 잰 값(설계 결정 6 — 앱이 commit 하는 값과 같다).
import { MARK_COLORS, NOTE_DEFAULT_COLOR } from "../../src/core/objects.ts";

/** [r, g, b](0~255) → "#rrggbb" */
export const hexColor = (rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`;

export const BUNDLE_FONTS = ["sans-400", "sans-700", "serif-400", "serif-700", "pen-400"];
/** 색 표본(스펙 7.1-3)으로 쓰는 불투명 사각형의 채움 색 */
export const PROBE_RGB = [0x1f, 0x9e, 0x5a];
const ANGLES = [0, 37, 90];

const textOf = (k, i) => (i === 4 ? `MPS${k}서명 홍길동` : `MPT${k}${i} 넣은 글 가나다 Hello ${["본고딕", "본고딕굵게", "본명조", "본명조굵게"][i]}`);

/** 쪽 하나의 텍스트 다섯(높이는 measure — 엔진 layout-text) */
async function texts(k, W, H, u, measure) {
  const out = [];
  for (let i = 0; i < 5; i++) {
    const input = { text: textOf(k, i), font: BUNDLE_FONTS[i], size: Math.min(400, Math.max(6, 3 * u)), lineHeight: 1.4, align: ["left", "center", "right"][i % 3], width: 46 * u };
    const { height } = await measure(input);
    const obj = { kind: "text", frame: { cx: 0.5 * W, cy: (0.12 + 0.17 * i) * H, w: input.width, h: height, angle: ANGLES[(i + k) % 3] }, opacity: i === 2 ? 0.4 : 1, text: input.text, font: input.font, size: input.size, color: ["#000000", "#1a237e", "#4e342e", "#b71c1c", "#0d47a1"][i], align: input.align, lineHeight: 1.4 };
    out.push(i === 4 ? { ...obj, signature: true } : obj);
  }
  return out;
}

const sine = (n, phase) => Array.from({ length: n }, (_, j) => [j / (n - 1), 0.5 + 0.4 * Math.sin(phase + (j / (n - 1)) * Math.PI * 3)]).flat();
const loop = (n) => Array.from({ length: n }, (_, j) => [0.5 + 0.3 * Math.cos((j / (n - 1)) * Math.PI * 2), 0.5 + 0.4 * Math.sin((j / (n - 1)) * Math.PI * 2)]).flat();

/** 상자가 없는 개체·도형·그리기(쪽 차례 k) */
function shapes(k, W, H, u) {
  const rect = { kind: "shape", shape: "rect", frame: { cx: 0.4 * W, cy: 0.62 * H, w: 20 * u, h: 12 * u, angle: 37 }, opacity: 1, stroke: "#0b3d22", strokeWidth: 1.5, fill: hexColor(PROBE_RGB) };
  const line = { kind: "line", arrow: k === 0, from: { x: 0.1 * W, y: 0.1 * H }, to: { x: 0.9 * W, y: 0.35 * H }, opacity: 1, stroke: "#e65100", strokeWidth: 2.5 };
  const ink = { kind: "ink", frame: { cx: 0.62 * W, cy: 0.8 * H, w: 30 * u, h: 12 * u, angle: k === 1 ? 90 : 0 }, opacity: k === 1 ? 0.4 : 1, strokes: [sine(40, k), loop(24)], color: "#0d47a1", width: 2, ...(k === 0 ? { signature: true } : {}) };
  const style = ["highlight", "underline", "strike"][k];
  const [x0, x1, y0, y1] = [0.12 * W, 0.46 * W, 0.86 * H, 0.9 * H];
  const mark = { kind: "mark", style, quads: [x0, y1, x1, y1, x0, y0, x1, y0], color: MARK_COLORS[style] };
  const note = { kind: "note", at: { x: 0.84 * W, y: 0.96 * H }, text: `MPN${k} 메모 글 ${k} — 쪽지`, color: NOTE_DEFAULT_COLOR };
  const ellipse = { kind: "shape", shape: "ellipse", frame: { cx: 0.75 * W, cy: 0.5 * H, w: 26 * u, h: 16 * u, angle: 90 }, opacity: 0.4, stroke: "#7b1fa2", strokeWidth: 2, fill: "#f8bbd0" };
  return { rect, line, ink, mark, note, ellipse };
}

/** 상자 개체를 돌린 외곽(+여백 m)이 쪽 안에 들게 중심을 옮긴다 — 쪽 밖으로 나간 글자는 화면에서도 잘리고 pdftotext 도 버린다(과제 19 실측) */
function inside(obj, W, H, m) {
  if (!obj.frame) return obj;
  const { cx, cy, w, h, angle } = obj.frame;
  const [c, s] = [Math.abs(Math.cos((angle * Math.PI) / 180)), Math.abs(Math.sin((angle * Math.PI) / 180))];
  const ex = (w * c + h * s) / 2 + m, ey = (w * s + h * c) / 2 + m;
  const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  return { ...obj, frame: { ...obj.frame, cx: clamp(cx, ex, W - ex), cy: clamp(cy, ey, H - ey) } };
}

/**
 * 쪽 하나의 묶음. page: 쪽 번호, k: 0·1·2, size: 쪽 공간 크기 { width, height }, assets: { photo, signature }(자산 번호),
 * measure(LayoutTextInput) → TextMeasure. 돌려주는 것: items([{ id, obj }] — 그리는 차례), texts(넣은 글), probe(쪽 공간 점과 색)
 */
export async function pageBundle({ page, k, size, assets, measure }) {
  const W = size.width, H = size.height, u = Math.min(W, H) / 100;
  const photo = { kind: "image", frame: { cx: 0.28 * W, cy: 0.72 * H, w: 30 * u, h: 22.5 * u, angle: 0 }, opacity: 1, asset: assets.photo };
  const s = shapes(k, W, H, u);
  const twelfth = k !== 0 ? s.ellipse : { kind: "image", frame: { cx: 0.72 * W, cy: 0.22 * H, w: 36 * u, h: 12 * u, angle: 0 }, opacity: 1, asset: assets.signature, signature: true };
  const t = await texts(k, W, H, u, measure);
  const objs = [photo, twelfth, ...t, s.ink, s.line, s.rect, s.mark, s.note].map((o) => inside(o, W, H, 2 * u));
  const rect = objs[objs.length - 3];
  return {
    items: objs.map((obj, i) => ({ id: `v${page}-${k}-${i}`, obj })),
    texts: t.map((o) => o.text),
    note: s.note.text,
    probe: { x: rect.frame.cx, y: rect.frame.cy, rgb: PROBE_RGB },
  };
}
