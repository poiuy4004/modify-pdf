# 5단계 D 문단 편집 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 원본 쪽의 이어진 여러 줄을 문단 하나로 묶어 한 입력란에서 고치고, 고친 글을 원래 문단 폭으로 다시 줄 나눔해 원래 줄 자리(늘면 아래로)에 찍는다.

**Architecture:** 문단 계산(후보 찾기·양쪽 맞춤 판별·폭 재기·다시 줄 나눔·겹침)은 모두 엔진(워커)에서 원본 쪽 모형 위에 한다. 문단 편집 하나는 원본 모형 위에서 "바뀐 원본 줄을 지우는 4단계 줄 편집(`text ""`)들"과 "새 줄 글자를 모두 담은 `q BT … ET Q` 덩어리 하나를 문단 마지막 원본 줄이 든 BT 블록의 ET 뒤에 끼우는 도장(stamp)"으로 풀리고, 둘은 4단계의 한 번 적용·다시 읽기 확인(`commitPlans`)을 함께 지난다. 상태는 `DocState.paragraphEdits`(쪽별 목록) 하나가 늘고, 화면은 줄 입력 칸 아래 [문단으로 편집] 단추만 첫 화면에 두고 나머지는 늦게 받는 조각(`paragraph-ui`)이다.

**Tech Stack:** TypeScript 7.0.2(strict, 타입 지우기 실행 — `enum`·`namespace`·매개변수 속성 금지, import 는 `.ts` 확장자, 타입은 `import type`), Node v26.7.0 시험 러너(`npm test` = `node --test "src/**/*.test.ts" "scripts/**/*.test.mjs"`), `@cantoo/pdf-lib` 2.11.1, `pdfjs-dist` 6.5.438, `@cantoo/fontkit` 2.0.12, React 19.3.1, Vite 8.4.1. 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-12-27-stage5-advanced-edit-design.md` — 3.3(표시), 5.4·5.5(화면·로딩), 8.1~8.4(문단), 9.1 D ①~⑥, 9.2(성능), 9.3 D(사람 확인), 10-18·10-19, 11장(D 항목을 마지막 과제가 채운다).

**계획 작성 근거(읽고 확인한 것):**

- 스펙 위 절들, `docs/stage5-notes.md`(A 「편집 값에 필드를 더할 때 고칠 곳」·B1·C 인계), `docs/stage4-notes.md`(B 절 필드 목록, 줄 엔진 한계 — 크기 서식 거절 46~52%, 통째로 지운 줄의 이웃이 다시 열 때 묶일 수 있음), C 계획(`docs/superpowers/plans/2026-12-29-stage5c-form-fill.md` — 이 계획의 꼴).
- 직접 읽은 코드: `src/engine/line-apply.ts`·`line-plan.ts`·`line-verify.ts`·`line-verify-text.ts`·`line-shift.ts`·`line-patch.ts`·`line-requests.ts`·`line-glyph-plan.ts`·`line-encode.ts`·`text-edit-write.ts`·`page-edit-write.ts`·`image-edit-overlap.ts`·`line-fill-color.ts`·`redact-scan.ts`·`image-draw-page.ts`·`protocol.ts`·`session.ts`, `src/core/line-edits.ts`·`line-info.ts`·`content-key.ts`·`redact-part.ts`·`doc-state.ts`·`page-ops.ts`·`text-wrap.ts`·`text-input.ts`, `src/ui/LineEditor.tsx`·`LineVerdictNote.tsx`·`redact-chunk.ts`·`form-chunk.ts`·`FormSlot.tsx`, `src/app/line-flow.ts`·`line-reduce.ts`·`line-info-store.ts`, `scripts/verify/line-size-probe.mjs`, `src/engine/test-support/line-docs.ts`. 줄 번호는 `5db9742` 기준이다 — 과제를 시작할 때 다시 확인한다(GC14).
- **작은 탐침 셋을 돌렸다**(스크래치, 저장소 밖 — 결과만 적는다).
  1. **ET 뒤 끼우기**: 합성 문서 넷(Td 줄바꿈 · `T*` 줄바꿈 · 줄마다 BT · `q 2 0 0 2 10 10 cm` 안)에서 가운데 줄을 `text ""` 로 지우고, 마지막 줄의 블록 ET 끝 바이트 자리에 `q BT /F1 <크기> Tf a b c d e f Tm (CCC) Tj ET Q` 를 `applyPatches` 로 끼운 뒤 `readGlyphs`·`groupLines` 로 다시 읽었다. 넷 모두 찍힌 글자가 `ET` 이동 명령의 `next` 색인 자리(지운 글자 수만큼 당겨진 자리)에 놓였고, 원점이 기대값과 같았고(`100,688`), `GlyphState` 가 원래 줄 글자와 JSON 으로 같았다. `cm` 안의 경우는 `Tm` 의 자리를 `P·CTM⁻¹` 로 셈해 맞았다(조정자 판정 R1 의 "그 자리의 CTM == 줄의 CTM" 가정이 합성 문서에서는 선다). 다시 묶은 줄은 내용 차례라 **줄 번호가 바뀐다**(지운 줄이 빠지고 찍은 줄이 블록 뒤 번호를 받는다) — D3.
  2. **전진폭 식**: `1 Tc 3 Tw 80 Tz 2 Ts`·`cm 2배` 문서에서 글자 전진폭 `ax = (폭 + (Tc + 공백이면 Tw)·1000/Tf크기)·unitPt` 가 읽은 값과 같았다(6.4·5.6·10.4·7.2). 글자의 `y` 는 `Ts` 를 포함한다(`Tm` 의 f 는 rise 를 빼고 적는다). `Line.box[2]` 는 마지막 글자의 Tc 를 뺀 값이다(128 대 129.6) — 오른쪽 끝은 `x + ax` 로 잰다(R9).
  3. **줄 지우기 계획의 거절 비율(8.3)**: 표본 여섯(앞 30쪽까지)의 편집 가능 줄 4,832줄에서 `text ""` 계획 거절 41줄(0.85%) — `ligature` 36(arxiv-1706.03762), `bad-layout: tail-op:Do` 5(mois-2024report). 크기 서식의 51.7% 와 달리 지우기는 거의 받아진다. 전체 표본의 수치는 과제 2 가 잰다.
- **계획의 코드를 스크래치에서 돌려 봤다**(엔진 소스 사본에 걸이를 걸어 — 저장소는 건드리지 않았다): 과제 1·3·5·6·7·8 의 모듈과 시험, 과제 9 의 `applyWithParagraphs` 와 그 시험이 통과했고(시험 49개), 그 파일들에 타입 오류가 없었다. 돌리다 드러나 고친 것: 3줄 시험 문단이 양쪽 맞춤으로 읽히던 것(→ D20), 늘어난 줄이 같은 기준선의 아래 글과 한 줄로 묶여 확인이 거절되던 것(→ D32), 도장의 글자는 글자마다 16진 문자열 하나로 적힌다는 것. 과제 9 의 쓰기 걸이와 과제 10~16 의 코드는 돌려 보지 못했다(위험 14).
- **개정 1 에서 다시 돌렸다**(스크래치의 저장소 `src` 사본 + 걸이 — 저장소는 건드리지 않았다): 고친 계획 코드의 문단 시험 88개(엔진·core·앱·화면의 순수 함수)와 검증 판정 함수 시험 6개가 통과했다. 변이 30개 가운데 29개를 사본에 하나씩 걸어 모두 이름 붙은 시험에 잡히는 것을 봤다(P-p 는 쓰기 걸이가 사본에 없어 못 했다). 사본의 타입 검사에서 새 문단 파일(엔진의 `paragraph-requests.ts` 제외)에 오류가 없었다 — 남은 오류는 걸지 않은 기존 파일의 것이다. 돌리지 못한 것은 위험 14 에 적었다. 사전 검토가 표본에서 잰 수치(C1·C2 의 재현, 후보 0 문서 3/12)는 검토의 것이고 이 계획이 다시 재지 않았다.
- **개정 2 에서 다시 돌렸다**(같은 사본): 고친 코드의 문단 시험 96개(엔진 51·core·앱 19·화면)가 통과했고, 변이 34개 가운데 33개를 하나씩 걸어 모두 이름 붙은 시험에 잡혔다(P-p 는 전과 같이 못 했다). 사본 타입 검사에서 개정 2 가 고치거나 더한 파일(`paragraph-clip.ts`·`paragraph-plan.ts`·`paragraph-info.ts`·앱 `paragraph-flow.ts`·`paragraph-judge-run.ts`·`useParagraphJudge.ts` 와 그 시험)에는 오류가 없었다 — 남은 오류는 사본에 걸지 않은 걸이의 것이다(`paragraph-requests.ts`·`client.ts` 구현·`NeedEntry`·기존 시험의 가짜 넷). 돌리지 못한 것은 개정 1 과 같다(위험 14) — 더해서 F4 의 엔진 쪽(줄·그림 판정 요청의 `redactions`)과 `paragraph-env.ts` 는 글로만 고쳤다.
- 확인하지 못한 것(과제가 확인한다): 실제 표본 쪽에서의 도장 확인(과제 2)과 받아짐(과제 9 의 측정), 문단 후보 수·양쪽 맞춤 비율·pdftotext 일치율(과제 2), 줄 정보(`linePageInfo`)가 도장이 든 결과를 받을 때의 모습(과제 10 시험이 고정), 브라우저에서 줄 층과 양식 층의 누르기 충돌(과제 13 이 Playwright 로 확인), 첫 화면 JS 증가(과제 13·15·17).

**조정자에게 한 줄(개정 2):** 과제는 17 그대로, 새 결정 번호 없음(D34·D38·D39·D40·D26 의 글만 고쳤다). F1 은 고침 A(판정 상자). 새 파일 둘(`engine/paragraph-env.ts`·`ui/paragraph-judge-run.ts`), 과제 11 에 Step 0(첫 화면 기준값)이 늘었다. F13 의 수치는 `core/paragraph-limits.ts` 에 둔다.

**조정자에게 한 줄(개정 1):** 과제는 17 그대로다(더하지 않았다 — 과제 9 에 받아짐 측정 걸음 셋이 늘었고, 그 결과를 화면 과제 전에 본다). 새 결정 D33~D40. 판정과 다르게 둔 것 하나: 첫 화면에 토글·불러오기 말고도 상태·요청 배선이 남는다(D38 — 크기는 재 보지 못했다).

**조정자에게 한 줄:** 과제 1 의 도장 확인 시험과 과제 2 의 측정 보고가 나오면 ① R1 의 길을 그대로 갈지(탐침은 통과) ② `PARAGRAPH_AUTO_SUGGEST` 값을 판정해 `src/core/paragraph-limits.ts` 한 줄에 반영한다. 도장이 표본 쪽에서 서지 않으면 과제 8(줄 늘리기·겹침)을 빼고 D8 의 줄어든 범위로 간다.

## 개정 기록

### 개정 1 — 사전 검토 반영(2026-12-30)

사전 검토(REVISE)와 조정자 판정을 반영했다. **과제 수는 17 그대로다(과제를 더하지 않았다)** — 과제 9 에 걸음 셋(Step 11~13: 받아짐 측정)이, 과제 13·14·15 에 첫 화면 재기 걸음이 늘었다. D1~D32 의 번호는 그대로이고 새 결정은 D33~D40 이다. 고친 것은 글이 아니라 계획의 코드다 — 고친 코드는 스크래치 사본에서 다시 돌렸다(머리의 「계획 작성 근거」 끝 항목).

| 지적 | 바뀐 것 | 과제 |
|---|---|---|
| C1 도장 수치 | 도장의 Tf·Tc·Tw·Tz·Ts·Tm 을 깎지 않는 `exact`(`engine/content-ops.ts`)로 적는다. 시험 「도장: 수치를 깎지 않고 적는다(D33)」(장평 94.736847·긴 줄). 근거 문장을 고쳤다 → D33 | 6 |
| C2 클립 밖 | 새 모듈 `paragraph-clip.ts`(`clipAt`·`rowInClip`). 찍는 줄(바뀐·늘어난)의 상자가 문단 줄의 클립 사각형 밖이면 `clipped` 거절. 사각형이 아닌 클립이면 늘리기를 거절. `verify:paragraphs` 에 ⑦(찍은 줄 상자마다 저장본 렌더에 잉크) → D34 | 8·16 |
| I1 가리기 | `paragraph-candidate`·`paragraph-judge`·줄 정보·쓰기가 `redactions` 를 받는다. 가린 줄이 낀 문단은 `blocked(redacted)`, 새 줄 상자가 영역에 닿아도 거절, 저장은 `line-edit-refused`(잘라 쓰지 않는다). `redact-lines.ts` 에 걸이 `redactedOn` → D35 | 7·9·10·12 |
| I2 글 정리 | `cleanParagraphText`(core) 하나를 앱의 판정·끝내기·줄 더하기와 검증 자식이 쓰고 엔진 꼴 검사는 정리된 글만 받는다. 빈 글은 `empty`. `too-long` 은 정리 뒤 길이로만 → D36 | 7·10·12·14 |
| I3 까닭 | 도장 확인 실패 = `verify`, 찍는 줄의 같은 기준선 충돌 = `overprint`, 지우기 계획 거절만 `erase-refused`. `line` 은 어디서나 원본 줄 번호(문구가 문단 안 차례를 따로 셈한다) → D37 | 8·9·11 |
| I4 첫 화면 | 문구 표·흐름·잇기·판정 요청·표시를 조각으로 옮겼다. 화면 과제마다 첫 화면에 드는 파일 목록과 재는 걸음(넘으면 그 과제에서 옮긴다) → D38. 판정 문장보다 넓게 남긴 것(상태·요청 배선)은 D38 과 위험 13 에 적었다 | 11~15 |
| I5 검증 자식 | ① 을 입력 글과 견준다(엔진 flow 아님), 폭 기준은 원본 줄. ⑤ 의 독립 계산은 원본 렌더의 화소(`scanPage` 와 다른 출처). 처음 글을 `joinLines`·`cleanParagraphText` 로 만들어 그대로 길이 던지지 않는다. 후보마다 try/catch(`errors` — 0 이 아니면 종료 코드 1) | 16 |
| I6 받아짐 측정 | 과제 9 Step 11~13: `paragraph-accept.mjs`·자식(표본 후보 → 다시 흘리기 판정의 받아짐 비율·까닭 분포), 결과 네 줄을 원장에. `await lines.builder.finish()` 함정을 과제 2·9·16 본문에 적었다 → D39 | 2·9 |
| I7 git add | 상태 열쇠 시험 다섯과 도우미 파일을 과제 3 의 `git add` 로 옮겼다(과제 4 에서 뺐다) | 3·4 |
| I8 다시 열기 | 문단 편집에 든 줄로 열면 그 편집을 저장된 글로 다시 연다. 다른 문단 편집의 줄은 처음 상자·줄 더하기에서 `in-other-paragraph` → D40 | 12·14·15 |
| I9 길이 | `ParagraphEditor` 를 나눴다(`ParagraphTools`·`ParagraphVerdictNote`·`useParagraphInput`·`useParagraphFinish` — 함수 29줄). `paragraph-edits.ts` 를 나눴다(87줄 + `paragraph-edit-shape.ts` 39줄). 스스로 찾은 것도 나눴다: `paragraph-shape.ts`(130줄 → 92 + `paragraph-chain.ts` 47), 앱 `paragraph-flow.ts`(126줄 → 107 + `paragraph-opening.ts`) | 1·3·12·14 |
| I10 조합 | `paragraphKey(e, composing)` — 조합 ref·`isComposing`·`keyCode 229` 세 겹. 조합 중에는 판정을 멈추고(`useParagraphJudge` 의 `paused`) `compositionend` 뒤 한 번 | 14 |
| M1 | 반영 — `name-taken` 거절이 문단만 있는 쪽에서 던지지 않게 고칠 곳과 시험을 과제 9 에 더했다 | 9 |
| M2 | 고치지 않음(검토도 고칠 필요 없다고 봄) — 위험 16 과 검증 기록의 알려진 한계에 적는다 | 17 |
| M3 | 고치지 않음 — 알려진 한계(위험 17) | 17 |
| M4 | 반영 — 과제 2 측정이 "후보가 0 인 문서" 수·이름을 낸다. 위험 18 | 2 |
| M5 | 반영 — `collides` 비율을 받아짐 측정·`verify:paragraphs` 보고·검증 기록에 따로 한 줄 | 9·16·17 |
| M6 | 반영 — 언마운트 때 열기를 끊는다, 조각 실패와 엔진 실패의 문구가 다르다, 줄 초안이 있으면(`dirty`) 단추를 막고 까닭을 단다(조용히 버리지 않는다) | 13 |
| M7 | 고치지 않음 — `GlyphState` 에 없는 상태라 확인할 값이 없다. 알려진 한계(위험 19) | 17 |
| M8 | 고치지 않음 — 판정과 저장이 같은 값이라 어긋나지 않는다. 위험 20 | — |
| M9 | 반영 — `justified` 시험을 따로 나눴다(P-m). P-k 는 사본에서 시간 초과 없이 이름 붙은 시험에 잡혔다. 변이 30개 가운데 29개를 사본에서 실제로 걸어 봤다 | 7·9·16 |
| M10 | 반영 — 대체 글꼴 문단의 줄을 가리면 저장이 거절되어 새 글자가 조각에 들지 않는다는 시험을 과제 9 에 더했다(시험 몸통은 그 과제가 쓴다 — 돌려 보지 못했다) | 9 |

### 개정 2 — 사전 재검토 반영(2026-12-30)

사전 재검토(GO-WITH-FIXES)와 조정자 판정을 반영했다. **과제 수 17 그대로, 결정 번호를 더하지 않았다**(D26·D34·D38·D39·D40 의 글을 코드에 맞췄다). 과제 11 에 Step 0 하나가 늘었다.

| 지적 | 바뀐 것 | 과제 |
|---|---|---|
| F1 | 고침 A — `rowInClip(room, box, tol)` 이 줄의 판정 상자를 네 변 모두 본다. 세로 자리는 원래 문단 줄 상자가 이미 클립 밖으로 나가 있던 만큼만 넓힌다. 시험 둘을 더했다(일부만 걸친 줄 — 가로 넘침·세로 넘침 / 원래 나가 있던 만큼은 받는다). D34·위험 15·P-r 을 맞췄고 변이 P-ag 를 더했다 | 8·16 |
| F2 | 과제 8 의 `git add` 에 `src/engine/paragraph-clip.ts`. "과제 8 을 빼면" 문단에 과제 7 의 `git add` 로 옮길 파일 이름을 적었다 | 8 |
| F3 | 가린 줄이 낀 문단 편집은 다시 열지 않는다(`open` — 후보가 `blocked`·`redacted` 면 거절). 시험이 응답 어디에도 저장된 글이 없음을 단언한다. 과제 15 브라우저 ⑥ 에 "다른 줄을 눌러도 열리지 않는다". 변이 P-ae | 12·15·16 |
| F4 | `line-judge`·`ImageJudgeRequestBody` 에 선택 필드 `redactions`, `lineJudge(…, paragraphs?, redactions?)`. 엔진은 조건 없이 늘 `computeLines` 에 넘긴다. 앱은 문단을 실을 때 적용 영역도 싣는다. 앱 흐름 시험의 주석이던 단언을 실제 단언으로 바꿨고(사본 통과), 줄 흐름·요청 시험 하나씩을 더했다(주석 꼴 — 그 과제가 쓴다) | 10·12 |
| F5 | D38 과 위험 13 을 코드에 맞췄다(꼴 검사·잇기는 첫 화면에 들지 않는다) | — |
| F6 | D34(F1 과 함께)·D26 ⑤(한 방향)·D39(두 가지 글)의 글을 고쳤다. D40 에 가린 문단 예외 | — |
| F7 | 요약 시험을 `src/app/paragraph-summary.test.ts` 로 옮겼다(문구 표를 가져오지 않는다) | 11 |
| F8 | 과제 4 의 `git add` 에 `src/ui/sketchable.test.ts` | 4 |
| F9 | 기대 시험 수: 과제 7 은 7개, 과제 9 Step 4 는 9개 | 7·9 |
| F10 | `src/engine/paragraph-env.ts` 를 처음부터 둔다(`planEnvOf`·`NO_ENV`·`safeScan`·`withParagraphNeeds`·`avoidImagesWithParagraphs`). 파일 표·과제 9 Files·`git add` | 9 |
| F11 | `finish` 의 그대로 가지가 초안의 줄과 겹치는 저장된 편집을 찾아 없앤다. 시험 「finish(F11)」, 변이 P-af | 12·16 |
| F12 | 효과의 몸통을 `src/ui/paragraph-judge-run.ts`(`runParagraphJudge`)로 떼어 단위 시험 둘을 뒀다 — 조합 중에는 묻지 않고 `pending` 을 내린다. 변이 P-ah | 14·16 |
| F13 | `PARAGRAPH_VERIFY_PAGES`·`PARAGRAPH_VERIFY_PER_DOC`·`PARAGRAPH_INK_MIN_PIXELS` 를 **`src/core/paragraph-limits.ts`** 에 둔다(스크립트 쪽 상수 모듈을 만들지 않는다 — GC12) | 16 |
| F14 | `core/paragraph-info.ts` 에 `PARAGRAPH_REFUSALS`·빠짐 검사(`PARAGRAPH_REFUSALS_COMPLETE` — 빠지면 타입 오류)·`isParagraphRefusal`. 워커 경계 검사와 문구 시험이 쓴다 | 3·10·11 |
| F15 | 과제 11 Step 0 — 빌드해 첫 화면 기준값을 원장에 적는다. 과제 13·14·15 가 그 값과 견준다 | 11·13 |
| F16 | 위험 4 와 과제 16 Step 7 에 "⑤ 는 D18 이 뺀 장애물에서 거짓 FAIL 을 낼 수 있다" 한 줄씩 | 16 |

## Global Constraints

모든 과제의 요구에 이 절이 든다.

1. **언어**: 주석·문서·커밋 메시지는 한국어, 식별자·파일명·브랜치명은 영어. 화면 문구는 한국어(제품 언어).
2. **처리 위치**: 모든 PDF 처리는 브라우저 안(워커)에서 한다. 서버로 보내는 코드·원격 자원 요청을 더하지 않는다.
3. **새 라이브러리 금지**: `package.json` 의 의존성을 바꾸지 않는다(`scripts` 에 `verify:paragraphs` 한 줄만 더한다 — 과제 16). 설치본: `@cantoo/pdf-lib` 2.11.1, `pdfjs-dist` 6.5.438, `@cantoo/fontkit` 2.0.12, `react` 19.3.1, `vite` 8.4.1, `typescript` 7.0.2.
4. **API 확인**: 라이브러리 API(pdf-lib·PDF.js·fontkit·Vite 동적 import·React)를 새로 쓰는 코드는 쓰기 전에 context7(`/cantoo-scribe/pdf-lib`, `/mozilla/pdfjs-dist`, `/foliojs/fontkit`, `/vitejs/vite`)과 설치본 소스·타입 정의로 확인하고 보고에 한 줄 적는다. 어긋나면 설치본이 기준이다. 이 계획의 코드가 설치본과 어긋나면 설치본에 맞추고 보고한다.
5. **파일 분리**: 함수 50줄·파일 120줄·두 파일 이상 재사용이면 나눈다. 이미 120줄이 넘는 기존 파일(`line-apply.ts`·`line-plan.ts`·`line-verify.ts`·`line-requests.ts`·`text-edit-write.ts`·`LineEditor.tsx`·`LineLayer.tsx` 등)에는 **걸이만** 건다(새 논리는 새 파일). 무관한 기존 위반은 고치지 않고 보고만 한다.
6. **TDD**: 과제마다 실패하는 시험 → 실패 확인 → 구현 → 통과 → 커밋. 엔진 시험은 `src/engine/test-support/line-docs.ts` 의 `lineDoc`·`modelOf`·`simpleFont`·`type0Font`·`widthsOf`·`textOf`·`noRelayout` 를 쓴다. 시험을 약하게 고쳐 통과시키지 않는다.
7. **로딩 표**(스펙 5.5 — 한 경계에 표시 하나):

   | 지점 | 표시 | 까닭 |
   |---|---|---|
   | 문단 화면 조각 받기([문단으로 편집] 첫 누름) | 단추 즉시 비활성 + 단추 안 스피너(200ms 지연·300ms 유지 — `useDelayGate`) | 컨트롤 안 행위 확인. 실패 = 오류 문구 + 다시 누르면 재시도 |
   | 문단 후보 계산(`paragraph-candidate`) | 같은 단추 안 같은 스피너(조각 받기와 한 작업으로 이어 하나만) | 결과 구조를 모르는 조회 |
   | 대체 글꼴 받기(새 글자) | 기존 글꼴 진행률 바(`LineFontChooser` 길 그대로) | 전체 바이트를 아는 내려받기 |
   | 끝낸 뒤 미리보기 다시 그리기 | 기존 쪽 미리보기의 얇은 바(200ms) — 새로 만들지 않는다 | 기존 콘텐츠 유지 + 보조 표시 |
   | 문단 판정(`paragraph-judge` — 입력 중·끝내기) | 판정 자리의 스피너(200ms 지연·300ms 유지), 앞 판정은 흐리게 그대로 | 줄 판정과 같은 자리 규칙 |
   | 내려받기 | 기존 그대로(단추 안 스피너 — 스펙 11장 A 항목 D18) | 바꾸지 않는다 |

   네 상태(로딩·에러·빈 결과·정상)를 같은 자리에 둔다: 후보 없음 = "이 줄은 문단으로 묶을 수 없습니다"(까닭 문구), 에러 = 문구 + [다시 시도].
8. **경로·계정명**: 코드·문서·보고·커밋에 절대 경로·계정 이름·이메일을 적지 않는다(저장소 기준 상대 경로).
9. **커밋 금지 폴더**: `samples/`·`spike/out/`·`verification-out/`·`dist/`·`public/pdfjs/`·`.playwright-mcp/`. `spike/out/exp26/answer-key/` 는 열지도 않는다.
10. **git**: 브랜치 `feat/stage5d-paragraph-edit`. `git add` 는 파일 이름으로(`-A`·`.` 금지). push 금지. 커밋 제목 「… — 5단계 D 과제 N」, 마지막 줄 `Co-Authored-By: <구현자 모델 이름> <noreply@anthropic.com>`.
11. **이름**: 엔진 `src/engine/paragraph-*.ts`, core `src/core/paragraph-*.ts`, 앱 `src/app/paragraph-*.ts`, 화면 `src/ui/Paragraph*.tsx`·`src/ui/paragraph-*.ts`, 스크립트 `scripts/verify-paragraphs.mjs`·`scripts/verify/paragraph-*.mjs`. 이 계획의 Interfaces 에 적힌 이름·시그니처를 바꾸면 보고한다.
12. **수치 한 곳**: 문단의 모든 문턱·상한은 `src/core/paragraph-limits.ts` 에만 둔다(시험·검증 스크립트도 거기서 읽는다).
13. **운영 규칙**: dev 포트 5183 / preview 5184. 8081·8082 와 `server.cjs --brainstorm-server-id` 프로세스는 건드리지 않는다. Playwright 는 자기 탭만 쓴다. 표본을 여는 스크립트는 문서마다 자식 프로세스(`scripts/verify/proc.mjs` `runWatched` + `scripts/verify/common.mjs` `CHILD_LIMITS`). Python 은 `-I`. 무거운 검증(`npm test`·`typecheck`·`build` 를 뺀 `verify*`·`perf:stage4`·변이)은 **한 번에 하나** — 시작 전 `pgrep -fl "perf-stage4|verify-|decode-record|redact-mutations|form-mutations|paragraph-mutations|paragraph-measure"` 가 비었는지 보고, `caffeinate -i /usr/bin/time -l` 로 돌린다.
14. **현재 상태 확인**: 과제 시작과 커밋 직전에 `npm test`·`npm run typecheck` 를 돌려 실제 출력으로 확인한다. 과제 1 이 시작할 때의 시험 수를 보고에 적는다(뒤 과제의 기준). 계획의 줄 번호는 기억하지 말고 파일을 열어 확인한다.
15. **마이그레이션**: 상태는 세션 메모리에만 있다. `DocState` 에 필드를 더해도 저장된 데이터가 없어 마이그레이션이 없다 — 과제 4 보고에 그 한 줄을 적는다.
16. **앞 단계 약속**: 문단 편집이 하나도 없으면 ① 저장·미리보기 바이트 ② 내용 판(`contentKey`) ③ 줄 정보 판(`lineVersion`)이 지금과 바이트까지 같다. 깨지기 쉬운 시험(form-redact D15, form-open GC16 ② 해시, form-fill ④ 스냅숏, line-group 줄 번호, content-key 꼴 시험)이 깨지면 원인을 확인하고, **의도한 변화일 때만** 시험을 고친다(보고에 적는다).
17. **조용한 0 금지**: 검증·측정 스크립트는 대상이 0 건이면 통과로 치지 않고 실패하거나 "측정 0" 을 보고에 드러낸다.
18. **신뢰하지 않는 표본**: `samples/` 는 파싱만 한다(실행 금지). 아무것도 내려받지 않는다.
19. **화면 = 저장**: 판정(`paragraph-judge`)·미리보기·저장(report·apply)은 같은 함수(`computeLines`)로 계산한다. 화면이 받은 판정과 저장 때 다시 계산한 판정이 다르면 저장을 거절한다(검사 6 — 조용히 다른 결과를 쓰지 않는다).
20. **값 숨김**: 오류 응답·보고서에 문단 글을 싣지 않는다(쪽·줄 번호·까닭 코드만). 측정 보고서는 글 대신 줄 수·일치 여부만 적는다.
21. **첫 화면 JS**: 앱(`src/app`·`src/ui` 의 첫 화면 모듈)에서 엔진 모듈을 값으로 import 하지 않는다(`import type` 만). 문단 화면은 `paragraph-ui` 조각. 첫 화면 JS 증가를 `scripts/verify/first-screen.mjs` 로 재고 **1.5 KB(gzip)** 를 넘으면 보고한다(기준: main `index-*.js` 1,363,266 B / gzip 425,522 B).
22. **하위 에이전트**: 구현자는 과제 안에서 하위 에이전트를 부르지 않는다.

## 계획이 정한 것

조정자 판정 R1~R15 를 그대로 옮기고, 이 계획이 더 정한 것과 판정에서 달라진 것("조정자 판정과 다름")을 함께 적는다.

| # | 결정 | 까닭·스펙 | 틀리면 |
|---|---|---|---|
| D1 | **쓰기 방식(R1)**: 4단계 줄 다시 놓기를 쓰지 않는다. 다시 나눈 줄 i 의 글이 원본 줄 i 의 글과 같으면 그 줄은 바이트까지 그대로 둔다. 다르면 원본 줄 i 를 4단계 지우기(`text ""`)로 지우고 새 줄 i 를 절대 자리에 찍는다. 늘어난 줄(i > n)도 같은 방식으로 찍고, 줄어든 원본 줄(n ≥ i > m)은 지운다 | 8.2, 탐침 1·3 | 과제 1 시험이 실패하면 조정자가 `wrapAndAppend` 대안으로 개정 |
| D2 | **도장 하나**: 문단의 찍는 줄을 모두 `q BT … ET Q` 덩어리 하나로 만들어 문단 **마지막 원본 줄**의 마지막 글자가 든 찍기 명령 뒤 첫 `ET` 의 끝 바이트 자리에 끼운다(패치 `start === end`). `cm` 은 쓰지 않고 줄마다 `Tm` 을 적는다 — 선형 부분은 본뜬 줄의 `ShowOp.tm` 것, 자리는 `P·CTM⁻¹ − rise·(c,d)`(`ShowOp.ctm` 이 뒤집히지 않으면 거절 `no-anchor`). 글꼴은 마지막 줄 첫 글자의 `/Font` 자원 이름(`Glyph.fontName` — null 이면 `unnamed-font`), 코드는 4단계 `encodeChar`, 없는 글자는 4C 셋째 걸음(`MPFg` 조각 — 찍힌 글자 → 보유 → 사용자 → 대체, 10-19). 덩어리 머리에 원래 `GlyphState`(Tf 크기·Tc·Tw·Tz·Ts·채움색)를 다시 적는다 | R1, 탐침 1·2 | 다시 읽기 확인(D4)이 거절로 닫는다 |
| D3 | **줄 번호 밀림은 괜찮다**: 결과 문서는 찍은 줄이 블록 뒤 번호를 받아 줄 번호가 원본과 달라진다. 세션은 늘 **원본 모형** 위에서 편집을 계산하고(편집 값의 `lines`·`prints` 는 원본 줄), 결과를 다시 연 문서는 새 세션(새 원본)이라 옛 번호를 쓰는 곳이 없다 | R1 | 결과 문서의 줄 번호에 기대는 코드가 생기면 그 코드가 잘못 |
| D4 | **함께 고치는 줄 엔진 셋 + 새 확인 하나**: `shifter`(도장 글자는 `ET.next` 색인 앞에 `count` 개 — 그 뒤 색인이 민다), `verifyOrigins` 의 글자 수(원본 + Σdelta + Σ도장), `stampTextMiss`(`lineTextMismatch` 의 도장 몫 — 도장 줄마다 다시 묶은 줄 하나와 꼭 맞고 글이 같고 `block === null`), 새 `verifyStamps`(도장 글자마다 글·원점 `PARAGRAPH_STAMP_TOL_PT` 안·상태 같음·폼 밖). 하나라도 어긋나면 그 계획을 `verify`/`bad-layout` 으로 거절한다 — 가정(CTM·클립·상태가 ET 자리에서 같다)이 틀린 문서는 **틀리게 쓰지 않고 거절**된다 | R1 "함께 고칠 것" | 변이 목록(과제 16)이 각각을 잡는다 |
| D5 | 도장은 `LinePlan.patches` 와 따로 `LinePlan.stamp` 에 싣는다(`PatchLedger` 의 줄 패치 겹침 판정을 흔들지 않게). 한 쪽에 BT 블록이 하나뿐이면 여러 문단의 도장이 같은 자리에 온다 — 같은 자리 도장은 **실은 줄(문단 마지막 줄) 번호 차례**로 끼우고 색인도 그 차례로 셈한다. 줄 패치가 도장 자리를 품거나(`start < 자리 < end`) 같은 자리의 끼워 넣기면 그 도장의 계획을 `verify` 로 거절한다 | 탐침 1(줄마다 BT 가 아닌 문서) | — |
| D6 | **Tr ≠ 0(채움이 아닌 렌더 모드)·되적을 수 없는 채움색**(`restoreFillOps` 가 null — 무늬·`cs` 만)인 문단은 `unpaintable` 로 막는다. **조정자 판정과 다름**: R1 은 Tr 를 다시 적으라 했으나, 획 색·선 굵기는 `GlyphState` 에 없어 되살릴 수 없고 다시 읽기 확인도 잡지 못한다 — 닫힌 쪽으로 | R1 | 측정(과제 2)에서 비율이 크면 조정자가 다시 판정 |
| D7 | **계산 위치(R2)**: 후보 찾기·양쪽 맞춤 판별·폭 재기(원본 글꼴 `/W` + Tc·Tw·Tz, 새 글자는 조각 글꼴 폭)·`wrapText` 다시 나눔·겹침은 엔진. 새 요청 `paragraph-candidate`·`paragraph-judge`. 판정은 "같은 쪽의 다른 편집(줄·문단·그림)과 함께 계산하면 모두 받아진다"를 지킨다 — 새 문단이 이미 받은 편집을 밀어내면 새 문단을 `conflict` 로 거절(줄 판정의 `displaces` 와 같은 규칙) | R2, GC19 | — |
| D8 | **줄어든 범위(R1 대비)**: 줄 늘리기·겹침·쪽 끝은 과제 8 하나에 모은다. 과제 8 전까지(또는 과제 8 을 빼면) 다시 나눈 줄이 원본 줄 수를 넘는 문단은 `grows` 로 거절한다("원래 줄 수를 넘을 수 없습니다") | R1 대비 | — |
| D9 | **상태(R3)**: `DocState.paragraphEdits: Record<PageId, readonly ParagraphEdit[]>`, `ParagraphEdit = { lines, prints, text, verdict, font? }`. `lines` 는 원본 줄 번호를 **위 → 아래** 차례로(2 ≤ 수 ≤ `PARAGRAPH_MAX_LINES`), 쪽 목록은 `lines[0]` 오름차순. 한 줄은 줄 편집과 문단 편집에 동시에 들지 않고, 두 문단 편집에도 동시에 들지 않는다 | R3 | — |
| D10 | **접어 넣기(R3 — 이미 있는 문단 편집을 다시 여는 경우의 처음 글은 D40)**: 문단 편집을 넣는 커밋(`paragraph-commit`)은 그 줄들의 줄 편집을 같은 이력 한 칸에서 없앤다(`putParagraphEdit` 가 한다). 입력란의 처음 글은 그 줄들의 **지금 글**(`LineInfo.text` — 줄 편집이 있으면 편집 값)을 이은 것이다. 서식(`format`)이 걸린 줄 편집이 든 문단은 열지 않는다(`formatted` — "서식을 먼저 원래대로"). 줄 편집의 글꼴 선택(`font`)은 접으면서 버린다(문단이 새 글자를 만나면 다시 고른다) | R3, 8.2 | — |
| D11 | **문단은 두 줄 이상**: 한 줄짜리 문단 편집은 없다(줄 간격을 알 수 없다 — 한 줄은 줄 편집으로). 사용자가 줄을 빼 한 줄이 되게 할 수 없다 | 8.1 | — |
| D12 | **내용 판(R4)**: 문단 편집은 글 편집 구간(`_<edits>`)에 섞는다 — 줄 편집 일련번호 뒤에 `p<문단 일련번호>` 를 `.` 로 잇는다(문단만 있는 쪽은 `_p3`). 일곱째 구간을 만들지 않는다. 확인한 것: 글 구간의 **값**을 풀어 읽는 코드는 없다(`objectPartOf` 는 첫 `_` 앞만, `redactPartOf` 는 구간 **수**와 셋째·넷째·다섯째·여섯째 구간의 머리 글자만 본다 — `src/core/redact-part.ts:19-39`. `src/app/line-info-store.ts:77` 은 판이 아니라 `lineEditsKey` 를 직접 쓴다). 글자는 여전히 `[0-9a-z._]`. 문단만 있는 쪽이 가린 쪽으로 읽히지 않는 시험을 더한다 | R4 | 글 구간 값을 읽는 코드가 생기면 접두 `p` 를 걸러야 한다 |
| D13 | **쓰기 차례(R5)**: `writeAllPageEdits`(`src/engine/build.ts:220` — 줄 편집과 같은 걸음, `rebuildPages`·`fillForms` 앞). report·apply 두 모드가 같고(C 의 D15), 미리보기 사본 길도 같은 `writePageEdits` 를 쓴다 | R5 | — |
| D14 | **선행 측정(R6)** = 과제 1·2. 후보 찾기 모듈(8.1 기준 — 수치는 `paragraph-limits.ts`)과 측정 스크립트(문서마다 자식, 파싱만). 표본에서 **씨앗 고정 무작위 200 후보**(여러 줄)를 pdftotext 빈 줄 문단과 견준다(8.4 규칙). 함께 잰다: 잇기 규칙 근거(한글 낱말 중간 줄바꿈 비율·영문 줄 끝 하이픈 비율), 양쪽 맞춤 비율, 지우기 계획 거절 비율, 도장 확인(합성 + 표본 쪽 몇). 보고서 `verification-out/stage5d/paragraph-measure-<이름>.json`·`.md`. **90% 문턱 판정은 조정자**가 하고 `PARAGRAPH_AUTO_SUGGEST` 에 반영한다 | R6, 8.4 | — |
| D15 | `PARAGRAPH_AUTO_SUGGEST`(기본 `false`): 사용자가 줄을 더하고 빼는 기능은 늘 있다. 참이면 처음 상자를 엔진 후보 전체로, 거짓이면 누른 줄과 그 다음 줄(마지막 줄이면 앞 줄) 둘로 채운다. 두 값 모두 시험한다 | R6 | — |
| D16 | **잇기 규칙(R7)**: 줄 끝 글자와 다음 줄 머리 글자가 둘 다 CJK(`isCjk`)면 붙인다. 줄이 `-` 로 끝나고 다음 줄 머리가 라틴 소문자면 하이픈을 빼고 붙인다. 그 밖은 공백 하나. 사용자는 입력란에서 고칠 수 있다. **측정으로 바뀔 수 있음**(과제 2 의 비율을 보고 조정자가 판정) | R7 | — |
| D17 | **겹침·쪽 끝(R8)**: 늘어난 줄의 판정 상자가 문단 밖 잉크(다른 줄의 잉크 상자, `scanPage` 의 칠·음영·그림·폼·인라인 그림 상자)나 주석 상자(`PageView.annots` — 위젯 포함)와 겹치면 `verdict.overlap = true` 와 겹친 상자를 답한다 — 화면이 "아래 내용과 겹칩니다" + [적용]·[취소](밀어내지 않는다). 쪽 상자(`deps.bounds`) 아래로 넘으면 `page-end` 로 거절. 3단계 개체는 겹침 대상이 아니다 | R8, 8.2 | — |
| D18 | **겹침의 "문단 밖"**: 원래 문단 상자와 이미 겹쳐 있던 것(바탕 칠·밑줄·형광펜·문단을 감싼 링크)은 장애물에서 뺀다 — 원래부터 함께 있던 것을 겹침으로 알리면 거의 모든 문단이 겹친다. 상자를 모르는 칠(모든 곳 상자)도 이 규칙으로 빠진다. **조정자 판정을 좁힘**: R8 의 "문단 밖 잉크"를 "원래 문단 상자와 겹치지 않는 잉크"로 정했다 | R8 | 문단 상자에 닿아 있던 표 선이 늘어난 줄과 겹쳐도 알리지 않는다(위험 4) |
| D19 | **막는 것(R9)** — `ParagraphRefusal`: `justified`(마지막 줄을 뺀 줄이 2 이상이고 그 가운데 오른쪽 끝(`x + ax`)이 최대 끝에서 0.5pt 안인 줄이 80% 이상, 또는 줄마다 Tc·Tw 가 다름), `blocked`(어느 줄이든 `LineBlock` — `redacted` 포함), `mixed`(조각·크기가 섞임), `unnamed-font`, `too-long`, `shape`(8.1 기준에 맞지 않는 줄 묶음), `no-anchor`, `unpaintable`, `erase-refused`(지우기를 4단계가 거절 — 줄·까닭 동반), `grows`(D8)·`page-end`·`collides`(D32), `taken`(줄이 다른 편집에 듦), `conflict`, `verify`, `glyph-missing`·`font-lacks`·`glyph-type3`(글꼴 길), `image-overlap`, 화면 전용 `stale`·`formatted` | R9, 8.2 | — |
| D20 | **양쪽 맞춤 규칙의 하한**: 80% 규칙은 마지막 줄을 뺀 줄이 **2 이상**일 때만 본다. **조정자 판정에 더함**: 두 줄 문단은 마지막을 뺀 줄이 하나라 늘 100% 가 되어 모두 막힌다 | R9 | 두 줄짜리 양쪽 맞춤 문단은 받아져 왼쪽 맞춤으로 다시 찍힌다(위험 1) |
| D21 | **글 상한**: 문단 전용 `MAX_PARAGRAPH_CHARS = 10_000`(텍스트 상자와 같다). `MAX_LINE_CHARS`(1,000)를 쓰면 열 줄 남짓한 문단이 막힌다. 정리: 줄바꿈·탭 → 공백, 제어 문자 제거, 공백(U+0020) 연속을 하나로, 앞뒤 공백 제거(`cleanParagraphText`) | R9 | — |
| D22 | **화면(R10)**: [문단으로 편집] 은 줄 입력 칸의 판정 자리 아래(첫 화면에 두는 것은 D38 — 개정 1 에서 표시 컴포넌트는 조각으로 갔다). 문단 화면은 `paragraph-ui` 조각: 문단 상자(왼쪽 세로줄), `<textarea>`(줄바꿈 없음 — 조합 중이 아닌 Enter = 끝내기, 붙여 넣은 줄바꿈 → 공백, 한글 조합 규칙은 `useLineDraftInput` 과 같다), [위 줄 더하기]·[아래 줄 더하기]·[위 줄 빼기]·[아래 줄 빼기], 끝낼 때 다시 흘린 미리보기, 겹침 알림 [적용]·[취소] | R10, 5.4 | — |
| D23 | **양식 모드와의 충돌**: 양식 모드가 켜져 있으면 [문단으로 편집] 을 비활성으로 두고 까닭 문구를 단다("양식 채우기를 끄면 문단으로 고칠 수 있습니다"). 문단 입력 칸은 z-index 3(양식 칸 1·줄 입력 칸 2 위) | R10 | 과제 13 의 Playwright 확인에서 누르기가 새면 보고 |
| D24 | **요약·표시(R11)**: 내려받기 요약에 문단 갈래 한 줄(다시 흘린 문단 N개 · 대체 글꼴로 찍은 문단 N개 · 겹침을 알고 적용한 문단 N개 — 0 인 항목은 뺀다), 속성 패널 요약 같은 문구, 표시는 문단 상자 왼쪽 세로줄 | R11, 3.3 | — |
| D25 | **저장 거절의 꼴**: 저장·미리보기에서 문단 편집이 다시 계산과 다르면 기존 `line-edit-refused` 로 거절한다 — `line` = 문단 첫 줄, 까닭은 `verify`(줄 까닭 목록을 늘리지 않는다). 화면 문구는 기존 "n쪽의 글 편집을 저장할 수 없습니다" 그대로 | GC19·GC20 | — |
| D26 | **`verify:paragraphs`(R12)**: 9.1 D ①~⑥ — ① 문단 편집 뒤 다시 연 문서의 문단 글 = 입력 글(엔진과 독립인 PDF.js 펜) ② 다시 흘린 줄이 문단 상자 폭 안 ③ (옛 ∪ 새 문단 상자) 밖 글자 원점 0pt·화소 불변(두 렌더러) ④ 늘어난 줄의 기준선 간격이 원래와 0.1pt 안 ⑤ 독립 계산(원본 렌더의 화소)에 잉크가 있으면 알림도 참(한 방향 — 상자만 겹침은 `boxOnlyOverlap` 로 기록. 개정 2 F6) ⑥ 거절 비율 기록 ⑦ 찍은 줄 상자마다 저장본 렌더에 잉크(개정 1 — D34). 변이 목록(이름 붙은 시험이 각 변이를 잡는다)과 변이 실행. 성능(9.2 — 다시 흘린 판정 300ms)은 보고만, `npm test` 로 단언하지 않는다 | R12 | — |
| D27 | **첫 화면 JS(R13)**: 첫 화면에 드는 새 파일의 목록은 **개정 1 에서 D38 로 바꿨다**(옛 목록의 `ParagraphMarks.tsx`·`paragraph-marks.ts`·`paragraph-flow.ts`·`paragraph-text.ts` 는 조각으로 갔다). 마지막 과제가 main `index-*.js` 에 `PDFDict` 가 0 번인지 확인한다 | R13 | D38 |
| D28 | **약속(R14)**: GC16 그대로. 과제 4·9 가 "문단 편집이 없으면 판·바이트 그대로" 시험을 둔다 | R14 | — |
| D29 | **마지막 과제(R15)**: 무거운 검증을 하나씩, 보고서 `verification-out/stage5d/`, `docs/verification/stage5d.md`(사람 확인 §6 은 빈 결과 칸), `docs/stage5-notes.md` 「5단계 D 를 마치며」(5단계 전체 마무리 + 공개 전 정리 인계), 스펙 11장 D 항목 | R15 | — |
| D30 | 사람 확인 장(40 후보): 과제 2 의 측정 스크립트가 `--sheet` 로 만든다 — 후보 상자를 그린 쪽 그림(PNG)과 빈 결과 표(`paragraph-sheet-<이름>.md`). 결과 칸은 비워 둔다 | R6, 8.4 | — |
| D31 | 줄 판정 요청들(`line-judge`·`line-info`·`line-replace`·`image-judge`)에 선택 필드 `paragraphs` 를 더해 같은 쪽의 문단 편집을 함께 계산한다(없으면 지금과 같다). 문단이 쓰는 줄에 대한 줄 편집 요청은 `conflict` | D7, `src/core/line-edits.ts:7-9` 의 불변식 | 빠뜨린 요청은 저장 때 `line-edit-refused` 로 드러난다(과제 12 시험) |
| D32 | **같은 기준선 충돌은 거절**: 늘어난 줄이 문단 밖 글 줄과 같은 기준선(±0.5pt)에 가로로 닿으면(1.5em 안) 겹침 알림이 아니라 `collides` 로 거절한다("늘어난 줄이 아래 글과 같은 줄에 놓입니다"). **조정자 판정과 다름(좁힘)**: R8 은 겹침을 모두 알림 + [적용] 으로 받으라 했으나, 같은 기준선에 찍으면 다시 읽을 때 두 글이 한 줄로 묶여 D4 의 "찍은 줄이 제 줄로 읽힌다" 확인이 서지 않는다(스크래치에서 확인 — 4단계 확인이 `verify` 로 거절). 기준선이 다른 겹침(상자만 겹침)과 칠·그림·주석과의 겹침은 R8 그대로 알린다 | R8, D4 | 줄 간격과 문단 사이 간격이 같은 문서에서는 문단이 아래 문단 위로 늘 수 없다(위험 5) |
| D33 | **도장 수치는 깎지 않는다(개정 1 C1)**: 도장의 Tf·Tc·Tw·Tz·Ts·Tm 수치는 `exact` 로 적는다(1e-4 반올림 금지) — 깎으면 긴 줄·장평이 걸린 줄에서 다시 읽은 원점이 기대와 어긋나 확인이 스스로 거절한다 | 사전 검토 C1 | 과제 6 의 D33 시험 |
| D34 | **클립 안에만 찍는다(C2)**: 찍는 줄의 **판정 상자**(`lineBoxAt` — 기준선 아래·위 여백 포함)는 네 변 모두 문단 줄의 클립 사각형(`PARAGRAPH_CLIP_TOL_PT` 0.5pt 여유) 안이어야 한다 — 일부만 밖이어도 `clipped` 거절(알림이 아니다). 세로는 원래 문단 줄 상자가 이미 클립 밖으로 나가 있던 만큼만 허용하고 가로는 넓히지 않는다(개정 2 F1). 클립이 사각형이 아니면(`complex`) 줄 수가 느는 편집을 거절한다 | C2 | 사각형이 아닌 클립 안에서 길어진 줄은 엔진이 못 잡는다(위험 15 — 검증 ⑦ 이 본다) |
| D35 | **가린 줄이 낀 문단은 거절(I1)**: 후보·판정·줄 정보·쓰기가 적용된 가리기 영역을 받는다. 문단 줄 하나라도 가려졌거나 새 줄 상자가 영역에 닿으면 `blocked(redacted)`. 저장 길에서는 문단을 잘라 쓰지 않고 `line-edit-refused` 로 거절한다. 화면은 그 편집에 거절 표시와 [원래대로] 를 단다 | I1, D19 | 고친 뒤 가리면 사용자가 문단 편집을 치워야 저장된다(위험 21) |
| D36 | **글 정리는 한 곳(I2)**: `cleanParagraphText`(core)를 앱(판정·끝내기·줄 더하기)과 검증 자식이 쓰고, 엔진 꼴 검사는 정리된 글만 받는다. 빈 글은 `empty`("빈 문단은 쓸 수 없습니다 — 줄 지우기는 줄 편집으로"). `too-long` 은 정리 뒤 길이로만 | I2 | — |
| D37 | **거절 까닭(I3 — D19 에 더함)**: 도장 확인 실패 = `verify`, 찍는 줄이 문단 밖 글과 같은 기준선에 놓임 = `overprint`, 지우기 계획의 거절만 `erase-refused`(+ `lineReason`). 더한 까닭: `clipped`·`empty`·`in-other-paragraph`. 까닭의 `line` 은 언제나 원본 줄 번호 | I3 | — |
| D38 | **첫 화면 목록(I4 — D27 을 바꿈)**: 조각(`paragraph-ui`)에 드는 것 — 문구 표(`paragraph-text.ts`)·흐름(`paragraph-flow.ts`·`paragraph-opening.ts`)·열기(`paragraph-open.ts`)·입력 칸·표시(`ParagraphMarks`·`ParagraphLayer`·`paragraph-marks.ts`)·키·줄 범위·훅. 첫 화면에 남는 것 — `ParagraphToggle`(문구 여섯)·`paragraph-chunk.ts`·`ParagraphSlot`·`paragraph-session.ts`, 그리고 조각 없이도 맞아야 하는 상태·요청 배선(`paragraph-reduce.ts`·`paragraph-inputs.ts`·`paragraph-summary.ts`·`core/paragraph-edits.ts`·`core/paragraph-limits.ts` — 꼴 검사 `paragraph-edit-shape.ts` 와 잇기 `paragraph-join.ts` 는 엔진과 조각만 가져온다. 개정 2 F5: 개정 1 의 이 행이 둘을 첫 화면에 든다고 잘못 적었다 — 코드와 과제 3·12·13 본문이 맞다). 과제 13·14·15 가 저마다 재고 1.5 KB(gzip)를 넘으면 그 과제에서 옮긴다. **조정자 판정보다 넓다**: 판정은 "토글과 덩어리 불러오기만" 이나, 문단 편집이 든 상태의 실행 취소·저장·줄 판정은 조각을 받지 않은 때에도 맞아야 해서 배선은 옮기지 않았다 | I4, R13 | 재 보지 못했다 — 과제 13 이 처음 잰다(위험 13) |
| D39 | **받아짐 측정(I6)**: 과제 9 끝에 표본의 후보를 실제로 다시 흘려(두 가지 글 — 늘림·줄임) 받아짐 비율과 까닭 분포(`verify`·`unpaintable`·`overprint`·`clipped`·`collides` 포함)를 재고 원장에 남긴다. 화면 과제 전에 조정자가 본다. `LineShelf` 를 직접 쓰는 스크립트는 `await lines.builder.finish()` 뒤에 판정한다(빠뜨리면 찍힌 글자 집합이 비어 결과가 달라진다) | I6 | — |
| D40 | **다시 열기(I8)**: 누른 줄이 이미 문단 편집에 들어 있으면 새 후보를 만들지 않고 그 편집을 저장된 글로 다시 연다(후보가 거절되는 상태여도 — **가린 줄이 낀 문단은 예외: 다시 열지 않는다. 저장된 글에 가린 글이 있다 — D35, B1 D25′, 개정 2 F3**). 다른 문단 편집에 든 줄은 처음 상자에서 빼고(`freeRun`), 줄 더하기로 넣으려 하면 `in-other-paragraph`. 줄을 더할 때 고치던 글은 버리지 않고 더한 줄의 글을 잇는다. 그대로가 된 문단은 초안의 첫 줄이 아니라 초안의 줄과 겹치는 저장된 편집을 없앤다(개정 2 F11) | I8 | — |

## 파일 구조

**새로 만든다**

| 파일 | 맡는 일 |
|---|---|
| `src/core/paragraph-limits.ts` | 문단의 모든 수치·`PARAGRAPH_AUTO_SUGGEST` |
| `src/core/paragraph-join.ts` | 잇기 규칙 `joinLines`, 입력 정리 `cleanParagraphText` |
| `src/core/paragraph-edits.ts` | `ParagraphEdit`·`ParagraphVerdict`, 쪽별 연산, 일련번호·열쇠, 셈 |
| `src/core/paragraph-edit-shape.ts` | 편집 값의 꼴 검사 `isParagraphEdit`·`isParagraphEditList`(개정 1 — 파일 길이로 나눔) |
| `src/core/paragraph-info.ts` | 엔진과 화면이 함께 쓰는 타입(`ParagraphRefusal`·`ParagraphCandidate`·`ParagraphJudgement`·`ParagraphInfo`) |
| `src/engine/paragraph-shape.ts` | 줄의 꼴 `plainLine`, 묶음 검사 `shapeOf`, 양쪽 맞춤 판별 |
| `src/engine/paragraph-chain.ts` | 후보 사슬 `chainAt`(개정 1 — 파일 길이로 나눔) |
| `src/engine/paragraph-flow.ts` | 글자 코드 고르기·폭 재기·다시 줄 나눔 `flowParagraph` |
| `src/engine/paragraph-stamp.ts` | 도장 자리 `anchorOf`, 덩어리 만들기 `buildStamp` |
| `src/engine/paragraph-verify.ts` | 도장 색인 `stampRanges`, 다시 읽기 확인 `verifyStamps`·`stampTextMiss`·`stampClash` |
| `src/engine/paragraph-plan.ts` | 문단 편집 하나 → 지우기 편집들 + 도장 `planParagraph` |
| `src/engine/paragraph-grow.ts` | 늘어난 줄 자리·쪽 끝·겹침(과제 8 — 뺄 수 있다) |
| `src/engine/paragraph-clip.ts` | 문단 줄의 클립 `clipAt`, 줄의 판정 상자가 클립 안인가 `rowInClip`(D34 — 과제 8 을 빼도 남긴다) |
| `src/engine/paragraph-env.ts` | 판정의 재료와 줄 요청 쪽 도우미 `planEnvOf`·`NO_ENV`·`safeScan`·`withParagraphNeeds`·`avoidImagesWithParagraphs`(과제 9 — 개정 2 F10) |
| `src/engine/paragraph-apply.ts` | 쪽의 줄 편집 + 문단 편집을 함께 계산 `applyWithParagraphs` |
| `src/engine/paragraph-requests.ts` | 요청 꼴 검사, `runParagraphCandidate`·`runParagraphJudge` |
| `src/app/paragraph-reduce.ts` | `paragraph-commit`·`paragraph-revert` |
| `src/app/paragraph-flow.ts` | 후보·판정·끝내기 흐름(접어 넣기·다시 열기 — 조각) |
| `src/app/paragraph-opening.ts` | 처음 상자·처음 글 `initialLines`·`initialText`·`freeRun`(조각) |
| `src/app/paragraph-text.ts` | 문구(거절 까닭·알림 — 조각, 과제 11) |
| `src/app/paragraph-summary.ts` | 내려받기·속성 패널의 요약 한 줄(첫 화면 — 과제 11) |
| `src/app/paragraph-inputs.ts` | 줄 요청에 싣는 그 쪽의 문단 편집 `paragraphInputsOf` |
| `src/ui/paragraph-session.ts` | 문단 초안 저장소 |
| `src/ui/paragraph-chunk.ts` | 조각 로더 `loadParagraphUi`·`paragraphUiLoaded` |
| `src/ui/ParagraphToggle.tsx` | [문단으로 편집] 단추(첫 화면) |
| `src/ui/ParagraphSlot.tsx` | 조각을 받은 뒤에만 `ParagraphLayer` 를 그리는 자리(첫 화면) |
| `src/ui/paragraph-open.ts` | 쪽 흐름 꺼내기 `paragraphFlowOf`, 열기 `openParagraph`(조각) |
| `src/ui/ParagraphLayer.tsx` | 입력 칸 + 표시를 한 층으로(조각) |
| `src/ui/ParagraphMarks.tsx`·`paragraph-marks.ts` | 문단 편집 표시(왼쪽 세로줄)·거절된 편집의 표시와 [원래대로](조각) |
| `src/ui/paragraph-ui.ts` | 조각 입구(다시 내보내기) |
| `src/ui/ParagraphEditor.tsx`·`.css` | 문단 상자·`<textarea>`(조각) |
| `src/ui/ParagraphTools.tsx`·`ParagraphVerdictNote.tsx` | 줄 더하기/빼기 단추·판정과 겹침 알림(조각 — 개정 1 I9) |
| `src/ui/paragraph-editor-keys.ts`·`paragraph-select.ts` | 키 판단(조합 세 겹)·줄 범위 연산 `growSession`(순수 — 조각) |
| `src/ui/useParagraphJudge.ts`·`useParagraphInput.ts`·`useParagraphFinish.ts` | 미리 판정·입력(조합)·끝내기 훅(조각) |
| `src/ui/paragraph-judge-run.ts` | 미리 판정의 한 걸음 `runParagraphJudge`(React 없이 시험 — 조각, 개정 2 F12) |
| `scripts/verify/paragraph-measure.mjs`·`paragraph-measure-child.mjs`·`paragraph-match.mjs`·`paragraph-sheet.mjs` | 선행 측정·pdftotext 견주기·사람 확인 장 |
| `scripts/verify/paragraph-accept.mjs`·`paragraph-accept-child.mjs` | 받아짐 측정(과제 9 — D39) |
| `scripts/verify-paragraphs.mjs`·`scripts/verify/paragraph-checks.mjs`·`paragraph-child.mjs`·`paragraph-pixels.mjs`·`paragraph-mutations.mjs`·`paragraph-mutation-list.mjs` | 기준 검증·변이 |
| 위 파일들의 `*.test.ts`·`*.test.mjs` | 시험 |

**고친다(걸이만)**

| 파일 | 고치는 것 |
|---|---|
| `src/core/doc-state.ts`·`page-ops.ts`·`content-key.ts` | 필드·열쇠·쪽 연산(과제 4) |
| `src/core/line-info.ts` | `LineInfo.paragraph?`·`LinePageInfo.paragraphs?`(과제 10) |
| `src/engine/line-plan.ts`·`line-apply.ts`·`line-shift.ts`·`line-verify.ts`·`image-edit-overlap.ts` | 도장 싣기·확인(과제 6) |
| `src/engine/line-glyph-plan.ts` | 문단의 새 글자 모으기 걸이(과제 9) |
| `src/engine/line-requests.ts`·`text-edit-write.ts`·`page-edit-write.ts`·`build-notices.ts`·`redact-lines.ts` | 함께 계산·쓰기·보고·가린 줄 걸이 `redactedOn`(과제 9·11) |
| `src/engine/protocol.ts`·`session.ts`·`client.ts`·`engine-connection.ts` | 요청 둘·선택 필드(과제 10). `errors.ts` 는 고치지 않는다(D25) |
| `src/app/app-store.ts`·`app-reduce.ts`·`line-reduce.ts`·`line-info-store.ts`·`line-info-request.ts`·`line-flow.ts`·`line-revert-flow.ts`·`line-format-flow.ts`·`replace-flow.ts`·`image-edit-inputs.ts`·`download-text.ts`·`wire-app.ts` | 사건·판·요청에 문단 싣기·요약(과제 11·12) |
| `src/ui/LineEditor.tsx`·`LineLayer.tsx`·`object-host.ts`·`sketchable.ts`·`line-marks.ts`·`LineEditsSummary.tsx` | 단추·자리·표시·요약 걸이(과제 13·15) |
| `scripts/verify/object-session.mjs` | 새 요청의 세션 메서드(과제 10) |
| `package.json` | `"verify:paragraphs"` 한 줄(과제 16) |
| `docs/verification/stage5d.md`·`docs/stage5-notes.md`·스펙 11장 | 마지막 과제 |

---
### Task 1: 선행 측정 (1) — 수치·후보 찾기 모듈·도장 확인 시험

**Files:**
- Create: `src/core/paragraph-limits.ts`, `src/engine/paragraph-shape.ts`(줄·묶음의 꼴 — 92줄), `src/engine/paragraph-chain.ts`(후보 사슬 — 47줄. 개정 1: 한 파일이 130줄이어서 나눴다, GC5)
- Test: `src/engine/paragraph-shape.test.ts`, `src/engine/paragraph-stamp-probe.test.ts`

**먼저 읽는다:** 스펙 8.1·8.4, `src/engine/line-group.ts`(`Line`), `src/engine/line-glyphs.ts`(`Glyph`·`GlyphState`·`ShowOp`·`MoveOp`), `src/engine/line-apply.ts:20-37`, `src/engine/line-patch.ts`(`applyPatches`), `src/engine/test-support/line-docs.ts`, `src/engine/line-apply.test.ts` 머리(시험 관용구).

**Interfaces:**
- Consumes: `PageModel`(`line-apply.ts`), `Line`(`line-group.ts`), `Glyph`(`line-glyphs.ts`), `LineBlock`(`core/line-info.ts`).
- Produces:
  - `paragraph-limits.ts` 의 상수(아래 코드 그대로).
  - `interface LineGeom { readonly line: Line; readonly left: number; readonly y: number; readonly end: number; readonly head: Glyph }`
  - `interface ParagraphShape { readonly geoms: readonly LineGeom[]; readonly left: number; readonly firstLeft: number; readonly right: number; readonly pitch: number; readonly base: Glyph }`
  - `type ShapeRefusal = "shape" | "blocked" | "mixed" | "unnamed-font" | "justified"`
  - `type ShapeResult = { readonly ok: true; readonly shape: ParagraphShape } | { readonly ok: false; readonly reason: ShapeRefusal; readonly line?: number; readonly block?: LineBlock }`
  - `plainLine(model: PageModel, line: Line): "ok" | "blocked" | "mixed" | "unnamed-font" | "shape"`
  - `geomOf(model: PageModel, line: Line): LineGeom`, `fitsShape(g: readonly LineGeom[]): boolean`, `looksJustified(ends: readonly number[]): boolean`
  - `sameState(a: Glyph, b: Glyph): boolean`(사슬 찾기가 쓴다)
  - `paragraph-chain.ts`: `chainAt(model: PageModel, n: number): number[]`(위 → 아래 원본 줄 번호. 후보가 없으면 `[]` 또는 `[n]`)
  - `shapeOf(model: PageModel, numbers: readonly number[]): ShapeResult`

- [ ] **Step 1: 현재 상태를 확인한다**

Run: `git status --short && git log --oneline -1 && npm test 2>&1 | tail -8 && npm run typecheck`
Expected: 작업 트리 깨끗, `5db9742` 위, 시험 실패 0, 타입 오류 0. **시험 수를 보고에 적는다.**

- [ ] **Step 2: 수치 파일을 만든다**

```ts
// src/core/paragraph-limits.ts
// 문단 편집(5단계 D)의 모든 문턱·상한(계획 GC12 — 수치는 여기 한 곳). 스펙 8.1·8.2·8.4·9.1 D.

/** 같은 왼쪽 끝으로 보는 차(pt — 8.1) */
export const PARAGRAPH_LEFT_TOL_PT = 1;
/** 고른 줄 간격으로 보는 차(pt — 8.1) */
export const PARAGRAPH_PITCH_TOL_PT = 0.5;
/** 줄 간격의 상한(글자 크기 배) — 이보다 벌어진 줄은 다른 문단 */
export const PARAGRAPH_PITCH_MAX_EM = 3;
/** 첫 줄 들여쓰기·내어쓰기로 받는 왼쪽 끝 차의 상한(글자 크기 배) */
export const PARAGRAPH_INDENT_MAX_EM = 4;
/** 문단 편집의 줄 수 범위(D11) */
export const PARAGRAPH_MIN_LINES = 2;
export const PARAGRAPH_MAX_LINES = 200;
/** 양쪽 맞춤 판별(8.2 — D19·D20): 오른쪽 끝이 이 안에 든 줄의 비율이 RATIO 이상. 마지막 줄을 뺀 줄이 MIN_LINES 이상일 때만 본다 */
export const PARAGRAPH_JUSTIFY_TOL_PT = 0.5;
export const PARAGRAPH_JUSTIFY_RATIO = 0.8;
export const PARAGRAPH_JUSTIFY_MIN_LINES = 2;
/** 찍은 글자의 원점 확인 허용 오차(pt — Tm 숫자를 1e-4 로 적는다) */
export const PARAGRAPH_STAMP_TOL_PT = 0.01;
/** 새로 찍는 줄이 클립 상자 안인지 볼 때의 허용 오차(pt — 개정 1 C2·D34) */
export const PARAGRAPH_CLIP_TOL_PT = 0.5;
/** 늘어난 줄의 기준선 간격 확인(9.1 D ④) */
export const PARAGRAPH_GROW_PITCH_TOL_PT = 0.1;
/** 문단 글의 상한(D21 — 텍스트 상자와 같다) */
export const MAX_PARAGRAPH_CHARS = 10_000;
/** 한 쪽의 문단 편집 수 상한 */
export const PARAGRAPH_EDITS_LIMIT = 2_000;
/** 선행 측정(8.4): 후보 표본 수·사람 확인 수·씨앗·자동 제안 문턱 */
export const PARAGRAPH_MEASURE_SAMPLE = 200;
export const PARAGRAPH_HUMAN_SAMPLE = 40;
export const PARAGRAPH_MEASURE_SEED = 20261230;
export const PARAGRAPH_AUTO_THRESHOLD = 0.9;
/**
 * 처음 문단 상자를 엔진 후보 전체로 채울 것인가(D15). 과제 2 의 측정 뒤 조정자가 정한다 — 거짓이면 누른 줄과 이웃 한 줄로 시작한다.
 * 사용자가 줄을 더하고 빼는 기능은 값과 무관하게 있다
 */
export const PARAGRAPH_AUTO_SUGGEST: boolean = false;
```

- [ ] **Step 3: 후보 찾기의 실패하는 시험을 쓴다**

```ts
// src/engine/paragraph-shape.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { chainAt } from "./paragraph-chain.ts";
import { looksJustified, shapeOf } from "./paragraph-shape.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const model = async (body: string) => modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }), F2: simpleFont(c, { widths: W, embedded: true }) })));
/** 세 줄 문단(간격 12) + 멀리 떨어진 한 줄 */
const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET BT /F1 10 Tf 100 600 Td (ABC) Tj ET";

test("chainAt: 같은 조각·크기·왼쪽 끝·고른 간격의 줄을 위 → 아래로 묶는다", async () => {
  const m = await model(PARA);
  assert.deepEqual(chainAt(m, 0), [0, 1, 2]);
  assert.deepEqual(chainAt(m, 1), [0, 1, 2]);
  assert.deepEqual(chainAt(m, 2), [0, 1, 2]);
  assert.deepEqual(chainAt(m, 3), [3]); // 멀리 떨어진 줄은 혼자
});

test("chainAt: 간격이 0.5pt 넘게 다르면 끊고, 첫 줄 들여쓰기는 받는다", async () => {
  const m = await model("BT /F1 10 Tf 110 700 Td (AAA) Tj -10 -12 Td (BBB) Tj 0 -12 Td (CCC) Tj 0 -14 Td (ABC) Tj ET");
  assert.deepEqual(chainAt(m, 1), [0, 1, 2]);
});

test("chainAt: 조각이 다른 줄·왼쪽 끝이 1pt 넘게 다른 본문 줄은 묶지 않는다", async () => {
  const font = await model("BT /F1 10 Tf 100 700 Td (AAA) Tj 0 -12 Td (BBB) Tj /F2 10 Tf 0 -12 Td (CCC) Tj ET");
  assert.deepEqual(chainAt(font, 0), [0, 1]);
  const left = await model("BT /F1 10 Tf 100 700 Td (AAA) Tj 0 -12 Td (BBB) Tj 2 -12 Td (CCC) Tj ET");
  assert.deepEqual(chainAt(left, 0), [0, 1]);
});

test("shapeOf: 문단의 왼쪽 끝·오른쪽 끝·간격·본뜰 글자", async () => {
  const m = await model(PARA);
  const r = shapeOf(m, [0, 1, 2]);
  assert.ok(r.ok);
  assert.equal(r.shape.left, 100);
  assert.equal(r.shape.firstLeft, 100);
  assert.equal(r.shape.pitch, 12);
  assert.equal(r.shape.right, 142); // "AAA BBB" = 7 글자 × 6pt
  assert.equal(r.shape.base, m.read.glyphs[m.lines[2]!.first]);
});

test("shapeOf: 줄이 둘 미만·없는 줄·차례가 아래 → 위면 shape", async () => {
  const m = await model(PARA);
  for (const lines of [[0], [0, 9], [2, 1, 0], [0, 0]]) assert.deepEqual(shapeOf(m, lines), { ok: false, reason: "shape" });
});

test("shapeOf: 줄마다 Tw 가 다르면 justified, 줄 안에서 상태가 섞이면 mixed", async () => {
  const tw = await model("BT /F1 10 Tf 100 700 Td 1 Tw (AAA BBB) Tj 0 -12 Td 2 Tw (CCC AAA) Tj 0 -12 Td 0 Tw (BBB) Tj ET");
  assert.deepEqual(shapeOf(tw, [0, 1, 2]), { ok: false, reason: "justified" });
  const mixed = await model("BT /F1 10 Tf 100 700 Td (AAA) Tj 1 0 0 rg (B) Tj 0 g 0 -12 Td (CCC) Tj ET"); // 한 줄 안에서 채움색이 바뀐다
  const r = shapeOf(mixed, [0, 1]);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.reason, "mixed");
});

test("looksJustified: 마지막 줄을 뺀 줄이 둘 이상이고 80% 이상이 0.5pt 안일 때만", () => {
  assert.equal(looksJustified([200, 150]), false); // 뺀 줄이 하나(D20)
  assert.equal(looksJustified([200, 200.3, 120]), true);
  assert.equal(looksJustified([200, 190, 120]), false);
  assert.equal(looksJustified([200, 200, 200, 200, 180, 90]), true); // 4/5
  assert.equal(looksJustified([200, 200, 200, 180, 90]), false); // 3/4
});
```

- [ ] **Step 4: 실패를 확인한다**

Run: `node --test src/engine/paragraph-shape.test.ts`
Expected: FAIL — `Cannot find module … paragraph-shape.ts`

- [ ] **Step 5: 후보 찾기를 구현한다**

```ts
// src/engine/paragraph-shape.ts
// 문단 후보(5단계 D — 스펙 8.1, 계획 D14·D19·D20): 같은 폰트 조각·같은 크기·같은 왼쪽 끝(±1pt)·고른 줄 간격(±0.5pt)의 줄 묶음.
// 첫 줄은 들여쓰기·내어쓰기를 받는다. 모두 원본 쪽 모형의 사용자 공간 좌표로 본다(쪽 회전과 무관). 오른쪽 끝은 마지막 글자의 x + ax
// (Line.box[2] 는 마지막 글자의 Tc 를 뺀다 — 계획 근거의 탐침 2).
import type { LineBlock } from "../core/line-info.ts";
import {
  PARAGRAPH_INDENT_MAX_EM, PARAGRAPH_JUSTIFY_MIN_LINES, PARAGRAPH_JUSTIFY_RATIO, PARAGRAPH_JUSTIFY_TOL_PT, PARAGRAPH_LEFT_TOL_PT,
  PARAGRAPH_MAX_LINES, PARAGRAPH_MIN_LINES, PARAGRAPH_PITCH_MAX_EM, PARAGRAPH_PITCH_TOL_PT,
} from "../core/paragraph-limits.ts";
import type { PageModel } from "./line-apply.ts";
import type { Glyph } from "./line-glyphs.ts";
import type { Line } from "./line-group.ts";

export interface LineGeom { readonly line: Line; readonly left: number; readonly y: number; readonly end: number; readonly head: Glyph }
export interface ParagraphShape {
  readonly geoms: readonly LineGeom[];
  /** 본문(둘째 줄부터)의 왼쪽 끝, 첫 줄의 왼쪽 끝, 가장 먼 오른쪽 끝, 줄 간격(중앙값), 본뜰 글자(마지막 줄의 첫 글자) */
  readonly left: number; readonly firstLeft: number; readonly right: number; readonly pitch: number; readonly base: Glyph;
}
export type ShapeRefusal = "shape" | "blocked" | "mixed" | "unnamed-font" | "justified";
export type ShapeResult =
  | { readonly ok: true; readonly shape: ParagraphShape }
  | { readonly ok: false; readonly reason: ShapeRefusal; readonly line?: number; readonly block?: LineBlock };

const EPS = 1e-6;
const glyphsOf = (model: PageModel, line: Line): Glyph[] => model.read.glyphs.slice(line.first, line.last + 1);
const median = (xs: readonly number[]): number => { const s = [...xs].sort((a, b) => a - b); return s[s.length >> 1]!; };
/** 문단 안에서 같아야 하는 글자 상태(조각·Tf 크기·채움·Tz·Ts·렌더 모드·클립). Tc·Tw 는 따로 본다(줄마다 다르면 양쪽 맞춤) */
const stateKey = (g: Glyph): string => [g.state.font, g.state.size, g.sizePt.toFixed(4), g.state.fill, g.state.hScale, g.state.rise, g.state.mode, g.state.clip].join("|");
/** 두 글자의 상태(조각·크기·칠·장평·올림·방식·클립 세대)가 같은가 — 사슬 찾기(paragraph-chain.ts)가 쓴다 */
export const sameState = (a: Glyph, b: Glyph): boolean => stateKey(a) === stateKey(b);

/** 줄이 문단에 들 수 있는 꼴인가: 막히지 않았고, 글자가 모두 같은 상태·자원 이름이고 한 기준선에서 가로로 나아간다 */
export function plainLine(model: PageModel, line: Line): "ok" | "blocked" | "mixed" | "unnamed-font" | "shape" {
  if (line.block !== null) return "blocked";
  const gs = glyphsOf(model, line), h = gs[0];
  if (h === undefined) return "shape";
  if (gs.some((g) => stateKey(g) !== stateKey(h) || g.state.tc !== h.state.tc || g.state.tw !== h.state.tw)) return "mixed";
  if (h.fontName === null || gs.some((g) => g.fontName !== h.fontName)) return "unnamed-font";
  if (gs.some((g) => Math.abs(g.ay) > EPS || g.ax < 0 || Math.abs(g.y - h.y) > EPS)) return "shape";
  return "ok";
}

export function geomOf(model: PageModel, line: Line): LineGeom {
  const head = model.read.glyphs[line.first]!, tail = model.read.glyphs[line.last]!;
  return { line, left: head.x, y: head.y, end: tail.x + tail.ax, head };
}

/** 위 → 아래 줄 묶음이 8.1 기준에 맞는가(같은 상태, 고른 간격, 본문의 같은 왼쪽 끝, 첫 줄은 들여쓰기 한도 안) */
export function fitsShape(g: readonly LineGeom[]): boolean {
  if (g.length < 2) return true;
  const em = g[0]!.head.sizePt, key = stateKey(g[0]!.head);
  if (g.some((l) => stateKey(l.head) !== key)) return false;
  const pitches = g.slice(1).map((l, i) => g[i]!.y - l.y), pitch = median(pitches);
  if (!(pitch > EPS && pitch <= PARAGRAPH_PITCH_MAX_EM * em)) return false;
  if (pitches.some((p) => Math.abs(p - pitch) > PARAGRAPH_PITCH_TOL_PT)) return false;
  const body = g[1]!.left;
  if (Math.abs(g[0]!.left - body) > PARAGRAPH_INDENT_MAX_EM * em) return false;
  return g.slice(2).every((l) => Math.abs(l.left - body) <= PARAGRAPH_LEFT_TOL_PT);
}

/** 오른쪽 끝들(위 → 아래)이 양쪽 맞춤으로 보이는가(D19·D20 — 마지막 줄은 뺀다) */
export function looksJustified(ends: readonly number[]): boolean {
  const inner = ends.slice(0, -1);
  if (inner.length < PARAGRAPH_JUSTIFY_MIN_LINES) return false;
  const max = Math.max(...inner);
  return inner.filter((e) => max - e <= PARAGRAPH_JUSTIFY_TOL_PT).length / inner.length >= PARAGRAPH_JUSTIFY_RATIO;
}

/** 받은 줄 묶음(위 → 아래)의 문단 꼴. 판정이 쓴다 — 화면이 보낸 줄 번호를 믿지 않고 여기서 다시 본다 */
export function shapeOf(model: PageModel, numbers: readonly number[]): ShapeResult {
  const no = (reason: ShapeRefusal): ShapeResult => ({ ok: false, reason });
  if (numbers.length < PARAGRAPH_MIN_LINES || numbers.length > PARAGRAPH_MAX_LINES || new Set(numbers).size !== numbers.length) return no("shape");
  const lines = numbers.map((n) => model.lines[n]);
  if (lines.some((l) => l === undefined)) return no("shape");
  for (const l of lines as Line[]) {
    const p = plainLine(model, l);
    if (p === "blocked") return { ok: false, reason: "blocked", line: l.n, block: l.block! };
    if (p !== "ok") return { ok: false, reason: p, line: l.n };
  }
  const geoms = (lines as Line[]).map((l) => geomOf(model, l));
  const key = stateKey(geoms[0]!.head);
  if (geoms.some((g) => stateKey(g.head) !== key)) return no("mixed");
  const { tc, tw } = geoms[0]!.head.state;
  if (geoms.some((g) => g.head.state.tc !== tc || g.head.state.tw !== tw)) return no("justified"); // 줄마다 Tc·Tw 로 늘린 문단
  if (!fitsShape(geoms)) return no("shape");
  if (looksJustified(geoms.map((g) => g.end))) return no("justified");
  const pitch = median(geoms.slice(1).map((g, i) => geoms[i]!.y - g.y));
  const shape: ParagraphShape = {
    geoms, left: geoms[1]!.left, firstLeft: geoms[0]!.left, right: Math.max(...geoms.map((g) => g.end)), pitch, base: geoms[geoms.length - 1]!.head,
  };
  return { ok: true, shape };
}
```

```ts
// src/engine/paragraph-chain.ts
// 문단 후보 사슬(5단계 D — 스펙 8.1, 계획 D14): 누른 줄에서 위·아래로 같은 상태·가로 겹침·고른 간격의 줄을 이어 붙인 가장 긴 묶음.
// 줄 하나하나의 꼴·묶음 검사는 paragraph-shape.ts 에 있다(파일 120줄 — GC5).
import { PARAGRAPH_MAX_LINES, PARAGRAPH_PITCH_MAX_EM } from "../core/paragraph-limits.ts";
import type { PageModel } from "./line-apply.ts";
import { fitsShape, geomOf, plainLine, sameState, type LineGeom } from "./paragraph-shape.ts";

const EPS = 1e-6;

/** g 바로 아래(dir -1)·위(dir +1)의 줄: 같은 상태, 가로로 겹치고, 간격 한도 안에서 가장 가까운 것 */
function neighbor(all: readonly LineGeom[], g: LineGeom, dir: 1 | -1): LineGeom | null {
  const max = PARAGRAPH_PITCH_MAX_EM * g.head.sizePt;
  let best: LineGeom | null = null;
  for (const o of all) {
    const dy = (o.y - g.y) * dir;
    if (o === g || !(dy > EPS && dy <= max) || !sameState(o.head, g.head) || !(o.left < g.end && g.left < o.end)) continue;
    if (best === null || dy < (best.y - g.y) * dir) best = o;
  }
  return best;
}

function grow(all: readonly LineGeom[], self: LineGeom, upFirst: boolean): LineGeom[] {
  let chain = [self];
  const step = (dir: 1 | -1): void => {
    for (;;) {
      const edge = dir === 1 ? chain[0]! : chain[chain.length - 1]!;
      const o = neighbor(all, edge, dir);
      const next = o === null ? null : dir === 1 ? [o, ...chain] : [...chain, o];
      if (next === null || next.length > PARAGRAPH_MAX_LINES || !fitsShape(next)) return;
      chain = next;
    }
  };
  step(upFirst ? 1 : -1);
  step(upFirst ? -1 : 1);
  return chain;
}

/**
 * 줄 n 이 든 가장 긴 후보(위 → 아래 줄 번호). 위로 먼저 늘린 것과 아래로 먼저 늘린 것 가운데 긴 쪽(같으면 위 먼저) — 두 줄만 보면
 * "앞 문단의 끝 줄 + 들여 쓴 첫 줄"을 가를 수 없어서다. 그 줄이 문단에 들 수 없는 꼴이면 []
 */
export function chainAt(model: PageModel, n: number): number[] {
  const all = model.lines.filter((l) => plainLine(model, l) === "ok").map((l) => geomOf(model, l));
  const self = all.find((g) => g.line.n === n);
  if (self === undefined) return [];
  const up = grow(all, self, true), down = grow(all, self, false);
  return (down.length > up.length ? down : up).map((g) => g.line.n);
}
```

- [ ] **Step 6: 통과를 확인한다**

Run: `node --test src/engine/paragraph-shape.test.ts`
Expected: PASS(7). 실패하면 시험이 아니라 읽은 값(`Glyph` 필드 이름·`state` 열쇠)을 설치본과 맞춘다(GC4).

- [ ] **Step 7: 도장 확인 시험을 쓴다(R1 의 가정을 시험으로 고정)**

```ts
// src/engine/paragraph-stamp-probe.test.ts
// 조정자 판정 R1 의 확인(계획 D1·D2): 원본 줄을 지우고 블록의 ET 뒤에 q BT … ET Q 를 끼우면 지금 엔진이 그 글자를 기대한 색인·원점·상태로
// 다시 읽는가. 이 시험이 실패하면 과제 6~9 를 시작하지 않고 조정자에게 알린다(wrapAndAppend 대안).
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyLineEdits, relayoutLine } from "./line-apply.ts";
import { exact } from "./content-ops.ts";
import { readGlyphs } from "./line-glyphs.ts";
import { groupLines } from "./line-group.ts";
import { applyPatches } from "./line-patch.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const TAIL = " BT /F1 10 Tf 100 600 Td (ABC) Tj ET";
const CASES: readonly (readonly [string, string])[] = [
  ["Td 줄바꿈", `BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC AAA) Tj 0 -12 Td (BBB) Tj ET${TAIL}`],
  ["T* 줄바꿈", `BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AAA) Tj T* (BBB) Tj ET${TAIL}`],
  ["줄마다 BT", `BT /F1 10 Tf 1 0 0 1 100 700 Tm (AAA BBB) Tj ET BT /F1 10 Tf 1 0 0 1 100 688 Tm (CCC AAA) Tj ET BT /F1 10 Tf 1 0 0 1 100 676 Tm (BBB) Tj ET${TAIL}`],
  ["q cm 안", `q 2 0 0 2 10 10 cm BT /F1 5 Tf 6 TL 45 345 Td (AAA BBB) Tj T* (CCC AAA) Tj T* (BBB) Tj ET Q${TAIL}`],
];

for (const [name, body] of CASES) {
  test(`ET 뒤 끼우기 — ${name}: 찍은 글자가 ET.next 자리에 원점·상태 그대로 읽힌다`, async () => {
    const m = await modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
    const erased = applyLineEdits(m, [{ line: 1, print: m.lines[1]!.print, text: "" }], relayoutLine);
    assert.equal(erased.outcomes[0]!.ok, true);
    const last = m.read.glyphs[m.lines[2]!.last]!, show = m.read.shows[last.show]!;
    const et = m.read.moves.find((v) => v.op === "ET" && v.start >= show.end)!;
    const head = m.read.glyphs[m.lines[1]!.first]!;
    const [a, b, c, d] = show.tm, [ca, cb, cc, cd, ce, cf] = show.ctm;
    const det = ca * cd - cb * cc, px = head.x - ce, py = head.y - cf;
    const stamp = ` q BT /F1 ${exact(last.state.size)} Tf ${[a, b, c, d, (px * cd - py * cc) / det, (py * ca - px * cb) / det].map(exact).join(" ")} Tm (CCC) Tj ET Q`;
    const out = applyPatches(m.content, [...erased.patches, { start: et.end, end: et.end, bytes: new TextEncoder().encode(stamp) }]);
    const after = readGlyphs(out, m.deps.res)!;
    const gone = m.lines[1]!.last - m.lines[1]!.first + 1;
    assert.equal(after.glyphs.length, m.read.glyphs.length - gone + 3);
    const first = et.next - gone; // 도장 앞에서 끝난 계획의 delta 만큼 당겨진다
    assert.deepEqual(after.glyphs.slice(first, first + 3).map((g) => g.text), ["C", "C", "C"]);
    assert.ok(Math.abs(after.glyphs[first]!.x - head.x) < 0.01 && Math.abs(after.glyphs[first]!.y - head.y) < 0.01);
    assert.deepEqual(after.glyphs[first]!.state, head.state);
    // 뒤 블록의 글자는 원점 그대로, 찍은 줄은 다시 묶으면 한 줄
    const tail = after.glyphs[after.glyphs.length - 1]!, was = m.read.glyphs[m.read.glyphs.length - 1]!;
    assert.deepEqual([tail.x, tail.y, tail.state], [was.x, was.y, was.state]);
    assert.ok(groupLines(after, m.deps.rotate).some((l) => l.first === first && l.last === first + 2 && l.text === "CCC" && l.block === null));
  });
}
```

- [ ] **Step 8: 돌린다**

Run: `node --test src/engine/paragraph-stamp-probe.test.ts`
Expected: PASS(4) — 계획 작성 때의 탐침 1 과 같은 결과. **하나라도 실패하면 멈추고 조정자에게 그 경우와 출력을 보고한다.**

- [ ] **Step 9: 전체 확인 후 커밋한다**

Run: `npm test 2>&1 | tail -6 && npm run typecheck`

```bash
git add src/core/paragraph-limits.ts src/engine/paragraph-shape.ts src/engine/paragraph-chain.ts src/engine/paragraph-shape.test.ts src/engine/paragraph-stamp-probe.test.ts
git commit -m "문단 후보 찾기와 ET 뒤 끼우기 확인 시험 — 5단계 D 과제 1"
```

---

### Task 2: 선행 측정 (2) — 측정 스크립트·사람 확인 장

**Files:**
- Create: `scripts/verify/paragraph-measure.mjs`, `scripts/verify/paragraph-measure-child.mjs`, `scripts/verify/paragraph-match.mjs`, `scripts/verify/paragraph-sheet.mjs`
- Modify: `scripts/verify/poppler.mjs`(`popplerText` 하나 더함)
- Test: `scripts/verify/paragraph-match.test.mjs`

**먼저 읽는다:** 스펙 8.3·8.4, `scripts/verify/line-size-probe.mjs`(자식 프로세스 꼴 — `:99-112`, 부모 `:124-146`), `scripts/verify/common.mjs`(`OUT`·`SAMPLES`·`CHILD_LIMITS`·`lastJsonLine`·`localDate`), `scripts/verify/proc.mjs`(`runWatched`), `scripts/verify/poppler.mjs`(`popplerRender`·`requirePoppler` 의 부르는 꼴), `scripts/verify/redact-report-stem.mjs`(`reportStem`).

**Interfaces:**
- Consumes: `chainAt`·`shapeOf`(과제 1), `planLineEdit`(`src/engine/line-plan.ts`), `relayoutLine`(`line-apply.ts`), `LineShelf`, `openDocument`, `nodeCMapLoader`.
- Produces(스크립트 안에서만 쓴다):
  - `paragraph-match.mjs`: `squash(s: string): string`(공백을 모두 뺀 글), `textParagraphs(text: string): string[][]`(pdftotext 출력 → 빈 줄로 가른 문단마다 줄 글(squash) 목록), `matches(candidate: readonly string[], paragraphs: readonly string[][]): boolean`, `pickSeeded(items, count, seed)`(씨앗 고정 무작위 — mulberry32), `joinEvidence(lines: readonly string[]): { pairs: number; koreanMid: number; hyphenEnd: number }`
  - `poppler.mjs`: `popplerText(path: string, pageNo: number, password?: string): string`
  - 보고서: `verification-out/stage5d/paragraph-measure-<이름>.json`·`.md`, 사람 확인 장 `verification-out/stage5d/paragraph-sheet-<이름>.md` + `paragraph-sheet-<이름>/NN.png`

- [ ] **Step 1: 견주기 규칙의 실패하는 시험을 쓴다**

```js
// scripts/verify/paragraph-match.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { joinEvidence, matches, pickSeeded, squash, textParagraphs } from "./paragraph-match.mjs";

test("textParagraphs: 빈 줄로 문단을 가르고 줄 글에서 공백을 뺀다", () => {
  assert.deepEqual(textParagraphs("가 나\n다 라\n\n마\n\f"), [["가나", "다라"], ["마"]]);
});

test("matches(8.4): 후보의 줄 집합이 pdftotext 문단 하나의 줄 집합과 같을 때만", () => {
  const paragraphs = [["가나", "다라"], ["마바", "사아", "자차"]];
  assert.equal(matches(["가 나", "다 라"], paragraphs), true);
  assert.equal(matches(["마 바", "사 아"], paragraphs), false); // 한 줄 모자람
  assert.equal(matches(["가 나", "다 라", "마 바"], paragraphs), false); // 두 문단에 걸침
});

test("pickSeeded: 같은 씨앗이면 같은 표본, 수가 모자라면 전부", () => {
  const items = Array.from({ length: 50 }, (_, i) => i);
  assert.deepEqual(pickSeeded(items, 5, 7), pickSeeded(items, 5, 7));
  assert.notDeepEqual(pickSeeded(items, 5, 7), pickSeeded(items, 5, 8));
  assert.equal(pickSeeded(items, 80, 7).length, 50);
});

test("joinEvidence: 줄 경계마다 한글 낱말 중간 줄바꿈·영문 줄 끝 하이픈을 센다", () => {
  assert.deepEqual(joinEvidence(["문단을 다시 나", "눈다", "re-", "flow text", "끝 줄"]), { pairs: 4, koreanMid: 1, hyphenEnd: 1 });
});

test("squash: 모든 공백 글자를 뺀다", () => assert.equal(squash(" a b\tc "), "abc"));
```

- [ ] **Step 2: 실패를 확인한다**

Run: `node --test scripts/verify/paragraph-match.test.mjs`
Expected: FAIL — 모듈 없음

- [ ] **Step 3: 견주기 모듈을 구현한다**

```js
// scripts/verify/paragraph-match.mjs
// 문단 후보 선행 측정의 순수 부분(5단계 D 과제 2 — 스펙 8.4): pdftotext 빈 줄 문단과의 견주기, 씨앗 고정 표본, 잇기 규칙 근거 세기.
// 견주는 규칙: 엔진 줄과 pdftotext 줄을 공백을 무시한 글로 맞대고, 후보의 줄 집합이 pdftotext 문단 하나의 줄 집합과 같으면 일치.

export const squash = (s) => s.replace(/[\s 　]+/gu, "");

export function textParagraphs(text) {
  const out = [];
  let cur = [];
  for (const raw of text.replace(/\f/g, "\n\n").split("\n")) {
    const line = squash(raw);
    if (line !== "") { cur.push(line); continue; }
    if (cur.length > 0) out.push(cur);
    cur = [];
  }
  if (cur.length > 0) out.push(cur);
  return out;
}

export function matches(candidate, paragraphs) {
  const want = candidate.map(squash);
  return paragraphs.some((p) => p.length === want.length && p.every((line, i) => line === want[i]));
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 씨앗 고정 무작위로 count 개(피셔-예이츠). 입력 차례를 바꾸지 않는다 */
export function pickSeeded(items, count, seed) {
  const pool = [...items], rand = mulberry32(seed);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(count, pool.length));
}

const HANGUL = /[가-힣]/u;
/** 줄 경계(pairs)마다: 앞 줄이 한글로 끝나고 뒷줄이 한글로 시작(낱말 중간 줄바꿈 후보), 앞 줄이 하이픈으로 끝나고 뒷줄이 라틴 소문자로 시작 */
export function joinEvidence(lines) {
  let koreanMid = 0, hyphenEnd = 0;
  for (let i = 0; i + 1 < lines.length; i++) {
    const a = lines[i].trimEnd(), b = lines[i + 1].trimStart();
    if (HANGUL.test(a.slice(-1)) && HANGUL.test(b.slice(0, 1))) koreanMid++;
    if (a.endsWith("-") && /^[a-z]/u.test(b)) hyphenEnd++;
  }
  return { pairs: Math.max(0, lines.length - 1), koreanMid, hyphenEnd };
}
```

- [ ] **Step 4: 통과를 확인한다**

Run: `node --test scripts/verify/paragraph-match.test.mjs`
Expected: PASS(5)

- [ ] **Step 5: `popplerText` 를 더한다**

`scripts/verify/poppler.mjs` 의 `popplerRender` 아래에(같은 파일의 실행 도우미·비밀번호 인자 꼴을 그대로 따른다 — 파일을 열어 `popplerPageCount` 가 쓰는 실행 함수 이름을 확인하고 그것을 쓴다):

```js
/** 쪽 하나의 글(pdftotext 기본 배치 — 빈 줄이 문단 사이). 실패하면 던진다 */
export function popplerText(path, pageNo, password) {
  const args = ["-f", String(pageNo), "-l", String(pageNo), "-enc", "UTF-8", ...(password ? ["-upw", password] : []), path, "-"];
  return execFileSync("pdftotext", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
}
```

`requirePoppler` 가 `pdftotext` 를 확인하지 않으므로(확인한 사실) 측정 스크립트가 시작할 때 `pdftotext -v` 를 한 번 돌려 없으면 "pdftotext 가 없어 측정하지 못했다"로 끝낸다(GC17 — 0 건 통과 금지).

- [ ] **Step 6: 자식(문서 하나)을 쓴다**

```js
// scripts/verify/paragraph-measure-child.mjs
// 문서 하나를 열어(파싱만 — GC18) 쪽마다 문단 후보·양쪽 맞춤·지우기 계획 거절을 센다. 마지막 줄에 JSON 한 줄.
// 후보 = 편집 가능한 줄마다 chainAt 을 돌려 줄 번호 묶음이 같은 것을 하나로 친 것(두 줄 이상).
import { readFileSync } from "node:fs";

const job = JSON.parse(process.argv[2]);
const { openDocument } = await import("../../src/engine/open.ts");
const { LineShelf } = await import("../../src/engine/line-shelf.ts");
const { nodeCMapLoader } = await import("./object-session.mjs");
const { chainAt } = await import("../../src/engine/paragraph-chain.ts");
const { shapeOf } = await import("../../src/engine/paragraph-shape.ts");
const { planLineEdit } = await import("../../src/engine/line-plan.ts");
const { relayoutLine } = await import("../../src/engine/line-apply.ts");
const out = (r) => process.stdout.write(`${JSON.stringify(r)}\n`);

let doc;
try {
  doc = await openDocument(new Uint8Array(readFileSync(job.path)), undefined);
} catch (e) {
  out({ skip: `열지 못함(${e instanceof Error ? e.message : e})` });
  process.exit(0);
}
const lines = await new LineShelf(nodeCMapLoader).of("measure", doc);
await lines.builder.finish(); // 함정(개정 1 I6): 찍힌 글자 집합을 끝까지 만들지 않으면 모든 글자가 glyph-missing 이 된다(line-requests.ts 의 finishSet 이 하는 일)
const total = { pages: 0, editable: 0, eraseRefused: 0, eraseWhy: {}, candidates: 0, justified: 0, multiLines: 0 };
const candidates = [];
for (let i = 0; i < doc.pages.length; i++) {
  const m = (await lines.page(i)).model;
  total.pages++;
  if (m === null) continue;
  const seen = new Set();
  for (const l of m.lines) {
    if (l.block !== null) continue;
    total.editable++;
    const erase = planLineEdit(m, { line: l.n, print: l.print, text: "" }, relayoutLine);
    if (!erase.ok) { total.eraseRefused++; total.eraseWhy[erase.reason] = (total.eraseWhy[erase.reason] ?? 0) + 1; }
    const chain = chainAt(m, l.n);
    if (chain.length < 2 || seen.has(chain.join(","))) continue;
    seen.add(chain.join(","));
    const shape = shapeOf(m, chain);
    total.candidates++;
    total.multiLines += chain.length;
    if (!shape.ok && shape.reason === "justified") total.justified++;
    const boxes = chain.map((n) => m.lines[n].box);
    candidates.push({ page: i, lines: chain, texts: chain.map((n) => m.lines[n].text), box: [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))], refusal: shape.ok ? null : shape.reason });
  }
}
out({ total, candidates });
```

- [ ] **Step 7: 부모(측정·보고·사람 확인 장)를 쓴다**

```js
// scripts/verify/paragraph-measure.mjs
// 문단 후보 선행 측정(5단계 D 과제 2 — 스펙 8.3·8.4, 계획 D14·D30). 문서마다 자식 프로세스(CHILD_LIMITS), 한 번에 하나.
//   node scripts/verify/paragraph-measure.mjs            측정 → verification-out/stage5d/paragraph-measure-<이름>.json·.md
//   node scripts/verify/paragraph-measure.mjs --sheet     측정 + 사람 확인 장(40 후보)
// 90% 문턱의 판정은 조정자가 한다 — 이 스크립트는 수치만 낸다(PARAGRAPH_AUTO_SUGGEST 를 고치지 않는다).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CHILD_LIMITS, OUT, SAMPLES, lastJsonLine, localDate } from "./common.mjs";
import { joinEvidence, matches, pickSeeded, textParagraphs } from "./paragraph-match.mjs";
import { popplerText } from "./poppler.mjs";
import { runWatched } from "./proc.mjs";
import { reportStem } from "./redact-report-stem.mjs";

const { PARAGRAPH_AUTO_THRESHOLD, PARAGRAPH_HUMAN_SAMPLE, PARAGRAPH_MEASURE_SAMPLE, PARAGRAPH_MEASURE_SEED } = await import("../../src/core/paragraph-limits.ts");
const pct = (a, b) => (b === 0 ? "측정 0" : `${((a / b) * 100).toFixed(1)}%`);

try { execFileSync("pdftotext", ["-v"], { stdio: "ignore" }); } catch { console.error("pdftotext 가 없어 측정하지 못했다"); process.exit(1); }
const dir = join(OUT, "stage5d");
mkdirSync(dir, { recursive: true });
const files = existsSync(SAMPLES) ? readdirSync(SAMPLES).filter((f) => f.toLowerCase().endsWith(".pdf")).sort() : [];
const docs = [], pool = [];
const sum = { pages: 0, editable: 0, eraseRefused: 0, eraseWhy: {}, candidates: 0, justified: 0, multiLines: 0 };
for (const f of files) { // 하나씩(메모리)
  const path = join(SAMPLES, f);
  if (statSync(path).size > CHILD_LIMITS.maxBytes) { docs.push({ name: f, skip: "크기 한도" }); continue; }
  const run = await runWatched(process.execPath, [join(import.meta.dirname, "paragraph-measure-child.mjs"), JSON.stringify({ path })], { timeoutMs: CHILD_LIMITS.baseTimeoutMs * 2, rssLimitBytes: CHILD_LIMITS.engineRss });
  const r = run.timedOut || run.rssExceeded ? { skip: run.timedOut ? "시간 초과" : "RSS 한도" } : lastJsonLine(run.stdout) ?? { skip: "출력 없음" };
  docs.push({ name: f, ...(r.skip ? { skip: r.skip } : { total: r.total }) });
  if (r.skip) { console.log(`${f}\tSKIP ${r.skip}`); continue; }
  for (const k of ["pages", "editable", "eraseRefused", "candidates", "justified", "multiLines"]) sum[k] += r.total[k];
  for (const [k, n] of Object.entries(r.total.eraseWhy)) sum.eraseWhy[k] = (sum.eraseWhy[k] ?? 0) + n;
  for (const c of r.candidates) pool.push({ name: f, path, ...c });
  console.log(`${f}\t후보 ${r.total.candidates} · 양쪽 맞춤 ${r.total.justified} · 지우기 거절 ${r.total.eraseRefused}/${r.total.editable}`);
}
if (pool.length === 0) { console.error("문단 후보가 0 건이다 — 측정하지 못했다(GC17)"); process.exit(1); }

const sample = pickSeeded(pool, PARAGRAPH_MEASURE_SAMPLE, PARAGRAPH_MEASURE_SEED);
const pageText = new Map();
let matched = 0, usable = 0, usableMatched = 0;
const evidence = { pairs: 0, koreanMid: 0, hyphenEnd: 0 };
const rows = sample.map((c) => {
  const key = `${c.path}#${c.page}`;
  if (!pageText.has(key)) pageText.set(key, (() => { try { return textParagraphs(popplerText(c.path, c.page + 1)); } catch { return null; } })());
  const paragraphs = pageText.get(key);
  const ok = paragraphs !== null && matches(c.texts, paragraphs);
  if (ok) matched++;
  if (c.refusal === null) { usable++; if (ok) usableMatched++; } // 개정 1 I6: 쓸 수 있는 후보(거절 까닭 없음)만의 일치율도 낸다
  const e = joinEvidence(c.texts);
  for (const k of ["pairs", "koreanMid", "hyphenEnd"]) evidence[k] += e[k];
  return { name: c.name, page: c.page, lines: c.lines, refusal: c.refusal, unreadable: paragraphs === null, match: ok }; // 글은 싣지 않는다(GC20)
});
const rate = matched / sample.length;
const skipped = docs.filter((d) => d.skip), zeroDocs = docs.filter((d) => !d.skip && d.total.candidates === 0).map((d) => d.name);
const report = { seed: PARAGRAPH_MEASURE_SEED, sample: sample.length, matched, rate, usable, usableMatched, skipped: skipped.length, zeroDocs, threshold: PARAGRAPH_AUTO_THRESHOLD, evidence, sum, docs, rows };
const stem = reportStem({ dir, date: localDate(), only: null, name: null, time: null, exists: existsSync, prefix: "paragraph-measure" });
writeFileSync(join(dir, `${stem}.json`), `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(join(dir, `${stem}.md`), [
  `# 문단 후보 선행 측정 — ${localDate()}`, "",
  ...(skipped.length > 0 ? [`**빠진 문서 ${skipped.length}개**(시간·RSS·크기·열기 실패 — 아래 수치의 분모에 없다): ${skipped.map((d) => `${d.name}(${d.skip})`).join(", ")}`, ""] : []),
  `- 표본: 여러 줄 후보 ${pool.length} 가운데 씨앗 ${PARAGRAPH_MEASURE_SEED} 무작위 ${sample.length}`,
  `- pdftotext 빈 줄 문단과 일치: ${matched}/${sample.length} (${pct(matched, sample.length)}) — 문턱 ${PARAGRAPH_AUTO_THRESHOLD * 100}%(판정은 조정자)`,
  `- 쓸 수 있는 후보(거절 까닭 없음)만: ${usableMatched}/${usable} (${pct(usableMatched, usable)})`,
  `- 후보가 0 인 문서(문단 편집이 통째로 안 되는 꼴 — 줄마다 클립·세로로 나아가는 글 등): ${zeroDocs.length}개 ${zeroDocs.join(", ")}`,
  `- 양쪽 맞춤으로 막히는 후보: ${sum.justified}/${sum.candidates} (${pct(sum.justified, sum.candidates)})`,
  `- 줄 지우기 계획 거절(8.3): ${sum.eraseRefused}/${sum.editable} (${pct(sum.eraseRefused, sum.editable)}) — ${JSON.stringify(sum.eraseWhy)}`,
  `- 잇기 규칙 근거: 줄 경계 ${evidence.pairs} 가운데 한글↔한글 ${evidence.koreanMid} (${pct(evidence.koreanMid, evidence.pairs)}), 줄 끝 하이픈 ${evidence.hyphenEnd} (${pct(evidence.hyphenEnd, evidence.pairs)})`,
  `- 문서 ${docs.length}(SKIP ${docs.filter((d) => d.skip).length}) · 쪽 ${sum.pages}`, "",
].join("\n"));
console.log(`일치 ${pct(matched, sample.length)} → verification-out/stage5d/${stem}.md`);
if (process.argv.includes("--sheet")) {
  const { writeSheet } = await import("./paragraph-sheet.mjs");
  await writeSheet({ dir, stem: stem.replace("paragraph-measure", "paragraph-sheet"), picks: pickSeeded(sample, PARAGRAPH_HUMAN_SAMPLE, PARAGRAPH_MEASURE_SEED + 1) });
}
```

`reportStem` 의 인자 꼴은 `scripts/verify/redact-report-stem.mjs:7` 을 열어 맞춘다(없는 인자는 그 파일의 기본값 규칙대로).

- [ ] **Step 8: 사람 확인 장을 쓴다**

```js
// scripts/verify/paragraph-sheet.mjs
// 사람 확인 장(스펙 8.4 의 1차 근거 — 계획 D30): 후보마다 그 쪽 그림(poppler, POPPLER_DPI)과 후보 상자 좌표, 빈 결과 표. 결과 칸은 사람이 채운다.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { POPPLER_DPI, popplerRender } from "./poppler.mjs";

export async function writeSheet({ dir, stem, picks }) {
  const images = join(dir, stem);
  mkdirSync(images, { recursive: true });
  const rows = picks.map((c, i) => {
    const id = String(i + 1).padStart(2, "0");
    let image = "(그리지 못함)";
    try { popplerRender(c.path, c.page + 1, join(images, id)); image = `${stem}/${id}*.png`; } catch { /* 그림 없이 좌표만 */ }
    const box = c.box.map((v) => v.toFixed(1)).join(", ");
    return `| ${id} | ${c.name} | ${c.page + 1} | ${c.lines.length} | [${box}] | ${image} | | |`;
  });
  writeFileSync(join(dir, `${stem}.md`), [
    "# 문단 후보 사람 확인 장", "",
    `후보 상자는 PDF 기본 좌표(pt, 왼쪽 아래 원점)다. 그림은 ${POPPLER_DPI}dpi — 화소 = pt × ${POPPLER_DPI}/72, 세로는 위아래를 뒤집어 읽는다.`,
    "판정: 상자가 눈으로 본 문단 하나와 같으면 O, 아니면 X(까닭을 적는다).", "",
    "| # | 문서 | 쪽 | 줄 수 | 후보 상자 | 쪽 그림 | 판정(O/X) | 메모 |", "|---|---|---|---|---|---|---|---|", ...rows, "",
  ].join("\n"));
}
```

- [ ] **Step 9: 측정을 한 번 돌린다(무거운 검증 — GC13: 다른 검증이 없는지 먼저 본다)**

Run: `pgrep -fl "perf-stage4|verify-|decode-record|redact-mutations|form-mutations|paragraph-mutations|paragraph-measure"; caffeinate -i /usr/bin/time -l node scripts/verify/paragraph-measure.mjs --sheet 2>&1 | tail -20`
Expected: 문서마다 한 줄, 끝에 `일치 NN.N% → verification-out/stage5d/paragraph-measure-….md`. 0 건이면 실패로 끝난다.

이 측정은 **지우기 계획과 후보**만 잰다 — 다시 흘리기가 실제로 받아지는 비율(도장 확인·`unpaintable`·`overprint`·`clipped`·`collides`)은 과제 9 의 받아짐 측정이 잰다(D39). 한 번 확인해 보고에 적는다: `pdftotext` 기본 배치가 줄 끝 하이픈을 잇는지(표본 한 쪽을 `-raw` 와 견준다 — 스크래치에서 명령으로). 빠진 문서가 0 이 아니면 보고 머리에 드러난다(GC17).

- [ ] **Step 10: 표본 쪽의 도장 확인을 덧붙인다**

측정 보고의 `rows` 에서 `refusal === null` 인 후보 다섯(서로 다른 문서)을 골라, 과제 1 의 `paragraph-stamp-probe.test.ts` 와 같은 절차(둘째 줄 지우기 + 마지막 줄 블록 ET 뒤에 그 줄 글 다시 찍기 → `readGlyphs` 로 색인·원점·상태 확인)를 스크래치 스크립트로 돌리고 결과(문서·쪽·통과 여부·실패면 어긋난 항목)를 **과제 보고와 `paragraph-measure-….md` 끝의 「도장 확인」 절**에 적는다. 스크래치 스크립트는 커밋하지 않는다. 다섯 가운데 실패가 있으면 조정자에게 알린다(D4 의 거절 길이 그 문서를 막는지, 길 자체가 서지 않는지 조정자가 판정).

- [ ] **Step 11: 커밋한다**

Run: `npm test 2>&1 | tail -6 && npm run typecheck`

```bash
git add scripts/verify/paragraph-measure.mjs scripts/verify/paragraph-measure-child.mjs scripts/verify/paragraph-match.mjs scripts/verify/paragraph-match.test.mjs scripts/verify/paragraph-sheet.mjs scripts/verify/poppler.mjs
git commit -m "문단 후보 선행 측정 스크립트와 사람 확인 장 — 5단계 D 과제 2"
```

보고에 적는다: 일치율·양쪽 맞춤 비율·지우기 거절 비율·잇기 근거 비율·도장 확인 다섯의 결과. **조정자가 `PARAGRAPH_AUTO_SUGGEST` 와 D16 을 판정한다.**

---

### Task 3: core — 잇기 규칙·입력 정리·편집 값·공용 타입

**Files:**
- Create: `src/core/paragraph-join.ts`, `src/core/paragraph-edits.ts`, `src/core/paragraph-info.ts`
- Test: `src/core/paragraph-join.test.ts`, `src/core/paragraph-edits.test.ts`

**먼저 읽는다:** `src/core/line-edits.ts`(전체 — 이 파일의 꼴을 따른다), `src/core/text-input.ts`, `src/core/text-wrap.ts:40-52`(`isCjk`), `src/core/own-keys.ts`(`hasExactKeys`), `src/core/own-record.ts`(`setOwn`), `src/core/glyph-font-key.ts`(`LineFontChoice`·`isLineFontChoice`).

**Interfaces:**
- Consumes: `isCjk`, `stripControls`, `hasExactKeys`, `setOwn`, `LineFontChoice`, `DocState`·`PageId`(타입만 — `doc-state.ts` 의 필드는 과제 4 가 더한다. 이 과제의 연산은 `state.paragraphEdits` 를 읽으므로 **과제 4 와 한 커밋으로 묶지 않되, 과제 4 전까지는 시험이 `{ ...createDocState(src), paragraphEdits: {} } as DocState` 로 상태를 짓는다**).
- Produces:

```ts
// paragraph-join.ts
export function joinLines(texts: readonly string[]): string;
export function cleanParagraphText(raw: string): { readonly text: string; readonly clipped: boolean };
// paragraph-edits.ts
export interface ParagraphVerdict { readonly lines: number; readonly grown: number; readonly overlap: boolean; readonly added?: number; readonly fontName?: string }
export interface ParagraphEdit { readonly lines: readonly number[]; readonly prints: readonly string[]; readonly text: string; readonly verdict: ParagraphVerdict; readonly font?: LineFontChoice }
export interface ParagraphInputShape { readonly lines: readonly number[]; readonly prints: readonly string[]; readonly text: string; readonly font?: LineFontChoice }
export const toParagraphInput: (e: Pick<ParagraphEdit, "lines" | "prints" | "text" | "font">) => ParagraphInputShape;
export function paragraphEditsOn(state: DocState, page: PageId): readonly ParagraphEdit[];
export function hasParagraphEdits(state: DocState): boolean;
export function paragraphLines(edits: readonly ParagraphEdit[]): ReadonlySet<number>;
export function sameParagraphVerdict(a: ParagraphVerdict, b: ParagraphVerdict): boolean;
export function sameParagraphEdit(a: ParagraphEdit, b: ParagraphEdit): boolean;
// paragraph-edit-shape.ts(개정 1 I4·I9 — 꼴 검사는 따로. 엔진과 문단 조각만 가져온다)
export function isParagraphEdit(v: unknown): v is ParagraphEdit;
export function isParagraphEditList(v: unknown): v is readonly ParagraphEdit[];
// paragraph-edits.ts(이어서)
export function putParagraphEdit(state: DocState, page: PageId, edit: ParagraphEdit): DocState;   // 겹치는 문단 편집·그 줄들의 줄 편집을 함께 없앤다(D10)
export function dropParagraphEdit(state: DocState, page: PageId, first: number): DocState;          // lines[0] === first 인 편집. 없으면 같은 객체
export function paragraphEditsKept(state: DocState, pred: (page: PageId) => boolean): DocState["paragraphEdits"];
export function paragraphEditSerial(edit: ParagraphEdit): string;
export function paragraphEditsKey(edits: readonly ParagraphEdit[]): string;                          // "" 또는 "p3.p7"
export function paragraphCounts(state: DocState): { readonly total: number; readonly fallback: number; readonly overlap: number };
// paragraph-info.ts
export type ParagraphRefusal =
  | "print-mismatch" | "blocked" | "justified" | "mixed" | "unnamed-font" | "too-long" | "shape" | "no-anchor" | "unpaintable"
  | "erase-refused" | "grows" | "page-end" | "collides" | "overprint" | "clipped" | "empty" | "in-other-paragraph" | "taken" | "conflict" | "verify" | "glyph-missing" | "font-lacks" | "glyph-type3" | "image-overlap"
  | "stale" | "formatted";
/** 까닭의 값 목록(개정 2 F14): 워커 경계의 응답 검사와 문구 시험이 손으로 쓴 목록 대신 이것을 쓴다. 타입에 까닭을 더하고 여기를 빠뜨리면 아래 줄이 타입 오류다 */
export const PARAGRAPH_REFUSALS = Object.freeze([
  "print-mismatch", "blocked", "justified", "mixed", "unnamed-font", "too-long", "shape", "no-anchor", "unpaintable",
  "erase-refused", "grows", "page-end", "collides", "overprint", "clipped", "empty", "in-other-paragraph", "taken", "conflict", "verify", "glyph-missing", "font-lacks", "glyph-type3", "image-overlap",
  "stale", "formatted",
] as const) satisfies readonly ParagraphRefusal[];
type MissingRefusal = Exclude<ParagraphRefusal, (typeof PARAGRAPH_REFUSALS)[number]>;
/** 빠진 까닭이 있으면 never 가 아니라서 이 대입이 타입 오류가 된다 */
export const PARAGRAPH_REFUSALS_COMPLETE: [MissingRefusal] extends [never] ? true : never = true;
export const isParagraphRefusal = (v: unknown): v is ParagraphRefusal => typeof v === "string" && (PARAGRAPH_REFUSALS as readonly string[]).includes(v);
export type Box4 = readonly [number, number, number, number];
export interface ParagraphFlowLine { readonly text: string; readonly box: Box4 }
export interface ParagraphCandidate { readonly chain: readonly number[]; readonly refusal: ParagraphRefusal | null; readonly block?: LineBlock }
export type ParagraphJudgement =
  | { readonly ok: true; readonly verdict: ParagraphVerdict; readonly unchanged: boolean; readonly flow: readonly ParagraphFlowLine[]; readonly overlaps: readonly Box4[]; readonly box: Box4; readonly addedSlots?: readonly GlyphNeed[] }
  | { readonly ok: false; readonly reason: ParagraphRefusal; readonly line?: number; readonly lineReason?: LineRefusal; readonly block?: LineBlock; readonly char?: string; readonly needs?: readonly GlyphNeed[] };
export interface ParagraphInfo { readonly lines: readonly number[]; readonly box: Box4; readonly flow: readonly ParagraphFlowLine[]; readonly verdict: ParagraphVerdict }
```

- [ ] **Step 1: 잇기·정리의 실패하는 시험을 쓴다**

```ts
// src/core/paragraph-join.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PARAGRAPH_CHARS } from "./paragraph-limits.ts";
import { cleanParagraphText, joinLines } from "./paragraph-join.ts";

test("joinLines(D16): CJK 끼리는 붙이고, 하이픈 + 라틴 소문자는 하이픈을 빼고 붙이고, 그 밖은 공백 하나", () => {
  assert.equal(joinLines(["문단을 다시 나", "눈다"]), "문단을 다시 나눈다");
  assert.equal(joinLines(["a re-", "flow of text"]), "a reflow of text");
  assert.equal(joinLines(["first line", "second line"]), "first line second line");
  assert.equal(joinLines(["끝 A", "가나"]), "끝 A 가나"); // 한쪽만 CJK 면 공백
  assert.equal(joinLines(["well-", "Known"]), "well- Known"); // 대문자 앞 하이픈은 둔다
  assert.equal(joinLines(["가나。", "다라"]), "가나。 다라"); // 문장 부호는 CJK 범위가 아니다 — 공백(사용자가 고친다)
});

test("joinLines: 빈 줄은 건너뛰고 줄 앞뒤 공백을 걷는다", () => {
  assert.equal(joinLines([" a ", "", "b"]), "a b");
  assert.equal(joinLines([]), "");
});

test("cleanParagraphText(D21): 줄바꿈·탭 → 공백, 제어 문자 제거, 공백 연속 접기, 앞뒤 공백 제거, 상한", () => {
  assert.deepEqual(cleanParagraphText("  a\r\nb\t\tc\u0007  d "), { text: "a b c d", clipped: false });
  const long = cleanParagraphText("가".repeat(MAX_PARAGRAPH_CHARS + 5));
  assert.equal(long.clipped, true);
  assert.equal(long.text.length, MAX_PARAGRAPH_CHARS);
});

test("cleanParagraphText: 이미 정리된 글은 그대로(멱등)", () => {
  const once = cleanParagraphText("a  b\nc").text;
  assert.equal(cleanParagraphText(once).text, once);
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test src/core/paragraph-join.test.ts` / Expected: FAIL(모듈 없음)

- [ ] **Step 3: 구현한다**

```ts
// src/core/paragraph-join.ts
// 문단 잇기 규칙과 입력 정리(5단계 D — 스펙 8.2, 계획 D16·D21). 잇기 규칙은 측정(과제 2)으로 바뀔 수 있다 — 사용자는 입력란에서 고친다.
import { graphemeSegmenter } from "./graphemes.ts";
import { MAX_PARAGRAPH_CHARS } from "./paragraph-limits.ts";
import { stripControls } from "./text-input.ts";
import { isCjk } from "./text-wrap.ts";

const lastChar = (s: string): string => [...s].at(-1) ?? "";
const firstChar = (s: string): string => [...s][0] ?? "";

/** 앞 줄 a 와 뒷줄 b 사이에 넣을 것: "" (붙임) / " " / 하이픈을 빼고 붙이면 a 를 자른다 */
function joint(a: string, b: string): { readonly head: string; readonly gap: string } {
  if (isCjk(lastChar(a)) && isCjk(firstChar(b))) return { head: a, gap: "" };
  if (a.endsWith("-") && /^[a-z]/u.test(b)) return { head: a.slice(0, -1), gap: "" };
  return { head: a, gap: " " };
}

/** 줄 글들을 한 글로 잇는다(위 → 아래) */
export function joinLines(texts: readonly string[]): string {
  let out = "";
  for (const raw of texts) {
    const t = raw.trim();
    if (t === "") continue;
    if (out === "") { out = t; continue; }
    const j = joint(out, t);
    out = `${j.head}${j.gap}${t}`;
  }
  return out;
}

/** 문단 입력 거르기: 줄바꿈·탭 → 공백, 제어·방향 문자 빼기, 공백(U+0020) 연속을 하나로, 앞뒤 공백 빼기, MAX_PARAGRAPH_CHARS 에서 자름 */
export function cleanParagraphText(raw: string): { readonly text: string; readonly clipped: boolean } {
  const text = stripControls(raw).replace(/\n/g, " ").replace(/ {2,}/g, " ").trim();
  if (text.length <= MAX_PARAGRAPH_CHARS) return { text, clipped: false };
  let end = 0;
  for (const { index, segment } of graphemeSegmenter.segment(text)) {
    if (index + segment.length > MAX_PARAGRAPH_CHARS) break;
    end = index + segment.length;
  }
  return { text: text.slice(0, end).trimEnd(), clipped: true };
}
```

- [ ] **Step 4: 통과 확인** — Run: `node --test src/core/paragraph-join.test.ts` / Expected: PASS(4)

- [ ] **Step 5: 편집 값의 실패하는 시험을 쓴다**

```ts
// src/core/paragraph-edits.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createDocState, type DocState } from "./doc-state.ts";
import { ownedKey, type LineFontChoice } from "./glyph-font-key.ts";
import { lineEditsOn, putLineEdit } from "./line-edits.ts";
import { FONT_KEYS } from "./objects.ts";
import { isParagraphEdit, isParagraphEditList } from "./paragraph-edit-shape.ts";
import {
  dropParagraphEdit, paragraphCounts, paragraphEditsKey, paragraphEditsOn, paragraphLines, putParagraphEdit,
  sameParagraphEdit, toParagraphInput, type ParagraphEdit,
} from "./paragraph-edits.ts";

const P = "0123456789abcdef";
const state = (): DocState => createDocState({ id: "s", name: "a.pdf", byteLength: 1, pageCount: 2 });
const edit = (lines: number[], text = "가 나", over: Partial<ParagraphEdit> = {}): ParagraphEdit =>
  ({ lines, prints: lines.map(() => P), text, verdict: { lines: lines.length, grown: 0, overlap: false }, ...over });

test("isParagraphEdit: 줄 둘 이상·겹침 없음·지문 수 같음·정리된 글·판정 정규형", () => {
  assert.equal(isParagraphEdit(edit([3, 4])), true);
  assert.equal(isParagraphEdit(edit([3])), false);
  assert.equal(isParagraphEdit(edit([3, 3])), false);
  assert.equal(isParagraphEdit({ ...edit([3, 4]), prints: [P] }), false);
  assert.equal(isParagraphEdit(edit([3, 4], "가  나")), false); // 공백 연속 — cleanParagraphText 와 다르다
  assert.equal(isParagraphEdit(edit([3, 4], "")), false);
  assert.equal(isParagraphEdit({ ...edit([3, 4]), extra: 1 }), false);
  assert.equal(isParagraphEdit(edit([3, 4], "가", { verdict: { lines: 0, grown: 0, overlap: false } })), false);
  assert.equal(isParagraphEdit(edit([3, 4], "가", { verdict: { lines: 2, grown: 0, overlap: false, added: 1 } })), false); // added 와 fontName 은 함께
});

test("isParagraphEdit: 글꼴 선택 ⇔ 새 글자(added·fontName)", () => {
  const font: LineFontChoice = { key: ownedKey(FONT_KEYS[0]!), tag: "fallback", name: "Noto Sans KR" };
  assert.equal(isParagraphEdit(edit([1, 2], "가", { font, verdict: { lines: 1, grown: 0, overlap: false, added: 1, fontName: "Noto Sans KR" } })), true);
  assert.equal(isParagraphEdit(edit([1, 2], "가", { font })), false);
});

test("putParagraphEdit: 첫 줄 오름차순, 겹치는 문단 편집을 갈고, 그 줄들의 줄 편집을 함께 없앤다(D10)", () => {
  let s = putLineEdit(state(), "s:0", { line: 4, print: P, text: "x", verdict: { tags: [], erased: 0, overflow: false } });
  s = putLineEdit(s, "s:0", { line: 9, print: P, text: "y", verdict: { tags: [], erased: 0, overflow: false } });
  s = putParagraphEdit(s, "s:0", edit([6, 7]));
  s = putParagraphEdit(s, "s:0", edit([3, 4, 5]));
  assert.deepEqual(paragraphEditsOn(s, "s:0").map((e) => e.lines[0]), [3, 6]);
  assert.deepEqual(lineEditsOn(s, "s:0").map((e) => e.line), [9]); // 4 는 접혀 사라졌다
  s = putParagraphEdit(s, "s:0", edit([5, 6])); // 두 문단에 걸친다 — 둘 다 갈린다
  assert.deepEqual(paragraphEditsOn(s, "s:0").map((e) => e.lines), [[5, 6]]);
  assert.deepEqual([...paragraphLines(paragraphEditsOn(s, "s:0"))], [5, 6]);
});

test("dropParagraphEdit: 없으면 같은 객체, 마지막을 빼면 쪽 키가 사라진다", () => {
  const s = putParagraphEdit(state(), "s:0", edit([3, 4]));
  assert.equal(dropParagraphEdit(s, "s:0", 9), s);
  assert.deepEqual(dropParagraphEdit(s, "s:0", 3).paragraphEdits, {});
});

test("열쇠·같음·입력 꼴·셈", () => {
  const a = edit([3, 4]), b = edit([3, 4]);
  assert.equal(sameParagraphEdit(a, b), true);
  assert.match(paragraphEditsKey([a, b]), /^p[0-9a-z]+\.p[0-9a-z]+$/);
  assert.equal(paragraphEditsKey([]), "");
  assert.equal(paragraphEditsKey([a]), paragraphEditsKey([a])); // 같은 객체 = 같은 열쇠
  assert.deepEqual(Object.keys(toParagraphInput(a)), ["lines", "prints", "text"]); // font 가 없으면 키도 없다
  assert.equal(isParagraphEditList([edit([6, 7]), edit([3, 4])]), false); // 첫 줄 오름차순이 아니다
  assert.equal(isParagraphEditList([edit([3, 4]), edit([4, 5])]), false); // 줄이 겹친다
  let s = putParagraphEdit(state(), "s:0", edit([3, 4], "가", { verdict: { lines: 3, grown: 1, overlap: true } }));
  s = putParagraphEdit(s, "s:1", edit([1, 2]));
  assert.deepEqual(paragraphCounts(s), { total: 2, fallback: 0, overlap: 1 });
});
```

- [ ] **Step 6: 실패 확인** — Run: `node --test src/core/paragraph-edits.test.ts` / Expected: FAIL(모듈 없음)

- [ ] **Step 7: 공용 타입 파일을 쓴다**

`src/core/paragraph-info.ts` 는 위 Interfaces 의 `paragraph-info.ts` 블록을 그대로 담는다(머리 주석 한 줄 + `import type { GlyphNeed, LineBlock, LineRefusal } from "./line-info.ts";` + `import type { ParagraphVerdict } from "./paragraph-edits.ts";`). 까닭마다 한 줄 주석을 단다: `erase-refused` = 바뀐 원본 줄을 4단계가 지우지 못함(`line`·`lineReason`), `grows` = 원래 줄 수를 넘음(D8), `taken` = 줄이 다른 줄 편집·문단 편집에 듦, `stale`·`formatted` = 화면 전용(엔진은 내지 않는다).

- [ ] **Step 8: 편집 값을 구현한다**

```ts
// src/core/paragraph-edits.ts
// 문단 편집(5단계 D — 스펙 8.2, 계획 D9·D10): 쪽별 문단 편집 목록. 편집 하나는 "원본 줄 묶음(lines·prints, 위 → 아래) → 지금 문단 글(text)"의 상태다.
// 불변식: paragraphEdits 의 키는 order 에 있는 원본 쪽이고, 목록은 비어 있지 않으며 첫 줄(lines[0]) 오름차순, 한 줄은 한 문단 편집에만 들고
// 같은 쪽의 줄 편집(lineEdits)에도 들지 않는다 — putParagraphEdit 가 겹치는 문단 편집과 그 줄들의 줄 편집을 함께 없앤다(접어 넣기, 이력 한 칸).
// 꼴 검사(isParagraphEdit·isParagraphEditList)는 paragraph-edit-shape.ts 에 있다(개정 1 I4·I9 — 첫 화면에 들지 않게, 파일 120줄 안).
// 엔진 쪽 불변식은 줄 편집과 같다(line-edits.ts 머리 주석): 한 쪽의 줄·문단 편집은 함께 계산하면 모두 받아진다.
import type { DocState, PageId } from "./doc-state.ts";
import type { LineFontChoice } from "./glyph-font-key.ts";
import { lineEditablePage, lineEditsOn } from "./line-edits.ts";
import { setOwn } from "./own-record.ts";
import { PARAGRAPH_MIN_LINES } from "./paragraph-limits.ts";

/** 엔진이 준 판정(파생값). lines = 다시 나눈 줄 수, grown = 원래 줄 수를 넘은 줄 수, overlap = 늘어난 줄이 문단 밖 내용과 겹침을 알고 적용 */
export interface ParagraphVerdict { readonly lines: number; readonly grown: number; readonly overlap: boolean; readonly added?: number; readonly fontName?: string }
export interface ParagraphEdit {
  readonly lines: readonly number[]; readonly prints: readonly string[]; readonly text: string; readonly verdict: ParagraphVerdict;
  /** 새 글자를 넣을 글꼴 선택 — 새 글자를 실제로 넣는 편집에만(있으면 verdict.added > 0 이고 verdict.fontName === font.name) */
  readonly font?: LineFontChoice;
}
export interface ParagraphInputShape { readonly lines: readonly number[]; readonly prints: readonly string[]; readonly text: string; readonly font?: LineFontChoice }

export const toParagraphInput = (e: Pick<ParagraphEdit, "lines" | "prints" | "text" | "font">): ParagraphInputShape =>
  ({ lines: e.lines, prints: e.prints, text: e.text, ...(e.font !== undefined ? { font: e.font } : {}) });

const NONE: readonly ParagraphEdit[] = Object.freeze([]);
export function paragraphEditsOn(state: DocState, page: PageId): readonly ParagraphEdit[] {
  return Object.hasOwn(state.paragraphEdits, page) ? (state.paragraphEdits[page] ?? NONE) : NONE;
}
export const hasParagraphEdits = (state: DocState): boolean => Object.keys(state.paragraphEdits).length > 0;
export const paragraphLines = (edits: readonly ParagraphEdit[]): ReadonlySet<number> => new Set(edits.flatMap((e) => e.lines));

const sameList = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const sameFont = (a: LineFontChoice | undefined, b: LineFontChoice | undefined): boolean =>
  a === undefined || b === undefined ? a === b : a.key === b.key && a.tag === b.tag && a.name === b.name;
export const sameParagraphVerdict = (a: ParagraphVerdict, b: ParagraphVerdict): boolean =>
  a.lines === b.lines && a.grown === b.grown && a.overlap === b.overlap && a.added === b.added && a.fontName === b.fontName;
export const sameParagraphEdit = (a: ParagraphEdit, b: ParagraphEdit): boolean =>
  sameList(a.lines, b.lines) && sameList(a.prints, b.prints) && a.text === b.text && sameParagraphVerdict(a.verdict, b.verdict) && sameFont(a.font, b.font);

function withPage<T>(table: Readonly<Record<PageId, readonly T[]>>, page: PageId, list: readonly T[]): Record<PageId, readonly T[]> {
  const out: Record<PageId, readonly T[]> = {};
  for (const id of Object.keys(table)) if (id !== page) setOwn(out, id, table[id]!);
  if (list.length > 0) setOwn(out, page, list);
  return out;
}

export function putParagraphEdit(state: DocState, page: PageId, edit: ParagraphEdit): DocState {
  if (lineEditablePage(state, page) === null) throw new RangeError(`글을 고칠 수 없는 쪽입니다: ${page}`);
  if (edit.lines.length < PARAGRAPH_MIN_LINES) throw new RangeError("문단 편집의 꼴이 맞지 않습니다"); // 온전한 꼴 검사는 paragraph-edit-shape.ts — 넣는 쪽(흐름·엔진)이 한다
  const taken = new Set(edit.lines);
  const rest = paragraphEditsOn(state, page).filter((e) => !e.lines.some((n) => taken.has(n)));
  const next = [...rest, edit].sort((a, b) => a.lines[0]! - b.lines[0]!);
  const lines = lineEditsOn(state, page), kept = lines.filter((e) => !taken.has(e.line));
  return { ...state, paragraphEdits: withPage(state.paragraphEdits, page, next), ...(kept.length === lines.length ? {} : { lineEdits: withPage(state.lineEdits, page, kept) }) };
}

export function dropParagraphEdit(state: DocState, page: PageId, first: number): DocState {
  const now = paragraphEditsOn(state, page);
  if (!now.some((e) => e.lines[0] === first)) return state;
  return { ...state, paragraphEdits: withPage(state.paragraphEdits, page, now.filter((e) => e.lines[0] !== first)) };
}

export function paragraphEditsKept(state: DocState, pred: (page: PageId) => boolean): DocState["paragraphEdits"] {
  const pages = Object.keys(state.paragraphEdits);
  if (pages.every(pred)) return state.paragraphEdits;
  const out: Record<PageId, readonly ParagraphEdit[]> = {};
  for (const page of pages) if (pred(page)) setOwn(out, page, state.paragraphEdits[page]!);
  return out;
}

const serials = new WeakMap<ParagraphEdit, string>();
let lastSerial = 0;
export function paragraphEditSerial(edit: ParagraphEdit): string {
  let s = serials.get(edit);
  if (s === undefined) { lastSerial += 1; s = lastSerial.toString(36); serials.set(edit, s); }
  return s;
}
/** "" 또는 "p<일련번호>" 를 "." 로 이은 것 — 내용 판의 글 구간에 줄 편집 일련번호와 섞인다(계획 D12: 접두 p 가 두 번호 공간을 가른다) */
export const paragraphEditsKey = (edits: readonly ParagraphEdit[]): string => edits.map((e) => `p${paragraphEditSerial(e)}`).join(".");

/** 상태 전체의 셈(내려받기 요약·속성 패널 — D24): 문단 수, 대체 글꼴로 찍은 문단, 겹침을 알고 적용한 문단 */
export function paragraphCounts(state: DocState): { readonly total: number; readonly fallback: number; readonly overlap: number } {
  let total = 0, fallback = 0, overlap = 0;
  for (const page of Object.keys(state.paragraphEdits)) {
    for (const e of paragraphEditsOn(state, page)) { total++; if (e.font?.tag === "fallback") fallback++; if (e.verdict.overlap) overlap++; }
  }
  return { total, fallback, overlap };
}
```

```ts
// src/core/paragraph-edit-shape.ts
// 문단 편집 값의 꼴 검사(5단계 D — 계획 D9, 개정 1 I4·I9). 엔진(요청·저장 검사)과 문단 조각의 흐름(커밋 앞)이 쓴다 — 첫 화면 번들에는 들지 않는다
// (리듀서·putParagraphEdit 은 줄 수만 본다). 글은 cleanParagraphText 를 거친 꼴이어야 하고 비어 있지 않다.
import { isLineFontChoice } from "./glyph-font-key.ts";
import { hasExactKeys } from "./own-keys.ts";
import type { ParagraphEdit, ParagraphVerdict } from "./paragraph-edits.ts";
import { cleanParagraphText } from "./paragraph-join.ts";
import { PARAGRAPH_MAX_LINES, PARAGRAPH_MIN_LINES } from "./paragraph-limits.ts";

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const PRINT = /^[0-9a-f]{16}$/;
const dense = (v: unknown): v is unknown[] => Array.isArray(v) && v.every((_, i) => Object.hasOwn(v, i));

function isVerdict(v: unknown): v is ParagraphVerdict {
  if (!hasExactKeys(v, ["lines", "grown", "overlap"], ["added", "fontName"])) return false;
  if (!isCount(v["lines"]) || v["lines"] < 1 || !isCount(v["grown"]) || v["grown"] >= v["lines"] || typeof v["overlap"] !== "boolean") return false;
  if (v["overlap"] && v["grown"] === 0) return false; // 겹침은 늘어난 줄만
  if (Object.hasOwn(v, "added") !== Object.hasOwn(v, "fontName")) return false;
  return !Object.hasOwn(v, "added") || (isCount(v["added"]) && v["added"] > 0 && typeof v["fontName"] === "string" && v["fontName"] !== "");
}

export function isParagraphEdit(v: unknown): v is ParagraphEdit {
  if (!hasExactKeys(v, ["lines", "prints", "text", "verdict"], ["font"])) return false;
  const { lines, prints, text, verdict } = v;
  if (!dense(lines) || !dense(prints) || lines.length < PARAGRAPH_MIN_LINES || lines.length > PARAGRAPH_MAX_LINES || prints.length !== lines.length) return false;
  if (!lines.every(isCount) || new Set(lines).size !== lines.length || !prints.every((p) => typeof p === "string" && PRINT.test(p))) return false;
  if (typeof text !== "string" || text === "") return false;
  const clean = cleanParagraphText(text);
  if (clean.clipped || clean.text !== text || !isVerdict(verdict)) return false;
  const hasFont = Object.hasOwn(v, "font");
  if (hasFont !== Object.hasOwn(verdict, "added")) return false;
  return !hasFont || (isLineFontChoice(v["font"]) && verdict.fontName === v["font"].name);
}

/** 한 쪽의 목록 꼴: 원소마다 isParagraphEdit, 첫 줄 오름차순, 줄이 서로 겹치지 않는다 */
export function isParagraphEditList(v: unknown): v is readonly ParagraphEdit[] {
  if (!dense(v) || !v.every(isParagraphEdit)) return false;
  const all = v.flatMap((e) => e.lines);
  return new Set(all).size === all.length && v.every((e, i) => i === 0 || v[i - 1]!.lines[0]! < e.lines[0]!);
}
```

`paragraph-edits.ts` 는 87줄, `paragraph-edit-shape.ts` 는 39줄이다(개정 1 I9 — 처음부터 나눈다). `putParagraphEdit` 은 줄 수만 본다 — 온전한 꼴 검사는 넣는 쪽이 한다: 엔진(`pageEditTargets`·요청 검사)과 문단 조각의 흐름(커밋 앞 — 과제 12). 리듀서가 꼴 검사를 끌어오지 않아 첫 화면에 들지 않는다(D38). 까닭의 `line` 은 언제나 **원본 줄 번호**다(D37 — `paragraph-info.ts` 의 `ParagraphJudgement` 주석에 그렇게 적는다: "line = 원본 줄 번호. 문단 안 차례가 필요하면 화면이 `lines.indexOf(line)` 로 셈한다").

- [ ] **Step 9: 통과 확인** — Run: `node --test src/core/paragraph-edits.test.ts src/core/paragraph-join.test.ts` / Expected: PASS. `npm run typecheck` 는 `DocState` 에 `paragraphEdits` 가 없어 이 파일에서 실패한다 — **과제 4 의 Step 2(필드 더하기)까지 이어서 한 뒤 함께 통과시키고**, 커밋은 과제별로 나눈다(이 과제 커밋에는 `doc-state.ts` 의 필드 선언·`DOC_STATE_KEYS`·`createDocState` 세 줄과, 그 때문에 깨지는 상태 키 시험 다섯 — `core/doc-state.test.ts`·`core/edit-record.test.ts`·`core/object-record.test.ts`·`core/view-pages.test.ts`·`ui/sketchable.test.ts` — 의 키 목록, 손으로 상태를 짓는 시험 도우미의 `paragraphEdits: {}` 를 함께 넣는다. 의도한 변화다 — GC16 보고에 적는다).

커밋 앞에 `npm test 2>&1 | tail -6 && npm run typecheck` 가 실패 0 인지 확인한다(개정 1 I7 — 상태 키 시험 다섯과 시험 도우미가 이 커밋에 들어 과제 3 의 커밋이 깨진 채 남지 않는다).

- [ ] **Step 10: 커밋한다**

```bash
git add src/core/paragraph-join.ts src/core/paragraph-join.test.ts src/core/paragraph-edits.ts src/core/paragraph-edit-shape.ts src/core/paragraph-edits.test.ts src/core/paragraph-info.ts src/core/doc-state.ts
git add src/core/doc-state.test.ts src/core/edit-record.test.ts src/core/object-record.test.ts src/core/view-pages.test.ts src/ui/sketchable.test.ts
git add <paragraphEdits: {} 를 더한 시험 도우미 파일들 — git status 로 확인한 이름>
git commit -m "문단 잇기 규칙·입력 정리·편집 값 — 5단계 D 과제 3"
```

---

### Task 4: 상태 필드 — 「편집 값에 필드를 더할 때 고칠 곳」

**Files:**
- Modify: `src/core/doc-state.ts`(필드 주석·`isPristine`), `src/core/page-ops.ts:113-134`·`:194-215`, `src/core/content-key.ts:68-80`, `src/app/line-info-store.ts:73-78`, `src/ui/sketchable.ts:31`, `src/engine/session.ts:200-206`
- Test: `src/core/content-key.test.ts`, `src/core/doc-state.test.ts`, `src/core/page-ops.test.ts`, `src/app/line-info-store.test.ts`, `src/engine/session.test.ts`(겉모양 검사 자리 — 파일 이름은 `grep -ln "MALFORMED_REQUEST_TEXT" src/engine/*.test.ts` 로 찾는다)

**먼저 읽는다:** `docs/stage5-notes.md` 「편집 값에 필드를 더할 때 고칠 곳」(A 절)·「B1 이 고친 곳」·C 의 `fieldValues` 문단, `docs/stage4-notes.md` 「편집 값에 필드를 더할 때 고칠 곳」, `src/core/redact-part.ts` 전체, `src/core/content-key.ts` 머리 주석.

**Interfaces:**
- Consumes: 과제 3 의 `paragraphEditsOn`·`paragraphEditsKey`·`paragraphEditsKept`·`isParagraphEditList`·`hasParagraphEdits`.
- Produces: `DocState.paragraphEdits: Readonly<Record<PageId, readonly ParagraphEdit[]>>`(늘 있는 필드 — 빈 표 `{}`), `contentKey` 의 글 구간에 `p…` 가 섞인 꼴, `lineVersion` 의 문단 꼬리 `#p…`.

- [ ] **Step 1: 실패하는 시험을 쓴다**

`src/core/content-key.test.ts` 에 더한다(파일의 기존 상태 짓기 도우미를 쓴다 — 없으면 `createDocState`):

```ts
test("문단 편집은 글 구간에 p<번호> 로 섞인다(5단계 D — D12)", () => {
  const base = createDocState({ id: "s", name: "a.pdf", byteLength: 1, pageCount: 1 });
  const P = "0123456789abcdef";
  const para = { lines: [3, 4], prints: [P, P], text: "가 나", verdict: { lines: 2, grown: 0, overlap: false } };
  const only = putParagraphEdit(base, "s:0", para);
  assert.match(contentKey(only, "s:0"), /^_p[0-9a-z]+$/);
  assert.equal(redactPartOf(contentKey(only, "s:0")), ""); // 문단만 있는 쪽은 가린 쪽이 아니다
  assert.equal(objectPartOf(contentKey(only, "s:0")), "");
  const both = putLineEdit(only, "s:0", { line: 9, print: P, text: "x", verdict: { tags: [], erased: 0, overflow: false } });
  assert.match(contentKey(both, "s:0"), /^_[0-9a-z]+\.p[0-9a-z]+$/);
  assert.equal(contentKey(only, "s:0").split("_").length, 2); // 구간 수는 늘지 않는다
});

test("문단 편집이 없으면 판이 예전 그대로다(GC16)", () => {
  const base = createDocState({ id: "s", name: "a.pdf", byteLength: 1, pageCount: 1 });
  assert.equal(contentKey(base, "s:0"), "");
});
```

`src/core/doc-state.test.ts` 에:

```ts
test("문단 편집이 있으면 원본 그대로가 아니다, 표가 빠진 상태도 아니다", () => {
  const base = createDocState({ id: "s", name: "a.pdf", byteLength: 1, pageCount: 1 });
  assert.equal(isPristine(base), true);
  const P = "0123456789abcdef";
  assert.equal(isPristine(putParagraphEdit(base, "s:0", { lines: [0, 1], prints: [P, P], text: "가", verdict: { lines: 1, grown: 0, overlap: false } })), false);
  const { paragraphEdits: _gone, ...rest } = base;
  assert.equal(isPristine(rest as DocState), false);
});
```

`src/core/page-ops.test.ts` 에: 두 쪽 문서의 둘째 쪽에 문단 편집을 넣고 `deletePages(state, ["s:1"])`·`subsetState(state, ["s:0"])` 뒤 `paragraphEdits` 가 `{}` 인지, 첫 쪽만 남기는 연산에서 첫 쪽의 편집은 같은 객체로 남는지 단언한다(그 파일의 `lineEdits` 시험을 본떠 같은 꼴로 쓴다 — 시험 이름 "쪽을 지우거나 추리면 그 쪽의 문단 편집도 빠진다").

`src/app/line-info-store.test.ts` 에:

```ts
test("lineVersion: 문단 편집이 있으면 #p 꼬리가 붙고, 없으면 예전 그대로", () => {
  const base = createDocState({ id: "s", name: "a.pdf", byteLength: 1, pageCount: 1 });
  assert.equal(lineVersion(base, "s:0"), "0#");
  const P = "0123456789abcdef";
  const s = putParagraphEdit(base, "s:0", { lines: [0, 1], prints: [P, P], text: "가", verdict: { lines: 1, grown: 0, overlap: false } });
  assert.match(lineVersion(s, "s:0"), /^0##p[0-9a-z]+$/);
});
```

엔진 겉모양 검사 시험에(기존 `fieldValues` 가 빠진 요청의 시험 바로 옆, 같은 도우미로): `paragraphEdits` 가 없거나 목록 꼴이 틀린(`{ "s:0": [{ lines: [1] }] }`) `build` 요청이 `internal`·`MALFORMED_REQUEST_TEXT` 로 답하는지.

상태 키를 세는 시험 다섯은 과제 3 이 필드 선언과 함께 이미 고쳤다(다시 확인만 한다).

- [ ] **Step 2: 실패 확인** — Run: `npm test 2>&1 | tail -15` / Expected: 위 새 시험들 FAIL, 상태 키 시험은 고친 뒤 FAIL(필드 없음).

- [ ] **Step 3: 고친다**

`src/core/doc-state.ts` — 필드(과제 3 에서 선언만 넣었다)에 주석을 달고 `isPristine` 을 고친다:

```ts
  /**
   * 쪽마다 그 쪽의 문단 편집(5단계 D — 첫 줄 오름차순, 한 줄은 한 편집에만). 편집이 있는 쪽만 키가 있다.
   * 불변식: 키는 order 에 있는 원본 쪽이고, 같은 쪽의 lineEdits 와 줄이 겹치지 않는다. 연산은 paragraph-edits.ts
   */
  readonly paragraphEdits: Readonly<Record<PageId, readonly ParagraphEdit[]>>;
```

`isPristine` 의 "개체·글 편집·그림 편집이 하나도 없어야 한다" 줄에 `|| !isEmptyRecord(state.paragraphEdits)` 를 더한다(빠진 표 = `undefined` 도 `isEmptyRecord` 가 거짓이라 원본 그대로가 아니다).

`src/core/page-ops.ts` — `deletePages`(`:122-131`)와 `subsetState`(`:204-214`)의 새 상태에 `paragraphEdits: paragraphEditsKept(state, keep)` / `paragraphEditsKept(state, isKept)` 한 줄씩.

`src/core/content-key.ts:70` — 글 구간:

```ts
  const lineKey = lineEditsKey(lineEditsOn(state, page)), paraKey = paragraphEditsKey(paragraphEditsOn(state, page));
  const edits = lineKey !== "" && paraKey !== "" ? `${lineKey}.${paraKey}` : `${lineKey}${paraKey}`; // 5단계 D(D12): 문단 편집은 글 구간에 p<번호> 로
```

머리 주석 끝에 한 문단을 더한다: "문단 편집(5단계 D — D12): 글 구간에 줄 편집 일련번호 뒤로 `p<번호>` 를 잇는다. 구간 수는 그대로라 redact-part.ts 는 고치지 않는다(글 구간의 값은 아무도 풀어 읽지 않는다)."

`src/app/line-info-store.ts:77` — 반환식 끝에 `${paraKey === "" ? "" : `#p${paraKey}`}`(여기서 `paraKey = paragraphEditsKey(paragraphEditsOn(state, page))` — 열쇠가 이미 `p` 로 시작하므로 `#${paraKey}` 로 적어 `#p3.p7` 꼴이 되게 한다). 함수 주석에 한 줄 더한다.

`src/ui/sketchable.ts:31` — 조건에 `|| paragraphEditsOn(state, page).length > 0` 를 더한다(문단 편집이 있는 쪽은 덧그리기로 판을 건너뛰지 않는다 — 줄 편집과 같은 까닭). `ui/sketchable.test.ts` 에 그 한 경우를 더한다.

`src/engine/session.ts:205` — `checkTarget` 의 조건에 `|| !paragraphEditsOk(state["paragraphEdits"])`, 그 위에:

```ts
/** 문단 편집 표의 겉모양(5단계 D): 객체이고 값마다 꼴이 맞는 목록 */
function paragraphEditsOk(v: unknown): boolean {
  return isRecord(v) && !Array.isArray(v) && Object.values(v).every(isParagraphEditList);
}
```

`previewState`·`history`·리듀서의 스냅숏은 `...state` 라 따라간다 — `src/core/preview-state.test.ts` 에 "한 쪽짜리 미리보기 상태가 그 쪽의 문단 편집을 지닌다" 시험 하나로 고정한다(그 파일의 `lineEdits` 시험을 본뜬다). 자산 세기(`asset-usage.ts`)·`wire-app.ts`·`App.tsx` 는 이 필드가 닿지 않아 고치지 않는다(보고에 적는다).

- [ ] **Step 4: 통과 확인** — Run: `npm test 2>&1 | tail -8 && npm run typecheck` / Expected: 실패 0. 깨지기 쉬운 시험(GC16)이 깨졌으면 원인을 적는다 — 상태 키 수의 변화는 과제 3 의 커밋에 이미 들어 있다(개정 1 I7) — 이 과제에서 깨지는 앞 단계 시험은 없어야 한다.

- [ ] **Step 5: 커밋한다**

```bash
git add src/core/doc-state.ts src/core/page-ops.ts src/core/content-key.ts src/app/line-info-store.ts src/ui/sketchable.ts src/engine/session.ts src/core/content-key.test.ts src/core/doc-state.test.ts src/core/page-ops.test.ts src/core/preview-state.test.ts src/app/line-info-store.test.ts src/ui/sketchable.test.ts
git add <엔진 겉모양 검사 시험 파일>
git commit -m "상태에 문단 편집 필드를 더한다 — 5단계 D 과제 4"
```

보고 한 줄: "`paragraphEdits` 는 세션 메모리의 상태라 저장된 데이터가 없어 마이그레이션 없음."

---

### Task 5: 엔진 — 글자 코드·폭 재기·다시 줄 나눔

**Files:**
- Create: `src/engine/paragraph-flow.ts`
- Test: `src/engine/paragraph-flow.test.ts`

**먼저 읽는다:** `src/engine/line-encode.ts`(전체 — `encodeChar`·`Encoded`·`ThirdStep`), `src/engine/line-glyph-step.ts`(`useStep`), `src/engine/line-limits.ts`(`WORD_GAP_EM`·`DEFAULT_GAP_EM`), `src/core/text-wrap.ts`(`wrapText` — 줄 글은 끝 공백을 뺀 이어진 조각이다), 계획 근거의 탐침 2.

**Interfaces:**
- Consumes: `ParagraphShape`(과제 1), `encodeChar(char, base, lineGlyphs, set, third?)` → `{ ok: true; value: Encoded } | { ok: false; reason }`, `Encoded { font; fontName; unit: { code; bytes }; width; fresh? }`, `wrapText`.
- Produces:

```ts
export interface FlowChar { readonly char: string; readonly code: Encoded | "gap"; readonly adv: number }
export interface FlowLine { readonly text: string; readonly chars: readonly FlowChar[]; readonly width: number }
export type FlowResult =
  | { readonly ok: true; readonly lines: readonly FlowLine[]; readonly added: number }
  | { readonly ok: false; readonly reason: "glyph-missing" | "font-lacks" | "glyph-type3" | "unnamed-font" | "verify"; readonly char?: string };
/** 글자 하나의 전진폭(pt, 사용자 공간): (폭 + (Tc + 공백이면 Tw)·1000/Tf크기)·unitPt */
export function advanceOf(base: Glyph, e: Encoded): number;
/** 찍을 수 없는 공백의 띄움(pt) */
export function gapOf(base: Glyph): number;
export function flowParagraph(model: PageModel, shape: ParagraphShape, text: string, third?: ThirdStep): FlowResult;
```

- [ ] **Step 1: 실패하는 시험을 쓴다**

```ts
// src/engine/paragraph-flow.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { advanceOf, flowParagraph } from "./paragraph-flow.ts";
import { shapeOf } from "./paragraph-shape.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const doc = async (body: string) => modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET"; // 오른쪽 끝 142·136·118 — 양쪽 맞춤으로 보이지 않게
const shaped = async (body: string, lines: number[]) => { const m = await doc(body); const s = shapeOf(m, lines); assert.ok(s.ok); return { m, shape: s.shape }; };

test("flowParagraph: 문단 폭(42pt = 7 글자)으로 다시 나눈다 — 줄 글·폭·글자 코드", async () => {
  const { m, shape } = await shaped(PARA, [0, 1, 2]);
  const r = flowParagraph(m, shape, "AAA BBB CCC AA BBB");
  assert.ok(r.ok);
  assert.deepEqual(r.lines.map((l) => l.text), ["AAA BBB", "CCC AA", "BBB"]);
  assert.equal(r.lines[0]!.width, 42);
  assert.equal(r.lines[0]!.chars.length, 7);
  assert.equal(r.added, 0);
});

test("flowParagraph: 글이 줄면 줄 수가 줄고, 늘면 줄 수가 는다", async () => {
  const { m, shape } = await shaped(PARA, [0, 1, 2]);
  const short = flowParagraph(m, shape, "AAA BBB");
  const long = flowParagraph(m, shape, "AAA BBB CCC AAA BBB CCC AAA");
  assert.ok(short.ok && long.ok);
  assert.equal(short.lines.length, 1);
  assert.equal(long.lines.length, 4);
});

test("flowParagraph: 첫 줄 들여쓰기 — 첫 줄은 좁은 폭으로, 둘째 줄부터 본문 폭으로", async () => {
  // 첫 줄 왼쪽 112, 본문 100, 오른쪽 끝 142 → 첫 줄 폭 30(5 글자), 본문 폭 42
  const { m, shape } = await shaped("BT /F1 10 Tf 112 700 Td (AAA B) Tj -12 -12 Td (CCC AA) Tj 0 -12 Td (BBB) Tj ET", [0, 1, 2]);
  const r = flowParagraph(m, shape, "AAA BBB CCC AAA");
  assert.ok(r.ok);
  assert.deepEqual(r.lines.map((l) => l.text), ["AAA", "BBB CCC", "AAA"]);
});

test("flowParagraph: 조각에 없는 글자는 glyph-missing 과 그 글자", async () => {
  const { m, shape } = await shaped(PARA, [0, 1, 2]);
  assert.deepEqual(flowParagraph(m, shape, "AAA 가"), { ok: false, reason: "glyph-missing", char: "가" });
});

test("advanceOf: Tc·Tw·Tz·cm 을 넣은 전진폭이 읽은 값과 같다(탐침 2)", async () => {
  const m = await doc("q 2 0 0 2 10 10 cm BT /F1 5 Tf 1 Tc 3 Tw 80 Tz 45 345 Td (AB C) Tj 0 -6 Td (CA) Tj ET Q");
  const gs = m.read.glyphs;
  for (const g of gs.slice(0, 4)) {
    const e = { font: g.font, fontName: g.fontName!, unit: g.unit, width: g.font.width(g.unit)! };
    assert.ok(Math.abs(advanceOf(gs[0]!, e) - g.ax) < 1e-9, g.text ?? "");
  }
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test src/engine/paragraph-flow.test.ts` / Expected: FAIL(모듈 없음)

- [ ] **Step 3: 구현한다**

```ts
// src/engine/paragraph-flow.ts
// 문단 글 다시 흘리기(5단계 D — 스펙 8.2, 계획 D7): 글자마다 코드를 고르고(4단계 encodeChar — 본뜰 글자의 조각, 없으면 셋째 걸음의 새 글자 조각),
// 원본 글꼴의 폭과 Tc·Tw·Tz 로 전진폭을 재어, core 의 wrapText 로 문단 폭에 맞춰 왼쪽 맞춤으로 나눈다. 첫 줄은 첫 줄의 폭(들여쓰기)으로 따로 나눈다.
import { wrapText } from "../core/text-wrap.ts";
import type { PageModel } from "./line-apply.ts";
import { encodeChar, type Encoded, type ThirdStep } from "./line-encode.ts";
import type { Glyph } from "./line-glyphs.ts";
import { DEFAULT_GAP_EM, WORD_GAP_EM } from "./line-limits.ts";
import type { ParagraphShape } from "./paragraph-shape.ts";

export interface FlowChar { readonly char: string; readonly code: Encoded | "gap"; readonly adv: number }
export interface FlowLine { readonly text: string; readonly chars: readonly FlowChar[]; readonly width: number }
export type FlowResult =
  | { readonly ok: true; readonly lines: readonly FlowLine[]; readonly added: number }
  | { readonly ok: false; readonly reason: "glyph-missing" | "font-lacks" | "glyph-type3" | "unnamed-font" | "verify"; readonly char?: string };

export function advanceOf(base: Glyph, e: Encoded): number {
  const extra = base.state.tc + (e.font.isSpace(e.unit) ? base.state.tw : 0);
  return (e.width + (extra * 1000) / base.state.size) * base.unitPt;
}

/** 찍을 수 없는 공백의 띄움: 낱말 틈으로 다시 읽히도록 WORD_GAP_EM 보다 넉넉히(기본 DEFAULT_GAP_EM) */
export function gapOf(base: Glyph): number {
  return Math.max(DEFAULT_GAP_EM, WORD_GAP_EM + 0.02) * base.sizePt;
}

type Coded = { readonly ok: true; readonly table: ReadonlyMap<string, Encoded | "gap"> } | Extract<FlowResult, { ok: false }>;

/** 글의 서로 다른 글자마다 코드 하나. 공백만 "gap" 으로 물러난다(찍을 수 없는 공백 — 4단계의 자리 띄우기와 같다) */
function codes(model: PageModel, shape: ParagraphShape, text: string, third: ThirdStep | undefined): Coded {
  const lineGlyphs = shape.geoms.flatMap((g) => model.read.glyphs.slice(g.line.first, g.line.last + 1));
  const table = new Map<string, Encoded | "gap">();
  for (const char of new Set(text)) {
    const r = encodeChar(char, shape.base, lineGlyphs, model.deps.set, third);
    if (r.ok) table.set(char, r.value);
    else if (char === " ") table.set(char, "gap");
    else if (r.reason === "readback") return { ok: false, reason: "verify", char };
    else return { ok: false, reason: r.reason, char };
  }
  return { ok: true, table };
}

const BLANK_HEAD = /^[ \p{Default_Ignorable_Code_Point}]+/u;

export function flowParagraph(model: PageModel, shape: ParagraphShape, text: string, third?: ThirdStep): FlowResult {
  const coded = codes(model, shape, text, third);
  if (!coded.ok) return coded;
  const adv = (ch: string): number => { const c = coded.table.get(ch)!; return c === "gap" ? gapOf(shape.base) : advanceOf(shape.base, c); };
  const measure = (s: string): number => { let w = 0; for (const ch of s) w += adv(ch); return w; };
  const tol = 1e-6; // 원래 줄이 꼭 맞게 든 폭에서 부동소수 차로 넘치지 않게
  const first = wrapText(text, shape.right - shape.firstLeft + tol, measure)[0]!.text;
  const rest = text.slice(first.length).replace(BLANK_HEAD, "");
  const texts = [first, ...(rest === "" ? [] : wrapText(rest, shape.right - shape.left + tol, measure).map((l) => l.text))];
  const lines = texts.map((t): FlowLine => {
    const chars = [...t].map((ch): FlowChar => ({ char: ch, code: coded.table.get(ch)!, adv: adv(ch) }));
    return { text: t, chars, width: chars.reduce((w, c) => w + c.adv, 0) };
  });
  let added = 0;
  for (const l of lines) for (const c of l.chars) if (c.code !== "gap" && c.code.fresh !== undefined) added++;
  return { ok: true, lines, added };
}
```

`Encoded` 의 새 글자 표지 필드 이름(`fresh`)과 `encodeChar` 의 거절 까닭 목록은 `line-encode.ts` 를 열어 확인하고 설치본에 맞춘다(계획 작성 때 탐침으로 본 것: 통과 = `{ ok: true, value: { font, fontName, unit: { code, bytes }, width } }`, 실패 = `{ ok: false, reason: "glyph-missing" }`). 줄 폭(`width`)은 끝 Tc 를 포함한다 — 오른쪽 끝(`x + ax`)과 같은 기준이다.

- [ ] **Step 4: 통과 확인** — Run: `node --test src/engine/paragraph-flow.test.ts` / Expected: PASS(5)

- [ ] **Step 5: 커밋한다**

Run: `npm test 2>&1 | tail -6 && npm run typecheck`

```bash
git add src/engine/paragraph-flow.ts src/engine/paragraph-flow.test.ts
git commit -m "문단 글의 코드 고르기·폭 재기·다시 줄 나눔 — 5단계 D 과제 5"
```

---
### Task 6: 엔진 — 도장(새 줄 찍기)과 줄 엔진의 확인 넷

**Files:**
- Create: `src/engine/paragraph-stamp.ts`, `src/engine/paragraph-verify.ts`
- Modify(걸이만): `src/engine/line-plan.ts:28-45`(`LinePlan.stamp`)·`:190-208`(`planLineEdit`), `src/engine/line-plan.ts` 의 `EditInput`, `src/engine/line-shift.ts:6-13`, `src/engine/line-verify.ts:74`, `src/engine/line-apply.ts:52-69`(`commitPlans`), `src/engine/image-edit-overlap.ts:44`
- Test: `src/engine/paragraph-stamp.test.ts`

**먼저 읽는다:** 위 파일들의 해당 줄, `src/engine/line-verify-text.ts`, `src/engine/line-fill-color.ts:84-99`(`restoreFillOps`), `src/engine/content-ops.ts:15-20`(`fmt` 는 1e-4 로 깎는다 — 도장은 깎지 않는 `exact` 를 쓴다, D33), 과제 1 의 `paragraph-stamp-probe.test.ts`, 결정 D2·D4·D5·D6.

**Interfaces:**
- Consumes: `FlowLine`·`advanceOf`(과제 5), `Patch`(`line-patch.ts`), `restoreFillOps`, `exact`, `groupLines`.
- Produces:

```ts
// paragraph-stamp.ts
export interface StampGlyph { readonly text: string; readonly x: number; readonly y: number }
export interface StampLine { readonly text: string; readonly count: number }
export interface StampPlan { readonly patch: Patch; readonly at: number; readonly count: number; readonly lines: readonly StampLine[]; readonly glyphs: readonly StampGlyph[]; readonly state: GlyphState }
export interface StampRow { readonly x: number; readonly y: number; readonly line: FlowLine }
export function anchorOf(model: PageModel, last: Line): { readonly offset: number; readonly at: number } | null;
export function buildStamp(model: PageModel, base: Glyph, anchor: { readonly offset: number; readonly at: number }, rows: readonly StampRow[]):
  { readonly ok: true; readonly stamp: StampPlan } | { readonly ok: false; readonly reason: "unpaintable" | "no-anchor" };
// paragraph-verify.ts
export interface StampRange { readonly plan: LinePlan; readonly first: number }
export function stampsOf(plans: readonly LinePlan[]): LinePlan[];                                   // 도장이 든 계획, (자리, 줄 번호) 차례
export function stampRanges(lines: readonly Line[], plans: readonly LinePlan[]): StampRange[];     // 편집 뒤 색인의 첫 자리
export function stampClash(plans: readonly LinePlan[]): number | null;                             // 줄 패치와 부딪힌 도장의 줄
export function verifyStamps(before: PageModel, after: PageRead, plans: readonly LinePlan[]): number | null;
export function stampTextMiss(before: PageModel, after: PageRead, plans: readonly LinePlan[]): number | null;
// line-plan.ts
EditInput.stamp?: StampPlan   // 엔진 안에서만 싣는다(요청 꼴 검사 isEdit 는 이 키를 받지 않는다)
LinePlan.stamp?: StampPlan
```

- [ ] **Step 1: 실패하는 시험을 쓴다**

```ts
// src/engine/paragraph-stamp.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyLineEdits, relayoutLine, type PageModel } from "./line-apply.ts";
import { groupLines } from "./line-group.ts";
import type { EditInput } from "./line-plan.ts";
import { flowParagraph } from "./paragraph-flow.ts";
import { shapeOf } from "./paragraph-shape.ts";
import { anchorOf, buildStamp, type StampPlan } from "./paragraph-stamp.ts";
import { lineDoc, modelOf, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const doc = async (body: string) => modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET BT /F1 10 Tf 100 600 Td (ABC) Tj ET";

/** 줄 at(원본 줄 번호)의 자리에 글 text 한 줄을 찍는 도장 */
function stampAt(m: PageModel, lines: number[], at: number, text: string): StampPlan {
  const s = shapeOf(m, lines);
  assert.ok(s.ok);
  const f = flowParagraph(m, s.shape, text);
  assert.ok(f.ok && f.lines.length === 1);
  const g = s.shape.geoms.find((x) => x.line.n === at)!;
  const r = buildStamp(m, s.shape.base, anchorOf(m, s.shape.geoms.at(-1)!.line)!, [{ x: g.left, y: g.y, line: f.lines[0]! }]);
  assert.ok(r.ok);
  return r.stamp;
}
const erase = (m: PageModel, n: number): EditInput => ({ line: n, print: m.lines[n]!.print, text: "" });
const carry = (m: PageModel, n: number, stamp: StampPlan): EditInput => ({ line: n, print: m.lines[n]!.print, text: m.lines[n]!.text, stamp });

test("도장: 가운데 줄을 지우고 새 줄을 찍으면 받아지고, 다시 묶은 줄에 그 글이 있다", async () => {
  const m = await doc(PARA);
  const r = applyLineEdits(m, [erase(m, 1), carry(m, 2, stampAt(m, [0, 1, 2], 1, "CC BB"))], relayoutLine);
  assert.deepEqual(r.outcomes.map((o) => o.ok), [true, true]);
  assert.equal(r.after.glyphs.length, m.read.glyphs.length - 6 + 5); // "CCC AA" 6 글자를 지우고 "CC BB" 5 글자를 찍는다(이 폭표에는 공백 글자가 있다)
  const lines = groupLines(r.after, m.deps.rotate);
  assert.deepEqual(lines.map((l) => l.text).sort(), ["AAA BBB", "ABC", "BBB", "CC BB"].sort());
  assert.match(textOf(r.content), /ET q BT \/F1 10 Tf 0 Tc 0 Tw 100 Tz 0 Ts 0 Tr 0 g 1 0 0 1 100 688 Tm \[<43><43><20><42><42>\] TJ ET Q/);
});

test("도장: 마지막 줄이 그대로여도(계획이 도장뿐) 실린다, 뒤 블록 글자의 원점은 그대로", async () => {
  const m = await doc(PARA);
  const r = applyLineEdits(m, [erase(m, 0), carry(m, 2, stampAt(m, [0, 1, 2], 0, "BBB AAA"))], relayoutLine);
  assert.deepEqual(r.outcomes.map((o) => o.ok), [true, true]);
  const tail = r.after.glyphs.at(-1)!, was = m.read.glyphs.at(-1)!;
  assert.deepEqual([tail.text, tail.x, tail.y], [was.text, was.x, was.y]);
});

test("도장 확인: 기대 원점이 어긋난 도장은 그 줄을 verify 로 거절한다", async () => {
  const m = await doc(PARA);
  const good = stampAt(m, [0, 1, 2], 1, "CC BB");
  const bad: StampPlan = { ...good, glyphs: good.glyphs.map((g, i) => (i === 0 ? { ...g, x: g.x + 1 } : g)) };
  const r = applyLineEdits(m, [erase(m, 1), carry(m, 2, bad)], relayoutLine);
  assert.deepEqual(r.outcomes[1], { ok: false, reason: "verify" });
});

test("도장 확인: 줄 글 기대가 다르면(다시 묶은 줄이 다르면) 거절한다", async () => {
  const m = await doc(PARA);
  const good = stampAt(m, [0, 1, 2], 1, "CC BB");
  const r = applyLineEdits(m, [erase(m, 1), carry(m, 2, { ...good, lines: [{ text: "CC  BB", count: good.count }] })], relayoutLine);
  assert.equal(r.outcomes[1]!.ok, false);
});

test("도장: 같은 ET 자리의 두 도장은 실은 줄 번호 차례로 놓이고 둘 다 받아진다(D5)", async () => {
  // 한 BT 블록에 두 문단(간격이 달라 따로 묶인다)
  const m = await doc("BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj 0 -40 Td (BBB AAA) Tj 0 -12 Td (CC) Tj ET");
  const a = stampAt(m, [0, 1], 1, "AA"), b = stampAt(m, [2, 3], 3, "BB");
  assert.equal(a.at, b.at);
  const r = applyLineEdits(m, [{ ...erase(m, 1), stamp: a }, { ...erase(m, 3), stamp: b }], relayoutLine); // 두 문단 모두 마지막 줄을 지우며 도장을 싣는다
  assert.deepEqual(r.outcomes.map((o) => o.ok), [true, true]);
  assert.deepEqual(groupLines(r.after, m.deps.rotate).map((l) => l.text), ["AAA BBB", "BBB AAA", "AA", "BB"]);
});

test("도장: 채움이 아닌 렌더 모드(Tr 1)는 unpaintable(D6)", async () => {
  // Tr 3 줄은 줄 묶기가 invisible 로 먼저 막는다 — 막히지 않는 Tr 1 로 본다
  const m1 = await doc("BT /F1 10 Tf 1 Tr 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj ET");
  const s1 = shapeOf(m1, [0, 1]);
  assert.ok(s1.ok);
  const f = flowParagraph(m1, s1.shape, "AAA");
  assert.ok(f.ok);
  const r = buildStamp(m1, s1.shape.base, anchorOf(m1, m1.lines[1]!)!, [{ x: 100, y: 700, line: f.lines[0]! }]);
  assert.deepEqual(r, { ok: false, reason: "unpaintable" });
});

test("도장: 수치를 깎지 않고 적는다(D33) — 소수 여섯 자리 Tf·Tz·Tc, 긴 줄, 축소 cm 안에서도 받아진다", async () => {
  const bodies = [
    "BT /F1 9.96264 Tf 94.736847 Tz 0.00012 Tc 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET",
    "q 0.24 0 0 0.24 0 0 cm BT /F1 41.66667 Tf 99.99999 Tz 50 TL 400 2900 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET Q",
    `BT /F1 10 Tf 12 TL 1.00004 0 0 1.00004 20 700 Tm (${"AAA ".repeat(19)}BBB) Tj T* (${"CCC ".repeat(19)}AA) Tj T* (BBB) Tj ET`,
  ];
  for (const body of bodies) {
    const m = await doc(body);
    const second = m.lines[1]!.text;
    const r = applyLineEdits(m, [erase(m, 1), carry(m, 2, stampAt(m, [0, 1, 2], 1, second.replace("CCC", "CC")))], relayoutLine);
    assert.deepEqual(r.outcomes.map((o) => o.ok), [true, true], body);
  }
});
```

이 시험 문서의 폭표는 공백(코드 32)을 담으므로 공백도 글자 하나로 읽히고 찍힌다(계획 근거의 탐침 2 에서 `encodeChar(" ")` 가 코드 32 를 돌려주는 것을 봤다) — 정규식의 16진 글 `<43><43><20><42><42>` 는 C C 공백 B B 다(글자마다 문자열 하나). 둘째 시험의 "무늬 채움"은 시험 도우미로 짓기 번거로워 여기서는 Tr 만 본다(`restoreFillOps` 의 null 갈래는 `line-fill-color.test.ts` 가 이미 고정한다).

- [ ] **Step 2: 실패 확인** — Run: `node --test src/engine/paragraph-stamp.test.ts` / Expected: FAIL(모듈 없음)

- [ ] **Step 3: 도장 만들기를 구현한다**

```ts
// src/engine/paragraph-stamp.ts
// 문단의 새 줄 찍기(5단계 D — 계획 D2·D6): 찍을 줄을 모두 담은 `q BT … ET Q` 덩어리 하나를 문단 마지막 원본 줄이 든 블록의 ET 뒤에 끼운다.
// 수치는 모두 반올림하지 않고 적는다(exact — 개정 1 C1·D33): 1e-4 로 깎으면 장평 94.736847 같은 값이 상태 확인에서 달라지고 긴 줄에서 원점 오차가 쌓인다.
// cm 을 쓰지 않고 줄마다 Tm: 선형 부분은 본뜬 글자의 찍기 명령의 텍스트 행렬, 자리는 바라는 사용자 공간 원점 P 를 그 명령의 CTM 으로 되돌린 것
// (P·CTM⁻¹ − rise·(c, d) — 글자의 y 는 Ts 를 포함한다). ET 자리의 CTM·클립이 그 명령과 다르면 다시 읽기 확인(paragraph-verify.ts)이 거절한다.
import { exact } from "./content-ops.ts";
import type { PageModel } from "./line-apply.ts";
import { restoreFillOps } from "./line-fill-color.ts";
import type { Glyph, GlyphState } from "./line-glyphs.ts";
import type { Line } from "./line-group.ts";
import type { Patch } from "./line-patch.ts";
import type { FlowLine } from "./paragraph-flow.ts";

export interface StampGlyph { readonly text: string; readonly x: number; readonly y: number }
export interface StampLine { readonly text: string; readonly count: number }
/** at = 원본 글자 색인으로 "이 글자 앞에 놓인다"(ET 의 next), count = 찍는 글자 수(자리 띄우기는 글자가 아니다) */
export interface StampPlan { readonly patch: Patch; readonly at: number; readonly count: number; readonly lines: readonly StampLine[]; readonly glyphs: readonly StampGlyph[]; readonly state: GlyphState }
export interface StampRow { readonly x: number; readonly y: number; readonly line: FlowLine }

/** 도장 자리: 줄의 마지막 글자가 든 찍기 명령 뒤 첫 ET 의 끝. ET 가 없거나, 그 자리를 가로지르는 줄(블록을 넘어 이어진 줄)이 있으면 null */
export function anchorOf(model: PageModel, last: Line): { readonly offset: number; readonly at: number } | null {
  const show = model.read.shows[model.read.glyphs[last.last]!.show]!;
  const et = model.read.moves.find((v) => v.op === "ET" && v.start >= show.end);
  if (et === undefined || model.lines.some((l) => l.first < et.next && l.last >= et.next)) return null;
  return { offset: et.end, at: et.next };
}

const hex = (code: number, bytes: number): string => code.toString(16).padStart(bytes * 2, "0");

/** 줄 하나의 찍기 명령들과 기대 글자: 글꼴이 바뀌면 Tf 를 다시 적고, 찍을 수 없는 공백은 TJ 의 숫자로 띄운다 */
function rowOps(base: Glyph, row: StampRow, glyphs: StampGlyph[]): { readonly ops: string; readonly count: number } {
  let x = row.x, font = base.fontName!, tj = "", ops = "", count = 0;
  const flush = (): void => { if (tj !== "") ops += ` [${tj}] TJ`; tj = ""; };
  for (const c of row.line.chars) {
    if (c.code === "gap") tj += ` ${exact(-c.adv / base.unitPt)} `;
    else {
      if (c.code.fontName !== font) { flush(); font = c.code.fontName; ops += ` /${font} ${exact(base.state.size)} Tf`; }
      tj += `<${hex(c.code.unit.code, c.code.unit.bytes)}>`;
      glyphs.push({ text: c.char, x, y: row.y });
      count++;
    }
    x += c.adv;
  }
  flush();
  return { ops: font === base.fontName ? ops : `${ops} /${base.fontName} ${exact(base.state.size)} Tf`, count };
}

export function buildStamp(
  model: PageModel, base: Glyph, anchor: { readonly offset: number; readonly at: number }, rows: readonly StampRow[],
): { readonly ok: true; readonly stamp: StampPlan } | { readonly ok: false; readonly reason: "unpaintable" | "no-anchor" } {
  const s = base.state, fill = restoreFillOps(s.fill);
  if (s.mode !== 0 || fill === null) return { ok: false, reason: "unpaintable" }; // D6
  const show = model.read.shows[base.show]!;
  const [a, b, c, d] = show.tm, [ca, cb, cc, cd, ce, cf] = show.ctm;
  const det = ca * cd - cb * cc;
  if (!(Math.abs(det) > 1e-12) || base.fontName === null) return { ok: false, reason: "no-anchor" };
  const glyphs: StampGlyph[] = [], lines: StampLine[] = [];
  let body = `q BT /${base.fontName} ${exact(s.size)} Tf ${exact(s.tc)} Tc ${exact(s.tw)} Tw ${exact(s.hScale * 100)} Tz ${exact(s.rise)} Ts 0 Tr ${fill}`;
  for (const row of rows) {
    const px = row.x - ce, py = row.y - cf;
    const e = (px * cd - py * cc) / det - s.rise * c, f = (py * ca - px * cb) / det - s.rise * d;
    const r = rowOps(base, row, glyphs);
    body += ` ${[a, b, c, d, e, f].map(exact).join(" ")} Tm${r.ops}`;
    lines.push({ text: row.line.text, count: r.count });
  }
  const patch: Patch = { start: anchor.offset, end: anchor.offset, bytes: new TextEncoder().encode(` ${body} ET Q`) };
  return { ok: true, stamp: { patch, at: anchor.at, count: glyphs.length, lines, glyphs, state: s } };
}
```

수치(Tf 크기·Tc·Tw·Tz·Ts·Tm 여섯 값·TJ 간격)는 모두 `exact` 로 적는다(D33 — 개정 1 C1). `fmt`(1e-4 반올림)를 쓰면 `94.736847 Tz` 가 `94.7368` 이 되어 상태 확인(`hScale` 비교)이 거절하고, 긴 줄에서는 글자마다의 오차가 쌓여 원점 허용 오차를 넘는다 — 「도장: 수치를 깎지 않고 적는다(D33)」 시험이 세 꼴(소수 여섯 자리 Tf·Tz·Tc / 축소 `cm` 안 / 80자 줄)로 고정한다. 칠 색은 `restoreFillOps` 가 원본 피연산자를 그대로 옮긴다(깎지 않는다 — 그 함수의 구현을 열어 확인하고, 깎고 있으면 보고한다). 자원 이름(`fontName`)에 PDF 이름 이스케이프가 필요한 글자가 들 수 있으면 `line-encode.ts`·`line-relayout.ts` 가 `/이름` 을 적는 기존 도우미를 찾아 그것을 쓴다(없으면 이름에 `#`·공백·구분자가 든 경우 `no-anchor` 로 거절한다 — 보고에 적는다).

- [ ] **Step 4: 확인 모듈을 구현한다**

```ts
// src/engine/paragraph-verify.ts
// 도장의 다시 읽기 확인(5단계 D — 계획 D4·D5). 도장 글자는 편집 뒤 색인에서 "ET.next 를 민 자리"부터 count 개다 — 그 색인은 line-shift.ts 의
// shifter 와 같은 규칙으로 셈한다(앞에서 끝난 줄 계획의 delta + 앞선 도장의 count). 하나라도 어긋나면 그 도장을 실은 줄을 알린다(→ verify 거절).
import { PARAGRAPH_STAMP_TOL_PT } from "../core/paragraph-limits.ts";
import type { PageModel } from "./line-apply.ts";
import type { GlyphState, PageRead } from "./line-glyphs.ts";
import { groupLines, type Line } from "./line-group.ts";
import type { LinePlan } from "./line-plan.ts";

export interface StampRange { readonly plan: LinePlan; readonly first: number }

export function stampsOf(plans: readonly LinePlan[]): LinePlan[] {
  return plans.filter((p) => p.stamp !== undefined).sort((a, b) => a.stamp!.at - b.stamp!.at || a.line - b.line);
}

export function stampRanges(lines: readonly Line[], plans: readonly LinePlan[]): StampRange[] {
  let before = 0;
  return stampsOf(plans).map((plan) => {
    const at = plan.stamp!.at;
    const shifted = plans.reduce((t, p) => t + (lines[p.line]!.last < at ? p.delta : 0), 0);
    const first = at + shifted + before;
    before += plan.stamp!.count;
    return { plan, first };
  });
}

/** 줄 패치가 도장 자리를 품거나 같은 자리에 끼워 넣으면 그 도장의 줄(차례가 모호해진다 — D5) */
export function stampClash(plans: readonly LinePlan[]): number | null {
  const patches = plans.flatMap((p) => p.patches);
  for (const p of stampsOf(plans)) {
    const at = p.stamp!.patch.start;
    if (patches.some((q) => (q.start < at && at < q.end) || (q.start === q.end && q.start === at))) return p.line;
  }
  return null;
}

const STATE_KEYS = ["fill", "size", "hScale", "rise", "tc", "tw", "mode", "clip"] as const satisfies readonly (keyof GlyphState)[];

/** 도장 글자마다 글·원점·상태(글꼴 조각은 새 글자 조각일 수 있어 뺀다)·폼 밖. 어긋난 첫 도장의 줄 */
export function verifyStamps(before: PageModel, after: PageRead, plans: readonly LinePlan[]): number | null {
  for (const { plan, first } of stampRanges(before.lines, plans)) {
    const s = plan.stamp!;
    for (let j = 0; j < s.count; j++) {
      const g = after.glyphs[first + j], want = s.glyphs[j]!;
      if (g === undefined || g.text !== want.text || g.inForm) return plan.line;
      if (Math.abs(g.x - want.x) > PARAGRAPH_STAMP_TOL_PT || Math.abs(g.y - want.y) > PARAGRAPH_STAMP_TOL_PT) return plan.line;
      if (STATE_KEYS.some((k) => g.state[k] !== s.state[k])) return plan.line;
    }
  }
  return null;
}

/** 도장 줄마다 다시 묶은 줄 하나와 꼭 맞고(범위·글) 막히지 않았는가. 어긋난 첫 도장의 줄 */
export function stampTextMiss(before: PageModel, after: PageRead, plans: readonly LinePlan[]): number | null {
  const ranges = stampRanges(before.lines, plans);
  if (ranges.length === 0) return null;
  const byFirst = new Map(groupLines(after, before.deps.rotate).map((l) => [l.first, l] as const));
  for (const { plan, first } of ranges) {
    let at = first;
    for (const want of plan.stamp!.lines) {
      const l = byFirst.get(at);
      if (l === undefined || l.last !== at + want.count - 1 || l.text !== want.text || l.block !== null) return plan.line;
      at += want.count;
    }
  }
  return null;
}
```

- [ ] **Step 5: 줄 엔진에 걸이를 건다**

`src/engine/line-plan.ts` — `EditInput` 과 `LinePlan` 에 필드를 더하고, `planLineEdit` 의 몸을 `planText` 로 이름만 바꾼 뒤 감싼다:

```ts
// EditInput 에:
  /** 5단계 D: 이 줄의 계획에 실어 보낼 문단 도장(엔진 안에서만 — 요청 꼴 검사는 받지 않는다). 줄 글이 그대로여도 도장은 실린다 */
  readonly stamp?: StampPlan;
// LinePlan 에:
  /** 5단계 D(D5): 이 계획에 실린 문단 도장 — patches 와 따로 적용하고(commitPlans) 확인도 따로 한다(paragraph-verify.ts) */
  readonly stamp?: StampPlan;

/** 줄 편집 하나를 계획한다. 도장이 실렸으면(5단계 D) 글이 바뀌지 않은 줄도 도장뿐인 계획을 낸다 */
export function planLineEdit(model: PageModel, edit: EditInput, relayout: Relayout): PlanResult {
  const r = planText(model, edit, relayout);
  if (!r.ok || edit.stamp === undefined) return r;
  const plan: LinePlan = r.plan ?? { line: edit.line, patches: [], tags: [], erased: 0, moved: null, delta: 0, replaced: new Map() };
  return { ok: true, plan: { ...plan, stamp: edit.stamp } };
}
```

`src/engine/line-shift.ts` — `ends` 에 도장을 더한다:

```ts
  const ends = [
    ...plans.map((p) => ({ end: lines[p.line]!.last, delta: p.delta })),
    // 5단계 D: 도장 글자는 원본 글자 at 앞에 count 개 놓인다 — at 부터 뒤가 민다
    ...plans.flatMap((p) => (p.stamp === undefined ? [] : [{ end: p.stamp.at - 1, delta: p.stamp.count }])),
  ].sort((a, b) => a.end - b.end);
```

`src/engine/line-verify.ts:74` — `const total = n + plans.reduce((t, p) => t + p.delta + (p.stamp?.count ?? 0), 0);`

`src/engine/line-apply.ts` `commitPlans` — 세 군데:

```ts
  const stamps = stampsOf(plans);
  const clash = stamps.length === 0 ? null : stampClash(plans);
  if (clash !== null) return { ok: false, line: clash, reason: "verify" };
  const patches = [...plans.flatMap((p) => p.patches), ...stamps.map((p) => p.stamp!.patch)]; // 같은 자리 도장은 줄 번호 차례(applyPatches 는 자리 차례의 안정 정렬)
  // … verifyOrigins 뒤, lineTextMismatch 앞:
  const stampMiss = stamps.length === 0 ? null : (verifyStamps(model, after, plans) ?? stampTextMiss(model, after, plans));
  if (stampMiss !== null) return { ok: false, line: stampMiss, reason: "verify" };
```

`applyPatches` 가 같은 자리 끼워 넣기 둘을 받는지(안정 정렬)와 `PatchLedger`(`line-conflict.ts`)가 `commitPlans` 에 넘기는 `patches` 를 다시 검사하지 않는지 `line-patch.ts`·`line-conflict.ts` 를 열어 확인한다. 받지 않으면 같은 자리 도장들의 바이트를 줄 번호 차례로 이어 패치 하나로 합친다(색인 규칙은 같다).

`src/engine/image-edit-overlap.ts:44` — `patchesClash(p.stamp === undefined ? p.patches : [...p.patches, p.stamp.patch], images)`.

`ApplyResult.patches` 는 `commitPlans` 의 `patches` 를 그대로 돌려주므로 도장이 들어 있다(저장·그림 겹침이 그것을 쓴다) — `line-apply.ts:146-162` 에서 확인한다.

- [ ] **Step 6: 통과 확인**

Run: `node --test src/engine/paragraph-stamp.test.ts src/engine/paragraph-stamp-probe.test.ts && npm test 2>&1 | tail -6 && npm run typecheck`
Expected: 새 시험 PASS, 기존 줄 시험 실패 0(도장이 없는 계획은 지금과 같은 계산 — `stamps.length === 0` 길).

- [ ] **Step 7: 커밋한다**

```bash
git add src/engine/paragraph-stamp.ts src/engine/paragraph-verify.ts src/engine/paragraph-stamp.test.ts src/engine/line-plan.ts src/engine/line-shift.ts src/engine/line-verify.ts src/engine/line-apply.ts src/engine/image-edit-overlap.ts
git commit -m "문단 도장과 줄 엔진의 색인·글자 수·다시 읽기 확인 — 5단계 D 과제 6"
```

---

### Task 7: 엔진 — 문단 편집 하나의 계획(줄 수가 늘지 않는 범위)

**Files:**
- Create: `src/engine/paragraph-plan.ts`
- Test: `src/engine/paragraph-plan.test.ts`

**먼저 읽는다:** 결정 D1·D8·D19·D21, `src/engine/line-limits.ts`(`BOX_BELOW_EM`·`BOX_ABOVE_EM`), `src/engine/line-glyph-step.ts`(`useStep`), 과제 3·5·6 의 Interfaces.

**Interfaces:**
- Consumes: `shapeOf`, `flowParagraph`, `anchorOf`·`buildStamp`, `joinLines`·`cleanParagraphText`, `useStep(model.glyph, font)`.
- Produces:

```ts
export interface ParagraphInput { readonly lines: readonly number[]; readonly prints: readonly string[]; readonly text: string; readonly font?: LineFontChoice }
/** 겹침 판정의 장애물(paint·annots — 과제 8 이 쓴다)과, 적용된 가리기 영역(areas)·그 영역에 걸친 줄 번호(redacted) — D35. 과제 9 의 planEnvOf 가 채운다 */
export interface PlanEnv { readonly paint: readonly Box4[]; readonly annots: readonly Box4[]; readonly redacted?: ReadonlySet<number>; readonly areas?: readonly Box4[] }
export interface ParagraphPlan {
  readonly edits: readonly EditInput[];           // 지우기 편집들(줄 번호 오름차순) — 하나가 도장을 싣는다
  readonly flow: readonly ParagraphFlowLine[];    // 다시 나눈 줄의 글·판정 상자(위 → 아래)
  readonly box: Box4;                             // 옛 ∪ 새 문단 상자
  readonly verdict: ParagraphVerdict;
  readonly overlaps: readonly Box4[];
}
export type ParagraphRefused = Extract<ParagraphJudgement, { ok: false }>;
export type ParagraphPlanned = { readonly ok: true; readonly plan: ParagraphPlan | null } | ParagraphRefused;   // null = 바뀐 것이 없다
export const lineBoxAt: (x: number, y: number, width: number, em: number) => Box4;
export function planParagraph(model: PageModel, input: ParagraphInput, env: PlanEnv): ParagraphPlanned;
```

- [ ] **Step 1: 실패하는 시험을 쓴다**

```ts
// src/engine/paragraph-plan.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyLineEdits, relayoutLine, type PageModel } from "./line-apply.ts";
import { groupLines } from "./line-group.ts";
import { planParagraph, type ParagraphInput } from "./paragraph-plan.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const doc = async (body: string) => modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET BT /F1 10 Tf 100 600 Td (ABC) Tj ET";
const NONE = { paint: [], annots: [] };
const input = (m: PageModel, lines: number[], text: string): ParagraphInput => ({ lines, prints: lines.map((n) => m.lines[n]!.print), text });

test("글이 원래 이은 글과 같으면 계획이 없다(unchanged)", async () => {
  const m = await doc(PARA);
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC AA BBB"), NONE), { ok: true, plan: null });
});

test("가운데 낱말을 바꾸면 바뀐 줄만 지우고 찍는다 — 같은 줄은 편집에 없다(D1)", async () => {
  const m = await doc(PARA);
  const r = planParagraph(m, input(m, [0, 1, 2], "AAA BBB CC BB BBB"), NONE);
  assert.ok(r.ok && r.plan !== null);
  assert.deepEqual(r.plan.flow.map((l) => l.text), ["AAA BBB", "CC BB", "BBB"]);
  // 줄 0·2 는 글이 같다 → 줄 1 만 지운다. 도장은 마지막 줄(2)의 그대로인 편집이 싣는다
  assert.deepEqual(r.plan.edits.map((e) => [e.line, e.text, e.stamp !== undefined]), [[1, "", false], [2, "BBB", true]]);
  assert.deepEqual(r.plan.verdict, { lines: 3, grown: 0, overlap: false });
  const applied = applyLineEdits(m, r.plan.edits, relayoutLine);
  assert.ok(applied.outcomes.every((o) => o.ok));
  assert.deepEqual(groupLines(applied.after, m.deps.rotate).map((l) => l.text).sort(), ["AAA BBB", "ABC", "BBB", "CC BB"].sort());
});

test("글이 줄어 줄 수가 줄면 남는 원본 줄을 지운다", async () => {
  const m = await doc(PARA);
  const r = planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC"), NONE);
  assert.ok(r.ok && r.plan !== null);
  assert.deepEqual(r.plan.flow.map((l) => l.text), ["AAA BBB", "CCC"]);
  assert.deepEqual(r.plan.edits.map((e) => [e.line, e.text, e.stamp !== undefined]), [[1, "", false], [2, "", true]]);
  assert.equal(r.plan.verdict.lines, 2);
});

test("찍는 줄의 판정 상자는 원본 줄의 왼쪽 끝·기준선 자리다, 문단 상자는 옛 ∪ 새", async () => {
  const m = await doc(PARA);
  const r = planParagraph(m, input(m, [0, 1, 2], "AAA BBB CC BB BBB"), NONE);
  assert.ok(r.ok && r.plan !== null);
  const [x0, y0, x1, y1] = r.plan.flow[1]!.box;
  assert.deepEqual([x0, x1], [100, 130]);
  assert.ok(y0 < 688 && 688 < y1);
  assert.deepEqual([r.plan.box[0], r.plan.box[2]], [100, 142]);
});

test("거절: 지문 다름·꼴이 아님·없는 글자·빈 글·줄 수 넘침(D8)", async () => {
  const m = await doc(PARA);
  assert.deepEqual(planParagraph(m, { ...input(m, [0, 1, 2], "AAA"), prints: ["0".repeat(16), "0".repeat(16), "0".repeat(16)] }, NONE), { ok: false, reason: "print-mismatch" });
  assert.deepEqual(planParagraph(m, input(m, [0, 3], "AAA"), NONE), { ok: false, reason: "shape" });
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], ""), NONE), { ok: false, reason: "empty" });
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA 가"), NONE), { ok: false, reason: "glyph-missing", char: "가" });
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC AAA BBB CCC AAA BBB"), NONE), { ok: false, reason: "grows" });
});

test("거절: 양쪽 맞춤으로 보이는 문단은 justified", async () => {
  const just = await doc("BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC AAA) Tj 0 -12 Td (BBB CCC) Tj 0 -12 Td (AA) Tj ET");
  assert.deepEqual(planParagraph(just, input(just, [0, 1, 2, 3], "AAA"), NONE), { ok: false, reason: "justified" });
});

test("거절: 적용된 가리기 영역에 걸친 줄이 낀 문단은 blocked(redacted) — D35", async () => {
  const m = await doc(PARA);
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA BBB CC"), { ...NONE, redacted: new Set([1]) }), { ok: false, reason: "blocked", line: 1, block: "redacted" });
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test src/engine/paragraph-plan.test.ts` / Expected: FAIL(모듈 없음)

- [ ] **Step 3: 구현한다**

```ts
// src/engine/paragraph-plan.ts
// 문단 편집 하나의 계획(5단계 D — 스펙 8.2, 계획 D1·D2·D8): 원본 모형 위에서 문단 글을 다시 나눠, 글이 달라진 원본 줄은 4단계 지우기 편집(text "")으로,
// 새 줄은 도장 하나로 낸다. 글이 같은 줄은 편집에 넣지 않는다(바이트 그대로). 도장은 문단 마지막 원본 줄의 편집이 싣는다 — 그 줄이 그대로면 글이 같은
// 편집(계획이 도장뿐)을 하나 더한다. 지우기 편집의 판정·적용·확인은 4단계 길(applyLineEdits)이 한다.
import type { LineFontChoice } from "../core/glyph-font-key.ts";
import type { ParagraphVerdict } from "../core/paragraph-edits.ts";
import type { Box4, ParagraphFlowLine, ParagraphJudgement } from "../core/paragraph-info.ts";
import { cleanParagraphText, joinLines } from "../core/paragraph-join.ts";
import { MAX_PARAGRAPH_CHARS } from "../core/paragraph-limits.ts";
import type { PageModel } from "./line-apply.ts";
import { useStep } from "./line-glyph-step.ts";
import { BOX_ABOVE_EM, BOX_BELOW_EM } from "./line-limits.ts";
import type { EditInput } from "./line-plan.ts";
import { flowParagraph, type FlowLine } from "./paragraph-flow.ts";
import { shapeOf, type ParagraphShape } from "./paragraph-shape.ts";
import { anchorOf, buildStamp, type StampRow } from "./paragraph-stamp.ts";

export interface ParagraphInput { readonly lines: readonly number[]; readonly prints: readonly string[]; readonly text: string; readonly font?: LineFontChoice }
/** 겹침 판정의 장애물(paint·annots)과, 적용된 가리기 영역(areas — 사용자 공간 상자)·그 영역에 걸친 줄 번호(redacted) — 개정 1 I1·D35 */
export interface PlanEnv { readonly paint: readonly Box4[]; readonly annots: readonly Box4[]; readonly redacted?: ReadonlySet<number>; readonly areas?: readonly Box4[] }
export interface ParagraphPlan {
  readonly edits: readonly EditInput[]; readonly flow: readonly ParagraphFlowLine[]; readonly box: Box4;
  readonly verdict: ParagraphVerdict; readonly overlaps: readonly Box4[];
}
export type ParagraphRefused = Extract<ParagraphJudgement, { ok: false }>;
export type ParagraphPlanned = { readonly ok: true; readonly plan: ParagraphPlan | null } | ParagraphRefused;

export const lineBoxAt = (x: number, y: number, width: number, em: number): Box4 => [x, y - BOX_BELOW_EM * em, x + width, y + BOX_ABOVE_EM * em];
const union = (boxes: readonly Box4[]): Box4 =>
  [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];

/** 다시 나눈 줄 i 의 원점: 원본 줄이 있으면 그 줄의 왼쪽 끝·기준선. 원본 줄 수를 넘는 줄은 과제 8(paragraph-grow.ts)이 정한다 */
function originOf(shape: ParagraphShape, i: number): { readonly x: number; readonly y: number } | null {
  const g = shape.geoms[i];
  return g === undefined ? null : { x: g.left, y: g.y };
}

function rowsOf(shape: ParagraphShape, flow: readonly FlowLine[]): { readonly rows: StampRow[]; readonly erase: number[]; readonly boxes: Box4[] } | null {
  const rows: StampRow[] = [], erase: number[] = [], boxes: Box4[] = [];
  const em = shape.base.sizePt;
  for (let i = 0; i < Math.max(shape.geoms.length, flow.length); i++) {
    const orig = shape.geoms[i]?.line, now = flow[i];
    const at = originOf(shape, i);
    if (now !== undefined && at === null) return null; // 줄 수가 늘었다
    if (now !== undefined) boxes.push(lineBoxAt(at!.x, at!.y, now.width, em));
    if (orig !== undefined && now !== undefined && orig.text === now.text) continue; // 같은 줄 — 건드리지 않는다
    if (orig !== undefined) erase.push(orig.n);
    if (now !== undefined) rows.push({ x: at!.x, y: at!.y, line: now });
  }
  return { rows, erase, boxes };
}

export function planParagraph(model: PageModel, input: ParagraphInput, env: PlanEnv): ParagraphPlanned {
  const no = (reason: ParagraphRefused["reason"]): ParagraphRefused => ({ ok: false, reason });
  if (input.text === "") return no("empty"); // D36 — 빈 문단은 쓰지 않는다(줄 지우기는 줄 편집)
  if (input.text.length > MAX_PARAGRAPH_CHARS || cleanParagraphText(input.text).text !== input.text) return no("too-long"); // 요청 꼴 검사가 정리된 글만 들이므로 여기 걸리는 것은 길이뿐이다
  const gone = input.lines.find((n) => env.redacted?.has(n) === true);
  if (gone !== undefined) return { ok: false, reason: "blocked", line: gone, block: "redacted" }; // D35
  if (input.prints.length !== input.lines.length) return no("shape");
  const s = shapeOf(model, input.lines);
  if (!s.ok) return s.reason === "blocked" ? { ok: false, reason: "blocked", line: s.line, block: s.block } : { ok: false, reason: s.reason, ...(s.line !== undefined ? { line: s.line } : {}) };
  const { shape } = s;
  if (shape.geoms.some((g, i) => g.line.print !== input.prints[i])) return no("print-mismatch");
  if (input.text === cleanParagraphText(joinLines(shape.geoms.map((g) => g.line.text))).text) return { ok: true, plan: null };
  const last = shape.geoms[shape.geoms.length - 1]!.line;
  const anchor = anchorOf(model, last);
  if (anchor === null) return no("no-anchor");
  const flowed = flowParagraph(model, shape, input.text, useStep(model.glyph, input.font));
  if (!flowed.ok) return { ok: false, reason: flowed.reason, ...(flowed.char !== undefined ? { char: flowed.char } : {}) };
  const placed = rowsOf(shape, flowed.lines);
  if (placed === null) return no("grows"); // D8 — 과제 8 이 이 줄을 늘어난 줄 자리·쪽 끝·겹침·클립 셈으로 바꾼다
  if (placed.rows.length === 0 && placed.erase.length === 0) return { ok: true, plan: null };
  const edits: EditInput[] = placed.erase.map((n) => ({ line: n, print: model.lines[n]!.print, text: "" }));
  if (placed.rows.length > 0) {
    const built = buildStamp(model, shape.base, anchor, placed.rows);
    if (!built.ok) return no(built.reason);
    const k = edits.findIndex((e) => e.line === last.n);
    if (k >= 0) edits[k] = { ...edits[k]!, stamp: built.stamp };
    else edits.push({ line: last.n, print: last.print, text: last.text, stamp: built.stamp });
  }
  const flow = flowed.lines.map((l, i): ParagraphFlowLine => ({ text: l.text, box: placed.boxes[i]! }));
  const added = flowed.added > 0 && input.font !== undefined ? { added: flowed.added, fontName: input.font.name } : {};
  const verdict: ParagraphVerdict = { lines: flow.length, grown: 0, overlap: false, ...added };
  return { ok: true, plan: { edits: edits.sort((a, b) => a.line - b.line), flow, box: union([...shape.geoms.map((g) => g.line.box), ...placed.boxes]), verdict, overlaps: [] } };
}
```

시험의 거절 꼴(`{ ok: false, reason: "shape" }` 등)이 `line` 키 유무로 어긋나면 구현이 아니라 시험의 기대를 `shapeOf` 가 실제로 주는 꼴에 맞춘다(과제 1 의 시험이 그 꼴을 고정했다 — `[0, 3]` 은 줄 3 이 멀어 `fitsShape` 거짓 → `line` 없는 `shape`).

- [ ] **Step 4: 통과 확인** — Run: `node --test src/engine/paragraph-plan.test.ts` / Expected: PASS(실패 0 — 시험 7개)

- [ ] **Step 5: 커밋한다**

Run: `npm test 2>&1 | tail -6 && npm run typecheck`

```bash
git add src/engine/paragraph-plan.ts src/engine/paragraph-plan.test.ts
git commit -m "문단 편집 하나의 계획(지우기 편집 + 도장) — 5단계 D 과제 7"
```

---

### Task 8: 엔진 — 줄 늘리기·쪽 끝·겹침(조정자가 뺄 수 있는 과제 — D8)

이 과제를 빼면 D 는 "문단은 원래 줄 수를 넘을 수 없다"(`grows`)로 선다. **빼더라도 남기는 것(개정 1 C2·I3)**: `paragraph-clip.ts` 와 `paragraph-grow.ts` 의 `collides`, 그리고 `planParagraph` 의 두 줄 — 찍는 줄이 같은 기준선의 문단 밖 글과 닿으면 `overprint`(D37), 찍는 줄의 판정 상자가 클립 사각형을 벗어나면 `clipped`(D34). 줄 수가 그대로여도 다시 나눈 줄이 원래 줄보다 길어질 수 있어 두 검사는 늘리기와 무관하게 필요하다. 뒤 과제는 `verdict.grown`·`overlaps` 가 늘 0·빈 목록이어도 통과하게 쓴다.

**Files:**
- Create: `src/engine/paragraph-grow.ts`, `src/engine/paragraph-clip.ts`(개정 1 C2)
- Modify: `src/engine/paragraph-plan.ts`(`originOf`·`grows` 자리·판정·`overprint`·`clipped`)
- Test: `src/engine/paragraph-grow.test.ts`

**먼저 읽는다:** 스펙 8.2(늘면·넘으면), 결정 D17·D18, `src/engine/redact-scan.ts:48-57`(`ScanItem`·`scanPage`), `src/engine/image-draw-page.ts:18-29`(`readImagePage`), `src/engine/line-shelf.ts:31`(`PageView.annots`).

**Interfaces:**
- Consumes: `ParagraphShape`, `lineBoxAt`, `ScanItem`, `PageDeps.bounds`.
- Produces:

```ts
export const intersects: (a: Box4, b: Box4) => boolean;
/** 늘어난 줄 k(0 부터)의 원점: 본문 왼쪽 끝, 마지막 기준선에서 간격 × (k + 1) 아래 */
export function grownOrigin(shape: ParagraphShape, k: number): { readonly x: number; readonly y: number };
/** 쪽 상자 아래(또는 밖)로 나가는가 */
export function beyondPage(box: Box4, bounds: Box4): boolean;
/** 훑은 것의 상자들(칠·음영·그림·폼·인라인 그림). 상자를 모르는 것은 모든 곳 상자로 온다 — 문단 상자와 겹치므로 obstaclesOf 가 뺀다 */
export function scanBoxes(items: readonly ScanItem[]): Box4[];
/** 문단 밖 장애물(D17·D18): 문단에 들지 않은 줄의 잉크 상자 + 훑은 상자 + 주석 상자 가운데 원래 문단 상자와 겹치지 않는 것 */
export function obstaclesOf(model: PageModel, shape: ParagraphShape, paint: readonly Box4[], annots: readonly Box4[]): Box4[];
export function overlapsOf(grown: readonly Box4[], obstacles: readonly Box4[]): Box4[];
/** 늘어난 줄이 문단 밖 글 줄과 같은 기준선에 놓여 다시 읽으면 한 줄로 묶이는가(D32) */
export function collides(model: PageModel, shape: ParagraphShape, rows: readonly { readonly x: number; readonly y: number; readonly width: number }[]): boolean;
// paragraph-clip.ts(개정 1 C2 — D34)
/** 내용의 바이트 자리 offset 에 걸려 있는 클립: 없음 / 사용자 공간 사각 상자 / 그 밖(읽지 못한 것 포함) */
export function clipAt(content: Uint8Array, offset: number): ImageClip;
/** 찍는 줄의 판정 상자 box 가 자리 room(클립 사각형 — 세로는 원래 문단 줄 상자가 이미 나가 있던 만큼만 넓힌 것) 안인가. 네 변을 모두 본다(개정 2 F1) */
export const rowInClip: (room: Box, box: Box, tol: number) => boolean;
```

- [ ] **Step 1: 실패하는 시험을 쓴다**

```ts
// src/engine/paragraph-grow.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyLineEdits, relayoutLine, type PageModel } from "./line-apply.ts";
import { groupLines } from "./line-group.ts";
import { beyondPage, intersects, overlapsOf } from "./paragraph-grow.ts";
import { planParagraph, type ParagraphInput } from "./paragraph-plan.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const doc = async (body: string) => modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
const input = (m: PageModel, lines: number[], text: string): ParagraphInput => ({ lines, prints: lines.map((n) => m.lines[n]!.print), text });
const FREE = { paint: [], annots: [] };
const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET";

test("줄이 늘면 같은 간격으로 아래에 찍는다(9.1 D ④) — 기준선 664·652", async () => {
  const m = await doc(PARA);
  const r = planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC AA BBB AAA CCC BBB AAA"), FREE);
  assert.ok(r.ok && r.plan !== null);
  assert.deepEqual(r.plan.flow.map((l) => l.text), ["AAA BBB", "CCC AA", "BBB AAA", "CCC BBB", "AAA"]);
  assert.deepEqual(r.plan.verdict, { lines: 5, grown: 2, overlap: false });
  const applied = applyLineEdits(m, r.plan.edits, relayoutLine);
  assert.ok(applied.outcomes.every((o) => o.ok));
  const lines = groupLines(applied.after, m.deps.rotate);
  const y = (text: string): number => applied.after.glyphs[lines.find((l) => l.text === text)!.first]!.y;
  assert.ok(Math.abs(y("CCC BBB") - 664) < 0.1 && Math.abs(y("AAA") - 652) < 0.1);
  assert.equal(applied.after.glyphs[lines.find((l) => l.text === "CCC BBB")!.first]!.x, 100);
});

test("늘어난 줄이 문단 밖 줄과 겹치면 overlap 과 그 상자(D17) — 밀어내지 않는다", async () => {
  const m = await doc(`${PARA} BT /F1 10 Tf 100 660 Td (ABC) Tj ET`); // 늘어난 줄(기준선 664)보다 4pt 아래 — 다른 줄로 읽히지만 상자가 겹친다
  const r = planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC AA BBB AAA CCC BBB"), FREE);
  assert.ok(r.ok && r.plan !== null);
  assert.equal(r.plan.verdict.overlap, true);
  assert.equal(r.plan.overlaps.length, 1);
  assert.ok(applyLineEdits(m, r.plan.edits, relayoutLine).outcomes.every((o) => o.ok)); // 겹쳐도 계획은 선다 — 적용은 사용자가 정한다
});

test("늘어난 줄이 문단 밖 글 줄과 같은 기준선에 놓이면 collides 로 거절한다(D32)", async () => {
  const m = await doc(`${PARA} BT /F1 10 Tf 100 664 Td (ABC) Tj ET`);
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC AA BBB AAA CCC BBB"), FREE), { ok: false, reason: "collides" });
});

test("원래 문단 상자와 이미 겹쳐 있던 칠·주석은 장애물이 아니다(D18), 아래의 칠·주석은 겹침이다", async () => {
  const m = await doc(PARA);
  const text = "AAA BBB CCC AA BBB AAA CCC";
  const under = planParagraph(m, input(m, [0, 1, 2], text), { paint: [[90, 660, 300, 720]], annots: [] }); // 문단 바탕 칠
  assert.ok(under.ok && under.plan !== null && !under.plan.verdict.overlap);
  const below = planParagraph(m, input(m, [0, 1, 2], text), { paint: [[90, 655, 300, 668]], annots: [] });
  assert.ok(below.ok && below.plan !== null && below.plan.verdict.overlap);
  const widget = planParagraph(m, input(m, [0, 1, 2], text), { paint: [], annots: [[90, 655, 300, 668]] });
  assert.ok(widget.ok && widget.plan !== null && widget.plan.verdict.overlap);
});

test("쪽 상자 아래로 넘으면 page-end 로 거절한다", async () => {
  const m = await doc("BT /F1 10 Tf 12 TL 100 30 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET"); // 마지막 기준선 6
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC AA BBB AAA CCC BBB"), FREE), { ok: false, reason: "page-end" });
});

test("순수 함수: intersects·beyondPage·overlapsOf", () => {
  assert.equal(intersects([0, 0, 10, 10], [10, 0, 20, 10]), false); // 맞닿음은 겹침이 아니다
  assert.equal(intersects([0, 0, 10, 10], [9, 9, 20, 20]), true);
  assert.equal(beyondPage([10, -1, 20, 5], [0, 0, 100, 100]), true);
  assert.equal(beyondPage([10, 1, 20, 5], [0, 0, 100, 100]), false);
  assert.deepEqual(overlapsOf([[0, 0, 10, 10]], [[5, 5, 6, 6], [50, 50, 60, 60]]), [[5, 5, 6, 6]]);
});

test("클립 사각형 밖으로 늘어나면 clipped 로 거절한다(D34) — 안이면 받는다", async () => {
  const clipped = await doc(`q 90 670 200 45 re W n ${PARA} Q`); // 클립 y 670~715 — 늘어난 줄의 기준선 664 는 밖
  assert.deepEqual(planParagraph(clipped, input(clipped, [0, 1, 2], "AAA BBB CCC AA BBB AAA CCC"), FREE), { ok: false, reason: "clipped" });
  const same = planParagraph(clipped, input(clipped, [0, 1, 2], "AAA BBB CC BB BBB"), FREE); // 줄 수 그대로 — 클립 안
  assert.ok(same.ok && same.plan !== null);
  const roomy = await doc(`q 90 600 200 115 re W n ${PARA} Q`);
  const grown = planParagraph(roomy, input(roomy, [0, 1, 2], "AAA BBB CCC AA BBB AAA CCC"), FREE);
  assert.ok(grown.ok && grown.plan !== null && grown.plan.verdict.grown === 1);
});

test("사각형이 아닌 클립이면 늘어나는 편집만 거절한다(D34)", async () => {
  const m = await doc(`q 90 600 m 300 600 l 300 720 l 90 720 l h W n ${PARA} Q`);
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC AA BBB AAA CCC"), FREE), { ok: false, reason: "clipped" });
  const same = planParagraph(m, input(m, [0, 1, 2], "AAA BBB CC BB BBB"), FREE);
  assert.ok(same.ok && same.plan !== null);
});

test("원래 줄 자리에 찍는 줄이 같은 기준선의 문단 밖 글과 닿으면 overprint 로 거절한다(D37)", async () => {
  // 둘째 줄(기준선 688) 오른쪽 x 150 에 다른 글 — 둘째 줄이 길어지면(100~142) 1.5em(15pt) 안에 닿는다
  const m = await doc("BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CC) Tj T* (BBB) Tj ET BT /F1 10 Tf 150 688 Td (ABC) Tj ET");
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA BBB CC AAAA BBB"), FREE), { ok: false, reason: "overprint" });
});

test("빈 글은 empty, 적용된 가리기 영역에 걸친 줄이 낀 문단은 blocked(redacted) — D35·D36", async () => {
  const m = await doc(PARA);
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], ""), FREE), { ok: false, reason: "empty" });
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA BBB CC"), { ...FREE, redacted: new Set([1]) }), { ok: false, reason: "blocked", line: 1, block: "redacted" });
});

test("클립 사각형에 일부만 걸친 줄도 clipped(D34) — 가로로 오른쪽이 넘침 / 기준선은 안이나 판정 상자 아래가 넘침", async () => {
  const narrow = await doc(`q 90 600 45 115 re W n ${PARA} Q`); // 클립 x 90~135 — 다시 나눈 둘째 줄의 오른쪽이 밖, 기준선은 안
  assert.deepEqual(planParagraph(narrow, input(narrow, [0, 1, 2], "AAA BBB CCC AAA BBB"), FREE), { ok: false, reason: "clipped" });
  const shallow = await doc(`q 90 663 200 52 re W n ${PARA} Q`); // 클립 y 663~715 — 늘어난 줄 기준선 664 는 안, 상자 아래는 밖
  assert.deepEqual(planParagraph(shallow, input(shallow, [0, 1, 2], "AAA BBB CCC AA BBB AAA CCC"), FREE), { ok: false, reason: "clipped" });
});

test("원래 줄 상자가 이미 클립 밖으로 나가 있던 만큼은 세로로 받는다(D34 — 줄 수 그대로)", async () => {
  const tight = await doc(`q 90 675 200 35 re W n ${PARA} Q`); // 클립 y 675~710 — 원래 마지막 줄(기준선 676)의 상자 아래가 이미 밖
  const same = planParagraph(tight, input(tight, [0, 1, 2], "AAA BBB CC BB BBB"), FREE);
  assert.ok(same.ok && same.plan !== null);
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test src/engine/paragraph-grow.test.ts` / Expected: FAIL(모듈 없음)

- [ ] **Step 3: 구현한다**

```ts
// src/engine/paragraph-grow.ts
// 문단이 늘 때(5단계 D — 스펙 8.2, 계획 D17·D18): 늘어난 줄은 같은 줄 간격으로 문단 아래에 찍는다. 아래 내용을 밀어내지 않고, 늘어난 줄의 판정 상자가
// 문단 밖 잉크·주석 상자와 겹치면 알린다(적용은 사용자가 정한다). 쪽 상자 밖으로 나가면 거절한다.
// "문단 밖" = 원래 문단 상자와 겹치지 않는 것(D18) — 바탕 칠·밑줄·형광펜처럼 원래부터 문단과 함께 있던 것은 겹침으로 알리지 않는다.
import type { Point } from "../core/coords.ts";
import type { Box4 } from "../core/paragraph-info.ts";
import type { PageModel } from "./line-apply.ts";
import { BASELINE_TOL_PT, LINE_GAP_EM } from "./line-limits.ts";
import type { ParagraphShape } from "./paragraph-shape.ts";
import type { ScanItem } from "./redact-scan.ts";

export const intersects = (a: Box4, b: Box4): boolean => Math.max(a[0], b[0]) < Math.min(a[2], b[2]) && Math.max(a[1], b[1]) < Math.min(a[3], b[3]);

export function grownOrigin(shape: ParagraphShape, k: number): { readonly x: number; readonly y: number } {
  const last = shape.geoms[shape.geoms.length - 1]!;
  return { x: shape.left, y: last.y - shape.pitch * (k + 1) };
}

export const beyondPage = (box: Box4, bounds: Box4): boolean => box[0] < bounds[0] || box[1] < bounds[1] || box[2] > bounds[2] || box[3] > bounds[3];

const quadBox = (q: readonly Point[]): Box4 =>
  [Math.min(...q.map((p) => p.x)), Math.min(...q.map((p) => p.y)), Math.max(...q.map((p) => p.x)), Math.max(...q.map((p) => p.y))];

export function scanBoxes(items: readonly ScanItem[]): Box4[] {
  const out: Box4[] = [];
  for (const it of items) {
    if (it.kind === "paint" || it.kind === "form") out.push(it.box);
    else if (it.kind === "image" || it.kind === "inline") out.push(quadBox(it.quad));
    else if (it.kind === "shading" && it.clip !== null) out.push(it.clip);
  }
  return out; // 상자를 모르는 것(모든 곳 상자)도 남긴다 — obstaclesOf 가 문단 상자와 겹친다고 보고 뺀다
}

export function obstaclesOf(model: PageModel, shape: ParagraphShape, paint: readonly Box4[], annots: readonly Box4[]): Box4[] {
  const own = new Set(shape.geoms.map((g) => g.line.n));
  const boxes = shape.geoms.map((g) => g.line.box);
  const para: Box4 = [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
  const others = model.lines.filter((l) => !own.has(l.n)).map((l) => l.ink);
  return [...others, ...paint, ...annots].filter((b) => !intersects(b, para));
}

export function overlapsOf(grown: readonly Box4[], obstacles: readonly Box4[]): Box4[] {
  return obstacles.filter((o) => grown.some((g) => intersects(g, o)));
}

/**
 * 늘어난 줄이 문단 밖 글 줄과 같은 기준선에 놓여 다시 읽으면 한 줄로 묶이는가(D32): 기준선 차가 BASELINE_TOL_PT 안이고 가로로 LINE_GAP_EM 안에 닿는다.
 * 이런 줄은 겹침 알림으로 받지 않고 거절한다 — 찍은 줄이 제 줄로 다시 읽히는지의 확인(paragraph-verify.ts)이 서지 않는다
 */
export function collides(model: PageModel, shape: ParagraphShape, rows: readonly { readonly x: number; readonly y: number; readonly width: number }[]): boolean {
  const own = new Set(shape.geoms.map((g) => g.line.n)), gap = LINE_GAP_EM * shape.base.sizePt;
  return model.lines.some((l) => {
    if (own.has(l.n)) return false;
    const head = model.read.glyphs[l.first]!, tail = model.read.glyphs[l.last]!;
    return rows.some((r) => Math.abs(head.y - r.y) <= BASELINE_TOL_PT && head.x - gap < r.x + r.width && r.x < tail.x + tail.ax + gap);
  });
}
```

`ScanItem` 의 `box`·`quad`·`clip` 의 실제 타입(`Box`·`Quad` — `redact-scan.ts:16-56`)을 열어 맞춘다(무한 좌표를 "모든 곳"으로 쓰는지 확인 — 그 경우 `intersects` 가 참이 되어 D18 로 빠진다. 시험 하나로 고정: 무한 상자의 칠이 있어도 `overlap` 이 거짓).

`src/engine/paragraph-plan.ts` 를 고친다:

```ts
// originOf: 원본 줄 수를 넘는 줄은 늘어난 자리
function originOf(shape: ParagraphShape, i: number): { readonly x: number; readonly y: number } {
  const g = shape.geoms[i];
  return g === undefined ? grownOrigin(shape, i - shape.geoms.length) : { x: g.left, y: g.y };
}
// planParagraph 의 `if (placed === null) return no("grows");` 자리(rowsOf 는 이제 null 을 내지 않는다):
  const grownBoxes = placed.boxes.slice(shape.geoms.length);
  if (grownBoxes.some((b) => beyondPage(b, model.deps.bounds))) return no("page-end");
  const spans = placed.rows.map((r) => ({ x: r.x, y: r.y, width: r.line.width })); // 찍는 줄 전부(바뀐 줄 + 늘어난 줄)
  const grownRows = spans.slice(spans.length - grownBoxes.length);
  if (collides(model, shape, grownRows)) return no("collides"); // D32
  if (collides(model, shape, spans)) return no("overprint"); // D37 — 원래 줄 자리에 찍는 줄이 같은 기준선의 문단 밖 글과 닿는다
  const clip = clipAt(model.content, model.read.shows[shape.base.show]!.start); // 본뜬 글자 자리의 클립 = 도장이 물려받는 클립(같은 q 안)
  // D34: 찍는 줄의 판정 상자가 클립 사각형 안이어야 한다. 세로는 원래 문단 줄 상자가 이미 나가 있던 만큼만 넓힌다(가로는 넓히지 않는다)
  const own = union(shape.geoms.map((g) => g.line.box));
  const room: Box4 | null = clip.kind === "rect" ? [clip.box[0], Math.min(clip.box[1], own[1]), clip.box[2], Math.max(clip.box[3], own[3])] : null;
  const rowBoxes = placed.rows.map((r) => lineBoxAt(r.x, r.y, r.line.width, shape.base.sizePt));
  if (room !== null ? rowBoxes.some((b) => !rowInClip(room, b, PARAGRAPH_CLIP_TOL_PT)) : clip.kind === "complex" && grownBoxes.length > 0) return no("clipped");
  const overlaps = grownBoxes.length === 0 ? [] : overlapsOf(grownBoxes, obstaclesOf(model, shape, env.paint, env.annots));
// 판정:
  const verdict: ParagraphVerdict = { lines: flow.length, grown: grownBoxes.length, overlap: overlaps.length > 0, ...added };
// 반환의 overlaps: overlaps
```

import 에 `clipAt`·`rowInClip`(`./paragraph-clip.ts`)·`PARAGRAPH_CLIP_TOL_PT` 를 더한다. 클립 모듈:

```ts
// src/engine/paragraph-clip.ts
// 문단의 잘라내기 영역(5단계 D — 개정 1 C2, 계획 D34): 내용의 바이트 자리 offset 에서 걸려 있는 클립을 얻는다(없음 / 사용자 공간 사각 상자 / 그 밖).
// 그림 그리기 목록과 같은 추적기(image-draw-clip.ts ClipTracker — q/Q·re·W·글자 클립)를 쓰고, CTM 은 q/Q/cm 만 따라간다.
// 읽지 못하면(구문 오류·q 중첩 상한) "그 밖"(complex)으로 답한다 — 새 줄을 늘리는 편집만 막힌다(planParagraph).
import type { Box, Matrix } from "../core/coords.ts";
import type { ImageClip } from "../core/image-draw-info.ts";
import { ContentSyntaxError, iterateContentOps } from "./content-tokens.ts";
import { ClipDepthError, ClipTracker } from "./image-draw-clip.ts";
import { numbers } from "./line-cmd.ts";
import { commands } from "./line-glyphs.ts";

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
/** cm 의 뜻: 새 CTM = m × 지금 CTM */
const concat = (m: Matrix, c: Matrix): Matrix =>
  [m[0] * c[0] + m[1] * c[2], m[0] * c[1] + m[1] * c[3], m[2] * c[0] + m[3] * c[2], m[2] * c[1] + m[3] * c[3], m[4] * c[0] + m[5] * c[2] + c[4], m[4] * c[1] + m[5] * c[3] + c[5]];

export function clipAt(content: Uint8Array, offset: number): ImageClip {
  const clip = new ClipTracker(() => "keep");
  let ctm = IDENTITY;
  const stack: Matrix[] = [];
  try {
    for (const op of iterateContentOps(content, { spans: true })) {
      if (op.op === "BI") continue;
      for (const c of commands(op)) {
        if (c.start >= offset) return clip.current().clip;
        clip.op(c.op, c.operands, ctm);
        if (c.op === "q") stack.push(ctm);
        else if (c.op === "Q") ctm = stack.pop() ?? ctm;
        else if (c.op === "cm") { const n = numbers(c, 6); if (n !== null) ctm = concat(n as unknown as Matrix, ctm); }
      }
    }
  } catch (e) {
    if (e instanceof ContentSyntaxError || e instanceof ClipDepthError) return { kind: "complex" };
    throw e;
  }
  return clip.current().clip;
}

/** 찍는 줄의 판정 상자 box 가 자리 room 안인가(네 변 모두 — 개정 2 F1). room 은 클립 사각형을, 원래 문단 줄 상자가 이미 세로로 나가 있던 만큼만 넓힌 것이다(planParagraph) */
export const rowInClip = (room: Box, box: Box, tol: number): boolean =>
  box[0] >= room[0] - tol && box[2] <= room[2] + tol && box[1] >= room[1] - tol && box[3] <= room[3] + tol;
```

`ClipTracker` 의 생성자·`op`·`current` 의 실제 꼴(`src/engine/image-draw-clip.ts`)과 `ImageClip`(`src/core/image-draw-info.ts`)을 열어 맞춘다 — 사본에서는 위 코드가 타입 오류 없이 돌았다. 도장은 본뜬 글자와 같은 `q` 안(마지막 줄 블록의 ET 뒤)에 놓이므로 본뜬 글자 자리의 클립을 도장의 클립으로 본다 — 마지막 줄의 블록이 본뜬 글자와 다른 클립 세대에 있으면 `shapeOf` 가 이미 `mixed` 로 거절한다(과제 1 — 줄마다 클립 세대가 같아야 사슬에 든다). 사각형이 아닌 클립(`complex`)은 원래 줄이 보이던 자리 안에서만 받는다(줄 수가 늘지 않는 편집) — 원래 줄보다 길어진 줄이 잘릴 수 있다는 것은 알려진 한계(위험 15)이고 `verify:paragraphs` 의 "찍은 줄 상자마다 잉크" 확인이 표본에서 잡는다.

**개정 2(F1)**: 클립 판정은 기준선이 아니라 줄의 **판정 상자**(`lineBoxAt` — 기준선 아래 0.22em·위 여백 포함)를 네 변 모두 본다. 세로 자리만 원래 문단 줄 상자(`own`)까지 넓힌다 — 원래 줄이 이미 클립 밖으로 나가 있던 만큼은 새 줄도 나가도 된다(그보다 더 나가면 `clipped`). 시험 둘을 더했다: 일부만 걸친 줄(가로로 오른쪽이 넘침 / 기준선은 안이나 상자 아래가 넘침), 원래 줄이 이미 나가 있던 만큼은 받는다. 사본에서 과제 8 의 시험 12개가 통과했다.

과제 7 의 시험에서 `grows` 를 기대하던 단언은 "받아지고 `verdict.grown === 1`"(쪽 여유가 있는 문서이므로 — 사본에서 확인한 값)로 바꾼다 — 의도한 변화다. 늘어난 첫 줄의 폭은 본문 폭으로 나눈 것이다(`flowParagraph` 가 둘째 줄부터 본문 폭을 쓴다).

- [ ] **Step 4: 통과 확인** — Run: `node --test src/engine/paragraph-grow.test.ts src/engine/paragraph-plan.test.ts` / Expected: PASS

- [ ] **Step 5: 커밋한다**

Run: `npm test 2>&1 | tail -6 && npm run typecheck`

```bash
git add src/engine/paragraph-grow.ts src/engine/paragraph-grow.test.ts src/engine/paragraph-clip.ts src/engine/paragraph-plan.ts src/engine/paragraph-plan.test.ts
git commit -m "문단 줄 늘리기·쪽 끝 거절·겹침 알림 — 5단계 D 과제 8"
```

---

### Task 9: 엔진 — 함께 계산(`computeLines`)·새 글자 글꼴 길·쓰기·검사 6

**Files:**
- Create: `src/engine/paragraph-apply.ts`(함께 계산 — Step 3), `src/engine/paragraph-env.ts`(판정의 재료와 요청 쪽 도우미 `planEnvOf`·`NO_ENV`·`safeScan`·`withParagraphNeeds`·`avoidImagesWithParagraphs` — Step 6. 개정 2 F10: `paragraph-apply.ts` 에 두면 120줄을 넘는다)
- Modify(걸이만): `src/engine/redact-lines.ts`(`redactedOn`), `src/engine/line-glyph-plan.ts:60-103`(모으기 걸이), `src/engine/line-requests.ts`(`computeRaw`·`computeLines`·`Computed`), `src/engine/text-edit-write.ts:57-80`(`PageEditTarget`·`pageEditTargets`)·`:152-163`(`planTarget`)·`:207-223`(`writePageEdits`)·`:231-239`(`lineInfoFor`), `src/engine/page-edit-write.ts:59-87`
- Test: `src/engine/paragraph-apply.test.ts`, `src/engine/paragraph-write.test.ts`

**먼저 읽는다:** `src/engine/line-requests.ts` 의 `computeRaw`·`computeLines`(그림 패치를 피하는 `avoidImages` 를 부르는 꼴)·`displaces`, `src/engine/line-glyph-plan.ts` 전체, `src/engine/text-edit-write.ts` 전체, `src/engine/text-edit-write.test.ts` 의 저장 시험 도우미(문서를 열어 `writeLineEdits` 를 부르는 꼴), 결정 D7·D13·D25, GC16·GC19.

**Interfaces:**
- Consumes: `planParagraph`·`ParagraphInput`·`PlanEnv`(과제 7·8), `applyLineFormats`(`line-format-apply.ts`), `glyphModel`·`collectGlyphNeeds`, `scanPage`·`readImagePage`, `scanBoxes`, `isParagraphEditList`·`toParagraphInput`·`sameParagraphVerdict`.
- Produces:

```ts
// paragraph-apply.ts
export type ParagraphOutcome =
  | { readonly ok: true; readonly verdict: ParagraphVerdict; readonly unchanged: boolean; readonly flow: readonly ParagraphFlowLine[]; readonly overlaps: readonly Box4[]; readonly box: Box4 }
  | ParagraphRefused;
/** 문단마다 새 글자 모으기에 넘길 것(line-glyph-plan.ts 의 걸이) */
export function paragraphNeedEntries(model: PageModel, paragraphs: readonly ParagraphInput[]): NeedEntry[];
/** 줄 편집(줄 번호 차례)과 문단 편집을 함께 계산한다. result 의 outcomes 는 lineEdits 의 차례 그대로, paragraphs 는 받은 차례 그대로 */
export function applyWithParagraphs(model: PageModel, lineEdits: readonly EditInput[], paragraphs: readonly ParagraphInput[], env: PlanEnv):
  { readonly result: ApplyResult; readonly paragraphs: readonly ParagraphOutcome[] };
// line-glyph-plan.ts
export interface NeedEntry { readonly key: number; readonly font?: LineFontChoice; readonly chars: readonly { readonly base: Glyph; readonly char: string }[]; readonly lineGlyphs: readonly Glyph[] }
glyphModel(model, edits, page, extra?: readonly NeedEntry[])   // needs·slots 의 열쇠는 줄 편집이면 줄 번호, 문단이면 key(= lines[0])
// line-requests.ts
computeLines(lines, index, edits, images?, paragraphs?: readonly ParagraphInput[], redactions?: readonly Box[]): Promise<Computed>   // redactions = 그 쪽의 적용된 가리기 사각형(D35) — 문단이 있을 때만 쓴다
Computed.paragraphs: readonly ParagraphOutcome[]      // 문단이 없으면 빈 배열
// text-edit-write.ts
PageEditTarget.paragraphs: readonly ParagraphEdit[]
PageEditTarget.redactions: readonly Box[]          // 그 쪽의 적용된 가리기 사각형(appliedOn — D35). 문단이 없으면 쓰지 않는다
// redact-lines.ts(걸이 하나 — 안의 hitLines 를 그대로 쓴다)
/** 적용된 영역에 걸친 줄 번호와 사용자 공간 영역(줄 정보의 redacted 와 같은 판정). 영역이 없으면 빈 것 */
export function redactedOn(lines: SourceLines, index: number, model: PageModel, rects: readonly Box[]): { readonly lines: ReadonlySet<number>; readonly areas: readonly Box[] };
```

- [ ] **Step 1: 함께 계산의 실패하는 시험을 쓴다**

```ts
// src/engine/paragraph-apply.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PageModel } from "./line-apply.ts";
import { groupLines } from "./line-group.ts";
import { applyWithParagraphs } from "./paragraph-apply.ts";
import type { ParagraphInput } from "./paragraph-plan.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const doc = async (body: string) => modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
const input = (m: PageModel, lines: number[], text: string): ParagraphInput => ({ lines, prints: lines.map((n) => m.lines[n]!.print), text });
const FREE = { paint: [], annots: [] };
const TWO = "BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj 0 -40 Td (BBB AAA) Tj 0 -12 Td (CC) Tj ET BT /F1 10 Tf 300 700 Td (ABC) Tj ET";

test("문단 둘과 줄 편집 하나를 함께 계산하면 모두 받아진다", async () => {
  const m = await doc(TWO);
  const line = { line: 4, print: m.lines[4]!.print, text: "CBA" };
  const r = applyWithParagraphs(m, [line], [input(m, [0, 1], "AAA BBB AA"), input(m, [2, 3], "BBB AAA BB")], FREE);
  assert.deepEqual(r.result.outcomes.map((o) => o.ok), [true]);
  assert.deepEqual(r.paragraphs.map((p) => p.ok), [true, true]);
  assert.deepEqual(groupLines(r.result.after, m.deps.rotate).map((l) => l.text).sort(), ["AA", "AAA BBB", "BB", "BBB AAA", "CBA"].sort());
});

test("문단이 없으면 줄 편집만의 계산과 바이트까지 같다(GC16)", async () => {
  const m = await doc(TWO);
  const line = { line: 4, print: m.lines[4]!.print, text: "CBA" };
  const { applyLineFormats } = await import("./line-format-apply.ts");
  const { relayoutLine } = await import("./line-apply.ts");
  assert.deepEqual(applyWithParagraphs(m, [line], [], FREE).result.content, applyLineFormats(m, [line], relayoutLine).content);
});

test("문단의 줄에 줄 편집이 걸려 있으면 그 문단은 taken, 줄 편집은 그대로 받는다", async () => {
  const m = await doc(TWO);
  const r = applyWithParagraphs(m, [{ line: 1, print: m.lines[1]!.print, text: "CC" }], [input(m, [0, 1], "AAA BBB AA")], FREE);
  assert.deepEqual(r.paragraphs, [{ ok: false, reason: "taken", line: 1 }]);
  assert.equal(r.result.outcomes[0]!.ok, true);
});

test("두 문단이 한 줄을 함께 쓰면 뒤 문단이 taken", async () => {
  const m = await doc("BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC AA) Tj 0 -12 Td (BBB) Tj ET");
  const r = applyWithParagraphs(m, [], [input(m, [0, 1], "AAA BBB CC"), input(m, [1, 2], "CCC BB")], FREE);
  assert.deepEqual(r.paragraphs.map((p) => (p.ok ? "ok" : p.reason)), ["ok", "taken"]);
});

test("지우기를 4단계가 거절하면 erase-refused 와 그 줄·까닭, 다른 문단은 그대로 받는다", async () => {
  // 둘째 문단의 지울 줄이 ' 연산자 줄(quote-op)이다
  const m = await doc("BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj 0 -40 Td (BBB AAA) Tj (CC) ' ET");
  const r = applyWithParagraphs(m, [], [input(m, [0, 1], "AAA BBB AA"), input(m, [2, 3], "BBB AAA BB")], FREE);
  assert.equal(r.paragraphs[0]!.ok, true);
  const second = r.paragraphs[1]!;
  assert.ok(!second.ok && second.reason === "erase-refused" && second.line === 3 && second.lineReason !== undefined);
  // 빠진 문단의 줄은 하나도 지워지지 않았다(통째로 — 변이 P-k)
  assert.ok(groupLines(r.result.after, m.deps.rotate).some((l) => l.text === "BBB AAA"));
});

test("그대로인 문단은 unchanged 로 받고 내용을 바꾸지 않는다", async () => {
  const m = await doc(TWO);
  const r = applyWithParagraphs(m, [], [input(m, [0, 1], "AAA BBB CCC")], FREE);
  assert.ok(r.paragraphs[0]!.ok && r.paragraphs[0]!.unchanged);
  assert.equal(r.result.content, m.content);
});

test("까닭을 가른다(D37): 도장 확인이 어긋나면 verify, 지우기 계획의 거절만 erase-refused — line 은 원본 줄 번호", async () => {
  // 찍기 명령 뒤·ET 앞에 cm 이 있어 ET 자리의 CTM 이 본뜬 글자 때와 다르다 → 찍은 글자의 원점이 어긋나 도장 확인이 거절한다
  const m = await doc("BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj 2 0 0 2 0 0 cm ET");
  const r = applyWithParagraphs(m, [], [input(m, [0, 1], "AAA BBB AA")], FREE);
  assert.deepEqual(r.paragraphs, [{ ok: false, reason: "verify", line: 1 }]);
  assert.equal(r.result.content, m.content);
});

test("적용된 가리기 영역에 걸친 줄이 낀 문단은 blocked(redacted)로 빠지고 줄 편집은 그대로 받는다(D35)", async () => {
  const m = await doc(TWO);
  const r = applyWithParagraphs(m, [{ line: 4, print: m.lines[4]!.print, text: "CBA" }], [input(m, [0, 1], "AAA BBB AA")], { ...FREE, redacted: new Set([1]) });
  assert.deepEqual(r.paragraphs, [{ ok: false, reason: "blocked", line: 1, block: "redacted" }]);
  assert.equal(r.result.outcomes[0]!.ok, true);
});

test("새 줄 상자가 적용된 가리기 영역에 닿으면 줄이 걸치지 않아도 blocked(redacted) — 저장 길에서 잘리지 않게(D35)", async () => {
  const m = await doc(TWO);
  const box = m.lines[1]!.box;
  const area = [box[2] + 1, box[1], box[2] + 60, box[3]] as const; // 둘째 줄 오른쪽 빈 자리
  const far = applyWithParagraphs(m, [], [input(m, [0, 1], "AAA BBB AA")], { ...FREE, areas: [[500, 100, 520, 120]] });
  assert.equal(far.paragraphs[0]!.ok, true);
  const near = applyWithParagraphs(m, [], [input(m, [0, 1], "AAA CCC BBB AA")], { ...FREE, areas: [area] });
  assert.deepEqual(near.paragraphs, [{ ok: false, reason: "blocked", line: 0, block: "redacted" }]);
});
```

다섯째 시험의 "지우기를 거절하는 줄"은 구현 전에 스크래치에서 `planLineEdit(m, { line, print, text: "" }, relayoutLine)` 가 실제로 거절하는 짜임을 확인해 고른다(`'` 연산자가 받아지면 과제 2 측정에서 본 거절 까닭 — `ligature`(ToUnicode 가 두 글자인 코드) — 의 줄로 바꾼다). 확인한 짜임만 시험에 적는다.

- [ ] **Step 2: 실패 확인** — Run: `node --test src/engine/paragraph-apply.test.ts` / Expected: FAIL(모듈 없음)

- [ ] **Step 3: 함께 계산을 구현한다**

```ts
// src/engine/paragraph-apply.ts
// 한 쪽의 줄 편집 + 문단 편집을 함께 계산한다(5단계 D — 계획 D7, GC19). 문단마다 계획(planParagraph)을 세워 그 지우기 편집들을 줄 편집과 한 목록으로
// 4단계 길(applyLineFormats — 재시도·서식 단계 포함)에 넣는다. 문단의 편집 가운데 하나라도 거절되면 그 문단 전체를 빼고(erase-refused) 다시 계산한다 —
// 문단은 전부 쓰이거나 전혀 쓰이지 않는다. 차례마다 문단이 하나 이상 빠지므로 (문단 수 + 1)번 안에 끝난다.
import type { ParagraphVerdict } from "../core/paragraph-edits.ts";
import type { Box4, ParagraphFlowLine } from "../core/paragraph-info.ts";
import { relayoutLine, type ApplyResult, type PageModel } from "./line-apply.ts";
import { applyLineFormats } from "./line-format-apply.ts";
import type { NeedEntry } from "./line-glyph-plan.ts";
import type { EditInput } from "./line-plan.ts";
import { intersects } from "./paragraph-grow.ts";
import { planParagraph, type ParagraphInput, type ParagraphPlan, type ParagraphRefused, type PlanEnv } from "./paragraph-plan.ts";
import { shapeOf } from "./paragraph-shape.ts";

export type ParagraphOutcome =
  | { readonly ok: true; readonly verdict: ParagraphVerdict; readonly unchanged: boolean; readonly flow: readonly ParagraphFlowLine[]; readonly overlaps: readonly Box4[]; readonly box: Box4 }
  | ParagraphRefused;

/** 문단의 글자를 새 글자 모으기에 넘긴다: 본뜰 글자는 마지막 줄 첫 글자(planParagraph 와 같다). 꼴이 서지 않는 문단은 넘기지 않는다 */
export function paragraphNeedEntries(model: PageModel, paragraphs: readonly ParagraphInput[]): NeedEntry[] {
  const out: NeedEntry[] = [];
  for (const p of paragraphs) {
    const s = shapeOf(model, p.lines);
    if (!s.ok) continue;
    const lineGlyphs = s.shape.geoms.flatMap((g) => model.read.glyphs.slice(g.line.first, g.line.last + 1));
    out.push({ key: p.lines[0]!, ...(p.font !== undefined ? { font: p.font } : {}), chars: [...new Set(p.text)].map((char) => ({ base: s.shape.base, char })), lineGlyphs });
  }
  return out;
}

const UNCHANGED_BOX: Box4 = [0, 0, 0, 0];
const accepted = (plan: ParagraphPlan | null): ParagraphOutcome =>
  plan === null ? { ok: true, verdict: { lines: 0, grown: 0, overlap: false }, unchanged: true, flow: [], overlaps: [], box: UNCHANGED_BOX }
    : { ok: true, verdict: plan.verdict, unchanged: false, flow: plan.flow, overlaps: plan.overlaps, box: plan.box };

export function applyWithParagraphs(
  model: PageModel, lineEdits: readonly EditInput[], paragraphs: readonly ParagraphInput[], env: PlanEnv,
): { readonly result: ApplyResult; readonly paragraphs: readonly ParagraphOutcome[] } {
  if (paragraphs.length === 0) return { result: applyLineFormats(model, lineEdits, relayoutLine), paragraphs: [] };
  const out: (ParagraphOutcome | undefined)[] = paragraphs.map(() => undefined);
  const plans = new Map<number, ParagraphPlan>();
  const taken = new Set(lineEdits.map((e) => e.line));
  paragraphs.forEach((p, i) => {
    const clash = p.lines.find((n) => taken.has(n));
    if (clash !== undefined) return void (out[i] = { ok: false, reason: "taken", line: clash });
    const r = planParagraph(model, p, env);
    if (!r.ok) return void (out[i] = r);
    for (const n of p.lines) taken.add(n);
    // D35: 새 줄 상자(옛 ∪ 새)가 적용된 가리기 영역에 닿으면 문단 통째로 막는다 — 저장 길의 가리기가 찍은 글을 조용히 자르지 않게
    if (r.plan !== null && env.areas?.some((a) => intersects(r.plan!.box, a)) === true) return void (out[i] = { ok: false, reason: "blocked", line: p.lines[0]!, block: "redacted" });
    if (r.plan === null) out[i] = accepted(null);
    else plans.set(i, r.plan);
  });
  for (;;) {
    const all = [...lineEdits, ...[...plans.values()].flatMap((pl) => pl.edits)].sort((a, b) => a.line - b.line);
    const r = applyLineFormats(model, all, relayoutLine);
    const at = new Map(all.map((e, k) => [e.line, k] as const));
    let dropped = false;
    for (const [i, plan] of [...plans]) {
      const bad = plan.edits.find((e) => r.outcomes[at.get(e.line)!]?.ok !== true);
      if (bad === undefined) continue;
      const o = r.outcomes[at.get(bad.line)!];
      // D37: 도장을 실은 줄이 verify 로 거절되면 도장 확인(원점·상태·다시 묶기)이 어긋난 것 — verify. 그 밖은 지우기 계획의 거절
      const stampFail = bad.stamp !== undefined && o !== undefined && !o.ok && o.reason === "verify";
      out[i] = stampFail ? { ok: false, reason: "verify", line: bad.line } : { ok: false, reason: "erase-refused", line: bad.line, ...(o !== undefined && !o.ok ? { lineReason: o.reason } : {}) };
      plans.delete(i);
      dropped = true;
    }
    if (dropped) continue;
    for (const [i, plan] of plans) out[i] = accepted(plan);
    return { result: { ...r, outcomes: lineEdits.map((e) => r.outcomes[at.get(e.line)!]!) }, paragraphs: out as ParagraphOutcome[] };
  }
}
```

판정이 그대로(`unchanged`)인 문단의 `verdict.lines` 는 0 으로 둔다 — 화면은 `unchanged` 를 먼저 보고 편집을 없앤다(저장되는 값이 아니다).

- [ ] **Step 4: 통과 확인** — Run: `node --test src/engine/paragraph-apply.test.ts` / Expected: PASS(실패 0 — 시험 9개)

- [ ] **Step 5: 새 글자 모으기에 걸이를 건다(글꼴 길 — 10-19)**

`src/engine/line-glyph-plan.ts` 의 `collectGlyphNeeds` 안 `for (const edit of edits) { … }` 몸을 `NeedEntry` 하나를 받는 안쪽 함수로 뽑는다(바뀌는 것은 입력의 꼴뿐이다 — `edit.line` → `entry.key`, `editChars(model, edit)` → `entry.chars`, `lineGlyphs` → `entry.lineGlyphs`, `edit.font` → `entry.font`):

```ts
export interface NeedEntry { readonly key: number; readonly font?: LineFontChoice; readonly chars: readonly { readonly base: Glyph; readonly char: string }[]; readonly lineGlyphs: readonly Glyph[] }

const entryOf = (model: PageModel, edit: EditInput): NeedEntry => {
  const line = model.lines[edit.line];
  return { key: edit.line, ...(edit.font !== undefined ? { font: edit.font } : {}), chars: [...editChars(model, edit)], lineGlyphs: line === undefined ? [] : model.read.glyphs.slice(line.first, line.last + 1) };
};
// collectGlyphNeeds(model, edits, page, source?, extra: readonly NeedEntry[] = []) — 고리는 [...edits.map((e) => entryOf(model, e)), ...extra] 를 돈다
// glyphModel(model, edits, page, extra: readonly NeedEntry[] = []) — collectGlyphNeeds 에 extra 를 넘긴다
```

`extra` 가 비면 지금과 같은 계산이다(기존 `line-glyph-plan.test.ts` 가 그대로 통과해야 한다). 시험을 더한다(`src/engine/line-glyph-plan.test.ts` — 그 파일의 글꼴 등록 도우미를 쓴다): "문단 항목(`key` = 첫 줄)의 없는 글자가 `needs.get(key)` 에 조각별로 모이고, `font` 를 주면 `ids` 에 그 글자의 글리프 번호가 모인다".

- [ ] **Step 6: `computeLines` 에 문단을 싣는다**

`src/engine/line-requests.ts` — `Computed` 에 `readonly paragraphs: readonly ParagraphOutcome[]` 를 더하고(`view.model === null` 등 일찍 돌아가는 길은 `paragraphs: []`), `computeRaw` 의 끝을 고친다:

```ts
  const sorted = byLine(edits);
  // 5단계 D: 문단의 새 글자도 같은 덮개 모형에 얹는다(문단이 없으면 extra 가 비어 A·B·C 길 그대로)
  const g = await glyphModel(view.model, sorted, glyphPage(lines, index), paragraphNeedEntries(view.model, paragraphs));
  const run = applyWithParagraphs(g.model, sorted, paragraphs, paragraphs.length === 0 ? NO_ENV : planEnvOf(lines, index, view, redactions));
  return { view, result: withNeeds(run.result, sorted, g.needs), added: g.added, slots: g.slots, paragraphs: withParagraphNeeds(run.paragraphs, paragraphs, g.needs) };
```

같은 파일이 120줄을 넘으므로(GC5) 새 도우미는 새 파일 `src/engine/paragraph-env.ts` 에 둔다(`paragraph-apply.ts` 는 함께 계산만 — 개정 2 F10. 머리 주석: "문단 판정의 재료(겹침 장애물·가린 줄)와 줄 요청 쪽 도우미". import: `PlanEnv`·`ParagraphInput`(`./paragraph-plan.ts`), `ParagraphOutcome`(`./paragraph-apply.ts` — 타입만), `scanBoxes`(`./paragraph-grow.ts`), `redactedOn`(`./redact-lines.ts`), `readImagePage`·`scanPage`):

```ts
// src/engine/paragraph-env.ts
/** 겹침 판정의 재료: 그 쪽을 훑은 칠·그림·폼 상자(읽지 못하면 빈 목록 — 겹침을 알리지 못할 뿐 쓰기는 같다)와 주석 상자 */
export function planEnvOf(lines: SourceLines, index: number, view: PageView, redactions: readonly Box[]): PlanEnv {
  const page = readImagePage(lines, index);
  const items = page === null ? "unreadable" : safeScan(page);
  const gone = redactedOn(lines, index, view.model!, redactions); // D35 — 줄 정보의 redacted 와 같은 판정(폼 안 글자 포함)
  return { paint: items === "unreadable" ? [] : scanBoxes(items), annots: view.annots, redacted: gone.lines, areas: gone.areas };
}
export const NO_ENV: PlanEnv = Object.freeze({ paint: [], annots: [] });
/** glyph-missing 으로 거절된 문단에 그 문단의 needs 를 단다(줄 편집의 withNeeds 와 같은 규칙 — 판정의 글자가 needs 에 있을 때만) */
export function withParagraphNeeds(outcomes: readonly ParagraphOutcome[], inputs: readonly ParagraphInput[], needs: ReadonlyMap<number, readonly GlyphNeed[]>): ParagraphOutcome[] {
  return outcomes.map((o, i) => {
    const n = needs.get(inputs[i]!.lines[0]!);
    return !o.ok && o.reason === "glyph-missing" && o.char !== undefined && n !== undefined && n.some((x) => x.chars.includes(o.char!)) ? { ...o, needs: n } : o;
  });
}
```

`safeScan` 은 `scanPage(page.ctx, page.content, page.resources)` 를 `try` 로 감싸 `ContentSyntaxError`·`ClipDepthError`(`image-draw-page.ts:36-39` 가 잡는 것과 같은 둘)를 `"unreadable"` 로 바꾼다. `src/engine/redact-lines.ts` 에 걸이 하나를 더한다(그 파일의 `hitLines`·`userAreas`·`formJudgesOf` 를 그대로 쓴다 — 이름·인자는 파일을 열어 맞춘다):

```ts
/** 적용된 영역에 걸친 줄 번호와 사용자 공간 영역(5단계 D — D35). 줄 정보의 redacted(redactLines)와 같은 판정이다 */
export function redactedOn(lines: SourceLines, index: number, model: PageModel, rects: readonly Box[]): { readonly lines: ReadonlySet<number>; readonly areas: readonly Box[] } {
  if (rects.length === 0) return NOT_REDACTED;
  const areas = userAreas(lines, index, rects);
  return { lines: hitLines(model, areas, formJudgesOf(lines, index, model, areas)), areas };
}
const NOT_REDACTED = Object.freeze({ lines: new Set<number>(), areas: [] });
```

시험 하나(`src/engine/redact-lines.test.ts` — 그 파일의 문서 도우미로): "`redactedOn` 이 답한 줄 번호 = `redactLines` 가 `redacted` 로 덮은 줄 번호". `computeLines(lines, index, edits, images = NO_PATCHES, paragraphs = [], redactions = [])` 는 `paragraphs`·`redactions` 를 `computeRaw` 로 넘기고, 그림 패치를 피하는 길(`avoidImages`)의 다시 계산에도 같은 `paragraphs` 를 넘긴다. 그림 패치와 겹쳐 `image-overlap` 으로 빠진 줄이 문단의 지우기·도장 줄이면 그 문단의 결과를 `{ ok: false, reason: "image-overlap" }` 로 바꾼다 — `avoidImages` 는 줄 편집(요청의 `edits`)만 빼므로, `computeLines` 끝에서 "최종 `result.patches` 가 그림 패치와 겹치는가(`patchesClash`)"를 한 번 더 보고, 겹치면 문단을 뒤에서부터 하나씩 빼며(`image-overlap`) 다시 계산한다(문단 수만큼에서 끝난다). 이 고리도 `paragraph-env.ts` 에 `avoidImagesWithParagraphs(first, compute)` 로 둔다. 시험: 그림 편집 패치가 문단의 ET 자리에 걸친 합성 문서에서 문단이 `image-overlap` 으로 거절되고 줄 편집은 받아진다(`image-edit-overlap.test.ts` 의 패치 짓는 도우미를 쓴다).

- [ ] **Step 7: 쓰기의 실패하는 시험을 쓴다**

`src/engine/paragraph-write.test.ts` — `text-edit-write.test.ts` 의 도우미(문서 바이트 → `openDocument` → `LineShelf` → `writePageEdits`)를 그대로 가져와 쓴다(두 파일이 쓰게 되면 `src/engine/test-support/` 로 옮긴다 — GC5). 시험 일곱:

```ts
test("문단 편집을 쓰면 다시 연 문서의 줄에 다시 나눈 글이 있고, 문단 밖 글자의 원점이 같다", async () => { /* PARA + 꼬리 블록 문서, target.paragraphs = [edit], writePageEdits → 그 잎의 내용을 pageModel 로 다시 읽어 줄 글·꼬리 글자 원점 단언 */ });
test("검사 6: 저장된 판정(verdict)이 다시 계산과 다르면 line-edit-refused(첫 줄·verify)", async () => { /* verdict.lines 를 1 늘린 편집 → assert.rejects(…, (e) => e.code === "line-edit-refused" && e.line.line === 0 && e.line.reason === "verify") */ });
test("문단 편집이 없는 쪽 대상은 지금과 같은 바이트를 쓴다(GC16)", async () => { /* 같은 줄 편집을 paragraphs: [] 로 쓴 결과 == writeLineEdits 결과 */ });
test("적용된 가리기 영역에 걸친 줄이 낀 문단은 저장에서 잘리지 않고 거절된다(D35) — line-edit-refused(문단 첫 줄)", async () => { /* target.paragraphs = [edit], target.redactions = [둘째 줄 상자를 덮는 사각형] → assert.rejects(…, (e) => e.code === "line-edit-refused" && e.line.line === 0); 영역이 문단에서 먼 곳이면 받아지고 바이트가 영역 없을 때와 같다 */ });
test("문단만 있는 쪽에서 조각 이름이 겹치면 name-taken 거절이 문단 첫 줄로 난다(M1 — 던지지 않는다)", async () => { /* 줄 편집 0·문단 1(대체 글꼴로 새 글자), 덧붙일 조각 이름이 이미 쪽 자원에 있는 문서 → line-edit-refused, line === 문단 첫 줄 */ });
test("대체 글꼴로 새 글자를 넣은 문단은 그 줄을 나중에 가리면 저장이 거절되어 새 글자가 부분집합에 남지 않는다(M10)", async () => { /* 위 첫 시험과 같은 문서에 font 를 준 편집 + redactions → 거절(쓰지 않으므로 글꼴도 넣지 않는다) */ });
test("pageEditTargets: 문단 편집만 있는 쪽도 대상이고, 꼴이 틀린 목록은 MALFORMED", async () => { /* state.paragraphEdits = { "s:0": [edit] } → 대상 1, { "s:0": [{ lines: [1] }] } → internal */ });
```

일곱 시험의 몸은 주석의 단언을 그 파일 도우미로 그대로 옮긴 것이다 — 첫 시험의 편집 값은 `{ lines: [0, 1, 2], prints: […원본 지문], text: "AAA BBB CC BB BBB", verdict: { lines: 3, grown: 0, overlap: false } }`, 문서는 과제 7 의 `PARA`.

- [ ] **Step 8: 쓰기에 걸이를 건다**

`src/engine/text-edit-write.ts`:

```ts
// PageEditTarget 에: readonly paragraphs: readonly ParagraphEdit[];
// pageEditTargets: 쪽마다
    const paragraphs = checkParagraphEdits(Object.hasOwn(state.paragraphEdits ?? {}, page) ? state.paragraphEdits[page] : []);
    if (edits.length === 0 && images.length === 0 && paragraphs.length === 0) continue;
    out.push({ page, source: p.source, index: p.sourceIndex, rotation: p.rotation, edits, images, paragraphs, redactions: paragraphs.length === 0 ? [] : appliedOn(state, page).map((r) => r.rect) }); // D35 — app/redact-inputs.ts 가 줄 정보 요청에 싣는 것과 같은 값

/** 문단 편집 목록의 꼴(isParagraphEditList·PARAGRAPH_EDITS_LIMIT). 어긋나면 MALFORMED */
function checkParagraphEdits(v: unknown): readonly ParagraphEdit[] {
  if (!isParagraphEditList(v) || v.length > PARAGRAPH_EDITS_LIMIT) throw new EngineError("internal", MALFORMED_REQUEST_TEXT);
  return v;
}

/** 검사 6(문단): 문단마다 받아졌고, 그대로가 아니고, 판정이 편집 값과 같다. 어긋난 첫 문단의 첫 줄로 거절(D25 — 까닭은 verify) */
function checkParagraphs(target: PageEditTarget, outcomes: readonly ParagraphOutcome[]): void {
  target.paragraphs.forEach((p, i) => {
    const o = outcomes[i];
    if (o === undefined || !o.ok || o.unchanged || !sameParagraphVerdict(o.verdict, p.verdict)) throw refused(target, p.lines[0]!, "verify");
  });
}
```

`planTarget` 은 `target.edits.length === 0` 이어도 문단이 있으면 돈다: `checkEdits` 는 줄 편집이 있을 때만 부르고, `computeLines(lines, target.index, target.edits.map(toLineInput), undefined, target.paragraphs.map(toParagraphInput), target.redactions)` 뒤 `checkOutcomes`(줄) + `checkParagraphs`(문단). `first`(거절에 쓰는 줄)는 `target.edits[0]?.line ?? target.paragraphs[0]!.lines[0]!`. **`attachAdded`(`text-edit-write.ts:172` 언저리)의 `name-taken` 거절도 `target.edits[0]!.line` 을 읽는다 — 같은 `first` 로 바꾼다(개정 1 M1: 문단만 있는 쪽에서 `undefined.line` 으로 던지지 않게).** `grep -n "edits\[0\]" src/engine/text-edit-write.ts src/engine/page-edit-write.ts` 로 남은 곳이 없는지 확인한다. `writePageEdits` 의 `const text = target.edits.length > 0 ? …` 조건을 `target.edits.length > 0 || target.paragraphs.length > 0` 으로, `writeLineEdits` 의 펼침에 `paragraphs: []` 를, `lineInfoFor` 는 줄 편집이 없어도 문단이 있으면 계산하게 고친다. `LineTarget` 을 쓰는 다른 곳(`lineTargets`)은 `grep -n "lineTargets\|LineTarget" src/engine` 로 찾아 문단을 싣는다(가리기 계획의 줄 계산 — `redact-*.ts` 가 `computeLines` 를 직접 부르면 거기에도 `paragraphs` 를 넘긴다: 가린 쪽의 판정이 저장과 같아야 한다).

`src/engine/page-edit-write.ts:76` — `mismatch` 의 거절 줄을 `target.edits[0]?.line ?? target.paragraphs[0]?.lines[0]` 로(둘 다 없으면 그림 거절 그대로). 문단 셈은 과제 11 이 보고에 더한다.

선반 없는 다시 쓰기의 막음: `requireNoLineEdits`(`text-edit-write.ts`)에 `|| hasParagraphEdits(state)` 를 더한다.

- [ ] **Step 9: 통과 확인**

Run: `node --test src/engine/paragraph-write.test.ts src/engine/paragraph-apply.test.ts && npm test 2>&1 | tail -8 && npm run typecheck`
Expected: 실패 0. `PageEditTarget` 을 손으로 짓는 기존 시험이 타입 오류를 내면 `paragraphs: []` 를 더한다(의도한 변화).

- [ ] **Step 10: 커밋한다**

```bash
git add src/engine/paragraph-apply.ts src/engine/paragraph-apply.test.ts src/engine/paragraph-env.ts src/engine/paragraph-write.test.ts src/engine/line-glyph-plan.ts src/engine/line-glyph-plan.test.ts src/engine/line-requests.ts src/engine/text-edit-write.ts src/engine/page-edit-write.ts src/engine/redact-lines.ts src/engine/redact-lines.test.ts
git add <paragraphs: [] 를 더한 기존 시험 파일들>
git commit -m "줄·문단 편집의 함께 계산과 쓰기·검사 6 — 5단계 D 과제 9"
```

- [ ] **Step 11: 받아짐 측정을 쓴다(개정 1 I6 — D39)**

과제 2 의 측정은 후보와 지우기 계획만 잰다. 다시 흘리기가 **끝까지 받아지는 비율**(도장 확인·`unpaintable`·`overprint`·`clipped`·`collides` 포함)은 이 과제의 `computeLines` 가 서야 잴 수 있다 — 화면 과제(12~15)에 들어가기 전에 잰다. 저장과 같은 함수(`computeLines` — GC19)를 부른다.

```js
// scripts/verify/paragraph-accept-child.mjs
// 문서 하나의 문단 후보마다 고친 글 둘(늘림·줄임)을 저장과 같은 함수(computeLines)로 판정해 받아짐·거절 까닭을 센다(5단계 D — 계획 D39). 파싱만(GC18).
// 마지막 줄에 JSON 한 줄. 글은 싣지 않는다(GC20).
import { readFileSync } from "node:fs";

const job = JSON.parse(process.argv[2]);
const { openDocument } = await import("../../src/engine/open.ts");
const { LineShelf } = await import("../../src/engine/line-shelf.ts");
const { nodeCMapLoader } = await import("./object-session.mjs");
const { chainAt } = await import("../../src/engine/paragraph-chain.ts");
const { shapeOf } = await import("../../src/engine/paragraph-shape.ts");
const { computeLines } = await import("../../src/engine/line-requests.ts");
const { cleanParagraphText, joinLines } = await import("../../src/core/paragraph-join.ts");
const out = (r) => process.stdout.write(`${JSON.stringify(r)}\n`);

let doc;
try {
  doc = await openDocument(new Uint8Array(readFileSync(job.path)), undefined);
} catch (e) {
  out({ skip: `열지 못함(${e instanceof Error ? e.message : e})` });
  process.exit(0);
}
const lines = await new LineShelf(nodeCMapLoader).of("accept", doc);
await lines.builder.finish(); // 함정: 이 줄이 없으면 찍힌 글자 집합이 비어 모든 글자가 glyph-missing 이 된다(line-requests.ts 의 finishSet 과 같은 일)
/** 고친 글 둘: 첫 낱말을 한 번 더(늘림 — 줄이 밀린다) / 마지막 낱말을 뺀다(줄임). 낱말이 하나뿐이면 null */
const variants = (text) => {
  const words = text.split(" ");
  return words.length < 2 ? null : { longer: [words[0], ...words].join(" "), shorter: words.slice(0, -1).join(" ") };
};
const tally = () => ({ tried: 0, accepted: 0, grown: 0, overlap: 0, unchanged: 0, why: {}, errors: 0 });
const total = { candidates: 0, shapeRefused: {}, longer: tally(), shorter: tally() };
const pageLimit = Math.min(doc.pages.length, job.pages);
for (let i = 0; i < pageLimit; i++) {
  const m = (await lines.page(i)).model;
  if (m === null) continue;
  const seen = new Set();
  for (const l of m.lines) {
    if (l.block !== null) continue;
    const chain = chainAt(m, l.n);
    if (chain.length < 2 || seen.has(chain.join(","))) continue;
    seen.add(chain.join(","));
    total.candidates++;
    const shape = shapeOf(m, chain);
    if (!shape.ok) { total.shapeRefused[shape.reason] = (total.shapeRefused[shape.reason] ?? 0) + 1; continue; }
    const v = variants(cleanParagraphText(joinLines(chain.map((n) => m.lines[n].text))).text);
    if (v === null) continue;
    for (const kind of ["longer", "shorter"]) {
      const t = total[kind];
      t.tried++;
      try { // 후보 하나의 오류가 문서 전체를 죽이지 않는다
        const r = await computeLines(lines, i, [], undefined, [{ lines: chain, prints: chain.map((n) => m.lines[n].print), text: v[kind] }]);
        const o = r.paragraphs[0];
        if (o.ok && o.unchanged) t.unchanged++;
        else if (o.ok) { t.accepted++; if (o.verdict.grown > 0) t.grown++; if (o.verdict.overlap) t.overlap++; }
        else { const key = o.lineReason === undefined ? o.reason : `${o.reason}:${o.lineReason}`; t.why[key] = (t.why[key] ?? 0) + 1; }
      } catch { t.errors++; }
    }
  }
}
out({ total, pages: pageLimit });
```

```js
// scripts/verify/paragraph-accept.mjs
// 받아짐 측정(5단계 D 과제 9 — 계획 D39): 표본 문서의 문단 후보 → 다시 흘리기 판정의 받아짐 비율과 거절 까닭 분포. 문서마다 자식 프로세스, 한 번에 하나.
//   node scripts/verify/paragraph-accept.mjs   → verification-out/stage5d/paragraph-accept-<이름>.json·.md
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CHILD_LIMITS, OUT, SAMPLES, lastJsonLine, localDate } from "./common.mjs";
import { runWatched } from "./proc.mjs";
import { reportStem } from "./redact-report-stem.mjs";

const { PARAGRAPH_ACCEPT_PAGES } = await import("../../src/core/paragraph-limits.ts");
const pct = (a, b) => (b === 0 ? "측정 0" : `${((a / b) * 100).toFixed(1)}%`);
const dir = join(OUT, "stage5d");
mkdirSync(dir, { recursive: true });
const files = existsSync(SAMPLES) ? readdirSync(SAMPLES).filter((f) => f.toLowerCase().endsWith(".pdf")).sort() : [];
const docs = [];
const sum = { candidates: 0, shapeRefused: {}, longer: { tried: 0, accepted: 0, grown: 0, overlap: 0, unchanged: 0, why: {}, errors: 0 }, shorter: { tried: 0, accepted: 0, grown: 0, overlap: 0, unchanged: 0, why: {}, errors: 0 } };
const addWhy = (to, from) => { for (const [k, n] of Object.entries(from)) to[k] = (to[k] ?? 0) + n; };
for (const f of files) { // 하나씩(메모리)
  const path = join(SAMPLES, f);
  if (statSync(path).size > CHILD_LIMITS.maxBytes) { docs.push({ name: f, skip: "크기 한도" }); continue; }
  const run = await runWatched(process.execPath, [join(import.meta.dirname, "paragraph-accept-child.mjs"), JSON.stringify({ path, pages: PARAGRAPH_ACCEPT_PAGES })], { timeoutMs: CHILD_LIMITS.baseTimeoutMs * 2, rssLimitBytes: CHILD_LIMITS.engineRss });
  const r = run.timedOut || run.rssExceeded ? { skip: run.timedOut ? "시간 초과" : "RSS 한도" } : lastJsonLine(run.stdout) ?? { skip: "출력 없음" };
  docs.push({ name: f, ...(r.skip ? { skip: r.skip } : { total: r.total, pages: r.pages }) });
  if (r.skip) { console.log(`${f}\tSKIP ${r.skip}`); continue; }
  sum.candidates += r.total.candidates;
  addWhy(sum.shapeRefused, r.total.shapeRefused);
  for (const kind of ["longer", "shorter"]) {
    for (const k of ["tried", "accepted", "grown", "overlap", "unchanged", "errors"]) sum[kind][k] += r.total[kind][k];
    addWhy(sum[kind].why, r.total[kind].why);
  }
  console.log(`${f}\t후보 ${r.total.candidates} · 늘림 ${r.total.longer.accepted}/${r.total.longer.tried} · 줄임 ${r.total.shorter.accepted}/${r.total.shorter.tried}`);
}
if (sum.longer.tried + sum.shorter.tried === 0) { console.error("판정한 후보가 0 건이다 — 측정하지 못했다(GC17)"); process.exit(1); }
const skipped = docs.filter((d) => d.skip);
const sorted = (why) => Object.entries(why).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(" · ") || "없음";
const row = (name, t) => `- ${name}: 받아짐 ${t.accepted}/${t.tried} (${pct(t.accepted, t.tried)}) — 줄이 늘어난 것 ${t.grown}, 겹침 알림 ${t.overlap}, 그대로 ${t.unchanged}, 던진 것 ${t.errors} / 거절: ${sorted(t.why)}`;
const collides = (sum.longer.why.collides ?? 0) + (sum.shorter.why.collides ?? 0);
const stem = reportStem({ dir, date: localDate(), only: null, name: null, time: null, exists: existsSync, prefix: "paragraph-accept" });
writeFileSync(join(dir, `${stem}.json`), `${JSON.stringify({ pagesPerDoc: PARAGRAPH_ACCEPT_PAGES, sum, docs }, null, 2)}\n`);
writeFileSync(join(dir, `${stem}.md`), [
  `# 문단 다시 흘리기 받아짐 측정 — ${localDate()}`, "",
  ...(skipped.length > 0 ? [`**빠진 문서 ${skipped.length}개**(아래 수치의 분모에 없다): ${skipped.map((d) => `${d.name}(${d.skip})`).join(", ")}`, ""] : []),
  `- 문서 ${docs.length - skipped.length}개(문서마다 앞 ${PARAGRAPH_ACCEPT_PAGES}쪽) · 후보 ${sum.candidates} · 꼴에서 막힌 것: ${sorted(sum.shapeRefused)}`,
  row("늘림(첫 낱말을 한 번 더)", sum.longer),
  row("줄임(마지막 낱말을 뺌)", sum.shorter),
  `- 늘리기가 아래 글과 같은 기준선에 놓여 막힌 것(collides — D32): ${collides}/${sum.longer.tried + sum.shorter.tried} (${pct(collides, sum.longer.tried + sum.shorter.tried)})`, "",
].join("\n"));
console.log(`늘림 ${pct(sum.longer.accepted, sum.longer.tried)} · 줄임 ${pct(sum.shorter.accepted, sum.shorter.tried)} → verification-out/stage5d/${stem}.md`);
```

`src/core/paragraph-limits.ts` 에 `/** 받아짐 측정이 문서마다 보는 쪽 수(앞에서부터 — D39) */ export const PARAGRAPH_ACCEPT_PAGES = 30;` 를 더한다. `common.mjs`·`proc.mjs`·`redact-report-stem.mjs` 의 내보내기 이름은 과제 2 의 측정 스크립트가 쓰는 것과 같다(과제 2 에서 맞춘 꼴을 따른다).

- [ ] **Step 12: 받아짐 측정을 한 번 돌리고 원장에 남긴다(무거운 검증 — GC13: 다른 검증이 없는지 먼저 본다)**

Run: `pgrep -fl "perf-stage4|verify-|decode-record|redact-mutations|form-mutations|paragraph-mutations|paragraph-measure|paragraph-accept"; caffeinate -i /usr/bin/time -l node scripts/verify/paragraph-accept.mjs 2>&1 | tail -20`
Expected: 문서마다 한 줄, 끝에 `늘림 NN.N% · 줄임 NN.N% → verification-out/stage5d/paragraph-accept-….md`. 판정한 후보가 0 이면 실패로 끝난다.

보고서의 네 줄(늘림·줄임·`collides` 비율·빠진 문서)을 진행 원장(`.superpowers/sdd/2026-12-30-stage5d-paragraph-edit/progress.md`)의 이 과제 항목과 과제 보고에 **그대로** 옮긴다. 판정은 조정자가 한다 — 이 과제는 수치만 낸다. 다만 다음은 보고 머리에 따로 적는다: ① 거절 까닭에 `verify`·`erase-refused:verify` 가 한 건이라도 있으면 그 문서 이름·쪽(도장 확인이 실제 문서에서 서지 않는 꼴 — 원인을 한 줄로) ② `unpaintable`·`clipped`·`overprint` 의 건수 ③ 던진 것(`errors`)이 0 이 아니면 그 문서 ④ 사전 검토의 표본 탐침(12개 문서 260 후보 가운데 173 받아짐)과 크게 다르면 그 차이.

- [ ] **Step 13: 측정 스크립트를 커밋한다**

```bash
git add scripts/verify/paragraph-accept.mjs scripts/verify/paragraph-accept-child.mjs src/core/paragraph-limits.ts
git commit -m "문단 다시 흘리기 받아짐 측정 — 5단계 D 과제 9"
```

---

### Task 10: 프로토콜 — `paragraph-candidate`·`paragraph-judge`, 줄 요청의 `paragraphs`

**Files:**
- Create: `src/engine/paragraph-requests.ts`
- Modify: `src/engine/protocol.ts:66`·`:287-296`·`:325-345`, `src/engine/session.ts:281-323`(분배), `src/engine/client.ts:81-107`·`:336-345`, `src/engine/line-requests.ts`(`runLineInfo`·`runLineJudge`·`displaces`), `src/engine/line-apply.ts:165-197`(`linePageInfo` 는 고치지 않고 결과를 감싼다), `src/core/line-info.ts`(`LineInfo.paragraph?`·`LinePageInfo.paragraphs?`), 워커 경계의 응답 꼴 검사(`grep -n "line-judge" src/app/engine-connection.ts src/engine/*.ts` 로 찾는다), `scripts/verify/object-session.mjs`
- Test: `src/engine/paragraph-requests.test.ts`, `src/engine/client.test.ts`(새 메서드 둘)

**먼저 읽는다:** `src/engine/line-requests.ts:150-204`, `src/engine/protocol.ts:255-350`, `src/engine/session.ts` 의 분배·취소(줄 요청이 취소 가능한 요청 목록에 드는 자리), `src/engine/client.ts` 의 `lineJudge` 구현(보내기 감싸기·`signal`), 줄 요청 시험(`src/engine/line-requests.test.ts`)의 세션 짓는 도우미.

**Interfaces:**
- Consumes: `computeLines(…, paragraphs)`·`Computed.paragraphs`, `chainAt`, `plainLine`, 과제 3 의 타입.
- Produces:

```ts
// protocol.ts
export interface ParagraphEditInput { readonly lines: readonly number[]; readonly prints: readonly string[]; readonly text: string; readonly font?: LineFontChoice }
| { id: number; type: "paragraph-candidate"; sourceId: string; index: number; line: number; redactions?: readonly Box[] }   // redactions = 그 쪽의 적용된 가리기 사각형(줄 정보 요청과 같은 선택 필드 — D35)
| { id: number; type: "paragraph-judge"; sourceId: string; index: number; edit: ParagraphEditInput; others: readonly ParagraphEditInput[]; lines: readonly LineEditInput[]; images?: readonly ImageEditInput[]; redactions?: readonly Box[] }
// 줄 요청 넷(line-info·line-judge·line-replace·image-judge)에 선택 필드: paragraphs?: readonly ParagraphEditInput[]
// 개정 2 F4: 문단을 싣는 요청은 적용된 가리기 영역도 싣는다 — line-info·line-replace 는 이미 redactions? 가 있다(확인함). 없는 둘에 더한다:
//   line-judge 에 redactions?: readonly Box[] / ImageJudgeRequestBody 에 readonly redactions?: readonly Box[]
| { id: number; ok: true; type: "paragraph-candidate"; result: ParagraphCandidate }
| { id: number; ok: true; type: "paragraph-judge"; result: ParagraphJudgement }
// client.ts
paragraphCandidate(sourceId: SourceId, index: number, line: number, signal?: AbortSignal, redactions?: readonly Box[]): Promise<ParagraphCandidate>;
paragraphJudge(sourceId: SourceId, index: number, edit: ParagraphEditInput, others: readonly ParagraphEditInput[], lines: readonly LineEditInput[], signal?: AbortSignal, images?: readonly ImageEditInput[], redactions?: readonly Box[]): Promise<ParagraphJudgement>;
lineInfo(…기존 인자, paragraphs?: readonly ParagraphEditInput[]) — 맨 끝 선택 인자
lineJudge(sourceId, index, edit, others, signal?, images?, paragraphs?: readonly ParagraphEditInput[], redactions?: readonly Box[]) — 끝의 두 선택 인자(개정 2 F4)
// core/paragraph-info.ts(개정 2 F14 — 과제 3 의 파일에 더한다)
export const PARAGRAPH_REFUSALS: readonly ParagraphRefusal[];   // 값 목록 — 빠진 까닭이 있으면 타입 오류(PARAGRAPH_REFUSALS_COMPLETE)
export const isParagraphRefusal: (v: unknown) => v is ParagraphRefusal;
// paragraph-requests.ts
export function checkParagraphs(v: unknown): readonly ParagraphEditInput[];        // 꼴·수·줄 겹침 — 어긋나면 MALFORMED
export function optionalParagraphs(v: unknown): readonly ParagraphEditInput[];     // undefined → []
export async function runParagraphCandidate(held: Held, req): Promise<SessionReply>;
export async function runParagraphJudge(held: Held, req): Promise<SessionReply>;
export function paragraphInfos(inputs: readonly ParagraphEditInput[], outcomes: readonly ParagraphOutcome[]): ParagraphInfo[];
// core/line-info.ts
LineInfo.paragraph?: number            // 이 줄이 든 문단 편집의 첫 줄 번호(문단 편집에 든 줄에만)
LinePageInfo.paragraphs?: readonly ParagraphInfo[]   // 그 쪽의 받아진 문단 편집(없으면 키가 없다)
```

- [ ] **Step 1: 실패하는 시험을 쓴다**

`src/engine/paragraph-requests.test.ts` — `line-requests.test.ts` 의 세션 도우미(문서 바이트로 세션을 열고 요청을 보내 응답을 받는 함수)를 쓴다. 문서는 과제 9 의 `TWO`(문단 둘 + 떨어진 한 줄). 시험:

```ts
test("paragraph-candidate: 누른 줄의 사슬을 답한다, 혼자인 줄은 shape, 막힌 줄은 blocked 와 까닭", async () => {
  // line 0 → { chain: [0, 1], refusal: null } / line 4(떨어진 한 줄) → { chain: [4], refusal: "shape" } / 없는 줄 99 → { chain: [], refusal: "shape" }
});
test("paragraph-judge: 받아지면 판정·다시 나눈 줄·상자, 그대로면 unchanged", async () => {
  // edit = [0,1] "AAA BBB AA" → ok, verdict.lines 2, flow 글 ["AAA BBB", "AA"], unchanged false
  // edit = [0,1] "AAA BBB CCC" → ok, unchanged true
});
test("paragraph-judge: 이미 받은 줄 편집의 줄을 쓰면 taken, 이미 받은 문단을 밀어내면 conflict", async () => {
  // lines: [{ line: 1, … text: "CC" }], edit [0,1] → { ok: false, reason: "taken", line: 1 }
  // others: [문단 [2,3]], edit 가 같은 ET 자리에서 others 를 거절되게 만드는 경우는 합성하기 어렵다 — displaces 의 문단 가지를 단위 시험으로:
  //   paragraphDisplaces(withNew, withoutNew) 가 "새 편집 없이 받아지던 다른 문단이 함께면 거절"일 때만 참
});
test("paragraph-judge: 꼴이 틀리면 MALFORMED(줄 하나·지문 수 다름·정리되지 않은 글·others 와 줄 겹침·수 상한)", async () => { /* 다섯 요청 모두 internal */ });
test("paragraph-judge: 빈 글은 던지지 않고 empty 로 거절한다(D36)", async () => { /* edit [0,1] text "" → { ok: false, reason: "empty" } */ });
test("가린 줄이 낀 문단은 후보도 판정도 거절한다(D35)", async () => {
  // redactions = [둘째 줄(줄 1)의 상자를 덮는 쪽 좌표 사각형]
  // paragraph-candidate line 0 → { chain: [], refusal: "blocked", block: "redacted" }
  // paragraph-judge edit [0,1] "AAA BBB AA" → { ok: false, reason: "blocked", line: 1, block: "redacted" }
  // 같은 요청을 redactions 없이 → 받아진다
});
test("고친 문단을 가리면 줄 정보에 그 문단의 글이 없다(D35)", async () => {
  // line-info paragraphs: [[0,1] "AAA BBB AA"], redactions: [줄 1 을 덮는 사각형] → info.paragraphs 가 없거나 비어 있고(키 없음), 줄 1 은 block "redacted"·text "",
  // 응답을 JSON 으로 적은 글에 "AAA BBB" 의 다시 나눈 글("AA" 한 줄짜리 flow)이 없다. 문단의 다른 줄(줄 0)에는 paragraph 가 달리지 않는다
});
test("line-info: paragraphs 를 실으면 문단에 든 줄에 paragraph 가, 쪽에 paragraphs 가 온다. 싣지 않으면 키가 없다(GC16)", async () => {
  // paragraphs: [[0,1] "AAA BBB AA"] → info.lines 의 줄 0·1 에 paragraph === 0, info.paragraphs[0].flow 글 ["AAA BBB", "AA"]
  // paragraphs 없이 → 응답을 JSON 으로 적은 글에 "paragraph" 가 없다
});
test("line-judge: paragraphs 에 든 줄의 줄 편집은 conflict", async () => { /* edit.line = 1, paragraphs = [[0,1] …] → { ok: false, reason: "conflict" } */ });
test("line-judge·image-judge: 가린 문단이 있는 쪽은 redactions 를 실어야 저장과 같은 계산이다(F4 — GC19)", async () => {
  // line-judge edit = 줄 4 "CBA", paragraphs = [[0,1] "AAA BBB AA"], redactions = [줄 1 을 덮는 사각형] → 줄 편집은 받아진다(가린 문단은 함께 계산에서 blocked 로 빠져 밀어내지 않는다)
  // 같은 요청에서 redactions 를 빼면 문단이 받아진 것으로 계산된다 — 두 요청의 computeLines 결과(문단 outcome)가 다르다는 것을 runLineJudge 가 부르는 계산으로 단언한다
  // image-judge 도 같은 두 요청(redactions 있음/없음)이 꼴 검사를 지난다(MALFORMED 아님)
});
```

주석으로 적은 요청·기대를 그 파일 도우미로 그대로 옮겨 쓴다(값은 주석의 것).

- [ ] **Step 2: 실패 확인** — Run: `node --test src/engine/paragraph-requests.test.ts` / Expected: FAIL

- [ ] **Step 3: 요청을 구현한다**

```ts
// src/engine/paragraph-requests.ts
// 문단 요청(5단계 D — 계획 D7·D31): 후보(paragraph-candidate)와 판정(paragraph-judge), 줄 요청이 싣는 paragraphs 의 꼴 검사, 줄 정보에 다는 문단 정보.
// 판정은 저장과 같은 함수(computeLines)로 그 쪽의 줄·문단·그림 편집을 함께 계산한다(GC19). 새 문단이 이미 받은 편집을 밀어내면 conflict.
import { isLineFontChoice } from "../core/glyph-font-key.ts";
import type { LineInfo, LinePageInfo } from "../core/line-info.ts";
import type { ParagraphCandidate, ParagraphInfo, ParagraphJudgement } from "../core/paragraph-info.ts";
import { cleanParagraphText } from "../core/paragraph-join.ts";
import { MAX_PARAGRAPH_CHARS, PARAGRAPH_EDITS_LIMIT, PARAGRAPH_MAX_LINES, PARAGRAPH_MIN_LINES } from "../core/paragraph-limits.ts";
import { imagePatchesFor } from "./image-edit-page.ts";
import { LINE_PRINT_MAX } from "./line-limits.ts";
import { checkEdits, computeLines, isIndex, isRecord, linesOf, malformed, optionalImages, type Computed } from "./line-requests.ts";
import type { ParagraphOutcome } from "./paragraph-apply.ts";
import { chainAt } from "./paragraph-chain.ts";
import { plainLine } from "./paragraph-shape.ts";
import { optionalRedactions } from "./redact-areas.ts";
import { redactedOn } from "./redact-lines.ts";
import type { EngineRequest, ParagraphEditInput } from "./protocol.ts";
import type { Held, SessionReply } from "./session.ts";

function isParagraph(v: unknown): v is ParagraphEditInput {
  if (!isRecord(v) || !Array.isArray(v["lines"]) || !Array.isArray(v["prints"]) || typeof v["text"] !== "string") return false;
  const lines = v["lines"] as unknown[], prints = v["prints"] as unknown[], text = v["text"];
  if (lines.length < PARAGRAPH_MIN_LINES || lines.length > PARAGRAPH_MAX_LINES || prints.length !== lines.length) return false;
  if (!lines.every(isIndex) || new Set(lines).size !== lines.length || !prints.every((p) => typeof p === "string" && p.length <= LINE_PRINT_MAX)) return false;
  if (text.length > MAX_PARAGRAPH_CHARS || cleanParagraphText(text).text !== text) return false; // 빈 글은 꼴은 맞다 — planParagraph 가 empty 로 거절한다(D36). 앱은 정리한 글만 보낸다
  return !Object.hasOwn(v, "font") || isLineFontChoice(v["font"]);
}

export function checkParagraphs(v: unknown): readonly ParagraphEditInput[] {
  if (!Array.isArray(v) || v.length > PARAGRAPH_EDITS_LIMIT || !v.every(isParagraph)) throw malformed();
  const all = v.flatMap((p) => p.lines);
  if (new Set(all).size !== all.length) throw malformed();
  return v;
}
export const optionalParagraphs = (v: unknown): readonly ParagraphEditInput[] => (v === undefined ? [] : checkParagraphs(v));

export async function runParagraphCandidate(held: Held, req: Extract<EngineRequest, { type: "paragraph-candidate" }>): Promise<SessionReply> {
  if (!isIndex(req.line)) throw malformed();
  const redactions = optionalRedactions(req.redactions);
  const lines = await linesOf(held, req, true);
  const view = await lines.page(req.index);
  let result: ParagraphCandidate;
  const line = view.model?.lines[req.line];
  if (view.duplicate || view.model === null || line === undefined) result = { chain: [], refusal: view.duplicate ? "blocked" : "shape" };
  else if (line.block !== null) result = { chain: [], refusal: "blocked", block: line.block };
  else {
    const plain = plainLine(view.model, line);
    const chain = plain === "ok" ? chainAt(view.model, req.line) : [];
    const gone = redactedOn(lines, req.index, view.model, redactions).lines; // D35 — 줄 정보의 redacted 와 같은 판정
    if (gone.has(req.line) || chain.some((n) => gone.has(n))) result = { chain: [], refusal: "blocked", block: "redacted" };
    else result = { chain, refusal: plain !== "ok" ? (plain === "blocked" ? "blocked" : plain) : chain.length < PARAGRAPH_MIN_LINES ? "shape" : null };
  }
  return { response: { id: req.id, ok: true, type: "paragraph-candidate", result }, transfer: [] };
}

const toJudgement = (o: ParagraphOutcome): ParagraphJudgement => o;

/** 새 문단이 이미 받은 편집을 밀어내는가(줄 판정의 displaces 와 같은 규칙): 함께면 거절되는 다른 편집이 새 문단 없이는 받아지던 것 */
export function paragraphDisplaces(withNew: Computed, withoutNew: Computed, others: number): boolean {
  const lostLine = withNew.result?.outcomes.some((o, i) => !o.ok && withoutNew.result?.outcomes[i]?.ok === true) ?? false;
  const lostPara = withNew.paragraphs.slice(0, others).some((o, i) => !o.ok && withoutNew.paragraphs[i]?.ok === true);
  return lostLine || lostPara;
}

export async function runParagraphJudge(held: Held, req: Extract<EngineRequest, { type: "paragraph-judge" }>): Promise<SessionReply> {
  const all = checkParagraphs(Array.isArray(req.others) ? [...(req.others as unknown[]), req.edit] : null); // 새 문단은 맨 뒤
  const lineEdits = checkEdits(req.lines);
  const images = optionalImages(req.images);
  const redactions = optionalRedactions(req.redactions);
  const lines = await linesOf(held, req, true);
  const patches = imagePatchesFor(lines, req.index, images);
  const withNew = await computeLines(lines, req.index, lineEdits, patches, all, redactions);
  let judged: ParagraphJudgement;
  if (withNew.view.duplicate) judged = { ok: false, reason: "blocked" };
  else if (withNew.view.model === null) judged = { ok: false, reason: "print-mismatch" };
  else judged = toJudgement(withNew.paragraphs[all.length - 1]!);
  if (judged.ok && !judged.unchanged) {
    const withoutNew = await computeLines(lines, req.index, lineEdits, patches, all.slice(0, -1), redactions);
    if (paragraphDisplaces(withNew, withoutNew, all.length - 1)) judged = { ok: false, reason: "conflict" };
  }
  const slots = withNew.slots.get(req.edit.lines[0]!);
  if (judged.ok && judged.verdict.added !== undefined && slots !== undefined && slots.length > 0) judged = { ...judged, addedSlots: slots };
  return { response: { id: req.id, ok: true, type: "paragraph-judge", result: judged }, transfer: [] };
}

/** 받아진(그대로가 아닌) 문단 편집의 정보 */
export function paragraphInfos(inputs: readonly ParagraphEditInput[], outcomes: readonly ParagraphOutcome[]): ParagraphInfo[] {
  return inputs.flatMap((p, i) => { const o = outcomes[i]; return o !== undefined && o.ok && !o.unchanged ? [{ lines: p.lines, box: o.box, flow: o.flow, verdict: o.verdict }] : []; });
}

/** 줄 정보에 문단을 단다: 문단 편집에 든 줄마다 paragraph(첫 줄 번호), 쪽에 paragraphs. 문단이 없으면 info 그대로(같은 객체 — GC16) */
export function withParagraphInfo(info: LinePageInfo, infos: readonly ParagraphInfo[]): LinePageInfo {
  if (infos.length === 0) return info;
  const first = new Map(infos.flatMap((p) => p.lines.map((n) => [n, p.lines[0]!] as const)));
  const lines = info.lines.map((l): LineInfo => (first.has(l.line) ? { ...l, paragraph: first.get(l.line)! } : l));
  return { ...info, lines, paragraphs: infos };
}
```

`src/engine/line-requests.ts` — `runLineInfo`: `const paragraphs = optionalParagraphs(req.paragraphs);` 를 읽어 `computeLines(…, paragraphs, redactions)` 에 넘기고(**적용 영역을 함께 넘긴다 — D35**: 영역에 걸친 문단은 `blocked(redacted)` 로 거절되어 `paragraphInfos` 에 들지 않는다 → 그 문단의 `flow`(새 줄 글)가 응답에 실리지 않고 그 줄들에 `paragraph` 가 달리지 않는다), `all` 에 `withParagraphInfo(all, paragraphInfos(paragraphs, computed.paragraphs))` 를 건 뒤 지금처럼 `redactLines` 로 덮는다. `runLineJudge`·`line-replace`·`image-judge` 도 같은 `redactions` 를 `computeLines` 에 넘긴다(**개정 2 F4 — 조건이 아니라 늘 한다**: `line-replace` 는 이미 `redactions` 가 있고, `line-judge` 와 `ImageJudgeRequestBody` 에는 선택 필드 `redactions` 를 더해 `optionalRedactions` 로 읽는다. 없으면 빈 목록 — 요청이 지금과 같다. 가린 문단이 있는 쪽의 줄·그림 판정이 그 문단을 받아진 것으로 함께 계산하면 저장(영역을 넣어 계산)과 달라진다 — GC19). `runLineJudge`: `paragraphs` 를 읽어 ① `req.edit.line` 이 어느 문단의 줄이면 곧바로 `{ ok: false, reason: "conflict" }` ② `computeLines`·`displaces` 에 `paragraphs` 를 넘기고, `displaces` 에 "함께면 거절되는 문단이 새 편집 없이는 받아지던 것" 가지를 더한다(`paragraphDisplaces` 와 같은 비교 — 그 함수를 쓴다). `line-replace`·`image-judge` 의 요청 처리(`grep -n "computeLines(" src/engine` 로 부르는 곳을 모두 찾는다)도 `optionalParagraphs(req.paragraphs)` 를 넘긴다. 문단에 든 줄은 찾아 바꾸기의 대상에서 뺀다(그 줄의 바꾸기는 `conflict`).

`linePageInfo` 가 도장이 든 결과(`result.plans` 에 문단의 지우기 계획·도장)를 받을 때의 모습을 시험으로 고정한다(다섯째 시험): 문단에 든 원본 줄의 `LineInfo` 는 그대로 오되(`text` 는 원본 글 — 화면은 `paragraph` 가 있으면 `paragraphs[…].flow` 를 쓴다) 던지지 않고, 문단 밖 줄의 `box`·`text` 는 문단이 없을 때와 같다. 던지거나 달라지면 `linePageInfo` 를 고치지 말고 `runLineInfo` 에서 "문단 밖 줄 정보는 문단 없이 계산한 결과에서, 문단 정보는 문단을 넣은 계산에서" 가져오게 한다(계산 두 번 — 문단이 있는 쪽만).

`src/engine/protocol.ts`·`session.ts`·`client.ts` — Interfaces 그대로 더한다. `session.ts` 분배에 `case "paragraph-candidate": return runParagraphCandidate(held, req);`·`case "paragraph-judge": return runParagraphJudge(held, req);`(줄 요청과 같은 차례·취소 규칙 — `line-judge` 가 드는 취소 가능 요청 목록·다시 열기 뒤 다시 보내기 목록에 둘을 더한다). `client.ts` 의 두 메서드는 `lineJudge` 구현을 본떠 쓴다(글꼴 열쇠를 싣는 요청의 보내기 감싸기를 지난다 — `edit.font`·`others[].font`). 워커 경계의 응답 꼴 검사에 두 응답을 더한다(`ParagraphJudgement` 의 `ok`·`reason` 이 아는 값인지 — `line-judge` 검사를 본뜨되, **까닭의 값 목록은 손으로 쓰지 않고 `isParagraphRefusal`(`core/paragraph-info.ts` 의 `PARAGRAPH_REFUSALS`)을 쓴다** — 개정 2 F14. 후보 응답의 `refusal` 도 `null` 이거나 `isParagraphRefusal`). `scripts/verify/object-session.mjs` 에 `paragraphCandidate`·`paragraphJudge` 세션 메서드를 더한다(`lineJudge` 메서드를 본뜬다).

`src/core/line-info.ts` — `LineInfo` 에 `readonly paragraph?: number;`, `LinePageInfo` 에 `readonly paragraphs?: readonly ParagraphInfo[];`(주석: 5단계 D — 줄 정보 요청이 문단 편집을 실어 올 때만).

- [ ] **Step 4: 통과 확인**

Run: `node --test src/engine/paragraph-requests.test.ts && npm test 2>&1 | tail -8 && npm run typecheck`
Expected: 실패 0. 요청 종류를 세는 시험(`satisfies Record<EngineRequest["type"], …>` 꼴의 표)이 타입 오류를 내면 두 종류를 더한다.

- [ ] **Step 5: 커밋한다**

```bash
git add src/engine/paragraph-requests.ts src/engine/paragraph-requests.test.ts src/engine/protocol.ts src/engine/session.ts src/engine/client.ts src/engine/client.test.ts src/engine/line-requests.ts src/core/line-info.ts scripts/verify/object-session.mjs
git add <워커 경계 검사 파일·요청 종류 표를 고친 파일>
git commit -m "문단 후보·판정 요청과 줄 요청의 문단 싣기 — 5단계 D 과제 10"
```

---
### Task 11: 보고 — 만들기 알림과 내려받기 요약의 문단 갈래

**Files:**
- Create: `src/app/paragraph-summary.ts`(**첫 화면** — 요약 한 줄), `src/app/paragraph-text.ts`(**문단 조각에만** — 문구 표·거절 까닭. 개정 1 I4·D38)
- Modify: `src/engine/build-notices.ts:50`(`BuildNotice`)·`:77`(`BuildDetail`)·`:149`(`EMPTY_DETAIL`)·`:191-230`(`dependentNotices`), `src/app/download-text.ts:105-116`(알림 문구 표)
- Test: `src/app/paragraph-text.test.ts`, `src/app/paragraph-summary.test.ts`, `src/engine/build-notices.test.ts`(더함), `src/app/download-text.test.ts`(더함)

**먼저 읽는다:** 결정 D24, `src/engine/build-notices.ts:191-232`, `src/app/download-text.ts:20-32`·`:100-140`(`summaryLines`·`lineCounts` 가 줄 요약을 짓는 꼴), `src/app/line-text.ts` 의 문구 표 꼴.

**Interfaces:**
- Consumes: `paragraphCounts(state)`(과제 3 — `{ total, fallback, overlap }`), `ParagraphRefusal`.
- Produces:

```ts
// build-notices.ts
BuildNotice 에 "paragraph-edits"
export interface ParagraphEditCounts { readonly total: number; readonly fallback: number; readonly overlap: number }
BuildDetail.paragraphEdits: ParagraphEditCounts      // EMPTY_DETAIL 은 { total: 0, fallback: 0, overlap: 0 }
// app/paragraph-summary.ts(첫 화면 — 내려받기 요약·속성 패널이 쓴다)
export function paragraphSummary(n: ParagraphEditCounts): string;     // 0 인 항목은 뺀다. total 이 0 이면 ""
// app/paragraph-text.ts(문단 조각에만 든다 — 첫 화면의 파일이 값으로 가져오지 않는다. 과제 13 의 빌드 확인이 지킨다)
export const PARAGRAPH_TEXT: { … };                                   // 아래 코드 그대로
/** line = 원본 줄 번호(D37). lines(문단의 줄 번호들)를 주면 erase-refused 를 "문단의 n번째 줄"로 적는다 */
export function paragraphRefusalText(reason: ParagraphRefusal, line?: number, lines?: readonly number[]): string;
```

- [ ] **Step 0: 첫 화면 기준값을 잰다(개정 2 F15 — 문단 코드가 앱·화면에 하나도 없는 지금이 기준이다)**

Run: `npm run build 2>&1 | tail -5 && node -e "import('./scripts/verify/first-screen.mjs').then(async (m) => console.log(await m.firstScreenJs('dist')))"`(그 모듈의 실제 내보내기·인자는 파일을 열어 확인한다)
Expected: 빌드 성공. 나온 첫 화면 JS 크기(바이트·gzip)를 **원장(`progress.md`)에 「첫 화면 기준값(과제 11 시작)」 한 줄로** 적는다 — 과제 13·14·15 의 재기가 이 값과 견준다(옛 커밋을 다시 빌드하지 않는다).

- [ ] **Step 1: 실패하는 시험을 쓴다**

```ts
// src/app/paragraph-text.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { PARAGRAPH_REFUSALS, PARAGRAPH_REFUSALS_COMPLETE, isParagraphRefusal } from "../core/paragraph-info.ts";
import { PARAGRAPH_TEXT, paragraphRefusalText } from "./paragraph-text.ts";

test("paragraphRefusalText: 모든 까닭에 문구가 있고, erase-refused 는 원본 줄 번호를 문단 안 차례(1 부터)로 바꿔 적는다(D37)", () => {
  assert.equal(PARAGRAPH_REFUSALS_COMPLETE, true); // 타입의 까닭이 값 목록에 빠짐없이 있다(빠지면 타입 검사가 먼저 잡는다)
  assert.equal(new Set(PARAGRAPH_REFUSALS).size, PARAGRAPH_REFUSALS.length);
  for (const r of PARAGRAPH_REFUSALS) assert.ok(paragraphRefusalText(r).length > 0, r);
  assert.equal(isParagraphRefusal("clipped"), true);
  assert.equal(isParagraphRefusal("nope"), false);
  assert.equal(paragraphRefusalText("erase-refused", 9, [7, 8, 9]), "문단의 3번째 줄을 고칠 수 없어 문단으로 편집할 수 없습니다.");
  assert.equal(paragraphRefusalText("erase-refused", 9), "문단의 줄 하나를 고칠 수 없어 문단으로 편집할 수 없습니다."); // 줄 목록을 모르면 차례를 적지 않는다
  assert.equal(paragraphRefusalText("erase-refused", 4, [7, 8, 9]), "문단의 줄 하나를 고칠 수 없어 문단으로 편집할 수 없습니다.");
  assert.equal(paragraphRefusalText("empty"), "빈 문단은 쓸 수 없습니다. 줄을 지우려면 줄 편집을 쓰세요.");
  assert.equal(paragraphRefusalText("justified"), "양쪽 맞춤으로 보이는 문단은 다시 흘릴 수 없습니다. 줄 단위로 고치세요.");
  assert.equal(PARAGRAPH_TEXT.finish, "끝내기");
});
```

```ts
// src/app/paragraph-summary.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { paragraphSummary } from "./paragraph-summary.ts";

// 이 시험은 문구 표(paragraph-text.ts)를 가져오지 않는다 — 요약은 첫 화면에, 문구 표는 조각에 든다(D38)
test("paragraphSummary(D24): 0 인 항목은 빼고 가운뎃점으로 잇는다", () => {
  assert.equal(paragraphSummary({ total: 0, fallback: 0, overlap: 0 }), "");
  assert.equal(paragraphSummary({ total: 2, fallback: 0, overlap: 0 }), "다시 흘린 문단 2개");
  assert.equal(paragraphSummary({ total: 3, fallback: 1, overlap: 2 }), "다시 흘린 문단 3개 · 대체 글꼴로 찍은 문단 1개 · 겹침을 알고 적용한 문단 2개");
});
```

요약 시험은 제 파일에 둔다(개정 2 F7) — `paragraph-summary.ts` 만 가져오므로, 요약이 문구 표 없이 선다는 것(D38)도 이 시험이 지킨다. 문구 시험의 까닭 목록은 손으로 쓰지 않고 `PARAGRAPH_REFUSALS`(과제 3 의 `core/paragraph-info.ts` — 개정 2 F14)를 돈다.

`src/engine/build-notices.test.ts` 에 더한다(그 파일의 `dependentNotices` 를 부르는 도우미로): "상태에 문단 편집 둘(하나는 `verdict.overlap`, 하나는 `font.tag === "fallback"`)이 있으면 `notices` 에 `paragraph-edits` 가 있고 `detail.paragraphEdits` 가 `{ total: 2, fallback: 1, overlap: 1 }`, 없으면 알림이 없고 `detail` 이 `EMPTY_DETAIL.paragraphEdits` 와 같다". `src/app/download-text.test.ts` 에 더한다: `noticeText("paragraph-edits", { ...EMPTY_DETAIL, paragraphEdits: { total: 2, fallback: 0, overlap: 1 } }, nameOf)` 가 `"다시 흘린 문단 2개 · 겹침을 알고 적용한 문단 1개."`.

- [ ] **Step 2: 실패 확인** — Run: `node --test src/app/paragraph-text.test.ts src/app/paragraph-summary.test.ts` / Expected: FAIL(모듈 없음)

- [ ] **Step 3: 구현한다**

```ts
// src/app/paragraph-text.ts
// 문단 편집의 화면 문구(5단계 D — 스펙 8.2·8.3, 계획 D19·D23·D24). 문단 조각(paragraph-ui)에만 든다 — 첫 화면의 파일은 이 파일을 값으로 가져오지 않는다(D38).
// 첫 화면의 문구는 [문단으로 편집] 단추의 것(ParagraphToggle.tsx 안)과 요약 한 줄(paragraph-summary.ts)뿐이다.
import type { ParagraphRefusal } from "../core/paragraph-info.ts";

export const PARAGRAPH_TEXT = {
  editorLabel: "문단 글",
  note: "입력 중 모습은 실제 줄 나눔과 다를 수 있습니다. 끝내면 다시 흘린 결과를 보여 줍니다.",
  addAbove: "위 줄 더하기", addBelow: "아래 줄 더하기", dropAbove: "위 줄 빼기", dropBelow: "아래 줄 빼기",
  finish: "끝내기", cancel: "취소", revert: "원래대로", retry: "다시 시도",
  judging: "판정하는 중",
  overlap: "늘어난 줄이 아래 내용과 겹칩니다. 아래 내용은 밀려나지 않습니다.",
  overlapApply: "적용", overlapCancel: "취소",
  failed: "문단을 고치지 못했습니다.",
  markLabel: "다시 흘린 문단",
  refusedMark: "지금은 저장할 수 없는 문단 편집입니다.",
  dropEdited: "글을 고친 뒤에는 줄을 뺄 수 없습니다. 취소하고 다시 열어 주세요.",
} as const;

const REFUSALS: Record<ParagraphRefusal, string> = {
  "print-mismatch": "문서가 바뀌어 이 문단을 다시 찾아야 합니다. 닫고 다시 열어 주세요.",
  blocked: "고칠 수 없는 줄이 들어 있어 문단으로 편집할 수 없습니다.",
  justified: "양쪽 맞춤으로 보이는 문단은 다시 흘릴 수 없습니다. 줄 단위로 고치세요.",
  mixed: "글꼴·크기·색이 섞인 문단은 다시 흘릴 수 없습니다. 줄 단위로 고치세요.",
  "unnamed-font": "이 줄의 글꼴을 다시 쓸 수 없어 문단으로 편집할 수 없습니다.",
  "too-long": "문단 글이 너무 깁니다.",
  shape: "이 줄은 문단으로 묶을 수 없습니다.",
  "no-anchor": "새 줄을 넣을 자리를 찾지 못해 문단으로 편집할 수 없습니다.",
  unpaintable: "이 글의 칠하는 방식을 그대로 다시 쓸 수 없어 문단으로 편집할 수 없습니다.",
  "erase-refused": "문단의 줄 하나를 고칠 수 없어 문단으로 편집할 수 없습니다.",
  grows: "문단이 원래 줄 수를 넘습니다. 글을 줄여 주세요.",
  "page-end": "늘어난 줄이 쪽 끝을 넘습니다. 글을 줄여 주세요.",
  collides: "늘어난 줄이 아래 글과 같은 줄에 놓입니다. 글을 줄여 주세요.",
  overprint: "다시 나눈 줄이 옆의 다른 글과 겹칩니다. 글을 줄여 주세요.",
  clipped: "다시 나눈 줄이 이 글이 보이는 영역을 벗어납니다. 글을 줄여 주세요.",
  empty: "빈 문단은 쓸 수 없습니다. 줄을 지우려면 줄 편집을 쓰세요.",
  "in-other-paragraph": "그 줄은 이미 다른 문단 편집에 들어 있습니다.",
  taken: "문단의 줄 하나가 이미 다른 편집에 들어 있습니다.",
  conflict: "이 편집이 같은 쪽의 다른 편집과 부딪힙니다.",
  verify: "고친 결과를 확인하지 못해 적용하지 않았습니다.",
  "glyph-missing": "이 글꼴에 없는 글자가 있습니다.",
  "font-lacks": "고른 글꼴에도 없는 글자가 있습니다.",
  "glyph-type3": "이 글꼴에는 새 글자를 더할 수 없습니다.",
  "image-overlap": "고친 그림과 같은 자리를 고쳐야 해서 적용할 수 없습니다.",
  stale: "그 사이 문서가 바뀌었습니다. 다시 끝내기를 눌러 주세요.",
  formatted: "서식을 바꾼 줄이 들어 있습니다. 그 줄을 먼저 원래대로 돌려 주세요.",
};

/** 거절 까닭 문구. line 은 언제나 원본 줄 번호다(D37) — erase-refused 는 lines(문단의 줄 번호들)에서 몇째 줄인지(1 부터)를 찾아 적는다 */
export function paragraphRefusalText(reason: ParagraphRefusal, line?: number, lines?: readonly number[]): string {
  const at = line === undefined || lines === undefined ? -1 : lines.indexOf(line);
  if (reason === "erase-refused" && at >= 0) return `문단의 ${at + 1}번째 줄을 고칠 수 없어 문단으로 편집할 수 없습니다.`;
  return REFUSALS[reason];
}
```

```ts
// src/app/paragraph-summary.ts
// 문단 편집 요약 한 줄(5단계 D — 계획 D24). 첫 화면 번들에 든다(내려받기 요약·속성 패널) — 문구 표(paragraph-text.ts)와 따로 둔다(D38).

/** 내려받기·속성 패널의 문단 요약 한 줄(D24). 0 인 항목은 뺀다 */
export function paragraphSummary(n: { readonly total: number; readonly fallback: number; readonly overlap: number }): string {
  const parts = [
    n.total > 0 ? `다시 흘린 문단 ${n.total}개` : "",
    n.fallback > 0 ? `대체 글꼴로 찍은 문단 ${n.fallback}개` : "",
    n.overlap > 0 ? `겹침을 알고 적용한 문단 ${n.overlap}개` : "",
  ];
  return parts.filter((p) => p !== "").join(" · ");
}
```

`src/engine/build-notices.ts` — `BuildNotice` 에 `| "paragraph-edits"`, `ParagraphEditCounts`·`BuildDetail.paragraphEdits`·`EMPTY_DETAIL.paragraphEdits`, `dependentNotices` 에 두 줄:

```ts
  const paragraphs = paragraphCounts(state); // 5단계 D(D24): 상태에서 센다 — 쓰기가 받지 못한 문단은 저장 자체가 거절된다(검사 6)
  add(paragraphs.total > 0, "paragraph-edits");
  // detail 에: paragraphEdits: paragraphs,
```

`paragraphCounts` 는 `src/core` 의 값 import 다(엔진 → core 는 지금도 있다). 알림 종류를 세는 표(`satisfies Record<BuildNotice, …>` — `download-text.ts:100-116` 와 `grep -rn "line-edits-untagged" src` 가 찾는 곳들)에 `"paragraph-edits"` 를 더한다. `src/app/download-text.ts` 의 문구 표: `"paragraph-edits": (d) => `${paragraphSummary(d.paragraphEdits)}.`,`(`paragraph-summary.ts` 에서 가져온다 — `paragraph-text.ts` 가 아니다). 알림의 차례는 `line-edits` 바로 뒤.

- [ ] **Step 4: 통과 확인** — Run: `node --test src/app/paragraph-text.test.ts src/app/paragraph-summary.test.ts src/engine/build-notices.test.ts src/app/download-text.test.ts && npm run typecheck` / Expected: PASS

- [ ] **Step 5: 커밋한다**

```bash
git add src/app/paragraph-text.ts src/app/paragraph-text.test.ts src/app/paragraph-summary.ts src/app/paragraph-summary.test.ts src/engine/build-notices.ts src/engine/build-notices.test.ts src/app/download-text.ts src/app/download-text.test.ts
git commit -m "만들기 알림·내려받기 요약의 문단 갈래와 문단 문구 — 5단계 D 과제 11"
```

---

### Task 12: 앱 — 사건·흐름, 줄 요청에 문단 싣기

**Files:**
- Create: `src/app/paragraph-reduce.ts`·`src/app/paragraph-inputs.ts`(**첫 화면** — 상태 전이와 줄 요청에 싣기), `src/app/paragraph-flow.ts`(107줄)·`src/app/paragraph-opening.ts`(처음 줄·처음 글의 순수 계산 — 흐름 파일이 120줄을 넘지 않게 나눴다)(**문단 조각에만** — D38)
- Modify(걸이만): `src/app/line-reduce.ts`(`withCommit` 을 내보낸다), `src/app/app-store.ts`(`AppAction` 에 `ParagraphAction`), `src/app/app-reduce.ts`(분배), `src/app/line-info-request.ts`(`LineInfoExtras.paragraphs`), `src/app/line-flow.ts:192-196`(판정)·`:212`(줄 정보 읽기), `src/app/line-format-flow.ts`·`line-revert-flow.ts`·`replace-flow.ts`·`image-edit-inputs.ts`(엔진을 부르는 곳마다)
- Test: `src/app/paragraph-reduce.test.ts`, `src/app/paragraph-flow.test.ts`, `src/app/line-flow.test.ts`(더함)

**첫 화면에 드는 파일(D38):** 이 과제의 새 파일 가운데 `paragraph-reduce.ts`(리듀서 분배가 가져온다)와 `paragraph-inputs.ts`(줄 흐름이 가져온다) 둘, 그리고 그 둘이 끌어오는 `src/core/paragraph-edits.ts`(87줄)·`paragraph-limits.ts`. `paragraph-flow.ts` 는 이 과제에서는 시험만 가져온다 — 과제 13 이 문단 조각(`paragraph-ui.ts`)에서만 가져오게 건다. `paragraph-flow.ts` 가 끌어오는 `paragraph-join.ts`·`paragraph-edit-shape.ts`·`paragraph-text.ts` 도 첫 화면에 들지 않는다.

**먼저 읽는다:** `src/app/line-reduce.ts` 전체, `src/app/line-flow.ts:184-200`·`:255-300`, `src/app/redact-inputs.ts`(`redactInputsOf` — 적용된 영역 사각형), `src/app/image-edit-inputs.ts`(없으면 `undefined` 를 돌려 요청을 지금과 같게 두는 꼴), `src/app/line-flow.test.ts` 의 가짜 엔진·저장소 도우미, 결정 D10·D15·D31.

**Interfaces:**
- Consumes: `putParagraphEdit`·`dropParagraphEdit`·`paragraphEditsOn`·`sameParagraphEdit`·`toParagraphInput`(과제 3 — `paragraph-edits.ts`), `isParagraphEdit`(`paragraph-edit-shape.ts` — 흐름만), `redactInputsOf`, `EngineClient.paragraphCandidate`·`paragraphJudge`(과제 10), `PARAGRAPH_AUTO_SUGGEST`.
- Produces:

```ts
// paragraph-reduce.ts
export type ParagraphAction =
  | { readonly type: "paragraph-commit"; readonly page: PageId; readonly edit: ParagraphEdit; readonly expected: DocState }
  | { readonly type: "paragraph-revert"; readonly page: PageId; readonly first: number; readonly expected: DocState };
export function isParagraphAction(action: AppAction): action is ParagraphAction;
export function reduceParagraph(state: AppState, action: ParagraphAction): AppState;
// paragraph-inputs.ts
/** 그 쪽의 문단 편집을 요청 꼴로. 없으면 undefined(요청이 지금과 같다 — GC16). except: 빼고 실을 문단의 첫 줄 */
export function paragraphInputsOf(state: DocState | undefined, page: PageId, except?: number): readonly ParagraphEditInput[] | undefined;
// paragraph-flow.ts
export interface ParagraphDraft { readonly lines: readonly number[]; readonly prints: readonly string[]; readonly text: string; readonly font?: LineFontChoice }
/** taken = 그 쪽의 다른 문단 편집에 든 줄(D40). reopened = 이미 있던 문단 편집을 다시 열었다(글은 저장된 글) */
export interface ParagraphOpening { readonly chain: readonly number[]; readonly lines: readonly number[]; readonly text: string; readonly taken: readonly number[]; readonly reopened: boolean; readonly font?: LineFontChoice }
export type ParagraphOpened = { readonly ok: true; readonly opening: ParagraphOpening } | { readonly ok: false; readonly reason: ParagraphRefusal; readonly line?: number };   // line = 원본 줄 번호(D37)
// paragraph-opening.ts(순수 계산 — 아래 셋)
export function freeRun(chain: readonly number[], line: number, taken: ReadonlySet<number>): number[];   // D40
export function initialLines(chain: readonly number[], line: number, auto: boolean): number[];       // D15
export function initialText(infos: readonly LineInfo[], lines: readonly number[]): string;           // D10 — 지금 글을 잇는다
// paragraph-flow.ts(이어서)
export interface ParagraphFlow {
  open(page: PageId, line: number, infos: readonly LineInfo[], signal?: AbortSignal): Promise<ParagraphOpened>;
  judge(page: PageId, draft: ParagraphDraft, signal?: AbortSignal): Promise<ParagraphJudgement>;
  /** 끝내기. 겹침이 있고 acceptOverlap 이 거짓이면 넣지 않고 판정을 돌려준다(화면이 [적용] 을 받아 다시 부른다) */
  finish(page: PageId, draft: ParagraphDraft, acceptOverlap: boolean, signal?: AbortSignal): Promise<ParagraphJudgement>;
  revert(page: PageId, first: number): void;
}
export function createParagraphFlow(deps: { readonly store: AppStore; readonly engine: Pick<EngineClient, "paragraphCandidate" | "paragraphJudge">; readonly auto?: boolean }): ParagraphFlow;
```

- [ ] **Step 1: 사건의 실패하는 시험을 쓴다**

```ts
// src/app/paragraph-reduce.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { lineEditsOn } from "../core/line-edits.ts";
import { paragraphEditsOn, type ParagraphEdit } from "../core/paragraph-edits.ts";
import { reduceApp as reduce } from "./app-reduce.ts";
import { initialAppState, type AppState } from "./app-store.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";

const P = "a".repeat(16);
const edit = (lines: number[], text = "가나 다라"): ParagraphEdit => ({ lines, prints: lines.map(() => P), text, verdict: { lines: lines.length, grown: 0, overlap: false } });
const openedState = (): AppState => ({ ...initialAppState, doc: makeOpenDoc({ pageCount: 2 }) });
const lineEdit = (line: number, text: string) => ({ line, print: P, text, verdict: { tags: [], erased: 0, overflow: false } });

test("paragraph-commit: 이력 한 칸에 문단 편집을 넣고 그 줄들의 줄 편집을 함께 없앤다(D10) — 실행 취소 한 번으로 둘 다 돌아온다", () => {
  let s = openedState();
  const page = s.doc!.history.present.order[0]!;
  s = reduce(s, { type: "line-commit", page, edit: lineEdit(1, "고친 줄"), expected: s.doc!.history.present });
  const before = s.doc!.history.present;
  s = reduce(s, { type: "paragraph-commit", page, edit: edit([0, 1, 2]), expected: before });
  assert.deepEqual(paragraphEditsOn(s.doc!.history.present, page).map((e) => e.lines), [[0, 1, 2]]);
  assert.equal(lineEditsOn(s.doc!.history.present, page).length, 0);
  assert.equal(s.doc!.history.past.length, 2);
  s = reduce(s, { type: "undo" });
  assert.equal(s.doc!.history.present, before);
});

test("paragraph-commit: expected 가 지금 상태가 아니면·꼴이 틀리면·내용이 같으면 그대로", () => {
  const s0 = openedState();
  const page = s0.doc!.history.present.order[0]!;
  const s1 = reduce(s0, { type: "paragraph-commit", page, edit: edit([0, 1]), expected: s0.doc!.history.present });
  assert.equal(reduce(s1, { type: "paragraph-commit", page, edit: edit([2, 3]), expected: s0.doc!.history.present }), s1);
  assert.equal(reduce(s1, { type: "paragraph-commit", page, edit: { ...edit([0, 1]), lines: [1] }, expected: s1.doc!.history.present }), s1);
  assert.equal(reduce(s1, { type: "paragraph-commit", page, edit: edit([0, 1]), expected: s1.doc!.history.present }), s1);
});

test("paragraph-revert: 그 문단 편집만 없앤다, 없으면 그대로", () => {
  const s0 = openedState();
  const page = s0.doc!.history.present.order[0]!;
  const s1 = reduce(s0, { type: "paragraph-commit", page, edit: edit([0, 1]), expected: s0.doc!.history.present });
  const s2 = reduce(s1, { type: "paragraph-revert", page, first: 0, expected: s1.doc!.history.present });
  assert.equal(paragraphEditsOn(s2.doc!.history.present, page).length, 0);
  assert.equal(reduce(s2, { type: "paragraph-revert", page, first: 0, expected: s2.doc!.history.present }), s2);
});
```

실행 취소 사건의 꼴(`{ type: "undo" }`)은 `src/app/edit-reduce.test.ts` 가 쓰는 것을 확인해 그대로 쓴다. `makeOpenDoc`·`reduceApp`·`initialAppState`·줄 편집 값의 꼴은 `src/app/line-reduce.test.ts` 에서 확인한 것이다.

- [ ] **Step 2: 실패 확인** — Run: `node --test src/app/paragraph-reduce.test.ts` / Expected: FAIL

- [ ] **Step 3: 사건을 구현한다**

```ts
// src/app/paragraph-reduce.ts
// 문단 편집의 상태 전이(5단계 D — 계획 D9·D10). 줄 편집과 같은 문(commitBlocked·expected)을 쓰고 이력 한 칸으로 넣는다(line-reduce.ts 의 withCommit).
//  - paragraph-commit: 엔진 판정을 받은 문단 편집을 넣는다. 그 줄들의 줄 편집·겹치는 문단 편집은 같은 칸에서 사라진다(putParagraphEdit).
//    내용이 같은 편집이 이미 있으면 그대로(빈 이력 칸을 만들지 않는다).
//  - paragraph-revert: 첫 줄이 first 인 문단 편집을 없앤다([원래대로], 또는 글이 원래와 같아졌을 때).
// 첫 화면 번들에 든다 — 온전한 꼴 검사(paragraph-edit-shape.ts)는 끌어오지 않는다(D38): 넣는 쪽(문단 조각의 흐름)이 하고, 저장 때 엔진이 다시 한다.
import type { DocState, PageId } from "../core/doc-state.ts";
import { lineEditablePage } from "../core/line-edits.ts";
import { dropParagraphEdit, paragraphEditsOn, putParagraphEdit, sameParagraphEdit, type ParagraphEdit } from "../core/paragraph-edits.ts";
import { PARAGRAPH_MIN_LINES } from "../core/paragraph-limits.ts";
import type { AppAction, AppState } from "./app-store.ts";
import { withCommit } from "./line-reduce.ts";
import { commitBlocked } from "./object-reduce.ts";

export type ParagraphAction =
  | { readonly type: "paragraph-commit"; readonly page: PageId; readonly edit: ParagraphEdit; readonly expected: DocState }
  | { readonly type: "paragraph-revert"; readonly page: PageId; readonly first: number; readonly expected: DocState };

const TYPES = { "paragraph-commit": true, "paragraph-revert": true } as const satisfies Record<ParagraphAction["type"], true>;
export const isParagraphAction = (action: AppAction): action is ParagraphAction => Object.hasOwn(TYPES, action.type);

export function reduceParagraph(state: AppState, action: ParagraphAction): AppState {
  const doc = state.doc;
  if (doc === null) return state;
  const present = doc.history.present;
  if (commitBlocked(state, doc) || action.expected !== present || lineEditablePage(present, action.page) === null) return state;
  if (action.type === "paragraph-revert") {
    const next = dropParagraphEdit(present, action.page, action.first);
    return next === present ? state : withCommit(state, doc, next);
  }
  const { edit } = action;
  if (edit.lines.length < PARAGRAPH_MIN_LINES || edit.prints.length !== edit.lines.length || edit.text === "") return state;
  const same = paragraphEditsOn(present, action.page).find((e) => e.lines[0] === edit.lines[0]);
  if (same !== undefined && sameParagraphEdit(same, edit)) return state;
  return withCommit(state, doc, putParagraphEdit(present, action.page, edit));
}
```

`src/app/line-reduce.ts` — `function withCommit` 앞에 `export` 를 단다. `src/app/app-store.ts` 의 `AppAction` 합집합에 `| ParagraphAction`, `src/app/app-reduce.ts` 의 분배에 `if (isParagraphAction(action)) return reduceParagraph(state, action);`(`isLineAction` 가지 바로 뒤).

- [ ] **Step 4: 흐름의 실패하는 시험을 쓴다**

```ts
// src/app/paragraph-flow.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { LineInfo } from "../core/line-info.ts";
import { lineEditsOn } from "../core/line-edits.ts";
import { paragraphEditsOn } from "../core/paragraph-edits.ts";
import { addRedaction, markApplied } from "../core/redactions.ts";
import type { ParagraphJudgement } from "../core/paragraph-info.ts";
import { createParagraphFlow } from "./paragraph-flow.ts";
import { freeRun, initialLines, initialText } from "./paragraph-opening.ts";
import { MAX_PARAGRAPH_CHARS } from "../core/paragraph-limits.ts";
import { openedStore } from "./test-support/object-fixtures.ts";

const P = "a".repeat(16);
const info = (n: number, text: string): LineInfo => ({ line: n, print: P, text } as LineInfo);
const lineEdit = (line: number, text: string, format?: { bold: true }) => ({ line, print: P, text, verdict: { tags: [], erased: 0, overflow: false }, ...(format !== undefined ? { format } : {}) });
const INFOS = [info(0, "가나다"), info(1, "라마바"), info(2, "end-"), info(3, "ing here")];
const OK: ParagraphJudgement = { ok: true, verdict: { lines: 2, grown: 0, overlap: false }, unchanged: false, flow: [], overlaps: [], box: [0, 0, 1, 1] };
const engineOf = (judge: ParagraphJudgement, calls: unknown[][] = []) => ({
  paragraphCandidate: async () => ({ chain: [0, 1, 2, 3], refusal: null }),
  paragraphJudge: async (...a: unknown[]) => { calls.push(a); return judge; },
});

test("initialLines(D15): 자동이면 사슬 전체, 아니면 누른 줄과 다음 줄(마지막 줄이면 앞 줄)", () => {
  assert.deepEqual(initialLines([4, 5, 6, 7], 5, true), [4, 5, 6, 7]);
  assert.deepEqual(initialLines([4, 5, 6, 7], 5, false), [5, 6]);
  assert.deepEqual(initialLines([4, 5, 6, 7], 7, false), [6, 7]);
});

test("initialText(D10·D16): 지금 글을 잇기 규칙으로 잇는다", () => {
  assert.equal(initialText(INFOS, [0, 1]), "가나다라마바");
  assert.equal(initialText(INFOS, [2, 3]), "ending here");
});

test("open: 후보가 거절이면 그 까닭, 서식이 걸린 줄 편집이 든 문단은 formatted(D10)", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const refused = createParagraphFlow({ store, engine: { ...engineOf(OK), paragraphCandidate: async () => ({ chain: [], refusal: "justified" as const }) } });
  assert.deepEqual(await refused.open(page, 0, INFOS), { ok: false, reason: "justified" });
  const s = store.getState().doc!.history.present;
  store.dispatch({ type: "line-commit", page, edit: lineEdit(1, "굵게", { bold: true }), expected: s });
  const flow = createParagraphFlow({ store, engine: engineOf(OK), auto: true });
  assert.deepEqual(await flow.open(page, 0, INFOS), { ok: false, reason: "formatted", line: 1 });
});

test("finish: 받아지면 한 칸으로 넣는다 — 다른 문단은 others 로, 접히지 않는 줄 편집은 lines 로 싣는다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  store.dispatch({ type: "line-commit", page, edit: lineEdit(9, "다른 줄"), expected: store.getState().doc!.history.present });
  store.dispatch({ type: "line-commit", page, edit: lineEdit(1, "접힐 줄"), expected: store.getState().doc!.history.present });
  const calls: unknown[][] = [];
  const flow = createParagraphFlow({ store, engine: engineOf(OK, calls) });
  const j = await flow.finish(page, { lines: [0, 1], prints: [P, P], text: "가나다 접힐 줄" }, false);
  assert.equal(j.ok, true);
  assert.deepEqual((calls[0]![4] as { line: number }[]).map((e) => e.line), [9]); // 줄 1 의 편집은 접혀 싣지 않는다
  const now = store.getState().doc!.history.present;
  assert.deepEqual(paragraphEditsOn(now, page).map((e) => [e.lines, e.text, e.verdict.lines]), [[[0, 1], "가나다 접힐 줄", 2]]);
  assert.deepEqual(lineEditsOn(now, page).map((e) => e.line), [9]);
});

test("finish: 겹침은 acceptOverlap 이 참일 때만 넣는다, 그대로(unchanged)면 있던 편집을 없앤다, 거절이면 상태를 바꾸지 않는다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const over: ParagraphJudgement = { ...OK, verdict: { lines: 3, grown: 1, overlap: true }, overlaps: [[0, 0, 1, 1]] };
  const draft = { lines: [0, 1], prints: [P, P], text: "가 나" };
  const f1 = createParagraphFlow({ store, engine: engineOf(over) });
  await f1.finish(page, draft, false);
  assert.equal(paragraphEditsOn(store.getState().doc!.history.present, page).length, 0);
  await f1.finish(page, draft, true);
  assert.equal(paragraphEditsOn(store.getState().doc!.history.present, page)[0]!.verdict.overlap, true);
  await createParagraphFlow({ store, engine: engineOf({ ...OK, unchanged: true }) }).finish(page, draft, false);
  assert.equal(paragraphEditsOn(store.getState().doc!.history.present, page).length, 0);
  const before = store.getState();
  assert.deepEqual(await createParagraphFlow({ store, engine: engineOf({ ok: false, reason: "justified" }) }).finish(page, draft, false), { ok: false, reason: "justified" });
  assert.equal(store.getState(), before);
});

test("finish: 판정을 기다리는 사이 문서가 바뀌면 stale", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const slow = { ...engineOf(OK), paragraphJudge: async () => { store.dispatch({ type: "line-commit", page, edit: lineEdit(7, "끼어든 편집"), expected: store.getState().doc!.history.present }); return OK; } };
  assert.deepEqual(await createParagraphFlow({ store, engine: slow }).finish(page, { lines: [0, 1], prints: [P, P], text: "가 나" }, false), { ok: false, reason: "stale" });
});

test("judge·finish: 끝 공백·겹 공백·줄바꿈은 정리해서 보낸다 — 거절이 아니다. 빈 글은 엔진에 보내지 않고 empty, 상한을 넘으면 too-long(D36)", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const calls: unknown[][] = [];
  const flow = createParagraphFlow({ store, engine: engineOf(OK, calls) });
  assert.equal((await flow.judge(page, { lines: [0, 1], prints: [P, P], text: "가  나\n다 " })).ok, true);
  assert.equal((calls[0]![2] as { text: string }).text, "가 나 다");
  assert.equal((await flow.finish(page, { lines: [0, 1], prints: [P, P], text: "가 나 " }, false)).ok, true);
  assert.equal(paragraphEditsOn(store.getState().doc!.history.present, page)[0]!.text, "가 나"); // 저장되는 글도 정리한 글
  assert.deepEqual(await flow.judge(page, { lines: [0, 1], prints: [P, P], text: "  \n " }), { ok: false, reason: "empty" });
  assert.deepEqual(await flow.judge(page, { lines: [0, 1], prints: [P, P], text: "가 ".repeat(MAX_PARAGRAPH_CHARS) }), { ok: false, reason: "too-long" });
  assert.equal(calls.length, 2);
});

test("finish: 같은 초안을 두 번 끝내면 둘째도 받아지고 이력 칸이 늘지 않는다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const flow = createParagraphFlow({ store, engine: engineOf(OK) });
  const draft = { lines: [0, 1], prints: [P, P], text: "가 나" };
  assert.equal((await flow.finish(page, draft, false)).ok, true);
  const past = store.getState().doc!.history.past.length;
  assert.equal((await flow.finish(page, draft, false)).ok, true);
  assert.equal(store.getState().doc!.history.past.length, past);
});

test("freeRun(D40): 다른 문단 편집에 든 줄에서 끊긴, 누른 줄을 품은 토막", () => {
  assert.deepEqual(freeRun([0, 1, 2, 3, 4], 3, new Set([1])), [2, 3, 4]);
  assert.deepEqual(freeRun([0, 1, 2, 3, 4], 0, new Set([1])), [0]);
  assert.deepEqual(freeRun([0, 1, 2], 1, new Set()), [0, 1, 2]);
  assert.deepEqual(freeRun([0, 1, 2], 1, new Set([1])), []);
});

test("open(D40): 이미 문단 편집에 든 줄로 열면 그 편집을 다시 연다(저장된 글). 다른 문단 편집의 줄은 처음 상자에 들지 않고 taken 으로 온다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const flow = createParagraphFlow({ store, engine: engineOf(OK), auto: true });
  await flow.finish(page, { lines: [0, 1], prints: [P, P], text: "고친 문단 글" }, false);
  const again = await flow.open(page, 1, INFOS);
  assert.deepEqual(again, { ok: true, opening: { chain: [0, 1, 2, 3], lines: [0, 1], text: "고친 문단 글", taken: [], reopened: true } });
  const next = await flow.open(page, 2, INFOS); // 사슬은 0~3 이지만 0·1 은 다른 문단 편집
  assert.deepEqual(next, { ok: true, opening: { chain: [0, 1, 2, 3], lines: [2, 3], text: "ending here", taken: [0, 1], reopened: false } });
  await flow.finish(page, { lines: [2, 3], prints: [P, P], text: "ending" }, false);
  const store2 = openedStore(), page2 = store2.getState().doc!.history.present.order[0]!;
  const f2 = createParagraphFlow({ store: store2, engine: { ...engineOf(OK), paragraphCandidate: async () => ({ chain: [0, 1, 2], refusal: null }) }, auto: true });
  await f2.finish(page2, { lines: [0, 1], prints: [P, P], text: "가 나" }, false);
  assert.deepEqual(await f2.open(page2, 2, INFOS), { ok: false, reason: "in-other-paragraph" }); // 남은 토막이 한 줄
});

test("open·judge: 적용된 가리기 영역을 요청에 싣는다(D35) — 없으면 undefined", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const seen: unknown[][] = [];
  const engine = { paragraphCandidate: async (...a: unknown[]) => { seen.push(a); return { chain: [0, 1], refusal: null }; }, paragraphJudge: async (...a: unknown[]) => { seen.push(a); return OK; } };
  const flow = createParagraphFlow({ store, engine });
  await flow.open(page, 0, INFOS);
  await flow.judge(page, { lines: [0, 1], prints: [P, P], text: "가 나" });
  assert.equal(seen[0]![4], undefined);
  assert.equal(seen[1]![7], undefined);
  // 영역을 하나 적용한 상태(addRedaction + markApplied — redact-inputs.test.ts 의 꼴)에서는 두 요청의 그 자리에 사각형 목록이 온다
  const s0 = store.getState().doc!.history.present;
  const added = addRedaction(s0, page, [10, 20, 30, 40])!;
  const applied = markApplied(added.state, { [page]: [added.id] });
  const held = { ...store, getState: () => { const s = store.getState(); return { ...s, doc: { ...s.doc!, history: { ...s.doc!.history, present: applied } } }; } } as typeof store;
  const flow2 = createParagraphFlow({ store: held, engine });
  await flow2.open(page, 0, INFOS);
  await flow2.judge(page, { lines: [0, 1], prints: [P, P], text: "가 나" });
  assert.deepEqual(seen[2]![4], [[10, 20, 30, 40]]);
  assert.deepEqual(seen[3]![7], [[10, 20, 30, 40]]);
});

test("open(D35·D40): 가린 줄이 낀 문단 편집은 다시 열지 않는다 — 저장된 글(가린 낱말)이 입력란으로 가지 않는다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  await createParagraphFlow({ store, engine: engineOf(OK) }).finish(page, { lines: [0, 1], prints: [P, P], text: "가린 낱말이 든 글" }, false);
  const redacted = createParagraphFlow({ store, engine: { ...engineOf(OK), paragraphCandidate: async () => ({ chain: [], refusal: "blocked" as const, block: "redacted" as const }) } });
  const r = await redacted.open(page, 0, INFOS); // 가리지 않은 다른 줄을 눌러도 같다
  assert.deepEqual(r, { ok: false, reason: "blocked" });
  assert.equal(JSON.stringify(r).includes("가린 낱말"), false);
});

test("finish(F11): 다시 연 문단에 줄을 더한 뒤 글이 원래와 같아지면 저장된 그 편집이 없어진다(첫 줄이 달라도)", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  await createParagraphFlow({ store, engine: engineOf(OK) }).finish(page, { lines: [1, 2], prints: [P, P], text: "고친 글" }, false);
  assert.equal(paragraphEditsOn(store.getState().doc!.history.present, page).length, 1);
  await createParagraphFlow({ store, engine: engineOf({ ...OK, unchanged: true }) }).finish(page, { lines: [0, 1, 2], prints: [P, P, P], text: "원래 글" }, false);
  assert.equal(paragraphEditsOn(store.getState().doc!.history.present, page).length, 0);
});

test("open(D40): 다시 열기는 후보가 거절이어도 저장된 줄만으로 연다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  await createParagraphFlow({ store, engine: engineOf(OK) }).finish(page, { lines: [0, 1], prints: [P, P], text: "고친 글" }, false);
  const refusing = createParagraphFlow({ store, engine: { ...engineOf(OK), paragraphCandidate: async () => ({ chain: [], refusal: "blocked" as const }) } });
  assert.deepEqual(await refusing.open(page, 0, INFOS), { ok: true, opening: { chain: [0, 1], lines: [0, 1], text: "고친 글", taken: [], reopened: true } });
});
```

`openedStore()` 는 `src/app/test-support/object-fixtures.ts` 의 것이다(원본 `a`, 3쪽 — 확인함). 서식 값(`{ bold: true }`)이 `LineFormat` 정규형과 다르면 `src/core/line-format.ts` 의 꼴로 고친다.

- [ ] **Step 5: 흐름을 구현한다**

```ts
// src/app/paragraph-inputs.ts
// 줄 요청·문단 요청에 싣는 그 쪽의 문단 편집(5단계 D — 계획 D31). 없으면 undefined 를 돌려 요청이 지금과 같게 한다(GC16 — image-edit-inputs.ts 꼴).
// 첫 화면 번들에 든다(줄 흐름이 쓴다).
import type { DocState, PageId } from "../core/doc-state.ts";
import { paragraphEditsOn, toParagraphInput } from "../core/paragraph-edits.ts";
import type { ParagraphEditInput } from "../engine/protocol.ts";

export function paragraphInputsOf(state: DocState | undefined, page: PageId, except?: number): readonly ParagraphEditInput[] | undefined {
  if (state === undefined) return undefined;
  const list = paragraphEditsOn(state, page).filter((e) => e.lines[0] !== except);
  return list.length === 0 ? undefined : list.map(toParagraphInput);
}
```

```ts
// src/app/paragraph-opening.ts
// 문단을 열 때의 처음 줄·처음 글(5단계 D — 계획 D10·D15·D40). 순수 계산. 문단 조각에만 든다(D38).
import type { LineInfo } from "../core/line-info.ts";
import { cleanParagraphText, joinLines } from "../core/paragraph-join.ts";

/** 처음 상자(D15): 자동 제안이면 엔진 후보 전체, 아니면 누른 줄과 다음 줄(누른 줄이 사슬의 마지막이면 앞 줄) */
export function initialLines(chain: readonly number[], line: number, auto: boolean): number[] {
  const at = chain.indexOf(line);
  if (auto || at < 0) return [...chain];
  return at + 1 < chain.length ? [chain[at]!, chain[at + 1]!] : [chain[at - 1]!, chain[at]!];
}

/** 처음 글(D10): 그 줄들의 지금 글(줄 편집이 있으면 편집 값)을 잇기 규칙으로 이은 것 */
export function initialText(infos: readonly LineInfo[], lines: readonly number[]): string {
  const by = new Map(infos.map((l) => [l.line, l.text] as const));
  return cleanParagraphText(joinLines(lines.map((n) => by.get(n) ?? ""))).text;
}

/** 사슬에서 다른 문단 편집에 든 줄을 뺀, 누른 줄을 품은 이어진 토막(D40) */
export function freeRun(chain: readonly number[], line: number, taken: ReadonlySet<number>): number[] {
  const at = chain.indexOf(line);
  if (at < 0 || taken.has(line)) return [];
  let a = at, b = at;
  while (a > 0 && !taken.has(chain[a - 1]!)) a--;
  while (b + 1 < chain.length && !taken.has(chain[b + 1]!)) b++;
  return chain.slice(a, b + 1);
}
```

```ts
// src/app/paragraph-flow.ts
// 문단 편집의 흐름(5단계 D — 스펙 8.2, 계획 D10·D15·D31·D35·D36·D40): 열기(후보 → 처음 줄·처음 글, 이미 있는 문단 편집이면 다시 열기), 미리 판정, 끝내기(판정 → 이력 한 칸).
// 문단 조각(paragraph-ui)에만 든다 — 첫 화면의 파일은 이 파일을 값으로 가져오지 않는다(D38).
// 적용은 줄 편집과 같은 두 걸음이다: ① 엔진 판정 ② 받아졌을 때만 paragraph-commit. 엔진 오류(던짐)는 거절로 바꾸지 않고 그대로 던진다.
// 판정에는 그 쪽의 다른 문단 편집(others)과, 이 문단에 접히지 않는 줄 편집(lines)·그림 편집·적용된 가리기 영역을 싣는다 — 저장이 함께 계산하는 것과 같다(GC19).
// 엔진에는 늘 정리한 글(cleanParagraphText)을 보낸다 — 입력 중의 끝 공백·겹 공백이 거절이 되지 않는다(D36).
import type { DocState, PageId, SourcePage } from "../core/doc-state.ts";
import type { LineFontChoice } from "../core/glyph-font-key.ts";
import { lineEditsOn, toLineInput } from "../core/line-edits.ts";
import type { LineInfo } from "../core/line-info.ts";
import { isParagraphEdit } from "../core/paragraph-edit-shape.ts";
import { paragraphEditsOn, sameParagraphEdit, toParagraphInput, type ParagraphEdit } from "../core/paragraph-edits.ts";
import type { ParagraphJudgement, ParagraphRefusal } from "../core/paragraph-info.ts";
import { cleanParagraphText } from "../core/paragraph-join.ts";
import { PARAGRAPH_AUTO_SUGGEST } from "../core/paragraph-limits.ts";
import type { EngineClient } from "../engine/client.ts";
import type { AppStore } from "./app-store.ts";
import { imageInputsOf } from "./image-edit-inputs.ts";
import { freeRun, initialLines, initialText } from "./paragraph-opening.ts";
import { redactInputsOf } from "./redact-inputs.ts";

export interface ParagraphDraft { readonly lines: readonly number[]; readonly prints: readonly string[]; readonly text: string; readonly font?: LineFontChoice }
/** taken = 그 쪽의 다른 문단 편집에 든 줄(줄 더하기가 닿으면 in-other-paragraph — D40). reopened = 이미 있던 문단 편집을 다시 열었다 */
export interface ParagraphOpening { readonly chain: readonly number[]; readonly lines: readonly number[]; readonly text: string; readonly taken: readonly number[]; readonly reopened: boolean; readonly font?: LineFontChoice }
export type ParagraphOpened = { readonly ok: true; readonly opening: ParagraphOpening } | { readonly ok: false; readonly reason: ParagraphRefusal; readonly line?: number };

export interface ParagraphFlow {
  open(page: PageId, line: number, infos: readonly LineInfo[], signal?: AbortSignal): Promise<ParagraphOpened>;
  judge(page: PageId, draft: ParagraphDraft, signal?: AbortSignal): Promise<ParagraphJudgement>;
  /** 끝내기. 겹침이 있고 acceptOverlap 이 거짓이면 넣지 않고 판정을 돌려준다(화면이 [적용] 을 받아 다시 부른다) */
  finish(page: PageId, draft: ParagraphDraft, acceptOverlap: boolean, signal?: AbortSignal): Promise<ParagraphJudgement>;
  revert(page: PageId, first: number): void;
}
interface Ctx { readonly store: AppStore; readonly engine: Pick<EngineClient, "paragraphCandidate" | "paragraphJudge">; readonly auto: boolean }

const STALE: ParagraphJudgement = Object.freeze({ ok: false, reason: "stale" });
const present = (c: Ctx): DocState | undefined => c.store.getState().doc?.history.present;

function sourcePage(state: DocState | undefined, page: PageId): SourcePage | null {
  const p = state !== undefined && Object.hasOwn(state.pages, page) ? state.pages[page] : undefined;
  return p !== undefined && p.kind === "source" ? p : null;
}

/** 판정과, 엔진에 보낸(정리한) 글 */
async function judged(c: Ctx, page: PageId, draft: ParagraphDraft, signal?: AbortSignal): Promise<{ readonly j: ParagraphJudgement; readonly text: string }> {
  const clean = cleanParagraphText(draft.text), text = clean.text;
  if (clean.clipped) return { j: { ok: false, reason: "too-long" }, text };
  if (text === "") return { j: { ok: false, reason: "empty" }, text };
  const state = present(c), p = sourcePage(state, page);
  if (state === undefined || p === null) return { j: { ok: false, reason: "print-mismatch" }, text };
  const own = new Set(draft.lines);
  const formatted = lineEditsOn(state, page).find((e) => own.has(e.line) && e.format !== undefined);
  if (formatted !== undefined) return { j: { ok: false, reason: "formatted", line: formatted.line }, text }; // line = 원본 줄 번호(D37)
  const others = paragraphEditsOn(state, page).filter((e) => !e.lines.some((n) => own.has(n))).map(toParagraphInput);
  const lines = lineEditsOn(state, page).filter((e) => !own.has(e.line)).map(toLineInput);
  const j = await c.engine.paragraphJudge(p.source, p.sourceIndex, toParagraphInput({ ...draft, text }), others, lines, signal, imageInputsOf(state, page), redactInputsOf(state, page));
  return { j, text };
}

async function open(c: Ctx, page: PageId, line: number, infos: readonly LineInfo[], signal?: AbortSignal): Promise<ParagraphOpened> {
  const state = present(c), p = sourcePage(state, page);
  if (state === undefined || p === null) return { ok: false, reason: "print-mismatch" };
  const edits = paragraphEditsOn(state, page);
  const mine = edits.find((e) => e.lines.includes(line)); // D40 — 이미 문단 편집에 든 줄이면 그 편집을 다시 연다(저장된 글·글꼴)
  const taken = edits.filter((e) => e !== mine).flatMap((e) => e.lines);
  const cand = await c.engine.paragraphCandidate(p.source, p.sourceIndex, line, signal, redactInputsOf(state, page));
  // D35: 가린 줄이 낀 문단 편집은 다시 열지 않는다 — 저장된 글에 가린 글이 들어 있다(입력란에 보이면 안 된다). 치우기는 표시의 [원래대로]
  if (mine !== undefined && cand.refusal === "blocked" && cand.block === "redacted") return { ok: false, reason: "blocked" };
  // 그 밖에는 후보가 거절이어도 다시 연다(그 사이 다른 편집으로 사슬이 달라졌을 수 있다) — 저장된 줄만으로 열어 고치거나 [원래대로] 할 수 있게
  if (mine !== undefined) return { ok: true, opening: { chain: cand.refusal === null ? cand.chain : mine.lines, lines: mine.lines, text: mine.text, taken, reopened: true, ...(mine.font !== undefined ? { font: mine.font } : {}) } };
  if (cand.refusal !== null) return { ok: false, reason: cand.refusal };
  const run = freeRun(cand.chain, line, new Set(taken));
  if (run.length < 2) return { ok: false, reason: "in-other-paragraph" }; // 남은 토막이 한 줄 — 이웃이 모두 다른 문단 편집에 들었다
  const chain = new Set(cand.chain);
  const formatted = lineEditsOn(state, page).find((e) => chain.has(e.line) && e.format !== undefined);
  if (formatted !== undefined) return { ok: false, reason: "formatted", line: formatted.line };
  const lines = initialLines(run, line, c.auto);
  return { ok: true, opening: { chain: cand.chain, lines, text: initialText(infos, lines), taken, reopened: false } };
}

async function finish(c: Ctx, page: PageId, draft: ParagraphDraft, acceptOverlap: boolean, signal?: AbortSignal): Promise<ParagraphJudgement> {
  const expected = present(c);
  const { j, text } = await judged(c, page, draft, signal);
  if (!j.ok || expected === undefined) return j;
  if (present(c) !== expected) return STALE;
  if (j.unchanged) {
    // 없앨 것은 초안의 첫 줄이 아니라 저장된 그 편집이다 — 다시 연 뒤 줄을 더하면 첫 줄이 달라진다(개정 2 F11)
    const old = paragraphEditsOn(expected, page).find((e) => e.lines.some((n) => draft.lines.includes(n)));
    if (old !== undefined) c.store.dispatch({ type: "paragraph-revert", page, first: old.lines[0]!, expected });
    return j;
  }
  if (j.verdict.overlap && !acceptOverlap) return j;
  const edit: ParagraphEdit = { lines: draft.lines, prints: draft.prints, text, verdict: j.verdict, ...(j.verdict.added !== undefined && draft.font !== undefined ? { font: draft.font } : {}) };
  if (!isParagraphEdit(edit)) return { ok: false, reason: "verify" }; // 꼴 검사는 여기서(리듀서는 줄 수만 본다 — D38)
  const same = paragraphEditsOn(expected, page).find((e) => e.lines[0] === edit.lines[0]);
  if (same !== undefined && sameParagraphEdit(same, edit)) return j; // 같은 내용을 다시 끝냈다 — 이력 칸을 만들지 않는다
  c.store.dispatch({ type: "paragraph-commit", page, edit, expected });
  return present(c) === expected ? STALE : j;
}

export function createParagraphFlow(deps: { readonly store: AppStore; readonly engine: Ctx["engine"]; readonly auto?: boolean }): ParagraphFlow {
  const c: Ctx = { store: deps.store, engine: deps.engine, auto: deps.auto ?? PARAGRAPH_AUTO_SUGGEST };
  return {
    judge: async (page, draft, signal) => (await judged(c, page, draft, signal)).j,
    open: (page, line, infos, signal) => open(c, page, line, infos, signal),
    finish: (page, draft, acceptOverlap, signal) => finish(c, page, draft, acceptOverlap, signal),
    revert(page, first) {
      const expected = present(c);
      if (expected !== undefined) c.store.dispatch({ type: "paragraph-revert", page, first, expected });
    },
  };
}
```

개정 1 에서 바뀐 것(코드에 들어 있다 — 개정 2 뒤 사본에서 앱의 문단 시험 19개 통과): ① `judge`·`finish` 는 정리한 글을 보내고 저장한다 — 끝 공백·겹 공백·줄바꿈이 거절이 되지 않는다. `too-long` 은 정리 뒤 길이가 상한을 넘을 때만, 빈 글은 엔진에 보내지 않고 `empty`(D36) ② 후보·판정 요청에 `redactInputsOf(state, page)` 를 싣는다(D35) ③ `open` 은 누른 줄이 이미 문단 편집에 들어 있으면 그 편집을 다시 연다(줄·저장된 글·글꼴), 다른 문단 편집에 든 줄은 처음 상자에서 빼고 `taken` 으로 화면에 넘긴다(D40) ④ `formatted` 의 `line` 은 두 곳 모두 원본 줄 번호(D37) ⑤ 같은 내용을 다시 끝내면 `stale` 이 아니라 받아진 판정을 그대로 돌려준다 ⑥ 다시 열기는 후보가 거절이어도 저장된 줄만으로 연다 ⑦ 온전한 꼴 검사(`isParagraphEdit`)는 리듀서가 아니라 `finish` 가 커밋 앞에 한다(D38 — 리듀서는 줄 수·지문 수·빈 글만 본다). 

**개정 2 에서 바뀐 것**(코드에 들어 있다): ⑧ **가린 줄이 낀 문단 편집은 다시 열지 않는다**(F3 — 후보가 `blocked`·`redacted` 면 `mine` 이 있어도 `{ ok: false, reason: "blocked" }`. 저장된 글에 가린 낱말이 들어 있어 입력란에 보이면 B1 D25′ 에 어긋난다. 그 편집을 치우는 길은 표시의 [원래대로] — 과제 15). 시험 「open(D35·D40): 가린 줄이 낀 문단 편집은 다시 열지 않는다」가 응답 어디에도 저장된 글이 없음을 단언한다. ⑥ 의 "후보가 거절이어도" 는 그 밖의 거절에만 선다 ⑨ `finish` 의 그대로(`unchanged`) 가지는 초안의 첫 줄이 아니라 **초안의 줄과 겹치는 저장된 편집**을 찾아 없앤다(F11 — 다시 연 [1,2] 에 위 줄을 더해 [0,1,2] 가 된 뒤 글이 원래와 같아져도 옛 편집이 남지 않는다. 시험 「finish(F11)」) ⑩ 「open·judge: 적용된 가리기 영역을 요청에 싣는다」 시험의 주석이던 단언을 실제 단언으로 바꿨다(F4 — `addRedaction`·`markApplied` 로 지은 상태에서 후보 요청의 다섯째·판정 요청의 여덟째 인자가 `[[10, 20, 30, 40]]`).

- [ ] **Step 6: 줄 요청에 문단을 싣는다(D31)**

`src/app/line-info-request.ts` — `LineInfoExtras` 에 `readonly paragraphs?: readonly ParagraphEditInput[] | undefined;`, `askLineInfo` 맨 앞에 `if (extras.paragraphs !== undefined) return engine.lineInfo(p.source, p.sourceIndex, p.rotation, edits, signal, images, redactions, extras.paragraphs);`(**`redactions` 를 그대로 함께 넘긴다 — D35**: 엔진이 영역에 걸친 문단을 응답에서 뺀다)(없으면 아래 세 갈래 그대로 — 요청이 지금과 같다).

`src/app/line-flow.ts` — 줄 정보 읽기(`:212` 근처)의 extras 에 `paragraphs: paragraphInputsOf(state, page)`. 판정(`judgeWith`)의 끝:

```ts
    const paragraphs = paragraphInputsOf(state, page);
    if (paragraphs !== undefined) return engine.lineJudge(p.source, p.sourceIndex, edit, others, signal, images, paragraphs, redactInputsOf(state, page)); // 개정 2 F4 — 문단을 실으면 적용 영역도 싣는다
```

문단을 싣는 다른 요청도 같다(F4): `imageJudgeBody` 는 문단이 있을 때 `paragraphs` 와 함께 `redactions: redactInputsOf(state, page)` 를 싣고(둘 다 없으면 키를 만들지 않는다 — 요청이 지금과 같다), `replace-flow.ts` 의 몸통은 이미 `redactions` 를 싣는다(`extrasOf` — 확인함).

`grep -n "engine\.\(lineJudge\|lineInfo\|lineReplace\|imageJudge\)\|askLineInfo(" src/app` 로 엔진을 부르는 곳을 모두 찾아(`line-format-flow.ts`·`line-revert-flow.ts`·`replace-flow.ts`·`image-edit-inputs.ts` 의 `imageJudgeBody`·미리보기가 줄 정보를 받는 길) 같은 꼴로 싣는다. 빠뜨린 곳이 없는지는 Step 7 의 시험과 과제 16 의 검증이 본다.

`src/app/line-flow.test.ts` 에 더한다:

```ts
test("문단 편집이 있는 쪽의 줄 판정·줄 정보 요청은 paragraphs 를 싣는다, 없으면 인자 수가 지금과 같다(D31·GC16)", async () => {
  // 가짜 엔진이 받은 인자를 적는다 → 문단 편집 하나를 paragraph-commit 한 뒤 judge/load: lineJudge 의 일곱째·lineInfo 의 여덟째 인자가 [{ lines: [0, 1], … }]
  // 문단 편집이 없을 때: lineJudge 인자 수 5(signal 까지), lineInfo 인자 수 4 — 기존 시험의 단언 그대로
});
test("문단 편집이 있는 쪽의 줄 판정은 적용된 가리기 영역도 싣는다(F4 — D35·GC19)", async () => {
  // 문단 편집 하나 + addRedaction·markApplied 로 영역 하나를 적용한 상태(paragraph-flow.test.ts 의 held 꼴) → judge: lineJudge 의 여덟째 인자가 [[10, 20, 30, 40]]
  // 문단 편집은 있고 적용 영역이 없으면 여덟째 인자는 undefined, 문단 편집이 없으면 인자 수가 지금과 같다
});
```

- [ ] **Step 7: 통과 확인**

Run: `node --test src/app/paragraph-reduce.test.ts src/app/paragraph-flow.test.ts src/app/line-flow.test.ts && npm test 2>&1 | tail -6 && npm run typecheck`
Expected: 실패 0

- [ ] **Step 8: 커밋한다**

`src/app/wire-app.ts` 는 이 과제에서 고치지 않는다 — 흐름을 호스트에 잇는 것은 과제 13 이다(이 과제의 흐름은 시험으로만 돈다).

```bash
git add src/app/paragraph-opening.ts src/app/paragraph-reduce.ts src/app/paragraph-reduce.test.ts src/app/paragraph-inputs.ts src/app/paragraph-flow.ts src/app/paragraph-flow.test.ts src/app/line-reduce.ts src/app/app-store.ts src/app/app-reduce.ts src/app/line-info-request.ts src/app/line-flow.ts src/app/line-flow.test.ts src/app/line-format-flow.ts src/app/line-revert-flow.ts src/app/replace-flow.ts src/app/image-edit-inputs.ts
git commit -m "문단 편집의 사건·흐름과 줄 요청의 문단 싣기 — 5단계 D 과제 12"
```

---

### Task 13: 첫 화면 — [문단으로 편집] 단추·조각 로더·자리

**첫 화면에 드는 파일(D38 — 개정 1 I4):** 이 과제의 넷 — `paragraph-session.ts`(초안 저장소)·`paragraph-chunk.ts`(조각 불러오기)·`ParagraphToggle.tsx`(단추와 문구 여섯)·`ParagraphSlot.tsx`(자리). 이 넷은 `src/app/paragraph-flow.ts`·`paragraph-text.ts`·`src/core/paragraph-join.ts`·`paragraph-edit-shape.ts` 를 **값으로 가져오지 않는다**(타입만) — 후보 계산·처음 글·거절 문구·판정 요청·표시는 모두 조각(`paragraph-ui.ts`) 안이다. 엔진 모듈은 `import type` 만 한다(GC21). 과제 12 가 넣은 `paragraph-reduce.ts`·`paragraph-inputs.ts`·`core/paragraph-edits.ts` 와 과제 11 의 `paragraph-summary.ts` 는 상태·요청·요약의 배선이라 첫 화면에 남는다(조각으로 옮길 수 없다 — 문단 편집이 든 문서의 줄 요청·저장·실행 취소가 조각 없이도 맞아야 한다).

**Files:**
- Create: `src/ui/paragraph-session.ts`, `src/ui/paragraph-chunk.ts`, `src/ui/ParagraphToggle.tsx`, `src/ui/ParagraphSlot.tsx`, `src/ui/paragraph-ui.ts`(조각의 입구), `src/ui/paragraph-open.ts`(조각 — 열기), `src/ui/ParagraphLayer.tsx`(조각 — 이 과제에서는 빈 컴포넌트: 과제 14 가 입력 칸을, 과제 15 가 표시를 채운다)
- Modify(걸이만): `src/ui/object-host.ts:33-53`(`paragraphs?: ParagraphWiring`), `src/ui/LineEditor.tsx:192`(판정 자리 아래 단추), `src/ui/LineLayer.tsx:183-184`(자리), `src/app/wire-app.ts`
- Test: `src/ui/paragraph-session.test.ts`

**먼저 읽는다:** `src/ui/redact-chunk.ts`(`createChunkLoader`), `src/ui/form-chunk.ts`, `src/ui/FormSlot.tsx`, `src/ui/LineEditor.tsx:149-200`(닫기·끝내기 함수의 이름), `src/ui/useDelayGate.ts`, `src/ui/object-host.ts:84-100`(`FormWiring` 의 꼴), GC7(로딩 표)·D22·D23.

**Interfaces:**
- Consumes: `createParagraphFlow`·`ParagraphFlow`(과제 12 — 조각의 `paragraph-open.ts` 만), `paragraphRefusalText`(과제 11 — 조각만), `createChunkLoader`, `useDelayGate`.
- Produces:

```ts
// paragraph-session.ts
export interface ParagraphSession { readonly page: PageId; readonly chain: readonly number[]; readonly lines: readonly number[]; readonly text: string; readonly taken: readonly number[]; readonly reopened: boolean; readonly font?: LineFontChoice }
export interface ParagraphSessionStore {
  getState(): ParagraphSession | null;
  subscribe(listener: () => void): () => void;
  open(session: ParagraphSession): void;
  update(patch: Partial<Pick<ParagraphSession, "lines" | "text" | "font">>): void;
  close(): void;
}
export function createParagraphSession(): ParagraphSessionStore;
// paragraph-chunk.ts
export type ParagraphUiModule = typeof import("./paragraph-ui.ts");
export const loadParagraphUi: () => Promise<ParagraphUiModule>;
export const paragraphUiLoaded: () => ParagraphUiModule | null;
// object-host.ts
/** 문단 편집 연결. 흐름은 싣지 않는다 — 조각이 받은 뒤 store·engine 으로 짓는다(paragraphFlowOf — D38) */
export interface ParagraphWiring { readonly store: AppStore; readonly engine: Pick<EngineClient, "paragraphCandidate" | "paragraphJudge">; readonly session: ParagraphSessionStore }   // 둘 다 import type
ObjectHost.paragraphs?: ParagraphWiring
// ParagraphToggle.tsx
export function ParagraphToggle(p: { readonly host: ObjectHost; readonly page: PageId; readonly line: number; readonly infos: readonly LineInfo[]; readonly dirty: boolean; readonly onOpened: () => void }): JSX.Element | null;
// paragraph-open.ts(조각)
export function paragraphFlowOf(wiring: ParagraphWiring): ParagraphFlow;
/** null = 열렸다, 글 = 열지 못한 까닭 문구. 엔진 오류는 던진다 */
export function openParagraph(wiring: ParagraphWiring, page: PageId, line: number, infos: readonly LineInfo[], signal?: AbortSignal): Promise<string | null>;
// ParagraphSlot.tsx
/** view = 그 쪽의 줄 정보(lines·paragraphs). 조각을 받은 뒤에만 조각의 ParagraphLayer(표시 + 입력 칸)를 그린다 */
export function ParagraphSlot(p: { readonly page: PageId; readonly host: ObjectHost; readonly matrix: Matrix; readonly view: LinePageInfo }): JSX.Element | null;
// paragraph-ui.ts(조각의 입구)
export { ParagraphLayer } from "./ParagraphLayer.tsx";   // 이 과제에서는 빈 컴포넌트 — 과제 14·15 가 채운다
export { openParagraph, paragraphFlowOf } from "./paragraph-open.ts";
```

- [ ] **Step 1: 세션 저장소의 실패하는 시험을 쓴다**

```ts
// src/ui/paragraph-session.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PageId } from "../core/doc-state.ts";
import { createParagraphSession } from "./paragraph-session.ts";

const page = "s:0" as PageId;

test("열기·고치기·닫기를 알리고, 같은 값으로 고치면 알리지 않는다", () => {
  const s = createParagraphSession();
  let n = 0;
  const off = s.subscribe(() => n++);
  assert.equal(s.getState(), null);
  s.open({ page, chain: [0, 1, 2], lines: [0, 1], text: "가 나", taken: [], reopened: false });
  s.update({ text: "가 나 다" });
  const held = s.getState();
  s.update({ text: "가 나 다" });
  assert.equal(s.getState(), held);
  assert.equal(n, 2);
  s.update({ lines: [0, 1, 2] });
  assert.deepEqual(s.getState()!.lines, [0, 1, 2]);
  s.close();
  assert.equal(s.getState(), null);
  off();
  s.open({ page, chain: [0, 1], lines: [0, 1], text: "", taken: [], reopened: false });
  assert.equal(n, 4);
});

test("닫힌 세션의 update 는 아무것도 하지 않는다", () => {
  const s = createParagraphSession();
  s.update({ text: "가" });
  assert.equal(s.getState(), null);
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test src/ui/paragraph-session.test.ts` / Expected: FAIL(모듈 없음)

- [ ] **Step 3: 저장소·로더·자리를 구현한다**

```ts
// src/ui/paragraph-session.ts
// 열린 문단 편집 하나의 초안(5단계 D — 계획 D22). 첫 화면 번들에 든다(단추가 열고, 조각의 문단 입력 칸이 읽고 고친다). 한 번에 하나만 열린다.
import type { PageId } from "../core/doc-state.ts";
import type { LineFontChoice } from "../core/glyph-font-key.ts";

/** chain = 엔진 후보(줄 더하기의 한계), lines = 지금 묶은 줄(위 → 아래, chain 의 이어진 부분), text = 입력란의 글,
 *  taken = 그 쪽의 다른 문단 편집에 든 줄(더할 수 없다 — D40), reopened = 이미 있던 문단 편집을 다시 열었다 */
export interface ParagraphSession { readonly page: PageId; readonly chain: readonly number[]; readonly lines: readonly number[]; readonly text: string; readonly taken: readonly number[]; readonly reopened: boolean; readonly font?: LineFontChoice }
export interface ParagraphSessionStore {
  getState(): ParagraphSession | null;
  subscribe(listener: () => void): () => void;
  open(session: ParagraphSession): void;
  update(patch: Partial<Pick<ParagraphSession, "lines" | "text" | "font">>): void;
  close(): void;
}

const sameLines = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((n, i) => n === b[i]);

export function createParagraphSession(): ParagraphSessionStore {
  let state: ParagraphSession | null = null;
  const listeners = new Set<() => void>();
  const set = (next: ParagraphSession | null): void => {
    if (next === state) return;
    state = next;
    for (const l of [...listeners]) l();
  };
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    open: (session) => set(session),
    update(patch) {
      if (state === null) return;
      const next = { ...state, ...patch };
      if (next.text === state.text && sameLines(next.lines, state.lines) && next.font === state.font) return;
      set(next);
    },
    close: () => set(null),
  };
}
```

```ts
// src/ui/paragraph-chunk.ts
// 문단 화면 덩어리 늦게 불러오기(5단계 D — 계획 D22·D27). form-chunk.ts 와 같은 꼴 — paragraph-ui.ts 를 정적으로 가져오면 첫 화면에 합쳐진다.
import { createChunkLoader } from "./redact-chunk.ts";

export type ParagraphUiModule = typeof import("./paragraph-ui.ts");

const paragraphUi = createChunkLoader<ParagraphUiModule>(() => import("./paragraph-ui.ts"));

/** 문단 화면 덩어리를 받는다(실패하면 다음 부름에서 다시 시도) */
export const loadParagraphUi = (): Promise<ParagraphUiModule> => paragraphUi.load();

/** 이미 받은 문단 화면 덩어리(없으면 null) */
export const paragraphUiLoaded = (): ParagraphUiModule | null => paragraphUi.loaded();
```

```tsx
// src/ui/ParagraphToggle.tsx
// [문단으로 편집] 단추(5단계 D — 스펙 5.4, 계획 D22·D23·D38). 줄 입력 칸의 판정 자리 아래에 놓인다(첫 화면 번들).
// 첫 화면에 드는 문단 화면은 이 단추와 조각 불러오기뿐이다 — 후보 계산·처음 글·거절 문구는 조각(paragraph-ui)의 openParagraph 가 한다.
// 누르면 단추를 즉시 비활성으로 두고(스피너는 200ms 뒤 — useDelayGate) 조각 받기와 열기를 한 작업으로 기다린다(GC7 — 표시 하나).
// 묶을 수 없으면 그 까닭을, 조각을 받지 못했거나 엔진이 실패하면 저마다의 문구를 같은 자리에 보인다(다시 누르면 다시 시도).
// 양식 모드가 켜져 있거나(D23) 줄 입력 칸에 고치던 글이 있으면(초안을 말없이 버리지 않는다) 비활성 + 까닭.
import { useEffect, useRef, useState, useSyncExternalStore, type JSX } from "react";
import type { PageId } from "../core/doc-state.ts";
import type { LineInfo } from "../core/line-info.ts";
import type { FormWiring, ObjectHost, ParagraphWiring } from "./object-host.ts";
import { loadParagraphUi } from "./paragraph-chunk.ts";
import { useDelayGate } from "./useDelayGate.ts";

interface Props { readonly host: ObjectHost; readonly page: PageId; readonly line: number; readonly infos: readonly LineInfo[]; readonly dirty: boolean; readonly onOpened: () => void }

/** 첫 화면의 문단 문구는 이 여섯뿐이다(나머지는 조각의 paragraph-text.ts) */
const TEXT = {
  toggle: "문단으로 편집",
  busy: "문단을 찾는 중",
  formOn: "양식 채우기를 끄면 문단으로 고칠 수 있습니다.",
  dirty: "고치던 줄을 끝내거나 취소한 뒤 문단으로 편집할 수 있습니다.",
  loadFailed: "문단 편집 화면을 불러오지 못했습니다. 다시 눌러 주세요.",
  failed: "문단을 찾지 못했습니다. 다시 눌러 주세요.",
} as const;

const NEVER = (): (() => void) => () => {};
const formOn = (forms: FormWiring | undefined): boolean => forms !== undefined && forms.store.getState().mode === "on";

/** 조각을 받고 연다. 돌려주는 것: null = 열렸다, 글 = 같은 자리에 보일 문구. 끊겼으면(signal) 아무것도 열지 않고 undefined */
async function openWith(p: Props & { readonly paragraphs: ParagraphWiring }, signal: AbortSignal): Promise<string | null | undefined> {
  let ui;
  try { ui = await loadParagraphUi(); } catch { return TEXT.loadFailed; }
  if (signal.aborted) return undefined;
  try {
    const note = await ui.openParagraph(p.paragraphs, p.page, p.line, p.infos, signal);
    return signal.aborted ? undefined : note;
  } catch {
    return signal.aborted ? undefined : TEXT.failed;
  }
}

function ToggleOn(p: Props & { readonly paragraphs: ParagraphWiring }): JSX.Element {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const formBlocked = useSyncExternalStore(p.host.forms?.store.subscribe ?? NEVER, () => formOn(p.host.forms));
  const blocked = formBlocked || p.dirty;
  const spin = useDelayGate(busy);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []); // 닫히면(줄 입력 칸이 사라지면) 기다리던 열기를 끊는다 — 답이 와도 세션을 열지 않는다
  const run = async (): Promise<void> => {
    if (busy || blocked) return;
    const ctl = new AbortController();
    pending.current = ctl;
    setBusy(true);
    setNote(null);
    const result = await openWith(p, ctl.signal);
    if (result === undefined) return; // 끊겼다 — 사라진 컴포넌트의 상태를 건드리지 않는다
    setBusy(false);
    if (result === null) p.onOpened();
    else setNote(result);
  };
  return (
    <div className="paragraph-toggle" aria-busy={busy || undefined}>
      <button type="button" className="paragraph-toggle__button" aria-disabled={busy || blocked || undefined} onClick={() => void run()}>
        <span>{TEXT.toggle}</span>
        <span className="paragraph-toggle__spin" data-on={spin || undefined} aria-hidden="true" />
      </button>
      <span className="paragraph-toggle__note" role="status" aria-live="polite">
        {formBlocked ? TEXT.formOn : p.dirty ? TEXT.dirty : busy && spin ? TEXT.busy : note ?? ""}
      </span>
    </div>
  );
}

export function ParagraphToggle(p: Props): JSX.Element | null {
  return p.host.paragraphs === undefined ? null : <ToggleOn {...p} paragraphs={p.host.paragraphs} />;
}
```

M6(개정 1)로 바뀐 것: ① 열기를 기다리는 사이 줄 입력 칸이 닫히면(언마운트) 기다리던 열기를 끊는다 — 답이 와도 세션을 열지 않고 사라진 컴포넌트의 상태를 건드리지 않는다 ② 조각을 받지 못한 것(`loadFailed`)과 엔진이 실패한 것(`failed`)의 문구가 다르다 ③ 줄 입력 칸에 고치던 글이 있으면(`dirty`) 단추가 비활성이고 까닭을 보인다 — 초안을 말없이 버리지 않는다.

```ts
// src/ui/paragraph-open.ts
// 문단 열기(5단계 D — 계획 D22·D38·D40). 문단 조각(paragraph-ui)에만 든다: 첫 화면의 단추는 조각을 받은 뒤 이 함수만 부른다.
// 흐름(후보 계산·처음 글·다시 열기)은 연결(wiring)마다 하나를 지어 둔다.
import { createParagraphFlow, type ParagraphFlow } from "../app/paragraph-flow.ts";
import { paragraphRefusalText } from "../app/paragraph-text.ts";
import type { PageId } from "../core/doc-state.ts";
import type { LineInfo } from "../core/line-info.ts";
import type { ParagraphWiring } from "./object-host.ts";

const flows = new WeakMap<ParagraphWiring, ParagraphFlow>();

/** 그 연결의 문단 흐름(처음 부를 때 짓는다) */
export function paragraphFlowOf(wiring: ParagraphWiring): ParagraphFlow {
  let flow = flows.get(wiring);
  if (flow === undefined) {
    flow = createParagraphFlow({ store: wiring.store, engine: wiring.engine });
    flows.set(wiring, flow);
  }
  return flow;
}

/** 누른 줄로 문단 세션을 연다. null = 열렸다, 글 = 열지 못한 까닭 문구. 엔진 오류는 던진다(단추가 문구로 바꾼다) */
export async function openParagraph(wiring: ParagraphWiring, page: PageId, line: number, infos: readonly LineInfo[], signal?: AbortSignal): Promise<string | null> {
  const opened = await paragraphFlowOf(wiring).open(page, line, infos, signal);
  if (signal?.aborted === true) return null; // 끊겼다 — 세션을 열지 않는다(부른 쪽이 signal 을 먼저 본다)
  if (!opened.ok) return paragraphRefusalText(opened.reason);
  const { chain, lines, text, taken, reopened, font } = opened.opening;
  wiring.session.open({ page, chain, lines, text, taken, reopened, ...(font !== undefined ? { font } : {}) });
  return null;
}
```

단추의 스피너 자리(`paragraph-toggle__spin`)는 늘 폭을 차지한다(보일 때만 돌린다 — 단추 폭이 흔들리지 않게). 스타일은 줄 입력 칸의 CSS 파일(`LineEditor` 가 가져오는 것 — `grep -n "\.css" src/ui/LineEditor.tsx`)에 더한다: 기존 줄 입력 칸의 스피너 클래스(`line-editor` 의 것)와 같은 회전·`prefers-reduced-motion: reduce` 규칙을 쓰고(새 keyframes 를 만들지 않는다), 색·모서리는 그 파일이 쓰는 토큰 변수를 쓴다. `aria-disabled` 인 단추는 그 파일의 비활성 모양 규칙을 따른다(`disabled` 속성을 쓰지 않는 까닭: 포커스를 잃지 않게 — 기존 줄 층 단추와 같다).

```tsx
// src/ui/ParagraphSlot.tsx
// 첫 화면 번들 쪽의 문단 자리(5단계 D — FormSlot 꼴, D38). 문단 화면 덩어리(paragraph-ui.ts)를 정적으로 가져오지 않고, 받은 뒤에만(paragraphUiLoaded)
// 그 층(표시·입력 칸)을 그린다. 문단 편집은 덩어리를 받은 뒤에만 생기므로 받기 전에는 그릴 것이 없다 — 이 자리에 로딩 표시는 없다(기다림은 단추가 보인다).
import { useSyncExternalStore, type JSX } from "react";
import type { Matrix } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { LinePageInfo } from "../core/line-info.ts";
import type { ObjectHost, ParagraphWiring } from "./object-host.ts";
import { paragraphUiLoaded } from "./paragraph-chunk.ts";

interface SlotProps { readonly page: PageId; readonly host: ObjectHost; readonly matrix: Matrix; readonly view: LinePageInfo }

function SlotOn({ paragraphs, ...p }: SlotProps & { readonly paragraphs: ParagraphWiring }): JSX.Element | null {
  const session = useSyncExternalStore(paragraphs.session.subscribe, paragraphs.session.getState);
  const ui = paragraphUiLoaded();
  return ui === null ? null : <ui.ParagraphLayer {...p} paragraphs={paragraphs} session={session} />;
}

export function ParagraphSlot(p: SlotProps): JSX.Element | null {
  return p.host.paragraphs === undefined ? null : <SlotOn {...p} paragraphs={p.host.paragraphs} />;
}
```

`src/ui/paragraph-ui.ts`(조각의 입구 — 이 꼴 그대로 끝까지 간다. 빌드가 조각을 따로 내는지 이 과제에서 확인한다):

```ts
// src/ui/paragraph-ui.ts
// 문단 화면 덩어리의 입구(5단계 D — 계획 D22·D38). 첫 화면은 이 파일을 paragraph-chunk.ts 의 동적 import 로만 받는다.
// 흐름·잇기·문구 표·판정 요청·입력 칸·표시가 모두 이 덩어리 안이다.
export { ParagraphLayer } from "./ParagraphLayer.tsx";
export { openParagraph, paragraphFlowOf } from "./paragraph-open.ts";
```

`src/ui/ParagraphLayer.tsx` 는 이 과제에서 `export function ParagraphLayer(_p: { readonly page: PageId; readonly host: ObjectHost; readonly matrix: Matrix; readonly view: LinePageInfo; readonly paragraphs: ParagraphWiring; readonly session: ParagraphSession | null }): null { return null; }` 로 만들고(과제 14·15 가 파일을 통째로 쓴다), 커밋에 넣는다.

`src/ui/object-host.ts` — `FormWiring` 아래에 `ParagraphWiring` 을, `ObjectHost` 에 `readonly paragraphs?: ParagraphWiring;` 를 더한다(주석: 5단계 D — 문단 편집 연결. 없으면 단추·자리가 그려지지 않는다). `src/app/wire-app.ts` — `host` 를 짓는 곳에 `paragraphs: { store, engine, session: createParagraphSession() }`(**`createParagraphFlow` 를 여기서 가져오지 않는다** — 가져오면 흐름·잇기·문구 표가 첫 화면에 든다. `object-host.ts` 는 `AppStore`·`EngineClient` 를 `import type` 으로만 가져온다). 문서가 바뀔 때(`document-swap.ts` 가 줄 흐름을 `reset` 하는 자리)에 `session.close()` 를 부른다.

`src/ui/LineEditor.tsx:192` — `LineVerdictNote` 바로 아래에 `<ParagraphToggle host={host} page={draft.page} line={draft.line.line} infos={infos} dirty={draft.text !== draft.line.text} onOpened={() => close("dropped")} />` 를 둔다(`draft.page`·`draft.line`(= `LineInfo`)·`close("dropped")`(Escape 의 길)는 그 파일에서 확인한 이름이다). `infos`(그 쪽의 줄 정보 목록)는 `LineLayer` 가 `LineEditor` 에 새 prop `infos={view.lines}` 로 넘긴다. `src/ui/LineLayer.tsx:183-184` — `LineEditor` 를 그리는 자리 옆에 `<ParagraphSlot page={page} host={host} matrix={matrix} view={view} />`(같은 층 — `LineEditor` 가 받는 `matrix`, 그 쪽의 줄 정보 `view`: `view.lines`·`view.paragraphs`).

- [ ] **Step 4: 통과 확인**

Run: `node --test src/ui/paragraph-session.test.ts && npm test 2>&1 | tail -6 && npm run typecheck && npm run build 2>&1 | tail -30`
Expected: 시험 PASS. 빌드 출력에 `paragraph-ui-*.js` 조각이 따로 있다. 첫 화면 크기를 잰다: `node -e "import('./scripts/verify/first-screen.mjs').then(async (m) => console.log(await m.firstScreenJs('dist')))"`(그 모듈의 실제 내보내기·인자는 파일을 열어 확인한다) — **기준값은 과제 11 의 Step 0 이 재서 원장에 적어 둔 값**(문단 코드가 앱·화면에 하나도 없을 때 — 개정 2 F15)이다 — 과제 11·12 가 넣은 요약·리듀서·요청 싣기까지 합친 증가를 본다. 증가(gzip)를 보고와 원장에 적는다. **1.5 KB 를 넘으면 이 과제에서 옮긴다**(R13 — 뒤 과제로 미루지 않는다): ① `npm run build` 출력에서 `paragraph-ui-*.js` 가 아닌 조각에 `문단으로 편집` 말고 문단 문구(예: `다시 흘릴 수 없습니다`)가 들어 있는지 `grep -l` 로 본다 — 있으면 첫 화면 파일이 `paragraph-text.ts`·`paragraph-flow.ts` 를 값으로 가져온 것이다 ② `core/paragraph-edits.ts` 에서 첫 화면이 쓰지 않는 함수(예: `paragraphEditSerial` 은 `content-key.ts` 가 쓰므로 남는다 — 쓰는 곳을 `grep` 으로 확인)를 `paragraph-edit-shape.ts` 쪽으로 옮긴다 ③ 그래도 넘으면 수치와 남은 파일 목록을 보고하고 멈춘다(조정자 판정).

- [ ] **Step 5: 브라우저에서 누름을 확인한다(D23)**

`npm run dev`(포트 5183) → Playwright 자기 탭에서 표본 하나(본문 문단이 있는 것 — 과제 2 의 측정 보고에서 후보가 많은 문서)를 열고: ① 본문 줄을 눌러 줄 입력 칸이 열리면 판정 자리 아래에 [문단으로 편집] 이 보인다 ② 누르면 단추가 즉시 비활성이 되고 조각을 받은 뒤 줄 입력 칸이 닫힌다(문단 입력 칸은 과제 14 뒤에 보인다 — 여기서는 세션이 열렸는지만 `browser_evaluate` 없이 화면의 닫힘으로 본다) ③ 양식이 있는 표본에서 양식 모드를 켜면 단추가 비활성이고 까닭 문구가 보인다 ④ 두 줄이 못 되는 줄(제목)에서 누르면 "이 줄은 문단으로 묶을 수 없습니다" 가 보인다 ⑤ 줄 입력 칸에서 글자를 하나 고친 채로는 단추가 비활성이고 "고치던 줄을 끝내거나 취소한 뒤…" 가 보인다 ⑥ 단추를 누른 직후 Escape 로 줄 입력 칸을 닫으면 문단 입력 칸이 뒤늦게 열리지 않는다. 확인한 것과 보지 못한 것을 보고에 나눠 적는다. dev 서버는 끝나면 내린다.

- [ ] **Step 6: 커밋한다**

```bash
git add src/ui/paragraph-session.ts src/ui/paragraph-session.test.ts src/ui/paragraph-chunk.ts src/ui/ParagraphToggle.tsx src/ui/ParagraphSlot.tsx src/ui/paragraph-ui.ts src/ui/paragraph-open.ts src/ui/ParagraphLayer.tsx src/ui/object-host.ts src/ui/LineEditor.tsx src/ui/LineLayer.tsx src/app/wire-app.ts
git add <단추 스타일을 더한 CSS 파일·document-swap.ts>
git commit -m "[문단으로 편집] 단추·조각 로더·자리 — 5단계 D 과제 13"
```

---

### Task 14: 조각 — 문단 입력 칸

**Files:**
- Create: `src/ui/ParagraphEditor.tsx`(53줄 — 함수 29줄), `src/ui/ParagraphTools.tsx`, `src/ui/ParagraphVerdictNote.tsx`, `src/ui/useParagraphInput.ts`, `src/ui/useParagraphFinish.ts`, `src/ui/useParagraphJudge.ts`, `src/ui/paragraph-judge-run.ts`(판정 한 걸음 — 개정 2 F12), `src/ui/ParagraphEditor.css`, `src/ui/paragraph-editor-keys.ts`, `src/ui/paragraph-select.ts`(개정 1 I9 — 입력 칸을 함수 50줄 안으로 나눴다: 입력·조합 / 끝내기 / 도구 줄 / 판정 자리)
- Modify: `src/ui/ParagraphLayer.tsx`(열린 세션이 이 쪽의 것이면 입력 칸을 그린다 — 과제 15 가 표시를 더해 아래 코드의 꼴이 된다), `src/ui/paragraph-marks.ts`(이 과제에서는 `unionRect` 하나만 — 과제 15 가 표시 계산을 더한다)
- Test: `src/ui/paragraph-editor-keys.test.ts`, `src/ui/paragraph-select.test.ts`, `src/ui/paragraph-judge-run.test.ts`

**먼저 읽는다:** `src/ui/LineEditor.tsx` 전체와 `src/ui/useLineDraftInput.ts`(조합 중 Enter·붙여 넣기 규칙), `src/ui/useLineJudge.ts`(늦은 답 버리기·`AbortController`·지연 스피너의 꼴), `src/ui/LineVerdictNote.tsx`(판정 자리의 네 상태), `src/ui/LineFontChooser.tsx`(없는 글자 → 글꼴 고르기 — 받는 props), `src/ui/line-marks.ts:47`(`editingRect` — PDF 상자 → 층 사각형), GC7·D22·D23.

**Interfaces:**
- Consumes: `ParagraphWiring`·`ParagraphSession`(과제 13), `paragraphFlowOf`(과제 13 — 조각의 흐름), `ParagraphFlow.judge`·`finish`·`revert`, `initialText`(과제 12 — `paragraph-opening.ts`), `cleanParagraphText`·`joinLines`, `PARAGRAPH_TEXT`·`paragraphRefusalText`.
- 이 과제의 파일은 모두 문단 조각에만 든다 — **첫 화면에 드는 새 파일은 없다**(D38).
- Produces:

```ts
// paragraph-editor-keys.ts
export type ParagraphKey = "finish" | "cancel" | "none";
/** composing = compositionstart~end 사이의 ref. 세 겹(ref·isComposing·keyCode 229) 가운데 하나라도 참이면 none — 줄 입력 칸(lineEditorKey)과 같다(개정 1 I10) */
export function paragraphKey(e: { readonly key: string; readonly isComposing: boolean; readonly keyCode?: number }, composing: boolean): ParagraphKey;
export function pasteText(raw: string): string;                         // 줄바꿈·탭 → 공백(정리는 cleanParagraphText 가)
// paragraph-select.ts
export type Grow = "add-above" | "add-below" | "drop-above" | "drop-below";
export function canGrow(chain: readonly number[], lines: readonly number[], how: Grow): boolean;
export function growLines(chain: readonly number[], lines: readonly number[], how: Grow): number[];   // 할 수 없으면 같은 줄들
export type GrowResult = { readonly ok: true; readonly lines: number[]; readonly text: string } | { readonly ok: false; readonly reason: "edge" | "in-other-paragraph" | "edited" };
/** 더하기는 고친 글을 버리지 않고 더한 줄의 지금 글을 잇는다. 다른 문단 편집의 줄이면 in-other-paragraph. 빼기는 글을 고치지 않았을 때만(D40) */
export function growSession(s: Pick<ParagraphSession, "chain" | "lines" | "text" | "taken">, infos: readonly LineInfo[], how: Grow): GrowResult;
// useParagraphJudge.ts
/** paused(조합 중)에는 묻지 않고 pending 도 거짓이다 — 조합이 끝나면 한 번 묻는다(I10·F12). 몸통은 paragraph-judge-run.ts 의 runParagraphJudge */
export function useParagraphJudge(flow: ParagraphFlow, page: PageId, draft: ParagraphDraft, paused: boolean): ParagraphJudging;
// useParagraphInput.ts
export function useParagraphInput(store: ParagraphSessionStore, act: (k: "finish" | "cancel") => void, touched: () => void): ParagraphInput;   // { paused, props: onChange·onKeyDown·onCompositionStart·onCompositionEnd }
// useParagraphFinish.ts
export function useParagraphFinish(flow: ParagraphFlow, page: PageId, draft: ParagraphDraft, onDone: () => void, onError: () => void): ParagraphFinishing;   // { settling, confirm, finished, finish, reset }
// ParagraphTools.tsx · ParagraphVerdictNote.tsx — 아래 코드의 props 그대로
export function verdictText(j: ParagraphJudgement | null, failed: boolean, lines: readonly number[]): string;
// ParagraphEditor.tsx
export function ParagraphEditor(p: { readonly page: PageId; readonly host: ObjectHost; readonly matrix: Matrix; readonly infos: readonly LineInfo[]; readonly paragraphs: ParagraphWiring; readonly session: ParagraphSession }): JSX.Element;
```

- [ ] **Step 1: 순수 함수의 실패하는 시험을 쓴다**

```ts
// src/ui/paragraph-editor-keys.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { paragraphKey, pasteText } from "./paragraph-editor-keys.ts";

test("paragraphKey: 조합 중이 아닌 Enter = 끝내기, Escape = 취소", () => {
  assert.equal(paragraphKey({ key: "Enter", isComposing: false }, false), "finish"); // 줄바꿈은 없다(D22) — Shift+Enter 도 같다
  assert.equal(paragraphKey({ key: "Escape", isComposing: false }, false), "cancel");
  assert.equal(paragraphKey({ key: "a", isComposing: false }, false), "none");
});

test("paragraphKey: 조합의 세 겹 — ref 만 참이어도, isComposing 만 참이어도, keyCode 229 만이어도 Enter·Escape 는 입력기의 것", () => {
  assert.equal(paragraphKey({ key: "Enter", isComposing: false }, true), "none"); // ref 만 참(compositionstart~end 사이)
  assert.equal(paragraphKey({ key: "Enter", isComposing: true }, false), "none");
  assert.equal(paragraphKey({ key: "Enter", isComposing: false, keyCode: 229 }, false), "none");
  assert.equal(paragraphKey({ key: "Escape", isComposing: false }, true), "none"); // 조합 취소는 입력기가 한다
});

test("pasteText: 붙여 넣은 줄바꿈·탭은 공백", () => {
  assert.equal(pasteText("가나\r\n다라\n마\t바"), "가나 다라 마 바");
});
```

```ts
// src/ui/paragraph-select.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { LineInfo } from "../core/line-info.ts";
import { canGrow, growLines, growSession } from "./paragraph-select.ts";

const CHAIN = [3, 4, 5, 6, 7];

test("더하기: 사슬 안에서 위·아래로 한 줄씩, 사슬 끝에서는 할 수 없다", () => {
  assert.deepEqual(growLines(CHAIN, [5, 6], "add-above"), [4, 5, 6]);
  assert.deepEqual(growLines(CHAIN, [5, 6], "add-below"), [5, 6, 7]);
  assert.equal(canGrow(CHAIN, [3, 4], "add-above"), false);
  assert.equal(canGrow(CHAIN, [6, 7], "add-below"), false);
  assert.deepEqual(growLines(CHAIN, [3, 4], "add-above"), [3, 4]);
});

test("빼기: 두 줄 밑으로는 뺄 수 없다(D11)", () => {
  assert.deepEqual(growLines(CHAIN, [4, 5, 6], "drop-above"), [5, 6]);
  assert.deepEqual(growLines(CHAIN, [4, 5, 6], "drop-below"), [4, 5]);
  assert.equal(canGrow(CHAIN, [5, 6], "drop-above"), false);
  assert.equal(canGrow(CHAIN, [5, 6], "drop-below"), false);
});

test("사슬에 없는 줄이 섞인 선택은 바꾸지 않는다", () => {
  assert.equal(canGrow(CHAIN, [1, 2], "add-below"), false);
  assert.deepEqual(growLines(CHAIN, [1, 2], "add-below"), [1, 2]);
});

const P = "a".repeat(16);
const info = (n: number, text: string): LineInfo => ({ line: n, print: P, text } as LineInfo);
const INFOS = [info(3, "가나"), info(4, "다라"), info(5, "word-"), info(6, "wrap here"), info(7, "끝")];

test("growSession(D40): 줄을 더하면 고친 글을 버리지 않고 더한 줄의 지금 글을 잇기 규칙으로 잇는다", () => {
  const s = { chain: CHAIN, lines: [5, 6], text: "고친 글", taken: [] };
  assert.deepEqual(growSession(s, INFOS, "add-above"), { ok: true, lines: [4, 5, 6], text: "다라고친 글" }); // 한글↔한글은 붙인다
  assert.deepEqual(growSession(s, INFOS, "add-below"), { ok: true, lines: [5, 6, 7], text: "고친 글끝" });
  assert.deepEqual(growSession({ ...s, text: "edited words" }, INFOS, "add-below"), { ok: true, lines: [5, 6, 7], text: "edited words 끝" });
});

test("growSession(D40): 더할 줄이 다른 문단 편집의 것이면 in-other-paragraph, 사슬 끝이면 edge", () => {
  assert.deepEqual(growSession({ chain: CHAIN, lines: [5, 6], text: "wordwrap here", taken: [3, 4] }, INFOS, "add-above"), { ok: false, reason: "in-other-paragraph" });
  assert.deepEqual(growSession({ chain: CHAIN, lines: [6, 7], text: "x", taken: [] }, INFOS, "add-below"), { ok: false, reason: "edge" });
});

test("growSession: 줄 빼기는 글을 고치지 않았을 때만 — 남은 줄의 글로 다시 채운다. 고쳤으면 edited", () => {
  assert.deepEqual(growSession({ chain: CHAIN, lines: [4, 5, 6], text: "다라 wordwrap here", taken: [] }, INFOS, "drop-above"), { ok: true, lines: [5, 6], text: "wordwrap here" });
  assert.deepEqual(growSession({ chain: CHAIN, lines: [4, 5, 6], text: "다라 고침", taken: [] }, INFOS, "drop-above"), { ok: false, reason: "edited" });
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test src/ui/paragraph-editor-keys.test.ts src/ui/paragraph-select.test.ts` / Expected: FAIL(모듈 없음)

- [ ] **Step 3: 순수 함수를 구현한다**

```ts
// src/ui/paragraph-editor-keys.ts
// 문단 입력란의 키 판단(5단계 D — 계획 D22). 줄바꿈이 없는 여러 줄 입력란이다: 조합 중이 아닌 Enter 는 끝내기, 붙여 넣은 줄바꿈은 공백.
// 한글 조합 규칙은 줄 입력 칸(line-editor-keys.ts 의 lineEditorKey)과 같은 세 겹이다 — 조합 중(compositionstart~end 사이의 ref, 또는 isComposing,
// 또는 사파리의 keyCode 229)의 Enter·Escape 는 입력기의 것이다.
export type ParagraphKey = "finish" | "cancel" | "none";

export function paragraphKey(e: { readonly key: string; readonly isComposing: boolean; readonly keyCode?: number }, composing: boolean): ParagraphKey {
  if (composing || e.isComposing || e.keyCode === 229) return "none";
  if (e.key === "Enter") return "finish";
  return e.key === "Escape" ? "cancel" : "none";
}

export const pasteText = (raw: string): string => raw.replace(/\r\n|[\r\n\t]/gu, " ");
```

```ts
// src/ui/paragraph-select.ts
// 문단에 묶은 줄의 범위 연산(5단계 D — 스펙 5.4 "줄을 더하거나 뺀다", 계획 D11·D15·D40). 줄은 엔진 후보 사슬(chain)의 이어진 부분이어야 하고 둘 이상이다.
// 문단 조각에만 든다.
import { initialText } from "../app/paragraph-opening.ts";
import type { LineInfo } from "../core/line-info.ts";
import { cleanParagraphText, joinLines } from "../core/paragraph-join.ts";
import { PARAGRAPH_MIN_LINES } from "../core/paragraph-limits.ts";

export type Grow = "add-above" | "add-below" | "drop-above" | "drop-below";

function span(chain: readonly number[], lines: readonly number[]): { readonly from: number; readonly to: number } | null {
  const from = chain.indexOf(lines[0] ?? -1);
  if (from < 0 || lines.some((n, i) => chain[from + i] !== n)) return null;
  return { from, to: from + lines.length - 1 };
}

export function growLines(chain: readonly number[], lines: readonly number[], how: Grow): number[] {
  const s = span(chain, lines);
  if (s === null) return [...lines];
  const from = how === "add-above" ? s.from - 1 : how === "drop-above" ? s.from + 1 : s.from;
  const to = how === "add-below" ? s.to + 1 : how === "drop-below" ? s.to - 1 : s.to;
  if (from < 0 || to >= chain.length || to - from + 1 < PARAGRAPH_MIN_LINES) return [...lines];
  return chain.slice(from, to + 1);
}

export const canGrow = (chain: readonly number[], lines: readonly number[], how: Grow): boolean => growLines(chain, lines, how).length !== lines.length;

/** edge = 사슬 끝·두 줄 밑, in-other-paragraph = 더할 줄이 다른 문단 편집의 것(D40), edited = 글을 고친 뒤의 줄 빼기(어느 글이 그 줄의 것인지 알 수 없다) */
export type GrowResult = { readonly ok: true; readonly lines: number[]; readonly text: string } | { readonly ok: false; readonly reason: "edge" | "in-other-paragraph" | "edited" };

/**
 * 줄을 더하거나 뺀 뒤의 줄·글(D40). 더하기는 고친 글을 버리지 않는다 — 더한 줄의 지금 글을 잇기 규칙으로 앞(위)·뒤(아래)에 잇는다.
 * 빼기는 글을 고치지 않았을 때만(글 = 그 줄들의 지금 글) — 남은 줄들의 글로 다시 채운다.
 */
export function growSession(
  s: { readonly chain: readonly number[]; readonly lines: readonly number[]; readonly text: string; readonly taken: readonly number[] }, infos: readonly LineInfo[], how: Grow,
): GrowResult {
  const lines = growLines(s.chain, s.lines, how);
  if (lines.length === s.lines.length) return { ok: false, reason: "edge" };
  if (how === "add-above" || how === "add-below") {
    const added = how === "add-above" ? lines[0]! : lines[lines.length - 1]!;
    if (s.taken.includes(added)) return { ok: false, reason: "in-other-paragraph" };
    const t = initialText(infos, [added]);
    return { ok: true, lines, text: cleanParagraphText(joinLines(how === "add-above" ? [t, s.text] : [s.text, t])).text };
  }
  if (cleanParagraphText(s.text).text !== initialText(infos, s.lines)) return { ok: false, reason: "edited" };
  return { ok: true, lines, text: initialText(infos, lines) };
}
```

- [ ] **Step 4: 통과 확인** — Run: `node --test src/ui/paragraph-editor-keys.test.ts src/ui/paragraph-select.test.ts` / Expected: PASS(9 — 사본에서 확인)

- [ ] **Step 5: 판정 훅과 입력 칸을 쓴다**

```ts
// src/ui/useParagraphJudge.ts
// 문단 초안의 미리 판정(5단계 D — GC7: 판정 자리의 스피너, 앞 판정은 그대로 둔다). 초안이 바뀌면 앞 요청을 끊고 다시 묻는다(늦은 답은 버린다).
// paused(한글 조합 중 — D22)에는 묻지 않고 기다림 표시도 내린다: 낱자 상태의 글로 "없는 글자"가 번쩍이지 않게. 조합이 끝나면 한 번 묻는다.
// 효과의 몸통은 paragraph-judge-run.ts(React 없이 시험한다 — 개정 2 F12).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ParagraphDraft, ParagraphFlow } from "../app/paragraph-flow.ts";
import type { PageId } from "../core/doc-state.ts";
import { LINE_JUDGE_DELAY_MS } from "../core/limits.ts";
import type { ParagraphJudgement } from "../core/paragraph-info.ts";
import { isInterruption } from "../engine/errors.ts";
import { runParagraphJudge, type JudgeSink } from "./paragraph-judge-run.ts";

export interface ParagraphJudging { readonly judgement: ParagraphJudgement | null; readonly pending: boolean; readonly failed: boolean; readonly retry: () => void }

export function useParagraphJudge(flow: ParagraphFlow, page: PageId, draft: ParagraphDraft, paused: boolean): ParagraphJudging {
  const [judgement, setJudgement] = useState<ParagraphJudgement | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);
  const key = `${draft.lines.join(",")}|${draft.text}|${draft.font?.key ?? ""}|${nonce}`;
  const latest = useRef(draft);
  latest.current = draft;
  const sink = useMemo((): JudgeSink => ({ pending: setPending, failed: setFailed, judged: setJudgement }), []);
  useEffect(
    () => runParagraphJudge({ paused, delayMs: LINE_JUDGE_DELAY_MS, judge: (signal) => flow.judge(page, latest.current, signal), sink, interrupted: isInterruption }),
    [flow, page, key, paused, sink],
  );
  const retry = useCallback(() => setNonce((n) => n + 1), []);
  return { judgement, pending, failed, retry };
}
```

판정 한 걸음(개정 2 F12 — 효과의 몸통을 React 없이 시험한다. 조합 중에는 묻지 않고 `pending` 도 내린다):

```ts
// src/ui/paragraph-judge-run.ts
// 문단 미리 판정의 한 걸음(5단계 D — 계획 D22, 개정 2 F12). useParagraphJudge 의 효과 몸통을 React 없이 시험할 수 있게 떼어 낸 것이다.
// 멈춤(paused — 한글 조합 중)에는 묻지 않고 기다림 표시도 내린다: 조합하는 동안 판정 자리가 흐려지거나 스피너가 돌지 않는다.
// 멈춤이 풀리면 효과가 다시 돌아(이 함수가 다시 불려) 지연 뒤 한 번 묻는다.
import type { ParagraphJudgement } from "../core/paragraph-info.ts";

export interface JudgeSink {
  readonly pending: (v: boolean) => void;
  readonly failed: (v: boolean) => void;
  readonly judged: (j: ParagraphJudgement) => void;
}
export interface JudgeRun {
  readonly paused: boolean;
  readonly delayMs: number;
  readonly judge: (signal: AbortSignal) => Promise<ParagraphJudgement>;
  readonly sink: JudgeSink;
  /** 끊김(취소)으로 던져진 것인가 — 실패로 치지 않는다 */
  readonly interrupted: (e: unknown) => boolean;
}

/** 돌려주는 것은 정리 함수(앞 요청을 끊는다). 멈춤이면 undefined */
export function runParagraphJudge(run: JudgeRun): (() => void) | undefined {
  if (run.paused) {
    run.sink.pending(false);
    return undefined;
  }
  const ctl = new AbortController();
  run.sink.pending(true);
  run.sink.failed(false);
  const timer = setTimeout(() => {
    run.judge(ctl.signal).then(
      (j) => { if (!ctl.signal.aborted) { run.sink.judged(j); run.sink.pending(false); } },
      (e: unknown) => { if (!ctl.signal.aborted && !run.interrupted(e)) { run.sink.failed(true); run.sink.pending(false); } },
    );
  }, run.delayMs);
  return () => { clearTimeout(timer); ctl.abort(); };
}
```

```ts
// src/ui/paragraph-judge-run.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ParagraphJudgement } from "../core/paragraph-info.ts";
import { runParagraphJudge, type JudgeSink } from "./paragraph-judge-run.ts";

const OK: ParagraphJudgement = { ok: true, verdict: { lines: 2, grown: 0, overlap: false }, unchanged: false, flow: [], overlaps: [], box: [0, 0, 1, 1] };
const tick = () => new Promise((r) => setTimeout(r, 5));
function sinkOf(): { readonly log: string[]; readonly sink: JudgeSink } {
  const log: string[] = [];
  return { log, sink: { pending: (v) => log.push(`pending:${v}`), failed: (v) => log.push(`failed:${v}`), judged: () => log.push("judged") } };
}

test("조합 중(paused)에는 판정을 묻지 않고 기다림 표시도 내린다 — 조합이 끝나면 한 번 묻는다(D22)", async () => {
  let calls = 0;
  const judge = async () => { calls++; return OK; };
  const a = sinkOf();
  assert.equal(runParagraphJudge({ paused: true, delayMs: 0, judge, sink: a.sink, interrupted: () => false }), undefined);
  await tick();
  assert.equal(calls, 0);
  assert.deepEqual(a.log, ["pending:false"]); // 스피너가 남지 않는다
  const b = sinkOf();
  const stop = runParagraphJudge({ paused: false, delayMs: 0, judge, sink: b.sink, interrupted: () => false }); // compositionend 뒤
  await tick();
  assert.equal(calls, 1);
  assert.deepEqual(b.log, ["pending:true", "failed:false", "judged", "pending:false"]);
  stop?.();
});

test("정리 함수는 기다리던 판정을 끊는다 — 늦은 답을 버린다. 끊김은 실패가 아니고, 그 밖의 던짐은 실패", async () => {
  let calls = 0;
  const a = sinkOf();
  const stop = runParagraphJudge({ paused: false, delayMs: 0, judge: async () => { calls++; return OK; }, sink: a.sink, interrupted: () => false });
  stop?.();
  await tick();
  assert.equal(calls, 0);
  assert.deepEqual(a.log, ["pending:true", "failed:false"]);
  const b = sinkOf();
  runParagraphJudge({ paused: false, delayMs: 0, judge: async () => { throw new Error("x"); }, sink: b.sink, interrupted: () => false });
  await tick();
  assert.deepEqual(b.log, ["pending:true", "failed:false", "failed:true", "pending:false"]);
  const c = sinkOf();
  runParagraphJudge({ paused: false, delayMs: 0, judge: async () => { throw new Error("x"); }, sink: c.sink, interrupted: () => true });
  await tick();
  assert.deepEqual(c.log, ["pending:true", "failed:false"]);
});
```

사본에서 이 시험 둘이 통과했다. 훅 자체(React 상태에 잇는 부분)는 그리지 않았다 — 조합 중 판정 자리가 번쩍이지 않는지는 Playwright ④ 와 사람 확인 §6 ㉣ 이 본다(과제 14 보고에 그렇게 적는다).

```ts
// src/ui/useParagraphInput.ts
// 문단 입력란의 입력 처리(5단계 D — 계획 D22). 한글 조합은 줄 입력 칸과 같은 세 겹: compositionstart~end 사이의 ref(composing) + isComposing + keyCode 229.
// 조합 중에는 판정을 미룬다(paused) — 조합이 끝나면 한 번 판정한다. 붙여 넣은 줄바꿈·탭은 공백(정리는 판정·끝내기 앞에서 흐름이 한다).
import { useRef, useState, type ChangeEvent, type CompositionEvent, type KeyboardEvent } from "react";
import { paragraphKey, pasteText } from "./paragraph-editor-keys.ts";
import type { ParagraphSessionStore } from "./paragraph-session.ts";

type Area = HTMLTextAreaElement;
export interface ParagraphInput {
  readonly paused: boolean;
  readonly props: {
    readonly onChange: (e: ChangeEvent<Area>) => void;
    readonly onKeyDown: (e: KeyboardEvent<Area>) => void;
    readonly onCompositionStart: () => void;
    readonly onCompositionEnd: (e: CompositionEvent<Area>) => void;
  };
}

export function useParagraphInput(store: ParagraphSessionStore, act: (k: "finish" | "cancel") => void, touched: () => void): ParagraphInput {
  const composing = useRef(false);
  const [paused, setPaused] = useState(false);
  const write = (value: string): void => { touched(); store.update({ text: pasteText(value) }); };
  return {
    paused,
    props: {
      onChange: (e) => write(e.currentTarget.value),
      onCompositionStart: () => { composing.current = true; setPaused(true); },
      onCompositionEnd: (e) => { composing.current = false; setPaused(false); write(e.currentTarget.value); },
      onKeyDown: (e) => {
        const k = paragraphKey({ key: e.key, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode }, composing.current);
        if (k === "none") return;
        e.preventDefault();
        act(k);
      },
    },
  };
}
```

```ts
// src/ui/useParagraphFinish.ts
// 문단 끝내기(5단계 D — 스펙 8.2, 계획 D17·D22): 판정 → 받아지면 넣고 닫는다. 겹침이면 넣지 않고 알림을 띄운다([적용] 이 accept 로 다시 부른다).
// 기다리는 동안 settling(단추·입력란을 즉시 막는다 — GC7). 엔진이 던지면 미리 판정을 다시 묻는다(판정 자리가 오류 + [다시 시도] 를 보인다).
import { useState } from "react";
import type { ParagraphDraft, ParagraphFlow } from "../app/paragraph-flow.ts";
import type { PageId } from "../core/doc-state.ts";
import type { ParagraphJudgement } from "../core/paragraph-info.ts";

export interface ParagraphFinishing {
  readonly settling: boolean;
  /** 겹침 알림이 떠 있다 */
  readonly confirm: boolean;
  /** 끝내기가 돌려준 판정(거절이면 판정 자리에 보인다). 글을 고치면 지운다(reset) */
  readonly finished: ParagraphJudgement | null;
  readonly finish: (acceptOverlap: boolean) => Promise<void>;
  readonly reset: () => void;
}

export function useParagraphFinish(flow: ParagraphFlow, page: PageId, draft: ParagraphDraft, onDone: () => void, onError: () => void): ParagraphFinishing {
  const [settling, setSettling] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [finished, setFinished] = useState<ParagraphJudgement | null>(null);
  const finish = async (acceptOverlap: boolean): Promise<void> => {
    if (settling) return;
    setSettling(true);
    try {
      const j = await flow.finish(page, draft, acceptOverlap);
      setFinished(j);
      if (j.ok && !j.unchanged && j.verdict.overlap && !acceptOverlap) setConfirm(true);
      else if (j.ok) onDone();
    } catch {
      setFinished(null);
      onError();
    } finally {
      setSettling(false);
    }
  };
  return { settling, confirm, finished, finish, reset: () => { setFinished(null); setConfirm(false); } };
}
```

```tsx
// src/ui/ParagraphTools.tsx
// 문단 입력 칸의 도구 줄(5단계 D — 스펙 5.4): 줄 더하기·빼기, [끝내기]·[취소], 다시 연 문단이면 [원래대로]. 문단 조각에만 든다.
// 줄 더하기·빼기를 할 수 없는 까닭(다른 문단 편집의 줄·글을 고친 뒤의 빼기)은 그 자리 아래 한 줄로 알린다.
import { useState, type JSX } from "react";
import { PARAGRAPH_TEXT, paragraphRefusalText } from "../app/paragraph-text.ts";
import type { LineInfo } from "../core/line-info.ts";
import { canGrow, growSession, type Grow } from "./paragraph-select.ts";
import type { ParagraphSession, ParagraphSessionStore } from "./paragraph-session.ts";

const GROWS: readonly (readonly [Grow, string])[] = [["add-above", PARAGRAPH_TEXT.addAbove], ["add-below", PARAGRAPH_TEXT.addBelow], ["drop-above", PARAGRAPH_TEXT.dropAbove], ["drop-below", PARAGRAPH_TEXT.dropBelow]];

interface Props {
  readonly session: ParagraphSession; readonly store: ParagraphSessionStore; readonly infos: readonly LineInfo[]; readonly settling: boolean;
  readonly onFinish: () => void; readonly onRevert: () => void; readonly onChanged: () => void;
}

export function ParagraphTools({ session, store, infos, settling, onFinish, onRevert, onChanged }: Props): JSX.Element {
  const [note, setNote] = useState("");
  const grow = (how: Grow): void => {
    if (settling) return;
    const r = growSession(session, infos, how);
    if (r.ok) { setNote(""); onChanged(); store.update({ lines: r.lines, text: r.text }); }
    else setNote(r.reason === "in-other-paragraph" ? paragraphRefusalText("in-other-paragraph") : r.reason === "edited" ? PARAGRAPH_TEXT.dropEdited : "");
  };
  return (
    <div className="paragraph-editor__tools">
      {GROWS.map(([how, label]) => (
        <button key={how} type="button" aria-disabled={!canGrow(session.chain, session.lines, how) || settling || undefined} onClick={() => grow(how)}>{label}</button>
      ))}
      <button type="button" aria-disabled={settling || undefined} onClick={onFinish}>{PARAGRAPH_TEXT.finish}</button>
      <button type="button" onClick={() => store.close()}>{PARAGRAPH_TEXT.cancel}</button>
      {session.reopened ? <button type="button" aria-disabled={settling || undefined} onClick={() => { if (!settling) onRevert(); }}>{PARAGRAPH_TEXT.revert}</button> : null}
      <span className="paragraph-editor__tools-note" role="status" aria-live="polite">{note}</span>
    </div>
  );
}
```

```tsx
// src/ui/ParagraphVerdictNote.tsx
// 문단 입력 칸의 판정 자리(5단계 D — GC7·GC8): 판정 중(지연 스피너, 앞 판정은 흐리게 그대로)·거절 까닭·오류 + [다시 시도]·받아짐(다시 나눈 줄 수).
// 끝낼 때 겹침이면 알림 + [적용]·[취소](스펙 8.2). 문단 조각에만 든다.
import type { JSX } from "react";
import { PARAGRAPH_TEXT, paragraphRefusalText } from "../app/paragraph-text.ts";
import type { ParagraphJudgement } from "../core/paragraph-info.ts";

/** 판정 자리의 글. lines = 문단의 줄 번호들(거절의 line 은 원본 줄 번호 — D37) */
export function verdictText(j: ParagraphJudgement | null, failed: boolean, lines: readonly number[]): string {
  if (failed) return PARAGRAPH_TEXT.failed;
  if (j === null) return "";
  if (!j.ok) return paragraphRefusalText(j.reason, j.line, lines);
  return j.unchanged ? "" : `${j.verdict.lines}줄로 다시 흘립니다.`;
}

interface Props {
  readonly shown: ParagraphJudgement | null; readonly lines: readonly number[]; readonly pending: boolean; readonly spin: boolean; readonly failed: boolean;
  readonly confirm: boolean; readonly settling: boolean; readonly onRetry: () => void; readonly onAccept: () => void; readonly onDismiss: () => void;
}

export function ParagraphVerdictNote(p: Props): JSX.Element {
  return (
    <>
      <div className="paragraph-editor__verdict" role="status" aria-live="polite" data-stale={p.pending || undefined}>
        <span className="paragraph-editor__spin" data-on={p.spin || undefined} aria-hidden="true" />
        <span>{p.spin && p.shown === null ? PARAGRAPH_TEXT.judging : verdictText(p.shown, p.failed, p.lines)}</span>
        {p.failed ? <button type="button" onClick={p.onRetry}>{PARAGRAPH_TEXT.retry}</button> : null}
      </div>
      {p.confirm ? (
        <div className="paragraph-editor__overlap" role="alertdialog" aria-label={PARAGRAPH_TEXT.overlap}>
          <span>{PARAGRAPH_TEXT.overlap}</span>
          <button type="button" aria-disabled={p.settling || undefined} onClick={() => { if (!p.settling) p.onAccept(); }}>{PARAGRAPH_TEXT.overlapApply}</button>
          <button type="button" onClick={p.onDismiss}>{PARAGRAPH_TEXT.overlapCancel}</button>
        </div>
      ) : null}
    </>
  );
}
```

`isInterruption` 은 `src/engine/errors.ts` 의 값 import 다 — 이 파일은 조각에만 든다(첫 화면이 아니다). `errors.ts` 가 pdf-lib 를 끌어오지 않는지는 `src/app/line-flow.ts` 가 이미 같은 import 를 쓰는 것으로 확인된다.

```tsx
// src/ui/ParagraphEditor.tsx
// 문단 입력 칸(5단계 D — 스펙 5.4·8.2, 계획 D22). paragraph-ui 조각에만 든다.
//  - 문단 상자: 묶은 줄들의 상자 합(왼쪽 세로줄 — 3.3). 그 위에 줄바꿈 없는 <textarea>(화면에서는 상자 폭으로 흘러 보인다 — 실제 줄 나눔은 엔진이 한다).
//  - 입력·조합·키: useParagraphInput. 미리 판정: useParagraphJudge(조합 중에는 미룬다). 끝내기: useParagraphFinish. 도구 줄: ParagraphTools. 판정 자리: ParagraphVerdictNote.
import { useEffect, useId, useRef, type JSX } from "react";
import type { ParagraphDraft } from "../app/paragraph-flow.ts";
import { PARAGRAPH_TEXT } from "../app/paragraph-text.ts";
import type { Matrix } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { LineInfo } from "../core/line-info.ts";
import { editingRect } from "./line-marks.ts";
import type { ObjectHost, ParagraphWiring } from "./object-host.ts";
import { unionRect } from "./paragraph-marks.ts";
import { paragraphFlowOf } from "./paragraph-open.ts";
import type { ParagraphSession } from "./paragraph-session.ts";
import { ParagraphTools } from "./ParagraphTools.tsx";
import { ParagraphVerdictNote } from "./ParagraphVerdictNote.tsx";
import { useDelayGate } from "./useDelayGate.ts";
import { useParagraphFinish } from "./useParagraphFinish.ts";
import { useParagraphInput } from "./useParagraphInput.ts";
import { useParagraphJudge } from "./useParagraphJudge.ts";
import "./ParagraphEditor.css";

interface Props { readonly page: PageId; readonly host: ObjectHost; readonly matrix: Matrix; readonly infos: readonly LineInfo[]; readonly paragraphs: ParagraphWiring; readonly session: ParagraphSession }

export function ParagraphEditor({ page, matrix, infos, paragraphs, session }: Props): JSX.Element {
  const flow = paragraphFlowOf(paragraphs), store = paragraphs.session;
  const byLine = new Map(infos.map((l) => [l.line, l] as const));
  const own = session.lines.map((n) => byLine.get(n)).filter((l): l is LineInfo => l !== undefined);
  const draft: ParagraphDraft = { lines: session.lines, prints: own.map((l) => l.print), text: session.text, ...(session.font !== undefined ? { font: session.font } : {}) };
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const noteId = useId();
  useEffect(() => { areaRef.current?.focus(); }, []);
  const retryRef = useRef<() => void>(() => {});
  const fin = useParagraphFinish(flow, page, draft, () => store.close(), () => retryRef.current());
  const input = useParagraphInput(store, (k) => { if (k === "cancel") store.close(); else void fin.finish(false); }, fin.reset);
  const judging = useParagraphJudge(flow, page, draft, input.paused);
  retryRef.current = judging.retry;
  const spin = useDelayGate(judging.pending || fin.settling);
  const box = unionRect(own.map((l) => editingRect(matrix, l)));
  const shown = fin.finished !== null && !fin.finished.ok ? fin.finished : judging.judgement;
  return (
    <div className="paragraph-editor" style={{ left: box.left, top: box.top, width: box.width }} aria-busy={judging.pending || fin.settling || undefined}>
      <div className="paragraph-editor__bar" aria-hidden="true" style={{ height: box.height }} />
      <textarea ref={areaRef} className="paragraph-editor__input" aria-label={PARAGRAPH_TEXT.editorLabel} aria-describedby={noteId} rows={own.length}
        style={{ minHeight: box.height }} value={session.text} readOnly={fin.settling} {...input.props} />
      <ParagraphTools session={session} store={store} infos={infos} settling={fin.settling} onChanged={fin.reset}
        onFinish={() => void fin.finish(false)} onRevert={() => { flow.revert(page, session.lines[0]!); store.close(); }} />
      <p id={noteId} className="paragraph-editor__note">{PARAGRAPH_TEXT.note}</p>
      <ParagraphVerdictNote shown={shown} lines={session.lines} pending={judging.pending} spin={spin} failed={judging.failed} confirm={fin.confirm} settling={fin.settling}
        onRetry={judging.retry} onAccept={() => void fin.finish(true)} onDismiss={fin.reset} />
    </div>
  );
}
```

위 코드는 사본에서 타입 오류 없이 섰다(`ParagraphEditor` 함수 29줄 — GC5). 나눈 꼴: 입력·조합·키는 `useParagraphInput`, 끝내기와 겹침 알림은 `useParagraphFinish`, 줄 더하기·빼기와 단추는 `ParagraphTools`, 판정 자리는 `ParagraphVerdictNote`. 조합(I10): `compositionstart` 에서 ref 를 세우고 판정을 멈추며(`paused`), `compositionend` 에서 ref 를 내리고 그때의 글로 저장소를 한 번 갱신한다 → 판정이 한 번 나간다. 조합 중에도 `onChange` 는 저장소를 갱신한다(입력란이 저장소의 글을 보여 주므로 — 멈추는 것은 판정 요청뿐이다).

구현할 때 맞출 것(파일을 열어 확인한 이름으로): ① `editingRect(matrix, line)` 는 `LayerRect`(`src/ui/line-hit.ts` — `left`·`top`·`width`·`height`)를 돌려준다(확인함). `matrix` 는 `LineLayer` 가 `lineMatrix(geometry, scale)` 로 만든 것을 그대로 받는다 ② 글의 정리(`cleanParagraphText`: 공백 접기·앞뒤 공백)는 입력 중에 하지 않는다(치는 공백이 사라진다) — 흐름의 `judge`·`finish` 가 정리한 글을 보내고 저장한다(D36). 줄 더하기는 고친 글을 버리지 않는다(D40 — `growSession`) ③ 없는 글자(`glyph-missing`·`needs`)면 판정 자리에 기존 `LineFontChooser` 를 그 줄 입력 칸이 쓰는 props 그대로 넣고, 고른 글꼴을 `store.update({ font })` 로 초안에 싣는다(GC7 — 글꼴 받기는 기존 진행률 바) ④ 판정이 받아졌으면 다시 나눈 줄 상자(`judgement.flow[i].box`)를 문단 상자 안에 가는 가로줄로 그린다(끝낼 때의 미리보기 — `aria-hidden`) ⑤ 포커스: 닫힐 때 그 쪽의 줄 층으로 포커스를 돌린다(`LineEditor` 가 닫힐 때 하는 것과 같은 함수). ③④⑤ 를 더한 뒤에도 `ParagraphEditor` 함수가 50줄을 넘지 않게 한다 — ③ 은 `ParagraphVerdictNote` 안에, ④ 는 새 작은 컴포넌트(`ParagraphFlowLines`)로 둔다.

`src/ui/ParagraphLayer.tsx` 는 이 과제에서 과제 15 의 코드에서 표시 한 줄(`<ParagraphMarks … />`)과 그 import·`edits`·`infos` 셈을 뺀 꼴로 쓴다(열린 세션이 이 쪽의 것이면 `ParagraphEditor`). `src/ui/paragraph-marks.ts` 는 이 과제에서 `unionRect` 와 그 시험(과제 15 의 시험 파일의 `unionRect` 시험 하나)만 둔다.

`src/ui/ParagraphEditor.css` — `.paragraph-editor { position: absolute; z-index: 3; }`(D23 — 양식 칸 1·줄 입력 칸 2 위), `.paragraph-editor__bar`(왼쪽 3px 세로줄 — 표시와 같은 색 토큰), `.paragraph-editor__input { width: 100%; resize: none; white-space: pre-wrap; overflow-wrap: anywhere; }`, 판정 자리의 `[data-stale]` 은 `opacity: .6`, 스피너는 줄 입력 칸의 회전 규칙·`prefers-reduced-motion: reduce` 를 그대로 쓴다. 색·모서리·간격은 `LineEditor` 의 CSS 가 쓰는 토큰 변수만 쓴다.

- [ ] **Step 6: 통과 확인·브라우저 확인**

Run: `npm test 2>&1 | tail -6 && npm run typecheck && npm run build 2>&1 | tail -20`
Expected: 실패 0, `paragraph-ui-*.js`·`paragraph-ui-*.css` 조각. **첫 화면 크기를 과제 13 과 같은 명령으로 다시 잰다** — 과제 13 뒤와 같아야 한다(조각만 커진다). 다르면 조각의 것이 첫 화면에 샌 것이니 이 과제에서 import 를 고친다(수치를 보고·원장에 적는다).

`npm run dev` → Playwright: ① 본문 줄 → [문단으로 편집] → 문단 상자와 입력란이 뜨고 글이 이어져 있다 ② 낱말을 고치고 Enter → 닫히고 미리보기가 다시 그려진다(얇은 바) ③ [위 줄 더하기] 로 상자가 커지고 **고친 글 앞에 그 줄의 글이 이어진다**(고친 글이 지워지지 않는다), 글을 고치지 않은 채의 [아래 줄 빼기] 는 상자와 글이 줄고, 글을 고친 뒤의 줄 빼기는 까닭 문구가 뜬다 ④ 한글 조합 중 Enter 가 끝내기로 새지 않고, 조합 중에는 판정 자리가 번쩍이지 않는다(입력기를 쓸 수 없는 환경이면 "보지 못했다" 고 적는다 — 사람 확인 §6 에 남는다) ④′ 낱말 뒤에 공백을 치고 멈춰도 "문단 글이 너무 깁니다" 가 뜨지 않고, 글을 모두 지우면 "빈 문단은 쓸 수 없습니다…" 가 뜬다 ⑤ 글을 길게 늘려 아래 내용과 겹치게 하면 알림과 [적용]·[취소] 가 뜬다 ⑥ 실행 취소 한 번으로 문단 편집이 사라진다 ⑦ 양식 모드에서 양식 칸 누름이 문단 입력 칸에 가려지지 않는지(문단 입력 칸이 없을 때)·문단 입력 칸 위 누름이 양식 칸으로 새지 않는지. 본 것과 보지 못한 것을 나눠 보고한다.

- [ ] **Step 7: 커밋한다**

```bash
git add src/ui/ParagraphEditor.tsx src/ui/ParagraphEditor.css src/ui/ParagraphTools.tsx src/ui/ParagraphVerdictNote.tsx src/ui/ParagraphLayer.tsx src/ui/paragraph-marks.ts src/ui/paragraph-marks.test.ts src/ui/paragraph-editor-keys.ts src/ui/paragraph-editor-keys.test.ts src/ui/paragraph-select.ts src/ui/paragraph-select.test.ts src/ui/useParagraphJudge.ts src/ui/paragraph-judge-run.ts src/ui/paragraph-judge-run.test.ts src/ui/useParagraphInput.ts src/ui/useParagraphFinish.ts
git commit -m "문단 입력 칸(조각) — 5단계 D 과제 14"
```

---

### Task 15: 표시 — 문단 왼쪽 세로줄·속성 패널 요약·다시 열기

**Files:**
- Create: `src/ui/ParagraphMarks.tsx`(조각), `src/ui/paragraph-marks.ts`(조각 — 과제 14 의 `unionRect` 에 표시 계산을 더한다)
- Modify: `src/ui/ParagraphLayer.tsx`(조각 — 표시를 더해 아래 코드의 꼴로)
- Modify(걸이만): `src/ui/LineLayer.tsx`(표시를 그리는 자리·문단에 든 줄의 누름), `src/ui/line-marks.ts:35`(`lineMarks` — 문단에 든 줄은 줄 표시에서 뺀다)·`:209-219`(`EditSummary`·`editSummary`), `src/ui/LineEditsSummary.tsx`
- Test: `src/ui/paragraph-marks.test.ts`, `src/ui/line-marks.test.ts`(더함)

**첫 화면에 드는 것(D38):** 새 파일은 없다. 첫 화면의 기존 파일에 거는 걸이 셋뿐이다 — `line-marks.ts`(문단에 든 줄을 줄 표시에서 빼기·요약 한 줄), `LineEditsSummary.tsx`(요약 한 줄), `LineLayer.tsx`(문단에 든 줄의 누름 → 조각의 `openParagraph`). 표시 컴포넌트와 표시 계산은 조각에 있다 — 문단 편집은 조각을 받은 뒤에만 생기므로(문단 입력 칸이 만든다) 조각을 받기 전에 그릴 표시가 없다.

**먼저 읽는다:** 스펙 3.3(표시), `src/ui/line-marks.ts` 전체, `src/ui/LineEditsSummary.tsx`, `src/ui/LineLayer.tsx` 의 줄 누름 처리(줄을 눌러 `LineEditor` 를 여는 함수), 결정 D24.

**Interfaces:**
- Consumes: `LinePageInfo.paragraphs`·`LineInfo.paragraph`(과제 10), `paragraphCounts`·`paragraphEditsOn`(과제 3), `paragraphSummary`·`PARAGRAPH_TEXT`(과제 11), `ParagraphWiring`.
- Produces:

```ts
// paragraph-marks.ts
export interface ParagraphMark { readonly first: number; readonly bar: LayerRect; readonly label: string }
export function paragraphMarks(m: Matrix, infos: readonly ParagraphInfo[]): ParagraphMark[];        // 문단 상자의 왼쪽 세로줄(폭 3 화소)
export function unionRect(rects: readonly LayerRect[]): LayerRect;
/** 상태에는 있는데 줄 정보의 paragraphs 에 없는 문단 편집(지금은 받아지지 않는다 — 넣은 뒤 가렸거나 다른 편집과 부딪힘). 자리 = 그 줄들의 상자 합 */
export function refusedMarks(m: Matrix, edits: readonly ParagraphEdit[], infos: readonly ParagraphInfo[], lines: readonly LineInfo[]): ParagraphMark[];
// ParagraphMarks.tsx
export function ParagraphMarks(p: { readonly marks: readonly ParagraphMark[]; readonly refused: readonly ParagraphMark[]; readonly onRevert: (first: number) => void }): JSX.Element | null;
// ParagraphLayer.tsx(조각이 줄 층에 그리는 것 전부: 표시 + 열린 세션의 입력 칸)
export function ParagraphLayer(p: { readonly page: PageId; readonly host: ObjectHost; readonly matrix: Matrix; readonly view: LinePageInfo; readonly paragraphs: ParagraphWiring; readonly session: ParagraphSession | null }): JSX.Element;
// line-marks.ts
EditSummary.paragraphs: string     // paragraphSummary(…) — 없으면 ""
```

- [ ] **Step 1: 실패하는 시험을 쓴다**

```ts
// src/ui/paragraph-marks.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { LineInfo } from "../core/line-info.ts";
import type { ParagraphEdit } from "../core/paragraph-edits.ts";
import type { ParagraphInfo } from "../core/paragraph-info.ts";
import { paragraphMarks, refusedMarks, unionRect } from "./paragraph-marks.ts";

const info = (lines: number[], box: [number, number, number, number], overlap = false): ParagraphInfo =>
  ({ lines, box, flow: [], verdict: { lines: lines.length, grown: 0, overlap } });
const FLIP = [1, 0, 0, -1, 0, 800] as const; // PDF y 위쪽 → 층 y 아래쪽(쪽 높이 800)

test("paragraphMarks: 문단 상자의 왼쪽에 폭 3 의 세로줄 — 높이는 문단 상자 높이", () => {
  const [m] = paragraphMarks(FLIP, [info([4, 5, 6], [100, 600, 300, 660])]);
  assert.deepEqual(m!.bar, { left: 94, top: 140, width: 3, height: 60 });
  assert.equal(m!.first, 4);
  assert.equal(m!.label, "다시 흘린 문단(3줄)");
});

test("paragraphMarks: 겹침을 알고 적용한 문단은 라벨에 적는다", () => {
  const [m] = paragraphMarks(FLIP, [info([0, 1], [100, 600, 300, 640], true)]);
  assert.equal(m!.label, "다시 흘린 문단(2줄) · 아래 내용과 겹침");
});

test("unionRect: 사각형들을 덮는 사각형, 비면 0 크기", () => {
  assert.deepEqual(unionRect([{ left: 10, top: 20, width: 30, height: 5 }, { left: 5, top: 30, width: 10, height: 10 }]), { left: 5, top: 20, width: 35, height: 20 });
  assert.deepEqual(unionRect([]), { left: 0, top: 0, width: 0, height: 0 });
});

test("refusedMarks: 상태에는 있는데 줄 정보의 paragraphs 에 없는 문단 편집만 — 자리는 그 줄들의 상자 합", () => {
  const edit = (lines: number[]): ParagraphEdit => ({ lines, prints: lines.map(() => "a".repeat(16)), text: "가 나", verdict: { lines: lines.length, grown: 0, overlap: false } });
  const line = (n: number, box: [number, number, number, number]): LineInfo => ({ line: n, box } as unknown as LineInfo);
  const lines = [line(0, [100, 700, 200, 710]), line(1, [100, 688, 180, 698]), line(4, [100, 600, 200, 610]), line(5, [100, 588, 200, 598])];
  const marks = refusedMarks(FLIP, [edit([0, 1]), edit([4, 5])], [info([4, 5], [100, 588, 200, 610])], lines);
  assert.deepEqual(marks.map((m) => m.first), [0]);
  assert.deepEqual(marks[0]!.bar, { left: 94, top: 90, width: 3, height: 22 });
  assert.equal(marks[0]!.label, "지금은 저장할 수 없는 문단 편집입니다.");
});
```

`src/ui/line-marks.test.ts` 에 더한다: "`lineMarks` 는 `paragraph` 가 있는 줄을 내지 않는다(문단 표시가 대신한다)", "`editSummary` 는 문단 편집이 있으면 `paragraphs` 에 `다시 흘린 문단 1개`, 문단 편집만 있는 문서에서도 null 이 아니다, 없으면 `paragraphs === ""`". `Matrix` 의 실제 꼴(여섯 수의 차례 — `src/core/coords.ts` 의 `applyMatrix`)은 `line-marks.test.ts` 의 본보기를 그대로 쓴다 — 위 `FLIP` 과 기대 값이 그 꼴과 다르면 시험을 그 꼴로 고친다(구현은 `editingRect` 와 같은 변환 함수를 쓴다).

- [ ] **Step 2: 실패 확인** — Run: `node --test src/ui/paragraph-marks.test.ts` / Expected: FAIL(모듈 없음)

- [ ] **Step 3: 구현한다**

```ts
// src/ui/paragraph-marks.ts
// 문단 편집의 표시(5단계 D — 스펙 3.3: 문단 상자 왼쪽 세로줄, 계획 D24). 순수 계산. 문단 조각에만 든다(D38) —
// 문단 편집은 조각을 받은 뒤에만 생기므로(문단 입력 칸이 만든다) 표시도 조각에 있으면 된다.
import { PARAGRAPH_TEXT } from "../app/paragraph-text.ts";
import type { Matrix } from "../core/coords.ts";
import type { LineInfo } from "../core/line-info.ts";
import type { ParagraphEdit } from "../core/paragraph-edits.ts";
import type { ParagraphInfo } from "../core/paragraph-info.ts";
import { lineRect, type LayerRect } from "./line-hit.ts";

const BAR_WIDTH = 3, BAR_GAP = 3;

export interface ParagraphMark { readonly first: number; readonly bar: LayerRect; readonly label: string }

/** 층 사각형들을 덮는 사각형(비면 0 크기) */
export function unionRect(rects: readonly LayerRect[]): LayerRect {
  if (rects.length === 0) return { left: 0, top: 0, width: 0, height: 0 };
  const left = Math.min(...rects.map((r) => r.left)), top = Math.min(...rects.map((r) => r.top));
  return { left, top, width: Math.max(...rects.map((r) => r.left + r.width)) - left, height: Math.max(...rects.map((r) => r.top + r.height)) - top };
}

const barOf = (r: LayerRect): LayerRect => ({ left: r.left - BAR_GAP - BAR_WIDTH, top: r.top, width: BAR_WIDTH, height: r.height });

export function paragraphMarks(m: Matrix, infos: readonly ParagraphInfo[]): ParagraphMark[] {
  return infos.map((p) => {
    const label = `${PARAGRAPH_TEXT.markLabel}(${p.verdict.lines}줄)${p.verdict.overlap ? " · 아래 내용과 겹침" : ""}`;
    return { first: p.lines[0]!, bar: barOf(lineRect(m, p.box, 0)), label };
  });
}

/**
 * 지금은 받아지지 않는 문단 편집(상태에는 있는데 줄 정보의 paragraphs 에 없다 — 넣은 뒤 그 줄을 가렸거나(D35) 다른 편집과 부딪힌 것).
 * 저장이 거절되므로 그 자리에 [원래대로] 단추를 둔다. 자리 = 그 줄들의 상자 합
 */
export function refusedMarks(m: Matrix, edits: readonly ParagraphEdit[], infos: readonly ParagraphInfo[], lines: readonly LineInfo[]): ParagraphMark[] {
  const live = new Set(infos.map((p) => p.lines[0]!));
  const by = new Map(lines.map((l) => [l.line, l] as const));
  return edits.filter((e) => !live.has(e.lines[0]!)).map((e) => {
    const rects = e.lines.flatMap((n) => { const l = by.get(n); return l === undefined ? [] : [lineRect(m, l.box, 0)]; });
    return { first: e.lines[0]!, bar: barOf(unionRect(rects)), label: PARAGRAPH_TEXT.refusedMark };
  });
}
```

`lineRect(m, box, 0)`·`LayerRect` 는 `src/ui/line-hit.ts` 의 것이다(`editingRect` 가 쓰는 변환 — 확인함. 셋째 인자 0 = 최소 크기로 넓히지 않는다).

```tsx
// src/ui/ParagraphMarks.tsx
// 문단 편집의 표시(5단계 D — 스펙 3.3). 문단 상자 왼쪽의 세로줄. 누름은 받지 않는다(줄 층이 받는다) — 화면 낭독기에는 라벨만 알린다.
// 지금은 받아지지 않는 문단 편집(refused)은 세로줄 옆에 [원래대로] 단추를 둔다 — 저장이 거절되는 편집을 화면에서 치울 수 있어야 한다. 문단 조각에만 든다.
import type { JSX } from "react";
import { PARAGRAPH_TEXT } from "../app/paragraph-text.ts";
import type { ParagraphMark } from "./paragraph-marks.ts";

interface Props { readonly marks: readonly ParagraphMark[]; readonly refused: readonly ParagraphMark[]; readonly onRevert: (first: number) => void }

export function ParagraphMarks({ marks, refused, onRevert }: Props): JSX.Element | null {
  if (marks.length === 0 && refused.length === 0) return null;
  return (
    <>
      {marks.map((m) => (
        <div key={m.first} className="paragraph-mark" role="img" aria-label={m.label} style={{ left: m.bar.left, top: m.bar.top, width: m.bar.width, height: m.bar.height }} />
      ))}
      {refused.map((m) => (
        <div key={`r${m.first}`} className="paragraph-mark paragraph-mark--refused" style={{ left: m.bar.left, top: m.bar.top, minHeight: m.bar.height }}>
          <span role="status">{m.label}</span>
          <button type="button" onClick={() => onRevert(m.first)}>{PARAGRAPH_TEXT.revert}</button>
        </div>
      ))}
    </>
  );
}
```

```tsx
// src/ui/ParagraphLayer.tsx
// 문단 조각이 줄 층에 그리는 것 전부(5단계 D): 그 쪽의 문단 표시와, 열린 문단 세션이 이 쪽의 것이면 문단 입력 칸. 첫 화면의 ParagraphSlot 이 조각을 받은 뒤에 그린다.
import type { JSX } from "react";
import type { Matrix } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { LinePageInfo } from "../core/line-info.ts";
import { paragraphEditsOn } from "../core/paragraph-edits.ts";
import type { ObjectHost, ParagraphWiring } from "./object-host.ts";
import { paragraphMarks, refusedMarks } from "./paragraph-marks.ts";
import { paragraphFlowOf } from "./paragraph-open.ts";
import type { ParagraphSession } from "./paragraph-session.ts";
import { ParagraphEditor } from "./ParagraphEditor.tsx";
import { ParagraphMarks } from "./ParagraphMarks.tsx";

interface Props { readonly page: PageId; readonly host: ObjectHost; readonly matrix: Matrix; readonly view: LinePageInfo; readonly paragraphs: ParagraphWiring; readonly session: ParagraphSession | null }

export function ParagraphLayer({ page, host, matrix, view, paragraphs, session }: Props): JSX.Element {
  const state = paragraphs.store.getState().doc?.history.present;
  const infos = view.paragraphs ?? [];
  const edits = state === undefined ? [] : paragraphEditsOn(state, page);
  return (
    <>
      <ParagraphMarks marks={paragraphMarks(matrix, infos)} refused={refusedMarks(matrix, edits, infos, view.lines)} onRevert={(first) => paragraphFlowOf(paragraphs).revert(page, first)} />
      {session !== null && session.page === page ? <ParagraphEditor page={page} host={host} matrix={matrix} infos={view.lines} paragraphs={paragraphs} session={session} /> : null}
    </>
  );
}
```

`.paragraph-mark { position: absolute; pointer-events: none; }` 과 색(줄 표시와 같은 토큰), `.paragraph-mark--refused { pointer-events: auto; }`(단추를 누를 수 있게 — 경고 색 토큰)는 **조각의 CSS**(`ParagraphEditor.css`)에 더한다 — 첫 화면 CSS 는 늘지 않는다.

받아지지 않는 문단 편집의 표시(`refusedMarks`)는 개정 1(D35)에서 더했다: 문단을 고친 뒤 그 줄을 가리면 엔진이 그 문단을 거절하고 저장도 거절된다(잘라 내지 않는다) — 화면에서 그 편집을 치울 길([원래대로])이 그 자리에 있어야 한다.

`src/ui/line-marks.ts` — `lineMarks` 의 거르기에 `l.paragraph === undefined` 를 더하고, `EditSummary` 에 `readonly paragraphs: string;`, `editSummary` 가 `paragraphSummary(paragraphCounts(state))` 를 싣고 "줄 편집도 문단 편집도 없으면 null" 로 고친다. `src/ui/LineEditsSummary.tsx` — `summary.paragraphs !== ""` 이면 요약 목록에 그 한 줄을 더한다(줄 요약 줄들과 같은 요소).

`src/ui/LineLayer.tsx` — ① 표시는 과제 13 의 `<ParagraphSlot page={page} host={host} matrix={matrix} view={view} />` 가 조각의 `ParagraphLayer` 로 그린다(걸이를 더하지 않는다) ② 줄 누름 처리에서 누른 줄의 `LineInfo.paragraph` 가 있으면 줄 입력 칸을 열지 않고 문단을 다시 연다(다시 열기의 판단 — 저장된 줄·글·글꼴로 — 은 조각의 흐름 `open` 이 한다, D40. 첫 화면에는 아래 몇 줄만 든다):

```ts
  /** 문단 편집에 든 줄을 눌렀다: 조각을 받아 그 문단을 다시 연다. 돌려주는 글 = 줄 층의 상태 알림에 보일 문구(없으면 null) */
  const reopen = async (line: number): Promise<string | null> => {
    const paragraphs = host.paragraphs;
    if (paragraphs === undefined) return null;
    const ui = await loadParagraphUi();
    return ui.openParagraph(paragraphs, page, line, view.lines);
  };
```

기다리는 동안의 표시(GC7): 누른 줄의 줄 표시 자리에 기존 줄 층의 "바쁨" 표시(`host.lines.busy` 가 쓰는 모양 — 200ms 지연)를 쓴다 — 새 표시를 만들지 않는다. `reopen` 이 던지면(조각 받기 실패·엔진 오류) 줄 층의 상태 알림(`line-status`)으로 "문단 편집 화면을 불러오지 못했습니다. 다시 눌러 주세요."(`ParagraphToggle.tsx` 의 `TEXT.loadFailed` 를 내보내 같은 문구를 쓴다 — 첫 화면의 문구는 그 파일 한 곳)를 알리고, 글을 돌려주면 그 글을 알린다. 후보 계산이 거절이어도 저장된 줄만으로 연다(흐름의 `open` — 과제 12 시험이 고정). [원래대로] 는 문단 입력 칸의 도구 줄에 있다(`ParagraphTools` — 다시 연 세션(`reopened`)일 때만 보인다, 과제 14 의 코드에 들어 있다).

- [ ] **Step 4: 통과 확인·브라우저 확인**

Run: `node --test src/ui/paragraph-marks.test.ts src/ui/line-marks.test.ts && npm test 2>&1 | tail -6 && npm run typecheck && npm run build 2>&1 | tail -12`

브라우저: 문단을 하나 고친 뒤 ① 문단 왼쪽에 세로줄이 보이고 그 줄들에는 줄 표시가 없다 ② 속성 패널 요약에 "다시 흘린 문단 1개" ③ 그 문단의 줄을 누르면 문단 입력 칸이 저장된 글로 다시 열린다 ④ [원래대로] 로 사라진다 ⑤ 내려받기 요약에 문단 줄이 있다. ⑥ 문단을 고친 뒤 그 줄 위에 가리기 영역을 적용하면 세로줄 대신 "지금은 저장할 수 없는 문단 편집입니다." 와 [원래대로] 가 뜨고, 가린 글이 화면 어디에도 보이지 않는다(D35) — **그 문단의 가리지 않은 다른 줄을 눌러 [문단으로 편집] 해도 입력란이 열리지 않고 막힘 문구가 뜬다**(개정 2 F3). **첫 화면 크기를 과제 13 과 같은 명령으로 다시 재** 과제 11 직전 대비 증가를 보고·원장에 적는다(1.5 KB gzip — R13). 넘으면 이 과제에서 옮긴다: `line-marks.ts`·`LineLayer.tsx` 에 건 걸이가 `paragraph-text.ts`·`paragraph-marks.ts` 를 값으로 끌어오지 않았는지 `grep -n "paragraph-" src/ui/line-marks.ts src/ui/LineLayer.tsx src/ui/LineEditsSummary.tsx` 로 본다(허용: `paragraph-summary.ts`·`paragraph-chunk.ts`·`ParagraphSlot.tsx`·`ParagraphToggle.tsx`·`core/paragraph-edits.ts`).

- [ ] **Step 5: 커밋한다**

```bash
git add src/ui/ParagraphMarks.tsx src/ui/ParagraphLayer.tsx src/ui/paragraph-marks.ts src/ui/paragraph-marks.test.ts src/ui/line-marks.ts src/ui/line-marks.test.ts src/ui/LineEditsSummary.tsx src/ui/LineLayer.tsx src/ui/ParagraphEditor.css
git add <표시 규칙을 더한 CSS 파일>
git commit -m "문단 표시·속성 패널 요약·다시 열기 — 5단계 D 과제 15"
```

---
### Task 16: 검증 — `verify:paragraphs` 와 변이

**Files:**
- Create: `scripts/verify-paragraphs.mjs`, `scripts/verify/paragraph-checks.mjs`, `scripts/verify/paragraph-child.mjs`, `scripts/verify/paragraph-mutation-list.mjs`, `scripts/verify/paragraph-mutations.mjs`
- Modify: `package.json`(`scripts` 에 `"verify:paragraphs": "node scripts/verify-paragraphs.mjs"` 한 줄 — `verify:forms` 다음 줄)
- Test: `scripts/verify/paragraph-checks.test.mjs`, `scripts/verify/paragraph-mutation-list.test.mjs`

**먼저 읽는다:** 스펙 9.1 D·9.2·9.3 D, 결정 D26, `scripts/verify-forms.mjs` 전체(실행기의 꼴 — 문서마다 자식·`runWatched`·`reportStem`·종료 코드), `scripts/verify/form-child.mjs`(자식이 세션을 열고 한 줄 JSON 을 내는 꼴), `scripts/verify/form-mutations.mjs`·`form-mutation-list.mjs`·`glyph-mutation-list.mjs`(`mutated`·`failedTests`), `scripts/verify/line-pen.mjs:107-140`(`penPages`·`penOrigins`·`compareOrigins` 가 돌려주는 꼴), `scripts/verify/edit-pixels.mjs`·`raster.mjs`(`readPpm`·`diffPixels`), `scripts/verify/poppler.mjs`, 과제 2 의 `paragraph-measure-child.mjs`(후보를 고르는 꼴).

**Interfaces:**
- Consumes: `engineSession()`(`object-session.mjs` — 과제 10 이 `paragraphCandidate`·`paragraphJudge` 를 더했다), `penOrigins`, `popplerRender`, `pickSeeded`(과제 2), `PARAGRAPH_*` 수치(`src/core/paragraph-limits.ts` — node 의 타입 벗기기로 `.ts` 를 그대로 import 한다: 기존 스크립트가 `src/core` 를 가져오는 꼴을 따른다).
- Produces:

```js
// paragraph-checks.mjs
export const PARAGRAPH_CRITERIA = ["①", "②", "③", "④", "⑤", "⑥", "⑦"];   // ⑦ = 개정 1 C2(스펙 9.1 D 의 ①~⑥ 에 더한 확인 — D34)
export const PARAGRAPH_LABELS = { "①": "다시 연 문단 글 = 입력 글", "②": "다시 흘린 줄이 문단 폭 안", "③": "문단 밖 글자 원점 0pt·화소 불변", "④": "늘어난 줄 간격 0.1pt 안", "⑤": "겹침 알림 = 실제 겹침", "⑥": "거절 비율 기록", "⑦": "찍은 줄 상자마다 저장본 렌더에 잉크" };
export function squashText(s);                                   // 공백을 모두 뺀 글(견주기용 — 줄 나눔·잇기 공백의 차이를 지운다)
export function textMatches(penLines, expected);                 // ① penLines: 문단 상자 안의 펜 줄 글들(위 → 아래)
export function withinWidth(penLines, left, right, tol);         // ② 줄마다 [x0, x1] 이 [left − tol, right + tol] 안
export function outsideOrigins(before, after, box, tol);         // ③ 상자 밖 글자의 (글, x, y) 다중집합이 같다 → 어긋난 수
export function pitchOk(baselines, pitch, tol);                  // ④ 이웃 기준선 차가 모두 pitch ± tol
export function boxesOverlap(a, b);
export function overlapAgrees(reported, grownBoxes, obstacles);  // 상자끼리의 견주기(순수 함수 — 시험용)
export function overlapCovers(reported, inkUnderGrown);          // ⑤ 독립 계산(원본 렌더에서 늘어난 줄 상자 안에 잉크)이 참이면 알림도 참
export function checkParagraph(facts);                           // → { criteria: { "①": "PASS"|"FAIL"|"-" … }, counts }
export function vacuity(docs);                                   // 한 번도 판정되지 않은 기준의 목록(GC17)
export function paragraphExitCode(report);                       // 0 / 1
```

- [ ] **Step 1: 판정 함수의 실패하는 시험을 쓴다**

```js
// scripts/verify/paragraph-checks.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { boxesOverlap, checkParagraph, outsideOrigins, overlapAgrees, overlapCovers, paragraphExitCode, pitchOk, squashText, textMatches, vacuity, withinWidth } from "./paragraph-checks.mjs";

test("① 글 견주기: 공백·줄 나눔을 빼고 같아야 한다", () => {
  assert.equal(squashText(" 가 나\n다 "), "가나다");
  assert.equal(textMatches(["가나 다라", "마바"], "가나 다라마바"), true);
  assert.equal(textMatches(["가나 다라", "마"], "가나 다라마바"), false);
  assert.equal(textMatches([], "가"), false);
});

test("② 폭: 줄의 양 끝이 문단 폭(± 허용) 안", () => {
  assert.equal(withinWidth([{ x0: 100, x1: 299.9 }, { x0: 100.2, x1: 180 }], 100, 300, 0.5), true);
  assert.equal(withinWidth([{ x0: 100, x1: 301 }], 100, 300, 0.5), false);
  assert.equal(withinWidth([{ x0: 98, x1: 200 }], 100, 300, 0.5), false);
});

test("③ 문단 밖 원점: 상자 밖 글자의 (글, x, y) 가 그대로면 0, 옮겨졌거나 사라졌으면 그 수", () => {
  const before = [{ text: "가", x: 10, y: 10 }, { text: "나", x: 150, y: 650 }, { text: "다", x: 10, y: 500 }];
  const box = [100, 600, 300, 700];
  assert.equal(outsideOrigins(before, [{ text: "다", x: 10, y: 500 }, { text: "가", x: 10, y: 10 }, { text: "라", x: 160, y: 640 }], box, 0), 0);
  assert.equal(outsideOrigins(before, [{ text: "가", x: 10.5, y: 10 }, { text: "다", x: 10, y: 500 }], box, 0), 1);
  assert.equal(outsideOrigins(before, [{ text: "가", x: 10, y: 10 }], box, 0), 1);
});

test("④ 줄 간격: 이웃 기준선 차가 모두 간격 ± 0.1", () => {
  assert.equal(pitchOk([700, 688, 676.05, 664], 12, 0.1), true);
  assert.equal(pitchOk([700, 688, 675.8], 12, 0.1), false);
  assert.equal(pitchOk([700], 12, 0.1), true);
});

test("⑤ 겹침: 알림과 독립 계산이 같아야 한다", () => {
  assert.equal(boxesOverlap([0, 0, 10, 10], [10, 0, 20, 10]), false);
  assert.equal(overlapAgrees(true, [[0, 0, 10, 10]], [[5, 5, 6, 6]]), true);
  assert.equal(overlapAgrees(false, [[0, 0, 10, 10]], [[5, 5, 6, 6]]), false);
  assert.equal(overlapAgrees(false, [[0, 0, 10, 10]], [[50, 50, 60, 60]]), true);
  assert.equal(overlapCovers(false, true), false); // 잉크 위로 늘었는데 알리지 않았다
  assert.equal(overlapCovers(true, false), true); // 상자만 겹침 — 어긋남이 아니다
  assert.equal(overlapCovers(false, false), true);
});

test("checkParagraph: 해당 없는 기준은 '-', 하나라도 어긋나면 FAIL. vacuity·종료 코드(던진 후보가 있으면 1)", () => {
  const ok = checkParagraph({ textOk: true, widthOk: true, moved: 0, pixelsPoppler: 0, pixelsPdfjs: 0, grown: 0, pitchOk: null, overlapOk: null, inkOk: true });
  assert.deepEqual(ok.criteria, { "①": "PASS", "②": "PASS", "③": "PASS", "④": "-", "⑤": "-", "⑥": "-", "⑦": "PASS" });
  const bad = checkParagraph({ textOk: true, widthOk: true, moved: 0, pixelsPoppler: 3, pixelsPdfjs: 0, grown: 2, pitchOk: true, overlapOk: false, inkOk: false });
  assert.deepEqual(bad.criteria, { "①": "PASS", "②": "PASS", "③": "FAIL", "④": "PASS", "⑤": "FAIL", "⑥": "-", "⑦": "FAIL" });
  assert.deepEqual(vacuity([{ edits: [ok] }]), ["④", "⑤"]);
  assert.deepEqual(vacuity([{ edits: [ok, bad] }]), []);
  assert.equal(paragraphExitCode({ docs: [{ edits: [ok] }], vacuity: [], refusals: { tried: 10 } }), 0);
  assert.equal(paragraphExitCode({ docs: [{ edits: [bad] }], vacuity: [], refusals: { tried: 10 } }), 1);
  assert.equal(paragraphExitCode({ docs: [{ edits: [ok] }], vacuity: ["④"], refusals: { tried: 10 } }), 1);
  assert.equal(paragraphExitCode({ docs: [], vacuity: [], refusals: { tried: 0 } }), 1); // 조용한 0 금지(GC17)
  assert.equal(paragraphExitCode({ docs: [{ edits: [ok] }], vacuity: [], refusals: { tried: 10 }, errors: 1 }), 1); // 던진 후보를 삼키지 않는다
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test scripts/verify/paragraph-checks.test.mjs` / Expected: FAIL(모듈 없음)

- [ ] **Step 3: 판정 함수를 구현한다**

```js
// scripts/verify/paragraph-checks.mjs
// verify:paragraphs 의 판정(5단계 D — 스펙 9.1 D ①~⑥, 계획 D26). 순수 함수만 — 사실(facts)은 paragraph-child.mjs 가 엔진과 독립인 읽기(PDF.js 펜·poppler)로 모은다.
// ① 은 엔진이 나눈 줄(flow)이 아니라 **입력 글**과 견준다(개정 1 I5 — 엔진의 답을 엔진의 답으로 확인하지 않는다). ⑤ 의 독립 계산은 원본 렌더의 화소다.
// ⑥ 은 문서 단위로 기록만 한다(편집마다는 "-"). 글은 보고에 싣지 않는다(GC20) — 여기 함수들은 불리언·수만 돌려준다.
export const PARAGRAPH_CRITERIA = ["①", "②", "③", "④", "⑤", "⑥", "⑦"];
export const PARAGRAPH_LABELS = {
  "①": "다시 연 문단 글 = 입력 글", "②": "다시 흘린 줄이 문단 폭 안", "③": "문단 밖 글자 원점 0pt·화소 불변",
  "④": "늘어난 줄 간격 0.1pt 안", "⑤": "겹침 알림 = 실제 겹침", "⑥": "거절 비율 기록",
  "⑦": "찍은 줄 상자마다 저장본 렌더에 잉크(클립에 잘리지 않았다 — D34)",
};

export const squashText = (s) => s.replace(/\s+/gu, "");
export const textMatches = (penLines, expected) => penLines.length > 0 && squashText(penLines.join("")) === squashText(expected);
export const withinWidth = (penLines, left, right, tol) => penLines.every((l) => l.x0 >= left - tol && l.x1 <= right + tol);

const inside = (g, box) => g.x >= box[0] && g.x <= box[2] && g.y >= box[1] && g.y <= box[3];

/** 상자 밖 글자: before 의 글자마다 after 에 같은 글·원점(± tol)의 짝이 있어야 한다(짝은 한 번만 쓴다). 짝 없는 수 */
export function outsideOrigins(before, after, box, tol) {
  const rest = after.filter((g) => !inside(g, box));
  let missing = 0;
  for (const g of before.filter((x) => !inside(x, box))) {
    const k = rest.findIndex((h) => h.text === g.text && Math.abs(h.x - g.x) <= tol && Math.abs(h.y - g.y) <= tol);
    if (k < 0) missing++;
    else rest.splice(k, 1);
  }
  return missing;
}

export const pitchOk = (baselines, pitch, tol) => baselines.slice(1).every((y, i) => Math.abs(baselines[i] - y - pitch) <= tol);
export const boxesOverlap = (a, b) => Math.max(a[0], b[0]) < Math.min(a[2], b[2]) && Math.max(a[1], b[1]) < Math.min(a[3], b[3]);
export const overlapAgrees = (reported, grownBoxes, obstacles) => reported === grownBoxes.some((g) => obstacles.some((o) => boxesOverlap(g, o)));
/** ⑤ 한 방향 판정: 독립 계산(원본 렌더에서 늘어난 줄 상자 안에 잉크가 있다)이 참이면 알림도 참이어야 한다. 알림만 참인 것(상자만 겹침)은 어긋남이 아니다 */
export const overlapCovers = (reported, inkUnderGrown) => !inkUnderGrown || reported;

const verdict = (ok) => (ok === null || ok === undefined ? "-" : ok ? "PASS" : "FAIL");

/** 편집 하나의 사실 → 기준별 판정. grown 이 0 이면 ④·⑤ 는 해당 없음 */
export function checkParagraph(f) {
  const criteria = {
    "①": verdict(f.textOk), "②": verdict(f.widthOk), "③": verdict(f.moved === 0 && f.pixelsPoppler === 0 && f.pixelsPdfjs === 0),
    "④": verdict(f.grown > 0 ? f.pitchOk : null), "⑤": verdict(f.grown > 0 ? f.overlapOk : null), "⑥": "-", "⑦": verdict(f.inkOk),
  };
  return { criteria, counts: { moved: f.moved, pixelsPoppler: f.pixelsPoppler, pixelsPdfjs: f.pixelsPdfjs, grown: f.grown, boxOnlyOverlap: f.boxOnlyOverlap ?? 0 } };
}

/** ①~⑤·⑦ 가운데 어느 편집에서도 판정되지 않은 기준 */
export function vacuity(docs) {
  const seen = new Set(docs.flatMap((d) => d.edits.flatMap((e) => Object.entries(e.criteria).filter(([, v]) => v !== "-").map(([k]) => k))));
  return PARAGRAPH_CRITERIA.filter((k) => k !== "⑥" && !seen.has(k));
}

/** 0 = FAIL 없음·공허 기준 없음·거절 비율이 기록됨(시도 > 0)·던진 후보 없음, 1 = 그 밖 */
export function paragraphExitCode(report) {
  const failed = report.docs.some((d) => d.edits.some((e) => Object.values(e.criteria).includes("FAIL")));
  return failed || report.vacuity.length > 0 || report.refusals.tried === 0 || (report.errors ?? 0) > 0 ? 1 : 0;
}
```

- [ ] **Step 4: 통과 확인** — Run: `node --test scripts/verify/paragraph-checks.test.mjs` / Expected: PASS(6)

- [ ] **Step 5: 자식과 실행기를 쓴다**

`scripts/verify/paragraph-child.mjs` — 문서 하나를 받아 한 줄 JSON 을 낸다(`form-child.mjs` 의 뼈대: `process.argv[2]` 의 job, `engineSession()`, 끝에 `console.log(JSON.stringify(out))`). 개정 1(I5)에서 바뀐 것: ① 은 엔진의 `flow` 가 아니라 **입력 글**과 견준다 / 처음 글을 엔진에 묻지 않고 `joinLines`·`cleanParagraphText` 로 만든다(정리하지 않은 글을 보내 꼴 오류로 던지던 것 — 라틴 문단의 그대로 길) / 후보 하나의 오류가 문서를 죽이지 않는다(`errors` — 0 이 아니면 종료 코드 1) / ⑤ 의 독립 계산은 원본 **렌더의 화소** / ⑦ 찍은 줄 상자마다 잉크. 세션(`engineSession`)을 거치는 판정은 `linesOf(held, req, true)` 가 찍힌 글자 집합을 끝까지 만든 뒤 답한다 — 세션을 거치지 않고 `LineShelf` 를 직접 쓰는 스크립트(과제 2·9 의 측정 자식)만 `await lines.builder.finish()` 가 필요하다(함정 — D39). 하는 일(차례 그대로):

```js
// scripts/verify/paragraph-child.mjs
// verify:paragraphs 의 자식(5단계 D — 계획 D26): 문서 하나에서 문단 후보를 씨앗 고정으로 골라 세 가지 편집(줄 수 그대로 / 줄임 / 늘림)을 판정·저장하고,
// 저장한 문서를 엔진과 독립인 읽기(PDF.js 펜 line-pen.mjs · poppler 렌더)로 다시 읽어 사실을 모은다. 표본은 파싱만 한다(GC18). 글은 내지 않는다(GC20).
// 독립성(개정 1 I5): ① 은 엔진이 나눈 줄(flow)이 아니라 **입력 글**과 펜이 읽은 글을 견준다. ⑤ 의 장애물은 엔진의 훑기(scanPage)가 아니라 **원본 렌더의 화소**다.
// ⑦ 은 찍은 줄 상자마다 저장본 렌더에 잉크가 있는지 본다(펜은 클립에 잘린 글도 읽으므로 ① 만으로는 잘림을 못 잡는다 — D34).
// 후보 하나가 던져도 문서 전체를 죽이지 않는다 — errors 로 세고(종료 코드 1) 다음 후보로 간다.
import { readFileSync } from "node:fs";
import { createDocState } from "../../src/core/doc-state.ts";
import { putParagraphEdit } from "../../src/core/paragraph-edits.ts";
import { cleanParagraphText, joinLines } from "../../src/core/paragraph-join.ts";
import { PARAGRAPH_GROW_PITCH_TOL_PT, PARAGRAPH_JUSTIFY_TOL_PT, PARAGRAPH_MEASURE_SEED, PARAGRAPH_VERIFY_PAGES, PARAGRAPH_VERIFY_PER_DOC } from "../../src/core/paragraph-limits.ts";
import { penOrigins } from "./line-pen.mjs";
import { engineSession } from "./object-session.mjs";
import { checkParagraph, outsideOrigins, overlapCovers, pitchOk, textMatches, withinWidth } from "./paragraph-checks.mjs";
import { pickSeeded } from "./paragraph-match.mjs";
import { comparePagePixels, inklessBoxes } from "./paragraph-pixels.mjs";

const job = JSON.parse(process.argv[2]);
const bytes = new Uint8Array(readFileSync(job.path));
const password = job.password ?? null;
const clean = (t) => cleanParagraphText(t).text;

/** 세 가지 글: 그대로 길이(낱말 하나를 같은 길이로 뒤집기) / 줄임(뒤 절반을 버림) / 늘림(글을 두 번 이어 붙임) — 문단의 글자만 쓴다(없는 글자를 만들지 않게). 모두 정리한 글 */
function variants(text) {
  const words = text.split(" ");
  const flip = words.map((w, i) => (i === Math.floor(words.length / 2) ? [...w].reverse().join("") : w)).join(" ");
  return [["same", flip], ["shrink", words.slice(0, Math.max(1, Math.ceil(words.length / 2))).join(" ")], ["grow", `${text} ${text}`]]
    .map(([kind, t]) => [kind, clean(t)]).filter(([, t]) => t !== text && t !== "");
}

async function candidatesOf(s, pageCount) {
  const out = [];
  for (let index = 0; index < pageCount; index++) {
    const info = await s.lineInfo("a", index);
    const seen = new Set();
    for (const l of info.lines) {
      if (seen.has(l.line)) continue;
      const c = await s.paragraphCandidate("a", index, l.line);
      for (const n of c.chain) seen.add(n);
      if (c.refusal === null && c.chain.length >= 2) out.push({ index, chain: c.chain, infos: info.lines });
    }
  }
  return out;
}

async function main() {
  const s = engineSession();
  const opened = await s.open("a", bytes, job.password ?? undefined);
  const candidates = await candidatesOf(s, Math.min(opened.pageCount, PARAGRAPH_VERIFY_PAGES));
  const out = { candidates: candidates.length, tried: 0, refused: {}, errors: 0, judgeMs: [], edits: [] };
  for (const c of pickSeeded(candidates, PARAGRAPH_VERIFY_PER_DOC, PARAGRAPH_MEASURE_SEED)) {
    const own = ownOf(c);
    const base = { lines: c.chain, prints: own.map((l) => l.print) };
    const text0 = clean(joinLines(own.map((l) => l.text))); // 처음 글 — 엔진에 묻지 않고 같은 잇기 규칙으로(정리하지 않은 글을 보내면 엔진이 꼴 오류로 던진다)
    for (const [kind, text] of variants(text0)) {
      out.tried++;
      try {
        const t0 = performance.now();
        const j = await s.paragraphJudge("a", c.index, { ...base, text }, [], []);
        out.judgeMs.push(performance.now() - t0);
        if (!j.ok) { const key = j.lineReason === undefined ? j.reason : `${j.reason}:${j.lineReason}`; out.refused[key] = (out.refused[key] ?? 0) + 1; continue; }
        if (j.unchanged) continue;
        out.edits.push({ kind, page: c.index, ...(await factsOf(s, opened, c, base, text, j)) });
      } catch (e) {
        out.errors++;
        out.lastError = String(e?.code ?? e?.message ?? e);
      }
    }
  }
  await s.close();
  console.log(JSON.stringify({ ...out, selfRss: process.memoryUsage().rss }));
}

const ownOf = (c) => { const by = new Map(c.infos.map((l) => [l.line, l])); return c.chain.map((n) => by.get(n)); };

/** 상자 안의 펜 글자를 기준선(0.5pt)으로 묶은 줄(위 → 아래). 엔진의 줄 묶기를 쓰지 않는다 — 독립 읽기 */
function penLinesIn(glyphs, box) {
  const inBox = (g) => g.x >= box[0] - 0.5 && g.x <= box[2] + 0.5 && g.y >= box[1] - 0.5 && g.y <= box[3] + 0.5;
  const rows = new Map();
  for (const g of glyphs.filter(inBox)) { const k = Math.round(g.y * 2) / 2; rows.set(k, [...(rows.get(k) ?? []), g]); }
  return [...rows.entries()].sort((a, b) => b[0] - a[0]).map(([y, gs]) => {
    const sorted = gs.sort((a, b) => a.x - b.x);
    return { y, x0: sorted[0].x, x1: sorted.at(-1).x + (sorted.at(-1).w ?? 0), text: sorted.map((g) => g.text).join("") };
  });
}

/** 편집 하나를 저장해 다시 읽고 사실을 모은다 */
async function factsOf(s, opened, c, base, text, j) {
  const state = putParagraphEdit(createDocState({ id: "a", name: job.name, byteLength: bytes.length, pageCount: opened.pageCount }), `a:${c.index}`, { ...base, text, verdict: j.verdict });
  const built = await s.build(state);
  const [before, after] = [await penOrigins(bytes, c.index, password), await penOrigins(built.bytes, c.index, null)];
  const penLines = penLinesIn(after, j.box);
  const own = ownOf(c);
  const left = Math.min(...own.map((l) => l.box[0])), right = Math.max(...own.map((l) => l.box[2])); // 폭의 기준도 원본 줄(엔진의 flow 상자가 아니다)
  const grown = j.verdict.grown;
  const baselines = penLines.map((l) => l.y), pitch = baselines.length > 1 ? baselines[0] - baselines[1] : 0;
  const grownBoxes = j.flow.slice(j.flow.length - grown).map((f) => f.box);
  const pixels = await comparePagePixels({ before: bytes, after: built.bytes, pageIndex: c.index, password, exclude: j.box });
  const inkless = await inklessBoxes({ bytes: built.bytes, pageIndex: c.index, password: null, boxes: j.flow.map((f) => f.box) });
  // ⑤ 독립 계산: 원본 렌더에서 늘어난 줄 상자 안에 잉크가 있는가(글·그림·칠·주석 겉모양 모두 — 엔진의 훑기와 다른 출처)
  const inkUnder = grown > 0 ? (await inklessBoxes({ bytes, pageIndex: c.index, password, boxes: grownBoxes })) < grownBoxes.length : false;
  const facts = checkParagraph({
    textOk: textMatches(penLines.map((l) => l.text), text), widthOk: withinWidth(penLines, left, right, PARAGRAPH_JUSTIFY_TOL_PT),
    moved: outsideOrigins(before, after, j.box, 0), pixelsPoppler: pixels.poppler, pixelsPdfjs: pixels.pdfjs, grown,
    pitchOk: grown > 0 ? pitchOk(baselines, pitch, PARAGRAPH_GROW_PITCH_TOL_PT) : null,
    overlapOk: grown > 0 ? overlapCovers(j.verdict.overlap, inkUnder) : null,
    boxOnlyOverlap: grown > 0 && j.verdict.overlap && !inkUnder ? 1 : 0,
    inkOk: inkless === 0,
  });
  return facts;
}

main().catch((e) => { console.log(JSON.stringify({ error: String(e?.code ?? e?.message ?? e) })); process.exitCode = 1; });
```

쓰기 전에 맞출 것(파일을 열어 확인한다 — 이 계획은 아래 넷의 정확한 꼴을 확인하지 못했다): ① `penOrigins` 가 돌려주는 글자의 필드(`text`·`x`·`y`, 폭이 있으면 그 이름 — 위 코드의 `w`) ② `s.open` 의 응답에서 쪽 수 필드, `s.build(state)` 가 돌려주는 바이트 필드 ③ `createDocState` 의 인자(`src/app/test-support/font-flow-fakes.ts:15` 의 꼴과 같다 — 확인함)와 쪽 열쇠 꼴(`"a:0"` — 같은 파일의 `PAGE = "doc-1:6"` 으로 확인함) ④ ⑤ 의 독립 계산은 **원본 쪽의 poppler 렌더**에서 늘어난 줄 상자 안에 바탕색이 아닌 화소가 있는가다(`inklessBoxes` — 글 줄의 잉크·그림·칠·주석 겉모양이 모두 화소로 든다. 엔진의 `scanPage` 와 **다른 출처**다 — 보고서 머리에 그렇게 적는다). 판정은 한 방향이다: 화소가 있으면 알림도 참이어야 한다(`overlapCovers` — 아니면 FAIL). 알림만 참이고 화소가 없는 것(상자만 겹침 — 엔진은 상자로 본다)은 어긋남이 아니며 `counts.boxOnlyOverlap` 로 기록한다 ⑤ ① 은 **입력 글**(자식이 엔진에 보낸 `text`)과 펜이 읽은 글을 공백을 빼고 견준다 — 엔진의 `flow` 는 견주는 데 쓰지 않는다(상자의 자리로만 쓴다: ⑦ 의 줄 상자, ④·⑤ 의 늘어난 줄 상자). ② 의 폭 기준도 원본 줄 상자다.

**수치는 스크립트에 두지 않는다(GC12 — 개정 2 F13)**: `src/core/paragraph-limits.ts` 에 셋을 더한다 — `/** verify:paragraphs 가 문서마다 보는 쪽 수(앞에서부터) */ export const PARAGRAPH_VERIFY_PAGES = 30;`, `/** verify:paragraphs 가 문서마다 고르는 후보 수(씨앗 고정) */ export const PARAGRAPH_VERIFY_PER_DOC = 6;`, `/** 상자에 잉크가 있다고 보는 화소 수의 하한(그 상자의 최빈색과 다른 화소 — 한 글자의 획 하나보다 작은 수) */ export const PARAGRAPH_INK_MIN_PIXELS = 4;`. 검증에만 쓰는 수치지만 스크립트 쪽 상수 모듈을 따로 만들지 않고 core 의 그 파일에 둔다(GC12 가 "시험·검증 스크립트도 거기서 읽는다"고 정했고, 과제 2·9 의 측정 수치도 거기 있다).

`scripts/verify/paragraph-pixels.mjs`(새 파일 — 자식이 쓴다): `comparePagePixels({ before, after, pageIndex, password, exclude })` → `{ poppler, pdfjs }`(상자 `exclude` 를 2 화소 넓혀 뺀 나머지에서 다른 화소 수), `inklessBoxes({ bytes, pageIndex, password, boxes })` → 잉크가 없는 상자 수(poppler 로 그 쪽을 그려, 상자마다 "그 상자 화소의 최빈색과 다른 화소가 `PARAGRAPH_INK_MIN_PIXELS`(4) 개 이상"이면 잉크가 있다고 본다 — 수치는 `core/paragraph-limits.ts` 에서 읽는다). poppler 는 `popplerRender` 로 두 문서의 그 쪽을 그려 `readPpm`·`diffPixels`(`raster.mjs`)로, PDF.js 는 `form-pixels.mjs` 가 node 에서 쪽을 그리는 함수를 그대로 쓴다(그 파일의 내보내기 이름을 확인해 가져온다 — 새 그리개를 만들지 않는다). 상자 → 화소 변환은 `edit-pixels.mjs` 의 것을 쓴다. 이 파일의 시험은 `raster.test.mjs` 꼴의 합성 그림으로 `scripts/verify/paragraph-pixels.test.mjs` 에 둔다: 상자 안만 다름 → 0, 상자 밖 한 화소 다름 → 1, 한 색으로 찬 상자 → 잉크 없음(1), 획이 든 상자 → 잉크 있음(0). 화소 판정 부분은 그림 바이트를 받는 순수 함수(`inkInRegion(ppm, rect)`)로 나눠 시험한다.

`scripts/verify-paragraphs.mjs` — `verify-forms.mjs` 의 꼴 그대로(문서마다 `runWatched(process.execPath, [CHILD, JSON.stringify(job)], { timeoutMs: LIMITS.baseTimeoutMs, rssLimitBytes: LIMITS.engineRss })`, `lastJsonLine`, `reportStem({ dir, date, only, name, …, prefix: "paragraphs" })`). 대상: `samples/public/*.pdf`(`--only`), 그리고 합성 문서 둘(자식에 `synthetic: "grow"`·`"overlap"` — `src/engine/test-support/line-docs.ts` 의 `lineDoc` 으로 과제 8 시험의 문서를 지어 임시 폴더에 쓴 것: ④·⑤ 가 표본에서 공허해지지 않게. 셋째 합성 문서 `"clip"` — 과제 8 의 클립 시험 문서(`q 90 600 200 115 re W n … Q`, 늘어도 클립 안): ⑦ 이 클립이 걸린 문서에서 PASS 하는지 본다). 보고 `verification-out/stage5d/paragraphs-<날짜>[-<이름>].json`·`.md`: 문서마다 후보 수·시도·받아진 편집 수·기준별 PASS/FAIL 수, 전체 거절 비율과 까닭별 수(⑥ — 8.3. **`collides` 의 비율은 따로 한 줄로 낸다** — 바로 아래에 같은 간격으로 다음 문단이 이어지면 늘리기가 늘 막히므로 "늘리기"의 실제 쓰임을 보이는 수치다, 개정 1 M5), 던진 후보 수(`errors` — 0 이 아니면 FAIL 과 같이 종료 코드 1)와 빠진 문서 수(보고서 머리에), 판정 시간 중앙·최대(9.2 — 판정 없이 기록: 자식이 `paragraphJudge` 마다 `performance.now()` 차를 모은다), 공허 기준. `--mutations` 는 `paragraph-mutations.mjs` 로 넘긴다. 종료 코드: `paragraphExitCode`(0·1), 검증을 돌릴 수 없으면 2.

- [ ] **Step 6: 변이 목록과 실행기를 쓴다**

```js
// scripts/verify/paragraph-mutation-list.mjs
// 5단계 D 과제 16(계획 D26·R12): 문단 엔진 소스의 한 곳을 바꾸면 문단 시험이 실패해야 한다(약속이 시험으로 지켜지는가).
// 실행은 paragraph-mutations.mjs(form-mutations.mjs 꼴 — 소스를 잠깐 바꾸고 시험을 돌린 뒤 되돌린다). 여기는 표와 시험 파일 목록만.
// old 는 과제 16 을 시작할 때 실제 소스에서 정확히 한 번 나오는 글로 확인해 적는다(아래는 계획이 낸 코드 기준 — 구현이 달라졌으면 그 줄로 고친다).
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./common.mjs";

/** 돌릴 시험: src/{engine,app,core,ui} 의 paragraph-*.test.ts(저장소 기준 경로, 정렬) */
export function paragraphTests(root = ROOT) {
  const dirs = ["src/engine", "src/app", "src/core", "src/ui"];
  return dirs.flatMap((d) => readdirSync(join(root, d)).filter((f) => /^paragraph-.*\.test\.ts$/u.test(f)).map((f) => `${d}/${f}`)).sort();
}

const VERIFY = "src/engine/paragraph-verify.ts", STAMP = "src/engine/paragraph-stamp.ts", PLAN = "src/engine/paragraph-plan.ts", APPLY = "src/engine/paragraph-apply.ts";
const FLOW = "src/app/paragraph-flow.ts";

/** 변이: { name, what, file, old(정확히 한 번), new, test(이 변이를 잡아야 하는 시험 이름의 일부) } */
export const PARAGRAPH_MUTATIONS = Object.freeze([
  { name: "P-a", what: "도장 글자의 원점 확인 생략(D4)", file: VERIFY, old: "      if (Math.abs(g.x - want.x) > PARAGRAPH_STAMP_TOL_PT || Math.abs(g.y - want.y) > PARAGRAPH_STAMP_TOL_PT) return plan.line;\n", new: "", test: "기대 원점이 어긋난 도장" },
  { name: "P-b", what: "도장 줄의 다시 묶기 확인 생략(D4)", file: VERIFY, old: "      if (l === undefined || l.last !== at + want.count - 1 || l.text !== want.text || l.block !== null) return plan.line;\n", new: "", test: "줄 글 기대가 다르면" },
  { name: "P-c", what: "뒤 글자 색인에 도장 수를 더하지 않음(D5)", file: "src/engine/line-shift.ts", old: "[{ end: p.stamp.at - 1, delta: p.stamp.count }]", new: "[{ end: p.stamp.at - 1, delta: 0 }]", test: "뒤 블록 글자의 원점은 그대로" },
  { name: "P-d", what: "글자 수 확인에 도장을 넣지 않음(D5)", file: "src/engine/line-verify.ts", old: "t + p.delta + (p.stamp?.count ?? 0)", new: "t + p.delta", test: "가운데 줄을 지우고 새 줄을 찍으면" },
  { name: "P-e", what: "채움이 아닌 렌더 모드에도 찍기(D6)", file: STAMP, old: "  if (s.mode !== 0 || fill === null || isPatternFill(", new: "  if (fill === null || isPatternFill(", test: "unpaintable" },
  { name: "P-f", what: "글이 같은 줄도 지우고 다시 찍기(D1)", file: PLAN, old: "    if (orig !== undefined && now !== undefined && orig.text === now.text) continue; // 같은 줄 — 건드리지 않는다\n", new: "", test: "바뀐 줄만 지우고 찍는다" },
  { name: "P-g", what: "지문 확인 생략", file: PLAN, old: "  if (shape.geoms.some((g, i) => g.line.print !== input.prints[i])) return no(\"print-mismatch\");\n", new: "", test: "거절: 지문 다름" },
  { name: "P-h", what: "쪽 끝 거절 생략(8.2)", file: PLAN, old: "  if (grownBoxes.some((b) => beyondPage(b, model.deps.bounds))) return no(\"page-end\");\n", new: "", test: "page-end" },
  { name: "P-i", what: "겹침을 늘 없다고 알림(8.2)", file: PLAN, old: "overlap: overlaps.length > 0, ...added };", new: "overlap: false, ...added };", test: "overlap 과 그 상자" },
  { name: "P-j", what: "원래 문단과 겹치던 것도 장애물로(D18)", file: "src/engine/paragraph-grow.ts", old: "  return [...others, ...paint, ...annots].filter((b) => !intersects(b, para));", new: "  return [...others, ...paint, ...annots];", test: "장애물이 아니다" },
  { name: "P-k", what: "지우기가 거절된 문단을 빼지 않음(D7)", file: APPLY, old: "      plans.delete(i);\n      dropped = true;", new: "      dropped = false;", test: "지우기를 4단계가 거절하면" },
  { name: "P-l", what: "줄 편집이 쓴 줄을 문단이 함께 씀(D9)", file: APPLY, old: "    if (clash !== undefined) return void (out[i] = { ok: false, reason: \"taken\", line: clash });\n", new: "", test: "문단의 줄에 줄 편집이 걸려 있으면" },
  { name: "P-m", what: "양쪽 맞춤 판별 생략(8.2)", file: "src/engine/paragraph-shape.ts", old: "  if (looksJustified(geoms.map((g) => g.end))) return no(\"justified\");\n", new: "", test: "양쪽 맞춤으로 보이는 문단은 justified" },
  { name: "P-n", what: "CJK 사이에 공백을 넣어 잇기(D16)", file: "src/core/paragraph-join.ts", old: "  if (isCjk(lastChar(a)) && isCjk(firstChar(b))) return { head: a, gap: \"\" };\n", new: "", test: "CJK 끼리는 붙이고" },
  { name: "P-o", what: "문단을 넣을 때 그 줄의 줄 편집을 남김(D10)", file: "src/core/paragraph-edits.ts", old: "kept = lines.filter((e) => !taken.has(e.line));", new: "kept = lines;", test: "줄 편집을 함께 없앤다" },
  { name: "P-p", what: "저장 검사 6 생략(GC19)", file: "src/engine/text-edit-write.ts", old: "    if (o === undefined || !o.ok || o.unchanged || !sameParagraphVerdict(o.verdict, p.verdict)) throw refused(target, p.lines[0]!, \"verify\");\n", new: "", test: "검사 6" },
  // 개정 1(사전 검토 반영)이 더한 검사의 변이
  { name: "P-q", what: "도장의 Tm 수치를 깎아 적음(D33)", file: STAMP, old: ".map(exact).join(\" \")} Tm", new: ".map((v) => String(Math.round(v * 10) / 10)).join(\" \")} Tm", test: "수치를 깎지 않고 적는다" },
  { name: "P-r", what: "클립 상자 확인 생략(D34)", file: PLAN, old: "  if (room !== null ? rowBoxes.some((b) => !rowInClip(room, b, PARAGRAPH_CLIP_TOL_PT)) : clip.kind === \"complex\" && grownBoxes.length > 0) return no(\"clipped\");\n", new: "", test: "클립 사각형 밖으로 늘어나면 clipped" },
  { name: "P-s", what: "사각형이 아닌 클립에서도 늘리기를 받음(D34)", file: PLAN, old: "clip.kind === \"complex\" && grownBoxes.length > 0) return no(\"clipped\")", new: "false) return no(\"clipped\")", test: "사각형이 아닌 클립이면" },
  { name: "P-t", what: "찍는 줄의 같은 기준선 충돌 확인 생략(D37)", file: PLAN, old: "  if (collides(model, shape, spans)) return no(\"overprint\");", new: "  if (false) return no(\"overprint\");", test: "overprint 로 거절한다" },
  { name: "P-u", what: "가린 줄이 낀 문단을 받음(D35)", file: PLAN, old: "  if (gone !== undefined) return { ok: false, reason: \"blocked\", line: gone, block: \"redacted\" }; // D35\n", new: "", test: "blocked(redacted) — D35" },
  { name: "P-v", what: "새 줄 상자가 가리기 영역에 닿아도 받음(D35)", file: APPLY, old: "env.areas?.some((a) => intersects(r.plan!.box, a)) === true", new: "false", test: "새 줄 상자가 적용된 가리기 영역에 닿으면" },
  { name: "P-w", what: "빈 글을 거절하지 않음(D36)", file: PLAN, old: "  if (input.text === \"\") return no(\"empty\");", new: "  if (false) return no(\"empty\");", test: "빈 글은 empty" },
  { name: "P-x", what: "도장 확인 실패를 지우기 거절로 알림(D37)", file: APPLY, old: "      const stampFail = bad.stamp !== undefined && o !== undefined && !o.ok && o.reason === \"verify\";", new: "      const stampFail = false;", test: "까닭을 가른다(D37)" },
  { name: "P-y", what: "정리하지 않은 글을 그대로 보냄(D36)", file: FLOW, old: "toParagraphInput({ ...draft, text })", new: "toParagraphInput(draft)", test: "정리해서 보낸다" },
  { name: "P-z", what: "문단 편집에 든 줄을 새 문단으로 엶(D40)", file: FLOW, old: "  const mine = edits.find((e) => e.lines.includes(line));", new: "  const mine = edits.find(() => false);", test: "그 편집을 다시 연다" },
  { name: "P-aa", what: "다른 문단 편집의 줄을 처음 상자에 넣음(D40)", file: FLOW, old: "  const run = freeRun(cand.chain, line, new Set(taken));", new: "  const run = cand.chain;", test: "그 편집을 다시 연다" },
  { name: "P-ab", what: "조합 ref 를 보지 않음(D22)", file: "src/ui/paragraph-editor-keys.ts", old: "  if (composing || e.isComposing || e.keyCode === 229) return \"none\";", new: "  if (e.isComposing || e.keyCode === 229) return \"none\";", test: "조합의 세 겹" },
  { name: "P-ac", what: "줄을 더할 때 고친 글을 버림(D40)", file: "src/ui/paragraph-select.ts", old: "cleanParagraphText(joinLines(how === \"add-above\" ? [t, s.text] : [s.text, t])).text", new: "initialText(infos, lines)", test: "고친 글을 버리지 않고" },
  { name: "P-ad", what: "다른 문단 편집의 줄을 더함(D40)", file: "src/ui/paragraph-select.ts", old: "    if (s.taken.includes(added)) return { ok: false, reason: \"in-other-paragraph\" };\n", new: "", test: "in-other-paragraph, 사슬 끝이면 edge" },
  // 개정 2(사전 재검토 반영)가 더한 검사의 변이
  { name: "P-ae", what: "가린 줄이 낀 문단 편집을 다시 엶(D35 — F3)", file: FLOW, old: "  if (mine !== undefined && cand.refusal === \"blocked\" && cand.block === \"redacted\") return { ok: false, reason: \"blocked\" };\n", new: "", test: "가린 줄이 낀 문단 편집은 다시 열지 않는다" },
  { name: "P-af", what: "그대로가 된 문단을 초안의 첫 줄로 찾아 없앰(F11)", file: FLOW, old: "find((e) => e.lines.some((n) => draft.lines.includes(n)));", new: "find((e) => e.lines[0] === draft.lines[0]);", test: "저장된 그 편집이 없어진다" },
  { name: "P-ag", what: "클립 판정을 가로만 봄(D34 — F1)", file: "src/engine/paragraph-clip.ts", old: " && box[1] >= room[1] - tol && box[3] <= room[3] + tol;", new: ";", test: "일부만 걸친 줄도 clipped" },
  { name: "P-ah", what: "조합 중에도 판정을 물음(D22 — F12)", file: "src/ui/paragraph-judge-run.ts", old: "  if (run.paused) {", new: "  if (false) {", test: "조합 중(paused)에는 판정을 묻지 않고" },
]);
```

**스크래치 사본에 변이를 하나씩 실제로 걸어 문단 시험을 돌렸다**(개정 2 뒤 다시 — 34개 가운데 33개. P-p 는 쓰기 걸이가 사본에 없어 돌리지 못했다. 과제 9 의 구현 뒤에 확인한다): 33개 모두 `old` 가 정확히 한 번 있고, 모두 잡혔고, 잡은 시험 가운데 `test` 에 적은 이름의 시험이 있었다(`named`). 개정 1 M9 로 바뀐 것: P-m(양쪽 맞춤)은 제 이름의 시험("거절: 양쪽 맞춤으로 보이는 문단은 justified")이 잡는다 — P-g 와 시험을 나눠 썼다. P-k 는 반복하지 않는다(빠진 문단이 `accepted` 로 덮여 "지우기를 4단계가 거절하면…" 시험의 두 단언 — 까닭·빠진 문단의 줄이 그대로 — 이 실패한다. 사본에서 시간 초과 없이 잡혔다). P-q~P-ad 는 개정 1 이 더한 검사(D33~D37·D40·조합 세 겹)의 변이다. 개정 2: P-r 의 `old` 를 상자 판정 줄로 고쳤고, P-ae(가린 문단 다시 열기 — F3)·P-af(그대로가 된 문단 없애기 — F11)·P-ag(클립의 세로 판정 — F1)·P-ah(조합 중 판정 멈춤 — F12)를 더했다. `scripts/verify/paragraph-mutation-list.test.mjs` 가 지킨다(`glyph-mutation-list.test.mjs` 꼴): ① 모든 변이의 `old` 가 그 파일에 정확히 한 번 있고 `old !== new` ② 모든 `test` 가 `paragraphTests()` 의 어느 파일에 시험 이름의 일부로 실제로 있다 ③ 이름이 겹치지 않는다. 이 시험이 실패하는 동안은 목록이 끝나지 않은 것이다.

`scripts/verify/paragraph-mutations.mjs` — `form-mutations.mjs` 를 그대로 본뜬다(`FORM_MUTATIONS`·`formTests` → `PARAGRAPH_MUTATIONS`·`paragraphTests`, `DIR = join(OUT, "stage5d")`, 줄 엔진을 바꾸는 변이 P-c·P-d 를 위해 돌리는 시험에 `src/engine/line-*.test.ts` 를 더하지 않는다 — 문단 시험이 잡아야 한다). 변이마다 "잡은 시험 이름에 `test` 가 든 것이 있는가" 도 기록한다(`named: true|false` — 거짓이면 살아남은 것과 같이 종료 코드 1).

- [ ] **Step 7: 돌린다**

Run(하나씩): `node --test scripts/verify/paragraph-checks.test.mjs scripts/verify/paragraph-mutation-list.test.mjs scripts/verify/paragraph-pixels.test.mjs` → `npm run verify:paragraphs -- --name=t16` → `npm run verify:paragraphs -- --mutations --name=t16`
Expected: 시험 PASS. 검증 종료 코드 0(FAIL 0·공허 기준 없음). 변이 모두 잡힘·`named` 모두 참·`git status -- src` 깨끗. FAIL 이 있으면 스크립트를 고쳐 통과시키지 말고 원인을 가른다(엔진의 잘못이면 그 과제로 돌아가 고치고, 판정 규칙의 잘못이면 계획 근거와 함께 보고한다). **⑤ 의 FAIL 을 가를 때 먼저 볼 것(개정 2 F16)**: 엔진은 원래 문단 상자에 닿아 있던 칠·표 선을 장애물에서 뺀다(D18). 그것이 늘어난 줄 상자 아래로 이어져 있으면 원본 렌더의 화소에는 잉크가 있어 `overlapCovers(false, true)` 가 FAIL 이 된다 — 이것은 판정 규칙의 한계이지 엔진의 잘못이 아니다(늘어난 줄 상자의 잉크가 원래 문단 상자와 이어진 칠·선인지 그 쪽 그림으로 확인하고, 그렇다면 건수와 함께 보고한다).

- [ ] **Step 8: 커밋한다**

```bash
git add scripts/verify-paragraphs.mjs scripts/verify/paragraph-checks.mjs scripts/verify/paragraph-checks.test.mjs scripts/verify/paragraph-child.mjs scripts/verify/paragraph-pixels.mjs scripts/verify/paragraph-pixels.test.mjs scripts/verify/paragraph-mutation-list.mjs scripts/verify/paragraph-mutation-list.test.mjs scripts/verify/paragraph-mutations.mjs src/core/paragraph-limits.ts package.json
git commit -m "verify:paragraphs 와 문단 변이 — 5단계 D 과제 16"
```

`verification-out/` 은 커밋하지 않는다(GC9).

---

### Task 17: 마지막 — 전체 검증·기록·스펙 11장

**Files:**
- Create: `docs/verification/stage5d.md`
- Modify: `docs/stage5-notes.md`(끝에 「5단계 D 를 마치며」), `docs/superpowers/specs/2026-12-27-stage5-advanced-edit-design.md`(11장 D 항목)

**먼저 읽는다:** `docs/verification/stage5c.md` 전체(장 구성·가리기 검증을 임시 작업 트리에서 돌린 절차 1절·사람 확인 6절의 꼴), `docs/stage5-notes.md` 의 「5단계 C 를 마치며」, 스펙 11장의 A·B·C 항목(적는 꼴), 결정 D27·D29.

**Interfaces:** 없음(코드를 만들지 않는다).

- [ ] **Step 1: 무거운 검증을 하나씩 돌린다**

한 번에 하나만 돌리고(동시에 돌리지 않는다 — GC13), 명령마다 종료 코드와 보고서 경로를 적는다:

```bash
npm test
npm run typecheck
npm run build
npm run verify
npm run verify:edits
npm run verify:objects
npm run verify:lines
npm run perf:stage4
npm run verify:images
npm run verify:forms -- --name=stage5d
npm run verify:paragraphs -- --name=final
npm run verify:paragraphs -- --mutations --name=final
```

`verify:redact` 는 보고를 `verification-out/stage5b3/` 에 쓰므로 `docs/verification/stage5c.md` 1절의 절차 그대로 임시 작업 트리(`git worktree add <임시 폴더> HEAD` → 그 안에서 `npm ci` 없이 `node_modules` 를 가리키게 하는 그 절의 방법)에서 돌리고 보고를 `verification-out/stage5d/` 로 옮긴 뒤 작업 트리를 지운다. 각 검증의 인자(`--name` 을 받는지)는 그 스크립트의 머리 주석에서 확인한다. 하나라도 실패하면 멈추고 원인을 가른다(앞 단계의 약속이 깨졌으면 GC16 — 까닭을 확인하고 의도된 것만 시험을 고친다).

- [ ] **Step 2: 번들을 확인한다**

```bash
npm run build
grep -c "PDFDict" dist/assets/index-*.js
ls dist/assets | grep -i paragraph
```

Expected: `PDFDict` 0(main 번들에 pdf-lib 가 들지 않았다 — R13), `paragraph-ui-*.js`·`.css` 조각이 있다. 첫 화면 JS(gzip)를 `scripts/verify/first-screen.mjs` 로 재 `5db9742`(D 시작 전 — `git stash` 없이 임시 작업 트리에서 빌드해 잰다) 대비 증가를 적는다. 과제 13·14·15 가 저마다 재서 1.5 KB 안에 맞춰 두었으므로(D38) 여기서는 확인이다 — 그래도 넘으면 넘은 양과 과제별 수치를 기록하고 조정자에게 보고한다. `paragraph-ui-*.js` 가 아닌 조각에 문단 거절 문구가 없는지도 본다: `grep -l "다시 흘릴 수 없습니다" dist/assets/*.js` 의 결과가 `paragraph-ui-*.js` 하나뿐이어야 한다.

- [ ] **Step 3: `docs/verification/stage5d.md` 를 쓴다**

장 구성(`stage5c.md` 와 같다): 1 돌린 것과 결과(명령·종료 코드·보고서 파일·커밋) / 2 9.1 D 기준별 결과(①~⑥ 과 개정 1 이 더한 ⑦ 의 표 — `verify:paragraphs` 보고에서 옮긴다. ⑤ 의 독립 계산이 원본 렌더의 화소라는 것과 `boxOnlyOverlap` 건수를 적는다. ① 에는 과제 1·2 의 선행 측정: 도장 확인·후보 일치율·조정자 판정과 `PARAGRAPH_AUTO_SUGGEST` 값) / 3 거절 비율과 까닭(8.3 — 표본에서 문단 편집이 거절된 비율, 까닭별 수: 양쪽 맞춤·지우기 거절·도장 확인(`verify`)·`overprint`·`clipped`·`unpaintable` 등. **같은 기준선 충돌(`collides`)의 비율은 따로 한 줄** — M5. 과제 9 의 받아짐 측정(`paragraph-accept-*.md`)과 과제 2 의 "후보가 0 인 문서" 목록도 여기 옮긴다) / 4 변이 결과(이름·잡은 시험) / 5 성능(9.2 — 문단 판정 시간 중앙·최대, 첫 화면 JS 증가) / 6 사람 확인(**결과 칸은 비워 둔다**): ㉠ 40 후보 확인 장(과제 2 의 `paragraph-sheet-*.md` — 후보가 실제 문단인가) ㉡ 다시 흘린 문단 눈 확인(문서 5개 × 편집 3종: 줄 나눔·간격·글꼴이 자연스러운가) ㉢ 다른 뷰어(미리보기·Acrobat·Chrome 내장)에서 같은 모습·글 선택·복사 차례 ㉣ 한글 입력기(조합 중 Enter·붙여 넣기·문단 입력란) ㉤ 양식 모드와의 누름 / 7 알려진 한계(「알고 가는 위험」에서 남은 것). 절대 경로·계정 이름을 적지 않는다(GC8). 문단 글을 적지 않는다(GC20).

- [ ] **Step 4: `docs/stage5-notes.md` 에 「5단계 D 를 마치며」 를 쓴다**

담을 것: ① D 가 만든 것(파일·요청·상태 필드 한 문단) ② 계획과 달라진 것(개정 기록의 요약) ③ 다음 사람이 알아야 할 것 — 「편집 값에 필드를 더할 때 고칠 곳」 목록에 `paragraphEdits` 가 더해졌다는 것, 도장의 색인 규칙(D5), 문단이 줄 편집과 한 줄을 나눠 쓰지 않는 불변식 ④ 5단계 전체 마무리: A~D 의 검증 문서 목록 ⑤ **공개 전 정리로 넘기는 것**(5단계 뒤의 일 — 여기서 하지 않는다): 문서·보고서에 남은 계정 이름 경로, 비자유 글꼴이 든 파일, LICENSE 확인, `verification-out/`·`samples/` 의 공개 범위.

- [ ] **Step 5: 스펙 11장에 D 항목을 쓴다**

A·B·C 항목과 같은 꼴로: 선행 측정의 결과와 조정자 판정(R1 의 길·`PARAGRAPH_AUTO_SUGGEST`), 스펙 본문과 달라진 결정(D6 채움 아닌 글 막음, D8 줄 늘리기 범위, D11 두 줄 이상, D18·D32 겹침의 범위, D20 양쪽 맞춤 판별, D25 저장 거절의 꼴, D34 클립 밖 거절, D35 가린 줄이 낀 문단 거절, D36 빈 문단 거절, D40 다시 열기), 통과 기준의 실제 문턱, 남은 한계. 스펙의 다른 장은 고치지 않는다.

- [ ] **Step 6: 마지막 확인·커밋한다**

Run: `npm test 2>&1 | tail -6 && npm run typecheck && git status --short`
Expected: 실패 0, 바뀐 파일이 문서 셋뿐.

```bash
git add docs/verification/stage5d.md docs/stage5-notes.md docs/superpowers/specs/2026-12-27-stage5-advanced-edit-design.md
git commit -m "5단계 D 검증 기록·마치며·스펙 11장 — 5단계 D 과제 17"
```

push 하지 않는다(GC10). 보고에 적는다: 검증마다의 종료 코드, 첫 화면 증가, 변이 결과, 사람 확인이 남았다는 것, 확인하지 못한 것.

---

## 의존 순서

```
1 ─ 2 ─(조정자 판정: R1 의 길 · PARAGRAPH_AUTO_SUGGEST · D16)
1 ─ 3 ─ 4
1 ─ 5 ─ 6 ─ 7 ─ 8* ─ 9 ─ 10 ─ 11 ─ 12 ─ 13 ─ 14 ─ 15 ─ 16 ─ 17
        3 ──────────────┘         (9 는 3·4 의 편집 값·상태 필드를 쓴다)
```

- 과제는 번호 차례로 하나씩 한다(같은 파일 — `line-requests.ts`·`LineLayer.tsx` — 을 여러 과제가 고친다). 과제 2 는 과제 1 뒤 어디서든 돌릴 수 있으나, **조정자 판정이 과제 6 을 시작하기 전에** 나와야 한다(도장이 표본에서 서지 않으면 D8 의 줄어든 범위로 간다).
- `8*` 은 뺄 수 있다(D8). 빼면: 과제 7 의 `grows` 거절이 남는다. `PlanEnv` 는 과제 7 부터 마지막 꼴(`paint`·`annots`·`redacted?`·`areas?`)이라 과제 9 는 그대로다(`paint`·`annots` 는 쓰이지 않을 뿐). **빼더라도 `paragraph-clip.ts`·`collides` 와 `overprint`·`clipped` 두 검사는 남긴다**(과제 8 머리 — 줄 수가 그대로여도 다시 나눈 줄이 길어질 수 있다): 그 넷 — 파일 `src/engine/paragraph-clip.ts`, 파일 `src/engine/paragraph-grow.ts`(`collides`·`intersects` 만 남긴 것), `planParagraph` 의 두 검사 — 과 그 시험(`src/engine/paragraph-grow.test.ts` 의 `overprint`·클립 시험 넷)을 **과제 7 의 `git add` 에 파일 이름으로 더한다**(개정 2 F2). 과제 11 의 요약(겹침 0)·과제 14 의 겹침 알림(뜨지 않는다)·과제 16 의 ④·⑤(합성 문서를 빼고 공허 기준에서 ④·⑤ 를 뺀다 — 보고에 적는다)·변이 P-h·P-i·P-j·P-s 를 뺀다.
- 첫 화면 측정(D38): 과제 13·14·15 가 저마다 잰다 — 기준은 과제 11 의 Step 0 이 재서 원장에 적어 둔 값(문단 코드가 앱·화면에 없을 때 — 개정 2 F15). 과제 17 의 기준은 D 시작 커밋이다.
- 과제 9 끝의 받아짐 측정(D39)은 화면 과제(12~)에 들어가기 전에 조정자가 본다 — 도장 확인(`verify`)이나 `clipped`·`overprint` 가 표본에서 많이 나오면 화면을 짓기 전에 엔진을 고친다.

## 알고 가는 위험

1. **양쪽 맞춤 판별이 넓다(R9 — 조정자에게 묻는다)**: "마지막 줄을 뺀 줄의 80% 이상이 오른쪽 끝 0.5pt 안" 은 고정폭·전각 글(한글 본문이 줄을 꽉 채우는 문서)에서 양쪽 맞춤이 아닌 문단도 막는다(줄마다 같은 글자 수 = 같은 끝). 이 계획은 Tw·Tc 가 줄마다 다른 것을 먼저 보고, 끝 맞춤은 안쪽 줄이 둘 이상일 때만 본다(D20) — 그래도 과제 2 의 측정에서 "양쪽 맞춤으로 막힌 비율" 이 높게 나올 수 있다. 측정 보고를 보고 문턱을 조정자가 정한다. 반대로 두 줄 문단(안쪽 줄 하나)은 판별하지 못해 받는다 — 양쪽 맞춤 두 줄 문단은 다시 흘리면 오른쪽 끝이 들쭉날쭉해진다.
2. **표본 쪽에서의 도장**: 탐침은 합성 문서 넷에서만 통과했다. 실제 문서는 ET 자리의 CTM·클립이 찍기 명령 때와 다를 수 있고(블록 안의 `cm` 은 없지만 `q`/`Q` 로 싸인 블록, 표시 내용 안의 블록), 그때는 다시 읽기 확인이 `verify` 로 거절한다(조용히 틀리게 쓰지 않는다). 거절 비율은 과제 2·16 이 잰다.
3. **표시 내용 안의 ET**: 블록이 `BDC … EMC` 안에 있으면 도장도 그 안에 든다. 찍은 줄이 `block !== null` 로 읽히면 거절한다(D4). 태그 문서에서 거절이 많을 수 있다 — 과제 16 의 까닭별 수에서 본다.
4. **문단 상자와 닿은 것은 겹침으로 알리지 않는다(D18)**: 원래 문단 상자와 겹치던 표 선·바탕 칠·형광펜 주석은 장애물에서 빠지므로, 늘어난 줄이 그 표 선의 아래쪽 부분과 겹쳐도 알리지 않는다. 스펙 8.2 의 "아래 내용과 겹칩니다" 보다 좁다. 그래서 `verify:paragraphs` 의 ⑤(원본 렌더의 화소)는 이 경우에 거짓 FAIL 을 낼 수 있다 — 화소에는 잉크가 있는데 엔진은 알리지 않는다(과제 16 Step 7 의 가르기 — 개정 2 F16).
5. **같은 기준선 충돌(D32 — R8 을 좁힘)**: 줄 간격과 문단 사이 간격이 같은 문서(문단을 빈 줄 없이 잇는 문서)에서는 문단이 바로 아래 문단 위로 늘 수 없다(`collides`). 사용자는 글을 줄이거나 줄 단위로 고쳐야 한다.
6. **3단계 개체는 겹침에서 뺀다(R8)**: 사용자가 넣은 글 상자·그림·도형과 늘어난 줄이 겹쳐도 알리지 않는다(개체는 쪽 내용 위에 따로 그려진다).
7. **`linePageInfo` 와 도장**: 줄 정보(`linePageInfo`)가 도장이 든 계획을 받았을 때의 모습은 확인하지 못했다. 과제 10 의 시험이 고정하고, 어긋나면 계산을 둘로 나눈다(그 과제에 적었다 — 문단이 있는 쪽의 줄 정보 요청이 두 배로 느려진다).
8. **같은 글의 줄만 "그대로"**: 다시 나눈 줄의 글이 원본 줄 글과 글자까지 같을 때만 건드리지 않는다. 원본 줄에 공백이 둘 이상 이어지거나 줄 끝 공백이 있으면 글이 달라져 그 줄도 지우고 다시 찍는다(모습은 같지만 바이트가 바뀐다).
9. **자리 띄우기와 글 추출**: 조각에 공백 글자가 없으면 공백을 TJ 숫자로 띄운다(D3). 뷰어의 글 선택·복사는 간격으로 공백을 짐작하므로 대개 같지만, 다시 읽은 줄 글에 공백이 없으면 `stampTextMiss` 가 거절한다 — 그런 문서(공백 글자가 없는 부분집합 글꼴)는 낱말이 둘 이상인 문단을 다시 흘릴 수 없다. 과제 2 의 측정에 이 까닭의 수를 넣는다.
10. **접으면서 버리는 것(D10)**: 문단에 접힌 줄 편집의 글꼴 선택은 버려진다 — 그 줄에 대체 글꼴로 찍던 글자가 있으면 문단을 끝낼 때 다시 글꼴을 골라야 한다. 서식이 걸린 줄은 접지 않고 거절한다.
11. **후보 사슬의 한계**: 사용자는 엔진 후보(사슬) 안에서만 줄을 더할 수 있다. 후보가 문단을 둘로 끊었으면(간격이 0.5pt 넘게 다른 줄) 한 문단으로 묶을 수 없다. 두 줄짜리 문단은 위·아래 어느 쪽 사슬에 붙는지 모호할 수 있다(`chainAt` 은 긴 쪽을 고른다).
12. **다시 연 문서**: 문단 편집을 저장한 문서를 다시 열면 찍은 줄은 블록 뒤의 새 블록에 있어 줄 번호·읽는 차례가 바뀐다(4단계 노트의 "지운 줄" 과 같다). 찍은 줄들이 다시 문단 후보로 묶이는지는 과제 16 이 보지 않는다 — 사람 확인 ㉡ 에서 본다.
13. **첫 화면 JS(개정 1 — D38)**: 문구 표·흐름·잇기·판정 요청·표시는 조각으로 옮겼다. 그래도 첫 화면에 남는 것이 있다 — 단추와 문구 여섯·초안 저장소·조각 불러오기·자리(과제 13), 리듀서·줄 요청에 문단 싣기(과제 12), 요약 한 줄(과제 11), `core/paragraph-edits.ts`·`core/paragraph-limits.ts`(상태 연산 — 열쇠·쪽 연산·리듀서가 쓴다. 꼴 검사 `paragraph-edit-shape.ts` 와 잇기 `paragraph-join.ts` 는 엔진과 조각만 가져와 첫 화면에 들지 않는다 — 개정 2 F5), 기존 파일의 걸이(`content-key.ts`·`page-ops.ts`·`line-flow.ts`·`line-marks.ts`·`LineLayer.tsx`·`LineEditor.tsx`). 이 합이 1.5 KB(gzip)를 넘는지는 재 보지 못했다(빌드를 돌리지 않았다) — 과제 13 이 처음 잰다. 조정자의 판정 문장("첫 화면에는 토글과 덩어리 불러오기만")보다 넓다: 상태·요청의 배선은 조각 없이도 맞아야 해서(문단 편집이 든 상태의 실행 취소·저장·줄 판정) 옮길 수 없다고 봤다.
14. **계획의 코드 가운데 돌려 보지 못한 것**: 개정 1 에서 스크래치 사본(저장소 `src` 사본 + 걸이)으로 돌린 것 — 과제 1·3·5·6·7·8 의 모듈·시험, 과제 9 의 `applyWithParagraphs`·그 시험, 과제 11 의 문구, 과제 12 의 리듀서·흐름·시험, 과제 13~15 의 순수 함수 시험(저장소·키·줄 더하기·표시), 과제 16 의 판정 함수 시험: 문단 시험 88개 + 판정 함수 6개 통과. 과제 12~15 의 화면 코드(`.tsx`·훅)는 **타입 검사만** 했다(사본에서 오류 없음 — 그리지는 않았다). 돌려 보지 못한 것: 과제 9 의 쓰기 걸이(`text-edit-write.ts`·`line-requests.ts`·`redact-lines.ts` 의 `redactedOn`)와 그 시험 일곱, 과제 10 의 요청·시험, 과제 2·9·16 의 스크립트(측정·받아짐·검증 자식 — 문법 검사만), 빌드와 첫 화면 크기, 브라우저. 그 과제들에서 "파일을 열어 확인한다" 고 적은 이름은 실제로 확인이 필요하다.
15. **클립 판정의 범위(D34)**: 사각형 클립은 찍는 줄의 판정 상자를 네 변 모두 본다 — 세로는 원래 문단 줄 상자가 이미 클립 밖으로 나가 있던 만큼만 허용한다(개정 2 F1). **사각형이 아닌 클립**: 클립이 사각형이 아니면(`complex` — 경로 클립·글자 클립·읽지 못한 것) 줄 수가 늘지 않는 편집만 받는다. 그 안에서도 다시 나눈 줄이 원래 줄보다 길어져 클립에 잘릴 수 있다 — 엔진은 못 잡고 `verify:paragraphs` 의 ⑦(찍은 줄 상자마다 잉크)이 표본에서 잡는다. 잉크 확인은 "상자에 잉크가 있다"까지다(줄의 일부만 잘린 것은 못 잡는다).
16. **쪽 전체가 BT 하나인 문서(M2)**: 도장이 그 블록의 ET 뒤 — 곧 쪽의 글 끝 — 에 놓인다. 모습은 맞지만 글 추출·읽는 차례에서 고친 문단의 줄이 쪽 끝으로 간다(R1 의 "문단 근처" 기대와 다르다). 고치지 않는다 — 검증 기록의 알려진 한계에 적는다.
17. **BT 안의 `BDC … EMC`(M3)**: 표시 내용이 블록 안에서 열리고 닫히는 태그 문서에서는 도장이 표시 내용 밖에 놓인다. 받아지고 글도 맞지만 접근성 구조(태그)에서 그 줄이 빠진다 — 알려진 한계.
18. **문단 편집이 통째로 안 되는 문서(M4)**: 줄마다 `q … re W n BT … ET Q` 로 싸인 문서는 줄마다 클립 세대가 달라 사슬이 한 줄(`mixed`)이고, 사용자 공간에서 세로로 나아가는 글(회전 쪽의 한 꼴)은 `plainLine` 이 `shape` 다. 사전 검토의 탐침에서 12개 문서 가운데 3개가 후보 0 이었다 — 과제 2 의 측정이 "후보가 0 인 문서" 수와 이름을 낸다.
19. **`GlyphState` 밖의 그리기 상태(M7)**: ExtGState 의 투명도·혼합 방식은 도장 확인이 보지 않는다. 도장은 ET 뒤 같은 `q` 안이라 대개 물려받지만, 블록 안에서 `gs` 로 바뀐 뒤 되돌린 문서에서는 찍은 줄의 투명도가 본뜬 글자와 다를 수 있다 — 알려진 한계.
20. **겹침 장애물은 원본 쪽 기준(M8)**: 같은 저장에서 옮기거나 지운 그림(5단계 A)·새로 넣은 개체(3단계)는 겹침 판정에 반영되지 않는다. 판정과 저장이 같은 값을 쓰므로 어긋나지는 않는다(알림이 실제 결과와 다를 수 있을 뿐).
21. **문단을 고친 뒤 그 줄을 가리면(D35)**: 엔진이 그 문단을 거절하고 저장도 `line-edit-refused` 로 거절된다(가리기가 찍은 글을 조용히 자르지 않게). 화면에는 "지금은 저장할 수 없는 문단 편집입니다" 와 [원래대로] 가 뜬다(과제 15) — 사용자가 그 편집을 치워야 저장된다. 가리기를 적용할 때 걸친 문단 편집을 자동으로 없애지는 않는다(가리기 적용의 실행 취소 한 칸에 문단 편집 삭제를 섞지 않으려고) — 사람 확인 §6 에서 이 흐름이 막다른 길로 느껴지는지 본다.

## 스펙 덮개 확인

| 스펙 | 요구 | 과제 |
|---|---|---|
| 3.3 | 표시 — 문단 상자 왼쪽 세로줄 | 15 |
| 5.4 | 줄 입력 칸의 [문단으로 편집], 문단 상자, 줄 더하기·빼기, 끝내면 다시 흘린 결과 | 13·14·15 |
| 5.5 | 로딩 표 — 조각 받기·후보·판정·글꼴·미리보기 | 13·14(GC7) |
| 8.1 | 문단 후보의 기준(같은 조각·크기·왼쪽 끝·고른 간격, 들여쓰기) | 1 |
| 8.2 | 다시 흘리기(폭 재기·줄 나눔·쓰기), 늘면 아래로·겹침 알림, 쪽 끝 거절, 막는 것 | 5·6·7·8·9, 문구 11 |
| 8.3 | 거절 비율의 기록(받아짐 측정 포함) | 2·9·16·17 |
| 8.4 | 선행 측정(후보 일치율·도장 확인·사람 확인 장) | 1·2, 판정은 조정자 |
| 9.1 D ① | 새 줄 쓰기 확인과 후보 측정 기록 | 1·2·16·17 |
| 9.1 D ② | 다시 흘린 줄이 문단 상자 폭 안 | 5(시험)·16 |
| 9.1 D ③ | 문단 밖 글자 원점 0pt·화소 불변 | 6(시험)·16 |
| 9.1 D ④ | 늘어난 줄 간격 0.1pt 안 | 8(시험)·16 |
| 9.1 D ⑤ | 겹침 알림 = 실제 겹침(독립 계산 = 원본 렌더의 화소) | 8(시험)·16 |
| (개정 1) ⑦ | 찍은 줄 상자마다 저장본 렌더에 잉크 — 클립에 잘리지 않았다 | 8(시험)·16 |
| 9.1 D ⑥ | 거절 비율 기록 | 16·17 |
| 9.2 | 다시 흘린 판정 시간 — 기록만 | 16·17 |
| 9.3 D | 사람 확인(40 후보·눈 확인·다른 뷰어·입력기) | 2(장)·17(§6 — 결과 칸 비움) |
| 10-18 | 문단 편집과 줄 편집의 관계(한 줄은 한 편집에만, 접어 넣기, 이미 있는 문단 편집은 다시 열기) | 3·9·12·14 |
| (개정 1) 가리기 | 적용된 가리기 영역에 걸친 줄이 낀 문단은 후보·판정·저장 모두 거절, 줄 정보에 글이 없다 | 7·9·10·12·15 |
| 10-19 | 문단의 새 글자 — 4단계 C 글꼴 길 | 5·9·14 |
| 11장 | D 항목 | 17 |
| 사전 검토(개정 1) | C1·C2·I1~I10·M1~M10 | D33~D40 과 개정 기록의 표 |
| R1~R15 | 조정자 판정 | D1~D32(결정 표의 「까닭·스펙」 칸) — 달라진 것: D6(R1 좁힘)·D12(R4 — 글 구간에 섞음)·D18·D32(R8 좁힘)·D20(R9 — 안쪽 줄 둘 이상)·D25(저장 거절의 꼴)·D31(줄 요청의 선택 필드) |
