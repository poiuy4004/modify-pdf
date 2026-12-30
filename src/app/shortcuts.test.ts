import { test } from "node:test";
import assert from "node:assert/strict";
import { detectPlatform, matchShortcut, pasteHint, platformFromNavigator, SHORTCUTS, shortcutDecision, shortcutHint, worksInTextEntry, type KeyLike, type ShortcutDef } from "./shortcuts.ts";

function key(k: string, code: string, mods: Partial<KeyLike> = {}): KeyLike {
  return { key: k, code, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods };
}
const ctrl = { ctrlKey: true };
const cmd = { metaKey: true };

test("확대: Ctrl + = / + (Shift+= 자판) / 숫자패드 +", () => {
  assert.equal(matchShortcut(key("=", "Equal", ctrl), "other"), "zoom-in");
  assert.equal(matchShortcut(key("+", "Equal", { ...ctrl, shiftKey: true }), "other"), "zoom-in");
  assert.equal(matchShortcut(key("+", "NumpadAdd", ctrl), "other"), "zoom-in");
});

test("축소·100%: Ctrl + - / 숫자패드 − / 0 / 숫자패드 0", () => {
  assert.equal(matchShortcut(key("-", "Minus", ctrl), "other"), "zoom-out");
  assert.equal(matchShortcut(key("-", "NumpadSubtract", ctrl), "other"), "zoom-out");
  assert.equal(matchShortcut(key("0", "Digit0", ctrl), "other"), "zoom-reset");
  assert.equal(matchShortcut(key("0", "Numpad0", ctrl), "other"), "zoom-reset");
});

test("수정 키: mac 은 ⌘ 만, 그 밖은 Ctrl 만. Alt 가 섞이면 아니다", () => {
  assert.equal(matchShortcut(key("=", "Equal", cmd), "mac"), "zoom-in");
  assert.equal(matchShortcut(key("=", "Equal", ctrl), "mac"), null);
  assert.equal(matchShortcut(key("=", "Equal", cmd), "other"), null);
  assert.equal(matchShortcut(key("=", "Equal", { ...ctrl, metaKey: true }), "other"), null);
  assert.equal(matchShortcut(key("=", "Equal", { ...ctrl, altKey: true }), "other"), null);
  assert.equal(matchShortcut(key("=", "Equal"), "other"), null);
});

test("한글 입력기: key 가 Process·한글이면 code 로 잡는다", () => {
  assert.equal(matchShortcut(key("Process", "Equal", ctrl), "other"), "zoom-in");
  assert.equal(matchShortcut(key("Process", "Minus", cmd), "mac"), "zoom-out");
  assert.equal(matchShortcut(key("Unidentified", "Digit0", ctrl), "other"), "zoom-reset");
  assert.equal(matchShortcut(key("ㅇ", "KeyD", ctrl), "other"), null);
});

test("다른 자판: key 가 글자로 오면 key 가 이긴다(code 자리가 = 라도 key 가 다르면 아니다)", () => {
  assert.equal(matchShortcut(key("´", "Equal", ctrl), "other"), null);
  assert.equal(matchShortcut(key("+", "BracketRight", ctrl), "other"), "zoom-in");
});

test("Shift+0 ( ')' ) 은 100% 가 아니다", () => {
  assert.equal(matchShortcut(key(")", "Digit0", { ...ctrl, shiftKey: true }), "other"), null);
});

test("단축키 표기와 플랫폼 판별", () => {
  assert.equal(shortcutHint("zoom-in", "mac"), "⌘+");
  assert.equal(shortcutHint("zoom-out", "other"), "Ctrl+−");
  assert.equal(shortcutHint("zoom-reset", "other"), "Ctrl+0");
  assert.equal(detectPlatform("MacIntel"), "mac");
  assert.equal(detectPlatform("macOS"), "mac");
  assert.equal(detectPlatform("Win32"), "other");
  assert.equal(detectPlatform("Linux x86_64"), "other");
});

test("한글 입력기·Dead 키: key 가 쓸 수 없으면 code 로(한글 자모, Dead)", () => {
  assert.equal(matchShortcut(key("ㅎ", "Equal", ctrl), "other"), "zoom-in");
  assert.equal(matchShortcut(key("Dead", "Equal", ctrl), "other"), "zoom-in");
});

test("code 로 판별할 때도 Shift 규칙: Shift+0 자리는 100% 가 아니다", () => {
  assert.equal(matchShortcut(key("Process", "Digit0", { ...ctrl, shiftKey: true }), "other"), null);
});

