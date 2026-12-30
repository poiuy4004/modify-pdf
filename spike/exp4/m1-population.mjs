// M1 모집단 P(자식 프로세스 하나 = 문서 하나): 토막마다 ①·확장 계획의 거절 사유, 폰트별 한글 음절 폭, 관찰 집합, 한글 빈도.
// 편집·저장·그리기는 하지 않는다(계획만).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { PDFDocument } from '@cantoo/pdf-lib';
import { readPageContent } from '../lib/pdf-io.mjs';
import { parseContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { planSameCode, encodableChars, charClass } from '../lib/edit-same-code.mjs';
import { isChild, runChild } from '../exp2/lib/child.mjs';
import { allTokens, addObserved, fontKeyOf, equalWidthText, naturalText, adjacentAdjustments } from './m1-words.mjs';

const codes = (p) => p.reasons.map((r) => r.code);
const spanOf = (glyphs) => glyphs.map((g) => ({ runIndex: g.ri, glyphIndex: g.gi }));

// ①(multiRun 끔)·확장(켬) 두 계획의 거절 사유
function plans(ctx, glyphs, chars) {
  const span = spanOf(glyphs);
  const x = planSameCode(ctx.parsed, ctx.runs, ctx.fonts, span, chars, { multiRun: true });
  const one = planSameCode(ctx.parsed, ctx.runs, ctx.fonts, span, chars, { multiRun: false });
  return { r1: codes(one), rx: codes(x), x };
}

function tokenRow(ctx, observed, t) {
  const gl = t.glyphs;
  const runIdx = [...new Set(gl.map((g) => g.ri))];
  const row = {
    p: ctx.pageNo, n: gl.length, runs: runIdx.length, ops: [...new Set(runIdx.map((ri) => ctx.parsed.ops[ctx.runs[ri].opIndex].op))],
    bad: gl.some((g) => g.bad), multiChar: gl.some((g) => [...g.text].length !== 1), fol: t.hasFollower,
    cls: gl.map((g) => ([...g.text].length === 1 ? charClass(g.text)[0] : 'm')).join(''),
  };
  const nat = naturalText(gl, ctx.fonts, observed, ctx.pageNo);
  row.nat = { cls: nat.cls, to: nat.to };
  if (nat.to) {
    const p = plans(ctx, gl, nat.chars);
    Object.assign(row.nat, { r1: p.r1, rx: p.rx, d: p.x.changes[0]?.dUnits ?? null });
    const g = gl[nat.mid];
    const font = ctx.fonts.get(g.run.font);
    row.nat.adj = font?.decode ? adjacentAdjustments(ctx.parsed, g.run, font, [g.gi]).map((a) => a.v) : [];
  }
  const eq = equalWidthText(gl, ctx.fonts, observed, ctx.pageNo);
  row.eqw = { changed: eq.changed };
  if (eq.changed) { const p = plans(ctx, gl, eq.chars); Object.assign(row.eqw, { r1: p.r1, rx: p.rx }); }
  const mg = gl[nat.mid];
  if (row.cls[nat.mid] === 'h') row.hk = fontKeyOf(ctx.fonts.get(mg.run.font), ctx.pageNo);
  return row;
}

// 폰트 요약: 엔진이 받는 한글 음절(대응표+되읽기)의 폭 분포, 그 글자열, 관찰 한글 글자열
function fontSummary(fontsByKey, observed) {
  const out = {};
  for (const [key, f] of fontsByKey) {
    const enc = f.decode ? encodableChars(f).ok : new Map();
    const widths = {};
    let listed = '';
    for (const [ch, cs] of enc) if (charClass(ch) === 'hangul') { listed += ch; const w = cs[0].width; widths[w] = (widths[w] ?? 0) + 1; }
    const obs = [...(observed.get(key) ?? [])].filter((ch) => charClass(ch) === 'hangul').join('');
    out[key] = { name: f.fontName ?? f.baseFont ?? null, subtype: f.subtype, twoByte: f.twoByte, widths, listed, obs };
  }
  return out;
}

export async function populationJob({ file, family, pages, obsPages, publicDir, outPath }) {
  const doc = await PDFDocument.load(readFileSync(join(publicDir, file)));
  const observed = new Map(), fontsByKey = new Map(), ctxs = [], errors = [];
  for (const p of [...new Set([...pages, ...obsPages])].sort((a, b) => a - b)) {
    try {
      const page = doc.getPage(p - 1);
      const fonts = pageFonts(page);
      const parsed = parseContent(readPageContent(page));
      const runs = extractRuns(parsed.ops, fonts);
      addObserved(observed, runs, fonts, p);
      for (const f of fonts.values()) fontsByKey.set(fontKeyOf(f, p), f);
      if (pages.includes(p)) ctxs.push({ pageNo: p, fonts, parsed, runs });
    } catch (e) { errors.push({ page: p, error: String(e.message ?? e).slice(0, 200) }); }
  }
  const rows = [], freq = {};
  for (const ctx of ctxs) {
    const { G, tokens } = allTokens(ctx.runs);
    for (const g of G) if (!g.bad && charClass(g.text || ' ') === 'hangul' && [...g.text].length === 1) freq[g.text] = (freq[g.text] ?? 0) + 1;
    for (const t of tokens) rows.push(tokenRow(ctx, observed, t));
  }
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify({ file, family, pages: ctxs.map((c) => c.pageNo), errors, rows, fonts: fontSummary(fontsByKey, observed), freq }));
  return { file, tokens: rows.length, pages: ctxs.length, errors: errors.length };
}

if (isChild()) runChild(populationJob);
