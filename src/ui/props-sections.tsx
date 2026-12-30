// 속성 패널에서 종류·도구별 칸을 고르는 한 곳(3단계 과제 11). 이 과제는 공통 칸(상자 개체의 자리·크기·회전, 불투명도)만 둔다.
// 뒤 과제가 자기 줄을 한 줄씩 더한다:
//  - 과제 13: 도형·선·그리기의 선 색·굵기·채움, 선·화살표의 끝점 칸(덧붙임 A10 — 보이는 쪽 기준, page.rotation·visibleSize 로)
//    (KIND_ROWS 의 shape·line·ink), 도형·그리기 도구의 기본값(TOOL_ROWS)
//  - 과제 14: 이미지(비율 고정 — 공통 너비·높이 칸에도 건다, 줄인 그림 안내 — ImageProps.tsx), 과제 15: 텍스트(글꼴·크기·색·정렬·줄 간격, 글꼴 받기 진행률),
//    과제 16: 글자 표시·메모의 색(MarkProps.tsx), 글자 표시 도구의 기본 색과 「영역으로 칠하기」(키보드 길), 메모 도구의 기본 색, 과제 17: 서명
// 고른 것이 없고 도구가 켜져 있으면 그 도구의 기본값 칸(TOOL_ROWS — 과제 13: 도형·선·그리기).
// 숫자 칸은 PanelNumberField 를 이름표·단위·걸음·범위를 넘겨 다시 쓴다.
import { useId, useState, type JSX } from "react";
import type { ToolId } from "../app/app-store.ts";
import type { ObjectEdit } from "../app/object-edit.ts";
import type { AssetStore } from "../app/asset-store.ts";
import type { Rotation } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { PageSize } from "../core/object-geometry.ts";
import { keepRatioDefault } from "../core/object-drag.ts";
import { isSignatureText, signatureSizeForBox } from "../core/signature-text.ts";
import { isBoxed, type ObjectId, type ObjectKind, type PageObject } from "../core/objects.ts";
import { PanelNumberField } from "./PanelNumberField.tsx";
import { ObjectStyleRows, ToolStyleRows } from "./ShapeProps.tsx";
import { RatioLockRow } from "./RatioLockRow.tsx";
import { ImageRows } from "./ImageProps.tsx";
import { TextObjectRows, TextToolRows } from "./TextProps.tsx";
import { ColorObjectRows, MarkToolRows, NoteToolRows } from "./MarkProps.tsx";
import type { TextHost } from "./text-editing.ts";
import type { ObjectHost } from "./object-host.ts";
import { RedactToolRows } from "./RedactSlot.tsx";
import {
  FIELD_DECIMALS, FIELD_LABELS, FIELD_STEPS, FIELD_UNITS, adjustedText, displayNumber, fieldRange, formatField, hasOpacity, invalidText, panelCommit, panelValue,
  type PanelField,
} from "./panel-fields.ts";

/** 고른 개체 하나 */
export interface SectionTarget {
  readonly id: ObjectId;
  readonly obj: PageObject;
}

/** 칸이 기준으로 삼는 쪽: 고른 개체의 쪽(고른 것이 없으면 보기의 지금 쪽) */
export interface SectionPage {
  /** 그 쪽(과제 16 — 영역으로 칠하기가 넣을 쪽). 시험의 쪽 값에는 없을 수 있다 */
  readonly id?: PageId;
  /** 쪽 공간 크기(쪽 단위, 돌리기 전) */
  readonly size: PageSize;
  readonly userUnit: number;
  /** 쪽의 그리는 회전 R(원본 /Rotate + 더한 회전) — 패널 숫자는 이 회전을 적용한 보이는 쪽 기준(덧붙임 A10) */
  readonly rotation: Rotation;
  /** 보이는 쪽 크기(pt — userUnit·회전 반영) */
  readonly visibleSize: PageSize;
}

export interface PropsSectionProps {
  readonly kind: ObjectKind | null;
  readonly tool: ToolId;
  /** 고른 개체 하나(kind 가 null 이 아니면 있다) */
  readonly target: SectionTarget | null;
  /** 기준 쪽(target 이 있으면 반드시 있다). 쪽 크기를 모르면 null */
  readonly page: SectionPage | null;
  readonly objects: ObjectEdit;
  /** 막힌 까닭을 적은 요소의 id(보기 전용·끼워 넣는 중). 있으면 칸은 읽기 전용 */
  readonly blockedBy: string | null;
  readonly announce: (text: string) => void;
  /** 숫자 칸이 commit 에 성공한 직후 부른다 — 그 commit 의 「바꿨습니다」 상태 알림을 읽지 않는다(칸이 값을 읽는다 — 과제 11 검토 I2) */
  readonly quietStatus: () => void;
  /** 그림 자산 창고(과제 14 — 이미지 줄이 줄인 그림의 원래 크기를 읽는다). 없으면 그 안내를 보이지 않는다 */
  readonly assets?: Pick<AssetStore, "get" | "subscribe">;
  /** 텍스트 상자(과제 15 — 서식 바꾸기·너비·글꼴 받기 진행). 없으면 텍스트 줄이 바꾸지 못한다 */
  readonly text?: TextHost;
  /** 가리기 도구 칸(5단계 B1 과제 11b — 영역 넣기·「이 쪽의 가리기」)이 쓰는 개체 층 연결. 없으면 사용법 한 줄만 */
  readonly redactHost?: ObjectHost;
}

