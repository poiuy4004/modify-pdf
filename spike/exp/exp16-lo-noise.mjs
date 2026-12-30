// 1A-2 Task 6 수정 1차 E: LibreOffice 정답의 위치 잡음 바닥. 사용: node spike/exp/exp16-lo-noise.mjs
// 판정 없음(측정). 미리 정한 측정(측정 전에 커밋):
//  (a) 같은 원고 두 번: out/width-src/*.fodt(LibreOffice 로 만든 base 6개)를 두 번 따로 변환해, 두 결과끼리와
//      커밋된 pdf2 정답과 글자 원점 최대 차(pt)를 잰다.
//  (b) 한 낱말만 다른 원고 사이: (base, wide)·(base, narrow) 쌍(LibreOffice 4종 + kern)에서
//      - 편집 줄의 편집점 앞 글자, 다른 줄 글자: 원점 차
//      - 편집 줄의 편집점 뒤 글자: 중앙값 이동(d)을 뺀 나머지 차 = 앞뒤 글자 사이 간격의 흔들림(③ 이 보는 잡음)
//  (c) 검토 확인 사실 다시 보기: w-kern-base·w-kern-wide 의 줄 글자 사이 실효 조정값(1/1000 em, TJ 숫자 + 위치 이동 포함).
// 결과로 0.05pt·0.1pt 문턱이 잡음 바닥에 대해 어디 있는지 적는다.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR, ROOT } from '../lib/targets.mjs';
import { ourGlyphs } from '../lib/width-check.mjs';

const P2 = join(ROOT, 'spike/fixtures/pdf2');
const dir = join(OUT_DIR, 'exp16');
const blank = (t) => /^[\s\u0000-\u001f]*$/.test(t);
const nb = async (p) => (await ourGlyphs(p)).glyphs.filter((g) => !blank(g.text));
const lines = (gs) => { const m = new Map(); for (const g of gs) { const k = Math.round(g.o[1] * 2) / 2; if (!m.has(k)) m.set(k, []); m.get(k).push(g); } return [...m.values()].map((l) => l.sort((a, b) => a.o[0] - b.o[0])); };
const dist = (a, b) => Math.hypot(a.o[0] - b.o[0], a.o[1] - b.o[1]);

export async function sameTwice() {
  const FONTCONFIG_FILE = process.env.FONTCONFIG_FILE ?? '/opt/homebrew/etc/fonts/fonts.conf';
  const src = join(OUT_DIR, 'width-src');
  const bases = readdirSync(src).filter((f) => f.endsWith('-base.fodt')).map((f) => join(src, f));
  const outs = [join(dir, 'conv1'), join(dir, 'conv2')];
  for (const o of outs) { mkdirSync(o, { recursive: true }); execFileSync('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', o, ...bases], { stdio: 'ignore', env: { ...process.env, FONTCONFIG_FILE } }); }
  const rows = [];
  for (const b of bases) {
    const name = b.split('/').at(-1).replace('.fodt', '.pdf');
    const [g1, g2, gc] = [await nb(join(outs[0], name)), await nb(join(outs[1], name)), await nb(join(P2, name))];
    const md = (x, y) => (x.length !== y.length ? Infinity : Math.max(0, ...x.map((g, k) => dist(g, y[k]))));
    rows.push({ name, n: g1.length, run1VsRun2: md(g1, g2), run1VsCommitted: md(g1, gc) });
  }
  return rows;
}

