// 4단계 A 과제 13: 입력 모습의 글꼴(계획 D21) — 이미 받아 둔 보유 글꼴 가운데서만 고른다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pickLineFont } from "./line-font-pick.ts";

test("명조 계열 이름은 명조, 그 밖은 고딕", () => {
  for (const name of ["HYSMyeongJo-Medium", "Batang", "TimesNewRomanPSMT", "NotoSerifKR-Regular", "함초롬바탕"]) assert.match(pickLineFont(name, ["serif-400", "sans-400"]).family, /serif-400|명조/i, name);
  for (const name of ["NanumGothic", "MalgunGothic", "Helvetica", ""]) assert.doesNotMatch(pickLineFont(name, ["serif-400", "sans-400"]).family, /serif/i, name);
});

test("굵은 이름은 굵게", () => {
  assert.equal(pickLineFont("NanumGothicBold", ["sans-400", "sans-700"]).weight, 700);
  assert.equal(pickLineFont("NanumGothic", ["sans-400", "sans-700"]).weight, 400);
});

test("받아 둔 글꼴이 없으면 시스템 글꼴이고, 새로 받으라고 하지 않는다", () => {
  assert.equal(pickLineFont("Batang", []).family, "system-ui");
  // 명조를 받아 두지 않았으면 받아 둔 다른 것
  assert.doesNotMatch(pickLineFont("Batang", ["sans-400"]).family, /system-ui/);
});

test("고른 글꼴의 CSS: 굵은 얼굴(…-700)을 골랐으면 굵기는 보통으로(얼굴이 이미 굵다 — 흉내 굵게를 겹치지 않는다)", async () => {
  const { lineFontCss } = await import("./line-font-pick.ts");
  const bold = lineFontCss(pickLineFont("NanumGothicBold", ["sans-700"]));
  assert.match(bold.fontFamily, /^"MP 본고딕 굵게", system-ui/);
  assert.equal(bold.fontWeight, 400);
  // 굵은 얼굴을 받아 두지 않았으면 보통 얼굴을 굵게(브라우저가 흉내 낸다)
  assert.equal(lineFontCss(pickLineFont("NanumGothicBold", ["sans-400"])).fontWeight, 700);
  // 시스템 글꼴은 따옴표 없는 일반 이름
  assert.equal(lineFontCss(pickLineFont("Batang", [])).fontFamily, "system-ui, sans-serif");
});

test("펜 글씨(나눔펜글씨)는 대신 고르지 않는다", () => {
  assert.equal(pickLineFont("Batang", ["pen-400"]).family, "system-ui");
});

test("입력 중 굵게(4단계 B 과제 10, D28): 굵은 판을 받아 두었으면 그 얼굴(굵기 보통), 아니면 보통 얼굴에 font-weight 700", async () => {
  const { lineFontCss } = await import("./line-font-pick.ts");
  const face = lineFontCss(pickLineFont("NanumGothic", ["sans-400", "sans-700"], true));
  assert.match(face.fontFamily, /^"MP 본고딕 굵게"/);
  assert.equal(face.fontWeight, 400);
  const faux = lineFontCss(pickLineFont("NanumGothic", ["sans-400"], true));
  assert.match(faux.fontFamily, /^"MP 본고딕 보통"/);
  assert.equal(faux.fontWeight, 700);
  assert.equal(pickLineFont("NanumGothic", ["sans-400", "sans-700"]).weight, 400, "굵게가 아니면 그대로");
});