/** 공통 너비·높이 칸의 비율 고정(과제 14 — 덧붙임 A10: 그림은 기본 켬. 고른 개체가 바뀌면 PropsSection 이 새로 만들어져 다시 켬) */
export interface RatioLock {
  readonly locked: boolean;
  set(locked: boolean): void;
}

/** 고른 개체 하나가 있을 때 종류별 줄이 받는 것(ShapeProps.tsx 등 뒤 과제의 줄이 쓴다) */
export type TargetProps = PropsSectionProps & { target: SectionTarget; page: SectionPage; ratio: RatioLock };

/** 종류별 줄(공통 칸 아래에 붙는다). 과제 13~17 이 자기 종류의 줄을 더한다 */
const KIND_ROWS: Partial<Record<ObjectKind, (p: TargetProps) => JSX.Element | null>> = {
  // 과제 13: 선 색·굵기·채움(선·화살표는 끝점 칸까지)
  shape: (p) => <ObjectStyleRows {...p} />,
  line: (p) => <ObjectStyleRows {...p} />,
  // 과제 17: 그린 서명은 그림처럼 비율 고정이 기본(keepRatioDefault — 손잡이 끌기와 같은 술어). 자유 그리기는 아니다(스펙 4.2)
  ink: (p) => <><ObjectStyleRows {...p} />{keepRatioDefault(p.target.obj) && <RatioLockRow ratio={p.ratio} blockedBy={p.blockedBy} />}</>,
  // 과제 14: 비율 고정·손잡이 안내·줄인 그림의 원래 크기
  image: (p) => <ImageRows {...p} />,
  // 과제 15: 글꼴·크기·색·정렬·줄 간격, 글꼴 받기 진행률
  text: (p) => <TextObjectRows {...p} />,
  // 과제 16: 색(글자 표시는 고르기·색 바꾸기·지우기만 — 옮기기·크기 바꾸기 없음)
  mark: (p) => <ColorObjectRows {...p} />,
  note: (p) => <ColorObjectRows {...p} />,
};


/** 도구별 기본값 줄(고른 것이 없을 때). 과제 13~17 이 자기 도구의 줄을 더한다 */
const TOOL_ROWS: Partial<Record<ToolId, (p: PropsSectionProps) => JSX.Element | null>> = {
  // 과제 13: 도형·선·그리기 도구의 기본값(tool-defaults.ts)
  rect: (p) => <ToolStyleRows {...p} />,
  ellipse: (p) => <ToolStyleRows {...p} />,
  line: (p) => <ToolStyleRows {...p} />,
  arrow: (p) => <ToolStyleRows {...p} />,
  draw: (p) => <ToolStyleRows {...p} />,
  // 과제 15: 텍스트 도구의 기본값(쓰는 중인 새 상자도 따른다)
  text: (p) => <TextToolRows {...p} />,
  // 과제 16: 글자 표시 도구의 기본 색과 영역으로 칠하기, 메모 도구의 기본 색
  highlight: (p) => <MarkToolRows {...p} />,
  underline: (p) => <MarkToolRows {...p} />,
  strike: (p) => <MarkToolRows {...p} />,
  note: (p) => <NoteToolRows {...p} />,
  // 5단계 B1 과제 11b: 가리기 도구 — 사용법·영역 넣기·「이 쪽의 가리기」(늦게 불러온 덩어리의 RedactPanel)
  redact: (p) => <RedactToolRows {...p} />,
};

const BOX_FIELDS: readonly PanelField[] = ["x", "y", "w", "h", "angle"];

/**
 * 그 개체에 보이는 공통 칸: 상자 개체는 자리·크기·회전, 불투명도가 있으면 불투명도.
 * 텍스트 상자(과제 15, 덧붙임 A10): 높이는 엔진이 잰 값이라 읽기 전용(TEXT_HEIGHT_REASON), 너비는 text-flow resizeWidth 로(왼위 꼭짓점 고정, 높이를 다시 잰다).
 */
function commonFields(o: PageObject): PanelField[] {
  return [...(isBoxed(o) ? BOX_FIELDS : []), ...(hasOpacity(o) ? (["opacity"] as const) : [])];
}

