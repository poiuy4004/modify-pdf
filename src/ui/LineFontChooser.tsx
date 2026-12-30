// 글꼴 고르기 자리(4단계 C 과제 11 — 계획 D19·D22·Global 7, 스펙 5.2·5.6·7.3): 줄 입력 칸 아래 .line-editor__notes 안(입력 칸 뿌리 안 —
// useLineOutside 가 안쪽으로 본다. Tab 으로 입력 칸에서 여기로 와도 끝내지 않는다). 무엇을 보일지는 line-font-view.ts, 동작은 useLineFontChoice.ts.
//  - 대체 글꼴 받기([다른 글꼴로 넣기]) → FontProgress(진행률 바 + [취소]·실패면 [다시 시도] — 총 바이트를 안다)
//  - 보유 후보 받기·견주기 → 한 진행률 바(받기 "‘이름’ 받는 중 n/N" → 단계 n/3, 전체 기준·되돌아가지 않음, 100% 면 곧바로 끝남 문구) + [취소](받기도 끊는다)
//    + 오래 걸림 안내(10초를 넘을 수 있다). 받기 실패는 같은 자리 failed + [다시 시도](과제 13 수정 1)
//  - 단추를 눌러 첫 상태가 오기 전(파일 읽기 등) → 그 단추 안 스피너(200ms 지연·300ms 유지 — useDelayGate), 단추는 곧바로 aria-disabled
//  - 찾지 못함·거절 → 같은 자리 문구 + 다음 길 단추 / 실패 → 문구 + [다시 시도] / 고름 → 고른 글꼴 + [글꼴 바꾸기]
// 단추는 type="button", 누르기(mousedown)는 입력 칸의 포커스를 지킨다(B 의 pressKeepsInput 과 같은 꼴). 목록은 나타나면 포커스를 받고, 목록·파일
// 창이 닫히면 입력 칸으로. 자리 안 Esc = 입력 칸으로(preventDefault·stopPropagation — 줄 층의 Esc 로 새지 않게). 알림은 Slot 의 role="status" 하나.
import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type RefObject } from "react";
import { FontProgress } from "./FontProgress.tsx";
import { chooserAnnouncement, FONT_CHOOSER_TEXT, fontChoiceView, type AskButton, type ChooserView } from "./line-font-view.ts";
import { pressKeepsInput } from "./line-format-view.ts";
import type { LineDraft, LineSessionStore } from "./line-session.ts";
import { ProgressBar } from "./ProgressBar.tsx";
import { Spinner } from "./Spinner.tsx";
import { useDelayGate } from "./useDelayGate.ts";
import type { ChoiceBox } from "./line-font-box.ts";
import type { GlyphFontWiring } from "./object-host.ts";
import { useLineFontChoice } from "./useLineFontChoice.ts";
import "./LineFontChooser.css";

/** 받아들이는 글꼴 파일(스펙 7.3 — .ttf·.otf·.ttc) */
const FONT_ACCEPT = ".ttf,.otf,.ttc,font/ttf,font/otf,font/collection";

/** session·inputRef 는 쓰는 것만 받는다 — 문단 입력 칸(5단계 D 과제 14)도 이 자리를 단다(초안·글꼴 담기를 옮겨서 — paragraph-font-draft.ts) */
interface SlotProps {
  readonly fonts: GlyphFontWiring;
  readonly session: Pick<LineSessionStore, "patch">;
  readonly draft: LineDraft;
  readonly inputRef: RefObject<HTMLElement | null>;
}

/**
 * 입력 칸이 다는 자리: 상태·동작을 잇는다. 알림 영역(role="status")은 이 자리에 늘 붙어 있고 글만 바뀐다(과제 13 수정 1 I1 — 고르기 자리가 곧바로
 * 묻기·고름으로 나타나도 영역은 먼저 있던 같은 요소다. 글을 든 채 새로 붙은 영역은 읽히지 않는다 — LiveStatus 관례). 숨김 감싸개 밖에 둔다
 */
