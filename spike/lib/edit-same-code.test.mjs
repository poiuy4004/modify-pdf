// edit-same-code.mjs(① 원래 글자 코드만 바꾸는 길 — 4단계 선행 측정 M1) 단위 시험.
// 결과 내용 명령을 다시 읽어 글자·원점·조정값을 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseContent, serializeContent } from './content-stream.mjs';
import { extractRuns } from './text-run.mjs';
import { findSpan } from './edit.mjs';
import { replaceSameCode, planSameCode, charClass, encodableChars, WIDTH_TOL_UNITS } from './edit-same-code.mjs';

// 가짜 폰트: table = { 코드: [글자, 폭(1/1000em)] }. decode 는 추출기(font-info.mjs)와 같은 모양을 돌려준다.
// bad = { 코드: 이유 } 이면 그 글자에 unsupported 를 붙인다. claim = { 코드: 글자 } 는 ToUnicode 에만 있는 항목.
function font(table, { twoByte = false, bad = {}, claim = {} } = {}) {
  const toUnicode = new Map([...Object.entries(table).map(([k, v]) => [Number(k), v[0]]), ...Object.entries(claim).map(([k, v]) => [Number(k), v])]);
  const step = twoByte ? 2 : 1;
  return {
    twoByte, toUnicode,
    widthOf: (c) => table[c]?.[1] ?? 0,
    decode(bytes) {
      const out = [];
      for (let k = 0; k + step <= bytes.length; k += step) {
        const code = step === 2 ? (bytes[k] << 8) | bytes[k + 1] : bytes[k];
        const t = table[code];
        out.push({ code, len: step, cid: code, text: t ? t[0] : (claim[code] ?? null), width: t ? t[1] : null, unsupported: bad[code] ?? (t ? undefined : 'width-unknown') });
      }
      return out;
    },
  };
}
const parse = (s) => parseContent(Buffer.from(s, 'latin1'));
const reread = (parsed, fonts) => extractRuns(parseContent(serializeContent(parsed)).ops, fonts);
const origins = (runs) => runs.flatMap((r) => r.glyphOrigins.map((o) => o.map((v) => +v.toFixed(9))));
const text = (runs) => runs.map((r) => r.text).join('');
const nums = (parsed) => parseContent(serializeContent(parsed)).ops.filter((o) => o.op === 'TJ').flatMap((o) => o.operands[0].items.filter((i) => i.t === 'num').map((i) => i.v));
// 리터럴 문자열을 쓰므로 코드 = ASCII. a b c d 는 폭 500, e 는 600
const F1 = () => new Map([['F1', font({ 97: ['a', 500], 98: ['b', 500], 99: ['c', 500], 100: ['d', 500], 101: ['e', 600], 32: [' ', 250] })]]);
function edit(src, fonts, find, repl, opts) {
  const parsed = parse(src);
  const runs = extractRuns(parsed.ops, fonts);
  const span = findSpan(runs, find);
  assert.ok(span, `'${find}' 를 찾지 못함`);
  return { parsed, runs, span, call: () => replaceSameCode(parsed, runs, fonts, span, repl, opts) };
}
const refusedWith = (fn, code) => assert.throws(fn, (e) => e.code === code, `거절 코드 ${code} 여야 함`);

test('charClass: 한글 음절·숫자·라틴·그 밖', () => {
  assert.equal(charClass('가'), 'hangul');
  assert.equal(charClass('힣'), 'hangul');
  assert.equal(charClass('7'), 'digit');
  assert.equal(charClass('Q'), 'latin');
  assert.equal(charClass('·'), 'other');
  assert.equal(charClass('ㄱ'), 'other');
});

test('같은 글자로 되쓰기: 명령이 바뀌지 않아 내용 바이트가 원본과 같다', () => {
  const src = 'BT /F1 10 Tf 100 700 Td [(ab)-20(cd)]TJ ET';
  const e = edit(src, F1(), 'bc', 'bc');
  const res = e.call();
  assert.equal(res.unchanged, true);
  assert.equal(Buffer.from(serializeContent(e.parsed)).toString('latin1'), src);
});

