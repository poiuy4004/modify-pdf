// 화면 쪽 엔진 창구. 화면은 Promise 로 부르고, 워커가 죽거나 만들기를 취소하면 연결이 다시 띄워 원본들을 다시 연다.
import { EngineConnection } from "./engine-connection.ts";
import type { EngineTransport, Job } from "./engine-connection.ts";
import { EngineError, NO_DOCUMENT } from "./errors.ts";
import type { DocState, PageId, SourceId } from "../core/doc-state.ts";
import { EMPTY_ASSETS } from "./protocol.ts";
import type { RedactFindProgress, RedactFindResult } from "./protocol-remnant.ts";
import { abortWatch, CANCELLED, newJob, referencedSources, type EngineSend } from "./client-jobs.ts";
import { redactFindVia, redactPlanVia } from "./client-redact.ts"; // 진행을 묻는 가리기 요청 둘(5단계 B3 과제 14 — 옮겨 넓힘)
import type {
  AssetPayload, BuildOutput, EngineRequest, FontRegistration, EngineResponse, LayoutTextInput, LineEditInput, LineFontSampleResult, LineGlyphsProgress, LineReplaceRequestBody, LineReplaceResult, OpenResult,
  PreviewOutput, TextMeasure, ImageEditInput, ImageJudgeRequestBody, ImageJudgeResult, RedactPlanProgress, ParagraphEditInput,
} from "./protocol.ts";
import type { ParagraphCandidate, ParagraphJudgement } from "../core/paragraph-info.ts";
import type { RedactPlanResult } from "../core/redact-report.ts";
import type { LineJudgement, LinePageInfo } from "../core/line-info.ts";
import type { ImageDrawList } from "../core/image-draw-info.ts";
import type { Box } from "../core/coords.ts";
import { sourceUnreadable } from "./reload.ts";
import type { GlyphFontKey } from "../core/glyph-font-key.ts";
import type { ReloadSource } from "./reload.ts";

export type { EngineTransport } from "./engine-connection.ts";
export type { EngineSend } from "./client-jobs.ts";
export type { ReloadSource } from "./reload.ts";
export { createWorkerTransport } from "./worker-transport.ts";

/** 그림 목록 요청의 가리기 부분(5단계 B1 D28): 그 쪽의 적용 영역(쪽 공간)과 그림 편집 */
export interface ImageDrawsRedact { readonly redactions: readonly Box[]; readonly images: readonly ImageEditInput[] }

