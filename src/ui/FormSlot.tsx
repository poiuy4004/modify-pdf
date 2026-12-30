// 첫 화면 번들 쪽의 양식 층 자리(5단계 C 과제 15 — RedactSlot 꼴). 양식 화면 덩어리(form-ui.ts)를 정적으로 가져오지 않고, 받은 뒤에만(formUiLoaded)
// 그 컴포넌트를 그린다. 양식 모드가 켜져 있고 이 쪽이 바탕 원본의 쪽일 때만 — 끼워 넣은 문서의 칸은 굳혀 들어와 채우지 않는다(D6).
import { useSyncExternalStore, type JSX } from "react";
import type { AppState } from "../app/app-store.ts";
import { baseSource } from "../app/doc-access.ts";
import type { PageGeometry } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { FormSummary } from "../core/form-fields.ts";
import { formUiLoaded } from "./form-chunk.ts";
import type { FormWiring, ObjectHost } from "./object-host.ts";

interface SlotProps {
  readonly page: PageId;
  readonly host: ObjectHost;
  readonly geometry: PageGeometry;
  /** 쪽 요소 크기에 맞춘 배율(ObjectLayer 와 같은 값) */
  readonly scale: number;
}

/** 이 쪽이 바탕 원본의 몇 번째 쪽인가(아니면 null) — 숫자라 같은 값이면 다시 그리지 않는다 */
function sourceIndexOf(state: AppState, page: PageId): number | null {
  const present = state.doc?.history.present;
  const p = present === undefined || !Object.hasOwn(present.pages, page) ? undefined : present.pages[page];
  return p !== undefined && p.kind === "source" && p.source === present?.base ? p.sourceIndex : null;
}

const summaryOf = (state: AppState): FormSummary | undefined => (state.doc === null ? undefined : baseSource(state.doc).forms);

function FormSlotOn({ forms, ...p }: SlotProps & { readonly forms: FormWiring }): JSX.Element | null {
  const mode = useSyncExternalStore(forms.store.subscribe, () => forms.store.getState().mode);
  const sourceIndex = useSyncExternalStore(p.host.store.subscribe, () => sourceIndexOf(p.host.store.getState(), p.page));
  const summary = useSyncExternalStore(p.host.store.subscribe, () => summaryOf(p.host.store.getState()));
  const ui = formUiLoaded();
  if (ui === null || mode !== "on" || sourceIndex === null || summary === undefined) return null;
  return <ui.FormLayer {...p} forms={forms} summary={summary} sourceIndex={sourceIndex} />;
}

export function FormSlot(p: SlotProps): JSX.Element | null {
  return p.host.forms === undefined ? null : <FormSlotOn {...p} forms={p.host.forms} />;
}
