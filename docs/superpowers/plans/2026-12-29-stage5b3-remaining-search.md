# 5단계 B3: 남은 곳 찾기·찾아서 가리기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 가리기를 적용할 때 뺀 글자들의 글이 문서의 **다른 곳**에 남았는지 확인 창 안에서 찾는다. 찾을 곳은 같은 쪽 영역 밖과 다른 쪽의 글, 주석·양식 값·책갈피·목적지 이름·쪽 레이블·OCG 이름, 문서 정보·XMP, 구조 트리와 표시된 내용의 대체 글, 같은 그림의 다른 그리기다. 찾은 것은 출처별 **셈과 쪽 번호**로 보이고, 지울 수 있는 것은 사용자가 고른 단추로 지운다. 첨부 파일·문서 JavaScript 는 "있음"만 알리고 [첨부 파일 모두 빼기]만 준다. 찾기 창에는 [찾은 곳 가리기 표시]를 더해 **엔진 판정 상자**로 가리기 영역을 만든다(스펙 5.2·6.5).

**Architecture:** 남은 곳 찾기는 가리기 계획 요청(`redact-plan`, report 모드) 안에서 돈다. 대상은 **딸린 것 정리와 쓸기까지 마친 결과 문서**다. 지금은 버리는 `rewritePipeline` 의 `pdf` 를 쓰고, 쪽은 `rebuilt.kept` 로 짚는다. 찾을 말(줄·낱말)은 `writeRedactions` 가 실제로 뺀 글자의 엔진 글로 만들고, 정규화·일치는 core 의 순수 함수 한 벌이 맡는다. 지우기 선택(`DocState.scrubs` — 켬 넷 + 그때의 말 목록)은 [적용]과 함께 상태에 든다. 저장과 미리보기의 다시 쓰기는 쓸기 뒤 문서에서 **같은 찾기 함수**로 곳을 찾아 지운다. 그다음 지운 것의 `gone` 집합으로 B1 의 정리 사슬을 다시 돌고 한 번 더 쓴다(스펙 6.3 "적용과 내려받기가 같은 함수"). 찾기 창의 [찾은 곳 가리기 표시]는 새 요청 `redact-find` 가 같은 결과 문서의 엔진 글자 판정 상자로 영역을 낸다.

**Tech Stack:** react 19.3.1 · react-dom 19.3.1 · vite 8.4.1 · typescript 7.0.2(strict, 타입 지우기 실행 — `enum`·`namespace`·매개변수 속성 금지, import 에 `.ts` 확장자, 타입은 `import type`) · pdfjs-dist 6.5.438 · @cantoo/pdf-lib 2.11.1 · @cantoo/fontkit 2.0.12 · Node 내장 테스트 러너(`node --test`) · 내장 `Intl.Segmenter`(글자 묶음 셈)·`TextDecoder`. **새 의존성 없음.**

**Spec:** `docs/superpowers/specs/2026-12-27-stage5-advanced-edit-design.md` — 묶음 B3 에 걸린 곳:
- 2.1 의 B3 줄, 2.2 의 첨부·JS 줄, 2.3 B3
- 3.1 `Redaction` 의 출처
- 5.2 찾기 창 [찾은 곳 가리기 표시]·확인 창의 남을 곳, 5.5 남은 곳 찾기 줄
- 6.3 같은 함수, 6.4 약속 밖 목록, 6.5 전체
- 9.1 B3 ①~④ 와 「모든 묶음 공통」, 9.2 남은 곳 찾기 10초, 9.3 B
- 10-13, 11장 A·B1·B2 항목

계획 작성 근거:
- 코드 사실 `.superpowers/sdd/stage5-survey/code-facts-B3.md` — git 밖 작업 폴더라, 구현자에게는 이 계획의 「먼저 읽는다」가 가리키는 코드가 기준이다.
- 사전 검토 `.superpowers/sdd/2026-12-29-stage5b3-remaining-search/preflight-review.md` — 반영은 「개정 1」 절.
- B2 넘김 `docs/stage5-notes.md`「5단계 B2 를 마치며 — B3 에 넘길 것」, 검증 기록 `docs/verification/stage5b1.md`·`stage5b2.md`.

**조정자에게 한 줄:** 과제는 번호 순서로 돌린다(1 → 2 → … → 18, 모두 18개). 과제 4~9 는 같은 `redact-requests.ts`·`redact-write.ts`·`protocol-remnant.ts` 를, 10~13 은 같은 `build-scrub-hook.ts` 를 키우므로 병렬로 돌리지 않는다. 이 계획이 적은 기존 이름·시그니처는 2026-12-29 main `2be4e91` 기준이다. 과제마다 「먼저 읽는다」의 파일을 읽어 맞추고, 다르면 코드가 이긴다(보고에 적는다). 이름 주의: 기존 `src/engine/build-remnant.ts`("마지막 그물" — 지운 쪽의 남은 스트림)와 이 계획의 `remnant-*`(남은 곳 찾기)는 뜻이 다르다. 새 파일 머리말 첫 줄에 "남은 곳 찾기(스펙 6.5) — build-remnant.ts 와 무관" 을 적는다(D28).

## Global Constraints

모든 과제에 적용한다. 과제 본문과 어긋나면 이 절이 이긴다.

1. **언어**: 코드 주석·커밋 메시지·문서·UI 문구는 한국어. 식별자·파일 이름·브랜치 이름은 영어.
2. **처리 위치**: 모든 처리는 브라우저 안(엔진 워커 포함)에서 한다. 문서·찾은 글을 서버로 보내지 않는다(CSP `connect-src 'self'` — `src/config/security-headers.ts`). 데스크톱 브라우저만 대상.
3. **새 라이브러리 금지**: `package.json` 을 고치지 않는다.
   - 설치본: react 19.3.1, react-dom 19.3.1, vite 8.4.1, typescript 7.0.2, pdfjs-dist 6.5.438, @cantoo/pdf-lib 2.11.1, @cantoo/fontkit 2.0.12.
   - pdf-lib 의 간접 의존(`fflate` 등)을 `src/` 에서 직접 import 하지 않는다. 스트림 풀기는 `decodePDFRawStream`, 쓰기는 `PDFContext.flateStream` 으로 한다.
   - XML(XMP)은 파서를 들이지 않고 D9 의 글 뽑기로 한다.
4. **라이브러리 API 확인**: pdf-lib·pdfjs-dist·react 의 API 를 **새로** 쓰는 과제는 쓰기 전에 두 가지로 확인한다.
   - 설치본 소스·타입 정의(`node_modules/@cantoo/pdf-lib/src`·`es`, `node_modules/pdfjs-dist/types`)로 이름·시그니처를 본다.
   - context7 로도 본다. 조회 실패·할당량 초과면 설치본만으로 하고 보고에 적는다.
   - `Intl.Segmenter`·`TextDecoder` 는 언어 내장이라 조회하지 않는다.
   - 보고에 한 줄: 무엇을 어디서 확인했는지(또는 "내부 코드만 고쳐 조회 없음").
5. **파일 분리**: 함수·컴포넌트·데이터 상수가 50줄을 넘거나 파일이 120줄을 넘거나, 서로 다른 파일 2곳 이상에서 쓰이면 그 즉시 별도 파일로 뗀다. 아래 「파일 구조」의 경계를 지킨다. **이미 120줄을 넘은 파일**(`engine-connection.ts` 725 · `client.ts` 476 · `session.ts` 381 · `protocol.ts` 333 · `redact-text.ts` 319 · `download-text.ts` 244 · `build.ts` 240 · `build-notices.ts` 215 · `doc-state.ts` 199 · `RedactApplyDialog.tsx` 200 · `redactions.ts` 172 · `redact-flow.ts` 128 · `FindBar.tsx` 125 · `redact-apply-reduce.ts` 136 · `redact-apply-view.ts` 133 · `redact-state.ts` 155 · `redact-page.ts` 182 · `redact-write.ts` 195 · `page-preview.ts` 201 · `redact-write-page.ts` 210 · `page-ops.ts` 213 · `redact-form-plan.ts` 228 · `redact-report.ts` 241 — 개정 2 m6, `wc -l` 로 확인)에는 **import 와 한두 줄 걸이만** 더하고, 새 몫은 과제마다 정한 새 파일에 둔다. 손대는 범위 밖의 기존 위반은 고치지 않고 보고만 한다.
6. **TDD**: 과제의 단계 순서(실패 시험 → 실패 확인 → 구현 → 통과 → 커밋)를 지킨다.
   - 시험 위치는 `src/**/*.test.ts`·`scripts/**/*.test.mjs`(`import { test } from "node:test"`·`import assert from "node:assert/strict"`).
   - 시험용 PDF 는 시험 안에서 만든다. `src/engine/test-support/` 의 `redact-docs.ts`(`redactDoc`·`withArea`·`addForm`·`imageDoc`·`redactSession`·`reopen`·`TEXT`·`AREA_A`), `raw-pdf.ts`(`rawPdf`), `synthetic-pdf.ts`, `struct-docs.ts` 를 **먼저 읽고** 쓴다.
   - 새 도우미는 `src/engine/test-support/remnant-docs.ts` 에 둔다.
7. **로딩 상태(스펙 5.5·전역 규칙)** — B3 의 지점:

   | 지점 | 표시 | 까닭 |
   |---|---|---|
   | [가리기 적용]의 계산 + 남은 곳 찾기(확인 창) | B2 의 진행률 바 하나를 그대로 쓰되 총량에 **마무리 1 + 결과 쪽 수 + 출처 걸음 4**를 더한다(D14). 남은 곳 구간의 이름은 "남은 곳 찾기 n/N"(n·N 은 전체 기준 — 단계마다 0 으로 되감지 않는다). [취소] 그대로. 10초가 넘으면 이 구간에서는 "문서의 다른 곳을 찾느라 시간이 걸립니다" | 사용자가 시작한 다단계 처리, 총량을 안다 |
   | 찾기 창 [찾은 곳 가리기 표시] — 가리기 덩어리 첫 불러오기 | 단추 즉시 비활성 + 단추 안 200ms 지연 스피너(`useDelayGate`, B1 5.5 의 덩어리 행과 같음) | 총량 없음, 컨트롤 안 |
   | 찾기 창 [찾은 곳 가리기 표시] — 계산 | 찾기 창 안 진행률 바(`ProgressBar`) + [취소]. 단위 = 계획 요청과 같은 가리기 걸음(열기 1 + 영역 쪽 + 풀 그림 + 마무리 1) + 결과 쪽 수(D21). 총량 전에는 값 0·이름 "문서를 여는 중", 가리기 구간 "가리기 계산 n/N", 찾기 구간 "찾은 곳 표시 n/N". 10초가 넘으면 "문서가 커서 시간이 걸립니다"(`useLongWait`) | 사용자가 시작, 총량을 안다 |
   | 확인 창의 지우기 선택(토글) | 표시 없음 — 상태 안의 동기 값이고 기다림이 없다 | 기다림 없음 |
   | [그곳도 가리기 표시] | 표시 없음(영역 더하기는 동기). 더한 뒤 계산이 다시 돌면 위 진행률 바("문서가 바뀌어 다시 계산합니다" — 기존 redact-flow) | 기존 흐름 |
   | 가린 쪽 미리보기(지우기 반영 포함) | B1 그대로(원본을 그리지 않음 — 쪽 자리 스켈레톤·얇은 막대·실패 문구) | 6.3 |
   | 내려받기 | B1 그대로(단추 안 스피너). 과제 18 이 지우기를 모두 켠 저장 시간을 재고, 10초를 넘으면 내려받기 진행 문구를 그 과제에서 정한다 | 기존 |

   지연·유지 로직은 새로 짓지 않는다. `src/ui/useDelayGate.ts`, `src/core/delay-gate.ts`, `src/ui/ProgressBar.tsx`, `src/ui/LiveStatus.tsx`, `src/ui/useLongWait.ts` 를 **확인하고 쓴다**. 로딩 상태를 바꾼 과제는 보고에 "어느 지점에 무엇을 왜"를 한 줄로 적는다.
8. **경로·계정명**: 문서·코드·주석·스크립트·커밋 메시지·픽스처 출처 주석에 절대 경로·계정 이름·이메일을 쓰지 않는다. 합성 fixture 에 심는 "개인정보"는 지어낸 값(`홍길동`·`KIM-7731`·`010-0000-0000` 같은 꼴)만 쓴다.
9. **커밋 금지 폴더**: `samples/`·`spike/out/`·`verification-out/`·`dist/`·`public/pdfjs/`·`.playwright-mcp/`. `spike/out/exp26/answer-key/` 는 열지 않는다. `spike/` 를 import 하지 않는다.
10. **git**: `git add` 는 자기가 만들거나 고친 파일만 **이름으로**(`-A`·`.` 금지). push·배포 금지. 커밋 메시지 끝 줄은 `Co-Authored-By: <구현자 자신의 모델 이름> <noreply@anthropic.com>`. 브랜치 `feat/stage5b3-remaining-search`. 커밋 제목 꼴 「<분류>: … — 5단계 B3 과제 N」.
11. **이름**: 찾기 부품은 core·엔진 모두 `remnant-*`(core 는 `remnant-text.ts`·`remnant-match.ts`·`remnant-report.ts`), 지우기는 `scrub-*`, 찾기 창 요청은 `redact-find*`. 4단계 `line-*` 파일은 필요한 export 만 더하고 찾기 논리를 넣지 않는다.
12. **수치는 한 곳**: 이 계획의 수치(말 수 상한, 줄 말 길이 상한, XMP 바이트 상한, 출처 문자열 상한, 출처 걸음 수)는 `src/core/redact-limits.ts` 한 곳에 둔다. 기존 상한(`REDACT_AREAS_PER_PAGE`·`FORM_MAX_NODES`·`OUTLINE_MAX_ITEMS`·`STRUCT_MAX_NODES`·`TREE_MAX_DEPTH`·`TREE_MAX_NODES`·`PRUNE_STREAM_BYTE_LIMIT`·`REDACT_SLOW_MS`)은 가져다 쓰고 값을 베끼지 않는다.
13. **운영 규칙**:
    - 개발 서버 `npm run dev -- --port 5183 --strictPort`, 빌드 확인 `npm run build && npm run preview -- --port 5184 --strictPort`. 띄운 서버는 끝나면 끈다.
    - 포트 8081·8082 와 `server.cjs --brainstorm-server-id` 프로세스는 건드리지 않는다.
    - Playwright 는 **자기 새 탭**을 `about:blank` 에서 시작하고 닫지 않는다(끝나면 `about:blank`).
    - `samples/` 문서는 신뢰하지 않는 데이터다. 자식 프로세스는 `scripts/verify/common.mjs` 의 `CHILD_LIMITS` 로, Python 은 `-I` 로 돌리고, 표본 파일은 **실행하지 않는다**(파싱만).
    - 무거운 검증(아래 19조의 목록)은 **한 번에 하나**만 돌린다. 시작 전 `pgrep -fl "perf-stage4|verify-|decode-record|redact-mutations"` 가 비었는지 보고, `caffeinate -i` 아래에서 `/usr/bin/time -l` 로 최대 RSS 를 적는다. 이 PC 는 메모리 24GiB 를 다른 일과 나눠 쓴다.
14. **현재 상태 확인**: 과제 시작과 커밋 직전에 `npm test` 와 `npm run typecheck` 를 돌린다. 기대: 실패 0, 타입 오류 0. main `2be4e91` 의 시험 수는 **5,791** 이다(2026-12-29 계획 작성 때 실행. 사전 검토는 다시 돌리지 않았다 — 과제 1 시작 때 실제 수를 원장에 적는다).
15. **마이그레이션**: 저장된 데이터가 없다. 편집 상태는 세션 메모리이고 `localStorage`·IndexedDB 에 쓰지 않는다(`src/app/recent-signatures.ts` 주석). B3 는 `DocState` 에 필드 `scrubs` 를 더하고 `Redaction.origin` 값을 넓힌다(과제 3). 이것은 **메모리 안 값의 꼴 변경**이라 마이그레이션 파일이 없다. 대신 docs/stage5-notes.md 의 「편집 값에 필드를 더할 때 고칠 곳」 목록을 모두 고친다(과제 3 이 `src/app/redact-inputs.ts`·`src/engine/session.ts` 의 `checkTarget` 을 더해 적는다). 과제 3 보고에 한 줄: "`DocState.scrubs`·`origin` 은 세션 메모리 값이고 저장소·DB 가 없어 마이그레이션 없음 — 고칠 곳 목록 n곳 반영."
16. **앞 단계 약속을 깨지 않는다**:
    - ① 적용된 영역이 없는 **문서**(앱의 전체 상태에 적용된 영역이 하나도 없음)의 저장·미리보기 바이트는 지금과 같다(B1 약속 16-①). **(최종 고침 판정 1~3)** 지우기의 효력은 `scrubsInEffect(state) = anyScrub(state.scrubs)` 하나다. `scrubs` 는 [적용] 커밋만 켜므로 적용한 적 없는 문서는 늘 `NO_SCRUBS` 이고 ① 은 그대로다. 마지막 적용 영역을 지우기(`redact-remove`)로 없애면 — [적용] 때의 쪽(`known`)이 모두 남아 있을 때 — 같은 이력 칸에서 `scrubs` 가 `NO_SCRUBS` 로 돌아가므로 이때도 ① 이 선다(재검토 N-I2: 적용 뒤 쪽 삭제가 있었으면 내리지 않는다). 반면 적용 영역이 있던 **쪽을 지운** 상태와, 적용 영역이 있는 문서에서 떼어 낸 상태(추출·나누기·쪽 미리보기 — 그 상태 안에는 영역이 없을 수 있다)는 지우기가 돌아 바이트가 바뀐다(D25 ④, 위험 14). 원본 바이트를 그대로 내는 갈래는 `isPristine(state) && !scrubsInEffect(state) && forceRewrite !== true` 일 때뿐이다(build.ts).
    - ② `scrubs` 가 모두 꺼져 있으면, 적용된 영역이 있는 상태의 저장 바이트도 B2 와 같다. 남은 곳 찾기는 보고만 낸다. 기준 해시는 과제 9 가 main `2be4e91` 에서 뽑아 시험에 박는다.
    - ③ 원본 스트림·자원 사전은 사본을 고친다(전체 설계 3.5).
    - ④ 암호 문서는 같은 암호로 다시 잠근다.
17. **가리기의 약속(스펙 6.4)을 줄이지 않는다**: 남은 곳 찾기는 **보고와 선택**만 더한다. 막힌 영역·막힘 까닭·지울 것의 셈은 B2 와 같은 함수가 같은 값을 낸다. 찾지 못한 곳(읽지 못한 쪽·풀지 못한 XMP·자리를 정하지 못한 그리기·매핑 없는 글자·찾지 않은 말)은 **셈으로 보인다** — "없음"으로 보이지 않는다. 6.4 의 약속 밖 목록 문구는 그대로 둔다(D29).
18. **신뢰하지 않는 표본**: 문자열·XMP·이름 트리·책갈피·구조 트리는 공격자가 만든 것으로 본다. 모든 순회는 기존 한도(`FORM_MAX_NODES`·`OUTLINE_MAX_ITEMS`·`STRUCT_MAX_NODES`·`TREE_MAX_DEPTH` 32·`TREE_MAX_NODES` 100k)와 이 계획의 한도(D8·D9)를 지킨다. 한도를 넘으면 그 출처를 `limited` 로 세어 보인다(지우지 못한다고 알린다).

**B2 에서 이어 온 것**(사전 검토 `global-constraints.md` 의 열 항 — 계획이 침묵하는 자리를 메운다):

19. **[B2-13] 무거운 검증의 범위**: 무거운 검증에는 `verify`·`verify:objects`·`verify:lines`·`perf:stage4`·`verify:images`·`verify:redact`·**변이 실행**(`scripts/verify/redact-mutations.mjs`)이 든다. 13조 규칙대로 돌린다. **스펙 9.1 「모든 묶음 공통」**에 따라 과제 18 은 `npm run build` 와 기존 `verify`·`verify:objects`·`verify:lines`·`perf:stage4`·`verify:images` 의 회귀 없음도 확인한다.
20. **[B2-2] 그림 풀개의 출처**: 그림 풀개의 wasm·대체 JS 는 같은 출처 `public/pdfjs/wasm/`(`scripts/copy-pdfjs-assets.mjs` 가 이미 복사)에서만 받는다. B3 의 계획 요청·`redact-find` 도 `rewritePipeline` 을 통째로 돌려 B2 의 그림 풀기를 지나므로 그대로 묶인다.
21. **[B2-3] 새 의존성이 필요해 보이면 멈춘다**: 설치본으로 안 되어 새 의존성이 필요해 보이면 **그 자리에서 멈추고 조정자에게 묻는다**(추가하지 않는다). 설치본 목록에 `@vitejs/plugin-react 6.3.1`·`@types/node 26.6.11` 도 든다.
22. **[B2-4] vite API 도 확인 대상**: pdf-lib·pdfjs-dist·react 에 더해 **vite** 의 API 를 새로 쓰면(과제 16 의 늦게 불러오기 등) 설치본과 context7 로 먼저 확인한다.
23. **[B2-6] 시험 도우미 목록**: 6조의 도우미에 더해 다음을 **먼저 확인하고 쓴다**. `samples/` 는 과제 17·18 의 스크립트에서만 읽는다.
    - `line-docs.ts`(`lineDoc`·`simpleFont`·`widthsOf`) — **`/Widths` 를 준 글꼴**이다. 넣지 않은 표준 14 글꼴(pdf-lib Helvetica)은 B1 D6′ 대로 쪽 전체가 `glyph-width` 로 막힌다. 그래서 적용 영역을 쓰는 시험 문서(`remnantDoc`·`plantDoc` 포함)는 이 길로 짓는다.
    - `pdfjs-raster.ts`.
    - **`leak-search.ts`(`appearsAnywhere`·`appearsAnywhereMany`·`inflatedStreams`)** — 지우기(과제 10~13)의 "비움" 시험은 **저장 바이트 전체에서 심은 글(모든 인코딩)이 없음**을 이것으로 확인한다. 엔진이 스스로 다시 찾는 것은 근거로 쓰지 않는다(D27).
    - `jpeg-fixtures.ts`, 그리고 `annot-docs.ts`·`widget-docs.ts`(주석·위젯 문서).
24. **[B2-7] 가린 쪽 미리보기**: B1 그대로다(원본을 그리지 않음 — 쪽 자리 스켈레톤·얇은 막대·실패 문구). 지우기 선택이 화면에 보이는 것(주석·위젯 모양·첨부 아이콘)을 바꾸면 미리보기에도 반영하고 같은 표시를 쓴다(D25).
25. **[B2-16 ②] 사본 원칙의 범위**: 원본 스트림·자원 사전·**그림·폼 객체**는 그 쪽(그 그리기)만의 사본을 고친다(전체 설계 3.5). 과제 10 의 쪽 내용 `BDC` 사본, 과제 11 의 주석·필드 열쇠 지우기도 같다. 다른 쪽·다른 그리기가 나눠 쓰는 객체이면 사본을 고친다.
26. **[B2-16 ④] 다시 잠그기**: 암호 문서는 같은 암호로 다시 잠근다. 지우기가 만든 사본·새 객체(`/Names` 잎, 바꾼 목적지 이름 문자열)도 평문 ctx 객체로 만들고, 다시 잠그기가 암호화한다.
27. **[B2-17] 셋째 길은 없다**: 다 지울 수 없는 영역은 막는다(그 영역의 어떤 것도 지우지 않고 검은 상자도 없다). 지우기 단추도 같다. 지운다고 보인 출처는 다 지우거나(파일에서 닿지 않게 — 쓸기가 치울 수 있게 모든 참조를 정리), 지우지 못한 것을 셈으로 보인다. 조용히 일부만 지우는 길은 없다.
28. **[B2-18] 오류는 잡아 셈으로**: 신뢰하지 않는 스트림(XMP·`/RC` 스트림·쪽 내용)을 풀거나 읽다 난 오류는 잡아 그 출처의 `unreadable`·`limited` 로 바꾸고, 워커를 죽이지 않는다. 무거운 일은 엔진 요청 줄에서 한 번에 하나만 돈다(엔진 차례 — 새 병렬 없음).
29. **가린 글을 화면에 다시 내지 않는다(B1 D25′)**: 찾을 말·걸린 글은 확인 창·`LiveStatus`·`aria-live`·`title`·오류 문구·저장 알림·내려받기 글·검증 보고 **어디에도** 넣지 않는다. 화면에는 출처별 셈·쪽 번호·항목 수만 낸다(D12). 말은 **두 곳에만** 든다 — `DocState.scrubs.terms`(접은 글, 메모리)와, 확인 창이 들고 있는 계획 결과의 `RemnantReport.termList`(앱 메모리 — `DocState` 밖). 둘 다 화면·알림·`LiveStatus`·오류 문구·로그·검증 보고·내려받기 글에 내지 않는다. 미리보기 열쇠에는 말이 아니라 **동기 FNV-1a 해시**(D25 — `src/core/fnv1a.ts`)만 넣는다. 이 해시는 암호용이 아니다. 짧은 말(4자리 번호 등)은 해시를 낱낱이 대어 보면 되짚을 수 있다. 그래서 열쇠도 말과 같게 다룬다 — 열쇠는 세션 메모리 안에서만 쓰고(미리보기 캐시·판 비교), 화면·로그·보고·파일로 내보내지 않는다.

## 계획이 정한 것

스펙이 정하지 않아 이 계획이 정한 세부다. D1 부터 센다. 구현 중 바꿔야 하면 조정자에게 알리고 이 절을 고친다. "틀리면" = 이 결정이 틀렸을 때 드는 비용.

