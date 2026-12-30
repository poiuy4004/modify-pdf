// 엔진(워커)과 화면이 주고받는 값의 타입. 화면 쪽은 pdf-lib 를 모르고 이 파일의 타입만 쓴다.
export type { EngineErrorCode, ImageFault, LineFault, RedactFault } from "./errors.ts";
export type { EncryptionInfo, EncryptionMethod } from "./encryption.ts";
export type { PageInfo } from "./open.ts";
export type { BuildDetail, BuildNotice } from "./build.ts";
export type { SignatureCauses } from "./build-notices.ts";

// ---- 요청·응답 (과제 6). 워커 경계를 넘는 값은 구조화 복제가 되는 것만 담는다 ----
import type { FormSummary } from "../core/form-fields.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import type { Box } from "../core/coords.ts";
import type { RedactPlanResult } from "../core/redact-report.ts";
import type { LineFormat } from "../core/line-format.ts";
import type { GlyphFontKey, LineFontChoice } from "../core/glyph-font-key.ts";
import type { Diagnosis } from "./diagnose.ts";
import type { EncryptionInfo } from "./encryption.ts";
import type { PageInfo } from "./open.ts";
import type { BuildDetail, BuildNotice } from "./build.ts";
import type { EngineErrorCode, ImageFault, LineFault, RedactFault } from "./errors.ts";
import type { GlyphNeed, LineBlock, LineJudgement, LinePageInfo, LineRefusal, PageBlock } from "../core/line-info.ts";
import type { LineVerdict } from "../core/line-edits.ts";
import type { AssetId, FontKey, TextAlign } from "../core/objects.ts";
import type { ImagePayload } from "./draw-images.ts";
import type { LineFontSampleResult } from "./line-font-sample.ts";
import type { SourceId } from "../core/doc-state.ts";
import type { ImageDrawList, ImageRefusal } from "../core/image-draw-info.ts";
import type { ImageEditInputShape } from "../core/image-edits.ts";
import type { ParagraphCandidate, ParagraphJudgement } from "../core/paragraph-info.ts";
import { REMNANT_PHASE } from "./protocol-remnant.ts";
import type { RedactFindProgress, RedactFindProgressRequest, RedactFindRequest, RedactFindResult } from "./protocol-remnant.ts";

export type { FontSlot, LineFontSampleResult } from "./line-font-sample.ts";
export type { Diagnosis } from "./diagnose.ts";
export type { ImagePayload } from "./draw-images.ts";

/**
 * build·preview 요청에 싣는 자산(3단계 계획 설계 결정 14): 그 상태(쪽)가 쓰는 그림·글꼴 바이트. 워커 경계를 **복사로** 넘는다
 * (transfer 목록에 넣지 않는다 — 화면이 원본을 계속 든다). 워커에 자산 창고를 따로 두지 않는다
 */
export interface AssetPayload {
  readonly images: Readonly<Record<AssetId, ImagePayload>>;
  readonly fonts: Readonly<Partial<Record<FontKey, Uint8Array>>>;
}

/** 등록소에 넣을 글꼴 하나(4단계 C D5): 열쇠와 바이트(복사로 넘는다 — transfer 아님) */
export interface FontRegistration { readonly key: GlyphFontKey; readonly bytes: Uint8Array }

/** 자산 없음(개체가 없거나 그림·글꼴을 쓰지 않는 상태) */
export const EMPTY_ASSETS: AssetPayload = Object.freeze({ images: Object.freeze({}), fonts: Object.freeze({}) });

/**
 * 쪽 미리보기(설계 결정 9): 그 쪽 하나에 개체를 써넣은 한 쪽짜리 PDF. 암호 없이, /ModDate 는 고정 값. 워커에서 transfer 로 넘어온다(받는 쪽이 주인).
 * 쪽 크기·/Rotate(원본 회전 + 더한 회전)는 저장 결과의 그 쪽과 같다(덧붙임 A6) — 화면은 이 PDF 의 첫 쪽을 그 PDF 자체의 회전으로(회전 인자 없이) 그린다.
 * fallbackChars·missingChars: 대체 글꼴로 찍은 글자·찍지 못한 글자 수(텍스트 — 과제 7. 그 전에는 0)
 */
