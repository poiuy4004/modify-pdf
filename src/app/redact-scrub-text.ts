// 지운 것의 내려받기 알림 줄(5단계 B3 과제 13 — 계획 D15): 저장의 detail.scrubs(켜진 깃발마다 실제로 지운 셈)를 하는 일의 갈래마다 한 줄로 낸다
// — 지움(문서 정보·XMP·대체 글·쪽 레이블) / 주석·양식 칸 / 책갈피 / 바꿈(목적지·레이어 이름) / 첨부. 0 인 칸과 빈 줄은 뺀다.
// 겹친 곳은 깃발마다 그 몫으로 센 셈 그대로다(D15 — 확인 창의 토글마다 셈과 같은 규칙). 줄에는 셈과 수만 싣고 글은 싣지 않는다(GC29).
// 한계: 통째로 뺀 주석·비운 칸이 있는 저장에서는 /T·/Subj·/TU 같은 이름·설명 글만 지운 곳을 따로 세어 말하지 않는다(셈에 그 갈래가 따로 없다 —
// 주석·칸을 빼거나 비우지 않은 저장에서만 "이름·설명 글 n곳" 줄이 난다).
import { formatCount as num } from "../core/format-count.ts";
import type { ScrubCounts, ScrubFlag } from "../core/remnant-report.ts";

type Done = Partial<Record<ScrubFlag, ScrubCounts>>;

/** 0 이 아닌 칸만 "이름 n개"로 이어 붙인다(없으면 null) */
function parts(items: readonly (readonly [string, number])[], unit = "개"): string | null {
  const said = items.filter(([, n]) => n > 0).map(([what, n]) => `${what} ${num(n)}${unit}`);
  return said.length === 0 ? null : said.join("·");
}

const by = (c: ScrubCounts | undefined, k: keyof ScrubCounts["bySource"]): number => c?.bySource[k] ?? 0;

/** 주석·양식 칸 줄: 통째로 뺀 주석·비운 칸, 그것이 없으면 이름·설명 글만 지운 곳 */
function fieldLine(f: ScrubCounts | undefined): string | null {
  const annots = f?.annotsRemoved ?? 0, fields = f?.fieldsEmptied ?? 0;
  const emptied = `양식 칸 ${num(fields)}개의 값을 지웠습니다(칸은 남고 비어 보입니다).`;
  if (annots > 0) return fields > 0 ? `주석 ${num(annots)}개를 뺐고 ${emptied}` : `주석 ${num(annots)}개를 뺐습니다.`;
  if (fields > 0) return emptied;
  const keys = by(f, "annot") + by(f, "field");
  return keys > 0 ? `주석·양식 칸의 이름·설명 글 ${num(keys)}곳을 지웠습니다.` : null;
}

/** 지운 것의 줄들(차례: 지움 → 주석·양식 칸 → 책갈피 → 바꿈 → 첨부). 아무것도 없으면 빈 배열 */
export function scrubLines(done: Done): string[] {
  const { docInfo: d, altText: a, found: f, attachments: x } = done;
  const removed = parts([["문서 정보", by(d, "info")], ["XMP", by(d, "xmp")], ["대체 글", by(a, "alt") + by(a, "marked")], ["쪽 레이블", by(f, "label")]]);
  const outline = by(f, "outline");
  const renamed = parts([["목적지 이름", f?.destsRenamed ?? 0], ["레이어 이름", by(f, "layer")]]);
  const files = x?.attachments ?? 0;
  return [
    removed === null ? null : `${removed}를 지웠습니다.`,
    fieldLine(f),
    outline > 0 ? `책갈피 ${num(outline)}개를 뺐습니다.` : null,
    renamed === null ? null : `${renamed}를 바꿨습니다.`,
    files > 0 ? `첨부 파일 ${num(files)}개를 뺐습니다.` : null,
  ].filter((l): l is string => l !== null);
}

/** 한도에 걸려 (다) 지우지 못한 출처가 있을 때의 줄(조정자 판정 2, 고침 1 M-3 — 첨부 포함, 출처 수만). 없으면 null */
export function scrubLimitedLine(limited: number): string | null {
  return limited > 0 ? `책갈피·목적지 이름·첨부 가운데 한도에 걸려 다 지우지 못한 것이 있습니다(출처 ${num(limited)}개 — 그 글이나 내용이 파일에 남을 수 있습니다).` : null;
}
