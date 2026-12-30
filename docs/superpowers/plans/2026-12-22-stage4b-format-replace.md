# 4단계 B: 줄 서식과 찾아 바꾸기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A(찍힌 글자로 줄 고치기) 위에 **줄 전체 서식**(색·크기·흉내 굵게)과 **찾아 바꾸기**([바꾸기]·[모두 바꾸기])를 더한다. 서식도 글과 같이 "판정 요청 → 이력 한 칸"을 거치고, 판정·미리보기·저장이 같은 엔진 함수를 쓴다. [모두 바꾸기]는 적용 전에 엔진이 곳마다 실제로 판정한 요약을 보이고, 받아들인 편집만 이력 한 칸으로 넣는다.

**Architecture:** 편집 값 `LineEdit` 에 선택 필드 `format`(색·크기 배율·굵게)을 더한다. 엔진은 A 의 글 단계(`applyLineEdits` → 내용 C1)를 그대로 두고, 그 뒤에 **서식 단계**(새 `line-format-*.ts`)를 붙인다: C1 을 다시 읽어 서식이 걸린 줄의 글자 범위에 색·획·크기 연산자를 끼워 넣고(바뀌지 않은 글자의 바이트는 건드리지 않는다), 다시 읽어 확인한 뒤, 두 단계의 패치를 **원본 기준 패치 하나로 합성**한다(`composePatches`) — 그래서 저장·미리보기의 쓰기 모듈(`writePageContent`)과 충돌 장부(`PatchLedger`)는 그대로다. 이 두 단계를 `computeLines` 안에 넣어 줄 정보·판정·저장·미리보기가 같은 함수를 쓴다. 찾아 바꾸기는 엔진의 새 요청 `line-replace`(쪽 하나의 여러 곳을 한 번에 판정)와 앱의 새 흐름 `replace-flow.ts`, 리듀서의 새 동작 `line-set`(여러 쪽의 편집 목록을 한 칸으로)로 짓는다.

**Tech Stack:** react 19.3.1 · react-dom 19.3.1 · vite 8.4.1 · typescript 7.0.2(strict, 타입 지우기 실행 — `enum`·`namespace`·매개변수 속성 금지, import 에 `.ts` 확장자, 타입은 `import type`) · pdfjs-dist 6.5.438 · @cantoo/pdf-lib 2.11.1 · @cantoo/fontkit 2.0.12 · @vitejs/plugin-react 6.3.1 · @types/node 26.6.11 · Node 내장 테스트 러너(`node --test`). 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-12-21-stage4-edit-text-design.md` (묶음 B — 2.1 의 B 줄, 3.2 "흉내 굵게", 4, 5.4, 5.5, 5.6 의 B 줄, 8.1-1·11·12 의 B, 8.2 [모두 바꾸기] 100곳). A 가 넘긴 것 `docs/stage4-notes.md` 「4단계 A 를 마치며 — B·C 에 넘길 것」, A 의 검증 `docs/verification/stage4a.md`, A 의 계획 `docs/superpowers/plans/2026-12-21-stage4a-line-edit.md`(구조·관례의 본), A 의 진행 기록 `.superpowers/sdd/2026-12-21-stage4a-line-edit/progress.md`(N1~N3).

**조정자에게 한 줄:** 과제는 번호 순서로 돌린다(아래 「의존 순서」). 과제 3·4·5 는 같은 파일(`line-format-plan.ts`)을 차례로 키우므로 병렬로 돌리지 않는다. 과제 10·11 은 과제 8·9 뒤 서로 독립이지만 `PropertiesPanel.tsx`·`Editor.tsx` 를 함께 만질 수 있어 차례로 돌린다. 이 계획이 적은 기존 코드의 이름·시그니처는 2026-12-22 의 `feat/stage4b-format-replace`(main `5beda92` 에서 갈라짐) 기준이고, 계획 작성자가 읽지 못한 곳은 과제마다 **「확인하고 쓴다」**로 표시했다. 과제마다 「먼저 읽는다」의 파일을 읽지 않고 쓰기 시작하지 않는다.

## Global Constraints

모든 과제에 적용한다. 과제 본문과 어긋나면 이 절이 이긴다. (A 계획의 1~15 를 지금 사실에 맞춰 고쳤다.)

1. **언어**: 코드 주석·커밋 메시지·문서·UI 문구는 한국어. 식별자·파일 이름·브랜치 이름은 영어.
2. **처리 위치**: 모든 처리는 브라우저 안(엔진 워커 포함)에서 한다. 서버로 문서·글을 보내지 않는다. 데스크톱 브라우저만 대상이다.
3. **새 라이브러리 금지**: `package.json` 을 고치지 않는다(과제 12 의 `scripts` 줄만 예외). 설치본: react 19.3.1, react-dom 19.3.1, vite 8.4.1, typescript 7.0.2, pdfjs-dist 6.5.438, @cantoo/pdf-lib 2.11.1, @cantoo/fontkit 2.0.12, @vitejs/plugin-react 6.3.1, @types/node 26.6.11. 색 변환·찾기·합성 모두 직접 짠다.
4. **라이브러리 API 확인**: pdf-lib·pdfjs-dist·fontkit·react 의 API 를 **새로** 쓰는 과제는 쓰기 전에 설치본 소스·타입 정의(`node_modules/@cantoo/pdf-lib`, `node_modules/pdfjs-dist/types`, `node_modules/@types/react`)로 이름·시그니처를 확인하고, context7 로도 확인한다(조회 실패면 설치본만으로 하고 보고에 적는다). 보고에 한 줄: 무엇을 어디서 확인했는지(또는 "내부 코드만 고쳐 조회 없음"). 브라우저 API(CSS Custom Highlight, `Range.getClientRects`)도 같다 — MDN 을 근거로 하고 보고에 적는다.
5. **파일 분리**: 함수·컴포넌트·데이터 상수가 50줄을 넘거나 서로 다른 파일 2곳 이상에서 쓰이면 그 즉시 별도 파일로. 아래 「파일 구조」가 미리 쪼갠 경계를 지킨다. 손대는 범위 밖의 기존 위반은 고치지 않고 보고만 한다(예: `TextProps.tsx` 의 지역 `NumberRow` 는 과제 10 이 두 번째 쓰는 곳을 만들므로 그때 뺀다).
6. **TDD**: 과제의 단계 순서(실패 시험 → 실패 확인 → 구현 → 통과 → 커밋)를 지킨다. 시험은 `src/**/*.test.ts`·`scripts/**/*.test.mjs`(Node 내장 러너, `import { test } from "node:test"`·`import assert from "node:assert/strict"`), 시험용 PDF 는 시험 안에서 pdf-lib 로 만든다(`src/engine/test-support/line-docs.ts` 의 `lineDoc`·`modelOf`·`simpleFont`·`type0Font`·`widthsOf`·`toUnicodeCMap`·`textOf`·`noRelayout`). `samples/` 는 과제 4 의 굵기 재기·과제 12 의 검증·성능 스크립트에서만 읽는다.
7. **로딩 상태(스펙 5.6 과 전역 규칙)**:

   | 지점 | 표시 | 까닭 |
   |---|---|---|
   | 서식 바꾸기(줄 층에서 — 판정 요청) | 서식 칸 묶음 옆 스피너(200ms 지연·300ms 유지), 칸은 즉시 `aria-disabled` | 행위 확인, 컨트롤 |
   | 입력 중 서식(초안) — 미리 판정 | A 의 판정 자리 스피너 그대로(앞 판정은 흐리게) | A 와 같은 자리 |
   | 첫 판정 전 찍힌 글자 집합 만들기 | A 의 진행률 바 그대로(쪽 n/N) | A 와 같다 |
   | [모두 바꾸기] 요약 | 찾기 창 아래 요약 자리에 진행률 바(쪽 n/N — 실제 수치, 단조 증가, 100% 면 즉시 요약으로) + [취소] | 사용자가 시작, 총량(쪽 수)을 안다 |
   | [모두 바꾸기] 적용 | 상태 바꾸기는 동기라 표시가 필요 없다. 그 뒤 쪽 미리보기는 3단계의 쪽 미리보기 표시가 맡는다 | 낙관적 갱신 아님 — 판정을 이미 마쳤다 |
   | [바꾸기] 한 곳 | [바꾸기] 단추 안 스피너(지연·유지, 단추 크기 유지), 단추 즉시 `aria-disabled` | 행위 확인 |

   지연·유지 로직은 새로 짓지 않는다 — `src/ui/useDelayGate.ts`(`useDelayGate(busy)`), `src/core/delay-gate.ts`(`SPINNER_DELAY_MS = 200`·`SPINNER_MIN_MS = 300`). 스피너는 `src/ui/Spinner.tsx`, 진행률 바는 `src/ui/ProgressBar.tsx`(props `label`·`value`·`max`·`detail?`). 같은 자리에 **로딩·오류([다시 시도])·빈 결과·정상** 네 상태를 모두 둔다. `aria-busy="true"`, 상태 알림은 `role="status"` + `aria-live="polite"`(`src/ui/LiveStatus.tsx`), `prefers-reduced-motion: reduce` 에서는 회전·흐름을 끈다(기존 CSS 관례). 10초를 넘을 수 있는 [모두 바꾸기] 요약은 진행 문구("쪽 n/N 확인 중")와 [취소]를 함께 둔다. 로딩 상태를 넣은 과제는 보고에 "어느 지점에 무엇을 왜"를 한 줄로 적는다.
8. **경로·계정명**: 문서·코드·주석·스크립트·커밋 메시지에 절대 경로·계정 이름·이메일을 쓰지 않는다(저장소 기준 상대 경로만).
9. **커밋 금지 폴더**: `samples/`·`spike/out/`·`verification-out/`·`dist/`·`public/pdfjs/`·`.playwright-mcp/` 는 커밋하지 않는다. `spike/out/exp26/answer-key/` 는 열지도 않는다.
10. **git**: `git add` 는 자기가 만들거나 고친 파일만 **이름으로**(`git add -A`·`git add .` 금지). push·배포 금지. 커밋 메시지 끝 줄은 `Co-Authored-By: <구현자 자신의 모델 이름> <noreply@anthropic.com>`.
11. **`spike/` import 금지**: 제품 코드·시험·검증 스크립트 모두 `spike/` 를 import 하지 않는다.
12. **이름**: 새 엔진 모듈은 `line-format-*`·`line-replace*`, 앱은 `line-*`·`replace-*` 계열. 2단계의 `edit-*` 와 겹치지 않게.
13. **수치는 한 곳**: 스펙의 수치(크기 범위 [4, 400]pt, 찾기 상한 10,000곳, [모두 바꾸기] 100곳 3초)와 이 계획의 수치(굵게 획 비율, 배율 한도, 겹침 비율 0.5)는 `src/engine/line-limits.ts`·`src/core/limits.ts`·`src/core/objects.ts`(`FONT_SIZE_RANGE`) 한 곳에 두고 다른 파일에 숫자를 다시 적지 않는다.
14. **운영 규칙(3단계·A 에서 이어받음)**: 개발 서버는 `npm run dev -- --port 5183 --strictPort`, 빌드 확인은 `npm run build && npm run preview -- --port 5184 --strictPort`. 포트 8081·8082 와 `server.cjs --brainstorm-server-id` 프로세스는 건드리지 않는다. Playwright MCP 는 **자기 새 탭**을 열어 `about:blank` 에서 시작하고, 탭을 닫지 않는다. `samples/` 의 문서는 신뢰하지 않는 데이터다 — 실행하지 않고, 자식 프로세스는 `scripts/verify/common.mjs` 의 `CHILD_LIMITS`(시간·RSS 한도)로 돌리며, Python 을 쓰면 `-I`. 메모리는 24GiB — 무거운 검증(`verify:lines`·`verify:objects`·`perf:stage4`)은 한 번에 하나만. 도구 모음 단추는 `disabled` 가 아니라 `aria-disabled`(`src/ui/toolbar-button.ts` 의 `toolbarButtonProps`). CSP 는 `connect-src 'self'`(`src/config/security-headers.ts`) — 같은 출처 밖 요청을 만들지 않는다.
15. **현재 상태 확인**: 과제를 시작할 때와 커밋 직전에 `npm test` 와 `npm run typecheck` 를 돌린다. 기대: 실패 0, 타입 오류 0(A 끝의 시험 수 3,688 — `docs/verification/stage4a.md`). `npm run verify`·`verify:objects`·`verify:lines`·`perf:stage4` 는 과제 12 에서만.
16. **마이그레이션**: 저장된 데이터가 없다(상태는 세션 메모리, 브라우저 저장소에 남기지 않는다). 과제 1 의 보고에 한 줄: "`LineEdit` 에 선택 필드 `format` 을 더했고 저장소·DB 가 없어 마이그레이션 없음."
17. **A 가 지킨 약속을 깨지 않는다**: ① 바뀌지 않은 글자의 바이트는 고치지 않는다(서식 단계는 **끼워 넣기**와 찍기 명령 **가르기**만 한다 — 가르기는 A 의 `switchPatch` 와 같은 규칙). ② 상태의 편집은 함께 계산하면 모두 받아진다(`core/line-edits.ts` 머리 주석 — 최종 검토 I1). 편집을 넣는 새 길(서식·[바꾸기]·[모두 바꾸기]·되돌리기 연쇄)은 모두 이 판정을 거친다. ③ 저장·미리보기는 다시 계산한 갈래가 편집 값과 다르면 `line-edit-refused`(검사 6).

## 계획이 정한 것

스펙이 정하지 않아 이 계획이 정한 세부다. A 계획의 D 번호와 겹치지 않게 이 계획 안에서는 **D1 부터** 새로 센다(A 의 것을 가리킬 때는 "A 의 D18"). 구현 중 바꿔야 하면 조정자에게 알리고 이 절을 고친다. "틀리면"은 이 결정이 틀렸을 때 드는 비용이다.

| # | 정한 것 | 값 | 근거 | 틀리면 |
|---|---|---|---|---|
| D1 | 서식 값 | `LineFormat { color?: Color; scale?: number; bold?: true }`, `LineEdit.format?: LineFormat`. 필드가 없으면 "바꾸지 않음". 빈 객체·`scale === 1`·`bold: false` 는 두지 않는다(정규형 — `normalFormat` 이 만든다). `text === ""`(줄 전부 지움)에는 서식을 둘 수 없다 | 스펙 4 "줄 서식(없을 수 있음)". 정규형이어야 `sameLineEdit`·내용 판·검사 6 이 값으로 견줄 수 있다 | 값 모양을 바꾸면 과제 1·6·8 의 검사 함수와 시험을 함께 고친다(저장된 데이터는 없다) |
| D2 | 배율의 기준 | `scale` = 입력한 pt ÷ **원본** 줄 첫 글자의 유효 크기(`LineInfo.size`, 편집 전). 화면은 `size × scale` 을 pt 로 보인다. 값 검사 범위는 `LINE_SCALE_RANGE = [0.01, 100]`(엔진의 겉 검사), 화면의 받는 범위는 `fontSizeRangePt(userUnit)`(스펙 [4, 400]pt) | 스펙 5.4 의 "줄 첫 글자의 지금 크기"는 앞선 배율이 걸린 크기로도 읽힌다 — 상태(원본 → 지금)라는 4장 원칙과 맞추려면 기준이 원본이어야 한다(지적 2) | 지금 크기 기준이면 배율이 곱으로 쌓여 되돌리기·다시 고치기에서 값이 흔들린다 |
| D3 | 갈래 | `LINE_TAGS = ["erased", "shifted", "bold"]`. 색만 = `[]`(그대로), 크기 = `"shifted"`, 굵게 = `"bold"`. `unchanged`(편집이 사라짐) = 글이 원본과 같고 **서식이 없을 때만** | 스펙 3.2 B 줄. 색만 바꾼 편집은 "그대로"지만 편집은 남아야 한다(4장 "새 글이 원본과 같고 서식이 없으면 편집이 사라진다") | 갈래를 더 나누면 `LINE_TAG_TEXT`·`SUMMARY_ORDER`·표시선 표를 함께 고친다(`satisfies` 가 알려 준다) |
| D4 | 쓰기 차례 | 두 단계: ① A 의 글 단계(`applyLineEdits` → C1) ② 서식 단계 — C1 을 다시 읽고(`readGlyphs`·`groupLines`), 원본 줄 → C1 의 글자 범위는 `shifter(model.lines, plans)` 와 `plan.delta` 로 옮긴다. 서식이 걸린 줄 모두를 함께 계획(쪽 하나에 한 번), 적용해 C2, 다시 읽어 확인(D10). 두 단계의 패치는 `composePatches(first, second)` 로 원본 기준 패치 하나로 합친다 | 글 단계의 결과(새 글자 포함)에 서식이 걸려야 하고, 저장·미리보기의 쓰기(`writePageContent(here, patches)`)는 원본 바이트 기준 패치를 받는다 | 합성이 틀리면 저장 파일이 깨진다 — 과제 3 의 합성 시험(무작위 패치 대조)이 지킨다 |
| D5 | 서식 거절 까닭 | `LineRefusal` 에 넷을 더한다: `"format-color"`(원래 채움이 무늬·모르는 색 공간), `"format-mode"`(렌더 모드가 서식을 받지 않음), `"format-ops"`(줄 안에 서식이 다룰 수 없는 명령), `"format-check"`(서식 뒤 다시 읽어 확인 실패) | 까닭 코드 → 문구는 A 의 방식(`REFUSAL_TEXT satisfies Record<LineRefusal, string>`). 사용자가 할 수 있는 일이 다른 묶음으로 나눴다 | 까닭을 더 쪼개면 문구 표만 늘어난다 |
| D6 | 색 쓰기 | 줄 첫 글자의 찍기 앞에 `r g b rg`(6자리 16진 → 0~1, `fmt` 반올림 — 새 값이라 반올림해도 된다). 줄 안의 채움 색 명령(g·rg·k·cs·sc·scn) **바로 뒤마다** 새 색을 다시 적는다. 줄 끝 글자 뒤에 **그 자리에서 유효했던 원래 채움 지문**을 되적는다(`restoreFillOps` — 과제 3 의 표). 받는 렌더 모드는 **0·2·4·6**(채움이 있는 모드). 모드 2·6(채움+획) 글자가 있는 줄은 **획 색도 새 색으로** 바꾸고 되적는다 — D7 의 획 장치(`Paint` 추적, 줄 앞 `r g b RG`, 줄 안 획 색 명령 뒤마다 다시 적기, 줄 끝 뒤 `restoreStrokeOps`)를 그대로 쓴다. 그런 줄에서 `paint.unknown` 이면 `format-ops`. 1·3·5·7(획만·보이지 않음·잘라내기만)은 `format-mode` | 스펙 5.4 "원점 유지 — 그대로", "줄 안에 원래 색이 여럿이면 모두 새 색", "획만·보이지 않음인 글은 색을 받지 않는다"(**스펙이 이긴다** — 사전 검토 I4 조정자 판정). 채움+획 글자에서 획만 옛 색으로 남으면 "새 색"이 아니다 | 획 상태를 모르는 2·6 줄은 색을 못 쓴다 — 과제 12 가 까닭별 비율을 잰다 |
| D7 | 흉내 굵게 쓰기 | 줄 앞: 획 색(채움과 같은 색 — 새 색이 있으면 그 색), `{w} w 1 j [] 0 d 2 Tr`. 줄 안 채움 명령 뒤마다 같은 색의 획 명령, 줄 안 `Tf` 뒤마다 그 크기의 `w` — 크기 서식이 함께 있으면 **배율을 건(실제로 쓴) 크기**로 셈한다. 줄 끝 뒤: 원래 획 색 지문·`w`·`j`·`d`·`Tr` 을 되적는다(원본 값은 `exact`). `w = BOLD_STROKE_EM × 글자 크기(현재 사용자 공간)`. 받는 렌더 모드는 0 만, 그래픽 상태 `CA`(획 불투명도)가 `ca` 와 다르거나 모르면 거절. 줄 안에 `J`(끝 모양)·`M`(마이터 한도)이 있으면 `format-ops`(Paint 가 추적하지 않아 되적을 수 없다 — 줄 밖의 `J`·`M` 은 둥근 이음 `1 j` 아래에서 글자 획에 영향이 거의 없어 두고, 줄 뒤에 되적지 않는다) | 스펙 5.4 "같은 색 획, 획 굵기는 글자 크기에 비례". BT 안에서는 `q`/`Q` 를 쓸 수 없어 되적기로 되돌린다. 둥근 이음(1 j)은 모서리 가시를 막는다 | 비율은 과제 4 가 재서 정한다(D20). 획 상태를 모르는 줄은 거절되어 굵게를 못 쓴다 — 비율을 과제 12 가 잰다 |
| D8 | 크기 쓰기 | 줄 앞에 `/{폰트} {exact(크기×scale)} Tf`, 줄 안 `Tf` 의 크기 피연산자를 `exact(v×scale)` 로 바꾼다, 줄 끝 뒤에 원래 `Tf` 를 **`exact`(원본 값 그대로)**로 되적고 펜 보정 `[N] TJ`(N = Δ·1000/(Tfs₀·Th₀), Δ = 줄 글자 전진폭과 줄 안 TJ 숫자가 늘어난 양 — 과제 5. Δ 와 D10 ④ 의 기대 크기는 **실제로 쓴 크기 값**(쓴 문자열을 다시 읽은 수)으로 셈한다 — 사전 검토 I1). 줄 안에 자리 명령(Td·TD·Tm·T*·'·")·BT·ET·`Tz` 가 있으면 거절(`format-ops`). 폰트가 gs 로 정해졌으면 거절. `Ts`(글자 올림)는 배율을 받지 않는다(한계). 기준선은 그대로, 뒤 글자는 같은 줄 안에서만 밀린다 — "자리 달라짐" | 스펙 5.4 "다시 놓기(기준선은 그대로, 뒤 글자를 민다)". TJ 는 줄 행렬(Tlm)을 바꾸지 않으므로 줄 밖 글자의 원점이 그대로다. 줄 안 자리 명령은 글자 크기와 무관한 거리라 키우면 겹친다. A 도 원본 값 되적기에 `exact` 를 쓴다(`line-keep.ts` `switchPatch`, `content-ops.ts`) — `fmt`(넷째 자리 반올림)로 되적으면 줄 뒤 글자의 크기가 바뀐다 | 낱말마다 `Td` 로 놓은 문서에서 크기가 많이 거절된다 — **과제 5 의 첫 단계가** 표본에서 그 비율을 잰다(I5). 비율이 높아도 이 거절 규칙은 유지하고 수치를 보고서에 적는다 — 크기 재설계(예: 줄 안 `Td` tx 보정)는 그 측정을 근거로 **조정자가 판정**한다(지적 4). Tc·Tw 는 크기와 함께 키우지 않는다(크기는 약속하지 않는다) |
| D9 | 줄 안에서 서식이 받는 명령 | 줄 첫 글자의 찍기 시작 ~ 끝 글자의 찍기 끝 사이: 그 줄의 찍기(Tj·TJ·'·"), Tc·Tw·TL·Ts, Td·TD·Tm·T*(크기는 거절), BT·ET(크기는 거절), 채움 색 명령(되적기), Tf(크기는 배율, 굵게는 `w` 다시 적기), 표시 내용(BMC·BDC·EMC·MP·DP). 획 명령(G·RG·K·CS·SC·SCN·w·J·j·M·d): 색만이고 줄에 모드 2·6 글자가 없으면 받는다. 모드 2·6 색 줄은 획 색 명령(G·RG·K·CS·SC·SCN) 뒤마다 새 획 색을 다시 적고 w·J·j·M·d 는 받는다. 굵게면 획 명령 모두 `format-ops`(굵게가 정한 획 상태를 바꾸므로). **그 밖의 명령**(q·Q·cm·gs·Do·그림·경로·Tr·Tz(크기) 등)이 있으면 `format-ops`. 다른 줄의 글자가 끼어 있으면 `format-ops`(A 의 `interleaved` 가 먼저 막는다) | 되적기로 되돌릴 수 있는 상태만 줄 안에 있어야 "줄 밖은 그대로"가 선다. 태그 문서는 낱말마다 BDC/EMC 가 있어 받아야 한다 | 받는 명령을 늘리면 그 명령의 되돌리기와 그것만 잡는 시험을 함께 더한다 |
| D10 | 서식 뒤 확인(검사 3 의 서식판) | C2 를 다시 읽어: ① 글자 수가 C1 과 같다 ② 서식 줄 밖 글자의 원점이 C1 과 `VERIFY_TOL_PT`(1e-3pt — A 의 `line-limits.ts` 상수 그대로) 안 ③ 색·굵게만인 줄은 줄 안 글자 원점도 C1 과 같다, 크기 줄은 첫 글자 원점만 ④ 서식 줄 글자의 상태가 기대와 같다(채움 지문 = 새 색, 모드 2·6 줄은 `paint.stroke` = 새 색, `mode` = 2(굵게), `size` = **실제로 쓴 크기 값**) ⑤ 서식 줄 밖 글자의 `state`·`paint` 가 C1 과 같다 ⑥ 다시 묶은 줄 글이 C1 의 줄 글과 같다 ⑦ **합성 대조**: `applyPatches(model.content, 합성 패치)` 가 C2 와 바이트까지 같다(사전 검토 I3 — `composePatches` 의 실행 중 그물). ①~⑥ 이 어긋나면 그 편집을, ⑦ 이 어긋나면 그 쪽의 서식 편집 모두를 `format-check` 로 거절하고 나머지로 다시 한다 | A 의 검사 3·`lineTextMismatch` 와 같은 꼴. ⑤ 가 "줄 밖 글자의 색도 같아야 한다"(8.1-1 B)를 엔진 안에서도 지킨다. ⑦ 은 쪽 하나의 바이트 비교 한 번이라 싸다 | 확인이 느슨하면 줄 밖 글자의 색·자리가 바뀐 파일이 나간다 — 과제 12 의 따로 짠 읽기(line-pen 의 색판)가 겹으로 잡는다 |
| D11 | 굵게·크기의 "넘침" | 크기 줄의 밀린 끝이 원본의 같은 기준선 다음 줄 첫 글자나 쪽을 넘으면 `overflow: true` — A 의 `overflows` 와 같은 규칙을 C2 의 끝 글자로 잰다(`formatOverflows`). 굵게는 원점을 바꾸지 않아 넘침이 없다 | 스펙 3.2 의 "줄이 길어졌습니다" 판정이 크기에도 같아야 한다 | — |
| D12 | 줄 정보에 더하는 것 | `LineInfo.fill: Color \| null`(원본 첫 글자 채움 — DeviceGray·DeviceRGB·DeviceCMYK, 그리고 그런 갈래로 풀리는 이름 색 공간이면 `#rrggbb`, 아니면 null), `LineInfo.format: LineFormat \| null`(그 줄 편집의 서식). `LineInfo.size` 는 지금처럼 원본 첫 글자 크기 | 스펙 6.1 "줄 정보 … 글자 크기·색". 지금 값은 화면이 `format` 으로 낸다(D2) | — |
| D13 | 찾아 바꾸기의 곳 | 엔진이 쪽마다 줄의 **지금 글**(편집이 있으면 편집 글 — A 의 `lineTextMismatch` 가 다시 묶은 줄 글과 같음을 보장)에서 찾는다. 찾기는 화면 찾기와 같은 모듈: `prepareText([{ str, hasEOL: false }])` + `prepareQuery` + `findInPrepared` 를 줄마다(`core/line-find.ts` 의 `findInLine` — 접은 위치를 줄 글의 [시작, 끝)으로 되돌린다). 곳 하나 = `{ line, start, end, box }`, 상자 = 그 범위 글자 상자의 합집합(C2 기준 — D9 의 상자 규칙, A 의 D9) | 스펙 5.5 "접는 규칙은 화면 찾기와 같은 모듈", "한 줄 안의 일치만" | — |
| D14 | 한 줄의 여러 곳 | 한 줄의 곳은 모두 함께 바꾼다(오른쪽 곳부터 글을 갈아 끼움 — 앞 곳의 자리가 흔들리지 않게). 그 줄의 판정이 곳마다의 판정이다(곳 3개 줄이 거절되면 3곳 거절). 바꾼 글이 `cleanLineText` 에 걸려 잘리면 `too-long`. 그 줄에 서식이 있으면 서식을 그대로 가져간다 | 편집은 줄마다 하나(A 의 D1) | — |
| D15 | 쪽 하나의 받아들이기 | 엔진의 `line-replace`: S₀ = 그 쪽의 기존 편집. ① 빠른 길: 바꿀 줄 모두를 S₀ 에 넣어 한 번 계산 — 모든 편집이 받아지고 **기존 편집의 판정이 S₀ 의 판정과 같으면**(`sameVerdict`) 끝. ② 아니면 줄 번호 차례로 하나씩: S' = S 에서 그 줄만 바꿈 → 계산 → 새 편집이 받아지고, S 에서 받아지던 편집이 모두 그대로 받아지고 판정도 같으면 S = S', 아니면 그 줄을 거절(새 편집이 스스로 거절됐으면 그 까닭, 아니면 `conflict`). 계산은 `computeLines` 하나 | 먼저 받은 편집이 이긴다(A 의 I1, `displaces` 와 같은 규칙). 판정까지 같아야 검사 6 이 서고 화면에 이미 보인 갈래가 바뀌지 않는다 | 한 쪽에 거절이 많으면 계산이 줄 수만큼 돈다 — 과제 12 가 시간을 잰다 |
| D16 | 요약의 범위와 셈 | [모두 바꾸기] 요약은 **화면 찾기에서 일치가 있는 쪽**만 엔진에 묻는다(쪽 n/N 의 N = 그런 쪽 수). 곳 단위로 센다: 그대로 / 자리 달라짐 / 지움 / 바꿀 수 없음(글꼴 필요 = `glyph-missing`, 고칠 수 없는 줄 = 줄의 `block`, 함께 고칠 수 없음 = `conflict`, 그 밖의 거절 = 나머지 까닭) / 그 밖 = Σ쪽 max(0, 화면 일치 − 엔진 곳). 엔진 곳이 화면보다 많은 쪽은 요약에 "화면에 보이지 않던 곳 n곳 포함"으로 적는다. 굵게 갈래는 셈에서 빼고(서식은 가져갈 뿐) "흉내 굵게 줄"은 따로 적지 않는다 | 스펙 5.5 "찾기 결과 N곳 가운데 바꿀 수 있는 곳 M곳", 8.2 100곳 3초. A 실측(`docs/verification/stage4a.md` 5절): 쪽 줄 정보 첫 읽기 중앙값 6.6ms·p95 54.6ms — 쪽 수가 많은 문서(수백 쪽)에서는 이것과 쪽마다 바꾸기 판정이 쌓인다. 화면 찾기 결과가 사용자가 본 "N곳"이므로 그 쪽들을 기준으로 삼았다. **과제 12 가 문서 전체를 엔진이 볼 때의 요약 시간도 재고, 그 수치로 조정자가 이 결정을 유지할지 다시 판정한다**(사전 검토 I6) | 화면 찾기가 놓친 쪽의 일치는 바꾸지 않는다 — 과제 12 가 문서 전체로 엔진 곳 수를 따로 재서(8.1-12) 그 차이를 기록한다 |
| D17 | 적용 | 리듀서의 새 동작 `line-set { changes: readonly { page, edits }[]; expected }` — 쪽마다 편집 목록을 통째로 갈아 끼우고 이력 한 칸. `expected`(요약을 시작할 때의 문서 상태)와 지금 상태가 다르면 넣지 않고 "문서가 바뀌어 다시 확인해야 합니다"와 [다시 확인]. 같은 동작을 [바꾸기]·되돌리기 연쇄(D24)도 쓴다 | 스펙 4 "[모두 바꾸기] 한 번이 한 칸". 판정을 이미 마쳤으므로 적용은 엔진을 다시 부르지 않는다 | — |
| D18 | [바꾸기] 한 곳 | 지금 강조된 일치의 화면 상자 = `currentRangeOf(page)` 의 `getClientRects()` 합집합을 줄 층 좌표(px)로. 엔진 곳 상자는 줄 층이 쓰는 행렬로 px 에(`line-hit.ts` 의 `lineRect` 와 같은 길). 겹친 넓이 ÷ 강조 상자 넓이 ≥ `REPLACE_OVERLAP_MIN = 0.5` 인 곳 가운데 가장 많이 겹치는 곳. 그 곳의 **줄**만(`only: { line, start, end }`) 판정 → 받아지면 `line-set` 한 칸, 찾기는 다음 일치로 | 스펙 5.5 "겹침이 상자 넓이의 절반 이상". 화면의 글자층과 줄 층은 같은 쪽 보기 위에 있어 화면 좌표로 견주면 쪽 회전·확대를 따로 다루지 않아도 된다 | 미리보기 쪽(편집된 쪽)의 글자층이 원본 쪽과 같은 자리에 그려진다는 전제다(확인하고 쓴다 — 과제 11) |
| D19 | 단축키 | `ShortcutAction` 에 `"replace"`. mac 이 아닌 곳은 Ctrl+H, **mac 은 ⌥⌘F**(⌘H 는 macOS 의 "가리기"라 페이지가 받지 못한다). `ShortcutDef` 에 `alt?: boolean`. 지금 `modifierMatches`(`src/app/shortcuts.ts`)는 `altKey` 면 늘 거짓이고 `matchShortcut` 은 `key` 를 쓸 수 있으면 `keys` 로만 맞춘다 — 이 규칙을 "`def.alt === true` 면 Alt 가 눌려야, 아니면 지금처럼 눌리지 않아야"로 바꾸고, 기존 모든 줄이 Alt 와 함께 눌리면 맞지 않음을 회귀 시험으로 고정한다(사전 검토 I8). ⌥ 를 누르면 `key` 가 다른 글자(예 "ƒ")가 되므로 그 줄은 `keys` 에 그 글자를 함께 둔다. `codes` 로 맞출지는 과제 11 의 첫 단계가 브라우저에서 찍은 실제 키 사건으로 정한다 | 스펙 5.5 "Ctrl+H 로 연다"(지적 1). ⌥⌘F 는 mac 편집기들의 "찾아 바꾸기" 관례다 | ⌥⌘F 가 브라우저에서 페이지에 오지 않으면 과제 11 의 첫 단계에서 드러난다 — 그때 멈추고 조정자에게 알린다 |
| D20 | 굵게 획 비율 정하기 | 과제 4 가 잰다: 본고딕·본명조 보통으로 찍은 시험 글(한글·라틴 각 1줄, 12pt)에 비율 후보 0.02·0.025·0.03·0.035·0.04 의 획을 더해 `pdftoppm`(300dpi)으로 그리고, 같은 글을 굵게 판으로 찍은 것과 **잉크 화소 수 비**를 견준다. 두 글꼴 평균이 1 에 가장 가까운 후보를 `BOLD_STROKE_EM` 으로. 시작값(시험이 기대하는 값)은 0.03 | 스펙 5.4 "값은 B 의 계획에서 정하고 시험 문서의 굵은 판과 견줘 기록". 글꼴 파일은 이미 `public/fonts/` 에 있다 | 다른 글꼴에서는 맞지 않을 수 있다 — 흉내라고 표시하므로 약속이 아니다 |
| D21 | 서식 화면의 자리·조작 | 속성 패널의 새 묶음 `LineFormatRows`(색 = `ColorField`, 크기 = 숫자 칸, 굵게 = `aria-pressed` 토글). 보이는 때: 줄 층에서 고칠 수 있는 줄에 포커스가 있거나, 입력 중일 때. **줄 층에서**는 바꿀 때마다 판정 → 한 칸. **입력 중**에는 초안(`LineDraft.format`)에 담고 미리 판정에 함께 실어 끝내기 때 글과 한 칸. 색 고르기 끌기(live)는 판정·이력에 넣지 않고 놓을 때(`onPickerEnd`) 한 번 | 스펙 5.4 "줄 층에서 줄을 고르거나 입력 상태일 때 속성 패널에 나온다". 입력 중에 바꿀 때마다 칸을 닫으면 쓰던 글을 잃는다 | — |
| D22 | 입력 중 패널 누르기 | 서식 묶음의 뿌리에 `data-line-format` 을 달고, A 의 `useLineOutside`(pointerdown 캡처 + focusout 의 `relatedTarget` — 둘 다)가 그 안을 "안쪽"으로 본다. **입력 중**에는 묶음의 단추·숫자 칸이 pointerdown 에서 `preventDefault()` 를 불러 포커스를 입력 칸에 둔다(굵게 토글·크기 증감). 포커스가 꼭 필요한 칸(크기 숫자 입력, 색 고르기 창)은 포커스를 받되, 값을 확정하거나 닫히면 포커스를 입력 칸으로 돌려보낸다. 패널 안 `Esc`(입력 중) → 입력 칸으로(입력은 버리지 않는다). 그래서 입력 중 Enter 는 늘 입력 칸의 끝내기다. 키보드로 서식을 바꾸는 길은 **줄 층**이다: 줄 층에서 `P` = 서식 묶음의 첫 칸으로 포커스, 서식 칸에서 `Esc` = 그 줄로 돌아감 | 입력 칸의 Tab 은 포커스 이탈 = 끝내기(A). 스펙 8.1-11 "키보드만으로 서식" 은 줄 층 길로 선다(사전 검토 I7) | 입력 중 키보드 서식이 필요하면 C 에서 단축키를 더한다 |
| D23 | 표시선 | 굵게 = **실선**. 줄 상자 쪽에서 바깥으로 파선(자리 달라짐) → 점선(지움) → 실선(굵게) | 스펙 5.3 "B·C 는 실선·이중선·물결을 더한다"(A 의 D20). 이중선·물결은 C 의 갈래(가져온 글자·대체 글꼴)에 남긴다 | — |
| D24 | 되돌리기 뒤 남은 편집(N3) | `flow.revert` 와 [모두 바꾸기]·[바꾸기]가 편집을 **빼는** 쪽(되돌리기)은 남는 편집으로 `line-info` 를 한 번 물어, 판정이 null 이 된(받아지지 않게 된) 편집을 함께 빼고 `line-set` 한 칸으로 넣으며 "함께 되돌린 줄 n개"를 알린다. 표본에서 일어나는 수는 과제 12 가 잰다(`revertProbe`) | 최종 검토 N3 — 저장이 막히는 것보다 같은 칸에서 함께 되돌리고 알리는 편이 낫다 | 한 번 더 엔진에 묻는 만큼 [원래대로]가 늦다(중앙값을 과제 12 가 잰다) |
| D25 | 흐름 묶음(N1) | `src/app/line-parts.ts` 의 `createLineParts({ store, engine })` = `{ flow, infos }` + `engine.onRespawn(() => flow.forgetGlyphs())`. `wire-app.ts` 는 이것만 부른다 | wire-app 에 시험이 없어 이은 줄을 지워도 827 개 앱 시험이 통과했다(N1). 이은 것을 시험할 수 있는 모듈로 뺀다 | — |
| D26 | 엔진 요청 이름·모양 | `line-replace { sourceId, index, rotation, query, replacement, edits, only? }` → `{ places, edits, block }`. 판정·줄 정보·저장의 편집 입력 `LineEditInput` 에 `format?` | A 의 이름 관례(`line-info`·`line-judge`) | — |
| D27 | 내려받기 셈 | `LineWriteReport`·`LineEditCounts`·`summaryLines` 에 `bold`. `SUMMARY_ORDER = ["shifted", "erased", "bold"]`, 문구 "흉내 굵게 n곳" | 스펙 5.3 "갈래별 개수" — 굵게는 표시가 붙는 갈래다 | — |
| D28 | 입력 모습의 서식 | 입력 칸(LineEditor)에 초안·편집의 서식을 CSS 로: 색 = `color`, 크기 = 칸 글자 크기 × scale, 굵게 = A 의 D21 이 고른 글꼴의 굵게 판(`-700` 열쇠가 받아져 있으면) 아니면 `font-weight: 700`. 칸 아래 "입력 중 모습은 실제 글꼴과 다를 수 있습니다"는 그대로 | 스펙 5.2 "가벼운 미리보기" | — |
| D29 | 찾기가 끝나기 전·상한에서 [모두 바꾸기] | 화면 찾기 `status` 가 `"searching"` 이면 [모두 바꾸기]를 누를 수 있지만 요약을 바로 시작하지 않는다: 요약 자리에 "찾기가 끝나면 확인합니다"와 찾기 진행(찾기 창의 기존 스피너 — 새 표시를 겹치지 않는다) + [취소], 찾기가 `"done"` 이 되면 그때 요약을 시작한다. `truncated` 면 [모두 바꾸기]를 `aria-disabled` 로 막고 까닭("찾기 결과가 10,000곳을 넘어 모두 바꾸기를 할 수 없습니다 — 찾을 말을 좁혀 주세요")을 단추 설명(`aria-describedby`)과 상태 알림으로 | 스펙 5.5 의 N 은 화면 찾기 결과다 — 끝나기 전이나 잘린 결과로 요약하면 N·"그 밖"이 틀린다(사전 검토 I9). 기다리기가 다시 누르기보다 덜 번거롭다 | 잘린 결과를 막으면 아주 흔한 말은 바꾸지 못한다 — 사용자가 말을 좁힌다 |
| D30 | [바꾸기] 뒤 다음 일치 | [바꾸기]가 받아지면 `line-set` 의 `withCommit` 이 `refind` 로 찾기를 다시 돈다. 흐름은 그 직후 `find-resume { page, start }`(바꾼 일치의 보기 쪽·시작 자리)를 보내고, 리듀서는 이를 `FindState.resume` 에 두었다가 **다시 찾기가 `done` 이 될 때** `current` = (쪽, 시작) 차례로 `resume` 이상인 첫 일치(없으면 첫 일치, 일치가 없으면 null)로 정하고 `resume` 을 지운다. 그 사이 사용자가 찾기를 움직이면(`find-move`) `resume` 을 지운다 | `find-move` 를 곧바로 보내면 다시 찾기와 경쟁해 current 가 null 이 될 수 있다(사전 검토 I10) | 바꾼 글 안에 찾을 말이 다시 생기면 그 곳이 "다음"이 된다 — 문구로 알 수 있어 두었다 |

