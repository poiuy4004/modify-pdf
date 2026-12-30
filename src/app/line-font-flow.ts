// 글꼴 고르는 흐름(4단계 C 과제 10 — 계획 D19·D16·D21·D22·D23, 스펙 5.2·7.1): 미리 판정이 glyph-missing 이고 needs 가 있으면 입력 칸(과제 11·12)이 부른다.
//  ① 이 조각(들)의 세션 기억 → 곧바로 그 선택  ② 보유 글꼴 후보(이름) 받기·판정 → 통과하면 imported  ③ 아니면 ask(단추 셋 — 이 PC 의 글꼴·파일 올리기·대체)
//  fromLocal·fromFile: 사용자 글꼴 → 살피기·판정 → imported / same-name / fallback(line-font-user.ts). fallback: 대체 글꼴. 고른 것은 조각마다 기억한다.
//  replacePolicy: [모두 바꾸기]의 둘째 걸음(과제 9) — ① ② 만, 켜졌을 때만 대체. 사용자에게 묻지 않는다(D23).
// 취소(signal): 판정·받기를 멈추고 ask 로 돌아간다(입력 칸이 닫혔으면 화면이 상태를 버린다). 엔진·판정 워커 오류는 failed + 다시 시도(같은 일을 다시).
// 대체 글꼴(보유 글꼴)의 바이트: fallback(needs) 는 동기라 받지 않는다 — 부르는 쪽(입력 칸)이 FontProgress 로 fonts.ensure(열쇠) 를 끝낸 뒤 끝내기를 부른다
// (엔진 다시 등록이 바이트를 창고에서 읽는다 — FontBytesSource). 정책은 스스로 받는다.
import { parseGlyphFontKey, type GlyphFontKey, type LineFontChoice } from "../core/glyph-font-key.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import { FONT_FILE_MAX_BYTES } from "../core/glyph-font-limits.ts";
import { lineEditablePage } from "../core/line-edits.ts";
import type { GlyphNeed } from "../core/line-info.ts";
import type { FontKey } from "../core/objects.ts";
import type { EngineClient } from "../engine/client.ts";
import type { FaceInfo } from "../judge/font-inspect.ts";
import type { PdfAssets } from "../judge/pdf-glyph-table.ts";
import type { FontStore } from "./font-store.ts";
import type { GlyphFontStore } from "./glyph-font-store.ts";
import type { JudgeClient } from "./judge-client.ts";
import { namesOf, remember, remembered } from "./line-font-decide.ts";
import { ONE_UNIT, slotLoc, type JudgingUnit, type Run, type SampleLoc } from "./line-font-judge.ts";
import type { LineFontMemory } from "./line-font-memory.ts";
import { admitChoice } from "./line-font-fit.ts";
import { fallbackChoice, OwnedFetchError, tryOwned } from "./line-font-owned.ts";
import { FONT_FLOW_TEXT, FONT_REFUSAL_TEXT } from "./line-font-text.ts";
import { untilPicked } from "./until-aborted.ts";
import { fromBytes } from "./line-font-user.ts";
import type { LocalFace, LocalFontsResult } from "./local-fonts.ts";
import type { ReplaceFontPolicy } from "./replace-font-policy.ts";
import { createReplacePolicy } from "./line-font-policy.ts";

export type FontChoiceState =
  | { readonly step: "idle" }
  /** 보유 글꼴 받기 — [다른 글꼴로 넣기]의 대체 받기만(판정 일의 받기는 judging 의 fetch) */
  | { readonly step: "loading-owned"; readonly key: FontKey }
  /**
   * 판정 진행. at/done/total: 판정 하나 안의 단계(1~3), unit: 바깥 차례(보유 후보 × 조각 — 과제 11 수정 1 I1). 판정이 후보·조각마다 단계 1 부터 다시
   * 알려도 화면은 unit 으로 전체 기준 값을 센다. fetch: 보유 후보 판정이면 그 글꼴 받기(과제 13 수정 1 — 받기는 판정 일의 걸음, 한 막대·한 알림).
   * received < total 이면 받는 중(at 1·done 0), 같으면 받음(이미 있던 글꼴도 — 그 칸의 받기 몫을 곧바로 채운다)
   */
  | { readonly step: "judging"; readonly at: 1 | 2 | 3; readonly done: number; readonly total: number; readonly name: string; readonly unit: JudgingUnit; readonly fetch?: OwnedFetch }
  | { readonly step: "ask"; readonly fallback: { readonly key: GlyphFontKey; readonly name: string }; readonly localAvailable: boolean; readonly note?: string }
  | { readonly step: "pick-local"; readonly faces: readonly LocalFace[]; readonly pick: (face: LocalFace) => void }
  | { readonly step: "pick-face"; readonly faces: readonly FaceInfo[]; readonly pick: (index: number) => void }
  | { readonly step: "chosen"; readonly choice: LineFontChoice }
  | { readonly step: "failed"; readonly text: string; readonly retry: () => void };
