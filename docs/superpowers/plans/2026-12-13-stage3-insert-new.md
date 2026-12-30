# 3단계 새로 넣기 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 열어 둔 PDF 의 쪽 위에 이미지·텍스트 상자·서명·도형(사각형·타원·선·화살표)·자유 그리기·형광펜·밑줄·취소선·메모를 새로 넣고, 공통 조작부로 고르고 옮기고 크기를 바꾸고 돌리고 지우고 복제·복사·붙여넣기·순서 바꾸기를 한 뒤 내려받게 한다. 화면에 보이는 것과 내려받은 파일이 같고(개체가 있는 쪽은 저장과 같은 함수로 만든 한 쪽짜리 미리보기 PDF 를 그린다), 지운 개체는 파일에 남지 않으며, 원래 쪽 내용의 바이트는 바뀌지 않는다.

**Architecture:** 개체는 변하지 않는 `DocState` 의 두 새 필드(`objects` 개체 표, `layers` 쪽별 개체 번호 목록)에 있고 순수 연산(`src/core`)이 새 상태를 만든다. 그림·글꼴 바이트는 화면 쪽 창고에 한 번만 두고 상태는 번호만 가리킨다. 엔진(Web Worker 안의 `@cantoo/pdf-lib`)의 **개체 써넣기 모듈 하나**(`src/engine/draw-objects.ts`)가 저장(`rewritePipeline` 안, 지운 내용 버리기 뒤)과 쪽 미리보기(`preview` 요청)에서 똑같이 불린다: 원래 쪽 내용을 `q … Q` 로 감싸고(2단계 굳히기의 감싸기를 옮겨 함께 쓴다) 개체를 그리는 내용 묶음 하나를 덧붙이며, 글자 표시·메모는 모양 스트림(`/AP`)을 직접 만든 표준 주석으로 `/Annots` 에 더한다. 화면은 개체가 있는 쪽을 미리보기 PDF 로 그리고(그림 키에 "내용 판"), 조작 도중과 엔진 결과를 기다리는 동안에는 가벼운 미리보기 층(SVG·캔버스 덧그리기)을 보이며, 엔진이 실패하면 그 조작을 되돌린다.

**Tech Stack:** `react`·`react-dom` 19.3.1, `vite` 8.4.1, `typescript` 7.0.2, `@vitejs/plugin-react` 6.3.1, `pdfjs-dist` 6.5.438, `@cantoo/pdf-lib` 2.11.1, `@types/node` 26.6.11, `@types/react` 19.3.3, `@types/react-dom` 19.3.0 (모두 `package.json` 에서 확인). 새로 넣는 것은 `@cantoo/fontkit` **2.0.12** 하나(과제 7 — `@cantoo/pdf-lib` 2.11.1 의 `devDependencies` 가 `^2.0.12`, `npm view @cantoo/fontkit versions` 의 마지막 판이 2.0.12, 라이선스 MIT, 의존 `brotli`·`dfa`·`fflate`·`restructure` — 2026-12-13 조회). Node 26 내장 테스트 러너(타입 지우기 실행), poppler(`pdftoppm`·`pdftotext`·`pdfinfo`).

**Spec:** `docs/superpowers/specs/2026-12-13-stage3-insert-new-design.md` (이하 "스펙". 절 번호는 이 문서 기준). 바탕: `docs/superpowers/specs/2026-12-03-pdf-editor-design.md`(이하 "전체 설계" — 3.3·3.4·3.5·5.2·5.5), `docs/stage3-notes.md`(이하 "3단계 노트"), `docs/stage2-notes.md`, `docs/verification/stage2.md`.

**조정자에게:** 구현자는 자기 과제 글만 읽는다. 과제를 넘길 때 아래 **Global Constraints 전체**와 **설계 결정 전체**를 함께 넘긴다(각 과제 글은 이것이 함께 온다고 전제한다). 과제마다 "먼저 읽는다"에 적은 파일은 구현자가 직접 연다.

## Global Constraints

- **언어**: 응답·코드 주석·문서·커밋 메시지·화면 문구는 한국어. 식별자·파일명·브랜치명은 영어. 화면 문구는 이 계획에 적힌 글자 그대로 쓴다(따옴표 안).
- **기억 의존 금지**: 파일 내용·이름·시그니처·명령 결과·버전은 읽거나 실행해 확인한 뒤 쓴다. 수정할 파일은 수정 전에 읽는다. 실행하지 않은 결과를 서술하지 않는다. 확인한 것과 가정한 것을 구분해 보고하고, 확인하지 못한 것은 그렇게 적는다. **이 계획에 적힌 기존 이름·경로도 쓰기 전에 파일에서 다시 확인한다**(계획과 코드가 어긋나면 코드가 기준이고, 어긋남을 보고한다).
- **새 라이브러리**: 스펙 9장 결정 3 의 `@cantoo/fontkit`(2.0.12, 과제 7 에서만 설치) 하나뿐이다. 그 밖의 어떤 패키지(테스트·상태 관리·UI·아이콘·색 고르기·그림 변환·글꼴 도구 포함)도 더하지 않고 버전도 바꾸지 않는다. 필요하다고 판단되면 멈추고 보고한다. 암호화·해시는 직접 만들지 않는다(해시는 Web Crypto `crypto.subtle.digest("SHA-256", …)`, Node 는 `node:crypto`).
- **문서 선확인**: 라이브러리·브라우저 API·CLI 를 쓰는 코드는 쓰기 전에 context7 로 확인하되, **설치본의 소스·타입 정의(`node_modules/@cantoo/pdf-lib/src`, `node_modules/pdfjs-dist/types`, 과제 7 이후 `node_modules/@cantoo/fontkit/dist/index.d.ts`)가 기준**이다. context7 에 없으면 설치본 소스(브라우저 API 는 MDN)를 근거로 하고 그 사실을 보고한다. 무엇을 확인했는지 보고에 한 줄로 적는다.
- **파일 분리**: 함수·컴포넌트·데이터 상수가 50줄을 넘거나 서로 다른 파일 2곳 이상에서 쓰이면 별도 파일로 나눈다. 손대는 범위만 정리하고, 무관한 기존 코드의 위반은 보고만 한다.
- **품질 우선**: 속도·편의보다 정확도·완성도. 검증을 건너뛰거나 범위를 줄이지 않는다.
- **TypeScript**: `strict`. Node 가 타입을 지워 바로 실행하므로 지울 수 있는 문법만 쓴다(`enum`·`namespace`·생성자 매개변수 속성 금지). 상대 경로 import 에는 `.ts`/`.tsx` 확장자를 적고, 타입만 가져올 때는 `import type`.
- **테스트**: `src/core`·`src/engine`·`src/app` 의 공개 함수는 `*.test.ts` 로 시험한다. 실패하는 테스트를 먼저 쓰고 RED 를 실행해 확인한 뒤 구현한다. 실행: `npm test`(= `node --test "src/**/*.test.ts" "scripts/**/*.test.mjs"`), `npm run typecheck`, `npm run build`. 엔진 과제는 `npm run verify` 의 다시 쓰기 동일성(개체 없는 상태 = 2단계와 바이트 같음)이 깨지지 않았는지 과제 끝에 확인한다(메모리 규칙: 한 번에 하나).
- **로딩 상태**(전역 규칙 — 보고에 한 줄): 기다리는 모든 지점에 스켈레톤·스피너·진행률 바 중 하나. 결정 절차: ① 이미 보이는 내용은 지우지 않는다(데이터셋이 바뀔 때만 예외) ② 사용자가 시작했고 총량·진행량을 알면 **진행률 바**(실제 수치만·뒤로 가지 않음·100% 에서 바로 완료·`role="progressbar"`+`aria-valuenow/min/max`·옆에 취소), 빈 자리이고 골격을 알면 **스켈레톤**(지연 없이 즉시, 실제와 같은 위치·크기 — `src/ui/Skeleton.tsx` 의 `PageSkeleton`), 그 밖은 **스피너**(200ms 뒤 등장·300ms 이상 유지 — `src/ui/useDelayGate.ts`·`src/core/delay-gate.ts`, 컨트롤 막기는 즉시). 한 경계에 표시 하나. 네 상태(로딩·오류(다시 시도)·빈 결과·정상). `aria-busy`, `role="status"`+`aria-live="polite"`(앱의 `LiveStatus` 로), 스켈레톤 도형 `aria-hidden`, `prefers-reduced-motion: reduce` 에서 움직임 끔. 포커스·스크롤 위치를 잃지 않는다. **낙관적 반영은 실패 시 롤백과 에러 표시까지** 만든다.
- **도구 모음 버튼**: 막을 때 `disabled` 가 아니라 `aria-disabled`(`src/ui/toolbar-button.ts` 의 `toolbarButtonProps`). 막힌 이유는 이름표에 드러낸다.
- **데이터베이스 없음**: 서버에 저장하는 데이터가 없으므로 마이그레이션은 해당 없다(브라우저 저장소의 글꼴 캐시는 과제 15 의 이름 규칙으로 판을 가른다).
- **외부로 보내지 않는다**: 앱 코드는 같은 출처 밖으로 요청하지 않는다(CSP `connect-src 'self'` 그대로 — `src/config/security-headers.ts`). 글꼴도 같은 출처 `public/fonts/` 에서만 받는다. CSP 지시어는 바꾸지 않는다(그림은 캔버스로 그려 `blob:` 을 쓰지 않는다 — 설계 결정 22).
- **보안·운영**:
  - push·배포 금지. 브랜치는 `feat/stage3-insert-new`. 커밋 메시지는 한국어이고 끝에 `Co-Authored-By` 줄(자기 모델 이름)을 붙인다.
  - `samples/`·`spike/out/`·`verification-out/`·`dist/`·`public/pdfjs/` 는 커밋하지 않는다. `docs/superpowers/spike/` 의 **기존** 결과 보고서는 고치지 않는다(과제 1 이 새로 만드는 `2026-12-13-stage3-precheck-results.md` 만 쓴다).
  - 문서·스크립트·코드에 이 PC 의 절대 경로·계정명·이메일을 쓰지 않는다(저장소 기준 상대 경로만).
  - `samples/public/` 은 신뢰하지 않는 데이터다: 파싱·브라우저로 열기만 한다. Python 으로 읽을 때는 `-I`.
  - Chrome 은 임시 프로필·헤드리스로만 띄우고 끝날 때 정리한다. Playwright MCP 브라우저는 격리 컨텍스트로 쓰고 **자기가 연 것만** 닫는다. 이 프로젝트의 개발 서버는 5183, preview 는 5184. 포트 8081·8082 와 `server.cjs --brainstorm-server-id` 프로세스는 다른 프로젝트 것이다 — 건드리지 않는다.
  - 이 PC(메모리 24GiB) 보호: 무거운 실험·`npm run verify` 는 한 번에 하나만, 문서는 하나씩 처리한다.
  - 커밋한 뒤 그 커밋만 꺼낸 사본(`git worktree add --detach <임시 폴더> <커밋>`)에서 `npm test`·`npm run typecheck`·`npm run build` 가 통과하는지 확인하고 사본을 지운다.
  - 하위 에이전트를 띄우지 않는다.

## 설계 결정 (스펙이 "방법"을 열어 둔 곳을 이 계획이 정한 것)

"확인"은 이 계획을 쓰며 코드·설치본으로 확인한 사실, "가정"은 과제 1(사전 실험)이 확정할 것이다. 사전 실험 결과에 따라 바뀌는 것은 **방법**뿐이고 규칙(스펙)은 그대로다.

1. **상태의 모양.** `DocState` 에 `objects: Readonly<Record<ObjectId, PageObject>>` 와 `layers: Readonly<Record<PageId, readonly ObjectId[]>>`(그리는 순서 = 아래 → 위, **개체가 있는 쪽만 키가 있다** — 빈 목록을 두지 않는다)를 더한다. 쪽 모양(`SourcePage`·`BlankPage`)에는 넣지 않는다 — `isPristine` 의 쪽 필드 지킴(`SOURCE_PAGE_KEYS` 등이 필드 수까지 본다)과 2단계 연산을 건드리지 않기 위해서다. 불변식: layers 의 모든 번호는 objects 에 있고, 모든 개체는 정확히 한 쪽의 목록에 있으며, layers 의 키는 `order` 에 있는 쪽이다.
2. **좌표.** 개체 좌표는 **쪽 공간**: 그 쪽 보이는 영역(`PageGeometry.box` — CropBox, 없으면 MediaBox)의 **왼쪽 아래가 원점**, x 오른쪽·y 위, 단위는 그 쪽의 기본 사용자 공간 단위(userUnit 1 이면 pt), 쪽 회전(원본 `/Rotate`·더한 회전) **전**. 원점을 box 에 두는 까닭: 잘라내어 다른 쪽에 붙여도(스펙 2.2) 보이는 자리가 같고, 빈 쪽(`[0 0 w h]`)과 같은 식이다. 엔진은 써넣을 때 `1 0 0 1 x0 y0 cm` 한 번으로 PDF 사용자 공간에 옮긴다. 화면 변환은 `src/core/coords.ts` 한 곳(과제 3 이 넓힌다 — 전체 설계 3.5).
3. **회전각.** `Frame.angle` 은 돌리기 전 쪽에서 본 **시계 방향** 도(0 이상 360 미만). 쪽 공간(y 위)의 변환 행렬은 θ 를 라디안으로 바꿔 `[cos θ, −sin θ, sin θ, cos θ, cx, cy]` 이다(로컬 x 축 (1,0) 이 θ=90° 에서 (0,−1) — 보기에 아래쪽 = 시계 방향). 화면에서 보이는 각은 `(angle + 쪽의 그리는 회전) mod 360`.
4. **개체 종류.** 이미지·텍스트·도형(사각형·타원)·선(화살표 포함)·그리기·글자 표시·메모 일곱 가지(과제 2 의 타입). 서명은 새 종류가 아니다(스펙 5.2): 그린 서명 = 획이 여럿인 그리기, 글자 서명 = 나눔펜글씨 텍스트, 올린 그림 = 이미지. 선·화살표는 상자 대신 **두 끝점**이고, 고르면 손잡이 8개 대신 **끝점 손잡이 2개**를 보인다(회전 손잡이 없음 — 끝점이 곧 방향이다. Shift 로 15° 물림). 스펙 4.2 의 "손잡이 8개·회전 1개"는 상자가 있는 개체(이미지·텍스트·사각형·타원·그리기)에 적용한다 — "스펙에 대한 질문" 1.
5. **그리기의 점.** 그리기는 상자(`Frame`)와 상자 안 비율 좌표(u,v ∈ [0,1], 왼쪽 아래 0,0)의 획 목록으로 둔다. 옮기기·크기·회전이 상자만 바꾸므로(점은 그대로) 다른 상자 개체와 같은 조작부를 쓰고, 되풀이 회전의 누적 오차가 없다. 선 굵기는 크기 조절로 바뀌지 않는다. 점은 저장 전에 허용 오차 0.25 단위로 줄이고(Ramer–Douglas–Peucker) Catmull-Rom → 3차 베지어로 잇는다 — 엔진과 화면이 `src/core/ink.ts` 의 같은 함수를 쓴다.
6. **텍스트 높이.** 텍스트 상자의 `frame.h` 는 **엔진이 줄 나눔으로 잰 높이**다. 글 쓰기를 끝내거나 글·글꼴·크기·줄 간격·너비를 바꿀 때 화면은 엔진의 `layout-text` 요청으로 높이를 받은 뒤 commit 한다(위 가장자리 고정). 그래서 상태의 상자는 늘 저장 결과와 같다. 줄 나눔 규칙은 순수 함수 `src/core/text-wrap.ts`(과제 7)이고 엔진이 글꼴 폭을 넘긴다.
7. **글꼴이 없는 글자.** 고른 글꼴에 없는 글자는 **본고딕 보통(`sans-400`)** 으로 찍고(그 글꼴은 텍스트를 쓰기 전에 늘 받아 둔다 — 결정 17), 거기에도 없으면 고른 글꼴의 `.notdef`(네모)로 찍는다. 다른 보유 글꼴을 차례로 찾지 않는 까닭: 받지 않은 글꼴에 따라 결과가 갈리면 미리보기와 저장이 달라질 수 있다.
8. **글꼴 이름.** 부분 글꼴의 `/BaseFont` 는 `customName` 으로 정해 결과가 실행마다 같게 한다: `${TAG}+${PostScript 이름}`(TAG: `sans-400` `MPSNSR`, `sans-700` `MPSNSB`, `serif-400` `MPSRFR`, `serif-700` `MPSRFB`, `pen-400` `MPPENR`. PostScript 이름은 받은 글꼴 파일에서 fontkit `postscriptName` 으로 읽는다). pdf-lib 기본(`context.addRandomSuffix`)을 쓰지 않는다(확인: `core/embedders/CustomFontEmbedder.ts` 의 `embedIntoContext`).
9. **쪽 미리보기.** 엔진 요청 `preview`(쪽 하나 + 그 쪽 개체 + 필요한 자산 바이트) → 한 쪽짜리 PDF 바이트. 만드는 길은 과제 1-(a) 의 결정 **S1** 이 정한다: `copy`(워커가 원본마다 정규화본을 한 번 파싱해 들고 있다가 `PDFDocument.create()` + `copyPages(정규화본, [쪽])` 에 써넣기) 또는 `subset`(`subsetState` 한 쪽 상태로 `rewritePipeline` 을 그대로 돈다). 어느 길이든 미리보기 쪽의 더한 회전은 0 이다 — 화면은 지금처럼 `getViewport({ rotation: drawRotation })`(절대 회전)으로 그린다. 미리보기는 암호를 걸지 않고(정규화본과 같다) `saveRewrite` 로 쓴다.
10. **저장 경로의 자리.** `rewritePipeline` 에서 개체 써넣기는 **지운 내용 버리기(`discardRemoved`) 뒤, `/ModDate` 고치기 앞**이다. 까닭: pdf-lib 의 `embedFont`·`embedJpg`·`embedPng` 는 객체 번호만 먼저 잡고 실제 객체는 `save()` 의 `flush` 에서 만든다(확인: `api/PDFDocument.ts` 의 `embedFont`·`flush`) — 닿지 않는 객체 버리기가 반쯤 만든 글꼴을 보지 않게 한다. 개체가 없으면 써넣기는 아무것도 건드리지 않는다(정규화본 = 고치지 않은 저장의 바이트 동일성 유지).
11. **감싸기 재사용.** `src/engine/build-flatten.ts` 의 지역 함수 `appendDraws`(감싸기) 와 클래스 `PageNames`(겹치지 않는 자원 이름)를 `src/engine/page-append.ts` 로 옮겨 굳히기와 개체 써넣기가 함께 쓴다(옮긴 뒤 굳히기의 출력 바이트가 같아야 한다 — 기존 시험이 지킨다). 쪽 `/Resources` 는 얕게 복사한 사본에 이름을 넣는다(나눠 쓰는 사전을 고치지 않는다 — 스펙 5.1). 자원 이름 접두사: 그림 `MPIm`, 글꼴 `MPFt`, 그래픽 상태 `MPGs`, 주석 모양 안 그래픽 상태 `MPAg`(2단계의 `MPFm`·`MPOc` 와 겹치지 않는다).
12. **감쌀 수 없는 쪽.** 쪽 내용을 읽지 못해(`contentBalance` 가 null) 감싸기를 보장할 수 없으면 개체를 그리지 않고 새 오류 `EngineError("content-unwrappable")` 로 멈춘다(굳히기는 조용히 세지만, 사용자가 넣은 개체를 조용히 빼면 화면과 저장이 갈린다). 미리보기도 같은 길이므로 그 쪽에 넣는 조작은 바로 되돌려지고 이유가 보인다. 개체를 쓰지 못한 그 밖의 경우(그림 바이트를 pdf-lib 가 받지 않음 등)는 `EngineError("object-unwritable")`.
13. **원래 내용 바이트.** 감싸기는 원래 내용 스트림 객체를 그대로 두고 `/Contents` 배열만 `[q 스트림, …원래, 덧붙인 스트림]` 으로 바꾼다. 단 2단계 규칙대로 **짝 없는 `Q` 가 있는 스트림만** 그 `Q` 를 공백으로 바꾼 사본으로 갈아 끼운다(`withoutExcessQ`) — 스펙 7.1-2 의 "원래 내용 묶음의 바이트 해시가 같다"는 그 스트림을 빼고 확인하고, 뺀 수를 검증 보고에 적는다("스펙에 대한 질문" 2).
14. **자산은 요청에 실어 보낸다.** `build`·`preview` 요청에 그 상태(쪽)가 쓰는 그림·글꼴 바이트를 **복사로**(transfer 아님 — 화면이 원본을 계속 든다) 싣는다. 워커에 자산 창고를 따로 두지 않는 까닭: 워커가 죽거나 취소되면 연결이 원본을 다시 여는 기계(`engine-connection.ts`)에 자산까지 얹으면 위험하다. 워커는 글꼴만 열쇠(`FontKey`)로 한 번 받아 두고 fontkit 으로 푼 글꼴을 캐시한다(같은 열쇠의 바이트는 같은 파일 — 과제 1 의 sha256).
15. **내용 판(content key).** 쪽의 개체 목록에서 정하는 문자열: 개체가 없으면 `""`, 있으면 개체 객체마다 붙인 일련번호(`WeakMap`, 36진)를 그리는 순서대로 `.` 으로 이은 것. 상태가 불변이라 같은 개체 객체면 같은 번호 — 실행 취소로 돌아간 상태는 예전 키와 같아 미리보기를 다시 만들지 않는다. 글자는 `[0-9a-z.]` 만 쓴다(그림 키의 `@` 구분과 겹치지 않는다).
16. **그림 키.** `renderKey(scale, dpr, rotation, content)` 로 넓히고 `DrawSource` 에 `content`(그 그림이 보이는 미리보기의 내용 판, 개체 없는 쪽은 `""`)를 더한다. 내용 판만 바뀐 쪽은 놓지 않고(옛 그림을 보이며) 새로 그린다 — 회전이 바뀐 쪽만 놓는 2단계 규칙 그대로.
17. **텍스트의 글꼴 준비.** 상태에 들어가는 텍스트의 글꼴은 늘 받아 둔 것이다: 텍스트 도구를 켜면 `sans-400` 을 받기 시작하고, 글꼴을 바꾸면 그 글꼴을 다 받은 뒤에 바꾼다(그동안 상자는 지금 글꼴로 보이고 패널 글꼴 줄에 진행률 바 + 취소 — 스펙 4.5). 글을 다 썼는데 글꼴이 아직 없으면 입력 칸을 그대로 두고 받은 뒤에 끝낸다. 그래서 미리보기·저장에 쓸 글꼴이 없는 상태가 생기지 않는다.
18. **이력 묶기(스펙 3.2).** `commit` 동작에 선택 필드 `merge: { key: string; at: number }` 를 둔다. 앞 commit 의 key 와 같고 `at` 차이가 1,000ms 이하이며, 지금 상태가 그 commit 이 만든 상태 그대로이고 저장 지점이 아니면 새 칸을 만들지 않고 지금 칸을 바꾼다(`commitMerged`). key: 화살표 옮기기 `nudge:<개체 번호들>`, 속성 연속 변경 `prop:<개체 번호들>:<속성 이름>`. 실행 취소·다시 실행·merge 없는 commit 은 이어 붙이기를 끊는다.
19. **개체 편집 기록표.** 쪽 편집의 `EditRecord`(2단계)와 따로 `ObjectRecord`(`{ page, ids, verb }`)를 같은 방식(`WeakMap`)으로 붙인다(`src/core/object-record.ts`). 개체 편집은 쪽 선택·지금 쪽을 건드리지 않는다(스펙 4.2 "쪽 선택은 그대로"). "do" 는 눈에 보이는 알림 없이 상태 알림만 읽고, 실행 취소·다시 실행은 2단계처럼 "실행 취소했습니다" 알림 + 그 칸이 건드린 개체를 고른다(그 쪽이 지금 쪽이 아니면 그 쪽으로 간다).
20. **낙관적 반영과 롤백.** 개체 commit 은 바로 상태에 들어가고(가벼운 미리보기가 그 모습을 보인다) 엔진 미리보기가 실패하면, 그 실패한 내용 판이 **지금 상태의 그 쪽 내용 판이고 지금 상태가 마지막 개체 commit 그대로일 때** `rollback`(실행 취소 + 앞으로 가기 비움)하고 알림 "미리보기를 만들지 못해 방금 한 조작을 되돌렸습니다. {이유}". 그 밖(실행 취소로 돌아간 상태 등)의 실패는 그 쪽에 2단계의 "이 쪽을 표시하지 못했습니다 [다시 시도]".
21. **겹쳐 보이는 것 막기.** 조작 중인 개체는 가벼운 미리보기 층이 그리고, 캔버스는 그 개체를 **뺀** 상태의 미리보기(중간 키 — 결정 15 의 키 규칙 그대로)를 요청해 준비되는 대로 보인다. 조작을 끝내면 목표 키(지금 상태)를 요청하고, 그것이 올 때까지 캔버스는 중간 키(없으면 마지막으로 보인 키)를, 덧그리기 층은 commit 된 모습을 보인다. 중간 키가 오기 전 잠깐(조작 시작 직후) 옛 자리의 개체가 함께 보일 수 있다 — 검증 문서에 적는다. 지우기·실행 취소는 목표 키가 올 때까지 옛 그림을 둔다(빈 화면 없음).
22. **가벼운 미리보기의 그림.** 덧그리기 층은 도형·선·그리기를 SVG 로, 이미지를 `<canvas>`(`ImageBitmap`)로, 텍스트를 등록한 글꼴(`FontFace`)의 글자 요소로 그린다. `blob:` 주소를 쓰지 않으므로 CSP `img-src` 를 바꾸지 않는다.
23. **그림 받기.** 그림 풀기·변환은 별도 워커(`src/app/image-worker.ts`)에서 `createImageBitmap(blob, { imageOrientation: "from-image" })` + `OffscreenCanvas.convertToBlob` 로 한다(메인 스레드를 멈추지 않는다 — 스펙 5.3). 기준선 JPEG 판별·회전 정보(EXIF) 읽기는 순수 함수(`src/core/image-check.ts`). 자산 번호는 앱 카운터 `img-${n}`, 개체 번호는 `obj-${n}`(세션 안에서 다시 쓰지 않는다 — 2단계 결정 2 와 같은 까닭).
24. **글꼴 창고.** 글꼴 파일은 `public/fonts/<이름>.<sha256 앞 8자리>.ttf`(정적 TrueType 판 — 과제 1-(b) 가 확정)로 **저장소에 커밋**해 같은 출처로 배포하고(빌드가 네트워크에 기대지 않게), 처음 쓸 때 `fetch` 로 받아 Cache API(`modifypdf-fonts-v1`)에 둔다. 받은 바이트는 sha256 으로 확인한다. Cache API 를 쓸 수 없으면 그 세션 메모리에만 둔다. 이름에 해시가 있으므로 `/fonts/*` 는 1년 immutable 캐시 헤더를 단다.
25. **복사·붙여넣기.** 개체 클립보드는 앱 메모리에 둔다. `copy`·`cut` 이벤트(문서 영역에 포커스가 있고 개체를 골랐고 글자 선택이 없을 때)에서 개체를 담고 `clipboardData` 에 `application/x-modifypdf-objects`(세션 토큰)를 적는다. `paste` 이벤트는 ① 파일이 있고 모두 그림이면 그림 넣기, ② 토큰이 맞으면 개체 붙여넣기, ③ 그 밖은 1단계 길(파일 열기)이다. 키를 직접 가로채지 않는 까닭: 시스템 클립보드의 그림 붙여넣기와 섞이지 않게.
26. **포커스가 대상을 정한다(스펙 4.2).** 화살표·Delete·Backspace·Tab·Enter·Esc·⌘/Ctrl+D 는 문서 영역의 개체 층 요소가 받는다(창 전체 단축키 표에 넣지 않는다). ⌘/Ctrl+[ ] 는 창 전체 표의 `rotate-left`·`rotate-right` 그대로 두고, 듣는 쪽(`Editor`)이 "개체를 골랐고 포커스가 문서 영역 안"이면 개체 순서(뒤로·앞으로)로, 아니면 쪽 회전으로 보낸다.
27. **넣기 도구 줄.** 기존 도구 모음(`role="toolbar"` "문서 도구") 아래에 두 번째 도구 모음 "넣기 도구"를 둔다(같은 `useRovingToolbar`). 버튼은 선택·텍스트·이미지·서명·사각형·타원·선·화살표·그리기·형광펜·밑줄·취소선·메모 13개, `aria-pressed` 로 켜진 도구를 알린다.
28. **속성 패널의 숫자.** 패널은 자리·크기를 **pt**(= 쪽 단위 × userUnit)로, 가로 위치는 보이는 영역 왼쪽에서 개체 상자 왼쪽 가장자리까지, 세로 위치는 보이는 영역 **위**에서 개체 상자 위 가장자리까지(돌리기 전 쪽 기준), 회전은 시계 방향 도로 보이고 받는다. 변환은 순수 함수(과제 4).
29. **새 알림의 자리.** 저장 알림(`BuildNotice`)에 `text-fallback`(다른 보유 글꼴로 찍음 — `detail.fallbackChars`), `text-missing`(찍지 못한 글자 — `detail.missingChars`), `untagged-additions`(태그 문서에 넣은 내용) 셋을 더한다. "그림을 줄였음"은 그림을 넣는 순간의 알림이다(저장 알림 아님).
30. **고지.** 서비스의 고지는 지금처럼 `public/THIRD-PARTY-NOTICES.md` 를 `scripts/third-party-notices.mjs` 가 만든다(화면 안 고지 화면은 1·2단계에도 없다 — 새로 만들지 않는다). fontkit 과 그 의존, 글꼴 다섯 개(OFL 1.1 원문)를 더한다.

