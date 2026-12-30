// 3단계 검증(과제 19)의 검사 4·5(스펙 7.1)와 암호 문서의 메모. ctx 는 object-criteria.mjs 와 같은 꼴에 더해
// leftover: { needles(표지 — object-markers.mjs), extra(넣은 그림의 메타데이터 표지 글) }, originalBytes.
import { degrees } from "@cantoo/pdf-lib";
import { deletePages, movePages, rotatePages, subsetState } from "../../src/core/page-ops.ts";
import { inflatedStreams } from "../../src/engine/test-support/leak-search.ts";
import { diffOutside, findLeftovers, textMissing, withoutChars } from "./object-checks.mjs";
import { SCALE } from "./object-criteria.mjs";
import { noteTexts, openLib, rasterPdfjs } from "./object-pdf.mjs";

const verdict = (problems, extra) => ({ status: problems.length ? "FAIL" : "PASS", reason: problems.length ? problems.join("; ") : null, ...extra });

/**
 * 검사 4 지운 것은 없다: 지운 표지(글 — 글리프 16진·글자, 그림 — 스트림 해시, 메모)와 넣은 그림의 메타데이터 표지(EXIF·GPS·XMP·COM·
 * JFIF 썸네일·PNG tEXt·eXIf)가 결과 어디에도 없다. 원본에 이미 있던 것(ToUnicode 에 원래 있던 키릴 글자 등)은 세지 않는다
 */
export async function checkLeftovers(ctx) {
  const { needles, extra } = ctx.leftover;
  const problems = [];
  if (needles.hexes.length === 0) problems.push("대조 저장에서 표지 글의 글리프를 찾지 못함(검사가 헛돎)");
  if (needles.hashes.length === 0) problems.push("대조 저장에서 표지 그림을 찾지 못함(검사가 헛돎)");
  const all = { ...needles, strings: [...needles.strings, ...extra] };
  const found = await findLeftovers(ctx.saved.bytes, all, ctx.password);
  const before = new Set((await findLeftovers(ctx.originalBytes, all, ctx.original.password)).map((f) => `${f.kind}:${f.value}`));
  const left = found.filter((f) => !before.has(`${f.kind}:${f.value}`));
  for (const f of left) problems.push(`남음 ${f.kind}: ${f.value}`);
  return verdict(problems, { searched: { strings: all.strings.length, hexes: needles.hexes.length, hashes: needles.hashes.length, chars: needles.chars.length }, found: left });
}

/** 결과(bytes)의 쪽 n 을 그린다. rotateTo 를 주면 그 /Rotate 로 되돌린 사본을 그린다(2단계 unrotate-compare 와 같은 방법) */
async function drawResult(bytes, password, n, rotateTo = null) {
  if (rotateTo === null) return rasterPdfjs(bytes, n, SCALE, password);
  const doc = await openLib(bytes, password);
  doc.getPage(n - 1).setRotation(degrees(rotateTo));
  return rasterPdfjs(await doc.save({ updateFieldAppearances: false, addDefaultPage: false }), n, SCALE);
}

/** state 로 저장한 결과에서 개체 있는 쪽마다 기준 그림(ref — 개체 저장의 그 쪽)과 같은지, 메모 글이 그대로인지 */
async function samePages(ctx, label, state, ref, rotated = new Map()) {
  const built = await ctx.session.build(state);
  const problems = [];
  for (const p of ctx.pages) {
    const at = state.order.indexOf(p.id);
    if (at < 0) continue;
    const d = diffOutside(await drawResult(built.bytes, ctx.password, at + 1, rotated.get(p.id) ?? null), ref.get(p.id));
    if (d.count !== 0) problems.push(`${label}: ${p.index + 1}쪽 → ${at + 1}쪽 ${d.count}화소`);
    const notes = await noteTexts(built.bytes, at + 1, ctx.password);
    if (!notes.includes(p.note)) problems.push(`${label}: ${at + 1}쪽 메모 글 ${JSON.stringify(notes)}`);
  }
  return { built, problems };
}

