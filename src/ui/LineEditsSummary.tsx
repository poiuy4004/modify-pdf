// 속성 패널의 "글 편집" 요약(4단계 A 과제 14 — 스펙 5.3): 개체를 고르지 않았고 문서에 글 편집이 있을 때. 갈래별 곳 수(summaryLines),
// "편집 표시 보기" 체크박스(lineMarksPref — 세션 메모리), 쪽별 목록(쪽 번호 + 곳 수 — 누르면 그 쪽의 첫 고친 줄로(line-focus-request.ts),
// 20쪽을 넘으면 "외 n쪽").
// 5단계 D 과제 15: 문단 편집이 있으면 요약 한 줄(editSummary 의 paragraphs — D24)을 줄 요약 아래 같은 요소로 더한다(문단 편집만 있어도 절이 선다).
// 수는 문서 상태에서 바로 센다(편집 값의 판정 — 미리보기가 없는 쪽도). 기다림이 없어 로딩 표시가 없다(동기 값). 편집이 없으면 그리지 않는다.
import { useId } from "react";
import { editedPageText, LINE_TEXT, morePagesText } from "../app/line-text.ts";
import type { DocState } from "../core/doc-state.ts";
import { editSummary } from "./line-marks.ts";
import { lineMarksPref, useLineMarksOn } from "./line-marks-pref.ts";
import { lineFocusRequest } from "./line-focus-request.ts";

interface Props {
  /** 지금 문서 상태(없으면 그리지 않는다) */
  readonly present: DocState | undefined;
  /** 그 쪽으로 가기(편집 순서의 자리, 0부터) */
  readonly onGoToPage: (pageIndex: number) => void;
}

export function LineEditsSummary({ present, onGoToPage }: Props) {
  const titleId = useId();
  const marksOn = useLineMarksOn();
  const sum = present === undefined ? null : editSummary(present);
  if (sum === null) return null;
  return (
    <section className="props__lines" aria-labelledby={titleId}>
      <h3 id={titleId} className="props__heading">{LINE_TEXT.summaryTitle}</h3>
      {sum.lines.map((t) => <p key={t} className="props__lines-text">{t}</p>)}
      {sum.paragraphs !== "" && <p className="props__lines-text">{sum.paragraphs}</p>}
      <label className="props__check">
        <input type="checkbox" checked={marksOn} onChange={(e) => lineMarksPref.set(e.currentTarget.checked)} />
        {LINE_TEXT.marksToggle}
      </label>
      <ul className="props__lines-pages">
        {sum.pages.map((p) => (
          <li key={p.page}>
            <button type="button" className="btn props__lines-page" onClick={() => {
              // 스펙 5.3 "누르면 그 줄로": 그 쪽으로 가고, 그 쪽 줄 층이 첫 고친 줄 단추에 포커스를 둔다(수정 1 — 조정자 판정)
              lineFocusRequest.ask(p.page);
              onGoToPage(p.index);
            }}>{editedPageText(p.index + 1, p.count)}</button>
          </li>
        ))}
        {sum.more > 0 && <li className="props__lines-more">{morePagesText(sum.more)}</li>}
      </ul>
    </section>
  );
}