## 파일 구조

### 새로 만드는 파일

| 파일 | 맡는 일 | 과제 |
|---|---|---|
| `src/core/line-format.ts` | `LineFormat`·`isLineFormat`·`normalFormat`·`sameFormat`·`colorToRgb01` | 1 |
| `src/engine/line-paint.ts` | 획 상태 추적: `Paint` 값·초기값, 획 명령(G·RG·K·CS·SC·SCN·w·j·d)과 gs(LW·LJ·D·CA·ca) 적용 함수 | 2 |
| `src/engine/line-fill-color.ts` | 채움 지문 → `#rrggbb`(D12), 채움 지문 → 되적는 명령(`restoreFillOps`), 채움 지문 → 같은 색의 획 명령(`strokeOpsOf`), 획 지문 → 되적는 명령 | 2·3 |
| `src/engine/line-format-span.ts` | 서식 줄의 C1 글자 범위와 그 사이 명령 목록(`iterateContentOps` 의 `spans`), D9 의 받는 명령 표와 거절 | 3 |
| `src/engine/line-format-plan.ts` | 줄 하나의 서식 계획: 끼워 넣기·가르기·피연산자 바꾸기 패치(색·굵게·크기) | 3·4·5 |
| `src/engine/line-format-size.ts` | 크기의 펜 보정 셈(`sizeCorrection`)과 `Tf` 피연산자 바꾸기 | 5 |
| `src/engine/line-format-verify.ts` | D10 의 확인과 D11 의 `formatOverflows` | 3·5 |
| `src/engine/line-format-apply.ts` | `applyLineFormats(model, result, edits)` — 서식 단계 전체(다시 읽기 → 계획 → 적용 → 확인 → 거절된 편집을 빼고 다시) | 3·6 |
| `src/engine/line-replace.ts` | `runLineReplace` — 요청 모양 검사, 쪽 하나의 곳 찾기와 D15 의 받아들이기 | 7 |
| `src/core/line-find.ts` | `findInLine(text, query)` — 화면 찾기 모듈로 줄 글의 [시작, 끝) 목록 | 7 |
| `src/core/line-replace-summary.ts` | 쪽별 결과 → 요약 셈(D16)과 `line-set` 의 바뀜 목록 | 9 |
| `src/app/line-parts.ts` | `createLineParts`(D25) | 8 |
| `src/app/line-format-flow.ts` | 줄 층의 서식 바꾸기(판정 → 한 칸) | 8 |
| `src/app/replace-flow.ts` | [모두 바꾸기] 요약(진행·취소)·적용, [바꾸기] 한 곳 | 9 |
| `src/app/replace-text.ts` | 찾아 바꾸기 문구 표 | 9 |
| `src/ui/PanelNumberRow.tsx` | `TextProps.tsx` 의 지역 `NumberRow` 를 뺀 것(두 곳이 쓴다) | 10 |
| `src/ui/LineFormatRows.tsx` (+ `.css`) | 속성 패널의 줄 서식 묶음(D21) | 10 |
| `src/ui/line-format-view.ts` | 서식 묶음의 표시 값(지금 색·크기·굵게, 받는 범위, 막힘 까닭) 순수 함수 | 10 |
| `src/ui/ReplaceRow.tsx` (+ `.css`) | 찾기 창의 바꿀 말 칸·[바꾸기]·[모두 바꾸기] | 11 |
| `src/ui/ReplaceSummary.tsx` | [모두 바꾸기] 요약 자리(진행률 바·취소·요약·적용·오류·빈 결과) | 11 |
| `src/core/replace-pick.ts` | D18 의 겹침 고르기 순수 함수(`pickPlace`) | 9 |
| `scripts/verify/line-bold-measure.mjs` (+ 시험) | D20 의 굵기 재기 | 4 |
| `scripts/verify/line-criteria-b.mjs` (+ 시험) | 검증의 B 기준(서식 묶음 F·바꾸기 묶음 P) | 12 |
| `scripts/verify/line-picks-b.mjs` (+ 시험) | B 검증의 편집·찾을 말 고르기(결정적) | 12 |
| `scripts/verify/line-pen-color.mjs` (+ 시험) | 따로 짠 채움 색 읽기(PDF.js 연산자 목록 — 8.1-1 B) | 12 |
| `docs/verification/stage4b.md` | B 검증 문서 | 13 |

(과제 13 — 12a 뒤 갱신) 구현하며 새로 생긴 파일(`git diff --name-status main..HEAD` 의 새 파일 가운데 위 표에 없던 것, 시험 파일 제외 — 역할은 각 파일 머리 주석):

| 파일 | 맡는 일 | 과제 |
|---|---|---|
| `src/engine/line-cmd.ts` | 글자 목록 해석의 명령 하나(`Cmd`)와 피연산자 읽기 — `line-glyph-ops.ts`·`line-paint.ts` 가 함께 쓴다(고리 import 피하기) | 2 |
| `src/engine/line-format-split.ts` | 서식 줄의 앞·뒤 끼워 넣기와 찍기 명령 가르기(규칙 3·4) | 3 |
| `src/engine/line-format-targets.ts` | 서식 단계의 줄 범위: 받아들인 편집의 원본 줄 → C1 의 글자 범위 | 3 |
| `src/engine/line-format-bold.ts` | 흉내 굵게의 계획(D7·F5) — `line-format-plan.ts` 에서 나눔(과제 4 Step 3) | 4 |
| `src/engine/line-font-type3.ts` | Type 3 글리프 절차가 바깥 색으로 그려지는가(색·굵게 판정) | 4 |
| `src/engine/line-format-tail.ts` | 줄이 끝난 직후의 그래픽 상태 확인(`checkLineEnds` — D10 ⑤ 의 틈) | 4 |
| `src/engine/line-format-size-walk.ts` | 크기가 줄 안 Td·TD 토막을 차례로 훑기(과제 5 확장 1a) | 5 |
| `src/engine/line-now-ranges.ts` | 받아들인 편집의 지금 글자 범위(`line-apply.ts` 에서 옮김 — 줄 정보와 곳 상자가 함께 씀) | 6·7 |
| `src/engine/line-glyph-box.ts` | 글자 상자 규칙(`line-group.ts` 에서 옮김 — 줄 상자와 곳 상자가 함께 씀) | 7 |
| `src/engine/line-replace-places.ts` | 바꾸기의 곳 찾기와 곳 상자(D13) | 7 |
| `src/app/line-busy.ts` | 엔진을 기다리는 줄 일의 바쁨(같은 줄 두 번째 실행 막기) | 8 |
| `src/app/line-revert-flow.ts` | 편집을 빼는 길의 되돌리기 연쇄(D24) | 8 |
| `src/app/line-recheck.ts` | 남는 편집 다시 묶기의 거르기(D24 — 되돌리기·바꾸기가 함께 씀) | 8·9 |
| `src/app/test-support/line-flow-setup.ts` | 줄 흐름 시험의 공용 준비(상태 창고·가짜 엔진) | 8 |
| `src/ui/LineFormatPanel.tsx` | 속성 패널의 줄 서식 — 대상에 따라 바꿈을 보냄(`LineFormatRows` 를 감쌈) | 10 |
| `src/ui/useLineFormatTarget.ts` | 서식 묶음의 대상(입력 중인 줄, 아니면 줄 층의 포커스 줄) | 10 |
| `src/ui/line-format-focus.ts` | 서식 묶음과 줄 층·입력 칸 사이 포커스 옮기기(D22) | 10 |
| `src/ui/useLineBusy.ts` | 줄 하나가 엔진을 기다리는 중인가(흐름의 busy 구독) | 10 |
| `src/ui/replace-state.ts` | 바꾸기 줄 상태기(순수 함수) | 11 |
| `src/ui/useReplace.ts` | 바꾸기 줄의 상태와 흐름을 잇는 훅 | 11 |
| `src/ui/replace-jobs.ts` | 바꾸기 줄의 두 일([모두 바꾸기] 요약, [바꾸기] 한 곳) | 11 |
| `src/engine/line-format-depth.ts` | 줄 범위 안 q/Q 깊이 — 서식이 받는 형제·균형 블록과 서식 명령을 다시 적을 자리 | 12a |
| `src/engine/line-ink.ts` | 줄의 잉크 상자(`LineInfo.ink` = box ∪ 글리프 윤곽 경계) | 12b |
| `src/engine/line-font-ink.ts` | 코드 → 글리프 윤곽 경계(`LineFont.ink`) | 12b |
| `src/engine/line-font-program.ts` | 내장 폰트 프로그램의 글리프 윤곽 경계(fontkit) | 12b |
| `src/engine/line-font-truetype.ts` | 단순 TrueType 의 글리프 번호와 윤곽 | 12b |
| `src/engine/line-font-cmap31.ts` | TrueType cmap (3,1) 표 직접 읽기 | 12b |
| `src/engine/test-support/pdfjs-ops.ts` | 시험 전용: 설치본 PDF.js 연산자 목록으로 본 찍기 명령의 상태 | 12a |
| `src/engine/test-support/ink-docs.ts`·`truetype-docs.ts` | 시험 전용: 보유 글꼴을 내장한 쪽·단순 TrueType 쪽을 손으로 만듦 | 12b |
| `scripts/verify/line-size-probe.mjs` | 크기 거절 비율 사전 측정(과제 5 Step 0) | 5 |
| `scripts/verify/line-qq-probe.mjs` | 서식 거절의 q/Q 몫 재기 | 12a |
| `scripts/verify/line-child-b.mjs` | B 검증의 차례(A 기준 뒤 같은 자식에서) | 12 |
| `scripts/verify/line-readable-b.mjs` | B 기준 4(읽히는 글 — 쪽 밖 글자 빼기·pdftotext 두 모드) | 12 |
| `scripts/verify/line-first-origin.mjs` | B 기준 5 의 줄마다 첫 글자 원점 | 12 |
| `scripts/verify/line-edit-box.mjs` | 검증의 편집 상자(잉크 상자) | 12b |
| `scripts/verify/perf-b.mjs`·`perf-replace.mjs`·`perf-format-steps.mjs` | B 성능의 대상 고르기·[모두 바꾸기] 요약·적용·서식 단계별 비용 | 12 |

### 고치는 파일

| 파일 | 고치는 것 | 과제 |
|---|---|---|
| `src/core/line-edits.ts` | `LineEdit.format?`, `LINE_TAGS`·`tagCounts` 에 `bold`, `sameLineEdit`·`isLineEdit`(1), `toLineInput`(6), `setLineEdits`(8) | 1·6·8 |
| `src/core/line-info.ts` | `LineRefusal` 넷, `LineInfo.fill`·`format` | 1·2 |
| `src/engine/protocol.ts` | `LineEditInput.format?`, `line-replace` 요청·응답 | 1·7 |
| `src/engine/line-requests.ts` | `isEdit` 가 `format` 을 검사, `computeLines` 가 서식 단계를 부른다, `runLineReplace` 연결 | 1·6·7 |
| `src/app/line-text.ts` | `LINE_TAG_TEXT.bold`, 판정 문구, 거절 문구 넷, `SUMMARY_ORDER`·`summaryLines` | 1 |
| `src/engine/line-glyph-ops.ts` | `Gfx.paint`, 획 명령·gs 의 획 값 | 2 |
| `src/engine/line-glyphs.ts` | `Glyph.paint` | 2 |
| `src/engine/line-resources.ts` | `ResourceView.gsPaint(name)`·`colorSpaceKind(name)` | 2 |
| `src/engine/line-apply.ts` | `linePageInfo` 가 `fill`·`format` 을 채운다, 서식이 받는 `unchanged` | 2·6 |
| `src/engine/line-patch.ts` | `composePatches` | 3 |
| `src/engine/line-limits.ts` | `BOLD_STROKE_EM`·`BOLD_LINE_JOIN`(원점 허용은 A 의 `VERIFY_TOL_PT` 를 그대로 쓴다) | 4 |
| `src/core/limits.ts` | `LINE_SCALE_RANGE`(과제 1)·`REPLACE_OVERLAP_MIN = 0.5`(과제 9), 필요하면 `MAX_FIND_MATCHES` 를 viewer 에서 옮김(과제 7) | 1·7·9 |
| `src/engine/text-edit-write.ts` | 편집 입력에 `format`, `LineWriteReport.bold`, `checkOutcomes` | 6 |
| `src/engine/build-notices.ts` | `LineEditCounts.bold` | 6 |
| `src/engine/session.ts`·`src/engine/client.ts` | `line-replace` | 7 |
| `src/app/line-reduce.ts` | `line-set` 동작 | 8 |
| `src/app/line-flow.ts` | `toInput` 이 `format` 을 싣는다, `finish` 가 서식을 받는다, `revert` 의 D24 | 8 |
| `src/app/wire-app.ts` | `createLineParts`, `replace-flow` 연결 | 8·9 |
| `src/app/find-reduce.ts` | `FindState.replace`·`replacement`·`resume`, 동작 `find-replace-open`·`find-replacement`·`find-resume`(D30) | 11 |
| `src/app/shortcuts.ts` | `"replace"` 줄 둘, `alt?`, `modifierMatches`·`matchShortcut` 의 Alt 규칙(D19) | 11 |
| `src/ui/TextProps.tsx` | `NumberRow` → `PanelNumberRow` | 10 |
| `src/ui/PropertiesPanel.tsx` | `LineFormatRows` 를 보인다 | 10 |
| `src/ui/line-session.ts` | `LineDraft.format` | 10 |
| `src/ui/line-layer-keys.ts` | `P` → `{ kind: "format" }` | 10 |
| `src/ui/line-marks.ts` | `"solid"` | 10 |
| `src/ui/useLineEditorEvents.ts` | `data-line-format` 안쪽 보기 | 10 |
| `src/ui/line-finish.ts` | "글이 같으면 그냥 닫는다"에 서식 견주기 | 10 |
| `src/ui/LineEditor.tsx` | D28 의 서식 모습, 비동기 `flow.revert`(110행 근처) | 10 |
| `src/ui/LineMarkTip.tsx` | 비동기 `flow.revert`(131행 근처)·[원래대로] 단추 스피너 | 10 |
| `src/app/download-text.ts` | `NO_LINE_EDITS`(16행) 리터럴에 `bold: 0` | 1 |
| `src/engine/line-glyphs-forms.test.ts` | 가짜 `ResourceView`(`EMPTY_VIEW`, 12행)에 새 메서드 | 2 |
| `src/engine/line-plan.ts` | `EditInput.format?`(I2) | 3 |
| `src/ui/FindBar.tsx` | 바꾸기 줄과 요약 자리 | 11 |
| `src/ui/Editor.tsx` | `"replace"` 단축키 | 11 |
| `scripts/verify-line-edits.mjs`·`scripts/verify/line-child.mjs` | B 기준 연결 | 12 |
| `scripts/perf-stage4.mjs` | [모두 바꾸기] 100곳 | 12 |
| `docs/verification/stage4a.md` | 3절 Tw·누적 줄의 검토자 칸(N2) | 12 |
| `README.md`·`docs/stage4-notes.md` | B 의 사용법·한계, 「B 를 마치며 — C 에 넘길 것」 | 13 |

