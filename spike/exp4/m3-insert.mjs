// M3 2번 뒷부분: 이 PC 시스템 글꼴로 만든 문서에 원본에 없는 글자를 그 시스템 글꼴 파일(.ttc 는 모음 안의 얼굴)로 넣고 정답과 견준다.
// M2 엔진이 아직 없어 1A-2 의 실험 함수(spike/lib/exp12-edit.mjs makeEdit — ③ editAddFont)를 쓴다. 기준은 m3-report.md 0.4 절.
// 사용: cd spike && node exp4/m3-insert.mjs      (편집마다 자식 프로세스, 한 번에 하나, RSS 상한 4GiB, 시간 상한 300초)
// 출력: spike/out/exp4/m3/insert/<태그>.pdf(비자유 글꼴 조각 — 커밋 금지), insert.json, 세 엔진 비교 그림 sheets/.
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/targets.mjs';
import { inChild, isChild, runChild } from '../exp2/lib/child.mjs';
import { resolveCand } from './m3-judge-core.mjs';

const DOCS = join(OUT_DIR, 'exp4/m3/docs');
const DIR = join(OUT_DIR, 'exp4/m3/insert');
const THRESHOLDS = [0.1, 0.13, 0.25, 0.5]; // pt — 공통 규칙의 기준 후보 넷
const S = (ps) => ['sys', ps];
// 고정 목록(실행 전에 정함). group: same(만든 그 파일로 새 글자) / control(원래 글자를 같은 파일로 다시 찍기 — 음성 대조) /
// wrong(일부러 다른 파일 — 양성 대조, 세 엔진 모두 VISIBLE 이어야 함)
const KO = { find: '기간', replace: '해지' }, EN = { find: 'term', replace: 'JUMBO' };
export const EDITS = [
  ...[['lo-applesdgothicneo', 'AppleSDGothicNeo-Regular', 'AppleSDGothicNeo-Medium'], ['lo-applemyungjo', 'AppleMyungjo', 'NanumMyeongjo'], ['lo-applegothic', 'AppleGothic', 'AppleSDGothicNeo-Regular'],
    ['lo-arialunicode', 'ArialUnicodeMS', 'NanumGothic'], ['qz-applemyungjo', 'AppleMyungjo', 'NanumMyeongjo'], ['qz-applesdgothicneo', 'AppleSDGothicNeo-Regular', 'AppleSDGothicNeo-Medium']]
    .flatMap(([doc, ps, wrong]) => [{ doc, group: 'same', cand: S(ps), ...KO }, { doc, group: 'control', cand: S(ps), find: KO.find, replace: KO.find }, { doc, group: 'wrong', cand: S(wrong), ...KO }]),
  ...[['lo-helvetica', 'Helvetica', 'Helvetica-Bold'], ['lo-arial', 'ArialMT', 'Arial-BoldMT'], ['lo-georgia', 'Georgia', 'Georgia-Bold'], ['qz-helvetica', 'Helvetica', 'Helvetica-Bold']]
    .flatMap(([doc, ps, wrong]) => [{ doc, group: 'same', cand: S(ps), ...EN }, { doc, group: 'control', cand: S(ps), find: EN.find, replace: EN.find }, { doc, group: 'wrong', cand: S(wrong), ...EN }]),
];

async function childMain(e) {
  const { makeEdit, insertedOutlineCheck, judgeEdit, JUDGE_ENGINES } = await import('../lib/exp12-edit.mjs');
  const spec = await resolveCand(e.cand);
  const fixturePdf = join(DOCS, `${e.doc}.pdf`);
  const truth = e.group === 'control' ? fixturePdf : join(DOCS, `${e.doc}-new.pdf`);
  const ed = { fixturePdf, spec, type3: false, control: e.group === 'control' };
  const made = await makeEdit(ed, e.out, { find: e.find, replace: e.replace });
  const sameSpec = await resolveCand(e.sameCand);
  const inserted = e.group === 'control' ? null : await insertedOutlineCheck(ed, e.out, { replace: e.replace, origSpec: sameSpec });
  const j = await judgeEdit(e.tag, e.out, truth, join(DIR, 'sheets'), e.replace);
  return { route: made.route, record: { sizeCalc: made.record?.sizeCalc, maxWidthDiffUnits: made.record?.maxWidthDiffUnits, newChars: made.record?.newChars, path: made.record?.path }, notes: made.notes, inserted, pos: j.pos, cells: Object.fromEntries(JUDGE_ENGINES.map((en) => [en, j.cells[en] ? { verdict: j.cells[en].verdict, reasons: j.cells[en].reasons, positionSuspect: j.cells[en].positionSuspect } : null])) };
}

if (isChild()) runChild(childMain);
else {
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(join(DIR, 'sheets'), { recursive: true });
  const rows = [];
  for (const e of EDITS) {
    const tag = `${e.doc}--${e.group}--${e.cand[1]}`;
    const sameCand = EDITS.find((x) => x.doc === e.doc && x.group === 'same').cand;
    const r = await inChild(new URL(import.meta.url).href, { ...e, tag, sameCand, out: join(DIR, `${tag}.pdf`) }, { timeoutMs: 300_000 });
    rows.push({ ...e, tag, ...r });
    const pos = r.pos ? (r.pos.error ? `위치 오류 ${r.pos.error}` : `원점 최대 ${r.pos.maxDistPt.toFixed(4)}pt(${r.pos.at})`) : '';
    const cells = r.cells ? Object.entries(r.cells).map(([en, c]) => `${en} ${c?.verdict ?? '-'}`).join(' ') : '';
    const ins = r.inserted ? Object.entries(r.inserted).map(([ch, v]) => (v.error ? `${ch} ${v.error}` : `${ch} 후보와 ${v.vsCandidate.toFixed(2)}‰`)).join(', ') : '';
    console.log(`${tag.padEnd(58)} ${r.error ? `ERROR ${r.error.split('\n')[0]}` : `${pos} | ${cells} | ${ins}`} | RSS ${(r.watchedMaxRss / 2 ** 20).toFixed(0)}MB`);
  }
  // 집계: 집단별, 기준 후보 넷으로 원점 차 ≤ 기준인 편집 수
  const sum = {};
  for (const g of ['same', 'control', 'wrong']) {
    const rs = rows.filter((r) => r.group === g);
    const okPos = rs.filter((r) => r.pos && !r.pos.error);
    sum[g] = {
      n: rs.length, errors: rs.filter((r) => r.error).map((r) => `${r.tag}: ${r.error.split('\n')[0]}`), posErrors: rs.filter((r) => r.pos?.error).map((r) => r.tag),
      measured: okPos.length, byThreshold: Object.fromEntries(THRESHOLDS.map((t) => [t, okPos.filter((r) => r.pos.maxDistPt <= t).length])),
      allEnginesInvisible: rs.filter((r) => r.cells && Object.values(r.cells).every((c) => c?.verdict === 'NOT_VISIBLE')).length,
      allEnginesVisible: rs.filter((r) => r.cells && Object.values(r.cells).every((c) => c?.verdict === 'VISIBLE')).length,
    };
  }
  writeFileSync(join(DIR, 'insert.json'), JSON.stringify({ at: new Date().toISOString(), thresholds: THRESHOLDS, summary: sum, rows }, null, 1));
  console.log('\n집계:', JSON.stringify(sum, null, 1));
}