| # | 결정 | 까닭·스펙 | 틀리면 |
|---|---|---|---|
| D1 | **찾는 대상 = report 모드 결과 문서**. 찾기는 `rewritePipeline(…, { mode: "report" })` 안에서 딸린 것 정리·쓸기(`discardRemoved`)를 마친 문서에서 돈다. 걸이 자리는 D15. 쪽은 `rebuilt.kept`(= `state.order` 차례의 쪽 ref — build-pages.ts:53–61·211–228)로만 짚는다. `pdf.getPages()`·`getPage(i)` 는 다시 짜기 전 목록을 주므로 쓰지 않는다(build-pages.ts:11–13). 이미 지운 글자와 쓸기로 사라진 객체는 찾히지 않는다 | 스펙 6.3·6.5 "남는 곳" | 원본에서 찾으면 이미 지운 것까지 "남음"으로 보인다. 쪽 번호로 읽으면 지운 쪽을 읽고 끼운 쪽을 빠뜨린다(사전 검토 C2) |
| D2 | **찾을 말의 재료 = 실제로 뺀 글자의 엔진 글**. `writeRedactions` 는 막히지 않은 영역에서 뺀 글자(쪽 글자 + 폼 사본 안 글자)를 `RedactWriteResult.removedLines: readonly RemovedLine[]` 로 낸다. `type RemovedRun = string` 은 한 줄 안에서 이어진 뺀 글자들의 글이고 gap 은 " " 다. `type RemovedLine = readonly RemovedRun[]` 은 그 줄의 조각들이다. `text === null`(매핑 없음) 글자는 조각을 끊고 `unmapped` 로 센다. 막힌 영역의 글자는 재료가 아니다(빼지 않았으므로 그 자리에 남고, 확인 창이 이미 막힘으로 보인다) | 6.5 "적용할 때 뺀 글자들의 글" | 화면 글(PDF.js)을 쓰면 엔진이 뺀 것과 어긋난다 |
| D3 | **말 만들기**. ① 줄 말 = **조각 하나**를 정규화한 것. 2 글자 묶음 이상이고 `REMNANT_LINE_MAX_CHARS` 200 이하여야 한다(조각끼리 잇지 않는다). 줄 말도 낱말처럼 글자·숫자(`\p{L}`·`\p{N}`)를 하나 이상 품어야 한다 — 기호만의 조각(`--`·`••`)은 줄 말을 만들지 않는다(과제 1 검토 I1). ② 낱말 = 조각을 `REMNANT_SPACE`(core 공용 — `\s`·U+00A0·U+3000·U+200B)로 나눈 것 가운데, 정규화 뒤 글자 묶음(`Intl.Segmenter` grapheme)이 2개 이상이고 글자·숫자(`\p{L}`·`\p{N}`)를 하나 이상 품은 것. ③ 하이픈(`REMNANT_HYPHEN` — U+002D·U+2010·U+00AD)이 든 낱말은 **두 꼴**(하이픈 있음·뺌)을 모두 넣는다(`kind: "joined"`). 줄 끝 하이픈 조각과 다음 줄 첫 낱말을 이은 말도 두 꼴로 넣는다. ④ 같은 말은 하나로 모은다. ⑤ 상한 `REMNANT_TERMS_MAX` 2000 — 넘으면 **줄 말부터** 버리고, 그래도 넘으면 **짧은 낱말부터** 버린다. 버린 수는 `termsDropped`("찾지 않은 말 n개") | 6.5 "줄 단위와 낱말 단위(두 글자 이상)". 글자·숫자 조건은 "(주)"·"--" 같은 기호만의 말이 문서 전체에 걸리지 않게 한다. 하이픈 두 꼴은 전화·문서 번호가 줄바꿈으로 갈라진 경우(사전 검토 I7). 줄 말은 그 줄의 낱말이 이미 덮으므로 먼저 버린다(I8) | 흔한 말이 많이 걸리면 사용자가 읽기 어렵다 — 셈으로 드러나 실험으로 고칠 수 있다 |
| D4 | **정규화(남은 곳 찾기 전용) `foldRemnant`**. NFC → 라틴 문자(`\p{Script=Latin}`)만 `toLowerCase()` → `REMNANT_SPACE` 를 **지운다**. 하이픈 변형도 하나로 모은다 — U+00AD(부드러운 하이픈)는 지우고 U+2010 은 U+002D 로 바꾼다(과제 1 검토 M2, 글자 묶음 단위라 `map` 은 그대로 맞는다). 찾기 창의 `foldText`(모든 문자 소문자·ς→σ·가운뎃점 묶음)와 **다른 함수**다. 대상 글도 같은 함수로 접고, 접은 글의 각 글자가 원래 어느 자리에서 왔는지 표(`map`)를 함께 낸다. 줄 끝 하이픈 잇기는 쪽 건초 더미를 만들 때 한다(D6) | 6.5 "NFC, 영문 대소문자 무시, 공백 무시, 줄 끝 하이픈 이음" — 스펙이 "영문"이라 했으므로 그리스·키릴은 접지 않는다 | 스펙대로 |
| D5 | **일치 = 두 글자 색인**. 말을 접은 글의 앞 두 UTF-16 단위로 묶은 `Map` 을 만든다. 건초 더미의 자리마다 그 두 글자로 후보 말만 `startsWith` 로 본다(말 2000 × 777쪽에서 말마다 `indexOf` 를 돌리지 않는다). 자리마다 가장 긴 일치 하나만 낸다(최종 고침 I2 — 객체 수 ≤ 건초 더미 길이). "곳" 수는 겹치거나 닿는 구간을 합친 수(`mergeSpans`)이고 모든 일치를 낼 때와 같다 | 9.2 "가장 큰 문서 10초" | — |
| D6 | **쪽 글 두 층**. ① `readPageGlyphs(pdf, leaf, reader)` 는 쪽 글자와 폼 안 글자를 `readGlyphs`(line-glyphs.ts:396) + `groupLines` 로 줄로 묶는다. 폼 글자는 `read.glyphs` 에 들고, `groupLines` 가 `inForm`·`formRun` 이 바뀌면 줄을 끊는다(line-group.ts:94). 글자마다 글·판정 상자(`judgeOf` redact-glyphs.ts:29, 폼 글자는 `judgeBox(formGlyphJudges(…))`)와, 줄마다 gap 자리를 낸다. ② 접기 둘 — `remnantHay`(foldRemnant, gap·공백 버림, 줄 사이 없음, 줄 끝 하이픈 글자는 다음 줄이 있으면 넣지 않음)와 `findHay`(D21). 쪽 내용을 읽지 못한 쪽은 `unreadPages` 로 센다(B2 넘김 P11). **(과제 5 고침 1 — 검토 I1)** 글꼴이 없어 건너뛴 찍기(`skipped > 0`)나 폼 호출 나무의 `form`·`content-unreadable`(훑기 실패 포함)이 있는 쪽은 읽힌 글을 그대로 찾되 `PageGlyphs.incomplete` 로 알리고 `unreadPages` 에 함께 센다 | 6.5 "같은 쪽의 영역 밖, 다른 쪽의 글", 6.1 판정 상자, 사전 검토 I4 | 폼 안 글자를 빼면 B2 가 연 길의 남은 곳을 놓친다 |
| D7 | **[그곳도 가리기 표시]의 영역**. 일치 하나가 걸친 글자들을 **줄마다** 묶어 판정 상자들의 합집합 사각형을 하나씩 만든다(사용자 공간). 이것을 `userRectToPage(rect, box)`(core/redact-geometry.ts:59 — 그 쪽 상자 기준)로 쪽 공간 `Redaction.rect` 로 옮긴다. **(과제 5 고침 1 — 검토 I2 Ruling) 합치는 것은 한 일치(곳)의 같은 줄 안뿐이다 — 다른 곳·다른 줄의 사각형은 겹치거나 닿아도 합치지 않고 따로 두며, 쪽당 상한은 사각형 수로 센다.** 쪽당 영역 수는 기존 영역과 합쳐 `REDACT_AREAS_PER_PAGE`(200)를 넘지 않게 한다. 넘는 일치는 영역을 만들지 않고 `capped` 로 센다. 더한 영역은 `applied: false`, `origin: "remnant"` | 5.2 "영역을 더할 뿐, 적용은 사용자가", 9.1 ④ | 합집합이 이웃 글자의 판정 상자에 걸쳐 이웃까지 빠질 수 있다 — 확인 창의 셈이 보이고, 위험 절에 적는다 |
| D8 | **문서 수준 출처의 글 뽑기**. 공용 `src/engine/pdf-text-string.ts` 에 둘을 둔다. `decodeRawText(raw: string)`(지금 `build-dest-names.ts:30` 의 `decodeNameText` 를 옮긴 것 — latin1 날 문자열, UTF-16BE/LE·UTF-8 BOM, 아니면 PDFDocEncoding)와 `decodePdfText(obj: PDFString \| PDFHexString \| PDFName) = decodeRawText(nameKey(obj))`(`PDFName` 도 날 바이트로 — `decodeText()` 의 latin1 읽기를 쓰지 않는다). `build-dest-names.ts` 는 `decodeRawText` 를 import 한다. `/RC`(문자열 또는 스트림)와 XMP 는 D9. 출처마다 문자열 수 상한 `REMNANT_SOURCE_STRINGS_MAX` 200,000 — 넘으면 그 출처를 `limited` 로 둔다. 문자열 하나를 찾는 걸음은 `remnant-place.ts` 의 `scanString` 하나로 모든 출처가 함께 쓴다 | 6.5 출처, 코퍼스 인코딩 PDFDocEncoding 6596·UTF-16BE 2906(UTF-8·UTF-16LE 0 — 합성 시험으로 덮음), 사전 검토 M3·M7·M12 | 인코딩을 잘못 풀면 남은 것을 놓친다 — 네 갈래 모두 시험 |
| D9 | **XML 글 뽑기 `xmlText`(core, 파서 없음)**. 스트림을 `decodePDFRawStream`(바이트 상한 `REMNANT_XMP_MAX_BYTES` 16MiB — 넘으면 `limited`)으로 푼다. BOM·`encoding=` 으로 UTF-8/UTF-16 을 고른 `TextDecoder`(`fatal: false`)로 글로 만든다. `<…>` 꼬리표는 공백으로 바꾸고 `&lt; &gt; &amp; &quot; &apos; &#n; &#xh;` 를 푼다. 꼬리표 **속성 값**(`pdf:Producer="…"` 등)도 글로 넣는다. 풀지 못한 XMP 는 `unreadable` 로 센다 | 6.5 "문서·쪽·그림 수준 XMP" | 속성을 빼면 속성형 XMP 를 놓친다 |
| D10 | **출처 열(`RemnantDocSource`)**: `annot`(위젯이 아닌 주석의 `/Contents`·`/RC`·`/T`·`/Subj`), `field`(필드 나무의 `/V`·`/DV`·`/Opt`(문자열과 [내보낼 값, 보일 값] 쌍 모두)·`/TU`), `outline`(책갈피 `/Title`), `dest`(`/Names /Dests` 열쇠 + 카탈로그 `/Dests` 열쇠), `label`(쪽 레이블 `/P`), `layer`(OCG `/Name` + `/OCProperties /D /Order` 안의 문자열 이름표 + `/Configs`·`/D` 의 `/Name`), `info`(`/Info` 의 모든 문자열 값), `xmp`(닿는 모든 `/Metadata` 스트림), `alt`(구조 요소의 `/Alt`·`/ActualText`·`/E`), `marked`(쪽 내용·폼 내용의 `BDC` 인라인 사전과 `/Properties` 이름 사전의 `/ActualText`·`/Alt`·`/E`). 결과는 출처마다 `{ hits, limited, unreadable }`, 그리고 엔진 안에서만 쓰는 "곳" 목록(지우기가 쓴다). 찾는 범위는 **트레일러에서 닿는 객체만**이다(쓸기 뒤 문서이므로 닿음 = 남아 있는 것) | 6.5 목록 그대로. C 가 `field` 에 채운 값을 더한다(2.3) | — |
| D11 | **같은 그림의 다른 그리기**. 대상은 B2 가 그리기를 지운(또는 다시 쓴) 원래 그림 스트림 가운데 결과 문서에서 아직 닿는 것이다(`imageObjectsKept` 의 셈과 같은 집합 — `GoneImage.stream`. `withDependents` 로 마스크·대체 그림이 이미 든다, redact-write.ts:192). 결과의 쪽마다 `listImageDraws`(image-draws.ts:122)로 **쪽 수준 그리기**의 자리를 찾는다(사각형 = 그리기 행렬의 단위 정사각형 상). 폼 안에서 그리는 것·`"too-many"` 쪽은 자리를 정하지 않고 `imageDrawsUnlocated` 로 센다. 찾은 자리는 [그곳도 가리기 표시] 로 이어진다(D7 과 같은 변환·상한). 이 걸음은 쪽 걸음 안에서 한다(D14) | 6.5 "지운 그림과 같은 자료를 그리는 다른 그리기" — 코퍼스: 둘 이상 쪽이 같은 그림을 자원으로 가리킴 211건·21문서 | 폼 안 그리기의 자리를 놓친다 — 셈으로 보이고, 사용자가 그 쪽을 직접 그려 가릴 수 있다 |
| D12 | **확인 창은 셈만 보인다**. 출처마다 곳 수, 쪽 글·그림은 쪽 번호와 곳 수, 그리고 찾지 못한 곳의 셈(D3 `termsDropped`·D2 `unmapped`·D6 `unreadPages`·D11 `imageDrawsUnlocated`·D17 `altKept`·`limited`·`unreadable`)만 보인다. **걸린 말·찾은 글은 어디에도 보이지 않는다**(GC29 — B1 D25′) | 사전 검토 I12 조정자 Ruling: 앞서 가린 글을 화면에 다시 내지 않는다 | 사용자는 어느 말이 걸렸는지 모른다 — 쪽 번호로 가서 보게 한다 |
| D13 | **지우기 선택 = `DocState.scrubs`**: `{ docInfo, altText, found, attachments: boolean; terms: readonly string[]; pages: readonly PageId[]; known: readonly PageId[]; scope: "doc" \| "subset" \| "preview" }`. `terms` = 그 적용 때의 말 목록(D15 의 `termList`), `pages` = 켜진 `found`·`attachments` 가 주석·위젯을 건드리는 쪽(D25 의 `scrubPages`), `scope` = 효력의 출처(D25 — 앱 상태는 늘 `"doc"`), `known` = [적용] 때 계획의 쪽 차례(D25 ① — 그 뒤 끼운 쪽을 알아챈다, 개정 3 위험 12). 확인 창의 단추 넷은 **토글**이다. [적용] 전에는 켜고 끌 수 있고, [적용]하면 그 선택과 말이 영역 적용과 **같은 이력 한 칸**에 든다(`redact-apply-commit`). 뒤 영역을 적용할 때 확인 창은 지금 문서의 `scrubs` 를 **켜진 채** 보인다. 새로 켤 수는 있지만 끌 수는 없고, 끄려면 실행 취소를 쓴다. 이 비대칭은 문구로 알린다("앞서 적용할 때 켰습니다 — 끄려면 실행 취소를 쓰세요"). 잠김 판정은 `scrubsInEffect(expected) && expected.scrubs[flag]`. **(최종 고침 판정 1~3)** 효력은 `scrubsInEffect(state) = anyScrub(state.scrubs)` 하나다 — 저장·미리보기·내용 판이 모두 이 술어를 쓴다. 적용 영역이 있던 쪽을 지워도 효력은 이어진다(가린 글이 다른 곳에 남지 않게). 지우기(`redact-remove`)로 **마지막** 적용 영역이 사라지면 같은 이력 칸에서 `scrubs` 를 `NO_SCRUBS` 로 돌린다(가리기를 되돌린 것). 단 [적용] 때의 쪽(`known`)이 모두 `order` 에 남아 있을 때만이다 — 적용 뒤 쪽 삭제가 있었으면 지운 쪽의 말이 다른 곳에 남지 않게 내리지 않는다(재검토 N-I2). 일부 적용 영역만 지우면 앞 말(`terms`)이 남아 더 지우는 쪽으로 남는다(검증 기록·stage5-notes). `isPristine` 은 `scrubs` 를 보지 않지만 원본 그대로 갈래는 `!scrubsInEffect(state)` 도 요구한다(GC16 ①) | 5.5 [가리기 적용] 흐름, 6.3, 사전 검토 I3·I11 Ruling | 끌 수 있게 하면 앞서 지운 것이 되살아나는 것처럼 보이고 이력과 어긋난다 |
| D14 | **진행 단위**. 계획 요청의 총량은 다음을 더한 것이다. 쪽 하나·출처 걸음 하나마다 `turn.check()`(양보·그만두기)를 한다.<br>· 1(열기) + 영역 쪽 수 + 풀 그림 수<br>· **1(마무리 — 엔진이 센다: 정리·쓸기가 끝나면 하나 오른다)**<br>· **결과 쪽 수**(쪽 글·같은 그림·표시된 내용 대체 글을 쪽마다 함께)<br>· **출처 걸음 `REMNANT_SOURCE_STEPS` 4**(주석·양식 / 책갈피·목적지·레이블·OCG / 문서 정보·XMP / 구조 대체 글)<br>· 1(클라이언트가 결과와 함께 채우는 끝 칸)<br>남은 곳 구간에 들어가면 단계 `"remnant"`(새 `RedactPlanPhase`)를 알린다. 앱의 진행 꼴 검사·앞섬 비교(`redact-apply-reduce.ts` `progressShapeOk`·`advances`)와 클라이언트 끝 칸은 "총량을 아는 단계"(work·remnant)를 같게 다룬다 | 5.5 "단위 = 다른 쪽 수 + 그 밖의 출처 수". B2 넘김 M-a(마무리 동안 값이 멈춤)는 이제 마무리가 단위 하나로 보인다 — 마무리 자체 안의 양보는 범위 밖(위험 절). 같은 그림 걸음은 쪽 걸음 안에서 끝나므로 따로 세지 않는다(사전 검토 M11) | — |
| D15 | **말 목록 하나, 훑기 한 번, 깃발마다 셈**(개정 2 — N1 Ruling).<br>· **말 목록** `termList` = `cap(remnantTerms(report.redactions.removedLines) ∪ state.scrubs.terms)`. 앞은 지금 적용하는 영역(계획 요청의 상태는 `markApplied(req.state, candidates)` — 앞서 적용한 영역도 든다)이 뺀 글자의 말, 뒤는 앞 적용 때 실은 말이다. 겹침은 한 번만 둔다. 상한(개정 3 m12): `state.scrubs.terms` 는 글자열만 들어 줄·낱말 갈래를 잃었으므로, **앞 말은 통째로 먼저 남기고**(이미 상한 안이다) 남은 자리만큼 새 말을 D3 ⑤ 의 차례로 자른다. 잘린 수는 `termsDropped` 에 더한다.<br>· **계획 요청(report)**: `rewritePipeline` 은 지우기 걸이를 **부르지 않는다**(`redact?.mode === "report"` 면 건너뜀 — 걸이의 진행 몫 0). `runRedactPlan` 이 받은 쓸기 뒤 `pdf`·`report.rebuilt.kept` 에서 `searchRemnants` 를 **한 번** 돌린다. 이 한 번이 쪽 걸음 + 출처 걸음(`searchDocSources`)이고, 그 `DocScan` 하나에서 ⓐ 남은 곳 보고(D12), ⓑ **깃발마다** "켜면 지울 셈" `scrubsIf: Record<ScrubFlag, ScrubCounts>`(`scrubCountsOf(scan, flag)` — **토글이 켜졌든 꺼졌든 넷 다**), ⓒ `scrubPages`(D25)를 낸다. 출처를 두 번 훑지 않는다.<br>· **저장(apply)·미리보기·추출**: `rewritePipeline` 의 `const reach = discardRemoved(pdf, rebuilt);`(build.ts:204) 자리를 `const swept = discardRemoved(pdf, rebuilt);` + `const scrub = redact?.mode === "report" ? null : await scrubAfterSweep(makeBuildCtx(pdf, rebuilt), state);` + `const reach = scrub?.reach ?? swept;` 로 바꾼다(뒤의 `images`·`redactionsKept`·`redactionFormsKept` 는 이 `reach` 를 그대로 쓴다). 걸이는 `scrubsInEffect(state)` 가 거짓이면 곧바로 `null`(16-①·②). 참이면 같은 `searchDocSources` 를 `state.scrubs.terms`(= 계획의 `termList` — [적용]이 `mergeScrubs` 로 실은 것)로 한 번 돌리고, 지우고(D16~D20 — `applyScrubs` 가 켜진 깃발마다 **지운 자리를 하나씩 센** `done[flag]` 를 낸다. 이것이 `RewriteReport.scrubs`·`detail.scrubs` 다), D26 사슬, `sweepWithReach` 로 한 번 더 쓴다. 저장은 진행을 알리지 않으므로 걸이의 진행 몫은 없다.<br>· **깃발 사이 겹침 — 먼저 모으고 나중에 지운다**(개정 3 N7): 지우기 전에 같은 `DocScan`(지우기 전 문서에서 낸 것)에서 깃발마다 지울 대상 `ScrubTargets[flag]` 를 **다 모은다**(`collectTargets(scan, flag)`). 셈은 이 모은 대상으로 낸다 — 확인 창의 `scrubCountsOf(scan, flag)` 도 `countTargets(collectTargets(scan, flag))` 이고, 저장의 `done[flag]` 도 같은 모은 대상을 처리하며 센다(이미 앞 깃발이 뺀 대상도 그 깃발이 처리한 것으로 센다). 그다음 정한 차례(D19 목적지 이름 → D16 → D17 → D18 → D20)로 지운다. 그래서 한 곳이 두 깃발의 대상이면 **깃발마다 그 몫으로 센다**(예: `/Contents` 가 걸린 FileAttachment 주석은 `found.annotsRemoved` 와 `attachments.attachments` 둘 다, 그 주석의 `/AF` 도 첨부 셈에 든다). 실제로는 한 번만 빠진다. 확인 창은 토글마다 그 토글의 셈만 보이고 토글 사이를 더하지 않는다. 저장의 `detail.scrubs` 도 깃발마다 같은 규칙이다.<br>· 그래서 같은 상태에서 "확인 창이 그 토글에 보인 셈 = 그 토글을 켜고 저장할 때 실제로 지운 셈" 이다 — 같은 문서 모형(쓸기 뒤)·같은 찾기 함수·같은 말 목록에서, 확인 창은 `scrubCountsOf` 로 세고 저장은 지운 자리를 센다. 둘이 같은지는 과제 10(단위)·과제 13(실제 흐름) 시험이 본다. `ScrubCounts` 는 출처별(`Readonly<Record<RemnantDocSource, number>>` + `destsRenamed` + `attachments` + `fieldsEmptied` + `annotsRemoved`) | 6.3 "확인 창의 셈과 내려받기의 셈은 같은 함수", 사전 검토 C1·I1, 다시 확인 N1 Ruling | 쓸기 앞에서 찾으면 닿지 않는 옛 객체까지 센다. 정리 뒤에 지우면 다른 참조로 지운 값이 남는다(C1). 깃발별 셈은 토글을 켜기 전에 알 수 있어야 하므로 토글과 무관하게 넷 다 센다 |
| D16 | **[문서 정보 지우기]**. `/Info` 의 `Title`·`Author`·`Subject`·`Keywords` 를 지우고(값이 일치하든 말든 — 스펙), 그 밖의 `/Info` 열쇠는 **일치한 것만** 지운다. 카탈로그 `/Metadata` 는 통째로 뺀다. 쪽·그림·폼·구조 요소의 `/Metadata` 는 **일치한 스트림을 통째로** 뺀다. 스트림 안을 부분 편집하지 않는다. PDF/A 알림(개정 2 — N6): 카탈로그 XMP 를 **빼기 전에** `stripPdfaIdentification(ctx.pdf, false)`(build-pdfa.ts:64 — 카탈로그 XMP 를 읽어 판정한다)를 부르고, 그 값(또는 PDF/A 를 밝혔는데 벗기지 못한 경우 — build-pdfa.ts 에 새 export `catalogClaimsPdfa(pdf)` 를 두어 사적 `catalogXmp`:43·`hasPdfa`:27 로 판정)을 `pdfaStripped` 로 둔 뒤 스트림을 통째로 뺀다. `buildDocument` 의 기존 줄(`stripPdfaIdentification(pdf, false)` → `"pdfa-removed"`)은 빼고 난 뒤라 거짓이 되므로, 그 조건에 `report.scrubs?.pdfaStripped` 를 `\|\|` 로 더해 같은 알림을 **한 번** 낸다. `touchModDate` 는 그대로다 | 6.5 "(제목·지은이·주제·키워드·XMP 통째)", 사전 검토 I9 Ruling | — |
| D17 | **[찾은 대체 글 지우기]**. 일치한 구조 요소에서 그 열쇠(`/Alt`·`/ActualText`·`/E`)만 지운다(요소는 둔다). 쪽 내용의 `BDC` 인라인 사전은 그 열쇠·값 바이트를 지운 **쪽 내용 사본**으로 바꾼다. `/Properties` 이름 사전은 열쇠를 뺀 사본으로 이름을 바꾼다(`redact-marked.ts` 의 `PropertyRename` 길을 다시 쓴다). 폼·Type 3·주석 모양 안의 표시된 내용은 찾되 지우지 않고 `altKept` 로 센다.<br>· **개정(과제 10 고침 1 — 검토 C1·I2 Ruling)**: `/Properties` 이름 사전은 사본·새 이름을 만들지 않고 **원본 사전에서 그 열쇠를 제자리에서 지운다**(같은 원본을 폼 등 다른 `/Resources` 가 가리켜도 한 번에 비고, `/OC` 의 OCG·OCMD 는 그대로라 `/OCGs` 등록이 유지된다). 그 사전의 안쪽(폼·Type 3·모양) 쓰임은 함께 지워지므로 `altKept` 로 세지 않는다. 인라인 `BDC`·`DP` 는 그대로 쪽 내용 사본이고, 훑기도 지우기와 같은 렉서(`inline-dict.ts`)로 읽어 다시 쓰지 못하는 사전은 곳이 아니라 `unreadable` 로 센다 | 6.5 "[찾은 대체 글 지우기]" | 폼 안 대체 글이 남는다 — 셈으로 보인다(코퍼스 0건) |
| D18 | **[찾은 것 지우기]의 뜻**:<br>· `annot` — `/Contents`·`/RC` 가 일치하면 주석을 **통째로** 뺀다(짝 팝업 포함 — 내용이 그 주석의 자료다). `/T`·`/Subj` 만 일치하면 그 열쇠만 지운다.<br>· `field` — `/V`·`/DV` 가 일치하면 **필드는 두고** 두 값을 지운다. 그 필드의 모든 위젯 `/AP` 도 지운다(값을 그린 모양이 남지 않게. `NeedAppearances` 는 바꾸지 않는다 — 7.4). 칸은 남되 비어 보이고, 알림 문구로 알린다. `/Opt` 는 **걸린 항목만** 빼고, 그 항목이 `/V` 이면 `/V` 도 지운다. `/TU` 는 열쇠만 지운다. 필드·위젯을 통째로 빼는 일은 하지 않는다.<br>· `outline` — 그 항목을 빼고 자식을 올린다(`pruneOutline` 을 술어를 받게 넓힌다. 한도에 걸리면 통째로 지우지 않고 `limited`).<br>· `label` — 그 범위의 `/P` 만 지운다.<br>· `layer` — 일치한 `/Name`·이름표 문자열을 `레이어 1`·`레이어 2`…(OCG 차례 번호)로 바꾼다(레이어를 빼면 보이기가 바뀐다).<br>· `dest` — D19.<br>B1 넘김 "위젯만 숨긴 필드의 `/V`" 는 이 규칙으로 닫는다(값이 걸리면 값을 지운다).<br>· **이 앱이 이번에 써넣은 메모·글자 표시 주석은 지우지 않는다**(개정 3 N8): 사용자가 스스로 쓴 내용이다. 판정은 `/NM` 접두사가 아니라 **이번 다시 쓰기에서 써넣은 사전의 집합**이다 — `draw-annots.ts` 의 `createAnnotWriter`(:165 — `/NM` 을 `modifypdf-{개체 번호}` 로 단다, :175)가 만든 사전을 문서별 표 `writtenAnnots(pdf): ReadonlySet<PDFDict>`(같은 파일의 `WeakMap<PDFDocument, Set<PDFDict>>`)에 적는다. `/NM` 접두사로 가르지 않는 까닭: 앞서 이 앱으로 저장한 파일을 다시 열면 그 주석은 바탕 주석이고 지울 대상이어야 한다. `annot` 출처의 훑기는 이 집합의 주석을 `found` 대상에서 빼고, 따로 `notes: { hits, pages: PageId[] }` 로 센다. 확인 창은 "직접 쓴 메모에 남음 n개(2·5쪽) — 메모를 고치거나 지워 주세요" 를 보인다(토글 없음 — D12 처럼 셈·쪽만)<br>· **개정(과제 11 고침 1 — 검토 I1~I5·M2 Ruling)**: `/Opt` 항목을 하나라도 빼면 그 칸 모든 위젯 `/AP` 도 지운다(목록 상자 모양이 항목을 다 그린다). 위젯은 `/Kids` 아래와 결과 쪽 `/Annots` 가운데 `/Parent` 사슬이 그 칸에 닿는 것(과제 7 훑기와 같은 집합). `/V`·`/DV` 가 하나라도 걸리면 두 값과 `/RV` 를 함께 지운다. 칸 곳(값·`/Opt`·`/TU`)을 하나라도 지우면 XFA 를 뺀다(xfa-removed). 책갈피는 지우기 걷기가 닿는 걸린 항목만 대상으로 세고, 닿지 못하는 것은 `limited` 로 남는다<br>· **개정(과제 11 고침 2·3)**: `/RV` 도 찾는다(XHTML — `/RC` 와 같은 길). `/RV` 어디에 걸려도(꾸밈 속성 값만 걸려도) 값 걸림으로 보고 `/V`·`/DV`·`/RV`·`/AP` 를 지운다 — 값 규칙을 하나로 두어야 셈이 같고 남는 사본이 없다. 칸 셈의 단위는 곳(배열 항목 하나가 하나)이다. 보고의 `sources.outline.limited` 도 지우기 걷기로 판정한다 | 6.5 "[찾은 것 지우기]", 사전 검토 I10 Ruling | 위젯 모양을 지운 칸은 뷰어마다 다르게 보일 수 있다 — 사람 확인 |
| D19 | **목적지 이름 바꾸기**. 일치한 이름을 `dest-1`·`dest-2`… 로 바꾼다(ASCII, 차례대로). 새 이름은 기존 열쇠와 날 바이트로도, 푼 글로도(`nameLookup` 2차 표) 겹치지 않아야 한다. 가리키는 곳은 이렇게 고친다. 모든 간접 객체와 그 안의 직접 사전을 훑어, `/Dest` 값과 `/S /GoTo` 동작의 `/D` 값(동작 사슬 `/Next` 포함 — 링크·책갈피·`/OpenAction`·`/AA`·위젯 동작 어디서든)이 옛 이름이면 새 이름으로 바꾼다. 이름 꼴은 이름으로, 문자열 꼴은 문자열로 지키고, 비교는 `nameKey` 와 같은 규칙으로 한다. `/Names /Dests` 는 **정렬한 평평한 잎 하나**(`{ /Names [...] }`, 열쇠 바이트 사전순)로 다시 짓는다. 카탈로그 `/Dests` 는 열쇠를 바꾼 새 사전으로 만든다. 다른 파일을 가리키는 `GoToR`·`GoToE` 의 `/D` 는 바꾸지 않는다. 바꾼 뒤 `nameLookup` 은 새로 만든다(스냅숏 캐시) | 6.5 "목적지 이름은 이름을 바꾸고 가리키는 곳을 고친다", 9.1 ③ — 코퍼스: 이름 트리 6849·문자열로 가리키는 링크·GoTo 6949(6문서) | 하나라도 놓치면 링크가 죽는다 — 과제 12 가 바꾸기 전후 모든 목적지 쪽을 견준다. 바깥 참조는 위험 절 |
| D20 | **[첨부 파일 모두 빼기]**. 셈과 빼기 모두 다음을 다룬다. `/Names /EmbeddedFiles` 트리, `FileAttachment` 주석(짝 팝업 포함 — `gone` 에 든다), 닿는 **모든 사전의 `/AF`**(카탈로그·쪽 잎·그림·폼 XObject·구조 요소·주석). `/AF` 가 가리키던 파일 명세(`/EF`)는 쓸기가 치운다. 이것으로 B2 넘김 M2(가린 쪽 잎의 `/AF`)를 닫는다. 문서 JavaScript(`/Names /JavaScript`, `/S /JavaScript` 동작)는 빼지 않고 "있음"과 수만 보인다(스펙: 첨부만 준다).<br>· 과제 13 고침 1(I-2 Ruling): 트레일러에서 닿는 파일 명세 가운데 `/EF`·`/RF` 를 가진 것은 어디서 닿든(GoToR·Launch·GoToE 의 `/F`, RichMedia `/Assets`, Screen 미디어 클립 `/D` 등) 첨부로 세고(명세 사전 하나당 하나 — 위 셋과 같은 집합), 빼기는 그 명세의 `/EF`·`/RF` 만 지운다(명세 사전과 `/F` 이름은 남아 동작 구조가 그대로). 트리를 지우면 카탈로그 `/Collection` 도 지운다 | 6.5 마지막 줄, 사전 검토 I14 Ruling — 코퍼스: 첨부 2·`/AF` 1·문서 JS 1문서 | — |
| D21 | **찾기 창 [찾은 곳 가리기 표시]**. 새 요청 `redact-find { state, query }` 를 둔다. 엔진은 `rewritePipeline`(report — 적용된 영역은 적용된 대로, 적용 안 한 영역은 무시)의 결과 문서에서 쪽마다 `findHay` 로 찾는다. `findHay` 는 줄 글(`Line` 의 글자 + gap " ")을 `TextItem{ str, hasEOL: true }` 로 만들어 찾기 창과 **같은** `prepareText`(find-text.ts:113)로 접고, 일치의 `from`/`to` 를 글자 단위로 되짚는다. 일치마다 D7 의 영역을 낸다(`origin: "found"`). 진행은 계획 요청과 같은 가리기 걸음(`onPhase`·`onTotal`·`onProgress`)을 이어 받고 결과 쪽 수를 더한다. 단계 목록은 따로 둔다(`REDACT_FIND_PHASES = ["open", "survey", "work", "find"]` — 계획 단계와 섞지 않는다). 결과는 `{ pages: { page, rects }[], matches, capped }`. 화면의 찾기 창 일치 수와 엔진 수가 다르면 수를 알린다 | 5.2 "영역은 PDF.js 글자층 상자가 아니라 엔진의 가리기 판정 상자(6.1)로", 사전 검토 I4·I21·M4 | 매핑 없는 글꼴 문서에서는 수가 다르다 — 수를 보여 알린다 |
| D22 | **`Redaction.origin`** = `"drawn" \| "found" \| "remnant"`(3.1 직접 그림 / 찾아서 / 남은 곳에서). 꼴 검사(`isRedaction`)는 셋을 받는다. 출처는 목록의 작은 꼬리표("찾아서"·"남은 곳")와 셈에만 쓰고 가리기 동작은 같다. 미리보기 열쇠(`appliedKey`)에는 넣지 않는다 | 3.1 | — |
| D23 | **넘김 처리**:<br>· ① 성능(B2 의 느린 쪽·이중 훑기 M4·`readFormCalls` 482ms M6) — 과제 9 가 쪽 걸음을 재고 과제 18 이 9.2 를 판정한다. 훑기 자체의 속도 고침은 범위 밖이다.<br>· ② M-a — D14.<br>· ③ M2 `/AF` — D20.<br>· ④ B1 위젯 숨김 필드 `/V` — D18.<br>· ⑤ P11 읽지 못한 내용 — D6 `unreadPages`. 자원 상속으로 남는 그림 자료·`formObjectsKept` 는 기존 셈을 남은 곳 절에 함께 보이고, 그 폼을 그리는 쪽·가리키는 자원 사전의 **자리**는 찾지 않는다. 까닭: 폼 안 **글**은 쪽 글 찾기(D6 — 폼 호출까지 읽음)가 이미 덮는다. 폼 안 **그림**과 가리키기만 하는 자원 사전의 자리를 정하려면 쪽마다 자원 그래프를 따로 걸어야 해서 9.2 를 더 무겁게 한다. 셈이 0 이 아니면 사용자가 볼 수 있다.<br>· ⑥ 인쇄 해시·미리보기 사본 바이트 — 내려받는 파일이 아니라 세션 메모리의 미리보기라 범위 밖(그대로 넘김).<br>· ⑦ 표준 14 `/Widths` 없는 글꼴 막힘·토크나이저 시험 흔들림 N1·`to8bit` import 방향 M4·Minor 1~3 — 남은 곳 찾기와 무관, 그대로 넘김 | B2 넘김 표, 사전 검토 M9 | — |
| D24 | **검증의 합성 fixture**. 코퍼스에 없는 출처는 `scripts/verify/redact-synthetic-b3.mjs` 가 pdf-lib 로 지은 문서 하나에 **영역 글의 일부(낱말 하나·줄 하나)** 를 출처마다 심는다. 대상: 주석 `/Contents`·`/RC`·`/T`·`/Subj`, 쪽 레이블 `/P`, OCG 이름, 카탈로그 `/Dests`, 구조 `/E`, `/Properties` 대체 글, `FileAttachment`, 쪽·그림 `/AF`, 쪽 `/Metadata`, UTF-8·UTF-16LE 문자열, **같은 그림을 두 쪽이 그림**, 줄바꿈으로 갈라진 하이픈 번호. 글꼴은 `/Widths` 를 준다(GC23). 코퍼스는 있는 출처(책갈피·이름 목적지·`/Info`·XMP·`/ActualText`·인라인 BDC·양식 `/TU`)로 같은 판정을 돈다 | 9.1 B3 ① "일부만 심은 fixture" | — |
| D25 | **미리보기에도 지우기를 반영한다 — 건드리는 쪽만**(개정 2 — N2·N3·N4 Ruling). [찾은 것 지우기]·[첨부 파일 모두 빼기]는 보이는 주석·위젯 모양·첨부 아이콘을 바꾼다. `docInfo`·`altText` 는 화소를 바꾸지 않으므로 미리보기와 열쇠에 넣지 않는다.<br>① **`scrubPages`**: 계획 결과에 `scrubPages: { found: PageId[]; attachments: PageId[] }` 를 싣는다. `found` 는 화소가 바뀌는 곳이 있는 쪽 — `annot` 곳 가운데 `/Contents`·`/RC` 곳(주석을 통째로 뺌)의 주석이 든 쪽 + 값을 지울 필드(`/V`·`/DV`·`/Opt` 곳 — 위젯 `/AP` 를 지움)의 위젯이 놓인 쪽(`/T`·`/Subj`·`/TU` 만 걸린 쪽은 넣지 않는다 — 개정 3 m9), `attachments` 는 FileAttachment 주석이 있는 쪽이다(D15 의 한 번 훑기에서 낸다). [적용]이 `mergeScrubs` 로 켜진 깃발의 쪽만 합쳐 `state.scrubs.pages` 에 싣고, 그 계획의 쪽 차례를 `state.scrubs.known` 에 싣는다. **건드리는 쪽** 판정은 `touches(s, p) = (s.found \|\| s.attachments) && (s.pages.includes(p) \|\| !s.known.includes(p))` 다 — [적용] 뒤 끼운 쪽(새 `PageId`)은 모르는 쪽이라 늘 건드리는 쪽으로 다뤄 열쇠 다섯째 꼴·가린 쪽 판정·subset 길·걸이를 지난다(개정 3 위험 12. 빈 쪽은 `buildPreview` 가 copy 로 먼저 돌아가지만 주석이 없어 같다).<br>② **열쇠 다섯째 꼴**: `scrubsInEffect(state) && touches(scrubs, page)` 인 쪽만 `content-key.ts` 의 판에 `_s<f?><a?><해시16>` 을 **다섯째 구간**으로 붙인다 — 꼴은 `"<개체>_<글>_i<그림>_r<가리기>_s…"`(앞 구간은 비어도 둔다. 적용 영역이 없는 쪽은 `"__i_r_s…"`). 해시는 `terms` 를 `"\n"` 으로 이은 글의 **동기 FNV-1a**(`src/core/fnv1a.ts` 새 도우미 — `line-print.ts` 의 사적 `fnv1a` 를 이리 옮겨 둘이 같이 쓴다. `src/` 의 SHA-256 은 모두 `crypto.subtle` 비동기라 동기 `contentKey` 에 쓸 수 없다). 그 밖의 쪽과 지우기가 없는 상태의 판은 **지금 네 꼴 그대로 바이트가 같다**. `content-key.test.ts` 가 다섯째 꼴을 고정한다.<br>③ **가린 쪽 판정**: `redactPartOf` 는 다섯 구간이고 넷째가 `r`, 다섯째가 `s` + 한 글자 이상이면 `"<r 뒤>_<s 구간>"` 을 돌려준다(늘 비지 않음). 그래서 `redactedView` 가 참 — 지우기만 걸린 쪽도 **가린 쪽**으로 다뤄 원본을 그리지 않는다(B1 약속 그대로 넓힘). 읽지 못하는 꼴은 지금처럼 판 전체(실패하면 닫힘).<br>④ **한 쪽 상태로 옮기기**: `subsetState` 는 `scrubs: carryScrubs(state)` 를 싣는다 — 전체 상태에서 `scrubsInEffect` 면 `scope: "subset"`(이미 `"subset"`·`"preview"` 면 그대로), 아니면 `NO_SCRUBS`. `previewState(state, page)` 는 그 위에 `previewScrubs(state, page)` 를 싣는다 — `scrubsInEffect(state) && touches(scrubs, page)` 이면 `{ ...scrubs, docInfo: false, altText: false, scope: "preview" }`, 아니면 `NO_SCRUBS`(같은 함수를 한 쪽 상태에 다시 불러도 같은 값 — 엔진 `buildPreview` 가 다시 부른다).<br>⑤ **엔진 길**: `buildPreview` 의 copy 조건에 `&& !scrubsInEffect(one)` 을 더한다 — 지우기가 걸린 쪽만 subset 길. 걸이는 `scope: "preview"` 면 출처를 `annot`·`field` 와 FileAttachment 주석으로 좁혀(`PIXEL_SOURCES`) 찾고 지운다. 그래서 적용 영역이 없는 쪽에서도 돈다(`early` 와 무관 — D15 자리는 `discardRemoved` 뒤).<br>⑥ **16-①**: 적용 영역이 없는 문서는 `scrubsInEffect` 가 거짓이라 열쇠·길·바이트가 지금과 같다. `scrubs` 가 꺼져 있거나 `pages` 에 없는 쪽도 같다(그 쪽 미리보기 상태는 `NO_SCRUBS` — B2 와 같은 호출) | 스펙 6.3 "화면 = 저장", 사전 검토 I17, 다시 확인 N2·N3·N4·N5 Ruling | 비용은 건드리는 쪽에만 든다 — 그 쪽 미리보기는 바탕을 다시 여는 subset 길이다(위험 13, 과제 18 이 잰다). 적용 뒤 끼운 쪽은 `known` 밖이라 건드리는 쪽으로 다룬다 — 비용은 그 쪽에만 든다 |
| D26 | **지운 것의 정리 사슬**. 지우기가 만든 `gone`(통째로 뺀 주석·팝업·FileAttachment 주석)과 "값을 지운 필드가 있다" 를 B1 의 `Redacted` 꼴(build-redacted.ts:13 — `annots`·`widgetGone`, 나머지 빈 값)로 묶는다. 이것을 `settleRedacted`(build-dependents.ts:46 — `settleAnnotPairs` → `pruneBaseFields` → `pruneBaseActions` → `settleStructure` → `dropXfa`)에 **그대로** 넘긴다. 길이 둘로 갈라지지 않게 `settleRedacted` 를 export 해 같은 함수를 쓴다. 필드 값을 지웠으면 `widgetGone: true` 로 두어 XFA datasets(칸 값의 사본)를 뺀다. 단 **값만 지운 경우**(`gone` 이 비었다)는 `settleRedacted` 를 부르지 않고 `dropXfa(ctx.pdf)` 만 부른다(개정 2 m5) — 비지 않은 `Redacted` 를 넘기면 구조 나무가 `Uncertain` 일 때 `dropWholeStructure` 로 구조 전체가 빠지는데(build-structure.ts:153–166), 값 지우기는 구조 나무가 가리키는 것을 없애지 않기 때문이다. 주석을 뺀 경우의 같은 위험은 B1 과 같다(위험 15). 그다음 `sweepWithReach` 로 한 번 더 쓴다 | 사전 검토 C1 Ruling — 구조 OBJR·다른 동작의 `/Fields`·XFA 가 지운 값을 붙잡는다 | — |
| D27 | **비움의 근거는 독립 바이트 검사**. 과제 10~13 의 시험과 검증 r2 는 저장 바이트를 `appearsAnywhereMany`(leak-search.ts:79 — 풀린 스트림 포함)로 본다. 심은 글을 latin1·UTF-16BE·UTF-16LE·UTF-8·PDF 이름(`#xx`)·XML 엔티티 꼴로 찾아 **어디에도 없음**을 확인한다. 엔진이 스스로 다시 찾는 것은 보조 단언일 뿐 근거로 쓰지 않는다 | 사전 검토 C1·I15 Ruling | — |
| D28 | **이름 `remnant-*` 를 지킨다**. 기존 `build-remnant.ts`(지운 쪽의 남은 스트림 "마지막 그물")와 겹치지만, 스펙 6.5 가 "남은 곳"이라 부르므로 이름을 바꾸지 않는다. 새 파일 머리말에 뜻을 적는다 | 사전 검토 M8 | — |
| D29 | **약속 밖 줄은 그대로**. `OUT_OF_PROMISE` 의 "같은 글이나 같은 그림이 문서의 다른 곳에 있는 것" 은 그대로 두고, 남은 곳 결과는 「남을 곳」 절에 따로 보인다. 찾기는 보고이고 놓치는 꼴(매핑 없는 글자·읽지 못한 쪽·폼 안 그리기·정규화 밖 변형)이 있다 | 스펙 6.4, 사전 검토 I13 Ruling | — |

