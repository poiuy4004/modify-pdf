// M1 집계: 모집단 P(out/exp4/m1/population/*.json)와 편집 표본 S(out/exp4/m1/edits/*.json)를 표로 낸다.
// 기준은 m1-report.md 0절(실행 전에 고정). 결과: 표준 출력(마크다운 표) + out/exp4/m1/summary.json.
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/targets.mjs';
import { FAMILIES } from '../exp/exp18-spacing.mjs';
import { POS_TOL, ZERO_PT } from './m1-judge.mjs';
import { commonSyllables } from './m1-report-fonts.mjs';

const DIR = join(OUT_DIR, 'exp4/m1');
const readAll = (sub) => (existsSync(join(DIR, sub)) ? readdirSync(join(DIR, sub)).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(DIR, sub, f), 'utf8'))) : []);
const pct = (a, n) => (n ? `${((100 * a) / n).toFixed(1)}%` : '-');
export const pc = (a, n) => `${a}/${n} (${n ? ((100 * a) / n).toFixed(1) : '-'}%)`;
const byFam = (rows, f) => FAMILIES.map((fam) => [fam, f(rows.filter((r) => r.family === fam))]).concat([['전체', f(rows)]]);
const table = (head, lines) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...lines.map((l) => `| ${l.join(' | ')} |`)].join('\n');
const has = (arr, c) => (arr ?? []).includes(c);
const REASONS = ['span-unsupported', 'multi-run', 'op-unsupported', 'multi-char-glyph', 'glyph-missing', 'readback-failed', 'width-mismatch'];

// ---------- 모집단 P ----------
function populationTables(P) {
  const rows = P.flatMap((d) => d.rows.map((r) => ({ ...r, family: d.family, file: d.file })));
  const out = [];
  out.push('### P-1 낱말 구조(글자 수가 같은 편집을 가정): 한 명령 안 / 여러 명령 / 구조로 막히는 몫', table(
    ['계열', '낱말', '한 명령 안', '여러 명령', '표시 글자 있음', '합자 글리프', '다루지 않는 명령', '①로 갈 수 있음(한 명령·표시 없음·합자 없음)', '확장까지(명령 수 무관)'],
    byFam(rows, (R) => {
      const n = R.length;
      const ok = (r) => !r.bad && !r.multiChar && r.ops.every((o) => ['Tj', 'TJ', "'", '"'].includes(o));
      return [n, pc(R.filter((r) => r.runs === 1).length, n), pc(R.filter((r) => r.runs > 1).length, n), pc(R.filter((r) => r.bad).length, n), pc(R.filter((r) => r.multiChar).length, n),
        pc(R.filter((r) => !r.ops.every((o) => ['Tj', 'TJ', "'", '"'].includes(o))).length, n), pc(R.filter((r) => r.runs === 1 && ok(r)).length, n), pc(R.filter(ok).length, n)];
    }).map(([f, v]) => [f, ...v])));
  out.push('### P-2 자연 편집(가운데 글자 하나를 같은 갈래의 다른 관찰 글자로, 폭 무시)의 거절 사유 — 사유는 겹쳐 셈, 분모 = 전체 낱말', table(
    ['계열', '낱말', '바꿀 글자 없음(관찰 집합에 같은 갈래 다른 글자 없음)', ...REASONS, '① 적용', '확장 적용'],
    byFam(rows, (R) => {
      const n = R.length;
      return [n, pc(R.filter((r) => !r.nat.to).length, n), ...REASONS.map((c) => pc(R.filter((r) => has(r.nat.r1, c)).length, n)),
        pc(R.filter((r) => r.nat.to && r.nat.r1.length === 0).length, n), pc(R.filter((r) => r.nat.to && r.nat.rx.length === 0).length, n)];
    }).map(([f, v]) => [f, ...v])));
  out.push('### P-3 폭 검사 거절 — 자연 편집, 바꾼 글자 갈래별(그 밖 사유가 없는 낱말만), 칸 = 폭 검사 거절 / 해당 낱말', table(
    ['계열', '한글', '숫자', '라틴', '그 밖'],
    byFam(rows, (R) => ['hangul', 'digit', 'latin', 'other'].map((cls) => {
      const S = R.filter((r) => r.nat.to && r.nat.cls === cls && r.nat.rx.every((c) => c === 'width-mismatch'));
      return pc(S.filter((r) => has(r.nat.rx, 'width-mismatch')).length, S.length);
    })).map(([f, v]) => [f, ...v])));
  const wd = rows.filter((r) => has(r.nat.rx, 'width-mismatch') && r.nat.d !== null).map((r) => Math.abs(r.nat.d));
  out.push(`폭 검사로 거절된 자연 편집의 |Δ|(1/1000em): ≤5 ${wd.filter((v) => v <= 5).length}, 5~50 ${wd.filter((v) => v > 5 && v <= 50).length}, >50 ${wd.filter((v) => v > 50).length} (모두 ${wd.length})`);
  out.push('### P-4 (나) 폭이 같은 다른 글자로 바꾸기가 가능한 몫(계획만)', table(
    ['계열', '낱말', '폭 같은 후보가 한 자리 이상', '① 계획 통과', '확장 계획 통과'],
    byFam(rows, (R) => { const n = R.length; return [n, pc(R.filter((r) => r.eqw.changed).length, n), pc(R.filter((r) => r.eqw.changed && r.eqw.r1.length === 0).length, n), pc(R.filter((r) => r.eqw.changed && r.eqw.rx.length === 0).length, n)]; }).map(([f, v]) => [f, ...v])));
  const adjRows = rows.filter((r) => r.runs === 1 && r.nat.to && r.nat.r1?.length === 0);
  out.push('### P-5 자연 편집 가운데 글자 옆 쌍(같은 명령 안)의 0 아닌 TJ 조정값 — ① 계획 통과 낱말', table(
    ['계열', '낱말', '0 아닌 조정값이 옆에 있음', '|v| ≤ 10', '10 < |v| ≤ 50', '|v| > 50'],
    byFam(adjRows, (R) => { const n = R.length; const V = R.flatMap((r) => r.nat.adj ?? []).map(Math.abs); return [n, pc(R.filter((r) => (r.nat.adj ?? []).length).length, n), V.filter((v) => v <= 10).length, V.filter((v) => v > 10 && v <= 50).length, V.filter((v) => v > 50).length]; }).map(([f, v]) => [f, ...v])));
  return { text: out.join('\n\n'), rows };
}

