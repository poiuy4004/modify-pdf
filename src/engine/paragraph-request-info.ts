// 줄 요청이 쓰는 문단 도우미(5단계 D 과제 10): 줄 정보에 다는 문단 정보(LineInfo.paragraph·LinePageInfo.paragraphs)와 밀어낸 문단 찾기.
// line-requests.ts 가 값으로 쓰므로 그 파일을 import 하지 않는다(고리 없음).
import type { LineInfo, LinePageInfo } from "../core/line-info.ts";
import type { ParagraphInfo } from "../core/paragraph-info.ts";
import type { ParagraphOutcome } from "./paragraph-apply.ts";
import type { ParagraphEditInput } from "./protocol.ts";

/** 문단 판정들 가운데 앞 count 개(이미 받은 것)에 without 에서 받아지던 것이 with 에서 거절된 것이 있는가 */
export const lostParagraph = (withNew: readonly ParagraphOutcome[], without: readonly ParagraphOutcome[], count: number): boolean =>
  withNew.slice(0, count).some((o, i) => !o.ok && without[i]?.ok === true);

/** 받아진(그대로가 아닌) 문단 편집의 정보(받은 차례) */
export function paragraphInfos(inputs: readonly ParagraphEditInput[], outcomes: readonly ParagraphOutcome[]): ParagraphInfo[] {
  return inputs.flatMap((p, i) => {
    const o = outcomes[i];
    return o !== undefined && o.ok && !o.unchanged ? [{ lines: p.lines, box: o.box, flow: o.flow, verdict: o.verdict }] : [];
  });
}

/** 줄 정보에 문단을 단다: 문단 편집에 든 줄마다 paragraph(첫 줄 번호), 쪽에 paragraphs. 받아진 문단이 없으면 info 그대로(같은 객체 — GC16) */
export function withParagraphInfo(info: LinePageInfo, infos: readonly ParagraphInfo[]): LinePageInfo {
  if (infos.length === 0) return info;
  const first = new Map(infos.flatMap((p) => p.lines.map((n) => [n, p.lines[0]!] as const)));
  const lines = info.lines.map((l): LineInfo => {
    const head = first.get(l.line);
    return head === undefined ? l : { ...l, paragraph: head };
  });
  return { ...info, lines, paragraphs: infos };
}
