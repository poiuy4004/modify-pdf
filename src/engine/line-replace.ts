// 쪽 단위 찾아 바꾸기 요청(4단계 B 과제 7 — 계획 D13~D15·D26, 스펙 5.5): 쪽 하나에서 찾을 말의 곳을 찾고(line-replace-places.ts), judge 면 바꾼 줄들을
// 그 쪽의 기존 편집과 함께 판정해 받아들인다(acceptLines — D15). 계산은 줄 정보·판정·저장·미리보기와 같은 computeLines 하나다.
// 지키는 약속(A): 먼저 받은 편집이 이긴다 — 새 편집은 기존 편집의 받아짐과 판정(갈래)을 그대로 둘 때만 받는다(F10 — displaces 보다 엄하다: 판정까지 같아야
// 검사 6 이 서고 화면에 이미 보인 갈래가 바뀌지 않는다). 곳 자리를 확신하지 못한 줄(sure = false)은 바꾸지 않는다.
// 바꾼 줄 글은 cleanLineText 로 거른다(입력 칸과 같은 걷기 — 상태의 편집 글은 늘 거른 글이다, core/line-edits.ts isLineEdit). 거르기가 지금 글을 바꾸는 줄
// (탭·줄바꿈 글자)은 바꾸지 않은 글자까지 바뀌므로 바꾸지 않는다(tab-break — 수정 1). 응답은 바꾸기가 건드린 줄의 바뀜만 준다(changes — 수정 1).
// 4단계 C 과제 9(D23): fonts 지도가 바꾼 줄의 새 글자 조각을 풀면 그 편집에 font 를 담아 함께 계산한다(line-replace-fonts.ts attachFonts). glyph-missing 곳은
// needs 를 싣는다(D20 — 화면의 둘째 걸음이 고를 조각). 받아진 곳의 바뀜은 font 를 싣는다(판정에 새 글자가 있을 때만 — 정규형 D2).
import { prepareQuery } from "../core/find.ts";
import { replaceInLine } from "../core/line-find.ts";
import { sameVerdict, type LineVerdict } from "../core/line-edits.ts";
import type { LineJudgement, PageBlock } from "../core/line-info.ts";
import { cleanLineText } from "../core/text-input.ts";
import { linePageInfo } from "./line-apply.ts";
import { LINE_TEXT_MAX, MAX_ACCEPT_COMPUTES } from "./line-limits.ts";
import { glyphPage } from "./line-glyph-page.ts";
import { attachFonts, checkFonts, type ReplaceFonts } from "./line-replace-fonts.ts";
import { findPlaces, type FoundLine } from "./line-replace-places.ts";
import { byLine, checkEdits, checkRotation, computeLines, finishSet, isIndex, isRecord, linesOf, malformed, optionalImages, seenRotation } from "./line-requests.ts";
import { imagePatchesFor } from "./image-edit-page.ts";
import type { Patch } from "./line-patch.ts";
import type { ImageEdit } from "../core/image-edits.ts";
import type { Box } from "../core/coords.ts";
import { optionalRedactions, userAreas } from "./redact-areas.ts";
import { formJudgesOf } from "./redact-line-forms.ts";
import { redactLines } from "./redact-lines.ts";
import type { SourceLines } from "./line-shelf.ts";
import type { EngineRequest, LineEditInput, LineReplaceResult, ReplaceLineChange, ReplaceOutcome, ReplacePlace } from "./protocol.ts";
import type { Held, SessionReply } from "./session.ts";
import { NO_TURN, type Turn } from "./turn.ts";
import { optionalParagraphs } from "./paragraph-request-shape.ts";
import { paragraphCompute, withheldParagraphLines } from "./paragraph-replace.ts";

type Req = Extract<EngineRequest, { type: "line-replace" }>;
type Only = NonNullable<Req["only"]>;
const UNCHANGED: LineVerdict = { tags: [], erased: 0, overflow: false };
const isText = (v: unknown): v is string => typeof v === "string" && v.length <= LINE_TEXT_MAX;

