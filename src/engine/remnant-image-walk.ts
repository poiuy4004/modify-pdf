// 남은 곳 찾기(스펙 6.5 — 5단계 B3 과제 6 고침 1) — build-remnant.ts 와 무관. 같은 그림의 다른 그리기(D11) 가운데 자리를 정하지 않고 세는 것의 걷기.
// 걷기를 돌리고 한도를 셈으로 바꾸는 것은 remnant-image-forms.ts(formImageDraws·appearanceImageDraws)다.
// 센다: 쪽 내용이 부르는 폼 안의 대상 그림 `Do`, Type3 글꼴(`Tf`)의 글리프 안, 타일 무늬(`scn`·`SCN` 의 /Pattern 스트림) 셀 안, ExtGState 소프트 마스크
// 그룹(`gs` 의 /SMask /G) 안, 그리고 결과 쪽 주석 모양(/AP 의 N·R·D — 상태별 사전 포함, 위젯 /MK 아이콘 — build-resource-graph.ts appearanceStreams)
// 안의 대상 그리기(검토 C1·I2, 판정 R1). 어느 깊이에서든 그린 그림이 대상을 마스크로 쓰면(/SMask·/Mask·/Alternates) 그것도 센다(검토 M2).
// 쪽 수준(깊이 0)의 대상 그림 그리기 자체는 세지 않는다(remnant-image-draws.ts 가 자리를 정한다). 고리(스스로를 부르는 폼)는 그 자리에서 멈춘다.
// 폼은 자기 /Resources 가 없으면 부른 자리의 자원을 쓴다(image-draw-uses.ts 와 같은 규칙 — 글리프·무늬·그룹·주석 모양도 같게). 같은 폼을 여러 번 그리면
// 그만큼 센다 — (스트림, 자원)마다 한 번 읽고 셈을 기억해 되쓴다. 글리프·무늬·그룹은 몇 번 찍히는지 모르므로 걷기마다 (스트림, 자원) 한 번만 센다.
// 모르면 센다(GC17): 깊이 FORM_MAX_DEPTH·읽은 스트림 수 FORM_MAX_NODES(build-forms.ts 의 한도)를 넘으면 그때까지 센 수 + 1.
// 읽지 못한 스트림(풀기 실패·문법 오류)은 그 자원 그래프로 대상에 닿으면 1(remnant-image-reach.ts reachesTarget — 검토 M1).
// pdf-lib 설치본(2.11.1): PDFContext.lookup, PDFDict.get·entries·lookup, PDFStream.dict — 저장소에서 이미 쓰는 API.
import { PDFDict, PDFStream, type PDFContext } from "@cantoo/pdf-lib";
import { isType3, ownResources, subdict } from "./build-resource-graph.ts";
import { FORM_MAX_DEPTH, FORM_MAX_NODES } from "./build-forms.ts";
import { decodeContentStream } from "./content-balance.ts";
import { iterateContentOps, type ContentOp } from "./content-tokens.ts";
import { N } from "./pdf-name.ts";
import { masksTarget, reachesTarget } from "./remnant-image-reach.ts";

/** 한도를 넘었다 — 그 뒤는 모른다 */
export class Limited extends Error {}

export interface Walk {
  readonly ctx: PDFContext;
  readonly targets: ReadonlySet<PDFStream>;
  /** (스트림, 자원)마다 그 스트림 한 번 그리기의 셈 */
  readonly memo: Map<PDFStream, Map<PDFDict | undefined, number>>;
  /** 지금 읽고 있는 스트림(고리 막기) */
  readonly open: Set<PDFStream>;
  /** 걷기마다 한 번만 세는 (글리프·무늬·그룹 스트림, 자원) */
  readonly once: Map<PDFStream, Set<PDFDict | undefined>>;
  found: number;
  nodes: number;
}

const nameAt = (op: ContentOp, i: number): string | null => {
  const o = op.operands[i];
  return o?.kind === "name" ? o.value : null;
};
const lastName = (op: ContentOp): string | null => nameAt(op, op.operands.length - 1);
const named = (w: Walk, resources: PDFDict | undefined, cat: "XObject" | "Font" | "Pattern" | "ExtGState", name: string | null) =>
  name === null ? undefined : w.ctx.lookup(subdict(w.ctx, resources, cat)?.get(N(name)));

