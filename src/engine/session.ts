// 워커 안에서 문서(바탕 + 끼워 넣은 원본들)를 들고 있는 순수 로직. Worker API 를 모르므로 Node 에서 시험한다.
import { describeError } from "./describe-error.ts";
import { buildDocument } from "./build.ts";
import { diagnose } from "./diagnose.ts";
import { EngineError, MALFORMED_REQUEST_TEXT, NO_DOCUMENT, isEngineError } from "./errors.ts";
import type { ImageFault, LineFault, RedactFault } from "./errors.ts";
import { LineShelf } from "./line-shelf.ts";
import { runLineFontSampleRequest, runLineGlyphs, runLineInfo, runLineJudge } from "./line-requests.ts";
import { runLineReplace } from "./line-replace.ts";
import { runParagraphCandidate, runParagraphJudge } from "./paragraph-requests.ts"; // 문단 후보·판정(5단계 D 과제 10)
import { runImageDraws, runImageJudge } from "./image-requests.ts";
import { runRedactPlan, runRedactProgress, type RedactProgressBoard } from "./redact-requests.ts";
import { runRedactFind, runRedactFindProgress, type RedactFindBoard } from "./redact-find.ts"; // 찾기 창 요청(5단계 B3 과제 14)
import { isRedactionList } from "../core/redactions.ts";
import { isParagraphEditList } from "../core/paragraph-edit-shape.ts"; // 문단 편집 표의 꼴(5단계 D 과제 4)
import { isFieldValues } from "../core/form-values.ts"; // 양식 칸 값의 꼴(5단계 C 과제 3)
import { isScrubs } from "../core/scrubs.ts"; // 지우기 선택의 꼴(5단계 B3 과제 3 — 열쇠·걸이로 흘러가기 전에 거른다)
import type { Turn } from "./turn.ts";
import type { CMapLoader } from "./line-cmap.ts";
import { readFormsSafe } from "./form-read.ts"; // 열 때 양식 칸 읽기(5단계 C 과제 6)
import { largeImagePages } from "./large-images.ts";
import { openDocument } from "./open.ts";
import { normalizeDocument } from "./rewrite.ts";
import { buildPreview } from "./page-preview.ts";
import { NormalizedShelf } from "./preview-shelf.ts";
import { ImagePrepCache } from "./image-prep.ts";
import { RedactImageStore } from "./redact-image-store.ts";
import type { DecoderEnv } from "./image-codecs.ts";
import { FontShelf } from "./font-shelf.ts";
import { pinFonts } from "./font-registry.ts";
import { referencedFontKeys, runFontForget, runFontRegister } from "./font-requests.ts";
import { layoutText } from "./text-layout.ts";
import { FONT_KEYS, FONT_SIZE_RANGE, LINE_HEIGHT_RANGE, inRange } from "../core/objects.ts";
import type { FontKey } from "../core/objects.ts";
import type { OpenedDocument } from "./open.ts";
import type { EngineErrorCode } from "./errors.ts";
import type { GlyphFontKey } from "../core/glyph-font-key.ts";
import { MAX_IMAGE_PIXELS } from "../core/limits.ts";
import type { DocState, SourceId } from "../core/doc-state.ts";
import type { EngineRequest, EngineResponse, LayoutTextInput, OpenResult, TextMeasure } from "./protocol.ts";
import { yieldOnce } from "./yield-once.ts";

export interface SessionReply {
  response: EngineResponse;
  /** postMessage 의 transfer 목록 */
  transfer: ArrayBuffer[];
}

