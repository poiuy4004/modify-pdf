// 워커가 새로 뜬 뒤 원본을 다시 열 때 화면에서 바이트를 다시 얻는 계약(과제 5 검토 I1).
// 거절의 두 뜻을 나눈다: 화면이 그 원본을 더는 들고 있지 않으면 null(기억에서 빼도 무해), 들고 있는데 읽지 못했으면 거절
// (파일을 옮기거나 다른 앱에서 고쳐 저장하면 File.arrayBuffer() 가 거절된다 — 기억에서 빼지 않고 다음 요청 때 다시 읽는다).
import { EngineError } from "./errors.ts";
import type { SourceId } from "../core/doc-state.ts";

/**
 * 화면이 들고 있는 그 원본의 File 을 다시 읽어 새 ArrayBuffer 를 돌려준다(돌려준 버퍼는 transfer 되므로 부를 때마다 새로 읽는다).
 * 화면이 그 원본을 더는 들고 있지 않으면 null. 들고 있는데 읽지 못하면 거절한다.
 */
export type ReloadSource = (sourceId: SourceId) => Promise<ArrayBuffer | null>;

const UNREADABLE_MESSAGE = "원본 파일을 다시 읽지 못했습니다";

/** 원본을 다시 읽지 못해 그 원본이 필요한 요청을 끝낼 때의 오류. 읽지 못한 원본 번호는 sourceId 에 싣는다(문구에는 번호·암호를 넣지 않는다) */
export function sourceUnreadable(sourceId: SourceId): EngineError {
  return new EngineError("source-unreadable", UNREADABLE_MESSAGE, { sourceId });
}