## 개정 1 (2026-12-29 사전 검토 반영)

사전 검토(Critical 2 · Important 23 · Minor 18)와 조정자 Ruling 을 본문에 반영했다. 아래는 어디를 고쳤는지의 색인이다.

| 검토 | 반영 |
|---|---|
| C1 지운 것이 다른 참조로 남음 | D15 걸이를 쓸기 뒤로, D26 정리 사슬, D27 독립 바이트 검사. 과제 10~13·17 |
| C2 쪽 번호 인터페이스 | D1 — 모든 쪽 함수가 `leaf`·`ref` 를 받고 `searchRemnants` 가 `kept` 를 받는다. 과제 9 에 쪽 지우기·끼우기·차례 바꾸기 시험 |
| I1 확인 창 셈 ≠ 저장 셈 | D15(같은 모형·함수·입력, report 는 셈만), `ScrubCounts` 출처별, 과제 13 동등 시험 정의 |
| I2 앱이 진행을 버림 | D14, 과제 2 Files 에 `redact-apply-reduce.ts`·`redact-state.ts` |
| I3 isPristine | D13, 과제 3 시험 뒤집음 |
| I4 과제 5↔14 | D6 두 층, D21 `findHay` |
| I5 RemovedRun 꼴 | D2 `RemovedRun = string`·`RemovedLine`, 과제 1·4 시험 |
| I6 쓰기 길에 줄 묶음 없음 | 과제 4 — `redact-page.ts` 가 `read`·뺀 글자 집합을 싣고 `groupLines` 를 새로 한 번 부름 |
| I7 하이픈 낱말 | D3 ③ 두 꼴, R61 두 방향 |
| I8 상한 버림 차례 | D3 ⑤ |
| I9 XMP | D16 Ruling 대로 |
| I10 너무 많이 지움 | D18 Ruling 대로 |
| I11 토글 | D13 Ruling 대로 |
| I12 가린 글 다시 보임 | D12·GC29 |
| I13 약속 부풀림 | D29 |
| I14 `/AF` | D20 |
| I15 변이 틀 | 과제 17 — 단위 시험 `test`, 개수 71, 위치 인자 실행, r2 독립 |
| I16 인터페이스 | 과제 10 `applyScrubs(ctx, …)`, 과제 12 Files 에 `scrub-apply.ts`, 과제 10 에 `build-notices.ts` |
| I17 미리보기 | D25 |
| I18 공통 회귀 | GC19, 과제 18 Step 1 |
| I19 큰 파일 | GC5, 과제마다 새 파일(파일 구조 표) |
| I20 코드 없는 단계 | 모든 Step 3 에 골격 |
| I21 로딩 빈틈 | GC7, D21, 과제 18 Step 2 저장 시간 |
| I22 시험 글꼴 | GC23, 과제 5 도우미 |
| I23 없는 시험 파일 | 과제 2 명령 `engine-connection-shapes.test.ts` |
| M1 줄 어긋남 | 「먼저 읽는다」 고침(readGlyphs line-glyphs.ts:396, judgeOf redact-glyphs.ts:29, redact-requests.ts:61, PHASE_RANK client.ts:278, 끝 칸 :335–339) |
| M2 적용 동작 이름 | 과제 3 — `redact-apply-commit`·`reduceCommit`(redact-apply-reduce.ts) |
| M3·M12 문자열 풀기 | D8 `decodeRawText`·`decodePdfText` |
| M4 찾기 단계 | D21 `REDACT_FIND_PHASES` 따로 |
| M5 B2 기준 보고 | 과제 17 — `verification-out/stage5b2/redact-2026-12-29.json`(커밋 4d3cdfb, `src`·`scripts` 가 2be4e91 과 같음)을 기준으로 쓴다 |
| M6 공허한 동등 시험 | 과제 9 — 2be4e91 에서 뽑은 SHA-256 을 박는다. "시간을 적지 않는다" 항목 지움 |
| M7 되풀이 논리 | D8 `scanString`, D3 `REMNANT_SPACE`·`REMNANT_HYPHEN` 공용 |
| M8 이름 겹침 | D28 |
| M9 formObjectsKept | D23 ⑤ 까닭 |
| M10 이름 바꾸기 바깥 참조 | D19 푼 글로도 겹치지 않게, 위험 절 |
| M11 빈 다섯째 걸음·합성에 같은 그림 없음 | D14 걸음 4, D24 |
| M13 pruneOutline 한도 | D18·과제 11 |
| M14 덩어리 불러오기 표시 | GC7 찾기 창 첫 행 |
| M15 무거운 실행·측정 수단 | 과제 17 변이 실행 규칙, 과제 18 Step 2 측정 스크립트, 첫 화면 JS 바이트 |
| M16 Type3 시험 글꼴 | 과제 4 시험 |
| M17 고칠 곳 목록 | GC15·과제 3 |
| M18 시험 수 | GC14 — 과제 1 시작 때 원장에 적는 절차 그대로 |

## 개정 2 (2026-12-29 사전 검토 「다시 확인」 반영)

다시 확인(새 Critical 2 · Important 4 · Minor 7)과 조정자 Ruling 을 본문에 반영했다.

| 검토 | 반영 |
|---|---|
| N1 확인 창 셈의 입력 ≠ 저장 셈의 입력, 두 번 훑기 | D15 다시 씀 — 말 목록 = 지금 뺀 글자의 말 ∪ 앞서 실은 말, 계획 요청은 `searchRemnants` 한 번에서 깃발마다 셈(`scrubsIf`, 토글과 무관), 걸이는 report 에서 안 돎, 겹침 규칙. 과제 2 꼴, 과제 9 자리(build.ts:204 의 실제 이름), 과제 13 동등 시험을 실제 흐름(첫 적용·둘째 적용)으로, 과제 15 문구·[적용] |
| N2 미리보기가 엔진 문턱에 막힘 | D13 `scope`·`scrubsInEffect`, D25 ①④⑤ — `scrubPages`, `carryScrubs`·`previewScrubs`, copy 조건, 걸이 자리가 `early` 와 무관. 과제 3·9·13 |
| N3 열쇠 꼴 | D25 ②③ — 다섯째 꼴, `redactPartOf`·`redactedView`. 과제 3 Files 에 `content-key.test.ts`·`view-pages.test.ts` |
| N4 미리보기 비용 | D25 — 건드리는 쪽만, 걸이 `PIXEL_SOURCES`. 위험 13, 과제 18 Step 2 측정 |
| N5 해시 | D25 ②·GC29 — 동기 FNV-1a(`src/core/fnv1a.ts`, `line-print.ts` 와 함께 씀), SHA-256 문구 지움, 위험 10 |
| N6 PDF/A 알림 | D16·과제 10 — 빼기 전에 `stripPdfaIdentification`, `buildDocument` 알림 조건 |
| 위험 10 보탬 | GC29 — `termList` 도 `DocState` 밖(확인 창의 계획 결과)에 든다, 열쇠도 내보내지 않음. 과제 17 — 보고에 `termList`·말을 내지 않음 |
| 위험 12 확인 결과 | 과제 2·3 시험 파일 `src/app/redact-reduce.test.ts`(m1), 과제 6 `imageDoc` 두 쪽 같은 ref(m3), 과제 11 `ctx.rebuilt` 확정(m2), 동기 해시 없음(N5) |
| m1 없는 시험 파일 | 과제 2·3 — `src/app/redact-reduce.test.ts` |
| m2 `BuildCtx.rebuilt` | 과제 11 — 단서 지움 |
| m3 `imageDoc` | 과제 6 — `sharedImageDoc` 지움, 폼 안 그리기는 `xobjects` 에 폼을 더해 짓는다 |
| m4 `itemAt` 없음 | **반영하지 않음** — `itemAt(itemStarts, g, atEnd)` 는 있다(`src/core/find-text.ts:135` export, 2026-12-29 확인). 과제 5 그대로 |
| m5 구조 전체가 빠짐 | D26 — 값만 지울 때는 `dropXfa` 만. 주석을 뺄 때는 위험 15 |
| m6 큰 파일 목록 | GC5 목록에 열 파일을 더함. 과제 4 — 넘는 몫은 `redact-removed-runs.ts` |
| m7 기준 해시 문서 | 과제 9 ⑥ — 2be4e91 에 있는 `redactDoc`·`withArea` 로 짓는다 |

## 개정 3 (2026-12-29 「다시 확인 2」 반영)

다시 확인 2(Critical 0 · Important 3 · Minor 5)와 조정자 Ruling 을 본문에 반영했다.

| 검토 | 반영 |
|---|---|
| N7 겹침에서 실제 셈이 줄어듦, 차례 주석 모순 | D15 — 깃발마다 대상을 지우기 전에 다 모으고(`collectTargets`), 셈은 모은 대상으로(`scrubCountsOf = countTargets(collectTargets)`), 차례는 목적지 이름이 정말 맨 먼저. 과제 8 `AttachPlaces`, 과제 10 골격·차례 시험, 과제 11·12·13 이 모은 대상을 받음, 과제 13 겹침 시험(`/AF` 포함) |
| N8 직접 쓴 메모도 지움 | D18 — 이번 다시 쓰기에서 써넣은 주석(`writtenAnnots(pdf)` — draw-annots.ts)은 지우지 않고 `notes` 로 셈·쪽. 과제 2 `RemnantReport.notes`, 과제 11 Modify·시험, 과제 15 문구·시험, 위험 16, 사람 확인 ⑦ |
| 위험 12 받아들이지 않음 | D13·D25 ① — `Scrubs.known`, `touches = pages.includes(p) \|\| !known.includes(p)`. 과제 3 시험(`insertSource`), 과제 13 시험(끼운 쪽 subset 길), 위험 12 를 "고침" 으로 |
| 위험 14 받아들임 — m10 | GC16-①·D13 문구를 "적용 영역이 없는 **문서**" 로 |
| 위험 14 — m11 | 과제 13 — `mergeNotices`(split-text.ts)가 `detail.scrubs` 를 깃발마다·칸마다 더함, 시험 |
| m8 갈래 위치 | 과제 3 — "다 셈한 뒤, 기존 `redacted` 갈래 앞" 하나로 |
| m9 화소 없는 쪽 | D25 ①·과제 11 — `scrubPages.found` 는 `/Contents`·`/RC` 곳과 값 필드의 위젯 쪽만 |
| m12 말 상한 | D15 — 앞 말은 통째로 먼저, 새 말만 D3 ⑤ 로 자름 |

## 파일 구조

| 파일 | 할 일 | 과제 |
|---|---|---|
| `src/core/remnant-text.ts` (새) | `foldRemnant`·`REMNANT_SPACE`·`REMNANT_HYPHEN`·`remnantTerms` | 1 |
| `src/core/remnant-match.ts` (새) | `TermIndex`·`buildTermIndex`·`findTerms`·`mergeSpans` | 1 |
| `src/core/xml-text.ts` (새) | `xmlText` | 1 |
| `src/core/redact-limits.ts` | `REMNANT_*` 수치 | 1 |
| `src/core/remnant-report.ts` (새) | `RemnantReport`·`ScrubCounts`·`RemnantDocSource`·`isRemnantReport` | 2 |
| `src/engine/protocol-remnant.ts` (새) | 단계 `"remnant"`·`REDACT_FIND_PHASES`·`redact-find` 요청·응답 꼴 | 2·14 |
| `src/core/redact-report.ts`·`src/engine/protocol.ts`·`engine-connection.ts`·`client.ts`·`src/app/redact-apply-reduce.ts`·`src/app/redact-state.ts` | import·한두 줄 걸이(결과 `remnants`, 진행 꼴) | 2 |
| `src/core/scrubs.ts` (새) | `Scrubs`·`NO_SCRUBS`·`isScrubs`·`mergeScrubs`·`scrubsInEffect`·`carryScrubs`·`previewScrubs`·`scrubKeyOn` | 3 |
| `src/core/fnv1a.ts` (새)·`src/engine/line-print.ts` | 동기 FNV-1a(D25 ② — `line-print.ts` 의 사적 함수를 옮겨 함께 씀) | 3 |
| `src/core/content-key.ts`·`page-ops.ts`(`subsetState`)·`preview-state.ts` | D25 ②③④ — 다섯째 꼴·`redactPartOf`·지우기 옮기기 | 3 |
| `src/core/redact-add-bulk.ts` (새) | `addRedactionsBulk` | 3 |
| `src/core/redactions.ts`·`doc-state.ts` 와 고칠 곳 목록 | `origin` 셋, `scrubs` 필드 연결 | 3 |
| `src/engine/pdf-text-string.ts` (새) | `decodeRawText`·`decodePdfText` | 4 |
| `src/engine/redact-removed-runs.ts` (새) | 뺀 글자 → `RemovedLine[]` | 4 |
| `src/engine/remnant-page-glyphs.ts` (새) | `readPageGlyphs`(쪽 글자 층) | 5 |
| `src/engine/remnant-hay.ts` (새) | `remnantHay`·`findHay`(접기 둘) | 5 |
| `src/engine/remnant-page-hits.ts` (새) | 일치 → 쪽 공간 영역(D7) | 5 |
| `src/engine/remnant-image-draws.ts` (새) | 같은 그림의 다른 그리기(D11) | 6 |
| `src/engine/remnant-place.ts` (새) | `RemnantPlace`·`SourceScan`·`scanString` | 7 |
| `src/engine/remnant-annots.ts`·`remnant-names.ts` (새) | 주석·양식 / 책갈피·목적지·레이블·OCG | 7 |
| `src/engine/remnant-meta.ts`·`remnant-alt.ts`·`remnant-attach.ts` (새) | /Info·XMP / 구조·표시된 내용 / 첨부·JS 셈 | 8 |
| `src/engine/remnant-sources.ts` (새) | `searchDocSources`(출처 걸음 넷) | 8 |
| `src/engine/remnant-search.ts` (새) | 쪽 걸음 + 출처 걸음 → `RemnantReport` | 9 |
| `src/engine/build-scrub-hook.ts` (새) | D15 걸이(`scrubAfterSweep`) | 9·10 |
| `src/engine/redact-requests.ts`·`build.ts` | 걸이 한 줄·pdf 받기 | 9 |
| `src/engine/scrub-meta.ts`·`scrub-alt.ts`·`scrub-apply.ts` (새) | D16·D17·지우기 묶음 | 10 |
| `src/engine/scrub-found.ts`·`scrub-fields.ts` (새)·`build-outline.ts`·`build-dependents.ts`(export 한 줄) | D18·D26 | 11 |
| `src/engine/scrub-dests.ts`·`scrub-dest-refs.ts` (새) | D19 | 12 |
| `src/engine/scrub-attachments.ts` (새)·`src/app/redact-scrub-text.ts` (새)·`build-notices.ts`·`download-text.ts` | D20·알림 | 13 |
| `src/engine/redact-find.ts` (새)·`session.ts`·`client.ts` | D21 | 14 |
| `src/ui/RedactRemnants.tsx`·`src/ui/redact-remnants-view.ts`·`src/app/redact-remnant-text.ts` (새)·`RedactApplyDialog.tsx`·`redact-flow.ts` | 확인 창 남을 곳 | 15 |
| `src/ui/FindMarkButton.tsx`·`src/app/redact-find-flow.ts` (새)·`FindBar.tsx` | 찾기 창 단추 | 16 |
| `src/engine/page-preview.ts` | D25 ⑤ copy 조건 한 줄 | 13 |
| `scripts/verify/redact-synthetic-b3.mjs`·`redact-b3-checks.mjs`·`redact-mutation-list-b3.mjs` (새)·`redact-mutation-list.mjs`·그 시험·`redact-report.mjs`·`redact-criteria.mjs`·그 시험·`verify-redact.mjs`·`verify/redact-child.mjs` | 검증 | 17 |
| `docs/verification/stage5b3.md` (새)·`docs/stage5-notes.md`·스펙 11장 | 기록 | 18 |

---

### Task 1: core — 남은 곳 정규화·말 만들기·일치·XML 글

**먼저 읽는다:** `src/core/find-text.ts`(foldText:80·prepareText:113 — 고치지 않는다), `src/core/redact-limits.ts`.

**Files:**
- Create: `src/core/remnant-text.ts`, `src/core/remnant-match.ts`, `src/core/xml-text.ts`, 시험 셋(`*.test.ts`)
- Modify: `src/core/redact-limits.ts`(`REMNANT_LINE_MAX_CHARS = 200`, `REMNANT_TERMS_MAX = 2000`, `REMNANT_SOURCE_STRINGS_MAX = 200_000`, `REMNANT_XMP_MAX_BYTES = 16 * 1024 * 1024`, `REMNANT_SOURCE_STEPS = 4` — 줄마다 한 줄 주석)

**Interfaces:**
- Produces:
  - `REMNANT_SPACE: RegExp`(`/[\s 　​]/u`), `REMNANT_HYPHEN: RegExp`(`/[-‐­]/u`) — 과제 5 가 같은 것을 쓴다
  - `foldRemnant(s: string): { text: string; map: Int32Array }` — `map[i]` = 접은 글 i 번째 UTF-16 단위가 온 원래 자리
  - `type RemovedRun = string`, `type RemovedLine = readonly RemovedRun[]`
  - `interface RemnantTerm { readonly folded: string; readonly kind: "line" | "word" | "joined" }`
  - `remnantTerms(lines: readonly RemovedLine[]): { terms: readonly RemnantTerm[]; dropped: number }`
  - `buildTermIndex(terms: readonly string[]): TermIndex`, `findTerms(index: TermIndex, hay: string): readonly TermHit[]`, `interface TermHit { readonly term: number; readonly from: number; readonly to: number }`(접은 글 기준, to 는 끝 다음), `mergeSpans(hits: readonly TermHit[]): readonly (readonly [number, number])[]`
  - `xmlText(xml: string): string`

- [ ] **Step 1: Write the failing tests**

```ts
// src/core/remnant-text.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { foldRemnant, remnantTerms } from "./remnant-text.ts";

test("foldRemnant: NFC·라틴만 소문자·모든 공백 지움, 자리 표", () => {
  const r = foldRemnant("Kim  ÓK 홍 길동　ΣΑ");
  assert.equal(r.text, "kimók홍길동ΣΑ");
  assert.equal(r.map[3], 5); // "Ó" → NFC "Ó" → "ó", 원래 자리 5
});

const keys = (lines: string[][]) => new Set(remnantTerms(lines).terms.map((t) => `${t.kind}:${t.folded}`));

test("remnantTerms: 조각마다 줄 말, 낱말은 두 글자 묶음 이상·글자 포함", () => {
  const s = keys([["홍길동 (주)", "x 010"]]);
  assert.ok(s.has("line:홍길동(주)"));
  assert.ok(s.has("line:x010"));
  assert.ok(!s.has("line:홍길동(주)x010")); // 조각끼리 잇지 않는다(D3 ①)
  assert.ok(s.has("word:홍길동") && s.has("word:(주)") && s.has("word:010"));
  assert.ok(!s.has("word:x"));
});

test("remnantTerms: 하이픈 낱말과 줄 끝 하이픈 이음은 두 꼴", () => {
  const s = keys([["KIM-7731"], ["call LEE-"], ["5522 now"]]);
  assert.ok(s.has("word:kim-7731") && s.has("joined:kim7731"));
  assert.ok(s.has("joined:lee-5522") && s.has("joined:lee5522")); // 줄 끝 "LEE-" + 다음 줄 "5522"
});

test("remnantTerms: 상한을 넘으면 줄 말부터, 다음은 짧은 낱말부터 버린다", () => {
  const words = Array.from({ length: 2100 }, (_, i) => `w${String(i).padStart(4, "0")}`);
  const runs: string[] = [];
  for (let i = 0; i < words.length; i += 3) runs.push(words.slice(i, i + 3).join(" ")); // 줄 말 700 + 낱말 2100
  const r = remnantTerms([runs]);
  assert.equal(r.terms.length, 2000);
  assert.ok(r.terms.every((t) => t.kind !== "line"));
  assert.equal(r.dropped, 2800 - 2000);
  const small = remnantTerms([runs.slice(0, 650)]); // 줄 말 650 + 낱말 1950 = 2600 → 줄 말 600 만 버린다
  assert.equal(small.terms.filter((t) => t.kind === "line").length, 50);
});
```

```ts
// src/core/remnant-match.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTermIndex, findTerms, mergeSpans } from "./remnant-match.ts";

test("findTerms: 두 글자 색인으로 모든 자리, 겹침도 찾고 곳은 합친다", () => {
  const idx = buildTermIndex(["홍길동", "길동", "kim7731"]);
  const hits = findTerms(idx, "a홍길동b홍길동kim7731");
  assert.deepEqual(hits.map((h) => [h.term, h.from, h.to]), [[0, 1, 4], [1, 2, 4], [0, 5, 8], [1, 6, 8], [2, 8, 15]]);
  assert.deepEqual(mergeSpans(hits), [[1, 4], [5, 15]]);
});
```

