// 1A-2 Task 6 수정 1차 F: 직렬화기 수정(be32246) 전 결과물에서 토큰이 붙었는지와 그 영향.
// 사용: node spike/exp/exp17-serializer-glue.mjs collect   — 새 명령을 끼워 넣는 실험들을 glue-hook 과 함께 다시 돌려,
//                                                          수정 전 직렬화기라면 붙여 썼을 자리를 모은다(out/exp17/glue-<실험>.json)
//       node spike/exp/exp17-serializer-glue.mjs compare <옛 out 폴더> — 수정 전 코드(git show 4eddc74 로 꺼낸 사본)로 만든
//                                                          결과물과 지금 결과물을 같은 이름끼리 poppler(pdftotext -raw)·PDF.js 펜 원점으로 견준다
// 미리 정한 분류(측정 전 커밋): 붙은 자리의 문법 — 새 명령의 첫 글자나 앞 명령의 끝 글자가 PDF 구분자( ( ) < > [ ] { } / % )나
//   공백이면 '유효'(토큰 경계가 그대로), 아니면 '무효'(두 토큰이 하나로 읽힘: 예 'Tf' + '5 0 Td' → 'Tf5').
//   영향: 무효 자리가 있는 실험만 옛 결과물을 견준다. 글(pdftotext -raw)이 같고 PDF.js 펜 원점이 모두 0.001pt 안이면 '영향 없음'.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { OUT_DIR, ROOT } from '../lib/targets.mjs';
import { pdfjsPenGlyphs } from '../lib/pdfjs-pen.mjs';
import { PDFJS_DIR } from '../lib/pdfjs-data.mjs';

export const RUNS = [
  ['exp2-roundtrip'], ['exp4-replace-existing'], ['exp5-add-font'], ['exp7-deleted-content'], ['exp8-encryption'],
  ['exp11-type3-insert', 'step3'], ['exp12-font-variants', 'step6'], ['exp12c-insert'], ['exp12e-kern'], ['exp12f-single'],
];
const dir = join(OUT_DIR, 'exp17');
const DELIM = new Set([...'()<>[]{}/% \n\r\t\f\0']);
export const glueValid = (g) => DELIM.has(g.prevTail.at(-1)) || DELIM.has(g.next[0]);

function collect() {
  mkdirSync(dir, { recursive: true });
  const summary = [];
  for (const [e, ...args] of RUNS) {
    const log = join(dir, `glue-${e}.json`);
    let exit = 0;
    try { execFileSync('node', ['--import', join(ROOT, 'spike/exp/glue-hook.mjs'), join(ROOT, 'spike/exp', `${e}.mjs`), ...args], { stdio: 'ignore', env: { ...process.env, GLUE_LOG: log }, cwd: ROOT, timeout: 1800000 }); } catch (err) { exit = err.status ?? 'err'; }
    const g = existsSync(log) ? JSON.parse(readFileSync(log, 'utf8')) : null;
    const kinds = {};
    for (const x of g ?? []) { const k = `${glueValid(x) ? '유효' : '무효'} '${x.prevTail.split(/\s/).at(-1)}'+'${x.next.split(' ')[0]}'`; kinds[k] = (kinds[k] ?? 0) + 1; }
    summary.push({ e, args, exit, sites: g?.length ?? null, invalid: g ? g.filter((x) => !glueValid(x)).length : null, kinds });
    console.log(`${e} ${args.join(' ')} (exit ${exit}): 붙었을 자리 ${g?.length ?? '기록 없음'}, 무효 ${g ? g.filter((x) => !glueValid(x)).length : '-'} ${JSON.stringify(kinds)}`);
  }
  writeFileSync(join(dir, 'collect.json'), JSON.stringify(summary, null, 1));
}

async function pen(pdf) {
  const task = getDocument({ data: new Uint8Array(readFileSync(pdf)), cMapUrl: `${PDFJS_DIR}cmaps/`, standardFontDataUrl: `${PDFJS_DIR}standard_fonts/`, wasmUrl: `${PDFJS_DIR}wasm/`, verbosity: 0, fontExtraProperties: true });
  const doc = await task.promise; const out = [];
  for (let p = 1; p <= doc.numPages; p++) out.push(...(await pdfjsPenGlyphs(await doc.getPage(p))).map((g) => ({ p, u: g.unicode, o: g.origin })));
  await task.destroy(); return out;
}
async function compare(oldOut, subdirs) {
  const rows = [];
  for (const sd of subdirs) {
    const a = join(oldOut, sd), b = join(OUT_DIR, sd);
    if (!existsSync(a)) { console.log(`옛 결과 없음: ${a}`); continue; }
    for (const f of readdirSync(a).filter((x) => x.endsWith('.pdf'))) {
      const pa = join(a, f), pb = join(b, f);
      if (!existsSync(pb)) continue;
      const row = { file: relative(oldOut, pa), sameBytes: readFileSync(pa).equals(readFileSync(pb)) };
      const t = (p) => { try { return execFileSync('pdftotext', ['-raw', p, '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return `ERR ${e.status}`; } };
      const ws = (p) => { try { execFileSync('pdftotext', [p, '/dev/null'], { stdio: ['ignore', 'ignore', 'pipe'] }); return ''; } catch (e) { return String(e.stderr); } };
      row.sameText = t(pa) === t(pb);
      const [ga, gb] = [await pen(pa), await pen(pb)];
      row.glyphs = [ga.length, gb.length];
      row.maxPenPt = ga.length === gb.length ? Math.max(0, ...ga.map((g, k) => (g.u === gb[k].u ? Math.hypot(g.o[0] - gb[k].o[0], g.o[1] - gb[k].o[1]) : Infinity))) : Infinity;
      row.popplerStderrOld = execFileSync('sh', ['-c', `pdftotext "${pa}" /dev/null 2>&1 || true`], { encoding: 'utf8' }).trim().slice(0, 200);
      row.effect = row.sameText && row.maxPenPt <= 0.001 ? '영향 없음' : '다름';
      void ws;
      rows.push(row);
      console.log(`${row.effect} ${row.file} 바이트같음 ${row.sameBytes} 글같음 ${row.sameText} 글자 ${row.glyphs} 펜 최대 ${row.maxPenPt} ${row.popplerStderrOld ? '| 옛 poppler: ' + row.popplerStderrOld : ''}`);
    }
  }
  writeFileSync(join(dir, 'compare.json'), JSON.stringify(rows, null, 1));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv[2] === 'collect') collect();
  else if (process.argv[2] === 'compare') await compare(process.argv[3], process.argv.slice(4));
  else console.log('collect | compare <옛 out> <하위 폴더…>');
}
