// 1A-2 Task 3 수정 1차 B4 — 판정기 탐색 결과의 검증(이 실험에 쓰지 않았던 글꼴 집안).
// exp12b-matcher.mjs validate 가 불러 쓴다. 규칙·허용 오차는 아래에 먼저 고정해 커밋하고, 그 뒤에 검증 글꼴을 받아 측정한다.

// ---------- 고정(검증 글꼴을 받기·재기 전, 2026-12-03) ----------
// 탐색(exp12b explore)에서 조건을 만족한 허용 오차 [6, 8]‰ 의 중앙값 규칙(chooseTol)으로 고른 값.
export const CHOSEN_TOL = 6; // ‰ em
// 검증 판정: CHOSEN_TOL 하나에서, 검증 집합의 "같은 디자인 다른 파일" 쌍 모두 모양 점수 ≥ 0.95 이고
// "이웃 굵기·다른 글꼴" 쌍 모두 < 0.5 이면 VALIDATED, 아니면 NOT VALIDATED(어긋난 쌍을 적는다). 거리·이동량·점수는 explore 와 같은 함수.
// 검증 집합(받을 수 있는 것만, 공식 배포처):
//   1. 나눔명조 — Apple 판 대 Google Fonts 판은 탐색에서 이미 쟀으므로 판정에서 뺀다. 새 쌍만: 이웃 굵기 ExtraBold(Apple, GF).
//   2. Noto Serif KR(noto-cjk) 대 Source Han Serif K(adobe-fonts), 이웃 굵기.
//   3. IBM Plex Sans KR — 판·형식이 다른 정적 파일 둘(공식 저장소 판과 Google Fonts 판 등), 이웃 굵기.
//   4. 그 밖의 한글 글꼴 하나(공식 배포처에서 형식이 다른 파일을 구할 수 있는 것, 예: SUIT 의 OTF/TTF), 이웃 굵기.
//   집안마다 fixture PDF 를 LibreOffice 로 만들어(이 PC 에 설치하지 않고 전용 fontconfig) PDF 쪽 윤곽을 얻는다.
//   "다른 글꼴" 후보는 탐색과 같은 풀(Pretendard, 나눔고딕, AppleSDGothicNeo, AppleMyungjo, 나눔명조, Noto Sans KR)에서 집안과 다른 것.
// 후보표(파일)는 받은 뒤 아래 VALIDATION 에 적되, 재기 전에 적고 바꾸지 않는다.
// (2026-12-03 22:0x, 검증 글꼴을 받고 fixture 를 만든 뒤·재기 전에 적음)
import { join } from 'node:path';
import { ROOT } from '../lib/targets.mjs';
import { ext, sys, FIXTURE_PDF, GROUP_KO } from '../lib/exp12-candidates.mjs';
import { pdfGlyphOutlinesDetailed, mergeOutlines } from '../lib/pdf-outline.mjs';
import { openFace, charDistances, clearFaceCache } from '../lib/font-match.mjs';

