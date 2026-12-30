import { useLayoutEffect, useRef, type RefObject } from "react";
import { INSERT_STEPS, type InsertState } from "../app/app-store.ts";
import { insertProgress, insertStepLabel, insertingText } from "../app/insert-text.ts";
import { ProgressBar } from "./ProgressBar.tsx";
import { currentThumb } from "./thumb-focus.ts";
import { revealInPane } from "./usePanelFollow.ts";
import "./InsertRow.css";


/**
 * 넣을 자리를 비워 두는 목록 항목(장식 — 보조기기에는 InsertRow 와 상태 알림이 전한다). 목록(listbox) 안에는 쪽 항목만 두어야 해서
 * 내용은 목록 밖의 InsertRow 가 이 자리 위에 겹쳐 그린다
 */
export function InsertSlot({ slotRef }: { slotRef: RefObject<HTMLLIElement | null> }) {
  return <li ref={slotRef} className="thumbs__insert-slot" role="presentation" aria-hidden="true" />;
}

interface Props {
  insert: InsertState;
  paneRef: RefObject<HTMLDivElement | null>;
  /** 목록 안의 자리(InsertSlot). 아직 붙지 않은 자리면 null — 그때는 패널 위쪽에 붙여 보인다 */
  slotRef: RefObject<HTMLLIElement | null>;
  onCancel: () => void;
}

/**
 * 끼워 넣는 중(과제 12): 넣을 자리의 점선 틀 + 진행률 바(파일 n/N 의 3단계를 전체 기준으로, 단계 이름과 함께) + [취소].
 * 사용자가 시작한 작업이고 단계 수를 알아 진행률 바를 쓴다(로딩 상태 규칙 2절 1). 기존 썸네일은 그대로 두고 자리만 연다.
 * 넣은 쪽의 그림은 썸네일 항목의 스켈레톤(과제 9)이 맡는다. 나타날 때 그 자리가 보이게 패널을 굴린다.
 */
export function InsertRow({ insert, paneRef, slotRef, onCancel }: Props) {
  const rowRef = useRef<HTMLDivElement>(null);
  const hadFocus = useRef(false);
  const { name, index, total, phase, step, afterId } = insert;
  useLayoutEffect(() => {
    const row = rowRef.current;
    const slot = slotRef.current;
    if (row === null) return;
    row.toggleAttribute("data-floating", slot === null);
    row.style.top = slot === null ? "" : `${slot.offsetTop}px`;
  });
  useLayoutEffect(() => {
    const pane = paneRef.current;
    const slot = slotRef.current;
    if (pane !== null && slot !== null) revealInPane(pane, slot);
  }, [paneRef, slotRef, afterId]);
  // 끝나 사라질 때 포커스가 [취소]에 있었으면 지금 쪽 썸네일로 옮긴다(포커스가 body 로 떨어지지 않게)
  useLayoutEffect(
    () => () => {
      if (hadFocus.current) requestAnimationFrame(() => currentThumb()?.focus());
    },
    [],
  );
  const text = insertingText(name, index, total, phase);
  const ratio = insertProgress(index, total, step, INSERT_STEPS);
  return (
    <div ref={rowRef} className="insert-row" aria-busy="true" onFocus={() => (hadFocus.current = true)} onBlur={() => (hadFocus.current = false)}>
      <p className="insert-row__text" title={text}>
        {text}
      </p>
      <ProgressBar label={`끼워 넣기 진행률, ${insertStepLabel(step)}`} value={ratio} max={1} detail={total > 1 ? `${index}/${total}` : undefined} />
      <p className="insert-row__step">{insertStepLabel(step)}</p>
      <button type="button" className="btn insert-row__cancel" onClick={onCancel}>
        취소
      </button>
    </div>
  );
}
