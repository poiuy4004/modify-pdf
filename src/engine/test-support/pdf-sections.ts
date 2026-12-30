// 시험 전용: 객체 본문을 받아 교차 참조 구역(표·교차 참조 스트림·hybrid)을 손으로 짜는 도구.
// 같은 번호 객체의 정의 여러 개, 증분 갱신, 객체 스트림 안 객체처럼 pdf-lib 의 저장으로는 만들 수 없는 배치를 만든다.
// 글자 하나 = 바이트 하나(latin1)로 다룬다. 바이트로 바꾸는 것은 adversarial-encrypt.ts 의 textToBytes.
import { deflateSync } from "node:zlib";

export type ObjBody = readonly [num: number, body: string];

export interface SectionSpec {
  /** 파일에 그대로 놓을 객체들 */
  readonly objs: readonly ObjBody[];
  /** 객체 스트림 하나(필터 없음)에 넣을 객체들과 그 스트림 번호. 교차 참조 스트림·hybrid 구역에서만 */
  readonly packed?: { readonly num: number; readonly objs: readonly ObjBody[] };
  readonly xref: "table" | "stream" | "hybrid";
  /** 트레일러(또는 교차 참조 스트림 사전)에 더할 항목 글. /Size·/Prev 는 여기서 붙인다 */
  readonly trailer: string;
  readonly size: number;
  /** 교차 참조 스트림 객체의 번호(stream·hybrid) */
  readonly xrefNum?: number;
  /** 교차 참조 스트림을 PNG 예측(Up) + FlateDecode 로 쓴다(실제 문서에 흔한 꼴) */
  readonly predicted?: boolean;
}

export interface Written {
  readonly text: string;
  /** 이 구역의 startxref 값 */
  readonly xrefAt: number;
}

export const PDF_HEAD = "%PDF-1.7\n%\xe2\xe3\xcf\xd3\n";

const pad = (n: number, w: number) => String(n).padStart(w, "0");
const obj = (num: number, body: string) => `${num} 0 obj\n${body}\nendobj\n`;

type Entry = readonly [type: number, f2: number, f3: number];

const ROW = 7;

/** 줄마다 PNG Up 필터(2)로 예측하고 압축한다 */
function predictUp(rows: string): string {
  let out = "";
  for (let r = 0; r < rows.length; r += ROW) {
    out += "\x02";
    for (let i = 0; i < ROW; i++) {
      const up = r >= ROW ? rows.charCodeAt(r - ROW + i) : 0;
      out += String.fromCharCode((rows.charCodeAt(r + i) - up) & 0xff);
    }
  }
  return String.fromCharCode(...deflateSync(Uint8Array.from(out, (c) => c.charCodeAt(0))));
}

/** 교차 참조 스트림 객체(W [1 4 2], 항목마다 /Index 한 쌍). 필터 없음, 또는 predicted 면 PNG 예측 + FlateDecode */
function xrefStream(num: number, at: number, entries: Map<number, Entry>, dictExtra: string, predicted = false): string {
  const all = new Map(entries).set(num, [1, at, 0]);
  const nums = [...all.keys()].sort((a, b) => a - b);
  let rows = "";
  for (const n of nums) {
    const [t, f2, f3] = all.get(n) ?? [0, 0, 0];
    rows += String.fromCharCode(t, (f2 >>> 24) & 255, (f2 >>> 16) & 255, (f2 >>> 8) & 255, f2 & 255, (f3 >>> 8) & 255, f3 & 255);
  }
  const index = nums.map((n) => `${n} 1`).join(" ");
  const body = predicted ? predictUp(rows) : rows;
  const filter = predicted ? `/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns ${ROW} >> ` : "";
  return `${num} 0 obj\n<< /Type /XRef /Index [${index}] /W [1 4 2] ${filter}/Length ${body.length} ${dictExtra} >>\nstream\n${body}\nendstream\nendobj\n`;
}

function table(entries: Map<number, Entry>, withZero: boolean): string {
  let out = "xref\n";
  if (withZero) out += "0 1\n0000000000 65535 f \n";
  for (const n of [...entries.keys()].sort((a, b) => a - b)) {
    const [, offset] = entries.get(n) ?? [0, 0, 0];
    out += `${n} 1\n${pad(offset, 10)} 00000 n \n`;
  }
  return out;
}

/**
 * text 뒤에 구역 하나를 덧붙인다. prev 가 있으면 /Prev 로 잇는다(증분 갱신). 첫 구역이면 text 는 PDF_HEAD.
 * hybrid: 객체 스트림 항목만 담은 교차 참조 스트림을 먼저 쓰고, 표의 트레일러가 /XRefStm 으로 가리킨다.
 */
export function appendSection(text: string, spec: SectionSpec, prev: number | null): Written {
  let out = text;
  const top = new Map<number, Entry>();
  const compressed = new Map<number, Entry>();
  for (const [n, body] of spec.objs) {
    top.set(n, [1, out.length, 0]);
    out += obj(n, body);
  }
  if (spec.packed) {
    let header = "";
    let data = "";
    spec.packed.objs.forEach(([n, body], i) => {
      header += `${n} ${data.length} `;
      data += `${body}\n`;
      compressed.set(n, [2, spec.packed?.num ?? 0, i]);
    });
    const content = `${header}\n${data}`;
    top.set(spec.packed.num, [1, out.length, 0]);
    out += obj(spec.packed.num, `<< /Type /ObjStm /N ${spec.packed.objs.length} /First ${header.length + 1} /Length ${content.length} >>\nstream\n${content}\nendstream`);
  }
  const prevText = prev === null ? "" : ` /Prev ${prev}`;
  const tail = `${spec.trailer} /Size ${spec.size}${prevText}`;
  if (spec.xref === "table") {
    if (compressed.size > 0) throw new Error("표 구역에는 객체 스트림을 둘 수 없습니다");
    const at = out.length;
    out += `${table(top, prev === null)}trailer\n<< ${tail} >>\nstartxref\n${at}\n%%EOF\n`;
    return { text: out, xrefAt: at };
  }
  const xrefNum = spec.xrefNum ?? spec.size - 1;
  if (spec.xref === "stream") {
    const at = out.length;
    const entries = new Map([...top, ...compressed]);
    if (prev === null) entries.set(0, [0, 0, 65535]);
    out += `${xrefStream(xrefNum, at, entries, tail, spec.predicted)}startxref\n${at}\n%%EOF\n`;
    return { text: out, xrefAt: at };
  }
  // hybrid: 객체 스트림 쪽 항목은 교차 참조 스트림에, 나머지는 표에
  const stmAt = out.length;
  out += xrefStream(xrefNum, stmAt, compressed, `/Size ${spec.size}`);
  const at = out.length;
  out += `${table(top, prev === null)}trailer\n<< ${tail} /XRefStm ${stmAt} >>\nstartxref\n${at}\n%%EOF\n`;
  return { text: out, xrefAt: at };
}