## 파일 구조

"새로" 표시가 없는 것은 지금 있는 파일을 고친다(경로는 이 계획을 쓰며 확인했다).

| 경로 | 구분 | 맡는 일 | 과제 |
|---|---|---|---|
| `src/engine/engine-connection.ts`, `src/engine/client.ts`, `scripts/verify/leak-objects.mjs`, `src/ui/LiveStatus.tsx`, `src/app/status-text.ts`, `src/ui/SplitDialog.tsx`, `src/ui/useInsertAnnouncement.ts` | 고침 | 3단계 노트 6절의 지적 여섯 | 0 |
| `spike/exp3/*.mjs`, `docs/superpowers/spike/2026-12-13-stage3-precheck-results.md` | 새로 | 사전 실험 (a)~(d) | 1 |
| `public/fonts/*.ttf`, `public/fonts/OFL-*.txt`, `docs/fonts.md` | 새로 | 보유 글꼴 다섯 개와 출처·판·라이선스·해시 | 1 |
| `src/core/objects.ts`, `src/core/object-ops.ts`, `src/core/object-record.ts` | 새로 | 개체 타입·값 검사, 개체 연산, 개체 편집 기록표 | 2 |
| `src/core/doc-state.ts`, `src/core/page-ops.ts` | 고침 | `objects`·`layers`, `isPristine`, 쪽 지우기·추출과 개체 | 2 |
| `src/core/history.ts`, `src/core/asset-usage.ts`(새로), `src/core/content-key.ts`(새로), `src/core/coords.ts` | 고침·새로 | 이력 합치기·롤백, 자산·글꼴 참조, 내용 판, 쪽 공간 변환 | 3 |
| `src/core/object-geometry.ts`, `src/core/ink.ts`, `src/core/arrow.ts`, `src/core/object-panel.ts` | 새로 | 이동·크기·회전·가두기·맞힘·영역·키보드, 점 줄이기·곡선, 화살촉, 패널 숫자 | 4 |
| `src/engine/page-append.ts`(새로), `src/engine/build-flatten.ts` | 새로·고침 | 감싸기·자원 이름(옮김) | 5 |
| `src/engine/draw-objects.ts`, `src/engine/draw-content.ts`, `src/engine/draw-images.ts`, `src/engine/content-ops.ts` | 새로 | 개체 써넣기(도형·선·그리기·이미지·불투명도) | 5 |
| `src/engine/errors.ts`, `src/app/download-text.ts` | 고침 | 오류 `content-unwrappable`·`object-unwritable` 과 그 문구 | 5 |
| `src/core/preview-state.ts`(새로), `src/engine/object-assets.ts`(새로), `src/engine/page-preview.ts`(새로), `src/engine/build.ts`, `src/engine/build-notices.ts`(`RewriteReport.objects`), `src/engine/protocol.ts`, `src/engine/session.ts`, `src/engine/worker-handler.ts`, `src/engine/client.ts`, `src/engine/engine-connection.ts` | 고침·새로 | 저장 경로 연결, `preview` 요청, 자산 싣기 | 6 |
| `package.json`, `package-lock.json`, `src/core/text-wrap.ts`, `src/engine/font-shelf.ts`, `src/engine/text-layout.ts`, `src/engine/draw-text.ts`(새로 넷), `src/engine/object-assets.ts`, `src/engine/protocol.ts`, `src/engine/session.ts`, `src/engine/worker-handler.ts`, `src/engine/client.ts`, `src/engine/engine-connection.ts`, `src/engine/errors.ts`, `src/app/download-text.ts`(오류 문구), `scripts/third-party-notices.mjs`, `public/THIRD-PARTY-NOTICES.md` | 고침·새로 | fontkit, 줄 나눔, 텍스트 써넣기, `layout-text` 요청 | 7 |
| `src/engine/draw-annots.ts`(새로), `src/engine/object-assets.ts`, `src/engine/build-notices.ts`, `src/engine/build.ts`, `src/app/download-text.ts`(알림 문구) | 새로·고침 | 형광펜·밑줄·취소선·메모 주석, 새 알림과 그 문구 | 8 |
| `src/core/view-pages.ts`, `src/core/render-plan.ts`, `src/viewer/preview-store.ts`(새로), `src/ui/usePreviewDemand.ts`(새로), `src/viewer/render-slots.ts`, `src/viewer/page-renderer.ts`, `src/viewer/thumbnail-renderer.ts`, `src/viewer/page-text-cache.ts`, `src/ui/useDrawSources.ts`, `src/ui/PageView.tsx`, `src/ui/DocumentPane.tsx`, `src/ui/ThumbnailPanel.tsx`, `src/ui/useFindSearch.ts` | 고침·새로 | 미리보기 그리기·그림 키·글자층·찾기·썸네일 | 9 |
| `src/app/app-store.ts`, `src/app/edit-reduce.ts`, `src/app/object-reduce.ts`(새로), `src/app/object-edit.ts`(새로), `src/app/asset-store.ts`(새로), `src/app/asset-release.ts`(새로), `src/app/engine-payload.ts`(새로), `src/app/object-clipboard.ts`(새로), `src/app/object-ids.ts`(새로), `src/app/object-text.ts`(새로), `src/app/preview-flow.ts`(새로), `src/app/interim-store.ts`(새로), `src/app/wire-app.ts`, `src/app/download.ts`, `src/app/extract.ts`, `src/app/split-run.ts` | 고침·새로 | 도구·개체 선택·합치기·롤백·자산·짐·클립보드·미리보기 흐름 | 10 |
| `src/ui/InsertToolbar.tsx`·`.css`, `src/ui/tool-icons.tsx`, `src/ui/tool-meta.ts`, `src/ui/PropertiesPanel.tsx`·`.css`, `src/ui/props-sections.tsx`, `src/ui/useObjectAnnouncement.ts`(모두 새로), `src/ui/Editor.tsx`·`.css`, `src/ui/Toolbar.tsx` | 고침·새로 | 넣기 도구 줄·속성 패널 틀·단축키 가르기 | 11 |
| `src/core/object-drag.ts`, `src/ui/ObjectLayer.tsx`·`.css`, `src/ui/ObjectHandles.tsx`, `src/ui/ObjectSketch.tsx`, `src/ui/sketch-shapes.tsx`, `src/ui/useObjectPointer.ts`, `src/ui/useObjectKeys.ts`, `src/ui/useObjectClipboard.ts`, `src/ui/useKeyboardPlace.ts`(모두 새로), `src/ui/PageView.tsx`, `src/ui/Editor.tsx` | 새로·고침 | 공통 조작부와 가벼운 미리보기 층 | 12 |
| `src/ui/tool-defaults.ts`, `src/ui/useShapeTool.ts`, `src/ui/useInkTool.ts`, `src/ui/ShapeProps.tsx`, `src/ui/ColorField.tsx`·`.css`(모두 새로), `src/ui/props-sections.tsx`, `src/ui/ObjectLayer.tsx` | 새로·고침 | 도형·그리기 도구 | 13 |
| `src/core/image-check.ts`, `src/app/image-worker.ts`, `src/app/image-client.ts`, `src/app/image-intake.ts`, `src/ui/useImageTool.ts`, `src/ui/ImageProps.tsx`, `src/ui/ImagePlaceholder.tsx`(모두 새로), `src/App.tsx`, `src/ui/usePasteFiles.ts`·`src/app/drop-files.ts`, `src/ui/useFileDrop.ts`·`file-drop-claim.ts`, `src/ui/props-sections.tsx`, `src/ui/useObjectClipboard.ts`, `src/app/asset-store.ts` | 새로·고침 | 그림 받기·변환·놓기 | 14 |
| `src/app/font-manifest.ts`, `src/app/font-io.ts`, `src/app/font-store.ts`, `src/app/text-flow.ts`, `src/ui/useFontFaces.ts`, `src/ui/TextEditor.tsx`·`.css`, `src/ui/TextProps.tsx`, `src/ui/FontProgress.tsx`, `src/ui/sketch-text.tsx`(모두 새로), `src/app/wire-app.ts`, `src/ui/props-sections.tsx`, `src/ui/ObjectSketch.tsx`, `src/ui/ObjectLayer.tsx` | 새로·고침 | 텍스트 상자·글꼴 받기 | 15 |
| `src/core/mark-geometry.ts`, `src/ui/useMarkTool.ts`, `src/ui/MarkBar.tsx`·`.css`, `src/ui/MarkProps.tsx`, `src/ui/useNoteTool.ts`, `src/ui/NotePopover.tsx`·`.css`(모두 새로), `src/ui/props-sections.tsx`, `src/ui/ObjectLayer.tsx`, `src/ui/sketch-shapes.tsx` | 새로·고침 | 글자 표시·메모 | 16 |
| `src/ui/SignatureDialog.tsx`·`.css`, `src/ui/SignaturePad.tsx`, `src/ui/SignatureText.tsx`, `src/ui/SignatureUpload.tsx`, `src/app/recent-signatures.ts`, `src/app/signature-place.ts`(모두 새로), `src/ui/Editor.tsx`, `src/app/wire-app.ts` | 새로·고침 | 서명 창 | 17 |
| `scripts/third-party-notices.mjs`, `public/THIRD-PARTY-NOTICES.md`, `src/config/security-headers.ts`, `docs/fonts.md` | 고침 | 글꼴 고지·글꼴 캐시 규칙 | 18 |
| `scripts/verify-objects.mjs`, `scripts/verify/object-*.mjs`, `scripts/perf-stage3.mjs`(모두 새로), `package.json`(`verify` 스크립트), `docs/verification/stage3.md`(새로), `docs/stage3-notes.md`, `docs/stage4-notes.md`(새로), `README.md` | 새로·고침 | 검증·성능·문서 | 19 |

### 여러 과제가 함께 고치는 파일

과제마다 무엇을 더하는지 정해 둔다. 뒤 과제는 앞 과제가 더한 것을 지우거나 이름을 바꾸지 않는다.

| 파일 | 과제 0 | 과제 5 | 과제 6 | 과제 7 | 과제 8 | 과제 9 | 과제 10 | 과제 11~17 | 과제 18 |
|---|---|---|---|---|---|---|---|---|---|
| `src/engine/protocol.ts` | — | — | `preview` 요청·응답, `build` 의 `assets`, `PreviewOutput` | `layout-text` 요청·응답, `fonts` 짐 | — | — | — | — | — |
| `src/engine/client.ts`·`engine-connection.ts` | 지적 1 | — | `preview()`, `build` 짐 | `layoutText()` | — | — | — | — | — |
| `src/engine/errors.ts` | — | `content-unwrappable`, `object-unwritable` | — | `font-unavailable` | — | — | — | — | — |
| `src/app/download-text.ts` | — | 새 오류 코드 문구 둘 | — | 새 오류 코드 문구 하나 | 새 알림 문구 셋 | — | — | — | — |
| `src/engine/build-notices.ts` | — | — | — | — | 알림 셋·`BuildDetail` 필드 | — | — | — | — |
| `src/app/app-store.ts` | — | — | — | — | — | — | 상태·동작 전부 | 동작은 더하지 않는다(과제 10 의 것을 쓴다) | — |
| `src/ui/Editor.tsx` | — | — | — | — | — | — | — | 11: 도구 줄·패널·키 가르기 / 12: 개체 층에 넘길 것 / 17: 서명 창 열기 | — |
| `src/engine/object-assets.ts` | — | — | 만듦(`images`) | `text` | `annots` | — | — | — | — |
| `src/app/asset-store.ts` | — | — | — | — | — | — | 만듦 | 14: `StoredImage.downscaledFrom` | — |
| `src/app/wire-app.ts` | — | — | — | — | — | — | 연결 전부 | 15: `fonts` 를 글꼴 창고로 / 17: 최근 서명을 `extraKeep` 에 | — |
| `src/ui/props-sections.tsx` | — | — | — | — | — | — | — | 11: 만듦(공통 칸) / 13·14·15·16: 자기 종류 줄 | — |
| `src/ui/ObjectLayer.tsx` | — | — | — | — | — | — | — | 12: 만듦 / 13·15·16: 도구 훅 연결 | — |
| `src/ui/ObjectSketch.tsx`·`sketch-shapes.tsx` | — | — | — | — | — | — | — | 12: 만듦 / 15: 텍스트 / 16: 확인만 | — |
| `src/ui/PageView.tsx`·`DocumentPane.tsx` | — | — | — | — | — | 미리보기 그림·글자층 | — | 12: 개체 층 자식 하나 | — |
| `scripts/third-party-notices.mjs`·`public/THIRD-PARTY-NOTICES.md` | — | — | — | fontkit 과 의존 | — | — | — | — | 글꼴 다섯 |
| `package.json` | — | — | — | `@cantoo/fontkit` | — | — | — | — | — |

과제 19 는 `package.json` 의 `scripts` 에 `verify:objects` 를 더한다.

## 의존 순서

| 과제 | 먼저 끝나야 하는 과제 | 크기(어림) |
|---|---|---|
| 0 2단계 지적 여섯 | — | 중 (파일 7, 줄 150) |
| 1 사전 실험·글꼴 | — | 대 (실험 4, 보고서, 글꼴 다섯) |
| 2 개체 모델·상태 | — | 중 (새 3, 고침 2, 줄 450) |
| 3 이력·자산·내용 판·좌표 | 2 | 중 (줄 350) |
| 4 개체 기하·그리기 곡선·화살촉·패널 숫자 | 2, 3 | 중 (줄 450) |
| 5 엔진 써넣기(도형·선·그리기·이미지) | 1, 2, 4 | 대 (줄 600) |
| 6 엔진 저장 경로·미리보기 요청 | 5 | 대 (줄 550) |
| 7 엔진 글꼴·줄 나눔·텍스트 | 1, 6 | 대 (줄 650) |
| 8 엔진 주석·알림 | 6 | 중 (줄 400) |
| 9 화면 미리보기 그리기 | 3, 6 | 대 (줄 600) |
| 10 앱 상태·흐름 | 3, 6, 9 | 대 (줄 700) |
| 11 넣기 도구 줄·속성 패널·단축키 | 10 | 중 (줄 400) |
| 12 공통 조작부·덧그리기 | 4, 11 | 대 (줄 800) |
| 13 도형·그리기 도구 | 12 | 중 (줄 350) |
| 14 그림 | 12 | 대 (줄 650) |
| 15 텍스트 상자·글꼴 받기 | 7, 12, 13 | 대 (줄 750) |
| 16 형광펜·밑줄·취소선·메모 | 8, 12, 13 | 대 (줄 600) |
| 17 서명 창 | 13, 14, 15 | 중 (줄 450) |
| 18 알림 문구·고지 | 7, 8 | 소 (줄 150) |
| 19 검증·성능·문서 | 0~18 | 대 (스크립트 800, 문서) |

과제 0·1·2 는 서로 기대지 않으니 아무 순서로 해도 된다. 엔진 과제(5~8)와 화면 과제(11~17)는 같은 파일을 고치지 않는다(위 표의 `download-text.ts` 는 문구 표가 `satisfies Record<EngineErrorCode, …>` 로 묶여 있어 오류 코드를 더하는 엔진 과제가 함께 고친다 — 문구는 이 계획에 적힌 그대로).

---

## Task 0: 2단계가 넘긴 작은 지적 여섯

**Files:**
- Modify: `src/engine/engine-connection.ts`, `src/engine/client.ts`, `scripts/verify/leak-objects.mjs`, `src/ui/LiveStatus.tsx`, `src/ui/SplitDialog.tsx`, `src/ui/useInsertAnnouncement.ts`, `src/app/status-text.ts`(필요할 때만)
- Test: `src/engine/engine-connection.test.ts`(있으면 그 파일, 없으면 `src/engine/client.test.ts` — 먼저 `ls src/engine/*.test.ts` 로 확인), `src/ui/announce-state.test.ts`(있는 파일), `scripts/verify/leak-objects.test.mjs`(없으면 새로)

**먼저 읽는다:** `docs/stage3-notes.md` 6절 전체, 위 파일 전부, `src/ui/announce-state.ts`, `src/ui/useStatusAnnouncement.ts`.

**Interfaces:**
- Consumes: 지금 코드 그대로(`EngineClient.dropSource(id)`, `LiveStatus({ text, nonce })`).
- Produces: 공개 이름은 바꾸지 않는다. `LiveStatus` 의 동작 규칙만 바뀐다(아래).

**고칠 것과 규칙:**
1. 지적 1 — `client.ts` 의 `dropSource` 가 부르는 `forgetSource` 를 **문서 요청 줄(`docTail`) 안으로** 미룬다: 기억에서 지우는 일은 그 `drop-source` 작업이 줄의 자기 차례에 닿았을 때 한다. 그래서 앞서 줄에 선 `build` 의 재열기가 그 원본을 여전히 기억에서 찾는다. `engine-connection.ts` 머리 주석의 보장 문장을 이 동작으로 고친다.
2. 지적 2 — `keptContents`·`keptReach` 의 말뭉치를 **남는 쪽에서 닿는 객체(`walkUsed` 결과)만**으로 좁힌다. 카탈로그·`/Info`·XMP 는 말뭉치에서 뺀다.
3. 지적 3·4·6 — 상태 알림 규칙: `LiveStatus` 가 같은 100ms 묶음 안에 글이 둘 이상 오면 **뒤의 글로 덮지 않고 이어 붙여**(`"앞 글 뒤 글"`, 사이 공백 하나, 같은 글은 한 번) 한 번에 읽는다. 진행 문구(「…넣는 중.」)는 그 일이 끝나거나 멈추면 live region 에서 지운다(빈 글로 바꾼다). 넣기 실패의 이유 글을 live region 에 넣는다(`useInsertAnnouncement.ts` 가 실패 상태를 읽는지 먼저 확인).
4. 지적 5 — `SplitDialog` 가 4GB 초과 오류로 실행 단추를 뺄 때, 그 단추에 포커스가 있었으면 [닫기] 단추로 포커스를 옮긴다.

**Steps:**
- [ ] **Step 1: 실패하는 테스트 쓰기**
  - 연결: 재열기가 필요한 상태(워커를 한 번 죽인 가짜 전송)에서 `build(state가 X 를 가리킴)` 를 부르고 같은 틱에 `dropSource(X)` 를 부른다 → build 가 성공하고 X 가 재열기 요청에 들어 있다. 기존 무작위 일정 시험이 있으면 그 시드 범위를 넓혀 2판 재현 시드를 고정 테스트로 둔다.
  - 알림 규칙: 순수 함수로 뺀 묶음 규칙(`announce-state.ts` 에 이미 비슷한 함수가 있으면 그것을 넓힌다)에 「A」 뒤 30ms 에 「B」 → 읽는 글 「A B」. 「A」 뒤 30ms 에 「A」 → 「A」.
  - 누출 검사: 지운 쪽에만 있는 줄이 `/Info /Title` 과 같고 주석 `/Contents` 로 남은 합성 문서 → 누출로 잡힌다(지금은 면제되어 놓친다).
- [ ] **Step 2: RED 확인** — `npm test` 에서 위 셋이 실패한다.
- [ ] **Step 3: 최소 구현**(위 규칙 1~4).
- [ ] **Step 4: GREEN** — `npm test`, `npm run typecheck`.
- [ ] **Step 5: 브라우저 확인**(개발 서버 5183, Playwright): ① 아무 PDF 를 연 뒤 다른 PDF 넣기를 시작하고 20ms 안에 ⌘S → live region 에 이유 글이 들어간다(`browser_evaluate` 로 `[role=status]` 글 읽기). ② 넣기를 시작하고 다른 파일을 열어 멈춘다 → live region 에 「넣는 중」이 남지 않는다. ③ 나누기 창에서 실행 단추에 포커스를 둔 채 4GB 초과 오류를 흉내 낼 수 없으면 단위 시험으로 대신하고 그 사실을 보고한다.
- [ ] **Step 6: `npm run verify` 한 번**(누출 검사 면제를 좁혀 새로 잡히는 것이 있으면 그 문서와 줄을 보고한다 — 면제를 다시 넓히지 않는다).
- [ ] **Step 7: 커밋** — `fix: 2단계 넘김 지적 여섯(원본 놓기 순서·누출 면제·상태 알림·나누기 포커스)`.

**로딩 상태:** 해당 없음(기존 표시의 낭독 규칙만 고친다).

---

## Task 1: 사전 실험과 보유 글꼴

**Files:**
- Create: `spike/exp3/a-preview-path.mjs`, `spike/exp3/b-font-subset.mjs`, `spike/exp3/c-wrap.mjs`, `spike/exp3/d-highlight.mjs`, `spike/exp3/lib/`(필요한 공용), `docs/superpowers/spike/2026-12-13-stage3-precheck-results.md`, `public/fonts/` 의 글꼴 다섯과 라이선스 원문, `docs/fonts.md`
- 결과물(커밋하지 않음): `spike/out/exp3/`

**먼저 읽는다:** `spike/exp2/pre8-save-time.mjs`(자식 프로세스·측정 틀), `spike/exp2/lib/`, `docs/superpowers/spike/2026-12-03-stage1a-results.md` 의 글꼴 부분 글꼴 항목(읽기만), `scripts/verify/raster.mjs`·`poppler.mjs`, `src/engine/build-flatten.ts`·`build-flatten-geom.ts`, `src/engine/rewrite.ts`.

**실험 방식:** `spike/` 는 저장소의 실험 폴더이고 `spike/node_modules` 에 `@cantoo/fontkit` 2.0.12 가 이미 있다(2026-12-13 확인 — 다시 확인하고 쓴다). 실험은 앱 코드를 import 해 쓰되(`../../src/engine/*.ts`) 앱 코드를 고치지 않는다. 문서 하나 = 자식 프로세스 하나(메모리 규칙). 표본: `spike/fixtures/pdf/` 20개 + `samples/public/` 의 PDF(지금 58개 — 실행할 때 다시 센다). 화소 비교는 `scripts/verify/raster.mjs` 의 `diffPixels`, 그림은 poppler `pdftoppm -r 72` 와 PDF.js(Node, `src/engine/test-support/pdfjs-view.ts` 의 길).

**실험과 결정:**

(a) **미리보기 길 — 결정 S1(설계 결정 9).** 표본 20개(쪽 수·크기가 다른 것으로 고른다 — 고른 목록을 보고서에 적는다)마다 첫 쪽·가운데 쪽에, 사각형 하나를 `q … Q` 로 감싸 덧붙이는 **실험용 써넣기**(앱 모듈이 아직 없으므로 `page-append` 와 같은 규칙으로 실험 안에서 짠다)를 두 길로 한다:
 - `copy`: 정규화본(`normalizeDocument`)을 한 번 열어 두고 `PDFDocument.create()` + `copyPages(정규화본, [i])` 에 써넣고 `save`.
 - `subset`: `subsetState(상태, [그 쪽])` 상태로 `rewritePipeline` → 써넣기 → `saveRewrite`.
 - 그리고 전체 저장(`buildDocument`)에 같은 써넣기를 한 결과의 그 쪽.
 - 잰다: 두 길 각각의 그 쪽 그림이 전체 저장의 그 쪽 그림과 화소까지 같은가(PDF.js), 한 번 만드는 시간(정규화본 준비 시간 제외·포함 둘 다), 1MB·10MB·23MB 안팎 문서 각각.
 - 결정: 둘 다 화소가 같으면 시간이 짧은 길, 한쪽만 같으면 그 길. 둘 다 같지 않은 표본이 있으면 `subset`(저장과 같은 길)이고 그 표본을 보고한다. 300ms 를 넘는 크기가 있으면 그 수치를 적는다(과제 19 가 다시 잰다).

(b) **부분 글꼴 — 결정 S2(설계 결정 24·7).** 글꼴 다섯 후보 파일(아래 "글꼴 받기")로, 같은 글을 `embedFont(바이트, { subset: true, customName })` 와 `subset: false` 로 넣은 한 쪽 PDF 를 만든다. 글: KS X 1001 한글 2,350자 전부, 라틴 `A–Z a–z 0–9`, 기호 `.,;:!?'"()[]{}<>-–—…·“”‘’%&@#*/\\+=~₩€`. 잰다: PDF.js·poppler 그림이 부분/통째 사이에 화소까지 같은가, `pdftotext` 가 글을 그대로 돌려주는가(줄바꿈 정리 후 비교), 파일 크기. 가변 글꼴이면 정적 판을 쓴다(1단계 결과: 가변 글꼴에 `postscriptName` 을 주면 오류).
 - 결정: 화소·글이 같은 글꼴은 부분 글꼴. 다른 글꼴은 통째(크기를 적는다). 통째도 글이 안 나오면 그 글꼴을 보유에서 빼고 보고한다(스펙 8장 대응).
 - 함께 적는다: 글꼴마다 `postscriptName`, `unitsPerEm`, `ascent`, `descent`, `hasGlyphForCodePoint` 가 있는지(설치본 `dist/index.d.ts` 에서 확인했다 — 실행으로도 확인), 한 번 `fontkit.create` 하는 시간.

(c) **감싸기 — 결정 S3.** 표본 78개(fixtures 20 + samples 58 — 실행 때 센 수)의 모든 쪽(쪽이 많은 문서는 처음 20쪽)에 쪽 오른쪽 아래 구석 20×20 사각형을 감싸 덧붙인다. 잰다: 사각형 영역 밖 화소가 원본과 같은가(PDF.js·poppler 둘 다), `contentBalance` 가 null 인 쪽 수, 짝 없는 `Q` 사본을 만든 스트림 수.
 - 결정: 영역 밖 화소가 다른 쪽이 0 이면 그대로. 있으면 원인을 적고(그 쪽 내용 연산자 앞뒤), 과제 5 의 규칙을 바꿀 필요가 있는지 적는다.

(d) **형광펜 모양 — 결정 S4.** 글자가 있는 한 쪽에 `/Highlight` 주석을 넣는다: 모양 스트림은 노랑(`1 1 0 rg`) 사각형, 그래픽 상태 `/BM /Multiply` 와 `/ca` 를 0.3·0.5·1.0 셋으로. PDF.js·poppler 그림에서 글자 화소(검정)가 남는가, 바탕 화소의 색을 잰다.
 - 결정: 곱하기 섞기를 둘 다 따르면 `/ca` 는 섞기를 모르는 뷰어를 위한 값으로 **0.5**(가정)를 쓰되, 0.5 에서 글자가 흐려 보이면(글자 화소 밝기 > 96) 0.4 로 낮춘다. 따르지 않는 쪽이 있으면 그 뷰어와 수치를 적는다.

**글꼴 받기(사람이 하는 일 포함):**
- 다섯 글꼴: Noto Sans KR Regular·Bold, Noto Serif KR Regular·Bold, Nanum Pen Script Regular. **정적 TrueType(`.ttf`)** 판을 쓴다(가변 글꼴 `wght` 판은 쓰지 않는다).
- 출처는 글꼴을 만든 쪽의 공식 배포처만 쓴다(Google Fonts 저장소 `github.com/google/fonts` 의 `ofl/` 폴더, Noto 는 `github.com/notofonts` 또는 `github.com/googlefonts/noto-cjk`). 이 계획을 쓰며 그 주소와 파일 크기를 확인하지 못했다 — 구현자가 받기 전에 확인하고, 정적 판이 공식 배포처에 없으면 멈추고 보고한다(가변 판에서 정적 판을 직접 만드는 도구는 새 라이브러리라 쓰지 않는다).
- 받은 파일은 `spike/` 밖 빈 임시 폴더에 두고(믿지 않는 데이터 규칙), `shasum -a 256` 으로 해시를 잰 뒤 `public/fonts/` 에 `<이름>.<sha256 앞 8자리>.ttf` 로 둔다. 이름: `noto-sans-kr-400`, `noto-sans-kr-700`, `noto-serif-kr-400`, `noto-serif-kr-700`, `nanum-pen-script-400`.
- 라이선스 원문(OFL 1.1)을 같은 배포처에서 받아 `public/fonts/OFL-<글꼴 묶음>.txt` 로 둔다(배포물에 라이선스를 함께 두는 OFL 조건).
- `docs/fonts.md`(새로): 글꼴마다 표 한 줄 — 열쇠(`sans-400` 등), 파일 이름, 출처 주소, 판(파일의 `name` 표 버전 문자열을 fontkit `font.version` 등으로 읽는다 — 이름은 설치본 타입으로 확인), 라이선스, 바이트 수, sha256 전체. 그리고 "새 판으로 바꾸는 법"(파일 바꾸기 → 해시·이름 → `src/app/font-manifest.ts` → `docs/fonts.md` → 과제 1-(b) 실험 다시 돌리기).
- 결과가 부분 글꼴 실패로 통째 넣기가 된 글꼴은 `docs/fonts.md` 에 적는다.

