// 내용 판의 가리기 구간 읽기(content-key.ts 에서 분리 — 5단계 C 과제 3 고침, 전역 규칙의 120줄 기준). content-key.ts 가 다시 내보낸다.

/**
 * 내용 판의 가리기 구간("_r" 뒤 — appliedKey). 적용된 영역이 없는 판은 "". 가린 쪽의 화면이 같은 적용 영역을 담은 미리보기만 쓰는지
 * 견줄 때 쓴다(5단계 B1 과제 10 — 약속 ⑩·D24).
 * 실패하면 닫힌다(과제 10 수정 1 — 검토 Minor 2): contentKey 가 내는 꼴은 "<개체>", "<개체>_<글>", "<개체>_<글>_i<그림>",
 * "<개체>_<글>_i<그림>_r<가리기>", "<개체>_<글>_i<그림>_r<가리기>_s<지우기>", 거기에 "_f<양식>" 이 붙은 여섯째 꼴 여섯뿐이고 구간 값에는 "_" 가 없다(content-key.test.ts 가 고정).
 * 다섯째 꼴은 "<r 뒤>_<s 구간>" 을 돌려준다(늘 비지 않음 — 지우기만 걸린 쪽도 가린 쪽, 5단계 B3 D25 ③). 이 꼴로 읽지 못하는 판(구간이 늘었거나
 * 값에 "_" 가 들어갔다)은 판 전체를 가리기 구간으로 돌려준다 — 가린 쪽으로 다뤄 원본으로 돌아가지 않고, 같은 판의 미리보기만 쓴다.
 * 여섯째 꼴(5단계 C D5)은 "_f…" 를 떼고(채움은 가린 쪽이 아니다) 비어 있는 꼬리 구간을 걷어 앞 꼴로 읽는다. "f" 뒤가 빈 여섯째 구간은 판 전체.
 * 끝에서 "_r" 를 찾지 않는 까닭: 글 편집 일련번호(36진)는 "r" 로 시작할 수 있어 "1_r5"(글 편집만)를 가린 쪽으로 잘못 읽는다
 */
export function redactPartOf(content: string): string {
  const stripped = withoutFormPart(content);
  return stripped === null ? content : redactPartOfFive(stripped);
}

/** 여섯째 꼴이면 "_f…" 를 떼고 비어 있는 꼬리 구간을 앞 꼴 규칙대로 걷는다(5단계 C D5). 여섯째 꼴이 아니면 그대로. 읽지 못하는 판은 null */
function withoutFormPart(content: string): string | null {
  const parts = content.split("_");
  if (parts.length !== 6) return content;
  if (!parts[5]!.startsWith("f") || parts[5]!.length < 2) return null;
  let head = parts.slice(0, 5);
  if (head[4] === "") head = head.slice(0, 4);
  if (head.length === 4 && head[3] === "r") head = head.slice(0, 3);
  if (head.length === 3 && head[2] === "i") head = head.slice(0, 2);
  if (head.length === 2 && head[1] === "") head = head.slice(0, 1);
  return head.join("_");
}

function redactPartOfFive(content: string): string {
  const parts = content.split("_");
  if (parts.length <= 2) return "";
  if (!parts[2]!.startsWith("i")) return content;
  if (parts.length === 3) return "";
  const r = parts[3]!;
  if (parts.length === 5) return r.startsWith("r") && parts[4]!.startsWith("s") && parts[4]!.length > 1 ? `${r.slice(1)}_${parts[4]}` : content;
  return parts.length === 4 && r.startsWith("r") && r.length > 1 ? r.slice(1) : content;
}
