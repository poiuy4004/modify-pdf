import { useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import { REDACT_AREA_TEXT, redactAreaName, redactRemoveLabel } from "../app/redact-text.ts";
import type { Redaction } from "../core/redactions.ts";
import type { PageId } from "../core/doc-state.ts";
import type { ObjectHost } from "./object-host.ts";
import { usePageRedactions } from "./object-host.ts";
import { findAreaElement, neighborAfterRemove, useAreaViews, type AreaView } from "./redact-area-view.ts";
import { redactFocus } from "./redact-bridge.ts";
import { removeArea } from "./redact-edit.ts";

interface Props {
  readonly host: ObjectHost;
  readonly page: PageId;
  /** 받지 않은 까닭(막힘 — 보이는 알림·낭독) */
  readonly announce: (text: string) => void;
  /** 편집이 막힌 까닭(있으면 지우기 단추를 끈다) */
  readonly blockedBy: string | null;
}

// 「이 쪽의 가리기」 목록(5단계 B1 과제 11b — 계획 D20·D21·D22, 개정 1 M18). 가리기 도구의 속성 패널에 둔다(RedactPanel).
//  - 영역마다 줄 하나: [가리기 영역 n — 적용 전/적용됨/막힘] 단추와 [지우기](적용된 영역은 [적용 되돌리기] — D21) 단추, 막혔으면 그 아래 까닭
//    (고르기 단추의 aria-describedby). 고르기 단추를 누르면 쪽 위의 그 영역으로 포커스(= 고름 — 키보드로 영역을 고르는 길). 영역이 없으면 그렇다고 한 줄.
//  - [지우기]로 지운 뒤 포커스는 이웃 줄의 [지우기](다음, 없으면 앞), 줄이 없으면 문서 영역(수정 1차 — 검토 Important 1). 마우스만으로 지우기·되돌리기가 된다.
//  - [까닭 보기](RedactPreviewError → redact-bridge.ts)가 부탁한 줄로 포커스를 옮긴다(이 쪽 부탁만 — 줄이 없으면 목록 제목으로).
//  - 그 밖에 줄이 사라져 포커스를 잃는 것(실행 취소 등)은 속성 패널의 usePanelFocus 가 data-focus-key 로 지킨다.
// 기다리는 데이터가 없다(상태에서 바로 그린다) — 로딩 표시 없음.
/** [까닭 보기](redactFocus)가 이 쪽에 맡긴 부탁을 받아 그 줄(없으면 목록 제목)로 포커스 */
function useReasonFocus(page: PageId, listRef: RefObject<HTMLUListElement | null>, headRef: RefObject<HTMLHeadingElement | null>): void {
  const ask = useSyncExternalStore(redactFocus.subscribe, redactFocus.get);
  useEffect(() => {
    if (ask === null || ask.page !== page) return;
    redactFocus.done(ask);
    const row = ask.id === null ? null : listRef.current?.querySelector<HTMLElement>(`[data-redact-row="${ask.id}"]`);
    (row ?? headRef.current)?.focus();
  }, [ask, page, listRef, headRef]);
}

/** [지우기] 뒤 포커스: 지우기 전에 이웃(다음, 없으면 앞)을 기억했다가 지운 상태로 다시 그린 뒤 그 줄의 [지우기], 없으면 문서 영역으로 */
function useFocusAfterRemove(areas: readonly Redaction[], listRef: RefObject<HTMLUListElement | null>): (id: number, remove: () => boolean) => void {
  const want = useRef<{ next: number | null } | null>(null);
  useLayoutEffect(() => {
    const w = want.current;
    if (w === null) return;
    want.current = null;
    const el = w.next === null ? null : listRef.current?.querySelector<HTMLElement>(`[data-redact-remove="${w.next}"]`);
    (el ?? document.querySelector<HTMLElement>("[data-doc-pane]"))?.focus({ preventScroll: true });
  }, [areas, listRef]);
  return (id, remove) => {
    want.current = { next: neighborAfterRemove(areas.map((r) => r.id), id) };
    if (!remove()) want.current = null;
  };
}

interface RowProps {
  readonly view: AreaView;
  readonly reasonId: string;
  readonly blockedBy: string | null;
  readonly onPick: () => void;
  readonly onRemove: () => void;
}

/** 목록 줄 하나: 고르기 단추·[지우기]/[적용 되돌리기] 단추·막힌 까닭 */
function RedactListRow({ view: v, reasonId, blockedBy, onPick, onRemove }: RowProps) {
  return (
    <li className="redact-list__item">
      <div className="redact-list__line">
        <button type="button" className="btn props__btn redact-list__row" data-redact-row={v.area.id} data-focus-key={`redact-row:${v.area.id}`}
          aria-label={v.label} aria-describedby={v.reasonText === null ? undefined : reasonId} onClick={onPick}>
          <span aria-hidden="true">{redactAreaName(v.n)}</span>
          <span aria-hidden="true" className={v.reason === null ? undefined : "redact-list__status--blocked"}>{v.status}</span>
        </button>
        {/* data-paragraph-block: 적용된 영역 되돌리기는 문단을 고치는 동안 막는다(writing-gate.ts PARAGRAPH_BLOCK_ATTR) */}
        <button type="button" className="btn props__btn redact-list__remove" data-paragraph-block={v.area.applied ? "" : undefined} data-redact-remove={v.area.id} data-focus-key={`redact-remove:${v.area.id}`}
          aria-label={redactRemoveLabel(v.n, v.area.applied)} disabled={blockedBy !== null} aria-describedby={blockedBy ?? undefined} onClick={onRemove}>
          {v.area.applied ? REDACT_AREA_TEXT.revertButton : REDACT_AREA_TEXT.removeButton}
        </button>
      </div>
      {v.reasonText !== null && <p id={reasonId} className="redact-list__reason">{v.reasonText}</p>}
    </li>
  );
}

export function RedactList({ host, page, announce, blockedBy }: Props) {
  const headId = useId();
  const headRef = useRef<HTMLHeadingElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const areas = usePageRedactions(host, page);
  const views = useAreaViews(host, page, areas);
  useReasonFocus(page, listRef, headRef);
  const removeWithFocus = useFocusAfterRemove(areas, listRef);
  const pick = (id: number) => {
    const el = findAreaElement(page, id);
    if (el === null) return;
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    el.focus({ preventScroll: true });
  };
  return (
    <section className="redact-list" aria-labelledby={headId}>
      <h4 id={headId} ref={headRef} className="props__subheading" tabIndex={-1}>{REDACT_AREA_TEXT.listTitle}</h4>
      {views.length === 0 ? (
        <p className="props__hint">{REDACT_AREA_TEXT.listEmpty}</p>
      ) : (
        <ul ref={listRef} className="redact-list__items">
          {views.map((v) => (
            <RedactListRow key={v.area.id} view={v} reasonId={`${headId}-r${v.area.id}`} blockedBy={blockedBy} onPick={() => pick(v.area.id)}
              onRemove={() => removeWithFocus(v.area.id, () => removeArea(host, page, v.area.id, { say: host.status, refuse: announce }))} />
          ))}
        </ul>
      )}
    </section>
  );
}