**보고서** `docs/superpowers/spike/2026-12-13-stage3-precheck-results.md`(새로): 실험마다 ① 무엇을 했나 ② 수치 표 ③ 결정(S1~S4) ④ 그 결정이 바꾸는 뒤 과제(S1 → 과제 6 의 `page-preview.ts`, S2 → 과제 7 의 `embedFont` 선택지와 `font-manifest.ts` 의 `subset` 값, S3 → 과제 5 의 감싸기 규칙, S4 → 과제 8 의 `HIGHLIGHT_ALPHA`). 문서 이름은 표본 파일 이름 그대로 쓰되 절대 경로는 쓰지 않는다.

**Steps:**
- [ ] **Step 1:** 실험 (a) 작성·실행(문서 하나씩) → 보고서 (a) 절.
- [ ] **Step 2:** 글꼴 받기 → 해시 → `public/fonts/`·라이선스 → 실험 (b) → 보고서 (b) 절 → `docs/fonts.md`.
- [ ] **Step 3:** 실험 (c) → 보고서 (c) 절.
- [ ] **Step 4:** 실험 (d) → 보고서 (d) 절.
- [ ] **Step 5:** 보고서 끝에 "결정 요약" 표(S1~S4 와 값).
- [ ] **Step 6: 커밋** — `docs: 3단계 사전 실험 결과와 보유 글꼴 다섯(OFL 1.1)`. `spike/out/` 이 커밋에 없는지 `git status --short` 로 확인.

**로딩 상태:** 해당 없음(화면 코드 없음).

---

## Task 2: 개체 모델·상태·개체 연산·편집 기록표 (core)

**Files:**
- Create: `src/core/objects.ts`, `src/core/object-ops.ts`, `src/core/object-record.ts`
- Modify: `src/core/doc-state.ts`, `src/core/page-ops.ts`
- Test: `src/core/objects.test.ts`, `src/core/object-ops.test.ts`, `src/core/object-record.test.ts`, `src/core/doc-state.test.ts`(있는 파일), `src/core/page-ops.test.ts`(있는 파일)

**먼저 읽는다:** `src/core/doc-state.ts`, `src/core/page-ops.ts`, `src/core/edit-record.ts`, `src/core/coords.ts`, 각 파일의 기존 테스트.

**Interfaces:**
- Consumes: `DocState`, `PageId`, `SourcePage`, `BlankPage`, `createDocState`, `isPristine`, `DOC_STATE_KEYS`(`src/core/doc-state.ts`), `Point`(`src/core/coords.ts`), `deletePages`·`subsetState`·`insertSource`·`insertBlank`·`movePages`·`reorderPages`·`rotatePages`(`src/core/page-ops.ts`).
- Produces (`src/core/objects.ts`):
```ts
export type ObjectId = string;
export type AssetId = string;
export type FontKey = "sans-400" | "sans-700" | "serif-400" | "serif-700" | "pen-400";
export const FONT_KEYS: readonly FontKey[]; // 위 순서
export type Color = string; // "#rrggbb", 소문자 16진
export interface Frame { readonly cx: number; readonly cy: number; readonly w: number; readonly h: number; readonly angle: number }
export interface ImageObject { readonly kind: "image"; readonly frame: Frame; readonly opacity: number; readonly asset: AssetId }
export type TextAlign = "left" | "center" | "right";
export interface TextObject {
  readonly kind: "text"; readonly frame: Frame; readonly opacity: number;
  readonly text: string; readonly font: FontKey; readonly size: number; readonly color: Color;
  readonly align: TextAlign; readonly lineHeight: number;
}
export interface ShapeObject {
  readonly kind: "shape"; readonly shape: "rect" | "ellipse"; readonly frame: Frame; readonly opacity: number;
  readonly stroke: Color | null; readonly strokeWidth: number; readonly fill: Color | null;
}
export interface LineObject {
  readonly kind: "line"; readonly arrow: boolean; readonly from: Readonly<Point>; readonly to: Readonly<Point>;
  readonly opacity: number; readonly stroke: Color; readonly strokeWidth: number;
}
/** strokes: 획마다 [u0, v0, u1, v1, …] — 상자 안 비율(왼쪽 아래 0,0 · 오른쪽 위 1,1). 줄인 뒤의 점 */
export interface InkObject {
  readonly kind: "ink"; readonly frame: Frame; readonly opacity: number;
  readonly strokes: readonly (readonly number[])[]; readonly color: Color; readonly width: number;
}
export type MarkStyle = "highlight" | "underline" | "strike";
/** quads: 사각 영역마다 8개 수 — 왼쪽 위, 오른쪽 위, 왼쪽 아래, 오른쪽 아래 (x, y) 순서(PDF /QuadPoints 관례). 쪽 공간 */
export interface MarkObject { readonly kind: "mark"; readonly style: MarkStyle; readonly quads: readonly number[]; readonly color: Color }
/** at: 쪽지 아이콘의 왼쪽 위 꼭짓점(쪽 공간) */
export interface NoteObject { readonly kind: "note"; readonly at: Readonly<Point>; readonly text: string; readonly color: Color }
export type PageObject = ImageObject | TextObject | ShapeObject | LineObject | InkObject | MarkObject | NoteObject;
export type ObjectKind = PageObject["kind"];

export const MIN_OBJECT_SIZE = 4;          // pt(쪽 단위 × userUnit) — 스펙 4.2
export const NOTE_ICON_SIZE = 20;          // 쪽 단위
export const OPACITY_MIN = 0.05;           // 불투명도는 0.05~1, 0.05 단위로 반올림
export const STROKE_WIDTH_RANGE = [0.25, 72] as const;
export const FONT_SIZE_RANGE = [4, 400] as const;
export const LINE_HEIGHT_RANGE = [0.8, 3] as const;
export const TEXT_DEFAULTS: { font: FontKey; size: 12; color: "#000000"; align: "left"; lineHeight: 1.4 };
export const SHAPE_DEFAULTS: { stroke: "#000000"; strokeWidth: 1.5; fill: null; opacity: 1 };
export const INK_DEFAULTS: { color: "#000000"; width: 2; opacity: 1 };
export const MARK_COLORS: { highlight: "#ffeb3b"; underline: "#e53935"; strike: "#e53935" };
export const NOTE_DEFAULT_COLOR: "#ffd54f";

export function isColor(v: unknown): v is Color;
export function isFrame(v: unknown): v is Frame;            // 유한수, w·h > 0, 0 ≤ angle < 360
export function isPageObject(v: unknown): v is PageObject;  // 종류별 필드 수까지 본다(모르는 필드 있으면 false)
export function objectLabel(o: PageObject): string;         // 접근성 이름(아래 표)
export function isBoxed(o: PageObject): o is ImageObject | TextObject | ShapeObject | InkObject;
```
- Produces (`src/core/doc-state.ts` 고침):
```ts
export interface DocState {
  readonly base: SourceId; readonly sources: …; readonly pages: …; readonly order: …; // 기존 그대로
  readonly objects: Readonly<Record<ObjectId, PageObject>>;
  readonly layers: Readonly<Record<PageId, readonly ObjectId[]>>;
}
// DOC_STATE_KEYS 에 objects: true, layers: true 를 더한다(satisfies 그대로)
// createDocState 는 objects: {}, layers: {} 로 만든다
// isPristine: 기존 조건 && Object.keys(objects).length === 0 && Object.keys(layers).length === 0
export function objectsOn(state: DocState, page: PageId): readonly ObjectId[]; // 없으면 빈 배열(공유 상수)
export function hasObjects(state: DocState): boolean;
```
- Produces (`src/core/object-ops.ts`) — 모두 순수, 바뀌지 않으면 **같은 상태 객체**를 돌려준다:
```ts
export function addObject(state: DocState, page: PageId, id: ObjectId, obj: PageObject): DocState;      // 맨 위에
export function addObjects(state: DocState, page: PageId, items: readonly { id: ObjectId; obj: PageObject }[]): DocState;
export function updateObjects(state: DocState, changes: Readonly<Record<ObjectId, PageObject>>): DocState; // 없는 번호는 무시
export function removeObjects(state: DocState, ids: readonly ObjectId[]): DocState;                       // 빈 목록이 된 쪽은 layers 키를 지운다
export type OrderMove = "forward" | "backward" | "front" | "back";
export function reorderObjects(state: DocState, page: PageId, ids: readonly ObjectId[], move: OrderMove): DocState;
export function pageOfObject(state: DocState, id: ObjectId): PageId | null;
export function checkObjectInvariants(state: DocState): string | null; // 결정 1 의 불변식. 어기면 첫 위반 설명, 지키면 null
```
- Produces (`src/core/object-record.ts`):
```ts
export type ObjectVerb = "add" | "change" | "remove" | "order" | "paste";
export interface ObjectRecord { readonly page: PageId; readonly ids: readonly ObjectId[]; readonly verb: ObjectVerb }
export function attachObjectRecord(state: DocState, record: ObjectRecord): DocState; // 같은 객체를 돌려준다(WeakMap)
export function objectRecordOf(state: DocState): ObjectRecord | undefined;
```

**규칙:**
- `objectLabel`: 이미지 `"이미지"`, 텍스트 `"텍스트 상자: " + 앞 20자`, 메모 `"메모: " + 앞 20자`, 사각형 `"사각형"`, 타원 `"타원"`, 선 `"선"`, 화살표 `"화살표"`, 그리기 `"그린 선"`, 형광펜 `"형광펜"`, 밑줄 `"밑줄"`, 취소선 `"취소선"`. "앞 20자"는 줄바꿈을 공백으로 바꾸고 앞뒤 공백을 뺀 뒤 **글자 단위**(`Intl.Segmenter` 의 grapheme) 20개. 20개를 넘으면 끝에 `…`. 빈 글이면 `"텍스트 상자: (빈 글)"`·`"메모: (빈 글)"`.
- `reorderObjects`: `forward` = 고른 것들을 각각 한 칸 위로(고른 것끼리의 상대 순서 유지, 이미 맨 위면 그대로), `backward` 반대, `front`·`back` = 맨 위·맨 아래로 묶어서(상대 순서 유지). 순서가 그대로면 같은 상태.
- `page-ops.ts` 고침:
  - `deletePages`: 지운 쪽의 layers 키와 그 개체들을 objects 에서 뺀다.
  - `subsetState(state, ids)`: 남는 쪽의 layers·objects 만 남긴다. 모두 남으면 같은 상태(기존 규칙).
  - `movePages`·`reorderPages`·`rotatePages`·`insertSource`·`insertBlank`: objects·layers 를 그대로 넘긴다(쪽 번호에 묶여 있으므로 따라간다).
- 연산 결과가 불변식을 어기는 입력(없는 쪽에 넣기 등)은 같은 상태를 돌려준다(예외를 던지지 않는다).

**Steps:**
- [ ] **Step 1: 실패하는 테스트 쓰기**
  - `isPristine(createDocState(src))` 참 / 개체 하나 넣은 뒤 거짓 / 넣고 지운 뒤 참(`layers` 키가 지워졌으므로).
  - `DOC_STATE_KEYS` 의 키 수 = 6, `isPristine` 이 모르는 키(`{ ...state, extra: 1 }`)에 거짓(기존 지킴 유지).
  - `addObject` 두 번 → `layers[p]` 가 `[a, b]`. `removeObjects([a, b])` → `layers` 에 `p` 키 없음.
  - `reorderObjects`: `[a,b,c,d]` 에서 `[b,c]` forward → `[a,d,b,c]`; `[b,d]` back → `[b,d,a,c]`; `[d]` forward → 같은 상태(`===`).
  - `deletePages` 로 개체 있는 쪽 지우기 → objects 에 그 개체 없음, `checkObjectInvariants` null. 그 상태를 실행 취소하는 것은 이력의 일이므로 여기선 지우기 전 상태 객체가 그대로인지만 본다.
  - `subsetState` 로 개체 있는 쪽 하나만 남기기 → 다른 쪽 개체 없음.
  - `isPageObject`: 각 종류 정상 값 참, `frame.w = 0` 거짓, `color "#FFF"` 거짓, 모르는 필드 거짓, `quads.length % 8 !== 0` 거짓.
  - `objectLabel`: `"가나다라마바사아자차카타파하가나다라마바사"`(21자) → `"텍스트 상자: 가나다라마바사아자차카타파하가나다라마바…"`; 결합 문자 `"é"` 는 한 글자로 센다.
  - `attachObjectRecord` 뒤 `objectRecordOf` 가 같은 기록, 다른 상태 객체에는 `undefined`.
- [ ] **Step 2: RED** — `npm test`.
- [ ] **Step 3: 구현.**
- [ ] **Step 4: GREEN** — `npm test`, `npm run typecheck`(DocState 에 필드가 늘어 다른 곳에서 나는 타입 오류는 `createDocState` 를 거치지 않고 상태를 만드는 테스트 보조뿐이어야 한다 — 그 보조만 고친다).
- [ ] **Step 5: 회귀** — `npm run verify` 한 번: 개체가 없는 상태의 저장이 2단계와 바이트 같다(엔진은 아직 objects 를 모르지만 `isPristine` 이 바뀌었으므로 확인).
- [ ] **Step 6: 커밋** — `feat(core): 개체 모델과 쪽별 개체 목록, 개체 연산`.

**로딩 상태:** 해당 없음.

---

## Task 3: 이력 합치기·자산 참조·내용 판·쪽 공간 변환 (core)

**Files:**
- Modify: `src/core/history.ts`, `src/core/coords.ts`
- Create: `src/core/asset-usage.ts`, `src/core/content-key.ts`
- Test: `src/core/history.test.ts`(있는 파일), `src/core/coords.test.ts`(있는 파일), `src/core/asset-usage.test.ts`, `src/core/content-key.test.ts`

**먼저 읽는다:** `src/core/history.ts`, `src/core/source-usage.ts`(같은 모양의 참조 세기), `src/core/coords.ts`, `src/core/view-pages.ts`.

**Interfaces:**
- Consumes: `History<S>`, `commit`, `undo`, `HISTORY_LIMIT`(`history.ts`), `DocState`, `objectsOn`(과제 2), `PageObject`, `AssetId`, `FontKey`, `ObjectId`(과제 2), `PageGeometry`, `Matrix`, `Point`, `pageViewMatrix`, `applyMatrix`, `invertMatrix`(`coords.ts`).
- Produces (`history.ts`):
```ts
export interface MergeTag { readonly key: string; readonly at: number }
/** 앞 commit 의 태그(last)와 key 가 같고 at - last.at ≤ MERGE_WINDOW_MS, h.present 가 그 commit 의 결과, h.present !== h.saved 이면 present 만 바꾼다 */
export const MERGE_WINDOW_MS = 1000;
export function commitMerged<S>(h: History<S>, next: S, tag: MergeTag, last: { tag: MergeTag; state: S } | null): History<S>;
/** 실패한 낙관적 반영 되돌리기: h.present === expected 이고 past 가 있으면 undo 하고 future 를 비운다. 아니면 h 그대로 */
export function rollback<S>(h: History<S>, expected: S): History<S>;
```
- Produces (`asset-usage.ts`):
```ts
export function assetsOf(state: DocState): ReadonlySet<AssetId>;           // 이미지 개체가 가리키는 자산
export function fontsOf(state: DocState): ReadonlySet<FontKey>;            // 텍스트 개체의 글꼴 + 텍스트가 하나라도 있으면 "sans-400"(대체 글꼴 — 설계 결정 7)
export function assetsInHistory(h: History<DocState>): ReadonlySet<AssetId>; // past ∪ present ∪ future ∪ saved
export function pageAssets(state: DocState, page: PageId): ReadonlySet<AssetId>;
export function pageFonts(state: DocState, page: PageId): ReadonlySet<FontKey>;
```
- Produces (`content-key.ts`):
```ts
export function objectSerial(o: PageObject): string;            // 객체마다 한 번 정해지는 36진 번호(WeakMap). 같은 객체 = 같은 값
export function contentKey(state: DocState, page: PageId): string; // "" 또는 serial 들을 "." 로 이은 것(그리는 순서)
export function contentKeyOf(objects: readonly PageObject[]): string;
```
- Produces (`coords.ts` 더함):
```ts
/** 쪽 공간(결정 2) → 그 쪽 PDF 기본 사용자 공간: (x + box[0], y + box[1]) */
export function pageSpaceToPdf(g: PageGeometry, p: Point): Point;
export function pdfToPageSpace(g: PageGeometry, p: Point): Point;
/** 쪽 공간 ↔ 화면(쪽 요소 왼쪽 위 기준 CSS px). 회전·확대·userUnit 을 함께 본다. 기존 pageViewMatrix 를 거친다 */
export function pageSpaceToScreen(g: PageGeometry, scale: number, p: Point): Point;
export function screenToPageSpace(g: PageGeometry, scale: number, p: Point): Point;
/** 쪽 공간 크기 → 화면 px 배율(가로·세로 같음) */
export function pageSpaceScale(g: PageGeometry, scale: number): number;
/** 쪽 공간의 보이는 크기(회전 전): [box 너비, box 높이] */
export function pageSpaceSize(g: PageGeometry): { width: number; height: number };
```

**규칙:**
- `commitMerged` 에서 합칠 수 없으면 `commit(h, next)` 와 같다. `next === h.present` 면 h 그대로(기존 `commit` 규칙).
- `rollback` 은 `HISTORY_LIMIT` 와 무관하다.
- `contentKey` 의 글자는 `[0-9a-z.]` 만(설계 결정 15). serial 은 세션 안에서 1부터 늘린다.

**Steps:**
- [ ] **Step 1: 실패하는 테스트**
  - 합치기: `{key:"nudge:a", at:0}` commit → `{key:"nudge:a", at:900}` → past 길이 1(첫 commit 만), present 는 두 번째 상태. 창은 **바로 앞에 합친 commit 의 at** 기준으로 민다: at 0 → 900 → 1800 은 차이가 900 씩이라 셋이 한 칸, 0 → 1001 은 두 칸, 0 → 1000 은 한 칸(경계 포함). key 가 다르면 두 칸. 그 사이 `markSaved` 했으면 두 칸. 그 사이 `undo` 했으면(present 가 그 commit 결과가 아님) 두 칸.
  - `rollback`: commit 한 상태를 expected 로 → present 가 앞 상태, `future` 빈 배열. expected 가 다르면 같은 이력 객체.
  - `assetsInHistory`: 넣고 지운 이미지의 자산은 past 에 있으면 들어 있다. 이력 한계(201번째 commit)로 past 에서 밀려난 상태의 자산은 빠진다.
  - `fontsOf`: `serif-700` 텍스트 하나 → `{serif-700, sans-400}`. 텍스트 없음 → 빈 집합.
  - `contentKey`: 개체 없는 쪽 `""`; 같은 개체 객체로 다시 만든 상태 → 같은 키; 개체 하나만 `updateObjects` → 그 자리 serial 만 바뀜; 순서 바꿈 → 키가 바뀜; 정규식 `/^[0-9a-z.]*$/` 를 만족.
  - 좌표: box `[10, 20, 610, 820]`, 회전 0·90·180·270, userUnit 1·2, scale 1.5 — `screenToPageSpace(pageSpaceToScreen(p)) ≈ p`(오차 1e-9). box 원점 쪽 공간 (0,0) 이 회전 0 에서 화면 왼쪽 아래 꼭짓점, 회전 90 에서 왼쪽 위 꼭짓점(쪽을 시계 방향으로 돌렸으므로)인지.
- [ ] **Step 2: RED.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: GREEN** — `npm test`, `npm run typecheck`.
- [ ] **Step 5: 커밋** — `feat(core): 이력 합치기·롤백, 자산 참조, 쪽 내용 판, 쪽 공간 좌표`.

**로딩 상태:** 해당 없음.

---

## Task 4: 개체 기하·그리기 곡선·화살촉·패널 숫자 (core)

**Files:**
- Create: `src/core/object-geometry.ts`, `src/core/ink.ts`, `src/core/arrow.ts`, `src/core/object-panel.ts`
- Test: 같은 이름의 `*.test.ts` 넷

**먼저 읽는다:** 과제 2·3 의 `objects.ts`·`coords.ts`, 스펙 4.2·4.3·5.2.

**Interfaces:**
- Consumes: `Frame`, `PageObject`, `LineObject`, `InkObject`, `MIN_OBJECT_SIZE`, `NOTE_ICON_SIZE`, `isBoxed`(과제 2), `Point`, `Box`, `Matrix`, `Rotation`, `PageGeometry`, `pageSpaceSize`(과제 3).
- Produces (`object-geometry.ts`):
```ts
export type Handle = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";
export interface PageSize { readonly width: number; readonly height: number } // 쪽 공간
/** 상자 로컬(가운데 원점, x 오른쪽, y 위) → 쪽 공간. 결정 3 의 시계 방향 각 */
export function frameMatrix(f: Frame): Matrix;
export function frameCorners(f: Frame): readonly [Point, Point, Point, Point]; // 돌리기 전 기준 왼쪽 위, 오른쪽 위, 오른쪽 아래, 왼쪽 아래
export function objectBounds(o: PageObject): Box;          // 쪽 공간 축 정렬 [x0, y0, x1, y1]. 선은 굵기 절반, 그리기는 width 절반만큼 넓힌다
export function objectCenter(o: PageObject): Point;        // 상자 = (cx, cy), 선 = 두 끝 가운데, 메모 = 아이콘 가운데, 글자 표시 = 첫 사각 영역 가운데
export function hitTest(o: PageObject, p: Point, tolerance: number): boolean; // 상자: 돌린 상자 안(+tolerance), 선: 선분 거리 ≤ 굵기/2+tolerance, 그리기: 각 꺾은선 거리, 글자 표시: 사각 영역 안, 메모: 아이콘
export function topObjectAt(objects: readonly { id: string; obj: PageObject }[], p: Point, tolerance: number): string | null; // 위(목록 끝)부터
export function objectsInRect(objects: readonly { id: string; obj: PageObject }[], rect: Box): string[]; // 경계 상자가 rect 와 겹치는 것
export function moveObject(o: PageObject, dx: number, dy: number): PageObject; // 글자 표시는 그대로 돌려준다
export function clampCenter(o: PageObject, size: PageSize): PageObject;        // 가운데가 [0,width]×[0,height] 안에 오도록 옮긴다(크기는 그대로)
export interface ResizeOptions { readonly keepRatio: boolean; readonly minSize: number } // minSize = MIN_OBJECT_SIZE / userUnit
export function resizeFrame(f: Frame, handle: Handle, pointer: Point, opts: ResizeOptions): Frame; // 맞은편 꼭짓점·변 고정, 돌린 축 기준
export function rotateFrame(f: Frame, pointer: Point, snap: boolean): Frame; // 가운데→포인터 방향. 위쪽(돌리기 전 +y)이 0°, 시계 방향. snap 이면 15° 단위
export function moveLineEnd(o: LineObject, end: "from" | "to", p: Point, snap: boolean): LineObject; // snap: 다른 끝 기준 15° 단위, 길이는 포인터까지 거리
export function snapLine(from: Point, to: Point): Point;  // to 를 from 기준 15° 단위로
export function squareFrom(start: Point, end: Point): { start: Point; end: Point }; // Shift 로 끄는 정사각형·원(긴 변에 맞춤)
export function nudgeVector(key: "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight", step: number, rotation: Rotation, userUnit: number): Point; // 화면 방향 → 쪽 공간 이동량(step 은 pt)
export const PASTE_OFFSET_PT = 10;
export function offsetForPaste(o: PageObject, size: PageSize, userUnit: number, times: number): PageObject; // (+10pt, −10pt)×times, 넘치면 clampCenter
export function rescaleForPage(o: PageObject, fromUserUnit: number, toUserUnit: number): PageObject;      // 다른 쪽에 붙일 때 pt 크기 유지
export function nextInOrder(ids: readonly string[], current: string | null, dir: 1 | -1): string | null;  // Tab 순환, 빈 목록 null
```
- Produces (`ink.ts`):
```ts
export const INK_TOLERANCE = 0.25; // 쪽 공간 단위
export function simplifyPoints(points: readonly number[], tolerance: number): number[]; // [x0,y0,x1,y1,…] RDP, 첫·끝 점은 남긴다
export type PathSeg = { readonly op: "M"; readonly p: Point } | { readonly op: "L"; readonly p: Point } | { readonly op: "C"; readonly c1: Point; readonly c2: Point; readonly p: Point };
export function smoothPath(points: readonly number[]): PathSeg[]; // 점 1개: M + L(같은 점) / 2개: M + L / 3개 이상: Catmull-Rom(장력 0.5) → C
export function inkFromStrokes(strokes: readonly (readonly number[])[], width: number): { frame: Frame; strokes: number[][] }; // 쪽 공간 점 → 줄인 뒤 상자·비율 좌표
export function inkStrokesInPage(o: InkObject): number[][]; // 비율 좌표 → 쪽 공간(frameMatrix 적용)
```
- Produces (`arrow.ts`):
```ts
export interface ArrowHead { readonly tip: Point; readonly left: Point; readonly right: Point; readonly base: Point }
export const ARROW_HALF_ANGLE_DEG = 25;
export function arrowHead(from: Point, to: Point, strokeWidth: number): ArrowHead | null; // 길이 0 이면 null
```
- Produces (`object-panel.ts`):
```ts
export interface PanelBox { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly angle: number } // pt, 결정 28
export function panelBoxOf(o: PageObject, size: PageSize, userUnit: number): PanelBox | null; // 상자 개체만(그 밖 null)
export function applyPanelBox(o: PageObject, field: keyof PanelBox, value: number, size: PageSize, userUnit: number): PageObject; // 범위 밖은 가까운 허용값, NaN 은 그대로
```

**규칙(정확히):**
- `frameMatrix(f)` = θ = angle·π/180, `[cos θ, −sin θ, sin θ, cos θ, cx, cy]`.
- `resizeFrame`: 포인터를 상자 로컬로 옮겨 맞은편을 고정하고 새 너비·높이를 정한 뒤 `minSize` 아래로 내려가지 않게 한다(넘어 뒤집히지 않는다). `keepRatio` 면 모서리 손잡이는 큰 쪽 변화에 맞춰 원래 비율, 변 손잡이는 다른 변을 비율대로 바꾸되 가운데 축을 유지한다.
- `rotateFrame`: 결과 각은 `[0, 360)` 로 정규화, snap 이면 `Math.round(a / 15) * 15 % 360`.
- `clampCenter`: 상자 개체는 cx, cy 를 자르고, 선은 두 끝을 같은 양만큼, 메모는 at 을 같은 양만큼 옮긴다.
- `nudgeVector`: 화면에서 본 방향 기준. 쪽 공간 이동량 = 화면 방향을 쪽 회전(시계 방향 rotation)의 역으로 돌리고 `step / userUnit` 을 곱한다. 예: 회전 0, ArrowRight → (+1, 0); 회전 90, ArrowRight → (0, +1)(쪽을 시계 방향으로 90° 돌리면 화면 오른쪽은 쪽 공간 위쪽); ArrowUp 회전 0 → (0, +1).
- `arrowHead`: 길이 `L = min(max(8, 4 × strokeWidth), 선분 길이)`, 반각 25°. `tip = to`, `base = to − L·u`(u = from→to 단위 벡터), `left/right = tip − L·u ± L·tan(25°)·n`(n = u 를 왼쪽으로 90° 돌린 것; left 가 +n). 선은 from → base 로 그린다(촉 끝이 뭉뚝해지지 않게).
- `smoothPath`(Catmull-Rom → 베지어): 점 P0…Pn 에서 구간 Pi→Pi+1 의 제어점 `c1 = Pi + (Pi+1 − Pi−1)/6`, `c2 = Pi+1 − (Pi+2 − Pi)/6`(끝에서는 없는 이웃을 그 끝점으로 둔다).
- `inkFromStrokes`: 모든 획을 `simplifyPoints(…, INK_TOLERANCE)` 한 뒤 경계 상자를 잡고, 너비·높이가 `MIN_OBJECT_SIZE` 보다 작으면 가운데를 유지한 채 그 값으로 넓힌다. angle 0.
- `panelBoxOf`: `x = (cx − w/2)·userUnit`, `y = (size.height − (cy + h/2))·userUnit`(위에서 잰 값), `w·userUnit`, `h·userUnit`, `angle`. 돌린 상자도 돌리기 전 상자의 값이다.

**Steps:**
- [ ] **Step 1: 실패하는 테스트**
  - `frameMatrix({cx:0,cy:0,w:2,h:2,angle:90})` 로 (1,0) → (0,−1)(오차 1e-12).
  - `resizeFrame`: angle 0, `{cx:50,cy:50,w:20,h:10}` 의 `se` 를 (70, 40)으로 → `{cx:55, cy:47.5, w:30, h:15}`(맞은편 nw (40,55) 고정). 같은 조작에 `keepRatio` → w:h = 2:1 유지. `e` 를 왼쪽 너머로 끌면 w = minSize.
  - angle 90 상자에서 `e` 손잡이(화면에서 아래쪽)를 끌 때 로컬 x 로 자란다.
  - `rotateFrame` snap: 포인터가 7° → 0°, 8° → 15°, −10° → 345°.
  - `clampCenter`: 가운데 (−5, 10) → (0, 10).
  - `nudgeVector` 네 회전 × 네 방향 표(16칸)를 그대로 테스트에 적는다. userUnit 2 에서 1pt = 0.5 단위.
  - `simplifyPoints`: 직선 위 100점 → 2점; 허용 오차 0.25 에서 0.3 튀는 점은 남고 0.2 는 빠진다.
  - `smoothPath`: 점 3개 → `M, C, C`. 점 1개 → `M, L` 같은 점.
  - **무작위 시험**(시드 고정 mulberry32 를 테스트 안에 짧게 둔다, 1,000판): 임의 상자·각·손잡이·포인터로 `resizeFrame` 결과가 늘 `w,h ≥ minSize` 이고 유한수; 임의 점열의 `simplifyPoints` 결과 각 원점과 결과 꺾은선 사이 거리 ≤ 0.25 + 1e-9; `screen ↔ page` 왕복(과제 3)과 `frameMatrix` 역행렬 왕복 오차 1e-9.
  - `arrowHead((0,0),(100,0), 1.5)` → L = 8, base (92,0), left (92, 8·tan25°). 길이 5 선 → L = 5.
  - `panelBoxOf`: 쪽 높이 800, `{cx:100, cy:700, w:50, h:20}` userUnit 1 → `{x:75, y:90, w:50, h:20}`; `applyPanelBox(…,"y",100)` → cy = 690.