export interface EngineClient {
  /**
   * 문서를 연다. bytes 는 워커로 transfer 되어 이 쪽에서는 비게 된다(원본의 주인은 워커).
   * 암호는 워커가 죽었을 때 다시 열기 위해 메모리에만 두고 close·dispose 때 지운다.
   */
  open(sourceId: string, bytes: ArrayBuffer, password?: string): Promise<OpenResult>;
  /**
   * 바탕 문서가 열려 있을 때 원본을 하나 더 든다(끼워 넣기). bytes 는 open 과 같이 워커로 transfer 된다(원본의 주인은 워커).
   * 암호는 그 원본과 함께 메모리에만 두고 dropSource·close·dispose 때 지운다. open 을 부른 적이 없으면(또는 닫았으면) 워커까지
   * 가지 않고 internal. 바탕 열기가 진행 중이면 워커로 가고, 그 열기가 실패하면 워커가 internal 로 거절한다.
   * 다시 보낼 때(워커 죽음·취소) 그 원본을 읽지 못하면 source-unreadable.
   */
  addSource(sourceId: string, bytes: ArrayBuffer, password?: string): Promise<OpenResult>;
  /**
   * 끼워 넣은 원본을 놓는다. 기억(암호)은 이 요청이 문서 요청 줄의 자기 차례에 닿을 때 지운다 — 그래서 먼저 부른 build 가
   * 재열기를 하면 그 원본도 다시 연다(3단계 지적 1). 없는 번호는 조용히 끝나고, 바탕 문서 번호는 internal
   */
  dropSource(sourceId: string): Promise<void>;
  /**
   * 가리키는 원본(state.sources) 가운데 다시 읽지 못해 워커에 없는 것이 있으면 보내지 않고 source-unreadable.
   * assets: 그 상태가 쓰는 그림·글꼴 바이트(복사로 보낸다 — transfer 아님, 3단계 계획 설계 결정 14). 없으면 EMPTY_ASSETS
   */
  build(state: DocState, opts?: { forceRewrite?: boolean; flattenForms?: boolean }, assets?: AssetPayload): Promise<BuildOutput>;
  /**
   * 쪽 미리보기(3단계 계획 설계 결정 9): 한 쪽짜리 상태(core/preview-state.ts previewState)에 개체를 써넣은 한 쪽짜리 PDF.
   * build 처럼 앞선 문서 요청 뒤에 나가고(문서 요청 줄), 워커가 죽으면 원본을 다시 연 뒤 다시 보낸다. cancelBuild 로는 멈추지 않는다.
   * signal 이 끊기면 cancelled: 줄에서 기다리는 중이면 보내지 않고, 이미 보냈으면 결과를 버린다(워커는 그대로 — 그 일은 끝까지 한다).
   * assets 는 복사로 보낸다(transfer 아님). 바이트는 워커에서 transfer 로 넘어온다(받는 쪽이 주인).
   */
  preview(state: DocState, assets: AssetPayload, signal?: AbortSignal): Promise<PreviewOutput>;
  /**
   * 세션이 든 원본(바탕·끼워 넣은 것) 하나의 정규화본(엔진이 암호 없이 전체 다시 쓴 바이트, 화면 표시 전용)을 받는다.
   * 바이트는 워커에서 transfer 로 넘어온다(받는 쪽이 주인). build 처럼 앞선 문서 요청 뒤에 나가고, 워커가 죽으면 원본을 다시 연 뒤
   * 다시 보낸다(cancelBuild 로는 멈추지 않는다). 그 원본을 다시 읽지 못해 워커에 없으면 source-unreadable, 세션에 없으면 워커가 internal.
   */
  normalize(sourceId: string): Promise<ArrayBuffer>;
  /**
   * 텍스트 배치를 잰다(3단계 과제 7 — 설계 결정 6 의 높이). 원본이 필요 없다: 문서 요청 줄에 서되(앞선 열기·닫기 뒤에 나간다) 재열기를
   * 기다리지 않고, 워커에 닿으면 뒤의 요청에 줄을 넘긴다. 열린 문서가 없어도 보낸다. fonts 는 복사로 보낸다(transfer 아님).
   * 워커가 죽으면 새 워커에서 다시 보낸다. cancelBuild 로는 멈추지 않는다
   */
  layoutText(input: LayoutTextInput, fonts: AssetPayload["fonts"]): Promise<TextMeasure>;
  /**
   * 원본 쪽 하나의 줄 정보(4단계 A 과제 9). sourceId 는 그 쪽의 원본(바탕이 아닐 수 있다), index 는 원본 쪽 번호, rotation 은 화면이 더한 회전.
   * edits 가 비면 찍힌 글자 집합을 기다리지 않는다. preview 와 같은 길(문서 요청 줄, 워커가 죽으면 그 원본을 다시 연 뒤 다시 보냄, cancelBuild 로는
   * 멈추지 않음, signal 이 끊기면 cancelled)
   */
  /**
   * 쪽 하나의 줄 정보. images: 그 쪽의 그림 편집(5단계 A D12′), redactions: 그 쪽의 적용된 가리기 영역(쪽 공간 — 5단계 B1 D25′: 걸친 줄은 redacted·빈 글).
   * paragraphs(5단계 D 과제 10): 그 쪽의 문단 편집 — 받아진 문단의 줄에 paragraph, 쪽에 paragraphs 가 온다. 주지 않은 것은 요청에 싣지 않는다(지금과 같다)
   */
  lineInfo(
    sourceId: SourceId, index: number, rotation: number, edits: readonly LineEditInput[], signal?: AbortSignal, images?: readonly ImageEditInput[], redactions?: readonly Box[],
    paragraphs?: readonly ParagraphEditInput[],
  ): Promise<LinePageInfo>;
  /**
   * 그 원본의 찍힌 글자 집합을 쪽 GLYPH_SET_CHUNK 개 더 만들고 진행을 준다. 워커가 새로 뜨면 집합이 없어져 next 가 0 부터 다시 오른다
   * (화면은 진행률을 되감지 말고 다시 시작한 것으로 본다 — line-judge 는 집합이 없어도 맞게 답한다)
   */
  lineGlyphs(sourceId: SourceId): Promise<LineGlyphsProgress>;
  /**
   * 편집 한 줄의 판정(집합이 없으면 워커가 그 자리에서 끝까지 만든다). others: 같은 쪽의 다른 편집. 길은 lineInfo 와 같다.
   * images(lineInfo 도 같다 — 5단계 A 개정 1 D12′): 그 쪽의 그림 편집. 주면 그림 패치와 겹치는 편집이 image-overlap 으로 거절된다(주지 않으면 지금과 같다).
   * 그림 패치는 쪽 회전에 달리지 않는다(갈기 맞춤은 편집의 fitRotation — 최종 검토 I1).
   * paragraphs·redactions(5단계 D 과제 10 — 개정 2 F4): 그 쪽의 문단 편집과 적용된 가리기 영역. 문단에 든 줄의 편집·받아진 문단을 밀어내는 편집은 conflict
   */
  lineJudge(
    sourceId: SourceId, index: number, edit: LineEditInput, others: readonly LineEditInput[], signal?: AbortSignal, images?: readonly ImageEditInput[],
    paragraphs?: readonly ParagraphEditInput[], redactions?: readonly Box[],
  ): Promise<LineJudgement>;
  /** 누른 줄의 문단 후보(5단계 D 과제 10). 길은 lineJudge 와 같다. redactions: 그 쪽의 적용된 가리기 영역(D35 — 주지 않으면 싣지 않는다) */
  paragraphCandidate(sourceId: SourceId, index: number, line: number, signal?: AbortSignal, redactions?: readonly Box[]): Promise<ParagraphCandidate>;
  /**
   * 문단 편집 하나의 판정(5단계 D 과제 10 — 계획 D7). others: 같은 쪽의 다른 문단 편집, lines: 그 쪽의 줄 편집. 길은 lineJudge 와 같다(글꼴 열쇠도 보내기 감싸기를 지난다).
   * images·redactions 는 주지 않으면 싣지 않는다
   */
  paragraphJudge(
    sourceId: SourceId, index: number, edit: ParagraphEditInput, others: readonly ParagraphEditInput[], lines: readonly LineEditInput[], signal?: AbortSignal,
    images?: readonly ImageEditInput[], redactions?: readonly Box[],
  ): Promise<ParagraphJudgement>;
  /**
   * 쪽 하나의 찾아 바꾸기(4단계 B 과제 7): 곳 찾기와(judge 면) 곳마다 판정·받아들인 뒤의 그 쪽 편집 목록. 길은 lineJudge 와 같다(signal 이 끊기면
   * cancelled — 보낸 뒤면 워커에 그만두기 알림을 보내 차례를 기다리면 돌리지 않고, 돌고 있으면 다음 계산 앞에서 멈춘다. 최종 검토 I1)
   */
  lineReplace(body: LineReplaceRequestBody, signal?: AbortSignal): Promise<LineReplaceResult>;
  /** 조각 폭 표(4단계 C 과제 2 — D14, 계획 개정 1): 조각 font(FontSlot["key"])의 조각 정보·identity·폭 표(편집하는 쪽 index 와 원본 앞 5쪽의 코드). 길은 lineJudge 와 같다 */
  lineFontSample(sourceId: SourceId, index: number, font: string, signal?: AbortSignal): Promise<LineFontSampleResult>;
  /**
   * 원본 쪽 하나의 그림 그리기 목록(5단계 A 과제 2 — 계획 D9). 길은 lineJudge 와 같다(워커가 다시 뜨면 그 원본을 다시 연 뒤 다시 보냄).
   * redact(5단계 B1 D28): 그 쪽의 적용 영역(쪽 공간)과 그림 편집 — 지금 자리가 영역에 걸친 그리기는 redacted. 주지 않으면 지금과 같다
   */
  imageDraws(sourceId: SourceId, index: number, signal?: AbortSignal, redact?: ImageDrawsRedact): Promise<ImageDrawList>;
  /** 그림 편집 하나의 판정(5단계 A 과제 3 — 계획 D10, 개정 1 D10′). 길은 lineJudge 와 같다(글 편집의 글꼴 열쇠도 보내기 감싸기를 지난다) */
  imageJudge(body: ImageJudgeRequestBody, signal?: AbortSignal): Promise<ImageJudgeResult>;
  /**
   * 가리기 계획(5단계 B1 과제 7 — 계획 D19′·D20): candidates(쪽 → 적용하지 않은 영역 id)를 적용된 것으로 친 상태의 셈을 받는다(바이트는 없다).
   * 길은 build 와 같다(문서 요청 줄, needs = 상태의 원본들, 워커가 죽으면 다시 연 뒤 다시 보냄. cancelBuild 로는 멈추지 않는다). 보낸 뒤에는
   * REDACT_PROGRESS_POLL_MS 마다 진행을 묻고 onProgress 로 알린다 — 단계(phase: open → survey → work)와 값은 되돌아가지 않고(워커가 다시 떠 처음부터 세면
   * 따라잡을 때까지 알리지 않는다), 총량을 알기 전 단계는 0/0 으로 알린다(5단계 B2 과제 9),
   * 성공하면 끝에 total 을 한 번 더 알린다(이미 알렸으면 생략). signal 이 끊기면 cancelled — 보낸 뒤면 워커에 그만두기 알림(쪽 사이에서 멈춘다)
   */
  redactPlan(state: DocState, candidates: Readonly<Record<PageId, readonly number[]>>, assets: AssetPayload, onProgress: (p: RedactPlanProgress) => void, signal: AbortSignal): Promise<RedactPlanResult>;
  /**
   * 찾기 창 [찾은 곳 가리기 표시](5단계 B3 과제 14 — D21): state 의 결과 문서에서 query 를 찾기 창 접기로 찾은 곳의 엔진 판정 상자 사각형(쪽 공간)과 셈.
   * 길·진행 묻기·끝 칸·그만두기는 redactPlan 과 같고, 진행의 단계는 REDACT_FIND_PHASES(open → survey → work → find)다. 질의는 요청에만 싣는다(GC29)
   */
  redactFind(state: DocState, query: string, assets: AssetPayload, onProgress: (p: RedactFindProgress) => void, signal: AbortSignal): Promise<RedactFindResult>;
  /**
   * 새 글자 글꼴들을 엔진 등록소에 한 묶음(요청 하나)으로 등록한다(4단계 C D5, 과제 5 수정 1 — I1). 바이트는 복사로 보낸다(transfer 아님 — 화면이
   * 원본을 든다). 원본이 필요 없다(재열기를 기다리지 않는다). 거절(해시·삽입 허용·얼굴 번호)은 font-unavailable, 묶음이 상한을 넘으면 font-limit.
   * 이 요청은 보내기 감싸기(wrapSend)를 지나지 않는다. keep: 넣는 동안 함께 고정할 이미 등록된 열쇠들(합쳐 상한을 넘으면 font-limit — 재검토 N2)
   */
  registerFonts(fonts: readonly FontRegistration[], keep?: readonly GlyphFontKey[]): Promise<void>;
  /** 등록소에서 열쇠들을 잊는다(워커가 없으면 보내지 않는다 — 새 워커의 등록소는 비어 있다) */
  forgetFonts(keys: readonly GlyphFontKey[]): Promise<void>;
  /** 기억한 원본의 암호(4단계 C 과제 10 — 판정 워커의 PDF.js 가 원본을 다시 연다, D3′). 모르는·놓은 원본이면 undefined */
  passwordOf(sourceId: string): string | undefined;
  /**
   * 진행 중인 build 를 모두 멈춘다(워커를 끝낸다). 진행 중인 build 가 없으면 아무 일도 하지 않는다.
   * 멈춘 build 는 EngineError("cancelled") 로 끝나고, 다음 요청 앞에 원본들(바탕 먼저, 그다음 끼워 넣은 순서)을 다시 연다.
   */
  cancelBuild(): void;
  /**
   * 워커가 다시 뜰 때(죽음·만들기 취소 뒤) 부른다 — 처음 뜰 때는 부르지 않는다. 새 워커에는 원본마다 만들어 둔 것(찍힌 글자 집합)이 없어,
   * 화면은 "다 만든 원본" 기억을 잊는다(4단계 A 최종 검토 Minor 3). 돌려준 함수로 푼다
   */
  onRespawn(listener: () => void): () => void;
  /** 문서를 닫고 기억해 둔 암호를 지운다(끼워 넣은 원본 포함) */
  close(): Promise<void>;
  dispose(): void;
}


