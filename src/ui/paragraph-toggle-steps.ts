// [문단으로 편집] 단추의 걸음(5단계 D 과제 13 — 검토 I1: 화면 논리를 시험이 닿는 파일로). 첫 화면 번들에 든다(ParagraphToggle.tsx 가 쓴다).
//  - openWith: 조각을 받고 연다. 받지 못하면 loadFailed, 끊기면(언마운트) undefined. 엔진 오류는 조각의 openParagraph 가 문구로 바꾼다.
//  - toggleBlocked·toggleNote: 단추를 막을지와 같은 자리에 보일 문구의 우선순위.

/** 첫 화면의 문단 문구는 이 다섯과 line-entry-rules.ts 의 PARAGRAPH_HOLDS_TEXT 뿐이다(나머지 — 엔진 실패 문구 포함 — 는 조각의 paragraph-text.ts) */
export const TOGGLE_TEXT = {
  toggle: "문단으로 편집",
  busy: "문단을 찾는 중",
  formOn: "양식 채우기를 끄면 문단으로 고칠 수 있습니다.",
  dirty: "고치던 줄을 끝내거나 취소한 뒤 문단으로 편집할 수 있습니다.",
  loadFailed: "문단 편집 화면을 불러오지 못했습니다. 다시 눌러 주세요.",
} as const;


/** 조각을 받고(load) 연다(open). null = 열렸다, 글 = 같은 자리에 보일 문구(빈 글 = 보일 것 없음). 끊겼으면 아무것도 묻지 않고 undefined */
export async function openWith<M>(load: () => Promise<M>, open: (ui: M) => Promise<string | null>, signal: AbortSignal): Promise<string | null | undefined> {
  let ui: M;
  try { ui = await load(); } catch { return signal.aborted ? undefined : TOGGLE_TEXT.loadFailed; }
  if (signal.aborted) return undefined;
  const note = await open(ui);
  return signal.aborted ? undefined : note;
}

/** 막힘: 양식 모드(D23)·고치던 글(초안을 말없이 버리지 않는다)·그 쪽의 줄 정보가 아직 없음(빈 글로 열지 않는다 — 검토 m4) */
export const toggleBlocked = (formOn: boolean, dirty: boolean, infoCount: number): boolean => formOn || dirty || infoCount === 0;

/** 같은 자리의 문구: 양식 > 고치던 글 > 바쁨(스피너가 보일 때만) > 남은 문구. 줄 정보 없음은 문구 없이 막는다(드물고 곧 풀린다) */
// 자리 인자인 까닭: 객체 인자보다 첫 화면이 약 24B 작다(과제 13 검토 반영 때 잼)
export const toggleNote = (formOn: boolean, dirty: boolean, busy: boolean, spin: boolean, note: string): string =>
  formOn ? TOGGLE_TEXT.formOn : dirty ? TOGGLE_TEXT.dirty : busy ? (spin ? TOGGLE_TEXT.busy : "") : note;
