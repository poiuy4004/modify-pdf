# 5단계 C: 양식 채우기·굳히기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 바탕 문서의 AcroForm 칸(글 칸·체크·라디오·콤보·목록)에 사용자가 값을 넣고, 한글 값도 이 앱이 넣은 글꼴로 칸 모양까지 그려 저장한다. 내려받을 때 고르면 칸을 쪽 내용으로 굳힌다(스펙 2.1 C 줄, 5.3, 7장).

**Architecture:** 엔진은 pdf-lib 의 `getForm()` 을 쓰지 않는다. 대신 한도가 있고 순환에 안전한 자기 걸음(`form-walk.ts`)으로 칸을 찾는다. 모양은 pdf-lib 가 내보내는 기본 모양 공급자를 글꼴을 정해 직접 부르고, `/DR`·`/DA` 는 엔진이 맞춘다. 채운 값은 `DocState.fieldValues`(칸 전체 이름 → 값)에 든다. 채우기는 `rewritePipeline` 안에서 **쪽 다시 짜기 바로 뒤, 가리기 앞**에 돈다. 그래서 가리기·남은 곳 찾기(B3)·저장·미리보기가 모두 채운 뒤의 같은 문서를 본다. 굳히기는 내려받기 요청의 선택이고, 지우기(B3)와 새 개체 쓰기 **뒤**(파이프라인 끝 `finishForms`)에 돈다. 그 자리에서 지우기가 값을 뺀 칸을 세고, 남은 위젯이 가리키지 않는 채우기 글꼴을 `/DR` 에서 뺀다(개정 1). 화면은 늦게 불러오는 덩어리 하나(양식 층)와 첫 화면의 작은 알림 줄(FormBar)로 나눈다.

**Tech Stack:** react 19.3.1 · react-dom 19.3.1 · vite 8.4.1 · typescript 7.0.2(strict, 타입 지우기 실행 — `enum`·`namespace`·매개변수 속성 금지, import 에 `.ts` 확장자, 타입은 `import type`) · pdfjs-dist 6.5.438 · @cantoo/pdf-lib 2.11.1 · @cantoo/fontkit 2.0.12 · Node 내장 테스트 러너(`node --test`). **새 의존성 없음.**

**Spec:** `docs/superpowers/specs/2026-12-27-stage5-advanced-edit-design.md` — 묶음 C 에 걸린 곳:
- 2.1 C 줄, 2.2 양식 제외 줄(만들기·지우기·옮기기·서명·스크립트 실행·원본 /DA 넣은 글꼴·순수 XFA·AnnotationLayer), 2.3 C
- 3.1 `FieldValue` 와 「편집 값에 필드를 더할 때 고칠 곳」, 3.2 가리기는 C 값 뒤의 마지막 단계, 3.3 양식 표시 = 칸 테두리
- 5.3 전체, 5.5 양식 줄 넷
- 7.1~7.4 전체
- 9.1 C ①~⑧ 과 「모든 묶음 공통」, 9.2 양식, 9.3 C
- 10 의 14~17·20, 11장 A·B1·B2·B3 항목

계획 작성 근거:
- 코드 사실 `.superpowers/sdd/stage5-survey/code-facts-C.md` — git 밖 작업 폴더라, 구현자에게는 과제마다 「먼저 읽는다」가 가리키는 코드가 기준이다.
- 조사 `.superpowers/sdd/stage5-survey/forms.md`(코퍼스 양식 실태·pdf-lib 함정).
- B3 넘김 `docs/stage5-notes.md`「5단계 B3 를 마치며 — C 에 넘길 것」, A 절 「편집 값에 필드를 더할 때 고칠 곳」.

**조정자에게 한 줄:** 과제는 번호 순서로 돌린다(1 → 18, 모두 18개). 사전 검토 반영 내용은 아래 「개정 기록」에 있다. 과제 4~11 은 같은 `src/engine/form-*.ts` 묶음을, 14~16 은 같은 화면 연결을 키우므로 병렬로 돌리지 않는다. 이 계획이 적은 기존 이름·줄 번호는 2026-12-29 main `eb8e14b` 기준이다. 과제마다 「먼저 읽는다」의 파일을 읽어 맞추고, 다르면 코드가 이긴다(보고에 적는다).

## 개정 기록

### 개정 1 — 사전 검토 반영(2026-12-29)

사전 검토 `.superpowers/sdd/2026-12-29-stage5c-form-fill/preflight-review.md`(판정 REVISE: Critical 2 · Important 18 · Minor 14)와 조정자 판정을 반영했다. 결정 번호는 **다시 매기지 않았다** — D1~D28 은 같은 번호로 남고 내용만 고쳤으며, 새 결정은 D29~D32 로 이었다. 과제 수(18)와 번호도 그대로이고, 과제 16 의 일만 바뀌었다(요약 글 → 과제 10, 과제 16 = 미리보기의 채우지 못한 칸).

바뀐 결정: D3·D7·D10·D11·D12·D13·D14·D15·D18·D19·D20·D21·D22·D24·D25·D27. 새 결정: D29(한글 칸마다 부분 글꼴·남는 채우기 글꼴 빼기), D30(미리보기의 채우지 못한 칸 이름), D31(지우기 뒤 셈), D32(성능은 단위 시험에서 단정하지 않음).

| 지적 | 고친 곳 |
|---|---|
| C1 쪽 하나의 한글 값이 다른 쪽 미리보기를 깸 | D24, 과제 7(`forField` — sans 가 실제로 필요할 때만 `font-unavailable`), 과제 10(`remainingFields`·form-pages 시험), 과제 12(짝 규칙), 과제 17 변이 (i) |
| C2 `/Parent` 순환·누락이 워커를 던지게 하거나 값·모양이 갈림 | D7(`broken-tree`), D25, 과제 1(`orphan`), 과제 4(`chainIntact`), 과제 5(막힘), 과제 8(그리기 단계 → 쓰기 단계, 되돌림), 과제 10(칸별 try·시험), 과제 17 변이 (j) |
| I1 `getTextContent` 는 주석 모양 글을 싣지 않음 | 과제 8 `form-ap-text.ts`(모양을 빈 쪽에 찍어 읽음), 과제 17 ② |
| I2 라디오 `getFieldObjects` 기대값 | 과제 9 시험(값 있는 항목 = 내보내기 값 "pro", 위젯은 `/AS`), 과제 17 ① |
| I3 목록 공급자는 모든 선택지를 그림 | D10·D13, 과제 2(`displayText` 목록 = 모든 라벨·시험), 과제 1(`blood`), 과제 8 시험 |
| I4 요약 글 등록이 과제 16 이라 과제 10 typecheck 가 깨짐 | 과제 10 이 `form-download-text.ts` 와 표 세 열쇠를 맡음 |
| I5 `scripted` 의 뜻 | D22, 과제 5(`scriptCount`), 과제 10(채운 칸이 있으면 문서의 스크립트 칸 수·시험) |
| I6 굳히지 못한 위젯·NeedAppearances | D15·D22, 과제 1(`needAppearances`·`bareWidget`), 과제 11(`flattenLost`·`stale`·문구·시험), 변이 (k) |
| I7 굳히기와 XFA | D14·D15, 과제 11(굳힌 위젯이 있으면 `dropXfa`·시험), 변이 (l) |
| I8 가리기 유무에 따라 굳힌 칸과 개체 차례가 다름 | D15, 과제 10·11(`finishForms` 를 `writeObjects` 뒤에 — 시험) |
| I9 채운 쪽을 끌기 동안 원본 쪽 그림으로 바꿈 | 과제 3(`pageSketchable` 조건·시험) |
| I10 IME 조합 중 자르기·keyCode 229 | D18, 과제 15(`formKeyOf` 세 겹, `form-draft.ts`·시험) |
| I11 `FormField` 에 크기·정렬·막힌 칸 꼴 없음 | 과제 2(`fontSize`·`align`·`kind "other"`·`original: null`), 과제 5 |
| I12 `/Fields []` 인 순수 XFA 가 null | D14, 과제 1(`xfaOnly`), 과제 5(판정 차례·시험) |
| I13 다시 짠 뒤 `getPages()` 는 옛 캐시 | 과제 5(`placements(ctx, pageRefs)`), 과제 10(`sourcePageRefs`·쪽 지움 시험 둘) |
| I14 위젯 차례 번호가 쪽에 없는 아이를 셈, 체크에서 온 라디오 | D3·D12, 과제 1(`strayKid`), 과제 4·5(`placedWidgets`), 과제 9 시험 |
| I15 지우기가 뺀 값을 "채웠다"고 셈 | D22·D31, 과제 10(`finishForms` 셈·B3 시험·문구) |
| I16 `/DR` 에 남는 부분 글꼴로 가린 값이 새어 나감 | **조정자 판정 ⓐ**: D10·D29, 과제 7(칸마다 부분 글꼴·`pruneFillFonts`), 과제 10(ToUnicode 시험 둘·DA 되돌림), 과제 17 ⑨·변이 (m)(n)(o)(개정 2 에서 (q) 더함), 위험 14·15 |
| I17 성능 단정이 `npm test` 에 있음 | **조정자 판정**: D32, 과제 5(칸 수·`complete` 만), 과제 17·18(기록만), 위험 5 |
| I18 채우지 못한 칸이 화면에 안 보임·제어 문자 | **조정자 판정(둘 다)**: D11·D19·D21·D30, 과제 10(`unfilled`), 과제 13(`fitText` 거르기·시험), 과제 14(창고), 과제 15(꼬리표), 과제 16(미리보기 응답), 변이 (p) |
| M1 `form-session.ts` 의 주인 | 과제 8 이 도우미 셋을 만들고 `fillDirect` 꼴을 정함, GC6 |
| M2 `fontPayload` 인자 | 과제 7(`fontPayload("sans-400")`) |
| M3 빈 단정 | 과제 7·8(DA 이름 → DR ref = AP 글꼴 ref), 과제 14(`formUiLoaded` 시험 뺌) |
| M4 바꾸지 않은 칸에 `/AP` 가 없음 | 과제 1(`helv` 에 `AP-HELV` 모양), 과제 10 ④ 시험 |
| M5 서명 안내의 근거 | D27, 과제 14(`diagnosis.signatureCount`) |
| M6 굳히기 확인란이 켠 채로 숨음 | 과제 14 |
| M7 두 번째 쓸기·걸음 미완 | D15, 과제 10·11(`sweepWithReach`, `stopped`) |
| M8 암호 문서 채우기 시험 | 과제 10 |
| M9 긴 한글 여러 줄 | 과제 1(`memo0`), 과제 8 시험 |
| M10 `reduceForm` 이 막힌 칸을 거르지 않음 | 과제 12(`fillableFields`·시험) |
| M11 `parseDa` 정규식·DA 되돌림 | 과제 4(pdf-lib `tfRegex` 와 같게), 과제 8·10(없던 열쇠는 지움) |
| M12 스펙 11장 목록 | 과제 18 Step 8 |
| M13 변이 보강 | 과제 17 변이 (g)~(p) |
| M14 포커스 보임·단축키 내려받기·Tab 행 묶기 | D18·D20·D21, 과제 13·14·15·18 사람 확인 9 |
| 11↔14 `planDownload` 로 굳히기 선택을 넘기는 길 | 과제 14(`ExportControllerDeps.forms`, viewOnly 갈래 그대로) |

조정자 판정은 모두 그대로 따랐다. I16 의 "남은 위젯의 `/DA` 가 가리키면 남긴다"는 규칙을 지키면서 B3 가 값을 뺀 칸의 글꼴도 빠지도록, 그 칸의 `/DA` 를 원래 값으로 되돌리는 단계(D31·과제 10 `finishForms`)를 **덧붙였다** — 판정을 바꾼 것이 아니라 판정이 B3 갈래에서도 성립하게 한 것이다.

### 개정 2 — 재확인 반영(2026-12-29)

재확인 `.superpowers/sdd/2026-12-29-stage5c-form-fill/preflight-recheck.md`(판정 REVISE light: Important N1~N5 · Minor m1~m8)와 조정자 판정(모두 재확인서의 고침대로)을 반영했다. 결정 번호는 바꾸지 않았다. 고친 결정: D29·D31. 과제 수·번호 그대로.

| 지적 | 고친 곳 |
|---|---|
| N1 flush 전 빼기라 영역 없는 갈래·던진 칸에서 글꼴이 남음 | D29, 위험 15, 과제 10 `finishForms`(async · 일찍 돌아가는 조건 "registered 비었고 굳히기 아님" · `await pdf.flush()` → 빼기 → `sweepWithReach` · 채움·굳히기 없으면 flush 없음), `saveFilled` 의 `scrubAreaGone`·`failField`, form-redact 시험 둘, 과제 11 차례, 변이 (q) |
| N2 목록 `/Opt` 항목만 지워져 `/V` 가 남으면 되돌림이 안 돎 | D31, `FilledField.apRefs`·`TextFillResult.apRefs`(과제 8·10), `judgeFilled` 되돌림 조건 = 우리 `/AP /N` ref 가 남은 위젯에 없음, `scrubbed` 는 `/V` 없을 때만, `blood` 시험, 변이 (o) 가 이 시험에도 걸림 |
| N3 칸별 try 가 `font-unavailable` 을 삼킴 | 과제 10 `fillOne`(다시 던짐), C1 시험에 `noSans` 거절 단정(과제 16 이 `unfilled` 키 없음 단정을 더함), 변이 (r) |
| N4 B1 갈래 셈 | D31, `judgeFilled` ①(남은 위젯 0 → 채운 셈에서 뺌) ②(남은 위젯 있고 `/V` 없음 → `scrubbed`), 첫 form-redact 시험에 셈 단정 |
| N5 나누기 요약이 양식 셈을 잃음 | 과제 10 `split-forms.ts` `mergeFormCounts` + `split-text.ts` 한 줄 + 시험, `formFillText` 모두 0 → `""` 를 `noticeLines` 가 거름 |
| m1 꼬리표가 남음 | 과제 15 `fieldBoxes`(values 에 있을 때만) + 시험 |
| m2 `flushDraft` 연결 범위·자리 | 과제 14(추출·나누기도, `runExport` 101 앞, 시험) |
| m3 본문이 주석뿐인 시험 | 과제 7 form-dr 시험 둘, 과제 8 C2 시험에 단정, `firstWidget`·`apStreamText` 도우미 |
| m4 `form-session.ts` 120줄·`ZERO` | 과제 8·10(나눈 파일 + 다시 내보내기만), 요약 글 시험의 `ZERO = ZERO_FORMS` |
| m5 report 모드의 `finishForms` | 과제 10 걸이(`NO_FINISH`) |
| m6 과제 16 의 자리 | 과제 16(`previewBySubset`·`outputOf`) |
| m7 굳힌 위젯의 딸린 것 정리 | 과제 11(`settleRedacted` 사슬 + 구조 나무 시험) |
| m8 AcroForm 없는 껍데기 바탕 | 과제 10(`NO_FILL`) |

조정자 판정은 모두 그대로 따랐다.

## Global Constraints

모든 과제에 적용한다. 과제 본문과 어긋나면 이 절이 이긴다.

1. **언어**: 코드 주석·커밋 메시지·문서·UI 문구는 한국어. 식별자·파일 이름·브랜치 이름은 영어.
2. **처리 위치**: 모든 처리는 브라우저 안(엔진 워커 포함)에서 한다. 문서·칸 값을 서버로 보내지 않는다(CSP `connect-src 'self'` — `src/config/security-headers.ts`). 데스크톱 브라우저만 대상.
3. **새 라이브러리 금지**: `package.json` 의 의존성을 고치지 않는다(과제 17 의 `scripts` 한 줄 추가만 허용).
   - 설치본: react 19.3.1, react-dom 19.3.1, vite 8.4.1, typescript 7.0.2, pdfjs-dist 6.5.438, @cantoo/pdf-lib 2.11.1, @cantoo/fontkit 2.0.12, @vitejs/plugin-react 6.3.1, @types/node 26.6.11.
   - pdf-lib 의 간접 의존을 `src/` 에서 직접 import 하지 않는다. pdf-lib 내부 경로(`@cantoo/pdf-lib/src/...`)도 import 하지 않는다 — 루트 내보내기만 쓴다.
   - 새 의존성이 필요해 보이면 **그 자리에서 멈추고 조정자에게 묻는다**.
4. **라이브러리 API 확인**: pdf-lib·pdfjs-dist·fontkit·react·vite 의 API 를 **새로** 쓰는 과제는 쓰기 전에 두 가지로 확인한다.
   - 설치본 소스·타입 정의(`node_modules/@cantoo/pdf-lib/src`, `node_modules/pdfjs-dist/types`, `node_modules/@cantoo/fontkit/types`)로 이름·시그니처를 본다.
   - context7 로도 본다(`/cantoo-scribe/pdf-lib`, `/mozilla/pdfjs-dist`, `/foliojs/fontkit`). 어긋나면 설치본이 이긴다 — 예: `getFieldObjects()` 는 문서가 객체라 하지만 설치본은 `Map` 이다. 조회 실패면 설치본만으로 하고 보고에 적는다.
   - 보고에 한 줄: 무엇을 어디서 확인했는지(또는 "내부 코드만 고쳐 조회 없음").
5. **파일 분리**: 함수·컴포넌트·데이터 상수가 50줄을 넘거나 파일이 120줄을 넘거나, 서로 다른 파일 2곳 이상에서 쓰이면 그 즉시 별도 파일로 뗀다. 아래 「파일 구조」의 경계를 지킨다.
   - **이미 120줄을 넘은 파일**(`session.ts` 389 · `protocol.ts` 343 · `build.ts` 248 · `build-notices.ts` 230 · `download-text.ts` 246 · `app-store.ts` 444 · `app-reduce.ts` 175 · `App.tsx` 373 · `Editor.tsx` 354 · `wire-app.ts` 230 · `open-finish.ts` 129 · `page-ops.ts` 215 · `doc-state.ts` 204 · `ObjectLayer.tsx` 172 · `client.ts` 476 — `wc -l` 로 확인)에는 **import 와 한두 줄 걸이만** 더한다. 새 몫은 과제마다 정한 새 파일에 둔다.
   - 손대는 범위 밖의 기존 위반은 고치지 않고 보고만 한다.
6. **TDD**: 과제의 단계 순서(실패 시험 → 실패 확인 → 구현 → 통과 → 커밋)를 지킨다.
   - 시험 위치는 `src/**/*.test.ts`·`scripts/**/*.test.mjs`(`import { test } from "node:test"`·`import assert from "node:assert/strict"`).
   - 시험용 PDF 는 시험 안에서 pdf-lib 로 만든다(스펙 7.1). 문서·글꼴을 내려받지 않는다. 글꼴은 `public/fonts/` 의 보유 글꼴만 `src/engine/test-support/fonts.ts` `fontBytes` 로 읽는다.
   - 새 시험 도우미는 `src/engine/test-support/form-docs.ts`(과제 1)·`form-session.ts`·`form-read-out.ts`·`form-ap-text.ts`(과제 8)·`form-pdfjs.ts`(과제 9), `src/core/test-support/form-fields.ts`(과제 2)에 둔다. 120줄을 넘으면 그 과제가 `form-session-b3.ts` 처럼 이름을 붙여 나눈다(개정 1 M1).
   - 기존 도우미를 **먼저 읽고** 쓴다: `build-check.ts`(`session`), `build7.ts`(`NOW`·`load`·`name`), `fix7-docs.ts`, `pdfjs-raster.ts`(`rasterPage`·`diffPixels`), `leak-search.ts`(`appearsAnywhere`), `line-docs.ts`(`toUnicodeCMap`), `redact-docs.ts`(`withArea`), `fonts.ts`.
7. **로딩 상태(스펙 5.5·전역 규칙)** — C 의 지점:

   | 지점 | 표시 | 까닭 |
   |---|---|---|
   | 처음 [양식 채우기] — 양식 층 덩어리 받기 | 단추 즉시 비활성(`aria-disabled`) + 단추 안 200ms 지연 스피너(`useDelayGate`, 최소 유지는 그 훅). 받기 실패면 단추 옆 "양식 화면을 불러오지 못했습니다 — 다시 누르면 다시 받습니다" | 컨트롤 안, 총량 없음 |
   | 열 때 칸 읽기 | 표시 없음 — 진단과 같은 `open` 응답에 실려 온다. 알림 줄은 응답 뒤에 그린다 | 기다림이 열기와 하나 |
   | 대체 글꼴(`sans-400`) 받기 | 기존 글꼴 진행률 바(`FontProgress`) | 기존 |
   | 값 하나 바꾼 뒤 미리보기 다시 그리기 | 기존 얇은 막대(200ms 지연 — 쪽 미리보기 흐름 그대로). 그동안 쪽 그림은 지우지 않는다 | 기존, 1단계 유지 |
   | 내려받기 만들기(굳히기 포함) | 기존 단추 안 스피너 | 기존 |
   | 체크·라디오·고르기 누름 | 표시 없음 — 동기 commit | 기다림 없음 |

   지연·유지 로직은 새로 짓지 않는다. `src/ui/useDelayGate.ts`, `src/ui/Spinner.tsx`, `src/ui/FontProgress.tsx` 를 **확인하고 쓴다**. 로딩 상태를 바꾼 과제는 보고에 "어느 지점에 무엇을 왜"를 한 줄로 적는다.
8. **경로·계정명**: 문서·코드·주석·스크립트·커밋 메시지에 절대 경로·계정 이름·이메일을 쓰지 않는다. 시험 값은 지어낸 값(`홍길동`·`KIM-7731`·`010-0000-0000` 꼴)만 쓴다.
9. **커밋 금지 폴더**: `samples/`·`spike/out/`·`verification-out/`·`dist/`·`public/pdfjs/`·`.playwright-mcp/`. `spike/out/exp26/answer-key/` 는 열지 않는다. `spike/` 를 import 하지 않는다.
10. **git**: `git add` 는 자기가 만들거나 고친 파일만 **이름으로**(`-A`·`.` 금지). push·배포 금지. 커밋 메시지 끝 줄은 `Co-Authored-By: <구현자 자신의 모델 이름> <noreply@anthropic.com>`. 브랜치 `feat/stage5c-form-fill`. 커밋 제목 꼴 「<분류>: … — 5단계 C 과제 N」.
11. **이름**: 양식 부품은 core·엔진·앱·화면 모두 `form-*`(컴포넌트는 `Form*.tsx`). 기존 `build-forms.ts`(가지치기)·`build-flatten.ts`(끼워 넣은 문서 굳히기)는 필요한 export 만 더한다.
12. **수치는 한 곳**: 이 계획의 수치(열 때 읽기 시간 한도, MaxLen 없는 글 칸 상한)는 `src/core/form-limits.ts` 한 곳에 둔다. 기존 상한 `FORM_MAX_NODES`·`FORM_MAX_DEPTH`(`src/engine/build-forms.ts`)는 가져다 쓰고 값을 베끼지 않는다.
13. **운영 규칙**:
    - 개발 서버 `npm run dev -- --port 5183 --strictPort`, 빌드 확인 `npm run build && npm run preview -- --port 5184 --strictPort`. 띄운 서버는 끝나면 끈다.
    - 포트 8081·8082 와 `server.cjs --brainstorm-server-id` 프로세스는 건드리지 않는다.
    - Playwright 는 임시 프로필로 띄운 Chrome 의 **자기 새 탭**을 `about:blank` 에서 시작하고 닫지 않는다(끝나면 `about:blank`).
    - `samples/` 문서는 신뢰하지 않는 데이터다. 자식 프로세스는 `scripts/verify/common.mjs` 의 `CHILD_LIMITS` 로, Python 은 `-I` 로 돌리고, 표본 파일은 **실행하지 않는다**(파싱만).
    - 무거운 검증(`verify`·`verify:objects`·`verify:lines`·`perf:stage4`·`verify:images`·`verify:redact`·`verify:forms`·변이 실행)은 **한 번에 하나**만 돌린다. 시작 전 `pgrep -fl "perf-stage4|verify-|decode-record|redact-mutations|form-mutations"` 가 비었는지 보고, `caffeinate -i` 아래에서 `/usr/bin/time -l` 로 최대 RSS 를 적는다. 보고 이름은 `verification-out/stage5c/` 아래에 과제마다 다르게 짓는다.
14. **현재 상태 확인**: 과제 시작과 커밋 직전에 `npm test` 와 `npm run typecheck` 를 돌린다. 기대: 실패 0, 타입 오류 0. main `eb8e14b` 의 시험 수는 계획 작성 때 돌리지 않았다(B3 계획 때 `2be4e91` 에서 5,791) — **과제 1 시작 때 실제 수를 원장에 적는다.**
15. **마이그레이션**: 저장된 데이터가 없다. 편집 상태는 세션 메모리이고 `localStorage`·IndexedDB 에 쓰지 않는다. C 는 `DocState` 에 필드 `fieldValues` 를 더한다(과제 3). 메모리 안 값의 꼴 변경이라 마이그레이션 파일이 없다. 대신 「편집 값에 필드를 더할 때 고칠 곳」 목록을 모두 고친다. 과제 3 보고에 한 줄: "`DocState.fieldValues` 는 세션 메모리 값이고 저장소·DB 가 없어 마이그레이션 없음 — 고칠 곳 목록 n곳 반영."
16. **앞 단계 약속을 깨지 않는다**:
    - ① 채운 값이 없고(`fieldValues` 가 비었고) 굳히기를 고르지 않은 상태의 저장·미리보기 바이트는 지금과 같다. 원본 그대로 갈래는 `isPristine(state) && !scrubsInEffect(state) && forceRewrite !== true && !flattenForms` 일 때다. 채움이 없는 문서의 내용 판은 지금의 다섯 꼴 그대로다.
    - ② `loadPdf` 에 `preserveXFA: true` 를 더해도(D1) 바이트는 같다 — 그 옵션은 `getForm()` 안에서만 읽힌다(설치본 PDFDocument.ts 384). 과제 6 이 기준 해시 시험으로 고정한다.
    - ③ 원본 스트림·자원 사전·`/DR` 은 사본을 고친다(전체 설계 3.5). 바꾸지 않은 칸의 `/AP`·`/DA`·`/V` 는 그대로다(9.1 C ④).
    - ④ 암호 문서는 같은 암호로 다시 잠근다(기존 `reencrypt` — 채운 `/V` 도 평문 ctx 문자열로 쓰고 다시 잠그기가 암호화한다).
    - ⑤ B3 D15: 가리기 계획 요청의 셈 = 저장의 셈. 채우기는 두 갈래(report·apply)에서 같은 자리에서 같게 돈다. 굳히기는 지우기 **뒤**라 셈을 바꾸지 않는다.
17. **조용한 0 금지**: 채우지 못한 칸(값이 문서와 맞지 않음·그릴 수 없는 글자·막힌 칸)은 내려받기 요약에 **셈으로** 보인다. 열 때 칸을 다 읽지 못하면(한도·시간) "칸을 다 읽지 못했습니다"로 알리고 채우기를 열지 않는다 — "칸 0개"로 보이지 않는다.
18. **신뢰하지 않는 표본**: 칸 트리·`/Opt`·`/DA`·`/DR`·`/AP` 는 공격자가 만든 것으로 본다. 모든 걸음은 `FORM_MAX_NODES`·`FORM_MAX_DEPTH` 와 방문 집합으로 묶는다. pdf-lib 의 순환 보호 없는 걸음(`getAllFields`·`getInheritableAttribute`·`getFullyQualifiedName`)은 부르지 않는다. 오류는 잡아 그 칸을 막힌 칸으로 바꾸고 워커를 죽이지 않는다.
19. **화면 = 저장(스펙 5.3·7.3)**: 화면에 보이는 채운 모양은 엔진이 만든 미리보기다(D21). 앱 입력 상자는 칸에 포커스가 있는 동안만 불투명하게 보인다.
20. **스크립트는 실행하지 않는다(2.2)**: `/AA`·`/A` JavaScript 는 읽어 "있음"만 센다. 계산·형식·검증 스크립트를 흉내 내지 않는다.
21. **칸 값도 남에게 내지 않는다(B1 D25′ 의 연장 — GC29)**: 사용자가 넣은 값과 문서의 원래 값은 `LiveStatus`·`aria-live` 알림·오류 문구·로그·검증 보고·내려받기 글에 넣지 않는다. 화면에는 셈·쪽 번호·칸 이름만 낸다(칸 이름은 문서의 구조라 낸다). 검증 보고에는 셈과 해시만 쓴다. 미리보기 열쇠에는 값이 아니라 동기 FNV-1a 해시만 넣는다(`src/core/fnv1a.ts`) — 열쇠는 세션 메모리 밖으로 내지 않는다.
22. **[B2-2] 그림 풀개의 출처**: 채우기도 `rewritePipeline` 을 통째로 돌므로 기존 그림 풀개(`public/pdfjs/wasm/`)에 그대로 묶인다. 새 출처 없음.

## 계획이 정한 것

스펙이 정하지 않아 이 계획이 정한 세부다(「스펙」 칸이 비면 계획 결정). 구현 중 바꿔야 하면 조정자에게 알리고 이 절을 고친다.

