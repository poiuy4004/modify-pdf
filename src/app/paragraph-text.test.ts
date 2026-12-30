import assert from "node:assert/strict";
import { test } from "node:test";
import { PARAGRAPH_REFUSALS, PARAGRAPH_REFUSALS_COMPLETE, isParagraphRefusal } from "../core/paragraph-info.ts";
import { PARAGRAPH_TEXT, paragraphRefusalText } from "./paragraph-text.ts";

test("paragraphRefusalText: 모든 까닭에 문구가 있고, erase-refused 는 원본 줄 번호를 문단 안 차례(1 부터)로 바꿔 적는다(D37)", () => {
  assert.equal(PARAGRAPH_REFUSALS_COMPLETE, true); // 타입의 까닭이 값 목록에 빠짐없이 있다(빠지면 타입 검사가 먼저 잡는다)
  assert.equal(new Set(PARAGRAPH_REFUSALS).size, PARAGRAPH_REFUSALS.length);
  assert.equal(PARAGRAPH_REFUSALS.length, 26);
  const seen = new Map<string, string>();
  for (const r of PARAGRAPH_REFUSALS) {
    const t = paragraphRefusalText(r);
    assert.ok(t.trim().length > 0, r);
    assert.ok(t.endsWith("."), `${r}: 문장으로 끝난다`);
    assert.equal(seen.has(t), false, `${r} 와 ${seen.get(t)} 의 문구가 같다`);
    seen.set(t, r);
  }
  assert.equal(isParagraphRefusal("clipped"), true);
  assert.equal(isParagraphRefusal("nope"), false);
  assert.equal(paragraphRefusalText("erase-refused", 9, [7, 8, 9]), "문단의 3번째 줄을 고칠 수 없어 문단으로 편집할 수 없습니다.");
  assert.equal(paragraphRefusalText("erase-refused", 9), "문단의 줄 하나를 고칠 수 없어 문단으로 편집할 수 없습니다."); // 줄 목록을 모르면 차례를 적지 않는다
  assert.equal(paragraphRefusalText("erase-refused", 4, [7, 8, 9]), "문단의 줄 하나를 고칠 수 없어 문단으로 편집할 수 없습니다.");
  assert.equal(paragraphRefusalText("empty"), "빈 문단은 쓸 수 없습니다. 줄을 지우려면 줄 편집을 쓰세요.");
  assert.equal(paragraphRefusalText("justified"), "양쪽 맞춤으로 보이는 문단은 다시 흘릴 수 없습니다. 줄 단위로 고치세요.");
  assert.equal(paragraphRefusalText("collides"), "늘어난 줄이 같은 높이의 다른 글과 겹쳐 한 줄로 읽힙니다. 글을 줄여 주세요.");
  assert.equal(paragraphRefusalText("verify"), "고친 결과를 확인하지 못해 적용하지 않았습니다.");
  assert.equal(paragraphRefusalText("taken"), "문단의 줄 하나가 이미 다른 편집에 들어 있습니다.");
  assert.equal(PARAGRAPH_TEXT.finish, "끝내기");
});