export interface PreviewOutput {
  readonly bytes: ArrayBuffer;
  readonly fallbackChars: number;
  readonly missingChars: number;
  /** 그 쪽의 줄 정보(4단계 A — 그 쪽에 글 편집이 있을 때만 싣는다. 과제 10 이 채운다) */
  readonly lines?: LinePageInfo;
  /** 그 쪽에 위젯이 있는데 엔진이 채우지 못한 칸의 이름(5단계 C D30 — 값은 싣지 않는다. 비면 키 없음) */
  readonly unfilled?: readonly string[];
}

/** 화면이 보내는 편집 한 줄(갈래는 엔진이 정한다 — 4단계 A 과제 9). format: 줄 서식(4단계 B — 정규형, 없으면 바꾸지 않음). font: 새 글자의 글꼴 선택(4단계 C — 계획은 과제 7 부터 쓴다) */
export interface LineEditInput { readonly line: number; readonly print: string; readonly text: string; readonly format?: LineFormat; readonly font?: LineFontChoice }
/**
 * 화면이 보내는 문단 편집 하나(5단계 D 과제 10 — 계획 D9): 원본 줄 번호(위 → 아래)·그 줄들의 지문·정리된 글(cleanParagraphText)·새 글자의 글꼴 선택.
 * 엔진이 꼴을 엄하게 본다(paragraph-request-shape.ts — 모르는 키·stamp 는 MALFORMED)
 */
export interface ParagraphEditInput { readonly lines: readonly number[]; readonly prints: readonly string[]; readonly text: string; readonly font?: LineFontChoice }
/** 찍힌 글자 집합 만들기의 진행: next 쪽까지 훑었다(next === total 이면 끝) */
export interface LineGlyphsProgress { readonly next: number; readonly total: number }

/**
 * [모두 바꾸기]·[바꾸기]의 쪽 하나(4단계 B 과제 7 — 계획 D13~D15, D26). 원본 sourceId 의 쪽 index, 화면이 더한 회전 rotation(줄 정보와 같다),
 * 찾을 말 query(날 글 — 엔진이 화면 찾기와 같이 접는다), 바꿀 말 replacement(날 글 — 바꾼 줄 글을 cleanLineText 로 거른다), 그 쪽의 지금 편집 edits
 */
// interface 가 아니라 type: 세션의 isRecord 좁히기(Record<string, unknown>)가 index 서명 없는 interface 갈래를 요청 합에서 빼 버린다
export type LineReplaceRequestBody = {
  readonly sourceId: string; readonly index: number; readonly rotation: number;
  readonly query: string; readonly replacement: string;
  readonly edits: readonly LineEditInput[];
  /** false = 곳만 찾는다(판정 없음 — [바꾸기]의 첫 걸음) */
  readonly judge: boolean;
  /** 이 곳 하나만 바꾼다([바꾸기]). 그 줄의 지금 곳과 [start, end) 가 꼭 맞아야 한다 — 맞는 곳이 없으면 곳 없음 */
  readonly only?: { readonly line: number; readonly start: number; readonly end: number };
  /**
   * 4단계 C 과제 9(D23): 조각 열쇠(FontSlot["key"]) → 글꼴 선택. 바꾼 줄의 새 글자 조각들이 모두 같은 선택(열쇠·이름)으로 풀리면 그 편집에 font 를 담아
   * 판정한다(갈래는 가장 약한 것). 조각마다 선택이 다르거나 지도에 없는 조각이 있으면 그 곳은 glyph-missing 그대로
   */
  readonly fonts?: Readonly<Record<string, LineFontChoice>>;
  /** 5단계 A(계획 개정 1 D12′): 그 쪽의 그림 편집 — 있으면 그림 패치와 겹치는 바꾸기를 image-overlap 으로 거절한다. 없으면 지금과 같다 */
  readonly images?: readonly ImageEditInput[];
  /** 5단계 B1(계획 I11): 그 쪽의 적용된 가리기 영역(쪽 공간 — line-info 와 같다). 걸친 줄은 찾기 단계부터 곳이 없다. 없으면 지금과 같다 */
  readonly redactions?: readonly Box[];
  /** 5단계 D 과제 10: 그 쪽의 문단 편집 — 함께 계산하고, 문단에 든 줄의 바꾸기와 받아진 문단을 밀어내는 바꾸기는 conflict. 없으면 지금과 같다 */
  readonly paragraphs?: readonly ParagraphEditInput[];
};
/**
 * 곳 하나의 판정: 그 줄의 판정(한 줄의 곳은 함께 바뀐다 — D14). 거절이면 까닭(blocked 면 줄의 block, glyph-missing·font-lacks 면 그 글자,
 * glyph-missing 이면 needs — 4단계 C D20, 화면의 둘째 걸음이 고를 조각)
 */
