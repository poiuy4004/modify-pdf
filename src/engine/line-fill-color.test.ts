// 채움 지문 → #rrggbb 와 무늬 채움 판정(4단계 B 과제 2 — 계획 D12).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fillHex, isPatternFill, printKey, restoreFillOps, restoreStrokeOps, strokeOpsOf, strokePrintOf } from "./line-fill-color.ts";
import type { ColorSpaceKind } from "./line-resources.ts";

const other = (): ColorSpaceKind => "other";
const rgb = (): ColorSpaceKind => "rgb";

test("장치 색 연산자", () => {
  assert.equal(fillHex("DeviceGray|g 0.5", other), "#808080");
  assert.equal(fillHex("DeviceRGB|rg 1 0 0", other), "#ff0000");
  assert.equal(fillHex("DeviceCMYK|k 0 0 0 1", other), "#000000");
  assert.equal(fillHex("DeviceCMYK|k 1 0 0 0", other), "#00ffff");
  assert.equal(fillHex("DeviceGray|g 0", other), "#000000"); // 초기 채움
  assert.equal(fillHex("DeviceRGB|rg .2 1. +0.4", other), "#33ff66");
});

test("0~1 밖은 잘라 쓰고, 개수·수가 틀리면 null", () => {
  assert.equal(fillHex("DeviceRGB|rg 2 -1 0.5", other), "#ff0080");
  assert.equal(fillHex("DeviceRGB|rg 1 0", other), null);
  assert.equal(fillHex("DeviceGray|g /x", other), null);
  assert.equal(fillHex("DeviceGray|g 1.2.3", other), null);
});

test("sc/scn: 공간 갈래가 gray·rgb·cmyk 이고 그 개수의 수일 때만", () => {
  let asked: string | null = null;
  assert.equal(fillHex("/Cs1|sc 0 0 1", (n) => ((asked = n), "rgb")), "#0000ff");
  assert.equal(asked, "Cs1"); // 빗금을 뗀 원문(풀기는 colorSpaceKind 가 PDFName 규칙으로)
  assert.equal(fillHex("/Cs2|scn 0.3", other), null);
  assert.equal(fillHex("/Cs1|scn 0 0 1 /P1", rgb), null);
  assert.equal(fillHex("/Cs1|sc 0 1", rgb), null);
  assert.equal(fillHex("DeviceRGB|sc 0 1 0", other), "#00ff00"); // rg 뒤의 sc — 장치 공간 그대로
  assert.equal(fillHex("DeviceGray|scn 1", other), "#ffffff");
  // cs 만 있고 색을 정하지 않음: 명세는 초기 색(검정)이지만 설치본 PDF.js 는 cs 에서 채움 색을 바꾸지 않는다 — 모른다
  assert.equal(fillHex("/Cs1|cs /Cs1", rgb), null);
  assert.equal(fillHex("/A /B|cs /A /B", rgb), null); // 이름 하나가 아닌 공간
  assert.equal(fillHex("/a|b|sc 1 0 0", (n) => (n === "a|b" ? "rgb" : "other")), "#ff0000"); // 이름에 든 | 는 공간의 일부
});

test("isPatternFill: /Pattern 공간, 갈래가 pattern, scn 의 마지막 낱말이 이름", () => {
  assert.equal(isPatternFill("/Pattern|scn /P1", other), true);
  assert.equal(isPatternFill("/Pattern|cs /Pattern", other), true);
  assert.equal(isPatternFill("/Cs9|scn 0.2 /P1", other), true);
  assert.equal(isPatternFill("/Cs9|sc 0.2", () => "pattern"), true);
  assert.equal(isPatternFill("DeviceRGB|rg 1 0 0", other), false);
  assert.equal(isPatternFill("/Cs1|sc 0 0 1", rgb), false);
});

// ── 되적기(4단계 B 과제 3 — 규칙 5): 줄 끝 뒤에 그 자리의 원래 색 지문을 다시 적는 명령 ──