### 여러 과제가 함께 만지는 파일

`src/engine/line-format-plan.ts`(3 → 4 → 5), `src/core/line-info.ts`(1 → 2), `src/engine/line-requests.ts`(1 → 6 → 7), `src/app/wire-app.ts`(8 → 9), `src/app/line-text.ts`(1, 그 뒤 읽기만). 앞 과제가 커밋한 뒤 다음 과제가 다시 읽고 시작한다.

### 의존 순서

```
1 ─┬─ 2 ── 3 ── 4 ── 5 ── 6 ─┬─ 7 ── 9 ── 11 ─┐
   │                         └─ 8 ─────────── 10 ┴─ 12 ── 13
```

과제 8 은 6 뒤(서식이 실린 판정), 9 는 7·8 뒤(`line-replace` 와 `line-set`), 10 은 8 뒤, 11 은 9 뒤. 12 는 10·11 뒤, 13 은 12 뒤.

## 안전 검사 ↔ 과제·시험

스펙 8.1-9: 검사마다 **그 검사만 잡을 수 있는 입력**의 단위 시험. 서식 단계의 검사(A 의 검사 1~6 에 더하는 것)를 표로 둔다. 과제 12 에서 검토자가 검사를 하나씩 지워 그 시험이 실패하는지 확인하고 `docs/verification/stage4b.md` 에 적는다.