/**
 * 검사 5 2단계와 함께: 개체 있는 쪽을 돌리기(90)·옮기기(끝 → 맨 앞)·지우기(가운데)한 저장, 추출(첫·끝 쪽), 나누기(반씩)에서 개체가 그 쪽과
 * 함께 맞는 자리에 있다(그 쪽 그림이 개체 저장의 그 쪽과 화소까지 같다 — 돌린 쪽은 /Rotate 를 되돌린 사본으로). 지운 쪽의 글은 나오지 않는다
 */
export async function checkStage2(ctx, popplerText) {
  const ref = new Map();
  for (const p of ctx.pages) ref.set(p.id, await rasterPdfjs(ctx.saved.bytes, p.index + 1, SCALE, ctx.password));
  const [first, last] = [ctx.pages[0], ctx.pages.at(-1)];
  const mid = ctx.pages.length === 3 ? ctx.pages[1] : null;
  let s = rotatePages(ctx.state, [first.id], 90);
  if (last !== first) s = movePages(s, [last.id], s.order[0]);
  if (mid) s = deletePages(s, [mid.id]);
  const ops = await samePages(ctx, "편집", s, ref, new Map([[first.id, first.g.rotation]]));
  const problems = [...ops.problems];
  if (mid) {
    // 지운 쪽의 넣은 글이 이어진 글로도, 섞여서도 나오지 않고(기준 = 개체 저장의 전체 글에서 지운 쪽 글을 뺀 남은 쪽들의 글 — 그 글자를
    // 빼고도 넣은 글의 글자가 다 남으면 기운 글이 남은 것이다, 최종 검토 A2.M12), 그 쪽 메모 글이 어디에도 없다
    const kept = withoutChars(popplerText(ctx.saved.bytes), popplerText(ctx.saved.bytes, mid.index + 1));
    const r = textMissing(popplerText(ops.built.bytes), mid.texts, kept);
    if (r.missing.length + r.mixed.length !== mid.texts.length) problems.push("지운 쪽의 넣은 글이 남음");
    if (r.mixed.length) problems.push(`지운 쪽의 넣은 글이 섞여 남음 ${JSON.stringify(r.mixed)}`);
    if ((await findLeftovers(ops.built.bytes, { strings: [mid.note] }, ctx.password)).length) problems.push("지운 쪽의 메모 글이 남음");
  }
  problems.push(...(await samePages(ctx, "추출", subsetState(ctx.state, [first.id, last.id]), ref)).problems);
  const order = ctx.state.order;
  if (order.length >= 2) {
    const h = Math.ceil(order.length / 2);
    for (const [i, part] of [order.slice(0, h), order.slice(h)].entries()) problems.push(...(await samePages(ctx, `나누기 ${i + 1}`, subsetState(ctx.state, part), ref)).problems);
  }
  return verdict(problems, { ops: { rotated: first.index + 1, moved: last !== first ? last.index + 1 : null, deleted: mid ? mid.index + 1 : null }, split: order.length >= 2 });
}

const be16 = (s) => Buffer.from([...s].flatMap((ch) => [ch.charCodeAt(0) >> 8, ch.charCodeAt(0) & 0xff]));

/** 검사 5 암호 문서: 같은 암호로 연 PDF.js 의 메모 글이 넣은 글과 같고, 파일 날바이트·풀린 스트림에 평문(UTF-8·UTF-16BE)이 없다 */
export async function checkEncryptedNotes(ctx) {
  const problems = [];
  const plain = [Buffer.from(ctx.saved.bytes), ...inflatedStreams(ctx.saved.bytes)];
  for (const p of ctx.pages) {
    const notes = await noteTexts(ctx.saved.bytes, p.index + 1, ctx.password);
    if (!notes.includes(p.note)) problems.push(`${p.index + 1}쪽 메모 글 ${JSON.stringify(notes)}`);
    if (plain.some((b) => b.includes(Buffer.from(p.note, "utf8")) || b.includes(be16(p.note)))) problems.push(`${p.index + 1}쪽 메모 평문이 파일에 있음`);
  }
  return verdict(problems, {});
}