test("mac 에서 ⌘ 와 Ctrl 을 함께 누르면 아니다", () => {
  assert.equal(matchShortcut(key("=", "Equal", { metaKey: true, ctrlKey: true }), "mac"), null);
});

test("표의 줄은 플랫폼을 가릴 수 있다(예: 다시 실행 — Windows 의 Ctrl+Y)", () => {
  const table: ShortcutDef[] = [{ action: "zoom-reset", keys: ["y", "Y"], codes: ["KeyY"], shift: false, hint: "Y", platform: "other" }];
  assert.equal(matchShortcut(key("y", "KeyY", ctrl), "other", table), "zoom-reset");
  assert.equal(matchShortcut(key("y", "KeyY", cmd), "mac", table), null);
  assert.equal(shortcutHint("zoom-reset", "mac", table), "");
  assert.equal(shortcutHint("zoom-reset", "other", table), "Ctrl+Y");
});

test("platformFromNavigator: userAgentData.platform → platform → userAgent 순서", () => {
  assert.equal(platformFromNavigator({ userAgentData: { platform: "macOS" }, platform: "Win32" }), "mac");
  assert.equal(platformFromNavigator({ userAgentData: { platform: "Windows" }, platform: "MacIntel" }), "other");
  assert.equal(platformFromNavigator({ userAgentData: { platform: "" }, platform: "MacIntel" }), "mac");
  assert.equal(platformFromNavigator({ platform: "MacIntel" }), "mac");
  assert.equal(platformFromNavigator({ platform: "", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" }), "mac");
  assert.equal(platformFromNavigator({ platform: "", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" }), "other");
  assert.equal(platformFromNavigator({}), "other");
});

test("찾기: Ctrl/⌘+F, 다음 Ctrl/⌘+G, 이전 Shift+Ctrl/⌘+G (한글 입력기면 물리 키)", () => {
  assert.equal(matchShortcut(key("f", "KeyF", ctrl), "other"), "find");
  assert.equal(matchShortcut(key("F", "KeyF", cmd), "mac"), "find");
  assert.equal(matchShortcut(key("ㄹ", "KeyF", ctrl), "other"), "find");
  assert.equal(matchShortcut(key("F", "KeyF", { ...ctrl, shiftKey: true }), "other"), null);
  assert.equal(matchShortcut(key("g", "KeyG", ctrl), "other"), "find-next");
  assert.equal(matchShortcut(key("G", "KeyG", { ...cmd, shiftKey: true }), "mac"), "find-prev");
  assert.equal(matchShortcut(key("Process", "KeyG", { ...ctrl, shiftKey: true }), "other"), "find-prev");
});

test("입력란 안에서도 쓰는 단축키는 찾기 셋뿐(확대·축소는 입력란에 맡긴다)", () => {
  assert.equal(worksInTextEntry("find"), true);
  assert.equal(worksInTextEntry("find-next"), true);
  assert.equal(worksInTextEntry("find-prev"), true);
  assert.equal(worksInTextEntry("zoom-in"), false);
  assert.equal(worksInTextEntry("zoom-reset"), false);
});

test("찾기 단축키 표기", () => {
  assert.equal(shortcutHint("find", "mac"), "⌘F");
  assert.equal(shortcutHint("find-next", "other"), "Ctrl+G");
  assert.equal(shortcutHint("find-prev", "other"), "Shift+Ctrl+G");
  assert.equal(shortcutHint("find-prev", "mac"), "⇧⌘G");
});

test("F3 / Shift+F3: 다음·이전(Windows 관례, 수정 키 없이). Ctrl·⌘·Alt 가 섞이면 아니다", () => {
  for (const p of ["other", "mac"] as const) {
    assert.equal(matchShortcut(key("F3", "F3"), p), "find-next");
    assert.equal(matchShortcut(key("F3", "F3", { shiftKey: true }), p), "find-prev");
    assert.equal(matchShortcut(key("F3", "F3", ctrl), p), null);
    assert.equal(matchShortcut(key("F3", "F3", cmd), p), null);
    assert.equal(matchShortcut(key("F3", "F3", { altKey: true }), p), null);
  }
  // 수정 키 없는 글자는 단축키가 아니다
  assert.equal(matchShortcut(key("g", "KeyG"), "other"), null);
  // 표기는 첫 줄(Ctrl/⌘+G)
  assert.equal(shortcutHint("find-next", "other"), "Ctrl+G");
});

test("shortcutDecision: 언제 가로채고 언제 맡기는가(useShortcuts 가 그대로 따른다)", () => {
  const plain = { dialogOpen: false, inTextEntry: false };
  const ev = (k: KeyLike, extra: { defaultPrevented?: boolean; isComposing?: boolean } = {}) => ({ ...k, defaultPrevented: false, isComposing: false, ...extra });
  assert.deepEqual(shortcutDecision(ev(key("=", "Equal", ctrl)), "other", plain), { run: "zoom-in", prevent: true });
  assert.equal(shortcutDecision(ev(key("x", "KeyX", ctrl)), "other", plain), null);
  assert.equal(shortcutDecision(ev(key("=", "Equal", ctrl), { defaultPrevented: true }), "other", plain), null);
  assert.equal(shortcutDecision(ev(key("=", "Equal", ctrl), { isComposing: true }), "other", plain), null);
  // 입력란: 찾기 줄만 가로챈다
  const entry = { dialogOpen: false, inTextEntry: true };
  assert.equal(shortcutDecision(ev(key("=", "Equal", ctrl)), "other", entry), null);
  assert.deepEqual(shortcutDecision(ev(key("g", "KeyG", ctrl)), "other", entry), { run: "find-next", prevent: true });
  assert.deepEqual(shortcutDecision(ev(key("F3", "F3")), "other", entry), { run: "find-next", prevent: true });
  // 대화상자: 동작하지 않는다. 내려받기(Ctrl+S)만 기본 동작을 막는다
  const dialog = { dialogOpen: true, inTextEntry: false };
  assert.equal(shortcutDecision(ev(key("f", "KeyF", ctrl)), "other", dialog), null);
  assert.deepEqual(shortcutDecision(ev(key("s", "KeyS", ctrl)), "other", dialog), { run: null, prevent: true });
});

test("pasteHint: 플랫폼에 맞는 표기 하나만(최종 검토 F8)", () => {
  assert.equal(pasteHint("mac"), "⌘V");
  assert.equal(pasteHint("other"), "Ctrl+V");
});

test("회전: Ctrl/⌘+[ = 왼쪽, Ctrl/⌘+] = 오른쪽. Shift·Alt 가 섞이면 아니다", () => {
  assert.equal(matchShortcut(key("[", "BracketLeft", ctrl), "other"), "rotate-left");
  assert.equal(matchShortcut(key("[", "BracketLeft", cmd), "mac"), "rotate-left");
  assert.equal(matchShortcut(key("]", "BracketRight", ctrl), "other"), "rotate-right");
  assert.equal(matchShortcut(key("]", "BracketRight", cmd), "mac"), "rotate-right");
  assert.equal(matchShortcut(key("[", "BracketLeft", { ...ctrl, shiftKey: true }), "other"), null);
  assert.equal(matchShortcut(key("{", "BracketLeft", { ...cmd, shiftKey: true }), "mac"), null);
  assert.equal(matchShortcut(key("]", "BracketRight", { ...ctrl, altKey: true }), "other"), null);
  assert.equal(matchShortcut(key("[", "BracketLeft", ctrl), "mac"), null, "mac 의 Ctrl 은 아니다");
  assert.equal(matchShortcut(key("[", "BracketLeft"), "other"), null, "수정 키 없이는 아니다");
  assert.equal(matchShortcut(key("Process", "BracketRight", ctrl), "other"), "rotate-right", "입력기 처리 중이면 물리 키");
});

test("회전: 입력란 안에서는 동작하지 않고(브라우저의 뒤로 가기도 막는다), 대화상자가 열려 있으면 동작하지 않는다", () => {
  assert.equal(worksInTextEntry("rotate-left"), false);
  assert.equal(worksInTextEntry("rotate-right"), false);
  const ev = { ...key("]", "BracketRight", cmd), defaultPrevented: false, isComposing: false };
  assert.deepEqual(shortcutDecision(ev, "mac", { dialogOpen: false, inTextEntry: false }), { run: "rotate-right", prevent: true });
  assert.deepEqual(shortcutDecision(ev, "mac", { dialogOpen: false, inTextEntry: true }), { run: null, prevent: true });
  assert.deepEqual(shortcutDecision(ev, "mac", { dialogOpen: true, inTextEntry: false }), { run: null, prevent: true });
});

test("회전 단축키 표기", () => {
  assert.equal(shortcutHint("rotate-left", "mac"), "⌘[");
  assert.equal(shortcutHint("rotate-right", "other"), "Ctrl+]");
});

test("F2: 글 고치기(수정 키 없이). Shift·Ctrl·⌘·Alt 가 섞이면 아니다", () => {
  for (const p of ["other", "mac"] as const) {
    assert.equal(matchShortcut(key("F2", "F2"), p), "line-edit");
    assert.equal(matchShortcut(key("F2", "F2", { shiftKey: true }), p), null);
    assert.equal(matchShortcut(key("F2", "F2", ctrl), p), null);
    assert.equal(matchShortcut(key("F2", "F2", cmd), p), null);
    assert.equal(matchShortcut(key("F2", "F2", { altKey: true }), p), null);
  }
});

test("F2 는 글 입력 중에는 풀리지 않는다(입력란에 맡긴다 — 줄 층 단추의 F2 는 줄 층이 맡는다)", () => {
  const ev = (k: KeyLike) => ({ ...k, defaultPrevented: false, isComposing: false });
  assert.equal(worksInTextEntry("line-edit"), false);
  assert.deepEqual(shortcutDecision(ev(key("F2", "F2")), "other", { dialogOpen: false, inTextEntry: false }), { run: "line-edit", prevent: true });
  assert.equal(shortcutDecision(ev(key("F2", "F2")), "other", { dialogOpen: false, inTextEntry: true }), null);
  assert.equal(shortcutDecision(ev(key("F2", "F2")), "other", { dialogOpen: true, inTextEntry: false }), null);
  // 줄 층이 이미 막은 F2 는 다시 풀지 않는다
  assert.equal(shortcutDecision({ ...ev(key("F2", "F2")), defaultPrevented: true }, "other", { dialogOpen: false, inTextEntry: false }), null);
});

test("수정 키 없는 기능 키의 표기는 키 이름 그대로(F2 — Ctrl+F2 가 아니다)", () => {
  assert.equal(shortcutHint("line-edit", "other"), "F2");
  assert.equal(shortcutHint("line-edit", "mac"), "F2");
});

// 4단계 B 과제 11(계획 D19·사전 검토 I8): 바꾸기 단축키 — mac 이 아닌 곳 Ctrl+H, mac ⌥⌘F(⌘H 는 macOS 의 가리기)
test("바꾸기: 다른 플랫폼 Ctrl+H, mac ⌥⌘F(key 가 ƒ 여도·f 여도·한글이어도). mac ⌘F 는 찾기 그대로, mac ⌘H 는 아무것도 아니다", () => {
  assert.equal(matchShortcut(key("h", "KeyH", ctrl), "other"), "replace");
  assert.equal(matchShortcut(key("ㅗ", "KeyH", ctrl), "other"), "replace");
  assert.equal(matchShortcut(key("ƒ", "KeyF", { ...cmd, altKey: true }), "mac"), "replace");
  assert.equal(matchShortcut(key("f", "KeyF", { ...cmd, altKey: true }), "mac"), "replace");
  assert.equal(matchShortcut(key("ㄹ", "KeyF", { ...cmd, altKey: true }), "mac"), "replace");
  assert.equal(matchShortcut(key("f", "KeyF", cmd), "mac"), "find");
  assert.equal(matchShortcut(key("h", "KeyH", cmd), "mac"), null);
  // 플랫폼이 아닌 쪽의 조합은 아무것도 아니다
  assert.equal(matchShortcut(key("h", "KeyH", ctrl), "mac"), null);
  assert.equal(matchShortcut(key("f", "KeyF", { ...ctrl, altKey: true }), "other"), null);
  // ⌥ 줄에 Shift 가 섞이면 아니다
  assert.equal(matchShortcut(key("Ï", "KeyF", { ...cmd, altKey: true, shiftKey: true }), "mac"), null);
});

test("Ctrl+Alt+F(다른 플랫폼)는 찾기가 아니다", () => {
  assert.equal(matchShortcut(key("f", "KeyF", { ...ctrl, altKey: true }), "other"), null);
});

test("회귀(I8): alt 가 없는 줄은 모두 같은 키에 Alt 를 더하면 맞지 않는다", () => {
  for (const def of SHORTCUTS.filter((d) => d.alt !== true)) {
    const platforms = def.platform === undefined ? (["mac", "other"] as const) : [def.platform];
    for (const p of platforms) {
      const mods = def.bare === true ? {} : p === "mac" ? cmd : ctrl;
      const shiftKey = def.shift === true;
      for (const k of def.keys) {
        const plain = key(k, def.codes[0] ?? "", { ...mods, shiftKey });
        assert.equal(matchShortcut(plain, p), def.action, `${def.action} ${k} ${p}`);
        assert.notEqual(matchShortcut({ ...plain, altKey: true }, p), def.action, `${def.action} ${k} ${p} +Alt`);
      }
    }
  }
});

test("바꾸기 표기와 입력란 안 동작: mac ⌥⌘F, 다른 플랫폼 Ctrl+H", () => {
  assert.equal(shortcutHint("replace", "mac"), "⌥⌘F");
  assert.equal(shortcutHint("replace", "other"), "Ctrl+H");
  assert.equal(worksInTextEntry("replace"), true);
  const ev = (k: KeyLike) => ({ ...k, defaultPrevented: false, isComposing: false });
  assert.deepEqual(shortcutDecision(ev(key("h", "KeyH", ctrl)), "other", { dialogOpen: false, inTextEntry: true }), { run: "replace", prevent: true });
  // 한글 조합 중에는 가로채지 않는다
  assert.equal(shortcutDecision({ ...ev(key("h", "KeyH", ctrl)), isComposing: true }, "other", { dialogOpen: false, inTextEntry: true }), null);
  assert.equal(shortcutDecision(ev(key("h", "KeyH", ctrl)), "other", { dialogOpen: true, inTextEntry: false }), null);
});

test("⌥ 줄: 다른 자판에서 ⌥ 가 만든 ASCII 밖 글자(Í·Ï 등 — keys 에 없음)도 물리 키로 맞춘다(과제 11 수정 1)", () => {
  assert.equal(matchShortcut(key("Í", "KeyF", { ...cmd, altKey: true }), "mac"), "replace");
  assert.equal(matchShortcut(key("Ï", "KeyF", { ...cmd, altKey: true }), "mac"), "replace");
  // ASCII 글자로 오면 key 가 이긴다(Dvorak 등 — 물리 키가 F 여도 key 가 다르면 아니다)
  assert.equal(matchShortcut(key("u", "KeyF", { ...cmd, altKey: true }), "mac"), null);
});

// ---- 4단계 C 최종 수정 1(관찰 b): 글 실행 취소를 가진 자리(inTextUndo)가 아니면 실행 취소·다시 실행은 앱이 맡는다 ----
test("shortcutDecision: 체크박스처럼 글 실행 취소가 없는 입력란에서는 ⌘Z·⇧⌘Z·Ctrl+Y 를 앱이 맡고, 나머지 판단은 그대로", () => {
  const ev = (k: KeyLike) => ({ ...k, defaultPrevented: false, isComposing: false });
  const box = { dialogOpen: false, inTextEntry: true, inTextUndo: false };
  assert.deepEqual(shortcutDecision(ev(key("z", "KeyZ", cmd)), "mac", box), { run: "undo", prevent: true });
  assert.deepEqual(shortcutDecision(ev(key("z", "KeyZ", { ...cmd, shiftKey: true })), "mac", box), { run: "redo", prevent: true });
  assert.deepEqual(shortcutDecision(ev(key("y", "KeyY", ctrl)), "other", box), { run: "redo", prevent: true });
  // 다른 단축키는 여전히 입력란 판단(inTextEntry)을 따른다
  assert.equal(shortcutDecision(ev(key("=", "Equal", cmd)), "mac", box), null);
  assert.deepEqual(shortcutDecision(ev(key("[", "BracketLeft", cmd)), "mac", box), { run: null, prevent: true });
  // 글을 받는 입력란은 지금처럼 브라우저(입력란)의 실행 취소에 맡긴다
  const text = { dialogOpen: false, inTextEntry: true, inTextUndo: true };
  assert.equal(shortcutDecision(ev(key("z", "KeyZ", cmd)), "mac", text), null);
  assert.equal(shortcutDecision(ev(key("z", "KeyZ", { ...cmd, shiftKey: true })), "mac", text), null);
  // 대화상자가 열려 있으면 그쪽 일이다(지금 그대로)
  assert.equal(shortcutDecision(ev(key("z", "KeyZ", cmd)), "mac", { ...box, dialogOpen: true }), null);
  // inTextUndo 를 주지 않으면 inTextEntry 를 따른다(지금까지의 판단)
  assert.equal(shortcutDecision(ev(key("z", "KeyZ", cmd)), "mac", { dialogOpen: false, inTextEntry: true }), null);
});
