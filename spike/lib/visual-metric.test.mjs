import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareRegion, isVisiblyDifferent, VISIBLE_THRESHOLDS, VERDICT_CONFIG, INSTRUMENT_LIMITS } from './visual-metric.mjs';
import { adoptThresholds, detectionTable, limitsOf, chooseVerdictConfig } from './visual-calibration.mjs';

// 합성 그림: 흰 바탕에 검은 직사각형들. 가장자리는 화소를 덮는 넓이만큼 회색(상자 필터 반지름 없음 안티에일리어싱).
function makeImage(width, height, rects) {
  const cov = new Float64Array(width * height);
  for (const [rx0, ry0, rx1, ry1] of rects) {
    for (let y = Math.floor(ry0); y < Math.ceil(ry1); y++) {
      const fy = Math.min(y + 1, ry1) - Math.max(y, ry0);
      for (let x = Math.floor(rx0); x < Math.ceil(rx1); x++) {
        const fx = Math.min(x + 1, rx1) - Math.max(x, rx0);
        cov[y * width + x] = Math.min(1, cov[y * width + x] + fx * fy);
      }
    }
  }
  const gray = new Uint8Array(width * height);
  for (let p = 0; p < gray.length; p++) gray[p] = Math.round(255 * (1 - cov[p]));
  return { width, height, gray };
}

// 글자 비슷한 획 세 개: 세로 획 둘 + 가로 획 하나. w 는 획 굵기, dx/dy 는 전체 이동.
const glyph = (w, dx = 0, dy = 0) => [
  [10 + dx, 8 + dy, 10 + w + dx, 32 + dy],
  [24 + dx, 8 + dy, 24 + w + dx, 32 + dy],
  [10 + dx, 18 + dy, 24 + w + dx, 18 + w + dy],
];
const BOX = [2, 2, 45, 37];

test('같은 그림이면 비는 1, 차이는 0', () => {
  const a = makeImage(48, 40, glyph(2.3));
  const b = makeImage(48, 40, glyph(2.3));
  const m = compareRegion(a, b, BOX);
  assert.equal(m.inkRatio, 1);
  assert.equal(m.strokeRatio, 1);
  assert.equal(m.centroidShiftPx, 0);
  assert.equal(m.bboxDiffPx, 0);
  assert.equal(m.diffPixels, 0);
  assert.equal(m.shapeDiff, 0);
  assert.equal(m.alignedResidual, 0);
});

// alignedResidual: 이동은 정렬로 지워지고(작게 남음), 굵기 차이는 남는다. 이동 잔차가 0 이 아닌 이유: 상자 필터로 칠한
// 날카로운 직사각형은 쌍선형 보간으로 반화소 옮긴 것과 모양이 같지 않다(측정 0.007~0.037). 굵기 0.2화소 차이가 0.04 수준.
test('alignedResidual: 0.5화소 이동은 굵기 1화소 차이보다 훨씬 작다', () => {
  const ref = makeImage(48, 40, glyph(2.3));
  const shifted = [[0.5, 0], [0, 0.5], [0.5, 0.5], [1.25, -0.75]].map(([dx, dy]) => compareRegion(makeImage(48, 40, glyph(2.3, dx, dy)), ref, BOX).alignedResidual);
  const thick = compareRegion(makeImage(48, 40, glyph(3.3)), ref, BOX).alignedResidual;
  for (const r of shifted) assert.ok(r < 0.04, `이동 잔차 ${r}`);
  assert.ok(thick > 0.1, `굵기 잔차 ${thick}`);
  assert.ok(thick > 4 * Math.max(...shifted));
});

test('획을 1화소 굵게 하면 strokeRatio 가 오른다', () => {
  const a = makeImage(48, 40, glyph(3.3));
  const b = makeImage(48, 40, glyph(2.3));
  const m = compareRegion(a, b, BOX);
  assert.ok(m.strokeRatio > 1.3, `strokeRatio ${m.strokeRatio}`);
  assert.ok(m.inkRatio > 1.2, `inkRatio ${m.inkRatio}`);
  // 반대 방향이면 1 보다 작다
  const r = compareRegion(b, a, BOX);
  assert.ok(r.strokeRatio < 1 / 1.3, `역방향 strokeRatio ${r.strokeRatio}`);
});

test('strokeRatio 는 굵기에 단조', () => {
  const ref = makeImage(48, 40, glyph(2));
  let prev = 0;
  for (const w of [1, 1.5, 2, 2.5, 3, 3.5, 4]) {
    const s = compareRegion(makeImage(48, 40, glyph(w)), ref, BOX).strokeRatio;
    assert.ok(s > prev, `w=${w} strokeRatio ${s} <= ${prev}`);
    prev = s;
  }
});