test("되적기: 지문 → 명령(표)", () => {
  assert.equal(restoreFillOps("DeviceGray|g 0"), "0 g"); // 초기값
  assert.equal(restoreFillOps("DeviceRGB|rg 1 0 .5"), "1 0 .5 rg");
  assert.equal(restoreFillOps("DeviceCMYK|k 0 0 0 1"), "0 0 0 1 k");
  assert.equal(restoreFillOps("/Cs1|sc 0 0 1"), "/Cs1 cs 0 0 1 sc");
  assert.equal(restoreFillOps("/Cs#201|scn 0.3"), "/Cs#201 cs 0.3 scn"); // 원문 이름 그대로
  // 장치 연산자 뒤의 sc·scn 은 장치 연산자로(사전 검토 M6 — /DeviceGray cs 로 쓰면 다시 읽은 지문이 /DeviceGray|sc 가 된다)
  assert.equal(restoreFillOps("DeviceGray|sc 0.3"), "0.3 g");
  assert.equal(restoreFillOps("DeviceRGB|scn 0 1 0"), "0 1 0 rg");
  assert.equal(restoreFillOps("DeviceCMYK|sc 0 0 0 1"), "0 0 0 1 k");
});

test("되적기: PDF.js 가 같게 그리지 못하는 지문은 null", () => {
  // cs 만 있고 색을 정하지 않은 지문 — PDF.js 는 cs 에서 색을 바꾸지 않아(앞 색 유지) 되적어도 줄 뒤가 새 색으로 남는다
  assert.equal(restoreFillOps("/Cs1|cs /Cs1"), null);
  // 장치 공간의 sc 인데 성분 수가 틀림 — 장치 연산자로 바꾸면 PDF.js 가 건너뛴다
  assert.equal(restoreFillOps("DeviceRGB|sc 0.5"), null);
  assert.equal(restoreFillOps("엉터리"), null);
});

test("획: 채움 지문 → 같은 색의 획 명령, 획 지문 → 되적는 명령", () => {
  assert.equal(strokeOpsOf("DeviceGray|g 0"), "0 G");
  assert.equal(strokeOpsOf("DeviceRGB|rg 1 0 0"), "1 0 0 RG");
  assert.equal(strokeOpsOf("/Cs1|scn 0.2"), "/Cs1 CS 0.2 SCN");
  assert.equal(strokeOpsOf("DeviceGray|sc 0.3"), "0.3 G");
  assert.equal(restoreStrokeOps("DeviceGray|G 0"), "0 G");
  assert.equal(restoreStrokeOps("DeviceCMYK|K 0 1 0 0"), "0 1 0 0 K");
  assert.equal(restoreStrokeOps("/Cs2|SC 1 0 0"), "/Cs2 CS 1 0 0 SC");
  assert.equal(restoreStrokeOps("DeviceRGB|SCN 0 0 1"), "0 0 1 RG");
  assert.equal(restoreStrokeOps("/Cs2|CS /Cs2"), null);
});

test("지문 견주기 열쇠: 장치 공간의 sc·scn 은 장치 연산자 꼴로 맞춘다(되적은 뒤 다시 읽은 지문과 같게)", () => {
  assert.equal(printKey("DeviceGray|sc 0.3"), printKey("DeviceGray|g 0.3"));
  assert.equal(printKey("DeviceRGB|SCN 0 0 1"), printKey("DeviceRGB|RG 0 0 1"));
  assert.notEqual(printKey("DeviceGray|sc 0.3"), printKey("DeviceGray|g 0.4"));
  assert.equal(printKey("/Cs1|sc 0 0 1"), "/Cs1|sc 0 0 1");
  assert.notEqual(printKey("/DeviceGray|sc 0.3"), printKey("DeviceGray|g 0.3")); // 빗금 붙은 공간은 cs 로 고른 것 — 그대로 둔다
});

test("굵게 확인의 기대 획 지문: 채움 지문의 연산자를 획 연산자로(공간·원문 그대로) — strokeOpsOf 로 적고 다시 읽은 지문과 printKey 가 같다", () => {
  assert.equal(strokePrintOf("DeviceGray|g 0"), "DeviceGray|G 0");
  assert.equal(strokePrintOf("DeviceRGB|rg 1 0 0"), "DeviceRGB|RG 1 0 0");
  assert.equal(strokePrintOf("/Cs1|scn 0.2 0.3"), "/Cs1|SCN 0.2 0.3");
  // 장치 공간의 sc 는 strokeOpsOf 가 G 로 적는다 — 열쇠로 견주면 같다
  assert.equal(strokeOpsOf("DeviceGray|sc 0.5"), "0.5 G");
  assert.equal(printKey(strokePrintOf("DeviceGray|sc 0.5")), "DeviceGray|G 0.5");
  assert.equal(strokePrintOf("읽지 못함"), "읽지 못함");
});
