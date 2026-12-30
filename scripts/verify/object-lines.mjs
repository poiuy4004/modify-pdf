// 4단계 A 검증(과제 15 기준 10): 3단계 개체 검사(object-child.mjs)에 "글 편집을 더한 상태"를 태운다 — 개체를 넣은 쪽을 차례로 보며 처음
// 고칠 수 있는 줄이 나오는 쪽에서(과제 16 — 전에는 첫 개체 쪽만 보아 NONE 8문서) 줄 하나의 가운데 글자를 지운 편집(앱과 같은 line-info → line-judge, 판정의 text 를 편집 값으로)을 개체 상태에 더해 저장하고,
// 검사 1(화면=저장)·2(원래 내용 불변 — 고친 줄 상자 밖, 스트림은 같은 글 편집만 한 저장과)·5(2단계 쪽 편집과 함께)를 그대로 돌린다.
// 4단계 C(과제 14 기준 10): 같은 검사를 "새 글자 편집"으로 한 번 더 — 가운데 글자를 문서에 찍히지 않은 글자로 바꾸고(glyph-edit.mjs — 성능·G-c 와
// 같은 규칙) glyph-missing 이면 대체 글꼴(앱의 [다른 글꼴로 넣기] — fallbackChoice)을 실어 다시 판정한 편집이다(mode "glyph").
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { putLineEdit } from "../../src/core/line-edits.ts";
import { fallbackChoice } from "../../src/app/line-font-owned.ts";
import { editableLine, glyphEditFor } from "./glyph-edit.mjs";
import { checkOriginal, checkScreen } from "./object-criteria.mjs";
import { checkStage2 } from "./object-criteria2.mjs";
import { boxPixels } from "./line-checks-keep.mjs";
import { excludeBox, savedLineInk } from "./line-edit-box.mjs";
import { engineSession } from "./object-session.mjs";

/** 새 글자 편집(glyph-edit.mjs) → 대체 글꼴을 실어 다시 판정(받으면 편집, 아니면 null) */
async function glyphEdit(ctx, p, l) {
  const g = await glyphEditFor(l, (e) => ctx.session.lineJudge(ctx.state.base, p.index, e));
  if (g === null) return null;
  const font = fallbackChoice(g.needs);
  await ctx.session.registerOwned([font.key.slice("owned:".length)]);
  const edit = { line: g.edit.line, print: g.edit.print, text: g.edit.text };
  const j = await ctx.session.lineJudge(ctx.state.base, p.index, { ...edit, font });
  return j.ok && !j.unchanged ? { ...edit, font, text: j.text ?? edit.text, verdict: j.verdict } : null;
}

/** 쪽의 고칠 수 있는 줄 하나와 그 가운데 글자를 지운(mode "glyph" 면 새 글자로 바꾼) 편집(없으면 null) */
async function pickLine(ctx, p, mode) {
  const info = await ctx.session.lineInfo(ctx.state.base, p.index);
  for (const l of info.lines.filter(editableLine)) {
    if (mode === "glyph") {
      const g = await glyphEdit(ctx, p, l);
      if (g !== null) return { line: l, edit: g };
      continue;
    }
    const chars = [...l.text];
    const mid = chars.findIndex((c, i) => i >= Math.floor(chars.length / 2) && !/\s/u.test(c));
    if (mid < 0) continue;
    const edit = { line: l.line, print: l.print, text: chars.filter((_, i) => i !== mid).join("") };
    const j = await ctx.session.lineJudge(ctx.state.base, p.index, edit);
    if (j.ok && !j.unchanged) return { line: l, edit: { ...edit, text: j.text ?? edit.text, verdict: j.verdict } };
  }
  return null;
}

/** 개체를 넣은 쪽을 차례로 보며 고칠 줄이 처음 나오는 쪽과 그 편집(어느 쪽에도 없으면 null) */
export async function pickPage(ctx, mode = "erase") {
  for (const p of ctx.pages) {
    const picked = await pickLine(ctx, p, mode);
    if (picked !== null) return { page: p, picked };
  }
  return null;
}

