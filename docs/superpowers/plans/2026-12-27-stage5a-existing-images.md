# 5단계 A: 기존 그림 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 열어 둔 PDF 에 **이미 그려진 그림**(그림 XObject 를 그리는 `Do` 한 번)을 골라 옮기고·크기를 바꾸고·돌리고·지우고·갈아 끼운다. 4단계가 넘긴 정리 넷(글꼴 상한 미리 셈, 문서가 바뀌면 [모두 바꾸기] 요약 닫기, 판정 워커 줄 세우기의 두 틈, 큰 문서의 둘째 걸음)도 함께 한다.

**Architecture:** 편집 값은 4단계 `lineEdits` 와 같은 꼴의 새 최상위 필드 `DocState.imageEdits`(쪽 → 그림 편집 목록, 원본 기준 신원 = 그 쪽 원래 내용에서 **그림 `Do` 만 센 순번** + 지문)다. 엔진은 선반의 원본 쪽 모형에서 **그림 그리기 목록**(순번·이름·그림 객체·`Do` 시점 CTM·클립·소프트 마스크·마스크 종류·크기)을 내고, 저장·미리보기 때 원본 바이트 기준 `Patch`(그 `Do` 앞 `q X cm [F cm]`, 뒤 `Q`, 지우기는 `Do` 삭제, 갈기는 이름 바꾸기)를 4단계 글 패치와 **한 번에** 원래 내용 스트림에 쓴다. 지우거나 갈아 그리는 곳이 사라진 `/XObject` 이름은 그 쪽 자원 사본에서 빼서 뒤의 쓸기가 그림 자료를 없앤다. 변환은 core 의 순수 함수 하나(`effectiveMatrix` — 화면 손잡이와 엔진 쓰기가 같이 씀)로 셈한다. 화면은 3단계 공통 조작부의 기하(손잡이·크기·돌리기 계산)를 쓰되, 개체(`objects`) 길과 섞지 않고 그림 그리기 전용 고르기·끌기 길을 둔다.