- [ ] **Step 2: RED.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: GREEN** — `npm test`, `npm run typecheck`.
- [ ] **Step 5: 커밋** — `feat(core): 개체 기하·그리기 줄이기와 곡선·화살촉·패널 숫자`.

**로딩 상태:** 해당 없음.

---

## Task 5: 개체 써넣기 — 도형·선·그리기·이미지 (engine)

**Files:**
- Create: `src/engine/page-append.ts`, `src/engine/content-ops.ts`, `src/engine/draw-content.ts`, `src/engine/draw-images.ts`, `src/engine/draw-objects.ts`
- Modify: `src/engine/build-flatten.ts`(감싸기·이름을 `page-append.ts` 로 옮김), `src/engine/errors.ts`, `src/app/download-text.ts`(오류 문구 두 줄만)
- Test: `src/engine/page-append.test.ts`, `src/engine/content-ops.test.ts`, `src/engine/draw-objects.test.ts`, 기존 `src/engine/build-flatten*.test.ts`(그대로 통과해야 한다), `src/app/download-text.test.ts`(있는 파일)

**먼저 읽는다:** `src/engine/build-flatten.ts`(특히 `PageNames`·`appendDraws`), `src/engine/build-flatten-geom.ts`(`num`·`contentBalance`·`withoutExcessQ`), `src/engine/errors.ts`, `src/engine/test-support/` 목록(`synthetic-pdf.ts`·`pdfjs-view.ts`), `docs/superpowers/spike/2026-12-13-stage3-precheck-results.md` 의 (c) 절(결정 S3), `node_modules/@cantoo/pdf-lib/src/api/PDFDocument.ts` 의 `embedJpg`·`embedPng`, `src/core/objects.ts`·`ink.ts`·`arrow.ts`·`object-geometry.ts`.

**Interfaces:**
- Consumes: `contentBalance`, `withoutExcessQ`, `num`, `Balance`(`build-flatten-geom.ts`), `PageObject`, `ShapeObject`, `LineObject`, `InkObject`, `ImageObject`, `TextObject`, `MarkObject`, `NoteObject`, `Color`, `ObjectId`, `AssetId`, `ObjectKind`(과제 2), `frameMatrix`(과제 4), `smoothPath`, `inkStrokesInPage`(과제 4), `arrowHead`(과제 4), `PageGeometry`(`coords.ts`), `EngineError`(`errors.ts`).
- Produces (`page-append.ts`):
```ts
export type ResourceCategory = "XObject" | "Properties" | "Font" | "ExtGState";
export class PageNames { constructor(c: PDFContext, leaf: PDFDict); add(cat: ResourceCategory, prefix: string, value: PDFObject): string }
/** 기존 내용을 q…Q 로 감싸고 body(names) 가 만든 연산자를 뒤에 붙인다. 내용을 읽지 못하면(contentBalance null) false 이고 아무것도 바꾸지 않는다 */
export function wrapAndAppend(c: PDFContext, leaf: PDFDict, body: (names: PageNames) => string): boolean;
```
- Produces (`content-ops.ts`): `fmt(x: number): string`(1e-4 로 반올림한 뒤 `num`), `rgbOf(c: Color): [number, number, number]`(0~1), `colorOps(c: Color, stroke: boolean): string`(`"r g b RG"`/`"r g b rg"`), `matrixOp(m: Matrix): string`(`"a b c d e f cm"`), `pathOps(segs: readonly PathSeg[]): string`, `ellipseOps(w: number, h: number): string`(가운데 원점, 베지어 4개, κ = 0.5522847498).
- Produces (`draw-content.ts`): `shapeOps(o: ShapeObject, gs: string | null): string`, `lineOps(o: LineObject, gs: string | null): string`, `inkOps(o: InkObject, gs: string | null): string`, `imageOps(o: ImageObject, xobject: string, gs: string | null): string` — 모두 `q … Q` 로 닫힌 한 덩어리(쪽 공간 좌표 그대로, 원점 옮김은 바깥에서).
- Produces (`draw-images.ts`):
```ts
export interface ImagePayload { readonly format: "jpeg" | "png"; readonly bytes: Uint8Array; readonly width: number; readonly height: number }
export class ImageShelf { constructor(pdf: PDFDocument, images: ReadonlyMap<AssetId, ImagePayload>); ref(asset: AssetId): Promise<PDFRef> } // 자산마다 한 번 embed
```
- Produces (`draw-objects.ts`):
```ts
export interface ObjectTarget { readonly leaf: PDFPageLeaf; readonly pageRef: PDFRef; readonly geometry: PageGeometry; readonly objects: readonly { readonly id: ObjectId; readonly obj: PageObject }[] }
export interface ObjectAssets { readonly images: ReadonlyMap<AssetId, ImagePayload>; readonly text: TextWriter | null; readonly annots: AnnotWriter | null }
export interface WriteReport { readonly pages: number; readonly objects: number; readonly fallbackChars: number; readonly missingChars: number }
export async function writePageObjects(pdf: PDFDocument, targets: readonly ObjectTarget[], assets: ObjectAssets, now: Date): Promise<WriteReport>;
/** 텍스트(과제 7)·주석(과제 8)이 채울 자리. 이 과제에서는 타입만 둔다 */
export interface TextWriter { draw(o: TextObject, names: PageNames): { ops: string; fallbackChars: number; missingChars: number } }
export interface AnnotWriter { add(target: ObjectTarget, id: ObjectId, o: MarkObject | NoteObject, now: Date): void }
```
- Produces (`errors.ts`): `EngineErrorCode` 에 `"content-unwrappable"`, `"object-unwritable"` 를 더한다.
- Produces (`download-text.ts` 의 `REASON_BY_CODE`): `"content-unwrappable": () => "이 쪽의 원래 내용을 읽지 못해, 넣은 내용을 그 쪽에 쓸 수 없습니다"`, `"object-unwritable": () => "넣은 내용 가운데 파일에 쓰지 못한 것이 있습니다"`.

**규칙(정확히):**
- `build-flatten.ts` 는 `PageNames`·`appendDraws` 를 지우고 `page-append.ts` 를 쓴다. `appendDraws` 의 출력(머리 스트림 `"q\n"`, 꼬리 `"\n" + (openText ? "ET\n" : "") + "Q\n"×suffixQ + body + "\n"`)은 **바이트까지 그대로**다 — 굳히기 기존 테스트와 `npm run verify` 의 굳히기 결과가 지킨다.
- 한 쪽의 꼬리 본문(`writePageObjects` 가 만드는 `body`) = `"1 0 0 1 {x0} {y0} cm\n"`(x0,y0 = `geometry.box[0]`, `box[1]`; 둘 다 0 이면 이 줄을 뺀다) + 개체마다 연산 덩어리(그리는 순서, `"\n"` 로 이음). 글자 표시·메모는 본문에 넣지 않고 `assets.annots.add` 로 보낸다(쪽 내용에 그릴 개체가 하나도 없으면 `wrapAndAppend` 를 부르지 않는다).
- 불투명도 < 1 이면 `<< /Type /ExtGState /ca a /CA a >>` 를 문서마다 값별로 한 번 만들어(지도 `Map<number, PDFRef>`) 이름 접두사 `MPGs` 로 단다. 덩어리 안 맨 앞 `/{이름} gs`.
- 사각형: `q {frameMatrix} cm {선} {채움} {−w/2} {−h/2} {w} {h} re {B|S|f} Q`. 선 없음 + 채움 없음은 그리지 않는다(빈 덩어리). 선은 `{strokeWidth} w`, 이음 기본(0 J 0 j).
- 타원: 같은 틀에 `ellipseOps(w, h)` 후 `B|S|f`.
- 선: `q {stroke RG} {w} w 1 J {from} m {끝} l S Q`. 화살표면 `0 J` 로 from → `base` 를 긋고 `{tip} m {left} l {right} l h f`(채움 색 = 선 색) — `arrowHead` 가 null 이면 화살촉 없이 선만.
- 그리기: `q {color RG} {width} w 1 J 1 j` + 획마다 `pathOps(smoothPath(쪽 공간 점))` + `S` + `Q`. 점 하나인 획은 `M` + `L`(같은 점)로 둥근 점을 찍는다.
- 이미지: `q {frameMatrix} cm {w} 0 0 {h} {−w/2} {−h/2} cm /{MPIm 이름} Do Q`.
- 같은 자산을 여러 번 놓아도 `ImageShelf.ref` 는 같은 `PDFRef`(문서 안 이미지 객체 하나 — 스펙 5.2).
- 감싸기 실패(`wrapAndAppend` 가 false) → `throw new EngineError("content-unwrappable", …)`. 자산이 지도에 없거나 `embedJpg/Png` 가 던지면 `EngineError("object-unwritable", …)`. 텍스트 개체인데 `assets.text` 가 null, 글자 표시·메모인데 `assets.annots` 가 null 이면 `EngineError("object-unwritable", …)`(과제 7·8 이 채운다).
- 개체 종류별 쓰기 함수 표는 `satisfies Record<ObjectKind, …>` 로 묶어 종류가 늘면 타입 오류가 나게 한다.
- 결과는 실행마다 같은 바이트다(무작위 이름·시간을 쓰지 않는다 — `now` 는 주석 날짜에만).

**Steps:**
- [ ] **Step 1: 옮기기 먼저** — `page-append.ts` 로 옮기고 `build-flatten.ts` 가 쓰게 한 뒤 `npm test` 가 그대로 통과하는지 본다(이 단계는 동작 변화가 없으므로 RED 없음 — 옮김 커밋 `refactor(engine): 감싸기·자원 이름을 page-append 로 옮김`).
- [ ] **Step 2: 실패하는 테스트**(`draw-objects.test.ts` — 합성 문서는 `src/engine/test-support/synthetic-pdf.ts` 로 만들고 그림은 같은 폴더의 PDF.js 길로 그린다):
  - 빨강 채움 사각형 `{cx:100,cy:100,w:40,h:20,angle:0}` → 저장 후 (100,100) 화소가 빨강, (100,115) 는 흰색.
  - angle 90 사각형 → (100,115) 가 빨강(세로로 섰으므로).
  - box 가 `[50 50 662 842]` 인 쪽에 `{cx:10,cy:10,…}` → PDF 좌표 (60,60) 에 그려진다.
  - 불투명도 0.5 둘·0.3 하나 → `ExtGState` 객체 2개.
  - 같은 자산 이미지 둘 → 결과의 `/Subtype /Image` 객체 1개.
  - 원래 내용 스트림 객체(번호·바이트)가 그대로이고 `/Contents` 가 `[q, …원래, 꼬리]`.
  - 두 쪽이 한 `/Resources` 사전을 나눠 쓰는 문서에서 1쪽에만 개체 → 2쪽 자원 사전에 `MPGs`·`MPIm` 이름 없음.
  - 짝 없는 `Q` 가 있는 쪽 → 그 스트림만 사본, 그림은 원래 내용 + 사각형.
  - `contentBalance` 가 null 이 되는 쪽(풀 수 없는 필터의 내용) → `content-unwrappable`.
  - 같은 입력 두 번 → 같은 바이트.
  - 텍스트 개체 + `assets.text: null` → `object-unwritable`.
  - `content-ops`: `fmt(1/3)` = `"0.3333"`, `fmt(-0.00001)` = `"0"`, `fmt(1e21)` 에 `e` 없음.
- [ ] **Step 3: RED.**
- [ ] **Step 4: 구현.**
- [ ] **Step 5: GREEN** — `npm test`, `npm run typecheck`.
- [ ] **Step 6: 회귀** — `npm run verify` 한 번(굳히기 결과 바이트가 옮기기 전과 같다).
- [ ] **Step 7: 커밋** — `feat(engine): 개체 써넣기(도형·선·그리기·이미지)와 감싸기 공용화`.

**로딩 상태:** 해당 없음.

---

## Task 6: 저장 경로 연결과 쪽 미리보기 요청 (engine)

**Files:**
- Create: `src/core/preview-state.ts`, `src/engine/object-assets.ts`, `src/engine/page-preview.ts`
- Modify: `src/engine/build.ts`, `src/engine/build-notices.ts`(`RewriteReport` 에 필드 하나만), `src/engine/protocol.ts`, `src/engine/session.ts`, `src/engine/worker-handler.ts`, `src/engine/client.ts`, `src/engine/engine-connection.ts`
- Test: `src/core/preview-state.test.ts`, `src/engine/build-objects.test.ts`, `src/engine/page-preview.test.ts`, `src/engine/session.test.ts`·`client.test.ts`(있는 파일)

**먼저 읽는다:** `src/engine/build.ts`(`rewritePipeline`·`buildDocument`), `src/engine/build-pages.ts`(`PageRebuild.kept` 는 `state.order` 순서의 쪽 객체 번호), `src/engine/page-geometry.ts`(`pageGeometry`), `src/engine/rewrite.ts`·`rewrite-io.ts`, `src/engine/protocol.ts`, `src/engine/session.ts`, `src/engine/worker-handler.ts`, `src/engine/client.ts`, `src/engine/engine-connection.ts`(`Job`·`needs`·`docTail`·`cancelBuilds`), 보고서 (a) 절(결정 S1), `src/core/page-ops.ts` 의 `subsetState`.

**Interfaces:**
- Consumes: `writePageObjects`, `ObjectTarget`, `ObjectAssets`, `WriteReport`, `ImagePayload`(과제 5), `DocState`, `objectsOn`, `hasObjects`(과제 2), `subsetState`(`page-ops.ts`), `pageGeometry`(`page-geometry.ts`), `normalizeDocument`, `saveRewrite`, `reopenForRewrite`.
- Produces (`src/core/preview-state.ts`):
```ts
/** 한 쪽짜리 미리보기 상태: subsetState(state, [page]) 에 그 쪽 rotation 0. 바탕(base)·그 쪽의 원본만 sources 에 남는다 */
export function previewState(state: DocState, page: PageId): DocState;
```
- Produces (`protocol.ts`):
```ts
export interface AssetPayload {
  readonly images: Readonly<Record<AssetId, ImagePayload>>;
  readonly fonts: Readonly<Partial<Record<FontKey, Uint8Array>>>;
}
export const EMPTY_ASSETS: AssetPayload;
export interface PreviewOutput { readonly bytes: ArrayBuffer; readonly fallbackChars: number; readonly missingChars: number }
// EngineRequest: build 에 `assets: AssetPayload` 를 더하고, 새 종류
//   | { id: number; type: "preview"; sourceId: string; state: DocState; assets: AssetPayload }   // sourceId = 화면이 쥔 바탕
// EngineResponse: | { id: number; ok: true; type: "preview"; result: PreviewOutput }
```
- Produces (`client.ts`의 `EngineClient`): `preview(state: DocState, assets: AssetPayload, signal?: AbortSignal): Promise<PreviewOutput>`; `build(…)` 에 `assets: AssetPayload` 인자를 더한다(기존 인자 순서 뒤에 — 실제 시그니처를 읽고 맞춘다).
- Produces (`build.ts`): `rewritePipeline(sources, state, now, assets: AssetPayload = EMPTY_ASSETS)`, `buildDocument(sources, state, opts?: { forceRewrite?: boolean; now?: Date; assets?: AssetPayload })`.
- Produces (`build-notices.ts`): `RewriteReport` 에 `objects: WriteReport | null`.
- Produces (`object-assets.ts`): `makeObjectAssets(pdf: PDFDocument, payload: AssetPayload): Promise<ObjectAssets>` — 이 과제에서는 `images` 지도만 채우고 `text: null`, `annots: null`(과제 7·8 이 같은 함수 안을 채운다).
- Produces (`page-preview.ts`): `buildPreview(held: Held, state: DocState, assets: AssetPayload): Promise<PreviewOutput>`(`Held` 는 `session.ts` 의 것 — 이름을 확인하고 쓴다).

**규칙:**
- `rewritePipeline` 순서: `reopenForRewrite → rebuildPages → settleDependents → dropUsageRights → discardRemoved → (hasObjects(state) 이면) writePageObjects → touchModDate`. 대상은 `rebuilt.kept[i]` 와 `state.order[i]` 를 짝지어 그 쪽 개체가 있는 것만, `geometry = pageGeometry(그 쪽 leaf)`.
- 개체가 없으면 `writePageObjects` 를 부르지 않고 `report.objects = null`(2단계와 바이트 같음 — `npm run verify` 가 지킨다).
- `buildPreview` 는 S1 결과대로 한 길만 만든다:
  - `copy`: 워커가 원본마다 정규화본(`normalizeDocument` 결과 바이트를 `PDFDocument.load`)을 처음 필요할 때 만들어 **최근 둘까지**만 든다(`drop-source`·`close` 때 버림). `PDFDocument.create()` → 원본 쪽이면 `copyPages(정규화본, [sourceIndex])`(그 쪽의 `/Rotate` 는 그대로 둔다 — 화면은 `getViewport({ rotation })` 의 절대 회전으로 그린다), 빈 쪽이면 `addPage([width, height])` → `writePageObjects` → `saveRewrite`.
  - `subset`: `rewritePipeline(held.sources, state, now, assets)` → `saveRewrite`.
  - 어느 길이든 암호를 걸지 않고 `/ModDate` 를 고정 값(`new Date(0)`)으로 둔다(미리보기 바이트가 시간에 따라 바뀌지 않게).
- 연결(`engine-connection.ts`): `preview` 는 문서 요청 줄(`docTail`)에 서고 `needs` 는 그 상태의 원본들이다(재열기 기계를 그대로 탄다). `cancelBuilds` 는 preview 를 취소하지 않는다. `signal` 이 줄에서 기다리는 동안 끊기면 보내지 않고 `EngineError("cancelled")` 로 끝내고, 이미 보냈으면 결과를 버리고 같은 오류로 끝낸다. 워커에 닿으면 줄을 넘긴다(build 와 같이 `job.done`).
- `assets` 는 transfer 목록에 넣지 않는다(설계 결정 14).

**Steps:**
- [ ] **Step 1: 실패하는 테스트**
  - `previewState`: 3쪽 상태에서 회전 90 인 2쪽 → order `[2쪽]`, rotation 0, 그 쪽 개체만, 다른 원본 없음.
  - `build-objects.test.ts`: 개체 없는 상태 `buildDocument` 결과가 과제 전 결과와 같은 바이트(같은 `now`). 개체 하나 있는 상태 → 그 쪽에만 꼬리 스트림. 개체 있는 쪽을 지운 상태 → 결과에 `MPGs`·`MPIm` 없음. 쪽 순서 바꾼 상태 → 개체가 옮긴 쪽을 따라감(그림으로 확인). 암호 문서(`src/engine/test-support/fixtures.ts` 의 암호 표본)에 이미지 개체 → 같은 암호로 열리고 그림이 있다.
  - `page-preview.test.ts`: 원본 쪽(원본 `/Rotate 90`) 미리보기의 한 쪽 그림을 `getViewport({ rotation: 90 })` 로 그린 것 = 같은 개체로 `buildDocument` 한 결과의 그 쪽 그림(화소 같음). 빈 쪽 미리보기도 같은 비교. 같은 입력 두 번 → 같은 바이트.
  - 연결: 가짜 전송으로 preview 가 줄에 서고, `cancelBuilds()` 가 preview 를 끝내지 않으며, 줄에서 기다리는 중 `signal.abort()` → `cancelled` 이고 전송에 나가지 않는다.
- [ ] **Step 2: RED.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: GREEN** — `npm test`, `npm run typecheck`.
- [ ] **Step 5: 회귀** — `npm run verify` 한 번.
- [ ] **Step 6: 시간 재기** — 보고서 (a) 의 문서 셋으로 Node 에서 preview 한 번 시간을 재 과제 보고에 적는다(300ms 를 넘으면 그 수치와 원인 짐작을 적는다 — 고치는 것은 과제 19).
- [ ] **Step 7: 커밋** — `feat(engine): 저장 경로에 개체 써넣기를 잇고 쪽 미리보기 요청을 더함`.

**로딩 상태:** 해당 없음(엔진).

---

## Task 7: 글꼴·줄 나눔·텍스트 써넣기 (engine)

**Files:**
- Modify: `package.json`, `package-lock.json`(설치로), `src/engine/object-assets.ts`(`text` 채우기), `src/engine/protocol.ts`(`layout-text`), `src/engine/session.ts`, `src/engine/worker-handler.ts`, `src/engine/client.ts`, `src/engine/engine-connection.ts`, `src/engine/errors.ts`, `src/app/download-text.ts`(오류 문구 한 줄), `scripts/third-party-notices.mjs`, `public/THIRD-PARTY-NOTICES.md`(스크립트로 다시 만듦)
- Create: `src/core/text-wrap.ts`, `src/engine/font-shelf.ts`, `src/engine/text-layout.ts`, `src/engine/draw-text.ts`
- Test: `src/core/text-wrap.test.ts`, `src/engine/text-layout.test.ts`, `src/engine/draw-text.test.ts`, `scripts/third-party-notices.test.mjs`(있는 파일)

**먼저 읽는다:** 보고서 (b) 절(결정 S2), `docs/fonts.md`, `node_modules/@cantoo/pdf-lib/src/api/PDFDocument.ts` 의 `registerFontkit`·`embedFont`, `src/core/embedders/CustomFontEmbedder.ts`·`CustomFontSubsetEmbedder.ts`(`customName`, `encodeText`, `widthOfTextAtSize`), `src/types/fontkit.ts`, 설치 뒤 `node_modules/@cantoo/fontkit/dist/index.d.ts`, `scripts/third-party-notices.mjs`, `vite.config.ts`(`build.license`).

**설치:** `npm install --save-exact @cantoo/fontkit@2.0.12`(기존 의존처럼 정확한 판). 설치 전 `npm view @cantoo/fontkit@2.0.12 license dependencies` 로 MIT·의존 넷(`brotli`·`dfa`·`fflate`·`restructure`)을 다시 확인하고, 다르면 멈추고 보고한다. `package-lock.json` 에 다른 패키지 판 변화가 없는지 `git diff --stat package-lock.json` 과 내용으로 확인한다.

**Interfaces:**
- Consumes: `TextObject`, `FontKey`, `FONT_KEYS`, `TextAlign`(과제 2), `frameMatrix`(과제 4), `PageNames`(과제 5), `TextWriter`, `ObjectAssets`(과제 5), `AssetPayload`(과제 6), `fmt`·`colorOps`·`matrixOp`(과제 5).
- Produces (`src/core/text-wrap.ts`):
```ts
export interface WrapLine { readonly text: string; readonly width: number; readonly hard: boolean } // text 는 끝 공백을 뺀 것, hard = 이 줄 뒤가 "\n"
export const NO_LINE_START: ReadonlySet<string>;
export function isCjk(grapheme: string): boolean;
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): WrapLine[];
```
- Produces (`font-shelf.ts`):
```ts
export const FONT_TAGS: Readonly<Record<FontKey, string>>; // 설계 결정 8 의 여섯 글자
export class FontShelf {
  static create(payload: AssetPayload["fonts"]): Promise<FontShelf>;   // fontkit 을 동적 import 하고 열쇠마다 한 번 푼다(워커 안에서 열쇠별 캐시)
  has(key: FontKey): boolean;
  font(key: FontKey): FontkitFont;                                      // 설치본 타입 이름을 확인해 쓴다
  bytes(key: FontKey): Uint8Array;
  fontkit(): Fontkit;                                                   // pdf.registerFontkit 에 줄 감싼 객체(같은 바이트면 푼 글꼴을 다시 쓴다)
}
```
- Produces (`text-layout.ts`):
```ts
export interface TextRun { readonly font: FontKey; readonly text: string; readonly missing: boolean }
export interface LaidLine { readonly runs: readonly TextRun[]; readonly width: number; readonly x: number; readonly baseline: number } // 상자 로컬(가운데 원점)
export interface TextLayout { readonly lines: readonly LaidLine[]; readonly height: number; readonly fallbackChars: number; readonly missingChars: number }
export function layoutText(input: { text: string; font: FontKey; size: number; lineHeight: number; align: TextAlign; width: number }, shelf: FontShelf): TextLayout;
```
- Produces (`draw-text.ts`): `createTextWriter(pdf: PDFDocument, shelf: FontShelf): TextWriter`.
- Produces (`protocol.ts`): 요청 `| { id: number; type: "layout-text"; input: { text: string; font: FontKey; size: number; lineHeight: number; align: TextAlign; width: number }; fonts: AssetPayload["fonts"] }`, 응답 `| { id: number; ok: true; type: "layout-text"; result: TextMeasure }`, `export interface TextMeasure { readonly height: number; readonly width: number; readonly lineCount: number; readonly fallbackChars: number; readonly missingChars: number }`(width = 가장 긴 줄 너비 — 과제 17 의 글자 서명이 쓴다).
- Produces (`client.ts`): `layoutText(input, fonts): Promise<TextMeasure>`.
- Produces (`errors.ts`): `"font-unavailable"`. (`download-text.ts`): `"font-unavailable": () => "글꼴 파일이 준비되지 않아 글을 쓸 수 없습니다"`.

**규칙(정확히):**
- `wrapText`:
  1. `"\r\n"`·`"\r"` → `"\n"`, `"\t"` → `" "`. `"\n"` 으로 나눈 문단마다 따로 나눈다(빈 문단도 빈 줄 하나, `hard: true` — 마지막 문단만 `hard: false`).
  2. 글자 단위는 `Intl.Segmenter(undefined, { granularity: "grapheme" })`.
  3. 나눌 수 있는 자리: 공백 덩어리 **뒤**, 그리고 앞뒤 글자가 **둘 다** `isCjk`(한글 음절 U+AC00–D7A3, 한글 자모 U+1100–11FF·U+3130–318F, 한자 U+3400–4DBF·U+4E00–9FFF·U+F900–FAFF, 가나 U+3040–30FF)인 사이. 단 다음 글자가 `NO_LINE_START` 면 그 자리에서는 나누지 않는다.
  4. 줄 너비는 끝 공백을 뺀 글의 `measure`. 끝 공백은 너비를 넘어도 그 줄에 매단다.
  5. 나눌 자리만으로 한 줄이 `maxWidth` 를 넘는 덩어리는 글자 단위로 나누되 한 줄에 적어도 한 글자.
  6. `NO_LINE_START` = `) ] } 〉 》 」 』 】 〕 〗 〙 〛 ） ］ ｝ 、 。 ， ． ・ ： ； ？ ！ ー … ‥ , . ; : ! ? % ’ ” · ｣`(각 글자 하나씩).
- `layoutText`:
  - 글자(grapheme)마다 글꼴: 그 글자의 코드 포인트가 모두(변이 선택자 U+FE00–FE0F·ZWJ U+200D 제외) 고른 글꼴에 있으면(`hasGlyphForCodePoint`) 고른 글꼴, 아니면 `sans-400` 에 모두 있으면 `sans-400`(`fallbackChars` +1), 아니면 고른 글꼴(`missing: true`, `missingChars` +1). 공백·줄바꿈은 세지 않는다.
  - 폭: 같은 글꼴이 이어지는 덩어리마다 `font.layout(덩어리).glyphs` 의 `advanceWidth` 합 × size / `unitsPerEm`(pdf-lib `widthOfTextAtSize` 와 같은 식 — 설치본 `CustomFontEmbedder.widthOfTextAtSize` 확인).
  - 줄 간격 `pitch = size × lineHeight`, 높이 `= 줄 수 × pitch`. 고른 글꼴의 `ascent`·`descent`(단위 `unitsPerEm`)로 `A = ascent × size / upm`, `D = −descent × size / upm`, i 번째 줄(0부터) 기준선 `y = h/2 − i × pitch − (pitch − (A + D)) / 2 − A`(h = 높이). x: 왼쪽 `−w/2`, 가운데 `−width/2`, 오른쪽 `w/2 − width`(w = 상자 너비).
- `TextWriter.draw`: 글꼴은 문서마다 열쇠별 한 번 `pdf.embedFont(shelf.bytes(key), { subset: <S2 결과>, customName: `${FONT_TAGS[key]}+${postscriptName}` })`. 연산 = `q {gs} {frameMatrix} cm {color rg} BT` + 줄마다 `1 0 0 1 {x} {baseline} Tm` + 덩어리마다 `/{이름} {size} Tf {pdfFont.encodeText(덩어리)} Tj` + `ET Q`. 이름 접두사 `MPFt`.
- `object-assets.ts`: `payload.fonts` 가 비어 있지 않으면 `FontShelf.create` → `pdf.registerFontkit(shelf.fontkit())` → `text = createTextWriter(pdf, shelf)`. 텍스트 개체의 글꼴(또는 `sans-400`)이 payload 에 없으면 `EngineError("font-unavailable")`.
- `layout-text` 요청은 원본이 필요 없다: 연결은 문서 요청 줄에 세우되 재열기를 기다리지 않는다(`drive` 의 재열기 조건에 넣지 않는다).
- 고지: `scripts/third-party-notices.mjs` 의 `BUNDLED` 에 `@cantoo/fontkit` 과, `npm run build` 뒤 `dist/THIRD-PARTY-LICENSES.md`(vite `build.license`)에 실제로 나온 그 의존을 더하고 `public/THIRD-PARTY-NOTICES.md` 를 스크립트로 다시 만든다.

