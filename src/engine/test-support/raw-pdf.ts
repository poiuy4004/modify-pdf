// 시험 전용: 객체 번호 → 본문으로 교차 참조 표 하나짜리 문서를 날바이트로 짓는다(pdf-lib 저장으로는 만들 수 없는 읽지 못할 객체·
// 짝 안 맞는 구조를 그대로 넣기 위해). 글자 하나 = 바이트 하나(latin1).
import { textToBytes } from "./adversarial-encrypt.ts";

/** 객체 본문: 그대로 적을 글, 또는 스트림(사전 항목 글과 데이터 — /Length 는 붙여 준다) */
export type RawObj = string | { readonly dict: string; readonly data: string };

/** objs 를 번호 차례로 적고 교차 참조 표·트레일러(/Size /Root 1 0 R 와 trailerExtra)를 붙인다 */
export function rawPdf(objs: Readonly<Record<number, RawObj>>, trailerExtra = ""): Uint8Array {
  let t = "%PDF-1.7\n%\xe2\xe3\xcf\xd3\n";
  const off: number[] = [];
  const max = Math.max(...Object.keys(objs).map(Number));
  for (let n = 1; n <= max; n++) {
    const o = objs[n];
    if (o === undefined) continue;
    off[n] = t.length;
    t += `${n} 0 obj\n${typeof o === "string" ? o : `<< ${o.dict} /Length ${o.data.length} >>\nstream\n${o.data}\nendstream`}\nendobj\n`;
  }
  const x = t.length;
  t += `xref\n0 ${max + 1}\n0000000000 65535 f \n`;
  for (let n = 1; n <= max; n++) t += off[n] === undefined ? "0000000000 65535 f \n" : `${String(off[n]).padStart(10, "0")} 00000 n \n`;
  return textToBytes(`${t}trailer\n<< /Size ${max + 1} /Root 1 0 R ${trailerExtra} >>\nstartxref\n${x}\n%%EOF\n`);
}