type OnState = (s: FontChoiceState) => void;
export type { JudgingUnit };
/** 판정 일 안의 보유 글꼴 받기: 받은 바이트 / 글꼴 파일 크기(FONT_FILES 의 bytes) */
export interface OwnedFetch { readonly key: FontKey; readonly received: number; readonly total: number }


export interface LineFontFlowDeps {
  readonly engine: Pick<EngineClient, "lineFontSample">;
  /** 판정 워커 클라이언트(처음 부를 때 만든다) */
  readonly judge: () => JudgeClient;
  /**
   * [모두 바꾸기] 정책이 쓰는 판정 클라이언트 — 줄 고르기와 같은 워커를 다른 소유자로 줄 서서 쓴다(최종 수정 2: 겹쳐도 한쪽이 다른 쪽을 끊어
   * 오류로 끝나지 않게). 없으면 judge
   */
  readonly replaceJudge?: () => JudgeClient;
  readonly owned: Pick<FontStore, "bytes" | "ensure" | "state" | "subscribe">;
  readonly userFonts: GlyphFontStore;
  readonly memory: LineFontMemory;
  /** permission: 이 PC 글꼴 권한 상태(있으면 — 거절로 뺀 [이 PC] 를 granted 가 되면 다음 시작 때 되돌린다, 과제 11 수정 2) */
  readonly local: { available(): boolean; find(baseName: string): Promise<LocalFontsResult>; permission?(): Promise<string> };
  readonly present: () => DocState | undefined;
  /** 원본 바이트와 암호(판정 워커의 PDF.js 가 연다 — D3′). 화면이 놓았으면 null */
  readonly pdf: (sourceId: string) => Promise<{ readonly bytes: Uint8Array; readonly password?: string } | null>;
  /** PDF.js cMap·표준 글꼴 자료의 절대 주소(워커 안에서 풀린다) */
  readonly assets: PdfAssets;
}

export interface LineFontFlow {
  start(page: PageId, needs: readonly GlyphNeed[], onState: OnState, signal: AbortSignal): Promise<LineFontChoice | null>;
  /** 반드시 사용자 활성화(단추 처리기) 안에서 곧바로 부른다 — queryLocalFonts 를 첫 await 앞에서 부른다 */
  fromLocal(needs: readonly GlyphNeed[], onState: OnState, signal: AbortSignal): Promise<LineFontChoice | null>;
  fromFile(file: File, needs: readonly GlyphNeed[], onState: OnState, signal: AbortSignal): Promise<LineFontChoice | null>;
  fallback(needs: readonly GlyphNeed[]): LineFontChoice;
  /**
   * chosen 을 내기 직전의 등록소 상한 미리 셈(5단계 A 과제 8 — D24): 지금 문서가 가리키는 글꼴 ∪ 새 글꼴이 상한 안이면 chosen, 넘으면 failed
   * (다시 시도 = retry). 흐름의 일들은 스스로 부르고, [다른 글꼴로 넣기](fallback 은 동기)는 부르는 쪽이 부른다
   */
  admit(choice: LineFontChoice, retry: () => void): FontChoiceState;
  /** 묻기 상태(단추 셋) — 화면의 [글꼴 바꾸기]도 이것으로. 이 PC 의 글꼴이 거절·API 없음이 된 뒤에는 그 단추를 빼 둔다(과제 11 수정 1 Minor 3) */
  ask(needs: readonly GlyphNeed[]): FontChoiceState;
  replacePolicy(allowFallback: boolean): ReplaceFontPolicy;
  /** 고르고 아직 이력에 넣지 않은 사용자 글꼴(놓기의 extraKeep). 새로 고르면 바뀐다 */
  pending(): ReadonlySet<GlyphFontKey>;
  /** 입력 칸이 닫혔다(끝내기·취소): 붙잡은 글꼴을 놓는다 — 이력이 가리키면 남는다 */
  clearPending(): void;
  onPendingChange(listener: () => void): () => void;
}

