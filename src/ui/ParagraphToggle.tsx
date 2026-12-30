// [문단으로 편집] 단추(5단계 D — 스펙 5.4, 계획 D22·D23·D38). 줄 입력 칸의 판정 자리 아래에 놓인다(첫 화면 번들).
// 첫 화면에 드는 문단 화면은 이 단추와 조각 불러오기뿐이다 — 후보 계산·처음 글·거절 문구는 조각(paragraph-ui)의 openParagraph 가 한다.
// 누르면 단추를 즉시 비활성으로 두고(스피너는 200ms 뒤·300ms 유지 — useDelayGate, 단추 안 자리는 늘 폭을 차지한다) 조각 받기와 열기를
// 한 작업으로 기다린다(GC7 — 표시 하나). 묶을 수 없으면 그 까닭을, 조각을 받지 못했거나 엔진이 실패하면 저마다의 문구를 같은 자리에 보인다
// (다시 누르면 다시 시도). 열기·막힘·문구 고르기는 paragraph-toggle-steps.ts(시험이 닿는 곳)에 있다.
import { useEffect, useRef, useState, useSyncExternalStore, type JSX } from "react";
import type { PageId } from "../core/doc-state.ts";
import type { LineInfo } from "../core/line-info.ts";
import type { ObjectHost, ParagraphWiring } from "./object-host.ts";
import { loadParagraphUi } from "./paragraph-chunk.ts";
import { openWith, TOGGLE_TEXT, toggleBlocked, toggleNote } from "./paragraph-toggle-steps.ts";
import { Spinner } from "./Spinner.tsx";
import { useDelayGate } from "./useDelayGate.ts";

interface Props { readonly host: ObjectHost; readonly page: PageId; readonly line: number; readonly infos: readonly LineInfo[]; readonly dirty: boolean; readonly onOpened: () => void }

const NEVER = (): (() => void) => () => {};

function ToggleOn(p: Props & { readonly paragraphs: ParagraphWiring }): JSX.Element {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const forms = p.host.forms;
  const formOn = useSyncExternalStore(forms?.store.subscribe ?? NEVER, () => forms?.store.getState().mode === "on");
  const blocked = toggleBlocked(formOn, p.dirty, p.infos.length);
  const spin = useDelayGate(busy);
  const pending = useRef<AbortController | null>(null);
  const dirty = useRef(p.dirty);
  dirty.current = p.dirty; // 기다리는 사이 친 글(과제 13 검토 m1 — 조각이 답이 온 뒤 다시 본다)
  useEffect(() => () => pending.current?.abort(), []); // 줄 입력 칸이 사라지면 기다리던 열기를 끊는다 — 답이 와도 세션을 열지 않는다
  const run = async (): Promise<void> => {
    if (busy || blocked) return;
    const ctl = new AbortController();
    pending.current = ctl;
    setBusy(true);
    setNote("");
    const result = await openWith(loadParagraphUi, (ui) => ui.openParagraph(p.paragraphs, p.page, p.line, p.infos, ctl.signal, () => !dirty.current, p.host.report), ctl.signal);
    if (result === undefined) return; // 끊겼다 — 사라진 컴포넌트의 상태를 건드리지 않는다
    setBusy(false);
    if (result === null) p.onOpened();
    else setNote(result);
  };
  return (
    <div className="paragraph-toggle" aria-busy={busy || undefined}>
      <button type="button" className={busy ? "btn line-editor__btn btn--busy" : "btn line-editor__btn"} aria-disabled={busy || blocked || undefined} onClick={() => void run()}>
        {TOGGLE_TEXT.toggle}
        <span className="paragraph-toggle__spin" aria-hidden="true">{spin && <Spinner />}</span>
      </button>
      <span className="paragraph-toggle__note" role="status" aria-live="polite">
        {toggleNote(formOn, p.dirty, busy, spin, note)}
      </span>
    </div>
  );
}

export function ParagraphToggle(p: Props): JSX.Element | null {
  return p.host.paragraphs === undefined ? null : <ToggleOn {...p} paragraphs={p.host.paragraphs} />;
}
