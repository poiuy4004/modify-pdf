// 속성 패널의 줄 서식(4단계 B 과제 10 — 계획 D21): 대상(useLineFormatTarget)에 따라 바꿈을 보낸다.
//  - 줄 층에서: 바꾸면 그 줄이 즉시 바쁨(흐름의 busy — 칸 aria-disabled, 스피너는 지연·유지) → flow.format(판정 → 받아지면 이력 한 칸).
//    받아지면 상태 알림("줄 서식을 바꿨습니다" + 판정 문구 — verdictLines), 거절이면 묶음 아래 까닭(refusalText — 묶음은 그대로),
//    던지면 "고치지 못했습니다" + [다시 시도](같은 서식으로 다시). 줄 정보를 다시 읽는 동안(stale)은 막는다(옛 판의 글로 판정하지 않게).
//  - 입력 중: 초안의 서식만 바꾼다(formatPatch — 미리 판정이 서식을 함께 싣고, 끝내기 때 글과 한 칸). 끝내는 중이면 막는다.
//  - 묶음 안 Esc: 입력 중이면 입력 칸으로(초안 그대로), 줄 층에서 왔으면 그 줄 단추로(escapeTarget).
import { useState } from "react";
import { LINE_TEXT, refusalText, verdictLines } from "../app/line-text.ts";
import type { LineFormat } from "../core/line-format.ts";
import { escapeTarget, formatPatch, LINE_FORMAT_TEXT } from "./line-format-view.ts";
import { focusLineButton, focusLineInput } from "./line-format-focus.ts";
import { LineFormatRows } from "./LineFormatRows.tsx";
import type { LineWiring } from "./object-host.ts";
import { useLineBusy } from "./useLineBusy.ts";
import type { LineFormatTarget } from "./useLineFormatTarget.ts";

interface Props {
  readonly lines: LineWiring;
  readonly target: LineFormatTarget;
  readonly userUnit: number;
  /** 패널 수준 막힘 문구(보기 전용·끼워 넣는 중) */
  readonly blocked: string | null;
  readonly announce: (text: string) => void;
}

/** 줄 층의 결과 자리: 거절·실패 문구(실패면 다시 보낼 서식) */
interface Result { readonly text: string; readonly retry?: { readonly next: LineFormat | undefined } }

export function LineFormatPanel({ lines, target: t, userUnit, blocked, announce }: Props) {
  const [result, setResult] = useState<Result | null>(null);
  const flowBusy = useLineBusy(lines.flow, t.page, t.line.line);
  const drafting = t.draft !== null;
  const send = (next: LineFormat | undefined) => {
    if (lines.flow.busy(t.page, t.line.line)) return;
    setResult(null);
    lines.flow.format(t.page, t.line, next).then(
      (j) => (j.ok ? lines.status([LINE_FORMAT_TEXT.applied, ...verdictLines(j.verdict)].join(". ")) : setResult({ text: refusalText(j, t.pageBlock) })),
      () => setResult({ text: LINE_TEXT.failedApply, retry: { next } }),
    );
  };
  const onChange = (next: LineFormat | undefined) => {
    if (!drafting) return send(next);
    const patch = formatPatch(lines.session.get(), next);
    if (patch !== null) lines.session.patch(patch);
  };
  const onEscape = () => {
    if (escapeTarget(drafting) === "input") return void focusLineInput();
    lines.session.focus(t.line.line);
    focusLineButton(t.page, t.line.line);
  };
  const retry = result?.retry;
  return (
    <LineFormatRows line={t.line} format={t.format} text={t.text} userUnit={userUnit} busy={!drafting && (flowBusy || t.stale)} locked={t.draft === "settling"}
      drafting={drafting} blocked={blocked} onChange={onChange} announce={announce} focusKey="line-format" status={result?.text ?? null}
      onEscape={onEscape} {...(retry === undefined ? {} : { onRetry: () => send(retry.next) })} />
  );
}
