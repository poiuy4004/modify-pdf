// findSpan / replaceSpan 단위 테스트. 결과 내용 명령을 다시 읽어 글자와 위치를 검증한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseContent, serializeContent } from './content-stream.mjs';
import { extractRuns } from './text-run.mjs';
import { findSpan, replaceSpan, EditRefused } from './edit.mjs';

// 가짜 폰트 정보: 1바이트, 모든 글자 폭 1000(=1em).
const font = (pairs) => ({ twoByte: false, toUnicode: new Map(Object.entries(pairs).map(([k, v]) => [Number(k), v])), widthOf: () => 1000 });
const parse = (s) => parseContent(Buffer.from(s, 'latin1'));
const reread = (parsed, fonts) => {
  const again = parseContent(serializeContent(parsed));
  return { ops: again.ops, runs: extractRuns(again.ops, fonts) };
};
const flatText = (runs) => runs.map((r) => r.text).join('');
const flatXs = (runs) => runs.flatMap((r) => r.glyphOrigins.map((o) => +o[0].toFixed(6)));
const flatYs = (runs) => runs.flatMap((r) => r.glyphOrigins.map((o) => +o[1].toFixed(6)));
const ABCD = () => new Map([['F1', font({ 1: 'a', 2: 'b', 3: 'c', 4: 'd', 5: 'e' })]]);
const edit = (src, fonts, find, repl, opts) => {
  const parsed = parse(src);
  const runs = extractRuns(parsed.ops, fonts);
  const span = findSpan(runs, find);
  assert.ok(span, `'${find}' 를 찾지 못함`);
  const res = replaceSpan(parsed, runs, fonts, span, repl, opts);
  return { res, out: reread(parsed, fonts) };
};
const nums = (ops) => ops.filter((o) => o.op === 'TJ').flatMap((o) => o.operands[0].items.filter((i) => i.t === 'num').map((i) => i.v));

test('findSpan: 못 찾으면 null', () => {
  const fonts = new Map([['F1', font({ 1: 'a', 2: 'b' })]]);
  const runs = extractRuns(parse('BT /F1 10 Tf 0 0 Td <0102> Tj ET').ops, fonts);
  assert.equal(findSpan(runs, 'zz'), null);
});

test('findSpan: 같은 줄 여러 조각에 걸친 낱말의 글자 위치를 돌려준다', () => {
  const fonts = ABCD();
  const runs = extractRuns(parse('BT /F1 10 Tf 0 0 Td <0102> Tj 20 0 Td <0304> Tj ET').ops, fonts);
  assert.deepEqual(findSpan(runs, 'bc'), [{ runIndex: 0, glyphIndex: 1 }, { runIndex: 1, glyphIndex: 0 }]);
});

test('findSpan: 줄을 넘는 일치는 기본으로 찾지 않는다(기준선이 다르면 다른 줄)', () => {
  const fonts = ABCD();
  const runs = extractRuns(parse('BT /F1 10 Tf 0 700 Td <0102> Tj 0 -20 Td <0304> Tj ET').ops, fonts);
  assert.equal(findSpan(runs, 'bc'), null);
  assert.deepEqual(findSpan(runs, 'bc', { crossLines: true }), [{ runIndex: 0, glyphIndex: 1 }, { runIndex: 1, glyphIndex: 0 }]);
});

test('한 조각 안 구간(같은 글자 수, 1A 규칙): 조정값을 순번대로 유지하고 글자만 바뀐다', () => {
  const fonts = ABCD();
  const parsed = parse('BT /F1 10 Tf 100 700 Td [<01>2<02>-1<03>1<04>]TJ ET');
  const runs = extractRuns(parsed.ops, fonts);
  const res = replaceSpan(parsed, runs, fonts, findSpan(runs, 'bc'), 'cb');
  assert.equal(res.path, 'single');
  const out = reread(parsed, fonts);
  assert.equal(flatText(out.runs), 'acbd');
  assert.deepEqual(out.runs[0].glyphOrigins, runs[0].glyphOrigins);
  assert.deepEqual(nums(out.ops), [2, -1, 1]);
});

test('조각 가운데 일부만 바꾸기: 글자 수가 늘면 같은 조각의 뒤 글자가 폭만큼 밀린다', () => {
  const { out } = edit('BT /F1 10 Tf 100 700 Td <01020304> Tj ET', ABCD(), 'bc', 'bec');
  assert.equal(flatText(out.runs), 'abecd');
  assert.deepEqual(flatXs(out.runs), [100, 110, 120, 130, 140]);
});

