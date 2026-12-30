// 화면 쪽 연결: 요청 id 짝짓기, 워커 죽음·취소 → 재시작 → 원본 전부 다시 열기 → 재시도.
//
// 문서 단위 요청(open·add-source·drop-source·close·재열기)은 한 줄(docTail)로 차례대로 처리해 서로 추월하지 않는다.
// build·normalize(정규화본, 과제 2b)도 그 줄에 서되 "워커로 보낼 때까지"만 자기 칸을 쥔다 — 앞선 문서 요청이 끝나기를 기다리고,
// 뒤에 부른 문서 요청(drop-source 등)은 그 build 가 워커에 닿은 뒤에 보낸다(최종 검토 m2: 뒤의 drop-source 가 앞의 build 를 앞지르면
// build 가 이미 놓은 원본을 가리킨다). 원본을 기억에서 지우는 일도 그 drop-source 가 줄의 자기 차례에 닿았을 때 한다(Job.atTurn,
// 3단계 지적 1) — 그래서 앞서 줄에 선 build 가 자기 칸 안에서 하는 재열기는 뒤에 부른 놓기와 상관없이 그 원본을 기억에서 찾아 다시 연다.
// 보낸 뒤에는 답을 기다리지 않고 줄을 넘기므로 여러 build 가 동시에 날아갈 수 있다
// (워커 세션은 받은 차례대로 처리한다). 한계: 워커가 죽어 다시 보내는 build 는 줄 밖에서 다시 열기를 기다리므로 그 사이의 문서 요청 뒤로 갈 수 있다
// (그 사이 차례가 온 drop-source 가 지운 원본은 다시 열지 않으므로, 그 원본을 가리키던 build 는 워커가 거절한다).
// 불변식: 문서 요청이 줄에서 끝나 있을 때 "클라이언트가 믿는 원본 목록(memory)"과 워커가 쥔 원본들은 같다.
// build 는 자기가 노린 바탕 문서(sourceId)를 싣고, 워커가 다른 문서를 쥐고 있으면 워커가 거절한다.
//
// 새 워커에는 원본이 없다. 다음 build·normalize·add-source 앞에 기억해 둔 원본을 바탕 먼저, 그다음 끼워 넣은 순서로 다시 연다(재열기).
// 재열기는 문서 요청 줄의 한 칸을 차지하고 그 안에서 원본마다 요청 하나를 차례로 보낸다(앞의 답이 와야 다음).
// 원본 바이트는 reload(reload.ts)로 다시 얻는다. 화면이 놓은 원본(null)은 기억에서 빼고, 읽지 못한 원본(거절)은 기억에 남긴 채
// "이 워커에 없음"(unread)으로 적어 다음 build·normalize·add-source 때 다시 읽는다. 그 원본이 필요한 요청만 source-unreadable 로 끝난다
// (바탕을 읽지 못하면 기다리던 요청 전부, 끼워 넣은 것이면 그것을 가리키는 build·normalize 만). 읽기 실패는 죽은 횟수에 세지 않는다.
//
// 취소(cancelBuild): 진행 중인 build 가 있으면 워커를 끝내고 그 build 들을 cancelled 로 끝낸다. 같은 워커가 맡던 다른 요청은
// 죽음과 같은 길로 새 워커에서 다시 보내되, "이 요청 탓으로 죽은 횟수"에는 세지 않는다.
//
// 쪽 미리보기(preview, 3단계 과제 6)는 build·normalize 와 같은 길이다: 문서 요청 줄에 서고(워커로 보낼 때 줄을 넘긴다), needs 는 그 상태의
// 원본들이며 재열기 기계를 그대로 탄다. cancelBuilds 는 preview 를 끝내지 않는다(같은 워커에 있었으면 새 워커에서 다시 보낸다).
// preview 는 제 신호(abandon)로만 cancelled 가 된다: 줄에서 기다리는 중이면 보내지 않고, 이미 보냈으면 늦은 답을 버린다.
// 줄의 자기 칸을 쥐고 있으면(칸 안 재열기·준비 중) 표시만 하고 재열기·준비가 끝난 뒤 끝낸다 — 칸을 일찍 내놓으면 재열기와 뒤의 문서 요청이 겹친다.
//
// 줄 요청(line-info·line-glyphs·line-judge, 4단계 A 과제 9 — 그리고 line-replace, 4단계 B 과제 7, line-font-sample, 4단계 C 과제 2·과제 5 수정 1)도 preview 와 같은 길이다: needs 는 그 원본 하나, 재열기를 기다리고, cancelBuilds 로
// 끝나지 않으며, 제 신호(abandon)로만 cancelled 가 된다. 새 워커의 세션에는 선반이 없어 찍힌 글자 집합을 처음부터 다시 훑는다.
//
// 가리기 계획(redact-plan, 5단계 B1 과제 7)도 같은 길이다(needs 는 상태의 원본들 — build 와 같다). 그 진행 묻기(redact-plan-progress)는 layout-text 와 같은 길이다.
//
// 텍스트 배치 재기(layout-text, 3단계 과제 7)는 원본이 필요 없다: 문서 요청 줄에 서고 워커로 보낼 때 줄을 넘기지만(build 처럼) 재열기를
// 기다리지 않는다(SOURCE_JOBS 가 아니다 — 새 워커에 원본이 없어도 바로 보낸다. 재열기는 다음 원본 요청이 한다). 죽음·취소는 다른 요청과
// 같은 길로 새 워커에서 다시 보낸다(cancelBuilds 로 끝나지 않는다).
//
// 암호는 원본마다 메모리에만 들고(source-memory.ts) drop-source(줄의 자기 차례에서)·close(부르는 즉시)·dispose·바탕 열기 실패 때 지운다.
// 로그·오류 메시지에는 넣지 않는다.
import { EngineError, type ImageFault, type RedactFault } from "./errors.ts";
import { isGlyphFontKey, type GlyphFontKey } from "../core/glyph-font-key.ts";
import { isRedactBlockReason, REDACT_COUNT_KEYS, REDACT_REWRITE_KEYS, REDACT_WHOLE_REASONS } from "../core/redact-report.ts";
import { isRemnantReport } from "../core/remnant-report.ts";
import { REDACT_PLAN_PHASES, type EngineRequest, type EngineResponse, type WorkerMessage } from "./protocol.ts";
import { knowsTotal } from "./protocol-remnant.ts";
import { findProgressOk, findResultOk } from "./redact-find-shapes.ts"; // 찾기 창 요청의 꼴(5단계 B3 과제 14)
import { paragraphReplyOk } from "./paragraph-reply-shapes.ts"; // 문단 후보·판정의 꼴(5단계 D 과제 10)
import { sourceUnreadable } from "./reload.ts";
import type { ReloadSource } from "./reload.ts";
import { SourceMemory } from "./source-memory.ts";
import type { RememberedSource } from "./source-memory.ts";

