import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseContent, serializeContent } from './content-stream.mjs';

const bytes = (s) => new Uint8Array(Buffer.from(s, 'latin1'));
const text = (b) => Buffer.from(b).toString('latin1');

test('손대지 않으면 원문 바이트가 그대로 나온다', () => {
  // 주석 부분은 1바이트 문자만 쓴다(이 테스트는 바이트를 latin1 문자열로 비교한다).
  const src = 'q 1 0 0 1 56.8 700 cm\nBT /F1 12 Tf % comment (Tj)\n[<0001> -20 (a\\(b\\)c)] TJ\nET Q\n';
  assert.equal(text(serializeContent(parseContent(bytes(src)))), src);
});

test('명령과 피연산자를 읽는다', () => {
  const { ops } = parseContent(bytes('/F1 12 Tf <00410042> Tj [(A) -5.5 (B)] TJ'));
  assert.deepEqual(ops.map((o) => o.op), ['Tf', 'Tj', 'TJ']);
  assert.deepEqual(ops[0].operands, [{ t: 'name', v: 'F1' }, { t: 'num', v: 12, src: '12' }]);
  assert.deepEqual([...ops[1].operands[0].bytes], [0x00, 0x41, 0x00, 0x42]);
  assert.equal(ops[2].operands[0].items[1].v, -5.5);
});

test('문자열의 이스케이프와 중첩 괄호를 푼다', () => {
  const { ops } = parseContent(bytes('(a\\(b\\)\\\\ \\101 (x)) Tj'));
  assert.equal(text(ops[0].operands[0].bytes), 'a(b)\\ A (x)');
});

test('인라인 이미지는 원문 그대로 한 명령으로 둔다', () => {
  const src = 'q BI /W 1 /H 1 /BPC 8 /CS /G ID \x00Tj\xff EI Q';
  const parsed = parseContent(bytes(src));
  assert.deepEqual(parsed.ops.map((o) => o.op), ['q', 'BI', 'Q']);
  assert.equal(text(serializeContent(parsed)), src);
});

test('고친 명령만 다시 쓰고 나머지는 원문을 유지한다', () => {
  const parsed = parseContent(bytes('BT /F1 12 Tf\n(AB) Tj\nET'));
  const tj = parsed.ops[2];
  tj.operands = [{ t: 'str', bytes: Uint8Array.from([0x43, 0x44]) }];
  tj.dirty = true;
  assert.equal(text(serializeContent(parsed)), 'BT /F1 12 Tf\n<4344> Tj\n\nET');
});

test('지운 명령은 빠지고, 새 명령은 끼워 넣은 자리에 나온다', () => {
  const parsed = parseContent(bytes('BT (A) Tj (B) Tj ET'));
  parsed.ops[1].removed = true;
  parsed.ops.splice(2, 0, { op: 'Tf', operands: [{ t: 'name', v: 'F2' }, { t: 'num', v: 9.5 }] });
  assert.equal(text(serializeContent(parsed)), 'BT /F2 9.5 Tf\n (B) Tj ET');
});

test('새 명령이 손대지 않은 명령 바로 뒤에 오면 붙지 않게 줄바꿈을 넣는다(Task 6)', () => {
  const p = parseContent(Buffer.from('BT /F1 10 Tf ET', 'latin1'));
  p.ops.splice(1, 0, { op: 'Td', operands: [{ t: 'num', v: 5 }, { t: 'num', v: 0 }] });
  const out = Buffer.from(serializeContent(p)).toString('latin1');
  assert.equal(out, 'BT\n5 0 Td\n /F1 10 Tf ET');
  assert.deepEqual(parseContent(Buffer.from(out, 'latin1')).ops.map((o) => o.op), ['BT', 'Td', 'Tf', 'ET']);
});

test('수정 1차 F: 어떤 명령 뒤에 어떤 새 명령을 넣어도 다시 읽으면 같은 명령 열이 된다(토큰이 붙지 않음)', () => {
  const befores = ['BT', '/F1 10 Tf', '(A) Tj', '[(A) 5 (B)] TJ', "(A) '", '1 2 (A) "', '1 0 0 1 5 5 Tm', 'T*', '100 Tz', 'q', '/Fm0 Do'];
  const news = [
    { op: 'Td', operands: [{ t: 'num', v: 5 }, { t: 'num', v: 0 }] },
    { op: 'Tf', operands: [{ t: 'name', v: 'F2' }, { t: 'num', v: 9 }] },
    { op: 'TJ', operands: [{ t: 'arr', items: [{ t: 'str', bytes: Uint8Array.from([0x41]) }, { t: 'num', v: -3 }] }] },
    { op: 'Tj', operands: [{ t: 'str', bytes: Uint8Array.from([0x41]) }] },
    { op: 'T*', operands: [] },
  ];
  for (const b of befores) for (const n of news) {
    const src = `${b} ET`;
    const p = parseContent(Buffer.from(src, 'latin1'));
    const want = [...p.ops.map((o) => o.op)];
    p.ops.splice(p.ops.length - 1, 0, n);
    want.splice(want.length - 1, 0, n.op);
    const out = Buffer.from(serializeContent(p));
    assert.deepEqual(parseContent(out).ops.map((o) => o.op), want, `${b} + ${n.op}: ${out.toString('latin1')}`);
  }
});