test('글자 수가 줄면 뒤 조각(같은 BT 안 상대 위치 Td)이 당겨진다', () => {
  const { out } = edit('BT /F1 10 Tf 100 700 Td <0102> Tj 20 0 Td <0304> Tj ET', ABCD(), 'ab', 'a');
  assert.equal(flatText(out.runs), 'acd');
  assert.deepEqual(flatXs(out.runs), [100, 110, 120]);
});

test('다른 텍스트 객체의 절대 위치(Tm·Td) 조각도 같은 줄이면 민다', () => {
  const src = 'BT /F1 10 Tf 100 700 Td <0102> Tj ET BT /F1 10 Tf 1 0 0 1 120 700 Tm <03> Tj ET BT /F1 10 Tf 130 700 Td <04> Tj ET';
  const { out } = edit(src, ABCD(), 'ab', 'aeb');
  assert.equal(flatText(out.runs), 'aebcd');
  assert.deepEqual(flatXs(out.runs), [100, 110, 120, 130, 140]);
});

test('다음 줄은 움직이지 않는다(같은 BT 안 상대 위치로 이어진 다음 줄)', () => {
  const src = 'BT /F1 10 Tf 100 700 Td <01> Tj 10 0 Td <02> Tj -10 -20 Td <03> Tj T* <04> Tj ET';
  const parsed = parse(src);
  parsed.ops.splice(2, 0, { op: 'TL', operands: [{ t: 'num', v: 20 }] }); // T* 줄 간격
  const fonts = ABCD();
  const runs = extractRuns(parsed.ops, fonts);
  replaceSpan(parsed, runs, fonts, findSpan(runs, 'a'), 'ae');
  const out = reread(parsed, fonts);
  assert.equal(flatText(out.runs), 'aebcd');
  assert.deepEqual(flatXs(out.runs), [100, 110, 120, 100, 100]);
  assert.deepEqual(flatYs(out.runs), [700, 700, 700, 680, 660]);
});

test('편집 구간 밖 TJ 조정값은 그대로 남는다', () => {
  const { out } = edit('BT /F1 10 Tf 100 700 Td [<01>2<02>-1<03>1<04>]TJ ET', ABCD(), 'd', 'de');
  assert.equal(flatText(out.runs), 'abcde');
  const n = nums(out.ops).filter((v) => v !== 0);
  assert.deepEqual(n.slice(0, 3), [2, -1, 1]);
  assert.deepEqual(flatXs(out.runs), [100, 109.98, 119.99, 129.98, 139.98]);
});

test('구간 안 조정값: 남은 글자 쌍(a-b)에 해당하는 값만 유지하고 사라진 쌍(b-c, c-d)의 값은 버린다', () => {
  const { out } = edit('BT /F1 10 Tf 100 700 Td [<01>2<02>-1<03>1<04>]TJ ET', ABCD(), 'abcd', 'abd');
  assert.equal(flatText(out.runs), 'abd');
  assert.deepEqual(nums(out.ops).filter((v) => v !== 0), [2]);
  assert.deepEqual(flatXs(out.runs), [100, 109.98, 119.98]);
});

test('글자마다 한 조각(같은 폰트): 위치 명령은 그대로 두고 글자를 바꾼다', () => {
  const fonts = ABCD();
  const parsed = parse('BT /F1 10 Tf 100 700 Td <01> Tj 10 0 Td <02> Tj 10 0 Td <03> Tj 10 0 Td <04> Tj ET');
  const runs = extractRuns(parsed.ops, fonts);
  const res = replaceSpan(parsed, runs, fonts, findSpan(runs, 'bc'), 'cb');
  assert.equal(res.path, 'multi');
  const out = reread(parsed, fonts);
  assert.equal(flatText(out.runs), 'acbd');
  assert.deepEqual(flatXs(out.runs), [100, 110, 120, 130]);
  assert.equal(out.ops.filter((o) => o.op === 'Td').length, 4);
});

test('글자마다 한 조각(Chrome 식)에서 글자가 늘면 뒤 Td 사슬이 함께 밀린다', () => {
  const { out } = edit('BT /F1 10 Tf 100 700 Td <01> Tj 10 0 Td <02> Tj 10 0 Td <03> Tj 10 0 Td <04> Tj ET', ABCD(), 'bc', 'beec');
  assert.equal(flatText(out.runs), 'abeecd');
  assert.deepEqual(flatXs(out.runs), [100, 110, 120, 130, 140, 150]);
});