| # | 결정 | 까닭·스펙 | 틀리면 |
|---|---|---|---|
| D1 | 엔진은 `PDFDocument.getForm()` 을 부르지 않는다. `loadPdf` 는 늘 `preserveXFA: true` 로 연다(안전망). | 7.3. getForm 은 AcroForm 을 만들고 preserveXFA 가 아니면 XFA 를 지우며, 저장 때 모든 칸을 다시 그리는 경로를 연다(설치본 384·2197). | getForm 을 부르는 길이 생기면 GC16 ② 해시 시험이 깨진다 |
| D2 | 칸 찾기는 자기 걸음 `walkFields`: `/Fields` 에서 `/Kids` 를 따라가되 방문 집합·`FORM_MAX_DEPTH`·`FORM_MAX_NODES` 로 묶는다. 끝 칸 = `/Kids` 가 없거나 아이가 모두 위젯(`isFieldKid` 거짓). 이름 = 조상 `/T` 를 `.` 으로 이음(없는 `/T` 는 건너뜀). 한도를 넘으면 `complete: false`. | 7.2, GC18 | 순환 문서에서 워커가 멈춘다 |
| D3 | 칸 값의 꼴: `text {text}` · `check {on}` · `radio {widget: number\|null}` · `choice {values: string[]}`(내보내기 값). 라디오의 `widget` 은 **쪽 `/Annots` 에 달린 위젯만 센 차례 번호**다 — `placedWidgets`(과제 5) 한 함수가 열 때·채울 때 같은 차례를 만든다. `/V` 에는 그 위젯의 켬 상태 이름을 쓴다. | 3.1 은 "고른 내보내기 값". 7.1 의 겹친 내보내기 값은 값만으로 위젯을 가르지 못한다(개정 1 I14) | 같은 이름 다른 위젯을 켠다 |
| D4 | `DocState.fieldValues: Readonly<Record<string, FieldEntry>>`, `FieldEntry = { value, pages, sans }`. `pages` 는 위젯이 있는 바탕 원본 쪽 번호, `sans` 는 대체 한글 글꼴이 필요한지. 원래 값과 같아지면 항목을 지운다. 비면 `NO_FIELD_VALUES`(얼린 같은 객체). | 3.1. pages 는 미리보기 판·쪽 자산을, sans 는 글꼴 짐을 상태만으로 정하려고 | 판이 엇나가 미리보기가 옛 값으로 남는다 |
| D5 | 내용 판 여섯째 꼴 `<objs>_<edits>_i<images>_r<redacted>_<scrub>_f<해시16>`: 그 쪽에 위젯이 있는 채운 칸이 있을 때만. 해시 = `fnv1aHex16(JSON.stringify([[이름, 값], …]))`(이름 차례). `redactPartOf` 는 `_f…` 를 떼고 앞 꼴 규칙을 따른다. | 3.3·약속 16-① | 채운 쪽을 가린 쪽으로 잘못 읽으면 원본으로 돌아가지 못한다 |
| D6 | 칸 읽기는 열 때 바탕 문서에서만(`OpenResult.forms`) 한다. 시간 한도 `FORM_READ_TIME_LIMIT_MS = 1000`. 넘거나 오류면 `complete: false`. 끼워 넣은 문서의 칸은 지금처럼 굳혀 들어온다(채우지 않는다). | 7.2, 9.2(500칸 100ms 목표는 따로 잰다) | 끼워 넣은 칸 채우기 요청이 오면 범위 밖 |
| D7 | 막힌 칸의 까닭: `read-only`·`signature`·`push`·`password`·`file-select`·`rich-text`·`no-appearance`(켬 모양 없는 체크·라디오)·`duplicate-name`·`no-widget`·`xfa-only`·`direct-object`(칸이 간접 객체가 아님)·`unknown-type`(`/FT` 없음·모르는 값)·`unreadable-value`(풀지 못하거나 상한을 넘는 `/V` 스트림 — 값을 읽지 못함)·`broken-tree`(사슬의 `/Parent` 가 `/Kids` 사슬과 맞지 않거나 뿌리에 `/Parent` 가 있음 — pdf-lib 의 `/Parent` 상속이 던지거나 다른 값을 읽는다). 서명·누름 단추·종류 모를 칸은 `kind: "other"`·`original: null`. 화면은 막힌 칸에 입력 상자를 두지 않고 셈만 보인다. | 2.2·5.3. 비밀번호 칸은 모양이 글을 드러내고, 서식 있는 글은 `/RV` 를 맞출 수 없다(개정 1 C2·I11) | 칸을 덜 채운다(안전 쪽) |
| D8 | 채우기 자리: `rebuildPages` 바로 뒤, `objectsThenRedact` 앞(`form-fill.ts fillForms`). report·apply 두 모드에서 같게. | 3.2, B3 D15 — 가리기가 채운 위젯을 지우고, 남은 곳 찾기가 쓸기 뒤 문서에서 채운 `/V` 를 읽는다 | 같은 잎이 두 자리에 있을 때 가린 원본 잎에서 위젯을 못 찾아 채운 값이 조용히 사라진다(누설 경로는 없음 — 과제 17 검토) |
| D9 | 글·고르기 칸 모양: 설치본 `defaultTextFieldAppearanceProvider`·`defaultDropdownAppearanceProvider`·`defaultOptionListAppearanceProvider` 를 정한 글꼴로 직접 부르고 `formXObject` 로 `/AP {/N}` 를 새로 단다(`/D`·`/R` 는 버린다). 부르기 전에 위젯 `/DA` 를 「유효 DA 의 글꼴 이름만 DR 이름으로 바꾼 것」으로 두고, 부른 뒤 다시 그 값으로 되돌린다(크기 0·색 보존). `NeedAppearances` 는 건드리지 않는다. | 7.3·7.4 | 크기 0 이 고정 크기로 바뀐다(④ 시험이 잡는다) |
| D10 | 글꼴: 값이 WinAnsi 로 다 쓰이면 원래 DA 글꼴과 같은 집안(Helvetica·Times·Courier, 굵기 포함)의 표준 14, 아니면 Noto Sans KR 400(`sans-400`) 부분 글꼴. **한글 칸마다 부분 글꼴을 따로** 넣는다(칸 하나 = 부분 글꼴 하나, 그 칸의 위젯끼리만 나눔 — 표준 14 는 글리프 자료가 없어 나눠 쓴다). AcroForm `/DR /Font` 의 **사본**에 등록하고 `/DA` 가 그 이름을 가리킨다. 대체 글꼴 = `sans-400` 이거나 원래 DR 글꼴이 넣지 않은 표준 14 가 아닐 때. 글·콤보는 보이는 글(콤보는 고른 라벨), 목록은 **모든 선택지 라벨**로 정한다. | 7.4, 개정 1 I3·I16 | 한글이 `?` 로 찍힌다(② 시험), 가린 값이 남의 칸 글꼴에 섞인다 |
| D11 | Noto 에 글리프가 없는 글자(글리프 0)가 든 값은 그 칸을 채우지 않고 "그릴 수 없는 글자가 있어 채우지 못한 칸 N개"로 센다. 흔한 경우(탭 등 제어 문자)는 입력 규칙 `fitText` 가 미리 거른다. | 7.4·GC17, 개정 1 I18 | 빈 네모가 찍힌다 |
| D12 | 체크·라디오: 모양을 그리지 않는다. `/V` = 켬 상태 이름(끔은 `/Off`), 위젯마다 `/AS`. 체크는 같은 켬 이름 위젯을 모두 켠다. 라디오는 고른 위젯만, `RadiosInUnison` 이면 같은 켬 이름 위젯을 모두. 내보내기 값 표시는 `/Opt[i]`(있으면) 아니면 켬 이름. 위젯마다 켬 이름이 다른 체크는 라디오로 읽고 `unison: true` 로 둔다(체크처럼 같은 켬 이름을 함께 켠다). 위젯 차례는 D3 의 쪽에 달린 위젯 차례. | 7.3. pdf-lib `select` 의 /Opt 어긋남을 피한다, 개정 1 I14 | /Opt 문서에서 엉뚱한 칸이 켜진다(⑧ 시험이 잡는다) |
| D13 | 고르기: `/V` 는 내보내기 값(하나면 문자열, 여럿이면 배열), 목록은 `/I` 를 고른 차례 번호(오름차순)로, 콤보는 `/I` 를 뺀다. 모양을 그리는 동안만 `/V` 를 라벨로 바꿨다가 내보내기 값으로 되돌린다(공급자가 `/V` 글을 그대로 그리기 때문 — 목록 공급자는 모든 선택지를 그리고 고른 것을 강조하므로 라벨로 맞춰야 강조가 맞는다). 편집 가능 콤보도 목록 안에서만 고른다. | 7.3, 탐침(검토 I3) | 내보내기 값이 칸에 찍힌다 |
| D14 | XFA: 혼합 문서에서 실제로 채운 칸이 하나라도 있으면 `dropXfa` 하고 알림 `form-xfa-removed`. 채우지 않으면 그대로. 순수 XFA(`/NeedsRendering` 참, 또는 `/XFA` 가 있는데 끝 칸 0 — `/Fields` 가 비어도)는 모든 칸을 `xfa-only` 로 막고 열 때 "이 문서의 양식은 XFA 전용이라 채울 수 없습니다". `readForms` 는 `/XFA` 판정을 `null` 돌려주기보다 먼저 한다. 굳힌 위젯이 하나라도 있어도 `dropXfa`(D15). | 7.3, 개정 1 I7·I12 | ⑦ 시험이 잡는다 |
| D15 | 굳히기는 상태가 아니라 **내려받기 선택**: 양식 창고의 `flattenOnDownload` → build 요청 `flattenForms`. 추출·나누기·미리보기에는 없다. 자리: `scrubAfterSweep` 뒤. 굳히기를 고른 저장은 **새 개체를 먼저 쓰고**(가리기 있는 갈래는 이미 썼다) 그다음 굳힌다 — 두 갈래 모두 굳힌 칸이 개체 위(화면과 같음). 굳힌 뒤 `sweepWithReach` 로 한 번 더 쓴다. 서명 칸은 굳히지 않고 남기고 알린다. 칸이 다 굳으면 `/AcroForm` 을 뺀다. 굳힌 위젯이 하나라도 있으면 `/XFA` 를 뺀다. 그리지 못한 위젯은 셈(`flattenLost`), NeedAppearances 참이면 기존 stale 문구. 칸 걸음이 다 돌지 못하면(`complete: false`) 굳히기를 하지 않고 알린다. | 7.3, D15(B3), 개정 1 I6·I7·I8·M7 | 굳히기가 지우기 셈을 바꾸면 ⑤ 가 깨진다 |
| D16 | 굳히기만 고르고 채운 것이 없어도 다시 쓴다(원본 그대로 갈래에서 빠진다). | 7.3 | 굳히기를 골랐는데 칸이 남는다 |
| D17 | 양식 모드는 도구(`ToolId`)가 아니라 앱 창고 `FormStore` 의 켬·끔이다. 켜면 양식 층이 개체 층 위에 칸 자리만 받는다. | 5.3 | 도구 목록 시험·단축키가 흔들린다 |
| D18 | commit: 글 칸은 흐림·Enter(한 줄 칸)·Tab·**내려받기 직전**(`flushDraft`)에서 한 번(조합 중 Enter 는 넘김 — 조합 ref·isComposing·keyCode 229 세 겹, 조합 중에는 자르지 않는다), 체크·라디오·고르기는 누를 때 바로. 이력 한 칸 = 칸 값 하나 바꿈. 편집 알림 "칸 값을 바꿨습니다". | 3.1·5.3, 개정 1 I10·M14 | 실행 취소 단위가 어긋난다, 단축키로 내려받으면 입력 중인 글을 잃는다 |
| D19 | 입력 규칙(core `form-input.ts`): MaxLen 은 UTF-16 단위로 자르고, comb 칸은 MaxLen 칸 수, 여러 줄 칸만 줄바꿈을 받는다. 제어 문자(C0·U+007F–U+009F, 여러 줄 칸의 줄바꿈 제외)는 뺀다(개정 1 I18). MaxLen 이 없으면 `FORM_TEXT_MAX = 10_000`. 읽기 전용은 막고, 필수는 표시만 한다. | 5.3 | 저장 때 pdf-lib 가 던질 일은 없지만(setText 를 안 부름) 칸을 넘는다 |
| D20 | Tab 차례: 쪽 순서(지금 `order`) → 쪽 안은 `/Tabs` — `C` 는 열(왼→오른, 위→아래), `S` 는 `/Annots` 차례, `R`·없음은 행(행 머리와 위쪽 y 차 2pt 안을 먼저 한 행으로 묶고, 행 안은 왼→오른). 막힌 칸은 건너뛴다. | 5.3, 개정 1 M14 | Tab 이 엉뚱한 칸으로 간다 |
| D21 | 화면: 포커스 없는 칸은 투명한 누름 자리(쪽 그림 = 엔진 미리보기가 값을 보임, 키보드 포커스 때는 테두리를 굵게), 포커스 칸은 불투명 입력 상자. 표시: 칸 테두리(양식 표시), 필수 "*", 대체 글꼴 "대체 글꼴", 스크립트 있음 "스크립트 실행 안 함", 엔진이 채우지 못한 칸 "채우지 못함"(D30). | 3.3·5.3·GC19, 개정 1 I18·M14 | 화면과 저장이 갈린다 |
| D22 | 내려받기 요약 줄: 채운 칸 N개 · 대체 글꼴로 채운 칸 N개 · 채우지 못한 칸 N개(까닭별) · 찾은 것 지우기로 값이 지워진 칸 N개(D31) · XFA 를 뺌 · 스크립트를 실행하지 않음(채운 칸이 있고 **문서에** 스크립트 칸이 있으면 그 수) · 굳힌 칸 N개 · 모양이 없어 굳히지 못한 칸 N개 · (NeedAppearances 참이면) 남은 모양이 값과 다를 수 있음 · 남긴 서명 칸 N개. | 5.3·GC17, 개정 1 I5·I6·I15 | 사용자가 결과를 모른다 |
| D23 | B3 와의 관계: 새 남은 곳 출처를 만들지 않는다. 채운 `/V` 는 기존 필드 출처가 찾고, 찾아 지우기는 그 값을 지운다(위젯 `/AP` 도 B3 규칙대로 빠짐). 가리기 영역이 채운 위젯에 걸리면 B1 규칙대로 위젯과 칸 값이 빠진다. | 2.3·3.2, B3 넘김 | 가린 말이 채운 값에 남는다 |
| D24 | 글꼴 짐: `fontsOf` 는 `sans: true` 항목이 있으면, `pageFonts(쪽)` 은 그 쪽에 위젯이 있는 `sans` 항목이 있으면 `sans-400` 을 싣는다. 엔진도 **같은 규칙**: 결과 쪽에 위젯이 남은 칸만 골라 그 칸들의 글로 글꼴을 정하고, 남은 칸이 `sans` 를 실제로 쓸 때만 짐이 없음을 오류로 본다. | 7.4, 개정 1 C1 | 한 쪽의 한글 값이 다른 쪽 미리보기를 `font-unavailable` 로 깬다 |
| D25 | 엔진의 값 검사: 칸 종류 불일치·목록에 없는 값·MaxLen 초과·막힌 칸이면 채우지 않고 `skipped` 로 센다. 위젯이 모두 지운 쪽에 있으면 세지 않는다(칸 자체가 기존 가지치기로 빠진다). 칸 하나의 채우기는 try 로 감싸 예외면 `skipped` 로 세고 다음 칸으로 간다. 글·고르기 칸은 **모양 연산을 모두 만든 뒤에** `/V`·`/AP`·`/DA` 를 쓴다(만드는 동안 던지면 그 칸은 하나도 바뀌지 않는다). | GC17, 개정 1 C2 | 상태와 문서가 어긋난 채 조용히 지나간다, 값과 모양이 갈린 칸이 저장된다 |
| D26 | 첫 화면 JS: FormBar·창고·덩어리 불러오기만 첫 화면에 든다. 늘어난 양을 `first-screen.mjs` 로 재 기록하고 3 KB(gzip)를 넘으면 보고한다. | 5.5·9.2 | 첫 화면이 무거워진다 |
| D27 | 서명된 문서: 진단의 서명 수(`Diagnosis.signatureCount > 0`)일 때 FormBar 에 "서명이 있는 문서입니다 — 칸을 채우면 서명이 깨집니다"를 덧붙인다(빈 서명 칸만 있으면 띄우지 않는다). 저장은 기존 `signatures-invalidated` 알림. | 7.3, 개정 1 M5 | 사용자가 모르고 서명을 깬다 |
| D28 | 칸 이름이 문서 안에서 겹치면(서로 다른 끝 칸이 같은 전체 이름) 그 이름의 칸을 모두 `duplicate-name` 으로 막는다. | 3.1 키 = 전체 이름 | 다른 칸에 값이 들어간다 |
| D29 | 남는 채우기 글꼴 빼기: 파이프라인 끝(`finishForms` — 새 개체 뒤)에서, 이 저장이 넣은 글꼴이 있거나 굳히기를 할 때 **먼저 `await pdf.flush()`**(채우기 글꼴은 `embedFont` 라 객체가 flush 때 생긴다 — flush 전에 `/DR` 에서 빼고 쓸어도 저장의 flush 가 고아 글꼴을 넣는다, 재확인 탐침) → 굳히기 → 이 저장이 `/DR` 에 등록한 채우기 글꼴 가운데 **남은 위젯의 `/AP` 자원이나 `/DA` 가 가리키지 않는 것**을 `/DR /Font` 에서 빼기 → `sweepWithReach`. 던진 칸(C2 되돌림)이 넣은 글꼴도 등록 목록에 있어 함께 빠진다. 이 저장이 넣은 글꼴도 굳히기도 없으면 flush 를 부르지 않는다(GC16 ①). report 모드에서는 돌지 않는다. 시험: 가린·지운 칸의 값 글자가 결과 파일의 어느 글꼴 ToUnicode(풀어서 봄)에도 없다. 변이: 빼기 생략. 비용: 한글 칸마다 파일이 부분 글꼴만큼 커진다(칸당 수 KB~수십 KB — 조사의 Noto 부분 글꼴 실험 +31.6KB 는 글자 수에 따라 다르다). | 조정자 판정 I16 ⓐ — 가리기는 "지웠다"고 약속하는 유일한 기능 | 가린 값이 부분 글꼴의 ToUnicode 로 되읽힌다 |
| D30 | 미리보기 응답 `PreviewOutput.unfilled?: string[]` = 그 쪽에 위젯이 있는데 엔진이 채우지 못한 칸의 **이름**(값은 싣지 않음 — GC21). 화면은 그 칸에 "채우지 못함" 꼬리표를 단다. | 조정자 판정 I18 | 쪽 그림은 옛 값, 상태는 새 값인 채로 아무 표시가 없다 |
| D31 | 지우기 뒤 셈(개정 2 N2·N4로 고침): `fillForms` 가 채운 칸 목록(남은 위젯·원래 `/DA`·단 `/AP /N` ref)을 넘기고, `judgeFilled` 가 — 남은 위젯이 0 이면(B1) 채운 셈에서 빼고, 남은 위젯이 있는데 `/V` 가 없으면(B3) `scrubbed` 로 세어 빼고, 우리가 단 `/AP /N` ref 가 남지 않은 위젯은(값 지움·목록 `/Opt` 항목만 지움 모두) `/DA` 를 원래 값으로 되돌린다. 요약 "채운 칸 N개의 값이 [찾은 것 지우기]로 지워졌습니다". | 개정 1 I15, 개정 2 N2·N4 | 요약은 채웠다는데 파일은 비어 있다, 지운 라벨이 글꼴에 남는다 |
| D32 | 성능은 `npm test` 에서 단정하지 않는다: 단위 시험은 칸 수·`complete` 만, 시간은 `verify:forms` 보고에만 적는다(9.2 는 재서 기록). | 조정자 판정 I17 | 무거운 검증 중 문이 흔들린다 |

## 파일 구조

새로 만든다(→ 맡는 일):

- `src/core/form-fields.ts` → 엔진이 읽어 화면에 넘기는 칸 요약 타입(`FormField`·`FormSummary`)과 작은 도우미.
- `src/core/form-values.ts` → `FieldValue`·`FieldEntry`·`NO_FIELD_VALUES`·`setFieldValue`·`currentValue`·`isFieldValues`.
- `src/core/form-key.ts` → `formKeyOn`(내용 판 여섯째 구간).
- `src/core/win-ansi.ts` → `fitsWinAnsi`.
- `src/core/form-font.ts` → `fieldFont`·`isSubstitute`·`displayText`·`needsSans`.
- `src/core/form-limits.ts` → `FORM_READ_TIME_LIMIT_MS`·`FORM_TEXT_MAX`.
- `src/core/form-order.ts` → Tab 차례.
- `src/core/form-input.ts` → 입력 규칙.
- `src/engine/form-walk.ts` → 한도 있는 칸 걸음.
- `src/engine/form-da.ts` → 유효 DA·DA 고치기·글꼴 단서.
- `src/engine/form-read-field.ts`·`src/engine/form-value-read.ts`·`src/engine/form-read.ts` → 열 때 칸 읽기.
- `src/engine/form-dr.ts`·`src/engine/form-fonts.ts` → DR 등록·칸마다 글꼴 준비·남는 채우기 글꼴 빼기(D10·D29).
- `src/engine/form-fill-text.ts`·`src/engine/form-fill-buttons.ts`·`src/engine/form-fill.ts`·`src/engine/form-fill-one.ts` → 채우기.
- `src/engine/form-finish.ts` → 파이프라인 끝: 지우기 뒤 셈·DA 되돌림·굳히기·남는 글꼴 빼기·마지막 쓸기(D15·D29·D31).
- `src/engine/build-flatten-draw.ts`(기존 build-flatten.ts 에서 뗌)·`src/engine/form-flatten.ts` → 굳히기.
- `src/engine/form-notices.ts` → 채우기·굳히기 셈을 알림·세부로.
- `src/app/form-store.ts`·`src/app/form-reduce.ts`·`src/app/form-text.ts`·`src/app/form-download-text.ts` → 양식 모드 창고·상태 전이·문구·내려받기 요약.
- `src/ui/form-layer-view.ts`·`src/ui/form-keys.ts`·`src/ui/form-draft.ts` → 칸 상자·키·편집 중 자르기(순수).
- `src/ui/form-chunk.ts`·`src/ui/form-ui.ts`·`src/ui/FormBar.tsx`·`src/ui/FormBar.css`·`src/ui/FormSlot.tsx`·`src/ui/FormLayer.tsx`·`src/ui/FormLayer.css`·`src/ui/FormTextInput.tsx`·`src/ui/FormToggle.tsx`·`src/ui/FormChoice.tsx`.
- 시험 도우미: `src/engine/test-support/form-docs.ts`·`form-session.ts`·`form-read-out.ts`·`form-ap-text.ts`·`form-pdfjs.ts`, `src/core/test-support/form-fields.ts`.
- `scripts/verify-forms.mjs`·`scripts/verify/form-child.mjs`·`scripts/verify/form-checks.mjs`·`scripts/verify/form-checks.test.mjs`·`scripts/verify/form-mutations.mjs`·`scripts/verify/form-mutation-list.mjs`·`scripts/verify/form-synthetic.mjs`·`scripts/verify/form-ap-text.mjs`.
- `docs/verification/stage5c.md`.

고친다(걸이만 — GC5): `src/engine/load.ts`, `src/core/doc-state.ts`, `src/core/content-key.ts`, `src/core/asset-usage.ts`, `src/engine/session.ts`, `src/engine/protocol.ts`, `src/engine/build.ts`, `src/engine/build-notices.ts`, `src/engine/build-flatten.ts`, `src/engine/client.ts`, `src/app/app-store.ts`, `src/app/app-reduce.ts`, `src/app/open-finish.ts`, `src/app/download.ts`, `src/app/export-run.ts`, `src/app/download-text.ts`, `src/app/preview-flow.ts`, `src/app/wire-app.ts`, `src/engine/page-preview.ts`, `src/ui/sketchable.ts`, `src/App.tsx`, `src/ui/Editor.tsx`, `src/ui/object-host.ts`, `src/ui/ObjectLayer.tsx`, `package.json`(scripts 한 줄), `docs/stage5-notes.md`, 스펙 11장.

---

### Task 1: 양식 시험 문서 도우미

**Files:**
- Create: `src/engine/test-support/form-docs.ts`
- Test: `src/engine/test-support/form-docs.test.ts`

**먼저 읽는다:** `src/engine/test-support/fix7-docs.ts`(pagesDoc·textWidget·acroForm), `src/engine/test-support/fonts.ts`, `src/engine/test-support/build-check.ts`. 스펙 7.1.

**Interfaces:**
- Produces: `formDoc(spec: FormDocSpec): Promise<Uint8Array>`, `FIELD` 이름 상수, `manyFieldsDoc(n, pages)`(과제 5 가 쓴다 — 여기서 만든다). 채우기·읽기 시험 도우미(`form-session.ts`·`form-read-out.ts`)는 **과제 8 이 만든다**(개정 1 M1).

```ts
export interface FormDocSpec {
  /** 쪽 수(기본 2) */ readonly pages?: number;
  /** 혼합 XFA(/XFA 배열) 를 달지 */ readonly xfa?: boolean;
  /** /NeedsRendering 참(순수 XFA) */ readonly dynamicXfa?: boolean;
  /** 서명 칸을 더할지 */ readonly signature?: boolean;
  /** /Parent 순환을 심을지 */ readonly cycle?: boolean;
  /** 같은 전체 이름의 끝 칸 둘 */ readonly duplicate?: boolean;
  /** person.name 아이의 /Parent 를 뺀다(검토 C2 — pdf-lib 상속이 던지는 꼴) */ readonly orphan?: boolean;
  /** /XFA 만 있고 /Fields [] (검토 I12 — 흔한 순수 XFA) */ readonly xfaOnly?: boolean;
  /** gender 의 /Kids 맨 앞에 어느 쪽 /Annots 에도 없는 위젯 하나(검토 I14) */ readonly strayKid?: boolean;
  /** 쪽 1 에 쪽 내용으로 찍은 말(B3 시험용 — line-docs.ts 의 /Widths 있는 글꼴로) */ readonly plantText?: string;
  /** AcroForm /NeedAppearances true(검토 I6) */ readonly needAppearances?: boolean;
  /** /AP 없는 글 칸 하나(이름 "bare", 쪽 1 — 검토 I6) */ readonly bareWidget?: boolean;
}
export const FIELD = {
  single: "person.name", multi: "memo", memoAuto: "memo0", comb: "zip", maxlen: "code", auto: "auto", check: "agree", radio: "gender", radioOpt: "plan",
  combo: "city", list: "langs", readOnly: "fixed", required: "phone", script: "total", helv: "helv", embedded: "embedded", korean: "korean", rotated: "rotated", listKo: "blood",
} as const;
```

- [ ] **Step 1: 시험을 쓴다**

```ts
// src/engine/test-support/form-docs.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDocument, PDFName, PDFNumber, PDFString } from "@cantoo/pdf-lib";
import { FIELD, formDoc } from "./form-docs.ts";

test("formDoc: 7.1 의 칸이 모두 있고 상속 칸(person.name)은 부모 /T 를 잇는다", async () => {
  const doc = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  // 시험 전용으로만 getForm 을 쓴다(엔진은 쓰지 않는다 — D1)
  const names = doc.getForm().getFields().map((f) => f.getName()).sort();
  for (const n of Object.values(FIELD)) assert.ok(names.includes(n), n);
});

test("formDoc: 라디오 plan 은 /Opt 와 겹친 내보내기 값을, gender 는 RadiosInUnison 을 가진다", async () => {
  const doc = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  const plan = doc.getForm().getRadioGroup(FIELD.radioOpt).acroField.dict;
  const opt = doc.context.lookup(plan.get(PDFName.of("Opt")), PDFArray).asArray().map((o) => (o as PDFString).decodeText());
  assert.deepEqual(opt, ["basic", "basic", "pro"]);
  const gender = doc.getForm().getRadioGroup(FIELD.radio).acroField.dict;
  const ff = (doc.context.lookup(gender.get(PDFName.of("Ff"))) as PDFNumber).asNumber();
  assert.equal(ff & 33554432, 33554432);
});
```

- [ ] **Step 2: 실패를 본다** — `node --test src/engine/test-support/form-docs.test.ts` → FAIL(모듈 없음).

- [ ] **Step 3: 구현한다**

`form-docs.ts` 는 저수준 사전으로 짓는다(pdf-lib 의 `form.createTextField` 는 getForm 을 거치므로 시험 문서 짓기에만 써도 되지만, 상속·겹친 값·순환·DA 글꼴을 마음대로 심으려고 사전으로 짓는다). 칸마다 아래를 만든다(쪽 1: 글 칸들, 쪽 2: 단추·고르기와 `korean` — 과제 10 의 쪽 지움·미리보기 시험이 쪽 2 의 한글 칸을 쓴다):

| 이름 | 사전 |
|---|---|
| `person`(부모) → `name`(아이) | 부모 `/FT /Tx /DA (/Helv 0 Tf 0 g)`, 아이는 `/T (name)` 와 `/Parent`(부모) — `/FT`·`/DA` 상속. `orphan` 이면 아이의 `/Parent` 를 뺀다, `cycle` 이면 부모의 `/Parent` 를 아이로 |
| `memo` | `/Ff 4096`(여러 줄), `/DA (/Helv 10 Tf 0 g)` |
| `memo0` | `/Ff 4096`(여러 줄), `/DA (/Helv 0 Tf 0 g)`(크기 0 — 검토 M9) |
| `zip` | `/Ff 16777216`(comb), `/MaxLen 5` |
| `code` | `/MaxLen 4` |
| `auto` | `/DA (/Helv 0 Tf 0 0 1 rg)`(크기 0·파란색) |
| `agree` | `/FT /Btn`, 위젯 `/AP /N <</Yes s1 /Off s2>>`, `/AS /Off` |
| `gender` | `/Ff 32768+33554432`(라디오+RadiosInUnison), 위젯 셋: 켬 이름 `M`·`F`·`M` |
| `plan` | 라디오, `/Opt [(basic) (basic) (pro)]`, 위젯 켬 이름 `0`·`1`·`2` |
| `city` | `/FT /Ch /Ff 131072`(콤보), `/Opt [[(SEL) (서울)] [(BUS) (부산)]]` |
| `langs` | `/FT /Ch /Ff 2097152`(다중 목록), `/Opt [(ko) (en) (ja)]` |
| `fixed` | `/Ff 1`(읽기 전용) |
| `phone` | `/Ff 2`(필수) |
| `total` | `/AA << /C << /S /JavaScript /JS (1) >> >>` |
| `helv` | `/DA (/Helv 9 Tf 0 g)`, `/V (old)`, 위젯 `/AP /N` = 글 `AP-HELV` 를 찍은 폼 스트림(④ 스냅숏이 비교할 모양 — 검토 M4) |
| `blood` | `/FT /Ch /Ff 0`(한 개 고르는 목록), `/Opt [(A) (기타) (Other)]` — 한글·영문 섞인 목록(검토 I3) |
| `embedded` | `/DA (/TT0 11 Tf 0 g)`, DR `/TT0` = 넣은 TrueType(`truetype-docs.ts` 의 도우미가 있으면 그것, 없으면 `/FontFile2` 를 단 작은 사전) |
| `korean` | `/DA (/KR 10 Tf 0 g)`, DR `/KR` = `sans-400` 을 `embedFont(subset:true)` 로 넣은 글꼴 |
| `rotated` | 위젯 `/MK << /R 90 >>`, `/DA (/Helv 10 Tf 0 g)` |

모든 아이(칸·위젯)는 `/Parent` 를 단다. `strayKid` 면 `gender` 의 `/Kids` 맨 앞에 쪽에 달지 않은 위젯(켬 이름 `F`)을 넣는다. `xfaOnly` 면 칸을 만들지 않고 AcroForm 을 `/Fields []`·`/XFA [...]` 로. AcroForm: `/Fields`, `/DA (/Helv 0 Tf 0 g)`, `/DR << /Font << /Helv <Helvetica 표준 사전> /ZaDb <ZapfDingbats> … >> >>`. 위젯은 쪽 `/Annots` 에 넣고 `/P` 도 단다. `xfa` 면 `/XFA [(template) <스트림>]`, `dynamicXfa` 면 catalog `/NeedsRendering true`, `signature` 면 `/FT /Sig` 칸과 위젯(`/AP` 있음), `cycle` 이면 `person` 의 `/Parent` 를 `name` 으로, `duplicate` 면 `/Fields` 에 `/T (helv)` 끝 칸을 하나 더. 파일 길이가 120줄을 넘으면 `form-docs-parts.ts` 로 칸 짓기 함수를 뗀다(GC5).

- [ ] **Step 4: 통과를 본다** — 같은 명령 → PASS.
- [ ] **Step 5: 커밋** — `git add src/engine/test-support/form-docs.ts src/engine/test-support/form-docs.test.ts`(뗀 파일이 있으면 그것도), 제목 「시험: 양식 시험 문서 도우미 — 5단계 C 과제 1」. 원장에 `npm test` 의 실제 시험 수를 적는다(GC14).

---

