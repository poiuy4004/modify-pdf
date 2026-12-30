// 1A-2 Task 3 수정 1차 C — variant 사이에 실제 모양 차이가 있는 글자를 그 variant 파일로 넣어 보고, 글자 거리와 눈에 보이는지를 함께 적는다.
// 사용: node spike/exp/exp12c-insert.mjs
//   C1: 라틴 낱말 'Contract2'(t, 2, C, c, r, a — Source Han Sans↔Noto Sans KR 차이 글자, Pretendard TTF 에서 가장 먼 'a')를
//       원래 문서에 없는 자리('Hello')에 넣는다. fixture: spike/fixtures/pdf4/lat-*.pdf (make-fixtures4.mjs).
//   C2: 검증 집합(B4)의 variant 로 한글 두 글자('기간'→'해지')를 넣는다. fixture: spike/fixtures/pdf4/ko-*.pdf.
// 편집·판정은 Step 6 과 같은 lib/exp12-edit.mjs(세 엔진 judgeSpan + 위치 + 비교 그림). 판정 없음(표), 눈 확인은 칸(엔진)별로 EYE 에 적는다.
// 대조(기대 고정): same(fixture 를 만든 파일)은 기준, neighbor(이웃 굵기)는 일부러 틀린 양성 대조 — 세 엔진 모두 VISIBLE 이어야 함(아니면 ERROR).
// 판정은 두 번: (가) 정답 = LibreOffice 가 만든 -new.pdf(Step 6 과 같음), (나) 정답 = 같은 fixture 의 same 편집 결과.
// (나)는 편집기 자체의 차이(커닝을 적용하지 않음 등)를 빼고 '다른 파일을 썼기 때문에' 생긴 차이만 본다.
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR, ROOT } from '../lib/targets.mjs';
import { ext, GROUP_KO } from '../lib/exp12-candidates.mjs';
import { openFace, emDistance, glyphEm } from '../lib/font-match.mjs';
import { filledDistance } from '../lib/filled-shape.mjs';
import { pdfGlyphOutlinesDetailed } from '../lib/pdf-outline.mjs';
import { makeEdit, judgeEdit, JUDGE_ENGINES } from '../lib/exp12-edit.mjs';

