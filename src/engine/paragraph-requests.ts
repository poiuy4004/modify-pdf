// 문단 요청(5단계 D 과제 10 — 계획 D7·D14·D35): 후보(paragraph-candidate)와 판정(paragraph-judge), 줄 요청이 다는 문단 정보와 밀어냄 비교.
// 판정은 저장과 같은 함수(computeLines)로 그 쪽의 줄·문단·그림 편집을 함께 계산한다(GC19). 새 문단이 이미 받은 편집(줄·문단)을 밀어내면 conflict.
// 꼴 검사는 paragraph-request-shape.ts, 줄 정보에 다는 문단 정보는 paragraph-request-info.ts(줄 요청 넷도 쓴다 — line-requests.ts 와 고리를 만들지 않게).
import type { ParagraphCandidate, ParagraphJudgement } from "../core/paragraph-info.ts";
import { PARAGRAPH_MIN_LINES } from "../core/paragraph-limits.ts";
import { imagePatchesFor } from "./image-edit-page.ts";
import { checkEdits, computeLines, isIndex, linesOf, malformed, optionalImages, type Computed } from "./line-requests.ts";
import { chainAt } from "./paragraph-chain.ts";
import { lostParagraph } from "./paragraph-request-info.ts";
import { checkParagraphs } from "./paragraph-request-shape.ts";
import { plainLine } from "./paragraph-shape.ts";
import { optionalRedactions } from "./redact-areas.ts";
import { redactedOn } from "./redact-lines.ts";
import type { EngineRequest } from "./protocol.ts";
import type { Held, SessionReply } from "./session.ts";

export { checkParagraphs, optionalParagraphs } from "./paragraph-request-shape.ts";
export { lostParagraph, paragraphInfos, withParagraphInfo } from "./paragraph-request-info.ts";

/**
 * 누른 줄의 후보: 쪽이 두 자리(blocked)·읽지 못함·없는 줄(shape), 막힌 줄(blocked + 줄 까닭), 문단에 들 수 없는 줄(그 까닭), 가린 줄이 낀 사슬(blocked·redacted —
 * 줄 정보의 redacted 와 같은 판정, D35), 줄 하나뿐(shape — 사슬은 그대로 싣는다), 그 밖에는 사슬과 null
 */
export async function runParagraphCandidate(held: Held, req: Extract<EngineRequest, { type: "paragraph-candidate" }>): Promise<SessionReply> {
  if (!isIndex(req.line)) throw malformed();
  const redactions = optionalRedactions(req.redactions);
  const lines = await linesOf(held, req, true);
  const view = await lines.page(req.index);
  const line = view.model?.lines[req.line];
  let result: ParagraphCandidate;
  if (view.duplicate) result = { chain: [], refusal: "blocked" };
  else if (view.model === null || line === undefined) result = { chain: [], refusal: "shape" };
  else if (line.block !== null) result = { chain: [], refusal: "blocked", block: line.block };
  else {
    const plain = plainLine(view.model, line);
    const chain = plain === "ok" ? chainAt(view.model, req.line) : [];
    const gone = redactedOn(lines, req.index, view.model, redactions).lines;
    if (gone.has(req.line) || chain.some((n) => gone.has(n))) result = { chain: [], refusal: "blocked", block: "redacted" };
    else if (plain !== "ok") result = { chain: [], refusal: plain };
    else result = { chain, refusal: chain.length < PARAGRAPH_MIN_LINES ? "shape" : null };
  }
  return { response: { id: req.id, ok: true, type: "paragraph-candidate", result }, transfer: [] };
}

/**
 * 새 문단(맨 뒤)이 이미 받은 편집을 밀어내는가(줄 판정의 displaces 와 같은 규칙): 함께면 거절되는 다른 편집(줄 편집 — 같은 목록이라 같은 차례, 앞 others 개의
 * 문단)이 새 문단 없이는 받아지던 것이면 참. 새 문단 없이도 거절되던 편집은 새 문단 탓이 아니다
 */
export function paragraphDisplaces(withNew: Computed, withoutNew: Computed, others: number): boolean {
  const lostLine = withNew.result?.outcomes.some((o, i) => !o.ok && withoutNew.result?.outcomes[i]?.ok === true) ?? false;
  return lostLine || lostParagraph(withNew.paragraphs, withoutNew.paragraphs, others);
}

export async function runParagraphJudge(held: Held, req: Extract<EngineRequest, { type: "paragraph-judge" }>): Promise<SessionReply> {
  const all = checkParagraphs(Array.isArray(req.others) ? [...(req.others as unknown[]), req.edit] : null); // 새 문단은 맨 뒤 — 먼저 받은 문단이 이긴다
  const lineEdits = checkEdits(req.lines);
  const images = optionalImages(req.images);
  const redactions = optionalRedactions(req.redactions);
  const lines = await linesOf(held, req, true);
  const patches = imagePatchesFor(lines, req.index, images);
  const withNew = await computeLines(lines, req.index, lineEdits, patches, all, redactions);
  const others = all.length - 1;
  let judged: ParagraphJudgement;
  if (withNew.view.duplicate) judged = { ok: false, reason: "blocked" };
  else if (withNew.view.model === null) judged = { ok: false, reason: "print-mismatch" };
  else judged = withNew.paragraphs[others]!;
  if (judged.ok && !judged.unchanged) {
    const withoutNew = await computeLines(lines, req.index, lineEdits, patches, all.slice(0, others), redactions);
    if (paragraphDisplaces(withNew, withoutNew, others)) judged = { ok: false, reason: "conflict" };
  }
  const slots = withNew.slots.get(all[others]!.lines[0]!); // 문단의 새 글자 열쇠 = 첫 줄(paragraphNeedEntries)
  if (judged.ok && judged.verdict.added !== undefined && slots !== undefined && slots.length > 0) judged = { ...judged, addedSlots: slots };
  return { response: { id: req.id, ok: true, type: "paragraph-judge", result: judged }, transfer: [] };
}