// 허용폭: 화소 넓이로 칠한(상자 필터) 그림에서는 반쯤 덮인 화소의 잉크가 화소 중심에 있다고 보므로
// 무게중심이 실제 이동과 최대 약 0.12화소 어긋난다(직사각형 셋 그림에서 0.5 이동 → 0.379 측정).
// 겹친 획 자리(덮임 1 로 자름) 때문에 잉크·굵기도 1~2% 흔들린다. 이 흔들림이 보정 실험의 "구별 안 됨" 쪽 값이 된다.
test('0.5화소 옮기면 centroidShiftPx 만 변한다', () => {
  for (const [dx, dy] of [[0.5, 0], [0, 0.5], [0.5, 0.5]]) {
    const a = makeImage(48, 40, glyph(2.3, dx, dy));
    const b = makeImage(48, 40, glyph(2.3));
    const m = compareRegion(a, b, BOX);
    assert.ok(Math.abs(m.centroidShiftPx - Math.hypot(dx, dy)) < 0.15, `centroidShiftPx ${m.centroidShiftPx}`);
    assert.ok(Math.abs(m.inkRatio - 1) < 0.02, `inkRatio ${m.inkRatio}`);
    assert.ok(Math.abs(m.strokeRatio - 1) < 0.03, `strokeRatio ${m.strokeRatio}`);
    assert.ok(m.bboxDiffPx < 0.15, `bboxDiffPx ${m.bboxDiffPx}`);
    assert.ok(m.shapeDiff < 0.1, `shapeDiff ${m.shapeDiff}`);
    // diffPixels 는 화소 일치를 세는 값이라 이동에도 늘어난다(정의상). 기록용.
    assert.ok(m.diffPixels > 0);
  }
});

test('크기를 키우면 bboxDiffPx 가 늘고 이동은 거의 없다', () => {
  const big = [[10, 8, 13, 34.4], [25.4, 8, 28.4, 34.4], [10, 18, 28.4, 21]];
  const a = makeImage(48, 40, big);
  const b = makeImage(48, 40, [[10, 8, 13, 32], [24, 8, 27, 32], [10, 18, 27, 21]]);
  const m = compareRegion(a, b, BOX);
  assert.ok(m.bboxDiffPx > 1, `bboxDiffPx ${m.bboxDiffPx}`);
  assert.ok(m.shapeDiff > 0.05, `shapeDiff ${m.shapeDiff}`);
});

test('상자에 잉크가 없으면 오류', () => {
  const a = makeImage(48, 40, []);
  assert.throws(() => compareRegion(a, a, BOX), /잉크/);
});

test('상자가 그림 밖이면 오류', () => {
  const a = makeImage(48, 40, glyph(2));
  assert.throws(() => compareRegion(a, a, [0, 0, 48, 39]), /상자/);
});

test('isVisiblyDifferent: 설정 문턱을 넘는 지표를 이유로 든다', () => {
  // 판정 설정은 모두 문턱이 있고, 판정 엔진(poppler·mac·pdfjs)의 판정 설정에는 채택 지표가 하나 이상 있다.
  assert.deepEqual(Object.keys(VERDICT_CONFIG).sort(), ['mac', 'pdfjs', 'pdfjs-ff1', 'poppler']);
  for (const [engine, config] of Object.entries(VERDICT_CONFIG)) {
    assert.ok(VISIBLE_THRESHOLDS[config], `${engine} → ${config} 문턱 없음`);
    assert.ok(Array.isArray(INSTRUMENT_LIMITS[config]), `${config} INSTRUMENT_LIMITS 없음`);
  }
  for (const [engine, thr] of Object.entries(VISIBLE_THRESHOLDS)) {
    const used = Object.entries(thr.metrics).filter(([, v]) => v);
    const same = { hiInkRatio: 1, hiStrokeRatio: 1, hiResidual: 0, dsStrokeRatio: 1, dsResidual: 0, natInkRatio: 1 };
    assert.deepEqual(isVisiblyDifferent(same, { engine }), { visible: false, reasons: [] });
    for (const [name, v] of used) {
      const m = { ...same, [name]: v.kind === 'ratio' ? v.threshold * 1.01 : v.threshold * 1.01 + 1e-9 };
      const r = isVisiblyDifferent(m, { engine });
      assert.equal(r.visible, true, `${engine} ${name}`);
      assert.equal(r.reasons.length, 1);
      assert.match(r.reasons[0], new RegExp(name));
      if (v.kind === 'ratio') assert.equal(isVisiblyDifferent({ ...same, [name]: 1 / (v.threshold * 1.01) }, { engine }).visible, true);
    }
  }
  assert.throws(() => isVisiblyDifferent({}, { engine: 'nope' }), /엔진/);
});