const BASE_DROP = "바탕 문서는 닫기로만 닫습니다";

/** 감싸지 않은 묶음 등록 요청(keep — 넣는 동안 함께 고정할 이미 등록된 열쇠들, 재검토 N2) */
export type FontRegister = (fonts: readonly FontRegistration[], keep?: readonly GlyphFontKey[]) => Promise<void>;

/** 보내기 감싸기(4단계 C D5 — app/glyph-font-registry-client.ts withFontRetry): register 는 감싸지 않은 등록 요청 */
export type SendWrapper = <Q, R>(send: (q: Q) => Promise<R>, register: FontRegister) => (q: Q) => Promise<R>;

export interface EngineClientOptions {
  /** 글꼴 열쇠를 실을 수 있는 요청의 보내기를 한 곳에서 감싼다(모르는 열쇠면 다시 등록 — 화면이 넘긴다. 엔진은 화면 모듈을 모른다) */
  readonly wrapSend?: SendWrapper;
}

/**
 * 다시 보낼 바이트를 reload 로 새로 얻는다(앞서 transfer 로 비었다). 화면이 놓았으면(null) internal.
 * 읽기 실패는 끼워 넣기면 source-unreadable 이고, 열기면 internal 이다 — 열기의 실패 코드는 보기 전용 사유가 되는데(open-finish.ts)
 * 파일을 다시 읽지 못한 것은 문서의 상태가 아니기 때문이다.
 */