export interface EngineTransport {
  post(req: WorkerMessage, transfer: ArrayBuffer[]): void;
  onMessage(cb: (res: EngineResponse) => void): void;
  onCrash(cb: (reason: string) => void): void;
  terminate(): void;
}

type Kind = EngineRequest["type"];

/** 한 번 보낼 요청 하나(id 는 보낼 때 붙인다) */
export interface Draft {
  make(id: number): EngineRequest;
  transfer: ArrayBuffer[];
}

export interface Job {
  kind: Kind;
  /**
   * 다시 보낼 때(retry=true)는 바이트를 reload 로 다시 얻어야 한다. 앞서 transfer 로 넘겨 비었기 때문이다.
   * null 을 돌려주면 보낼 것이 없다는 뜻이고 요청은 응답 없이(null) 성공으로 끝난다.
   */
  prepare(retry: boolean): Promise<Draft | null>;
  /** 재열기 내부 요청·보낼 것이 없던 요청은 응답 없이(null) 끝날 수도 있다 */
  resolve(res: EngineResponse | null): void;
  reject(e: unknown): void;
  /** 이 요청 탓으로 워커가 죽은 횟수(취소로 끝난 워커는 세지 않는다) */
  crashes: number;
  /** 지금 이 요청을 맡고 있는 워커 세대(0: 아직 없음) */
  gen: number;
  id: number;
  /** 재열기용 내부 요청 */
  internal: boolean;
  /** 바탕 열기 요청이면 성공 시 기억할 인자 */
  open?: { sourceId: string; password: string | undefined };
  /** 끼워 넣기 요청이면 성공 시 기억할 인자. dropMark 는 줄의 자기 차례(atTurn)에서 읽은 SourceMemory.dropMark */
  source?: { sourceId: string; password: string | undefined; dropMark: number };
  /** 이 요청이 시작될 때의 기억 세대. forgetOpen 으로 달라졌으면 결과를 기억하지 않는다 */
  epoch: number;
  /** build·normalize·add-source 가 재열기를 기다리는 중 */
  waiting: boolean;
  /** build 가 가리키는 원본 번호(state.sources 의 키), normalize 는 그 원본. 그중 다시 읽지 못한 원본이 있으면 보내지 않고 source-unreadable */
  needs?: readonly string[];
  /** 워커로 한 번이라도 보냈다(다시 보낼 때 바이트를 새로 얻어야 한다) */
  sent?: boolean;
  /** 문서 요청 줄에서 이 요청의 칸을 내놓는다(문서 요청은 끝날 때, build·normalize 는 워커로 보낼 때) */
  done?: () => void;
  /** 지금 문서 요청 줄의 자기 칸을 쥐고 있다 — 다시 열기를 줄에 세우지 않고 칸 안에서 바로 한다 */
  slot?: boolean;
  /** 문서 요청 줄에서 자기 차례가 왔을 때 한 번 부른다(보내기 전에). drop-source 가 여기서 기억을 지운다 */
  atTurn?: () => void;
  /** 부른 쪽이 그만두기로 했다(preview 의 신호 — abandon). 칸 안에서 재열기를 기다리던 중이면 재열기 뒤에 cancelled 로 끝낸다 */
  abandoned?: boolean;
}

/** 워커로 보낼 때 줄을 넘기고(재열기를 기다리는) 원본이 필요한 요청 */
// image-draws(5단계 A 과제 2 — 그림 목록)·image-judge(과제 3 — 그림 판정)도 원본 선반을 쓰는 줄 요청과 같은 길이다.
// redact-plan(5단계 B1 과제 7 — 가리기 계획)은 build 처럼 상태의 원본들(needs)을 다시 연 뒤 보낸다. 문단 후보·판정(5단계 D 과제 10)도 줄 요청과 같은 길이다
const SOURCE_JOBS: ReadonlySet<Kind> = new Set<Kind>([
  "build", "normalize", "preview", "line-info", "line-glyphs", "line-judge", "line-replace", "line-font-sample", "image-draws", "image-judge", "redact-plan", "redact-find",
  "paragraph-candidate", "paragraph-judge",
]);

/** 제 신호로 그만두면 워커에도 그만두기 알림을 보내는 요청(줄 요청 — 워커 세션이 차례·계산 사이에서 멈춘다. 가리기 계획은 쪽마다 멈춘다) */
const LINE_JOBS: ReadonlySet<Kind> = new Set<Kind>([
  "line-info", "line-glyphs", "line-judge", "line-replace", "line-font-sample", "image-draws", "image-judge", "redact-plan", "redact-find", "paragraph-candidate", "paragraph-judge",
]);