/** 요청 모양(어긋나면 MALFORMED): 찾을 말·바꿀 말은 LINE_TEXT_MAX 안 문자열이고 찾을 말은 접어서 비지 않는다, judge 는 불리언, only 는 정수 셋(start < end), fonts 는 checkFonts */
function checkReplace(req: Req): {
  readonly edits: readonly LineEditInput[]; readonly only: Only | undefined; readonly fonts: ReplaceFonts | undefined; readonly images: readonly ImageEdit[]; readonly redactions: readonly Box[];
} {
  checkRotation(req.rotation);
  if (!isText(req.query) || !isText(req.replacement) || prepareQuery(req.query) === "" || typeof req.judge !== "boolean") throw malformed();
  const only: unknown = req.only;
  if (only !== undefined && !(isRecord(only) && isIndex(only["line"]) && isIndex(only["start"]) && isIndex(only["end"]) && only["start"] < only["end"])) throw malformed();
  return { edits: checkEdits(req.edits), only: only as Only | undefined, fonts: checkFonts(req.fonts), images: optionalImages(req.images), redactions: optionalRedactions(req.redactions) };
}

const empty = (block: PageBlock | null, truncated = false): LineReplaceResult => ({ places: [], changes: null, block, truncated });
const toOutcome = (j: LineJudgement): ReplaceOutcome =>
  j.ok
    ? { ok: true, verdict: j.verdict }
    : { ok: false, reason: j.reason, ...(j.block !== undefined ? { block: j.block } : {}), ...(j.char !== undefined ? { char: j.char } : {}), ...(j.needs !== undefined ? { needs: j.needs } : {}) };

export async function runLineReplace(held: Held, req: Req, turn: Turn = NO_TURN): Promise<SessionReply> {
  const { edits, only, fonts, images, redactions } = checkReplace(req);
  const paragraphs = optionalParagraphs(req.paragraphs); // 5단계 D 과제 10 — 없으면 지금과 같다
  const lines = await linesOf(held, req, true);
  const reply = (result: LineReplaceResult): SessionReply => ({ response: { id: req.id, ok: true, type: "line-replace", result }, transfer: [] });
  // 5단계 A(개정 1 D12′): 그 쪽 그림 편집의 패치와 겹치는 편집은 image-overlap — 받아들이기 계산(computeOf)도 같은 패치로
  const patches = imagePatchesFor(lines, req.index, images);
  const { view, result } = await computeLines(lines, req.index, edits, patches, paragraphs, redactions);
  if (view.duplicate) return reply(empty("duplicate-page"));
  if (view.model === null) return reply(empty("unreadable"));
  const ordered = byLine(edits);
  const all = linePageInfo(view.model, result === null ? [] : ordered, result, { rotation: seenRotation(view, req.rotation), annots: view.annots });
  // 5단계 B1(I11): 가린 줄은 글을 비워(redacted) 찾기 단계부터 맞추지 않는다 — 셈하지도 않는다
  const areas = userAreas(lines, req.index, redactions);
  const info = redactLines(view.model, all, areas, formJudgesOf(lines, req.index, view.model, areas)); // 폼 안 글자는 계획과 같은 판정(과제 8b)
  if (info.block !== null) return reply(empty(info.block));
  const found = findPlaces(view.model, ordered, result, info, req.query, only?.line);
  const chosen = only === undefined ? found.lines : pickOnly(found.lines, only);
  const places = chosen.flatMap((l) => l.places);
  if (!req.judge || places.length === 0) return reply({ places, changes: null, block: null, truncated: found.truncated });
  const { wanted, fixed } = withheldParagraphLines(wantedEdits(chosen, edits, req.replacement), paragraphs); // 문단에 든 줄의 바꾸기는 conflict(5단계 D)
  // 살피기(찍힌 글자 판정)는 집합이 다 있어야 맞다 — 편집 없는 쪽의 첫 계산(computeLines)은 집합을 만들지 않는다. acceptLines 가 어차피 만드는 집합이다
  if (wanted.size > 0) await finishSet(lines);
  const fonted = attachFonts(view.model, wanted, edits, fonts, glyphPage(lines, req.index));
  const compute = paragraphs.length === 0 ? computeOf(lines, req.index, patches) : await paragraphCompute(lines, req.index, edits, patches, paragraphs, redactions);
  const accepted = await acceptLines(lines, req.index, edits, fonted, compute, turn);
  const outcomeOf = (line: number): ReplaceOutcome => fixed.get(line) ?? accepted.outcomes.get(line)!;
  const judged: ReplacePlace[] = places.map((p) => ({ ...p, outcome: outcomeOf(p.line) }));
  return reply({ places: judged, changes: accepted.changes, block: null, truncated: found.truncated });
}

