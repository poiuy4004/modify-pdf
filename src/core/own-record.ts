// 번호 → 값 표에 자기 키로 값을 둔다. `record[key] = value` 는 key 가 "__proto__" 이면 표의 프로토타입을 바꾸고
// 자기 키를 만들지 않는다 — 번호가 밖에서 오더라도(붙여넣기 등) 표가 어긋나지 않게 이 함수로만 새 키를 넣는다.

/** record 에 key 를 자기 데이터 속성(열거·쓰기·지우기 가능)으로 둔다 */
export function setOwn<V>(record: Record<string, V>, key: string, value: V): void {
  Object.defineProperty(record, key, { value, enumerable: true, writable: true, configurable: true });
}