// ---------- 편집 표본 S ----------
const maxPt = (j) => Math.max(j.maxOtherPt, j.maxSpanPt);
const txtVerdict = (j) => (!j.txt?.ok ? 'fail' : j.txt.origOld === 0 ? 'na' : j.txt.editNew >= j.txt.origNew + 1 ? 'pass' : 'fail');
// ⓕ: 패턴마다 편집 뒤 파일의 횟수 = 기대(원본 − 원래 쪽 내용 안 횟수 + 새 쪽 내용 안 횟수)이면 통과.
// 검색기가 원본 파일에서 쪽 내용 안 횟수만큼도 못 찾은 패턴(풀지 못한 필터·스트림 경계)이 있으면 판정 불가(na).
const resNa = (res) => res.some((x) => x.orig < x.origPage || x.origPage < x.k);
export const resVerdict = (j) => (resNa(j.residue) ? 'na' : j.residue.every((x) => x.edited === x.expected) ? 'pass' : 'fail');
// P3(옛 스트림을 남김): 어느 패턴이든 기대보다 많이 남으면 "남음" 을 잡은 것
const resDetected = (res) => res.some((x) => x.edited > x.expected);
export const correct = (j) => j.textOk && maxPt(j) <= ZERO_PT && j.pp.outside === 0 && j.pj.outside === 0 && txtVerdict(j) !== 'fail' && resVerdict(j) !== 'fail';