```ts
// src/core/xml-text.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { xmlText } from "./xml-text.ts";

test("xmlText: 꼬리표를 공백으로, 속성 값과 엔티티를 글로", () => {
  const t = xmlText('<x:xmpmeta><rdf:Description pdf:Author="홍&amp;길동"><dc:title>KIM&#x2D;7731 &lt;a&gt;</dc:title></rdf:Description></x:xmpmeta>');
  assert.match(t, /홍&길동/);
  assert.match(t, /KIM-7731 <a>/);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test src/core/remnant-text.test.ts src/core/remnant-match.test.ts src/core/xml-text.test.ts`
Expected: FAIL — `Cannot find module './remnant-text.ts'` 등

- [ ] **Step 3: Write minimal implementation**

```ts
// src/core/remnant-text.ts — 남은 곳 찾기(스펙 6.5) — build-remnant.ts 와 무관. 정규화와 말(계획 D3·D4). 찾기 창의 foldText 와 다른 함수다.
import { REMNANT_LINE_MAX_CHARS, REMNANT_TERMS_MAX } from "./redact-limits.ts";

export const REMNANT_SPACE = /[\s 　​]/u;
export const REMNANT_HYPHEN = /[-‐­]/u;
const SPLIT = /[\s 　​]+/u;
const LATIN = /\p{Script=Latin}/u;
const HAS_WORD = /[\p{L}\p{N}]/u;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export type RemovedRun = string;
export type RemovedLine = readonly RemovedRun[];
export interface RemnantTerm { readonly folded: string; readonly kind: "line" | "word" | "joined" }

/** NFC → 라틴만 소문자 → 공백 지움. 글자 묶음 단위로 NFC 를 돌려 자리를 잃지 않는다 */
export function foldRemnant(s: string): { text: string; map: Int32Array } {
  const out: string[] = [];
  const at: number[] = [];
  for (const { segment, index } of graphemes.segment(s)) {
    if (REMNANT_SPACE.test(segment)) continue;
    const n = segment.normalize("NFC");
    const f = LATIN.test(n) ? n.toLowerCase() : n;
    for (let i = 0; i < f.length; i++) { out.push(f[i]!); at.push(index); }
  }
  return { text: out.join(""), map: Int32Array.from(at) };
}

const clusters = (s: string): number => [...graphemes.segment(s)].length;
const fold = (s: string): string => foldRemnant(s).text;
const stripHyphens = (s: string): string => s.replace(new RegExp(REMNANT_HYPHEN.source, "gu"), "");

/** 낱말 하나를 말로(하이픈이 들면 두 꼴 — D3 ③) */
function addWord(out: Map<string, RemnantTerm>, raw: string): void {
  const f = fold(raw);
  if (clusters(f) < 2 || !HAS_WORD.test(f)) return;
  if (!out.has(f)) out.set(f, { folded: f, kind: "word" });
  if (REMNANT_HYPHEN.test(f)) {
    const g = stripHyphens(f);
    if (clusters(g) >= 2 && !out.has(g)) out.set(g, { folded: g, kind: "joined" });
  }
}

/** 줄 i 마지막 조각이 하이픈으로 끝나면 그 마지막 낱말 + 줄 i+1 첫 낱말(두 꼴) */
function addJoins(out: Map<string, RemnantTerm>, lines: readonly RemovedLine[]): void {
  for (let i = 0; i + 1 < lines.length; i++) {
    const tail = lines[i]!.at(-1)?.split(SPLIT).filter(Boolean).at(-1);
    const head = lines[i + 1]![0]?.split(SPLIT).filter(Boolean)[0];
    if (tail === undefined || head === undefined || !REMNANT_HYPHEN.test(tail.at(-1) ?? "")) continue;
    for (const f of [fold(tail + head), stripHyphens(fold(tail + head))]) {
      if (clusters(f) >= 2 && !out.has(f)) out.set(f, { folded: f, kind: "joined" });
    }
  }
}

/** 상한: 줄 말부터, 다음은 짧은 낱말부터 버린다(D3 ⑤) */
function cap(all: readonly RemnantTerm[]): { terms: readonly RemnantTerm[]; dropped: number } {
  if (all.length <= REMNANT_TERMS_MAX) return { terms: all, dropped: 0 };
  const lines = all.filter((t) => t.kind === "line");
  const rest = all.filter((t) => t.kind !== "line");
  const terms = rest.length >= REMNANT_TERMS_MAX
    ? [...rest].sort((a, b) => b.folded.length - a.folded.length).slice(0, REMNANT_TERMS_MAX) // 짧은 낱말부터 버림
    : [...rest, ...lines.slice(0, REMNANT_TERMS_MAX - rest.length)];                          // 넘친 만큼만 줄 말을 버림
  return { terms, dropped: all.length - terms.length };
}

export function remnantTerms(lines: readonly RemovedLine[]): { terms: readonly RemnantTerm[]; dropped: number } {
  const out = new Map<string, RemnantTerm>();
  for (const line of lines) {
    for (const run of line) {
      const f = fold(run);
      if (clusters(f) >= 2 && f.length <= REMNANT_LINE_MAX_CHARS && !out.has(f)) out.set(f, { folded: f, kind: "line" });
      for (const w of run.split(SPLIT)) if (w !== "") addWord(out, w);
    }
  }
  addJoins(out, lines);
  return cap([...out.values()]);
}
```

```ts
// src/core/remnant-match.ts — 남은 곳 찾기(스펙 6.5) — build-remnant.ts 와 무관. 두 글자 색인 일치(D5)
export interface TermIndex { readonly terms: readonly string[]; readonly byPair: ReadonlyMap<string, readonly number[]> }
export interface TermHit { readonly term: number; readonly from: number; readonly to: number }

export function buildTermIndex(terms: readonly string[]): TermIndex {
  const byPair = new Map<string, number[]>();
  terms.forEach((t, i) => {
    if (t.length < 2) return;
    const k = t.slice(0, 2);
    byPair.set(k, [...(byPair.get(k) ?? []), i]);
  });
  return { terms, byPair };
}

export function findTerms(index: TermIndex, hay: string): readonly TermHit[] {
  const out: TermHit[] = [];
  for (let p = 0; p + 1 < hay.length; p++) {
    for (const i of index.byPair.get(hay.slice(p, p + 2)) ?? []) {
      const t = index.terms[i]!;
      if (hay.startsWith(t, p)) out.push({ term: i, from: p, to: p + t.length });
    }
  }
  return out;
}

export function mergeSpans(hits: readonly TermHit[]): readonly (readonly [number, number])[] {
  const sorted = [...hits].sort((a, b) => a.from - b.from || a.to - b.to);
  const out: [number, number][] = [];
  for (const h of sorted) {
    const last = out.at(-1);
    if (last !== undefined && h.from <= last[1]) last[1] = Math.max(last[1], h.to);
    else out.push([h.from, h.to]);
  }
  return out;
}
```

```ts
// src/core/xml-text.ts — XMP 글 뽑기(D9, 파서 없음): 속성 값 + 꼬리표 밖 글, 엔티티 풀기
const ATTR = /\s[\w:.-]+\s*=\s*(?:"([^"]*)"|'([^']*)')/gu;
const TAG = /<[^>]*>/gu;
const NAMED: Readonly<Record<string, string>> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

function unescape(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/giu, (m, e: string) => {
    if (e[0] !== "#") return NAMED[e.toLowerCase()] ?? m;
    const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
  });
}

export function xmlText(xml: string): string {
  const attrs: string[] = [];
  for (const tag of xml.match(TAG) ?? []) for (const m of tag.matchAll(ATTR)) attrs.push(m[1] ?? m[2] ?? "");
  return unescape(`${attrs.join(" ")} ${xml.replace(TAG, " ")}`);
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test src/core/remnant-text.test.ts src/core/remnant-match.test.ts src/core/xml-text.test.ts`
Expected: PASS(각 파일의 시험 모두)

- [ ] **Step 5: Commit**

```bash
npm test && npm run typecheck
git add src/core/remnant-text.ts src/core/remnant-match.ts src/core/xml-text.ts src/core/redact-limits.ts src/core/remnant-text.test.ts src/core/remnant-match.test.ts src/core/xml-text.test.ts
git commit -m "core: 남은 곳 찾기의 정규화·말·일치·XML 글 — 5단계 B3 과제 1"
```

### Task 2: core·프로토콜·앱 — 남은 곳 보고 꼴·진행 단계

**먼저 읽는다:** `src/core/redact-report.ts`(RedactPlanResult:120), `src/engine/protocol.ts:229–248`, `src/engine/engine-connection.ts` 의 진행·결과 거르기(`progressOk`), `src/engine/client.ts:278–341`(PHASE_RANK:278·advances:281·끝 칸 :335–339), `src/app/redact-apply-reduce.ts:76–90`(rank·progressShapeOk·advances), `src/app/redact-state.ts`.

**Files:**
- Create: `src/core/remnant-report.ts`, `src/core/remnant-report.test.ts`, `src/engine/protocol-remnant.ts`
- Modify(걸이만): `src/core/redact-report.ts`, `src/engine/protocol.ts`, `src/engine/engine-connection.ts`, `src/engine/client.ts`, `src/app/redact-apply-reduce.ts`, `src/app/redact-state.ts`, 시험 `src/engine/client.test.ts`·`src/engine/engine-connection-shapes.test.ts`·`src/app/redact-reduce.test.ts`(앱 리듀서 시험 — `redact-apply-reduce.test.ts` 는 없다, 개정 2 m1)

**Interfaces:**
- Produces:

```ts
// src/core/remnant-report.ts
export const REMNANT_DOC_SOURCES = ["annot", "field", "outline", "dest", "label", "layer", "info", "xmp", "alt", "marked"] as const;
export type RemnantDocSource = (typeof REMNANT_DOC_SOURCES)[number];
export interface RemnantSourceCount { readonly hits: number; readonly limited: boolean; readonly unreadable: number }
export interface RemnantPageHits { readonly page: PageId; readonly rects: readonly Box[]; readonly hits: number; readonly capped: number }
export interface ScrubCounts {
  readonly bySource: Readonly<Record<RemnantDocSource, number>>;
  readonly destsRenamed: number; readonly attachments: number; readonly fieldsEmptied: number; readonly annotsRemoved: number;
}
export interface RemnantReport {
  readonly terms: number; readonly termsDropped: number; readonly unmapped: number;
  readonly text: readonly RemnantPageHits[]; readonly images: readonly RemnantPageHits[]; readonly imageDrawsUnlocated: number;
  readonly unreadPages: number; readonly sources: Readonly<Record<RemnantDocSource, RemnantSourceCount>>;
  readonly altKept: number; readonly attachments: number; readonly scripts: number;
  /** 이번 다시 쓰기에서 이 앱이 써넣은 메모·글자 표시 주석 가운데 말이 걸린 것(D18 — 지우지 않고 셈·쪽만, 개정 3 N8) */
  readonly notes: { readonly hits: number; readonly pages: readonly PageId[] };
  /** 깃발마다 "켜면 지울 셈" — 토글과 무관하게 넷 다, 저장의 셈과 같은 함수·같은 말 목록(D15) */
  readonly scrubsIf: Readonly<Record<ScrubFlag, ScrubCounts>>;
  /** 켜면 주석·위젯이 바뀌는 쪽(D25 ①) — [적용]이 켜진 깃발 것만 state.scrubs.pages 로 싣는다 */
  readonly scrubPages: Readonly<{ found: readonly PageId[]; attachments: readonly PageId[] }>;
  /** 이 요청의 말 목록 = 지금 뺀 글자의 말 ∪ state.scrubs.terms(D15). [적용]이 state.scrubs.terms 로 싣는다. 화면·로그·보고에 내지 않는다 — GC29 */
  readonly termList: readonly string[];
}
export const SCRUB_FLAGS = ["docInfo", "altText", "found", "attachments"] as const;
export type ScrubFlag = (typeof SCRUB_FLAGS)[number];
export const EMPTY_REMNANTS: RemnantReport;
export const EMPTY_SCRUB_COUNTS: ScrubCounts;
export const NO_SCRUBS_IF: Readonly<Record<ScrubFlag, ScrubCounts>>; // 넷 다 EMPTY_SCRUB_COUNTS
export function isRemnantReport(v: unknown): v is RemnantReport;
```

```ts
// src/engine/protocol-remnant.ts
export const REMNANT_PHASE = "remnant" as const;
export const REDACT_FIND_PHASES = ["open", "survey", "work", "find"] as const;
export type RedactFindPhase = (typeof REDACT_FIND_PHASES)[number];
export interface RedactFindProgress { readonly next: number; readonly total: number; readonly phase: RedactFindPhase }
/** 총량을 아는 단계인가(앱·클라이언트가 같이 쓴다) */
export const knowsTotal = (phase: string): boolean => phase === "work" || phase === "remnant" || phase === "find";
```

  `RedactPlanResult` 에 `readonly remnants: RemnantReport`. `REDACT_PLAN_PHASES = ["open", "survey", "work", "remnant"]`(protocol.ts — `"find"` 는 넣지 않는다).

- [ ] **Step 1: Write the failing tests**

```ts
// src/core/remnant-report.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_REMNANTS, isRemnantReport } from "./remnant-report.ts";

test("isRemnantReport: 빈 보고는 참, 열쇠·수·상자가 틀리면 거짓", () => {
  assert.equal(isRemnantReport(EMPTY_REMNANTS), true);
  const { annot: _a, ...noAnnot } = EMPTY_REMNANTS.sources;
  assert.equal(isRemnantReport({ ...EMPTY_REMNANTS, sources: noAnnot }), false);
  assert.equal(isRemnantReport({ ...EMPTY_REMNANTS, unmapped: -1 }), false);
  assert.equal(isRemnantReport({ ...EMPTY_REMNANTS, text: [{ page: "p1", rects: [[5, 5, 1, 1]], hits: 1, capped: 0 }] }), false);
  assert.equal(isRemnantReport({ ...EMPTY_REMNANTS, termList: [1] }), false);
  const { found: _f, ...noFound } = EMPTY_REMNANTS.scrubsIf;
  assert.equal(isRemnantReport({ ...EMPTY_REMNANTS, scrubsIf: noFound }), false);       // 깃발 넷이 다 있어야 한다
  assert.equal(isRemnantReport({ ...EMPTY_REMNANTS, scrubPages: { found: [3], attachments: [] } }), false);
});
```

  `client.test.ts` 에 더한다: `{phase:"work", next:5,total:12}` 뒤 `{phase:"remnant", next:6,total:12}` 는 알리고 `{phase:"remnant", next:4}` 는 알리지 않는다. 결과가 나오면 마지막이 remnant 여도 끝 칸 `next = total` 을 알린다. 리듀서 시험: `progressShapeOk({phase:"remnant", next:6, total:12, images:0})` 참, `{phase:"remnant", next:0,total:0}` 거짓. `engine-connection-shapes.test.ts`: `redact-plan` 응답의 `remnants` 꼴이 틀리면 연결이 실패로 바꾼다.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test src/core/remnant-report.test.ts src/engine/client.test.ts src/engine/engine-connection-shapes.test.ts src/app/redact-reduce.test.ts`
Expected: FAIL — 모듈 없음, `"remnant"` 단계를 모름

- [ ] **Step 3: Write minimal implementation**

```ts
// src/core/remnant-report.ts — isRemnantReport 의 뼈대(GC18 — 워커 경계에서 거른다)
const count = (n: unknown): boolean => Number.isInteger(n) && (n as number) >= 0;
const sourceOk = (v: unknown): boolean =>
  isRecord(v) && hasExactKeys(v, ["hits", "limited", "unreadable"]) && count(v.hits) && typeof v.limited === "boolean" && count(v.unreadable);
const pageHitsOk = (v: unknown): boolean =>
  isRecord(v) && typeof v.page === "string" && Array.isArray(v.rects) && v.rects.length <= REDACT_AREAS_PER_PAGE &&
  v.rects.every(isNormalRect) && count(v.hits) && count(v.capped);
export function isRemnantReport(v: unknown): v is RemnantReport {
  if (!isRecord(v)) return false;
  const counts = ["terms", "termsDropped", "unmapped", "imageDrawsUnlocated", "unreadPages", "altKept", "attachments", "scripts"];
  if (!counts.every((k) => count(v[k]))) return false;
  if (!Array.isArray(v.text) || !v.text.every(pageHitsOk) || !Array.isArray(v.images) || !v.images.every(pageHitsOk)) return false;
  if (!isRecord(v.sources) || !REMNANT_DOC_SOURCES.every((s) => sourceOk((v.sources as Record<string, unknown>)[s]))) return false;
  if (!isRecord(v.notes) || !count(v.notes.hits) || !isPageIdList(v.notes.pages)) return false;
  if (!isRecord(v.scrubsIf) || !SCRUB_FLAGS.every((f) => isScrubCounts((v.scrubsIf as Record<string, unknown>)[f]))) return false;
  if (!isRecord(v.scrubPages) || !["found", "attachments"].every((k) => isPageIdList((v.scrubPages as Record<string, unknown>)[k]))) return false;
  return Array.isArray(v.termList) && v.termList.length <= REMNANT_TERMS_MAX && v.termList.every((t) => typeof t === "string");
}
```

  `isPageIdList` 는 같은 파일의 로컬 도우미다(문자열 배열, 겹침 없음). `isScrubCounts` 는 `ScrubCounts` 의 열쇠·셈을 본다.

  앱 `progressShapeOk`: `if (!knowsTotal(p.phase)) return p.next === 0 && p.total === 0 && p.images === 0;` 나머지는 지금 규칙 그대로. `advances`: `rank(p.phase) > rank(now.phase) || (knowsTotal(p.phase) && p.phase === now.phase && p.next > now.next)`. 클라이언트 끝 칸 조건 `last.phase === "work"` → `knowsTotal(last.phase)`, `PHASE_RANK` 에 `remnant: 3`. `runRedactPlan` 은 이 과제에서 `remnants: EMPTY_REMNANTS` 를 싣는다(과제 9 가 채운다).

- [ ] **Step 4: Run tests to verify they pass**

Run: 같은 명령 + `npm test` + `npm run typecheck`
Expected: PASS·오류 0

- [ ] **Step 5: Commit**

```bash
git add src/core/remnant-report.ts src/core/remnant-report.test.ts src/engine/protocol-remnant.ts src/core/redact-report.ts src/engine/protocol.ts src/engine/engine-connection.ts src/engine/client.ts src/app/redact-apply-reduce.ts src/app/redact-state.ts src/engine/client.test.ts src/engine/engine-connection-shapes.test.ts src/app/redact-reduce.test.ts
git commit -m "core: 남은 곳 보고 꼴과 진행 단계 — 5단계 B3 과제 2"
```

### Task 3: core — 영역 출처 셋과 지우기 선택 `scrubs`

**먼저 읽는다:** `src/core/redactions.ts`(13–46·84·165), `src/core/doc-state.ts`(49·93·184), `docs/stage5-notes.md` 의 「편집 값에 필드를 더할 때 고칠 곳」, `src/app/redact-reduce.ts:28`(`"redact-apply-commit"`), `src/app/redact-apply-reduce.ts`(reduceCommit), `src/app/redact-inputs.ts`, `src/engine/session.ts`(checkTarget·redactionsOk:189), `src/core/content-key.ts`(꼴 넷·`redactPartOf`:71–79), `src/core/content-key.test.ts`(꼴 고정), `src/core/view-pages.ts:130`(redactedView), `src/core/page-ops.ts:193–212`(subsetState), `src/core/preview-state.ts`(previewState·screenPreviewState), `src/engine/line-print.ts:7–15`(사적 `fnv1a`), `src/app/redact-reduce.test.ts`(리듀서 시험 — `redact-apply-commit` :70).

**Files:**
- Create: `src/core/scrubs.ts`, `src/core/scrubs.test.ts`, `src/core/redact-add-bulk.ts`, `src/core/redact-add-bulk.test.ts`, `src/core/fnv1a.ts`, `src/core/fnv1a.test.ts`
- Modify(걸이만): `src/core/redactions.ts`(origin 셋·`isRedaction`), `src/core/doc-state.ts`(`DOC_STATE_KEYS`·`createDocState`·필드 선언), `src/engine/line-print.ts`(사적 `fnv1a` 를 지우고 `src/core/fnv1a.ts` 를 import — 값은 같다, `line-print.test.ts` 가 지킨다), `src/core/content-key.ts`·`content-key.test.ts`(다섯째 꼴), `src/core/view-pages.test.ts`(redactedView), `src/core/page-ops.ts`(`subsetState` 의 `scrubs: carryScrubs(state)` 한 줄), `src/core/preview-state.ts`(`previewScrubs` 한 줄), 고칠 곳 목록의 파일(asset-usage, sketchable, line-info-store, wire-app, App.tsx, 리듀서, `src/app/redact-inputs.ts`, `src/engine/session.ts` checkTarget, build-notices + download-text, state-key 시험 다섯, `scripts/verify/object-session.mjs`), `src/app/redact-apply-reduce.ts`(reduceCommit 이 `scrubs` 를 받음)

**Interfaces:**
- Produces:

```ts
// src/core/scrubs.ts
export interface Scrubs {
  readonly docInfo: boolean; readonly altText: boolean; readonly found: boolean; readonly attachments: boolean;
  /** 마지막 적용 때의 말 목록(D15 termList — 화면·로그·보고에 내지 않는다, GC29) */
  readonly terms: readonly string[];
  /** 켜진 found·attachments 가 주석·위젯을 건드리는 쪽(D25 ①) */
  readonly pages: readonly PageId[];
  /** [적용] 때 계획의 쪽 차례(D25 ① — 여기 없는 쪽은 그 뒤 끼운 쪽이라 건드리는 쪽으로 다룬다, 개정 3 위험 12) */
  readonly known: readonly PageId[];
  /** 효력의 출처(D25 ④): 앱 상태는 "doc", subsetState 가 떼어 낸 상태는 "subset", 쪽 미리보기 상태는 "preview" */
  readonly scope: "doc" | "subset" | "preview";
}
export type ScrubChoice = Pick<Scrubs, ScrubFlag>;
export const NO_SCRUBS: Scrubs;                    // 넷 다 거짓, terms·pages 빈 배열, scope "doc"
export function isScrubs(v: unknown): v is Scrubs;
export const anyScrub = (s: Scrubs): boolean => s.docInfo || s.altText || s.found || s.attachments;
/** 켜진 것은 끌 수 없다(D13). terms·pages 는 이번 계획 결과의 것(D15 — termList 가 앞 말을 이미 품는다) */
export function mergeScrubs(now: Scrubs, chosen: ScrubChoice, termList: readonly string[], scrubPages: RemnantReport["scrubPages"], known: readonly PageId[]): Scrubs;
/** 그 쪽을 건드리는가(D25 ①): found·attachments 가 켜졌고, pages 에 있거나 known 에 없는 쪽 */
export function touches(s: Scrubs, page: PageId): boolean;
/** 지우기가 효력이 있는가(D13): 켜진 것이 있고, scope 가 "doc" 이 아니거나 적용된 영역이 있다 */
export function scrubsInEffect(state: DocState): boolean;
/** subsetState 용(D25 ④) */
export function carryScrubs(state: DocState): Scrubs;
/** previewState 용(D25 ④) — 같은 쪽에 다시 불러도 같은 값 */
export function previewScrubs(state: DocState, page: PageId): Scrubs;
/** 열쇠 다섯째 구간(D25 ②): 그 쪽에 효력이 없으면 "" */
export function scrubKeyOn(state: DocState, page: PageId): string;
// src/core/fnv1a.ts — 암호용 아님. 열쇠·지문 구분용
export function fnv1a32(text: string, seed: number): number;      // line-print.ts 에서 옮김(UTF-16 단위마다 두 바이트)
export function fnv1aHex16(text: string): string;                 // 씨앗 0x811c9dc5·0x01000193 두 번 — line-print 와 같은 꼴
```

  `type RedactOrigin = "drawn" | "found" | "remnant"`. `addRedactionsBulk(state, page, rects: readonly Box[], origin): { state; added; capped }`(쪽당 상한, `REDACT_MIN_SIZE` 미만은 버림). `DocState.scrubs: Scrubs`. `redact-apply-commit` 동작에 `chosen: ScrubChoice`·`termList`·`scrubPages` 를 더한다(같은 이력 칸 — 리듀서가 `mergeScrubs(current, chosen, termList, scrubPages, present.order)` 를 부른다. 확인 창은 문서가 바뀌면 다시 계산하므로 `present.order` 가 계획의 쪽 차례다).

- [ ] **Step 1: Write the failing tests** — `scrubs.test.ts`:

```ts
const PAGES = { found: ["p2"], attachments: ["p3"] };
const OFF = { docInfo: false, altText: false, found: false, attachments: false };
test("mergeScrubs: 켠 것은 남고 새로 켤 수 있다, 말·쪽은 이번 계획의 것", () => {
  const ORDER = ["p1", "p2", "p3"];
  const a = mergeScrubs(NO_SCRUBS, { ...OFF, docInfo: true }, ["kim"], PAGES, ORDER);
  const b = mergeScrubs(a, { ...OFF, found: true }, ["kim", "lee"], PAGES, ORDER);
  assert.deepEqual([b.docInfo, b.found, b.terms, b.pages, b.known, b.scope], [true, true, ["kim", "lee"], ["p2"], ORDER, "doc"]);
  assert.deepEqual(mergeScrubs(NO_SCRUBS, OFF, ["kim"], PAGES, ORDER).terms, []);   // 켠 것이 없으면 말을 싣지 않는다
  assert.deepEqual([touches(b, "p2"), touches(b, "p3"), touches(b, "p9")], [true, false, true]); // p9 = 적용 뒤 끼운 쪽(위험 12)
});
test("isScrubs: 열쇠가 빠지거나 scope 가 틀리면 거짓", () => {
  assert.equal(isScrubs({ docInfo: true }), false);
  assert.equal(isScrubs({ ...NO_SCRUBS, scope: "all" }), false);
});
test("scrubsInEffect·carryScrubs·previewScrubs (D25 ④)", () => {
  // 쪽 셋(p1 에만 적용 영역), found 켬, pages ["p2"]
  assert.equal(scrubsInEffect(on), true);
  assert.equal(scrubsInEffect(subsetState(noApplied, ["p2"])), false);                  // 적용 영역 없는 문서 → NO_SCRUBS(16-①)
  assert.equal(subsetState(on, ["p2"]).scrubs.scope, "subset");
  const pv = previewState(on, "p2");
  assert.deepEqual([pv.scrubs.scope, pv.scrubs.docInfo, scrubsInEffect(pv)], ["preview", false, true]);
  assert.deepEqual(previewState(pv, "p2").scrubs, pv.scrubs);                            // 다시 불러도 같다(엔진 buildPreview)
  assert.equal(previewState(on, "p3").scrubs, NO_SCRUBS);                                // pages 에 있지 않고 known 에 있는 쪽
  const inserted = insertSource(on, otherSource, 0);                                      // 적용 뒤 다른 문서의 쪽을 끼움(page-ops.ts:152 — 새 PageId)
  const newId = inserted.order[0]!;
  assert.equal(previewState(inserted, newId).scrubs.scope, "preview");                   // 모르는 쪽 → 건드리는 쪽
});
```

  `redact-add-bulk.test.ts`: 기존 199개 쪽에 3개 → added 1·capped 2, 0.5pt 사각형은 버림. `redactions.test.ts`: origin `"found"`·`"remnant"` 참, `"other"` 거짓, 같은 사각형·다른 origin 이면 `appliedKey` 같음. `doc-state.test.ts`: **적용 영역 없음 + `scrubs.found` 참 → `isPristine` 참**(D13), 그 상태의 저장 바이트 = 원본(엔진 시험 하나 — `build` 를 불러 원본 SHA-256 과 견줌). **(최종 고침 판정 1·2 에서 바뀜: `isPristine` 은 그대로 참이지만 `scrubsInEffect` 가 참이므로 그 상태의 저장은 원본 바이트가 아니라 지우기가 돈 바이트다 — scrub-pristine·scrub-effect 시험)** `content-key.test.ts`(다섯째 꼴 — D25 ②③): 위 `on` 상태에서 p2 의 판은 `"__i_r_s" + "f" + 16자` 꼴이고 `redactPartOf` 가 비지 않은 값, p3 의 판과 `scrubs` 가 꺼진 상태의 모든 판은 **지금 네 꼴과 바이트가 같다**(기존 단언 그대로 + 같은 상태에 `NO_SCRUBS` 를 넣은 판 비교). `terms` 만 바꾸면 p2 판이 바뀐다. 판 글에 `kim` 이 들지 않는다. `view-pages.test.ts`: 그 판의 `redactedView` 참. `fnv1a.test.ts`: `fnv1aHex16` 이 `linePrint` 가 쓰던 값과 같다(같은 입력의 기존 지문 하나를 박는다). `redact-reduce.test.ts`: 적용 한 번 → 되돌리기 한 번에 영역 `applied`·`scrubs`(terms·pages 포함)가 함께 돌아간다.
- [ ] **Step 2: Run** `node --test src/core/scrubs.test.ts src/core/redact-add-bulk.test.ts src/core/redactions.test.ts src/core/doc-state.test.ts src/core/content-key.test.ts src/core/view-pages.test.ts src/core/fnv1a.test.ts src/engine/line-print.test.ts src/app/redact-reduce.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement**

```ts
// src/core/scrubs.ts
const SCOPES = ["doc", "subset", "preview"] as const;
export const NO_SCRUBS: Scrubs = Object.freeze({ docInfo: false, altText: false, found: false, attachments: false, terms: Object.freeze([]), pages: Object.freeze([]), known: Object.freeze([]), scope: "doc" });
export function isScrubs(v: unknown): v is Scrubs {
  return isRecord(v) && hasExactKeys(v, [...SCRUB_FLAGS, "terms", "pages", "known", "scope"]) && SCRUB_FLAGS.every((k) => typeof v[k] === "boolean") &&
    Array.isArray(v.terms) && v.terms.length <= REMNANT_TERMS_MAX && v.terms.every((t) => typeof t === "string") &&
    [v.pages, v.known].every((l) => Array.isArray(l) && l.every((p) => typeof p === "string")) && SCOPES.includes(v.scope as never);
}
export function mergeScrubs(now: Scrubs, chosen: ScrubChoice, termList: readonly string[], scrubPages: RemnantReport["scrubPages"], known: readonly PageId[]): Scrubs {
  const next = { docInfo: now.docInfo || chosen.docInfo, altText: now.altText || chosen.altText, found: now.found || chosen.found, attachments: now.attachments || chosen.attachments };
  if (!anyScrub({ ...NO_SCRUBS, ...next })) return NO_SCRUBS;
  const pages = [...new Set([...(next.found ? scrubPages.found : []), ...(next.attachments ? scrubPages.attachments : [])])];
  return { ...next, terms: [...termList], pages, known: [...known], scope: "doc" };
}
export const scrubsInEffect = (state: DocState): boolean =>
  anyScrub(state.scrubs) && (state.scrubs.scope !== "doc" || hasApplied(state));
export const carryScrubs = (state: DocState): Scrubs =>
  !scrubsInEffect(state) ? NO_SCRUBS : state.scrubs.scope === "doc" ? { ...state.scrubs, scope: "subset" } : state.scrubs;
export const touches = (s: Scrubs, page: PageId): boolean => (s.found || s.attachments) && (s.pages.includes(page) || !s.known.includes(page));
export const previewScrubs = (state: DocState, page: PageId): Scrubs =>
  scrubsInEffect(state) && touches(state.scrubs, page) ? { ...state.scrubs, docInfo: false, altText: false, scope: "preview" } : NO_SCRUBS;
export function scrubKeyOn(state: DocState, page: PageId): string {
  const s = state.scrubs;
  if (!scrubsInEffect(state) || !touches(s, page)) return "";
  return `s${s.found ? "f" : ""}${s.attachments ? "a" : ""}${fnv1aHex16(s.terms.join("\n"))}`;
}
```