**Tech Stack:** react 19.3.1 · react-dom 19.3.1 · vite 8.4.1 · typescript 7.0.2(strict, 타입 지우기 실행 — `enum`·`namespace`·매개변수 속성 금지, import 에 `.ts` 확장자, 타입은 `import type`) · pdfjs-dist 6.5.438 · @cantoo/pdf-lib 2.11.1 · @cantoo/fontkit 2.0.12 · Node 내장 테스트 러너(`node --test`). 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-12-27-stage5-advanced-edit-design.md` (묶음 A — 2.1 의 A 줄, 2.2 의 그림 줄, 2.3 A, 3장 전체, 4장 전체, 5.1, 5.5 의 그림 줄, 9.1 A, 9.2 그림 목록·그림 편집 미리보기, 9.3 A, 10-1~6). 계획 작성 근거: 조사 `.superpowers/sdd/stage5-survey/images.md`, 코드 사실 `.superpowers/sdd/stage5-survey/code-facts-A.md`(둘 다 git 밖 작업 폴더 — 구현자에게는 이 계획의 「먼저 읽는다」가 가리키는 코드가 기준이다). 4단계 넘김 `docs/stage4-notes.md` 「4단계 C 를 마치며 — 5단계에 넘길 것」.

**조정자에게 한 줄:** 과제는 번호 순서로 돌린다. 과제 3·4 는 엔진의 같은 쓰기 길(`text-edit-write.ts`·`build.ts`·`page-preview.ts`)을 키우고, 과제 6·7 은 같은 화면 층을 키우므로 병렬로 돌리지 않는다. 과제 8~11(4단계 넘김)은 그림 길과 파일이 겹치지 않아 과제 5 뒤 어디서든 되지만 차례대로 돌린다. 이 계획이 적은 기존 이름·시그니처는 2026-12-27 main `3452225` 기준이고, 계획 작성자가 직접 읽지 못한 곳은 **「확인하고 쓴다」**로 표시했다. 과제마다 「먼저 읽는다」의 파일을 읽지 않고 쓰기 시작하지 않는다.

## Global Constraints

모든 과제에 적용한다. 과제 본문과 어긋나면 이 절이 이긴다.

1. **언어**: 코드 주석·커밋 메시지·문서·UI 문구는 한국어. 식별자·파일 이름·브랜치 이름은 영어.
2. **처리 위치**: 모든 처리는 브라우저 안(엔진 워커 포함)에서 한다. 문서·그림을 서버로 보내지 않는다(CSP `connect-src 'self'` — `src/config/security-headers.ts`). 데스크톱 브라우저만 대상.
3. **새 라이브러리 금지**: `package.json` 을 고치지 않는다(과제 12 의 `scripts` 한 줄만 예외). 설치본: react 19.3.1, react-dom 19.3.1, vite 8.4.1, typescript 7.0.2, pdfjs-dist 6.5.438, @cantoo/pdf-lib 2.11.1, @cantoo/fontkit 2.0.12, @vitejs/plugin-react 6.3.1, @types/node 26.6.11.
4. **라이브러리 API 확인**: pdf-lib·pdfjs-dist·react 의 API 를 **새로** 쓰는 과제는 쓰기 전에 설치본 소스·타입 정의(`node_modules/@cantoo/pdf-lib/src`·`node_modules/pdfjs-dist/types`·`node_modules/@types/react`)로 이름·시그니처를 확인하고 context7 로도 확인한다(조회 실패·할당량 초과면 설치본만으로 하고 보고에 적는다). 보고에 한 줄: 무엇을 어디서 확인했는지(또는 "내부 코드만 고쳐 조회 없음").
5. **파일 분리**: 함수·컴포넌트·데이터 상수가 50줄을 넘거나 서로 다른 파일 2곳 이상에서 쓰이면 그 즉시 별도 파일로. 아래 「파일 구조」의 경계를 지킨다. 손대는 범위 밖의 기존 위반은 고치지 않고 보고만 한다.
6. **TDD**: 과제의 단계 순서(실패 시험 → 실패 확인 → 구현 → 통과 → 커밋)를 지킨다. 시험은 `src/**/*.test.ts`·`scripts/**/*.test.mjs`(`import { test } from "node:test"`·`import assert from "node:assert/strict"`). 시험용 PDF 는 시험 안에서 만든다 — 기존 그림 쪽은 `src/engine/test-support/synthetic-pdf.ts` 의 `buildSynthetic`(`xobjects: { Im0: { kind: "image" } }` = 1×1 DeviceGray 그림, `uses` 로 쪽 자원에 이름, `sharedResources`)·`build-docs.ts` 의 `sharedDoc`(3쪽이 자원 하나 공유, 쪽마다 8×8 그림)·`raw-pdf.ts` 의 `rawPdf`, 새 그림 자산은 `object-docs.ts` 의 `jpegOf`·`pngOf`(**확인하고 쓴다**). `samples/` 는 과제 12·13 의 검증 스크립트에서만 읽는다.
7. **로딩 상태(스펙 5.5·전역 규칙)** — A 의 지점:

   | 지점 | 표시 | 까닭 |
   |---|---|---|
   | 그림 목록이 오기 전에 그림 자리를 누름 | 누른 자리에 `LineHitWait` 와 같은 스피너(200ms 지연·300ms 유지 — `useDelayGate`), 목록이 오면 그 누름을 처리 | 자리를 차지하지 않는 보조 표시, 누름을 잃지 않음 |
   | 「이 쪽의 그림」 목록 | 목록 자리 스켈레톤 행(그 쪽 그림 수를 모르면 3) — `aria-hidden` 도형, 목록에 `aria-busy` | 빈 자리를 채울 골격을 안다 |
   | 그림 갈기 | 진행률 바(단계 이름·n/3 — **파일 읽기 → 그림 변환 → 확인**, 실제 단계 전환으로만 채움, 단조 증가) + [취소] | 사용자가 시작한 다단계 처리, 단계 수를 안다 |
   | 그림 편집 확인(엔진 `image-judge`) | [지우기]·[갈아 끼우기] 단추 즉시 비활성 + 단추 안 200ms 지연 스피너 / 끌기 뒤는 손잡이 자리 그대로, 판정 동안 쪽 위 얇은 막대(기존 미리보기 막대) | 컨트롤 안 표시, 자리가 이미 차 있다 |
   | 미리보기 다시 그리기 | 기존 방식 그대로 | — |

   지연·유지 로직은 새로 짓지 않는다 — `src/ui/useDelayGate.ts`, `src/core/delay-gate.ts`(`SPINNER_DELAY_MS = 200`·`SPINNER_MIN_MS = 300`). 스피너 `src/ui/Spinner.tsx`, 진행률 바 `src/ui/ProgressBar.tsx`(`label`·`value`·`max`·`detail?`), 스켈레톤 `src/ui/Skeleton.tsx`. 같은 자리에 로딩·오류([다시 시도])·빈 결과("이 쪽에는 고를 수 있는 그림이 없습니다")·정상 네 상태를 둔다. `aria-busy="true"`, 상태 알림은 `role="status"` + `aria-live="polite"`(`src/ui/LiveStatus.tsx`·`announce`), `prefers-reduced-motion: reduce` 에서 회전 끔(기존 CSS 관례). 로딩 상태를 넣은 과제는 보고에 "어느 지점에 무엇을 왜"를 한 줄로.
8. **경로·계정명**: 문서·코드·주석·스크립트·커밋 메시지에 절대 경로·계정 이름·이메일을 쓰지 않는다.
9. **커밋 금지 폴더**: `samples/`·`spike/out/`·`verification-out/`·`dist/`·`public/pdfjs/`·`.playwright-mcp/`. `spike/out/exp26/answer-key/` 는 열지 않는다. `spike/` 를 import 하지 않는다.
10. **git**: `git add` 는 자기가 만들거나 고친 파일만 **이름으로**(`-A`·`.` 금지). push·배포 금지. 커밋 메시지 끝 줄 `Co-Authored-By: <구현자 자신의 모델 이름> <noreply@anthropic.com>`. 브랜치 `feat/stage5a-existing-images`(main 에서).
11. **이름**: 새 core 모듈은 `image-edit*`·`image-matrix*`·`image-drag*`, 엔진은 `image-draw*`(목록)·`image-edit-*`(계획·쓰기), 앱은 `image-draw-*`·`image-edit-*`, 화면은 `ImageDraw*`. 3단계의 `image-insert`·`image-intake`·`image-client`(새 그림 넣기)와 섞지 않는다.
12. **수치는 한 곳**: 이 계획의 수치(누름으로 잡지 않는 넓이 비율 0.9, 클립 안 판정 여유 0.01pt, 지문 격자 0.01pt, 쪽당 그림 목록 상한, 한 쪽 그림 편집 상한, 모서리 표시 길이 px)는 `src/core/image-edit-limits.ts` 한 곳에. 엔진 상한은 기존 `src/engine/line-limits.ts` 관례를 따르되 새 값은 `image-edit-limits.ts` 에서 가져다 쓴다.
13. **운영 규칙**: 개발 서버 `npm run dev -- --port 5183 --strictPort`, 빌드 확인 `npm run build && npm run preview -- --port 5184 --strictPort`. 포트 8081·8082 와 `server.cjs --brainstorm-server-id` 프로세스는 건드리지 않는다. Playwright 는 **자기 새 탭**을 `about:blank` 에서 시작하고 닫지 않는다(끝나면 `about:blank`). 띄운 서버는 끝나면 끈다. `samples/` 문서는 신뢰하지 않는 데이터 — 자식 프로세스는 `scripts/verify/common.mjs` 의 `CHILD_LIMITS` 로, Python 은 `-I`. 무거운 검증(`verify`·`verify:objects`·`verify:lines`·`perf:stage4`·`verify:images`)은 **한 번에 하나**, `caffeinate -i` 아래에서. 도구 모음 단추는 `aria-disabled`(`src/ui/toolbar-button.ts`).
14. **현재 상태 확인**: 과제 시작과 커밋 직전에 `npm test` 와 `npm run typecheck`. 기대: 실패 0, 타입 오류 0. 과제 1 시작 때 시험 수를 재서 원장에 적는다(4단계 C 기록은 4,712).
15. **마이그레이션**: 저장된 데이터가 없다(상태는 세션 메모리). 과제 1 보고에 한 줄: "`DocState` 에 `imageEdits` 를 더했고 저장소·DB 가 없어 마이그레이션 없음."
16. **앞 단계 약속을 깨지 않는다**: ① 그림 편집이 없는 쪽의 저장·미리보기 바이트는 지금과 같다(시험으로 지킨다). ② 그림 편집 + 글 편집이 같은 쪽에 있어도 4단계 검사(쓰기 전 "출력 쪽 내용 = 원본 모형 내용")를 그대로 지난다 — 두 패치를 **원본 바이트 기준으로 합쳐** 한 번에 쓴다. ③ 3단계 개체 감싸기(`wrapAndAppend`)는 그림 패치 뒤에 그대로 돈다. ④ 원본 스트림·자원 사전·그림 객체는 고치지 않는다 — 고칠 것은 사본(쪽 새 `/Contents` 배열, 복제한 `/Resources`·`/XObject`). ⑤ `isPristine` 이 그림 편집을 보지 못해 원본 바이트를 내보내는 일이 없어야 한다.

## 계획이 정한 것

스펙이 정하지 않아 이 계획이 정한 세부다. 이 계획 안에서 D1 부터 센다. 구현 중 바꿔야 하면 조정자에게 알리고 이 절을 고친다. "틀리면" = 이 결정이 틀렸을 때 드는 비용.

| # | 정한 것 | 값 | 근거 | 틀리면 |
|---|---|---|---|---|
| D1 | 편집 값 | `ImageEdit { draw: number; print: string; delta?: Matrix; removed?: true; replacement?: ImageReplacement }`, `ImageReplacement { asset: AssetId; width: number; height: number }`(픽셀). `DocState.imageEdits: Readonly<Record<PageId, readonly ImageEdit[]>>`(편집이 있는 쪽만 키, `draw` 오름차순, 한 그리기에 편집 하나). 정규형: `removed` 면 `delta`·`replacement` 없음, `delta` 는 항등이 아님(각 성분 차 ≤ 1e-9 이면 뺀다), 셋 다 없으면 편집이 아님(목록에서 뺀다). 키는 order 의 원본 쪽(kind "source")만 | 스펙 3.1. `lineEdits`(core/line-edits.ts)의 꼴·연산을 그대로 본뜬다 | — |
| D2 | 그리기 신원 | `draw` = 그 쪽 원래 `/Contents` 를 이은 바이트(선반 원본 모형 `PageModel.content`)를 처음부터 훑어 만난 **그림 XObject `Do` 의 0 부터 센 순번**(폼 `Do`·인라인 `BI` 는 세지 않음, 폼 안으로 들어가지 않음). `print` = FNV-1a 두 번 16자(`line-print.ts` 의 `fnv1a` 꼴) of `"<이름>|<그림 객체 'N G' 또는 direct>|<CTM 여섯 성분 0.01 격자>"`. 저장·미리보기·판정은 다시 셈한 지문이 다르면 거절(`image-edit-refused`) | 스펙 3.1 열쇠, 4단계 줄 지문(D7)과 같은 방식 | — |
| D3 | 변환 | 사용자 공간 행렬, 행 벡터 규칙(`mul(m, n)` = m 먼저 그다음 n — 엔진 `line-glyph-state.ts` 와 같은 뜻). 화면 결과 행렬 `M = F · CTM · D`(F = 갈기 맞춤, 없으면 항등). 엔진은 `Do` 바로 앞에 `q X cm F cm`(F 가 항등이면 생략), 바로 뒤에 `Q` 를 끼우며 `X = CTM · D · CTM⁻¹`(그러면 `F · X · CTM = F · CTM · D`). 셈은 `src/core/image-matrix.ts` 한 곳(core 에 행렬 곱이 없어 새로 둔다 — 엔진 `mul` 과 같은 식, 엔진은 그대로 둔다) | 스펙 4.3 | 식이 어긋나면 화면 손잡이와 저장 그림 자리가 갈린다 — 과제 3·4 의 시험과 검증 A② 가 0.1pt 로 잡는다 |
| D4 | 쪽 공간 ↔ 사용자 공간 | 화면 조작부가 낸 쪽 공간 변환 `Dp` → `D = T(−box0,−box1) · Dp · T(box0,box1)`(`box` = `PageGeometry.box`, `coords.pageSpaceToPdf` 와 같은 평행 이동). 쪽 회전(`/Rotate`)은 내용 행렬에 들어가지 않는다 | 스펙 4.3, `src/core/coords.ts` 116–145행 | — |
| D5 | 손잡이 상자 | 결과 행렬 M(쪽 공간으로 옮긴 것)에서 `Frame` 을 만든다: `cx,cy` = 단위 정사각형 가운데의 상, `w = |(a,b)|`, `h = |(c,d)|`, `angle` = (a,b) 방향의 시계 방향 각(쪽 공간 y 위). 뒤집힘(det<0)은 Frame 에 담지 않는다. 끌기가 낸 새 Frame f′ 에서 `Dp = N(f)⁻¹ · N(f′)`, `N(f) = scale(w,h) · frameMatrix(f)`(단위 가운데 정사각형 → 상자) — 원래 뒤집힘·돌림은 M 쪽에 남는다 | 스펙 4.3 "Frame 은 손잡이를 그리는 데만", 3단계 `frameMatrix` | 기울인 그림은 w·h·angle 이 실제 모양과 다르다 — 그래서 기울인 그림은 옮기기만(Dp 가 평행 이동) |
| D6 | 할 수 있는 일 | 엔진 목록이 그리기마다 `abilities { transform: "free" \| "inside-clip" \| "move-only" \| "none"; remove: boolean; replace: boolean; why?: ImageBlockReason }`을 낸다. 규칙(스펙 4.2): 퇴화(det 절댓값 < 1e-9) → transform none·replace false / 사각 아닌 클립 또는 ExtGState 소프트 마스크 → transform none / 기울임(축 정렬·뒤집힘·90° 돌림이 아님) → move-only / 사각 클립 → inside-clip(기울임이면 move-only + 클립 안) / `/ImageMask` → replace false. remove 는 늘 true. 클립 안 판정: 결과 사각형(사용자 공간 꼭짓점 넷)이 클립 상자 안(여유 0.01pt) | 스펙 4.2 표 | — |
| D7 | 클립 추적 | 목록을 낼 때만 쓰는 작은 추적기(`image-draw-clip.ts`): 경로는 `re` 하나이고 그때 CTM 이 축 정렬(b=c=0 또는 a=d=0)이면 사용자 공간 상자, 그 밖의 경로 만들기(`m l c v y h`, `re` 둘 이상, 기운 CTM 의 `re`)는 "복잡". `W`/`W*` 뒤 칠하기·`n` 에서 지금 클립 ∩ 경로(없음∩상자=상자, 상자∩상자=교집합, 복잡이 이긴다). `BT…ET` 안에서 Tr 4~7 을 만나면 그 `ET` 에서 클립 = 복잡. `q`/`Q` 로 저장·복원. 그림 그릴 때의 클립: 없음 / 상자(그림 꼭짓점이 상자 안이면 그래도 "상자" — 옮길 때 그 안에서만) / 복잡 | 스펙 4.1·4.2. 지금 엔진은 클립 세대 번호만 센다(코드 사실 4.2) | 복잡을 너무 넓게 잡으면 옮길 수 있는 그림이 준다 — 안전 쪽 |
| D8 | 소프트 마스크 추적 | `gs /Name` 의 ExtGState 사전에 `/SMask` 가 있고 `/None` 이 아니면 그 상태(`q`/`Q` 저장)에서 소프트 마스크 켬, `/SMask /None` 이면 끔 | 스펙 4.2 | — |
| D9 | 목록 요청 | `{ type: "image-draws"; sourceId; index }` → `ImageDrawList { draws: ImageDrawInfo[]; block?: "unreadable" \| "duplicate-page" \| "too-many" }`. `ImageDrawInfo { draw; name; print; ctm: Matrix; clip: ImageClip; abilities; width; height; imageMask: boolean; filter: string \| null }`, `ImageClip = { kind: "none" } \| { kind: "rect"; box: Box } \| { kind: "complex" }`(상자는 사용자 공간). 쪽 하나 그리기가 `IMAGE_DRAWS_LIMIT = 2000` 을 넘으면 `block: "too-many"`(표본 최다 15,808 — 한 문서의 한 그림. 그 쪽은 고를 수 없음으로 안내) | 스펙 4.1 | 상한이 작으면 고를 수 없는 쪽이 는다 |
| D10 | 판정 요청 | `{ type: "image-judge"; sourceId; index; lines: LineEditInput[]; images: ImageEditInput[]; target: number }` → `{ ok: true; sharedElsewhere: boolean } \| { ok: false; why: ImageRefusal }`. 쓰기 길(과제 3)을 그대로 돌려 패치를 만들어 보고(지문·능력·글 패치와 겹침), `target` 그림 객체가 **이 쪽의 다른 그리기·다른 쪽·폼 안에서 그려지는지**를 일찍 멈추는 걸음으로 본다(`sharedElsewhere` — 지움·갈기 알림용). 화면은 판정이 받은 편집만 이력에 넣는다(4단계 줄 판정과 같은 흐름) | 스펙 4.3·4.4 "지울 때 알린다" | 판정이 늦으면 지우기 단추가 늦게 반응한다 — 단추 안 스피너 |
| D11 | 거절 까닭 | `ImageRefusal = "print" \| "transform" \| "outside-clip" \| "replace" \| "line-overlap" \| "too-many"` | 판정·저장 공통. 문구는 `src/app/image-edit-text.ts` | — |
| D12 | 쓰기 자리 | 글 편집과 같은 자리: `rewritePipeline` 의 "새로 읽기 뒤·`rebuildPages` 앞", `previewByCopy` 의 "회전 뒤·개체 써넣기 앞". 쓰기 대상 쪽 = 글 편집 또는 그림 편집이 있는 쪽. 한 쪽의 글 패치와 그림 패치는 모두 원본 바이트 기준이고 겹치면 `line-overlap` 거절, 아니면 이어 붙여 `writePageContent` 한 번 | 코드 사실 3.1·3.2 — 쓰기 전 확인이 "출력 쪽 내용 = 원본 모형 내용"을 요구한다 | — |
| D13 | 갈기 그림 객체 | 쓰기 자리가 쓸기 **앞**이라 JPEG 을 `embedJpg`(save 때 만듦)로 넣지 않는다. `ImageShelf` 에 `refNow(asset)` 을 더해 JPEG 은 `JpegEmbedder.for(bytes)` → `embedIntoContext(context)`(설치본 `src/core/embedders/JpegEmbedder.ts` 98–128행 — **확인하고 쓴다**)로 그 자리에서 객체를 만들고, PNG 는 지금처럼 즉시 만든다. 이름 `MPRp<k>`(그 쪽 `/XObject` 에 없는 가장 작은 k, 0 부터) | 쓸기가 만들어지지 않은 객체를 가리키는 참조를 만나는 일을 피한다 | — |
| D14 | 자원 이름 정리 | 그 쪽의 지운·갈아 낀 그리기의 **원래 이름**마다, 고친 내용(패치 적용 뒤)에 그 이름의 `Do` 가 하나도 없으면 그 쪽 `/Resources`(상속 포함 — `pageResources`) 사본·`/XObject` 사본에서 뺀다. 다른 이름은 건드리지 않는다. 사본은 `page-append.ts` `PageNames` 와 같은 얕은 복제(원본 사전은 다른 쪽이 공유할 수 있다). 옛 간접 자원 사전은 `resourceCandidates` → `dropOrphanedResources` | 스펙 4.4, 코드 사실 3.9·3.10 | — |
| D15 | 저장 보고 | `ImageWriteReport { transformed; removed; replaced; dataKept }`(dataKept = 지우거나 갈았는데 쓸기 뒤에도 그림 객체가 닿는 수 — `discardRemoved` 뒤 `reach.refs` 로 셈). 내려받기 요약 "그림: 옮김·크기 n, 지움 n, 갈아 끼움 n(그림 자료가 다른 곳에 남은 것 n)" | 스펙 3.3 "내려받을 때의 갈래별 요약", 4.4 | — |
| D16 | 고르기 상태 | `AppState.imageSel: { page: PageId; draw: number } \| null`. 개체 고르기(`objectSel`)와 동시에 있지 않다(하나를 고르면 다른 하나를 비운다). 문서가 바뀌거나 쪽이 지워지면 비운다 | 스펙 5.1 | — |
| D17 | 누름 차례 | `object-gesture.ts press`: 손잡이(개체) → 고른 그림의 손잡이 → 개체 → **그림**(누른 점이 결과 사각형 안, 결과 넓이가 쪽 상자 넓이의 90% 미만, 지운 그림 제외, 겹치면 그리는 차례가 나중인 것) → 칠한 글자 → 글자 → 빈 곳. 글 위 두 번 누르기: `dblclick` 이 오면 첫 누름이 고른 그림 고름을 되돌린 뒤(그 누름 전의 고름으로) 4단계 줄 편집으로 간다. `objectCovers` 는 그림을 보지 않는다(줄 편집을 막지 않게) | 스펙 5.1 | 배너 위 글을 한 번 누르면 그림이 잡힌다(스펙이 받아들인 것) |
| D18 | 끌기 미리보기 | 끄는 동안 그림 화소는 원래 자리에 둔 채 **결과 사각형 윤곽과 손잡이**만 따라 움직인다(점선). 놓으면 판정(D10) → 이력 → 미리보기 다시 그림. 클립 밖으로 나간 자리에서 놓으면 커밋하지 않고 "클립 밖으로는 옮길 수 없습니다" | 3단계 개체는 interim 층으로 화소를 옮기지만, 기존 그림은 쪽 렌더 안에 있어 화면에서 떼어 낼 수 없다 | 끄는 동안 그림이 따라오지 않는다 — 놓은 뒤 300ms 목표(9.2) |
| D19 | 표시 | 고친 그림(옮김·크기·돌림·갈기)의 결과 사각형 네 모서리에 L 자 표시(SVG, 길이 `MARK_CORNER_PX = 10`, 선 2px). 4단계의 여섯 겹 줄 표시와 별개 층. "편집 표시 보기"(`line-marks-pref.ts`)가 꺼지면 함께 숨긴다. 지운 그림은 쪽에 표시하지 않고 「이 쪽의 그림」에 "지움" | 스펙 3.3 | — |
| D20 | 키보드 | 그림마다 투명 `role="button"` 요소(`ImageDrawElements.tsx`, 이름 "그림 n — 가로×세로", 고른 것 `aria-pressed`), DOM 차례 = 개체 요소 뒤·그리는 차례. Tab 정지 규칙은 `objectTabStop` 과 같다. 고른 그림에서 화살표 = 1pt 옮기기(Shift 10pt, 3단계 `nudgeVector`), Delete = 지우기, Esc = 고름 풀기. 90% 그림도 이 요소로는 고를 수 있다 | 스펙 5.1 | — |
| D21 | 「이 쪽의 그림」 | 도구 모음 오른쪽 [이 쪽의 그림] 단추(선택 도구일 때) → 지금 쪽의 목록 팝오버: 행마다 "그림 n · 가로×세로 px · (옮김/지움/갈아 끼움)" + 누르면 고름, 지운 행은 [되돌리기]. 목록 전 스켈레톤 행 | 스펙 5.1·5.5 | — |
| D22 | 갈기 흐름 | [갈아 끼우기] → 파일 창(`image/*`) → 3단계 변환(`ImageConverter.convert`, `removeWhite: false`) → 자산 창고에 넣고 `ImageReplacement` 로 판정(D10) → 이력. 단계: 파일 읽기(1/3) → 그림 변환(2/3) → 확인(3/3). [취소] = 변환 취소(워커 끝내기). 실패는 3단계 `ImageOpenError` 문구 | 스펙 4.3·5.5 | — |
| D23 | 쪽 지움·복제와 편집 | `deletePages`·`subsetState` 는 `lineEditsKept` 와 같은 꼴(`imageEditsKept`)로 그림 편집을 거른다. 쪽 복제(같은 원본 쪽이 order 에 둘)는 4단계처럼 `duplicate-page` 로 막는다 | 코드 사실 1.1 | — |
| D24 | 4단계 넘김 ① 글꼴 상한 | 고르는 흐름이 `chosen` 을 내기 직전에 `fitsRegistry(heldKeys, nextKey, sizes)` 로 "이력이 가리키는 열쇠 ∪ 새 열쇠" 의 수(16)·바이트(256MB)를 셈해 넘으면 `{ step: "failed", text: "넣은 글꼴이 너무 많아 더 넣을 수 없습니다 — 쓰지 않는 글꼴 편집을 되돌린 뒤 다시 고르세요" }`. 모음(.ttc)은 같은 파일 해시의 얼굴끼리 바이트를 한 번만 센다(엔진 등록소도 같은 규칙으로 고친다) | 스펙 4.5-1 | — |
| D25 | ② 요약 닫기 | `ReplaceWiring.store` 에 `subscribe` 를 더하고, 요약(`summary`)이 열려 있는 동안 `doc.history.present !== plan.expected` 가 되면 새 사건 `{ type: "document-changed" }` → 요약 닫힘 + 알림 "문서가 바뀌어 요약을 닫았습니다" | 스펙 4.5-2, 코드 사실 7.2(`onDocumentChange` 는 실행 취소를 잡지 못한다) | — |
| D26 | ③ 판정 워커 | `run` 이 워커 띄우기 예외를 잡아 그 일을 오류로 끝내고 다음 일로 간다. `onerror`·`onmessageerror` 는 `st.worker === w` 일 때만 | 스펙 4.5-3 | — |
| D27 | ④ 둘째 걸음 | 과제 11 의 첫 단계가 둘째 걸음의 시간을 쪽 다시 묻기·판정·글꼴 계획으로 나눠 재고, 줄일 길을 그 결과로 고른다. 기본 후보: 둘째 걸음은 "글꼴로 풀리는 곳만" 다시 묻는다(요청에 그 곳의 찾은 순번 목록 `only` 를 더해 엔진이 그 곳만 계획). 목표는 수치가 아니라 **표본 넷(kostat·samsung-sr·samsungsdi·rfc9110) 합이 줄었는지 다시 재 적기**(스펙 4.5-4) | 스펙 4.5-4, 코드 사실 7.4 | 줄지 않으면 사실대로 적는다 |

### 개정 1 — 사전 검토 반영(2026-12-27, 조정자 판정)

사전 검토(Critical 3·Important 13·Minor 18)를 모두 받아 위 표를 아래처럼 고친다. **이 절이 위 표와 과제 본문보다 앞선다.** 과제마다 끝에 「개정 1 반영」 목록을 두었다.

- **D2′ 신원·지문의 출처**: 목록·지문·계획은 늘 **선반 문서**(`SourceLines.doc` — 쪽 잎 `lines.doc.getPage(index).node`, 자원 `pageResources(lines.doc.context, leaf)`, 내용 `readPageContent(lines.doc.context, leaf)`)에서 셈한다. 출력 문서(바탕 사본·끼워 넣은 사본·copy 미리보기 문서)에는 바이트 패치와 이름만 옮긴다. 그림 목록·그림만 있는 쪽의 쓰기는 글 모형(`PageModel`)에 기대지 않는다(글꼴이 깨진 쪽도 그림은 고를 수 있다). `duplicate` 판정만 `PageView` 에서. 쓰기 전 확인: 출력 잎의 풀린 내용 = 선반 잎의 풀린 내용(글 편집이 함께 있는 쪽은 그 바이트가 `view.model.content` 와도 같음을 단언).
- **D3′ 갈기 방향**: 갈기의 맞춤은 **보이는 상자 안에서 새 그림이 화면에서 바로 서게** 한다(스펙 4.3 "원래 그림 상자 안에 비율을 지켜 가운데 맞춤" — 보이는 상자). 축 정렬·뒤집힘·90° 돌림 그림은 `F = U · CTM⁻¹`(그러면 `F · CTM = U`, 결과 `M = U · D`), U = 원래 사각형의 사용자 공간 축 정렬 상자 안에, 쪽 `/Rotate` 를 거쳐 화면에서 위가 위가 되게 비율 맞춤·가운데 정렬한 단위 정사각형 행렬. 기울인 그림은 D3 의 `fitMatrix`(그림 공간) 그대로. 그래서 `fitMatrix`·`effectiveMatrix` 는 쪽 회전을 받는다: `fitMatrix(ctm, width, height, rotation: Rotation)`, `effectiveMatrix(ctm, edit, rotation)`. 시험: r ∈ {0,90,180,270} × CTM {axis, flip, quarter} 마다 새 그림의 단위 (0,1)(그림 왼쪽 위)이 화면(`pageViewMatrix`)에서 맞춘 상자의 왼쪽 위로 간다. 틀리면: 원래 방향을 따르길 바라는 경우(뒤집힌 장식)가 바로 선다 — 드물다.
- **D6′ 능력 까닭 더함**: `ImageBlockReason` 에 `"partial-clip"`(원래 사각형이 사각 클립 상자 안(여유 0.01pt)이 아님 — `transform: "none"`, 문구 "잘린 그림은 옮길 수 없습니다")과 `"in-text"`(`BT…ET` 안의 `Do` — `transform: "none"`, 문구 "글 안에 든 그림은 옮길 수 없습니다"; 지우기·갈기는 바이트 패치라 된다). `complex-clip` 문구는 "모양이 있는 클립에 걸린 그림은 옮길 수 없습니다".
- **D9′ 목록 필드**: `ImageDrawInfo` 에 `ref: string | null`(간접이면 `"N G"`), `mask: "none" | "image-mask" | "smask" | "mask"`(`/ImageMask` 참이면 image-mask, 그 밖 `/SMask` 있으면 smask, `/Mask` 있으면 mask)를 더하고 `imageMask: boolean` 은 뺀다. 쪽 공간 꼭짓점은 화면이 `quadOf(placeInPage(effectiveMatrix(...), box))` 로 셈한다. **실제 그리기 수는 목록에 싣지 않는다** — 판정(D10)과 저장 정리(D14′)가 필요할 때 센다(스펙 4.1 과 다른 점 — 과제 13 에서 스펙 11장에 적는다). 이름 자리: `Do` 의 **마지막 피연산자의 바이트 자리**(`op.at[op.at.length - 1]`), 그 피연산자가 이름이 아니면 목록에 넣지 않는다(`#xx` 가 든 이름도 바이트 자리로). `BT` 안인지 기억(D6′). 클립 추적기 q 깊이 초과는 `"unreadable"`.
- **D10′ 다른 곳의 그리기**: `sharedElsewhere` = **지금 상태를 저장한 결과에서** 그 그림 객체를 그리는 실제 그리기(쪽 내용·폼·자기 자원 없는 폼/Type3 포함)가 이 편집 뒤에도 하나라도 남는가 — 원본 문서의 쪽 가운데 상태의 order 에 있는 쪽만, 상태의 그림 편집(이번 편집 포함)이 지우거나 간 그리기는 빼고 센다. 저장의 `dataKept` 와 같은 정의(D14′).
- **D12′ 겹침과 글 판정**: 글 판정 요청(`line-judge`·`line-info`·`line-replace`)에도 그 쪽의 그림 편집을 선택 필드 `images?: ImageEditInput[]` 로 실어, 글 패치가 그림 패치와 겹치면 글 편집을 `line-overlap` 이 아니라 기존 거절 꼴(새 `LineRefusal` `"image-overlap"`, 문구 "고친 그림과 겹쳐 이 줄을 고칠 수 없습니다")로 거절한다. 그래서 겹친 상태가 이력에 들지 않는다.
- **D13′ 갈기 객체**: `ImageShelf.refNow` 는 자기 맵(지연 생성 ref 와 섞지 않음)으로 JPEG 을 `JpegEmbedder.for(bytes)`(`static async`, 패키지 루트에서 내보냄) → `embedIntoContext(context)`(→ `Promise<PDFRef>`, ref 없이 부르면 `context.register`)로 즉시 만든다. `looksWhole`·오류 감싸기는 그대로. **shelf 는 문서마다 하나**(`Map<PDFDocument, ImageShelf>` — 바탕·끼워 넣은 문서마다, copy 미리보기는 `out` 의 것), 자산 지도는 `assets.images` 로(`object-assets.ts` 21–23행 꼴). 한 쪽에 갈기가 여럿이면 `MPRp<k>` 를 계획 안에서 차례로(앞에서 준 이름도 뺀다). delta 없는 갈기는 항등 `X cm` 을 쓰지 않는다(F 만). 개체와 갈기가 같은 자산을 쓰면 두 번 들어간다(크기 손해 — 알려진 것).
- **D14′ 이름 정리 두 걸음**: (a) 그 쪽 사본에서 그 쪽이 더 쓰지 않는 원래 이름 빼기(D14 그대로 — 자기 자원 없는 폼·Type3 의 `Do` 이름도 "쓰는 이름"으로 센다). (b) 모든 쪽을 쓴 뒤, 지우거나 간 원래 그림 객체마다 **결과 문서 전체**(order 의 쪽 + 그 쪽들의 폼 묶음)에서 남은 실제 그리기를 센다. 0 이면 남은 쪽들이 닿는 모든 `/XObject` 사전에서 그 객체를 가리키는 이름을 사본으로 뺀다(공유 사전 대비 — `build-resources.ts` 의 이름 쓰임 걷기 `build-resource-walk.ts` `ResourceWalk`·`build-name-use.ts` `NameUseRecorder` 를 다시 쓴다). 그 뒤 쓸기. `dataKept` = 쓸기 뒤에도 닿는 지우거나 간 그림 객체 수(바탕 문서는 ref 로, 끼워 넣은 원본은 패치 때 기억한 `PDFStream` 객체가 `reach.objects` 에 있는지로) — 실제 그리기가 없는데 남았다면 주석 모양·`/Thumb` 같은 다른 자리에서 닿는 것이다. copy 미리보기에는 쓸기가 없어 지운 그림 자료가 미리보기 바이트에 남는다(화소는 같다 — 알려진 것).
- **D18′ 판정 대기 표시**: 끌기·화살표·지우기 판정 동안 고른 그림의 윤곽 자리 가운데에 200ms 지연 스피너(`useDelayGate`), 판정 중 다른 끌기·키는 받지 않는다. 누른 뒤 목록 읽기가 실패하면 누른 자리에 "그림 목록을 읽지 못했습니다" + [다시 시도]. 선택 도구에서 지금 쪽의 목록을 미리 읽는다(첫 누름의 스피너를 줄인다).
- **D22′ 갈기 차례와 진행률**: 판정에는 바이트가 필요 없다 — **변환 → 판정(크기만) → 받으면 같은 동기 차례에 자산 창고 put + `image-commit`**(`asset-release.ts` 7행 불변식). 진행률은 두 단계 **그림 변환 → 확인**, `value` = 끝난 단계 수(0/2 → 1/2 → 끝나면 곧바로 닫힘), `detail` = 지금 단계 이름. 100% 에 머무르지 않는다.
- **D23′**: "쪽 복제"는 상태 연산에 없다. `duplicate-page` 는 원본 쪽 트리의 중복(`line-shelf.ts` 27–31행)이다.
- **숫자 표기(C2)**: X·F 는 `fmt`(1e-4 반올림)가 아니라 전체 정밀도로 적는다 — `image-edit-plan.ts` 의 `exactMatrixOp`(`content-ops.ts` 20–22행의 `exact` 를 쓰고 |x| < 1e-12 는 0). `matrixOp` 는 바꾸지 않는다(3단계 바이트 동일성).
- **끼움 구분(C3)**: 앞 끼움은 공백으로 시작한다(`\nq\n…`). `planImageEdits` 끝에서 패치를 적용한 내용을 다시 훑어 그림 그리기 수·이름·차례가 계획과 같은지 확인하고 다르면 `image-edit-refused`.
- **엔진 쪽 꼴 검사**: 저장·미리보기 앞에서 `state.imageEdits` 를 `isImageEdit`·`IMAGE_EDITS_LIMIT`·`draw` 오름차순·delta 유한·|det| > EPS 로 본다. 선반이 없는 다시 쓰기(정규화본)에는 `requireNoImageEdits`.
- **GC 6 더함**: 과제 6·7 의 실제 Chrome 확인은 `samples/public/` 의 표본을 열 수 있다(신뢰하지 않는 데이터 — 실행하지 않고 브라우저로만 연다, 결과는 커밋하지 않음).
- **GC 11 더함**: core 의 `image-draw*` 도 허용(`src/core/image-draw-info.ts`).

## 파일 구조

새로 만드는 파일(책임 하나씩):

| 파일 | 책임 |
|---|---|
| `src/core/image-edit-limits.ts` | 수치(Global Constraints 12) |
| `src/core/image-matrix.ts` | 행렬 곱·역·켤레·쪽↔사용자 공간·결과 행렬·맞춤 행렬·사각형 꼭짓점·Frame 만들기·Dp 만들기(D3~D5) |
| `src/core/image-edits.ts` | `ImageEdit` 타입·정규형·꼴 검사·연산(`imageEditsOn`·`putImageEdit`·`dropImageEdit`·`imageEditsKept`·`imageEditsKey`·`sameImageEdit`·`toImageInput`) |
| `src/core/image-draw-info.ts` | 엔진 목록 값의 core 쪽 꼴(`ImageDrawInfo`·`ImageClip`·`ImageAbilities`·`ImageRefusal`) — 프로토콜과 구조가 같다(4단계 `LineEditInputShape` 관례) |
| `src/core/image-drag.ts` | 그림 끌기 미리보기(이동·크기·돌리기 → 새 Frame → Dp → 새 delta, 클립·능력 검사), 누름 맞추기(`imageAt` — 90% 규칙) |
| `src/engine/image-draw-clip.ts` | 클립·소프트 마스크 추적기(D7·D8) |
| `src/engine/image-draws.ts` | 쪽 원본 모형 → 그림 그리기 목록(D2·D6·D9) |
| `src/engine/image-draw-uses.ts` | 그림 객체가 다른 곳에서 그려지는지(일찍 멈춤, D10) |
| `src/engine/image-edit-plan.ts` | 편집 → 원본 기준 패치·이름 바꾸기·뺄 이름(D3·D12·D14) |
| `src/engine/image-edit-write.ts` | 출력 문서의 쪽 자원 사본에 새 그림 달기·이름 빼기(D13·D14) |
| `src/engine/image-requests.ts` | `runImageDraws`·`runImageJudge` |
| `src/app/image-draw-store.ts` | 쪽별 그림 목록 캐시(문서가 바뀌면 비움, 요청 중복 묶기, 상태 4가지) |
| `src/app/image-edit-flow.ts` | 판정 → 이력(`image-commit`·`image-revert`), 갈기 흐름 |
| `src/app/image-reduce.ts` | 액션·리듀서(`line-reduce.ts` 꼴) |
| `src/app/image-edit-text.ts` | 문구(거절·알림·요약) |
| `src/ui/ImageDrawLayer.tsx` | 고른 그림 윤곽·손잡이·끌기 미리보기·모서리 표시 |
| `src/ui/ImageDrawElements.tsx` | 키보드용 투명 요소(D20) |
| `src/ui/ImageDrawBar.tsx` | 고른 그림의 [지우기][갈아 끼우기]·막힘 까닭·갈기 진행률 |
| `src/ui/ImageDrawList.tsx` | 「이 쪽의 그림」 팝오버(D21) |
| `src/ui/useImageDrawPointer.ts` | 그림 끌기 포인터 처리 |
| `scripts/verify-images.mjs`, `scripts/verify/image-*.mjs` | `verify:images`(과제 12) |
| `docs/verification/stage5a.md` | 검증 기록(과제 13) |

고치는 파일(주된 것): `src/core/doc-state.ts`, `src/core/page-ops.ts`, `src/core/content-key.ts`, `src/core/asset-usage.ts`, `src/engine/protocol.ts`, `src/engine/errors.ts`, `src/engine/session.ts`, `src/engine/client.ts`, `src/engine/text-edit-write.ts`, `src/engine/build.ts`, `src/engine/page-preview.ts`, `src/engine/draw-images.ts`, `src/engine/build-notices.ts`, `src/app/app-store.ts`, `src/app/app-reduce.ts`, `src/app/download-text.ts`, `src/ui/object-gesture.ts`, `src/ui/useTextDoubleClick.ts`, `src/ui/ObjectLayer.tsx`, `src/ui/sketchable.ts`, 4단계 넘김 파일(과제 8~11).

---

### Task 1: core — 행렬·편집 값·상태 필드

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 계획 「개정 1」 절의 해당 항목 전문을 함께 읽는다):**
- `createDocState(source: SourceInfo): DocState`(doc-state.ts:96). `frameMatrix` 각 규칙은 확인됨(`[c,-s,s,c,cx,cy]`, 시계 방향) — `atan2(-b, a)` 그대로.
- D3′: `fitMatrix(ctm, width, height, rotation: Rotation)`, `effectiveMatrix(ctm, edit, rotation)`. 축 정렬·뒤집힘·90° CTM 은 `F = U·CTM⁻¹`(U = 원래 사각형의 사용자 공간 축 정렬 상자 안에, 쪽 `/Rotate` 를 거쳐 화면에서 위가 위가 되게 비율 맞춤·가운데 정렬한 단위 정사각형 행렬), 기울임은 기존 그림 공간 식. 위 시험 「맞춤」은 rotation 0 의 축 정렬 경우로 그대로 맞다. 시험 더함: r ∈ {0,90,180,270} × CTM {axis, flip, quarter} 마다 `mulM(F, ctm)` 이 놓는 그림의 (0,1)(왼쪽 위) 꼭짓점이 화면(`src/core/coords.ts` 의 쪽 → 화면 변환 — 이름을 읽고 쓴다)에서 맞춘 상자의 왼쪽 위로 가고, 비율이 새 그림과 같다.
- D6′·D9′·D11: `ImageBlockReason` 에 `"partial-clip"`·`"in-text"` 더함. `ImageDrawInfo` 에 `ref: string | null`, `mask: "none" | "image-mask" | "smask" | "mask"`, `imageMask` 는 뺀다.
- 꼴 검사: `isImageEdit` 는 delta 의 여섯 성분이 유한하고 |det| > `IMAGE_MATRIX_EPS` 인지도 본다.
- `sketchable` 의 실제 함수는 `pageSketchable(state, page, assets)`(src/ui/sketchable.ts:21) — 시험 11 은 그것으로.
- 이름 규칙: core 의 `image-draw*` 허용.

**먼저 읽는다:** `src/core/doc-state.ts`, `src/core/line-edits.ts`, `src/core/page-ops.ts`(123·204행 부근), `src/core/content-key.ts`, `src/core/asset-usage.ts`, `src/core/coords.ts`, `src/core/frame-geometry.ts`, `src/core/own-keys.ts`, `src/core/own-record.ts`, `src/core/preview-state.ts`, `src/ui/sketchable.ts`.

**Files:**
- Create: `src/core/image-edit-limits.ts`, `src/core/image-matrix.ts`, `src/core/image-edits.ts`, `src/core/image-draw-info.ts`
- Modify: `src/core/doc-state.ts`, `src/core/page-ops.ts`, `src/core/content-key.ts`, `src/core/asset-usage.ts`, `src/ui/sketchable.ts`
- Test: `src/core/image-matrix.test.ts`, `src/core/image-edits.test.ts`, 기존 `doc-state`·`page-ops`·`content-key`·`asset-usage` 시험에 더함

**Interfaces:**
- Produces:
  - `image-matrix.ts`: `mulM(m: Matrix, n: Matrix): Matrix`, `invM(m: Matrix): Matrix`(= `coords.invertMatrix`), `conjugate(d: Matrix, ctm: Matrix): Matrix`, `pageToUser(dp: Matrix, box: Box): Matrix`, `userToPage(d: Matrix, box: Box): Matrix`(둘은 **변환**의 좌표계 바꾸기 — 켤레), `placeInPage(m: Matrix, box: Box): Matrix`(**점을 놓는 행렬** M(단위 정사각형 → 사용자 공간)을 쪽 공간으로 — `mulM(m, translate(-box[0], -box[1]))`; 손잡이·맞추기는 이것을 쓴다), `fitMatrix(ctm: Matrix, width: number, height: number): Matrix`, `effectiveMatrix(ctm: Matrix, edit: ImageEdit | undefined): Matrix`, `quadOf(m: Matrix): readonly [Point, Point, Point, Point]`, `quadArea(q): number`, `frameOfMatrix(m: Matrix): Frame`, `deltaBetween(from: Frame, to: Frame): Matrix`, `isIdentity(m: Matrix): boolean`, `classifyMatrix(m: Matrix): "axis" | "flip" | "quarter" | "skew" | "degenerate"`.
  - `image-edits.ts`: `ImageEdit`, `ImageReplacement`, `ImageEditInputShape`(= `ImageEdit` 과 같은 구조), `normalizeImageEdit(e): ImageEdit | null`, `isImageEdit(v): v is ImageEdit`, `imageEditsOn(state, page)`, `imageEditOf(state, page, draw)`, `putImageEdit(state, page, edit)`, `dropImageEdit(state, page, draw)`, `imageEditsKept(state, pred)`, `sameImageEdit(a, b)`, `imageEditsKey(edits)`, `toImageInput(e)`, `hasImageEdits(state)`.
  - `image-draw-info.ts`: `ImageClip`, `ImageAbilities`, `ImageBlockReason = "degenerate" | "complex-clip" | "soft-mask" | "skew" | "image-mask"`, `ImageRefusal`, `ImageDrawInfo`, `ImageDrawList`.
  - `DocState.imageEdits`.

- [ ] **Step 1: 실패 시험 — 행렬**

`src/core/image-matrix.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { mulM, conjugate, pageToUser, fitMatrix, effectiveMatrix, frameOfMatrix, deltaBetween, quadOf, classifyMatrix } from "./image-matrix.ts";
import type { Matrix } from "./coords.ts";

const near = (a: readonly number[], b: readonly number[], eps = 1e-9) =>
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) <= eps, `${i}: ${v} ≠ ${b[i]}`));

test("켤레: X·CTM = CTM·D (Do 앞에 X 를 넣으면 사용자 공간에서 D 를 얹은 것)", () => {
  const ctm: Matrix = [0, 50, -30, 0, 200, 100]; // 90° 돌린 그림
  const d: Matrix = [1, 0, 0, 1, 10, -5];          // 사용자 공간 평행 이동
  near(mulM(conjugate(d, ctm), ctm), mulM(ctm, d));
});

test("쪽 공간 이동은 상자 원점과 무관하게 같은 사용자 공간 이동", () => {
  const dp: Matrix = [1, 0, 0, 1, 7, 3];
  near(pageToUser(dp, [100, 200, 712, 992]), [1, 0, 0, 1, 7, 3]);
  const rot: Matrix = [0, -1, 1, 0, 0, 0];         // 쪽 공간 원점 기준 돌림
  // p ↦ R(p − b) + b, b = (100, 200): x′ = y − 100, y′ = −x + 300
  near(pageToUser(rot, [100, 200, 712, 992]), [0, -1, 1, 0, -100, 300]);
});

test("맞춤: 가로가 긴 새 그림은 세로 가운데 정렬로 상자에 든다", () => {
  const ctm: Matrix = [100, 0, 0, 100, 0, 0];      // 100×100 상자
  const f = fitMatrix(ctm, 200, 100);                // 2:1
  const q = quadOf(mulM(f, ctm));
  near([q[0].x, q[0].y, q[2].x, q[2].y], [0, 25, 100, 75]);
});

test("결과 행렬 M = F·CTM·D 이고 뒤집힘은 남는다", () => {
  const ctm: Matrix = [50, 0, 0, -30, 10, 80];      // 위아래 뒤집힘
  const m = effectiveMatrix(ctm, { draw: 0, print: "0".repeat(16), delta: [1, 0, 0, 1, 5, 0] });
  near(m, [50, 0, 0, -30, 15, 80]);
  assert.equal(classifyMatrix(m), "flip");
});

test("Frame 과 Dp: 크기를 두 배로 키운 Frame 사이의 Dp 를 얹으면 상자가 그 Frame 이 된다", () => {
  const m: Matrix = [40, 0, 0, 20, 100, 100];
  const f0 = frameOfMatrix(m);
  assert.deepEqual([f0.cx, f0.cy, f0.w, f0.h, f0.angle], [120, 110, 40, 20, 0]);
  const f1 = { ...f0, w: 80, h: 40 };
  const m1 = mulM(m, deltaBetween(f0, f1));
  const g = frameOfMatrix(m1);
  near([g.cx, g.cy, g.w, g.h, g.angle], [120, 110, 80, 40, 0]);
});

test("분류: 축·뒤집힘·90°·기울임·퇴화", () => {
  assert.equal(classifyMatrix([2, 0, 0, 3, 0, 0]), "axis");
  assert.equal(classifyMatrix([-2, 0, 0, 3, 0, 0]), "flip");
  assert.equal(classifyMatrix([0, 2, -3, 0, 0, 0]), "quarter");
  assert.equal(classifyMatrix([2, 1, 0, 3, 0, 0]), "skew");
  assert.equal(classifyMatrix([2, 0, 4, 0, 0, 0]), "degenerate");
});
```

- [ ] **Step 2: 실패 확인** — `node --test src/core/image-matrix.test.ts` → 모듈 없음으로 실패.

- [ ] **Step 3: 구현** — `src/core/image-edit-limits.ts`:

```ts
// 5단계 A(기존 그림)의 수치를 한 곳에 둔다(계획 Global Constraints 12).
/** 결과 넓이가 쪽 상자 넓이의 이 비율 이상이면 누름으로 잡지 않는다(스펙 5.1 — 스캔 쪽) */
export const IMAGE_PICK_MAX_AREA = 0.9;
/** 클립 상자 안 판정 여유(pt) */
export const IMAGE_CLIP_SLACK = 0.01;
/** 지문 격자(1/값 pt) — 0.01pt */
export const IMAGE_PRINT_GRID = 100;
/** 항등 판정·퇴화 판정의 허용 오차 */
export const IMAGE_MATRIX_EPS = 1e-9;
/** 쪽 하나의 그림 그리기 상한(넘으면 그 쪽은 고를 수 없음) */
export const IMAGE_DRAWS_LIMIT = 2000;
/** 한 쪽의 그림 편집 상한(요청 꼴 검사) */
export const IMAGE_EDITS_LIMIT = 2000;
/** 고친 그림 모서리 표시 길이(px) */
export const MARK_CORNER_PX = 10;
```

`src/core/image-matrix.ts` — 위 Interfaces 의 함수. 핵심 식:

```ts
// 기존 그림의 변환(계획 D3~D5). 행렬은 PDF 행 벡터 규칙: x' = a·x + c·y + e, y' = b·x + d·y + f.
// mulM(m, n) = 점에 m 을 먼저, 그다음 n(엔진 line-glyph-state.ts 의 mul 과 같은 식 — core 가 엔진을 import 하지 않게 따로 둔다).
import { invertMatrix, type Box, type Matrix, type Point } from "./coords.ts";
import { frameMatrix } from "./frame-geometry.ts";
import type { Frame } from "./objects.ts";
import type { ImageEdit } from "./image-edits.ts";
import { IMAGE_MATRIX_EPS } from "./image-edit-limits.ts";

