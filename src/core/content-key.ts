// 쪽의 내용 판(content key, 3단계 계획 설계 결정 15): 그 쪽 개체 목록에서 정하는 문자열.
// 개체가 없으면 "", 있으면 개체 객체마다 붙인 일련번호(36진)를 그리는 순서대로 "." 으로 잇는다.
// 상태가 불변이라 같은 개체 객체면 같은 번호다 — 실행 취소로 돌아간 상태는 예전 키와 같아 미리보기를 다시 만들지 않는다.
// 글자는 [0-9a-z._] 만 쓴다(그림 키의 "@" 구분·미리보기 열쇠의 "#" 구분과 겹치지 않는다).
// 글 편집(4단계 A — 계획 D4): 그 쪽에 글 편집이 있으면 개체 부분 뒤에 "_" + 편집 일련번호(line-edits.ts lineEditSerial)를 "." 로 이은
// 것을 붙인다. 글 편집만 있는 쪽은 "_3.7" 꼴이다. 글자는 [0-9a-z._]. 개체 번호만 읽는 곳은 objectPartOf 로 "_" 앞만 읽는다.
// "" 는 여전히 "원본 쪽 그대로 그린다"는 뜻이다 — 글 편집이 있는 쪽은 개체가 없어도 ""가 아니어서 미리보기로 그린다(스펙 4장).
// 메모는 판에 들지 않는다(과제 16 수정 1회차 — 조정자 판정): 화면 미리보기는 메모를 빼고 그리고(preview-state.ts screenPreviewState —
// 덧붙임 A7) 메모 아이콘은 개체 층이 지금 상태로 덧그린다. 그래서 메모만 있는 쪽은 개체 없는 쪽("" — 원본 그림)과 같고, 메모만 바꾼
// commit 은 판이 그대로라 미리보기 요청·롤백(A12)·덧그리기 판단(A11)이 생기지 않는다. 저장·추출·나누기는 판이 아니라 상태를 그대로 쓴다.
// 그림 편집(5단계 A — 과제 1): 그 쪽에 그림 편집이 있으면 글 편집 부분 뒤에 "_i" + 편집 일련번호(image-edits.ts imageEditSerial)를 "." 로
// 이은 것을 붙인다. 글 편집이 없어도 빈 글 부분을 두어 "<개체>_<글>_i<그림>" 의 세 구간이 늘 "_" 로 갈린다 — 그림만 있는 쪽은 "__i3",
// 글과 그림이 함께면 "1.2_5_i9". 각 구간 안에는 "_" 가 없으므로 첫 "_" 앞이 개체, 둘째 "_" 앞이 글, 그 뒤 "i" 다음이 그림이다.
// 그림 편집이 없는 쪽은 예전 꼴 그대로다(바이트 동일 약속). 글자는 여전히 [0-9a-z._].
// 가리기(5단계 B1 — 개정 1 M3): 그 쪽에 **적용된** 가리기 영역이 있으면 그림 부분 뒤에 "_r" + redactions.ts appliedKey 를 붙인다.
// 이때는 글·그림 부분이 비어도 두어 "<개체>_<글>_i<그림>_r<가리기>" 네 구간이 늘 "_" 로 갈린다 — 영역만 있는 쪽은 "__i_r…".
// 적용하지 않은 영역은 미리보기를 바꾸지 않으므로 판에 들지 않고, 적용된 영역이 없는 쪽은 예전 꼴 그대로다. 글자는 여전히 [0-9a-z._].
// 지우기(5단계 B3 — 계획 D25 ②): 지우기가 효력이 있고 그 쪽을 건드리면(scrubs.ts scrubKeyOn) 가리기 부분 뒤에 다섯째 구간 "_s<f?><a?><해시16>" 을
// 붙인다. 이때도 앞 구간은 비어도 두어 "<개체>_<글>_i<그림>_r<가리기>_s…" 다섯 구간이다 — 적용 영역이 없는 쪽은 "__i_r_s…". 지우기만 걸린 쪽도
// 가린 쪽이다(redactPartOf 가 비지 않음 — 원본을 그리지 않는다). 해시는 말 목록의 동기 FNV-1a 라 말 자체는 판에 들지 않는다(GC29 — 판도 밖에 내지 않는다).
// 양식(5단계 C — D5): 그 쪽에 위젯이 있는 채운 칸이 있으면(form-key.ts formKeyOn) 여섯째 구간 "_f<해시16>" 을 붙인다. 앞 구간은 비어도 두어
// "<개체>_<글>_i<그림>_r<가리기>_<지우기>_f…" 여섯 구간이다 — 채움만 있는 쪽은 "__i_r__f…". 채움은 가린 쪽이 아니다(redactPartOf 가 떼고 읽는다).
// 채움이 없는 쪽은 앞의 다섯 꼴 그대로 바이트가 같다. 값 글은 판에 들지 않는다(GC21).
// 그래서 꼴은 여섯이다(개체·글·그림·가리기·지우기·양식). 양식이 없고 지우기가 없거나 건드리지 않는 쪽의 판은 앞의 네 꼴 그대로 바이트가 같다(약속 16-①). 글자는 여전히 [0-9a-z._].

