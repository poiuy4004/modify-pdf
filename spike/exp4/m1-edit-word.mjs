// M1 편집 표본 S 의 낱말 하나: (가) 같은 글자로 되쓰기(새 ①·옛 ①), 자연 편집 계획과 P1, (나) 폭이 같은 다른 글자(① / 확장)와 P2·P3.
import { rmSync } from 'node:fs';
import { readPageContent } from '../lib/pdf-io.mjs';
import { serializeContent, parseContent } from '../lib/content-stream.mjs';
import { pageView, extractRuns } from '../lib/text-run.mjs';
import { scaleOf } from '../lib/edit-width.mjs';
import { replaceSpan } from '../lib/edit.mjs';
import { replaceSameCode, planSameCode, runGlyphBytes, charClass } from '../lib/edit-same-code.mjs';
import { equalWidthText, naturalText, adjacentAdjustments } from './m1-words.mjs';
import { pageCtx, wordGlyphs, spanOf, applyAndSave, judge, shiftOp } from './m1-edit-steps.mjs';

const codes = (p) => p.reasons.map((r) => r.code);
const sameBytes = (ctx) => Buffer.from(serializeContent(ctx.parsed)).equals(Buffer.from(readPageContent(ctx.page)));
// 바이트가 달라도 글자 코드 열이 같은지(옛 ① 은 손댄 명령을 16진 문자열로 다시 쓴다)
const sameCodes = (ctx) => {
  const after = extractRuns(parseContent(serializeContent(ctx.parsed)).ops, ctx.fonts);
  return after.length === ctx.runs.length && after.every((r, i) => r.codes.length === ctx.runs[i].codes.length && r.codes.every((c, k) => c === ctx.runs[i].codes[k]));
};

// (가) 새 ①(확장 켬) 과 옛 ①(edit.mjs, 한 명령 낱말만)으로 같은 글자를 되써 쪽 내용 바이트가 같은지
function rewriteSame(baseDoc, w, gl, runsN) {
  const out = {};
  const a = pageCtx(baseDoc, w.page);
  try {
    const r = replaceSameCode(a.parsed, a.runs, a.fonts, spanOf(gl), gl.map((g) => g.text), { multiRun: true });
    out.same = { unchanged: r.unchanged, bytesSame: sameBytes(a) };
  } catch (e) { out.same = { refused: e.code ?? String(e.message ?? e).slice(0, 120) }; }
  if (runsN === 1) {
    const b = pageCtx(baseDoc, w.page);
    try {
      const r = replaceSpan(b.parsed, b.runs, b.fonts, spanOf(gl), gl.map((g) => g.text).join(''));
      out.oldSame = { emit: r.emit ?? r.path, bytesSame: sameBytes(b), codesSame: sameCodes(b) };
    } catch (e) { out.oldSame = { refused: e.code ?? String(e.message ?? e).slice(0, 120) }; }
  }
  return out;
}

// 지운 글자의 원래 코드 바이트열(잔여물 패턴). 조각마다 바뀐 글자의 첫~끝 순번 구간을 내용 순서로 잇는다(보이는 순서가 아님 —
// 시험 실행 뒤 고침: 겹쳐 찍은 글자처럼 보이는 순서와 내용 순서가 다르면 원본에서도 패턴을 못 찾았다). 같은 패턴은 k 로 묶는다.
function oldPatterns(base, changes) {
  const byRun = new Map();
  for (const c of changes) byRun.set(c.runIndex, [...(byRun.get(c.runIndex) ?? []), c.glyphIndex]);
  const pats = new Map();
  for (const [ri, gis] of byRun) {
    const run = base.runs[ri];
    const bytes = runGlyphBytes(base.parsed.ops[run.opIndex], base.fonts.get(run.font));
    const pat = Buffer.concat(bytes.slice(Math.min(...gis), Math.max(...gis) + 1).map((b) => Buffer.from(b)));
    const key = pat.toString('hex');
    pats.set(key, { pat, k: (pats.get(key)?.k ?? 0) + 1 });
  }
  return [...pats.values()];
}

// 자연 편집(가운데 글자, 폭 무시) 계획. 폭 검사만으로 거절되면 P1: 검사를 끄고 적용해 판정이 잡는지.
async function naturalAndP1(ctx) {
  const { base, gl, w, observed, buf, orig, tmp, view } = ctx;
  const nat = naturalText(gl, base.fonts, observed, w.page);
  const row = { cls: nat.cls, to: nat.to };
  if (!nat.to) return row;
  const p = planSameCode(base.parsed, base.runs, base.fonts, spanOf(gl), nat.chars, { multiRun: true });
  Object.assign(row, { rx: codes(p), d: p.changes[0]?.dUnits ?? null });
  if (!(row.rx.length === 1 && row.rx[0] === 'width-mismatch')) return row;
  const g = gl[nat.mid];
  const shiftPt = (Math.abs(row.d) / 1000) * g.run.size * (g.run.hScale ?? 1) * scaleOf(g.run);
  const path = tmp('p1');
  const s = await applyAndSave(buf, w.page, (c) => replaceSameCode(c.parsed, c.runs, c.fonts, spanOf(gl), nat.chars, { multiRun: true, skipWidthCheck: true }), path);
  const inSpan = new Set(gl.filter((x) => x.ri === g.ri).map((x) => x.gi));
  const laterOutside = g.run.glyphTexts.some((_, gi) => gi > g.gi && !inSpan.has(gi));
  row.p1 = { shiftPt, laterInRun: g.gi < g.run.glyphTexts.length - 1, laterOutside, ...(await judge({ orig, path, pageNo: w.page, base, gl, chars: nat.chars, bytes: s.bytes, fonts: s.fonts, oldPats: oldPatterns(base, p.changes), view })) };
  rmSync(path, { force: true });
  return row;
}