### Task 2: core 칸 타입·값·WinAnsi·글꼴 고르기

**Files:**
- Create: `src/core/form-fields.ts`, `src/core/form-values.ts`, `src/core/win-ansi.ts`, `src/core/form-font.ts`, `src/core/form-limits.ts`, `src/core/test-support/form-fields.ts`(시험 도우미 `textField(over: Partial<FormField>): FormField` — 글 칸 기본값 + 덮어쓰기. 과제 13 이 `summaryOf`·`stateFor` 를 더한다)
- Test: `src/core/form-values.test.ts`, `src/core/win-ansi.test.ts`, `src/core/form-font.test.ts`

**먼저 읽는다:** `src/core/own-record.ts`(setOwn), `src/core/fnv1a.ts`, `src/core/coords.ts`(Box), `src/core/scrubs.ts`(NO_SCRUBS 꼴).

**Interfaces:**
- Produces:

```ts
// form-fields.ts
/** "other" = 서명·누름 단추·종류 모를 칸(늘 막힘, original null — 개정 1 I11) */
export type FormFieldKind = "text" | "check" | "radio" | "combo" | "list" | "other";
export type FormBlock = "read-only" | "signature" | "push" | "password" | "file-select" | "rich-text" | "no-appearance" | "duplicate-name" | "no-widget" | "xfa-only" | "direct-object" | "broken-tree" | "unknown-type" | "unreadable-value";
export interface FormWidget { readonly page: number; readonly rect: Box; readonly onState: string | null; readonly annotIndex: number }
export interface FormOption { readonly value: string; readonly label: string }
export interface FontHint { readonly family: "helvetica" | "times" | "courier" | null; readonly bold: boolean; readonly standard: boolean }
export interface FormField {
  readonly name: string; readonly kind: FormFieldKind; readonly block: FormBlock | null;
  readonly widgets: readonly FormWidget[]; readonly options: readonly FormOption[];
  readonly maxLen: number | null; readonly multiline: boolean; readonly comb: boolean; readonly multiSelect: boolean;
  readonly required: boolean; readonly script: boolean; readonly unison: boolean;
  readonly original: FieldValue | null; readonly font: FontHint;
  /** 유효 DA 의 글자 크기(0 = 자동) · /Q 정렬(0 왼, 1 가운데, 2 오른) — 화면 입력 상자가 쓴다(개정 1 I11) */
  readonly fontSize: number; readonly align: 0 | 1 | 2;
}
export type TabsOrder = "R" | "C" | "S" | null;
export interface FormSummary {
  readonly fields: readonly FormField[]; readonly xfa: "none" | "hybrid" | "pure";
  /** 바탕 원본 쪽 번호 → /Tabs */ readonly tabs: Readonly<Record<number, TabsOrder>>;
  /** 다 읽었는가(한도·시간·오류면 거짓 — GC17) */ readonly complete: boolean;
}
export const fillableFields = (s: FormSummary): FormField[] => (s.complete ? s.fields.filter((f) => f.block === null) : []);
export const valueKindOf = (k: FormFieldKind): FieldValue["kind"] | null => (k === "combo" || k === "list" ? "choice" : k === "other" ? null : k);
// form-values.ts
export type FieldValue =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "check"; readonly on: boolean }
  | { readonly kind: "radio"; readonly widget: number | null }
  | { readonly kind: "choice"; readonly values: readonly string[] };
export interface FieldEntry { readonly value: FieldValue; readonly pages: readonly number[]; readonly sans: boolean }
export type FieldValues = Readonly<Record<string, FieldEntry>>;
export const NO_FIELD_VALUES: FieldValues;
export function sameFieldValue(a: FieldValue, b: FieldValue): boolean;
export function currentValue(values: FieldValues, field: FormField): FieldValue | null;
export function setFieldValue(values: FieldValues, field: FormField, value: FieldValue): FieldValues;
export function isFieldValues(v: unknown): v is FieldValues;
// win-ansi.ts
export function fitsWinAnsi(text: string): boolean;
// form-font.ts
export type StandardFontName = "Helvetica" | "Helvetica-Bold" | "Times-Roman" | "Times-Bold" | "Courier" | "Courier-Bold";
export type FieldFont = { readonly kind: "standard"; readonly name: StandardFontName } | { readonly kind: "sans-400" };
export function displayText(field: FormField, value: FieldValue): string;
export function fieldFont(text: string, hint: FontHint): FieldFont;
export function isSubstitute(font: FieldFont, hint: FontHint): boolean;
export function needsSans(field: FormField, value: FieldValue): boolean;
// form-limits.ts
export const FORM_READ_TIME_LIMIT_MS = 1000;
export const FORM_TEXT_MAX = 10_000;
```

- [ ] **Step 1: 시험을 쓴다**

```ts
// src/core/win-ansi.test.ts — 기준은 pdf-lib 의 표준 글꼴 인코더(못 쓰는 글자를 '?' 로 바꾼다 — 설치본 StandardFontEmbedder.ts 123–136)
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { fitsWinAnsi } from "./win-ansi.ts";

test("fitsWinAnsi 는 U+0000~U+2FFF 에서 pdf-lib Helvetica 인코더와 같은 답을 낸다(줄바꿈은 쓰임으로 본다)", async () => {
  const doc = await PDFDocument.create();
  const font = doc.embedStandardFont(StandardFonts.Helvetica);
  const q = font.encodeText("?").toString();
  for (let cp = 0; cp <= 0x2fff; cp++) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue;
    const ch = String.fromCodePoint(cp);
    if (ch === "\n" || ch === "\r") { assert.equal(fitsWinAnsi(ch), true); continue; }
    const lib = ch === "?" || font.encodeText(ch).toString() !== q;
    assert.equal(fitsWinAnsi(ch), lib, `U+${cp.toString(16)}`);
  }
  assert.equal(fitsWinAnsi("홍길동"), false);
  assert.equal(fitsWinAnsi("Café €5"), true);
});
```

```ts
// src/core/form-values.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { FormField } from "./form-fields.ts";
import { NO_FIELD_VALUES, currentValue, isFieldValues, setFieldValue } from "./form-values.ts";

const HINT = { family: "helvetica", bold: false, standard: true } as const;
const text = (over: Partial<FormField> = {}): FormField => ({
  name: "a.b", kind: "text", block: null, widgets: [{ page: 1, rect: [0, 0, 10, 10], onState: null, annotIndex: 0 }], options: [],
  maxLen: null, multiline: false, comb: false, multiSelect: false, required: false, script: false, unison: false,
  original: { kind: "text", text: "" }, font: HINT, fontSize: 0, align: 0, ...over,
});

test("setFieldValue: 값을 넣고, 원래 값으로 돌리면 항목이 빠져 NO_FIELD_VALUES 로 돌아간다", () => {
  const f = text();
  const one = setFieldValue(NO_FIELD_VALUES, f, { kind: "text", text: "홍길동" });
  assert.deepEqual(one["a.b"], { value: { kind: "text", text: "홍길동" }, pages: [1], sans: true });
  assert.equal(setFieldValue(one, f, { kind: "text", text: "" }), NO_FIELD_VALUES);
});

test("setFieldValue: 같은 값·막힌 칸·종류가 다른 값은 같은 객체", () => {
  const f = text();
  const one = setFieldValue(NO_FIELD_VALUES, f, { kind: "text", text: "x" });
  assert.equal(setFieldValue(one, f, { kind: "text", text: "x" }), one);
  assert.equal(setFieldValue(one, text({ block: "read-only" }), { kind: "text", text: "y" }), one);
  assert.equal(setFieldValue(one, f, { kind: "check", on: true }), one);
});

test("setFieldValue: '__proto__' 같은 이름도 자기 속성으로 든다", () => {
  const f = text({ name: "__proto__" });
  const v = setFieldValue(NO_FIELD_VALUES, f, { kind: "text", text: "x" });
  assert.ok(Object.hasOwn(v, "__proto__"));
  assert.deepEqual(currentValue(v, f), { kind: "text", text: "x" });
});

test("isFieldValues: 꼴 검사(워커 경계)", () => {
  assert.equal(isFieldValues(NO_FIELD_VALUES), true);
  assert.equal(isFieldValues({ a: { value: { kind: "text", text: 1 }, pages: [], sans: false } }), false);
  assert.equal(isFieldValues({ a: { value: { kind: "radio", widget: null }, pages: [0], sans: false } }), true);
  assert.equal(isFieldValues([]), false);
});
```

```ts
// src/core/form-font.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { displayText, fieldFont, isSubstitute, needsSans } from "./form-font.ts";
import { textField } from "./test-support/form-fields.ts";

test("displayText·needsSans: 목록은 모든 선택지 라벨로 정한다 — 영문만 골라도 한글 라벨이 있으면 sans(개정 1 I3)", () => {
  const list = textField({ kind: "list", options: [{ value: "A", label: "A" }, { value: "E", label: "기타" }], original: { kind: "choice", values: [] } });
  assert.equal(displayText(list, { kind: "choice", values: ["A"] }), "A\n기타");
  assert.equal(needsSans(list, { kind: "choice", values: ["A"] }), true);
  const combo = textField({ kind: "combo", options: list.options, original: { kind: "choice", values: [] } });
  assert.equal(needsSans(combo, { kind: "choice", values: ["A"] }), false);
});

test("fieldFont: WinAnsi 면 같은 집안 표준 14, 아니면 sans-400", () => {
  assert.deepEqual(fieldFont("abc", { family: "times", bold: true, standard: true }), { kind: "standard", name: "Times-Bold" });
  assert.deepEqual(fieldFont("abc", { family: null, bold: false, standard: false }), { kind: "standard", name: "Helvetica" });
  assert.deepEqual(fieldFont("홍", { family: "courier", bold: false, standard: true }), { kind: "sans-400" });
});

test("isSubstitute: sans-400 이거나 원래 글꼴이 넣지 않은 표준 14 가 아니면 대체", () => {
  assert.equal(isSubstitute({ kind: "standard", name: "Helvetica" }, { family: "helvetica", bold: false, standard: true }), false);
  assert.equal(isSubstitute({ kind: "standard", name: "Times-Roman" }, { family: "times", bold: false, standard: false }), true);
  assert.equal(isSubstitute({ kind: "sans-400" }, { family: "helvetica", bold: false, standard: true }), true);
});
```

- [ ] **Step 2: 실패를 본다** — `node --test src/core/form-values.test.ts src/core/win-ansi.test.ts src/core/form-font.test.ts` → FAIL.

- [ ] **Step 3: 구현한다**

```ts
// src/core/win-ansi.ts
// 칸 값이 표준 14 글꼴의 WinAnsi(cp1252)로 다 쓰이는지(5단계 C D10). pdf-lib 는 못 쓰는 글자를 조용히 '?' 로 바꾸므로(설치본
// StandardFontEmbedder.ts 123–136) 그리기 전에 여기서 가른다. 표는 win-ansi.test.ts 가 pdf-lib 인코더와 같음을 고정한다 — 어긋나면 시험이 기준이다.
// 줄바꿈(\n·\r)은 여러 줄 칸이 줄로 나눠 그리므로 쓰임으로 본다.
const CP1252_EXTRA = new Set<number>([
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x017d,
  0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178,
]);

function fits(cp: number): boolean {
  if (cp === 0x0a || cp === 0x0d) return true;
  if (cp >= 0x20 && cp <= 0x7e) return true;
  if (cp >= 0xa0 && cp <= 0xff) return true;
  return CP1252_EXTRA.has(cp);
}

export function fitsWinAnsi(text: string): boolean {
  for (const ch of text) if (!fits(ch.codePointAt(0)!)) return false;
  return true;
}
```

시험이 pdf-lib 와 다른 코드점을 보이면(예: pdf-lib 표가 0x7F·0xAD 를 다르게 다룸) 표를 시험에 맞춘다 — 기준은 시험이다.

```ts
// src/core/form-values.ts (핵심)
import { setOwn } from "./own-record.ts";
import type { FormField } from "./form-fields.ts";
import { valueKindOf } from "./form-fields.ts";
import { needsSans } from "./form-font.ts";

export const NO_FIELD_VALUES: FieldValues = Object.freeze({});

export function sameFieldValue(a: FieldValue, b: FieldValue): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "text": return a.text === (b as typeof a).text;
    case "check": return a.on === (b as typeof a).on;
    case "radio": return a.widget === (b as typeof a).widget;
    case "choice": { const v = (b as typeof a).values; return a.values.length === v.length && a.values.every((x, i) => x === v[i]); }
  }
}

export function currentValue(values: FieldValues, field: FormField): FieldValue | null {
  return Object.hasOwn(values, field.name) ? values[field.name]!.value : field.original;
}

export function setFieldValue(values: FieldValues, field: FormField, value: FieldValue): FieldValues {
  if (field.block !== null || field.original === null || value.kind !== valueKindOf(field.kind)) return values;
  if (sameFieldValue(currentValue(values, field), value)) return values;
  const out: Record<string, FieldEntry> = {};
  for (const k of Object.keys(values)) if (k !== field.name) setOwn(out, k, values[k]!);
  if (!sameFieldValue(value, field.original)) { // 위에서 original 이 null 이 아님을 보았다
    const pages = [...new Set(field.widgets.map((w) => w.page))].sort((x, y) => x - y);
    setOwn(out, field.name, { value, pages, sans: needsSans(field, value) });
  }
  return Object.keys(out).length === 0 ? NO_FIELD_VALUES : out;
}
```

`isFieldValues` 는 일반 객체(배열 아님)이고 항목마다 `value` 꼴(종류별 필드 타입), `pages` 가 0 이상 정수 배열, `sans` 가 불리언인지 본다. 종류 없는 값·남는 필드는 거짓.

```ts
// src/core/form-font.ts (핵심)
import { fitsWinAnsi } from "./win-ansi.ts";

const STD: Readonly<Record<"helvetica" | "times" | "courier", readonly [StandardFontName, StandardFontName]>> = {
  helvetica: ["Helvetica", "Helvetica-Bold"], times: ["Times-Roman", "Times-Bold"], courier: ["Courier", "Courier-Bold"],
};

/** 글꼴을 정할 글: 글 칸 = 값, 콤보 = 고른 라벨, 목록 = **모든 선택지 라벨**(목록 공급자는 모든 선택지를 그린다 — 탐침, 개정 1 I3) */
export function displayText(field: FormField, value: FieldValue): string {
  if (value.kind === "text") return value.text;
  if (value.kind !== "choice") return "";
  if (field.kind === "list") return field.options.map((o) => o.label).join("\n");
  return value.values.map((v) => field.options.find((o) => o.value === v)?.label ?? v).join("\n");
}

export function fieldFont(text: string, hint: FontHint): FieldFont {
  if (!fitsWinAnsi(text)) return { kind: "sans-400" };
  const pair = STD[hint.family ?? "helvetica"];
  return { kind: "standard", name: pair[hint.bold ? 1 : 0] };
}

export const isSubstitute = (font: FieldFont, hint: FontHint): boolean => font.kind === "sans-400" || !hint.standard || hint.family === null;
export const needsSans = (field: FormField, value: FieldValue): boolean => fieldFont(displayText(field, value), field.font).kind === "sans-400";
```

- [ ] **Step 4: 통과를 본다** — 같은 명령 → PASS. `npm run typecheck` → 0.
- [ ] **Step 5: 커밋** — 다섯 파일과 세 시험, 제목 「기능: 양식 칸 타입·값·WinAnsi·글꼴 고르기 — 5단계 C 과제 2」. 보고: "내부 코드 + pdf-lib `embedStandardFont`·`encodeText`(시험) — 설치본 PDFDocument.ts 1610·StandardFontEmbedder.ts 확인, context7 `/cantoo-scribe/pdf-lib`".

---

### Task 3: `DocState.fieldValues` 와 고칠 곳, 내용 판 여섯째 꼴

**Files:**
- Modify: `src/core/doc-state.ts`(필드·`DOC_STATE_KEYS`·`createDocState`·`isPristine`), `src/core/content-key.ts`(54–62, 75–83), `src/engine/session.ts`(checkTarget 196–213 한 줄), `src/ui/sketchable.ts`(29 — 양식 조건, 개정 1 I9)
- Create: `src/core/form-key.ts`
- Test: `src/core/form-key.test.ts`, `src/core/content-key.test.ts`(더함), `src/core/doc-state.test.ts`(더함), `src/ui/sketchable.test.ts`(더함), 상태 키를 세는 시험(아래)

**먼저 읽는다:** docs/stage5-notes.md A 절 「편집 값에 필드를 더할 때 고칠 곳」 전체, `src/core/content-key.ts` 머리 주석, `src/core/page-ops.ts` subsetState(194–213 — `...state` 로 퍼뜨리므로 fieldValues 는 따라간다: 시험으로 고정), `src/core/preview-state.ts`.

**Interfaces:**
- Consumes: `FieldValues`·`NO_FIELD_VALUES`·`isFieldValues`(과제 2), `fnv1aHex16`.
- Produces: `DocState.fieldValues: FieldValues`, `formKeyOn(state: DocState, page: PageId): string`(빈 문자열 또는 `f` + 16진 16자).

- [ ] **Step 1: 시험을 쓴다**

```ts
// src/core/form-key.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState } from "./doc-state.ts";
import { formKeyOn } from "./form-key.ts";
import { contentKey, redactPartOf } from "./content-key.ts";
import { subsetState } from "./page-ops.ts";
import { previewState } from "./preview-state.ts";

const base = () => createDocState({ id: "a", name: "a.pdf", byteLength: 1, pageCount: 2 });
const filled = () => {
  const s = base();
  return { ...s, fieldValues: { "x": { value: { kind: "text", text: "홍길동" }, pages: [1], sans: true } } } as typeof s;
};

test("formKeyOn: 위젯이 있는 쪽만 f+해시, 값 글은 들지 않는다", () => {
  const s = filled();
  const [p0, p1] = s.order;
  assert.equal(formKeyOn(s, p0!), "");
  assert.match(formKeyOn(s, p1!), /^f[0-9a-f]{16}$/);
  assert.ok(!formKeyOn(s, p1!).includes("홍"));
});

test("contentKey: 채운 쪽은 여섯 구간, 채움만 있는 쪽은 가린 쪽이 아니다", () => {
  const s = filled();
  const key = contentKey(s, s.order[1]!);
  assert.match(key, /^__i_r__f[0-9a-f]{16}$/);
  assert.equal(redactPartOf(key), "");
  assert.equal(contentKey(s, s.order[0]!), "");
});

test("subsetState·previewState 는 fieldValues 를 잇는다", () => {
  const s = filled();
  assert.equal(subsetState(s, [s.order[1]!]).fieldValues, s.fieldValues);
  assert.equal(previewState(s, s.order[1]!).fieldValues, s.fieldValues);
});

test("isPristine: 채운 값이 있으면 거짓", async () => {
  const { isPristine } = await import("./doc-state.ts");
  assert.equal(isPristine(base()), true);
  assert.equal(isPristine(filled()), false);
});
```

`content-key.test.ts` 에 더한다: 가린 쪽 + 채움 → `redactPartOf` 가 채움 없을 때와 같은 값, 지우기 + 채움(`"__i_rK_sXXXX_fYYYY"`) → 다섯째 꼴과 같은 값, 여섯 구간인데 마지막이 `f` 로 시작하지 않으면 판 전체(닫힌 실패).

- [ ] **Step 2: 실패를 본다** — `node --test src/core/form-key.test.ts src/core/content-key.test.ts` → FAIL.

- [ ] **Step 3: 구현한다**

`doc-state.ts`:
- 필드: `/** 양식 칸 값(5단계 C D4 — 칸 전체 이름 → 값). 바탕 문서의 칸만. 원래 값과 같으면 키가 없다. 연산은 form-values.ts */ readonly fieldValues: FieldValues;`
- `DOC_STATE_KEYS` 에 `fieldValues: true`, `createDocState` 에 `fieldValues: NO_FIELD_VALUES`, `isPristine` 에 `Object.keys(state.fieldValues).length === 0 &&`.
- import 는 `import { NO_FIELD_VALUES, type FieldValues } from "./form-values.ts";` — form-values.ts 는 doc-state.ts 를 가져오지 않으므로 순환이 없다.

```ts
// src/core/form-key.ts
// 내용 판의 여섯째 구간(5단계 C D5): 그 쪽에 위젯이 있는 채운 칸이 있으면 "f" + 동기 FNV-1a 16자. 값 글은 판에 들지 않는다(GC21).
import type { DocState, PageId } from "./doc-state.ts";
import { fnv1aHex16 } from "./fnv1a.ts";

export function formKeyOn(state: DocState, page: PageId): string {
  const p = Object.hasOwn(state.pages, page) ? state.pages[page] : undefined;
  if (p === undefined || p.kind !== "source" || p.source !== state.base) return "";
  const names = Object.keys(state.fieldValues).filter((n) => state.fieldValues[n]!.pages.includes(p.sourceIndex)).sort();
  if (names.length === 0) return "";
  return `f${fnv1aHex16(JSON.stringify(names.map((n) => [n, state.fieldValues[n]!.value])))}`;
}
```

`content-key.ts`: 머리 주석에 "양식(5단계 C — D5): 여섯째 구간 `_f<해시>` … 채움이 없는 쪽은 앞의 다섯 꼴 그대로" 를 더하고,

```ts
  const form = formKeyOn(state, page);
  if (form !== "") return `${objs}_${edits}_i${images}_r${redacted}_${scrub}_${form}`; // 여섯째 꼴(5단계 C D5)
```

를 `contentKey` 의 첫 갈래로 넣는다. `redactPartOf` 앞에 떼기를 둔다:

```ts
/** 여섯째 꼴이면 "_f…" 를 떼고 비어 있는 꼬리 구간을 앞 꼴 규칙대로 걷는다(5단계 C D5). 여섯째 꼴이 아니면 그대로 */
function withoutFormPart(content: string): string {
  const parts = content.split("_");
  if (parts.length !== 6) return content;
  if (!parts[5]!.startsWith("f") || parts[5]!.length < 2) return "\u0000"; // 읽지 못하는 판 — 아래에서 판 전체로
  let head = parts.slice(0, 5);
  if (head[4] === "") head = head.slice(0, 4);
  if (head.length === 4 && head[3] === "r") head = head.slice(0, 3);
  if (head.length === 3 && head[2] === "i") head = head.slice(0, 2);
  if (head.length === 2 && head[1] === "") head = head.slice(0, 1);
  return head.join("_");
}

export function redactPartOf(content: string): string {
  const stripped = withoutFormPart(content);
  if (stripped === "\u0000") return content;
  /* 기존 본문을 stripped 로 */
}
```

`session.ts` checkTarget 조건에 `|| !isFieldValues(state["fieldValues"])` 한 줄과 import 한 줄.

`src/ui/sketchable.ts` `pageSketchable`(29행)의 첫 조건에 `|| formKeyOn(state, page) !== ""` 를 더한다 — 채운 쪽을 끌기 동안 원본 쪽 그림으로 바꾸면 채운 값이 사라진다(개정 1 I9). `sketchable.test.ts` 에 시험: 채운 칸 위젯이 있는 쪽은 `pageSketchable` 거짓, 위젯 없는 쪽은 그대로.

고칠 곳 목록을 돈다: `rg "DOC_STATE_KEYS|scrubs: NO_SCRUBS|redactions: \{\}" src scripts` 로 상태를 손으로 만드는 시험·도우미를 찾아 `fieldValues: NO_FIELD_VALUES` 를 더한다(core/doc-state.test.ts, core/edit-record.test.ts, core/object-record.test.ts, core/view-pages.test.ts, ui/sketchable.test.ts, scripts/verify/object-session.mjs 가 목록에 있다 — 실제로 걸리는 것만). `src/ui/sketchable.ts`·`src/app/line-info-store.ts`·`src/app/wire-app.ts`·`src/App.tsx`·`src/core/asset-usage.ts`(과제 12)·`src/app/redact-inputs.ts` 를 읽어 상태 필드를 나열하는 곳이 있으면 더하고, 없으면 "해당 없음"을 보고에 적는다.

- [ ] **Step 4: 통과를 본다** — `npm test`·`npm run typecheck` → 실패 0.
- [ ] **Step 5: 커밋** — 고친 파일을 이름으로, 제목 「기능: 편집 상태에 양식 칸 값 — 5단계 C 과제 3」. 보고에 GC15 의 마이그레이션 한 줄.

---

### Task 4: 엔진 칸 걸음과 DA

**Files:**
- Create: `src/engine/form-walk.ts`, `src/engine/form-da.ts`
- Test: `src/engine/form-walk.test.ts`, `src/engine/form-da.test.ts`

**먼저 읽는다:** `src/engine/build-forms.ts`(isFieldKid 24, FORM_MAX_*), `src/engine/pdf-lookup.ts`, `src/engine/pdf-name.ts`, `src/engine/deadline.ts`(createDeadline·deadlinePassed), 설치본 `core/acroform/PDFAcroField.ts`(152 — 순환 보호가 없으므로 흉내 내지 않는다).

**Interfaces:**

```ts
// form-walk.ts
export interface WalkedWidget { readonly dict: PDFDict; readonly ref: PDFRef | null }
export interface WalkedField {
  readonly name: string; readonly dict: PDFDict; readonly ref: PDFRef | null;
  /** 뿌리 → 자기 차례의 칸 사전(상속 읽기) */ readonly chain: readonly PDFDict[];
  readonly widgets: readonly WalkedWidget[];
}
export interface FieldWalk { readonly fields: readonly WalkedField[]; readonly complete: boolean }
/**
 * 쪽 `/Annots` 에 달린 위젯과 그 차례 번호. 번호 = **쪽에 달린 위젯만 센** walked.widgets 차례(어느 쪽에도 없는 아이는 세지 않는다 — 개정 1 I14).
 * 과제 5 의 `placedWidgets` 한 함수가 만들고, 열 때 FormField.widgets 와 채울 때(과제 8·9·10)가 같은 번호를 쓴다
 */
export interface PlacedWidget { readonly w: WalkedWidget; readonly index: number }
/** 사슬 검증(개정 1 C2): chain[i] 의 /Parent 가 chain[i-1] 로 풀리고, 뿌리 chain[0] 에 /Parent 가 없을 때만 참 — pdf-lib 의 /Parent 상속(createPDFAcroField·공급자)이 같은 사슬을 오른다 */
export function chainIntact(ctx: PDFContext, chain: readonly PDFDict[]): boolean;
export function walkFields(ctx: PDFContext, acroForm: PDFDict, deadline?: Deadline): FieldWalk;
export function inherited(ctx: PDFContext, chain: readonly PDFDict[], key: string): PDFObject | undefined;
// form-da.ts
export interface DaParts { readonly font: string | null; readonly size: number | null }
export function parseDa(da: string): DaParts;
export function daWithFont(da: string, key: string): string;
export function effectiveDa(ctx: PDFContext, widget: PDFDict, chain: readonly PDFDict[], acroForm: PDFDict): string;
export function fontHintOf(ctx: PDFContext, acroForm: PDFDict, da: string): FontHint;
```

- [ ] **Step 1: 시험을 쓴다**

```ts
// src/engine/form-walk.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { chainIntact, walkFields } from "./form-walk.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";

const acro = (d: PDFDocument) => d.context.lookup(d.catalog.get(PDFName.of("AcroForm")), PDFDict);

test("walkFields: 상속 칸 이름은 person.name, 라디오는 위젯 셋, complete", async () => {
  const d = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  const w = walkFields(d.context, acro(d));
  assert.equal(w.complete, true);
  const byName = new Map(w.fields.map((f) => [f.name, f]));
  assert.ok(byName.has(FIELD.single));
  assert.equal(byName.get(FIELD.radio)!.widgets.length, 3);
  assert.equal(byName.get(FIELD.single)!.chain.length, 2);
});

test("walkFields: /Parent·/Kids 순환은 멈추지 않고 방문 집합으로 끊는다", async () => {
  const d = await PDFDocument.load(await formDoc({ cycle: true }), { updateMetadata: false });
  const w = walkFields(d.context, acro(d));
  assert.ok(w.fields.length > 0);
});

test("chainIntact: 보통 칸 참, /Parent 순환·/Parent 없는 아이는 거짓(개정 1 C2)", async () => {
  for (const [spec, want] of [[{}, true], [{ cycle: true }, false], [{ orphan: true }, false]] as const) {
    const d = await PDFDocument.load(await formDoc(spec), { updateMetadata: false });
    const f = walkFields(d.context, acro(d)).fields.find((x) => x.name === FIELD.single);
    assert.equal(f !== undefined && chainIntact(d.context, f.chain), want, JSON.stringify(spec));
  }
});

test("walkFields: 시간 한도가 지나면 complete 거짓", async () => {
  const d = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  let t = 0;
  const w = walkFields(d.context, acro(d), { now: () => (t += 1000), at: 1, expired: false });
  assert.equal(w.complete, false);
});
```

```ts
// src/engine/form-da.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { daWithFont, parseDa } from "./form-da.ts";

test("parseDa·daWithFont: 크기 0·색을 지키고 글꼴 이름만 바꾼다", () => {
  assert.deepEqual(parseDa("/Helv 0 Tf 0 0 1 rg"), { font: "Helv", size: 0 });
  assert.equal(daWithFont("/Helv 0 Tf 0 0 1 rg", "MPKR"), "/MPKR 0 Tf 0 0 1 rg");
  assert.equal(daWithFont("0 g", "MPKR"), "0 g /MPKR 0 Tf");
  assert.equal(daWithFont("/A 9 Tf /B 10 Tf", "X"), "/A 9 Tf /X 10 Tf"); // 마지막 Tf 가 유효(pdf-lib findLastMatch 와 같게)
});
```

`chainIntact`: `chain.every((d, i) => i === 0 ? d.get(N("Parent")) === undefined : ctx.lookup(d.get(N("Parent"))) === chain[i - 1])`. `parseDa("/X -3 Tf")` 는 `{ font: null, size: null }`.

`fontHintOf` 시험: DR `/Helv` → `{helvetica, false, standard: true}`, `/TT0`(넣은 TrueType, BaseFont `ABCDEF+TimesNewRomanPSMT`) → `{times, false, standard: false}`, `/HelveticaLTStd-Bold`(DR 에 없음) → 이름에서 `{helvetica, true, standard: false}`.

- [ ] **Step 2: 실패를 본다.**

- [ ] **Step 3: 구현한다**