/** 칸 하나를 넣는다: 수가 아니면 되돌리고 알림, 범위 밖이면 맞춘 값으로 넣고 알림, 받지 않으면(막힘) 되돌리고 그 까닭을 알림 */
function commitField(p: TargetProps, field: PanelField, text: string): void {
  const { id, obj } = p.target;
  const { size, userUnit, rotation } = p.page;
  // 공통 너비·높이 칸의 비율 고정: 손잡이 끌기와 같은 술어(이미지·서명). 글자 서명은 아래에서 글자 크기로 바꾼다
  const keepRatio = keepRatioDefault(obj) && p.ratio.locked;
  const r = panelCommit(obj, field, text, size, userUnit, rotation, keepRatio);
  if (r.kind === "invalid") return p.announce(invalidText(field));
  if (r.kind === "same") return;
  // 글자 서명: 너비·높이 칸은 글자 크기를 비율대로 바꾸고 다시 재 상자를 맞춘다(과제 17 수정 2회차 — signature-text.ts)
  if (isSignatureText(obj) && (field === "w" || field === "h") && r.next.kind === "text") {
    const want = signatureSizeForBox(obj, field, r.next.frame, userUnit);
    return commitSignatureSize(p, want.size, field, want.clamped ? formatField(field, want.box * userUnit) : null);
  }
  if (obj.kind === "text" && field === "w" && r.next.kind === "text") return commitTextWidth(p, r.next.frame.w, r.adjusted ? r.shown : null);
  // 같은 개체·같은 칸을 1초 안에 이어 바꾸면 한 칸으로 합친다(계획 결정 18 — prop:{번호}:{칸})
  if (!p.objects.change({ [id]: r.next }, { key: `prop:${id}:${field}` })) return p.announce(p.objects.blockReason() ?? invalidText(field));
  p.quietStatus();
  if (r.adjusted) p.announce(adjustedText(field, r.shown));
}

/** 텍스트 상자 너비: 글꼴을 받은 뒤 높이를 다시 재 넣는다(text-flow resizeWidth) */
function commitTextWidth(p: TargetProps, width: number, adjusted: string | null): void {
  const flow = p.text?.flow;
  if (flow === undefined) return p.announce(invalidText("w"));
  flow.resizeWidth(p.target.id, width).then(
    () => {
      p.quietStatus();
      if (adjusted !== null) p.announce(adjustedText("w", adjusted));
    },
    (e: unknown) => p.announce(e instanceof Error && e.message !== "" ? e.message : invalidText("w")),
  );
}

/** 글자 서명의 너비·높이: 그 크기가 되게 글자 크기를 바꾼다(text-flow restyle — 다시 재 왼위 고정). 잰 뒤의 상자는 그 값과 조금 다를 수 있다 */
function commitSignatureSize(p: TargetProps, size: number, field: "w" | "h", adjusted: string | null): void {
  const flow = p.text?.flow;
  if (flow === undefined) return p.announce(invalidText(field));
  flow.restyle([p.target.id], { size }, false, { key: `prop:${p.target.id}:${field}` }).then(
    (note) => {
      p.quietStatus();
      // 쪽에 맞춰 줄였으면 그것을, 글자 크기 범위로 죄었으면 맞춘 값을 알린다(과제 17 수정 3회차 — 재검토 I2·Minor 4)
      if (note !== null) p.announce(note);
      else if (adjusted !== null) p.announce(adjustedText(field, adjusted));
    },
    (e: unknown) => p.announce(e instanceof Error && e.message !== "" ? e.message : invalidText(field)),
  );
}

/** 텍스트 상자의 높이 칸이 읽기 전용인 까닭(과제 15 가 정한 문구) */
export const TEXT_HEIGHT_REASON = "높이는 글에 맞춰 정해집니다";

function CommonFields(p: TargetProps) {
  const { obj } = p.target;
  const { size, userUnit, rotation } = p.page;
  const heightReason = useId();
  const fields = commonFields(obj);
  if (fields.length === 0) return null;
  // 글자 서명은 높이 칸도 쓸 수 있다(글자 크기가 비율대로 — 과제 17 수정 2회차)
  const isText = obj.kind === "text" && !isSignatureText(obj);
  return (
    <div className="props__fields">
      {fields.map((field) => (
        <PanelNumberField key={field} focusKey={`field:${field}`} label={FIELD_LABELS[field]} unit={FIELD_UNITS[field]} step={FIELD_STEPS[field]}
          decimals={FIELD_DECIMALS[field]} value={displayNumber(field, panelValue(obj, field, size, userUnit, rotation) ?? 0)}
          range={fieldRange(obj, field, size, userUnit, rotation)} blockedBy={p.blockedBy ?? (isText && field === "h" ? heightReason : null)}
          onCommit={(text) => commitField(p, field, text)} />
      ))}
      {isText && <p id={heightReason} className="props__hint">{TEXT_HEIGHT_REASON}</p>}
    </div>
  );
}

export function PropsSection(p: PropsSectionProps): JSX.Element | null {
  const [locked, setLocked] = useState(true);
  if (p.kind === null || p.target === null || p.page === null) return TOOL_ROWS[p.tool]?.(p) ?? null;
  const tp: TargetProps = { ...p, target: p.target, page: p.page, ratio: { locked, set: setLocked } };
  return (
    <>
      <CommonFields {...tp} />
      {KIND_ROWS[p.kind]?.(tp) ?? null}
    </>
  );
}
