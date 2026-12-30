// 과제 15: 보유 글꼴 목록(font-manifest.ts)이 docs/fonts.md 의 표·public/fonts/ 의 실제 파일과 같은가.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { FONT_KEYS } from "../core/objects.ts";
import { FONT_CACHE_NAME, FONT_FILES } from "./font-manifest.ts";

const root = new URL("../../", import.meta.url);

/** docs/fonts.md 「목록」 표의 열쇠 → { 파일 이름, 바이트, sha256 } */
function docTable(): Map<string, { file: string; bytes: number; sha256: string }> {
  const md = readFileSync(new URL("docs/fonts.md", root), "utf8");
  const out = new Map<string, { file: string; bytes: number; sha256: string }>();
  for (const line of md.split("\n")) {
    if (!line.startsWith("| `")) continue;
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    if (cells.length !== 8) continue;
    const unquote = (s: string) => s.replace(/^`|`$/g, "");
    out.set(unquote(cells[0]!), { file: unquote(cells[1]!), bytes: Number(cells[6]!.replace(/,/g, "")), sha256: unquote(cells[7]!) });
  }
  return out;
}

test("FONT_FILES 다섯은 docs/fonts.md 표의 파일 이름·바이트·sha256 과 같다", () => {
  const table = docTable();
  assert.equal(table.size, 5);
  assert.deepEqual(Object.keys(FONT_FILES).sort(), [...FONT_KEYS].sort());
  for (const key of FONT_KEYS) {
    const f = FONT_FILES[key];
    const row = table.get(key);
    assert.ok(row !== undefined, key);
    assert.equal(f.key, key);
    assert.equal(f.path, `/fonts/${row.file}`);
    assert.equal(f.bytes, row.bytes);
    assert.equal(f.sha256, row.sha256);
    assert.equal(f.subset, true); // 덧붙임 A1 S2 — 다섯 모두 부분 글꼴로만
    // 파일 이름의 해시 앞 8자리 = sha256 앞 8자리(이름 규칙)
    assert.equal(row.file.split(".")[1], f.sha256.slice(0, 8));
  }
});

test("FONT_FILES 의 파일이 public/ 아래 실제로 있고 크기가 같다", () => {
  for (const key of FONT_KEYS) {
    const f = FONT_FILES[key];
    assert.equal(statSync(new URL(`public${f.path}`, root)).size, f.bytes, key);
  }
});

test("이름표·CSS 글꼴 이름(MP {이름표})·캐시 이름", () => {
  const labels = Object.fromEntries(FONT_KEYS.map((k) => [k, FONT_FILES[k].label]));
  assert.deepEqual(labels, {
    "sans-400": "본고딕 보통",
    "sans-700": "본고딕 굵게",
    "serif-400": "본명조 보통",
    "serif-700": "본명조 굵게",
    "pen-400": "나눔펜글씨",
  });
  for (const key of FONT_KEYS) assert.equal(FONT_FILES[key].family, `MP ${FONT_FILES[key].label}`);
  assert.equal(FONT_CACHE_NAME, "modifypdf-fonts-v1");
  assert.ok(Object.isFrozen(FONT_FILES));
});

test("FONT_FILES 의 이름(psName·fullName·familyNames)은 core 의 보유 글꼴 이름표와 같다(파일과의 대조는 font-inspect.test.ts)", () => {
  assert.equal(FONT_FILES["sans-400"].psName, "NotoSansKR-Regular");
  assert.equal(FONT_FILES["sans-400"].fullName, "Noto Sans KR");
  assert.deepEqual(FONT_FILES["serif-700"].familyNames, ["Noto Serif KR"]);
  assert.equal(FONT_FILES["serif-700"].fullName, "Noto Serif KR Bold");
});