function sampleTables(S) {
  const rows = S.flatMap((d) => d.rows.map((r) => ({ ...r, family: d.family })));
  const out = [];
  const n2 = S.flatMap((d) => d.n2);
  const N1 = rows.filter((r) => r.same?.bytesSame).length, old = rows.filter((r) => r.oldSame);
  out.push(`### S-0 음성 대조\n- N1 (가) 같은 글자로 되쓰기(새 ①, 확장 켬): 쪽 내용 바이트 같음 ${pc(N1, rows.length)}, 거절 ${rows.filter((r) => r.same?.refused).length}(${[...new Set(rows.filter((r) => r.same?.refused).map((r) => r.same.refused))].join(',')})\n- 옛 ①(edit.mjs, 한 명령 낱말): 바이트 같음 ${pc(old.filter((r) => r.oldSame.bytesSame).length, old.length)}, 글자 코드 열 같음 ${pc(old.filter((r) => r.oldSame.codesSame).length, old.length)}, 거절 ${old.filter((r) => r.oldSame.refused).length}\n- N2 손대지 않고 다시 쓰기만 한 쪽: poppler 화소 0 차 ${pc(n2.filter((x) => x.pp.outside === 0).length, n2.length)}, PDF.js 화소 0 차 ${pc(n2.filter((x) => x.pj.outside === 0).length, n2.length)}, pdftotext 같음 ${pc(n2.filter((x) => x.txtSame).length, n2.length)}`);
  for (const [label, sel] of [['① 한 명령 낱말', (r) => r.runs === 1], ['확장 여러 명령 낱말', (r) => r.runs > 1], ['① + 확장', () => true]]) {
    const R = rows.filter(sel);
    out.push(`### S-1 (나) 폭이 같은 다른 글자로 — ${label}: 적용과 판정(분모 둘: 낱말 / 적용된 편집)`, table(
      ['계열', '낱말', '바꿀 글자 없음', '거절', '적용', '맞음', 'ⓐ 글자 틀림', ...POS_TOL.map((t) => `원점 >${t}pt (낱말 / 적용)`), '원점 >0(1e-6)', 'ⓓ poppler 상자 밖 다름', 'ⓓ PDF.js 상자 밖 다름', 'ⓔ 통과/판정불가/실패', 'ⓔ′ 글자 셈 틀림', 'ⓕ 통과/판정불가/실패', '상자 안 잉크 0'],
      byFam(R, (X) => {
        const n = X.length, A = X.filter((r) => r.eqw?.applied), a = A.length, J = A.map((r) => r.eqw.j);
        const tv = J.map(txtVerdict);
        return [n, X.filter((r) => r.eqw && !r.eqw.changed && !r.eqw.error).length, X.filter((r) => r.eqw?.refused).length, a, pc(J.filter(correct).length, a), J.filter((j) => !j.textOk).length,
          ...POS_TOL.map((t) => { const c = J.filter((j) => maxPt(j) > t).length; return `${c} (${pct(c, n)} / ${pct(c, a)})`; }), J.filter((j) => maxPt(j) > ZERO_PT).length,
          J.filter((j) => j.pp.outside > 0).length, J.filter((j) => j.pj.outside > 0).length, `${tv.filter((v) => v === 'pass').length}/${tv.filter((v) => v === 'na').length}/${tv.filter((v) => v === 'fail').length}`,
          J.filter((j) => !j.txt.charsOk).length,
          `${J.filter((j) => resVerdict(j) === 'pass').length}/${J.filter((j) => resVerdict(j) === 'na').length}/${J.filter((j) => resVerdict(j) === 'fail').length}`, J.filter((j) => j.pp.inkInside === 0 || j.pj.inkInside === 0).length];
      }).map(([f, v]) => [f, ...v])));
  }
  return { text: out.join('\n\n'), rows };
}

function controlTables(rows) {
  const out = [];
  const P1 = rows.filter((r) => r.nat?.p1).map((r) => r.nat.p1);
  const exp = P1.filter((p) => p.laterInRun && p.shiftPt > 0.1);
  const out1 = exp.filter((p) => p.laterOutside), in1 = exp.filter((p) => !p.laterOutside), big = out1.filter((p) => p.maxOtherPt >= 0.5);
  out.push(`### S-2 양성 대조\n- P1 폭 다른 편집(검사 끄고 적용) ${P1.length}건, 그중 같은 명령 안 바꾼 글자 뒤에 글자가 있고 이론 이동 > 0.1pt ${exp.length}건(사전 등록 조건) → ⓑ 가 잡음(구간 밖 원점 > 1e-6) ${pc(exp.filter((p) => p.maxOtherPt > ZERO_PT).length, exp.length)}, ⓑ 또는 ⓒ 가 잡음 ${pc(exp.filter((p) => maxPt(p) > ZERO_PT).length, exp.length)}. 뒤 글자가 구간 밖에도 있는 ${out1.length}건: ⓑ ${pc(out1.filter((p) => p.maxOtherPt > ZERO_PT).length, out1.length)}, ⓑ > 0.1pt ${pc(out1.filter((p) => p.maxOtherPt > 0.1).length, out1.length)}; 뒤 글자가 모두 구간 안인 ${in1.length}건: ⓒ ${pc(in1.filter((p) => p.maxSpanPt > ZERO_PT).length, in1.length)}. ⓓ(구간 밖 글자가 0.5pt 이상 움직인 ${big.length}건): poppler ${pc(big.filter((p) => p.pp.outside > 0).length, big.length)}, PDF.js ${pc(big.filter((p) => p.pj.outside > 0).length, big.length)}; 전체 P1 에서 "맞음" 으로 판정된 것 ${P1.filter(correct).length}`);
  for (const [tag, label] of [['p2', 'P2a −250(0.25em)'], ['p2b', 'P2b −1000(1em)']]) {
    const X = rows.filter((r) => r[tag]).map((r) => r[tag]);
    out.push(`- ${label} 원점 옮김 ${X.length}건 → ⓒ 잡음 ${pc(X.filter((j) => j.maxSpanPt > ZERO_PT).length, X.length)}, ⓑ 잡음 ${pc(X.filter((j) => j.maxOtherPt > ZERO_PT).length, X.length)}(같은 명령 안 뒤 글자 있음 ${X.filter((j) => j.laterInRun).length}), ⓓ poppler ${pc(X.filter((j) => j.pp.outside > 0).length, X.length)}, ⓓ PDF.js ${pc(X.filter((j) => j.pj.outside > 0).length, X.length)}, "맞음" 으로 판정 ${X.filter(correct).length}`);
  }
  const P3 = rows.filter((r) => r.p3).map((r) => r.p3);
  out.push(`- P3 옛 스트림 남김 ${P3.length}건 → ⓕ 가 남음으로 잡음(어느 패턴이 기대보다 많이 남음) ${pc(P3.filter(resDetected).length, P3.length)}, 판정 불가 ${P3.filter(resNa).length}`);
  return out.join('\n');
}

