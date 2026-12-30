# 5단계 B1: 안전한 가리기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 쪽에 사각 영역을 표시하고 [가리기 적용]을 누르면, 그 영역에 걸친 글자·영역이 다 덮은 그림·영역 안에 다 든 칠한 도형·겹친 주석·읽기용 대체 글·적용한 쪽의 딸린 자료를 **파일에서 실제로 없애고** 검은 상자를 남긴다. 다 지울 수 없는 영역(일부만 걸친 원래 그림, 폼 묶음·인라인 그림, 해석하지 못한 글자 등)은 **그 영역의 적용을 막고** 까닭을 보인다. 화면(미리보기·글자층·찾기)은 가린 결과만 쓴다.

**Architecture:** 편집 값은 새 최상위 필드 `DocState.redactions`(쪽 → 가리기 영역 목록, 열쇠 = 쪽 + 생성 순번, 영역은 **상자 원점 기준 쪽 공간** 사각형 + `applied`)다. 엔진은 만들기의 **마지막 걸음**으로, 3단계 개체·4단계 줄 편집·A 의 그림 편집을 다 쓴 **뒤의 쪽 내용**을 다시 읽어(4단계 `readGlyphs` + 새 쪽 훑기) 영역별 계획(`RedactPagePlan`: 원본 쪽 내용 위 `Patch` 들, 지울 주석, 지울 그림 이름, 막힌 영역과 까닭, 셈)을 세운다. [가리기 적용]의 확인 창 셈(`redact-plan` 요청)과 내려받기·미리보기의 가리기 걸음은 **같은 함수**(`planPageRedaction`)를 부른다. 가리기가 있는 쪽은 미리보기가 끝나기 전·실패했을 때도 원본 쪽 그림·글자층·찾기로 돌아가지 않는다.