export interface SessionOptions {
  /** 모르는 예외의 원문을 받는다. 화면으로는 보내지 않는다(파일 내용·암호가 섞일 수 있음). 기본은 console.error 로 이름과 첫 스택 줄만 */
  onInternalError?: (e: unknown) => void;
  /** 미리보기용 정규화본 선반(시험이 놓는 때를 보려고 넘긴다). 기본은 새 선반 */
  normalized?: NormalizedShelf;
  /** PNG 준비물 캐시(시험이 놓는 때를 보려고 넘긴다). 기본은 새 캐시(상한 IMAGE_PREP_LIMIT) */
  images?: ImagePrepCache;
  /** 저장·정규화본의 /ModDate 시계(시험이 고정한다 — 과제 6 검토 M2). 기본은 지금 */
  now?: () => Date;
  /** 미리 정의된 CMap 로더(기본: 늘 null — 그 폰트의 줄은 고칠 수 없음이 된다). 워커는 같은 출처 fetch(cmap-loader.ts) */
  loadCMap?: CMapLoader;
  /** 원본별 줄 선반(시험이 들여다보려고 넘긴다). 기본은 loadCMap 으로 만든 새 선반. loadCMap 과 함께 주면 던진다(선반이 자기 로더를 쓰므로 loadCMap 이 조용히 무시된다) */
  lines?: LineShelf;
  /**
   * 그림 풀개 환경(5단계 B2 — 가리기의 그림 다시 쓰기, 계획 D1·개정 1 I14). 워커는 늘 넘긴다. 없으면 풀기가 필요해질 때 internal 오류(조용히 통째로 지우지 않는다)
   */
  decoders?: DecoderEnv;
  /** 가리기 그림 세션 기억(시험이 들여다보려고 넘긴다). 기본은 decoders 로 만든 새 기억. decoders 와 함께 주면 던진다(기억이 자기 환경을 쓰므로 decoders 가 조용히 무시된다) */
  redactImages?: RedactImageStore;
}

export interface Session {
  /** 예외를 던지지 않는다. 요청은 들어온 순서대로 하나씩 처리한다 */
  handle(req: EngineRequest): Promise<SessionReply>;
  /**
   * 받은 요청 target 을 그만둔다(4단계 B 최종 검토 I1 — protocol.ts EngineCancel). 차례를 기다리면 돌리지 않고, 돌고 있으면 그 요청이 양보하는
   * 자리(Turn.check — 지금은 찾아 바꾸기의 계산마다)에서 멈춘다. 둘 다 cancelled 로 답한다. 처리 중이 아닌 번호는 아무 일도 없다
   */
  cancel(target: number): void;
}

const CANCELLED_TEXT = "취소했습니다";

const INTERNAL_MESSAGE = "엔진 내부 오류가 발생했습니다";

/** 막힌 가리기 영역의 사본(쪽·id·까닭만 — 다른 필드가 워커 경계를 넘지 않게) */
const copyFault = (f: RedactFault): RedactFault => ({ pages: f.pages.map((p) => ({ page: p.page, areas: p.areas.map((a) => ({ id: a.id, reason: a.reason })) })) });

/** 엔진 오류는 코드·문구 그대로, 모르는 예외는 internal 과 고정 문구만(원문은 훅으로만) */
function errorReply(id: number, e: unknown, report: (e: unknown) => void): SessionReply {
  let error: { code: EngineErrorCode; message: string; line?: LineFault; fonts?: readonly GlyphFontKey[]; held?: readonly GlyphFontKey[]; image?: ImageFault; redact?: RedactFault };
  if (isEngineError(e)) {
    // line: 쪽 고유 번호·줄 번호·까닭 코드만(파일 내용이 없다 — 계획 D23). 원문 예외(cause)는 훅으로만
    error = {
      code: e.code, message: e.message,
      ...(e.line !== undefined ? { line: { page: e.line.page, line: e.line.line, reason: e.line.reason } } : {}),
      ...(e.fonts !== undefined ? { fonts: [...e.fonts] } : {}), // font-unknown·font-limit 의 열쇠들(4단계 C D5 — 화면이 다시 등록한다)
      ...(e.held !== undefined ? { held: [...e.held] } : {}), // font-unknown: 이미 등록된 나머지(다시 등록하는 동안 고정 — 재검토 N2)
      ...(e.image !== undefined ? { image: { draw: e.image.draw, why: e.image.why } } : {}), // image-edit-refused: 그리기 순번·까닭만(5단계 A)
      ...(e.redact !== undefined ? { redact: copyFault(e.redact) } : {}), // redact-blocked: 쪽·영역 id·까닭만(5단계 B1)
    };
    if (e.cause !== undefined) report(e.cause);
  } else {
    report(e);
    error = { code: "internal", message: INTERNAL_MESSAGE };
  }
  return { response: { id, ok: false, error }, transfer: [] };
}

/** ArrayBuffer 전체를 차지하는 바이트만 transfer 할 수 있다. 원본과 버퍼를 공유하면 복사한다 */
function toTransferable(bytes: Uint8Array, original: Uint8Array): ArrayBuffer {
  const own = bytes.buffer !== original.buffer && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength;
  const buffer = own ? bytes.buffer : bytes.slice().buffer;
  return buffer as ArrayBuffer;
}