**Steps:**
- [ ] **Step 1: 설치**(위) → `npm test` 가 그대로 통과하는지 확인 → 커밋 `chore: @cantoo/fontkit 2.0.12 설치(전체 설계 3.2 승인 범위)`.
- [ ] **Step 2: 실패하는 테스트**
  - `wrapText`(측정 = 글자 수 × 10): `"가나다라마바"` 너비 35 → `["가나다", "라마바"]`; `"hello world foo"` 너비 60 → `["hello", "world", "foo"]`(끝 공백은 줄 글에서 빠짐); `"가나다。라"` 너비 30 → `["가나다。", "라"]`(마침표가 앞 줄에 붙음); `"abcdefghij"` 너비 35 → `["abc","def","ghi","j"]`; `"PDF는좋다"` 너비 40 → `["PDF는", "좋다"]`(라틴–한글 사이는 나누지 않으므로 `PDF는` 이 한 덩어리 4글자); `"가\n\n나"` → 세 줄(가운데 빈 줄, 앞 둘 `hard: true`); 결합 문자 `"é"` 는 한 글자.
  - `layoutText`(실제 글꼴 — `public/fonts/` 의 파일을 테스트에서 읽는다): `sans-400` 12pt "가" 한 줄 높이 = 12 × 1.4. `pen-400` 에 없는 글자(보고서 (b) 에서 찾은 실제 예)를 넣으면 `fallbackChars` 1. 어느 글꼴에도 없는 `"\u{1F600}"` → `missingChars` 1.
  - `draw-text`: 저장한 PDF 를 `pdftotext` 로 읽으면 넣은 글 그대로(한글·라틴·기호). `/BaseFont` 가 `/MPSNSR+…`. 같은 입력 두 번 → 같은 바이트. PDF.js 그림에서 상자 안에 잉크 화소.
  - 연결: `layoutText` 가 원본을 열지 않은 연결(재열기 필요 상태)에서도 재열기 없이 답한다.
- [ ] **Step 3: RED.**
- [ ] **Step 4: 구현.**
- [ ] **Step 5: GREEN** — `npm test`, `npm run typecheck`, `npm run build`(그 뒤 `dist/assets/` 의 첫 화면 번들 파일에 fontkit 이 들어가지 않았는지 — 번들 파일에서 `restructure` 나 fontkit 의 고유 문자열을 찾아 없음을 확인하고, 찾은 문자열을 보고에 적는다).
- [ ] **Step 6: 고지 다시 만들기** — `node scripts/third-party-notices.mjs`(실제 실행 방법은 스크립트 머리를 읽고 따른다) → 그 테스트 통과.
- [ ] **Step 7: 회귀** — `npm run verify` 한 번.
- [ ] **Step 8: 커밋** — `feat(engine): 보유 글꼴로 텍스트 상자 쓰기(부분 글꼴·줄 나눔·대체 글꼴)`.

**로딩 상태:** 해당 없음(엔진).

---

## Task 8: 형광펜·밑줄·취소선·메모 주석과 새 저장 알림 (engine)

**Files:**
- Create: `src/engine/draw-annots.ts`
- Modify: `src/engine/object-assets.ts`(`annots` 채우기), `src/engine/build-notices.ts`, `src/engine/build.ts`(알림 연결이 그곳이면), `src/app/download-text.ts`(알림 문구 셋 — `NOTICE_TEXT` 가 `satisfies Record<BuildNotice, …>` 라 같은 과제에서 채운다)
- Test: `src/engine/draw-annots.test.ts`, `src/engine/build-notices.test.ts`(있는 파일), `src/app/download-text.test.ts`

**먼저 읽는다:** `src/engine/build-notices.ts`(`BuildNotice`·`BuildDetail`·`EMPTY_DETAIL`·`dependentNotices`), `src/engine/encrypt-strings.ts` 머리 주석(저장 때 모든 문자열 암호화), `src/engine/rewrite-io.ts`, `src/app/download-text.ts`(`NOTICE_TEXT`·`num`), `node_modules/@cantoo/pdf-lib/src/core/objects/PDFString.ts`(`fromDate`)·`PDFHexString.ts`(`fromText`), 보고서 (d) 절(결정 S4).

**Interfaces:**
- Consumes: `AnnotWriter`, `ObjectTarget`, `ObjectAssets`(과제 5), `MarkObject`, `NoteObject`, `NOTE_ICON_SIZE`(과제 2), `fmt`·`rgbOf`(과제 5), `WriteReport`(과제 5), `RewriteReport.objects`(과제 6).
- Produces (`draw-annots.ts`):
```ts
export const HIGHLIGHT_ALPHA: number;     // S4 결과(가정 0.5)
export const NOTE_FLAGS = 28;              // Print(4) | NoZoom(8) | NoRotate(16)
export const MARK_FLAGS = 4;               // Print
export function createAnnotWriter(pdf: PDFDocument): AnnotWriter;
export function markAppearance(o: MarkObject, offset: Point): { rect: Box; ops: string }; // 쪽 PDF 좌표의 Rect 와 모양 연산
export function noteAppearanceOps(color: Color): string;
```
- Produces (`build-notices.ts`): `BuildNotice` 에 `"text-fallback" | "text-missing" | "untagged-additions"`; `BuildDetail` 에 `readonly fallbackChars: number; readonly missingChars: number`(`EMPTY_DETAIL` 은 0).
- Produces (`download-text.ts` `NOTICE_TEXT`):
  - `"text-fallback": (d) => \`고른 글꼴에 없는 글자 ${num(d.fallbackChars)}자를 본고딕 보통으로 찍었습니다.\``
  - `"text-missing": (d) => \`찍지 못한 글자 ${num(d.missingChars)}자가 있습니다. 보유 글꼴에 없는 글자라 네모로 찍힙니다.\``
  - `"untagged-additions": () => "넣은 내용에는 접근성 태그가 없습니다."`

**규칙(정확히):**
- 주석은 `ObjectTarget.leaf` 의 `/Annots` 를 **새 배열**(기존 항목 + 새 주석 참조)로 바꿔 단다(나눠 쓰는 배열을 고치지 않는다). 순서는 그 쪽 개체 순서.
- 글자 표시 사전: `/Type /Annot /Subtype /Highlight|/Underline|/StrikeOut /Rect [..] /QuadPoints [..] /C [r g b] /F 4 /M (날짜) /NM (modifypdf-{개체 번호}) /P {쪽 참조} /AP << /N {모양} >>`. 좌표는 쪽 공간 + box 원점(`geometry.box[0]`, `box[1]`). `/T`(글쓴이)는 넣지 않는다.
- 모양 스트림: Form XObject, `/BBox` = Rect, `/Matrix` 없음(단위), 자원 `/ExtGState << /MPAg0 << /Type /ExtGState … >> >>`.
  - 형광펜: 그래픽 상태 `/BM /Multiply /ca HIGHLIGHT_ALPHA`, 연산 `/MPAg0 gs {색 rg}` + 사각 영역마다 `UL m UR l LR l LL l h f`.
  - 밑줄·취소선: 사각 영역마다 아래 변 벡터 `b = LR − LL`, 위 방향 `u = UL − LL`, 두께 `t = max(0.5, 0.07 × |u|)`. 밑줄 중심선 `LL + 0.1·u`, 취소선 중심선 `LL + 0.5·u`. 중심선을 따라 `b` 길이, `u` 방향으로 두께 `t` 인 사각형을 채운다. 그래픽 상태는 `/ca 1`.
- 메모 사전: `/Subtype /Text /Rect [x, y−20, x+20, y]`(x, y = `at` + box 원점) `/Contents {PDFHexString.fromText(글)} /C [r g b] /F 28 /Name /Comment /Open false /M … /NM … /P … /AP << /N {모양} >>`. 모양(`/BBox [0 0 20 20]`): `{색 rg} 0.5 0.5 19 19 re f 0 0 0 RG 0.75 w 0.5 0.5 19 19 re S 4 14 m 16 14 l 4 10 m 16 10 l 4 6 m 12 6 l S`.
- 날짜는 `PDFString.fromDate(now)`. 미리보기는 `new Date(0)`(과제 6).
- 알림(`dependentNotices` 또는 그 곁): `report.objects` 가 있고 `fallbackChars > 0` → `text-fallback`, `missingChars > 0` → `text-missing`, 결과 카탈로그에 `/StructTreeRoot` 가 남아 있고 개체가 하나라도 있으면 `untagged-additions`. `detail.fallbackChars`·`missingChars` 를 채운다.
- 암호 문서: 주석 문자열은 `saveRewrite` 의 저장 때 문자열 암호화가 맡는다(따로 하지 않는다).

**Steps:**
- [ ] **Step 1: 실패하는 테스트**
  - 형광펜 하나를 넣은 저장 → PDF.js `getAnnotations()` 에 `subtype: "Highlight"`, `quadPoints`, `color` 가 넣은 값. `/T` 키가 결과 바이트에 없다(`/T (` 와 `/T <` 를 찾는다 — 원본에 있던 것은 빼고 센다).
  - 글자 위 형광펜의 그림(PDF.js·poppler): 글자 화소가 검정에 가깝게 남는다(밝기 ≤ 96), 바탕은 노랑 계열.
  - 메모: 암호 문서(테스트 픽스처의 열기 암호 표본)에 메모 `"비밀 메모"` → 결과 바이트에 `"비밀 메모"` 의 UTF-16BE 평문이 없고, 같은 암호로 연 PDF.js 의 `contentsObj.str` 이 `"비밀 메모"`.
  - 메모 `/F` 28, 글자 표시 `/F` 4, `/NM` 이 `modifypdf-obj-1` 꼴.
  - 나눠 쓰는 `/Annots` 배열을 가진 두 쪽 문서에서 1쪽에만 주석 → 2쪽 `/Annots` 항목 수 그대로.
  - 알림: 대체 글자 2자 → `text-fallback` 과 `detail.fallbackChars` 2, 문구 `"고른 글꼴에 없는 글자 2자를 본고딕 보통으로 찍었습니다."`. 태그 문서(테스트 픽스처에 `/StructTreeRoot` 를 가진 것 — 없으면 합성)에 개체 → `untagged-additions`. 태그 없는 문서 → 없음.
- [ ] **Step 2: RED.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: GREEN** — `npm test`, `npm run typecheck`.
- [ ] **Step 5: poppler 확인** — 위 저장 결과를 `pdftoppm` 으로 그려 형광펜 색과 글자 화소를 같은 기준으로 확인(테스트에 넣거나, poppler 가 없을 때 건너뛰는 기존 방식을 따른다).
- [ ] **Step 6: 회귀** — `npm run verify` 한 번.
- [ ] **Step 7: 커밋** — `feat(engine): 형광펜·밑줄·취소선·메모 주석(모양 스트림 포함)과 새 저장 알림`.

**로딩 상태:** 해당 없음(엔진).

---

## Task 9: 화면이 미리보기 PDF 를 그린다 (viewer)

**Files:**
- Create: `src/viewer/preview-store.ts`, `src/ui/usePreviewDemand.ts`
- Modify: `src/core/view-pages.ts`, `src/core/render-plan.ts`, `src/viewer/render-slots.ts`, `src/viewer/page-renderer.ts`, `src/viewer/thumbnail-renderer.ts`, `src/viewer/page-text-cache.ts`, `src/ui/useDrawSources.ts`, `src/ui/PageView.tsx`, `src/ui/DocumentPane.tsx`, `src/ui/ThumbnailPanel.tsx`(또는 썸네일이 그림 원천을 받는 곳), `src/ui/useFindSearch.ts`(또는 찾기가 쪽 글을 읽는 곳)
- Test: `src/core/view-pages.test.ts`, `src/core/render-plan.test.ts`, `src/viewer/preview-store.test.ts`, `src/viewer/render-slots.test.ts`·`page-text-cache.test.ts`(있는 파일)

**먼저 읽는다:** 위 파일 전부, `src/viewer/load-document.ts`(`loadNormalizedForDisplay`·`closeDocument`), `src/viewer/close-hooks.ts`, `docs/stage3-notes.md` 2절(그림 키·글자 열쇠·`ViewPage`).

**Interfaces:**
- Consumes: `contentKey`(과제 3), `DocState`, `PageId`.
- Produces (`view-pages.ts`): `ViewPage` 에 `readonly content: string`(그 쪽 `contentKey`). `textKey(page)` 는 `content !== ""` 이면 `previewTextKey(page.id, page.content)`, 아니면 기존 규칙. `export function previewKey(page: PageId, content: string): string`(= `` `${page}#${content}` ``), `export function previewTextKey(page: PageId, content: string): string`(= `` `preview:${previewKey(page, content)}` ``).
- Produces (`render-plan.ts`): `renderKey(scale: number, dpr: number, rotation: Rotation, content: string): string` = `` `${scale}@${dpr}@${rotation}@${content}` ``. `sameRotation(a, b)` 는 세 번째 필드를 비교한다. `planRenders` 는 내용 판만 바뀐 쪽의 그림을 놓지 않는다(회전이 바뀐 쪽만 놓는 기존 규칙 그대로).
- Produces (`render-slots.ts`): `DrawSource` 에 `readonly content: string`. `PageRenderView` 에 `readonly src: DrawSource | null`(지금 보이는 그림을 그린 원천 — 글자층이 이것을 따른다).
- Produces (`preview-store.ts`):
```ts
export type PreviewStatus = "loading" | "ready" | "failed";
export interface PreviewEntry { readonly status: PreviewStatus; readonly pdf: PDFDocumentProxy | null; readonly error: unknown }
export type PreviewMaker = (signal: AbortSignal) => Promise<ArrayBuffer>;
export interface PreviewStore {
  get(key: string): PreviewEntry | undefined;
  ensure(key: string, page: PageId, make: PreviewMaker): void;   // 없으면 만든다. loading·ready 면 아무것도 안 함. failed 는 retry 로만 다시
  retry(key: string): void;
  latestReady(page: PageId): { key: string; pdf: PDFDocumentProxy } | null; // 그 쪽의 마지막으로 준비된 것
  keep(keys: ReadonlySet<string>): void;   // 이 밖의 것 가운데 오래된 것부터 닫아 최대 개수를 지킨다(진행 중은 끊는다)
  subscribe(listener: () => void): () => void;
  clear(): void;                            // 전부 닫는다(문서를 닫을 때)
}
export const PREVIEW_CACHE_MAX = 32;
export function createPreviewStore(load: (bytes: Uint8Array, signal: AbortSignal) => Promise<PDFDocumentProxy>): PreviewStore;
```
- Produces (`usePreviewDemand.ts`): `usePreviewDemand(pages: readonly ViewPage[], wanted: ReadonlySet<PageId>, request: (page: PageId, content: string) => void): void` — 그릴 쪽(본문·썸네일이 원하는 쪽) 가운데 `content !== ""` 인 쪽마다 `request`. `request` 는 과제 10 이 준다(이 과제에서는 props 로 받는 자리만 만든다).
- Produces (`useDrawSources.ts`의 `resolve`): 개체 없는 쪽은 지금 그대로(`content: ""`). 개체 있는 쪽은 ① `store.get(previewKey(id, content))` 가 ready → `{ pdf, pageIndex: 0, rotation: drawRotation, content }` ② 아니면 `store.latestReady(id)` → 그 원천(그 키의 content) ③ 아니면 원래 쪽(원본 쪽은 원본 정규화본, 빈 쪽은 null) — ②③ 동안 덧그리기 층(과제 12)이 개체를 보인다. 또 "중간 키"(설계 결정 21)를 위해 `resolve` 는 `override: ReadonlyMap<PageId, string>`(쪽 → 보일 내용 판)를 받아 그 키를 ①의 키로 쓴다.

**규칙:**
- 미리보기 바이트는 `loadNormalizedForDisplay` 로 연다(정규화본과 같은 읽기). 닫기는 `closeDocument`.
- 글자층: `PageView` 는 props 의 `pdf`·`sourceIndex` 대신 `PageRenderView.src` 의 `pdf`·`pageIndex` 로 글자층을 만든다(보이는 그림과 같은 원천). 글자층 캐시 열쇠는 `content` 가 있으면 `previewTextKey`.
- `page-text-cache.ts` 의 `resolve(source)` 는 `preview:` 로 시작하는 열쇠도 받는다(스토어의 ready 문서, 없으면 null). 찾기는 null 인 미리보기 열쇠의 쪽에 `request` 를 부르고 스토어를 구독해 준비되면 그 쪽을 읽는다. 미리보기가 failed 면 원래 쪽 글로 찾는다.
- 빈 쪽에 개체가 있으면 `DocumentPane` 은 `BlankPageView` 대신 `PageView` 로 그린다.
- 썸네일 그림도 같은 `resolve` 를 쓴다(스펙 4.4).
- 스토어 항목이 failed 이면 `resolve` 는 ②③으로 내려가고, 과제 10 이 롤백·오류 표시를 맡는다. 실패한 쪽의 2단계 "다시 시도"는 그 쪽의 미리보기 `retry` 를 부른다.

**Steps:**
- [ ] **Step 1: 실패하는 테스트**
  - `viewPages`: 개체 있는 쪽의 `content` 가 `contentKey` 와 같고, 없는 쪽 `""`. `textKey` 가 `preview:p1#1.2` 꼴.
  - `renderKey(1, 2, 90, "a.b")` = `"1@2@90@a.b"`; `sameRotation("1@2@90@a", "2@2@90@b")` 참; `planRenders` 에서 내용 판만 바뀐 쪽은 `release` 에 없고 `render` 에 있다.
  - `preview-store`(가짜 load·make): ensure 두 번 → make 한 번; ready 뒤 `latestReady`; failed 뒤 ensure 는 다시 만들지 않고 retry 는 만든다; `keep` 으로 33번째가 들어오면 가장 오래된 비-keep 항목이 닫힌다(가짜 문서의 `destroy` 호출 수); 진행 중 항목을 keep 밖으로 밀면 signal 이 끊긴다.
  - `render-slots`: 보인 그림의 `src` 가 그 그림을 그린 원천.
- [ ] **Step 2: RED.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: GREEN** — `npm test`, `npm run typecheck`, `npm run build`.
- [ ] **Step 5: 브라우저 확인**(개체가 아직 없으므로 회귀만): 개발 서버 5183 에서 표본 문서를 열어 확대·회전·찾기·글자 선택·썸네일이 2단계와 같게 동작하고 콘솔 오류 0.
- [ ] **Step 6: 커밋** — `feat(viewer): 개체 있는 쪽을 미리보기 PDF 로 그리는 자리(그림 키에 내용 판)`.

**로딩 상태:** 미리보기를 기다리는 쪽 → 새 표시 없음(이미 보이는 그림을 지우지 않고 덧그리기 층이 최종 모습을 보인다 — 스펙 4.5 첫 줄). 처음 여는 쪽의 스켈레톤은 2단계 그대로.

---

## Task 10: 앱 상태·개체 편집·자산·클립보드·미리보기 흐름 (app)

**Files:**
- Create: `src/app/object-reduce.ts`, `src/app/object-edit.ts`, `src/app/object-ids.ts`, `src/app/object-text.ts`, `src/app/asset-store.ts`, `src/app/asset-release.ts`, `src/app/engine-payload.ts`, `src/app/object-clipboard.ts`, `src/app/preview-flow.ts`, `src/app/interim-store.ts`
- Modify: `src/app/app-store.ts`, `src/app/edit-reduce.ts`, `src/app/wire-app.ts`, `src/app/download.ts`, `src/app/extract.ts`, `src/app/split-run.ts`
- Test: 새 파일마다 `*.test.ts`, `src/app/edit-reduce.test.ts`·`download.test.ts`·`extract.test.ts`·`split-run.test.ts`(있는 파일)

**먼저 읽는다:** `src/app/app-store.ts`, `src/app/edit-reduce.ts`(`afterMove`·`reduceHistory`·`EDIT_TYPES`), `src/app/page-edit.ts`(같은 모양의 편집 묶음), `src/app/source-release.ts`(같은 모양의 놓기 감시), `src/app/wire-app.ts`, `src/app/edit-text.ts`, `src/app/export-busy.ts`, `src/app/download.ts`·`extract.ts`·`split-run.ts` 의 `engine.build` 부르는 곳, 과제 2·3·6·9 의 Produces.

**Interfaces:**
- Consumes: 과제 2(`addObject`·`addObjects`·`updateObjects`·`removeObjects`·`reorderObjects`·`OrderMove`·`pageOfObject`·`attachObjectRecord`·`objectRecordOf`·`objectLabel`·`PageObject`·`ObjectId`·`AssetId`·`FontKey`), 과제 3(`commitMerged`·`rollback`·`MergeTag`·`assetsInHistory`·`pageAssets`·`pageFonts`·`assetsOf`·`fontsOf`·`contentKey`), 과제 4(`offsetForPaste`·`rescaleForPage`·`moveObject`·`clampCenter`·`nudgeVector`·`PASTE_OFFSET_PT`), 과제 6(`previewState`·`AssetPayload`·`EngineClient.preview`·`build` 의 `assets`), 과제 7(`EngineClient.layoutText`), 과제 9(`PreviewStore`·`previewKey`·`createPreviewStore`).
- Produces (`app-store.ts` 상태 — 모두 `initialEditView` 쪽 묶음에 더해 문서를 열고 닫을 때 초기화):
```ts
export type ToolId = "select" | "text" | "image" | "signature" | "rect" | "ellipse" | "line" | "arrow" | "draw" | "highlight" | "underline" | "strike" | "note";
export const STICKY_TOOLS: ReadonlySet<ToolId>; // draw, highlight, underline, strike
export interface ObjectSelection { readonly page: PageId | null; readonly ids: readonly ObjectId[] }
export const EMPTY_OBJECT_SELECTION: ObjectSelection;
// AppState 에 더함:
//   tool: ToolId; objectSel: ObjectSelection; mergeTail: { tag: MergeTag; state: DocState } | null;
//   lastObjectCommit: DocState | null;                      // 마지막 개체 commit 이 만든 상태(롤백 조건 — 설계 결정 20)
//   objectStatus: { seq: number; text: string } | null;     // 상태 알림(눈에 보이는 알림 없음)
//   objectError: { seq: number; text: string } | null;      // 눈에 보이는 오류 알림(롤백·그림 실패 등)
```
- Produces (`object-reduce.ts`의 동작 — `AppAction` 에 더함):
```ts
export type ObjectAction =
  | { type: "tool"; tool: ToolId }
  | { type: "object-select"; page: PageId | null; ids: readonly ObjectId[] }
  | { type: "object-commit"; next: DocState; merge?: MergeTag; select: ObjectSelection; status: string }
  | { type: "object-rollback"; expected: DocState; reason: string }
  | { type: "object-error"; text: string }
  | { type: "object-error-dismiss" };
export function reduceObject(state: AppState, action: ObjectAction): AppState;
export function isObjectAction(a: AppAction): a is ObjectAction; // satisfies Record<ObjectAction["type"], true> 로 종류 표
```
- Produces (`object-edit.ts`):
```ts
export interface ObjectEdit {
  blockReason(): string | null;                         // 보기 전용·끼워 넣는 중·문서 없음
  add(page: PageId, obj: PageObject): ObjectId | null;  // 새 번호, 막히면 null
  addMany(page: PageId, objs: readonly PageObject[]): ObjectId[];
  addAcross(items: readonly { page: PageId; obj: PageObject }[]): ObjectId[]; // 여러 쪽에 한 번에(이력 한 칸, 기록의 page 는 첫 항목의 쪽)
  change(changes: Readonly<Record<ObjectId, PageObject>>, merge?: { key: string }): void;
  remove(ids: readonly ObjectId[]): void;
  duplicate(ids: readonly ObjectId[]): void;            // 같은 쪽, (+10pt, −10pt)
  reorder(ids: readonly ObjectId[], move: OrderMove): void;
  nudge(ids: readonly ObjectId[], key: "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight", big: boolean): void; // merge key "nudge:<ids>"
  copy(ids: readonly ObjectId[], cut: boolean): void;
  paste(page: PageId): void;
  canPaste(): boolean;
  select(page: PageId | null, ids: readonly ObjectId[]): void;
  setTool(tool: ToolId): void;
}
export function createObjectEdit(store: AppStore, deps: { ids: ObjectIds; clipboard: ObjectClipboard; geometryOf: (page: PageId) => PageGeometry | undefined; now: () => number }): ObjectEdit;
```
- Produces (`object-ids.ts`): `export interface ObjectIds { object(): ObjectId; asset(): AssetId }`, `createObjectIds(): ObjectIds`(`obj-1`, `obj-2`…, `img-1`…).
- Produces (`asset-store.ts`):
```ts
export interface StoredImage { readonly payload: ImagePayload; readonly bitmap: ImageBitmap | null }
export interface AssetStore { put(id: AssetId, image: StoredImage): void; get(id: AssetId): StoredImage | undefined; release(keep: ReadonlySet<AssetId>): void; clear(): void; subscribe(l: () => void): () => void }
export function createAssetStore(): AssetStore; // release 는 놓는 그림의 bitmap.close()
```
- Produces (`asset-release.ts`): `watchAssetRelease(store: AppStore, assets: AssetStore, extraKeep: () => ReadonlySet<AssetId>): () => void` — 이력이 바뀔 때 `assetsInHistory ∪ extraKeep()` 밖을 놓는다(클립보드·최근 서명이 `extraKeep`).
- Produces (`engine-payload.ts`):
```ts
export interface FontSource { bytes(key: FontKey): Uint8Array | null }
export function payloadForPage(state: DocState, page: PageId, assets: AssetStore, fonts: FontSource): AssetPayload;
export function payloadForState(state: DocState, assets: AssetStore, fonts: FontSource): AssetPayload;
export class MissingAssetError extends Error {}  // 자산·글꼴이 창고에 없을 때(있어서는 안 된다 — 이중 안전)
```
- Produces (`object-clipboard.ts`): `export interface ObjectClipboard { set(items: readonly { obj: PageObject; userUnit: number }[]): void; items(): readonly { obj: PageObject; userUnit: number }[]; token: string; pasteCount: number; assets(): ReadonlySet<AssetId> }`, `createObjectClipboard(): ObjectClipboard`(token 은 `crypto.randomUUID()`).
- Produces (`interim-store.ts`): `export interface InterimStore { set(page: PageId, state: DocState | null): void; get(page: PageId): DocState | null; contents(): ReadonlyMap<PageId, string>; subscribe(l: () => void): () => void }`, `createInterimStore()` — 조작 중인 개체를 뺀 상태(설계 결정 21). `contents()` 는 과제 9 `resolve` 의 `override`.
- Produces (`preview-flow.ts`): `createPreviewFlow(deps: { store: AppStore; engine: EngineClient; previews: PreviewStore; assets: AssetStore; fonts: FontSource; interim: InterimStore }): { request(page: PageId, content: string): void; dispose(): void }`.
- Produces (`object-text.ts`): 아래 문구 상수와 `objectStatusText(verb: ObjectVerb, labels: readonly string[]): string`.
- Produces (`wire-app.ts`의 `App`): `objects: ObjectEdit`, `assets: AssetStore`, `previews: PreviewStore`, `previewFlow`, `interim: InterimStore`, `clipboard: ObjectClipboard`, `fonts: FontSource`(과제 15 가 바꿔 끼우기 전까지는 늘 null 을 주는 `NO_FONTS` — 그동안 텍스트 개체를 만드는 길이 없다).

**규칙(정확히):**
- 문구(`object-text.ts`):
  - 넣기 `"넣었습니다: {이름}"`, 여럿 `"개체 {n}개를 넣었습니다"`; 지우기 `"지웠습니다: {이름}"`·`"개체 {n}개를 지웠습니다"`; 바꾸기 `"바꿨습니다: {이름}"`; 순서 `"순서를 바꿨습니다: {이름}"`; 붙여넣기 `"개체 {n}개를 붙여넣었습니다"`; 복제 `"개체 {n}개를 복제했습니다"`; 복사 `"개체 {n}개를 복사했습니다"`; 잘라내기 = 복사 문구 뒤 지우기(한 칸).
  - 롤백 `"미리보기를 만들지 못해 방금 한 조작을 되돌렸습니다. {이유}"`(이유 = 2단계 `failureReason` 의 엔진 오류 문구).
  - 막힘 `OBJECT_VIEW_ONLY_REASON = "보기 전용 문서라 내용을 넣거나 고칠 수 없습니다"`, `OBJECT_INSERTING_REASON = "PDF 를 끼워 넣는 동안에는 내용을 넣거나 고칠 수 없습니다"`, `OBJECT_NO_DOC_REASON`(2단계 `NO_DOC_REASON` 을 그대로 쓴다).