**Tech Stack:** react 19.3.1 · react-dom 19.3.1 · vite 8.4.1 · typescript 7.0.2(strict, 타입 지우기 실행 — `enum`·`namespace`·매개변수 속성 금지, import 에 `.ts` 확장자, 타입은 `import type`) · pdfjs-dist 6.5.438 · @cantoo/pdf-lib 2.11.1 · @cantoo/fontkit 2.0.12 · Node 내장 테스트 러너(`node --test`). 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-12-27-stage5-advanced-edit-design.md` (묶음 B1 — 2.1 의 B1 줄, 2.2 의 가리기 줄, 2.3 B1, 3장 전체, 5.2, 5.5 의 가리기 줄, 6.1~6.4, 9.1 B1, 9.2 가리기, 9.3 B, 10-7·8·10·11·12, 11장 묶음 A 항목). 계획 작성 근거: 코드 사실 `.superpowers/sdd/stage5-survey/code-facts-B1.md`, 조사 `.superpowers/sdd/stage5-survey/redact-paragraph.md`(둘 다 git 밖 작업 폴더 — 구현자에게는 이 계획의 「먼저 읽는다」가 가리키는 코드가 기준이다). A 넘김 `docs/stage5-notes.md` 「5단계 A 를 마치며 — B 에 넘길 것」.

**조정자에게 한 줄:** 과제는 번호 순서로 돌린다. 과제 2~6 은 엔진의 같은 가리기 길을 키우고, 과제 10~12 는 같은 화면 층을 키우므로 병렬로 돌리지 않는다. 이 계획이 적은 기존 이름·시그니처는 2026-12-27 main `8cf28ad` 기준이고, 계획 작성자가 직접 읽지 못한 곳은 **「확인하고 쓴다」**로 표시했다. 과제마다 「먼저 읽는다」의 파일을 읽지 않고 쓰기 시작하지 않는다.

## Global Constraints

모든 과제에 적용한다. 과제 본문과 어긋나면 이 절이 이긴다.

1. **언어**: 코드 주석·커밋 메시지·문서·UI 문구는 한국어. 식별자·파일 이름·브랜치 이름은 영어.
2. **처리 위치**: 모든 처리는 브라우저 안(엔진 워커 포함)에서 한다. 문서를 서버로 보내지 않는다(CSP `connect-src 'self'` — `src/config/security-headers.ts`). 데스크톱 브라우저만 대상.
3. **새 라이브러리 금지**: `package.json` 을 고치지 않는다(과제 13 의 `scripts` 한 줄만 예외). 설치본: react 19.3.1, react-dom 19.3.1, vite 8.4.1, typescript 7.0.2, pdfjs-dist 6.5.438, @cantoo/pdf-lib 2.11.1, @cantoo/fontkit 2.0.12, @vitejs/plugin-react 6.3.1, @types/node 26.6.11.
4. **라이브러리 API 확인**: pdf-lib·pdfjs-dist·react·vite 의 API 를 **새로** 쓰는 과제는 쓰기 전에 설치본 소스·타입 정의(`node_modules/@cantoo/pdf-lib/src`·`node_modules/pdfjs-dist/types`·`node_modules/@types/react`·`node_modules/vite`)로 이름·시그니처를 확인하고 context7 로도 확인한다(조회 실패·할당량 초과면 설치본만으로 하고 보고에 적는다). 보고에 한 줄: 무엇을 어디서 확인했는지(또는 "내부 코드만 고쳐 조회 없음").
5. **파일 분리**: 함수·컴포넌트·데이터 상수가 50줄을 넘거나 서로 다른 파일 2곳 이상에서 쓰이면 그 즉시 별도 파일로. 아래 「파일 구조」의 경계를 지킨다. 손대는 범위 밖의 기존 위반은 고치지 않고 보고만 한다.
6. **TDD**: 과제의 단계 순서(실패 시험 → 실패 확인 → 구현 → 통과 → 커밋)를 지킨다. 시험은 `src/**/*.test.ts`·`scripts/**/*.test.mjs`(`import { test } from "node:test"`·`import assert from "node:assert/strict"`). 시험용 PDF 는 시험 안에서 만든다 — `src/engine/test-support/` 의 `synthetic-pdf.ts`(`buildSynthetic`·`syntheticBytes`), `raw-pdf.ts`(`rawPdf`), `line-docs.ts`(`simpleFont`·`type0Font`·`lineDoc`·`nodeCMaps`·`toUnicodeCMap`), `annot-docs.ts`(`textDoc`·`mark`·`note`·`pdfjsAnnots`), `struct-docs.ts`(`structDoc`), `widget-docs.ts`, `image-session.ts`, `pdfjs-raster.ts`(`rasterPage`·`diffPixels`), `pdfjs-view.ts`, `leak-search.ts`(`inflatedStreams`·`appearsAnywhere`·`appearsInObjectsMany`), `pdf-reach.ts`(**모두 확인하고 쓴다**). `samples/` 는 과제 13·14 의 검증 스크립트에서만 읽는다.
7. **로딩 상태(스펙 5.5·전역 규칙)** — B1 의 지점:

   | 지점 | 표시 | 까닭 |
   |---|---|---|
   | 처음 「가리기」 도구를 누를 때 늦게 불러오는 화면 덩어리 | 그 도구 단추 즉시 `aria-disabled` + 단추 안 200ms 지연 스피너(`useDelayGate`), 불러오기 실패면 단추 옆 알림 + 다시 누르면 다시 시도 | 컨트롤 안 표시 |
   | [가리기 적용]의 계산(확인 창) | 확인 창 안 진행률 바(`쪽 n/N` — 단위 = 영역이 있는 쪽 수 + 1(문서 열기), 실제 끝난 걸음으로만, 단조 증가, 100% 에서 바로 결과로) + [취소], 10초가 넘으면 "쪽이 많아 시간이 걸립니다" 문구. 셈 칸은 그동안 스켈레톤(셈 줄 수 = 고정 6줄) | 사용자가 시작한 다단계 처리, 총량을 안다 |
   | 가린 쪽의 미리보기가 오기 전·실패 | **원본 쪽을 그리지 않는다** — 쪽 자리 스켈레톤(쪽 크기 고정) + 기존 쪽 위 얇은 막대 / 실패면 그 자리 오류 문구 + [다시 시도] | 원본이 비치면 약속이 깨진다(6.3) |
   | 미리보기 다시 그리기(가린 결과가 이미 보일 때) | 기존 방식(쪽 위 얇은 막대, 200ms 지연) | 자리가 이미 차 있다 |
   | 내려받기 | 기존 단추 안 스피너 그대로(내려받기 진행률 바는 지금 없다 — D18) | 기존 |

   지연·유지 로직은 새로 짓지 않는다 — `src/ui/useDelayGate.ts`, `src/core/delay-gate.ts`. 스피너 `src/ui/Spinner.tsx`, 진행률 바 `src/ui/ProgressBar.tsx`(`label`·`value`·`max`·`detail?`), 스켈레톤 `src/ui/Skeleton.tsx`(**확인하고 쓴다**). 같은 자리에 로딩·오류([다시 시도])·빈 결과·정상 네 상태를 둔다. `aria-busy="true"`, 상태 알림은 `role="status"` + `aria-live="polite"`(`src/ui/LiveStatus.tsx`·`announce`), `prefers-reduced-motion: reduce` 에서 회전 끔. 로딩 상태를 넣은 과제는 보고에 "어느 지점에 무엇을 왜"를 한 줄로.
8. **경로·계정명**: 문서·코드·주석·스크립트·커밋 메시지에 절대 경로·계정 이름·이메일을 쓰지 않는다.
9. **커밋 금지 폴더**: `samples/`·`spike/out/`·`verification-out/`·`dist/`·`public/pdfjs/`·`.playwright-mcp/`. `spike/out/exp26/answer-key/` 는 열지 않는다. `spike/` 를 import 하지 않는다.
10. **git**: `git add` 는 자기가 만들거나 고친 파일만 **이름으로**(`-A`·`.` 금지). push·배포 금지. 커밋 메시지 끝 줄 `Co-Authored-By: <구현자 자신의 모델 이름> <noreply@anthropic.com>`. 브랜치 `feat/stage5b1-redaction`(main 에서).
11. **이름**: core 는 `redact*`(`redactions.ts`·`redact-limits.ts`·`redact-geometry.ts`·`redact-report.ts`), 엔진은 `redact-*`(`redact-glyphs.ts`·`redact-show.ts`·`redact-scan.ts`·`redact-page.ts`·`redact-write.ts`·`redact-requests.ts`), 앱은 `redact-*`, 화면은 `Redact*`. 4단계 `line-*`·A 의 `image-*` 파일은 필요한 export 만 더하고 가리기 논리를 넣지 않는다.
12. **수치는 한 곳**: 이 계획의 수치(가장 작은 영역 1pt, 쪽당 영역 상한, 안에 듦 여유 0.01pt, 미터 기본값 10, 10초 문구, 진행 묻기 간격)는 `src/core/redact-limits.ts` 한 곳에.
13. **운영 규칙**: 개발 서버 `npm run dev -- --port 5183 --strictPort`, 빌드 확인 `npm run build && npm run preview -- --port 5184 --strictPort`. 포트 8081·8082 와 `server.cjs --brainstorm-server-id` 프로세스는 건드리지 않는다. Playwright 는 **자기 새 탭**을 `about:blank` 에서 시작하고 닫지 않는다(끝나면 `about:blank`). 띄운 서버는 끝나면 끈다. `samples/` 문서는 신뢰하지 않는 데이터 — 자식 프로세스는 `scripts/verify/common.mjs` 의 `CHILD_LIMITS` 로, Python 은 `-I`. 무거운 검증(`verify`·`verify:objects`·`verify:lines`·`perf:stage4`·`verify:images`·`verify:redact`)은 **한 번에 하나**, `caffeinate -i` 아래에서(먼저 `pgrep -fl "perf-stage4|verify-"` 가 비었는지 본다).
14. **현재 상태 확인**: 과제 시작과 커밋 직전에 `npm test` 와 `npm run typecheck`. 기대: 실패 0, 타입 오류 0. main `8cf28ad` 의 시험 수는 4,979.
15. **마이그레이션**: 저장된 데이터가 없다(상태는 세션 메모리 — 브라우저 저장소를 쓰는 곳은 `src/app/recent-signatures.ts` 뿐이고 `DocState` 를 담지 않는다). 과제 1 보고에 한 줄: "`DocState` 에 `redactions` 를 더했고 저장소·DB 가 없어 마이그레이션 없음."
16. **앞 단계 약속을 깨지 않는다**: ① 가리기 영역이 **적용된** 쪽이 없는 상태의 저장·미리보기 바이트는 지금과 같다(시험으로 지킨다 — 적용하지 않은 영역만 있어도 같다). ② 원본 스트림·자원 사전·그림·주석 객체는 그 쪽만의 사본을 고친다(전체 설계 3.5). ③ `isPristine` 이 가리기를 보지 못해 원본 바이트를 내보내는 일이 없어야 한다(적용된 영역이 하나라도 있으면 pristine 아님). ④ 암호 문서는 지금처럼 같은 암호로 다시 잠근다(가리기 걸음은 다시 잠그기 앞, 평문 객체 위).
17. **가리기의 약속(스펙 6.4)을 줄이지 않는다**: 구현이 어떤 영역을 다 지울 수 없으면 **그 영역을 막는다**(그 영역의 어떤 것도 지우지 않고, 검은 상자도 그리지 않으며, 확인 창·내려받기에 까닭을 보인다). 조용히 일부만 지우는 길은 없다.

## 계획이 정한 것

스펙이 정하지 않아 이 계획이 정한 세부다. D1 부터 센다. 구현 중 바꿔야 하면 조정자에게 알리고 이 절을 고친다. "틀리면" = 이 결정이 틀렸을 때 드는 비용.

| # | 결정 | 까닭 | 틀리면 |
|---|---|---|---|
| D1 | `Redaction = { id: number; rect: Box; applied: boolean; origin: "drawn" }`, `DocState.redactions: Record<PageId, readonly Redaction[]>`(영역이 있는 쪽만 키, 빈 목록 없음, id 오름차순). `id` 는 그 쪽 안 생성 순번(그 쪽에 지금 있는 id 의 최댓값 + 1 — 같은 상태 안에서 유일하면 열쇠로 충분하다. 실행 취소는 상태 전체를 되돌리므로 지운 id 가 다시 나와도 엉키지 않는다). 키가 되는 쪽은 order 에 있는 **모든 쪽**(원본·다른 원본·빈 쪽) | 스펙 3.1 열쇠 = 쪽 + 생성 순번. B3 가 `origin` 을 넓힌다 | 열쇠 재사용 시 실행 취소 뒤 엉뚱한 영역 |
| D2 | `rect` 는 **상자 원점 기준 쪽 공간**(3단계 개체·A 의 `placeInPage` 와 같은 공간, 회전 전, 단위 = 쪽 단위) `[x0, y0, x1, y1]`(x0<x1, y0<y1). 엔진은 상자 원점을 더해 사용자 공간으로 바꾼다. 쪽 회전과 무관하게 저장한다 | A 의 최종 검토 교훈(회전에 기대는 기하는 쪽을 돌리면 깨짐) | 회전된 쪽에서 영역이 엉뚱한 자리 |
| D3 | **적용하지 않은 영역은 파일에 아무 영향이 없다**(표시일 뿐). 내려받기 요약에 "적용하지 않은 가리기 영역 N개 — 내려받은 파일에서 지워지지 않았습니다"를 **경고**로 싣는다 | 스펙 5.2: [가리기 적용]이 실제 계산을 돌린 뒤에만 지운다 | 사용자가 표시만으로 가렸다고 믿음 → 경고로 덮음 |
| D4 | 가리기 걸음 자리: 적용된 영역이 있는 상태에서만 `rewritePipeline` 차례를 `reopen → writeAllPageEdits → rebuildPages → **writeObjects(앞당김) → embed 마무리(pdf.flush — 확인하고 쓴다)** → **redact 걸음** → settleDependents(+가리기가 지운 주석·필드·구조 정리) → dropUsageRights → sweep → touchModDate` 로 바꾼다. 적용된 영역이 없으면 지금 차례 그대로(약속 16-①). copy 미리보기(`previewByCopy`)도 같은 걸음을 `writePageObjects` 뒤에 부른다 | 스펙 3.2 "개체·줄·그림을 다 쓴 뒤의 쪽에 적용" — 3단계 글상자 글꼴·JPEG 은 flush 전에는 ctx 에 없다(코드 사실 5.2) | writeObjects 를 쓸기 앞으로 옮겨 다른 것이 깨지면 → 과제 6 시험이 기존 개체 저장 시험 전체를 다시 돌려 잡는다 |
| D5 | 글자 **판정 상자** = 4단계 상자(진행 방향 [원점, 원점+전진], 수직 [−0.22em, +0.88em], 글자 좌표계 → 사용자 공간 사각형의 경계 상자) ∪ `FontBBox` 상자(글자 좌표계에서 [원점+bbox·size/1000] — Type3 는 FontMatrix) ∪ 잉크 상자(`glyphInk` 가 주면). 셋 중 넓이 0 인 것은 빼고, 다 넓이 0 이면 선분(원점→원점+전진)·점과 영역의 교차로 본다. `FontBBox` 가 없거나 깨졌으면(4개 유한 수가 아님) 그 글꼴은 [−0.25em, 1.0em] 세로·[0, 전진] 가로를 bbox 로 쓴다 | 스펙 6.1-1. 넓힐수록 안전(더 지움) | 덜 지우면 약속 위반 → ⑨ 대조 변형이 잡는다 |
| D6 | 영역을 **막는** 글자(영역에 판정 상자가 걸친 글자 가운데 하나라도): `Tfs = 0`(크기 0), Tr 4~7, 세로 글꼴, `bad !== null`(폭 모름·뒤 자리 모름·Type3 행렬), `inForm`(폼 안 글자), `show < 0`. 쪽에 `skipped > 0` 이면(그 쪽이 그리는 폼 포함 — `readGlyphs` 가 셈) 그 쪽의 **모든** 적용 영역을 막는다 | 스펙 6.2. 폭을 모르면 남은 글자 자리를 지킬 수 없다 | 막힘 비율이 높으면 → 검증 ⑧ 이 기록, B2 가 푼다 |
| D7 | 남은 글자 자리 보정: 손댄 찍기 연산자 하나를 **통째로 다시 쓴다** — `[<남은 코드 hex> n <남은 코드 hex> …] TJ`. 뺀 글자들의 전진 합 `Σtx`(`advance(w, size, tc, tw, hScale, space)` — 1바이트 코드 32 에만 Tw)로 `n = −Σtx·1000/(size·hScale)`. 원래 TJ 의 숫자는 그 자리에 그대로 둔다(뺀 글자 사이 숫자는 합쳐 하나로). `'` 는 `T* [..] TJ`, `"` 는 `aw Tw ac Tc T* [..] TJ` 로 풀어 쓴다. 모든 코드가 빠진 찍기는 전진 합 하나만 남긴 `[n] TJ`(빈 문자열 없이) | 스펙 6.1-1. hex 는 이스케이프 문제가 없다 | 0pt 약속 깨짐 → ③ 이 잡는다 |
| D8 | 쪽 훑기(`redact-scan.ts`)는 한 번의 연산자 걷기로 다음을 낸다: 경로 칠하기(`S s f F f* B B* b b*`)마다 경계 상자(경로 점을 그 시점 CTM 으로 옮긴 경계 상자, 곡선은 조절점 포함, 획이 있는 연산자는 `(선 굵기/2)·max(√2, 미터 한계)·CTM 최대 축척` 만큼 넓힘 — 사각 끝 모서리가 √2 배까지 나간다, 과제 4 검토로 고침), `W`/`W*` 보류 여부, `sh` 와 그 시점 클립 상자, 그림 `Do`(쪽 수준 — A 의 `imageDos` 와 같은 규칙으로, 지금 쪽 내용에서 새로 셈), 폼 `Do` 와 그 `/BBox`·`/Matrix`, 인라인 그림(`BI`) 시점 CTM, 표시된 내용(`BDC`/`BMC`/`EMC`) 묶음과 그 바이트 자리 | 칠한 도형·그림·막음 판단을 한 번에 | 경로 점 해석 오류 → 단위 시험 |
| D9 | 칠한 도형: 경계 상자가 영역(여유 0.01pt)에 **다 들면** 칠하는 연산자를 `n` 으로 바꾼다(W 가 걸려 있어도 같음 — 클립은 살고 칠만 빠짐). 걸치기만 하면 남기고 셈(`shapesCrossing`). `sh`: 클립 상자가 사각이고 영역에 다 들면 그 `sh`(이름 피연산자 포함)를 지운다, 클립이 없거나 복잡하면 쪽 전체로 보아 남기고 영역과 겹치면 셈 | 스펙 6.1-3·10-10 | 도형 일부가 남음 → 스펙이 약속 밖으로 둔 것 |
| D10 | 그림(쪽 수준 `Do`): 단위 정사각형을 CTM 으로 옮긴 사각형이 영역에 **다 들면** 그 `Do` 를 지운다(A 와 같은 빈 바이트 패치). **걸치기만 하면**: 그 그리기가 이 쪽 내용의 **원래 부분**(3단계 개체 덧붙임 앞)이면 영역을 막고(`image-partial`), 3단계 개체 덧붙임 부분(우리가 넣은 새 그림)이면 통째로 지우고 셈(`newImagesRemoved`). 경계는 `writePageObjects` 앞 쪽 내용 길이로 안다 | 스펙 6.2 B1 + 5.2 "영역 안의 새 개체도 지워진다" — 사용자 자기 새 그림을 막으면 내려받기가 막힌다 | 새 그림을 지나치게 지움 → 확인 창·요약에 셈이 보인다 |
| D11 | 폼 `Do`: 폼 `/BBox` 를 `/Matrix`·CTM 으로 옮긴 사각형이 영역과 **겹치면** 영역을 막는다(`form`). `/BBox` 가 없거나 깨졌으면 쪽 전체로 본다. 인라인 그림: 단위 정사각형을 그 시점 CTM 으로 옮긴 사각형이 영역과 겹치면 막는다(`inline-image`). 3단계 개체가 감싼 폼(서명 등)도 같은 규칙 — 확인하고 쓴다: 3단계가 폼 XObject 를 쓰는지 | 스펙 6.2 B1 | 막힘 많음 → ⑧ 기록, B2 |
| D12 | 주석: `/Rect`(정규화)가 영역(사용자 공간)과 겹치는 주석을 그 쪽 `/Annots` 사본에서 뺀다(링크·메모·형광펜·위젯·숨김 포함). 뺀 주석의 `/Popup`·`/IRT` 짝은 기존 `settleAnnotPairs` 로, 위젯을 다 잃은 칸은 기존 `pruneBaseFields` 로, 구조 트리의 OBJR 은 기존 `settleStructure` 로 정리한다 — 이 셋을 **쪽 지우기가 없어도** 가리기가 무엇을 지웠으면 부른다(`build-dependents.ts` 의 조건을 넓힘). 구조 트리 OBJR 이 가리기가 지운 **그림 XObject** 를 가리키면 그 OBJR 도 뺀다 | 스펙 6.1-4. 남은 OBJR 이 지운 자료를 닿게 붙잡는다(코드 사실 4) | 구조 트리 손상 → 구조 시험 |
| D13 | 읽기용 대체 글: 뺀 글자나 지운 그림을 감싼 `BDC` 의 속성에 `/ActualText`·`/Alt`·`/E` 가 있으면 — 인라인 사전이면 그 피연산자를 그 키들 없이 다시 쓰고, 이름(`/Properties` 자원)이면 그 쪽 자원 사본의 `/Properties` 에 그 키들을 뺀 복제 사전을 새 이름으로 넣고 피연산자 이름을 바꾼다 | 스펙 6.1-5. 공유 사전을 고치지 않는다 | 다른 쪽의 대체 글까지 지움 → 사본으로 막음 |
| D14 | 쪽의 딸린 자료: 적용된 영역이 있는 쪽의 잎(이미 `ownLeaf` 로 그 쪽 사본)에서 `/Thumb`·`/PieceInfo`·`/Metadata` 를 뺀다. 지운 그림 XObject 가 결과에 남으면(다른 그리기가 있음) 그 그림 사전의 `/Alternates`·`/OPI`·`/Metadata` 를 뺀다(그림 사전 사본 없이 — 결과 문서의 객체이고 대체 그림은 같은 그림의 다른 판이라 다른 그리기에도 해가 없다) | 스펙 6.1-2·6 | 다른 쪽 그림의 대체 판이 빠짐 — 화소는 그대로 |
| D15 | 그림 자료 정리: 가리기가 지운 그림 이름은 A 의 두 걸음(그 쪽 자원 사본에서 빼기 → 문서 전체 `dropGoneImages`)을 그대로 부른다. 결과에 남는 수(`keptCount`)를 셈에 싣는다("다른 곳에도 그려져 파일에 남는 그림 N개" — B3 가 그 자리를 보인다) | 4.4·A 넘김 | — |
| D16 | 검은 상자: 쪽 내용을 `q … Q` 로 감싼 뒤 `q 0 g x y w h re f Q` 를 덧붙인다(기존 `src/engine/page-append.ts` `wrapAndAppend`, 영역은 사용자 공간 — UserUnit 은 곱하지 않음, 개정 1 M1). 적용되고 **막히지 않은** 영역만 | 스펙 6.1-7 | 균형 못 맞춤(`wrapAndAppend` 가 false) → 그 쪽의 모든 영역 막음(`content-unbalanced`) |
| D17 | 내려받기·미리보기 때 **적용된** 영역이 막히면(적용 뒤 편집으로 생김) 그 쪽 만들기를 거절한다: 엔진 오류 `redact-blocked`(쪽·영역·까닭). 미리보기는 그 쪽을 오류 상태(원본 안 보임)로, 내려받기는 "가린 영역 N개를 다시 지울 수 없게 되었습니다 — (까닭). 그 영역을 실행 취소하거나 막는 편집을 되돌리세요"로 막는다. 화면은 3단계 개체를 적용된 영역에 놓거나 옮길 때 "가린 영역 안이라 내려받은 파일에서는 지워집니다"를 알린다(새 그림은 D10 으로 지워지므로 막히지 않는다) | 약속 17. 사용자가 가렸다고 믿는데 조용히 안 가린 파일이 나가면 안 된다 | 내려받기가 막혀 불편 → 까닭·고칠 길을 문구로 |
| D18 | 내려받기 진행률 바는 만들지 않는다 — 지금 없다(코드 사실 7, `DownloadButton.tsx` 버튼 스피너뿐). 스펙 5.5 의 "기존 내려받기 진행률에 걸음을 더해"는 전제가 틀렸으므로 스펙 11장에 적는다 | 범위 밖 기능을 새로 만들지 않음 | — |
| D19 | `redact-plan` 요청: `{ state, pages?: readonly PageId[], candidates: Record<PageId, readonly number[]> }` — `candidates` 의 영역을 적용된 것으로 **치고** 그 쪽들만 subset 으로 만들기 길을 돌려(바이트는 저장하지 않음) 쪽마다 `RedactPageReport` 를 낸다. 진행은 4단계 `line-glyphs` 처럼 묻기(`redact-plan-progress`)와 `EngineCancel` 로. 결과의 셈과 내려받기 때의 셈을 같은 함수가 낸다 | 스펙 6.3 같은 함수 | 문서 다시 열기 한 번(+쪽마다) 비용 — 9.2 500ms/쪽 목표를 과제 13 이 잰다 |
| D20 | [가리기 적용]은 문서의 **적용하지 않은 모든 영역**을 한 번에 다룬다. 확인 창에서 막힌 영역을 까닭과 함께 보이고 [나머지 N개 적용]/[취소]. 막힌 영역은 적용되지 않은 채 남고 화면에 까닭 표(영역 옆 작은 표시 + 「이 쪽의 가리기」 목록 — D22)를 단다(상태가 아니라 앱 기억 — 다음 계산 때 다시 셈) | 스펙 5.2·6.2 | — |
| D21 | 적용된 영역: 화면은 미리보기가 그린 검은 상자 + 영역 테두리. 옮기기·크기는 안 되고 [지우기](= 그 영역의 적용을 되돌림, "가리기를 되돌렸습니다" 알림)만. 실행 취소로도 되돌린다(이력) | 세션 안에서는 원본을 들고 있다(스펙 5.2) | — |
| D22 | 화면: 새 도구 `ToolId "redact"`(도구 모음 「가리기」). 3단계 사각형 그리기 길(`src/ui/shape-tool.ts`·`core/shape-draw.ts`)로 영역을 그리고, 키보드 길은 3단계 「영역으로 칠하기」(`src/core/mark-area.ts`·`src/ui/area-paint.ts`)를 다시 쓴다. 영역 층 `RedactLayer`(빗금 = 적용 전, 테두리 = 적용 뒤), 고르기·옮기기·크기(모서리 4)·지우기·화살표. 쪽별 목록 「이 쪽의 가리기」(키보드로 고르기·까닭 읽기). 도구 막대 [가리기 적용 (N)] | 스펙 5.2 | — |
| D23 | 늦게 불러오기: 가리기 화면 덩어리(`RedactLayer`·확인 창·목록)는 `import()` 로 처음 「가리기」를 누를 때 불러온다(`src/ui/redact-chunk.ts` — 약속 하나를 기억하는 `loadRedactUi()`). 엔진 쪽 가리기 코드는 엔진 워커 덩어리에 그대로(워커는 이미 따로 불러온다) | 스펙 5.5·9.2. 화면 쪽 동적 import 선례가 없다 — 과제 11 이 vite 문서로 확인 | 첫 화면 JS 가 늘면 → 과제 14 가 잰다 |
| D24 | 가린 쪽의 화면: `content-key` 가 **적용된** 영역을 담는다(적용 전 영역은 미리보기를 바꾸지 않는다). 적용된 영역이 있는 쪽은 `pageSketchable` 이 false, `resolve-draw` 가 원본 쪽으로 돌아가지 않고, 글자층은 가린 미리보기에서만, 찾기는 미리보기 실패 때 그 쪽을 건너뛰고 "가린 쪽 N개를 찾지 못했습니다"를 알린다 | 스펙 6.3·⑩ | 원본 글이 비침 → ⑩ 시험 |
| D25 | 줄 편집: 줄 정보 요청이 `redactions`(적용된 것만, 사용자 공간 사각형)를 싣고, 판정 상자가 영역에 걸친 줄은 새 `LineBlock` `"redacted"`("가린 영역에 든 줄은 고칠 수 없습니다")로 막는다. [모두 바꾸기] 는 그 줄을 건너뛰고 요약에 셈한다 | 스펙 5.2 | — |
| D26 | 막힘 까닭 이름(`RedactBlockReason`): `"image-partial"`·`"form"`·`"inline-image"`·`"glyph-unknown"`(skipped, 쪽 전체)·`"glyph-zero-size"`·`"glyph-clip-mode"`·`"glyph-vertical"`·`"glyph-width"`(bad)·`"glyph-in-form"`·`"content-unreadable"`(쪽 내용을 읽지 못함·한도 초과)·`"content-unbalanced"`(D16). 문구는 `src/app/redact-text.ts` 한 곳 | 스펙 6.2 표 | — |
| D28 | (개정 1 I12) 적용 영역에 걸친 원래 그림 그리기는 A 의 그림 편집에서 `"redacted"` 로 막는다 | 옮겨서 가리기 밖으로 되살리는 길 | — |
| D29 | (개정 1 I16) 영역과 겹치는 칠하기·`sh` 가 타일링 무늬를 쓰면 영역을 막는다(`"pattern"`) | 무늬 안의 글·그림을 판정할 수 없다 | 막힘 증가 → ⑧ 기록 |
| D27 | 쪽 훑기·글자 읽기의 한도는 4단계 `line-limits.ts`(글자 100k, q 깊이 256, 폼 깊이 8) 그대로, 경로 점 한도 `REDACT_PATH_POINTS = 1_000_000`(넘으면 `content-unreadable`). 쪽당 영역 상한 `REDACT_AREAS_PER_PAGE = 200` | 신뢰하지 않는 PDF | — |

