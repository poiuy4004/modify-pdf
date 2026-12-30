// 서명 창(3단계 과제 17, 스펙 4.3 서명): 눈에 보이는 서명을 세 길(그리기·글자로·그림 올리기)로 만들어 지금 쪽 가운데에 넣는다.
//  - 모달(role="dialog", aria-modal, 이름 "서명 넣기"): 열리면 제목에 포커스, Tab 은 창 안에서만, Esc·[취소]는 닫기(한글 조합 중 Esc 는 빼고),
//    닫히면 [서명] 단추로(useDialogFocus). 뒤 편집 화면은 inert(Editor). 뒤 화면의 단축키는 dialogOpen() 이 거르고, 붙여넣기·끌어 놓기·⌘Z 는
//    useSignatureDialog 와 덮개가 맡는다(뒤 문서로 새지 않게).
//  - 맨 위 「최근 서명」(있으면), 안내 "눈에 보이는 서명입니다. 전자서명(인증서)이 아닙니다", 탭 목록(←→·Home·End, aria-selected·aria-controls),
//    탭 패널, [넣기]·[취소]. [넣기]가 막히면 aria-disabled + 이름표에 까닭(보이는 글로도 둔다).
//  - 창을 닫으면 하던 그림 바꾸기·이 창이 시작한 글꼴 받기를 멈춘다(useSignatureUpload·useSignatureFonts — AbortSignal·FontStore.cancel).
import { useRef, type DragEvent, type KeyboardEvent } from "react";
import { RecentSignatureList } from "./RecentSignatures.tsx";
import { SignaturePad } from "./SignaturePad.tsx";
import { SignatureText } from "./SignatureText.tsx";
import { SignatureUpload } from "./SignatureUpload.tsx";
import { Spinner } from "./Spinner.tsx";
import { claimFileDrop, hasDraggedFiles } from "./file-drop-claim.ts";
import { SIGNATURE_BUTTON_ID, SIGNATURE_DIALOG_NAME, SIGNATURE_MEASURING_TEXT, SIGNATURE_NOTICE_TEXT, SIGNATURE_TABS, tabAfterKey, type SignatureTab } from "./signature-logic.ts";
import { useDelayGate } from "./useDelayGate.ts";
import { useDialogFocus } from "./useDialogFocus.ts";
import { useSignatureDialog, type DialogHost, type SignatureKit } from "./useSignatureDialog.ts";
import "./button.css";
import "./screen.css";
import "./dialog.css";
import "./SignatureDialog.css";

interface Props {
  readonly host: DialogHost;
  readonly kit: SignatureKit;
  readonly onClose: () => void;
}

/** 덮개에 놓은 파일은 아무 데도 넣지 않는다(창 전체 놓기 — 문서 열기 — 로 새지 않게 맡는다). 그림 올리기 칸은 스스로 받는다.
 * 들어오기·나가기도 맡아, 창 전체의 놓기 틀(「여기에 놓으면 그림을 넣습니다」)이 받지도 않을 창 위에 뜨지 않게 한다(브라우저 확인) */
function swallowFiles(e: DragEvent): void {
  if (!hasDraggedFiles(e.nativeEvent)) return;
  claimFileDrop(e.nativeEvent);
  e.preventDefault();
  if (e.dataTransfer !== null && e.type === "dragover") e.dataTransfer.dropEffect = "none";
}