/** only: 그 줄의 곳 가운데 [start, end) 가 꼭 맞는 곳 하나만(없으면 곳 없음) */
function pickOnly(lines: readonly FoundLine[], only: Only): FoundLine[] {
  const l = lines.find((x) => x.info.line === only.line);
  const p = l?.places.find((x) => x.start === only.start && x.end === only.end);
  return l === undefined || p === undefined ? [] : [{ ...l, places: [p] }];
}

/**
 * 곳 하나에 넣을 글(수정 1 Minor 2): 바꿀 말이 그 곳의 원래 글과 접어 같은 글이면(대소문자 등만 다르다) 곳 안의 공백 묶음은 원래 글자 그대로 두고 낱말만
 * 바꿀 말의 것으로 — 찾기가 공백 묶음을 한 칸으로 접어 맞췄을 뿐인데 친 공백 하나로 원래 공백 글자를 지우지 않게. 바꿀 말에 앞뒤 공백이 있거나 접어 다른
 * 글이면 친 그대로. 곳은 공백으로 시작·끝나지 않는다(찾을 말은 앞뒤 공백을 뗀다) — 그래서 낱말 수가 같다
 */
function segmentText(original: string, replacement: string): string {
  if (replacement.trim() !== replacement || prepareQuery(replacement) !== prepareQuery(original)) return replacement;
  const words = replacement.split(/\s+/u), runs = original.match(/\s+/gu) ?? [];
  if (runs.length !== words.length - 1) return replacement;
  return words.map((w, i) => w + (runs[i] ?? "")).join("");
}

/**
 * 곳이 있는 줄마다 새 편집(wanted) 또는 이미 정해진 곳 판정(fixed): 막힌 줄 → blocked + block, 곳 자리를 확신 못 한 줄 → bad-layout,
 * 지금 글을 거르면 잘리는 줄 → too-long, 거르면 글이 바뀌는 줄(탭·CR·LF 글자 — 다른 제어 문자 줄은 no-unicode 로 막혔다) → tab-break(수정 1 I1: 바꾸지 않은
 * 글자까지 공백이 된다), 바꾼 글이 너무 길면 too-long(거르기 전에 LINE_TEXT_MAX 를 넘으면 짓지도 않는다 — 곳 1,000개 × 바꿀 말 100,000 단위 같은 글을
 * 만들지 않게. 결과는 어차피 too-long 이라 성능 방어다), 바꾼 글 = 지금 글이면 바꾸지 않음(지금 판정 또는 그대로).
 * 새 편집은 그 줄의 기존 서식을 가져가되 글이 비면 뺀다(D1·D14). 기존 글꼴 선택은 가져가지 않는다 — 새 글에 새 글자가 있을 때만 attachFonts 가 담는다(D2)
 */
