// M3 사후 보충(본 실행 결과를 본 뒤 만든 것 — m3-report.md 에 "사후"로 적음): R1·R2 가 받아들인 "다른 판" 쌍에서
// 문서에 없던 글자(새로 넣을 글자)가 두 판 사이에 실제로 다른가. 같은 파일(문서를 만든 판)과 다른 판 글꼴을 글자마다 견준다.
// 견줄 글자: 한글 완성형 11,172자 + 기본 라틴(U+0021–U+007E). 기준은 0.1 절과 같은 문턱(폭 1.0/1000 em, 윤곽 2‰ em).
// 사용: cd spike && node exp4/m3-diffver.mjs     (쌍마다 자식 프로세스, RSS 상한 4GiB, 시간 상한 600초, 한 번에 하나)
// 출력: spike/out/exp4/m3/diffver.json
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/targets.mjs';
import { inChild, isChild, runChild } from '../exp2/lib/child.mjs';
import { resolveCand } from './m3-judge-core.mjs';

const RANGES = [[0xac00, 0xd7a3], [0x21, 0x7e]];

async function childMain(job) {
  const { openFace, glyphEm, emDistance } = await import('../lib/font-match.mjs');
  const { dropDegenerate, SAME_FILE_RULE: R } = await import('../lib/same-file-judge.mjs');
  const a = openFace(await resolveCand(job.same)).face, b = openFace(await resolveCand(job.other)).face;
  const ka = 1000 / a.unitsPerEm, kb = 1000 / b.unitsPerEm;
  const res = { both: 0, bothEmpty: 0, onlyOne: 0, widthDiff: 0, outlineDiff: 0, anyDiff: 0, examples: [], byRange: {} };
  for (const [lo, hi] of RANGES) {
    const br = (res.byRange[lo.toString(16)] = { both: 0, anyDiff: 0 });
    for (let cp = lo; cp <= hi; cp++) {
      const ga = a.glyphForCodePoint(cp), gb = b.glyphForCodePoint(cp);
      const ha = ga && ga.id !== 0, hb = gb && gb.id !== 0;
      if (!ha && !hb) continue;
      if (ha !== hb) { res.onlyOne++; continue; }
      res.both++; br.both++;
      const wd = Math.abs(ga.advanceWidth * ka - gb.advanceWidth * kb);
      const pa = dropDegenerate(glyphEm(a, ga)), pb = dropDegenerate(glyphEm(b, gb));
      const ia = pa.some((s) => s[0] === 'M'), ib = pb.some((s) => s[0] === 'M');
      if (!ia && !ib) res.bothEmpty++; // 두 판 모두 빈 글리프(SUIT 는 드문 음절을 빈 글리프로 둔다) — 같은 것으로 센다
      const d = !ia && !ib ? 0 : ia && ib ? emDistance(pa, pb, { stopAbove: 50 }) : Infinity;
      const wBad = wd > R.WIDTH_TOL, oBad = d > R.OUTLINE_TOL;
      if (wBad) res.widthDiff++;
      if (oBad) res.outlineDiff++;
      const ch = String.fromCodePoint(cp);
      if (wBad || oBad) { res.anyDiff++; br.anyDiff++; if (res.examples.length < 12) res.examples.push({ ch, widthDiff: +wd.toFixed(2), outline: Number.isFinite(d) ? +d.toFixed(2) : 'Infinity' }); }
    }
  }
  for (const ch of ['해', '지', 'J', 'U', 'M', 'B', 'O']) {
    const ga = a.glyphForCodePoint(ch.codePointAt(0)), gb = b.glyphForCodePoint(ch.codePointAt(0));
    if (ga?.id && gb?.id) res[`insert_${ch}`] = { widthDiff: +Math.abs(ga.advanceWidth * ka - gb.advanceWidth * kb).toFixed(2), outline: +emDistance(dropDegenerate(glyphEm(a, ga)), dropDegenerate(glyphEm(b, gb)), { stopAbove: 50 }).toFixed(2) };
  }
  return res;
}

if (isChild()) runChild(childMain);
else {
  const judge = JSON.parse(readFileSync(join(OUT_DIR, 'exp4/m3/judge.json'), 'utf8'));
  const pairs = [];
  for (const d of judge.docs) {
    const same = d.rows.find((r) => r.group === 'same' || r.group === 'same-assumed');
    for (const r of d.rows.filter((x) => x.group === 'diffver' && (x.R1?.verdict === 'accept' || x.R2?.verdict === 'accept'))) pairs.push({ doc: d.id, same: same.cand, other: r.cand, R1: r.R1.verdict, R2: r.R2.verdict });
  }
  const out = [];
  for (const p of pairs) {
    const r = await inChild(new URL(import.meta.url).href, p, { timeoutMs: 600_000 });
    out.push({ ...p, ...r });
    console.log(`${p.doc.padEnd(20)} ${p.same.slice(1).join(':')} ↔ ${p.other.slice(1).join(':')} (R1 ${p.R1}, R2 ${p.R2}): ${r.error ? `ERROR ${r.error}` : `두 판 모두 있는 글자 ${r.both}(둘 다 빈 글리프 ${r.bothEmpty}), 다른 글자 ${r.anyDiff}(폭 ${r.widthDiff}, 윤곽 ${r.outlineDiff}), 한쪽에만 ${r.onlyOne} | 한글 ${r.byRange.ac00.anyDiff}/${r.byRange.ac00.both}, 라틴 ${r.byRange['21'].anyDiff}/${r.byRange['21'].both} | 해 ${JSON.stringify(r.insert_해 ?? null)} 지 ${JSON.stringify(r.insert_지 ?? null)} | 예 ${r.examples.slice(0, 4).map((e) => `${e.ch}(${e.widthDiff},${e.outline}‰)`).join(' ')}`} | RSS ${(r.watchedMaxRss / 2 ** 20).toFixed(0)}MB`);
  }
  writeFileSync(join(OUT_DIR, 'exp4/m3/diffver.json'), JSON.stringify(out, null, 1));
}