test('글자마다 폰트가 다른 구간: 낱말의 원래 폰트에서 글자를 골라 찍고 뒤 글자의 폰트를 복원한다', () => {
  const fonts = new Map([['F1', font({ 1: 'a', 2: 'b' })], ['F2', font({ 1: 'c', 2: 'd' })]]);
  const parsed = parse('BT /F1 10 Tf 100 700 Td <01> Tj 10 0 Td <02> Tj /F2 10 Tf 10 0 Td <01> Tj 10 0 Td <02> Tj ET');
  const runs = extractRuns(parsed.ops, fonts);
  assert.equal(flatText(runs), 'abcd');
  replaceSpan(parsed, runs, fonts, findSpan(runs, 'bc'), 'cb');
  const out = reread(parsed, fonts);
  assert.equal(flatText(out.runs), 'acbd');
  assert.deepEqual(flatXs(out.runs), [100, 110, 120, 130]);
  assert.deepEqual(out.runs.flatMap((r) => r.glyphTexts.map(() => r.font)), ['F1', 'F2', 'F1', 'F2']);
});

test('R2: 같은 줄의 다른 폰트 조각에만 있는 글자는 쓰지 않는다(바뀌는 낱말의 원래 폰트에서만 찾음)', () => {
  const fonts = new Map([['F1', font({ 1: 'a', 2: 'b', 3: 'c', 4: 'd' })], ['F2', font({ 1: 'x' })]]);
  const parsed = parse('BT /F2 10 Tf 90 700 Td <01> Tj /F1 10 Tf 10 0 Td <01> Tj 10 0 Td <02> Tj 10 0 Td <03> Tj 10 0 Td <04> Tj ET');
  const runs = extractRuns(parsed.ops, fonts);
  assert.throws(() => replaceSpan(parsed, runs, fonts, findSpan(runs, 'bc'), 'bx'), (e) => e instanceof EditRefused && e.code === 'glyph-missing' && /x/.test(e.message));
});

test('새 폰트(extraFonts)로 찍은 뒤 원래 폰트를 복원한다: 복원이 없으면 뒤 글자가 다른 글자로 읽힌다', () => {
  // 구간 뒤 원래 글자 d 는 Tf 없이 F1 을 이어 쓴다. x 는 이 편집을 위해 더한 F2 에만 있다.
  const fonts = new Map([['F1', font({ 1: 'a', 2: 'b', 3: 'c', 4: 'd' })], ['F2', font({ 1: 'x' })]]);
  const { out } = edit('BT /F1 10 Tf 100 700 Td <01> Tj 10 0 Td <02> Tj 10 0 Td <03> Tj 10 0 Td <04> Tj ET', fonts, 'bc', 'bxc', { extraFonts: [{ name: 'F2', size: 10 }] });
  assert.equal(flatText(out.runs), 'abxcd');
  assert.deepEqual(flatXs(out.runs), [100, 110, 120, 130, 140]);
  assert.deepEqual(out.runs.flatMap((r) => r.glyphTexts.map(() => r.font)), ['F1', 'F1', 'F2', 'F1', 'F1']);
});

test('밀기를 끄면(shift:false) 뒤 글자는 원래 자리에 남는다(양성 대조용)', () => {
  const { res, out } = edit('BT /F1 10 Tf 100 700 Td <01020304> Tj ET', ABCD(), 'bc', 'bec', { shift: false });
  assert.equal(flatText(out.runs), 'abecd');
  assert.deepEqual(flatXs(out.runs), [100, 110, 120, 120, 130]); // e 와 c 가 겹친다
  assert.equal(res.shiftPt, 0);
});

test('커닝 정책(font): 새 글자 쌍과 양쪽 경계 쌍에 폰트 커닝을 넣고, 남은 쌍의 값은 그대로 둔다', () => {
  const pairs = { ae: -100, ee: -50, eb: -200 }; // em/1000
  const kern = (a, b) => pairs[a + b] ?? 0;
  const { res, out } = edit('BT /F1 10 Tf 100 700 Td [<01>5<02>-3<03>]TJ ET', ABCD(), 'abc', 'aeebc', { kern });
  assert.equal(flatText(out.runs), 'aeebc');
  // a 뒤: a-e −100 → 109; e-e −50 → 118.5; e-b −200 → 126.5; b-c 는 남은 쌍이라 −3(+0.03) → 136.53
  assert.deepEqual(flatXs(out.runs), [100, 109, 118.5, 126.5, 136.53]);
  assert.deepEqual(res.kernPairs.map((p) => [p.pair, p.value]), [['ae', -100], ['ee', -50], ['eb', -200]]);
});

