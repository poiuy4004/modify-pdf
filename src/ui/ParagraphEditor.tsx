// 문단 입력 칸(5단계 D — 스펙 5.4·8.2, 계획 D22·D23). paragraph-ui 조각에만 든다.
//  - 문단 상자: 묶은 줄들의 상자 합(왼쪽 세로줄 — 3.3). 그 위에 줄바꿈 없는 <textarea>(바탕을 칠해 원래 글을 가린다. 화면에서는 상자 폭으로 흘러 보인다 — 실제 줄 나눔은 엔진이 한다).
//  - 입력·조합·키: useParagraphInput. 미리 판정: useParagraphJudge(조합 중에는 미룬다). 끝내기: useParagraphFinish. 도구 줄: ParagraphTools. 판정 자리: ParagraphVerdictNote
//    (그 안에 줄 입력 칸의 글꼴 고르기 — paragraph-font-draft.ts). 끝낼 때의 미리보기: ParagraphFlowLines. 포커스: useParagraphFocus.
//  - 끝내는 중(settling)에는 입력란을 읽기 전용으로 두고 Esc·[취소] 를 듣지 않는다(이미 이력에 들어갔을 수 있다 — 줄 입력 칸과 같다).
//  - 쪽이 돌려져 있어도 칸은 돌리지 않는다(상자 합은 층 px 의 바로 선 사각형이다).
import { useId, useMemo, useRef, type JSX } from "react";
import type { ParagraphDraft } from "../app/paragraph-flow.ts";
import { PARAGRAPH_TEXT } from "../app/paragraph-text.ts";
import type { Matrix } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { LineInfo } from "../core/line-info.ts";
import { matrixScale } from "../core/object-layer-geometry.ts";
import { LineFontChoiceSlot } from "./LineFontChooser.tsx";
import { editingRect } from "./line-marks.ts";
import type { ObjectHost, ParagraphWiring } from "./object-host.ts";
import { fontDraftOf, fontPatchTo } from "./paragraph-font-draft.ts";
import { unionRect } from "./paragraph-marks.ts";
import { paragraphFlowOf } from "./paragraph-open.ts";
import { storedFirst } from "./paragraph-select.ts";
import type { ParagraphSession } from "./paragraph-session.ts";
import { ParagraphFlowLines } from "./ParagraphFlowLines.tsx";
import { ParagraphTools } from "./ParagraphTools.tsx";
import { ParagraphVerdictNote } from "./ParagraphVerdictNote.tsx";
import { useDelayGate } from "./useDelayGate.ts";
import { useParagraphFinish } from "./useParagraphFinish.ts";
import { useParagraphFocus } from "./useParagraphFocus.ts";
import { useParagraphAutoHeight, useParagraphInput } from "./useParagraphInput.ts";
import { useParagraphJudge } from "./useParagraphJudge.ts";
import { useParagraphPanelAbove } from "./useParagraphPanelAbove.ts";
import "./ParagraphEditor.css";

interface Props { readonly page: PageId; readonly host: ObjectHost; readonly matrix: Matrix; readonly infos: readonly LineInfo[]; readonly paragraphs: ParagraphWiring; readonly session: ParagraphSession }

export function ParagraphEditor({ page, host, matrix, infos, paragraphs, session }: Props): JSX.Element {
  const flow = paragraphFlowOf(paragraphs), store = paragraphs.session, fonts = host.lines?.glyphFonts;
  const own = session.lines.map((n) => infos.find((l) => l.line === n)).filter((l): l is LineInfo => l !== undefined);
  const draft: ParagraphDraft = { lines: session.lines, prints: own.map((l) => l.print), text: session.text, ...(session.font !== undefined ? { font: session.font } : {}) };
  const rootRef = useRef<HTMLDivElement>(null), areaRef = useRef<HTMLTextAreaElement>(null);
  const noteId = useId();
  useParagraphFocus(rootRef, areaRef, host.lines, page, session.lines[0]!);
  const retryRef = useRef<() => void>(() => {});
  const fin = useParagraphFinish(flow, page, draft, () => store.close(), () => retryRef.current());
  const input = useParagraphInput(store, (k) => { if (fin.settling) return; if (k === "cancel") store.close(); else void fin.finish(false); }, fin.reset);
  const judging = useParagraphJudge(flow, page, draft, input.paused);
  retryRef.current = judging.retry;
  const spin = useDelayGate(judging.pending || fin.settling);
  const resetRef = useRef(fin.reset);
  resetRef.current = fin.reset;
  const fontPatch = useMemo(() => fontPatchTo(store, () => resetRef.current()), [store]);
  const box = unionRect(own.map((l) => editingRect(matrix, l)));
  useParagraphAutoHeight(areaRef, session.text, box.height);
  const above = useParagraphPanelAbove(rootRef, box.top + box.height);
  const shown = fin.finished !== null && !fin.finished.ok ? fin.finished : judging.judgement;
  const fontPx = (own[0]?.size ?? 0) * matrixScale(matrix);
  const fontSlot = fonts !== undefined && own[0] !== undefined
    ? <LineFontChoiceSlot fonts={fonts} session={fontPatch} inputRef={areaRef} draft={fontDraftOf({ page, line: own[0], text: session.text, judgement: shown, pending: judging.pending, settling: fin.settling, ...(session.font !== undefined ? { font: session.font } : {}) })} />
    : undefined;
  const revert = (): void => { const first = storedFirst(paragraphs.store.getState().doc?.history.present, page, session.lines); if (first !== null) flow.revert(page, first); store.close(); };
  return (
    <div ref={rootRef} className="paragraph-editor" style={{ left: box.left, top: box.top, width: box.width }} aria-busy={judging.pending || fin.settling || undefined}>
      <div className="paragraph-editor__bar" aria-hidden="true" style={{ height: box.height }} />
      <textarea ref={areaRef} className="paragraph-editor__input" aria-label={PARAGRAPH_TEXT.editorLabel} aria-describedby={noteId} spellCheck={false}
        style={{ fontSize: fontPx || undefined, lineHeight: own.length > 0 ? `${box.height / own.length}px` : undefined }} value={session.text} readOnly={fin.settling} {...input.props} />
      <ParagraphFlowLines judgement={shown} matrix={matrix} origin={box} />
      <div className="paragraph-editor__panel" data-above={above || undefined}>
        <ParagraphTools session={session} store={store} infos={infos} settling={fin.settling} onChanged={fin.reset} onFinish={() => void fin.finish(false)} onCancel={() => store.close()} onRevert={revert} />
        <p id={noteId} className="paragraph-editor__note">{PARAGRAPH_TEXT.note}</p>
        <ParagraphVerdictNote shown={shown} lines={session.lines} pending={judging.pending} spin={spin} failed={judging.failed} confirm={fin.confirm} settling={fin.settling}
          onRetry={judging.retry} onAccept={() => void fin.finish(true)} onDismiss={() => { fin.reset(); areaRef.current?.focus({ preventScroll: true }); }} font={fontSlot} />
      </div>
    </div>
  );
}
