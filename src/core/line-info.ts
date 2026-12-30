// 기존 글 고치기(4단계 A — 스펙 3.3·4·6.2, 계획 D6·D10·D11): 엔진과 화면이 함께 쓰는 줄 정보 타입. 타입은 모두 여기서 선언한다
// (뒤 과제는 더하지 않는다). 줄 묶기 자체는 엔진(src/engine/line-group.ts)이 하고, 읽는 차례(order)는 과제 7 의 linePageInfo 가 정한다.
import { LINE_TAGS, type LineTag, type LineVerdict } from "./line-edits.ts";
import type { LineFormat } from "./line-format.ts";
import type { Color } from "./objects.ts";
import type { ParagraphInfo } from "./paragraph-info.ts";

/**
 * 줄을 고칠 수 없는 까닭(스펙 3.3). 여럿이면 이 차례에서 앞선 것 하나. 조정자 판정으로 더한 둘:
 * overprint: 같은 글자를 거의 같은 자리에 겹쳐 찍은 글자가 든 줄(흉내 굵게·그림자) — 하나만 고치면 다른 것이 그대로 보인다(과제 5 수정 1·2).
 * interleaved: 글자를 멀리 띄워 찍어 그 빈 자리에 다른 줄의 글이 든 줄 — 다시 놓기가 글자를 다른 줄 본문 가운데로 옮긴다(과제 5 수정 2).
 * redacted(5단계 B1 과제 8 — 계획 D25′): 글자의 판정 상자가 **적용된** 가리기 영역에 걸친 줄. 줄 묶기(line-group.ts)는 내지 않고 줄 정보·바꾸기 요청이
 * 적용 영역을 실어 올 때만 엔진(redact-lines.ts)이 덮어쓴다 — 그 줄의 text 는 "" 로 비운다(가린 글이 화면·낭독기로 새지 않게). 다른 까닭보다 앞선다.
 */
export type LineBlock = "redacted" | "form" | "marked-alt" | "vertical" | "rotated" | "no-unicode" | "invisible" | "overprint" | "interleaved" | "no-widths" | "untrusted";
/** 까닭의 앞섬 차례 */
export const LINE_BLOCKS: readonly LineBlock[] = Object.freeze(["redacted", "form", "marked-alt", "vertical", "rotated", "no-unicode", "invisible", "overprint", "interleaved", "no-widths", "untrusted"]);
/**
 * 쪽 수준 까닭: 글자 정보가 없다 / 엔진이 읽지 못했다(content-unwrappable 과 같은 쪽 포함) /
 * 원본 쪽 트리에 같은 쪽 객체가 두 자리 이상이다(한 자리만 고칠 수 없다 — 과제 10 수정 1, 조정자 판정. 화면 문구는 과제 11)
 */