/** 걷기마다 한 번만 들어간다(글리프·무늬·그룹) */
function enterOnce(w: Walk, s: PDFStream, resources: PDFDict | undefined, depth: number): void {
  const seen = w.once.get(s) ?? new Set<PDFDict | undefined>();
  if (seen.has(resources)) return;
  seen.add(resources);
  w.once.set(s, seen);
  enter(w, s, resources, depth);
}

/** 그림·폼 `Do` */
function onDo(w: Walk, op: ContentOp, resources: PDFDict | undefined, depth: number): void {
  const x = named(w, resources, "XObject", lastName(op));
  if (!(x instanceof PDFStream)) return;
  const subtype = x.dict.lookup(N("Subtype"));
  if (subtype === N("Image")) {
    if (w.targets.has(x) ? depth > 0 : masksTarget(w.ctx, x, w.targets)) w.found++;
  } else if (subtype === N("Form")) enter(w, x, ownResources(w.ctx, x) ?? resources, depth + 1);
}

/** Type3 글꼴의 모든 글리프(찍힌 글자를 가리지 않는다 — 안전 쪽) */
function onFont(w: Walk, op: ContentOp, resources: PDFDict | undefined, depth: number): void {
  const font = named(w, resources, "Font", nameAt(op, 0));
  if (!isType3(font)) return;
  const procs = w.ctx.lookup(font.get(N("CharProcs")));
  const own = w.ctx.lookup(font.get(N("Resources")));
  if (!(procs instanceof PDFDict)) return;
  for (const [, raw] of procs.entries()) {
    const proc = w.ctx.lookup(raw);
    if (proc instanceof PDFStream) enterOnce(w, proc, own instanceof PDFDict ? own : resources, depth + 1);
  }
}

/** ExtGState 사전의 소프트 마스크 그룹 스트림(/SMask /G) */
function smaskGroup(w: Walk, gs: unknown): PDFStream | undefined {
  const smask = gs instanceof PDFDict ? w.ctx.lookup(gs.get(N("SMask"))) : undefined;
  const g = smask instanceof PDFDict ? w.ctx.lookup(smask.get(N("G"))) : undefined;
  return g instanceof PDFStream ? g : undefined;
}

/** 내용 하나를 걷는다(depth 0 = 쪽 수준 — 대상 그림 자체는 세지 않는다) */
export function walk(w: Walk, content: Uint8Array, resources: PDFDict | undefined, depth: number): void {
  for (const op of iterateContentOps(content)) {
    if (op.op === "Do") onDo(w, op, resources, depth);
    else if (op.op === "Tf") onFont(w, op, resources, depth);
    else if (op.op === "scn" || op.op === "SCN") {
      const p = named(w, resources, "Pattern", lastName(op));
      if (p instanceof PDFStream) enterOnce(w, p, ownResources(w.ctx, p) ?? resources, depth + 1); // 타일 무늬(셰이딩 무늬는 사전 — 그림이 없다)
    } else if (op.op === "gs") {
      const g = smaskGroup(w, named(w, resources, "ExtGState", nameAt(op, 0)));
      if (g !== undefined) enterOnce(w, g, ownResources(w.ctx, g) ?? resources, depth + 1);
    }
  }
}

/** 스트림 하나를 그 자원으로 그린다 — 기억한 셈이 있으면 되쓴다 */
export function enter(w: Walk, s: PDFStream, resources: PDFDict | undefined, depth: number): void {
  const known = w.memo.get(s)?.get(resources);
  if (known !== undefined) {
    w.found += known;
    return;
  }
  if (w.open.has(s)) return;
  if (depth > FORM_MAX_DEPTH || ++w.nodes > FORM_MAX_NODES) throw new Limited("폼 한도");
  const before = w.found;
  w.open.add(s);
  try {
    walk(w, decodeContentStream(s), resources, depth);
  } catch (e) {
    if (e instanceof Limited) throw e;
    if (reachesTarget(w.ctx, resources, w.targets)) w.found++; // 읽지 못한 스트림 — 대상에 닿을 수 있으면 하나로 센다
  } finally {
    w.open.delete(s);
  }
  const byRes = w.memo.get(s) ?? new Map<PDFDict | undefined, number>();
  byRes.set(resources, w.found - before);
  w.memo.set(s, byRes);
}
