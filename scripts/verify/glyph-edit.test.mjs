// 4단계 C 과제 14 수정 2(I2): "가운데 글자 → 찍히지 않은 글자" 새 글자 편집 만들기(glyph-edit.mjs) — 기준 10·G-c 줄 길·성능이 함께 쓴다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { editableLine, glyphEditFor, rareEdit } from "./glyph-edit.mjs";

const L = (text, block = null) => ({ line: 3, print: "p3", text, block });

test("editableLine: 막히지 않고 공백 아닌 글자가 3자 이상인 줄만", () => {
  assert.equal(editableLine(L("가나다")), true);
  assert.equal(editableLine(L("가 나")), false);
  assert.equal(editableLine(L("가나다", "form")), false);
});

test("rareEdit: 앞에서 절반 뒤 첫 공백 아닌 글자를 바꾼다 — start·end 는 줄 글의 UTF-16 자리, 없으면 null", () => {
  assert.deepEqual(rareEdit(L("가나다라"), "Ж"), { line: 3, print: "p3", text: "가나Ж라", start: 2, end: 3 });
  assert.deepEqual(rareEdit(L("한 글 자 바 꿈"), "ꙮ"), { line: 3, print: "p3", text: "한 글 ꙮ 바 꿈", start: 4, end: 5 });
  assert.deepEqual(rareEdit(L("𝐀𝐁𝐂𝐃"), "Ж"), { line: 3, print: "p3", text: "𝐀𝐁Ж𝐃", start: 4, end: 6 }, "서로게이트 쌍은 한 글자");
  assert.equal(rareEdit(L("가나   "), "Ж"), null);
});

test("glyphEditFor: glyph-missing(needs 있음)이 나올 때까지 RARE 차례로 — 받아지거나 다른 거절이면 다음 RARE, 모두 아니면 null", async () => {
  const asked = [];
  const judge = async (e) => {
    asked.push(e.text);
    if (e.text.includes("Ж")) return { ok: true, verdict: { tags: [] } }; // 찍힌 글자
    if (e.text.includes("Ѯ")) return { ok: false, reason: "readback" };
    return { ok: false, reason: "glyph-missing", needs: [{ slot: { key: "s" }, chars: ["ꙮ"] }] };
  };
  const g = await glyphEditFor(L("가나다라"), judge);
  assert.deepEqual(asked, ["가나Ж라", "가나Ѯ라", "가나ꙮ라"]);
  assert.equal(g.edit.text, "가나ꙮ라");
  assert.deepEqual(g.needs, [{ slot: { key: "s" }, chars: ["ꙮ"] }]);
  assert.deepEqual(Object.keys(g.edit).sort(), ["end", "line", "print", "start", "text"]);
  assert.deepEqual(asked.length, 3);
  assert.equal(await glyphEditFor(L("가나다라"), async () => ({ ok: false, reason: "glyph-missing" })), null, "needs 가 없으면 넣을 수 없다");
  assert.equal(await glyphEditFor(L("가 나"), judge), null, "고칠 수 없는 줄은 묻지 않는다");
});

test("glyphEditFor: 판정에는 { line, print, text } 만 넘긴다(start·end 는 검증 쪽 값)", async () => {
  let seen = null;
  await glyphEditFor(L("가나다라"), async (e) => { seen = e; return { ok: false, reason: "glyph-missing", needs: [{}] }; });
  assert.deepEqual(Object.keys(seen).sort(), ["line", "print", "text"]);
});
