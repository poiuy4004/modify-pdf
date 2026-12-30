// 5단계 B1 과제 11b(M17): 적용된 가리기 영역에 걸친 메모 아이콘은 redacted(흐리게 + 취소선)
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageItem } from "./object-host.ts";
import { noteIcons } from "./useNoteLayer.ts";

const item = (id: string, x: number, y: number): PageItem => ({ id, obj: { kind: "note", at: { x, y }, text: "메모", color: "#ffd54f" } });

test("noteIcons: 적용된 영역에 걸친 메모만 redacted, 영역이 없으면 그대로(기존 모양)", () => {
  const items = [item("a", 90, 310), item("b", 500, 500)];
  assert.deepEqual(noteIcons(items, "", null, null).map((n) => n.redacted), [undefined, undefined]);
  const icons = noteIcons(items, "", null, { key: "note-new", at: { x: 150, y: 150 }, color: "#ffd54f" }, [[100, 100, 300, 300]], 0);
  assert.deepEqual(icons.map((n) => [n.key, n.redacted === true]), [["a", true], ["b", false], ["note-new", true]]);
});