const C = (group, spec) => ({ group, spec });
const P4 = (id) => join(ROOT, 'spike/fixtures/pdf4', `${id}.pdf`);
export const VALIDATION = () => [
  { id: 'ko-nanummyeongjo', pdf: FIXTURE_PDF('ko-nanummyeongjo'), note: '탐색과 겹치는 집안 — 새 쌍(ExtraBold)만', cands: [
    C('same', sys('NanumMyeongjo')),
    C('neighbor', sys('NanumMyeongjoExtraBold')), C('neighbor', ext('gf-nanummyeongjo-extrabold')),
  ] },
  { id: 'ko-notoserifkr', pdf: P4('ko-notoserifkr'), cands: [
    C('same', ext('noto-cjk-notoserifkr-regular')),
    C('variant', ext('source-han-serif-kr-regular')),
    C('neighbor', ext('noto-cjk-notoserifkr-medium')), C('neighbor', ext('noto-cjk-notoserifkr-light')), C('neighbor', ext('noto-cjk-notoserifkr-semibold')),
    C('neighbor', ext('source-han-serif-kr-medium')), C('neighbor', ext('source-han-serif-kr-light')),
    C('other', sys('NanumMyeongjo')), C('other', sys('AppleMyungjo')), C('other', ext('noto-cjk-notosanskr-regular')), C('other', sys('Pretendard-Regular')),
  ] },
  { id: 'ko-ibmplexsanskr', pdf: P4('ko-ibmplexsanskr'), cands: [
    C('same', ext('ibm-plex-sans-kr-1.1.0-otf-regular')),
    C('variant', ext('ibm-plex-sans-kr-1.1.0-ttf-hinted-regular')), C('variant', ext('ibm-plex-sans-kr-1.1.0-ttf-unhinted-regular')), C('variant', ext('gf-ibmplexsanskr-regular')),
    C('neighbor', ext('ibm-plex-sans-kr-1.1.0-otf-medium')), C('neighbor', ext('ibm-plex-sans-kr-1.1.0-otf-light')),
    C('neighbor', ext('gf-ibmplexsanskr-medium')), C('neighbor', ext('gf-ibmplexsanskr-light')),
    C('other', sys('Pretendard-Regular')), C('other', sys('NanumGothic')), C('other', sys('AppleSDGothicNeo-Regular')), C('other', ext('noto-cjk-notosanskr-regular')),
  ] },
  { id: 'ko-suit', pdf: P4('ko-suit'), cands: [
    C('same', ext('suit-2.0.5-otf-regular')),
    C('variant', ext('suit-2.0.5-ttf-regular')), C('variant', ext('suit-2.0.3-otf-regular')),
    C('neighbor', ext('suit-2.0.5-otf-medium')), C('neighbor', ext('suit-2.0.5-otf-light')),
    C('other', sys('Pretendard-Regular')), C('other', sys('NanumGothic')), C('other', sys('AppleSDGothicNeo-Regular')), C('other', ext('noto-cjk-notosanskr-regular')),
  ] },
];

export async function validate({ measurePairB, step5bVerdict, report, neighborMargin, save, TOLS_B }) {
  const pairs = [];
  for (const fx of VALIDATION()) {
    const t0 = Date.now();
    const d = await pdfGlyphOutlinesDetailed(fx.pdf);
    const pdfMap = mergeOutlines(d.fonts);
    console.log(`  [${fx.id}] PDF 쪽 ${d.meta.map((m) => `${m.format}(${m.name}, ${m.chars}글자)`).join(' + ')}; 문자 ${pdfMap.size}; 읽기 문제 ${d.problems.length}`);
    for (const c of fx.cands) {
      const entry = openFace(c.spec);
      const rows = charDistances(pdfMap, entry);
      const m = measurePairB(pdfMap, entry, rows);
      pairs.push({ fixture: fx.id, group: c.group, label: c.spec.label, ...m });
    }
    clearFaceCache();
    console.log(`  [${fx.id}] ${Date.now() - t0}ms`);
  }
  const all = step5bVerdict(pairs);
  report('검증', pairs, all);
  const nm = neighborMargin(pairs);
  const at = step5bVerdict(pairs, [CHOSEN_TOL]).perTol[CHOSEN_TOL];
  const sameBad = pairs.filter((p) => p.group === 'same' && (TOLS_B.some((t) => p.shape[t] !== 1) || Math.abs(p.dx) > 0.5 || Math.abs(p.dy) > 0.5));
  console.log(`대조 같은 파일: ${sameBad.length ? 'ERROR ' + sameBad.map((p) => `${p.fixture}/${p.label}`).join(',') : 'PASS(모든 허용 오차 1, 이동 0.5‰ 안)'}`);
  const wrong = pairs.map((p) => (p.fixture === 'ko-suit' && p.label === 'NanumGothic' ? { ...p, group: 'variant' } : p));
  const ctl = step5bVerdict(wrong, [CHOSEN_TOL]).perTol[CHOSEN_TOL];
  console.log(`양성 대조(나눔고딕을 SUIT variant 로): ${ctl.ok ? 'ERROR 통과함' : 'PASS(불통과)'}`);
  const verdict = sameBad.length || ctl.ok ? 'ERROR' : at.ok ? 'VALIDATED' : 'NOT VALIDATED';
  console.log(`\n검증 판정(${CHOSEN_TOL}‰): ${verdict}${at.ok ? '' : `; 0.95 미만 variant [${at.badVariant.join(', ')}]; 0.5 이상 이웃·다른 [${at.badWrong.join(', ')}]`}`);
  save('validate', { chosenTol: CHOSEN_TOL, verdict, at, perTolAll: all, neighborMargin: nm.table, pairs });
  if (verdict !== 'VALIDATED') process.exitCode = 1;
}