test('Tz·Tc 가 있는 줄: 새 글자 전진폭과 밀기에 Tc·Tz 를 넣는다', () => {
  // Tz 50, Tc 2: 글자 전진 = (10 + 2) × 0.5 = 6
  const { out } = edit('BT /F1 10 Tf 50 Tz 2 Tc 100 700 Td <0102> Tj 20 0 Td <0304> Tj ET', ABCD(), 'ab', 'aeb');
  assert.equal(flatText(out.runs), 'aebcd');
  assert.deepEqual(flatXs(out.runs), [100, 106, 112, 126, 132]);
});

test('줄 안의 큰 틈(다른 칸) 뒤 글자는 밀지 않는다: 같은 TJ 안이면 조정값으로 제자리에 둔다', () => {
  // a b | (큰 틈 −20000 = 200pt) | c d
  const { res, out } = edit('BT /F1 10 Tf 100 700 Td [<0102>-20000<0304>]TJ ET', ABCD(), 'ab', 'aeb');
  assert.equal(flatText(out.runs), 'aebcd');
  assert.deepEqual(flatXs(out.runs), [100, 110, 120, 320, 330]);
  assert.equal(res.followers, 1); // b 만 민다(c·d 는 다른 칸)
});

test('거절: 넓어진 구획이 다음 칸과 겹치면 편집하지 않는다', () => {
  // a b 뒤 틈 1.2em(12pt) 다음 칸 c d. 'b'→'beee' 는 30pt 넓어져 다음 칸을 덮는다.
  const fonts = ABCD();
  const parsed = parse('BT /F1 10 Tf 100 700 Td [<0102>-1200<0304>]TJ ET');
  const runs = extractRuns(parsed.ops, fonts);
  assert.throws(() => replaceSpan(parsed, runs, fonts, findSpan(runs, 'b'), 'beee'), (e) => e instanceof EditRefused && e.code === 'overlap-next-segment');
});

test('거절: 같은 줄 뒤 글자가 폼 묶음 안에 있으면(쪽 단위 조각으로 확인) 편집하지 않는다', () => {
  const fonts = ABCD();
  const parsed = parse('BT /F1 10 Tf 100 700 Td <0102> Tj ET');
  const runs = extractRuns(parsed.ops, fonts);
  // 쪽 단위 조각: 내용 스트림의 조각 + 폼 묶음 안 조각(같은 기준선, b 바로 뒤)
  const formRun = extractRuns(parse('BT /F1 10 Tf 120 700 Td <0304> Tj ET').ops, fonts)[0];
  const pageRuns = [...runs, { ...formRun, formPath: ['Fm0'] }];
  assert.throws(() => replaceSpan(parsed, runs, fonts, findSpan(runs, 'ab'), 'aeb', { pageRuns }), (e) => e instanceof EditRefused && e.code === 'follower-in-form');
});

test('거절: 같은 줄 뒤 글자의 위치를 믿을 수 없으면(폰트 없음 뒤) 편집하지 않는다', () => {
  const fonts = ABCD();
  const parsed = parse('BT /F1 10 Tf 100 700 Td <0102> Tj /F9 10 Tf <01> Tj /F1 10 Tf <03> Tj ET');
  const runs = extractRuns(parsed.ops, fonts);
  assert.throws(() => replaceSpan(parsed, runs, fonts, findSpan(runs, 'ab'), 'aeb'), (e) => e instanceof EditRefused && e.code === 'follower-unsupported');
});

test('빈칸 옆 조정값은 낱말 간격(빈칸에 딸린 값)이라 유지한다: 빈칸 뒤 낱말 첫 글자를 바꿔도 낱말 시작은 그대로', () => {
  const fonts = new Map([['F1', font({ 1: 'a', 2: 'b', 3: 'c', 4: ' ' })]]);
  // a ␣ b c : 빈칸 앞 −50, 빈칸 뒤 −60(양쪽 정렬처럼 넓힌 간격)
  const { out } = edit('BT /F1 10 Tf 100 700 Td [<01>-50<04>-60<0203>]TJ ET', fonts, 'bc', 'ccc');
  assert.equal(flatText(out.runs), 'a ccc');
  assert.deepEqual(flatXs(out.runs), [100, 110.5, 121.1, 131.1, 141.1]);
});