import { objectsOn, type DocState, type PageId } from "./doc-state.ts";
import { formKeyOn } from "./form-key.ts";
import { imageEditsKey, imageEditsOn } from "./image-edits.ts";
import { lineEditsKey, lineEditsOn } from "./line-edits.ts";
import { paragraphEditsKey, paragraphEditsOn } from "./paragraph-edits.ts";
import { appliedKey, redactionsOn } from "./redactions.ts";
import { redactPartOf } from "./redact-part.ts";
import { scrubKeyOn } from "./scrubs.ts";
import type { PageObject } from "./objects.ts";

// 판의 가리기 구간 읽기는 redact-part.ts(분리 — GC5)에 있고 여기서 다시 내보낸다
export { redactPartOf };

const serials = new WeakMap<PageObject, string>();
let lastSerial = 0;

/** 객체마다 한 번 정해지는 36진 번호(WeakMap). 같은 객체 = 같은 값. 세션 안에서 1부터 늘린다 */
export function objectSerial(o: PageObject): string {
  let serial = serials.get(o);
  if (serial === undefined) {
    lastSerial += 1;
    serial = lastSerial.toString(36);
    serials.set(o, serial);
  }
  return serial;
}

/** 그 쪽의 개체(그리는 순서). layers 에 있는데 objects 에 없는 번호(불변식 위반)는 건너뛴다. asset-usage.ts 도 쓴다 */
export function pageObjectsOf(state: DocState, page: PageId): PageObject[] {
  const out: PageObject[] = [];
  for (const id of objectsOn(state, page)) {
    const o = Object.hasOwn(state.objects, id) ? state.objects[id] : undefined;
    if (o !== undefined) out.push(o);
  }
  return out;
}

/**
 * 쪽의 내용 판: 개체 부분(contentKeyOf) + 글 편집이 있으면 "_" + 편집 일련번호들 + 그림 편집이 있으면 "_i" + 그림 편집 일련번호들
 * (그림이 있으면 글 부분은 비어도 둔다 — 머리 주석) + 적용된 가리기 영역이 있으면 "_r" + appliedKey(앞 구간은 비어도 둔다)
 * + 지우기가 그 쪽을 건드리면 "_" + scrubKeyOn(앞 구간은 비어도 둔다 — 5단계 B3 D25 ②) + 위젯이 있는 채운 칸이 있으면 "_" + formKeyOn
 * (앞 구간은 비어도 둔다 — 5단계 C D5). 모두 없으면 ""
 * 문단 편집(5단계 D — D12): 글 구간에 줄 편집 일련번호 뒤로 `..` 와 `p<번호>` 를 잇는다(줄 일련번호는 36진이라 `p` 로 시작할 수 있어 접두만으론 갈리지 않는다. 줄 편집 키는 빈 원소를 내지 않아 `..` 는 겹치지 않는다). 구간 수는 그대로라 redact-part.ts 는 고치지 않는다(글 구간의 값은 아무도 풀어 읽지 않는다)
 */
export function contentKey(state: DocState, page: PageId): string {
  const objs = contentKeyOf(pageObjectsOf(state, page));
  const lineKey = lineEditsKey(lineEditsOn(state, page)), paraKey = paragraphEditsKey(paragraphEditsOn(state, page));
  const edits = paraKey === "" ? lineKey : `${lineKey}..${paraKey}`; // 5단계 D(D12): ".." 는 줄 편집 키(빈 원소 없음)가 만들 수 없는 경계
  const images = imageEditsKey(imageEditsOn(state, page));
  const redacted = appliedKey(redactionsOn(state, page));
  const scrub = scrubKeyOn(state, page);
  const form = formKeyOn(state, page);
  if (form !== "") return `${objs}_${edits}_i${images}_r${redacted}_${scrub}_${form}`; // 여섯째 꼴(5단계 C D5)
  if (scrub !== "") return `${objs}_${edits}_i${images}_r${redacted}_${scrub}`; // 다섯째 꼴(D25 ②)
  if (redacted !== "") return `${objs}_${edits}_i${images}_r${redacted}`;
  if (images !== "") return `${objs}_${edits}_i${images}`;
  return edits === "" ? objs : `${objs}_${edits}`;
}

/** 내용 판의 개체 부분("_" 앞) */
export function objectPartOf(content: string): string {
  const at = content.indexOf("_");
  return at < 0 ? content : content.slice(0, at);
}

/** 개체 부분: "" 또는 메모가 아닌 개체의 serial 들을 "." 로 이은 것(그리는 순서) */
export function contentKeyOf(objects: readonly PageObject[]): string {
  let out = "";
  for (const o of objects) if (o.kind !== "note") out = out === "" ? objectSerial(o) : `${out}.${objectSerial(o)}`;
  return out;
}