/** 원본 하나를 열어 응답에 실을 결과를 만든다(진단·큰 그림 쪽 세기까지 성공해야 돌려준다) */
async function openSource(sourceId: string, bytes: ArrayBuffer, password: string | undefined): Promise<{ doc: OpenedDocument; result: OpenResult }> {
  // 받은 버퍼는 이 워커의 것이다(transfer). 문서가 원본으로 그대로 들고 있는다
  const doc = await openDocument(new Uint8Array(bytes), password);
  const forms = readFormsSafe(doc);
  const result: OpenResult = {
    sourceId,
    pages: [...doc.pages],
    encryption: doc.encryption,
    diagnosis: diagnose(doc),
    byteLength: doc.original.byteLength,
    largeImagePages: largeImagePages(doc, MAX_IMAGE_PIXELS),
    ...(doc.droppedObjects > 0 ? { droppedObjects: doc.droppedObjects } : {}),
    ...(forms === null ? {} : { forms }),
  };
  return { doc, result };
}


/**
 * 세션이 든 원본 전부(바탕 + 끼워 넣은 것). base 는 바탕 문서 번호. normalized: 쪽 미리보기가 드는 정규화본·바탕 껍데기
 * (preview-shelf.ts — 원본을 놓을 때·바탕을 새로 열거나 닫을 때 함께 놓는다). images: PNG 준비물 캐시(image-prep.ts — 저장이 실어 온
 * 자산에 없는 번호는 그 저장 뒤에 놓고, 바탕을 새로 열거나 닫을 때 모두 놓는다). lines: 원본별 줄 선반(line-shelf.ts — normalized 와 나란히 놓는다)
 */
export interface Held {
  readonly sources: Map<SourceId, OpenedDocument>;
  base: SourceId | null;
  readonly normalized: NormalizedShelf;
  readonly images: ImagePrepCache;
  readonly lines: LineShelf;
  /** 가리기 그림의 풀기·다시 쓴 결과 기억(redact-image-store.ts — 바탕을 새로 열거나 닫을 때 비운다, 계획 D4) */
  readonly redactImages: RedactImageStore;
}

function clear(held: Held): void {
  held.sources.clear();
  held.base = null;
  held.normalized.clear();
  held.images.clear();
  held.lines.clear();
  held.redactImages.clear();
}

async function runOpen(held: Held, req: Extract<EngineRequest, { type: "open" }>): Promise<SessionReply> {
  clear(held); // 열기에 실패하면 이전 문서도 없다(조용히 이전 문서를 만드는 일이 없게). 끼워 넣은 원본도 함께 버린다
  const { doc, result } = await openSource(req.sourceId, req.bytes, req.password);
  held.sources.set(req.sourceId, doc); // 진단까지 성공한 뒤에만 세운다
  held.base = req.sourceId;
  return { response: { id: req.id, ok: true, type: "open", result }, transfer: [] };
}

async function runAddSource(held: Held, req: Extract<EngineRequest, { type: "add-source" }>): Promise<SessionReply> {
  if (held.base === null) throw new EngineError("internal", NO_DOCUMENT);
  if (held.sources.has(req.sourceId)) throw new EngineError("internal", "이미 든 원본 번호입니다");
  // 열다 실패하면 세션은 그대로다(바탕·다른 원본에 영향 없음)
  const { doc, result } = await openSource(req.sourceId, req.bytes, req.password);
  held.sources.set(req.sourceId, doc);
  return { response: { id: req.id, ok: true, type: "add-source", result }, transfer: [] };
}

function runDropSource(held: Held, req: Extract<EngineRequest, { type: "drop-source" }>): SessionReply {
  if (req.sourceId === held.base) throw new EngineError("internal", "바탕 문서는 닫기로만 닫습니다");
  held.sources.delete(req.sourceId); // 없는 번호는 조용히 성공
  held.normalized.drop(req.sourceId);
  held.lines.drop(req.sourceId);
  return { response: { id: req.id, ok: true, type: "drop-source" }, transfer: [] };
}