async function reread(kind: "open" | "add-source", sourceId: string, reload: ReloadSource): Promise<ArrayBuffer> {
  let data: ArrayBuffer | null;
  try {
    data = await reload(sourceId);
  } catch {
    throw kind === "add-source" ? sourceUnreadable(sourceId) : new EngineError("internal", "엔진 요청을 처리하지 못했습니다");
  }
  if (data === null) throw new EngineError("internal", "화면이 원본을 더는 들고 있지 않습니다");
  return data;
}

/** open·add-source 의 보낼 것: 처음에는 받은 bytes 를 transfer 하고, 다시 보낼 때는 reload 로 새로 읽은 바이트 */
function bytesDraft(
  kind: "open" | "add-source",
  sourceId: string,
  bytes: ArrayBuffer,
  password: string | undefined,
  reload: ReloadSource,
): Job["prepare"] {
  return async (retry) => {
    const data = retry ? await reread(kind, sourceId, reload) : bytes;
    const make = (id: number): EngineRequest =>
      kind === "open" ? { id, type: "open", sourceId, bytes: data, password } : { id, type: "add-source", sourceId, bytes: data, password };
    return { make, transfer: [data] };
  };
}

async function openVia(conn: EngineConnection, reload: ReloadSource, sourceId: string, bytes: ArrayBuffer, password?: string): Promise<OpenResult> {
  const token = conn.intendOpen(sourceId);
  const job = newJob("open", bytesDraft("open", sourceId, bytes, password, reload));
  job.open = { sourceId, password };
  try {
    const res = await conn.submit(job);
    if (res?.ok && res.type === "open") return res.result;
    throw new EngineError("internal", "열기 응답이 올바르지 않습니다");
  } catch (e) {
    conn.revokeIntent(token);
    throw e;
  }
}

