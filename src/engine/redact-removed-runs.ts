// 남은 곳 찾기(스펙 6.5 — 5단계 B3 과제 4, 계획 D2)의 재료: 가리기가 실제로 뺀 글자 → 줄의 조각들. build-remnant.ts 와 무관하다.
// 쪽 계획(redact-page.ts planWith)이 막히지 않은 영역에서 뺀 쪽 글자(AreaWork.glyphs)와 폼 안 글자(FormPlans.removedGlyphs — 호출 읽기의 글자 번호)를
// 쪽 읽기의 글자 번호 하나의 집합으로 모으고(collectRemoved), 쓰기가 끝난 뒤 그 쪽 읽기를 groupLines 로 한 번 새로 묶어(가리기 쓰기 길에는 줄 묶음이
// 없다) 줄마다 이어진 뺀 글자의 글을 낸다(removedLinesOf). 폼 글자도 쪽 읽기에 들고, groupLines 가 inForm·formRun 이 바뀌면 줄을 끊는다(line-group.ts).
// 폼 안 글자 번호 옮기기: 쪽 읽기는 폼 Do 하나를 펼치는 동안 낸 글자(안쪽 폼 포함)를 이어서 두고, 그 실행과 안쪽 실행에 formRun R, R+1, … 을 매긴다.
// 따로 읽은 호출 읽기의 글자들은 그 이어진 구간과 차례대로 같다(redact-form-read.ts checkRunMatch). 그래서 구간의 시작 = 부른 쪽 읽기에서 formRun ≥ R 인
// 첫 글자이고, 안쪽 호출은 부모 구간 안에서 같은 셈을 한 번 더 한다. 옮긴 자리의 글자 코드가 어긋나면 그 글자를 unmapped 로 센다(글을 지어내지 않는다).
// 뺀 글은 엔진·세션 메모리에만 둔다 — 화면·알림·기록·보고에 싣지 않는다.
import type { RemovedLine } from "../core/remnant-text.ts";
import type { PageRead } from "./line-glyphs.ts";
import { groupLines, type Line, type PageRotation } from "./line-group.ts";
import type { RemovedGlyph } from "./redact-form-plan.ts";
import type { FormCall } from "./redact-form-read.ts";
import type { AreaWork } from "./redact-page-judge.ts";

/** 대응표 없는 글자의 줄 글(line-group.ts glyphUnit 이 null 대신 둔다) */
const NO_TEXT = "�";

/** 계획에 싣는 뺀 글자. read 가 null 이면(막힌 계획) 뺀 것이 없다. unplaced = 쪽 읽기 번호로 옮기지 못한 폼 안 글자 수 */
export interface RemovedGlyphs {
  readonly read: PageRead | null;
  readonly glyphs: ReadonlySet<number>;
  readonly rotation: PageRotation;
  readonly unplaced: number;
}
export const NO_REMOVED: RemovedGlyphs = { read: null, glyphs: new Set(), rotation: 0, unplaced: 0 };

/** 뺀 글자 → 줄의 조각들(D2). gap 은 " ", 대응표 없는 글자는 조각을 끊고 unmapped 로 센다. 뺀 글자가 없는 줄은 내지 않는다 */
export function removedLines(lines: readonly Line[], removed: ReadonlySet<number>): { lines: readonly RemovedLine[]; unmapped: number } {
  const out: RemovedLine[] = [];
  let unmapped = 0;
  for (const line of lines) {
    const runs: string[] = [];
    let cur = "";
    let pendingGap = false;
    const cut = (): void => {
      if (cur !== "") runs.push(cur);
      cur = "";
      pendingGap = false;
    };
    for (const u of line.units) {
      if (u.kind === "gap") {
        pendingGap = cur !== "";
        continue;
      }
      if (!removed.has(u.k) || u.text === NO_TEXT) {
        if (removed.has(u.k)) unmapped++;
        cut();
        continue;
      }
      cur += (pendingGap ? " " : "") + u.text;
      pendingGap = false;
    }
    cut();
    if (runs.length > 0) out.push(runs);
  }
  return { lines: out, unmapped };
}

/** 호출마다 그 읽기의 첫 글자가 쪽 읽기의 몇째 글자인가(글자가 없는 호출은 없음). calls 는 부모가 아이보다 앞 */
function callStarts(page: PageRead, calls: readonly FormCall[]): Map<number, number> {
  const starts = new Map<number, number>([[0, 0]]);
  const reads = new Map<number, PageRead>([[0, page]]);
  for (const c of calls) {
    const parent = reads.get(c.parent), base = starts.get(c.parent);
    if (parent === undefined || base === undefined) continue;
    const local = parent.glyphs.findIndex((g) => g.formRun >= c.formRun);
    if (local < 0) continue;
    starts.set(c.id, base + local);
    reads.set(c.id, c.read);
  }
  return starts;
}

const rotationOf = (r: number | undefined): PageRotation => (r === 90 || r === 180 || r === 270 ? r : 0);

/** 막히지 않은 영역들이 뺀 쪽 글자와 폼 안 글자를 쪽 읽기 글자 번호 하나의 집합으로 */
export function collectRemoved(read: PageRead, rotation: number | undefined, works: readonly AreaWork[], form: readonly RemovedGlyph[], calls: readonly FormCall[]): RemovedGlyphs {
  const glyphs = new Set(works.flatMap((w) => w.glyphs));
  let unplaced = 0;
  if (form.length > 0) {
    const starts = callStarts(read, calls);
    const byId = new Map(calls.map((c) => [c.id, c]));
    for (const r of form) {
      const start = starts.get(r.call), own = byId.get(r.call)?.read.glyphs[r.glyph];
      const at = start === undefined ? undefined : read.glyphs[start + r.glyph];
      if (own === undefined || at === undefined || at.unit.code !== own.unit.code || at.unit.bytes !== own.unit.bytes) unplaced++;
      else glyphs.add(at.k);
    }
  }
  return { read, glyphs, rotation: rotationOf(rotation), unplaced };
}

/** 한 쪽 계획의 뺀 글(쪽 읽기를 한 번 새로 줄로 묶는다) */
export function removedLinesOf(removed: RemovedGlyphs): { lines: readonly RemovedLine[]; unmapped: number } {
  if (removed.read === null || removed.glyphs.size === 0) return { lines: [], unmapped: removed.unplaced };
  const r = removedLines(groupLines(removed.read, removed.rotation), removed.glyphs);
  return { lines: r.lines, unmapped: r.unmapped + removed.unplaced };
}

/** 쓴 쪽들(쪽 차례)의 뺀 글을 잇는다 — RedactWriteResult.removedLines·unmapped. 쓰는 곳은 계획 요청뿐이라 apply 갈래는 빈 값(최종 고침 M3) */
export function removedLinesOfWrites(
  written: readonly { readonly plan: { readonly removed: RemovedGlyphs } }[], mode: "apply" | "report" = "report",
): { removedLines: readonly RemovedLine[]; unmapped: number } {
  if (mode === "apply") return { removedLines: [], unmapped: 0 };
  const all: RemovedLine[] = [];
  let unmapped = 0;
  for (const w of written) {
    const r = removedLinesOf(w.plan.removed);
    all.push(...r.lines);
    unmapped += r.unmapped;
  }
  return { removedLines: all, unmapped };
}
