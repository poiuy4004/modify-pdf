// 시험 전용(5단계 C 과제 10): 암호 건 양식 문서와, 칸 하나의 채우기가 쓰기 단계에서 던지게 하는 대리(개정 2 N1 failField).
import { PDFDocument } from "@cantoo/pdf-lib";
import type { PDFDict, PDFName, PDFObject } from "@cantoo/pdf-lib";
import { FORM_FILL_DEPS } from "../form-fill-one.ts";
import { N } from "../pdf-name.ts";
import { OPEN_PASSWORD } from "./adversarial-encrypt.ts";

export { OPEN_PASSWORD };

/** 양식 문서 바이트에 열기 암호를 건 사본(fixtures.ts encryptFixture 와 같은 꼴 — 그쪽은 파일 이름만 받는다) */
export async function encryptedFormDoc(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  doc.encrypt({ userPassword: OPEN_PASSWORD, ownerPassword: "owner-0000" });
  return doc.save({ rewrite: true });
}

/** 위젯 사전의 다음 /AP 쓰기 한 번을 던지게 한다(그 뒤에는 원래대로 — 되돌리기가 /AP 를 다시 쓸 수 있게) */
function throwOnceOnAp(dict: PDFDict): void {
  const own = dict as unknown as { set: (k: PDFName, v: PDFObject) => void };
  const original = own.set;
  own.set = function (k, v) {
    if (k === N("AP")) {
      own.set = original;
      throw new Error("시험: 쓰기 단계 실패");
    }
    return original.call(this, k, v);
  };
}

/**
 * name 칸의 fillTextLike 가 글꼴을 넣고 /DR 에 등록하고 모양 스트림까지 등록한 **뒤**(첫 위젯의 /AP 쓰기에서) 던지게 하고 run 을 돈다.
 * name 이 없으면 run 만. 끝나면 대리를 되돌린다
 */
export async function failingField<T>(name: string | undefined, run: () => Promise<T>): Promise<T> {
  if (name === undefined) return run();
  const real = FORM_FILL_DEPS.fillTextLike;
  FORM_FILL_DEPS.fillTextLike = (pdf, acro, walked, field, value, widgets, fonts) => {
    if (walked.name === name && widgets[0] !== undefined) throwOnceOnAp(widgets[0].w.dict);
    return real(pdf, acro, walked, field, value, widgets, fonts);
  };
  try {
    return await run();
  } finally {
    FORM_FILL_DEPS.fillTextLike = real;
  }
}
