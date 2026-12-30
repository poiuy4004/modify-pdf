// 내용 스트림 문법 오류. 호출하는 쪽이 그 쪽을 "알 수 없음"으로 처리한다.
export class ContentSyntaxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContentSyntaxError";
  }
}