function kernTable(rows) {
  const A = rows.filter((r) => r.eqw?.applied);
  const V = A.flatMap((r) => r.eqw.adj);
  const lines = byFam(A, (X) => { const n = X.length; const W = X.flatMap((r) => r.eqw.adj); return [n, pc(X.filter((r) => r.eqw.adj.length).length, n), W.length, ...POS_TOL.map((t) => W.filter((a) => a.pt > t).length), W.length ? Math.max(...W.map((a) => a.pt)).toFixed(3) : '-']; }).map(([f, v]) => [f, ...v]);
  return `### S-3 (나) 적용 편집에서 바뀐 글자 옆 쌍의 0 아닌 TJ 조정값(그대로 둠) — 그 값이 새 쌍에 틀렸다면 오차 상한\n${table(['계열', '적용 편집', '0 아닌 값이 옆에 있는 편집', '값 개수', ...POS_TOL.map((t) => `>${t}pt`), '최대 pt'], lines)}\n|v| 분포(1/1000em): ≤5 ${V.filter((a) => Math.abs(a.v) <= 5).length}, 5~20 ${V.filter((a) => Math.abs(a.v) > 5 && Math.abs(a.v) <= 20).length}, 20~100 ${V.filter((a) => Math.abs(a.v) > 20 && Math.abs(a.v) <= 100).length}, >100 ${V.filter((a) => Math.abs(a.v) > 100).length}`;
}

// ②(A3″ r3, 같은 낱말)와 견줌: ① 로 적용·맞음인 낱말에서 ② 가 표시 없이 >0.1pt 였던 수
function compareR2(rows) {
  const f = join(OUT_DIR, 'exp26/a3pp-r3-third.json');
  if (!existsSync(f)) return '(② r3 결과 없음)';
  const r3 = JSON.parse(readFileSync(f, 'utf8'));
  const key = (x) => `${x.file}|${x.page}|${x.text}`;
  const m = new Map(r3.map((x) => [key(x), x]));
  const ok = rows.filter((r) => r.eqw?.applied && correct(r.eqw.j));
  const hit = ok.map((r) => m.get(key(r))).filter(Boolean);
  const unf = hit.filter((x) => x.outcome === 'edited' && !x.flagged);
  return `### S-4 같은 낱말의 ② 결과(A3″ r3, 지우고 다시 치기)와 견줌\n- (나) 가 적용되고 맞은 낱말 ${ok.length} 중 ② 결과와 짝지어진 것 ${hit.length}: ② 거절 ${hit.filter((x) => x.outcome === 'refused').length}, ② 표시 ${hit.filter((x) => x.outcome === 'edited' && x.flagged).length}, ② 표시 없이 >0.1pt ${unf.filter((x) => x.maxPt > 0.1).length}, >0.25pt ${unf.filter((x) => x.maxPt > 0.25).length}`;
}

export async function report() {
  const P = readAll('population'), S = readAll('edits');
  const pt = populationTables(P);
  const st = sampleTables(S);
  const fonts = commonSyllables(P);
  const text = [`## 모집단 P (${P.length}문서, 낱말 ${pt.rows.length})`, pt.text, fonts.text, `## 편집 표본 S (${S.length}문서, 낱말 ${st.rows.length})`, st.text, controlTables(st.rows), kernTable(st.rows), compareR2(st.rows)].join('\n\n');
  console.log(text);
  writeFileSync(join(DIR, 'summary.md'), text);
  writeFileSync(join(DIR, 'summary.json'), JSON.stringify({ population: P.length, sample: S.length, fonts: fonts.data }, null, 1));
}
