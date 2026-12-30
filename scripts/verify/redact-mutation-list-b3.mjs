// 5단계 B3 과제 17: 남은 곳 찾기·지우기의 변이 R60~R71(계획 과제 17 표)과 검증기 민감도 R72~R77(고침 2 N8)·R78(최종 고침 판정 16 — 두 원본 추출·나누기). 꼴은 redact-mutation-list-b2.mjs 와 같다 — 변이마다 잡을 시험 파일(test)을 적고,
// 실행기(redact-mutations.mjs)는 그 파일을 먼저 돌린다(src/core 시험은 redactTests() 밖이라 그 파일이 잡아야 한다).
// 바꿀 글(old)은 과제 17 시작 때(브랜치 feat/stage5b3-remaining-search, 154ebe4) 실제 소스에서 골랐다.
// R61 은 낱말의 하이픈 뺀 꼴(addWord)을 뺀다 — 줄 끝 이음(addJoins)의 두 꼴은 같은 함수를 쓰지 않아 따로 남는다. 시험이 두 방향(하이픈 있는 글·뺀 글)을 다 본다.
// R70 의 "4단계 상자"는 4단계 A 의 줄 상자 규칙(line-glyph-box.ts glyphsBox — 원점~전진, 기준선 아래 0.22em·위 0.88em)을 글자 하나에 쓴 것이다(판정 상자는 −0.25em·1.0em + 글꼴 상자).

/** 민감도 변이(R72~R76)가 잡을 시험: 합성 B3 판정이 모두 PASS 인지 */
const SYNTHETIC_TEST = "scripts/verify/redact-b3-synthetic.test.mjs";

