// 시험 전용(5단계 C 과제 9): 화면과 같은 해석기(PDF.js legacy)가 양식 칸 값을 어떻게 읽는지(Node 전용, 본 코드에서 가져오지 않는다).
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { Reloaded } from "./form-session-fill.ts";

export interface PdfjsFieldObject { readonly value?: unknown; readonly exportValues?: unknown }

/** getFieldObjects(): 칸 이름 → 객체 목록(첫 항목은 부모 {} 일 수 있다). 칸 정보가 없으면 빈 Map */
export async function pdfjsFieldObjects(r: Reloaded): Promise<Map<string, PdfjsFieldObject[]>> {
  const task = getDocument({ data: r.bytes.slice(), verbosity: 0 });
  try {
    const objs = await (await task.promise).getFieldObjects();
    return new Map((objs === null ? [] : [...objs]) as [string, PdfjsFieldObject[]][]);
  } finally {
    await task.destroy();
  }
}