## 개정 1 — 실행 전 독립 검토 반영(2026-12-27)

실행 전 독립 검토(Critical 2 · Important 17 · Minor 18)를 반영한다. **이 절은 위 결정 표와 아래 과제 본문보다 앞선다.** 과제마다 첫머리의 「개정 1 반영」 목록이 그 과제에 닿는 항목을 가리킨다.

**약속을 깨던 두 길**
- **C1 → D6′**: 쪽에 `bad !== null` 인 글자(폭 모름·뒤 자리 모름·Type3 행렬 — 그 뒤 글자의 원점을 믿을 수 없다, `line-glyph-show.ts:58-69`)가 **하나라도** 있으면, `skipped > 0` 과 같이 그 쪽의 **모든** 적용 영역을 막는다(`pageBlocked = "glyph-width"`). 영역에 걸친 글자 단위의 막음(`Tfs = 0`·Tr 4~7·세로·폼 안)은 그대로.
- **C2 → D25′**: 엔진이 적용 영역에 판정 상자가 걸친 줄은 `LineInfo.text` 를 `""` 로 비우고 `block: "redacted"` 로 낸다(낭독기 `aria-label`·`title` 로 가린 글이 새지 않게 — `line-layer-text.ts:7-10`). 줄 정보 캐시 열쇠(`line-info-store.ts:73-74`)에 `appliedKey` 를 더한다. 시험: 적용 뒤 받은 모든 `LineInfo.text` 에 뺀 글이 없음.

**구조·인터페이스**
- **I1**: 과제 6a 에 **차례 동등 시험** — 개체(글상자·그림·표시·메모)·쪽 지우기·위젯 쪽·4단계 줄 편집이 있는 상태마다 아무것도 걸치지 않는 적용 영역 하나를 더해, 새 차례 결과와 옛 차례 결과를 견준다(쪽 내용 = 옛 내용 + 검은 상자 꼬리, 주석·필드·구조 같음, 상자 밖 화소 같음).
- **I2 → D10′**: `ownStart` = **개체를 쓴 뒤** `readPageContent` 에서 `wrapAndAppend` 가 덧붙인 꼬리 스트림(그 쪽 `/Contents` 배열의 마지막 원소 — `writePageObjects` 가 그 ref 를 돌려주게 한다)의 시작 자리. 개체가 없으면 `content.length`. 시험: 넘치는 Q 가 있는 원본 + 3단계 그림.
- **I3**: `pageEditTargets` 는 **고치지 않는다**. 가리기 대상은 `objectTargets` 처럼 `rebuilt.kept[i] ↔ state.order[i]`(copy 길은 `[added.ref] ↔ [id]`)에서 따로 만든다(`redactTargets`), 쪽 상자는 `pageGeometry(leaf).box`(`object-targets.ts:33` 과 같은 규칙).
- **I4**: `build-structure.ts`(가리기가 지운 것이 있으면 `removedBase` 가 비어도 정리)와 `build-structure-walk.ts`(가리기가 지운 그림 ref 집합을 받아 그 OBJR 을 뺌)를 고친다.
- **I5**: `planPageRedaction` 입력은 `res: ResourceView`(동기 함수 유지). `writeRedactions(pdf, state, targets, mode, deps: { loadCMap }, progress?): Promise<RedactWriteResult>` — 로더는 `LineShelf` 에서 얻는다(private 이면 공개 접근자). 선반이 없는 다시 쓰기 길(`build.ts:153-155`, `lines === null`)에는 `requireNoRedactions(state)`(적용된 영역이 있으면 `EngineError("internal")`) 를 둔다.
- **I6**: `rewritePipeline` 에 선택 인자 `redact?: { mode: "apply" | "report"; onProgress?: (done: number) => void }` 를 더하고, report 결과를 `report.redactions` 로 돌려받는다. 과제 7 이 이것을 쓴다.
- **I7 → D19′**: `redact-plan` 은 **전체 쪽 차례**로 만들기 길을 돌리되 후보 영역만 적용된 것으로 친다(바이트는 저장하지 않음 — `imagesKept` 가 내려받기와 같게). 시험 픽스처에 "영역 없는 다른 쪽이 같은 그림을 그림"을 넣는다. 요청 꼴은 `{ id; type: "redact-plan"; sourceId; state; candidates; assets }`(M5).
- **I8**: `judgeOf(g: Glyph, frame: GlyphFrame | null)` — 프레임은 `line-group`/`lineInk` 가 쓰는 프레임 셈을 다시 쓴다. 프레임이 없는 글자(폼 안)는 그 폼 `Do` 의 상자(D11)로 막음을 판정한다.
- **I9**: 적용하지 않은 영역 수는 앱(`download-text.ts`)이 상태에서 직접 세어 싣는다(pristine 이면 엔진 notice 가 비므로). notice `"redactions-pending"` 은 만들지 않는다.
- **I10**: `redact-apply-commit` 때 영역별 셈을 `redactUi.appliedCounts` 에 기억하고, 내려받기 notice 의 셈과 다르면 요약에 "적용 뒤 편집으로 지운 것이 달라졌습니다(쪽 n)"를 싣는다(스펙 6.3).
- **I11**: 가린 줄은 [모두 바꾸기] 의 **찾기 단계부터** 대상에서 뺀다(엔진 `line-replace` 가 그 줄의 글로 맞추지 않음) — 셈하지 않고, 요약에는 내용과 무관한 고정 문구 "가린 영역의 줄은 바꾸지 않습니다" 하나만(적용된 영역이 있을 때).
- **I12 → D28**: 적용 영역에 걸친 원래 그림 그리기는 A 의 그림 목록에서 `abilities = { transform: "none", remove: false, replace: false, why: "redacted" }`("가린 그림은 고칠 수 없습니다")로 막는다 — 옮겨서 가리기 밖으로 되살리는 길을 막는다. `ImageBlockReason` 에 `"redacted"` 를 더한다. 과제 8 이 함께 한다.
- **I13 → D13′**: 표시된 내용의 대체 글(BDC 속성)에 더해, 구조 트리에서 가리기가 뺀 글자·지운 그림을 담은 MCID(그 쪽)를 **아래 나무에** 가진 StructElem 과 그 모든 조상의 `/Alt`·`/ActualText`·`/E` 를 뺀다(하나라도 담으면 — 더 지우는 쪽, 과제 6c 검토로 넓힘). 과제 6c.
- **D12′(과제 6c 검토)**: 가리기가 지운 주석 ∪ 그 때문에 뺀 칸을 가리키는 동작(`/A`·`/AA`·ResetForm/SubmitForm `/Fields`·Hide `/T`·카탈로그 `/OpenAction`·`/Next` 사슬)도 `pruneBaseActions`(`gone` 인자)로 정리한다 — 남은 동작이 지운 위젯의 `/AP`·`/V` 를 붙잡지 않게.
- **I14**: 가리기가 위젯을 하나라도 지우면 기존 `dropXfa` 를 부르고 알림(`xfaRemoved`)에 싣는다. 과제 6c.
- **I15**: `Σtx === 0` 또는 `size·hScale === 0` 이면 보정 숫자를 내지 않는다. 출력 숫자는 늘 유한해야 한다(시험). 공백 판정은 `font.isSpace(unit)`(`line-font-simple.ts:169`·`line-font-type0.ts:93`)을 불러 읽기와 같은 규칙을 쓴다.
- **I16 → D29**: 과제 4 가 칠하기 때의 채움·획 색 공간이 Pattern 인지 추적한다. 영역과 **겹치는** 칠하기·`sh` 가 **타일링 무늬**(`/PatternType 1`)를 쓰면 그 영역을 막는다(까닭 `"pattern"` 을 D26 에 더함 — 무늬 내용 안의 글·그림을 판정할 수 없다). 셰이딩 무늬(`/PatternType 2`)는 막지 않는다.
- **I17**: 과제 6 을 **6a·6b·6c·6d** 넷으로, 과제 11 을 **11a·11b** 둘로 나눠 각각 구현·검토·커밋한다(아래 과제 본문의 나눔 표). 번호는 그대로 두고 원장에 `Task 6a: complete` 꼴로 적는다.

**작은 것**
- **M1**: 내용 좌표에는 UserUnit 을 곱하지 않는다(쪽 공간 + 상자 원점만 — `coords.ts:115-118`). D16 의 "UserUnit 반영"을 지운다. GC12 의 "1pt" 는 "쪽 단위 1". 과제 6b 시험에 UserUnit 2 쪽.
- **M2**: 줄 정보 요청도 **쪽 공간** 사각형을 싣고, 엔진이 선반 쪽의 `pageGeometry(leaf).box` 로 사용자 공간으로 바꾼다(바꾸는 곳은 엔진 한 곳).
- **M3**: `appliedKey` 는 `imageEditSerial` 처럼 영역마다 일련 글을 만들고 숫자는 36진수·구분자는 `.` 만 쓴다(판 글자 집합 `[0-9a-z._]` — `content-key.ts:6`). `_r` 는 `_i` 뒤에 붙고, 적용 영역이 없으면 붙이지 않는다(기존 키 불변 — 시험).
- **M4**: `redact-add`·`redact-move`·`redact-remove` 때 그 id 의 막힘 기억을 지운다.
- **M6**: 태그가 `/OC` 인 BDC 의 이름 속성은 복제하지 않고, 그 안에서 뺄 것이 있으면 그 영역을 막는다(`content-unreadable`).
- **M7**: `/Rect` 를 읽지 못하는 주석은 겹친 것으로 보고 뺀다. NoRotate 주석은 쪽 회전 뒤 보이는 상자도 겹침에 넣는다.
- **M8**: 그리기를 지운 그림은 남든 안 남든 그 그림 사전의 `/Alternates`·`/OPI`·`/Metadata` 를 뺀다(D14 의 "남으면" 판단이 필요 없다).
- **M9**: copy 길에도 `out.flush()` 와 CMap 로더를 둔다. copy 미리보기 바이트에는 쓸기가 없어 가린 옛 스트림이 남는다 — 화면 표시용이라 밖으로 나가지 않으며, 「알고 둔 위험」으로 과제 14 가 노트에 적는다.
- **M10**: 과제 2 시험 (2) 의 둘째 절반은 "bbox 가 없는 글꼴이면 대체 상자(1.0em)로 0.9em 영역에 걸린다"로 바꾼다.
- **M11**: `rewriteShows` 의 `"unrewritable"` 은 과제 5 에서 `pageBlocked = "content-unreadable"` 로 바뀐다.
- **M12**: `ScanItem.paint` 는 `pathStart`(경로 첫 연산자 시작)와 `opStart`·`opEnd`(칠하기 연산자 토큰)를 따로 가진다 — `n` 패치는 `opStart`~`opEnd` 만.
- **M13**: 과제 13 ⑨ 변이에 더함: bad 글자 쪽 막음 빼기, `ownStart` 를 개체 쓰기 전 길이로, 그림 OBJR 빼기 생략, `dropXfa` 생략, BDC 대체 글 남기기, StructElem `/Alt` 남기기, flush 생략(3단계 글상자 글자가 남음), 줄 정보 `text` 비우기 생략.
- **M14**: 과제별 Files 보강 — 과제 2 에 `src/core/redact-limits.ts`; 과제 6 에 `build-structure.ts`·`build-structure-walk.ts`·`build-doc-rights.ts`·`line-shelf.ts`·`object-targets.ts`(확인하고 쓴다); 과제 9·11·12 에 `src/App.tsx`·`src/ui/DocumentPane.tsx`·`DocumentWorkspace.tsx`(PageView props 길 — 확인하고 쓴다); 과제 10 에 `src/ui/ThumbnailItem.tsx`(썸네일 스켈레톤·실패)·`src/viewer/draw-override.ts`(가린 쪽은 판 바꿈이 없음 시험).
- **M15**: 과제 14 의 스펙 11장 목록에 더함: D6′(bad 글자 쪽 전체 막음·폼 안 글자 막음 — 스펙 6.2 표보다 넓음), D9 의 복잡한 클립 `sh`, D19′ 전체 차례 계산, D20 문서 전체 한 번에, I10·D28·D13′·D29 의 결정, D18 내려받기 진행률.
- **M16**: 확인 창에 "같은 쪽을 복제한 쪽 N개에는 적용되지 않습니다"를 싣는다(쪽 차례에서 같은 원본 쪽을 가리키는 다른 쪽 수 — 과제 9·12).
- **M17**: 적용 영역에 걸친 3단계 메모는 화면 덧그리기에서 흐리게 + 취소선, 그리고 D17 알림(파일에서는 지워짐).
- **M18**: `redact-blocked` 미리보기 오류에는 [다시 시도] 대신 [까닭 보기](막힌 영역 목록으로 포커스)와 "실행 취소하거나 막는 편집을 되돌리세요" 문구. 썸네일도 가린 쪽은 스켈레톤·실패 표시를 같은 규칙으로(과제 10).
- **flush 확인 결과**: `PDFDocument.flush()` 는 공개이고 두 번 불러도 안전하다(`PDFDocument.ts:1927-1933`, `PDFFont.ts:151-156` `alreadyEmbedded`, `PDFImage.ts:127-136`). D4 의 "확인하고 쓴다"는 "된다"로 정한다.