// (나) 폭이 같은 다른 글자. 적용되면 판정, 필요하면 P2(원점 옮김)·P3(옛 스트림 남김).
async function equalWidthEdit(ctx, runsN, wantP2, wantP3) {
  const { base, gl, w, observed, buf, orig, tmp, view } = ctx;
  const eq = equalWidthText(gl, base.fonts, observed, w.page);
  const row = { changed: eq.changed, chars: eq.chars.join('') };
  if (!eq.changed) return { row };
  const multiRun = runsN > 1;
  const p = planSameCode(base.parsed, base.runs, base.fonts, spanOf(gl), eq.chars, { multiRun });
  if (p.reasons.length) { row.refused = codes(p); return { row }; }
  row.ambiguous = p.changes.some((c) => c.ambiguous);
  row.adj = [];
  for (const ri of new Set(p.changes.map((c) => c.runIndex))) {
    const run = base.runs[ri];
    row.adj.push(...adjacentAdjustments(base.parsed, run, base.fonts.get(run.font), p.changes.filter((c) => c.runIndex === ri).map((c) => c.glyphIndex)));
  }
  const oldPats = oldPatterns(base, p.changes);
  const edit = (c) => replaceSameCode(c.parsed, c.runs, c.fonts, spanOf(gl), eq.chars, { multiRun });
  const path = tmp('eq');
  const s = await applyAndSave(buf, w.page, edit, path);
  row.applied = true;
  row.j = await judge({ orig, path, pageNo: w.page, base, gl, chars: eq.chars, bytes: s.bytes, fonts: s.fonts, oldPats, view });
  rmSync(path, { force: true });
  const extra = {};
  if (wantP2 && !multiRun && ['Tj', 'TJ'].includes(base.parsed.ops[gl[0].run.opIndex].op)) {
    // P2a: −250(사전 등록, ⓒ 시험). P2b: −1000(시험 실행 뒤 더함 — 0.25em 이동은 상자 여유와 같아 ⓓ 를 시험하지 못함)
    for (const [tag, v] of [['p2', -250], ['p2b', -1000]]) {
      const pp = tmp(tag);
      const s2 = await applyAndSave(buf, w.page, (c) => { edit(c); shiftOp(c.parsed, c.runs[gl[0].ri], v); }, pp);
      extra[tag] = await judge({ orig, path: pp, pageNo: w.page, base, gl, chars: eq.chars, bytes: s2.bytes, fonts: s2.fonts, oldPats, view });
      extra[tag].laterInRun = gl.at(-1).gi < gl[0].run.glyphTexts.length - 1;
      rmSync(pp, { force: true });
    }
  }
  if (wantP3) {
    const p3 = tmp('p3');
    const s3 = await applyAndSave(buf, w.page, edit, p3, { deleteOld: false });
    extra.p3 = (await judge({ orig, path: p3, pageNo: w.page, base, gl, chars: eq.chars, bytes: s3.bytes, fonts: s3.fonts, oldPats, view, skipRender: true })).residue;
    rmSync(p3, { force: true });
  }
  return { row, ...extra };
}

export async function wordRow({ job, buf, baseDoc, observed, orig, tmp, w, wantP2, wantP3 }) {
  const base = pageCtx(baseDoc, w.page);
  const gl = wordGlyphs(base, w);
  const runsN = new Set(gl.map((g) => g.ri)).size;
  const row = {
    family: job.family ?? w.family, file: w.file, page: w.page, text: w.text, runs: runsN,
    ops: [...new Set(gl.map((g) => base.parsed.ops[g.run.opIndex].op))], cls: gl.map((g) => ([...g.text].length === 1 ? charClass(g.text)[0] : 'm')).join(''),
    ...rewriteSame(baseDoc, w, gl, runsN),
  };
  const ctx = { base, gl, w, observed, buf, orig, tmp, view: pageView(base.page) };
  try { row.nat = await naturalAndP1(ctx); } catch (e) { row.nat = { error: String(e.message ?? e).slice(0, 200) }; }
  try {
    const r = await equalWidthEdit(ctx, runsN, wantP2, wantP3);
    row.eqw = r.row;
    if (r.p2) row.p2 = r.p2;
    if (r.p2b) row.p2b = r.p2b;
    if (r.p3) row.p3 = r.p3;
  } catch (e) { row.eqw = { error: String(e.message ?? e).slice(0, 200) }; }
  return row;
}