```ts
// src/engine/form-walk.ts (핵심) — 양식 칸 걸음(5단계 C D2). pdf-lib getAllFields·getInheritableAttribute 는 순환 보호가 없어 쓰지 않는다(GC18).
import { PDFArray, PDFDict, PDFRef, PDFString, PDFHexString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { FORM_MAX_DEPTH, FORM_MAX_NODES, isFieldKid } from "./build-forms.ts";
import { deadlinePassed, type Deadline } from "./deadline.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";

const textOf = (o: PDFObject | undefined): string | null => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : null);

interface Walk { readonly c: PDFContext; readonly seen: Set<PDFDict>; readonly out: WalkedField[]; readonly deadline?: Deadline; ok: boolean }

function visit(w: Walk, raw: PDFObject, chain: readonly PDFDict[], names: readonly string[]): void {
  if (!w.ok) return;
  const dict = lookupAs(w.c, raw, PDFDict);
  if (dict === undefined || w.seen.has(dict)) return;
  if (chain.length >= FORM_MAX_DEPTH || w.seen.size >= FORM_MAX_NODES || (w.deadline !== undefined && deadlinePassed(w.deadline))) { w.ok = false; return; }
  w.seen.add(dict);
  const t = textOf(w.c.lookup(dict.get(N("T"))));
  const here = [...chain, dict], nameParts = t === null ? names : [...names, t];
  const kids = lookupAs(w.c, dict.get(N("Kids")), PDFArray)?.asArray() ?? [];
  const fieldKids = kids.filter((k) => { const d = lookupAs(w.c, k, PDFDict); return d !== undefined && isFieldKid(d); });
  if (fieldKids.length > 0) { for (const k of fieldKids) visit(w, k, here, nameParts); return; }
  const widgets = kids.length > 0
    ? kids.flatMap((k) => { const d = lookupAs(w.c, k, PDFDict); return d === undefined || w.seen.has(d) ? [] : (w.seen.add(d), [{ dict: d, ref: k instanceof PDFRef ? k : null }]); })
    : hasName(dict, "Subtype", "Widget") ? [{ dict, ref: raw instanceof PDFRef ? raw : null }] : [];
  w.out.push({ name: nameParts.join("."), dict, ref: raw instanceof PDFRef ? raw : null, chain: here, widgets });
}

export function walkFields(ctx: PDFContext, acroForm: PDFDict, deadline?: Deadline): FieldWalk {
  const w: Walk = { c: ctx, seen: new Set(), out: [], deadline, ok: true };
  for (const raw of lookupAs(ctx, acroForm.get(N("Fields")), PDFArray)?.asArray() ?? []) visit(w, raw, [], []);
  return { fields: w.out, complete: w.ok };
}

/** 상속 열쇠(/FT /Ff /V /DV /DA /Q /MaxLen /Opt)를 자기 → 뿌리 차례로 */
export function inherited(ctx: PDFContext, chain: readonly PDFDict[], key: string): PDFObject | undefined {
  for (let i = chain.length - 1; i >= 0; i--) { const v = chain[i]!.get(N(key)); if (v !== undefined) return ctx.lookup(v); }
  return undefined;
}
```

`form-da.ts`: `parseDa` 는 마지막 `/<이름> <수> Tf` 를 찾는다 — 정규식은 pdf-lib `tfRegex`(설치본 appearances.ts 115–116: `/\/([^\0\t\n\f\r ]+)[\0\t\n\f\r ]+(\d*\.\d+|\d+)[\0\t\n\f\r ]+Tf/`, 부호 없는 크기)와 같게 하고 g 깃발로 마지막 일치를 쓴다(개정 1 M11 — 부호 있는 크기 `-3 Tf` 는 Tf 로 보지 않는다는 것을 시험에 적는다). `daWithFont` 는 그 일치의 이름만 바꾸고, 없으면 끝에 ` /<key> 0 Tf`. `effectiveDa` = 위젯 `/DA` → `inherited(chain,"DA")` → AcroForm `/DA` → `"/Helv 0 Tf 0 g"`(글자). `fontHintOf` 는 DA 글꼴 이름으로 AcroForm `/DR /Font` 에서 사전을 찾아 `/BaseFont`(앞의 `ABCDEF+` 를 뗌)와 `/FontDescriptor /FontFile*` 유무를 본다. 표준 14 이름 목록(`Helvetica`·`Helvetica-Bold`·`Helvetica-Oblique`·`Helvetica-BoldOblique`·`Times-Roman`·`Times-Bold`·`Times-Italic`·`Times-BoldItalic`·`Courier`·`Courier-Bold`·`Courier-Oblique`·`Courier-BoldOblique`)에 있고 넣지 않았으면 `standard: true`. 집안: `/Times|TimesNewRoman|TiRo/i` → times, `/Courier|Cour/i` → courier, `/Helvetica|Helv|Arial/i` → helvetica, 그 밖 null. 굵기: `/Bold|Bd|Black|Heavy/i`. DR 에 없으면 DA 이름으로만 정하고 `standard: false`.

- [ ] **Step 4: 통과를 본다.**
- [ ] **Step 5: 커밋** — 「기능: 양식 칸 걸음과 DA 읽기 — 5단계 C 과제 4」. 보고: pdf-lib `PDFString.decodeText`·`PDFHexString.decodeText` 설치본 확인.

---

### Task 5: 열 때 칸 읽기

**Files:**
- Create: `src/engine/form-value-read.ts`, `src/engine/form-read-field.ts`, `src/engine/form-read.ts`
- Test: `src/engine/form-read.test.ts`, `src/engine/form-read-perf.test.ts`

**먼저 읽는다:** 과제 4 의 두 파일, `src/engine/diagnose.ts`(attempt 꼴 — 오류는 이름만 남긴다), 스펙 7.2.

**Interfaces:**
- Consumes: `walkFields`, `inherited`, `effectiveDa`, `fontHintOf`, `FormField`·`FormSummary`(과제 2).
- Produces:
  - `readForms(pdf: PDFDocument, deadline: Deadline): FormSummary | null` — AcroForm 이 없으면 null. `/XFA` 가 있으면 `/Fields` 가 비어도 null 이 아니라 `xfa: "pure"` 요약(개정 1 I12).
  - `type Placement = ReadonlyMap<PDFDict, { page: number; annotIndex: number }>`, `placements(ctx: PDFContext, pageRefs: readonly PDFRef[]): Placement` — 위젯 사전 → 원본 쪽 번호·/Annots 차례. 쪽 목록은 **받는다**: 열 때는 `pdf.getPages().map((p) => p.ref)`, 채울 때는 `rebuilt.sourcePageRefs.get(state.base)`(다시 짜기 전 원본 쪽 ref 차례 — `getPages()` 는 다시 짠 뒤 옛 캐시라 쓰지 않는다, 개정 1 I13).
  - `placedWidgets(walked: WalkedField, place: Placement): PlacedWidget[]` — 쪽에 달린 위젯만, 번호 = 그 안의 차례(D3, 개정 1 I14). 열 때 `FormField.widgets` 와 채울 때가 이 함수 하나를 쓴다.
  - `readField(ctx, walked, place, acroForm): FormField`.
  - `scriptCount(ctx, fields: readonly WalkedField[]): number` — 스크립트가 있는 끝 칸 수(과제 10 이 D22 의 스크립트 줄에 쓴다 — 개정 1 I5).

Ff 비트(값 = `1 << (비트-1)`): ReadOnly 1, Required 2, Multiline 4096, Password 8192, NoToggleToOff 16384, Radio 32768, Pushbutton 65536, Combo 131072, Edit 262144, FileSelect 1048576, MultiSelect 2097152, Comb 16777216, RichText(Tx)·RadiosInUnison(Btn) 33554432.

- [ ] **Step 1: 시험을 쓴다**

```ts
// src/engine/form-read.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import { createDeadline } from "./deadline.ts";
import { readForms } from "./form-read.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";

const read = async (spec = {}) => readForms(await PDFDocument.load(await formDoc(spec), { updateMetadata: false }), createDeadline())!;
const field = (s: Awaited<ReturnType<typeof read>>, n: string) => s.fields.find((f) => f.name === n)!;

test("readForms: 7.2 의 읽을 것(종류·위젯 쪽·사각형·플래그·목록·내보내기 값·지금 값·스크립트)", async () => {
  const s = await read();
  assert.equal(s.complete, true);
  assert.equal(s.xfa, "none");
  assert.equal(field(s, FIELD.single).kind, "text");
  assert.equal(field(s, FIELD.comb).comb, true);
  assert.equal(field(s, FIELD.comb).maxLen, 5);
  assert.equal(field(s, FIELD.multi).multiline, true);
  assert.equal(field(s, FIELD.readOnly).block, "read-only");
  assert.equal(field(s, FIELD.required).required, true);
  assert.equal(field(s, FIELD.script).script, true);
  assert.equal(field(s, FIELD.radio).unison, true);
  assert.deepEqual(field(s, FIELD.radioOpt).widgets.map((w) => w.onState), ["0", "1", "2"]);
  assert.deepEqual(field(s, FIELD.radioOpt).options.map((o) => o.value), ["basic", "basic", "pro"]);
  assert.deepEqual(field(s, FIELD.combo).options, [{ value: "SEL", label: "서울" }, { value: "BUS", label: "부산" }]);
  assert.equal(field(s, FIELD.list).multiSelect, true);
  assert.equal(field(s, FIELD.check).widgets[0]!.page, 1);
  assert.deepEqual(field(s, FIELD.check).original, { kind: "check", on: false });
});

test("readForms: 겹친 이름은 duplicate-name, 순수 XFA 는 모두 xfa-only, 혼합 XFA 는 hybrid", async () => {
  assert.equal(field(await read({ duplicate: true }), FIELD.helv).block, "duplicate-name");
  const pure = await read({ xfa: true, dynamicXfa: true });
  assert.equal(pure.xfa, "pure");
  assert.ok(pure.fields.every((f) => f.block === "xfa-only"));
  assert.equal((await read({ xfa: true })).xfa, "hybrid");
});

test("readForms: 서명 칸은 signature·kind other·original null 로 막힌다", async () => {
  const s = await read({ signature: true });
  const sig = s.fields.find((f) => f.block === "signature")!;
  assert.equal(sig.kind, "other");
  assert.equal(sig.original, null);
});

test("readForms: 사슬이 깨진 칸(순환·/Parent 없음)은 broken-tree, 다른 칸은 그대로(개정 1 C2)", async () => {
  for (const spec of [{ cycle: true }, { orphan: true }]) {
    const s = await read(spec);
    assert.equal(field(s, FIELD.single).block, "broken-tree");
    assert.equal(field(s, FIELD.helv).block, null);
  }
});

test("readForms: /XFA 만 있고 /Fields [] 면 pure(개정 1 I12)", async () => {
  const s = await read({ xfaOnly: true });
  assert.equal(s.xfa, "pure");
  assert.equal(s.fields.length, 0);
});

test("readForms: 쪽에 없는 위젯은 세지 않는다 — gender 의 번호는 쪽에 달린 것만(개정 1 I14)", async () => {
  const s = await read({ strayKid: true });
  assert.deepEqual(field(s, FIELD.radio).widgets.map((w) => w.onState), ["M", "F", "M"]);
});

test("readForms: DA 크기·정렬", async () => {
  const s = await read();
  assert.equal(field(s, FIELD.auto).fontSize, 0);
  assert.equal(field(s, FIELD.helv).fontSize, 9);
  assert.equal(field(s, FIELD.helv).align, 0);
});
```

```ts
// src/engine/form-read-perf.test.ts — 500칸 읽기. 시간은 단정하지 않는다(D32 — 9.2 의 수치는 verify:forms 보고에만)
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import { createDeadline } from "./deadline.ts";
import { readForms } from "./form-read.ts";
import { manyFieldsDoc } from "./test-support/form-docs.ts";

test("readForms: 500칸(쪽 10개) 읽기", async () => {
  const pdf = await PDFDocument.load(await manyFieldsDoc(500, 10), { updateMetadata: false });
  const s = readForms(pdf, createDeadline())!;
  assert.equal(s.fields.length, 500);
  assert.equal(s.complete, true);
});
```

`manyFieldsDoc(n, pages)` 는 과제 1 이 만들었다(글 칸 n 개를 쪽마다 고르게).

- [ ] **Step 2: 실패를 본다.**

- [ ] **Step 3: 구현한다**

- `placements(ctx, pageRefs)`: 받은 쪽 ref 마다 쪽 사전의 `/Annots` 를 `lookupAs` 로 읽어 위젯 사전 → `{ page: i, annotIndex: j }`.
- `placedWidgets(walked, place)`: `walked.widgets.filter((w) => place.has(w.dict)).map((w, index) => ({ w, index }))`.
- `readField`(50줄 넘으면 `kindAndBlock`·`optionsOf`·`widgetsOf` 로 나눈다):
  - `ft = inherited(chain,"FT")`, `ff = inherited(chain,"Ff")` 수. 종류·막힘을 D7 순서로: `field.ref === null` → `direct-object`; `!chainIntact(ctx, chain)` → `broken-tree`(개정 1 C2); `/Sig` → `signature`; `/Btn` Pushbutton → `push`; `/Tx` FileSelect → `file-select`, Password → `password`, RichText → `rich-text`; ReadOnly → `read-only`; 위젯이 placements 에 하나도 없으면 `no-widget`.
  - 단추: 위젯마다 `/AP /N` 사전의 `Off` 아닌 첫 열쇠 = `onState`. 하나라도 없으면 `no-appearance`. 체크인데 켬 이름이 둘 이상이면 종류를 `radio` 로, `unison: true` 로(체크는 같은 켬 이름 위젯을 함께 켜므로 — D12, 개정 1 I14).
  - `options`: `/Opt` 항목이 문자열이면 `{value: s, label: s}`, 배열 `[e, d]` 이면 `{value: e, label: d}`. 라디오·체크의 `/Opt` 는 위젯 차례 내보내기 값이다.
  - `maxLen` = `/MaxLen` 상속 정수(0 이하·숫자 아님이면 null). comb 는 MaxLen 이 있을 때만 참.
  - `script`: chain 의 칸 사전이나 위젯에 `/AA` 가 있거나 `/A` 가 `/S /JavaScript`.
  - `original`(form-value-read.ts): 글 = `/V` 글(없으면 ""), 체크 = `/V` 이름이 `Off` 가 아니고 위젯 켬 이름에 있으면 on, 라디오 = 위젯 `/AS` 가 켬인 첫 위젯 번호(없으면 `/V` 이름과 같은 켬 이름의 첫 위젯, 그도 없으면 null), 고르기 = `/V` 문자열 하나 또는 배열(내보내기 값 그대로).
  - `font` = `fontHintOf(ctx, acroForm, effectiveDa(ctx, widgets[0], chain, acroForm))`, `fontSize` = 그 DA 의 `parseDa().size ?? 0`, `align` = `/Q` 상속(없으면 AcroForm `/Q`, 그도 없으면 0 — 0·1·2 밖이면 0).
  - 서명·누름 단추·`/FT` 를 모르는 칸은 `kind: "other"`, `original: null`, `options: []`(개정 1 I11). `widgets` 는 `placedWidgets` 차례 그대로.
- `readForms`: AcroForm 이 없으면 null. `/XFA` 가 있고 `/Fields` 가 비면 `{ fields: [], xfa: "pure", tabs, complete: true }`, `/XFA` 도 없고 `/Fields` 도 비면 null(판정 차례 — 개정 1 I12). 걸음 → 끝 칸마다 `readField`(칸 하나의 오류는 잡아 그 칸을 `direct-object` 로 막고 계속). 겹친 이름은 모두 `duplicate-name`. `xfa`: AcroForm `/XFA` 가 없으면 none, catalog `/NeedsRendering` 참이거나 끝 칸이 0 이면 pure(모든 칸 `xfa-only`), 아니면 hybrid. `tabs`: 쪽마다 `/Tabs` 이름(R·C·S) 아니면 null. 전체를 try 로 감싸 실패하면 `{ fields: [], xfa: "none", tabs: {}, complete: false }`.

- [ ] **Step 4: 통과를 본다.** (시간은 재지 않는다 — D32, verify:forms 가 기록)
- [ ] **Step 5: 커밋** — 「기능: 열 때 양식 칸 읽기 — 5단계 C 과제 5」.

---

### Task 6: 열기 응답에 칸 싣기·preserveXFA

**Files:**
- Modify: `src/engine/load.ts`(22–26), `src/engine/protocol.ts`(OpenResult 152–), `src/engine/session.ts`(openSource 111–124), `src/app/app-store.ts`(LoadedSource 44–58), `src/app/open-finish.ts`(107–116)
- Test: `src/engine/form-open.test.ts`, `src/app/open-flow.test.ts`(있으면 더함 — `rg "largeImagePages" src/app/*.test.ts` 로 찾는다)

**먼저 읽는다:** 위 파일들, `src/engine/diagnose.ts` attempt.

**Interfaces:**
- Produces: `OpenResult.forms?: FormSummary`(AcroForm 이 있을 때만 싣는다 — 없으면 키 없음, 기존 응답 바이트 그대로), `LoadedSource.forms?: FormSummary`(바탕만).

- [ ] **Step 1: 시험을 쓴다**

```ts
// src/engine/form-open.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createSession } from "./session.ts";
import { formDoc } from "./test-support/form-docs.ts";
import { readFixture } from "./test-support/fixtures.ts";
import { buildDocument } from "./build.ts";
import { session } from "./test-support/build-check.ts";
import { rotatePages } from "../core/page-ops.ts";

test("open: 양식 문서는 forms 를 싣고, 양식 없는 문서는 키가 없다", async () => {
  const s = createSession({ now: () => new Date(0) });
  const open = async (bytes: Uint8Array, id: number, sourceId: string) => {
    const r = await s.handle({ id, type: "open", sourceId, bytes: bytes.slice().buffer }); // protocol.ts 258 의 open 갈래
    assert.ok(r.response.ok && r.response.type === "open");
    return r.response.result;
  };
  assert.ok((await open(await formDoc({}), 1, "a")).forms!.fields.length > 0);
  const plain = await open(new Uint8Array(readFixture("ko-nanumgothic.pdf")), 2, "b");
  assert.equal(Object.hasOwn(plain, "forms"), false);
});

test("GC16 ②: preserveXFA 를 더해도 양식 문서의 다시 쓰기 바이트가 같다(기준 해시)", async () => {
  const { sources, state } = await session([["a", await formDoc({ xfa: true })]]);
  const out = await buildDocument(sources, rotatePages(state, [state.order[0]!], 90), { now: new Date(0) });
  assert.equal(createHash("sha256").update(out.bytes).digest("hex"), "<과제 6 Step 2 에서 main eb8e14b 로 뽑은 값>");
});
```

두 번째 시험의 해시는 **이 과제를 시작할 때 load.ts 를 고치기 전에** 같은 시험을 돌려 뽑아 박는다(Step 2). `open` 요청의 정확한 모양은 protocol.ts 의 EngineRequest `open` 갈래를 읽어 맞춘다.

- [ ] **Step 2: 기준을 뽑고 실패를 본다** — load.ts 를 고치기 전 두 번째 시험의 해시를 출력해 박고, 첫 시험이 FAIL 인지 본다.

- [ ] **Step 3: 구현한다**
  - `load.ts`: `PDFDocument.load(bytes, { password?, parseSpeed: ParseSpeeds.Fastest, updateMetadata: false, preserveXFA: true })` — 주석 "5단계 C D1: getForm 을 쓰지 않지만 어디서든 불리면 XFA 를 지우지 않게 하는 안전망. 이 옵션은 getForm 안에서만 읽힌다(설치본 PDFDocument.ts 384)".
  - `session.ts` openSource: `const forms = formsOf(doc);` 후 `...(forms === null ? {} : { forms })`. `formsOf` 는 새 파일이 아니라 `form-read.ts` 에 `export function readFormsSafe(doc: OpenedDocument): FormSummary | null` 로 둔다(pdfOf(doc) → readForms(pdf, createDeadline({ timeLimitMs: FORM_READ_TIME_LIMIT_MS })), 예외는 잡아 `{ fields: [], xfa: "none", tabs: {}, complete: false }` 와 오류 이름만 콘솔 경고).
  - protocol.ts OpenResult 에 `forms?: FormSummary;`(주석: 바탕·끼워 넣은 문서 모두 엔진은 읽지만 앱은 바탕 것만 쓴다 — D6).
  - app-store.ts LoadedSource 에 `readonly forms?: FormSummary;`, open-finish.ts 의 바탕 조립에 `...(result?.forms === undefined ? {} : { forms: result.forms })`.

- [ ] **Step 4: 통과를 본다** — `npm test`·`npm run typecheck`.
- [ ] **Step 5: 커밋** — 「기능: 열기 응답에 양식 칸 요약 — 5단계 C 과제 6」. 보고: "preserveXFA — context7 `/cantoo-scribe/pdf-lib` Work with XFA Forms + 설치본 PDFDocument.ts 197·384".

---

### Task 7: 글꼴 준비와 DR 등록·남는 글꼴 빼기

**Files:**
- Create: `src/engine/form-dr.ts`, `src/engine/form-fonts.ts`, `src/engine/test-support/form-read-out.ts`(이 과제는 `firstWidget` 하나만 — 과제 8 이 나머지를 더한다, 개정 2 m3)
- Test: `src/engine/form-fonts.test.ts`, `src/engine/form-dr.test.ts`

**먼저 읽는다:** `src/engine/subset-font.ts`(embedSubset 63–75 — async, 부분 글꼴 하나를 넣는다), `src/engine/font-shelf.ts`(create·font·fontkit), `src/engine/object-assets.ts`(registerFontkit 꼴), `src/engine/draw-text.ts`(글리프 모으기 25–46). 설치본 `PDFDocument.embedStandardFont`(1610), fontkit `glyphsForString`(types 179 — context7 `/foliojs/fontkit` 확인됨).

**Interfaces:**

```ts
// form-dr.ts
/** AcroForm /DR /Font 의 사본에 글꼴을 넣고 그 이름을 돌려준다(같은 ref 가 이미 있으면 그 이름). owned = 이 저장이 만든 사본(두 번 베끼지 않음) */
export function registerDrFont(ctx: PDFContext, acroForm: PDFDict, font: PDFFont, owned: WeakSet<PDFDict>): string;
/**
 * D29(조정자 판정 I16 ⓐ): registered(이 저장이 넣은 이름 → 글꼴 ref) 가운데 남은 위젯(쪽 /Annots 에 달린 위젯)의
 * /AP /N 스트림 /Resources /Font 값이나 /DA 글꼴 이름이 가리키지 않는 것을 /DR /Font 에서 뺀다. 뺀 개수
 */
export function pruneFillFonts(pdf: PDFDocument, acroForm: PDFDict, registered: ReadonlyMap<string, PDFRef>): number;
// form-fonts.ts
export interface PickedFont { readonly font: PDFFont; readonly key: string; readonly substitute: boolean }
export interface FormFonts {
  /**
   * 칸 하나의 글꼴(D10). text = 그 칸의 displayText. sans 면 **그 칸 전용** 부분 글꼴을 새로 넣는다(칸의 위젯끼리만 나눔).
   * 표준 14 는 이름별로 한 번 넣어 나눈다. 그릴 수 없는 글자(Noto 글리프 0, 줄바꿈 제외)면 null.
   * sans 가 필요한데 짐에 sans-400 이 없으면 EngineError("font-unavailable") — 부르는 쪽(과제 10)은 결과에 위젯이 남은 칸만 부른다(C1)
   */
  forField(text: string, hint: FontHint): Promise<PickedFont | null>;
  readonly registered: ReadonlyMap<string, PDFRef>;
}
export function prepareFormFonts(pdf: PDFDocument, acroForm: PDFDict, assets: AssetPayload): FormFonts;
```

- [ ] **Step 1: 시험을 쓴다**

```ts
// src/engine/form-fonts.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { prepareFormFonts } from "./form-fonts.ts";
import { formDoc } from "./test-support/form-docs.ts";
import { fontPayload } from "./test-support/fonts.ts";
import { EngineError } from "./errors.ts";

const HELV = { family: "helvetica", bold: false, standard: true } as const;
const open = async () => {
  const pdf = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  return { pdf, acro: pdf.context.lookup(pdf.catalog.get(PDFName.of("AcroForm")), PDFDict) };
};

test("forField: 한글 칸마다 다른 부분 글꼴, 영문은 같은 표준 14 를 나눈다, 모두 DR 사본에 든다(D10·I16)", async () => {
  const { pdf, acro } = await open();
  const drBefore = acro.get(PDFName.of("DR"));
  const fonts = prepareFormFonts(pdf, acro, { images: {}, fonts: fontPayload("sans-400") } as never);
  const k1 = (await fonts.forField("홍길동", HELV))!;
  const k2 = (await fonts.forField("서울", HELV))!;
  const e1 = (await fonts.forField("abc", { ...HELV, family: "times" }))!;
  const e2 = (await fonts.forField("xyz", { ...HELV, family: "times" }))!;
  assert.equal(k1.substitute, true);
  assert.notEqual(k1.font.ref, k2.font.ref);
  assert.notEqual(k1.key, k2.key);
  assert.equal(e1.font.ref, e2.font.ref);
  assert.equal(e1.substitute, false);
  const font = pdf.context.lookup(pdf.context.lookup(acro.get(PDFName.of("DR")), PDFDict).get(PDFName.of("Font")), PDFDict);
  for (const k of [k1, k2, e1]) assert.equal(font.get(PDFName.of(k.key)), k.font.ref); // M3: DA 가 가리킬 이름 = 등록한 ref
  assert.notEqual(acro.get(PDFName.of("DR")), drBefore); // 사본(GC16 ③)
  assert.deepEqual([...fonts.registered.values()].sort(), [k1.font.ref, k2.font.ref, e1.font.ref].sort());
});

test("forField: Noto 에 없는 글자는 null", async () => {
  const { pdf, acro } = await open();
  const fonts = prepareFormFonts(pdf, acro, { images: {}, fonts: fontPayload("sans-400") } as never);
  assert.equal(await fonts.forField("☑", { family: null, bold: false, standard: false }), null);
});

test("forField: 짐에 sans-400 이 없으면 영문은 되고 한글에서만 font-unavailable(C1)", async () => {
  const { pdf, acro } = await open();
  const fonts = prepareFormFonts(pdf, acro, { images: {}, fonts: {} } as never);
  assert.ok(await fonts.forField("abc", HELV));
  await assert.rejects(fonts.forField("홍길동", HELV), (e) => e instanceof EngineError && e.code === "font-unavailable");
});
```

```ts
// src/engine/form-dr.test.ts — D29
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { pruneFillFonts } from "./form-dr.ts";
import { prepareFormFonts } from "./form-fonts.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";
import { fontPayload } from "./test-support/fonts.ts";
import { firstWidget } from "./test-support/form-read-out.ts"; // 이름 → 쪽에 달린 첫 위젯 사전(과제 8 이 만들고 여기서 쓰려면 과제 7 이 먼저 둔다 — 과제 7 에서 form-read-out.ts 에 이 함수만 만든다)

const HELV = { family: "helvetica", bold: false, standard: true } as const;
async function twoKorean() {
  const pdf = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  const acro = pdf.context.lookup(pdf.catalog.get(PDFName.of("AcroForm")), PDFDict);
  const fonts = prepareFormFonts(pdf, acro, { images: {}, fonts: fontPayload("sans-400") } as never);
  const k1 = (await fonts.forField("홍길동", HELV))!, k2 = (await fonts.forField("서울", HELV))!;
  const fontDict = () => pdf.context.lookup(pdf.context.lookup(acro.get(PDFName.of("DR")), PDFDict).get(PDFName.of("Font")), PDFDict);
  return { pdf, acro, fonts, k1, k2, fontDict };
}

test("pruneFillFonts: 남은 위젯이 가리키지 않는 채우기 글꼴만 DR 에서 뺀다, 원래 DR 글꼴은 건드리지 않는다", async () => {
  const { pdf, acro, fonts, k1, k2, fontDict } = await twoKorean();
  const w = firstWidget(pdf, FIELD.single);
  w.set(PDFName.of("AP"), pdf.context.obj({ N: pdf.context.register(pdf.context.formXObject([], { Resources: { Font: { [k1.key]: k1.font.ref } } })) }));
  assert.equal(pruneFillFonts(pdf, acro, fonts.registered), 1);
  assert.equal(fontDict().get(PDFName.of(k1.key)), k1.font.ref);
  assert.equal(fontDict().get(PDFName.of(k2.key)), undefined);
  assert.ok(fontDict().get(PDFName.of("Helv")) !== undefined && fontDict().get(PDFName.of("KR")) !== undefined);
});

test("pruneFillFonts: /DA 만 가리켜도 남긴다", async () => {
  const { pdf, acro, fonts, k1, k2, fontDict } = await twoKorean();
  firstWidget(pdf, FIELD.single).set(PDFName.of("DA"), PDFString.of(`/${k1.key} 0 Tf 0 g`));
  firstWidget(pdf, FIELD.memo).set(PDFName.of("DA"), PDFString.of(`/${k2.key} 10 Tf 0 g`));
  assert.equal(pruneFillFonts(pdf, acro, fonts.registered), 0);
  assert.equal(fontDict().get(PDFName.of(k2.key)), k2.font.ref);
});
```

`EngineError` 의 파일·`code` 필드 이름은 `src/engine/` 에서 `rg "class EngineError"` 로 읽어 맞춘다. `firstWidget(pdf, name)` 은 과제 7 이 `src/engine/test-support/form-read-out.ts` 를 만들며 먼저 둔다(과제 8 이 나머지 읽기 함수를 더한다 — 주인은 여전히 과제 8 의 도우미 묶음, 개정 2 m3).

- [ ] **Step 2: 실패를 본다.**

- [ ] **Step 3: 구현한다**
  - `registerDrFont`: `/DR` 을 lookup 해 `owned` 에 없으면 `clone(ctx)`(없으면 `ctx.obj({})`), 그 `/Font` 도 clone 해 둘 다 `owned` 에 넣는다. 이미 같은 `font.ref` 를 가리키는 열쇠가 있으면 그 이름. 아니면 `font.name` 에서 `[A-Za-z0-9_+-]` 밖 글자를 `_` 로 바꾼 이름, 겹치면 `_2`, `_3` …. `acroForm.set("DR", dr)`, `dr.set("Font", fontDict)`.
  - `prepareFormFonts`: 즉시 돌려주고, 첫 sans 요청 때 `FontShelf.create(assets.fonts)` → `pdf.registerFontkit(shelf.fontkit())` 를 한 번 한다(짐에 `sans-400` 이 없으면 그때 `font-unavailable`). `forField`: `fieldFont(text, hint)`; sans 면 `shelf.font("sans-400").glyphsForString(text)` 에 글리프 0 이 있으면(줄바꿈 제외) null, 아니면 그 칸의 글리프 번호(겹침 제거)로 `await embedSubset(pdf, shelf, "sans-400", ids)` — **칸마다 새로**(같은 글자라도 나누지 않는다 — D10·D29). 표준 글꼴은 이름별로 기억해 한 번만 `embedStandardFont`. 고른 글꼴을 `registerDrFont` 해 `registered.set(key, font.ref)`, `{ font, key, substitute: isSubstitute(f, hint) }`.
  - `pruneFillFonts`: 쪽 트리의 `/Annots` 를 돌며(위젯만) `/AP /N`(스트림 또는 상태 사전의 스트림들)의 `/Resources /Font` 값 ref 집합과 `/DA` 의 `parseDa().font` 이름 집합을 모은다. `registered` 에서 이름도 ref 도 쓰이지 않은 것을 `/DR /Font` 에서 `delete`. 객체 자체는 쓸기가 치운다(D29).

- [ ] **Step 4: 통과를 본다.**
- [ ] **Step 5: 커밋** — 「기능: 양식 글꼴 준비·DR 등록·남는 글꼴 빼기 — 5단계 C 과제 7」.

---

