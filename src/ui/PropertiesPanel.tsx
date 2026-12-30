import { useId, useRef, type KeyboardEvent } from "react";
import type { AppState, ObjectSelection, ToolId } from "../app/app-store.ts";
import type { ObjectEdit } from "../app/object-edit.ts";
import { pageSpaceSize, type PageGeometry } from "../core/coords.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import { visiblePageSize } from "../core/object-panel.ts";
import type { OrderMove } from "../core/object-ops.ts";
import { objectLabel, type ObjectId, type PageObject } from "../core/objects.ts";
import { currentPageId } from "./object-scope.ts";
import { orderEndReason } from "./panel-fields.ts";
import { PropsSection, type PropsSectionProps, type SectionPage } from "./props-sections.tsx";
import { LineEditsSummary } from "./LineEditsSummary.tsx";
import { LineFormatPanel } from "./LineFormatPanel.tsx";
import { LINE_TEXT } from "../app/line-text.ts";
import type { LineWiring } from "./object-host.ts";
import { useLineFormatTarget } from "./useLineFormatTarget.ts";
import { SELECTION_CLEARED_TEXT, closeProperties, toolBlockReason, toolLabel } from "./tool-meta.ts";
import { toolbarButtonProps } from "./toolbar-button.ts";
import { usePanelFocus } from "./usePanelFocus.ts";
import "./PropertiesPanel.css";

interface Props {
  state: AppState;
  objects: ObjectEdit;
  geometryOf: (page: PageId) => PageGeometry | undefined;
  /** 칸을 되돌리거나 맞췄을 때의 알림(앱 수준 상태 알림). 없으면 읽지 않는다 */
  onAnnounce?: (text: string) => void;
  /** 숫자 칸이 commit 에 성공한 직후 — 그 commit 의 상태 알림을 읽지 않게(useObjectAnnouncement 의 quietNextStatus) */
  onQuietStatus?: () => void;
  /** 그림 자산 창고(과제 14 — 이미지 줄이 줄인 그림의 원래 크기를 읽는다) */
  assets?: PropsSectionProps["assets"];
  /** 텍스트 상자(과제 15) */
  text?: PropsSectionProps["text"];
  /** 그 쪽으로 가기(4단계 A 과제 14 — 글 편집 요약의 쪽 목록). 없으면 요약을 그리지 않는다 */
  onGoToPage?: (pageIndex: number) => void;
  /** 글 고치기 연결(4단계 B 과제 10 — 줄 서식 묶음). 없으면 묶음을 그리지 않는다 */
  lines?: LineWiring;
  /** 가리기 도구 칸(5단계 B1 과제 11b)이 쓰는 개체 층 연결. 없으면 그 칸은 사용법 한 줄 */
  redactHost?: PropsSectionProps["redactHost"];
}

const ORDER_BUTTONS: readonly { move: OrderMove; label: string }[] = [
  { move: "back", label: "맨 뒤로" },
  { move: "backward", label: "뒤로" },
  { move: "forward", label: "앞으로" },
  { move: "front", label: "맨 앞으로" },
];

const noop = () => {};

/** 접혀 있을 때 빈 칸이 고장처럼 보이지 않게 두는 안내(과제 11 판정) */
export const PROPS_EMPTY_TEXT = "개체를 고르거나 넣기 도구를 고르면 속성이 여기에 나옵니다";

/** 단추 하나: 막히면 aria-disabled + 이름표 "{이름} — {이유}"(도구 모음 버튼과 같은 규칙). focusKey 는 포커스 되살리기의 열쇠 */
function ActionButton({ label, why, focusKey, onPress }: { label: string; why: string | null; focusKey: string; onPress: () => void }) {
  return (
    <button type="button" className="btn props__btn" aria-label={why === null ? undefined : `${label} — ${why}`} title={why === null ? undefined : `${label} — ${why}`}
      data-focus-key={focusKey} {...toolbarButtonProps({ disabled: why !== null, onPress })}>
      {label}
    </button>
  );
}

/** [닫기]·패널 Esc 뒤 포커스를 문서 영역으로 */
const focusDocPane = () => requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-doc-pane]")?.focus());