/**
 * 워커로 보낼 때 문서 요청 줄을 넘기는 요청(답을 기다리지 않는다): 원본 요청 + 원본이 필요 없는 텍스트 배치 재기 + 글꼴 등록소 요청
 * (4단계 C D5 — layout-text 와 같은 길: 재열기를 기다리지 않고, 죽음·취소면 새 워커에서 다시 보낸다) + 가리기 계획의 진행 묻기(5단계 B1 과제 7 —
 * 같은 길. 워커는 차례에 세우지 않고 바로 답하고, 새 워커에서는 그 계획이 아직 돌지 않아 0/0 이다)
 */
const PASS_ON_POST: ReadonlySet<Kind> = new Set<Kind>([...SOURCE_JOBS, "layout-text", "font-register", "font-forget", "redact-plan-progress", "redact-find-progress"]);

/** 한 요청이 이만큼 워커를 죽이면 포기한다(스펙 4.5) */
const MAX_CRASHES_PER_REQUEST = 2;
const CLOSED_MESSAGE = "엔진이 닫혔습니다";
const STOPPED_MESSAGE = "엔진이 중단되었습니다";
const CANCELLED_MESSAGE = "취소했습니다";
const RELEASED_MESSAGE = "문서를 더는 들고 있지 않아 엔진을 복구하지 못했습니다";
const CHANGED_MESSAGE = "문서가 바뀌어 다시 열기를 취소했습니다";
const noop = (): void => undefined;

function toEngineError(e: unknown): EngineError {
  if (e instanceof EngineError) return e;
  return new EngineError("internal", "엔진 요청을 처리하지 못했습니다");
}

/** 오류 응답의 열쇠 목록 — 배열이 아니면 빈 배열, 꼴이 맞는 열쇠만 */
const keysIn = (raw: unknown): GlyphFontKey[] => (Array.isArray(raw) ? (raw as unknown[]).filter(isGlyphFontKey) : []);

/** 오류 응답의 그림 편집 거절(5단계 A) — 순번(0 이상 정수)·까닭(문자열)의 꼴이 맞을 때만 */
function imageIn(raw: unknown): ImageFault | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { draw, why } = raw as { draw?: unknown; why?: unknown };
  return typeof draw === "number" && Number.isInteger(draw) && draw >= 0 && typeof why === "string" ? { draw, why: why as ImageFault["why"] } : undefined;
}

/** 오류 응답의 막힌 가리기 영역(5단계 B1) — 쪽(문자열)·영역(id 1 이상 정수·알려진 까닭 — isRedactBlockReason)의 꼴이 맞는 것만, 하나도 없으면 undefined */
function redactIn(raw: unknown): RedactFault | undefined {
  const list = (raw as { pages?: unknown } | null)?.pages;
  if (typeof raw !== "object" || !Array.isArray(list)) return undefined;
  const pages = (list as unknown[]).flatMap((p) => {
    const { page, areas } = (p ?? {}) as { page?: unknown; areas?: unknown };
    if (typeof page !== "string" || !Array.isArray(areas)) return [];
    const ok = (areas as unknown[]).flatMap((a) => {
      const { id, reason } = (a ?? {}) as { id?: unknown; reason?: unknown };
      return typeof id === "number" && Number.isInteger(id) && id >= 1 && isRedactBlockReason(reason) ? [{ id, reason }] : [];
    });
    return ok.length === 0 ? [] : [{ page, areas: ok }];
  });
  return pages.length === 0 ? undefined : { pages };
}

/** 셈·바이트 수: 0 이상 정수 */
const isAmount = (v: unknown): boolean => Number.isInteger(v) && (v as number) >= 0;
/** 다시 쓰기 사실의 열쇠(core 의 목록 — 베끼지 않는다) */
const REWRITE_KEYS: readonly string[] = REDACT_REWRITE_KEYS;
/** raw 가 (배열이 아닌) 객체인가 */
const isRecord = (raw: unknown): raw is object => typeof raw === "object" && raw !== null && !Array.isArray(raw);
/** raw 가 배열이 아닌 객체이고 keys 의 값이 모두 0 이상 정수인가 */
const amountsOk = (raw: unknown, keys: readonly string[]): boolean =>
  isRecord(raw) && keys.every((k) => isAmount((raw as Record<string, unknown>)[k]));

/**
 * 통째로 지운 까닭별 수: 열쇠가 REDACT_WHOLE_REASONS 네 개 모두이고 그것뿐, 값은 0 이상 정수(과제 9 고침 1 M1 — 빠진 열쇠는 합이 NaN 이 되고 쪽 사실 비교가
 * 거짓 알림을 낸다). 시험이 직접 본다(engine-connection-shapes.test.ts)
 */
export const wholeOk = (raw: unknown): boolean =>
  isRecord(raw) && Object.keys(raw).length === REDACT_WHOLE_REASONS.length && REDACT_WHOLE_REASONS.every((k) => isAmount((raw as Record<string, unknown>)[k]));

/** 까닭 또는 null */
const reasonOrNull = (v: unknown): boolean => v === null || isRedactBlockReason(v);

/** 영역 보고 하나: id(1 이상 정수)·blocked(까닭 또는 null)·까닭 목록(알려진 까닭만)·셈 */
function areaReportOk(a: unknown): boolean {
  if (!isRecord(a)) return false;
  const { id, blocked, reasons, counts } = a as { id?: unknown; blocked?: unknown; reasons?: unknown; counts?: unknown };
  return Number.isInteger(id) && (id as number) >= 1 && reasonOrNull(blocked) && Array.isArray(reasons) && (reasons as unknown[]).every(isRedactBlockReason) && amountsOk(counts, REDACT_COUNT_KEYS);
}

/**
 * 쪽 보고 하나의 꼴(5단계 B2 과제 2): 쪽 page(문자열)·pageBlocked(까닭 또는 null — 과제 9 고침 1 M6), 영역 보고들(areaReportOk), 쪽의 다시 쓰기 사실과
 * 통째로 지운 까닭별 수, 풀개 불러오기 실패(참·거짓 — 과제 9). 시험이 직접 본다
 */
