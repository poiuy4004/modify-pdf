// 워커가 새로 뜬 뒤 다시 열 원본 목록(바탕 + 끼워 넣은 것들, 연 순서)과 그 암호(스펙 5.1).
// 암호는 메모리에만 두고 로그·오류 메시지에 넣지 않는다. 원본을 버릴 때는 목록에서 빼면서 항목의 암호 칸도 비워,
// 진행 중인 재열기가 그 항목을 쥐고 있어도 암호가 남지 않게 한다.
import type { SourceId } from "../core/doc-state.ts";

export interface RememberedSource {
  readonly sourceId: SourceId;
  password: string | undefined;
}

export class SourceMemory {
  private list: RememberedSource[] = [];
  /** 원본 번호마다 forget 이 불린 횟수. 끼워 넣기가 응답을 기다리는 동안 그 원본을 버렸는지 가린다 */
  private readonly dropMarks = new Map<SourceId, number>();

  /** 차례대로(바탕이 첫째). 바꾸지 않는다 */
  entries(): readonly RememberedSource[] {
    return this.list;
  }

  base(): RememberedSource | undefined {
    return this.list[0];
  }

  isEmpty(): boolean {
    return this.list.length === 0;
  }

  has(entry: RememberedSource): boolean {
    return this.list.includes(entry);
  }

  /** 바탕 문서를 열었다: 목록 전체를 이것 하나로 바꾼다 */
  setBase(sourceId: SourceId, password: string | undefined): void {
    this.clear();
    this.list = [{ sourceId, password }];
  }

  /**
   * 끼워 넣기에 성공했다. 바탕이 없거나, 요청 뒤에 그 원본을 버렸으면(dropMark 가 달라짐) 기억하지 않는다.
   * 같은 번호의 항목이 이미 있으면(다시 읽지 못해 워커에 없던 원본을 다시 끼워 넣음) 옛 항목을 빼고 새 것을 뒤에 둔다.
   */
  add(sourceId: SourceId, password: string | undefined, dropMark: number): void {
    if (this.isEmpty() || this.dropMark(sourceId) !== dropMark) return;
    this.removeInserted(sourceId);
    this.list.push({ sourceId, password });
  }

  dropMark(sourceId: SourceId): number {
    return this.dropMarks.get(sourceId) ?? 0;
  }

  /** 끼워 넣은 원본을 버린다(호출 시점에 바로). 바탕은 여기서 빼지 않는다 */
  forget(sourceId: SourceId): void {
    this.dropMarks.set(sourceId, this.dropMark(sourceId) + 1);
    this.removeInserted(sourceId);
  }

  /** 그 번호의 끼워 넣은 항목을 빼고 암호 칸을 비운다(바탕은 빼지 않는다) */
  private removeInserted(sourceId: SourceId): void {
    this.list = this.list.filter((e, i) => {
      if (i === 0 || e.sourceId !== sourceId) return true;
      e.password = undefined;
      return false;
    });
  }

  /** 재열기에서 화면이 이미 놓은 것으로 밝혀진(reload 가 null) 끼워 넣은 원본 하나를 뺀다 */
  remove(entry: RememberedSource): void {
    if (entry === this.list[0]) return;
    entry.password = undefined;
    this.list = this.list.filter((e) => e !== entry);
  }

  /** 전부 지운다(close·dispose·바탕 열기 실패) */
  clear(): void {
    for (const e of this.list) e.password = undefined;
    this.list = [];
  }
}
