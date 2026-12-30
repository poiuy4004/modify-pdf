// 확인 창 「남을 곳」 절(5단계 B3 과제 15 — 계획 D12·D13·D15). 보일 값은 redact-remnants-view.ts 가 만들고 이 파일은 그리기만 맡는다.
//  - 결과(review)에서만 그린다. 계산 중에는 셈 칸의 진행률 바 하나가 이 절까지 맡는다(한 데이터 경계에 표시 하나 — 남은 곳 구간 이름 "남은 곳 찾기 n/N").
//    오류는 확인 창의 오류 칸·[다시 시도]가, 빈 결과는 빈 문구가 맡는다.
//  - 토글은 aria-pressed 단추. 잠긴 토글은 aria-disabled(포커스가 남아 Tab 으로 닿고 옆 글을 읽을 수 있다 — toolbar-button.ts 규칙) + 옆 글.
//    토글은 상태 안의 동기 값이라 표시가 없다. 단추는 묶음 제목을 열쇠로 같은 요소에 남아 눌러도 포커스를 잃지 않는다.
//  - [그곳도 가리기 표시]·[같은 그림도 가리기 표시]는 적용이 막힌 때(보기 전용·끼워 넣는 중) 함께 막는다 — 영역을 더하는 편집이다.
//    막힌 까닭은 확인 창의 까닭 문구(REDACT_APPLY_WHY_ID — [적용]이 없어도 있다, 최종 고침 M-4)를 함께 가리킨다(고침 1 M7).
//  - 적용할 수 있는 영역이 없는 결과에서는 토글도 aria-disabled + "적용할 수 있는 영역이 있어야 켤 수 있습니다"(최종 고침 M-1).
import type { RedactFlow } from "../app/redact-flow.ts";
import { REMNANT_TEXT } from "../app/redact-remnant-text.ts";
import type { ApplyState } from "../app/redact-state.ts";
import { REDACT_APPLY_WHY_ID } from "./redact-apply-ids.ts";
import { reviewRemnants, type RemnantAction, type RemnantGroup } from "./redact-remnants-view.ts";
import { toolbarButtonProps } from "./toolbar-button.ts";
import "./RedactRemnants.css";

export interface RedactRemnantsProps {
  readonly apply: Extract<ApplyState, { kind: "review" }>;
  /** 적용을 막는 까닭이 있는가(표시 단추도 막는다) */
  readonly blocked: boolean;
  readonly flow: Pick<RedactFlow, "mark" | "toggle">;
}

const ID = "redact-apply-remnants";

export function RedactRemnants({ apply, blocked, flow }: RedactRemnantsProps) {
  const v = reviewRemnants(apply);
  return (
    <section className="redact-remnants" aria-labelledby={ID}>
      <h3 id={ID} className="redact-apply__subtitle">{REMNANT_TEXT.title}</h3>
      {v.empty && <p className="redact-apply__line">{REMNANT_TEXT.empty}</p>}
      {v.groups.map((g) => <Group key={g.title} g={g} blocked={blocked} toggleWhy={v.toggleWhy} flow={flow} />)}
      {v.misses.length > 0 && (
        <div className="redact-remnants__group">
          <h4 className="redact-remnants__title">{REMNANT_TEXT.missesTitle}</h4>
          <ul className="redact-apply__list redact-apply__note">{v.misses.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </div>
      )}
    </section>
  );
}

interface GroupProps { readonly g: RemnantGroup; readonly blocked: boolean; readonly toggleWhy: string | null; readonly flow: RedactRemnantsProps["flow"] }

function Group({ g, blocked, toggleWhy, flow }: GroupProps) {
  return (
    <div className="redact-remnants__group">
      <h4 className="redact-remnants__title">{g.title}</h4>
      {g.lines.length > 0 && <ul className="redact-apply__list">{g.lines.map((t, i) => <li key={i}>{t}</li>)}</ul>}
      {g.actions.length > 0 && (
        <div className="redact-remnants__actions">
          {g.actions.map((a) => <ActionButton key={a.kind === "mark" ? a.which : a.scrub} a={a} g={g} blocked={blocked} toggleWhy={toggleWhy} flow={flow} />)}
        </div>
      )}
    </div>
  );
}

type ActionProps = GroupProps & { readonly a: RemnantAction };

function ActionButton({ a, g, blocked, toggleWhy, flow }: ActionProps) {
  if (a.kind === "mark") {
    const label = a.which === "text" ? REMNANT_TEXT.markText : REMNANT_TEXT.markImages;
    return (
      <button type="button" className="btn" aria-describedby={blocked ? REDACT_APPLY_WHY_ID : undefined}
        {...toolbarButtonProps({ disabled: blocked, onPress: () => flow.mark(a.which) })}>{label}</button>
    );
  }
  const side = g.locked && g.on ? REMNANT_TEXT.locked : toggleWhy ?? (!g.on ? null : a.scrub === "attachments" ? REMNANT_TEXT.willRemove : REMNANT_TEXT.willScrub);
  const sideId = `${ID}-${a.scrub}`;
  return (
    <>
      <button type="button" className="btn" aria-pressed={g.on} aria-describedby={side === null ? undefined : sideId}
        {...toolbarButtonProps({ disabled: g.locked || toggleWhy !== null, onPress: () => flow.toggle(a.scrub) })}>{REMNANT_TEXT[a.scrub]}</button>
      {side !== null && <span id={sideId} className="redact-remnants__side">{side}</span>}
    </>
  );
}