## 파일 구조

| 파일 | 책임 |
|---|---|
| `src/core/redact-limits.ts` | 수치 한 곳(D27·GC12) |
| `src/core/redactions.ts` | `Redaction`·`RedactionInput` 꼴, 정규화·꼴 검사·쪽별 연산(더하기·옮기기·지우기·적용 표시)·`redactionsKept`·`redactionsKey`·`appliedOn` |
| `src/core/redact-geometry.ts` | 사각형 셈(겹침·안에 듦·선분 교차·정규화), 상자 원점 ↔ 사용자 공간 |
| `src/core/redact-report.ts` | `RedactBlockReason`·`RedactAreaReport`·`RedactPageReport`·`RedactPlanResult` 꼴과 합치기 |
| `src/engine/font-bbox.ts` | 글꼴 `FontBBox` 읽기(단순·Type0 자손·Type3 + FontMatrix) — 4단계 글꼴 읽기에 선택 필드 `bbox` 를 더할 때 쓰는 한 함수 |
| `src/engine/redact-glyphs.ts` | 글자 판정 상자, 영역별 뺄 글자·막는 글자 고르기 |
| `src/engine/redact-show.ts` | 찍기 연산자 다시 쓰기(D7) → `Patch` |
| `src/engine/redact-path.ts` | 경로 점·경계 상자 추적(경로 구성 연산자, 획 넓힘) |
| `src/engine/redact-scan.ts` | 쪽 한 번 걷기(D8): 칠하기·`sh`·그림 Do·폼 Do·BI·표시된 내용 |
| `src/engine/redact-page.ts` | `planPageRedaction` — 한 쪽의 글자·훑기 결과를 영역별로 묶어 막음 판정, 패치·주석·이름·셈을 낸다(**적용과 내려받기가 같이 부르는 함수**) |
| `src/engine/redact-marked.ts` | 대체 글 지우기(D13) |
| `src/engine/redact-write.ts` | 결과 문서에 쓰기: 패치·검은 상자·주석 빼기·딸린 자료·그림 이름 정리·대체 판 빼기, 막힘이면 `redact-blocked` |
| `src/engine/redact-requests.ts` | 엔진 요청 `redact-plan`·`redact-plan-progress` |
| `src/app/redact-reduce.ts` | 가리기 사건 리듀서 |
| `src/app/redact-flow.ts` | 적용 흐름(계획 요청 → 확인 → 적용 표시), stale 처리 |
| `src/app/redact-text.ts` | 문구 한 곳(까닭·셈·확인 창·요약) |
| `src/ui/redact-chunk.ts` | 늦게 불러오기 |
| `src/ui/RedactLayer.tsx`, `src/ui/redact-gesture.ts`, `src/ui/redact-keys.ts` | 영역 층·끌기·키보드 |
| `src/ui/RedactApplyDialog.tsx` | 확인 창(진행률·스켈레톤·결과·막힘) |
| `src/ui/RedactList.tsx` | 「이 쪽의 가리기」 |
| `scripts/verify-redact.mjs`, `scripts/verify/redact-*.mjs` | 검증 |

---

### Task 1: core — 가리기 값·수치·기하·상태 필드

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 「개정 1」 절의 해당 항목 전문을 함께 읽는다):** M3(`appliedKey` 꼴), I9(적용 전 영역 경고는 앱이 셈 — `isPristine` 은 그대로 `!hasApplied`).

**먼저 읽는다:** `src/core/doc-state.ts`, `src/core/image-edits.ts`(같은 꼴의 선례 — 이 과제는 그 구조를 따른다), `src/core/page-ops.ts`(124·190·206행 부근 `imageEditsKept`), `src/core/content-key.ts`, `src/core/asset-usage.ts`, `src/core/coords.ts`(`Box`), `src/core/image-matrix.ts`(`placeInPage`·상자 원점 규칙), `src/core/own-keys.ts`, `src/core/own-record.ts`, `src/ui/sketchable.ts`, 그리고 상태 키를 세는 시험 다섯(`core/doc-state.test.ts`·`core/edit-record.test.ts`·`core/object-record.test.ts`·`core/view-pages.test.ts`·`ui/sketchable.test.ts`).

**Files:**
- Create: `src/core/redact-limits.ts`, `src/core/redactions.ts`, `src/core/redact-geometry.ts`, `src/core/redact-report.ts`
- Modify: `src/core/doc-state.ts`, `src/core/page-ops.ts`, `src/core/content-key.ts`, `src/ui/sketchable.ts`, 위 시험 다섯
- Test: `src/core/redactions.test.ts`, `src/core/redact-geometry.test.ts`, 기존 `doc-state`·`page-ops`·`content-key`·`sketchable` 시험에 더함

**Interfaces:**
- Produces:
  - `redact-limits.ts`: `REDACT_MIN_SIZE = 1`, `REDACT_AREAS_PER_PAGE = 200`, `REDACT_INSIDE_EPS = 0.01`, `REDACT_MITER_DEFAULT = 10`, `REDACT_PATH_POINTS = 1_000_000`, `REDACT_SLOW_MS = 10_000`, `REDACT_PROGRESS_POLL_MS = 100`.
  - `redactions.ts`: `RedactOrigin = "drawn"`, `Redaction { readonly id: number; readonly rect: Box; readonly applied: boolean; readonly origin: RedactOrigin }`, `normalizeRect(b: Box): Box | null`(정렬·유한·최소 크기), `isRedaction(v: unknown): v is Redaction`, `redactionsOn(state, page): readonly Redaction[]`, `addRedaction(state, page, rect): { state: DocState; id: number } | null`(상한·최소 크기·정규화), `moveRedaction(state, page, id, rect): DocState`(적용된 영역은 그대로 돌려줌), `removeRedaction(state, page, id): DocState`, `markApplied(state, applied: Readonly<Record<PageId, readonly number[]>>): DocState`, `appliedOn(state, page): readonly Redaction[]`, `hasApplied(state): boolean`, `pendingCount(state): number`, `redactionsKept(state, pred): DocState["redactions"]`, `appliedKey(list): string`(적용된 것만, id·rect 를 0.001 격자로).
  - `redact-geometry.ts`: `boxesOverlap(a: Box, b: Box): boolean`(넓이 0 겹침 포함 — 닫힌 구간), `boxInside(inner: Box, outer: Box, eps?: number): boolean`, `segmentHitsBox(p: Point, q: Point, b: Box): boolean`, `boundsOf(points: readonly Point[]): Box`, `pageRectToUser(rect: Box, box: Box): Box`(상자 원점 더함), `userRectToPage(rect: Box, box: Box): Box`.
  - `redact-report.ts`: `RedactBlockReason`(D26 목록), `RedactCounts { glyphs; images; newImages; imagesKept; shapes; shapesCrossing; shadings; annots; altTexts }`(모두 number), `RedactAreaReport { id: number; blocked: RedactBlockReason | null; counts: RedactCounts }`, `RedactPageReport { page: PageId; areas: readonly RedactAreaReport[]; pageBlocked: RedactBlockReason | null; extrasRemoved: readonly ("Thumb" | "PieceInfo" | "Metadata")[] }`, `RedactPlanResult { pages: readonly RedactPageReport[] }`, `emptyCounts()`, `addCounts(a, b)`, `totalCounts(r: RedactPlanResult)`.
  - `DocState.redactions: Readonly<Record<PageId, readonly Redaction[]>>`.

- [ ] **Step 1: 실패 시험 — 기하**

`src/core/redact-geometry.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { boxesOverlap, boxInside, segmentHitsBox, boundsOf, pageRectToUser, userRectToPage } from "./redact-geometry.ts";

test("겹침은 닫힌 구간 — 변이 닿기만 해도 겹친다, 떨어지면 아니다", () => {
  assert.equal(boxesOverlap([0, 0, 10, 10], [10, 0, 20, 10]), true);
  assert.equal(boxesOverlap([0, 0, 10, 10], [10.001, 0, 20, 10]), false);
  assert.equal(boxesOverlap([5, 5, 5, 5], [0, 0, 10, 10]), true); // 점
});

test("안에 듦은 여유 eps 안에서", () => {
  assert.equal(boxInside([0, 0, 10, 10], [0, 0, 10, 10]), true);
  assert.equal(boxInside([-0.005, 0, 10, 10], [0, 0, 10, 10], 0.01), true);
  assert.equal(boxInside([-0.02, 0, 10, 10], [0, 0, 10, 10], 0.01), false);
});

test("선분 교차: 상자를 가로지르는 선분, 비껴가는 선분", () => {
  assert.equal(segmentHitsBox({ x: -5, y: 5 }, { x: 15, y: 5 }, [0, 0, 10, 10]), true);
  assert.equal(segmentHitsBox({ x: -5, y: 11 }, { x: 15, y: 11 }, [0, 0, 10, 10]), false);
  assert.equal(segmentHitsBox({ x: -5, y: -5 }, { x: 15, y: 15 }, [0, 0, 10, 10]), true); // 대각선
});

test("경계 상자와 상자 원점", () => {
  assert.deepEqual(boundsOf([{ x: 3, y: 9 }, { x: -1, y: 2 }, { x: 5, y: 4 }]), [-1, 2, 5, 9]);
  assert.deepEqual(pageRectToUser([10, 20, 30, 40], [100, 200, 712, 992]), [110, 220, 130, 240]);
  assert.deepEqual(userRectToPage([110, 220, 130, 240], [100, 200, 712, 992]), [10, 20, 30, 40]);
});
```

- [ ] **Step 2: 실패 확인** — `node --test src/core/redact-geometry.test.ts` → 모듈 없음으로 FAIL.

- [ ] **Step 3: 구현** — `redact-limits.ts`(Interfaces 의 값 그대로, 주석에 까닭 한 줄씩), `redact-geometry.ts`:

```ts
// 가리기 기하(스펙 6.1·6.4): 사각형은 [x0, y0, x1, y1](x0≤x1, y0≤y1). 겹침은 닫힌 구간 — 변만 닿아도 겹친다(더 지우는 쪽이 안전).
import type { Box, Point } from "./coords.ts";
import { REDACT_INSIDE_EPS } from "./redact-limits.ts";

export function boxesOverlap(a: Box, b: Box): boolean {
  return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

export function boxInside(inner: Box, outer: Box, eps: number = REDACT_INSIDE_EPS): boolean {
  return inner[0] >= outer[0] - eps && inner[1] >= outer[1] - eps && inner[2] <= outer[2] + eps && inner[3] <= outer[3] + eps;
}

/** 선분 pq 가 닫힌 상자 b 와 만나는가(리앙-바스키 자르기) */
export function segmentHitsBox(p: Point, q: Point, b: Box): boolean {
  let t0 = 0, t1 = 1;
  const dx = q.x - p.x, dy = q.y - p.y;
  const edges: readonly [number, number][] = [[-dx, p.x - b[0]], [dx, b[2] - p.x], [-dy, p.y - b[1]], [dy, b[3] - p.y]];
  for (const [pp, qq] of edges) {
    if (pp === 0) { if (qq < 0) return false; continue; }
    const r = qq / pp;
    if (pp < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
    else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return true;
}

export function boundsOf(points: readonly Point[]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of points) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  return [x0, y0, x1, y1];
}

/** 상자 원점 기준 쪽 공간 → 사용자 공간(상자 원점을 더함 — A 의 placeInPage 와 같은 규칙) */
export function pageRectToUser(rect: Box, box: Box): Box {
  return [rect[0] + box[0], rect[1] + box[1], rect[2] + box[0], rect[3] + box[1]];
}

export function userRectToPage(rect: Box, box: Box): Box {
  return [rect[0] - box[0], rect[1] - box[1], rect[2] - box[0], rect[3] - box[1]];
}
```

(`Box`·`Point` 의 실제 이름·자리는 `src/core/coords.ts` 에서 확인하고 쓴다. 상자 원점 규칙은 `image-matrix.ts` `placeInPage` 와 같은지 읽고 맞춘다 — 다르면 그쪽을 따른다.)

- [ ] **Step 4: 통과 확인** — `node --test src/core/redact-geometry.test.ts` PASS.

- [ ] **Step 5: 실패 시험 — 값과 상태**

`src/core/redactions.test.ts` 에 다음 경우(각각 하나의 `test`):
1. `createDocState` 직후 `redactions` 는 `{}`, `isPristine` true.
2. `addRedaction(state, p, [10, 10, 50, 30])` → id 1, `applied: false`, `origin: "drawn"`; 둘째는 id 2; id 1 을 지운 뒤 셋째는 id 3(남은 최댓값 2 + 1); id 2·3 이 남은 상태에서 3 을 지우고 더하면 3 — 시험은 "같은 상태 안에서 id 가 겹치지 않고 목록이 id 오름차순"을 단언한다(D1).
3. 거꾸로 준 사각형 `[50, 30, 10, 10]` 은 정렬되고, 너비 0.5pt 는 `null`(최소 1pt), `NaN` 은 `null`.
4. 쪽당 200개째 다음은 `null`.
5. `markApplied` 뒤 `isPristine` false, `appliedOn` 이 그 영역만, `pendingCount` 가 줄어듦; 적용하지 않은 영역만 있으면 `isPristine` true(약속 16-①·③ — 적용 전 영역은 파일을 바꾸지 않는다).
6. 적용된 영역에 `moveRedaction` 은 상태를 그대로 돌려준다(같은 객체).
7. `deletePages` 로 쪽을 지우면 그 쪽의 영역이 빠지고, `subsetState` 는 남은 쪽의 것만 남긴다(`page-ops` 시험에 더함).
8. `contentKey` 는 적용 전 영역을 더해도 같고, 적용하면 달라진다(`content-key` 시험에 더함).
9. `pageSketchable` 은 적용된 영역이 있는 쪽에서 false(`sketchable` 시험에 더함).
10. `isRedaction` 은 `rect` 성분이 유한하지 않거나 `origin` 이 다르면 false.