/** 흐름의 속 상태(메서드가 함께 본다) */
export interface FlowCore {
  readonly deps: LineFontFlowDeps;
  loc: SampleLoc | null;
  pending: ReadonlySet<GlyphFontKey>;
  readonly listeners: Set<() => void>;
  /** 이 PC 의 글꼴이 거절·API 없음으로 끝났다(그 뒤 묻기에서 단추를 뺀다 — 찾지 못함은 다시 찾을 수 있어 빼지 않는다) */
  localRefused: boolean;
}

function hold(core: FlowCore, key: GlyphFontKey | null): void {
  core.pending = new Set(key === null ? [] : [key]);
  for (const l of [...core.listeners]) l();
}

/** 판정 입력을 모을 쪽: start 가 정한 편집하는 쪽(같은 원본일 때), 아니면 조각의 원본 앞 쪽 */
function locFor(core: FlowCore, needs: readonly GlyphNeed[]): SampleLoc | null {
  const fromSlot = slotLoc(core.deps.present(), needs);
  return core.loc !== null && (fromSlot === null || fromSlot.sourceId === core.loc.sourceId) ? core.loc : fromSlot;
}

const run = (core: FlowCore, needs: readonly GlyphNeed[], onState: OnState, signal: AbortSignal): Run =>
  ({ deps: core.deps, loc: locFor(core, needs), signal, onState, hold: (k) => hold(core, k) });

function askState(core: FlowCore, needs: readonly GlyphNeed[], note?: string, localAvailable = core.deps.local.available() && !core.localRefused): FontChoiceState {
  const fb = fallbackChoice(needs);
  return { step: "ask", fallback: { key: fb.key, name: fb.name }, localAvailable, ...(note === undefined ? {} : { note }) };
}

const isAbort = (e: unknown, signal: AbortSignal): boolean =>
  signal.aborted || (e instanceof DOMException && e.name === "AbortError") || (e instanceof Error && (e as { code?: unknown }).code === "cancelled");

/** 고른 것을 등록소 상한으로 거른 뒤 알린다(D24 — 넘으면 failed, 다시 시도는 묻기로). 받았으면 그 선택, 아니면 null */
function settle(core: FlowCore, onState: OnState, needs: readonly GlyphNeed[], c: LineFontChoice): LineFontChoice | null {
  const s = admitChoice(core.deps.present(), core.deps.userFonts, c, () => onState(askState(core, needs)));
  onState(s);
  return s.step === "chosen" ? c : null;
}

/** 일 하나를 지킨다: 고르면 chosen(상한을 넘으면 failed — D24), 끊기면 ask, 오류면 failed(다시 시도 = again). askOnNull: 고르지 못했을 때 ask 를 낼지 */
async function guarded(core: FlowCore, r: Run, needs: readonly GlyphNeed[], op: () => Promise<LineFontChoice | null>, again: () => void, askOnNull: boolean): Promise<LineFontChoice | null> {
  try {
    const c = await op();
    if (c !== null && !r.signal.aborted) return settle(core, r.onState, needs, c);
    if (askOnNull || r.signal.aborted) r.onState(askState(core, needs));
    return null;
  } catch (e) {
    const text = e instanceof OwnedFetchError ? FONT_FLOW_TEXT.ownedFailed : FONT_FLOW_TEXT.failed;
    r.onState(isAbort(e, r.signal) ? askState(core, needs) : { step: "failed", text, retry: again });
    return null;
  }
}

function locOf(state: DocState | undefined, page: PageId): SampleLoc | null {
  const p = state === undefined ? null : lineEditablePage(state, page);
  const total = p === null ? undefined : state?.sources[p.source]?.pageCount;
  return p === null || total === undefined ? null : { sourceId: p.source, index: p.sourceIndex, total };
}

/** 거절로 뺀 [이 PC] 를 권한이 granted 로 바뀌었으면 되돌린다(다시 불러오지 않아도 — 과제 11 수정 2 Minor). 묻지 못하면 그대로 */
function recheckLocal(core: FlowCore): Promise<void> | null {
  const ask = core.deps.local.permission;
  if (!core.localRefused || ask === undefined) return null;
  return ask.call(core.deps.local).then((s) => void (s === "granted" && (core.localRefused = false)), () => undefined);
}

