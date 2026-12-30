// 자원 정리(build-resource-walk.ts)가 내용 스트림에서 보는 것만 뽑은 단계 목록: q/Q(글꼴 되돌리기), 이름을 쓰는 연산
// (`Do`·`Tf`·`gs`·`sh`·`scn`/`SCN`), 글자 보이기(Type3 글리프 고르기). 이름 찾기 사슬(build-resource-chain.ts)마다 같은 스트림을 다시
// 읽게 되었으므로(과제 6 재검토 r3 6g-I1), 두 번째로 읽는 스트림의 단계 목록은 담아 두고 다시 풀지 않는다(StepCache) — 쪽마다 같은
// 양식(바탕 무늬·로고)을 그리는 문서에서 풀기 양 한도(build-walk-budget.ts)에 거짓으로 걸리지 않게.
// 이름 피연산자는 뷰어처럼 "마지막 n개" 규칙으로 고른다: `Tf` 는 끝에서 둘째(글꼴 이름 크기), 나머지는 마지막(검토 Minor 2 —
// `/F1 /F2 40 Tf` 에서 뷰어는 /F2 를 쓴다).
import type { PDFStream } from "@cantoo/pdf-lib";
import { iterateContentOps } from "./content-tokens.ts";
import type { ContentOp } from "./content-tokens.ts";
import type { ResourceCategory } from "./build-resource-graph.ts";
import { SHOW_TEXT_OPS, shownCodes } from "./build-type3.ts";
import { EngineError } from "./errors.ts";

export type WalkStep =
  | { readonly kind: "save" }
  | { readonly kind: "restore" }
  /** 이름을 쓰는 연산(이름 피연산자가 없으면 name undefined — 글꼴이면 Type3 가 아니게 된다) */
  | { readonly kind: "name"; readonly cat: ResourceCategory; readonly name: string | undefined }
  /** 글자 보이기: 보인 글자 코드(읽지 못하면 null) */
  | { readonly kind: "show"; readonly codes: () => Uint8Array | null };

const OP_CATEGORY: Readonly<Record<string, ResourceCategory>> = { Do: "XObject", Tf: "Font", gs: "ExtGState", sh: "Shading", scn: "Pattern", SCN: "Pattern" };
const SAVE: WalkStep = { kind: "save" };
const RESTORE: WalkStep = { kind: "restore" };

/** 연산자의 이름 피연산자(마지막 n개 규칙) */
function nameOperand(op: ContentOp): string | undefined {
  const operand = op.operands[op.operands.length - (op.op === "Tf" ? 2 : 1)];
  return operand?.kind === "name" ? operand.value : undefined;
}

/** 읽은 단계들과, 끝까지 읽지 못했으면 그 예외(앞부분 단계는 그대로 쓴다 — 읽은 데까지의 이름은 쓴 것이다) */
export interface StepList {
  readonly steps: readonly WalkStep[];
  readonly error?: unknown;
}

/** 내용 바이트를 단계 목록으로. keep 이면 글자 코드를 바로 풀어 둔다(바이트를 붙잡지 않게 — 담아 둘 목록) */
export function contentSteps(bytes: Uint8Array, checkpoint: () => void, keep: boolean): StepList {
  const steps: WalkStep[] = [];
  try {
    for (const op of iterateContentOps(bytes, { checkpoint, spans: true })) {
      if (op.op === "q") steps.push(SAVE);
      else if (op.op === "Q") steps.push(RESTORE);
      else if (SHOW_TEXT_OPS.has(op.op)) {
        const codes = keep ? shownCodes(op, bytes) : undefined;
        steps.push({ kind: "show", codes: keep ? () => codes ?? null : () => shownCodes(op, bytes) });
      } else {
        const cat = OP_CATEGORY[op.op];
        if (cat !== undefined) steps.push({ kind: "name", cat, name: nameOperand(op) });
      }
    }
  } catch (error) {
    return { steps, error };
  }
  return { steps };
}

/** 담아 두는 단계 목록의 크기 합 상한(어림 바이트). 넘으면 더 담지 않는다(그 스트림은 읽을 때마다 다시 푼다) */
export const STEP_CACHE_LIMIT = 32 * 1024 * 1024;

/** 두 번째로 읽는 스트림부터 단계 목록을 담아 둔다(한 번만 읽는 스트림 — 쪽마다 다른 양식 — 은 담지 않는다) */
export class StepCache {
  private readonly lists = new Map<PDFStream, StepList>();
  private readonly seenOnce = new Set<PDFStream>();
  private size = 0;

  /** s 의 단계 목록: 담아 둔 것이 있으면 그것, 없으면 decode 로 풀어 읽는다(두 번째 읽기부터, 상한 안이면 담아 둔다) */
  steps(s: PDFStream, decode: (s: PDFStream) => Uint8Array, checkpoint: () => void): StepList {
    const cached = this.lists.get(s);
    if (cached !== undefined) return cached;
    const keep = this.seenOnce.has(s) && this.size < STEP_CACHE_LIMIT;
    this.seenOnce.add(s);
    let bytes: Uint8Array;
    try {
      bytes = decode(s);
    } catch (error) {
      if (error instanceof EngineError) throw error; // 예산 한도 — 저장 실패 그대로
      const failed = { steps: [], error }; // 풀지 못함(크기 초과 등)은 다시 풀어도 같다 — 담아 둔다
      this.lists.set(s, failed);
      return failed;
    }
    const list = contentSteps(bytes, checkpoint, keep);
    if (keep) this.keep(s, list);
    return list;
  }

  private keep(s: PDFStream, list: StepList): void {
    this.size += list.steps.reduce((n, step) => n + (step.kind === "show" ? 96 + (step.codes()?.length ?? 0) : 48), 0);
    this.lists.set(s, list);
  }
}