export const IDENTITY_M: Matrix = [1, 0, 0, 1, 0, 0];

export function mulM(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}
export const invM = invertMatrix;
const translate = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];

/** X = CTM·D·CTM⁻¹ — Do 바로 앞에 `X cm` 을 넣으면 새 CTM 이 CTM·D 가 된다 */
export function conjugate(d: Matrix, ctm: Matrix): Matrix {
  return mulM(mulM(ctm, d), invM(ctm));
}
/** 쪽 공간(상자 왼쪽 아래 원점) 변환 → 사용자 공간 변환 */
export function pageToUser(dp: Matrix, box: Box): Matrix {
  return mulM(mulM(translate(-box[0], -box[1]), dp), translate(box[0], box[1]));
}
export function userToPage(d: Matrix, box: Box): Matrix {
  return mulM(mulM(translate(box[0], box[1]), d), translate(-box[0], -box[1]));
}
/** 새 그림(w×h 픽셀)을 원래 상자 안에 비율을 지켜 가운데 맞춤하는 단위 공간 행렬 F(스펙 4.3) */
export function fitMatrix(ctm: Matrix, width: number, height: number): Matrix {
  const W = Math.hypot(ctm[0], ctm[1]);
  const H = Math.hypot(ctm[2], ctm[3]);
  const r = width / height;
  if (W / H > r) { const sx = (r * H) / W; return [sx, 0, 0, 1, (1 - sx) / 2, 0]; }
  const sy = W / (r * H);
  return [1, 0, 0, sy, 0, (1 - sy) / 2];
}
/** 화면에 보일 결과 행렬 M = F·CTM·D (사용자 공간) */
export function effectiveMatrix(ctm: Matrix, edit: ImageEdit | undefined): Matrix {
  const f = edit?.replacement ? fitMatrix(ctm, edit.replacement.width, edit.replacement.height) : IDENTITY_M;
  return mulM(mulM(f, ctm), edit?.delta ?? IDENTITY_M);
}
```

`quadOf(m)` = 단위 정사각형 (0,0)(1,0)(1,1)(0,1) 의 상, `quadArea` = 신발끈 공식 절댓값, `frameOfMatrix(m)`:

```ts
export function frameOfMatrix(m: Matrix): Frame {
  const cx = 0.5 * m[0] + 0.5 * m[2] + m[4];
  const cy = 0.5 * m[1] + 0.5 * m[3] + m[5];
  const w = Math.hypot(m[0], m[1]);
  const h = Math.hypot(m[2], m[3]);
  // frameMatrix 의 각은 시계 방향(쪽 공간 y 위) — (a,b) 가 (cos, −sin) 이다
  const deg = (Math.atan2(-m[1], m[0]) * 180) / Math.PI;
  return { cx, cy, w, h, angle: ((deg % 360) + 360) % 360 };
}
/** 가운데 단위 정사각형([-½,½]²) → 상자 */
const unitToFrame = (f: Frame): Matrix => mulM([f.w, 0, 0, f.h, 0, 0], frameMatrix(f));
export function deltaBetween(from: Frame, to: Frame): Matrix {
  return mulM(invM(unitToFrame(from)), unitToFrame(to));
}
```

(`frameMatrix` 의 뜻 — `[c, -s, s, c, cx, cy]`, 시계 방향 — 은 `src/core/frame-geometry.ts` 14행으로 **확인하고 쓴다**. 각 부호가 다르면 `frameOfMatrix` 의 `atan2` 부호를 맞추고, 위 시험의 돌림 경우를 하나 더해 지킨다.) `classifyMatrix`: |det| < EPS → degenerate, |b|,|c| ≤ EPS → a·d>0 이면 axis 아니면 flip, |a|,|d| ≤ EPS → quarter, 그 밖 skew. `isIdentity`: 성분 차가 모두 EPS 이하.

- [ ] **Step 4: 통과 확인** — `node --test src/core/image-matrix.test.ts` → PASS.

- [ ] **Step 5: 실패 시험 — 편집 값과 상태**

`src/core/image-edits.test.ts` 에 다음을 쓴다(상태는 `createDocState` 로 만든다 — 시그니처 **확인하고 쓴다**):
1. `normalizeImageEdit({ draw: 0, print, removed: true, delta: [...] })` → `delta` 가 빠진 `{ draw, print, removed: true }`.
2. `normalizeImageEdit({ draw: 0, print, delta: [1,0,0,1,0,0] })` → `null`(항등만 있으면 편집이 아님).
3. `isImageEdit` 가 모르는 키·음수 `draw`·16자 아닌 `print`·`removed: false`·`replacement.width <= 0` 을 거절.
4. `putImageEdit` 가 `draw` 오름차순으로 끼우고, 같은 `draw` 는 바꾸며, 원본 쪽이 아니면 `RangeError`.
5. `dropImageEdit` 가 없는 것을 지우면 같은 상태 객체.
6. `imageEditsKey` 가 같은 객체 목록이면 같은 문자열, 새 객체면 다른 문자열이고 글자가 `[0-9a-z.]` 뿐.
7. `isPristine(createDocState(...))` 은 참, 그림 편집 하나를 넣으면 거짓.
8. `contentKey` 가 그림 편집이 있는 쪽에서 비지 않고, 개체·글 편집·그림 편집의 세 부분이 서로 다른 구분으로 이어진다(`objectPartOf` 의 결과는 그대로).
9. `deletePages` 로 그 쪽을 지우면 `imageEdits` 에서 그 쪽 키가 빠진다. `subsetState(state, [page])` 는 그 쪽의 그림 편집을 싣는다.
10. `assetsOf`·`assetsInHistory`·`pageAssets` 가 `replacement.asset` 을 센다.
11. `sketchable`(`src/ui/sketchable.ts`)이 그림 편집이 있는 쪽을 덧그리기 불가로 본다(글 편집과 같은 까닭 — 쪽 내용이 바뀐다).

- [ ] **Step 6: 실패 확인** — 해당 시험들이 실패.

- [ ] **Step 7: 구현**
- `image-edits.ts` — `line-edits.ts` 의 꼴을 그대로 본뜬다: 공유 빈 배열, `setOwn`, `hasExactKeys(v, ["draw","print"], ["delta","removed","replacement"])`, 지문 `/^[0-9a-f]{16}$/`, 객체마다 WeakMap 일련번호(`imageEditSerial`)와 `imageEditsKey = 일련번호들을 "." 로 이음`. `ImageEditInputShape` 는 `ImageEdit` 과 같은 구조로 둔다(프로토콜이 core 를 쓰지 않게 — `LineEditInputShape` 관례). `toImageInput` 은 선택 필드를 있을 때만 조건부로 펼친다(`undefined` 키를 싣지 않는다).
- `doc-state.ts` — `imageEdits` 필드(주석: 키는 order 의 원본 쪽, 편집이 있는 쪽만, 연산은 `image-edits.ts`), `import type { ImageEdit }`, `DOC_STATE_KEYS` 에 `imageEdits: true`, `createDocState` 에 `imageEdits: {}`, `isPristine` 164행에 `isEmptyRecord(state.imageEdits)`.
- `page-ops.ts` — `deletePages`·`subsetState` 에서 `lineEditsKept` 와 같은 자리에 `imageEditsKept`.
- `content-key.ts` — 글 편집 부분 뒤에 그림 편집이 있으면 `"_i" + imageEditsKey(...)`(글 편집이 없으면 `"__i"` 처럼 빈 글 부분을 두어 구간이 갈리게 — 구분 규칙을 머리 주석에 적는다). 허용 글자 `[0-9a-z._]` 를 지킨다.
- `asset-usage.ts` — 세 함수가 `imageEdits` 의 `replacement.asset` 을 더한다.
- `sketchable.ts` — 그림 편집이 있는 쪽은 불가.
- `image-draw-info.ts` — D6·D9·D11 의 타입.

- [ ] **Step 8: 통과 확인** — `npm test` 전체 실패 0, `npm run typecheck` 0. `DocState` 를 직접 만드는 기존 시험·도우미가 새 필드 때문에 타입 오류를 내면 `imageEdits: {}` 를 더해 고친다(그 수를 보고에 적는다).

- [ ] **Step 9: 커밋**

```bash
git add src/core/image-edit-limits.ts src/core/image-matrix.ts src/core/image-matrix.test.ts src/core/image-edits.ts src/core/image-edits.test.ts src/core/image-draw-info.ts src/core/doc-state.ts src/core/page-ops.ts src/core/content-key.ts src/core/asset-usage.ts src/ui/sketchable.ts <타입 오류로 고친 시험 파일들>
git commit -m "기능: 기존 그림 편집 값(imageEdits)과 변환 행렬 셈 — 5단계 A 과제 1"
```

---

### Task 2: 엔진 — 그림 그리기 목록

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 계획 「개정 1」 절의 D2′·D6′·D9′ 전문을 함께 읽는다):**
- 목록은 글 모형(`PageModel`)에 기대지 않는다: 선반 문서 `lines.doc` 의 잎 `lines.doc.getPage(index).node`, 자원 `pageResources(lines.doc.context, leaf)`, 내용 `readPageContent(lines.doc.context, leaf)`. `duplicate` 판정만 `PageView`. `model === null`(글꼴이 깨짐)이어도 그림 목록은 낸다. `unreadable` = 내용 읽기·훑기 실패.
- 이름 자리 = `Do` 의 마지막 피연산자 바이트 자리 `op.at[op.at.length-1]`, 이름이 아니면 목록에 넣지 않는다. 시험 더함: `/Im#5f0 Do` 와 붙여 쓴 `cm/Im0 Do`.
- `BT` 안의 `Do` → `transform: "none"`, `why: "in-text"`(remove·replace 는 그대로). 시험 더함.
- 시험 3 은 클립이 그림을 다 감싸는 예(`0 0 100 100 re W n`)로 바꾸고, 일부 잘림 예(원래 시험 3 의 `0 0 40 40`)는 `transform: "none"`, `why: "partial-clip"` 로 따로.
- 필드 `ref`(간접이면 `"N G"`, 직접이면 null)·`mask`, `imageMask` 없음. 클립 추적기 q 깊이 초과 → `unreadable`.
- 세션 시험: `lineSession(bytes, opts?, password?)`·`built(r)`(src/engine/test-support/line-session.ts:24·57).