// ---------- 수정 1차 A: 자간 이어받기와 다시 치기 ----------
import { pageSpacing } from './spacing-model.mjs';
const SP = () => new Map([['F1', font({ 1: 'a', 2: 'b', 3: 'c', 4: 'd', 5: 'e', 6: ' ' })]]);
const retypeOf = (src, word, spacingOn) => {
  const fonts = SP();
  const parsed = parse(src);
  const runs = extractRuns(parsed.ops, fonts);
  const span = findSpan(runs, word);
  const res = replaceSpan(parsed, runs, fonts, span, word, { forceWidthPath: true, retype: true, spacing: spacingOn ? pageSpacing(runs) : null });
  return { res, before: flatXs(runs), after: flatXs(reread(parsed, fonts).runs) };
};

test('수정 1차 A: 다시 치기(retype) + 자간 이어받기 — 모든 쌍에 자간(−30)이 있는 줄에서 낱말을 새로 찍어도 원래 자리', () => {
  const src = 'BT /F1 10 Tf 100 700 Td [<01>-30<02>-30<03><06><04>-30<05>-30<01>]TJ ET';
  const on = retypeOf(src, 'dea', true);
  assert.deepEqual(on.after, on.before);
  assert.deepEqual(on.res.spacingPairs.map((x) => [x.pair, +x.v.toFixed(6), x.how]), [['de', 30, 'classLine'], ['ea', 30, 'classLine']]);
  assert.equal(on.res.spacingUncertain, false);
});

test('수정 1차 A: 대조 — 이어받기를 끄면(지금 엔진) 새 쌍이 0 이 되어 낱말 안 글자가 0.3pt 씩 당겨진다', () => {
  const off = retypeOf('BT /F1 10 Tf 100 700 Td [<01>-30<02>-30<03><06><04>-30<05>-30<01>]TJ ET', 'dea', false);
  assert.deepEqual(off.after.map((x, k) => +(x - off.before[k]).toFixed(6)), [0, 0, 0, 0, 0, -0.3, -0.6]);
});

test('수정 1차 A: 같은 쌍이 쪽에 있으면 그 값(쌍 커닝), 없으면 줄의 같은 부류 쌍 값을 쓰고, 근거가 없으면 불확실로 표시', () => {
  const fonts = SP();
  // 'ab' 쌍은 −80(커닝 같은 값), 다른 라틴 쌍은 −20
  const src = 'BT /F1 10 Tf 100 700 Td [<01>-80<02>-20<03>-20<01><06><04>-20<05>]TJ ET';
  const parsed = parse(src); const runs = extractRuns(parsed.ops, fonts);
  const span = findSpan(runs, 'de');
  const res = replaceSpan(parsed, runs, fonts, span, 'abe', { forceWidthPath: true, spacing: pageSpacing(runs) });
  assert.deepEqual(res.spacingPairs.map((x) => [x.pair, +x.v.toFixed(6), x.how]), [['ab', 80, 'pairPage'], ['be', 20, 'classLine']]);
  const lone = parse('BT /F1 10 Tf 100 700 Td <0102> Tj ET'); const lr = extractRuns(lone.ops, fonts);
  const r2 = replaceSpan(lone, lr, fonts, findSpan(lr, 'b'), 'cd', { forceWidthPath: true, spacing: pageSpacing(lr) });
  assert.equal(r2.spacingUncertain, true);
});

// 수정 1차 B(edit-context.mjs)
test('수정 1차 B1: 편집 지점 오른쪽의 기준선이 다른 글자(위첨자)는 함께 밀고, band 를 끄면 제자리에 남는다', () => {
  const fonts = ABCD();
  const src = 'BT /F1 10 Tf 100 700 Td <0102> Tj ET BT /F1 6 Tf 120 704 Td <05> Tj ET BT /F1 10 Tf 126 700 Td <0304> Tj ET';
  const run = (band) => {
    const parsed = parse(src); const runs = extractRuns(parsed.ops, fonts);
    const res = replaceSpan(parsed, runs, fonts, findSpan(runs, 'a'), 'aa', { forceWidthPath: true, band });
    const g = reread(parsed, fonts).runs.flatMap((r) => r.glyphTexts.map((t, k) => [t, r.glyphOrigins[k][0]]));
    return { res, e: g.find((x) => x[0] === 'e')[1] };
  };
  const on = run(true), off = run(false);
  assert.equal(on.res.bandFollowers, 'e');
  assert.equal(+on.e.toFixed(6), 130);
  assert.equal(+off.e.toFixed(6), 120);
  // 첨자가 편집 지점과 첫 뒤 글자 사이(바뀌는 자리)에 있으면 판단할 수 없어 거절(규칙대로)
  const parsed = parse(src); const runs = extractRuns(parsed.ops, fonts);
  assert.throws(() => replaceSpan(parsed, runs, fonts, findSpan(runs, 'b'), 'bb', { forceWidthPath: true }), (e) => e.code === 'off-baseline');
});