```ts
// src/core/content-key.ts — contentKey 에서 objs·edits·images·redacted 를 다 셈한 **뒤**, 기존 `if (redacted !== "")` 줄 **앞**에 한 갈래(나머지 네 꼴은 그대로)
const scrub = scrubKeyOn(state, page);
if (scrub !== "") return `${objs}_${edits}_i${images}_r${redacted}_${scrub}`;   // 다섯째 꼴(D25 ②)
// redactPartOf — parts.length === 4 갈래 앞에 한 갈래
if (parts.length === 5) return parts[3]!.startsWith("r") && parts[4]!.startsWith("s") && parts[4]!.length > 1 ? `${parts[3]!.slice(1)}_${parts[4]}` : content;
```

  (머리 주석의 "꼴 넷" 문장을 "꼴 다섯" 으로 고치고 다섯째 꼴과 그 뜻 — 지우기만 걸린 쪽도 가린 쪽 — 을 적는다.) `subsetState` 의 반환에 `scrubs: carryScrubs(state)` 한 줄, `previewState` 는 `const one = subsetState(state, [page]); return { ...one, scrubs: previewScrubs(state, page) };`. `scrubs.ts` 가 `hasApplied`(redactions.ts)·`fnv1aHex16` 을 import 하고, `content-key.ts`·`page-ops.ts`·`preview-state.ts` 가 `scrubs.ts` 를 import 한다(순환 없음 — `scrubs.ts` 는 `page-ops`·`content-key` 를 import 하지 않는다).

  `isPristine` 은 고치지 않는다(`scrubs` 를 보지 않음 — `onlyKeys` 의 열쇠 목록에만 든다). `DOC_STATE_KEYS` 에 `scrubs: true`(satisfies 가 빠진 곳을 컴파일 오류로 알려 준다 — 오류가 가리키는 곳을 모두 고친다). `createDocState` 는 `NO_SCRUBS`. 엔진 상태 검사(`session.ts` 의 `redactionsOk` 옆)에 `isScrubs`. 해시는 `src/core/fnv1a.ts` 의 동기 FNV-1a 다(D25 ② — `src/` 에 동기 해시 도우미가 없어 `line-print.ts` 의 사적 함수를 옮긴다. 암호용이 아니라 열쇠 구분용이다. 짧은 말은 되짚힐 수 있으므로 열쇠도 내보내지 않는다 — GC29).
- [ ] **Step 4: Run** 같은 명령 + `npm test` + `npm run typecheck` — Expected: PASS·오류 0. state-key 시험 다섯과 `scripts/verify/object-session.mjs` 가 새 열쇠를 안다.
- [ ] **Step 5: Commit** — 고친 파일을 이름으로 `git add`, 「core: 가리기 영역의 출처와 지우기 선택 — 5단계 B3 과제 3」. 보고에 GC15 의 마이그레이션 한 줄.

### Task 4: 엔진 — 뺀 글자의 글 모으기

**먼저 읽는다:** `src/engine/redact-page.ts`(planPageRedaction·`RedactPagePlan`:49·AreaWork.glyphs), `src/engine/redact-survey.ts:26`(쪽 읽기 `read`), 폼 계획 `src/engine/redact-form-plan.ts`(폼 안 뺀 글자), `src/engine/redact-write.ts`(writeRedactions·RedactWriteResult), `src/engine/redact-write-page.ts`, `src/engine/line-group.ts:94·118`(groupLines·`joinGap` 이 `inForm`·`formRun` 에서 줄을 끊음), `src/engine/build-dest-names.ts:30`(decodeNameText).

**Files:**
- Create: `src/engine/redact-removed-runs.ts`, `src/engine/redact-removed-runs.test.ts`, `src/engine/pdf-text-string.ts`, `src/engine/pdf-text-string.test.ts`
- Modify(걸이만): `src/engine/redact-page.ts`(`RedactPagePlan` 에 `read`·`removedGlyphs: ReadonlySet<number>`·`rotation` 싣기), `src/engine/redact-form-plan.ts`(폼 안 뺀 글자 번호를 같은 집합에), `src/engine/redact-write-page.ts`, `src/engine/redact-write.ts`, `src/engine/build-dest-names.ts`(옮긴 함수 import)

**Interfaces:**
- Consumes: `RemovedLine`(과제 1)
- Produces: `removedLines(lines: readonly Line[], removed: ReadonlySet<number>): { lines: readonly RemovedLine[]; unmapped: number }`; `RedactWriteResult.removedLines: readonly RemovedLine[]`(모든 쪽을 쪽 차례로 이은 것)·`unmapped: number`; `decodeRawText(raw: string): string`, `decodePdfText(obj: PDFString | PDFHexString | PDFName): string`

- [ ] **Step 1: Write the failing tests** — `redact-removed-runs.test.ts`: `redactDoc(["BT /F1 20 Tf 100 600 Td (KIM 7731 X) Tj ET"])`(`/Widths` 를 준 글꼴 — redact-docs.ts:23–27) 에 "7731" 만 덮는 영역(글자 x 를 `widthsOf` 의 폭으로 셈해 잡는다 — `TEXT`·`AREA_A` 의 셈법을 따른다)을 적용한 `writeRedactions` 결과의 `removedLines` 가 `[["7731"]]`, `unmapped` 0. "KIM 7731" 을 덮으면 `[["KIM 7731"]]`(gap 이 " "). **ToUnicode 없이 `/Differences` 에 모르는 글리프 이름을 둔 단순 글꼴**(`simpleFont` 에 `FontBBox`·`/Widths` 를 주고 대응표만 없앰 — 쪽이 막히지 않게)의 글자를 사이에 두면 `unmapped` 1·조각이 둘로 끊긴다. 막힌 영역의 글자는 들지 않는다. 폼 안 글자(`addForm`)를 덮으면 그 폼 줄의 조각이 따로 든다. `pdf-text-string.test.ts`: FE FF·FF FE·EF BB BF·PDFDocEncoding(0x80 = •) 넷, `PDFName.of("KIM#2D7731")` → "KIM-7731", UTF-8 바이트의 이름 → 바른 한글.
- [ ] **Step 2: Run** `node --test src/engine/redact-removed-runs.test.ts src/engine/pdf-text-string.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement**

```ts
// src/engine/redact-removed-runs.ts — 남은 곳 찾기(스펙 6.5) — build-remnant.ts 와 무관. 뺀 글자 → 줄의 조각들(D2)
export function removedLines(lines: readonly Line[], removed: ReadonlySet<number>): { lines: readonly RemovedLine[]; unmapped: number } {
  const out: RemovedLine[] = [];
  let unmapped = 0;
  for (const line of lines) {
    const runs: string[] = [];
    let cur = "";
    let pendingGap = false;
    const cut = (): void => { if (cur !== "") runs.push(cur); cur = ""; pendingGap = false; };
    for (const u of line.units) {
      if (u.kind === "gap") { pendingGap = cur !== ""; continue; }
      if (!removed.has(u.glyph.k)) { cut(); continue; }
      if (u.glyph.text === null) { unmapped++; cut(); continue; }
      cur += (pendingGap ? " " : "") + u.glyph.text;
      pendingGap = false;
    }
    cut();
    if (runs.length > 0) out.push(runs);
  }
  return { lines: out, unmapped };
}
```

  (`Line.units` 의 실제 꼴·필드 이름은 line-group.ts 를 읽고 맞춘다.) 쪽 쓰기는 `RedactPagePlan.read` 로 `groupLines(read, rotation)` 을 **한 번 새로** 부른다. 가리기 쓰기 길에는 줄 묶음이 없기 때문이다. 그 비용은 과제 18 이 잰다. 글자 판정·셈·패치는 바꾸지 않는다. `redact-page.ts`(182줄)·`redact-write.ts`(195줄)·`redact-write-page.ts`(210줄)·`redact-form-plan.ts`(228줄)는 이미 120줄을 넘었으므로(GC5) 필드 선언·호출 한 줄씩만 더하고, 뺀 글자 집합을 모으는 일·`groupLines` 를 부르는 일·쪽 차례로 잇는 일은 모두 `redact-removed-runs.ts` 의 함수(`collectRemoved(plan)`·`removedLinesOf(plan)`)에 둔다. 한 파일에 둘 이상 줄이 늘면 그 몫을 그 새 파일로 옮긴다.

```ts
// src/engine/pdf-text-string.ts
export function decodeRawText(raw: string): string { /* build-dest-names.ts:30 decodeNameText 본문을 그대로 옮긴다 */ }
export const decodePdfText = (obj: PDFString | PDFHexString | PDFName): string => decodeRawText(nameKey(obj));
```

- [ ] **Step 4: Run** 같은 명령 + `npm test` — Expected: PASS, 기존 가리기 시험 그대로(바이트 동등 시험 포함)
- [ ] **Step 5: Commit** — 「엔진: 가리기가 뺀 글자의 글 모으기 — 5단계 B3 과제 4」

### Task 5: 엔진 — 결과 쪽 글의 두 층과 영역 만들기

**먼저 읽는다:** `src/engine/line-glyphs.ts:396`(readGlyphs), `src/engine/redact-glyphs.ts:29`(judgeOf), `src/engine/redact-survey.ts`(쪽 읽기 입력을 만드는 곳 — 같은 함수를 쓴다), `src/engine/redact-form-read.ts:195`·`redact-form-glyphs.ts:15·45`, `src/engine/page-geometry.ts`, `src/engine/page-content.ts`, `src/engine/line-font.ts`(createFontReader), `src/core/find-text.ts:113`(prepareText·TextItem·PreparedText), `src/core/redact-geometry.ts:54–59`, `src/engine/test-support/line-docs.ts`.

**Files:**
- Create: `src/engine/remnant-page-glyphs.ts`, `src/engine/remnant-hay.ts`, `src/engine/remnant-page-hits.ts`, 시험 셋, `src/engine/test-support/remnant-docs.ts`

**Interfaces:**
- Consumes: `foldRemnant`·`REMNANT_HYPHEN`·`TermIndex`·`findTerms`·`mergeSpans`(과제 1), `RemnantPageHits`(과제 2)
- Produces:

```ts
export interface PageGlyph { readonly text: string | null; readonly box: Box; readonly line: number }
export interface PageGlyphs { readonly glyphs: readonly PageGlyph[]; readonly gapAfter: ReadonlySet<number>; readonly lineCount: number; readonly pageBox: Box }
export function readPageGlyphs(pdf: PDFDocument, leaf: PDFDict, reader: ReturnType<typeof createFontReader>): PageGlyphs | "unreadable";
/** 접은 글과 그 단위마다의 글자 번호(D6 ② remnantHay) */
export interface Hay { readonly text: string; readonly glyphOf: Int32Array }
export function remnantHay(pg: PageGlyphs): Hay;
/** 찾기 창 규칙(D21) — prepareText 를 그대로 쓴다 */
export function findHay(pg: PageGlyphs): Hay;
export function pageHits(pg: PageGlyphs, hay: Hay, spans: readonly (readonly [number, number])[], page: PageId, room: number): RemnantPageHits;
```

- [ ] **Step 1: Write the failing tests** — 도우미 `remnantDoc(pages: string[][])`(쪽마다 줄 글, 줄 간격 30pt)를 `remnant-docs.ts` 에 두고, `lineDoc` + `simpleFont({ widths: widthsOf({}, 32, 126), embedded: true })` 로 짓는다(GC23). 시험:
  - ① `[["KIM 7731"], ["call KIM-", "7731 now"]]` 에서 말 `kim7731` 이 1쪽 1곳, 2쪽 1곳(하이픈 이음)이고, 2쪽 사각형은 **두 개**(줄마다)다.
  - ② 각 사각형이 걸린 글자들의 `judgeOf` 상자를 `boxInside`(여유 `REDACT_INSIDE_EPS`)로 품는다(9.1 ④ 의 단위 시험).
  - ③ `/Rotate 90` 쪽에서도 ② 가 선다.
  - ④ 폼 XObject 안의 글자(`addForm`)도 찾는다.
  - ⑤ 내용을 풀 수 없는 쪽은 `"unreadable"`.
  - ⑥ `room = 1` 이면 사각형 1·`capped` 1.
  - ⑦ `findHay`: "Kim  7731" 줄을 찾기 창 규칙 "kim 7731" 로 찾고, `glyphOf` 가 글자 단위로 되짚는다.
- [ ] **Step 2: Run** `node --test src/engine/remnant-page-glyphs.test.ts src/engine/remnant-hay.test.ts src/engine/remnant-page-hits.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement**

```ts
// src/engine/remnant-hay.ts — 남은 곳 찾기(스펙 6.5) — build-remnant.ts 와 무관
export function remnantHay(pg: PageGlyphs): Hay {
  const parts: string[] = [];
  const owners: number[] = [];
  pg.glyphs.forEach((g, i) => {
    const next = pg.glyphs[i + 1];
    const lineEndHyphen = g.text !== null && REMNANT_HYPHEN.test(g.text) && next !== undefined && next.line !== g.line;
    if (lineEndHyphen) return; // 줄 끝 하이픈 잇기(D6)
    const f = foldRemnant(g.text ?? "�").text; // 매핑 없음은 말과 맞지 않는 글자 하나
    for (let j = 0; j < f.length; j++) { parts.push(f[j]!); owners.push(i); }
  });
  return { text: parts.join(""), glyphOf: Int32Array.from(owners) };
}

export function findHay(pg: PageGlyphs): Hay {
  const items: TextItem[] = [];
  const starts: number[] = []; // 항목마다 첫 글자 번호
  let cur = "";
  let first = 0;
  pg.glyphs.forEach((g, i) => {
    if (cur === "") first = i;
    cur += (g.text ?? "�") + (pg.gapAfter.has(i) ? " " : "");
    const next = pg.glyphs[i + 1];
    if (next === undefined || next.line !== g.line) { items.push({ str: cur, hasEOL: true }); starts.push(first); cur = ""; }
  });
  const prepared = prepareText(items);
  return { text: prepared.text, glyphOf: glyphOwners(prepared, items, starts) };
}
```

  `glyphOwners` 는 같은 파일의 로컬 도우미다. `PreparedText` 의 항목 자리 표(`itemStarts`·`itemAt` — find-text.ts:135)로 접은 글 자리 → 항목·항목 안 자리 → 글자 번호를 되짚는다. 항목 안 자리 → 글자는 그 항목을 만들 때 글자마다 더한 글 길이의 누적으로 찾는다. `pageHits`: 구간마다 `glyphOf[from..to-1]` 의 글자를 `line` 으로 묶고, 줄마다 `union(boxes)` → `userRectToPage(rect, pg.pageBox)` → 같은 쪽에서 겹치거나 닿는 사각형을 합친다. `room` 을 넘으면 `capped` 를 센다. `readPageGlyphs` 는 `redact-survey.ts` 가 판정에 쓰는 쪽 읽기와 **같은 함수들**(`readPageContent`·`resourceView`·`readGlyphs`·`readFormCalls`·`formGlyphJudges`·`groupLines`)로 짓는다. 읽기가 던지면 `"unreadable"` 을 돌려준다(GC28).
- [ ] **Step 4: Run** 같은 명령 — Expected: PASS
- [ ] **Step 5: Commit** — 「엔진: 결과 쪽 글의 남은 곳과 그 영역 — 5단계 B3 과제 5」

### Task 6: 엔진 — 같은 그림의 다른 그리기 자리

**먼저 읽는다:** `src/engine/image-draws.ts:47–156`(listImageDraws·`ImageDrawInfo` 의 행렬·이름 필드), `src/engine/image-draw-uses.ts`, `src/engine/build.ts:210`(redactionsKept), `src/engine/test-support/redact-docs.ts:66`(imageDoc — 쪽마다 `uses: ["Im0"]` 이고 `buildSynthetic` 이 이름마다 ref 하나를 정하므로(synthetic-pdf.ts:39) **두 쪽이 같은 그림 ref 를 가리킨다**. 2026-12-29 사전 검토 확인 — 새 도우미가 필요 없다).

**Files:**
- Create: `src/engine/remnant-image-draws.ts`, `src/engine/remnant-image-draws.test.ts`

**Interfaces:**
- Produces: `imageDrawHits(pdf: PDFDocument, leaf: PDFDict, page: PageId, targets: ReadonlySet<PDFStream>, room: number): { hits: RemnantPageHits; unlocated: number }`

- [ ] **Step 1: Write the failing test** — 그림 하나를 1쪽·2쪽이 함께 그리는 문서다. 1쪽 그리기를 다 덮어 적용한 report 결과 `pdf`·`kept`·`goneImages` 로 본다:
  - 2쪽 `hits.rects` 하나(그 그리기 상자와 같음 — 여유 0.01), 1쪽 0.
  - 같은 그림을 2쪽 폼 안에서 그리면 rects 0·unlocated 1. 이 문서는 `imageDoc` 이 아니라 `syntheticBytes` 를 직접 불러 `xobjects` 에 그림 `Im0` 과 그것을 그리는 폼 `Fm0` 을 함께 두고 2쪽이 `Fm0` 을 쓰게 짓는다(`remnant-docs.ts` 에 `imageInFormDoc` 으로 둔다).
  - 대상이 아닌 그림은 무시.
  - `"too-many"` 쪽은 unlocated 1.
- [ ] **Step 2: Run** `node --test src/engine/remnant-image-draws.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement**

```ts
// src/engine/remnant-image-draws.ts — 남은 곳 찾기(스펙 6.5) — build-remnant.ts 와 무관. 같은 그림의 다른 그리기(D11)
export function imageDrawHits(pdf: PDFDocument, leaf: PDFDict, page: PageId, targets: ReadonlySet<PDFStream>, room: number) {
  const ctx = pdf.context;
  const res = pageResources(ctx, leaf); // build-resource-graph.ts
  const content = readPageContent(ctx, leaf);
  if (content === null) return { hits: emptyHits(page), unlocated: 0 };
  const draws = listImageDraws(ctx, content, res);
  if (draws === "too-many") return { hits: emptyHits(page), unlocated: drawsInResources(ctx, res, targets) };
  const rects: Box[] = [];
  for (const d of draws) {
    const stream = xobjectStream(ctx, res, d.name); // 쪽 /XObject 사전의 그 이름
    if (stream !== undefined && targets.has(stream)) rects.push(boundsOf(unitSquare(d.matrix)));
  }
  const unlocated = formsDrawingTargets(ctx, res, targets); // 쪽 자원의 폼이 대상을 자원으로 가진 수
  return { hits: toPageHits(rects, page, pageGeometry(ctx, leaf).box, room), unlocated };
}
```

  (`pageResources`·`readPageContent`·`pageGeometry` 의 실제 시그니처는 읽고 맞춘다. `toPageHits` 는 과제 5 의 `remnant-page-hits.ts` 에서 export 한 합치기·상한 함수를 쓴다 — 두 파일이 쓰므로 거기 둔다.)
- [ ] **Step 4: Run** — Expected: PASS
- [ ] **Step 5: Commit** — 「엔진: 같은 그림의 다른 그리기 찾기 — 5단계 B3 과제 6」

### Task 7: 엔진 — 주석·양식·책갈피·목적지·레이블·OCG 출처

**먼저 읽는다:** `src/engine/build-annots.ts:11`(annotsOn), `src/engine/build-forms.ts:19–24`(FORM_MAX_NODES·isFieldKid), `src/engine/build-outline-walk.ts`, `src/engine/build-trees.ts:9–10`(TREE_MAX_DEPTH·TREE_MAX_NODES·treeEntries), `src/engine/build-dest-names.ts`(nameKey), `src/engine/build-layers.ts`.

**Files:**
- Create: `src/engine/remnant-place.ts`, `src/engine/remnant-annots.ts`, `src/engine/remnant-names.ts`, 시험 셋. `remnant-docs.ts` 에 `plantDoc` 을 더한다.

**Interfaces:**
- Consumes: `decodePdfText`(과제 4), `foldRemnant`·`findTerms`·`mergeSpans`·`xmlText`(과제 1)
- Produces:

```ts
// src/engine/remnant-place.ts
export interface RemnantPlace { readonly source: RemnantDocSource; readonly owner: PDFDict; readonly key: string; readonly index?: number }
export interface SourceScan { readonly places: readonly RemnantPlace[]; readonly hits: number; readonly limited: boolean; readonly unreadable: number }
/** 글 하나를 접어 찾고 걸린 곳 수(합친 구간 수)를 돌려준다 — 모든 출처가 이것 하나를 쓴다(D8) */
export function scanString(index: TermIndex, text: string): number;
export class SourceTally { /* add(place, text) · limit() · unreadable() · result(): SourceScan — 문자열 수 상한 REMNANT_SOURCE_STRINGS_MAX */ }
// src/engine/remnant-annots.ts
export function scanAnnotsAndFields(pdf: PDFDocument, kept: readonly PDFRef[], index: TermIndex): Record<"annot" | "field", SourceScan>;
// src/engine/remnant-names.ts
export function scanNames(pdf: PDFDocument, index: TermIndex): Record<"outline" | "dest" | "label" | "layer", SourceScan>;
```

- [ ] **Step 1: Write the failing tests** — `plantDoc(plants: Partial<Record<RemnantDocSource, string>>, enc?: "pdfdoc" | "utf16be" | "utf16le" | "utf8")` 를 둔다. 글꼴은 GC23, 저수준 `ctx.obj` 로 다음을 짓는다:
  - 주석 `/Contents`·`/RC`(문자열·스트림)·`/T`·`/Subj`
  - 필드 `/V`(문자열·이름)·`/DV`·`/Opt`(쌍)·`/TU`
  - 책갈피 2단
  - `/Names /Dests` 두 단 나무 + 카탈로그 `/Dests`
  - `/PageLabels` 의 `/P`
  - OCG `/Name` + `/Order` 이름표

  시험:
  - 출처마다 심은 낱말 `KIM-7731`(줄 일부)이 그 출처 hits 1.
  - 인코딩 네 갈래 모두 찾는다.
  - 위젯의 `/Contents` 는 `annot` 이 아니다.
  - 고리(책갈피 `/Next` 가 자기 자신)와 깊이 33 이름 트리에서는 멈추고 `limited` 참.
  - 깨진 `/RC` 스트림은 `unreadable` 1(던지지 않음 — GC28).
- [ ] **Step 2: Run** `node --test src/engine/remnant-place.test.ts src/engine/remnant-annots.test.ts src/engine/remnant-names.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement**

```ts
// src/engine/remnant-place.ts
export function scanString(index: TermIndex, text: string): number {
  return mergeSpans(findTerms(index, foldRemnant(text).text)).length;
}
// src/engine/remnant-annots.ts 뼈대
const ANNOT_KEYS = ["Contents", "RC", "T", "Subj"] as const;
const FIELD_KEYS = ["V", "DV", "TU"] as const;
export function scanAnnotsAndFields(pdf: PDFDocument, kept: readonly PDFRef[], index: TermIndex) {
  const c = pdf.context;
  const annot = new SourceTally("annot", index);
  for (const [d] of annotsOn(c, kept)) {
    if (isWidget(d)) continue;
    for (const key of ANNOT_KEYS) annot.add({ source: "annot", owner: d, key }, textOf(c, d.get(N(key)))); // RC 스트림은 xmlText
  }
  const field = new SourceTally("field", index);
  walkFields(c, pdf.catalog, (d) => {             // build-forms.ts 의 한도·고리 규칙, 넘으면 field.limit()
    for (const key of FIELD_KEYS) field.add({ source: "field", owner: d, key }, textOf(c, d.get(N(key))));
    optEntries(c, d).forEach((t, i) => field.add({ source: "field", owner: d, key: "Opt", index: i }, t));
  });
  return { annot: annot.result(), field: field.result() };
}
```

  `textOf` 는 `remnant-place.ts` 에 둔다(문자열·이름은 `decodePdfText`, 스트림은 `decodePDFRawStream` → `xmlText`. 실패는 `null` → `unreadable`). `scanNames` 는 책갈피(`outlineEntries`), 이름 트리(`treeEntries` — 쌍 번호를 `index` 로), 카탈로그 `/Dests` 열쇠, `/PageLabels` `/Nums` 의 `/P`, OCG `/Name`·`/Order`·`/Configs`·`/D` 의 `/Name` 을 같은 `SourceTally` 로 센다.
- [ ] **Step 4: Run** — Expected: PASS
- [ ] **Step 5: Commit** — 「엔진: 주석·양식·책갈피·목적지·레이블·레이어 이름 찾기 — 5단계 B3 과제 7」

### Task 8: 엔진 — 문서 정보·XMP·대체 글·첨부·JS 있음

**먼저 읽는다:** `src/engine/build-structure-walk.ts:19–24`(한도·StructWalk), `src/engine/redact-marked.ts`(ALT_KEYS:13·PropertyRename:19·altTextPatches:151), 쪽 내용 낱말 읽기(`redact-scan-res.ts`·`line-resources.ts` 의 BDC 처리), `src/engine/build-walk-budget.ts`.

**Files:**
- Create: `src/engine/remnant-meta.ts`, `src/engine/remnant-alt.ts`, `src/engine/remnant-attach.ts`, `src/engine/remnant-sources.ts`, 시험 넷

**Interfaces:**
- Produces:
  - `scanMeta(pdf, index): Record<"info" | "xmp", SourceScan>` — 트레일러에서 닿는 모든 `/Metadata` 스트림, 같은 스트림은 한 번.
  - `scanStructAlt(pdf, index): SourceScan` — source "alt".
  - `scanMarked(pdf, leaf, index): { scan: SourceScan; altKept: number }` — 쪽 내용과 쪽 `/Properties`. 폼 안은 `altKept` 셈만(D17).
  - `countAttachments(pdf, kept): { attachments: AttachPlaces; scripts: number }` — D20: 이름 트리 + FileAttachment 주석 + 닿는 모든 `/AF` 의 항목을 **자리로** 모은다(`AttachPlaces = { tree: PDFDict | null; treeEntries: number; annots: readonly { dict: PDFDict; page: PageId }[]; afHolders: readonly PDFDict[]; afEntries: number }`). 지우기는 이 모은 자리를 처리한다(D15 N7 — 지우는 동안 다시 찾지 않는다).
  - `searchDocSources(pdf, kept, index, step: () => Promise<void>, sources: ReadonlySet<RemnantDocSource> = ALL_SOURCES): Promise<DocScan>`. 빠진 출처는 훑지 않고 빈 `SourceScan` 을 둔다. `PIXEL_SOURCES = new Set(["annot", "field"])` 는 쪽 미리보기의 걸이가 쓴다(D25 ⑤ — 화소를 바꾸는 출처만).
  - `interface DocScan { readonly scans: Readonly<Record<RemnantDocSource, SourceScan>>; readonly attachments: AttachPlaces; readonly scripts: number; readonly altKept: number }` — 보고의 `attachments` 수는 `treeEntries + annots.length + afEntries`

- [ ] **Step 1: Write the failing tests** — `plantDoc` 에 다음을 더한다:
  - `/Info`(Title·Comments)
  - 카탈로그 XMP(요소 글·속성 값 둘 다), 그림 XMP, UTF-16 XMP, 깨진 Flate XMP(→ unreadable 1)
  - 구조 요소 `/Alt`·`/ActualText`·`/E`
  - 쪽 내용 `/Span << /ActualText (KIM-7731) >> BDC … EMC`, `/Properties` 이름 사전의 대체 글, 폼 안 BDC(→ altKept 1)
  - `/EmbeddedFiles` 2개, FileAttachment 주석 1, 그림 XObject 의 `/AF` 1, `/Names /JavaScript` 1

  시험:
  - 출처마다 hits 1.
  - attachments 4(이름 트리 2 + 주석 1 + `/AF` 1), scripts 1.
  - **`/AF` 만 있는 문서 → attachments 1.**
  - 출처 걸음에서 `step` 이 네 번 불린다.
  - 쓸기로 닿지 않게 된 옛 XMP 스트림(트레일러에서 끊음)은 세지 않는다.
  - `sources = PIXEL_SOURCES` 면 `annot`·`field` 밖 출처의 hits 가 0 이다(심은 것이 있어도).