test('adoptThresholds: 범주별 여유 10% 규칙, 비율은 기하평균·차이는 산술평균, ERROR 행은 뺀다', () => {
  const m = (hiInkRatio, hiResidual) => ({ hiInkRatio, hiStrokeRatio: 1, hiResidual, dsStrokeRatio: 1, dsResidual: 0, natInkRatio: 1 });
  const R = (cls, cat, ink, res, status = 'OK') => ({ config: 'x', cls, cat, status, metrics: m(ink, res), fam: 'P', kind: 'k', text: 't', unit: 'glyph' });
  const rows = [
    R('neg', null, 1 / 1.05, 0.10),
    R('neg', null, 1.02, 0.08),
    R('pos', 'weight', 1.20, 0.30),
    R('pos', 'gothic', 1.06, 0.105), // 비율 1.06/1.05 < 1.10, 차이 0.005 < 0.01: 둘 다 못 가름
    R('pos', 'myeongjo', 1.00, 0.25),
    R('pos', 'weight', 1.0001, 0, 'ERROR'), // ERROR: 빼야 함
    R('record', 'size5', 1.5, 0.9),
  ];
  const a = adoptThresholds(rows, 'x');
  assert.ok(Math.abs(a.metrics.hiInkRatio.threshold - +Math.sqrt(1.05 * 1.20).toPrecision(6)) < 1e-9);
  assert.deepEqual(a.metrics.hiInkRatio.covers, ['weight']);
  assert.ok(Math.abs(a.metrics.hiResidual.threshold - (0.10 + 0.25) / 2) < 1e-9); // 가르는 범주(weight, myeongjo) 최솟값 0.25
  assert.deepEqual(a.metrics.hiResidual.covers, ['weight', 'myeongjo']);
  assert.equal(a.metrics.hiStrokeRatio, null);
  const t = detectionTable(rows, 'x', a);
  assert.deepEqual(t.weight, { n: 1, detected: 1 });
  assert.deepEqual(t.gothic, { n: 1, detected: 0 });
  assert.deepEqual(t.negFalsePositive, { n: 2, detected: 0 });
  assert.deepEqual(limitsOf(t), ['size5', 'gothic', 'serif', 'oneglyph']); // 행이 없는 범주도 판정 불가
});

test('detectionTable: 그 범주를 가르지 않는 지표가 넘은 것은 검출로 세지 않는다', () => {
  const m = (hiInkRatio, hiResidual) => ({ hiInkRatio, hiStrokeRatio: 1, hiResidual, dsStrokeRatio: 1, dsResidual: 0, natInkRatio: 1 });
  const R = (cls, cat, ink, res) => ({ config: 'x', cls, cat, status: 'OK', metrics: m(ink, res), fam: 'P', kind: 'k', text: 't', unit: 'glyph' });
  const rows = [
    R('neg', null, 1.0, 0.10),
    R('pos', 'weight', 1.30, 0.10), // 잉크만 가름
    R('pos', 'size5', 1.02, 0.105), // 어느 지표로도 여유 있게 갈리지 않음
    R('pos', 'size5', 1.30, 0.105), // 잉크비 문턱은 넘지만, 잉크비는 size5 를 가르지 않으므로 세지 않음
  ];
  const a = adoptThresholds(rows, 'x');
  assert.deepEqual(a.metrics.hiInkRatio.covers, ['weight']);
  assert.equal(a.metrics.hiResidual, null);
  const t = detectionTable(rows, 'x', a);
  assert.deepEqual(t.size5, { n: 2, detected: 0 });
  assert.deepEqual(t.weight, { n: 1, detected: 1 });
});

test('chooseVerdictConfig: 100% 범주 수 → 최소 검출률 → 낮은 해상도', () => {
  const tb = (rates) => Object.fromEntries(['weight', 'size5', 'myeongjo', 'gothic', 'serif', 'oneglyph'].map((c, i) => [c, { n: 10, detected: rates[i] ?? 10 }]));
  assert.equal(chooseVerdictConfig([{ config: 'a@150', table: tb([10, 10, 10, 5, 10, 10]) }, { config: 'a@300', table: tb([10, 10, 10, 5, 10, 10]) }]), 'a@150');
  assert.equal(chooseVerdictConfig([{ config: 'a@150', table: tb([10, 10, 10, 5, 10, 9]) }, { config: 'a@300', table: tb([10, 10, 10, 5, 10, 10]) }]), 'a@300');
  assert.equal(chooseVerdictConfig([{ config: 'a@150', table: tb([10, 10, 9, 6, 10, 9]) }, { config: 'a@300', table: tb([10, 10, 9, 5, 10, 9]) }]), 'a@150');
});
