import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeSameFile, SAME_FILE_RULE } from './same-file-judge.mjs';

// 가짜 글꼴 얼굴: 글리프 = 정사각형(크기로 모양을 가른다). fontkit 얼굴에서 판정기가 쓰는 것만 흉내 낸다.
const cmds = (s) => [
  { command: 'moveTo', args: [0, 0] }, { command: 'lineTo', args: [s, 0] }, { command: 'lineTo', args: [s, s] }, { command: 'lineTo', args: [0, s] }, { command: 'closePath', args: [] },
];
function fakeFace(glyphs, upem = 1000) {
  // glyphs: [{ cp, size(글꼴 단위, 0 이면 빈 글리프), adv }] — 글리프 번호는 1부터 차례.
  const list = glyphs.map((g, i) => ({ id: i + 1, cp: g.cp, advanceWidth: g.adv, path: { commands: g.size ? cmds(g.size) : [] } }));
  return {
    unitsPerEm: upem, numGlyphs: list.length + 1,
    glyphForCodePoint: (cp) => list.find((g) => g.cp === cp) ?? { id: 0, advanceWidth: 0, path: { commands: [] } },
    getGlyph: (id) => list.find((g) => g.id === id) ?? { id: 0, advanceWidth: 0, path: { commands: [] } },
  };
}
const sq = (s) => (s ? [['M', 0, 0], ['L', s, 0], ['L', s, s], ['L', 0, s], ['Z']] : []);
const CH = ['가', '나', '다', '라', '마', '바'];
const face = () => fakeFace(CH.map((c, i) => ({ cp: c.codePointAt(0), size: 500 + i * 20, adv: 1000 })).concat([{ cp: 0x20, size: 0, adv: 250 }]));
// PDF 쪽 글자: em 단위 윤곽, 1000분율 폭
const pdf = (over = {}) => CH.map((c, i) => ({ code: i + 1, unicode: c, width: 1000, path: sq((500 + i * 20) / 1000), ...(over[c] ?? {}) })).concat([{ code: 99, unicode: ' ', width: 250, path: [] }]);

test('같은 파일: 폭·윤곽이 모두 맞으면 R1·R2·R0 모두 받아들임', () => {
  for (const rule of ['R0', 'R1', 'R2']) {
    const r = judgeSameFile({ glyphs: pdf(), identity: false }, face(), { rule });
    assert.equal(r.verdict, 'accept', rule);
    assert.equal(r.compared, 7);
    assert.equal(r.missing, 0);
  }
});

test('폭이 허용 오차(1.0/1000em)를 넘으면 거절, 안이면 받아들임', () => {
  assert.equal(judgeSameFile({ glyphs: pdf({ 가: { width: 1001 } }) }, face(), { rule: 'R1' }).verdict, 'accept');
  const r = judgeSameFile({ glyphs: pdf({ 가: { width: 1001.5 } }) }, face(), { rule: 'R1' });
  assert.equal(r.verdict, 'reject');
  assert.deepEqual(r.widthFails.map((f) => f.key), ['가']);
  assert.equal(SAME_FILE_RULE.WIDTH_TOL, 1);
});

test('윤곽이 2‰ 를 넘으면 R1 거절, R0 은 윤곽을 보지 않아 받아들임', () => {
  const g = pdf({ 나: { path: sq(0.53) } }); // 520 → 530: 10‰ 다름
  assert.equal(judgeSameFile({ glyphs: g }, face(), { rule: 'R1' }).verdict, 'reject');
  assert.equal(judgeSameFile({ glyphs: g }, face(), { rule: 'R0' }).verdict, 'accept');
});

test('R2: cmap 글리프가 다르지만 다른 글리프가 윤곽·폭이 맞으면 구제', () => {
  // '나' 자리에 '다' 모양(540)이 찍혔다 — 후보 글꼴의 '다' 글리프가 맞는다(문맥 대체 흉내)
  const g = pdf({ 나: { path: sq(0.54) } });
  assert.equal(judgeSameFile({ glyphs: g }, face(), { rule: 'R1' }).verdict, 'reject');
  const r = judgeSameFile({ glyphs: g }, face(), { rule: 'R2' });
  assert.equal(r.verdict, 'accept');
  assert.equal(r.rescued, 1);
});

test('R2: 구제된 글자는 cmap 글리프의 폭 불일치도 함께 풀린다(글자 단위 구제 — 0.1 절 R2 의 정의)', () => {
  // '나' 자리에 '다' 모양·폭이 찍혔고, 후보의 cmap '나' 는 폭이 다르다(1000 ↔ 990)
  const f = fakeFace(CH.map((c, i) => ({ cp: c.codePointAt(0), size: 500 + i * 20, adv: c === '다' ? 990 : 1000 })).concat([{ cp: 0x20, size: 0, adv: 250 }]));
  const g = pdf({ 나: { path: sq(0.54), width: 990 }, 다: { width: 990 } });
  assert.equal(judgeSameFile({ glyphs: g }, f, { rule: 'R1' }).verdict, 'reject');
  const r = judgeSameFile({ glyphs: g }, f, { rule: 'R2' });
  assert.equal(r.verdict, 'accept');
  assert.equal(r.widthFailCount, 0);
});

test('후보에 없는 글자가 하나라도 있으면 거절', () => {
  const g = pdf().concat([{ code: 50, unicode: '힣', width: 1000, path: sq(0.5) }]);
  const r = judgeSameFile({ glyphs: g }, face(), { rule: 'R1' });
  assert.equal(r.verdict, 'reject');
  assert.equal(r.missing, 1);
});

test('비교 글자가 5 미만이면 판정 불가, 대응 못 정한 글자가 20% 넘으면 판정 불가', () => {
  assert.equal(judgeSameFile({ glyphs: pdf().slice(0, 4) }, face(), { rule: 'R1' }).verdict, 'unknown');
  const noUni = pdf().map((g, i) => (i < 2 ? { ...g, unicode: null } : g)); // 7 개 중 2 개(28%)
  const r = judgeSameFile({ glyphs: noUni, identity: false }, face(), { rule: 'R1' });
  assert.equal(r.verdict, 'unknown');
  assert.equal(r.unreadable, 2);
});

test('유니코드가 없어도 Identity CID 폰트면 CID = 글리프 번호로 견준다', () => {
  const g = pdf().map((x, i) => ({ ...x, unicode: null, code: i + 1 })); // 글리프 번호 1..7
  const r = judgeSameFile({ glyphs: g, identity: true }, face(), { rule: 'R1' });
  assert.equal(r.verdict, 'accept');
  assert.equal(r.byCid, 7);
});

test('점 하나짜리 윤곽(칠할 것 없음)은 거리 계산에서 뺀다 — Times.ttc 의 y 처럼 글리프에 남은 홀로 선 점', () => {
  const f = face();
  const g0 = f.getGlyph(1);
  g0.path.commands.push({ command: 'moveTo', args: [900, 900] }, { command: 'closePath', args: [] });
  assert.equal(judgeSameFile({ glyphs: pdf() }, f, { rule: 'R1' }).verdict, 'accept');
});

test('한쪽만 잉크가 있으면 윤곽 불일치', () => {
  const g = pdf({ 가: { path: [] } });
  assert.equal(judgeSameFile({ glyphs: g }, face(), { rule: 'R1' }).verdict, 'reject');
});