/** build·preview·줄 요청의 모양이 깨졌을 때 — 상수는 errors.ts 로 옮겼다(4단계 A 과제 9). 기존 import 를 위해 다시 내보낸다 */
export { MALFORMED_REQUEST_TEXT };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** 짐(그림·글꼴)의 겉모양 — 없거나 깨졌으면 MALFORMED(최종 검토 A2.M11: 전에는 TypeError 로 내부 오류 보고 길로 갔다) */
function checkAssets(assets: unknown): void {
  if (!isRecord(assets) || !isRecord(assets["images"]) || !isRecord(assets["fonts"])) throw new EngineError("internal", MALFORMED_REQUEST_TEXT);
}

/**
 * 가리기 영역(5단계 B1)의 꼴: 배열이 아닌 객체이고 쪽마다 isRedactionList(영역마다 isRedaction — 유한한 정규형 사각형 등). 깨진 값(NaN 사각형 등)이
 * 미리보기의 내용 판 열쇠(appliedKey)나 가리기 셈으로 흘러가기 전에 여기서 거른다(과제 1 에서 넘긴 것)
 */
function redactionsOk(v: unknown): boolean {
  return isRecord(v) && !Array.isArray(v) && Object.values(v).every(isRedactionList);
}

/** 문단 편집 표의 겉모양(5단계 D): 배열이 아닌 객체이고 값마다 꼴이 맞는 목록 */
function paragraphEditsOk(v: unknown): boolean {
  return isRecord(v) && !Array.isArray(v) && Object.values(v).every(isParagraphEditList);
}

/** build·preview 가 노린 바탕이 워커가 쥔 바탕이고 상태가 가리키는 원본이 모두 있는지. 쥔 바탕 문서를 돌려준다 */
function checkTarget(held: Held, req: { readonly sourceId: string; readonly state: DocState; readonly assets: unknown }): OpenedDocument {
  // 모양 먼저: 깨진 요청이 아래에서 TypeError(내부 오류 보고)로 터지지 않고 분명한 오류로 돌아가게. 겉모양(필드가 있고 객체·배열인지)만
  // 보고 속(쪽·개체 값)은 만드는 쪽이 본다
  const state: unknown = req.state;
  if (typeof req.sourceId !== "string" || !isRecord(state) || typeof state["base"] !== "string" || !isRecord(state["sources"])
    || !isRecord(state["pages"]) || !Array.isArray(state["order"]) || !redactionsOk(state["redactions"]) || !paragraphEditsOk(state["paragraphEdits"]) || !isScrubs(state["scrubs"]) || !isFieldValues(state["fieldValues"])) {
    throw new EngineError("internal", MALFORMED_REQUEST_TEXT);
  }
  checkAssets(req.assets);
  const { sources, base } = held;
  const current = base === null ? undefined : sources.get(base);
  if (base === null || current === undefined) throw new EngineError("internal", NO_DOCUMENT);
  if (base !== req.sourceId || req.state.base !== base) throw new EngineError("internal", "요청한 문서가 열려 있는 문서와 다릅니다");
  for (const id of Object.keys(req.state.sources)) {
    if (!sources.has(id)) throw new EngineError("source-missing", "세션에 없는 원본을 가리킵니다");
  }
  return current;
}

async function runBuild(held: Held, req: Extract<EngineRequest, { type: "build" }>, now: Date): Promise<SessionReply> {
  const current = checkTarget(held, req);
  const built = await buildDocument(held.sources, req.state, { forceRewrite: req.forceRewrite, flattenForms: req.flattenForms === true, now, assets: req.assets, pngs: held.images, lines: held.lines, redactImages: held.redactImages });
  // 저장은 그 상태가 쓰는 자산을 모두 싣는다 — 실리지 않은 번호는 문서에서 사라진 그림이라 놓는다(쪽 일부만 뽑는 저장이면 다른 쪽의
  // 그림도 놓이지만 다음 미리보기가 다시 만들 뿐 결과는 같다)
  const images: unknown = req.assets?.images;
  if (typeof images === "object" && images !== null) held.images.keepOnly(new Set(Object.keys(images)));
  const bytes = toTransferable(built.bytes, current.original);
  const result = { bytes, identity: built.identity, notices: built.notices, detail: built.detail };
  return { response: { id: req.id, ok: true, type: "build", result }, transfer: [bytes] };
}