/** 순서(하나 고름, 글자 표시·메모 빼고 — 2×2)·복제(글자 표시·메모가 섞이지 않을 때)·지우기 단추. 사라진 단추의 포커스는 usePanelFocus 가 옮긴다 */
function PanelActions({ ids, objs, layer, objects, blocked }: { ids: readonly ObjectId[]; objs: readonly PageObject[]; layer: readonly ObjectId[]; objects: ObjectEdit; blocked: string | null }) {
  const plain = objs.every((o) => o.kind !== "mark" && o.kind !== "note");
  return (
    <>
      {ids.length === 1 && plain && (
        <div className="props__actions props__actions--order" role="group" aria-label="순서">
          {ORDER_BUTTONS.map(({ move, label }) => (
            <ActionButton key={move} label={label} why={blocked ?? orderEndReason(layer, ids, move)} focusKey={`order:${move}`} onPress={() => objects.reorder(ids, move)} />
          ))}
        </div>
      )}
      <div className="props__actions">
        {plain && <ActionButton label="복제" why={blocked} focusKey="duplicate" onPress={() => objects.duplicate(ids)} />}
        <ActionButton label="지우기" why={blocked} focusKey="remove" onPress={() => objects.remove(ids)} />
      </div>
    </>
  );
}

/** 고른 개체(지금 상태에 있는 것만, 고른 차례)와 그 쪽의 그리는 순서 */
function selected(present: DocState | undefined, page: PageId | null, ids: readonly ObjectId[]) {
  if (present === undefined || page === null) return { ids: [] as ObjectId[], objs: [] as PageObject[], layer: [] as ObjectId[] };
  const live = ids.filter((id) => Object.hasOwn(present.objects, id));
  const layer = Object.hasOwn(present.layers, page) ? (present.layers[page] ?? []) : [];
  return { ids: live, objs: live.map((id) => present.objects[id]!), layer };
}

/** 칸의 기준 쪽: 고른 개체의 쪽, 고른 것이 없으면 보기의 지금 쪽. 크기를 모르면 null */
function sectionPage(state: AppState, geometryOf: Props["geometryOf"]): SectionPage | null {
  const page = state.objectSel.page ?? currentPageId(state);
  const g = page === null ? undefined : geometryOf(page);
  if (g === undefined) return null;
  const size = pageSpaceSize(g);
  const vis = visiblePageSize(size, g.rotation);
  return { id: page!, size, userUnit: g.userUnit, rotation: g.rotation, visibleSize: { width: vis.width * g.userUnit, height: vis.height * g.userUnit } };
}

/** [닫기]·패널 안 Esc(입력란의 고치던 글 버리기·IME 조합이 먼저): 고른 것을 풀고 선택 도구로, 포커스는 문서 영역으로 */
function usePanelClose(tool: ToolId, sel: ObjectSelection, objects: ObjectEdit, collapsed: boolean, onAnnounce: (text: string) => void) {
  const close = () => {
    if (closeProperties(tool, sel, objects)) onAnnounce(SELECTION_CLEARED_TEXT);
    focusDocPane();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Escape" || collapsed || e.defaultPrevented || e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    close();
  };
  return { close, onKeyDown };
}

const headingOf = (ids: readonly ObjectId[], objs: readonly PageObject[], tool: ToolId): string =>
  ids.length > 1 ? `개체 ${ids.length}개` : ids.length === 1 ? objectLabel(objs[0]!) : toolLabel(tool);