export type ReplaceOutcome =
  | { readonly ok: true; readonly verdict: LineVerdict }
  | { readonly ok: false; readonly reason: LineRefusal; readonly block?: LineBlock; readonly char?: string; readonly needs?: readonly GlyphNeed[] };
/** 곳 하나: 줄 번호, 그 줄 지금 글의 [start, end)(UTF-16), 상자(PDF 기본 좌표 — 그 범위 글자 상자의 합) */
export interface ReplacePlace {
  readonly line: number; readonly start: number; readonly end: number;
  readonly box: readonly [number, number, number, number];
  /** judge 가 false 면 없다 */
  readonly outcome?: ReplaceOutcome;
}
/**
 * 바꾸기가 건드린 줄 하나의 바뀜(수정 1 — 조정자 판정 I2). edit: 그 줄의 새 편집(글·판정. 그 줄의 기존 서식을 이어받는다 — 글이 비면 뺀다).
 * null: 바꾼 글이 원본과 같아져(서식도 없음) 편집이 사라진다 — 앱은 그 줄의 편집을 지운다
 */
export interface ReplaceLineChange {
  readonly line: number;
  readonly edit: (LineEditInput & { readonly verdict: LineVerdict }) | null;
}
/**
 * 쪽 하나의 바꾸기 결과.
 * changes 의 계약(과제 9 가 줄 단위로 병합한다): 받아진 바꾸기가 있는 줄만, 줄 번호 오름차순. 앱은 그 줄들의 편집만 갈아 끼우거나(edit) 지우고(null),
 * 그 밖의 줄의 기존 편집은 건드리지 않는다 — 엔진이 판정하지 못한(원래 상태에서도 거절되던) 기존 편집도 앱 상태에 그대로 남는다. 판정은 쪽 전체(기존 편집
 * 포함)로 했다: 받아진 바뀜을 상태에 넣어도 S₀ 에서 받아지던 기존 편집의 받아짐·판정은 그대로다(D15). 거절된 곳·바꿔도 글이 같은 곳의 줄은 changes 에
 * 없다. judge 가 false 거나 바꿀 곳이 없으면 null. block: 쪽 수준 까닭(있으면 곳이 없다)
 */
export interface LineReplaceResult {
  readonly places: readonly ReplacePlace[];
  readonly changes: readonly ReplaceLineChange[] | null;
  readonly block: PageBlock | null;
  /**
   * 쪽의 곳이 MAX_FIND_MATCHES 를 넘어 뒤를 버렸다(줄 단위 — 넘기 시작하는 줄부터). 그래도 judge 면 places 에 남은 곳만 판정하고 그 줄들의 changes 를
   * 준다: 버린 줄은 판정하지도 바꾸지도 않는다. 화면이 이 결과로 적용할지(그 쪽의 뒤 곳을 바꾸지 않은 채)는 과제 9·11 이 정한다
   */
  readonly truncated: boolean;
}

/** 텍스트 배치 재기(과제 7, layout-text)의 입력 — 텍스트 개체의 글·글꼴·크기·줄 간격·정렬과 상자 너비 */
export interface LayoutTextInput {
  readonly text: string;
  readonly font: FontKey;
  readonly size: number;
  readonly lineHeight: number;
  readonly align: TextAlign;
  readonly width: number;
}

/**
 * 텍스트 배치를 잰 결과(설계 결정 6 — 화면은 height 를 텍스트 상자의 높이로 commit 한다). width = 가장 긴 줄 너비(과제 17 의 글자 서명),
 * fallbackChars·missingChars: 대체 글꼴로 찍을 글자·찍지 못할 글자 수(스펙 5.4)
 */
