// M2.3 자식 프로세스(문서 하나): A3″ 셋째 표본의 낱말마다 합친 엔진으로 "지우고 다시 치기" 변형들을 돌려 원본 원점과 견준다.
//   u0  기본 길로 같은 글자열(→ ⓐ, 바뀐 글자 없음: 내용 바이트가 같아야 함)
//   u1  기본 길로 폭이 같은 다른 글자(M1 (나)와 같은 글자 고르기 — m1-words.mjs equalWidthText)
//   u2  ⓒ 강제·낱말 전체 다시 놓기(A3″ 와 같은 조건), 폰트 파일이 있으면 커닝 + 줄 잔차
//   u2v 같은 것을 간격 규칙 (iii)(이어받기 v2 + 격자)만으로 — r3 와 같은 규칙이므로 같은 수가 나와야 한다
//   u2c 양성 대조: u2v 에 뒤 글자를 0.3pt 더 밀기(extraD)
//   u3  ⓒ 로 낱말 가운데 글자 하나만 다시 놓기(앞 글자는 원점 유지, 뒤 글자는 새 간격으로 다시 닻), u3v 는 규칙 (iii)만
// 편집은 내용 명령만 고치고 저장하지 않는다(위치는 같은 추출기로 다시 읽어 잰다 — r3 측정과 같은 방식).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { PDFDocument } from '@cantoo/pdf-lib';
import { isChild, runChild } from '../exp2/lib/child.mjs';
import { serializeContent, parseContent } from '../lib/content-stream.mjs';
import { extractRuns, extractPageRuns } from '../lib/text-run.mjs';
import { flatGlyphs } from '../lib/edit-width.mjs';
import { pageAnnotRects } from '../lib/edit-context.mjs';
import { compareRetype } from '../lib/retype-compare.mjs';
import { unifiedEdit } from '../lib/unified-edit.mjs';
import { addObserved, equalWidthText } from './m1-words.mjs';
import { pageCtx, wordGlyphs, spanOf } from './m1-edit-steps.mjs';
import { fontSourceFor, psNameOf } from './m2-fonts.mjs';

// 편집 뒤 내용에서 원본 대비 이동을 잰다. chars: 구간의 기대 글자(같은 글자 수).
function measure(base, ctx, w, gl, chars) {
  const G = base.G;
  const G2 = flatGlyphs(extractRuns(parseContent(serializeContent(ctx.parsed)).ops, ctx.fonts));
  if (G2.length !== G.length) return { outcome: 'error', detail: `글자 수 ${G.length}→${G2.length}` };
  const want = new Map(gl.map((g, k) => [g.k, chars[k]]));
  const wk = new Set(gl.map((g) => g.k)), fkeys = new Set(w.followers);
  let maxWordPt = 0, maxFolPt = 0, maxOtherPt = 0, textOk = true;
  for (let k = 0; k < G.length; k++) {
    if (G2[k].text !== (want.get(k) ?? G[k].text)) textOk = false;
    const d = Math.hypot(G2[k].o[0] - G[k].o[0], G2[k].o[1] - G[k].o[1]);
    if (wk.has(k)) maxWordPt = Math.max(maxWordPt, d);
    else if (fkeys.has(`${G[k].ri}:${G[k].gi}`)) maxFolPt = Math.max(maxFolPt, d);
    else maxOtherPt = Math.max(maxOtherPt, d);
  }
  const c = compareRetype(G, ctx.parsed, base.fonts, new Set(w.key.split(',')), fkeys);
  const stateChanged = c.changed.filter((x) => x.fields.some((f) => f !== 'text')).length;
  return { outcome: 'edited', textOk, maxWordPt, maxFolPt, maxOtherPt, maxPt: Math.max(maxWordPt, maxFolPt), stateChanged, stateFields: c.fields };
}

