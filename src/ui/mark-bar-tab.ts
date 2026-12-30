// 글자 표시 막대(MarkBar)로 가는 Tab(3단계 과제 16 브라우저 확인): 막대는 포커스를 빼앗지 않으므로, 선택이 있는 문서 영역에서 Tab 을
// 누르면 막대 단추로 간다. 가로채는 것은 포커스가 문서 영역 자체(마우스로 글을 고른 뒤의 자리)에 있을 때뿐이다 — 머리 단추·
// 썸네일·속성 패널·body 에서의 Tab 까지 가로채면 선택이 남아 있는 동안 어디서 Tab 을 눌러도 막대로 끌려와 그 밖으로 나갈 수 없다
// (키보드 덫 — 막대는 차례의 끝이라 막대에서 Tab 하면 body 로 떨어지고, body 를 가로채면 다시 막대다. 브라우저 확인에서 발견).
// 막대 안의 Tab·Shift+Tab 은 브라우저 차례를 따른다(막대는 문서 영역 다음 차례에 있다). 입력란·대화 상자 확인은 부르는 쪽이 한다.

interface TabKey {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly defaultPrevented: boolean;
}

/** 이 키를 막대로 보낼까. target: 지금 포커스(키 사건의 대상) */
export function tabGoesToBar(e: TabKey, target: { matches(selector: string): boolean } | null): boolean {
  if (e.key !== "Tab" || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || target === null) return false;
  return target.matches("[data-doc-pane]");
}
