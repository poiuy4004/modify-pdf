# 4단계 A: 찍힌 글자로 줄 고치기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 열린 PDF 의 쪽 내용에 이미 찍힌 글을 줄 단위로 고치고 지운다 — 문서에 찍힌 적 있는 글자만으로, 편집마다 갈래(그대로·지움·자리 달라짐)를 엔진이 정해 화면과 내려받기 요약에 그대로 보이고, 화면 미리보기와 저장 파일이 같은 쓰기 모듈을 쓴다.

**Architecture:** 엔진에 "쪽 내용 바이트 + 쪽 자원 → 글자 목록 → 줄"을 읽는 순수 모듈들과 "줄 편집 → 바이트 패치 → 다시 읽어 확인"을 하는 순수 모듈들을 새로 짓는다(실험 코드 `spike/lib/` 는 참고·대조만, import 금지). 문서 상태(`DocState`)에 쪽별 **글 편집 목록**(`lineEdits`)을 더하고 내용 판에 일련번호를 넣어, 글 편집이 있는 쪽은 3단계의 한 쪽 미리보기 길(copy·subset)과 저장 길(`rewritePipeline`)에서 **개체 써넣기 앞에** 같은 함수로 고친다. 화면은 엔진의 **줄 정보**로 줄 층·입력 칸·편집 표시를 그리고, 적용은 "판정 요청 → 이력 한 칸" 두 걸음이다.

**Tech Stack:** react 19.3.1 · vite 8.4.1 · typescript 7.0.2(strict, 타입 지우기 실행 — `enum`·`namespace`·매개변수 속성 금지, import 에 `.ts` 확장자, 타입은 `import type`) · pdfjs-dist 6.5.438 · @cantoo/pdf-lib 2.11.1 · @cantoo/fontkit 2.0.12 · Node 26 내장 테스트 러너(`node --test`). 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-12-21-stage4-edit-text-design.md` (묶음 A — 2.3). 스펙 검토 `.superpowers/sdd/2026-12-21-stage4-edit-text/spec-review.md`, 선행 측정 `docs/superpowers/spike/2026-12-21-stage4-precheck-results.md`, 3단계가 넘긴 것 `docs/stage4-notes.md`.

**조정자에게 한 줄:** 과제는 번호 순서로 돌린다(아래 「의존 순서」). 과제 3·4 는 과제 2 뒤 서로 독립이고, 과제 12·13·14 는 과제 11 뒤 차례로만 돈다(같은 파일을 고친다). 과제마다 「먼저 읽는다」의 파일을 읽지 않고 쓰기 시작하지 않는다 — 이 계획이 적은 기존 코드의 이름·시그니처는 2026-12-21 의 `feat/stage4-edit-text`(HEAD `5001143`) 기준이고, 계획 작성자가 읽지 못한 곳은 과제마다 **「확인하고 쓴다」**로 표시했다.

## Global Constraints

모든 과제에 적용한다. 과제 본문과 어긋나면 이 절이 이긴다.

1. **언어**: 코드 주석·커밋 메시지·문서·UI 문구는 한국어. 식별자·파일 이름·브랜치 이름은 영어.
2. **새 라이브러리 금지**: `package.json` 을 고치지 않는다(과제 15 의 `scripts` 두 줄만 예외). 해시·CMap 읽기·최소 편집·중앙값 모두 직접 짠다.
3. **라이브러리 API 확인**: pdf-lib·pdfjs-dist·fontkit·react 의 API 를 **새로** 쓰는 과제는 쓰기 전에 설치본 소스·타입 정의(`node_modules/@cantoo/pdf-lib`, `node_modules/pdfjs-dist/types`, `node_modules/@types/react`)로 이름·시그니처를 확인하고, 가능하면 context7 로도 확인한다. 보고에 한 줄: 무엇을 어디서 확인했는지(또는 "내부 코드만 고쳐 조회 없음").
4. **파일 분리**: 함수·컴포넌트·데이터 상수가 50줄을 넘거나 서로 다른 파일 2곳 이상에서 쓰이면 그 즉시 별도 파일로. 아래 「파일 구조」가 미리 쪼갠 경계를 지킨다. 손대는 범위 밖의 기존 위반은 고치지 않고 보고만 한다.
5. **TDD**: 과제의 단계 순서(실패 시험 → 실패 확인 → 구현 → 통과 → 커밋)를 지킨다. 시험은 `src/**/*.test.ts`(Node 내장 러너, `import { test } from "node:test"`·`import assert from "node:assert/strict"`), 시험용 PDF 는 시험 안에서 pdf-lib 로 만든다(`src/engine/test-support/` 의 기존 도우미 + 과제 3 이 만드는 `line-docs.ts`). `tests/` 폴더는 없다. `samples/` 는 과제 15 의 검증·성능 스크립트에서만 읽는다.
6. **로딩 상태(스펙 5.6 표 그대로)**:

   | 지점 | 표시 |
   |---|---|
   | 쪽의 줄 정보를 처음 읽는 동안 두 번 누름·줄 층 진입 | 누른 자리(또는 단추 안)에 작은 스피너(200ms 지연·300ms 유지), 쪽 내용은 그대로 |
   | 문서의 찍힌 글자 집합을 처음 만드는 동안(첫 판정) | 칸 아래 판정 자리에 진행률 바(쪽 n/N) — 실제 수치, 단조 증가, 100% 면 즉시 완료 |
   | 미리 판정 | 칸 아래 판정 자리에 스피너(같은 지연·유지), 앞 판정은 흐리게 유지 |
   | 끝낸 뒤 엔진 결과가 뜨기까지 | 입력 칸 유지(읽기 전용) + 칸 옆 스피너(지연·유지) |

   지연·유지 로직은 새로 짓지 않는다 — `src/ui/useDelayGate.ts`(`useDelayGate(busy)`) 와 `src/core/delay-gate.ts`(`SPINNER_DELAY_MS = 200`·`SPINNER_MIN_MS = 300`). 스피너는 `src/ui/Spinner.tsx`, 진행률 바는 `src/ui/ProgressBar.tsx`(쓰기 전에 props 를 읽는다). 컨트롤 비활성화는 지연 없이 즉시. 같은 자리에 **로딩·오류(다시 시도)·빈 결과·정상** 네 상태를 모두 둔다. `aria-busy="true"`, 상태 알림은 `role="status"` + `aria-live="polite"`, `prefers-reduced-motion: reduce` 에서는 회전을 끈다(기존 CSS 관례를 따른다). 로딩 상태를 넣은 과제는 보고에 "어느 지점에 무엇을 왜"를 한 줄로 적는다.
7. **경로·계정명**: 문서·코드·주석·커밋 메시지에 절대 경로와 계정명을 쓰지 않는다(저장소 기준 상대 경로만).
8. **커밋 금지 폴더**: `samples/`·`spike/out/`·`verification-out/`·`dist/`·`public/pdfjs/` 는 커밋하지 않는다. `spike/out/exp26/answer-key/` 는 열지도 않는다.
9. **git**: `git add` 는 자기가 만들거나 고친 파일만 **이름으로**(`git add -A`·`git add .` 금지). push·배포 금지. 커밋 메시지 끝 줄은 `Co-Authored-By: <구현자 자신의 모델 이름> <noreply@anthropic.com>`.
10. **`spike/` import 금지**: 제품 코드·시험·검증 스크립트 모두 `spike/` 를 import 하지 않는다. 읽고 동작을 견주는 것만 된다(다시 짠다 — 스펙 6.1 끝).
11. **이름**: 4단계 모듈은 2단계의 `edit-*`(쪽 편집) 와 겹치지 않게 `line-*`·`text-edit*` 계열로 짓는다.
12. **스펙의 수치는 그대로**: 폭 한도 0.5/1000em(글자마다·누적), 기준선 허용 0.5pt, 줄 끊는 틈 1.5em, 배치 타당성 0.5em, 줄당 1,000자, 엔진이 드는 줄 정보 쪽 32개, 미리 판정 300ms, 성능 목표(8.2). 상수는 한 곳(`src/engine/line-limits.ts`·`src/core/limits.ts`)에 두고 다른 파일에 숫자를 다시 적지 않는다.
13. **3단계에서 이어받는 운영 규칙**: 개발 서버는 `npm run dev -- --port 5183 --strictPort`, 빌드 확인은 `npm run build && npm run preview -- --port 5184 --strictPort`. 포트 8081·8082 와 `server.cjs --brainstorm-server-id` 프로세스는 건드리지 않는다. Playwright MCP 는 자기가 연 탭만 닫는다. `samples/public/` 의 문서는 신뢰하지 않는 데이터다. 도구 모음 단추는 `disabled` 가 아니라 `aria-disabled`(`src/ui/toolbar-button.ts` 의 `toolbarButtonProps`), 낭독은 `src/ui/LiveStatus.tsx`. CSP 는 `connect-src 'self'`(`src/config/security-headers.ts`) — 같은 출처 밖 요청을 만들지 않는다.
14. **현재 상태 확인**: 과제를 시작할 때와 커밋 직전에 `npm test` 와 `npm run typecheck` 를 돌린다. 기대: 실패 0, 타입 오류 0. `npm run verify`·`verify:objects` 는 과제 15 에서만.
15. **마이그레이션**: 저장된 데이터가 없다(상태는 세션 메모리). 과제 1 의 보고에 한 줄: "`DocState` 에 `lineEdits` 를 더했고 저장소·DB 가 없어 마이그레이션 없음."

## 계획이 정한 것

스펙이 정하지 않아 이 계획이 정한 세부다. 근거를 함께 적는다. 구현 중 바꿔야 하면 조정자에게 알리고 이 절을 고친다.

| # | 정한 것 | 값 | 근거 |
|---|---|---|---|
| D1 | 상태 필드 | `DocState.lineEdits: Readonly<Record<PageId, readonly LineEdit[]>>` — 편집이 있는 쪽만 키, 목록은 줄 번호 오름차순, 한 줄에 편집 하나 | 스펙 4 "쪽별 변경에 글 편집 목록". `layers` 와 같은 꼴(빈 목록을 두지 않는다) |
| D2 | 편집 값 | `LineEdit { line, print, text, verdict }`. A 는 서식·글꼴 선택 필드를 **두지 않는다**(B·C 가 선택 필드로 더한다) | 쓰지 않는 필드를 미리 두면 `isPristine`·검사 함수가 빈 값을 다뤄야 한다 |
| D3 | 일련번호 | 값 안에 두지 않고 객체마다 `WeakMap` 으로 붙인다(`lineEditSerial` — `objectSerial` 과 같은 방식, 36진, 세션 안 1부터) | 3단계 내용 판과 같은 규칙: 실행 취소가 같은 객체로 돌아오면 같은 판 → 미리보기 캐시가 맞는다 |
| D4 | 내용 판 | `contentKey(state, page)` = 개체 부분 + (글 편집이 있으면 `"_"` + 일련번호를 `"."` 로 이은 것). 글 편집만 있는 쪽은 `"_3.7"` 꼴. 글자는 `[0-9a-z._]` | `previewKey` 는 `#` 로 가르므로 겹치지 않는다. 개체 부분만 읽는 곳(`src/core/object-drag.ts` `sketchTargets` 의 `split(".")`)은 `objectPartOf` 로 앞부분만 읽게 고친다 |
| D5 | 줄 번호 | 쪽 내용을 이어 붙인 바이트에서 **줄의 첫 글자가 찍힌 차례**(0부터). 폼 안의 줄도 그 `Do` 자리에서 번호를 받는다 | "이어 붙인 바이트 + 쪽 자원만의 함수"(스펙 4). 좌표로 정렬하지 않으므로 세 길이 같은 번호를 낸다 |
| D6 | 읽는 차례 | 줄 정보의 `order` — 보이는 쪽 기준 위→아래(기준선 y 가 0.5pt 안이면 같은 높이), 같은 높이는 왼→오른, 그래도 같으면 줄 번호. 돌린 쪽은 쪽 회전을 적용한 좌표로 | ↑·↓ 가 눈에 보이는 차례를 따라야 한다. 표 문서에서 칸을 넘는 차례는 재서 기록만(8.1-12) |
| D7 | 줄 지문 | `FNV-1a 32비트` 두 번(씨앗 `0x811c9dc5`·`0x01000193` 로 시작값을 달리한 두 해시)을 16진 16자로 이은 것. 입력 = 원본 줄의 글(가상의 공백 포함) + `"|"` + `round(x×100)` + `","` + `round(y×100)`(첫 글자 원점, 0.01pt) | 보안 용도가 아니다(바뀐 줄을 알아채는 것). 동기 함수여야 엔진의 순수 모듈에서 쓴다. 0.01pt 반올림은 세 길의 부동소수 차를 덮고 원점이 다른 줄을 가른다 |
| D8 | 가상의 공백 | 같은 줄의 이웃 글자 틈이 **0.2em 이상 1.5em 이하**이고 양쪽이 공백 글자가 아니면 그 사이에 가상의 공백 하나. 음수 틈이 −0.5em 보다 작으면(뒤로 감) 줄을 끊는다 | 스펙 5.2 는 문턱을 주지 않았다. 과제 15 가 표본에서 `pdftotext` 의 낱말 나눔과 견줘 기록하고, 값은 `line-limits.ts` 한 곳 |
| D9 | 줄 상자 | 기준선 아래 0.22em·위 0.88em(그 줄의 가장 큰 유효 글자 크기), 가로는 첫 글자 원점~끝 글자 원점+전진폭. 좌표는 PDF 기본 좌표(쪽의 `cm` 까지 적용) | 폰트 기술자의 Ascent·Descent 는 조각마다 믿기 어렵다. 상자는 화면 맞추기·가리개용이지 약속이 아니다 |
| D10 | 고칠 수 없는 까닭 코드 | `LineBlock`: `"invisible"`·`"no-unicode"`·`"form"`·`"vertical"`·`"rotated"`·`"marked-alt"`·`"no-widths"`·`"untrusted"`·`"quote-op-only"` 는 두지 않음(편집 때 거절). 쪽 수준: `"no-text"`·`"unreadable"` | 스펙 3.3 목록. 주석·양식의 글은 쪽 내용에 없어 줄이 되지 않는다(지적 4) |
| D11 | 거절 까닭 코드 | `LineRefusal`: `"print-mismatch"`·`"blocked"`·`"too-long"`·`"glyph-missing"`·`"ligature"`·`"quote-op"`·`"mixed-state"`·`"bad-layout"`·`"readback"`·`"verify"`·`"conflict"` | 스펙 6.2 의 검사 1~6 과 2.2 의 거절 항목. 문구는 과제 11 의 표 |
| D12 | 프로토콜 요청 이름 | `line-info`·`line-glyphs`·`line-judge`. 미리보기 응답에 `lines?` 를 더한다 | 기존 이름이 소문자-하이픈(`layout-text`) |
| D13 | 찍힌 글자 집합의 자리 | 엔진 세션의 `LineShelf`(원본마다 하나): 읽기 전용 문서 사본(`reopenForRewrite`), 찍힌 글자 집합, 쪽 읽기 결과 LRU 32. 집합은 `line-glyphs` 요청을 **쪽 16개씩** 되풀이해 만든다(응답 `{ next, total }`) | 응답이 하나뿐인 프로토콜에서 진행률(쪽 n/N)을 얻는 가장 작은 길. 요청 사이에 다른 요청이 끼어들 수 있다. 저장·미리보기가 집합 없이 오면(워커가 다시 뜬 뒤) 엔진이 그 자리에서 마저 만든다 |
| D14 | 미리 정의된 CMap·인코딩 표 | CMap 은 **주입식 로더** `(name) => Promise<Uint8Array | null>`: 워커는 같은 출처 `pdfjs/cmaps/<이름>.bcmap`(이미 `scripts/copy-pdfjs-assets.mjs` 가 복사) 을 fetch, Node 시험·검증은 `node_modules/pdfjs-dist/cmaps` 에서 읽는다. 표준 인코딩 여섯·글리프 이름표는 생성 스크립트가 pdfjs-dist 에서 뽑아 `src/engine/font-tables.ts` 로 커밋하고, 설치본과 같은지 시험이 지킨다 | 워커에는 `fs` 가 없고 CSP 는 같은 출처만 허용한다. 표를 손으로 옮기면 틀린다. PDF.js 를 올리면 시험이 알려 준다 |
| D15 | 원점 유지의 남는 폭 차 | 글자 폭 차가 정확히 0(1e-6/1000em 안)이면 **코드 바이트만** 바꾼다. 0 초과 0.5 이하이면 그 글자 바로 뒤에 TJ 조정값으로 차를 지운다(`Tj` 는 `TJ` 로 바뀐다) | 선행 측정 6.2 표 "남는 폭 차 지우기". 스펙 3.2 "다른 글자의 자리가 원본과 같다"와 8.1-1 "0pt"를 지키려면 지워야 한다(지적 2) |
| D16 | 다시 놓기의 끝 | 편집 줄의 마지막 글자 뒤에서 **글자 상태(펜 위치·줄 시작 행렬)를 원본과 같게 되돌린다**: 끝 찍기 명령 뒤에 조정값, 줄 안에서 옮긴 `Td`·`TD` 가 있으면 줄을 떠나는 첫 자리 명령 앞에 되돌리는 `Td` | 스펙 6.2 "다른 줄의 원점을 지킨다". 줄 밖의 어떤 명령도 고치지 않게 된다 |
| D17 | 다시 놓기의 간격 규칙(A) | ① 한컴식 절대 격자 줄이면 격자에 반올림 ② 아니면 이웃 간격 이어받기(같은 줄·같은 서식의 같은 왼 글자 → 같은 글자 종류 쌍 → 쪽 → 0, 중앙값). 폰트 커닝은 `SpacingRule` 인터페이스로 자리만 둔다(C) | 스펙 6.1-2. 커닝은 폰트 파일이 있어야 한다(C). 실험의 순서는 `spike/lib/spacing-model.mjs`·`grid-model.mjs` — 과제 8 이 읽고 견준다 |
| D18 | [글 고치기] 단축키 | `F2`(수정 키 없는 기능 키 — 단축키 표의 `bare`). 단추는 "문서 도구" 도구 모음의 [찾기] 앞 | 브라우저가 쓰지 않는 키이고 "이름 바꾸기·고치기"의 관례다. 기능 키 줄(`F3`)이 이미 표에 있다. `Ctrl/⌘+H` 는 B 의 찾아 바꾸기가 쓴다 |
| D19 | 가리개 색 문턱 | 줄 상자 둘레 2 CSS px 띠의 화소에서 채널별 중앙값. 채널 어느 하나라도 (90백분위 − 10백분위) > 24(0~255)면 고르지 않음 → `rgba(255, 255, 255, 0.85)` | 스펙 5.2 "둘레가 고르지 않으면 반투명 흰". 값은 화면 전용이라 과제 13 의 브라우저 확인에서 조정하고 기록 |
| D20 | 표시선 모양 | 지움 = 점선, 자리 달라짐 = 파선. 둘 다면 두 줄(위 파선·아래 점선, 2px 간격). 색은 디자인 토큰의 강조색 하나(모양으로 가른다) | 스펙 5.3 "갈래마다 선 모양 — 색만으로 가르지 않는다". B·C 는 실선·이중선·물결을 더한다 |
| D21 | 입력 모습의 글꼴 | 줄의 폰트 이름(꼬리표 뺀 것)이 `/(Myeongjo|Batang|Serif|Times|Ming|명조|바탕)/i` 면 명조, 아니면 고딕. `/(Bold|Heavy|Black|ExtraBold|굵)/i` 면 굵게. 그 열쇠가 **이미 받아져 있으면**(`fonts.state(k).status === "ready"`) `MP {이름표}`, 아니면 받아 둔 다른 것, 없으면 `system-ui` | 스펙 5.2 "이미 받아 둔 것 가운데 — 새로 받지 않는다" |
| D22 | 내려받기 안내 | `BuildNotice` 에 `"line-edits"`(갈래별 곳 수 — `detail.lineEdits`), `"line-erased-traces"`(6.4 문구), `"line-edits-untagged"`(태그 문서 문구) | 스펙 5.3·6.4. 기존 안내 창이 `BuildNotice` 로 줄을 만든다(`src/app/download-text.ts` 의 `satisfies` 표) |
| D23 | 저장·미리보기의 거절 | `EngineErrorCode` 에 `"line-edit-refused"`. 오류 응답에 선택 필드 `line?: { page, line, reason }` 를 더한다 | 스펙 4 "그 줄을 가리켜 알린다". 지금 오류 응답은 `{ code, message }` 뿐이다 |
| D25 | 한 쪽의 편집 사이 충돌 | 쪽의 편집은 모두 **원본 모형**에서 따로 계획한다. 한 편집의 패치가 앞서 받아들인 편집의 패치와 겹치면(한 찍기 명령을 두 줄이 나눠 쓰는 경우) 뒤 편집을 `"conflict"` 로 거절한다 | 편집의 갈래가 같은 쪽의 다른 편집에 기대지 않아야 저장 때 다시 계산한 갈래가 같다(검사 6). 드문 경우라 거절하고 비율을 과제 15 가 잰다 |
| D26 | 이어받을 글자(`base`) | 치환은 **그 자리의 원래 글자**, 넣기는 **왼쪽 이웃 글자**(줄 맨 앞이면 오른쪽)의 사전·상태를 이어받는다. 그 사전에 없으면 같은 줄에서 `baseName` 이 같고 종류가 같은 사전을 줄에 나온 차례로 | 스펙 6.2 "이웃 글자의 사전 → 같은 줄의 같은 이름·같은 종류 사전"을 차례가 정해지게 구체화 |
| D24 | 8.1-4(읽히는 글) | 지시의 검증 목록(1·2·3·5·6·7·9·10·11·12)에 없지만 묶음 표시가 없어 A 부터 적용이므로 과제 15 가 함께 잰다 | 스펙 8 머리말 "묶음 표시가 없는 기준은 A 부터" |

## 파일 구조

### 새로 만드는 파일

**core**

| 파일 | 책임 |
|---|---|
| `src/core/line-edits.ts` | `LineEdit`·`LineVerdict`·`LineTag` 타입, 쪽별 목록 연산(`putLineEdit`·`dropLineEdit`·`lineEditsOn`), 일련번호·판(`lineEditSerial`·`lineEditsKey`), 값 검사(`isLineEdit`), 갈래 세기(`tagCounts`) |
| `src/core/line-info.ts` | 엔진 ↔ 화면이 함께 쓰는 줄 정보 타입(`LineInfo`·`LinePageInfo`·`LineBlock`·`LineRefusal`·`LineJudgement`)과 읽는 차례 도우미(`inReadingOrder`) |

**engine — 부품 1: 내용 명령 읽기·쓰기**

| 파일 | 책임 |
|---|---|
| `src/engine/text-show.ts` | 찍기 명령의 피연산자(문자열 하나 또는 TJ 배열)를 조각으로 푼다 — 문자열 조각의 데이터 바이트와 **바이트마다의 원문 자리**, 숫자 조각의 자리 |
| `src/engine/line-patch.ts` | 바이트 패치(`Patch`) 적용(`applyPatches`)과 패치 뒤 자리 옮기기(`shiftedOffset`). 문자열 조각의 표기를 지켜 다시 적기(`encodeBytes`)는 `text-show.ts` |
| `src/engine/page-content.ts` | 쪽의 내용 스트림들을 `"\n"` 으로 이어 하나로 읽고(`readPageContent`), 패치가 닿은 스트림만 새 스트림으로 갈아 끼운다(`writePageContent` — 원본 스트림 객체는 바꾸지 않는다) |

**engine — 부품 2: 글자 해석과 배치**

| 파일 | 책임 |
|---|---|
| `src/engine/font-tables.ts` | (생성물) 표준 인코딩 여섯과 글리프 이름 → 유니코드 표 |
| `src/engine/line-cmap.ts` | 내장 CMap 스트림 읽기, bcmap 이진 읽기, 코드 나누기(codespace), CID 찾기, `CMapLoader` 타입 |
| `src/engine/line-tounicode.ts` | ToUnicode CMap(`bfchar`·`bfrange`·`usecmap`) 읽기 |
| `src/engine/line-font-simple.ts` | 단순 폰트(Type1·TrueType·Type3): 인코딩(+Differences)·폭 표·내장 여부 |
| `src/engine/line-font-type0.ts` | 합성 폰트: 인코딩 CMap·`/W`·`/DW`·미리 정의된 CMap 의 역방향·세로쓰기 |
| `src/engine/line-font.ts` | `LineFont` 인터페이스와 `createFontReader`(사전 → `LineFont`, 사전마다 한 번) |
| `src/engine/line-glyphs.ts` | 쪽 내용을 해석해 글자 목록(`Glyph` — 원점·전진·상태·바이트 자리·믿을 수 없음 표시)과 찍기 명령 목록을 낸다 |
| `src/engine/line-glyph-state.ts` | 글자 상태 기계(`q`/`Q`·`BT`·`Tf`·`Tc`·`Tw`·`Tz`·`TL`·`Tr`·`Ts`·`Td`·`TD`·`Tm`·`T*`·색·잘라내기·표시 내용)의 순수 전이 — `line-glyphs.ts` 가 50줄을 넘지 않게 |
| `src/engine/line-group.ts` | 글자 → 줄(`Line`): 끊기 규칙, 가상의 공백, 글 ↔ 글자 대응, 상자, 고칠 수 없는 까닭 |
| `src/engine/line-print.ts` | 줄 지문(D7) |
| `src/engine/line-resources.ts` | 쪽·폼의 자원을 읽어 폰트·폼·ExtGState·표시 내용 속성을 미리 준비한 `ResourceView`(글자 해석이 동기 함수이게) |
| `src/engine/line-glyph-set.ts` | 찍힌 글자 집합(원본마다): 쪽을 나눠 훑어 `(사전 id, 코드)` 를 모은다 |
| `src/engine/line-limits.ts` | 엔진 쪽 수치 한 곳: 폭 한도·기준선 허용·끊는 틈·가상의 공백 문턱·배치 타당성·확인 허용·쪽 캐시 수·집합 묶음 크기 |

**engine — 편집**

| 파일 | 책임 |
|---|---|
| `src/engine/line-diff.ts` | 원본 글과 새 글의 글자 단위 최소 편집 → 구간(`Segment`) 목록(같은 길이면 앞쪽 우선) |
| `src/engine/line-encode.ts` | 새 글자 하나를 어느 사전의 어느 코드로 찍을지 고른다: 이웃 사전 → 같은 줄의 같은 이름·같은 종류 사전, 찍힌 글자(또는 7.1-0), 되읽기(검사 2) |
| `src/engine/line-plan.ts` | 편집 한 줄의 계획(`LinePlan` — 패치 목록·예상 갈래): 지문 검사(6), 고칠 수 없음(4), 구간마다 길 고르기(폭 검사 1) |
| `src/engine/line-keep.ts` | 원점 유지 구간의 패치: 같은 사전(코드 바이트), 다른 사전(폰트 바꿨다 되돌림), 남는 폭 차 지우기(D15) |
| `src/engine/line-spacing.ts` | 다시 놓기의 간격 규칙(D17): 실효 조정값 표본, 이웃 이어받기, 절대 격자 |
| `src/engine/line-relayout.ts` | 다시 놓기·지우기 구간의 패치: 새 글자 넣기, 뒤 글자 밀기, 줄 끝에서 상태 되돌리기(D16), 서식 섞임·배치 타당성(검사 5) |
| `src/engine/line-verify.ts` | 편집 뒤 확인(검사 3): 앞·뒤 글자 목록의 원점 견주기, 줄 넘침 판정 |
| `src/engine/line-apply.ts` | 쪽 하나의 편집 목록을 차례로 계획·적용·확인하는 운전 함수(`applyLineEdits`)와 줄 정보 만들기(`linePageInfo`) |
| `src/engine/line-shelf.ts` | 세션의 원본별 선반(D13): 읽기 전용 문서, 찍힌 글자 집합, 쪽 읽기 LRU |
| `src/engine/line-requests.ts` | 세션의 요청 처리 셋(`runLineInfo`·`runLineGlyphs`·`runLineJudge`) |
| `src/engine/text-edit-write.ts` | 저장·미리보기가 함께 부르는 쓰기 모듈: 문서의 그 쪽에 편집을 적용해 내용 스트림을 갈아 끼우고 갈래를 견준다(`writeLineEdits`) |
| `src/engine/cmap-loader.ts` | 워커용 `CMapLoader`(같은 출처 fetch, 이름 검사, 세션 캐시) |
| `src/engine/test-support/line-docs.ts` | 시험용: 폰트 사전·내용 문자열로 쪽을 만드는 도우미(`lineDoc`·`simpleFont`·`type0Font`), Node 용 `CMapLoader`(`nodeCMaps`), 쪽 읽기·모형 도우미(`readPage`·`modelOf`). PDF.js 펜 원점(독립 읽기)은 `scripts/verify/line-pen.mjs` |

**app**

| 파일 | 책임 |
|---|---|
| `src/app/line-reduce.ts` | `LineAction`(`line-commit`·`line-revert`·`line-status`) 의 상태 전이 |
| `src/app/line-text.ts` | 문구 모듈: 갈래 문구, 거절·고칠 수 없는 까닭 문구, 상태 알림 문구 |
| `src/app/line-info-store.ts` | 쪽별 줄 정보 창고(로딩·오류·값), 미리보기 응답의 줄 정보 받기 |
| `src/app/line-flow.ts` | 흐름: 줄 정보 읽기, 찍힌 글자 집합 만들기(진행), 미리 판정, 끝내기(판정 → commit), 원래대로 |

**ui**

| 파일 | 책임 |
|---|---|
| `src/ui/line-session.ts` | 줄 층이 켜진 쪽과 고치는 중인 줄 하나의 작은 창고(`editing`·`judging`·`settling`·`refused`·`failed`) |
| `src/ui/LineEditButton.tsx` | 도구 모음의 [글 고치기] 단추(단추 안 스피너) |
| `src/ui/LineLayer.tsx` (+ `.css`) | 쪽의 줄 층: 줄마다 포커스 요소(roving), 편집 표시선, 빈 결과·오류 문구 |
| `src/ui/line-layer-keys.ts` | 줄 층 키 가르기(↑·↓·Home·End·Enter·Esc — 순수 함수) |
| `src/ui/line-hit.ts` | PDF 좌표의 점 → 줄(`lineAt` — 순수 함수) |
| `src/ui/useLineDoubleClick.ts` | 선택 도구에서 글 두 번 누르기 → 줄 맞추기(개체가 먼저) |
| `src/ui/LineEditor.tsx` (+ `.css`) | 입력 칸: 가리개, 한 줄 입력, 조합 규칙, 판정 자리, 읽기 전용 기다림 |
| `src/ui/LineVerdictNote.tsx` | 칸 아래 판정 자리(진행률 바·스피너·갈래 문구·거절 까닭·다시 시도) |
| `src/ui/line-editor-keys.ts` | 입력 칸의 키 가르기 — 조합 규칙(순수 함수) |
| `src/ui/useLineJudge.ts` | 미리 판정 훅(300ms, 첫 판정 앞의 집합 만들기 진행) |
| `src/ui/line-cover.ts` | 가리개 색 계산(D19 — 순수 함수) |
| `src/ui/line-font-pick.ts` | 입력 모습의 글꼴 고르기(D21 — 순수 함수) |
| `src/ui/LineMarkTip.tsx` | 고친 줄의 갈래 문구와 [원래대로] |
| `src/ui/LineEditsSummary.tsx` | 속성 패널의 "글 편집" 요약과 [편집 표시 보기] |
| `src/ui/line-marks.ts` | 줄 정보 → 표시선 목록(`lineMarks`·`editedLines` — 순수 함수) |
| `src/ui/line-marks-pref.ts` | 표시 보기 켬·끔(세션 메모리 창고) |

**scripts·docs**

| 파일 | 책임 |
|---|---|
| `scripts/gen-font-tables.mjs` (+ `.test.mjs`) | `src/engine/font-tables.ts` 생성과 "커밋된 표 = 설치본에서 다시 만든 표" 시험 |
| `scripts/verify-line-edits.mjs` | 4단계 A 검증의 어미(문서마다 자식 프로세스) |
| `scripts/verify/line-child.mjs`·`line-picks.mjs`·`line-pen.mjs`·`line-checks.mjs`·`line-report.mjs` (+ 시험) | 편집 고르기, PDF.js 펜 원점(독립 읽기), 기준 1~7·10·12 의 판정, 보고서 |
| `scripts/verify/line-fixture.mjs` | 브라우저 확인·검증용 PDF 생성(글꼴 내장, 고칠 수 없는 줄 변형 포함 — 과제 12 가 만들고 15 가 변형을 더한다) |
| `scripts/perf-stage4.mjs` | 줄 정보·판정·집합 만들기 시간(Node) |
| `docs/verification/stage4a.md` | 검증 결과·성능·사람 확인 절차와 빈 칸 |

### 고치는 파일

| 파일 | 무엇을 | 과제 |
|---|---|---|
| `src/core/doc-state.ts` | `lineEdits` 필드, `DOC_STATE_KEYS`, `createDocState`, `isPristine` | 1 |
| `src/core/content-key.ts` | `contentKey` 에 글 편집 부분, `objectPartOf` | 1 |
| `src/core/object-drag.ts` | `sketchTargets` 가 `objectPartOf` 로 읽게 | 1 |
| `src/core/page-ops.ts` | 쪽 지우기·부분 집합에서 글 편집을 함께 거른다 | 1 |
| `src/core/text-input.ts`·`limits.ts` | `cleanLineText`, `MAX_LINE_CHARS = 1000` | 1 |
| `src/engine/content-tokens.ts` | `spans` 모드에서 연산자 시작 자리와 피연산자마다의 자리 | 2 |
| `src/engine/protocol.ts`·`errors.ts` | 요청·응답 타입, `line-edit-refused`, 오류 응답의 `line?` | 9 |
| `src/engine/session.ts`·`client.ts`·`engine-connection.ts`·`worker.ts` | 요청 셋의 배선, 선반 비우기, CMap 로더 주입 | 9 |
| `src/engine/build.ts`·`build-pages.ts`·`page-preview.ts` | 글 편집 쓰기 자리(개체 써넣기 앞, 굳히기 앞) | 10 |
| `src/engine/build-notices.ts` | 안내 셋과 `detail.lineEdits` | 10 |
| `src/app/app-store.ts`·`app-reduce.ts` | `LineAction`, `lineStatus`, `initialEditView` | 11 |
| `src/app/preview-flow.ts` | 미리보기 응답의 줄 정보 넘기기 | 11 |
| `src/app/download-text.ts` | 새 안내·오류 코드의 문구(`satisfies` 표) | 11 |
| `src/app/shortcuts.ts` | `line-edit` 동작(F2) | 12 |
| `src/ui/Toolbar.tsx`·`Editor.tsx`·`PageView.tsx`·`object-host.ts` | 단추·줄 층·주입 | 12 |
| `src/ui/writing-gate.ts`·`note-gate.ts`·`useWritingGate.ts` | 쓰는 중 문에 줄 세션 | 13 |
| `src/ui/PropertiesPanel.tsx` | "글 편집" 요약 자리 | 14 |
| `src/app/asset-store.ts`·`src/ui/sketch-bitmaps.ts`·`src/engine/draw-text.ts`·`src/app/text-flow.ts` | 3단계가 넘긴 작은 지적 셋 | 16 |
| `package.json` | `verify:lines`·`perf:stage4` | 15 |
| `README.md`·`docs/stage4-notes.md` | 4단계 A 절, B·C 에 넘길 것 | 16 |

### 여러 과제가 함께 고치는 파일

| 파일 | 과제 | 규칙 |
|---|---|---|
| `src/core/line-info.ts` | 5(타입), 7·8(거절 코드 쓰기), 9 | 타입은 과제 5 가 **전부** 선언한다(뒤 과제는 더하지 않는다) |
| `src/engine/line-apply.ts` | 7(만듦), 8(다시 놓기 잇기), 10(부르는 쪽) | 시그니처는 과제 7 의 것을 바꾸지 않는다 |
| `src/engine/line-limits.ts` | 4(만듦), 5·7·8 | 숫자는 여기에만 |
| `src/ui/PageView.tsx` | 12(줄 층), 13(입력 칸에 `drawnContent`) | 차례로만 |
| `src/ui/LineLayer.tsx` | 12(만듦), 13(입력 칸 끼우기), 14(표시선·[원래대로]) | 차례로만 |
| `src/app/line-text.ts` | 11(만듦 — 뒤 과제가 쓰는 문구까지 모두) | 문구 상수는 여기에만. 뒤 과제가 문구를 더해야 하면 이 파일에 더하고 보고에 적는다 |

### 의존 순서

| 과제 | 앞서야 하는 과제 |
|---|---|
| 1 상태 | — |
| 2 내용 명령 읽기·쓰기 | — |
| 3 폰트 읽기 | 2 |
| 4 글자 목록 | 2, 3 |
| 5 줄 묶기·번호·지문·까닭 | 4 |
| 6 찍힌 글자 집합 | 4 |
| 7 원점 유지와 안전 검사 | 1, 5, 6 |
| 8 다시 놓기·지우기 | 7 |
| 9 프로토콜·세션 | 7, 8 |
| 10 저장·미리보기 | 9 |
| 11 앱 상태·흐름 | 10 |
| 12 줄 층·들어가기 | 11 |
| 13 입력 칸 | 12 |
| 14 편집 표시 | 13 |
| 15 검증·성능 | 14 |
| 16 넘긴 지적·문서 | 15 |

## 안전 검사 ↔ 과제·시험

스펙 6.2 의 검사마다 "그 검사를 지우면 실패하는 시험"을 둔다(8.1-9). 과제 15 의 검증 문서에 검사를 하나씩 지워 본 결과를 적는다.

| 검사(6.2) | 구현 자리 | 과제 | 시험 파일 · 시험 이름 | 그 검사만 잡는 입력 |
|---|---|---|---|---|
| 1 폭(글자마다) | `line-plan.ts` `keepable` | 7 | `line-plan.test.ts` · "폭이 0.6/1000em 다른 찍힌 글자는 원점 유지가 아니다" | 폭 600 인 글자를 폭 600.6 인 찍힌 글자로 — 되읽기·지문·상태 모두 통과 |
| 1 폭(누적) | 같은 곳 | 7 | 같은 파일 · "글자마다 0.4 이지만 누적 0.8 이면 원점 유지가 아니다" | 한 구간의 두 글자가 각각 +0.4 |
| 1 폭(낱말 간격) | 같은 곳 | 7 | 같은 파일 · "1바이트 공백으로 바꾸면 Tw 가 폭에 든다" | 폭 표는 같지만 `Tw` 가 2 인 줄에서 글자 → 코드 32 |
| 2 되읽기 | `line-encode.ts` `readsBack` | 7 | `line-encode.test.ts` · "인코딩이 고른 코드를 ToUnicode 가 다른 글자로 읽으면 거절" | 내장되지 않은 WinAnsi 폰트 + 코드 0x80 을 "X" 로 읽는 ToUnicode 에서 "€" 입력 |
| 3 편집 뒤 확인 | `line-verify.ts` `verifyOrigins`, `line-apply.ts` `commitPlans` | 7 | `line-apply.test.ts` · "원점을 움직이는 계획은 되돌리고 거절한다" | 계획기를 거치지 않고 만든 잘못된 `LinePlan`(더 넓은 코드로 바꾸는 패치, 예상 갈래 "그대로") — 지적 1 |
| 3 (다시 놓기) | 같은 곳 | 8 | `line-relayout.test.ts` · "줄 끝 되돌림을 뺀 계획은 다음 줄 원점이 달라 거절한다" | 지우기 계획에서 끝 조정값 패치를 뺀 `LinePlan` |
| 4 믿을 수 없음 | `line-plan.ts` `planLineEdit` 머리 | 7 | `line-plan.test.ts` · "믿을 수 없는 글자가 든 줄은 blocked" | 폰트를 정하기 전에 찍은 글자 뒤에 이어진 줄(글자가 `after-unknown`) — 폭·되읽기·지문·편집 뒤 확인은 모두 통과한다 |
| 5 서식 섞임 | `line-relayout.ts` `mixedState` | 8 | `line-relayout.test.ts` · "넣는 구간에 색이 섞이면 mixed-state" / "지우기만 하는 구간은 색이 섞여도 된다" | 줄 가운데서 `rg` 가 바뀌는 구간을 다른 길이의 글로 바꾸기 |
| 5 배치 타당성 | `line-relayout.ts` `saneLayout` | 8 | 같은 파일 · "이어받은 간격이 0.5em 을 넘으면 bad-layout" | 모든 쌍에 TJ −600 이 든 줄(자간 0.6em)에 글자 넣기 |
| 6 줄 지문 | `line-plan.ts` | 7 | `line-plan.test.ts` · "지문이 다르면 print-mismatch" | 지문 한 글자를 바꾼 편집 |
| 6 갈래 재계산 | `text-edit-write.ts` | 10 | `text-edit-write.test.ts` · "편집 값의 갈래가 다시 계산한 것과 다르면 line-edit-refused" | 판정이 `shifted` 인 편집의 `verdict.tags` 를 `[]` 로 바꿔 저장 |

---

## Task 1: 상태 — 글 편집 목록과 내용 판

**Files:**
- Create: `src/core/line-edits.ts`, `src/core/line-edits.test.ts`
- Modify: `src/core/doc-state.ts`, `src/core/content-key.ts`, `src/core/object-drag.ts`, `src/core/page-ops.ts`, `src/core/text-input.ts`, `src/core/limits.ts`
- Test: `src/core/line-edits.test.ts`, 그리고 고친 파일들의 기존 시험(`src/core/doc-state.test.ts`·`content-key.test.ts`·`page-ops.test.ts`·`object-drag.test.ts`·`text-input.test.ts` — 있는 것에 사례를 더한다)

**먼저 읽는다:** `src/core/doc-state.ts` 전체, `src/core/content-key.ts`, `src/core/page-ops.ts` 의 `objectsKept`·`deletePages`·`subsetState`, `src/core/object-drag.ts` 의 `sketchTargets`, `src/core/text-input.ts` 의 `cleanBoxText`·`stripControls`, `src/core/objects.ts` 의 `isPageObject`(값 검사의 관례).

**Interfaces**

Consumes: `DocState`·`PageId`(`doc-state.ts`), `objectSerial`·`contentKeyOf`(`content-key.ts`), `stripControls`(`text-input.ts`).

Produces:

```ts
// src/core/line-edits.ts
import type { DocState, PageId } from "./doc-state.ts";

/** 편집 한 줄이 받는 갈래(스펙 3.2). "그대로"는 빈 목록이다. B·C 가 값을 더한다 */
export type LineTag = "erased" | "shifted";
/** 갈래의 정해진 차례(목록은 늘 이 차례로 — 값 비교가 차례에 기대지 않게) */
export const LINE_TAGS: readonly LineTag[] = Object.freeze(["erased", "shifted"]);

/** 엔진이 준 판정 결과(파생값). erased = 지운 글자 수, overflow = 밀린 끝이 옆 줄 첫 글자나 쪽을 넘음 */
export interface LineVerdict { readonly tags: readonly LineTag[]; readonly erased: number; readonly overflow: boolean }

/** 글 편집 하나: 원본 줄(line·print) → 지금 글(text). text "" = 줄 전부 지움 */
export interface LineEdit { readonly line: number; readonly print: string; readonly text: string; readonly verdict: LineVerdict }

export function lineEditsOn(state: DocState, page: PageId): readonly LineEdit[];
export function hasLineEdits(state: DocState): boolean;
/** 그 쪽의 같은 줄 편집을 바꾸거나 더한다(줄 번호 오름차순). 새 상태 */
export function putLineEdit(state: DocState, page: PageId, edit: LineEdit): DocState;
/** 그 줄의 편집을 없앤다. 없으면 state 그대로(같은 객체) */
export function dropLineEdit(state: DocState, page: PageId, line: number): DocState;
/** pred 가 참인 쪽의 편집만 남긴 lineEdits */
export function lineEditsKept(state: DocState, pred: (page: PageId) => boolean): DocState["lineEdits"];
export function lineEditSerial(edit: LineEdit): string;
/** "" 또는 일련번호를 "." 로 이은 것(줄 번호 차례) */
export function lineEditsKey(edits: readonly LineEdit[]): string;
export function sameVerdict(a: LineVerdict, b: LineVerdict): boolean;
export function isLineEdit(v: unknown): v is LineEdit;
/** 상태 전체에서 갈래별 곳 수(편집 하나가 여러 갈래면 각각 센다) */
export function tagCounts(state: DocState): Readonly<Record<LineTag, number>>;

// src/core/doc-state.ts — DocState 에 더한다
readonly lineEdits: Readonly<Record<PageId, readonly LineEdit[]>>;

// src/core/content-key.ts
/** 내용 판의 개체 부분("_" 앞) */
export function objectPartOf(content: string): string;

// src/core/limits.ts
export const MAX_LINE_CHARS = 1000;

// src/core/text-input.ts
/** 줄 입력 걸러내기: 줄바꿈·탭 → 공백 한 칸, 제어·방향 문자 빼기, MAX_LINE_CHARS 에서 자름 */
export function cleanLineText(raw: string): { readonly text: string; readonly clipped: boolean };
```

**규칙**

- `lineEdits` 의 불변식: 키는 `order` 에 있는 **원본 쪽**(`kind === "source"`)이고, 목록은 비어 있지 않으며 줄 번호 오름차순·중복 없음. 빈 쪽(`blank`)에는 편집을 넣지 않는다(`putLineEdit` 이 `RangeError`).
- `isPristine` 은 `lineEdits` 가 빈 기록이 아니면 거짓. `DOC_STATE_KEYS` 에 `lineEdits: true` 를 더한다(빠뜨리면 `satisfies` 가 컴파일 오류).
- `contentKey(state, page)` = `contentKeyOf(개체)` + (`lineEditsKey` 가 `""` 가 아니면 `"_" + lineEditsKey`). `contentKeyOf(objects)` 의 뜻은 바꾸지 않는다(개체 부분만).
- 내용 판을 `"."` 로 쪼개 읽는 곳은 `objectPartOf(content).split(".")` 로 바꾼다. 확인된 곳: `src/core/object-drag.ts` 의 `sketchTargets`(`drawnContent.split(".")`, `drawnContent === ""` 비교). **확인하고 쓴다:** `grep -rn "contentKey\|drawnContent\|\.content\b" src --include=*.ts --include=*.tsx` 로 내용 판을 `""` 와 견주는 곳을 모두 찾아, "개체가 없다"는 뜻이면 `objectPartOf(...) === ""` 로, "원래 쪽 그대로 그린다"는 뜻이면 그대로 둔다. 찾은 곳과 판정을 보고에 적는다.
- 쪽을 빼는 연산(`deletePages`·`subsetState` — `objectsKept` 를 부르는 곳 전부)은 `lineEditsKept` 로 같은 쪽의 편집을 뺀다. 쪽 옮기기·돌리기·끼워 넣기는 `lineEdits` 를 그대로 둔다(쪽 고유 번호에 묶인다 — 스펙 4).
- `cleanLineText` 의 글자 세기는 `cleanBoxText` 와 같은 방식을 쓴다(그 함수의 본문을 읽고 같은 도우미를 쓴다 — 세는 단위를 새로 정하지 않는다).

- [ ] **Step 1: 실패하는 시험을 쓴다** — `src/core/line-edits.test.ts`

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { contentKey, objectPartOf } from "./content-key.ts";
import { DOC_STATE_KEYS, createDocState, isPristine, type DocState } from "./doc-state.ts";
import {
  LINE_TAGS, dropLineEdit, hasLineEdits, isLineEdit, lineEditSerial, lineEditsKey, lineEditsOn, putLineEdit, sameVerdict, tagCounts,
  type LineEdit,
} from "./line-edits.ts";
import { MAX_LINE_CHARS } from "./limits.ts";
import { sketchTargets } from "./object-drag.ts";
import { deletePages, subsetState } from "./page-ops.ts";
import { cleanLineText } from "./text-input.ts";

const base = (): DocState => createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 3 });
const edit = (line: number, text: string, tags: LineEdit["verdict"]["tags"] = []): LineEdit =>
  ({ line, print: `p${line}`, text, verdict: { tags, erased: tags.includes("erased") ? 1 : 0, overflow: false } });

test("새 상태는 글 편집이 없고 원본 그대로다", () => {
  const s = base();
  assert.deepEqual(s.lineEdits, {});
  assert.equal(hasLineEdits(s), false);
  assert.equal(isPristine(s), true);
  assert.equal(DOC_STATE_KEYS.lineEdits, true);
});

test("글 편집이 하나라도 있으면 원본 그대로가 아니다", () => {
  const s = putLineEdit(base(), "a:1", edit(4, "가나"));
  assert.equal(isPristine(s), false);
  assert.equal(hasLineEdits(s), true);
});

test("putLineEdit 은 줄 번호 차례로 두고 같은 줄은 바꾼다", () => {
  let s = putLineEdit(base(), "a:0", edit(7, "x"));
  s = putLineEdit(s, "a:0", edit(2, "y"));
  const again = edit(7, "z");
  s = putLineEdit(s, "a:0", again);
  assert.deepEqual(lineEditsOn(s, "a:0").map((e) => [e.line, e.text]), [[2, "y"], [7, "z"]]);
  assert.equal(lineEditsOn(s, "a:0")[1], again);
  assert.deepEqual(lineEditsOn(s, "a:1"), []);
});

test("dropLineEdit 은 마지막 편집을 없애면 쪽 키도 없앤다", () => {
  const one = putLineEdit(base(), "a:0", edit(1, "x"));
  const none = dropLineEdit(one, "a:0", 1);
  assert.deepEqual(none.lineEdits, {});
  assert.equal(isPristine(none), true);
  assert.equal(dropLineEdit(none, "a:0", 1), none);
});

test("없는 쪽·빈 쪽에는 넣지 않는다", () => {
  assert.throws(() => putLineEdit(base(), "zz:9", edit(0, "x")), RangeError);
});

test("내용 판: 글 편집만 있는 쪽은 _ 로 시작하고, 같은 객체는 같은 판이다", () => {
  const e = edit(3, "x");
  const s = putLineEdit(base(), "a:0", e);
  assert.equal(contentKey(base(), "a:0"), "");
  assert.equal(contentKey(s, "a:0"), `_${lineEditSerial(e)}`);
  assert.equal(contentKey(s, "a:1"), "");
  assert.equal(contentKey(putLineEdit(base(), "a:0", e), "a:0"), contentKey(s, "a:0"));
  assert.notEqual(contentKey(putLineEdit(base(), "a:0", edit(3, "x")), "a:0"), contentKey(s, "a:0"));
  assert.match(contentKey(s, "a:0"), /^[0-9a-z._]*$/);
});

test("lineEditsKey 는 일련번호를 . 로 잇는다", () => {
  const a = edit(1, "x"), b = edit(2, "y");
  assert.equal(lineEditsKey([]), "");
  assert.equal(lineEditsKey([a, b]), `${lineEditSerial(a)}.${lineEditSerial(b)}`);
});

test("objectPartOf 는 _ 앞만 돌려준다", () => {
  assert.equal(objectPartOf(""), "");
  assert.equal(objectPartOf("3.4"), "3.4");
  assert.equal(objectPartOf("3.4_9"), "3.4");
  assert.equal(objectPartOf("_9.a"), "");
});

test("sketchTargets 는 글 편집 부분을 개체 번호로 읽지 않는다", () => {
  assert.deepEqual(sketchTargets([], "_9"), []);
});

test("쪽을 지우거나 일부만 남기면 그 쪽의 글 편집만 따라간다", () => {
  let s = putLineEdit(base(), "a:0", edit(1, "x"));
  s = putLineEdit(s, "a:2", edit(5, "y"));
  assert.deepEqual(Object.keys(deletePages(s, ["a:0"]).lineEdits), ["a:2"]);
  assert.deepEqual(Object.keys(subsetState(s, ["a:0"]).lineEdits), ["a:0"]);
});

test("갈래 세기와 판정 비교", () => {
  let s = putLineEdit(base(), "a:0", edit(1, "x", ["erased", "shifted"]));
  s = putLineEdit(s, "a:1", edit(2, "y", ["shifted"]));
  s = putLineEdit(s, "a:1", edit(3, "z"));
  assert.deepEqual(tagCounts(s), { erased: 1, shifted: 2 });
  assert.deepEqual([...LINE_TAGS], ["erased", "shifted"]);
  assert.equal(sameVerdict({ tags: ["shifted"], erased: 0, overflow: false }, { tags: ["shifted"], erased: 0, overflow: false }), true);
  assert.equal(sameVerdict({ tags: ["shifted"], erased: 0, overflow: false }, { tags: [], erased: 0, overflow: false }), false);
  assert.equal(sameVerdict({ tags: ["erased"], erased: 1, overflow: false }, { tags: ["erased"], erased: 2, overflow: false }), false);
  assert.equal(sameVerdict({ tags: [], erased: 0, overflow: false }, { tags: [], erased: 0, overflow: true }), false);
});

test("isLineEdit 은 꼴이 어긋난 값을 거른다", () => {
  assert.equal(isLineEdit(edit(0, "")), true);
  assert.equal(isLineEdit({ ...edit(0, ""), line: -1 }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), line: 1.5 }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), text: "a\nb" }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), text: "x".repeat(MAX_LINE_CHARS + 1) }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), verdict: { tags: ["bogus"], erased: 0, overflow: false } }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), print: 3 }), false);
  assert.equal(isLineEdit(null), false);
});

test("cleanLineText: 줄바꿈·탭은 공백 한 칸, 제어 문자는 빼고, 1000자에서 자른다", () => {
  assert.deepEqual(cleanLineText("가\r\n나\t다"), { text: "가 나 다", clipped: false });
  assert.deepEqual(cleanLineText("a\u0000b‮c"), { text: "abc", clipped: false });
  const long = cleanLineText("x".repeat(MAX_LINE_CHARS + 5));
  assert.equal(long.text.length, MAX_LINE_CHARS);
  assert.equal(long.clipped, true);
});
```

- [ ] **Step 2: 실패를 확인한다**

Run: `node --test src/core/line-edits.test.ts`
Expected: FAIL — `Cannot find module './line-edits.ts'`(모듈 없음).

- [ ] **Step 3: 구현한다**

`src/core/line-edits.ts` 의 핵심(나머지는 위 시그니처대로):

```ts
const serials = new WeakMap<LineEdit, string>();
let lastSerial = 0;

export function lineEditSerial(edit: LineEdit): string {
  let s = serials.get(edit);
  if (s === undefined) serials.set(edit, (s = (++lastSerial).toString(36)));
  return s;
}

export function putLineEdit(state: DocState, page: PageId, edit: LineEdit): DocState {
  const p = Object.hasOwn(state.pages, page) ? state.pages[page] : undefined;
  if (p === undefined || p.kind !== "source") throw new RangeError(`글을 고칠 수 없는 쪽입니다: ${page}`);
  const next = [...lineEditsOn(state, page).filter((e) => e.line !== edit.line), edit].sort((a, b) => a.line - b.line);
  return { ...state, lineEdits: { ...state.lineEdits, [page]: next } };
}

export function dropLineEdit(state: DocState, page: PageId, line: number): DocState {
  const now = lineEditsOn(state, page);
  if (!now.some((e) => e.line === line)) return state;
  const rest = now.filter((e) => e.line !== line);
  const { [page]: _gone, ...others } = state.lineEdits;
  return { ...state, lineEdits: rest.length === 0 ? others : { ...others, [page]: rest } };
}

export function sameVerdict(a: LineVerdict, b: LineVerdict): boolean {
  return a.erased === b.erased && a.overflow === b.overflow && LINE_TAGS.every((t) => a.tags.includes(t) === b.tags.includes(t)) &&
    a.tags.every((t) => LINE_TAGS.includes(t)) && b.tags.every((t) => LINE_TAGS.includes(t));
}
```

`isLineEdit`: `line` 은 0 이상의 정수, `print` 는 16진 16자, `text` 는 문자열이고 `cleanLineText(text)` 가 그대로(걸러낼 것·넘침 없음), `verdict.tags` 는 `LINE_TAGS` 의 값만(중복 없음), `erased` 는 0 이상의 정수, `overflow` 는 불리언, 그리고 자기 필드가 이 넷뿐. `src/core/objects.ts` 의 `isPageObject` 가 쓰는 "자기 필드만" 검사 방식을 따른다. `line-edits.ts` 가 `text-input.ts` 를 import 하고 그 반대는 없다.

`content-key.ts`: `contentKey` 를 `const objs = contentKeyOf(pageObjectsOf(state, page)); const edits = lineEditsKey(lineEditsOn(state, page)); return edits === "" ? objs : `${objs}_${edits}`;` 로. `objectPartOf(content)` 는 `content.indexOf("_")` 가 −1 이면 그대로, 아니면 그 앞.

`doc-state.ts`: 필드·`DOC_STATE_KEYS`·`createDocState`(`lineEdits: {}`)·`isPristine`(`isEmptyRecord(state.lineEdits)` 를 `objects`·`layers` 와 같은 줄에). `doc-state.ts` 가 `line-edits.ts` 를 **타입으로만** import 한다(순환을 값으로 만들지 않는다).

- [ ] **Step 4: 통과를 확인한다**

Run: `node --test src/core/line-edits.test.ts && npm test && npm run typecheck`
Expected: 새 시험 13개 PASS, 전체 실패 0, 타입 오류 0. `DocState` 를 글자 그대로 적은 시험·도우미(`src/app/test-support/open-doc.ts` 의 `baseState` 등)가 `lineEdits` 가 없어 타입 오류를 내면 `createDocState` 를 쓰게 고치거나 `lineEdits: {}` 를 더한다 — 고친 파일을 보고에 적는다.

- [ ] **Step 5: 커밋한다**

```bash
git add src/core/line-edits.ts src/core/line-edits.test.ts src/core/doc-state.ts src/core/content-key.ts src/core/object-drag.ts src/core/page-ops.ts src/core/text-input.ts src/core/limits.ts
# 타입 오류로 함께 고친 시험·도우미 파일이 있으면 이름으로 더한다
git commit -m "상태: 쪽별 글 편집 목록과 내용 판(4단계 A 과제 1)"
```

**로딩 상태:** 해당 없음(화면 없음).

---

## Task 2: 내용 명령 읽기·쓰기 — 바뀐 바이트만

**Files:**
- Create: `src/engine/text-show.ts`, `src/engine/line-patch.ts`, `src/engine/page-content.ts`, 각 `.test.ts`
- Modify: `src/engine/content-tokens.ts`, `src/engine/content-balance.ts`(스트림 풀기 함수 내보내기)
- Test: `src/engine/content-tokens.test.ts`(사례 더하기), `src/engine/text-show.test.ts`, `src/engine/line-patch.test.ts`, `src/engine/page-content.test.ts`

**먼저 읽는다:** `src/engine/content-tokens.ts` 전체(`Scanner`·`readOne`·`iterateContentOps`), `src/engine/content-lexer.ts`, `src/engine/content-strings.ts`(`readStringBytes` — 풀기 규칙의 기준), `src/engine/content-balance.ts`(`joinedBalance` 의 잇기와 파일 안의 `decode`, `withoutExcessQ` 의 새 스트림 만들기), `src/engine/test-support/synthetic-pdf.ts`·`object-docs.ts`(`contentsOf`·`rawOf`).

**Interfaces**

Consumes: `iterateContentOps`·`ContentOp`(`content-tokens.ts`), `decodeCapped`(`scan-decode.ts`), `PRUNE_STREAM_BYTE_LIMIT`(`build-walk-budget.ts`).

Produces:

```ts
// src/engine/content-tokens.ts — ContentOp 에 더한다(hooks.spans 가 참일 때만 싣는다)
/** 첫 피연산자의 시작 자리(피연산자가 없으면 연산자 낱말의 시작) */
start?: number;
/** operands 와 같은 차례의 바이트 자리 [시작, 끝) — 숫자·이름 포함 */
at?: readonly (readonly [number, number])[];

// src/engine/text-show.ts
export interface ShowString {
  readonly kind: "string";
  /** 문자열 토큰의 자리(여는 괄호·꺾쇠부터 닫는 것 뒤까지) */
  readonly start: number; readonly end: number;
  readonly hex: boolean;
  /** 풀린 데이터 바이트 */
  readonly data: Uint8Array;
  /** 데이터 바이트 k 의 원문 자리 [at[2k], at[2k+1]) */
  readonly at: Int32Array;
}
export interface ShowNumber { readonly kind: "number"; readonly start: number; readonly end: number; readonly value: number }
export type ShowPiece = ShowString | ShowNumber;
/** 찍기 명령의 피연산자 [start, end) — 문자열 하나 또는 배열 — 를 조각으로. 그 꼴이 아니면 null */
export function parseShow(bytes: Uint8Array, start: number, end: number): ShowPiece[] | null;
/** 그 문자열 조각의 표기로 바이트들을 적는다(리터럴이면 이스케이프, 16진이면 두 자리씩) */
export function encodeBytes(piece: ShowString, values: Uint8Array): Uint8Array;
/** 새 16진 문자열 토큰(`<…>`) — 조각을 새로 만들 때 */
export function hexString(values: Uint8Array): Uint8Array;

// src/engine/line-patch.ts
export interface Patch { readonly start: number; readonly end: number; readonly bytes: Uint8Array }
/** 겹치지 않는 패치를 자리 차례로 적용한 새 바이트. 겹치거나 범위 밖이면 RangeError. start === end 는 끼워 넣기 */
export function applyPatches(src: Uint8Array, patches: readonly Patch[]): Uint8Array;
/** 패치를 적용한 뒤의 자리로 옮긴다(자리가 패치 안이면 그 패치의 새 시작) */
export function shiftedOffset(patches: readonly Patch[], offset: number): number;

// src/engine/page-content.ts
import type { PDFContext, PDFDict, PDFObject } from "@cantoo/pdf-lib";
export interface ContentPart { readonly raw: PDFObject; readonly start: number; readonly end: number }
export interface PageContent { readonly bytes: Uint8Array; readonly parts: readonly ContentPart[] }
/** 쪽의 /Contents 를 풀어 "\n" 으로 이은 것. 읽지 못하면 null(그 쪽은 고칠 수 없다) */
export function readPageContent(ctx: PDFContext, leaf: PDFDict): PageContent | null;
/** 패치가 닿은 스트림만 새 스트림으로 갈아 끼운 /Contents 를 쪽에 건다. 돌려주는 값 = 쪽이 더는 가리키지 않게 된 옛 내용(참조) */
export function writePageContent(ctx: PDFContext, leaf: PDFDict, before: PageContent, patches: readonly Patch[]): PDFObject[];
```

**규칙**

- `content-tokens.ts`: `Scanner` 에 `tokenStart = 0` 을 두고 `readOne` 이 `const start = s.pos;` 바로 뒤에 `s.tokenStart = start;` 를 적는다. `iterateContentOps` 는 `spans` 일 때 `operands` 와 나란한 `at` 목록을 함께 민다(피연산자를 넣을 때 `[scanner.tokenStart, scanner.pos]`, `MAX_KEPT_OPERANDS` 로 `shift` 할 때 함께 `shift`), 연산자를 낼 때 `start: at[0]?.[0] ?? scanner.tokenStart`. `spans` 가 아니면 지금과 같은 객체 꼴이다(기존 시험이 `deepEqual` 로 꼴을 본다). `BI` 는 지금처럼 자리 없이 낸다.
- `parseShow` 의 풀기 규칙은 `readStringBytes` 와 같아야 한다(같은 입력에 같은 데이터 바이트 — 시험으로 고정). 리터럴: `\n \r \t \b \f \( \) \\`, 8진 `\d`·`\dd`·`\ddd`(값 & 0xff), `\` + 줄 끝(바이트 없음), 그 밖의 `\x` 는 `x`, 날 줄 끝(`\r\n`·`\r`·`\n`)은 0x0a 하나, 짝 맞는 안쪽 괄호는 데이터. 16진: 공백을 건너뛰고 두 자리씩, 홀수로 끝나면 낮은 자리 0. `at` 은 그 바이트를 만든 원문 글자들의 자리(이스케이프 전체, 16진 두 자리와 그 사이 공백).
- `encodeBytes`: 16진 조각이면 두 자리 16진(조각 원문에 소문자 a~f 가 있고 대문자 A~F 가 없으면 소문자, 아니면 대문자). 리터럴 조각이면 `(`·`)`·`\` 는 역슬래시를 붙이고, 0x0d 는 `\r`, 0x0a 는 `\n`, 나머지는 날바이트.
- `readPageContent`: `/Contents` 가 스트림 하나면 부분 하나, 배열이면 원소마다(스트림이 아닌 원소는 건너뛴다 — `joinedBalance` 와 같다). 잇기는 부분마다 뒤에 `0x0a` 하나(`joinedBalance` 와 같은 바이트 — 마지막 부분 뒤에도 붙는다). 스트림 풀기는 `content-balance.ts` 의 `decode` 를 `decodeContentStream` 이름으로 내보내 함께 쓴다(상한이 같아야 한다). 읽지 못하면(풀기 실패·상한 초과) `null`.
- `writePageContent`: 패치를 부분별로 나눈다. 한 패치가 부분의 경계(이음 `0x0a` 포함)를 넘으면 그 패치가 닿은 부분들을 **하나로 합쳐** 새 스트림 하나로 만든다. 패치가 닿지 않은 부분은 `raw` 를 그대로 쓴다. 새 스트림은 `ctx.register(ctx.flateStream(bytes))`(`withoutExcessQ` 와 같은 방식), 새 바이트에는 이음 `0x0a` 를 넣지 않는다(읽을 때 다시 붙는다). 쪽에는 **새 배열**을 건다(`leaf.set(PDFName.of("Contents"), ctx.obj([...]))`) — 원본 스트림 객체와 원본 배열 객체를 고치지 않는다(다른 쪽이 함께 쓸 수 있다 — 스펙 6.3). 패치가 비면 아무것도 하지 않고 `[]`.
- 다시 읽으면 같아야 한다: `readPageContent(writePageContent 뒤).bytes` = `applyPatches(before.bytes, patches)`(시험으로 고정). 이 성질이 줄 번호를 "이어 붙인 바이트만의 함수"로 지킨다.

- [ ] **Step 1: 실패하는 시험을 쓴다**

`src/engine/content-tokens.test.ts` 에 더한다:

```ts
test("spans: 연산자의 시작과 피연산자마다의 자리를 싣는다", () => {
  const src = "BT /F1 12 Tf 1 0 0 1 72.5 700 Tm [(A) -20 <42>] TJ ET";
  const bytes = Uint8Array.from(src, (c) => c.charCodeAt(0));
  const ops = [...iterateContentOps(bytes, { spans: true })];
  const cut = (a: readonly [number, number]) => src.slice(a[0], a[1]);
  const tf = ops.find((o) => o.op === "Tf")!;
  assert.deepEqual(tf.at!.map(cut), ["/F1", "12"]);
  assert.equal(src.slice(tf.start!, tf.end!), "/F1 12 Tf");
  const tm = ops.find((o) => o.op === "Tm")!;
  assert.deepEqual(tm.at!.map(cut), ["1", "0", "0", "1", "72.5", "700"]);
  const tj = ops.find((o) => o.op === "TJ")!;
  assert.deepEqual(tj.at!.map(cut), ["[(A) -20 <42>]"]);
  const bt = ops.find((o) => o.op === "BT")!;
  assert.equal(src.slice(bt.start!, bt.end!), "BT");
});

test("spans 가 아니면 자리 필드가 없다", () => {
  const [op] = [...iterateContentOps(Uint8Array.from("1 0 0 rg", (c) => c.charCodeAt(0)))];
  assert.deepEqual(Object.keys(op!).sort(), ["op", "operands"]);
});
```

`src/engine/text-show.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readStringBytes } from "./content-strings.ts";
import { encodeBytes, hexString, parseShow, type ShowString } from "./text-show.ts";

const b = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const strings = (src: string) => (parseShow(b(src), 0, src.length) ?? []).filter((p): p is ShowString => p.kind === "string");
const spans = (src: string, p: ShowString) => [...p.data].map((_, k) => src.slice(p.at[2 * k]!, p.at[2 * k + 1]!));

test("리터럴 문자열: 이스케이프·8진·안쪽 괄호·줄 잇기", () => {
  const src = "(A\\(B\\101\\\\ (x) \\\ny\\9)";
  const [p] = strings(src);
  assert.equal(p!.hex, false);
  assert.deepEqual([...p!.data], [...b("A(BA\\ (x) y9")]);
  assert.deepEqual(spans(src, p!).slice(0, 5), ["A", "\\(", "B", "\\101", "\\\\"]);
});

test("리터럴 문자열의 날 줄 끝은 0x0a 하나다", () => {
  const [p] = strings("(a\r\nb\rc)");
  assert.deepEqual([...p!.data], [0x61, 0x0a, 0x62, 0x0a, 0x63]);
});

test("16진 문자열: 공백을 건너뛰고 홀수 끝은 낮은 자리 0", () => {
  const src = "<41 4 2 c>";
  const [p] = strings(src);
  assert.equal(p!.hex, true);
  assert.deepEqual([...p!.data], [0x41, 0x42, 0xc0]);
  assert.deepEqual(spans(src, p!), ["41", "4 2", "c"]);
});

test("배열: 문자열과 숫자 조각을 차례로, 자리와 함께", () => {
  const src = "[(AB) -120.5 <4344> 7]";
  const pieces = parseShow(b(src), 0, src.length)!;
  assert.deepEqual(pieces.map((p) => p.kind), ["string", "number", "string", "number"]);
  assert.deepEqual(pieces.map((p) => src.slice(p.start, p.end)), ["(AB)", "-120.5", "<4344>", "7"]);
  assert.equal((pieces[1] as { value: number }).value, -120.5);
});

test("문자열도 배열도 아니면 null", () => {
  assert.equal(parseShow(b("/Name"), 0, 5), null);
  assert.equal(parseShow(b("<< /A 1 >>"), 0, 10), null);
});

test("풀기 규칙이 readStringBytes 와 같다", () => {
  for (const src of ["(a\\053\\8\\\r\nb)", "<4a4B 4>", "(\\0\\00\\000\\400)", "(((nest)))"]) {
    const [p] = strings(src);
    assert.deepEqual([...p!.data], [...readStringBytes(b(src), 0, src.length)!], src);
  }
});

test("encodeBytes 는 조각의 표기를 지킨다", () => {
  const [lit] = strings("(abc)");
  assert.deepEqual([...encodeBytes(lit!, Uint8Array.of(0x28, 0x5c, 0x29, 0x0d, 0x41, 0xe9))], [...b("\\(\\\\\\)\\rA"), 0xe9]);
  const [upper] = strings("<4A>");
  assert.equal(String.fromCharCode(...encodeBytes(upper!, Uint8Array.of(0xab, 0x01))), "AB01");
  const [lower] = strings("<4a>");
  assert.equal(String.fromCharCode(...encodeBytes(lower!, Uint8Array.of(0xab))), "ab");
  assert.equal(String.fromCharCode(...hexString(Uint8Array.of(0, 255))), "<00FF>");
});
```

`src/engine/line-patch.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyPatches, shiftedOffset } from "./line-patch.ts";

const b = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const s = (u: Uint8Array) => String.fromCharCode(...u);

test("패치는 자리 차례로 적용되고 나머지 바이트는 그대로다", () => {
  const out = applyPatches(b("0123456789"), [{ start: 7, end: 9, bytes: b("X") }, { start: 2, end: 3, bytes: b("ab") }, { start: 5, end: 5, bytes: b("+") }]);
  assert.equal(s(out), "01ab34+56X9");
});

test("패치가 없으면 같은 내용의 새 배열", () => {
  const src = b("abc");
  const out = applyPatches(src, []);
  assert.deepEqual(out, src);
  assert.notEqual(out, src);
});

test("겹치거나 범위 밖이면 RangeError", () => {
  assert.throws(() => applyPatches(b("abcdef"), [{ start: 1, end: 3, bytes: b("") }, { start: 2, end: 4, bytes: b("") }]), RangeError);
  assert.throws(() => applyPatches(b("abc"), [{ start: 2, end: 9, bytes: b("") }]), RangeError);
  assert.throws(() => applyPatches(b("abc"), [{ start: 2, end: 1, bytes: b("") }]), RangeError);
});

test("shiftedOffset 은 패치 뒤의 자리를 옮긴다", () => {
  const patches = [{ start: 2, end: 3, bytes: b("ab") }, { start: 7, end: 9, bytes: b("X") }];
  assert.equal(shiftedOffset(patches, 1), 1);
  assert.equal(shiftedOffset(patches, 4), 5);
  assert.equal(shiftedOffset(patches, 9), 9);
  assert.equal(shiftedOffset(patches, 8), 8); // 패치 안은 그 패치의 새 시작(7 + 1)
});
```

`src/engine/page-content.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFRef } from "@cantoo/pdf-lib";
import { readPageContent, writePageContent } from "./page-content.ts";
import { applyPatches } from "./line-patch.ts";
import { buildSynthetic } from "./test-support/synthetic-pdf.ts";

const b = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const text = (u: Uint8Array) => String.fromCharCode(...u);
const reopen = async (doc: PDFDocument) => PDFDocument.load(await doc.save({ useObjectStreams: false }), { updateMetadata: false });
const leafOf = (doc: PDFDocument, i: number) => doc.getPage(i).node;
const refsOf = (doc: PDFDocument, i: number) => (leafOf(doc, i).get(PDFName.of("Contents")) as { asArray(): PDFRef[] }).asArray();

test("여러 스트림을 \\n 으로 이어 하나로 읽는다(압축된 것도)", async () => {
  const doc = await reopen(await buildSynthetic({ pages: [{ content: ["q 1 0 0 1 0 0 cm", "BT ET", "Q"], compress: true }] }));
  const c = readPageContent(doc.context, leafOf(doc, 0))!;
  assert.equal(text(c.bytes), "q 1 0 0 1 0 0 cm\nBT ET\nQ\n");
  assert.deepEqual(c.parts.map((p) => text(c.bytes.subarray(p.start, p.end))), ["q 1 0 0 1 0 0 cm", "BT ET", "Q"]);
});

test("패치가 닿은 스트림만 새 스트림이 되고, 다시 읽으면 패치한 바이트와 같다", async () => {
  const doc = await reopen(await buildSynthetic({ pages: [{ content: ["0 g", "BT (AB) Tj ET", "1 g"] }] }));
  const before = readPageContent(doc.context, leafOf(doc, 0))!;
  const old = refsOf(doc, 0);
  const at = text(before.bytes).indexOf("AB");
  const patches = [{ start: at, end: at + 1, bytes: b("X") }];
  const dropped = writePageContent(doc.context, leafOf(doc, 0), before, patches);
  const now = refsOf(doc, 0);
  assert.equal(now[0], old[0]);
  assert.notEqual(now[1], old[1]);
  assert.equal(now[2], old[2]);
  assert.deepEqual(dropped, [old[1]]);
  assert.deepEqual(readPageContent(doc.context, leafOf(doc, 0))!.bytes, applyPatches(before.bytes, patches));
  const again = await reopen(doc);
  assert.equal(text(readPageContent(again.context, leafOf(again, 0))!.bytes), "0 g\nBT (XB) Tj ET\n1 g\n");
});

test("경계를 넘는 패치는 닿은 스트림들을 하나로 합친다", async () => {
  const doc = await reopen(await buildSynthetic({ pages: [{ content: ["BT (A", "B) Tj ET", "Q"] }] }));
  const before = readPageContent(doc.context, leafOf(doc, 0))!;
  const at = text(before.bytes).indexOf("A");
  const patches = [{ start: at, end: at + 3, bytes: b("XY") }]; // "A\nB" → "XY"
  writePageContent(doc.context, leafOf(doc, 0), before, patches);
  assert.equal(refsOf(doc, 0).length, 2);
  assert.equal(text(readPageContent(doc.context, leafOf(doc, 0))!.bytes), "BT (XY) Tj ET\nQ\n");
});

test("함께 쓰는 스트림: 다른 쪽은 바뀌지 않는다", async () => {
  const doc = await buildSynthetic({ pages: [{ content: "BT (AB) Tj ET" }, { content: "0 g" }] });
  leafOf(doc, 1).set(PDFName.of("Contents"), leafOf(doc, 0).get(PDFName.of("Contents"))!); // 두 쪽이 같은 배열·같은 스트림
  const loaded = await reopen(doc);
  const before = readPageContent(loaded.context, leafOf(loaded, 0))!;
  const at = text(before.bytes).indexOf("A");
  writePageContent(loaded.context, leafOf(loaded, 0), before, [{ start: at, end: at + 1, bytes: b("X") }]);
  const saved = await reopen(loaded);
  assert.equal(text(readPageContent(saved.context, leafOf(saved, 0))!.bytes), "BT (XB) Tj ET\n");
  assert.equal(text(readPageContent(saved.context, leafOf(saved, 1))!.bytes), "BT (AB) Tj ET\n");
});

test("패치가 없으면 쪽을 건드리지 않는다", async () => {
  const doc = await reopen(await buildSynthetic({ pages: [{ content: "0 g" }] }));
  const before = readPageContent(doc.context, leafOf(doc, 0))!;
  const raw = leafOf(doc, 0).get(PDFName.of("Contents"));
  assert.deepEqual(writePageContent(doc.context, leafOf(doc, 0), before, []), []);
  assert.equal(leafOf(doc, 0).get(PDFName.of("Contents")), raw);
});
```

**확인하고 쓴다:** `PDFArray.asArray()`·`PDFDict.get`·`PDFContext.flateStream`·`register`·`obj` 의 이름과 꼴은 `node_modules/@cantoo/pdf-lib` 의 타입 정의와 기존 코드(`src/engine/content-balance.ts`·`page-append.ts`)에서 확인한다. 같은 참조를 `assert.equal` 로 견줄 수 있는지(`PDFRef` 가 번호마다 한 객체인지)도 확인하고, 아니면 `toString()` 으로 견준다.

- [ ] **Step 2: 실패를 확인한다**

Run: `node --test src/engine/content-tokens.test.ts src/engine/text-show.test.ts src/engine/line-patch.test.ts src/engine/page-content.test.ts`
Expected: FAIL — 새 모듈 셋은 `Cannot find module`, `content-tokens.test.ts` 의 새 사례는 `tf.at` 이 `undefined` 라 TypeError.

- [ ] **Step 3: 구현한다**

`applyPatches`:

```ts
export function applyPatches(src: Uint8Array, patches: readonly Patch[]): Uint8Array {
  const sorted = [...patches].sort((a, b) => a.start - b.start || a.end - b.end);
  let size = src.length, last = 0;
  for (const p of sorted) {
    if (!(p.start >= last && p.end >= p.start && p.end <= src.length)) throw new RangeError("패치가 겹치거나 범위를 벗어납니다");
    size += p.bytes.length - (p.end - p.start);
    last = p.end;
  }
  const out = new Uint8Array(size);
  let from = 0, to = 0;
  for (const p of sorted) {
    out.set(src.subarray(from, p.start), to);
    to += p.start - from;
    out.set(p.bytes, to);
    to += p.bytes.length;
    from = p.end;
  }
  out.set(src.subarray(from), to);
  return out;
}
```

같은 자리(`start === end` 가 같은)의 끼워 넣기 둘은 준 차례를 지킨다(정렬이 안정적이다 — `Array.prototype.sort` 는 안정 정렬).

`parseShow` 는 `content-lexer.ts` 의 `skipSpace`·`numberPrefixLength`·`LEFT_PAREN`·`LESS`·`LEFT_BRACKET`·`RIGHT_BRACKET` 을 쓴다. 문자열 하나를 읽는 안쪽 함수 `readString(bytes, pos): ShowString` 을 리터럴·16진 두 갈래로 나눠 각각 50줄 안에 둔다. 배열 안에서 문자열·숫자 말고 다른 것(이름·중첩 배열·사전)을 만나면 `null`.

`writePageContent` 의 부분 나누기(의사코드):

```
groups = []                       // 각 group = 이어진 부분들의 색인 [i..j] 와 그 안의 패치
for patch in 자리 차례:
  i = patch.start 가 든 부분(이음 바이트는 그 앞 부분에 속한다; start === 다음 부분의 start 인 끼워 넣기는 다음 부분)
  j = (patch.end - 1) 이 든 부분(길이 0 인 패치는 i)
  마지막 group 과 [i..j] 가 겹치면 합치고, 아니면 새 group
for group [i..j]:
  lo = parts[i].start, hi = parts[j].end
  새바이트 = applyPatches(before.bytes.subarray(lo, hi), group 의 패치를 lo 만큼 당긴 것)
  새참조 = ctx.register(ctx.flateStream(새바이트))
  새 배열에서 parts[i..j] 자리를 새참조 하나로 바꾼다; parts[i..j].raw 를 dropped 에 넣는다
```

마지막 부분 뒤의 이음 바이트(끝의 `0x0a`)를 고치는 패치는 만들지 않는다(계획기는 찍기 명령 안과 명령 사이에만 패치를 둔다). 그래도 오면 마지막 부분에 속하는 것으로 보고 `hi` 를 넘는 부분은 `RangeError`.

- [ ] **Step 4: 통과를 확인한다**

Run: `node --test src/engine/content-tokens.test.ts src/engine/text-show.test.ts src/engine/line-patch.test.ts src/engine/page-content.test.ts && npm test && npm run typecheck`
Expected: 모두 PASS, 타입 오류 0. `content-tokens.ts` 를 쓰는 기존 시험(`build-type3`·`build-flatten-geom` 등)이 그대로 통과한다.

- [ ] **Step 5: 커밋한다**

```bash
git add src/engine/content-tokens.ts src/engine/content-tokens.test.ts src/engine/content-balance.ts src/engine/text-show.ts src/engine/text-show.test.ts src/engine/line-patch.ts src/engine/line-patch.test.ts src/engine/page-content.ts src/engine/page-content.test.ts
git commit -m "엔진: 내용 명령 읽기·쓰기 — 찍기 조각의 바이트 자리와 닿은 스트림만 갈아 끼우기(4단계 A 과제 2)"
```

**보고에 한 줄:** pdf-lib 의 `PDFContext.flateStream`·`register`·`PDFArray` 를 어디서 확인했는지.

---

## Task 3: 폰트 읽기 — 코드 ↔ 글자, 폭, 내장 여부

**Files:**
- Create: `scripts/gen-font-tables.mjs`, `scripts/gen-font-tables.test.mjs`, `src/engine/font-tables.ts`(생성물), `src/engine/line-cmap.ts`, `src/engine/line-tounicode.ts`, `src/engine/line-font-simple.ts`, `src/engine/line-font-type0.ts`, `src/engine/line-font.ts`, `src/engine/test-support/line-docs.ts`, 각 `.test.ts`
- Test: `src/engine/line-cmap.test.ts`, `src/engine/line-tounicode.test.ts`, `src/engine/line-font.test.ts`, `scripts/gen-font-tables.test.mjs`

**먼저 읽는다:** 실험 코드(동작의 참고 — import 금지) `spike/lib/font-info.mjs`·`cmap.mjs`·`pdfjs-data.mjs`, `node_modules/pdfjs-dist/cmaps/`(파일 이름·`.bcmap` 확장자), `scripts/copy-pdfjs-assets.mjs`(복사되는 폴더), `scripts/third-party-notices.mjs`(고지 생성 방식), `src/engine/build-resource-graph.ts`(`pageResources`·`subdict`·`isType3`), `src/engine/page-geometry.ts`(`inheritedRaw`).

**Interfaces**

Consumes: `decodeContentStream`(과제 2 가 내보낸 것 — CMap·ToUnicode 스트림 풀기에 쓴다. 상한이 맞지 않으면 `decodeCapped` 를 직접 쓴다).

Produces:

```ts
// src/engine/line-cmap.ts
/** 미리 정의된 CMap 의 bcmap 바이트를 준다. 없으면 null */
export type CMapLoader = (name: string) => Promise<Uint8Array | null>;
export interface CodeUnit { readonly code: number; readonly bytes: number }
export interface CMap {
  readonly vertical: boolean;
  /** 데이터 바이트를 코드로 나눈다(codespace — 가장 짧게 맞는 범위). 맞는 범위가 없으면 null */
  split(data: Uint8Array): CodeUnit[] | null;
  /** 코드 → CID(없으면 null) */
  cid(code: number, bytes: number): number | null;
  /** CID → 이 CMap 이 그 CID 로 보내는 코드들(역방향) */
  codesOf(cid: number): readonly CodeUnit[];
}
export function parseEmbeddedCMap(stream: Uint8Array, use: CMap | null): CMap;
export function parseBinaryCMap(bcmap: Uint8Array, use: CMap | null): CMap;
/** 이름으로 읽는다(usecmap 을 따라간다). Identity-H·Identity-V 는 로더 없이 만든다 */
export function loadNamedCMap(name: string, load: CMapLoader): Promise<CMap | null>;
/** bcmap 머리의 usecmap 이름(없으면 null) */
export function usedCMapName(bcmap: Uint8Array): string | null;

// src/engine/line-tounicode.ts
/** ToUnicode CMap → 코드(바이트 수 포함) → 글자열 */
export interface ToUnicode { text(code: number, bytes: number): string | null; codesOf(text: string): readonly CodeUnit[] }
export function parseToUnicode(stream: Uint8Array): ToUnicode;

// src/engine/line-font.ts
export type FontTrouble = "broken" | "cmap-unavailable" | "type3-matrix";
export interface LineFont {
  /** 사전의 신원: 간접 객체면 "12 0 R", 직접 사전이면 "direct:<읽은 차례>" */
  readonly id: string;
  readonly kind: "simple" | "type0" | "type3";
  /** /BaseFont 에서 부분 집합 꼬리표(^[A-Z]{6}\+)를 뺀 이름. 없으면 "" */
  readonly baseName: string;
  /** 폰트 프로그램(/FontFile·/FontFile2·/FontFile3)이 들어 있다. Type 3 은 늘 true */
  readonly embedded: boolean;
  readonly vertical: boolean;
  /** 이 폰트를 믿고 읽을 수 없는 까닭(그 글자들은 믿을 수 없음 표시를 받는다) */
  readonly trouble: FontTrouble | null;
  split(data: Uint8Array): CodeUnit[] | null;
  /** 코드 → 글자열(대응표 없으면 null). 한 코드가 여러 글자면 길이 2 이상 */
  text(unit: CodeUnit): string | null;
  /** 코드 → 폭(1/1000 글자 공간). 폭 표에 근거가 없으면 null */
  width(unit: CodeUnit): number | null;
  /** 글자 → 그 글자로 읽히는 코드 후보(ToUnicode 의 역, 그다음 인코딩·미리 정의된 CMap 의 역). 차례가 정해져 있다(코드 오름차순) */
  codesFor(char: string): readonly CodeUnit[];
  /** 낱말 간격(Tw)이 붙는 코드인가(1바이트 코드 32) */
  isSpace(unit: CodeUnit): boolean;
}
export interface FontReader { read(raw: PDFObject | undefined): Promise<LineFont> }
export function createFontReader(ctx: PDFContext, loadCMap: CMapLoader): FontReader;

// src/engine/test-support/line-docs.ts
export const nodeCMaps: CMapLoader;                       // node_modules/pdfjs-dist/cmaps 에서 읽는다
export function widthsOf(map: Readonly<Record<string, number>>, first: number, last: number, fallback?: number): number[];
export function toUnicodeCMap(pairs: Readonly<Record<number, string>>, codeBytes: 1 | 2): string;
export interface SimpleFontSpec { base?: string; subtype?: "Type1" | "TrueType"; first?: number; last?: number; widths?: readonly number[] | null;
  encoding?: PdfLiteral; toUnicode?: string; embedded?: boolean }
export function simpleFont(ctx: PDFContext, spec?: SimpleFontSpec): PDFRef;
export interface Type0FontSpec { base?: string; encoding?: string; w?: PdfLiteral; dw?: number; toUnicode?: string; embedded?: boolean;
  ordering?: readonly [string, string, number] }
export function type0Font(ctx: PDFContext, spec?: Type0FontSpec): PDFRef;
/** 쪽마다 내용 문자열(들)과 폰트 자원을 가진 문서. fonts 는 자원 이름 → 폰트 사전 참조 */
export function lineDoc(pages: readonly (string | readonly string[])[], fonts: (ctx: PDFContext) => Readonly<Record<string, PDFRef>>): Promise<PDFDocument>;
```

**규칙**

- **생성물 `font-tables.ts`**: `export type EncodingName = "StandardEncoding" | "WinAnsiEncoding" | "MacRomanEncoding" | "MacExpertEncoding" | "SymbolSetEncoding" | "ZapfDingbatsEncoding"`, `export const ENCODINGS: Readonly<Record<EncodingName, readonly string[]>>`(256칸 글리프 이름, 빈 자리는 `""`), `export const GLYPH_UNICODE: Readonly<Record<string, number>>`(글리프 이름 → 코드 포인트), `export const ZAPF_UNICODE`(ZapfDingbats 글리프 이름표). 머리에 "생성물 — `node scripts/gen-font-tables.mjs` 로 다시 만든다, 출처 pdfjs-dist 6.5.438" 주석. 생성 스크립트는 `node_modules/pdfjs-dist` 에서 표를 뽑는다 — 실험의 `spike/lib/pdfjs-data.mjs` 가 뽑는 자리를 읽고 다시 짠다. `scripts/gen-font-tables.test.mjs` 는 "커밋된 `src/engine/font-tables.ts` 의 내용 = 스크립트가 지금 만드는 내용"을 본다(PDF.js 를 올리면 실패해 알려 준다). **확인하고 쓴다:** 이 표를 제품에 싣는 것이 고지 대상인지 `scripts/third-party-notices.mjs` 의 pdfjs-dist 항목으로 확인하고, 빠졌으면 같은 과제에서 고지를 더한다(보고에 적는다).
- **글리프 이름 → 글자**: `GLYPH_UNICODE` 에 없으면 `uniXXXX`(4자리 16진 묶음)·`uXXXX`~`uXXXXXX` 꼴을 읽는다. 그래도 모르면 그 코드는 글자 없음(`null`).
- **단순 폰트**: 인코딩 = `/Encoding` 이름 또는 사전(`/BaseEncoding` + `/Differences`). 기본은 **내장되지 않은 기호 아닌 폰트면 StandardEncoding**, 그 밖(내장 TrueType 등)은 인코딩을 모르는 것으로 본다 — 실험의 `simpleGlyphNames` 의 조건을 읽고 같게 한다. 글자열은 ToUnicode 가 있으면 그것이 이긴다(코드마다). 폭은 `/FirstChar`·`/Widths`(범위 밖은 기술자의 `/MissingWidth`, 그것도 없으면 `null`). `/Widths` 가 없으면(표준 14 폰트의 생략형) 모든 코드의 폭이 `null` 이다 — 그 줄은 과제 5 에서 `"no-widths"`. Type 3 은 `/FontMatrix` 의 가로 배율 ÷ 0.001 을 폭에 곱하고, 행렬이 `[a 0 0 d 0 0]` 꼴이 아니면 `trouble: "type3-matrix"`.
- **합성 폰트**: `/Encoding` 이 이름이면 `loadNamedCMap`, 스트림이면 `parseEmbeddedCMap`(그 스트림의 `/UseCMap` 을 따른다). 읽지 못하면 `trouble: "cmap-unavailable"`. 폭은 `/W`(두 꼴 `c [w…]`·`c1 c2 w`)와 `/DW`(기본 1000)를 CID 로 찾는다 — 합성 폰트는 `/DW` 기본값이 있어 폭이 늘 있다. 글자열은 ToUnicode, 없으면 미리 정의된 CMap 의 역방향: CID → `Adobe-{Registry 순서}-UCS2`(`/CIDSystemInfo` 의 `/Ordering` 이 `Korea1`·`Japan1`·`GB1`·`CNS1` 일 때만) CMap 으로 유니코드. `codesFor(char)` 는 ToUnicode 의 역 → (없으면) UCS2 CMap 의 역으로 CID 를 찾고 인코딩 CMap 의 `codesOf(cid)`.
- **`codesFor` 와 `text` 는 서로 다른 표에서 나올 수 있다**(ToUnicode 가 있는 내장되지 않은 폰트에서 `codesFor` 가 ToUnicode 에 없는 글자를 인코딩으로 찾는 경우). 그래서 과제 7 의 되읽기 검사가 있다 — 여기서 둘을 억지로 맞추지 않는다.
- **`embedded`**: 단순 폰트는 `/FontDescriptor` 의, 합성 폰트는 `/DescendantFonts[0]/FontDescriptor` 의 `/FontFile`·`/FontFile2`·`/FontFile3` 가운데 하나가 스트림이면 참.
- **신원 `id`**: `read(raw)` 에 준 값이 `PDFRef` 면 그 문자열, 직접 사전이면 읽은 차례 번호. 같은 `raw` 는 같은 `LineFont` 객체를 돌려준다(사전마다 한 번 읽는다).
- **CMap 이름 검사**: `loadNamedCMap` 은 이름이 `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` 가 아니면 로더를 부르지 않고 `null`(문서가 준 이름이 주소가 된다 — 경로 문자를 막는다).
- 어느 함수도 문서가 깨졌다고 던지지 않는다 — 읽지 못한 폰트는 `trouble: "broken"` 인 `LineFont`(모든 조회가 `null`/`[]`)다.

- [ ] **Step 1: 시험 도우미와 실패하는 시험을 쓴다**

`src/engine/test-support/line-docs.ts`(시험 전용 — 제품 코드가 import 하지 않는다):

```ts
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import type { CMapLoader } from "../line-cmap.ts";
import type { PdfLiteral } from "./synthetic-pdf.ts";

const CMAP_DIR = new URL("../../../node_modules/pdfjs-dist/cmaps/", import.meta.url);

export const nodeCMaps: CMapLoader = async (name) => {
  try {
    return new Uint8Array(await readFile(fileURLToPath(new URL(`${name}.bcmap`, CMAP_DIR))));
  } catch {
    return null;
  }
};

const bytesOf = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const hex = (n: number, digits: number): string => n.toString(16).toUpperCase().padStart(digits, "0");
const utf16 = (s: string): string => [...s].flatMap((ch) => { const cp = ch.codePointAt(0)!; return cp > 0xffff ? [0xd800 + ((cp - 0x10000) >> 10), 0xdc00 + ((cp - 0x10000) & 0x3ff)] : [cp]; }).map((u) => hex(u, 4)).join("");

/** 글자 → 폭 표로 /Widths 배열(first~last, 없는 글자는 fallback) */
export function widthsOf(map: Readonly<Record<string, number>>, first: number, last: number, fallback = 500): number[] {
  return Array.from({ length: last - first + 1 }, (_, i) => map[String.fromCharCode(first + i)] ?? fallback);
}

export function toUnicodeCMap(pairs: Readonly<Record<number, string>>, codeBytes: 1 | 2): string {
  const d = codeBytes * 2;
  const rows = Object.entries(pairs).map(([code, text]) => `<${hex(Number(code), d)}> <${utf16(text)}>`);
  return [
    "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def /CMapType 2 def",
    `1 begincodespacerange <${hex(0, d)}> <${hex(codeBytes === 1 ? 0xff : 0xffff, d)}> endcodespacerange`,
    `${rows.length} beginbfchar`, ...rows, "endbfchar", "endcmap CMapName currentdict /CMap defineresource pop end end",
  ].join("\n");
}

export interface SimpleFontSpec {
  base?: string; subtype?: "Type1" | "TrueType"; first?: number; last?: number; widths?: readonly number[] | null;
  encoding?: PdfLiteral; toUnicode?: string; embedded?: boolean;
}

/** 단순 폰트 사전. 기본: 내장되지 않은 Type1 /TestSans, WinAnsi, 32~126, 폭은 모두 500 */
export function simpleFont(ctx: PDFContext, spec: SimpleFontSpec = {}): PDFRef {
  const first = spec.first ?? 32, last = spec.last ?? 126;
  const base = spec.base ?? "TestSans";
  const descriptor: Record<string, PdfLiteral> = { Type: "FontDescriptor", FontName: base, Flags: 32, MissingWidth: 0 };
  if (spec.embedded === true) descriptor.FontFile2 = ctx.register(ctx.stream(Uint8Array.of(0)));
  const dict: Record<string, PdfLiteral> = {
    Type: "Font", Subtype: spec.subtype ?? "Type1", BaseFont: base, Encoding: spec.encoding ?? "WinAnsiEncoding",
    FontDescriptor: ctx.register(ctx.obj(descriptor)),
  };
  if (spec.widths !== null) Object.assign(dict, { FirstChar: first, LastChar: last, Widths: [...(spec.widths ?? widthsOf({}, first, last))] });
  if (spec.toUnicode !== undefined) dict.ToUnicode = ctx.register(ctx.stream(bytesOf(spec.toUnicode)));
  return ctx.register(ctx.obj(dict));
}

export interface Type0FontSpec {
  base?: string; encoding?: string; w?: PdfLiteral; dw?: number; toUnicode?: string; embedded?: boolean; ordering?: readonly [string, string, number];
}

/** 합성 폰트 사전. 기본: 내장되지 않은 /TestCID, Identity-H, Adobe-Identity-0, /DW 1000 */
export function type0Font(ctx: PDFContext, spec: Type0FontSpec = {}): PDFRef {
  const base = spec.base ?? "TestCID";
  const [registry, ordering, supplement] = spec.ordering ?? ["Adobe", "Identity", 0];
  const descriptor: Record<string, PdfLiteral> = { Type: "FontDescriptor", FontName: base, Flags: 4 };
  if (spec.embedded === true) descriptor.FontFile2 = ctx.register(ctx.stream(Uint8Array.of(0)));
  const child: Record<string, PdfLiteral> = {
    Type: "Font", Subtype: "CIDFontType2", BaseFont: base, DW: spec.dw ?? 1000,
    CIDSystemInfo: { Registry: ctx.obj(registry) as never, Ordering: ctx.obj(ordering) as never, Supplement: supplement },
    FontDescriptor: ctx.register(ctx.obj(descriptor)),
  };
  if (spec.w !== undefined) child.W = spec.w;
  const dict: Record<string, PdfLiteral> = {
    Type: "Font", Subtype: "Type0", BaseFont: base, Encoding: spec.encoding ?? "Identity-H", DescendantFonts: [ctx.register(ctx.obj(child))],
  };
  if (spec.toUnicode !== undefined) dict.ToUnicode = ctx.register(ctx.stream(bytesOf(spec.toUnicode)));
  return ctx.register(ctx.obj(dict));
}

/** 쪽마다 내용(문자열 하나 또는 스트림 여러 개)과 같은 폰트 자원을 가진 612×792 문서 */
export async function lineDoc(pages: readonly (string | readonly string[])[], fonts: (ctx: PDFContext) => Readonly<Record<string, PDFRef>>): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const font = fonts(ctx);
  for (const content of pages) {
    const page = doc.addPage([612, 792]);
    const streams = (typeof content === "string" ? [content] : [...content]).map((c) => ctx.register(ctx.stream(bytesOf(c))));
    page.node.set(PDFName.of("Contents"), ctx.obj(streams));
    page.node.set(PDFName.of("Resources"), ctx.obj({ Font: { ...font } }));
  }
  return PDFDocument.load(await doc.save({ useObjectStreams: false }), { updateMetadata: false });
}
```

**확인하고 쓴다:** `CIDSystemInfo` 의 `/Registry`·`/Ordering` 은 **문자열**(`(Adobe)`)이어야 한다 — `ctx.obj("Adobe")` 는 이름(`/Adobe`)을 만든다. pdf-lib 의 `PDFString.of`(또는 `PDFHexString`)의 이름을 타입 정의에서 확인해 문자열로 넣는다(위 코드의 `ctx.obj(registry) as never` 두 곳을 그것으로 바꾼다). `ctx.stream`·`ctx.obj` 가 받는 리터럴 꼴은 `src/engine/test-support/synthetic-pdf.ts` 가 쓰는 방식과 같다.

`src/engine/line-font.test.ts`(핵심 사례 — 전부 쓴다):

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName } from "@cantoo/pdf-lib";
import { createFontReader, type LineFont } from "./line-font.ts";
import { lineDoc, nodeCMaps, simpleFont, toUnicodeCMap, type0Font, widthsOf } from "./test-support/line-docs.ts";

async function read(make: Parameters<typeof lineDoc>[1]): Promise<Record<string, LineFont>> {
  const doc = await lineDoc(["BT ET"], make);
  const res = doc.getPage(0).node.Resources()!;
  const fonts = doc.context.lookup(res.get(PDFName.of("Font"))) as { entries(): [PDFName, unknown][] };
  const reader = createFontReader(doc.context, nodeCMaps);
  const out: Record<string, LineFont> = {};
  for (const [name, raw] of fonts.entries()) out[name.decodeText()] = await reader.read(raw as never);
  return out;
}
const u1 = (code: number) => ({ code, bytes: 1 });
const u2 = (code: number) => ({ code, bytes: 2 });

test("단순 폰트: WinAnsi 인코딩, 폭 표, 내장되지 않음", async () => {
  const { F1 } = await read((c) => ({ F1: simpleFont(c, { widths: widthsOf({ A: 600, i: 250, " ": 280 }, 32, 126) }) }));
  assert.equal(F1!.kind, "simple");
  assert.equal(F1!.embedded, false);
  assert.equal(F1!.baseName, "TestSans");
  assert.equal(F1!.trouble, null);
  assert.deepEqual(F1!.split(Uint8Array.of(65, 105)), [u1(65), u1(105)]);
  assert.equal(F1!.text(u1(65)), "A");
  assert.equal(F1!.text(u1(0x80)), "€");
  assert.equal(F1!.width(u1(65)), 600);
  assert.equal(F1!.width(u1(105)), 250);
  assert.equal(F1!.width(u1(200)), 0); // 범위 밖 = MissingWidth(0)
  assert.deepEqual(F1!.codesFor("A"), [u1(65)]);
  assert.equal(F1!.isSpace(u1(32)), true);
  assert.equal(F1!.isSpace(u1(65)), false);
});

test("단순 폰트: Differences 와 uniXXXX 글리프 이름", async () => {
  const { F1 } = await read((c) => ({ F1: simpleFont(c, { encoding: { Type: "Encoding", BaseEncoding: "WinAnsiEncoding", Differences: [65, "B", "uniAC00"] } }) }));
  assert.equal(F1!.text(u1(65)), "B");
  assert.equal(F1!.text(u1(66)), "가");
  assert.deepEqual(F1!.codesFor("B"), [u1(65)]); // 66 은 이제 "가"
});

test("단순 폰트: ToUnicode 가 코드마다 이기고, codesFor 는 ToUnicode 에 없으면 인코딩으로 찾는다", async () => {
  const { F1 } = await read((c) => ({ F1: simpleFont(c, { toUnicode: toUnicodeCMap({ 0x80: "X" }, 1) }) }));
  assert.equal(F1!.text(u1(0x80)), "X");
  assert.equal(F1!.text(u1(65)), "A");
  assert.deepEqual(F1!.codesFor("€"), [u1(0x80)]); // 인코딩의 역 — 되읽으면 "X" 다(과제 7 의 검사 2)
});

test("단순 폰트: 폭 표가 없으면 폭의 근거가 없다", async () => {
  const { F1 } = await read((c) => ({ F1: simpleFont(c, { base: "Helvetica", widths: null }) }));
  assert.equal(F1!.width(u1(65)), null);
  assert.equal(F1!.text(u1(65)), "A");
});

test("꼬리표를 뺀 이름과 내장 여부", async () => {
  const { F1 } = await read((c) => ({ F1: simpleFont(c, { base: "ABCDEF+NanumGothic", subtype: "TrueType", embedded: true }) }));
  assert.equal(F1!.baseName, "NanumGothic");
  assert.equal(F1!.embedded, true);
});

test("합성 폰트 Identity-H: 2바이트 코드, /W 두 꼴과 /DW, ToUnicode", async () => {
  const { F1 } = await read((c) => ({ F1: type0Font(c, { w: [1, [600, 700], 10, 12, 250], dw: 900, toUnicode: toUnicodeCMap({ 1: "가", 2: "나", 3: "fi" }, 2), embedded: true }) }));
  assert.equal(F1!.kind, "type0");
  assert.deepEqual(F1!.split(Uint8Array.of(0, 1, 0, 2)), [u2(1), u2(2)]);
  assert.equal(F1!.split(Uint8Array.of(0, 1, 0)), null);
  assert.deepEqual([F1!.width(u2(1)), F1!.width(u2(2)), F1!.width(u2(11)), F1!.width(u2(99))], [600, 700, 250, 900]);
  assert.equal(F1!.text(u2(1)), "가");
  assert.equal(F1!.text(u2(3)), "fi"); // 한 코드가 두 글자(합자)
  assert.equal(F1!.text(u2(4)), null);
  assert.deepEqual(F1!.codesFor("나"), [u2(2)]);
  assert.equal(F1!.isSpace(u2(32)), false); // 2바이트 코드 32 에는 Tw 가 붙지 않는다
  assert.equal(F1!.vertical, false);
});

test("합성 폰트: Identity-V 는 세로쓰기", async () => {
  const { F1 } = await read((c) => ({ F1: type0Font(c, { encoding: "Identity-V" }) }));
  assert.equal(F1!.vertical, true);
});

test("합성 폰트: 미리 정의된 CMap(KSCms-UHC-H)의 정방향·역방향이 EUC-KR 과 같다", async () => {
  const { F1 } = await read((c) => ({ F1: type0Font(c, { base: "Batang", encoding: "KSCms-UHC-H", ordering: ["Adobe", "Korea1", 1] }) }));
  assert.equal(F1!.trouble, null);
  const euc = new TextDecoder("euc-kr");
  // 1바이트(영문)와 2바이트(한글)가 섞인 codespace
  assert.deepEqual(F1!.split(Uint8Array.of(0x41, 0xb0, 0xa1, 0x42)), [u1(0x41), u2(0xb0a1), u1(0x42)]);
  for (const [hi, lo] of [[0xb0, 0xa1], [0xb3, 0xaa], [0xc7, 0xd1], [0xb1, 0xdb]] as const) {
    const want = euc.decode(Uint8Array.of(hi, lo));
    assert.equal(F1!.text(u2(hi * 256 + lo)), want);
    assert.ok(F1!.codesFor(want).some((u) => u.code === hi * 256 + lo && u.bytes === 2), want);
  }
  assert.equal(F1!.text(u1(0x41)), "A");
  assert.equal(F1!.isSpace(u1(32)), true);
});

test("읽지 못하는 CMap 이름은 cmap-unavailable — 던지지 않는다", async () => {
  const { F1, F2 } = await read((c) => ({ F1: type0Font(c, { encoding: "No-Such-CMap-H" }), F2: type0Font(c, { encoding: "../x" }) }));
  assert.equal(F1!.trouble, "cmap-unavailable");
  assert.equal(F2!.trouble, "cmap-unavailable");
  assert.equal(F1!.split(Uint8Array.of(0, 1)), null);
});

test("같은 사전은 같은 LineFont 이고 신원은 객체 번호다", async () => {
  const doc = await lineDoc(["BT ET", "BT ET"], (c) => ({ F1: simpleFont(c) }));
  const reader = createFontReader(doc.context, nodeCMaps);
  const raw = (i: number) => (doc.context.lookup(doc.getPage(i).node.Resources()!.get(PDFName.of("Font"))) as { get(n: PDFName): unknown }).get(PDFName.of("F1"));
  const a = await reader.read(raw(0) as never), b = await reader.read(raw(1) as never);
  assert.equal(a, b);
  assert.match(a.id, /^\d+ \d+ R$/);
});
```

`line-cmap.test.ts`·`line-tounicode.test.ts` 는 같은 방식으로 다음을 고정한다(각각 시험 하나씩, 입력은 시험 안의 문자열): 내장 CMap 의 `begincodespacerange`·`begincidchar`·`begincidrange`·`usecmap`; bcmap 의 `usedCMapName("KSCms-UHC-V")` 가 `"KSCms-UHC-H"` 이고 `vertical` 이 참; `split` 이 겹치는 codespace 에서 짧은 범위를 먼저 맞춤; ToUnicode 의 `bfchar`·`bfrange`(끝 값 하나 꼴과 배열 꼴 `[<…> <…>]`)·대리 쌍(`<D83DDE00>` → "😀")·한 코드가 여러 글자; `parseToUnicode` 의 `codesOf("가")` 가 코드 오름차순.

`scripts/gen-font-tables.test.mjs`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateFontTables } from "./gen-font-tables.mjs";

test("커밋된 font-tables.ts 는 설치본 pdfjs-dist 에서 다시 만든 것과 같다", () => {
  const committed = readFileSync(new URL("../src/engine/font-tables.ts", import.meta.url), "utf8");
  assert.equal(committed, generateFontTables());
});

test("표의 몇 자리를 손으로 확인한다", async () => {
  const t = await import("../src/engine/font-tables.ts");
  assert.equal(t.ENCODINGS.WinAnsiEncoding[0x80], "Euro");
  assert.equal(t.ENCODINGS.WinAnsiEncoding[65], "A");
  assert.equal(t.ENCODINGS.StandardEncoding[0xae], "fi");
  assert.equal(t.ENCODINGS.MacRomanEncoding[0x80], "Adieresis");
  assert.equal(t.GLYPH_UNICODE.Euro, 0x20ac);
  assert.equal(t.GLYPH_UNICODE.space, 0x20);
  for (const name of Object.keys(t.ENCODINGS)) assert.equal(t.ENCODINGS[name].length, 256, name);
});
```

- [ ] **Step 2: 실패를 확인한다**

Run: `node --test src/engine/line-cmap.test.ts src/engine/line-tounicode.test.ts src/engine/line-font.test.ts scripts/gen-font-tables.test.mjs`
Expected: FAIL — `Cannot find module`(새 모듈들).

- [ ] **Step 3: 구현한다**

차례: ① `gen-font-tables.mjs`(내보내는 함수 `generateFontTables(): string`, 직접 실행하면 파일을 쓴다) → 실행해 `font-tables.ts` 를 만든다 ② `line-cmap.ts` ③ `line-tounicode.ts` ④ `line-font-simple.ts`·`line-font-type0.ts` ⑤ `line-font.ts`.

bcmap 이진 꼴은 문서가 아니라 **설치본 PDF.js 의 읽는 코드**가 기준이다 — `node_modules/pdfjs-dist/build/pdf.worker.mjs` 에서 `BinaryCMapReader`(또는 그 일을 하는 부분)를 찾아 읽고, 실험의 `spike/lib/cmap.mjs` 와 견줘 다시 짠다. 시험의 정답은 Node 의 `TextDecoder("euc-kr")`(위 시험)이라 PDF.js·실험 코드와 독립이다.

`split` 의 규칙(codespace 가 섞인 CMap): 지금 자리에서 1바이트 범위에 맞으면 1바이트, 아니면 2·3·4바이트 범위를 차례로 본다. 어느 것에도 맞지 않으면 `null`(그 찍기 명령의 글자들은 믿을 수 없음 — 과제 4).

`createFontReader.read`: `raw` 를 `ctx.lookup` 으로 풀어 사전이 아니면 `broken`. `/Subtype` 이 `Type0` 이면 `line-font-type0.ts`, `Type3` 이면 `line-font-simple.ts`(Type 3 갈래), 그 밖은 단순 폰트. 캐시는 `Map<PDFObject, Promise<LineFont>>`(같은 `raw` → 같은 약속).

- [ ] **Step 4: 통과를 확인한다**

Run: `node --test src/engine/line-cmap.test.ts src/engine/line-tounicode.test.ts src/engine/line-font.test.ts scripts/gen-font-tables.test.mjs && npm test && npm run typecheck`
Expected: 모두 PASS, 타입 오류 0.

- [ ] **Step 5: 커밋한다**

```bash
git add scripts/gen-font-tables.mjs scripts/gen-font-tables.test.mjs src/engine/font-tables.ts src/engine/line-cmap.ts src/engine/line-cmap.test.ts src/engine/line-tounicode.ts src/engine/line-tounicode.test.ts src/engine/line-font-simple.ts src/engine/line-font-type0.ts src/engine/line-font.ts src/engine/line-font.test.ts src/engine/test-support/line-docs.ts
git commit -m "엔진: 폰트 읽기 — 코드와 글자·폭·내장 여부, 미리 정의된 CMap 은 주입식 로더(4단계 A 과제 3)"
```

**보고에 한 줄:** bcmap 읽기를 설치본 PDF.js 의 어느 코드로 확인했는지, pdf-lib 의 `PDFString`·`ctx.stream` 을 어디서 확인했는지, 고지 파일을 고쳤는지.

---

## Task 4: 글자 목록 — 원점·전진·상태·바이트 자리

**Files:**
- Create: `src/engine/line-glyph-state.ts`, `src/engine/line-glyphs.ts`, `src/engine/line-resources.ts`, `src/engine/line-limits.ts`, 각 `.test.ts`
- Test: `src/engine/line-glyph-state.test.ts`, `src/engine/line-glyphs.test.ts`

**먼저 읽는다:** 실험의 추출기 `spike/lib/text-run.mjs`(연산자별 전이와 믿을 수 없음 까닭 — 참고만), `src/engine/content-tokens.ts`(과제 2 가 넓힌 `start`·`at`), `src/engine/build-resource-graph.ts`(`pageResources`·`subdict`·`ownResources`), `src/engine/pdfjs-command-split.ts`(`splitLikePdfjs` — 붙어 적힌 연산자를 PDF.js 처럼 가르는 규칙. `content-balance.ts` 가 쓰는 방식 그대로 쓴다), `src/core/coords.ts`(`Matrix`).

**Interfaces**

Consumes: `iterateContentOps`(spans), `parseShow`·`ShowPiece`, `LineFont`·`FontReader`·`CodeUnit`.

Produces:

```ts
// src/engine/line-limits.ts — 엔진 쪽 수치는 여기에만
export const WIDTH_TOL_UNITS = 0.5;        // 폭 한도(1/1000em) — 글자마다·누적
export const WIDTH_EXACT_UNITS = 1e-6;     // 이 안이면 "폭이 같다"(D15)
export const BASELINE_TOL_PT = 0.5;        // 같은 줄의 기준선 허용
export const LINE_GAP_EM = 1.5;            // 이 틈을 넘으면 줄을 끊는다
export const LINE_BACK_EM = 0.5;           // 이만큼 넘게 뒤로 가면 줄을 끊는다(D8)
export const WORD_GAP_EM = 0.2;            // 가상의 공백 문턱(D8)
export const DEFAULT_GAP_EM = 0.25;        // 낱말 틈이 없는 줄에 공백을 칠 때의 폭
export const LAYOUT_GAP_EM = 0.5;          // 배치 타당성
export const VERIFY_TOL_PT = 1e-3;         // 편집 뒤 확인의 원점 허용
export const BOX_BELOW_EM = 0.22, BOX_ABOVE_EM = 0.88;   // 줄 상자(D9)
export const PRINT_GRID = 100;             // 지문의 원점 반올림(1/100 pt)
export const PAGE_READ_LIMIT = 32;         // 엔진이 드는 쪽 읽기 수
export const GLYPH_SET_CHUNK = 16;         // 찍힌 글자 집합을 한 번에 훑는 쪽 수
export const FORM_DEPTH_LIMIT = 8;         // 폼 따라가기 깊이

// src/engine/line-glyphs.ts
export type GlyphTrouble = "font-missing" | "gs-font" | "font-broken" | "codespace" | "width-unknown" | "after-unknown" | "type3-matrix";
export interface GlyphState {
  /** 채움색의 지문: 마지막 채움색 명령과 피연산자(색 공간 포함)를 한 줄로 */
  readonly fill: string;
  /** Tf 의 크기 */
  readonly size: number;
  readonly hScale: number;     // Tz / 100
  readonly rise: number;       // Ts
  readonly tc: number; readonly tw: number;
  readonly mode: number;       // Tr
  /** 잘라내기 세대(W·W* 또는 Tr 4~7 로 바뀌면 달라진다) */
  readonly clip: number;
  /** 폰트 사전의 신원(LineFont.id) */
  readonly font: string;
}
export interface Glyph {
  readonly k: number;                       // 쪽에서 찍힌 차례
  readonly unit: CodeUnit;
  readonly text: string | null;             // 대응표가 없으면 null
  readonly font: LineFont;
  /** 쪽 자원의 폰트 이름(Tf 의 이름). gs 로 고른 폰트·폼 안이면 null */
  readonly fontName: string | null;
  /** 원점(기본 사용자 공간 — CTM·글자 올림 포함) */
  readonly x: number; readonly y: number;
  /** 전진 벡터(기본 사용자 공간 — 폭·Tc·Tw·Tz 포함. 뒤의 TJ 조정값은 들지 않는다) */
  readonly ax: number; readonly ay: number;
  /** 1/1000 글자 공간 1 단위의 길이(pt, 진행 방향) = |size × hScale × 행렬 배율| / 1000 */
  readonly unitPt: number;
  /** 유효 글자 크기(pt) = size × 세로 배율 */
  readonly sizePt: number;
  readonly state: GlyphState;
  /** 찍은 명령(PageRead.shows 의 색인). 폼 안이면 -1 */
  readonly show: number;
  /** 그 명령의 조각 색인과 조각 data 안의 바이트 자리 */
  readonly piece: number; readonly offset: number;
  readonly bad: GlyphTrouble | null;
  readonly inForm: boolean;
  /** /ActualText·/Alt·/E 가 걸린 표시 내용 안 */
  readonly marked: boolean;
}
export interface ShowOp {
  readonly op: "Tj" | "TJ" | "'" | "\"";
  /** 명령 전체(첫 피연산자~연산자 낱말 끝)와 문자열·배열 피연산자의 자리 */
  readonly start: number; readonly end: number;
  readonly operand: readonly [number, number];
  readonly pieces: readonly ShowPiece[];
  /** 이 명령이 찍은 글자 범위 [first, first + count) */
  readonly first: number; readonly count: number;
  /** 글자 묶음(BT…ET) 번호 */
  readonly block: number;
  /** 이 명령을 실행하기 직전의 글자 행렬(Tm)과 줄 행렬(Tlm), CTM */
  readonly tm: Matrix; readonly tlm: Matrix; readonly ctm: Matrix;
}
/** 자리를 정하는 명령(쪽 수준만): 다시 놓기가 고치거나 그 앞에 끼워 넣는다 */
export interface MoveOp {
  readonly op: "Td" | "TD" | "Tm" | "T*" | "BT" | "ET";
  readonly start: number; readonly end: number;
  readonly at: readonly (readonly [number, number])[];
  /** 이 명령 뒤에 처음 찍히는 글자의 k(없으면 glyphs.length) */
  readonly next: number;
}
export interface PageRead { readonly glyphs: readonly Glyph[]; readonly shows: readonly ShowOp[]; readonly moves: readonly MoveOp[] }
/** 쪽 내용을 해석한다. 문법이 깨졌으면 null(그 쪽은 "unreadable") */
export function readGlyphs(content: Uint8Array, res: ResourceView): PageRead | null;

// src/engine/line-resources.ts
export interface FormView { readonly bytes: Uint8Array; readonly matrix: Matrix; readonly res: ResourceView }
export interface ResourceView {
  font(name: string): LineFont | null;
  /** ExtGState 가 폰트를 정하는가(정하면 그 뒤 글자는 gs-font) */
  gsSetsFont(name: string): boolean;
  form(name: string): FormView | null;
  /** 표시 내용의 속성(이름으로 가리킨 것)에 /ActualText·/Alt·/E 가 있는가 */
  propsMarked(name: string): boolean;
}
/** 쪽(또는 폼)의 자원을 읽어 폰트를 미리 준비한다(폼 안의 자원까지 — 깊이 FORM_DEPTH_LIMIT, 되돌아오는 고리는 끊는다) */
export function resourceView(ctx: PDFContext, resources: PDFDict | undefined, reader: FontReader): Promise<ResourceView>;
```

**규칙(해석)**

- 글자 공간 → 기본 사용자 공간: 원점 = `[0, rise] · Tm · CTM`. 글자 하나의 전진(글자 공간) `tx = ((w / 1000) × size + tc + (font.isSpace(unit) ? tw : 0)) × hScale` 이고 `Tm ← translate(tx, 0) · Tm`. TJ 숫자 `n` 은 `tx = (−n / 1000) × size × hScale`. 세로쓰기 폰트는 글자를 내되(`font.vertical`) 전진은 가로 식으로 두지 않는다 — 원점 뒤가 모두 `after-unknown`(그 줄은 과제 5 에서 `"vertical"`).
- 연산자: `q`·`Q`(CTM·글자 상태·색·잘라내기 세대 저장·복원 — 글자 행렬 Tm·Tlm 은 저장하지 않는다), `cm`, `BT`(Tm·Tlm = 단위 행렬, 묶음 번호 +1)·`ET`, `Tf`·`Tc`·`Tw`·`Tz`·`TL`·`Tr`·`Ts`, `Td`·`TD`(TL = −ty)·`Tm`·`T*`, `Tj`·`TJ`·`'`(= `T*` + `Tj`)·`"`(= `Tw`·`Tc` 설정 + `'`), `gs`(폰트를 정하면 그 뒤 글자는 `gs-font`, `fontName` 은 null), `Do`(폼이면 `[Matrix] · CTM` 과 폼 자원으로 안을 해석, 글자는 `inForm: true`·`show: -1`), 채움색(`g`·`rg`·`k`·`cs`·`sc`·`scn` — 지문만 든다), `W`·`W*`(잘라내기 세대 +1), `BDC`·`BMC`·`EMC`(`BDC` 의 속성이 사전이면 그 안, 이름이면 `res.propsMarked(name)` — 표시가 걸리면 `EMC` 까지 `marked`). 붙어 적힌 연산자는 `splitLikePdfjs` 로 가른다(`content-balance.ts` 와 같은 쓰임).
- 믿을 수 없음: 폰트가 정해지지 않았거나 자원에 없으면 `font-missing`(그 명령의 글자는 코드 길이를 몰라 **내지 않고**, 그 뒤 글자는 다음 `Tm`·`BT` 까지 `after-unknown`). `font.trouble` 이 있으면 그 값(`broken` → `font-broken`, `cmap-unavailable` → `codespace`). `split` 이 `null` 이면 `codespace`(내지 않고 뒤는 `after-unknown`). 폭이 `null` 이면 그 글자는 `width-unknown` 이고 전진을 0 으로 둔 뒤 같은 묶음의 뒤 글자가 다음 `Tm` 까지 `after-unknown`.
- `Tr` 3(보이지 않음)·`text === null` 은 믿을 수 없음이 **아니다**(줄의 고칠 수 없는 까닭 — 과제 5).
- Type 3 글리프의 그리기 절차는 해석하지 않는다(폭은 폰트 사전의 표).
- `readGlyphs` 는 `ContentSyntaxError` 를 잡아 `null` 을 돌려준다. 그 밖의 예외는 그대로 올린다.
- `line-glyphs.ts` 의 연산자 갈래가 50줄을 넘지 않게: 글자 상태의 전이(행렬 곱·`Td`·`Tm`·`T*`·전진)는 `line-glyph-state.ts` 의 순수 함수(`TextState`·`advance`·`moveTo`·`nextLine`·`originOf`)로 두고 따로 시험한다.

- [ ] **Step 1: 실패하는 시험을 쓴다** — `src/engine/line-glyphs.test.ts`

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { createFontReader } from "./line-font.ts";
import { readGlyphs, type PageRead } from "./line-glyphs.ts";
import { resourceView } from "./line-resources.ts";
import { readPageContent } from "./page-content.ts";
import { lineDoc, nodeCMaps, simpleFont, toUnicodeCMap, type0Font, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, i: 250, " ": 280 }, 32, 126);
export async function readPage(doc: PDFDocument, i = 0): Promise<PageRead | null> {
  const leaf = doc.getPage(i).node;
  const res = await resourceView(doc.context, leaf.Resources(), createFontReader(doc.context, nodeCMaps));
  return readGlyphs(readPageContent(doc.context, leaf)!.bytes, res);
}
const one = async (content: string) => (await readPage(await lineDoc([content], (c) => ({ F1: simpleFont(c, { widths: W }) }))))!;
const xs = (r: PageRead) => r.glyphs.map((g) => Math.round(g.x * 1000) / 1000);
const ys = (r: PageRead) => r.glyphs.map((g) => Math.round(g.y * 1000) / 1000);

test("Tj: 폭만큼 전진한다", async () => {
  const r = await one("BT /F1 10 Tf 1 0 0 1 100 700 Tm (AiA) Tj ET");
  assert.deepEqual(r.glyphs.map((g) => g.text), ["A", "i", "A"]);
  assert.deepEqual(xs(r), [100, 106, 108.5]);
  assert.deepEqual(ys(r), [700, 700, 700]);
  assert.equal(r.glyphs[0]!.unitPt, 0.01);
  assert.equal(r.glyphs[0]!.sizePt, 10);
  assert.equal(r.glyphs[0]!.fontName, "F1");
});

test("TJ: 조정값은 뒤 글자의 원점을 옮기고 전진 벡터에는 들지 않는다", async () => {
  const r = await one("BT /F1 10 Tf 100 700 Td [(A) -200 (A) 100 (A)] TJ ET");
  assert.deepEqual(xs(r), [100, 108, 113]);
  assert.equal(r.glyphs[0]!.ax, 6);
});

test("Tc·Tw·Tz·Ts 가 식대로 든다", async () => {
  const r = await one("BT /F1 10 Tf 1 Tc 2 Tw 50 Tz 3 Ts 100 700 Td (A A) Tj ET");
  // A: (6 + 1) × 0.5 = 3.5, 공백: (2.8 + 1 + 2) × 0.5 = 2.9
  assert.deepEqual(xs(r), [100, 103.5, 106.4]);
  assert.deepEqual(ys(r), [703, 703, 703]);
  assert.deepEqual([r.glyphs[0]!.state.tc, r.glyphs[0]!.state.tw, r.glyphs[0]!.state.hScale, r.glyphs[0]!.state.rise], [1, 2, 0.5, 3]);
});

test("Td·TD·T*·'·\" 의 줄 옮김", async () => {
  const r = await one("BT /F1 10 Tf 100 700 Td (A) Tj 0 -12 TD (A) Tj T* (A) Tj (A) ' 1 2 (A A) \" ET");
  assert.deepEqual(ys(r), [700, 688, 676, 664, 652, 652, 652]);
  assert.deepEqual(xs(r).slice(0, 5), [100, 100, 100, 100, 100]);
  // " 는 Tw 1, Tc 2 를 정한다: A (6 + 2) → 공백 (2.8 + 2 + 1)
  assert.deepEqual(xs(r).slice(4), [100, 108, 113.8]);
  assert.deepEqual(r.shows.map((s) => s.op), ["Tj", "Tj", "Tj", "'", "\""]);
});

test("cm 과 q/Q: CTM 은 원점에 들고 Q 로 돌아온다", async () => {
  const r = await one("q 2 0 0 2 10 20 cm BT /F1 10 Tf 100 300 Td (AA) Tj ET Q BT /F1 10 Tf 100 300 Td (A) Tj ET");
  assert.deepEqual(xs(r), [210, 222, 100]);
  assert.deepEqual(ys(r), [620, 620, 300]);
  assert.equal(r.glyphs[0]!.unitPt, 0.02);
  assert.equal(r.glyphs[0]!.sizePt, 20);
  assert.deepEqual(r.shows.map((s) => s.block), [1, 2]);
});

test("바이트 자리: 글자마다 명령·조각·조각 안 자리를 안다", async () => {
  const src = "BT /F1 10 Tf 100 700 Td [(A\\051) 5 <4142>] TJ ET";
  const r = await one(src);
  assert.deepEqual(r.glyphs.map((g) => [g.show, g.piece, g.offset]), [[0, 0, 0], [0, 0, 1], [0, 2, 0], [0, 2, 1]]);
  const s = r.shows[0]!;
  assert.equal(src.slice(s.start, s.end), "[(A\\051) 5 <4142>] TJ");
  assert.equal(src.slice(s.operand[0], s.operand[1]), "[(A\\051) 5 <4142>]");
  assert.deepEqual([s.first, s.count], [0, 4]);
});

test("2바이트 코드와 ToUnicode", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td <00010002> Tj ET"], (c) => ({ F1: type0Font(c, { w: [1, [500, 1000]], toUnicode: toUnicodeCMap({ 1: "가", 2: "나" }, 2) }) }));
  const r = (await readPage(doc))!;
  assert.deepEqual(r.glyphs.map((g) => [g.text, g.unit.code, g.offset]), [["가", 1, 0], ["나", 2, 2]]);
  assert.deepEqual(xs(r), [100, 105]);
});

test("자리를 정하는 명령 목록과 그 뒤 첫 글자", async () => {
  const src = "BT /F1 10 Tf 100 700 Td (A) Tj 1 0 0 1 200 700 Tm (B) Tj ET";
  const r = await one(src);
  assert.deepEqual(r.moves.map((m) => [m.op, m.next]), [["BT", 0], ["Td", 0], ["Tm", 1], ["ET", 2]]);
  const tm = r.moves[2]!;
  assert.deepEqual(tm.at.map((a) => src.slice(a[0], a[1])), ["1", "0", "0", "1", "200", "700"]);
});

test("믿을 수 없음: 폰트 없음·gs 폰트·폭 없음 뒤", async () => {
  const none = await one("BT 100 700 Td (A) Tj /F1 10 Tf (A) Tj 1 0 0 1 5 5 Tm (A) Tj ET");
  assert.deepEqual(none.glyphs.map((g) => g.bad), ["after-unknown", null]);
  const doc = await lineDoc(["BT /F2 10 Tf 100 700 Td (AA) Tj 1 0 0 1 9 9 Tm (A) Tj ET"], (c) => ({ F2: simpleFont(c, { base: "Helvetica", widths: null }) }));
  const r = (await readPage(doc))!;
  assert.deepEqual(r.glyphs.map((g) => g.bad), ["width-unknown", "after-unknown", "width-unknown"]);
});

test("보이지 않는 글자·대응표 없는 글자는 믿을 수 없음이 아니다", async () => {
  const r = await one("BT /F1 10 Tf 3 Tr 100 700 Td (A) Tj ET");
  assert.equal(r.glyphs[0]!.bad, null);
  assert.equal(r.glyphs[0]!.state.mode, 3);
});

test("표시 내용: ActualText 가 걸린 글자", async () => {
  const r = await one("BT /F1 10 Tf 100 700 Td /Span << /ActualText (x) >> BDC (A) Tj EMC (B) Tj /P << /MCID 0 >> BDC (A) Tj EMC ET");
  assert.deepEqual(r.glyphs.map((g) => g.marked), [true, false, false]);
});

test("채움색과 잘라내기 세대가 상태에 든다", async () => {
  const r = await one("BT /F1 10 Tf 100 700 Td 1 0 0 rg (A) Tj 0 g (A) Tj ET 0 0 10 10 re W n BT /F1 10 Tf (A) Tj ET");
  const [a, b, c] = r.glyphs;
  assert.notEqual(a!.state.fill, b!.state.fill);
  assert.equal(b!.state.fill, c!.state.fill);
  assert.notEqual(b!.state.clip, c!.state.clip);
});

test("문법이 깨진 내용은 null", async () => {
  assert.equal(await readPage(await lineDoc(["BT /F1 10 Tf (A Tj ET"], (c) => ({ F1: simpleFont(c) }))), null);
});
```

폼 안의 글자(`inForm`·`show: -1`, 폼 행렬 적용, 되돌아오는 폼 고리에서 멈춤)는 `buildSynthetic` 의 `xobjects`(`kind: "form"`)로 만든 문서에 폰트 자원을 더해 시험 둘로 고정한다(폼의 `/Resources` 에 `Font` 를 `PDFName.of("Font")` 로 넣는다 — `synthetic-pdf.ts` 가 돌려주는 `PDFDocument` 를 손본다).

`line-glyph-state.test.ts` 는 순수 함수의 식을 숫자로 고정한다: `advance`(폭 600·크기 10·Tc 1·Tz 0.5 → 3.5), `moveTo`(Td 가 Tlm 기준임 — 글자를 찍은 뒤의 `Td` 는 펜이 아니라 줄 시작에서 옮긴다), `nextLine`(TL), `originOf`(rise·CTM).

- [ ] **Step 2: 실패를 확인한다**

Run: `node --test src/engine/line-glyphs.test.ts src/engine/line-glyph-state.test.ts`
Expected: FAIL — `Cannot find module './line-glyphs.ts'`.

- [ ] **Step 3: 구현한다**

행렬은 `src/core/coords.ts` 의 `Matrix`(`[a, b, c, d, e, f]`) 꼴을 쓰고 곱은 `line-glyph-state.ts` 에 `mul(m, n)`(먼저 m, 그다음 n — PDF 의 행 벡터 규칙) 하나만 둔다. `unitPt = hypot(a', b') × size × hScale / 1000`, `sizePt = hypot(c', d') × size`(여기서 `[a' b' c' d']` 는 `Tm · CTM` 의 선형 부분).

- [ ] **Step 4: 통과를 확인한다**

Run: `node --test src/engine/line-glyphs.test.ts src/engine/line-glyph-state.test.ts && npm test && npm run typecheck`
Expected: 모두 PASS, 타입 오류 0.

- [ ] **Step 5: 커밋한다**

```bash
git add src/engine/line-limits.ts src/engine/line-glyph-state.ts src/engine/line-glyph-state.test.ts src/engine/line-glyphs.ts src/engine/line-glyphs.test.ts src/engine/line-resources.ts
git commit -m "엔진: 쪽 내용의 글자 목록 — 원점·전진·상태·바이트 자리와 믿을 수 없음 표시(4단계 A 과제 4)"
```

---

## Task 5: 줄 묶기 — 번호·지문·가상의 공백·고칠 수 없는 까닭

**Files:**
- Create: `src/core/line-info.ts`, `src/engine/line-print.ts`, `src/engine/line-group.ts`, 각 `.test.ts`
- Test: `src/engine/line-print.test.ts`, `src/engine/line-group.test.ts`, `src/core/line-info.test.ts`

**먼저 읽는다:** 스펙 3.1·3.3·4, 과제 4 의 `Glyph`·`PageRead`, `src/engine/line-limits.ts`.

**Interfaces**

Consumes: `PageRead`·`Glyph`, `line-limits.ts` 의 수치.

Produces:

```ts
// src/core/line-info.ts — 엔진과 화면이 함께 쓰는 타입(전부 여기서 선언한다)
import type { LineTag, LineVerdict } from "./line-edits.ts";

/** 줄을 고칠 수 없는 까닭(스펙 3.3). 여럿이면 이 차례에서 앞선 것 하나 */
export type LineBlock = "form" | "marked-alt" | "vertical" | "rotated" | "no-unicode" | "invisible" | "no-widths" | "untrusted";
export const LINE_BLOCKS: readonly LineBlock[];
/** 쪽 수준 까닭: 글자 정보가 없다 / 엔진이 읽지 못했다(content-unwrappable 과 같은 쪽 포함) */
export type PageBlock = "no-text" | "unreadable";
/** 편집을 거절한 까닭(스펙 6.2·2.2) */
export type LineRefusal = "print-mismatch" | "blocked" | "too-long" | "glyph-missing" | "ligature" | "quote-op" | "mixed-state" | "bad-layout" | "readback" | "verify" | "conflict";

export interface LineInfo {
  readonly line: number;
  readonly print: string;
  /** 지금 글(편집이 있으면 편집 값의 글, 없으면 원본) */
  readonly text: string;
  /** 지금 모습의 상자 [x0, y0, x1, y1](PDF 기본 좌표). 줄 전부를 지웠으면 원본 상자 */
  readonly box: readonly [number, number, number, number];
  /** 읽는 차례(0부터 — D6) */
  readonly order: number;
  readonly block: LineBlock | null;
  /** 줄 첫 글자의 유효 크기(pt)와 폰트 이름(꼬리표 뺀 것) */
  readonly size: number;
  readonly fontName: string;
  /** 이 줄에 걸린 편집의 갈래(없으면 null — 편집이 없다) */
  readonly verdict: LineVerdict | null;
  /** 줄 상자가 원본 쪽의 링크·주석 상자와 겹친다 */
  readonly overAnnots: boolean;
}
export interface LinePageInfo { readonly lines: readonly LineInfo[]; readonly block: PageBlock | null }

export type LineJudgement =
  /** unchanged: 새 글이 원본과 같다(편집이 사라진다) */
  | { readonly ok: true; readonly verdict: LineVerdict; readonly unchanged: boolean }
  /** char: glyph-missing 일 때 그 글자 */
  | { readonly ok: false; readonly reason: LineRefusal; readonly block?: LineBlock; readonly char?: string };

/** 읽는 차례로 정렬한 줄(order 오름차순) */
export function inReadingOrder(lines: readonly LineInfo[]): LineInfo[];
export function tagsLabelOrder(tags: readonly LineTag[]): LineTag[];

// src/engine/line-print.ts
/** 줄 지문(D7): 글 + 첫 글자 원점(0.01pt 반올림) */
export function linePrint(text: string, x: number, y: number): string;

// src/engine/line-group.ts
export type LineUnit =
  | { readonly kind: "glyph"; readonly k: number; readonly text: string }
  /** 가상의 공백: 글자 k 앞의 틈(폭 pt) */
  | { readonly kind: "gap"; readonly before: number; readonly width: number };
export interface Line {
  readonly n: number;                      // 줄 번호(D5)
  readonly first: number; readonly last: number;   // 글자 범위 [first, last]
  readonly units: readonly LineUnit[];
  /** units 의 글을 이은 것(gap 은 " ", 대응표 없는 글자는 "�") */
  readonly text: string;
  readonly print: string;
  readonly box: readonly [number, number, number, number];
  readonly block: LineBlock | null;
}
export function groupLines(read: PageRead): Line[];
/** 줄의 기존 낱말 틈(가상의 공백과 공백 글자의 전진)의 중앙값(pt). 없으면 null */
export function wordGapOf(read: PageRead, line: Line): number | null;
```

**규칙**

- **끊기**: 글자를 찍힌 차례로 훑는다. 다음 글자 `h` 가 지금 줄의 끝 글자 `g` 와 같은 줄이려면 — ① 둘 다 쪽 수준이거나 둘 다 같은 폼 실행 안(`inForm` 이 같고 폼이 바뀌지 않음) ② 진행 방향이 같다(전진 벡터의 단위 방향 차 1e-3 안. 전진이 0 인 글자는 앞 글자의 방향을 쓴다) ③ 기준선 거리(진행 방향에 수직인 성분) ≤ `BASELINE_TOL_PT` ④ 틈 = (h 의 원점 − (g 의 원점 + g 의 전진)) 의 진행 방향 성분이 `−LINE_BACK_EM × g.sizePt` 이상 `LINE_GAP_EM × g.sizePt` 이하. 하나라도 어긋나면 새 줄. 믿을 수 없는 글자도 줄에 든다(그 줄이 `untrusted` 가 된다).
- **가상의 공백**: 같은 줄의 이웃 `g`·`h` 에서 틈 ≥ `WORD_GAP_EM × g.sizePt` 이고 `g`·`h` 의 글이 공백(`" "`·`" "`·`"　"`)이 아니면 사이에 `gap` 단위 하나.
- **번호**: 줄이 닫히는 차례가 아니라 **첫 글자의 `k` 차례**로 0부터. 글자가 하나도 없는 쪽은 줄이 없다.
- **고칠 수 없는 까닭**(`LINE_BLOCKS` 차례에서 앞선 것): 글자 가운데 `inForm` → `form` / `marked` → `marked-alt` / `font.vertical` → `vertical` / 진행 방향이 +x 가 아니거나(각 1e-3 rad 넘음) 글자 행렬이 기울었다 → `rotated` / `text === null` → `no-unicode` / `state.mode === 3` → `invisible` / `bad === "width-unknown"` 이 있고 그 폰트의 폭 표가 통째로 없다 → `no-widths` / 그 밖의 `bad` → `untrusted`.
- **상자**: D9. 진행 방향이 +x 가 아닌 줄(`rotated`)은 글자 원점들의 경계 상자에 크기만큼 여유를 둔 것.
- **지문**: `linePrint(line.text, 첫 글자 x, 첫 글자 y)`.

- [ ] **Step 1: 실패하는 시험을 쓴다**

`src/engine/line-print.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { linePrint } from "./line-print.ts";

test("지문은 16진 16자이고 같은 입력에 같다", () => {
  const p = linePrint("가나 다", 72.004, 700.001);
  assert.match(p, /^[0-9a-f]{16}$/);
  assert.equal(linePrint("가나 다", 72.004, 700.001), p);
});

test("0.01pt 안의 차는 같은 지문, 넘으면 다르다", () => {
  assert.equal(linePrint("abc", 72.001, 700), linePrint("abc", 72.004, 700));
  assert.notEqual(linePrint("abc", 72, 700), linePrint("abc", 72.02, 700));
  assert.notEqual(linePrint("abc", 72, 700), linePrint("abc", 72, 700.02));
});

test("글이 다르면 다르다(공백·자리 바뀜 포함)", () => {
  const all = ["abc", "abd", "ab c", "acb", "", "가"].map((t) => linePrint(t, 10, 10));
  assert.equal(new Set(all).size, all.length);
});

test("-0 과 0 은 같은 지문이다", () => {
  assert.equal(linePrint("a", -0.001, 0), linePrint("a", 0.001, 0));
});
```

`src/engine/line-group.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupLines, wordGapOf, type Line } from "./line-group.ts";
import { readPage } from "./line-glyphs.test.ts";
import { lineDoc, simpleFont, toUnicodeCMap, type0Font, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 300 }, 32, 126);
const lines = async (content: string): Promise<Line[]> => groupLines((await readPage(await lineDoc([content], (c) => ({ F1: simpleFont(c, { widths: W }) }))))!);
const texts = (ls: Line[]) => ls.map((l) => l.text);
const T = "BT /F1 10 Tf";

test("기준선 0.5pt 안은 같은 줄, 넘으면 다른 줄", async () => {
  assert.deepEqual(texts(await lines(`${T} 100 700 Td (A) Tj 6 0.5 Td (B) Tj ET`)), ["AB"]);
  assert.deepEqual(texts(await lines(`${T} 100 700 Td (A) Tj 6 0.6 Td (B) Tj ET`)), ["A", "B"]);
});

test("틈 1.5em 까지는 같은 줄(가상의 공백), 넘으면 끊는다", async () => {
  assert.deepEqual(texts(await lines(`${T} 100 700 Td [(A) -1500 (B)] TJ ET`)), ["A B"]);
  assert.deepEqual(texts(await lines(`${T} 100 700 Td [(A) -1501 (B)] TJ ET`)), ["A", "B"]);
});

test("가상의 공백은 0.2em 부터, 공백 글자 옆에는 두지 않는다", async () => {
  assert.deepEqual(texts(await lines(`${T} 100 700 Td [(A) -199 (B)] TJ ET`)), ["AB"]);
  assert.deepEqual(texts(await lines(`${T} 100 700 Td [(A) -200 (B)] TJ ET`)), ["A B"]);
  assert.deepEqual(texts(await lines(`${T} 100 700 Td [(A ) -400 (B)] TJ ET`)), ["A B"]);
});

test("0.5em 넘게 뒤로 가면 끊는다", async () => {
  assert.deepEqual(texts(await lines(`${T} 100 700 Td [(A) 1100 (B)] TJ ET`)), ["AB"]); // 6 - 11 = -5pt = -0.5em
  assert.deepEqual(texts(await lines(`${T} 100 700 Td [(A) 1101 (B)] TJ ET`)), ["A", "B"]);
});

test("줄 번호는 찍힌 차례다(아래 줄을 먼저 찍었으면 아래 줄이 0)", async () => {
  const ls = await lines(`${T} 100 100 Td (A) Tj 0 600 Td (B) Tj 0 -300 Td (C) Tj ET`);
  assert.deepEqual(ls.map((l) => [l.n, l.text]), [[0, "A"], [1, "B"], [2, "C"]]);
});

test("단위: 글자와 틈이 글의 글자와 하나씩 대응한다", async () => {
  const [l] = await lines(`${T} 100 700 Td [(AB) -500 (C)] TJ ET`);
  assert.deepEqual(l!.units.map((u) => u.kind), ["glyph", "glyph", "gap", "glyph"]);
  assert.equal(l!.text.length, l!.units.length);
  const gap = l!.units[2] as { width: number; before: number };
  assert.equal(Math.round(gap.width * 1000) / 1000, 5);
  assert.equal(gap.before, 2);
  assert.deepEqual([l!.first, l!.last], [0, 2]);
});

test("상자: 기준선 아래 0.22em·위 0.88em, 가로는 첫 원점부터 끝 전진까지", async () => {
  const [l] = await lines(`${T} 100 700 Td (AB) Tj ET`);
  assert.deepEqual(l!.box.map((v) => Math.round(v * 100) / 100), [100, 697.8, 112, 708.8]);
});

test("지문은 앞의 무관한 내용에 기대지 않고 원점이 바뀌면 달라진다", async () => {
  const [a] = await lines(`${T} 100 700 Td (AB) Tj ET`);
  const [b] = await lines(`0 0 5 5 re f q Q ${T} 100 700 Td (AB) Tj ET`);
  const [c] = await lines(`${T} 100.5 700 Td (AB) Tj ET`);
  assert.equal(a!.print, b!.print);
  assert.notEqual(a!.print, c!.print);
});

test("고칠 수 없는 까닭", async () => {
  const block = async (content: string) => (await lines(content)).map((l) => l.block);
  assert.deepEqual(await block(`${T} 100 700 Td (A) Tj ET`), [null]);
  assert.deepEqual(await block(`${T} 3 Tr 100 700 Td (A) Tj ET`), ["invisible"]);
  assert.deepEqual(await block(`${T} 0 1 -1 0 100 700 Tm (AB) Tj ET`), ["rotated"]);
  assert.deepEqual(await block(`${T} 1 0 0.3 1 100 700 Tm (AB) Tj ET`), ["rotated"]);
  assert.deepEqual(await block(`${T} 100 700 Td /Span << /Alt (x) >> BDC (A) Tj EMC ET`), ["marked-alt"]);
  assert.deepEqual(await block(`BT 100 700 Td (A) Tj /F1 10 Tf (B) Tj ET`), ["untrusted"]);
});

test("대응표 없는 글자·폭 표 없는 폰트·세로쓰기", async () => {
  const of = async (content: string, fonts: Parameters<typeof lineDoc>[1]) => groupLines((await readPage(await lineDoc([content], fonts)))!).map((l) => l.block);
  const show = "BT /F1 10 Tf 100 700 Td <00010002> Tj ET";
  assert.deepEqual(await of(show, (c) => ({ F1: type0Font(c, { toUnicode: toUnicodeCMap({ 1: "가" }, 2) }) })), ["no-unicode"]);
  assert.deepEqual(await of(show, (c) => ({ F1: type0Font(c, { encoding: "Identity-V", toUnicode: toUnicodeCMap({ 1: "가", 2: "나" }, 2) }) })), ["vertical"]);
  assert.deepEqual(await of("BT /F1 10 Tf 100 700 Td (A) Tj ET", (c) => ({ F1: simpleFont(c, { base: "Helvetica", widths: null }) })), ["no-widths"]);
});

test("낱말 틈의 중앙값: 가상의 공백과 공백 글자의 전진", async () => {
  const doc = await lineDoc([`${T} 100 700 Td [(A) -400 (B) -600 (C)] TJ 0 -20 Td (AB) Tj ET`], (c) => ({ F1: simpleFont(c, { widths: W }) }));
  const read = (await readPage(doc))!;
  const [l0, l1] = groupLines(read);
  assert.equal(Math.round(wordGapOf(read, l0!)! * 1000) / 1000, 5); // 4pt 와 6pt 의 중앙값
  assert.equal(wordGapOf(read, l1!), null);
});
```

`readPage` 를 `line-glyphs.test.ts` 에서 가져오면 그 파일의 시험이 함께 돈다 — 그래서 `readPage` 는 `src/engine/test-support/line-docs.ts` 로 옮겨 두 시험이 거기서 가져온다(과제 4 의 시험 파일도 함께 고친다).

`src/core/line-info.test.ts`: `inReadingOrder` 가 `order` 오름차순으로 새 배열을 돌려주고 입력을 바꾸지 않는다, `tagsLabelOrder(["shifted", "erased"])` 가 `["erased", "shifted"]`.

- [ ] **Step 2: 실패를 확인한다**

Run: `node --test src/engine/line-print.test.ts src/engine/line-group.test.ts src/core/line-info.test.ts`
Expected: FAIL — `Cannot find module`.

- [ ] **Step 3: 구현한다**

`src/engine/line-print.ts` 전체:

```ts
// 줄 지문(계획 D7): 원본 줄의 글 + 첫 글자 원점(0.01pt 반올림)의 해시. 보안 용도가 아니다 — 편집이 가리키는 줄이 그 줄인지 알아챈다.
import { PRINT_GRID } from "./line-limits.ts";

/** FNV-1a 32비트(UTF-16 단위마다 두 바이트) */
function fnv1a(text: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    const u = text.charCodeAt(i);
    h = Math.imul(h ^ (u & 0xff), 0x01000193) >>> 0;
    h = Math.imul(h ^ (u >>> 8), 0x01000193) >>> 0;
  }
  return h;
}

const hex8 = (n: number): string => n.toString(16).padStart(8, "0");
/** 반올림한 값(-0 은 0 으로) */
const grid = (v: number): number => Math.round(v * PRINT_GRID) + 0;

export function linePrint(text: string, x: number, y: number): string {
  const input = `${text}|${grid(x)},${grid(y)}`;
  return hex8(fnv1a(input, 0x811c9dc5)) + hex8(fnv1a(input, 0x01000193));
}
```

`groupLines` 는 "다음 글자가 같은 줄인가"(`sameLine(g, h)`)·"줄 하나 닫기"(`closeLine`)·"까닭 정하기"(`blockOf`) 셋으로 나눠 각각 50줄 안에 둔다.

읽는 차례(`order`)는 여기서 정하지 않는다 — 쪽 회전을 알아야 해서 과제 7 의 `linePageInfo` 가 정한다.

- [ ] **Step 4: 통과를 확인한다**

Run: `node --test src/engine/line-print.test.ts src/engine/line-group.test.ts src/engine/line-glyphs.test.ts src/core/line-info.test.ts && npm test && npm run typecheck`
Expected: 모두 PASS, 타입 오류 0.

- [ ] **Step 5: 커밋한다**

```bash
git add src/core/line-info.ts src/core/line-info.test.ts src/engine/line-print.ts src/engine/line-print.test.ts src/engine/line-group.ts src/engine/line-group.test.ts src/engine/line-glyphs.test.ts src/engine/test-support/line-docs.ts
git commit -m "엔진: 줄 묶기 — 번호·지문·가상의 공백·고칠 수 없는 까닭(4단계 A 과제 5)"
```

---

## Task 6: 찍힌 글자 집합과 내장되지 않은 폰트

**Files:**
- Create: `src/engine/line-glyph-set.ts`, `src/engine/line-glyph-set.test.ts`
- Test: `src/engine/line-glyph-set.test.ts`

**먼저 읽는다:** 스펙 3.1 "찍힌 글자", 7.1 의 0, 8.1 의 8(A 부분), 과제 4 의 `readGlyphs`·`resourceView`.

**Interfaces**

Consumes: `readPageContent`, `resourceView`, `readGlyphs`, `FontReader`, `GLYPH_SET_CHUNK`.

Produces:

```ts
// src/engine/line-glyph-set.ts
export interface GlyphSet { has(fontId: string, unit: CodeUnit): boolean }
export interface GlyphSetBuilder {
  /** 원본의 쪽 수 */
  readonly total: number;
  /** 다음에 훑을 쪽(0부터). total 이면 다 만들었다 */
  readonly next: number;
  /** 쪽을 count 개 더 훑는다. 새 next 를 돌려준다 */
  step(count: number): Promise<number>;
  /** 남은 쪽을 모두 훑는다 */
  finish(): Promise<void>;
  /** 지금까지 모은 집합(다 만들기 전에는 쓰지 않는다 — complete 를 본다) */
  readonly set: GlyphSet;
  readonly complete: boolean;
}
export function createGlyphSetBuilder(pdf: PDFDocument, reader: FontReader): GlyphSetBuilder;
/**
 * 그 코드를 이 문서에서 새 글자로 찍어도 되는가(스펙 3.1·7.1-0):
 * 찍힌 글자이거나, 내장되지 않은 폰트이고 대응표가 그 코드를 글자로 옮기며 폭 표에 폭이 있다
 */
export function usableCode(font: LineFont, unit: CodeUnit, set: GlyphSet): boolean;
```

**규칙**

- 집합의 원소는 `(LineFont.id, 코드, 바이트 수)`. 폰트 이름이 같아도 사전이 다르면 다른 원소다(스펙 3.1 "판정·편집은 폰트 사전 하나하나를 단위로").
- **모든 쪽**의 쪽 내용과 그 쪽이 실행하는 폼 안의 글자를 모은다(`readGlyphs` 가 낸 글자 전부 — 믿을 수 없는 글자는 빼지 않는다: 코드를 읽었으면 찍힌 것이다. `font-missing`·`codespace` 로 **내지 못한** 글자만 빠진다). 읽지 못한 쪽(`readGlyphs` 가 `null`)은 건너뛴다.
- 주석의 모양 스트림·무늬·Type 3 글리프 절차 안의 글자는 모으지 않는다(쪽 내용이 아니다 — 스펙 3.1).
- 요청 한 번에 쪽 `count` 개씩만 훑는다. 같은 쪽을 두 번 훑지 않는다. `step` 은 겹쳐 불리지 않는다(세션의 요청 줄이 차례를 지킨다).
- `usableCode` 의 둘째 길(7.1-0)은 `font.embedded === false` 일 때만. Type 3 은 늘 내장이라 찍힌 글자만 된다(스펙 2.2 "Type 3 … 찍힌 글자로 폭이 같게 고치는 것만").

- [ ] **Step 1: 실패하는 시험을 쓴다** — `src/engine/line-glyph-set.test.ts`

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { createFontReader, type FontReader, type LineFont } from "./line-font.ts";
import { createGlyphSetBuilder, usableCode } from "./line-glyph-set.ts";
import { lineDoc, nodeCMaps, simpleFont, toUnicodeCMap, type0Font } from "./test-support/line-docs.ts";

const u1 = (code: number) => ({ code, bytes: 1 });
const u2 = (code: number) => ({ code, bytes: 2 });
async function fontOf(doc: PDFDocument, reader: FontReader, name: string, page = 0): Promise<LineFont> {
  const fonts = doc.context.lookup(doc.getPage(page).node.Resources()!.get(PDFName.of("Font"))) as { get(n: PDFName): unknown };
  return reader.read(fonts.get(PDFName.of(name)) as never);
}

test("대응표에는 있고 찍힌 적 없는 코드는 내장 폰트에서 쓸 수 없다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf <0001> Tj ET"], (c) => ({ F1: type0Font(c, { embedded: true, toUnicode: toUnicodeCMap({ 1: "가", 2: "나" }, 2) }) }));
  const reader = createFontReader(doc.context, nodeCMaps);
  const b = createGlyphSetBuilder(doc, reader);
  await b.finish();
  const f = await fontOf(doc, reader, "F1");
  assert.equal(b.set.has(f.id, u2(1)), true);
  assert.equal(b.set.has(f.id, u2(2)), false);
  assert.equal(usableCode(f, u2(1), b.set), true);
  assert.equal(usableCode(f, u2(2), b.set), false); // 스펙 8.1-8 의 A 부분
});

test("다른 쪽에서 찍힌 글자도 찍힌 글자다(원본 문서 전체)", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf (A) Tj ET", "BT /F1 10 Tf (B) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }) }));
  const reader = createFontReader(doc.context, nodeCMaps);
  const b = createGlyphSetBuilder(doc, reader);
  await b.finish();
  const f = await fontOf(doc, reader, "F1");
  assert.equal(usableCode(f, u1(66), b.set), true);
  assert.equal(usableCode(f, u1(67), b.set), false);
});

test("이름이 같아도 사전이 다르면 따로다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf (A) Tj /F2 10 Tf (B) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }), F2: simpleFont(c, { embedded: true }) }));
  const reader = createFontReader(doc.context, nodeCMaps);
  const b = createGlyphSetBuilder(doc, reader);
  await b.finish();
  const f1 = await fontOf(doc, reader, "F1"), f2 = await fontOf(doc, reader, "F2");
  assert.equal(b.set.has(f1.id, u1(65)), true);
  assert.equal(b.set.has(f2.id, u1(65)), false);
  assert.equal(b.set.has(f2.id, u1(66)), true);
});

test("내장되지 않은 폰트: 찍히지 않았어도 대응표와 폭이 있으면 쓸 수 있다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf (A) Tj /F2 10 Tf (A) Tj ET"], (c) => ({ F1: simpleFont(c), F2: simpleFont(c, { base: "Helvetica", widths: null }) }));
  const reader = createFontReader(doc.context, nodeCMaps);
  const b = createGlyphSetBuilder(doc, reader);
  await b.finish();
  const f1 = await fontOf(doc, reader, "F1"), f2 = await fontOf(doc, reader, "F2");
  assert.equal(usableCode(f1, u1(90), b.set), true);
  assert.equal(usableCode(f1, u1(0x81), b.set), false); // WinAnsi 에 글자가 없는 코드
  assert.equal(usableCode(f2, u1(90), b.set), false);   // 폭의 근거가 없다
  assert.equal(usableCode(f2, u1(65), b.set), true);    // 그래도 찍힌 글자는 찍힌 글자다
});

test("쪽을 나눠 훑는다: next 가 단조롭게 늘고 total 에서 끝난다", async () => {
  const doc = await lineDoc(Array.from({ length: 5 }, (_, i) => `BT /F1 10 Tf (${String.fromCharCode(65 + i)}) Tj ET`), (c) => ({ F1: simpleFont(c, { embedded: true }) }));
  const reader = createFontReader(doc.context, nodeCMaps);
  const b = createGlyphSetBuilder(doc, reader);
  assert.deepEqual([b.total, b.next, b.complete], [5, 0, false]);
  assert.equal(await b.step(2), 2);
  const f = await fontOf(doc, reader, "F1");
  assert.equal(b.set.has(f.id, u1(66)), true);
  assert.equal(b.set.has(f.id, u1(67)), false);
  assert.equal(await b.step(2), 4);
  assert.equal(await b.step(2), 5);
  assert.equal(b.complete, true);
  assert.equal(await b.step(2), 5);
  assert.equal(b.set.has(f.id, u1(69)), true);
});

test("읽지 못하는 쪽은 건너뛰고 끝까지 간다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf (A Tj ET", "BT /F1 10 Tf (B) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }) }));
  const reader = createFontReader(doc.context, nodeCMaps);
  const b = createGlyphSetBuilder(doc, reader);
  await b.finish();
  assert.equal(b.complete, true);
  assert.equal(b.set.has((await fontOf(doc, reader, "F1")).id, u1(66)), true);
});
```

폼 안에서만 찍힌 글자가 집합에 든다는 시험 하나를 `buildSynthetic` 의 폼으로 더한다(과제 4 의 폼 시험과 같은 문서 만들기).

- [ ] **Step 2: 실패를 확인한다**

Run: `node --test src/engine/line-glyph-set.test.ts`
Expected: FAIL — `Cannot find module './line-glyph-set.ts'`.

- [ ] **Step 3: 구현한다**

집합은 `Map<string, Set<number>>`(폰트 id → `code × 8 + bytes` 의 집합). `step(count)` 는 `next` 부터 `min(total, next + count)` 까지 쪽마다 `readPageContent` → `resourceView` → `readGlyphs` 를 하고 글자의 `(font.id, unit)` 을 넣는다. 쪽 읽기가 던지면(깨진 쪽 사전 등) 그 쪽을 건너뛴다 — 집합 만들기가 문서 하나의 깨진 쪽 때문에 멈추지 않는다.

- [ ] **Step 4: 통과를 확인한다**

Run: `node --test src/engine/line-glyph-set.test.ts && npm test && npm run typecheck`
Expected: 모두 PASS.

- [ ] **Step 5: 커밋한다**

```bash
git add src/engine/line-glyph-set.ts src/engine/line-glyph-set.test.ts
git commit -m "엔진: 찍힌 글자 집합 — 원본 문서 전체에서 사전마다, 내장되지 않은 폰트의 규칙(4단계 A 과제 6)"
```

---

## Task 7: 원점 유지와 안전 검사 — 계획·적용·확인

**Files:**
- Create: `src/engine/line-diff.ts`, `src/engine/line-encode.ts`, `src/engine/line-plan.ts`, `src/engine/line-keep.ts`, `src/engine/line-verify.ts`, `src/engine/line-apply.ts`, 각 `.test.ts`
- Modify: `src/engine/test-support/line-docs.ts`(`modelOf` 더하기)
- Test: `src/engine/line-diff.test.ts`, `line-encode.test.ts`, `line-plan.test.ts`, `line-keep.test.ts`, `line-verify.test.ts`, `line-apply.test.ts`

**먼저 읽는다:** 스펙 3.1·3.2·6.2 전체, 선행 측정 결과 문서의 6.2 표, 실험의 `spike/lib/edit-same-code.mjs`(`planSameCode`·`applyChanges`)·`unified-edit.mjs`(`verifyKeep`)·`unified-keep.mjs`(참고만), `src/engine/content-ops.ts`(`fmt`·`exact` — 숫자 적기), 위 「안전 검사 ↔ 과제·시험」 표.

**Interfaces**

Consumes: 과제 2(`Patch`·`applyPatches`·`encodeBytes`·`hexString`), 과제 4(`PageRead`·`Glyph`·`ShowOp`·`ResourceView`·`readGlyphs`), 과제 5(`Line`·`groupLines`·`LineBlock`·`LineRefusal`·`wordGapOf`), 과제 6(`GlyphSet`·`usableCode`), 과제 1(`LineVerdict`·`LineTag`·`cleanLineText`·`MAX_LINE_CHARS`).

Produces:

```ts
// src/engine/line-diff.ts
/** 원본 단위 [at, at + del) 를 ins 로 바꾼다(del·ins 가운데 하나는 0 일 수 있다) */
export interface Segment { readonly at: number; readonly del: number; readonly ins: readonly string[] }
/** 글자 단위 최소 편집. 같은 길이의 답이 여럿이면 앞쪽 글자를 먼저 맞춘다(결정적). 이웃한 지움·넣음은 한 구간 */
export function diffUnits(before: readonly string[], after: readonly string[]): Segment[];

// src/engine/line-encode.ts
export interface Encoded { readonly font: LineFont; readonly fontName: string; readonly unit: CodeUnit; readonly width: number }
export type EncodeResult = { readonly ok: true; readonly value: Encoded } | { readonly ok: false; readonly reason: "glyph-missing" | "readback" };
/** base(이어받을 글자)의 사전 → 같은 줄의 같은 이름·같은 종류 사전 차례로 char 를 찍을 코드를 고른다(검사 2 포함) */
export function encodeChar(char: string, base: Glyph, lineGlyphs: readonly Glyph[], set: GlyphSet): EncodeResult;

// src/engine/line-plan.ts
export interface EditInput { readonly line: number; readonly print: string; readonly text: string }
export interface LinePlan {
  readonly line: number;
  readonly patches: readonly Patch[];
  readonly tags: readonly LineTag[];
  readonly erased: number;
  /** 원본 글자 색인으로: 이 계획이 원점을 지킨다고 약속하지 않는 범위 [from, to](다시 놓기가 없으면 null) */
  readonly moved: readonly [number, number] | null;
  /** 글자 수의 변화(넣은 수 − 지운 수) — 뒤 글자의 새 색인을 셈하는 데 쓴다 */
  readonly delta: number;
  /** 원점 유지로 바꾼 글자(원본 색인) → 새 글 */
  readonly replaced: ReadonlyMap<number, string>;
}
export type PlanResult =
  /** plan null = 바뀐 것이 없다(새 글이 원본과 같다) */
  | { readonly ok: true; readonly plan: LinePlan | null }
  | { readonly ok: false; readonly reason: LineRefusal; readonly block?: LineBlock; readonly char?: string };
/** 다시 놓기 구간을 맡는 함수(과제 8 이 채운다). 과제 7 은 "bad-layout" 으로 거절하는 자리 표시 없이 — 인자로 받는다 */
export type Relayout = (model: PageModel, line: Line, segments: readonly Segment[], encoded: ReadonlyMap<string, Encoded | "gap">) => PlanResult;
export function planLineEdit(model: PageModel, edit: EditInput, relayout: Relayout): PlanResult;

// src/engine/line-keep.ts
/** 원점 유지 구간의 패치: 같은 사전이면 코드 바이트, 다른 사전이면 폰트를 바꿨다 되돌림. 남는 폭 차는 조정값으로 지운다(D15) */
export function keepPatches(model: PageModel, target: Glyph, to: Encoded): Patch[];

// src/engine/line-verify.ts
export interface OriginMismatch { readonly k: number; readonly line: number | null; readonly why: "count" | "text" | "origin" | "state" }
/** 편집 뒤 확인(검사 3): 계획들이 지킨다고 한 글자의 글·원점·상태가 같은가. 어긋난 첫 글자를 돌려준다(없으면 null) */
export function verifyOrigins(before: PageModel, after: PageRead, plans: readonly LinePlan[]): OriginMismatch | null;
/** 편집 줄의 끝이 같은 기준선의 다음 줄 첫 글자(원본 자리)나 쪽 상자를 넘는가 */
export function overflows(before: PageModel, after: PageRead, plan: LinePlan): boolean;

// src/engine/line-apply.ts
export interface PageDeps { readonly res: ResourceView; readonly set: GlyphSet; readonly bounds: readonly [number, number, number, number] }
export interface PageModel { readonly content: Uint8Array; readonly read: PageRead; readonly lines: readonly Line[]; readonly deps: PageDeps }
export function pageModel(content: Uint8Array, deps: PageDeps): PageModel | null;
export type CommitResult =
  | { readonly ok: true; readonly content: Uint8Array; readonly patches: readonly Patch[]; readonly after: PageRead; readonly verdicts: ReadonlyMap<number, LineVerdict> }
  | { readonly ok: false; readonly line: number };
/** 계획들의 패치를 한 번에 적용하고 다시 읽어 확인한다(검사 3). 어긋나면 적용하지 않고 그 줄을 알린다 */
export function commitPlans(model: PageModel, plans: readonly LinePlan[]): CommitResult;
export type EditOutcome = LineJudgement;   // core/line-info.ts
export interface ApplyResult {
  /** 받아들인 편집을 모두 적용한 내용(하나도 없으면 원본과 같은 바이트) */
  readonly content: Uint8Array;
  readonly patches: readonly Patch[];
  /** edits 와 같은 차례 */
  readonly outcomes: readonly EditOutcome[];
  readonly after: PageRead;
}
/** 쪽 하나의 편집 목록을 계획·적용·확인한다. 거절된 편집은 빼고 나머지를 적용한다 */
export function applyLineEdits(model: PageModel, edits: readonly EditInput[], relayout: Relayout): ApplyResult;
/** 줄 정보(화면용): 원본 줄 + 받아들인 편집의 지금 글·지금 상자·갈래, 읽는 차례 */
export function linePageInfo(model: PageModel, edits: readonly EditInput[], result: ApplyResult | null, view: { readonly rotation: Rotation; readonly annots: readonly (readonly [number, number, number, number])[] }): LinePageInfo;
```

**규칙**

- **`planLineEdit` 의 차례**(앞에서 걸리면 거기서 끝난다):
  1. 줄 번호가 없거나 `line.print !== edit.print` → `print-mismatch`(검사 6).
  2. `cleanLineText(edit.text)` 가 글을 바꾸거나 잘랐다 → `too-long`(화면이 이미 거르므로 정상 길에서는 오지 않는다).
  3. `line.block !== null` → `blocked` + 그 까닭(검사 4·스펙 3.3).
  4. 줄의 글자 단위 가운데 글이 한 글자(코드 포인트 하나)가 아닌 것이 있다 → `ligature`(스펙 2.2).
  5. `diffUnits(line.units 의 글, [...edit.text])` 가 비면 `{ ok: true, plan: null }`.
  6. 구간이 닿은 글자 가운데 `'`·`"` 로 찍힌 것이 있다 → `quote-op`(스펙 2.2).
  7. 구간마다 — `del === ins.length` 이고 지우는 단위가 모두 글자이면 **치환 구간**: 자리마다 `encodeChar(새 글자, 그 자리의 원래 글자, …)`. 실패하면 그 까닭(`glyph-missing` 은 `char` 와 함께). 자리마다 폭 차 `d = (새 폭 + 새 코드가 공백이면 Tw×1000/size) − (원래 폭 + 원래 코드가 공백이면 같은 값)` 을 재서, 모든 `|d| ≤ WIDTH_TOL_UNITS` 이고 구간 누적 `|Σd| ≤ WIDTH_TOL_UNITS` 이고 **줄 전체의 치환 구간 누적도** 한도 안이면 원점 유지(검사 1), 아니면 다시 놓기 구간. 그 밖의 구간(길이가 다르거나 가상의 공백이 낀 것)은 다시 놓기 구간.
  8. 다시 놓기 구간이 하나도 없으면 원점 유지 계획(`tags: []`, `erased: 0`, `moved: null`, `delta: 0`)을 `keepPatches` 로 만든다. 하나라도 있으면 `relayout(model, line, segments, encoded)` 에 넘긴다(그 줄의 원점 유지 구간 패치도 다시 놓기가 함께 만든다 — 패치가 겹치지 않게).
- **이어받기**(D26 — 스펙 6.2 를 구체화): 치환은 **그 자리의 원래 글자**를, 넣기는 **왼쪽 이웃 글자**(줄 맨 앞이면 오른쪽)를 `base` 로 쓴다. `encodeChar` 는 `base.font` 에서 `codesFor(char)` 가운데 `usableCode` 인 첫 코드를 고르고, 없으면 같은 줄의 글자들이 쓰는 사전 가운데 `baseName` 이 같고(빈 이름끼리는 같다고 보지 않는다) `kind` 가 같으며 `fontName` 이 있는 것을 **줄에 나온 차례로** 본다. 다른 글꼴의 사전은 쓰지 않는다 → `glyph-missing`.
- **이름**: 폭 검사는 `line-plan.ts` 의 `keepable(widthDiffs: readonly number[], lineTotal: number): boolean`, 되읽기는 `line-encode.ts` 의 `readsBack(font: LineFont, unit: CodeUnit, char: string): boolean` 로 따로 내보낸다(「안전 검사 ↔ 과제·시험」 표가 이 이름으로 가리킨다 — 검사를 지워 볼 때 이 함수가 늘 참을 돌려주게 한다).
- **되읽기**(검사 2): 고른 코드의 `font.text(unit) !== char` 이면 다음 후보로 넘어가지 **않고** `readback` 으로 거절한다. 폭이 `null` 인 코드는 후보가 아니다.
- **`keepPatches`**:
  - 같은 사전·같은 코드 길이·폭 차 `|d| ≤ WIDTH_EXACT_UNITS`: 그 글자의 코드 바이트 자리(`piece.at`)만 `encodeBytes(piece, 새 코드 바이트)` 로 바꾼다 — 패치 하나, 다른 바이트는 그대로.
  - 같은 사전이고 폭 차가 있다: 그 글자 뒤에서 조각을 가르고 조정값 `d` 를 넣는다. `Tj` 면 피연산자 전체를 `[앞 조각 d 뒤 조각] TJ` 로 다시 적는다(연산자 낱말까지 패치에 든다). 이미 `TJ` 면 그 문자열 조각만 `(…새) d (나머지)` 로. 조정값의 뜻: TJ 숫자 `n` 은 뒤를 `n/1000 em` 만큼 **왼쪽**으로 옮긴다 — 새 글자가 `d` 만큼 넓으면 `n = d`.
  - 다른 사전: 그 글자 앞뒤로 명령을 가른다 — `…앞 부분 찍기… /새이름 크기 Tf [<새 코드> d] TJ /원래이름 크기 Tf …뒤 부분 찍기…`. 크기는 `target.state.size`(Tf 의 피연산자 그대로), 이름은 `target.fontName`·`to.fontName`. 앞·뒤 부분이 비면 그 찍기는 적지 않는다. 새 조각은 `hexString`.
  - 숫자는 `src/engine/content-ops.ts` 의 적기 함수로 적는다(본문을 읽고 자릿수를 확인한다 — 조정값은 소수 넷째 자리면 충분하다).
- **`commitPlans`**: 모든 계획의 패치를 모아 `applyPatches`(겹치면 `RangeError` — `applyLineEdits` 가 미리 막는다), 새 바이트를 `readGlyphs` 로 다시 읽고 `verifyOrigins`. 어긋나면 `{ ok: false, line }` — **새 바이트를 돌려주지 않는다.**
- **`verifyOrigins`**: 원본 글자 `k` 의 새 색인은 `k + (k 보다 앞에서 끝난 계획들의 delta 합)`. 어느 계획의 `moved` 에도 들지 않은 원본 글자마다 — 새 글자가 있고, 글이 같고(원점 유지로 바꾼 글자는 `replaced` 의 새 글), 원점 차가 `VERIFY_TOL_PT` 안이고, 상태(`font`·`size`·`fill`·`mode`·`hScale`·`rise`·`tc`·`tw`·`clip`)가 같다(다른 사전으로 바꾼 글자의 `font` 는 빼고). 전체 글자 수 = 원본 수 + Σdelta. 어긋난 글자가 속한 줄의 계획을, 줄 밖 글자면 그 앞에서 가장 가까운 계획의 줄을 `line` 으로 돌려준다.
- **`overflows`**: 다시 놓기가 없는 계획은 `false`. 있으면 편집 줄의 새 끝(끝 글자 원점 + 전진)이 ① 쪽 상자 `bounds` 의 오른쪽을 넘거나 ② **원본**에서 같은 기준선(0.5pt 안)에 있고 편집 줄 원래 끝보다 오른쪽에서 시작하던 다른 줄 가운데 가장 가까운 것의 첫 글자 원점을 넘으면 `true`. 다른 줄의 자리는 늘 원본으로 본다 — 한 편집의 갈래가 같은 쪽의 다른 편집에 기대지 않아야 저장 때 다시 계산한 갈래가 같다(검사 6).
- **`applyLineEdits`**: 편집을 **준 차례로** 모두 **원본 모형**에서 계획한다. 받아들인 계획의 패치 범위가 앞서 받아들인 계획의 패치와 겹치면 그 편집은 `conflict` 로 거절(한 찍기 명령을 두 줄이 나눠 쓰는 드문 경우). `commitPlans` 가 `{ ok: false, line }` 이면 그 줄의 편집을 `verify` 로 거절하고 나머지로 다시 한다(받아들인 것이 줄 때마다 한 번 — 많아야 편집 수만큼). 갈래 = 계획의 `tags`·`erased` + `overflows`.
- **같은 글자로 되쓰기**(스펙 8.1-2): 새 글이 원본과 같으면 계획이 `null` 이고 패치가 없다 → 내용 바이트가 같다. 바뀌지 않은 글자의 바이트는 어느 길에서도 다시 적지 않는다.
- `linePageInfo`: 읽는 차례(D6)는 쪽 회전을 적용한 상자의 위·왼쪽으로 정한다. `overAnnots` 는 지금 상자와 `annots` 의 상자가 겹치는가.

- [ ] **Step 1: 실패하는 시험을 쓴다**

`src/engine/line-diff.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { diffUnits } from "./line-diff.ts";

const d = (a: string, b: string) => diffUnits([...a], [...b]).map((s) => [s.at, s.del, s.ins.join("")]);

test("같으면 구간이 없다", () => assert.deepEqual(d("가나다", "가나다"), []));
test("한 글자 치환", () => assert.deepEqual(d("2024년", "2025년"), [[3, 1, "5"]]));
test("떨어진 두 곳은 두 구간", () => assert.deepEqual(d("abcdef", "aXcdYf"), [[1, 1, "X"], [4, 1, "Y"]]));
test("넣기와 지우기", () => {
  assert.deepEqual(d("abc", "abXc"), [[2, 0, "X"]]);
  assert.deepEqual(d("abc", "ac"), [[1, 1, ""]]);
  assert.deepEqual(d("abc", ""), [[0, 3, ""]]);
  assert.deepEqual(d("", "ab"), [[0, 0, "ab"]]);
});
test("같은 길이의 답이 여럿이면 앞쪽 글자를 먼저 맞춘다", () => {
  assert.deepEqual(d("aaa", "aa"), [[2, 1, ""]]);     // 앞의 둘을 맞추고 끝을 지운다
  assert.deepEqual(d("ab", "aab"), [[1, 0, "a"]]);    // 첫 a 를 맞추고 그 뒤에 넣는다
  assert.deepEqual(d("abab", "ab"), [[2, 2, ""]]);
});
test("이웃한 지움·넣음은 한 구간이다", () => assert.deepEqual(d("abcd", "aXYZd"), [[1, 2, "XYZ"]]));
test("대리 쌍은 한 글자다", () => assert.deepEqual(d("a😀b", "a😁b"), [[1, 1, "😁"]]));
test("1000자 줄도 선형 메모리로 끝난다", () => {
  const a = "가".repeat(999) + "나", b = "가".repeat(999) + "다";
  assert.deepEqual(diffUnits([...a], [...b]).map((s) => [s.at, s.del]), [[999, 1]]);
});
```

`src/engine/test-support/line-docs.ts` 에 더한다(시험 전용):

```ts
/** 문서의 i 번째 쪽 모형(찍힌 글자 집합은 문서 전체에서 만든다, 쪽 상자 612×792) */
export async function modelOf(doc: PDFDocument, i = 0): Promise<PageModel> {
  const reader = createFontReader(doc.context, nodeCMaps);
  const builder = createGlyphSetBuilder(doc, reader);
  await builder.finish();
  const leaf = doc.getPage(i).node;
  const res = await resourceView(doc.context, leaf.Resources(), reader);
  return pageModel(readPageContent(doc.context, leaf)!.bytes, { res, set: builder.set, bounds: [0, 0, 612, 792] })!;
}
export const textOf = (u: Uint8Array): string => String.fromCharCode(...u);
/** 다시 놓기가 필요하면 실패하는 자리(과제 7 의 시험용 — 과제 8 이 진짜를 만든다) */
export const noRelayout: Relayout = () => ({ ok: false, reason: "bad-layout" });
```

`src/engine/line-plan.test.ts`(안전 검사 1·4·6 — 표의 시험 이름 그대로):

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { planLineEdit } from "./line-plan.ts";
import { lineDoc, modelOf, noRelayout, simpleFont, toUnicodeCMap, type0Font, widthsOf } from "./test-support/line-docs.ts";

// A·B·C 600, D 600.6, E·F 600.4, i 250, 공백(코드 32) 600 — 모두 한 번씩 찍어 찍힌 글자로 만든다
const W = widthsOf({ A: 600, B: 600, C: 600, D: 600.6, E: 600.4, F: 600.4, i: 250, " ": 600 }, 32, 126);
const PRINTED = "BT /F1 10 Tf 50 50 Td (ABCDEFi ) Tj ET";
const doc = (body: string) => lineDoc([`BT /F1 10 Tf 100 700 Td ${body} ET ${PRINTED}`], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
const plan = async (body: string, text: string, tweak: (print: string) => string = (p) => p) => {
  const m = await modelOf(await doc(body));
  return planLineEdit(m, { line: 0, print: tweak(m.lines[0]!.print), text }, noRelayout);
};

test("폭이 같은 찍힌 글자로 바꾸면 원점 유지 계획이다", async () => {
  const r = await plan("(ABA) Tj", "ACA");
  assert.equal(r.ok, true);
  assert.ok(r.ok && r.plan !== null);
  assert.deepEqual(r.ok && r.plan && [r.plan.tags, r.plan.erased, r.plan.moved, r.plan.delta, r.plan.patches.length], [[], 0, null, 0, 1]);
});

test("새 글이 원본과 같으면 계획이 없다", async () => {
  assert.deepEqual(await plan("(ABA) Tj", "ABA"), { ok: true, plan: null });
});

test("폭이 0.6/1000em 다른 찍힌 글자는 원점 유지가 아니다", async () => {
  assert.deepEqual(await plan("(ABA) Tj", "ADA"), { ok: false, reason: "bad-layout" }); // 다시 놓기로 넘어갔다(noRelayout 의 답)
});

test("글자마다 0.4 이지만 누적 0.8 이면 원점 유지가 아니다", async () => {
  const one = await plan("(ABA) Tj", "AEA");
  assert.ok(one.ok && one.plan !== null && one.plan.moved === null); // 0.4 하나는 원점 유지
  assert.deepEqual(await plan("(ABBA) Tj", "AEFA"), { ok: false, reason: "bad-layout" });
});

test("1바이트 공백으로 바꾸면 Tw 가 폭에 든다", async () => {
  const same = await plan("(ABA) Tj", "A A"); // 폭 표로는 600 → 600
  assert.ok(same.ok && same.plan !== null && same.plan.moved === null);
  assert.deepEqual(await plan("2 Tw (ABA) Tj", "A A"), { ok: false, reason: "bad-layout" }); // Tw 2 = 200/1000em
});

test("지문이 다르면 print-mismatch", async () => {
  assert.deepEqual(await plan("(ABA) Tj", "ACA", (p) => (p.startsWith("0") ? "1" : "0") + p.slice(1)), { ok: false, reason: "print-mismatch" });
});

test("없는 줄 번호도 print-mismatch", async () => {
  const m = await modelOf(await doc("(ABA) Tj"));
  assert.deepEqual(planLineEdit(m, { line: 99, print: m.lines[0]!.print, text: "x" }, noRelayout), { ok: false, reason: "print-mismatch" });
});

test("믿을 수 없는 글자가 든 줄은 blocked", async () => {
  // 폰트를 정하기 전에 찍은 글자(내지 못함) 뒤의 A·B 는 after-unknown — 폭·되읽기·지문·편집 뒤 확인만으로는 이 편집이 통과한다
  const d2 = await lineDoc([`BT 100 700 Td (A) Tj /F1 10 Tf (AB) Tj ET ${PRINTED}`], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  const m = await modelOf(d2);
  assert.deepEqual(planLineEdit(m, { line: 0, print: m.lines[0]!.print, text: "AC" }, noRelayout), { ok: false, reason: "blocked", block: "untrusted" });
});

test("고칠 수 없는 줄은 그 까닭과 함께 blocked", async () => {
  assert.deepEqual(await plan("3 Tr (ABA) Tj", "ACA"), { ok: false, reason: "blocked", block: "invisible" });
});

test("찍힌 적 없는 글자는 glyph-missing 이고 그 글자를 알려 준다", async () => {
  assert.deepEqual(await plan("(ABA) Tj", "AZA"), { ok: false, reason: "glyph-missing", char: "Z" });
});

test("' 로 찍힌 글이 바뀌면 quote-op", async () => {
  assert.deepEqual(await plan("12 TL (ABA) '", "ACA"), { ok: false, reason: "quote-op" });
});

test("한 코드가 여러 글자인 줄은 ligature", async () => {
  const d3 = await lineDoc(["BT /F1 10 Tf 100 700 Td <00010002> Tj ET"], (c) => ({ F1: type0Font(c, { embedded: true, toUnicode: toUnicodeCMap({ 1: "fi", 2: "x" }, 2) }) }));
  const m = await modelOf(d3);
  assert.deepEqual(planLineEdit(m, { line: 0, print: m.lines[0]!.print, text: "fiy" }, noRelayout), { ok: false, reason: "ligature" });
});

test("걸러지지 않은 글(줄바꿈)은 too-long 으로 거절한다", async () => {
  assert.deepEqual(await plan("(ABA) Tj", "A\nA"), { ok: false, reason: "too-long" });
});
```

`src/engine/line-encode.test.ts`(검사 2 와 이어받기):

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeChar } from "./line-encode.ts";
import { lineDoc, modelOf, simpleFont, toUnicodeCMap } from "./test-support/line-docs.ts";

test("인코딩이 고른 코드를 ToUnicode 가 다른 글자로 읽으면 거절", async () => {
  // 내장되지 않은 WinAnsi 폰트: "€" 는 인코딩으로 코드 0x80 이지만 ToUnicode 는 0x80 을 "X" 로 읽는다
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (AB) Tj ET"], (c) => ({ F1: simpleFont(c, { toUnicode: toUnicodeCMap({ 0x80: "X" }, 1) }) }));
  const m = await modelOf(doc);
  assert.deepEqual(encodeChar("€", m.read.glyphs[0]!, m.read.glyphs, m.deps.set), { ok: false, reason: "readback" });
  assert.equal(encodeChar("B", m.read.glyphs[0]!, m.read.glyphs, m.deps.set).ok, true);
});

test("이웃 사전에 없으면 같은 줄의 같은 이름·같은 종류 사전을 본다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (A) Tj /F2 10 Tf (Z) Tj /F3 10 Tf (Q) Tj ET"], (c) => ({
    F1: simpleFont(c, { base: "AAAAAA+Nanum", embedded: true }), F2: simpleFont(c, { base: "BBBBBB+Nanum", embedded: true }),
    F3: simpleFont(c, { base: "CCCCCC+Other", embedded: true }),
  }));
  const m = await modelOf(doc);
  const z = encodeChar("Z", m.read.glyphs[0]!, m.read.glyphs, m.deps.set);
  assert.ok(z.ok && z.value.fontName === "F2" && z.value.unit.code === 90);
  // Q 는 다른 글꼴(Other)의 사전에만 찍혔다 — 쓰지 않는다
  assert.deepEqual(encodeChar("Q", m.read.glyphs[0]!, m.read.glyphs, m.deps.set), { ok: false, reason: "glyph-missing" });
});

test("같은 이름이어도 다른 줄의 사전은 보지 않는다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (A) Tj 0 -50 Td /F2 10 Tf (Z) Tj ET"], (c) => ({
    F1: simpleFont(c, { base: "AAAAAA+Nanum", embedded: true }), F2: simpleFont(c, { base: "BBBBBB+Nanum", embedded: true }),
  }));
  const m = await modelOf(doc);
  const line0 = m.read.glyphs.slice(m.lines[0]!.first, m.lines[0]!.last + 1);
  assert.deepEqual(encodeChar("Z", line0[0]!, line0, m.deps.set), { ok: false, reason: "glyph-missing" });
});
```

`src/engine/line-apply.test.ts`(적용·확인 — 검사 3, 바이트 보존, D15, 다른 사전):

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyLineEdits, commitPlans, pageModel } from "./line-apply.ts";
import { planLineEdit, type LinePlan } from "./line-plan.ts";
import { lineDoc, modelOf, noRelayout, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, E: 600.4, W: 900 }, 32, 126);
const PRINTED = "BT /F1 10 Tf 50 50 Td (ABCEW) Tj ET";
const model = async (body: string) => modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td ${body} ET ${PRINTED}`], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
const edit = (m: Awaited<ReturnType<typeof model>>, text: string, line = 0) => ({ line, print: m.lines[line]!.print, text });

test("원점 유지: 바뀐 글자의 바이트 하나만 달라진다", async () => {
  const m = await model("[(AB) -20 <41>] TJ");
  const r = applyLineEdits(m, [edit(m, "ACA")], noRelayout);
  assert.deepEqual(r.outcomes, [{ ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: false }]);
  assert.equal(textOf(r.content), textOf(m.content).replace("[(AB)", "[(AC)"));
  assert.equal(r.patches.length, 1);
  assert.equal(r.patches[0]!.end - r.patches[0]!.start, 1);
});

test("16진 조각의 글자를 바꿔도 표기가 그대로다", async () => {
  const m = await model("[(AB) -20 <41>] TJ");
  const r = applyLineEdits(m, [edit(m, "ABC")], noRelayout);
  assert.equal(textOf(r.content), textOf(m.content).replace("<41>]", "<43>]"));
});

test("같은 글자로 되쓰면 내용 바이트가 같다", async () => {
  const m = await model("(AB\\101) Tj");
  const r = applyLineEdits(m, [edit(m, "ABA")], noRelayout);
  assert.deepEqual(r.outcomes, [{ ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: true }]);
  assert.deepEqual(r.content, m.content);
  assert.deepEqual(r.patches, []);
});

test("폭 차 0.4 는 조정값으로 지워 뒤 글자의 원점이 그대로다", async () => {
  const m = await model("(ABA) Tj 0 -20 Td (C) Tj");
  const r = applyLineEdits(m, [edit(m, "AEA")], noRelayout);
  assert.equal(r.outcomes[0]!.ok, true);
  assert.match(textOf(r.content), /\[\(AE\) 0\.4 \(A\)\] TJ/);
  assert.deepEqual(r.after.glyphs.slice(0, 4).map((g) => [g.text, Math.round(g.x * 1e4) / 1e4]), [["A", 100], ["E", 106], ["A", 112], ["C", 100]]);
});

test("한 줄의 두 구간을 함께 고친다", async () => {
  const m = await model("(ABABA) Tj");
  const r = applyLineEdits(m, [edit(m, "ACACA")], noRelayout);
  assert.equal(r.outcomes[0]!.ok, true);
  assert.equal(textOf(r.content), textOf(m.content).replace("(ABABA)", "(ACACA)"));
});

test("다른 사전의 글자: 그 자리에서만 폰트를 바꿨다 되돌린다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (ABA) Tj /F2 10 Tf (Z) Tj ET"], (c) => ({
    F1: simpleFont(c, { base: "AAAAAA+Nanum", embedded: true }), F2: simpleFont(c, { base: "BBBBBB+Nanum", embedded: true }),
  }));
  const m = await modelOf(doc);
  const r = applyLineEdits(m, [edit(m, "AZAZ")], noRelayout);
  assert.equal(r.outcomes[0]!.ok, true);
  assert.match(textOf(r.content), /\(A\) Tj \/F2 10 Tf \[<5A>\] TJ \/F1 10 Tf \(A\) Tj/);
  assert.deepEqual(r.after.glyphs.map((g) => [g.text, g.fontName, g.x]), [["A", "F1", 100], ["Z", "F2", 105], ["A", "F1", 110], ["Z", "F2", 115]]);
});

test("원점을 움직이는 계획은 되돌리고 거절한다", async () => {
  // 계획기를 거치지 않은 잘못된 계획: B(600)를 W(900)로 바꾸는 패치인데 "원점 유지"라고 한다 — 되읽기·폭 검사는 이 계획을 보지 않는다
  const m = await model("(ABA) Tj");
  const good = planLineEdit(m, edit(m, "ACA"), noRelayout);
  assert.ok(good.ok && good.plan !== null);
  const p = good.ok ? good.plan! : null;
  const bad: LinePlan = { ...p!, patches: [{ ...p!.patches[0]!, bytes: Uint8Array.of(0x57) }], replaced: new Map([[1, "W"]]) };
  assert.deepEqual(commitPlans(m, [bad]), { ok: false, line: 0 });
  assert.equal(commitPlans(m, [p!]).ok, true);
});

test("글만 다른 계획도 거절한다(바꾼 글자가 약속한 글이 아니다)", async () => {
  const m = await model("(ABA) Tj");
  const good = planLineEdit(m, edit(m, "ACA"), noRelayout);
  const p = good.ok ? good.plan! : null;
  assert.deepEqual(commitPlans(m, [{ ...p!, replaced: new Map([[1, "B"]]) }]), { ok: false, line: 0 });
});

test("거절된 편집은 빼고 나머지를 적용한다", async () => {
  const m = await model("(ABA) Tj 0 -20 Td (ABA) Tj");
  const r = applyLineEdits(m, [edit(m, "AZA", 0), edit(m, "ACA", 1)], noRelayout);
  assert.deepEqual(r.outcomes.map((o) => (o.ok ? "ok" : o.reason)), ["glyph-missing", "ok"]);
  assert.equal(r.after.glyphs.map((g) => g.text).join("").slice(0, 6), "ABAACA");
});

test("읽지 못하는 내용은 모형이 없다", async () => {
  const m = await model("(ABA) Tj");
  assert.equal(pageModel(Uint8Array.from("BT (A Tj", (c) => c.charCodeAt(0)), m.deps), null);
});
```

`line-keep.test.ts`·`line-verify.test.ts` 는 위에서 간접으로 본 것을 함수 단위로 한 번씩 더 고정한다: `keepPatches` 의 세 갈래가 내는 패치의 자리와 바이트(리터럴·16진·`Tj`·`TJ`), `verifyOrigins` 의 네 까닭(`count`·`text`·`origin`·`state`)마다 손으로 만든 앞·뒤 글자 목록 하나, `overflows` 가 다시 놓기 없는 계획에 `false`.

`linePageInfo` 시험(`line-apply.test.ts` 에 더한다): 편집 없는 쪽에서 `lines[i].text` = 원본·`verdict` = null·`order` 가 위→아래; 받아들인 편집의 `text` = 새 글·`verdict` = 갈래; 쪽 회전 90 에서 `order` 가 달라짐; `annots` 상자와 겹치는 줄만 `overAnnots`.

- [ ] **Step 2: 실패를 확인한다**

Run: `node --test src/engine/line-diff.test.ts src/engine/line-encode.test.ts src/engine/line-plan.test.ts src/engine/line-apply.test.ts`
Expected: FAIL — `Cannot find module`.

- [ ] **Step 3: 구현한다**

`diffUnits` 전체(`src/engine/line-diff.ts`):

```ts
// 글자 단위 최소 편집(스펙 6.2): 가장 긴 공통 부분열을 남기고 나머지를 구간으로 묶는다. 같은 길이의 답이 여럿이면 앞쪽 글자를 먼저 맞춘다.
export interface Segment { readonly at: number; readonly del: number; readonly ins: readonly string[] }

export function diffUnits(before: readonly string[], after: readonly string[]): Segment[] {
  const n = before.length, m = after.length, w = m + 1;
  // lcs[i * w + j] = before[i..] 와 after[j..] 의 가장 긴 공통 부분열 길이(줄당 1,000자 — 많아야 100만 칸)
  const lcs = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] = before[i] === after[j] ? lcs[(i + 1) * w + j + 1]! + 1 : Math.max(lcs[(i + 1) * w + j]!, lcs[i * w + j + 1]!);
    }
  }
  const out: Segment[] = [];
  let i = 0, j = 0, at = -1, del = 0, ins: string[] = [];
  const flush = (): void => {
    if (at >= 0) out.push({ at, del, ins });
    at = -1, del = 0, ins = [];
  };
  while (i < n || j < m) {
    if (i < n && j < m && before[i] === after[j]) {
      flush();
      i++, j++;
      continue;
    }
    if (at < 0) at = i;
    // 지우는 쪽이 공통 길이를 줄이지 않으면 먼저 지운다(구간 안에서는 지움 → 넣음 차례)
    if (i < n && (j >= m || lcs[(i + 1) * w + j]! >= lcs[i * w + j + 1]!)) del++, i++;
    else ins.push(after[j]!), j++;
  }
  flush();
  return out;
}
```

위 시험의 "앞쪽 글자를 먼저 맞춘다" 사례가 이 걷기와 맞는지 구현 뒤 그대로 돌려 확인한다 — 어긋나는 사례가 있으면 **시험이 기준**이다(걷는 차례를 고친다: 같은 글자를 만나면 늘 맞추고, 다르면 지움을 먼저 보는 지금 꼴에서 벗어나지 않는 한에서).

`planLineEdit`·`keepPatches`·`verifyOrigins` 는 규칙 절의 차례대로 짠다. 각 파일의 함수는 50줄 안에 든다 — `planLineEdit` 은 "앞 검사 다섯"(`precheck`), "구간 가르기"(`classify`), "원점 유지 계획 만들기"(`keepPlan`) 셋으로.

- [ ] **Step 4: 통과를 확인한다**

Run: `node --test src/engine/line-diff.test.ts src/engine/line-encode.test.ts src/engine/line-plan.test.ts src/engine/line-keep.test.ts src/engine/line-verify.test.ts src/engine/line-apply.test.ts && npm test && npm run typecheck`
Expected: 모두 PASS, 타입 오류 0.

- [ ] **Step 5: 검사를 하나씩 지워 본다(기록만 — 커밋하지 않는다)**

「안전 검사 ↔ 과제·시험」 표의 과제 7 줄마다: 그 검사의 조건을 잠깐 `false`(또는 건너뛰기)로 바꾸고 표의 시험이 **실패하는지** 본 뒤 되돌린다. 결과(검사·시험 이름·실패함)를 보고에 표로 적는다. 실패하지 않는 시험이 있으면 그 시험을 고친다.

- [ ] **Step 6: 커밋한다**

```bash
git add src/engine/line-diff.ts src/engine/line-diff.test.ts src/engine/line-encode.ts src/engine/line-encode.test.ts src/engine/line-plan.ts src/engine/line-plan.test.ts src/engine/line-keep.ts src/engine/line-keep.test.ts src/engine/line-verify.ts src/engine/line-verify.test.ts src/engine/line-apply.ts src/engine/line-apply.test.ts src/engine/test-support/line-docs.ts
git commit -m "엔진: 원점 유지 편집과 안전 검사 — 계획·적용·다시 읽어 확인(4단계 A 과제 7)"
```

---

## Task 8: 다시 놓기와 지우기

**Files:**
- Create: `src/engine/line-spacing.ts`, `src/engine/line-relayout.ts`, 각 `.test.ts`
- Modify: `src/engine/line-apply.ts`(기본 `Relayout` 을 내보낸다 — `export const relayoutLine: Relayout`), `src/engine/test-support/line-docs.ts`
- Test: `src/engine/line-spacing.test.ts`, `src/engine/line-relayout.test.ts`

**먼저 읽는다:** 스펙 3.2·5.2(가상의 공백)·6.2, 실험의 `spike/lib/spacing-model.mjs`(전체 — 이어받기 순서)·`grid-model.mjs`(절대 격자 `'abs'`)·`unified-spacing.mjs`·`edit-width.mjs`(참고만. 계획 작성자는 `spacing-model.mjs` 60행 뒤·`edit-width.mjs`·`edit-context.mjs` 를 읽지 않았다 — 아래 이어받기 차례가 실험의 `pageSpacingV2` 와 다르면 **실험의 차례를 따르고 보고에 적는다**), 과제 7 의 `LinePlan`·`verifyOrigins`.

**Interfaces**

Consumes: 과제 7 의 `PageModel`·`Segment`·`Encoded`·`LinePlan`·`PlanResult`·`Relayout`·`keepPatches`, 과제 4 의 `MoveOp`·`ShowOp`, `line-limits.ts`.

Produces:

```ts
// src/engine/line-spacing.ts
/** 이웃 글자 쌍의 실효 조정값 v(1/1000em, +면 벌어짐) = (뒤 원점 − (앞 원점 + 앞 전진)) / 앞 unitPt */
export interface PairSample { readonly left: string; readonly right: string; readonly style: string; readonly line: number; readonly v: number }
export function pairSamples(model: PageModel, skip: ReadonlySet<number>): PairSample[];
export interface SpacingRule {
  /** 새로 맞닿는 쌍(왼 글자 left, 오른 글자의 글 right)의 조정값(1/1000em) */
  gap(left: Glyph, right: string, line: Line): number;
  /** 자리를 격자에 맞춘다(격자 줄이 아니면 그대로) */
  snap(x: number, line: Line): number;
}
/** A 의 규칙(D17): 절대 격자 + 이웃 간격 이어받기. skip = 이번 편집이 건드리는 원본 글자(근거에서 뺀다) */
export function spacingRule(model: PageModel, skip: ReadonlySet<number>): SpacingRule;

// src/engine/line-relayout.ts
export const relayoutLine: Relayout;
```

**규칙**

- **목표 자리 셈**(줄의 진행 방향 좌표 — 줄은 가로이므로 x): 첫 다시 놓기 구간의 시작부터 줄 끝까지를 **꼬리**라 한다. `cursor` = 꼬리 첫 단위의 원래 원점.
  ```
  prev = 꼬리 앞의 마지막 글자(없으면 null)
  for 꼬리의 요소 e (구간을 적용한 뒤의 차례):
    새 글자(넣음·폭이 다른 치환):
      if prev 가 있고 e 가 이 구간의 첫 새 글자가 아니거나 prev 가 살아남은 원본 글자면: cursor += rule.gap(prev, e.char, line) × unitPt
      x(e) = rule.snap(cursor); cursor = x(e) + 전진(e)        // 전진 = (폭/1000 × size + tc + 공백이면 tw) × hScale × 배율
    새 가상의 공백(공백 글자를 찍을 수 없는 줄에 친 공백): cursor += wordGapOf(read, line) ?? DEFAULT_GAP_EM × sizePt
    살아남은 원본 글자 h:
      바로 앞 요소가 원본에서도 h 의 바로 앞 글자였다:  x(h) = cursor + 원래 틈(앞 → h)
      앞이 지워졌다(지우기만 한 자리):                  x(h) = cursor + 원래 틈(지운 구간 앞 글자 → 지운 구간 첫 글자). 줄 맨 앞을 지웠으면 틈 0
      앞이 새 글자다:                                    x(h) = rule.snap(cursor + rule.gap(새 글자의 base, h.text, line) × unitPt)
      cursor = x(h) + 전진(h);   δ(h) = x(h) − 원래 x(h)
    지운 가상의 공백: 틈을 없앤다(아무것도 더하지 않는다)
    prev = e
  ```
- **패치 만들기**: 목표 자리를 내용 바이트로 옮긴다.
  - 지운 글자: 그 코드 바이트를 조각에서 뺀다. 지운 구간 **안**과 **바로 뒤**의 TJ 숫자 조각은 지우고, 구간 **앞**의 숫자는 둔다(위 셈의 "원래 틈(지운 구간 앞 글자 → 첫 글자)"가 이것이다).
  - 새 글자: `base` 와 같은 사전이면 `base` 가 든 조각의 그 자리에 코드 바이트를 넣고(조각의 표기대로 — `encodeBytes`), 다른 사전이면 과제 7 의 "다른 사전" 꼴로 명령을 가른다.
  - 쌍의 조정값·가상의 공백·격자 맞춤은 그 자리의 TJ 숫자로 적는다(`Tj` 는 `TJ` 로 바꾼다). 숫자 `n` = −(벌릴 양, 1/1000em).
  - 같은 찍기 명령 안의 뒤 글자는 펜을 따라 저절로 옮겨진다. 꼬리 안에서 찍기 명령 사이에 자리 명령(`MoveOp`)이 있으면: `Tm` 은 e·f 에 δ(그 뒤 첫 글자의 δ)를 글자 공간으로 바꿔(`CTM` 선형 부분의 역) 더한다. `Td`·`TD` 는 tx·ty 에 `δ − carry` 를 더하고 `carry = δ`(줄 시작 행렬 Tlm 에 쌓인 양). `Tm` 뒤에는 `carry = δ`.
  - 꼬리 안에 `T*`·`'`·`"`·`BT`·`ET` 가 있으면 다시 놓지 않는다 → `bad-layout`(한 줄이 글자 묶음을 넘어 이어진 경우 — 까닭별 비율을 과제 15 가 잰다).
- **줄 끝에서 되돌리기**(D16): 줄의 마지막 글자 뒤에서 —
  - 펜: 줄 끝의 펜이 원본과 `Δ` 만큼 다르고, 다음 글자(다른 줄)가 자리 명령·`ET` 없이 이어 찍히면, 줄의 마지막 찍기 조각 뒤에 TJ 숫자 `Δ/unitPt` 를 넣어 되돌린다(줄 끝이 `Tj` 면 `TJ` 로).
  - 줄 시작 행렬: `carry ≠ 0` 이면 줄 뒤 같은 글자 묶음의 첫 자리 명령이 `Td`·`TD` 일 때 그 tx·ty 에서 `carry` 를 빼고, `T*`·`'`·`"` 일 때 그 앞에 `−carry` 의 `Td` 를 끼워 넣는다. `Tm`·`ET` 면 아무것도 하지 않는다.
  - 그래서 줄 밖의 글자는 하나도 움직이지 않는다 — `verifyOrigins` 가 확인한다(검사 3).
- **검사 5 — 서식 섞임**: 넣는 글자가 있는 다시 놓기 구간에서, 그 구간이 지우는 원본 글자들과 `base` 의 상태(`font`·`size`·`fill`·`mode`·`clip`·`hScale`)가 모두 같지 않으면 `mixed-state`. 지우기만 하는 구간은 보지 않는다.
- **검사 5 — 배치 타당성**: 규칙으로 정한 틈(새로 맞닿는 쌍)마다 틈이 `LAYOUT_GAP_EM × sizePt` 를 넘거나 `−0.5 × 앞 글자 전진` 보다 작으면(겹침) `bad-layout`.
- **갈래**: `erased` = Σ max(0, 구간의 del − ins 수)(가상의 공백 포함), 0 보다 크면 `"erased"`. 다시 놓기 구간 가운데 넣는 글자가 있거나 그 뒤에 살아남은 줄 글자가 있으면 `"shifted"`. 줄 끝·줄 전체의 지우기만이면 `"erased"` 만(스펙 3.2). `moved` = [꼬리의 첫 원본 글자, 줄의 끝 글자], `delta` = 넣은 글자 수 − 지운 글자 수(가상의 공백은 세지 않는다 — 글자가 아니다).
- **줄 전부 지움**(`text === ""`): 모든 글자의 코드 바이트를 빼고 줄 끝 되돌리기를 한다. 빈 문자열 조각 `()` 과 숫자만 남은 `TJ` 는 그대로 둔다(바이트를 더 고치지 않는다).
- **이어받기 차례**(`spacingRule.gap` — 중앙값): 같은 줄·같은 서식(`font`·`size`·`hScale`·`tc`)·같은 왼 글자 → 같은 줄·같은 서식·같은 글자 종류 쌍(한글·영문·숫자·공백·기호) → 같은 줄·같은 서식 → 같은 쪽·같은 서식·같은 왼 글자 → 0. 표본은 틈이 1em 미만인 이웃 쌍만, `skip` 의 글자가 낀 쌍은 뺀다.
- **절대 격자**(`snap`): 줄의 공백 아닌 글자가 6개 이상이고 그 90% 이상의 원점이 `CTM` 의 e 에서 글자 공간 단위(= `CTM` 배율, 1 미만일 때만)의 정수배(허용 0.01 단위)에 있으면 격자 줄 — 자리를 그 격자에 반올림한다. 아니면 그대로.

- [ ] **Step 1: 실패하는 시험을 쓴다** — `src/engine/line-relayout.test.ts`

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyLineEdits, commitPlans, relayoutLine } from "./line-apply.ts";
import { planLineEdit } from "./line-plan.ts";
import { lineDoc, modelOf, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, W: 900, i: 250, " ": 300 }, 32, 126);
const PRINTED = "BT /F1 10 Tf 50 50 Td (ABCWi ) Tj ET";
const model = async (body: string, fonts = W) => modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td ${body} ET ${PRINTED}`], (c) => ({ F1: simpleFont(c, { widths: fonts, embedded: true }) })));
const run = async (body: string, text: string, line = 0) => {
  const m = await model(body);
  const r = applyLineEdits(m, [{ line, print: m.lines[line]!.print, text }], relayoutLine);
  return { m, r, at: (l: number) => r.after.glyphs.filter((g) => Math.abs(g.y - (700 - 20 * l)) < 0.01).map((g) => [g.text, Math.round(g.x * 1000) / 1000]) };
};
const verdict = (r: Awaited<ReturnType<typeof run>>["r"]) => (r.outcomes[0]!.ok ? r.outcomes[0]!.verdict : r.outcomes[0]!.reason);

test("폭이 다른 글자로 바꾸면 뒤 글자를 폭 차만큼 민다", async () => {
  const { r, at } = await run("(ABA) Tj", "AWA");
  assert.deepEqual(verdict(r), { tags: ["shifted"], erased: 0, overflow: false });
  assert.deepEqual(at(0), [["A", 100], ["W", 106], ["A", 115]]); // 112 → 115: 폭 차 3pt
});

test("가운데를 지우면 뒤 글자가 당겨진다: 지움 + 자리 달라짐", async () => {
  const { r, at } = await run("(ABCA) Tj", "ACA");
  assert.deepEqual(verdict(r), { tags: ["erased", "shifted"], erased: 1, overflow: false });
  assert.deepEqual(at(0), [["A", 100], ["C", 106], ["A", 112]]);
  assert.equal(textOf(r.content).includes("(ACA) Tj"), true);
});

test("줄 끝을 지우면 지움만", async () => {
  const { r, at } = await run("(ABC) Tj", "AB");
  assert.deepEqual(verdict(r), { tags: ["erased"], erased: 1, overflow: false });
  assert.deepEqual(at(0), [["A", 100], ["B", 106]]);
});

test("줄 전부를 지우면 지움만이고 다른 줄은 그대로다", async () => {
  const { r, at } = await run("(ABC) Tj 0 -20 Td (AB) Tj", "");
  assert.deepEqual(verdict(r), { tags: ["erased"], erased: 3, overflow: false });
  assert.deepEqual(at(0), []);
  assert.deepEqual(at(1), [["A", 100], ["B", 106]]);
});

test("펜에 기대어 놓인 다음 줄: 지운 폭만큼 채워 원점을 지킨다", async () => {
  // 둘째 줄(-3000 뒤의 C)은 자리 명령 없이 같은 TJ 안에서 펜을 이어 찍힌다
  const { r } = await run("[(AB) -3000 (C)] TJ", "A");
  assert.deepEqual(verdict(r), { tags: ["erased"], erased: 1, overflow: false });
  assert.deepEqual(r.after.glyphs.slice(0, 2).map((g) => [g.text, Math.round(g.x * 1000) / 1000]), [["A", 100], ["C", 142]]);
});

test("줄 안의 Td 는 옮기고 줄을 떠나는 Td 에서 되돌린다", async () => {
  const { r, at } = await run("(AB) Tj 12 0 Td (A) Tj -12 -20 Td (C) Tj", "AWBA");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.deepEqual(at(0), [["A", 100], ["W", 106], ["B", 115], ["A", 121]]); // 뒤의 A: 112 → 121
  assert.deepEqual(at(1), [["C", 100]]);
  assert.match(textOf(r.content), /21 0 Td \(A\) Tj -21 -20 Td/);
});

test("줄 안의 Tm 은 옮기고 뒤의 Tm 은 건드리지 않는다", async () => {
  const { r, at } = await run("(AB) Tj 1 0 0 1 112 700 Tm (A) Tj 1 0 0 1 100 680 Tm (C) Tj", "AA");
  assert.deepEqual(at(0), [["A", 100], ["A", 106]]);
  assert.deepEqual(at(1), [["C", 100]]);
  assert.match(textOf(r.content), /1 0 0 1 106 700 Tm/);
  assert.match(textOf(r.content), /1 0 0 1 100 680 Tm/);
});

test("넣는 구간에 색이 섞이면 mixed-state", async () => {
  const { r } = await run("(A) Tj 1 0 0 rg (B) Tj 0 g (A) Tj", "AWWA"); // B 하나를 WW 로 — B 는 빨강, 왼쪽 이웃 A 는 검정
  assert.equal(verdict(r), "mixed-state");
});

test("지우기만 하는 구간은 색이 섞여도 된다", async () => {
  const { r, at } = await run("(A) Tj 1 0 0 rg (B) Tj 0 g (A) Tj", "AA");
  assert.deepEqual(verdict(r), { tags: ["erased", "shifted"], erased: 1, overflow: false });
  assert.deepEqual(at(0), [["A", 100], ["A", 106]]);
});

test("이어받은 간격이 0.5em 을 넘으면 bad-layout", async () => {
  // 모든 쌍이 0.6em 씩 벌어진 줄(TJ -600)에 글자를 넣으면 새 쌍도 0.6em 을 이어받는다
  const { r } = await run("[(A) -600 (B) -600 (A) -600 (B) -600 (A)] TJ", "ABCABA");
  assert.equal(verdict(r), "bad-layout");
});

test("이웃 간격 이어받기: 같은 왼 글자의 간격을 새 쌍에 쓴다", async () => {
  const { r, at } = await run("[(A) -50 (B) (A) -50 (B) (A) -50 (B)] TJ", "ABABABAC");
  assert.equal(r.outcomes[0]!.ok, true);
  const xs = at(0).map(([, x]) => x);
  assert.equal(Math.round((xs[7]! - (xs[6]! + 6)) * 1000) / 1000, 0.5); // 새 쌍 A→C 가 A 뒤 간격 0.5pt 를 이어받았다
});

test("공백 글자가 찍힌 적 없는 줄에 친 공백은 틈으로 표현한다", async () => {
  const noSpace = widthsOf({ A: 600, B: 600 }, 33, 126); // 코드 32 가 폭 표에 없고 찍힌 적도 없다
  const m = await modelOf(await lineDoc(["BT /F1 10 Tf 100 700 Td [(A) -400 (B)] TJ 0 -20 Td (AB) Tj ET"], (c) => ({ F1: simpleFont(c, { first: 33, widths: noSpace, embedded: true }) })));
  const r = applyLineEdits(m, [{ line: 1, print: m.lines[1]!.print, text: "A B" }], relayoutLine);
  assert.equal(r.outcomes[0]!.ok, true);
  const second = r.after.glyphs.filter((g) => Math.abs(g.y - 680) < 0.01).map((g) => [g.text, Math.round(g.x * 1000) / 1000]);
  assert.deepEqual(second, [["A", 100], ["B", 108.5]]); // 줄에 낱말 틈이 없다 → 0.25em = 2.5pt
});

test("가상의 공백을 지우면 틈이 없어진다", async () => {
  const { r, at } = await run("[(A) -400 (B)] TJ", "AB");
  assert.deepEqual(verdict(r), { tags: ["erased", "shifted"], erased: 1, overflow: false });
  assert.deepEqual(at(0), [["A", 100], ["B", 106]]);
});

test("밀린 끝이 같은 기준선의 다음 줄 첫 글자를 넘으면 overflow", async () => {
  const { r } = await run("(AB) Tj 1 0 0 1 130 700 Tm (C) Tj", "AWWWB"); // 끝 112 → 139 > 130
  assert.deepEqual(verdict(r), { tags: ["shifted"], erased: 0, overflow: true });
});

test("줄 끝 되돌림을 뺀 계획은 다음 줄 원점이 달라 거절한다", async () => {
  const m = await model("[(AB) -3000 (C)] TJ");
  const planned = planLineEdit(m, { line: 0, print: m.lines[0]!.print, text: "A" }, relayoutLine);
  assert.ok(planned.ok && planned.plan !== null);
  const p = planned.ok ? planned.plan! : null;
  assert.equal(commitPlans(m, [p!]).ok, true);
  // 되돌리는 조정값 패치(가장 뒤의 패치)를 뺀 계획 — 다음 줄의 C 가 6pt 당겨진다
  const last = [...p!.patches].sort((a, b) => b.start - a.start)[0]!;
  assert.deepEqual(commitPlans(m, [{ ...p!, patches: p!.patches.filter((x) => x !== last) }]), { ok: false, line: 0 });
});

test("꼬리에 글자 묶음 경계가 있으면 다시 놓지 않는다", async () => {
  const { r } = await run("(AB) Tj ET BT /F1 10 Tf 112 700 Td (A) Tj", "AWBA");
  assert.equal(verdict(r), "bad-layout");
});
```

마지막에서 둘째 시험은 "되돌리는 조정값이 가장 뒤의 패치 하나"라는 구현 꼴에 기댄다 — 패치를 다르게 묶었으면(지우기와 되돌림이 한 패치) 되돌림 숫자만 0 으로 바꾼 패치를 만들어 같은 것을 본다(시험의 뜻: 되돌림이 없으면 검사 3 이 잡는다).

`src/engine/line-spacing.test.ts`: `pairSamples` 의 v(조정값 −50 → v = 50, 틈 1em 이상은 빠짐, `skip` 이 낀 쌍은 빠짐), 이어받기의 네 단계가 차례로 쓰이는 사례 넷, 격자 줄 판정(글자 6개가 0.12pt 격자 위 → `snap(100.05)` 가 100.08 이 아니라 가장 가까운 격자, 격자가 아닌 줄은 그대로).

- [ ] **Step 2: 실패를 확인한다**

Run: `node --test src/engine/line-relayout.test.ts src/engine/line-spacing.test.ts`
Expected: FAIL — `relayoutLine` 이 없다(`SyntaxError: … does not provide an export named 'relayoutLine'`).

- [ ] **Step 3: 구현한다**

`line-relayout.ts` 는 "목표 자리 셈"(`targets`), "검사 5"(`mixedState`·`saneLayout`), "조각 패치"(`piecePatches`), "자리 명령 패치"(`movePatches`), "줄 끝 되돌리기"(`restorePatches`), "갈래"(`tagsOf`) 로 나눈다(각 50줄 안). 과제 7 의 시험(`noRelayout` 을 쓰는 것)은 그대로 통과해야 한다.

`'`·`"` 로 찍힌 글자는 과제 7 이 이미 `quote-op` 으로 거절한다. 줄 **뒤**의 첫 자리 명령이 `'`·`"` 인 경우만 여기서 다룬다(그 앞에 `Td` 를 끼운다).

- [ ] **Step 4: 통과를 확인하고, 검사 5 와 검사 3(다시 놓기)을 지워 본다**

Run: `node --test src/engine/line-relayout.test.ts src/engine/line-spacing.test.ts src/engine/line-apply.test.ts src/engine/line-plan.test.ts && npm test && npm run typecheck`
Expected: 모두 PASS. 과제 7 의 Step 5 와 같이 표의 과제 8 줄(서식 섞임·배치 타당성·줄 끝 되돌림)을 하나씩 지워 그 시험이 실패하는지 보고 보고에 적는다.

- [ ] **Step 5: 커밋한다**

```bash
git add src/engine/line-spacing.ts src/engine/line-spacing.test.ts src/engine/line-relayout.ts src/engine/line-relayout.test.ts src/engine/line-apply.ts src/engine/test-support/line-docs.ts
git commit -m "엔진: 다시 놓기와 지우기 — 뒤 글자 밀기, 줄 끝에서 상태 되돌리기, 간격 규칙(4단계 A 과제 8)"
```

---

## Task 9: 프로토콜과 세션 — 줄 정보·찍힌 글자 집합·판정

**Files:**
- Create: `src/engine/line-shelf.ts`, `src/engine/line-requests.ts`, `src/engine/cmap-loader.ts`, 각 `.test.ts`
- Modify: `src/engine/protocol.ts`, `src/engine/errors.ts`, `src/engine/session.ts`, `src/engine/client.ts`, `src/engine/worker.ts`
- Test: `src/engine/line-shelf.test.ts`, `src/engine/line-requests.test.ts`, `src/engine/cmap-loader.test.ts`, `src/engine/client.test.ts`(있는 파일에 사례 더하기)

**먼저 읽는다:** `src/engine/session.ts` 전체(`Held`·`clear`·`run`·`errorReply`·`checkTarget`), `src/engine/protocol.ts`, `src/engine/errors.ts`, `src/engine/client.ts`(`newJob`·`conn.submit`·`job.needs`·`previewVia`), `src/engine/engine-connection.ts`(요청 줄·워커 다시 띄우기 — 새 요청 종류가 다시 보내기 규칙에 드는 자리), `src/engine/rewrite-io.ts`(`reopenForRewrite`), `src/engine/preview-shelf.ts`(`NormalizedShelf` 의 상한·놓기 꼴 — 같은 꼴로 짓는다), `src/engine/page-geometry.ts`(`pageGeometry`), `src/viewer/pdfjs-setup.ts`(`PDFJS_ASSET_URLS.cMapUrl` — 같은 주소 규칙).

**Interfaces**

Consumes: 과제 6(`createGlyphSetBuilder`), 과제 7·8(`pageModel`·`applyLineEdits`·`linePageInfo`·`relayoutLine`·`EditInput`), 과제 3(`CMapLoader`·`createFontReader`), 과제 4(`resourceView`), 과제 2(`readPageContent`).

Produces:

```ts
// src/engine/protocol.ts
/** 화면이 보내는 편집 한 줄(갈래는 엔진이 정한다) */
export interface LineEditInput { readonly line: number; readonly print: string; readonly text: string }
/** 찍힌 글자 집합 만들기의 진행: next 쪽까지 훑었다(next === total 이면 끝) */
export interface LineGlyphsProgress { readonly next: number; readonly total: number }
// PreviewOutput 에 더한다: 그 쪽에 글 편집이 있을 때만 싣는다
lines?: LinePageInfo;
// EngineRequest 에 더한다 — sourceId 는 **그 쪽의 원본 번호**(바탕이 아닐 수 있다), index 는 원본 쪽 번호
| { id: number; type: "line-info"; sourceId: string; index: number; rotation: number; edits: readonly LineEditInput[] }
| { id: number; type: "line-glyphs"; sourceId: string }
| { id: number; type: "line-judge"; sourceId: string; index: number; edit: LineEditInput; others: readonly LineEditInput[] }
// EngineResponse 에 더한다
| { id: number; ok: true; type: "line-info"; result: LinePageInfo }
| { id: number; ok: true; type: "line-glyphs"; result: LineGlyphsProgress }
| { id: number; ok: true; type: "line-judge"; result: LineJudgement }
// 오류 응답을 넓힌다(D23)
| { id: number; ok: false; error: { code: EngineErrorCode; message: string; line?: LineFault } }
export interface LineFault { readonly page: string; readonly line: number; readonly reason: LineRefusal }

// src/engine/errors.ts
| "line-edit-refused"   // 글 편집을 저장·미리보기에서 다시 계산했더니 받아들일 수 없다(줄이 달라졌거나 갈래가 다르다 — 스펙 4)
// EngineError 의 detail 에 line?: LineFault 를 더하고 필드로 든다

// src/engine/line-shelf.ts
export interface PageView { readonly model: PageModel | null; readonly rotation: number; readonly annots: readonly (readonly [number, number, number, number])[] }
export interface SourceLines {
  readonly builder: GlyphSetBuilder;
  /** 그 쪽의 원본 모형(편집과 무관 — LRU 가 든다). 쪽 번호가 범위 밖이면 RangeError */
  page(index: number): Promise<PageView>;
}
export class LineShelf {
  constructor(loadCMap: CMapLoader);
  /** 그 원본의 선반(없으면 reopenForRewrite 로 읽기 전용 사본을 만든다) */
  of(sourceId: SourceId, doc: OpenedDocument): Promise<SourceLines>;
  drop(sourceId: SourceId): void;
  clear(): void;
  /** 시험용: 지금 든 쪽 모형 수 */
  readonly held: number;
}

// src/engine/line-requests.ts
export function runLineInfo(held: Held, req: Extract<EngineRequest, { type: "line-info" }>): Promise<SessionReply>;
export function runLineGlyphs(held: Held, req: Extract<EngineRequest, { type: "line-glyphs" }>): Promise<SessionReply>;
export function runLineJudge(held: Held, req: Extract<EngineRequest, { type: "line-judge" }>): Promise<SessionReply>;
/** 쪽 하나의 편집을 원본 모형에서 계산한다(줄 정보·판정·저장·미리보기가 모두 이 함수를 쓴다) */
export function computeLines(lines: SourceLines, index: number, edits: readonly LineEditInput[]): Promise<{ view: PageView; result: ApplyResult | null }>;

// src/engine/cmap-loader.ts
export function createCMapLoader(base: string, fetcher: (url: string) => Promise<{ ok: boolean; arrayBuffer(): Promise<ArrayBuffer> }>): CMapLoader;

// src/engine/session.ts
// Held 에 더한다
readonly lines: LineShelf;
// SessionOptions 에 더한다
/** 미리 정의된 CMap 로더(기본: 늘 null — 그 폰트의 줄은 고칠 수 없음이 된다) */
loadCMap?: CMapLoader;

// src/engine/client.ts — EngineClient 에 더한다
lineInfo(sourceId: SourceId, index: number, rotation: number, edits: readonly LineEditInput[], signal?: AbortSignal): Promise<LinePageInfo>;
lineGlyphs(sourceId: SourceId): Promise<LineGlyphsProgress>;
lineJudge(sourceId: SourceId, index: number, edit: LineEditInput, others: readonly LineEditInput[], signal?: AbortSignal): Promise<LineJudgement>;
```

**규칙**

- **선반**(D13): 원본마다 `reopenForRewrite(doc)` 로 연 **읽기 전용** `PDFDocument` 하나, 그 문서의 `FontReader` 하나, `GlyphSetBuilder` 하나. 이 문서는 절대 고치지 않는다(`writePageContent` 를 부르지 않는다 — 시험이 저장 바이트로 지킨다). 쪽 모형은 세션 전체에서 `PAGE_READ_LIMIT`(32)개까지 LRU 로 들고, 넘으면 가장 오래 쓰지 않은 것을 놓는다. 원본을 놓으면(`drop-source`) 그 선반과 쪽 모형을, 바탕을 새로 열거나 닫으면(`clear`) 전부 놓는다 — `session.ts` 의 `clear`·`runDropSource` 가 `held.normalized` 와 나란히 부른다.
- 저장·미리보기의 다시 열기(`rewritePipeline` 의 `reopenForRewrite`)와 **같은 함수로 같은 바이트를 읽으므로** 객체 번호가 같고(폰트 신원 `LineFont.id` 가 같다), 풀린 쪽 내용 바이트가 같다. 과제 10 이 이것을 시험으로 고정한다.
- `PageView.rotation` = `pageGeometry(leaf).rotation`(상속 포함), `annots` = 그 쪽 `/Annots` 의 `/Rect`(정규화한 네 수 — 읽지 못하는 것은 건너뛴다), `bounds` = `pageGeometry` 의 보이는 상자. `model` 이 `null` 이면 그 쪽은 `"unreadable"`.
- **`line-info`**: `rotation` 은 화면이 더한 회전(0·90·180·270 이 아니면 `MALFORMED_REQUEST_TEXT`). 편집이 비어 있으면 집합을 만들지 않고 원본 줄만 답한다(첫 줄 정보가 집합을 기다리지 않게 — 8.2 "줄 정보 300ms"). 편집이 있으면 집합을 끝까지 만든 뒤(`builder.finish()`) `computeLines`. 줄이 하나도 없으면 `{ lines: [], block: "no-text" }`, 읽지 못했으면 `{ lines: [], block: "unreadable" }`.
- **`line-glyphs`**: `builder.step(GLYPH_SET_CHUNK)` 한 번 하고 `{ next, total }`. 다 만든 뒤에는 그대로 `{ total, total }`.
- **`line-judge`**: 집합을 끝까지 만든다(화면은 그 전에 `line-glyphs` 를 되풀이해 진행률을 보이지만, 워커가 다시 떠 집합이 없어도 답이 맞아야 한다). `computeLines(index, [...others, edit])` 의 마지막 결과가 답이다 — `others` 를 먼저 두어 충돌(D25) 판정이 저장 때와 같다(저장은 줄 번호 차례 — 그래서 `others` 와 `edit` 를 **줄 번호 오름차순**으로 정렬해 계산하고 `edit` 의 자리의 결과를 돌려준다).
- 세 요청 모두 모양 검사를 먼저 한다: `sourceId` 문자열, `index` 0 이상의 정수, 편집마다 `line` 0 이상의 정수·`print`·`text` 문자열, 편집 수 ≤ 그 쪽에서 있을 수 있는 수(상한 10,000). 어긋나면 `EngineError("internal", MALFORMED_REQUEST_TEXT)`. 세션에 없는 원본은 `source-missing`.
- 요청은 세션의 줄(`tail`)에서 차례로 돈다(지금 구조 그대로). 그래서 `builder.step` 이 겹치지 않는다.
- **오류 응답의 `line`**: `errorReply` 가 `EngineError.line` 이 있으면 `error.line` 으로 싣는다. 이 필드에는 쪽 고유 번호·줄 번호·까닭 코드만 있다(파일 내용이 없다).
- **CMap 로더**: 이름 검사(과제 3 의 정규식과 같은 것 — `line-cmap.ts` 가 내보낸 `isCMapName`)를 통과한 이름만 `new URL(`${name}.bcmap`, base)` 로 받는다. 이름마다 한 번(약속을 캐시 — 실패도 캐시해 같은 이름을 되풀이해 받지 않는다). `ok` 가 아니거나 던지면 `null`. `worker.ts` 는 `createSession({ loadCMap: createCMapLoader(주소, (u) => fetch(u)) })` — 주소는 `src/viewer/pdfjs-setup.ts` 가 `cMapUrl` 을 만드는 식과 같은 값이어야 한다. **확인하고 쓴다:** 워커 안에서 `import.meta.env.BASE_URL` 을 쓸 수 있는지(Vite 의 워커 빌드), `pdfjs-setup.ts` 의 그 식을 워커가 import 해도 PDF.js 본체가 워커 번들에 딸려 오지 않는지 확인한다 — 딸려 오면 주소 식만 작은 모듈(`src/core/asset-urls.ts`)로 빼 둘이 함께 쓴다. CSP(`connect-src 'self'`)는 같은 출처라 바꾸지 않는다 — `index.html`·배포 설정의 CSP 를 읽어 확인한다.
- **클라이언트**: 세 메서드는 `layoutTextVia` 와 같은 꼴(`newJob` → `conn.submit`)이고 `job.needs = [sourceId]`(워커가 다시 뜨면 그 원본을 다시 연다 — `normalizeVia` 와 같다). `signal` 이 끊기면 `previewVia` 처럼 `conn.abandon(job)`.

- [ ] **Step 1: 실패하는 시험을 쓴다** — `src/engine/line-requests.test.ts`

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSession, MALFORMED_REQUEST_TEXT, type Session } from "./session.ts";
import type { EngineRequest, EngineResponse } from "./protocol.ts";
import { lineDoc, nodeCMaps, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, W: 900 }, 32, 126);
const PAGE = "BT /F1 10 Tf 100 700 Td (ABA) Tj 0 -20 Td (AB) Tj ET BT /F1 10 Tf 50 50 Td (CW) Tj ET";
async function opened(pages: readonly string[] = [PAGE]): Promise<{ s: Session; ask: (r: Record<string, unknown>) => Promise<EngineResponse> }> {
  const doc = await lineDoc(pages, (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  const bytes = await doc.save({ useObjectStreams: false });
  const s = createSession({ loadCMap: nodeCMaps, now: () => new Date(0) });
  let id = 0;
  const ask = async (r: Record<string, unknown>) => (await s.handle({ id: ++id, ...r } as EngineRequest)).response;
  const open = await ask({ type: "open", sourceId: "a", bytes: bytes.slice().buffer });
  assert.equal(open.ok, true);
  return { s, ask };
}
const ok = <T,>(r: EngineResponse): T => { assert.equal(r.ok, true, JSON.stringify(r)); return (r as unknown as { result: T }).result; };
type Info = { lines: { line: number; print: string; text: string; order: number; block: string | null; verdict: unknown; box: number[] }[]; block: string | null };

test("line-info: 원본 줄을 번호·지문·읽는 차례와 함께 준다(집합을 만들지 않는다)", async () => {
  const { ask } = await opened();
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  assert.equal(info.block, null);
  assert.deepEqual(info.lines.map((l) => [l.line, l.text, l.order, l.block, l.verdict]), [[0, "ABA", 0, null, null], [1, "AB", 1, null, null], [2, "CW", 2, null, null]]);
  assert.match(info.lines[0]!.print, /^[0-9a-f]{16}$/);
  const glyphs = ok<{ next: number; total: number }>(await ask({ type: "line-glyphs", sourceId: "a" }));
  assert.deepEqual(glyphs, { next: 1, total: 1 }); // 위 요청이 집합을 만들지 않았으므로 이제 처음 훑는다
});

test("line-glyphs: 쪽 16개씩 나아가고 끝난 뒤에는 그대로다", async () => {
  const { ask } = await opened(Array.from({ length: 20 }, () => PAGE));
  assert.deepEqual(ok(await ask({ type: "line-glyphs", sourceId: "a" })), { next: 16, total: 20 });
  assert.deepEqual(ok(await ask({ type: "line-glyphs", sourceId: "a" })), { next: 20, total: 20 });
  assert.deepEqual(ok(await ask({ type: "line-glyphs", sourceId: "a" })), { next: 20, total: 20 });
});

test("line-judge: 갈래를 답하고, 집합이 없어도 그 자리에서 만든다", async () => {
  const { ask } = await opened();
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const edit = (line: number, text: string) => ({ line, print: info.lines[line]!.print, text });
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: edit(0, "ACA"), others: [] })), { ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: false });
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: edit(0, "AWA"), others: [] })), { ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: false }, unchanged: false });
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: edit(0, "ABA"), others: [] })), { ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: true });
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: edit(0, "AZA"), others: [] })), { ok: false, reason: "glyph-missing", char: "Z" });
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: { ...edit(0, "ACA"), print: "0000000000000000" }, others: [] })), { ok: false, reason: "print-mismatch" });
});

test("line-info: 편집을 실으면 지금 글·갈래·지금 상자를 준다", async () => {
  const { ask } = await opened();
  const before = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const after = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [{ line: 0, print: before.lines[0]!.print, text: "AWWA" }] }));
  assert.equal(after.lines[0]!.text, "AWWA");
  assert.equal(after.lines[0]!.print, before.lines[0]!.print); // 지문은 원본 줄의 것
  assert.deepEqual(after.lines[0]!.verdict, { tags: ["shifted"], erased: 0, overflow: false });
  assert.ok(after.lines[0]!.box[2]! > before.lines[0]!.box[2]!);
  assert.equal(after.lines[1]!.text, "AB");
});

test("글자 정보가 없는 쪽·읽지 못하는 쪽", async () => {
  const { ask } = await opened(["0 0 10 10 re f", "BT /F1 10 Tf (A Tj ET"]);
  assert.deepEqual(ok(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] })), { lines: [], block: "no-text" });
  assert.deepEqual(ok(await ask({ type: "line-info", sourceId: "a", index: 1, rotation: 0, edits: [] })), { lines: [], block: "unreadable" });
});

test("모양이 깨진 요청과 없는 원본", async () => {
  const { ask } = await opened();
  for (const bad of [{ index: -1 }, { index: 1.5 }, { rotation: 45 }, { edits: [{ line: 0 }] }, { edits: "x" }, { index: 99 }]) {
    const r = await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [], ...bad });
    assert.deepEqual(r.ok === false && [r.error.code, r.error.message], ["internal", MALFORMED_REQUEST_TEXT], JSON.stringify(bad));
  }
  const r = await ask({ type: "line-glyphs", sourceId: "zz" });
  assert.equal(r.ok === false && r.error.code, "source-missing");
});

test("바탕을 닫으면 선반도 비운다(다시 열면 처음부터 훑는다)", async () => {
  const { ask } = await opened();
  assert.deepEqual(ok(await ask({ type: "line-glyphs", sourceId: "a" })), { next: 1, total: 1 });
  await ask({ type: "close" });
  const r = await ask({ type: "line-glyphs", sourceId: "a" });
  assert.equal(r.ok, false);
});
```

`src/engine/line-shelf.test.ts`: 쪽 33개를 차례로 읽으면 `held` 가 32 이고 첫 쪽을 다시 읽으면 새 모형 객체다(LRU); 같은 쪽을 두 번 읽으면 같은 객체; `drop` 이 그 원본의 쪽만 놓는다; 선반의 문서는 요청을 몇 번 해도 `save()` 바이트가 처음과 같다(읽기 전용).

`src/engine/cmap-loader.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCMapLoader } from "./cmap-loader.ts";

const fake = (bodies: Record<string, number[] | "throw" | 404>) => {
  const calls: string[] = [];
  const fetcher = async (url: string) => {
    calls.push(url);
    const body = bodies[url];
    if (body === "throw") throw new Error("network");
    return { ok: Array.isArray(body), arrayBuffer: async () => Uint8Array.from(Array.isArray(body) ? body : []).buffer };
  };
  return { calls, fetcher };
};

test("같은 출처의 bcmap 을 이름마다 한 번 받는다", async () => {
  const { calls, fetcher } = fake({ "https://app.test/base/pdfjs/cmaps/KSCms-UHC-H.bcmap": [1, 2, 3] });
  const load = createCMapLoader("https://app.test/base/pdfjs/cmaps/", fetcher);
  assert.deepEqual([...(await load("KSCms-UHC-H"))!], [1, 2, 3]);
  assert.deepEqual([...(await load("KSCms-UHC-H"))!], [1, 2, 3]);
  assert.equal(calls.length, 1);
});

test("없는 이름·끊긴 받기는 null 이고 다시 받지 않는다", async () => {
  const { calls, fetcher } = fake({ "https://app.test/pdfjs/cmaps/B.bcmap": "throw" });
  const load = createCMapLoader("https://app.test/pdfjs/cmaps/", fetcher);
  assert.equal(await load("A"), null);
  assert.equal(await load("B"), null);
  assert.equal(await load("B"), null);
  assert.equal(calls.length, 2);
});

test("경로 문자가 든 이름은 받지 않는다", async () => {
  const { calls, fetcher } = fake({});
  const load = createCMapLoader("https://app.test/pdfjs/cmaps/", fetcher);
  for (const name of ["../secret", "a/b", "a\\b", "", "http://x", "a?b", "a#b", "%2e%2e"]) assert.equal(await load(name), null, name);
  assert.equal(calls.length, 0);
});
```

`client.test.ts`(있는 가짜 운송 수단 도우미로): `lineJudge` 가 요청 `{ type: "line-judge", sourceId, index, edit, others }` 를 보내고 응답의 `result` 를 돌려준다; 응답 종류가 다르면 `internal`; `signal` 을 끊으면 `cancelled` 로 끝난다(`preview` 의 같은 시험을 본떠).

- [ ] **Step 2: 실패를 확인한다**

Run: `node --test src/engine/line-requests.test.ts src/engine/line-shelf.test.ts src/engine/cmap-loader.test.ts`
Expected: FAIL — `line-requests.test.ts` 는 `알 수 없는 요청 종류: line-info`(응답 `ok: false`), 나머지는 `Cannot find module`.

- [ ] **Step 3: 구현한다**

`session.ts` 의 `run` 에 `case "line-info": return runLineInfo(held, req);` 등 셋을 더한다(`default` 의 `never` 검사가 빠뜨림을 잡는다). `createSession` 은 `lines: new LineShelf(opts?.loadCMap ?? (async () => null))`. `line-requests.ts` 가 `session.ts` 의 `Held`·`SessionReply`·`MALFORMED_REQUEST_TEXT` 를 **타입·상수로만** 가져오고 `session.ts` 가 `line-requests.ts` 의 함수를 가져온다 — 값의 순환이 생기면(`MALFORMED_REQUEST_TEXT`) 그 상수를 `errors.ts` 로 옮기고 `session.ts` 가 다시 내보낸다(기존 import 가 깨지지 않게).

`computeLines`:

```ts
export async function computeLines(lines: SourceLines, index: number, edits: readonly LineEditInput[]): Promise<{ view: PageView; result: ApplyResult | null }> {
  const view = await lines.page(index);
  if (view.model === null || edits.length === 0) return { view, result: null };
  await lines.builder.finish(); // 찍힌 글자 판정은 집합이 다 있어야 맞다
  const ordered = [...edits].sort((a, b) => a.line - b.line);
  return { view, result: applyLineEdits(view.model, ordered, relayoutLine) };
}
```

`ApplyResult.outcomes` 는 `ordered` 의 차례다 — 부르는 쪽은 줄 번호로 찾는다(같은 줄의 편집이 둘이면 `MALFORMED_REQUEST_TEXT`).

- [ ] **Step 4: 통과를 확인한다**

Run: `node --test src/engine/line-requests.test.ts src/engine/line-shelf.test.ts src/engine/cmap-loader.test.ts src/engine/client.test.ts src/engine/session.test.ts && npm test && npm run typecheck`
Expected: 모두 PASS, 타입 오류 0(`EngineResponse` 를 `switch` 로 다 가르는 곳이 새 종류로 타입 오류를 내면 그 자리에 갈래를 더한다 — 고친 곳을 보고에 적는다).

- [ ] **Step 5: 커밋한다**

```bash
git add src/engine/protocol.ts src/engine/errors.ts src/engine/session.ts src/engine/client.ts src/engine/client.test.ts src/engine/worker.ts src/engine/line-shelf.ts src/engine/line-shelf.test.ts src/engine/line-requests.ts src/engine/line-requests.test.ts src/engine/cmap-loader.ts src/engine/cmap-loader.test.ts
git commit -m "엔진: 줄 정보·찍힌 글자 집합·판정 요청과 원본별 선반(4단계 A 과제 9)"
```

**보고에 한 줄:** 워커의 CMap 주소를 어떻게 정했고 CSP 를 어디서 확인했는지. **로딩 상태:** 해당 없음(화면 없음 — 진행 수치는 `line-glyphs` 응답이 준다).

---

## Task 10: 저장과 미리보기 — 같은 쓰기 모듈

**Files:**
- Create: `src/engine/text-edit-write.ts`, `src/engine/text-edit-write.test.ts`
- Modify: `src/engine/build.ts`, `src/engine/page-preview.ts`, `src/engine/build-notices.ts`, `src/engine/session.ts`(`runBuild`·`runPreview` 가 선반을 넘긴다), `src/engine/rewrite.ts`(`normalizeDocument` 가 `rewritePipeline` 을 부르는 자리 — 인자 차례가 바뀌면)
- Test: `src/engine/text-edit-write.test.ts`, `src/engine/page-preview.test.ts`·`build-notices.test.ts`(있는 파일에 사례 더하기)

**먼저 읽는다:** 스펙 4(저장 때 재계산)·6.3·6.4, `src/engine/build.ts` 전체(`rewritePipeline`·`loadInserted`·`writeObjects`·`buildDocument`), `src/engine/build-pages.ts` 의 `rebuildPages`(끼워 넣은 쪽을 어떻게 옮기는지 — 옮기기 **앞**에 고쳐야 한다), `src/engine/page-preview.ts` 전체, `src/engine/build-notices.ts`(`RewriteReport`·`BuildDetail`·`EMPTY_DETAIL`·`dependentNotices`), `src/engine/build-orphans.ts`(`dropOrphanedResources` — 닿지 않게 된 객체를 지우는 기존 방식), `src/engine/content-balance.ts`·`build-flatten*.ts`(굳히기·감싸기가 쪽 내용을 고치는 자리 — 글 편집은 그 **앞**).

**Interfaces**

Consumes: 과제 9(`LineShelf`·`computeLines`·`LineFault`·`line-edit-refused`), 과제 2(`readPageContent`·`writePageContent`), 과제 1(`lineEditsOn`·`sameVerdict`·`tagCounts`), 과제 7(`linePageInfo`).

Produces:

```ts
// src/engine/text-edit-write.ts
export interface LineTarget {
  readonly page: PageId; readonly source: SourceId; readonly index: number;
  readonly edits: readonly LineEdit[];
}
/** 상태의 쪽 차례에 있는 원본 쪽 가운데 글 편집이 있는 것(쪽 차례대로) */
export function lineTargets(state: DocState): LineTarget[];
export interface LineWriteReport { readonly edits: number; readonly erased: number; readonly shifted: number }
export const NO_LINE_WRITES: LineWriteReport;
/**
 * 그 쪽(leaf — 저장이 연 문서나 미리보기의 새 문서 안)에 편집을 쓴다. 계산은 선반의 원본 모형에서 하고(computeLines),
 * leaf 의 풀린 내용이 원본 모형의 내용과 바이트까지 같을 때만 패치를 옮긴다. 다르면 "mismatch"(아무것도 고치지 않는다).
 * 편집이 거절되거나 갈래가 편집 값과 다르면 EngineError("line-edit-refused", …, { line }) (스펙 4, 검사 6)
 */
export function writeLineEdits(ctx: PDFContext, leaf: PDFDict, target: LineTarget, lines: SourceLines): Promise<{ status: "written" | "mismatch"; info: LinePageInfo | null; dropped: PDFObject[] }>;
/** 저장·subset 미리보기: 다시 연 문서들(바탕 pdf + 끼워 넣은 loaded)의 그 쪽들에 쓴다. 쪽 다시 짜기 앞에서 부른다 */
export function writeAllLineEdits(pdf: PDFDocument, loaded: ReadonlyMap<SourceId, PDFDocument>, state: DocState, sources: ReadonlyMap<SourceId, OpenedDocument>, shelf: LineShelf): Promise<LineWriteReport>;

// src/engine/build.ts — rewritePipeline 의 여섯째 인자, buildDocument 의 opts.lines
lines: LineShelf | null = null
// src/engine/build-notices.ts
// BuildNotice 에 "line-edits" | "line-erased-traces" | "line-edits-untagged"
// RewriteReport 에 lineEdits: LineWriteReport
// BuildDetail 에 lineEdits: { readonly total: number; readonly erased: number; readonly shifted: number }   // 편집 수와 갈래별 곳 수(편집 하나가 두 갈래면 두 수에 모두 든다)
```

**규칙**

- **자리**(스펙 6.3 "굳히기 앞·감싸기 앞"): `rewritePipeline` 에서 `loadInserted` 바로 뒤, `rebuildPages` **앞**. 이때 `pdf`(바탕)와 `loaded` 의 문서는 `reopenForRewrite` 로 막 읽은 그대로라 선반의 사본과 객체 번호·내용 바이트가 같다. 대상은 `lineTargets(state)` — 쪽 차례에 없는(지운) 쪽의 편집은 쓰지 않는다.

  ```ts
  const loaded = await loadInserted(sources, state);
  const lineEdits = lines === null ? requireNoLineEdits(state) : await writeAllLineEdits(pdf, loaded, state, sources, lines);
  const rebuilt = await rebuildPages(pdf, state, loaded);
  ```

  `requireNoLineEdits(state)`: `hasLineEdits(state)` 면 `EngineError("internal", "글 편집을 쓸 선반이 없습니다")`, 아니면 `NO_LINE_WRITES`(정규화본 만들기는 원본 그대로인 상태라 여기로 온다).
- 저장 길에서 `writeLineEdits` 가 `"mismatch"` 면(같은 함수로 같은 바이트를 읽었으므로 일어나지 않아야 한다) `EngineError("line-edit-refused", …, { line: { page, line: 첫 편집의 줄, reason: "verify" } })` — 조용히 다른 길로 쓰지 않는다.
- **닿지 않는 스트림**(스펙 6.3): `writePageContent` 가 돌려준 옛 내용 참조마다, **그 문서의 어느 쪽 `/Contents` 도** 더는 가리키지 않으면 `ctx.delete(ref)`. 쪽들을 한 번 훑어 "아직 쓰이는 내용 참조" 집합을 만들고 견준다(문서마다 한 번 — 편집 쪽 수와 무관). **확인하고 쓴다:** `build-orphans.ts` 의 `dropOrphanedResources` 가 이 일을 이미 하는지 읽고, 하면 그것을 쓴다. pdf-lib 의 `save` 가 닿지 않는 간접 객체를 파일에 쓰는지 설치본(`core/writers/PDFWriter`)에서 확인해 보고에 적는다(쓰지 않더라도 지우는 것은 남긴다 — 과제 15 의 누출 검사 8.1-10 이 결과로 지킨다).
- **미리보기 copy 길**: `previewByCopy` 에서 `copyPages`·`addPage`·`addRotation` 뒤, `objectTargets` **앞**에 `writeLineEdits(out.context, added.node, target, lines)`. `"mismatch"` 면(정규화가 그 쪽 내용을 고친 문서 — 남는 `Q` 정리 등) copy 길을 버리고 **subset 길로 다시** 간다: `previewByCopy` 가 `null` 을 돌려주면 `buildPreview` 가 `previewBySubset` 을 부른다. copy 길은 새 문서(`out`)만 고치므로 정규화본 선반의 문서는 그대로다(시험으로 지킨다).
- **미리보기 subset 길**: `rewritePipeline(..., held.lines)` 그대로.
- **줄 정보 싣기**: 그 쪽에 글 편집이 있으면 `PreviewOutput.lines` = `linePageInfo(model, edits, result, { rotation: (원본 회전 + 더한 회전) mod 360, annots })`. copy 길은 `writeLineEdits` 의 `info`, subset 길은 `rewritePipeline` 뒤 `computeLines` 를 한 번 더 불러(쪽 모형은 LRU 에 있다) 만든다 — 두 길의 `lines` 가 같아야 한다(시험).
- **검사 6(갈래 재계산)**: 편집마다 결과가 `ok` 이고 `sameVerdict(결과 갈래, edit.verdict)` 여야 한다. `unchanged` 인 편집(새 글 = 원본)은 갈래가 빈 것일 때만 통과하고 아무것도 쓰지 않는다. 어긋난 첫 편집으로 `line-edit-refused`: 거절이면 `reason` = 그 까닭, 갈래만 다르면 `reason: "verify"`. 문구는 고정(`"글 편집을 저장할 수 없습니다"`) — 화면이 `line` 으로 줄을 가리킨다.
- **안내**(D22): `dependentNotices` 가 `report.lineEdits.edits > 0` 이면 `"line-edits"` 와 `detail.lineEdits = { total: edits, erased, shifted }`(곳 수는 `tagCounts` 와 같은 세기 — 엔진은 `LineWriteReport` 로), `erased > 0` 이면 `"line-erased-traces"`, `report.tagged && edits > 0` 이면 `"line-edits-untagged"`. `EMPTY_DETAIL.lineEdits = { total: 0, erased: 0, shifted: 0 }`.
- **원본 그대로 저장**: `isPristine` 이 `lineEdits` 를 보므로(과제 1) 글 편집이 있으면 다시 쓰기 길로 간다. 글 편집이 없는 저장의 바이트는 이 과제 앞뒤로 같아야 한다(`npm run verify` 의 동일성 — 과제 15 에서 확인, 여기서는 기존 시험).
- 암호 문서·서명 문서의 다른 안내는 그대로다(글 편집도 "편집"이다 — PDF/A 표시 빼기 등 `!isPristine` 갈래가 그대로 탄다).

- [ ] **Step 1: 실패하는 시험을 쓴다** — `src/engine/text-edit-write.test.ts`

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { createDocState, type DocState } from "../core/doc-state.ts";
import { putLineEdit, type LineEdit } from "../core/line-edits.ts";
import { deletePages } from "../core/page-ops.ts";
import { readPageContent } from "./page-content.ts";
import type { EngineRequest, EngineResponse } from "./protocol.ts";
import { createSession } from "./session.ts";
import { lineDoc, nodeCMaps, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, W: 900 }, 32, 126);
const P0 = "q 1 0 0 1 0 0 cm BT /F1 10 Tf 100 700 Td (ABA) Tj 0 -20 Td (AB) Tj ET Q BT /F1 10 Tf 50 50 Td (CW) Tj ET";
const P1 = "BT /F1 10 Tf 100 700 Td (BBB) Tj ET";
const EMPTY = { images: {}, fonts: {} };

async function setup(pages: readonly (string | readonly string[])[] = [P0, P1]) {
  const doc = await lineDoc(pages, (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  const bytes = await doc.save({ useObjectStreams: false });
  const s = createSession({ loadCMap: nodeCMaps, now: () => new Date(0) });
  let id = 0;
  const ask = async (r: Record<string, unknown>): Promise<EngineResponse> => (await s.handle({ id: ++id, ...r } as EngineRequest)).response;
  await ask({ type: "open", sourceId: "a", bytes: bytes.slice().buffer });
  const state = createDocState({ id: "a", name: "a.pdf", byteLength: bytes.length, pageCount: pages.length });
  /** 판정을 받아 편집 값을 만든다(화면의 두 걸음과 같다) */
  const edit = async (index: number, line: number, text: string): Promise<LineEdit> => {
    const info = (await ask({ type: "line-info", sourceId: "a", index, rotation: 0, edits: [] })) as { result: { lines: { print: string }[] } };
    const print = info.result.lines[line]!.print;
    const j = (await ask({ type: "line-judge", sourceId: "a", index, edit: { line, print, text }, others: [] })) as { result: { ok: true; verdict: LineEdit["verdict"] } };
    assert.equal(j.result.ok, true);
    return { line, print, text, verdict: j.result.verdict };
  };
  const build = (st: DocState) => ask({ type: "build", sourceId: "a", state: st, assets: EMPTY });
  const preview = (st: DocState, page: string) => ask({ type: "preview", sourceId: "a", state: { ...st, order: [page] }, assets: EMPTY });
  return { ask, state, edit, build, preview, original: bytes };
}
const contentOf = async (bytes: ArrayBuffer, i: number): Promise<string> => {
  const pdf = await PDFDocument.load(new Uint8Array(bytes), { updateMetadata: false });
  return textOf(readPageContent(pdf.context, pdf.getPage(i).node)!.bytes);
};
const built = (r: EngineResponse) => { assert.equal(r.ok, true, JSON.stringify(r)); return (r as unknown as { result: { bytes: ArrayBuffer; identity: boolean; notices: string[]; detail: { lineEdits: unknown } } }).result; };

test("저장: 고친 줄의 바이트만 다르고 다른 쪽은 그대로다", async () => {
  const t = await setup();
  const state = putLineEdit(t.state, "a:0", await t.edit(0, 0, "ACA"));
  const out = built(await t.build(state));
  assert.equal(out.identity, false);
  assert.equal(await contentOf(out.bytes, 0), `${P0.replace("(ABA)", "(ACA)")}\n`);
  assert.equal(await contentOf(out.bytes, 1), `${P1}\n`);
});

test("저장: 갈래별 곳 수와 안내", async () => {
  const t = await setup();
  let state = putLineEdit(t.state, "a:0", await t.edit(0, 0, "ACA"));
  state = putLineEdit(state, "a:0", await t.edit(0, 1, "A"));
  state = putLineEdit(state, "a:1", await t.edit(1, 0, "BWB"));
  const out = built(await t.build(state));
  assert.deepEqual(out.detail.lineEdits, { total: 3, erased: 1, shifted: 1 });
  assert.ok(out.notices.includes("line-edits"));
  assert.ok(out.notices.includes("line-erased-traces"));
  assert.equal(out.notices.includes("line-edits-untagged"), false);
});

test("지운 것이 없으면 흔적 안내가 없다", async () => {
  const t = await setup();
  const out = built(await t.build(putLineEdit(t.state, "a:0", await t.edit(0, 0, "ACA"))));
  assert.equal(out.notices.includes("line-erased-traces"), false);
});

test("편집 값의 갈래가 다시 계산한 것과 다르면 line-edit-refused", async () => {
  const t = await setup();
  const real = await t.edit(0, 0, "AWA"); // 자리 달라짐
  assert.deepEqual(real.verdict.tags, ["shifted"]);
  const forged = { ...real, verdict: { tags: [], erased: 0, overflow: false } };
  const r = await t.build(putLineEdit(t.state, "a:0", forged));
  assert.deepEqual(r.ok === false && [r.error.code, r.error.line], ["line-edit-refused", { page: "a:0", line: 0, reason: "verify" }]);
});

test("지문이 다른 편집은 그 줄을 가리켜 거절한다", async () => {
  const t = await setup();
  const e = await t.edit(0, 1, "AC");
  const r = await t.build(putLineEdit(t.state, "a:0", { ...e, print: "ffffffffffffffff" }));
  assert.deepEqual(r.ok === false && [r.error.code, r.error.line], ["line-edit-refused", { page: "a:0", line: 1, reason: "print-mismatch" }]);
});

test("지운 쪽의 편집은 쓰지 않는다", async () => {
  const t = await setup();
  const state = deletePages(putLineEdit(t.state, "a:1", await t.edit(1, 0, "BWB")), ["a:1"]);
  const out = built(await t.build(state));
  assert.equal(out.notices.includes("line-edits"), false);
  assert.equal(await contentOf(out.bytes, 0), `${P0}\n`);
});

test("미리보기(한 쪽)의 내용은 저장의 그 쪽 내용과 같고 줄 정보를 싣는다", async () => {
  const t = await setup();
  const state = putLineEdit(t.state, "a:0", await t.edit(0, 0, "AWWA"));
  const saved = await contentOf(built(await t.build(state)).bytes, 0);
  const p = await t.preview(state, "a:0");
  assert.equal(p.ok, true, JSON.stringify(p));
  const result = (p as unknown as { result: { bytes: ArrayBuffer; lines?: { lines: { text: string; verdict: unknown }[] } } }).result;
  assert.equal(await contentOf(result.bytes, 0), saved);
  assert.equal(result.lines!.lines[0]!.text, "AWWA");
  assert.deepEqual(result.lines!.lines[0]!.verdict, { tags: ["shifted"], erased: 0, overflow: false });
  const plain = await t.preview(state, "a:1");
  assert.equal((plain as unknown as { result: { lines?: unknown } }).result.lines, undefined);
});

test("미리보기도 갈래가 다르면 거절한다", async () => {
  const t = await setup();
  const real = await t.edit(0, 0, "AWA");
  const r = await t.preview(putLineEdit(t.state, "a:0", { ...real, verdict: { tags: [], erased: 0, overflow: false } }), "a:0");
  assert.equal(r.ok === false && r.error.code, "line-edit-refused");
});

test("함께 쓰는 내용 스트림: 고친 쪽만 바뀐다", async () => {
  // 두 쪽이 같은 내용 스트림을 가리키게 만든다
  const doc = await lineDoc([P1, "0 g"], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  doc.getPage(1).node.set(PDFName.of("Contents"), doc.getPage(0).node.get(PDFName.of("Contents"))!);
  const bytes = await doc.save({ useObjectStreams: false });
  const s = createSession({ loadCMap: nodeCMaps, now: () => new Date(0) });
  let id = 0;
  const ask = async (r: Record<string, unknown>) => (await s.handle({ id: ++id, ...r } as EngineRequest)).response;
  await ask({ type: "open", sourceId: "a", bytes: bytes.slice().buffer });
  const info = (await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] })) as { result: { lines: { print: string }[] } };
  const e = { line: 0, print: info.result.lines[0]!.print, text: "BWB" };
  const j = (await ask({ type: "line-judge", sourceId: "a", index: 0, edit: e, others: [] })) as { result: { verdict: LineEdit["verdict"] } };
  const state = putLineEdit(createDocState({ id: "a", name: "a.pdf", byteLength: bytes.length, pageCount: 2 }), "a:0", { ...e, verdict: j.result.verdict });
  const out = built(await ask({ type: "build", sourceId: "a", state, assets: EMPTY }));
  assert.match(await contentOf(out.bytes, 0), /BWB|\(B\)/);
  assert.equal(await contentOf(out.bytes, 1), `${P1}\n`);
});

test("저장 결과에 닿지 않는 옛 내용 스트림이 없다", async () => {
  const t = await setup();
  const out = built(await t.build(putLineEdit(t.state, "a:0", await t.edit(0, 0, "ACA"))));
  const raw = Buffer.from(new Uint8Array(out.bytes)).toString("latin1");
  assert.equal(raw.includes("(ABA) Tj"), false); // 시험 문서의 내용은 압축하지 않아 원문에서 찾을 수 있다
  assert.equal(raw.includes("(ACA) Tj"), true);
});

test("선반의 문서는 저장·미리보기 뒤에도 원본 그대로다(다시 판정해도 같은 답)", async () => {
  const t = await setup();
  const e = await t.edit(0, 0, "AWA");
  await t.build(putLineEdit(t.state, "a:0", e));
  await t.preview(putLineEdit(t.state, "a:0", e), "a:0");
  assert.deepEqual(await t.edit(0, 0, "AWA"), e);
});
```

**확인하고 쓴다:** `lineDoc` 이 만든 저장 바이트에서 내용 스트림이 압축되지 않는지(`ctx.stream` 은 필터 없이 쓴다 — 설치본에서 확인). 엔진의 `saveRewrite` 가 스트림을 압축하면 "닿지 않는 옛 내용" 시험은 원문 검색 대신 결과 PDF 의 모든 간접 객체를 훑어 풀린 스트림에서 찾는다(`doc.context.enumerateIndirectObjects()` — 이름을 설치본에서 확인). 한 쪽짜리 미리보기 상태는 `src/core/preview-state.ts` 의 `previewState`/`screenPreviewState` 로 만든다(위 시험의 `{ ...st, order: [page] }` 를 그것으로 바꾼다 — `buildPreview` 가 받는 모양을 읽고 맞춘다).

`page-preview.test.ts` 에 더한다: copy 길과 subset 길(같은 문서에 `/AcroForm` 을 넣어 subset 으로 보낸 것)이 같은 편집에 **같은 쪽 내용 바이트와 같은 `lines`** 를 낸다; copy 길에서 `"mismatch"` 가 나면 subset 길로 넘어간다(정규화가 내용을 고치는 문서 — 남는 `Q` 가 있는 쪽 `"BT /F1 10 Tf (ABA) Tj ET Q"` — 로 만들고, 결과의 줄 글이 편집대로인지 본다); 미리보기 뒤 정규화본 선반의 문서가 그대로다(같은 쪽의 편집 없는 미리보기가 원본 내용을 낸다).

`build-notices.test.ts` 에 더한다: 태그 문서(`report.tagged`)에 글 편집이 있으면 `"line-edits-untagged"`, 편집이 없으면 없다.

- [ ] **Step 2: 실패를 확인한다**

Run: `node --test src/engine/text-edit-write.test.ts`
Expected: FAIL — 첫 시험이 `out.identity === false` 는 통과하지만(과제 1 의 `isPristine`) 내용이 원본 그대로라 `(ACA)` 단언에서 실패, 안내·거절 시험도 실패.

- [ ] **Step 3: 구현한다**

`writeLineEdits`:

```ts
export async function writeLineEdits(ctx: PDFContext, leaf: PDFDict, target: LineTarget, lines: SourceLines) {
  const inputs = target.edits.map(({ line, print, text }) => ({ line, print, text }));
  const { view, result } = await computeLines(lines, target.index, inputs);
  if (view.model === null || result === null) throw refused(target, target.edits[0]!.line, "blocked");
  target.edits.forEach((edit, i) => {           // target.edits 는 줄 번호 차례(과제 1 의 불변식) = outcomes 의 차례
    const o = result.outcomes[i]!;
    if (!o.ok) throw refused(target, edit.line, o.reason);
    if (!sameVerdict(o.verdict, edit.verdict)) throw refused(target, edit.line, "verify");
  });
  const here = readPageContent(ctx, leaf);
  if (here === null || !sameBytes(here.bytes, view.model.content)) return { status: "mismatch" as const, info: null, dropped: [] };
  const dropped = writePageContent(ctx, leaf, here, result.patches);
  return { status: "written" as const, info: linePageInfo(view.model, inputs, result, { rotation: 0, annots: view.annots }), dropped };
}
```

`info` 의 회전은 부르는 쪽이 안다 — `writeLineEdits` 에 `rotation` 인자를 더해 `linePageInfo` 에 넘긴다(위 코드의 `rotation: 0` 자리). `sameBytes` 는 길이와 바이트를 견주는 여섯 줄짜리 로컬 함수. `refused(target, line, reason)` = `new EngineError("line-edit-refused", "글 편집을 저장할 수 없습니다", { line: { page: target.page, line, reason } })`.

`previewByCopy` 는 `lines: LineShelf | null` 과 원본 문서(`OpenedDocument`)를 더 받는다 — 인자가 여섯을 넘으므로 `opts` 객체로 묶는다(`{ pngs, lines, doc }`). 기존 호출(시험 포함)을 함께 고친다.

- [ ] **Step 4: 통과를 확인한다**

Run: `node --test src/engine/text-edit-write.test.ts src/engine/page-preview.test.ts src/engine/build-notices.test.ts src/engine/build.test.ts && npm test && npm run typecheck`
Expected: 모두 PASS, 타입 오류 0. `BuildNotice`·`BuildDetail` 을 `satisfies` 로 다 적은 곳(`src/app/download-text.ts`)이 타입 오류를 내면 **이 과제에서** 문구 자리만 채워 통과시킨다(문구 본문은 과제 11 이 `line-text.ts` 로 옮긴다): `"line-edits"` → `"글을 고친 곳이 있습니다"`, `"line-erased-traces"` → 스펙 6.4 의 문장 그대로 `"지운 글자는 쪽에서 사라지지만, 문서 정보나 글꼴 자료에는 흔적이 남을 수 있습니다."`, `"line-edits-untagged"` → `"화면 낭독기가 읽는 글(구조 정보)은 고쳐지지 않았습니다"`, 오류 코드 `"line-edit-refused"` → `"고치지 못했습니다"`.

- [ ] **Step 5: 검사 6 을 지워 본다(기록만)**

`sameVerdict` 견주기를 건너뛰게 하고 "편집 값의 갈래가 다시 계산한 것과 다르면 line-edit-refused" 가 실패하는지 본 뒤 되돌린다. 보고에 적는다.

- [ ] **Step 6: 커밋한다**

```bash
git add src/engine/text-edit-write.ts src/engine/text-edit-write.test.ts src/engine/build.ts src/engine/page-preview.ts src/engine/page-preview.test.ts src/engine/build-notices.ts src/engine/build-notices.test.ts src/engine/session.ts src/app/download-text.ts
# rewrite.ts·다른 시험을 함께 고쳤으면 이름으로 더한다
git commit -m "엔진: 글 편집을 저장·미리보기가 같은 모듈로 쓴다 — 쪽 다시 짜기 앞, 갈래 재계산(4단계 A 과제 10)"
```

**보고에 한 줄:** pdf-lib 저장이 닿지 않는 객체를 쓰는지 확인한 결과, `dropOrphanedResources` 를 썼는지. **마이그레이션:** 저장 데이터 없음.

---

## Task 11: 앱 상태와 흐름 — 줄 정보 창고, 판정 → 이력 한 칸

**Files:**
- Create: `src/app/line-reduce.ts`, `src/app/line-text.ts`, `src/app/line-info-store.ts`, `src/app/line-flow.ts`, 각 `.test.ts`
- Modify: `src/app/app-store.ts`, `src/app/app-reduce.ts`, `src/app/preview-flow.ts`, `src/app/download-text.ts`, `src/app/wire-app.ts`, `src/app/document-swap.ts`, `src/app/engine-payload.ts`(확인 뒤 필요하면)
- Test: `src/app/line-reduce.test.ts`, `src/app/line-info-store.test.ts`, `src/app/line-flow.test.ts`, `src/app/line-text.test.ts`, `src/app/preview-flow.test.ts`(사례 더하기)

**먼저 읽는다:** 스펙 4(적용 두 걸음)·5.3·5.6·6.5, `src/app/app-store.ts`(`AppState`·`initialEditView`·`AppAction`·`ObjectAction`), `src/app/app-reduce.ts`·`edit-reduce.ts`·`object-reduce.ts`(개체 commit 이 `mergeTail`·`lastObjectCommit`·`editLock`·`viewOnly` 를 다루는 방식 — 같은 문을 쓴다), `src/core/history.ts`(`commit`), `src/app/preview-flow.ts`(`engineMaker`·`rollbackOnFailure`), `src/app/download-text.ts`(문구 표와 `failureReason`), `src/app/wire-app.ts`(`wireObjects`·`onDocumentChange`), `src/app/document-swap.ts`, `src/app/test-support/open-doc.ts`·`object-fixtures.ts`.

**Interfaces**

Consumes: 과제 9 의 `EngineClient.lineInfo`·`lineGlyphs`·`lineJudge`, 과제 1(`putLineEdit`·`dropLineEdit`·`lineEditsOn`·`tagCounts`·`cleanLineText`), 과제 5 의 타입.

Produces:

```ts
// src/app/line-reduce.ts
export type LineAction =
  /** 판정을 받은 편집을 이력 한 칸으로. expected = 판정을 요청할 때의 지금 상태(그 사이 상태가 바뀌었으면 버린다) */
  | { readonly type: "line-commit"; readonly page: PageId; readonly edit: LineEdit; readonly expected: DocState }
  /** 그 줄의 편집을 없앤다([원래대로], 또는 새 글이 원본과 같아졌을 때) */
  | { readonly type: "line-revert"; readonly page: PageId; readonly line: number; readonly expected: DocState }
  /** 상태 알림(문구는 line-text.ts) */
  | { readonly type: "line-status"; readonly status: LineNotice | null };
export interface LineNotice { readonly text: string; readonly nonce: number }
export function reduceLine(state: AppState, action: LineAction): AppState;

// src/app/app-store.ts — AppState 에 더한다
readonly lineStatus: LineNotice | null;

// src/app/line-text.ts
export const LINE_TAG_TEXT: Readonly<Record<LineTag, string>>;            // erased·shifted 의 짧은 이름("지움"·"자리 달라짐")
export function verdictLines(v: LineVerdict): string[];                    // 스펙 3.2 의 문구 그대로(아래 표)
export const LINE_BLOCK_TEXT: Readonly<Record<LineBlock, string>>;
export const PAGE_BLOCK_TEXT: Readonly<Record<PageBlock, string>>;
export function refusalText(j: Extract<LineJudgement, { ok: false }>): string;
export const LINE_TEXT: { readonly toolLabel: "글 고치기"; readonly loading: "줄을 읽는 중"; readonly empty: "이 쪽에는 고칠 수 있는 글이 없습니다";
  readonly failed: "줄을 읽지 못했습니다"; readonly retry: "다시 시도"; readonly glyphSet: "문서의 글자를 확인하는 중"; readonly judging: "확인하는 중";
  readonly settling: "적용하는 중"; readonly previewNote: "입력 중 모습은 실제 글꼴과 다를 수 있습니다"; readonly notFound: "줄을 찾지 못했습니다";
  readonly failedApply: "고치지 못했습니다"; readonly revert: "원래대로"; readonly annotNote: "이 줄의 형광펜·링크 자리는 그대로입니다";
  readonly clipped: "한 줄에 1,000자까지 넣을 수 있습니다"; readonly writingBlocked: "줄을 고치는 중입니다";
  readonly keptNote: "글자 자리는 그대로입니다"; readonly reverted: "줄을 원래대로 돌렸습니다" };
/** 줄 층이 켜졌을 때의 상태 알림 */
export function layerOpened(count: number): string;   // `글 고치기: 줄 ${count}개. 위·아래 화살표로 줄을 고르고 Enter 로 고칩니다`
export function summaryLines(counts: { readonly total: number; readonly erased: number; readonly shifted: number }): string[];

// src/app/line-info-store.ts
export type LineInfoEntry =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly info: LinePageInfo }
  | { readonly status: "failed"; readonly reason: string };
export interface LineInfoStore {
  /** 열쇠 = 쪽 고유 번호 + 내용 판 + 더한 회전(그 판의 줄 정보) */
  get(page: PageId, version: string): LineInfoEntry | undefined;
  set(page: PageId, version: string, entry: LineInfoEntry): void;
  clear(): void;
  subscribe(listener: () => void): () => void;
}
export function createLineInfoStore(limit?: number): LineInfoStore;      // 기본 64 판(LRU)
export function lineVersion(state: DocState, page: PageId): string;      // `${rotation}#${lineEditsKey}` — 개체가 바뀌어도 줄 정보는 같다

// src/app/line-flow.ts
export interface GlyphSetProgress { readonly next: number; readonly total: number }
export interface LineFlowDeps {
  readonly store: AppStore;
  readonly engine: Pick<EngineClient, "lineInfo" | "lineGlyphs" | "lineJudge">;
  readonly infos: LineInfoStore;
}
export interface LineFlow {
  /** 그 쪽의 지금 판 줄 정보를 읽는다(이미 있으면 그대로). 실패는 창고에 failed 로 */
  load(page: PageId): Promise<LineInfoEntry>;
  retry(page: PageId): Promise<LineInfoEntry>;
  /** 그 쪽 원본의 찍힌 글자 집합을 끝까지 만든다. 진행을 알린다(단조 증가). 이미 다 만들었으면 곧바로 끝난다 */
  prepare(page: PageId, onProgress: (p: GlyphSetProgress) => void, signal?: AbortSignal): Promise<void>;
  /** 미리 판정(상태를 바꾸지 않는다) */
  judge(page: PageId, line: LineInfo, text: string, signal?: AbortSignal): Promise<LineJudgement>;
  /** 끝내기: 판정을 받아 통과하면 이력 한 칸(또는 원본과 같으면 편집 없앰). 돌려주는 값 = 판정 */
  finish(page: PageId, line: LineInfo, text: string, signal?: AbortSignal): Promise<LineJudgement>;
  revert(page: PageId, line: number): void;
  /** 미리보기 응답이 실어 온 줄 정보를 그 판에 넣는다 */
  accept(page: PageId, state: DocState, info: LinePageInfo): void;
  dispose(): void;
}
export function createLineFlow(deps: LineFlowDeps): LineFlow;
```

**문구 표**(`line-text.ts` — 스펙의 문장은 글자 그대로)

| 자리 | 문구 |
|---|---|
| 갈래 없음 | (문구 없음 — 그대로) |
| `erased` | `○자를 지웠습니다` → `${erased}자를 지웠습니다` |
| `shifted` | `글자 자리가 원래 조판과 조금 다를 수 있습니다` |
| `overflow` | `줄이 길어졌습니다 — 옆 내용과 겹치는지 확인하세요` |
| `LineBlock` `invisible` | `보이지 않는 글(스캔 문서의 글자 층)은 고칠 수 없습니다` |
| `no-unicode` | `이 줄의 글자를 읽을 정보가 문서에 없어 고칠 수 없습니다` |
| `form` | `여러 곳에서 함께 쓰는 내용 안의 글은 고칠 수 없습니다` |
| `vertical` | `세로쓰기 글은 고칠 수 없습니다` |
| `rotated` | `기울거나 돌아간 글은 고칠 수 없습니다` |
| `marked-alt` | `대체 글이 걸린 글은 고칠 수 없습니다` |
| `no-widths` | `이 줄의 글자 폭 정보가 문서에 없어 고칠 수 없습니다` |
| `untrusted` | `이 줄의 글자 자리를 확인하지 못해 고칠 수 없습니다` |
| `PageBlock` `no-text` | `이 쪽에는 고칠 수 있는 글이 없습니다` |
| `unreadable` | `이 쪽의 내용을 읽지 못해 글을 고칠 수 없습니다` |
| 거절 `print-mismatch` | `줄을 찾지 못했습니다` |
| `blocked` | 그 `block` 의 문구 |
| `too-long` | `한 줄에 1,000자까지 넣을 수 있습니다` |
| `glyph-missing` | `"${char}" 글자가 이 문서에 없어 넣을 수 없습니다` |
| `ligature` | `이어 붙은 글자(합자)가 든 줄은 고칠 수 없습니다` |
| `quote-op` | `이 줄은 줄바꿈과 함께 찍혀 있어 고칠 수 없습니다` |
| `mixed-state` | `서식이 다른 글자에 걸쳐 고칠 수 없습니다 — 한 서식 안에서 고쳐 보세요` |
| `bad-layout` | `글자 자리를 정하지 못해 고칠 수 없습니다` |
| `readback`·`verify`·`conflict` | `고치지 못했습니다` |

**확인하고 쓴다:** 스펙 3.3 이 까닭마다 문구를 적어 두었으면 **스펙의 문구가 이긴다** — 위 표의 `LineBlock` 줄은 스펙 3.3 을 다시 읽고 글자 그대로 맞춘다(계획 작성 때의 문구는 뜻만 옮긴 것이다). 스펙에 없는 까닭(`no-widths`·`untrusted`·거절 문구)만 이 표를 쓴다.

**규칙**

- **`line-commit`**: `doc === null`·`viewOnly`·`editLock`(개체 commit 이 막히는 조건과 같은 문 — `object-reduce.ts` 가 쓰는 판정 함수를 그대로 부른다) 이면 그대로. `action.expected !== doc.history.present` 면 그대로(그 사이 다른 조작이 있었다 — 흐름이 `line-status` 로 알린다). 통과하면 `commit(history, putLineEdit(present, page, edit))`, `mergeTail`·`lastObjectCommit` 은 `null`(글 편집은 합치지 않고, 미리보기 실패로 자동 롤백하지 않는다 — 6.5 는 입력 칸이 맡는다). `isLineEdit(edit)` 가 아니면 그대로.
- **`line-revert`**: 같은 문. `dropLineEdit` 이 같은 객체를 돌려주면(편집이 없었다) 그대로, 아니면 이력 한 칸.
- 실행 취소·다시 실행은 기존 그대로(상태 스냅샷이라 `lineEdits` 가 따라온다 — 스펙 4).
- **줄 정보의 판**: 줄 정보는 (쪽, 더한 회전, 그 쪽의 글 편집 목록)의 함수다 — 개체를 옮겨도 다시 읽지 않는다. `lineVersion` 이 그 열쇠다.
- **`load`**: 지금 상태의 그 쪽이 원본 쪽이 아니면(빈 쪽) `{ status: "ready", info: { lines: [], block: "no-text" } }`. 창고에 `ready`·`loading` 이 있으면 그것(같은 판의 요청은 한 번). 아니면 `loading` 을 넣고 `engine.lineInfo(page.source, page.sourceIndex, page.rotation, 그 쪽 편집의 { line, print, text })` → `ready`. 실패는 `failed`(문구 `LINE_TEXT.failed`). `cancelled`·`source-missing` 은 창고에서 지운다(다음에 다시 읽는다).
- **`prepare`**: 원본마다 "다 만들었다"를 기억한다(문서가 바뀌면 잊는다). `engine.lineGlyphs(source)` 를 `next === total` 까지 되풀이하며 `onProgress`. `signal` 이 끊기면 다음 요청을 보내지 않는다(엔진의 집합은 남는다 — 이어서 만든다). `next` 가 줄어든 응답(워커가 다시 떴다)은 `onProgress` 에 앞선 최댓값으로 알린다(진행률은 되돌아가지 않는다).
- **`judge`·`finish`**: `text` 는 `cleanLineText` 를 거친 것이어야 한다(호출자가 거른다 — 여기서 한 번 더 걸러 다르면 `{ ok: false, reason: "too-long" }`). `others` = 그 쪽의 다른 줄 편집. `finish` 는 요청 전에 `expected = present` 를 잡고, 응답이 `ok` 면: `unchanged` 이고 그 줄에 편집이 있었으면 `line-revert`, `unchanged` 이고 없었으면 아무것도 하지 않음, 그 밖에는 `line-commit`(편집 값 `{ line: line.line, print: line.print, text, verdict }`). 응답이 거절이면 상태를 바꾸지 않는다. 엔진 오류(던짐)는 `{ ok: false, reason: "verify" }` 로 바꾸지 **않고** 그대로 던진다 — 입력 칸이 "고치지 못했습니다 + 다시 시도"로 보인다(거절과 실패는 다른 상태다).
- **`accept`**(스펙 6.1 "미리보기 응답에 줄 정보"): `preview-flow.ts` 의 `engineMaker` 가 `out.lines` 가 있으면 `deps.onLines?.(page, state, out.lines)` 를 부른다(`PreviewFlowDeps` 에 선택 필드 `onLines` — `wire-app.ts` 가 `lineFlow.accept` 를 잇는다). 편집을 적용한 뒤 화면이 줄 정보를 다시 묻지 않게 된다.
- **미리보기 실패**: 글 편집 commit 은 `lastObjectCommit` 을 건드리지 않으므로 `rollbackOnFailure` 가 되돌리지 않는다. `line-edit-refused` 의 문구는 `download-text.ts` 의 표(`"고치지 못했습니다"`)가 내고, 오류의 `line`(쪽·줄·까닭)은 **확인하고 쓴다:** `client.ts` 가 오류 응답을 `EngineError` 로 바꾸는 자리(`engine-connection.ts`)를 읽고 `line` 을 `EngineError.line` 으로 옮긴다 — 내려받기 실패 창이 "○쪽의 줄"을 가리킬 수 있게 `failureReason` 에 `line` 이 있으면 `"${n}쪽의 고친 줄을 저장할 수 없습니다 — 그 줄을 원래대로 돌린 뒤 다시 시도하세요"` 를 더한다(쪽 차례 번호는 지금 상태의 `order` 에서).
- **`download-text.ts`**: 과제 10 이 임시로 넣은 문구를 `line-text.ts` 의 상수로 바꾼다. `"line-edits"` 의 줄은 `summaryLines(detail.lineEdits)` — `"글 ${total}곳을 고쳤습니다"`, 갈래가 있으면 `"그 가운데 지움 ${e}곳, 자리 달라짐 ${s}곳"`(0 인 갈래는 빼고 쓴다). 안내 창(`DownloadNoticesConfirm`)이 이 줄들을 그대로 보인다(스펙 5.3 "내려받기 요약").
- **문서가 바뀌면**: `document-swap.ts` 의 `clearForNewDocument` 가 `infos.clear()` 와 흐름의 "다 만든 원본" 기억을 비운다.
- **엔진 짐**: `payloadForState`·`payloadForPage`(`engine-payload.ts`)는 상태를 그대로 싣는다 — `lineEdits` 가 요청에 실려 가는지 읽어 확인한다(한 쪽 미리보기의 `previewState`·`screenPreviewState`(`src/core/preview-state.ts`)가 그 쪽의 `lineEdits` 만 남기는지도 — 과제 1 의 `lineEditsKept` 를 쓰게 고친다. 고쳤으면 이 과제의 파일 목록에 더하고 시험 하나: "한 쪽 상태는 그 쪽의 글 편집만 든다").

- [ ] **Step 1: 실패하는 시험을 쓴다**

`src/app/line-reduce.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { lineEditsOn, type LineEdit } from "../core/line-edits.ts";
import { reduce } from "./app-reduce.ts";
import { initialState, type AppState } from "./app-store.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";

const edit = (line: number, text: string): LineEdit => ({ line, print: "0123456789abcdef", text, verdict: { tags: [], erased: 0, overflow: false } });
const opened = (over: Partial<AppState> = {}): AppState => ({ ...initialState, doc: makeOpenDoc({ pageCount: 2 }), ...over });
const present = (s: AppState) => s.doc!.history.present;

test("line-commit 은 이력 한 칸이고 실행 취소로 돌아온다", () => {
  const s0 = opened();
  const page = present(s0).order[0]!;
  const s1 = reduce(s0, { type: "line-commit", page, edit: edit(3, "가나"), expected: present(s0) });
  assert.deepEqual(lineEditsOn(present(s1), page).map((e) => e.text), ["가나"]);
  assert.equal(s1.doc!.history.past.length, s0.doc!.history.past.length + 1);
  assert.equal(s1.lastObjectCommit, null);
  assert.equal(s1.mergeTail, null);
  const s2 = reduce(s1, { type: "undo" });
  assert.equal(present(s2), present(s0));
  assert.equal(present(reduce(s2, { type: "redo" })), present(s1));
});

test("그 사이 상태가 바뀌었으면 버린다", () => {
  const s0 = opened();
  const page = present(s0).order[0]!;
  const s1 = reduce(s0, { type: "line-commit", page, edit: edit(3, "가"), expected: present(s0) });
  const stale = reduce(s1, { type: "line-commit", page, edit: edit(4, "나"), expected: present(s0) });
  assert.equal(stale, s1);
});

test("보기 전용·잠긴 문서·꼴이 어긋난 편집은 받지 않는다", () => {
  const ro = opened({ doc: { ...makeOpenDoc({ pageCount: 1 }), viewOnly: true } as AppState["doc"] });
  const page = present(ro).order[0]!;
  assert.equal(reduce(ro, { type: "line-commit", page, edit: edit(0, "x"), expected: present(ro) }), ro);
  const s0 = opened();
  const bad = { ...edit(0, "x"), line: -1 };
  assert.equal(reduce(s0, { type: "line-commit", page: present(s0).order[0]!, edit: bad, expected: present(s0) }), s0);
});

test("line-revert 는 그 줄의 편집만 없애고, 없던 줄이면 그대로다", () => {
  const s0 = opened();
  const page = present(s0).order[0]!;
  const s1 = reduce(s0, { type: "line-commit", page, edit: edit(3, "가"), expected: present(s0) });
  const s2 = reduce(s1, { type: "line-revert", page, line: 3, expected: present(s1) });
  assert.deepEqual(present(s2).lineEdits, {});
  assert.equal(s2.doc!.history.past.length, s1.doc!.history.past.length + 1);
  assert.equal(reduce(s2, { type: "line-revert", page, line: 3, expected: present(s2) }), s2);
});

test("line-status 는 알림만 바꾼다", () => {
  const s0 = opened();
  const s1 = reduce(s0, { type: "line-status", status: { text: "줄을 찾지 못했습니다", nonce: 1 } });
  assert.equal(s1.lineStatus!.text, "줄을 찾지 못했습니다");
  assert.equal(present(s1), present(s0));
});
```

**확인하고 쓴다:** `initialState`·`reduce`·`makeOpenDoc` 의 실제 이름과 인자(위 시험은 `src/app/test-support/open-doc.ts` 와 `app-reduce.ts` 를 읽고 맞춘다 — 이름이 다르면 시험의 import 만 고친다, 단언은 그대로). 잠긴 문서(`editLock`) 사례는 `object-reduce.test.ts` 가 잠금을 만드는 방식을 본떠 하나 더한다.

`src/app/line-flow.test.ts`(가짜 엔진 — 호출을 기록하고 정해 둔 답을 준다):

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LineInfo, LineJudgement, LinePageInfo } from "../core/line-info.ts";
import { lineEditsOn } from "../core/line-edits.ts";
import { EngineError } from "../engine/errors.ts";
import { createLineFlow } from "./line-flow.ts";
import { createLineInfoStore, lineVersion } from "./line-info-store.ts";
import { openedStore } from "./test-support/object-fixtures.ts";

const line = (n: number, text: string): LineInfo => ({ line: n, print: `${n}`.padStart(16, "0"), text, box: [0, 0, 10, 10], order: n, block: null, size: 10, fontName: "F", verdict: null, overAnnots: false });
const INFO: LinePageInfo = { lines: [line(0, "가나"), line(1, "다라")], block: null };
const OK = (tags: ("erased" | "shifted")[] = [], unchanged = false): LineJudgement => ({ ok: true, verdict: { tags, erased: tags.includes("erased") ? 1 : 0, overflow: false }, unchanged });

function setup(over: Partial<{ info: () => Promise<LinePageInfo>; judge: () => Promise<LineJudgement>; glyphs: { next: number; total: number }[] }> = {}) {
  const store = openedStore({ pageCount: 2 });
  const calls: unknown[][] = [];
  const glyphs = [...(over.glyphs ?? [{ next: 1, total: 1 }])];
  const engine = {
    lineInfo: async (...a: unknown[]) => (calls.push(["info", ...a]), (over.info ?? (async () => INFO))()),
    lineGlyphs: async (...a: unknown[]) => (calls.push(["glyphs", ...a]), glyphs.length > 1 ? glyphs.shift()! : glyphs[0]!),
    lineJudge: async (...a: unknown[]) => (calls.push(["judge", ...a]), (over.judge ?? (async () => OK()))()),
  };
  const infos = createLineInfoStore();
  const flow = createLineFlow({ store, engine: engine as never, infos });
  const present = () => store.getState().doc!.history.present;
  return { store, calls, flow, infos, present, page: present().order[0]! };
}

test("load: 같은 판은 한 번만 읽고 창고에 둔다", async () => {
  const t = setup();
  const [a, b] = await Promise.all([t.flow.load(t.page), t.flow.load(t.page)]);
  assert.deepEqual(a, { status: "ready", info: INFO });
  assert.deepEqual(b, a);
  assert.equal(t.calls.filter((c) => c[0] === "info").length, 1);
  assert.deepEqual(t.infos.get(t.page, lineVersion(t.present(), t.page)), a);
});

test("load: 실패는 failed 로 남고 retry 가 다시 읽는다", async () => {
  let fail = true;
  const t = setup({ info: async () => { if (fail) throw new EngineError("internal", "x"); return INFO; } });
  assert.equal((await t.flow.load(t.page)).status, "failed");
  fail = false;
  assert.equal((await t.flow.load(t.page)).status, "failed"); // 창고의 failed 를 그대로(자동으로 되풀이하지 않는다)
  assert.equal((await t.flow.retry(t.page)).status, "ready");
});

test("prepare: 진행을 단조롭게 알리고, 다 만든 원본은 다시 묻지 않는다", async () => {
  const t = setup({ glyphs: [{ next: 16, total: 40 }, { next: 32, total: 40 }, { next: 8, total: 40 }, { next: 40, total: 40 }] });
  const seen: number[] = [];
  await t.flow.prepare(t.page, (p) => seen.push(p.next));
  assert.deepEqual(seen, [16, 32, 32, 40]);
  const before = t.calls.length;
  await t.flow.prepare(t.page, () => assert.fail("다시 알리지 않는다"));
  assert.equal(t.calls.length, before);
});

test("finish: 통과하면 이력 한 칸에 편집 값(줄·지문·글·갈래)을 넣는다", async () => {
  const t = setup({ judge: async () => OK(["shifted"]) });
  const j = await t.flow.finish(t.page, INFO.lines[1]!, "다라마");
  assert.equal(j.ok, true);
  assert.deepEqual(lineEditsOn(t.present(), t.page), [{ line: 1, print: INFO.lines[1]!.print, text: "다라마", verdict: { tags: ["shifted"], erased: 0, overflow: false } }]);
  const judge = t.calls.find((c) => c[0] === "judge")!;
  assert.deepEqual(judge.slice(3), [{ line: 1, print: INFO.lines[1]!.print, text: "다라마" }, []]);
});

test("finish: 거절이면 상태가 그대로다", async () => {
  const t = setup({ judge: async () => ({ ok: false, reason: "glyph-missing", char: "힣" }) });
  const before = t.present();
  assert.deepEqual(await t.flow.finish(t.page, INFO.lines[0]!, "가힣"), { ok: false, reason: "glyph-missing", char: "힣" });
  assert.equal(t.present(), before);
});

test("finish: 원본과 같아졌으면 있던 편집을 없앤다", async () => {
  let answer = OK(["shifted"]);
  const t = setup({ judge: async () => answer });
  await t.flow.finish(t.page, INFO.lines[0]!, "가나다");
  answer = OK([], true);
  await t.flow.finish(t.page, INFO.lines[0]!, "가나");
  assert.deepEqual(t.present().lineEdits, {});
});

test("finish: 다른 줄의 편집을 others 로 싣는다", async () => {
  const t = setup();
  await t.flow.finish(t.page, INFO.lines[0]!, "가가");
  await t.flow.finish(t.page, INFO.lines[1]!, "다다");
  const second = t.calls.filter((c) => c[0] === "judge")[1]!;
  assert.deepEqual(second[4], [{ line: 0, print: INFO.lines[0]!.print, text: "가가" }]);
});

test("finish: 엔진 오류는 던지고 상태가 그대로다", async () => {
  const t = setup({ judge: async () => { throw new EngineError("internal", "x"); } });
  const before = t.present();
  await assert.rejects(t.flow.finish(t.page, INFO.lines[0]!, "가"));
  assert.equal(t.present(), before);
});

test("finish: 판정을 기다리는 사이 상태가 바뀌면 넣지 않고 알린다", async () => {
  let release!: (j: LineJudgement) => void;
  const t = setup({ judge: () => new Promise((r) => { release = r; }) });
  const pending = t.flow.finish(t.page, INFO.lines[0]!, "가가");
  await Promise.resolve();
  t.store.dispatch({ type: "line-commit", page: t.page, edit: { line: 1, print: INFO.lines[1]!.print, text: "x", verdict: { tags: [], erased: 0, overflow: false } }, expected: t.present() });
  release(OK());
  await pending;
  assert.deepEqual(lineEditsOn(t.present(), t.page).map((e) => e.line), [1]);
  assert.notEqual(t.store.getState().lineStatus, null);
});

test("걸러지지 않은 글은 엔진에 보내지 않는다", async () => {
  const t = setup();
  assert.deepEqual(await t.flow.judge(t.page, INFO.lines[0]!, "가\n나"), { ok: false, reason: "too-long" });
  assert.equal(t.calls.filter((c) => c[0] === "judge").length, 0);
});

test("accept: 미리보기가 실어 온 줄 정보를 그 판에 넣는다", async () => {
  const t = setup();
  t.flow.accept(t.page, t.present(), INFO);
  assert.deepEqual(t.infos.get(t.page, lineVersion(t.present(), t.page)), { status: "ready", info: INFO });
  await t.flow.load(t.page);
  assert.equal(t.calls.filter((c) => c[0] === "info").length, 0);
});
```

`line-info-store.test.ts`: 상한을 넘으면 가장 오래 쓰지 않은 판이 나간다, `get` 이 쓴 차례를 새로 적는다, `subscribe` 가 `set`·`clear` 에 불린다, `lineVersion` 이 개체를 더해도 같고 글 편집·회전이 바뀌면 달라진다.

`line-text.test.ts`: `verdictLines({ tags: ["erased", "shifted"], erased: 3, overflow: true })` 가 `["3자를 지웠습니다", "글자 자리가 원래 조판과 조금 다를 수 있습니다", "줄이 길어졌습니다 — 옆 내용과 겹치는지 확인하세요"]`; 갈래 없는 판정은 `[]`; `LINE_BLOCK_TEXT`·`PAGE_BLOCK_TEXT` 가 `satisfies Record<…>` 로 모든 코드를 덮는다(타입 검사) + 빈 문구가 없다; `refusalText` 가 `blocked` 에 그 `block` 의 문구, `glyph-missing` 에 글자를 넣는다; `summaryLines({ total: 3, erased: 1, shifted: 0 })` 가 `["글 3곳을 고쳤습니다", "그 가운데 지움 1곳"]`, 갈래가 없으면 한 줄.

`preview-flow.test.ts` 에 더한다: 엔진 응답에 `lines` 가 있으면 `onLines(page, state, lines)` 가 한 번 불리고, 없으면 불리지 않는다; 글 편집 commit 뒤 미리보기가 실패해도 `object-rollback` 이 나가지 않는다.

- [ ] **Step 2: 실패를 확인한다**

Run: `node --test src/app/line-reduce.test.ts src/app/line-flow.test.ts src/app/line-info-store.test.ts src/app/line-text.test.ts`
Expected: FAIL — `Cannot find module`(흐름·창고·문구), `line-reduce.test.ts` 는 모르는 동작이라 상태가 그대로여서 첫 단언에서 실패.

- [ ] **Step 3: 구현한다**

`app-store.ts`: `AppAction` 합에 `LineAction`, `AppState` 에 `lineStatus`, `initialEditView` 에 `lineStatus: null`(문서를 닫거나 바꾸면 함께 비워지는 묶음 — `satisfies Pick` 의 키 목록에 더한다). `app-reduce.ts` 가 `line-` 로 시작하는 동작을 `reduceLine` 으로 넘긴다(다른 갈래와 같은 꼴). `wire-app.ts`: `wireObjects` 에서 `const lineInfos = createLineInfoStore(); const lines = createLineFlow({ store, engine, infos: lineInfos });` 를 만들고 `createPreviewFlow({ …, onLines: (page, state, info) => lines.accept(page, state, info) })`, `App` 에 `lines: LineFlow`·`lineInfos: LineInfoStore` 를 더한다. `wireObjects` 가 50줄을 넘으면 줄 부품을 `wireLines(store, engine)` 로 뺀다.

- [ ] **Step 4: 통과를 확인한다**

Run: `node --test "src/app/line-*.test.ts" src/app/preview-flow.test.ts src/app/app-reduce.test.ts && npm test && npm run typecheck`
Expected: 모두 PASS, 타입 오류 0.

- [ ] **Step 5: 커밋한다**

```bash
git add src/app/line-reduce.ts src/app/line-reduce.test.ts src/app/line-text.ts src/app/line-text.test.ts src/app/line-info-store.ts src/app/line-info-store.test.ts src/app/line-flow.ts src/app/line-flow.test.ts src/app/app-store.ts src/app/app-reduce.ts src/app/preview-flow.ts src/app/preview-flow.test.ts src/app/download-text.ts src/app/wire-app.ts src/app/document-swap.ts
# engine-payload.ts·core/preview-state.ts·engine-connection.ts 를 고쳤으면 이름으로 더한다
git commit -m "앱: 글 편집의 상태 전이·줄 정보 창고·판정 흐름·문구(4단계 A 과제 11)"
```

**로딩 상태:** 이 과제는 화면을 그리지 않는다. 창고의 `loading`·`failed`·`ready`(빈 결과는 `ready` + `block`/빈 목록)와 `prepare` 의 진행 수치가 과제 12·13 의 네 상태 재료다.

---

## Task 12: 줄 층과 들어가기 — [글 고치기], 두 번 누르기, 키보드

**Files:**
- Create: `src/ui/line-session.ts`, `src/ui/line-hit.ts`, `src/ui/line-layer-keys.ts`, `src/ui/LineEditButton.tsx`, `src/ui/LineLayer.tsx`, `src/ui/LineLayer.css`, `src/ui/useLineDoubleClick.ts`, `scripts/verify/line-fixture.mjs`, 순수 모듈의 `.test.ts`
- Modify: `src/app/shortcuts.ts`, `src/ui/Toolbar.tsx`, `src/ui/Editor.tsx`, `src/ui/PageView.tsx`, `src/ui/object-host.ts`
- Test: `src/ui/line-session.test.ts`, `src/ui/line-hit.test.ts`, `src/ui/line-layer-keys.test.ts`, `src/app/shortcuts.test.ts`(사례 더하기)

**먼저 읽는다:** 스펙 5.1·5.6, `src/app/shortcuts.ts`(`ShortcutDef`·`SHORTCUTS` 의 `bare` 줄 F3·`inTextEntry`), `src/ui/Toolbar.tsx`·`FindButton`(단추의 `aria-disabled`·`useRovingToolbar`·`toolbarButtonProps`), `src/ui/Editor.tsx`(단축키를 동작으로 잇는 자리, `ObjectHost` 를 만드는 자리), `src/ui/object-host.ts`, `src/ui/PageView.tsx`(`ObjectLayer` 를 놓는 자리와 넘기는 `geometry`·`scale`·`drawRotation`), `src/ui/ObjectLayer.tsx`(`layerMatrix` — PDF 좌표 → 층의 CSS 좌표), `src/ui/useTextDoubleClick.ts`(두 번 누르기에서 개체를 먼저 맞추는 방식 — `textAt`), `src/ui/useDelayGate.ts`, `src/ui/Spinner.tsx`, `src/ui/LiveStatus.tsx`, `src/ui/text-session.ts`(작은 창고의 꼴).

**Interfaces**

Consumes: 과제 11(`LineFlow`·`LineInfoStore`·`lineVersion`·`LINE_TEXT`·`LINE_BLOCK_TEXT`·`PAGE_BLOCK_TEXT`), 과제 5(`LineInfo`·`inReadingOrder`).

Produces:

```ts
// src/ui/line-session.ts — 화면 세션(문서 상태가 아니다): 줄 층이 켜진 쪽과 고치는 중인 줄 하나
export type LineDraftStatus = "editing" | "judging" | "settling" | "refused" | "failed";
export interface LineDraft {
  readonly page: PageId;
  /** 들어갈 때의 줄 정보(지문·원래 글·상자) */
  readonly line: LineInfo;
  readonly text: string;
  readonly status: LineDraftStatus;
  /** 가장 최근 미리 판정(없으면 null). stale = 글이 그 뒤로 바뀌었다(흐리게 보인다) */
  readonly judgement: LineJudgement | null;
  readonly stale: boolean;
  /** 찍힌 글자 집합을 만드는 중이면 진행(아니면 null) */
  readonly progress: { readonly next: number; readonly total: number } | null;
  /** settling: 기다리는 내용 판(그 판이 그려지면 닫는다) */
  readonly awaiting: string | null;
}
export interface LineSessionStore {
  /** 줄 층이 켜진 쪽(없으면 null) */
  layer(): PageId | null;
  /** 줄 층에서 포커스가 있는 줄 번호(없으면 null) */
  focused(): number | null;
  get(): LineDraft | null;
  openLayer(page: PageId, focus?: number): void;
  closeLayer(): void;
  focus(line: number): void;
  start(page: PageId, line: LineInfo): void;
  patch(next: Partial<Omit<LineDraft, "page" | "line">>): void;
  end(): void;
  subscribe(listener: () => void): () => void;
}
export function createLineSession(): LineSessionStore;

// src/ui/line-hit.ts
/** PDF 좌표의 점이 든 줄(상자에 0.5pt 여유). 겹치면 상자가 작은 것 */
export function lineAt(lines: readonly LineInfo[], x: number, y: number): LineInfo | null;

// src/ui/line-layer-keys.ts
export type LineKeyAction =
  | { readonly kind: "focus"; readonly line: number }
  | { readonly kind: "enter"; readonly line: number }
  | { readonly kind: "leave" }
  | null;
/** 줄 층의 키: ↑·↓ = 읽는 차례의 앞·뒤(끝에서 멈춘다), Home·End = 첫·끝 줄, Enter·F2 = 그 줄로 들어가기(고칠 수 있을 때만), Esc = 줄 층 나가기 */
export function lineLayerKey(key: string, lines: readonly LineInfo[], focused: number | null): LineKeyAction;

// src/ui/object-host.ts — ObjectHost 에 더한다
lines?: { readonly flow: LineFlow; readonly infos: LineInfoStore; readonly session: LineSessionStore };

// src/app/shortcuts.ts — ShortcutAction 에 "line-edit"
```

**규칙**

- **[글 고치기]**(D18): "문서 도구" 도구 모음의 [찾기] 앞. 이름 `LINE_TEXT.toolLabel`, 단축키 표의 힌트 `F2`. 문서가 없거나 보기 전용·잠긴 문서면 `aria-disabled="true"`(누르면 아무 일도 없다 — `disabled` 를 쓰지 않는다, Global Constraints 13). 줄 층이 켜져 있으면 `aria-pressed="true"`.
- **누르면**: 지금 보는 쪽(`PageIndicator` 가 쓰는 "현재 쪽" — `Editor.tsx` 에서 그 값을 읽는 방식 그대로)의 줄 정보를 `flow.load(page)` 로 읽는다. 읽는 동안 단추 **안**에 스피너(`useDelayGate` — 200ms 뒤 나타나 300ms 유지, 단추 너비는 그대로: 라벨을 `visibility: hidden` 으로 두고 스피너를 겹친다), 단추는 즉시 `aria-disabled`·`aria-busy="true"`. 다 읽으면 `session.openLayer(page)` 하고 포커스를 줄 층의 첫 **고칠 수 있는** 줄(읽는 차례)에 둔다. 다시 누르거나 줄 층에서 Esc 면 `closeLayer()` 하고 포커스를 단추로 되돌린다.
- **줄 층**(`LineLayer`): `PageView` 가 `ObjectLayer` 위에 놓는다(`host.lines` 가 있고 `session.layer() === page` 이거나 그 쪽에 고치는 줄·편집 표시가 있을 때만 그린다 — 평소에는 DOM 이 없다). 층의 크기·변환은 `ObjectLayer` 와 같은 식(`layerMatrix`)을 쓴다 — 그 함수를 `ObjectLayer.tsx` 에서 가져오고, 두 파일이 쓰게 되면 `src/ui/layer-matrix.ts` 로 뺀다(파일 분리 규칙).
  - 층은 `role="group"`·`aria-label="${n}쪽 글 줄"`, 줄마다 `<button type="button">`: 자리·크기 = 줄 상자, `aria-label` = 줄의 글(고칠 수 없으면 뒤에 `— ${LINE_BLOCK_TEXT[block]}`), 고칠 수 없으면 `aria-disabled="true"`. roving tabindex(포커스 줄만 `tabIndex=0`). DOM 차례 = 읽는 차례.
  - 포커스 표시는 줄 상자 둘레 2px 테두리(디자인 토큰의 포커스 색 — `ObjectLayer.css` 가 쓰는 변수), 마우스를 올리면 옅은 배경. 고칠 수 없는 줄은 점선 테두리 + `title` 로 까닭.
  - 줄을 누르거나 Enter·F2 → `session.start(page, line)`(과제 13 의 입력 칸이 뜬다). 고칠 수 없는 줄이면 들어가지 않고 `line-status` 로 까닭을 알린다(`LiveStatus` 가 읽는다).
  - **네 상태**: 로딩(층을 켜는 중 — 단추 안 스피너가 맡는다, 층 자리에는 아무것도 덮지 않는다) / 오류(`failed`: 쪽 위쪽 가운데에 `LINE_TEXT.failed` + [다시 시도] 단추 — `flow.retry`) / 빈 결과(`ready` 인데 줄이 없거나 `block`: `PAGE_BLOCK_TEXT[block]` 또는 `LINE_TEXT.empty` 를 같은 자리에, `role="status"`) / 정상.
  - 층에는 `data-object-layer-skip`(개체 층의 포인터 처리가 건너뛰는 표시 — `TextEditor.tsx` 가 쓰는 것과 같은 속성)을 단다.
- **두 번 누르기**(스펙 5.1): 선택 도구에서 쪽을 두 번 누르면 — ① 그 자리에 개체가 있으면 기존 동작(텍스트 개체 고치기 등)이 이긴다: `useTextDoubleClick` 이 `textAt` 으로 개체를 찾지 못했을 때만 줄을 본다(같은 `dblclick` 듣기 안에서 차례로 — 듣기를 따로 달아 둘 다 뜨지 않게, `useTextDoubleClick` 이 "못 찾았다"를 알려 주는 콜백 `onMiss(point)` 를 받게 고치고 `useLineDoubleClick` 이 그 콜백을 만든다). ② 누른 자리를 PDF 좌표로 바꿔(`ObjectLayer` 의 역변환) `flow.load(page)` → `lineAt`. 읽는 동안 누른 자리에 작은 스피너(200ms 지연·300ms 유지, `position: absolute` 로 그 자리에 — 쪽 내용은 그대로). ③ 줄이 있고 고칠 수 있으면 `session.start`, 고칠 수 없으면 까닭을 상태 알림으로, 줄이 없으면 아무 일도 없다. 보기 전용·잠긴 문서에서는 듣지 않는다.
- **단축키**: `SHORTCUTS` 에 `{ action: "line-edit", keys: ["F2"], codes: ["F2"], shift: false, hint: "F2", bare: true }`(F3 줄의 꼴을 그대로 — 필드 이름·필수 여부는 파일을 읽고 맞춘다). 글 입력 중(`inTextEntry`)에는 듣지 않는다 — 줄 층의 단추에서 F2 는 `lineLayerKey` 가 맡는다. `Editor.tsx` 의 동작 표에 `"line-edit"` → [글 고치기] 를 누른 것과 같은 함수.
- 쪽을 넘기거나(현재 쪽이 바뀜) 도구를 바꾸거나 문서를 닫으면 줄 층을 닫는다(`Editor.tsx` 의 효과 하나). 고치는 중(`session.get() !== null`)에는 닫지 않는다(과제 13 의 쓰는 중 문이 막는다).
- 접근성: 줄 층이 켜지면 `LiveStatus` 로 `"글 고치기: 줄 ${k}개. 위·아래 화살표로 줄을 고르고 Enter 로 고칩니다"`(문구는 과제 11 이 만든 `line-text.ts` 의 `layerOpened(k)`). `prefers-reduced-motion` 에서는 스피너 회전이 꺼진다(`Spinner` 가 이미 그렇게 하는지 CSS 를 읽어 확인).

- [ ] **Step 1: 실패하는 시험을 쓴다**

`src/ui/line-layer-keys.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LineBlock, LineInfo } from "../core/line-info.ts";
import { lineLayerKey } from "./line-layer-keys.ts";

const line = (n: number, order: number, block: LineBlock | null = null): LineInfo =>
  ({ line: n, print: "0".repeat(16), text: `줄${n}`, box: [0, 0, 1, 1], order, block, size: 10, fontName: "F", verdict: null, overAnnots: false });
// 줄 번호(찍힌 차례)와 읽는 차례가 다르다: 읽는 차례는 5 → 2 → 9(고칠 수 없음) → 0
const LINES = [line(0, 3), line(2, 1), line(5, 0), line(9, 2, "invisible")];

test("↑·↓ 는 읽는 차례를 따르고 끝에서 멈춘다(고칠 수 없는 줄에도 선다)", () => {
  assert.deepEqual(lineLayerKey("ArrowDown", LINES, 5), { kind: "focus", line: 2 });
  assert.deepEqual(lineLayerKey("ArrowDown", LINES, 2), { kind: "focus", line: 9 });
  assert.deepEqual(lineLayerKey("ArrowDown", LINES, 0), { kind: "focus", line: 0 });
  assert.deepEqual(lineLayerKey("ArrowUp", LINES, 5), { kind: "focus", line: 5 });
  assert.deepEqual(lineLayerKey("ArrowUp", LINES, 0), { kind: "focus", line: 9 });
});

test("Home·End 는 읽는 차례의 첫·끝 줄", () => {
  assert.deepEqual(lineLayerKey("Home", LINES, 2), { kind: "focus", line: 5 });
  assert.deepEqual(lineLayerKey("End", LINES, 2), { kind: "focus", line: 0 });
});

test("Enter·F2 는 고칠 수 있는 줄에서만 들어간다", () => {
  assert.deepEqual(lineLayerKey("Enter", LINES, 2), { kind: "enter", line: 2 });
  assert.deepEqual(lineLayerKey("F2", LINES, 2), { kind: "enter", line: 2 });
  assert.equal(lineLayerKey("Enter", LINES, 9), null);
});

test("Esc 는 줄 층을 나간다, 포커스가 없으면 화살표가 첫 줄로", () => {
  assert.deepEqual(lineLayerKey("Escape", LINES, 2), { kind: "leave" });
  assert.deepEqual(lineLayerKey("ArrowDown", LINES, null), { kind: "focus", line: 5 });
  assert.deepEqual(lineLayerKey("ArrowUp", LINES, null), { kind: "focus", line: 5 });
});

test("다른 키·줄이 없는 쪽은 아무것도 아니다(Esc 만 나간다)", () => {
  assert.equal(lineLayerKey("a", LINES, 2), null);
  assert.equal(lineLayerKey("ArrowDown", [], null), null);
  assert.deepEqual(lineLayerKey("Escape", [], null), { kind: "leave" });
});
```

`src/ui/line-hit.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LineInfo } from "../core/line-info.ts";
import { lineAt } from "./line-hit.ts";

const line = (n: number, box: [number, number, number, number]): LineInfo =>
  ({ line: n, print: "0".repeat(16), text: "x", box, order: n, block: null, size: 10, fontName: "F", verdict: null, overAnnots: false });

test("점이 든 줄을 찾고 0.5pt 여유를 둔다", () => {
  const lines = [line(0, [100, 700, 200, 711]), line(1, [100, 680, 200, 691])];
  assert.equal(lineAt(lines, 150, 705)!.line, 0);
  assert.equal(lineAt(lines, 150, 685)!.line, 1);
  assert.equal(lineAt(lines, 200.4, 705)!.line, 0);
  assert.equal(lineAt(lines, 200.6, 705), null);
  assert.equal(lineAt(lines, 150, 695.5), null);
});

test("겹치면 상자가 작은 줄", () => {
  const lines = [line(0, [0, 0, 500, 50]), line(1, [100, 10, 200, 21])];
  assert.equal(lineAt(lines, 150, 15)!.line, 1);
  assert.equal(lineAt(lines, 300, 15)!.line, 0);
});
```

`src/ui/line-session.test.ts`: `openLayer`/`closeLayer`/`focus` 가 알리고 값이 바뀐다; `start` 가 `{ text: line.text, status: "editing", judgement: null, stale: false, progress: null, awaiting: null }` 로 시작한다; `patch` 가 주어진 필드만 바꾼다; 같은 값으로 `patch` 하면 알리지 않는다; `end` 뒤 `get()` 이 `null`; `closeLayer` 는 고치는 중이어도 층만 닫는다(초안은 남는다); 구독 해제 뒤에는 불리지 않는다.

`src/app/shortcuts.test.ts` 에 더한다: F2 가 `"line-edit"` 로 풀린다; Shift+F2·Ctrl+F2 는 아니다; 글 입력 중에는 풀리지 않는다(그 파일이 `inTextEntry` 를 시험하는 방식 그대로).

- [ ] **Step 2: 실패를 확인한다**

Run: `node --test src/ui/line-layer-keys.test.ts src/ui/line-hit.test.ts src/ui/line-session.test.ts src/app/shortcuts.test.ts`
Expected: FAIL — `Cannot find module`, 단축키 시험은 F2 가 `null`.

- [ ] **Step 3: 구현한다**

순수 모듈 셋 → `LineEditButton` → `LineLayer` → `useLineDoubleClick` → `PageView`·`Editor`·`Toolbar` 배선 차례. `Editor.tsx` 가 `createLineSession()` 을 한 번 만들어(`useRef` 또는 기존 `text-session` 을 만드는 자리와 같은 방식) `host.lines = { flow: app.lines, infos: app.lineInfos, session }` 로 넣는다. 창고 읽기는 `useSyncExternalStore`(기존 창고들이 쓰는 훅 — `useTextSession` 류가 있으면 같은 꼴의 `useLineSession`·`useLineInfo(page)` 를 `LineLayer.tsx` 옆에 둔다. 두 파일 이상이 쓰면 `src/ui/useLineStores.ts` 로).

`scripts/verify/line-fixture.mjs`(브라우저 확인과 과제 15 가 함께 쓴다): pdf-lib 와 저장소의 글꼴(`public/fonts/` 의 것 — `src/engine/test-support/fonts.ts` 가 읽는 경로를 그대로)로 **글꼴을 내장한** 두 쪽짜리 PDF 를 `verification-out/stage4a/line-fixture.pdf` 에 쓴다: 1쪽 — "2024년 12월 21일"·"가격: 12,000원"·"Hello World"·영문과 한글이 섞인 줄, 링크 주석이 걸린 줄 하나, 흰 배경이 아닌 색 띠 위의 줄 하나, 90도 돌린 줄 하나(`rotated`), 보이지 않는 글(`Tr 3`) 한 줄. 2쪽 — 글자가 없는 쪽(그림만). 표준 14 폰트(Helvetica)로 찍은 줄도 하나 둔다(pdf-lib 가 `/Widths` 없이 쓰면 `no-widths` 로 보이는지 확인용). **확인하고 쓴다:** pdf-lib 의 `embedFont(bytes, { subset })`·`registerFontkit`·`drawText` 옵션 이름은 기존 코드(`src/engine/draw-text.ts`·`font-shelf.ts`)에서 확인한다. 이 파일은 커밋하지 않는 폴더에 쓴다.

- [ ] **Step 4: 통과를 확인한다**

Run: `node --test "src/ui/line-*.test.ts" src/app/shortcuts.test.ts && npm test && npm run typecheck`
Expected: 모두 PASS, 타입 오류 0.

- [ ] **Step 5: 브라우저에서 확인한다(Playwright MCP)**

`node scripts/verify/line-fixture.mjs` 로 확인용 PDF 를 만들고 `npm run dev -- --port 5183 --strictPort` 를 띄운 뒤 Playwright MCP 로(자기가 연 탭만 쓰고 닫는다):

1. `browser_navigate` → `http://localhost:5183/`, `browser_file_upload` 로 `verification-out/stage4a/line-fixture.pdf` 를 연다.
2. `browser_snapshot`: "문서 도구" 도구 모음에 [글 고치기] 가 [찾기] 앞에 있고 `aria-pressed="false"`.
3. `browser_press_key` `F2` → 스냅샷: 단추 `aria-pressed="true"`, `"1쪽 글 줄"` 그룹에 줄 단추들이 읽는 차례로 있고 포커스가 첫 고칠 수 있는 줄에 있다. `LiveStatus` 에 줄 수 문구.
4. `ArrowDown`·`ArrowUp`·`End`·`Home` 을 눌러 포커스 줄이 화면의 위→아래 차례로 움직이는지 본다(`browser_evaluate` 로 `document.activeElement.getAttribute("aria-label")`).
5. 돌린 줄·보이지 않는 줄에 서면 `aria-disabled="true"` 와 까닭이 이름에 붙어 있고, Enter 를 눌러도 들어가지 않으며 상태 알림에 까닭이 뜬다.
6. `Escape` → 줄 층이 사라지고 포커스가 [글 고치기] 로 돌아온다.
7. 2쪽으로 넘겨 `F2` → `"이 쪽에는 고칠 수 있는 글이 없습니다"` 가 `role="status"` 로 보인다.
8. 1쪽에서 선택 도구로 줄 위를 두 번 누른다(`browser_click` 의 `doubleClick`) → 과제 13 전에는 초안만 생긴다: `browser_evaluate` 로 확인할 길이 없으면 줄 층 없이도 그 줄에 포커스 테두리가 뜨는지(초안이 있는 줄은 테두리를 그린다) 스크린샷으로 본다. 텍스트 개체를 하나 넣고 그 위를 두 번 누르면 **개체 고치기**가 뜬다(줄이 아니라).
9. 느린 줄 정보: `browser_run_code_unsafe` 로 워커 응답을 늦출 수 없으면 큰 표본 없이 지연을 보기 어렵다 — 대신 `LineEditButton` 의 스피너 갈래를 시험 훅 없이 확인하는 방법으로, 개발자 도구의 CPU 감속을 쓰지 않고 **두 번 빠르게** F2 를 눌러 단추가 즉시 `aria-disabled`·`aria-busy` 가 되는지 스냅샷으로 본다. 스피너의 지연·유지는 `useDelayGate` 의 기존 시험이 지킨다.
10. `browser_console_messages`: 오류 0.

본 것과 스크린샷 파일 이름(`verification-out/stage4a/ui/` 아래 — 커밋하지 않는다)을 보고에 적는다. 어긋난 것은 이 과제에서 고친다.

- [ ] **Step 6: 커밋한다**

```bash
git add src/ui/line-session.ts src/ui/line-session.test.ts src/ui/line-hit.ts src/ui/line-hit.test.ts src/ui/line-layer-keys.ts src/ui/line-layer-keys.test.ts src/ui/LineEditButton.tsx src/ui/LineLayer.tsx src/ui/LineLayer.css src/ui/useLineDoubleClick.ts src/ui/useTextDoubleClick.ts src/ui/Toolbar.tsx src/ui/Editor.tsx src/ui/PageView.tsx src/ui/object-host.ts src/app/shortcuts.ts src/app/shortcuts.test.ts scripts/verify/line-fixture.mjs
# layer-matrix.ts·useLineStores.ts 를 뺐으면 이름으로 더한다
git commit -m "화면: 글 고치기 단추·줄 층·두 번 누르기·키보드(4단계 A 과제 12)"
```

**로딩 상태(보고에 한 줄):** 줄 정보 처음 읽기([글 고치기]) → 단추 안 스피너(컨트롤, 행위 확인) / 두 번 누름 → 누른 자리 스피너(채울 자리 없음) / 줄 층 → 오류([다시 시도])·빈 결과 문구·정상.

---

## Task 13: 입력 칸 — 가리개, 조합, 미리 판정, 끝내기

**Files:**
- Create: `src/ui/LineEditor.tsx`, `src/ui/LineEditor.css`, `src/ui/LineVerdictNote.tsx`, `src/ui/line-cover.ts`, `src/ui/line-font-pick.ts`, `src/ui/line-editor-keys.ts`, `src/ui/useLineJudge.ts`, 순수 모듈의 `.test.ts`
- Modify: `src/ui/LineLayer.tsx`, `src/ui/PageView.tsx`, `src/ui/writing-gate.ts`, `src/ui/note-gate.ts`, `src/ui/useWritingGate.ts`, `src/core/limits.ts`(`LINE_JUDGE_DELAY_MS = 300`)
- Test: `src/ui/line-cover.test.ts`, `src/ui/line-font-pick.test.ts`, `src/ui/line-editor-keys.test.ts`, `src/ui/writing-gate.test.ts`·`note-gate.test.ts`(사례 더하기)

**먼저 읽는다:** 스펙 5.2·5.6·6.5, `src/ui/TextEditor.tsx` 전체(조합 처리 `composing` ref·`isComposing`·`keyCode 229`, `useDelayGate(waiting)`, `aria-busy`, 읽기 전용 기다림), `src/ui/useTextEditorEvents.ts`(`useOutsideFinish`·`useFocusAtEnd`), `src/ui/writing-gate.ts`·`note-gate.ts`·`useWritingGate.ts` 전체(`GateSession`·`SKIP`·`writingSession(text, notes)`·`writingEditStatus`), `src/ui/PageView.tsx` 의 `drawnContent`·`usePreviewWait`, `src/app/font-store.ts`(`state(key).status`), `src/ui/ProgressBar.tsx`(props `label`·`value`·`max`·`detail`).

**Interfaces**

Consumes: 과제 12(`LineSessionStore`·`LineDraft`), 과제 11(`LineFlow.prepare`·`judge`·`finish`·`verdictLines`·`refusalText`·`LINE_TEXT`), 과제 1(`cleanLineText`·`contentKey`).

Produces:

```ts
// src/ui/line-editor-keys.ts
export type EditorKeyAction = "finish" | "cancel" | "swallow" | null;
/**
 * 입력 칸의 키(스펙 5.2 조합 규칙): 조합 중(composing, 또는 isComposing, 또는 keyCode 229)의 Enter·Esc 는 조합에 넘긴다(null),
 * 조합이 아닐 때 Enter = 끝내기, Esc = 취소. 읽기 전용(기다리는 중)에는 Esc 만 듣고 나머지 글자 키는 삼킨다
 */
export function lineEditorKey(e: { readonly key: string; readonly isComposing: boolean; readonly keyCode: number; readonly shiftKey: boolean }, composing: boolean, readOnly: boolean): EditorKeyAction;

// src/ui/line-cover.ts
export type Rgba = readonly [number, number, number, number];
/** 띠 화소(RGBA 가 이어진 배열)에서 가리개 색을 정한다(D19) */
export function coverColor(ring: Uint8ClampedArray): string;

// src/ui/line-font-pick.ts
export interface FontPick { readonly family: string; readonly weight: 400 | 700 }
/** 줄의 폰트 이름으로 입력 모습의 글꼴을 고른다(D21). ready = 이미 받아 둔 글꼴 열쇠들 */
export function pickLineFont(fontName: string, ready: readonly FontKey[]): FontPick;

// src/ui/useLineJudge.ts
/** 글이 바뀐 뒤 LINE_JUDGE_DELAY_MS 동안 더 바뀌지 않으면 미리 판정을 요청한다. 첫 판정 앞에 찍힌 글자 집합을 만든다(진행을 초안에 적는다) */
export function useLineJudge(flow: LineFlow, session: LineSessionStore): void;

// src/ui/note-gate.ts — writingSession 의 셋째 인자
export function writingSession(text: TextSessionStore, notes: NoteSessionStore, lines?: LineSessionStore): GateSession;
```

**규칙**

- **자리와 모습**: 입력 칸은 줄 층 안, 그 줄의 **지금 상자**에 놓인다. ① 가리개: 줄 상자를 덮는 `div`(색 = `coverColor`) — 원래 글이 입력 글과 겹쳐 보이지 않게. ② 그 위에 `<input type="text">`(한 줄 — `textarea` 가 아니다): 왼쪽 끝 = 줄 상자의 왼쪽, 기준선이 줄의 기준선에 오게 `line-height`·`padding` 을 0 으로 두고 높이 = 상자 높이, 글자 크기 = `line.size × scale` CSS px, 글꼴 = `pickLineFont`, 글자색 = 본문색 토큰, 배경 투명, 너비 = `max(상자 너비, 글 너비 + 2em)`(쪽 오른쪽 끝을 넘지 않게 — 넘으면 안에서 가로로 흐른다). 테두리는 포커스 색 1px(상자 밖으로 — 글 자리를 밀지 않게 `outline`). ③ 칸 아래 한 줄: `LINE_TEXT.previewNote`(작은 글씨, 늘 보인다 — 스펙 5.2) 와 판정 자리(`LineVerdictNote`). 칸 아래에 자리가 없으면(쪽 아래 끝) 위에 둔다.
  - 쪽이 돌려져 있으면(더한 회전·쪽 회전) 층의 변환이 상자를 돌려 놓는다 — 입력 칸도 같은 변환 안에 있어 함께 돈다. 90·270 에서 조합 창 자리가 어긋나는지는 브라우저 확인에서 보고 기록만 한다.
- **가리개 색**(D19): `PageView` 가 그린 캔버스에서 줄 상자 둘레 2 CSS px 띠의 화소를 읽는다(`getImageData` — 상자 바깥쪽 네 변의 띠를 이어 붙인 배열). **확인하고 쓴다:** 쪽 캔버스에 닿는 길(`PageView` 의 캔버스 ref — 미리보기 캔버스와 원본 캔버스 가운데 지금 보이는 것)을 읽고, 캔버스를 얻지 못하면 `rgba(255, 255, 255, 0.85)`. 띠가 캔버스 밖이면 안쪽으로 자른다.
- **입력 걸러내기**: `onChange`·붙여넣기 모두 `cleanLineText` 를 거친다. 잘렸으면(`clipped`) 칸 아래에 `LINE_TEXT.clipped`(`role="status"`). 조합 중에는 거르지 않는다(조합이 끝난 `compositionend` 에서 한 번).
- **조합 규칙**(스펙 5.2): `compositionstart` → `composing = true`, `compositionend` → `false` 로 두고 그 값과 이벤트의 `isComposing`·`keyCode === 229` 를 `lineEditorKey` 에 넘긴다(`TextEditor.tsx` 와 같은 세 겹). 조합 중 Enter 는 조합을 확정만 하고 끝내지 않는다. 조합 중 Esc 는 조합만 취소하고 칸은 남는다. 조합 중에는 미리 판정을 보내지 않는다(조합이 끝난 글로만).
- **미리 판정**(`useLineJudge`): 글이 바뀌면 `patch({ stale: true })`, `LINE_JUDGE_DELAY_MS`(300) 뒤 —
  1. 처음이면 `flow.prepare(page, (p) => patch({ progress: p }), signal)`. 끝나면 `patch({ progress: null })`.
  2. `patch({ status: "judging" })` → `flow.judge(page, line, text, signal)` → `patch({ status: "editing", judgement, stale: false })`.
  글이 또 바뀌면 앞 요청을 끊고(`AbortController`) 다시 센다. 글이 원래 글과 같으면 판정을 보내지 않고 `judgement: null`. 판정 요청이 던지면(엔진 오류) `patch({ status: "failed" })` — 판정 자리에 `LINE_TEXT.failedApply` 와 [다시 시도].
- **판정 자리**(`LineVerdictNote` — 같은 자리에 하나만, 스펙 5.6):
  | 초안 상태 | 표시 |
  |---|---|
  | `progress !== null` | `ProgressBar`(`label = LINE_TEXT.glyphSet`, `value = next`, `max = total`, `detail = "${next}/${total}쪽"`) — 지연 없이 즉시, 다 차면 즉시 사라진다 |
  | `judging`(진행 없음) | 스피너(`useDelayGate` 200ms·300ms) + `LINE_TEXT.judging`(시각적으로 숨긴 글), 앞 판정이 있으면 `opacity: 0.5` 로 그대로 둔다 |
  | 판정 통과 | `verdictLines(verdict)` 의 줄들(없으면 아무것도 — "그대로"), `stale` 이면 흐리게 |
  | 판정 거절 | `refusalText(j)`(오류 색 + 아이콘 — 색만으로 가르지 않는다), Enter 로 끝낼 수 없다 |
  | `failed` | `LINE_TEXT.failedApply` + [다시 시도] |
  | `settling` | (칸 옆 스피너가 맡는다 — 이 자리는 마지막 판정을 흐리게) |
  영역은 `role="status"`·`aria-live="polite"`, 로딩 중 `aria-busy="true"`. 높이를 미리 잡아(한 줄) 판정이 바뀌어도 칸이 흔들리지 않게 한다(두 줄 넘는 판정은 아래로 늘어난다).
- **끝내기**(Enter, 또는 칸 밖을 누름 — `useOutsideFinish` 의 꼴): 조합 중이 아니고 읽기 전용이 아닐 때.
  1. 글이 원래 글과 같으면 그냥 닫는다(`session.end()`).
  2. `patch({ status: "settling" })` → 칸은 **읽기 전용**(`readOnly` — `disabled` 가 아니다, 포커스를 지킨다), 즉시. 칸 옆에 스피너(200ms 지연·300ms 유지).
  3. `await flow.finish(page, line, text)`:
     - 통과: `patch({ awaiting: contentKey(지금 상태, page) })`. `PageView` 가 그 쪽의 `drawnContent === awaiting` 이 되면(새 미리보기가 그려졌다) `session.end()`. 미리보기가 실패하면(그 쪽의 미리보기 상태가 `failed`) `patch({ status: "failed", awaiting: null })` — 판정 자리에 `LINE_TEXT.failedApply` + [다시 시도](= 미리보기 다시 요청), 그리고 [원래대로](그 줄의 편집을 없앤다 — `flow.revert`). 스펙 6.5: 실패한 편집이 화면에 조용히 남지 않는다.
     - `unchanged` 로 편집이 없어졌거나 그대로면 곧바로 `end()`.
     - 거절: `patch({ status: "refused", judgement })` → 칸이 다시 쓸 수 있게 되고 까닭이 보인다. 글을 고치면 `editing` 으로.
     - 던짐: `patch({ status: "failed" })`.
  4. 닫힌 뒤 포커스: 줄 층이 켜져 있으면 그 줄의 단추로, 아니면 쪽(`[data-doc-pane]`)으로 — 포커스를 잃지 않는다.
- **취소**(Esc, 조합 중 아님): 글을 버리고 닫는다. `settling` 중의 Esc 는 듣지 않는다(이미 이력에 들어갔을 수 있다 — 실행 취소로 되돌린다).
- **쓰는 중 문**(스펙 5.2): `writingSession` 이 줄 초안이 있으면 `{ status: { kind } }` 를 낸다 — `editing`·`judging` → `"editing"`, `settling` → `"waiting"`, `refused`·`failed` → `"failed"`. `SKIP` 선택자에 `.line-editor` 를 더한다(칸 안의 누름은 문이 먹지 않는다). 그래서 고치는 동안 다른 곳을 누르면 먼저 끝내기를 타고(텍스트 개체와 같은 동작), 기다리는 동안 키가 다른 곳으로 새지 않으며, 거절·실패 상태에서는 누름만 먹는다. 막힌 까닭 문구(`writingEditStatus` 가 내는 것)에 줄의 경우 `LINE_TEXT.writingBlocked`. **확인하고 쓴다:** `writing-gate.ts` 가 세션의 `kind` 로 가르는 세 갈래의 실제 이름과 `useWritingGate` 가 세션을 받는 자리(`Editor.tsx`)를 읽고 맞춘다.
- **단축키**: 칸에 포커스가 있는 동안 문서 단축키(실행 취소·찾기·F2 등)는 기존 "글 입력 중" 규칙을 따른다(`inTextEntry`) — `input` 이라 이미 글 입력으로 잡히는지 `shortcuts.ts` 의 판정 함수를 읽어 확인한다. Ctrl/⌘+Z 는 칸 안의 글 되돌리기(브라우저 기본)다.
- **한 번에 하나**: 초안이 있는 동안 다른 줄을 두 번 눌러도 새로 열지 않는다(문이 먼저 끝내기를 태운다).

- [ ] **Step 1: 실패하는 시험을 쓴다**

`src/ui/line-editor-keys.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { lineEditorKey } from "./line-editor-keys.ts";

const k = (key: string, over: Partial<{ isComposing: boolean; keyCode: number; shiftKey: boolean }> = {}) => ({ key, isComposing: false, keyCode: 0, shiftKey: false, ...over });

test("조합이 아닐 때 Enter 는 끝내기, Esc 는 취소", () => {
  assert.equal(lineEditorKey(k("Enter"), false, false), "finish");
  assert.equal(lineEditorKey(k("Enter", { shiftKey: true }), false, false), "finish"); // 한 줄 칸 — 줄바꿈이 없다
  assert.equal(lineEditorKey(k("Escape"), false, false), "cancel");
});

test("조합 중의 Enter·Esc 는 조합에 넘긴다(세 신호 가운데 하나라도)", () => {
  for (const key of ["Enter", "Escape"]) {
    assert.equal(lineEditorKey(k(key), true, false), null);
    assert.equal(lineEditorKey(k(key, { isComposing: true }), false, false), null);
    assert.equal(lineEditorKey(k(key, { keyCode: 229 }), false, false), null);
  }
});

test("읽기 전용(기다리는 중)에는 Enter·Esc·글자 키를 삼킨다", () => {
  assert.equal(lineEditorKey(k("Enter"), false, true), "swallow");
  assert.equal(lineEditorKey(k("Escape"), false, true), "swallow");
  assert.equal(lineEditorKey(k("a"), false, true), "swallow");
  assert.equal(lineEditorKey(k("Tab"), false, true), null); // 포커스 이동은 막지 않는다
});

test("그 밖의 키는 칸에 맡긴다", () => {
  assert.equal(lineEditorKey(k("a"), false, false), null);
  assert.equal(lineEditorKey(k("ArrowLeft"), false, false), null);
});
```

`src/ui/line-cover.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { coverColor } from "./line-cover.ts";

const px = (...colors: [number, number, number][]) => new Uint8ClampedArray(colors.flatMap(([r, g, b]) => [r, g, b, 255]));
const fill = (n: number, c: [number, number, number]) => Array.from({ length: n }, () => c);

test("고른 둘레는 그 색(채널별 중앙값)", () => {
  assert.equal(coverColor(px(...fill(40, [250, 240, 200]))), "rgb(250, 240, 200)");
  assert.equal(coverColor(px(...fill(30, [250, 240, 200]), ...fill(3, [0, 0, 0]))), "rgb(250, 240, 200)"); // 글자 획 몇 화소는 중앙값·백분위가 견딘다
});

test("고르지 않은 둘레는 반투명 흰", () => {
  assert.equal(coverColor(px(...fill(20, [255, 255, 255]), ...fill(20, [40, 40, 40]))), "rgba(255, 255, 255, 0.85)");
  assert.equal(coverColor(px(...fill(20, [200, 200, 200]), ...fill(20, [200, 200, 230]))), "rgba(255, 255, 255, 0.85)"); // 한 채널만 30 차
});

test("문턱: 백분위 차 24 는 고름, 25 는 고르지 않음", () => {
  assert.match(coverColor(px(...fill(20, [100, 100, 100]), ...fill(20, [124, 100, 100]))), /^rgb\(/);
  assert.equal(coverColor(px(...fill(20, [100, 100, 100]), ...fill(20, [125, 100, 100]))), "rgba(255, 255, 255, 0.85)");
});

test("화소가 없으면 반투명 흰", () => {
  assert.equal(coverColor(new Uint8ClampedArray(0)), "rgba(255, 255, 255, 0.85)");
});
```

`src/ui/line-font-pick.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { pickLineFont } from "./line-font-pick.ts";

test("명조 계열 이름은 명조, 그 밖은 고딕", () => {
  for (const name of ["HYSMyeongJo-Medium", "Batang", "TimesNewRomanPSMT", "NotoSerifKR-Regular", "함초롬바탕"]) assert.match(pickLineFont(name, ["serif-400", "sans-400"]).family, /serif-400|명조/i, name);
  for (const name of ["NanumGothic", "MalgunGothic", "Helvetica", ""]) assert.doesNotMatch(pickLineFont(name, ["serif-400", "sans-400"]).family, /serif/i, name);
});

test("굵은 이름은 굵게", () => {
  assert.equal(pickLineFont("NanumGothicBold", ["sans-400", "sans-700"]).weight, 700);
  assert.equal(pickLineFont("NanumGothic", ["sans-400", "sans-700"]).weight, 400);
});

test("받아 둔 글꼴이 없으면 시스템 글꼴이고, 새로 받으라고 하지 않는다", () => {
  assert.equal(pickLineFont("Batang", []).family, "system-ui");
  // 명조를 받아 두지 않았으면 받아 둔 다른 것
  assert.doesNotMatch(pickLineFont("Batang", ["sans-400"]).family, /system-ui/);
});
```

**확인하고 쓴다:** 글꼴 열쇠의 실제 값(`FONT_KEYS` — `src/core/objects.ts`)과 화면이 그 글꼴을 CSS 에서 부르는 이름(`MP {이름표}` — `TextEditor.tsx`·`font-store.ts` 가 `font-family` 를 만드는 함수)을 읽고, 위 시험의 `"serif-400"`·`"sans-400"`·`"sans-700"` 과 정규식을 실제 열쇠·이름에 맞춘다(단언의 뜻은 그대로).

`writing-gate.test.ts`·`note-gate.test.ts` 에 더한다: 줄 초안이 `editing` 이면 문의 세션이 `{ status: { kind: "editing" } }`, `settling` 이면 `"waiting"`, `refused`·`failed` 면 `"failed"`, 초안이 없으면 텍스트·메모 세션의 기존 답 그대로; 텍스트 세션과 줄 초안이 함께 있을 수는 없지만 있으면 텍스트가 이긴다(기존 차례를 지킨다); `.line-editor` 안의 누름은 문이 건너뛴다(그 파일이 `SKIP` 을 시험하는 방식 그대로).

- [ ] **Step 2: 실패를 확인한다**

Run: `node --test src/ui/line-editor-keys.test.ts src/ui/line-cover.test.ts src/ui/line-font-pick.test.ts src/ui/writing-gate.test.ts src/ui/note-gate.test.ts`
Expected: FAIL — 새 모듈은 `Cannot find module`, 문 시험은 줄 초안을 모른다.

- [ ] **Step 3: 구현한다**

`coverColor`:

```ts
const FALLBACK = "rgba(255, 255, 255, 0.85)";
const SPREAD_LIMIT = 24;

/** 정렬된 값에서 p(0~1) 백분위(가장 가까운 순위) */
const at = (sorted: readonly number[], p: number): number => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;

export function coverColor(ring: Uint8ClampedArray): string {
  const n = Math.floor(ring.length / 4);
  if (n === 0) return FALLBACK;
  const mid: number[] = [];
  for (let c = 0; c < 3; c++) {
    const values = Array.from({ length: n }, (_, i) => ring[i * 4 + c]!).sort((a, b) => a - b);
    if (at(values, 0.9) - at(values, 0.1) > SPREAD_LIMIT) return FALLBACK;
    mid.push(at(values, 0.5));
  }
  return `rgb(${mid[0]}, ${mid[1]}, ${mid[2]})`;
}
```

위 시험의 "글자 획 몇 화소"(33개 가운데 3개 = 9%) 사례가 10 백분위 규칙으로 통과하는지 구현 뒤 그대로 돌려 본다 — 어긋나면 **시험이 기준**이다(백분위 셈의 반올림을 고친다).

`LineEditor.tsx` 는 50줄을 넘지 않게 나눈다: 자리·모습(`LineEditor`), 판정 자리(`LineVerdictNote`), 미리 판정 훅(`useLineJudge`), 끝내기·취소·닫힘 기다리기(`useLineFinish` — 같은 파일의 로컬 훅이 50줄을 넘으면 `src/ui/useLineFinish.ts`). `PageView` 는 `drawnContent` 와 그 쪽 미리보기의 실패 여부를 `LineLayer` 에 넘기고, `LineLayer` 가 초안이 그 쪽의 것이면 `LineEditor` 를 그린다(줄 층이 꺼져 있어도 — 두 번 누르기로 들어온 경우).

- [ ] **Step 4: 통과를 확인한다**

Run: `node --test "src/ui/line-*.test.ts" src/ui/writing-gate.test.ts src/ui/note-gate.test.ts && npm test && npm run typecheck`
Expected: 모두 PASS, 타입 오류 0.

- [ ] **Step 5: 브라우저에서 확인한다(Playwright MCP)**

과제 12 와 같은 준비(`line-fixture.pdf`, 포트 5183). 차례대로 보고 어긋나면 고친다:

1. **들어가기**: "2024년 12월 21일" 줄을 두 번 누른다 → `input` 이 그 줄 자리에 뜨고 값이 줄의 글이며 포커스가 있다(`browser_evaluate`: `document.activeElement.tagName === "INPUT"`). 스크린샷: 원래 글이 가리개로 가려지고 입력 글이 같은 자리·비슷한 크기로 보인다. 칸 아래 `"입력 중 모습은 실제 글꼴과 다를 수 있습니다"`.
2. **첫 판정의 진행률**: `4` 를 `5` 로 고친다 → 300ms 뒤 판정 자리에 진행률 바(`role="progressbar"`, 두 쪽 문서라 곧 끝난다 — `aria-valuenow` 가 줄지 않고 100 뒤 사라지는지 `browser_evaluate` 로 100ms 마다 값을 모아 본다). 그 뒤 판정: 폭이 같은 숫자면 문구 없음("그대로").
3. **갈래 문구**: 글자를 지운다 → `"1자를 지웠습니다"` 와(가운데면) `"글자 자리가 원래 조판과 조금 다를 수 있습니다"`. 글을 길게 늘려 옆 줄과 겹치게 → `"줄이 길어졌습니다 — 옆 내용과 겹치는지 확인하세요"`.
4. **거절**: 문서에 없는 글자(예: `힣`, 또는 영문 줄에 한글)를 친다 → `"…글자가 이 문서에 없어 넣을 수 없습니다"`. Enter 를 눌러도 닫히지 않는다.
5. **한글 조합**: `browser_run_code_unsafe` 로 `compositionstart` → `keydown`(`key: "Enter"`, `isComposing: true`, `keyCode: 229`) → `compositionend` 를 칸에 보낸다 → 칸이 닫히지 않는다. 같은 식으로 조합 중 `Escape` → 닫히지 않는다. 조합이 끝난 뒤 Enter → 끝내기를 탄다. (합성 이벤트로 보는 것이다 — 진짜 입력기는 사람 확인 항목에 넣는다: 과제 16 의 문서.)
6. **끝내기**: 폭이 같은 숫자로 고치고 Enter → 칸이 읽기 전용(`readOnly`)이 되고, 새 미리보기가 그려지면 사라진다. 스크린샷: 고친 글자가 원래 글꼴로 보이고 다른 글자 자리가 그대로다. 포커스가 쪽(또는 줄 단추)에 있다.
7. **실행 취소·다시 실행**: Ctrl/⌘+Z → 원래 글로, 다시 실행 → 고친 글로.
8. **취소**: 줄에 들어가 글을 고치고 Esc → 닫히고 문서가 그대로다(실행 취소 단추가 눌리지 않는 상태 그대로).
9. **쓰는 중 문**: 줄을 고치는 중에 다른 줄·도구 모음 단추를 누른다 → 먼저 끝내기를 타고(또는 거절 상태면 누름이 먹히고) 누른 단추의 동작은 일어나지 않는다. `settling` 동안 글자 키가 문서 단축키로 새지 않는다.
10. **칸 밖 누름**: 글을 고치고 쪽의 빈 곳을 누른다 → 끝내기.
11. **링크 줄·색 띠 줄**: 색 띠 위의 줄은 가리개가 띠 색이다(스크린샷). 그림 위 등 고르지 않은 배경은 반투명 흰.
12. **1,000자**: 긴 글을 붙여넣는다(`browser_evaluate` 로 값 설정 + `input` 이벤트) → 1,000자에서 잘리고 문구가 뜬다. 줄바꿈이 든 글은 공백으로 바뀐다.
13. **돌린 쪽**: 쪽을 90도 돌리고 같은 줄에 들어간다 → 칸이 줄과 함께 돌아 놓인다(스크린샷, 어긋나면 기록).
14. **줄 층에서**: F2 → ↓ → Enter 로 들어가고, 끝낸 뒤 포커스가 그 줄 단추로 돌아온다.
15. `browser_console_messages`: 오류 0. `npm run build && npm run preview -- --port 5184 --strictPort` 로 빌드본에서 1·6 을 한 번 더 본다(워커의 CMap 주소·CSP 가 빌드본에서 맞는지 — 한글 CMap 폰트 문서가 없으면 과제 15 의 표본 검증이 맡는다고 적는다).

D19 의 문턱(24)과 가리개 모습을 여기서 보고 값을 바꿨으면 `line-cover.ts` 한 곳과 시험을 함께 고치고 보고에 적는다.

- [ ] **Step 6: 커밋한다**

```bash
git add src/ui/LineEditor.tsx src/ui/LineEditor.css src/ui/LineVerdictNote.tsx src/ui/useLineJudge.ts src/ui/line-cover.ts src/ui/line-cover.test.ts src/ui/line-font-pick.ts src/ui/line-font-pick.test.ts src/ui/line-editor-keys.ts src/ui/line-editor-keys.test.ts src/ui/LineLayer.tsx src/ui/PageView.tsx src/ui/writing-gate.ts src/ui/writing-gate.test.ts src/ui/note-gate.ts src/ui/note-gate.test.ts src/ui/useWritingGate.ts src/core/limits.ts
# useLineFinish.ts 를 뺐으면 이름으로 더한다
git commit -m "화면: 줄 입력 칸 — 가리개·조합 규칙·미리 판정·끝내기와 쓰는 중 문(4단계 A 과제 13)"
```

**로딩 상태(보고에 한 줄):** 찍힌 글자 집합 처음 만들기 → 판정 자리 진행률 바(쪽 n/N, 실제 수치) / 미리 판정 → 판정 자리 스피너(앞 판정 흐리게 유지) / 끝낸 뒤 → 칸 읽기 전용 + 칸 옆 스피너 / 실패 → 문구 + [다시 시도]·[원래대로].

---

## Task 14: 편집 표시 — 표시선, [원래대로], 속성 패널 요약

**Files:**
- Create: `src/ui/LineMarkTip.tsx`, `src/ui/LineEditsSummary.tsx`, `src/ui/line-marks-pref.ts`, `src/ui/line-marks-pref.test.ts`, `src/ui/line-marks.ts`, `src/ui/line-marks.test.ts`
- Modify: `src/ui/LineLayer.tsx`, `src/ui/LineLayer.css`, `src/ui/PropertiesPanel.tsx`, `src/app/line-text.ts`
- Test: `src/ui/line-marks.test.ts`, `src/ui/line-marks-pref.test.ts`, `src/app/line-text.test.ts`(사례 더하기)

**먼저 읽는다:** 스펙 5.3, `src/ui/PropertiesPanel.tsx`·`props-sections.tsx`(`PropsSection` 의 꼴과 개체가 없을 때 보이는 것), `src/ui/LineLayer.tsx`(과제 12·13), `src/ui/NotePopover` 류의 작은 떠 있는 상자(포커스 가두기·Esc·자리 잡기 — 같은 꼴로), `src/core/line-edits.ts` 의 `tagCounts`.

**Interfaces**

Consumes: 과제 11(`LineFlow.revert`·`verdictLines`·`summaryLines`·`LINE_TEXT`), 과제 12(`LineSessionStore`), 과제 5(`LineInfo.verdict`·`overAnnots`).

Produces:

```ts
// src/ui/line-marks.ts
export type MarkStyle = "dotted" | "dashed";
export interface LineMark { readonly line: number; readonly box: readonly [number, number, number, number]; readonly styles: readonly MarkStyle[]; readonly label: string }
/** 줄 정보에서 표시할 줄(갈래가 있는 편집만 — "그대로"는 표시가 없다). 지움 = 점선, 자리 달라짐 = 파선(D20) */
export function lineMarks(lines: readonly LineInfo[]): LineMark[];
/** 그 쪽에 편집이 있는 줄 모두(갈래 없는 것 포함 — [원래대로] 의 대상) */
export function editedLines(lines: readonly LineInfo[]): LineInfo[];

// src/ui/line-marks-pref.ts
export interface LineMarksPref { get(): boolean; set(on: boolean): void; subscribe(listener: () => void): () => void }
/** 편집 표시 보기(기본 켬 — 세션 메모리, 문서를 바꿔도 남는다) */
export const lineMarksPref: LineMarksPref;
```

**규칙**

- **표시선**(스펙 5.3): 그 쪽의 지금 판 줄 정보(`infos.get(page, lineVersion)` — 편집을 적용한 미리보기 응답이 실어 온 것, 없으면 `flow.load(page)`)에서 `lineMarks`. 줄 상자의 **아래 변**에 2px 선: 지움 = 점선, 자리 달라짐 = 파선, 둘 다면 두 줄(위 파선·아래 점선, 2px 간격). 색은 강조색 토큰 하나 — 갈래는 **모양**으로 가른다. 표시는 화면에만 있다(저장 파일에 없다). `lineMarksPref` 가 꺼져 있으면 그리지 않는다. 줄 전부를 지운 편집은 원본 상자 자리에 점선.
- 표시선은 줄 층이 꺼져 있어도 보인다. 편집이 있는 쪽은 `LineLayer` 가 늘 그려진다(과제 12 의 조건) — 표시선만 있는 층은 포인터를 가로채지 않는다(`pointer-events: none`, 표시선의 누름 영역만 `auto`).
- **갈래 문구와 [원래대로]**(`LineMarkTip`): 편집이 있는 줄마다 줄 상자 크기의 투명한 `<button>`(이름 = `"고친 줄: ${글}. ${verdictLines 를 이은 것}"`, 갈래가 없으면 `"고친 줄: ${글}"`). 누르거나 포커스에서 Enter → 줄 아래에 작은 상자: `verdictLines(verdict)` 의 줄들(없으면 `LINE_TEXT.keptNote`), `overAnnots` 면 `LINE_TEXT.annotNote`(`"이 줄의 형광펜·링크 자리는 그대로입니다"`), 그리고 [원래대로]·[고치기](= 그 줄로 들어가기) 단추. Esc·바깥 누름으로 닫히고 포커스가 그 줄 단추로 돌아온다. [원래대로] → `flow.revert(page, line)`(이력 한 칸 — 실행 취소로 되살릴 수 있다), 상태 알림 `"줄을 원래대로 돌렸습니다"`(`LINE_TEXT.reverted`).
  - 줄 층이 켜져 있을 때는 줄 단추가 이미 있으므로 같은 줄에 단추를 둘 겹치지 않는다: 줄 단추에서 Enter 는 들어가기, 고친 줄이면 단추 옆 작은 [i] 단추(이름 `"이 줄의 편집 정보"`)가 상자를 연다.
- **속성 패널**(스펙 5.3 "글 편집 요약"): 개체를 고르지 않았고 문서에 글 편집이 있으면 `PropsSection` 하나 `"글 편집"`: `summaryLines({ total: 편집 수, ...tagCounts(state) })` 의 줄들, `"편집 표시 보기"` 체크박스(`lineMarksPref`), 그리고 쪽별 목록(쪽 번호 + 곳 수 — 누르면 그 쪽으로 간다; 쪽이 20개를 넘으면 앞 20개와 `"외 ${n}쪽"`). 글 편집이 없으면 이 절을 그리지 않는다(빈 절을 두지 않는다). 수는 문서 상태에서 바로 센다(기다림이 없다 — 로딩 상태가 필요 없는 자리: 동기적으로 값이 있다).
- **내려받기 요약**: 과제 11 이 `download-text.ts` 에 넣은 줄들이 안내 창에 보인다 — 이 과제는 브라우저에서 확인만 한다.
- 접근성: 표시선 자체는 `aria-hidden="true"`(뜻은 단추 이름이 전한다). 상자는 `role="dialog"`·`aria-label="줄 편집 정보"`, 열리면 첫 단추에 포커스. `prefers-reduced-motion` 과 무관(움직임 없음).

- [ ] **Step 1: 실패하는 시험을 쓴다** — `src/ui/line-marks.test.ts`

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LineTag } from "../core/line-edits.ts";
import type { LineInfo } from "../core/line-info.ts";
import { editedLines, lineMarks } from "./line-marks.ts";

const line = (n: number, tags: readonly LineTag[] | null, erased = 0, overflow = false): LineInfo => ({
  line: n, print: "0".repeat(16), text: `줄${n}`, box: [10, 10 * n, 100, 10 * n + 11], order: n, block: null, size: 10, fontName: "F",
  verdict: tags === null ? null : { tags, erased, overflow }, overAnnots: false,
});

test("갈래가 있는 편집만 표시선이 있다", () => {
  const marks = lineMarks([line(0, null), line(1, []), line(2, ["erased"], 2), line(3, ["shifted"]), line(4, ["erased", "shifted"], 1, true)]);
  assert.deepEqual(marks.map((m) => [m.line, m.styles]), [[2, ["dotted"]], [3, ["dashed"]], [4, ["dashed", "dotted"]]]);
});

test("표시의 이름은 갈래 문구를 잇는다", () => {
  const [m] = lineMarks([line(4, ["erased", "shifted"], 1, true)]);
  assert.equal(m!.label, "1자를 지웠습니다. 글자 자리가 원래 조판과 조금 다를 수 있습니다. 줄이 길어졌습니다 — 옆 내용과 겹치는지 확인하세요");
});

test("편집이 있는 줄은 갈래가 없어도 [원래대로] 의 대상이다", () => {
  assert.deepEqual(editedLines([line(0, null), line(1, []), line(2, ["erased"], 2)]).map((l) => l.line), [1, 2]);
});
```

`line-marks-pref.test.ts`: 기본 `true`; `set(false)` 가 알리고 값이 바뀐다; 같은 값은 알리지 않는다; 구독 해제.

`line-text.test.ts` 에 더한다: `summaryLines({ total: 4, erased: 2, shifted: 3 })` = `["글 4곳을 고쳤습니다", "그 가운데 지움 2곳, 자리 달라짐 3곳"]`(편집 하나가 두 갈래면 두 수에 모두 든다 — 그래서 갈래 수의 합이 총 곳 수를 넘을 수 있다).

- [ ] **Step 2: 실패를 확인한다**

Run: `node --test src/ui/line-marks.test.ts src/ui/line-marks-pref.test.ts src/app/line-text.test.ts`
Expected: FAIL — `Cannot find module`, 새 문구 상수가 없다.

- [ ] **Step 3: 구현한다**

`lineMarks` 는 `verdict !== null && verdict.tags.length > 0` 인 줄만, `styles` 는 `shifted` → `"dashed"` 를 먼저, `erased` → `"dotted"`(위 파선·아래 점선의 차례). `label` 은 `verdictLines(verdict).join(". ")`. `LineLayer.css` 에 `.line-mark--dotted { border-bottom: 2px dotted var(…) }`·`.line-mark--dashed { border-bottom: 2px dashed var(…) }`(변수 이름은 기존 CSS 의 강조색 토큰을 읽고 쓴다).

- [ ] **Step 4: 통과를 확인한다**

Run: `node --test "src/ui/line-*.test.ts" "src/app/line-*.test.ts" && npm test && npm run typecheck`
Expected: 모두 PASS, 타입 오류 0.

- [ ] **Step 5: 브라우저에서 확인한다(Playwright MCP)**

1. 줄 하나를 폭이 같은 글자로 고친다 → 표시선이 **없다**. 속성 패널(개체를 고르지 않은 상태)에 "글 편집" 절: `"글 1곳을 고쳤습니다"`.
2. 다른 줄의 끝을 지운다 → 점선. 가운데를 지운 줄 → 파선 + 점선 두 줄. 스크린샷으로 두 모양이 색 없이도 갈리는지 본다(`browser_emulate_media` 로 `forced-colors` 또는 흑백 스크린샷).
3. 고친 줄을 누른다 → 상자에 갈래 문구와 [원래대로]·[고치기]. 링크가 걸린 줄을 고쳤으면 `"이 줄의 형광펜·링크 자리는 그대로입니다"`.
4. [원래대로] → 줄이 원래 글로 돌아오고 표시선이 사라지며 요약 수가 준다. 실행 취소 → 편집이 되살아난다.
5. `"편집 표시 보기"` 를 끈다 → 표시선이 사라지고 고친 글은 그대로다. 다시 켠다.
6. 키보드만으로: Tab 으로 고친 줄 단추 → Enter → 상자의 [원래대로] 에 포커스 → Esc → 포커스가 줄 단추로.
7. [내려받기] → 안내 창에 `"글 N곳을 고쳤습니다"`, 지운 것이 있으면 `"지운 글자는 쪽에서 사라지지만, 문서 정보나 글꼴 자료에는 흔적이 남을 수 있습니다."`. 내려받은 파일을 다시 열어 고친 글이 보이고 표시선이 없는지(새 문서라 편집이 없다) 본다.
8. 쪽을 돌리고·옮기고·다른 PDF 를 끼워 넣은 뒤에도 표시선이 고친 줄을 따라간다. 고친 쪽을 지우면 요약에서 빠진다.
9. `browser_console_messages`: 오류 0.

- [ ] **Step 6: 커밋한다**

```bash
git add src/ui/LineMarkTip.tsx src/ui/LineEditsSummary.tsx src/ui/line-marks.ts src/ui/line-marks.test.ts src/ui/line-marks-pref.ts src/ui/line-marks-pref.test.ts src/ui/LineLayer.tsx src/ui/LineLayer.css src/ui/PropertiesPanel.tsx src/app/line-text.ts src/app/line-text.test.ts
git commit -m "화면: 편집 표시선·원래대로·속성 패널의 글 편집 요약(4단계 A 과제 14)"
```

**로딩 상태(보고에 한 줄):** 표시선의 줄 정보는 미리보기 응답이 실어 온 것을 쓴다(기다림 없음). 캐시에 없어 다시 읽는 동안에는 표시선을 그리지 않고(자리를 차지하지 않는 덧그림 — 레이아웃이 밀리지 않는다) 실패하면 줄 층의 오류 문구가 맡는다. 속성 패널 요약은 동기 값이라 로딩 상태 없음.

---

## Task 15: 검증 스크립트와 성능

**Files:**
- Create: `scripts/verify-line-edits.mjs`, `scripts/verify/line-child.mjs`, `scripts/verify/line-picks.mjs`, `scripts/verify/line-pen.mjs`, `scripts/verify/line-checks.mjs`, `scripts/verify/line-report.mjs`, `scripts/verify/line-picks.test.mjs`, `scripts/verify/line-pen.test.mjs`, `scripts/verify/line-checks.test.mjs`, `scripts/verify/line-report.test.mjs`, `scripts/perf-stage4.mjs`
- Modify: `package.json`(`scripts` 에 두 줄만), `scripts/verify/object-session.mjs`(세션에 CMap 로더 넘기기 — 확인 뒤 필요하면), `scripts/verify/object-mutations.mjs` 또는 그 옆(글 편집이 든 상태를 2·3단계 검증에 태우는 자리 — 8.1-10)
- Test: 위 `.test.mjs` 넷

**먼저 읽는다:** 스펙 8 전체, 선행 측정 결과 문서(표본 고르기 규칙·펜 원점 읽기 방식), `scripts/verify-objects.mjs`(어미 — `runWatched`·자식 프로세스·한도), `scripts/verify/common.mjs`(`FIXTURES`·`MANUAL`·`OUT`·`listTargets`·`lastJsonLine`·`localDate`), `scripts/verify/object-child.mjs`·`object-session.mjs`(`engineSession(now)`)·`object-bundle.mjs`·`object-report.mjs`(보고서 꼴), `scripts/verify/leak-walk.mjs`(객체 도달성 걷기)·`leak-check.mjs`, `scripts/verify/compare-page.mjs`·`raster.mjs`·`poppler.mjs`(화소 견주기), `scripts/verify/pdfjs-info.mjs`, `scripts/perf-stage3.mjs`, `src/engine/test-support/pdfjs-view.ts`(`pdfjsDeepOps` — PDF.js 연산자 목록을 읽는 기존 방식), `docs/verification/stage3.md`(문서의 꼴). 실험의 펜 원점 읽기와 편집 고르기(`spike/` — 선행 측정 문서가 가리키는 파일)는 **읽고 견주기만** 한다. `spike/out/exp26/answer-key/` 는 열지 않는다.

**Interfaces**

Consumes: 엔진 세션(`createSession` — `scripts/verify/object-session.mjs` 가 여는 방식), `src/core/line-edits.ts`·`doc-state.ts`·`page-ops.ts`(상태 만들기), `scripts/verify/line-fixture.mjs`(과제 12).

Produces:

```js
// scripts/verify/line-pen.mjs — 편집 엔진과 따로 짠 읽기(스펙 8.1-1 "자기 비교 금지")
/** PDF.js 의 연산자 목록과 PDF.js 가 읽은 글리프 폭으로 그 쪽의 글자마다 펜 원점을 낸다(엔진의 CMap·폭·내용 해석을 쓰지 않는다) */
export async function penOrigins(pdfBytes, pageIndex) // → [{ k, text, x, y, fontName }]
/** 두 원점 목록을 차례대로 견준다. skip = 견주지 않을 색인(편집한 글자) */
export function compareOrigins(before, after, { map, tol }) // → { same: boolean, worst: number, firstDiff: number | null }

// scripts/verify/line-picks.mjs — 편집 고르기(결정적: 문서 이름을 씨앗으로 한 난수)
export function pickEdits(pageInfo, glyphFacts, seed) // → { keep: [...], twoSpans: [...], erase: [...], relayout: [...], retype: [...], dateAmount: [...], unprinted: [...] }

// scripts/verify/line-checks.mjs — 기준마다 함수 하나(입력은 바이트·읽기 결과, 출력은 { pass, detail })
export function checkKeepOrigins(...)     // 8.1-1 (원점) — penOrigins 로
export function checkOutsidePixels(...)   // 8.1-1 (화소) — PDF.js·poppler, 편집 상자 밖
export function checkRetypeBytes(...)     // 8.1-2
export function checkErased(...)          // 8.1-3 ⓐ
export function checkNoOrphanContent(...) // 8.1-3 ⓑ, 양성 대조 ⓒ
export function checkReadable(...)        // 8.1-4
export function checkScreenEqualsSave(...)// 8.1-5
export function checkOtherPages(...)      // 8.1-6
export function measureRelayout(...)      // 8.1-7 (기록)
export function measureGrouping(...)      // 8.1-12 (기록)

// package.json
"verify:lines": "node scripts/verify-line-edits.mjs",
"perf:stage4": "node scripts/perf-stage4.mjs"
```

**기준 ↔ 스크립트**(스펙 8.1 — 이 표의 줄마다 보고서에 한 절)

| 기준 | 무엇을 돌리나 | 통과 조건 / 기록 |
|---|---|---|
| 1 원점 유지의 자리 | 문서마다 줄을 골라(쪽당 3줄까지, 문서당 30줄까지) 줄의 글자 하나를 **그 문서에서 찍힌, 폭이 같은 다른 글자**로 바꾼 편집과, 한 줄의 떨어진 두 곳을 바꾼 편집. 내장되지 않은 폰트의 줄을 따로 센다. 편집은 엔진 세션으로 판정 → 저장 | 갈래가 빈 것이어야 하고, `penOrigins`(원본) 대 `penOrigins`(결과)에서 **모든** 글자의 원점 차 0pt(허용 1e-3 — PDF.js 의 부동소수 셈), 바뀐 글자의 원점도 같다. PDF.js·poppler 렌더에서 편집 줄 상자(1pt 여유) 밖 화소 차 0(3단계 `compare-page.mjs` 의 판정 그대로). 내장되지 않은 폰트의 줄이 통과하지 못하면 건수와 어긋남을 적고 **스펙을 고쳐야 한다고 보고**한다(스펙 8.1-1 끝 문장) |
| 2 같은 글자로 되쓰기 | 고른 줄마다 같은 글로 판정 → `unchanged`. 또 "글자를 바꿨다가 되돌린" 상태(편집 없음)로 저장 | 결과 쪽의 풀린 내용 바이트 = 원본(정규화본)의 그 쪽 바이트. `unchanged` 가 아닌 답이 하나라도 있으면 실패 |
| 3 지운 글 | 줄 끝·가운데·줄 전체 지우기를 문서당 10건까지. ⓐ 결과 쪽 내용(이어 붙인 것)에서 지운 코드 열의 횟수 = 원본 횟수 − 지운 횟수(코드 열 = 지운 글자들의 코드 바이트를 그 조각 표기와 무관하게 풀린 데이터로 센다) ⓑ 결과 파일의 모든 내용 스트림이 어느 쪽·폼에서 닿는다(`leak-walk.mjs` 의 걷기) ⓒ 양성 대조: 결과 파일에 옛 스트림을 간접 객체로 다시 넣은 파일을 ⓑ 가 잡는다 | ⓐⓑ 통과, ⓒ 가 잡음. 6.4 의 "남을 수 있는 것"(문서 정보·XMP·ToUnicode·글꼴 프로그램·책갈피·구조 정보의 글)에서 지운 글이 나오는 건수를 **기록만** |
| 4 읽히는 글(D24) | 1·3·7 의 편집 결과마다 PDF.js `getTextContent` 를 이은 글과 `pdftotext` | PDF.js 글에 새 줄 글이 나온다(공백을 뺀 비교 — `text-docs.ts` 의 `squash` 방식). `pdftotext` 는 원본에서 그 줄 글을 이어진 글로 내던 편집만 통과 조건, 나머지는 건수 기록. 앱의 찾기는 화면 코드라 과제 13·14 의 브라우저 확인에서 한 건(고친 글을 [찾기] 로 찾는다)을 보고 문서에 적는다 |
| 5 화면 = 저장 | 편집이 있는 쪽의 한 쪽 미리보기(copy 길, 그리고 subset 길을 타는 문서)와 저장 파일의 그 쪽을 PDF.js 로 그려 견준다. 세 길(줄 정보·미리보기·저장)의 줄 번호·지문 | 화소 차 0(3단계 검증 1 의 방식), 세 길의 (줄 번호, 지문) 목록이 같다. copy 길이 `mismatch` 로 subset 으로 넘어간 쪽 수를 기록 |
| 6 다른 쪽 불변 | 편집한 문서의 편집하지 않은 쪽마다 | 풀린 내용 바이트·그림 XObject 의 바이트가 원본(같은 저장 길의 편집 없는 결과)과 같다. 함께 쓰는 내용 스트림이 있는 표본·시험 문서를 한 건 이상 넣는다(`line-fixture.mjs` 에 두 쪽이 같은 스트림을 쓰는 변형을 더한다) |
| 7 다시 놓기 | ① 같은 글자 다시 치기: 줄의 글자 하나를 지웠다가 같은 글자를 넣은 것과 같은 편집을 **다시 놓기 길로 강제**해(스크립트가 `planLineEdit` 대신 `relayoutLine` 을 직접 부른다) 원점 어긋남을 잰다 ② 폭이 다른 글자로 바꾸기: 뒤 글자의 민 양 − 폭 차 ③ 줄 단위 편집 표본(숫자 열을 다른 숫자 열로, 날짜·금액, 낱말 바꾸기 — 폰트 경계를 넘는 것 포함) | ① 어긋남이 0.1·0.13·0.25·0.5pt 를 넘는 비율을 **기록** ② 0.1pt 안이어야 **통과** ③ 거절 비율을 **까닭별로 기록**(`LineRefusal` 마다, `blocked` 는 `LineBlock` 마다) |
| 8(A 부분) | (단위 시험 — 과제 6·7) | 과제 6 "대응표에는 있고 찍힌 적 없는 코드…", 과제 7 "찍힌 적 없는 글자는 glyph-missing" 의 이름을 문서에 적는다 |
| 9 안전 검사 | (단위 시험 — 과제 7·8·10 의 "지워 본다" 단계) | 「안전 검사 ↔ 과제·시험」 표를 문서에 옮기고 "지웠을 때 실패함" 칸을 구현자·검토자가 채운다 |
| 10 2·3단계와 함께 | 글 편집 + 쪽 편집(돌리기·옮기기·지우기·끼워 넣기) + 개체가 든 상태를 `verify:edits`·`verify:objects` 의 판정에 태운다: 기존 변형 목록(`object-mutations.mjs` 류)에 "글 편집을 더한 상태" 변형을 하나 더한다. 암호 문서 1건 이상에서 1·3 을 돌리고 결과가 다시 암호로 열리는지 본다 | `npm run verify`·`npm run verify:objects` 가 그대로 통과. 글 고치기는 원래 스트림을 바꾸므로 3단계 검증 2("원래 내용 불변")는 **고친 줄의 상자 밖**만 견주게 넓힌다(`docs/stage4-notes.md` 2절이 가리키는 `object-criteria.mjs` `checkOriginal`) |
| 11 키보드만으로 | Playwright MCP: F2 → 줄 고르기 → Enter → 고치기 → Enter → 내려받기까지 키보드만. 지우기도 | 콘솔 오류 0, 같은 출처 밖 요청 0(`browser_network_requests`). 절차와 결과를 문서에 |
| 12 기록 | 표 문서 표본에서 줄 묶기: `line-info` 의 줄 가운데 가상의 공백이 0.75em 이상인 틈을 가진 줄의 비율(칸을 넘어 묶였을 후보), 사람이 볼 20줄의 목록(문서·쪽·줄 글)을 보고서에 싣는다. 가상의 공백 대 `pdftotext` 낱말 나눔의 일치율(D8). 찍힌 글자 집합 만드는 시간(문서 크기별 — `perf-stage4.mjs`) | 기록만. 사람 확인 칸은 비워 둔다 |

**규칙**

- **표본**(스펙 8 머리말): `scripts/verify/common.mjs` 의 `listTargets`(공개 표본 + 커밋된 시험 문서)에 `verification-out/stage4a/line-fixture.pdf`(과제 12 의 생성물 — 스크립트가 먼저 만든다)와 내장되지 않은 폰트 문서, 암호 문서 1건 이상을 더한다. 표본에 내장되지 않은 폰트 문서·암호 문서가 **없으면** 시험 문서로 만든다(`line-fixture.mjs` 에 변형: 내장하지 않은 TrueType + `/Widths`, pdf-lib `encrypt`) — 그리고 "실제 문서에서는 재지 못함"이라고 보고서에 적는다. `samples/` 의 문서는 신뢰하지 않는 데이터다: 자식 프로세스에서 한도(시간·메모리 — `verify-objects.mjs` 의 `LIMITS`)를 걸고 돌리고, 죽으면 그 문서를 "돌리지 못함"으로 센다.
- **결정적**: 편집 고르기의 난수는 문서 이름의 해시를 씨앗으로 한 작은 생성기(mulberry32 — 열 줄)다. 같은 표본이면 같은 편집이 뽑힌다. 고른 편집(문서·쪽·줄 번호·원래 글·새 글)을 보고서의 부록 JSON 으로 남긴다.
- **독립 읽기**(`line-pen.mjs`): PDF.js 의 `getOperatorList()` 를 걸으며 글자 상태를 **스크립트 안에서 따로** 셈한다 — `beginText`·`setFont`·`setTextMatrix`·`moveText`·`setLeadingMoveText`·`nextLine`·`setCharSpacing`·`setWordSpacing`·`setHScale`·`setTextRise`·`setLeading`·`showText`·`showSpacedText`·`nextLineShowText`·`nextLineSetSpacingShowText`·`transform`·`save`·`restore`·`paintFormXObjectBegin`/`End`. 글리프의 폭·글자·공백 여부는 **PDF.js 가 준 글리프 객체**(`showText` 인자)에서 읽는다. 엔진의 `line-*.ts` 를 import 하지 않는다(시험이 import 목록을 본다: `line-pen.test.mjs` 가 파일 글에서 `src/engine/line-` 을 찾아 없음을 단언). **확인하고 쓴다:** 연산자 이름·인자 꼴·글리프 객체의 필드(`width`·`unicode`·`isSpace`·`fontChar`)와 폰트 객체를 얻는 길(`page.commonObjs.get(fontRefName)`)은 설치본 `node_modules/pdfjs-dist`(6.5.438)의 소스와 `pdfjs-view.ts` 에서 확인한다. `line-pen.test.mjs` 는 과제 3·4 의 시험 문서 가운데 PDF.js 가 그릴 수 있는 것(`line-fixture.mjs` 의 문서)으로 "TJ 조정값 −200 뒤 글자의 원점이 손으로 센 값"을 고정한다.
- **엔진 부르기**: 자식 프로세스가 `createSession({ loadCMap: node_modules/pdfjs-dist/cmaps 에서 읽는 로더, now })` 로 연다(`object-session.mjs` 가 세션을 만드는 자리에 `loadCMap` 을 더하거나, 줄 검증 전용 `lineSession` 을 `line-child.mjs` 에 둔다 — 로더는 `src/engine/test-support/line-docs.ts` 의 `nodeCMaps` 와 같은 일을 하지만 스크립트는 시험 보조를 import 하지 않고 여섯 줄을 다시 적는다). 편집은 `line-info` → `line-judge` → `build`/`preview` 요청으로만 한다(제품과 같은 길). 예외는 기준 7① 하나다 — 같은 글자 다시 치기는 제품 길에서는 "바뀐 것 없음"이 되므로, 재려면 엔진 모듈(`pageModel`·`relayoutLine`·`commitPlans`)을 직접 불러 다시 놓기를 강제한다(재서 기록하는 항목이고 통과 기준이 아니다).
- **보고서**: `verification-out/stage4a/report.json`·`report.md`(커밋하지 않는다). 기준마다 통과/실패/기록, 문서별 건수, 실패 목록(문서·쪽·줄·까닭). 과제 16 이 요약을 `docs/verification/stage4a.md` 에 옮긴다. 종료 코드: 통과 기준(1·2·3·4·5·6·7②·10 의 줄 검증 몫) 가운데 실패가 있으면 1.
- **실패를 다루는 법**: 기준이 실패하면 스크립트를 느슨하게 고치지 않는다. 엔진의 결함이면 그 과제의 모듈을 고치고 단위 시험을 더한다(어느 과제의 무엇을 고쳤는지 보고). 스펙이 정한 대로인데 표본이 통과하지 못하면(예: 내장되지 않은 폰트의 원점) 건수·어긋남과 함께 **사실대로 적고** 조정자에게 보고한다.
- **성능**(`perf-stage4.mjs` — 스펙 8.2, Node 에서 세션을 직접 부른다):
  | 목표 | 재는 법 | 기록 |
  |---|---|---|
  | 줄 정보 처음 읽기: 표본 쪽의 95% 가 300ms 안 | 문서를 연 직후 쪽마다 첫 `line-info`(편집 없음) 시간. 문서당 쪽 50개까지 | 중앙값·95 백분위·최댓값, 300ms 를 넘은 쪽의 문서·쪽 |
  | 끝낸 뒤 결과까지: 중앙값 300ms 안 | `line-judge` + 한 쪽 `preview` 의 합(copy 길). subset 길 문서는 따로 | 길별 중앙값·95 백분위. 화면 그리기(PDF.js) 몫은 브라우저에서 한 문서로 재서 따로 적는다(Playwright `browser_evaluate` 의 `performance.now()` — Enter 부터 칸이 사라질 때까지, 10회) |
  | 미리 판정: 중앙값 150ms 안 | 집합이 만들어진 뒤 `line-judge` 를 줄마다 한 번 | 중앙값·95 백분위 |
  | 찍힌 글자 집합(8.1-12) | `line-glyphs` 를 끝까지 — 문서 크기(쪽 수·바이트)별 | 문서별 시간 표 |
  | 입력 중 50ms 넘는 긴 작업 0 | 브라우저: `PerformanceObserver({ type: "longtask" })` 를 걸고 줄 칸에 글자 30개를 30ms 간격으로 넣는다(Playwright) | 긴 작업 수·최장 |
  | 첫 화면 JS | `npm run build` 뒤 첫 화면 청크 크기를 과제 시작 전(HEAD `5001143` 의 `docs/verification/stage3.md` 수치)과 견준다 | A 에는 글꼴 판정·색인 코드가 없다 — 화면 쪽 새 코드의 증가분을 적는다. 엔진 코드는 워커 청크다 |
  [모두 바꾸기] 목표는 B 의 것이라 재지 않는다. 목표를 넘으면: 원인을 재서(어느 단계 — 폰트 읽기·CMap 받기·내용 해석·줄 묶기) 고칠 수 있으면 고치고, 아니면 수치와 원인을 사실대로 적는다(스펙 8.2 머리말).

- [ ] **Step 1: 실패하는 시험을 쓴다**

`scripts/verify/line-checks.test.mjs`(판정 함수 — 손으로 만든 입력):

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkErased, checkNoOrphanContent, checkRetypeBytes, countCodeRuns } from "./line-checks.mjs";
import { compareOrigins } from "./line-pen.mjs";

const b = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

test("원점 견주기: 편집한 글자를 빼고 모두 같아야 한다", () => {
  const before = [{ k: 0, x: 100, y: 700 }, { k: 1, x: 106, y: 700 }, { k: 2, x: 112, y: 700 }];
  const same = before.map((g) => ({ ...g }));
  assert.deepEqual(compareOrigins(before, same, { map: (k) => k, tol: 1e-3 }), { same: true, worst: 0, firstDiff: null });
  const moved = [before[0], before[1], { k: 2, x: 112.01, y: 700 }];
  const r = compareOrigins(before, moved, { map: (k) => k, tol: 1e-3 });
  assert.equal(r.same, false);
  assert.equal(r.firstDiff, 2);
  assert.ok(Math.abs(r.worst - 0.01) < 1e-9);
});

test("원점 견주기: 글자 수가 달라지면 색인을 옮겨 견준다", () => {
  const before = [{ k: 0, x: 0, y: 0 }, { k: 1, x: 6, y: 0 }, { k: 2, x: 0, y: -20 }];
  const after = [{ k: 0, x: 0, y: 0 }, { k: 1, x: 0, y: -20 }]; // 글자 1 을 지웠다
  assert.equal(compareOrigins(before, after, { map: (k) => (k === 1 ? null : k > 1 ? k - 1 : k), tol: 1e-3 }).same, true);
});

test("같은 글자로 되쓰기: 바이트가 같아야 한다", () => {
  assert.equal(checkRetypeBytes(b("BT (AB) Tj ET\n"), b("BT (AB) Tj ET\n")).pass, true);
  assert.equal(checkRetypeBytes(b("BT (AB) Tj ET\n"), b("BT [(AB)] TJ ET\n")).pass, false);
});

test("코드 열 세기: 표기와 무관하게 풀린 데이터에서 센다", () => {
  const content = b("BT (AB) Tj <4142> Tj [(A) 5 (B)] TJ (A\\102) Tj ET");
  assert.equal(countCodeRuns(content, Uint8Array.of(0x41, 0x42)), 3); // (AB), <4142>, (A\102) — TJ 로 갈린 A·B 는 이어진 열이 아니다
});

test("지운 글: 결과 횟수 = 원본 횟수 − 지운 횟수", () => {
  const before = b("BT (AB) Tj (AB) Tj ET"), after = b("BT () Tj (AB) Tj ET");
  assert.equal(checkErased(before, after, Uint8Array.of(0x41, 0x42), 1).pass, true);
  assert.equal(checkErased(before, before, Uint8Array.of(0x41, 0x42), 1).pass, false);
});

test("닿지 않는 내용 스트림: 깨끗한 파일은 통과하고 옛 스트림을 남긴 파일은 잡는다", async () => {
  const { PDFDocument, PDFName } = await import("@cantoo/pdf-lib");
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 200]);
  page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream(b("BT ET"))));
  const clean = await doc.save({ useObjectStreams: false });
  assert.equal((await checkNoOrphanContent(clean)).pass, true);
  doc.context.register(doc.context.stream(b("BT (old text) Tj ET"))); // 어디서도 닿지 않는 내용 스트림
  const dirty = await doc.save({ useObjectStreams: false });
  const r = await checkNoOrphanContent(dirty);
  assert.equal(r.pass, false);
  assert.equal(r.detail.orphans.length, 1);
});
```

마지막 시험은 "pdf-lib 저장이 닿지 않는 객체를 쓴다"를 전제한다 — 쓰지 않으면(과제 10 의 확인 결과) 양성 대조 파일을 원문 바이트에 객체를 손으로 덧붙여 만든다(`src/engine/test-support/raw-pdf.ts` 의 방식을 스크립트 안에서 다시).

`line-picks.test.mjs`: 같은 씨앗이면 같은 편집; 원점 유지 편집은 "찍힌·폭이 같은·다른" 글자만 고른다(후보가 없으면 그 줄을 건너뛴다); 고칠 수 없는 줄(`block !== null`)은 고르지 않는다; 문서당·쪽당 상한을 지킨다; 두 구간 편집의 두 자리가 떨어져 있다(사이에 바뀌지 않는 글자 하나 이상).

`line-report.test.mjs`: 기준별 통과·실패·기록의 합산, 까닭별 거절 비율 표, 실패가 있으면 종료 코드 1 을 내는 요약(`object-report.test.mjs` 의 꼴을 본뜬다).

- [ ] **Step 2: 실패를 확인한다**

Run: `node --test scripts/verify/line-checks.test.mjs scripts/verify/line-picks.test.mjs scripts/verify/line-pen.test.mjs scripts/verify/line-report.test.mjs`
Expected: FAIL — `Cannot find module`.

- [ ] **Step 3: 구현한다**

`verify-line-edits.mjs`(어미)는 `verify-objects.mjs` 의 꼴 그대로: 대상 목록 → 문서마다 자식(`line-child.mjs`)을 한도와 함께 돌리고 마지막 JSON 줄을 모은다 → `line-report.mjs` 로 보고서. 자식은 문서 하나에 대해 위 표의 1~7·12 를 돌린다. 함수가 50줄을 넘지 않게 기준마다 `line-checks.mjs` 의 함수 하나로 두고, 자식은 차례로 부르기만 한다. `line-checks.mjs` 가 길어지면(기준 열 개) `line-checks-keep.mjs`(1·2)·`line-checks-erase.mjs`(3)·`line-checks-flow.mjs`(4·5·6)·`line-measure.mjs`(7·12)로 나눈다.

`package.json` 의 `scripts` 에 `"verify:lines"`·`"perf:stage4"` 두 줄을 더한다(다른 줄은 건드리지 않는다).

- [ ] **Step 4: 단위 시험 통과를 확인한다**

Run: `node --test "scripts/verify/line-*.test.mjs" && npm test && npm run typecheck`
Expected: 모두 PASS.

- [ ] **Step 5: 검증을 돌린다**

Run: `npm run verify:lines`
Expected: 종료 코드 0, `verification-out/stage4a/report.md` 가 생기고 기준 1·2·3·4·5·6·7② 가 "통과", 7①③·12 가 수치와 함께 "기록". 실패가 있으면 위 「실패를 다루는 법」대로 하고 다시 돌린다(몇 번 돌렸고 무엇을 고쳤는지 보고).

Run: `npm run verify && npm run verify:objects`
Expected: 둘 다 종료 코드 0(8.1-10 — 글 편집을 더한 변형 포함). 이 과제에서만 돌린다(Global Constraints 14).

Run: `npm run perf:stage4`
Expected: 수치 표가 `verification-out/stage4a/perf.json` 에. 목표와 견줘 넘은 항목을 적는다.

- [ ] **Step 6: 브라우저 항목(8.1-11, 성능의 브라우저 몫)을 본다**

Playwright MCP 로 위 표의 11 과 성능 표의 브라우저 줄 둘(끝낸 뒤 결과까지 10회, 긴 작업)을 재고 `verification-out/stage4a/browser.json` 에 적는다. 빌드본(포트 5184)에서 잰다.

- [ ] **Step 7: 커밋한다**

```bash
git add scripts/verify-line-edits.mjs scripts/verify/line-child.mjs scripts/verify/line-picks.mjs scripts/verify/line-picks.test.mjs scripts/verify/line-pen.mjs scripts/verify/line-pen.test.mjs scripts/verify/line-checks.mjs scripts/verify/line-checks.test.mjs scripts/verify/line-report.mjs scripts/verify/line-report.test.mjs scripts/verify/line-fixture.mjs scripts/perf-stage4.mjs package.json
# 나눈 line-checks-*.mjs·고친 object-*.mjs·엔진 수정과 그 시험이 있으면 이름으로 더한다. verification-out/ 은 커밋하지 않는다
git commit -m "검증: 글 편집의 원점·바이트·지움·화면=저장 판정과 성능 재기(4단계 A 과제 15)"
```

**보고:** 기준별 결과 표, 재서 기록한 수치, 실패해서 고친 엔진 결함(과제·모듈·더한 시험), 통과하지 못한 채 사실대로 적은 것, PDF.js 연산자·글리프 필드를 어디서 확인했는지.

---

## Task 16: 3단계가 넘긴 작은 지적 셋과 문서

**Files:**
- Modify: `src/ui/sketch-bitmaps.ts`, `src/app/asset-store.ts`, `src/app/wire-app.ts`(닫힘 알림 잇기), `src/engine/draw-text.ts`, `src/app/text-flow.ts`, 각 시험 파일(`src/ui/sketch-bitmaps.test.ts`·`src/app/asset-store.test.ts`·`src/engine/draw-text.test.ts`·`src/app/text-flow.test.ts` — 있는 것에 사례 더하기)
- Create: `docs/verification/stage4a.md`
- Modify: `README.md`, `docs/stage4-notes.md`

**먼저 읽는다:** `docs/stage4-notes.md` 전체(3단계가 넘긴 것의 원문 — 아래 셋의 자리와 표현을 원문과 맞춘다), `src/ui/sketch-bitmaps.ts` 전체, `src/app/asset-store.ts`(`closeBitmap`·`createAssetStore`), `src/ui/ObjectSketch.tsx`(줄인 비트맵을 쓰는 곳), `src/engine/draw-text.ts` 전체, `src/app/text-flow.ts`, `docs/verification/stage3.md`(검증 문서의 꼴), `README.md`.

### 16-1. 넘긴 지적 셋

**① 줄인 비트맵이 닫히지 않는다** — `src/ui/sketch-bitmaps.ts`(모듈 싱글턴 `sketchBitmaps`, `createSketchBitmaps`): 줄인 비트맵을 **원본 비트맵을 열쇠로 한 `WeakMap`** 에 둔다. 원본이 자산 창고에서 놓여 닫혀도(`src/app/asset-store.ts` 의 `closeBitmap`) 줄인 사본은 `close()` 되지 않고 가비지 수집을 기다린다. 쓰는 곳은 `src/ui/ObjectSketch.tsx`(계획 작성 때 78~92행).

고칠 것:

```ts
// src/ui/sketch-bitmaps.ts — SketchBitmaps 에 더한다
/** 그 원본의 줄인 사본을 닫고 잊는다(없으면 아무 일도 없다). 원본은 닫지 않는다 */
drop(source: ImageBitmap): void;

// src/app/asset-store.ts — createAssetStore 의 선택 인자
export function createAssetStore(opts?: { onClose?: (bitmap: ImageBitmap) => void }): AssetStore;
```

`closeBitmap` 이 원본을 닫기 **직전에** `onClose(bitmap)` 를 부른다. `wire-app.ts` 의 `createAssetStore()` 를 `createAssetStore({ onClose: (b) => sketchBitmaps.drop(b) })` 로 — `app` 이 `ui` 를 import 하게 되면(층 방향이 거꾸로) `sketch-bitmaps.ts` 의 창고 부분을 `src/viewer/` 나 `src/app/` 으로 옮기지 말고, **잇는 자리를 `ui` 쪽에 둔다**: `App` 에 `assets` 가 이미 있으므로 `AssetStore` 에 `onClose(listener): () => void` 구독을 두고 `Editor.tsx`(또는 `ObjectSketch` 를 품은 곳)의 효과에서 `app.assets.onClose((b) => sketchBitmaps.drop(b))` 를 건다. 어느 쪽인지는 `wire-app.ts` 와 층 규칙(기존 import 방향)을 읽고 정하고 보고에 적는다.

시험(실패 먼저):

```ts
// src/ui/sketch-bitmaps.test.ts 에 더한다 — 가짜 비트맵({ width, height, close() { closed = true } })과 주입된 줄이기 함수로
test("drop: 그 원본의 줄인 사본을 닫고, 다시 달라고 하면 새로 만든다", async () => { /* 줄인 사본.closed === true, 원본.closed === false, 두 번째 get 이 줄이기 함수를 한 번 더 부른다 */ });
test("drop: 줄인 적 없는 원본은 조용히 지나간다", () => { /* 던지지 않는다 */ });
test("drop: 줄이는 중이던 것은 끝난 뒤 닫는다", async () => { /* 약속이 풀린 뒤 closed === true, 캐시에 남지 않는다 */ });
// src/app/asset-store.test.ts 에 더한다
test("자산을 놓으면 닫기 전에 알린다", () => { /* onClose 가 그 비트맵으로 한 번, 그때 아직 closed === false */ });
```

**확인하고 쓴다:** `createSketchBitmaps` 가 줄이기 함수·캐시를 받는 꼴과 기존 시험의 가짜 비트맵을 읽고 위 세 시험의 몸통을 그 꼴로 채운다(주석의 단언을 그대로 코드로).

**② `createTextWriter` 가 길다** — `src/engine/draw-text.ts` 의 `createTextWriter`(계획 작성 때 20행부터 약 50줄): 준비(`prepare` — 글꼴 싣기·부분 집합 준비)와 찍기(`draw` — 줄마다 연산자 쓰기)가 한 함수 안의 닫힘으로 들어 있다. 동작을 바꾸지 않고 둘을 파일 안의 이름 있는 함수(`prepareText(…)`·`drawTextLines(…)`)로 빼 `createTextWriter` 가 둘을 잇기만 하게 한다. 새 시험은 없다 — 기존 `draw-text.test.ts`·`npm run verify:objects`(과제 15 에서 이미 돌렸다 — 이 변경 뒤 `npm test` 로 충분한지, 화소 판정까지 다시 돌릴지는 변경이 순수 옮기기인지에 달렸다: 옮기기만이면 `npm test`, 한 줄이라도 식이 바뀌면 `verify:objects` 를 다시 돌린다)가 지킨다.

**③ 한 줄 별칭 둘** — `src/app/text-flow.ts`(계획 작성 때 86행 `const FALLBACK = FALLBACK_FONT;`, 91행 `const isBlank = isBlankText;`): 별칭을 지우고 쓰는 곳에서 `FALLBACK_FONT`·`isBlankText` 를 바로 쓴다. 새 시험 없음(`text-flow.test.ts` 가 지킨다).

- [ ] **Step 1:** ① 의 실패 시험 넷을 쓴다. Run: `node --test src/ui/sketch-bitmaps.test.ts src/app/asset-store.test.ts` — Expected: FAIL(`drop` 이 함수가 아니다, `onClose` 가 불리지 않는다).
- [ ] **Step 2:** ① 을 구현하고 통과를 확인한다(같은 명령 — PASS).
- [ ] **Step 3:** ②·③ 을 고친다. Run: `npm test && npm run typecheck` — Expected: 실패 0, 타입 오류 0.
- [ ] **Step 4:** 브라우저에서 한 번: 그림을 넣고 지운 뒤 실행 취소·다시 실행, 문서를 닫았다 다시 열기 — 그림 스케치가 정상이고 콘솔 오류 0(닫힌 비트맵을 그리려는 오류가 없다).
- [ ] **Step 5:** 커밋

```bash
git add src/ui/sketch-bitmaps.ts src/ui/sketch-bitmaps.test.ts src/app/asset-store.ts src/app/asset-store.test.ts src/engine/draw-text.ts src/app/text-flow.ts
# 잇는 자리(wire-app.ts 또는 Editor.tsx)를 이름으로 더한다
git commit -m "정리: 줄인 비트맵 닫기, 텍스트 쓰기 함수 나누기, 한 줄 별칭 지우기 — 3단계가 넘긴 지적(4단계 A 과제 16)"
```

### 16-2. 문서

**`docs/verification/stage4a.md`**(새로 — `docs/verification/stage3.md` 의 꼴):

1. 무엇을 검증했나(묶음 A 의 범위, 표본 구성 — 문서 수·쪽 수·내장되지 않은 폰트 문서·암호 문서, 날짜, 커밋).
2. 통과 기준 표(스펙 8.1 의 1~14 — 줄마다 결과·수치·근거 파일): 1·2·3·4·5·6·7·9·10·11·12 는 과제 15 의 보고서에서, 8 은 "A 부분만 — 단위 시험 이름", 13·14 는 사람 확인.
3. 안전 검사 표: 이 계획의 「안전 검사 ↔ 과제·시험」 표 + "지웠을 때 실패함(구현자)"·"지웠을 때 실패함(검토자)" 두 칸. 구현자 칸은 과제 7·8·10 의 기록으로 채우고 검토자 칸은 **비워 둔다**.
4. 재서 기록한 것: 다시 놓기의 어긋남 비율(기준 후보 넷), 거절 비율(까닭별), 줄 묶기(8.1-12), 가상의 공백 대 `pdftotext`, copy → subset 넘어감 쪽 수, 6.4 의 "남을 수 있는 것" 건수.
5. 성능(8.2): 목표·잰 값·넘었으면 원인.
6. 사람 확인 절차와 **빈 결과 칸**: 다른 뷰어(Chrome 내장 뷰어·macOS 미리보기·Acrobat — 무엇을 열어 무엇을 보는지), 전체 설계 4.6 의 눈 확인(고친 글자가 주변과 구별되는가 — 100%·200%·400% 에서, 원점 유지 편집 5건·다시 놓기 편집 5건), 실제 한글 입력기(두벌식으로 조합 중 Enter·Esc), Windows·Safari·Firefox, 표 문서의 줄 묶기 20줄, 원점 유지 길의 바뀐 글자 옆 TJ 조정값(스펙 9 의 위험). 칸이 비어 있으면 확인하지 않은 것이라고 머리에 적는다.
7. 한계와 알려진 것: 스펙 9 의 위험 가운데 A 에 해당하는 것, 이 계획의 「스펙에 대한 지적」 가운데 구현에서 확인된 것, 재지 못한 것.

**`README.md`**: 기능 목록에 "글 고치기(4단계 A)" 절 — 무엇을 할 수 있나(찍힌 글자로 줄 고치기·지우기), 편집마다 붙는 표시(그대로·지움·자리 달라짐)의 뜻, 할 수 없는 것(문서에 없는 글자·서식·찾아 바꾸기는 B·C), 지우기는 가리기가 아니라는 것(스펙 6.4 의 문장), 단축키(F2, 줄 층의 ↑↓·Home·End·Enter·Esc), 새 명령(`npm run verify:lines`·`npm run perf:stage4`), 글꼴 표 생성(`node scripts/gen-font-tables.mjs` — PDF.js 를 올리면 다시 만든다). **확인하고 쓴다:** README 의 기존 절 차례와 말투를 읽고 맞춘다. 절대 경로·계정명을 쓰지 않는다.

**`docs/stage4-notes.md`**: 끝에 "## 4단계 A 를 마치며 — B·C 에 넘길 것" 절을 더한다(기존 절은 고치지 않는다. 넘긴 지적 셋은 "A 에서 처리함"으로 한 줄씩):

- 편집 값의 확장 자리: `LineEdit` 에 서식(B)·글꼴 출처(C) 선택 필드를 더할 때 고칠 곳(`isLineEdit`·`sameVerdict`·`LINE_TAGS`·`line-text.ts` 의 문구 표·`lineMarks` 의 선 모양 — D2·D20), 갈래 값이 늘면 `LineWriteReport`·`BuildDetail.lineEdits`·요약 문구.
- 간격 규칙의 자리: `SpacingRule`(`line-spacing.ts`) 에 폰트 커닝을 넣는 곳(C — D17), 실험과 견준 결과.
- 찍힌 글자 집합: `GlyphSet`·`usableCode` 에 "글꼴 파일에서 가져온 글자"(C)를 더하는 자리, 집합 만드는 시간(과제 15 의 수치)과 느린 문서.
- 찾아 바꾸기(B)가 쓸 것: `line-info` 의 줄 글이 바꿀 곳의 근거(스펙 10-14), 여러 줄을 한 번에 판정하는 요청이 없다는 것(지금은 줄마다 `line-judge` — [모두 바꾸기] 100곳 3초 목표에 맞는지 과제 15 의 미리 판정 수치로 어림한 값).
- 단축키: `Ctrl/⌘+H` 는 B 의 찾아 바꾸기 몫으로 비워 두었다(D18).
- 검증에서 드러난 것: 통과하지 못해 사실대로 적은 것, copy → subset 넘어감, 거절이 많은 까닭 상위 셋, 줄 묶기 수치.
- 계획이 정한 것(D1~D26) 가운데 구현하며 바꾼 것과 그 까닭.
- 사람 확인이 남은 것(위 6).

- [ ] **Step 6:** 세 문서를 쓴다. 수치는 `verification-out/stage4a/` 의 보고서에서 옮기고, 재지 않은 것은 "재지 않음"이라고 적는다(빈칸을 추측으로 채우지 않는다).
- [ ] **Step 7:** 문서 안의 경로·명령을 확인한다. Run: `grep -n "/Users/\|/home/" docs/verification/stage4a.md README.md docs/stage4-notes.md` — Expected: 출력 없음. 문서가 가리키는 파일이 있는지 `ls` 로 본다.
- [ ] **Step 8:** 마지막 확인. Run: `npm test && npm run typecheck && npm run build` — Expected: 실패 0, 타입 오류 0, 빌드 성공.
- [ ] **Step 9:** 커밋

```bash
git add docs/verification/stage4a.md README.md docs/stage4-notes.md
git commit -m "문서: 4단계 A 검증 기록·README·B·C 에 넘길 것(4단계 A 과제 16)"
```

---

## 스펙 요구 ↔ 과제

스펙(묶음 A 범위)의 요구마다 맡는 과제. "—" 는 A 의 범위가 아니다(B·C).

| 스펙 | 요구 | 과제 |
|---|---|---|
| 2.1 | 찍힌 글자로 줄 고치기·지우기, 편집마다 갈래 표시 | 7·8(엔진), 13·14(화면) |
| 2.2 | 넣지 않는 것: 합자가 든 줄·`'`·`"` 로 찍힌 글·Type 3 에 새 글자·폼 안의 글·대체 글이 걸린 글·세로쓰기 | 5(`LineBlock`), 6(Type 3 은 찍힌 글자만), 7(`ligature`·`quote-op`) |
| 2.3 | 묶음 A 의 경계(서식·찾아 바꾸기·새 글자는 B·C) | 전체 — D2·D17·D18 이 자리만 둔다 |
| 3.1 | 줄(기준선 0.5pt·틈 1.5em), 찍힌 글자(원본 문서 전체·사전 단위), 원점 유지·다시 놓기 | 5, 6, 7, 8 |
| 3.2 | 갈래: 그대로·지움("○자를 지웠습니다")·자리 달라짐(두 문구) | 7·8(판정), 11(문구), 13·14(보이기) |
| 3.3 | 고칠 수 없는 줄과 까닭 | 5(판정), 11(문구), 12(줄 층에서 알림) |
| 4 | 편집 값(줄 번호·지문·글·갈래), 쪽별 목록, `isPristine`, 내용 판, 적용 두 걸음, 저장 때 재계산·거절("줄을 찾지 못했습니다"), 실행 취소 | 1(상태·판), 5(번호·지문), 9(판정 요청), 10(재계산), 11(두 걸음·문구) |
| 5.1 | 들어가기: 두 번 누르기(개체가 먼저), [글 고치기], 줄 층의 키(↑↓·Home·End·Enter·Esc), 끝내기·취소 | 12, 13 |
| 5.2 | 입력 칸: 가리개, 가까운 보유 글꼴, 알림 문구, 줄당 1,000자, 가상의 공백, 300ms 미리 판정, 읽기 전용 기다림, 조합 규칙, 쓰는 중 문 | 1(`cleanLineText`), 5·8(가상의 공백), 13 |
| 5.3 | 표시선(모양으로 가름), [원래대로], 형광펜·링크 문구, 속성 패널 요약, 내려받기 요약, 구조 정보 문구 | 10(안내), 11(문구), 14 |
| 5.4·5.5 | 서식·찾아 바꾸기 | — (B) |
| 5.6 | 기다림 표(네 지점), 빈 결과 문구 | 12(줄 정보·빈 결과), 13(집합·미리 판정·끝낸 뒤), Global Constraints 6 |
| 6.1 | 네 부품을 따로 시험: 내용 명령 읽기·쓰기 / 글자 해석과 배치 / (글꼴 — C) / 편집. 줄 정보 쪽 32개, 미리보기 응답에 줄 정보 | 2 / 3·4·5·6 / — / 7·8. 9(선반 32), 10·11(응답의 줄 정보) |
| 6.2 | 길 고르기(구간마다), 이어받기, 안전 검사 1~6 | 7, 8, 10 — 「안전 검사 ↔ 과제·시험」 표 |
| 6.3 | 저장 원칙: 바뀐 바이트만, 공유 내용 복제, 굳히기·감싸기 앞, 닿지 않는 스트림 없음, 화면 = 저장(같은 모듈) | 2(바이트·복제), 10(자리·지우기·같은 모듈), 15(8.1-3ⓑ·5·6) |
| 6.4 | 지운 글의 약속 범위와 알림 문구 | 10(`line-erased-traces`), 11(문구), 15(남는 것 세기), 16(README) |
| 6.5 | 알림과 오류("고치지 못했습니다", 실패한 편집이 조용히 남지 않는다) | 11(문구·오류의 줄), 13(실패 상태·[다시 시도]·[원래대로]) |
| 7.1-0 | 내장되지 않은 폰트: 원래 참조로, 대응표·폭이 있으면 찍히지 않은 글자도 | 3(`embedded`), 6(`usableCode`), 15(8.1-1 에서 따로 센다) |
| 7.1(1~)·7.2~7.4 | 글꼴 파일에서 가져오기·같은 글꼴 판정 | — (C) |
| 8.1-1·2·3·4·5·6·7·10·12 | 검증 기준 | 15 |
| 8.1-8(A 부분) | 찍힌 적 없는 코드를 원점 유지로 받지 않는다 | 6·7(단위 시험), 15·16(문서에 이름) |
| 8.1-9 | 안전 검사의 단위 시험과 "지워 보기" | 7·8·10(시험·구현자 기록), 16(문서 — 검토자 칸은 빈칸) |
| 8.1-11 | 키보드만으로 | 12·13·14(브라우저 확인), 15(절차·결과) |
| 8.1-13·14 | 다른 뷰어·눈 확인(사람) | 16(절차와 빈 결과 칸) |
| 8.2 | 성능 목표 | 15(`perf:stage4` + 브라우저 몫) |
| 9 | 위험 가운데 A 의 것: 집합 만드는 시간, 줄 묶기 정확도, 섞인 줄의 거절, 입력 모습, 내장되지 않은 폰트의 자리(엔진의 줄 상자 사용), 안전 검사의 시험 | 6·9(쪽 묶음), 15(재기), 13(알림), 12·13(줄 상자), 7·8 |
| 10-9 | 실험 코드는 옮기지 않고 다시 짠다 | Global Constraints 10 |
| `docs/stage4-notes.md` | 3단계가 넘긴 작은 지적 셋 | 16 |

---

## 스펙에 대한 지적

스펙 파일은 고치지 않았다. 계획을 쓰며 걸린 곳과 계획이 한 처리다 — 조정자가 스펙에 되돌릴지 정한다.

1. **6.2 의 검사 3(편집 뒤 확인)은 그물이다.** 올바른 계획기가 낸 편집은 이 검사를 깨지 않으므로 "그 검사만 잡을 수 있는 **제품 입력**"(8.1-9)을 만들 수 없다. 계획은 편집을 `planLineEdit`(계획) → `commitPlans`(적용·확인) 두 단계로 나눠, 잘못된 `LinePlan` 을 직접 넣는 단위 시험으로 고정했다(과제 7·8). 8.1-9 의 "입력"을 "그 검사가 받는 입력"으로 읽은 것이다.
2. **3.2 "그대로"의 조건이 서로 맞지 않는다.** 폭 차를 0.5/1000em 까지 허용하면서 "다른 글자의 자리가 원본과 같다"·8.1-1 "0pt"·3.1 "바뀐 글자의 바이트만"을 함께 요구한다. 폭 차가 0 이 아니면 뒤 글자가 그만큼 움직이거나(0pt 위반) 조정값을 넣어야 한다(바이트만 위반). 계획은 D15 로 정했다 — 폭 차 0 은 코드 바이트만, 0 초과 0.5 이하는 그 글자 뒤 TJ 조정값으로 지운다(`Tj` 가 `TJ` 로 바뀐다). 8.1-2(같은 글자로 되쓰기의 바이트 동일)는 영향이 없다.
3. **4장의 "일련번호"**가 편집 값의 필드처럼 읽히지만, 3단계의 내용 판은 값 밖(`WeakMap`)의 일련번호를 쓴다(실행 취소가 같은 객체로 돌아오면 같은 판). 계획은 3단계 방식을 따랐다(D3).
4. **3.3 의 "주석·양식의 글"** 까닭은 줄 정보가 낼 수 없다 — 그 글은 쪽 내용에 없어 줄이 되지 않는다. 그 자리를 두 번 누르면 "줄이 없다"가 되어 아무 일도 일어나지 않는다. 까닭을 보이려면 화면이 주석 상자를 따로 맞춰 봐야 한다(계획에는 넣지 않았다 — `LineInfo.overAnnots` 는 줄과 겹치는 주석만 안다).
5. **"읽는 차례"의 정의가 없다**(5.1 의 ↑·↓). 계획은 D6 으로 정했다(보이는 쪽 기준 위→아래, 같은 높이는 왼→오른). 다단·표에서 눈의 차례와 다를 수 있다 — 8.1-12 의 기록과 함께 본다.
6. **5.3 의 "형광펜·링크 자리는 그대로" 문구를 언제 보일지**(누가 겹침을 판정하는지)가 없다. 계획은 엔진이 원본 쪽 `/Annots` 의 상자와 줄 상자의 겹침을 `overAnnots` 로 준다. 3단계에서 **새로 넣은** 글자 표시(형광펜 개체)와의 겹침은 보지 않는다 — 화면이 개체 상자로 더 볼 수 있지만 넣지 않았다.
7. **6.1 의 "줄 정보 쪽 32개"** 가 무엇의 캐시인지(편집 적용 뒤의 정보인지 원본 읽기인지) 분명하지 않다. 계획은 **원본 쪽 모형**(편집과 무관) 32개로 읽었다(D13). 편집을 적용한 줄 정보는 그때마다 다시 셈한다.
8. **가상의 공백의 문턱이 없다**(5.2 는 폭 규칙만 준다 — 중앙값/0.25em). 계획은 D8 로 정했고(0.2em 이상) 과제 15 가 `pdftotext` 와 견줘 기록한다.
9. **미리 판정과 찍힌 글자 집합의 순서**: 5.6 은 "첫 판정" 때 진행률을 보이라고 하지만, 집합 없이 가능한 판정(지문·고칠 수 없음)과 집합이 필요한 판정을 나누지 않는다. 계획은 첫 판정 앞에서 늘 집합을 끝까지 만든다(단순함 — 큰 문서의 첫 판정이 느리다. 과제 15 가 시간을 잰다).
10. **4장 "그 줄을 가리켜 알린다"** 를 지키려면 엔진 오류 응답에 쪽·줄이 실려야 하는데, 지금 프로토콜의 오류는 `{ code, message }` 뿐이다. 계획은 선택 필드 `line` 을 더했다(D23). 워커 경계를 넘는 오류에 필드를 더하는 첫 사례다.
11. **6.3 "닿지 않는 내용 스트림이 없다"**: pdf-lib 의 저장이 닿지 않는 간접 객체를 파일에 쓰는지 계획 작성 때 확인하지 못했다. 계획은 옛 스트림을 명시적으로 지우고(과제 10) 결과 파일을 걷는 검증(8.1-3ⓑ·ⓒ)으로 지킨다.
12. **지시의 검증 목록에 8.1-4 가 없다**(1·2·3·5·6·7·9·10·11·12). 스펙 8 머리말에 따르면 묶음 표시가 없는 기준은 A 부터이므로 과제 15 가 함께 잰다(D24). 앱의 찾기 몫은 브라우저 확인 한 건이다.
13. **copy 길 미리보기의 전제**: 계획은 "정규화본에서 옮긴 쪽의 풀린 내용 = 원본을 다시 연 쪽의 풀린 내용"일 때만 copy 길로 쓰고, 다르면 subset 길(저장과 같은 길)로 넘긴다(과제 10). 스펙 8.2 의 "끝낸 뒤 300ms"는 copy 길 기준이라, 정규화가 내용을 고치는 문서(남는 `Q` 정리 등)에서는 느린 길을 탄다 — 그런 쪽의 수를 과제 15 가 센다. 스펙은 이 경우를 다루지 않는다.
14. **한 쪽의 여러 편집이 서로 기댈 때**: 스펙은 편집을 줄마다 따로 판정하지만, 한 찍기 명령을 두 줄이 나눠 쓰면 두 편집의 패치가 겹친다. 계획은 뒤 편집을 거절한다(D25 — `conflict`, 문구는 "고치지 못했습니다"). 그리고 "줄이 길어졌습니다"(넘침)는 **원본의** 옆 줄 자리로만 판정한다 — 옆 줄도 고쳐 길어진 경우의 겹침은 알리지 못한다(갈래가 다른 편집에 기대면 저장 때 재계산이 흔들린다).
15. **8.1-10** 은 3단계 검증 2("원래 내용 불변")를 "그대로 통과"하라고 하지만, 글 고치기는 원래 스트림을 바꾼다(`docs/stage4-notes.md` 2절이 이미 적은 것). 계획은 그 판정을 "고친 줄의 상자 밖"으로 넓히는 것을 과제 15 에 넣었다 — "그대로"가 아니다.

---

## 자체 점검

계획을 다 쓴 뒤 스펙·지시와 다시 대조한 결과다.

**1. 스펙 요구가 빠지지 않았는가** — 위 「스펙 요구 ↔ 과제」 표의 A 범위 줄마다 과제가 있다. 과제 없이 남긴 것: 3.3 의 주석·양식 글 까닭(지적 4), 새로 넣은 글자 표시 개체와의 겹침 문구(지적 6). 둘 다 지적에 적었다.

**2. 자리 표시가 없는가** — "나중에"·"적절히"·"TBD" 로 남긴 단계는 없다. 다만 계획 작성자가 **읽지 못한 기존 코드**에 기대는 곳은 「확인하고 쓴다」로 표시하고 무엇을 읽어 무엇을 맞추는지 적었다. 시험 코드를 문장으로만 적은 곳과 그 까닭:
- 과제 3 의 `line-cmap.test.ts`·`line-tounicode.test.ts`, 과제 4 의 폼·상태 기계 시험, 과제 7 의 `line-keep`·`line-verify` 함수 단위 시험, 과제 8 의 `line-spacing.test.ts`, 과제 9 의 `line-shelf.test.ts`, 과제 11 의 창고·문구 시험, 과제 12·14 의 창고 시험, 과제 15 의 고르기·보고서 시험 — 같은 과제의 코드로 적은 시험과 같은 도우미·같은 꼴이고, 고정할 사례를 하나씩 문장으로 열거했다.
- 과제 16 ① 의 시험 넷 — `createSketchBitmaps` 의 주입 꼴과 기존 가짜 비트맵을 다시 읽지 않고는 몸통을 정확히 적을 수 없어, 단언을 주석으로 열거했다.
- 화면 컴포넌트(`LineLayer`·`LineEditor`·`LineMarkTip`·`LineEditsSummary`)는 이 저장소에 컴포넌트 렌더 시험 관례가 없어(Node 내장 러너, DOM 없음) 순수 함수로 뺀 부분만 단위 시험하고 나머지는 Playwright MCP 단계로 확인한다.

**3. 과제 사이의 타입·이름이 맞는가** — 대조한 것:
- `LineEdit`·`LineVerdict`·`LineTag`(과제 1) → 과제 7(`LinePlan.tags`·`erased`), 10(`sameVerdict`), 11(`line-commit` 의 편집 값), 14(`lineMarks`).
- `LineInfo`·`LinePageInfo`·`LineBlock`·`PageBlock`·`LineRefusal`·`LineJudgement`(과제 5 가 전부 선언 — `conflict` 포함) → 7·8(거절 코드), 9(응답), 11(문구 표가 모든 코드를 덮는다), 12·13·14.
- `Patch`·`applyPatches`·`ShowPiece`·`encodeBytes`·`hexString`·`readPageContent`·`writePageContent`(과제 2) → 4·7·8·10.
- `LineFont`·`CodeUnit`·`CMapLoader`·`createFontReader`(과제 3) → 4·6·7·9. `LineFont.text`·`width`·`codesFor`·`isSpace` 이름을 과제 4·6·7 이 그대로 쓴다.
- `Glyph`·`ShowOp`·`MoveOp`·`PageRead`·`ResourceView`·`resourceView`(과제 4) → 5·6·7·8·9.
- `Line`·`LineUnit`·`groupLines`·`wordGapOf`·`linePrint`(과제 5) → 7·8.
- `GlyphSet`·`GlyphSetBuilder`·`usableCode`(과제 6) → 7·9.
- `PageModel`·`PageDeps`·`pageModel`·`EditInput`·`LinePlan`·`PlanResult`·`Relayout`·`planLineEdit`·`commitPlans`·`applyLineEdits`·`ApplyResult`·`linePageInfo`·`keepable`·`readsBack`(과제 7) → 8(`relayoutLine` 이 `Relayout`), 9(`computeLines`), 10, 15. 「안전 검사 ↔ 과제·시험」 표의 함수·시험 이름과 과제 7·8·10 의 시험 이름을 글자 단위로 맞췄다.
- `LineShelf`·`SourceLines`·`PageView`·`computeLines`·`LineEditInput`·`LineFault`·`EngineClient.lineInfo`·`lineGlyphs`·`lineJudge`(과제 9) → 10·11·15.
- `LineWriteReport`·`BuildDetail.lineEdits = { total, erased, shifted }`(과제 10) → 11(`summaryLines` 의 인자와 같은 꼴), 14.
- `LineFlow`·`LineInfoStore`·`lineVersion`·`LINE_TEXT`·`verdictLines`·`refusalText`·`summaryLines`·`layerOpened`(과제 11) → 12·13·14.
- `LineSessionStore`·`LineDraft`(과제 12) → 13(`patch`·`awaiting`), 14.
- 파일 이름: 「파일 구조」 표와 각 과제의 Files·`git add` 목록. 과제 본문에서 새로 생긴 파일(`line-resources.ts`·`line-hit.ts`·`line-editor-keys.ts`·`useLineJudge.ts`·`line-marks.ts`·`scripts/verify/line-fixture.mjs`)은 표에 더했다.

**4. 알고도 남긴 어긋남**
- 「파일 구조」 표는 `line-patch.ts` 를 "표기를 지켜 다시 적기"의 자리로 처음 적었으나 과제 2 가 그 일을 `text-show.ts` 의 `encodeBytes` 에 두었다 — 표를 과제에 맞춰 고쳤다.
- 과제 5 의 시험 도우미 `readPage` 는 과제 4 의 시험 파일에 먼저 적혀 있고 과제 5 가 `test-support/line-docs.ts` 로 옮긴다(과제 4 를 구현할 때 처음부터 `line-docs.ts` 에 두어도 된다 — 결과는 같다).
- 과제 8 의 이어받기 차례와 절대 격자 조건은 실험 코드의 일부(계획 작성자가 읽은 범위)에 근거한다. 과제 8 의 「먼저 읽는다」가 실험 전체를 읽고 다르면 실험을 따르라고 적었다.
- 과제 11 의 `LineBlock` 문구는 스펙 3.3 의 문장을 다시 대조하지 않고 뜻으로 적었다 — 과제 11 이 스펙 문장으로 맞추게 했다.

**5. 계획 작성 때 돌려 본 것** — 계획은 문서만 만든다. 계획 안의 시험 코드·구현 코드는 **실행해 보지 않았다**(이 저장소에 아직 없는 모듈을 가리킨다). 구현자가 시험의 기대값(특히 숫자 — 원점·폭·조정값)을 손으로 한 번 다시 세고, 구현과 어긋나면 "시험의 뜻"을 기준으로 어느 쪽이 틀렸는지 가린다.