**먼저 읽는다:** `src/engine/content-tokens.ts`, `src/engine/line-glyph-ops.ts`(`STATE_ROWS`·`concat`), `src/engine/line-glyphs.ts`(179–203·282–314행), `src/engine/line-resources.ts`(170–271행), `src/engine/scan-detect.ts`(216–251행 `handleDo`), `src/engine/build-resource-graph.ts`(`pageResources`·`subdict`), `src/engine/line-shelf.ts`(`SourceLines.page`·`PageView`), `src/engine/line-requests.ts`(`runLineInfo`·`linesOf`·`malformed`), `src/engine/line-print.ts`, `src/engine/protocol.ts`, `src/engine/session.ts`(`dispatch`), `src/engine/client.ts`(`lineVia`·`LineResults`), `src/engine/errors.ts`, `src/engine/test-support/synthetic-pdf.ts`.

**Files:**
- Create: `src/engine/image-draw-clip.ts`, `src/engine/image-draws.ts`, `src/engine/image-requests.ts`
- Modify: `src/engine/protocol.ts`, `src/engine/session.ts`, `src/engine/client.ts`, `src/engine/line-print.ts`(지문 함수 `imagePrint` 를 더하거나 `fnv1a` 를 내보냄)
- Test: `src/engine/image-draw-clip.test.ts`, `src/engine/image-draws.test.ts`, `src/engine/image-requests.test.ts`

