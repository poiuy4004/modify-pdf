// 경로가 축 정렬 사각형 하나인가(5단계 D 과제 16 고침 1 — 조정자 판정 F3): 문단 바탕(D18)으로 빼는 것은 칠한 축 정렬 사각형뿐이라 훑기(redact-scan)가
// 경로 모양을 함께 적는다. 점은 PathBounds 가 넣는 것 그대로(이미 CTM 으로 옮긴 사용자 공간)다.
import type { Point } from "../core/coords.ts";

/** 같은 좌표로 보는 차(pt) — 사용자 공간에서 부동소수 차만 흡수한다 */
const EPS = 1e-3;

export class RectShape {
  private subpaths = 0;
  private curved = false;
  private pts: Point[] = [];
  /** 지금 하위 경로가 닫혔다(h·re) — 다음 l 은 닫힌 시작점에서 새 하위 경로를 연다(PDF 32000-1 8.5.2.1, 고침 2 m1) */
  private closed = false;

  move(p: Point): void {
    this.subpaths++;
    this.pts = [p];
    this.closed = false;
  }

  line(p: Point): void {
    if (this.closed && this.pts.length > 0) {
      this.subpaths++;
      this.pts = [this.pts[0]!];
      this.closed = false;
    }
    this.pts.push(p);
  }

  close(): void {
    this.closed = true;
  }

  curve(): void {
    this.curved = true;
  }

  /** re 의 네 꼭짓점(닫힌 하위 경로 하나) */
  rect(corners: readonly Point[]): void {
    this.subpaths++;
    this.pts = [...corners];
    this.closed = true;
  }

  reset(): void {
    this.subpaths = 0;
    this.curved = false;
    this.pts = [];
    this.closed = false;
  }

  /** 하위 경로 하나, 곡선 없이 네 꼭짓점(끝점이 시작점으로 돌아오면 그것은 빼고 — 칠은 닫지 않은 경로도 닫는다), 변이 가로·세로로 번갈아 놓이고 넓이가 있다 */
  isRect(): boolean {
    if (this.curved || this.subpaths !== 1) return false;
    let q = this.pts;
    if (q.length === 5 && same(q[4]!, q[0]!)) q = q.slice(0, 4);
    if (q.length !== 4) return false;
    const kinds = q.map((a, i) => edgeKind(a, q[(i + 1) % 4]!));
    return kinds.every((k, i) => k !== null && k !== kinds[(i + 1) % 4]);
  }
}

const same = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) <= EPS && Math.abs(a.y - b.y) <= EPS;

/** 변의 방향: 가로(h)·세로(v), 기울었거나 길이가 없으면 null */
function edgeKind(a: Point, b: Point): "h" | "v" | null {
  const h = Math.abs(a.y - b.y) <= EPS, v = Math.abs(a.x - b.x) <= EPS;
  return h && !v ? "h" : v && !h ? "v" : null;
}
