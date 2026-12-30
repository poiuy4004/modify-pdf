// 9.1 C ②③ 과 크기 0·comb·여러 줄(5단계 C 과제 8)
import { test } from "node:test";
import assert from "node:assert/strict";
import { fillAndReload, fillDirect } from "./test-support/form-session.ts";
import { apFontRefs, apStreamText, daOf, drFontRef, rawDa, rawI, rawV } from "./test-support/form-read-out.ts";
import type { FormFonts } from "./form-fonts.ts";
import { apItems, apText } from "./test-support/form-ap-text.ts";
import { FIELD } from "./test-support/form-docs.ts";

test("한글 값: 모양 글을 ToUnicode 로 읽으면 같은 글, '?' 없음(②), DA 이름이 DR 에서 AP 의 글꼴 ref 와 같다(③·M3)", async () => {
  const r = await fillAndReload({ [FIELD.single]: { kind: "text", text: "홍길동" } });
  assert.equal(await apText(r, FIELD.single), "홍길동");
  const key = daOf(r, FIELD.single).font!;
  assert.deepEqual(apFontRefs(r, FIELD.single), [drFontRef(r, key)]);
});

test("크기 0 칸은 저장 뒤에도 DA 크기 0·색 그대로(D9)", async () => {
  const r = await fillAndReload({ [FIELD.auto]: { kind: "text", text: "abc" } });
  assert.equal(daOf(r, FIELD.auto).size, 0);
  assert.match(rawDa(r, FIELD.auto), /0 0 1 rg/);
});

test("/MK /R 90 위젯도 글이 읽힌다", async () => {
  const r = await fillAndReload({ [FIELD.rotated]: { kind: "text", text: "ABC" } });
  assert.equal(await apText(r, FIELD.rotated), "ABC");
});

test("comb·여러 줄 칸이 그려진다", async () => {
  const r = await fillAndReload({ [FIELD.comb]: { kind: "text", text: "12345" }, [FIELD.multi]: { kind: "text", text: "첫 줄\n둘째 줄" } });
  assert.equal((await apText(r, FIELD.comb)).replace(/\s+/g, ""), "12345");
  assert.equal((await apText(r, FIELD.multi)).replace(/\s+/g, ""), "첫줄둘째줄");
});

test("긴 한글 여러 줄 값은 고정 크기·크기 0 칸 모두 칸 너비 안에서 줄을 바꾼다(M9)", async () => {
  const long = "가나다라마바사아자차카타파하".repeat(6);
  const r = await fillAndReload({ [FIELD.multi]: { kind: "text", text: long }, [FIELD.memoAuto]: { kind: "text", text: long } });
  for (const name of [FIELD.multi, FIELD.memoAuto]) {
    const items = await apItems(r, name);
    assert.ok(items.length > 1, name);
    for (const it of items) assert.ok(it.x + it.width <= it.boxWidth + 0.5, `${name} ${it.str}`);
  }
});

test("콤보는 라벨을 그리고 /V 는 내보내기 값, 목록은 /I 오름차순", async () => {
  const r = await fillAndReload({ [FIELD.combo]: { kind: "choice", values: ["BUS"] }, [FIELD.list]: { kind: "choice", values: ["ja", "ko"] } });
  assert.equal(await apText(r, FIELD.combo), "부산");
  assert.equal(rawV(r, FIELD.combo), "BUS");
  assert.deepEqual(rawI(r, FIELD.list), [0, 2]);
});

test("한글·영문 섞인 목록에서 영문만 골라도 모양에 '?' 가 없다(I3)", async () => {
  const r = await fillAndReload({ [FIELD.listKo]: { kind: "choice", values: ["A"] } });
  const t = await apText(r, FIELD.listKo);
  assert.ok(t.includes("기타") && !t.includes("?"), t);
});

test("모양을 만드는 동안 던지면 그 칸의 /V·/AP·/DA 가 그대로다(C2)", async () => {
  const before = await fillDirect({});
  const throwing: FormFonts = { registered: new Map(), forField: async () => ({ font: { name: "X", ref: undefined, encodeText() { throw new Error("시험"); } } as never, key: "X", substitute: false }) };
  const r = await fillDirect({ [FIELD.helv]: { kind: "text", text: "new" } }, {}, { fonts: throwing });
  assert.equal(rawV(r, FIELD.helv), "old");
  assert.equal(rawDa(r, FIELD.helv), "/Helv 9 Tf 0 g");
  assert.equal(apStreamText(r, FIELD.helv), apStreamText(before, FIELD.helv));
  assert.match(apStreamText(r, FIELD.helv), /AP-HELV/);
});

test("공백·영문 섞인 긴 여러 줄 값도 모든 줄이 안쪽 너비 안이다(I1, 고정 시드)", async () => {
  let seed = 12345;
  const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const pieces = ["M", "W", "i", "MM", "Wi", " ", " ", "abc", "한글", "iiiiiiii"];
  for (let round = 0; round < 12; round++) {
    const text = Array.from({ length: 60 }, () => pieces[rnd(pieces.length)]!).join("");
    const r = await fillAndReload({ [FIELD.multi]: { kind: "text", text }, [FIELD.memoAuto]: { kind: "text", text } });
    for (const name of [FIELD.multi, FIELD.memoAuto]) {
      for (const it of await apItems(r, name)) assert.ok(it.width <= 88 + 0.01, `${name} ${round} ${it.width}`);
    }
  }
});

test("결합 문자는 줄 머리로 떨어지지 않는다(M3)", async () => {
  const r = await fillAndReload({ [FIELD.multi]: { kind: "text", text: "á".normalize("NFD").repeat(60) } });
  const items = await apItems(r, FIELD.multi);
  assert.ok(items.length > 1);
  for (const it of items) assert.ok(!/^\p{M}/u.test(it.str), it.str);
});

test("크기 0 칸의 모양 Tf 크기는 12 이하, 콤보는 /I 가 없다(M2)", async () => {
  const r = await fillAndReload({ [FIELD.memoAuto]: { kind: "text", text: "가나다 ".repeat(20) }, [FIELD.combo]: { kind: "choice", values: ["SEL"] } });
  const sizes = [...apStreamText(r, FIELD.memoAuto).matchAll(/([\d.]+) Tf/g)].map((m) => Number(m[1]));
  assert.ok(sizes.length > 0 && sizes.every((s) => s <= 12), sizes.join());
  assert.equal(rawI(r, FIELD.combo), null);
});