**Interfaces:**
- Consumes: `ImageDrawInfo`·`ImageDrawList`·`ImageClip`·`ImageAbilities`(과제 1), `classifyMatrix`·`quadOf`(과제 1), `IMAGE_DRAWS_LIMIT`·`IMAGE_PRINT_GRID`.
- Produces:
  - `listImageDraws(ctx: PDFContext, content: Uint8Array, resources: PDFDict | undefined): ImageDrawInfo[] | "too-many"` (`image-draws.ts`) — 원본 쪽 내용·자원에서.
  - `imagePrint(name: string, ref: string, ctm: Matrix): string`.
  - 요청 `{ id; type: "image-draws"; sourceId: string; index: number }` → 응답 `{ id; ok: true; type: "image-draws"; result: ImageDrawList }`.
  - `EngineClient.imageDraws(sourceId: string, index: number, signal?: AbortSignal): Promise<ImageDrawList>`.

- [ ] **Step 1: 실패 시험 — 클립 추적기**

`src/engine/image-draw-clip.test.ts` — 추적기를 연산자 목록으로 직접 몬다(`ClipTracker` 의 `op(op, operands, ctm)`·`push()`·`pop()`·`current()` — 이 과제가 정하는 꼴):
1. `10 20 100 50 re W n` (CTM 항등) → `{ kind: "rect", box: [10, 20, 110, 70] }`.
2. 위 뒤 `0 0 60 60 re W n` → 교집합 `[10, 20, 60, 60]`.
3. `0 0 m 10 0 l 10 10 l h W n` → `complex`.
4. `q 0 0 5 5 re W n Q` 뒤 → `none`(Q 가 되돌림).
5. CTM `[0.7,0.7,-0.7,0.7,0,0]` 에서 `re W n` → `complex`.
6. `BT 7 Tr ... ET` → `ET` 뒤 `complex`.
7. 소프트 마스크: `gs` 이름 셋(`/SMask` 사전 있음·`/None`·없음)을 넣은 가짜 조회로 켬·끔·그대로.

- [ ] **Step 2: 실패 확인.**

- [ ] **Step 3: 구현** — `image-draw-clip.ts`(D7·D8). 상태 `{ clip: ImageClip; softMask: boolean }` 를 `q`/`Q` 스택(깊이 상한은 `Q_DEPTH_LIMIT` — 넘으면 `GlyphLimitError` 와 같은 꼴로 `"too-many"` 처리하도록 부르는 쪽에 알린다), 지금 경로 `{ rect: Box | null; complex: boolean; count: number }`, `pendingClip`. 칠하기·끝내기 연산자 `S s f F f* B B* b b* n` 에서 `pendingClip` 이면 교집합을 셈하고 경로를 비운다. `re` 의 사용자 공간 상자는 네 꼭짓점의 상을 감싼 상자(CTM 이 축 정렬·90° 일 때만 — 아니면 complex).

- [ ] **Step 4: 통과 확인.**

- [ ] **Step 5: 실패 시험 — 목록**

`src/engine/image-draws.test.ts`(`buildSynthetic` 로 문서를 만들고 `pageResources`·내용 바이트를 꺼내 `listImageDraws` 를 부른다 — 꺼내는 법은 `src/engine/line-shelf.ts` 가 모형을 만드는 길을 **확인하고 쓴다**):
1. `q 50 0 0 30 10 20 cm /Im0 Do Q` → 하나: `draw 0`, `name "Im0"`, `ctm [50,0,0,30,10,20]`, `clip none`, `abilities { transform: "free", remove: true, replace: true }`, `width 1`, `height 1`, `filter null`.
2. 같은 쪽에 폼 `Fm0`(안에서 `Im0` 을 그림)과 `BI … EI` 와 그림 둘 → 쪽 수준 그림 `Do` 만 순번 0·1(폼·인라인은 세지 않음).
3. `q 0 0 40 40 re W n 50 0 0 30 10 20 cm /Im0 Do Q` → `clip rect [0,0,40,40]`, `transform "inside-clip"`.
4. 둥근 클립 → `transform "none"`, `why "complex-clip"`. 기운 행렬(`[30,10,0,30,0,0]`) → `"move-only"`, `why "skew"`. `/ImageMask true` 그림 → `replace false`, `why "image-mask"`. 퇴화(`[50,0,100,0,0,0]`) → `transform "none"`, `replace false`.
5. ExtGState `/SMask` 사전 뒤 그림 → `transform "none"`, `why "soft-mask"`.
6. 지문: 같은 입력이면 같고, CTM 이 0.01pt 넘게 다르면 다르다.
7. 그리기 `IMAGE_DRAWS_LIMIT + 1` 개 → `"too-many"`.
8. 깨진 내용(`ContentSyntaxError`)은 그때까지 모은 것을 내지 않고 오류를 위로 던진다(요청 처리기가 `unreadable` 로 바꾼다).

- [ ] **Step 6: 실패 확인.**

- [ ] **Step 7: 구현** — `image-draws.ts`: `iterateContentOps(content, { spans: true })` 를 돌며 CTM(`q`/`Q`/`cm` — `cm` 피연산자가 여섯 수가 아니면 그 상태의 CTM 을 "모름"으로 두고 그 뒤 그림은 `transform none`·`replace false`·`why "degenerate"`), 클립 추적기, `Do` 에서 이름 → `subdict(ctx, resources, "XObject")` 의 값(간접이면 `ref` 를 `"N G"` 로) → `/Subtype /Image` 일 때만 기록(`/ImageMask`·`/Width`·`/Height`·`/Filter`(배열이면 첫 이름)). 폼이면 들어가지 않는다. 능력은 D6 의 차례. `print` 는 `imagePrint`.
   `image-requests.ts` 의 `runImageDraws(held, req)`: `linesOf`(원본·쪽 번호 확인)로 `PageView` 를 받아 `duplicate` 면 `{ draws: [], block: "duplicate-page" }`, `model === null` 이면 `"unreadable"`, 목록이 `"too-many"` 면 그 block. 쪽 자원은 선반 원본 문서의 그 쪽 `pageResources`(**확인하고 쓴다** — 모형이 자원 사전을 들고 있지 않으면 `SourceLines.doc` 에서 쪽을 찾아 읽는다).
   `protocol.ts` 에 요청·응답 갈래(몸통은 `type` 별칭 — 65·179행 주석), `session.ts` `dispatch` 에 갈래, `client.ts` 에 `LineResults["image-draws"]` 와 `imageDraws`(그 원본 `needs` 로 — 워커 재시작 때 다시 열기).

- [ ] **Step 8: 통과 확인** — 위 시험 + `image-requests.test.ts`(세션을 열고 `image-draws` 요청을 보내 결과와 block 셋을 확인 — `src/engine/test-support/line-session.ts` 의 세션 여는 꼴을 **확인하고 쓴다**). `npm test`·`npm run typecheck`.

- [ ] **Step 9: 커밋** — `기능: 쪽의 그림 그리기 목록(클립·소프트 마스크·능력) — 5단계 A 과제 2`.

---

### Task 3: 엔진 — 그림 편집 계획(패치)과 판정 요청

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 계획 「개정 1」 절의 숫자 표기·끼움 구분·D10′·D12′ 전문을 함께 읽는다):**
- X·F 는 `exactMatrixOp`(`content-ops.ts` 20–22행 `exact`, |x|<1e-12 → 0)로 적는다. `fmt`/`matrixOp` 를 쓰지 않는다(바꾸지도 않는다).
- 앞 끼움은 공백으로 시작(`\nq\n…`). 시험 1 에 `cm/Im0 Do Q`(공백 없음) 경우 더함. `planImageEdits` 끝에 패치 적용 결과를 `drawSpans` 로 다시 훑어 그리기 수·이름·차례 확인, 다르면 거절.
- 이름 바꿈 자리는 마지막 피연산자의 바이트 자리(`#xx` 이름 시험). 앞 끼움 + 이름 바꿈은 한 패치.
- 한 쪽 갈기 여럿이면 `MPRp<k>` 를 계획 안에서 차례로(앞에서 준 이름도 뺌). delta 없는 갈기는 F 만.
- `fitMatrix`·`effectiveMatrix` 는 rotation 을 받는다(과제 1 개정) — 계획 함수는 쪽 회전을 인자로 받는다.
- D10′: `sharedElsewhere` 는 지금 상태(order 의 쪽, 상태의 그림 편집이 지우거나 간 그리기는 뺌, 폼·자기 자원 없는 폼/Type3 포함) 기준 남은 실제 그리기 수 > 0. 판정 요청은 그래서 `images` 에 그 문서의 다른 쪽 편집도 알아야 한다 → 요청 꼴 `{ …; others: { index: number; images: ImageEditInput[] }[] }`(같은 원본의 다른 쪽 그림 편집)와 `order: number[]`(상태 order 에 남은 그 원본의 쪽 번호)를 더한다.
- D12′: 글 판정 요청(`line-judge`·`line-info`·`line-replace`)에 선택 필드 `images?: ImageEditInput[]` 를 더하고, 글 패치가 그 쪽 그림 패치와 겹치면 새 `LineRefusal` `"image-overlap"`(문구 "고친 그림과 겹쳐 이 줄을 고칠 수 없습니다")으로 거절. 앱 쪽 실기(싣기)는 과제 5.
- Modify 더함: `src/engine/font-requests.ts`(`case "image-judge": return keysOf(req.lines)`), `src/engine/session.ts` 오류 직렬화(71–75행)·`src/engine/engine-connection.ts`(133행 오류 복원)에 `image` 필드. 시험: 사용자 글꼴 글 편집이 있는 쪽의 판정이 지나고, 거절 오류의 `image.why` 가 클라이언트에 도착.
- 글 계획은 `computeLines(lines, index, edits)`(line-requests.ts:80), 글 판정 `runLineJudge`(144).

**먼저 읽는다:** `src/engine/line-patch.ts`, `src/engine/content-ops.ts`(`fmt`·`matrixOp` 15·41행), `src/engine/text-edit-write.ts`(`planTarget`·`writeLineEdits`), `src/engine/line-requests.ts`(`runLineJudge`·`checkEdits`), 과제 2 의 파일.

**Files:**
- Create: `src/engine/image-edit-plan.ts`, `src/engine/image-draw-uses.ts`
- Modify: `src/engine/image-requests.ts`, `src/engine/protocol.ts`, `src/engine/session.ts`, `src/engine/client.ts`, `src/engine/errors.ts`
- Test: `src/engine/image-edit-plan.test.ts`, `src/engine/image-draw-uses.test.ts`, `src/engine/image-requests.test.ts`(더함)

**Interfaces:**
- Consumes: 과제 1 의 `effectiveMatrix`·`conjugate`·`fitMatrix`·`quadOf`·`normalizeImageEdit`·`isImageEdit`, 과제 2 의 `listImageDraws`.
- Produces:
  - `planImageEdits(draws: readonly ImageDrawInfo[], content: Uint8Array, edits: readonly ImageEdit[], newName: (edit: ImageEdit) => string): ImagePlan | { refused: ImageRefusal; draw: number }`
  - `ImagePlan { patches: Patch[]; dropNames: string[]; replacements: { draw: number; name: string; asset: AssetId }[] }`
  - `drawSpans(content: Uint8Array): { draw: number; start: number; end: number }[]` — 그림 `Do` 의 [이름 시작, `Do` 끝) 바이트 자리(과제 2 의 훑기와 같은 순번).
  - `isDrawnElsewhere(doc: PDFDocument, pageIndex: number, draw: number, ref: string): boolean` (`image-draw-uses.ts`)
  - 요청 `image-judge`(D10) → `ImageJudgeResult = { ok: true; sharedElsewhere: boolean } | { ok: false; why: ImageRefusal }`, `EngineClient.imageJudge(body, signal?)`.
  - `EngineErrorCode` 에 `"image-edit-refused"`(오류에 `image?: { draw: number; why: ImageRefusal }`).

- [ ] **Step 1: 실패 시험 — 계획**

`src/engine/image-edit-plan.test.ts`:
1. 옮기기: 내용 `q 50 0 0 30 10 20 cm /Im0 Do Q`, 편집 `{ draw: 0, print, delta: [1,0,0,1,5,0] }` → 패치를 적용한 바이트가 `q 50 0 0 30 10 20 cm q 1 0 0 1 5 0 cm /Im0 Do Q Q` 꼴(앞뒤 끼움 — 공백·줄바꿈은 `\n` 으로 구분하되 시험은 연산자 열로 견준다: `iterateContentOps` 로 다시 읽어 `[q, cm, q, cm, Do, Q, Q]` 와 cm 피연산자 `X = conjugate(D, CTM)` 이 1e-6 안).
2. 다시 읽은 결과의 그림 CTM(목록을 패치된 내용으로 다시 냄)이 `effectiveMatrix(CTM, edit)` 와 1e-6 안 — 뒤집힘·90° 각각.
3. 지우기 → `Do` 가 사라지고 `dropNames` 에 `"Im0"`(쪽에 다른 `/Im0 Do` 가 남아 있으면 비어 있다).
4. 갈기 + 옮기기 → `q X cm F cm /MPRp0 Do Q` 이고 `replacements = [{ draw: 0, name: "MPRp0", asset }]`, `dropNames` = 원래 이름(다른 그리기가 없을 때).
5. 지문이 다르면 `{ refused: "print", draw: 0 }`. 능력 밖 변환(사각 아닌 클립 그림에 delta)·클립 밖 결과(inside-clip 인데 사각형이 상자를 넘음)·기운 그림에 평행 이동 아닌 delta → `"transform"`/`"outside-clip"`. `/ImageMask` 에 replacement → `"replace"`. 목록에 없는 `draw` → `"print"`.
6. 둘 이상의 편집이 같은 쪽에 있을 때 패치가 원본 기준이며 겹치지 않는다(`applyPatches` 가 받는다).

- [ ] **Step 2: 실패 확인.**

- [ ] **Step 3: 구현** — `image-edit-plan.ts`. 끼움 바이트: 앞 `q\n${matrixOp(X)}\n` (+ F 가 항등이 아니면 `${matrixOp(F)}\n`), 뒤 `\nQ`(`matrixOp` 가 끝에 ` cm` 을 붙이는지 **확인하고 쓴다**). 갈기는 이름 자리 `[start, start+1+name.length)` 를 `/${newName}` 으로 바꾸는 패치(앞 끼움과 같은 시작 자리의 끼움 패치는 `applyPatches` 의 "같은 자리면 끼움 먼저" 정렬에 기대지 말고, **앞 끼움과 이름 바꿈을 하나의 패치**(`[start, start+이름길이)` → `q…cm\n/NEW`)로 만든다). 지우기는 `[start, end)` 를 빈 바이트로. 숫자는 `fmt`. `dropNames`: 패치를 적용한 내용을 `drawSpans` 로 다시 훑어 남은 이름 집합에 없는 원래 이름.
   `image-draw-uses.ts`: 문서의 모든 쪽 내용과 폼(깊이 8, 순환 건너뜀)을 훑어 `ref` 를 가리키는 `Do` 가 (그 쪽·그 순번 밖에서) 하나라도 나오면 곧바로 참.
   `runImageJudge`: 꼴 검사(`isImageEdit`·`IMAGE_EDITS_LIMIT`·글 편집은 `checkEdits`), 목록 → 글 계획(`computeLines` — `runLineJudge` 가 쓰는 길 **확인하고 쓴다**)의 패치와 그림 패치가 겹치면 `line-overlap`, 아니면 `{ ok: true, sharedElsewhere }`(target 이 지우기·갈기일 때만 셈, 아니면 false).

- [ ] **Step 4: 통과 확인.**

- [ ] **Step 5: 실패 시험 — 판정 요청과 쓰임** — `image-draw-uses.test.ts`: `sharedDoc` 의 공유 자원 문서에서 같은 그림을 다른 쪽이 그리면 참, 폼 안에서만 다시 그리면 참, 그 그리기뿐이면 거짓. `image-requests.test.ts`: 판정 요청의 셋(받음·지문 거절·글 패치와 겹침 거절 — 겹침은 글 편집 범위 안에 `Do` 가 있는 쪽을 `buildSynthetic` 으로 만든다).

- [ ] **Step 6: 실패 확인 → 구현 → 통과** — `npm test`·`typecheck`.

- [ ] **Step 7: 커밋** — `기능: 기존 그림 편집의 원본 기준 패치와 판정 요청 — 5단계 A 과제 3`.

---

