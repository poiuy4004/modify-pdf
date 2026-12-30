// 5단계 D 과제 16(계획 D26·R12): 문단 엔진 소스의 한 곳을 바꾸면 문단 시험이 실패해야 한다(약속이 시험으로 지켜지는가).
// 실행은 paragraph-mutations.mjs(form-mutations.mjs 꼴 — 소스를 잠깐 바꾸고 시험을 돌린 뒤 되돌린다). 여기는 표와 시험 파일 목록만.
// old 는 과제 16 시작 때(961034f) 실제 소스에서 정확히 한 번 나오는 글로 골랐다. 계획이 낸 글에서 코드가 옮겨 간 것은 같은 뜻의 지금 줄로 고쳤다:
// P-f(placeRows 의 g.line.text) · P-g(지문 확인 줄) · P-i(room.overlaps) · P-x(refusalOf 의 verify 줄) · P-ae(D35 줄의 block 필드) — 같은 파일,
// P-h·P-r·P-s·P-t — 자리 판정이 paragraph-room.ts 로 옮겨 감(P-r 은 clipRefuses 부르기, P-s 는 complex 갈래), P-j — 바탕 장애물 좁히기(covers + BACKDROP_TOL),
// P-o — putParagraphEdit 가 paragraph-edit-ops.ts 로 옮겨 감. P-ai~P-ak 는 과제 16 이 더했다(stampClash·dropRedacted 둘).
// 고침 1: P-j 의 old 를 shapes(늘 장애물인 경로 — F3)가 붙은 지금 줄로 고쳤고, P-al~P-ap(F1 무른 하이픈·F2 넘침 거절·F3 바탕 가르기)를 더했다.
// 고침 2: P-j 의 old 를 kept 줄로 고쳤고, P-aq(장애물을 쪽 상자로 자르기 — 검토 I1)를 더했다. 고침 3: path-rect.test.ts 를 그물에 넣고 P-ar(h 닫기)를 더했다.
// 최종 검토 고침: 쓰기 문 시험(writing-gate·note-gate.test.ts — held 갈래가 문단 편집의 일부)을 그물에 넣고 P-as(held 로 넘어감을 끝으로 보지 않음 — I1)를 더했다.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./common.mjs";

/**
 * 돌릴 시험: src/{engine,app,core,ui} 의 paragraph-*.test.ts 와 문단 바탕 가르기의 사각형 판별 시험 path-rect.test.ts(고침 3 — 재검토),
 * 문단 세션의 held 갈래를 지키는 쓰기 문 시험 writing-gate·note-gate.test.ts(최종 검토 I1)(저장소 기준 경로, 정렬)
 */
export function paragraphTests(root = ROOT) {
  const dirs = ["src/engine", "src/app", "src/core", "src/ui"];
  return dirs.flatMap((d) => readdirSync(join(root, d)).filter((f) => /^(paragraph-.*|path-rect|writing-gate|note-gate)\.test\.ts$/u.test(f)).map((f) => `${d}/${f}`)).sort();
}

const VERIFY = "src/engine/paragraph-verify.ts", STAMP = "src/engine/paragraph-stamp.ts", PLAN = "src/engine/paragraph-plan.ts", APPLY = "src/engine/paragraph-apply.ts";
const FLOW = "src/app/paragraph-flow.ts", ROOM = "src/engine/paragraph-room.ts", WRITE = "src/engine/text-edit-write.ts";

