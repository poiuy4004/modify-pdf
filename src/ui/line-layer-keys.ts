// 줄 층(4단계 A 과제 12, 스펙 5.1)의 키 가르기 — 순수 함수. 차례는 엔진이 정한 읽는 차례(LineInfo.order — 계획 D6)이고, 줄 번호(찍힌
// 차례)와 다르다. 고칠 수 없는 줄에도 포커스는 선다(무엇이 있는지 알 수 있게 — 이름에 까닭이 붙는다). 들어가기만 막는다.
import { inReadingOrder, type LineInfo } from "../core/line-info.ts";

/**
 * 줄 층의 키 이름(4단계 B 과제 10): 라틴 글자가 아닌 자판(한글 두벌식의 P 자리 = "ㅔ")에서도 P 자리 키(code KeyP)는 서식 키다. 대문자 P 도 p.
 * 라틴 글자면 code 를 보지 않는다(Dvorak 등 다른 라틴 배열의 P 자리 키를 해치지 않게)
 */
export function layerKeyOf(key: string, code: string): string {
  if (key === "P") return "p";
  return /^[a-zA-Z]$/.test(key) || code !== "KeyP" ? key : "p";
}

export type LineKeyAction =
  | { readonly kind: "focus"; readonly line: number }
  | { readonly kind: "enter"; readonly line: number }
  /** 서식 묶음(속성 패널)으로 포커스 — 4단계 B 과제 10(D22) */
  | { readonly kind: "format"; readonly line: number }
  | { readonly kind: "leave" }
  | null;

/**
 * 줄 층의 키: ↑·↓ = 읽는 차례의 앞·뒤(끝에서 멈춘다), Home·End = 첫·끝 줄, Enter·F2 = 그 줄로 들어가기(고칠 수 있을 때만), Esc = 줄 층 나가기,
 * P = 속성 패널의 서식 묶음으로(고칠 수 있고 글이 남은 줄만 — 글을 모두 지운 줄에는 서식을 둘 수 없다, D1. 수정 키는 부르는 쪽이 거른다 —
 * 4단계 B 과제 10)
 */
export function lineLayerKey(key: string, lines: readonly LineInfo[], focused: number | null): LineKeyAction {
  if (key === "Escape") return { kind: "leave" };
  const ordered = inReadingOrder(lines);
  if (ordered.length === 0) return null;
  const at = ordered.findIndex((l) => l.line === focused);
  const focusOn = (i: number): LineKeyAction => ({ kind: "focus", line: ordered[i]!.line });
  switch (key) {
    case "ArrowDown":
      return focusOn(at < 0 ? 0 : Math.min(at + 1, ordered.length - 1));
    case "ArrowUp":
      return focusOn(at < 0 ? 0 : Math.max(at - 1, 0));
    case "Home":
      return focusOn(0);
    case "End":
      return focusOn(ordered.length - 1);
    case "Enter":
    case "F2": {
      const line = at < 0 ? null : ordered[at]!;
      return line !== null && line.block === null ? { kind: "enter", line: line.line } : null;
    }
    case "p":
    case "P": {
      const line = at < 0 ? null : ordered[at]!;
      return line !== null && line.block === null && line.text !== "" ? { kind: "format", line: line.line } : null;
    }
    default:
      return null;
  }
}

/** 줄 층을 켤 때 포커스를 둘 줄: 읽는 차례의 첫 고칠 수 있는 줄, 없으면 첫 줄, 줄이 없으면 null */
export function firstLineOf(lines: readonly LineInfo[]): LineInfo | null {
  const ordered = inReadingOrder(lines);
  return ordered.find((l) => l.block === null) ?? ordered[0] ?? null;
}
