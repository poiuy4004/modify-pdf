// 과제 17: 세션 최근 서명 셋(같은 내용은 맨 앞으로, 넷째는 빠짐, 그림 자산 붙잡기).
import { test } from "node:test";
import assert from "node:assert/strict";
import { RECENT_SIGNATURE_MAX, createRecentSignatures, sameTemplate, type SignatureTemplate } from "./recent-signatures.ts";

const ink = (n: number): SignatureTemplate => ({ kind: "ink", strokes: [[0, 0, n / 10, 1]], aspect: 3 });
const text = (t: string): SignatureTemplate => ({ kind: "text", text: t });
const image = (asset: string, aspect = 2): SignatureTemplate => ({ kind: "image", asset, aspect });

test("최근 서명은 셋까지 — 새것이 맨 앞, 넷째는 빠진다", () => {
  const r = createRecentSignatures();
  assert.equal(RECENT_SIGNATURE_MAX, 3);
  assert.deepEqual(r.list(), []);
  r.push(text("가"));
  r.push(ink(1));
  r.push(image("img-1"));
  r.push(text("나"));
  assert.deepEqual(r.list(), [text("나"), image("img-1"), ink(1)]);
});

test("같은 내용을 다시 넣으면 새로 더하지 않고 맨 앞으로 옮긴다", () => {
  const r = createRecentSignatures();
  r.push(text("홍길동"));
  r.push(ink(1));
  r.push(image("img-1"));
  r.push(text("홍길동"));
  assert.deepEqual(r.list(), [text("홍길동"), image("img-1"), ink(1)]);
  r.push(ink(1)); // 획 배열이 다른 객체여도 내용이 같으면 같다
  assert.deepEqual(r.list(), [ink(1), text("홍길동"), image("img-1")]);
  r.push(image("img-1", 2));
  assert.equal(r.list().length, 3);
  assert.deepEqual(r.list()[0], image("img-1"));
});

test("sameTemplate: 종류·글·획·비율·자산으로 가른다", () => {
  assert.ok(sameTemplate(text("a"), text("a")));
  assert.ok(!sameTemplate(text("a"), text("b")));
  assert.ok(!sameTemplate(ink(1), ink(2)));
  assert.ok(!sameTemplate({ kind: "ink", strokes: [[0, 0]], aspect: 1 }, { kind: "ink", strokes: [[0, 0]], aspect: 2 }));
  assert.ok(!sameTemplate({ kind: "ink", strokes: [[0, 0]], aspect: 1 }, { kind: "ink", strokes: [[0, 0], [1, 1]], aspect: 1 }));
  assert.ok(sameTemplate(image("img-1"), image("img-1")));
  assert.ok(!sameTemplate(image("img-1"), image("img-2")));
  assert.ok(!sameTemplate(text("img-1"), image("img-1")));
});

test("assets(): 목록에 남은 그림 자산만. 목록이 바뀔 때만 새 집합(바뀌지 않으면 같은 객체)", () => {
  const r = createRecentSignatures();
  const empty = r.assets();
  assert.equal(empty.size, 0);
  assert.equal(r.assets(), empty);
  r.push(image("img-1"));
  r.push(text("가"));
  const a = r.assets();
  assert.deepEqual([...a], ["img-1"]);
  assert.equal(r.assets(), a, "그대로면 같은 집합");
  r.push(ink(1));
  r.push(ink(2)); // img-1 이 넷째로 밀려 빠진다
  assert.deepEqual([...r.assets()], []);
});

test("바뀌면 구독자에게 알리고, 같은 것이 이미 맨 앞이면 알리지 않는다. 구독을 풀 수 있다", () => {
  const r = createRecentSignatures();
  let n = 0;
  const off = r.subscribe(() => n++);
  r.push(text("가"));
  assert.equal(n, 1);
  r.push(text("가"));
  assert.equal(n, 1, "이미 맨 앞 — 바뀐 것이 없다");
  r.push(text("나"));
  assert.equal(n, 2);
  off();
  r.push(text("다"));
  assert.equal(n, 2);
});

test("목록과 틀은 얼려 내준다(밖에서 고쳐도 기억이 바뀌지 않는다)", () => {
  const r = createRecentSignatures();
  const strokes = [[0, 0, 1, 1]];
  r.push({ kind: "ink", strokes, aspect: 2 });
  strokes[0]![0] = 0.5;
  const first = r.list()[0]!;
  assert.equal(first.kind === "ink" ? first.strokes[0]![0] : -1, 0);
  assert.ok(Object.isFrozen(r.list()));
});

test("둘뿐일 때 가운데·뒤의 같은 것도 걸러 낸다(셋째 자리를 넘겨 잘리지 않는 경우 — 변이 S5)", () => {
  const r = createRecentSignatures();
  r.push(text("가"));
  r.push(text("나"));
  r.push(text("가"));
  assert.deepEqual(r.list(), [text("가"), text("나")]);
});

test("push 가 돌려준 함수로 거두면 앞 목록으로 — 그 뒤 목록이 바뀌었으면 그대로(과제 17 수정 1회차)", () => {
  const r = createRecentSignatures();
  r.push(text("가"));
  const undo = r.push(image("img-1"));
  assert.deepEqual([...r.assets()], ["img-1"]);
  undo();
  assert.deepEqual(r.list(), [text("가")]);
  assert.deepEqual([...r.assets()], [], "거둔 그림의 자산은 더 붙잡지 않는다");
  const late = r.push(text("나"));
  r.push(text("다"));
  late();
  assert.deepEqual(r.list(), [text("다"), text("나"), text("가")], "뒤에 바뀐 목록은 건드리지 않는다");
  assert.equal(typeof r.push(text("다")), "function", "이미 맨 앞이어도 함수(거두지 않음)");
  r.push(text("다"))();
  assert.deepEqual(r.list()[0], text("다"));
});