### Task 8: 글 칸·고르기 칸 채우기와 채우기 시험 도우미

**Files:**
- Create: `src/engine/form-fill-text.ts`, `src/engine/test-support/form-session.ts`(**다시 내보내기만** — 시험은 모두 이 경로에서 가져온다, 개정 2 m4), `src/engine/test-support/form-session-fill.ts`(채우기·다시 열기: `fillAndReload`·`fillDirect`·`Reloaded`), `src/engine/test-support/form-read-out.ts`(사전 읽기 — 과제 7 이 `firstWidget` 으로 연 파일에 더함), `src/engine/test-support/form-ap-text.ts`(모양 글 읽기) — 세 도우미의 주인은 이 과제다(개정 1 M1). 과제 9·10·11·17 은 여기에 더하기만 한다. 도우미 몸통은 나눈 파일에 두고 `form-session.ts` 는 `export * from "./form-session-fill.ts"` 같은 다시 내보내기 줄만 가진다 — 과제 10 이 `form-session-build.ts`(`formState`·`saveFilled`·`previewFilled`)와 `form-session-b3.ts`(`planAndSaveCounts`·`widgetSnapshot`·`fontToUnicodeText`)를 더하고 줄 하나씩 더한다(개정 2 m4).
- Test: `src/engine/form-fill-text.test.ts`

**먼저 읽는다:** 설치본 `api/form/appearances.ts`(105 normalizeAppearance, 417·507·572 공급자 — DA 읽기·덮기), `api/form/PDFField.ts`(463–487 createAppearanceStream), `core/acroform/utils.ts`(40 createPDFAcroField), `api/form/PDFTextField.ts`(61 of). `PDFDropdown.of`·`PDFOptionList.of` 의 시그니처도 같은 꼴인지 읽는다. `src/engine/pdfjs-view.ts`(PDF.js 로 여는 길).

**Interfaces:**
- Consumes: `WalkedField`, `PlacedWidget`, `effectiveDa`, `daWithFont`, `FormFonts`, `FormField`, `FieldValue`, `displayText`.
- Produces:
  - `fillTextLike(pdf: PDFDocument, acroForm: PDFDict, walked: WalkedField, field: FormField, value: FieldValue, widgets: readonly PlacedWidget[], fonts: FormFonts): Promise<TextFillResult>`, `TextFillResult = { outcome: "filled" | "substitute" | "undrawable"; originalDa: ReadonlyMap<PDFDict, PDFObject | undefined>; apRefs: ReadonlyMap<PDFDict, PDFRef> }`(칸·위젯 사전 → 원래 `/DA`, 없던 열쇠는 undefined / 위젯 사전 → 단 `/AP /N` ref — 개정 2 N2) — 던지면 그 칸은 하나도 바뀌지 않은 채다(D25).
  - 도우미(시험 전용):

```ts
// test-support/form-session-fill.ts(form-session.ts 가 다시 내보냄)
export interface Reloaded { readonly bytes: Uint8Array; readonly pdf: PDFDocument }
/** formDoc(spec) 에 값을 채워 저장한 뒤 다시 연다. 과제 8·9 는 fillDirect 길, 과제 10 이 본문을 buildDocument 길로 바꾼다(시그니처 그대로) */
export function fillAndReload(values: Readonly<Record<string, FieldValue>>, spec?: FormDocSpec): Promise<Reloaded>;
/** 파이프라인 없이: load → readForms → walkFields → placements(ctx, getPages refs) → placedWidgets → fillTextLike/fillButtons → save → load */
export function fillDirect(values: Readonly<Record<string, FieldValue>>, spec?: FormDocSpec): Promise<Reloaded>;
// test-support/form-read-out.ts — 다시 연 문서에서 이름으로 사전을 읽는다
export function rawDa(r: Reloaded, name: string): string;          // 첫 위젯 /DA(없으면 상속)
export function daOf(r: Reloaded, name: string): DaParts;
export function rawV(r: Reloaded, name: string): string | string[] | null;
export function rawVName(r: Reloaded, name: string): string | null;
export function rawI(r: Reloaded, name: string): number[] | null;
export function asStates(r: Reloaded, name: string): string[];      // 쪽에 달린 위젯 차례
export function drFontRef(r: Reloaded, key: string): PDFRef | null;
export function apFontRefs(r: Reloaded, name: string): PDFRef[];    // 위젯 /AP /N /Resources /Font 값
export function apStreamText(r: Reloaded, name: string): string;     // 첫 위젯 /AP /N 스트림을 풀어 latin1 로(개정 2 m3)
export function firstWidget(pdf: PDFDocument, name: string): PDFDict; // 이름 → 쪽에 달린 첫 위젯(과제 7 이 먼저 둔다)
// test-support/form-ap-text.ts — 개정 1 I1: PDF.js getTextContent 는 주석 모양 글을 싣지 않는다(탐침)
/** 위젯 /AP /N 스트림을 같은 문서에 더한 빈 쪽(크기 = BBox)의 내용으로 `q /FormAp Do Q` 로 찍어 저장하고, PDF.js 로 그 쪽 getTextContent → ToUnicode 를 거친 글 */
export function apText(r: Reloaded, name: string, widget?: number): Promise<string>;
/** 같은 길로 글 조각과 x·너비(BBox 넘침 판정) */
export function apItems(r: Reloaded, name: string): Promise<{ str: string; x: number; width: number; boxWidth: number }[]>;
```

- [ ] **Step 1: 시험을 쓴다**

```ts
// src/engine/form-fill-text.test.ts — 9.1 C ②③ 과 크기 0·comb·여러 줄
import { test } from "node:test";
import assert from "node:assert/strict";
import { fillAndReload } from "./test-support/form-session.ts";
import { apFontRefs, apStreamText, daOf, drFontRef, rawDa, rawI, rawV } from "./test-support/form-read-out.ts";
import { fillDirect } from "./test-support/form-session.ts";
import type { FormFonts } from "./form-fonts.ts";
import { apItems, apText } from "./test-support/form-ap-text.ts";
import { FIELD } from "./test-support/form-docs.ts";

test("한글 값: 모양 글을 ToUnicode 로 읽으면 같은 글, '?' 없음(②), DA 이름이 DR 에서 AP 의 글꼴 ref 와 같다(③·M3)", async () => {
  const r = await fillAndReload({ [FIELD.single]: { kind: "text", text: "홍길동" } });
  assert.equal(await apText(r, FIELD.single), "홍길동");
  const key = daOf(r, FIELD.single).font!;
  assert.deepEqual(apFontRefs(r, FIELD.single), [drFontRef(r, key)]);
});

test("크기 0 칸은 저장 뒤에도 DA 크기 0·색 그대로(D9)", async () => {
  const r = await fillAndReload({ [FIELD.auto]: { kind: "text", text: "abc" } });
  assert.equal(daOf(r, FIELD.auto).size, 0);
  assert.match(rawDa(r, FIELD.auto), /0 0 1 rg/);
});

test("/MK /R 90 위젯도 글이 읽힌다", async () => {
  const r = await fillAndReload({ [FIELD.rotated]: { kind: "text", text: "ABC" } });
  assert.equal(await apText(r, FIELD.rotated), "ABC");
});

test("comb·여러 줄 칸이 그려진다", async () => {
  const r = await fillAndReload({ [FIELD.comb]: { kind: "text", text: "12345" }, [FIELD.multi]: { kind: "text", text: "첫 줄\n둘째 줄" } });
  assert.equal((await apText(r, FIELD.comb)).replace(/\s+/g, ""), "12345");
  assert.equal((await apText(r, FIELD.multi)).replace(/\s+/g, ""), "첫줄둘째줄");
});

test("긴 한글 여러 줄 값은 고정 크기·크기 0 칸 모두 칸 너비 안에서 줄을 바꾼다(M9)", async () => {
  const long = "가나다라마바사아자차카타파하".repeat(6);
  const r = await fillAndReload({ [FIELD.multi]: { kind: "text", text: long }, [FIELD.memoAuto]: { kind: "text", text: long } });
  for (const name of [FIELD.multi, FIELD.memoAuto]) {
    const items = await apItems(r, name);
    assert.ok(items.length > 1, name);
    for (const it of items) assert.ok(it.x + it.width <= it.boxWidth + 0.5, `${name} ${it.str}`);
  }
});

test("콤보는 라벨을 그리고 /V 는 내보내기 값, 목록은 /I 오름차순", async () => {
  const r = await fillAndReload({ [FIELD.combo]: { kind: "choice", values: ["BUS"] }, [FIELD.list]: { kind: "choice", values: ["ja", "ko"] } });
  assert.equal(await apText(r, FIELD.combo), "부산");
  assert.equal(rawV(r, FIELD.combo), "BUS");
  assert.deepEqual(rawI(r, FIELD.list), [0, 2]);
});

test("한글·영문 섞인 목록에서 영문만 골라도 모양에 '?' 가 없다(I3)", async () => {
  const r = await fillAndReload({ [FIELD.listKo]: { kind: "choice", values: ["A"] } });
  const t = await apText(r, FIELD.listKo);
  assert.ok(t.includes("기타") && !t.includes("?"), t);
});

test("모양을 만드는 동안 던지면 그 칸의 /V·/AP·/DA 가 그대로다(C2)", async () => {
  const before = await fillDirect({}); // 채움 없이 저장·다시 열기 — 비교 기준
  const throwing: FormFonts = { registered: new Map(), forField: async () => ({ font: { name: "X", ref: undefined, encodeText() { throw new Error("시험"); } } as never, key: "X", substitute: false }) };
  const r = await fillDirect({ [FIELD.helv]: { kind: "text", text: "new" } }, {}, { fonts: throwing });
  assert.equal(rawV(r, FIELD.helv), "old");
  assert.equal(rawDa(r, FIELD.helv), "/Helv 9 Tf 0 g");
  assert.equal(apStreamText(r, FIELD.helv), apStreamText(before, FIELD.helv)); // 풀어 본 /AP /N 내용 = 심은 AP-HELV
  assert.match(apStreamText(r, FIELD.helv), /AP-HELV/);
});
```

`FIELD.memoAuto` 는 과제 1 이 만든다. C2 시험의 대리 주입은 `fillDirect(values, spec, { fonts?: FormFonts })` 셋째 인자(시험 전용 선택)로 한다.

- [ ] **Step 2: 실패를 본다.**

- [ ] **Step 3: 구현한다**

```ts
// src/engine/form-fill-text.ts (핵심) — 글·고르기 칸 모양(5단계 C D9·D13·D25). pdf-lib 공급자를 정한 글꼴로 직접 부른다. setText 는 getForm 을 부르므로 쓰지 않는다(D1).
import {
  PDFDict, PDFHexString, PDFName, PDFString, PDFTextField, PDFDropdown, PDFOptionList, PDFWidgetAnnotation,
  createPDFAcroField, defaultDropdownAppearanceProvider, defaultOptionListAppearanceProvider, defaultTextFieldAppearanceProvider, normalizeAppearance,
} from "@cantoo/pdf-lib";
import type { PDFDocument, PDFFont, PDFObject, PDFOperator, PDFRef } from "@cantoo/pdf-lib";

function appearanceRef(pdf: PDFDocument, widget: PDFWidgetAnnotation, ops: PDFOperator[], font: PDFFont): PDFRef {
  const { width, height } = widget.getRectangle();
  const stream = pdf.context.formXObject(ops, {
    Resources: { Font: { [font.name]: font.ref } },
    BBox: pdf.context.obj([0, 0, width, height]),
    Matrix: pdf.context.obj([1, 0, 0, 1, 0, 0]),
  }); // 설치본 PDFField.createAppearanceStream(463–487)과 같은 꼴
  return pdf.context.register(stream);
}

const hex = (s: string) => PDFHexString.fromText(s);
const KEYS = ["V", "I", "DA"] as const;

/** 칸 사전·위젯 사전의 바꿀 열쇠를 찍어 두고, 던지면 되돌린다(D25 — 값과 모양이 갈린 칸을 남기지 않는다) */
function snapshot(dicts: readonly PDFDict[]): () => void {
  const saved = dicts.map((d) => [d, [...KEYS, "AP"].map((k) => [k, d.get(PDFName.of(k))] as const)] as const);
  return () => { for (const [d, kv] of saved) for (const [k, v] of kv) v === undefined ? d.delete(PDFName.of(k)) : d.set(PDFName.of(k), v as PDFObject); };
}

/** /V 를 쓴다: 글 = 글, 고르기 = 내보내기 값(여럿이면 배열). 목록은 /I 오름차순, 콤보는 /I 를 뺀다 */
function writeValue(pdf: PDFDocument, dict: PDFDict, field: FormField, value: FieldValue): void {
  if (value.kind === "text") { dict.set(PDFName.of("V"), hex(value.text)); return; }
  if (value.kind !== "choice") return;
  dict.set(PDFName.of("V"), value.values.length === 1 ? hex(value.values[0]!) : pdf.context.obj(value.values.map(hex)));
  if (field.kind === "list") dict.set(PDFName.of("I"), pdf.context.obj(value.values.map((v) => field.options.findIndex((o) => o.value === v)).sort((a, b) => a - b)));
  else dict.delete(PDFName.of("I"));
}
```

`fillTextLike` 본문(50줄 안 — 넘으면 `drawAll` 을 떼어 낸다):
1. `text = displayText(field, value)`; `picked = await fonts.forField(text, field.font)`; null 이면 `{ outcome: "undrawable", originalDa: new Map(), apRefs: new Map() }`(아무것도 쓰지 않는다).
2. `restore = snapshot([walked.dict, ...widgets.map((p) => p.w.dict)])`. 아래 3–5 를 `try` 로 감싸 던지면 `restore()` 후 다시 던진다(과제 10 의 칸별 try 가 `skipped` 로 센다).
3. **그리기 단계** — 공급자가 읽을 값만 잠시 둔다: 글이면 `/V` = 값, 고르기면 `/V` = 라벨(D13). `acro = createPDFAcroField(walked.dict, walked.ref!)`(사슬은 과제 5 가 검증 — 깨진 칸은 여기 오지 않는다); 종류별 `PDFTextField.of(acro, ref, pdf)`·`PDFDropdown.of`·`PDFOptionList.of`. 위젯마다 `da = daWithFont(effectiveDa(ctx, w.dict, walked.chain, acroForm), picked.key)` 를 먼저 위젯에 두고(공급자가 크기·색을 읽는다) `ops = normalizeAppearance(provider(f, PDFWidgetAnnotation.fromDict(w.dict), picked.font)).normal` 을 **배열에 모은다**. 이 단계에서는 `/AP` 를 쓰지 않는다.
4. **쓰기 단계** — 모든 위젯의 연산이 모인 뒤: `writeValue(pdf, walked.dict, field, value)`(라벨을 내보내기 값으로), 칸 사전 `/DA` 는 찍어 둔 원래 값으로(공급자가 덮었으면 — 없던 열쇠면 지운다, M11), 위젯마다 `/DA` = `da`(공급자가 덮은 `0 0 1 rg\n/Helvetica 16 Tf` 를 되돌림 — 탐침), `/AP` = `{ N: appearanceRef(...) }`(`/D`·`/R` 은 버린다).
5. `{ outcome: picked.substitute ? "substitute" : "filled", originalDa, apRefs }` — `originalDa` 는 2 에서 찍어 둔 칸·위젯 `/DA`, `apRefs` 는 4 에서 단 위젯별 `/AP /N` ref. 반환은 `TextFillResult`(과제 10 의 D31 되돌림이 `originalDa` 를 쓴다).

- [ ] **Step 4: 통과를 본다.**
- [ ] **Step 5: 커밋** — 「기능: 글·고르기 칸 채우기와 시험 도우미 — 5단계 C 과제 8」. 보고: 공급자·createPDFAcroField·PDFWidgetAnnotation.fromDict·formXObject 설치본 확인, context7 `/cantoo-scribe/pdf-lib`(per-field updateAppearances 예).

---

### Task 9: 체크·라디오 채우기

**Files:**
- Create: `src/engine/form-fill-buttons.ts`
- Test: `src/engine/form-fill-buttons.test.ts`

**먼저 읽는다:** `src/engine/build-form-buttons.ts`(fixButtonKids — 기존 /Opt·/V 맞추기 규칙), 과제 5 의 onState 읽기.

**Interfaces:**
- Consumes: `PlacedWidget`(과제 4·5 — index 는 `placedWidgets` 가 쪽에 달린 위젯만 센 차례 = 열 때 `field.widgets` 차례, 개정 1 I14).
- Produces: `fillButtons(walked: WalkedField, field: FormField, value: FieldValue, widgets: readonly PlacedWidget[]): "filled" | "skipped"`.

- [ ] **Step 1: 시험을 쓴다**

```ts
// src/engine/form-fill-buttons.test.ts — 9.1 C ⑧ 과 D12
import { test } from "node:test";
import assert from "node:assert/strict";
import { fillAndReload } from "./test-support/form-session.ts";
import { asStates, rawVName } from "./test-support/form-read-out.ts";
import { pdfjsFieldObjects } from "./test-support/form-pdfjs.ts";
import { FIELD } from "./test-support/form-docs.ts";

test("체크: /V 와 모든 위젯 /AS 가 켬 이름", async () => {
  const r = await fillAndReload({ [FIELD.check]: { kind: "check", on: true } });
  assert.equal(rawVName(r, FIELD.check), "Yes");
  assert.deepEqual(asStates(r, FIELD.check), ["Yes"]);
});

test("라디오 /Opt 겹친 내보내기 값: 둘째 위젯을 고르면 둘째만 켜지고 /V 는 그 켬 이름 '1'", async () => {
  const r = await fillAndReload({ [FIELD.radioOpt]: { kind: "radio", widget: 1 } });
  assert.equal(rawVName(r, FIELD.radioOpt), "1");
  assert.deepEqual(asStates(r, FIELD.radioOpt), ["Off", "1", "Off"]);
});

test("RadiosInUnison: 켬 이름이 같은 위젯이 함께 켜진다", async () => {
  const r = await fillAndReload({ [FIELD.radio]: { kind: "radio", widget: 0 } });
  assert.deepEqual(asStates(r, FIELD.radio), ["M", "Off", "M"]);
});

test("쪽에 없는 위젯이 /Kids 맨 앞에 있어도 번호는 쪽에 달린 것만 센다(I14)", async () => {
  const r = await fillAndReload({ [FIELD.radio]: { kind: "radio", widget: 1 } }, { strayKid: true });
  assert.equal(rawVName(r, FIELD.radio), "F");
  assert.deepEqual(asStates(r, FIELD.radio), ["Off", "F", "Off"]);
});

test("PDF.js getFieldObjects 로 다시 읽어도 같은 값(①) — 라디오는 내보내기 값, 위젯 구분은 /AS(I2)", async () => {
  const r = await fillAndReload({ [FIELD.check]: { kind: "check", on: true }, [FIELD.radioOpt]: { kind: "radio", widget: 2 } });
  const objs = await pdfjsFieldObjects(r); // Map — 설치본 api.d.ts 1243
  assert.equal(objs.get(FIELD.check)!.find((o) => o.value !== undefined)!.value, "Yes");
  // 첫 항목은 부모 {} — 값 있는 항목만 본다. 값은 /Opt 의 내보내기 값(탐침: [{}, {value:"pro", exportValues:"basic"}, …])
  assert.equal(objs.get(FIELD.radioOpt)!.find((o) => o.value !== undefined)!.value, "pro");
  assert.deepEqual(asStates(r, FIELD.radioOpt), ["Off", "Off", "2"]);
});
```

`src/engine/test-support/form-pdfjs.ts`(새 도우미 — 과제 8 의 도우미 묶음에 더함): `pdfjsFieldObjects(r): Promise<Map<string, { value?: unknown; exportValues?: unknown }[]>>`(legacy `getDocument` → `getFieldObjects()`, 설치본 Map). `rawVName`·`asStates` 는 과제 8 의 form-read-out.ts 에 있다.

- [ ] **Step 2: 실패를 본다.**

- [ ] **Step 3: 구현한다**

```ts
// src/engine/form-fill-buttons.ts (핵심) — 체크·라디오(5단계 C D12). 모양을 그리지 않고 /V·/AS 만 쓴다. pdf-lib select 는 /Opt 순서가 어긋날 수 있어 쓰지 않는다.
const OFF = PDFName.of("Off");

function onNames(field: FormField, value: FieldValue): ReadonlySet<string> {
  if (value.kind === "check") return value.on ? new Set(field.widgets.map((w) => w.onState!).filter((s) => s !== null)) : new Set();
  if (value.kind !== "radio" || value.widget === null) return new Set();
  return new Set([field.widgets[value.widget]?.onState ?? ""].filter((s) => s !== ""));
}

export function fillButtons(walked: WalkedField, field: FormField, value: FieldValue, widgets: readonly PlacedWidget[]): "filled" | "skipped" {
  if (value.kind === "radio" && value.widget !== null && field.widgets[value.widget] === undefined) return "skipped";
  const on = onNames(field, value);
  walked.dict.set(PDFName.of("V"), on.size === 0 ? OFF : PDFName.of([...on][0]!));
  for (const { w, index } of widgets) {
    const state = field.widgets[index]?.onState ?? null;
    const lit = state !== null && on.has(state) && (value.kind === "check" || field.unison || (value.kind === "radio" && index === value.widget));
    w.dict.set(PDFName.of("AS"), lit ? PDFName.of(state) : OFF);
  }
  return "filled";
}
```

`widgets` 는 결과 쪽에 남은 위젯만이고 `index` 로 열 때의 `field.widgets` 와 맞춘다. 지운 쪽에 있던 위젯은 `/AS` 를 쓰지 않는다(그 위젯은 쓸기가 치운다).

- [ ] **Step 4: 통과를 본다.**
- [ ] **Step 5: 커밋** — 「기능: 체크·라디오 칸 채우기 — 5단계 C 과제 9」. 보고: pdfjs `getFieldObjects` 설치본 Map·context7 차이.

---

### Task 10: 파이프라인 걸이·XFA·알림·요약 글, B1·B3 와의 맞물림

**Files:**
- Create: `src/engine/form-fill.ts`(fillForms — 고르기·글꼴·차례), `src/engine/form-fill-one.ts`(fillOne·값 검사), `src/engine/form-finish.ts`(파이프라인 끝: flush·남는 글꼴 빼기·마지막 쓸기 — 과제 11 이 굳히기를 더한다), `src/engine/form-finish-judge.ts`(지우기 뒤 판정·DA 되돌림 — 개정 2), `src/engine/form-notices.ts`, `src/app/form-download-text.ts`(요약 글 — 개정 1 I4 로 과제 16 에서 옮김), `src/app/split-forms.ts`(나누기 조각의 양식 셈 합치기 — 개정 2 N5), `src/engine/test-support/form-session-build.ts`·`form-session-b3.ts`(개정 2 m4)
- Modify: `src/engine/build.ts`(rewritePipeline 203–204 사이 한 줄, 211 뒤 한 줄, report 에 두 필드, buildDocument 의 알림 한 줄), `src/engine/build-notices.ts`(BuildNotice 셋, BuildDetail 선택 필드 하나, RewriteReport 두 필드), `src/app/download-text.ts`(121 의 `satisfies Record<BuildNotice, NoticeWriter>` 표에 세 열쇠 — 이 과제에서 등록해야 typecheck 가 선다), `src/app/split-text.ts`(`mergeNotices` 26 에 양식 셈 한 줄 — 개정 2 N5), `src/engine/test-support/form-session.ts`(다시 내보내기 줄만), `src/engine/test-support/form-session-fill.ts`(fillAndReload 를 buildDocument 길로)
- Test: `src/engine/form-fill.test.ts`, `src/engine/form-redact.test.ts`, `src/engine/form-pages.test.ts`, `src/app/form-download-text.test.ts`, `src/app/split-forms.test.ts`

**먼저 읽는다:** `src/engine/build.ts` 188–248, `src/engine/build-notices.ts` 47–80·150–·181–, `src/engine/build-doc-rights.ts`(dropXfa 14), `src/engine/build-scrub-hook.ts`, `src/engine/build-sweep.ts`(sweepWithReach 143), `src/engine/remnant-annots.ts`, `src/engine/remnant-plan.ts`, `src/core/preview-state.ts`, `src/app/download-text.ts`(45 NoticeWriter, 121 표, 127–133 noticeText·noticeLines), B3 의 D15 셈 같음 시험(`rg "D15" src/engine/*.test.ts`), `src/engine/test-support/fixtures.ts`(encryptFixture 55 — 이름만 받으므로 바이트를 받는 꼴은 form-session 에 둔다).

**Interfaces:**
- Consumes: 과제 4·5·7·8·9.
- Produces:

```ts
// form-fill.ts
export interface FilledField {
  readonly name: string; readonly dict: PDFDict; readonly outcome: "filled" | "substitute";
  /** 결과 쪽에 남은 위젯 사전 */ readonly widgets: readonly PDFDict[];
  /** 칸·위젯 사전 → 원래 /DA(없던 열쇠 = undefined) — 우리 모양이 사라진 위젯을 되돌릴 때(D29·D31) */ readonly originalDa: ReadonlyMap<PDFDict, PDFObject | undefined>;
  /** 위젯 사전 → 우리가 단 /AP /N ref(개정 2 N2 — 이 ref 가 그대로인 위젯만 글꼴을 붙잡는 것으로 친다). 단추는 빈 Map */ readonly apRefs: ReadonlyMap<PDFDict, PDFRef>;
}
export interface FormFillReport {
  readonly filled: number; readonly substitute: number; readonly skipped: number; readonly undrawable: number;
  /** 채운 칸이 하나라도 있으면 문서의 스크립트 칸 수(D22 — 개정 1 I5) */ readonly scripted: number;
  readonly xfaRemoved: boolean;
  /** 결과에 위젯이 남았는데 채우지 못한 칸 이름(skipped·undrawable) — 미리보기 응답 D30 이 쓴다. 값은 싣지 않는다 */ readonly unfilled: readonly string[];
  readonly fields: readonly FilledField[];
  readonly acroForm: PDFDict | null;
  /** 이 채우기가 /DR 에 넣은 이름 → 글꼴 ref(D29) */ readonly registered: ReadonlyMap<string, PDFRef>;
}
export const NO_FILL: FormFillReport;
export async function fillForms(pdf: PDFDocument, rebuilt: PageRebuild, state: DocState, assets: AssetPayload): Promise<FormFillReport>;
// form-finish.ts
export interface FormFinishReport {
  readonly scrubbed: number; readonly fontsPruned: number;
  /** 지우기로 값이 빠진 칸을 채운 셈에서 뺄 수(D31) */ readonly subtracted: { readonly filled: number; readonly substitute: number };
} // 과제 11 이 flatten: FormFlattenReport 를 더한다
export const NO_FINISH: FormFinishReport;
/** 개정 2 N1: async — flush 가 필요할 때만 부른다. flatten 인자는 과제 11 이 쓰기 시작한다(이 과제에서는 늘 false) */
export async function finishForms(pdf: PDFDocument, rebuilt: PageRebuild, fill: FormFillReport, flatten: boolean): Promise<FormFinishReport>;
// form-finish-judge.ts(개정 2 — 지우기 뒤 판정을 뗌)
export interface FinishJudgement { readonly scrubbed: number; readonly subtracted: { readonly filled: number; readonly substitute: number } }
/** 칸마다 남은 위젯·/V·우리 /AP ref 를 보고 셈을 내고, 우리 모양이 사라진 위젯의 /DA 를 되돌린다(문서를 고치는 것은 /DA 되돌림뿐) */
export function judgeFilled(pdf: PDFDocument, fill: FormFillReport): FinishJudgement;
// form-notices.ts
export interface FormBuildCounts {
  filled: number; substitute: number; skipped: number; undrawable: number; scripted: number; scrubbed: number;
  // 과제 11 이 더한다: flattened, flattenLost, signaturesKept, stale, flattenStopped
}
export function formNotices(fill: FormFillReport, finish: FormFinishReport): { notices: BuildNotice[]; forms?: FormBuildCounts };
// build-notices.ts BuildNotice 에 더함: "form-filled" | "form-xfa-removed" | "form-flattened", BuildDetail 에 forms?: FormBuildCounts
// RewriteReport 에 더함: forms: FormFillReport; formsFinish: FormFinishReport
// app/form-download-text.ts
export function formFillText(c: FormBuildCounts): string;     // "form-filled" 의 문구
export const FORM_XFA_TEXT: string;                            // "form-xfa-removed"
export function formFlattenText(c: FormBuildCounts): string;  // "form-flattened" — 과제 11 이 채운다(이 과제는 굳힘 수 줄만)
```

- [ ] **Step 1: 시험을 쓴다**

```ts
// src/engine/form-fill.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDocument } from "./build.ts";
import { formState, saveFilled, widgetSnapshot } from "./test-support/form-session.ts";
import { apText } from "./test-support/form-ap-text.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";
import { rasterPage, diffPixels } from "./test-support/pdfjs-raster.ts";

test("GC16 ①: 채운 값이 없으면 원본 바이트(identity)", async () => {
  const { sources, state } = await formState(await formDoc({}), {});
  const out = await buildDocument(sources, state, { now: new Date(0) });
  assert.equal(out.identity, true);
});

test("④: 바꾸지 않은 칸(모양이 심어진 helv)의 /AP·/DA·/V 는 그대로(M4)", async () => {
  const bytes = await formDoc({});
  const before = await widgetSnapshot(bytes, FIELD.helv);
  assert.match(before.ap, /AP-HELV/); // 심은 모양이 스냅숏에 든다 — 빈 /AP 비교가 아니다
  const out = await saveFilled(bytes, { [FIELD.single]: { kind: "text", text: "홍길동" } });
  assert.deepEqual(await widgetSnapshot(out.bytes, FIELD.helv), before);
});

test("⑤: 칸 밖 픽셀은 같다", async () => {
  const bytes = await formDoc({});
  const out = await saveFilled(bytes, { [FIELD.single]: { kind: "text", text: "홍길동" } });
  const a = await rasterPage(bytes, 1), b = await rasterPage(out.bytes, 1);
  const inside = out.rectsPx(1, 1); // 쪽 1 위젯 사각형(픽셀, 2px 여유)
  assert.equal(diffPixels(a, b, (x, y) => inside.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)), 0);
});

test("⑦: 혼합 XFA — 채우면 /XFA 를 빼고 form-xfa-removed, 채우지 않으면(쪽 회전만) 남긴다", async () => {
  const bytes = await formDoc({ xfa: true });
  const filled = await saveFilled(bytes, { [FIELD.helv]: { kind: "text", text: "a" } });
  assert.ok(filled.notices.includes("form-xfa-removed"));
  assert.equal(await filled.hasXfa(), false);
  const rotated = await saveFilled(bytes, {}, { rotate: true });
  assert.equal(await rotated.hasXfa(), true);
});

test("D25·GC17: 목록에 없는 값은 skipped 로 센다", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.combo]: { kind: "choice", values: ["XXX"] } }, { raw: true });
  assert.equal(out.detail.forms?.skipped, 1);
});

test("C2: /Parent 가 깨진 칸에 값이 들어와도(raw) 저장은 끝나고 그 칸만 skipped, 다른 칸은 채워진다", async () => {
  for (const spec of [{ cycle: true }, { orphan: true }]) {
    const out = await saveFilled(await formDoc(spec), { [FIELD.single]: { kind: "text", text: "a" }, [FIELD.helv]: { kind: "text", text: "b" } }, { raw: true });
    assert.equal(out.detail.forms?.skipped, 1, JSON.stringify(spec));
    assert.equal(out.detail.forms?.filled, 1);
  }
});

test("I5: 스크립트 줄은 채운 칸이 있을 때 문서의 스크립트 칸 수", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.helv]: { kind: "text", text: "b" } });
  assert.equal(out.detail.forms?.scripted, 1); // total 칸 하나
});

test("M8: 암호 걸린 양식 문서 — 열어 한글을 채우고 같은 암호로 저장, 다시 열어 모양 글이 같다", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.single]: { kind: "text", text: "홍길동" } }, { password: true });
  assert.equal(await apText(out.reloaded, FIELD.single), "홍길동");
});
```