const dir = join(OUT_DIR, 'exp12', 'insert');
const P4 = (id) => join(ROOT, 'spike/fixtures/pdf4', `${id}.pdf`);
const LAT = { find: 'Hello', replace: 'Contract2' }, KO = { find: '기간', replace: '해지' };
const E = (part, fixture, words, group, spec, same) => ({ part, fixture, words, group, spec, same });
export const EDITS = () => {
  const nS = ext('noto-cjk-notosanskr-regular'), pS = ext('pretendard-1.3.9-otf-regular');
  const nf = ext('noto-cjk-notoserifkr-regular'), ib = ext('ibm-plex-sans-kr-1.1.0-otf-regular'), su = ext('suit-2.0.5-otf-regular');
  return [
    E('C1', 'lat-notosanskr', LAT, 'same', nS, nS),
    E('C1', 'lat-notosanskr', LAT, 'variant', ext('source-han-sans-kr-regular'), nS),
    E('C1', 'lat-notosanskr', LAT, 'variant', ext('source-han-sans-k-regular'), nS),
    E('C1', 'lat-notosanskr', LAT, 'neighbor', ext('noto-cjk-notosanskr-medium'), nS),
    E('C1', 'lat-pretendard', LAT, 'same', pS, pS),
    E('C1', 'lat-pretendard', LAT, 'variant', ext('pretendard-1.3.9-ttf-regular'), pS),
    E('C1', 'lat-pretendard', LAT, 'variant', ext('pretendard-1.3.8-otf-regular'), pS),
    E('C1', 'lat-pretendard', LAT, 'neighbor', ext('pretendard-1.3.9-ttf-medium'), pS),
    E('C2', 'ko-notoserifkr', KO, 'same', nf, nf),
    E('C2', 'ko-notoserifkr', KO, 'variant', ext('source-han-serif-kr-regular'), nf),
    E('C2', 'ko-notoserifkr', KO, 'neighbor', ext('noto-cjk-notoserifkr-medium'), nf),
    E('C2', 'ko-ibmplexsanskr', KO, 'same', ib, ib),
    E('C2', 'ko-ibmplexsanskr', KO, 'variant', ext('ibm-plex-sans-kr-1.1.0-ttf-hinted-regular'), ib),
    E('C2', 'ko-ibmplexsanskr', KO, 'variant', ext('ibm-plex-sans-kr-1.1.0-ttf-unhinted-regular'), ib),
    E('C2', 'ko-ibmplexsanskr', KO, 'variant', ext('gf-ibmplexsanskr-regular'), ib),
    E('C2', 'ko-ibmplexsanskr', KO, 'neighbor', ext('ibm-plex-sans-kr-1.1.0-otf-medium'), ib),
    E('C2', 'ko-suit', KO, 'same', su, su),
    E('C2', 'ko-suit', KO, 'variant', ext('suit-2.0.5-ttf-regular'), su),
    E('C2', 'ko-suit', KO, 'variant', ext('suit-2.0.3-otf-regular'), su),
    E('C2', 'ko-suit', KO, 'neighbor', ext('suit-2.0.5-otf-medium'), su),
  ];
};
// 비교 그림(spike/out/exp12/insert/sheets/<태그>-all.png, 행 = poppler, mac, pdfjs)을 열어 본 결과. 키 `${태그}:${엔진}`.
// 2026-12-03 수정 1·2차: 아래 칸은 실제로 그림을 열어 본 것만 적는다. (가)=-all.png(정답 LibreOffice), (나)=--vsSame-all.png(정답 same 편집).
// 수정 2차: 엔진(행)마다 따로 적는다. see = 결과·정답 칸을 나란히 본 판단, 뒤 설명 = 차이 칸에 보인 것.
const eyeRow = (tag, rows) => Object.fromEntries(Object.entries(rows).map(([en, see]) => [`${tag}:${en}`, { see }]));
export const EYE = {
  ...eyeRow('lat-notosanskr--noto-cjk-notosanskr-regular', {
    poppler: "보임(위치) — (가) 'n' 과 'act2' 가 진한 빨강: 커닝을 안 넣어 밀림, 글자 모양은 같음",
    mac: "보임(위치) — (가) 'act2' 진한 빨강",
    pdfjs: "보임(위치) — (가) 'o' 테두리와 'act2' 빨강",
  }),
  // C1 Noto Sans KR 문서에 Source Han Sans 로 'Contract2'. (가)는 커닝 차이로 덮이므로 (나)(--vsSame) 그림으로 봄.
  ...eyeRow('lat-notosanskr--source-han-sans-kr-regular', {
    poppler: '구별 못 함(나) — t 아래 꼬리와 2 아래에 빨간 점 몇 개, C 끝에 점 하나',
    mac: '구별 못 함(나) — 작은 그림에서 t·2 아래 점',
    pdfjs: '구별 못 함(나) — t 꼬리·2 바닥·C 위 끝에 점, poppler 보다 조금 많음',
  }),
  ...eyeRow('lat-notosanskr--source-han-sans-k-regular', {
    poppler: '구별 못 함(나) — KR 그림과 같은 자리(t·2·C)에 점',
    mac: '구별 못 함(나) — t·2 아래 점 두어 개',
    pdfjs: '구별 못 함(나) — t 꼬리·2 바닥 점',
  }),
  // C1 Pretendard 문서. poppler (가)의 빨강은 same 행(1.3.9 OTF)에도 똑같이 있음(A4).
  ...eyeRow('lat-pretendard--pretendard-1.3.9-ttf-regular', {
    poppler: "구별 못 함 — 모든 글자 테두리 점선, 'ct2' 가 짙음",
    mac: "구별 못 함 — 작은 그림에서 테두리 점선, '2' 만 짙음",
    pdfjs: "구별 못 함 — 테두리 점선, 'a' 가 짙음(2.7‰)",
  }),
  ...eyeRow('lat-pretendard--pretendard-1.3.8-otf-regular', {
    poppler: "구별 못 함 — 'n','t','a','2' 진한 빨강이지만 same 행과 같은 모양(임베딩 차이)",
    mac: "구별 못 함 — '2' 만 빨강",
    pdfjs: "구별 못 함 — 'a' 테두리만 빨강",
  }),
  // C2 '해지'.
  ...eyeRow('ko-notoserifkr--source-han-serif-kr-regular', { poppler: '구별 못 함 — 빨강 없음', mac: '구별 못 함 — 작은 그림에도 빨강 없음', pdfjs: '구별 못 함 — 빨강 없음, 회색 칸만' }),
  ...eyeRow('ko-ibmplexsanskr--ibm-plex-sans-kr-1.1.0-ttf-hinted-regular', { poppler: '구별 못 함 — ㅎ 의 ㅇ 과 ㅈ 꼭지에 가는 점선', mac: '구별 못 함 — ㅈ 위에 점 하나', pdfjs: '구별 못 함 — ㅇ 왼쪽·ㅈ 대각선에 점선' }),
  ...eyeRow('ko-ibmplexsanskr--ibm-plex-sans-kr-1.1.0-ttf-unhinted-regular', { poppler: '구별 못 함 — hinted 와 같은 자리 점선', mac: '구별 못 함 — ㅈ 위 점 하나', pdfjs: '구별 못 함 — ㅇ·ㅈ 점선' }),
  ...eyeRow('ko-ibmplexsanskr--gf-ibmplexsanskr-regular', { poppler: '구별 못 함 — ㅇ 고리와 ㅈ 꼭지 점선', mac: '구별 못 함 — 점 하나', pdfjs: '구별 못 함 — ㅇ·ㅈ 가는 점선' }),
  ...eyeRow('ko-suit--suit-2.0.5-ttf-regular', { poppler: '구별 못 함 — ㅇ 고리·ㅈ 대각선 점선', mac: '구별 못 함 — ㅇ·ㅈ 작은 점', pdfjs: '구별 못 함 — ㅇ 고리 점선, ㅈ 끝 점' }),
  ...eyeRow('ko-suit--suit-2.0.3-otf-regular', { poppler: '구별 못 함 — 빨강 없음', mac: '구별 못 함 — 빨강 없음(작은 그림)', pdfjs: '구별 못 함 — 빨강 없음' }),
};

