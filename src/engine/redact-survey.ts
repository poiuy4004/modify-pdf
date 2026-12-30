// 한 쪽 가리기의 훑기(5단계 B2 과제 6a — 계획 D3). 두 걸음 판정의 첫 걸음: 글자 읽기 → 쪽 훑기 → 글자 고르기 → 쪽 막음 → 폼 호출 나무.
// 계획(redact-page.ts planPageRedaction)과 풀 그림 모으기(redactNeeds)가 **같은 이 함수**를 부른다 — 계획이 책에 묻는 출처는 늘 redactNeeds 가 낸 것 안에 든다.
// 5단계 B2 과제 8a: 폼 안 글자는 쪽에서 고르지 않고(pickGlyphs) 폼 호출 나무를 함께 읽는다(readFormCalls). 풀지 못한 /Form·
// 읽지 못한 폼 안은 쪽 전체 막음(D16), 상한(form-limit)은 나무로 넘겨 판정 쪽이 겹치는 영역만 막는다(I9). 폼 안 그림 필요의 출처 call 은 호출 번호다.
// 과제 10 이 D34 의 중간 상태 스위치(RedactMode — 그림 "b1"·"rewrite-xobject", 폼 "b1")를 지웠다: 늘 그림은 다시 쓰고 폼은 사본을 뜬다.
import type { RedactBlockReason } from "../core/redact-report.ts";
import { readGlyphs } from "./line-glyphs.ts";
import { annotEntries } from "./redact-annots.ts";
import { readFormCalls, type FormCall, type FormTree } from "./redact-form-read.ts";
import { pickGlyphs, type GlyphPickResult } from "./redact-glyphs.ts";
import { imageNeedsOf, mergeNeeds, type ImageNeed } from "./redact-image-plan.ts";
import type { RedactPageInput } from "./redact-page.ts";
import type { PageFacts } from "./redact-page-judge.ts";
import { scanPage } from "./redact-scan.ts";

/** 훑은 쪽: 판정에 쓰는 사실과 영역별 글자 고르기, 폼 호출 나무(펼침 또는 상한 물러섬 — 쪽 전체 막음은 여기서 이미 걸렀다) */
export interface PageSurvey {
  readonly facts: PageFacts;
  readonly picks: GlyphPickResult;
  readonly forms: Exclude<FormTree, { readonly box: null }>;
}

/** 쪽을 훑는다. 내용을 읽지 못하면 content-unreadable, 과제 2 의 쪽 막음이면 그 까닭(쪽 전체) */
export function surveyPage(input: RedactPageInput): PageSurvey | { readonly blocked: RedactBlockReason } {
  const { ctx, content, resources, areas } = input;
  const read = readGlyphs(content, input.res);
  const items = scanPage(ctx, content, resources);
  if (read === null || items === "unreadable") return { blocked: "content-unreadable" };
  const picks = pickGlyphs(read, areas);
  if (picks.pageBlocked !== null) return { blocked: picks.pageBlocked };
  const forms = readFormCalls(ctx, content, resources, input.res, items);
  if ("box" in forms) return { blocked: forms.blocked };
  const propsMarked = (name: string): boolean => input.res.propsMarked(name);
  return { facts: { read, items, annots: annotEntries(ctx, input.annots, input.rotation), ownStart: input.ownStart, propsMarked }, picks, forms };
}

/**
 * 이 쪽에서 풀어야 할 그림 출처(D3): 영역 막힘과 상관없이 어느 영역에 일부만 걸친 원래 그림 모두(XObject·인라인) — 펼친 폼 호출 안의 것도(출처 call =
 * 호출 번호, 인라인 자리는 그 호출 내용 기준). 쪽이 막히면 계획도 막으므로 빈 목록. 상한으로 물러서면(form-limit) 폼 안 것은 없다(사본을 만들지 않는다)
 */
export function redactNeeds(input: RedactPageInput): readonly ImageNeed[] {
  return redactNeedsAndCalls(input).needs;
}

/**
 * redactNeeds 와 같은 목록과 그 쪽의 폼 호출 나무(호출 안 인라인 출처의 재료는 그 호출 내용·자원으로 만든다 — 과제 8b, 6c 검토 M7).
 * 호출은 출처 call 번호로 찾는다(FormCall.id)
 */
export function redactNeedsAndCalls(input: RedactPageInput): { readonly needs: readonly ImageNeed[]; readonly calls: readonly FormCall[] } {
  if (input.areas.length === 0) return { needs: [], calls: [] };
  const s = surveyPage(input);
  if ("blocked" in s) return { needs: [], calls: [] };
  const rects = input.areas.map((a) => a.rect);
  const needs = imageNeedsOf(s.facts.items, rects, { target: input.target, call: 0, ownStart: input.ownStart });
  const calls = "calls" in s.forms ? s.forms.calls : [];
  for (const c of calls) needs.push(...imageNeedsOf(c.items, rects, { target: input.target, call: c.id, ownStart: Infinity }));
  const unique = mergeNeeds(needs); // 같은 그림을 여러 호출이 그리면 한 번(열쇠 — XObject 는 ref, 인라인은 호출마다 따로), 탐침은 합친다
  return { needs: unique, calls };
}