```ts
// src/engine/form-pages.test.ts — 개정 1 C1·I13: 쪽 지움·미리보기와 채우기
import { test } from "node:test";
import assert from "node:assert/strict";
import { previewFilled, saveFilled } from "./test-support/form-session.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";
import { EngineError } from "./errors.ts"; // 74 — code: EngineErrorCode(재확인에서 확인)
// FIELD.korean 은 쪽 2, FIELD.helv 는 쪽 1 — form-docs 의 배치를 읽어 맞춘다(쪽 2 위젯 칸이 없으면 과제 1 에서 korean 을 쪽 2 에 둔다)

test("C1: 쪽 2 의 한글 값이 있어도 쪽 1 미리보기는 sans 짐 없이 된다(previewState + payloadForPage)", async () => {
  const p1 = await previewFilled(await formDoc({}), { [FIELD.korean]: { kind: "text", text: "한글" } }, 1);
  assert.ok(p1.bytes.byteLength > 0);
  const p2 = await previewFilled(await formDoc({}), { [FIELD.korean]: { kind: "text", text: "한글" } }, 2);
  assert.ok(p2.bytes.byteLength > 0); // 이름 싣기(unfilled)는 과제 16 — 그 과제가 여기에 `assert.equal(Object.hasOwn(p1, "unfilled"), false)` 를 더한다
  // 개정 2 N3: 쪽 2 를 sans 짐 없이 부르면 칸별 try 가 삼키지 않고 font-unavailable 로 거절한다(변이 (i) 도 쪽 1 에서 이 오류로 잡힌다)
  await assert.rejects(previewFilled(await formDoc({}), { [FIELD.korean]: { kind: "text", text: "한글" } }, 2, { noSans: true }), (e) => e instanceof EngineError && e.code === "font-unavailable");
});

test("I13: 채운 칸의 쪽을 지우고 저장 — 셈 0, 오류 없음", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.korean]: { kind: "text", text: "한글" } }, { deletePage: 2 });
  assert.equal(out.detail.forms, undefined);
});

test("I13: 쪽 1 을 지우고 쪽 2 의 한글 칸을 채우고 찾은 것 지우기를 켠 저장 — 채운 칸의 위젯이 맞게 찾아진다", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.korean]: { kind: "text", text: "한글" } }, { deletePage: 1, scrub: "없는말" });
  assert.equal(out.detail.forms?.substitute, 1);
});
```

```ts
// src/engine/form-redact.test.ts — D23·D29·D31: B1·B3 와의 맞물림
import { test } from "node:test";
import assert from "node:assert/strict";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { saveFilled, planAndSaveCounts, fontToUnicodeText } from "./test-support/form-session.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";

test("가리기 영역이 채운 위젯을 덮으면 위젯과 /V 가 빠지고 값이 파일 어디에도 없다, 채운 셈에도 들지 않는다(개정 2 N4)", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.helv]: { kind: "text", text: "KIM-7731" } }, { redactWidget: FIELD.helv });
  assert.equal(await appearsAnywhere(out.bytes, "KIM-7731"), false);
  assert.equal((out.detail.forms?.filled ?? 0) + (out.detail.forms?.substitute ?? 0), 0);
  assert.equal(out.detail.forms?.scrubbed ?? 0, 0); // B1 갈래는 scrubbed 가 아니다
});

test("개정 2 N1: 지우기 효력만 있고 적용 영역이 결과 상태에 없는 저장 — 지워진 값의 글자가 어느 ToUnicode 에도 없다", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.korean]: { kind: "text", text: "홍길동" } }, { scrubAreaGone: "홍길동" });
  assert.equal(out.detail.forms?.scrubbed, 1);
  const cmap = await fontToUnicodeText(out.bytes);
  for (const ch of "홍길동") assert.equal(cmap.includes(ch), false, ch);
});

test("개정 2 N1: 글꼴을 넣은 뒤 던진 칸 — 그 글꼴이 결과에 없다", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.single]: { kind: "text", text: "홍길동" }, [FIELD.memo]: { kind: "text", text: "서울" } }, { failField: FIELD.single });
  assert.equal(out.detail.forms?.skipped, 1);
  const cmap = await fontToUnicodeText(out.bytes);
  for (const ch of "홍길동") assert.equal(cmap.includes(ch), false, ch);
  assert.ok(cmap.includes("서"));
});

test("개정 2 N2: 목록 칸에서 /Opt 항목만 지워져 /V 가 남아도 — 지운 라벨의 글자가 글꼴에 없고, scrubbed 로 세지 않는다", async () => {
  const r = await planAndSaveCounts(await formDoc({ plantText: "기타" }), { [FIELD.listKo]: { kind: "choice", values: ["A"] } }, "기타");
  const cmap = await fontToUnicodeText(r.bytes);
  for (const ch of "기타") assert.equal(cmap.includes(ch), false, ch);
  assert.equal(r.forms?.scrubbed ?? 0, 0); // /V (A) 가 남았다 — 셈은 /V 가 없을 때만
});

test("D29: 가린 한글 값의 글자가 결과 파일의 어느 글꼴 ToUnicode(풀어서 봄)에도 없다 — 다른 한글 칸이 남아 있어도", async () => {
  const out = await saveFilled(await formDoc({}), {
    [FIELD.single]: { kind: "text", text: "홍길동" },  // 가린다
    [FIELD.memo]: { kind: "text", text: "서울" },      // 남는다 — 이 칸의 부분 글꼴에 '홍'이 섞이면 안 된다
  }, { redactWidget: FIELD.single });
  const cmap = await fontToUnicodeText(out.bytes); // 모든 /ToUnicode 스트림을 풀어 이은 글(유니코드 값 → 글자)
  for (const ch of "홍길동") assert.equal(cmap.includes(ch), false, ch);
  assert.ok(cmap.includes("서"));
});

test("B3: 다른 곳에서 가린 말이 채운 값에 있으면 남은 곳 찾기가 필드 출처로 세고, 찾아 지우기가 지운다 — 계획 셈 = 저장 셈(D15), 요약 셈(D31)", async () => {
  const r = await planAndSaveCounts(await formDoc({ plantText: "홍길동" }), { [FIELD.single]: { kind: "text", text: "홍길동" } }, "홍길동");
  assert.ok(r.planField > 0);
  assert.equal(r.planField, r.savedField);
  assert.equal(await appearsAnywhere(r.bytes, "홍길동"), false);
  assert.equal(r.forms?.scrubbed, 1);
  assert.equal(r.forms?.substitute, 0); // 지워진 칸은 채운 셈에서 뺀다
  for (const ch of "홍길동") assert.equal((await fontToUnicodeText(r.bytes)).includes(ch), false, ch); // DA 되돌림 → 글꼴 빼기
});
```

```ts
// src/app/form-download-text.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { formFillText, FORM_XFA_TEXT, ZERO_FORMS } from "./form-download-text.ts";

const ZERO = ZERO_FORMS; // 손으로 쓴 0 묶음은 과제 11 이 FormBuildCounts 에 필드를 더할 때 typecheck 가 깨진다(개정 2 m4)
test("요약: 채운 칸(대체 포함 합)·대체 글꼴·채우지 못한 칸·지워진 칸·스크립트(D22)", () => {
  assert.equal(formFillText({ ...ZERO, filled: 1, substitute: 2, skipped: 1, undrawable: 1, scripted: 1, scrubbed: 1 }),
    "칸 3개를 채웠습니다 · 대체 글꼴로 채운 칸 2개 — 이 앱이 만든 모양으로 보입니다 · 채우지 못한 칸 1개(문서와 맞지 않는 값) · 그릴 수 없는 글자가 있어 채우지 못한 칸 1개 · 채운 칸 1개의 값이 [찾은 것 지우기]로 지워졌습니다 · 칸의 스크립트는 실행하지 않았습니다(1개).");
  assert.equal(FORM_XFA_TEXT, "XFA 를 쓰는 프로그램에서는 채운 값이 보이지 않을 수 있어 XFA 를 뺐습니다.");
});
test("요약: 셈이 0 인 부분은 내지 않는다", () => {
  assert.equal(formFillText({ ...ZERO, skipped: 2 }), "채우지 못한 칸 2개(문서와 맞지 않는 값).");
  assert.equal(formFillText(ZERO), ""); // 모두 0 이면 빈 글 → noticeLines 가 줄을 내지 않는다(개정 2 N5)
});
```

```ts
// src/app/split-forms.test.ts — 개정 2 N5: 나누기 조각의 양식 셈을 더한다
import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeFormCounts } from "./split-forms.ts";
import { ZERO_FORMS } from "./form-download-text.ts";

test("mergeFormCounts: 두 조각의 셈 합, 한쪽이 없으면 다른 쪽, 둘 다 없으면 undefined", () => {
  assert.deepEqual(mergeFormCounts({ ...ZERO_FORMS, filled: 1, skipped: 1 }, { ...ZERO_FORMS, filled: 2, scrubbed: 1 }), { ...ZERO_FORMS, filled: 3, skipped: 1, scrubbed: 1 });
  assert.deepEqual(mergeFormCounts(undefined, { ...ZERO_FORMS, filled: 2 }), { ...ZERO_FORMS, filled: 2 });
  assert.equal(mergeFormCounts(undefined, undefined), undefined);
});
```

아래 도우미는 `form-session-build.ts`(`formState`·`saveFilled`·`previewFilled`)와 `form-session-b3.ts`(`widgetSnapshot`·`planAndSaveCounts`·`fontToUnicodeText`)에 두고 `form-session.ts` 에 다시 내보내기 두 줄을 더한다(개정 2 m4 — 처음부터 나눈다): `formState(bytes, values, opts?)`(열어 요약을 읽고 `setFieldValue` 로 상태 — `raw: true` 면 `fieldValues` 를 검사 없이 직접 넣는다), `saveFilled(bytes, values, opts?: { rotate?; raw?; redactWidget?: string; flatten?; deletePage?: number; scrub?: string; password?: boolean; scrubAreaGone?: string; failField?: string })`(`scrubAreaGone`: 쪽 1 에 그 말을 덮는 적용 영역을 만들고 지우기 효력을 켠 뒤 쪽 1 을 지운다 — 결과 상태에 영역이 없는 갈래, `failField`: 그 칸의 `fillTextLike` 가 글꼴을 넣고 등록한 **뒤** 던지게 하는 시험 대리 — 개정 2 N1) → `{ bytes, identity, notices, detail, reloaded: Reloaded, rectsPx, hasXfa, hasAcroForm, fieldKinds }`, `previewFilled(bytes, values, page, opts?: { noSans?: boolean })` → `PreviewOutput`(core `previewState` + 앱 `payloadForPage` 과 같은 규칙의 짐 — 과제 12 전에는 `fontsOf` 대신 `sans` 가 있는 그 쪽 칸만 보고 짐을 고른다. `noSans` 면 짐에서 `sans-400` 을 늘 뺀다 — 개정 2 N3), `widgetSnapshot(bytes, name)` → `{ ap: string(풀어 본 /AP /N 내용), da, v }`, `planAndSaveCounts(bytes, values, query, opts?)` → `{ planField, savedField, bytes, forms }`(B3 도우미 `remnant-session.ts`·`scrub-flow.ts` 를 읽고 그 꼴로), `fontToUnicodeText(bytes)`(모든 글꼴의 `/ToUnicode` 스트림을 `decodePDFRawStream` 으로 풀어 `bfchar`·`bfrange` 의 유니코드 값을 글자로 바꿔 이은 글), `password: true` 는 `formDoc` 바이트를 `PDFDocument.load` → `encrypt({ userPassword: OPEN_PASSWORD, ownerPassword: … })` → `save({ rewrite: true })`(encryptFixture 55 와 같은 꼴)로 만들어 비밀번호로 연다.

- [ ] **Step 2: 실패를 본다.**

- [ ] **Step 3: 구현한다**

`form-fill.ts`(핵심, 50줄 안 — 고르기는 `remainingFields` 로 뗀다):

```ts
export async function fillForms(pdf: PDFDocument, rebuilt: PageRebuild, state: DocState, assets: AssetPayload): Promise<FormFillReport> {
  const names = Object.keys(state.fieldValues).sort();
  if (names.length === 0) return NO_FILL; // 아무것도 쓰지 않는다(GC16 ①)
  const ctx = pdf.context;
  const acro = lookupAs(ctx, pdf.catalog.get(N("AcroForm")), PDFDict);
  if (acro === undefined) return NO_FILL; // 끼워 넣은 쪽 미리보기의 껍데기 바탕 등 — 위젯이 결과에 없는 칸은 세지 않는다(D25, 개정 2 m8)
  const walk = walkFields(ctx, acro);
  // 개정 1 I13: 다시 짜기 전 원본 쪽 ref 차례로 자리를 만든다(getPages() 는 다시 짠 뒤 옛 캐시 — build-pages.ts 머리)
  const place = placements(ctx, rebuilt.sourcePageRefs.get(state.base) ?? []);
  const keptPages = new Set(rebuilt.basePlaced);
  // 개정 1 C1: 결과 쪽에 위젯이 남은 칸만 고른다 — 글꼴·짐 판정도 이 칸들로만(D24)
  const targets = remainingFields(ctx, walk.fields, names, place, keptPages, rebuilt.sourcePageRefs.get(state.base) ?? []);
  const fonts = prepareFormFonts(pdf, acro, assets);
  const acc = newAccumulator();
  for (const t of targets) await fillOne(pdf, acro, t, state.fieldValues[t.name]!.value, place, fonts, acc); // 칸별 try — 던지면 skipped(D25)
  const any = acc.fields.length > 0;
  const xfaRemoved = any && dropXfa(pdf); // D14
  return { ...acc.counts, scripted: any ? scriptCount(ctx, walk.fields) : 0, xfaRemoved, unfilled: acc.unfilled, fields: acc.fields, acroForm: acro, registered: fonts.registered };
}
```

- `remainingFields`: 이름마다 같은 이름 끝 칸이 정확히 하나면 `{ name, walked, placed: placedWidgets(walked, place), remaining: placed 가운데 원본 쪽 ref 가 keptPages 에 든 것 }`. 같은 이름이 둘 이상이면 skipped 로 셀 표시를 단다. `remaining` 이 비면 대상에서 뺀다(세지 않는다 — D25).
- `fillOne`(form-fill-one.ts): 전체를 `try { … } catch (e) { if (e instanceof EngineError && e.code === "font-unavailable") throw e; acc.skip(name); }` — 짐이 모자란 것은 값 탓이 아니므로 다시 던진다(D24, 개정 2 N3). `readField(ctx, walked, place, acro)` 로 지금 문서의 요약을 다시 만들어 `block !== null`(`broken-tree` 포함)이거나 `valueKindOf(kind) !== value.kind` 이거나 값 검사(글: MaxLen 또는 FORM_TEXT_MAX 초과, 고르기: 목록에 없는 값·다중 아닌데 둘 이상, 라디오: 없는 위젯 번호)에 걸리면 skipped. 종류별로 `fillTextLike(…, remaining, fonts)`·`fillButtons(…, remaining)`. 채웠으면 `acc.fields.push({ name, dict, outcome, widgets: remaining.map((p) => p.w.dict), originalDa, apRefs })`(단추는 `originalDa`·`apRefs` 가 빈 Map, outcome "filled"). skipped·undrawable 은 `acc.unfilled.push(name)`.

`form-finish.ts`:
- `judgeFilled(pdf, fill)`(form-finish-judge.ts — 개정 2 N2·N4): 채운 칸마다 `fill.fields[i].widgets` 가운데 지금 쪽 `/Annots` 에 달린 위젯을 센다.
  - ① 남은 위젯이 0(B1 이 위젯째 가림 — B1 은 `/V` 를 지우지 않고 `/Fields` 에서 뺄 뿐이다): 채운 셈에서 뺀다(`subtracted`, 가리기 요약이 이미 센다). `scrubbed` 로는 세지 않는다.
  - ② 남은 위젯이 있고 칸 사전에 `/V` 가 없다(B3 가 값을 지움): `scrubbed++`, 채운 셈에서 뺀다.
  - 되돌림(셈과 따로): 남은 위젯마다 `/AP /N` 이 `apRefs` 의 ref 가 아니면(지우기가 `/AP` 를 지움 — 값이 걸린 경우와 **목록 칸의 `/Opt` 항목만 걸려 `/V` 가 남은 경우**(`scrub-found.ts` 71–72 `clearAppearances`) 모두) 그 위젯의 `/DA` 를 `originalDa` 의 원래 값으로 되돌린다(없던 열쇠는 지움 — M11). 남은 위젯이 모두 되돌려졌거나 남은 위젯이 0 이면 칸 사전 `/DA` 도 되돌린다. 그래야 D29 의 `/DA` 규칙이 지운 값의 글꼴을 붙잡지 않는다.
- `finishForms(pdf, rebuilt, fill, flatten)`(async — 개정 2 N1):
  1. `judged = judgeFilled(pdf, fill)`(문서 읽기와 `/DA` 되돌림뿐 — flush 없음).
  2. `fill.registered.size === 0 && !flatten` 이면 여기서 `{ ...judged, fontsPruned: 0 }` 을 돌려준다(채움·굳히기가 없는 저장은 flush 를 부르지 않는다 — GC16 ①. 단추만 채운 저장도 글꼴이 없어 여기서 끝난다).
  3. `await pdf.flush()` — 채우기 글꼴(`embedFont`)·새 개체 글꼴이 이때 ctx 객체가 된다. `objectsThenRedact` 가 이미 flush 했어도 다시 불러 안전하다(설치본 `PDFDocument.flush` 1927 = `embedAll`, `PDFFont.embed` 151 은 이미 넣었으면 건너뜀). 이 flush 가 없으면 적용된 영역이 결과에 없는 갈래에서 `/DR` 에서 뺀 글꼴이 저장의 flush 로 고아 객체가 되어 들어간다(재확인 탐침).
  4. (과제 11) 굳히기.
  5. `fontsPruned = fill.acroForm === null ? 0 : pruneFillFonts(pdf, fill.acroForm, fill.registered)`(D29) — `registered` 에는 던진 칸(C2 되돌림)이 넣은 글꼴도 있어 함께 빠진다.
  6. `fontsPruned > 0`(과제 11 부터 `|| flattened > 0`)이면 `sweepWithReach(pdf)` 한 번(M7).
- 채운 셈 빼기는 finish 가 `subtracted` 로 돌려주고 `formNotices` 가 뺀다.

build.ts 걸이:
```ts
  const rebuilt = await rebuildPages(pdf, state, loaded);
  const forms = await fillForms(pdf, rebuilt, state, assets); // 5단계 C D8: 가리기·남은 곳 찾기·저장이 채운 뒤의 같은 문서를 본다
  …
  const objects = early === null ? await writeObjects(pdf, rebuilt, state, now, assets, pngs) : early.objects;
  const formsFinish = redact?.mode === "report" ? NO_FINISH : await finishForms(pdf, rebuilt, forms, false); // D29·D31 — 새 개체 뒤. report 모드(확인 창 셈·찾아서 가리기)에서는 돌리지 않는다(개정 2 m5). 과제 11 이 false 를 flatten 으로 바꾼다
```
report 에 `forms`·`formsFinish` 를 더하고, `buildDocument` 의 알림 모음에 `formNotices(report.forms, report.formsFinish)` 를 더한다(form-notices.ts: 셈 `filled+substitute+skipped+undrawable+scrubbed > 0` → "form-filled", `xfaRemoved` → "form-xfa-removed"; `detail.forms` 는 셈이 하나라도 0 이 아니면, `filled`·`substitute` 는 finish 의 `subtracted` 를 뺀 값). report 를 만드는 다른 곳(`rg "RewriteReport" src`)이 있으면 `forms: NO_FILL, formsFinish: NO_FINISH` 를 준다.

download-text.ts 121 표에 `"form-filled": (d) => formFillText({ ...ZERO_FORMS, ...d.forms })`, `"form-xfa-removed": () => FORM_XFA_TEXT`, `"form-flattened": (d) => formFlattenText({ ...ZERO_FORMS, ...d.forms })` 를 더한다(`ZERO_FORMS` 는 form-download-text.ts — 옛 detail 은 0 으로 읽는다, image-edits 줄과 같은 꼴). `formFillText` 는 0 아닌 부분만 ` · ` 로 잇고 마침표로 끝낸다 — 모두 0 이면 `""` 를 돌려주고, download-text.ts `noticeLines`(132)가 빈 글을 거른다(`.filter((t) => t !== "")` — 개정 2 N5). 문구에 칸 값·칸 이름은 넣지 않는다(GC21).

`split-forms.ts`(개정 2 N5): `mergeFormCounts(a?: FormBuildCounts, b?: FormBuildCounts): FormBuildCounts | undefined` — 필드별 합, 다만 `scripted` 는 조각 중 최댓값(같은 바탕 문서의 수 — 과제 10 고침 판정)(0|1 깃발 필드는 과제 11 이 더할 때 `Math.max`). `split-text.ts` `mergeNotices`(26)가 detail 을 합치는 자리(가리기의 `mergeRedactions`·지우기의 `mergeScrubDetail` 옆)에서 조각마다 `forms = mergeFormCounts(forms, piece.detail.forms)` 한 줄을 더한다.

- [ ] **Step 4: 통과를 본다** — form-session.ts 의 `fillAndReload` 본문을 `buildDocument` 길(`saveFilled(...).reloaded`)로 바꾸고 과제 8·9 시험을 모두 다시 돌린다(`fillDirect` 는 C2 시험용으로 남긴다). `npm test` 전체(B3 의 D15 시험 포함) 실패 0, `npm run typecheck`.
- [ ] **Step 5: 커밋** — 「기능: 저장·미리보기 파이프라인에 양식 채우기와 요약 글 — 5단계 C 과제 10」.

---

### Task 11: 칸 굳히기

**Files:**
- Create: `src/engine/build-flatten-draw.ts`(build-flatten.ts 의 pickAppearance·judge·paintDraws·Draw 를 옮김), `src/engine/form-flatten.ts`
- Modify: `src/engine/build-flatten.ts`(옮긴 것 import, `flattenLeafWidgets` 내보냄), `src/engine/form-finish.ts`(굳히기 차례), `src/engine/form-notices.ts`·`src/app/form-download-text.ts`(굳히기 셈·문구), `src/engine/build.ts`(옵션 한 줄·finishForms 인자), `src/engine/protocol.ts`(build 요청 `flattenForms?: boolean`), `src/engine/session.ts`(runBuild 한 줄), `src/engine/client.ts`(build opts 의 `flattenForms`)
- Test: `src/engine/form-flatten.test.ts`, `src/app/form-download-text.test.ts`(더함), 기존 `src/engine/build-flatten.test.ts`(그대로 통과해야 함)

**먼저 읽는다:** `src/engine/build-flatten.ts` 전체(29–36 모양 없음·stale 판정), `src/engine/build-notices.ts` 184·198(inserted-forms 알림), `src/engine/build-forms.ts` pruneBaseFields(79–92), `src/engine/build-context.ts` makeBuildCtx, `src/engine/build-sweep.ts` sweepWithReach.

**Interfaces:**
- Produces:

```ts
// build-flatten.ts
export function flattenLeafWidgets(c: PDFContext, leaf: PDFDict, rotation: number, off: ReadonlySet<PDFObject>, keep: (widget: PDFDict) => boolean): { touched: number; lost: number; gone: PDFDict[] };
// form-flatten.ts
export interface FormFlattenReport {
  readonly flattened: number; /** 모양이 없어 그리지 못한 위젯(I6) */ readonly lost: number; readonly signaturesKept: number;
  readonly acroFormRemoved: boolean; readonly xfaRemoved: boolean; /** NeedAppearances 참(I6) */ readonly stale: boolean;
  /** 칸 걸음이 다 돌지 못해 굳히지 않음(M7) */ readonly stopped: boolean;
}
export const NO_FLATTEN: FormFlattenReport;
export function flattenBaseForms(pdf: PDFDocument, rebuilt: PageRebuild): FormFlattenReport;
// form-finish.ts: async finishForms(pdf, rebuilt, fill, flatten) 가 flatten 인자를 쓰기 시작한다(과제 10 이 만든 시그니처 그대로) — FormFinishReport 에 flatten: FormFlattenReport
// FormBuildCounts·ZERO_FORMS 에 더함: flattened, flattenLost, signaturesKept, stale(0|1), flattenStopped(0|1) — split-forms.ts 의 합에도(0|1 은 Math.max)
```

- [ ] **Step 1: 시험을 쓴다**

```ts
// src/engine/form-flatten.test.ts — 9.1 C ⑥
import { test } from "node:test";
import assert from "node:assert/strict";
import { planAndSaveCounts, saveFilled } from "./test-support/form-session.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";
import { rasterPage, diffPixels } from "./test-support/pdfjs-raster.ts";

test("굳히기: 칸이 없어지고 같은 모양, 서명 칸은 남고 알림", async () => {
  const bytes = await formDoc({ signature: true });
  const values = { [FIELD.single]: { kind: "text", text: "홍길동" }, [FIELD.check]: { kind: "check", on: true } } as const;
  const filled = await saveFilled(bytes, values);
  const flat = await saveFilled(bytes, values, { flatten: true });
  assert.deepEqual(await flat.fieldKinds(), ["signature"]);
  assert.equal(flat.detail.forms?.signaturesKept, 1);
  for (const page of [1, 2]) assert.ok(diffPixels(await rasterPage(filled.bytes, page), await rasterPage(flat.bytes, page)) <= 4, `쪽 ${page}`);
});

test("굳히기: 서명이 없으면 /AcroForm 이 빠지고, 채운 것이 없어도 굳힌다(D16)", async () => {
  const flat = await saveFilled(await formDoc({}), {}, { flatten: true });
  assert.equal(flat.identity, false);
  assert.equal(await flat.hasAcroForm(), false);
});

test("I7: 혼합 XFA·서명 문서를 채우지 않고 굳히기만 해도 /XFA 가 빠지고 알린다", async () => {
  const flat = await saveFilled(await formDoc({ xfa: true, signature: true }), {}, { flatten: true });
  assert.equal(await flat.hasXfa(), false);
  assert.ok(flat.notices.includes("form-xfa-removed"));
});

test("I6: 모양 없는 위젯은 flattenLost 로 세고, NeedAppearances 참이면 stale", async () => {
  const flat = await saveFilled(await formDoc({ needAppearances: true, bareWidget: true }), {}, { flatten: true });
  assert.equal(flat.detail.forms?.flattenLost, 1);
  assert.equal(flat.detail.forms?.stale, 1);
});

test("I8: 새 개체와 겹친 칸 — 가리기 없는 저장도 굳힌 칸이 개체 위(가리기 있는 갈래와 같은 차례)", async () => {
  const values = { [FIELD.helv]: { kind: "text", text: "WWWW" } } as const;
  const a = await saveFilled(await formDoc({}), values, { flatten: true, rectOver: FIELD.helv });            // 가리기 없음
  const b = await saveFilled(await formDoc({}), values, { flatten: true, rectOver: FIELD.helv, redactElsewhere: true }); // 가리기 있음(다른 쪽)
  assert.equal(diffPixels(await rasterPage(a.bytes, 1), await rasterPage(b.bytes, 1)), 0);
});

test("굳히기는 가리기 계획 셈을 바꾸지 않는다(GC16 ⑤)", async () => {
  const values = { [FIELD.single]: { kind: "text", text: "홍길동" } } as const;
  const plain = await planAndSaveCounts(await formDoc({ plantText: "홍길동" }), values, "홍길동");
  const flat = await planAndSaveCounts(await formDoc({ plantText: "홍길동" }), values, "홍길동", { flatten: true });
  assert.equal(flat.planField, plain.planField);
  assert.equal(flat.savedField, flat.planField);
});
```

`formDoc` 의 `needAppearances`·`bareWidget` 선택은 과제 1 이 만들었다. `saveFilled` 에 `rectOver`(그 칸 위젯 사각형에 불투명 사각형 개체)·`redactElsewhere`(쪽 2 빈 곳에 적용된 가리기 영역)를 더한다. `planAndSaveCounts` 의 넷째 인자 `{ flatten?: boolean }` 은 저장 build 에만 `flattenForms` 를 싣는다. form-download-text.test.ts 에 `formFlattenText` 시험: `{ flattened: 9, flattenLost: 1, signaturesKept: 1, stale: 1, flattenStopped: 0 }` → "칸 9개를 쪽 내용으로 굳혔습니다 · 모양이 없어 굳히지 못한 칸 1개 · 뷰어가 양식 칸 모양을 다시 그리게 한 문서라, 굳힌 모양이 입력한 값과 다를 수 있습니다 · 서명 칸 1개는 굳히지 않고 남겼습니다.", `flattenStopped: 1` → "양식이 너무 커서 굳히지 못했습니다.".

- [ ] **Step 2: 실패를 본다.**