async function addSourceVia(conn: EngineConnection, reload: ReloadSource, sourceId: string, bytes: ArrayBuffer, password?: string): Promise<OpenResult> {
  if (conn.targetSourceId() === null) throw new EngineError("internal", NO_DOCUMENT);
  const job = newJob("add-source", bytesDraft("add-source", sourceId, bytes, password, reload));
  const source = { sourceId, password, dropMark: 0 };
  job.source = source;
  // 놓기 표시는 줄의 자기 차례에서 읽는다: 놓기도 자기 차례에 기억을 지우므로, 앞서 부른 놓기가 끝난 뒤의 표시와 견준다
  job.atTurn = () => {
    source.dropMark = conn.sourceDropMark(sourceId);
  };
  const res = await conn.submit(job);
  if (res?.ok && res.type === "add-source") return res.result;
  throw new EngineError("internal", "끼워 넣기 응답이 올바르지 않습니다");
}

async function buildVia(conn: EngineConnection, send: EngineSend, state: DocState, opts: { forceRewrite?: boolean; flattenForms?: boolean } | undefined, assets: AssetPayload): Promise<BuildOutput> {
  const sourceId = conn.targetSourceId();
  if (sourceId === null) throw new EngineError("internal", NO_DOCUMENT);
  const forceRewrite = opts?.forceRewrite, flattenForms = opts?.flattenForms;
  // assets 는 transfer 목록에 넣지 않는다(화면이 자산을 계속 든다)
  // 글꼴 다시 등록 뒤 다시 보낼 때(감싸기가 이 함수를 또 부른다) 그 사이 cancelBuild 가 있었으면 보내지 않고 cancelled — 다시 등록 중에는 이 build 의
  // Job 이 없어 cancelBuilds 가 닿지 않기 때문이다(과제 5 수정 1 — I2)
  const mark = conn.buildCancelMark();
  const res = await send(() => {
    if (conn.buildCancelMark() !== mark) throw new EngineError("cancelled", CANCELLED);
    const job = newJob("build", async () => ({ make: (id) => ({ id, type: "build", sourceId, state, forceRewrite, ...(flattenForms === true ? { flattenForms } : {}), assets }), transfer: [] }));
    job.needs = referencedSources(state);
    return job;
  });
  if (res?.ok && res.type === "build") return res.result;
  throw new EngineError("internal", "만들기 응답이 올바르지 않습니다");
}