export function SignatureDialog({ host, kit, onClose }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useDialogFocus(dialogRef, headingRef, onClose, SIGNATURE_BUTTON_ID);
  const s = useSignatureDialog(host, kit, onClose);
  return (
    <div className="dialog-backdrop signature-backdrop" onDragEnter={swallowFiles} onDragLeave={swallowFiles} onDragOver={swallowFiles} onDrop={swallowFiles}>
      <div ref={dialogRef} className="dialog signature-dialog" role="dialog" aria-modal="true" aria-labelledby="signature-title">
        <h2 id="signature-title" className="panel__title" ref={headingRef} tabIndex={-1}>{SIGNATURE_DIALOG_NAME}</h2>
        <RecentSignatureList recent={kit.recent} assets={host.assets} blocked={s.blocked}
          busyAt={typeof s.place.busy === "number" ? s.place.busy : null} onPlace={s.place.place} />
        <p className="signature-dialog__notice">{SIGNATURE_NOTICE_TEXT}</p>
        <SignatureTabs tab={s.tab} onTab={s.setTab} />
        {SIGNATURE_TABS.map(({ id }) => (
          <div key={id} id={`signature-panel-${id}`} role="tabpanel" aria-labelledby={`signature-tab-${id}`} hidden={s.tab !== id} className="signature-dialog__panel">
            {s.tab === id && id === "draw" && (
              <SignaturePad strokes={s.strokes} onStroke={(st) => s.setStrokes((prev) => [...prev, st])} onClear={() => s.setStrokes([])} />
            )}
            {s.tab === id && id === "text" && <SignatureText text={s.name} onText={s.setName} fonts={kit.fonts} status={s.fonts} notes={s.notes} onSubmit={s.insert} />}
            {s.tab === id && id === "image" && <SignatureUpload upload={s.upload} />}
          </div>
        ))}
        {s.place.error !== null && <p className="signature-dialog__error" role="alert">{s.place.error}</p>}
        <SignatureFooter reason={s.reason} busy={s.place.busy === "main"} onInsert={s.insert} onCancel={onClose} />
      </div>
    </div>
  );
}

/** 탭 목록: 고른 탭만 Tab 이 머물고(tabIndex), ←→·Home·End 로 옮기며 고른다(자동 활성) */
function SignatureTabs({ tab, onTab }: { tab: SignatureTab; onTab: (t: SignatureTab) => void }) {
  const listRef = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    const next = tabAfterKey(tab, e.key);
    if (next === null) return;
    e.preventDefault();
    onTab(next);
    listRef.current?.querySelector<HTMLElement>(`#signature-tab-${next}`)?.focus();
  };
  return (
    <div ref={listRef} className="signature-dialog__tabs" role="tablist" aria-label="서명 만드는 방법" onKeyDown={onKeyDown}>
      {SIGNATURE_TABS.map(({ id, label }) => (
        <button key={id} id={`signature-tab-${id}`} type="button" role="tab" className="signature-dialog__tab" aria-selected={tab === id}
          aria-controls={`signature-panel-${id}`} tabIndex={tab === id ? 0 : -1} onClick={() => onTab(id)}>{label}</button>
      ))}
    </div>
  );
}

/** [넣기]·[취소]. 막히면 [넣기]는 aria-disabled + 이름표에 까닭. 글자 서명을 재는 동안은 단추 안 스피너(크기는 그대로) */
function SignatureFooter({ reason, busy, onInsert, onCancel }: { reason: string | null; busy: boolean; onInsert: () => void; onCancel: () => void }) {
  const spin = useDelayGate(busy);
  const off = reason !== null || busy;
  const label = reason !== null ? `넣기 — ${reason}` : busy ? `넣기 — ${SIGNATURE_MEASURING_TEXT}` : "넣기";
  return (
    <div className="signature-dialog__footer">
      {/* 까닭 줄은 비어 있어도 자리를 지킨다 — 서명을 그리자마자 [넣기]가 위로 올라가 누르려던 자리가 비지 않게(브라우저 확인) */}
      <p className="signature-dialog__reason" aria-hidden="true">{reason}</p>
      <div className="panel__actions">
        <button type="button" className={busy ? "btn btn--primary btn--busy" : "btn btn--primary"} aria-label={label} title={reason ?? undefined}
          aria-disabled={off || undefined} aria-busy={busy || undefined} onClick={() => !off && onInsert()}>
          {spin && <span className="btn__spinner"><Spinner /></span>}
          넣기
        </button>
        <button type="button" className="btn" onClick={onCancel}>취소</button>
      </div>
      {busy && <span className="visually-hidden" role="status">{SIGNATURE_MEASURING_TEXT}</span>}
    </div>
  );
}