const tagOf = (e) => `${e.fixture}--${e.spec.label}`.replace(/[^A-Za-z0-9가-힣@.-]+/g, '_');
const f2 = (v) => (v === undefined || v === null ? '-' : !Number.isFinite(v) ? '∞' : v > 50 ? '>50' : v.toFixed(2));

// 넣은 글자마다: 결과 PDF 안 윤곽과 후보 글리프(넣은 것이 맞는가), 원래 파일 글리프와의 거리(윤곽선·칠한 모양, ‰), 전진폭(‰).
async function insertedChars(e, out) {
  // 새로 넣은 폰트 = 결과 PDF 의 폰트 중 원래 fixture 에 없던 이름(PDF.js 폰트 이름 기준).
  const before = new Set((await pdfGlyphOutlinesDetailed(P4(e.fixture))).meta.map((m) => m.name));
  const d = await pdfGlyphOutlinesDetailed(out);
  const added = d.meta.filter((m) => !before.has(m.name)).map((m) => m.key);
  const orig = openFace(e.same).face, cand = openFace(e.spec).face;
  const res = {};
  const inserted = new Map(); // 글자 → 새 폰트 안 윤곽(실제로 넣힌 글리프; 편집기의 글자 모양 바꿈 기능이 적용된 결과일 수 있음)
  for (const ch of new Set(e.words.replace)) {
    const has = added.map((k) => [k, d.fonts.get(k)]).filter(([, m]) => m?.get(ch)?.length);
    if (has.length === 1) inserted.set(ch, has[0][1].get(ch));
    const go = glyphEm(orig, orig.glyphForCodePoint(ch.codePointAt(0))), gc = glyphEm(cand, cand.glyphForCodePoint(ch.codePointAt(0)));
    res[ch] = {
      inPdf: has.length === 1 ? emDistance(has[0][1].get(ch), gc) : null,
      contour: emDistance(go, gc, { stopAbove: 50 }), filled: filledDistance(go, gc, { stopAbove: 50 }),
      advCand: (cand.glyphForCodePoint(ch.codePointAt(0)).advanceWidth / cand.unitsPerEm) * 1000,
      advOrig: (orig.glyphForCodePoint(ch.codePointAt(0)).advanceWidth / orig.unitsPerEm) * 1000,
    };
  }
  return { res, inserted };
}
// 실제로 넣힌 글리프끼리(이 편집 대 같은 fixture 의 same 편집): 윤곽선·칠한 모양 거리(‰). 한쪽에 없으면 null.
function insertedVsSame(ins, sameIns) {
  const out = {};
  for (const [ch, a] of ins) { const b = sameIns?.get(ch); out[ch] = b ? { contour: emDistance(a, b, { stopAbove: 50 }), filled: filledDistance(a, b, { stopAbove: 50 }) } : null; }
  return out;
}

