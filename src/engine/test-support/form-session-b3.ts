// 시험 전용(5단계 C 과제 10 — 개정 2 m4): B1·B3 맞물림 시험의 도우미 — 칸 스냅숏, 계획 셈 = 저장 셈, 글꼴 ToUnicode 글, 모양 글 찾기.
import { PDFArray, PDFDict, PDFDocument, PDFNumber, PDFRawStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { markApplied, addRedaction } from "../../core/redactions.ts";
import { NO_SCRUB_CHOICE } from "../../core/scrubs.ts";
import { withScrubPick } from "../../app/redact-scrub-commit.ts";
import type { FormBuildCounts } from "../form-notices.ts";
import { N } from "../pdf-name.ts";
import { fontPayload } from "./fonts.ts";
import { apStreamText, rawDa, rawV } from "./form-read-out.ts";
import { redactableFormDoc, summaryOf, withValues, type Values } from "./form-session-state.ts";
import { built } from "./line-session.ts";
import { planOf, remnantSession } from "./remnant-session.ts";
import { cmapText } from "./form-cmap.ts";

const FONTS = { images: {}, fonts: fontPayload("sans-400") };

/** 칸의 첫 위젯 /AP /N 내용(풀어서 latin1)·/DA·/V */
export async function widgetSnapshot(bytes: Uint8Array, name: string): Promise<{ ap: string; da: string; v: string | string[] | null }> {
  const r = { bytes, pdf: await PDFDocument.load(bytes, { updateMetadata: false }) };
  return { ap: apStreamText(r, name), da: rawDa(r, name), v: rawV(r, name) };
}

/**
 * formDoc({ plantText: query }) 의 쪽 1 에 찍은 말(x 10·y 150, 글자 폭 8)을 덮는 영역으로 계획(redact-plan)하고 [찾은 것 지우기]를 켜 적용한 상태로 저장한다
 * (scrub-flow.ts 와 같은 걸음 — 대체 글꼴 짐을 싣는다). 계획의 필드 출처 셈·저장의 필드 출처 셈·저장 바이트·양식 셈
 */
export async function planAndSaveCounts(input: Uint8Array, values: Values, query: string, opts: { flatten?: boolean } = {}) {
  const bytes = await redactableFormDoc(input);
  const t = await remnantSession(await PDFDocument.load(bytes, { updateMetadata: false }));
  const filled = withValues(t.state, await summaryOf(bytes), values);
  const added = addRedaction(filled, filled.order[0]!, [11, 147, 10 + 8 * [...query].length - 1, 158]);
  if (added === null) throw new Error("영역을 더하지 못했다");
  const candidates = { [filled.order[0]!]: [added.id] };
  const plan = planOf(await t.send({ type: "redact-plan", sourceId: "a", state: added.state, candidates, assets: FONTS }).reply);
  const state = withScrubPick(markApplied(added.state, candidates), { ...NO_SCRUB_CHOICE, found: true }, plan.remnants);
  const out = built(await t.ask({ type: "build", sourceId: "a", state, assets: FONTS, ...(opts.flatten === true ? { flattenForms: true } : {}) }));
  return {
    planField: plan.remnants.scrubsIf.found.bySource.field, savedField: out.detail.scrubs?.found?.bySource.field ?? 0,
    bytes: new Uint8Array(out.bytes), forms: (out.detail as { forms?: FormBuildCounts }).forms,
  };
}

/**
 * 결과 파일의 모든 /ToUnicode 스트림을 풀어 bfchar·bfrange 의 유니코드 값을 글자로 이은 글. except: 건너뛸 글꼴 /BaseFont 이름(시험 문서가 쪽 내용에 심은
 * 글꼴 — formDoc plantText 의 TestCID. 가리기는 쪽 글꼴의 ToUnicode 를 고치지 않는다(B1 의 알려진 흔적) — 이 시험들의 대상은 채우기 글꼴이다)
 */
export async function fontToUnicodeText(bytes: Uint8Array, except: readonly string[] = []): Promise<string> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  let out = "";
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict) || except.includes(String(obj.get(N("BaseFont"))).slice(1))) continue;
    const s = pdf.context.lookup(obj.get(N("ToUnicode")));
    if (s instanceof PDFRawStream) out += cmapText(Buffer.from(decodePDFRawStream(s).decode()).toString("latin1"));
  }
  return out;
}

/** 풀린 스트림 가운데 글(latin1)이나 그 WinAnsi 16진(대·소문자)을 담은 것의 수 — 표준 글꼴 모양 스트림은 글을 16진으로 적는다 */
export async function streamsContaining(bytes: Uint8Array, text: string): Promise<number> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const hex = Buffer.from(text, "latin1").toString("hex");
  const needles = [text, `<${hex.toUpperCase()}>`, `<${hex}>`];
  let n = 0;
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const body = Buffer.from(decodePDFRawStream(obj).decode()).toString("latin1");
    if (needles.some((x) => body.includes(x))) n++;
  }
  return n;
}

/** 칸 /V 의 글 꼴 그대로의 바늘: UTF-16BE(BOM 포함) — 엔진은 /V 를 16진 UTF-16BE 로 쓰므로 latin1 바늘로는 가리지 않은 저장에서도 찾지 못한다(과제 17 고침 I2) */
export const utf16Needle = (s: string): Buffer => Buffer.from(`﻿${s}`, "utf16le").swap16();

/** 쪽 트리 /Kids 맨 앞 잎을 1번 자리에 한 번 더 넣은 사본(같은 잎이 두 자리 — /Count 는 하나 늘린다. 과제 17 고침 I1) */
export async function duplicatedFirstLeaf(bytes: Uint8Array): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const pages = pdf.context.lookup(pdf.catalog.get(N("Pages")), PDFDict);
  const kids = pages.lookup(N("Kids"), PDFArray);
  kids.insert(1, kids.get(0));
  pages.set(N("Count"), PDFNumber.of(kids.size()));
  return pdf.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
}