### Task 4: 엔진 — 저장·미리보기에 쓰기

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 계획 「개정 1」 절의 D2′·D13′·D14′·엔진 꼴 검사 전문을 함께 읽는다):**
- 목록·지문·계획은 선반(`lines.doc`)의 그 쪽에서, 출력 문서(바탕·끼워 넣은 사본·copy 미리보기 `out`)에는 바이트 패치와 이름만. 쓰기 전 확인: 출력 잎 풀린 내용 = 선반 잎 풀린 내용(글 편집 함께인 쪽은 `view.model.content` 와도 같음). **글 편집이 없는 쪽은 `planTarget` 을 부르지 않는다.**
- shelf 는 문서마다(`Map<PDFDocument, ImageShelf>`), copy 길은 `out` 의 것, 자산 지도 `assets.images`(object-assets.ts 21–23 꼴). `refNow` 는 자기 맵 — `JpegEmbedder.for(bytes)`(static async, `@cantoo/pdf-lib` 루트 내보냄) → `embedIntoContext(context)` → `Promise<PDFRef>`.
- D14′ (b) 문서 전체 정리: 모든 쪽을 쓴 뒤 지우거나 간 원래 그림 객체마다 결과 문서 전체에서 남은 실제 그리기를 세고, 0 이면 남은 쪽들이 닿는 모든 `/XObject` 사전에서 그 객체를 가리키는 이름을 사본으로 뺀다(`build-resource-walk.ts` `ResourceWalk`·`build-name-use.ts` `NameUseRecorder` 재사용 — 읽고 쓴다). 그 뒤 쓸기. **시험 3 의 기대(공유 사전 `sharedDoc` 에서 1쪽 그림만 지우고 다른 쪽이 그 그림을 그리지 않으면 자료가 사라지고 `dataKept` 0)는 이 정리로 지킨다.** 자기 자원 없는 폼·Type3 의 `Do` 이름도 쓰는 이름으로.
- `discardRemoved(pdf, rebuilt): void`(build.ts:76-86)는 `Reach` 를 돌려주게 바꾼다(단언은 그대로). `dataKept`: 바탕 문서는 ref, 끼워 넣은 원본은 패치 때 기억한 `PDFStream` 객체가 `reach.objects` 에 있는지.
- `BuildDetail`(build-notices.ts:61)에 `images?: ImageEditCounts`, `EMPTY_DETAIL`(98–101)도.
- 엔진 꼴 검사: 저장·미리보기 앞에서 `state.imageEdits` 를 `isImageEdit`·`IMAGE_EDITS_LIMIT`·draw 오름차순으로. 선반 없는 다시 쓰기에는 `requireNoImageEdits`.
- 시험 고침·더함: 시험 4 는 정사각 아닌 새 그림(`jpegOf("#f00", 8, 4)`·`pngOf(…, 8, 4)` — 시그니처 `jpegOf(color, w=4, h=4)`), 90° CTM + 세로 그림 → 새 그림 윗변이 화면 위(D3′). 시험 8 의 암호 문서는 `encryptFixture` 가 아니라 시험 안에서 `PDFDocument.load(bytes)` → `encrypt(opts)` → `save({ rewrite: true })`(fixtures.ts:55 의 꼴을 읽고 본뜸). 더함: CropBox 원점이 0 아닌 쪽·뒤집힘·90°·사각 클립 저장 → 다시 읽은 꼭짓점 0.1pt(A②), 끼워 넣은 원본 쪽의 그림 편집 저장, `cm/Im0 Do` 붙여 쓴 내용 저장 후 다시 읽기.

**먼저 읽는다:** `src/engine/text-edit-write.ts` 전체, `src/engine/build.ts`(124–180행), `src/engine/page-preview.ts` 전체, `src/engine/page-content.ts`, `src/engine/page-append.ts`(`PageNames`), `src/engine/line-glyph-write.ts`(`attachSubsets`), `src/engine/draw-images.ts`, `src/engine/build-orphans.ts`, `src/engine/build-sweep.ts`(`sweepWithReach`), `src/engine/build-notices.ts`, `node_modules/@cantoo/pdf-lib/src/core/embedders/JpegEmbedder.ts`.

**Files:**
- Create: `src/engine/image-edit-write.ts`
- Modify: `src/engine/text-edit-write.ts`, `src/engine/build.ts`, `src/engine/page-preview.ts`, `src/engine/draw-images.ts`, `src/engine/build-notices.ts`, `src/engine/protocol.ts`(`BuildOutput` 보고에 그림 보고가 실리면)
- Test: `src/engine/image-edit-write.test.ts`, `src/engine/text-edit-write.test.ts`(더함), `src/engine/build.test.ts` 또는 새 `src/engine/build-images.test.ts`, `src/engine/page-preview.test.ts`(더함)

**Interfaces:**
- Consumes: 과제 3 의 `planImageEdits`·`ImagePlan`, `ImageShelf`.
- Produces:
  - `pageEditTargets(state: DocState): PageEditTarget[]` — 글 또는 그림 편집이 있는 원본 쪽(`LineTarget` 에 `images: readonly ImageEdit[]` 를 더한 꼴; 이름 `lineTargets` 는 남겨 기존 부르는 곳을 깨지 않거나 모두 옮긴다 — 부르는 곳 수를 보고).
  - `writePageEdits(ctx, leaf, target, lines, shelf: ImageShelf): Promise<PageWriteResult>` — `writeLineEdits` 를 넓힌 것(글 패치 + 그림 패치를 한 번에, 새 그림 달기·이름 빼기). `mismatch`/`refused` 갈래는 그대로.
  - `ImageShelf.refNow(asset: AssetId): Promise<PDFRef>`.
  - `ImageWriteReport { transformed: number; removed: number; replaced: number; dataKept: number }`, `NO_IMAGE_WRITES`.
  - `attachImages(ctx, leaf, replacements: { name: string; ref: PDFRef }[], dropNames: readonly string[]): PDFRef[]` (`image-edit-write.ts` — 옛 간접 자원 사전 후보를 돌려준다).

- [ ] **Step 1: 실패 시험**

`src/engine/build-images.test.ts`(세션에 문서를 열고 `build` 요청으로 저장한 뒤 pdf-lib 로 다시 연다):
1. 옮기기 저장 → 결과 쪽 내용을 `listImageDraws` 로 다시 읽은 CTM 이 기대(`effectiveMatrix`)와 1e-6 안. 원본의 다른 스트림 바이트는 그대로(내용이 여러 스트림인 쪽에서 닿지 않은 스트림의 풀린 바이트가 같다).
2. 지우기 저장(그림이 그 그리기뿐) → 결과 파일 어디에도 그 그림 스트림 바이트가 없다(`src/engine/test-support/leak-search.ts` 의 `appearsAnywhere` — 그림 바이트를 알아볼 수 있게 `sharedDoc` 의 무늬 그림을 쓴다). **양성 대조**: 이름 빼기(D14)를 끈 시험용 변이에서는 남는다 — 변이는 `attachImages` 의 `dropNames` 를 빈 배열로 넘겨 확인.
3. `sharedDoc` 에서 1쪽의 그림만 지우면 2·3쪽의 그림·자원 이름은 그대로이고(공유 사전을 고치지 않음), 지운 그림 자료는 다른 쪽이 그리지 않으면 사라지고 `dataKept` 0. 같은 그림을 2쪽도 그리면 남고 `dataKept` 1.
4. 갈기(JPEG `jpegOf`·PNG `pngOf` 각각) → 결과 그림의 `/Width`·`/Height` 가 새 그림이고 사각형이 원래 상자 안 비율 맞춤. JPEG 객체가 쓸기 뒤에도 있고(`refNow`), 저장이 한 번에 끝난다.
5. 같은 쪽 글 편집 + 그림 편집 → 둘 다 반영, 4단계 쓰기 전 확인을 지난다.
6. 그림 편집 없는 쪽의 저장 바이트가 이 과제 전과 같다(같은 상태로 두 번 — 이 과제의 코드 경로를 지나도 결과 바이트가 같은지, 시험은 그림 편집이 다른 쪽에 있는 문서에서 그 쪽의 내용 스트림 객체가 원본과 같은 바이트인지 본다).
7. 그림 편집만 있는 상태가 `identity` 복사로 나가지 않는다.
8. 암호 문서(`src/engine/test-support/fixtures.ts` `encryptFixture`)에서 그림 편집 저장 → 같은 암호로 다시 열리고 그림이 옮겨져 있다.
9. 미리보기: `preview` 요청의 copy 길·subset 길 둘 다 저장과 같은 그림 자리(쪽 내용 다시 읽기로).
10. 지문이 다른 편집을 실은 저장 → `EngineError("image-edit-refused")` 이고 `image.why === "print"`.

- [ ] **Step 2: 실패 확인.**

- [ ] **Step 3: 구현**
- `draw-images.ts` — `refNow`: JPEG 은 `JpegEmbedder.for(bytes)` → `embedIntoContext(pdf.context)`(ref 를 받는 꼴인지 **확인하고 쓴다**), 같은 자산은 같은 ref(기존 맵 공유), PNG 는 `ref` 와 같다.
- `image-edit-write.ts` — `attachImages`: `pageResources(ctx, leaf)` 사본 → `/XObject` 사본 → 새 이름 `set`, `dropNames` `delete` → `leaf.set(Resources)`. 새 이름이 이미 있으면(계획과 어긋남) `EngineError("image-edit-refused")`. 후보는 `resourceCandidates(ctx, [leaf])`.
- `text-edit-write.ts` — `pageEditTargets`, `writePageEdits`: 글 계획(`planTarget`)과 그림 계획(`planImageEdits` — 그림 목록은 같은 원본 모형 `view.model.content` 와 원본 자원에서 `listImageDraws`)을 만들고, 두 패치 목록이 겹치면 `refused(…, "verify")` 대신 `EngineError("image-edit-refused", …, { image: { draw, why: "line-overlap" } })`, 아니면 합쳐(원본 기준이므로 이어 붙여 정렬) `writePageContent` 한 번. 새 그림은 내용보다 먼저 자원에 단다(글자 조각 `attachAdded` 와 같은 차례). 보고를 모은다.
- `build.ts` — `writeAllLineEdits` 자리를 그림 편집도 쓰는 걸음으로(이름을 바꾸면 머리 주석 124–130행도 고친다). `discardRemoved` 뒤 지우거나 간 그림 객체 ref 가 `reach.refs` 에 있는지 세어 `dataKept`(쓸기의 `Reach` 를 돌려받는 길 — `discardRemoved` 시그니처 **확인하고 쓴다**). `RewriteReport` 에 `images: ImageWriteReport`.
- `page-preview.ts` — `previewByCopy` 의 글 편집 자리를 `writePageEdits` 로(그림만 있는 쪽도 대상).
- `build-notices.ts` — 그림 보고를 `BuildDetail` 에 싣는다(`BuildDetail.images` — 꼴 **확인하고 쓴다**).

- [ ] **Step 4: 통과 확인** — `npm test`·`typecheck`.

- [ ] **Step 5: 커밋** — `기능: 기존 그림 편집을 저장·미리보기에 쓰기(이름 정리로 그림 자료까지 지움) — 5단계 A 과제 4`.

---

### Task 5: 앱 — 그림 목록 캐시·판정 → 이력·내려받기 요약

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 계획 「개정 1」 절의 D10′·D12′·D18′·D22′ 전문을 함께 읽는다):**
- 갈기 차례: 변환 → 판정(크기만) → 받으면 **같은 동기 차례에** 자산 창고 put + `image-commit`(asset-release.ts:7 불변식). 판정 동안 바이트는 흐름이 쥔다. 시험 더함: 판정 중 다른 commit 이 와도 자산이 남는다.
- `replace` 의 단계 콜백은 두 단계: `onStep: (done: 0 | 1 | 2) => void`(끝난 단계 수 — 0 시작, 변환 끝 1, 확인 끝 2 = 곧 닫힘).
- 판정 요청은 같은 원본의 다른 쪽 그림 편집(`others`)과 order 의 쪽 번호(`order`)를 싣는다(과제 3 개정).
- 글 판정 흐름(`line-flow.ts` 등 `line-judge`·`line-info`·`line-replace` 를 부르는 곳)이 그 쪽의 그림 편집을 `images` 로 싣는다(D12′).
- 문구 더함: `IMAGE_BLOCK_TEXT` 에 `"partial-clip": "잘린 그림은 옮길 수 없습니다"`, `"in-text": "글 안에 든 그림은 옮길 수 없습니다"`, `"complex-clip"` 은 "모양이 있는 클립에 걸린 그림은 옮길 수 없습니다". 줄 거절 문구 `"image-overlap": "고친 그림과 겹쳐 이 줄을 고칠 수 없습니다"`(4단계 줄 거절 문구 파일에).
- 선택 도구일 때 지금 쪽의 그림 목록을 미리 읽는다(D18′) — 배선은 과제 6 에서 부르되 캐시 함수 `prefetch(page)` 는 여기서.

**먼저 읽는다:** `src/app/line-reduce.ts`, `src/app/app-reduce.ts`(9·160행), `src/app/app-store.ts`(202·268·310·374행 부근), `src/app/line-info-store.ts`, `src/app/line-flow.ts`(판정 → 커밋 흐름), `src/app/asset-store.ts`, `src/app/download-text.ts`, `src/app/asset-release.ts`(`onDocumentChange`), `src/app/wire-app.ts`(배선), `src/app/image-client.ts`(`ImageConverter`·`ImageOpenError`).

**Files:**
- Create: `src/app/image-reduce.ts`, `src/app/image-draw-store.ts`, `src/app/image-edit-flow.ts`, `src/app/image-edit-text.ts`
- Modify: `src/app/app-store.ts`, `src/app/app-reduce.ts`, `src/app/download-text.ts`, `src/app/wire-app.ts`, `src/ui/object-host.ts`(`ObjectHost.images` 옆에 `drawn?: ImageDrawWiring`)
- Test: `src/app/image-reduce.test.ts`, `src/app/image-draw-store.test.ts`, `src/app/image-edit-flow.test.ts`, `src/app/download-text.test.ts`(더함)

**Interfaces:**
- Consumes: 과제 1~4.
- Produces:
  - 액션 `ImageAction = { type: "image-commit"; page; edit: ImageEdit; expected: DocState } | { type: "image-revert"; page; draw: number; expected: DocState } | { type: "image-select"; sel: { page: PageId; draw: number } | null } | { type: "image-status"; status: ImageNotice | null }`, `isImageAction`, `reduceImage`.
  - `AppState.imageSel`(D16), `AppState.imageStatus: ImageNotice | null`.
  - `ImageDrawStore { get(page): ImageDrawEntry; load(page): Promise<ImageDrawList>; subscribe(fn): () => void }`, `ImageDrawEntry = { state: "idle" } | { state: "loading" } | { state: "ready"; list: ImageDrawList } | { state: "error"; retry: () => void }`.
  - `ImageEditFlow { change(page, draw, delta: Matrix): Promise<ImageFlowResult>; remove(page, draw): Promise<ImageFlowResult>; revert(page, draw): void; replace(page, draw, file: File, onStep: (step: 1 | 2 | 3) => void, signal: AbortSignal): Promise<ImageFlowResult> }`, `ImageFlowResult = { ok: true; notice?: string } | { ok: false; text: string }`.
  - `imageRefusalText(why: ImageRefusal): string`, `IMAGE_TEXT`(알림 문구), `imageSummaryLine(report: ImageWriteReport): string | null`.

- [ ] **Step 1: 실패 시험**
1. 리듀서: `expected !== present` 거나 `commitBlocked` 면 버림, 커밋은 `withCommit` 꼴(`find` 다시 찾기 등 — `line-reduce.ts` 그대로), `image-select` 는 `objectSel` 을 비우고 그 반대로 개체 고름은 `imageSel` 을 비운다(개체 고름 리듀서 쪽도 고친다), 문서가 바뀌면 `imageSel` 비움.
2. 목록 캐시: 같은 쪽 동시 `load` 두 번 → 엔진 요청 한 번. 문서가 바뀌면 비움(`onDocumentChange`). 오류면 `error` 와 `retry`. 캐시 열쇠는 (원본, 쪽 번호) — 원본 쪽만, 빈 쪽·끼워 넣은 문서의 쪽도 원본 쪽이면 목록을 받는다.
3. 흐름: `change` 가 지금 편집에 delta 를 곱해(`mulM(old.delta ?? I, Dnew)`) 정규형으로 판정 → 받으면 `image-commit`, 거절이면 문구. `remove` 판정의 `sharedElsewhere` 면 결과 `notice` 가 스펙 4.4 문구. `replace` 의 단계 콜백 1→2→3 차례, 취소면 이력 그대로, 변환 실패는 `ImageOpenError` 문구.
4. 내려받기 요약에 그림 줄(D15).

