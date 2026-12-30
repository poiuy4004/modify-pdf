// 과제 14 의 단축키: 실행 취소·다시 실행·내려받기
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchShortcut, shortcutDecision, shortcutHint, swallowsInDialog, worksInTextEntry, type KeyLike } from "./shortcuts.ts";

function key(k: string, code: string, mods: Partial<KeyLike> = {}): KeyLike {
  return { key: k, code, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods };
}
const ctrl = { ctrlKey: true };
const cmd = { metaKey: true };

test("실행 취소: ⌘Z / Ctrl+Z (한글 입력 중에는 물리 키)", () => {
  assert.equal(matchShortcut(key("z", "KeyZ", cmd), "mac"), "undo");
  assert.equal(matchShortcut(key("z", "KeyZ", ctrl), "other"), "undo");
  assert.equal(matchShortcut(key("ㅋ", "KeyZ", ctrl), "other"), "undo");
});

test("다시 실행: ⇧⌘Z / Ctrl+Shift+Z / Ctrl+Y(mac 의 ⌘Y 는 아님)", () => {
  assert.equal(matchShortcut(key("Z", "KeyZ", { ...cmd, shiftKey: true }), "mac"), "redo");
  assert.equal(matchShortcut(key("z", "KeyZ", { ...cmd, shiftKey: true }), "mac"), "redo");
  assert.equal(matchShortcut(key("Z", "KeyZ", { ...ctrl, shiftKey: true }), "other"), "redo");
  assert.equal(matchShortcut(key("y", "KeyY", ctrl), "other"), "redo");
  assert.equal(matchShortcut(key("y", "KeyY", cmd), "mac"), null);
});

test("내려받기: Ctrl/⌘+S. Shift 가 섞이면(다른 이름으로 저장 관례) 아니다", () => {
  assert.equal(matchShortcut(key("s", "KeyS", cmd), "mac"), "download");
  assert.equal(matchShortcut(key("s", "KeyS", ctrl), "other"), "download");
  assert.equal(matchShortcut(key("ㄴ", "KeyS", ctrl), "other"), "download");
  assert.equal(matchShortcut(key("S", "KeyS", { ...ctrl, shiftKey: true }), "other"), null);
});

test("입력란: 실행 취소·다시 실행은 입력란(브라우저 기본)에 맡기고, 내려받기는 입력란에서도 가로챈다", () => {
  assert.equal(worksInTextEntry("undo"), false);
  assert.equal(worksInTextEntry("redo"), false);
  assert.equal(worksInTextEntry("download"), true);
});

test("대화상자가 열려 있으면 내려받기 키는 삼킨다(브라우저의 페이지 저장도, 내려받기도 하지 않는다)", () => {
  assert.equal(swallowsInDialog("download"), true);
  assert.equal(swallowsInDialog("undo"), false);
  assert.equal(swallowsInDialog("find"), false);
});

test("버튼 제목 표기", () => {
  assert.equal(shortcutHint("undo", "mac"), "⌘Z");
  assert.equal(shortcutHint("redo", "mac"), "⇧⌘Z");
  assert.equal(shortcutHint("undo", "other"), "Ctrl+Z");
  assert.equal(shortcutHint("redo", "other"), "Shift+Ctrl+Z");
  assert.equal(shortcutHint("download", "other"), "Ctrl+S");
});

// ---- 수정 1차: 다른 파일 열기 ----

const ev = (k: KeyLike) => ({ ...k, defaultPrevented: false, isComposing: false });
const noCtx = { dialogOpen: false, inTextEntry: false };

test("파일 열기: Ctrl/⌘+O(한글 입력 중에는 물리 키). Shift·Alt 가 섞이면 아니다", () => {
  assert.equal(matchShortcut(key("o", "KeyO", cmd), "mac"), "open");
  assert.equal(matchShortcut(key("o", "KeyO", ctrl), "other"), "open");
  assert.equal(matchShortcut(key("ㅐ", "KeyO", ctrl), "other"), "open");
  assert.equal(matchShortcut(key("O", "KeyO", { ...ctrl, shiftKey: true }), "other"), null);
  assert.equal(matchShortcut(key("o", "KeyO", { ...ctrl, altKey: true }), "other"), null);
  assert.equal(shortcutHint("open", "mac"), "⌘O");
  assert.equal(shortcutHint("open", "other"), "Ctrl+O");
});

test("파일 열기: 입력란 안에서도 가로채고, 대화상자가 열려 있으면 삼킨다(브라우저의 파일 열기로 앱을 떠나지 않게)", () => {
  assert.equal(worksInTextEntry("open"), true);
  assert.equal(swallowsInDialog("open"), true);
  const o = ev(key("o", "KeyO", cmd));
  assert.deepEqual(shortcutDecision(o, "mac", { dialogOpen: false, inTextEntry: true }), { run: "open", prevent: true });
  assert.deepEqual(shortcutDecision(o, "mac", { dialogOpen: true, inTextEntry: false }), { run: null, prevent: true });
});

test("only: 듣는 쪽이 맡은 동작만 판단한다(첫 화면의 파일 열기 / 편집 화면의 나머지)", () => {
  const o = ev(key("o", "KeyO", cmd));
  const z = ev(key("=", "Equal", cmd));
  assert.deepEqual(shortcutDecision(o, "mac", { ...noCtx, only: ["open"] }), { run: "open", prevent: true });
  assert.equal(shortcutDecision(z, "mac", { ...noCtx, only: ["open"] }), null); // 첫 화면에서 브라우저 확대는 그대로
  assert.equal(shortcutDecision(o, "mac", { ...noCtx, except: ["open"] }), null);
  assert.deepEqual(shortcutDecision(z, "mac", { ...noCtx, except: ["open"] }), { run: "zoom-in", prevent: true });
  // 대화상자가 열려 있을 때 삼키는 것도 맡은 동작만
  assert.equal(shortcutDecision(o, "mac", { dialogOpen: true, inTextEntry: false, except: ["open"] }), null);
});