export function wantedEdits(lines: readonly FoundLine[], edits: readonly LineEditInput[], replacement: string): { wanted: Map<number, LineEditInput>; fixed: Map<number, ReplaceOutcome> } {
  const wanted = new Map<number, LineEditInput>(), fixed = new Map<number, ReplaceOutcome>();
  for (const { info, places, sure } of lines) {
    const n = info.line;
    if (info.block !== null) { fixed.set(n, { ok: false, reason: "blocked", block: info.block }); continue; }
    if (!sure) { fixed.set(n, { ok: false, reason: "bad-layout" }); continue; }
    const now = cleanLineText(info.text);
    if (now.clipped || now.text !== info.text) { fixed.set(n, { ok: false, reason: now.clipped ? "too-long" : "tab-break" }); continue; }
    const raw = info.text.length + places.reduce((s, p) => s + replacement.length - (p.end - p.start), 0);
    const clean = raw > LINE_TEXT_MAX ? null : cleanLineText(replaceInLine(info.text, places.map((p) => [p.start, p.end] as const), (seg) => segmentText(seg, replacement)));
    if (clean === null || clean.clipped) { fixed.set(n, { ok: false, reason: "too-long" }); continue; }
    if (clean.text === info.text) { fixed.set(n, { ok: true, verdict: info.verdict ?? UNCHANGED }); continue; }
    const format = clean.text === "" ? undefined : edits.find((e) => e.line === n)?.format;
    wanted.set(n, { line: n, print: info.print, text: clean.text, ...(format !== undefined ? { format } : {}) });
  }
  return { wanted, fixed };
}

/** 편집 목록 → 줄 번호별 판정(computeLines 와 같은 계산. 시험이 가짜 계산을 넣는 자리) */
export type LineCompute = (edits: readonly LineEditInput[]) => Promise<ReadonlyMap<number, LineJudgement>>;

const computeOf = (lines: SourceLines, index: number, images: readonly Patch[] = []): LineCompute => async (edits) => {
  const { result } = await computeLines(lines, index, edits, images);
  const order = byLine(edits);
  return new Map(result === null ? [] : order.map((e, i) => [e.line, result.outcomes[i]!] as const));
};

/**
 * 다른 편집과 상관없이 정해지는 거절(계획 단계 — acceptLines 참고): glyph-missing, 그리고 4단계 C 의 셋째 걸음 거절(font-lacks — 고른 글꼴에 그 글자가
 * 없거나 윤곽이 빔, glyph-type3 — Type 3 바탕). 셋 다 편집 하나와 원본 모형·고른 글꼴만으로 정해진다(line-encode.ts encodeChar)
 */
const INTRINSIC: ReadonlySet<string> = new Set(["glyph-missing", "font-lacks", "glyph-type3"]);
const intrinsic = (j: LineJudgement | undefined): boolean => j?.ok === false && INTRINSIC.has(j.reason);

const withLine = (s: readonly LineEditInput[], e: LineEditInput): LineEditInput[] => [...s.filter((x) => x.line !== e.line), e];

/** S 의 편집 가운데 before 에서 받아지던 것(skip 줄 빼고)이 after 에서도 받아지고 판정이 같은가 */
function keeps(s: readonly LineEditInput[], before: ReadonlyMap<number, LineJudgement>, after: ReadonlyMap<number, LineJudgement>, skip: ReadonlySet<number>): boolean {
  return s.every((e) => {
    const was = before.get(e.line), now = after.get(e.line);
    return skip.has(e.line) || was?.ok !== true || (now?.ok === true && sameVerdict(was.verdict, now.verdict));
  });
}