export function pageReportOk(raw: unknown): boolean {
  if (!isRecord(raw)) return false;
  const { page, pageBlocked, areas, rewrite, whole, loaderFailed } = raw as Partial<Record<string, unknown>>;
  if (typeof page !== "string" || !reasonOrNull(pageBlocked)) return false;
  if (!Array.isArray(areas) || !amountsOk(rewrite, REWRITE_KEYS) || !wholeOk(whole) || typeof loaderFailed !== "boolean") return false;
  return (areas as unknown[]).every(areaReportOk);
}

/** 저장 알림의 가리기 합계(RedactTotals — 과제 9): 셈·남는 객체 수, 다시 쓰기 사실 합, 까닭별 수 합, 풀개 불러오기 실패 */
function totalsOk(raw: unknown): boolean {
  if (!amountsOk(raw, [...REDACT_COUNT_KEYS, "imageObjectsKept", "formObjectsKept"])) return false;
  const { rewrite, whole, loaderFailed } = raw as { rewrite?: unknown; whole?: unknown; loaderFailed?: unknown };
  return amountsOk(rewrite, REWRITE_KEYS) && wholeOk(whole) && typeof loaderFailed === "boolean";
}

/**
 * 계획 진행의 꼴(D23 — 과제 9): next·total·images 는 0 이상 정수, phase 는 알려진 단계. "open"·"survey" 는 0/0·images 0, "work" 는 2 ≤ total 이고
 * next ≤ total - 1, images ≤ total - 2(총량에는 문서 열기 1 과 마무리 1 이 늘 들고, 엔진은 마무리를 세지 않는다 — 과제 10, 최종 고침 M7). 시험이 직접 본다(고침 1 I1).
 * 5단계 B3 과제 2(D14): 남은 곳 구간 "remnant" 는 "work" 와 같은 규칙이다(총량을 아는 단계 — knowsTotal)
 */
export function progressOk(raw: unknown): boolean {
  if (!isRecord(raw)) return false;
  const { next, total, phase, images } = raw as { next?: unknown; total?: unknown; phase?: unknown; images?: unknown };
  if (!isAmount(next) || !isAmount(total) || !isAmount(images) || !(REDACT_PLAN_PHASES as readonly unknown[]).includes(phase)) return false;
  if (!knowsTotal(phase as string)) return next === 0 && total === 0 && images === 0;
  return (total as number) >= 2 && (next as number) <= (total as number) - 1 && (images as number) <= (total as number) - 2;
}

/** redact-plan 결과의 꼴: 쪽 보고들, 남는 객체 두 수, 남은 곳 보고(5단계 B3 과제 2 — isRemnantReport). 시험이 직접 본다 */
export function planResultOk(raw: unknown): boolean {
  if (!isRecord(raw)) return false;
  const r = raw as Partial<Record<string, unknown>>;
  return Array.isArray(r.pages) && (r.pages as unknown[]).every(pageReportOk) && isAmount(r.imageObjectsKept) && isAmount(r.formObjectsKept) && isRemnantReport(r.remnants);
}

/**
 * 성공 응답의 가리기 보고가 꼴에 맞는가 — redact-plan 의 결과, 그 진행, build 의 detail(가리기가 없는 저장은 칸이 없어 맞음). 그 밖의 응답은 맞음
 */
function redactReportsOk(res: Extract<EngineResponse, { ok: true }>): boolean {
  if (res.type === "redact-plan") return planResultOk(res.result);
  if (res.type === "redact-plan-progress") return progressOk(res.result);
  if (res.type === "redact-find") return findResultOk(res.result); // 5단계 B3 과제 14 — 사각형·셈이 꼴에 맞지 않으면 닫힌 실패
  if (res.type === "redact-find-progress") return findProgressOk(res.result);
  if (res.type !== "build") return true;
  const { redactionReports: list, redactions } = (res.result?.detail ?? {}) as { redactionReports?: unknown; redactions?: unknown };
  if (redactions !== undefined && !totalsOk(redactions)) return false;
  return list === undefined || (Array.isArray(list) && (list as unknown[]).every(pageReportOk));
}

/** 오류 응답 → EngineError. line·fonts·held(4단계 C D5·재검토 N2 — 꼴이 맞는 열쇠만)·image(5단계 A)·redact(5단계 B1)를 잇는다 */
function responseError(error: Extract<EngineResponse, { ok: false }>["error"]): EngineError {
  const fonts = keysIn(error.fonts);
  const held = keysIn(error.held);
  const image = imageIn(error.image);
  const redact = redactIn(error.redact);
  return new EngineError(error.code, error.message, {
    ...(error.line !== undefined ? { line: error.line } : {}),
    ...(image !== undefined ? { image } : {}),
    ...(redact !== undefined ? { redact } : {}),
    ...(fonts.length > 0 ? { fonts } : {}),
    ...(held.length > 0 ? { held } : {}),
  });
}

export class EngineConnection {
  private transport: EngineTransport | null = null;
  private gen = 0;
  private nextId = 1;
  private disposed = false;
  private needsReopen = false;
  private reopening: Promise<void> | null = null;
  private docTail: Promise<void> = Promise.resolve();
  private epoch = 0;
  private readonly jobs = new Set<Job>();
  /** cancelBuilds 를 부른 횟수. build 를 다시 보내려는 쪽이 처음 값과 견주어, 그 사이 취소가 있었으면 보내지 않는다 */
  private cancelMark = 0;
  private readonly inflight = new Map<number, Job>();
  private readonly memory = new SourceMemory();
  /** 기억에는 있지만 다시 읽지 못해 지금 워커에 없는 끼워 넣은 원본들(새 워커·바탕 열기·기억 지우기 때 비운다) */
  private readonly unread = new Set<RememberedSource>();
  private intended: string | null = null;
  private intentSeq = 0;
  private readonly makeTransport: () => EngineTransport;
  private readonly reload: ReloadSource;
  /** 워커를 한 번이라도 띄웠는가 — 두 번째부터가 "다시 뜸"이다 */
  private spawned = false;
  private readonly respawnListeners = new Set<() => void>();