test('수정 1차 B2: 편집 지점 오른쪽 줄 띠의 칠한 선은 decoration 으로 거절, 왼쪽에만 있으면 거절하지 않음', () => {
  const fonts = ABCD();
  const line = (x0, x1) => `${x0} 699 m ${x1} 699 l S `;
  const src = (deco) => `${deco}BT /F1 10 Tf 100 700 Td <01020304> Tj ET`;
  const go = (deco) => { const parsed = parse(src(deco)); const runs = extractRuns(parsed.ops, fonts); return replaceSpan(parsed, runs, fonts, findSpan(runs, 'b'), 'bb', { forceWidthPath: true }); };
  assert.throws(() => go(line(125, 140)), (e) => e.code === 'decoration');
  assert.doesNotThrow(() => go(line(100, 108)));
  assert.doesNotThrow(() => go('100 600 m 140 600 l S ')); // 줄 띠 밖
});

test('수정 1차 B3: 정렬 추정 — 시작이 같은 줄이 있으면 left, 끝만 같으면 right(alignment-uncertain)', () => {
  const fonts = ABCD();
  const go = (src) => { const parsed = parse(src); const runs = extractRuns(parsed.ops, fonts); return replaceSpan(parsed, runs, fonts, findSpan(runs, 'b'), 'bb', { forceWidthPath: true }); };
  const left = go('BT /F1 10 Tf 100 700 Td <0102> Tj 0 -20 Td <010203> Tj ET');
  assert.equal(left.alignment, 'left'); assert.equal(left.alignmentUncertain, false);
  const right = go('BT /F1 10 Tf 110 700 Td <0102> Tj -10 -20 Td <010203> Tj ET');
  assert.equal(right.alignment, 'right'); assert.equal(right.alignmentUncertain, true);
});