export interface TextMeasure {
  readonly height: number;
  readonly width: number;
  readonly lineCount: number;
  readonly fallbackChars: number;
  readonly missingChars: number;
}

export interface OpenResult {
  sourceId: string;
  pages: PageInfo[];
  encryption: EncryptionInfo | null;
  diagnosis: Diagnosis;
  byteLength: number;
  /**
   * 그림 하나가 MAX_IMAGE_PIXELS(core/limits.ts)를 넘어 PDF.js 가 그리지 않을 수 있는 쪽(원본 쪽 번호, 0부터, 오름차순).
   * 다 세지 못했으면(시간 한도·구조 어긋남) null — "확인하지 못함"
   */
  largeImagePages: number[] | null;
  /**
   * 문서가 쓰는데 편집 엔진이 읽지 못해 화면(정규화본)과 저장 결과에서 빠지는(null 로 바뀌는) 객체 수(invalid-objects.ts).
   * 보이지 않는 자리(깨진 링크 주석·책갈피·문서 정보·XMP·이름 목적지·구조 정보)에서만 닿는 것만 센다 — 그 밖이면 열기가 structure-mismatch(invalid-visibility.ts).
   * 1 이상일 때만 싣는다(없으면 0 개). 화면 문구는 뒤 과제가 붙인다
   */
  droppedObjects?: number;
  /** AcroForm 이 있을 때만 싣는 양식 칸 요약(5단계 C). 바탕·끼워 넣은 문서 모두 엔진은 읽지만 앱은 바탕 것만 쓴다(D6) */
  forms?: FormSummary;
}

/** 결과 PDF. bytes 는 워커에서 화면으로 transfer 로 넘어온다(받는 쪽이 주인) */
export interface BuildOutput {
  bytes: ArrayBuffer;
  identity: boolean;
  notices: BuildNotice[];
  /** 알림에 딸린 수치(지운 책갈피·링크 수, 암호가 빠진 끼워 넣은 원본 등 — build-notices.ts) */
  detail: BuildDetail;
}

/** 정규화본(rewrite.ts normalizeDocument): 화면이 그릴 "엔진이 암호 없이 전체 다시 쓴 바이트". 워커에서 transfer 로 넘어온다(받는 쪽이 주인) */
export interface NormalizeOutput {
  bytes: ArrayBuffer;
}

/**
 * 조각 폭 표(4단계 C 과제 2 — D14, 계획 개정 1): 조각 font(FontSlot["key"] — D4)의 조각 정보·identity 와, 원본 sourceId 의 편집하는 쪽 index 와
 * 그 원본의 앞 5쪽에서 그 조각으로 찍힌 코드의 폭 표. 판정 워커가 PDF.js 글자표를 이 조각에 잇고 폭을 정하는 데 쓴다(윤곽은 PDF.js 가 읽는다)
 */
// interface 가 아니라 type: 세션의 isRecord 좁히기가 index 서명 없는 interface 갈래를 요청 합에서 빼 버린다(LineReplaceRequestBody 와 같다)
export type LineFontSampleRequest = { readonly type: "line-font-sample"; readonly id: number; readonly sourceId: SourceId; readonly index: number; readonly font: string };

/**
 * 쪽 하나의 그림 그리기 목록(5단계 A 과제 2 — 계획 D9, 개정 1 D2′). sourceId 는 그 쪽의 원본, index 는 원본 쪽 번호.
 * 길은 줄 요청과 같다(원본 선반 — 워커가 다시 뜨면 그 원본을 다시 연다)
 */
// interface 가 아니라 type: 세션의 isRecord 좁히기가 index 서명 없는 interface 갈래를 요청 합에서 빼 버린다(LineReplaceRequestBody 와 같다)
export type ImageDrawsRequest = {
  readonly type: "image-draws"; readonly id: number; readonly sourceId: SourceId; readonly index: number;
  /**
   * 5단계 B1(계획 D28, 개정 1 M2): 그 쪽의 적용된 가리기 영역(쪽 공간)과 그 쪽의 그림 편집. 지금 자리(편집을 넣은 결과 행렬)가 영역에 걸친 그리기는
   * redacted(아무것도 할 수 없음). 둘 다 없으면 지금과 같다 — 화면은 적용 영역이 있는 쪽에서만 싣는다
   */
  readonly redactions?: readonly Box[];
  readonly images?: readonly ImageEditInput[];
};