export function LineFontChoiceSlot({ fonts, session, draft, inputRef }: SlotProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const c = useLineFontChoice({ fonts, session, draft, inputRef, rootRef });
  return (
    <div ref={rootRef} className="line-font-slot">
      <p className="visually-hidden" role="status" aria-live="polite">{chooserAnnouncement(c.shown, c.box.state, c.box.floor)}</p>
      {c.shown && (
        <LineFontChooser box={c.box} owned={fonts.owned} locked={draft.status === "settling"}
          onLocal={c.onLocal} onFile={c.onFile} onFallback={c.onFallback} onCancel={c.onCancel} onChange={c.onChange}
          onRetry={c.onRetry} onPick={c.onPick} onEscape={c.onEscape} focusInput={() => inputRef.current?.focus({ preventScroll: true })} />
      )}
    </div>
  );
}

export interface ChooserProps {
  readonly box: ChoiceBox;
  readonly owned: GlyphFontWiring["owned"];
  /** 끝내는 중 — 단추를 막는다 */
  readonly locked: boolean;
  readonly onLocal: () => void;
  readonly onFile: (file: File) => void;
  readonly onFallback: () => void;
  readonly onCancel: () => void;
  /** [글꼴 바꾸기] — byKeyboard: 키보드로 눌렀다(그때만 포커스를 첫 단추로) */
  readonly onChange: (byKeyboard: boolean) => void;
  readonly onRetry: () => void;
  readonly onPick: (value: number) => void;
  readonly onEscape: () => void;
  readonly focusInput: () => void;
}

export function LineFontChooser(p: ChooserProps) {
  const view = fontChoiceView(p.box.state, p.box.floor);
  const busy = p.box.busy !== null || view.kind === "judging" || view.kind === "judged" || view.kind === "owned-loading";
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    p.onEscape();
  };
  // 단추 누르기는 입력 칸의 포커스를 지킨다(목록 고르기도 — 고르면 입력 칸으로 간다)
  const onMouseDown = (e: MouseEvent<HTMLDivElement>) => void (pressKeepsInput(true, e.target instanceof Element ? e.target : null) && e.preventDefault());
  return (
    <div className="line-font" role="group" aria-label={FONT_CHOOSER_TEXT.region} aria-busy={busy || undefined}
      onKeyDown={onKeyDown} onMouseDown={onMouseDown}>
      <ChooserBody view={view} {...p} />
    </div>
  );
}

function ChooserBody({ view, ...p }: ChooserProps & { readonly view: ChooserView }) {
  switch (view.kind) {
    case "hidden": return null;
    case "owned-loading": return <FontProgress fonts={p.owned} fontKey={view.key} onRetry={p.onFallback} />;
    case "judging": return <JudgingRow view={view} onCancel={p.onCancel} />;
    case "judged": return <p className="line-font__text">{view.text}</p>;
    case "ask": return <AskRow view={view} {...p} />;
    case "pick": return <PickList view={view} onPick={p.onPick} onCancel={p.onCancel} />;
    case "chosen": return <TextWithButton text={view.text} label={FONT_CHOOSER_TEXT.change} onClick={(e) => p.onChange(e.detail === 0)} locked={p.locked} />;
    case "failed": return <TextWithButton text={view.text} label={FONT_CHOOSER_TEXT.retry} onClick={() => p.onRetry()} locked={p.locked} error />;
  }
}

function JudgingRow({ view, onCancel }: { readonly view: Extract<ChooserView, { kind: "judging" }>; readonly onCancel: () => void }) {
  return (
    <>
      <div className="line-font__row">
        <ProgressBar label={view.label} value={Math.round(view.ratio * 1000)} max={1000} detail={view.detail} />
        <button type="button" className="btn line-font__btn" onClick={onCancel}>{FONT_CHOOSER_TEXT.cancel}</button>
      </div>
      <p className="line-font__note">{view.note}</p>
    </>
  );
}

