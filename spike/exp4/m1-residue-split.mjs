// M1 ⓕ 사후 분류(결과를 본 뒤 더함 — 판정 기준 아님). 편집 표본에서 ⓕ "실패" 로 나온 편집마다, 원본 쪽의 내용 스트림을 하나씩
// 검색했을 때 찾은 횟수(ownScan)가 쪽 내용 전체를 이어 붙여 센 횟수(origPage)보다 적은지 본다. 적으면 패턴이 스트림 경계에 걸려
// 원본 파일 검색이 덜 센 것이고(편집 뒤 한 스트림으로 합쳐지면 다 보인다), 그 편집은 ⓕ 판정 불가로 분류한다.
// 쪽 밖 스트림(다른 쪽·트리 밖 쪽 객체 등)에서 같은 패턴이 나온 곳도 함께 적는다.
// 실행(spike/ 에서, m1-measure.mjs edits 뒤): node exp4/m1-residue-split.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument, PDFArray, PDFName } from '@cantoo/pdf-lib';
import { pageCtx, wordGlyphs } from './m1-edit-steps.mjs';
import { runGlyphBytes } from '../lib/edit-same-code.mjs';
import { scanPdfBytes, countSub } from '../lib/residue-search.mjs';
import { M1_DIR, PUBLIC, sampleWords } from './m1-measure.mjs';
import { resVerdict } from './m1-report.mjs';

const dir = join(M1_DIR, 'edits');
const rows = readdirSync(dir).flatMap((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')).rows);
const fails = rows.filter((r) => r.eqw?.applied && resVerdict(r.eqw.j) === 'fail');
// 행에는 글자 열쇠가 없어 표본(같은 파일·쪽·낱말)에서 찾는다. 같은 낱말이 둘이면 둘 다 같은 쪽 같은 열쇠 순서로 짝짓는다.
const W = sampleWords(), used = new Set();
const keyOf = (r) => { const i = W.findIndex((w, k) => !used.has(k) && w.file === r.file && w.page === r.page && w.text === r.text); used.add(i); return W[i].key; };
const docs = new Map();
let split = 0;
for (const r of fails) {
  if (!docs.has(r.file)) { const buf = readFileSync(join(PUBLIC, r.file)); docs.set(r.file, { doc: await PDFDocument.load(buf), scan: scanPdfBytes(buf) }); }
  const { doc, scan } = docs.get(r.file);
  const c = pageCtx(doc, r.page);
  const gl = wordGlyphs(c, { key: keyOf(r) });
  const cont = doc.getPage(r.page - 1).node.get(PDFName.of('Contents'));
  const own = new Set((cont instanceof PDFArray ? cont.asArray() : [cont]).map((x) => x.objectNumber));
  const verdicts = [];
  for (const res of r.eqw.j.residue.filter((x) => x.edited !== x.expected)) {
    // 이 패턴을 만든 조각: 원래 쪽 내용 안 횟수가 같은 조각을 찾는다(조각별 패턴은 m1-edit-word.mjs 의 oldPatterns 와 같은 규칙).
    let found = null;
    for (const ri of new Set(gl.map((g) => g.ri))) {
      const run = gl.find((g) => g.ri === ri).run;
      const bytes = runGlyphBytes(c.parsed.ops[run.opIndex], c.fonts.get(run.font));
      const newChars = [...r.eqw.chars];
      const gis = gl.filter((g, k) => g.ri === ri && g.text !== newChars[k]).map((g) => g.gi);
      if (!gis.length) continue;
      const pat = Buffer.concat(bytes.slice(Math.min(...gis), Math.max(...gis) + 1).map((b) => Buffer.from(b)));
      let ownScan = 0; const other = [];
      for (const s of scan.streams) if (s.shown) { const n = countSub(s.shown, pat); if (n) own.has(s.objNum) ? (ownScan += n) : other.push(`${s.objNum}:${n}`); }
      if (ownScan + other.reduce((a, x) => a + +x.split(':')[1], 0) === res.orig) { found = { ownScan, other }; break; }
    }
    verdicts.push({ ...res, ...(found ?? {}), splitUndercount: found ? found.ownScan < res.origPage : null });
  }
  const isSplit = verdicts.every((v) => v.splitUndercount);
  if (isSplit) split++;
  console.log(`${r.file} p${r.page} "${r.text}" 쪽 내용 스트림 ${own.size}개 →`, verdicts.map((v) => `origPage ${v.origPage} ownScan ${v.ownScan} 쪽 밖 [${v.other?.join(' ')}]`).join(' | '), isSplit ? '⇒ 스트림 경계(판정 불가)' : '⇒ 설명 안 됨');
}
console.log(`ⓕ 실패 ${fails.length}건 중 스트림 경계로 원본 검색이 덜 센 것 ${split}건`);
