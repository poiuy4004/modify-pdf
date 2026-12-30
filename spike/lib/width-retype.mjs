// Task 6 수정 1차 A3: "지우고 다시 치기". 실제 문서 줄의 낱말을 엔진의 새 글자 경로로 같은 글자열로 다시 찍고,
// 결과 글자 원점을 원본(그 프로그램이 조판한 정답)과 견준다.
// 낱말 고르기(측정 전 고정): 쪽 내용 흐름의 줄(pageLines)마다, 빈칸이나 구획 틈(≥ 1em)으로 나뉜 토막 중
//   빈칸 아닌 글자 2개 이상·표시 있는 글자 없음·같은 구획 안에 뒤 글자가 1개 이상 있는 토막이 후보.
//   문서마다 쪽 순서·줄 순서·토막 순서로 센 후보 중 STRIDE 번째마다(OFFSET 부터) 고르고, 문서당 PER_DOC 개까지.
import { loadPdf, readPageContent, writePageContent, savePdf } from './pdf-io.mjs';
import { parseContent, serializeContent } from './content-stream.mjs';
import { pageFonts } from './font-info.mjs';
import { extractRuns, extractPageRuns } from './text-run.mjs';
import { replaceSpan } from './edit.mjs';
import { flatGlyphs, isBlank, scaleOf, SEGMENT_GAP_EM } from './edit-width.mjs';
import { pageLines, pageSpacing, pageSpacingV2 } from './spacing-model.mjs';
import { pageAnnotRects } from './edit-context.mjs';

export const STRIDE = 5, OFFSET = 2, PER_DOC = 12;

// 한 쪽의 후보 토막: [{ glyphs, followers }]
export function candidateWords(runs) {
  const G = flatGlyphs(runs);
  const out = [];
  for (const L of pageLines(G)) {
    // 구획으로 자르기
    const segs = [[]];
    L.forEach((g, i) => {
      if (i > 0) { const p = L[i - 1]; if (Math.abs(g.o[0] - (p.o[0] + p.adv)) >= SEGMENT_GAP_EM * p.run.size * scaleOf(p.run)) segs.push([]); }
      segs.at(-1).push(g);
    });
    for (const seg of segs) {
      let tok = [];
      const toks = [];
      for (const g of seg) { if (isBlank(g.text)) { if (tok.length) toks.push(tok); tok = []; } else tok.push(g); }
      if (tok.length) toks.push(tok);
      for (const t of toks) {
        if (t.length < 2 || t.some((g) => g.bad)) continue;
        const after = seg.slice(seg.indexOf(t.at(-1)) + 1).filter((g) => !isBlank(g.text));
        if (!after.length) continue;
        out.push({ glyphs: t, followers: seg.slice(seg.indexOf(t.at(-1)) + 1) });
      }
    }
  }
  return out;
}

// 다시 치기 한 번. variant: { spacing: 'inherit'|'off', agg }. 반환 { outcome, maxWordPt, maxFolPt, maxOtherPt, ... }
export function retypeOne(page, word, variant) {
  const fonts = pageFonts(page);
  const parsed = parseContent(readPageContent(page));
  const runs = extractRuns(parsed.ops, fonts);
  const G = flatGlyphs(runs);
  const keyOf = (g) => `${g.ri}:${g.gi}`;
  const byKey = new Map(G.map((g) => [keyOf(g), g]));
  const wg = word.glyphs.map((g) => byKey.get(keyOf(g)));
  const span = wg.map((g) => ({ runIndex: g.ri, glyphIndex: g.gi }));
  const text = wg.map((g) => g.text).join('');
  const spacing = variant.spacing === 'v2' ? pageSpacingV2(runs, { grid: variant.grid !== false }) // 수정 2차: 이어받기 v2 + 격자 모형
    : variant.spacing === 'inherit' ? pageSpacing(runs, { agg: variant.agg ?? 'median', grid: !!variant.grid }) : null;
  let res;
  try {
    res = replaceSpan(parsed, runs, fonts, span, text, { forceWidthPath: true, retype: true, spacing, pageRuns: extractPageRuns(page).runs, annots: pageAnnotRects(page), ...(variant.opts ?? {}) }); // 수정 3차: opts(대조용 extraD 등)
  } catch (e) {
    if (e.code) return { outcome: 'refused', code: e.code, detail: String(e.message).slice(0, 160), text };
    return { outcome: 'error', detail: String(e.stack ?? e).split('\n').slice(0, 2).join(' '), text };
  }
  const G2 = flatGlyphs(extractRuns(parseContent(serializeContent(parsed)).ops, fonts));
  if (G2.length !== G.length || G2.some((g, k) => g.text !== G[k].text)) return { outcome: 'error', detail: '글자열이 달라짐', text };
  const d = (k) => Math.hypot(G2[k].o[0] - G[k].o[0], G2[k].o[1] - G[k].o[1]);
  const wk = new Set(wg.map((g) => g.k)), fk = new Set(word.followers.map((g) => byKey.get(keyOf(g)).k));
  let maxWordPt = 0, maxFolPt = 0, maxOtherPt = 0;
  for (let k = 0; k < G.length; k++) {
    if (wk.has(k)) maxWordPt = Math.max(maxWordPt, d(k));
    else if (fk.has(k)) maxFolPt = Math.max(maxFolPt, d(k));
    else maxOtherPt = Math.max(maxOtherPt, d(k));
  }
  const r0 = wg[0].run;
  return {
    outcome: 'edited', text, maxWordPt, maxFolPt, maxOtherPt, maxPt: Math.max(maxWordPt, maxFolPt),
    flagged: !!res.spacingUncertain, alignment: res.alignment, band: res.bandFollowers, gridHow: (res.spacingPairs ?? []).find((x) => x.pair === 'grid')?.how ?? null, how: (res.spacingPairs ?? []).map((x) => x.how), size: r0.size, th: r0.hScale, tc: r0.charSpacing ?? 0, tw: r0.wordSpacing ?? 0,
    parsed,
  };
}

// 독립 확인용으로 결과를 저장한다(그 쪽 내용만 바꿈).
export async function saveRetyped(srcPath, pageIndex, parsed, outPath) {
  const doc = await loadPdf(srcPath);
  writePageContent(doc.getPage(pageIndex), serializeContent(parsed));
  await savePdf(doc, outPath);
}