/** 화면이 보내는 그림 편집 하나(5단계 A — core/image-edits.ts ImageEdit 과 같은 구조) */
export type ImageEditInput = ImageEditInputShape;

/**
 * 그림 편집 하나의 판정(5단계 A 과제 3 — 계획 D10, 개정 1 D10′). sourceId·index = 그 쪽의 원본과 원본 쪽 번호(쪽 회전은 싣지 않는다 — 갈기 맞춤은
 * 편집의 fitRotation 으로 고정한다, 최종 검토 I1), lines = 그 쪽의 글 편집, images = 그 쪽의 그림 편집(판정할 편집 포함 — draw 오름차순), target = 판정할 편집의 draw,
 * others = 같은 원본의 다른 쪽 그림 편집, order = 상태의 쪽 차례에 남은 그 원본의 쪽 번호. 쓰기 길(계획)을 그대로 돌려 지문·능력·글 패치와의 겹침을 보고,
 * target 이 지우기·갈기면 그 그림 객체가 이 편집 뒤에도 다른 곳에서 그려지는지(sharedElsewhere) 센다
 */
// interface 가 아니라 type: 세션의 isRecord 좁히기가 index 서명 없는 interface 갈래를 요청 합에서 빼 버린다(LineReplaceRequestBody 와 같다)
export type ImageJudgeRequestBody = {
  readonly sourceId: SourceId; readonly index: number;
  readonly lines: readonly LineEditInput[]; readonly images: readonly ImageEditInput[]; readonly target: number;
  readonly others: readonly { readonly index: number; readonly images: readonly ImageEditInput[] }[];
  readonly order: readonly number[];
  /** 5단계 D 과제 10(개정 2 F4): 그 쪽의 문단 편집과 적용된 가리기 영역 — 글 패치 계산(computeLines)에 함께 넣는다. 없으면 지금과 같다 */
  readonly paragraphs?: readonly ParagraphEditInput[];
  readonly redactions?: readonly Box[];
};
/** 판정 결과: 받음(sharedElsewhere — 지우기·갈기일 때만 셈, 아니면 false) 또는 거절 까닭 */
export type ImageJudgeResult = { readonly ok: true; readonly sharedElsewhere: boolean } | { readonly ok: false; readonly why: ImageRefusal };

/**
 * 가리기 계획(5단계 B1 과제 7 — 계획 D19′·D20, 개정 1 I7·M5): 상태 state 에서 candidates(쪽 → 적용하지 않은 영역 id)를 적용된 것으로 치고
 * 전체 쪽 차례로 저장 길을 돌려(바이트는 저장하지 않는다) 쪽마다의 보고와 남는 그림 객체 수를 낸다. sourceId·assets 는 build 와 같다
 */
// interface 가 아니라 type: 세션의 isRecord 좁히기가 index 서명 없는 interface 갈래를 요청 합에서 빼 버린다(LineReplaceRequestBody 와 같다)
export type RedactPlanRequest = {
  readonly id: number; readonly type: "redact-plan"; readonly sourceId: string; readonly state: DocState;
  readonly candidates: Readonly<Record<PageId, readonly number[]>>; readonly assets: AssetPayload;
};
/** 돌고 있는 가리기 계획(job = 그 redact-plan 요청 번호)의 진행을 묻는다. 차례에 서지 않고 바로 답한다 */
export type RedactPlanProgressRequest = { readonly id: number; readonly type: "redact-plan-progress"; readonly job: number };
/**
 * 가리기 계획 진행의 단계(D23). 목록은 워커 경계를 넘어온 값을 거를 때도 쓴다(engine-connection.ts). 5단계 B3 과제 2(D14): 남은 곳 찾기 구간 "remnant" 를
 * 끝에 더했다 — work 처럼 총량을 안다(protocol-remnant.ts knowsTotal). 찾기 창의 "find" 는 넣지 않는다
 */
export const REDACT_PLAN_PHASES = ["open", "survey", "work", REMNANT_PHASE] as const;
export type RedactPlanPhase = (typeof REDACT_PLAN_PHASES)[number];