- [ ] **Step 3: 구현한다**
  - build-flatten.ts 를 나눈다: `pickAppearance`·`judge`·`paintDraws`·`Draw`·`HIDDEN` 등 상수를 `build-flatten-draw.ts` 로 옮기고, 쪽 하나의 몸통(filterAnnots + wrapAndAppend)을 `flattenLeafWidgets` 로 내보낸다(`keep(annot)` 참이면 그 위젯은 그대로 둔다). `flattenSourceWidgets` 는 `keep = () => false` 로 부른다 — 기존 시험이 바이트·셈을 지킨다.
  - `flattenBaseForms`: `walk = walkFields(ctx, acro)`; `walk.complete` 거짓이면 `{ ...NO_FLATTEN, stopped: true }`(서명 칸을 가를 수 없다 — M7). `off = defaultOffLayers(c, pdf.catalog)`. `rebuilt.basePlaced` 의 쪽마다 `leaf = c.lookup(ref, PDFDict)`, 회전 = `PDFPageLeaf.Rotate()` 꼴의 상속 읽기(설치본 PDFPageLeaf.ts 102). `keep` = 그 위젯의 칸 chain 에서 `/FT /Sig` 이거나 서명 칸의 아이. 굳힌 위젯 집합 `gone` 이 있으면 B3 걸이와 같은 사슬로 딸린 것을 정리한다: `settleRedacted(pdf, rebuilt, { ...EMPTY_REDACTED, annots: new Set(gone), widgetGone: true })`(build-dependents.ts 49 — 주석 짝 → 칸 가지치기 → 동작 → 구조 → XFA, build-scrub-hook.ts 54 꼴, 개정 2 m7). `/Fields` 가 비면 `pdf.catalog.delete("AcroForm")` 와 `/NeedsRendering` 삭제. `xfaRemoved` 는 그 사슬의 `xfaRemoved`(I7 — 사슬이 XFA 를 빼지 않는 판이면 `dropXfa(pdf)` 를 부른다, 읽어 맞춘다). 시험(form-flatten.test.ts 에 더함): 태그가 있는 양식 문서(`formDoc` 에 구조 나무가 없으면 `/StructTreeRoot` 에 위젯 `/OBJR` 하나를 단 간단한 나무를 시험에서 덧붙인다)를 굳힌 뒤 구조 나무·`/AA` 동작에 굳힌 위젯 ref 가 남지 않는다. `lost` = flattenLeafWidgets 의 lost 합, `stale` = 굳히기 전 AcroForm `/NeedAppearances` 참(build-flatten.ts 29–36 판정과 같은 규칙).
  - form-finish.ts 차례(D15·I8·개정 2 N1): `judgeFilled` → (글꼴 등록 또는 굳히기가 있으면) `await pdf.flush()` → **굳히기**(`flatten` 일 때) → 남는 글꼴 빼기 → `fontsPruned > 0 || flat.flattened > 0` 이면 `sweepWithReach(pdf)` 한 번(M7). 굳히기만 고른 저장도 flush 뒤에 쓸기가 돈다 — flush 전 쓸기는 두지 않는다(build.ts 머리 주석의 규칙). 걸이 자리가 `writeObjects` 뒤라 가리기 없는 갈래도 개체를 쓴 뒤에 굳힌다(I8 — 가리기 있는 갈래는 이미 `objectsThenRedact` 가 개체를 썼다).
  - build.ts: `rewritePipeline(..., redactImages?, flatten = false)`; 과제 10 의 걸이에서 `false` 를 `flatten` 으로 바꾼다(report 모드는 이미 `NO_FINISH`). `buildDocument`: `pristine` 조건에 `&& opts?.flattenForms !== true`. 알림: `flattened + lost + stopped > 0` → "form-flattened", `flat.xfaRemoved` 이면 "form-xfa-removed"(채우기 쪽과 겹치면 하나만).
  - protocol·session·client: build 요청 `flattenForms?: boolean` 를 runBuild → buildDocument 로 넘긴다. client.build 의 opts 꼴에 `flattenForms?: boolean`.

- [ ] **Step 4: 통과를 본다** — `node --test src/engine/form-flatten.test.ts src/engine/build-flatten.test.ts`, 그 뒤 `npm test`.
- [ ] **Step 5: 커밋** — 「기능: 내려받을 때 칸 굳히기 — 5단계 C 과제 11」.

---

### Task 12: 앱 글꼴 짐과 상태 전이

**Files:**
- Modify: `src/core/asset-usage.ts`(fontsOf·pageFonts), `src/app/app-store.ts`(AppAction 에 FormAction 한 줄), `src/app/app-reduce.ts`(171 옆 한 줄)
- Create: `src/app/form-reduce.ts`, `src/app/form-text.ts`
- Test: `src/core/asset-usage.test.ts`(더함), `src/app/form-reduce.test.ts`

**먼저 읽는다:** `src/core/asset-usage.ts` 전체, `src/app/redact-reduce.ts`(REDACT_TYPES·reduceEdit 꼴), `src/app/redact-apply-reduce.ts` committed(24), `src/app/object-reduce.ts` commitBlocked(79), `src/app/doc-access.ts`(baseSource).

**Interfaces:**
- Produces: `type FormAction = { readonly type: "form-set"; readonly name: string; readonly value: FieldValue }`, `isFormAction`, `reduceForm(state: AppState, action: FormAction): AppState`, `FORM_TEXT`(문구 모음).

- [ ] **Step 1: 시험을 쓴다**

```ts
// src/app/form-reduce.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { reduceApp } from "./app-reduce.ts"; // 실제 내보낸 이름을 app-reduce.ts 에서 확인한다
import { openedWithForms } from "./test-support/form-app.ts";

test("form-set: 이력 한 칸, 알림 '칸 값을 바꿨습니다', 실행 취소로 돌아간다", () => {
  const s = openedWithForms();
  const next = reduceApp(s, { type: "form-set", name: "person.name", value: { kind: "text", text: "홍길동" } });
  assert.equal(next.doc!.history.past.length, s.doc!.history.past.length + 1);
  assert.equal(next.editNotice?.text, "칸 값을 바꿨습니다");
  const back = reduceApp(next, { type: "undo" });
  assert.equal(back.doc!.history.present.fieldValues, s.doc!.history.present.fieldValues);
});

test("form-set: 모르는 칸·막힌 칸·보기 전용 문서는 같은 상태", () => {
  const s = openedWithForms();
  assert.equal(reduceApp(s, { type: "form-set", name: "없음", value: { kind: "text", text: "x" } }), s);
  assert.equal(reduceApp(s, { type: "form-set", name: "fixed", value: { kind: "text", text: "x" } }), s);
});
```

`src/app/test-support/form-app.ts`(새로 만든다 — 기존 `src/app/test-support/open-doc.ts` 를 읽고 그 꼴로, 바탕 LoadedSource 에 `forms`(과제 1 의 `formDoc` 을 `readForms` 로 읽은 요약)를 단다).

`asset-usage.test.ts` 에 더함: `fieldValues` 에 `sans: true` 항목이 쪽 1 에만 있으면 `fontsOf` 에 `sans-400`, `pageFonts(쪽 0)` 에는 없음, `pageFonts(쪽 1)` 에는 있음. 이 규칙이 엔진의 `remainingFields`(과제 10 — 결과에 위젯이 남은 칸만 글꼴을 정함)와 짝이라 미리보기 짐이 모자라지 않는다(개정 1 C1 — 과제 10 의 form-pages 시험이 끝에서 지킨다). `fieldValues` 는 `deletePages`·`subsetState` 가 거르지 않는다 — 지운 쪽의 항목은 엔진이 세지 않고 지나간다(D25, 스펙 11 에 적음 — M12).

`form-reduce.test.ts` 에 더함: 다 읽지 못한 요약(`complete: false`)이면 같은 상태(M10).

- [ ] **Step 2: 실패를 본다.**

- [ ] **Step 3: 구현한다**
  - `form-reduce.ts`: `FORM_TYPES = { "form-set": true } as const satisfies Record<FormAction["type"], true>`. `reduceForm`: 문서 없음·`commitBlocked` → 그대로. `forms = baseSource(doc).forms`; `field = forms === undefined ? undefined : fillableFields(forms).find(f => f.name === action.name)`(다 읽지 못한 요약·막힌 칸은 여기서 걸러진다 — 개정 1 M10); 없으면 그대로. `next = setFieldValue(present.fieldValues, field, value)`; 같으면 그대로. `after = committed(state, doc, { ...present, fieldValues: next })`; null 이면 그대로. 편집 알림 `{ seq, text: FORM_TEXT.changed, undoable: true }`(seq 는 redact-reduce.ts withReverted 의 꼴 — `editScroll` 은 건드리지 않는다).
  - `form-text.ts`: `FORM_TEXT = { changed: "칸 값을 바꿨습니다", fillable: (n: number) => \`채울 수 있는 칸 ${n}개\`, start: "양식 채우기", stop: "양식 채우기 끝", loading: "양식 화면을 불러오는 중", loadFailed: "양식 화면을 불러오지 못했습니다 — 다시 누르면 다시 받습니다", incomplete: "칸을 다 읽지 못해 채우기를 열 수 없습니다", xfaOnly: "이 문서의 양식은 XFA 전용이라 채울 수 없습니다", signed: "서명이 있는 문서입니다 — 칸을 채우면 서명이 깨집니다", blocked: (n: number) => \`채울 수 없는 칸 ${n}개\`, flatten: "내려받을 때 칸을 쪽 내용으로 굳히기", required: "필수", substitute: "대체 글꼴", script: "스크립트 실행 안 함", unfilled: "채우지 못함" } as const`.
  - asset-usage.ts: `fontsOf` 는 `sans` 항목의 `pages` 가운데 하나라도 `state.order` 의 바탕 원본 쪽에 남아 있으면 `sans-400`; `pageFonts(state, page)` 는 그 쪽이 바탕 원본 쪽이고 `e.pages.includes(sourceIndex)` 인 `sans` 항목이 있으면 `sans-400`(두 판정은 `src/core/form-assets.ts needsSansFont` 한 곳). 파일이 120줄을 넘으면 `form-assets.ts` 로 뗀다.
  - app-store.ts AppAction 합집합에 `| FormAction`, app-reduce.ts 에 `if (isFormAction(action)) return reduceForm(state, action);`.

- [ ] **Step 4: 통과를 본다.**
- [ ] **Step 5: 커밋** — 「기능: 칸 값 상태 전이와 글꼴 짐 — 5단계 C 과제 12」.

---

### Task 13: Tab 차례와 입력 규칙(core)

**Files:**
- Create: `src/core/form-order.ts`, `src/core/form-input.ts`
- Test: `src/core/form-order.test.ts`, `src/core/form-input.test.ts`

**Interfaces:**

```ts
// form-order.ts
export interface OrderedField { readonly field: FormField; readonly page: PageId }
/** 지금 쪽 순서 → 쪽 안은 /Tabs(D20). 막힌 칸은 빠진다. 위젯이 여러 쪽이면 첫 위젯 기준 */
export function tabOrder(summary: FormSummary, state: DocState): OrderedField[];
export function nextField(order: readonly OrderedField[], current: string | null, back: boolean): OrderedField | null;
// form-input.ts
export function textLimit(field: FormField): number;
/** 새 글을 칸 규칙에 맞춘다: 여러 줄이 아니면 줄바꿈을 빼고, 한도를 UTF-16 단위로 자른다(서로게이트 반쪽을 남기지 않는다) */
export function fitText(field: FormField, text: string): { readonly text: string; readonly clipped: boolean };
```

- [ ] **Step 1: 시험을 쓴다**

```ts
// src/core/form-input.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { fitText, textLimit } from "./form-input.ts";
import { textField } from "./test-support/form-fields.ts";

test("fitText: MaxLen 은 UTF-16 단위, 서로게이트 반쪽을 남기지 않는다", () => {
  assert.deepEqual(fitText(textField({ maxLen: 3 }), "가나다라"), { text: "가나다", clipped: true });
  assert.deepEqual(fitText(textField({ maxLen: 3 }), "ab😀"), { text: "ab", clipped: true });
});

test("fitText: 한 줄 칸은 줄바꿈을 공백 없이 뺀다, 여러 줄 칸은 둔다", () => {
  assert.equal(fitText(textField({}), "a\nb").text, "ab");
  assert.equal(fitText(textField({ multiline: true }), "a\nb").text, "a\nb");
});

test("fitText: 제어 문자(탭·U+007F 등)는 뺀다 — Helvetica 가 '?' 로, Noto 가 글리프 0 으로 그린다(개정 1 I18·탐침)", () => {
  assert.deepEqual(fitText(textField({}), "a\tb\u007fc\u0001"), { text: "abc", clipped: false });
  assert.equal(fitText(textField({ multiline: true }), "a\r\nb\tc").text, "a\nbc");
  assert.equal(fitText(textField({}), "a\u00adb").text, "a\u00adb"); // 소프트 하이픈은 WinAnsi 에 있다(탐침)
});

test("textLimit: MaxLen 없으면 FORM_TEXT_MAX", () => {
  assert.equal(textLimit(textField({})), 10_000);
});
```

```ts
// src/core/form-order.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextField, tabOrder } from "./form-order.ts";
import { summaryOf, stateFor } from "./test-support/form-fields.ts";

test("tabOrder: 쪽 순서를 따르고, 쪽 안은 /Tabs 없음 → 위→아래·왼→오른", () => {
  const s = summaryOf([["b", 0, [300, 700]], ["a", 0, [100, 700]], ["c", 0, [100, 500]], ["d", 1, [0, 0]]], { 0: null });
  assert.deepEqual(tabOrder(s, stateFor(2)).map((o) => o.field.name), ["a", "b", "c", "d"]);
});

test("tabOrder: 쪽을 뒤집으면 차례도 뒤집힌다, C 는 열 차례, S 는 /Annots 차례", () => {
  const s = summaryOf([["x", 0, [100, 700]], ["y", 1, [0, 0]]], { 0: null });
  assert.deepEqual(tabOrder(s, stateFor(2, [1, 0])).map((o) => o.field.name), ["y", "x"]);
  const c = summaryOf([["r1", 0, [300, 700]], ["l2", 0, [100, 500]], ["l1", 0, [100, 700]]], { 0: "C" });
  assert.deepEqual(tabOrder(c, stateFor(1)).map((o) => o.field.name), ["l1", "l2", "r1"]);
});

test("tabOrder: 행은 먼저 묶고 행 안을 x 로 — 1.5pt 씩 어긋난 셋이 사슬로 엉키지 않는다(개정 1 M14)", () => {
  const s = summaryOf([["c", 0, [300, 703]], ["a", 0, [100, 700]], ["b", 0, [200, 701.5]], ["z", 0, [0, 600]]], { 0: null });
  // 맨 위(703)를 행 머리로, 머리와 2pt 안(701.5 → 같은 행, 700 → 3pt 라 다음 행)
  assert.deepEqual(tabOrder(s, stateFor(1)).map((o) => o.field.name), ["b", "c", "a", "z"]);
});

test("nextField: 끝에서 처음으로 돌지 않는다(null — 브라우저 기본 Tab 으로 나간다)", () => {
  const s = summaryOf([["a", 0, [0, 10]], ["b", 0, [0, 0]]], { 0: null });
  const o = tabOrder(s, stateFor(1));
  assert.equal(nextField(o, "a", false)?.field.name, "b");
  assert.equal(nextField(o, "b", false), null);
  assert.equal(nextField(o, "a", true), null);
});
```

`src/core/test-support/form-fields.ts`(과제 2 가 만든 시험 도우미 — `textField` 는 이미 있다)에 더한다: `summaryOf(rows, tabs, over?)`(행 = [이름, 쪽, [x, y]] → 10×10 사각형, `over` = 이름 → `Partial<FormField>` 덮어쓰기 — 과제 15 가 쓴다), `stateFor(pageCount, order?)`.

- [ ] **Step 2: 실패를 본다.**
- [ ] **Step 3: 구현한다** — 행 차례: 위젯 사각형 위쪽 y 내림차순으로 늘어놓고, 앞에서부터 **행 머리**(그 행의 첫 칸)와 위쪽 y 차가 2pt 안인 칸을 같은 행으로 묶은 뒤 행 안을 x 오름차순(정렬 비교에 2pt 를 넣지 않는다 — 비추이적이라 정렬이 엉킨다, M14). 열 차례는 x 오름차순, 같으면 y 내림차순. `S` 는 `annotIndex` 오름차순. 쪽 매핑은 `state.order` 의 SourcePage 중 `source === state.base` 인 것의 `sourceIndex`. `fitText`: 먼저 `\r\n`·`\r` 을 `\n` 으로, 그다음 `\n`(여러 줄 칸만 남김)을 뺀 C0 제어 문자(U+0000–U+001F)와 U+007F–U+009F 를 뺀다(I18). 그다음 `Array.from` 이 아니라 UTF-16 길이로 자르되 자른 끝이 높은 서로게이트면 하나 더 뺀다. `clipped` 는 길이로 자른 경우만 참.
- [ ] **Step 4: 통과를 본다.**
- [ ] **Step 5: 커밋** — 「기능: 칸 Tab 차례와 입력 규칙 — 5단계 C 과제 13」.

---

### Task 14: 양식 창고·늦게 불러오기·FormBar·굳히기 선택

**Files:**
- Create: `src/app/form-store.ts`, `src/ui/form-chunk.ts`, `src/ui/form-ui.ts`(이 과제에서는 빈 입구 — 과제 15 가 채움), `src/ui/FormBar.tsx`, `src/ui/FormBar.css`
- Modify: `src/ui/object-host.ts`(선택 필드 `forms?: FormWiring`), `src/App.tsx`(objectHost 에 한 줄), `src/ui/Editor.tsx`(231 아래 한 줄), `src/app/download.ts`·`src/app/export-run.ts`(build 에 `flattenForms` 전달)
- Test: `src/app/form-store.test.ts`, `src/app/download.test.ts`(더함 — 있으면). `form-chunk.ts` 는 따로 시험하지 않는다(createChunkLoader 는 redact-chunk.test.ts 가 시험하고, 입구만 바꾼 파일에 "받기 전 null" 시험은 아무것도 지키지 않는다 — 개정 1 M3).

**먼저 읽는다:** `src/ui/redact-chunk.ts`(createChunkLoader — 다시 쓰지 말고 가져다 쓴다), `src/ui/DownloadButton.tsx`(단추 안 스피너 꼴), `src/ui/useDelayGate.ts`, `src/app/export-run.ts` 51(buildWith)·106, vite 동적 import(context7 `/vitejs/vite` "Dynamic Import"·"CSS Code Splitting" 확인 — redact-chunk.ts 머리 주석이 이미 확인한 범위면 다시 조회하지 않는다).

**Interfaces:**

```ts
// form-store.ts
export type FormMode = "off" | "loading" | "on" | "failed";
export interface FormUiState {
  readonly mode: FormMode; readonly focused: string | null; readonly flattenOnDownload: boolean;
  /** 쪽 → 엔진 미리보기가 채우지 못한 칸 이름(D30 — 과제 16 이 채운다) */ readonly unfilled: Readonly<Record<PageId, readonly string[]>>;
}
export interface FormStore {
  getState(): FormUiState; subscribe(fn: () => void): () => void;
  setMode(m: FormMode): void; focus(name: string | null): void; setFlatten(on: boolean): void; reset(): void;
  setUnfilled(page: PageId, names: readonly string[]): void;
  /** 편집 중인 글 칸이 자기 commit 을 걸어 둔다(null 이면 뗌). 내려받기가 계획 전에 flushDraft 로 부른다(개정 1 M14 — 단축키로 내려받을 때 입력 중인 글을 잃지 않는다) */
  registerDraft(commit: (() => void) | null): void; flushDraft(): void;
}
export function createFormStore(): FormStore;
// object-host.ts
export interface FormWiring { readonly store: FormStore; readonly dispatch: (a: FormAction) => void }
// form-chunk.ts
export type FormUiModule = typeof import("./form-ui.ts");
export const loadFormUi: () => Promise<FormUiModule>;
export const formUiLoaded: () => FormUiModule | null;
```

- [ ] **Step 1: 시험을 쓴다**

```ts
// src/app/form-store.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFormStore } from "./form-store.ts";

test("FormStore: 모드·포커스·굳히기 선택, 같은 값이면 알리지 않는다, reset 은 처음으로", () => {
  const s = createFormStore();
  let n = 0;
  s.subscribe(() => n++);
  s.setMode("loading"); s.setMode("loading"); s.setFlatten(true); s.focus("a");
  assert.equal(n, 3);
  assert.deepEqual(s.getState(), { mode: "loading", focused: "a", flattenOnDownload: true, unfilled: {} });
  s.reset();
  assert.deepEqual(s.getState(), { mode: "off", focused: null, flattenOnDownload: false, unfilled: {} });
});

test("FormStore: flushDraft 는 걸린 commit 을 한 번 부르고, 뗀 뒤에는 부르지 않는다(M14)", () => {
  const s = createFormStore();
  let n = 0;
  s.registerDraft(() => n++);
  s.flushDraft();
  s.registerDraft(null);
  s.flushDraft();
  assert.equal(n, 1);
});
```

download 시험(있으면 더함): deps 의 `flatten()` 이 참이면 build 요청에 `flattenForms: true` 가 실리고, 원본 그대로 갈래(isUntouched)에서도 build 로 간다(D16). 보기 전용 문서(`viewOnly !== null`)는 굳히기가 켜져 있어도 원본 그대로 갈래 그대로다(엔진이 열지 못한 문서 — 11↔14 검토). 내려받기 시작 때 `flushDraft` 가 계획보다 먼저 불린다.

- [ ] **Step 2: 실패를 본다.**

- [ ] **Step 3: 구현한다**
  - `form-store.ts`: 작은 외부 창고(useSyncExternalStore 용). 문서를 놓을 때(`doc-released`) App 이 `reset()` 한다 — App.tsx 의 문서 바뀜 구독 자리를 읽고 한 줄.
  - `form-chunk.ts`: `import { createChunkLoader } from "./redact-chunk.ts"; const formUi = createChunkLoader<FormUiModule>(() => import("./form-ui.ts"));`(머리 주석: "redact-ui 와 같은 꼴 — form-ui.ts 를 정적으로 가져오면 첫 화면에 합쳐진다").
  - `FormBar.tsx`(첫 화면): `forms = baseSource(doc).forms`. 없으면 null. `complete` 거짓이면 `FORM_TEXT.incomplete`, `xfa === "pure"` 이면 `xfaOnly`, 채울 칸 0 이면 null. 그 밖: `채울 수 있는 칸 N개`(+ 막힌 칸이 있으면 `· 채울 수 없는 칸 M개`, `(doc.diagnosis?.signatureCount ?? 0) > 0` 이면 `FORM_TEXT.signed` — 빈 서명 칸만 있는 문서에는 띄우지 않는다, D27·M5) + 단추. 단추 상태: `mode === "loading"` → `aria-disabled` 즉시 + `useDelayGate(true)` 가 참이면 그림 자리에 `<Spinner />`(DownloadButton.tsx 꼴 — 폭 고정), `on` → 라벨 `양식 채우기 끝`, `failed` → 옆에 `loadFailed` 문구(role="status"). 누름: off/failed → `setMode("loading")` → `loadFormUi().then(() => setMode("on"), () => setMode("failed"))`; on → `setMode("off")`. 굳히기 확인란: `mode === "on"` 이거나 채운 값이 있거나 **`flattenOnDownload` 가 참일 때**(켠 채로 숨으면 끌 수 없다 — 개정 1 M6) `<label><input type="checkbox"/> 내려받을 때 칸을 쪽 내용으로 굳히기</label>`. 줄 전체는 `role="region" aria-label="양식"`. CSS 는 DiagnosisBanner.css 의 토큰을 읽고 같은 변수를 쓴다.
  - Editor.tsx 231 아래: `{doc !== null && props.objectHost?.forms !== undefined && <FormBar key={doc.sourceId} doc={doc} forms={props.objectHost.forms} />}`.
  - App.tsx objectHost 에 `forms: { store: app.forms, dispatch: (a: FormAction) => app.store.dispatch(a) }` — `app.forms = createFormStore()` 는 `wire-app.ts` 의 앱 조립(읽어서 같은 자리)에 한 줄.
  - download.ts·export-run.ts: `planDownload(state, doc)` 는 플래너 꼴(`ExportPlanner`)이라 인자를 늘리지 않는다. 대신 `ExportControllerDeps`(export-run.ts 157)에 선택 필드 `forms?: { flatten(): boolean; flushDraft(): void }` 를 더하고, `createDownloader` 가 `(state, doc) => planDownload(state, doc, deps.forms?.flatten() ?? false)` 로 감싼다 — `planDownload` 의 셋째 인자 `flatten = false`. `downloadSource(doc, flatten)`: `viewOnly` 갈래는 그대로(굳히기 무시), `isUntouched` 여도 `flatten` 이면 `{ kind: "build", state }`. `ExportPlan` 에 `flatten?: boolean` 을 싣고 `buildWith` 가 `engine.build(state, { flattenForms: true }, payload)` 로. `runExport`(export-run.ts 99–)는 **상태를 읽기 전에**(101 `const start = store.getState()` 앞) `deps.forms?.flushDraft()` 를 부른다 — 104 의 계획이 flush 뒤의 상태를 보도록(개정 2 m2). wire-app.ts 의 `createDownloader({...})` 와 추출 컨트롤러(extract.ts 의 `createExportController` 부르기)에 `forms: { flatten: …, flushDraft: () => app.forms.flushDraft() }` 를 준다 — 추출은 `flatten` 을 쓰지 않고(D15 — 굳히기는 내려받기만) `flushDraft` 만 쓴다. 나누기 실행(`rg "mergeNotices|createSplit" src/app` 로 찾는 나누기 시작 자리)도 시작 때 같은 `flushDraft` 를 부른다. 시험: 대역 창고에 걸어 둔 draft commit 이 상태를 바꾸면, build 요청에 실린 상태가 그 바뀐 상태다(download·extract 둘).

- [ ] **Step 4: 통과를 본다** — `npm test`, `npm run typecheck`, `npm run build` 후 `node -e` 로 `scripts/verify/first-screen.mjs` 의 `firstScreenJs("dist")` 를 불러 첫 화면 JS 합계(gzip)를 과제 시작 전(main 빌드)과 견줘 원장에 적는다(D26).
- [ ] **Step 5: 커밋** — 「기능: 양식 알림 줄·늦게 불러오기·굳히기 선택 — 5단계 C 과제 14」. 보고에 로딩 한 줄: "[양식 채우기] 덩어리 받기 → 단추 즉시 비활성 + 단추 안 200ms 지연 스피너(컨트롤 안·총량 없음)".

---

### Task 15: 양식 층(늦게 불러오는 덩어리)

**Files:**
- Create: `src/ui/form-layer-view.ts`, `src/ui/form-keys.ts`, `src/ui/form-draft.ts`, `src/ui/FormSlot.tsx`(첫 화면 쪽 자리), `src/ui/FormLayer.tsx`, `src/ui/FormLayer.css`, `src/ui/FormTextInput.tsx`, `src/ui/FormToggle.tsx`, `src/ui/FormChoice.tsx`
- Modify: `src/ui/form-ui.ts`(입구 내보내기), `src/ui/ObjectLayer.tsx`(161 옆 한 줄)
- Test: `src/ui/form-layer-view.test.ts`(순수 함수), `src/ui/form-keys.test.ts`, `src/ui/form-draft.test.ts`(조합 중 자르지 않음)

**먼저 읽는다:** `src/ui/RedactSlot.tsx`·`src/ui/RedactLayer.tsx`(덩어리 층 꼴), `src/ui/TextEditor.tsx`·`src/ui/line-editor-keys.ts`(IME 조합 중 Enter·Tab 처리), `src/core/coords.ts` rectPdfToScreen, `src/ui/useFocusOnMount.ts`, 스펙 5.3.

**Interfaces:**
- Consumes: `FormStore`, `FormWiring`, `tabOrder`·`nextField`, `fitText`, `currentValue`, `isSubstitute`·`fieldFont`·`displayText`, `FORM_TEXT`.
- Produces (순수, `src/ui/form-layer-view.ts`):

```ts
export type FieldMark = "required" | "substitute" | "script" | "unfilled";
export interface FieldBox { readonly field: FormField; readonly widget: number; readonly left: number; readonly top: number; readonly width: number; readonly height: number; readonly marks: readonly FieldMark[] }
/** unfilled = 그 쪽 미리보기가 채우지 못한 칸 이름(D30). 표시는 그 칸이 values 에 있을 때만(개정 2 m1) */
export function fieldBoxes(summary: FormSummary, values: FieldValues, sourceIndex: number, geometry: PageGeometry, scale: number, unfilled: ReadonlySet<string>): FieldBox[];
// form-keys.ts — 개정 1 I10: line-editor-keys.ts 24 와 같은 세 겹 조합 검사(조합 ref · isComposing · keyCode 229)
export type FormKey = "commit" | "next" | "prev" | "cancel" | null;
export function formKeyOf(e: { key: string; shiftKey: boolean; isComposing: boolean; keyCode: number }, composing: boolean, multiline: boolean): FormKey;
// form-draft.ts — 편집 중 글의 자르기 시점
/** 조합 중이면 글을 그대로 두고, 조합이 끝났거나(compositionend) 조합이 아니면 fitText 로 자른다 */
export function draftText(field: FormField, text: string, composing: boolean): { readonly text: string; readonly clipped: boolean };
```

- [ ] **Step 1: 시험을 쓴다**

```ts
// src/ui/form-keys.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { formKeyOf } from "./form-keys.ts";

const k = (key: string, over: Partial<{ shiftKey: boolean; isComposing: boolean; keyCode: number }> = {}) => ({ key, shiftKey: false, isComposing: false, keyCode: 0, ...over });

test("formKeyOf: 조합 중에는 아무것도 가로채지 않는다 — 조합 ref·isComposing·keyCode 229 세 겹(IME, I10)", () => {
  assert.equal(formKeyOf(k("Enter", { isComposing: true }), false, false), null);
  assert.equal(formKeyOf(k("Tab", { isComposing: true }), false, false), null);
  assert.equal(formKeyOf(k("Enter", { keyCode: 229 }), false, false), null); // Safari 는 조합을 끝내는 Enter 에 isComposing 거짓·229
  assert.equal(formKeyOf(k("Enter"), true, false), null);                   // compositionstart~end 사이 ref
});

test("formKeyOf: 한 줄 칸 Enter = commit, 여러 줄 칸 Enter 는 줄바꿈(null), Tab·Shift+Tab, Esc = cancel", () => {
  assert.equal(formKeyOf(k("Enter"), false, false), "commit");
  assert.equal(formKeyOf(k("Enter"), false, true), null);
  assert.equal(formKeyOf(k("Tab"), false, true), "next");
  assert.equal(formKeyOf(k("Tab", { shiftKey: true }), false, false), "prev");
  assert.equal(formKeyOf(k("Escape"), false, false), "cancel");
});
```

```ts
// src/ui/form-draft.test.ts — 개정 1 I10: 조합 중 자르면 IME 가 깨진다
import { test } from "node:test";
import assert from "node:assert/strict";
import { draftText } from "./form-draft.ts";
import { textField } from "../core/test-support/form-fields.ts";

test("draftText: 조합 중이면 한도를 넘어도 그대로, 조합이 끝나면 자른다", () => {
  const f = textField({ maxLen: 2 });
  assert.deepEqual(draftText(f, "가나ㄷ", true), { text: "가나ㄷ", clipped: false });
  assert.deepEqual(draftText(f, "가나다", false), { text: "가나", clipped: true });
});
```

```ts
// src/ui/form-layer-view.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { fieldBoxes } from "./form-layer-view.ts";
import { summaryOf } from "../core/test-support/form-fields.ts";

test("fieldBoxes: 그 쪽 위젯만, 화면 사각형, 표시(필수·대체 글꼴·스크립트)", () => {
  const s = summaryOf([["a", 0, [100, 700]], ["b", 1, [0, 0]]], { 0: null }, { a: { required: true, script: true } });
  const g = { box: [0, 0, 600, 800], rotation: 0 } as const;
  const boxes = fieldBoxes(s, { a: { value: { kind: "text", text: "홍" }, pages: [0], sans: true } }, 0, g as never, 1, new Set(["a"]));
  assert.equal(boxes.length, 1);
  assert.deepEqual(boxes[0]!.marks, ["required", "substitute", "script", "unfilled"]);
  // 개정 2 m1: 값을 원래대로 돌려 fieldValues 에서 빠진 칸에는 남은 unfilled 이름이 있어도 꼬리표를 달지 않는다
  assert.deepEqual(fieldBoxes(s, {}, 0, g as never, 1, new Set(["a"]))[0]!.marks, ["required", "script"]);
  assert.ok(boxes[0]!.width > 0 && boxes[0]!.height > 0);
});
```