- [ ] **Step 2: Run** `node --test src/engine/remnant-meta.test.ts src/engine/remnant-alt.test.ts src/engine/remnant-attach.test.ts src/engine/remnant-sources.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement**

```ts
// src/engine/remnant-sources.ts — 출처 걸음 넷(D14)
export async function searchDocSources(pdf: PDFDocument, kept: readonly PDFRef[], index: TermIndex, step: () => Promise<void>, sources = ALL_SOURCES): Promise<DocScan> {
  // 각 걸음은 sources 에 든 출처만 훑는다(아래는 모두 든 경우의 뼈대)
  const af = scanAnnotsAndFields(pdf, kept, index);
  await step();
  const names = scanNames(pdf, index);
  await step();
  const meta = scanMeta(pdf, index);
  await step();
  const alt = scanStructAlt(pdf, index);
  await step();
  const { attachments, scripts } = countAttachments(pdf, kept);
  return { scans: { ...af, ...names, ...meta, alt, marked: EMPTY_SCAN }, attachments, scripts, altKept: 0 }; // marked·altKept 는 쪽 걸음(과제 9)이 채운다
}
// src/engine/remnant-meta.ts 뼈대 — 닿는 객체만(D10)
export function scanMeta(pdf: PDFDocument, index: TermIndex) {
  const info = new SourceTally("info", index);
  const infoDict = pdf.context.lookup(pdf.context.trailerInfo.Info);
  if (infoDict instanceof PDFDict) for (const [k, v] of infoDict.entries()) info.add({ source: "info", owner: infoDict, key: k.decodeText() }, textOf(pdf.context, v));
  const xmp = new SourceTally("xmp", index);
  for (const holder of reachableHolders(pdf, "Metadata")) {   // 트레일러에서 닿는 사전 가운데 /Metadata 를 가진 것(쓸기의 닿음 걷기와 같은 규칙, 한도 STRUCT_MAX_NODES)
    const s = pdf.context.lookup(holder.get(N("Metadata")));
    if (!(s instanceof PDFStream)) continue;
    const text = xmpTextOf(s);                                   // 바이트 상한·TextDecoder·xmlText, 실패면 null
    if (text === null) xmp.unreadable(); else xmp.add({ source: "xmp", owner: holder, key: "Metadata" }, text);
  }
  return { info: info.result(), xmp: xmp.result() };
}
```

  `reachableHolders(pdf, key)` 는 `remnant-attach.ts` 에도 쓰이므로 `remnant-place.ts` 에 둔다(트레일러 `/Root`·`/Info` 에서 시작하는 걷기, 본 객체는 다시 보지 않음, 한도 넘으면 `limited`). `scanMarked` 는 쪽 내용을 `redact-marked.ts` 가 쓰는 낱말 읽기로 훑어 `BDC` 피연산자 사전의 `ALT_KEYS` 문자열과 `/Properties` 이름의 사전 값을 센다. 폼 안(`Do` 로 들어가는 폼 내용)은 셈만 한다.
- [ ] **Step 4: Run** — Expected: PASS
- [ ] **Step 5: Commit** — 「엔진: 문서 정보·XMP·대체 글 찾기와 첨부·JS 있음 — 5단계 B3 과제 8」

### Task 9: 엔진 — 가리기 계획 안의 남은 곳 찾기와 걸이 자리

**먼저 읽는다:** `src/engine/redact-requests.ts:38–70`(runRedactPlan — :61 에서 `pdf` 를 버리고 `report` 만 받음, 상태는 :39 `markApplied(req.state, …)`), `src/engine/build.ts:141–146`(RedactOptions — `mode` 가 이미 있다)·`185–213`(rewritePipeline — `early` :201, `reach = discardRemoved(pdf, rebuilt)` :204, 그 `reach` 를 쓰는 :205·:210–211), `src/engine/build.ts:87–100`(discardRemoved), `src/engine/build-context.ts:13–28`(BuildCtx·`makeBuildCtx(pdf, rebuilt)`), `src/engine/build-pages.ts:11–13·53–61·211–228`(kept), `src/engine/client.ts:319–341`.

**Files:**
- Create: `src/engine/remnant-search.ts`, `src/engine/remnant-search.test.ts`, `src/engine/remnant-plan.ts`(계획 요청의 남은 곳 걸음 — `redact-requests.ts` 를 키우지 않게), `src/engine/build-scrub-hook.ts`, `src/engine/build-scrub-hook.test.ts`
- Modify(걸이만): `src/engine/redact-requests.ts`(`rewritePipeline` 의 `pdf` 를 받고 `remnantStep` 한 줄), `src/engine/build.ts`(:204 의 세 줄 — 아래), `src/engine/protocol.ts` 주석의 총량 식, `src/engine/build-notices.ts`(`RewriteReport.scrubs` 칸 한 줄)

**Interfaces:**
- Consumes: 과제 1·2·3·4·5·6·8
- Produces:

```ts
// src/engine/remnant-search.ts
export interface RemnantInput {
  readonly pdf: PDFDocument; readonly kept: readonly PDFRef[]; readonly order: readonly PageId[];
  readonly terms: readonly string[]; readonly termsDropped: number; readonly unmapped: number;
  readonly goneImages: ReadonlySet<PDFStream>; readonly areasOn: (page: PageId) => number;
}
/** 쪽 걸음 + 출처 걸음 한 번(D15). 보고와, 그 보고를 만든 DocScan(엔진 안에서만 — 셈·쪽을 낸다) */
export function searchRemnants(input: RemnantInput, tick: () => Promise<void>): Promise<{ report: Omit<RemnantReport, "scrubsIf" | "scrubPages">; scan: DocScan }>;
export const remnantUnits = (pageCount: number): number => pageCount + REMNANT_SOURCE_STEPS;
// src/engine/remnant-plan.ts
/** 말 목록(D15): 앞서 실은 말은 통째로 먼저 남기고, 남은 자리만큼 지금 뺀 글자의 새 말을 D3 ⑤ 차례로 자름(m12) */
export function planTermList(removed: readonly RemovedLine[], stored: readonly string[]): { terms: readonly string[]; dropped: number };
/** 계획 요청의 남은 곳 걸음: 단계 "remnant" 알림 → searchRemnants 한 번 → 깃발마다 셈·쪽 */
export function remnantStep(pdf: PDFDocument, report: RewriteReport, state: DocState, tick: () => Promise<void>): Promise<RemnantReport>;
// src/engine/build-scrub-hook.ts
export interface ScrubHookResult { readonly counts: Partial<Record<ScrubFlag, ScrubCounts>>; readonly reach: Reach; readonly pdfaStripped: boolean }
/** 저장·미리보기·추출의 지우기(D15). scrubsInEffect 가 거짓이면 null. report 모드에서는 부르지 않는다 */
export function scrubAfterSweep(ctx: BuildCtx, state: DocState): Promise<ScrubHookResult | null>;
```

  `remnantStep` 안: `const { terms, dropped } = planTermList(report.redactions.removedLines, state.scrubs.terms)` → `const { report: r, scan } = await searchRemnants({ …, terms, termsDropped: dropped }, tick)` → `scrubsIf = Object.fromEntries(SCRUB_FLAGS.map((f) => [f, scrubCountsOf(scan, f)]))`(과제 10 — 그때까지는 `NO_SCRUBS_IF`) → `scrubPages = scrubPagesOf(scan, kept, order)`(과제 11·13 이 `found`·`attachments` 의 곳을 쪽으로 바꾸는 규칙을 채운다 — 그때까지는 빈 배열) → `{ ...r, scrubsIf, scrubPages, termList: terms }`.

- [ ] **Step 1: Write the failing tests**
  - ① 세 쪽 문서 `remnantDoc([["KIM 7731 A"], ["KIM 7731"], ["none"]])` 에서 1쪽 "KIM 7731" 을 덮는 영역으로 `redact-plan` 을 돌린다. 결과: `remnants.text` 는 2쪽 하나(rects 1), 1쪽은 0(이미 뺐다 — D1), `terms` ≥ 3, `termList` 에 `kim7731`.
  - ② **쪽 조작 뒤**: 같은 문서에서 3쪽 지우기 + 빈 쪽 끼우기 + 차례 바꾸기(2쪽을 맨 앞으로)를 한 상태로 돌리면, `remnants.text[0].page` 가 원래 2쪽의 `PageId` 이고 rects 가 그 쪽 글자 위에 있다(C2).
  - ③ 진행: board 에 쌓인 값이 `open → survey → work(…) → remnant(…)` 차례이고 `next` 는 단조 증가, 엔진 최대 `next = total - 1`, total = 1 + 1 + 0 + 1 + 3 + 4 + 1.
  - ④ 남은 곳 구간에서 그만두면 `cancelled`.
  - ⑤ 적용된 영역이 없으면 `EMPTY_REMNANTS`.
  - ⑥ **바이트 기준**: `scrubs` 가 모두 꺼진 상태(적용 영역 있음)로 `build` 한 저장 바이트의 SHA-256 이, 과제 시작 때 main `2be4e91` 에서 뽑아 시험에 박은 값과 같다(GC16-② — 두 쪽 모두 같은 고정 `now`·같은 짐으로 `build`). 기준 문서는 **2be4e91 에 있는** `redactDoc([TEXT])` + `withArea(…, AREA_A)` 를 적용한 상태로 짓는다(`remnantDoc` 은 과제 5 에서 생겨 그 커밋에 없다 — 개정 2 m7). 뽑는 법: `git worktree add ../b3-base 2be4e91` → 그 worktree 에서 같은 두 함수와 `redactSession(...).build` 를 부르는 일회용 스크립트(작업 폴더 밖 scratch 에 둔다)로 해시를 찍는다 → `git worktree remove ../b3-base`. 과정은 보고에 남긴다.
  - ⑦ **한 번 훑기·말 목록**(N1): `searchDocSources` 를 감싼 셈틀(시험용 주입 — `remnant-search.ts` 의 `deps` 인자)로 계획 요청 한 번에 출처 걸음이 **한 번** 돈다. 걸이 `scrubAfterSweep` 는 report 모드에서 불리지 않는다(같은 셈틀로 0회). `state.scrubs.terms = ["lee5522"]` 인 상태(앞 적용)에서 새 영역이 "KIM 7731" 을 빼면 `termList` 가 `kim7731`·`lee5522` 를 다 품는다. 깃발이 모두 꺼진 상태에서도 `scrubsIf.found.bySource.annot` 이 심은 주석 수다(토글과 무관).
  - ⑧ 걸이 자리(build-scrub-hook.test.ts): `scrubsInEffect` 가 거짓이면 `null` 이고 `rewritePipeline` 의 결과 바이트가 걸이 없을 때와 같다. 적용 영역이 없는 한 쪽 상태라도 `scope: "preview"` 면 걸이가 돈다(N2).
- [ ] **Step 2: Run** `node --test src/engine/remnant-search.test.ts src/engine/build-scrub-hook.test.ts src/engine/redact-requests.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement**

```ts
// src/engine/remnant-search.ts — 남은 곳 찾기(스펙 6.5) — build-remnant.ts 와 무관
export async function searchRemnants(input: RemnantInput, tick: () => Promise<void>, deps = DEFAULT_DEPS) {
  const index = buildTermIndex(input.terms);
  const reader = createFontReader(input.pdf);
  const text: RemnantPageHits[] = [], images: RemnantPageHits[] = [];
  let unreadPages = 0, unlocated = 0, altKept = 0;
  const marked = new SourceTally("marked", index);
  for (let i = 0; i < input.kept.length; i++) {
    const leaf = input.pdf.context.lookup(input.kept[i]!, PDFDict);
    const page = input.order[i]!;
    const room = REDACT_AREAS_PER_PAGE - input.areasOn(page);
    const pg = readPageGlyphs(input.pdf, leaf, reader);
    if (pg === "unreadable") unreadPages++;
    else {
      const hay = remnantHay(pg);
      const hit = pageHits(pg, hay, mergeSpans(findTerms(index, hay.text)), page, room);
      if (hit.hits > 0) text.push(hit);
    }
    const img = imageDrawHits(input.pdf, leaf, page, input.goneImages, room);
    if (img.hits.hits > 0) images.push(img.hits);
    unlocated += img.unlocated;
    altKept += scanMarkedInto(marked, input.pdf, leaf);
    await tick();
  }
  const scan = await deps.searchDocSources(input.pdf, input.kept, index, tick);   // 출처 걸음 — 요청마다 한 번(D15)
  return { report: assemble(input, scan, { text, images, unreadPages, unlocated, altKept, marked: marked.result() }), scan };
}
```

  `build.ts` 걸이(:204 한 줄을 세 줄로 — 실제 이름 `early`·`reach`·`rebuilt`·`redact` 그대로):

```ts
const swept = discardRemoved(pdf, rebuilt);
const scrub = redact?.mode === "report" ? null : await scrubAfterSweep(makeBuildCtx(pdf, rebuilt), state); // D15 — 계획 요청은 remnantStep 이 한 번 훑는다
const reach = scrub?.reach ?? swept;                                                                       // 지웠으면 두 번째 쓸기의 닿음
```

  `RewriteReport`(build-notices.ts)에 `scrubs: ScrubHookResult | null` 칸을 이 과제에서 더해 싣는다(과제 10 이 알림·`detail` 에 쓴다 — 그래서 과제 9 의 Modify 에 `build-notices.ts` 한 줄이 든다). `early` 와 무관한 자리라 적용 영역이 없는 `scope: "preview"`·`"subset"` 상태에서도 돈다(D25). 걸이 자체에는 진행 몫이 없다 — report 에서는 부르지 않고, 저장·미리보기는 진행을 알리지 않는다(D15).

  `scrubAfterSweep` 는 `!scrubsInEffect(state)` 면 `null`(16-①·②). 아니면 `searchDocSources(ctx.pdf, ctx.rebuilt.kept, buildTermIndex(state.scrubs.terms), noTick, scope === "preview" ? PIXEL_SOURCES : ALL_SOURCES)` 한 번 → `applyScrubs`(과제 10~13 — 켜진 깃발마다 지운 자리를 센 `done`) → D26 사슬 → `sweepWithReach` → `{ counts: out.done, reach, pdfaStripped }`.

  `redact-requests.ts`: `const { pdf, report } = await rewritePipeline(…)` 로 받고, 진행은 `onTotal` 때 `n + 1 + remnantUnits(state.order.length)` 로 처음부터 전체를 잡는다(값이 되돌아가지 않게). 마무리 칸(D14)은 `rewritePipeline` 이 끝난 바로 뒤 `next` 를 하나 올리는 것으로 둔다(`RedactOptions` 에 새 콜백을 더하지 않는다 — 마무리 = `rewritePipeline` 의 나머지 전체). 그다음 `result.remnants = await remnantStep(pdf, report, state, tick)`. `tick` 은 단계 `"remnant"` 로 `next` 를 하나씩 올리고 `turn.check()` 한다.
- [ ] **Step 4: Run** 같은 명령 + `npm test` — Expected: PASS
- [ ] **Step 5: Commit** — 「엔진: 가리기 계획 안의 남은 곳 찾기와 지우기 걸이 자리 — 5단계 B3 과제 9」

### Task 10: 엔진 — [문서 정보 지우기]·[찾은 대체 글 지우기]·지우기 묶음

**먼저 읽는다:** `src/engine/build-scrub-hook.ts`(과제 9), `src/engine/redact-marked.ts:151`(altTextPatches·PropertyRename — 쪽 내용 사본 길), `src/engine/build-structure-walk.ts`, `src/engine/build-pdfa.ts:64–66`(stripPdfaIdentification — `catalogXmp(pdf)` 로 카탈로그 XMP 를 읽고 없으면 거짓), `src/engine/build.ts:230–240`(buildDocument 의 `"pdfa-removed"` 줄), `src/engine/build-notices.ts:140`(RewriteReport), `src/engine/test-support/leak-search.ts`.

**Files:**
- Create: `src/engine/scrub-meta.ts`, `src/engine/scrub-alt.ts`, `src/engine/scrub-apply.ts`, 시험 셋
- Modify(걸이만): `src/engine/build-scrub-hook.ts`(apply 모드에서 `applyScrubs` 부름), `src/engine/build-notices.ts`(`RewriteReport.scrubs: ScrubHookResult | null`), `src/engine/build.ts`(buildDocument 의 `"pdfa-removed"` 조건에 `|| report.scrubs?.pdfaStripped === true` — N6), `src/engine/build-pdfa.ts`(`catalogClaimsPdfa(pdf): boolean` export — 사적 `catalogXmp`·`hasPdfa` 를 쓰는 몇 줄)

**Interfaces:**
- Consumes: `DocScan`·`RemnantPlace`(과제 7·8), `Scrubs`(과제 3)
- Produces:

```ts
// src/engine/scrub-apply.ts
export interface ScrubOutcome { readonly done: Partial<Record<ScrubFlag, ScrubCounts>>; readonly gone: ReadonlySet<PDFDict>; readonly fieldsEmptied: boolean; readonly pdfaStripped: boolean }
/** 깃발마다 지울 대상(D15 N7) — 지우기 전 문서의 DocScan 에서만 모은다. 지우는 동안 다시 찾지 않는다 */
export interface ScrubTargets { readonly flag: ScrubFlag; /* 깃발마다 곳·사전·이름 목록 — docInfo: info 열쇠·XMP 주인, altText: 구조·BDC 곳, found: 뺄 주석·지울 열쇠·필드·책갈피·레이블·레이어·목적지, attachments: AttachPlaces */ }
export function collectTargets(scan: DocScan, flag: ScrubFlag): ScrubTargets;
export function countTargets(t: ScrubTargets): ScrubCounts;
/** 그 깃발을 켜면 지울 셈(D15) = countTargets(collectTargets(scan, flag)) — 토글과 무관. 계획(remnantStep)이 부른다 */
export const scrubCountsOf = (scan: DocScan, flag: ScrubFlag): ScrubCounts => countTargets(collectTargets(scan, flag));
export function applyScrubs(ctx: BuildCtx, scrubs: Scrubs, scan: DocScan, kept: readonly PDFRef[]): ScrubOutcome;
// src/engine/scrub-meta.ts
export function scrubDocInfo(ctx: BuildCtx, t: ScrubTargets): { counts: ScrubCounts; pdfaStripped: boolean };
// src/engine/scrub-alt.ts
export function scrubAltText(ctx: BuildCtx, t: ScrubTargets, kept: readonly PDFRef[]): ScrubCounts;
```

- [ ] **Step 1: Write the failing tests** — `plantDoc` + 영역으로 저장(`build`)한 바이트를 본다:
  - `scrubs.docInfo` 참:
    - `/Info` 에 Title·Author·Subject·Keywords 가 없고, 일치한 Comments 도 없고, 일치하지 않은 Producer 는 있다.
    - 카탈로그 `/Metadata` 가 없다. 일치한 그림 XMP 스트림은 없고, 일치하지 않은 그림 XMP 는 있다.
    - `appearsAnywhereMany(bytes, plantedForms("KIM-7731"))` 가 빈 집합이다. `plantedForms` 는 `remnant-docs.ts` 에 둔다 — latin1·UTF-16BE·UTF-16LE·UTF-8·`KIM#2D7731`·`KIM&#x2D;7731`.
    - PDF/A 표시가 있던 문서(카탈로그 XMP 에 `pdfaid:part`)는 `pdfaStripped` 참이고, `build` 의 `notices` 에 `"pdfa-removed"` 가 **한 번** 든다(N6 — 빼기 전에 판정). `docInfo` 를 끈 같은 문서도 지금처럼 `"pdfa-removed"` 한 번(기존 길).
  - `scrubs.altText` 참:
    - 구조 요소의 그 열쇠가 없다(요소는 있다).
    - 쪽 내용에 `KIM-7731` 바이트가 없고, `/Properties` 는 사본 이름으로 바뀐다.
    - 폼 안 대체 글은 남고 `altKept` 1 — 이 시험은 폼 안 글을 심지 않은 문서로 `appearsAnywhereMany` 빈 집합을 본다.
  - 깃발마다 `scrubCountsOf(scan, flag)` 의 출처별 수가 `applyScrubs` 가 그 깃발의 모은 대상을 처리하며 센 수(`done[flag]`)와 같다. `done` 은 처리 걸음이 대상 하나를 처리할 때마다 센다(셈 함수를 다시 부르지 않는다). 앞 걸음이 이미 뺀 대상도 그 깃발이 처리한 것으로 센다(N7).
  - 차례: 목적지 이름 바꾸기가 **맨 먼저** 돈다 — 시험용 걸음 기록(`deps.trace`)이 `dests → docInfo → altText → found → attachments` 다.
  - `scrubs` 가 모두 꺼져 있으면 과제 9 ⑥ 의 기준 해시와 같다.
- [ ] **Step 2: Run** `node --test src/engine/scrub-meta.test.ts src/engine/scrub-alt.test.ts src/engine/scrub-apply.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement**

```ts
// src/engine/scrub-apply.ts — 지우기 묶음(D15 N7): ① 켜진 깃발마다 대상을 **먼저 다 모은다**(지우기 전 문서의 scan) ② 차례대로 처리한다.
// 차례: 목적지 이름(과제 12 — 아무것도 빼지 않으므로 맨 먼저. 뒤에서 빼는 책갈피·링크가 바꾼 이름을 가리켜도 무해) → 문서 정보 → 대체 글
//       → 찾은 것(과제 11) → 첨부(과제 13). 각 걸음은 자기 깃발의 모은 대상만 처리하고, 처리한 대상을 그 깃발의 done 으로 센다
export function applyScrubs(ctx: BuildCtx, scrubs: Scrubs, scan: DocScan, kept: readonly PDFRef[]): ScrubOutcome {
  const on = SCRUB_FLAGS.filter((f) => scrubs[f]);
  const targets = new Map(on.map((f) => [f, collectTargets(scan, f)] as const));  // ① 지우기 전에 다 모음
  const gone = new Set<PDFDict>();
  const done: Partial<Record<ScrubFlag, ScrubCounts>> = {};
  // ② 처리 — 목적지 이름 바꾸기는 found 의 대상 가운데 dest 몫이라 found 걸음보다 먼저 따로 돈다(과제 12 가 잇는다)
  const meta = targets.has("docInfo") ? scrubDocInfo(ctx, targets.get("docInfo")!) : null;
  if (meta !== null) done.docInfo = meta.counts;
  if (targets.has("altText")) done.altText = scrubAltText(ctx, targets.get("altText")!, kept);
  return { done, gone, fieldsEmptied: false, pdfaStripped: meta?.pdfaStripped ?? false }; // 과제 11~13 이 칸을 잇는다
}
// src/engine/scrub-meta.ts
const ALWAYS = ["Title", "Author", "Subject", "Keywords"] as const;
export function scrubDocInfo(ctx: BuildCtx, t: ScrubTargets) {   // 아래의 scan.scans.info/xmp.places 는 t 가 모아 둔 같은 곳 목록이다
  const c = ctx.pdf.context;
  const info = c.lookup(c.trailerInfo.Info);
  let n = 0;
  if (info instanceof PDFDict) {
    for (const k of ALWAYS) if (info.has(N(k))) { info.delete(N(k)); n++; }
    for (const p of scan.scans.info.places) if (info.has(N(p.key))) { info.delete(N(p.key)); n++; }
  }
  // N6: PDF/A 판정은 카탈로그 XMP 를 빼기 **전에**(stripPdfaIdentification 은 카탈로그 XMP 를 읽는다). 벗기지 못해도 통째로 빼므로 표시는 사라진다
  const claimed = catalogClaimsPdfa(ctx.pdf);                       // build-pdfa.ts 새 export(catalogXmp + hasPdfa)
  const pdfaStripped = stripPdfaIdentification(ctx.pdf, false) || claimed;
  const hadCatalogXmp = ctx.pdf.catalog.has(N("Metadata"));
  ctx.pdf.catalog.delete(N("Metadata"));
  let xmp = hadCatalogXmp ? 1 : 0;
  for (const p of scan.scans.xmp.places) if (p.owner !== ctx.pdf.catalog && p.owner.has(N("Metadata"))) { p.owner.delete(N("Metadata")); xmp++; }
  return { counts: metaCounts(n, xmp), pdfaStripped };
}
// build.ts buildDocument — 기존 줄의 조건만 넓힌다(알림은 한 번)
if (!isPristine(state) && (stripPdfaIdentification(pdf, false) || report.scrubs?.pdfaStripped === true)) notices.push("pdfa-removed");
```

  `scrubAltText`: 구조 요소 곳마다 `owner.delete(N(key))`. 쪽 내용은 `scanMarked` 가 낸 바이트 자리로 `redact-marked.ts` 의 패치 꼴(열쇠·값 바이트 지움)을 만들어 **쪽 내용 사본**을 쓴다(`ctx.flateStream` → 쪽 `/Contents` 를 새 스트림으로. 원본 스트림을 다른 쪽이 나눠 쓰면 사본 — GC25). `/Properties` 는 `PropertyRename` 길(열쇠를 뺀 사본 + 새 이름 + 내용의 이름 패치)이다.
- [ ] **Step 4: Run** + `npm test` — Expected: PASS
- [ ] **Step 5: Commit** — 「엔진: 문서 정보·대체 글 지우기 — 5단계 B3 과제 10」

### Task 11: 엔진 — [찾은 것 지우기]: 주석·양식·책갈피·레이블·레이어 + 정리 사슬

**먼저 읽는다:** `src/engine/build-dependents.ts:40–57`(settleRedacted), `src/engine/build-redacted.ts:13`(Redacted), `src/engine/build-annots.ts:27`, `src/engine/build-forms.ts:79`, `src/engine/build-actions-base.ts:130`(pruneBaseActions(ctx, threadsRemoved, gone?)), `src/engine/build-outline.ts:84–106`(pruneOutline·한도 :90–94), `src/engine/build-doc-rights.ts:14`(dropXfa), `src/engine/build-structure.ts:153–166`(settleStructure — `Uncertain` 이면 `dropWholeStructure`), `src/engine/build-context.ts:13–15`(`BuildCtx.rebuilt` — 있다), `src/engine/test-support/widget-docs.ts`·`annot-docs.ts`.

**Files:**
- Create: `src/engine/scrub-found.ts`, `src/engine/scrub-fields.ts`, `src/engine/scrub-pages.ts`(`scrubPagesOf` — D25 ①), 시험 셋
- Modify(N8 — 걸이만): `src/engine/draw-annots.ts`(`writtenAnnots` 표와 적는 한 줄), `src/engine/remnant-annots.ts`(그 집합을 `notes` 로), `src/engine/remnant-sources.ts`(`DocScan.notes`), `src/engine/remnant-plan.ts`(보고에 `notes`)
- Modify(걸이만): `src/engine/build-dependents.ts`(`settleRedacted` 를 export — 본문 그대로), `src/engine/build-outline.ts`(`pruneOutline(ctx, drop?)`), `src/engine/scrub-apply.ts`, `src/engine/build-scrub-hook.ts`(지운 뒤 사슬·두 번째 쓸기)

**Interfaces:**
- Produces:
  - `scrubFound(ctx: BuildCtx, t: ScrubTargets, kept: readonly PDFRef[]): { gone: Set<PDFDict>; counts: ScrubCounts; fieldsEmptied: number; limited: number }` — `t` 는 과제 10 의 `collectTargets(scan, "found")`(지우기 전에 모은 것). 아래 뼈대의 `scan.scans.*.places` 는 `t` 가 모아 둔 같은 목록이다.
  - 메모 빼기(D18 — N8): `src/engine/draw-annots.ts` 의 `createAnnotWriter` 가 만든 사전을 `writtenAnnots(pdf): ReadonlySet<PDFDict>`(같은 파일의 `WeakMap<PDFDocument, Set<PDFDict>>`)에 적는다(:175 `dict` 를 만든 바로 뒤 한 줄). `remnant-annots.ts`(과제 7)의 주석 훑기는 이 집합의 주석을 `annot` 곳에 넣지 않고 `notes` 로 센다(`{ hits, pages }` — 쪽은 `order[i]`). `DocScan` 에 `notes` 를 더하고 보고(과제 2 `RemnantReport.notes`)에 싣는다. 적용 영역이 있으면 개체는 `objectsThenRedact`(build.ts:201) 안에서 걸이 앞에 써지므로 계획·저장 모두 이 집합이 차 있다.
  - `emptyField(c: PDFContext, field: PDFDict, keys: readonly ("V" | "DV")[]): void` — 두 값과 그 필드의 모든 위젯 `/AP` 를 지운다.
  - `dropOptItems(c, field, indices): boolean` — 지운 항목이 `/V` 였는가.
  - `pruneOutline(ctx: BuildCtx, drop?: (item: PDFDict) => boolean): number | "limited"` — `drop` 이 주어지면 한도에 걸렸을 때 통째로 지우지 않고 `"limited"` 를 돌려준다(M13).
  - 걸이 사슬: `gone` 이 비지 않았으면 `settleRedacted(ctx.pdf, ctx.rebuilt, { ...EMPTY_REDACTED, annots: gone, widgetGone: fieldsEmptied > 0 })`, 값만 지웠으면(`gone` 빈 집합) `dropXfa(ctx.pdf)` 만(D26 — m5).
  - `scrubPagesOf(scan: DocScan, kept: readonly PDFRef[], order: readonly PageId[]): RemnantReport["scrubPages"]` — `found`: `annot` 곳 가운데 `/Contents`·`/RC` 곳의 주석이 든 쪽 + `/V`·`/DV`·`/Opt` 곳 필드의 위젯이 든 쪽(쪽 `/Annots` 를 `kept` 차례로 훑어 주석 → 쪽 표를 한 번 만든다. `/T`·`/Subj`·`/TU` 만 걸린 쪽은 화소가 안 바뀌므로 넣지 않는다 — 개정 3 m9), `attachments`: FileAttachment 주석이 든 쪽. 쪽은 `order[i]`(D1).

- [ ] **Step 1: Write the failing tests** — D18 의 갈래마다 하나씩, 모두 저장 바이트를 `appearsAnywhereMany(bytes, plantedForms("KIM-7731"))` 로 본다:
  - **주석**
    - `/Contents` 가 일치한 Text 주석과 짝 팝업이 사라지고, 그 주석을 가리키던 구조 OBJR(구조 문서 — `struct-docs.ts`)도 사라진다(사슬). 바이트 전체에 심은 글이 없다.
    - `/T` 만 일치하면 주석은 남고 `/T` 만 없다.
  - **필드**
    - `/V` 일치(`widgetDoc` — 위젯 둘): 필드는 `/Fields` 에 남고 `/V`·`/DV` 가 없으며, 두 위젯 모두 `/AP` 가 없다. 다른 필드의 `/ResetForm` 동작은 그대로다. 저장 바이트 전체에 심은 값이 없다(위젯 모양 스트림 포함).
    - XFA 가 있는 문서에서는 XFA 가 빠진다(사슬의 `dropXfa`).
    - `/Opt` 의 걸린 항목만 빠지고, 그것이 `/V` 이면 `/V` 도 지운다.
    - `/TU` 만 일치하면 열쇠만 지운다.
  - **책갈피**: 일치 항목이 빠지고 자식이 그 자리로 올라간다. 한도를 넘는 책갈피 나무에서는 `limited` 이고 나무가 그대로다.
  - **레이블**: `/P` 만 없고 `/S` 는 남는다.
  - **레이어**: OCG 이름이 `레이어 1` 로, `/Order` 이름표도 바뀌고, 보이기(`/OFF` 목록)는 그대로다.
  - **직접 쓴 메모**(N8): 상태에 메모 개체(`NoteObject` — 글 "KIM-7731 확인")를 둔 문서에서 `found` 를 켜고 저장하면, 그 메모 주석(`/NM` `modifypdf-…`)이 저장 바이트에 **남고**, `remnants.notes` 가 `{ hits: 1, pages: [그 쪽] }`, `scrubsIf.found.annotsRemoved` 에 들지 않는다. 같은 글을 품은 **바탕** Text 주석(앞서 이 앱으로 저장해 `/NM` 이 `modifypdf-` 로 시작하는 것 포함)은 빠진다.
  - **값만 지울 때 구조 나무**: 구조 나무가 `Uncertain` 으로 판정되는 문서(`struct-docs.ts` 의 판정 불가 꼴)에서 필드 값만 지우면 `/StructTreeRoot` 가 남는다(m5 — `settleRedacted` 를 부르지 않음). 같은 문서에서 주석을 통째로 빼면 지금 B1 처럼 구조 전체가 빠지고 `tagsRemoved` 알림이 난다(위험 15).
  - **`scrubPagesOf`**: 1쪽 Text 주석(`/Contents` 일치)·2쪽 위젯(값 일치)·3쪽 FileAttachment·4쪽 `/T` 만 일치한 주석 → `found` = [1쪽, 2쪽의 PageId](4쪽 없음 — m9), `attachments` = [3쪽]. 차례를 바꾼 상태에서도 PageId 가 맞다.
  - **기존 동작**: `pruneOutline` 의 기존 시험이 그대로 통과한다.
- [ ] **Step 2: Run** `node --test src/engine/scrub-found.test.ts src/engine/scrub-fields.test.ts src/engine/scrub-pages.test.ts src/engine/build-outline.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement**