function start(core: FlowCore, page: PageId, needs: readonly GlyphNeed[], onState: OnState, signal: AbortSignal): Promise<LineFontChoice | null> {
  core.loc = locOf(core.deps.present(), page);
  const r = run(core, needs, onState, signal);
  const recheck = recheckLocal(core);
  const mem = remembered(needs, core.deps.memory, namesOf(core.deps.userFonts));
  if (mem !== null) {
    if (parseGlyphFontKey(mem.key)?.kind === "user") hold(core, mem.key); // 입력 칸이 열린 동안 놓이지 않게(창고에 있어야 끝내기가 등록한다)
    const got = settle(core, onState, needs, mem);
    return (recheck ?? Promise.resolve()).then(() => got);
  }
  const op = async () => {
    await recheck;
    const c = await tryOwned(r, needs);
    if (c !== null) remember(core.deps.memory, needs, c);
    return c;
  };
  return guarded(core, r, needs, op, () => void start(core, page, needs, onState, signal), true);
}

function fromFile(core: FlowCore, file: File, needs: readonly GlyphNeed[], onState: OnState, signal: AbortSignal): Promise<LineFontChoice | null> {
  const r = run(core, needs, onState, signal);
  const back = () => onState(askState(core, needs));
  const op = async () => {
    if (file.size > FONT_FILE_MAX_BYTES) {
      onState({ step: "failed", text: FONT_REFUSAL_TEXT["too-large"], retry: back });
      return null;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    return signal.aborted ? null : fromBytes(r, needs, bytes, null, back);
  };
  return guarded(core, r, needs, op, () => void fromFile(core, file, needs, onState, signal), false);
}

/** 여럿이면 사용자가 고른다(끊기면 null) */
function pickLocal(r: Run, faces: readonly LocalFace[]): Promise<LocalFace | null> {
  if (faces.length === 1) return Promise.resolve(faces[0]!);
  return untilPicked(r.signal, (resolve) => r.onState({ step: "pick-local", faces, pick: resolve }));
}

function fromLocal(core: FlowCore, needs: readonly GlyphNeed[], onState: OnState, signal: AbortSignal): Promise<LineFontChoice | null> {
  const found = core.deps.local.find(needs[0]?.slot.baseName ?? ""); // 활성화가 살아 있을 때 곧바로(첫 await 앞)
  const r = run(core, needs, onState, signal);
  const back = () => onState(askState(core, needs));
  const op = async (): Promise<LineFontChoice | null> => {
    onState({ step: "judging", at: 1, done: 0, total: 0, name: FONT_FLOW_TEXT.localName, unit: ONE_UNIT });
    const res = await found;
    if (res.kind !== "found") {
      if (res.kind !== "none") core.localRefused = true;
      const note = res.kind === "none" ? FONT_FLOW_TEXT.localNone : res.kind === "denied" ? FONT_FLOW_TEXT.localDenied : FONT_FLOW_TEXT.localUnsupported;
      onState(askState(core, needs, note));
      return null;
    }
    const face = await pickLocal(r, res.fonts);
    if (face === null) return null;
    const bytes = await face.read();
    if (bytes === null) {
      onState({ step: "failed", text: FONT_REFUSAL_TEXT["too-large"], retry: back });
      return null;
    }
    return signal.aborted ? null : fromBytes(r, needs, bytes, face.postscriptName, back);
  };
  return guarded(core, r, needs, op, () => void fromLocal(core, needs, onState, signal), false);
}

export function createLineFontFlow(deps: LineFontFlowDeps): LineFontFlow {
  const core: FlowCore = { deps, loc: null, pending: new Set(), listeners: new Set(), localRefused: false };
  return {
    start: (page, needs, onState, signal) => start(core, page, needs, onState, signal),
    fromLocal: (needs, onState, signal) => fromLocal(core, needs, onState, signal),
    fromFile: (file, needs, onState, signal) => fromFile(core, file, needs, onState, signal),
    fallback(needs) {
      const c = fallbackChoice(needs);
      remember(deps.memory, needs, c);
      return c;
    },
    ask: (needs) => askState(core, needs),
    admit: (choice, retry) => admitChoice(deps.present(), deps.userFonts, choice, retry),
    replacePolicy: (allowFallback) => createReplacePolicy(core, allowFallback),
    pending: () => core.pending,
    clearPending: () => hold(core, null),
    onPendingChange(listener) {
      core.listeners.add(listener);
      return () => void core.listeners.delete(listener);
    },
  };
}
