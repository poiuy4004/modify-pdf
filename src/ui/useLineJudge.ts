// 줄 입력 칸의 미리 판정(4단계 A 과제 13, 스펙 5.2·5.6). 글이 바뀌면 판정이 흐려지고(stale), LINE_JUDGE_DELAY_MS 동안 더 바뀌지 않으면
//  0. 곧바로 판정 중(judging — 과제 13 수정 1 I3: 첫 묶음의 진행이 오기 전에도 판정 자리에 지연 스피너·aria-busy).
//  1. 그 원본의 찍힌 글자 집합을 끝까지 만든다(flow.prepare — 이미 다 만들었으면 곧바로 끝난다). 진행을 초안에 적는다(판정 자리의 진행률 바 —
//     실제 수치, 줄지 않게, 다 차면 즉시 걷는다).
//  2. judging → flow.judge → editing + 판정.
//  글이 또 바뀌면 앞 요청을 끊고(AbortController) 다시 센다. 스스로 끊은 요청의 cancelled 는 실패로 바꾸지 않는다(조용히 무시).
//  글과 서식이 들어갈 때와 같으면 묻지 않고 판정을 지운다. 초안의 서식(4단계 B 과제 10)이 바뀌어도 같은 길로 다시 묻는다(서식을 함께 싣는다). 판정 요청이 던지면(엔진 오류) failed — 판정 자리의 [다시 시도]가 editing 으로 되돌리면
//  이 훅이 다시 묻는다. 조합 중의 글은 입력 칸이 초안에 넣지 않으므로(compositionend 에서 한 번) 여기로 오지 않는다.
//  4단계 C 과제 11: 초안의 글꼴 선택(font — 입력 칸 아래 글꼴 고르기가 담는다)도 함께 싣고, 바뀌면 같은 길로 다시 묻는다. 고를 때의 조각(fontSlots)이
//  바뀌어도 다시 묻는다 — 판정이 그 밖의 조각에 새 글자를 넣으면 runJudge 가 glyph-missing 으로 바꿔 고르기를 다시 하게 한다(수정 2 I2).
//  끝내는 중(settling)·거절(refused)·실패(failed)에는 묻지 않는다 — 끝내기의 판정이 우선이다(끝내기를 시작하면 진행 중 요청을 끊는다).
import { useEffect } from "react";
import type { LineFlow } from "../app/line-flow.ts";
import { LINE_JUDGE_DELAY_MS } from "../core/limits.ts";
import { judgeStart, runJudge } from "./line-judge-steps.ts";
import type { LineSessionStore } from "./line-session.ts";
import { useLineSession } from "./useLineStores.ts";

/** 글이 바뀐 뒤 LINE_JUDGE_DELAY_MS 동안 더 바뀌지 않으면 미리 판정을 요청한다(runJudge — 판단은 line-judge-steps.ts) */
export function useLineJudge(flow: LineFlow, session: LineSessionStore): void {
  const d = useLineSession(session).draft;
  const on = judgeStart(d) !== "idle";
  const text = d?.text, line = d?.line, page = d?.page, format = d?.format, font = d?.font, fontSlots = d?.fontSlots;
  const slotsSig = fontSlots?.join("\u0000"); // 같은 글꼴을 더 많은 조각으로 다시 골라도 다시 묻는다(과제 11 수정 2 I2)
  useEffect(() => {
    const key = session.key();
    if (!on || key === null || text === undefined || line === undefined || page === undefined) return;
    // 원래 글·서식과 같다(judgeStart 의 clear): 묻지 않고 판정·진행을 걷는다(끊긴 준비의 진행이 남지 않게)
    if (judgeStart(session.get()) === "clear") return session.patch({ judgement: null, stale: false, status: "editing", progress: null });
    session.patch({ stale: true });
    const ac = new AbortController();
    const slots = session.get()?.fontSlots;
    const draft = { page, line, text, ...(format === undefined ? {} : { format }), ...(font === undefined ? {} : { font }), ...(slots === undefined ? {} : { fontSlots: slots }) };
    const timer = setTimeout(() => void runJudge(flow, session, draft, ac.signal), LINE_JUDGE_DELAY_MS);
    return () => {
      clearTimeout(timer);
      ac.abort();
      // 끊긴 판정의 "판정 중"을 걷는다(끝내기가 시작된 settling 은 그대로). 진행은 둔다 — 다시 세는 준비가 이어 적는다(되돌아가지 않게)
      if (session.holds(key) && session.get()?.status === "judging") session.patch({ status: "editing" });
    };
  }, [flow, session, on, text, line, page, format, font, slotsSig]);
}