/**
 * 가리기 계획의 진행: total = 1(문서 열기) + 적용된 것으로 친 영역이 있는 쪽 수 + 풀 그림 수 + 1(마무리 — 엔진이 센다: 정리·쓸기가 끝나면 하나)
 * + 결과 쪽 수 + 출처 걸음 REMNANT_SOURCE_STEPS 4(남은 곳 찾기 — 5단계 B3 D14) + 1(끝 칸)(5단계 B2 D23 — 훑기 뒤에 정해진다, 그 전에는 0),
 * next = 실제로 끝낸 걸음 수(줄지 않는다). 끝 칸은 엔진이 세지 않아 엔진의 next 는 total - 1 까지 — 결과가 나올 때 클라이언트가 total 을 알린다(최종 고침 — 과제 10 M7).
 * phase(늘 있다 — 과제 9): "open" 문서를 여는 중 → "survey" 쪽 훑기(둘 다 0/0) → "work" 총량을 앎 → "remnant" 남은 곳 찾기(5단계 B3 D14 — work 와 같은 규칙)
 * (2 ≤ total, next ≤ total - 1). images = total 가운데 풀 그림 걸음 수(과제 10 — T10-3: 화면이 10초 문구를 고른다. 대상 쪽 수를 앱이 되셈하지 않게 엔진이
 * 싣는다. open·survey 는 0, work 는 0 ≤ images ≤ total - 2). 뜻은 "풀 **대상**으로 모은 출처 수"(redact-write.ts needs.all)다 — 풀기 전 거르기에서
 * too-large·unsupported 로 실제로 풀지 않고 넘어가는 그림도 든다(고침 1 M4). 그래서 "풀었다"가 아니라 "풀 차례가 있었다"로만 읽는다. 그 번호의 계획이 돌고 있지 않으면(아직 차례를 기다림·끝남·모르는 번호) 0/0 "open"
 * (아직 열기 전과 같은 표시). 워커 경계(engine-connection.ts)가 이 꼴에 어긋난 값을 거절한다 — 클라이언트의 진행 묻기는 그 묻기를 버린다
 */
export interface RedactPlanProgress { readonly next: number; readonly total: number; readonly phase: RedactPlanPhase; readonly images: number }