| 검사 | 지키는 곳 | 그것만 잡는 시험(파일 · 이름) | 과제 |
|---|---|---|---|
| F1 받지 않는 명령(D9) | `line-format-span.ts` `scanSpan` | `line-format-span.test.ts` · `D9 표: 줄 안 "/G0 gs" → 색 false, 굵게 false, 크기 false`(같은 표의 `"/Im0 Do"`·`"0 Tr"`·`"0 0 1 1 re n"`·`"W n"`·`"BX EX"` 줄도). (과제 13 — 12a 뒤 갱신: 12a 뒤 줄 안의 `cm` 은 색·굵게가 받고 크기만 F6 으로 막혀, "줄 안의 cm 은 format-ops" 는 F1 만 지워서는 실패하지 않는다 — 과제 12 재검토 5절) | 3 |
| F2 렌더 모드 | `line-format-plan.ts` `checkModes` | `line-format-plan.test.ts` · "모드 1 의 줄 색은 format-mode", "모드 2 의 줄 색은 획 색까지 바꾼다" | 3 |
| F3 무늬 채움 | `line-fill-color.ts` `isPatternFill` | `line-format-plan.test.ts` · "/Pattern cs 의 줄 색은 format-color" | 3 |
| F4 서식 뒤 확인(D10 ①~⑦) | `line-format-verify.ts` `verifyFormats` | `line-format-verify.test.ts` · 잘못된 계획을 직접 넣는 시험 여섯(① 글자 하나를 지우는 패치 ② 줄 밖 원점을 옮기는 `Td` ③ 색 줄 안 원점 ④ 지문이 다른 색 ⑤ 줄 밖 글자의 색 ⑥ 줄을 가르는 큰 `TJ` ⑦ 틀린 합성 패치) | 3 |
| F5 획 상태를 모름 | `line-paint.ts` + `line-format-plan.ts` | `line-format-plan.test.ts` · "LW 를 읽지 못한 gs 아래 굵게는 format-ops", "CA≠ca 면 굵게는 format-mode" | 4 |
| F6 크기의 줄 안 자리 명령 | `line-format-span.ts` | `line-format-span.test.ts` · "크기: 줄 안 Td 는 받는다(과제 5 확장), Td 와 함께 Tm 이 있으면 format-ops", `line-format-plan.test.ts` · "크기: ET/BT·Tm·T* 를 걸친 줄은 format-ops(…)". (과제 13 — 12a 뒤 갱신: 과제 5 확장으로 줄 안 Td·TD 는 크기도 받는다 — 막는 것은 Tm·T*·'·"·Tz·BT/ET·q/Q·cm) | 5 |
| F7 크기의 펜 보정 | `line-format-size.ts` `sizeCorrection` | `line-format-size.test.ts` · "TJ 숫자가 있는 줄의 보정", "보정을 빼면 다음 줄 원점이 어긋난다(F4 ② 가 잡는다)" | 5 |
| F8 패치 합성 | `line-patch.ts` `composePatches` | `line-patch.test.ts` · 무작위 패치 대조(씨앗 고정 500회: 합성 패치를 원본에 적용 = 두 단계를 차례로 적용) | 3 |
| F9 검사 6 의 서식판 | `text-edit-write.ts` `checkOutcomes` | `text-edit-write.test.ts` · "서식이 실린 편집 값(갈래 [bold]·판정 같음)은 저장된다 — `writeLineEdits` 가 `status: \"written\"`, 보고 `bold: 1`, 던지지 않음(서식은 입력이라 견주지 않고 갈래가 결과를 담는다)", "판정 갈래에 bold 가 빠진 편집 값은 line-edit-refused" | 6 |
| F10 받아들이기의 판정 보존(D15) | `line-replace.ts` `acceptLines` | `line-replace.test.ts` · "기존 편집의 판정을 바꾸는 새 편집은 conflict" | 7 |

A 의 검사(1~6)를 지키는 기존 시험은 그대로 통과해야 한다(서식이 없으면 서식 단계는 C1 을 그대로 돌려준다 — 과제 6 의 시험 "서식 없는 편집은 A 와 같은 바이트").

---

## 과제 1: 서식 값과 갈래 — 상태·프로토콜·문구의 타입

**Files:**
- Create: `src/core/line-format.ts`, `src/core/line-format.test.ts`
- Modify: `src/core/line-edits.ts`, `src/core/line-edits.test.ts`, `src/core/line-info.ts`, `src/engine/protocol.ts`, `src/engine/line-requests.ts`, `src/engine/line-requests.test.ts`, `src/app/line-text.ts`, `src/app/line-text.test.ts`, `src/core/limits.ts`, `src/engine/build-notices.ts`, `src/app/download-text.ts`(`NO_LINE_EDITS`), `src/ui/line-marks.ts`(`summaryLines` 호출), `lineEdits` 리터럴을 쓰는 시험

**먼저 읽는다:** `src/core/line-edits.ts`(전부 — `hasExactKeys`·`isVerdict`·`tagCounts`), `src/core/line-info.ts`, `src/core/objects.ts` 의 `Color`·`isColor`·`FONT_SIZE_RANGE`, `src/core/own-keys.ts`, `src/engine/line-requests.ts` 의 `isEdit`·`checkEdits`, `src/engine/protocol.ts` 의 `LineEditInput`, `src/app/line-text.ts`(전부), `docs/stage4-notes.md` 「B·C 에 넘길 것」의 "선택 필드를 더할 때 고칠 곳".

**Interfaces:**
- Consumes: `Color`·`isColor`(core/objects.ts), `hasExactKeys`(core/own-keys.ts), `cleanLineText`(core/text-input.ts).
- Produces:
  - `src/core/line-format.ts`: `interface LineFormat { readonly color?: Color; readonly scale?: number; readonly bold?: true }`, `isLineFormat(v: unknown): v is LineFormat`, `normalFormat(f: { color?: Color | null; scale?: number | null; bold?: boolean } | undefined): LineFormat | undefined`, `sameFormat(a: LineFormat | undefined, b: LineFormat | undefined): boolean`, `colorToRgb01(c: Color): readonly [number, number, number]`, `formatEmpty(f: LineFormat | undefined): boolean`.
  - `src/core/line-edits.ts`: `LineTag = "erased" | "shifted" | "bold"`, `LINE_TAGS = ["erased", "shifted", "bold"]`, `LineEdit.format?: LineFormat`, `isLineEdit` 가 `format` 을 받는다, `sameLineEdit` 가 `sameFormat` 을 견준다, `tagCounts` 가 `bold` 를 센다.
  - `src/core/line-info.ts`: `LineRefusal` 에 `"format-color" | "format-mode" | "format-ops" | "format-check"`.
  - `src/engine/protocol.ts`: `LineEditInput { line; print; text; format?: LineFormat }`.
  - `src/core/limits.ts`: `LINE_SCALE_RANGE = [0.01, 100] as const`.
  - `src/app/line-text.ts`: `LINE_TAG_TEXT.bold = "흉내 굵게"`, `verdictLines` 가 bold 에 "굵게는 획을 더해 표현했습니다", 거절 문구 넷, `SUMMARY_ORDER = ["shifted", "erased", "bold"]`, `summaryLines(counts: { total; erased; shifted; bold })`.

**규칙:**
- 정규형(D1): `normalFormat` 은 `color` 가 null·undefined 면 빼고, `scale` 이 null·undefined·1 이면 빼고, `bold` 가 참이 아니면 뺀다. 남는 필드가 없으면 `undefined`. 화면·흐름은 서식 값을 **반드시** `normalFormat` 으로 만든다.
- `isLineFormat`: 객체이고, 키가 `color`·`scale`·`bold` 의 부분 집합(빈 집합 금지), `color` 는 `isColor`, `scale` 은 유한한 수이고 `LINE_SCALE_RANGE` 안이며 1 이 아님, `bold` 는 `true` 만.
- `isLineEdit`: 키가 정확히 `["line","print","text","verdict"]` 이거나 `["line","print","text","verdict","format"]`. `format` 이 있으면 `isLineFormat` 이고 `text !== ""`(D1).
- `LINE_SCALE_RANGE` 는 값 검사용이다. 화면의 받는 범위(pt)는 `fontSizeRangePt` 가 정한다(D2). 엔진 쪽 모듈(`line-requests.ts`)은 `core/line-format.ts` 를 import 해도 된다(core 는 순수).
- 이 과제는 엔진 동작을 바꾸지 않는다: `isEdit` 은 `format` 을 받아 들이되 `computeLines` 는 과제 6 까지 서식을 쓰지 않는다. 그래서 과제 1~5 사이에 서식이 실린 판정 요청은 오지 않는다(화면이 아직 보내지 않는다).

**Steps:**

- [ ] **Step 1: `line-format.test.ts` 실패 시험**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { colorToRgb01, formatEmpty, isLineFormat, normalFormat, sameFormat } from "./line-format.ts";

test("정규형: 빈 값·배율 1·굵게 거짓은 뺀다", () => {
  assert.equal(normalFormat(undefined), undefined);
  assert.equal(normalFormat({ color: null, scale: 1, bold: false }), undefined);
  assert.deepEqual(normalFormat({ color: "#ff0000", scale: 1.5, bold: true }), { color: "#ff0000", scale: 1.5, bold: true });
  assert.deepEqual(normalFormat({ scale: 2 }), { scale: 2 });
});

test("꼴 검사: 빈 객체·모르는 키·범위 밖 배율·bold false 는 아니다", () => {
  assert.equal(isLineFormat({}), false);
  assert.equal(isLineFormat({ color: "#00ff00", x: 1 }), false);
  assert.equal(isLineFormat({ scale: 1 }), false);
  assert.equal(isLineFormat({ scale: 0 }), false);
  assert.equal(isLineFormat({ scale: 101 }), false);
  assert.equal(isLineFormat({ scale: Number.NaN }), false);
  assert.equal(isLineFormat({ bold: false }), false);
  assert.equal(isLineFormat({ color: "#FF0000" }), false); // 소문자만(core/objects.ts isColor)
  assert.equal(isLineFormat({ color: "#ff0000", scale: 0.5, bold: true }), true);
});

test("같은 서식: 필드 집합과 값", () => {
  assert.equal(sameFormat(undefined, undefined), true);
  assert.equal(sameFormat({ bold: true }, undefined), false);
  assert.equal(sameFormat({ color: "#123456", scale: 2 }, { scale: 2, color: "#123456" }), true);
  assert.equal(sameFormat({ scale: 2 }, { scale: 2.0000001 }), false);
});

test("색 → 0~1 세 값, 빈 서식", () => {
  assert.deepEqual(colorToRgb01("#ff8000"), [1, 128 / 255, 0]);
  assert.equal(formatEmpty(undefined), true);
  assert.equal(formatEmpty({ bold: true }), false);
});
```

- [ ] **Step 2: 실패 확인** — `node --test src/core/line-format.test.ts` → 모듈이 없어 실패.

- [ ] **Step 3: `src/core/line-format.ts` 구현**

```ts
// 줄 서식(4단계 B — 스펙 4·5.4, 계획 D1·D2): 줄 전체의 색·크기 배율·흉내 굵게. 편집 값(LineEdit.format)의 선택 필드다.
// 정규형: 바꾸지 않는 필드는 두지 않는다(빈 객체·scale 1·bold false 금지) — 값으로 견주는 곳(sameLineEdit·내용 판·검사 6)이 기대는 약속.
// scale 의 기준은 원본 줄 첫 글자의 유효 크기다(D2 — 앞선 배율이 곱으로 쌓이지 않게).
import { isColor, type Color } from "./objects.ts";
import { LINE_SCALE_RANGE } from "./limits.ts";

export interface LineFormat { readonly color?: Color; readonly scale?: number; readonly bold?: true }

const KEYS = ["color", "scale", "bold"] as const;

export function isLineFormat(v: unknown): v is LineFormat {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const keys = Object.keys(v);
  if (keys.length === 0 || !keys.every((k) => (KEYS as readonly string[]).includes(k))) return false;
  const f = v as Record<string, unknown>;
  if ("color" in f && !isColor(f["color"])) return false;
  if ("scale" in f) {
    const s = f["scale"];
    if (typeof s !== "number" || !Number.isFinite(s) || s === 1 || s < LINE_SCALE_RANGE[0] || s > LINE_SCALE_RANGE[1]) return false;
  }
  return !("bold" in f) || f["bold"] === true;
}

export function normalFormat(f: { color?: Color | null; scale?: number | null; bold?: boolean } | undefined): LineFormat | undefined {
  if (f === undefined) return undefined;
  const out: { color?: Color; scale?: number; bold?: true } = {};
  if (f.color !== undefined && f.color !== null) out.color = f.color;
  if (f.scale !== undefined && f.scale !== null && f.scale !== 1) out.scale = f.scale;
  if (f.bold === true) out.bold = true;
  return Object.keys(out).length === 0 ? undefined : out;
}

export function sameFormat(a: LineFormat | undefined, b: LineFormat | undefined): boolean {
  return a?.color === b?.color && a?.scale === b?.scale && a?.bold === b?.bold;
}

export const formatEmpty = (f: LineFormat | undefined): boolean => f === undefined;

export function colorToRgb01(c: Color): readonly [number, number, number] {
  const n = (i: number) => parseInt(c.slice(i, i + 2), 16) / 255;
  return [n(1), n(3), n(5)];
}
```

  `LINE_SCALE_RANGE` 는 core 와 엔진이 함께 쓰므로 `src/core/limits.ts`(이미 있다 — `MAX_LINE_CHARS` 가 있는 곳)에 `export const LINE_SCALE_RANGE = [0.01, 100] as const;` 로 둔다. 엔진은 `core/limits.ts` 를 그대로 import 한다(`src/engine/line-limits.ts` 에 숫자를 다시 적지 않는다).

- [ ] **Step 4: 통과 확인** — `node --test src/core/line-format.test.ts` → 통과.

- [ ] **Step 5: `line-edits.test.ts` 에 실패 시험 더하기**

```ts
test("서식이 실린 편집: 꼴 검사·같은 편집·갈래 셈(B)", () => {
  const base = { line: 0, print: "0123456789abcdef", text: "가나", verdict: { tags: ["bold"], erased: 0, overflow: false } } as const;
  assert.equal(isLineEdit({ ...base, format: { bold: true } }), true);
  assert.equal(isLineEdit({ ...base, format: {} }), false);
  assert.equal(isLineEdit({ ...base, text: "", format: { bold: true } }), false); // 줄 전부 지움에는 서식이 없다(D1)
  assert.equal(isLineEdit({ ...base, format: undefined }), false); // 키는 있는데 값이 없다 — 정규형 아님
  const a = { ...base, format: { bold: true } } as const, b = { ...base, format: { bold: true, scale: 2 } } as const;
  assert.equal(sameLineEdit(a, b), false);
  assert.equal(sameLineEdit(a, { ...a }), true);
});

test("tagCounts 는 bold 를 센다", () => {
  const s = putLineEdit(base(), "a:1", { ...edit(4, "w", ["bold"]), format: { bold: true } });
  assert.deepEqual(tagCounts(s), { erased: 0, shifted: 0, bold: 1 });
});
```

  `base`·`edit`·`printOf` 는 이 파일 머리의 도우미다. 기존 시험의 기대값 둘도 함께 고친다: `tagCounts(s)` → `{ erased: 1, shifted: 2, bold: 0 }`, `tagCounts(base())` → `{ erased: 0, shifted: 0, bold: 0 }`, `[...LINE_TAGS]` → `["erased", "shifted", "bold"]`.

- [ ] **Step 6: 실패 확인** — `node --test src/core/line-edits.test.ts` → `format` 을 받지 않아 실패.

- [ ] **Step 7: `line-edits.ts` 고치기**
  - `LineTag` 에 `"bold"`, `LINE_TAGS = Object.freeze(["erased", "shifted", "bold"])`. `LineVerdict` 주석에 "bold = 흉내 굵게(B)".
  - `LineEdit` 에 `readonly format?: LineFormat`(주석: "줄 서식 — 없으면 바꾸지 않음. 정규형(core/line-format.ts)").
  - `sameLineEdit` 에 `&& sameFormat(a.format, b.format)`.
  - `isLineEdit`:

```ts
export function isLineEdit(v: unknown): v is LineEdit {
  if (!hasExactKeys(v, ["line", "print", "text", "verdict"], ["format"])) return false; // 셋째 매개변수 = 있어도 되는 키(own-keys.ts)
  const withFormat = Object.hasOwn(v, "format");
  const { line, print, text, verdict } = v as Record<string, unknown>;
  if (!isCount(line) || typeof print !== "string" || !PRINT.test(print) || typeof text !== "string") return false;
  if (withFormat && (text === "" || !isLineFormat((v as Record<string, unknown>)["format"]))) return false;
  const clean = cleanLineText(text);
  return !clean.clipped && clean.text === text && isVerdict(verdict);
}
```

  (`hasExactKeys(v, keys, optional)` 의 셋째 매개변수는 이미 있다 — `src/core/own-keys.ts`. 좁힘 타입은 지금 코드 그대로 쓴다.)
  - `tagCounts` 의 초기값 `{ erased: 0, shifted: 0, bold: 0 }`.
  - 머리 주석의 "B·C 가 편집을 넣는 길을 더하면 같은 판정을 거쳐야 한다" 뒤에 "B: 서식(줄 층·입력 중), [바꾸기]·[모두 바꾸기], 되돌리기 연쇄(계획 D24) — 모두 line-judge·line-replace·line-info 판정 뒤 line-commit·line-set" 한 줄.

- [ ] **Step 8: `line-info.ts`·`protocol.ts`·`line-requests.ts`**
  - `LineRefusal` 첫 줄 뒤에 `| "format-color" | "format-mode" | "format-ops" | "format-check"`. 주석 세 줄로 D5 의 뜻.
  - `LineEditInput` 에 `readonly format?: LineFormat`.
  - `line-requests.ts` `isEdit`: 기존 조건에 `&& (!("format" in v) || (v["format"] !== undefined && isLineFormat(v["format"]) && text !== ""))`. 시험(`line-requests.test.ts`) — "서식이 실린 편집은 모양 검사를 지난다", "빈 서식·빈 글 + 서식은 MALFORMED" 두 개를 먼저 쓰고 실패를 본 뒤 고친다(이 파일의 기존 모양 검사 시험을 본뜬다).

- [ ] **Step 9: `line-text.ts` 실패 시험 → 고치기**

```ts
test("굵게의 갈래 문구와 요약(B)", () => {
  assert.deepEqual(verdictLines({ tags: ["bold"], erased: 0, overflow: false }), ["굵게는 획을 더해 표현했습니다"]);
  assert.deepEqual(summaryLines({ total: 3, erased: 0, shifted: 1, bold: 2 }), ["글 3곳을 고쳤습니다", "그 가운데 자리 달라짐 1곳, 흉내 굵게 2곳"]);
});
test("서식 거절 문구 넷", () => {
  for (const reason of ["format-color", "format-mode", "format-ops", "format-check"] as const) {
    assert.notEqual(refusalText({ ok: false, reason }), "");
  }
});
```

  고치기:
  - `LINE_TAG_TEXT` 에 `bold: "흉내 굵게"`.
  - `verdictLines` 의 사상을 표로: `erased` → "n자를 지웠습니다", `shifted` → `SHIFTED_TEXT`, `bold` → `BOLD_TEXT = "굵게는 획을 더해 표현했습니다"`(스펙 3.2 문구 그대로).
  - `REFUSAL_TEXT` 에 넷:
    - `"format-color": () => "이 줄의 글자 색(무늬·특수 색)은 바꿀 수 없습니다"`
    - `"format-mode": () => "이 줄은 테두리만·보이지 않게·잘라내기로 찍혀 있어 이 서식을 줄 수 없습니다"`
    - `"format-ops": () => "이 줄은 글자 사이에 다른 그리기 명령이 섞여 있어 이 서식을 줄 수 없습니다"`
    - `"format-check": () => "서식을 넣은 뒤 확인에 실패해 적용하지 않았습니다"`
  - `SUMMARY_ORDER = ["shifted", "erased", "bold"]`, `summaryLines` 의 매개변수에 `bold`. 이 함수를 부르는 곳은 `src/ui/line-marks.ts`(164행 근처)·`src/app/download-text.ts`(93행 근처) 둘이다 — `bold` 를 넘기게 고친다. `line-marks.ts` 는 `tagCounts(state)` 를 펼쳐 넘기므로 저절로 맞는다. 내려받기 쪽(`detail.lineEdits`)은 과제 6 이 `bold` 를 채우기 전까지 `bold: 0` 을 넘긴다 — 이 과제에서 `download-text.ts` 의 호출을 `{ ...counts, bold: counts.bold ?? 0 }` 꼴로 두지 말고, `LineEditCounts` 에 `bold` 를 이 과제에서 더해 `EMPTY_DETAIL.lineEdits` 를 `{ total: 0, erased: 0, shifted: 0, bold: 0 }`, `build-notices.ts` 의 사상에 `bold: 0`(과제 6 이 실제 값으로) 을 둔다. `download-text.ts:16` 의 `NO_LINE_EDITS = { total: 0, erased: 0, shifted: 0 }` 에 `bold: 0`, 화면 시험에서 `lineEdits` 리터럴을 쓰는 곳(`grep -rn "lineEdits: {" src`)도 함께 고친다.

- [ ] **Step 10: 전체 확인** — `npm test` · `npm run typecheck` → 실패 0. `satisfies Record<LineTag, …>`·`Record<LineRefusal, …>` 를 쓰는 다른 표가 있으면 타입 오류로 드러난다(확인하고 쓴다 — `grep -rn "Record<LineRefusal\|Record<LineTag" src`). 거기에도 값을 더한다.

- [ ] **Step 11: 커밋**

```bash
git add src/core/line-format.ts src/core/line-format.test.ts src/core/line-edits.ts src/core/line-edits.test.ts src/core/line-info.ts src/core/limits.ts src/engine/protocol.ts src/engine/line-requests.ts src/engine/line-requests.test.ts src/app/line-text.ts src/app/line-text.test.ts src/engine/build-notices.ts
# Step 9·10 에서 더 고친 파일(summaryLines 를 부르는 곳, Record 표)도 이름으로 더한다
git commit -m "기능: 4단계 B 줄 서식 값·굵게 갈래·서식 거절 까닭(과제 1)" -m "Co-Authored-By: <모델 이름> <noreply@anthropic.com>"
```

보고에 한 줄: "`LineEdit` 에 선택 필드 `format` 을 더했고 저장소·DB 가 없어 마이그레이션 없음." 로딩 상태: 이 과제는 화면을 바꾸지 않는다.

---

## 과제 2: 획 상태 추적과 줄 정보의 색

**Files:**
- Create: `src/engine/line-paint.ts`, `src/engine/line-paint.test.ts`, `src/engine/line-fill-color.ts`, `src/engine/line-fill-color.test.ts`
- Modify: `src/engine/line-glyphs-forms.test.ts`(가짜 `EMPTY_VIEW` 에 `gsPaint: () => ({})`·`colorSpaceKind: () => "other"`), `LineInfo` 리터럴이 있는 시험 파일들(`grep -rln "overAnnots:" src` — 12개 안팎. 새 필드 `fill`·`format` 을 리터럴마다 적지 말고 `src/core/test-support/line-info.ts` 의 `lineInfoOf(over: Partial<LineInfo>)` 도우미를 만들어 그것으로 바꾼다 — 이미 비슷한 도우미가 있으면 그것), `src/engine/line-glyph-ops.ts`, `src/engine/line-glyphs.ts`, `src/engine/line-glyphs.test.ts`, `src/engine/line-resources.ts`, `src/engine/line-resources.test.ts`, `src/core/line-info.ts`, `src/engine/line-apply.ts`, `src/engine/line-apply.test.ts`

**먼저 읽는다:** `src/engine/line-glyph-ops.ts`(전부 — `Gfx`·`initialGfx`·`fill`·`STATE_OPS`·`gstate`·`renderMode`), `src/engine/line-glyphs.ts` 의 `Glyph`·`stateCache`(250행 근처)·글자를 만드는 곳·`q`/`Q`(`pushQ`·`popQ`), `src/engine/line-resources.ts`(전부 — `gsSetsFont`·`lookupAs`·`subdict`), `src/engine/line-relayout-checks.ts` 의 `mixedState`·`sameState`(이 과제가 그 결과를 바꾸지 않아야 한다), `src/engine/line-apply.ts` 의 `linePageInfo`.

**Interfaces:**
- Consumes: `Cmd`·`OpHost`·`numbers`(line-glyph-ops.ts), `latin1`(content-lexer.ts), pdf-lib 의 `PDFDict`·`PDFName`·`PDFNumber`·`PDFArray`(이미 `line-resources.ts` 가 쓴다 — 새 API 는 `PDFNumber.asNumber()` 뿐일 것: 설치본 `node_modules/@cantoo/pdf-lib` 의 타입으로 확인).
- Produces:
  - `src/engine/line-paint.ts`: `interface Paint { readonly stroke: string; readonly width: string; readonly join: string; readonly dash: string; readonly strokeAlpha: number | null; readonly fillAlpha: number | null; readonly unknown: boolean }`, `INITIAL_PAINT: Paint`(`stroke: "DeviceGray|G 0"`, `width: "1"`, `join: "0"`, `dash: "[] 0"`, 두 불투명도 1, `unknown: false`), `PAINT_OPS: ReadonlyMap<string, (h: OpHost, c: Cmd) => void>`(G·RG·K·CS·SC·SCN·w·j·d), `applyGsPaint(h: OpHost, p: GsPaint | "unknown"): void`.
  - `src/engine/line-resources.ts`: `ResourceView.gsPaint(name: string): GsPaint | "unknown"`(`GsPaint = { LW?: number; LJ?: number; D?: string; CA?: number; ca?: number }` — 이 다섯 키가 없으면 `{}`, 값을 읽지 못하면 `"unknown"`), `ResourceView.colorSpaceKind(name: string): "gray" | "rgb" | "cmyk" | "pattern" | "other"`.
  - `src/engine/line-glyph-ops.ts`: `Gfx.paint: Paint`.
  - `src/engine/line-glyphs.ts`: `Glyph.paint: Paint`(글자가 찍힐 때의 `gfx.paint` — 객체 그대로).
  - `src/engine/line-fill-color.ts`: `fillHex(fill: string, kindOf: (name: string) => ColorSpaceKind): Color | null`, `isPatternFill(fill: string, kindOf): boolean`.
  - `src/core/line-info.ts`: `LineInfo.fill: Color | null`, `LineInfo.format: LineFormat | null`(이 과제는 늘 null — 과제 6 이 채운다).

**규칙:**
- **글자 상태 캐시를 건드리지 않는다**: 획 명령은 `h.touched()` 를 부르지 않는다. `GlyphState`(`fill`·`size`·…)에 필드를 더하지 않는다 — `Glyph.paint` 는 따로 둔다. 그래서 `mixedState`·`sameState`·A 의 모든 판정이 그대로다(Step 7 의 회귀 시험).
- 지문의 꼴은 채움과 같다: `${space}|${op} ${raw}`. `G`·`RG`·`K` 는 공간 `DeviceGray`·`DeviceRGB`·`DeviceCMYK`, `CS` 는 피연산자 원문이 공간, `SC`·`SCN` 은 지금 공간 그대로. `w`·`j` 는 피연산자 원문(숫자 하나가 아니면 `unknown = true` — 다음 같은 명령이 바르게 정할 때까지), `d` 는 두 피연산자의 원문을 `" "` 로 이은 것(배열 원문 + 위상).
- `gs`: 기존 `gstate`(폰트) 뒤에 `applyGsPaint(h, h.res.gsPaint(name))`. `LW` → `width = fmt(LW)`, `LJ` → `join`, `D` → `dash`(배열 원문과 위상 — `GsPaint.D` 는 엔진이 다시 쓴 원문 `"[3 2] 0"` 꼴), `CA`·`ca` → 불투명도. `"unknown"` 이면 `paint.unknown = true`. `gs` 이름을 찾지 못하면 바꾸지 않는다(기존 동작과 같게 — 확인하고 쓴다).
- `q`/`Q`: `Gfx` 는 통째로 저장·복원된다(확인하고 쓴다 — `pushQ` 가 `{ ...gfx }` 꼴로 얕은 복사를 하면 `paint` 는 불변 객체로 다뤄야 한다: 바꿀 때마다 새 객체 `{ ...p, width }`).
- `colorSpaceKind(name)`: 쪽 자원 `/ColorSpace` 의 그 이름이 `/DeviceGray`·`/CalGray` → gray, `/DeviceRGB`·`/CalRGB` → rgb, `/DeviceCMYK` → cmyk, `[/ICCBased s]` 면 `s` 의 `/N`(1·3·4 → gray·rgb·cmyk), `/Pattern`·`[/Pattern …]` → pattern, 그 밖(Separation·DeviceN·Indexed·Lab·모름) → other. 이름이 `DeviceGray`·`DeviceRGB`·`DeviceCMYK`·`Pattern` 자체면 자원을 보지 않는다. 이름 비교는 지문 원문(빗금 붙음, `#xx` 이스케이프 가능)을 `PDFName` 과 같은 규칙으로 풀어서 한다(앞 빗금을 떼고 `#xx` 를 바이트로 — `line-keep-syntax.ts` 의 `pdfName` 의 반대 방향. 같은 셈이 이미 있으면 그것).
- `fillHex`: 지문의 연산자·원문으로 — `g v` → 회색, `rg r g b`, `k c m y k`(단순 변환 `r = (1−c)(1−k)` …), `sc`/`scn` 은 공간 갈래가 gray·rgb·cmyk 이고 원문이 그 개수의 수일 때만, 그 밖 null. 0~1 밖의 값은 잘라 쓴다. 16진은 `Math.round(v × 255)` 두 자리 소문자.
- `isPatternFill`: 공간이 `/Pattern` 이거나 `colorSpaceKind` 가 pattern, 또는 `scn` 원문의 마지막 낱말이 `/` 로 시작(무늬 이름).
- `linePageInfo` 의 `fill` = 원본 첫 글자(`model.read.glyphs[l.first]`)의 `fillHex(state.fill, res.colorSpaceKind)`.

**Steps:**

- [ ] **Step 1: 실패 시험** — `line-paint.test.ts`(합성 문서로 `readPage`):

```ts
test("획 명령과 gs 가 글자의 paint 에 남고, 글자 상태는 그대로다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (A) Tj 1 0 0 RG 2 w 1 j [3 1] 0 d (B) Tj ET"], fonts);
  const r = (await readPage(doc))!;
  const [a, b] = r.glyphs;
  assert.deepEqual(a!.paint, INITIAL_PAINT);
  assert.equal(b!.paint.stroke, "DeviceRGB|RG 1 0 0");
  assert.equal(b!.paint.width, "2");
  assert.equal(b!.paint.join, "1");
  assert.equal(b!.paint.dash, "[3 1] 0");
  assert.equal(a!.state, b!.state); // 같은 캐시 객체 — 획 명령은 touched() 를 부르지 않는다
});
test("q/Q 는 paint 를 되돌린다", async () => { /* "q 3 w Q (A) Tj" → width "1" */ });
test("읽지 못한 w 는 unknown, 다음 바른 w 가 푼다", async () => { /* "(x) w (A) Tj 2 w (B) Tj" */ });
```

  `line-resources.test.ts`: "gsPaint 는 LW·LJ·D·CA·ca 를 읽고, 수가 아닌 LW 는 unknown", "colorSpaceKind: ICCBased N=3 은 rgb, Pattern 배열은 pattern, Separation 은 other". 자원이 든 합성 문서는 이 파일의 기존 도우미를 본뜬다(확인하고 쓴다 — `lineDoc` 은 `/Font` 만 넣으므로, gs·색 공간 자원은 시험 안에서 `doc.getPage(0).node.Resources()` 에 `ExtGState`·`ColorSpace` 사전을 더해 만든다).
  `line-fill-color.test.ts`: `fillHex("DeviceGray|g 0.5", …) === "#808080"`, `fillHex("DeviceRGB|rg 1 0 0", …) === "#ff0000"`, `fillHex("DeviceCMYK|k 0 0 0 1", …) === "#000000"`, `fillHex("/Cs1|sc 0 0 1", kind → "rgb") === "#0000ff"`, `fillHex("/Cs2|scn 0.3", kind → "other") === null`, `isPatternFill("/Pattern|scn /P1", …) === true`.
  `line-apply.test.ts`: "줄 정보의 fill 은 첫 글자 채움색"(`1 0 0 rg` 줄 → `#ff0000`, 색 명령 없는 줄 → `#000000`).

- [ ] **Step 2: 실패 확인** — 각 시험 파일을 `node --test` 로 → 실패.

- [ ] **Step 3: 구현** — 위 규칙대로. `STATE_OPS` 에 `PAINT_OPS` 를 합치는 자리(확인하고 쓴다 — `STATE_OPS` 가 `new Map([...])` 이면 `new Map([...STATE_ROWS, ...PAINT_OPS])`). `line-glyph-ops.ts` 가 50줄 규칙을 넘는 함수를 새로 만들지 않게 획 쪽은 `line-paint.ts` 에만 둔다.

- [ ] **Step 4: 통과 확인** — 새 시험들 통과.

- [ ] **Step 5: 회귀** — `npm test`(A 의 모든 줄 시험 — 특히 `line-relayout-checks.test.ts`·`line-apply.test.ts`·`line-glyphs.test.ts`) 실패 0, `npm run typecheck` 0.

- [ ] **Step 6: 커밋** — `git add` 위 파일들, 메시지 `기능: 4단계 B 획 상태 추적·줄 정보의 채움색(과제 2)`.

---

## 과제 3: 서식 단계의 뼈대 — 패치 합성·줄 안 명령 훑기·색

**Files:**
- Create: `src/engine/line-format-span.ts`(+ test), `src/engine/line-format-plan.ts`(+ test), `src/engine/line-format-verify.ts`(+ test), `src/engine/line-format-apply.ts`(+ test)
- Modify: `src/engine/line-patch.ts`, `src/engine/line-patch.test.ts`, `src/engine/line-fill-color.ts`(+ test), `src/engine/line-plan.ts`(`EditInput.format?`), `src/engine/line-requests.ts`(`byLine` 이 편집 값을 통째로 옮기는지만 확인)

**먼저 읽는다:** `src/engine/line-patch.ts`(전부), `src/engine/line-keep.ts` 의 `switchPatch`·`splitSplices`·`codePatches`(찍기 명령 가르기의 규칙), `src/engine/line-keep-syntax.ts` 의 `escapeSplitPairs`·`tokenPatch`, `src/engine/content-tokens.ts` 의 `iterateContentOps`·`ContentScanHooks`(`spans`), `src/engine/line-glyphs.ts` 의 `ShowOp`(`start`·`end`·`operand`·`pieces`·`first`·`count`)·`Glyph`(`show`·`piece`·`offset`), `src/engine/line-shift.ts` 의 `shifter`, `src/engine/line-verify.ts` 의 `verifyOrigins`, `src/engine/line-apply.ts` 의 `ApplyResult`·`applyLineEdits`·`lineTextMismatch`(같은 파일 또는 `line-regroup` — 확인하고 쓴다), `src/engine/content-ops.ts` 의 `fmt`.

**Interfaces:**
- Consumes: `VERIFY_TOL_PT`(line-limits.ts), `Patch`·`applyPatches`·`shiftedOffset`(line-patch.ts), `PageModel`·`ApplyResult`(line-apply.ts), `readGlyphs`(line-glyphs.ts), `groupLines`(line-group — 확인하고 쓴다), `shifter`(line-shift.ts), `LineFormat`·`colorToRgb01`(core/line-format.ts), `Paint`(line-paint.ts), `fmt`(content-ops.ts).
- Produces:
  - `src/engine/line-patch.ts`: `composePatches(src: Uint8Array, first: readonly Patch[], second: readonly Patch[]): Patch[]` — `second` 는 `applyPatches(src, first)` 위의 패치. 돌려주는 패치를 `src` 에 적용하면 두 단계를 차례로 적용한 것과 바이트까지 같다. 패치끼리 겹치지 않는다(`applyPatches` 가 받는 꼴).
  - `src/engine/line-format-span.ts`: `interface FormatSpan { readonly line: number; readonly first: number; readonly last: number; readonly start: number; readonly end: number; readonly ops: readonly SpanOp[] }`, `interface SpanOp { readonly op: string; readonly start: number; readonly end: number; readonly at: readonly (readonly [number, number])[] }`, `scanSpan(content: Uint8Array, read: PageRead, first: number, last: number, need: FormatNeed): { ok: true; span: FormatSpan } | { ok: false; reason: "format-ops" }`. `FormatNeed = { color: boolean; bold: boolean; size: boolean }`.
  - `src/engine/line-format-plan.ts`: `planFormat(input: FormatInput): { ok: true; patches: Patch[]; tags: LineTag[] } | { ok: false; reason: LineRefusal }`. `FormatInput = { content; read; span; format: LineFormat; kindOf; fontName0?: string }`.
  - `src/engine/line-format-verify.ts`: `verifyFormats(c1: PageRead, c2: PageRead, c1Lines: readonly Line[], targets: readonly FormatTarget[]): { ok: true } | { ok: false; line: number }`. `FormatTarget = { line; first; last; format: LineFormat; expectFill: string | null }`.
  - `src/engine/line-plan.ts`: `EditInput { line; print; text; format?: LineFormat }`(사전 검토 I2 — 지금은 `{ line, print, text }` 뿐이다). 서식이 엔진까지 가는 길: `LineEditInput.format`(protocol, 과제 1) → `computeLines(lines, index, edits)` → `byLine(edits)`(배열 정렬만 — 값을 그대로 옮긴다) → `applyLineFormats(model, edits, …)` → `applyLineEdits`·`planLineEdit`(글 단계는 `format` 을 읽지 않는다) / 서식 단계는 `edits[i].format` 을 읽는다. `refold` 는 `{ ...edit, text }` 라 `format` 이 따라간다(확인함). 판정·줄 정보 요청은 `runLineJudge`·`runLineInfo` 가 받은 `LineEditInput` 을 그대로 넘기고, 저장·미리보기는 과제 6 의 `toLineInput` 이 싣는다.
  - `src/engine/line-format-apply.ts`: `applyLineFormats(model: PageModel, edits: readonly EditInput[], relayout: Relayout): ApplyResult` — 서식이 없으면 `applyLineEdits` 의 결과를 그대로(같은 객체) 돌려준다. 이 과제는 색만, 과제 4·5 가 굵게·크기를 더한다.
  - `src/engine/line-fill-color.ts`: `restoreFillOps(fill: string): string`, `strokeOpsOf(fill: string): string`, `restoreStrokeOps(stroke: string): string`.
  - `ApplyResult` 에 선택 필드 `ranges?: ReadonlyMap<number, readonly [number, number]>` — 서식 단계가 채운다(원본 줄 → `after` 의 [첫, 끝] 글자). 과제 6 이 `linePageInfo` 에 쓴다.

**규칙:**

1. **합성(`composePatches`) — F8**: `first` 를 자리 차례로 놓고 결과 바이트의 구간을 "원본에서 온 구간"과 "패치가 넣은 구간"으로 나눈 표를 만든다. `second` 의 패치마다:
   - [s, e) 가 원본에서 온 한 구간 안이면 원본 자리로 옮긴다(`s − delta`).
   - 패치가 넣은 구간에 닿으면(시작 또는 끝이 안에, 또는 감싸면) 그 `first` 패치(들)와 합친다: 합친 패치 = 원본의 [min(시작), max(끝)) 를 "그 범위의 결과 바이트에 `second` 패치를 적용한 것"으로 바꾼다.
   - 끼워 넣기(s === e)가 두 구간의 경계에 오면 원본 구간 쪽으로 본다(`first` 패치의 끝 뒤에 끼워 넣기 = 원본 자리 `first.end` 에 끼워 넣기). 단 같은 원본 자리에 `first` 의 끼워 넣기와 `second` 의 끼워 넣기가 함께 오면 합친다(차례가 바뀌지 않게).
   - 결과를 자리 차례로 놓고, 이웃 패치가 겹치거나 맞닿은 끼워 넣기 순서가 모호하면 합친다.
   - 시험: 손으로 만든 경우 여섯(원본 구간 안, 넣은 구간 안, 걸침, 감쌈, 경계 끼워 넣기 앞·뒤) + **무작위 대조 500회**(씨앗 고정 `mulberry32` 꼴의 작은 난수 — 시험 파일 안에 둔다. 원본 길이 0~40, 패치 0~5개씩): `applyPatches(src, composePatches(src, f, s))` 가 `applyPatches(applyPatches(src, f), s)` 와 같고, 합성 패치가 서로 겹치지 않는다. 생성기는 패치마다 **끼워 넣기(길이 0) 40%**, 그리고 `second` 패치의 **30% 이상을 `first` 패치가 넣은 구간의 경계(시작·끝 자리)에** 두고, **같은 자리에 패치 둘 이상**인 경우가 500회 가운데 100회 이상 나오게 만든다(시험 안에서 그 수를 세어 단언한다 — 사전 검토 I3).
2. **줄 범위(`scanSpan`) — F1·F6**: 범위 = 글자 `first` 가 든 찍기 명령의 시작 ~ 글자 `last` 가 든 찍기 명령의 끝. 그 사이 명령은 `iterateContentOps(content, { spans: true })` 로 얻는다(전체를 한 번 훑어 범위 안의 것만 — 쪽마다 한 번 훑고 줄마다 나눠 쓰는 것은 과제 6 이 `applyLineFormats` 에서 한다). 받는 명령은 D9 의 표 그대로(시험이 표를 그대로 옮긴다). 범위 안 찍기 명령이 다른 줄의 글자를 가지면(첫 글자 앞·끝 글자 뒤 말고 **사이에**) `format-ops`.
3. **서식 계획(`planFormat`) — 색(D6)**:
   - 모드 검사(F2): 줄 글자 가운데 `state.mode` 가 {0, 2, 4, 6} 밖이면 `format-mode`(D6). 2·6 이 하나라도 있으면 획 색도 바꾼다: 줄 앞 `r g b RG`, 줄 안 획 색 명령(G·RG·K·CS·SC·SCN) 뒤마다 `r g b RG`, 줄 끝 뒤 `restoreStrokeOps(끝 글자 paint.stroke)`. 그 줄 글자의 `paint.unknown` 이 참이면 `format-ops`. (과제 2 의 `Paint` 를 쓴다.)
   - 무늬 검사(F3): 줄 글자의 채움 지문 가운데 `isPatternFill` 이 있으면 `format-color`.
   - 패치: ⓐ 줄 첫 글자 앞 — 첫 글자가 찍기 명령의 첫 조각 첫 글자면 명령 시작 자리에 `"{r} {g} {b} rg "` 끼워 넣기, 아니면 그 명령을 첫 글자 앞에서 가른다(아래 4) ⓑ 줄 안 채움 명령마다 그 명령 끝 뒤에 `" {r} {g} {b} rg"` ⓒ 줄 끝 글자 뒤 — 끝 글자가 명령의 끝이면 명령 끝 뒤에 `" " + restoreFillOps(끝 글자 state.fill)`, 아니면 끝 글자 뒤에서 가르고 그 사이에 넣는다. 수는 `fmt`(소수 넷째 자리 — 확인하고 쓴다).
   - 갈래: 색만이면 `[]`.
4. **가르기**: A 의 `switchPatch` 와 같은 꼴 — `Tj` 의 문자열 `(…)` 을 글자 경계에서 `(앞) Tj {끼울 명령} (뒤) Tj`, `TJ` 배열은 `[… (앞)] TJ {끼울 명령} [(뒤) …] TJ`. 16진 문자열·이스케이프는 `escapeSplitPairs`/`hexString` 규칙. `'`·`"` 로 찍힌 글자에서 가르면 `format-ops`(A 의 quote-op 처럼 — 가르면 줄 옮김이 두 번 된다). 가르기는 바뀌지 않은 글자의 **코드 바이트**를 바꾸지 않는다(문자열 구분자만 더한다 — A 의 원칙 ①과 같은 범위).
5. **되적기(`restoreFillOps`)**: 지문 `${space}|${op} ${raw}` →
   - `g`·`rg`·`k`: `${raw} ${op}`
   - `cs`: `${raw} cs`
   - `sc`·`scn`: 공간이 `/` 로 시작하면 `${space} cs ${raw} ${op}`. 공간이 빗금 없는 `DeviceGray`·`DeviceRGB`·`DeviceCMYK`(장치 연산자 g·rg·k 뒤의 `sc`)면 **장치 연산자로** `${raw} g`·`${raw} rg`·`${raw} k` 를 쓴다 — `/DeviceGray cs` 로 쓰면 다시 읽은 지문이 `/DeviceGray|sc …` 가 되어 D10 ⑤ 가 어긋난다(사전 검토 M6). 그래도 지문 꼴이 달라지는 경우가 남으면 ⑤ 는 지문을 "공간 이름에서 빗금을 뗀 꼴"로 맞춰 견준다(정규화 함수 하나를 `line-fill-color.ts` 에)
   - 초기값 `"DeviceGray|g 0"` → `"0 g"`.
   `strokeOpsOf(fill)` 은 같은 규칙에 연산자를 대문자 짝으로(g→G, rg→RG, k→K, cs→CS, sc→SC, scn→SCN). `restoreStrokeOps(stroke)` 는 획 지문을 같은 규칙으로.
6. **서식 단계(`applyLineFormats`)**:
   1. `result = applyLineEdits(model, edits, relayout)`. 서식이 실린 편집이 없으면 `result` 그대로.
   2. 받아진 편집 가운데 서식이 있는 것마다 원본 줄 → C1 범위: `first' = shifter(model.lines, result.plans)(line.first)`, `last' = first' + (line.last − line.first) + (그 줄 계획의 delta, 계획이 없으면 0)`. 줄 전부 지움(글 "")은 서식이 없다(D1).
   3. C1 을 다시 읽는다: `result.after` 가 C1 의 읽기다(확인하고 쓴다 — `commitPlans` 가 `after` 를 준다. 계획이 없으면 `model.read`).
   4. 줄마다 `scanSpan` → `planFormat`. 거절이면 그 편집을 `{ ok: false, reason }` 로 정하고 **그 편집을 뺀 편집 목록으로 1 부터 다시**(서식 거절 편집은 글도 함께 거절된다 — 편집은 한 덩어리다). 다시 하기는 많아야 서식 편집 수만큼.
   5. 모든 줄의 패치를 모아 C1 에 적용 → C2, `readGlyphs(C2, res)`. 같은 자리 끼워 넣기는 **줄의 내용 차례**(앞 줄의 되적기 → 뒤 줄의 앞 명령)로 둔다(`applyPatches` 의 안정 정렬에 기댄다 — 패치 목록을 줄 차례로 만든다).
   6. `verifyFormats`(D10) — 어긋나면 그 편집을 `format-check` 로 정하고 4 처럼 다시.
   7. 통과하면 `patches = composePatches(model.content, result.patches, formatPatches)` 를 만들고 **D10 ⑦**: `applyPatches(model.content, patches)` 가 C2 와 바이트까지 같은지 본다 — 다르면 그 쪽의 서식 편집 모두를 `format-check` 로 정하고 4 처럼 다시(서식 없는 결과로 돌아간다). 같으면 `content = C2`, `after = C2 읽기`, 판정: 서식 편집은 `{ ok: true, verdict: { tags: 글 갈래 ∪ 서식 갈래(LINE_TAGS 차례), erased, overflow: 글 overflow || 서식 overflow }, unchanged: false }`(글이 원본과 같아도 unchanged 가 아니다 — D3), `ranges` 에 받아진 모든 편집(서식 없는 것 포함)의 [first', last'].
7. **확인(`verifyFormats`) — F4**: D10 의 ①~⑥(⑦ 은 6-7 에서). 허용은 `line-limits.ts` 의 `VERIFY_TOL_PT`(1e-3 — A 의 편집 뒤 확인과 같은 상수, 새로 적지 않는다). ④ 의 색 기대 지문은 `"DeviceRGB|rg {r} {g} {b}"`(계획이 쓴 원문 그대로). ⑥ 은 A 의 다시 묶기 함수(`groupLines`)로 C2 를 묶어 서식 줄의 글이 C1 의 그 줄 글과 같은지.

**Steps:**

- [ ] **Step 1: 합성 실패 시험** — `line-patch.test.ts` 에 손으로 만든 여섯 + 무작위 대조. 예:

```ts
test("합성: 넣은 구간 안의 둘째 패치는 첫 패치에 합쳐진다", () => {
  const src = bytes("AAAA BBBB");
  const first = [{ start: 5, end: 9, bytes: bytes("CCCCCC") }];
  const mid = applyPatches(src, first); // "AAAA CCCCCC"
  const second = [{ start: 7, end: 7, bytes: bytes("x") }];
  const out = composePatches(src, first, second);
  assert.equal(text(applyPatches(src, out)), text(applyPatches(mid, second))); // "AAAA CCxCCCC"
  assert.equal(out.length, 1);
});
```

- [ ] **Step 2: 실패 확인** → `composePatches` 없음.
- [ ] **Step 3: 구현·통과** — 규칙 1.
- [ ] **Step 4: `line-fill-color` 되적기 실패 시험 → 구현 → 통과** — 규칙 5 의 표를 시험으로(여섯 줄).
- [ ] **Step 5: `line-format-span` 실패 시험** — 합성 문서:
  - "줄 안의 cm 은 format-ops": `BT /F1 10 Tf 100 700 Td (AB) Tj ET 1 0 0 1 0 0 cm BT /F1 10 Tf 112 700 Td (C) Tj ET` — 세 글자가 한 줄로 묶이는지 먼저 확인(`modelOf` 의 `lines.length === 1`), 아니면 같은 줄이 되도록 자리를 고친다.
  - "줄 안의 BDC/EMC 는 받는다": `BT /F1 10 Tf 100 700 Td /Span <</MCID 0>> BDC (AB) Tj EMC (C) Tj ET`.
  - "색: 줄 안 Td 는 받는다", "크기: 줄 안 Td 는 format-ops"(F6 — 과제 5 의 시험이지만 표를 여기서 함께 만든다).
  - "다른 줄 글자가 사이에 끼면 format-ops".
- [ ] **Step 6: 실패 확인 → 구현 → 통과.**
- [ ] **Step 7: `line-format-plan` 실패 시험(색)** — "한 Tj 줄의 색: 앞에 rg, 뒤에 0 g, 글자 코드 바이트는 그대로"(내용 문자열로 견준다: `textOf(applyPatches(c, patches))` 가 `"BT /F1 10 Tf 100 700 Td 1 0 0 rg (AB) Tj 0 g ET"` 꼴), "TJ 를 두 줄이 나눠 쓰면 가른다", "줄 안 1 0 0 rg 뒤에 새 색을 다시 적는다", "모드 1 은 format-mode", "모드 3 은 format-mode", "모드 4 는 받는다", "모드 2: 획 색도 새 색, 줄 뒤에 원래 획 색 되적기"(스펙 5.4 — I4), "모드 2 줄 안 RG 뒤에 새 획 색", "/Pattern 은 format-color".
- [ ] **Step 8: 실패 확인 → 구현 → 통과.**
- [ ] **Step 9: `line-format-verify` 실패 시험(F4)** — 잘못된 계획을 직접 넣는 여섯(안전 검사 표). 각 시험은 `verifyFormats` 에 C1·C2 읽기를 직접 주고 `{ ok: false, line }` 를 기대한다. 그리고 바른 색 계획은 `{ ok: true }`.
- [ ] **Step 10: 실패 확인 → 구현 → 통과.**
- [ ] **Step 11: `line-format-apply` 실패 시험** — "부분 스트림 끝에 있는 줄의 색: 줄 뒤 되적기가 부분 이음 바이트 경계에 들어가도 `writePageContent` 가 받고 결과가 같다"(`lineDoc` 의 스트림 여러 개 꼴 — 사전 검토 M7), "합성 대조(⑦)가 어긋나면 format-check"(합성 함수를 주입해 틀린 합성을 넣는다), "서식 없는 편집 목록은 applyLineEdits 와 같은 결과(같은 객체)", "색만 바꾼 편집: unchanged false, 갈래 [], 다른 줄 원점·채움 그대로, 합성 패치를 원본에 적용 = C2", "글도 바꾸고 색도 바꾼 편집: 새 글자까지 색이 걸린다", "서식이 거절된 편집은 글도 거절되고 다른 편집은 받아진다".
- [ ] **Step 12: 실패 확인 → 구현 → 통과.**
- [ ] **Step 13: 회귀** — `npm test`·`npm run typecheck` 0. (`computeLines` 는 아직 `applyLineEdits` 를 부른다 — 과제 6 이 바꾼다.)
- [ ] **Step 14: 커밋** — `기능: 4단계 B 서식 단계 뼈대·패치 합성·줄 색(과제 3)`.

로딩 상태: 엔진 순수 모듈이라 해당 없음.

---

## 과제 4: 흉내 굵게와 획 비율 재기

**Files:**
- Create: `scripts/verify/line-bold-measure.mjs`, `scripts/verify/line-bold-measure.test.mjs`
- Modify: `src/engine/line-format-plan.ts`(+ test), `src/engine/line-format-verify.ts`(+ test), `src/engine/line-format-apply.test.ts`, `src/engine/line-fill-color.ts`(+ test), `src/engine/line-limits.ts`

**먼저 읽는다:** 과제 3 이 만든 `line-format-*.ts` 전부(다시 읽는다 — 이 계획의 글이 아니라 커밋된 코드), `src/engine/line-paint.ts`, `scripts/verify/line-fixture.mjs`(`buildLineFixture` 의 `embedFont(…, { subset: true })`·`create`(fontkit) 쓰는 법), `scripts/verify/common.mjs`(`CHILD_LIMITS`), `scripts/verify/proc.mjs`(`runWatched`), `scripts/verify/line-checks-keep.mjs` 의 `boxPixels`(pdftoppm 결과 읽는 법), `src/app/font-manifest.ts`(굵게 판 파일 이름: `noto-sans-kr-700.*.otf`·`noto-serif-kr-700.*.otf` — 이름은 해시가 붙어 있으니 manifest 에서 읽는다).

**Interfaces:**
- Consumes: `planFormat`·`FormatInput`(과제 3), `Paint`·`INITIAL_PAINT`(과제 2), `strokeOpsOf`·`restoreStrokeOps`(과제 3), `ShowOp.tm`(line-glyphs.ts — 찍기 때의 글자 행렬).
- Produces:
  - `src/engine/line-limits.ts`: `BOLD_STROKE_EM`(Step 7 이 정한 값, 시작 0.03)·`BOLD_LINE_JOIN = 1`.
  - `planFormat` 이 `format.bold` 를 다룬다. 갈래에 `"bold"`.
  - `boldWidth(sizeText: number, tm: Matrix): number` — `BOLD_STROKE_EM × Tfs × √|det(Tm 의 2×2)|`(현재 사용자 공간의 글자 크기 — `w` 는 사용자 공간 단위다).
  - `scripts/verify/line-bold-measure.mjs`: `measureBold({ fontDir, outDir, candidates }) → { rows: { font, candidate, ratio }[], pick }`, CLI `node scripts/verify/line-bold-measure.mjs` → `verification-out/stage4b/bold.json`.

**규칙:**
- 거절(F5): 줄 글자 가운데 `state.mode !== 0` 이 있으면 `format-mode`, `paint.unknown` 이면 `format-ops`, `paint.strokeAlpha !== paint.fillAlpha`(null 포함)면 `format-mode`.
- 줄 앞(색 명령 다음, D7): 획 색 — 새 색이 있으면 `"{r} {g} {b} RG"`, 없으면 `strokeOpsOf(첫 글자 state.fill)` — 그리고 `"{w} w 1 j [] 0 d 2 Tr"`.
- 줄 안: 채움 명령 뒤마다(새 색이 **없을 때만** — 있으면 획 색은 줄 앞의 새 색 그대로) 그 채움과 같은 획 명령: 지금까지의 공간을 따라가며 `strokeOpsOf(그 명령이 만든 채움 지문)`. 줄 안 `Tf` 뒤마다 그 크기의 `"{w'} w"` — 크기 서식이 함께 있으면 **배율을 건 실제로 쓴 크기**로 셈한다(사전 검토 M9). 줄 안 획 명령(G·RG·K·CS·SC·SCN·w·J·j·M·d)은 `format-ops`(D7·D9 — `J`·`M` 포함, M16).
- 줄 끝 뒤(색 되적기 다음): `restoreStrokeOps(끝 글자 paint.stroke) + " {width} w {join} j {dash} d {mode} Tr"`(끝 글자의 `paint`·`state.mode` 원문).
- 끼워 넣는 명령의 차례는 하나로 고정한다(과제 5 의 크기까지): 앞 = `채움 → 획 색 → w j d Tr → Tf`, 뒤 = `채움 되적기 → 획 되적기 → w j d Tr 되적기 → Tf 되적기 → 펜 보정`.
- 확인(D10 ④): 굵게 줄 글자의 `state.mode === 2`, `paint.stroke` 가 기대 지문, ⑤ 줄 밖 글자의 `paint` 가 C1 과 같다(`Paint` 의 필드 견주기).
- 획 비율 재기(D20): 쪽 하나에 줄 넷 — 본고딕 보통 "가나다라 ABCabc"(12pt), 같은 글 본고딕 굵게, 본명조 보통, 본명조 굵게. 보통 줄마다 후보 비율로 굵게를 건 문서를 **엔진 함수로** 만든다(`modelOf` + `applyLineFormats` — 실제 쓰기 길을 잰다). `pdftoppm -r 300 -gray` 로 그려 줄 상자 안 잉크 화소(회색 < 128) 수를 센다. 비 = 흉내 굵게 잉크 ÷ 굵게 판 잉크. 두 글꼴 비의 평균이 1 에 가장 가까운 후보 → `pick`. 자식 프로세스는 `runWatched`·`CHILD_LIMITS`. 결과는 `verification-out/stage4b/bold.json`(커밋하지 않는다) — 수치는 과제 13 이 검증 문서에 옮긴다.
- PDF.js 와 poppler 가 글자 획 굵기를 같은 공간으로 해석하는지(`w` 가 사용자 공간인지)는 재기로 확인한다: 같은 문서를 PDF.js(`src/engine/test-support/pdfjs-raster.ts` — 화면과 같은 렌더러, 사전 검토 M8)로도 그려 후보마다 비를 함께 적고, 잉크 수가 poppler 와 10% 안인지 본다. 10% 를 넘으면 조정자에게 알리고 멈춘다(어느 해석이 맞는지 정해야 한다).

**Steps:**

- [ ] **Step 1: 실패 시험(엔진)** — `line-format-plan.test.ts`:

```ts
test("굵게: 앞에 같은 색 획·w·1 j·[] 0 d·2 Tr, 뒤에 원래 획·w·j·d·Tr, 글자 바이트는 그대로", async () => {
  const m = await model("0 0 1 rg (AB) Tj");
  const out = await formatted(m, 0, { bold: true });
  assert.equal(out, "BT /F1 10 Tf 100 700 Td 0 0 1 rg 0 0 1 RG 0.3 w 1 j [] 0 d 2 Tr (AB) Tj 0 G 1 w 0 j [] 0 d 0 Tr ET");
});
test("굵게: 모드 1 은 format-mode", …);
test("굵게: gs 의 LW 를 읽지 못하면 format-ops", …);
test("굵게: CA 0.5·ca 1 이면 format-mode", …);
test("굵게+색: 획 색은 새 색", …);
test("굵게: 줄 안 Tf 뒤에 그 크기의 w", …);
```

  `model`·`formatted` 는 이 시험 파일의 도우미(과제 3 에서 만든 것 — `modelOf` + `scanSpan` + `planFormat` + `applyPatches` + `textOf`). 기대 문자열의 수(0.3 = 0.03 × 10)는 `BOLD_STROKE_EM` 을 읽어 만든다(`fmt(BOLD_STROKE_EM * 10)`) — 값이 Step 7 에서 바뀌어도 시험이 따라간다. 색이 없는 줄의 "앞 채움 명령"은 없다(위 예의 첫 `0 0 1 rg` 는 원래 있던 명령이다. 색 서식이 없으므로 줄 뒤에 채움을 되적지 않는다 — 되적는 것은 획 색 `0 G`(초기 획 지문)·`w`·`j`·`d`·`Tr` 뿐).
  `line-format-verify.test.ts`: "굵게 줄 밖 글자의 w 가 바뀌면 실패(⑤)", "굵게 줄의 mode 가 2 가 아니면 실패(④)".

- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현** — 위 규칙. `line-format-plan.ts` 가 50줄 넘는 함수를 만들면 색·굵게를 `line-format-color.ts`·`line-format-bold.ts` 로 나눈다(파일 구조 표에 줄을 더하고 보고에 적는다).
- [ ] **Step 4: 통과 확인** + `line-format-apply.test.ts` 에 "굵게 편집: 갈래 ["bold"], 다른 줄의 paint·원점 그대로, 글이 원본과 같아도 unchanged false".
- [ ] **Step 5: 재기 스크립트 시험(실패)** — `line-bold-measure.test.mjs`: 잉크 셈 함수(`inkCount(pgmBytes, box)`)와 고르기 함수(`pickCandidate(rows)`)를 순수 함수로 시험(손으로 만든 PGM 바이트·행). 글꼴·pdftoppm 이 필요한 본 재기는 시험하지 않는다(CLI 로 돌린다).
- [ ] **Step 6: 실패 확인 → 구현 → 통과.**
- [ ] **Step 7: 재기 돌리기** — `node scripts/verify/line-bold-measure.mjs`. `pick` 이 0.03 이 아니면 `BOLD_STROKE_EM` 을 그 값으로 고치고 `npm test` 를 다시 돌린다. 출력의 후보별 비를 보고에 표로 적는다(과제 13 이 옮긴다).
- [ ] **Step 8: 회귀** — `npm test`·`npm run typecheck` 0.
- [ ] **Step 9: 커밋** — `기능: 4단계 B 흉내 굵게·획 비율 재기(과제 4)`. `verification-out/` 은 넣지 않는다.

---

## 과제 5: 줄 크기

**Files:**
- Create: `src/engine/line-format-size.ts`, `src/engine/line-format-size.test.ts`, `scripts/verify/line-size-probe.mjs`(+ `.test.mjs` — Step 0)
- Modify: `src/engine/line-format-plan.ts`(+ test), `src/engine/line-format-span.ts`(+ test), `src/engine/line-format-verify.ts`(+ test), `src/engine/line-format-apply.ts`(+ test)

**먼저 읽는다:** 과제 3·4 의 `line-format-*.ts`(다시), `src/engine/line-glyph-state.ts`(`advance(w, size, tc, tw, hScale, space)`·`adjustment` — 전진폭 셈의 꼴), `src/engine/line-verify.ts` 의 `overflows`(D11 이 같은 규칙을 쓴다 — `RIGHT`·`GROUP_EPS_PT`·`BASELINE_TOL_PT`), `src/engine/line-keep-syntax.ts` 의 `pdfName`, `src/engine/line-font.ts` 의 `LineFont.width(unit)`.

**Interfaces:**
- Consumes: 과제 3·4 의 계획·확인 함수, `Glyph.unit`·`Glyph.font`·`Glyph.state`·`Glyph.fontName`, `ShowOp.pieces` 의 숫자 조각(`ShowPiece` 의 `{ kind: "number", start, end, value }` — `src/engine/text-show.ts`), `exact`(content-ops.ts — A 가 원본 값 되적기에 쓰는 것).
- Produces:
  - `src/engine/line-format-size.ts`: `sizeCorrection(glyphs: readonly Glyph[], tjNumbers: readonly { value: number; size: number; hScale: number }[], k: number, end: { size: number; hScale: number }): number`(= N), `scaledTf(op: SpanOp, bytes: Uint8Array, k: number): Patch`(크기 피연산자 자리만 바꾸는 패치).
  - `planFormat` 이 `format.scale` 을 다룬다. 갈래에 `"shifted"`.
  - `src/engine/line-format-verify.ts`: `formatOverflows(model: PageModel, c2: PageRead, line: number, last: number): boolean`.

**규칙:**
- 거절(F6): `scanSpan` 의 `need.size` 가 참이면 Td·TD·Tm·T*·'·"·BT·ET·Tz 가 범위 안에 있으면 `format-ops`. 범위 안 찍기가 `'`·`"` 면 `format-ops`.
- 배율 k = `format.scale`. 앞: `"/{fontName} {exact(첫 글자 state.size × k)} Tf"`(이름은 `pdfName` 으로 — 글자의 `fontName` 은 자원 이름이다: 확인하고 쓴다). 줄 안 `Tf` 마다 크기 피연산자만 `exact(v × k)` 로 바꾼다(`scaledTf` — 피연산자 자리 `at[1]`). `exact` 가 유한 소수 표기를 보장하는지(지수 표기 금지) `content-ops.ts` 를 읽고 쓴다.
- 뒤: `"/{끝 글자 fontName} {exact(끝 글자 state.size)} Tf [{exact(N)}] TJ"` — 원래 크기는 **원본 값 그대로**(`fmt` 의 넷째 자리 반올림을 쓰면 줄 뒤 글자의 크기가 바뀐다 — 사전 검토 I1, 조정자 판정).
- N(F7): 셈에 쓰는 "늘어난 크기"는 `k·Tfs` 가 아니라 **실제로 쓴 문자열을 수로 다시 읽은 값** Tfs'ᵢ 다(Tfs'ᵢ − Tfsᵢ 를 (k−1)·Tfsᵢ 자리에). Δ = Σ(줄 글자 i) `(wᵢ/1000)·Tfsᵢ·(k−1)·Thᵢ` − Σ(줄 범위 안 TJ 숫자 j) `(nⱼ/1000)·Tfsⱼ·(k−1)·Thⱼ`. 펜 보정 `[N] TJ` 가 옮기는 거리 = −N/1000·Tfs_end·Th_end = −Δ → **N = Δ·1000 / (Tfs_end·Th_end)**. wᵢ 는 글자의 폭(`font.width(unit)`, 글리프 공간 1000 기준 — 확인하고 쓴다: Type3·세로는 A 가 막는다). Tc·Tw 는 크기와 무관해 Δ 에 들지 않는다. Th = `state.hScale`. Tfs_end·Th_end 가 0 이면 `format-ops`.
- 확인(D10): ② 줄 밖 원점 그대로(펜 보정이 틀리면 같은 BT 의 다음 글자가 어긋나 여기서 잡힌다), ③ 크기 줄은 **첫 글자 원점만** 같다, ④ 줄 글자의 `state.size` = **쓴 문자열을 다시 읽은 값**과 같다(정확히 같음 — 같은 문자열을 같은 해석기가 읽는다).
- 넘침(D11): `formatOverflows` — C2 의 끝 글자 `x + ax` 를 A 의 `overflows` 와 같은 축·문턱으로 원본의 같은 기준선 다음 줄 첫 글자·쪽 경계와 견준다. A 의 `overflows` 가 계획(`LinePlan`)에 묶여 있으면 그 속 셈을 `reachBeyond(before, line, reach)` 로 빼서 둘이 함께 쓴다(같은 셈을 두 번 적지 않는다).
- 판정: 크기 편집의 갈래 `"shifted"`, `overflow` 는 글 단계 overflow 와 `formatOverflows` 의 논리합.
- `Ts`(글자 올림)는 배율을 받지 않는다 — 위첨자가 섞인 줄은 키우면 올림 비율이 줄어든다. 한계로 과제 13 이 적는다(사전 검토 M11).