/** 변이: { name, what, file, old(정확히 한 번), new, test(이 변이를 잡아야 하는 시험 이름의 일부) } */
export const PARAGRAPH_MUTATIONS = Object.freeze([
  { name: "P-a", what: "도장 글자의 원점 확인 생략(D4)", file: VERIFY, old: "      if (Math.abs(g.x - want.x) > PARAGRAPH_STAMP_TOL_PT || Math.abs(g.y - want.y) > PARAGRAPH_STAMP_TOL_PT) return plan.line;\n", new: "", test: "기대 원점이 어긋난 도장" },
  { name: "P-b", what: "도장 줄의 다시 묶기 확인 생략(D4)", file: VERIFY, old: "      if (l === undefined || l.last !== at + want.count - 1 || l.text !== want.text || l.block !== null) return plan.line;\n", new: "", test: "줄 글 기대가 다르면" },
  { name: "P-c", what: "뒤 글자 색인에 도장 수를 더하지 않음(D5)", file: "src/engine/line-shift.ts", old: "[{ end: p.stamp.at - 1, delta: p.stamp.count }]", new: "[{ end: p.stamp.at - 1, delta: 0 }]", test: "뒤 블록 글자의 원점은 그대로" },
  { name: "P-d", what: "글자 수 확인에 도장을 넣지 않음(D5)", file: "src/engine/line-verify.ts", old: "t + p.delta + (p.stamp?.count ?? 0)", new: "t + p.delta", test: "가운데 줄을 지우고 새 줄을 찍으면" },
  { name: "P-e", what: "채움이 아닌 렌더 모드에도 찍기(D6)", file: STAMP, old: "  if (s.mode !== 0 || fill === null || isPatternFill(", new: "  if (fill === null || isPatternFill(", test: "unpaintable" },
  { name: "P-f", what: "글이 같은 줄도 지우고 다시 찍기(D1)", file: PLAN, old: "    if (g !== undefined && now !== undefined && g.line.text === now.text) continue; // 같은 줄 — 건드리지 않는다\n", new: "", test: "바뀐 줄만 지우고 찍는다" },
  { name: "P-g", what: "지문 확인 생략", file: PLAN, old: "  if (input.lines.some((n, i) => model.lines[n] !== undefined && model.lines[n]!.print !== input.prints[i])) return no(\"print-mismatch\");\n", new: "", test: "거절: 지문 다름" },
  { name: "P-h", what: "쪽 끝 거절 생략(8.2)", file: ROOM, old: "  if (grownBoxes.some((b) => beyondPage(b, model.deps.bounds))) return no(\"page-end\");\n", new: "", test: "page-end" },
  { name: "P-i", what: "겹침을 늘 없다고 알림(8.2)", file: PLAN, old: "overlap: room.overlaps.length > 0, ...added };", new: "overlap: false, ...added };", test: "overlap 과 그 상자" },
  { name: "P-j", what: "원래 문단을 덮던 바탕도 장애물로(D18)", file: "src/engine/paragraph-grow.ts", old: "  const kept = [...[...others, ...paint, ...annots].filter((b) => !covers(b, para, PARAGRAPH_BACKDROP_TOL_PT)), ...shapes];", new: "  const kept = [...others, ...paint, ...annots, ...shapes];", test: "장애물이 아니다" },
  { name: "P-k", what: "지우기가 거절된 문단을 빼지 않음(D7)", file: APPLY, old: "      plans.delete(i);\n      dropped = true;", new: "      dropped = false;", test: "지우기를 4단계가 거절하면" },
  { name: "P-l", what: "줄 편집이 쓴 줄을 문단이 함께 씀(D9)", file: APPLY, old: "    if (clash !== undefined) return void (out[i] = { ok: false, reason: \"taken\", line: clash });\n", new: "", test: "문단의 줄에 줄 편집이 걸려 있으면" },
  { name: "P-m", what: "양쪽 맞춤 판별 생략(8.2)", file: "src/engine/paragraph-shape.ts", old: "  if (looksJustified(geoms.map((g) => g.end))) return no(\"justified\");\n", new: "", test: "양쪽 맞춤으로 보이는 문단은 justified" },
  { name: "P-n", what: "CJK 사이에 공백을 넣어 잇기(D16)", file: "src/core/paragraph-join.ts", old: "  if (isCjk(lastChar(a)) && isCjk(firstChar(b))) return { head: a, gap: \"\" };\n", new: "", test: "CJK 끼리는 붙이고" },
  { name: "P-o", what: "문단을 넣을 때 그 줄의 줄 편집을 남김(D10)", file: "src/core/paragraph-edit-ops.ts", old: "kept = lines.filter((e) => !taken.has(e.line));", new: "kept = lines;", test: "줄 편집을 함께 없앤다" },
  { name: "P-p", what: "저장 검사 6 생략(GC19)", file: WRITE, old: "    if (o === undefined || !o.ok || o.unchanged || !sameParagraphVerdict(o.verdict, p.verdict)) throw refused(target, p.lines[0]!, \"verify\");\n", new: "", test: "검사 6" },
  // 개정 1(사전 검토 반영)이 더한 검사의 변이
  { name: "P-q", what: "도장의 Tm 수치를 깎아 적음(D33)", file: STAMP, old: ".map(exact).join(\" \")} Tm", new: ".map((v) => String(Math.round(v * 10) / 10)).join(\" \")} Tm", test: "수치를 깎지 않고 적는다" },
  { name: "P-r", what: "클립 상자 확인 생략(D34)", file: ROOM, old: "  if (clipRefuses(shape, clip, rowBoxes, grownBoxes.length)) return no(\"clipped\");\n", new: "", test: "클립 사각형 밖으로 늘어나면 clipped" },
  { name: "P-s", what: "사각형이 아닌 클립에서도 늘리기를 받음(D34)", file: ROOM, old: "  if (clip.kind === \"complex\") return grown > 0;", new: "  if (clip.kind === \"complex\") return false;", test: "사각형이 아닌 클립이면" },
  { name: "P-t", what: "찍는 줄의 같은 기준선 충돌 확인 생략(D37)", file: ROOM, old: "  if (collides(model, shape, spans)) return no(\"overprint\");", new: "  if (false) return no(\"overprint\");", test: "overprint 로 거절한다" },
  { name: "P-u", what: "가린 줄이 낀 문단을 받음(D35)", file: PLAN, old: "  if (gone !== undefined) return { ok: false, reason: \"blocked\", line: gone, block: \"redacted\" }; // D35\n", new: "", test: "blocked(redacted) — D35" },
  { name: "P-v", what: "새 줄 상자가 가리기 영역에 닿아도 받음(D35)", file: APPLY, old: "env.areas?.some((a) => intersects(r.plan!.box, a)) === true", new: "false", test: "새 줄 상자가 적용된 가리기 영역에 닿으면" },
  { name: "P-w", what: "빈 글을 거절하지 않음(D36)", file: PLAN, old: "  if (input.text === \"\") return no(\"empty\");", new: "  if (false) return no(\"empty\");", test: "빈 글은 empty" },
  { name: "P-x", what: "도장 확인 실패를 지우기 거절로 알림(D37)", file: APPLY, old: "  if (e.stamp !== undefined && o !== undefined && !o.ok && o.reason === \"verify\") return { ok: false, reason: \"verify\", line: e.line };", new: "  if (false) return { ok: false, reason: \"verify\", line: e.line };", test: "까닭을 가른다(D37)" },
  { name: "P-y", what: "정리하지 않은 글을 그대로 보냄(D36)", file: FLOW, old: "toParagraphInput({ ...draft, text })", new: "toParagraphInput(draft)", test: "정리해서 보낸다" },
  { name: "P-z", what: "문단 편집에 든 줄을 새 문단으로 엶(D40)", file: FLOW, old: "  const mine = edits.find((e) => e.lines.includes(line));", new: "  const mine = edits.find(() => false);", test: "그 편집을 다시 연다" },
  { name: "P-aa", what: "다른 문단 편집의 줄을 처음 상자에 넣음(D40)", file: FLOW, old: "  const run = freeRun(cand.chain, line, new Set(taken));", new: "  const run = cand.chain;", test: "그 편집을 다시 연다" },
  { name: "P-ab", what: "조합 ref 를 보지 않음(D22)", file: "src/ui/paragraph-editor-keys.ts", old: "  if (composing || e.isComposing || e.keyCode === 229) return \"none\";", new: "  if (e.isComposing || e.keyCode === 229) return \"none\";", test: "조합의 세 겹" },
  { name: "P-ac", what: "줄을 더할 때 고친 글을 버림(D40)", file: "src/ui/paragraph-select.ts", old: "cleanParagraphText(joinLines(how === \"add-above\" ? [t, s.text] : [s.text, t])).text", new: "initialText(infos, lines)", test: "고친 글을 버리지 않고" },
  { name: "P-ad", what: "다른 문단 편집의 줄을 더함(D40)", file: "src/ui/paragraph-select.ts", old: "    if (s.taken.includes(added)) return { ok: false, reason: \"in-other-paragraph\" };\n", new: "", test: "in-other-paragraph, 사슬 끝이면 edge" },
  // 개정 2(사전 재검토 반영)가 더한 검사의 변이
  { name: "P-ae", what: "가린 줄이 낀 문단 편집을 다시 엶(D35 — F3)", file: FLOW, old: "  if (mine !== undefined && cand.refusal === \"blocked\" && cand.block === \"redacted\") return { ok: false, reason: \"blocked\", block: \"redacted\" };\n", new: "", test: "가린 줄이 낀 문단 편집은 다시 열지 않는다" },
  { name: "P-af", what: "그대로가 된 문단을 초안의 첫 줄로 찾아 없앰(F11)", file: FLOW, old: "find((e) => e.lines.some((n) => draft.lines.includes(n)));", new: "find((e) => e.lines[0] === draft.lines[0]);", test: "저장된 그 편집이 없어진다" },
  { name: "P-ag", what: "클립 판정을 가로만 봄(D34 — F1)", file: "src/engine/paragraph-clip.ts", old: " && box[1] >= room[1] - tol && box[3] <= room[3] + tol;", new: ";", test: "일부만 걸친 줄도 clipped" },
  { name: "P-ah", what: "조합 중에도 판정을 물음(D22 — F12)", file: "src/ui/paragraph-judge-run.ts", old: "  if (run.paused) {", new: "  if (false) {", test: "조합 중(paused)에는 판정을 묻지 않고" },
  // 과제 16 이 더한 변이(조정자 이월): 도장 자리 부딪힘의 막기(M9)·dropRedacted 의 범위(과제 15)·늘어난 줄만 가려진 문단(과제 12)
  { name: "P-ai", what: "줄 패치가 도장 자리를 품거나 같은 자리에 끼워도 받음(D5 — stampClash, 검토 M9)", file: VERIFY, old: "    if (patches.some((q) => (q.start < at && at < q.end) || (q.start === q.end && q.start === at))) return p.line;\n", new: "", test: "줄 패치가 같은 자리에 끼워 넣으면" },
  { name: "P-aj", what: "dropRedacted 가 가려서 거절된 문단만이 아니라 모든 거절 문단을 뺌(과제 15 고침 2 R-m1)", file: WRITE, old: "o !== undefined && !o.ok && o.reason === \"blocked\" && o.block === \"redacted\";", new: "o !== undefined && !o.ok;", test: "빼는 것은 가려서 거절된(blocked/redacted) 문단뿐" },
  { name: "P-ak", what: "저장(build)에도 dropRedacted 를 켬 — 가린 문단을 말없이 빼고 저장(D35)", file: "src/engine/build.ts", old: "redact?.mode === \"report\" || redact?.dropRedactedParagraphs === true", new: "true", test: "저장은 여전히 line-edit-refused" },
  // 과제 16 고침 1(조정자 판정 F1·F2·F3)
  { name: "P-al", what: "줄 나눔 동안 폭 0 분류 글자를 지키지 않음 — 줄 끝 무른 하이픈이 사라짐(F1)", file: "src/engine/paragraph-flow.ts", old: "    if (!IGNORABLE.test(ch)) continue;", new: "    continue;", test: "F1: 줄 나눔 자리의 무른 하이픈" },
  { name: "P-am", what: "문단 폭을 넘는 줄을 거절하지 않음(F2)", file: "src/engine/paragraph-flow.ts", old: "  if (shielded.some((t, i) => measure(fitText(t)) > (i === 0 ? firstMax : restMax))) return { ok: false, reason: \"too-long\" };\n", new: "", test: "F2: 문단 폭보다 넓은 글자 하나" },
  { name: "P-an", what: "칠한 경로면 모양을 보지 않고 바탕으로(지도 조각도 빠짐 — F3)", file: "src/engine/paragraph-grow.ts", old: "!(BACKDROP_FILLS.has(it.op) && it.rect)", new: "!BACKDROP_FILLS.has(it.op)", test: "F3: 문단을 덮는 복잡한 경로" },
  { name: "P-ao", what: "획만 그은 사각형도 바탕으로(F3)", file: "src/engine/paragraph-grow.ts", old: "!(BACKDROP_FILLS.has(it.op) && it.rect)", new: "!it.rect", test: "F3: 획만 그은 사각형" },
  { name: "P-ap", what: "사각형 판정이 변의 방향을 보지 않음 — 돌린 사각형·네 점 다각형도 사각형(F3)", file: "src/engine/path-rect.ts", old: "    return kinds.every((k, i) => k !== null && k !== kinds[(i + 1) % 4]);", new: "    return true;", test: "F3: 칠한 re·닫힌 네 점" },
  // 과제 16 고침 2(검토 I1)
  { name: "P-aq", what: "장애물 상자를 쪽 상자로 자르지 않음 — 모양 모르는 경로의 ±Infinity 가 판정 응답에 실려 internal(I1)", file: "src/engine/paragraph-grow.ts", old: "  return kept.map((b) => clipTo(b, model.deps.bounds)).filter((b) => b[0] < b[2] && b[1] < b[3]);", new: "  return kept;", test: "고침 2 I1: 모양을 모르는 경로의 장애물은 쪽 상자로" },
  { name: "P-ar", what: "h 로 닫아도 사각형 판별에 알리지 않음 — 닫힌 삼각형 + 가시가 사각형(바탕)으로(검토 m1)", file: "src/engine/redact-path.ts", old: "    this.shape.close();\n", new: "", test: "m1: h 로 닫힌 하위 경로 뒤의 l 은 새 하위 경로" },
  { name: "P-as", what: "다른 쓰는 중이 끝나 held 로 넘어감을 끝으로 보지 않음 — 미룬 누르기·내려받기가 문단이 닫힐 때까지 매달림(최종 검토 I1)", file: "src/ui/writing-gate.ts", old: "    const ended = s === null || (!fromHeld && s.status.kind === \"held\");", new: "    const ended = s === null;", test: "최종 검토 I1 ①" },
]);
