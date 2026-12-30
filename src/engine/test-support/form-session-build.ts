// 시험 전용(5단계 C 과제 10): 칸 값을 넣은 상태로 엔진 세션의 저장(build)·쪽 미리보기(preview)를 부른다 — 앱과 같은 길(buildDocument·buildPreview).
import { PDFDict, PDFDocument } from "@cantoo/pdf-lib";
import { previewState } from "../../core/preview-state.ts";
import { deletePages, rotatePages } from "../../core/page-ops.ts";
import { addObject } from "../../core/object-ops.ts";
import { NO_SCRUBS } from "../../core/scrubs.ts";
import type { DocState } from "../../core/doc-state.ts";
import type { BuildDetail } from "../build-notices.ts";
import { EngineError, type EngineErrorCode } from "../errors.ts";
import type { PreviewOutput } from "../protocol.ts";
import { N } from "../pdf-name.ts";
import { openDocument } from "../open.ts";
import { normalizeDocument } from "../rewrite.ts";
import { session } from "./build-check.ts";
import { NODE_DECODER_ENV } from "./decoder-env.ts";
import { fontPayload } from "./fonts.ts";
import { encryptedFormDoc, failingField, OPEN_PASSWORD } from "./form-session-fail.ts";
import type { Reloaded } from "./form-session-fill.ts";
import { redactableFormDoc, summaryOf, withValues, type Values } from "./form-session-state.ts";
import { built, lineSession } from "./line-session.ts";
import { withArea } from "./redact-docs.ts";

export interface SaveOpts {
  readonly rotate?: boolean; readonly raw?: boolean; readonly redactWidget?: string; readonly flatten?: boolean; readonly deletePage?: number;
  /** 그 칸 첫 위젯 사각형 위에 불투명 사각형 개체를 얹는다(5단계 C 과제 11 — I8) */ readonly rectOver?: string;
  /** 쪽 2 빈 곳에 적용된 가리기 영역을 더한다(가리기 있는 갈래) */ readonly redactElsewhere?: boolean;
  readonly scrub?: string; readonly password?: boolean; readonly scrubAreaGone?: string; readonly failField?: string;
}
export interface SavedForm {
  readonly bytes: Uint8Array; readonly identity: boolean; readonly notices: readonly string[]; readonly detail: BuildDetail; readonly reloaded: Reloaded;
  /** 쪽(1부터)의 위젯 사각형 — 래스터 픽셀(배율 scale, 2px 여유) */ rectsPx(page: number, scale: number): [number, number, number, number][];
  hasXfa(): Promise<boolean>; hasAcroForm(): Promise<boolean>;
  /** 결과 파일의 칸마다 막힘 이름(없으면 종류) — 서명 칸은 "signature" */ fieldKinds(): Promise<string[]>;
}

const FONTS = { images: {}, fonts: fontPayload("sans-400") };
const scrubsOn = (term: string) => ({ ...NO_SCRUBS, found: true, terms: [term] });

/** 직접 연 원본 묶음과 칸 값을 넣은 상태(raw 는 검사 없이) */
export async function formState(bytes: Uint8Array, values: Values, opts: { raw?: boolean } = {}) {
  const { sources, state } = await session([["a", bytes]]);
  return { sources, state: withValues(state, await summaryOf(bytes), values, opts.raw === true) };
}

/** 저장할 상태: 값 → 회전 → 가리기 영역 → 지우기 → 쪽 지우기 */
async function savedState(base: DocState, bytes: Uint8Array, values: Values, o: SaveOpts, password?: string): Promise<DocState> {
  const summary = await summaryOf(bytes, password);
  let st = withValues(base, summary, values, o.raw === true);
  const ids = st.order;
  if (o.rotate === true) st = rotatePages(st, [ids[0]!], 90);
  if (o.redactWidget !== undefined) {
    const w = summary.fields.find((f) => f.name === o.redactWidget)!.widgets[0]!;
    st = withArea(st, ids[w.page]!, [w.rect[0] - 1, w.rect[1] - 1, w.rect[2] + 1, w.rect[3] + 1]);
  }
  if (o.rectOver !== undefined) {
    const w = summary.fields.find((f) => f.name === o.rectOver)!.widgets[0]!;
    // 개체 상자는 쪽 공간(y 위쪽, frame-geometry.ts) — 위젯 사각형과 같은 좌표
    const frame = { cx: (w.rect[0] + w.rect[2]) / 2, cy: (w.rect[1] + w.rect[3]) / 2, w: w.rect[2] - w.rect[0] + 20, h: w.rect[3] - w.rect[1] + 20, angle: 0 };
    st = addObject(st, ids[w.page]!, "over", { kind: "shape", shape: "rect", frame, opacity: 1, stroke: null, strokeWidth: 1, fill: "#ff0000" });
  }
  if (o.redactElsewhere === true) st = withArea(st, ids[1]!, [150, 150, 190, 190]);
  if (o.scrubAreaGone !== undefined) st = { ...withArea(st, ids[0]!, [20, 20, 40, 40]), scrubs: scrubsOn(o.scrubAreaGone) };
  if (o.scrub !== undefined) st = { ...st, scrubs: scrubsOn(o.scrub) };
  if (o.scrubAreaGone !== undefined) st = deletePages(st, [ids[0]!]);
  if (o.deletePage !== undefined) st = deletePages(st, [ids[o.deletePage - 1]!]);
  return st;
}

