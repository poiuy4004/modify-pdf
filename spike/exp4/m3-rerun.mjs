// M3 6번: 사용자가 상용 글꼴이 깔린 PC 에서(또는 글꼴 파일과 문서를 넣은 폴더로) 같은 측정을 다시 돌리는 스크립트.
// 문서의 PDF 폰트마다 이름이 맞는 후보 글꼴(폴더의 글꼴 파일, 선택하면 설치된 글꼴)을 "같은 파일" 규칙 R0·R1·R2 로 판정하고,
// 후보 글꼴의 문서 삽입 허용 표시(OS/2 fsType)를 함께 적는다. 실행 안내: spike/exp4/M3-README.md
// 사용: cd spike && node exp4/m3-rerun.mjs <입력 폴더> [--system] [--no-r2] [--pages N] [--out <출력 폴더>]
//   <입력 폴더>/docs/*.pdf   — 문서(한컴·Word 에서 PDF 로 저장한 것 등)
//   <입력 폴더>/fonts/*      — 글꼴 파일(.ttf .otf .ttc .otc .woff .woff2). Windows 라면 C:\Windows\Fonts 에서 복사해 둔다
//   --system  이 PC 에 설치된 글꼴도 후보로(fc-list 가 있는 macOS·Linux 에서만)
// 출력(기본 spike/out/exp4/m3/rerun-<폴더 이름>/): rerun.json, rerun.md
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, basename, resolve } from 'node:path';
import * as fontkit from '@cantoo/fontkit';
import { OUT_DIR } from '../lib/targets.mjs';
import { inChild, isChild, runChild } from '../exp2/lib/child.mjs';
import { pdfGlyphTable } from '../lib/pdf-glyph-table.mjs';
import { judgeSameFile } from '../lib/same-file-judge.mjs';
import { openFace, clearFaceCache } from '../lib/font-match.mjs';
import { readFsType, describeFsType } from '../lib/sfnt-os2.mjs';
import { listSystemFaces, matchFontName, tildePath } from '../lib/sys-font-index.mjs';

const MAX_CANDS = 12;