- [ ] **Step 6: 실패 확인** — 해당 시험들 FAIL.

- [ ] **Step 7: 구현** — `redactions.ts` 는 `image-edits.ts` 의 구조(쪽별 목록 연산, 빈 목록이면 키 삭제, 불변 갱신)를 그대로 따른다. `DocState` 에 필드·`DOC_STATE_KEYS`·`createDocState`(`redactions: {}`)·`isPristine`(적용된 영역이 있는 쪽이 하나라도 있으면 false — `isEmptyRecord` 가 아니라 `!hasApplied(state)` 로 본다: 적용 전 영역은 파일을 바꾸지 않는다), `page-ops.ts` 두 곳(`imageEditsKept` 옆에 `redactionsKept`), `content-key.ts`(`_r${appliedKey}` 를 덧붙임 — 적용된 것만), `sketchable.ts`(적용된 영역이 있는 쪽은 false), 키 세기 시험 다섯에 `redactions` 를 더한다. `redact-report.ts` 는 Interfaces 의 꼴과 `emptyCounts`·`addCounts`·`totalCounts`(합치기 시험 하나 — `redactions.test.ts` 에 함께).

- [ ] **Step 8: 통과 확인** — `npm test`, `npm run typecheck` 모두 통과.

- [ ] **Step 9: 커밋** — `git add` 이름으로, 메시지 「core: 가리기 값·수치·기하·상태 필드 — 5단계 B1 과제 1」.

---

### Task 2: 엔진 — 글자 판정 상자와 영역별 고르기

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 「개정 1」 절의 해당 항목 전문을 함께 읽는다):** **C1/D6′**(쪽에 bad 글자가 하나라도 있으면 `pageBlocked = "glyph-width"`), **I8**(`judgeOf(g, frame)`, 폼 안 글자는 폼 상자로), M10(시험 2 기대), M14(Files 에 `src/core/redact-limits.ts`).

**먼저 읽는다:** `src/engine/line-glyphs.ts`(`Glyph`·`ShowOp`·`PageRead`·`readGlyphs`), `src/engine/line-glyph-show.ts`(`emitGlyph`·`skipped`), `src/engine/line-glyph-state.ts`(`advance`·`frameOf`·`originOf`), `src/engine/line-glyph-box.ts`, `src/engine/line-ink.ts`(`glyphInk`), `src/engine/line-font.ts`(`LineFont`), `src/engine/line-font-simple.ts`(125행 부근 서술자), `src/engine/line-font-type0.ts`(105·122행), `src/engine/line-font-type3.ts`(64–68행 FontBBox), `src/engine/line-limits.ts`.

**Files:**
- Create: `src/engine/font-bbox.ts`, `src/engine/redact-glyphs.ts`
- Modify: `src/engine/line-font.ts`(`LineFont` 에 선택 필드 `bbox?: readonly [number, number, number, number]` — 글자 공간 천분율), 단순·Type0·Type3 글꼴 읽기에서 `readFontBBox` 를 불러 채움
- Test: `src/engine/font-bbox.test.ts`, `src/engine/redact-glyphs.test.ts`

**Interfaces:**
- Consumes: `Glyph`, `PageRead`, `readGlyphs`, `glyphInk`, `frameOf`, core `boxesOverlap`·`segmentHitsBox`·`boundsOf`.
- Produces:
  - `font-bbox.ts`: `readFontBBox(ctx: PDFContext, font: PDFDict): readonly [number, number, number, number] | null`(단순 = `/FontDescriptor /FontBBox`, Type0 = `/DescendantFonts[0]` 의 서술자, Type3 = `/FontBBox` 를 `/FontMatrix` 로 천분율로 — 4개 유한 수가 아니거나 넓이 0 이면 null).
  - `redact-glyphs.ts`: `GlyphJudge { readonly box: Box | null; readonly segment: readonly [Point, Point] }`(사용자 공간), `judgeOf(g: Glyph): GlyphJudge`(D5), `glyphHits(j: GlyphJudge, area: Box): boolean`, `GlyphPick { readonly remove: readonly number[] /* glyph k */; readonly blocked: RedactBlockReason | null; readonly count: number }`, `pickGlyphs(read: PageRead, areas: readonly { id: number; rect: Box }[]): { readonly pageBlocked: RedactBlockReason | null; readonly byArea: ReadonlyMap<number, GlyphPick> }`(D6 — `skipped > 0` 이면 `pageBlocked = "glyph-unknown"`; 영역마다 걸친 글자 중 하나라도 막는 조건이면 그 영역 `blocked`, 아니면 `remove` 에 그 글자들. 여러 영역에 걸친 글자는 각 영역에 셈하되 `remove` 합집합은 과제 5 가 만든다).

- [ ] **Step 1: 실패 시험** — `font-bbox.test.ts`: (1) 단순 글꼴 서술자 `/FontBBox [-50 -200 1000 900]` → 그 값; (2) Type0 자손의 서술자; (3) Type3 `/FontBBox [0 0 10 10] /FontMatrix [0.1 0 0 0.1 0 0]` → `[0, 0, 1000, 1000]`; (4) `/FontBBox [0 0 0 0]`·`[1 2 3]`·`[NaN …]` → null. `redact-glyphs.test.ts`(`line-docs.ts` 로 글꼴 있는 쪽을 만든다): (1) `BT /F1 10 Tf 100 700 Td (ABC) Tj ET` 에서 B 의 판정 상자만 걸치는 영역 → `remove` 가 B 의 k 하나; (2) 같은 글에 영역이 글자 위 0.9em 높이만 스치면 FontBBox 가 높은 글꼴(bbox 위 1000)에서는 걸리고 bbox 가 0.88em 보다 낮은 글꼴에서도 4단계 상자로 걸린다; (3) `Tz 0` 인 글자(넓이 0 상자)는 선분 교차로 판정; (4) `3 Tr` 보이지 않는 글자도 뺀다; (5) `0 Tf`(크기 0)가 걸치면 그 영역 `blocked = "glyph-zero-size"`, `5 Tr` 은 `"glyph-clip-mode"`, 세로 글꼴(Identity-V)은 `"glyph-vertical"`, 폭 없는 글자(`/Widths` 밖 코드, 기본폭 없음 — `bad`)는 `"glyph-width"`, 폼 안 글자는 `"glyph-in-form"`; (6) 모르는 글꼴 이름(`/F9` 자원 없음)의 찍기가 쪽에 있으면 영역 위치와 상관없이 `pageBlocked = "glyph-unknown"`; (7) 영역에 걸친 글자가 없으면 `count 0`, `blocked null`.

- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현** — `judgeOf` 는 `frameOf` 로 글자 좌표계를 얻어 세 상자(4단계: 진행 방향 [0, 전진], 수직 [−0.22, 0.88]·em; bbox: `font.bbox` 를 size/1000 배 — 없으면 [−0.25, 1.0]·em 세로·[0, 전진] 가로; 잉크: `glyphInk` 가 Box 를 주면)의 네 꼭짓점을 사용자 공간으로 옮겨 경계 상자 합집합. 넓이 0 상자는 빼고 모두 0 이면 `box: null`, `segment` 만. 수치(−0.22·0.88)는 `line-limits.ts` 의 `BOX_BELOW_EM`·`BOX_ABOVE_EM` 을 가져다 쓰고, bbox 없을 때의 −0.25·1.0 은 `redact-limits.ts` 에 `REDACT_BBOX_BELOW_EM = 0.25`·`REDACT_BBOX_ABOVE_EM = 1.0` 으로 더한다. `font-bbox.ts` 를 단순·Type0·Type3 읽기에서 불러 `LineFont.bbox` 를 채운다(4단계 결과·시험이 바뀌지 않는지 `npm test` 로 본다).
- [ ] **Step 4: 통과 확인** — 두 시험 + `npm test`·typecheck.
- [ ] **Step 5: 커밋** — 「엔진: 가리기 글자 판정 상자와 영역별 고르기 — 5단계 B1 과제 2」.

---

### Task 3: 엔진 — 찍기 다시 쓰기(남은 글자 자리 지키기)

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 「개정 1」 절의 해당 항목 전문을 함께 읽는다):** **I15**(Tz 0·크기 0 이면 숫자 없음, 숫자 늘 유한, 공백은 `font.isSpace(unit)`).

**먼저 읽는다:** `src/engine/text-show.ts`(`ShowString`·`ShowNumber`·`parseShow`·`hexString`), `src/engine/line-keep.ts`(`showPatches`·`convertPatches` — Tj→TJ 선례), `src/engine/line-patch.ts`(`Patch`·`applyPatches`), `src/engine/line-glyph-state.ts`(`advance`·`adjustment`), `src/engine/line-glyphs.ts`(`ShowOp` 의 `start`·`end`·`operand`·`pieces`, `Glyph` 의 `show`·`piece`·`offset`·`unit`).

**Files:**
- Create: `src/engine/redact-show.ts`
- Test: `src/engine/redact-show.test.ts`

**Interfaces:**
- Consumes: `PageRead`, `ShowOp`, `Glyph`, `Patch`, `hexString`, `advance`.
- Produces: `rewriteShows(content: Uint8Array, read: PageRead, remove: ReadonlySet<number> /* glyph k */): readonly Patch[] | "unrewritable"`(손댄 찍기마다 연산자 시작~끝을 덮는 패치 하나 — D7. 뺄 글자가 `show < 0`·`inForm` 이면 `"unrewritable"`; 과제 2 가 이미 막으므로 방어).

- [ ] **Step 1: 실패 시험** — `redact-show.test.ts`. 각 경우 패치를 적용한 쪽을 `readGlyphs` 로 다시 읽어 (a) 뺀 글자 코드가 없고 (b) 남은 글자 원점이 원래와 1e-6 안에서 같음을 단언한다:
  1. `(ABC) Tj` 에서 B → `[<41> n <43>] TJ`, C 원점 불변.
  2. `[(AB) -120 (CD)] TJ` 에서 B·C → 숫자 −120 과 B·C 전진이 합쳐진 하나의 숫자, D 원점 불변.
  3. `Tc 1 Tw 3` 상태에서 공백(코드 32)을 빼면 Tw 를 포함한 전진, 다른 코드는 Tw 를 넣지 않음.
  4. `Tz 50`(hScale 0.5)·크기 12 에서 원점 불변.
  5. 2바이트 코드(Type0 Identity-H)의 한 글자.
  6. `(AB) '` 에서 A → `T* [n <42>] TJ` 이고 줄 이동이 같음; `2 1 (AB) "` → `2 Tw 1 Tc T* [...] TJ`.
  7. 모든 글자를 빼면 `[n] TJ` 이고 그 뒤 찍기(`(Z) Tj`)의 원점이 불변.
  8. 문자열 안 이스케이프(`(a\)b) Tj`)·8진 이스케이프가 있어도 남은 코드가 정확(hex 로 다시 씀).
  9. 같은 쪽의 두 찍기에서 각각 한 글자씩 → 패치 둘, 겹치지 않음.
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현** — 찍기 하나의 글자를 `piece`·`offset` 차례로 걸으며 남은 코드는 hex 조각으로 모으고, 뺀 글자들의 전진(`advance(w, size, tc, tw, hScale, unit === 1 && code === 32)` — 실제 매개변수 이름은 `line-glyph-state.ts` 에서 확인)을 쌓아 다음 남은 코드나 원래 숫자를 만나면 `n = −Σ·1000/(size·hScale)` 로 내보낸다(원래 숫자와 이웃하면 더한다). 숫자 표기는 소수 넷째 자리 반올림 후 끝의 0 을 지운다 — 반올림 오차로 원점이 1e-3pt 넘게 어긋나지 않는지 시험 4 가 본다(넘으면 자릿수를 늘린다). `'`·`"` 는 연산자 앞에 줄 이동을 풀어 쓴다.
- [ ] **Step 4: 통과 확인** — 시험 + `npm test`·typecheck.
- [ ] **Step 5: 커밋** — 「엔진: 가리기 찍기 다시 쓰기 — 남은 글자 자리 지키기 — 5단계 B1 과제 3」.

---

### Task 4: 엔진 — 쪽 훑기(도형·셰이딩·그림·폼·인라인·표시된 내용)

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 「개정 1」 절의 해당 항목 전문을 함께 읽는다):** **I16/D29**(Pattern 색 공간 추적 — `ScanItem.paint`·`shading` 에 `pattern: "tiling" | "shading" | null`), M12(`pathStart`·`opStart`·`opEnd`), M6(`/OC` 태그 표시).

**먼저 읽는다:** `src/engine/content-tokens.ts`(`iterateContentOps` 의 `hooks.spans` — `{ op, operands, end, start, at }`, BI 는 범위 없음), `src/engine/image-draws.ts`(`imageDos` — CTM·inText 추적, 쪽 수준 그림 Do 판별), `src/engine/image-draw-clip.ts`(`ClipTracker`·`ClipDepthError`·`GsLookup`), `src/engine/line-glyph-ops.ts`(156행 `inlineDictMarked`·`beginMarked`), `src/engine/line-limits.ts`.

**Files:**
- Create: `src/engine/redact-path.ts`, `src/engine/redact-scan.ts`
- Test: `src/engine/redact-path.test.ts`, `src/engine/redact-scan.test.ts`

**Interfaces:**
- Produces:
  - `redact-path.ts`: `class PathBounds { move(p); line(p); curve(c1, c2, p); rect(x, y, w, h); close(); bounds(): Box | null; reset(); points: number }`(점은 이미 CTM 으로 옮긴 사용자 공간), `strokePad(lineWidth: number, miter: number, ctm: Matrix): number`(D8).
  - `redact-scan.ts`: 
    ```ts
    export type ScanItem =
      | { kind: "paint"; op: string; start: number; end: number; box: Box; stroke: boolean; clipping: boolean }
      | { kind: "shading"; start: number; end: number; clip: Box | null }
      | { kind: "image"; start: number; end: number; name: string; quad: readonly [Point, Point, Point, Point] }
      | { kind: "form"; start: number; end: number; name: string; box: Box }
      | { kind: "inline"; at: number; quad: readonly [Point, Point, Point, Point] }
      | { kind: "marked"; start: number; end: number; opStart: number; opEnd: number; props: MarkedProps };
    export type MarkedProps = { kind: "inline"; keys: readonly string[] } | { kind: "named"; name: string } | { kind: "none" };
    export function scanPage(ctx: PDFContext, content: Uint8Array, resources: PDFDict | undefined): readonly ScanItem[] | "unreadable";
    ```
    `marked` 의 `start`·`end` 는 BDC~EMC 묶음 전체 바이트, `opStart`·`opEnd` 는 BDC 연산자(피연산자 포함) 바이트. `image` 는 그 쪽 자원 `/XObject` 에서 `/Subtype /Image` 인 이름, `form` 은 `/Form`(`box` = `/BBox` 를 `/Matrix`·CTM 으로 옮긴 경계 상자, 없거나 깨졌으면 `[-Infinity, -Infinity, Infinity, Infinity]`). 글 객체(`BT…ET`) 안의 그림 Do 도 `image` 로 낸다(가리기는 지우기만 하므로 글 안이어도 된다). 깊이 초과·문법 오류·경로 점 한도 초과는 `"unreadable"`.

