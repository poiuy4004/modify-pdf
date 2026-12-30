// src/engine/paragraph-clip.ts
// 문단의 잘라내기 영역(5단계 D — 개정 1 C2, 계획 D34): 내용의 바이트 자리 offset 에서 걸려 있는 클립을 얻는다(없음 / 사용자 공간 사각 상자 / 그 밖).
// 그림 그리기 목록과 같은 추적기(image-draw-clip.ts ClipTracker — q/Q·re·W·글자 클립)를 쓰고, CTM 은 q/Q/cm 만 따라간다(image-draws.ts 와 같은 규칙:
// cm 피연산자가 여섯 유한수가 아니거나 곱이 넘치면 Q 로 돌아갈 때까지 CTM 을 모름 — 그때의 re 는 사각으로 읽지 않는다).
// 읽지 못하면(구문 오류·나눌 수 없는 붙은 연산자·q 중첩 상한) "그 밖"(complex)으로 답한다 — 새 줄을 늘리는 편집만 막힌다(paragraph-room.ts).
import type { Box, Matrix } from "../core/coords.ts";
import type { ImageClip } from "../core/image-draw-info.ts";
import { mulM } from "../core/image-matrix.ts";
import { ContentSyntaxError, iterateContentOps } from "./content-tokens.ts";
import { ClipDepthError, ClipTracker } from "./image-draw-clip.ts";
import { numbers } from "./line-cmd.ts";
import { commands } from "./line-glyphs.ts";

const COMPLEX: ImageClip = { kind: "complex" };

/** 내용의 바이트 자리 offset 에 걸려 있는 클립: 없음 / 사용자 공간 사각 상자 / 그 밖(읽지 못한 것 포함) */
export function clipAt(content: Uint8Array, offset: number): ImageClip {
  const clip = new ClipTracker(() => "keep"); // 소프트 마스크는 보지 않는다 — 클립 모양만 쓴다
  const stack: (Matrix | null)[] = [];
  let ctm: Matrix | null = [1, 0, 0, 1, 0, 0];
  try {
    for (const op of iterateContentOps(content, { spans: true })) {
      for (const c of commands(op)) { // BI 는 빈 목록 — 인라인 그림은 클립을 바꾸지 않는다
        if (c.start >= offset) return clip.current().clip;
        clip.op(c.op, c.operands, ctm); // q 중첩 상한은 추적기가 지킨다(CTM 더미도 같은 깊이)
        if (c.op === "q") stack.push(ctm);
        else if (c.op === "Q") ctm = stack.length > 0 ? stack.pop()! : ctm;
        else if (c.op === "cm") {
          const m = numbers(c, 6) as Matrix | null;
          const next: Matrix | null = m === null || ctm === null ? null : mulM(m, ctm);
          ctm = next !== null && next.every(Number.isFinite) ? next : null;
        }
      }
    }
  } catch (e) {
    if (e instanceof ContentSyntaxError || e instanceof ClipDepthError) return COMPLEX;
    throw e;
  }
  return clip.current().clip;
}

/** 찍는 줄의 판정 상자 box 가 자리 room(클립 사각형 — 세로는 원래 문단 줄 상자가 이미 나가 있던 만큼만 넓힌 것) 안인가. 네 변을 모두 본다(개정 2 F1) */
export const rowInClip = (room: Box, box: Box, tol: number): boolean =>
  box[0] >= room[0] - tol && box[2] <= room[2] + tol && box[1] >= room[1] - tol && box[3] <= room[3] + tol;
