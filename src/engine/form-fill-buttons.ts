// 체크·라디오 채우기(5단계 C D12). 모양을 그리지 않고 /V·/AS 만 쓴다. pdf-lib 의 select 는 /Opt 순서가 어긋날 수 있어 쓰지 않는다(D1: getForm 도 쓰지 않는다).
import type { FormField } from "../core/form-fields.ts";
import type { FieldValue } from "../core/form-values.ts";
import { N } from "./pdf-name.ts";
import type { PlacedWidget, WalkedField } from "./form-walk.ts";

const OFF = N("Off");

/** 켤 이름 하나(없으면 null = 모두 끔). 체크 = 첫 켬 이름, 라디오 = 고른 위젯의 켬 이름. 알 수 없는 고름은 undefined */
function onName(field: FormField, value: FieldValue): string | null | undefined {
  if (value.kind === "check") return value.on ? (field.widgets.find((w) => w.onState !== null)?.onState ?? undefined) : null;
  if (value.kind !== "radio") return undefined;
  if (value.widget === null) return null;
  return field.widgets[value.widget]?.onState ?? undefined;
}

/** 열 때의 위젯 번호(index)로 field.widgets 와 맞춘다. 같은 켬 이름 위젯은 체크·unison 라디오만 함께 켠다 */
export function fillButtons(walked: WalkedField, field: FormField, value: FieldValue, widgets: readonly PlacedWidget[]): "filled" | "skipped" {
  const on = onName(field, value);
  if (on === undefined) return "skipped"; // 범위 밖·켬 이름 없는 고름은 칸을 바꾸지 않는다
  const lit = (index: number): boolean =>
    on !== null && (field.widgets[index]?.onState ?? null) === on && (value.kind === "radio" && !field.unison ? index === value.widget : true);
  // 과제 10(넘김 3): widgets 는 결과 쪽에 남은 위젯이다. 켤 이름을 보이는 남은 위젯이 없으면(고른 위젯이 지운 쪽에 있었다) 아무 위젯도 보이지 않는 이름을 /V 에 쓰지 않는다
  if (on !== null && !widgets.some((p) => lit(p.index))) return "skipped";
  walked.dict.set(N("V"), on === null ? OFF : N(on));
  for (const { w, index } of widgets) w.dict.set(N("AS"), lit(index) ? N(on!) : OFF);
  return "filled";
}
