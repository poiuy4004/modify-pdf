// 겹쳐 찍은 글자 찾기의 옛 구현(시험 전용 기준 — 5단계 A 과제 11). line-overprint.ts 를 칸 열쇠 문자열 대신 숫자 격자로 바꾸면서(더 빠르게),
// 같은 입력에 같은 줄 집합을 내는지 견줄 기준으로 바꾸기 전 코드를 그대로 둔다. 후보 상한(OVERPRINT_PROBE_LIMIT)에 닿는 빽빽한 경우는 훑는 차례가
// 결과를 정하므로, 새 구현은 차례(등급이 처음 나온 차례 → 칸 dx → dy → 칸 안 넣은 차례)까지 같아야 한다.
import type { Glyph } from "../line-glyphs.ts";
import { advanceDir, emOf, inkWidth } from "../line-glyph-geom.ts";
import { DIRECTION_TOL, OVERPRINT_EM, OVERPRINT_PROBE_LIMIT } from "../line-limits.ts";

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
const keyOf = (text: string, grade: number, cx: number, cy: number): string => `${grade}\u0000${cx},${cy}\u0000${text}`;

function overprinted(a: Probe, b: Probe): boolean {
  const tol = OVERPRINT_EM * Math.min(a.em, b.em);
  return Math.abs(a.g.x - b.g.x) <= tol && Math.abs(a.g.y - b.g.y) <= tol && Math.hypot(a.dx - b.dx, a.dy - b.dy) <= DIRECTION_TOL;
}

/** 겹쳐 찍은 글자를 가진 줄의 색인 집합. lineOf[k] = 글자 k 가 든 줄의 색인 */
export function referenceOverprintLines(glyphs: readonly Glyph[], lineOf: readonly number[]): Set<number> {
  const probes: Probe[] = [];
  const buckets = new Map<string, Probe[]>();
  const grades = new Map<string, Set<number>>();   // 글 → 나온 em 등급들
  for (const g of glyphs) {
    if (!eligible(g)) continue;
    const em = emOf(g), dir = advanceDir(g)!;
    const p: Probe = { g, line: lineOf[g.k]!, em, dx: dir[0], dy: dir[1] };
    probes.push(p);
    const grade = gradeOf(em), size = cellSize(grade);
    const key = keyOf(g.text!, grade, Math.floor(g.x / size), Math.floor(g.y / size));
    const list = buckets.get(key);
    if (list === undefined) buckets.set(key, [p]);
    else list.push(p);
    let gs = grades.get(g.text!);
    if (gs === undefined) grades.set(g.text!, (gs = new Set()));
    gs.add(grade);
  }
  const found = new Set<number>();
  for (const p of probes) {
    if (found.has(p.line)) continue;
    let probed = 0;
    search: for (const grade of grades.get(p.g.text!)!) {
      const size = cellSize(grade), cx = Math.floor(p.g.x / size), cy = Math.floor(p.g.y / size);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        for (const q of buckets.get(keyOf(p.g.text!, grade, cx + dx, cy + dy)) ?? []) {
          if (q === p) continue;
          // 후보가 지나치게 많으면(같은 글자를 한자리에 수없이 찍음) 겹친 것으로 본다 — 견주는 일을 글자마다 상수로 묶는다
          if (++probed > OVERPRINT_PROBE_LIMIT || overprinted(p, q)) {
            found.add(p.line);
            found.add(q.line);
            break search;
          }
        }
      }
    }
  }
  return found;
}
