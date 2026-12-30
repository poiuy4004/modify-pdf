// 개체·그림 자산 번호(3단계 계획 설계 결정 23): 앱 카운터 obj-n·img-n. 세션 안에서 다시 쓰지 않는다 — 실행 취소로 사라진 번호를
// 새 개체가 다시 받으면 기록표·내용 판·자산 창고가 옛 것과 섞인다(2단계 결정 2 와 같은 까닭).
import type { AssetId, ObjectId } from "../core/objects.ts";

export interface ObjectIds {
  object(): ObjectId;
  asset(): AssetId;
}

export function createObjectIds(): ObjectIds {
  let objects = 0;
  let assets = 0;
  return {
    object: () => `obj-${++objects}`,
    asset: () => `img-${++assets}`,
  };
}