- [ ] **Step 2: 실패 확인 → Step 3 구현 → Step 4 통과** — `npm test`·`typecheck`.

문구(`image-edit-text.ts`):

```ts
export const IMAGE_REFUSAL_TEXT = {
  print: "문서가 바뀌어 이 그림을 다시 찾지 못했습니다 — 그림을 다시 골라 주세요",
  transform: "이 그림은 그렇게 바꿀 수 없습니다",
  "outside-clip": "클립 밖으로는 옮길 수 없습니다",
  replace: "이 그림은 갈아 끼울 수 없습니다(칠 모양으로 쓰는 그림)",
  "line-overlap": "고친 줄과 겹쳐 이 그림을 고칠 수 없습니다",
  "too-many": "이 쪽에는 그림이 너무 많아 고를 수 없습니다",
} as const satisfies Record<ImageRefusal, string>;
export const IMAGE_BLOCK_TEXT = {
  degenerate: "넓이가 없는 그림이라 바꿀 수 없습니다",
  "complex-clip": "잘린 그림은 옮길 수 없습니다",
  "soft-mask": "투명 마스크가 걸린 그림은 옮길 수 없습니다",
  skew: "기울어진 그림은 옮기기만 할 수 있습니다",
  "image-mask": "칠 모양으로 쓰는 그림은 갈아 끼울 수 없습니다",
} as const satisfies Record<ImageBlockReason, string>;
export const SHARED_KEPT_TEXT = "같은 그림이 다른 곳에도 그려져 있어 그림 자료는 파일에 남습니다 — 내용을 없애려면 가리기를 쓰세요";
```

- [ ] **Step 5: 커밋** — `기능: 기존 그림 목록 캐시·판정 뒤 이력·내려받기 요약 — 5단계 A 과제 5`.

---

### Task 6: 화면 — 고르기·손잡이·끌기·키보드·표시

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 계획 「개정 1」 절의 D18′ 와 GC 6 더함을 함께 읽는다):**
- `handlePoint` 는 `src/core/object-drag.ts:33`. `resizeFrame`(332)·`rotateFrame`(361)·`nudgeVector`(423)는 object-geometry.ts. CSS 는 `src/ui/ObjectLayer.css`.
- 화면 꼭짓점·Frame 은 `placeInPage(effectiveMatrix(ctm, edit, rotation), box)` 로. 시험 3 은 `frameOfMatrix(placeInPage(mulM(M, pageToUser(dp, box)), box))` 와 견주고 상자 원점이 0 아닌 쪽에서.
- 손잡이 Frame 은 |각| 이 가장 작은 표현을 고른다(가로 뒤집힘의 180°, 90° 그림의 90°/270° 는 w·h 를 바꾸거나 각을 접어 돌리기 손잡이가 위에 오게 — Dp 식은 어느 표현이든 맞다). 시험 하나 더함.
- D18′: 판정 동안 윤곽 가운데 200ms 지연 스피너(`useDelayGate`), 판정 중 다른 끌기·키는 받지 않음. 누른 뒤 목록 읽기 실패 → 누른 자리에 "그림 목록을 읽지 못했습니다" + [다시 시도]. 선택 도구일 때 지금 쪽 목록 `prefetch`.
- Step 6 의 실제 Chrome 확인은 `samples/public/kdi-leaflet-kr-2026.pdf` 를 브라우저로만 연다(GC 6 더함 — 실행하지 않음, 결과 커밋 안 함). Step 6 첫 문장의 fixture 이야기는 무시.

**먼저 읽는다:** `src/ui/ObjectLayer.tsx`, `src/ui/ObjectHandles.tsx`, `src/ui/useObjectPointer.ts`, `src/ui/object-gesture.ts`, `src/ui/useTextDoubleClick.ts`, `src/ui/useLineDoubleClick.ts`, `src/ui/ObjectElements.tsx`, `src/ui/object-focus-rules.ts`, `src/core/object-geometry.ts`(`resizeFrame`·`rotateFrame`·`nudgeVector`·`handlePoint`), `src/core/object-layer-geometry.ts`, `src/ui/LineHitWait.tsx`, `src/ui/LineMarkTip.tsx`·`src/ui/line-marks-pref.ts`, `src/core/object-keys.ts`·`src/ui/useObjectKeys.ts`.

**Files:**
- Create: `src/core/image-drag.ts`, `src/ui/ImageDrawLayer.tsx`, `src/ui/ImageDrawElements.tsx`, `src/ui/useImageDrawPointer.ts`
- Modify: `src/ui/object-gesture.ts`, `src/ui/useTextDoubleClick.ts`, `src/ui/ObjectLayer.tsx`, `src/ui/useObjectKeys.ts`(고른 그림의 화살표·Delete·Esc), CSS(기존 개체 층 스타일 파일 — **확인하고 쓴다**)
- Test: `src/core/image-drag.test.ts`, `src/ui/object-gesture.test.ts`(더함), `src/ui/ImageDrawElements.test.ts`(있는 UI 시험 관례대로 — 순수 함수로 뺀 부분만이라도)

**Interfaces:**
- Consumes: 과제 1(`effectiveMatrix`·`placeInPage`·`frameOfMatrix`·`deltaBetween`·`pageToUser`·`quadOf`·`quadArea`), 과제 5(`ImageDrawStore`·`ImageEditFlow`·`imageSel`).
- Produces:
  - `imageAt(draws: readonly ImageDrawInfo[], edits: readonly ImageEdit[], box: Box, p: Point): number | null` — 쪽 공간 점 → 그리기 순번(D17 의 90%·지움 제외·나중 것 우선).
  - `ImageDragKind = { kind: "move" } | { kind: "resize"; handle: Handle } | { kind: "rotate" }`, `imageDragPreview(info, edit, box, drag, start, now, shift): { frame: Frame; delta: Matrix; blocked: ImageRefusal | null }` — `delta` 는 **이번 끌기의 사용자 공간 변환**(흐름이 기존 delta 에 곱한다).
  - `ImageDrawLayer` props `{ page; geometry; matrix; draws: ImageDrawList | null; edits: readonly ImageEdit[]; selected: number | null; preview: Frame | null; marksOn: boolean }`.

- [ ] **Step 1: 실패 시험 — 순수 계산** (`image-drag.test.ts`):
1. `imageAt`: 두 그림이 겹친 점 → 나중 순번. 쪽 상자 넓이의 90% 를 덮는 그림 → null(그 밑의 작은 그림이 있으면 그것). 지운 그림 → 건너뜀. 옮긴 그림은 **결과** 사각형으로 맞춘다.
2. 이동 끌기(10,0) → `delta` 가 사용자 공간 평행 이동 (10,0)(상자 원점이 0 아닌 쪽에서도).
3. 크기 끌기(se 손잡이) → `frame` 이 `resizeFrame` 결과와 같고, `mulM(M, pageToUser(dp))` 의 Frame 이 그 frame.
4. inside-clip 그림을 클립 밖으로 끌면 `blocked: "outside-clip"`, 안이면 null. move-only 그림의 크기 끌기 → `blocked: "transform"`. 뒤집힌 그림의 크기 끌기 뒤에도 뒤집힘이 남는다(`classifyMatrix` 가 flip).

- [ ] **Step 2: 실패 확인 → Step 3 구현(`image-drag.ts`) → Step 4 통과.**

- [ ] **Step 5: 화면 배선**
- `object-gesture.ts` `press` 차례에 D17 의 두 자리(고른 그림의 손잡이, 그림 맞추기)를 끼운다. 목록이 아직 없으면(`ImageDrawStore.get(page).state !== "ready"`) 누른 자리를 기억하고 스피너(LineHitWait 꼴)를 띄운 뒤 `load` 가 끝나면 그 자리로 다시 맞춘다(그사이 다른 누름이 오면 버린다). 그림을 고르면 `image-select`.
- `useImageDrawPointer.ts` — 그림 끌기(문턱 3px, rAF, Esc·pointercancel 취소 — `useObjectPointer` 의 규칙을 그대로), 놓으면 `blocked` 면 문구만, 아니면 `flow.change(page, draw, delta)`; 그동안 손잡이 자리에 윤곽 유지(D18).
- `useTextDoubleClick.ts` — 두 번째 누름에서 첫 누름이 그림을 골랐으면 `image-select` 를 그 전 값으로 되돌린 뒤 `onMiss`(줄 편집). `objectCovers` 는 그림을 보지 않는다.
- `ImageDrawLayer.tsx` — 고른 그림의 결과 사각형 윤곽 + 손잡이(능력 none 이면 손잡이 없이 윤곽만, move-only 면 회전·크기 손잡이 숨김), inside-clip 이면 클립 상자를 옅게, 고친 그림 모서리 표시(D19), 끌기 미리보기 윤곽(점선).
- `ImageDrawElements.tsx` — D20. 포커스 = 고름(`selectsOnFocus` 규칙 그대로).
- `useObjectKeys.ts` — 고른 그림: 화살표(`nudgeVector` → 쪽 공간 평행 이동 → `flow.change`), Delete(`flow.remove`), Esc(고름 풀기). 끌기처럼 판정을 거친다.
- `ObjectLayer.tsx` — 층 차례: `ObjectSketch` → … → `ObjectElements` → **`ImageDrawElements`** → `ObjectHandles` → **`ImageDrawLayer`** → …(개체 손잡이가 위).

- [ ] **Step 6: 실제 Chrome 확인(Playwright, 임시 프로필, 자기 새 탭)** — `npm run dev -- --port 5183 --strictPort`, `src/engine/test-support` 가 아닌 **`spike/fixtures/pdf` 의 평문 fixture 가운데 그림이 없는 것**은 쓸 수 없으니 시험 안 문서 생성 함수로 그림 둘 있는 PDF 를 만들어 열거나(개발 도우미가 있으면 그것), 표본 `samples/public/kdi-leaflet-kr-2026.pdf`(그림 6, 클립 상자 5)를 연다. 확인: 한 번 누름 고르기, 끌기·크기·돌리기 뒤 미리보기가 그 자리에 그림을 그림, 클립 그림은 상자 밖에서 거절 문구, 글 위 두 번 누름은 줄 편집, Tab 으로 그림 요소, 화살표·Delete. 스크린샷은 `verification-out/stage5a/` 에(커밋하지 않음). 서버 끄기, 탭 `about:blank`.

- [ ] **Step 7: 통과 확인·커밋** — `npm test`·`typecheck`. `기능: 기존 그림 고르기·옮기기·크기·돌리기 화면(키보드·표시 포함) — 5단계 A 과제 6`.

---

### Task 7: 화면 — [지우기]·[갈아 끼우기]·「이 쪽의 그림」

**개정 1 반영(이 목록이 아래 본문보다 앞선다):**
- 도구 모음은 `src/ui/InsertToolbar.tsx`(도구 목록 `TOOLS` 는 tool-meta.ts).
- `src/ui/Skeleton.tsx` 는 `PageSkeleton({ aspectRatio, className?, as? })` 하나뿐 — 목록 행 스켈레톤은 새로 만든다(`ImageDrawList.tsx` 안 또는 공용이면 따로, `aria-hidden`, reduced-motion 에서 shimmer 끔).
- 갈기 진행률(D22′): 두 단계 **그림 변환 → 확인**, `value` = 끝난 단계 수(0/2 → 1/2 → 끝나면 곧 닫힘), `max = 2`, `detail` = 지금 단계 이름. 시험: 값이 단조 증가하고 max 에 머무르지 않는다(끝나면 바가 사라진다).

**먼저 읽는다:** `src/ui/useImageTool.ts`(`useImagePicker`·`IMAGE_ACCEPT`), `src/ui/InsertRow.tsx`(진행률 바 쓰는 꼴), `src/ui/ProgressBar.tsx`, `src/ui/Skeleton.tsx`, `src/ui/tool-meta.ts`·도구 모음 컴포넌트(**확인하고 쓴다**), `src/ui/toolbar-button.ts`, 과제 5·6 의 파일.

**Files:**
- Create: `src/ui/ImageDrawBar.tsx`, `src/ui/ImageDrawList.tsx`, `src/ui/image-draw-list-rows.ts`(행 만들기 순수 함수)
- Modify: 도구 모음 컴포넌트, `src/ui/ObjectLayer.tsx`(막대 자리), CSS
- Test: `src/ui/image-draw-list-rows.test.ts`, 막대 상태 순수 함수 시험

**Interfaces:**
- Produces: `imageListRows(list: ImageDrawEntry, edits: readonly ImageEdit[]): ImageListRow[] | "loading" | "error" | "empty"`, `ImageListRow { draw; label: string; status: "그대로" | "옮김" | "지움" | "갈아 끼움"; selectable: boolean }`.

- [ ] **Step 1: 실패 시험** — 행 만들기: 로딩·오류·빈(그림 0 또는 block)·정상 네 상태, 지운 행의 상태 "지움", 라벨 "그림 1 · 640×480 px". 막대: 능력에 따라 단추 막힘과 까닭 문구(`IMAGE_BLOCK_TEXT`), 갈기 진행 단계 n/3 의 값이 단조 증가.

- [ ] **Step 2: 실패 확인 → Step 3 구현**
- `ImageDrawBar.tsx` — 고른 그림 위(쪽 밖으로 나가면 아래) 작은 막대: [지우기] [갈아 끼우기] + 막힌 단추는 `aria-disabled` 와 옆 문구. 누르면 단추 즉시 비활성·단추 안 지연 스피너(판정). 지운 뒤 `notice` 가 있으면 알림(`announce` + 막대 아래 문구). 갈기: 파일 창(누름 처리기 안에서 — `useImagePicker` 꼴) → 진행률 바 `label="그림 갈아 끼우는 중"`, `value` = 단계, `max=3`, `detail` = 단계 이름, [취소]. 실패 문구 + [다시 시도].
- `ImageDrawList.tsx` — D21. 스켈레톤 행(그림 수를 모르면 3, `aria-hidden`), 목록 `aria-busy`, 빈 결과 문구, 오류 + [다시 시도]. 행 누름 = 고르고 그 그림으로 스크롤.
- 도구 모음에 [이 쪽의 그림](선택 도구일 때, `toolbarButtonProps`).

- [ ] **Step 4: 실제 Chrome 확인** — 지우기·되돌리기(⌘Z)·갈아 끼우기(JPEG·PNG·HEIC 는 3단계 변환이 받는 것) 진행률과 취소, 「이 쪽의 그림」 스켈레톤(네트워크가 아니라 엔진이라 짧다 — 엔진 응답을 늦추는 개발 도우미가 없으면 시험의 순수 함수로 대신하고 보고에 적는다), 내려받기 요약 문구. 서버 끄기, 탭 `about:blank`.

- [ ] **Step 5: 통과 확인·커밋** — `기능: 기존 그림 지우기·갈아 끼우기 막대와 「이 쪽의 그림」 목록 — 5단계 A 과제 7`.

---

### Task 8: 4단계 넘김 ① 글꼴 상한 미리 셈

**개정 1 반영:** 문구 파일은 `src/app/line-font-text.ts`(있음).

**먼저 읽는다:** `src/core/glyph-font-limits.ts`(38–41행), `src/engine/font-registry.ts`(30·78–86·116·143행), `src/core/asset-usage.ts`(`glyphFontsInHistory`), `src/app/line-font-flow.ts`, `src/app/line-font-user.ts`, `src/app/line-font-owned.ts`, `src/app/glyph-font-parts.ts`, `src/app/glyph-font-store.ts`, `docs/stage4-notes.md` 257–259행.

**Files:**
- Create: `src/core/font-registry-fit.ts`
- Modify: `src/app/line-font-flow.ts`(그리고 `chosen` 을 내는 곳), `src/engine/font-registry.ts`(모음 얼굴 바이트 한 번 셈), `src/app/line-font-text.ts`(문구 — 있는 곳 **확인하고 쓴다**)
- Test: `src/core/font-registry-fit.test.ts`, `src/app/line-font-flow.test.ts`(더함), `src/engine/font-registry.test.ts`(더함)

**Interfaces:**
- Produces: `fitsRegistry(held: ReadonlyMap<GlyphFontKey, FontSize>, next: GlyphFontKey, nextSize: FontSize): boolean`, `FontSize { bytes: number; file: string }`(file = 바이트를 나눠 쓰는 단위 — 사용자 글꼴은 파일 해시, 보유 글꼴은 `FontKey`).

