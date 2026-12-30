// 시험 전용(5단계 C 과제 1): 양식 시험 문서의 명세와 칸 이름 상수(form-docs.ts 가 다시 내보낸다).

export interface FormDocSpec {
  /** 쪽 수(기본 2) */ readonly pages?: number;
  /** 혼합 XFA(/XFA 배열) 를 달지 */ readonly xfa?: boolean;
  /** /NeedsRendering 참(순수 XFA) */ readonly dynamicXfa?: boolean;
  /** 서명 칸을 더할지 */ readonly signature?: boolean;
  /** /Parent 순환을 심을지 */ readonly cycle?: boolean;
  /** 같은 전체 이름의 끝 칸 둘 */ readonly duplicate?: boolean;
  /** person.name 아이의 /Parent 를 뺀다(pdf-lib 상속이 던지는 꼴) */ readonly orphan?: boolean;
  /** /XFA 만 있고 /Fields [] (흔한 순수 XFA) */ readonly xfaOnly?: boolean;
  /** gender 의 /Kids 맨 앞에 어느 쪽 /Annots 에도 없는 위젯 하나 */ readonly strayKid?: boolean;
  /** 쪽 1 에 쪽 내용으로 찍은 말(B3 시험용 — /Widths 있는 글꼴로) */ readonly plantText?: string;
  /** 켬 이름이 겹치는 비unison 라디오 "dupgroup"(Ff 32768, 켬 이름 A·B·A)을 쪽 2 에 더한다 */ readonly dupRadio?: boolean;
  /** AcroForm /NeedAppearances true */ readonly needAppearances?: boolean;
  /** /AP 없고 /V 있는 글 칸 하나(이름 "bare", 쪽 1 — 값이 있어 뷰어가 그려 보였을 칸) */ readonly bareWidget?: boolean;
}

export const FIELD = {
  single: "person.name", multi: "memo", memoAuto: "memo0", comb: "zip", maxlen: "code", auto: "auto", check: "agree", radio: "gender", radioOpt: "plan",
  combo: "city", list: "langs", readOnly: "fixed", required: "phone", script: "total", helv: "helv", embedded: "embedded", korean: "korean", rotated: "rotated", listKo: "blood",
} as const;

/** spec.dupRadio 가 켜질 때만 있는 칸 이름(FIELD 는 기본 문서의 모든 칸이라 따로 둔다) */
export const DUP_RADIO = "dupgroup";
