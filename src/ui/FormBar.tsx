// 양식 알림 줄(5단계 C 과제 14 — 첫 화면 번들). 칸 수·막힌 칸 수(남은 쪽의 칸만 — 최종 고침 A5)·서명 안내와 [양식 채우기] 단추, 굳히기 확인란. 보기 전용 문서는 안내만(R3).
// 양식 화면 덩어리(form-ui.ts)는 처음 단추를 누를 때 받는다(form-chunk.ts). 칸 값은 문구에 넣지 않는다(GC21).
import { useSyncExternalStore } from "react";
import type { OpenDocument } from "../app/app-store.ts";
import { baseSource } from "../app/doc-access.ts";
import { formBarCounts, formFillOpen } from "../app/form-bar-count.ts";
import { FORM_TEXT } from "../app/form-text.ts";
import { loadFormUi } from "./form-chunk.ts";
import type { FormWiring } from "./object-host.ts";
import { FontProgress } from "./FontProgress.tsx";
import { SANS_KEY } from "./form-font-gate.ts";
import { Spinner } from "./Spinner.tsx";
import { toolbarButtonProps } from "./toolbar-button.ts";
import { useDelayGate } from "./useDelayGate.ts";
import "./button.css";
import "./FormBar.css";

interface Props {
  doc: OpenDocument;
  forms: FormWiring;
}

/** 단추를 누른다: 켜기(받기 → 켬/실패) 또는 끄기. 받는 중에는 누름을 막는다 */
function press(forms: FormWiring, mode: ReturnType<FormWiring["store"]["getState"]>["mode"]): void {
  const { store } = forms;
  if (mode === "on") return store.setMode("off");
  if (mode === "loading") return;
  store.setMode("loading");
  loadFormUi().then(() => store.settleLoad("on"), () => store.settleLoad("failed"));
}

export function FormBar({ doc, forms }: Props) {
  const ui = useSyncExternalStore(forms.store.subscribe, forms.store.getState);
  const loading = ui.mode === "loading";
  const showSpinner = useDelayGate(loading);
  const summary = baseSource(doc).forms;
  if (summary === undefined) return null;
  if (!summary.complete) return <FormMessage text={FORM_TEXT.incomplete} />;
  if (summary.xfa === "pure") return <FormMessage text={FORM_TEXT.xfaOnly} />;
  // 남은 바탕 쪽에 위젯이 있는 칸만 센다(A5). 채울 칸이 0 이어도 칸이 있으면 막힌 셈과 굳히기를 보인다(A4 — 굳히기는 채우기와 따로, 스펙 7.3)
  const { fillable, blocked, flatten } = formBarCounts(summary, doc.history.present);
  if (fillable + blocked === 0) return null;
  if (!formFillOpen(doc)) return <FormMessage text={FORM_TEXT.viewOnly} />; // 넣은 값이 창고에 들어가지 않는다(R3). 내려받기도 굳히지 않는다(download.ts)
  const signed = (doc.diagnosis?.signatureCount ?? 0) > 0;
  const filled = Object.keys(doc.history.present.fieldValues).length > 0;
  const text = fillable === 0 ? FORM_TEXT.blocked(blocked) : FORM_TEXT.fillable(fillable) + (blocked > 0 ? ` · ${FORM_TEXT.blocked(blocked)}` : "");
  return (
    <section className="form-bar" role="region" aria-label="양식" aria-busy={loading || undefined}>
      <p className="form-bar__text">{text}</p>
      {signed && <p className="form-bar__text form-bar__text--warn">{FORM_TEXT.signed}</p>}
      <button type="button" className={`btn form-bar__btn${loading ? " btn--busy" : ""}`} aria-pressed={ui.mode === "on"}
        {...toolbarButtonProps({ disabled: loading, onPress: () => press(forms, ui.mode) })}>
        {showSpinner && <span className="btn__spinner"><Spinner /></span>}
        {ui.mode === "on" ? FORM_TEXT.stop : FORM_TEXT.start}
      </button>
      <p className="visually-hidden" role="status" aria-live="polite">{loading ? FORM_TEXT.loading : ""}</p>
      {ui.mode === "on" && <FormFontProgress forms={forms} />}
      {ui.mode === "failed" && <p className="form-bar__text form-bar__text--warn" role="status">{FORM_TEXT.loadFailed}</p>}
      {flatten && (ui.mode === "on" || filled || ui.flattenOnDownload || fillable === 0) && ( // 서명 칸뿐이면 굳힐 것이 없다(R5)
        <label className="form-bar__flatten">
          <input type="checkbox" checked={ui.flattenOnDownload} onChange={(e) => forms.store.setFlatten(e.target.checked)} /> {FORM_TEXT.flatten}
        </label>
      )}
    </section>
  );
}

/** 한글 값을 넣을 때 대체 글꼴 받기: 진행률 바(총 바이트를 안다)·실패 시 [다시 시도] — 다시 받으면서 기다리던 초안도 다시 보낸다 */
function FormFontProgress({ forms }: { forms: FormWiring }) {
  const retry = () => void forms.fonts.ensure(SANS_KEY).then((ok) => ok && forms.store.flushDraft()); // 걸려 있는 값(글 칸·고르기)을 모두 다시 보낸다
  const unsent = useSyncExternalStore(forms.store.subscribe, () => forms.store.getState().unsent);
  const status = useSyncExternalStore(forms.fonts.subscribe, () => forms.fonts.state(SANS_KEY).status);
  // 글꼴 받기를 취소하면 FontProgress 는 사라지지만 걸려 있는 값은 남는다 — 실패처럼 알리고 다시 시도를 둔다(받는 중에는 보이지 않는다).
  // 받은 뒤에도 남은 값은 창고가 받지 않은 값이다(끼워 넣는 중 — 보류 T15 M4): 같은 알림·[다시 시도]
  const lost = unsent > 0 && status !== "loading";
  return (
    <>
      <FontProgress fonts={forms.fonts} fontKey={SANS_KEY} onRetry={retry} />
      {lost && (
        <p className="form-bar__text form-bar__text--warn" role="status">
          {FORM_TEXT.unsent}{" "}
          <button type="button" className="btn" onClick={retry}>{FORM_TEXT.retry}</button>
        </p>
      )}
    </>
  );
}

function FormMessage({ text }: { text: string }) {
  return (
    <section className="form-bar" role="region" aria-label="양식">
      <p className="form-bar__text">{text}</p>
    </section>
  );
}