- [ ] **Step 1: 실패 시험** — ① 16개 다 찬 상태에서 이미 있는 열쇠는 받음, 새 열쇠는 거절 ② 바이트 합이 256MB 를 넘는 새 열쇠 거절 ③ 같은 `.ttc` 의 얼굴 둘은 바이트를 한 번만 ④ 흐름: 넘으면 `{ step: "failed", text: D24 문구 }` 이고 `chosen` 을 내지 않음 ⑤ 엔진 등록소가 같은 파일 얼굴 둘을 한 번만 센다.
- [ ] **Step 2~4: 실패 확인 → 구현 → 통과.** 흐름 `deps` 에 이력 읽기(`history(): History<DocState> | undefined`)를 더한다(코드 사실 7.1 — 지금은 `present` 만 있다).
- [ ] **Step 5: 커밋** — `고침: 글꼴을 고르기 전에 등록소 상한을 미리 셈하기(4단계 넘김 ①) — 5단계 A 과제 8`.

### Task 9: 4단계 넘김 ② 문서가 바뀌면 [모두 바꾸기] 요약 닫기

**개정 1 반영(이 목록이 아래 본문보다 앞선다):**
- `replace-jobs.ts` 는 `src/ui/replace-jobs.ts`(26–32행 `ReplaceWiring.store: Pick<AppStore, "getState">`), 배선은 `src/ui/useReplace.ts` 의 `useReplaceWiring`(`DocumentWorkspace.tsx:132` 가 부름). `src/app/wire-app.ts` 는 관계없다 — 아래 Files 의 `src/app/replace-jobs.ts`·`wire-app.ts` 는 이것으로 읽는다.
- 구독 판정을 순수 함수 `shouldCloseSummary(present, plan)` 로 빼서 시험한다.

**먼저 읽는다:** `src/ui/replace-state.ts`, `src/ui/useReplace.ts`, `src/ui/ReplaceSummary.tsx`, `src/app/replace-flow.ts`(`ReplacePlan`), `src/app/replace-jobs.ts`(29행 `ReplaceWiring.store`), `docs/stage4-notes.md` 270–271행.

**Files:** Modify `src/ui/replace-state.ts`, `src/ui/useReplace.ts`, `src/app/replace-jobs.ts`, `src/app/wire-app.ts`(배선이 `store` 를 넘기는 곳). Test `src/ui/replace-state.test.ts`, `src/ui/useReplace` 순수 부분.

- [ ] **Step 1: 실패 시험** — `reduceReplace(summary 상태, { type: "document-changed" })` → `idle` 이고 알림 "문서가 바뀌어 요약을 닫았습니다"(`announceOf`). `summarizing` 중에 오면 진행 중인 일을 취소(`token` 증가)하고 닫음. 다른 상태에서는 그대로.
- [ ] **Step 2~4: 실패 확인 → 구현 → 통과.** `ReplaceWiring.store` 를 `Pick<AppStore, "getState" | "subscribe">` 로 넓히고, `useReplace` 가 요약이 열려 있는 동안 구독해 `present !== plan.expected` 면 사건을 보낸다(구독은 요약이 닫히면 끊는다).
- [ ] **Step 5: 커밋** — `고침: 문서가 바뀌면 [모두 바꾸기] 요약 닫기(4단계 넘김 ②) — 5단계 A 과제 9`.

### Task 10: 4단계 넘김 ③ 판정 워커 줄 세우기의 두 틈

**먼저 읽는다:** `src/app/judge-client.ts`(26–140행), `src/app/judge-client.test.ts`, `docs/stage4-notes.md` 278–281행.

**Files:** Modify `src/app/judge-client.ts`. Test `src/app/judge-client.test.ts`.

- [ ] **Step 1: 실패 시험** — ⓐ `spawn` 이 첫 번째에 던지는 가짜로 두 소유자가 일을 넣으면, 첫 일은 오류(`CRASHED` 또는 새 문구 "판정을 시작하지 못했습니다")로 끝나고 둘째 일이 새 `spawn` 으로 돈다. ⓑ 끊은 옛 워커의 늦은 `onerror` 가 새 워커의 일을 끊지 않는다(가짜 워커 둘 — 첫 워커를 `stop` 한 뒤 그 `onerror` 를 부른다).
- [ ] **Step 2~4: 실패 확인 → 구현 → 통과.** `run` 에서 `ensure` 를 try/catch — 던지면 `st.worker = null` 로 두고 `finish(st)` 꼴로 그 일을 오류로 끝낸 뒤 다음 일. `onerror`·`onmessageerror` 는 `if (st.worker !== w) return;`.
- [ ] **Step 5: 커밋** — `고침: 판정 워커 띄우기 예외와 옛 워커의 늦은 오류 닫기(4단계 넘김 ③) — 5단계 A 과제 10`.

### Task 11: 4단계 넘김 ④ 큰 문서의 둘째 걸음

**개정 1 반영:** `runLineReplace` 는 `src/engine/line-replace.ts`. 과제 5 가 `line-replace` 요청에 `images?` 를 더했으니 함께 지킨다.

**먼저 읽는다:** `src/app/replace-flow.ts`(165–212행), `src/app/replace-font-pass.ts`, `src/app/replace-progress.ts`, 엔진의 `line-replace` 처리(`src/engine/line-requests.ts` 또는 `line-replace*.ts` — **확인하고 쓴다**), `scripts/verify/perf-c.mjs`(`measureGlyphReplace`·`C_TARGETS`), `scripts/perf-stage4.mjs`(15–16행), `docs/verification/stage4c.md` 5절, `docs/stage4-notes.md` 254–256행.

**Files:** 재는 단계의 결과로 정한다(기본 후보 D27: `src/engine/protocol.ts` `LineReplaceRequestBody` 에 `only?: readonly number[]`, 엔진 `line-replace` 가 그 곳만 계획, `replace-font-pass.ts` 가 `only` 를 싣는다). Test: 해당 시험 + `scripts/verify/perf-c.test.mjs`(있으면).

- [ ] **Step 1: 재기** — `caffeinate -i node scripts/perf-stage4.mjs --glyph-replace-only` 를 **혼자** 돌려 지금 값을 다시 적는다(4단계 C 기록과 같은지). 그리고 둘째 걸음 시간을 (a) 쪽 다시 묻기의 엔진 계획 (b) 판정 (c) 글꼴 계획으로 나눠 재는 임시 계측(커밋하지 않는 스크래치 스크립트 — 결과만 원장에)으로 어디가 무거운지 확인한다.
- [ ] **Step 2: 실패 시험** — 고른 길의 동작 시험(기본 후보면: `only` 를 준 `line-replace` 가 그 곳만 결과에 싣고 나머지 곳의 판정은 첫 걸음 결과를 쓰며, 합친 요약이 `only` 없이 다시 물은 것과 같다 — 같은 문서·같은 정책으로 두 길을 견주는 시험).
- [ ] **Step 3~4: 구현 → 통과.**
- [ ] **Step 5: 다시 재기** — 같은 명령을 혼자 다시 돌려 표본 넷(kostat·samsung-sr·samsungsdi·rfc9110)과 100곳 기준 문서의 첫·둘째 걸음 시간을 전후로 원장에 적는다(과제 13 의 검증 문서로 옮긴다). 줄지 않으면 그대로 적고 조정자에게 알린다.
- [ ] **Step 6: 커밋** — `성능: [모두 바꾸기] 둘째 걸음이 글꼴로 풀리는 곳만 다시 묻기(4단계 넘김 ④) — 5단계 A 과제 11`.

---

### Task 12: 검증 스크립트 `verify:images`

**개정 1 반영(이 목록이 아래 본문보다 앞선다):**
- ① 글자 원점: `scripts/verify/perf-format-steps.mjs:13` 처럼 `src/engine/line-glyphs.ts` 의 `readGlyphs` 를 직접 import.
- 고르기: 「inside-clip 하나」는 클립이 그림을 다 감싸는 그리기(능력 `inside-clip`)에서만. 「지우기 하나(그 그리기뿐)」의 기대는 D14′ 의 문서 전체 정리로 공유 사전 문서에서도 해시 없음.
- ② 결과 다시 읽기는 Node 에서 엔진 `listImageDraws` 를 import(`object-session.mjs` 관례), 갈기 비율은 D3′(바로 섬).

**먼저 읽는다:** `scripts/verify-objects.mjs`, `scripts/verify-line-edits.mjs`(`verifyOne` 39–53행), `scripts/verify/common.mjs`, `scripts/verify/proc.mjs`, `scripts/verify/object-session.mjs`, `scripts/verify/object-pdf.mjs`, `scripts/verify/object-checks.mjs`(`diffOutside`·`boxToPixels`·`findLeftovers`·`sha256`), `scripts/verify/object-criteria.mjs`, `scripts/verify/poppler.mjs`, `scripts/verify/object-images.mjs`.

**Files:**
- Create: `scripts/verify-images.mjs`(부모 — 문서마다 자식), `scripts/verify/image-child.mjs`(자식 — 한 문서), `scripts/verify/image-criteria.mjs`(기준 함수), `scripts/verify/image-pick.mjs`(편집할 그림 고르기 — 결정적), `scripts/verify/image-criteria.test.mjs`
- Modify: `package.json` 의 `scripts` 에 `"verify:images": "node scripts/verify-images.mjs"` 한 줄

**기준(스펙 9.1 A)** — 문서마다(그림이 있는 쪽에서 `image-pick` 이 고른 그리기마다; 고르기 = 쪽 차례로 능력별 첫 그리기, 문서당 최대 6 — free 하나·inside-clip 하나·지우기 하나(그림이 그 그리기뿐인 것 우선)·지우기 하나(다른 곳에서도 그리는 것)·갈기 하나·move-only 하나, 없는 갈래는 건너뜀, 씨앗 고정):
- ① **(옛 상자 ∪ 새 상자 + 2pt) 밖 화소 불변**: 같은 편집 전 저장(그림 편집 없는 다시 쓰기 `forceRewrite`)과 그림 편집 저장을 PDF.js·poppler 로 그려 `diffOutside`(문턱 없음). 다른 글자 원점 0pt 는 4단계 `readGlyphs` 로 그 쪽 글자 원점을 견준다(**확인하고 쓴다** — 검증 쪽에서 엔진 글자 읽기를 부르는 기존 도우미 `scripts/verify/line-*.mjs`).
- ② **꼭짓점 0.1pt**: 결과 파일의 그 쪽을 엔진 `listImageDraws` 로 다시 읽어 결과 사각형 꼭짓점이 `effectiveMatrix` 기대와 0.1pt 안(옮김 (17.3, −9.1), 크기 1.37배 se, 돌림 30°(free 만)·90°).
- ③ **지운 그림의 원래 스트림 해시가 결과에 없음**(그 그리기뿐일 때) / 있음 + `dataKept ≥ 1`(다른 곳에서도 그릴 때). 양성 대조: 같은 그림을 편집 없이 저장하면 해시가 **있음**을 먼저 확인(대조가 실패하면 그 행은 INVALID).
- ④ **갈기 비율 맞춤**: 새 그림(검증용 JPEG — `object-images.mjs` 의 `photoJpeg`) 사각형이 원래 상자 안, 가로세로 비율 오차 0.5% 안, 가운데 정렬.
- ⑤ **화면 = 저장**: `preview` 결과 쪽과 `build` 결과 쪽 화소가 같다(PDF.js).
- ⑥ **다른 쪽 불변**: 편집하지 않은 쪽의 풀린 내용 바이트가 편집 전 저장과 같다.
- ⑦ **암호 문서**: 암호 fixture 에 그림이 없으므로(표본 조사) 시험 안의 암호 문서(엔진 시험 8번)로 대신하고 기록만 한다.
- 성능 기록(스펙 9.2): 쪽마다 `image-draws` 시간(중앙값·최대), 그림 편집 미리보기 시간(중앙값·최대) — 판정 없이 기록.
- 각 행 PASS / FAIL / SKIP(까닭) / INVALID(대조 실패), 자식은 `CHILD_LIMITS`, 보고 `verification-out/stage5a/images-<날짜>.json`·`.md`, 인자 `--fixtures-only`·`--only=`.

- [ ] **Step 1: 실패 시험** — `image-criteria.test.mjs`: 기준 함수에 만든 값(화소 배열·꼭짓점)을 넣어 PASS/FAIL 경계(0.1pt, 0.5%, 차이 1화소)를 확인. `image-pick` 이 같은 목록에 늘 같은 고름.
- [ ] **Step 2~4: 실패 확인 → 구현 → 통과.**
- [ ] **Step 5: 작은 실행** — `node scripts/verify-images.mjs --only=kdi-leaflet-kr-2026.pdf,arxiv-1706.03762.pdf` 가 끝까지 돈다(혼자). 결과를 원장에.
- [ ] **Step 6: 커밋** — `검증: 기존 그림 기준 verify:images — 5단계 A 과제 12`.

---

### Task 13: 전체 검증·사람 확인 목록·문서

**개정 1 반영:** 스펙 11장 개정 기록에 적을 것 — D3′(갈기는 보이는 상자 안에서 바로 섬), D9′(실제 그리기 수는 목록이 아니라 판정·정리 때 셈), D6′ 의 새 까닭 둘, D12′(글 판정도 그림 겹침을 봄), D22′(갈기 진행 두 단계).

**먼저 읽는다:** `docs/verification/stage4c.md`(구조), `README.md`(기능 목록 절), `docs/stage4-notes.md` 끝 절, 스펙 11장.

**Files:**
- Create: `docs/verification/stage5a.md`, `docs/stage5-notes.md`
- Modify: `README.md`, `docs/superpowers/specs/2026-12-27-stage5-advanced-edit-design.md`(11장 개정 기록에 A 를 마친 날과 바뀐 것만 — 계획의 D 가운데 스펙과 다르게 간 것이 있으면)

- [ ] **Step 1: 검증 실행(하나씩, `caffeinate -i`, 혼자)** — `npm test`, `npm run typecheck`, `npm run build`(첫 화면 JS 바이트를 4단계 C 의 1,238,309B 와 견주어 적는다), `npm run verify:images`, `npm run verify`, `npm run verify:objects`, `npm run verify:lines`, `npm run perf:stage4`. 각각 시간·최대 RSS·결과를 적는다. SKIP 이 나오면 그 문서만 `--only` 로 혼자 다시 돌려 까닭을 가린다(부하·잠듦 — `pmset -g log` 로 확인).
- [ ] **Step 2: `docs/verification/stage5a.md`** — 4단계 C 문서의 절 구조를 따른다: 1 무엇을 검증했나(명령·결과·시간·RSS 표, 지나온 실행) / 2 기준 A①~⑦ 결과(문서별 표와 합) / 3 4단계 넘김 넷의 결과(④ 는 전후 수치) / 4 성능(스펙 9.2 — 그림 목록·미리보기 중앙값·최대, 첫 화면 JS) / 5 실제 Chrome 확인(과제 6·7) / 6 사람 확인(결과 칸 비움 — 스펙 9.3 A: 다른 뷰어(Acrobat·미리보기)에서 옮긴·갈아 끼운 그림, 실제 스캔 문서에서 고르기(90% 규칙), 키보드·낭독기로 그림 고르기) / 7 한계와 알려진 것.
- [ ] **Step 3: `docs/stage5-notes.md`** — 「5단계 A 를 마치며 — B 에 넘길 것」: 그림 목록·지문·클립 추적기·이름 정리·`refNow` 의 위치와 B(가리기)가 다시 쓸 곳, 편집 값에 필드를 더할 때 고칠 곳(이번에 고친 파일 목록 — 4단계 노트의 형식), 남은 위험.
- [ ] **Step 4: `README.md`** — 기능 목록에 기존 그림 편집 한 줄.
- [ ] **Step 5: 커밋** — `문서: 5단계 A 검증 기록과 넘길 것 — 5단계 A 과제 13`.

---

## 의존 순서

1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 12 → 13. (8~11 은 그림 길과 파일이 겹치지 않지만 차례대로 돌린다 — 병렬 구현 금지.)

## 스펙 덮개 확인(계획 작성자)

| 스펙 | 과제 |
|---|---|
| 2.1 A 줄(고르기·옮기기·크기·돌리기·지우기·갈기) | 2·3·4·6·7 |
| 2.2 그림 줄(인라인·폼 안·클립 밖·기울임·90%) | 2(능력·세지 않음)·6(90%) |
| 3.1 편집 값 `ImageEdit` | 1 |
| 3.2 저장·이름 정리·공유 복제 | 4 |
| 3.3 표시·요약 | 5·6 |
| 4.1 그림 목록 | 2 |
| 4.2 할 수 있는 일 | 2·3·6 |
| 4.3 쓰는 법(켤레·자리·좌표·갈기 맞춤) | 1·3·4 |
| 4.4 자원 이름 정리·알림 | 3·4·5 |
| 4.5 넘김 넷 | 8·9·10·11 |
| 5.1 화면 | 6·7 |
| 5.5 그림 줄의 기다림 표시 | 6·7 |
| 9.1 A ①~⑧ | 4(시험)·12·13 |
| 9.2 그림 목록·미리보기 | 12·13 |
| 9.3 A 사람 확인 | 13 |