async function runVariant(doc, w, extra, { text, span, opts, bytesCheck = false }) {
  const ctx = { doc, ...pageCtx(doc, w.page) };
  const gl = wordGlyphs(ctx, w);
  const base = { G: ctx.G, fonts: ctx.fonts };
  const sp = span ? span(gl) : spanOf(gl);
  const chars = text ? text(gl) : gl.map((g) => g.text);
  const newText = span ? sp.map((s) => ctx.runs[s.runIndex].glyphTexts[s.glyphIndex]).join('') : chars.join('');
  const before = bytesCheck ? Buffer.from(serializeContent(ctx.parsed)) : null;
  const t0 = performance.now();
  let r;
  try { r = await unifiedEdit(ctx, sp, newText, { pageRuns: extra.pageRuns, annots: extra.annots, ...opts(gl, ctx) }); } catch (e) {
    const ms = performance.now() - t0;
    return e.code ? { outcome: 'refused', code: e.code, detail: String(e.detail ?? e.message).slice(0, 140), ms } : { outcome: 'error', detail: String(e.stack ?? e).split('\n').slice(0, 2).join(' '), ms };
  }
  const ms = performance.now() - t0;
  const m = measure(base, ctx, w, gl, chars);
  if (r.newFont) r.newFont.undo(); // 문서를 변형끼리 함께 쓰므로 더한 폰트 사전 등록을 지운다(다음 변형이 그 조각을 원본 조각으로 보지 않게)
  const rep = r.report ?? {};
  return { ...m, ms, path: r.path, flags: r.flags, flagged: r.flags.includes('spacing-uncertain'), fontFile: r.fontFile ?? null, newFont: r.newFont?.kind ?? null, justify: r.justify?.kind ?? null,
    how: (rep.spacingPairs ?? []).map((x) => x.how), shiftPt: rep.shiftPt ?? 0, bytesSame: before ? before.equals(Buffer.from(serializeContent(ctx.parsed))) : undefined };
}

export async function retypeJob(job) {
  const doc = await PDFDocument.load(readFileSync(join(job.publicDir, job.file)));
  const observed = new Map();
  for (const p of [...new Set([...job.obsPages, ...job.words.map((w) => w.page)])]) {
    try { const c = pageCtx(doc, p); addObserved(observed, c.runs, c.fonts, p); } catch { /* 읽지 못한 쪽은 관찰에서 뺌 */ }
  }
  const pageExtra = new Map();
  const extraOf = (p) => { if (!pageExtra.has(p)) { const page = doc.getPage(p - 1); pageExtra.set(p, { pageRuns: extractPageRuns(page).runs, annots: pageAnnotRects(page) }); } return pageExtra.get(p); };
  const rows = [];
  for (const w of job.words) {
    const ex = extraOf(w.page);
    const c0 = pageCtx(doc, w.page), gl0 = wordGlyphs(c0, w);
    const info = c0.fonts.get(gl0[0].run.font);
    const src = fontSourceFor(info);
    const eq = equalWidthText(gl0, c0.fonts, observed, w.page);
    const fs = () => (src ? { fontSource: src } : {});
    const mid = (gl) => [spanOf(gl)[gl.length >> 1]];
    const row = { family: w.family, file: w.file, page: w.page, text: w.text, multi: new Set(gl0.map((g) => g.ri)).size > 1, lineDisjoint: w.lineDisjoint,
      fontPs: psNameOf(info), fontSubtype: info?.subtype, fontWhere: src?.where ?? null, size: gl0[0].run.size };
    row.u0 = await runVariant(doc, w, ex, { opts: () => ({}), bytesCheck: true });
    row.u1 = eq.changed ? await runVariant(doc, w, ex, { text: () => eq.chars, opts: () => ({}) }) : { outcome: 'skipped' };
    row.u2 = await runVariant(doc, w, ex, { opts: () => ({ forceReplace: true, retype: true, ...fs() }) });
    row.u2v = await runVariant(doc, w, ex, { opts: () => ({ forceReplace: true, retype: true, spacing: 'v2' }) });
    row.u2c = await runVariant(doc, w, ex, { opts: () => ({ forceReplace: true, retype: true, spacing: 'v2', extraD: 0.3 }) });
    row.u3 = await runVariant(doc, w, ex, { span: mid, opts: () => ({ forceReplace: true, retype: true, ...fs() }) });
    row.u3v = await runVariant(doc, w, ex, { span: mid, opts: () => ({ forceReplace: true, retype: true, spacing: 'v2' }) });
    rows.push(row);
  }
  mkdirSync(dirname(job.outPath), { recursive: true });
  writeFileSync(job.outPath, JSON.stringify({ file: job.file, family: job.family, rows }));
  const n = (v, f) => rows.filter((r) => f(r[v])).length;
  return { summary: { words: rows.length, u0same: n('u0', (x) => x.bytesSame), u1keep: n('u1', (x) => x.path?.startsWith('keep')), u2edited: n('u2', (x) => x.outcome === 'edited'), u3edited: n('u3', (x) => x.outcome === 'edited'), errors: rows.filter((r) => ['u0', 'u1', 'u2', 'u2v', 'u3'].some((v) => r[v].outcome === 'error')).length } };
}

if (isChild()) runChild(retypeJob);
