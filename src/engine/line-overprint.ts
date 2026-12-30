// 겹쳐 찍은 글자 찾기(4단계 A 과제 5 수정 2, 조정자 판정): 흉내 굵게·그림자처럼 같은 글자를 거의 같은 자리에 두 번 이상 찍은 것.
// 글자 g 에 대해 같은 쪽의 다른 글자 h(같은 줄이든 다른 줄이든)가 같은 글·같은 진행 방향이고 원점 차가 두 축 모두
// ≤ OVERPRINT_EM × min(g 의 em, h 의 em) 이면 둘은 겹쳐 찍힘이다. 그런 글자를 하나라도 가진 줄은 overprint.
// 빼는 글자: 공백류만으로 된 글자(\p{Zs} 공백·NBSP·U+3000, \p{Cc} 탭 등 제어 문자, \p{Cf} ZWSP·ZWJ·ZWNJ·U+FEFF 등 — 겹쳐 찍어도
// 보이지 않으므로 근거가 되지 않는다), 빈 글·대응표 없는 글자, 전진 0 이거나 글리프 폭 0 인 글자(수정 3, 조정자 판정 r2).
// 단 그 범주 안에서도 그려지는 글자(VISIBLE_MARKS — U+00AD 소프트 하이픈, U+1680 오검 공백, 앞에 붙는 숫자 기호 U+0600–0605·U+06DD·
// U+070F·U+0890–0891·U+08E2·U+110BD·U+110CD)는 보통 글자처럼 견준다(과제 5 재검토 3 Minor — 과제 16).
// 비용은 글자 수에 비례한다: (글, em 등급, 격자 칸)으로 묶는다. em 등급 c = ⌊log2 em⌋ 의 칸 크기는 0.1 × 2^(c+1) 로, 그 등급의 어느 글자의
// 문턱(0.1 × em)보다도 크다. 짝의 문턱은 두 em 가운데 작은 것이라 h 가 든 등급의 칸 크기보다 작다 — 그래서 h 는 늘 g 의 자리를 그 등급
// 격자로 잰 칸의 3×3 이웃 안에 있다. 등급은 반올림이 아니라 바닥 함수라 em 이 조금 다른 두 사본도 같은 비교식으로 견준다.
import type { Glyph } from "./line-glyphs.ts";
import { advanceDir, emOf, inkWidth } from "./line-glyph-geom.ts";
import { DIRECTION_TOL, OVERPRINT_EM, OVERPRINT_PROBE_LIMIT } from "./line-limits.ts";

const BLANK_ONLY = /^[\p{Cc}\p{Cf}\p{Zs}]+$/u;
/** 공백류 범주에 들지만 그려지는 글자 */
const VISIBLE_MARKS = /[\u00AD\u1680\u0600-\u0605\u06DD\u070F\u0890\u0891\u08E2\u{110BD}\u{110CD}]/u;

/** 견줄 글자 하나(줄 색인 포함) */
interface Probe { readonly g: Glyph; readonly line: number; readonly em: number; readonly dx: number; readonly dy: number }

/** 견줄 만한 글자인가(공백류·빈 글·대응표 없음·전진 0·글리프 폭 0 은 뺀다) */
function eligible(g: Glyph): boolean {
  const t = g.text;
  if (t === null || t === "" || (BLANK_ONLY.test(t) && !VISIBLE_MARKS.test(t))) return false;
  return advanceDir(g) !== null && inkWidth(g) > 0 && emOf(g) > 0 && Number.isFinite(g.x) && Number.isFinite(g.y);
}

const gradeOf = (em: number): number => Math.floor(Math.log2(em));
const cellSize = (grade: number): number => OVERPRINT_EM * 2 ** (grade + 1);

function overprinted(a: Probe, b: Probe): boolean {
  const tol = OVERPRINT_EM * Math.min(a.em, b.em);
  return Math.abs(a.g.x - b.g.x) <= tol && Math.abs(a.g.y - b.g.y) <= tol && Math.hypot(a.dx - b.dx, a.dy - b.dy) <= DIRECTION_TOL;
}

/**
 * 한 글·한 em 등급의 격자: 칸 x → 칸 y → 그 칸의 글자들(넣은 차례). 5단계 A 과제 11: 예전에는 (등급, 칸, 글)을 이은 문자열 하나를 열쇠로 썼는데,
 * 글자마다 이웃 아홉 칸의 열쇠 문자열을 짓고 해시하는 일이 [모두 바꾸기] 둘째 걸음의 약 30% 였다. 숫자 열쇠의 겹친 지도로 바꿨다 — 훑는 차례
 * (글의 등급이 처음 나온 차례 → dx → dy → 칸 안 넣은 차례)는 예전과 같아서 후보 상한에 닿는 경우까지 결과가 같다(line-overprint.test.ts)
 */
type Grid = Map<number, Map<number, Probe[]>>;

/** 견줄 글자들과 글 → 등급(처음 나온 차례) → 격자 */
function gridsOf(glyphs: readonly Glyph[], lineOf: readonly number[]): { probes: Probe[]; byText: Map<string, Map<number, Grid>> } {
  const probes: Probe[] = [];
  const byText = new Map<string, Map<number, Grid>>();
  for (const g of glyphs) {
    if (!eligible(g)) continue;
    const em = emOf(g), dir = advanceDir(g)!;
    const p: Probe = { g, line: lineOf[g.k]!, em, dx: dir[0], dy: dir[1] };
    probes.push(p);
    const grade = gradeOf(em), size = cellSize(grade), cx = Math.floor(g.x / size), cy = Math.floor(g.y / size);
    let grids = byText.get(g.text!);
    if (grids === undefined) byText.set(g.text!, (grids = new Map()));
    let grid = grids.get(grade);
    if (grid === undefined) grids.set(grade, (grid = new Map()));
    let column = grid.get(cx);
    if (column === undefined) grid.set(cx, (column = new Map()));
    const list = column.get(cy);
    if (list === undefined) column.set(cy, [p]);
    else list.push(p);
  }
  return { probes, byText };
}

/** p 의 짝(겹쳐 찍힌 다른 글자, 후보가 상한을 넘으면 그때의 후보). 없으면 null */
function partnerOf(p: Probe, grids: ReadonlyMap<number, Grid>): Probe | null {
  let probed = 0;
  for (const [grade, grid] of grids) {
    const size = cellSize(grade), cx = Math.floor(p.g.x / size), cy = Math.floor(p.g.y / size);
    for (let dx = -1; dx <= 1; dx++) {
      const column = grid.get(cx + dx);
      if (column === undefined) continue;
      for (let dy = -1; dy <= 1; dy++) {
        for (const q of column.get(cy + dy) ?? []) {
          if (q === p) continue;
          // 후보가 지나치게 많으면(같은 글자를 한자리에 수없이 찍음) 겹친 것으로 본다 — 견주는 일을 글자마다 상수로 묶는다
          if (++probed > OVERPRINT_PROBE_LIMIT || overprinted(p, q)) return q;
        }
      }
    }
  }
  return null;
}

/** 겹쳐 찍은 글자를 가진 줄의 색인 집합. lineOf[k] = 글자 k 가 든 줄의 색인 */
export function overprintLines(glyphs: readonly Glyph[], lineOf: readonly number[]): Set<number> {
  const { probes, byText } = gridsOf(glyphs, lineOf);
  const found = new Set<number>();
  for (const p of probes) {
    if (found.has(p.line)) continue;
    const q = partnerOf(p, byText.get(p.g.text!)!);
    if (q !== null) {
      found.add(p.line);
      found.add(q.line);
    }
  }
  return found;
}
