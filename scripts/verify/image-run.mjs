// 5단계 A 과제 12: 고른 그리기 하나의 편집을 앱과 같은 길로 만든다 — 손잡이 상자(image-drag.ts imageFrame)를 바꾼 f′ 로 쪽 공간 변환
// Dp = deltaBetween(f, f′), 사용자 공간 delta = pageToUser(Dp, box), 기존 delta 에 곱하고(image-edit-flow change 와 같은 mulM) 정규화 →
// 엔진 판정(image-judge — 몸통은 앱의 imageJudgeBody) → 받으면 putImageEdit. 걸음 값은 brief 그대로: 옮김 (17.3, −9.1), 크기 1.37배(se 손잡이 — nw 고정),
// 돌림 30°(free 만)·90°. move-only 는 옮김 뒤 크기를 보내 transform 거절을 확인하고, inside-clip 은 클립 밖으로 나가는 걸음이 outside-clip 으로
// 거절되는지 따로 셈해 확인한다(다 거절되면 0.73배로 줄이기 — 원래 사각형 안이라 늘 받아야 한다).
import { imageJudgeBody } from "../../src/app/image-edit-inputs.ts";
import { imageFrame } from "../../src/core/image-drag.ts";
import { imageEditOf, normalizeImageEdit, putImageEdit } from "../../src/core/image-edits.ts";
import { IMAGE_CLIP_SLACK } from "../../src/core/image-edit-limits.ts";
import { IDENTITY_M, deltaBetween, effectiveMatrix, mulM, pageToUser, placeInPage, quadOf } from "../../src/core/image-matrix.ts";
import { handlePoint } from "../../src/core/object-drag.ts";
import { normalizeAngle } from "../../src/core/object-geometry.ts";

export const MOVE = { op: "move", dx: 17.3, dy: -9.1 };
export const SCALE_SE = { op: "scale", k: 1.37 };
export const SHRINK_SE = { op: "scale", k: 0.73 };
const turn = (deg) => ({ op: "rotate", deg });
/** 갈래별 걸음(기대 거절이 있으면 expect) */
export const STEPS = {
  "free": [MOVE, SCALE_SE, turn(30), turn(90)],
  "inside-clip": [MOVE, SCALE_SE, turn(90)],
  "move-only": [MOVE, { ...SCALE_SE, expect: "transform" }],
};

/** 손잡이 상자 f 에 걸음 하나: 옮김·se 크기(nw 모서리 고정)·시계 방향 돌림 */
export function stepFrame(f, s) {
  if (s.op === "move") return { ...f, cx: f.cx + s.dx, cy: f.cy + s.dy };
  if (s.op === "rotate") return { ...f, angle: normalizeAngle(f.angle + s.deg) };
  const g = { ...f, w: f.w * s.k, h: f.h * s.k };
  const a = handlePoint(f, "nw"), b = handlePoint(g, "nw");
  return { ...g, cx: g.cx + a.x - b.x, cy: g.cy + a.y - b.y };
}

/** 사용자 공간 사각형이 클립 상자 안인가(엔진·화면과 같은 여유 — 거절이 맞는지 따로 본다) */
const insideClip = (m, box) => quadOf(m).every((p) => p.x >= box[0] - IMAGE_CLIP_SLACK && p.x <= box[2] + IMAGE_CLIP_SLACK && p.y >= box[1] - IMAGE_CLIP_SLACK && p.y <= box[3] + IMAGE_CLIP_SLACK);

/** 판정하고 받으면 넣는다. 돌려주는 것: { state, ok, why, ms } */
async function judged(t, state, edit) {
  const t0 = performance.now();
  const r = await t.session.imageJudge(imageJudgeBody(state, t.id, t.p, edit));
  const ms = performance.now() - t0;
  return r.ok ? { state: putImageEdit(state, t.id, edit), ok: true, why: null, shared: r.sharedElsewhere, ms } : { state, ok: false, why: r.why, ms };
}

/** 변환 걸음 하나: 판정 결과와 (받았으면) 새 손잡이 상자. 거절 기대: 걸음의 expect, 또는 inside-clip 에서 따로 셈해 클립 밖이면 outside-clip */
async function transformStep(t, state, s) {
  const old = imageEditOf(state, t.id, t.info.draw);
  const f = imageFrame(placeInPage(effectiveMatrix(t.info.ctm, old), t.box), t.rotation);
  const f2 = stepFrame(f, s);
  const delta = pageToUser(deltaBetween(f, f2), t.box);
  const edit = normalizeImageEdit({ draw: t.info.draw, print: t.info.print, delta: mulM(old?.delta ?? IDENTITY_M, delta), ...(old?.replacement ? { replacement: old.replacement } : {}) });
  const after = mulM(effectiveMatrix(t.info.ctm, old), delta);
  const expect = s.expect ?? (t.info.clip.kind === "rect" && !insideClip(after, t.info.clip.box) ? "outside-clip" : null);
  const r = await judged(t, state, edit);
  return { r, frame: f2, row: { step: s, ok: r.ok, why: r.why, expect, asExpected: r.ok ? expect === null : r.why === expect, ms: r.ms } };
}

/**
 * 고른 그리기의 편집 상태를 만든다. t: { session, id(쪽), p(SourcePage), info(목록의 그리기), rotation(보이는 회전), box(쪽 상자), photo({ asset, width, height }) }.
 * 갈기의 맞춤 회전(fitRotation)은 갈 때의 보이는 회전(t.rotation)으로 고정한다(앱 image-edit-flow 와 같다 — 최종 검토 I1).
 * 돌려주는 것: { state, frame(마지막 손잡이 상자 — 변환만), steps(걸음 기록), shared(지우기·갈기 판정의 sharedElsewhere), judgeMs }
 */
export async function buildPickState(t, base, kind) {
  const steps = [], judgeMs = [];
  if (kind === "replace" || kind.startsWith("remove")) {
    const edit = kind === "replace" ? { draw: t.info.draw, print: t.info.print, replacement: { ...t.photo, fitRotation: t.rotation } } : { draw: t.info.draw, print: t.info.print, removed: true };
    const r = await judged(t, base, edit);
    steps.push({ step: { op: kind === "replace" ? "replace" : "remove" }, ok: r.ok, why: r.why, expect: null, asExpected: r.ok, ms: r.ms });
    return { state: r.state, frame: null, steps, shared: r.shared ?? null, judgeMs: [r.ms] };
  }
  let state = base, frame = null;
  const run = async (s) => {
    const { r, frame: f2, row } = await transformStep(t, state, s);
    steps.push(row);
    judgeMs.push(row.ms);
    if (r.ok) { state = r.state; frame = f2; }
  };
  for (const s of STEPS[kind]) await run(s);
  if (kind === "inside-clip" && !steps.some((x) => x.ok)) await run(SHRINK_SE);
  return { state, frame, steps, shared: null, judgeMs };
}
