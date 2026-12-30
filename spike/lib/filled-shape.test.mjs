// 칠해진 모양 기준 거리 단위 테스트(1A-2 Task 3 수정 1차 B1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { filledDistance, rasterize } from './filled-shape.mjs';
import { emDistance, openFace, glyphEm } from './font-match.mjs';
import { sys, ext } from './exp12-candidates.mjs';
import { OUT_DIR } from './targets.mjs';

const rect = (x0, y0, x1, y1) => [['M', x0, y0], ['L', x1, y0], ['L', x1, y1], ['L', x0, y1], ['Z']];
const em = (p) => p.map((s) => (s[0] === 'Z' ? s : [s[0], ...s.slice(1).map((v) => v / 1000)]));
const shift = (p, dx, dy) => p.map((s) => (s[0] === 'Z' ? s : [s[0], ...s.slice(1).map((v, i) => v + (i % 2 === 0 ? dx : dy))]));

test('겹친 두 사각형 = 합친 한 도형: 칠한 모양 거리는 0 에 가깝고, 윤곽선 거리는 크다', () => {
  const overlapped = em([...rect(0, 0, 400, 400), ...rect(200, 0, 600, 400)]);
  const merged = em(rect(0, 0, 600, 400));
  const d = filledDistance(overlapped, merged);
  assert.ok(d <= 1, `칠한 모양 거리 ${d}`);
  assert.ok(emDistance(overlapped, merged, { stopAbove: 50 }) > 50, '윤곽선 거리는 안쪽 선분 때문에 커야 함');
  // 반대 방향으로 겹쳐도 nonzero 에서 칠해지는 영역이 같으면(같은 방향 두 개) 같다. 대조: 한 변이 10‰ 다르면 10‰ 근처.
  const wider = em(rect(0, 0, 610, 400));
  const d2 = filledDistance(overlapped, wider);
  assert.ok(d2 > 9 && d2 < 11, `10‰ 넓힌 도형과 ${d2}`);
});

test('빈 모양: 둘 다 비면 0, 한쪽만 비면 Infinity; 닫기만 있는 경로는 빈 모양', () => {
  assert.equal(filledDistance([], []), 0);
  assert.equal(filledDistance(em(rect(0, 0, 100, 100)), []), Infinity);
  assert.equal(rasterize([['Z']]), null);
});

test('평행 이동 분리: 44‰ 위로 옮긴 글자에 dy = -44 를 주면 0 에 가깝다', () => {
  const face = openFace(sys('NanumGothic')).face;
  const g = glyphEm(face, face.glyphForCodePoint('해'.codePointAt(0)));
  const up = shift(g, 0, 0.044);
  assert.ok(filledDistance(g, up, { stopAbove: 50 }) > 40);
  assert.ok(filledDistance(g, up, { dy: -44 }) <= 0.75);
});

// 겹침 없는 정적 폰트: 칠한 모양 거리와 기존 윤곽선 거리가 2‰ 안에서 같다(같은 양을 다른 방법으로 잰 것).
test('겹침 없는 글리프에서 기존 거리와 2‰ 안 (Pretendard Regular↔Medium, 나눔고딕↔나눔고딕 Bold)', () => {
  const pairs = [['Pretendard-Regular', 'Pretendard-Medium'], ['NanumGothic', 'NanumGothicBold'], ['Pretendard-Regular', 'Pretendard-Regular']];
  let n = 0;
  for (const [pa, pb] of pairs) {
    const fa = openFace(sys(pa)).face, fb = openFace(sys(pb)).face;
    for (const ch of '계약해지은갑을본성실이행한다C2') {
      const a = glyphEm(fa, fa.glyphForCodePoint(ch.codePointAt(0))), b = glyphEm(fb, fb.glyphForCodePoint(ch.codePointAt(0)));
      const d0 = emDistance(a, b, { stopAbove: 50 }), d1 = filledDistance(a, b, { stopAbove: 50 });
      if (d0 > 50 && d1 > 50) continue;
      assert.ok(Math.abs(d0 - d1) <= 2, `${pa}/${pb} '${ch}' 윤곽선 ${d0.toFixed(2)} 칠한 모양 ${d1.toFixed(2)}`);
      n++;
    }
  }
  assert.ok(n >= 30, `비교한 글자 ${n}`);
});

// 실제 겹친 윤곽: Pretendard 가변판 wght 400 의 '해' 는 윤곽 7개(정적판 4개). 칠한 모양으로는 정적판과 같아야 한다.
const VAR = join(OUT_DIR, 'fonts-ext');
test('가변 폰트의 겹친 윤곽: 윤곽선 거리는 30‰ 넘지만 칠한 모양 거리는 2‰ 안', { skip: !existsSync(VAR) && '내려받은 폰트 없음' }, () => {
  const v = openFace(ext('pretendard-1.3.9-variable', { wght: 400 })).face;
  const st = openFace(ext('pretendard-1.3.9-ttf-regular')).face;
  for (const ch of '해지') {
    const a = glyphEm(v, v.glyphForCodePoint(ch.codePointAt(0))), b = glyphEm(st, st.glyphForCodePoint(ch.codePointAt(0)));
    assert.ok(emDistance(a, b, { stopAbove: 50 }) > 30, ch);
    const d = filledDistance(a, b);
    assert.ok(d <= 2, `'${ch}' 칠한 모양 ${d}`);
  }
});