```ts
// src/engine/scrub-found.ts — [찾은 것 지우기](D18). 통째로 빼는 것은 /Contents·/RC 가 걸린 주석뿐
export function scrubFound(ctx: BuildCtx, t: ScrubTargets, kept: readonly PDFRef[]) {   // scan.scans.* = t 가 모아 둔 목록
  const c = ctx.pdf.context;
  const gone = new Set<PDFDict>();
  let keysCleared = 0, fieldsEmptied = 0;
  for (const p of scan.scans.annot.places) {
    if (p.key === "Contents" || p.key === "RC") gone.add(p.owner);
    else { p.owner.delete(N(p.key)); keysCleared++; }
  }
  dropAnnotsFromPages(c, kept, gone);                       // 쪽 /Annots 사본에서 뺀다 — 짝 팝업은 settleAnnotPairs 가(사슬)
  const byField = groupBy(scan.scans.field.places, (p) => p.owner);
  for (const [field, places] of byField) {
    const values = places.filter((p) => p.key === "V" || p.key === "DV").map((p) => p.key as "V" | "DV");
    const opts = places.filter((p) => p.key === "Opt").map((p) => p.index!);
    if (opts.length > 0 && dropOptItems(c, field, opts)) values.push("V");
    if (values.length > 0) { emptyField(c, field, values); fieldsEmptied++; }
    if (places.some((p) => p.key === "TU")) { field.delete(N("TU")); keysCleared++; }
  }
  const outline = pruneOutline(ctx, (item) => scan.scans.outline.places.some((p) => p.owner === item));
  clearLabelPrefixes(scan.scans.label.places);
  renameLayers(c, ctx.pdf.catalog, scan.scans.layer.places);
  return { gone, fieldsEmptied, annotsRemoved: gone.size, keysCleared, limited: outline === "limited" ? 1 : 0 };
}
```

  `build-scrub-hook.ts`(apply 모드):

```ts
const out = applyScrubs(ctx, state.scrubs, scan, ctx.rebuilt.kept);
if (out.gone.size > 0) {
  settleRedacted(ctx.pdf, ctx.rebuilt, { ...EMPTY_REDACTED, annots: out.gone, widgetGone: out.fieldsEmptied }); // B1 사슬 그대로(D26)
} else if (out.fieldsEmptied) {
  dropXfa(ctx.pdf);                                                       // 값만 지웠다 — 구조 나무는 건드리지 않는다(D26, m5)
}
const { reach } = sweepWithReach(ctx.pdf);
```

  (`EMPTY_REDACTED` 는 `build-redacted.ts` 에 더한다. 빈 집합·빈 표. `ctx.rebuilt` 는 `BuildCtx` 에 있다 — build-context.ts:13–15, `makeBuildCtx(pdf, rebuilt)` 가 채운다.) `remnantStep`(과제 9)의 `scrubPages` 를 이 과제의 `scrubPagesOf` 로 채운다(두 칸 모두).
- [ ] **Step 4: Run** + `npm test` — Expected: PASS
- [ ] **Step 5: Commit** — 「엔진: 찾은 주석·양식 값·책갈피·레이블·레이어 이름 지우기와 정리 사슬 — 5단계 B3 과제 11」

### Task 12: 엔진 — 목적지 이름 바꾸기와 가리키는 곳 고치기

**먼저 읽는다:** `src/engine/build-dest-names.ts`(nameLookup·nameKey — 2차 표), `src/engine/build-trees.ts`, `src/engine/build-context.ts:52–74`(destTarget·gotoDest), `src/engine/build-actions.ts`, `node_modules/@cantoo/pdf-lib/src/core/PDFContext.ts:214`(enumerateIndirectObjects).

**Files:**
- Create: `src/engine/scrub-dests.ts`, `src/engine/scrub-dest-refs.ts`, `src/engine/scrub-dests.test.ts`
- Modify(걸이만): `src/engine/scrub-apply.ts`(`renameDests` 를 처리 걸음의 **맨 앞**에 부른다 — 문서 정보·대체 글·찾은 것·첨부보다 먼저, 과제 10 의 차례 주석 그대로. 대상은 `collectTargets(scan, "found")` 의 dest 몫)

**Interfaces:**
- Produces:
  - `renameDests(ctx: BuildCtx, found: readonly RemnantPlace[]): number` — 바꾼 이름 수(D19).
  - `newDestNames(taken: ReadonlySet<string>, takenDecoded: ReadonlySet<string>, n: number): string[]`.
  - `rewriteDestRefs(c: PDFContext, renames: ReadonlyMap<string, string>): number` — 고친 참조 수. `scrub-dest-refs.ts` 에 둔다.

- [ ] **Step 1: Write the failing tests** — `plantDoc` 의 목적지에 다음 참조를 단다:
  - 링크 `/Dest (KIM-7731)`(문자열)
  - 링크 `/A << /S /GoTo /D /KIM-7731 >>`(이름 — 카탈로그 `/Dests`)
  - 책갈피 `/A` 의 `/Next` 사슬 두 번째 GoTo
  - `/OpenAction`, 위젯 `/AA /U`
  - `GoToR` 하나

  시험:
  - ① 바꾼 뒤 이름 트리·카탈로그 `/Dests` 에 심은 말이 없고, 저장 바이트 `appearsAnywhereMany` 가 빈 집합이다.
  - ② **바꾸기 전후 모든 링크·책갈피·OpenAction·동작 사슬의 목적지를 `nameLookup` + `destTarget` 으로 풀면 같은 쪽 객체**다(9.1 ③).
  - ③ 꼴을 지킨다(문자열은 문자열, 이름은 이름).
  - ④ `GoToR` 의 `/D` 는 그대로다.
  - ⑤ 기존에 `dest-1` 이 있으면 새 이름은 `dest-2` 다. UTF-16 으로 `dest-1` 을 쓴 열쇠가 있어도 겹치지 않는다.
  - ⑥ 이름 트리 잎이 바이트 사전순이다.
- [ ] **Step 2: Run** `node --test src/engine/scrub-dests.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement**

```ts
// src/engine/scrub-dest-refs.ts — 모든 간접 객체와 그 안 직접 사전을 걷는다(본 사전은 다시 보지 않음, 깊이 STRUCT_MAX_DEPTH)
export function rewriteDestRefs(c: PDFContext, renames: ReadonlyMap<string, string>): number {
  let n = 0;
  const seen = new Set<PDFObject>();
  const visit = (o: PDFObject | undefined, depth: number): void => {
    if (o === undefined || depth > STRUCT_MAX_DEPTH || seen.has(o)) return;
    seen.add(o);
    if (o instanceof PDFArray) { o.asArray().forEach((x) => visit(x, depth + 1)); return; }
    const d = o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null;
    if (d === null) return;
    n += swapName(d, "Dest", renames);
    if (d.get(N("S")) === N("GoTo")) n += swapName(d, "D", renames);     // GoToR·GoToE 는 바꾸지 않는다
    for (const [, v] of d.entries()) if (!(v instanceof PDFRef)) visit(v, depth + 1);
  };
  for (const [, obj] of c.enumerateIndirectObjects()) visit(obj, 0);
  return n;
}
/** 값이 옛 이름(nameKey 규칙)이면 같은 꼴(이름·문자열)로 새 이름을 단다 */
function swapName(d: PDFDict, key: string, renames: ReadonlyMap<string, string>): number { /* PDFName → PDFName.of(new), PDFString/PDFHexString → PDFString.of(new) */ }
```

  `renameDests`: 일치한 이름 열쇠를 모아 `newDestNames` 로 새 이름을 정한다. 이름 트리는 `treeEntries` 로 모든 쌍을 읽어 바꾼 뒤 바이트순으로 정렬한 평평한 잎 `{ /Names [...] }` 하나로 `/Names /Dests` 를 갈아 끼운다. 카탈로그 `/Dests` 는 새 사전으로 만들고, 그다음 `rewriteDestRefs` 를 부른다.
- [ ] **Step 4: Run** + `npm test` — Expected: PASS
- [ ] **Step 5: Commit** — 「엔진: 목적지 이름 바꾸기와 가리키는 곳 고치기 — 5단계 B3 과제 12」

### Task 13: 엔진 — [첨부 파일 모두 빼기]·저장 알림·미리보기 반영·셈 동등

**먼저 읽는다:** `src/engine/build-notices.ts:44–167`, `src/app/download-text.ts:126–145`, `src/engine/page-preview.ts:1–60·187–201`(buildPreview — `previewState` 를 다시 부르고 :195 의 `copy` 조건으로 길을 고름), `src/core/preview-state.ts`, `src/core/scrubs.ts`(과제 3), `src/app/redact-reduce.ts`·`redact-apply-reduce.ts`(reduceCommit), `docs/stage5-notes.md` B2 넘김 M2.

**Files:**
- Create: `src/engine/scrub-attachments.ts`, `src/engine/scrub-attachments.test.ts`, `src/app/redact-scrub-text.ts`, `src/app/redact-scrub-text.test.ts`, `src/engine/scrub-equal.test.ts`, `src/engine/preview-scrub.test.ts`
- Modify(걸이만): `src/engine/scrub-apply.ts`, `src/engine/build-notices.ts`(`BuildDetail.scrubs: Partial<Record<ScrubFlag, ScrubCounts>> | null`), `src/app/split-text.ts`·`split-text.test.ts`(`mergeNotices` 가 `detail.scrubs` 를 합친다 — 개정 3 m11), `src/app/download-text.ts`(`redactDownloadLines` 가 `scrubLines` 를 import), `src/engine/page-preview.ts`(:195 `copy` 조건에 `&& !scrubsInEffect(one)` — D25 ⑤)

**Interfaces:**
- Produces:
  - `dropAttachments(ctx: BuildCtx, places: AttachPlaces, kept: readonly PDFRef[]): { counts: ScrubCounts; gone: Set<PDFDict> }` — D20: **지우기 전에 모은** 자리(과제 8 `AttachPlaces`)를 처리한다. 이름 트리 삭제, FileAttachment 주석을 `gone` 에(앞 `found` 걸음이 이미 뺐어도 그 대상으로 센다 — N7), 모은 `/AF` 주인에서 `/AF` 삭제. 다시 찾지 않는다.
  - `scrubLines(done: Partial<Record<ScrubFlag, ScrubCounts>>): string[]` — 깃발마다 한 줄, 0 칸은 빼고 잇는다(겹친 곳은 깃발마다 — D15). 예:
    - "문서 정보 4개·XMP 1개·대체 글 2개를 지웠습니다."
    - "주석 1개를 뺐고 양식 칸 1개의 값을 지웠습니다(칸은 남고 비어 보입니다)."
    - "목적지 이름 1개를 바꿨습니다."
    - "첨부 파일 2개를 뺐습니다."
  - 미리보기: 새 함수 없음. 길 고르기는 `scrubsInEffect(one)`(과제 3) 하나다 — `one` 은 `previewState` 가 좁힌 상태라 `scrubs.pages` 에 든 쪽에서만 참이다(D25 ④⑤).

- [ ] **Step 1: Write the failing tests**
  - `scrub-attachments.test.ts`:
    - 첨부 이름 트리·FileAttachment 주석·카탈로그·쪽 잎·그림 XObject·구조 요소·주석의 `/AF` 가 모두 사라진다.
    - 저장 바이트에 심은 첨부 파일 내용(평문 바이트)이 `appearsAnywhere` 로 없다.
    - 다시 세면 attachments 0이고, 문서 JS 는 남는다.
    - **`/AF` 만 있는 문서**도 첨부 1 → 빼면 내용이 없다.
  - `scrub-equal.test.ts`(**확인 창 셈 = 저장 셈 — 실제 흐름**, D15·N1 Ruling). 흐름은 앱과 같다: `redact-plan(state)` → 확인 창에서 고른 `chosen` → 리듀서 `redact-apply-commit`(`mergeScrubs(current, chosen, remnants.termList, remnants.scrubPages)`) → 그 상태로 `build` → `detail.scrubs`.
    - **첫 적용**: `current = NO_SCRUBS`, `chosen` = `found`·`attachments` 켬(나머지 끔). 켠 깃발마다, 출처마다 `remnants.scrubsIf[flag]` 의 셈(**확인 창이 그 토글에 보인 셈**)과 `detail.scrubs[flag]` 의 셈(**실제로 지운 셈** — `applyScrubs` 가 지운 자리를 센 것)이 같다. `bySource`·`destsRenamed`·`attachments`·`fieldsEmptied`·`annotsRemoved` 모두. 끈 깃발은 `detail.scrubs` 에 없다.
    - **둘째 적용**: 그 상태에 새 영역을 그려 다시 `redact-plan` → `found` 는 잠김, `docInfo` 를 새로 켬 → 같은 흐름. 새 영역의 말과 첫 적용의 말이 다 `termList` 에 들고, 깃발마다 셈이 같다.
    - **겹침**(N7 — 먼저 모으고 나중에 지움): `/Contents` 가 걸린 FileAttachment 주석 하나, 그 주석에 `/AF` 하나 → `scrubsIf.found.annotsRemoved` 1·`scrubsIf.attachments.attachments` 2(주석 1 + `/AF` 1). `found`·`attachments` 를 함께 켠 저장의 `detail.scrubs.found.annotsRemoved` 1·`detail.scrubs.attachments.attachments` 2 — `found` 걸음이 그 주석을 먼저 뺐어도 첨부 셈이 줄지 않는다. 저장 바이트에 그 주석·첨부 내용이 없다. 같은 문서에서 `attachments` 만 켠 저장도 2 다.
    - 대상 문서: `plantDoc` 전체, 그것에 쪽 지우기를 한 상태.
    - 독립 근거: 각 경우 저장 바이트에서 `appearsAnywhereMany(bytes, plantedForms(말))` 가 켠 깃발의 출처에서 빈 집합(D27).
  - `preview-scrub.test.ts`(D25 — N2·N3):
    - **영역 없는 쪽의 주석**: 적용 영역이 1쪽에만 있고 **영역이 없는** 2쪽에 일치하는 Text 주석이 있는 문서. 첫 적용 흐름으로 `found` 를 켠 상태에서 `buildPreview(held, screenPreviewState(state, p2))` 의 바이트에 그 주석이 없고(`/Annots` 가 저장 바이트의 그 쪽과 같다), 길은 subset 이다.
    - 열쇠: 그 쪽 판이 다섯째 꼴이고 `redactedView` 참. 켜기 전 판과 다르다.
    - `pages` 에 없는 3쪽(주석 없음)은 판·길·미리보기 바이트가 `found` 를 켜기 전과 같다(copy 길 그대로).
    - **적용 뒤 끼운 쪽**(위험 12): 첫 적용 흐름 뒤 `insertSource` 로 일치하는 Text 주석을 가진 다른 문서의 쪽을 끼운다. 그 쪽은 `known` 밖이라 판이 다섯째 꼴이고, `buildPreview` 가 subset 길로 가며, 미리보기 바이트에 그 주석이 없다(저장 바이트의 그 쪽 `/Annots` 와 같다).
    - **16-①**: 적용 영역이 없는 문서에 `scrubs`(손으로 `found` 를 켠 상태)를 넣어도 모든 쪽의 판·길·미리보기 바이트가 지금과 같다.
  - 추출(위험 14): 첫 적용 흐름의 상태에서 영역이 없는 2쪽만 `subsetState` 로 뽑아 `build` 하면 그 파일에도 심은 주석 글이 없다(`appearsAnywhereMany` 빈 집합). 적용 영역이 없던 문서에서 뽑은 파일은 지금과 바이트가 같다.
  - `redact-scrub-text.test.ts`: 0 칸 생략, 필드 문구.
  - `split-text.test.ts`(m11 — 나누기 ZIP 의 내려받기 글): 구간 둘의 `detail.scrubs` 가 `{ found: {annotsRemoved: 1,…} }`·`{ found: {annotsRemoved: 2,…}, docInfo: {…} }` 이면 `mergeNotices(...).detail.scrubs` 는 **깃발마다·칸마다 더한** `found.annotsRemoved` 3 과 `docInfo` 그대로다. 어느 구간에도 없는 깃발은 없다. 모든 구간이 `null` 이면 `null`. 추출은 지금처럼 `export-run.ts:87` 의 `redactDownloadLines(source.state, out.detail, …)` 가 받는다(고칠 곳 없음).
- [ ] **Step 2: Run** `node --test src/engine/scrub-attachments.test.ts src/engine/scrub-equal.test.ts src/engine/preview-scrub.test.ts src/app/redact-scrub-text.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement**

```ts
// src/engine/scrub-attachments.ts — [첨부 파일 모두 빼기](D20)
export function dropAttachments(ctx: BuildCtx, places: AttachPlaces, kept: readonly PDFRef[]) {
  const c = ctx.pdf.context;
  if (places.tree !== null) places.tree.delete(N("EmbeddedFiles"));           // 모은 /Names 사전(과제 8)
  const gone = new Set(places.annots.map((a) => a.dict));                     // 앞 걸음이 이미 뺀 주석도 든다(N7)
  dropAnnotsFromPages(c, kept, gone);                                          // scrub-found.ts 에서 export 한 것 — 없는 항목은 그대로 지나간다
  for (const holder of places.afHolders) holder.delete(N("AF"));              // 지우기 전에 모은 주인 — 앞 걸음이 뺀 주석의 /AF 도 든다
  return { counts: attachCounts(places.treeEntries + places.annots.length + places.afEntries), gone };
}
```

  `applyScrubs` 에서 `out.gone` 에 첨부 주석을 합친다. 그러면 과제 11 의 사슬이 짝 팝업·구조 OBJR 을 정리한다. `scope: "preview"` 면 `countAttachments` 가 FileAttachment 주석만 모으고(`tree: null`·`afHolders: []`) 그래서 `dropAttachments` 도 그것만 뺀다(화소와 무관한 것은 비용만 든다). 미리보기: `page-preview.ts` :195 를 `const copy = norm.path === "copy" && !scrubsInEffect(one) && !(…hasWidget…)` 로 바꾼다. subset 길은 `rewritePipeline` 그대로라 D15 자리의 걸이를 지난다(`one.scrubs.terms` 는 전체 상태의 말 — D25).
- [ ] **Step 4: Run** + `npm test` — Expected: PASS
- [ ] **Step 5: Commit** — 「엔진: 첨부 빼기·지운 것의 알림·미리보기 반영 — 5단계 B3 과제 13」

### Task 14: 엔진 — 찾기 창 요청 `redact-find`

**먼저 읽는다:** `src/core/find-text.ts`(prepareText), `src/engine/session.ts:303–375`(차례·진행 묻기), `src/engine/client.ts:285–341`(redactPoller — 요청 종류와 단계 목록을 받게 넓힌다), `src/engine/remnant-hay.ts`(과제 5).

**Files:**
- Create: `src/engine/redact-find.ts`, `src/engine/redact-find.test.ts`
- Modify(걸이만): `src/engine/protocol-remnant.ts`(요청 `{ id; type: "redact-find"; sourceId; state; query: string; assets }`, 응답 `{ pages: readonly { page: PageId; rects: readonly Box[] }[]; matches: number; capped: number }`, 진행 묻기 `redact-find-progress`), `src/engine/protocol.ts`(EngineRequest·응답 합집합에 import), `src/engine/session.ts`(case 두 줄), `src/engine/engine-connection.ts`(꼴 검사 import), `src/engine/client.ts`(`redactFind(state, query, assets, onProgress, signal)`)

**Interfaces:**
- Produces: `runRedactFind(held, req, now, turn, board): Promise<SessionReply>`, `runRedactFindProgress(req, board)`

- [ ] **Step 1: Write the failing tests**
  - `remnantDoc([["Kim  7731"], ["kim 7731"]])` 에서 질의 "KIM 7731" → matches 2(찾기 창 fold — 공백 묶음·대소문자), 쪽마다 사각형 1. 각 사각형이 글자 판정 상자를 품는다(9.1 ④).
  - 적용된 영역 안 글자는 결과 문서에 없어 찾지 않는다.
  - 빈 질의는 MALFORMED.
  - 그만두기 → cancelled.
  - 진행은 `open → survey → work(가리기 걸음) → find(쪽마다)` 이고 `next` 가 단조 증가한다. 적용 영역이 없으면 `open → find`.
  - 쪽 지우기 뒤에도 `PageId` 가 맞다(C2 — `kept` 를 쓴다).
- [ ] **Step 2: Run** `node --test src/engine/redact-find.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement**

```ts
// src/engine/redact-find.ts — 찾기 창 [찾은 곳 가리기 표시](D21)
export async function runRedactFind(held: Held, req: RedactFindRequest, now: Date, turn: Turn, board: RedactFindBoard): Promise<SessionReply> {
  if (typeof req.query !== "string" || req.query.trim() === "") throw malformed();
  board.set(req.id, { next: 0, total: 0, phase: "open" });
  try {
    let base = 0;
    const pages = req.state.order.length;
    const opts = {
      mode: "report" as const,
      onPhase: async () => { board.set(req.id, { next: 0, total: 0, phase: "survey" }); await turn.check(); },
      onTotal: async (n: number) => { base = n; board.set(req.id, { next: 1, total: n + pages + 1, phase: "work" }); await turn.check(); },
      onProgress: async (d: number) => { board.set(req.id, { next: 1 + d, total: base + pages + 1, phase: "work" }); await turn.check(); },
    };
    const { pdf, report } = await rewritePipeline(held.sources, req.state, now, req.assets, held.images, held.lines, opts, held.redactImages);
    const needle = foldText(req.query);
    const out = await findPages(pdf, report.rebuilt.kept, req.state, needle, async (i) => {
      board.set(req.id, { next: base + i + 1, total: base + pages + 1, phase: "find" }); await turn.check();
    });
    return { response: { id: req.id, ok: true, type: "redact-find", result: out }, transfer: [] };
  } finally { board.delete(req.id); }
}
```

  `findPages` 는 같은 파일의 로컬 함수다. 쪽마다 `readPageGlyphs` → `findHay` → `hay.text` 에서 `needle` 의 모든 자리(`indexOf` 반복) → `pageHits`(room = 상한 − 그 쪽 영역 수)를 거친다. 적용된 영역이 없으면 `rewritePipeline` 은 가리기 걸음을 돌지 않으므로 `onTotal` 이 오지 않는다. 그때는 `base = 1`(열기)로 두고 바로 `find` 로 간다.
- [ ] **Step 4: Run** + `npm test` — Expected: PASS
- [ ] **Step 5: Commit** — 「엔진: 찾은 곳을 엔진 판정 상자로 — 5단계 B3 과제 14」

### Task 15: 화면 — 확인 창의 남을 곳 절과 지우기 토글

**먼저 읽는다:** `src/ui/RedactApplyDialog.tsx`(200줄 — 남은 곳 절은 새 컴포넌트로), `src/ui/redact-apply-view.ts`, `src/app/redact-flow.ts`, `src/app/redact-text.ts:100–175`(REDACT_APPLY_TEXT·OUT_OF_PROMISE — **고치지 않는다**, D29), `src/app/redact-apply-reduce.ts`(reduceCommit), `src/ui/ProgressBar.tsx`, `src/ui/useLongWait.ts`.

**Files:**
- Create: `src/ui/RedactRemnants.tsx`, `src/ui/redact-remnants-view.ts`, `src/ui/redact-remnants-view.test.ts`, `src/app/redact-remnant-text.ts`
- Modify(걸이만): `src/ui/RedactApplyDialog.tsx`(`<RedactRemnants …/>` 한 자리 + 진행 이름 고르기), `src/app/redact-flow.ts`(행동 둘 — 표시·토글 — 을 새 파일 `src/app/redact-remnant-flow.ts` 로 두고 import), `src/ui/redact-apply-view.ts`, 시험 `src/app/redact-flow.test.ts`

**Interfaces:**
- Consumes: `RemnantReport`·`ScrubCounts`(과제 2), `addRedactionsBulk`·`Scrubs`·`mergeScrubs`(과제 3)
- Produces:

```ts
// src/ui/redact-remnants-view.ts
export type RemnantAction = { readonly kind: "mark"; readonly which: "text" | "images" } | { readonly kind: "toggle"; readonly scrub: "docInfo" | "altText" | "found" | "attachments" };
export interface RemnantGroup {
  readonly title: string; readonly lines: readonly string[];
  readonly action: RemnantAction | null; readonly on: boolean; readonly locked: boolean;
}
export interface RemnantView { readonly groups: readonly RemnantGroup[]; readonly misses: readonly string[]; readonly empty: boolean }
export function remnantView(r: RemnantReport, current: Scrubs, chosen: ScrubChoice): RemnantView;
```

  문구(`src/app/redact-remnant-text.ts` — `REMNANT_TEXT`, 말·글은 어디에도 넣지 않는다 — GC29):
  - 절 제목 "남을 곳", 진행 이름 "남은 곳 찾기", 10초 문구 "문서의 다른 곳을 찾느라 시간이 걸립니다"
  - 묶음 다섯: "쪽의 글·그림", "문서 정보·XMP", "읽기용 대체 글", "주석·양식 값·책갈피·목적지 이름·쪽 레이블·레이어 이름", "첨부 파일·JavaScript"
  - 단추: "그곳도 가리기 표시"(글)·"같은 그림도 가리기 표시"(그림)·"문서 정보 지우기"·"찾은 대체 글 지우기"·"찾은 것 지우기"·"첨부 파일 모두 빼기"(토글 — `aria-pressed`, 켜지면 옆 글 "적용할 때 지웁니다")
  - 잠긴 토글 옆 글: "앞서 적용할 때 켰습니다 — 끄려면 실행 취소를 쓰세요"(최종 고침 판정 5 — 앱의 메뉴 이름 "실행 취소"에 맞춤)
  - 줄 예(셈과 쪽만):
    - "다른 쪽의 같은 글 3곳(2·5쪽)", "같은 쪽 영역 밖의 같은 글 1곳(1쪽)", "같은 그림의 다른 그리기 1곳(4쪽)"
    - "문서 정보 2곳·XMP 1곳", "구조 대체 글 1곳·표시된 내용 대체 글 2곳"
    - "주석 1곳·양식 값 1곳·책갈피 2곳·목적지 이름 1곳"
    - 토글마다 그 아래 "켜면: 주석 1개를 통째로 빼고 양식 칸 1개의 값을 지웁니다(칸은 남고 비어 보입니다)" — `remnants.scrubsIf[그 토글]` 의 셈(토글이 꺼져 있어도 보인다 — D15). 토글 사이를 더한 합계 줄은 두지 않는다(겹친 곳은 토글마다 센다)
    - 목적지 이름이 걸렸을 때: "목적지 이름을 바꾸면 다른 파일·주소에서 이 이름으로 가는 링크는 작동하지 않습니다"(위험 9)
    - "첨부 파일 2개가 있습니다(내용은 찾지 않았습니다)", "문서 JavaScript 가 있습니다(내용은 찾지 않았습니다)"
    - 직접 쓴 메모(N8 — `remnants.notes`, 토글 없음, "쪽의 글·그림" 묶음 아래 한 줄): "직접 쓴 메모에 남음 2개(3·7쪽) — [찾은 것 지우기]는 직접 쓴 메모를 지우지 않습니다. 메모를 고치거나 지워 주세요"
  - 찾지 못한 곳(`misses`):
    - "자리를 정하지 못한 그리기 1곳 — 그 쪽에서 직접 가려 주세요"
    - "읽지 못한 쪽 2쪽 — 그 쪽의 글은 찾지 못했습니다"
    - "글이 없는 글자 4개는 찾을 말이 되지 못했습니다"
    - "말이 많아 찾지 않은 말 12개가 있습니다"
    - "다 훑지 못한 출처: 책갈피(너무 큼)"
    - "폼 안의 대체 글 1곳은 지우지 못합니다"
  - 아무것도 없으면 "찾은 곳이 없습니다 — 찾는 범위는 위 목록과 같습니다"

- [ ] **Step 1: Write the failing tests** — `redact-remnants-view.test.ts`:
  - 빈 보고 → `empty` 참, 단추 없음.
  - 쪽 글 hits → `{ kind: "mark", which: "text" }`.
  - `current.docInfo` 참 → 그 묶음 `on`·`locked` 참.
  - `chosen` 만 참 → `on` 참·`locked` 거짓.
  - `remnants.notes = { hits: 2, pages: [p3, p7] }` → 메모 줄이 쪽 번호와 함께 보이고 단추가 없다. `hits` 0 이면 줄이 없다. 메모 줄에도 `termList` 의 말이 없다.
  - 꺼진 토글에도 "켜면: …" 줄이 `scrubsIf[그 토글]` 의 셈으로 보인다. 셈이 0 인 토글은 그 줄이 없다.
  - 첨부만 있으면 [첨부 파일 모두 빼기], JS 만 있으면 단추 없음.
  - **보기의 어떤 글에도 `termList` 의 말이 들지 않는다**(보고에 `termList: ["kim7731"]` 을 넣고 모든 글에서 찾는다).
  - 수 형식은 기존 num.

  흐름 시험(`redact-flow.test.ts`):
  - [그곳도 가리기 표시] → 상태에 영역(origin "remnant")이 더해지고 계산이 다시 돈다.
  - 토글은 `chosen` 만 바꾸고 상태는 그대로다.
  - [적용] → 한 이력 칸에 `applied`·`mergeScrubs(current, chosen, remnants.termList, remnants.scrubPages)` 가 든다(`scrubs.terms` = `termList`, `scrubs.pages` = 켠 깃발의 쪽).
  - 진행 단계 "remnant" 이면 진행 이름 "남은 곳 찾기".
  - `OUT_OF_PROMISE` 가 그대로다.
- [ ] **Step 2: Run** `node --test src/ui/redact-remnants-view.test.ts src/app/redact-flow.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement**

```ts
// src/ui/redact-remnants-view.ts 뼈대
export function remnantView(r: RemnantReport, current: Scrubs, chosen: ScrubChoice): RemnantView {
  const toggle = (scrub: ScrubFlag, title: string, lines: string[]): RemnantGroup | null =>
    lines.length === 0 ? null : { title, lines: [...lines, ...ifLines(r.scrubsIf[scrub])], action: { kind: "toggle", scrub }, on: current[scrub] || chosen[scrub], locked: current[scrub] };
  const groups = [
    pageGroup(r),                                                            // 쪽 글·그림 — mark 행동
    toggle("docInfo", REMNANT_TEXT.groupInfo, infoLines(r)),
    toggle("altText", REMNANT_TEXT.groupAlt, altLines(r)),
    toggle("found", REMNANT_TEXT.groupFound, foundLines(r)),
    attachGroup(r, current, chosen),
  ].filter((g): g is RemnantGroup => g !== null);
  const misses = missLines(r);
  return { groups, misses, empty: groups.length === 0 && misses.length === 0 };
}
```

  `RedactRemnants` 는 남은 곳 절만 그린다. 계산 중에는 그리지 않는다(진행률 바 하나만 — 한 데이터 경계에 표시 하나). 단추는 토글(`aria-pressed`)이고, 잠긴 토글은 `disabled` + 옆 글로 둔다.