**Steps:**

- [ ] **Step 0: 크기 거절 비율 먼저 재기(사전 검토 I5 — 조정자 판정)** — 구현 전에, 표본(시험 문서 넷 + `samples/public/*.pdf`)의 쪽 내용을 **파싱만** 해서(엔진의 `modelOf` 꼴 읽기 + `scanSpan` 의 크기 규칙만 — 아직 없으면 이 단계용 작은 함수 `scripts/verify/line-size-probe.mjs` 로 `iterateContentOps` 를 걸어 줄 범위 안의 Td·TD·Tm·T*·'·"·BT·ET·Tz 를 센다) 고칠 수 있는 줄 가운데 크기가 `format-ops` 로 거절될 줄의 비율을 문서별·전체로 낸다. 문서마다 새 자식 프로세스(`runWatched`·`CHILD_LIMITS`), 표본은 실행하지 않는다, 무거운 다른 검증과 동시에 돌리지 않는다. 결과는 `verification-out/stage4b/size-probe.json` 과 보고에. **비율이 높아도 D8 의 거절 규칙은 바꾸지 않는다** — 수치를 보고하고, 크기 재설계(줄 안 `Td` tx 보정 등)는 그 측정을 근거로 조정자가 판정한다. 스크립트는 커밋한다(`scripts/verify/line-size-probe.mjs` + 순수 셈 시험).
- [ ] **Step 1: 실패 시험** — `line-format-size.test.ts`:

```ts
test("펜 보정: 글자 폭 합과 TJ 숫자의 늘어난 양", () => {
  // 크기 10, 장평 1, 글자 폭 600·600, 줄 안 TJ 숫자 −200, k = 1.5
  // Δ = (0.6·10·0.5)·2 − (−0.2·10·0.5) = 6 + 1 = 7 → N = 7·1000/(10·1) = 700
  assert.equal(sizeCorrection(twoGlyphs(600, 600, 10), [{ value: -200, size: 10, hScale: 1 }], 1.5, { size: 10, hScale: 1 }), 700);
});
```

  (`twoGlyphs` 는 시험 안의 작은 도우미 — `Glyph` 의 필요한 필드만 채운 객체. 실제 필드 이름은 `line-glyphs.ts` 를 읽고 맞춘다.)
  `line-format-plan.test.ts`: "반올림이 일어나는 크기(9.96264 × 1.2): 앞 Tf 는 exact 값, 뒤 되적기는 9.96264 그대로, 다음 줄 원점·크기 그대로"(I1), "크기 1.5: 앞 /F1 15 Tf, 뒤 /F1 10 Tf [N] TJ, 다음 줄 원점 그대로"(`modelOf` 두 줄 문서 — `BT /F1 10 Tf 100 700 Td (AB) Tj 0 -20 Td (CD) Tj ET` → 0 번 줄 크기, 1 번 줄의 원점이 C1 과 같음), "줄 안 Tf 는 배율", "줄 안 Td 는 format-ops", "ET/BT 를 걸친 줄은 format-ops".
  `line-format-verify.test.ts`: "펜 보정을 빼면 ② 가 잡는다"(계획에서 `[N] TJ` 만 지운 패치를 넣는다 — F7).
  `line-format-apply.test.ts`: "크기 편집: 갈래 shifted, 같은 기준선 오른쪽 줄을 넘으면 overflow".

- [ ] **Step 2: 실패 확인 → Step 3: 구현 → Step 4: 통과 확인.**
- [ ] **Step 5: 셋 함께** — `line-format-apply.test.ts` 에 "색·크기·굵게를 한 줄에: 앞뒤 명령 차례가 고정 차례, 다른 줄 원점·색·paint 그대로" 한 시험.
- [ ] **Step 6: 회귀** — `npm test`·`npm run typecheck` 0.
- [ ] **Step 7: 커밋** — `기능: 4단계 B 줄 크기(배율·펜 보정)(과제 5)`.

---

## 과제 6: 판정·줄 정보·저장·미리보기에 서식 잇기

**Files:**
- Modify: `src/engine/line-requests.ts`(+ test), `src/engine/line-apply.ts`(+ test), `src/engine/text-edit-write.ts`(+ test), `src/engine/build-notices.ts`(+ test), `src/app/download-text.ts`(+ test — 확인하고 쓴다: 내려받기 안내 문구가 `summaryLines` 에 `detail.lineEdits` 를 넘기는 곳), `src/engine/session.test.ts` 또는 `src/engine/page-preview.test.ts`(미리보기 길의 서식 시험 — 확인하고 쓴다: A 가 글 편집 미리보기를 시험한 파일)

**먼저 읽는다:** `src/engine/line-requests.ts`(전부), `src/engine/line-apply.ts` 의 `linePageInfo`·`ApplyResult`, `src/engine/text-edit-write.ts`(전부), `src/engine/build-notices.ts`, A 가 저장·미리보기의 글 편집을 시험한 파일(`grep -rln "line-edit-refused" src/engine/*.test.ts`).

**Interfaces:**
- Consumes: `applyLineFormats`(과제 3~5), `LineFormat`·`sameFormat`(과제 1).
- Produces:
  - `computeLines(lines, index, edits)` 가 `applyLineFormats(view.model, byLine(edits), relayoutLine)` 를 부른다(이름·시그니처 그대로).
  - `linePageInfo(model, edits, result, view)` — `edits` 의 원소가 `format?` 을 가질 수 있다. 받아진 편집마다 `result.ranges` 로 지금 상자를 셈하고(계획이 없는 서식만 편집 포함. `ranges` 가 없으면 — 서식 편집이 없는 쪽 — A 의 계획 길 그대로), `LineInfo.format` = 그 편집의 `format ?? null`, `LineInfo.fill` = 과제 2 의 원본 채움.
  - `LineWriteReport { edits; erased; shifted; bold }`, `NO_LINE_WRITES` 에 `bold: 0`, `LineEditCounts.bold` 실제 값.
- 검사 6 은 그대로 `sameVerdict` — 서식은 **입력**이라 견줄 것이 아니고, 갈래(`bold`·`shifted`)가 서식의 결과를 담는다(F9).

**규칙:**
- 편집 입력으로 옮기는 곳 셋(`text-edit-write.ts` 의 `infoOf`·`planTarget`, `line-flow.ts` 의 `toInput` — 마지막은 과제 8)이 모두 `format` 을 싣는다. 같은 변환을 두 파일에서 쓰게 되면 `src/core/line-edits.ts` 에 `toLineInput(e: LineEdit): LineEditInput` 을 두고 함께 쓴다(파일 분리 규칙 ⓐ — 프로토콜 타입을 core 에서 쓰지 않으려면 `{ line, print, text, format? }` 꼴의 구조 타입으로 돌려준다).
- `runLineJudge`: `unchanged` 는 엔진이 정한다(과제 3 — 서식이 있으면 거짓). `displaces` 는 그대로(`computeLines` 가 서식까지 셈한다).
- `runLineInfo`: 그대로 — `linePageInfo` 가 `format` 을 싣는다.
- 저장·미리보기: `writeLineEdits` 의 `changed`(실제로 바꾼 편집) = `ok && !unchanged` — 서식만 편집도 든다. `countInto` 는 `LINE_TAGS` 를 돌므로 `bold` 를 저절로 센다.
- 미리보기 응답의 줄 정보에도 `format`·`fill` 이 실린다(`infoOf` 가 `linePageInfo` 를 부른다).

**Steps:**

- [ ] **Step 1: 실패 시험**
  - `line-requests.test.ts`: "색만 판정: ok, 갈래 [], unchanged false", "굵게 판정: 갈래 [bold]", "글은 원본, 서식 없음: unchanged true(A 그대로)", "서식이 거절되면 그 까닭(format-mode)", "줄 정보: 색 편집 줄의 format·fill·지금 상자".
  - `text-edit-write.test.ts`(F9): "굵게 편집 저장: 쓴 내용에 2 Tr, 보고 bold 1", "판정 갈래에 bold 가 빠진 편집 값 → line-edit-refused(verify)", "서식 없는 편집만 있는 쪽은 A 와 같은 바이트"(A 시험의 기대 바이트를 그대로 다시 견준다).
  - 미리보기 시험: "서식 편집이 있는 쪽의 한 쪽 미리보기는 저장과 같은 패치를 쓴다"(A 의 같은 꼴 시험을 본뜬다).
  - `build-notices.test.ts`: "detail.lineEdits.bold".
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현** — 위 규칙.
- [ ] **Step 4: 통과 확인 + 회귀** — `npm test`·`npm run typecheck` 0.
- [ ] **Step 5: 커밋** — `기능: 4단계 B 서식을 판정·줄 정보·저장·미리보기에 잇기(과제 6)`.

로딩 상태: 엔진만 고친다 — 해당 없음.

---

## 과제 7: 줄 안 찾기와 쪽 단위 바꾸기 판정 요청

**Files:**
- Create: `src/core/line-find.ts`(+ test), `src/engine/line-replace.ts`(+ test)
- Modify: `src/engine/protocol.ts`, `src/engine/session.ts`, `src/engine/client.ts`(+ test), `src/engine/line-requests.ts`(`linesOf`·`checkEdits` 내보내기 — 지금은 내보내지 않는다)

**먼저 읽는다:** `src/core/find.ts`·`src/core/find-text.ts`(전부 — `prepareText`·`PreparedText.from/to/itemStarts`·`findInPrepared`·`Match.start/end` 의 `offset` 이 원래 문자열의 UTF-16 자리인지), `src/viewer/find-search.ts` 의 `MAX_FIND_MATCHES`, `src/engine/line-requests.ts`(전부 — `linesOf`·`checkEdits`·`byLine`·`computeLines`·`displaces`), `src/engine/line-group.ts`(`Line.units`·줄 글을 만드는 곳, 글자 상자 규칙 — A 의 D8·D9), `src/engine/session.ts` 의 요청 분기(239~243행 근처), `src/engine/client.ts` 의 `lineJudge`·`lineVia`.

**Interfaces:**
- Consumes: `prepareText`·`prepareQuery`·`findInPrepared`(core/find.ts), `computeLines`·`linePageInfo`, `cleanLineText`(core/text-input.ts), `sameVerdict`(core/line-edits.ts).
- Produces:
  - `src/core/line-find.ts`: `findInLine(text: string, query: string): (readonly [number, number])[]` — [시작, 끝) 은 `text` 의 UTF-16 자리, 겹치지 않음, 앞에서부터. `replaceInLine(text: string, places: readonly (readonly [number, number])[], replacement: string): string` — 오른쪽 곳부터 갈아 끼운다(D14).
  - 새 함수를 만들지 않는다: 줄 글은 `Line.units`(`src/engine/line-group.ts` — `{ kind: "glyph", k, text }`·`{ kind: "gap" }`)를 이은 것이므로, `line-replace.ts` 안의 지역 함수가 units 를 차례로 걸으며 단위마다의 UTF-16 길이(그 단위의 `text` 길이, gap 은 1)를 더해 [시작, 끝) → 글자 k 목록을 얻는다. `line-group.ts` 머리 주석대로 글자를 짚을 때는 units 로 한다(사전 검토 M12).
  - `src/engine/protocol.ts`:

```ts
/** [모두 바꾸기]·[바꾸기]의 쪽 하나(계획 D13~D15, D26) */
export interface LineReplaceRequestBody {
  readonly sourceId: string; readonly index: number; readonly rotation: number;
  readonly query: string; readonly replacement: string;
  readonly edits: readonly LineEditInput[];
  /** false = 곳만 찾는다(판정 없음 — [바꾸기]의 첫 걸음) */
  readonly judge: boolean;
  /** 이 곳 하나만 바꾼다([바꾸기]) */
  readonly only?: { readonly line: number; readonly start: number; readonly end: number };
}
export type ReplaceOutcome =
  | { readonly ok: true; readonly verdict: LineVerdict }
  | { readonly ok: false; readonly reason: LineRefusal; readonly block?: LineBlock; readonly char?: string };
export interface ReplacePlace {
  readonly line: number; readonly start: number; readonly end: number;
  readonly box: readonly [number, number, number, number];
  /** judge 가 false 면 없다 */
  readonly outcome?: ReplaceOutcome;
}
/** 받아들인 뒤의 그 쪽 편집 목록 전체(줄 번호 오름차순 — 기존 편집 포함, 판정 포함). judge 가 false 거나 바꿀 곳이 없으면 null */
export interface LineReplaceResult {
  readonly places: readonly ReplacePlace[];
  readonly edits: readonly (LineEditInput & { readonly verdict: LineVerdict })[] | null;
  readonly block: PageBlock | null;
  /** 쪽의 곳이 MAX_FIND_MATCHES 를 넘어 뒤를 버렸다 */
  readonly truncated: boolean;
}
```

    요청 합: `| ({ id: number; type: "line-replace" } & LineReplaceRequestBody)`, 응답 `type: "line-replace"; result: LineReplaceResult`.
  - `src/engine/client.ts`: `lineReplace(body: LineReplaceRequestBody, signal?: AbortSignal): Promise<LineReplaceResult>`(`lineVia` 와 같은 길).
  - `src/engine/line-replace.ts`: `runLineReplace(held: Held, req): Promise<SessionReply>`, 안의 `acceptLines(lines, index, base: LineEditInput[], wanted: Map<number, LineEditInput>): Promise<{ edits; outcomes: Map<number, ReplaceOutcome> }>`(D15).

**규칙:**
- 모양 검사: `query`·`replacement` 는 문자열, 길이 ≤ `LINE_TEXT_MAX`, `prepareQuery(query) !== ""`. `judge` 는 불리언. `only` 는 있으면 정수 셋(`start < end`). 어긋나면 `MALFORMED_REQUEST_TEXT`. 원본·쪽 번호는 `linesOf`(`line-requests.ts` 에서 내보낸다).
- 쪽 까닭: `view.duplicate` → `{ places: [], edits: null, block: "duplicate-page" }`, 모형 없음 → `"unreadable"`, 글자 없음 → `"no-text"`.
- 곳 찾기: `computeLines(edits)` → `linePageInfo` 의 줄마다 `findInLine(l.text, query)`. 곳 상자 = `Line.units` 로 짚은 그 범위 글자들의 상자(A 의 D9 규칙 — 기준선 아래 0.22em·위 0.88em, 가로는 원점~원점+전진) 합집합. 편집이 있는 줄은 C2(`result.after`)와 `result.ranges` 로, 없는 줄은 원본 모형으로. 가상의 공백만 든 범위면 이웃 글자 상자. 쪽의 곳 수 상한 `MAX_FIND_MATCHES`(넘는 곳은 버리고 `truncated: true`). `MAX_FIND_MATCHES` 가 `src/viewer/` 에 있어 엔진이 import 할 수 없으면 `src/core/limits.ts` 로 옮기고 viewer 는 그것을 다시 쓴다(숫자는 한 곳).
- 줄의 까닭: `l.block !== null` 인 줄의 곳은 `{ ok: false, reason: "blocked", block: l.block }`.
- 새 글: `cleanLineText(replaceInLine(l.text, 곳들, replacement))` — 잘리면(clipped) 그 줄 곳 모두 `too-long`. 새 글 = 지금 글이면 그 줄은 바꾸지 않는다(곳은 `{ ok: true, verdict: 지금 판정 또는 그대로 }`). 서식은 그 줄의 기존 편집 것을 가져간다(D14). 새 글이 ""(모두 지움)이면 서식을 뺀다(D1).
- 받아들이기(D15, F10): 빠른 길 → 아니면 줄 번호 차례 하나씩. "받아진다" = 그 편집의 결과가 `ok`. "기존 판정 그대로" = S 에서 ok 였던 편집마다 S' 에서도 ok 이고 `sameVerdict`. 새 편집이 거절이면 그 까닭(`glyph-missing` 이면 `char` 도), 새 편집은 받아지는데 기존을 깨면 `conflict`.
- 응답의 `edits`: 받아들인 S 의 편집마다 `{ line, print, text, format?, verdict }`(판정은 S 계산의 것 — 앱이 이것을 그대로 상태에 넣는다. 접힌 글 `text` 가 판정에 있으면 그 글로).
- 요청은 세션의 줄(tail)에서 다른 줄 요청처럼 차례로 돈다. 취소는 클라이언트의 `signal`(A 의 `lineJudge` 와 같다 — 진행 중 계산은 끝까지 돌고 답이 버려진다).

**Steps:**

- [ ] **Step 1: `line-find.test.ts` 실패 시험**

```ts
test("줄 안 찾기는 화면 찾기와 같이 접는다(대소문자·NFC·공백 묶음·가운뎃점)", () => {
  assert.deepEqual(findInLine("Hello  World", "o w"), [[4, 8]]);
  assert.deepEqual(findInLine("가나다 가나다", "나다"), [[1, 3], [5, 7]]);
  assert.deepEqual(findInLine("abc", ""), []);
});
test("오른쪽부터 갈아 끼운다", () => {
  assert.equal(replaceInLine("aXbXc", [[1, 2], [3, 4]], "YY"), "aYYbYYc");
});
```

  (첫 기대값의 자리는 `find-text.ts` 의 공백 접기 규칙을 읽고 맞춘다 — 공백 둘이 한 칸으로 접히면 원래 자리 [4, 8) 이 맞는지 `from`·`to` 로 확인.)
- [ ] **Step 2: 실패 확인 → 구현 → 통과.**
- [ ] **Step 3: `line-replace.test.ts` 실패 시험** — 합성 문서(찍힌 글자 "ABCD" 가 든 쪽 — `PRINTED` 꼴, `line-apply.test.ts` 를 본뜬다)와 세션(확인하고 쓴다 — A 가 `runLineJudge` 를 세션 단위로 시험한 도우미, 예: `src/engine/test-support/` 의 세션 도우미):
  - "곳만 찾기(judge false): 줄마다 곳·상자, 판정 없음".
  - "한 줄 두 곳은 함께 바뀌고 같은 판정".
  - "찍힌 적 없는 글자로 바꾸면 glyph-missing(char)".
  - "고칠 수 없는 줄의 곳은 blocked + block".
  - "한 TJ 를 나눠 쓰는 두 줄: 앞 줄을 먼저 받고 뒤 줄은 conflict"(A 의 D25 꼴 문서).
  - F10: "기존 편집의 판정을 바꾸는 새 편집은 conflict" — 손으로 만든 상황이 어렵다면 `acceptLines` 에 계산 함수를 주입할 수 있게(`compute` 매개변수) 하고 가짜 계산으로 시험한다.
  - "only: 그 곳 하나만 바꾼다".
  - "서식이 있는 줄을 바꾸면 서식을 가져간다".
- [ ] **Step 4: 실패 확인 → 구현 → 통과.**
- [ ] **Step 5: 클라이언트·세션** — `client.test.ts` 에 "lineReplace 가 요청을 보내고 결과를 준다, signal 로 끊으면 cancelled"(A 의 `lineJudge` 시험을 본뜬다). 실패 확인 → 구현 → 통과.
- [ ] **Step 6: 회귀** — `npm test`·`npm run typecheck` 0.
- [ ] **Step 7: 커밋** — `기능: 4단계 B 줄 안 찾기·쪽 단위 바꾸기 판정(line-replace)(과제 7)`.

---

## 과제 8: 앱의 서식 흐름·여러 쪽 한 칸(`line-set`)·N1·N3

**Files:**
- Create: `src/app/line-parts.ts`(+ test), `src/app/line-format-flow.ts`(+ test)
- Modify: `src/app/line-reduce.ts`(+ test), `src/app/line-flow.ts`(+ test), `src/app/wire-app.ts`, `src/core/line-edits.ts`(+ test — `setLineEdits`), `src/ui/LineEditor.tsx`(110행 근처 `lines.flow.revert(…)`)·`src/ui/LineMarkTip.tsx`(131행 근처) — `revert` 가 `Promise<void>` 가 되어 부르는 쪽이 `void` 로 받거나 기다린다(스피너는 과제 10)

**먼저 읽는다:** `src/app/line-reduce.ts`(전부), `src/app/line-flow.ts`(전부 — `toInput`·`finishLine`·`revert`·`sourcePageOf`·`lineVersion`·`notify`), `src/app/line-flow.test.ts`(가짜 엔진 꼴), `src/app/wire-app.ts` 의 `wireObjects`, `src/core/line-edits.ts` 의 `putLineEdit`·`dropLineEdit`·`setOwn`, `src/app/line-text.ts` 의 `LINE_TEXT`.

**Interfaces:**
- Consumes: `EngineClient` 의 `lineInfo`·`lineJudge`·`lineGlyphs`·`onRespawn`, `LineFormat`·`normalFormat`(과제 1), `isLineEdit`.
- Produces:
  - `src/core/line-edits.ts`: `setLineEdits(state: DocState, page: PageId, edits: readonly LineEdit[]): DocState` — 그 쪽 목록을 통째로(빈 목록이면 키를 뺀다). 꼴이 틀리면(isLineEdit·오름차순·중복) `RangeError`. 같은 내용이면 같은 상태 객체.
  - `src/app/line-reduce.ts`: `LineAction` 에 `| { readonly type: "line-set"; readonly changes: readonly { readonly page: PageId; readonly edits: readonly LineEdit[] }[]; readonly expected: DocState }`. 모든 쪽이 `lineEditablePage` 이고 꼴이 맞을 때만, 이력 한 칸(`withCommit`). 바뀐 쪽이 없으면 그대로. 바뀌지 않은 편집은 **기존 객체를 다시 쓴다**(일련번호가 그대로 — 그 쪽 미리보기 판이 쓸데없이 바뀌지 않게: 같은 줄·`sameLineEdit` 이면 기존 객체).
  - `src/app/line-flow.ts`:
    - `toInput(e)` 이 `format` 을 싣는다.
    - `finish(page, line, text, signal?, format?: LineFormat)` — 끝내기에 서식(입력 중 초안의 서식 — D21). 판정한 편집 값에 `format`.
    - `format(page, line: LineInfo, format: LineFormat | undefined, signal?): Promise<LineJudgement>` — 줄 층의 서식 바꾸기(D21): `line-format-flow.ts` 에 맡긴다.
    - `revert(page, line): Promise<void>` — D24.
    - `setMany(changes, expected): boolean` — `line-set` 을 보내고 받아졌는지.
    - `judge(page, line, text, signal?, format?: LineFormat)` — 미리 판정에 초안의 서식(과제 10 의 `useLineJudge` 가 넘긴다).
  - `src/app/line-format-flow.ts`: `applyFormat(ctx: FlowCtx, page: PageId, line: LineInfo, format: LineFormat | undefined, signal?: AbortSignal): Promise<LineJudgement>` — 지금 글(그 줄의 편집 글, 없으면 `line.text`) + 새 서식으로 판정 → 받아지면 `line-commit`(unchanged 면 `line-revert`). `FlowCtx` 는 `line-flow.ts` 가 이미 쓰는 내부 꼴이면 내보낸다(확인하고 쓴다).
  - `src/app/line-parts.ts`: `createLineParts({ store, engine }): { flow: LineFlow; infos: LineInfoStore; dispose(): void }` — `createLineInfoStore()`·`createLineFlow(…)`·`engine.onRespawn(() => flow.forgetGlyphs())`. `dispose` 는 리스너를 떼고 `flow.dispose()`.

**규칙:**
- `finish` 의 unchanged 판단은 엔진(D3)이 한다. 흐름 쪽에서 "글이 원본과 같으면" 따위로 서식을 버리지 않는다.
- `format()` 의 서식 값은 **그 줄의 기존 서식과 합친 정규형**을 화면이 만들어 넘긴다(바꾼 필드만 넘기면 다른 필드가 사라진다 — 흐름은 받은 값을 그대로 쓴다. 합치기는 과제 10 의 `line-format-view.ts`).
- 서식 판정 중 다른 판정과 겹치면 A 의 규칙 그대로(늦은 답은 `expected` 로 버린다 — STALE).
- **N3 / D24 — `revert`**:
  1. 남는 편집 R = 그 쪽 편집에서 그 줄을 뺀 것. R 이 비면 A 그대로 `line-revert`.
  2. 아니면 `engine.lineInfo(source, index, rotation, R.map(toInput))` → 줄 정보에서 R 의 줄마다 `verdict`. null(받아지지 않음)인 편집은 뺀다. 판정이 편집 값과 다르면(`sameVerdict` 거짓) 편집 값의 `verdict` 를 새 것으로(검사 6 이 서게).
  3. `setMany([{ page, edits: R' }], expected)` — 한 칸. 뺀 편집이 있으면 `LINE_TEXT.revertedWith(n)` = "원래대로 되돌렸습니다 — 함께 되돌린 줄 n개"(새 문구, `line-text.ts`), 없으면 `LINE_TEXT.reverted`.
  4. 엔진이 실패하면 A 처럼 `line-revert` 만 하고(사용자 동작은 막지 않는다) 그대로 둔다 — 저장 때 검사 6 이 그 줄을 알린다(N3 의 원래 결과와 같다).
  기다리는 동안 [원래대로] 단추는 즉시 `aria-disabled` + 단추 안 스피너(지연·유지) — 과제 10 이 화면에 단다.
- **N1 / D25**: `wire-app.ts` 의 `createLineInfoStore()`·`createLineFlow(…)`·`onRespawn` 세 줄을 `createLineParts` 한 줄로 바꾼다. 문서가 바뀔 때 비우는 곳(확인하고 쓴다 — `lineInfos` 를 쓰는 다른 줄)은 `parts.infos` 로.

**Steps:**

- [ ] **Step 1: 실패 시험**
  - `line-edits.test.ts`: "setLineEdits: 통째로 갈아 끼움·빈 목록은 키를 뺌·같은 내용이면 같은 객체·꼴이 틀리면 RangeError".
  - `line-reduce.test.ts`: "line-set: 두 쪽을 한 칸으로(실행 취소 한 번에 둘 다 돌아온다)", "expected 가 다르면 버린다", "고칠 수 없는 쪽이 하나라도 있으면 버린다", "바뀌지 않은 줄은 같은 편집 객체(일련번호 그대로)".
  - `line-flow.test.ts`: "finish 에 서식을 실으면 판정 요청의 edit.format", "format(): 줄 층의 서식 바꾸기 → line-commit 한 칸, 거절이면 상태 그대로", "revert: 남는 편집이 받아지지 않으면 함께 빼고 한 칸·알림", "revert: 판정이 바뀐 남는 편집은 값의 verdict 를 고친다", "revert: 엔진 실패면 그 줄만 되돌린다".
  - `line-parts.test.ts`(N1):

```ts
test("워커가 다시 뜨면 다음 준비가 찍힌 글자 집합을 다시 만든다", async () => {
  let respawn: () => void = () => {};
  let glyphCalls = 0;
  const { store, engine, page } = setupParts({
    onRespawn: (l: () => void) => ((respawn = l), () => {}),
    lineGlyphs: async () => (glyphCalls++, { next: 1, total: 1 }),
  });
  const { flow } = createLineParts({ store, engine });
  await flow.prepare(page, () => {});
  await flow.prepare(page, () => {});
  assert.equal(glyphCalls, 1); // 다 만든 원본은 다시 묻지 않는다
  respawn();
  await flow.prepare(page, () => {});
  assert.equal(glyphCalls, 2);
});
```

    `setupParts` 는 `line-flow.test.ts` 의 지역 `setup()`(19행 — 상태 창고·가짜 엔진·쪽을 만든다)을 본뜬 것이다. 두 시험 파일이 같은 꼴을 쓰게 되면 `setup()` 의 본체를 `src/app/test-support/line-flow-setup.ts` 로 빼서 둘이 함께 쓴다(그런 파일은 아직 없다 — `src/app/test-support/` 에는 `insert-fakes.ts`·`no-fonts.ts`·`object-fixtures.ts`·`open-doc.ts` 만 있다).
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: N1 의 변이 확인** — `src/app/line-parts.ts` 의 `onRespawn` 줄을 잠시 지우고 `node --test src/app/line-parts.test.ts` 가 실패하는지 본 뒤 되돌린다. 결과를 보고에 한 줄(과제 13 이 검증 문서에 옮긴다).
- [ ] **Step 5: 회귀** — `npm test`·`npm run typecheck` 0.
- [ ] **Step 6: 커밋** — `기능: 4단계 B 서식 흐름·여러 쪽 한 칸·되돌리기 연쇄·흐름 묶음(과제 8)`.

로딩 상태: 이 과제는 흐름만 — 화면 표시는 과제 10(서식 칸 묶음 스피너, [원래대로] 단추 스피너).

---

## 과제 9: 찾아 바꾸기 흐름(요약·적용·한 곳)

**Files:**
- Create: `src/core/line-replace-summary.ts`(+ test), `src/core/replace-pick.ts`(+ test), `src/app/replace-flow.ts`(+ test), `src/app/replace-text.ts`(+ test)
- Modify: `src/app/wire-app.ts`, `src/core/limits.ts`(`REPLACE_OVERLAP_MIN = 0.5`)

**먼저 읽는다:** `src/app/find-reduce.ts`(전부 — `FindState.matches`·`searchedPages`·`truncated`·`textPages`, 쪽 번호의 뜻: 보기 쪽 차례 0부터인지 확인하고 쓴다), `src/viewer/find-search.ts`(화면 찾기가 쪽마다 무엇을 셈하는지, 미리보기 쪽의 글을 쓰는 길), 과제 7 의 `client.lineReplace`·`LineReplaceResult`, 과제 8 의 `flow.setMany`, `src/app/line-flow.ts` 의 `sourcePageOf`, `src/core/line-edits.ts` 의 `lineEditsOn`·`lineEditablePage`.

**Interfaces:**
- Consumes: `engine.lineReplace`, `store`(`getState`·`dispatch`), `FindState`, `LineEdit`·`LINE_TAGS`.
- Produces:
  - `src/core/line-replace-summary.ts`:

```ts
export type ReplaceBucket =
  | "kept" | "shifted" | "erased"                // 받아짐: 그대로·자리 달라짐·지움(갈래 둘 이상이면 shifted > erased 차례로 하나)
  | "font" | "blocked" | "conflict" | "refused"  // 바꿀 수 없음: 글꼴 필요(glyph-missing)·고칠 수 없는 줄·함께 고칠 수 없음·그 밖의 거절
  | "unseen";                                    // 그 밖(D16)
export interface ReplacePageInput { readonly page: PageId; readonly screen: number; readonly result: LineReplaceResult }
export interface ReplaceSummary {
  readonly screenTotal: number;      // N(화면 찾기 결과)
  readonly accepted: number;         // M
  readonly buckets: Readonly<Record<ReplaceBucket, number>>;
  readonly extra: number;            // 엔진 곳이 화면보다 많은 쪽의 남는 수 합
  readonly truncated: boolean;
}
export function summarizeReplace(pages: readonly ReplacePageInput[]): ReplaceSummary;
export function replaceChanges(state: DocState, pages: readonly ReplacePageInput[]): { page: PageId; edits: LineEdit[] }[];
```

    `replaceChanges` 는 엔진이 준 쪽 편집 목록(`result.edits`)을 상태의 `LineEdit` 로(같은 줄·`sameLineEdit` 이면 기존 객체), 지금 목록과 같은 쪽은 뺀다. `LineReplaceResult.edits` 의 원소는 이미 편집 값 꼴(`{ line, print, text, format?, verdict }`)이고, 넣기 전에 `isLineEdit` 로 거른다(어긋나면 그 쪽 전체를 빼고 "refused" 로 — 엔진 잘못을 상태에 넣지 않는다).
  - `src/app/replace-flow.ts`:

```ts
export interface ReplaceFlow {
  /** [모두 바꾸기]의 요약: 화면 찾기에 일치가 있는 쪽마다 line-replace(judge). 진행은 쪽 n/N(단조 증가). 끊기면 cancelled 로 던진다 */
  summarize(query: string, replacement: string, onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<ReplacePlan>;
  /** 요약을 적용: 상태가 요약 때와 같으면 line-set 한 칸. "stale" 이면 넣지 않았다 */
  apply(plan: ReplacePlan): "applied" | "stale" | "empty";
  /** [바꾸기] 한 곳: 지금 강조 상자(층 px)와 쪽 → 곳 고르기(D18) → only 판정 → line-set 한 칸 */
  replaceOne(input: ReplaceOneInput, signal?: AbortSignal): Promise<ReplaceOneResult>;
}
export interface ReplacePlan { readonly expected: DocState; readonly pages: readonly ReplacePageInput[]; readonly summary: ReplaceSummary }
export interface ReplaceOneInput {
  readonly page: PageId; readonly query: string; readonly replacement: string;
  readonly highlight: readonly [number, number, number, number];         // 층 px
  readonly toLayer: (box: readonly [number, number, number, number]) => readonly [number, number, number, number]; // PDF 기본 좌표 → 층 px
}
export type ReplaceOneResult =
  | { readonly kind: "replaced"; readonly verdict: LineVerdict }
  | { readonly kind: "none" }                                             // 겹치는 엔진 곳 없음 — "이곳은 바꿀 수 없습니다"
  | { readonly kind: "refused"; readonly outcome: Extract<ReplaceOutcome, { ok: false }> }
  | { readonly kind: "stale" };
export function createReplaceFlow(deps: { store: AppStore; engine: Pick<EngineClient, "lineReplace">; flow: Pick<LineFlow, "setMany">; pick: typeof pickPlace }): ReplaceFlow;
```

    `pickPlace` 는 순수 셈이므로 **`src/core/replace-pick.ts`** 에 둔다(과제 9 가 만들고 과제 11 이 쓴다): `pickPlace(highlight: Box, places: readonly { box: Box }[], min = REPLACE_OVERLAP_MIN): number | null` — 겹친 넓이 ÷ 강조 넓이 ≥ min 인 곳 가운데 가장 큰 것의 색인(같으면 앞).
  - `src/app/replace-text.ts`: `REPLACE_TEXT`(아래 문구), `summaryText(s: ReplaceSummary): string[]`.

**규칙:**
- 찾기 상태(D29): `summarize` 는 부르는 쪽(과제 11 의 훅)이 찾기가 `done` 이고 `truncated` 가 아닐 때만 부른다. 흐름은 겹 방어로 `FindState.status !== "done" || truncated` 면 `{ kind: "not-ready" }` 오류를 던진다(시험 하나).
- 쪽 고르기(D16): 화면 찾기 상태의 일치를 보기 쪽마다 센다(`find.matches` 의 `page` — 보기 차례 색인 → `state.order[i]` 의 `PageId`). `lineEditablePage` 가 아닌 쪽(빈 쪽 등)의 일치는 "unseen" 으로 센다. 고른 쪽만 엔진에 묻는다. 쪽 차례로 하나씩(엔진 줄이 차례로 돈다 — 병렬로 보내지 않는다).
- 요청: `{ sourceId, index, rotation: 그 쪽의 상태 회전, query, replacement, edits: lineEditsOn(state, page).map(toInput), judge: true }`(`toInput` 은 과제 6 의 공유 함수).
- 진행(전역 규칙 6절): `onProgress(done, total)` 는 쪽 하나가 끝날 때마다, 단조 증가. 마지막 쪽이 끝나면 곧바로 요약을 돌려준다(100% 에 머무르지 않는다).
- 취소: `signal` 이 끊기면 다음 쪽을 묻지 않고 `cancelled` 를 던진다. 상태를 바꾸지 않는다.
- 적용(D17): `store.getState()` 의 지금 문서 상태가 `plan.expected` 가 아니면 `"stale"`. `replaceChanges` 가 비면 `"empty"`. 아니면 `flow.setMany(changes, plan.expected)` → `"applied"` 와 알림 `REPLACE_TEXT.applied(M)`.
- 한 곳(D18): ① `lineReplace({ …, judge: false })` 로 그 쪽 곳들 ② `pickPlace(highlight, places.map(toLayer))` → null 이면 `none` ③ 고른 곳으로 `lineReplace({ …, judge: true, only })` ④ 그 곳의 `outcome` 이 ok 면 `result.edits` 로 `setMany([{ page, edits }], expected)`(expected = ① 앞의 상태 — 그 사이 바뀌면 `stale`), 아니면 `refused`.
- 문구(`replace-text.ts`):
  - 머리: `찾기 결과 ${N}곳 가운데 바꿀 수 있는 곳 ${M}곳`
  - 받아짐: `그대로 n곳`, `자리 달라짐 n곳`, `지움 n곳`(0 이면 줄을 뺀다)
  - 바꿀 수 없음: `바꿀 수 없음 n곳 — 글꼴 필요 a곳, 고칠 수 없는 줄 b곳, 함께 고칠 수 없음 c곳, 그 밖의 까닭 d곳`(0 인 까닭은 뺀다)
  - 그 밖: `그 밖 n곳(줄을 넘는 일치·넣은 텍스트 상자 등 — 바꾸지 않습니다)`
  - 화면보다 많음: `화면 찾기에 보이지 않던 곳 n곳이 함께 바뀝니다`
  - 잘림: `찾기 결과가 많아 앞의 10,000곳까지만 보았습니다`(숫자는 상수에서)
  - 빈 결과: `바꿀 수 있는 곳이 없습니다`
  - 적용: `${M}곳을 바꿨습니다`, 한 곳: `바꿨습니다`, 못 바꿈: `이곳은 바꿀 수 없습니다`(스펙 5.5 그대로), 거절은 `refusalText`(A), stale: `문서가 바뀌어 다시 확인해야 합니다`, 취소: `바꾸기를 멈췄습니다`, 진행: `쪽 ${n}/${N} 확인 중`.

**Steps:**

- [ ] **Step 1: 실패 시험**
  - `line-replace-summary.test.ts`: "곳 단위 셈과 갈래 고르기(shifted > erased)", "그 밖 = 쪽마다 max(0, 화면 − 엔진)", "엔진이 많은 쪽은 extra", "replaceChanges: 같은 편집은 기존 객체, 바뀌지 않은 쪽은 뺀다, 꼴이 틀린 엔진 편집은 넣지 않는다".
  - `replace-pick.test.ts`(core): "절반 미만은 null", "가장 많이 겹치는 곳", "같으면 앞".
  - `replace-flow.test.ts`(가짜 엔진): "찾기가 searching 이거나 truncated 면 요약하지 않고 not-ready"(D29), "요약: 일치 있는 쪽만 묻고 진행이 1/2, 2/2", "취소하면 다음 쪽을 묻지 않고 상태 그대로", "적용: 한 칸(실행 취소 한 번에 모두 돌아온다)", "적용 전 상태가 바뀌면 stale", "한 곳: 겹치는 곳이 없으면 none", "한 곳: only 로 묻고 한 칸".
  - `replace-text.test.ts`: "요약 문구 — 0 인 줄은 빠진다".
- [ ] **Step 2: 실패 확인 → Step 3: 구현 → Step 4: 통과 확인.**
- [ ] **Step 5: 잇기** — `wire-app.ts` 가 `createReplaceFlow({ store, engine, flow: parts.flow, pick: pickPlace })` 를 만들어 화면에 넘긴다(넘기는 자리는 A 의 `lines` 를 넘긴 길 — `App.tsx` 의 `lines: { flow, infos, session, status }` 옆. 확인하고 쓴다).
- [ ] **Step 6: 회귀** — `npm test`·`npm run typecheck` 0.
- [ ] **Step 7: 커밋** — `기능: 4단계 B 찾아 바꾸기 흐름(요약·적용·한 곳)(과제 9)`.

---

## 과제 10: 서식 화면 — 속성 패널 묶음·줄 층 키·입력 모습·표시선

**Files:**
- Create: `src/ui/PanelNumberRow.tsx`, `src/ui/LineFormatRows.tsx`, `src/ui/LineFormatRows.css`, `src/ui/line-format-view.ts`(+ test)
- Modify: `src/ui/TextProps.tsx`, `src/ui/PropertiesPanel.tsx`, `src/ui/line-session.ts`(+ test), `src/ui/line-layer-keys.ts`(+ test), `src/ui/LineLayer.tsx`, `src/ui/line-marks.ts`(+ test), `src/ui/LineLayer.css`, `src/ui/useLineEditorEvents.ts`, `src/ui/line-finish.ts`(+ test), `src/ui/LineEditor.tsx`, `src/ui/LineMarkTip.tsx`, `src/ui/useLineJudge.ts`

**먼저 읽는다:** `src/ui/TextProps.tsx`(지역 `NumberRow`·`TextStyleEditor` 의 `ColorField` 쓰는 법), `src/ui/ColorField.tsx`(`ColorFieldProps`), `src/ui/PropertiesPanel.tsx`(언제 무엇을 그리는지 — `LineEditsSummary` 를 그리는 조건), `src/ui/usePanelFocus.ts`, `src/ui/line-session.ts`(전부 — `LineDraft`·스냅숏·`patch`), `src/ui/line-layer-keys.ts`, `src/ui/LineLayer.tsx`, `src/ui/line-marks.ts`(`MarkStyle`·`lineMarks`·`markStrokes`), `src/ui/useLineEditorEvents.ts` 의 `useLineOutside`, `src/ui/line-finish.ts`, `src/ui/LineEditor.tsx`, `src/ui/useLineJudge.ts`(미리 판정이 흐름에 무엇을 넘기는지), `src/ui/line-font-pick.ts`(A 의 D21 — 굵게 판 열쇠), `src/core/objects.ts` 의 `fontSizeRangePt`, `src/ui/LineEditButton.tsx`·`LineMarkTip.tsx`([원래대로] 단추).

**Interfaces:**
- Consumes: `flow.format`·`flow.finish(…, format)`·`flow.judge(…, format)`·`flow.revert`(비동기 — 과제 8), `LineInfo.fill`·`format`·`size`(과제 2·6), `normalFormat`(과제 1), `ColorField`, `useDelayGate`, `Spinner`.
- Produces:
  - `src/ui/PanelNumberRow.tsx`: `TextProps.tsx` 의 `NumberRow` 를 그대로 옮긴 `PanelNumberRow`(props 이름 그대로). `TextProps.tsx` 는 import 해 쓴다.
  - `src/ui/line-format-view.ts`:

```ts
export interface LineFormatView {
  readonly color: Color | null;          // 지금 색(format.color ?? line.fill)
  readonly sizePt: number;               // 지금 크기 = line.size × (format.scale ?? 1)
  readonly bold: boolean;
  readonly sizeRange: readonly [number, number]; // fontSizeRangePt(userUnit)
  readonly blocked: string | null;       // 서식 칸을 막는 까닭(줄 block 문구, 줄 전부 지움 등)
}
export function lineFormatView(line: LineInfo, draft: LineFormat | undefined, userUnit: number): LineFormatView;
/** 바꾼 필드 하나를 기존 서식에 합친 정규형(크기는 pt → 원본 기준 배율 — D2) */
export function mergeFormat(line: LineInfo, base: LineFormat | undefined, change: { color?: Color | null; sizePt?: number; bold?: boolean }): LineFormat | undefined;
```

  - `src/ui/LineFormatRows.tsx`: props `{ line: LineInfo; format: LineFormat | undefined; userUnit: number; busy: boolean; onChange(next: LineFormat | undefined): void; announce; focusKey }`. 뿌리 `<fieldset data-line-format aria-busy={busy}>` + `<legend>줄 서식</legend>`, 색(`ColorField` — `onChange(c, live)` 에서 live 는 버리고 `onPickerEnd`·끝난 값만 `onChange`), 크기(`PanelNumberRow` — 단위 pt, 범위 `sizeRange`), 굵게(`<button aria-pressed>` "굵게"), 칸 옆 스피너(`useDelayGate(busy)`). 굵게 아래 작은 글 "굵게는 획을 더해 표현합니다"(스펙 3.2 의 뜻 — 갈래 문구와 같은 말).
  - `src/ui/line-session.ts`: `LineDraft.format?: LineFormat`, `patch` 가 받는다. 스냅숏 시험 갱신.
  - `src/ui/line-layer-keys.ts`: `LineKeyAction` 에 `{ kind: "format"; line: number }` — 키 `p`·`P`(수정 키 없이, 고칠 수 있는 줄일 때만).
  - `src/ui/line-marks.ts`: `MarkStyle = "dotted" | "dashed" | "solid"`, `bold` → `"solid"`(차례 dashed → dotted → solid — D23).

**규칙:**
- 패널에 보이는 때(D21): ① 줄 층에 포커스가 있고 포커스 줄이 `block === null`·글이 "" 아님 ② 입력 중(초안이 있음). 개체가 선택돼 있으면 개체 속성이 먼저다(3단계의 "포커스가 있는 곳이 대상을 정한다") — 줄 층에 포커스가 있으면 개체 선택이 없다는 것을 확인하고 쓴다.
- 줄 층에서 바꿈: `onChange(next)` → 칸 묶음 `busy` 즉시(칸 `aria-disabled`) → `flow.format(page, line, next)` → 받아지면 알림(A 의 판정 문구 — `verdictLines`), 거절이면 묶음 아래 `role="status"` 문구(`refusalText`)와 묶음 그대로. 실패(던짐)면 "고치지 못했습니다" + [다시 시도].
- 입력 중 바꿈: `session.patch({ format: next })` → A 의 미리 판정(300ms 멈춤)이 서식을 함께 싣는다(`useLineJudge` 가 `draft.format` 을 흐름의 `judge` 에 넘기게 — 흐름의 `judge(page, line, text, signal, format?)` 에 매개변수를 더한다. 과제 8 의 Interfaces 에 이 매개변수를 더해 구현한다). 끝내기는 `flow.finish(…, draft.format)`.
- `line-finish.ts` 의 1번("글이 원래 글과 같으면 그냥 닫는다")은 "**글과 서식이** 지금 값과 같으면"으로(`sameFormat`).
- `useLineOutside`(D22): pointerdown(캡처)과 focusout(`relatedTarget`) 두 사건의 `inside(t)` 에 `t.closest("[data-line-format]") !== null` 을 더한다.
- 입력 중 패널 포커스(D22, 사전 검토 I7): `LineFormatRows` 에 `drafting: boolean` prop. 참이면 굵게 토글·크기 증감 단추·색 견본 단추의 `onPointerDown` 에서 `e.preventDefault()`(포커스가 입력 칸에 남는다 — 누르기는 `onClick` 으로 그대로 동작). 크기 숫자 칸·색 고르기 창처럼 포커스를 받아야 하는 칸은 값을 확정(Enter·blur)하거나 창이 닫힐 때(`onPickerEnd`) 입력 칸으로 포커스를 돌려보낸다(입력 칸 요소는 줄 세션의 포커스 요청 — `line-focus-request.ts` — 으로 찾는다). 묶음 안 `Esc` 는 입력 중이면 입력 칸으로(초안은 그대로), 줄 층에서 왔으면 그 줄 단추로. 이 규칙의 순수 부분("누르기 전 포커스를 어디에 둘지", "Esc 의 목적지")은 `line-format-view.ts` 에 함수로 두고 시험한다.
- 줄 층 `P`(D22): `LineLayer` 가 `{ kind: "format" }` 을 받으면 서식 묶음의 첫 칸으로 포커스(묶음에 `focusKey` — `usePanelFocus` 와 같은 꼴의 요청이 있으면 그것을, 없으면 `document.querySelector("[data-line-format] input, [data-line-format] button")`). 묶음 안 `Esc` → 그 줄의 줄 층 단추로 포커스(줄 층의 포커스 요청 — `line-focus-request.ts`).
- 입력 모습(D28): `LineEditor` 의 글 칸 style 에 `color`, `fontSize × scale`, 굵게면 `line-font-pick.ts` 가 고른 글꼴의 `-700` 판이 받아져 있으면 그 family, 아니면 `fontWeight: 700`. 가리개·너비 셈(`editorWidth`)은 크기를 반영한 글자 크기로.
- [원래대로]가 이제 비동기(과제 8): 단추는 누르는 즉시 `aria-disabled`, 단추 안 스피너(지연·유지, 단추 크기 유지).
- 표시선: `lineMarks` 가 `bold` → `"solid"`, 이름(`label`)은 `verdictLines` 그대로(굵게 문구가 들어간다). CSS 의 선 모양 표에 `solid`(LineLayer.css — 기존 dotted·dashed 규칙 옆).
- 접근성: 묶음은 `fieldset`·`legend`, 굵게 토글은 `aria-pressed`, 크기 칸은 범위를 `aria-describedby` 로, 묶음 바쁨은 `aria-busy`, 결과 알림은 `role="status"`. 스피너는 `prefers-reduced-motion` 에서 돌지 않는다(Spinner 가 이미 그렇게 하는지 확인하고 쓴다).

**Steps:**

- [ ] **Step 1: 실패 시험**
  - `line-format-view.test.ts`: "지금 크기 = 원본 × 배율", "크기 pt → 원본 기준 배율로 합침, 원본과 같은 pt 면 scale 이 빠진다", "색을 원래 채움과 같은 색으로 고르면 color 가 빠진다(정규형)", "줄 전부 지움·고칠 수 없는 줄은 blocked 문구".
  - `line-layer-keys.test.ts`: "P 는 고칠 수 있는 줄에서 format, 고칠 수 없는 줄에서 null".
  - `line-marks.test.ts`: "bold 는 solid, 셋 다면 dashed·dotted·solid 차례".
  - `line-session.test.ts`: "초안의 format 이 patch 로 바뀌고 스냅숏에 남는다".
  - `line-finish.test.ts`: "글은 같고 서식이 다르면 닫지 않고 끝내기 흐름을 탄다".
  - `line-format-view.test.ts`(I7): "입력 중 토글 누르기는 포커스를 입력 칸에 둔다", "입력 중 Esc 의 목적지 = 입력 칸, 줄 층에서 온 Esc = 줄 단추".
- [ ] **Step 2: 실패 확인 → Step 3: 구현(순수 함수) → Step 4: 통과.**
- [ ] **Step 5: 컴포넌트** — `PanelNumberRow` 옮기기(동작 그대로 — 3단계 시험 통과로 확인), `LineFormatRows`, `PropertiesPanel` 연결, `LineEditor`·`LineLayer`·`useLineOutside`·[원래대로] 단추. 컴포넌트는 시험 러너가 DOM 을 그리지 않으므로(확인하고 쓴다 — 기존 `*.tsx` 시험 유무) 순수 함수로 뺀 셈만 시험하고, 화면은 Step 6 에서 본다.
- [ ] **Step 6: 브라우저 확인(Playwright — 자기 새 탭, about:blank 에서 시작, 탭을 닫지 않는다, 포트 5183)** — `npm run dev -- --port 5183 --strictPort` 로 띄우고 `spike/out/` 이 아닌 커밋된 시험 문서(확인하고 쓴다 — A 의 브라우저 확인이 쓴 문서, `docs/verification/stage4a.md` 6절)를 연다:
  1. F2 → 줄 층 → ↓ → `P` → 색 칸에서 색을 고르고 Enter → 상태 알림·미리보기의 줄 색이 바뀐다 → `Esc` 로 줄 층에 돌아온다.
  2. 같은 줄에서 굵게 토글 → 표시선 실선, 이름에 "굵게는 획을 더해 표현했습니다".
  3. 크기 칸에 원래보다 큰 pt → 파선·"자리 달라짐".
  4. 두 번 눌러 입력 → 패널의 굵게를 마우스로 누름 → 입력 칸이 닫히지 않고 **포커스가 입력 칸에 남은 채**(`document.activeElement` 확인) 칸 글이 굵게 보인다 → 크기 칸에 숫자를 치고 Enter → 포커스가 입력 칸으로 돌아온다 → 패널 안에서 Esc → 입력 칸으로(초안 그대로) → 입력 칸에서 Enter → 글·서식이 한 칸.
  5. Ctrl/⌘+Z 세 번 → 차례로 돌아온다.
  6. 콘솔 오류 0, 같은 출처 밖 요청 0(`browser_network_requests`).
  결과를 보고에 짧게.
- [ ] **Step 7: 회귀** — `npm test`·`npm run typecheck` 0.
- [ ] **Step 8: 커밋** — `기능: 4단계 B 서식 화면(속성 패널·줄 층 P·입력 모습·실선 표시)(과제 10)`.

로딩 상태 보고(예): "서식 칸 묶음 → 묶음 옆 스피너(행위 확인, 컨트롤 — 지연·유지) / [원래대로] → 단추 안 스피너(행위 확인) / 입력 중 서식 → A 의 판정 자리 스피너(기존 자리)".

---

## 과제 11: 찾기 창의 바꾸기 — 칸·단추·요약 자리·단축키

**Files:**
- Create: `src/ui/ReplaceRow.tsx`, `src/ui/ReplaceRow.css`, `src/ui/ReplaceSummary.tsx`, `src/ui/useReplace.ts`(+ 순수 부분 `src/ui/replace-state.ts` + test)
- Modify: `src/app/find-reduce.ts`(+ test), `src/app/shortcuts.ts`(+ test), `src/ui/useShortcuts.ts`(alt 맞추기 — 확인하고 쓴다: 판별 함수 `shortcutDecision` 이 있는 파일), `src/ui/FindBar.tsx`, `src/ui/Editor.tsx`, `src/viewer/find-highlights.ts`(필요하면 `currentRectsOf`)

**먼저 읽는다:** `src/ui/FindBar.tsx`(전부), `src/app/find-reduce.ts`(전부 — `FIND_TYPES` satisfies, `refind`), `src/app/shortcuts.ts`(전부)와 그 판별 함수, `src/ui/Editor.tsx` 의 `findKey`·`useEditorKeys`, `src/viewer/find-highlights.ts`(`currentRangeOf` 가 무엇을 돌려주는지), `src/ui/line-hit.ts` 의 `lineRect`(PDF 상자 → 층 px — 그 행렬을 어디서 얻는지), 과제 9 의 `ReplaceFlow`.

**Interfaces:**
- Consumes: `ReplaceFlow`(과제 9), `pickPlace`(core), `currentRangeOf(page)`, `ProgressBar`, `Spinner`, `useDelayGate`, `toolbarButtonProps`.
- Produces:
  - `src/app/find-reduce.ts`: `FindState.replace: boolean`(바꾸기 줄이 보이는가), `FindState.replacement: string`, 동작 `{ type: "find-replace-open" }`(찾기 창을 열고 바꾸기 줄을 보인다, 포커스는 바꿀 말 칸), `{ type: "find-replacement"; replacement: string }`. `find-close` 는 `replace` 를 거짓으로.
  - `src/app/shortcuts.ts`: `ShortcutAction` 에 `"replace"`. `ShortcutDef.alt?: boolean`. **`modifierMatches(e, platform)` 를 `modifierMatches(e, platform, def)` 로 바꿔** "`def.alt === true` 면 `e.altKey` 가 참이어야, 아니면 지금처럼 거짓이어야"(지금은 `altKey` 면 늘 거짓). `matchShortcut` 이 줄마다 이 판별을 부르게 고친다(지금은 `key` 를 쓸 수 있으면 `keys` 로만 맞춘다 — 그 차례는 그대로 두고, ⌥ 때 바뀐 `key`("ƒ" 등)는 그 줄의 `keys` 에 넣어 맞춘다. `codes` 로 맞추는 갈래를 새로 만들지는 Step 0 의 실제 키 사건을 보고 정한다). 줄 둘: `{ action: "replace", keys: ["h", "H"], codes: ["KeyH"], shift: false, hint: "H", platform: "other", inTextEntry: true }`, `{ action: "replace", keys: ["f", "F", "ƒ"], codes: ["KeyF"], shift: false, alt: true, hint: "⌥F", platform: "mac", inTextEntry: true }`(D19 — ⌥ 를 누르면 `key` 가 다른 글자가 될 수 있어 `codes` 로 맞춘다).
  - `src/app/find-reduce.ts`(D30): `FindState.resume: { page: number; start: ItemPos } | null`, 동작 `{ type: "find-resume"; page; start }`. 찾기 끝(`status` → `"done"`) 전이에서 `resume` 이 있으면 `current` = (쪽, 시작) 차례로 `resume` 이상인 첫 일치(없으면 0, 일치가 없으면 null), `resume = null`. `find-move` 는 `resume` 을 지운다.
  - `src/ui/replace-state.ts`: 바꾸기 줄의 상태기(`idle → summarizing(done, total) → summary(plan) → applied | stale | error | cancelled`, 한 곳의 `busy`)와 그 전이 — 순수 함수(시험).

**규칙:**
- 찾기 창(FindBar) 아래 바꾸기 줄(`replace` 가 참일 때): `<input aria-label="바꿀 말">`, [바꾸기], [모두 바꾸기]. 찾을 말이 비었거나 찾기 결과가 0 이면 두 단추 `aria-disabled`. 찾기 창의 [바꾸기 보이기] 토글 단추(▾)를 찾기 줄 끝에 두어 마우스로도 연다.
- [모두 바꾸기]와 찾기 상태(D29): 찾기가 `searching` 이면 누를 수 있고, 요약 자리에 "찾기가 끝나면 확인합니다" + [취소]를 두었다가 `done` 이 되면 요약을 시작한다. `truncated` 면 단추 `aria-disabled` + 까닭(`aria-describedby`·상태 알림).
- [모두 바꾸기] → 요약 자리(`ReplaceSummary`, 찾기 창 바로 아래, `role="region"` `aria-label="모두 바꾸기 요약"`):
  - 요약 중: `ProgressBar label="바꿀 곳 확인" value={done} max={total} detail={"쪽 n/N 확인 중"}` + [취소], 자리에 `aria-busy="true"`. 진행률 바는 지연 없이 즉시.
  - 요약: `summaryText` 줄들 + [바꾸기 적용](M = 0 이면 `aria-disabled`) + [닫기]. 포커스는 요약 머리(제목 `tabIndex=-1`)로 옮겨 낭독되게.
  - 빈 결과: "바꿀 수 있는 곳이 없습니다" + [닫기].
  - 오류: "바꿀 곳을 확인하지 못했습니다" + [다시 시도] + [닫기].
  - stale: 문구 + [다시 확인](같은 말로 다시 요약).
  - 적용되면 요약 자리를 닫고 `role="status"` 로 "n곳을 바꿨습니다". 포커스는 찾기 입력으로.
  - 쿼리·바꿀 말을 바꾸면 열린 요약은 버린다(다시 [모두 바꾸기]).
- [바꾸기] 한 곳(D18): 지금 강조가 없으면(찾기 결과의 current 가 null) `aria-disabled`. 누르면 단추 즉시 `aria-disabled`·단추 안 스피너(지연·유지, 단추 너비 고정). 강조 상자 = `currentRangeOf(page).getClientRects()` 의 합집합을 줄 층 요소의 `getBoundingClientRect()` 기준 px 로(확인하고 쓴다: 줄 층이 그 쪽에 붙어 있는 요소와 `lineRect` 의 행렬). `toLayer` 는 `lineRect` 와 같은 행렬. 결과: replaced → "바꿨습니다" 알림, 찾기는 다음 일치로 — `find-move` 를 보내지 않고 `find-resume { page, start: 바꾼 일치의 start }` 를 보낸다(D30: `line-set` 의 `withCommit` 이 `refind` 로 다시 찾기를 시작하므로, 다시 찾기가 끝난 뒤 리듀서가 다음 일치를 고른다), none → "이곳은 바꿀 수 없습니다", refused → `refusalText`, stale → 문구.
- 단축키(D19): `Editor.tsx` 의 키 분기에 `action === "replace"` → `onFind({ type: "find-replace-open" })`. 제목(title) 표기는 플랫폼별 `hint`.
- 화면 문구는 `replace-text.ts`(과제 9)만 쓴다.

**Steps:**

- [ ] **Step 0: 실제 키 사건 찍기(사전 검토 M19·I8)** — 개발 서버(5183)를 띄우고 Playwright(자기 새 탭, about:blank 에서 시작, 탭을 닫지 않는다)로 빈 페이지에 `keydown` 기록기(`key`·`code`·`altKey`·`metaKey`·`ctrlKey`·`defaultPrevented`)를 단 뒤 ⌥⌘F·⌘H·Ctrl+H 를 보낸다. Playwright 가 보내는 사건은 OS 단축키(⌘H 가리기)를 거치지 않으므로, mac 에서는 **사람 확인 한 줄**(실제 Chrome 에서 ⌥⌘F 가 페이지에 오는지)을 보고에 남긴다. ⌥⌘F 가 오지 않으면 멈추고 조정자에게 알린다(D19). 찍은 `key` 값으로 줄의 `keys` 를 정한다.
- [ ] **Step 1: 실패 시험**
  - `find-reduce.test.ts`: "find-replace-open 은 창을 열고 replace 참", "find-close 는 replace 거짓", "find-replacement 는 글만 바꾼다(검색을 다시 하지 않는다)", "find-resume 뒤 다시 찾기가 끝나면 그 자리 다음 일치가 current", "그 사이 find-move 가 오면 resume 을 버린다", "다음 일치가 없으면 첫 일치"(D30).
  - `shortcuts.test.ts`(기존 판별 시험 파일 — 확인하고 쓴다): "다른 플랫폼 Ctrl+H → replace", "mac ⌥⌘F(code KeyF, key ƒ) → replace", "mac ⌘F(Alt 없음) → find 그대로", "mac ⌘H 는 아무것도 아니다", "Ctrl+Alt+F(다른 플랫폼) 는 find 가 아니다", **회귀: `SHORTCUTS` 의 기존 줄 모두를 돌며 같은 키에 Alt 를 더하면 맞지 않는다**(`alt` 가 없는 줄 — I8).
  - `replace-state.test.ts` 에 "찾기 중 [모두 바꾸기] → 기다림 → done 이면 요약 시작", "truncated 면 시작하지 않음"(D29).
  - `replace-state.test.ts`: 상태 전이 전부(진행 단조 증가, 취소, stale, 빈 결과).
- [ ] **Step 2: 실패 확인 → Step 3: 구현 → Step 4: 통과.**
- [ ] **Step 5: 컴포넌트·잇기** — `ReplaceRow`·`ReplaceSummary`·`useReplace`(흐름과 상태기를 잇는 훅 — `AbortController` 하나, 언마운트·찾기 닫기 때 끊는다), `FindBar`·`Editor` 연결.
- [ ] **Step 6: 브라우저 확인(Playwright 규칙 그대로)** — 커밋된 시험 문서에서:
  1. 키보드만: Ctrl+H(이 PC 가 mac 이면 ⌥⌘F — 둘 다 해 본다: 플랫폼이 아닌 쪽은 아무 일도 없어야 한다) → 찾을 말·바꿀 말 → Tab 으로 [모두 바꾸기] → Enter → 진행률 바 → 요약 → [바꾸기 적용] → 알림 → Ctrl/⌘+Z 한 번에 모두 돌아온다.
  2. [취소]: 큰 문서에서 요약 중 취소 → 상태 그대로.
  3. [바꾸기] 한 곳: 다음 일치로 옮겨 가며 두 번.
  4. 찍힌 적 없는 글자로 바꾸기 → 요약의 "글꼴 필요".
  5. 콘솔 오류 0, 같은 출처 밖 요청 0.
  ⌥⌘F 가 페이지에 오지 않으면 멈추고 조정자에게 알린다(D19 의 "틀리면").
- [ ] **Step 7: 회귀** — `npm test`·`npm run typecheck` 0.
- [ ] **Step 8: 커밋** — `기능: 4단계 B 찾기 창의 바꾸기·모두 바꾸기 요약·단축키(과제 11)`.

로딩 상태 보고: "[모두 바꾸기] 요약 → 요약 자리 진행률 바(쪽 n/N — 총량을 안다, 사용자가 시작) + [취소] / [바꾸기] → 단추 안 스피너(행위 확인) / 적용 → 표시 없음(동기 상태 바꾸기 — 뒤의 쪽 미리보기는 3단계 표시)".

---

## 과제 12: B 검증 — 서식·찾아 바꾸기 기준, 성능, 안전 검사 변이, N2

**Files:**
- Create: `scripts/verify/line-criteria-b.mjs`(+ `.test.mjs`), `scripts/verify/line-pen-color.mjs`(+ `.test.mjs`), `scripts/verify/line-picks-b.mjs`(+ `.test.mjs`)
- Modify: `scripts/verify/line-child.mjs`, `scripts/verify/line-run.mjs`(편집 입력에 `format`), `scripts/verify/line-report.mjs`(+ test — B 기준 줄), `scripts/verify-line-edits.mjs`(보고서 자리 `verification-out/stage4b`), `scripts/perf-stage4.mjs`(+ 100곳), `scripts/verify/line-fixture.mjs`(바꾸기 100곳 문서), `docs/verification/stage4a.md`(3절 N2 만)

**먼저 읽는다:** `scripts/verify-line-edits.mjs`·`scripts/verify/line-child.mjs`·`line-run.mjs`·`line-picks.mjs`·`line-criteria.mjs`·`line-criteria2.mjs`·`line-checks-keep.mjs`·`line-checks-flow.mjs`·`line-checks-erase.mjs`·`line-pen.mjs`·`line-report.mjs`(전부 — A 의 검증 틀과 표본 규칙), `scripts/perf-stage4.mjs`, `docs/verification/stage4a.md`(전부 — 특히 1절의 명령·3절의 표·5절), `.superpowers/sdd/2026-12-21-stage4a-line-edit/` 의 `task-7-review.md`(42행 근처 — N2 의 변이 목록), 설치본 `node_modules/pdfjs-dist/legacy/build/pdf.mjs` 의 `OPS` 번호표(채움 색 연산자: `setFillGray`·`setFillRGBColor`·`setFillCMYKColor`·`setFillColor`·`setFillColorN`·`setFillColorSpace` — 워커가 무엇으로 바꿔 보내는지)와 `pdf.worker.mjs` 의 색 변환(채움 색이 연산자 목록에 어떤 꼴로 실리는지 — 확인하고 쓴다).

**Interfaces:**
- Consumes: 엔진 세션(`scripts/verify/object-session.mjs` 의 `engineSession`), `penPages`·`penOrigins`·`compareOrigins`(line-pen.mjs), `checkOutsidePixels`(line-checks-keep.mjs), `checkScreenEqualsSave`·`checkOtherPages`·`pdfjsTexts`(line-checks-flow.mjs), `checkNoOrphanContent`(line-checks-erase.mjs), `findInPage`·`prepareQuery`(src/core/find.ts — 화면 찾기 셈을 Node 에서 PDF.js 글로).
- Produces:
  - `scripts/verify/line-pen-color.mjs`: `penColors(pdfBytes, pageIndex, password) → { x, y, fill }[]`(글자 원점마다 채움색 `#rrggbb` — line-pen.mjs 와 **같은 걷기**에 채움색만 더한 것. 엔진 코드를 쓰지 않는다), `compareColors(before, after, { map, expect })`.
  - `scripts/verify/line-picks-b.mjs`: `pickFormat(pageInfo, seed) → { color: Edit[]; bold: Edit[]; size: Edit[] }`(문서당 각 10줄, 쪽당 3줄 — A 의 `LIMITS` 꼴), `pickQuery(pageInfo, printed) → { query, replacement } | null`(엔진 줄 글에서 두 번 이상 나오는 2~4자 낱말 가운데, 바꿀 말의 모든 글자가 그 문서에 찍힌 것과 하나라도 안 찍힌 것 — 둘을 고른다: 받아지는 길과 "글꼴 필요" 길).
  - `scripts/verify/line-criteria-b.mjs`: `colorCriterion`·`boldCriterion`·`sizeCriterion`·`replaceCriterion`·`findDiffRecord`·`revertProbe`(N3).

**기준과 스크립트(스펙 8.1 의 B, 묶음 표시 없는 기준의 B 기능 적용):**

| 기준 | 묶음 | 판정 | 함수 |
|---|---|---|---|
| 1 B(색만 — 원점·줄 밖 색) | F-color | 모든 글자 원점 0pt(`ORIGIN_TOL` 1e-3), 편집 줄 밖 글자의 채움색 그대로·편집 줄 글자는 새 색(`penColors`), 두 렌더러의 편집 상자 밖 화소 같음 | `colorCriterion` |
| 1 이 실패하면 | — | 스펙 8.1-1 끝: "색 편집이 통과하지 못하면 '자리 달라짐'으로 표시하도록 스펙을 고친다" — 실패 건을 모아 조정자에게(스펙은 고치지 않는다) | — |
| 3(닿지 않는 내용 없음) | F-*, P | 서식·바꾸기 저장 파일에서 `checkNoOrphanContent` | 기존 |
| 4(읽히는 글) | F-*, P | 서식 편집은 글이 그대로(PDF.js·pdftotext 가 원본과 같은 글), 바꾸기는 A 의 규칙 그대로 | 기존 `flowChecks` |
| 5(화면 = 저장) | F-*, P | 한 쪽 미리보기 두 길과 저장의 화소 | 기존 `flowChecks` |
| 6(다른 쪽 불변) | F-*, P | 기존 `checkOtherPages` | 기존 |
| 7(거절 비율) | F-*, P | 서식 까닭(format-*)별·바꾸기 까닭별 비율 — 기록. **크기의 format-ops 비율**(D8·지적 4)과 **굵게의 format-ops·format-mode 비율**(D7)을 따로 적는다 | `sizeCriterion`·`boldCriterion` |
| 굵게 자리 | F-bold | 굵게는 원점을 바꾸지 않는다 — 모든 원점 0pt(엔진의 D10 ③ 을 따로 짠 읽기로) | `boldCriterion` |
| 크기 밀기 | F-size | 같은 줄 첫 글자 원점 그대로, 다른 줄 원점 0pt, 밀린 끝 = 원본 폭 × k 와 0.1pt 안(A 의 7 "뒤 글자 밀기"와 같은 허용) | `sizeCriterion` |
| 10(암호 문서) | F-color | 암호 문서 한 건 이상에서 1 B 와 3, 다시 걸린 암호 | 기존 `cryptCriterion` 꼴 |
| 11(키보드 — B) | 브라우저 | 과제 10·11 의 Step 6 을 한 흐름으로 다시: 서식 셋·[바꾸기]·[모두 바꾸기]·실행 취소·내려받기, 콘솔 오류 0·같은 출처 밖 요청 0 | Playwright |
| 12(재서 기록 — B) | P | 문서 **전체 쪽**에서 화면 찾기 셈(PDF.js 글 + `findInPage`)과 엔진 곳 셈(`line-replace` judge false)의 차이 — 쪽별·문서별, 많은 쪽/적은 쪽 | `findDiffRecord` |
| N3 | — | 받아진 편집이 둘 이상인 쪽에서 하나씩 빼고 남는 편집으로 `line-info` → 판정이 null 이 되는 수 | `revertProbe` |

**규칙:**
- 표본과 처리 규칙은 A 그대로: 시험 문서 넷 + fixture + `samples/public/*.pdf`, 문서마다 새 자식 프로세스(`runWatched`·`CHILD_LIMITS`), 신뢰하지 않는 표본 — 실행하지 않는다, Python 은 `-I`. 무거운 검증은 **하나씩**(verify:lines → verify:objects → verify → perf:stage4). 출력은 `verification-out/stage4b/`(커밋하지 않는다).
- B 기준은 A 기준과 같은 자식에서 돈다(문서를 두 번 열지 않는다). A 기준의 결과가 바뀌면 안 된다 — A 끝의 70/70 과 비교해 보고한다.
- 화면 찾기 셈(12)은 앱의 찾기 모듈(`src/core/find.ts`)을 PDF.js `getTextContent` 의 `str`·`hasEOL` 로 돌린다(앱의 `page-text-cache.ts` 가 쓰는 것과 같은 두 필드 — 확인하고 쓴다).
- **성능(8.2, D16)** — `perf-stage4.mjs` 에 `replaceAll`:
  - 문서: `line-fixture.mjs` 에 `buildReplaceFixture()`(쪽 10, 쪽마다 줄 10, 줄마다 찾을 말 하나 — 100곳, 바꿀 말은 찍힌 글자로) + 표본 가운데 엔진 곳이 100 이상인 문서(있으면).
  - 요약 = 일치 있는 쪽마다 `line-replace`(judge) 를 차례로 부른 합(쪽 줄 정보를 처음 읽는 시간 포함 — 문서를 연 직후). 목표 3초.
  - 적용 = 상태에 `line-set` 을 넣는 리듀서 시간 + 지금 쪽 한 장 미리보기(`preview` 요청 — A 의 "끝낸 뒤 결과까지"와 같은 셈). 목표 3초.
  - 브라우저 몫: Playwright 로 [모두 바꾸기] 누름 → 요약이 보일 때까지, [바꾸기 적용] → 알림·지금 쪽 미리보기가 그려질 때까지. `verification-out/stage4b/browser.json`.
  - 넘으면 고치거나(쪽 병렬은 하지 않는다 — 엔진 줄이 하나다. 먼저 D15 의 빠른 길이 몇 번 실패했는지 본다) 사실대로 적는다(8.2 머리말).
  - **느린 길**: `buildReplaceFixture` 의 변형 하나 — 쪽마다 기존 편집 하나와 한 TJ 를 나눠 쓰는 곳을 몇 개 두어 D15 의 빠른 길이 실패하게 한 문서 — 로 느린 길(줄마다 한 번 계산)의 요약 시간을 잰다(사전 검토 M15). 느린 길이 목표를 넘으면, 줄을 반씩 넣어 보는 이분(실패한 반만 다시 나누기)으로 계산 수를 줄이는 길을 `stage4b.md` 7절에 대안으로 적는다(이번에 구현하지 않는다 — 조정자 판정).
  - **문서 전체 요약 시간**(D16 다시 판단용 — 사전 검토 I6): 같은 문서들에서 화면 일치 유무와 관계없이 모든 원본 쪽에 `line-replace`(judge)를 부른 합도 잰다(쪽 수별). 이 수치와 D16 범위의 시간을 나란히 보고하고, D16 을 유지할지는 조정자가 판정한다.
  - 판정 엔진 몫(A 의 6.5ms·18.3ms)과 [원래대로]의 D24 추가 시간(중앙값)도 함께 잰다.
- **안전 검사 변이(8.1-9)**: 이 계획의 「안전 검사 ↔ 과제·시험」 표의 F1~F10 마다 검토자가 그 검사를 지운(또는 늘 통과시키는) 코드로 그 시험이 실패하는지 확인한다. 이 과제의 구현자는 변이를 돌릴 명령과 지울 줄을 표로 만들어 두고(`docs/verification/stage4b.md` 의 초안 표), 검토자 칸은 비운다 — 검토자가 채운다.
- **N2**: `docs/verification/stage4a.md` 3절의 "1 폭(누적)"·"1 폭(낱말 간격)" 줄 — A 의 과제 7 검토가 돌린 변이(누적 검사를 `keepable` 에서 뺌, `widthDiff` 에서 Tw 항을 뺌 — 지금 코드에서 그 자리를 찾아 확인하고 쓴다)를 다시 돌려 실패하는 시험 이름을 적는다. 검토자 칸은 이번 과제의 검토자가 채운다("기록 없음"을 고친다).
- 사람 확인(8.1-13·14): `stage4b.md` 에 Chrome 내장 뷰어·macOS 미리보기·Acrobat 에서 색·굵게·크기 편집 파일을 볼 절차와 빈 결과 칸.

**Steps:**

- [ ] **Step 1: 실패 시험** — `line-pen-color.test.mjs`: 손으로 만든 문서(pdf-lib — `1 0 0 rg (A) Tj 0 g (B) Tj`)에서 `penColors` 가 `[#ff0000, #000000]`, `compareColors` 가 바뀐 글자를 잡는다. `line-picks-b.test.mjs`: 같은 씨앗이면 같은 고르기, 상한 지킴, `pickQuery` 가 찍힌 글자 기준으로 두 쪽을 고른다. `line-criteria-b.test.mjs`: 판정 함수의 꼴(통과·실패·기록 행) — 엔진을 부르지 않는 부분. `line-report.test.mjs`: B 기준 줄이 보고서에 들고, 종료 코드 판정에 B 의 통과 기준(1 B·3·5·6·10·크기 밀기)이 든다.
- [ ] **Step 2: 실패 확인 → Step 3: 구현 → Step 4: 통과.**
- [ ] **Step 5: fixture 만 먼저** — `npm run verify:lines -- --fixtures-only` → 통과 기준 실패 0. 실패하면 멈추고 원인을 적는다(엔진 고침은 해당 과제로 돌아간다 — 조정자에게).
- [ ] **Step 6: 전체(하나씩)** — `npm run verify:lines` → `npm run verify:objects` → `npm run verify` → `npm run perf:stage4`(+ 브라우저 몫). 각 명령의 걸린 시간·최대 RSS·결과 줄을 보고에 그대로.
- [ ] **Step 7: 키보드 흐름(기준 11 B)** — Playwright 규칙대로, 결과를 `verification-out/stage4b/keyboard.json` 과 보고에.
- [ ] **Step 8: N2 변이 다시 돌리기** — 두 변이를 하나씩 넣고 `npm test` 실패 시험 이름을 적은 뒤 되돌린다(`git diff` 가 비었는지 확인). `stage4a.md` 3절의 두 줄에 결과(검토자 칸 빼고)를 적는다.
- [ ] **Step 9: 회귀** — `npm test`·`npm run typecheck` 0, `npm run build` 성공, 첫 화면 JS 크기(`firstScreenJs`)를 A 끝(1,157,064B)과 견줘 적는다.
- [ ] **Step 10: 커밋** — 스크립트·시험·`stage4a.md` 만(`verification-out/` 금지). `검증: 4단계 B 서식·찾아 바꾸기 기준·성능·N2(과제 12)`.

---

## 과제 13: 문서 — B 검증 문서·README·C 에 넘길 것

**Files:**
- Create: `docs/verification/stage4b.md`
- Modify: `README.md`, `docs/stage4-notes.md`

**먼저 읽는다:** `docs/verification/stage4a.md`(구조 — 1 무엇을·명령과 결과, 2 통과 기준, 3 안전 검사, 4 재서 기록, 5 성능, 6 사람 확인, 7 한계), `docs/stage4-notes.md`(A→B 절의 꼴), `README.md`(4단계 A 절), 과제 4·8·12 의 보고와 `verification-out/stage4b/` 의 결과 파일.

**쓰는 것:**
- `docs/verification/stage4b.md` — A 와 같은 일곱 절:
  1. 무엇을 검증했나, 실행한 명령과 결과(과제 12 의 명령·시간·RSS·결과 줄 그대로).
  2. 통과 기준(8.1 의 B·묶음 표시 없는 기준의 B 기능): 표 — 기준·묶음·건수·결과·실패 건의 까닭.
  3. 안전 검사(F1~F10) 표 — 지키는 곳·시험·변이 명령·검토자 칸(검토자가 채운 값 그대로). N1 의 변이 결과(과제 8 Step 4).
  4. 재서 기록: 굵게 획 비율 재기(과제 4 의 후보별 비·고른 값·PDF.js 와 poppler 의 차), 크기 거절 비율의 사전 측정(과제 5 Step 0), 서식 거절 비율(까닭별, 크기의 format-ops, 색의 모드 2·6 획 상태 모름), 바꾸기 거절 비율(까닭별), 화면 찾기 ↔ 엔진 곳 차이(8.1-12 B), N3 probe 결과(일어난 수·D24 의 연쇄가 실제로 몇 번 돌았는지).
  5. 성능: [모두 바꾸기] 100곳 요약·적용(Node·브라우저), 느린 길 요약, 문서 전체 요약(D16 판단 근거), 판정 엔진 몫, [원래대로] 추가 시간, 첫 화면 JS.
  6. 사람 확인: 8.1-13·14 의 절차와 빈 결과 칸(색·굵게·크기 파일 각각).
  7. 한계: 줄 전체 서식만, 크기는 줄 안 자리 명령이 있으면 거절(비율), 크기는 `Ts`(글자 올림)를 키우지 않는다, 색은 채움이 있는 모드(0·2·4·6)만, 굵게는 흉내(획) — 굵은 판 글꼴이 아니다, 화면 찾기에 일치가 없는 쪽은 [모두 바꾸기]가 보지 않는다(D16), mac 의 바꾸기 단축키(D19), 입력 중 키보드 서식 없음(D22).
- `README.md` — 4단계 절에 B: 줄 서식(색·크기·흉내 굵게 — 어디서·어떻게, 키보드 `F2` → `P`), 찾아 바꾸기(Ctrl+H / mac ⌥⌘F, 요약·적용·한 곳), 표시선(실선 = 흉내 굵게), 한계 요약. 절대 경로·계정명 없이.
- `docs/stage4-notes.md` — 새 절 「4단계 B 를 마치며 — C 에 넘길 것」:
  - 편집 값에 글꼴 선택 필드를 더할 때 고칠 곳(이번에 `format` 을 더하며 고친 목록 — `isLineEdit`·`sameLineEdit`·`toLineInput`·`isEdit`·`LINE_TAGS`·`LINE_TAG_TEXT`·`SUMMARY_ORDER`·`LineWriteReport`·`LineEditCounts`·`lineMarks` 의 선 모양·`replaceChanges`).
  - 서식 단계 뒤에 C 의 새 조각 글자가 오면 차례(글 → 새 글자 → 서식?)와 `composePatches` 를 세 단계에 쓰는 법.
  - "바꿀 수 없음(글꼴 필요)"으로 센 수(과제 12) — C 가 붙으면 줄어들 몫.
  - 이중선·물결 표시선이 남아 있다(D23).
  - [모두 바꾸기]의 쪽 범위(D16)와 그 비용, 엔진 줄 하나의 차례 처리.
  - 과제 12 의 남은 숙제(넘은 성능 목표·사람 확인 칸).

**Steps:**

- [ ] **Step 1: 쓰기** — 수치는 보고·결과 파일에서 옮기고, 옮기지 못한 칸은 "확인하지 못함"으로 비워 둔다(지어내지 않는다).
- [ ] **Step 2: 확인** — `grep -nE "/Users/|@[a-z0-9.-]+\.[a-z]{2,}" docs/verification/stage4b.md README.md docs/stage4-notes.md` → 0줄(절대 경로·이메일 없음). 문서 안 상대 경로가 실제로 있는지 `ls` 로.
- [ ] **Step 3: 커밋** — `문서: 4단계 B 검증·README·C 에 넘길 것(과제 13)`.

---

## 스펙 요구 ↔ 과제

| 스펙 | 요구 | 과제 |
|---|---|---|
| 2.1 B | 줄 전체 색·크기·굵게 | 3·4·5·10 |
| 2.1 B | 찾기 창 [바꾸기]·[모두 바꾸기], 적용 전 요약 | 7·9·11 |
| 2.3 | 찍힌 적 없는 글자 → "바꿀 수 없음(글꼴 필요)" | 7(`glyph-missing`)·9(`font` 갈래) |
| 3.2 B | 흉내 굵게 갈래·문구, 색만 = 그대로, 크기 = 자리 달라짐 | 1·4·5 |
| 4 | 편집에 줄 서식(선택), 서식만 편집은 남는다, [모두 바꾸기] 한 칸, 두 걸음 | 1·3(unchanged)·8·9 |
| 4 | 저장·미리보기에서 다시 계산한 갈래 = 편집 값(검사 6) | 6 |
| 5.3 | 갈래마다 선 모양, 내려받기 요약 갈래별 | 1·6·10 |
| 5.4 | 색: 앞에서 바꾸고 원래 채움 지문을 되적음, 원점 유지, 여러 색 → 모두 새 색, 채움+획 글자는 획 색도(D6), 무늬·획만·보이지 않음 거절 | 2·3 |
| 5.4 | 크기: 배율, 첫 글자 크기 기준, 비율 유지, 다시 놓기, [4, 400]pt(거절 비율 사전 측정 — 과제 5 Step 0) | 2·5·10 |
| 5.4 | 굵게: 같은 색 획, 크기 비례, 굵은 판과 견줘 기록, 획·잘라내기·보이지 않음 거절 | 4·12·13 |
| 5.4 | 줄 층에서 고르거나 입력 중일 때 속성 패널 | 10 |
| 5.5 | 바꿀 곳은 엔진이 줄의 지금 글에서, 같은 접기 모듈, 한 줄 안만 | 7 |
| 5.5 | "찾기 결과 N곳 가운데 바꿀 수 있는 곳 M곳", 까닭별, 그 밖 | 9·11 |
| 5.5 | [바꾸기] 겹침 절반, "이곳은 바꿀 수 없습니다" | 9·11 |
| 5.5 | 상한 10,000, 진행률 바(쪽)·취소 | 7·9·11 |
| 5.5 | Ctrl+H(mac ⌥⌘F) | 11 |
| 5.5 | N 의 기준이 되는 화면 찾기가 끝나기 전·잘린 경우(D29), [바꾸기] 뒤 다음 일치(D30) | 9·11 |
| 5.6 B | [모두 바꾸기] 요약·적용 진행률 바·취소 | 9·11 |
| 6.2 | 검사마다 그것만 잡는 시험 | 3·4·5·6·7(F1~F10)·12 |
| 8.1-1 B | 색만 편집 — 원점·줄 밖 색 | 12 |
| 8.1-3·4·5·6·10 | 묶음 표시 없는 기준의 B 기능 적용 | 12 |
| 8.1-11 B | 키보드만으로 서식·찾아 바꾸기 | 10·11·12 |
| 8.1-12 B | 화면 찾기 수 ↔ 엔진 일치 수 기록 | 12·13 |
| 8.2 | [모두 바꾸기] 100곳 요약·적용 3초(느린 길·문서 전체 시간도) | 12 |
| 10-5·10-14 | 줄 전체만·획 굵게·표시, 3단계 텍스트 상자는 바꾸지 않음 | 3~5·7(쪽 내용의 줄만 본다) |
| 넘긴 것 N1·N2·N3 | wire-app 의 onRespawn 시험, stage4a 3절 검토자 칸, 되돌리기 뒤 남은 편집 | 8·12·8(D24)+12(probe) |

## 스펙에 대한 지적

스펙은 고치지 않는다 — 조정자가 판단한다. 이 계획은 아래처럼 읽고 진행한다.

1. **⌘H 는 macOS 가 갖는다(5.5 "Ctrl+H 로 연다")**: mac 의 ⌘H 는 앱 가리기라 페이지가 키를 받지 못한다. mac 은 ⌥⌘F(D19). 스펙 문구를 "Ctrl+H(mac ⌥⌘F)"로 고칠지 조정자가 정한다.
2. **크기 배율의 기준(5.4 "줄 첫 글자의 지금 크기")**: "지금"이 앞선 배율이 걸린 크기면 배율이 곱으로 쌓여 4장의 "원본 → 지금 글" 상태 원칙과 어긋난다. 원본 크기를 기준으로 했다(D2).
3. **색의 렌더 모드(5.4 "획만·보이지 않음인 글은 색을 받지 않는다")**: 스펙대로 한다(사전 검토 I4 조정자 판정 — 스펙이 이긴다). 채움+획(모드 2·6) 글자는 채움만 바꾸면 획이 옛 색으로 남으므로, **획 색도 새 색으로 바꾸고 되적는다**(D6 — D7 의 획 장치를 쓴다). 스펙이 쓰지 않은 세부(획 색도 바꿈, 획 상태를 모르면 `format-ops`)를 적어 두는 것이지 스펙과 어긋나는 것은 아니다.
4. **크기와 줄 안 자리 명령(5.4 크기 "다시 놓기")**: 낱말·글자마다 `Td`·`Tm` 으로 놓은 줄은 자리 명령의 거리가 글자 크기와 무관해 키우면 겹치거나 벌어진다. 이런 줄은 `format-ops` 로 거절한다(D8). 표본에서 이 비율이 높으면 "크기"가 많은 문서에서 쓸 수 없게 된다 — 과제 12 가 재고, 그 비율은 **과제 5 의 첫 단계(Step 0)** 가 구현 전에 잰다(사전 검토 I5). 비율이 높아도 거절 규칙은 유지하고 수치를 보고서에 적으며, 크기 재설계(줄 안 `Td` 의 tx 에 누적 Δ 를 더해 다시 적기, A 의 다시 놓기로 처리하기 등)는 그 측정을 근거로 **조정자가 판정한다**. **가장 무거운 지적이다**(기능 하나의 쓸모가 표본 비율에 달렸다).
5. **입력 중 서식과 "칸 밖 누르기 = 끝내기"(5.1·5.4)**: 패널을 누르면 A 의 규칙상 입력이 끝난다. 서식 묶음을 안쪽으로 보고, 입력 중 단추 누르기는 포커스를 입력 칸에 둔다(D22 — pointerdown `preventDefault`, 패널 안 Esc 는 입력 칸으로). 입력 칸에서 Tab 은 끝내기라 키보드 서식은 줄 층 길(`P`)로만 한다 — 8.1-11 은 이 길로 선다.
6. **[모두 바꾸기]의 범위(5.5 "엔진이 쪽마다")와 8.2 의 3초**: A 실측으로 쪽 줄 정보 첫 읽기는 중앙값 6.6ms·p95 54.6ms(`docs/verification/stage4a.md` 5절)라, 문서 전체를 보는 비용은 쪽 수와 쪽마다 바꾸기 판정에 달려 있다. 화면 찾기 결과가 "N곳"의 기준이므로 그 쪽들만 본다(D16). 과제 12 가 문서 전체 요약 시간도 재고, 그 수치로 조정자가 D16 을 다시 판정한다(사전 검토 I6). 화면 찾기가 놓친 쪽의 일치는 바꾸지 않고, 그 수는 8.1-12 로 기록한다.
7. **"적용 3초"의 끝점(8.2)**: 끝점이 정해지지 않았다. "상태에 넣기 + 지금 쪽 미리보기가 그려질 때까지"로 잰다(과제 12). 다른 쪽의 미리보기는 보일 때 그려진다.
8. **8.1-1 B 의 "줄 밖 글자의 색" 판정 도구**: 따로 짠 읽기(line-pen)는 원점만 읽는다. 색도 같은 걷기로 읽는 `line-pen-color.mjs` 를 더한다(과제 12) — 스펙 8.1-1 의 "자기 비교 금지"를 색에도 적용한 해석이다.
9. **굵게와 획 관련 그래픽 상태(5.4)**: 스펙은 "획·잘라내기·보이지 않는 렌더 모드"만 거절로 든다. 획 불투명도(CA)가 채움(ca)과 다르거나, 선 굵기·이음·점선을 정한 gs 를 읽지 못하면 되돌릴 수 없어 거절한다(D7, F5).
10. **[바꾸기]가 줄 하나의 여러 곳 가운데 하나만 바꿀 때의 갈래(5.5)**: 그 줄 편집 하나가 된다(같은 줄의 다음 [바꾸기]는 그 편집을 고친다). [모두 바꾸기]는 한 줄의 곳을 함께 바꾸므로 곳마다 같은 판정을 센다(D14) — 요약의 "곳 수"는 줄 수와 다르다.
11. **서식이 걸린 줄을 바꿀 때(5.5)**: 스펙이 말하지 않는다. 서식을 그대로 가져간다(D14). 바꾼 글이 ""(모두 지움)면 서식을 뺀다(D1).
12. **찾기가 끝나기 전·잘린 결과의 N(5.5)**: 스펙은 화면 찾기가 아직 도는 중이거나 10,000곳에서 잘린 경우를 말하지 않는다. 끝나기를 기다리고, 잘렸으면 [모두 바꾸기]를 막는다(D29).

## 자체 점검

1. **스펙 덮기**: 위 「스펙 요구 ↔ 과제」 표에서 2.1·2.3·3.2·4·5.3·5.4·5.5·5.6·6.2·8.1(1 B·3·4·5·6·10·11 B·12 B)·8.2·10-5·10-14 를 과제에 걸었다. 넘긴 것 N1(과제 8 Step 1·4), N2(과제 12 Step 8), N3(D24 — 과제 8 구현, 과제 12 probe). 빈 곳: 8.1-8(C)·7장(C)은 B 범위 밖.
2. **자리표시 훑기**: "TBD"·"나중에"·"적절히"·"비슷하게" 없이 썼다. 계획 작성자가 코드로 확인하지 못한 이름·자리는 모두 **「확인하고 쓴다」**로 표시했다(구현자가 쓰기 전에 읽는다). 굵게 획 비율은 값을 비우지 않고 시작값 0.03 과 재는 법(D20)을 적었다.
3. **타입 일관성**: `LineFormat`(과제 1) → `FormatInput.format`(3) → `LineEditInput.format`(1·6) → `LineInfo.format`(2·6) → `LineDraft.format`(10) → `flow.format`·`finish(…, format)`(8) — 한 타입. `LineTag` 의 `bold`(1) → `LINE_TAG_TEXT`·`SUMMARY_ORDER`(1) → `LineWriteReport.bold`·`LineEditCounts.bold`(1·6) → `"solid"`(10). `LineRefusal` 의 `format-*`(1) → `planFormat`·`verifyFormats`(3~5) → `REFUSAL_TEXT`(1) → `ReplaceBucket "refused"`(9). `LineReplaceResult`(7) → `ReplacePageInput.result`·`replaceChanges`(9) → `line-set`(8). `pickPlace` 는 core 한 곳(9) — 과제 11 이 쓴다.
4. **A 의 약속**: 바뀌지 않은 글자의 코드 바이트를 고치지 않는다(끼워 넣기·가르기·`Tf` 크기 피연산자만 — Global Constraints 17), 상태의 편집은 함께 계산하면 모두 받아진다(서식 판정·D15·D24 가 모두 `computeLines` 를 거친다), 검사 6(과제 6).
5. **로딩·접근성**: 새 기다림 지점 넷(서식 판정, [원래대로] 비동기, [모두 바꾸기] 요약, [바꾸기] 한 곳)을 Global Constraints 7 의 표에 걸고, 과제 10·11 에 네 상태와 알림·`aria-busy`·`aria-pressed`·`aria-disabled` 를 적었다.
6. **사전 검토 반영**(`.superpowers/sdd/2026-12-22-stage4b-format-replace/plan-review.md`): Important I1~I10 은 조정자 판정대로 D6·D7·D8·D9·D10·D16·D19·D22·D29·D30 과 과제 3·5·9·10·11·12, 「스펙에 대한 지적」 3·4·5·6·12 에 반영했다. Minor M1~M19 는 모두 반영했다 — 반영하지 않은 항목은 없다.