export type PageBlock = "no-text" | "unreadable" | "duplicate-page";
/**
 * 편집을 거절한 까닭(스펙 6.2·2.2). stale 은 화면 전용(엔진은 내지 않는다 — 과제 11 수정 1, 조정자 판정): 판정을 받았지만 그 사이 문서가
 * 바뀌었거나 이력이 받지 않아(끼워 넣는 중 등) 넣지 못했다 — 다시 끝내면 될 수 있다. conflict(D25 — 다시 해도 거절)와 가른다.
 * 서식 거절 다섯(4단계 B 의 D5 넷 + 과제 5 수정 1 의 format-overflow — 사용자가 할 수 있는 일로 나눔): format-color = 원래 채움·획 색이 무늬·모르는 색 공간이라 그 색으로 서식을 쓰거나
 * 되적을 수 없다, format-mode = 글자를 그리는 방식(렌더 모드·채움과 다른 획 불투명도·Type 3 글리프 절차·아주 작은 글자)이 그 서식을 받지 않는다,
 * format-ops = 줄의 내용 짜임(줄 안의 받지 않는 명령 — 크기는 Tm·T*·BT·ET·Tz·'·" 까지(Td·TD 는 받는다 — 과제 5 확장), 가를 수 없는 찍기 명령, 모르는 획 상태, 크기의 펜 보정을
 * 셈할 수 없는 글자)을 서식이 다룰 수 없다, format-check = 서식을 넣은 뒤 다시 읽어 확인(B 의 D10)에 실패했다,
 * format-overflow = 서식(크기)으로 길어진 줄이 같은 기준선의 이웃 줄과 한 줄로 이어졌다(D10 ⑥ 의 다시 묶기로 판별 — D11 넘침의 거절 꼴, 과제 5 수정 1). 경우마다의 목록은 과제 4·5 보고서의
 * 문구 경우 표.
 * tab-break(4단계 B 과제 7 수정 1): 바꾸기(찾아 바꾸기)에서만 낸다 — 줄 글에 탭·줄바꿈(CR·LF) 글자가 있어, 바꾼 글을 입력 칸처럼 거르면(cleanLineText)
 * 바꾸지 않은 그 글자까지 공백이 된다. 그래서 그 줄은 바꾸지 않는다(잘리는 긴 줄은 too-long — 이 까닭은 탭·줄바꿈일 때만). 과제 8 부터 탭 줄의
 * 서식 바꾸기도 화면 흐름이 이 까닭으로 거절한다(line-format-flow.ts — 편집 글에는 그 글자를 둘 수 없다).
 * font-lacks(4단계 C 과제 4 — D25): 고른 글꼴에 그 글자가 없거나 윤곽이 비었다(char), glyph-type3: 이 줄의 글꼴(Type 3)에는 새 글자를 넣을 수 없다.
 * 글꼴 파일 자체의 거절은 엔진이 내지 않으므로 여기에 없다(화면 쪽 FontFileRefusal·FontEmbedRefusal).
 * image-overlap(5단계 A 과제 3 — 계획 개정 1 D12′): 이 줄의 글 패치가 같은 쪽의 고친 그림(그림 편집의 패치)과 겹친다. 글 판정 요청이 그 쪽의 그림 편집을 실어 올 때만 낸다.
 * format-empty(4단계 B 과제 8 수정 1 — 화면 전용, 엔진은 내지 않는다): 글을 모두 지운 줄에 서식을 바꾸려 했다(D1 — 빈 글에는 서식을 둘 수 없다)
 */
export type LineRefusal =
  | "print-mismatch" | "blocked" | "too-long" | "glyph-missing" | "ligature" | "quote-op" | "mixed-state" | "bad-layout" | "readback" | "verify" | "conflict"
  | "format-color" | "format-mode" | "format-ops" | "format-check" | "format-overflow"
  | "tab-break"
  | "format-empty"
  | "stale"
  | "replace-limit"
  | "font-lacks" | "glyph-type3"
  | "image-overlap";

/**
 * 조각(폰트 사전) 하나의 신원과 꼴 정보(4단계 C — D20). key: 간접 사전이면 `${원본 번호}:${참조 "N G"}`, 아니면 판정할 수 없는 열쇠.
 * judgeable = 내장 + 간접 사전 + Type 3 아님(윤곽은 판정 워커가 읽는다)
 */
export interface FontSlot {
  readonly key: string;
  readonly baseName: string;
  readonly embedded: boolean;
  readonly kind: "type0" | "truetype" | "type1" | "type3";
  readonly serif: boolean | null;
  readonly bold: boolean | null;
  readonly judgeable: boolean;
}
/** glyph-missing 의 쓸 거리(D20): 그 조각에 없는 글자들 */
export interface GlyphNeed { readonly slot: FontSlot; readonly chars: readonly string[] }

