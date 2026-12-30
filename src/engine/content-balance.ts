// 기존 쪽 내용의 "열린 것" 세기(감싸기 — page-append.ts, 2단계 굳히기와 3단계 개체 써넣기가 함께 쓴다).
// 내용이 끝날 때 열려 있는 것 — 그래픽 상태(q), 글자 개체(BT), 표시 내용(BMC/BDC), 호환 구역(BX) — 을 열린 차례대로 기억해,
// 덧붙이는 꼬리에서 그 역순으로 닫는다(Q·ET·EMC·EX). 닫기 연산은 같은 종류의 **가장 최근에 열린 것**을 닫는다(뷰어의 짝 맞추기와
// 같다 — q/Q 는 그래픽 상태 더미, BMC·BDC/EMC 는 표시 내용 더미가 따로다). 그래서 q 와 BDC 가 엇갈려 닫혀도(q BDC Q …) 남은 것과
// 그 열린 차례를 정확히 안다. 공백 없이 붙은 연산자(BDCq)는 PDF.js 렉서처럼 나눠 센다(pdfjs-command-split.ts). 짝 없는 닫기: Q 는 앞에 붙이는 우리 q 를 꺼내므로 그 자리를 기억해 지운 사본으로 바꾸고(withoutExcessQ),
// ET·EMC·EX 는 우리가 앞에 여는 것이 q 뿐이라 덧붙인 내용에 닿지 않으므로 그대로 둔다(뷰어도 무시한다).
// 내용이 문자열·사전·인라인 그림 한가운데에서 끝나는 등 읽지 못하면 null — 감싸기를 보장할 수 없다.
import { PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { iterateContentOps } from "./content-tokens.ts";
import { splitLikePdfjs } from "./pdfjs-command-split.ts";
import { decodeCapped } from "./scan-decode.ts";
import { PRUNE_STREAM_BYTE_LIMIT } from "./build-walk-budget.ts";

export interface Balance {
  /** 기존 내용 뒤에 적을 닫기 연산(열린 차례의 역순). 앞에 붙인 우리 q 를 닫는 마지막 Q 는 들지 않는다 */
  readonly closing: readonly string[];
  /** 넘치는 Q 가 있는 스트림(차례) → 풀린 내용과 그 Q 들의 바이트 자리 */
  readonly excess: ReadonlyMap<number, { readonly bytes: Uint8Array; readonly at: readonly number[] }>;
}

type Kind = "q" | "BT" | "MC" | "BX";
const OPENS: ReadonlyMap<string, Kind> = new Map([["q", "q"], ["BT", "BT"], ["BMC", "MC"], ["BDC", "MC"], ["BX", "BX"]]);
const CLOSES: ReadonlyMap<string, Kind> = new Map([["Q", "q"], ["ET", "BT"], ["EMC", "MC"], ["EX", "BX"]]);
const CLOSE_OP: Readonly<Record<Kind, string>> = { q: "Q", BT: "ET", MC: "EMC", BX: "EX" };

/** 짝 없는 Q 의 자리: 그 Q 가 든 스트림 차례·풀린 바이트·그 안 자리 */
type Place = (at: number) => { readonly k: number; readonly bytes: Uint8Array; readonly at: number } | undefined;

/**
 * 바이트 덩어리들을 차례로 읽어 센다(하나씩 셈은 스트림마다, 이어 붙여 셈은 한 번). 종류마다 따로 쌓은 더미에 열린 순번을 넣어
 * 닫기는 그 종류 더미에서 꺼낸다(상수 시간 — 한 줄에서 lastIndexOf·splice 로 지우면 열린 것이 많을 때 제곱 시간이다, 재검토 M2).
 * 남은 것은 끝에 순번으로 합쳐 열린 차례를 되살린다.
 */
class BalanceCounter {
  private readonly stacks: Readonly<Record<Kind, number[]>> = { q: [], BT: [], MC: [], BX: [] };
  private sequence = 0;
  private readonly excess = new Map<number, { bytes: Uint8Array; at: number[] }>();

  /** 읽지 못하면 던진다 */
  feed(bytes: Uint8Array, place: Place): void {
    for (const op of iterateContentOps(bytes, { spans: true })) {
      // 공백 없이 붙은 낱말(BDCq 등)은 PDF.js 렉서처럼 나눠 센다(재검토 M1). 그렇게 셀 수 없는 꼴이면 읽지 못함
      const pieces = splitLikePdfjs(op.op);
      if (pieces === null) throw new RangeError(`PDF.js 와 같게 나눌 수 없는 붙은 연산자: ${op.op}`);
      const start = (op.end as number) - op.op.length;
      for (const piece of pieces) this.count(piece.op, start + piece.at, place);
    }
  }

  private count(word: string, at: number, place: Place): void {
    const opened = OPENS.get(word);
    if (opened !== undefined) {
      this.stacks[opened].push(this.sequence++);
      return;
    }
    const closed = CLOSES.get(word);
    if (closed === undefined || this.stacks[closed].pop() !== undefined || closed !== "q") return;
    const p = place(at);
    if (p === undefined) throw new RangeError("짝 없는 Q 의 자리를 매기지 못함");
    const e = this.excess.get(p.k) ?? { bytes: p.bytes, at: [] };
    e.at.push(p.at);
    this.excess.set(p.k, e);
  }

  result(): Balance {
    const left: [number, Kind][] = [];
    for (const kind of Object.keys(this.stacks) as Kind[]) for (const n of this.stacks[kind]) left.push([n, kind]);
    left.sort((a, b) => b[0] - a[0]);
    return { closing: left.map(([, kind]) => CLOSE_OP[kind]), excess: this.excess };
  }
}

/** 내용 스트림 하나를 푼다(상한 PRUNE_STREAM_BYTE_LIMIT — 넘거나 풀지 못하면 던진다). page-content.ts 도 같은 상한으로 쓴다 */
export const decodeContentStream = (s: PDFStream): Uint8Array => {
  const bytes = decodeCapped(s, PRUNE_STREAM_BYTE_LIMIT, undefined, PRUNE_STREAM_BYTE_LIMIT);
  if (bytes.length > PRUNE_STREAM_BYTE_LIMIT) throw new RangeError("내용 스트림이 너무 큼");
  return bytes;
};

/**
 * 기존 쪽 내용(스트림들 — 이어 붙인 한 내용으로 본다)을 스트림마다 따로 읽어 센 균형. 읽지 못하면(문법 오류·너무 큼·풀기 실패) null
 */
export function contentBalance(streams: readonly PDFObject[]): Balance | null {
  try {
    const counter = new BalanceCounter();
    streams.forEach((s, k) => {
      if (!(s instanceof PDFStream)) return;
      const bytes = decodeContentStream(s);
      counter.feed(bytes, (at) => ({ k, bytes, at }));
    });
    return counter.result();
  } catch {
    return null;
  }
}

/**
 * 스트림을 풀어 "\n" 으로 이어 붙인 한 내용으로 센 균형(뷰어와 같은 해석 — 3단계 사전 실험 (c)·(다), 덧붙임 A1 S3. PDF.js 도
 * 스트림 사이에 "\n" 을 넣어 잇는다). 스트림 경계가 토큰 한가운데에 있는 규격 밖 파일은 하나씩 세면 문법 오류가 난다. 짝 없는 Q 의
 * 자리는 그 Q 가 든 스트림의 풀린 바이트 자리로 되돌려 매긴다(Q 는 한 글자라 경계에 걸치지 않고, 이음 글자는 Q 가 아니다). 읽지 못하면 null
 */
export function joinedBalance(streams: readonly PDFObject[]): Balance | null {
  try {
    const parts: { k: number; bytes: Uint8Array; start: number }[] = [];
    let total = 0;
    streams.forEach((s, k) => {
      if (!(s instanceof PDFStream)) return;
      const bytes = decodeContentStream(s);
      parts.push({ k, bytes, start: total });
      total += bytes.length + 1;
      if (total > PRUNE_STREAM_BYTE_LIMIT) throw new RangeError("내용 스트림이 너무 큼");
    });
    const joined = new Uint8Array(total);
    for (const p of parts) {
      joined.set(p.bytes, p.start);
      joined[p.start + p.bytes.length] = 0x0a;
    }
    const counter = new BalanceCounter();
    counter.feed(joined, (at) => {
      const p = parts.find((x) => at >= x.start && at < x.start + x.bytes.length);
      return p === undefined ? undefined : { k: p.k, bytes: p.bytes, at: at - p.start };
    });
    return counter.result();
  } catch {
    return null;
  }
}

/**
 * 넘치는 Q 를 지운(공백으로 바꾼) 새 스트림으로 바꾼 내용 목록. 뷰어는 넘치는 Q 를 무시하므로 같은 그림이고, 앞에 붙이는 q 하나를
 * 그 Q 가 꺼내 상태(색·좌표)를 되돌리는 일이 없다(검토 I7). 원본 스트림(다른 쪽과 나눠 쓸 수 있다)은 바꾸지 않는다.
 */
export function withoutExcessQ(ctx: PDFContext, list: readonly PDFObject[], bal: Balance): PDFObject[] {
  return list.map((raw, k) => {
    const e = bal.excess.get(k);
    if (e === undefined) return raw;
    const copy = e.bytes.slice();
    for (const at of e.at) copy[at] = 0x20;
    return ctx.register(ctx.flateStream(copy));
  });
}