/** 저장본을 따로 연 엔진 세션에서 고친 줄의 새 잉크(못 찾으면 null). 세션은 닫는다(수정 2 m7) */
async function savedInk(bytes, password, index, picked) {
  const reader = engineSession();
  try {
    await reader.open("saved", bytes, password);
    return savedLineInk((await reader.lineInfo("saved", index)).lines, picked.edit.text, picked.line.ink);
  } finally {
    await reader.close();
  }
}

/** 글 편집을 더한 검사 ctx(고칠 줄이 없으면 null): state·saved 는 글 편집이 든 것, lineRef 는 같은 글 편집만 한 개체 없는 저장 */
export async function lineContext(ctx, base, mode = "erase") {
  const found = await pickPage(ctx, mode);
  if (found === null) return null;
  const { page: p, picked } = found;
  const state = putLineEdit(ctx.state, p.id, picked.edit);
  const saved = await ctx.session.build(state);
  const lineRef = await ctx.session.build(putLineEdit(base, p.id, picked.edit), true);
  const path = join(ctx.workDir, mode === "glyph" ? "lines-glyph.pdf" : "lines.pdf");
  writeFileSync(path, saved.bytes);
  // 고친 줄의 뺄 자리 = 옛 줄 잉크 ∪ 저장본에서 다시 읽은 새 줄 잉크(과제 14 수정 1 — 새 글자 편집은 다시 놓기로 줄이 넓어진다. 지우기는 옛 잉크 안).
  // 넘침 편집은 넓히지 않는다(수정 2 m1 — line-edit-box.mjs excludeBox). 저장본은 따로 연 세션에서 읽고 닫는다(검사 세션의 원본을 바꾸지 않게)
  const newInk = await savedInk(saved.bytes, ctx.password, p.index, picked);
  const ex = excludeBox(picked.line.ink, newInk, picked.edit.verdict.overflow === true);
  const pages = ctx.pages.map((q) => (q.id === p.id ? { ...q, lineBoxes: [boxPixels(q.g, ex.box)] } : q));
  return { lctx: { ...ctx, state, pages, saved: { bytes: saved.bytes, path }, lineRef: { bytes: lineRef.bytes } }, page: p, picked: { ...picked, newInk, ex } };
}

/** 기준 10: 글 편집 + 개체 + 쪽 편집. 고칠 줄이 없는 문서는 NONE(재지 못함 — 통과와 따로 센다, object-report.mjs) */
export async function checkLines(ctx, base, popplerText, mode = "erase") {
  const made = await lineContext(ctx, base, mode);
  if (made === null) return { status: "NONE", reason: null, note: mode === "glyph" ? "대체 글꼴로 새 글자를 넣을 줄 없음(재지 못함)" : "고칠 수 있는 줄 없음(재지 못함)" };
  const { lctx, page: p, picked } = made;
  const parts = { screen: await checkScreen(lctx), original: await checkOriginal(lctx), stage2: await checkStage2(lctx, popplerText) };
  const bad = Object.entries(parts).filter(([, v]) => v.status !== "PASS");
  return { status: bad.length ? "FAIL" : "PASS", reason: bad.length ? bad.map(([k, v]) => `${k}: ${v.reason}`).join(" | ") : null, page: p.index + 1, line: picked.line.line, text: picked.edit.text.slice(0, 60), newInk: picked.newInk !== null, grow: picked.ex.grow, overflow: picked.ex.overflow,
    note: `${p.index + 1}쪽 줄 ${picked.line.line}${picked.newInk === null ? "(저장본에서 새 줄 잉크를 찾지 못해 옛 잉크만 뺌)" : ""}${picked.ex.overflow ? "(엔진 넘침 — 넓히지 않고 옛 잉크만 뺌)" : picked.ex.widened ? `(뺄 자리 넓힘 왼·아래·오른·위 ${picked.ex.grow.join("·")}pt)` : ""} 가운데 글자 ${mode === "glyph" ? `새 글자로(${picked.edit.font.name} · ${picked.edit.verdict.tags.join(",")})` : "지움"}` };
}
