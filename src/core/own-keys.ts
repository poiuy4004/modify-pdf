// 값 검사의 "자기 필드만" 도우미(외부 데이터·클립보드·워커에서 온 값은 타입이 막지 못한다).
// 개체(objects.ts isPageObject)와 글 편집(line-edits.ts isLineEdit)이 함께 쓴다 — 같은 엄격함을 한 곳에서 지킨다.

/** 필드 이름 → 알 수 없는 값(검사 전의 느슨한 꼴) */
export type Loose = Readonly<Record<string, unknown>>;

/** 평범한 객체이고 자기 필드가 keys 를 모두 갖고, 그 밖에는 optional 에 든 것뿐인가(모르는 필드가 있으면 거짓) */
export function hasExactKeys(v: unknown, keys: readonly string[], optional: readonly string[] = []): v is Loose {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const own = Object.keys(v);
  return keys.every((k) => Object.hasOwn(v, k)) && own.every((k) => keys.includes(k) || optional.includes(k));
}