/**
 * 쪽 하나의 받아들이기(D15, F10 — 최종 검토 I1 에서 덩어리로). S₀ = base. 새 편집을 줄 번호 차례로 덩어리째 넣어 본다:
 * 덩어리를 S 에 모두 넣어 한 번 계산 — 덩어리의 새 편집이 모두 받아지고 S 에서 받아지던 편집이 모두 같은 판정으로 받아지면 S = S + 덩어리(다음 덩어리는 두 배),
 * 아니면 같은 자리에서 더 작게 다시(처음 거절된 새 편집 앞까지, 맨 앞이 거절이면 하나, 거절된 새 편집이 없으면 반). 덩어리가 하나면 예전의 하나씩 단계다
 * (새 편집이 받아지고 S 의 편집이 같은 판정이면 받고, 아니면 스스로 거절된 까닭 또는 conflict). 처음 덩어리(새 편집 모두)는 예전의 빠른 길이다.
 * 덩어리에서 glyph-missing 으로 거절된 새 편집은 다른 편집과 상관없는 거절이라 계산 없이 그 까닭으로 정하고 뺀다(찍히지 않은 글자 바꾸기처럼 곳마다 거절인 쪽).
 * 예전(빠른 길이 서지 않으면 하나씩)과 결과가 같다 — 단 한 덩어리 안에서 뒤 새 편집이 앞 새 편집의 판정(갈래)만 바꾸는 짝은, 예전의 빠른 길처럼
 * 둘 다 받는다(하나씩이면 뒤가 conflict. line-replace-accept.test.ts 의 경우 표). 계산 수는 거절 수의 몇 배쯤이고
 * MAX_ACCEPT_COMPUTES(S₀ 포함)에 닿으면 아직 정하지 못한 새 편집은 replace-limit(바꾸지 않음). 계산 사이에 turn.check 로 양보하고 그만두기를 본다.
 * 돌려주는 changes = 받아진 새 편집의 줄마다(줄 번호 차례) 그 편집(판정 포함, 접은 글이 있으면 그 글), "그대로"(unchanged — 글이 원본으로 돌아감)면 null.
 * 기존 편집은 싣지 않는다 — 앱이 건드리지 않는다(S₀ 에서 거절되던 깨진 편집도 그대로 남는다. protocol.ts LineReplaceResult 의 계약)
 */
export async function acceptLines(
  lines: SourceLines, index: number, base: readonly LineEditInput[], wanted: ReadonlyMap<number, LineEditInput>,
  compute: LineCompute = computeOf(lines, index), turn: Turn = NO_TURN,
): Promise<{ changes: ReplaceLineChange[]; outcomes: Map<number, ReplaceOutcome> }> {
  const news = byLine([...wanted.values()]);
  let computes = 0;
  const run = async (edits: readonly LineEditInput[]): Promise<ReadonlyMap<number, LineJudgement>> => {
    if (computes > 0) await turn.check();
    computes++;
    return compute(edits);
  };
  let st: AcceptState = { s: base, m: await run(base), queue: news, at: 0, size: news.length, good: 1 };
  const outcomes = new Map<number, ReplaceOutcome>();
  while (st.at < st.queue.length) {
    if (computes >= MAX_ACCEPT_COMPUTES) {
      for (const e of st.queue.slice(st.at)) outcomes.set(e.line, { ok: false, reason: "replace-limit" });
      break;
    }
    const block = st.queue.slice(st.at, st.at + Math.max(1, Math.min(st.size, st.queue.length - st.at)));
    const next = block.reduce(withLine, [...st.s]);
    const mn = await run(next);
    st = block.length === 1 ? afterOne(st, block[0]!, next, mn, outcomes) : afterBlock(st, block, next, mn, outcomes);
  }
  return { changes: changesOf(news, st.s, st.m), outcomes };
}

/**
 * 받아들이기의 걸음 상태: s·m = 지금 받아진 편집과 그 판정, queue = 아직 남은 새 편집(스스로 정해진 거절을 빼 간다), at = 아직 정하지 않은 첫 새 편집,
 * size = 다음 덩어리 크기, good = 마지막으로 받아진 덩어리 크기(하나씩 단계 뒤 다시 키울 때)
 */
interface AcceptState {
  readonly s: readonly LineEditInput[]; readonly m: ReadonlyMap<number, LineJudgement>;
  readonly queue: readonly LineEditInput[]; readonly at: number; readonly size: number; readonly good: number;
}

