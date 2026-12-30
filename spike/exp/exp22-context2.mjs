// Task 6 수정 2차 3: 줄 둘레 규칙 v2 확인. 실행: node spike/exp/exp22-context2.mjs <table|damage|refusals>
//  table    — 표 칸 fixture(fixtures/table-fixture.mjs): 넓히기는 overflow 로 거절, 좁히기는 거절되지 않아야 함(4칸).
//  damage   — 재검토가 찾은 첨자 규칙 손상 낱말(개발 표본 a3-run1 순서 201·324·331): 마지막 글자를 겹쳐 넓히고(재검토 band.mjs 와 같은 편집)
//             편집 줄(기준선 ±0.5pt) 밖에서 움직인 글자 수를 센다. 기준: 세 낱말 모두 0(거절도 0 으로 침).
//  refusals — 수정 1차 run3 에서 decoration/annotation/off-baseline 으로 거절된 개발 표본 낱말(재검토 refusal.mjs 의 11개)을 v2 로 다시 친다.
//             결과(거절 코드)만 적는다. 헛거절 3개(mois '협업', humanrights '색상이', nyc '도시')는 거절되지 않아야 함.
// 기준은 측정 전 고정. 이 파일의 기준은 수정 2차 판정 3 항목 그대로다.
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, OUT_DIR } from '../lib/targets.mjs';
import { runWidthEdit } from '../lib/width-edit-run.mjs';
import { loadPdf, readPageContent } from '../lib/pdf-io.mjs';
import { parseContent, serializeContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns, extractPageRuns } from '../lib/text-run.mjs';
import { replaceSpan } from '../lib/edit.mjs';
import { flatGlyphs } from '../lib/edit-width.mjs';
import { pageSpacingV2 } from '../lib/spacing-model.mjs';
import { pageAnnotRects } from '../lib/edit-context.mjs';
import { FONT } from './exp15-width-change.mjs';

const dir = join(OUT_DIR, 'exp22');
mkdirSync(dir, { recursive: true });
const P2 = (n) => join(ROOT, 'spike/fixtures/pdf2', `${n}.pdf`);
// 첫 측정(4칸 0/4) 뒤 고친 표: 'two' → 'tree'(부분집합에 w 없음), t-gap 추가, t-noborder 는 한계 사례로 기대를 '거절 안 됨(오른쪽 칸까지 밀림)'으로 적음.
// 둘째 측정 뒤 기대를 고친 두 칸(보고서에 밝힘): t-gap 넓히기는 기존 규칙 6(overlap-next-segment)이 먼저 거절하므로 그 코드도 맞음으로 침.
//   t-border 좁히기는 처음 기대(거절 안 됨)가 틀렸음 — 두 칸이 한 구획이라 좁히면 오른쪽 칸 글자가 괘선을 넘어 왼쪽 칸으로 끌려오므로 overflow 거절이 옳다.
export const TABLE_CASES = [
  { src: 'c-t-border', find: 'three', replace: 'thirteen', expect: ['overflow'] },
  { src: 'c-t-border', find: 'three', replace: 'tree', expect: ['overflow'] },
  { src: 'c-t-gap', find: 'three', replace: 'thirteen', expect: ['overflow', 'overlap-next-segment'] },
  { src: 'c-t-gap', find: 'three', replace: 'tree', expect: [null] },
  { src: 'c-t-noborder', find: 'three', replace: 'thirteen', expect: [null], limit: true },
];
export const DAMAGE = [201, 324, 331];
export const REFUSALS = [21, 99, 130, 168, 193, 229, 263, 288, 328, 341, 356];

async function table() {
  let ok = 0;
  for (const c of TABLE_CASES) {
    let got;
    try { await runWidthEdit({ src: P2(c.src), out: join(dir, `${c.src}-${c.replace}.pdf`), find: c.find, replace: c.replace, kern: { ...FONT.times } }); got = null; } catch (e) { got = e.code ?? `throw:${String(e.message).slice(0, 100)}`; }
    const s = c.expect.includes(got); if (s) ok++;
    console.log(`${c.src.padEnd(13)} ${c.find}→${c.replace}: 기대 ${c.expect.join('|')}${c.limit ? '(알려진 한계: 내용상 한 구획)' : ''} / 결과 ${got} → ${s ? 'AS_EXPECTED' : 'NOT_AS_EXPECTED'}`);
  }
  console.log(`표 칸: ${ok}/${TABLE_CASES.length} 기대대로`);
}

