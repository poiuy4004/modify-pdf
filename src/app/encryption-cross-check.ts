// 암호 판정 맞대기(R3-1, 스펙 5.3): 화면의 PDF.js 가 본 암호 여부와 엔진의 판정이 같은가.
// 어긋나면(어느 방향이든) 바탕 문서는 보기 전용, 끼워 넣을 문서는 거절한다(끼워 넣기 쪽 적용은 과제 12).
import type { EncryptionInfo } from "../engine/protocol.ts";

export function encryptionAgrees(pdfjsEncrypted: boolean, engineEncryption: EncryptionInfo | null): boolean {
  return pdfjsEncrypted === (engineEncryption !== null);
}