  constructor(makeTransport: () => EngineTransport, reload: ReloadSource) {
    this.makeTransport = makeTransport;
    this.reload = reload;
  }

  /** 기억한 원본의 암호(없으면 undefined) */
  passwordOf(sourceId: string): string | undefined {
    return this.memory.entries().find((e) => e.sourceId === sourceId)?.password;
  }

  /** 지금 build 가 노릴 바탕 문서(열었거나 여는 중인 것). 없으면 null */
  targetSourceId(): string | null {
    return this.intended;
  }

  /** open 호출 시점에 부른다. 돌려준 토큰으로 실패 시 되돌린다 */
  intendOpen(sourceId: string): number {
    this.intended = sourceId;
    return ++this.intentSeq;
  }

  revokeIntent(token: number): void {
    if (token === this.intentSeq) this.intended = null;
  }

  /** close 호출 시점에 부른다. 암호는 즉시 지운다 */
  intendClose(): void {
    this.intended = null;
    this.intentSeq++;
    this.forgetOpen();
  }

  hasRememberedOpen(): boolean {
    return !this.memory.isEmpty();
  }

  /** 다시 열 원본 번호들(차례대로, 바탕 먼저). 암호는 내놓지 않는다 */
  rememberedSourceIds(): string[] {
    return this.memory.entries().map((e) => e.sourceId);
  }

  /** 바탕 열기에 성공했을 때. 이후 워커가 새로 뜨면 이 인자로 다시 연다(끼워 넣은 원본 기억은 버린다) */
  rememberOpen(sourceId: string, password: string | undefined): void {
    this.memory.setBase(sourceId, password);
    this.unread.clear();
    this.needsReopen = false;
  }

  /** 끼워 넣기를 요청할 때의 표시. 응답 전에 forgetSource 가 불렸는지 가린다 */
  sourceDropMark(sourceId: string): number {
    return this.memory.dropMark(sourceId);
  }

  /** drop-source 가 문서 요청 줄의 자기 차례에 닿았을 때 부른다(Job.atTurn). 그 원본과 암호를 잊는다 */
  forgetSource(sourceId: string): void {
    this.memory.forget(sourceId);
  }

  /** 기억을 지우고 진행 중인 열기의 결과도 기억하지 못하게 한다 */
  forgetOpen(): void {
    this.epoch++;
    this.clearBelief();
  }

  private clearBelief(): void {
    this.memory.clear();
    this.unread.clear();
    this.needsReopen = false;
  }

  /** 요청 하나를 보내고 응답을 기다린다. 워커가 죽으면 새로 띄워 다시 시도한다 */
  submit(job: Job): Promise<EngineResponse | null> {
    return new Promise((resolve, reject) => {
      job.resolve = resolve;
      job.reject = reject;
      if (this.disposed) return reject(new EngineError("internal", CLOSED_MESSAGE));
      job.epoch = this.epoch; // 호출 시점의 기억 세대. 줄에서 기다리는 동안 close 가 불리면 이 열기는 기억되지 않는다
      this.jobs.add(job);
      this.docTail = this.docTail.then(() => this.runDocJob(job));
    });
  }

  /**
   * 진행 중인 build 를 모두 cancelled 로 끝낸다. 그 가운데 워커가 맡고 있는 것(보냈거나 재열기를 기다리는 것)이 있으면
   * 워커를 끝내고, 같은 워커가 맡던 다른 요청은 새 워커에서 다시 보낸다(죽은 횟수에 세지 않는다).
   * 앞선 문서 요청을 기다리느라 아직 워커에 닿지 않은 build 만 있으면 워커는 건드리지 않는다.
   */
  cancelBuilds(): void {
    if (this.disposed) return;
    this.cancelMark++; // 아직 Job 이 없는 build(글꼴 다시 등록 중 — client.ts buildVia)도 이 표시로 그만둔다(과제 5 수정 1 — I2)
    const builds = [...this.jobs].filter((j) => j.kind === "build");
    if (builds.length === 0) return;
    const gen = this.gen;
    const busy = this.transport !== null && builds.some((j) => j.gen === gen);
    for (const job of builds) {
      this.inflight.delete(job.id);
      this.fail(job, new EngineError("cancelled", CANCELLED_MESSAGE));
    }
    if (!busy) return;
    this.dropTransport();
    for (const job of [...this.jobs].filter((j) => j.gen === gen)) {
      this.inflight.delete(job.id);
      if (job.internal) {
        this.fail(job, new EngineError("internal", STOPPED_MESSAGE));
        continue;
      }
      job.waiting = false;
      void this.drive(job); // 새 워커를 띄워 다시(crashes 는 그대로)
    }
  }

  /**
   * 요청 하나를 cancelled 로 끝낸다(preview 의 신호). 이미 끝났으면 아무 일도 없다. 보낸 뒤면 inflight 에서 빼 늦은 답을 버리고,
   * 줄의 자기 칸을 쥐고 있으면(재열기·준비 중) 표시만 해 두고 drive 가 재열기·준비 뒤에 끝낸다 — 칸을 일찍 내놓으면 칸 안 재열기와
   * 뒤의 문서 요청이 겹친다. waiting 은 보지 않는다: 워커가 죽어 같은 요청을 다시 drive 하는 동안 옛 drive 가 그 값을 덮어쓸 수 있다
   * (과제 6 검토 I1). 워커는 건드리지 않는다.
   */
  abandon(job: Job): void {
    if (!this.jobs.has(job)) return;
    job.abandoned = true;
    if (job.slot === true) return;
    const posted = this.inflight.get(job.id) === job;
    this.inflight.delete(job.id);
    // 이미 보낸 줄 요청이면 워커에도 그만두라고 알린다(4단계 B 최종 검토 I1 — 차례를 기다리면 돌리지 않고, 돌고 있으면 다음 양보 자리에서 멈춘다).
    // 워커의 답은 위에서 inflight 를 지워 이미 버린다. 알림을 보내지 못해도(워커가 막 죽음) 결과는 같다 — 이 요청은 cancelled 로 끝난다
    if (posted && LINE_JOBS.has(job.kind) && job.gen === this.gen && this.transport !== null) {
      try {
        this.transport.post({ type: "cancel", target: job.id }, []);
      } catch {
        // 알림은 최선 노력이다
      }
    }
    this.fail(job, new EngineError("cancelled", CANCELLED_MESSAGE));
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.forgetOpen();
    this.intended = null;
    this.dropTransport();
    for (const job of [...this.jobs]) this.fail(job, new EngineError("internal", CLOSED_MESSAGE));
  }

