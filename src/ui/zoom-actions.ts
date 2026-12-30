/** 배율을 바꾸는 동작(App 이 스토어에 잇는다). 화면 쪽은 이 셋만 부른다 */
export interface ZoomActions {
  /** 사용자가 바꾼 배율(버튼·휠·단축키). 맞춤이 풀린다 */
  change(zoom: number): void;
  /** 맞춤 버튼. 켜진 것을 다시 누르면 끈다 */
  chooseFit(fit: "width" | "page"): void;
  /** 문서 영역이 맞춤으로 계산한 배율 */
  applyFit(zoom: number): void;
}