function TextWithButton({ text, label, onClick, locked, error }: { text: string; label: string; onClick: (e: MouseEvent<HTMLButtonElement>) => void; locked: boolean; error?: boolean }) {
  return (
    <p className={error ? "line-font__text line-font__text--error" : "line-font__text"}>
      {error && <span className="line-editor__icon" aria-hidden="true">!</span>}
      {text}{" "}
      <button type="button" className="btn line-font__btn" aria-disabled={locked || undefined} onClick={(e) => void (!locked && onClick(e))}>{label}</button>
    </p>
  );
}

function AskRow({ view, box, locked, onLocal, onFile, onFallback, focusInput }: ChooserProps & { readonly view: Extract<ChooserView, { kind: "ask" }> }) {
  const file = useRef<HTMLInputElement>(null);
  const off = locked || box.busy !== null;
  const press = (b: AskButton) => () => {
    if (off) return;
    if (b === "local") onLocal(); // 활성화 안에서 곧바로
    else if (b === "file") file.current?.click();
    else onFallback();
  };
  const label: Record<AskButton, string> = { local: FONT_CHOOSER_TEXT.local, file: FONT_CHOOSER_TEXT.file, fallback: view.fallbackLabel };
  return (
    <>
      {view.note !== undefined && <p className="line-font__text line-font__text--muted">{view.note}</p>}
      <p className="line-font__text">{view.text}</p>
      <div className="line-font__buttons">
        {view.buttons.map((b) => <AskButtonView key={b} label={label[b]} spin={box.busy === b} off={off} onClick={press(b)} />)}
      </div>
      <p className="line-font__note">{view.fileNote}</p>
      <FileField inputRef={file} onFile={onFile} focusInput={focusInput} />
    </>
  );
}

/** 단추 안 스피너: 라벨 자리를 지킨 채(너비가 흔들리지 않게) 위에 얹는다 */
function AskButtonView({ label, spin, off, onClick }: { label: string; spin: boolean; off: boolean; onClick: () => void }) {
  const show = useDelayGate(spin);
  return (
    <button type="button" className="btn line-font__btn" aria-disabled={off || undefined} data-spin={show ? "" : undefined} onClick={onClick}>
      <span className="line-font__label">{label}</span>
      {show && <span className="line-font__spin"><Spinner /><span className="visually-hidden">{FONT_CHOOSER_TEXT.working}</span></span>}
    </button>
  );
}

/** 숨은 파일 칸: 고르거나 창을 닫으면 입력 칸으로 포커스를 돌린다 */
function FileField({ inputRef, onFile, focusInput }: { inputRef: RefObject<HTMLInputElement | null>; onFile: (f: File) => void; focusInput: () => void }) {
  useEffect(() => {
    const el = inputRef.current;
    if (el === null) return;
    el.addEventListener("cancel", focusInput); // 파일 창을 닫음(React 는 cancel 을 이 요소에 잇지 않아 직접 듣는다)
    return () => el.removeEventListener("cancel", focusInput);
  }, [inputRef, focusInput]);
  return (
    <input ref={inputRef} type="file" accept={FONT_ACCEPT} hidden tabIndex={-1} onChange={(e) => {
      const f = e.currentTarget.files?.[0];
      e.currentTarget.value = "";
      focusInput();
      if (f !== undefined) onFile(f);
    }} />
  );
}

/** 목록(이 PC 에서 찾은 글꼴·파일 안의 글꼴): 나타나면 첫 항목에 포커스 */
function PickList({ view, onPick, onCancel }: { readonly view: Extract<ChooserView, { kind: "pick" }>; readonly onPick: (v: number) => void; readonly onCancel: () => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus({ preventScroll: true }), []);
  return (
    <>
      <p className="line-font__text">{view.text}</p>
      <ul className="line-font__list">
        {view.options.map((o, i) => (
          <li key={o.value}>
            <button ref={i === 0 ? first : undefined} type="button" className="line-font__option" onClick={() => onPick(o.value)}>
              <span>{o.name}</span>{o.sub !== "" && <span className="line-font__sub">{o.sub}</span>}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="btn line-font__btn" onClick={onCancel}>{FONT_CHOOSER_TEXT.cancel}</button>
    </>
  );
}