async function runNormalize(held: Held, req: Extract<EngineRequest, { type: "normalize" }>, now: Date): Promise<SessionReply> {
  const doc = held.sources.get(req.sourceId);
  if (doc === undefined) throw new EngineError("source-missing", "세션에 없는 원본을 가리킵니다");
  const normalized = await normalizeDocument(doc, { now });
  // 미리보기가 정규화를 다시 돌지 않게 사본을 남긴다(과제 6 검토 M5 — 화면으로 transfer 하는 버퍼와 나누지 않는다)
  held.normalized.keep(req.sourceId, normalized.slice());
  const bytes = toTransferable(normalized, doc.original);
  return { response: { id: req.id, ok: true, type: "normalize", result: { bytes } }, transfer: [bytes] };
}

async function runPreview(held: Held, req: Extract<EngineRequest, { type: "preview" }>): Promise<SessionReply> {
  checkTarget(held, req);
  const result = await buildPreview(held, req.state, req.assets);
  return { response: { id: req.id, ok: true, type: "preview", result }, transfer: [result.bytes] };
}

/** 화면이 보낸 배치 입력의 값 검사(텍스트 개체의 범위 — core/objects.ts) */
function isLayoutInput(v: unknown): v is LayoutTextInput {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o["text"] === "string" && FONT_KEYS.includes(o["font"] as FontKey) && inRange(o["size"], FONT_SIZE_RANGE) &&
    inRange(o["lineHeight"], LINE_HEIGHT_RANGE) && (o["align"] === "left" || o["align"] === "center" || o["align"] === "right") &&
    typeof o["width"] === "number" && Number.isFinite(o["width"]) && o["width"] > 0
  );
}

/** 텍스트 배치 재기(원본과 무관 — 문서가 없어도 답한다) */
async function runLayoutText(req: Extract<EngineRequest, { type: "layout-text" }>): Promise<SessionReply> {
  if (!isLayoutInput(req.input)) throw new EngineError("internal", "텍스트 배치 입력이 올바르지 않습니다");
  if (!isRecord(req.fonts)) throw new EngineError("internal", MALFORMED_REQUEST_TEXT);
  const layout = layoutText(req.input, await FontShelf.create(req.fonts));
  const result: TextMeasure = {
    height: layout.height,
    width: layout.lines.reduce((m, l) => Math.max(m, l.width), 0),
    lineCount: layout.lines.length,
    fallbackChars: layout.fallbackChars,
    missingChars: layout.missingChars,
  };
  return { response: { id: req.id, ok: true, type: "layout-text", result }, transfer: [] };
}

/** 요청이 가리키는 새 글자 글꼴 열쇠를 그 요청 동안 고정한다(등록소 — 모르는 열쇠면 font-unknown, 4단계 C D5·I6) */
async function run(held: Held, req: EngineRequest, clock: () => Date, turn: Turn, board: RedactProgressBoard, finds: RedactFindBoard): Promise<SessionReply> {
  if (!isRecord(req)) throw new EngineError("internal", MALFORMED_REQUEST_TEXT);
  return pinFonts(referencedFontKeys(req), () => dispatch(held, req, clock, turn, board, finds));
}

async function dispatch(held: Held, req: EngineRequest, clock: () => Date, turn: Turn, board: RedactProgressBoard, finds: RedactFindBoard): Promise<SessionReply> {
  switch (req.type) {
    case "open":
      return runOpen(held, req);
    case "add-source":
      return runAddSource(held, req);
    case "drop-source":
      return runDropSource(held, req);
    case "build":
      return runBuild(held, req, clock());
    case "normalize":
      return runNormalize(held, req, clock());
    case "preview":
      return runPreview(held, req);
    case "layout-text":
      return runLayoutText(req);
    case "line-info":
      return runLineInfo(held, req);
    case "line-glyphs":
      return runLineGlyphs(held, req);
    case "line-judge":
      return runLineJudge(held, req);
    case "line-replace":
      return runLineReplace(held, req, turn);
    case "paragraph-candidate": // 5단계 D 과제 10 — 줄 요청과 같은 차례·그만두기(차례를 기다리는 사이면 돌리지 않는다)
      return runParagraphCandidate(held, req);
    case "paragraph-judge":
      return runParagraphJudge(held, req);
    case "line-font-sample":
      return runLineFontSampleRequest(held, req);
    case "image-draws":
      return runImageDraws(held, req);
    case "image-judge":
      return runImageJudge(held, req);
    case "redact-plan":
      checkTarget(held, req);
      return runRedactPlan(held, req, clock(), turn, board);
    case "redact-plan-progress": // 보통은 handle 이 차례 밖에서 답한다 — 여기는 갈래를 다 채우려는 자리
      return runRedactProgress(req, board);
    case "redact-find":
      checkTarget(held, req);
      return runRedactFind(held, req, clock(), turn, finds);
    case "redact-find-progress": // redact-plan-progress 와 같다(차례 밖)
      return runRedactFindProgress(req, finds);
    case "font-register":
      return { response: await runFontRegister(req), transfer: [] };
    case "font-forget":
      return { response: runFontForget(req), transfer: [] };
    case "close":
      clear(held);
      return { response: { id: req.id, ok: true, type: "close" }, transfer: [] };
    default: {
      const unknown: never = req;
      throw new EngineError("internal", `알 수 없는 요청 종류: ${String((unknown as { type?: unknown }).type)}`);
    }
  }
}