- `object-commit`: `editLock` 이 있거나 `viewOnly` 면 무시(2단계 `reduceHistory` 와 같은 막기). `merge` 가 있으면 `commitMerged(history, next, merge, state.mergeTail)`, 없으면 `commit`. 그 뒤 `mergeTail = merge ? { tag: merge, state: next } : null`, `lastObjectCommit` = 결과 `present`. 선택은 `action.select`, `objectStatus` 는 `status`. 넣기(`objectRecordOf(next)?.verb === "add" | "paste"`)이고 지금 도구가 `STICKY_TOOLS` 에 없으면 `tool = "select"`. 쪽 선택(`selection`)·지금 쪽은 건드리지 않는다.
- 실행 취소·다시 실행(`afterMove` 를 넓힌다): 그 칸(undo 면 되돌리기 전 상태, redo 면 다시 한 뒤 상태)의 `objectRecordOf` 가 있으면 개체 길 — `objectSel` = 그 기록의 `ids` 가운데 결과 상태에 있는 것(쪽은 기록의 쪽), 그 쪽이 결과에 있고 지금 쪽이 아니면 그 쪽으로 간다(`editScroll.goTo`), 쪽 선택은 그대로, 알림은 2단계 문구(`UNDO_NOTICE_TEXT`·`REDO_NOTICE_TEXT`). 기록이 쪽 편집이면 2단계 길 그대로 + `objectSel` 에서 결과에 없는 번호를 뺀다. 둘 다 `mergeTail = null`, `lastObjectCommit = null`(쪽 편집 commit 도 `lastObjectCommit = null`).
- 모든 commit 뒤 `objectSel` 의 번호 가운데 상태에 없는 것은 뺀다(쪽을 지워 개체가 사라진 경우).
- `object-rollback`: `rollback(history, expected)` 가 이력을 바꿨으면 `objectError = { text: 롤백 문구 }`, `objectSel` 정리, `mergeTail = null`. 바꾸지 않았으면 그대로.
- `preview-flow.request(page, content)`: 쓸 상태 = 지금 `present` 의 그 쪽 내용 판이 `content` 면 `present`, 아니면 `interim.get(page)` 의 내용 판이 `content` 면 그 상태, 둘 다 아니면 아무것도 하지 않는다(지난 키). `previews.ensure(previewKey(page, content), page, signal => engine.preview(previewState(쓸 상태, page), payloadForPage(쓸 상태, page, assets, fonts), signal).then(r => r.bytes))`. 실패가 `cancelled` 가 아니고, 실패한 키가 **그때의** `present` 의 그 쪽 내용 판이며, `present === lastObjectCommit` 이면 `object-rollback`(expected = 그 present). 그 밖은 아무것도 하지 않는다(과제 9 의 실패 표시가 맡는다).
- `download.ts`·`extract.ts`·`split-run.ts`: `engine.build(상태, …, payloadForState(상태, assets, fonts))`. `MissingAssetError` 는 실패 문구 `"넣은 그림이나 글꼴을 찾지 못해 결과 파일을 만들지 못했습니다"` 로 보인다.
- 2단계 쪽 편집이 개체를 지운 경우(쪽 지우기)에도 자산은 이력에 남아 있으므로 놓지 않는다(`assetsInHistory`).

**Steps:**
- [ ] **Step 1: 실패하는 테스트**
  - `reduceObject`: 넣기 commit → `objectSel` 이 새 개체, 도구가 rect 였으면 select 로, draw 였으면 draw 그대로. 보기 전용 문서에서 commit 무시.
  - 합치기: `nudge:obj-1` 을 at 0·500·900 세 번 → 이력 칸 1, 그 뒤 실행 취소 한 번에 처음 자리.
  - 실행 취소: 개체 지우기를 되돌리면 그 개체가 `objectSel`, 쪽 선택 그대로, 알림 `"실행 취소했습니다"`. 다른 쪽에 있는 개체면 `editScroll.goTo` 가 그 쪽.
  - 쪽 지우기로 고른 개체가 사라지면 `objectSel` 이 빈다.
  - 롤백: commit 뒤 같은 present 로 rollback → 앞 상태와 오류 문구. 그 사이 다른 commit 이 있었으면(present 가 다름) 바뀌지 않음.
  - `preview-flow`(가짜 엔진·스토어): 지난 키 요청은 엔진을 부르지 않는다; 실패 → 롤백 동작이 한 번 나간다; `cancelled` 실패는 롤백하지 않는다; interim 상태의 키는 그 상태로 미리보기를 만든다.
  - `asset-release`: 넣은 그림을 지우고 실행 취소할 수 있는 동안 놓지 않고, 이력 한계로 밀려나면 놓는다; 클립보드에 있으면 놓지 않는다.
  - `object-edit.paste`: userUnit 1 쪽에서 복사해 userUnit 2 쪽에 붙이면 쪽 공간 크기가 반, 위치는 (+10pt, −10pt), 세 번 붙이면 30pt 비켜남(`pasteCount`).
  - `payloadForPage`: 그 쪽 그림만 싣고, 텍스트가 있으면 그 글꼴 + `sans-400`.
  - `download`: 개체 있는 상태의 build 에 자산 짐이 실린다.
- [ ] **Step 2: RED.**
- [ ] **Step 3: 구현.** `wire-app.ts` 에서 미리보기 스토어를 만들고(`loadNormalizedForDisplay` 로 연다) 문서를 닫을 때 `previews.clear()`·`assets.clear()`(2단계 `sourceCloseHooks` 를 쓰는 자리 옆).
- [ ] **Step 4: GREEN** — `npm test`, `npm run typecheck`, `npm run build`.
- [ ] **Step 5: 커밋** — `feat(app): 개체 편집 상태·이력 합치기·롤백·자산 창고·미리보기 흐름`.

**로딩 상태:** 이 과제는 화면을 그리지 않는다. 미리보기 기다림은 과제 9·12 의 규칙(덧그리기 유지), 롤백 오류는 과제 11 이 보인다.

---

## Task 11: 넣기 도구 줄·속성 패널 틀·단축키 가르기 (ui)

**Files:**
- Create: `src/ui/InsertToolbar.tsx`, `src/ui/InsertToolbar.css`, `src/ui/tool-icons.tsx`, `src/ui/PropertiesPanel.tsx`, `src/ui/PropertiesPanel.css`, `src/ui/props-sections.tsx`, `src/ui/useObjectAnnouncement.ts`, `src/ui/tool-meta.ts`
- Modify: `src/ui/Editor.tsx`, `src/ui/Editor.css`, `src/ui/Toolbar.tsx`(넣기 도구 줄을 둘 자리만 — 기존 버튼은 그대로)
- Test: `src/ui/tool-meta.test.ts`, `src/app/shortcuts.test.ts`(가르기 함수를 거기 둘 경우)

**먼저 읽는다:** `src/ui/Editor.tsx`(`useEditorKeys`·`.editor__props`), `src/ui/Toolbar.tsx`·`useRovingToolbar.ts`·`toolbar-button.ts`·`HistoryButtons.tsx`(막힘 이유를 이름표 뒤 ` — {이유}` 로 붙이는 방식), `src/app/shortcuts.ts`, `src/ui/useShortcuts.ts`, `src/ui/useStatusAnnouncement.ts`·`LiveStatus.tsx`, `src/ui/DismissibleNotice.tsx`, 과제 4 `object-panel.ts`, 과제 10 Produces.

**Interfaces:**
- Consumes: `ToolId`, `ObjectEdit`, `ObjectSelection`, `AppState.tool`·`objectSel`·`objectStatus`·`objectError`(과제 10), `panelBoxOf`·`applyPanelBox`·`PanelBox`(과제 4), `objectLabel`, `isBoxed`, `OPACITY_MIN`(과제 2), `toolbarButtonProps`, `useRovingToolbar`.
- Produces (`tool-meta.ts`):
```ts
export interface ToolMeta { readonly id: ToolId; readonly label: string }
export const TOOLS: readonly ToolMeta[]; // 아래 순서와 이름 그대로
export function toolBlockReason(viewOnly: boolean, inserting: boolean): string | null; // OBJECT_VIEW_ONLY_REASON / OBJECT_INSERTING_REASON / null
export function routeBracket(action: "rotate-left" | "rotate-right", objectSelected: boolean, focusInDocPane: boolean): "page-rotate" | "object-backward" | "object-forward";
```
- Produces (`props-sections.tsx`): `export function PropsSection(props: { kind: ObjectKind | null; tool: ToolId; … }): JSX.Element | null` — 종류·도구별 칸을 고르는 한 곳. 이 과제는 공통 칸만 두고, 과제 13~17 이 자기 종류의 줄을 한 줄씩 더한다.
- Produces (`PropertiesPanel.tsx`): `PropertiesPanel(props: { state: AppState; objects: ObjectEdit; geometryOf: (page: PageId) => PageGeometry | undefined })`.

**규칙(정확히):**
- 도구 순서와 이름: `선택`, `텍스트`, `이미지`, `서명`, `사각형`, `타원`, `선`, `화살표`, `그리기`, `형광펜`, `밑줄`, `취소선`, `메모`. 도구 모음 이름 `"넣기 도구"`(`role="toolbar"`, 2단계 "문서 도구" 아래 줄). 켜진 도구는 `aria-pressed="true"`. 막히면 모든 버튼(선택 빼고) `aria-disabled` + 이름표 `"{이름} — {이유}"`, 도구는 선택으로.
- 아이콘은 SVG 직접(`tool-icons.tsx`), `aria-hidden="true"`.
- Esc(문서 영역·도구 줄에서, 글 입력 중이 아닐 때): 도구가 선택이 아니면 선택으로, 선택이면 개체 선택 해제(과제 12 의 키 처리와 같은 함수를 쓴다).
- ⌘/Ctrl+[ ]: `useEditorKeys` 의 `rotate-left`·`rotate-right` 처리에서 `routeBracket` 으로 가른다 — 개체를 골랐고 `document.activeElement` 가 `[data-doc-pane]` 안이면 `[` = `objects.reorder(ids, "backward")`, `]` = `"forward"`, 아니면 2단계 쪽 회전.
- 속성 패널(`aside.editor__props`):
  - 아무것도 고르지 않았고 도구가 선택이면 접는다(`data-collapsed="true"`, 너비 0, 안의 칸 없음; 제목 `h2 "속성"` 은 화면 낭독기용으로 남긴다).
  - 개체 하나(상자 개체): 숫자 칸 `가로 위치`·`세로 위치`·`너비`·`높이`(pt, 소수 1자리)·`회전`(°, 정수), `불투명도`(%, 5 단위, 5~100) — `panelBoxOf`·`applyPanelBox`. 바꾸기는 Enter·칸 벗어나기에 commit, merge 키 `prop:{번호}:{칸}`.
  - 선: `불투명도`·`선 색`·`굵기`(과제 13 의 칸)만, 글자 표시: `색`, 메모: `색`.
  - 순서 단추 `맨 뒤로`·`뒤로`·`앞으로`·`맨 앞으로`, 그리고 `복제`·`지우기`. 여럿 골랐으면 `"개체 {n}개"` 제목과 `복제`·`지우기`만. 글자 표시는 `지우기`만(순서·복제 없음 — 스펙 4.2), 메모는 `지우기`.
  - 도구가 켜져 있고 고른 것이 없으면 그 도구의 기본값 칸(과제 13~17 이 채운다).
- 상태 알림: `objectStatus` 가 바뀌면 `LiveStatus` 로 읽는다(`useObjectAnnouncement`). `objectError` 는 문서 영역 위 `DismissibleNotice`(닫기 단추) + 읽기.

**Steps:**
- [ ] **Step 1: 실패하는 테스트** — `TOOLS` 의 순서·이름 13개; `toolBlockReason(true, false)` = `"보기 전용 문서라 내용을 넣거나 고칠 수 없습니다"`; `routeBracket` 네 조합(개체 고름×문서 영역 포커스).
- [ ] **Step 2: RED.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: GREEN** — `npm test`, `npm run typecheck`, `npm run build`.
- [ ] **Step 5: 브라우저 확인**(5183, Playwright): 도구 줄이 보이고 화살표 키로 도구 사이를 옮기며(로빙), Enter 로 켜면 `aria-pressed` 가 바뀐다. 보기 전용 문서(2단계 표본)에서 모두 막히고 이름표에 이유. 패널이 접혀 있다. 썸네일에 포커스를 두고 ⌘] → 쪽이 돈다(개체가 아직 없으므로 회귀). 콘솔 오류 0.
- [ ] **Step 6: 커밋** — `feat(ui): 넣기 도구 줄과 속성 패널 틀, 개체 순서·쪽 회전 단축키 가르기`.

**로딩 상태:** 해당 없음(기다리는 데이터 없음).

---

## Task 12: 공통 조작부와 가벼운 미리보기 층 (ui)

**Files:**
- Create: `src/core/object-drag.ts`, `src/ui/ObjectLayer.tsx`, `src/ui/ObjectLayer.css`, `src/ui/ObjectHandles.tsx`, `src/ui/ObjectSketch.tsx`, `src/ui/sketch-shapes.tsx`, `src/ui/useObjectPointer.ts`, `src/ui/useObjectKeys.ts`, `src/ui/useObjectClipboard.ts`, `src/ui/useKeyboardPlace.ts`
- Modify: `src/ui/PageView.tsx`(개체 층 자식 하나), `src/ui/Editor.tsx`(개체 층에 넘길 것), `src/ui/props-sections.tsx`(없음 — 공통 칸은 과제 11)
- Test: `src/core/object-drag.test.ts`, `src/ui/useObjectKeys` 의 순수 부분은 `src/core/object-drag.test.ts` 에 함께

**먼저 읽는다:** `src/ui/PageView.tsx`, `src/ui/DocumentPane.tsx`, `src/ui/thumb-drag.ts`·`drag-measure.ts`(2단계 끌기 문턱·측정 관례), `src/ui/text-entry.ts`, `src/ui/useTextLayer.ts`(글자층과 포인터 충돌), 과제 3·4·9·10·11 Produces.

**Interfaces:**
- Consumes: `ObjectEdit`, `InterimStore`, `AssetStore`, `PreviewStore`(과제 9·10), `objectSerial`·`contentKey`(과제 3), `pageSpaceToScreen`·`screenToPageSpace`·`pageSpaceScale`·`pageSpaceSize`(과제 3), 과제 4 전부, `objectLabel`·`isBoxed`·`MIN_OBJECT_SIZE`(과제 2), `PageRenderView.src`(과제 9 — 보이는 그림의 `content`).
- Produces (`object-drag.ts` — 순수):
```ts
export type DragKind =
  | { readonly kind: "move"; readonly ids: readonly ObjectId[] }
  | { readonly kind: "resize"; readonly id: ObjectId; readonly handle: Handle }
  | { readonly kind: "rotate"; readonly id: ObjectId }
  | { readonly kind: "line-end"; readonly id: ObjectId; readonly end: "from" | "to" }
  | { readonly kind: "marquee" };
export const DRAG_THRESHOLD_PX = 3;
/** 끌기 시작 상태(start)와 지금 포인터(쪽 공간), Shift 여부로 조작 중 개체 값을 만든다. 상태는 바꾸지 않는다 */
export function dragPreview(state: DocState, page: PageId, drag: DragKind, start: Point, now: Point, shift: boolean, size: PageSize, userUnit: number): Readonly<Record<ObjectId, PageObject>>;
export function withoutObjects(state: DocState, ids: readonly ObjectId[]): DocState;    // 중간 상태(설계 결정 21)
export function sketchTargets(objects: readonly { id: ObjectId; obj: PageObject }[], drawnContent: string): ObjectId[]; // 보이는 그림에 없는 개체(serial 이 drawnContent 에 없는 것)
export function keepRatioDefault(o: PageObject): boolean;                             // 이미지 참, 그리기(서명) 참, 그 밖 거짓
```
- Produces (`ObjectLayer.tsx`): `ObjectLayer(props: { page: ViewPage; scale: number; drawnContent: string | null; objects: ObjectEdit; … })` — `PageView` 안, 캔버스 위에 겹친다.

**규칙(정확히):**
- 개체마다 요소 하나: 경계(돌린 상자)를 덮는 투명한 `div`(`role="button"`, `aria-label` = `objectLabel`, `aria-pressed` = 고름 여부). **지금 쪽**의 개체는 `tabIndex=0`(그리는 순서대로 DOM 에 둔다 — Tab/Shift+Tab 이 그 쪽의 다음·이전 개체로 간다), 다른 쪽은 `-1`. 포커스를 받으면 그 개체 하나를 고른다(Shift 없이).
- 고른 개체 하나: 상자 개체는 테두리 + 손잡이 8개(`n ne e se s sw w nw`) + 회전 손잡이(위 변 가운데에서 화면 24px 위). 선은 두 끝 손잡이. 글자 표시·메모는 테두리만. 손잡이는 `aria-hidden`(키보드는 속성 패널 숫자로 같은 일을 한다).
- 포인터(선택 도구): 개체를 누르면 고른다(Shift = 더하기·빼기). 3px 이상 끌면 옮기기(여럿이면 함께, 글자 표시는 빼고). 빈 곳(글자층 위 포함)을 끌면 영역 고르기(그 쪽만, `objectsInRect`). 손잡이 끌기 = 크기(Shift: 이미지·그리기는 비율 고정을 **풀고**, 나머지는 **고정**), 회전(Shift 15°), 선 끝(Shift 15°). 놓을 때 `clampCenter`(가운데가 쪽 안) 뒤 `objects.change(...)` 한 번(이력 한 칸).
- 끄는 동안: 시작할 때 `interim.set(page, withoutObjects(present, 조작 중 번호))`, 덧그리기 층이 `dragPreview` 결과를 그린다. 놓으면 commit 하고, 그 쪽의 목표 키 미리보기가 ready 가 되거나 failed 가 되면 `interim.set(page, null)`.
- 덧그리기 층(`ObjectSketch`): 보이는 그림의 내용 판(`drawnContent`)에 없는 개체(`sketchTargets`) + 끄는 중인 개체를 위에 그린다. 도형·선·그리기·글자 표시·메모 아이콘은 SVG(`sketch-shapes.tsx` — 곡선은 `smoothPath`, 화살촉은 `arrowHead`, 형광펜은 `mix-blend-mode: multiply` + 엔진과 같은 불투명도), 이미지는 `<canvas>` 에 `AssetStore` 의 `bitmap`. 텍스트는 과제 15 가 같은 층에 더한다(그때까지 텍스트 개체는 생기지 않는다).
- 키(`useObjectKeys` — 개체 요소나 문서 영역에 포커스가 있고 개체를 골랐을 때, 글 입력 중이 아닐 때): 화살표 = 1pt(Shift 10pt, `nudgeVector` — 화면 방향), Delete·Backspace = 지우기, ⌘/Ctrl+D = 복제(`preventDefault`), Enter = 텍스트·메모 고치기(과제 15·16 이 넘기는 처리기 — 없으면 아무것도), Esc = 과제 11 의 Esc 함수. 글자 표시를 고른 채 화살표는 아무것도 하지 않는다.
- 클립보드(`useObjectClipboard`, 설계 결정 25): 문서 영역의 `copy`·`cut` 이벤트에서 개체를 골랐고 `getSelection()` 이 비었으면 `objects.copy(ids, cut)` + `clipboardData.setData("application/x-modifypdf-objects", clipboard.token)` + `preventDefault`. `paste` 이벤트: 그림 파일이 있으면 과제 14 의 길(이 과제에서는 그냥 두어 1단계 길로 간다), 토큰이 같으면 `objects.paste(지금 쪽)` + `preventDefault`, 그 밖은 기존 길(`usePasteFiles`).
- 키보드로 넣기(`useKeyboardPlace`, 스펙 4.2 "끌기로만 되는 일은 없다"): 도구 버튼을 키보드로 누르면(`detail === 0`) 지금 쪽 가운데에 기본 크기로 놓는다 — 사각형·타원 100×60pt, 선·화살표 가로 100pt. 그리기는 "키보드 그리기": 지금 쪽 가운데에서 Enter 로 획을 시작하고 화살표로 펜을 옮기며(1pt, Shift 10pt) 점을 더하고, Enter 로 끝내고 Esc 로 버린다(상태 알림 `"키보드로 그리는 중입니다. 화살표로 옮기고 Enter 로 끝냅니다"`). 텍스트·이미지·서명·메모·글자 표시의 키보드 길은 그 과제가 정한다.
- 성능: 개체 200개인 쪽에서 끄는 동안 다시 그리는 것은 덧그리기 층의 조작 중 개체뿐이고(개체 요소 목록은 `memo`), 포인터 이동은 `requestAnimationFrame` 하나로 묶는다.

**Steps:**
- [ ] **Step 1: 실패하는 테스트**(`object-drag.test.ts`): `dragPreview` move 가 `moveObject` 와 같고 글자 표시는 그대로; resize + Shift 가 이미지에서 비율을 풀고 사각형에서 고정; `withoutObjects` 의 `contentKey` 가 그 개체 serial 을 뺀 것; `sketchTargets("a.b", [a, b, c])` = `[c]`; `drawnContent` 가 `""` 면 전부.
- [ ] **Step 2: RED.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: GREEN** — `npm test`, `npm run typecheck`, `npm run build`.
- [ ] **Step 5: 브라우저 확인**(5183, Playwright, 과제 13 전이므로 개체는 콘솔에서 `app.objects.add` 로 넣는다 — 디버그 연결이 있으면 `src/app/debug-hook.ts` 를 따른다): 사각형을 넣고 ① 끌어 옮기기 ② 손잡이 크기 ③ 회전(Shift 15°) ④ 화살표·Shift+화살표 ⑤ Delete ⑥ ⌘C·⌘V(10pt 비켜남) ⑦ ⌘D ⑧ ⌘] (그 쪽 개체가 둘일 때) ⑨ Tab 으로 개체 사이 ⑩ 영역 고르기 ⑪ 실행 취소로 고른 상태가 돌아옴 ⑫ 끄는 동안 화면이 비지 않고 놓은 뒤 미리보기 PDF 로 바뀜(`browser_evaluate` 로 그 쪽 캔버스의 그림 키에 내용 판이 들어감). 회전한 쪽(90°)에서 화살표 오른쪽 = 화면 오른쪽. Performance 패널 대신 `PerformanceObserver("longtask")` 로 끄는 동안 50ms 넘는 작업이 없는지 센다. 콘솔 오류 0.
- [ ] **Step 6: 커밋** — `feat(ui): 개체 고르기·옮기기·크기·회전·키보드·복사 붙여넣기와 덧그리기 층`.

**로딩 상태:** 조작 뒤 엔진 결과를 기다림 → 덧그리기 층 유지(스펙 4.5 첫 줄, 낙관적 반영 + 실패 시 과제 10 의 롤백·오류 알림). 새 스피너·스켈레톤 없음.

---

## Task 13: 도형·그리기 도구 (ui)

**Files:**
- Create: `src/ui/tool-defaults.ts`, `src/ui/useShapeTool.ts`, `src/ui/useInkTool.ts`, `src/ui/ShapeProps.tsx`, `src/ui/ColorField.tsx`, `src/ui/ColorField.css`
- Modify: `src/ui/props-sections.tsx`(도형·선·그리기 줄), `src/ui/ObjectLayer.tsx`(도구 훅 연결 — 포인터 처리를 도구에 넘기는 자리)
- Test: `src/ui/tool-defaults.test.ts`, `src/core/object-drag.test.ts`(도형 끌기 계산을 거기 둘 경우)

**먼저 읽는다:** 과제 12 의 `ObjectLayer.tsx`·`useObjectPointer.ts`·`useKeyboardPlace.ts`, 과제 2 의 기본값 상수, 과제 4 의 `squareFrom`·`snapLine`·`inkFromStrokes`.

**Interfaces:**
- Consumes: `SHAPE_DEFAULTS`·`INK_DEFAULTS`·`TEXT_DEFAULTS`·`MARK_COLORS`·`NOTE_DEFAULT_COLOR`(과제 2), `squareFrom`·`snapLine`·`inkFromStrokes`·`DRAG_THRESHOLD_PX`(과제 4·12), `ObjectEdit.add`·`change`(과제 10).
- Produces (`tool-defaults.ts` — 세션 메모리, 새로 고치면 처음 값):
```ts
export interface ToolDefaults {
  readonly shape: { stroke: Color | null; strokeWidth: number; fill: Color | null; opacity: number };
  readonly line: { stroke: Color; strokeWidth: number; opacity: number };
  readonly ink: { color: Color; width: number; opacity: number };
  readonly text: { font: FontKey; size: number; color: Color; align: TextAlign; lineHeight: number };
  readonly mark: Readonly<Record<MarkStyle, Color>>;
  readonly note: { color: Color };
}
export function getToolDefaults(): ToolDefaults;
export function setToolDefaults(patch: Partial<ToolDefaults>): void;
export function subscribeToolDefaults(l: () => void): () => void;
export const SWATCHES: readonly { color: Color; label: string }[];
```
- Produces (`ColorField.tsx`): `ColorField(props: { label: string; value: Color | null; allowNone?: string; onChange(c: Color | null, live: boolean): void })` — 바둑판 단추 6개 + `<input type="color">`. `live` 는 고르기 창에서 끄는 중(merge 키로 합친다).

**규칙:**
- `SWATCHES`: `#000000 검정`, `#e53935 빨강`, `#1e88e5 파랑`, `#43a047 초록`, `#ffeb3b 노랑`, `#ffffff 흰색`.
- 기본값: 선 검정 1.5pt·채움 없음·불투명 100%(사각형·타원·선·화살표), 그리기 검정 2pt.
- 사각형·타원: 누른 곳에서 끌어 그린다(Shift = 정사각형·원, `squareFrom`). 3px 미만이면 누른 곳을 가운데로 100×60pt. 너비·높이는 4pt 이상. 놓으면 `objects.add` 한 번.
- 선·화살표: 누른 곳 → 놓은 곳(Shift = 15°, `snapLine`). 3px 미만이면 누른 곳에서 오른쪽으로 100pt.
- 그리기: 누른 동안 `pointermove`(지원하면 `getCoalescedEvents()`)의 점을 모아 덧그리기 층에 바로 그리고, 놓으면 `inkFromStrokes([점들], width)` 로 개체 하나(한 획 = 한 개체). 도구는 켜진 채로(과제 10 `STICKY_TOOLS`).
- 패널: 선 색(`선 없음` 허용 — 사각형·타원만), 선 굵기(0.25~72pt), 채움 색(`채움 없음` 허용), 불투명도. 선 없음 + 채움 없음이 되는 바꿈은 받지 않는다(칸 아래 `"선과 채움을 모두 없앨 수는 없습니다"`). 고른 개체가 없으면 도구 기본값을 바꾼다.

**Steps:**
- [ ] **Step 1: 실패하는 테스트** — `getToolDefaults().shape` 가 스펙 기본값; `setToolDefaults` 뒤 구독자 호출; `SWATCHES` 6개.
- [ ] **Step 2: RED.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: GREEN** — `npm test`, `npm run typecheck`, `npm run build`.
- [ ] **Step 5: 브라우저 확인**(5183): 네 도형을 끌어 그리고(Shift 포함), 클릭만으로 기본 크기, 키보드(도구 버튼 Enter)로 쪽 가운데에 넣기, 그리기 세 획(도구가 켜진 채), 키보드 그리기(과제 12), 색·굵기·불투명도 바꾸기(고르기 창에서 끄는 동안 이력 한 칸 — 실행 취소 한 번에 처음 색). 저장한 파일을 poppler 로 그려 화면과 같은 자리·색인지 눈으로 한 번 본다. 콘솔 오류 0.
- [ ] **Step 6: 커밋** — `feat(ui): 사각형·타원·선·화살표·자유 그리기 도구`.

**로딩 상태:** 넣은 뒤 엔진 결과 기다림 → 덧그리기 층 유지(과제 12). 새 표시 없음.

---

## Task 14: 그림 넣기 (ui·app)

**Files:**
- Create: `src/core/image-check.ts`, `src/app/image-worker.ts`, `src/app/image-client.ts`, `src/app/image-intake.ts`, `src/ui/useImageTool.ts`, `src/ui/ImageProps.tsx`, `src/ui/ImagePlaceholder.tsx`
- Modify: `src/App.tsx`(붙여넣기 갈래), `src/ui/usePasteFiles.ts` 또는 `src/app/drop-files.ts`(그림 가려내기), `src/ui/useFileDrop.ts`·`file-drop-claim.ts`(문서 영역에 그림을 놓을 때), `src/ui/props-sections.tsx`(이미지 줄), `src/ui/useObjectClipboard.ts`(그림 붙여넣기 갈래), `src/app/asset-store.ts`(`StoredImage.downscaledFrom` — 아래)
- Test: `src/core/image-check.test.ts`, `src/app/image-intake.test.ts`, `src/app/drop-files.test.ts`(있는 파일)

**먼저 읽는다:** `src/app/crc-client.ts`·`crc-worker.ts`(별도 워커와 그 연결 관례), `src/app/drop-files.ts`, `src/ui/usePasteFiles.ts`, `src/ui/useFileDrop.ts`, `src/ui/file-drop-claim.ts`, `src/core/limits.ts`, 과제 10 의 `AssetStore`·`ObjectIds`. 브라우저 API(`createImageBitmap` 의 `imageOrientation`, `OffscreenCanvas.convertToBlob`, `ImageBitmap.close`)는 MDN 으로 확인하고 보고에 적는다.

