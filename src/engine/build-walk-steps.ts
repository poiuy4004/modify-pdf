// 자원 정리의 단계 걷기(build-resource-walk.ts 가 스트림마다 부른다): 단계 목록(build-content-steps.ts)을 차례로 보며 q/Q 로 글꼴을
// 되돌리고, 보인 Type3 글리프를 따라가고, 이름을 사슬 전부에 적은 뒤(build-name-use.ts use) 찾은 값마다 그리는 것(양식·무늬·소프트 마스크
// 그룹)을 따라 들어간다. 글꼴과 그래픽 상태의 /Font 는 사슬에서 처음 찾은 것이 뷰어가 쓰는 것이다(어느 뷰어든 자기 자원부터 찾는다).
// 가려진 것(사슬 뒤에서 찾은 값)도 남기는 값이라 따라 읽는다 — Type3 글꼴이면 모든 글리프를(그 아래 자원도 읽은 것으로 두어야 버리기
// 뒤 확인이 거짓으로 실패하지 않는다).
import { PDFArray, PDFDict, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { isType3 } from "./build-resource-graph.ts";
import type { ResourceCategory } from "./build-resource-graph.ts";
import type { ChainPool, ResourceChain } from "./build-resource-chain.ts";
import type { StepList, WalkStep } from "./build-content-steps.ts";
import type { NameUseRecorder } from "./build-name-use.ts";
import { shownGlyphs } from "./build-type3.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";

/** 걷기에 필요한 것: 이름 기록, 사슬 만들기, 그리는 스트림 따라 들어가기, 시간 확인 */
export interface WalkHost {
  readonly ctx: PDFContext;
  readonly names: NameUseRecorder;
  readonly chains: ChainPool;
  follow(s: PDFStream, caller: ResourceChain | undefined, depth: number, font: PDFDict | undefined): void;
  checkTime(): void;
}

/** 한 스트림을 걷는 자리: 이름 찾기 사슬, 깊이, 글자 상태(지금 Type3 글꼴과 q/Q 저장 더미) */
interface Place {
  readonly host: WalkHost;
  readonly chain: ResourceChain | undefined;
  readonly depth: number;
  current: PDFDict | undefined;
  readonly saved: (PDFDict | undefined)[];
}

/** 담아 둔 단계 목록을 걸을 때 시간 한도를 확인하는 간격(단계 수) */
const TIME_CHECK_STEPS = 4096;

/** 단계 목록을 걷는다. 끝까지 읽지 못한 목록이면 읽은 데까지 걸은 뒤 그 예외를 던진다(부른 쪽이 읽지 못함으로 본다) */
export function walkSteps(host: WalkHost, list: StepList, chain: ResourceChain | undefined, depth: number, font: PDFDict | undefined): void {
  host.names.enter(chain);
  const at: Place = { host, chain, depth, current: font, saved: [] };
  list.steps.forEach((step, i) => {
    if (i % TIME_CHECK_STEPS === TIME_CHECK_STEPS - 1) host.checkTime();
    walkStep(step, at);
  });
  if (list.error !== undefined) throw list.error;
}

function walkStep(step: WalkStep, at: Place): void {
  if (step.kind === "save") at.saved.push(at.current);
  else if (step.kind === "restore") {
    if (at.saved.length > 0) at.current = at.saved.pop();
  } else if (step.kind === "show") {
    if (at.current !== undefined) glyphs(at.current, step.codes(), at);
  } else {
    const found = step.name === undefined ? [] : at.host.names.use(at.chain, step.cat, step.name);
    if (step.cat === "Font") at.current = isType3(found[0]) ? found[0] : undefined;
    found.forEach((value, i) => drawn(step.cat, value, at, i === 0));
  }
}

/** Type3 글꼴 font 로 codes 를 보일 때 그리는 글리프들을 따라 읽는다(codes 가 null 이면 모든 글리프). 글꼴 /Resources 를 사슬에 얹는다 */
function glyphs(font: PDFDict, codes: Uint8Array | null, at: Place): void {
  const pick = shownGlyphs(at.host.ctx, font, codes);
  const chain = at.host.chains.push(at.chain, pick.resources);
  for (const glyph of pick.streams) at.host.follow(glyph, chain, at.depth + 1, font);
}

/** 이름으로 찾은 값 하나(first: 사슬에서 처음 찾은 것 — 뷰어가 쓰는 것) */
function drawn(cat: ResourceCategory, value: PDFObject, at: Place, first: boolean): void {
  const ctx = at.host.ctx;
  if (cat === "Font") {
    if (!first && isType3(value)) glyphs(value, null, at);
    return;
  }
  for (const s of drawnStreams(ctx, cat, value)) at.host.follow(s, at.chain, at.depth + 1, at.current);
  // 그래픽 상태의 /Font [글꼴 크기] 도 글꼴을 고른다(ISO 32000-1 표 58 — 과제 6 재검토 Minor 3)
  const stateFont = cat === "ExtGState" && value instanceof PDFDict ? lookupAs(ctx, value.get(N("Font")), PDFArray) : undefined;
  if (stateFont === undefined) return;
  const font = ctx.lookup(stateFont.get(0));
  if (first) at.current = isType3(font) ? font : undefined;
  else if (isType3(font)) glyphs(font, null, at);
}

/** 그 범주의 자원이 그릴 때 따라 들어갈 스트림: 양식 XObject, tiling 무늬, 소프트 마스크 그룹(Type3 글리프는 글자 보이기에서) */
function drawnStreams(ctx: PDFContext, cat: ResourceCategory, target: PDFObject | undefined): PDFStream[] {
  if (cat === "XObject") return target instanceof PDFStream && hasName(target.dict, "Subtype", "Form") ? [target] : [];
  if (cat === "Pattern") return target instanceof PDFStream ? [target] : [];
  if (cat !== "ExtGState" || !(target instanceof PDFDict)) return [];
  const group = ctx.lookup(lookupAs(ctx, target.get(N("SMask")), PDFDict)?.get(N("G")));
  return group instanceof PDFStream ? [group] : [];
}