test('폭이 같은 글자로 바꾸기: 조정값을 순번대로 두고 모든 원점이 그대로', () => {
  const fonts = F1();
  const e = edit('BT /F1 10 Tf 100 700 Td [(a)2(b)-1(c)1(d)]TJ 0 -20 Td (abcd) Tj ET', fonts, 'bc', 'ca');
  const res = e.call();
  assert.equal(res.path, 'same-code');
  assert.equal(res.changed.length, 2);
  const out = reread(e.parsed, fonts);
  assert.equal(text(out), 'acadabcd');
  assert.deepEqual(origins(out), origins(e.runs));
  assert.deepEqual(nums(e.parsed), [2, -1, 1]);
});

test('폭이 다른 글자는 거절(width-mismatch); 검사를 끄면 같은 명령의 뒤 글자가 밀린다(양성 대조용)', () => {
  const fonts = F1();
  refusedWith(() => edit('BT /F1 10 Tf 100 700 Td (abcd) Tj ET', fonts, 'b', 'e').call(), 'width-mismatch');
  const e = edit('BT /F1 10 Tf 100 700 Td (abcd) Tj ET', fonts, 'b', 'e', { skipWidthCheck: true });
  e.call();
  const out = reread(e.parsed, fonts);
  assert.equal(text(out), 'aecd');
  assert.ok(Math.abs(out[0].glyphOrigins[2][0] - e.runs[0].glyphOrigins[2][0] - 1) < 1e-9, '뒤 글자 c 가 (600−500)/1000×10 = 1pt 밀려야 함');
});

test('허용 오차: 폭 차이가 반 단위 이하면 받아들이고 넘으면 거절', () => {
  assert.equal(WIDTH_TOL_UNITS, 0.5);
  const near = () => new Map([['F1', font({ 97: ['a', 500], 98: ['b', 500.4], 99: ['c', 501] })]]);
  assert.doesNotThrow(() => edit('BT /F1 10 Tf 0 0 Td (ab) Tj ET', near(), 'a', 'b').call());
  refusedWith(() => edit('BT /F1 10 Tf 0 0 Td (ab) Tj ET', near(), 'a', 'c').call(), 'width-mismatch');
});

test('Tw: 1바이트 코드 32(빈칸)를 다른 글자로 바꾸면 낱말 간격만큼 진행이 달라져 거절', () => {
  const fonts = new Map([['F1', font({ 97: ['a', 500], 32: [' ', 500], 120: ['x', 500] })]]);
  refusedWith(() => edit('BT /F1 10 Tf 3 Tw 0 0 Td (a a) Tj ET', fonts, 'a a', 'axa').call(), 'width-mismatch');
  assert.doesNotThrow(() => edit('BT /F1 10 Tf 0 Tw 0 0 Td (a a) Tj ET', fonts, 'a a', 'axa').call());
});

test('추출기 표시가 붙은 글자가 구간에 있으면 거절(span-unsupported)', () => {
  const fonts = new Map([['F1', font({ 97: ['a', 500], 98: ['b', 500], 99: ['c', 500] }, { bad: { 98: 'notdef-unicode' } })]]);
  refusedWith(() => edit('BT /F1 10 Tf 0 0 Td (abc) Tj ET', fonts, 'ab', 'ca').call(), 'span-unsupported');
});

test('원본 폰트 조각에 없는 글자는 거절(glyph-missing)', () => {
  refusedWith(() => edit('BT /F1 10 Tf 0 0 Td (abc) Tj ET', F1(), 'ab', 'az').call(), 'glyph-missing');
});

test('대응표에는 있으나 되읽기가 맞지 않는 글자는 거절(readback-failed)', () => {
  // 코드 122 는 ToUnicode 에 'z' 로 있지만 decode 가 폭을 모름(width-unknown 표시)
  const fonts = new Map([['F1', font({ 97: ['a', 500], 98: ['b', 500] }, { claim: { 122: 'z' } })]]);
  refusedWith(() => edit('BT /F1 10 Tf 0 0 Td (ab) Tj ET', fonts, 'b', 'z').call(), 'readback-failed');
});

