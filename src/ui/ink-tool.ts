// 그리기 도구(3단계 과제 13, 스펙 4.3 "누른 채 움직여 그린다. 한 획 = 한 개체"): 누른 동안 포인터 점(합친 이동 포함 — tool-pointer.ts)을
// 모아 덧그리기 층(host.draft)에 바로 그리고, 놓으면 objects.add 한 번(이력 한 칸·낭독 "넣었습니다: 그린 선").
//  - 끄는 동안의 모습은 놓은 뒤와 **같은 개체**다: 매 프레임 지금까지의 점으로 inkObjectFrom(줄이기·상자·곡선 — 엔진과 같은 core 함수)을
//    만들어 그린다. 그래서 놓는 순간 모양이 바뀌지 않는다.
//  - 누르고 바로 떼면 둥근 점 하나. 점은 쪽 안으로 죈다(쪽 경계를 넘어가면 경계를 따라 그린다).
//  - 한 획의 원래 점은 INK_MAX_POINTS 까지 받는다(한 프레임 계산 비용 묶기). 넘으면 그 뒤 점은 받지 않고 그 순간 화면에 한 번 알린다
//    ("획이 너무 길어 여기까지만 그렸습니다" — 조용히 잘리지 않게). 놓을 때 그때까지의 획을 개체 하나로 넣는다 — 한 번의 끌기 = 이력 한 칸,
//    꼬리 개체 없음(과제 13 검토 I2).
//  - 도구는 켜진 채로 남는다(STICKY_TOOLS). 넣은 획은 고르지 않는다 — 이어서 그리는 동안 손잡이가 붙지 않고, 속성 패널이 도구
//    기본값(다음 획의 색·굵기)을 계속 보이게(과제 13 이 정함). 실행 취소하면 그 획을 고른다(과제 10 규칙 그대로).
//  - 모양 값은 누를 때의 도구 기본값(tool-defaults.ts).
import type { ToolId } from "../app/app-store.ts";
import type { Point } from "../core/coords.ts";
import { uprightAngle } from "../core/object-keys.ts";
import { INK_MAX_POINTS, inkObjectFrom } from "../core/shape-draw.ts";
import type { GestureCtx } from "./object-gesture.ts";
import { addOrReport } from "./insert-object.ts";
import { getToolDefaults } from "./tool-defaults.ts";
import type { ToolHandler, ToolSession } from "./tool-pointer.ts";

/** 상한을 넘은 획에서 그 뒤 점을 버렸다고 알리는 글(host.report — 화면 띠 + 낭독, 한 획에 한 번) */
export const INK_TOO_LONG_TEXT = "획이 너무 길어 여기까지만 그렸습니다";

function begin(ctx: GestureCtx, _tool: ToolId, at: Point): ToolSession {
  const { host, page } = ctx;
  const style = getToolDefaults().ink;
  const unit = ctx.geometry.userUnit;
  const angle = uprightAngle(ctx.geometry.rotation); // 돌린 쪽에서도 상자가 화면에서 똑바르다(덧붙임 A10)
  const points: number[] = [at.x, at.y];
  let full = false;
  const now = () => inkObjectFrom(points, style, unit, angle);
  host.draft.set(page, now());
  return {
    move(pts) {
      if (full) return;
      let took = false;
      for (const p of pts) {
        if (points.length / 2 >= INK_MAX_POINTS) {
          full = true;
          host.report(INK_TOO_LONG_TEXT);
          break;
        }
        points.push(p.x, p.y);
        took = true;
      }
      if (took) host.draft.set(page, now());
    },
    finish() {
      if (addOrReport(host, page, now()) !== null) host.objects.select(null, []);
      host.draft.set(page, null);
    },
    cancel() {
      host.draft.set(page, null);
    },
  };
}

export const inkTool: ToolHandler = { tools: new Set<ToolId>(["draw"]), begin };
