// 자원 정리(build-resources.ts)가 "결과 쪽이 실제로 쓰는 자원 이름"을 모으는 곳.
// 쪽 내용 스트림과 그 쪽이 그리는 것 — 양식 XObject, Type3 글꼴의 글리프(보인 글자 코드의 글리프만 — build-type3.ts), 무늬(tiling
// pattern), 그래픽 상태의 소프트 마스크 그룹, 쪽 주석의 모양 스트림(/AP 의 N·D·R, 상태별 사전 포함) — 을 읽어(build-content-steps.ts)
// `Do`(XObject)·`Tf`(Font)·`gs`(ExtGState)·`sh`(Shading)·`scn`/`SCN`(Pattern) 의 이름을 모은다. 모으는 대상은 지켜보는 하위 사전(정리
// 대상 하위 사전, 또는 정리할 값을 담은 하위 사전)에 든 이름이고, 그 하위 사전을 담은 "읽은 자원 사전"(holders)과 이름으로 쓴 간접 값도
// 기록한다(build-name-use.ts).
// 이름은 이름 찾기 사슬(자기 /Resources → 부른 쪽 자원 → … → 쪽 자원, build-resource-chain.ts)의 모든 자리에서 찾고, 찾은 값마다 따라
// 들어간다(과제 6 재검토 r3 6g-I1 — PDF.js 는 무늬에서, poppler 는 양식·주석 모양·Type3 에서 부모 자원으로 되짚는다). 글꼴은 사슬에서
// 처음 찾은 것이 뷰어가 쓰는 것이다(어느 뷰어든 자기 것부터 찾는다).
// 단계마다의 처리는 build-walk-steps.ts 에 있다.
// 글꼴은 그래픽 상태의 일부라 q/Q 로 되돌리고(`Tf` 와 `gs` 의 /Font 로 바뀐다), 양식·무늬 등은 부른 자리의 글꼴을 물려받는다(ISO 32000-1 8.10.1)
// — 물려받은 Type3 글꼴로 글자를 보이는 양식도 놓치지 않게 (스트림, 사슬, 물려받은 Type3 글꼴) 마다 한 번 읽는다.
// 읽지 못한 스트림(풀기 실패·크기 초과·문법 오류·너무 깊음)은 그 사슬의 자원 사전에서 정리 대상 하위 사전이 닿으면 저장 실패다
// (무엇이 안 쓰이는지 확신할 수 없다 — 스펙 7장). 정리할 값만 닿으면 그 사전들을 unknown 으로 적어 정리하지 않고, 남은 내용이 따로
// 쓰지 않는 값이면 버리기 뒤 확인이 저장 실패로 만든다(build-name-use.ts noteUnreadable).
// pdf-lib 설치본(2.11.1) 확인: PDFDict.get·entries, PDFContext.lookup, PDFName.decodeText, PDFStream.dict.
import { PDFArray, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDict } from "@cantoo/pdf-lib";
import { appearanceStreams, ownResources, pageResources } from "./build-resource-graph.ts";
import { ChainPool, VisitLog } from "./build-resource-chain.ts";
import type { ResourceChain } from "./build-resource-chain.ts";
import { StepCache, contentSteps } from "./build-content-steps.ts";
import { NameUseRecorder, noteUnreadable } from "./build-name-use.ts";
import type { WatchSpec } from "./build-name-use.ts";
import { walkSteps } from "./build-walk-steps.ts";
import type { WalkHost } from "./build-walk-steps.ts";
import { WalkBudget } from "./build-walk-budget.ts";
import type { DeadlineOptions } from "./deadline.ts";
import { N } from "./pdf-name.ts";

/**
 * 따라 들어가는 깊이(쪽 내용이 0). 스캔 판정(scan-detect.ts MAX_FORM_DEPTH = 3)보다 깊게 둔다: 거기서는 넘으면 "알 수 없음"으로
 * 끝나지만 여기서는 저장 실패가 되므로, 실문서의 겹친 양식으로 정상 저장이 막히지 않게 넉넉히 잡았다(순환은 방문 기록이 끊는다).
 */
export const PRUNE_MAX_DEPTH = 16;

export class ResourceWalk implements WalkHost {
  readonly names: NameUseRecorder;
  readonly chains = new ChainPool();
  readonly ctx: PDFContext;
  private readonly budget: WalkBudget;
  private readonly targets: ReadonlySet<PDFDict>;
  private readonly visits = new VisitLog();
  private readonly cache = new StepCache();

  constructor(ctx: PDFContext, spec: WatchSpec, options: DeadlineOptions = {}) {
    this.ctx = ctx;
    this.targets = spec.subdicts;
    this.names = new NameUseRecorder(ctx, spec);
    this.budget = new WalkBudget(options);
  }

  /** 쪽 하나: 내용 스트림(여러 개면 이어서 하나로)과 주석 모양 스트림 */
  page(leaf: PDFDict): void {
    const chain = this.chains.push(undefined, pageResources(this.ctx, leaf));
    const contents = this.ctx.lookup(leaf.get(N("Contents")));
    const streams = contents instanceof PDFArray ? contents.asArray().map((x) => this.ctx.lookup(x)) : [contents];
    try {
      const bytes = joinParts(streams.filter((s): s is PDFStream => s instanceof PDFStream).map((s) => this.budget.decode(s)));
      walkSteps(this, contentSteps(bytes, () => this.checkTime(), false), chain, 0, undefined);
    } catch (e) {
      noteUnreadable(this.ctx, this.names, this.targets, chain, e);
    }
    for (const ap of appearanceStreams(this.ctx, leaf)) this.follow(ap, chain, 1, undefined);
  }

  /** 읽을 내용이 없는 자원 사전(양식 기본 자원 /AcroForm /DR): 지켜보는 하위 사전의 자리로만 적는다(쓴 이름 없음) */
  holdOnly(r: PDFDict): void {
    this.names.enter(this.chains.push(undefined, r));
  }

  /** 스트림 하나(양식·글리프·무늬·마스크·모양): 자기 /Resources 를 부른 쪽 사슬 위에 얹는다. font: 부른 자리의 Type3 글꼴 */
  follow(s: PDFStream, caller: ResourceChain | undefined, depth: number, font: PDFDict | undefined): void {
    const chain = this.chains.push(caller, ownResources(this.ctx, s));
    if (!this.visits.first(s, chain, font)) return;
    try {
      if (depth > PRUNE_MAX_DEPTH) throw new RangeError("따라 들어가는 깊이가 상한을 넘음");
      walkSteps(this, this.cache.steps(s, (x) => this.budget.decode(x), () => this.checkTime()), chain, depth, font);
    } catch (e) {
      noteUnreadable(this.ctx, this.names, this.targets, chain, e);
    }
  }

  readonly checkTime = (): void => this.budget.checkTime();
}

function joinParts(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length + 1, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
    out[at++] = 0x0a;
  }
  return out;
}