// 자식: 문서 하나. job = { pdf, pool: [{ file, ps, families, index }], maxPages, r2 }
async function childMain(job) {
  const table = await pdfGlyphTable(job.pdf, { maxPages: job.maxPages });
  const fonts = [];
  for (const f of table.fonts.filter((x) => x.glyphs.length)) {
    const row = { name: f.name, subtype: f.subtype, identity: f.identity, glyphs: f.glyphs.length, withUnicode: f.glyphs.filter((g) => g.unicode).length, cands: [] };
    row.missingFile = f.missingFile || (!f.type3 && !f.embedded);
    // 내장되지 않은 폰트는 PDF.js 가 대체 글꼴로 그린 모양이 나온다 — 같은 파일 판정의 대상이 아니다(표본 재실행에서 찾음)
    if (row.missingFile) { row.note = '내장되지 않은 폰트 — 판정 대상 아님(PDF 안에 견줄 원본 모양이 없다)'; fonts.push(row); continue; }
    if (f.type3 && !f.name) { row.note = 'Type 3, 이름 없음 — 이름으로 후보를 고를 수 없다(모양으로 찾기는 이 스크립트 범위 밖)'; fonts.push(row); continue; }
    const m = matchFontName(f.name ?? '', job.pool);
    const seen = new Set();
    const cands = [...m.ps.map((c) => ['ps', c]), ...m.family.map((c) => ['family', c])].filter(([, c]) => { const k = `${c.file}#${c.ps}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, MAX_CANDS);
    if (!cands.length) row.note = '이름이 맞는 후보 글꼴 없음';
    for (const [by, c] of cands) {
      const cr = { by, ps: c.ps, file: tildePath(c.file) };
      try {
        const face = openFace({ file: c.file, ps: c.ps }).face;
        for (const rule of job.r2 ? ['R0', 'R1', 'R2'] : ['R0', 'R1']) { const r = judgeSameFile(f, face, { rule }); cr[rule] = { verdict: r.verdict, why: r.why, compared: r.compared, missing: r.missing, widthMaxDiff: r.widthMaxDiff, outlineMax: r.outlineMax, rescued: r.rescued }; }
        const fs = readFsType(readFileSync(c.file), (c.index ?? 0) & 0xffff); // fc-list 의 가변 인스턴스는 index 위 16비트에 인스턴스 번호
        cr.fsType = fs ? { raw: fs.raw, ...describeFsType(fs.raw, fs.version) } : null;
      } catch (e) { cr.error = String(e.message ?? e).slice(0, 200); }
      clearFaceCache();
      row.cands.push(cr);
    }
    row.accepted = row.cands.filter((c) => (c.R2 ?? c.R1)?.verdict === 'accept').map((c) => c.ps); // R2(--no-r2 면 R1) — m3-report.md 6 절의 권장 규칙
    fonts.push(row);
  }
  return { fonts, problems: table.problems.slice(0, 5) };
}

// 폴더의 글꼴 파일 → 얼굴 목록(.ttc 는 얼굴마다). 읽지 못한 파일은 이유와 함께.
function folderFaces(dir) {
  const out = [], bad = [];
  let files = [];
  try { files = readdirSync(dir).filter((f) => /\.(ttf|otf|ttc|otc|woff2?|dfont)$/i.test(f)); } catch { return { faces: out, bad: [`글꼴 폴더 없음: ${dir}`] }; }
  for (const f of files) {
    const file = resolve(dir, f);
    try {
      const top = fontkit.create(readFileSync(file));
      (top.fonts ?? [top]).forEach((face, index) => out.push({ file, index, ps: face.postscriptName, families: [face.familyName].filter(Boolean), styles: [face.subfamilyName].filter(Boolean) }));
    } catch (e) { bad.push(`${f}: ${String(e.message).slice(0, 80)}`); }
  }
  return { faces: out, bad };
}

if (isChild()) runChild(childMain);
else {
  const args = process.argv.slice(2);
  const input = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--pages' && args[args.indexOf(a) - 1] !== '--out');
  if (!input) { console.error('사용: node exp4/m3-rerun.mjs <입력 폴더> [--system] [--no-r2] [--pages N] [--out <출력 폴더>]'); process.exit(2); }
  const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
  const maxPages = Number(opt('--pages') ?? 5);
  const outDir = resolve(opt('--out') ?? join(OUT_DIR, 'exp4/m3', `rerun-${basename(resolve(input))}`));
  mkdirSync(outDir, { recursive: true });
  const docsDir = join(resolve(input), 'docs');
  const { faces: fFaces, bad } = folderFaces(join(resolve(input), 'fonts'));
  const pool = [...fFaces, ...(args.includes('--system') ? listSystemFaces() : [])];
  const docs = readdirSync(docsDir).filter((f) => f.toLowerCase().endsWith('.pdf')).sort();
  console.log(`문서 ${docs.length}개, 후보 얼굴 ${pool.length}개(폴더 ${fFaces.length}${args.includes('--system') ? ' + 설치된 글꼴' : ''})${bad.length ? `, 읽지 못한 글꼴 ${bad.length}: ${bad.join(' / ')}` : ''}`);
  const results = [];
  for (const d of docs) {
    const r = await inChild(new URL(import.meta.url).href, { pdf: join(docsDir, d), pool, maxPages, r2: !args.includes('--no-r2') }, { timeoutMs: 600_000 });
    results.push({ doc: d, ...r, pool: undefined });
    console.log(`\n## ${d}${r.error ? ` ERROR ${r.error.split('\n')[0]}` : ''}${r.timedOut ? ' 시간 초과' : ''}${r.rssExceeded ? ' 메모리 상한 초과' : ''}`);
    for (const f of r.fonts ?? []) {
      console.log(`  ${f.name ?? '(이름 없음)'} ${f.subtype}${f.identity ? '/Identity' : ''} 글자 ${f.glyphs}${f.note ? ` — ${f.note}` : ''}`);
      for (const c of f.cands) console.log(`    ${c.by.padEnd(6)} ${c.ps.padEnd(32)} ${c.error ? `ERROR ${c.error}` : `R0 ${c.R0.verdict} R1 ${c.R1.verdict}${c.R2 ? ` R2 ${c.R2.verdict}` : ''} (비교 ${c.R1.compared}, 없음 ${c.R1.missing}, 폭 최대 차 ${c.R1.widthMaxDiff.toFixed(2)}, 윤곽 최대 ${typeof c.R1.outlineMax === 'number' ? c.R1.outlineMax.toFixed(2) : c.R1.outlineMax}‰) fsType ${c.fsType ? `${c.fsType.usage}${c.fsType.noSubsetting ? '+부분집합 금지' : ''}${c.fsType.bitmapOnly ? '+비트맵만' : ''} → 편집 문서에 넣기 ${c.fsType.embedForEdit ? '가능' : '불가'}` : '읽지 못함'}`}`);
    }
  }
  // 요약: 문서마다 "내장된 모든 PDF 폰트가 같은 파일을 찾음" 인가
  const summary = results.map((r) => { const all = r.fonts ?? []; const fs = all.filter((f) => !f.missingFile); const ok = fs.filter((f) => f.accepted?.length).length; return { doc: r.doc, fonts: fs.length, notEmbedded: all.length - fs.length, sameFileFound: ok, allCovered: fs.length > 0 && ok === fs.length, error: r.error ?? null }; });
  writeFileSync(join(outDir, 'rerun.json'), JSON.stringify({ at: new Date().toISOString(), input: basename(resolve(input)), maxPages, poolFaces: pool.length, badFonts: bad, summary, results }, null, 1));
  const md = ['# M3 재실행 결과', '', `입력 폴더: ${basename(resolve(input))}, 앞 ${maxPages}쪽, 후보 얼굴 ${pool.length}`, '', '| 문서 | 내장 PDF 폰트 수 | 비내장(판정 안 함) | 같은 파일(R2, --no-r2 면 R1)을 찾은 폰트 | 모두 덮임 |', '|---|---:|---:|---:|---|',
    ...summary.map((s) => `| ${s.doc} | ${s.fonts} | ${s.notEmbedded} | ${s.sameFileFound} | ${s.error ? `오류: ${s.error.split('\n')[0]}` : s.allCovered ? '예' : '아니오'} |`), '',
    '폰트별 판정은 rerun.json 의 results[].fonts[].cands[] (R0·R1·R2 판정, 비교 글자 수, 폭·윤곽 최대 차, fsType).'];
  writeFileSync(join(outDir, 'rerun.md'), md.join('\n'));
  console.log(`\n${md.slice(4).join('\n')}\n\n결과: ${tildePath(outDir)}/rerun.json, rerun.md`);
}
