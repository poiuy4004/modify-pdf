// M2.2 Task 6 Step 3·4: 폭 변경 fixture 14건을 합친 엔진으로. 판정 ①②③③b③c⑤⑥(exp15 와 같은 함수·문턱), 양성 대조 = 밀기 끔.
import { join } from 'node:path';
import { cases, FONT, kernFont, TOL_FOLLOW, TOL_PEN, TOL_POPPLER } from '../exp/exp15-width-change.mjs';
import { textCheck, wordCountCheck, fontCount, lineOf, followerCheck, penCheck, popplerCheck, pixelCheck } from '../lib/width-check.mjs';
import { editFile } from './m2-file-edit.mjs';

async function checks(c, out, dir, tag, extraFonts) {
  const L = await lineOf(c.src, c.find);
  const k = {
    text: textCheck(out, c.truth), pixel: pixelCheck(c.src, out, c.truth, L.y, L.em, L.height, dir, tag),
    follow: await followerCheck(out, c.truth, L.y, c.replace, TOL_FOLLOW), pen: await penCheck(out, c.truth, L.y, c.replace, TOL_PEN),
    poppler: popplerCheck(out, c.truth, L.height - L.y, TOL_POPPLER), words: wordCountCheck(out, c.truth, [c.find, c.replace]),
    fonts: { result: fontCount(out), want: fontCount(c.src) + extraFonts },
  };
  const fails = [];
  if (!k.text.ok) fails.push('① 글');
  if (!k.pixel.ok) fails.push(`② 줄 밖 ${k.pixel.outside}화소`);
  if (!k.follow.ok) fails.push(`③ ${k.follow.error ?? `${k.follow.maxFollowerPt.toFixed(4)}pt`}`);
  if (!k.pen.ok) fails.push(`③b ${k.pen.error ?? 'pen'}`);
  if (!k.poppler.ok) fails.push(`③c ${k.poppler.error ?? `${k.poppler.maxPt.toFixed(4)}pt`}`);
  if (k.fonts.result !== k.fonts.want) fails.push(`⑤ 폰트 ${k.fonts.result}≠${k.fonts.want}`);
  if (!k.words.ok) fails.push('⑥ 횟수');
  return { fails, follow: k.follow.maxFollowerPt ?? null, word: k.follow.maxNewWordPt ?? null, pen: k.pen, poppler: k.poppler.maxPt ?? null, followOk: k.follow.ok };
}

export async function runT6(dir) {
  const rows = [];
  for (const c of cases()) {
    const row = { group: c.group, tag: c.tag, find: c.find, replace: c.replace };
    const font = FONT[kernFont[c.id]];
    try {
      const out = join(dir, `t6-${c.tag}.pdf`);
      const e = await editFile({ src: c.src, out, find: c.find, replace: c.replace, font });
      row.path = e.res.path; row.flags = e.res.flags; row.newFont = e.res.newFont?.kind ?? null; row.shiftPt = e.res.report.shiftPt ?? 0;
      row.how = (e.res.report.spacingPairs ?? []).map((x) => x.how);
      Object.assign(row, await checks(c, out, dir, `t6-${c.tag}`, row.newFont ? 1 : 0));
      row.status = row.fails.length ? 'FAIL' : 'PASS';
    } catch (e) { row.status = e.code ? 'REFUSED' : 'ERROR'; row.fails = [`${e.code ?? ''} ${String(e.message ?? e).slice(0, 160)}`]; }
    try {
      const out = join(dir, `t6-${c.tag}-noshift.pdf`);
      const e = await editFile({ src: c.src, out, find: c.find, replace: c.replace, font, opts: { shift: false } });
      const k = await checks(c, out, dir, `t6-${c.tag}-noshift`, e.res.newFont ? 1 : 0);
      row.controlDetected = !k.followOk;
    } catch (e) { row.controlDetected = null; row.controlError = `${e.code ?? ''} ${String(e.message ?? e).slice(0, 120)}`; }
    rows.push(row);
    console.log(`${row.status} t6 ${c.group} ${c.tag} ${c.find}→${c.replace} 길 ${row.path ?? '-'} 새 조각 ${row.newFont ?? '-'} 표시 ${row.flags?.join(',') || '-'} d ${row.shiftPt?.toFixed?.(3) ?? '-'}pt | ③ ${row.follow?.toFixed?.(4) ?? '-'} 새 낱말 ${row.word?.toFixed?.(4) ?? '-'} ③c ${row.poppler?.toFixed?.(4) ?? '-'} | 대조 검출 ${row.controlDetected} | ${row.fails.join(' / ')}`);
  }
  const brief = rows.filter((r) => r.group !== 'extra');
  console.log(`t6 브리프 대상 ${brief.length}: 통과 ${brief.filter((r) => r.status === 'PASS').length}, 양성 대조 검출 ${brief.filter((r) => r.controlDetected === true).length}/${brief.length} | 추가: ${rows.filter((r) => r.group === 'extra').map((r) => `${r.tag} ${r.status}`).join(', ')}`);
  return rows;
}