// ---------- 수정 2차 ----------
import { pageSpacingV2, pairKerned, pairSamples } from './spacing-model.mjs';
test('수정 2차 2: 이어받기 v2 — 줄 안 같은 부류 값이 다른 줄의 같은 쌍 값보다 먼저, 근거가 3개 미만이면 불확실', () => {
  const fonts = SP();
  // 둘째 줄의 'ab' 는 −80, 첫 줄의 라틴 쌍은 모두 −20(근거 4개)
  const src = 'BT /F1 10 Tf 100 700 Td [<03>-20<04>-20<05>-20<03>-20<04>] TJ 0 -20 Td [<01>-80<02>] TJ ET';
  const parsed = parse(src); const runs = extractRuns(parsed.ops, fonts);
  const res = replaceSpan(parsed, runs, fonts, findSpan(runs, 'cd').slice(0, 1), 'ab', { forceWidthPath: true, spacing: pageSpacingV2(runs, { grid: false }) });
  assert.equal(res.spacingPairs.find((x) => x.pair === 'ab').how, 'classLine');
  assert.equal(+res.spacingPairs.find((x) => x.pair === 'ab').v.toFixed(6), 20);
  assert.equal(res.spacingUncertain, false);
  const few = parse('BT /F1 10 Tf 100 700 Td [<03>-20<04> <05>] TJ ET'); const fr2 = extractRuns(few.ops, fonts);
  const r2 = replaceSpan(few, fr2, fonts, findSpan(fr2, 'c'), 'ca', { forceWidthPath: true, spacing: pageSpacingV2(fr2, { grid: false }) });
  assert.equal(r2.spacingUncertain, true);
});
test('수정 2차 2: 쌍 커닝 문서 판별 — 같은 쌍 값이 늘 같고 값이 여러 가지면 참, 모든 쌍이 같은 값이면 거짓', () => {
  const fonts = SP();
  const kerned = 'BT /F1 10 Tf 100 700 Td [<01>-10<02>-20<03>-30<04>-40<05>-50<01>] TJ 0 -20 Td [<01>-10<02>-20<03>-30<04>-40<05>-50<01>] TJ ET';
  assert.equal(pairKerned(pairSamples(extractRuns(parse(kerned).ops, fonts), { page: 0 })), true);
  const flat = 'BT /F1 10 Tf 100 700 Td [<01>-10<02>-10<03>-10<04>-10<05>-10<01>] TJ 0 -20 Td [<01>-10<02>-10<03>-10<04>-10<05>-10<01>] TJ ET';
  assert.equal(pairKerned(pairSamples(extractRuns(parse(flat).ops, fonts), { page: 0 })), false);
});
test('수정 2차 3: 기준선이 다르고 크기가 같은 이어진 글자는 첨자인지 다른 줄인지 가를 수 없어 line-ambiguous 로 거절', () => {
  const fonts = ABCD();
  const src = 'BT /F1 10 Tf 100 700 Td <0102> Tj ET BT /F1 10 Tf 120 704 Td <05> Tj ET BT /F1 10 Tf 130 700 Td <0304> Tj ET';
  const parsed = parse(src); const runs = extractRuns(parsed.ops, fonts);
  assert.throws(() => replaceSpan(parsed, runs, fonts, findSpan(runs, 'a'), 'aa', { forceWidthPath: true }), (e) => e.code === 'line-ambiguous');
});
test('수정 2차 3: 쪽 전체 확인 — 다른 줄 글자를 함께 밀게 강제하면(대조) moved-outside-line 으로 거절', () => {
  const fonts = ABCD();
  const src = 'BT /F1 10 Tf 100 700 Td <01020304> Tj 0 -20 Td <0102> Tj ET';
  const go = (controlBand) => { const parsed = parse(src); const runs = extractRuns(parsed.ops, fonts); return replaceSpan(parsed, runs, fonts, findSpan(runs, 'b').slice(0, 1), 'bb', { forceWidthPath: true, controlBand }); };
  assert.doesNotThrow(() => go(null));
  assert.throws(() => go((g) => g.o[1] < 690 && g.text === 'b'), (e) => e.code === 'moved-outside-line');
});
test('수정 2차 3: 구획 안 세로 괘선을 움직이는 글자가 넘으면 overflow, 괘선이 편집 지점 앞이면 거절하지 않음', () => {
  const fonts = ABCD();
  const src = (x) => `${x} 695 m ${x} 712 l S BT /F1 10 Tf 100 700 Td <0102> Tj 25 0 Td <0304> Tj ET`;
  const go = (x) => { const parsed = parse(src(x)); const runs = extractRuns(parsed.ops, fonts); return replaceSpan(parsed, runs, fonts, findSpan(runs, 'b'), 'bb', { forceWidthPath: true }); };
  assert.throws(() => go(122), (e) => e.code === 'overflow');
  assert.doesNotThrow(() => go(105));
});

