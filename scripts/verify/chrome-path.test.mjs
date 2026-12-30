import { test } from "node:test";
import assert from "node:assert/strict";
import { findChrome } from "./chrome-path.mjs";

const has = (...paths) => (p) => paths.includes(p);

test("findChrome: CHROME_BIN 이 있으면 그것을 먼저 쓴다", () => {
  assert.deepEqual(findChrome({ env: { CHROME_BIN: "/opt/c/chrome" }, platform: "darwin", exists: has("/opt/c/chrome") }), { path: "/opt/c/chrome" });
});

test("findChrome: CHROME_BIN 이 가리키는 파일이 없으면 다른 곳을 찾지 않고 안내한다", () => {
  const r = findChrome({ env: { CHROME_BIN: "/nope" }, platform: "darwin", exists: has("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome") });
  assert.equal(r.path, undefined);
  assert.match(r.error, /CHROME_BIN.*\/nope/);
});

test("findChrome: 운영체제마다 흔한 경로를 차례로 찾는다", () => {
  assert.deepEqual(findChrome({ env: {}, platform: "darwin", exists: has("/Applications/Chromium.app/Contents/MacOS/Chromium") }), { path: "/Applications/Chromium.app/Contents/MacOS/Chromium" });
  assert.deepEqual(findChrome({ env: {}, platform: "linux", exists: has("/usr/bin/chromium", "/usr/bin/google-chrome") }), { path: "/usr/bin/google-chrome" });
  const win = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
  assert.deepEqual(findChrome({ env: { PROGRAMFILES: "C:\\Program Files" }, platform: "win32", exists: has(win) }), { path: win });
});

test("findChrome: 못 찾으면 찾아본 경로와 CHROME_BIN 안내", () => {
  const r = findChrome({ env: {}, platform: "linux", exists: () => false });
  assert.equal(r.path, undefined);
  assert.match(r.error, /CHROME_BIN/);
  assert.match(r.error, /\/usr\/bin\/google-chrome/);
});
