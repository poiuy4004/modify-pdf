// 열린 문서의 안내(문서 영역 위 진단 안내): 1단계 진단 안내(noticesFor) + 엔진이 읽지 못해 빠지는 부분(dropped-objects.ts).
// 쪽 수 안내는 바탕 문서의 쪽 수가 아니라 지금 편집 상태의 쪽 수로 판정한다(설계 결정 15 — 끼워 넣어 권장 쪽 수를 넘으면 안내,
// 지워서 내려가면 사라진다). 진단의 oversize.pages 는 엔진이 연 때(바탕 문서)의 값이라 지금 쪽 수로 다시 정한다.
import { exceedsComfort } from "../core/limits.ts";
import type { OpenDocument } from "./app-store.ts";
import { noticesFor, type Notice } from "./diagnosis-messages.ts";
import { baseSource, pageCountOf } from "./doc-access.ts";
import { droppedObjectsNotice } from "./dropped-objects.ts";

/**
 * 큰 그림 쪽을 세지 못한 안내는 엔진이 연 바탕 문서에만(진단이 있다 = 엔진이 열었다). 끼워 넣은 원본의 같은 안내는 넣을 때의
 * 보고(InsertReport)로 한 번 알린다
 */
export function docNotices(doc: OpenDocument): Notice[] {
  const base = baseSource(doc);
  const pages = pageCountOf(doc);
  const largeImagesUnchecked = doc.diagnosis !== null && base.largeImagePages === null;
  const diagnosis = doc.diagnosis === null ? null : { ...doc.diagnosis, oversize: { ...doc.diagnosis.oversize, pages: exceedsComfort({ pages }).pages } };
  const notices = noticesFor(diagnosis, doc.viewOnly, pages, { largeImagesUnchecked });
  const dropped = droppedObjectsNotice(base.droppedObjects);
  return dropped === null ? notices : [...notices, dropped];
}