async function previewVia(conn: EngineConnection, send: EngineSend, state: DocState, assets: AssetPayload, signal: AbortSignal | undefined): Promise<PreviewOutput> {
  const sourceId = conn.targetSourceId();
  if (sourceId === null) throw new EngineError("internal", NO_DOCUMENT);
  const watch = abortWatch(conn, signal);
  try {
    const res = await send(() => {
      const job = newJob("preview", async () => ({ make: (id) => ({ id, type: "preview", sourceId, state, assets }), transfer: [] }));
      job.needs = referencedSources(state);
      return watch.track(job);
    });
    if (res?.ok && res.type === "preview") return res.result;
    throw new EngineError("internal", "미리보기 응답이 올바르지 않습니다");
  } finally {
    watch.stop();
  }
}

async function layoutTextVia(conn: EngineConnection, input: LayoutTextInput, fonts: AssetPayload["fonts"]): Promise<TextMeasure> {
  const job = newJob("layout-text", async () => ({ make: (id) => ({ id, type: "layout-text", input, fonts }), transfer: [] }));
  const res = await conn.submit(job);
  if (res?.ok && res.type === "layout-text") return res.result;
  throw new EngineError("internal", "텍스트 배치 응답이 올바르지 않습니다");
}

/** 줄 요청 종류 → 응답의 result(protocol.ts 의 EngineResponse 와 같은 짝) */
interface LineResults {
  "line-info": LinePageInfo; "line-glyphs": LineGlyphsProgress; "line-judge": LineJudgement; "line-replace": LineReplaceResult; "line-font-sample": LineFontSampleResult;
  /** 그림 목록(5단계 A 과제 2)·그림 판정(과제 3)도 원본 선반을 쓰는 같은 길이다 */
  "image-draws": ImageDrawList; "image-judge": ImageJudgeResult;
  /** 문단 후보·판정(5단계 D 과제 10)도 같은 길이다 */
  "paragraph-candidate": ParagraphCandidate; "paragraph-judge": ParagraphJudgement;
}