/** 하나씩 단계: 새 편집이 받아지고 S 의 편집이 같은 판정이면 받고, 아니면 스스로 거절된 까닭 또는 conflict */
function afterOne(st: AcceptState, e: LineEditInput, next: readonly LineEditInput[], mn: ReadonlyMap<number, LineJudgement>, outcomes: Map<number, ReplaceOutcome>): AcceptState {
  const own = mn.get(e.line)!;
  const taken = own.ok && keeps(st.s, st.m, mn, new Set([e.line]));
  outcomes.set(e.line, own.ok && !taken ? { ok: false, reason: "conflict" } : toOutcome(own));
  return { ...st, ...(taken ? { s: next, m: mn } : {}), at: st.at + 1, size: Math.max(2, st.good) };
}

/** 덩어리 하나를 넣어 본 뒤: 모두 받아짐 / 스스로 정해진 거절 걸러 내기 / 더 작게 다시 */
function afterBlock(st: AcceptState, block: readonly LineEditInput[], all: readonly LineEditInput[], ma: ReadonlyMap<number, LineJudgement>, outcomes: Map<number, ReplaceOutcome>): AcceptState {
  if (block.every((e) => ma.get(e.line)?.ok === true) && keeps(st.s, st.m, ma, new Set(block.map((e) => e.line)))) {
    for (const e of block) outcomes.set(e.line, toOutcome(ma.get(e.line)!));
    return { ...st, s: all, m: ma, at: st.at + block.length, size: block.length * 2, good: block.length };
  }
  if (block.some((e) => intrinsic(ma.get(e.line)))) {
    // glyph-missing 은 계획 단계(planLineEdit — 편집마다 원본 모형에서, 다른 편집과 상관없이: line-apply.ts planAll)의 거절이라 어느 S 에서나 같다 —
    // 예전의 하나씩 단계도 그 까닭(글자 포함)으로 거절하고 S 를 그대로 둔다. 그래서 계산 없이 정하고 남은 차례에서 뺀 뒤 같은 덩어리의 나머지를 다시
    const gone = new Set(block.filter((e) => intrinsic(ma.get(e.line))).map((e) => e.line));
    for (const e of block) if (gone.has(e.line)) outcomes.set(e.line, toOutcome(ma.get(e.line)!));
    const queue = [...st.queue.slice(0, st.at), ...st.queue.slice(st.at).filter((e) => !gone.has(e.line))];
    return { ...st, queue, size: block.length - gone.size > 0 ? block.length - gone.size : Math.max(2, st.good) };
  }
  // 처음 거절된 새 편집 앞까지만 다시(그 앞은 대개 받아진다), 맨 앞이 거절이면 하나씩, 새 편집은 모두 받아졌는데 기존 편집이 바뀌었으면 반으로
  const first = block.findIndex((e) => ma.get(e.line)?.ok !== true);
  return { ...st, size: first > 0 ? first : first === 0 ? 1 : Math.ceil(block.length / 2) };
}

/**
 * 받아진 새 편집의 줄만(수정 1 I2): 판정은 최종 S 의 것(뒤에 받은 편집도 앞 편집의 판정을 바꾸지 않았다 — keeps). 글꼴 선택은 판정에 새 글자(added)가
 * 있을 때만 싣는다(정규형 — 4단계 C D2·core/line-edits.ts isLineEdit)
 */
function changesOf(news: readonly LineEditInput[], s: readonly LineEditInput[], m: ReadonlyMap<number, LineJudgement>): ReplaceLineChange[] {
  return news.flatMap((e): ReplaceLineChange[] => {
    const o = m.get(e.line);
    if (!s.includes(e) || o?.ok !== true) return [];
    if (o.unchanged) return [{ line: e.line, edit: null }];
    const { font, ...rest } = e;
    const keep = font !== undefined && (o.verdict.added ?? 0) > 0;
    return [{ line: e.line, edit: { ...rest, ...(keep ? { font } : {}), text: o.text ?? e.text, verdict: o.verdict } }];
  });
}