**Interfaces:**
- Consumes: `AssetStore`, `StoredImage`, `ObjectIds`, `ObjectEdit.addMany`(과제 10), `ImagePayload`(과제 5), `pageSpaceSize`(과제 3), `MIN_OBJECT_SIZE`(과제 2).
- Produces (`image-check.ts`):
```ts
export type ImageKind = "jpeg" | "png" | "webp" | "gif" | "bmp" | "avif" | "heic" | "unknown";
export function sniffImage(head: Uint8Array): ImageKind;                           // 머리 바이트(최대 64)로
export function headerSize(bytes: Uint8Array): { width: number; height: number } | null; // PNG·JPEG·GIF·BMP·WebP 머리에서. 그 밖 null
export interface JpegInfo { readonly baseline: boolean; readonly width: number; readonly height: number; readonly components: number; readonly orientation: number | null }
export function jpegInfo(bytes: Uint8Array): JpegInfo | null;                      // SOF0/SOF1 = baseline, EXIF APP1 의 0x0112
export function canPassThrough(info: JpegInfo): boolean;                            // baseline && (orientation null|1) && components ∈ {1,3} && 화소 ≤ MAX_IMAGE_INSERT_PIXELS
export const MAX_IMAGE_INSERT_PIXELS = 16_000_000;
export const MAX_IMAGE_FILE_BYTES = 50 * 1024 * 1024;
export function fitPixels(width: number, height: number, max: number): { width: number; height: number }; // 비율 지켜 넘지 않게(정수, 내림)
export function placeSize(pxW: number, pxH: number, page: { width: number; height: number }, userUnit: number): { w: number; h: number }; // 72dpi → pt, 쪽의 60% 이하
```
- Produces (`image-client.ts`):
```ts
export interface ConvertedImage { readonly payload: ImagePayload; readonly bitmap: ImageBitmap; readonly downscaledFrom: { width: number; height: number } | null }
export interface ImageConverter { convert(file: Blob, opts: { removeWhite: boolean }, signal?: AbortSignal): Promise<ConvertedImage>; dispose(): void }
export function createImageConverter(): ImageConverter;
export class ImageOpenError extends Error { readonly reason: "unsupported" | "damaged" | "too-large" }
```
- Produces (`image-intake.ts`): `intakeImages(files: readonly File[], target: { page: PageId; at: Point | null }, deps): Promise<void>` — 여럿이면 차례로 변환하고 한 번에 `addMany`(이력 한 칸).
- `asset-store.ts` 의 `StoredImage` 에 `readonly downscaledFrom: { width: number; height: number } | null` 를 더한다(과제 10 이 만든 타입에 필드 하나 — 이 과제가 처음 쓴다).

**규칙(정확히):**
- 50MB 초과 → 변환 없이 거절, 오류 `"그림 파일이 50MB 를 넘어 넣을 수 없습니다"`.
- `jpegInfo` 가 `canPassThrough` 면 원래 바이트를 그대로 `{ format: "jpeg" }`(다시 압축하지 않음 — 스펙 5.3). 표시용 `bitmap` 만 워커에서 만든다.
- 그 밖: 워커에서 `createImageBitmap(blob, { imageOrientation: "from-image" })` → 화소가 1,600만을 넘으면 `fitPixels` 로 줄여 `OffscreenCanvas` 에 그림 → 알파가 255 아닌 화소가 하나라도 있으면 `convertToBlob({ type: "image/png" })`, 없으면 `{ type: "image/jpeg", quality: 0.92 }`.
- `removeWhite`(서명 그림 올리기만): R·G·B 가 모두 240 이상인 화소의 알파를 0 으로 만든 뒤 PNG.
- 풀지 못함: `sniffImage` 가 알려진 형식인데 풀지 못하면 `damaged` → `"그림 파일을 열지 못했습니다. 파일이 손상되었을 수 있습니다"`, 그 밖(`heic` 포함) `unsupported` → `"이 브라우저는 이 그림 형식을 열지 못합니다. 받는 형식: PNG, JPEG, WebP, GIF, BMP, AVIF"`. 오류는 과제 10 의 `object-error` 로 보인다.
- 줄였으면 상태 알림 `"그림이 커서 {w}×{h} 화소로 줄여 넣었습니다"`, 그 그림을 고르면 패널에 `"원래 {W}×{H} 화소를 줄여 넣었습니다"`.
- 놓는 크기 `placeSize`(1px = 1pt, 쪽 너비·높이의 60% 를 넘지 않게 같은 비율로 줄임, 4pt 이상). 자리: 끌어 놓았으면 놓은 점이 가운데, 그 밖(파일 창·붙여넣기)은 지금 쪽 가운데. 여럿이면 두 번째부터 (+10pt, −10pt)씩.
- 받는 길: 이미지 도구 버튼(파일 창, `accept="image/*"`, 여러 개), 문서 영역에 그림 파일 끌어 놓기(모든 파일이 그림일 때만 — PDF 가 섞이면 2단계 길), 붙여넣기(문서가 열려 있고 모든 파일이 그림일 때). 문서가 없을 때 그림을 놓거나 붙이면 2단계 거절 그대로.
- 보기 전용·끼워 넣는 중에는 그림 길도 막히고 이유를 알린다(과제 10 `blockReason`).
- 이미지 패널: 불투명도, `비율 고정` 표시(기본 켬 — 손잡이 끌기 Shift 로 푼다는 안내 `"Shift 를 누른 채 끌면 비율을 풀 수 있습니다"`).

**Steps:**
- [ ] **Step 1: 실패하는 테스트**(`image-check.test.ts` — 바이트는 테스트 안에서 만든다): PNG·JPEG(SOF0·SOF2)·GIF·BMP·WebP(VP8·VP8L·VP8X) 머리의 `sniffImage`·`headerSize`; EXIF orientation 6 이 든 JPEG → `canPassThrough` 거짓; 4,000×5,000 → `fitPixels(…, 16e6)` = 3,577×4,472(비율 √(16e6/20e6) 를 곱해 정수 내림, 곱 15,996,344); `placeSize(2000, 1000, {width: 612, height: 792}, 1)` = `{ w: 367.2, h: 183.6 }`. `image-intake`(가짜 변환기): 51MB 파일 거절 문구; 두 파일 → `addMany` 한 번, 두 번째가 10pt 비켜남.
- [ ] **Step 2: RED.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: GREEN** — `npm test`, `npm run typecheck`, `npm run build`.
- [ ] **Step 5: 브라우저 확인**(5183): PNG(투명)·JPEG(기준선 — 결과 파일의 그림 스트림이 원본 바이트와 같은지 `pdfimages -list` 나 스트림 해시로)·EXIF 회전 JPEG(바로 선 모습)·WebP·GIF·BMP·AVIF 를 파일 창·끌어 놓기·붙여넣기로 넣는다. 1,600만 화소 넘는 그림(합성)에 줄임 알림. 그림이 아닌 파일 이름을 `.png` 로 바꾼 것에 오류 문구. HEIC 는 Chrome 에서 받는 형식 안내. 변환 중 스켈레톤(머리에서 크기를 아는 형식)과 도구 단추 스피너(AVIF). 콘솔 오류 0, 외부 요청 0.
- [ ] **Step 6: 커밋** — `feat: 그림 넣기(형식 변환·회전 정보·크기 상한·끌어 놓기·붙여넣기)`.

**로딩 상태:** 그림 읽기·변환 → 머리에서 크기를 알면 놓일 자리에 그 크기의 스켈레톤(`ImagePlaceholder`, 즉시, `aria-hidden` 도형 + `aria-busy` 쪽, 상태 알림 `"그림을 읽는 중"`), 크기를 모르면 이미지 도구 단추 안 스피너(200ms 지연·300ms 유지, 단추는 즉시 `aria-disabled`) — 스펙 4.5. 실패 → 스켈레톤을 걷고 오류 알림(다시 넣기는 같은 길로).

---

## Task 15: 텍스트 상자와 글꼴 받기 (ui·app)

**Files:**
- Create: `src/app/font-manifest.ts`, `src/app/font-io.ts`, `src/app/font-store.ts`, `src/app/text-flow.ts`, `src/ui/useFontFaces.ts`, `src/ui/TextEditor.tsx`, `src/ui/TextEditor.css`, `src/ui/TextProps.tsx`, `src/ui/FontProgress.tsx`, `src/ui/sketch-text.tsx`
- Modify: `src/app/wire-app.ts`(`fonts` 를 글꼴 창고로 바꿔 끼움), `src/ui/props-sections.tsx`(텍스트 줄), `src/ui/ObjectSketch.tsx`(텍스트 그리기), `src/ui/ObjectLayer.tsx`(텍스트 도구·Enter·두 번 누르기 연결)
- Test: `src/app/font-manifest.test.ts`, `src/app/font-io.test.ts`, `src/app/font-store.test.ts`, `src/app/text-flow.test.ts`

**먼저 읽는다:** `docs/fonts.md`(과제 1), 보고서 (b) 절, `src/ui/text-entry.ts`(글 입력 중 단축키 막기), `src/ui/ProgressBar.tsx`, 과제 7 의 `TextMeasure`·`EngineClient.layoutText`, 과제 10 의 `FontSource`·`ObjectEdit`. 브라우저 API(`FontFace`, `document.fonts.add`, Cache API `caches.open`·`match`·`put`, `ReadableStream.getReader`, `crypto.subtle.digest`, `compositionstart/end`)는 MDN 으로 확인하고 보고에 적는다.

**Interfaces:**
- Consumes: `FontKey`, `FONT_KEYS`, `TextObject`, `TEXT_DEFAULTS`, `FONT_SIZE_RANGE`, `LINE_HEIGHT_RANGE`(과제 2), `EngineClient.layoutText`·`TextMeasure`(과제 7), `FontSource`·`ObjectEdit`·`InterimStore`(과제 10), `getToolDefaults`(과제 13), `pageSpaceToScreen`·`pageSpaceScale`(과제 3).
- Produces (`font-manifest.ts`):
```ts
export interface FontFile { readonly key: FontKey; readonly label: string; readonly family: string; readonly path: string; readonly bytes: number; readonly sha256: string; readonly subset: boolean }
export const FONT_FILES: Readonly<Record<FontKey, FontFile>>; // 값은 docs/fonts.md·보고서 (b) 그대로
export const FONT_CACHE_NAME = "modifypdf-fonts-v1";
```
- Produces (`font-io.ts`): `fetchFont(file: FontFile, onProgress: (received: number, total: number) => void, signal: AbortSignal): Promise<Uint8Array>`(캐시에 있으면 바로, 없으면 받아 해시 확인 뒤 캐시에 넣음), `class FontFetchError extends Error { readonly reason: "network" | "integrity" | "cancelled" }`.
- Produces (`font-store.ts`):
```ts
export type FontState = { readonly status: "idle" } | { readonly status: "loading"; readonly received: number; readonly total: number } | { readonly status: "ready" } | { readonly status: "failed"; readonly reason: string };
export interface FontStore extends FontSource {
  state(key: FontKey): FontState;
  ensure(key: FontKey): Promise<boolean>;   // 받으면 true, 취소·실패 false. 이미 받는 중이면 같은 약속
  cancel(key: FontKey): void;
  subscribe(l: () => void): () => void;
}
export function createFontStore(fetcher: typeof fetchFont): FontStore;
```
- Produces (`text-flow.ts`):
```ts
export interface TextDraft { readonly page: PageId; readonly id: ObjectId | null; readonly base: TextObject; readonly text: string } // id null = 새 상자
export interface TextFlow {
  begin(page: PageId, at: Point, width: number | null): TextDraft | null;   // 새 상자(위 왼쪽 = at). 막히면 null
  edit(id: ObjectId): TextDraft | null;
  finish(draft: TextDraft): Promise<void>;                                   // 아래 규칙
  restyle(ids: readonly ObjectId[], patch: Partial<Pick<TextObject, "font" | "size" | "color" | "align" | "lineHeight">>, live: boolean): Promise<void>;
  resizeWidth(id: ObjectId, width: number): Promise<void>;
  measureMissing(draft: TextDraft): Promise<number>;                          // 쓰는 중 찍지 못할 글자 수
}
export function createTextFlow(deps: { store: AppStore; objects: ObjectEdit; engine: EngineClient; fonts: FontStore; geometryOf: (page: PageId) => PageGeometry | undefined }): TextFlow;
```
- 쓰는 것: 과제 7 의 `TextMeasure`(`height`·`width`·`lineCount`·`fallbackChars`·`missingChars`).

**규칙(정확히):**
- 글꼴 이름표: `sans-400 "본고딕 보통"`, `sans-700 "본고딕 굵게"`, `serif-400 "본명조 보통"`, `serif-700 "본명조 굵게"`, `pen-400 "나눔펜글씨"`. CSS 글꼴 이름은 `MP {이름표}`.
- 받기: `fetch(path, { signal })`(같은 출처), 진행은 응답 본문 읽기로 받은 바이트 / `FontFile.bytes`. 다 받으면 `crypto.subtle.digest("SHA-256")` 가 `sha256` 과 같아야 한다(다르면 `integrity`, 캐시에 넣지 않음). Cache API 를 열지 못하면(예외) 메모리에만 두고 알리지 않는다.
- 텍스트 도구를 켜면 `fonts.ensure("sans-400")` 을 시작한다(설계 결정 17).
- 새 상자: 쪽을 누르면 그 점이 위 왼쪽, 끌면 끈 너비(4pt 이상), 누르기만 하면 너비 200pt(쪽 오른쪽을 넘으면 쪽 끝까지, 4pt 이상). 키보드: 도구 버튼 Enter → 지금 쪽 가운데에 너비 200pt.
- 입력 칸(`TextEditor`): 쪽 위 상자 자리에 `<textarea>`, 상자 각도만큼 CSS 회전, 글꼴 `MP {이름표}`(받기 전이면 `MP 본고딕 보통`), 크기 = size × 화면 배율, `line-height` = lineHeight, 색·정렬 같게, 높이는 글에 맞춰 자람. 이름표 `aria-label="텍스트 상자 입력"`. 한글 조합 중(`compositionstart`~`compositionend`, `isComposing`)에는 Esc·바깥 누르기로 끝내지 않는다. Enter = 줄바꿈(기본 동작). Esc·상자 밖 누르기 = 끝내기.
- `finish`: 글이 비었으면(공백만 포함) 새 상자는 만들지 않고, 고치던 상자는 지운다(이력 한 칸). 아니면 그 글꼴이 ready 가 될 때까지 기다리고(입력 칸을 그대로 둔다 — 그동안 `"글꼴을 받는 중"` 상태 알림) `engine.layoutText` 로 높이를 받아 **위 가장자리를 고정**한 `frame`(cy = 위 − h/2, 각도 고려해 상자 로컬 위 변 가운데를 고정)으로 `add` 또는 `change` 한 번. 글꼴을 받지 못하면 입력 칸에 글을 남긴 채 오류 `"글꼴을 받지 못했습니다"` + [다시 시도].
- `restyle`·`resizeWidth`: 바꾼 글꼴이 ready 가 아니면 받은 뒤에 적용(그동안 패널 글꼴 줄에 진행률 바 + [취소]; 취소하면 바꾸지 않음). 그 뒤 `layoutText` 로 높이를 다시 받아 commit. `live`(색 고르기 창에서 끄는 중)면 merge 키 `prop:{ids}:{칸}`.
- 쓰는 중 찍지 못할 글자: 입력이 300ms 멈출 때마다 `measureMissing` → 1 이상이면 입력 칸 아래 `"보유 글꼴에 없는 글자 {n}자는 네모로 찍힙니다"`.
- 덧그리기(엔진 결과 전): `sketch-text.tsx` 가 입력 칸과 같은 CSS 로 글을 그린다(줄 나눔이 엔진과 조금 다를 수 있다 — 스펙 8장; 엔진 결과가 오면 바뀐다).
- 고치기 시작: 선택 도구에서 텍스트 상자를 두 번 누르기, 또는 고른 채 Enter.
- 패널: 글꼴(`<select>` 다섯), 크기(pt, 4~400), 색(`ColorField`), 정렬(라디오 `왼쪽`·`가운데`·`오른쪽`), 줄 간격(배수, 0.8~3, 0.1 단위), 불투명도.
- `useFontFaces`: ready 가 된 글꼴을 `new FontFace(family, bytes)` 로 `document.fonts` 에 한 번 더한다(CSP `font-src` 가 없어도 바이트로 만든 글꼴은 된다 — 구현자가 브라우저에서 확인하고 보고).

**Steps:**
- [ ] **Step 1: 실패하는 테스트**
  - `FONT_FILES` 다섯이 `docs/fonts.md` 의 해시·크기와 같다(테스트가 `docs/fonts.md` 표를 읽어 비교).
  - `font-io`(가짜 `fetch`·`caches`): 진행 콜백이 단조 증가하고 마지막이 total; 해시가 다르면 `integrity` 이고 캐시에 넣지 않음; 캐시에 있으면 `fetch` 를 부르지 않음; `caches` 가 없으면 메모리.
  - `font-store`: ensure 두 번 → 받기 한 번; cancel → false, 상태 idle; 실패 → failed 와 이유.
  - `text-flow`(가짜 엔진): 빈 글 finish → commit 없음; 고치던 상자를 비우면 지우기 한 칸; 높이 40 을 받으면 위 가장자리 y 그대로; 글꼴이 아직 없으면 ready 뒤에 commit; restyle 중 취소 → 상태 그대로.
- [ ] **Step 2: RED.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: GREEN** — `npm test`, `npm run typecheck`, `npm run build`(첫 화면 번들에 글꼴 파일이 들지 않음 — `dist/assets/` 에 `.ttf` 가 없고 `dist/fonts/` 에만 있다).
- [ ] **Step 5: 브라우저 확인**(5183, 새 임시 프로필 — 캐시 빈 상태): 텍스트 도구 → 진행률 바가 보이고 다 받은 뒤 한글(조합 중 Esc 에도 글이 남는지)·영문·기호 입력, 줄바꿈·자동 줄 나눔, 글꼴 바꾸기(본명조 굵게 — 받는 동안 진행률 바·취소), 크기·색·정렬·줄 간격, 다시 열기(두 번 누르기·Enter), 비워서 지우기. 새로 고침 뒤 다시 쓰면 받지 않는다(네트워크 요청에 `/fonts/` 없음). 저장한 파일을 `pdftotext` 로 읽어 넣은 글 그대로. 찾기(⌘F)로 넣은 글이 잡힌다. 개발자 도구 네트워크를 끊고(오프라인) 처음 받기 → 오류와 [다시 시도]. 콘솔 오류 0, 외부 요청 0.
- [ ] **Step 6: 커밋** — `feat: 텍스트 상자(보유 글꼴 받기·한글 입력·줄 나눔·서식)`.

**로딩 상태:** 글꼴 내려받기 → 속성 패널 글꼴 줄에 진행률 바(`ProgressBar`, 받은 바이트/전체, 옆에 [취소], 100% 에서 바로 사라짐) + 상태 알림 `"글꼴을 받는 중"`(스펙 4.5 — 사용자가 시작했고 총 바이트를 안다). 받는 동안 상자는 기본 글꼴로 보인다. 실패 → 같은 자리에 오류 + [다시 시도]. 높이 재기(`layoutText`) 기다림 → 입력 칸을 그대로 두는 것으로 대신(최종 모습을 이미 보이고 있다).

---

## Task 16: 형광펜·밑줄·취소선과 메모 (ui)

**Files:**
- Create: `src/core/mark-geometry.ts`, `src/ui/useMarkTool.ts`, `src/ui/MarkBar.tsx`, `src/ui/MarkBar.css`, `src/ui/MarkProps.tsx`, `src/ui/useNoteTool.ts`, `src/ui/NotePopover.tsx`, `src/ui/NotePopover.css`
- Modify: `src/ui/props-sections.tsx`(글자 표시·메모 줄), `src/ui/ObjectLayer.tsx`(도구 연결·메모 Enter), `src/ui/sketch-shapes.tsx`(글자 표시·메모 아이콘 — 과제 12 에서 만들었으면 확인만)
- Test: `src/core/mark-geometry.test.ts`

**먼저 읽는다:** `src/viewer/text-layer.ts`·`src/ui/useTextLayer.ts`·`TextLayer.css`(글자층 구조), `src/ui/useFindHighlights.ts`(글자층 위 사각형 계산 관례), 과제 3 좌표, 과제 12 개체 층, 과제 8 의 `MARK_FLAGS`·`HIGHLIGHT_ALPHA`(덧그리기가 같은 값을 쓰도록 `src/core/objects.ts` 로 옮길지 판단 — 엔진 파일을 고치지 않는다: 덧그리기 값은 `src/core/mark-geometry.ts` 의 상수로 두고 과제 8 의 값과 같은지 테스트로 묶는다).

**Interfaces:**
- Consumes: `MarkObject`, `NoteObject`, `MarkStyle`, `MARK_COLORS`, `NOTE_ICON_SIZE`, `NOTE_DEFAULT_COLOR`(과제 2), `screenToPageSpace`·`pageSpaceSize`(과제 3), `ObjectEdit`(과제 10), `getToolDefaults`(과제 13).
- Produces (`mark-geometry.ts`):
```ts
export interface ScreenRect { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number } // 쪽 요소 기준 CSS px
export function quadsFromScreenRects(rects: readonly ScreenRect[], g: PageGeometry, scale: number): number[]; // 같은 줄 합치기, 0.5 단위 미만 버림
export function quadFromArea(a: Point, b: Point): number[];   // 쪽 공간 두 점 → 사각 영역 하나(축 정렬)
export const SKETCH_HIGHLIGHT_ALPHA: number;                  // 과제 8 HIGHLIGHT_ALPHA 와 같은 값(테스트로 확인)
export function noteAtFromClick(p: Point, size: PageSize): Point; // 아이콘이 쪽 안에 들게 at 을 자른다
```

**규칙(정확히):**
- 사각 영역 꼭짓점 순서는 과제 2 의 약속(왼쪽 위, 오른쪽 위, 왼쪽 아래, 오른쪽 아래 — **보이는 글자 방향 기준**). 화면 사각형의 네 꼭짓점(왼쪽 위 = (left, top) …)을 각각 `screenToPageSpace` 로 옮긴다(쪽이 돌아 있어도 글자 방향의 꼭짓점이 맞게 된다).
- 같은 줄 합치기: 두 사각형의 세로 겹침이 작은 쪽 높이의 50% 이상이고 가로 틈이 1pt 이하면 하나로.
- 형광펜·밑줄·취소선 도구: 글자층의 글자 위에서 누르면 브라우저 글자 선택으로 고르고, 놓는 순간 그 쪽 글자층 안의 선택 범위(`getClientRects`)로 개체 하나를 넣고 선택을 지운다. 글자가 없는 곳에서 누르면 끈 영역(덧그리기 층에 반투명 사각형)으로 `quadFromArea`. 끈 거리가 3px 미만이면 아무것도 넣지 않는다. 여러 쪽에 걸친 선택은 쪽마다 개체 하나씩을 `objects.addAcross` 한 번으로 넣는다(이력 한 칸). 도구는 켜진 채.
- 선택 도구에서 한 쪽 안 글자를 고르면 선택 끝 근처에 `MarkBar`(`role="toolbar"`, 이름 `"글자 표시"`, 단추 `형광펜`·`밑줄`·`취소선`)가 뜬다. 선택이 사라지면 닫힌다. Esc 로 닫힌다.
- 키보드 길: 글자 표시 도구가 켜져 있고 고른 것이 없을 때 패널에 `영역으로 칠하기` 칸(`가로 위치`·`세로 위치`·`너비`·`높이`, pt — 과제 4 의 패널 좌표 규칙)과 [칠하기] 단추.
- 글자 표시 개체는 고르기·색·지우기만(과제 12 가 옮기기·크기를 막는다). 패널: `색`(형광펜 기본 `#ffeb3b`, 밑줄·취소선 `#e53935`).
- 메모 도구: 쪽을 누르면 그 점에 아이콘(`noteAtFromClick`)을 놓고 `NotePopover`(비모달, `role="dialog"`, `aria-label="메모"`, `<textarea aria-label="메모 내용">`, [닫기])를 연다. 키보드: 도구 버튼 Enter → 지금 쪽 가운데. 닫을 때(닫기·Esc·바깥 누르기, 조합 중이 아닐 때) 글을 commit — 새 메모가 비었으면 넣지 않는다, 고치던 메모가 비면 그대로 빈 메모로 둔다(지우기는 Delete 로 — 메모는 아이콘이 남아야 다시 열 수 있다). 넣기와 글 쓰기는 이력 한 칸(닫을 때 `add`).
- 선택 도구에서 메모 아이콘을 누르면 고르고 창을 연다. 고른 채 Enter 도 연다. 끌면 옮긴다(`at`). 패널: `색`.
- 덧그리기: 형광펜은 `mix-blend-mode: multiply` + `SKETCH_HIGHLIGHT_ALPHA`, 밑줄·취소선은 과제 8 과 같은 두께·자리 식, 메모는 과제 8 의 아이콘 모양을 SVG 로.

**Steps:**
- [ ] **Step 1: 실패하는 테스트** — 회전 0 쪽의 화면 사각형 하나 → 사각 영역 8개 수가 기대값; 회전 90 쪽에서 왼쪽 위 꼭짓점이 쪽 공간 (x 작음, y 작음) 쪽이 아니라 글자 방향 왼쪽 위로 간다(값을 테스트에 적는다); 같은 줄 두 조각 합쳐짐, 다른 줄은 둘; `noteAtFromClick` 이 쪽 오른쪽 끝에서 20 안쪽으로; `SKETCH_HIGHLIGHT_ALPHA === HIGHLIGHT_ALPHA`(엔진 상수를 테스트에서만 import).
- [ ] **Step 2: RED.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: GREEN** — `npm test`, `npm run typecheck`, `npm run build`.
- [ ] **Step 5: 브라우저 확인**(5183): 글자 끌어 형광펜(여러 줄), 밑줄, 취소선; 스캔 표본(글자 없는 쪽)에서 영역 칠하기; 선택 도구 → 떠오르는 막대로 적용; 패널 영역 칠하기(키보드만); 고른 형광펜 색 바꾸기·지우기(옮기기 안 됨); 메모 넣기·다시 열기·옮기기·색·지우기; 회전한 쪽에서 같은 조작. 저장 파일을 Chrome 내장 뷰어로 열어 형광펜 아래 글자가 보이는지, 메모 글이 보이는지 확인(사람 확인 절차를 과제 19 문서에 적을 메모로 남긴다). 콘솔 오류 0.
- [ ] **Step 6: 커밋** — `feat(ui): 형광펜·밑줄·취소선과 메모`.

**로딩 상태:** 넣은 뒤 엔진 결과 기다림 → 덧그리기 유지(과제 12). 새 표시 없음.

---

## Task 17: 서명 창 (ui·app)

**Files:**
- Create: `src/ui/SignatureDialog.tsx`, `src/ui/SignatureDialog.css`, `src/ui/SignaturePad.tsx`, `src/ui/SignatureText.tsx`, `src/ui/SignatureUpload.tsx`, `src/app/recent-signatures.ts`, `src/app/signature-place.ts`
- Modify: `src/ui/Editor.tsx`(서명 도구 → 창 열기), `src/app/wire-app.ts`(최근 서명을 자산 놓기의 `extraKeep` 에 더함)
- Test: `src/app/recent-signatures.test.ts`, `src/app/signature-place.test.ts`

**먼저 읽는다:** `src/ui/useDialogFocus.ts`, `src/ui/SplitDialog.tsx`(2단계 대화 상자 관례), `src/ui/dialog.css`, 과제 13 `SignaturePad` 가 쓸 `inkFromStrokes`, 과제 14 `ImageConverter`(`removeWhite`), 과제 15 `FontStore`·`TextFlow`·`EngineClient.layoutText`.

**Interfaces:**
- Consumes: `inkFromStrokes`(과제 4), `ImageConverter`·`AssetStore`·`ObjectIds`(과제 10·14), `FontStore`(과제 15), `EngineClient.layoutText`·`TextMeasure`(과제 7), `ObjectEdit.add`(과제 10), `placeSize`(과제 14).
- Produces (`recent-signatures.ts`):
```ts
export type SignatureTemplate =
  | { readonly kind: "ink"; readonly strokes: readonly (readonly number[])[]; readonly aspect: number }   // 비율 좌표, 가로/세로
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "image"; readonly asset: AssetId; readonly aspect: number };
export const RECENT_SIGNATURE_MAX = 3;
export interface RecentSignatures { list(): readonly SignatureTemplate[]; push(t: SignatureTemplate): void; assets(): ReadonlySet<AssetId>; subscribe(l: () => void): () => void }
export function createRecentSignatures(): RecentSignatures; // 같은 내용이면 맨 앞으로 옮김, 넷째는 빠짐
```
- Produces (`signature-place.ts`): `signatureObject(t: SignatureTemplate, page: { width: number; height: number }, userUnit: number, measure: TextMeasure | null): PageObject` — 쪽 가운데, 너비 150pt(쪽 60% 이하로 줄임), 비율 유지. 그린 서명 = `InkObject`(검정, 굵기 2), 글자 서명 = `TextObject`(`pen-400`, 32pt, 검정, 너비 = `measure.width` + 2, 높이 = `measure.height`), 그림 = `ImageObject`.

