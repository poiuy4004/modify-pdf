// verify:images 자식(image-child.mjs)의 열기 뒤 정규화. 앱은 열 때 늘 정규화본을 받고(editable-source.ts), 정규화가 실패하면 그 문서를
// 보기 전용으로 연다(normalize-failed) — 그림 편집을 할 수 없으니 검증도 열기 실패처럼 까닭을 단 SKIP 으로 끝낸다(5단계 A 최종 검토 앱 M6).

/** session.normalize(sourceId) 를 부른다. 되면 null, 실패하면 { skip: 까닭 } */
export async function normalizeOrSkip(session, sourceId) {
  try {
    await session.normalize(sourceId);
    return null;
  } catch (e) {
    return { skip: `정규화 실패 — 앱은 보기 전용으로 연다(${e instanceof Error ? e.message : String(e)})` };
  }
}