  /** 끝난 요청을 정리한다. 이미 정리됐으면 false */
  private finish(job: Job): boolean {
    if (!this.jobs.delete(job)) return false;
    this.inflight.delete(job.id);
    job.done?.();
    return true;
  }

  private fail(job: Job, e: unknown): void {
    if (!this.finish(job)) return;
    if (job.open && job.epoch === this.epoch) this.clearBelief();
    job.reject(e);
  }

  private succeed(job: Job, res: EngineResponse | null): void {
    if (!this.finish(job)) return;
    const current = job.epoch === this.epoch && !this.disposed;
    if (job.open && current) this.rememberOpen(job.open.sourceId, job.open.password);
    if (job.source && current) this.memory.add(job.source.sourceId, job.source.password, job.source.dropMark);
    if (job.kind === "close") this.clearBelief();
    job.resolve(res);
  }

  /**
   * 워커를 끝낸다. 늦은 응답은 전역 고유 id·inflight 에서 빼기·handleMessage 의 세대 확인이 각각 혼자서도 막고,
   * ensureTransport 도 새 워커마다 세대를 올리므로 여기서 세대를 넘기는 것은 겹 방어다(늦은 죽음 알림도 함께 버린다).
   */
  private dropTransport(): void {
    const t = this.transport;
    this.transport = null;
    this.reopening = null;
    if (t) {
      this.gen++;
      try {
        t.terminate();
      } catch {
        // 이미 죽은 워커
      }
    }
  }

  /** 워커가 없으면 새로 띄우고 세대 번호를 돌려준다 */
  private ensureTransport(): number {
    if (this.transport === null) {
      const gen = ++this.gen;
      const t = this.makeTransport();
      t.onMessage((res) => this.handleMessage(gen, res));
      t.onCrash(() => this.handleCrash(gen));
      this.transport = t;
      this.needsReopen = !this.memory.isEmpty();
      this.unread.clear(); // 새 워커는 원본 전부를 처음부터 다시 연다
      if (this.spawned) for (const cb of [...this.respawnListeners]) cb();
      this.spawned = true;
    }
    return this.gen;
  }

  /** 지금까지 cancelBuilds 를 부른 횟수(build 다시 보내기 전에 견준다) */
  buildCancelMark(): number {
    return this.cancelMark;
  }

  /** 워커가 다시 뜰 때(죽음·만들기 취소 뒤 다음 요청에서) 부른다. 새 워커는 원본마다 만든 것(찍힌 글자 집합 등)이 없다. 돌려준 함수로 푼다 */
  onRespawn(listener: () => void): () => void {
    this.respawnListeners.add(listener);
    return () => void this.respawnListeners.delete(listener);
  }

  /** 문서 요청 줄에서 이 요청이 칸을 내놓을 때까지 기다린다(실패해도 줄은 계속 흐른다). build·normalize 는 보낼 때 내놓는다 */
  private runDocJob(job: Job): Promise<void> {
    return new Promise<void>((release) => {
      job.slot = true;
      job.done = () => {
        job.slot = false;
        release();
      };
      if (!this.jobs.has(job)) return job.done(); // 줄을 기다리는 동안 이미 끝났다(dispose·취소한 build)
      job.atTurn?.();
      if ((job.kind === "close" || job.kind === "drop-source" || job.kind === "font-forget") && this.transport === null) {
        this.succeed(job, null); // 워커가 없으면 닫거나 버릴 원본도, 잊을 글꼴도 없다
        return;
      }
      void this.drive(job);
    });
  }

  private async drive(job: Job): Promise<void> {
    if (!this.jobs.has(job)) return; // 이미 끝났다(취소한 build 가 앞선 문서 요청을 기다리던 중이었다)
    if (this.disposed) return this.fail(job, new EngineError("internal", CLOSED_MESSAGE));
    if (job.kind === "drop-source" && (this.transport === null || this.needsReopen)) {
      return this.succeed(job, null); // 새 워커에는 그 원본이 없고, 기억에서는 이미 뺐다
    }
    const gen = this.ensureTransport();
    job.gen = gen;
    try {
      if (!job.internal && (SOURCE_JOBS.has(job.kind) || job.kind === "add-source")) {
        job.waiting = true;
        // 줄의 자기 칸에 있으면 그 안에서 바로 다시 열고, 칸을 내놓은 뒤(죽은 워커 대신 다시 보내는 build)면 줄에 재열기를 세운다
        await (job.slot === true ? this.reopenNow(gen) : this.reopenIfNeeded());
        job.waiting = false;
        if (job.gen !== gen || this.disposed || !this.jobs.has(job)) return; // 그 사이 워커가 죽거나 끝나 다른 세대로 넘어갔다
        if (job.abandoned === true) return this.fail(job, new EngineError("cancelled", CANCELLED_MESSAGE));
        const missing = job.needs ? this.firstUnread(job.needs) : undefined;
        if (missing !== undefined) return this.fail(job, sourceUnreadable(missing));
      }
      const draft = await job.prepare(job.sent === true);
      // 준비하는 동안 요청이 이미 끝났거나(재열기가 죽음으로 거절됨) 다른 세대로 넘어갔으면 보내지 않는다
      if (job.gen !== gen || this.disposed || !this.jobs.has(job)) return;
      if (job.abandoned === true) return this.fail(job, new EngineError("cancelled", CANCELLED_MESSAGE));
      if (draft === null) return this.succeed(job, null);
      this.post(job, draft);
    } catch (e) {
      // 세대 확인이 먼저다: 다른 세대로 넘어갔으면 새 drive 가 waiting 을 쥐고 있다(덮어쓰면 abandon·죽음 탓 판정이 어긋난다)
      if (job.gen !== gen) return;
      job.waiting = false;
      // 그만두기로 한 요청은 재열기의 실패 대신 cancelled 로 끝낸다(부른 쪽이 기다리는 답)
      this.fail(job, job.abandoned === true ? new EngineError("cancelled", CANCELLED_MESSAGE) : toEngineError(e));
    }
  }

