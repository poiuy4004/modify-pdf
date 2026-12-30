// 문단 편집의 표시(5단계 D — 스펙 3.3, 계획 D24). 문단 상자 왼쪽의 세로 막대. 누름은 받지 않는다(줄 층의 줄 단추·두 번 누르기가 받는다 —
// 문단에 든 줄을 누르면 그 문단이 다시 열린다). 화면 낭독기에는 라벨(줄 수·겹침 — 문단 글은 없다)만 알린다.
// 지금은 받아지지 않는 문단 편집(refused)은 경고색 막대와, 문단 바로 위에 문구와 [원래대로] — 저장이 거절되는 편집을 화면에서 치울 수 있어야 한다(D35).
// 판은 문단 위에 띄우고, 위에 자리가 없으면(쪽 맨 위·축소 보기 — 쪽이 overflow: clip) 아래에 둔다(panelBelow — 고침 2).
// 가린 줄이 낀 문단은 다시 열리지 않으므로(과제 12 I2·개정 2 F3) 이 단추가 치우는 길이다. 문단 조각에만 든다.
// [원래대로] 는 상태를 바꾸는 단추라 문단 세션이 열린 동안 막는다(data-paragraph-block — 과제 14 의 막음 표지, 같은 쪽 세션이면 까닭 문구).
import type { JSX } from "react";
import { PARAGRAPH_TEXT } from "../app/paragraph-text.ts";
import { panelBelow, type ParagraphMark } from "./paragraph-marks.ts";
import "./ParagraphMarks.css";

interface Props { readonly marks: readonly ParagraphMark[]; readonly refused: readonly ParagraphMark[]; readonly onRevert: (first: number) => void }

export function ParagraphMarks({ marks, refused, onRevert }: Props): JSX.Element | null {
  if (marks.length === 0 && refused.length === 0) return null;
  return (
    <>
      {marks.map((m) => (
        <div key={m.first} className="paragraph-mark" role="img" aria-label={m.label} title={m.label}
          style={{ left: m.bar.left, top: m.bar.top, width: m.bar.width, height: m.bar.height }} />
      ))}
      {refused.map((m) => (
        <div key={`r${m.first}`} className={panelBelow(m.bar) ? "paragraph-mark paragraph-mark--refused paragraph-mark--below" : "paragraph-mark paragraph-mark--refused"} style={{ left: m.bar.left, top: m.bar.top, width: m.bar.width, height: m.bar.height }}>
          <div className="paragraph-mark__panel">
            <span className="paragraph-mark__note" role="status">{m.label}</span>
            <button type="button" className="btn paragraph-mark__revert" data-paragraph-block="" onClick={() => onRevert(m.first)}>{PARAGRAPH_TEXT.revert}</button>
          </div>
        </div>
      ))}
    </>
  );
}