// 편집 줄 찾기: base 와 변형에서 글자열이 다른 줄
export async function onePairNoise(basePdf, varPdf) {
  const A = lines(await nb(basePdf)), B = lines(await nb(varPdf));
  if (A.length !== B.length) return { error: `줄 수 다름 ${A.length}/${B.length}` };
  const out = { otherLinesMax: 0, before: [], afterResid: [], d: null };
  for (let i = 0; i < A.length; i++) {
    const a = A[i], b = B[i];
    const ta = a.map((g) => g.text).join(''), tb = b.map((g) => g.text).join('');
    if (ta === tb) { for (let k = 0; k < a.length; k++) out.otherLinesMax = Math.max(out.otherLinesMax, dist(a[k], b[k])); continue; }
    let p = 0; while (p < a.length && p < b.length && a[p].text === b[p].text) p++;
    let s = 0; while (s < a.length - p && s < b.length - p && a[a.length - 1 - s].text === b[b.length - 1 - s].text) s++;
    for (let k = 0; k < p; k++) out.before.push(dist(a[k], b[k]));
    const dx = []; for (let j = 1; j <= s; j++) dx.push(b[b.length - j].o[0] - a[a.length - j].o[0]);
    const sorted = [...dx].sort((x, y) => x - y); const med = sorted[Math.floor(sorted.length / 2)];
    out.d = med; out.afterResid = dx.map((v) => Math.abs(v - med)); out.after = s; out.line = `${ta} → ${tb}`;
  }
  return out;
}

// 줄 글자 사이 실효 조정값(1/1000 em): 다음 원점 − (원점 + 전진폭), 부호는 TJ 숫자와 같게(−).
export async function lineAdjusts(pdf, lineIndex = 0) {
  const gs = (await ourGlyphs(pdf)).glyphs;
  const L = lines(gs).sort((a, b) => b[0].o[1] - a[0].o[1])[lineIndex];
  return L.slice(0, -1).map((g, k) => ({ pair: g.text + L[k + 1].text, adj: Number((-(L[k + 1].o[0] - g.o[0] - g.adv) / g.em * 1000).toFixed(2)) }));
}

const stats = (xs) => { const s = [...xs].sort((a, b) => a - b); return xs.length ? { n: xs.length, max: s.at(-1), p50: s[Math.floor(s.length / 2)], over005: xs.filter((v) => v > 0.05).length, over01: xs.filter((v) => v > 0.1).length } : { n: 0 }; };

if (import.meta.url === `file://${process.argv[1]}`) {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const res = { twice: await sameTwice(), pairs: [], adjusts: {} };
  for (const r of res.twice) console.log(`(a) ${r.name.padEnd(30)} 글자 ${r.n} | 변환1↔변환2 최대 ${r.run1VsRun2.toFixed(4)}pt | 변환1↔커밋 정답 ${r.run1VsCommitted.toFixed(4)}pt`);
  const all = { before: [], after: [], other: [] };
  for (const id of ['ko-nanumgothic', 'ko-nanummyeongjo', 'ko-pretendard', 'en-times', 'kern']) {
    for (const v of id === 'kern' ? ['wide'] : ['wide', 'narrow']) {
      const r = await onePairNoise(join(P2, `w-${id}-base.pdf`), join(P2, `w-${id}-${v}.pdf`));
      res.pairs.push({ id, v, ...r });
      all.before.push(...r.before); all.after.push(...r.afterResid); all.other.push(r.otherLinesMax);
      console.log(`(b) ${`${id}-${v}`.padEnd(24)} 앞 글자 ${JSON.stringify(stats(r.before))} | 뒤 글자(d ${r.d?.toFixed(4)} 뺀 나머지) ${JSON.stringify(stats(r.afterResid))} | 다른 줄 최대 ${r.otherLinesMax.toFixed(4)} | ${r.line}`);
    }
  }
  console.log(`(b) 합: 앞 ${JSON.stringify(stats(all.before))} 뒤 ${JSON.stringify(stats(all.after))} 다른 줄 최대 ${Math.max(...all.other).toFixed(4)}`);
  for (const f of ['w-kern-base', 'w-kern-wide']) { res.adjusts[f] = await lineAdjusts(join(P2, `${f}.pdf`)); console.log(`(c) ${f}: ${res.adjusts[f].map((x) => `${x.pair}:${x.adj}`).join(' ')}`); }
  writeFileSync(join(dir, 'results.json'), JSON.stringify(res, null, 1));
}