export type EngineRequest =
  /** 바탕 문서를 연다. 세션이 들던 원본(끼워 넣은 것 포함)은 모두 버린다 */
  | { id: number; type: "open"; sourceId: string; bytes: ArrayBuffer; password?: string }
  /** 바탕 문서가 열려 있을 때 원본을 하나 더 든다(끼워 넣기). 같은 번호가 이미 있으면 internal */
  | { id: number; type: "add-source"; sourceId: string; bytes: ArrayBuffer; password?: string }
  /** 끼워 넣은 원본을 버린다. 없는 번호는 조용히 성공, 바탕 문서 번호는 internal(바탕은 close 로만 닫는다) */
  | { id: number; type: "drop-source"; sourceId: string }
  /** sourceId: 이 build 가 노린 바탕 문서. 워커가 쥔 바탕과 다르면 워커가 internal 로 거절한다 */
  | { id: number; type: "build"; sourceId: string; state: DocState; forceRewrite?: boolean; flattenForms?: boolean; assets: AssetPayload }
  /** 세션이 든 원본(바탕·끼워 넣은 것) 하나의 정규화본을 만든다. 세션에 없는 번호는 internal */
  | { id: number; type: "normalize"; sourceId: string }
  /**
   * 쪽 미리보기. sourceId = 화면이 쥔 바탕(build 와 같이 워커가 쥔 바탕과 다르면 internal). state 는 한 쪽짜리
   * (core/preview-state.ts previewState) — 쪽이 하나가 아니면 internal
   */
  | { id: number; type: "preview"; sourceId: string; state: DocState; assets: AssetPayload }
  /** 텍스트 배치 재기(과제 7). 원본이 필요 없다 — 열린 문서가 없어도 답한다. fonts 는 복사로 싣는다(transfer 아님) */
  | { id: number; type: "layout-text"; input: LayoutTextInput; fonts: AssetPayload["fonts"] }
  /**
   * 쪽 하나의 줄 정보(4단계 A 과제 9). sourceId 는 그 쪽의 원본 번호(바탕이 아닐 수 있다), index 는 원본 쪽 번호, rotation 은 화면이 더한 회전
   * (0·90·180·270 — 원본 /Rotate 에 더해 읽는 차례를 정한다). edits 가 비면 찍힌 글자 집합을 만들지 않고 원본 줄만 답한다
   */
  /**
   * redactions(5단계 B1 과제 8 — 계획 D25′, 개정 1 M2): 그 쪽의 **적용된** 가리기 영역(상자 원점 기준 쪽 공간 — 상태에 저장된 그대로). 엔진이 사용자 공간으로
   * 바꿔(redact-areas.ts) 걸친 줄을 redacted·빈 글로 낸다. 없으면 지금과 같다
   */
  // paragraphs(5단계 D 과제 10 — 줄 요청 넷 모두): 그 쪽의 문단 편집. 함께 계산하고 줄 정보에는 문단 정보(LineInfo.paragraph·LinePageInfo.paragraphs)를 단다. 없으면 지금과 같다
  | { id: number; type: "line-info"; sourceId: string; index: number; rotation: number; edits: readonly LineEditInput[]; images?: readonly ImageEditInput[]; redactions?: readonly Box[]; paragraphs?: readonly ParagraphEditInput[] }
  /** 그 원본의 찍힌 글자 집합을 쪽 GLYPH_SET_CHUNK 개만큼 더 만든다. 워커가 새로 뜨면 0 부터 다시 훑는다 */
  | { id: number; type: "line-glyphs"; sourceId: string }
  /**
   * 편집 한 줄의 판정(집합이 없으면 그 자리에서 끝까지 만든다). others: 같은 쪽의 다른 편집(충돌 판정이 저장 때와 같게).
   * images(줄 정보·바꾸기도 같다 — 5단계 A 개정 1 D12′): 그 쪽의 그림 편집. 있으면 그림 패치와 겹치는 편집을 image-overlap 으로 거절한다. 없으면 지금과 같다.
   * 그림 패치는 쪽 회전에 달리지 않는다(갈기 맞춤은 편집의 fitRotation — 최종 검토 I1) — 그래서 회전을 싣지 않는다
   */
  // paragraphs·redactions(5단계 D 과제 10 — 개정 2 F4): 문단에 든 줄의 편집과 받아진 문단을 밀어내는 편집은 conflict. 가린 문단은 함께 계산에서 blocked 로 빠진다
  | { id: number; type: "line-judge"; sourceId: string; index: number; edit: LineEditInput; others: readonly LineEditInput[]; images?: readonly ImageEditInput[]; paragraphs?: readonly ParagraphEditInput[]; redactions?: readonly Box[] }
  /** 누른 줄의 문단 후보(5단계 D 과제 10 — 계획 D14). redactions = 그 쪽의 적용된 가리기 사각형(D35 — 가린 줄이 낀 후보는 blocked·redacted) */
  | { id: number; type: "paragraph-candidate"; sourceId: string; index: number; line: number; redactions?: readonly Box[] }
  /** 문단 편집 하나의 판정(5단계 D 과제 10 — 계획 D7): 같은 쪽의 다른 문단(others)·줄 편집(lines)·그림 편집과 함께 계산한다. 이미 받은 편집을 밀어내면 conflict */
  | { id: number; type: "paragraph-judge"; sourceId: string; index: number; edit: ParagraphEditInput; others: readonly ParagraphEditInput[]; lines: readonly LineEditInput[]; images?: readonly ImageEditInput[]; redactions?: readonly Box[] }
  /** 쪽 하나의 찾아 바꾸기(4단계 B 과제 7): 곳 찾기와(judge 면) 곳마다 판정·받아들인 뒤의 편집 목록. 길은 line-judge 와 같다 */
  | ({ id: number; type: "line-replace" } & LineReplaceRequestBody)
  | LineFontSampleRequest
  | ImageDrawsRequest
  | ({ id: number; type: "image-judge" } & ImageJudgeRequestBody)
  | RedactPlanRequest
  | RedactPlanProgressRequest
  | RedactFindRequest // 찾기 창 [찾은 곳 가리기 표시](5단계 B3 과제 14 — D21)
  | RedactFindProgressRequest
  /**
   * 새 글자 글꼴들을 엔진 등록소에 한 묶음으로 등록한다(4단계 C D5, 과제 5 수정 1 — I1). 바이트는 복사로 넘는다(transfer 아님 — 화면이 원본을 든다).
   * 같은 열쇠·같은 바이트면 다시 풀지 않는다. 묶음은 넣는 동안 서로 고정되어 서로를 잊지 않고, 묶음이 상한을 넘으면 넣지 않고 font-limit.
   * 사용자 열쇠는 해시·삽입 허용·얼굴 번호를 엔진이 다시 확인한다(거절이면 font-unavailable). 원본이 필요 없다.
   * keep: 다시 보낼 요청이 가리키는 이미 등록된 열쇠들(font-unknown 의 held) — 넣는 동안 함께 고정하고, 묶음과 합쳐 상한을 넘으면 넣지 않고 font-limit(재검토 N2)
   */
  | { id: number; type: "font-register"; fonts: readonly FontRegistration[]; keep?: readonly GlyphFontKey[] }
  /** 등록소에서 열쇠들을 잊는다(없는 열쇠는 조용히 성공) */
  | { id: number; type: "font-forget"; keys: readonly GlyphFontKey[] }
  | { id: number; type: "close" };

