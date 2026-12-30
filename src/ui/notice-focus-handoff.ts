// 넣기 안내(InsertReportNotice)가 내려갈 때 그 안에 있던 포커스를 어디로 보낼지 정하는 순수 기록(과제 0 재검토 R-I1).
// 안내는 보고마다 새 요소로 끼워진다(key=seq — 스스로 읽히게). 그래서 보고가 바뀌면 앞 안내가 내려가고 새 안내가 올라오는데,
// 포커스가 앞 안내 안에 있었으면 body 로 떨어진다. 한 커밋 안에서 React 는 내려가는 요소의 정리(leave)를 올라오는 요소의
// 마운트(take)보다 먼저 부르므로:
//  - 앞 안내가 leave(true) → 새 안내가 take() 로 넘겨받아 제 [닫기]로 포커스를 옮긴다(교체).
//  - 넘겨받는 안내가 없으면(넣기가 시작돼 안내가 걷힘) 한 프레임 뒤 settle(포커스가 body 인가)이 참일 때만 지금 쪽 썸네일로 옮긴다.
//    그사이 다른 코드가 포커스를 옮겼으면(body 가 아니면) 건드리지 않는다.
// [닫기]로 닫을 때는 그 단추가 제 자리(편집 제목)로 보내므로 leave(false) 로 넘긴다.
export class NoticeFocusHandoff {
  private pending = false;

  /** 안내가 내려간다. hadFocus: 그 순간 포커스가 안내 안에 있었다 */
  leave(hadFocus: boolean): void {
    this.pending = hadFocus;
  }

  /** 새 안내가 올라왔다: 앞 안내의 포커스를 넘겨받으면 참(한 번만) */
  take(): boolean {
    const had = this.pending;
    this.pending = false;
    return had;
  }

  /** 내려간 뒤 한 프레임: 넘겨받은 안내가 없고 포커스가 body 로 떨어졌으면 참(한 번만) — 지금 쪽 썸네일로 옮길 때 */
  settle(focusOnBody: boolean): boolean {
    const had = this.pending;
    this.pending = false;
    return had && focusOnBody;
  }
}