(PageGeometry 의 실제 필드는 coords.ts 8–15 를 읽어 시험 값을 맞춘다.)

- [ ] **Step 2: 실패를 본다.**

- [ ] **Step 3: 구현한다**
  - `FormSlot.tsx`(첫 화면, RedactSlot 꼴): `ui = formUiLoaded()`; `ui === null || mode !== "on" || page 가 바탕 원본 쪽이 아님` → null; 아니면 `<ui.FormLayer …/>`.
  - `FormLayer.tsx`: `fieldBoxes` 의 칸마다 절대 위치 요소(`unfilled` 는 창고의 `unfilled[page]`). 칸 테두리(양식 표시 — `outline: 1px solid var(--…)`), 표시 글자(작은 꼬리표 — `unfilled` 는 `FORM_TEXT.unfilled` "채우지 못함", 경고 색). 투명 누름 자리는 `:focus-visible` 에서 테두리를 2px·강조 색으로 바꿔 키보드 포커스가 보이게 한다(M14). 막힌 칸은 테두리만 점선, 입력 없음. 종류별: 글 → `FormTextInput`, 체크·라디오 → `FormToggle`, 콤보·목록 → `FormChoice`. 층의 `aria-label` "양식 칸".
  - `FormTextInput.tsx`: 포커스 없을 때는 투명한 `<button>`(누르면 포커스·편집 시작, 화면 낭독용 이름 = 칸 이름 + 표시), 편집 중에는 `<input>`/`<textarea>`(여러 줄) — 불투명 배경, 칸 크기, 글꼴 크기는 `field.fontSize`(0 이면 칸 높이의 70%), 정렬은 `field.align`(0 왼·1 가운데·2 오른 — 개정 1 I11). `compositionstart`/`compositionend` 로 조합 ref 를 들고, `onChange` 에서 `draftText(field, text, composing)` 로 — 조합 중에는 자르지 않고 `compositionend`·commit 때 자른다(I10, 잘렸으면 상태 알림 "글자 수 한도에 닿았습니다" — 값 글은 내지 않음, GC21). 편집을 시작하면 `store.registerDraft(commit)`, 끝나면 `registerDraft(null)`(M14), comb 칸은 `letter-spacing` 으로 칸 수에 맞춘다. `formKeyOf(e, composingRef.current, field.multiline)` 로 commit(디스패치 `form-set`)·next/prev(commit 후 `nextField` 의 칸에 포커스 — 다른 쪽이면 기존 쪽 이동 `go-to-page` 를 보내고 그 쪽 층이 그려지면 포커스: 창고의 `focused` 로 넘김)·cancel(편집 버림). 흐림도 commit. `next` 가 null 이면 `preventDefault` 하지 않아 브라우저 기본 Tab 으로 층을 나간다.
  - `FormToggle.tsx`: 투명 `<button role="checkbox">`(체크) 또는 `role="radio"`(라디오, 같은 칸은 `role="radiogroup"` 로 묶음), `aria-checked` 는 `currentValue`. 누름·Space 에 바로 `form-set`. 라디오를 다시 누르면 `NoToggleToOff` 와 무관하게 그대로(끄지 않음).
  - `FormChoice.tsx`: 포커스 없을 때 투명 단추, 편집 중 `<select>`(목록은 `multiple size`), 라벨 = `options[].label`, 값 = 내보내기 값. 바꿈에 바로 `form-set`.
  - ObjectLayer.tsx 161 옆에 `<FormSlot page={page} host={host} geometry={geometry} matrix={matrix} />`.
  - 각 파일 120줄·함수 50줄 안(넘으면 `useFormField.ts` 같은 훅으로 뗀다).

- [ ] **Step 4: 통과를 본다** — `npm test`, `npm run typecheck`, `npm run build`. 첫 화면 JS 를 다시 재어 `form-ui` 덩어리가 첫 화면에 들지 않았는지(`firstScreenJs` 목록에 FormLayer 문자열 없음) 확인한다.
- [ ] **Step 5: 개발 서버로 손 확인** — GC13 대로 5183 을 띄우고 Playwright 새 탭에서 `formDoc` 으로 만든 파일(임시 폴더에 쓴 것)을 열어: 알림 줄 → [양식 채우기] → 글 칸에 "홍길동"(IME 는 사람 확인 몫) 입력·Tab 이동·체크 누름·콤보 고름 → 미리보기가 값을 그리는지 스크린샷. 탭은 `about:blank` 로 돌리고 서버를 끈다.
- [ ] **Step 6: 커밋** — 「기능: 양식 칸 입력 층 — 5단계 C 과제 15」. 보고에 로딩 한 줄: "값 바꾼 뒤 미리보기 → 기존 얇은 막대(쪽 그림 유지)".

---

### Task 16: 미리보기의 채우지 못한 칸 알림(D30)

요약 글은 개정 1 I4 로 과제 10 이 맡았다. 이 과제는 조정자 판정 I18 의 앞 절반 — 엔진이 그 쪽에서 채우지 못한 칸을 화면이 알게 한다.

**Files:**
- Modify: `src/engine/protocol.ts`(PreviewOutput 54 에 `unfilled?: readonly string[]`), `src/engine/page-preview.ts`(`previewBySubset` 160–165 가 이미 받는 `report` 의 `forms.unfilled` 를 `outputOf`(70)에 넷째 인자로 넘겨 싣기 — 개정 2 m6), `src/app/preview-flow.ts`(47 deps 에 `onUnfilled?`, 118 옆 한 줄), `src/app/wire-app.ts`(194 createPreviewFlow 에 `onUnfilled: (page, names) => app.forms.setUnfilled(page, names)`)
- Test: `src/engine/form-preview.test.ts`, `src/app/preview-flow.test.ts`(더함 — 있으면)

**먼저 읽는다:** 위 파일들(page-preview.ts 가 rewritePipeline 의 report 를 어떻게 받는지 — 받지 않으면 report 를 돌려주는 길을 한 줄로 낸다), `src/app/preview-flow.ts` 의 `onLines` 꼴(같은 꼴로 단다).

**Interfaces:**
- Produces: `PreviewOutput.unfilled?: readonly string[]`(비면 키 없음 — 기존 응답 바이트 그대로), `PreviewFlowDeps.onUnfilled?: (page: PageId, names: readonly string[]) => void`(응답마다 부른다 — 빈 목록이면 지운다).

- [ ] **Step 1: 시험을 쓴다**

```ts
// src/engine/form-preview.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { previewFilled } from "./test-support/form-session.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";

test("D30: 그 쪽에서 채우지 못한 칸의 이름만 싣고 값은 싣지 않는다", async () => {
  const out = await previewFilled(await formDoc({}), { [FIELD.combo]: { kind: "choice", values: ["XXX"] }, [FIELD.check]: { kind: "check", on: true } }, 2, { raw: true });
  assert.deepEqual(out.unfilled, [FIELD.combo]);
  assert.equal(JSON.stringify(out).includes("XXX"), false);
});

test("D30: 다 채웠으면 키가 없다", async () => {
  const out = await previewFilled(await formDoc({}), { [FIELD.check]: { kind: "check", on: true } }, 2);
  assert.equal(Object.hasOwn(out, "unfilled"), false);
});
```

preview-flow 시험(있으면): 엔진 대역이 `unfilled: ["a"]` 를 돌려주면 `onUnfilled(page, ["a"])`, 없으면 `onUnfilled(page, [])`.

- [ ] **Step 2: 실패를 본다.**
- [ ] **Step 3: 구현한다** — page-preview.ts `previewBySubset` 에서 `outputOf(bytes, report.objects, lines, report.forms.unfilled)` 로 넘기고, `outputOf` 는 길이가 0 보다 클 때만 `unfilled` 를 싣는다. 과제 10 의 form-pages C1 시험에 `assert.equal(Object.hasOwn(p1, "unfilled"), false)` 를 더한다. preview-flow.ts 118 옆: `deps.onUnfilled?.(page, out.unfilled ?? [])`. `previewFilled`(과제 10 의 form-session 도우미)에 넷째 인자 `{ raw?: boolean }` 를 더한다.
- [ ] **Step 4: 통과를 본다** — `npm test`, `npm run typecheck`.
- [ ] **Step 5: 커밋** — 「기능: 미리보기가 채우지 못한 칸 이름을 알림 — 5단계 C 과제 16」.

---

### Task 17: 자동 검증 `verify:forms` 와 변이

**Files:**
- Create: `scripts/verify-forms.mjs`, `scripts/verify/form-child.mjs`, `scripts/verify/form-checks.mjs`, `scripts/verify/form-checks.test.mjs`, `scripts/verify/form-mutations.mjs`, `scripts/verify/form-mutation-list.mjs`, `scripts/verify/form-synthetic.mjs`, `scripts/verify/form-ap-text.mjs`(모양 글 읽기 — 과제 8 의 apText 와 같은 길)
- Modify: `package.json`(scripts 에 `"verify:forms": "node scripts/verify-forms.mjs"` 한 줄)

**먼저 읽는다:** `scripts/verify-redact.mjs`(자식·보고·합성 문서 꼴), `scripts/verify/common.mjs`, `scripts/verify/proc.mjs` runWatched, `scripts/verify/object-session.mjs` engineSession, `scripts/verify/redact-mutations.mjs`·`redact-mutation-list.mjs`(변이 실행 꼴 — 소스 한 곳을 제자리에서 바꾸고 시험 파일을 돌려 실패 이름을 모은 뒤 finally 로 되돌리고 `git status -- src` 가 깨끗한지 본다), `scripts/verify/redact-report-stem.mjs`(보고 이름), `src/engine/test-support/form-ap-text.ts`(과제 8).

**Interfaces:**
- Produces: `checkForm(result): { criteria: Record<"c1"|"c2"|"c3"|"c4"|"c5"|"c6"|"c7"|"c8", "PASS"|"FAIL"|"N/A">, counts }`(form-checks.mjs, 순수), 종료 코드 0/1/2(verify-redact 와 같은 뜻).

동작:
- 대상: 합성 문서(`form-synthetic.mjs` — 시험 도우미 `formDoc` 을 그대로 불러 임시 폴더에 xfa 없음·혼합 XFA·서명 셋을 씀) + `samples/public/` 에서 **열 때 읽기가 채울 칸을 1개 이상 낸 문서**(조사 기준 irs-fw9·uscourts-ao240 — 이름을 박지 않고 읽기 결과로 고른다).
- 문서마다 새 자식 프로세스(`CHILD_LIMITS`): `engineSession` 으로 open → `forms` 의 채울 칸마다 결정적 값(글: "KIM-7731" 또는 한글 칸 판정용 "홍길동"을 칸 차례 홀짝으로, MaxLen 이면 자름; 체크: 켬; 라디오: 마지막 위젯; 고르기: 마지막 선택지) → build(채움) · build(채움 + 굳히기) · build(쪽 회전만 — 채우지 않음) 셋.
- 판정(9.1 C): ① pdf-lib 사전 읽기와 PDF.js `getFieldObjects` 둘 다 넣은 값과 같음 — 라디오는 값 있는 항목의 값이 **고른 위젯의 내보내기 값**(`/Opt` 가 있으면 그것)이고, 어느 위젯인지는 pdf-lib `/AS` 로 가른다(개정 1 I2) ② 채운 글·고르기 칸의 모양 글 — 위젯 `/AP /N` 을 빈 쪽에 찍어 PDF.js `getTextContent` 로 읽은 글(쪽 글자에는 주석 모양 글이 없다 — 개정 1 I1)이 값(목록은 라벨들)과 같고 `?` 없음, 한글 칸이 둘 이상이면 가린 값이 없어도 칸마다 글꼴 ref 가 다름(D10) ③ 바꾼 위젯의 DA 글꼴 이름이 `/DR /Font` 에 있음 ④ 바꾸지 않은 칸의 `/AP`·`/DA`·`/V` 해시 같음 ⑤ 위젯 사각형(2px 여유) 밖 픽셀 차이 0(Chrome 단계는 `chrome-stage.mjs` 가 있으면 함께) ⑥ 굳힌 결과에 칸 없음(서명 칸만), 채운 결과와 픽셀 차이 ≤ 4 ⑦ 혼합 XFA: 채우면 `/XFA` 없음·회전만은 있음·굳히기만 해도 없음(I7) ⑧ /Opt 라디오·상속 칸이 합성 문서에서 맞음. 덧붙여 ⑨(이 계획의 판정) 합성 문서에서 한 칸을 가리기 영역으로 덮은 저장의 모든 `/ToUnicode` 를 풀어 그 칸 값의 글자가 없음(D29).
- 성능(9.2): 문서마다 열 때 읽기 ms(open 응답 시각 차이가 아니라 자식 안에서 `readForms` 를 따로 잰 값), 칸 하나 바꾼 뒤 그 쪽 preview ms(중앙값·최대) — 판정 없이 기록(D32 — 단위 시험에는 시간 단정이 없다), 500칸 합성 문서(`manyFieldsDoc(500,10)`) 포함.
- 보고: `verification-out/stage5c/forms-<날짜>[-<이름>].json`·`.md`(커밋 기준 `git rev-parse HEAD` 포함). **값은 쓰지 않는다** — 셈·칸 수·해시만(GC21). 보고에 심은 값("KIM-7731"·"홍길동")이 나오면 종료 코드 1.
- 변이(`form-mutations.mjs` + 목록 `form-mutation-list.mjs`, `--mutations` 로만): redact-mutations.mjs 와 같은 방식 — 엔진 소스 한 곳을 제자리에서 문자열 치환하고 양식 시험 파일(`src/engine/form-*.test.ts` 와 `src/app/form-*.test.ts`)을 돌려 실패한 시험이 하나라도 있으면 잡힘, finally 로 되돌리고 끝에 `git status -- src` 깨끗함을 확인. 변이(개정 1 M13 으로 늘림): (a) 위젯 DA 되돌리기 생략(③·크기 0 시험), (b) 표준 글꼴로 한글 그리기(②), (c) 라디오 `/AS` 를 `/Opt` 차례로 쓰기(⑧·I14 시험), (d) 채우기 XFA 빼기 생략(⑦), (e) 굳히기에서 서명 칸도 굳히기(⑥), (f) 모든 위젯 다시 그리기(④), (g) 채우기 걸이를 `objectsThenRedact` 뒤로 옮기기(가린 값 새기 — form-redact 시험), (h) `registerDrFont` 생략(③·M3 시험), (i) `remainingFields` 대신 모든 이름으로 글꼴 정하기(C1 — form-pages 시험), (j) `chainIntact` 검사 생략(C2 — 깨진 사슬 시험), (k) `flattenLost` 셈 생략(I6), (l) 굳히기 XFA 빼기 생략(I7), (m) `pruneFillFonts` 생략(D29 — ToUnicode 시험), (n) 한글 칸끼리 부분 글꼴 하나를 나눠 쓰기(D10·D29 — ToUnicode 시험), (o) `finishForms` 의 DA 되돌림 생략(D31 — B3 ToUnicode 시험), (p) `fitText` 제어 문자 거르기 생략(I18 — form-input 시험), (q) `finishForms` 의 `await pdf.flush()` 생략(개정 2 N1 — 영역 없는 지우기 효력 시험·던진 칸 시험), (r) `fillOne` 의 `font-unavailable` 다시 던지기 생략(개정 2 N3 — C1 시험). (o) 는 `/DA` 되돌림 생략으로, B3 ToUnicode 시험과 개정 2 N2 의 목록 `/Opt` 시험 둘 다에 걸린다. 변이가 살아남으면 종료 코드 1.

- [ ] **Step 1: `form-checks.test.mjs` 를 쓴다** — 판정 함수에 손으로 만든 결과 객체를 넣어 각 기준의 PASS/FAIL 과 "값이 보고에 나오면 실패"를 시험한다.
- [ ] **Step 2: 실패를 본다** — `node --test scripts/verify/form-checks.test.mjs`.
- [ ] **Step 3: 구현한다** — 위 동작. 파일마다 120줄 안.
- [ ] **Step 4: 통과를 보고 한 번 돌린다** — GC13 대로: `pgrep` 확인 → `caffeinate -i /usr/bin/time -l npm run verify:forms -- --name=task17` → 종료 코드 0, 보고 경로·최대 RSS 를 원장에. 이어 `--mutations --name=task17-mut` 도 한 번(혼자).
- [ ] **Step 5: 커밋** — 스크립트 여덟과 package.json, 「검증: 양식 자동 검증과 변이 — 5단계 C 과제 17」. `verification-out/` 은 커밋하지 않는다.

---

### Task 18: 마무리 검증·사람 확인·문서

**Files:**
- Create: `docs/verification/stage5c.md`
- Modify: `docs/stage5-notes.md`(「5단계 C 를 마치며 — D 에 넘길 것」 절), 스펙 `docs/superpowers/specs/2026-12-27-stage5-advanced-edit-design.md` 11장(개정 항목 하나)

- [ ] **Step 1: 시험·타입·빌드** — `npm test`(실패 0, 수를 적는다), `npm run typecheck`(0), `npm run build`(성공).
- [ ] **Step 2: 무거운 검증을 하나씩(GC13)** — 각각 `pgrep` 확인 → `caffeinate -i /usr/bin/time -l` 로, 보고 이름은 `verification-out/stage5c/` 아래 `-final`:
  1. `npm run verify`  2. `npm run verify:objects`  3. `npm run verify:lines`  4. `npm run perf:stage4`  5. `npm run verify:images`  6. `npm run verify:redact -- --name=stage5c-final`(B3 기준선과 견줘 회귀 없음)  7. `npm run verify:forms -- --name=final`  8. `npm run verify:forms -- --mutations --name=final-mut`.
  하나라도 실패하면 멈추고 원인을 고친 뒤(새 과제가 아니라 그 과제 범위의 고침 커밋) 처음부터 다시.
- [ ] **Step 3: 첫 화면 JS** — `firstScreenJs("dist")` 합계(gzip)를 main `eb8e14b` 빌드와 견줘 늘어난 양을 적는다(D26: 3 KB 넘으면 까닭을 적는다).
- [ ] **Step 4: 성능 기록(9.2)** — verify:forms 보고의 열 때 읽기(500칸 포함)·칸 하나 바꾼 뒤 미리보기 중앙값·최대를 옮긴다. 목표(100ms·300ms)를 넘으면 숫자와 까닭을 위험으로 적는다(판정 없이 기록이라는 스펙 문구를 따른다 — D32). 한글 칸마다 부분 글꼴이 들어가는 비용(D29)도 합성 문서에서 한글 칸 1개·5개 저장 크기 차이로 적는다.
- [ ] **Step 5: 사람 확인 목록(9.3 C)을 `docs/verification/stage5c.md` 에 적는다** — 자동으로 못 하는 것:
  1. 한글 실제 양식 문서(관공서·은행 — 코퍼스에 없음)를 열어 채우기
  2. 채운 결과를 Acrobat·미리보기(macOS)로 열어 값·모양 확인
  3. 그 프로그램에서 다시 고쳐 보기(재편집 — NeedAppearances 를 건드리지 않았으므로 그쪽이 다시 그릴 수 있음)
  4. 실제 한글 IME(조합 중 Enter·Tab, 자모 분리 없음)
  5. 굳힌 문서의 모양(인쇄 미리보기 포함)
  6. 혼합 XFA 문서(irs-fw9)를 채워 Acrobat 에서 값이 보이는지
  7. B3 넘김의 사람 확인 ⑥(값이 지워진 위젯의 모양)을 채운 값으로 다시
  8. 한컴·Word 에서 만든 PDF 양식(스펙 10-20 — 표본에 없음)
  9. 투명 누름 자리의 키보드 포커스 테두리가 보이는지(Tab 만으로 칸을 돌며 — M14), 입력 중 Cmd+S 로 내려받아도 입력한 글이 저장되는지
  각 항목에 "확인하지 않음"으로 두고 사용자에게 넘긴다(자동으로 확인한 척하지 않는다).
- [ ] **Step 6: `docs/verification/stage5c.md`** — 실행한 명령·커밋·시험 수·각 검증의 종료 코드·보고 경로(상대 경로)·최대 RSS·9.1 C ①~⑧ 표(어느 시험·어느 판정이 덮는지)·9.2 수치·첫 화면 JS·사람 확인 목록.
- [ ] **Step 7: `docs/stage5-notes.md` 「5단계 C 를 마치며 — D 에 넘길 것」** — 새로 생긴 고칠 곳(`fieldValues` 가 「편집 값에 필드를 더할 때 고칠 곳」에 든 자리), 파이프라인 차례(채우기 = 다시 짜기 뒤·가리기 앞, 굳히기 = 지우기·새 개체 뒤 `finishForms`, 남는 채우기 글꼴 빼기 = 그 뒤·마지막 쓸기 앞), 내용 판 여섯째 꼴, `getForm` 금지와 `preserveXFA`, 알고 가는 위험(아래 목록에서 남은 것), D 가 건드릴 때 깨지기 쉬운 시험(D15 셈 같음·GC16 ② 해시·④ 스냅숏).
- [ ] **Step 8: 스펙 11장** — B3 항목 꼴로: "**묶음 C(양식 채우기·굳히기)를 마침**(계획 `docs/superpowers/plans/2026-12-29-stage5c-form-fill.md`, 검증 `docs/verification/stage5c.md`, D 에 넘길 것 `docs/stage5-notes.md`) — D3(라디오 값은 위젯 번호), D5(내용 판 여섯째 꼴), D8(채우기 자리), D10·D11(글꼴), D15·D16(굳히기는 내려받기 선택), D17(양식 모드는 도구 아님), D23(새 남은 곳 출처를 만들지 않음 — B3 의 필드 출처가 채운 값을 찾는다), D29(한글 칸마다 부분 글꼴·남는 채우기 글꼴 빼기), D30(미리보기의 채우지 못한 칸), D31(지우기 뒤 셈). 스펙과 다르게 간 것: GC7 내려받기 표시(기존 내려받기 표시를 그대로 쓴다 — 양식 전용 진행률 없음), `fieldValues` 는 `deletePages`·`subsetState` 가 거르지 않는다(지운 쪽의 항목은 엔진이 세지 않고 지나감 — D25)." (개정 1 M12)
- [ ] **Step 9: 커밋** — 세 문서, 「문서: 5단계 C 검증 기록과 넘길 것 — 5단계 C 과제 18」.

---

## 의존 순서

1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 12 → 13 → 14 → 15 → 16 → 17 → 18.
- 8·9 는 10 전에 `fillDirect` 로 시험하고, 10 이 `buildDocument` 길로 바꾼다.
- 12 는 6(LoadedSource.forms)과 2·3 이 있어야 한다. 14·15 는 12·13 이 있어야 한다.
- 16 은 10(report 의 `unfilled`)·14(창고 `setUnfilled`)·15(꼬리표)가 있어야 한다.
- 17 은 10·11·6 이 있어야 하고, 18 은 모두 뒤.

## 알고 가는 위험

1. **찾아 지우기가 사용자가 채운 값을 지운다**(D23): 다른 곳에서 가린 말이 채운 값에 있으면 B3 의 필드 출처로 세어지고, 지우기를 켜면 그 값(과 위젯 `/AP`)이 사라진다. 확인 창에는 출처별 셈으로만 보인다 — 칸 값이라는 사실은 저장 뒤 요약의 "채운 칸 N개의 값이 [찾은 것 지우기]로 지워졌습니다"(D31)로만 드러난다.
2. **pdf-lib 공급자의 모양 한계**: 정렬·자동 크기·여러 줄 줄바꿈·comb 는 pdf-lib 의 배치(layout.ts)를 따른다. Acrobat 이 그리는 모양과 몇 pt 다를 수 있다. 스펙 7.4 의 약속 "이 앱이 만든 모양으로 보인다"의 범위다. 회전된 위젯(`/MK /R`)은 공급자가 다룬다고 되어 있으나 합성 시험에 회전 위젯이 없다 — 과제 1 의 `rotated` 칸과 과제 8 의 시험이 글이 읽히는지만 본다(모양의 정확한 배치는 사람 확인 몫).
3. **콤보의 `/V` 잠시 바꾸기**(D13): 공급자가 `/V` 글을 그리는 동작에 기댄다. pdf-lib 가 바뀌면 깨진다 — 과제 8 의 "라벨을 그린다" 시험이 잡는다.
4. **Noto 글꼴 두 번 풀기**: 채우기의 `FontShelf.create` 와 새 개체 쓰기의 `makeObjectAssets` 가 같은 글꼴을 따로 푼다. 한글 칸과 새 글 개체가 함께인 저장은 풀기 시간이 더 든다. 9.2 측정에서 드러나면 D 단계로 넘긴다.
5. **열 때 읽기 비용**: 칸이 아주 많은 문서는 `FORM_READ_TIME_LIMIT_MS`(1000)에 걸려 채우기를 열지 않는다. 500칸 100ms 목표는 단위 시험에서 판정하지 않고(D32) `verify:forms` 보고와 과제 18 에만 기록한다 — 넘어도 문은 막지 않는다.
6. **겹친 이름·직접 객체 칸은 막는다**(D7·D28): 일부 실제 문서는 채울 칸이 줄어든다. 보이는 셈("채울 수 없는 칸 N개")으로 알린다.
7. **편집 가능 콤보에 자유 글을 넣지 못한다**(D13): 스펙의 "고르기"를 좁게 읽은 결정이다.
8. **NeedAppearances 참인 문서**: 바꾸지 않은 칸은 뷰어가 다시 그릴 수 있지만 바꾼 칸은 이 앱의 모양이 들어간다. 뷰어가 바꾼 칸도 다시 그리면 대체 글꼴이 아닌 원래 DA 글꼴(`/DR` 에 등록한 우리 글꼴)로 그린다 — 같은 글꼴이라 모양이 크게 다르지 않을 것으로 보지만 사람 확인 2·3 의 몫이다.
9. **서명된 문서**: 채우면 서명이 깨진다(기존 알림). 서명 칸 자체는 막는다. 증분 저장으로 서명을 지키는 길은 범위 밖.
10. **보이는 값은 미리보기에 기댄다**(D21): 미리보기가 늦으면 포커스를 뗀 직후 쪽 그림이 옛 값을 잠깐 보인다(얇은 막대로 알림). 화면=저장 약속을 위해 앱 입력 상자로 덮어 그리지 않는 쪽을 골랐다.
11. **칸 이름은 화면·보고에 낸다**(GC21): 칸 이름이 개인정보를 담는 문서(예: 이름이 값처럼 쓰인 칸)는 드물지만 있다. 값만 숨긴다.
12. **B1 위험(위젯 일부만 가리면 칸 `/V` 가 남음)은 그대로**: 채운 값도 같은 규칙을 따른다 — B1 의 위젯 판정이 위젯 전체를 빼지 않으면 값이 남는다.
13. **pdf-lib 내부 동작 의존**: `createPDFAcroField`·공급자는 공개 내보내기지만 `getForm` 을 부르지 않는다는 사실은 설치본 2.11.1 을 읽어 확인한 것이다. 판이 바뀌면 GC16 ② 해시와 D1 시험을 다시 본다.
14. **한글 칸마다 부분 글꼴**(D10·D29, 조정자 판정 I16 ⓐ): 칸끼리 부분 글꼴을 나누지 않으므로 한글 칸 수만큼 파일이 커진다(칸당 수 KB~수십 KB, 글자 수에 따라). 한글 칸이 수십 개인 양식은 수백 KB~1 MB 넘게 커질 수 있다. 가린 값이 다른 칸의 글꼴로 새지 않게 하려는 값이다 — 과제 18 이 크기 차이를 적는다.
15. **남는 채우기 글꼴 빼기는 이 저장이 넣은 글꼴만 보고, flush 뒤에야 성립한다**(D29): 원래 `/DR` 에 있던 글꼴(문서가 넣은 한글 글꼴 등)에 남은 글자는 B1·B3 의 기존 규칙 몫이다. 빼기는 `pdf.flush()` 로 글꼴 객체가 생긴 뒤에만 쓸기가 치울 수 있다 — 적용된 영역이 결과 상태에 없는 갈래(영역 쪽을 지웠거나 떼어 낸 상태의 지우기 효력)는 `objectsThenRedact` 의 flush 를 거치지 않으므로 `finishForms` 가 스스로 flush 한다(개정 2 N1). flush 를 빼는 변경은 변이 (q) 가 잡는다.
16. **미리보기의 "채우지 못함"은 미리보기가 돌아온 뒤에 붙는다**(D30): 그 전에는 상태가 새 값이고 쪽 그림이 옛 값인 채 꼬리표가 없다(얇은 막대만).

## 스펙 덮개 확인

| 스펙 | 덮는 곳 |
|---|---|
| 2.1 C 줄(채우기·한글 모양·굳히기 선택) | 과제 8·9·10·11·14 |
| 2.2 양식 제외(만들기·지우기·서명·스크립트·원본 넣은 글꼴·순수 XFA·AnnotationLayer) | D7·D10·D14·GC20, 과제 5·15(AnnotationLayer 를 쓰지 않음) |
| 2.3 B3 가 C 값도 찾음 | D8·D23, 과제 10 form-redact.test |
| 3.1 FieldValue·고칠 곳 | D3·D4, 과제 2·3 |
| 3.2 가리기는 C 값 뒤 | D8, 과제 10 |
| 3.3 칸 테두리 표시 | D21, 과제 15 |
| 5.3 알림 줄·입력 상자·IME·Tab·MaxLen·comb·여러 줄·읽기 전용·필수·대체 글꼴 셈 | 과제 10(요약 글)·13·14·15·16(채우지 못한 칸) |
| 5.5 양식 줄 넷 | GC7, 과제 14·15 |
| 7.1 픽스처 | 과제 1(+ 표본 둘은 과제 17) |
| 7.2 읽을 것·상속·DA 차례 | 과제 4·5 |
| 7.3 preserveXFA·XFA·바꾼 칸만·체크/라디오·/Opt·서명·굳히기 | D1·D9·D12·D14·D15, 과제 6·8·9·10·11 |
| 7.4 글꼴·DR·대체 표시·NeedAppearances | D10·D11, 과제 7·8 |
| 9.1 C ①~⑧ | ① 과제 9·17 ② 과제 8·17 ③ 과제 7·8·17 ④ 과제 10·17 ⑤ 과제 10·17 ⑥ 과제 11·17 ⑦ 과제 10·11·17 ⑧ 과제 9·17 (+ 계획 판정 ⑨ D29: 과제 10·17) |
| 9.1 모든 묶음 공통 | 과제 18 Step 1·2 |
| 9.2 양식(읽기 100ms·미리보기 300ms·첫 화면 JS·늦게 불러오기) | 과제 5·14·17·18 |
| 9.3 C | 과제 18 Step 5 |
| 10 의 14~17·20 | 과제 18 문서(스펙 10장 항목을 읽어 해당 결정 번호를 넘길 것 절에 적는다) |
| 11장 | 과제 18 Step 8 |
