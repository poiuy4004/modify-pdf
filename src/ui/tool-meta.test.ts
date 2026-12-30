import { test } from "node:test";
import assert from "node:assert/strict";
import { matchShortcut, shortcutDecision, type KeyEventLike } from "../app/shortcuts.ts";
import { EMPTY_OBJECT_SELECTION, type ToolId } from "../app/app-store.ts";
import { OBJECT_INSERTING_REASON, OBJECT_VIEW_ONLY_REASON } from "../app/object-text.ts";
import { SELECTION_CLEARED_TEXT, TOOLS, closeProperties, escapeEffect, routeBracket, runEscape, toolAnnounceText, toolBlockReason, toolKeyApplies } from "./tool-meta.ts";

test("TOOLS: 14개, 순서와 이름 그대로(5단계 B1 과제 11a — 맨 끝 가리기)", () => {
  assert.deepEqual(
    TOOLS.map((t) => t.label),
    ["선택", "텍스트", "이미지", "서명", "사각형", "타원", "선", "화살표", "그리기", "형광펜", "밑줄", "취소선", "메모", "가리기"],
  );
  assert.deepEqual(
    TOOLS.map((t) => t.id),
    ["select", "text", "image", "signature", "rect", "ellipse", "line", "arrow", "draw", "highlight", "underline", "strike", "note", "redact"],
  );
  assert.ok(Object.isFrozen(TOOLS));
});

test("toolBlockReason: 보기 전용이 먼저, 그다음 끼워 넣는 중, 아니면 null", () => {
  assert.equal(toolBlockReason(true, false), "보기 전용 문서라 내용을 넣거나 고칠 수 없습니다");
  assert.equal(toolBlockReason(true, false), OBJECT_VIEW_ONLY_REASON);
  assert.equal(toolBlockReason(true, true), OBJECT_VIEW_ONLY_REASON);
  assert.equal(toolBlockReason(false, true), OBJECT_INSERTING_REASON);
  assert.equal(toolBlockReason(false, false), null);
});

test("routeBracket: 개체를 골랐고 포커스가 문서 영역 또는 열린 속성 패널 안일 때만 개체 순서(덧붙임 A10)", () => {
  assert.equal(routeBracket("rotate-left", true, "doc-pane"), "object-backward");
  assert.equal(routeBracket("rotate-right", true, "doc-pane"), "object-forward");
  assert.equal(routeBracket("rotate-left", true, "panel"), "object-backward");
  assert.equal(routeBracket("rotate-right", true, "panel"), "object-forward");
  assert.equal(routeBracket("rotate-left", true, "other"), "page-rotate");
  assert.equal(routeBracket("rotate-right", true, "other"), "page-rotate");
  for (const scope of ["doc-pane", "panel", "other"] as const) {
    assert.equal(routeBracket("rotate-left", false, scope), "page-rotate");
    assert.equal(routeBracket("rotate-right", false, scope), "page-rotate");
  }
});

test("escapeEffect: 도구가 켜져 있으면 선택 도구로, 선택 도구면 개체 선택 해제, 둘 다 아니면 null", () => {
  assert.equal(escapeEffect("rect", 0), "tool-select");
  assert.equal(escapeEffect("rect", 2), "tool-select");
  assert.equal(escapeEffect("select", 1), "clear-selection");
  assert.equal(escapeEffect("select", 0), null);
});

test("runEscape: 효과대로 ObjectEdit 를 부르고 처리했는지 돌려준다", () => {
  const calls: string[] = [];
  const objects = {
    setTool: (t: ToolId) => void calls.push(`tool:${t}`),
    select: (p: string | null, ids: readonly string[]) => void calls.push(`select:${p}:${ids.length}`),
  };
  assert.equal(runEscape("draw", EMPTY_OBJECT_SELECTION, objects), true);
  assert.equal(runEscape("select", { page: "p1", ids: ["obj-1"] }, objects), true);
  assert.equal(runEscape("select", EMPTY_OBJECT_SELECTION, objects), false);
  assert.deepEqual(calls, ["tool:select", "select:null:0"]);
});