/** 변이: { name, what, file(저장소 기준), old(정확히 한 번), new, test(그 변이를 잡을 시험 파일 — 저장소 기준) } */
export const B3_MUTATIONS = Object.freeze([
  { name: "R60", what: "줄 말 빼기", file: "src/core/remnant-text.ts", old: "if (clusters(f) >= 2 && HAS_WORD.test(f) && f.length <= REMNANT_LINE_MAX_CHARS) put(out, f, \"line\");", new: "", test: "src/core/remnant-text.test.ts" },
  { name: "R61", what: "하이픈 두 꼴 빼기(낱말의 하이픈 뺀 꼴)", file: "src/core/remnant-text.ts", old: "  const g = stripHyphens(f);\n  if (clusters(g) >= 2) put(out, g, \"joined\");\n", new: "", test: "src/core/remnant-text.test.ts" },
  { name: "R62", what: "라틴 소문자 빼기", file: "src/core/remnant-text.ts", old: "  return LATIN.test(n) ? n.toLowerCase() : n;", new: "  return n;", test: "src/core/remnant-text.test.ts" },
  { name: "R63", what: "공백 지우기 빼기", file: "src/core/remnant-text.ts", old: "segment.replace(SPACES, \"\").replace(SOFT_HYPHEN, \"\")", new: "segment.replace(SOFT_HYPHEN, \"\")", test: "src/core/remnant-text.test.ts" },
  { name: "R64", what: "UTF-16LE 풀기 빼기", file: "src/engine/pdf-text-string.ts", old: "[\"\\xFF\\xFE\", \"utf-16le\"], ", new: "", test: "src/engine/pdf-text-string.test.ts" },
  { name: "R65", what: "/RC 빼기", file: "src/engine/remnant-annots.ts", old: "const ANNOT_KEYS = [\"Contents\", \"RC\", \"T\", \"Subj\"] as const;", new: "const ANNOT_KEYS = [\"Contents\", \"T\", \"Subj\"] as const;", test: "src/engine/remnant-annots.test.ts" },
  { name: "R66", what: "XMP 속성 값 빼기", file: "src/core/xml-text.ts", old: "      for (const v of values) k.buf.push(v, \" \");\n", new: "", test: "src/core/xml-text.test.ts" },
  { name: "R67", what: "폼 안 글자 빼기(쪽 글에서 폼 안 글자의 글을 지움)", file: "src/engine/remnant-page-glyphs.ts", old: "const glyphs = read.glyphs.map((g, i) => ({ text: g.text, box: boxes[i]!, line: lineOf[i]! }));", new: "const glyphs = read.glyphs.map((g, i) => ({ text: g.inForm ? null : g.text, box: boxes[i]!, line: lineOf[i]! }));", test: "src/engine/remnant-page-glyphs.test.ts" },
  { name: "R68", what: "목적지 /Next 사슬 안 고치기(직접 /Next 사전을 걷지 않음)", file: "src/engine/scrub-dest-refs.ts", old: "    for (const [, v] of d.entries()) if (container(v)) stack.push([v, depth + 1]);", new: "    for (const [k, v] of d.entries()) if (container(v) && k !== N(\"Next\")) stack.push([v, depth + 1]);", test: "src/engine/scrub-dests.test.ts" },
  { name: "R69", what: "지운 것의 정리 사슬(settleRedacted) 생략", file: "src/engine/build-scrub-hook.ts", old: "  if (o.gone.size > 0) return settleRedacted(ctx.pdf, ctx.rebuilt, { ...EMPTY_REDACTED, annots: o.gone, widgetGone: o.fieldTouched });", new: "  if (o.gone.size > 0) return null;", test: "src/engine/scrub-found.test.ts" },
  { name: "R70", what: "영역 상자를 판정 상자 대신 글자 4단계 상자로", file: "src/engine/remnant-page-glyphs.ts", old: "    if (!(g.inForm || g.show < 0)) return judgeBox(judgeOf(g, frames.inkFrame(g)));", new: "    if (!(g.inForm || g.show < 0)) return [Math.min(g.x, g.x + g.ax), g.y - 0.22 * Math.abs(g.sizePt), Math.max(g.x, g.x + g.ax), g.y + 0.88 * Math.abs(g.sizePt)] as Box;", test: "src/engine/remnant-page-hits.test.ts" },
  { name: "R71", what: "/AF 남기기", file: "src/engine/scrub-attachments.ts", old: "  for (const holder of places.afHolders) holder.delete(N(\"AF\"));\n", new: "", test: "src/engine/scrub-attachments.test.ts" },
  // 검증기 민감도(고침 2 N8 — 재검토 M7): 엔진 한 곳을 망가뜨리면 합성 B3 판정이 FAIL 해 redact-b3-synthetic.test.mjs 가 잡아야 한다. R77 은 엔진 단위 시험이 잡는다.
  // expect(최종 고침 T17 m3): 실패해야 할 합성 기준 — 실행기가 그 기준의 시험("합성 B3 rN")이 실패했는지 본다(pinned)
  { name: "R72", what: "위젯 /AP 지우기 생략(민감도)", file: "src/engine/scrub-fields.ts", old: "for (const w of widgetsOf(c, field, index)) w.delete(N(\"AP\"));", new: "for (const w of widgetsOf(c, field, index)) void w;", test: SYNTHETIC_TEST, expect: "r2" },
  // R73(최종 고침에서 바꿈): 걸이 문 무시는 C1 뒤 같은 뜻 변이가 됐다(깃발을 다 끄면 걸이가 돌아도 바꾸는 것이 없다). 효력을 보는 다른 한 곳인 저장 지름길로 옮겼다 —
  // 원본 둘 추출 조각(isPristine)이 원본 그대로 나가 합성 r2(두 원본 조각, 판정 16)가 FAIL 해야 한다
  { name: "R73", what: "저장 지름길이 지우기 효력을 보지 않음(민감도 — C1 되돌림)", file: "src/engine/build.ts", old: "const pristine = isPristine(state) && !scrubsInEffect(state);", new: "const pristine = isPristine(state);", test: SYNTHETIC_TEST, expect: "r2" },
  { name: "R74", what: "말 걸린 /Info 간접 글 비우기 생략(민감도 — E2·N6)", file: "src/engine/scrub-meta.ts", old: "  emptyHitText(ctx.pdf.context, t.emptyRefs, t.emptySlots);\n", new: "", test: SYNTHETIC_TEST, expect: "r2" },
  { name: "R75", what: "XMP 주인 /Metadata 끊기 생략(민감도)", file: "src/engine/scrub-meta.ts", old: "  ctx.pdf.catalog.delete(N(\"Metadata\"));\n  let xmp = 0;\n  for (const target of t.xmp) {\n    for (const owner of target.owners) owner.delete(N(\"Metadata\"));", new: "  let xmp = 0;\n  for (const target of t.xmp) {\n    void target;", test: SYNTHETIC_TEST, expect: "r2" },
  // R76 은 곳 셈(r1)이 아니라 r2 의 "확인 창 셈 = 저장 셈"(docInfo)이 잡는다 — 세는 열쇠가 늘면 확인 창 셈만 달라진다(최종 고침에서 실행으로 확인)
  { name: "R76", what: "/ModDate 를 곳으로 세기(민감도 — E1 되돌림)", file: "src/engine/remnant-meta.ts", old: "const counted = !REWRITTEN_INFO_KEYS.has(k.decodeText());", new: "const counted = true;", test: SYNTHETIC_TEST, expect: "r2" },
  { name: "R77", what: "말 없는 /Info 공유 글까지 비우기(N2 되돌림)", file: "src/engine/remnant-meta.ts", old: "      else if (n > 0 || (!counted && matches(index, text))) {\n", new: "      else {\n", test: "src/engine/scrub-info-shared-match.test.ts" },
  { name: "R78", what: "떼어 낸 상태(추출·나누기)가 지우기를 잇지 않음(민감도 — 판정 16)", file: "src/core/scrubs.ts", old: "  !scrubsInEffect(state) ? NO_SCRUBS : state.scrubs.scope", new: "  true ? NO_SCRUBS : state.scrubs.scope", test: SYNTHETIC_TEST, expect: "r2" },
]);