  private post(job: Job, draft: Draft): void {
    const id = this.nextId++;
    job.id = id;
    this.inflight.set(id, job);
    try {
      if (this.transport === null) throw new EngineError("internal", STOPPED_MESSAGE);
      job.sent = true;
      this.transport.post(draft.make(id), draft.transfer);
      if (PASS_ON_POST.has(job.kind)) job.done?.(); // 워커에 닿았다 — 뒤의 문서 요청에 줄을 넘긴다
    } catch (e) {
      this.fail(job, toEngineError(e));
    }
  }

  /** 다시 열 것이 있는가: 새 워커라 원본 전부(needsReopen), 또는 앞서 읽지 못해 이 워커에 없는 끼워 넣은 원본 */
  private reopenPending(): boolean {
    return !this.memory.isEmpty() && (this.needsReopen || this.unreadEntries().length > 0);
  }

  /** 다시 읽지 못해 지금 워커에 없는(기억에는 남은) 끼워 넣은 원본들, 기억 차례대로 */
  private unreadEntries(): RememberedSource[] {
    return this.memory.entries().filter((e) => this.unread.has(e));
  }

  /** ids 가운데 다시 읽지 못해 지금 워커에 없는 원본(기억 차례로 첫째)의 번호. 없으면 undefined */
  private firstUnread(ids: readonly string[]): string | undefined {
    return this.unreadEntries().find((e) => ids.includes(e.sourceId))?.sourceId;
  }

  /** 칸을 내놓은 뒤 다시 보내는 build·normalize 용: 다시 열기를 문서 요청 줄에 한 번만 세운다(동시에 기다리는 요청들이 나눠 기다린다) */
  private reopenIfNeeded(): Promise<void> {
    if (!this.reopenPending()) return Promise.resolve();
    if (this.reopening === null) {
      const gen = this.gen;
      const intent = this.intentSeq;
      const p = this.docTail.then(() => this.runReopen(gen, intent));
      this.docTail = p.then(noop, noop);
      this.reopening = p;
      const clear = () => {
        if (this.reopening === p) this.reopening = null;
      };
      p.then(clear, clear);
    }
    return this.reopening;
  }

  /** 줄의 자기 칸 안에 있는 요청(add-source, 보내기 전의 build·normalize)용: 줄에 서지 않고 바로 다시 연다 */
  private reopenNow(gen: number): Promise<void> {
    if (!this.reopenPending()) return Promise.resolve();
    return this.runReopen(gen, this.intentSeq);
  }

  /**
   * 세대 gen 의 워커에 원본을 차례로 다시 연다. 새 워커면 기억 전부(바탕은 open, 나머지는 add-source), 아니면 앞서 읽지 못한
   * 끼워 넣은 원본만 다시 읽어 본다. 문서 요청 줄의 한 칸 안에서 돈다. intent: 재열기를 세울 때의 열기 의도 번호(intentSeq).
   * 그 워커가 이미 끝났으면(죽음·취소) 하지 않는다 — 기다리던 요청은 새 워커에서 다시 부른다.
   */
  private async runReopen(gen: number, intent: number): Promise<void> {
    const full = this.needsReopen;
    if (full) this.unread.clear(); // 바탕 open 이 워커를 비우므로 앞서 읽지 못한 것도 이 차례에서 다시 본다
    const entries = full ? [...this.memory.entries()] : this.unreadEntries();
    for (let i = 0; i < entries.length; i++) {
      // 헛일 막기: 끝난 워커에 이어 보내지 않는다(새 워커의 재열기가 줄 뒤에서 open 부터 다시 하므로 결과는 같다)
      if (gen !== this.gen || this.transport === null) throw new EngineError("internal", STOPPED_MESSAGE);
      if (full && !this.needsReopen) return; // 앞선 열기·닫기가 문서를 이미 정했다
      const entry = entries[i]!;
      const isBase = full && i === 0;
      if (!this.stillRemembered(entry, isBase)) {
        if (isBase) return; // 기억이 바뀌었다(닫힘) — 다시 열 것이 없다
        continue; // 그 사이 버린 원본
      }
      const loaded = await this.runInternal(entry, isBase ? "open" : "add-source", intent, gen);
      if (loaded) this.unread.delete(entry);
    }
    if (full && gen === this.gen) this.needsReopen = false;
  }

  private stillRemembered(entry: RememberedSource, isBase: boolean): boolean {
    return isBase ? this.memory.base() === entry : this.memory.has(entry);
  }