test("closeProperties: 고른 것을 풀고 선택 도구로. 풀었으면 참 / 낭독 문구", () => {
  const calls: string[] = [];
  const objects = {
    setTool: (t: ToolId) => void calls.push(`tool:${t}`),
    select: (p: string | null, ids: readonly string[]) => void calls.push(`select:${p}:${ids.length}`),
  };
  assert.equal(closeProperties("rect", { page: "p1", ids: ["obj-1"] }, objects), true);
  assert.equal(closeProperties("note", EMPTY_OBJECT_SELECTION, objects), false);
  assert.equal(closeProperties("select", EMPTY_OBJECT_SELECTION, objects), false);
  assert.deepEqual(calls, ["select:null:0", "tool:select", "tool:select"]);
  assert.equal(toolAnnounceText("select"), "선택 도구");
  assert.equal(toolAnnounceText("highlight"), "형광펜 도구");
  assert.equal(SELECTION_CLEARED_TEXT, "선택을 해제했습니다");
});

const esc = (over: Partial<Parameters<typeof toolKeyApplies>[0]> = {}) => ({
  key: "Escape", isComposing: false, keyCode: 27, defaultPrevented: false, ...over,
});
const ctx = (over: Partial<Parameters<typeof toolKeyApplies>[1]> = {}) => ({ dialogOpen: false, inTextEntry: false, inScope: true, ...over });

test("toolKeyApplies: 글 입력 중·창이 열림·IME 조합 중(isComposing, keyCode 229)·이미 막힘·범위 밖이면 먹지 않는다", () => {
  assert.equal(toolKeyApplies(esc(), ctx()), true);
  assert.equal(toolKeyApplies(esc({ isComposing: true }), ctx()), false);
  assert.equal(toolKeyApplies(esc({ keyCode: 229 }), ctx()), false);
  assert.equal(toolKeyApplies(esc({ key: "Process" }), ctx()), false);
  assert.equal(toolKeyApplies(esc({ defaultPrevented: true }), ctx()), false);
  assert.equal(toolKeyApplies(esc(), ctx({ inTextEntry: true })), false);
  assert.equal(toolKeyApplies(esc(), ctx({ dialogOpen: true })), false);
  assert.equal(toolKeyApplies(esc(), ctx({ inScope: false })), false);
});

// ── 2단계 쪽 단축키와의 충돌 표(⌘/Ctrl+[ ]): 창 전체 표는 그대로 rotate 를 내고, 듣는 쪽이 routeBracket 으로 가른다 ──
const key = (over: Partial<KeyEventLike>): KeyEventLike => ({
  key: "", code: "", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, defaultPrevented: false, isComposing: false, ...over,
});

test("충돌 표: ⌘[ ⌘] 는 표에서 여전히 쪽 회전 동작이고(한글 자판의 code 판별 포함), 가르기는 듣는 쪽이 한다", () => {
  assert.equal(matchShortcut(key({ key: "[", code: "BracketLeft", metaKey: true }), "mac"), "rotate-left");
  assert.equal(matchShortcut(key({ key: "]", code: "BracketRight", ctrlKey: true }), "other"), "rotate-right");
  // 한글 자판에서도 [ ] 는 글자로 온다. 입력기 처리 중(Process)이면 code 로 잡는다
  assert.equal(matchShortcut(key({ key: "Process", code: "BracketRight", metaKey: true }), "mac"), "rotate-right");
  // 입력란 안: 돌리지도 개체 순서를 바꾸지도 않고 브라우저 뒤로 가기만 막는다
  assert.deepEqual(shortcutDecision(key({ key: "[", code: "BracketLeft", metaKey: true }), "mac", { dialogOpen: false, inTextEntry: true }), { run: null, prevent: true });
  // 창이 열림: 막기만
  assert.deepEqual(shortcutDecision(key({ key: "]", code: "BracketRight", metaKey: true }), "mac", { dialogOpen: true, inTextEntry: false }), { run: null, prevent: true });
  // IME 조합 중: 손대지 않는다
  assert.equal(shortcutDecision(key({ key: "]", code: "BracketRight", metaKey: true, isComposing: true }), "mac", { dialogOpen: false, inTextEntry: false }), null);
  // Shift 가 섞이면(⇧⌘] — 브라우저 탭 이동) 표에 없다
  assert.equal(matchShortcut(key({ key: "}", code: "BracketRight", metaKey: true, shiftKey: true }), "mac"), null);
});