// ---------- 수정 2차: 판을 맞춘 Serif 쌍(조사, 위 B4 판정은 바꾸지 않음) ----------
// 재검토 지적: 위 ko-notoserifkr 의 Noto Serif KR 은 Version 1.001, Source Han Serif KR 은 2.003 — 주 판이 다르다.
// 같은 규칙·같은 CHOSEN_TOL 로, 판이 같은 Noto Serif KR 2.003(릴리스 Serif2.003)으로 만든 fixture 에서 다시 잰다.
// 후보표(재기 전에 적음, 2026-12-03 22:3x): 1.001 은 '같은 이름·주 판이 다른 글꼴'로 따로 적고 판정 집계에 넣지 않는다.
export const MATCHED = () => [
  { id: 'ko-notoserifkr2003', pdf: P4('ko-notoserifkr2003'), cands: [
    C('same', ext('noto-serif-kr-2.003-regular')),
    C('variant', ext('source-han-serif-kr-regular')),
    C('oldversion', ext('noto-cjk-notoserifkr-regular')),
    C('neighbor', ext('noto-serif-kr-2.003-medium')), C('neighbor', ext('noto-serif-kr-2.003-light')),
    C('neighbor', ext('source-han-serif-kr-medium')), C('neighbor', ext('source-han-serif-kr-light')),
    C('other', sys('NanumMyeongjo')), C('other', sys('AppleMyungjo')), C('other', ext('noto-cjk-notosanskr-regular')), C('other', sys('Pretendard-Regular')),
  ] },
];

export async function validateMatched({ measurePairB, step5bVerdict, report, save, TOLS_B }) {
  const pairs = [];
  for (const fx of MATCHED()) {
    const d = await pdfGlyphOutlinesDetailed(fx.pdf);
    const pdfMap = mergeOutlines(d.fonts);
    console.log(`  [${fx.id}] PDF 쪽 ${d.meta.map((m) => `${m.format}(${m.name}, ${m.chars}글자)`).join(' + ')}; 읽기 문제 ${d.problems.length}`);
    for (const c of fx.cands) {
      const entry = openFace(c.spec);
      const m = measurePairB(pdfMap, entry, charDistances(pdfMap, entry));
      pairs.push({ fixture: fx.id, group: c.group, label: c.spec.label, ...m });
    }
    clearFaceCache();
  }
  const main = pairs.filter((p) => p.group !== 'oldversion');
  report('판을 맞춘 Serif', main, step5bVerdict(main));
  const at = step5bVerdict(main, [CHOSEN_TOL]).perTol[CHOSEN_TOL];
  for (const p of pairs.filter((x) => x.group === 'oldversion' || x.group === 'variant')) {
    const big = p.rows.filter((r) => r.dShape > CHOSEN_TOL).map((r) => `${r.ch} ${r.dShape > 50 ? '>50' : r.dShape.toFixed(1)}`);
    console.log(`  ${p.group === 'variant' ? 'Source Han Serif KR 2.003' : 'Noto Serif KR 1.001(같은 이름·다른 주 판)'}: 모양 점수 ${CHOSEN_TOL}‰ ${p.shape[CHOSEN_TOL].toFixed(4)}, 이동 (${p.dx}, ${p.dy}), ${CHOSEN_TOL}‰ 넘는 글자 ${big.length}: ${big.join(', ')}`);
  }
  const sameBad = main.filter((p) => p.group === 'same' && (TOLS_B.some((t) => p.shape[t] !== 1) || Math.abs(p.dx) > 0.5 || Math.abs(p.dy) > 0.5));
  console.log(`대조 같은 파일: ${sameBad.length ? 'ERROR' : 'PASS'}`);
  console.log(`판을 맞춘 경우(${CHOSEN_TOL}‰, 조사 — B4 판정은 그대로): ${at.ok ? '조건 만족' : '조건 불만족'}; variant 최소 ${at.minVariant.toFixed(4)}, 이웃·다른 최대 ${at.maxWrong.toFixed(4)}; [${at.badVariant.join(', ')}] [${at.badWrong.join(', ')}]`);
  save('matched', { chosenTol: CHOSEN_TOL, at, sameControl: sameBad.length ? 'ERROR' : 'PASS', pairs });
}
