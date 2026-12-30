// 줄 층(4단계 A 과제 12)의 이름·알림 고르기 — 순수 함수. 문구는 app/line-text.ts 의 것만 쓴다.
import type { LineInfoEntry } from "../app/line-info-store.ts";
import { LINE_BLOCK_TEXT, LINE_TEXT, PAGE_BLOCK_TEXT, layerOpened } from "../app/line-text.ts";
import type { LineInfo } from "../core/line-info.ts";

/** 줄 단추의 이름: 줄의 지금 글(비었으면 "빈 줄", 가린 줄이면 글과 무관하게 "가린 줄" — 5단계 B1 D25′), 고칠 수 없으면 뒤에 까닭 */
export function lineLabel(l: LineInfo): string {
  const text = l.block === "redacted" ? LINE_TEXT.redactedLine : l.text.trim() === "" ? LINE_TEXT.emptyLine : l.text;
  return l.block === null ? text : `${text} — ${LINE_BLOCK_TEXT[l.block]}`;
}

/** 줄 층 자리의 모습: 오류(다시 시도) / 빈 결과(문구) / 정상(줄들). 읽는 중이거나 아직 읽지 않았으면 loading(층 자리에는 아무것도 덮지 않는다) */
export type LayerView =
  | { readonly kind: "loading" }
  | { readonly kind: "failed"; readonly text: string }
  | { readonly kind: "empty"; readonly text: string }
  | { readonly kind: "lines"; readonly lines: readonly LineInfo[] };

export function layerView(entry: LineInfoEntry | undefined): LayerView {
  if (entry === undefined || entry.status === "loading") return { kind: "loading" };
  if (entry.status === "failed") return { kind: "failed", text: entry.reason };
  const { block, lines } = entry.info;
  if (block !== null) return { kind: "empty", text: PAGE_BLOCK_TEXT[block] };
  return lines.length === 0 ? { kind: "empty", text: LINE_TEXT.empty } : { kind: "lines", lines };
}

/** 줄 층을 켰을 때 읽을 상태 알림(줄이 있으면 줄 수와 쓰는 법, 아니면 빈 결과·오류 문구). 읽는 중이면 null */
export function openedNotice(entry: LineInfoEntry | undefined): string | null {
  const v = layerView(entry);
  if (v.kind === "loading") return null;
  return v.kind === "lines" ? layerOpened(v.lines.length) : v.text;
}
