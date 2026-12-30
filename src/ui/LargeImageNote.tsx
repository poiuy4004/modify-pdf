// 큰 그림 상한(MAX_IMAGE_PIXELS)에 걸린 쪽 위에 겹쳐 놓는 작은 알림(2단계 스펙 5.5, F16). PDF.js 가 그 그림을 그리지 않아
// 비어 보이는 자리가 고장이 아님을 알린다. 쪽 크기·배치를 바꾸지 않는다(쪽 상자 위쪽에 겹친다).
export const LARGE_IMAGE_NOTE_TEXT = "이 쪽의 아주 큰 그림은 화면에 그리지 않았습니다. 파일에는 그대로 있습니다.";

export function LargeImageNote() {
  return (
    <p className="page__large-image" role="note">
      {LARGE_IMAGE_NOTE_TEXT}
    </p>
  );
}