/**
 * 줄 요청 셋(4단계 A 과제 9)의 공통 길: layoutTextVia 와 같은 꼴(newJob → conn.submit)에 needs = [sourceId](워커가 다시 뜨면 그 원본을 다시 연다 —
 * normalizeVia 와 같다), signal 은 previewVia 와 같다(줄에서 기다리면 보내지 않고, 보냈으면 결과를 버린다)
 */
async function lineVia<T extends keyof LineResults>(
  conn: EngineConnection,
  send: EngineSend,
  sourceId: SourceId,
  make: (id: number) => Extract<EngineRequest, { type: T }>,
  type: T,
  signal: AbortSignal | undefined,
): Promise<LineResults[T]> {
  const watch = abortWatch(conn, signal);
  try {
    const res = await send(() => {
      const job = newJob(type, async () => ({ make, transfer: [] }));
      job.needs = [sourceId];
      return watch.track(job);
    });
    if (res?.ok && res.type === type) return (res as Extract<EngineResponse, { ok: true; type: keyof LineResults }>).result as LineResults[T];
    throw new EngineError("internal", "줄 요청 응답이 올바르지 않습니다");
  } finally {
    watch.stop();
  }
}

async function registerVia(conn: EngineConnection, fonts: readonly FontRegistration[], keep?: readonly GlyphFontKey[]): Promise<void> {
  // 바이트는 transfer 목록에 넣지 않는다(구조화 복제가 복사한다 — 화면이 원본을 든다, D5)
  const more = keep !== undefined && keep.length > 0 ? { keep } : {};
  const res = await conn.submit(newJob("font-register", async () => ({ make: (id) => ({ id, type: "font-register", fonts, ...more }), transfer: [] })));
  if (res?.ok && res.type === "font-register") return;
  throw new EngineError("internal", "글꼴 등록 응답이 올바르지 않습니다");
}

async function normalizeVia(conn: EngineConnection, sourceId: string): Promise<ArrayBuffer> {
  const job = newJob("normalize", async () => ({ make: (id) => ({ id, type: "normalize", sourceId }), transfer: [] }));
  job.needs = [sourceId];
  const res = await conn.submit(job);
  if (res?.ok && res.type === "normalize") return res.result.bytes;
  throw new EngineError("internal", "정규화 응답이 올바르지 않습니다");
}

/**
 * @param reload 워커 재시작·취소 뒤 원본을 다시 열 때 화면이 들고 있는 File 을 다시 읽는다(계약은 reload.ts 의 ReloadSource).
 *   화면이 그 원본을 놓았으면 null — 바탕이면 "열린 문서 없음", 끼워 넣은 원본이면 그것만 빼고 계속한다.
 *   쥔 파일을 읽지 못하면 거절 — 기억은 남기고 그 원본이 필요한 요청만 source-unreadable 로 끝내며, 다음 요청 때 다시 읽는다.
 */