- [ ] **Step 4: Run** + `npm test` + `npm run typecheck` — Expected: PASS
- [ ] **Step 5: Commit** — 「화면: 확인 창의 남을 곳과 지우기 선택 — 5단계 B3 과제 15」. 보고에 로딩 한 줄: 확인 창 진행률 바에 남은 곳 구간을 더했다(총량을 앎).

### Task 16: 화면 — 찾기 창 [찾은 곳 가리기 표시]

**먼저 읽는다:** `src/ui/FindBar.tsx`, `src/viewer/find-search.ts`(일치 수), `src/ui/redact-chunk.ts`(loadRedactUi — 찾기 창은 첫 화면이므로 단추를 눌렀을 때 받는다), `src/ui/useDelayGate.ts`, `src/ui/useLongWait.ts`.

**Files:**
- Create: `src/ui/FindMarkButton.tsx`, `src/app/redact-find-flow.ts`, `src/app/redact-find-flow.test.ts`, `src/app/redact-find-text.ts`
- Modify(걸이만): `src/ui/FindBar.tsx`(`<FindMarkButton …/>` 한 자리)

**Interfaces:**
- Consumes: `client.redactFind`(과제 14), `addRedactionsBulk`(과제 3)
- Produces: 흐름 `startFindMark(query, pdfjsMatches)`·`cancelFindMark()`. 상태 `{ kind: "idle" | "loading-chunk" | "running" | "done" | "failed"; progress?: RedactFindProgress; text?: string }`.

  문구:
  - 단추 "찾은 곳 가리기 표시"
  - 진행 이름 "문서를 여는 중" → "가리기 계산 n/N" → "찾은 곳 표시 n/N"
  - 10초 문구 "문서가 커서 시간이 걸립니다"
  - 끝 알림(`LiveStatus`): "가리기 영역 n곳을 표시했습니다". 수가 다르면 "찾기 창 n곳 가운데 m곳을 영역으로 표시했습니다". 상한 "쪽마다 영역은 200개까지라 n곳은 표시하지 못했습니다".
  - 실패 "영역을 표시하지 못했습니다" + [다시 시도]

- [ ] **Step 1: Write the failing tests**
  - 질의가 비었거나 일치가 0 이면 단추는 비활성이다.
  - 누르면 즉시 비활성이 되고, 덩어리 불러오기 중이면 `loading-chunk`(단추 안 지연 스피너), 그다음 `running`(진행률 바)이다.
  - 결과 → 쪽마다 `addRedactionsBulk(…, "found")` 를 **한 이력 칸**으로 넣는다.
  - 취소 → 상태 그대로.
  - 실패 → [다시 시도]. 덩어리 불러오기 실패도 같은 실패 문구다.
  - 수 불일치 문구.
  - 끝 알림·실패 문구에 질의 글을 넣지 않는다(GC29 — 질의는 사용자가 친 것이지만 가린 글일 수 있다).
- [ ] **Step 2: Run** `node --test src/app/redact-find-flow.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement**

```ts
// src/app/redact-find-flow.ts 뼈대
export async function startFindMark(deps: FindMarkDeps, query: string, pdfjsMatches: number): Promise<void> {
  deps.set({ kind: "loading-chunk" });
  const ui = await deps.loadRedactUi().catch(() => null);
  if (ui === null) return deps.set({ kind: "failed", text: FIND_TEXT.failed });
  const ctl = new AbortController();
  deps.keepAbort(ctl);
  deps.set({ kind: "running", progress: { next: 0, total: 0, phase: "open" } });
  try {
    const r = await deps.engine.redactFind(deps.state(), query, deps.assets(), (p) => deps.set({ kind: "running", progress: p }), ctl.signal);
    deps.commitAreas(r.pages, "found");                                    // 한 이력 칸
    deps.set({ kind: "done", text: doneText(r.matches, pdfjsMatches, r.capped) });
  } catch (e) {
    deps.set(isCancelled(e) ? { kind: "idle" } : { kind: "failed", text: FIND_TEXT.failed });
  }
}
```

  `FindMarkButton` 은 `useDelayGate(kind === "loading-chunk")` 로 단추 안 스피너를, `running` 이면 찾기 창의 스피너 자리에 `ProgressBar` + [취소] 를, `useLongWait` 로 10초 문구를 보인다.
- [ ] **Step 4: Run** + `npm test` — Expected: PASS
- [ ] **Step 5: Commit** — 「화면: 찾기 창의 찾은 곳 가리기 표시 — 5단계 B3 과제 16」. 보고에 로딩 한 줄: 덩어리 → 단추 안 지연 스피너, 계산 → 진행률 바(사용자가 시작했고 걸음 수를 앎).

### Task 17: 검증 스크립트 — `verify:redact` 를 B3 로 넓히기

**먼저 읽는다:** `scripts/verify-redact.mjs`(보고 폴더·기준 보고·합성 대상), `scripts/verify/redact-child.mjs`, `scripts/verify/redact-criteria.mjs:14`(CRITERIA)·그 시험, `scripts/verify/redact-report.mjs`(종료 코드·요약), `scripts/verify/redact-mutation-list.mjs`(REDACT_MUTATIONS·`redactTests` 정규식 :13)·그 시험(개수·이름 단언), `scripts/verify/redact-mutations.mjs:6·54`(위치 인자 = 변이 이름), `scripts/verify/redact-mutation-list-b2.mjs`(변이마다 `test`), `scripts/verify/leak-check.mjs`(엔진 ts 를 스크립트에서 쓰는 방식).

**Files:**
- Create: `scripts/verify/redact-synthetic-b3.mjs`, `scripts/verify/redact-b3-checks.mjs`, `scripts/verify/redact-b3-checks.test.mjs`, `scripts/verify/redact-mutation-list-b3.mjs`
- Modify: `scripts/verify-redact.mjs`(보고 `verification-out/stage5b3/`, 합성 둘), `scripts/verify/redact-child.mjs`(r1~r4 재료·남은 곳 시간), `scripts/verify/redact-criteria.mjs`·`redact-criteria.test.mjs`(CRITERIA 에 `r1`~`r4`), `scripts/verify/redact-report.mjs`(요약·종료 코드·공허 검사), `scripts/verify/redact-mutation-list.mjs`(B3 목록 잇기, `redactTests` 정규식에 `remnant-|scrub-` 더함), `scripts/verify/redact-mutation-list.test.mjs`(개수 71·이름 R1~R71)

**Interfaces:**
- 기준(문서마다, 영역은 기존 `redact-pick.mjs` 그대로):
  - `r1` 심은 곳 찾음
    - 합성 문서: 출처마다 심은 말이 그 출처 hits ≥ 1(D24).
    - 코퍼스 문서: **독립 추출** — 적용 전 원본을 poppler `pdftotext -bbox-layout` 로 읽고, 영역 밖 낱말 가운데 영역 안 낱말(같은 정규화)과 같은 것이 있는 쪽이 `remnants.text` 에 있어야 한다.
  - `r2` 지우기가 비움(독립 바이트 검사 — D27): `scrubs` 를 모두 켜고 저장한다.
    - 합성 문서: `appearsAnywhereMany(bytes, plantedForms(말))` 가 지울 수 있는 출처의 심은 말 모두에서 빈 집합.
    - 코퍼스 문서: 지운 출처의 원래 값(저장 전 결과에서 읽은 문자열 — 보고에는 해시만)이 저장 바이트에 없다.
    - `pdfinfo -meta` 출력이 비었다.
  - `r3` 링크 같은 곳: 이름을 바꾼 문서에서 모든 링크·책갈피의 목적지 쪽 번호가 저장 전(적용만 한 결과)과 같다. PDF.js `getDestination`·`getPageIndex` 로 독립 확인한다.
  - `r4` 덮음: `redact-find` 영역과 [그곳도 가리기 표시] 영역이 그 일치 글자들의 판정 상자를 다 품는다(여유 `REDACT_INSIDE_EPS`).
  - 공허 검사: 실행 전체에서 r1·r2·r3·r4 가 판정한 대상이 각각 0 이면 종료 코드 1("판정한 것이 없습니다").
  - B2 비퇴행: 기준은 `verification-out/stage5b2/redact-2026-12-29.json`(커밋 4d3cdfb — `src`·`scripts` 가 2be4e91 과 같다, 사전 검토 M5). 열린 영역이 B3 에서 막히거나 B2 셈이 달라지면 FAIL.
- 변이 R60~R71(`redact-mutation-list-b3.mjs` — 꼴은 B2 와 같다: `{ name, what, file, old, new, test }`). `old` 는 그 과제가 만든 소스에 정확히 한 번 있는 글로, 과제 17 시작 때 실제 소스에서 골라 적는다.

  | 이름 | 바꿈 | 잡을 시험(`test`) |
  |---|---|---|
  | R60 | 줄 말 빼기 | `src/core/remnant-text.test.ts` |
  | R61 | 하이픈 두 꼴 빼기 | `src/core/remnant-text.test.ts`(두 방향) |
  | R62 | 라틴 소문자 빼기 | `src/core/remnant-text.test.ts` |
  | R63 | 공백 지우기 빼기 | `src/core/remnant-text.test.ts` |
  | R64 | UTF-16LE 풀기 빼기 | `src/engine/pdf-text-string.test.ts` |
  | R65 | `/RC` 빼기 | `src/engine/remnant-annots.test.ts` |
  | R66 | XMP 속성 값 빼기 | `src/core/xml-text.test.ts` |
  | R67 | 폼 안 글자 빼기 | `src/engine/remnant-page-glyphs.test.ts` |
  | R68 | 목적지 `/Next` 사슬 안 고치기 | `src/engine/scrub-dests.test.ts` |
  | R69 | 지운 것의 정리 사슬(`settleRedacted`) 생략 | `src/engine/scrub-found.test.ts` |
  | R70 | 영역 상자를 판정 상자 대신 글자 4단계 상자로 | `src/engine/remnant-page-hits.test.ts` |
  | R71 | `/AF` 남기기 | `src/engine/scrub-attachments.test.ts` |

  `src/core/` 시험은 `redactTests()` 밖이므로 B2 처럼 `test` 를 먼저 돌린다(실행기 규칙 그대로).

- [ ] **Step 1: Write the failing tests** — `redact-b3-checks.test.mjs`:
  - 판정 함수 순수 시험: 가짜 보고로 r1~r4 의 PASS·FAIL·INVALID, 공허 검사.
  - `plantedForms` 가 여섯 꼴을 낸다.
  - 합성 문서를 지은 뒤 출처마다 심은 말이 바이트에 있는지(풀어서) 확인한다.

  `redact-mutation-list.test.mjs`: 개수 71, 이름 R1~R71, R60~R71 모두 `test` 가 있고 그 파일이 있다.
- [ ] **Step 2: Run** `node --test scripts/verify/redact-b3-checks.test.mjs scripts/verify/redact-mutation-list.test.mjs scripts/verify/redact-criteria.test.mjs` — Expected: FAIL
- [ ] **Step 3: Implement**

```js
// scripts/verify/redact-b3-checks.mjs 뼈대
export function judgeR2(doc) {
  if (doc.planted.length === 0) return { verdict: "INVALID", why: "심은 것이 없음" };
  const left = doc.planted.filter((p) => p.foundInBytes);          // 자식이 appearsAnywhereMany 로 채운다
  return left.length === 0 ? { verdict: "PASS" } : { verdict: "FAIL", why: `남음: ${left.map((p) => p.source).join(",")}` };
}
export function vacuity(docs) {
  return ["r1", "r2", "r3", "r4"].filter((k) => docs.every((d) => d[k]?.verdict === "INVALID" || d[k] === undefined));
}
```

  자식(`redact-child.mjs`)에 남은 곳 시간 `remnantMs` 를 더한다(진행 묻기에서 처음 `"remnant"` 를 본 때부터 결과까지 — 과제 18 Step 2 의 측정 수단).

  **말을 보고에 내지 않는다**(GC29 — 위험 10): 자식은 `remnants` 를 통째로 내보내지 않고 고른 셈 칸(`terms`·`termsDropped`·`sources` 의 수·`scrubsIf` 의 수·쪽 수)만 낸다. `termList`·`state.scrubs.terms`·찾은 글·미리보기 열쇠는 자식의 출력·보고 JSON·요약·오류 문구 어디에도 넣지 않는다. r2 의 코퍼스 판정은 원래 값을 자식 안에서만 견주고 보고에는 해시만 둔다. `redact-b3-checks.test.mjs` 에 한 단언을 더한다 — 가짜 실행의 보고 JSON 글 전체에 심은 말(`kim7731`·`KIM-7731`)이 없다.
- [ ] **Step 4: Run**
  - 시험: Step 2 명령 — Expected: PASS.
  - 작은 실행(GC13 규칙): `pgrep -fl "perf-stage4|verify-|decode-record|redact-mutations"` 가 비었는지 본 뒤 `caffeinate -i /usr/bin/time -l npm run verify:redact -- --only=uscourts-ao240.pdf,arxiv-1706.03762.pdf,rfc9110.pdf`. Expected: 종료 0, 합성 문서 r1~r4 PASS, 판정 대상 0 아님.
  - 변이(같은 규칙): `caffeinate -i /usr/bin/time -l node scripts/verify/redact-mutations.mjs R60 R61 R62 R63 R64 R65 R66 R67 R68 R69 R70 R71`. Expected: 12개 모두 잡힘.
- [ ] **Step 5: Commit** — 「검증: verify:redact 를 남은 곳 찾기로 넓히기 — 5단계 B3 과제 17」

### Task 18: 전체 검증·사람 확인 목록·문서

**Files:**
- Create: `docs/verification/stage5b3.md`
- Modify:
  - `docs/stage5-notes.md` — 「5단계 B3 를 마치며 — C 에 넘길 것」: C 가 `field` 출처에 채운 값을 더하는 자리 `remnant-annots.ts`, 남은 위험.
  - 스펙 11장 — B3 항목: 이 계획의 D 가운데 스펙을 구체화한 것. D3·D4·D7·D12·D13·D16·D18·D19·D21·D25·D29. D16 은 "XMP 통째" 를 "카탈로그 XMP 통째 + 일치한 그 밖의 메타데이터 스트림 통째" 로 적는다.

- [ ] **Step 1: 무거운 검증(한 번에 하나, GC13·GC19)** — 매번 `pgrep -fl "perf-stage4|verify-|decode-record|redact-mutations"` 가 빈 것을 본 뒤 `caffeinate -i /usr/bin/time -l` 로 차례로 돌린다.
  - `npm test`, `npm run typecheck`, `npm run build`
  - `npm run verify`(회귀), `npm run verify:objects`, `npm run verify:lines`, `npm run perf:stage4`, `npm run verify:images`
  - `npm run verify:redact`(전체 66 + 합성 둘)
  - 변이 R1~R71 전체: `node scripts/verify/redact-mutations.mjs`

  각 결과(시험 수·종료 코드·최대 RSS·걸린 시간)를 기록에 그대로 적는다. 기존 검증은 앞 단계 기록과 수를 견준다.
- [ ] **Step 2: 9.2 성능과 저장 시간**
  - 남은 곳 구간: 가장 큰 문서 `kostat-lib-000000001921.pdf`(777쪽)에서 쪽 하나에 영역을 둔다. `npm run verify:redact -- --only=kostat-lib-000000001921.pdf` 의 `remnantMs`(과제 17)와, 쪽 걸음 중앙값·최대, 출처 걸음 각각(자식이 진행 묻기 시각으로 남긴 값)을 적는다. 10초 이하면 PASS. 넘으면 실제 Chrome 에서 진행률·[취소]가 동작하는지로 판정하고 수치를 적는다.
  - 쪽 미리보기 시간(D25 — N4): 같은 문서에서 `found`·`attachments` 를 켠 상태로, `scrubs.pages` 에 든 쪽(주석·위젯이 있는 쪽) 하나와 들지 않은 쪽 하나의 `buildPreview` 시간을 잰다(앞은 subset 길, 뒤는 copy 길 — 그대로여야 한다). 주석 있는 쪽이 많은 문서(Link 가 많은 코퍼스 문서 하나 — 과제 시작 때 코드 사실의 표에서 고른다)에서도 잰다. 2초를 넘으면 기록에 적고 위험 13 을 C 로 넘긴다(B1 의 subset 길과 같은 한계).
  - 저장 시간: 같은 문서에서 `scrubs` 를 모두 켠 저장 시간을 잰다. 10초를 넘으면 내려받기 진행 문구("지운 것을 정리하는 중…")를 `src/app/download-text.ts` 에 더하고, 이 과제의 커밋에 넣는다.
  - B2 의 느린 쪽(samsungsdi p4·inha-2013-07 p1)과 과제 4 의 `groupLines` 추가 비용도 다시 잰다.
  - 첫 화면 JS 바이트: `scripts/verify/first-screen.mjs`(있는 측정)로 과제 16 뒤 늘어난 바이트를 적는다.
- [ ] **Step 3: 실제 Chrome 확인** — `npm run build && npm run preview -- --port 5184 --strictPort`, Playwright 새 탭에서 차례로 본다:
  - 합성 B3 문서를 열어 영역을 그린다 → [가리기 적용] → 진행률 바에 "남은 곳 찾기" → 남을 곳 절의 출처별 셈과 쪽 번호(말이 화면 어디에도 없는지 페이지 글 전체에서 찾는다).
  - [그곳도 가리기 표시] 뒤 다시 계산 → 토글 넷 켜고 [적용] → 가린 쪽이 아닌 쪽의 미리보기에서 주석이 사라졌는지(D25) → 내려받기 글 한 줄.
  - 내려받은 파일을 다시 열어 남은 곳이 0 이고, poppler `pdftotext`·`pdfinfo -meta` 로도 심은 말이 없는지 본다.
  - 둘째 영역을 그리고 확인 창을 열어 잠긴 토글과 문구를 본다.
  - 찾기 창에서 질의 → [찾은 곳 가리기 표시] → 영역 표시·알림.

  화면 사진은 `verification-out/stage5b3/` 에 두고 커밋하지 않는다. 끝나면 탭을 `about:blank` 로 돌리고 서버를 끈다.
- [ ] **Step 4: 사람 확인 목록(9.3 B)** — 기록에 표로 적는다:
  - ① 실제 개인정보 문서(사용자가 가진 것)로 남은 곳 찾기 — 셈과 쪽이 예상과 맞는지, 흔한 말 때문에 너무 많이 걸리지 않는지.
  - ② 확인 창 남을 곳 문구를 읽고 오해가 없는지. "찾은 곳이 없습니다" 가 "남은 것이 없다" 로 읽히지 않는지, 잠긴 토글 문구가 뜻이 통하는지.
  - ③ 다른 뷰어(Acrobat·미리보기)에서 이름을 바꾼 목적지 링크가 같은 곳으로 가는지.
  - ④ [문서 정보 지우기] 뒤 다른 뷰어의 문서 속성이 비었는지.
  - ⑤ 찾기 창 [찾은 곳 가리기 표시] 의 영역이 이웃 글자까지 빼는 일이 있는지(확인 창 셈과 화면 비교).
  - ⑥ 값을 지운 양식 칸이 뷰어마다 비어 보이는지(위젯 `/AP` 를 뺐을 때 뷰어가 값 없이 다시 그리는지).
  - ⑦ 직접 쓴 메모 줄("직접 쓴 메모에 남음 n개")이 "지워 준다" 로 오해되지 않는지, 적용 뒤 쓴 메모가 다음 적용에서 보이는지(위험 16).
- [ ] **Step 5: Commit** — 「문서: 5단계 B3 검증 기록과 넘길 것 — 5단계 B3 과제 18」

```bash
git add docs/verification/stage5b3.md docs/stage5-notes.md docs/superpowers/specs/2026-12-27-stage5-advanced-edit-design.md
```

  (Step 2 에서 내려받기 문구를 더했으면 `src/app/download-text.ts` 와 그 시험도 이름으로 더한다.)

## 의존 순서

1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 12 → 13 → 14 → 15 → 16 → 17 → 18. 과제마다 고치는 곳:
- 1~3: core 와 앱의 진행·상태 꼴.
- 4~9: 엔진의 찾기와 걸이 자리. 과제 9 가 `build-scrub-hook.ts` 를 만든다.
- 10~13: 저장의 지우기. 모두 `scrub-apply.ts`·`build-scrub-hook.ts` 를 잇는다.
- 14: 찾기 창 엔진.
- 15~16: 화면.
- 17~18: 검증.

같은 파일을 키우므로 병렬로 돌리지 않는다.

## 알고 가는 위험

1. **흔한 말이 너무 많이 걸린다**: 낱말 단위(두 글자 이상)는 "주소"·"성명" 같은 말을 문서 전체에서 찾는다. D3 의 글자·숫자 조건만 둔다. 결과가 시끄러우면 사람 확인 ①에서 드러나고, [그곳도 가리기 표시]는 사용자가 누를 때만 영역을 더한다. [찾은 것 지우기]는 걸린 **값·열쇠**만 지우므로(D18) 지나치게 지워도 칸·메모가 통째로 사라지지는 않는다. 단, `/Contents` 가 걸린 주석은 통째로 빠진다.
2. **9.2 10초**: 777쪽 문서는 결과 쪽을 모두 다시 읽어야 한다(B2 의 쪽 읽기가 쪽당 수십~수천 ms, 과제 4 의 `groupLines` 추가). 10초를 넘을 공산이 크다. 스펙대로 진행률·[취소]로 판정하고 수치를 남긴다. 지우기를 켠 저장도 쓸기를 두 번 하고 출처를 다시 훑는다(과제 18 이 잰다).
3. **마무리 안의 멈춤(M-a)**: D14 는 마무리를 단위 하나로 보일 뿐 그 안에서 양보하지 않는다. 큰 문서에서 몇 초 값이 멈출 수 있다.
4. **판정 상자 합집합이 이웃 글자를 뺀다**(D7·D21): 판정 상자는 FontBBox 를 품어 넓다. 영역이 이웃 글자의 판정 상자에 걸치면 그 글자도 빠진다. 확인 창의 셈은 보이지만 사용자가 놓칠 수 있다(사람 확인 ⑤).
5. **위젯·주석 모양 스트림 안의 글**: 6.5 출처에 없다. 필드는 값이 걸리면 값과 위젯 `/AP` 를 지우지만(D18), 값과 다른 글을 그리는 모양(FreeText 의 `/AP`)은 찾지 않는다. 코퍼스 FreeText 0건이라 C 로 넘긴다. 위젯 `/AP` 를 지운 칸은 `NeedAppearances` 없이 뷰어마다 다르게 보일 수 있다(사람 확인 ⑥).
6. **엔진 글과 화면 글이 다르다**(D21): 매핑 없는 글꼴 문서에서 찾기 창의 일치 수와 엔진 수가 다르다. 수를 보여 알린다.
7. **폼 안 그리기·대체 글·폼 객체 자리**: 자리를 정하지 못한 그리기(D11), 폼 안 대체 글(D17), `formObjectsKept` 의 자리(D23 ⑤)는 셈으로만 보인다.
8. **report 결과 문서를 들고 있는 메모리**: 남은 곳 찾기 동안 결과 문서를 버리지 않으므로 계획 요청의 최대 메모리가 B2 보다 커진다. 과제 18 이 RSS 를 적는다.
9. **목적지 이름 바꾸기가 바깥 참조를 깬다**(D19): 다른 문서의 `GoToR`, `#nameddest=` URL, 문서 JS 의 `gotoNamedDest` 는 옛 이름을 가리켜 죽는다. 파일 안에서는 고칠 수 없다. 확인 창의 [찾은 것 지우기] 줄에 "목적지 이름을 바꾸면 다른 파일·주소에서 이 이름으로 가는 링크는 작동하지 않습니다" 를 보인다(과제 15 문구에 든다).
10. **말이 상태에 든다**(D13·D25): `DocState.scrubs.terms` 는 가린 글을 접은 말이고, 같은 말이 확인 창이 들고 있는 계획 결과의 `RemnantReport.termList`(`DocState` 밖, 앱 메모리)에도 든다. `subsetState` 가 `scrubs` 를 옮기므로 말은 쪽 미리보기·저장·계획 요청과 함께 워커로 가고(브라우저 안 — GC2 위반 아님), 되돌리기 이력 칸에도 남는다(메모리). 화면·알림·보고에는 나가지 않지만(GC29), 상태를 통째로 찍는 디버그 출력이 생기면 새어 나간다(지금 엔진의 모르는 예외는 이름과 첫 스택 줄만 남긴다 — session.ts). 미리보기 열쇠에는 말이 아니라 동기 FNV-1a 해시만 넣는다. 이 해시는 암호용이 아니라 **짧은 말(4자리 번호 등)은 낱낱이 대어 보면 되짚을 수 있다**. 열쇠는 세션 메모리 안에서만 쓰고 화면·로그·보고로 내보내지 않는다(GC29). 과제 3 의 시험이 열쇠 글에 말이 없음을, 과제 15 가 보기 글에 `termList` 가 없음을, 과제 17 이 검증 보고에 말이 없음을 확인한다.
11. **지우기 뒤 두 번째 쓸기**(D15·D26): apply 모드에서 쓸기를 한 번 더 한다. 기존 `discardRemoved` 의 확인 단언(`assertRemovedStreamsGone` 등)은 첫 쓸기에만 걸리므로, 두 번째 쓸기 뒤 남은 닿음으로 `imageObjectsKept` 를 다시 세는 것이 첫 셈과 같은지 과제 11 시험이 본다.

12. **(개정 3 — 고침) 적용 뒤 끼운 쪽**: `Scrubs.known`(그 계획의 쪽 차례)에 없는 쪽은 건드리는 쪽으로 다뤄(D25 ①) 화면과 저장이 같다. 대가는 끼운 쪽마다 subset 길 미리보기 비용(위험 13)이다. 다음 [가리기 적용] 때 다시 계산하면 `known` 이 새 차례로 바뀐다.
13. **지우기가 걸린 쪽의 미리보기 비용**(D25 — N4): 그 쪽은 바탕을 다시 여는 subset 길이고 걸이가 `annot`·`field` 를 훑는다. 비용은 `pages` 에 든 쪽에만 든다. 주석이 많은 쪽·큰 바탕에서는 쪽마다 몇 초가 들 수 있다(B1 subset 길의 한계와 같음). 과제 18 Step 2 가 잰다. 동안 화면은 B1 그대로 쪽 자리 스켈레톤이다(원본을 그리지 않음).
14. **추출·나누기도 지운다**(D25 ④): `subsetState` 가 `scrubs` 를 `scope: "subset"` 으로 옮기므로, 적용 영역이 있던 문서에서 일부 쪽을 추출·나누면 그 파일에서도 켠 지우기가 돈다(영역이 없는 쪽만 뽑아도). 저장과 같은 쪽으로 더 지우는 변경이다. 적용 영역이 없던 문서는 그대로다(16-①). 과제 13 의 시험 문서로 추출 한 번을 더 보고(그 파일에도 심은 글 없음), 스펙 11장 기록에 적는다.
15. **주석을 통째로 빼면 구조 나무가 통째로 빠질 수 있다**(D26 — m5): 비지 않은 `gone` 으로 `settleRedacted` 를 부르면 구조 나무가 `Uncertain` 일 때 `dropWholeStructure` 로 구조 전체가 빠진다(build-structure.ts:153–166 — B1 의 가리기와 같은 길). 값만 지울 때는 사슬을 건너뛰어 이 일이 없다. 주석을 뺄 때의 이 결과는 B1 과 같은 `tagsRemoved` 알림으로 보인다.

16. **직접 쓴 메모는 지우지 않는다 — 적용 뒤 쓴 메모는 다음 적용에서야 보인다**(D18 — N8): [찾은 것 지우기]는 이 앱이 이번 다시 쓰기에서 써넣은 메모·글자 표시 주석을 건드리지 않는다. 그래서 사용자가 가린 글을 메모에 옮겨 적으면 그 글은 내려받은 파일에 남는다. 확인 창은 계획 때 있던 메모만 "직접 쓴 메모에 남음 n개" 로 보인다. [적용] **뒤에** 쓴 메모는 그 확인 창에 없고, 다음 [가리기 적용]의 계획에서야 보인다. 저장은 메모를 지우지 않으므로 화면 = 저장은 지켜진다(새는 길은 사용자가 쓴 글뿐이다). 사람 확인 목록에 ⑦로 더하고 C 로 넘긴다. 앞서 이 앱으로 저장한 파일을 다시 연 경우의 `modifypdf-` 주석은 바탕 주석이라 지운다(D18).

## 스펙 덮개 확인(계획 작성자)

| 스펙 | 과제 |
|---|---|
| 2.1·2.3 B3 줄 — 남은 곳 찾기·찾아서 가리기 | 1~16 |
| 2.2 첨부·JS 는 "있음"만 + [첨부 파일 모두 빼기] | 8·13·15 |
| 3.1 `Redaction` 출처(직접 그림 / 찾아서 / 남은 곳에서) | 3 |
| 5.2 찾기 창 [찾은 곳 가리기 표시] — 엔진 판정 상자 | 14·16 |
| 5.2 확인 창의 남을 곳 | 9·15 |
| 5.5 남은 곳 찾기 진행률 바(다른 쪽 수 + 출처 수)·[취소]·10초 문구 | 2·9·15 |
| 6.3 적용과 내려받기가 같은 함수, 화면 = 저장 | 9·10·13(D15·D25) |
| 6.4 약속 밖 목록 | 15(D29 — 그대로) |
| 6.5 정규화·줄·낱말 | 1 |
| 6.5 출처: 같은 쪽 영역 밖·다른 쪽 글 | 5·9 |
| 6.5 출처: 주석·양식 값(C 뒤 채운 값) | 7(C 는 18 의 넘김) |
| 6.5 출처: 책갈피·목적지 이름·쪽 레이블·OCG 이름 | 7 |
| 6.5 출처: /Info·XMP·구조 대체 글·표시된 내용 | 8·9 |
| 6.5 출처: 같은 그림의 다른 그리기 | 6·9 |
| 6.5 단추 다섯 | 10~13·15 |
| 9.1 B3 ① 일부만 심은 fixture 에서 출처마다 찾음 | 7·8 단위 시험, 17 r1(D24) |
| 9.1 B3 ② 지우기 단추가 비움 | 10~13 단위 시험(독립 바이트 — D27), 17 r2 |
| 9.1 B3 ③ 이름을 바꿔도 같은 곳 | 12, 17 r3 |
| 9.1 B3 ④ 영역이 판정 상자를 다 덮음 | 5·14, 17 r4 |
| 9.1 모든 묶음 공통(회귀 없음) | 18 Step 1(GC19) |
| 9.2 남은 곳 찾기 10초 | 18 Step 2 |
| 9.3 B 사람 확인 | 18 Step 4 |
| 11장 기록 | 18 |