/** 다시 연 결과(암호 문서는 엔진이 풀어 연 뒤 암호 없이 다시 쓴 정규화본 — 시험 도우미가 암호 없이 읽게. 채운 값은 상태가 아니라 파일에 있어 그대로 실린다) */
async function reloadOut(bytes: Uint8Array, password?: string): Promise<Reloaded> {
  const plain = password === undefined ? bytes : await normalizeDocument(await openDocument(bytes, password), { now: new Date(0) });
  return { bytes: plain, pdf: await PDFDocument.load(plain, { updateMetadata: false }) };
}

export async function saveFilled(input: Uint8Array, values: Values, o: SaveOpts = {}): Promise<SavedForm> {
  const password = o.password === true ? OPEN_PASSWORD : undefined;
  const plain = o.redactWidget === undefined && o.redactElsewhere !== true ? input : await redactableFormDoc(input);
  const bytes = password === undefined ? plain : await encryptedFormDoc(plain);
  const t = await lineSession(bytes, { decoders: NODE_DECODER_ENV }, password);
  const st = await savedState(t.state, bytes, values, o, password);
  const out = built(await failingField(o.failField, () => t.ask({ type: "build", sourceId: "a", state: st, assets: FONTS, ...(o.flatten === true ? { flattenForms: true } : {}) })));
  const saved = new Uint8Array(out.bytes);
  const reloaded = await reloadOut(saved, password);
  const summary = await summaryOf(reloaded.bytes).catch(() => null);
  const acro = async () => lookupAcro(reloaded.pdf);
  return {
    bytes: saved, identity: out.identity, notices: out.notices, detail: out.detail, reloaded,
    rectsPx: (page, scale) => {
      const h = reloaded.pdf.getPage(page - 1).getHeight();
      return (summary?.fields ?? []).flatMap((f) => f.widgets).filter((w) => w.page === page - 1)
        .map((w) => [w.rect[0] * scale - 2, (h - w.rect[3]) * scale - 2, w.rect[2] * scale + 2, (h - w.rect[1]) * scale + 2]);
    },
    hasXfa: async () => (await acro())?.has(N("XFA")) === true,
    hasAcroForm: async () => (await acro()) !== undefined,
    fieldKinds: async () => (summary?.fields ?? []).map((f) => f.block ?? f.kind),
  };
}

function lookupAcro(pdf: PDFDocument): PDFDict | undefined {
  const a = pdf.context.lookup(pdf.catalog.get(N("AcroForm")));
  return a instanceof PDFDict ? a : undefined;
}

/** 쪽(1부터) 미리보기: previewState + 그 쪽에 위젯이 있는 sans 항목이 있을 때만 sans-400 을 싣는 짐(noSans 면 늘 뺀다) */
export async function previewFilled(bytes: Uint8Array, values: Values, page: number, opts: { noSans?: boolean; raw?: boolean } = {}): Promise<PreviewOutput> {
  const t = await lineSession(bytes, { decoders: NODE_DECODER_ENV });
  const st = withValues(t.state, await summaryOf(bytes), values, opts.raw === true);
  const id = st.order[page - 1]!;
  const sans = opts.noSans !== true && Object.values(st.fieldValues).some((e) => e.sans && e.pages.includes(page - 1));
  const r = await t.ask({ type: "preview", sourceId: "a", state: previewState(st, id), assets: sans ? FONTS : { images: {}, fonts: {} } });
  if (!r.ok) throw new EngineError((r as unknown as { error: { code: EngineErrorCode } }).error.code, "미리보기 실패");
  return (r as unknown as { result: PreviewOutput }).result;
}