// 속성 패널(aside.editor__props — 스펙 4.1, 과제 11): 고른 개체 또는 켜진 도구의 속성. 고른 것이 없고 선택 도구면 접는다(data-collapsed).
// 하나: 공통 칸(PropsSection — 보이는 쪽 기준 숫자)과 순서·복제·지우기, 여럿: "개체 {n}개"와 복제·지우기, 고른 것 없이 도구가 켜져 있으면
// 그 도구의 기본값 칸(과제 13~17). 보기 전용·끼워 넣는 중이면 칸은 읽기 전용이고 단추는 막히며 까닭을 보인다. 접힌 동안은 제목과 안내 한 줄
// (막혔으면 그 까닭)만 — 넓은 창에서 칸 폭은 늘 그대로다(Editor.css). 좁은 창에서는 열릴 때만 겹쳐 뜨므로 [닫기]·Esc 로 닫는다.
// 패널 안의 포커스가 요소째 사라지면 usePanelFocus 가 옮긴다. 동기 상태만 그린다(기다리는 데이터 없음 — 로딩 표시 없음).
// 4단계 A 과제 14: 개체를 고르지 않았고 문서에 글 편집이 있으면 "글 편집" 요약(LineEditsSummary — 접혔을 때는 안내 한 줄 아래, 도구가 켜졌을 때는
// 도구 칸 아래). 접힘 규칙은 그대로다(좁은 창에서는 접힌 패널이 보이지 않는다 — 요약 때문에 문서 위에 패널을 띄우지 않는다).
// 4단계 B 과제 10(D21): 개체를 고르지 않았고 줄 서식의 대상(입력 중인 줄, 또는 줄 층의 고칠 수 있는 포커스 줄 — useLineFormatTarget)이 있으면
// 패널을 펴고 도구 칸 대신 줄 서식 묶음(LineFormatPanel)을 그린다. 개체를 골랐으면 개체 속성이 먼저다(포커스가 있는 곳이 대상을 정한다).
// 묶음의 기다림(엔진 판정)은 묶음 안에서 보인다(스피너·aria-busy).
export function PropertiesPanel({ state, objects, geometryOf, onAnnounce = noop, onQuietStatus = noop, assets, text, onGoToPage, lines, redactHost }: Props) {
  const reasonId = useId();
  const asideRef = useRef<HTMLElement>(null);
  const { doc, tool, objectSel } = state;
  const { ids, objs, layer } = selected(doc?.history.present, objectSel.page, objectSel.ids);
  const lineTarget = useLineFormatTarget(doc?.history.present, lines);
  const formatLine = doc !== null && ids.length === 0 && lines !== undefined ? lineTarget : null;
  const collapsed = doc === null || (ids.length === 0 && tool === "select" && formatLine === null);
  const blocked = doc === null ? null : toolBlockReason(doc.viewOnly !== null, state.editLock !== null);
  const page = doc === null ? null : sectionPage(state, geometryOf);
  const one = ids.length === 1 && page !== null ? { id: ids[0]!, obj: objs[0]! } : null;
  const lineSummary = doc !== null && ids.length === 0 && onGoToPage !== undefined ? <LineEditsSummary present={doc.history.present} onGoToPage={onGoToPage} /> : null;
  const { close, onKeyDown } = usePanelClose(tool, objectSel, objects, collapsed, onAnnounce);
  usePanelFocus(asideRef, objectSel);
  return (
    <aside ref={asideRef} className="editor__props" aria-labelledby="props-title" data-collapsed={collapsed ? "true" : undefined} onKeyDown={onKeyDown}>
      <div className="props__head">
        <h2 id="props-title" className="editor__props-title">속성</h2>
        {!collapsed && (
          <button type="button" className="props__close" aria-label="속성 닫기" title="속성 닫기" onClick={close}>
            <svg viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" focusable="false"><path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" /></svg>
          </button>
        )}
      </div>
      {collapsed && doc !== null && <p className="props__empty">{blocked ?? PROPS_EMPTY_TEXT}</p>}
      {collapsed && lineSummary}
      {!collapsed && (
        <div className="props__body">
          <h3 className="props__heading">{formatLine === null ? headingOf(ids, objs, tool) : LINE_TEXT.toolLabel}</h3>
          {blocked !== null && <p id={reasonId} className="props__reason">{blocked}</p>}
          {formatLine !== null && lines !== undefined && (
            <LineFormatPanel key={`${formatLine.page}:${formatLine.line.line}:${formatLine.draft === null ? "layer" : "draft"}`} lines={lines} target={formatLine}
              userUnit={geometryOf(formatLine.page)?.userUnit ?? 1} blocked={blocked} announce={onAnnounce} />
          )}
          {formatLine === null && (ids.length === 0 || one !== null) && (
            <PropsSection key={one?.id ?? `tool:${tool}`} kind={one === null ? null : one.obj.kind} tool={tool} target={one} page={page} objects={objects}
              blockedBy={blocked === null ? null : reasonId} announce={onAnnounce} quietStatus={onQuietStatus} {...(assets === undefined ? {} : { assets })}
              {...(text === undefined ? {} : { text })} {...(redactHost === undefined ? {} : { redactHost })} />
          )}
          {ids.length > 0 && <PanelActions ids={ids} objs={objs} layer={layer} objects={objects} blocked={blocked} />}
          {lineSummary}
        </div>
      )}
    </aside>
  );
}
