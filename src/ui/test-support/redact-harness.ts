// 가리기 영역 화면 시험의 가짜 틀(5단계 B1 과제 11b). tool-harness 의 쪽 요소·창 가짜에 가리기 영역 상태와 사건 보내기(host.redact)를 더한다.
// 보낸 사건은 core/redactions.ts 의 연산으로 지금 상태에 바로 반영한다(리듀서의 이력·막힘 기억은 시험 밖).
import type { Box, PageGeometry } from "../../core/coords.ts";
import { addRedaction, markApplied, moveRedaction, removeRedaction, type Redaction } from "../../core/redactions.ts";
import { NO_FIELD_VALUES } from "../../core/form-values.ts";
import { NO_SCRUBS } from "../../core/scrubs.ts";
import type { RedactEditAction } from "../object-host.ts";
import { toolHarness, type HarnessOptions } from "./tool-harness.ts";

export interface RedactHarnessOptions extends HarnessOptions {
  /** 처음 영역(쪽 "p") — applied 면 적용된 것으로 */
  readonly areas?: readonly { readonly rect: Box; readonly applied?: boolean }[];
}

export function redactHarness(opts: RedactHarnessOptions = {}) {
  const t = toolHarness("redact", opts);
  let present = { objects: {}, order: ["p", "q"], pages: { p: {}, q: {} }, layers: {}, redactions: {}, scrubs: NO_SCRUBS, fieldValues: NO_FIELD_VALUES } as never as Parameters<typeof addRedaction>[0];
  for (const a of opts.areas ?? []) {
    const added = addRedaction(present, "p", a.rect)!;
    present = a.applied === true ? markApplied(added.state, { p: [added.id] }) : added.state;
  }
  const sent: RedactEditAction[] = [];
  const set = (next: typeof present) => {
    present = next;
    t.state.doc = { history: { present: present as object } };
    t.notify();
  };
  set(present);
  const dispatch = (a: RedactEditAction) => {
    sent.push(a);
    if (opts.blocked !== undefined) return;
    if (a.type === "redact-add") set(addRedaction(present, a.page, a.rect)?.state ?? present);
    else if (a.type === "redact-move") set(moveRedaction(present, a.page, a.id, a.rect));
    else set(removeRedaction(present, a.page, a.id));
  };
  Object.assign(t.ctx.host, { redact: { dispatch } });
  const areas = (page = "p"): readonly Redaction[] => (present.redactions as Record<string, readonly Redaction[]>)[page] ?? [];
  return { ...t, sent, areas, geometry: (opts.geometry ?? t.ctx.geometry) as PageGeometry };
}