- [ ] **Step 1: 실패 시험** — `redact-path.test.ts`: 직선·`re`·곡선(조절점 포함 경계)·CTM 아래의 점, `strokePad(2, 10, 단위행렬)` = 10, 축척 2 CTM 이면 20. `redact-scan.test.ts`(`buildSynthetic`·`rawPdf` 로 쪽 내용 문자열을 만든다): (1) `10 10 20 20 re f` → paint box `[10,10,30,30]`; (2) `2 w 10 10 m 30 10 l S` → stroke 넓힘 포함 box; (3) `10 10 20 20 re W n` 다음 `/Sh0 sh` → shading clip `[10,10,30,30]`; (4) `q 50 0 0 40 100 100 cm /Im0 Do Q` → image quad; (5) 폼 `/Fm0 Do` 와 `/BBox [0 0 10 10] /Matrix [2 0 0 2 0 0]` 아래 `cm 1 0 0 1 5 5` → form box `[5,5,25,25]`; (6) `BI /W 1 /H 1 /BPC 8 /CS /G ID x EI` 를 `q 10 0 0 10 50 50 cm … Q` 안에서 → inline quad; (7) `/Span <</ActualText (x)>> BDC … EMC` 와 `/P /MC0 BDC … EMC` → marked 두 개(inline keys 에 ActualText, named MC0); (8) `W f`(클립+칠) → paint `clipping: true`; (9) q 깊이 300 → `"unreadable"`.
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현** — `iterateContentOps(bytes, { spans: true })` 로 한 번 걸으며 q/Q/cm(CTM 스택, 깊이 `Q_DEPTH_LIMIT`), `w`·`M`, 경로 구성, 칠하기(경계 상자 → item, `PathBounds.reset`), `W`/`W*` 보류, 클립 상자(`ClipTracker` 를 그대로 먹여 그 시점 사각 클립 상자를 얻는다 — 쓰는 법은 `image-draws.ts` 를 따라 한다), `Do`(자원 판별), `BI`(그 시점 CTM — 범위가 없으므로 `at` 은 BI 직전 연산자 끝 자리), `BDC`/`BMC`/`EMC` 스택을 추적한다. 50줄 넘는 분기 표는 연산자 → 처리 함수 표로 나눈다.
- [ ] **Step 4: 통과 확인.**
- [ ] **Step 5: 커밋** — 「엔진: 가리기 쪽 훑기 — 도형·셰이딩·그림·폼·인라인·표시된 내용 — 5단계 B1 과제 4」.

---

### Task 5: 엔진 — 한 쪽의 가리기 계획(`planPageRedaction`)

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 「개정 1」 절의 해당 항목 전문을 함께 읽는다):** **I5**(입력 `res: ResourceView`), **C1**(쪽 막음), **D29**(타일링 무늬 겹침 → 막음), M6(`/OC` 이름 속성 → 막음), M7(주석 /Rect 못 읽음·NoRotate), M11(`unrewritable` → `content-unreadable`).

**먼저 읽는다:** 과제 2~4 의 산출, `src/engine/line-resources.ts`(`resourceView` — 결과 문서 ctx 에서 글꼴 읽기), `src/engine/line-shelf.ts`(`annotRects`), `src/engine/image-edit-plan.ts`(그림 지우기 빈 바이트 패치 선례), `src/engine/line-keep.ts` `disjoint`, `src/engine/line-patch.ts` `composePatches`.

**Files:**
- Create: `src/engine/redact-page.ts`, `src/engine/redact-marked.ts`
- Test: `src/engine/redact-page.test.ts`, `src/engine/redact-marked.test.ts`

**Interfaces:**
- Produces:
  - `redact-marked.ts`: `altTextPatches(content: Uint8Array, items: readonly ScanItem[], touched: readonly [number, number][] /* 뺀 글자·지운 그림 바이트 범위 */): { readonly patches: readonly Patch[]; readonly renames: readonly { from: string; to: string; dropKeys: readonly string[] }[]; readonly count: number }`(D13).
  - `redact-page.ts`:
    ```ts
    export interface RedactArea { readonly id: number; readonly rect: Box /* 사용자 공간 */ }
    export interface RedactPagePlan {
      readonly report: Omit<RedactPageReport, "page" | "extrasRemoved">;
      readonly patches: readonly Patch[];            // 쪽 내용(이어 붙인 전체) 기준, 겹치지 않음 — 막힌 영역의 것은 없음
      readonly annots: readonly PDFRef[];            // 그 쪽 /Annots 에서 뺄 것
      readonly goneImageNames: readonly string[];    // 그 쪽 자원에서 더 그리지 않을 그림 이름(같은 이름의 다른 Do 가 남으면 빼지 않음)
      readonly propertyRenames: readonly { from: string; to: string; dropKeys: readonly string[] }[];
      readonly boxes: readonly Box[];                // 검은 상자(적용·막히지 않은 영역)
    }
    export function planPageRedaction(input: {
      ctx: PDFContext; content: Uint8Array; resources: PDFDict | undefined; annots: PDFArray | undefined;
      areas: readonly RedactArea[]; ownStart: number /* 3단계 개체 덧붙임이 시작하는 바이트 — 없으면 content.length */;
      fonts: FontReader /* resourceView 에 넘길 것 — 확인하고 쓴다 */;
    }): RedactPagePlan;
    ```
    차례: `readGlyphs` → `pickGlyphs` → `scanPage` → 영역마다 그림(D10)·폼·인라인(D11)·도형(D9) 판정 → 막힌 영역 확정(막힌 영역의 글자·그림·도형·주석은 아무것도 빼지 않는다 — 단 **다른 영역**이 같은 글자를 빼면 그 글자는 빠진다) → 남은 영역의 뺄 글자 합집합으로 `rewriteShows` → 그림 Do 빈 바이트 패치 → 칠하기 연산자 `n` 패치 → `sh` 지움 패치 → 대체 글 패치 → 주석 → 셈. 패치가 서로 겹치면(같은 찍기가 BDC 피연산자와 겹칠 수는 없다 — 방어) `content-unreadable` 로 쪽 전체 막음. 쪽 내용을 읽지 못하면(`readGlyphs` null·`scanPage` unreadable) `pageBlocked = "content-unreadable"`.

- [ ] **Step 1: 실패 시험** — `redact-page.test.ts`(합성 쪽 하나에 글·그림·도형·주석·대체 글을 모두 둔다). 경우마다 `planPageRedaction` 결과와, 패치를 적용해 다시 읽은 결과를 단언한다:
  1. 글자 둘과 다 덮은 그림 하나·안에 든 칠한 사각형 하나·걸친 선 하나·겹친 링크 주석 하나 → counts `{glyphs: 2, images: 1, shapes: 1, shapesCrossing: 1, annots: 1}`, 패치 적용 뒤 그 글자 코드 없음·그림 Do 없음·사각형 칠하기가 `n`.
  2. 그림에 반만 걸친 영역 → 그 영역 `blocked: "image-partial"`, 그 영역의 글자도 **빠지지 않음**, 검은 상자 없음.
  3. 같은 그림이지만 `ownStart` 뒤(3단계 덧붙임)에 있으면 걸쳐도 지움, `newImages: 1`.
  4. 폼 Do 의 상자가 영역과 겹침 → `blocked: "form"`; 인라인 그림 → `"inline-image"`.
  5. 막힌 영역 A 와 안 막힌 영역 B 가 같은 글자에 걸침 → B 때문에 그 글자는 빠짐, A 는 막힘으로 보고.
  6. `/Span <</ActualText (비밀)>> BDC (비밀) Tj EMC` 에서 그 글자를 빼면 ActualText 가 빠진 BDC, `altTexts: 1`; 이름 속성은 `propertyRenames` 하나.
  7. `W f` 경로가 영역 안 → `W n`(클립 남음), 검사: 그 뒤 그림이 여전히 클립됨(⑦).
  8. 쪽에 모르는 글꼴 찍기 → 모든 영역 `pageBlocked: "glyph-unknown"`, 패치 없음.
  9. 같은 이름 그림을 두 번 그리고 하나만 지움 → `goneImageNames` 에 그 이름 없음.
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현** — 위 차례. 50줄이 넘는 판정은 영역 판정 함수(`judgeArea`)와 패치 모으기 함수로 나눈다.
- [ ] **Step 4: 통과 확인.**
- [ ] **Step 5: 커밋** — 「엔진: 한 쪽의 가리기 계획 — 5단계 B1 과제 5」.

---

### Task 6: 엔진 — 저장·미리보기에 쓰기와 정리

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 「개정 1」 절의 해당 항목 전문을 함께 읽는다):** **I17 — 이 과제는 넷으로 나눠 따로 구현·검토·커밋한다**: **6a** 파이프라인 재배치(D4)·`pdf.flush()`·`rewritePipeline` 의 `redact` 인자(I6)·`requireNoRedactions`(I5)·**차례 동등 시험(I1)**; **6b** `redact-write.ts`·`redactTargets`(I3 — `pageEditTargets` 는 고치지 않음)·`ownStart`(I2)·저장 시험 1~3·5~8·10·UserUnit 2 쪽(M1)·대체 판 늘 빼기(M8); **6c** 딸린 것 정리 — `build-dependents.ts`·`build-structure.ts`·`build-structure-walk.ts`(I4·D12)·StructElem 대체 글(I13/D13′)·`dropXfa`(I14)·시험 4·9 + XFA·그림 OBJR 픽스처; **6d** 미리보기 두 길(copy 길 flush·로더 — M9)·`preview-redact` 시험. Files 보강 M14. 원장은 `Task 6a: complete` … `Task 6d: complete`.

**먼저 읽는다:** `src/engine/build.ts`(`rewritePipeline` 141–165행, `reencrypt`, `buildDocument`), `src/engine/page-edit-write.ts`(`writeAllPageEdits`·`settleDocs`), `src/engine/text-edit-write.ts`(`pageEditTargets`·`writePageEdits`·`dropUnreached`·`requireNoLineEdits`), `src/engine/build-pages.ts`(`ownLeaf`·`rebuildPages`), `src/engine/draw-objects.ts`(`writePageObjects`·`wrapAndAppend` 쓰는 곳), `src/engine/page-append.ts`(`wrapAndAppend`), `src/engine/draw-images.ts`(`ImageShelf`), `src/engine/page-content.ts`(`readPageContent`·`writePageContent`), `src/engine/image-edit-write.ts`(`attachImages`), `src/engine/image-edit-cleanup.ts`(`dropGoneImages`·`keptCount`), `src/engine/build-dependents.ts`(`settleDependents` 41행의 조건), `src/engine/build-forms.ts`(`pruneBaseFields`), `src/engine/build-annots.ts`(`settleAnnotPairs`), `src/engine/build-structure.ts`(`settleStructure`), `src/engine/build-sweep.ts`, `src/engine/page-preview.ts`(`previewByCopy`·`previewBySubset`·`buildPreview`), `src/engine/build-notices.ts`, `node_modules/@cantoo/pdf-lib/src/api/PDFDocument.ts`(1927행 `flush`).

**Files:**
- Create: `src/engine/redact-write.ts`
- Modify: `src/engine/build.ts`, `src/engine/page-preview.ts`, `src/engine/build-dependents.ts`, `src/engine/build-notices.ts`, `src/engine/protocol.ts`(오류 코드 `redact-blocked`·자세한 내용 꼴 — 확인하고 쓴다), `src/engine/text-edit-write.ts`(`pageEditTargets` 가 적용된 영역이 있는 쪽도 대상으로)
- Test: `src/engine/build-redact.test.ts`, `src/engine/preview-redact.test.ts`

**Interfaces:**
- Consumes: `planPageRedaction`, A 의 `attachImages`·`dropGoneImages`·`keptCount`, `wrapAndAppend`, `settleAnnotPairs`·`pruneBaseFields`·`settleStructure`.
- Produces:
  - `redact-write.ts`: `writeRedactions(pdf: PDFDocument, state: DocState, targets: readonly RedactTarget[], mode: "apply" | "report", progress?: (done: number) => void): RedactWriteResult` — `RedactTarget { page: PageId; leaf: PDFDict; ref: PDFRef; box: Box /* 쪽 상자 */; ownStart: number; areas: readonly RedactArea[] }`, `RedactWriteResult { reports: readonly RedactPageReport[]; removedAnnots: readonly PDFRef[]; goneImages: readonly PDFRef[] }`. `mode: "apply"` 에서 어떤 쪽의 **적용된** 영역이 막히면 `EngineError("redact-blocked", …, { pages: [...] })` 를 던진다(D17). `"report"` 는 던지지 않고 보고만 한다(과제 7 의 `redact-plan`).
  - `BuildNotice` 에 `"redactions"`(셈 합계 + 남은 그림 수) 와 `"redactions-pending"`(적용하지 않은 영역 수 — D3).
- 파이프라인(D4): `hasApplied(state)` 일 때만 — `writeAllPageEdits` 뒤·`rebuildPages` 뒤에 쪽마다 내용 길이를 기억(= `ownStart`)하고, `writeObjects` 를 그 자리로 앞당긴 뒤 `await pdf.flush()`(이 메서드가 공개이고 save 때 두 번 넣지 않는지 설치본에서 확인하고 쓴다 — 아니면 `ImageShelf.refNow`·글꼴 `embed()` 를 개체마다 부르는 길로) → `writeRedactions(…, "apply")` → `settleDependents`(가리기가 지운 주석이 있으면 `settleAnnotPairs`·`pruneBaseFields`·`settleStructure` 를 쪽 지우기가 없어도 부르게 조건을 넓힘, 지운 그림을 가리키는 OBJR 도 뺌 — D12) → 나머지 그대로. 적용된 영역이 없으면 차례·바이트가 지금과 같다(약속 16-①).

