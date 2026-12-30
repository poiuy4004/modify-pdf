// 자원 정리의 읽기 예산(build-resource-walk.ts): 스트림 풀기 크기·합·시간 한도. 넘으면 저장 실패(스펙 7장 — 남긴 채 저장하지 않는다).
import type { PDFStream } from "@cantoo/pdf-lib";
import { createDeadline, deadlinePassed } from "./deadline.ts";
import type { Deadline, DeadlineOptions } from "./deadline.ts";
import { decodeCapped } from "./scan-decode.ts";
import { unsafeResult } from "./build-sweep.ts";

/** 스트림 하나를 풀었을 때의 상한(바이트). 넘으면 그 스트림은 읽지 못함 */
export const PRUNE_STREAM_BYTE_LIMIT = 64 * 1024 * 1024;
/** 한 번의 정리에서 풀어 읽는 바이트 합의 상한. 넘으면 저장 실패 */
export const PRUNE_TOTAL_BYTE_LIMIT = 1024 * 1024 * 1024;
/** 한 번의 정리 시간 상한(ms). 넘으면 저장 실패 — 진행 문구·취소는 화면이 맡고, 이것은 끝없는 입력의 마지막 방어다 */
export const PRUNE_TIME_LIMIT_MS = 60_000;

export class WalkBudget {
  private decoded = 0;
  private readonly deadline: Deadline;

  constructor(options: DeadlineOptions = {}) {
    this.deadline = createDeadline({ timeLimitMs: PRUNE_TIME_LIMIT_MS, ...options });
  }

  /** 스트림을 푼다. 하나가 너무 크면 RangeError(그 스트림은 읽지 못함), 합·시간 한도면 unsafeResult */
  decode(s: PDFStream): Uint8Array {
    this.checkTime();
    const left = PRUNE_TOTAL_BYTE_LIMIT - this.decoded;
    const bytes = decodeCapped(s, Math.min(PRUNE_STREAM_BYTE_LIMIT, left), (n) => (this.decoded += n), PRUNE_STREAM_BYTE_LIMIT);
    this.decoded += bytes.length;
    if (this.decoded > PRUNE_TOTAL_BYTE_LIMIT) throw unsafeResult("자원 정리에서 풀어 읽는 양이 한도를 넘음", "unsafe-limit");
    if (bytes.length > PRUNE_STREAM_BYTE_LIMIT) throw new RangeError("스트림이 크기 상한을 넘음");
    return bytes;
  }

  checkTime(): void {
    if (deadlinePassed(this.deadline)) throw unsafeResult("자원 정리 시간 한도를 넘음", "unsafe-limit");
  }
}