const sd = join(dir, 'sheets');
rmSync(dir, { recursive: true, force: true });
mkdirSync(sd, { recursive: true });
const data = [], checks = [], sameOut = {}, sameIns = {};
for (const e of EDITS()) {
  const tag = tagOf(e), out = join(dir, `${tag}.pdf`);
  const row = { part: e.part, fixture: e.fixture, group: e.group, label: e.spec.label, tag, words: e.words };
  try {
    Object.assign(row, await makeEdit({ fixturePdf: P4(e.fixture), spec: e.spec, type3: false }, out, e.words));
    const ic = await insertedChars(e, out);
    row.chars = ic.res;
    if (e.group === 'same') sameIns[e.fixture] = ic.inserted;
    else row.glyphVsSame = insertedVsSame(ic.inserted, sameIns[e.fixture]);
    const j = await judgeEdit(tag, out, P4(`${e.fixture}-new`), sd, e.words.replace);
    row.pos = j.pos; row.cells = j.cells; row.stacked = j.stacked;
    if (e.group === 'same') sameOut[e.fixture] = out;
    else {
      const k = await judgeEdit(`${tag}--vsSame`, out, sameOut[e.fixture], sd, e.words.replace);
      row.vsSame = { pos: k.pos, cells: k.cells, stacked: k.stacked };
    }
  } catch (err) { row.error = String(err.stack ?? err); }
  data.push(row);
  const cells = row.cells ? JUDGE_ENGINES.map((en) => { const c = row.cells[en]; const eye = EYE[`${tag}:${en}`]; return `${en} ${c.verdict}${c.spanLimits?.length ? `[${c.spanLimits}]` : ''}${c.positionSuspect ? ' 위치의심' : ''}${eye ? ` 눈:${eye.see}` : ''}`; }).join(' | ') : '';
  const chs = row.chars ? Object.entries(row.chars).filter(([, v]) => v.filled > 1 || v.contour > 1 || Math.abs(v.advCand - v.advOrig) > 0.5).map(([ch, v]) => `${ch} 윤곽선 ${f2(v.contour)} 칠한 ${f2(v.filled)} 폭 ${v.advCand.toFixed(1)}/${v.advOrig.toFixed(1)}`).join('; ') || '모든 글자 1‰ 이하·폭 같음' : '';
  const worst = row.chars ? Math.max(...Object.values(row.chars).map((v) => v.filled)) : null;
  const inPdfV = row.chars ? Object.values(row.chars).map((v) => v.inPdf).filter((v) => v !== null) : [];
  const inPdfMax = inPdfV.length ? Math.max(...inPdfV) : null, inPdfMissing = row.chars ? Object.values(row.chars).length - inPdfV.length : 0;
  const gv = row.glyphVsSame ? ` | 넣힌 글리프 대 기준 편집 ${Object.entries(row.glyphVsSame).map(([ch, v]) => `${ch} ${v ? f2(v.filled) : '-'}`).join(' ')}` : '';
  const vs = row.vsSame?.cells ? ` | 기준 편집 대비: 위치 ${row.vsSame.pos.error ?? row.vsSame.pos.maxDistPt.toFixed(4) + 'pt'}, ${JUDGE_ENGINES.map((en) => `${en} ${row.vsSame.cells[en]?.verdict}`).join(', ')}` : '';
  console.log(`${e.part} ${e.fixture.padEnd(17)} ${GROUP_KO[e.group].padEnd(12)} ${e.spec.label.padEnd(42)} | 넣은 글자 최대 칠한 거리 ${f2(worst)}‰ (새 폰트 안 윤곽↔후보 최대 ${f2(inPdfMax)}, 새 폰트에 없는 글자 ${inPdfMissing}) | 위치 ${row.pos ? (row.pos.error ?? `최대 ${row.pos.maxDistPt.toFixed(4)}pt`) : '-'} | ${cells}${vs}${gv} | ${chs}${row.error ? ' | ERROR ' + row.error.split('\n')[0] : ''}`);
}
for (const r of data) {
  if (r.error || r.pos?.error) { checks.push({ name: r.tag, status: 'ERROR', detail: r.error ?? r.pos.error }); continue; }
  const vis = JUDGE_ENGINES.map((en) => r.cells[en].verdict);
  if (vis.includes('ERROR')) { checks.push({ name: r.tag, status: 'ERROR', detail: vis.join(',') }); continue; }
  if (r.group === 'neighbor') {
    const vv = JUDGE_ENGINES.map((en) => r.vsSame?.cells?.[en]?.verdict);
    checks.push({ name: `양성 대조 ${r.tag}: 두 정답 모두 세 엔진 VISIBLE`, status: [...vis, ...vv].every((v) => v === 'VISIBLE') ? 'PASS' : 'ERROR', detail: `${vis.join(',')} / 기준 편집 대비 ${vv.join(',')}` });
    continue;
  }
  // same 행은 기준(대조)이라 눈 확인을 요구하지 않는다. 다만 도구가 VISIBLE 이면 이유를 봐야 하므로 요구한다.
  const missing = r.group === 'same' && !vis.includes('VISIBLE') ? [] : JUDGE_ENGINES.filter((en) => !EYE[`${r.tag}:${en}`]);
  const vsv = r.vsSame?.cells ? `; 기준 편집 대비 ${JUDGE_ENGINES.map((en) => `${en} ${r.vsSame.cells[en]?.verdict}`).join(', ')}` : '';
  checks.push({ name: `${r.group} ${r.tag}`, status: missing.length ? 'NEEDS_EYE' : 'INFO', detail: `도구 ${JUDGE_ENGINES.map((en, k) => `${en} ${vis[k]}`).join(', ')}${vsv}; 위치 ${r.pos.maxDistPt.toFixed(4)}pt ${r.pos.ok ? 'ok' : '초과'}; 눈 ${JUDGE_ENGINES.map((en) => `${en} ${EYE[`${r.tag}:${en}`]?.see ?? '-'}`).join(', ')}` });
}
for (const c of checks) console.log(`${c.status} ${c.name}: ${c.detail}`);
const p = join(OUT_DIR, 'exp12', 'results-c.json');
writeFileSync(p, JSON.stringify({ at: new Date().toISOString(), checks, data }, null, 1));
const tally = {};
for (const c of checks) tally[c.status] = (tally[c.status] ?? 0) + 1;
console.log(`results-c.json: ${JSON.stringify(tally)}`);
if (checks.some((c) => ['ERROR', 'NEEDS_EYE'].includes(c.status))) process.exitCode = 1;