**규칙(정확히):**
- 창: 모달(`role="dialog"`, `aria-modal="true"`, 이름 `"서명 넣기"`), 맨 위 안내 `"눈에 보이는 서명입니다. 전자서명(인증서)이 아닙니다"`, 탭 목록(`role="tablist"`) `그리기`·`글자로`·`그림 올리기`, 아래 [넣기]·[취소]. 최근 서명이 있으면 탭 위에 `"최근 서명"` 묶음(단추 최대 3, 이름 `"최근 서명 {n}: 그린 서명"`·`"최근 서명 {n}: {글}"`·`"최근 서명 {n}: 그림"`) — 누르면 바로 넣고 창을 닫는다.
- 그리기 탭: 480×180 CSS px 그리기 칸(`role="img"`, `aria-label="서명 그리기 칸"`) + [지우기]. 획이 없으면 [넣기] 막힘(`aria-disabled`, 이유 `"서명을 먼저 그려 주세요"`). 키보드 사용자는 `글자로`·`그림 올리기` 탭을 쓴다는 안내 `"키보드로는 글자로 또는 그림 올리기를 쓸 수 있습니다"` 를 칸 아래에 둔다(스펙 4.2 "모두 키보드로" — 서명 자체는 다른 두 탭으로 키보드만으로 넣을 수 있다).
- 글자로 탭: 입력 칸(`aria-label="서명할 이름"`) + 나눔펜글씨 미리보기. 창을 열 때 `fonts.ensure("pen-400")`. 받는 동안 미리보기 자리에 진행률 바 + [취소], 실패 시 오류 + [다시 시도]. 글이 비었거나 글꼴이 없으면 [넣기] 막힘.
- 그림 올리기 탭: 파일 고르기(`accept="image/*"`), `흰 바탕 지우기` 확인란(기본 켬), 변환 중 미리보기 자리에 스켈레톤(480×180), 오류는 과제 14 문구.
- [넣기]: 지금 쪽에 `signatureObject` 를 `objects.add`, 최근 서명에 `push`, 창 닫기, 넣은 개체를 고름, 도구는 선택으로(과제 10 규칙).
- 최근 서명의 그림 자산은 이력에서 사라져도 세션 동안 놓지 않는다(`assets()` 를 `extraKeep` 에).

**Steps:**
- [ ] **Step 1: 실패하는 테스트** — 최근 셋 유지·같은 것 맨 앞으로; `signatureObject`: 쪽 612×792 에 가로/세로 3 인 그린 서명 → `frame` 150×50, 가운데 (306, 396); 쪽이 200pt 너비면 120pt 로 줄음; 글자 서명 `measure { width: 100, height: 44.8 }` → `w = 102`, `h = 44.8`, `font: "pen-400"`, `size: 32`.
- [ ] **Step 2: RED.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: GREEN** — `npm test`, `npm run typecheck`, `npm run build`.
- [ ] **Step 5: 브라우저 확인**(5183): 세 탭으로 하나씩 넣고 옮기기·크기(비율 고정, Shift 로 풂), 최근 서명 다시 넣기, 흰 바탕 지우기 켬/끔 차이, 키보드만으로 창 열기→글자로→넣기, 창을 닫으면 서명 도구 단추로 포커스가 돌아감. 콘솔 오류 0.
- [ ] **Step 6: 커밋** — `feat: 서명 창(그리기·글자로·그림 올리기, 세션 최근 서명)`.

**로딩 상태:** 그림 올리기 변환 → 창 안 미리보기 자리에 스켈레톤(스펙 4.5, 즉시). 글자 서명 글꼴 받기 → 미리보기 자리에 진행률 바 + 취소(사용자가 시작, 총 바이트를 안다). 넣은 뒤 → 덧그리기 유지.

---

## Task 18: 고지와 배포 설정

**Files:**
- Modify: `scripts/third-party-notices.mjs`, `public/THIRD-PARTY-NOTICES.md`(스크립트로), `src/config/security-headers.ts`, `docs/fonts.md`(최종 크기·해시 확인)
- Test: `scripts/third-party-notices.test.mjs`(있는 파일), `src/config/security-headers.test.ts`(있는 파일)

**먼저 읽는다:** `scripts/third-party-notices.mjs`(`BUNDLED`·`EMBEDDED`), `src/config/security-headers.ts`(`vercelConfig` 의 캐시 규칙), `docs/fonts.md`, `public/fonts/` 목록.

**Interfaces:**
- Consumes: `FONT_FILES`(과제 15), `public/fonts/OFL-*.txt`(과제 1).
- Produces: 고지 문서에 `## 글꼴` 절(글꼴마다 이름·판·저작권 줄·라이선스 SIL Open Font License 1.1·원문). `vercelConfig()` 의 캐시 규칙에 `/fonts/(.*)` → `Cache-Control: public, max-age=31536000, immutable`.

**규칙:** 글꼴 저작권 줄과 판은 글꼴 파일의 `name` 표와 받은 라이선스 원문에서 옮겨 적는다(기억으로 쓰지 않는다). CSP 지시어는 바꾸지 않는다(테스트가 지킨다).

**Steps:**
- [ ] **Step 1: 실패하는 테스트** — 고지 생성 결과에 글꼴 다섯 이름과 `SIL Open Font License`; `vercelConfig()` 에 `/fonts/(.*)` 캐시 규칙; `HEADER_CSP` 가 바뀌지 않음(기존 값과 같은 문자열).
- [ ] **Step 2: RED.**
- [ ] **Step 3: 구현** → 고지 다시 만들기.
- [ ] **Step 4: GREEN** — `npm test`, `npm run build`(그 뒤 `dist/fonts/` 다섯 파일의 sha256 이 `docs/fonts.md` 와 같은지 `shasum -a 256` 으로).
- [ ] **Step 5: 커밋** — `docs: 글꼴 고지와 글꼴 캐시 규칙`.

**로딩 상태:** 해당 없음.

---

## Task 19: 검증·성능·문서

**Files:**
- Create: `scripts/verify-objects.mjs`, `scripts/verify/object-bundle.mjs`, `scripts/verify/object-checks.mjs`, `scripts/verify/object-mutations.mjs`, `scripts/perf-stage3.mjs`, `docs/verification/stage3.md`, `docs/stage4-notes.md`
- Modify: `package.json`(`scripts` 에 `"verify:objects": "node scripts/verify-objects.mjs"`), `docs/stage3-notes.md`(3단계가 바꾼 것), `README.md`(넣기 기능 한 단락)
- Test: `scripts/verify/object-checks.test.mjs`(검사 함수 자체), 대조 변이(아래)

**먼저 읽는다:** `scripts/verify-edits.mjs`·`scripts/verify/common.mjs`·`edit-sequence.mjs`·`edit-checks.mjs`·`raster.mjs`·`poppler.mjs`·`leak-check.mjs`·`chrome-stage.mjs`, `docs/verification/stage2.md`(형식과 성능 수치), 스펙 7장, 보고서 (a)~(d).

**검사(스펙 7.1 의 일곱):**
1. **화면 = 저장**: 문서마다 개체 묶음(`object-bundle.mjs` — 종류 일곱 전부, 텍스트는 다섯 글꼴, 각도 0·37·90°, 불투명도 0.4, 서로 겹침, 쪽마다 개체 12개)을 첫·가운데·끝 쪽에 넣고, 쪽마다 엔진 `preview`(세션 길 그대로) 그림과 `buildDocument` 결과의 그 쪽 그림이 PDF.js 에서 화소까지 같다(`diffPixels` 0).
2. **원래 내용 불변**: 개체를 넣은 쪽에서 개체 경계 상자(+2pt) 밖 화소가 개체 없는 저장과 같다(PDF.js·poppler). 원래 내용 스트림의 풀린 바이트 해시가 같다 — 짝 없는 `Q` 사본으로 바뀐 스트림은 빼고 그 수를 보고(설계 결정 13).
3. **다른 뷰어**: `pdfinfo`·`pdftoppm` 이 오류 없이 끝나고, `pdftotext` 결과에 넣은 글(줄바꿈·공백 정리 후)이 그대로 있고, 개체 영역 가운데 화소가 넣은 색(±8)이다. Chrome 내장 뷰어·macOS 미리보기·Acrobat 확인 절차를 `docs/verification/stage3.md` 에 적는다(사람이 하는 일 — 결과 칸을 비워 둔다).
4. **지운 것은 없다**: 표지 글(`"MPDEL-<무작위>"`), 표지 그림(무작위 화소 PNG), 표지 메모를 넣었다 지운 상태(실행 취소 아님 — 지우기 commit)로 저장 → 결과의 모든 문자열·풀린 스트림에 표지 글(UTF-16BE·글리프 번호 hex 둘 다)이 없고, 표지 그림 스트림 해시가 없다.
5. **2단계와 함께**: 개체 있는 쪽을 옮기기·돌리기(90)·지우기·추출·나누기 → 개체가 그 쪽과 함께 맞는 자리에(그림 비교). 암호 문서(fixture `ko-nanumgothic-open`, 암호는 `scripts/verify/common.mjs` 의 값)에 메모 → 같은 암호로 연 PDF.js 의 메모 글이 같고 평문 바이트가 없다.
6. **좌표**: 회전 90·180·270 쪽, 보이는 영역이 원점이 아닌 쪽(합성), 크기 섞인 문서에서 화면 점(`pageSpaceToScreen` 의 역)을 골라 넣은 사각형의 저장된 자리(그림에서 찾은 가운데)가 기대 자리와 0.5pt 이하.
7. **키보드·콘솔·외부 요청**: 브라우저(Playwright, 5184 preview)에서 키보드만으로 일곱 종류(서명 셋 길 가운데 키보드 길 둘)를 넣고·고치고·지우고 내려받는 절차를 실행. 콘솔 오류 0, 같은 출처 밖 요청 0(`browser_network_requests`).

**대조 변이(검사가 실패를 잡는지):** `object-mutations.mjs` 가 결과 바이트·그림을 일부러 망가뜨려 해당 검사가 실패하는지 확인한다 — ① 미리보기 바이트의 개체 색 하나를 바꿈 → 검사 1 실패 ② 원래 내용 스트림 하나에 공백 한 바이트를 더함 → 검사 2 실패 ③ 지운 표지 글을 쓰이지 않는 스트림 객체로 남김 → 검사 4 실패 ④ 저장된 사각형을 1pt 옮김 → 검사 6 실패. 넷 다 실패하지 않으면 검사가 틀린 것이다.

**성능(스펙 7.2 — 재서 `docs/verification/stage3.md` 에 표로):**
- 조작을 마친 뒤 엔진 결과가 보이기까지: 쾌적 범위 문서(100쪽·50MB 에 가까운 표본 셋)에서 브라우저 시간(commit 시각 → 그 쪽 캔버스 그림 키에 새 내용 판이 들어간 시각)을 10번씩, 중앙값·최댓값. 300ms 이하.
- 끄는 동안 긴 작업(50ms 초과): `PerformanceObserver({ type: "longtask" })` 로 5초 끌기 동안 0.
- 개체 200개 쪽에서 위 두 수치가 2배 이하.
- 저장 시간: 같은 문서의 2단계 저장 시간 대비 개체 100개(그림 10개 포함) 저장이 +1초 이하(`scripts/perf-stage3.mjs`, Node, 5번 중앙값).
- 번들: `npm run build` 뒤 첫 화면 JS(`dist/index.html` 이 불러오는 파일)에 fontkit 고유 문자열·`.ttf` 가 없고, 2단계 대비 크기 변화(바이트)를 적는다.
- 기준을 넘으면 원인을 찾아 고치거나(그 과제 파일), 고치지 못하면 사실대로 적는다(스펙 7.2).

**문서:**
- `docs/verification/stage3.md`: 2단계 문서 형식 — 표본 목록, 검사별 결과 표, 대조 변이 결과, 성능 표, 사람 확인 절차, 알려진 차이(설계 결정 13 의 사본 스트림 수, 결정 21 의 겹쳐 보이는 순간, 글 쓰는 중 줄 나눔 차이 사례).
- `docs/stage3-notes.md`: 3단계가 바꾼 규칙(개체 상태·내용 판·그림 키 네 필드·미리보기 길 S1·자산 짐) 절을 더한다(기존 절은 고치지 않고 "3단계에서 바뀜" 표시만).
- `docs/stage4-notes.md`(새로): 4단계가 알아야 할 것 — 사용자 글꼴·같은 글꼴 판정이 들어갈 자리(`FontKey` 가 닫힌 집합인 점), 기존 글자 고치기와 덧붙이기 감싸기의 관계, 원본 주석 고치기, 미리보기 길과 성능 수치, 남은 위험.

**Steps:**
- [ ] **Step 1: 검사 함수 테스트 먼저**(`object-checks.test.mjs` — 작은 합성 PDF 로 각 검사가 같은 것엔 통과, 다른 것엔 실패) → RED → 구현 → GREEN.
- [ ] **Step 2: `npm run verify:objects` 를 fixtures 만으로**(빠른 길 — 2단계 `verify-edits` 와 같은 `--fixtures` 선택지) → 통과.
- [ ] **Step 3: 표본 전체**(문서 하나씩 자식 프로세스, 한 번에 하나) → 실패한 문서는 원인을 찾아 해당 과제 파일에서 고치고 다시. 고치지 못한 것은 문서·쪽·검사를 적는다.
- [ ] **Step 4: 대조 변이** → 넷 다 잡힘.
- [ ] **Step 5: 브라우저 검사 7·성능** → 수치 기록.
- [ ] **Step 6: `npm run verify` 한 번**(2단계 검증이 그대로 통과).
- [ ] **Step 7: 문서 셋** 작성.
- [ ] **Step 8: 커밋** — `test: 3단계 검증(화면=저장·원래 내용 불변·지운 것 없음·좌표)과 성능 기록`.

**로딩 상태:** 해당 없음(검증 스크립트). 다만 검사 7 의 브라우저 절차에서 과제 14·15·17 의 기다림 표시(스켈레톤·진행률 바·스피너)가 실제로 보이는지 확인해 표에 적는다.

---

## 스펙에 대한 질문과 내가 정한 답

스펙이 열어 두었거나 코드 사실과 맞지 않아 이 계획이 정한 것이다. 사용자 보고 대상.

1. **선·화살표의 손잡이**(스펙 4.2 "손잡이 8개, 회전 1개"): 선에 상자 손잡이를 붙이면 끝점을 따로 옮길 수 없다. → 선·화살표는 끝점 손잡이 2개(설계 결정 4). 상자 개체는 스펙 그대로.
2. **원래 내용 바이트 해시**(스펙 5.1·7.1-2): 짝 없는 `Q` 가 있는 스트림은 2단계 규칙대로 그 `Q` 를 지운 사본으로 바뀐다(스펙 5.1 이 요구하는 처리). → 해시 비교에서 그 스트림을 빼고 수를 보고한다(설계 결정 13).
3. **감쌀 수 없는 쪽**: 스펙에 없다. → 개체를 조용히 빼지 않고 오류로 멈추고, 그 쪽에 넣는 조작은 미리보기 실패로 되돌린다(설계 결정 12).
4. **글꼴이 없는 글자의 대체**(스펙 5.4 "다른 보유 글꼴로"): 어느 글꼴로 대체할지 정하지 않았다. → 본고딕 보통 하나만(설계 결정 7). 그 글꼴에도 없으면 네모.
5. **텍스트를 끝낸 뒤 엔진 결과**: 상자 높이를 엔진 줄 나눔으로 정해야 저장과 같다. → 끝낼 때 엔진에 높이를 묻고 받은 뒤 commit(설계 결정 6). 글꼴을 다 받기 전에는 끝내지 않고 기다린다(결정 17).
6. **"내려받기 전 안내"**(스펙 5.4): 2단계에는 만들기가 끝난 뒤의 결과 안내(`DownloadNotice`)가 있다. → 새 알림 셋을 그 안내에 넣는다(과제 8). 만들기 전에 따로 묻는 창은 만들지 않는다.
7. **"서비스의 글꼴·라이브러리 고지"**(스펙 6장): 화면 안 고지 화면은 없다. → `public/THIRD-PARTY-NOTICES.md` 에 더한다(설계 결정 30).
8. **개체 편집의 알림**: 2단계 쪽 편집은 눈에 보이는 알림(되돌리기 단추)을 낸다. 개체 편집마다 알림을 띄우면 그리기·형광펜처럼 이어 쓰는 도구에서 거슬린다. → "do" 는 상태 알림만, 실행 취소·다시 실행은 2단계와 같은 알림(설계 결정 19).
9. **조작 직후 잠깐 겹쳐 보임**: 미리보기를 쪽 단위로 그리면 조작 시작 직후 중간 그림이 올 때까지 옛 자리의 개체가 보인다. → 받아들이고 검증 문서에 적는다(설계 결정 21).
10. **키보드로 그리기·글자 표시**(스펙 4.2 "끌기로만 되는 일은 없다", 7.1-7): 자유 그리기는 화살표로 펜을 옮기는 "키보드 그리기", 글자 표시는 패널의 영역 입력으로(과제 12·16). 서명 그리기 탭은 키보드 대신 다른 두 탭.
11. **글꼴 파일을 저장소에 넣기**: 스펙 9장 결정 4 대로 넣는다. 크기는 `docs/fonts.md` 에 적는다.
12. **최근 서명의 그림**: 스펙 2.2 "브라우저를 닫으면 사라진다"와 맞게 세션 메모리에만, 이력에서 빠져도 세션 동안 놓지 않는다(과제 17).

## 요구사항 대응표

| 스펙 | 요구 | 과제 |
|---|---|---|
| 2.1 | 이미지 | 5(쓰기), 14 |
| 2.1 | 텍스트 상자 | 7, 15 |
| 2.1 | 서명(세 방법) | 17 (5·7 재사용) |
| 2.1 | 도형 사각형·타원·선·화살표 | 4, 5, 13 |
| 2.1 | 자유 그리기 | 4, 5, 13 |
| 2.1 | 형광펜·밑줄·취소선 | 8, 16 |
| 2.1 | 메모 | 8, 16 |
| 2.1 | 공통 조작 | 4, 10, 11, 12 |
| 2.1 | 실행 취소·다시 실행 | 3, 10 |
| 2.1 | 2단계 지적 여섯 | 0 |
| 2.2 | 넣지 않는 것(묶기·안내선·여럿 크기 조절 없음, 다른 쪽 끌기 없음, 보관함 없음, 주석 도형 없음) | 12(여럿은 옮기기·지우기·복제만), 17(세션만), 5(쪽 내용) |
| 3.1 | 개체 표·쪽별 목록·쪽에 묶임 | 2 |
| 3.1 | 쪽 옮기기·지우기·추출·나누기와 함께 | 2, 10, 19 |
| 3.1 | 좌표(돌리기 전 쪽 공간·보이는 영역 기준·한 곳에서 변환) | 3 |
| 3.1 | 공통·종류별 값 | 2 |
| 3.1 | 자산은 한 번, 안 쓰는 자산 놓기 | 3, 10 |
| 3.1 | `isPristine` | 2 |
| 3.2 | 한 조작 = 한 칸, 도중 변화 제외 | 10, 12, 15 |
| 3.2 | 1초 안 합치기 | 3, 10 |
| 3.2 | 선택은 이력 밖, 실행 취소 뒤 고름, 넣으면 고름 | 10 |
| 4.1 | 도구 줄·하나만 켜짐·Esc·넣은 뒤 선택으로(이어 쓰는 도구 예외) | 10, 11 |
| 4.1 | 속성 패널(없으면 접힘) | 11, 13~17 |
| 4.1 | 보기 전용·잠금 | 10, 11 |
| 4.2 | 누르기·Shift·영역 고르기 | 12 |
| 4.2 | 손잡이·비율·회전 15° | 4, 12 |
| 4.2 | 키보드(화살표·Delete·복사 붙여넣기·복제·순서·Tab·Enter·Esc) | 11, 12, 15, 16 |
| 4.2 | 포커스가 대상을 정함, Delete 는 개체만 | 11, 12 |
| 4.2 | 쪽 밖 금지·최소 4pt | 4, 12 |
| 4.2 | 글자 표시·메모의 조작 범위 | 12, 16 |
| 4.2 | 접근성 이름·상태 알림·끌기 없이 모두 | 2, 11, 12, 16 |
| 4.3 | 텍스트 동작·기본값 | 15 |
| 4.3 | 이미지 길·크기 | 14 |
| 4.3 | 서명 창·안내 글·흰 바탕 지우기·최근 셋 | 17 |
| 4.3 | 도형·그리기 기본값·Shift | 13 |
| 4.3 | 글자 표시 도구·떠오르는 막대·기본 색 | 16 |
| 4.3 | 메모 아이콘·창 | 16 |
| 4.4 | 미리보기 PDF·같은 함수 | 5, 6, 9 |
| 4.4 | 도중 덧그리기·결과까지 유지·실패 롤백 | 10, 12 |
| 4.4 | 화면 전용 요소는 파일 밖 | 12(층이 파일과 무관), 19(검사 1) |
| 4.4 | 그림 키에 내용 판·글자층 다시 읽기 | 3, 9 |
| 4.4 | 썸네일도 미리보기 | 9 |
| 4.5 | 기다림 표 넷 | 12, 14, 15, 17 |
| 5.1 | 모듈 하나·저장과 미리보기 | 5, 6 |
| 5.1 | 덧붙이기·q…Q·짝 없는 Q | 5 |
| 5.1 | 공유 쪽·자원 복제·이름 겹침 없음 | 5 (2단계 `rebuildPages` 의 쪽 복제 그대로) |
| 5.1 | 주석 `/Annots`·`/AP` 직접 | 8 |
| 5.1 | 지운 개체·안 쓰는 자산 없음 | 5, 6, 19 |
| 5.1 | 2단계 저장 규칙·서명·PDF/A 알림 | 6 (`buildDocument` 그대로) |
| 5.2 | 도형·그리기·불투명도·화살촉·0.25pt·베지어·같은 함수 | 4, 5, 12 |
| 5.2 | 텍스트 부분 글꼴·ToUnicode·줄 나눔 규칙 | 7 |
| 5.2 | 이미지 JPEG/PNG·같은 그림 한 객체 | 5 |
| 5.2 | 서명은 새 종류 아님 | 17 |
| 5.2 | 글자 표시 주석 필드·곱하기·글쓴이 없음 | 8 |
| 5.2 | 메모 주석 필드·암호 문자열 | 8 |
| 5.3 | 형식·HEIC 안내·EXIF·기준선 JPEG 그대로·PNG/JPEG 0.92·1,600만·50MB·비동기·서버 없음 | 14 |
| 5.4 | 그림 줄임 알림 | 14 |
| 5.4 | 대체 글꼴 글자 수 | 7, 8 |
| 5.4 | 찍지 못한 글자: 쓰는 중·내려받기 안내 | 15, 8 |
| 5.4 | 오류 셋(그림·글꼴(다시 시도)·미리보기(되돌림)) | 14, 15, 10 |
| 5.4 | 태그 문서 알림 | 8 |
| 6 | 글꼴 다섯·OFL·`docs/fonts.md` | 1, 18 |
| 6 | 같은 출처·처음만 받기·브라우저 저장소 | 15, 18 |
| 6 | 입력 칸도 같은 글꼴 | 15 |
| 6 | fontkit | 7 |
| 6 | 고지 | 7, 18 |
| 7.1 | 1~7 | 19 (각 검사), 1(사전 실험) |
| 7.2 | 300ms·긴 프레임·200개·저장 +1초·번들 | 6, 7, 12, 19 |
| 8 | 위험 대응(미리보기 갈림·줄 나눔·부분 글꼴·Q 넘침·곱하기 미지원·글꼴 크기·저장소 크기·태그·단축키 겹침) | 1, 19 / 15 / 1 / 1, 5 / 1, 8 / 15 / 1 / 8 / 11 |
| 9 | 결정 1~12 | 9, 10 / 3 / 7 / 1 / 6, 8 / 5, 8 / 17 / 14 / 12 / 7, 15 / 10 / 8 |

## Produces ↔ Consumes 이름 대조

| 이름 | 만드는 과제 | 쓰는 과제 |
|---|---|---|
| `ObjectId`, `AssetId`, `FontKey`, `PageObject` 와 종류 타입, `Frame`, `Color`, 기본값 상수, `objectLabel`, `isBoxed`, `isPageObject` | 2 | 3~17 |
| `DocState.objects`·`layers`, `objectsOn`, `hasObjects` | 2 | 3, 5, 6, 10 |
| `addObject`·`addObjects`·`updateObjects`·`removeObjects`·`reorderObjects`·`OrderMove`·`pageOfObject`·`checkObjectInvariants` | 2 | 10, 19 |
| `attachObjectRecord`·`objectRecordOf`·`ObjectRecord`·`ObjectVerb` | 2 | 10 |
| `commitMerged`·`rollback`·`MergeTag`·`MERGE_WINDOW_MS` | 3 | 10 |
| `assetsInHistory`·`pageAssets`·`pageFonts`·`assetsOf`·`fontsOf` | 3 | 10 |
| `objectSerial`·`contentKey`·`contentKeyOf` | 3 | 9, 12 |
| `pageSpaceToPdf`·`pdfToPageSpace`·`pageSpaceToScreen`·`screenToPageSpace`·`pageSpaceScale`·`pageSpaceSize` | 3 | 4, 12, 14, 15, 16 |
| `frameMatrix`·`Handle`·`PageSize`·`resizeFrame`·`rotateFrame`·`moveObject`·`clampCenter`·`nudgeVector`·`offsetForPaste`·`rescaleForPage`·`objectsInRect`·`squareFrom`·`snapLine`·`PASTE_OFFSET_PT` | 4 | 5, 10, 12, 13 |
| `simplifyPoints`·`smoothPath`·`PathSeg`·`inkFromStrokes`·`inkStrokesInPage`·`INK_TOLERANCE` | 4 | 5, 12, 13, 17 |
| `arrowHead`·`ArrowHead` | 4 | 5, 12 |
| `panelBoxOf`·`applyPanelBox`·`PanelBox` | 4 | 11, 16 |
| `PageNames`·`wrapAndAppend` | 5 | 7, 8 |
| `fmt`·`rgbOf`·`colorOps`·`matrixOp`·`pathOps`·`ellipseOps` | 5 | 7, 8 |
| `ImagePayload`·`ImageShelf` | 5 | 6, 10, 14 |
| `writePageObjects`·`ObjectTarget`·`ObjectAssets`·`WriteReport`·`TextWriter`·`AnnotWriter` | 5 | 6, 7, 8 |
| `content-unwrappable`·`object-unwritable` | 5 | 10(실패 문구 경유) |
| `previewState` | 6 | 10 |
| `AssetPayload`·`EMPTY_ASSETS`·`PreviewOutput`·`EngineClient.preview`·`build` 의 `assets`·`makeObjectAssets` | 6 | 7, 8, 10 |
| `RewriteReport.objects` | 6 | 8 |
| `wrapText`·`WrapLine`·`NO_LINE_START`·`isCjk` | 7 | 7(엔진 안) |
| `FontShelf`·`FONT_TAGS`·`layoutText`·`createTextWriter` | 7 | 7(엔진 안) |
| `TextMeasure`·`EngineClient.layoutText`·`font-unavailable` | 7 | 15, 17 |
| `HIGHLIGHT_ALPHA`·`MARK_FLAGS`·`NOTE_FLAGS` | 8 | 16(테스트) |
| `text-fallback`·`text-missing`·`untagged-additions`·`BuildDetail.fallbackChars`·`missingChars` | 8 | 19 |
| `ViewPage.content`·`previewKey`·`previewTextKey`·`renderKey`(4 인자)·`DrawSource.content`·`PageRenderView.src` | 9 | 10, 12 |
| `PreviewStore`·`createPreviewStore`·`PREVIEW_CACHE_MAX`·`usePreviewDemand` | 9 | 10, 12 |
| `ToolId`·`STICKY_TOOLS`·`ObjectSelection`·`ObjectAction`·`AppState` 새 필드 | 10 | 11~17 |
| `ObjectEdit`(`add`·`addMany`·`addAcross`·`change`·`remove`·`duplicate`·`reorder`·`nudge`·`copy`·`paste`·`select`·`setTool`·`blockReason`) | 10 | 11~17 |
| `AssetStore`·`StoredImage`·`ObjectIds`·`ObjectClipboard`·`InterimStore`·`FontSource`·`payloadForPage`·`payloadForState` | 10 | 12, 14, 15, 17 |
| `TOOLS`·`toolBlockReason`·`routeBracket`·`PropsSection`·`PropertiesPanel` | 11 | 13~17 |
| `DragKind`·`dragPreview`·`withoutObjects`·`sketchTargets`·`keepRatioDefault`·`DRAG_THRESHOLD_PX`·`ObjectLayer` | 12 | 13, 15, 16 |
| `ToolDefaults`·`getToolDefaults`·`setToolDefaults`·`SWATCHES`·`ColorField` | 13 | 15, 16, 17 |
| `ImageConverter`·`ConvertedImage`·`ImageOpenError`·`placeSize`·`StoredImage.downscaledFrom` | 14 | 17 |
| `FONT_FILES`·`FontStore`·`TextFlow` | 15 | 17, 18 |
| `RecentSignatures`·`SignatureTemplate`·`signatureObject` | 17 | 17 |

## 자리표시 찾기

이 문서에서 "TBD", "적절히", "비슷하게", "등등", "추후" 를 찾아 없음을 확인했다(작성 끝에 `grep`). 사전 실험이 정할 값(S1~S4)은 자리표시가 아니라 **결정 규칙이 적힌 실험 결과**이고, 기본값(가정)과 바꾸는 조건이 과제 1 에 있다.

