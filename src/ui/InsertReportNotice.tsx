import { useRef } from "react";
import type { InsertReport } from "../app/app-store.ts";
import { insertFailureLine } from "../app/insert-text.ts";
import type { NoticeFocusHandoff } from "./notice-focus-handoff.ts";
import { useInsertNoticeFocus } from "./useInsertNoticeFocus.ts";
import "./DiagnosisBanner.css";

interface Props {
  report: InsertReport;
  onDismiss: (seq: number) => void;
  /** 닫기 버튼이 사라진 뒤 포커스를 받을 요소 */
  focusAfter: () => HTMLElement | null;
  /** 보고가 바뀌어 안내가 새로 끼워질 때 포커스를 넘기는 기록(부르는 쪽이 하나를 계속 쥔다 — 과제 0 재검토 R-I1) */
  focusHandoff: NoticeFocusHandoff;
}

// 끼워 넣기가 끝난 뒤의 안내(과제 12): 넣지 않은 파일과 이유, 넣었지만 알릴 것(걸려 있던 암호·빠지는 부분·큰 그림). 나타나자마자
// 읽힌다(role="alert"). 닫을 때까지 남고, 다음 넣기의 보고가 오면 바뀐다(seq). 모양은 1단계 안내(.notice)를 따른다.
// 부르는 쪽(Editor)이 key=seq 로 두어 보고마다 새 요소로 끼워진다 — 글만 바뀌는 alert 는 보조기기에 따라 읽히지 않을 수 있고, 넣지 않은
// 파일의 이유는 이 안내만 읽는다(live region 에는 넣지 않는다 — 과제 0 검토 M3). 새로 끼워질 때 앞 안내 안에 있던 포커스는 새 [닫기]로,
// 넣기가 시작돼 걷힐 때는 지금 쪽 썸네일로 보낸다(useInsertNoticeFocus — 과제 0 재검토 R-I1).
export function InsertReportNotice({ report, onDismiss, focusAfter, focusHandoff }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const { closing } = useInsertNoticeFocus(boxRef, closeRef, focusHandoff);
  const lines = [...report.failures.map((f) => insertFailureLine(f.name, f.reason)), ...report.warnings];
  return (
    <div className="notices">
      <div ref={boxRef} className="notice notice--warn" role="alert">
        <ul className="notice__text notices__list">
          {lines.map((line, i) => (
            <li key={i}>
              <bdi>{line}</bdi>
            </li>
          ))}
        </ul>
        <button
          ref={closeRef}
          type="button"
          className="notice__close"
          aria-label="끼워 넣기 안내 닫기"
          onClick={() => {
            closing();
            onDismiss(report.seq);
            requestAnimationFrame(() => focusAfter()?.focus());
          }}
        >
          <svg viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}