// ---------- 수정 3차 ----------
import { hwpPlace, gridTokenPlace, hwpLine, findQuant, SUB } from './grid-model.mjs';
import { flatGlyphs } from './edit-width.mjs';
import { pageLines } from './spacing-model.mjs';
// 손으로 만든 줄 모형: 토막 [왼쪽, 편집, 오른쪽], 빈칸 폭 s = 12(h 단위), 글자 h 전진폭 = adv × 12, 격자 원점 0·단위 1.
const handModel = (R) => ({ o: 0, u: 1, W: (a) => Math.round(a * SUB), Sstar: [12], T: [{ X0: 0, F: [0], w: 24, skip: false }, { X0: 3, F: null, w: 12, skip: true }, ...(R ? [{ X0: R.X0, F: R.F, w: 12, skip: false }] : [])] });
test('수정 3차 1: 격자 모형 — 왼쪽·오른쪽 이웃 위상이 맞으면(both) 자리를 내고 확실', () => {
  const r = gridTokenPlace(handModel({ X0: 5, F: [0] }), 1, [1]);
  assert.equal(r.fallback, undefined);
  assert.equal(r.how, 'grid-both');
  assert.deepEqual(r.xs, [3]);
  assert.equal(r.uncertain, false);
});
test('수정 3차 1: 격자 모형 — 왼쪽 이웃만 있으면(left) 자리를 낸다', () => {
  const r = gridTokenPlace(handModel(null), 1, [1]);
  assert.equal(r.how, 'grid-left');
  assert.deepEqual(r.xs, [3]);
});
test('수정 3차 1: 격자 모형 — 이웃 위상이 서로 어긋나면(conflict) 격자를 쓰지 않고(fallback) 표시', () => {
  const m = handModel({ X0: 5, F: [3] });
  assert.equal(hwpPlace(m, 1, 3, [1]).how, 'conflict');
  const r = gridTokenPlace(m, 1, [1]);
  assert.equal(r.fallback, true);
  assert.equal(r.uncertain, true);
});
test('수정 3차 1: 격자 모형 — 위상 근거가 없으면(none) 격자를 쓰지 않고 이어받기 자리 그대로(표시 없음)', () => {
  const fonts = SP();
  // 격자 단위 0.12pt(cm 0.12) 위의 한 토막 줄: 이웃 토막이 없어 위상 근거 없음
  const src = 'q 0.12 0 0 0.12 0 0 cm BT /F1 100 Tf 100 700 Td [<01>-20<02>-20<03>-20<04>-20<05>-20<01>-20<02>-20<05>-20<01>-20<02>] TJ ET Q';
  const parsed = parse(src); const runs = extractRuns(parsed.ops, fonts);
  const G = flatGlyphs(runs); const L = pageLines(G)[0];
  const span = findSpan(runs, 'cd');
  const ks = new Set(G.filter((g) => g.text === 'c' || g.text === 'd').map((g) => g.k));
  const q = findQuant(L, (g) => g.o[0], ks);
  assert.equal(q?.kind, 'abs');
  const m = hwpLine(L, ks, q);
  assert.equal(gridTokenPlace(m, 0, Array(10).fill(12)).fallback, true);
  assert.ok(pageSpacingV2(runs)({ G, spanG: G.filter((g) => ks.has(g.k)) }).grid, '격자 경로가 걸리는 줄이어야 함');
  const withGrid = replaceSpan(parsed, runs, fonts, span, 'cd', { forceWidthPath: true, retype: true, spacing: pageSpacingV2(runs) });
  assert.equal(withGrid.spacingPairs.some((x) => x.pair === 'grid'), false);
  const p2 = parse(src); const r2 = extractRuns(p2.ops, fonts);
  const noGrid = replaceSpan(p2, r2, fonts, findSpan(r2, 'cd'), 'cd', { forceWidthPath: true, retype: true, spacing: pageSpacingV2(r2, { grid: false }) });
  assert.deepEqual(flatXs(reread(parsed, fonts).runs), flatXs(reread(p2, fonts).runs));
  assert.equal(withGrid.spacingUncertain, noGrid.spacingUncertain);
});
test('수정 3차 1: 어느 경로든 다시 놓은 자리가 폭 합 + 이어받은 자간에서 0.5em 넘게 벗어나면 placement-implausible 로 거절', () => {
  const fonts = SP();
  const src = 'BT /F1 10 Tf 100 700 Td [<01>-20<02>-20<03>-20<04>] TJ ET';
  const go = (gridXs, v = 20) => {
    const parsed = parse(src); const runs = extractRuns(parsed.ops, fonts);
    const spacing = () => { const fn = () => ({ v, how: 'classLine', uncertain: false }); if (gridXs) fn.grid = { place: () => ({ xs: gridXs, uncertain: true, how: 'grid-both' }) }; return fn; };
    return replaceSpan(parsed, runs, fonts, findSpan(runs, 'bc'), 'bc', { forceWidthPath: true, retype: true, spacing });
  };
  assert.doesNotThrow(() => go(null));
  assert.doesNotThrow(() => go([109.9, 119.7])); // 0.1pt 안팎(격자 보정 크기)은 받아들임
  assert.throws(() => go([300, 310]), (e) => e.code === 'placement-implausible'); // 표시가 붙어도 적용하지 않음
  assert.throws(() => go(null, 900), (e) => e.code === 'placement-implausible'); // 쌍 값 0.9em
});
test('수정 3차 2: 구간이 채움색이나 잘라내기 경로가 다른 조각에 걸치면 mixed-style 로 거절, 같으면 편집', () => {
  const fonts = ABCD();
  const go = (src) => { const parsed = parse(src); const runs = extractRuns(parsed.ops, fonts); return replaceSpan(parsed, runs, fonts, findSpan(runs, 'bc'), 'bcc', { forceWidthPath: true }); };
  assert.throws(() => go('BT /F1 10 Tf 100 700 Td <0102> Tj 1 0 0 rg <0304> Tj ET'), (e) => e.code === 'mixed-style');
  assert.throws(() => go('q 0 0 115 800 re W n BT /F1 10 Tf 100 700 Td <0102> Tj ET Q q 115 0 200 800 re W n BT /F1 10 Tf 120 700 Td <0304> Tj ET Q'), (e) => e.code === 'mixed-style');
  assert.doesNotThrow(() => go('BT /F1 10 Tf 100 700 Td <0102> Tj 0 g <0304> Tj ET'));
});
