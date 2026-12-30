// 자원 정리의 이름 기록(build-resource-walk.ts 가 읽으면서 쓴다): 지켜보는 하위 사전마다 남는 내용이 쓴 이름과, 그 하위 사전을 담은
// "읽은 자원 사전"(holders — 정리한 사본을 바꿔 끼울 자리).
// 지켜보는 하위 사전 = 정리 대상 하위 사전(지운 쪽과 나눠 쓰는 사전 객체) 또는 정리할 값(지운 쪽의 하위 사전에 든 간접 값)을 하나라도
// 담은 하위 사전(과제 6 재검토 6-I2 — 쪽마다 따로인 사전이 같은 값 목록을 들고 있는 경우). 이름으로 쓴 값은 모두 usedValues 에 적는다.
// 이름은 이름 찾기 사슬(자기 자원 → 부른 쪽 자원 → … → 쪽 자원, build-resource-chain.ts)에서 그 이름을 가진 **모든 자리**에 "썼다"로
// 적는다(과제 6 재검토 r3 6g-I1 — 뷰어마다 되짚기가 달라 가장 넓게 본다).
// 읽지 못한 스트림은 그 사슬의 자원 사전들을 unknown 에 적는다(거기서 닿는 하위 사전은 일부만 읽었을 수 있어 정리하지 않는다).
import { PDFRef } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDict, PDFObject } from "@cantoo/pdf-lib";
import { RESOURCE_CATEGORIES, subdict } from "./build-resource-graph.ts";
import type { ResourceCategory } from "./build-resource-graph.ts";
import { chainDicts } from "./build-resource-chain.ts";
import type { ResourceChain } from "./build-resource-chain.ts";
import { isPageObject, reachableFrom, unsafeResult } from "./build-sweep.ts";
import { EngineError } from "./errors.ts";

export interface NameUse {
  /** 지켜보는 하위 사전 → 읽은 내용이 그 사전에서 쓴 이름 */
  readonly used: Map<PDFDict, Set<string>>;
  /** 지켜보는 하위 사전 → (그것을 담은 읽은 자원 사전 → 범주) */
  readonly holders: Map<PDFDict, Map<PDFDict, ResourceCategory>>;
  /** 읽은 내용이 이름으로 쓴 값(어느 하위 사전이든, 간접이면 ref·직접이면 그 객체) */
  readonly usedValues: Set<PDFObject>;
  /** 읽지 못한 스트림의 이름 찾기 사슬에 든 자원 사전 */
  readonly unknown: PDFDict[];
}

/** 지켜볼 것: 정리 대상 하위 사전과 정리할 값 */
export interface WatchSpec {
  readonly subdicts: ReadonlySet<PDFDict>;
  readonly values: ReadonlySet<PDFRef>;
}

/** 하위 사전의 풀린 이름 → 값(사전마다 한 번만 만든다) */
class NameTables {
  private readonly tables = new Map<PDFDict, Map<string, PDFObject>>();
  of(sub: PDFDict): Map<string, PDFObject> {
    let map = this.tables.get(sub);
    if (map === undefined) {
      map = new Map();
      for (const [key, value] of sub.entries()) map.set(key.decodeText(), value);
      this.tables.set(sub, map);
    }
    return map;
  }
}

/** 지켜보는 하위 사전인가: 정리 대상 하위 사전이거나 정리할 값을 담은 하위 사전(사전마다 한 번만 센다) */
function watcher(spec: WatchSpec): (sub: PDFDict) => boolean {
  const memo = new Map<PDFDict, boolean>();
  return (sub) => {
    let yes = memo.get(sub);
    if (yes === undefined) memo.set(sub, (yes = spec.subdicts.has(sub) || sub.entries().some(([, v]) => v instanceof PDFRef && spec.values.has(v))));
    return yes;
  };
}

/** 자원 사전 r 이 담은 지켜보는 하위 사전마다 그 자리(holders)를 적는다 */
function recordHolders(ctx: PDFContext, usage: NameUse, r: PDFDict, watches: (sub: PDFDict) => boolean): void {
  for (const cat of RESOURCE_CATEGORIES) {
    const sub = subdict(ctx, r, cat);
    if (sub === undefined || !watches(sub)) continue;
    if (!usage.used.has(sub)) usage.used.set(sub, new Set());
    let holders = usage.holders.get(sub);
    if (holders === undefined) usage.holders.set(sub, (holders = new Map()));
    holders.set(r, cat);
  }
}

export class NameUseRecorder {
  readonly usage: NameUse = { used: new Map(), holders: new Map(), usedValues: new Set(), unknown: [] };
  readonly watches: (sub: PDFDict) => boolean;
  private readonly names = new NameTables();
  /** 자리를 이미 적은 자원 사전 */
  private readonly entered = new Set<PDFDict>();
  private readonly ctx: PDFContext;

  constructor(ctx: PDFContext, spec: WatchSpec) {
    this.ctx = ctx;
    this.watches = watcher(spec);
  }

  /** 읽기 시작하는 사슬의 자원 사전들: 지켜보는 하위 사전을 담고 있으면 그 자리를 기록한다 */
  enter(chain: ResourceChain | undefined): void {
    for (const r of chainDicts(chain)) {
      if (this.entered.has(r)) continue;
      this.entered.add(r);
      recordHolders(this.ctx, this.usage, r, this.watches);
    }
  }

  /** 사슬의 범주 하위 사전들에서 이름 name 을 썼다고 모두 적고, 찾은 값들(사슬 차례 — 맨 앞이 뷰어가 쓰는 것)을 준다 */
  use(chain: ResourceChain | undefined, cat: ResourceCategory, name: string): PDFObject[] {
    const found: PDFObject[] = [];
    const subs = new Set<PDFDict>();
    for (const r of chainDicts(chain)) {
      const sub = subdict(this.ctx, r, cat);
      if (sub === undefined || subs.has(sub)) continue;
      subs.add(sub);
      if (this.watches(sub)) this.usage.used.get(sub)?.add(name);
      const raw = this.names.of(sub).get(name);
      if (raw === undefined) continue;
      this.usage.usedValues.add(raw);
      const value = this.ctx.lookup(raw);
      if (value !== undefined && !found.includes(value)) found.push(value);
    }
    return found;
  }
}

/**
 * 읽지 못한 스트림: 그 사슬의 자원 사전에서 정리 대상 하위 사전이 닿으면 무엇이 안 쓰이는지 모른다 → 저장 실패. 엔진 오류(예산)는
 * 그대로 던진다. 정리할 값만 닿으면 여기서는 실패하지 않고 사슬의 사전들을 unknown 에 적는다 — 그 값을 남은 내용이 따로 쓰지 않으면
 * 버리기 뒤 확인(build-resources.ts assertTargetsGone)이 저장 실패로 만든다(남긴 쪽이 함께 쓰는 글꼴 같은 값 때문에 거짓으로 실패하지 않게).
 */
export function noteUnreadable(ctx: PDFContext, names: NameUseRecorder, targets: ReadonlySet<PDFDict>, chain: ResourceChain | undefined, cause: unknown): void {
  if (cause instanceof EngineError) throw cause;
  const dicts = chainDicts(chain);
  if (dicts.length === 0) return;
  const reach = reachableFrom(ctx, dicts, { stopAt: (o) => isPageObject(o) });
  for (const t of targets) {
    if (reach.objects.has(t)) throw unsafeResult(`나눠 쓰는 자원을 쓰는 내용을 읽지 못함: ${cause instanceof Error ? cause.message : String(cause)}`, "unsafe-unreadable");
  }
  names.usage.unknown.push(...dicts);
}