export interface LineInfo {
  readonly line: number;
  readonly print: string;
  /** 지금 글(편집이 있으면 편집 값의 글, 없으면 원본) */
  readonly text: string;
  /** 지금 모습의 상자 [x0, y0, x1, y1](PDF 기본 좌표). 줄 전부를 지웠으면 원본 상자 */
  readonly box: readonly [number, number, number, number];
  /**
   * 지금 모습의 잉크 상자(4단계 B 과제 12b): box ∪ 글자마다의 글리프 윤곽 경계 — 결합 글자·꼬리처럼 전진폭 밖에 그려지는 잉크까지.
   * "이 편집이 그리는 곳"(화면의 입력 칸 가리개·줄 강조·표시, 검증의 편집 상자)만 쓴다. 맞힘·차례 등 조판은 box
   */
  readonly ink: readonly [number, number, number, number];
  /** 줄 글자 모두의 윤곽을 읽었는가(false 면 읽지 못한 글자 자리는 box 로 대신했다 — 내장 안 된 폰트 등) */
  readonly inkKnown: boolean;
  /** 읽는 차례(0부터 — D6) */
  readonly order: number;
  readonly block: LineBlock | null;
  /** 줄 첫 글자의 유효 크기(pt)와 폰트 이름(꼬리표 뺀 것) */
  readonly size: number;
  readonly fontName: string;
  /** 이 줄에 걸린 편집의 갈래(없으면 null — 편집이 없다) */
  readonly verdict: LineVerdict | null;
  /** 줄 상자가 원본 쪽의 링크·주석 상자와 겹친다 */
  readonly overAnnots: boolean;
  /**
   * 원본 줄 첫 글자의 채움색(4단계 B 의 D12): DeviceGray·DeviceRGB·DeviceCMYK 와 그런 갈래로 풀리는 이름 색 공간이면 `#rrggbb`,
   * 무늬·Separation 등 말할 수 없으면 null
   */
  readonly fill: Color | null;
  /** 이 줄 편집의 서식(없으면 null — 4단계 B 과제 6 이 채운다) */
  readonly format: LineFormat | null;
  /** 이 줄이 든 받아진 문단 편집의 첫 줄 번호(5단계 D — 줄 정보 요청이 문단 편집을 실어 올 때, 문단 편집에 든 줄에만. 없으면 키가 없다) */
  readonly paragraph?: number;
}
export interface LinePageInfo {
  readonly lines: readonly LineInfo[]; readonly block: PageBlock | null;
  /** 그 쪽의 받아진(그대로가 아닌) 문단 편집(5단계 D — 줄 정보 요청이 문단 편집을 실어 올 때만. 없으면 키가 없다) */
  readonly paragraphs?: readonly ParagraphInfo[];
}

export type LineJudgement =
  /**
   * unchanged: 새 글이 원본과 같다(편집이 사라진다).
   * text: 친 글의 공백(U+0020) 연속·앞뒤가 다시 읽으면 접혀 남는 글이 다를 때만 — 실제로 남는 글(접은 글). 판정은 이 글의 것이다.
   * 화면은 이것이 있으면 이 글을 편집 값으로 저장한다(저장 때 다시 계산하는 글과 판정 글이 같게 — 과제 8 보강 4)
   */
  | {
    readonly ok: true; readonly verdict: LineVerdict; readonly unchanged: boolean; readonly text?: string;
    /**
     * 판정 답(line-judge)에만 — 새 글자를 넣은 바탕 조각과 그 글자(과제 11 수정 2 I2). 고른 글꼴을 견준 적 없는 조각에 새 글자가 들어갔는지 화면이
     * 본다(D19). 저장하는 판정 값(LineVerdict)·줄 정보에는 없다
     */
    readonly addedSlots?: readonly GlyphNeed[];
  }
  /**
   * needs: glyph-missing 일 때 어느 조각에 어느 글자가 없는지(D20 — 화면이 판정할 조각·대체를 엔진에 다시 묻지 않고 정한다). glyph-type3 은 싣지 않는다.
   * char: glyph-missing·font-lacks 일 때 그 글자. block: blocked 일 때 그 줄의 까닭 — block 없는 blocked = 쪽 수준 까닭(같은 쪽 line-info 의 block,
   * 예: duplicate-page). 화면 문구는 호출자가 그 쪽 까닭을 넘겨 고른다(app/line-text.ts refusalText — 과제 11)
   */
  | { readonly ok: false; readonly reason: LineRefusal; readonly block?: LineBlock; readonly char?: string; readonly needs?: readonly GlyphNeed[] };

/** 읽는 차례로 정렬한 줄(order 오름차순). 입력은 바꾸지 않는다 */
export function inReadingOrder(lines: readonly LineInfo[]): LineInfo[] {
  return [...lines].sort((a, b) => a.order - b.order);
}

/** 갈래를 정해진 차례(LINE_TAGS)로 늘어놓은 새 배열 — 문구를 늘 같은 차례로 보이게 */
export function tagsLabelOrder(tags: readonly LineTag[]): LineTag[] {
  return LINE_TAGS.filter((t) => tags.includes(t));
}