  /** 재열기 요청 하나를 보내고 끝날 때까지 기다린다. 워커가 그 원본을 쥐게 됐으면 true(보낼 것이 없었으면 false) */
  private runInternal(entry: RememberedSource, kind: "open" | "add-source", intent: number, gen: number): Promise<boolean> {
    return new Promise<boolean>((resolve, reject) => {
      const job: Job = {
        kind,
        internal: true,
        crashes: 0,
        gen: 0,
        id: 0,
        epoch: this.epoch,
        waiting: false,
        prepare: () => this.prepareReopen(entry, kind, intent, gen),
        resolve: (res) => resolve(res !== null),
        reject,
      };
      this.jobs.add(job);
      void this.drive(job);
    });
  }

  private async prepareReopen(entry: RememberedSource, kind: "open" | "add-source", intent: number, gen: number): Promise<Draft | null> {
    const isBase = kind === "open";
    let bytes: ArrayBuffer | null;
    try {
      bytes = await this.reload(entry.sourceId);
    } catch {
      // 읽는 동안 그 워커가 끝났으면(죽음·취소) "이 워커에 없음" 표시를 남기지 않는다 — unread 는 지금 워커의 것이라,
      // 새 워커가 이미 그 원본을 다시 열었는데 다음 요청이 또 끼워 넣어 거절당한다(무작위 시험 시드 101374·111019).
      // 이 요청은 이미 STOPPED 로 끝났고 drive 가 세대를 보고 보내지 않는다.
      if (gen !== this.gen) return null;
      return this.markUnreadable(entry, isBase);
    }
    if (bytes === null) return this.markReleased(entry, isBase, intent);
    // reload 를 기다리는 동안 문서가 닫히거나 바뀌었거나 그 원본을 버렸으면 되살리지 않는다
    if (!this.stillRemembered(entry, isBase)) {
      if (isBase) throw new EngineError("internal", CHANGED_MESSAGE);
      return null;
    }
    const { sourceId, password } = entry;
    const make = (id: number): EngineRequest =>
      isBase ? { id, type: "open", sourceId, bytes, password } : { id, type: "add-source", sourceId, bytes, password };
    return { make, transfer: [bytes] };
  }

  /**
   * 화면이 쥔 원본을 읽지 못했다(파일을 옮기거나 바꿈). 기억은 그대로 둔다. 바탕이면 재열기를 멈춰 기다리던 요청을
   * source-unreadable 로 끝내고(다음 요청이 바탕부터 다시 읽는다), 끼워 넣은 원본이면 이 워커에 없다고 적고 계속한다.
   */
  private markUnreadable(entry: RememberedSource, isBase: boolean): null {
    if (!this.stillRemembered(entry, isBase)) {
      if (isBase) throw new EngineError("internal", CHANGED_MESSAGE);
      return null;
    }
    if (isBase) throw sourceUnreadable(entry.sourceId);
    this.unread.add(entry);
    return null;
  }

  /** 화면이 그 원본을 더는 들고 있지 않다(null). 끼워 넣은 원본이면 그것만 빼고 계속하고(가리키는 build 는 워커가 거절), 바탕이면 열린 문서 없음 */
  private markReleased(entry: RememberedSource, isBase: boolean, intent: number): null {
    if (!isBase) {
      this.memory.remove(entry);
      this.unread.delete(entry);
      return null;
    }
    // 이후 build 는 워커까지 가지 않고 바로 거절된다
    if (this.memory.base() === entry) this.clearBelief();
    // 재열기를 세운 뒤 같은 번호로 다시 연 열기가 있으면 그 의도는 지우지 않는다(검토 Minor 1)
    if (this.intended === entry.sourceId && this.intentSeq === intent) this.intended = null;
    throw new EngineError("internal", RELEASED_MESSAGE);
  }

  private handleMessage(gen: number, res: EngineResponse): void {
    if (gen !== this.gen) return; // 죽었거나 끝낸 워커의 늦은 응답
    const job = this.inflight.get(res.id);
    if (job === undefined) return; // 짝이 없는 응답
    if (!res.ok) this.fail(job, responseError(res.error));
    else if (res.type !== job.kind) this.fail(job, new EngineError("internal", "응답 종류가 요청과 다릅니다"));
    else if (!redactReportsOk(res)) this.fail(job, new EngineError("internal", "가리기 보고가 올바르지 않습니다")); // 워커 경계 거르기(5단계 B2 과제 2)
    else if (!paragraphReplyOk(res)) this.fail(job, new EngineError("internal", "문단 응답이 올바르지 않습니다")); // 워커 경계 거르기(5단계 D 과제 10 — 개정 2 F14)
    else this.succeed(job, res);
  }

  /**
   * 죽음의 탓은 한 요청에만 센다. 워커는 요청을 하나씩 처리하므로 가장 먼저 보낸 요청이 범인이고,
   * 뒤에 줄 선 요청은 세지 않고 새 워커에서 다시 보낸다. 재열기 도중 죽으면 그 재열기를 기다리던 요청(build·normalize·add-source)의 탓이다.
   */
  private handleCrash(gen: number): void {
    if (gen !== this.gen || this.disposed || this.transport === null) return;
    this.dropTransport();
    const affected = [...this.jobs].filter((j) => j.gen === gen);
    const reopenJob = affected.find((j) => j.internal);
    const posted = affected.filter((j) => !j.internal && this.inflight.has(j.id));
    const first = posted.reduce<Job | undefined>((a, j) => (a === undefined || j.id < a.id ? j : a), undefined);
    let culprits: Job[];
    if (reopenJob) culprits = affected.filter((j) => j.waiting);
    else culprits = first ? [first] : affected;
    for (const job of affected) {
      this.inflight.delete(job.id);
      if (job.internal) {
        this.fail(job, new EngineError("internal", STOPPED_MESSAGE));
        continue;
      }
      if (culprits.includes(job)) job.crashes++;
      if (job.crashes >= MAX_CRASHES_PER_REQUEST) {
        this.fail(job, new EngineError("internal", "엔진이 반복해서 중단되어 요청을 처리하지 못했습니다"));
      } else {
        job.waiting = false;
        void this.drive(job); // 새 워커를 띄워 다시
      }
    }
  }
}
