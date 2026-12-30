// M3 "같은 파일" 판정의 공통 부분: 후보 글꼴 찾기, 문서 하나(자식 프로세스 안)에서 PDF 폰트 × 후보를 R0·R1·R2 로 판정.
// m3-judge.mjs(고정 대조 쌍)와 m3-rerun.mjs(사용자 폴더 재실행)가 함께 쓴다.
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT } from '../lib/targets.mjs';
import { pdfGlyphTable } from '../lib/pdf-glyph-table.mjs';
import { judgeSameFile } from '../lib/same-file-judge.mjs';
import { openFace, clearFaceCache } from '../lib/font-match.mjs';
import { tildePath } from '../lib/sys-font-index.mjs';

// 후보 → openFace 의 spec. ['sys', ps] 는 fc-list 의 첫 파일, ['ext', id, extra] 는 fonts-ext(sha256 대조), ['file', 경로, ps?] 는 그대로.
export async function resolveCand(c) {
  if (c[0] === 'sys') {
    const out = execFileSync('fc-list', [`:postscriptname=${c[1]}`, 'file'], { encoding: 'utf8' });
    const files = [...new Set(out.split('\n').filter(Boolean).map((l) => l.replace(/:\s*$/, '').trim()))];
    if (!files.length) throw new Error(`이 PC 에 없는 글꼴: ${c[1]}`);
    return { label: c[1], file: files[0], ps: c[1], nFiles: files.length };
  }
  if (c[0] === 'ext') { const { ext } = await import('../lib/exp12-candidates.mjs'); return ext(c[1], c[2] ?? {}); }
  if (c[0] === 'file') return { label: `${c[1].split('/').pop()}${c[2] ? `#${c[2]}` : ''}`, file: c[1], ps: c[2] };
  throw new Error(`모르는 후보 꼴: ${JSON.stringify(c)}`);
}

// 일부러 틀린 양성 대조용: 모든 글리프의 진행폭에 +2/1000 em 를 더한 얼굴(판정기가 거절할 수 있음을 보임).
export function widthShifted(face, units = 2) {
  const d = (units * face.unitsPerEm) / 1000;
  const shift = (g) => (g && g.id !== 0 ? Object.create(g, { advanceWidth: { value: g.advanceWidth + d } }) : g);
  return { unitsPerEm: face.unitsPerEm, numGlyphs: face.numGlyphs, glyphForCodePoint: (cp) => shift(face.glyphForCodePoint(cp)), getGlyph: (id) => shift(face.getGlyph(id)) };
}

// PDF 폰트 고르기: fontHint 가 있으면 이름에 그것이 든 폰트, 없으면 글자가 가장 많은 폰트.
export function pickFont(table, fontHint) {
  const fonts = table.fonts.filter((f) => f.glyphs.length);
  if (fontHint) return fonts.find((f) => (f.name ?? '').replace(/^[A-Z]{6}\+/, '') === fontHint) ?? fonts.find((f) => (f.name ?? '').includes(fontHint)) ?? null;
  return fonts.sort((a, b) => b.glyphs.length - a.glyphs.length)[0] ?? null;
}

const brief = (r) => ({ verdict: r.verdict, why: r.why, compared: r.compared, missing: r.missing, unreadable: r.unreadable, byCid: r.byCid, rescued: r.rescued, widthMaxDiff: r.widthMaxDiff, outlineMax: r.outlineMax, widthFailCount: r.widthFailCount, outlineFailCount: r.outlineFailCount, outlineFails: r.outlineFails.slice(0, 6), widthFails: r.widthFails.slice(0, 6), missingKeys: r.missingKeys.slice(0, 6) });

// 자식 프로세스 안: job = { pdf(절대 경로), font?, cands: [[집단, 후보]], maxPages?, controls? }
export async function judgeDocJob(job) {
  const t0 = performance.now();
  const table = await pdfGlyphTable(job.pdf, { maxPages: job.maxPages ?? 5 });
  const f = pickFont(table, job.font);
  if (!f) return { error: `판정할 PDF 폰트 없음(${job.font ?? '가장 큰 폰트'})`, fonts: table.fonts.map((x) => x.name) };
  const pdfFont = { name: f.name, subtype: f.subtype, encoding: f.encoding, identity: f.identity, type3: f.type3, glyphs: f.glyphs.length, inked: f.glyphs.filter((g) => g.path.length).length, withUnicode: f.glyphs.filter((g) => g.unicode).length };
  const rows = [];
  for (const [group, cand] of job.cands) {
    const row = { group, cand };
    try {
      const spec = await resolveCand(cand);
      Object.assign(row, { label: spec.label, file: tildePath(spec.file), nFiles: spec.nFiles });
      const t1 = performance.now();
      const face = openFace(spec).face;
      row.faceGlyphs = face.numGlyphs;
      for (const rule of ['R0', 'R1', 'R2']) row[rule] = brief(judgeSameFile(f, face, { rule }));
      row.ms = Math.round(performance.now() - t1);
      if (job.controls && (group === 'same' || group === 'same-assumed')) {
        row.ctlShift = judgeSameFile(f, widthShifted(face), { rule: 'R1' }).verdict; // 기대: reject
        row.ctlRepeat = judgeSameFile(f, face, { rule: 'R1' }).verdict === row.R1.verdict; // 기대: true
      }
    } catch (e) { row.error = String(e.message ?? e).slice(0, 300); }
    clearFaceCache();
    rows.push(row);
  }
  return { pdfFont, otherFonts: table.fonts.filter((x) => x !== f).map((x) => `${x.name}(${x.glyphs.length})`), problems: table.problems.slice(0, 5), rows, ms: Math.round(performance.now() - t0) };
}

export const repoPath = (p) => (p.startsWith('/') ? p : resolve(join(ROOT, p)));