test('같은 글자에 코드가 여럿이면 원래 글자 폭과 같은 코드를 고른다; 바뀌지 않는 글자는 원래 코드를 둔다', () => {
  const fonts = new Map([['F1', font({ 1: ['a', 500], 2: ['b', 500], 3: ['c', 600], 4: ['c', 500], 6: ['b', 700] })]]);
  const e = edit('BT /F1 10 Tf 0 0 Td <0102> Tj ET', fonts, 'ab', 'ac');
  const res = e.call();
  assert.equal(res.changed.length, 1);
  assert.equal(res.changed[0].newCode, 4);
  assert.equal(res.changed[0].ambiguous, true);
  const op = parseContent(serializeContent(e.parsed)).ops.find((o) => o.op === 'Tj');
  assert.deepEqual([...op.operands[0].bytes], [1, 4]);
});

test('여러 명령에 걸친 구간: 기본은 거절(multi-run), multiRun 이면 명령마다 코드만 바꾸고 원점·조정값 유지', () => {
  const fonts = F1();
  const src = 'BT /F1 10 Tf 100 700 Td [(a)5(b)]TJ 12.3 0 Td [(c)-7(d)]TJ ET';
  refusedWith(() => edit(src, fonts, 'bc', 'da').call(), 'multi-run');
  const e = edit(src, fonts, 'bc', 'da', { multiRun: true });
  const res = e.call();
  assert.equal(res.path, 'same-code-multi');
  const out = reread(e.parsed, fonts);
  assert.equal(text(out), 'adad');
  assert.deepEqual(origins(out), origins(e.runs));
  assert.deepEqual(nums(e.parsed), [5, -7]);
});

test("' 와 \" 명령도 코드만 바꾼다", () => {
  const fonts = F1();
  const e = edit('BT /F1 10 Tf 12 TL 0 700 Td (ab) \' 1 0 (cd) " ET', fonts, 'cd', 'dc');
  e.call();
  const out = reread(e.parsed, fonts);
  assert.equal(text(out), 'abdc');
  assert.deepEqual(origins(out), origins(e.runs));
});

test('2바이트 폰트: 코드 바이트를 글자 경계대로 바꾼다', () => {
  const fonts = new Map([['F2', font({ 0x0101: ['가', 1000], 0x0102: ['나', 1000], 0x0103: ['다', 1000] }, { twoByte: true })]]);
  const e = edit('BT /F2 10 Tf 0 0 Td [<01010102>-30<0103>]TJ ET', fonts, '나다', '다가');
  e.call();
  const out = reread(e.parsed, fonts);
  assert.equal(text(out), '가다가');
  assert.deepEqual(origins(out), origins(e.runs));
  assert.deepEqual(nums(e.parsed), [-30]);
});

test('글자 하나가 여러 문자로 읽히는 글리프(합자)가 구간에 있으면 거절(multi-char-glyph); 글자 수가 다르면 count-mismatch', () => {
  const fonts = new Map([['F1', font({ 97: ['a', 500], 98: ['fi', 500], 99: ['c', 500] })]]);
  refusedWith(() => edit('BT /F1 10 Tf 0 0 Td (abc) Tj ET', fonts, 'fic', 'xy').call(), 'multi-char-glyph');
  refusedWith(() => edit('BT /F1 10 Tf 0 0 Td (abcd) Tj ET', F1(), 'bc', 'b').call(), 'count-mismatch');
});

test('planSameCode: 거절 사유를 모두 모아 돌려준다(던지지 않음)', () => {
  const fonts = new Map([['F1', font({ 97: ['a', 500], 98: ['b', 500], 101: ['e', 600] }, { bad: { 97: 'notdef-unicode' } })]]);
  const parsed = parse('BT /F1 10 Tf 0 0 Td (ab) Tj ET');
  const runs = extractRuns(parsed.ops, fonts);
  const p = planSameCode(parsed, runs, fonts, findSpan(runs, 'ab'), 'ze');
  assert.deepEqual(p.reasons.map((r) => r.code).sort(), ['glyph-missing', 'span-unsupported', 'width-mismatch']);
});

test('encodableChars: 되읽기가 통과한 글자만, 글자별 코드 목록', () => {
  const f = font({ 1: ['a', 500], 2: ['b', 500], 4: ['b', 600] }, { claim: { 9: 'z' } });
  const m = encodableChars(f);
  assert.deepEqual(m.ok.get('b').map((x) => x.code), [2, 4]);
  assert.equal(m.ok.has('z'), false);
  assert.equal(m.failed.get('z'), 'width-unknown');
});