export function createEngineClient(makeTransport: () => EngineTransport, reload: ReloadSource, opts?: EngineClientOptions): EngineClient {
  const conn = new EngineConnection(makeTransport, reload);
  const register: FontRegister = (fonts, keep) => registerVia(conn, fonts, keep);
  // 글꼴 열쇠를 실을 수 있는 요청(build·preview·줄 요청)이 모두 지나는 한 곳 — 감싸기(모르는 열쇠면 다시 등록)는 여기에만 단다(4단계 C D5·I5)
  const raw: EngineSend = (make) => conn.submit(make());
  const send: EngineSend = opts?.wrapSend !== undefined ? opts.wrapSend(raw, register) : raw;
  return {
    open: (sourceId, bytes, password) => openVia(conn, reload, sourceId, bytes, password),
    addSource: (sourceId, bytes, password) => addSourceVia(conn, reload, sourceId, bytes, password),
    async dropSource(sourceId) {
      if (sourceId === conn.targetSourceId()) throw new EngineError("internal", BASE_DROP);
      const job = newJob("drop-source", async () => ({ make: (id) => ({ id, type: "drop-source", sourceId }), transfer: [] }));
      job.atTurn = () => conn.forgetSource(sourceId); // 줄의 자기 차례에(보내기 전에) 기억·암호를 지운다
      await conn.submit(job);
    },
    build: (state, opts, assets) => buildVia(conn, send, state, opts, assets ?? EMPTY_ASSETS),
    preview: (state, assets, signal) => previewVia(conn, send, state, assets, signal),
    normalize: (sourceId) => normalizeVia(conn, sourceId),
    layoutText: (input, fonts) => layoutTextVia(conn, input, fonts),
    lineInfo: (sourceId, index, rotation, edits, signal, images, redactions, paragraphs) =>
      lineVia(conn, send, sourceId, (id) => ({
        id, type: "line-info", sourceId, index, rotation, edits, ...(images !== undefined ? { images } : {}), ...(redactions !== undefined ? { redactions } : {}),
        ...(paragraphs !== undefined ? { paragraphs } : {}),
      }), "line-info", signal),
    lineGlyphs: (sourceId) => lineVia(conn, send, sourceId, (id) => ({ id, type: "line-glyphs", sourceId }), "line-glyphs", undefined),
    lineJudge: (sourceId, index, edit, others, signal, images, paragraphs, redactions) =>
      lineVia(conn, send, sourceId, (id) => ({
        id, type: "line-judge", sourceId, index, edit, others, ...(images !== undefined ? { images } : {}), ...(paragraphs !== undefined ? { paragraphs } : {}),
        ...(redactions !== undefined ? { redactions } : {}),
      }), "line-judge", signal),
    paragraphCandidate: (sourceId, index, line, signal, redactions) =>
      lineVia(conn, send, sourceId, (id) => ({ id, type: "paragraph-candidate", sourceId, index, line, ...(redactions !== undefined ? { redactions } : {}) }), "paragraph-candidate", signal),
    paragraphJudge: (sourceId, index, edit, others, lines, signal, images, redactions) =>
      lineVia(conn, send, sourceId, (id) => ({
        id, type: "paragraph-judge", sourceId, index, edit, others, lines, ...(images !== undefined ? { images } : {}), ...(redactions !== undefined ? { redactions } : {}),
      }), "paragraph-judge", signal),
    lineReplace: (body, signal) => lineVia(conn, send, body.sourceId, (id) => ({ id, type: "line-replace", ...body }), "line-replace", signal),
    lineFontSample: (sourceId, index, font, signal) =>
      lineVia(conn, send, sourceId, (id) => ({ id, type: "line-font-sample", sourceId, index, font }), "line-font-sample", signal),
    imageDraws: (sourceId, index, signal, redact) =>
      lineVia(conn, send, sourceId, (id) => ({ id, type: "image-draws", sourceId, index, ...(redact !== undefined ? { redactions: redact.redactions, images: redact.images } : {}) }), "image-draws", signal),
    imageJudge: (body, signal) => lineVia(conn, send, body.sourceId, (id) => ({ id, type: "image-judge", ...body }), "image-judge", signal),
    redactPlan: (state, candidates, assets, onProgress, signal) => redactPlanVia(conn, send, state, candidates, assets, onProgress, signal),
    redactFind: (state, query, assets, onProgress, signal) => redactFindVia(conn, send, state, query, assets, onProgress, signal),
    registerFonts: register,
    passwordOf: (sourceId) => conn.passwordOf(sourceId),
    async forgetFonts(keys) {
      await conn.submit(newJob("font-forget", async () => ({ make: (id) => ({ id, type: "font-forget", keys }), transfer: [] })));
    },
    async close() {
      conn.intendClose(); // 암호는 닫기 요청이 끝나기 전에 즉시 지운다
      await conn.submit(newJob("close", async () => ({ make: (id) => ({ id, type: "close" }), transfer: [] })));
    },
    cancelBuild: () => conn.cancelBuilds(),
    onRespawn: (listener) => conn.onRespawn(listener),
    dispose: () => conn.dispose(),
  };
}