- [ ] **Step 1: 실패 시험** — `build-redact.test.ts`(합성 문서로 `buildDocument` 를 끝까지 돌린다):
  1. 적용 전 영역만 있는 상태 → 바이트가 영역 없는 상태와 같다.
  2. 글자 하나 영역 적용 → 결과를 pdf-lib 로 열어 그 쪽 내용(풀어서)에 그 글자 코드가 없고, PDF.js 추출(`pdfjs-strings.ts`)에 그 글이 없고, 다른 글자 원점 불변(`readGlyphs`), 검은 상자 화소(`rasterPage` 로 영역 가운데 화소가 검정).
  3. 다 덮은 그림 → 결과 파일에 원래 그림 스트림이 **수로** 하나 줄고(같은 해시 스트림 수 — A 넘김 교훈), 그 이름이 그 쪽 자원에 없다. 다른 쪽이 같은 그림을 그리면 남고 notice 에 `imagesKept: 1`.
  4. 링크·위젯 주석이 영역과 겹침 → 그 쪽 `/Annots` 에 없고, 위젯을 다 잃은 칸이 AcroForm `/Fields` 에 없다; 구조 트리의 그 OBJR 이 없다(`structDoc`).
  5. 쪽에 `/Thumb`·`/PieceInfo`·`/Metadata`, 지운 그림이 다른 쪽에도 그려지는 그림이면 그 그림 사전의 `/Alternates`·`/OPI`·`/Metadata` → 모두 없음(⑥). 원래 그 객체들의 바이트가 결과 어디에도 없음(`appearsAnywhere`).
  6. 3단계 글상자가 영역에 걸침 → 그 글자들이 빠짐(글상자 글꼴을 flush 로 먼저 넣었기 때문), 3단계 그림이 반만 걸침 → 통째로 지움.
  7. 4단계 줄 편집이 고친 줄이 영역에 걸침 → 고친 글자가 빠짐.
  8. A 의 그림 편집으로 옮긴 그림이 영역을 다 덮게 됨 → 지움.
  9. 적용된 영역이 폼에 걸쳐 막힘 → `buildDocument` 가 `redact-blocked` 로 거절.
  10. 암호 문서 → 같은 암호로 열리고 2 의 단언이 성립(`leak-search` 의 암호 인자).
  11. 적용된 영역이 없는 기존 개체 저장 시험들이 그대로 통과(전체 `npm test`).
  `preview-redact.test.ts`: subset 길과 copy 길(빈 쪽 + 3단계 글상자) 모두 미리보기 바이트의 쪽 내용에 그 글자가 없고 PDF.js 추출에 없다(⑩ 의 엔진 쪽).
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현** — `redact-write.ts`: 쪽마다 `readPageContent` → `planPageRedaction`(`fonts` 는 그 문서의 글꼴 읽기 — `resourceView` 쓰는 법은 `text-edit-write.ts` 를 따른다) → `writePageContent`(패치) → `/Properties` 복제 이름 바꾸기 → `wrapAndAppend` 로 검은 상자(false 면 그 쪽 영역 모두 `content-unbalanced`, apply 에서 적용된 영역이면 거절) → `/Annots` 사본에서 빼기 → 딸린 자료 빼기 → 그림 이름 정리(A 두 걸음) → 남은 그림의 대체 판 빼기. 쪽 하나 끝날 때 `progress(done)`.
- [ ] **Step 4: 통과 확인** — 두 시험 + `npm test`·typecheck.
- [ ] **Step 5: 커밋** — 「엔진: 가리기를 저장·미리보기에 쓰기와 주석·구조·그림 정리 — 5단계 B1 과제 6」.

---

### Task 7: 엔진 — `redact-plan` 요청(진행·취소)

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 「개정 1」 절의 해당 항목 전문을 함께 읽는다):** **I6**(`rewritePipeline` 의 `redact: { mode: "report" }`), **I7/D19′**(전체 쪽 차례로 계산 — 다른 쪽이 같은 그림을 그리는 픽스처), M5(요청에 `sourceId`).

**먼저 읽는다:** `src/engine/protocol.ts`(요청·응답 합집합, `LineGlyphsProgress` 61행, `EngineCancel` 263행), `src/engine/session.ts`(`runPreview` 210행, `checkTarget` 169행, line-glyphs 처리), `src/engine/client.ts`, `src/engine/engine-connection.ts`(`SOURCE_JOBS`·`LINE_JOBS`·`PASS_ON_POST` — A 과제 2 가 `image-draws` 를 넣은 자리), `src/engine/line-requests.ts`(line-glyphs 묻기 선례), `src/engine/image-requests.ts`, `src/engine/page-preview.ts`(`subsetSources`), 시험 가짜 셋(A 과제 2 가 고친 것 — `grep -rn "image-draws" src --include=*.test.ts`).

**Files:**
- Create: `src/engine/redact-requests.ts`
- Modify: `src/engine/protocol.ts`, `src/engine/session.ts`, `src/engine/client.ts`, `src/engine/engine-connection.ts`, 시험 가짜들, `src/engine/session.ts` 의 `checkTarget`(새 필드 `redactions` 의 꼴 검사 — `isRedaction`)
- Test: `src/engine/redact-requests.test.ts`

**Interfaces:**
- Produces:
  - 요청 `{ id; type: "redact-plan"; state: DocState; candidates: Readonly<Record<PageId, readonly number[]>>; assets: AssetPayload }` → 응답 `{ id; ok: true; type: "redact-plan"; result: RedactPlanResult }`. 진행 `{ type: "redact-plan-progress"; job: number }` → `{ next: number; total: number }`(total = 쪽 수 + 1). 취소는 기존 `EngineCancel`.
  - `EngineClient.redactPlan(state, candidates, assets, onProgress: (p: { next: number; total: number }) => void, signal: AbortSignal): Promise<RedactPlanResult>`(묻기 간격 `REDACT_PROGRESS_POLL_MS`).
  - 엔진 안: 상태에 `candidates` 를 적용된 것으로 친 상태를 만들고, 영역이 있는 쪽들만 subset 문서로 `rewritePipeline` 의 가리기 걸음까지 돌린 뒤 `writeRedactions(…, "report")` 의 보고를 낸다(바이트 저장 없음).

- [ ] **Step 1: 실패 시험** — (1) 영역 둘(하나는 막힘)인 두 쪽 문서 → 결과 쪽 둘, 막힌 영역 까닭, 셈이 과제 6 의 내려받기 notice 셈과 같다(같은 상태로 `buildDocument` 를 돌려 비교 — 스펙 6.3 같은 함수); (2) 진행 묻기가 0→total 로 줄지 않고 끝에 total; (3) 취소하면 `cancelled` 오류로 끝나고 다음 요청이 정상; (4) 깨진 `redactions`(rect 에 NaN)가 든 상태는 `checkTarget` 이 거절.
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: 통과 확인.**
- [ ] **Step 5: 커밋** — 「엔진: 가리기 계획 요청 — 진행·취소 — 5단계 B1 과제 7」.

---

### Task 8: 엔진·앱 — 가린 줄은 줄 편집·[모두 바꾸기] 대상에서 빼기

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 「개정 1」 절의 해당 항목 전문을 함께 읽는다):** **C2/D25′**(가린 줄 `text: ""`·캐시 열쇠에 `appliedKey`), **I11**(찾기 단계부터 빼고 셈하지 않음·고정 문구), **I12/D28**(적용 영역에 걸친 원래 그림 그리기를 `"redacted"` 로 막음 — `src/core/image-draw-info.ts`·`src/engine/image-draws.ts`·이미지 목록 요청이 적용 영역(쪽 공간)을 받음, 그림 목록 캐시 열쇠에도 `appliedKey`), M2(쪽 공간으로 보내고 엔진이 바꿈).

**먼저 읽는다:** `src/core/line-info.ts`(`LineBlock`·`LINE_BLOCKS` 11–13행, `LineInfo`), `docs/stage4-notes.md` 160–168행 「편집 값에 필드를 더할 때 고칠 곳」(새 까닭을 더할 때 고칠 곳), `src/engine/line-group.ts`(`blockOf` 190행), `src/engine/line-requests.ts`, `src/app/line-info-store.ts`(73–74행 imageEdits 싣기 선례), `src/app/replace-flow.ts`(157·221행), `src/ui/line-hit.ts`, `src/app/line-text.ts`(까닭 문구 — 확인하고 쓴다).

**Files:**
- Modify: `src/core/line-info.ts`, `src/engine/line-requests.ts`(line-info·line-replace 가 선택 필드 `redactions?: readonly Box[]`(사용자 공간, 적용된 것만)을 받아 판정 상자가 걸친 줄을 `"redacted"` 로 막음), `src/app/line-info-store.ts`, `src/app/replace-flow.ts`(건너뛴 수를 요약에), 까닭 문구
- Test: 엔진 `line-requests` 시험·앱 `line-info-store`·`replace-flow` 시험에 더함

- [ ] **Step 1: 실패 시험** — (1) 적용된 영역에 걸친 줄의 `LineInfo.block === "redacted"`, 걸치지 않은 줄은 그대로; (2) 적용 전 영역은 막지 않음; (3) [모두 바꾸기]가 그 줄을 건너뛰고 요약 셈 `redacted: 1`; (4) `LINE_BLOCKS` 의 모든 까닭에 문구가 있음(기존 검사가 있으면 그것이 잡는다).
- [ ] **Step 2~4**: 실패 확인 → 구현 → 통과(`npm test`·typecheck).
- [ ] **Step 5: 커밋** — 「엔진·앱: 가린 영역의 줄을 줄 편집·모두 바꾸기에서 빼기 — 5단계 B1 과제 8」.

---

### Task 9: 앱 — 가리기 사건·적용 흐름·내려받기 요약

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 「개정 1」 절의 해당 항목 전문을 함께 읽는다):** **I9**(적용 전 영역 경고를 앱이 상태에서 셈), **I10**(`appliedCounts` 기억과 내려받기 셈 비교), M4(막힘 기억 지우기), M16(복제 쪽 수), M14(Files).

**먼저 읽는다:** `src/app/app-store.ts`(사건 합집합·`ToolId` 203행), `src/app/app-reduce.ts`, `src/app/image-reduce.ts`(A 의 사건 선례), `src/app/image-edit-flow.ts`(판정 → 같은 차례의 commit, stale 검사 선례), `src/app/wire-app.ts`, `src/app/download-text.ts`(219행), `src/app/preview-flow.ts`, `src/engine/client.ts`(과제 7 의 `redactPlan`).

**Files:**
- Create: `src/app/redact-reduce.ts`, `src/app/redact-flow.ts`, `src/app/redact-text.ts`
- Modify: `src/app/app-store.ts`(사건·앱 기억 `redactUi: { blocked: Record<PageId, Record<number, RedactBlockReason>>; apply: ApplyState }`), `src/app/app-reduce.ts`, `src/app/wire-app.ts`, `src/app/download-text.ts`
- Test: `src/app/redact-reduce.test.ts`, `src/app/redact-flow.test.ts`, `download-text` 시험에 더함

**Interfaces:**
- Produces:
  - 사건: `redact-add { page, rect }`(이력), `redact-move { page, id, rect }`(이력, 적용된 것은 무시), `redact-remove { page, id }`(이력 — 적용된 것이면 "가리기를 되돌렸습니다" 알림), `redact-apply-start`·`redact-apply-progress { next, total }`·`redact-apply-result { result }`·`redact-apply-error { message }`·`redact-apply-cancel`, `redact-apply-commit { applied }`(이력 — `markApplied`).
  - `ApplyState = { kind: "idle" } | { kind: "planning"; expected: DocState; next: number; total: number; startedAt: number } | { kind: "review"; expected: DocState; result: RedactPlanResult } | { kind: "error"; message: string }`.
  - `startApply(deps)`: 적용 전 영역 전부를 `candidates` 로 `redactPlan` → review. review 에서 [적용]/[나머지 N개 적용]: `history.present === expected` 일 때만 막히지 않은 영역 id 로 `redact-apply-commit`, 막힌 것은 `redactUi.blocked` 에 까닭 기억. 문서가 바뀌었으면(stale) "문서가 바뀌어 다시 계산합니다" 후 다시 계획. 문서 교체·닫기면 조용히 버림(A 최종 검토 교훈 — 늦은 문구가 새 문서에 뜨지 않게).
  - `redact-text.ts`: `blockReasonText(r: RedactBlockReason): string`(D26 모두), `countsLines(c: RedactCounts): readonly string[]`, 확인 창 고정 문구(스펙 5.2 "적용한 뒤 내려받은 파일에서만 지워집니다. 이미 내려받은 파일에는 그대로 있습니다", 약속 밖 목록 — 스펙 6.4), 내려받기 요약 줄(D3·D15·D17).
- [ ] **Step 1: 실패 시험** — 리듀서: 각 사건의 상태 변화와 이력 기록 여부; 흐름: (1) 계획 성공 → review, commit 이 막히지 않은 영역만 applied; (2) 계획 중 다른 편집이 들어오면 commit 하지 않고 다시 계획; (3) 취소 → idle, 상태 불변; (4) 문서 교체 뒤 늦은 결과·오류는 버림; (5) 엔진 오류 → error + [다시 시도]. 내려받기 요약: 적용·적용 안 한 영역·남은 그림·`redact-blocked` 거절 문구.
- [ ] **Step 2~4**: 실패 확인 → 구현 → 통과.
- [ ] **Step 5: 커밋** — 「앱: 가리기 사건·적용 흐름·내려받기 요약 — 5단계 B1 과제 9」.

---

### Task 10: 화면 — 가린 쪽은 원본으로 돌아가지 않기(⑩)

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 「개정 1」 절의 해당 항목 전문을 함께 읽는다):** M14(`ThumbnailItem.tsx`·`draw-override.ts`), M18(`redact-blocked` 오류는 [까닭 보기], 썸네일 스켈레톤·실패).

**먼저 읽는다:** `src/viewer/resolve-draw.ts`(`resolveDrawSource` — 원본 쪽 대체), `src/ui/PageView.tsx`(88–91행 글자층), `src/viewer/find-search.ts`(`viewPageItems` 59행 — 미리보기 실패 시 원본 글 대체), `src/core/view-pages.ts`(`textKey`), `src/app/preview-flow.ts`, 미리보기 막대·쪽 스켈레톤 컴포넌트(`grep -rn "Skeleton" src/ui`).

**Files:**
- Modify: `src/viewer/resolve-draw.ts`, `src/ui/PageView.tsx`, `src/viewer/find-search.ts`, `src/core/view-pages.ts`(가린 쪽 여부를 쪽 보기 값에 — 확인하고 쓴다)
- Test: `resolve-draw`·`find-search`·`view-pages` 시험에 더함

- [ ] **Step 1: 실패 시험** — (1) 적용된 영역이 있는 쪽은 새 미리보기를 기다리는 동안 `resolveDrawSource` 가 원본 쪽·이전 **가리기 없는** 미리보기를 고르지 않고 "기다림"(스켈레톤)을 낸다(이전 미리보기가 같은 적용 영역을 담은 판이면 그것은 써도 된다 — content-key 로 판정); (2) 미리보기 실패 → "오류"(원본 아님); (3) 글자층은 그 쪽 미리보기에서만; (4) 찾기는 그 쪽 미리보기가 없으면 원본 글로 돌아가지 않고 건너뛰며 건너뛴 쪽 수를 돌려준다; (5) 가리기 없는 쪽은 지금 동작 그대로.
- [ ] **Step 2~4**: 실패 확인 → 구현(찾기의 건너뛴 쪽 알림 "가린 쪽 N개는 미리보기가 준비되면 찾습니다" — `redact-text.ts`) → 통과.
- [ ] **Step 5: 커밋** — 「화면: 가린 쪽은 원본 그림·글자층·찾기로 돌아가지 않기 — 5단계 B1 과제 10」.

