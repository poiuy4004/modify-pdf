// 시험 전용(5단계 C 과제 8): 채워서 저장하고 다시 여는 길. 파이프라인 없이 읽기 → 걸음 → 채우기 → 저장 → 열기를 직접 잇는다.
// 과제 10: fillAndReload 는 buildDocument 길(saveFilled — 엔진 세션의 build)이다. fillDirect 는 파이프라인 밖 시험용으로 남긴다.
import { PDFDict, PDFDocument } from "@cantoo/pdf-lib";
import type { FieldValue } from "../../core/form-values.ts";
import { createDeadline } from "../deadline.ts";
import { fillButtons } from "../form-fill-buttons.ts";
import { fillTextLike } from "../form-fill-text.ts";
import type { FormFonts } from "../form-fonts.ts";
import { prepareFormFonts } from "../form-fonts.ts";
import { placedWidgets, placements } from "../form-place.ts";
import { readForms } from "../form-read.ts";
import { walkFields } from "../form-walk.ts";
import { N } from "../pdf-name.ts";
import { fontPayload } from "./fonts.ts";
import { formDoc, type FormDocSpec } from "./form-docs.ts";
import { saveFilled } from "./form-session-build.ts";

export interface Reloaded { readonly bytes: Uint8Array; readonly pdf: PDFDocument }

const SAVE = { useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false } as const;

export async function reload(bytes: Uint8Array): Promise<Reloaded> {
  return { bytes, pdf: await PDFDocument.load(bytes, { updateMetadata: false }) };
}

/** 파이프라인 없이: load → readForms → walkFields → placements → placedWidgets → fillTextLike → save → load. 칸 하나가 던지면 그 칸만 건너뛴다(과제 10 이 셈) */
export async function fillDirect(values: Readonly<Record<string, FieldValue>>, spec: FormDocSpec = {}, opts: { fonts?: FormFonts } = {}): Promise<Reloaded> {
  const pdf = await PDFDocument.load(await formDoc(spec), { updateMetadata: false });
  const acro = pdf.context.lookup(pdf.catalog.get(N("AcroForm")), PDFDict);
  const summary = readForms(pdf, createDeadline({ timeLimitMs: 10_000 }));
  const walk = walkFields(pdf.context, acro);
  const place = placements(pdf.context, pdf.getPages().map((p) => p.ref));
  const fonts = opts.fonts ?? prepareFormFonts(pdf, acro, { images: {}, fonts: fontPayload("sans-400") });
  for (const [name, value] of Object.entries(values)) {
    const field = summary?.fields.find((f) => f.name === name);
    const walked = walk.fields.find((f) => f.name === name);
    if (field === undefined || walked === undefined || field.block !== null) continue;
    if (value.kind === "check" || value.kind === "radio") { fillButtons(walked, field, value, placedWidgets(walked, place)); continue; }
    try { await fillTextLike(pdf, acro, walked, field, value, placedWidgets(walked, place), fonts); } catch { /* 그 칸은 바뀌지 않은 채다 */ }
  }
  return reload(await pdf.save(SAVE));
}

/** formDoc(spec) 에 값을 검사 없이(raw) 넣고 저장 파이프라인(buildDocument)으로 저장한 뒤 다시 연다 */
export const fillAndReload = async (values: Readonly<Record<string, FieldValue>>, spec: FormDocSpec = {}): Promise<Reloaded> =>
  (await saveFilled(await formDoc(spec), values, { raw: true })).reloaded;