/** 세션이 붙드는 것(빈 문서 목록과 선반들). 선반을 주지 않으면 새로 만든다 */
function newHeld(opts?: SessionOptions): Held {
  if (opts?.lines !== undefined && opts.loadCMap !== undefined) throw new Error("lines 와 loadCMap 은 함께 줄 수 없다 — 선반에 로더를 넣는다");
  if (opts?.redactImages !== undefined && opts.decoders !== undefined) throw new Error("redactImages 와 decoders 는 함께 줄 수 없다 — 기억에 환경을 넣는다");
  return {
    sources: new Map(),
    base: null,
    normalized: opts?.normalized ?? new NormalizedShelf(),
    images: opts?.images ?? new ImagePrepCache(),
    lines: opts?.lines ?? new LineShelf(opts?.loadCMap ?? (async () => null)),
    redactImages: opts?.redactImages ?? new RedactImageStore(opts?.decoders ?? null),
  };
}

export function createSession(opts?: SessionOptions): Session {
  const report = opts?.onInternalError ?? ((e: unknown) => console.error("[engine]", describeError(e)));
  const held = newHeld(opts);
  const clock = opts?.now ?? (() => new Date());
  let tail: Promise<unknown> = Promise.resolve();
  // 처리 중(차례를 기다리거나 도는) 요청 번호 → 그만두었는가. 끝나면 지운다(늦게 온 그만두기 알림이 쌓이지 않게)
  const pending = new Map<number, boolean>();
  const board: RedactProgressBoard = new Map(); // 돌고 있는 가리기 계획의 진행(과제 7)
  const finds: RedactFindBoard = new Map(); // 돌고 있는 찾기 창 요청의 진행(5단계 B3 과제 14)
  const stopped = (): EngineError => new EngineError("cancelled", CANCELLED_TEXT);
  return {
    handle(req) {
      // 요청이 객체가 아니어도 답한다(번호를 읽을 수 없으면 −1 — 최종 검토 A2.M11: 전에는 req.id 읽기가 처리되지 않은 예외였다)
      const id: number = isRecord(req) && typeof req.id === "number" ? req.id : -1;
      // 가리기 계획의 진행 묻기는 차례에 서지 않는다(돌고 있는 계획이 양보하는 사이에 바로 답한다 — 과제 7)
      if (isRecord(req) && (req.type === "redact-plan-progress" || req.type === "redact-find-progress")) {
        try {
          return Promise.resolve(req.type === "redact-plan-progress" ? runRedactProgress(req, board) : runRedactFindProgress(req, finds));
        } catch (e) {
          return Promise.resolve(errorReply(id, e, report));
        }
      }
      const tracked = id >= 0 && !pending.has(id);
      if (tracked) pending.set(id, false);
      const turn: Turn = {
        check: async () => {
          await yieldOnce();
          if (tracked && pending.get(id) === true) throw stopped();
        },
      };
      const next = tail
        .then(() => {
          if (tracked && pending.get(id) === true) throw stopped(); // 차례를 기다리는 사이 그만두었다 — 돌리지 않는다
          return run(held, req, clock, turn, board, finds);
        })
        .catch((e: unknown) => errorReply(id, e, report))
        .finally(() => {
          if (tracked) pending.delete(id);
        });
      tail = next;
      return next;
    },
    cancel(target) {
      if (pending.has(target)) pending.set(target, true);
    },
  };
}
