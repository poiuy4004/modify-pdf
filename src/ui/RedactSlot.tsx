// 첫 화면 번들 쪽의 가리기 자리(5단계 B1 과제 11b — 계획 D23). 덩어리(redact-ui.ts)를 정적으로 가져오지 않고, 받은 뒤에만(redactUiLoaded) 그 컴포넌트를 그린다.
// 영역은 덩어리를 받아야만 그릴 수 있으므로(가리기 도구는 받은 뒤에 켜진다) 영역이 있는데 덩어리가 없는 일은 없다 — 그래도 없으면 그리지 않는다.
//  - RedactSlot: 개체 층의 영역 층 자리. 그 쪽에 영역이 있거나 가리기 도구일 때만.
//  - RedactToolRows: 속성 패널의 가리기 도구 칸(TOOL_ROWS.redact). 덩어리가 없으면 사용법 한 줄(빈 패널을 두지 않는다).
//  - RedactApplySlot(과제 12): [가리기 적용] 확인 창 자리(App 의 문서 대화상자). 계산은 적용 전 영역이 있어야 시작하고 영역은 덩어리를 받아야 그릴 수 있어
//    창이 열릴 때 덩어리는 이미 있다. 그래도 없으면 받은 뒤 그리고, 받지 못하면 흐름을 접는다(배경이 막힌 채 빈 창으로 남지 않게).
import { useEffect, useState, type JSX } from "react";
import type { ToolId } from "../app/app-store.ts";
import { REDACT_AREA_TEXT } from "../app/redact-text.ts";
import type { Matrix, PageGeometry } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { usePageRedactions, type ObjectHost } from "./object-host.ts";
import type { PropsSectionProps } from "./props-sections.tsx";
import { loadRedactUi, redactUiLoaded } from "./redact-chunk.ts";
import type { RedactApplyDialogProps } from "./RedactApplyDialog.tsx";

interface SlotProps {
  readonly page: PageId;
  readonly host: ObjectHost;
  readonly geometry: PageGeometry;
  readonly matrix: Matrix;
  readonly tool: ToolId;
  readonly current: boolean;
}

export function RedactSlot(p: SlotProps): JSX.Element | null {
  const areas = usePageRedactions(p.host, p.page);
  const ui = redactUiLoaded();
  if (ui === null || p.host.redact === undefined || (areas.length === 0 && p.tool !== "redact")) return null;
  return <ui.RedactLayer {...p} areas={areas} />;
}

export function RedactToolRows(p: PropsSectionProps): JSX.Element | null {
  const ui = redactUiLoaded();
  if (ui === null || p.redactHost === undefined) return <p className="props__hint">{REDACT_AREA_TEXT.howTo}</p>;
  return <ui.RedactPanel {...p} host={p.redactHost} />;
}

export function RedactApplySlot(p: RedactApplyDialogProps): JSX.Element | null {
  const [, setLoaded] = useState(0);
  const ui = redactUiLoaded();
  const { cancel } = p.flow;
  useEffect(() => {
    if (ui !== null) return;
    let alive = true;
    loadRedactUi().then(() => alive && setLoaded((n) => n + 1), () => alive && cancel());
    return () => {
      alive = false;
    };
  }, [ui, cancel]);
  return ui === null ? null : <ui.RedactApplyDialog {...p} />;
}