---

### Task 11: 화면 — 「가리기」 도구·영역 층·늦게 불러오기

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 「개정 1」 절의 해당 항목 전문을 함께 읽는다):** **I17 — 둘로 나눈다**: **11a** 도구·`ToolId`·늦게 불러오기(`redact-chunk.ts`)·도구 단추 로딩 상태; **11b** 영역 층·끌기·키·「이 쪽의 가리기」·개체 놓기 알림(D17)·메모 흐림(M17). M14(Files). 원장은 `Task 11a/11b`.

**먼저 읽는다:** `src/ui/tool-meta.ts`(`TOOLS`), `src/app/app-store.ts`(`ToolId`·`STICKY_TOOLS`), `src/ui/tool-pointer.ts`(`ToolSession`·`ToolHandler`), `src/ui/shape-tool.ts`, `src/core/shape-draw.ts`(`drawnShape`·`clickedShape`), `src/core/mark-area.ts`, `src/ui/area-paint.ts`, A 의 `src/ui/ImageDrawLayer.tsx`·`image-gesture.ts`·`image-draw-keys.ts`(고르기·끌기·키보드 선례, `selectsOnFocus`), `src/ui/toolbar-button.ts`, `src/ui/useDelayGate.ts`, vite 의 동적 import 문서(context7 `vite` + 설치본 `node_modules/vite`).

**Files:**
- Create: `src/ui/redact-chunk.ts`, `src/ui/RedactLayer.tsx`, `src/ui/redact-gesture.ts`, `src/ui/redact-keys.ts`, `src/ui/RedactList.tsx`, 스타일 `src/ui/RedactLayer.css`
- Modify: `src/app/app-store.ts`(`ToolId` 에 `"redact"`), `src/ui/tool-meta.ts`, 쪽 층을 쌓는 곳(`PageView.tsx` — A 가 `ImageDrawLayer` 를 넣은 자리), 3단계 개체 놓기·옮기기 흐름(적용된 영역 안이면 알림 — D17, 문구는 `redact-text.ts`)
- Test: `src/ui/redact-gesture.test.ts`, `src/ui/redact-keys.test.ts`, `src/ui/redact-chunk.test.ts`

- [ ] **Step 1: 실패 시험** — 끌기 규칙: (1) 빈 자리 끌기 → `redact-add`(1pt 보다 작으면 없음), 회전된 쪽에서도 저장 사각형이 쪽 공간(D2); (2) 적용 전 영역 끌기 → 옮기기, 모서리 → 크기; 적용된 영역은 고르기만; (3) Delete → `redact-remove`, 화살표 1pt(Shift 10pt) 옮기기(적용 전만), 포커스가 그 영역일 때만(A 최종 검토 교훈); (4) `loadRedactUi()` 는 약속 하나를 기억하고, 실패하면 다음 부름에서 다시 시도; 불러오는 동안 도구 단추 `aria-disabled`.
- [ ] **Step 2~4**: 실패 확인 → 구현 → 통과. 화면: 빗금 상자(적용 전)·테두리(적용 뒤)·막힌 영역 작은 표시(까닭은 `title` 이 아니라 목록과 `aria-describedby` 로), 「이 쪽의 가리기」 목록(영역마다 "적용 전/적용됨/막힘 — 까닭", 키보드로 고르기), 도구 막대 [가리기 적용 (N)](적용 전 영역 수, 0 이면 막힘). 로딩 상태 GC7 첫 줄.
- [ ] **Step 5: 커밋** — 「화면: 가리기 도구·영역 층·늦게 불러오기 — 5단계 B1 과제 11」.

---

### Task 12: 화면 — [가리기 적용] 확인 창

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 「개정 1」 절의 해당 항목 전문을 함께 읽는다):** M16(복제 쪽 수 줄), M18(막힘 문구), M14(Files).

**먼저 읽는다:** `src/ui/ReplaceSummary.tsx`·`src/app/replace-progress.ts`(진행률 + [취소] 선례), `src/ui/ProgressBar.tsx`, `src/ui/Skeleton.tsx`, 기존 대화 상자 컴포넌트(`grep -rn "role=\"dialog\"" src/ui`), 과제 9 의 `ApplyState`·`redact-text.ts`.

**Files:**
- Create: `src/ui/RedactApplyDialog.tsx`, `src/ui/RedactApplyDialog.css`
- Modify: 늦게 불러오는 덩어리에 포함(`redact-chunk.ts`), 도구 막대 단추 연결
- Test: `src/ui/redact-apply-view.test.ts`(보이는 줄을 만드는 순수 함수를 따로 두고 시험 — `src/ui/redact-apply-view.ts`)

- [ ] **Step 1: 실패 시험** — 보기 함수: (1) planning → 진행률 값·`쪽 n/N`·셈 자리 스켈레톤 6줄·[취소]; 10초 지나면 문구; (2) review(막힘 없음) → 셈 줄들·고정 문구·약속 밖 목록·[적용]; (3) review(막힘 있음) → 막힌 영역 목록(쪽·까닭)·[나머지 N개 적용](N=0 이면 단추 없이 [닫기]); (4) error → 문구·[다시 시도]; (5) "다른 곳에도 그려져 파일에 남는 그림 N개"(N>0 일 때만).
- [ ] **Step 2~4**: 실패 확인 → 구현(모달 포커스 가두기·Esc = 취소·열릴 때 첫 단추에 포커스·닫히면 [가리기 적용] 단추로 포커스 돌림, `aria-busy`·`role=status`) → 통과.
- [ ] **Step 5: 커밋** — 「화면: 가리기 적용 확인 창 — 5단계 B1 과제 12」.

---

### Task 13: 검증 스크립트 `verify:redact`

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 「개정 1」 절의 해당 항목 전문을 함께 읽는다):** M13(변이 목록 보강), D19′(셈은 전체 차례).

**먼저 읽는다:** `scripts/verify-images.mjs`, `scripts/verify/image-child.mjs`·`image-criteria.mjs`·`image-checks.mjs`·`image-run.mjs`(A 의 꼴 — 자식 프로세스·판정·보고), `scripts/verify/common.mjs`(`CHILD_LIMITS`·`runWatched`), `scripts/verify/object-session.mjs`, `scripts/verify/poppler.mjs`, `scripts/verify/edit-checks.mjs`(26행 `poppler()`), `scripts/verify/edit-pixels.mjs`, `scripts/verify/line-checks-flow.mjs`(`pdfjsTexts`), `scripts/verify/glyph-mutations.mjs`·`glyph-mutation-list.mjs`(변이 선례), `src/engine/test-support/leak-search.ts`.

**Files:**
- Create: `scripts/verify-redact.mjs`, `scripts/verify/redact-child.mjs`, `scripts/verify/redact-criteria.mjs`, `scripts/verify/redact-checks.mjs`, `scripts/verify/redact-pick.mjs`, `scripts/verify/redact-mutations.mjs`, 시험 `scripts/verify/redact-criteria.test.mjs`
- Modify: `package.json` scripts 한 줄 `"verify:redact": "node scripts/verify-redact.mjs"`, `scripts/verify/object-session.mjs`(`redactPlan` 세션 메서드)

**기준(스펙 9.1 B1) — 문서마다:**
- 고르기(결정적, 앞 100쪽 — A 와 같은 상한·SKIP 까닭 규칙): 글이 있는 쪽의 줄 하나를 덮는 영역(줄 정보 상자), 쪽 수준 그림 하나를 다 덮는 영역(있으면), 쪽 가운데 50×50pt 영역. 쪽당 영역 셋까지, 문서당 쪽 여섯까지.
- ① 결과를 `readGlyphs` 로 다시 읽어 판정 상자가 적용 영역에 걸친 글자 0, 그 쪽 글자 수가 보고된 `glyphs` 만큼 정확히 줄어듦. ② `pdftotext -bbox` 와 PDF.js `getTextContent`(transform) 가 낸 글자 가운데 원점이 영역 안인 것 0, 영역의 글(공백 무시)이 그 쪽 추출에 없음. ③ 남은 글자 원점 0pt(`readGlyphs` 대조). ④ 영역 안 화소가 검정(두 그리개 — `pdftoppm`·PDF.js), (영역 ∪ 뺀 글자 판정 상자 ∪ 지운 그림·주석·도형 상자) 밖 화소 불변. ⑤ 다 덮은 그림: 다른 그리기가 없으면 같은 해시 스트림 수가 지운 수만큼 줄고 남은 수 0, 있으면 그대로 + `imagesKept ≥ 1`(A 넘김 교훈 — 수로 판정, 양성 대조는 가리기 없는 저장). ⑧ 막힌 영역의 셈과 까닭을 보고서에 기록(문서·까닭별 비율). 막힌 영역은 FAIL 이 아니라 기록 — 다만 막힘 영역의 쪽은 가리기 없는 저장과 바이트가 아니라 **그 쪽 내용이 같음**을 본다(조용히 일부만 지우지 않았는지).
- ⑥⑦⑨⑩ 은 합성 fixture 로(코퍼스에 없다): ⑥ 과제 6 시험 5, ⑦ 과제 5 시험 7, ⑩ 과제 6 `preview-redact` + 과제 10. ⑨ `redact-mutations.mjs`: 엔진 소스를 하나씩 바꿔(뺄 글자 하나 남기기·그림 이름 정리 빼기·`/Thumb` 남기기·대체 글 남기기·주석 남기기·`n` 대신 그대로 두기·보정 숫자 부호 뒤집기) 가리기 시험(`build-redact`·`redact-page`·`redact-show`)을 돌려 **모두 실패**하는지 보고 되돌린다(`glyph-mutations.mjs` 꼴 — 작업 트리를 더럽힌 채 끝나지 않게 `finally` 로 되돌림 확인).
- 성능(9.2 — 기록): 쪽마다 `redact-plan` 시간(중앙값·최대, 그림 다시 쓰기 없는 쪽 500ms 목표), 가린 쪽 미리보기 시간(300ms).

- [ ] **Step 1: 실패 시험** — `redact-criteria.test.mjs`: 기준 함수마다 PASS 경우와 FAIL 경우(뺄 글자가 남은 결과, 원점이 0.01pt 움직인 결과, 영역 밖 화소 하나 바뀐 결과, 해시 스트림 수가 그대로인 결과, `--only` 불일치 종료 2).
- [ ] **Step 2~4**: 실패 확인 → 구현 → 통과. 작은 실행: `caffeinate -i npm run verify:redact -- --only=kdi-leaflet-kr-2026.pdf,arxiv-1706.03762.pdf` 혼자. 변이: `node scripts/verify/redact-mutations.mjs` 혼자 — 모두 잡힘.
- [ ] **Step 5: 커밋** — 「검증: 가리기 기준 verify:redact — 5단계 B1 과제 13」.

---

### Task 14: 전체 검증·사람 확인 목록·문서

**개정 1 반영(이 목록이 아래 본문보다 앞선다 — 「개정 1」 절의 해당 항목 전문을 함께 읽는다):** M15(스펙 11장 목록 보강), M9(copy 미리보기 잔여 바이트를 노트 「알고 둔 위험」에).

**Files:**
- Create: `docs/verification/stage5b1.md`(`docs/verification/stage5a.md` 꼴)
- Modify: `docs/stage5-notes.md`(「5단계 B1 을 마치며 — B2 에 넘길 것」), `README.md`(기능 목록 한 줄), 스펙 11장(묶음 B1 항목 — 이 계획의 D 가운데 스펙 글과 다른 것: D3·D10 의 새 그림·D17·D18·D23 등)

- [ ] **Step 1** — 한 번에 하나씩 `caffeinate -i` 아래(먼저 `pgrep` 확인), 명령·시간·최대 RSS(`/usr/bin/time -l`)·결과 기록: `npm test`, `npm run typecheck`, `npm run build`(첫 화면 JS 바이트 — A 기록 1,284,953B 와 비교, 가리기 덩어리가 따로 나왔는지), `npm run verify:redact`, `npm run verify:images`, `npm run verify`, `npm run verify:objects`, `npm run verify:lines`, `npm run perf:stage4`. 실제 FAIL 이 나오면 멈추고 보고(제품 코드를 이 과제에서 고치지 않는다).
- [ ] **Step 2** — 실제 Chrome(자기 탭, 포트 5183): 공개 표본 하나로 영역 그리기(끌기·키보드) → [가리기 적용] → 확인 창(진행률·셈·막힘) → 적용 → 검은 상자·글자층에서 그 글을 고를 수 없음·찾기에 안 잡힘 → 내려받기 → 실행 취소. 스크린샷 `verification-out/stage5b1/`.
- [ ] **Step 3** — 문서: 검증 기록(6절 사람 확인 — 스펙 9.3 B 와 A·4단계 남은 것, 결과 칸 비움), 노트, README, 스펙 11장.
- [ ] **Step 4** — `npm test`·typecheck → 커밋 「문서: 5단계 B1 검증 기록과 넘길 것 — 5단계 B1 과제 14」.

## 의존 순서

1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 12 → 13 → 14. (8 은 7 뒤 아무 때나 되지만 차례대로.)

## 스펙 덮개 확인(계획 작성자)

- 2.1 B1 줄: 글자(과제 2·3·5), 다 덮은 그림(5·6), 칠한 도형(4·5), 주석(5·6), 축소 그림·개인 자료(6), 검은 상자(6), 막음(2·5·6).
- 3.1 열쇠·값(1), 3.2 마지막 걸음·공유는 사본(6 — D4), 3.3 표시 바깥(11).
- 5.2 화면: 도구·빗금·옮기기·크기·지우기(11), 확인 창 셈·막힘·문구(12·9), 검은 상자·이력·줄 제외(9·8), 개체 알림(11).
- 5.5 가리기 줄: 늦은 덩어리(11), 확인 창 진행률·스켈레톤(12), 내려받기 걸음(D18 — 스펙과 다름, 14 가 11장에).
- 6.1-1~7(2·3·4·5·6), 6.2 B1 열(2·5·6 — D6·D10·D11), 6.3 같은 함수·가린 화면(6·7·10), 6.4 약속(13 의 기준).
- 9.1 B1 ①~⑩(13 — ⑥⑦⑨⑩ 은 fixture·변이), 9.2 가리기(13), 9.3 B(14).
- 10-7·8·10·11·12(D5~D17).
