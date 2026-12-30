import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type JSX } from "react";
import { scrubsOnText } from "../app/redact-remnant-text.ts";
import { REDACT_AREA_TEXT } from "../app/redact-text.ts";
import { MARK_AREA_DEFAULT, clampArea, type MarkArea } from "../core/mark-area.ts";
import { areaRect } from "../core/redact-draw.ts";
import { NO_SCRUBS } from "../core/scrubs.ts";
import type { ObjectHost } from "./object-host.ts";
import { PanelNumberField } from "./PanelNumberField.tsx";
import { formatNumber, parseField } from "./panel-fields.ts";
import type { PropsSectionProps, SectionPage } from "./props-sections.tsx";
import { redactFocus } from "./redact-bridge.ts";
import { addArea } from "./redact-edit.ts";
import { RedactList } from "./RedactList.tsx";
import { invalidLabelText } from "./shape-style.ts";

export type RedactPanelProps = PropsSectionProps & { readonly host: ObjectHost };

// 가리기 도구의 속성 패널(5단계 B1 과제 11b — 계획 D22, 스펙 4.2 "끌기로만 되는 일은 없다"). props-sections.tsx 의 TOOL_ROWS.redact 가 늦게 불러온 덩어리의
// 이것을 그린다(RedactSlot.tsx RedactToolRows).
//  - 짧은 사용법(끌어 그리기·옮기기·크기, [가리기 적용]을 눌러야 지워진다).
//  - 「영역 넣기」: 가로 위치·세로 위치·너비·높이(보이는 쪽 기준 pt, 왼위 원점 — 3단계 「영역으로 칠하기」와 같은 꼴, mark-area.ts) + [영역 넣기] — 키보드로
//    영역을 그리는 길. 넣은 뒤 포커스는 [영역 넣기]에 남아 잇달아 넣는다(area-paint.ts 와 같은 판단).
//  - 켠 지우기 줄(5단계 B3 최종 고침 M-2): 앞 적용에서 켠 지우기가 있으면 이름만 한 줄(말은 넣지 않는다 — GC29). 확인 창이 닫힌 뒤에도 보이게.
//  - 「이 쪽의 가리기」 목록(RedactList — 줄마다 고르기·[지우기]/[적용 되돌리기]). [까닭 보기]가 다른 쪽의 줄을 부탁하면 그 쪽 목록을 보인다 — 지금 쪽이 바뀌면 지금 쪽으로 돌아온다.
// 기다리는 데이터가 없다 — 로딩 표시 없음.

const AREA_FIELDS: readonly (readonly [keyof MarkArea, string])[] = [["x", "가로 위치"], ["y", "세로 위치"], ["w", "너비"], ["h", "높이"]];

/** 「영역 넣기」 네 칸과 단추 */
function AreaAdd({ p, page }: { p: RedactPanelProps; page: SectionPage & { id: string } }) {
  const headId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [area, setArea] = useState<MarkArea>(() => clampArea(MARK_AREA_DEFAULT, page.visibleSize));
  const vis = page.visibleSize;
  const range = (k: keyof MarkArea): readonly [number, number] => (k === "x" || k === "w" ? [0, vis.width] : [0, vis.height]);
  const commit = (k: keyof MarkArea, label: string, text: string) => {
    const typed = parseField(text);
    if (typed === null) return p.announce(invalidLabelText(label));
    const [lo, hi] = range(k);
    setArea((a) => ({ ...a, [k]: Math.min(hi, Math.max(lo, Number(formatNumber(typed, 1)))) }));
  };
  const add = () => {
    const rect = areaRect(area, page.size, page.userUnit, page.rotation);
    if (rect === null) return p.announce(REDACT_AREA_TEXT.tooSmall);
    if (addArea(p.host, page.id, rect, { say: p.host.status, refuse: p.announce }) === null) return;
    if (document.activeElement !== button.current) button.current?.focus({ preventScroll: true });
  };
  return (
    <section className="props__area" aria-labelledby={headId}>
      <h4 id={headId} className="props__subheading">{REDACT_AREA_TEXT.addHeading}</h4>
      <div className="props__fields">
        {AREA_FIELDS.map(([k, label]) => (
          <PanelNumberField key={k} label={label} unit="pt" step={1} decimals={1} value={Number(formatNumber(area[k], 1))} range={range(k)} blockedBy={p.blockedBy}
            focusKey={`redact-area:${k}`} onCommit={(text) => commit(k, label, text)} />
        ))}
      </div>
      <div className="props__actions">
        <button ref={button} type="button" className="btn props__btn" onClick={add} disabled={p.blockedBy !== null} aria-describedby={p.blockedBy ?? undefined}
          data-focus-key="redact-area:add">
          {REDACT_AREA_TEXT.addButton}
        </button>
      </div>
    </section>
  );
}

/** [까닭 보기]가 부탁한 쪽(지금 쪽과 다르면 그 쪽 목록을 보인다 — 지금 쪽이 바뀌면 놓는다) */
function useListPage(current: string | undefined): string | undefined {
  const ask = useSyncExternalStore(redactFocus.subscribe, redactFocus.get);
  const [pin, setPin] = useState<{ page: string; at: string | undefined } | null>(null);
  useEffect(() => {
    if (ask !== null && ask.page !== current) setPin({ page: ask.page, at: current });
  }, [ask, current]);
  return pin !== null && pin.at === current ? pin.page : current;
}

/** 지금 문서의 지우기 선택(scrubs 객체는 바뀔 때만 새로 만들어진다 — 그대로 스냅숏) */
function ScrubsLine({ host }: { readonly host: ObjectHost }) {
  const get = useCallback(() => host.store.getState().doc?.history.present.scrubs ?? NO_SCRUBS, [host]);
  const text = scrubsOnText(useSyncExternalStore(host.store.subscribe, get));
  return text === null ? null : <p className="props__hint">{text}</p>;
}

export function RedactPanel(p: RedactPanelProps): JSX.Element | null {
  const page = p.page?.id === undefined ? null : (p.page as SectionPage & { id: string });
  const listPage = useListPage(page?.id);
  return (
    <>
      <p className="props__hint">{REDACT_AREA_TEXT.howTo}</p>
      <ScrubsLine host={p.host} />
      {page !== null && <AreaAdd key={page.id} p={p} page={page} />}
      {listPage !== undefined && <RedactList host={p.host} page={listPage} announce={p.announce} blockedBy={p.blockedBy} />}
    </>
  );
}