// 개발 표본 낱말 하나를 v2 엔진으로 넓혀(마지막 글자 겹치기) 편집 줄 밖 움직임을 센다.
export async function widenDevWord(idx, extra = () => ({})) {
  const w = JSON.parse(readFileSync(join(OUT_DIR, 'exp21/words-dev.json'), 'utf8'))[idx];
  const doc = await loadPdf(join(ROOT, 'samples/public', w.file));
  const page = doc.getPage(w.page - 1);
  const fonts = pageFonts(page);
  const parsed = parseContent(readPageContent(page));
  const runs = extractRuns(parsed.ops, fonts);
  const G = flatGlyphs(runs);
  const keys = w.key.split(',');
  const span = keys.map((k) => { const [ri, gi] = k.split(':').map(Number); return { runIndex: ri, glyphIndex: gi }; });
  const newText = w.text + w.text.at(-1);
  const head = `[${idx}] ${w.file} p${w.page} '${w.text}'→'${newText}'`;
  let res;
  try { res = replaceSpan(parsed, runs, fonts, span, newText, { forceWidthPath: true, spacing: pageSpacingV2(runs), pageRuns: extractPageRuns(page).runs, annots: pageAnnotRects(page), band: true, decorations: true, ...extra(G, G.find((g) => `${g.ri}:${g.gi}` === keys[0]).o[1]) }); }
  catch (e) { return { idx, head, refused: e.code ?? 'error', detail: String(e.message).slice(0, 160), moved: 0 }; }
  const G2 = flatGlyphs(extractRuns(parseContent(serializeContent(parsed)).ops, fonts));
  const base = G.find((g) => `${g.ri}:${g.gi}` === keys[0]).o[1];
  // 원래 글자 대응: 낱말 마지막 글자 뒤는 새 글자 수만큼 밀린 순번
  const kAfter = G.find((g) => `${g.ri}:${g.gi}` === keys.at(-1)).k, shiftK = G2.length - G.length;
  const moved = [];
  for (const g of G) {
    const h = G2[g.k > kAfter ? g.k + shiftK : g.k];
    if (!h || h.text !== g.text) continue;
    if (Math.hypot(h.o[0] - g.o[0], h.o[1] - g.o[1]) > 0.01 && Math.abs(g.o[1] - base) > 0.5) moved.push(g.text);
  }
  return { idx, head, refused: null, d: res.shiftPt, band: String(res.bandFollowers ?? ''), moved: moved.length, movedText: moved.join('').slice(0, 30) };
}

async function damage() {
  let ok = 0;
  for (const i of DAMAGE) {
    const r = await widenDevWord(i);
    if (r.moved === 0) ok++;
    console.log(`${r.head}: ${r.refused ? `거절 ${r.refused} (${r.detail})` : `d ${r.d?.toFixed(3)} 함께 민 첨자 '${r.band}'`} | 편집 줄 밖 움직인 글자 ${r.moved}${r.moved ? ` '${r.movedText}'` : ''}`);
  }
  console.log(`손상 사례: ${ok}/${DAMAGE.length} 이 이웃 줄을 움직이지 않음`);
  // 양성 대조: 쪽 전체 확인(moved-outside-line)이 실제로 잡는지 — 첨자 규칙과 무관하게 편집 줄보다 14~40pt 아래 글자(다음 줄) 하나를
  // 함께 밀도록 강제하고(controlBand), 결과가 moved-outside-line 거절이어야 한다. 낱말 324(표 칸) 대신 거절 없이 편집되는 낱말 21 에서도 한 번.
  for (const i of [21, 193]) {
    const r = await widenDevWord(i, (G, y) => { const t = G.find((x) => x.text.trim() && x.o[1] < y - 14 && x.o[1] > y - 40); return { decorations: false, controlBand: (g) => !!t && g.ri === t.ri && g.gi === t.gi }; });
    console.log(`대조 ${r.head}: ${r.refused ? `거절 ${r.refused}` : `거절 안 됨(움직임 ${r.moved})`} → ${r.refused === 'moved-outside-line' ? '대조 섬' : '대조 안 섬'}`);
  }
}

async function refusals() {
  for (const i of REFUSALS) {
    const r = await widenDevWord(i);
    console.log(`${r.head}: ${r.refused ? `거절 ${r.refused} — ${r.detail}` : `거절 안 됨(d ${r.d?.toFixed(3)}), 편집 줄 밖 움직임 ${r.moved}`}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const step = process.argv[2];
  if (step === 'table') await table(); else if (step === 'damage') await damage(); else if (step === 'refusals') await refusals(); else console.log('table | damage | refusals');
}