/**
 * 보낸 줄 요청을 그만두라는 알림(4단계 B 최종 검토 I1). 답이 없다 — 세션은 그 요청이 아직 차례를 기다리면 돌리지 않고, 돌고 있으면 다음
 * 양보 자리에서 멈춰 둘 다 cancelled 로 답한다(화면은 이미 그 답을 버렸다). 이미 끝난 번호는 아무 일도 없다
 */
export interface EngineCancel { type: "cancel"; target: number }

/** 화면 → 워커 메시지 */
export type WorkerMessage = EngineRequest | EngineCancel;

export type EngineResponse =
  | { id: number; ok: true; type: "open"; result: OpenResult }
  | { id: number; ok: true; type: "add-source"; result: OpenResult }
  | { id: number; ok: true; type: "drop-source" }
  | { id: number; ok: true; type: "build"; result: BuildOutput }
  | { id: number; ok: true; type: "normalize"; result: NormalizeOutput }
  | { id: number; ok: true; type: "preview"; result: PreviewOutput }
  | { id: number; ok: true; type: "layout-text"; result: TextMeasure }
  | { id: number; ok: true; type: "line-info"; result: LinePageInfo }
  | { id: number; ok: true; type: "line-glyphs"; result: LineGlyphsProgress }
  | { id: number; ok: true; type: "line-judge"; result: LineJudgement }
  | { id: number; ok: true; type: "paragraph-candidate"; result: ParagraphCandidate }
  | { id: number; ok: true; type: "paragraph-judge"; result: ParagraphJudgement }
  | { id: number; ok: true; type: "line-replace"; result: LineReplaceResult }
  | { id: number; ok: true; type: "line-font-sample"; result: LineFontSampleResult }
  | { id: number; ok: true; type: "image-draws"; result: ImageDrawList }
  | { id: number; ok: true; type: "image-judge"; result: ImageJudgeResult }
  | { id: number; ok: true; type: "redact-plan"; result: RedactPlanResult }
  | { id: number; ok: true; type: "redact-plan-progress"; result: RedactPlanProgress }
  | { id: number; ok: true; type: "redact-find"; result: RedactFindResult }
  | { id: number; ok: true; type: "redact-find-progress"; result: RedactFindProgress }
  | { id: number; ok: true; type: "font-register" }
  | { id: number; ok: true; type: "font-forget" }
  | { id: number; ok: true; type: "close" }
  /** line: 거절된 글 편집의 줄(line-edit-refused — 계획 D23). 쪽 고유 번호·줄 번호·까닭 코드만. fonts: font-unknown·font-limit 의 글꼴 열쇠들(4단계 C D5). held: font-unknown 요청의 이미 등록된 열쇠들(재검토 N2). image: 거절된 그림 편집(image-edit-refused — 5단계 A). redact: 막힌 가리기 영역(redact-blocked — 5단계 B1 계획 D17) */
  | { id: number; ok: false; error: { code: EngineErrorCode; message: string; line?: LineFault; fonts?: readonly GlyphFontKey[]; held?: readonly GlyphFontKey[]; image?: ImageFault; redact?: RedactFault } };
