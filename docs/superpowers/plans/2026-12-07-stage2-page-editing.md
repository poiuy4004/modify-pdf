# 2단계 페이지 편집 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 열어 둔 PDF 의 쪽을 순서 바꾸기·삭제·회전·다른 PDF 끼워 넣기·빈 쪽 추가로 고치고, 추출·나누기(ZIP)와 함께 고친 결과를 내려받게 한다. 화면에 보이는 쪽 배열과 내려받은 파일이 같고, 지운 쪽의 내용이 파일에 남지 않으며, 암호·서명·제한을 거짓 없이 알린다.

**Architecture:** 쪽 편집은 변하지 않는 `DocState` 를 새로 만드는 순수 연산(`src/core`)이고, 화면은 엔진을 거치지 않고 각 쪽을 자기 원본의 PDF.js 문서에서 "원본 회전 + 더한 회전"으로 그린다. 엔진(Web Worker 안의 `@cantoo/pdf-lib`)은 원본 여러 개를 세션에 들고, 저장할 때 바탕 문서를 원본 바이트에서 새로 읽어 쪽 목록을 상태대로 다시 짠 뒤 도달할 수 없는 객체를 버리고 전체를 다시 쓴다. 나누기 결과는 압축 없는 ZIP 을 직접 만든다.

**Tech Stack:** `react`·`react-dom` 19.3.1, `vite` 8.4.1, `typescript` 7.0.2, `@vitejs/plugin-react` 6.3.1, `pdfjs-dist` 6.5.438, `@cantoo/pdf-lib` 2.11.1, `@types/node` 26.6.11, `@types/react` 19.3.3, `@types/react-dom` 19.3.0 (모두 `package.json` 에서 확인한 값). Node 26 내장 테스트 러너(타입 지우기 실행), poppler(`pdftoppm`·`pdftotext`·`pdfinfo`), `unzip`·`zipinfo`·`ditto`(ZIP 검증 전용).

**Spec:** `docs/superpowers/specs/2026-12-07-stage2-page-editing-design.md` (이하 "스펙". 절 번호는 이 문서 기준). 바탕: `docs/superpowers/specs/2026-12-03-pdf-editor-design.md`(이하 "전체 설계"), `docs/stage2-notes.md`.

**조정자에게:** 구현자는 자기 과제 글만 읽는다. 과제를 넘길 때 아래 **Global Constraints 전체**를 함께 넘긴다(각 과제 글은 이것이 함께 온다고 전제한다).

## Global Constraints

- **언어**: 응답·코드 주석·문서·커밋 메시지는 한국어. 식별자·파일명·브랜치명은 영어. 화면 문구는 한국어이고 코드에 직접 쓴다.
- **새 라이브러리 금지**: `package.json` 에 있는 것만 쓴다(위 Tech Stack). 테스트·상태 관리·UI·아이콘·ZIP·끌어 옮기기 도구를 포함해 어떤 패키지도 더하지 않는다. 필요하다고 판단되면 멈추고 보고한다. 버전은 바꾸지 않는다.
- **문서 선확인**: 라이브러리 API·설정 키·CLI 플래그를 쓰는 코드는 쓰기 전에 context7 로 확인하되, **설치된 버전의 소스·타입 정의(`node_modules/pdfjs-dist`, `node_modules/@cantoo/pdf-lib`)가 기준**이다. 무엇을 확인했는지 보고에 한 줄로 적는다.
- **기억 의존 금지**: 파일 내용·이름·시그니처·명령 결과·버전은 읽거나 실행해 확인한 뒤 쓴다. 수정할 파일은 수정 전에 읽는다. 실행하지 않은 결과를 서술하지 않는다. 확인한 것과 가정한 것을 구분해 보고하고, 확인하지 못한 것은 그렇게 적는다. 이 계획에 적힌 기존 이름도 쓰기 전에 파일에서 다시 확인한다(계획과 코드가 어긋나면 코드가 기준이고, 어긋남을 보고한다).
- **파일 분리**: 함수·컴포넌트·데이터 상수가 50줄을 넘거나 서로 다른 파일 2곳 이상에서 쓰이면 별도 파일로 나눈다. 손대는 범위만 정리하고, 무관한 기존 코드의 위반은 보고만 한다.
- **품질 우선**: 속도·편의보다 정확도·완성도. 검증을 건너뛰거나 범위를 줄이지 않는다.
- **TypeScript**: `strict`. Node 가 타입을 지워 바로 실행하므로 지울 수 있는 문법만 쓴다(`enum`·`namespace`·생성자 매개변수 속성 금지). 상대 경로 import 에는 `.ts`/`.tsx` 확장자를 적고, 타입만 가져올 때는 `import type`.
- **테스트**: `src/core`·`src/engine` 의 공개 함수는 모두 `*.test.ts` 로 시험한다. 실패하는 테스트를 먼저 쓰고 RED 를 실행해 확인한 뒤 구현한다. 실행: `npm test`(= `node --test "src/**/*.test.ts" "scripts/**/*.test.mjs"`), `npm run typecheck`, `npm run build`. 이 계획을 쓸 때 `npm test` 는 756개 통과였다.
- **외부로 보내지 않는다**: 앱 코드는 같은 출처 밖으로 요청하지 않는다. 파일은 브라우저 안에서만 처리한다.
- **로딩 상태**(전역 규칙): 기다리는 모든 지점에 스켈레톤·스피너·진행률 바 중 하나. ① 이미 보이는 내용은 지우지 않는다(데이터셋이 바뀔 때만 예외). ② 사용자가 시작했고 총량·진행을 아는 일은 진행률 바, 빈 자리를 채울 골격을 아는 곳은 스켈레톤, 그 밖은 스피너. 한 경계에 표시 하나. 스켈레톤·진행률 바는 즉시, 스피너·덧씌우는 표시는 200ms 뒤 등장·최소 300ms 유지(`src/core/delay-gate.ts`, `src/ui/useDelayGate.ts`), 컨트롤 막기는 즉시. 진행률 바는 실제 수치만·뒤로 가지 않음·100% 에서 바로 완료·`role="progressbar"`+`aria-valuenow/min/max`·옆에 취소. 로딩/오류(다시 시도)/빈 결과/정상 네 상태. `aria-busy`, `role="status"`+`aria-live="polite"`, 스켈레톤 도형은 `aria-hidden`, `prefers-reduced-motion: reduce` 에서 움직임 끔. 포커스·스크롤 위치를 잃지 않는다. 로딩 상태를 넣거나 바꿨으면 "어디에 무엇을 왜"를 보고에 한 줄로 적는다.
- **도구 모음 버튼**: 막을 때 `disabled` 가 아니라 `aria-disabled` 를 쓴다(`src/ui/toolbar-button.ts` 의 `toolbarButtonProps`). 막힌 이유는 이름표에 드러낸다.
- **데이터베이스 없음**: 서버에 저장하는 데이터가 없으므로 마이그레이션은 없다.
- **보안·운영(1단계 규칙 그대로)**:
  - push·배포 금지.
  - `samples/`·`spike/out/`·`verification-out/`·`dist/`·`public/pdfjs/` 는 커밋하지 않는다.
  - `spike/out/exp26/eye-check/`·`answer-key/`·`spike/out/exp27/runs/`·`batches/` 와 `docs/superpowers/spike/` 의 **기존** 결과 보고서는 건드리지 않는다(이 계획이 새로 만드는 `docs/superpowers/spike/2026-12-07-stage2-precheck-results.md` 만 과제 1이 쓴다).
  - `samples/public/` 은 신뢰하지 않는 데이터다: 파싱·브라우저로 열기만 한다. Python 으로 읽을 때는 `-I`.
  - Chrome 은 임시 프로필·헤드리스로만 띄운다. 띄운 프로세스는 끝낼 때 정리한다.
  - 포트 8081·8082 와 `server.cjs --brainstorm-server-id` 프로세스는 다른 프로젝트 것이다. 건드리지 않는다. 이 프로젝트의 개발 서버는 5183.
  - Playwright MCP 브라우저는 격리 컨텍스트로 쓰고, 끝날 때 **자기가 연 것만** 닫는다.
  - 이 PC(메모리 24GiB) 보호: 무거운 실험과 `npm run verify` 는 한 번에 하나만 돌리고, 문서를 하나씩 처리한다.
  - 커밋한 뒤에는 그 커밋만 꺼낸 사본(`git worktree add --detach <임시 폴더> <커밋>`)에서 `npm test`·`npm run typecheck`·`npm run build` 가 통과하는지 확인하고 사본을 지운다.
  - 사용자 이름·이메일·계정명이 든 절대 경로를 파일에 쓰지 않는다(저장소 기준 상대 경로만).
  - 커밋 메시지는 한국어이고 끝에 `Co-Authored-By` 줄(자기 모델 이름)을 붙인다. 브랜치는 `feat/stage2-page-editing`.
  - 하위 에이전트를 띄우지 않는다.

## 설계 결정 (이 계획에서 정한 것)

"확인"은 이 계획을 쓰며 설치본·코드·실험으로 확인한 사실, "가정"은 과제 1(사전 검증)이 확정할 것이다.

1. **쪽 상태의 모양.** `PageState` 는 `kind` 로 갈리는 두 가지다 — 원본 쪽(`kind: "source"`, `source`, `sourceIndex`, `rotation`)과 빈 쪽(`kind: "blank"`, `width`, `height`, `rotation`). 빈 쪽도 돌릴 수 있어야 하므로 `rotation` 을 둘 다 갖는다. `DocState.base` 는 바탕 문서의 `SourceId`. `DocState.sources` 는 **바탕 문서 + 지금 쪽이 하나라도 가리키는 원본**만 담는다(끼워 넣었다가 그 쪽을 모두 지우면 원본이 하나로 돌아와 `isPristine` 이 참이 될 수 있다).
2. **쪽 고유 번호.** 원본 쪽은 지금처럼 `` `${sourceId}:${sourceIndex}` ``(원본 번호는 `src/app/open-flow.ts` 의 `doc-${++seq}` 를 끼워 넣기도 함께 써서 세션 안에서 겹치지 않는다). 빈 쪽 번호는 순수 함수가 만들지 않고 **호출하는 쪽이 넘긴다**(`blank-${n}`, n 은 앱의 증가 카운터). 상태 안에 카운터를 두면 실행 취소 뒤 같은 번호가 다시 쓰이기 때문이다.
3. **"그 편집이 건드린 쪽"은 편집 기록표로 안다.** 순수 연산이 새 상태를 만들 때 `EditRecord`(종류·건드린 쪽·옛 자리·새 자리)를 그 상태 객체에 `WeakMap` 으로 붙인다(`src/core/edit-record.ts`). 상태 두 개를 비교해 추측하지 않는 이유: 묶음 이동에서 "옮겨진 쪽"을 비교만으로는 가릴 수 없다(10쪽 가운데 앞 8쪽을 뒤로 보낸 것과 뒤 2쪽을 앞으로 보낸 것은 결과가 같다). `History<S>` 와 `DocState` 의 모양·동일성 판정은 그대로다.
4. **선택·알림·편집 뒤 이동은 앱 상태에 두고 리듀서가 계산한다.** `commit`·`undo`·`redo` 가 일어날 때 `src/app/edit-reduce.ts` 가 순수 함수 `afterEdit` 로 새 선택·지금 쪽·스크롤 요청·알림 문구를 한 번에 정한다. 화면은 dispatch 한 번만 하면 된다.
5. **화면의 캐시 키.** 그림·썸네일 슬롯의 주소는 `PageId`(원본 쪽은 원본 + 원본 쪽 번호와 일대일), 그 슬롯의 그림 키는 기존 `renderKey(scale, dpr)` 에 회전을 더한 값이다. 그래서 순서만 바뀐 쪽은 슬롯이 그대로이고 돌린 쪽만 키가 달라져 다시 그린다. 쪽 글자(찾기) 캐시는 원본 + 원본 쪽 번호만으로 키를 잡는다 — 글자열은 회전으로 달라지지 않으므로 돌린 쪽도 다시 읽지 않는다(스펙 4.2 의 "원본 + 원본 쪽 번호 + 회전"보다 덜 버리는 쪽이고 결과는 같다). 2단계에는 쪽 복제가 없어 한 원본 쪽이 두 자리에 나오지 않는다.
6. **회전해 그리기.** PDF.js `page.getViewport({ scale, rotation })` 의 `rotation` 에 절대 각도 `(원본 회전 + 더한 회전) mod 360` 을 넘긴다(확인: `node_modules/pdfjs-dist/types/src/display/api.d.ts` 의 `GetViewportParameters`. 생략 시 쪽의 회전이 기본값이라는 문구는 구현자가 그 파일에서 다시 읽는다). 회전이 바뀐 쪽의 옛 그림은 늘려 보여 주지 않고 바로 버려 스켈레톤으로 돌아간다(종횡비가 달라 잘못된 그림이 된다).
7. **암호 판정 맞대기(R3-1)의 1차 방법.** 화면 쪽은 `(await pdf.getMetadata()).info.EncryptFilterName != null || (await pdf.getPermissions()) !== null` 을 "PDF.js 가 본 암호 문서"로 삼는다. 엔진의 `encryption === null` 여부와 어긋나면(어느 방향이든) 바탕 문서는 보기 전용(`ViewOnlyReason` 에 `"encryption-mismatch"` 추가), 끼워 넣기는 거절. 확인: Node 의 `pdfjs-dist/legacy/build/pdf.mjs` 로 재현 입력 XSA·XSV·Upw-XSA 를 열면 `EncryptFilterName === "Standard"`·`getPermissions()` 가 `Set`, 암호 없는 fixture 는 둘 다 `null` 이었다. 브라우저 빌드에서의 재확인과 실패 시의 대안은 과제 1-⑥·과제 2에 적는다.
8. **큰 그림 상한(F16)에 걸린 쪽은 엔진이 찾는다.** PDF.js 6.5.438 은 상한을 넘은 그림을 워커 경고("Image exceeded maximum allowed size and was removed.")만 남기고 뺀다 — 쪽 단위로 알려 주는 공개 API 가 없다(확인). 그래서 엔진이 열 때 그림 XObject 의 `/Width × /Height` 가 상한을 넘는 쪽을 세어 `OpenResult.largeImagePages` 로 돌려준다. 상한 값은 화면·엔진이 함께 쓰므로 `src/core/limits.ts` 에 둔다. 엔진이 못 여는(보기 전용) 문서는 걸린 쪽을 알 수 없다(한계로 기록).
9. **저장 방법.** 바탕 문서를 원본 바이트에서 새로 읽고(`loadPdf`), 끼워 넣은 원본도 **새로 읽은 사본**에서 `copyPages` 한다(세션이 든 파싱본은 진단 전용으로 두고 저장 때문에 바뀌지 않게 한다). 확인: `copyPages` 는 호출 한 번에 `PDFObjectCopier` 하나를 써서 그 호출 안의 쪽들은 자원을 한 벌로 나눠 갖고, 호출을 나누면 겹친다 → **원본 하나에 `copyPages` 한 번**(필요한 쪽 번호만, 오름차순). 쪽 트리는 저수준으로 한 층으로 다시 쓴다(가정: 과제 1-①이 확정. 대안은 `removePage`/`insertPage`).
10. **지운 내용은 구조로 막는다.** 확인: `PDFWriter` 는 `context.enumerateIndirectObjects()` 전부를 쓰고, `removePage` 는 쪽 객체 하나만 지운다(내용·자원은 남는다). 그래서 저장 직전에 ① 결과 쪽 목록에 없는 **모든 쪽 객체를 빈 껍데기로 만든다**(`/Contents`·`/Resources`·`/Annots` 등 제거 — 어디선가 아직 가리켜도 내용에는 닿지 못한다), ② 여러 쪽이 나눠 쓰는 `/Resources` 사전에서 **결과 쪽이 쓰지 않는 이름**(지운 쪽만 쓰던 그림·글꼴 등)을 뺀다 — 이것이 없으면 지운 쪽의 그림이 사전에 이름으로 남아 "닿는 객체"가 된다, ③ 트레일러(`Root`·`Info`·`Encrypt`)에서 닿는 객체만 남기고 나머지를 `context.delete` 한다. 훑기가 한도를 넘거나 예외가 나거나, 남은 쪽의 내용을 읽지 못해 무엇이 안 쓰이는지 확신할 수 없으면 남긴 채 저장하지 않고 **저장 실패**로 알린다(스펙 7장).
11. **추출·나누기는 `build` 요청 하나로 한다.** 스펙 8장은 `extract` 요청을 적었지만, 고른 쪽만 남긴 상태(`subsetState`)를 `build` 에 넘기면 5장의 규칙이 한 곳(`buildDocument`)에만 있게 된다. 엔진 요청은 `open`·`add-source`·`drop-source`·`build`·`close` 다.
12. **취소.** `EngineClient.cancelBuild()` 가 워커를 끝내고(`terminate`) 진행 중이던 `build` 를 `EngineError("cancelled")` 로 끝낸다. 다음 요청 앞에 기억해 둔 원본 전부(바탕 먼저, 그다음 끼워 넣은 순서)를 다시 연다. 취소는 "워커가 죽은 횟수"에 세지 않는다.
13. **끌어 옮기기는 포인터 이벤트로 직접 만든다**(HTML5 끌어 놓기 API 를 쓰지 않는다). 이유: ① 창 전체에 걸린 파일 놓기(`src/ui/useFileDrop.ts`)와 이벤트가 섞이지 않는다, ② 저절로 스크롤되는 속도와 놓일 자리 계산을 순수 함수로 두고 시험할 수 있다, ③ Esc 취소·포인터 캡처를 직접 다룬다, ④ 끄는 동안 React 다시 그리기 없이 줄 표시 요소의 `transform` 만 바꿔 3,000쪽에서도 끊기지 않게 한다. 바깥에서 **파일**을 끌어 오는 것은 지금처럼 브라우저의 끌어 놓기 이벤트를 쓰고, 놓인 자리(패널 안/밖)로 뜻을 가른다.
14. **끼워 넣는 동안에는 쪽 편집·실행 취소·다시 실행을 막는다**(이유를 이름표로 알린다). 넣을 자리의 기준 쪽이 도중에 사라지는 경우를 없애고, "파일마다 이력 한 칸"을 지킨다. 보기·확대·찾기·[취소]는 된다.
15. **쪽 수 한도는 막지 않고 알린다.** 1단계에는 넘으면 막는 쪽 수 상한이 없다(확인: `src/core/limits.ts` 에는 `MAX_COMFORT_PAGES = 100`·`MAX_COMFORT_BYTES = 50MB` 뿐이고 쪽 수는 안내만 띄운다). 스펙 4.3-6 의 "쪽 수 상한을 넘으면 넣지 않는다"를 그대로 따르면 60쪽 문서 둘도 합칠 수 없고, 전체 설계 2.1("넘으면 경고 후 진행, 합친 결과 기준")과 어긋난다. 그래서 바이트 합은 1단계의 큰 파일 확인을 한 번 묻고, 쪽 수는 합친 결과로 1단계의 쪽 수 안내를 띄운다(이 문서 끝 "스펙에 대한 질문" 1번 — 조정자·사용자 확인 대상).
16. **알림의 개수·이름.** `BuildNotice` 는 지금처럼 문자열 종류로 두고(`NOTICE_TEXT` 의 `satisfies` 가 빠진 문구를 잡는다), 개수·파일 이름은 `BuildResult.detail`(새 필드)에 싣는다.
17. **쪽 이름표·구조 정보를 빼는 조건.** 회전만 한 편집은 쪽의 차례를 바꾸지 않으므로 아무것도 빼지 않는다. 쪽 이름표(`/PageLabels`)는 결과의 쪽 차례가 바탕 문서와 달라졌을 때만 지운다. 구조 정보(`/StructTreeRoot`)와 글 흐름(`/Threads`)은 **바탕 문서의 쪽이 하나라도 지워졌을 때** 통째로 뺀다(옮기기·끼워 넣기만으로는 빼지 않는다 — 쪽 객체를 직접 가리키므로 차례와 무관하다). 과제 1-⑤가 "지운 쪽 부분만 빼기"가 된다고 밝히면 그 방법으로 바꾼다.

## 파일 구조

"새로" 표시가 없는 것은 지금 있는 파일을 고친다(경로는 이 계획을 쓰며 확인했다).

| 경로 | 구분 | 맡는 일 |
|---|---|---|
| `spike/exp2/pre1-page-tree.mjs` … `pre8-save-time.mjs`, `spike/exp2/lib/rich-pdf.mjs` | 새로 | 사전 검증 ①~⑧ 실험(과제 1) |
| `docs/superpowers/spike/2026-12-07-stage2-precheck-results.md` | 새로 | 사전 검증 결과와 결정 표 |
| `src/core/doc-state.ts` | 고침 | `PageState`(두 가지)·`DocState.base`·`isPristine` |
| `src/core/page-ops.ts` | 새로 | `movePages`·`deletePages`·`rotatePages`·`insertSource`·`insertBlank`·`subsetState` |
| `src/core/edit-record.ts` | 새로 | `EditRecord`, 상태에 붙이고 읽기 |
| `src/core/source-usage.ts` | 새로 | 이력이 가리키는 원본 모음 |
| `src/core/selection.ts` | 새로 | 선택 모델(한 장·더하기·범위·전부) |
| `src/core/after-edit.ts` | 새로 | 편집·실행 취소 뒤의 선택과 갈 곳 |
| `src/core/view-pages.ts` | 새로 | 순서대로 늘어놓은 "그릴 쪽" 목록(원본·회전·크기) |
| `src/core/page-layout.ts` | 고침 | `scrollKeepingAnchor`(편집 뒤 보던 쪽 지키기) |
| `src/core/render-plan.ts`, `src/core/thumb-plan.ts` | 고침 | 쪽 주소를 번호에서 `PageId` 로, 그림 키에 회전 |
| `src/core/limits.ts` | 고침 | `MAX_IMAGE_PIXELS`, 합계 판정 |
| `src/core/drag-plan.ts` | 새로 | 끌 쪽·놓일 자리·저절로 스크롤 속도 |
| `src/core/split-plan.ts` | 새로 | 나누기 구간·미리보기·막는 이유 |
| `src/core/zip-store.ts` | 새로 | CRC-32, 압축 없는 ZIP 쓰기 |
| `src/core/download-name.ts` | 고침 | 추출·나누기 이름 |
| `src/engine/protocol.ts`, `session.ts`, `client.ts`, `engine-connection.ts`, `errors.ts` | 고침 | 여러 원본, `add-source`·`drop-source`, 취소 |
| `src/engine/open.ts`, `diagnose.ts` | 고침 | 큰 그림 쪽 세기 |
| `src/engine/large-images.ts` | 새로 | 상한을 넘는 그림이 있는 쪽 |
| `src/engine/build.ts` | 고침 | 상태를 반영하는 저장의 뼈대 |
| `src/engine/build-pages.ts` | 새로 | 쪽 목록 다시 짜기(복사·회전·빈 쪽·상속 속성 내려 적기) |
| `src/engine/build-sweep.ts` | 새로 | 빈 껍데기 만들기, 닿는 객체만 남기기 |
| `src/engine/build-resources.ts` | 새로 | 나눠 쓰는 자원 사전에서 지운 쪽의 몫 빼기 |
| `src/engine/build-outline.ts`, `build-links.ts`, `build-dests.ts`, `build-forms.ts`, `build-structure.ts` | 새로 | 책갈피·링크·이름 있는 목적지·양식·이름표/구조 정보 |
| `src/engine/test-support/rich-pdf.ts` | 새로 | 책갈피·링크·양식 등을 갖춘 시험 문서 |
| `src/engine/test-support/xref-stream-encrypt.ts` | 새로 | R3-1 재현 입력(XSA·XSV·Upw-XSA) |
| `src/viewer/encryption-probe.ts` | 새로 | PDF.js 가 본 암호 여부 |
| `src/viewer/load-document.ts`, `pdfjs-setup.ts`, `render-page.ts`, `render-slots.ts`, `page-renderer.ts`, `thumbnail-renderer.ts`, `text-layer.ts`, `page-text-cache.ts`, `find-search.ts` | 고침 | 큰 그림 상한, 여러 원본, 회전, `PageId` 주소 |
| `src/app/app-store.ts`, `app-reduce.ts`, `edit-reduce.ts`, `open-flow.ts`, `open-finish.ts`, `diagnosis-messages.ts`, `shortcuts.ts`, `download.ts`, `download-text.ts`, `wire-app.ts`, `status-text.ts` | 고침 | 여러 원본·선택·알림·새 단축키·새 알림 |
| `src/app/edit-text.ts` | 새로 | 편집 알림·작업 줄 이름표 문구 |
| `src/app/page-edit.ts` | 새로 | 화면이 부르는 쪽 편집 동작 모음 |
| `src/app/source-release.ts` | 새로 | 이력에서 사라진 원본 놓기 |
| `src/app/insert-flow.ts`, `insert-text.ts` | 새로 | 끼워 넣기 흐름과 문구 |
| `src/app/extract.ts`, `split-run.ts` | 새로 | 추출, 나누기 실행 |
| `src/ui/ThumbnailPanel.tsx`, `ThumbnailItem.tsx`, `useThumbKeys.ts`, `DocumentWorkspace.tsx`, `DocumentPane.tsx`, `PageView.tsx`, `usePageGeometries.ts`, `useFindSearch.ts`, `useTextLayer.ts`, `useFileDrop.ts`, `DropOverlay.tsx`, `Editor.tsx`, `edit-actions.ts`, `useEditActions.ts`, `EditDialogs.tsx`, `App.tsx` | 고침 | 선택·작업 줄·끌기·놓기 자리 |
| `src/ui/PageActionBar.tsx`, `EditToast.tsx`, `useThumbDrag.ts`, `DropLine.tsx`, `InsertRow.tsx`, `InsertButton.tsx`, `SplitDialog.tsx`, `SplitProgress.tsx`, `BlankPageView.tsx`, `LargeImageNote.tsx` | 새로 | 작업 줄, 알림 줄, 끌기, 끼워 넣기 줄, 나누기 창 |
| `scripts/verify-edits.mjs`, `scripts/verify/edit-sequence.mjs`, `scripts/verify/edit-child.mjs`, `scripts/verify/leak-check.mjs`, `scripts/perf-stage2.mjs` | 새로 | 편집 열 검증, 지운 내용 검사, 성능 재기 |
| `README.md`, `docs/verification/stage2.md`(새로), `docs/stage2-notes.md` → `docs/stage3-notes.md`(새로) | 문서 | 사용법·검증 기록·다음 단계에 넘길 것 |

---

### Task 1: 사전 검증 (스펙 6.1 ①~⑧)

구현 앞에 하는 짧은 실험이다. 결과에 따라 5장의 "방법"만 정해지고 "규칙"은 바뀌지 않는다. 뒤 과제들은 이 과제가 쓴 보고서의 **결정 표**를 읽고 갈래를 고른다.

**Files:**
- Create: `spike/exp2/lib/rich-pdf.mjs`, `spike/exp2/pre1-page-tree.mjs`, `pre2-copy-pages.mjs`, `pre3-sweep.mjs`, `pre4-inserted-forms.mjs`, `pre5-structure.mjs`, `pre6-pdfjs-encryption.mjs`, `pre7-image-sizes.mjs`, `pre8-save-time.mjs` (모두 `spike/exp2/` 아래)
- Create: `docs/superpowers/spike/2026-12-07-stage2-precheck-results.md`
- 건드리지 않음: `src/`, `spike/exp/`, `spike/lib/`, `spike/fixtures/`, 기존 `docs/superpowers/spike/*.md`. 산출물은 `spike/out/exp2/`(커밋하지 않는다).

**환경(확인한 사실):** `spike/package.json` 은 `@cantoo/pdf-lib` 2.11.1·`pdfjs-dist` 6.5.438 을 따로 설치해 두었다(`spike/node_modules`). 실험은 `spike/` 에서 `node exp2/preN-*.mjs` 로 돌린다. `qpdf`·`mutool` 은 이 PC 에 없다. `pdftoppm`·`pdftotext`·`pdfinfo`·`unzip` 은 있다. macOS 엔진으로 여는 방법은 `spike/exp/exp27-mac-open.swift` 를 읽고 같은 방식을 쓴다(파일은 고치지 않는다). 본 코드의 엔진 함수(`src/engine/open.ts` 의 `openDocument`, `src/engine/load.ts` 의 `loadPdf`)는 가져다 써도 된다(`scripts/verify/rewrite-child.mjs` 가 그렇게 한다).

**시험 문서(`rich-pdf.mjs` — 과제 6이 같은 사양으로 `src/engine/test-support/rich-pdf.ts` 를 만든다):** `buildRich(opts)` 가 `@cantoo/pdf-lib` 저수준 API 로 다음을 만든다.
- 쪽 10장, **2층 쪽 트리**(루트 → 중간 노드 둘: 쪽 0–4, 쪽 5–9). `MediaBox`·`Resources`·`Rotate` 는 쪽이 아니라 중간 노드에만 적는다(상속): 앞 묶음 `[0 0 300 400]`·회전 0, 뒤 묶음 `[0 0 400 300]`·회전 90.
- 쪽 i 의 내용 `BT /F1 18 Tf 20 100 Td (MARK-i-<무작위 16진 8자>) Tj ET`. 짝수 쪽은 Flate, 홀수 쪽은 필터 없는 스트림. 글꼴 F1 은 간접 객체 하나를 모두가 나눠 쓴다. 쪽마다 자기만 쓰는 2×2 RGB 그림 XObject `Im<i>`(쪽마다 다른 바이트)를 그린다.
- 책갈피: A→쪽0, B→쪽3(자식 B1→쪽4, B2→쪽3), C→이름 있는 목적지 `dest7`, D→URI 동작.
- 링크 주석: 쪽0→쪽3(`[쪽 /Fit]`), 쪽1→`dest7`(이름), 쪽2→URI, 쪽5→쪽6(`/A << /S /GoTo /D [...] >>`).
- 이름 있는 목적지: `/Names /Dests` 이름 트리에 `dest3`→쪽3, `dest7`→쪽7. 카탈로그 `/Dests` 사전에 `old5`→쪽5.
- 양식: 글자 칸 `f0`(위젯 쪽0), `f3`(위젯 쪽3), `f38`(위젯 둘: 쪽3·쪽8). 위젯마다 `/AP /N` 모양 스트림(글자 `AP-f0` 등).
- 주석: 쪽2 에 메모(Text) + 그 팝업(Popup), 그 메모에 대한 답글(`/IRT`).
- `/PageLabels`(`/Nums [0 << /S /r >> 2 << /S /D >>]`), 최소 `/StructTreeRoot`(요소 하나가 `/Pg` 로 쪽3 을 가리킴, `/ParentTree`) + `/MarkInfo << /Marked true >>`, 쪽마다 `/StructParents`.
- 옵션: `signed`(값이 있는 `/FT /Sig` 칸 하나), `openAction`(쪽 번호).

**실험과 갈래(각 실험은 잰 것·결과·결정을 보고서의 같은 번호 절에 적는다):**

1. **① 쪽 목록 다시 짜기.** `rich` 문서와 `spike/fixtures/pdf/` 의 fixture, `samples/public/` 표본 가운데 쪽 수가 2 이상인 것 10개(이름 순 앞에서)를 대상으로, 순서를 `[7,0,3,9]`(나머지 삭제)로 다시 짠다. 두 방법을 모두 해 본다 — (A) 저수준: 남길 쪽에 상속 속성(`Resources`·`MediaBox`·`CropBox`·`Rotate`)을 `getInheritableAttribute` 로 읽어 내려 적고, 새 `/Pages` 사전(`/Kids` 한 층·`/Count`)을 만들어 카탈로그에 걸고 쪽의 `/Parent` 를 고친다. (B) 고수준: `removePage`·`insertPage` 만 쓴다. 잰다: 저장 뒤 `pdfinfo` 쪽 수, `pdftotext` 로 쪽 차례(MARK 순서), 쪽 크기·회전이 원본 쪽과 같은지, 책갈피 A·B2 의 대상이 살아 있는 쪽 객체인지, 양식 칸 `f0`·`f38` 이 `getForm().getFields()` 에 남는지, `dest7` 이 풀리는지. **결정 P1**: (A)가 모든 대상에서 맞으면 `flat-rewrite`. (A)가 틀리고 (B)가 맞으면 `highlevel`. 둘 다 틀린 문서가 있으면 그 문서와 원인을 적는다.
2. **② 쪽 복사.** (가) `copyPages(src, [0..n-1])` 한 번과 쪽마다 한 번씩 부른 것의 결과 크기·글꼴 객체 수를 비교한다(`ko-nanumgothic.pdf`·`rich`). (나) `rich` 의 쪽5→쪽6 링크: 복사 뒤 링크의 대상 ref 가 삽입한 쪽6 의 ref 와 같은가, 다르면 `context.lookup` 한 **객체가 같은 것(===)** 인가. (다) 복사 뒤 결과 문서에 "쪽 목록에 없는 `/Type /Page` 객체"가 몇 개 생기는가(링크 대상·위젯 `/P`·`/Parent` 를 따라 끌려온 것). (라) 복사 전후에 원본 `PDFDocument` 를 `save` 한 바이트가 같은가(복사가 원본 파싱본을 바꾸는가). (마) 열기 암호가 걸린 `ko-nanumgothic-open.pdf`(암호 `test1234`)를 암호로 읽어 암호 없는 문서에 복사한 결과의 `pdftotext` 가 글자를 내는가. (바) 100쪽·1,000쪽 합성 문서(`src/engine/test-support/synthetic-pdf.ts` 의 `syntheticBytes` 를 읽고 쓴다)에서 복사 시간과 최대 RSS(`process.resourceUsage().maxRSS`). **결정 P2**: `one-call`(한 번 호출이 한 벌) 예/아니오, `link-remap`: `same-ref`(그대로 맞음) / `identity`(객체 동일성으로 되맞춤) / `drop`(되맞출 수 없음 — 끼워 넣은 쪽 사이 링크를 지운다), `source-mutated` 예/아니오, 시간·메모리 수치.
3. **③ 닿지 않는 객체 버리기.** ①의 결과에 "쪽 목록에 없는 쪽 객체를 빈 껍데기로 만들고, 트레일러의 `Root`·`Info`·`Encrypt` 에서 닿는 객체만 남기고 `context.delete`" 를 적용한다. 잰다: 버리기 전후 객체 수, 결과가 PDF.js(Node 의 `pdfjs-dist/legacy/build/pdf.mjs`)·poppler(`pdftoppm`)·macOS 엔진 셋에서 열리고 남은 쪽의 그림이 버리기 전과 화소까지 같은가, 지운 쪽의 `MARK-i-…` 와 `Im<i>` 바이트가 결과에서 나오지 않는가(`pdftotext` 전체 + 결과의 모든 스트림을 풀어 찾기 + 날바이트 찾기). 원본이 객체 스트림·교차 참조 스트림을 쓴 문서(`ko-nanumgothic.pdf` 를 `useObjectStreams: true` 로 저장한 것)에서도 한다. 함께 잰다: **poppler 로 그린 원본 쪽을 90° 단위로 돌린 그림**과 `/Rotate` 를 더한 결과 쪽의 그림이 화소까지 같은가(fixture 5개 × 90·180·270). 또 함께 잰다: **나눠 쓰는 자원 사전** — `samples/public/` 과 fixture 에서 쪽 둘 이상이 같은 `/Resources` 사전(직접 또는 상속)을 쓰는 문서 수, 그런 문서에서 쪽 하나를 지운 뒤 "남은 쪽의 내용 스트림(자기 자원 없는 양식 XObject 안 포함)에서 `Do`·`Tf`·`gs`·`sh`·`scn`/`SCN` 이 쓰는 이름을 모아, 안 쓰는 이름을 사전의 `/XObject`·`/Font`·`/ExtGState`·`/Shading`·`/Pattern` 에서 빼기"를 적용했을 때 남은 쪽의 그림이 빼기 전과 화소까지 같은 문서 수·다른 문서 수·내용을 읽지 못해 적용하지 못한 문서 수(원인별). `rich` 에서는 쪽3 을 지운 뒤 `Im3` 의 바이트가 결과에 없는지 본다. **결정 P3**: `sweep` 통과/실패(실패면 원인), `resource-prune`: 통과 문서 수/그림이 달라진 문서(이름·원인)/읽지 못한 문서(이름·원인) — 그림이 달라진 문서가 하나라도 있으면 원인(놓친 연산자 등)을 적어 과제 6이 그 경우를 규칙에 넣게 한다, `rotate-check`: `raster-rotate`(같다) / `unrotate-compare`(다르다 — 과제 16은 결과 쪽의 `/Rotate` 를 원본 값으로 되돌린 사본을 그려 화소 비교하고 `/Rotate` 값은 따로 대조한다).
4. **④ 끼워 넣은 문서의 양식 모양.** `rich` 를 끼워 넣는 문서로 삼아 (A) 새로 읽은 사본에서 `getForm().flatten({ updateFieldAppearances: false })` 를 한 뒤 `copyPages`, (B) 그대로 복사한 뒤 위젯 주석에서 `/Parent`·`/FT`·`/T`·`/V` 등 칸 정보를 떼어 모양(`/AP`)만 가진 주석으로 남기기. 잰다: 결과 문서의 `/AcroForm /Fields` 에 끼워 넣은 칸이 없는가, 세 뷰어에서 `AP-f0` 모양이 보이는가(그림 비교), (A)가 예외를 내는 경우(모양 없는 칸, 서명 칸, `samples/public/` 에서 양식이 있는 표본). **결정 P4**: `flatten-source`(A가 모두 됨) / `flatten-then-annot`(A를 먼저, 예외가 나면 그 원본만 B) / `appearance-annot`(B만).
5. **⑤ 구조 정보·쪽 이름표.** `rich` 에서 쪽3 을 지운 뒤 (A) `/StructTreeRoot`·`/MarkInfo` 를 통째로 빼기, (B) `/Pg` 가 지운 쪽인 요소와 `/ParentTree` 의 그 쪽 항목만 빼기. 잰다: 세 뷰어에서 열리는가, (B)에서 지운 쪽 객체가 더는 닿지 않는가, (B)의 구현이 `samples/public/` 의 태그 있는 표본(카탈로그에 `/StructTreeRoot` 가 있는 것 — 개수를 센다)에서 예외 없이 도는가. **결정 P5**: `drop-whole` / `prune-partial`(조건: 표본 전부에서 예외 없음 + 지운 쪽이 닿지 않음. 하나라도 어긋나면 `drop-whole`).
6. **⑥ PDF.js 의 암호 여부.** 브라우저 빌드(`pdfjs-dist/build/pdf.mjs`, 임시 프로필 헤드리스 Chrome — `scripts/verify/chrome-stage.mjs` 의 방식을 읽고 따른다)에서 `(await pdf.getMetadata()).info.EncryptFilterName` 과 `await pdf.getPermissions()` 를 다음에 대해 적는다: 암호 없는 fixture 6개, `ko-nanumgothic-open.pdf`·`ko-nanumgothic-restricted.pdf`, 과제 2의 재현 입력 셋(만드는 법은 과제 2 글의 "재현 입력 만드는 법" — 조정자는 그 대목을 이 과제 글과 함께 넘긴다. 이 실험이 먼저 `spike/exp2/pre6-*.mjs` 안에 같은 규칙으로 만든다), `src/engine/test-support/adversarial-encrypt.ts` 의 `ADVERSARIAL_NAMES` 17개, `samples/public/` 전체(58개). 엔진의 `openDocument(...).encryption === null` 과 맞대어 **어긋나는 문서 수**를 센다(재현 입력 셋은 어긋나야 하고, 그 밖은 0 이어야 한다). **결정 P6**: `pdfjs-metadata`(위 조건 충족) / `engine-plain-stream`(PDF.js 값이 믿을 수 없음 — 엔진이 필터 없는 내용 스트림을 `src/engine/content-tokens.ts` 로 읽어 명령으로 풀리지 않으면 암호로 본다. 이 대안이 재현 입력 셋을 막는지도 함께 잰다) / `no-save`(둘 다 안 됨).
7. **⑦ 가장 큰 그림.** `samples/public/` 과 fixture 의 모든 그림 XObject(`/Subtype /Image`)의 `/Width × /Height` 를 파싱만으로 모아(디코딩하지 않는다) 문서별 최댓값과 전체 분포(최대, 상위 10개, 1,600만·2,500만·5,000만·1억 화소를 넘는 그림 수)를 적는다. **결정 P7**: `MAX_IMAGE_PIXELS` 값 — 표본에서 가장 큰 그림보다 크고, RGBA 4바이트로 풀었을 때 512MB(= 134,217,728 화소) 이하인 값 가운데 고른다. 표본 최댓값이 그보다 크면 134,217,728 로 정하고 걸리는 표본을 적는다.
8. **⑧ 새로 읽어 저장하는 시간.** `samples/public/kostat-lib-000000001921.pdf`(22,889,810바이트)와 3,000쪽 합성 문서에서 `loadPdf` → (쪽 하나 삭제 + ③의 버리기) → `save` 의 단계별 시간과 최대 RSS 를 3번씩 잰다. 100쪽 합성 문서도 잰다(스펙 6.3 의 2초 기준). 같은 문서를 쪽마다 나눌 때 파일 하나에 걸리는 시간도 잰다(나누기 진행률의 현실성). **결정 P8**: 수치와, "2초를 넘으면 진행 문구 + 취소"로 충분한지에 대한 판단. 100쪽 문서가 2초를 넘으면 그 사실과 가장 오래 걸린 단계를 적는다(과제 6이 고칠 대상).

**보고서 형식:** 맨 위에 결정 표(`P1`~`P8`: 값 · 근거 한 줄 · 영향받는 과제), 이어서 `## 1`~`## 8`(잰 것·명령·수치·판단), 마지막에 "확인하지 못한 것". 추측으로 채우지 않는다 — 돌리지 못한 실험은 "하지 못함"과 이유를 적고, 그 결정은 보수적인 갈래(P1 `highlevel` 아님 → 과제 6이 두 방법을 시험으로 가른다 / P2 `drop` / P4 `appearance-annot` / P5 `drop-whole` / P6 `no-save` / P3 `unrotate-compare`)로 둔다.

**로딩 상태:** 해당 없음(화면 없음).

- [ ] Step 1: `spike/exp2/lib/rich-pdf.mjs` 를 만들고, 만든 문서가 `pdfinfo`·`pdftotext` 로 10쪽·MARK 10개를 내는지 확인한다.
- [ ] Step 2: 실험 ①~⑧을 **하나씩** 차례로 돌린다(동시에 돌리지 않는다. 표본은 문서 하나씩). 각 실험의 출력은 `spike/out/exp2/preN/` 에 둔다.
- [ ] Step 3: 보고서를 쓴다. 결정 표의 모든 칸이 값 또는 "하지 못함"으로 채워졌는지 확인한다.
- [ ] Step 4: 커밋한다(실험 스크립트 + 보고서. `spike/out/` 은 넣지 않는다). 커밋만 꺼낸 사본에서 `npm test`·`npm run typecheck`·`npm run build` 를 확인한다.

---

### Task 2: 암호 판정 맞대기 (R3-1)

저장이 처음 열리는 과제 6보다 앞에 끝낸다. 먼저 읽는다: `docs/stage2-notes.md` 1절 10번, `docs/superpowers/spike/2026-12-07-stage2-precheck-results.md` 의 결정 P6·6절, `src/viewer/load-document.ts`, `src/app/open-finish.ts`, `src/app/diagnosis-messages.ts`, `src/engine/test-support/adversarial-encrypt.ts`, `src/engine/encrypt-safety.test.ts`.

**Files:**
- Create: `src/engine/test-support/xref-stream-encrypt.ts`, `src/viewer/encryption-probe.ts`, `src/viewer/encryption-probe.test.ts`, `src/app/encryption-cross-check.ts`, `src/app/encryption-cross-check.test.ts`
- Modify: `src/viewer/load-document.ts`, `src/app/open-finish.ts`, `src/app/diagnosis-messages.ts`, `src/app/download-text.ts`(보기 전용 이유 문구가 거기 있으면), `src/engine/encrypt-safety.test.ts`
- Test: 위 `*.test.ts`, `src/app/open-finish` 의 기존 테스트 파일(있으면 거기에 더한다)

**Interfaces:**
- Consumes: `LoadOutcome`·`loadForDisplay(bytes, askPassword, signal?)`(`src/viewer/load-document.ts`), `openInEngine`·`finishOpen`(`src/app/open-finish.ts`), `ViewOnlyReason`(`src/app/diagnosis-messages.ts`, 지금 `EngineErrorCode | "page-count-mismatch"`), `OpenResult.encryption`(`src/engine/protocol.ts`), `bytesToText`·`textToBytes`·`OPEN_PASSWORD`(`adversarial-encrypt.ts`), `openDocument`(`src/engine/open.ts`), `mentionsEncryptKey`(`src/engine/encrypt-key-scan.ts`), `findEncryptDict`(`src/engine/encrypt-dict.ts`).
- Produces (새로 만든다):
  - `xrefStreamEncryptDoc(name: "XS0" | "U-XSA" | "U-XSV" | "Upw-XSA"): Promise<Uint8Array>` 와 `XS_NAMES`(`xref-stream-encrypt.ts`)
  - `pdfjsSeesEncryption(pdf: PDFDocumentProxy): Promise<boolean>`(`encryption-probe.ts`)
  - `encryptionAgrees(pdfjsEncrypted: boolean, engineEncryption: EncryptionInfo | null): boolean`(`encryption-cross-check.ts`)
  - `LoadOutcome` 의 성공 갈래에 `encrypted: boolean` 필드
  - `ViewOnlyReason` 에 `"encryption-mismatch"`

**재현 입력 만드는 법(이 계획을 쓰며 실제로 만들어 확인했다 — 현재 코드에서 세 변형 모두 `mentionsEncryptKey` 가 거짓, `findEncryptDict` 가 null, `openDocument` 가 암호 없는 문서로 열고 `buildDocument(forceRewrite)` 까지 성공한다):**
1. `PDFDocument.create({ updateMetadata: false })` 로 쪽 2장(`[300, 200]`)을 만든다. 쪽마다 `/Resources << /Font << /F1 (간접 객체: /Type /Font /Subtype /Type1 /BaseFont /Helvetica) >> >>` 와 **필터 없는** 내용 스트림 `BT /F1 18 Tf 20 100 Td (Secret plain text page N) Tj ET`(`doc.context.stream(...)`)를 단다.
2. `doc.encrypt({ userPassword, ownerPassword: "owner-5678" })`. `userPassword` 는 `U-` 변형과 `XS0` 은 `""`, `Upw-XSA` 는 `OPEN_PASSWORD`.
3. `doc.save({ useObjectStreams: true, addDefaultPage: false })` — 교차 참조 **스트림** 문서가 된다. 이것이 `XS0`(기준: 암호 문서로 바르게 판정돼야 한다).
4. 바이트를 한 바이트 = 한 글자로 바꾼 뒤(`bytesToText`), **마지막 `startxref` 가 가리키는 위치 뒤쪽(교차 참조 스트림 객체의 사전)에서만** `/Encrypt N 0 R` 을 바꿔 쓴다. `XSA`: `/X [ >> stream\n ] /Encrypt N 0 R /Y [endstream]`. `XSV`: `/X >> stream\n/Encrypt N 0 R /Y endstream`. 그 객체가 파일의 마지막 객체라 `startxref` 값은 그대로다. `textToBytes` 로 되돌린다.

**동작 규칙:**
1. (스펙 5.3) 문서를 열 때 화면의 PDF.js 가 본 암호 여부와 엔진의 판정이 어긋나면 바탕 문서는 보기 전용이다. 방향은 가리지 않는다(PDF.js 는 암호·엔진은 아님, 그 반대 모두).
2. 결정 P6 이 `pdfjs-metadata` 이면: `pdfjsSeesEncryption` = `info.EncryptFilterName` 이 null·undefined 가 아니거나 `getPermissions()` 가 null 이 아님. 두 호출 가운데 하나라도 실패(거절)하면 **참으로 본다**(판정하지 못하면 막는 쪽). `loadForDisplay` 가 문서를 연 직후 한 번 구해 `encrypted` 로 싣는다. 열다가 취소(`signal`)되면 기존 취소 규칙을 따른다.
3. 결정 P6 이 `engine-plain-stream` 이면: `pdfjsSeesEncryption` 은 만들지 않고, 엔진의 `openDocument` 가 암호 없음으로 판정한 문서의 앞쪽 쪽(`CONTENT_PROBE_PAGES`)에서 **필터 없는** 내용 스트림을 `src/engine/content-tokens.ts` 로 읽어 명령으로 풀리지 않으면 `EngineError("encryption-unverified")` 를 던진다(기존 오류 종류 — 화면은 이미 보기 전용으로 다룬다). 이때도 `encryptionAgrees` 와 `"encryption-mismatch"` 는 만들지 않는다.
4. 결정 P6 이 `no-save` 이면: 멈추고 조정자에게 보고한다(스펙 5.3: "그것도 안 되면 저장을 열지 않는다" — 과제 6 이후 전체가 걸린다).
5. `openInEngine` 은 엔진 열기가 성공한 뒤 쪽 수 맞대기(기존) 다음에 `encryptionAgrees(encrypted, result.encryption)` 를 본다. 거짓이면 보기 전용 이유 `"encryption-mismatch"`. 쪽 수와 암호가 둘 다 어긋나면 `"encryption-mismatch"` 가 이긴다.
6. 보기 전용 문구(`noticesFor`): "화면과 편집 엔진이 이 문서의 암호 여부를 다르게 읽었습니다. 안전을 위해 보기만 할 수 있습니다. 내려받으면 원본 그대로 받습니다." 종류·모양은 기존 보기 전용 안내와 같게.
7. 1단계의 두 겹(`mentionsEncryptKey` 글자 검사, `assertContentDecodes` 풀어 보기)은 고치지 않는다.
8. 끼워 넣기 쪽 적용(거절)은 과제 12가 `encryptionAgrees` 를 써서 한다.

**시험 사례:**
- `xrefStreamEncryptDoc("XS0")` → `mentionsEncryptKey` 참, `openDocument(bytes)` 의 `encryption` 이 null 아님.
- `"U-XSA"`·`"U-XSV"` → `mentionsEncryptKey` 거짓 **그리고** `(await openDocument(bytes)).encryption === null`(재현 입력이 여전히 안전망 두 겹을 지나감을 못 박는다. 이 단언이 깨지면 재현 입력이 무뎌진 것이므로 만드는 법을 고친다). `"Upw-XSA"` 는 `openDocument(bytes, OPEN_PASSWORD)` 로 같은 단언.
- `pdfjsSeesEncryption`(Node 에서 `pdfjs-dist/legacy/build/pdf.mjs` 의 `getDocument({ data, password })` 로 연 문서): `XS0`·`U-XSA`·`U-XSV` → 참, `Upw-XSA`(암호 `test1234`) → 참, `spike/fixtures/pdf/ko-nanumgothic.pdf`·`en-times.pdf` → 거짓, `ko-nanumgothic-open.pdf`(암호)·`ko-nanumgothic-restricted.pdf` → 참.
- `getMetadata` 가 거절하는 가짜 문서 객체 → 참. `getPermissions` 만 거절 → 참.
- `encryptionAgrees(true, null)` → 거짓, `(false, null)` → 참, `(true, {…})` → 참, `(false, {…})` → 거짓.
- 맞대기 통합(가짜 엔진·가짜 뷰어로 `openInEngine`): 재현 입력 셋 각각 → 보기 전용 이유가 `"encryption-mismatch"`. 암호 없는 fixture → 편집 가능(null). `ko-nanumgothic-restricted.pdf` → 편집 가능.
- `ADVERSARIAL_NAMES` 17개 각각: 실제 `openDocument` 결과와 실제 `pdfjsSeesEncryption` 을 맞대어, "엔진이 오류로 거절" 또는 "둘이 같음" 또는 "어긋나서 보기 전용" 가운데 하나다 — **"엔진은 암호 없음, PDF.js 는 암호, 그런데 편집 가능"이 0건**.
- `noticesFor` 에 `"encryption-mismatch"` → 위 문구가 든 안내 하나.

**브라우저에서 확인할 것** (개발 서버 5183, Playwright 격리 컨텍스트. 재현 입력은 시험 도우미로 임시 폴더에 써서 연다 — 저장소에 커밋하지 않는다):
- `U-XSA`·`U-XSV` 를 열면 보기 전용 안내가 뜨고 내려받기가 원본 바이트와 같다. `Upw-XSA` 는 암호 창에 `test1234` 를 넣은 뒤 같은 결과.
- `ko-nanumgothic.pdf`·`ko-nanumgothic-restricted.pdf` 는 전과 같이 열린다(보기 전용 아님).

**로딩 상태:** 새 표시 없음. 암호 여부 확인은 기존 "문서 여는 중" 경계 안에서 끝난다(같은 작업이므로 표시를 더하지 않는다).

- [ ] Step 1: `xref-stream-encrypt.ts` 와 그 단언(재현 입력이 두 겹을 지나감)을 쓴다 → `npm test` 로 통과 확인(이것은 현재 동작의 기록이라 처음부터 GREEN 이다).
- [ ] Step 2: 맞대기 시험(위 사례)을 쓴다 → RED 확인.
- [ ] Step 3: `encryption-probe.ts`·`encryption-cross-check.ts`·`load-document.ts`·`open-finish.ts`·`diagnosis-messages.ts` 를 구현한다 → GREEN. `npm run typecheck`·`npm run build`.
- [ ] Step 4: 브라우저 확인 목록을 실행하고 결과를 보고에 적는다.
- [ ] Step 5: 커밋 → 커밋만 꺼낸 사본에서 `npm test`·typecheck·build.

---

### Task 3: 쪽 상태 확장과 순수 연산 (`src/core`)

먼저 읽는다: `src/core/doc-state.ts`, `src/core/doc-state.test.ts`, `src/core/history.ts`, `src/core/coords.ts`(`Rotation`·`normalizeRotation`).

**Files:**
- Modify: `src/core/doc-state.ts`
- Create: `src/core/page-ops.ts`, `src/core/edit-record.ts`, `src/core/source-usage.ts`
- Test: `src/core/doc-state.test.ts`, `src/core/page-ops.test.ts`, `src/core/edit-record.test.ts`, `src/core/source-usage.test.ts`
- 함께 고침(타입이 바뀌어 깨지는 곳만): `PageState` 를 만드는 테스트 도우미·엔진·화면 코드. 동작은 바꾸지 않는다.

**Interfaces:**
- Consumes: `SourceId`·`PageId`·`SourceInfo`·`createDocState`·`isPristine`(`doc-state.ts`), `History`(`history.ts`), `Rotation`·`normalizeRotation`(`coords.ts`).
- Produces (새로 만들거나 바꾼다):
```ts
// doc-state.ts
export interface SourcePage { readonly kind: "source"; readonly id: PageId; readonly source: SourceId; readonly sourceIndex: number; readonly rotation: Rotation }
export interface BlankPage  { readonly kind: "blank";  readonly id: PageId; readonly width: number; readonly height: number; readonly rotation: Rotation }
export type PageState = SourcePage | BlankPage;
export interface DocState {
  readonly base: SourceId;
  readonly sources: Readonly<Record<SourceId, SourceInfo>>;
  readonly pages: Readonly<Record<PageId, PageState>>;
  readonly order: readonly PageId[];
}
export function createDocState(source: SourceInfo): DocState;   // base = source.id, 모든 쪽 kind "source"·rotation 0
export function isPristine(state: DocState): boolean;
/** 결과의 쪽 차례가 바탕 문서와 같은가(회전은 보지 않는다): 원본 하나, 빈 쪽 없음, 순서 그대로 */
export function sameSequenceAsBase(state: DocState): boolean;

// edit-record.ts
export type EditRecord =
  | { readonly kind: "move";   readonly pages: readonly PageId[]; readonly from: number; readonly to: number }
  | { readonly kind: "delete"; readonly pages: readonly PageId[]; readonly from: number }
  | { readonly kind: "rotate"; readonly pages: readonly PageId[]; readonly from: number; readonly by: 90 | -90 }
  | { readonly kind: "insert"; readonly pages: readonly PageId[]; readonly at: number; readonly source: SourceId }
  | { readonly kind: "blank";  readonly pages: readonly PageId[]; readonly at: number };
export function attachEditRecord(state: DocState, record: EditRecord): DocState; // 같은 state 를 돌려준다
export function editRecordOf(state: DocState): EditRecord | undefined;

// page-ops.ts
export function movePages(state: DocState, ids: readonly PageId[], before: PageId | null): DocState;
export function deletePages(state: DocState, ids: readonly PageId[]): DocState;
export function rotatePages(state: DocState, ids: readonly PageId[], by: 90 | -90): DocState;
export function insertSource(state: DocState, source: SourceInfo, at: number): DocState;
export function insertBlank(state: DocState, afterId: PageId, size: { width: number; height: number }, id: PageId): DocState;
/** 추출·나누기용: ids 에 든 쪽만 지금 순서대로 남긴 상태. 편집 기록표를 붙이지 않는다 */
export function subsetState(state: DocState, ids: readonly PageId[]): DocState;

// source-usage.ts
export function sourcesInHistory(history: History<DocState>): ReadonlySet<SourceId>;
```
`from`·`to`·`at` 은 0부터 세는 자리다. `from` = 건드린 쪽 가운데 첫 쪽의 **편집 전** 자리, `to` = 옮긴 묶음 첫 쪽의 **편집 후** 자리, `at` = 새로 들어온 첫 쪽의 편집 후 자리. `pages` 는 편집 **전 문서 순서**대로(끼워 넣기·빈 쪽은 새 쪽들).

**동작 규칙:**
1. (스펙 3) 모든 연산은 입력을 바꾸지 않는다. 아무것도 바뀌지 않으면 **같은 객체**(`===`)를 돌려준다. 새 상태를 돌려줄 때는 `attachEditRecord` 로 기록표를 붙인다(`subsetState` 제외).
2. `ids` 는 먼저 정리한다: 상태에 없는 것·중복을 버리고 문서 순서로 놓는다. 정리한 결과가 비면 같은 객체.
3. `movePages`: ids 를 서로의 차례를 지킨 채 빼서 `before` 앞에 넣는다(`before === null` 은 맨 끝). `before` 가 ids 에 들어 있으면 그 뒤로 ids 에 없는 첫 쪽을 `before` 로 삼는다(없으면 맨 끝). `before` 가 상태에 없는 쪽이면 같은 객체. 결과 순서가 지금과 같으면 같은 객체. `sources`·`pages` 는 그대로(같은 참조).
4. `deletePages`: 정리한 ids 가 **모든 쪽**이면 같은 객체(마지막 한 장은 지울 수 없다 — 스펙 2.1·9장 10). 지운 쪽은 `order` 와 `pages` 둘 다에서 뺀다. 그 뒤 어떤 쪽도 가리키지 않게 된 원본은 `sources` 에서 뺀다 — **`base` 는 쪽이 하나도 남지 않아도 남긴다.**
5. `rotatePages`: 각 쪽의 `rotation` = `normalizeRotation(rotation + by)`. 빈 쪽도 돈다.
6. `insertSource(state, source, at)`: `source.id` 가 이미 `sources` 에 있으면 `RangeError`(호출 쪽 실수). `source.pageCount` 가 1 미만이거나 정수가 아니면 `RangeError`. `at` 은 `[0, order.length]` 로 자른다(정수가 아니면 내림). 새 쪽 번호는 `` `${source.id}:${index}` ``, `kind: "source"`, `rotation: 0`. `sources` 에 `source` 의 사본을 더한다.
7. `insertBlank`: `afterId` 가 없으면 같은 객체. `id` 가 이미 `pages` 에 있으면 `RangeError`. `width`·`height` 가 유한한 양수가 아니면 `RangeError`. 새 쪽은 `afterId` 바로 뒤, `rotation: 0`.
8. `subsetState`: `base`·`sources` 규칙은 4번과 같다(가리키는 쪽이 없는 원본은 빼되 `base` 는 남김). ids 가 모든 쪽이고 순서가 같으면 같은 객체. 정리한 ids 가 비면 `RangeError`.
9. `isPristine`(스펙 3): 원본이 하나(= `base`)이고, 순서가 원본 그대로이며, 모든 쪽이 `kind: "source"`·`rotation: 0` 이고, 모르는 필드가 없다. 지금의 엄격한 구조 판정(`PAGE_STATE_KEYS` 의 `satisfies` 지킴이 포함)을 두 가지 쪽 모양에 맞게 유지한다. `base` 가 `sources` 에 없으면 거짓.
10. `sourcesInHistory`: `past`·`present`·`future`·`base`·`saved` 의 모든 상태의 `sources` 키를 모은다(스펙 3: 끼워 넣은 원본의 바이트는 그 원본을 가리키는 상태가 이력에 하나도 남지 않을 때 놓는다 — 놓는 일은 과제 8).
11. 쪽 고유 번호는 다시 쓰지 않는다: 원본 쪽은 번호가 원본·쪽 번호로 정해지고, 빈 쪽은 호출 쪽이 겹치지 않는 번호를 넘긴다(7번이 겹침을 막는다).

**시험 사례** (아래 `S5` = `createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 5 })`, 쪽 번호 `a:0`…`a:4`):
- `createDocState` → `base === "a"`, 모든 쪽 `kind "source"`·`rotation 0`, `isPristine` 참, `sameSequenceAsBase` 참.
- `movePages(S5, ["a:0"], "a:3")` → 순서 `a:1,a:2,a:0,a:3,a:4`, 기록표 `{ kind: "move", pages: ["a:0"], from: 0, to: 2 }`, `S5` 는 그대로.
- `movePages(S5, ["a:3","a:1"], null)` → `a:0,a:2,a:4,a:1,a:3`(문서 순서 유지), `from: 1, to: 3`.
- `movePages(S5, ["a:1","a:2"], "a:2")` → `before` 가 ids 안 → `a:3` 앞 → 순서 그대로 → `=== S5`.
- `movePages(S5, ["a:0"], "a:1")`·`movePages(S5, ["a:4"], null)`·`movePages(S5, [], "a:1")`·`movePages(S5, ["zz"], "a:1")`·`movePages(S5, ["a:0"], "zz")` → 모두 `=== S5`.
- `deletePages(S5, ["a:1","a:1","zz","a:3"])` → 순서 `a:0,a:2,a:4`, `pages` 에 `a:1`·`a:3` 없음, 기록표 `{ kind: "delete", pages: ["a:1","a:3"], from: 1 }`.
- `deletePages(S5, 모든 쪽)` → `=== S5`. 쪽이 하나인 상태에서 그 쪽 삭제 → 같은 객체.
- `rotatePages(S5, ["a:2"], 90)` → `a:2.rotation === 90`, `isPristine` 거짓, `sameSequenceAsBase` 참. 이어서 `-90` → `isPristine` 참(구조 판정, 객체는 다름). `270` 에서 `+90` → `0`. `0` 에서 `-90` → `270`.
- `insertSource(S5, { id: "b", name: "b.pdf", byteLength: 7, pageCount: 2 }, 2)` → 순서 `a:0,a:1,b:0,b:1,a:2,a:3,a:4`, `sources` 키 `a`·`b`, 기록표 `{ kind: "insert", pages: ["b:0","b:1"], at: 2, source: "b" }`. `at: 99` → 맨 끝. `at: -3` → 맨 앞. 같은 `id: "a"` → `RangeError`. `pageCount: 0` → `RangeError`.
- 끼워 넣은 뒤 `deletePages(…, ["b:0","b:1"])` → `sources` 키가 `a` 하나, `isPristine` 참.
- 끼워 넣은 뒤 바탕 쪽 5장을 모두 삭제 → 순서 `b:0,b:1`, `sources` 키 `a`·`b`(바탕은 남는다), `isPristine` 거짓, `sameSequenceAsBase` 거짓.
- `insertBlank(S5, "a:1", { width: 300, height: 400 }, "blank-1")` → 순서 `a:0,a:1,blank-1,a:2,…`, 그 쪽 `{ kind: "blank", width: 300, height: 400, rotation: 0 }`, `isPristine` 거짓, 기록표 `{ kind: "blank", pages: ["blank-1"], at: 2 }`. 같은 번호로 한 번 더 → `RangeError`. `width: 0`·`NaN`·`Infinity` → `RangeError`. 없는 `afterId` → 같은 객체.
- 빈 쪽을 넣었다가 그 쪽을 삭제 → `isPristine` 참.
- `subsetState(S5, ["a:3","a:1"])` → 순서 `a:1,a:3`, `editRecordOf` 가 undefined. `subsetState(S5, 모든 쪽)` → `=== S5`. `subsetState(S5, [])` → `RangeError`.
- `isPristine`: 쪽에 모르는 필드가 하나 있으면 거짓(기존 사례 유지). `base` 가 `sources` 에 없으면 거짓.
- `sourcesInHistory`: `S5` 에서 끼워 넣기(b) 커밋 → 실행 취소 → `{a, b}`(future 가 가리킨다). 거기서 다른 편집을 커밋(future 가 버려짐) → `{a}`.
- `editRecordOf(S5)` → undefined. `attachEditRecord(s, r)` 뒤 `editRecordOf(s) === r`.

**로딩 상태:** 해당 없음(순수 로직).

- [ ] Step 1: 위 사례를 테스트로 쓴다 → `npm test` 로 RED 확인.
- [ ] Step 2: `doc-state.ts`·`page-ops.ts`·`edit-record.ts`·`source-usage.ts` 구현. 한 파일·한 함수가 50줄을 넘으면 나눈다.
- [ ] Step 3: `PageState` 모양이 바뀌어 깨진 곳(엔진·화면·테스트 도우미)을 `npm run typecheck` 로 찾아 **동작을 바꾸지 않고** 맞춘다. 고친 곳 목록을 보고에 적는다.
- [ ] Step 4: `npm test`·typecheck·build GREEN.
- [ ] Step 5: 커밋 → 커밋만 꺼낸 사본에서 확인.

---

### Task 4: 선택 모델, 편집 뒤의 화면 대상, 문구 (`src/core`, `src/app/edit-text.ts`)

먼저 읽는다: 과제 3이 만든 `src/core/page-ops.ts`·`edit-record.ts`, `src/core/page-layout.ts`(`scrollKeepingPage`·`scrollTopForPage`·`lastPageStartingAtOrBefore`), `src/core/page-nav.ts`.

**Files:**
- Create: `src/core/selection.ts`, `src/core/after-edit.ts`, `src/app/edit-text.ts`
- Modify: `src/core/page-layout.ts`
- Test: `src/core/selection.test.ts`, `src/core/after-edit.test.ts`, `src/core/page-layout.test.ts`, `src/app/edit-text.test.ts`

**Interfaces:**
- Consumes: `DocState`·`PageId`(`doc-state.ts`), `EditRecord`·`editRecordOf`(`edit-record.ts`), `Layout`·`PANE_PADDING_PX`(`page-layout.ts`).
- Produces (새로 만든다):
```ts
// selection.ts
export interface Selection { readonly ids: ReadonlySet<PageId>; readonly anchor: PageId | null }
export const EMPTY_SELECTION: Selection;
export function selectOnly(id: PageId): Selection;
export function toggleSelection(sel: Selection, id: PageId): Selection;
export function selectRange(sel: Selection, order: readonly PageId[], to: PageId, fallbackAnchor: PageId): Selection;
export function selectAll(order: readonly PageId[]): Selection;
export function pruneSelection(sel: Selection, order: readonly PageId[]): Selection;
/** 선택을 문서 순서로 */
export function orderedSelection(sel: Selection, order: readonly PageId[]): PageId[];
/** 작업 대상: 선택이 있으면 선택(문서 순서), 없으면 지금 보는 쪽 하나 */
export function actionTargets(sel: Selection, order: readonly PageId[], currentPos: number): PageId[];

// after-edit.ts
export type EditDirection = "do" | "undo" | "redo";
export interface AfterEdit {
  /** 새 선택(문서 순서) */
  readonly selection: readonly PageId[];
  /** 보던 자리를 지킬 쪽. null 이면 goTo 로 간다 */
  readonly keep: PageId | null;
  /** 갈 자리(0부터). keep 이 null 일 때만 쓴다 */
  readonly goTo: number;
}
export function afterEdit(input: { before: DocState; after: DocState; direction: EditDirection; currentId: PageId | undefined }): AfterEdit;

// page-layout.ts
export function scrollKeepingAnchor(input: { before: Layout; after: Layout; scrollTop: number; fromIndex: number; toIndex: number }): number;

// edit-text.ts
export function editToastText(record: EditRecord, sourceName?: string): string;
export function moveAnnouncement(record: EditRecord & { kind: "move" }): string;
export type PageActionKind = "rotate-left" | "rotate-right" | "delete" | "extract";
export function actionLabel(kind: PageActionKind, input: { selected: number; currentPage: number }): string;
export function insertPointLabel(afterPage: number): string;  // "7쪽 뒤에 넣기"
export function blankPointLabel(afterPage: number): string;   // "7쪽 뒤에 빈 쪽 추가"
export const VIEW_ONLY_EDIT_REASON: string;
export const DELETE_ALL_REASON: string;
export const INSERTING_EDIT_REASON: string;
```
`selected` 는 선택한 쪽 수(0 이면 선택 없음), `currentPage`·`afterPage` 는 1부터 세는 쪽 번호.

**동작 규칙:**
1. (스펙 4.1 선택) 클릭 = `selectOnly`(anchor = 그 쪽). Ctrl/⌘+클릭·Space = `toggleSelection`: 있으면 빼고 없으면 더한다. anchor 는 방금 건드린 쪽(뺐어도 그 쪽).
2. Shift+클릭·Shift+↑↓ = `selectRange`: anchor(없거나 `order` 에 없으면 `fallbackAnchor`)부터 `to` 까지 사이의 모든 쪽을 선택한다 — **범위 밖의 기존 선택은 푼다**. anchor 는 바뀌지 않는다(범위를 늘렸다 줄였다 할 수 있다).
3. `selectAll` 의 anchor 는 첫 쪽. `pruneSelection` 은 `order` 에 없는 쪽을 빼고, anchor 가 사라졌으면 null. 바뀐 것이 없으면 같은 객체.
4. (스펙 3·4.2) `afterEdit` 는 `direction` 에 따라 기록표를 고른다: `"do"`·`"redo"` 는 `editRecordOf(after)`, `"undo"` 는 `editRecordOf(before)`(되돌린 그 편집).
   - 새 선택 = 기록표의 `pages` 가운데 `after` 에 있는 것(문서 순서). 기록표가 없으면 빈 선택.
   - `"do"` 에서: `insert`·`blank` → `keep: null`, `goTo` = 새로 들어온 첫 쪽의 자리. `delete` → 지금 쪽(`currentId`)이 남아 있으면 `keep: currentId`, 지워졌으면 `keep: null`·`goTo` = 지운 자리의 다음 쪽(= `before` 에서 `currentId` 뒤로 `after` 에 남아 있는 첫 쪽의 `after` 자리, 없으면 앞으로 남아 있는 마지막 쪽). `move`·`rotate` → `keep: currentId`(남아 있다).
   - `"undo"`·`"redo"` 에서: 새 선택이 비어 있지 않으면 `keep: null`·`goTo` = 새 선택 첫 쪽의 자리("그 편집이 건드린 쪽으로 간다"). 비어 있으면(끼워 넣기를 되돌림, 삭제를 다시 실행) 위 `delete` 규칙과 같이 지금 쪽을 지키거나 다음 쪽으로 간다.
   - `currentId` 가 undefined 이거나 어디에도 없으면 `keep: null`·`goTo: 0`. `goTo` 는 늘 `[0, after.order.length - 1]` 안이다.
5. (스펙 4.2 스크롤) `scrollKeepingAnchor`: 편집 전 배치에서 `fromIndex` 쪽 상자의 위 끝과 `scrollTop` 의 차(px)를 그대로 지켜, 편집 후 배치의 `toIndex` 쪽 상자에 같은 차를 준 scrollTop 을 돌려준다(0 아래로는 가지 않는다). 쪽 높이가 달라졌으면(회전) 쪽 안의 **비율**을 지킨다 — `scrollKeepingPage` 와 같은 식. 상자가 없으면 `scrollTop` 그대로.
6. (스펙 4.2 알림 문구) `editToastText` — 쪽 번호는 1부터, 편집 **전** 번호:
   - 삭제 한 장: `"4쪽을 삭제했습니다"`. 여러 장: `"쪽 3개를 삭제했습니다"`.
   - 회전 한 장: `"4쪽을 오른쪽으로 돌렸습니다"`/`"…왼쪽으로…"`(`by: 90` 이 오른쪽). 여러 장: `"쪽 3개를 오른쪽으로 돌렸습니다"`.
   - 이동 한 장: `"3쪽을 5번째 자리로 옮겼습니다"`(스펙 4.1 의 문구). 여러 장: `"쪽 3개를 5번째 자리부터 옮겼습니다"`. `moveAnnouncement` 는 같은 문구다.
   - 끼워 넣기: `"보고서.pdf 의 쪽 12개를 8번째 자리에 넣었습니다"`(`sourceName` 없으면 `"쪽 12개를 …"`). 빈 쪽: `"빈 쪽을 8번째 자리에 넣었습니다"`.
7. (스펙 4.1 작업 줄 이름표) `actionLabel`: 선택 없음 → `"3쪽 삭제"`·`"3쪽 왼쪽으로 회전"`·`"3쪽 오른쪽으로 회전"`·`"3쪽 추출"`. 선택 있음 → `"선택한 4쪽 삭제"`·`"선택한 4쪽 왼쪽으로 회전"`·`"선택한 4쪽 오른쪽으로 회전"`·`"선택한 4쪽 추출"`(한 장만 선택해도 `"선택한 1쪽 삭제"` — "3쪽 삭제"가 쪽 번호인지 개수인지 헷갈리지 않게 선택일 때는 늘 "선택한"을 붙인다).
8. 막는 이유: `VIEW_ONLY_EDIT_REASON = "보기 전용 문서라 쪽을 편집할 수 없습니다"`, `DELETE_ALL_REASON = "모든 쪽을 지울 수는 없습니다. 한 쪽은 남아야 합니다"`, `INSERTING_EDIT_REASON = "PDF 를 끼워 넣는 동안에는 쪽을 편집할 수 없습니다"`.

**시험 사례** (`O = ["p0","p1","p2","p3","p4"]`):
- `selectOnly("p2")` → ids `{p2}`, anchor `p2`.
- `toggleSelection(selectOnly("p2"), "p4")` → `{p2,p4}`, anchor `p4`. 다시 `"p4"` → `{p2}`, anchor `p4`.
- `selectRange(selectOnly("p1"), O, "p3", "p0")` → `{p1,p2,p3}`, anchor `p1`. 이어서 `to: "p0"` → `{p0,p1}`, anchor `p1`.
- `selectRange(EMPTY_SELECTION, O, "p2", "p4")` → `{p2,p3,p4}`, anchor `p4`.
- `selectRange` 에 Ctrl 로 따로 골라 둔 `{p0,p4}`(anchor `p4`)에서 `to: "p3"` → `{p3,p4}`(범위 밖 `p0` 은 풀린다).
- `pruneSelection({ids:{p1,zz}, anchor:"zz"}, O)` → `{p1}`, anchor null. 바뀐 것 없으면 같은 객체.
- `orderedSelection({p3,p1}, O)` → `["p1","p3"]`. `actionTargets(EMPTY_SELECTION, O, 2)` → `["p2"]`. `actionTargets({p4,p0}, O, 2)` → `["p0","p4"]`.
- `afterEdit` "do" 삭제: `S5` 에서 `a:1`·`a:3` 삭제, `currentId: "a:2"` → `{ selection: [], keep: "a:2" }`. `currentId: "a:3"` → `keep: null, goTo: 2`(남은 `a:0,a:2,a:4` 에서 `a:4` 의 자리). 마지막 쪽 `a:4` 를 지우고 `currentId: "a:4"` → `goTo: 3`(앞 쪽).
- "do" 끼워 넣기(at 2, 쪽 2개) → `selection: ["b:0","b:1"], keep: null, goTo: 2`. "do" 빈 쪽 → 선택 그 쪽, `goTo` 그 자리.
- "do" 이동 `a:0` → 3 앞, `currentId: "a:1"` → `selection: ["a:0"], keep: "a:1"`. "do" 회전 → `selection` 돌린 쪽, `keep: currentId`.
- "undo" 삭제(`before` = 지운 뒤 상태, `after` = `S5`) → `selection: ["a:1","a:3"], keep: null, goTo: 1`.
- "undo" 끼워 넣기(`after` 에 `b:*` 없음), `currentId: "b:1"` → `selection: []`, `keep: null`, `goTo` = `b:1` 뒤에 남는 첫 쪽의 자리. `currentId: "a:0"` → `keep: "a:0"`.
- "redo" 삭제 → 빈 선택 + 삭제 규칙. "redo" 회전 → 돌린 쪽 선택, `goTo` 첫 돌린 쪽.
- 기록표 없는 상태 쌍 → `selection: []`, `keep: currentId`(남아 있으면).
- `scrollKeepingAnchor`: 높이 100·간격 16 인 쪽 5장 배치에서 `scrollTop` 이 쪽2 위 끝 + 30 일 때, 쪽2 가 자리 0 으로 간 뒤 배치 → 새 쪽0 위 끝 + 30. 쪽 높이가 100 → 200 으로 바뀌면 + 60. `fromIndex` 상자가 없으면 입력 `scrollTop`.
- `editToastText` 문구 9가지(위 6번 각 줄)를 글자 그대로. `actionLabel("delete", { selected: 0, currentPage: 3 })` → `"3쪽 삭제"`. `("delete", { selected: 4, currentPage: 3 })` → `"선택한 4쪽 삭제"`. `("rotate-left", { selected: 1, currentPage: 9 })` → `"선택한 1쪽 왼쪽으로 회전"`. `insertPointLabel(7)` → `"7쪽 뒤에 넣기"`.

**로딩 상태:** 해당 없음(순수 로직).

- [ ] Step 1: 테스트를 쓴다 → RED 확인.
- [ ] Step 2: 구현 → GREEN. typecheck·build.
- [ ] Step 3: 커밋 → 커밋만 꺼낸 사본에서 확인.

---

### Task 5: 엔진 — 여러 원본, 취소, 큰 그림 쪽 세기

먼저 읽는다(전부): `src/engine/protocol.ts`, `session.ts`, `client.ts`, `engine-connection.ts`, `errors.ts`, `open.ts`, `diagnose.ts`, `scan-detect.ts`(쪽의 XObject 를 깊이 3까지 훑는 방식), `deadline.ts`, `src/engine/test-support/fake-transport.ts`, 그리고 `session`·`client`·`engine-connection` 의 기존 테스트. `docs/stage2-notes.md` 2절의 F17·F16. 사전 검증 보고서의 결정 P7.

**Files:**
- Modify: `src/engine/protocol.ts`, `session.ts`, `client.ts`, `engine-connection.ts`, `errors.ts`, `open.ts`, `src/core/limits.ts`, `src/app/download-text.ts`(새 오류 종류의 문구 자리 — `REASON_BY_CODE` 가 `EngineErrorCode` 전부를 요구하면), `src/engine/test-support/fake-transport.ts`
- Create: `src/engine/large-images.ts`
- Test: 위 파일들의 `*.test.ts`(기존 파일에 더한다), `src/engine/large-images.test.ts`, `src/core/limits.test.ts`

**Interfaces:**
- Consumes: `EngineRequest`·`EngineResponse`·`OpenResult`·`BuildOutput`(`protocol.ts`), `createSession`(`session.ts`), `EngineClient`·`createEngineClient(makeTransport, reload)`(`client.ts`), `EngineConnection`·`Job`·`EngineTransport`(`engine-connection.ts`), `EngineError`·`EngineErrorCode`(`errors.ts`), `OpenedDocument`·`openDocument`(`open.ts`), `pdfOf`(`pdf-handle.ts`), `createDeadline`·`deadlinePassed`(`deadline.ts`), `harness`·`FakeTransport`·`openOk`·`deferred`·`tick`(`fake-transport.ts`).
- Produces (새로 만들거나 바꾼다):
```ts
// core/limits.ts
/** PDF.js maxImageSize 와 엔진의 큰 그림 판정이 함께 쓰는 값(폭×높이 화소). 값은 사전 검증 P7 */
export const MAX_IMAGE_PIXELS: number;

// engine/errors.ts — EngineErrorCode 에 "cancelled" 추가

// engine/protocol.ts
export interface OpenResult { /* 기존 필드 + */ largeImagePages: number[] | null }  // 원본 쪽 번호(0부터, 오름차순). 다 세지 못했으면 null
export type EngineRequest =
  | { id: number; type: "open"; sourceId: string; bytes: ArrayBuffer; password?: string }
  | { id: number; type: "add-source"; sourceId: string; bytes: ArrayBuffer; password?: string }
  | { id: number; type: "drop-source"; sourceId: string }
  | { id: number; type: "build"; sourceId: string; state: DocState; forceRewrite?: boolean }
  | { id: number; type: "close" };
// EngineResponse 에 { id, ok: true, type: "add-source", result: OpenResult } 와 { id, ok: true, type: "drop-source" } 추가

// engine/large-images.ts
export function largeImagePages(doc: OpenedDocument, limitPixels: number, options?: DeadlineOptions): number[] | null;

// engine/client.ts — EngineClient 에 추가
addSource(sourceId: string, bytes: ArrayBuffer, password?: string): Promise<OpenResult>;
dropSource(sourceId: string): Promise<void>;
/** 진행 중인 build 를 모두 멈춘다(워커를 끝낸다). 진행 중인 build 가 없으면 아무 일도 하지 않는다 */
cancelBuild(): void;
```
`build` 요청의 `sourceId` 는 지금처럼 **바탕 문서** 번호다(워커가 다른 문서를 쥐고 있으면 거절).

**동작 규칙:**
1. (스펙 5.1) 세션은 원본 여러 개를 든다: `Map<SourceId, OpenedDocument>` + 바탕 문서 번호. `open` 은 지금처럼 **모두 비우고** 바탕 문서를 연다. `add-source` 는 바탕 문서가 열려 있을 때만 받는다(없으면 `internal` 오류). 같은 `sourceId` 가 이미 있으면 `internal` 오류. 열다 실패하면 세션은 그대로다(바탕·다른 원본에 영향 없음).
2. `drop-source`: 그 원본을 버린다. 없는 번호면 조용히 성공. 바탕 문서 번호면 `internal` 오류(바탕은 `close` 로만 닫는다). `close` 는 전부 버린다.
3. `build`: `state.base` 가 세션의 바탕 번호와 다르거나, `state.sources` 의 키 가운데 세션이 들지 않은 원본이 있으면 `internal` 오류("세션에 없는 원본"). 이 과제에서는 `buildDocument` 에 넘기는 것까지만 바꾼다(`buildDocument` 가 상태를 반영하는 것은 과제 6) — 과제 6이 받을 수 있게 세션은 `buildDocument(sources: ReadonlyMap<SourceId, OpenedDocument>, state, opts)` 모양으로 부르고, 이 과제의 `buildDocument` 는 그 가운데 바탕 문서만 써서 지금 동작을 유지한다.
4. (스펙 5.1) 끼워 넣은 원본의 암호는 그 원본과 함께 기억하고 함께 버린다: `EngineConnection` 의 "기억해 둔 열기"가 하나(`lastOpen`)에서 **차례가 있는 목록**(바탕 + 끼워 넣은 것들, 연 순서)으로 바뀐다. `add-source` 성공 → 목록에 더함, `drop-source` 호출 시점 → 그 항목과 암호를 바로 지움, `close`·`dispose`·바탕 `open` 실패 → 전부 지움. 암호는 로그·오류 메시지에 넣지 않는다(기존 규칙).
5. 워커가 죽거나 취소로 끝난 뒤 새 워커에서는 다음 요청 앞에 목록 전부를 **차례대로** 다시 연다(바탕은 `open`, 나머지는 `add-source`. 바이트는 `reload(sourceId)` 로 다시 얻는다). 끼워 넣은 원본 하나의 `reload` 가 거절되면(화면이 그 원본을 이미 놓았다) 그 원본만 목록에서 빼고 계속한다. 바탕의 `reload` 가 거절되면 기존처럼 "열린 문서 없음"이 된다.
6. `add-source`·`drop-source` 는 문서 단위 요청 줄(`docTail`)에 선다(`open`·`close` 와 추월하지 않는다). `build` 는 지금처럼 줄 밖에서 앞선 문서 요청을 기다린 뒤 나간다.
7. (스펙 5.5, F17) `cancelBuild()`: 진행 중이거나 재열기를 기다리는 `build` 요청이 하나라도 있으면 — 워커를 `terminate` 하고, 그 `build` 요청들을 `EngineError("cancelled", "취소했습니다")` 로 끝내고(다시 시도하지 않는다), 다음 요청 때 5번대로 다시 열게 한다. 그때 날아가 있던 **문서 단위 요청**(`open`·`add-source` 등)은 워커가 죽은 것으로 보고 기존 재시도 길을 탄다. 취소는 `crashes`(요청 탓으로 워커가 죽은 횟수, 상한 `MAX_CRASHES_PER_REQUEST`)에 **세지 않는다**. 진행 중인 `build` 가 없으면 워커를 건드리지 않는다.
8. 취소 뒤 늦게 온 옛 워커의 응답은 버린다(기존 세대 번호 규칙으로).
9. (스펙 5.5, F16) `largeImagePages`: 먼저 문서의 간접 객체 전부(`context.enumerateIndirectObjects()`)에서 `/Subtype /Image` 인 스트림의 `/Width × /Height` 가 `limitPixels` 를 넘는 것이 있는지 본다(디코딩하지 않는다). 없으면 `[]`. 있으면 쪽마다 `/Resources /XObject` 를 양식 XObject 안까지 깊이 3으로 훑어(`scan-detect.ts` 와 같은 깊이·순환 방지) 그런 그림을 쓰는 쪽 번호를 모은다. 시간 한도(`DeadlineOptions`, 기본 `DIAGNOSE_TIME_LIMIT_MS`)를 넘기거나 구조가 어긋나 다 보지 못하면 `null`("확인하지 못함"). `/Width`·`/Height` 가 수가 아니면 그 그림은 넘지 않은 것으로 본다. 인라인 그림은 보지 않는다.
10. `openDocument` 를 부르는 세션의 `open`·`add-source` 가 `largeImagePages(doc, MAX_IMAGE_PIXELS)` 결과를 `OpenResult.largeImagePages` 에 싣는다.
11. `MAX_IMAGE_PIXELS` 는 사전 검증 P7 의 값. P7 이 "하지 못함"이면 134,217,728(= 512MB ÷ 4바이트)로 두고 보고에 적는다.

**시험 사례:**
- 세션: `open(a)` → `add-source(b)` → `build`(state 가 a·b 를 가리킴) 성공. `add-source` 를 `open` 없이 → `internal`. 같은 번호 두 번 → `internal`. 손상된 바이트로 `add-source` → 그 오류, 뒤이은 `build`(a 만 가리킴) 성공.
- 세션: `drop-source(b)` 뒤 a·b 를 가리키는 `build` → `internal`. `drop-source("없는것")` → 성공. `drop-source(a)`(바탕) → `internal`. `open(c)` → a·b 모두 버려짐(`build` 가 a 로 오면 거절).
- 세션: `state.base` 가 세션 바탕과 다르면 `internal`.
- 연결(가짜 전송): `open(a, pw1)` → `addSource(b, pw2)` → 워커 죽음 → 다음 `build` 앞에 새 워커가 `open(a, pw1)`, `add-source(b, pw2)` 를 **이 순서로** 받는다(`reload("a")`·`reload("b")` 로 얻은 바이트). `dropSource(b)` 뒤 워커 죽음 → `open(a)` 만.
- 연결: 재열기 때 `reload("b")` 가 거절 → `b` 없이 계속, `build` 는 나간다. `reload("a")` 거절 → 기존 "열린 문서 없음" 동작.
- 연결: `close()` 뒤 기억 목록이 비어 워커가 다시 떠도 아무것도 다시 열지 않는다.
- 취소: `build` 가 날아간 상태에서 `cancelBuild()` → 전송의 `terminate` 가 1번 불리고, 그 `build` 가 `code === "cancelled"` 로 거절된다. 이어서 `build` 를 다시 부르면 새 워커에 `open` → (끼워 넣은 것) → `build` 순으로 나간다.
- 취소: 같은 요청을 취소로 3번 끝내도 "워커가 2번 죽어 포기" 오류가 나지 않는다(횟수에 세지 않음).
- 취소: `build` 둘이 동시에 날아가 있을 때 → 둘 다 `cancelled`. 진행 중인 `build` 가 없을 때 `cancelBuild()` → `terminate` 0번.
- 취소: 취소 뒤 옛 워커가 늦게 보낸 `build` 성공 응답 → 무시된다(두 번 resolve 되지 않는다).
- 취소: `build` 가 재열기를 기다리는 중(`waiting`)일 때 `cancelBuild()` → `cancelled`.
- `largeImagePages`: `syntheticBytes` 로 만든 문서의 그림 XObject 사전에 `/Width 5000 /Height 4000`(2,000만 화소)을 적어 쪽1 만 쓰게 하고 `limitPixels` 1,600만 → `[1]`. 한도 2,500만 → `[]`. 양식 XObject 안(깊이 2)에서 쓰는 쪽 → 그 쪽 포함. 같은 그림을 두 쪽이 쓰면 둘 다. 서로를 가리키는 양식 XObject(순환) → 끝난다. `/Width (문자열)` → `[]`. 시간 한도 0 이고 큰 그림이 있는 문서 → `null`.
- `OpenResult.largeImagePages`: 보통 fixture(`ko-nanumgothic.pdf`) → `[]`.

**로딩 상태:** 해당 없음(화면 없음. 취소의 화면 연결은 과제 13).

- [ ] Step 1: 기존 세션·연결·클라이언트 테스트를 읽고, 위 사례를 더한다 → RED 확인.
- [ ] Step 2: `errors.ts`·`protocol.ts`·`session.ts` → `engine-connection.ts`·`client.ts` → `large-images.ts`·`open`/세션 연결 순으로 구현. `engine-connection.ts` 가 길어지면 "기억 목록·재열기"를 별도 파일로 나눈다.
- [ ] Step 3: `npm test`·typecheck·build GREEN. 기존 테스트(워커 죽음 → 재열기)가 그대로 통과하는지 확인한다.
- [ ] Step 4: 커밋 → 커밋만 꺼낸 사본에서 확인.

---

### Task 6: 엔진 — 쪽 목록을 상태대로 다시 짜기, 지운 내용 버리기

먼저 읽는다: `src/engine/build.ts`(전부), `open.ts`, `load.ts`, `encryption.ts`(`planReencryption`), `page-geometry.ts`, `session.ts`, `src/engine/test-support/synthetic-pdf.ts`·`fixtures.ts`, 사전 검증 보고서의 결정 P1·P2·P3·P8 과 1~3·8절, `spike/exp2/lib/rich-pdf.mjs`. 설치본에서 확인한다(`node_modules/@cantoo/pdf-lib`): `PDFDocument.copyPages`·`getPages`·`context`, `PDFPageLeaf`(`getInheritableAttribute`), `PDFPageTree`, `PDFCatalog`, `PDFContext`(`enumerateIndirectObjects`·`delete`·`lookup`·`register`·`obj`·`trailerInfo`), `PDFRef` 가 같은 번호에 같은 객체를 돌려주는지(집합 키로 쓸 수 있는지 — 아니면 객체 번호로 키를 잡는다).

**Files:**
- Modify: `src/engine/build.ts`, `src/engine/session.ts`(부르는 모양만), `scripts/verify/rewrite-child.mjs`(`buildDocument` 인자 모양만)
- Create: `src/engine/build-pages.ts`, `src/engine/build-sweep.ts`, `src/engine/build-resources.ts`, `src/engine/test-support/rich-pdf.ts`, `src/engine/test-support/leak-search.ts`
- Test: `src/engine/build.test.ts`(기존에 더한다), `src/engine/build-pages.test.ts`, `src/engine/build-sweep.test.ts`, `src/engine/build-resources.test.ts`, `src/engine/test-support/rich-pdf.test.ts`

**Interfaces:**
- Consumes: `OpenedDocument`(`open.ts`: `original`·`openPassword`·`encryption`·`pages`), `ScanOptions`·`createScanShared`(`scan-shared.ts`/`scan-detect.ts` — 예산·시간 한도), `src/engine/content-tokens.ts` 의 토큰 읽기, `loadPdf(bytes, password)`(`load.ts`), `planReencryption`(`encryption.ts`), `BuildNotice`·`BuildResult`(`build.ts`), `DocState`·`PageState`·`isPristine`(`src/core/doc-state.ts`), `normalizeRotation`(`src/core/coords.ts`), `EngineError`(`errors.ts`), `requirePoppler`·`pdftotext`·`withTempFile`·`readFixture`(`fixtures.ts`).
- Produces (새로 만들거나 바꾼다):
```ts
// build.ts
export function buildDocument(
  sources: ReadonlyMap<SourceId, OpenedDocument>,
  state: DocState,
  opts?: { forceRewrite?: boolean; now?: Date },
): Promise<BuildResult>;

// build-pages.ts
export interface PageRebuild {
  /** 결과 쪽 차례의 쪽 객체 ref */
  readonly kept: readonly PDFRef[];
  /** 결과에서 빠진 바탕 문서의 쪽 객체 ref */
  readonly removedBase: readonly PDFRef[];
  /** 끼워 넣은 쪽 ref: 결과에 든 것만 */
  readonly inserted: readonly PDFRef[];
}
export function rebuildPages(pdf: PDFDocument, state: DocState, loaded: ReadonlyMap<SourceId, PDFDocument>): Promise<PageRebuild>;

// build-sweep.ts
export const SWEEP_MAX_OBJECTS: number;   // 훑는 객체 수 한도
/** 결과 쪽 목록에 없는 모든 쪽 객체(/Type /Page)를 빈 껍데기로 만든다. 만든 개수 */
export function hollowStrayPages(pdf: PDFDocument, kept: readonly PDFRef[]): number;
/** 트레일러에서 닿는 객체만 남긴다. 지운 개수 */
export function sweepUnreachable(pdf: PDFDocument, limits?: { maxObjects?: number }): number;

// build-resources.ts
/** 쪽을 뺀 저장에서, 결과 쪽이 쓰지 않는 자원 이름을 나눠 쓰는 자원 사전에서 뺀다. 뺀 이름 수. 확신할 수 없으면 EngineError */
export function pruneSharedResources(pdf: PDFDocument, rebuilt: PageRebuild, options?: ScanOptions): number;

// test-support/rich-pdf.ts
export interface RichDoc { bytes: Uint8Array; marks: string[]; imageBytes: Uint8Array[] }
export function richDoc(opts?: { signed?: boolean; openAction?: number }): Promise<RichDoc>;

// test-support/leak-search.ts
/** 결과의 날바이트와, 모든 스트림을 푼 내용에서 needle 을 찾는다(암호 문서는 password 로 연다) */
export function appearsAnywhere(bytes: Uint8Array, needle: string | Uint8Array, password?: string): Promise<boolean>;
```
`richDoc` 의 사양(쪽 10장·2층 쪽 트리·상속 속성·MARK 글자·쪽별 그림·책갈피·링크·이름 있는 목적지·양식·주석·쪽 이름표·구조 정보·옵션)은 과제 1 글의 "시험 문서"와 같다. 조정자는 그 대목을 이 과제 글과 함께 넘긴다. `marks[i]` 는 쪽 i 의 `MARK-i-…` 글자, `imageBytes[i]` 는 쪽 i 만 쓰는 그림의 날바이트.

**동작 규칙:**
1. (스펙 5.1) `forceRewrite` 가 아니고 `isPristine(state)` 면 바탕 문서의 원본 바이트 사본을 그대로 준다(기존 규칙, 알림 없음). 그 밖에는 전체 다시 쓰기다.
2. (스펙 5.1) 저장은 **새로 읽은 사본**에 한다: 바탕 문서를 `loadPdf(base.original, base.openPassword)` 로 새로 읽고, 상태가 가리키는 끼워 넣은 원본도 각각 새로 읽는다. 세션이 든 `OpenedDocument.pdf` 는 읽지도 바꾸지도 않는다. `state.base` 나 가리키는 원본이 `sources` 에 없으면 `EngineError("internal")`.
3. (스펙 5.2 순서·삭제) 결과의 쪽 목록 = `state.order`. 쪽 트리는 **한 층**으로 다시 만든다(`/Pages` 의 `/Kids` 가 모두 쪽, `/Count` = 쪽 수, 각 쪽의 `/Parent` = 새 뿌리). 바탕 문서의 쪽은 떼기 전에 상속되던 `MediaBox`·`CropBox`·`Resources`·`Rotate` 를 읽어 **그 쪽에 내려 적는다**(쪽에 이미 있으면 그대로). 결정 P1 이 `highlevel` 이면 같은 결과를 `removePage`·`insertPage` 로 만든다(규칙은 같다: 결과는 한 층·상속 속성은 쪽에).
4. (스펙 5.2 회전) 쪽의 `/Rotate` = `normalizeRotation(원본의 (상속 포함) 회전 + state 의 rotation)`. 0 이면 `/Rotate` 를 0 으로 적거나 지운다(둘 중 하나로 통일하고 시험에서 "보이는 회전이 0"으로 확인한다).
5. (스펙 5.2 끼워 넣은 쪽) 원본 하나에 `copyPages(src, 필요한 쪽 번호 오름차순)` 를 **한 번만** 부른다 — 같은 원본에서 온 쪽들이 글꼴·그림을 한 벌만 갖는다. 상태에 없는 쪽(끼워 넣은 뒤 지운 쪽)은 복사하지 않는다.
6. (스펙 5.2 빈 쪽) `/Type /Page`, `/MediaBox [0 0 width height]`, 내용 없음, 빈 `/Resources`, `/Rotate` = state 의 rotation.
7. (스펙 5.2 지운 쪽의 내용) 저장 직전에 차례대로: ① `hollowStrayPages` — 문서의 간접 객체 가운데 `/Type /Page` 인 사전이면서 결과 쪽 목록에 없는 것 전부(지운 바탕 쪽, 복사 때 링크·위젯을 따라 끌려온 쪽)에서 `/Type` 만 남기고 모든 키를 지운다. ② `pruneSharedResources` — 아래 7-1. ③ `sweepUnreachable` — `context.trailerInfo` 의 `Root`·`Info`·`Encrypt` 에서 사전·배열·스트림 사전·참조를 따라 닿는 간접 객체를 모으고, 닿지 않는 것을 `context.delete` 한다(반복문으로 훑는다 — 재귀 금지, 방문 집합으로 순환을 끊는다).
   - **7-1 나눠 쓰는 자원에서 지운 쪽의 몫 빼기**(스펙 6.2 "지운 쪽에만 있던 그림이 나오지 않는다" — 여러 쪽이 `/Resources` 사전 하나를 나눠 쓰면 지운 쪽만 쓰던 그림이 그 사전에 이름으로 남아 닿는 객체가 된다). 대상: 결과에 든 쪽의 `/Resources` 사전 가운데 ⓐ 결과에서 빠진 바탕 쪽도 쓰던 것(내려 적기 전에 같은 사전을 가리켰거나 같은 조상에게서 물려받은 것), ⓑ 쪽 일부만 복사한 끼워 넣은 원본에서 온 것. 쪽을 하나도 빼지 않은 저장(순서·회전만 바꿈)에서는 아무것도 하지 않는다. 방법: 그 사전을 쓰는 **결과 쪽들**의 내용 스트림을 `src/engine/content-tokens.ts` 로 읽어 쓰는 자원 이름을 모은다 — `Do`(XObject), `Tf`(Font), `gs`(ExtGState), `sh`(Shading), `scn`·`SCN` 의 이름 피연산자(Pattern). 자기 `/Resources` 가 없는 양식 XObject·Type3 글리프·무늬 안에서 쓰는 이름은 쪽의 사전을 쓰는 것이므로 함께 모은다(`scan-detect.ts` 가 양식 XObject 를 따라 들어가는 방식과 한도를 읽고 같은 깊이·순환 방지·예산을 쓴다). 그 뒤 사전의 `/XObject`·`/Font`·`/ExtGState`·`/Shading`·`/Pattern` 에서 **어느 결과 쪽도 쓰지 않는 이름**을 뺀다. `/ColorSpace`·`/Properties`·`/ProcSet` 은 건드리지 않는다. 여러 쪽이 나눠 쓰는 사전은 한 번만 고친다(쓰는 이름의 합집합 기준).
   - 그 사전을 쓰는 결과 쪽 가운데 하나라도 내용을 끝까지 읽지 못하면(풀기 실패·예산 초과·토큰 오류) 그 사전에서는 무엇이 안 쓰이는지 확신할 수 없다 → 8번의 오류로 저장을 실패시킨다(남긴 채 저장하지 않는다).
8. (스펙 7장) 훑은 객체가 `SWEEP_MAX_OBJECTS`(기본 5,000,000)를 넘거나 훑는 중 예외가 나면 `EngineError("internal", "결과 파일을 안전하게 만들지 못했습니다")` 를 던진다. **버리지 않고 남긴 채 저장하지 않는다.** 버린 뒤 결과 쪽 각각의 `/Contents`·`/Resources` 가 가리키는 참조가 모두 살아 있는지 확인하고, 하나라도 없으면 같은 오류.
9. (스펙 5.2 문서 정보) 바탕 문서의 `/Info` 가 있으면 `/ModDate` 만 `opts.now ?? new Date()` 로 고친다. 없으면 만들지 않는다. `/Producer`·`/Creator`·`/CreationDate` 는 그대로(`loadPdf` 의 `updateMetadata: false` 가 지킨다 — `save` 가 따로 고치지 않는지 설치본에서 확인한다).
10. (스펙 5.3) 암호는 지금 규칙 그대로 **바탕 문서**만 따른다(`planReencryption(base.encryption, …)`, 지금의 `save` 옵션 `rewrite: true`·`objectsPerTick: Infinity`·`updateFieldAppearances: false`·`addDefaultPage: false` 유지). 끼워 넣은 원본은 자기 암호로 읽어 풀린 채 복사된다.
11. `forceRewrite` 이고 상태가 원본 그대로여도 3~10번 길을 그대로 탄다(쪽 트리를 한 층으로 다시 쓴다) — `npm run verify` 가 표본 전체에서 이 길을 화소로 검증한다.
12. 책갈피·링크·양식·구조 정보의 정리는 과제 7이 `rebuildPages` 와 `hollowStrayPages` **사이**에 끼운다(전체 차례: 새로 읽기 → `rebuildPages` → `settleDependents` → `hollowStrayPages` → `pruneSharedResources` → `sweepUnreachable` → 문서 정보 → 암호 → `save`). 이 과제는 그 자리를 함수 하나(`settleDependents`, 지금은 빈 구현 — 새로 만든다, `build.ts` 안 또는 `build-dependents.ts`)로 비워 둔다.
13. 결정 P8 에서 100쪽 문서가 2초를 넘었다면, 가장 오래 걸린 단계를 재서 보고에 적는다(고칠 수 있으면 고치고, 못 고치면 수치를 그대로 적는다 — 스펙 6.3).

**시험 사례** (`R` = `richDoc()`, 바탕 원본 번호 `a`. "글자 차례" = `pdftotext` 결과에 나오는 MARK 의 차례):
- 순서 `[7,0,3,9]` 만 남긴 상태 → 쪽 수 4, 글자 차례 `MARK-7, MARK-0, MARK-3, MARK-9`. 결과를 다시 읽으면 `/Pages` 의 `/Kids` 4개가 모두 `/Type /Page`, 각 쪽에 `/MediaBox`·`/Resources` 가 직접 있다. 결과 쪽0(원본 쪽7)은 `MediaBox [0 0 400 300]`·회전 90, 결과 쪽1(원본 쪽0)은 `[0 0 300 400]`·회전 0.
- 쪽0 을 +90 → 그 쪽 `/Rotate` 90. 쪽7(원본 90)을 +270 → 보이는 회전 0. 쪽7 을 +90 → 180.
- 쪽3·쪽8 삭제 → `pdftotext` 에 `marks[3]`·`marks[8]` 없음, `appearsAnywhere(결과, marks[3])` 거짓, `appearsAnywhere(결과, imageBytes[3])` 거짓, 남은 쪽의 `marks[i]` 는 모두 있음. 결과의 간접 객체 수가 "아무것도 지우지 않고 `forceRewrite`" 한 결과보다 적다.
- 짝수 쪽(Flate)과 홀수 쪽(필터 없음)을 하나씩 지워 둘 다 위와 같이 확인한다.
- 나눠 쓰는 자원: `R` 의 앞 묶음(쪽 0–4)은 `/Resources` 사전 하나(그림 `Im0`…`Im4` 와 글꼴 `F1`)를 물려받는다. 쪽3 삭제 → 결과 쪽들의 `/Resources /XObject` 에 `Im3` 이름이 없고 `Im0`·`Im1`·`Im2`·`Im4` 는 있으며, 남은 쪽을 `pdftoppm` 으로 그린 그림이 "아무것도 지우지 않고 다시 쓴 것"의 같은 쪽과 화소까지 같다. 글꼴 `F1` 은 남는다.
- 나눠 쓰는 자원: `buildSynthetic` 의 `sharedResources: true` 로 만든 문서(쪽0 은 그림 `A`, 쪽1 은 양식 XObject `B` 를 그리고 `B` 는 자기 `/Resources` 없이 그림 `C` 를 그림)에서 쪽0 삭제 → 사전에 `A` 없음·`B`·`C` 있음(양식 안에서 쓰는 이름을 놓치지 않는다). 쪽1 삭제 → `B`·`C` 없음·`A` 있음.
- 나눠 쓰는 자원: 쪽을 빼지 않은 저장(순서만 바꿈)에서는 원래부터 안 쓰이던 이름도 그대로 남는다(손대지 않는다).
- 나눠 쓰는 자원: 남은 쪽의 내용 스트림이 풀리지 않게 망가진 문서(Flate 로 적어 놓고 바이트를 깨뜨림)에서 같은 사전을 쓰던 다른 쪽을 삭제 → `EngineError`(저장 실패). 같은 문서에서 순서만 바꿈 → 저장 성공.
- 끼워 넣은 원본의 쪽 일부만 남긴 상태(나눠 쓰는 사전을 가진 3쪽 문서를 넣고 한 쪽을 지움) → 지운 쪽만 쓰던 그림의 바이트가 `appearsAnywhere` 로 나오지 않는다.
- 끼워 넣기: 바탕 `ko-nanumgothic.pdf` 의 자리 1 에 `en-times.pdf` 전부 → 쪽 수 = 두 문서의 합, 결과 쪽1 의 글자가 `en-times.pdf` 쪽0 의 글자와 같다. 끼워 넣은 쪽이 2장 이상인 원본(`syntheticBytes` 로 글꼴 하나를 나눠 쓰는 3쪽 문서)에서 결과의 그 글꼴 객체 수가 1.
- 끼워 넣은 뒤 그 가운데 한 쪽을 지운 상태 → 그 쪽의 글자가 `appearsAnywhere` 로 나오지 않는다.
- 빈 쪽(300×400)을 자리 2 에 → 결과 쪽2 의 `MediaBox [0 0 300 400]`, `pdftotext` 그 쪽은 비어 있음. 빈 쪽을 +90 → `/Rotate` 90.
- 바탕 쪽을 모두 지우고 끼워 넣은 쪽만 남긴 상태 → 저장 성공, 쪽 수 = 끼워 넣은 쪽 수, 바탕의 `marks` 는 어디에도 없다.
- 암호: `ko-nanumgothic-open.pdf`(암호 `test1234`)를 바탕으로 쪽 하나를 돌린 결과 → 암호 없이 `pdftotext` 실패, 암호를 주면 글자가 나온다. 암호 없는 바탕에 `ko-nanumgothic-open.pdf` 를 끼워 넣은 결과 → 암호 없이 글자가 나온다.
- 원본 그대로 + `forceRewrite` 없음 → 결과 바이트 === 원본 바이트. 편집 뒤 손으로 되돌려 `isPristine` 인 상태 → 원본 바이트.
- 이력: 삭제·회전·끼워 넣기·빈 쪽을 커밋한 뒤 끝까지 `undo` → `isPristine(present)` 참, `buildDocument` 결과가 원본 바이트와 같다(스펙 6.2 실행 취소).
- 저장 뒤 세션 문서 불변: `buildDocument` 를 부르기 전후로 `sources.get("a").original` 의 바이트가 같고, 같은 상태로 두 번 부른 결과의 글자 차례가 같다.
- `/Info` 가 있는 문서 → 결과의 `/ModDate` 가 `opts.now` 값, `/Producer`·`/CreationDate` 는 원본과 같다. `/Info` 없는 문서 → 결과에도 `/Info` 없음.
- `sweepUnreachable(pdf, { maxObjects: 1 })` → `EngineError`. 정상 문서 → 지운 개수 ≥ 0 이고 다시 읽은 결과가 열린다. 서로를 가리키는 닿지 않는 객체 둘(순환) → 둘 다 지워진다.
- `hollowStrayPages`: 결과 목록에 없는 쪽 객체가 `/Type` 만 남는다. 목록에 있는 쪽은 그대로.
- `state.sources` 에 세션에 없는 원본 → `EngineError("internal")`.

**로딩 상태:** 해당 없음(화면 없음).

- [ ] Step 1: `rich-pdf.ts`·`leak-search.ts` 와 그 자체 시험(10쪽, MARK 10개, 책갈피·양식이 읽힌다)을 쓴다 → GREEN.
- [ ] Step 2: 위 사례를 테스트로 쓴다 → RED 확인.
- [ ] Step 3: `build-pages.ts` → `build-sweep.ts` → `build-resources.ts` → `build.ts` 순으로 구현 → GREEN. typecheck·build.
- [ ] Step 4: `npm run verify` 를 한 번 돌려(다른 무거운 일과 겹치지 않게) 1단계의 다시 쓰기 화소 기준이 새 길에서도 통과하는지 확인하고 결과 요약을 보고에 적는다. 깨지는 문서가 있으면 원인을 고친다(못 고치면 문서 이름·원인을 보고한다).
- [ ] Step 5: 커밋 → 커밋만 꺼낸 사본에서 확인.

---

### Task 7: 엔진 — 쪽에 딸린 것(책갈피·링크·목적지·양식·구조 정보)과 새 알림

먼저 읽는다: 과제 6이 만든 `src/engine/build.ts`·`build-pages.ts`·`build-sweep.ts`·`test-support/rich-pdf.ts`, `src/engine/diagnose.ts`(`countSignatures`), `src/app/download-text.ts`, 사전 검증 보고서의 결정 P2(`link-remap`)·P4·P5 와 2·4·5절.

**Files:**
- Create: `src/engine/build-context.ts`, `build-outline.ts`, `build-links.ts`, `build-dests.ts`, `build-forms.ts`, `build-structure.ts`, `build-dependents.ts`(과제 6이 `build.ts` 안에 뒀으면 옮긴다)
- Modify: `src/engine/build.ts`, `src/engine/protocol.ts`(`BuildOutput` 에 `detail`), `src/app/download-text.ts`
- Test: 위 각 파일의 `*.test.ts`, `src/engine/build.test.ts`, `src/app/download-text.test.ts`(있으면 더하고 없으면 만든다)

**Interfaces:**
- Consumes: `PageRebuild`·`rebuildPages`(`build-pages.ts`), `hollowStrayPages`·`sweepUnreachable`(`build-sweep.ts`), `richDoc`(`rich-pdf.ts`), `countSignatures`(`diagnose.ts`), `sameSequenceAsBase`(`src/core/doc-state.ts`), `BuildNotice`·`BuildResult`(`build.ts`), `NOTICE_TEXT`·`noticeText`(`download-text.ts`).
- Produces (새로 만들거나 바꾼다):
```ts
// build.ts
export type BuildNotice =
  | "restrictions-removed" | "encryption-upgraded" | "entered-password-applied"          // 기존
  | "inserted-encryption-dropped" | "signatures-invalidated" | "tags-removed"
  | "inserted-forms-static" | "bookmarks-removed" | "links-removed";                     // 새로
export interface BuildDetail {
  readonly removedBookmarks: number;
  readonly removedLinks: number;
  /** 암호·편집 제한이 걸려 있던 끼워 넣은 원본(결과에 쪽이 든 것만) */
  readonly unprotectedSources: readonly SourceId[];
}
export interface BuildResult { bytes: Uint8Array; identity: boolean; notices: BuildNotice[]; detail: BuildDetail }

// build-context.ts
export interface BuildCtx {
  readonly pdf: PDFDocument;
  readonly state: DocState;
  readonly rebuilt: PageRebuild;
  /** 결과에 든 쪽인가 */
  isLive(ref: PDFRef): boolean;
  /** 끼워 넣은 쪽인가 */
  isInserted(ref: PDFRef): boolean;
}
export type DestTarget = { kind: "page"; ref: PDFRef } | { kind: "unresolved" };
/** 목적지(배열·이름·문자열·/D 를 가진 사전)가 가리키는 쪽 */
export function destTarget(ctx: BuildCtx, dest: PDFObject | undefined): DestTarget;

export function pruneOutline(ctx: BuildCtx): number;        // build-outline.ts — 지운 항목 수
export function pruneLinks(ctx: BuildCtx): number;          // build-links.ts — 지운 링크 수
export function pruneNamedDests(ctx: BuildCtx): number;     // build-dests.ts — 지운 이름 수
export function pruneBaseFields(ctx: BuildCtx): number;     // build-forms.ts — 뺀 칸 수
export function settleInsertedWidgets(ctx: BuildCtx): boolean; // build-forms.ts — 손댄 위젯이 있었는가
export function settleStructure(ctx: BuildCtx): { tagsRemoved: boolean }; // build-structure.ts

// download-text.ts
export function noticeText(notice: BuildNotice, detail: BuildDetail, nameOf: (id: SourceId) => string): string;
```
`BuildOutput`(`protocol.ts`)에도 `detail: BuildDetail` 을 싣는다. 기존 `NOTICE_TEXT` 가 `Record<BuildNotice, string>` 을 요구하므로 개수·이름이 드는 알림은 함수로 바꾼다(빠진 종류를 컴파일이 잡는 지킴이는 유지한다).

**동작 규칙** (모두 `rebuildPages` 뒤, `hollowStrayPages` 앞에서 돈다. 차례: 책갈피 → 링크 → 이름 있는 목적지·`/OpenAction` → 양식 → 구조 정보. 이름 있는 목적지를 지우기 전에 책갈피·링크가 이름을 풀어야 하기 때문이다):
1. **목적지 풀기**(`destTarget`): 배열이면 첫 원소의 쪽 참조. 이름·문자열이면 카탈로그 `/Dests` 사전 → `/Names /Dests` 이름 트리 순으로 찾아 다시 푼다(찾은 값이 `/D` 를 가진 사전이면 그 `/D`). 쪽 참조가 아니거나 못 찾으면 `unresolved`. 이름 트리는 깊이 32·노드 100,000 한도로 훑고 넘으면 `unresolved`.
2. **책갈피**(스펙 5.2): 항목의 대상 = `/Dest` 또는 `/A` 가 `/S /GoTo` 일 때 그 `/D`. 대상이 결과에 없는 쪽이면 그 항목을 지우고 **자식을 그 자리로 올린다**(차례 유지, 올라온 자식에게도 같은 규칙). 대상이 없거나(`/A` 가 URI 등) `unresolved` 인 항목은 그대로 둔다. 남은 항목으로 `/First`·`/Last`·`/Next`·`/Prev`·`/Parent` 를 다시 잇고 `/Count` 는 부호(열림·닫힘)를 지킨 채 다시 센다(자식이 없으면 `/Count` 삭제). 남은 항목이 없으면 카탈로그의 `/Outlines` 를 빼고, `/PageMode` 가 `/UseOutlines` 면 그것도 뺀다. 항목 100,000개·깊이 64 를 넘거나 순환이면 `/Outlines` 를 통째로 빼고 그때까지 센 항목 수를 지운 수로 돌려준다.
3. **링크**(스펙 5.2): 결과에 든 쪽의 `/Annots` 에서 `/Subtype /Link` 인 주석만 본다. 대상(`/Dest` 또는 `/A` `/S /GoTo` 의 `/D`)이 쪽이고 결과에 든 쪽이면 둔다. 결과에 없는 쪽이면 `/Annots` 에서 **그 주석만** 뺀다(쪽 내용은 건드리지 않는다). 그 밖의 동작(`/URI`·`/GoToR`·`/Launch`·`/Named` 등)은 그대로 둔다.
   - 끼워 넣은 쪽의 링크: 결정 P2 `link-remap` 이 `same-ref` 면 위 규칙 그대로. `identity` 면 대상 참조가 가리키는 **객체가 결과에 든 끼워 넣은 쪽 객체와 같은 것**일 때 대상을 그 쪽의 참조로 고쳐 살린다. `drop` 이면 끼워 넣은 쪽의 쪽 이동 링크는 모두 뺀다. 끼워 넣은 쪽의 링크가 **이름**으로 대상을 가리키면(끼워 넣는 문서의 이름표는 가져오지 않는다) 뺀다.
   - 바탕 쪽의 링크가 `unresolved`(원래부터 풀리지 않던 이름)면 그대로 둔다.
4. **이름 있는 목적지**(스펙 5.2): 카탈로그 `/Dests` 사전과 `/Names /Dests` 이름 트리에서 대상이 결과에 없는 쪽인 이름을 지운다. 이름 트리는 잎의 `/Names`·`/Limits` 를 고치고 빈 노드를 없애며, 다 비면 `/Names` 의 `/Dests` 를 뺀다. 카탈로그 `/OpenAction` 이 결과에 없는 쪽을 가리키면 `/OpenAction` 을 뺀다.
5. **바탕 문서의 양식**(스펙 5.2): `/AcroForm /Fields` 를 훑어, 위젯이 **하나 이상 있었는데** 결과에 든 쪽의 `/Annots` 에 그 위젯이 하나도 남지 않은 칸을 양식 목록에서 뺀다(부모 칸의 `/Kids` 에서도 빼고, 그래서 빈 부모도 뺀다). 위젯 일부만 지운 쪽에 있던 칸은 그 위젯만 `/Kids` 에서 뺀다. 위젯이 원래 없던 칸은 그대로. `/CO`(계산 순서)에서 뺀 칸을 지운다. 남은 칸의 이름·값·모양은 건드리지 않는다. 한도: `diagnose.ts` 의 필드 트리 한도와 같은 크기(노드 100,000·깊이 32) — 넘으면 `EngineError("internal")`(지운 쪽의 위젯이 닿는 채로 남기지 않는다. 다만 지운 쪽은 과제 6의 빈 껍데기가 되므로 내용은 남지 않는다 — 여기서 실패로 두는 것은 "남은 칸은 그대로 동작한다"를 보장할 수 없어서다).
6. **끼워 넣은 문서의 양식**(스펙 5.2, 결정 P4): 칸으로 가져오지 않는다 — 결과의 `/AcroForm /Fields` 에 끼워 넣은 문서의 칸이 들어가지 않는다. 모양은 남긴다.
   - P4 `flatten-source`: `buildDocument` 가 끼워 넣은 원본을 새로 읽은 직후, `copyPages` 앞에 그 사본에서 `getForm().flatten({ updateFieldAppearances: false })` 를 한다(양식이 있을 때만).
   - P4 `flatten-then-annot`: 위를 먼저 하고, 예외가 나면 그 원본을 **다시 새로 읽어**(반쯤 굳힌 사본을 쓰지 않는다) 아래 방법을 쓴다.
   - P4 `appearance-annot`: 복사한 쪽의 위젯 주석에서 칸 정보를 떼어 모양만 가진 주석으로 남긴다(`settleInsertedWidgets`). 뗄 키는 사전 검증 보고서 4절의 목록을 따른다.
   - 어느 방법이든 끼워 넣은 쪽과 그 주석의 `/StructParents`·`/StructParent` 는 지운다(바탕 문서의 구조 정보 번호와 겹친다).
7. **주석**(스펙 5.2): 메모·형광펜·팝업·답글은 쪽의 `/Annots` 에 든 채 쪽과 함께 움직인다. 이 과제는 손대지 않고 **시험으로 확인만** 한다(짝 유지).
8. **쪽 이름표·구조 정보·글 흐름**(스펙 5.2, 이 계획의 설계 결정 17): `sameSequenceAsBase(state)` 가 거짓이면 카탈로그 `/PageLabels` 를 지운다. 바탕 문서의 쪽이 하나라도 결과에서 빠졌으면(`rebuilt.removedBase` 가 비어 있지 않음) — 결정 P5 `drop-whole`: `/StructTreeRoot` 를 빼고 `/MarkInfo` 의 `/Marked` 를 거짓으로(또는 `/MarkInfo` 를 빼고), 남은 쪽·주석의 `/StructParents`·`/StructParent` 를 지운다. 결정 P5 `prune-partial`: 보고서 5절의 방법으로 지운 쪽 부분만 뺀다(실패하면 그 문서는 `drop-whole` 로). 같은 조건에서 `/Threads` 가 있으면 뺀다. 구조 정보가 원래 없던 문서는 `tagsRemoved: false`.
9. **서명**(스펙 5.3): 바탕 문서나 결과에 쪽이 든 끼워 넣은 원본 가운데 `countSignatures` 가 0 이 아닌 것(셀 수 없어 null 인 것도 포함)이 있으면 `"signatures-invalidated"`. 서명 칸의 모양은 5·6번 규칙대로 남는다.
10. **알림**(스펙 5.4): 원본 바이트를 그대로 줄 때는 새 알림이 없다. 다시 쓸 때 —
    - `"inserted-encryption-dropped"`: 결과에 쪽이 든 끼워 넣은 원본 가운데 `encryption !== null` 인 것이 있을 때. `detail.unprotectedSources` 에 그 원본 번호(끼워 넣은 순서).
    - `"tags-removed"`: 8번에서 구조 정보를 통째로 뺐을 때(`prune-partial` 로 일부만 뺐을 때도 낸다).
    - `"inserted-forms-static"`: 6번에서 굳히거나 손댄 위젯이 하나라도 있을 때.
    - `"bookmarks-removed"`: 지운 책갈피 수 > 0 (`detail.removedBookmarks`). `"links-removed"`: 지운 링크 수 > 0 (`detail.removedLinks`).
    - 기존 세 알림의 조건은 그대로다.
11. **문구**(`noticeText`):
    - `inserted-encryption-dropped` → `"끼워 넣은 보고서.pdf 의 암호는 결과 파일에 걸리지 않습니다"`(여럿이면 이름을 `, ` 로 잇는다).
    - `signatures-invalidated` → `"전자서명은 결과 파일에서 무효가 됩니다. 서명 칸의 모양은 남습니다"`.
    - `tags-removed` → `"쪽을 지워서 접근성 태그(문서 구조 정보)를 뺐습니다. 화면 낭독기가 문서 구조를 읽지 못할 수 있습니다"`.
    - `inserted-forms-static` → `"끼워 넣은 문서의 양식 칸은 입력할 수 없는 모양으로만 남습니다"`.
    - `bookmarks-removed` → `"대상 쪽이 없어진 책갈피 3개를 지웠습니다"`. `links-removed` → `"대상 쪽이 없어진 링크 2개를 지웠습니다"`.
    - 기존 세 알림의 문구는 글자 그대로 유지한다.

**시험 사례** (`R` = `richDoc()`. "지운다" = 그 쪽을 뺀 상태로 `buildDocument`. 결과는 `@cantoo/pdf-lib` 로 다시 읽어 확인한다):
- 책갈피: 쪽3 삭제 → 최상위가 `A, B1, C, D`(B 가 지워지고 자식 B1 이 올라옴, B2 는 쪽3 이라 지워짐), `removedBookmarks === 2`, 알림 `bookmarks-removed`. A 의 대상이 결과 쪽0 의 참조. `/First`=A, `/Last`=D, 이웃 연결이 차례대로.
- 책갈피: 쪽7 삭제 → C(이름 `dest7`)가 지워진다. D(URI)는 남는다.
- 책갈피: 쪽0·3·4·7 삭제 → D 만 남는다. D 까지 없는 문서(옵션 없이 D 를 뺀 변형을 테스트 안에서 만든다)에서는 `/Outlines` 가 없고 `/PageMode /UseOutlines` 도 없다.
- 책갈피: 아무 쪽도 지우지 않고 순서만 바꿈 → 항목 5개 그대로, 각 대상이 같은 쪽 객체(자리만 달라짐), 알림 없음.
- 책갈피 순환(`/Next` 가 자기 자신) → `/Outlines` 가 빠지고 예외 없음.
- 링크: 쪽3 삭제 → 쪽0 의 `/Annots` 에서 링크가 빠지고 쪽0 의 글자는 그대로, `removedLinks` 에 1 이 더해짐. 쪽7 삭제 → 쪽1 의 이름 링크가 빠짐. 쪽2 의 URI 링크는 어떤 삭제에도 남는다. 쪽6 삭제 → 쪽5 의 `/A /GoTo` 링크가 빠짐.
- 링크: 순서만 바꿈 → 링크 4개 모두 남고 대상은 같은 쪽 객체.
- 끼워 넣은 쪽 사이 링크: 암호 없는 바탕에 `R` 을 끼워 넣음 → P2 가 `same-ref`·`identity` 면 끼워 넣은 쪽5 의 링크 대상이 결과에 든 끼워 넣은 쪽6 의 참조와 같다. `drop` 이면 그 링크가 없다. 어느 경우든 끼워 넣은 쪽1 의 이름 링크(`dest7`)는 없다. 끼워 넣은 뒤 끼워 넣은 쪽6 을 지우면 쪽5 의 링크도 없다.
- 이름 있는 목적지: 쪽7 삭제 → 이름 트리에 `dest7` 없음·`dest3` 있음. 쪽5 삭제 → 카탈로그 `/Dests` 에 `old5` 없음. 쪽3·7 삭제 → `/Names` 에 `/Dests` 없음. `richDoc({ openAction: 3 })` 에서 쪽3 삭제 → `/OpenAction` 없음, 쪽4 삭제 → 있음.
- 바탕 양식: 쪽0 삭제 → `getForm().getFields()` 이름이 `f3, f38`. 쪽3 삭제 → `f0, f38`, `f38` 의 위젯은 하나(쪽8). 쪽3·8 삭제 → `f0` 뿐. 순서만 바꿈 → 셋 다 남고 `f0` 에 값을 넣어 저장한 것을 다시 읽으면 그 값이 나온다(남은 칸이 동작한다).
- 끼워 넣은 양식: 암호 없는 바탕(양식 없음)에 `R` 을 끼워 넣음 → 결과에 `/AcroForm` 이 없거나 `/Fields` 가 비어 있다. 결과의 끼워 넣은 쪽0 을 `pdftoppm` 으로 그리면 `AP-f0` 모양이 있는 자리에 잉크가 있다(모양 없이 그린 것과 화소가 다르다). 알림 `inserted-forms-static`. 바탕이 `R`(칸 `f0` 있음)이고 또 다른 `R` 을 끼워 넣음 → 결과의 칸 이름은 바탕의 `f0, f3, f38` 뿐(이름 충돌 없음).
- 주석: 쪽2 를 맨 뒤로 옮김 → 결과 마지막 쪽의 `/Annots` 에 메모·팝업·답글 셋이 있고, 팝업의 `/Parent`·답글의 `/IRT` 가 같은 쪽의 메모를 가리킨다.
- 쪽 이름표: 쪽 하나를 돌리기만 함 → `/PageLabels` 그대로. 순서를 바꿈 → 없음. 끼워 넣음 → 없음.
- 구조 정보: 쪽 하나를 돌리기만 함·순서만 바꿈·끼워 넣기만 함 → `/StructTreeRoot` 그대로, `tags-removed` 없음. 쪽3 삭제 → (P5 `drop-whole`) `/StructTreeRoot` 없음·`tags-removed` 있음·`appearsAnywhere(결과, marks[3])` 거짓. 구조 정보가 없는 fixture 에서 쪽 삭제 → `tags-removed` 없음.
- 서명: `richDoc({ signed: true })` 에서 쪽 하나를 돌림 → `signatures-invalidated`. 서명 없는 바탕에 서명 있는 문서를 끼워 넣음 → 있음. 서명 없는 문서끼리 → 없음.
- 암호 알림: 암호 없는 바탕에 `ko-nanumgothic-restricted.pdf` 를 끼워 넣음 → `inserted-encryption-dropped`, `detail.unprotectedSources` 에 그 번호. 끼워 넣은 뒤 그 쪽을 모두 지운 상태 → 알림 없음.
- 원본 그대로(다시 쓰지 않음) → `notices` 빈 배열, `detail` 은 0·0·`[]`.
- 지운 내용: 위 사례 가운데 쪽3 삭제·쪽3과 8 삭제·끼워 넣은 쪽 삭제 각각에서 `appearsAnywhere` 로 지운 쪽의 `marks`·`imageBytes` 가 나오지 않는다(책갈피·링크·양식·구조 정보가 지운 쪽을 붙들고 있지 않다).
- `noticeText`: 여섯 새 알림의 문구를 글자 그대로(개수 3·2, 이름 하나·둘). 기존 세 알림은 전과 같은 문자열.

**로딩 상태:** 해당 없음(화면 없음).

- [ ] Step 1: 테스트를 쓴다(표의 줄마다 테스트 하나 이상) → RED 확인.
- [ ] Step 2: `build-context.ts` → `build-outline.ts` → `build-links.ts` → `build-dests.ts` → `build-forms.ts` → `build-structure.ts` → `build.ts` 연결·알림 → `download-text.ts` 순으로 구현 → GREEN. typecheck·build.
- [ ] Step 3: `npm run verify` 를 한 번 돌려 1단계 화소 기준이 유지되는지 확인한다(원본 그대로 + `forceRewrite` 에서는 이 과제의 정리가 아무것도 지우지 않아야 한다 — 표본 가운데 알림이 새로 생긴 문서가 있으면 이름과 알림을 보고한다).
- [ ] Step 4: 커밋 → 커밋만 꺼낸 사본에서 확인.

---

### Task 8: 앱 상태 — 여러 원본, 선택, 편집 리듀서, 원본 놓기

먼저 읽는다(전부): `src/app/app-store.ts`, `app-reduce.ts`, `edit-reduce.ts`, `find-reduce.ts`, `open-flow.ts`, `open-finish.ts`, `wire-app.ts`, `status-text.ts`, `src/ui/useStatusAnnouncement.ts`, `src/ui/LiveStatus.tsx`, 그리고 이 파일들의 테스트. 과제 3·4가 만든 `src/core/page-ops.ts`·`edit-record.ts`·`source-usage.ts`·`selection.ts`·`after-edit.ts`, `src/app/edit-text.ts`.

**Files:**
- Modify: `src/app/app-store.ts`, `app-reduce.ts`, `edit-reduce.ts`, `open-flow.ts`, `open-finish.ts`, `wire-app.ts`, `status-text.ts`
- Create: `src/app/source-release.ts`, `src/app/doc-access.ts`
- Modify(기계적 치환만): `doc.pdf`·`doc.pages`·`doc.original`·`doc.pages.length` 를 쓰는 화면 코드 — `src/ui/DocumentWorkspace.tsx`, `src/ui/Editor.tsx`, `src/App.tsx`, `src/app/download.ts` 등(`npm run typecheck` 가 알려 준다)
- Test: 위 `src/app` 파일들의 `*.test.ts`

**Interfaces:**
- Consumes: `OpenDocument`·`AppState`·`AppAction`·`EditAction`·`initialAppState`·`createAppStore`(`app-store.ts`), `reduceEdit`·`EDIT_TYPES`·`isEditAction`(`edit-reduce.ts`), `reduceFind`(`find-reduce.ts`, `find-retry` 동작), `commit`·`undo`·`redo`(`src/core/history.ts`), `afterEdit`(`after-edit.ts`), `Selection` 과 그 함수들(`selection.ts`), `editToastText`(`edit-text.ts`), `editRecordOf`(`edit-record.ts`), `sourcesInHistory`(`source-usage.ts`), `EngineClient.dropSource`(과제 5), `ViewerPort`(`open-flow.ts`), `PageInfo`(`src/engine/open.ts`).
- Produces (새로 만들거나 바꾼다):
```ts
// app-store.ts
export interface LoadedSource {
  readonly id: SourceId;
  readonly name: string;
  readonly pdf: PDFDocumentProxy;
  readonly pages: PageInfo[];
  readonly original: Blob;
  /** 엔진이 본 암호·제한(끼워 넣은 문서의 안내용). 바탕 문서는 diagnosis 를 쓴다 */
  readonly encrypted: boolean;
  readonly largeImagePages: number[] | null;
}
export interface OpenDocument {
  name: string; sourceId: SourceId;                       // 바탕 문서
  sources: ReadonlyMap<SourceId, LoadedSource>;           // 바탕 문서 포함
  pagesEstimated: boolean; history: History<DocState>; diagnosis: /* 기존 */; viewOnly: ViewOnlyReason | null;
}
export interface EditNotice { readonly seq: number; readonly text: string; readonly undoable: boolean }
export interface EditScroll { readonly seq: number; readonly keep: PageId | null; readonly goTo: number }
// AppState 에 추가: selection: Selection; editNotice: EditNotice | null; editScroll: EditScroll | null
// AppAction 에 추가:
//   { type: "select"; mode: "only" | "toggle" | "range"; id: PageId; fallbackAnchor?: PageId }
//   { type: "select-all" } | { type: "select-clear" }
//   { type: "edit-notice-dismiss"; seq: number }
//   { type: "sources-released"; ids: readonly SourceId[] }
//   (원본을 더하는 동작 "insert-commit" 은 과제 12가 만든다 — 원본 등록과 커밋을 한 번에 한다)

// doc-access.ts
export function baseSource(doc: OpenDocument): LoadedSource;
export function pageCountOf(doc: OpenDocument): number;          // history.present.order.length
export function currentPageId(state: AppState): PageId | undefined;

// source-release.ts
export interface ReleaseDeps { closePdf(pdf: PDFDocumentProxy): void; dropSource(id: SourceId): Promise<void> }
/** 상태가 바뀔 때마다 부른다: 이력이 더는 가리키지 않는 끼워 넣은 원본을 놓는다 */
export function watchSourceRelease(store: AppStore, deps: ReleaseDeps): () => void;
```
기존 `OpenDocument.pdf`·`pages`·`original` 은 없앤다(바탕 문서의 것은 `baseSource(doc)` 로 읽는다).

**동작 규칙:**
1. 문서를 열면 `sources` 에 바탕 문서 하나가 들어가고 `selection` 은 비어 있다. 문서를 닫거나 다른 문서를 열면 `selection`·`editNotice`·`editScroll` 을 처음 값으로 돌린다.
2. (스펙 3) 선택은 이력에 넣지 않는다 — `selection` 은 `AppState` 의 화면 상태다. `select` 는 `selection.ts` 의 함수를 그대로 부른다(`range` 의 `fallbackAnchor` 가 없으면 지금 쪽). 문서가 없으면 무시.
3. `commit { next }`: 기존 거절 조건(보기 전용) 유지. `next === history.present` 면 아무것도 바꾸지 않는다(같은 `AppState` 객체). 받아들이면 —
   - `afterEdit({ before: 이전 present, after: next, direction: "do", currentId })` 로 새 선택(`ids` = 결과, `anchor` = 첫 쪽 또는 null)과 갈 곳을 구한다.
   - `view.currentPage` = `keep` 이 있으면 새 순서에서 그 쪽의 자리, 없으면 `goTo`.
   - `editScroll` = `{ seq: 이전 seq + 1, keep, goTo }`.
   - `editNotice` = `{ seq: +1, text: editToastText(editRecordOf(next), 끼워 넣기면 그 원본 이름), undoable: true }`. 기록표가 없는 상태면 `editNotice` 는 null.
   - 찾기 막대가 열려 있으면 같은 검색어로 다시 찾게 한다(스펙 4.2): `reduceFind(find, { type: "find-retry" })`.
4. `undo`·`redo`: 이력이 실제로 움직였을 때만 — `afterEdit` 를 `direction: "undo"`(before = 되돌리기 전 present, after = 되돌린 뒤 present) / `"redo"` 로 부르고 3번과 같이 선택·지금 쪽·`editScroll`·찾기를 고친다. `editNotice` = `{ text: "실행 취소했습니다" | "다시 실행했습니다", undoable: false }`.
5. `edit-notice-dismiss { seq }`: `editNotice.seq` 와 같을 때만 null 로(늦게 온 타이머가 새 알림을 지우지 않게).
6. `go-to-page` 등 쪽 수로 자르는 모든 곳은 `pageCountOf(doc)` 를 쓴다(지금은 `doc.pages.length` — 원본 쪽 수라서 편집 뒤 틀린다).
7. `sources-released`: 그 번호들을 `sources` 에서 뺀다(바탕 번호는 무시). 이 과제의 시험에서 끼워 넣은 원본이 든 상태는 테스트가 `OpenDocument` 를 직접 꾸며 만든다(원본을 더하는 동작은 과제 12).
8. (스펙 3 원본 놓기) `watchSourceRelease`: 상태가 바뀔 때마다 `sourcesInHistory(doc.history)` 를 구해, `doc.sources` 에 있지만 이력이 가리키지 않는 **끼워 넣은** 원본을 놓는다 — `closePdf(source.pdf)`, `dropSource(id)`(실패는 삼키고 진행), 그리고 `sources-released` 를 dispatch. 바탕 문서는 놓지 않는다. 같은 원본을 두 번 놓지 않는다. 끼워 넣는 중이라 아직 이력에 커밋되지 않은 원본은 `sources` 에 없으므로 영향이 없다(과제 12의 `insert-commit` 이 원본 등록과 커밋을 한 번의 상태 변화로 한다 — "이력이 가리키지 않는 원본이 `sources` 에 있는 순간"을 만들지 않는다).
9. 문서를 닫을 때(`open-flow.ts` 의 `release`·`abandon` 길) `sources` 의 **모든** PDF.js 문서를 닫는다(지금은 하나만 닫는다).
10. 엔진 재열기용 `reload(sourceId)`(`wire-app.ts` 가 `createEngineClient` 에 넘기는 것): 그 번호가 열린 문서의 `sources` 에 있으면 그 `original`(Blob)을 새로 읽은 `ArrayBuffer`. 없으면 지금처럼 `flow.reload(sourceId)`(여는 중인 문서). 둘 다 아니면 거절.
11. 상태 알림(읽어 주기): `editNotice` 가 새로 생기면 기존 상태 알림 길(`status-text.ts`·`useStatusAnnouncement`)로 그 문구를 한 번 읽는다. 같은 `seq` 를 두 번 읽지 않는다.
12. `EDIT_TYPES`·`isEditAction` 의 `satisfies` 지킴이는 새 동작 종류까지 맞춘다(새 동작을 편집 리듀서가 맡을지 앱 리듀서가 맡을지는 기존 나눔을 따른다: 이력을 바꾸는 것만 편집 리듀서).

**시험 사례** (가짜 문서: 원본 `a` 5쪽, `currentPage` 2):
- `commit`(`deletePages(present, ["a:1","a:3"])`) → `selection` 비어 있음, `view.currentPage === 1`(보던 `a:2` 의 새 자리), `editScroll` `{ keep: "a:2" }`·seq 1, `editNotice.text === "쪽 2개를 삭제했습니다"`·`undoable` 참.
- 보던 쪽을 지움(`["a:2"]`) → `view.currentPage === 2`(다음 쪽 `a:3` 의 새 자리), `editScroll.keep === null`.
- `commit`(같은 present) → 상태 객체가 그대로(`===`).
- 보기 전용 문서에서 `commit` → 거절(기존 시험 유지).
- `undo`(삭제를 되돌림) → `selection.ids` 가 `{a:1, a:3}`, `view.currentPage === 1`, `editNotice` `{ text: "실행 취소했습니다", undoable: false }`. 이력이 비어 있을 때 `undo` → 상태 그대로.
- `redo` → 빈 선택, 지금 쪽 규칙대로.
- 회전 `commit` → `selection` 이 돌린 쪽, `view.currentPage` 그대로.
- 찾기가 열려 있고 검색어가 있는 상태에서 `commit` → `find.run` 이 1 올라가고 `status === "searching"`, 결과가 비워짐. 찾기가 닫혀 있으면 `find` 그대로.
- `select only "a:3"` → `{a:3}`. `toggle "a:1"` → `{a:1,a:3}`. `range "a:4"`(anchor `a:1`) → `{a:1..a:4}`. `select-all` → 5개. `select-clear` → 0개. 문서 없을 때 `select` → 상태 그대로.
- `edit-notice-dismiss` 에 옛 seq → 그대로. 지금 seq → null.
- `go-to-page` 9 를 쪽 3장 남은 문서에 → 자리 2 로 잘림(원본 쪽 수 5 가 아니라 지금 3).
- 새 문서를 열면 `selection`·`editNotice`·`editScroll` 이 처음 값.
- `watchSourceRelease`: `b` 를 끼워 넣어 커밋 → 놓지 않음. 실행 취소 → 놓지 않음(future 가 가리킨다). 이어서 다른 편집 커밋(future 버려짐) → `closePdf` 1번·`dropSource("b")` 1번·`sources` 에서 `b` 빠짐. 한 번 더 상태가 바뀌어도 다시 부르지 않는다. `dropSource` 가 거절해도 예외가 새지 않고 `sources-released` 는 나간다.
- 이력 상한: 끼워 넣기 뒤 그 쪽을 지우고 편집 200번을 더 커밋 → `b` 가 놓인다(past 에서 밀려남).
- `reload("b")`(sources 에 있음) → `original.arrayBuffer()` 로 얻은 바이트, 부를 때마다 새 버퍼. `reload("없는것")` → 거절.
- 문서 닫기 → 원본 둘의 PDF.js 문서가 둘 다 닫힌다.

**브라우저에서 확인할 것** (이 과제는 화면 동작을 바꾸지 않는다 — 되돌아감 확인):
- 문서 열기·쪽 이동·확대·찾기·글자 선택·내려받기(원본 그대로)가 전과 같다. 콘솔 오류 0.

**로딩 상태:** 새 표시 없음(상태 모양만 바뀐다).

- [ ] Step 1: 테스트를 쓴다 → RED 확인.
- [ ] Step 2: `app-store.ts`·`doc-access.ts` → `edit-reduce.ts`·`app-reduce.ts` → `open-flow.ts`·`open-finish.ts`·`wire-app.ts` → `source-release.ts` 순으로 구현. 화면 코드는 `baseSource(doc)`·`pageCountOf(doc)` 로 기계적으로만 바꾼다.
- [ ] Step 3: `npm test`·typecheck·build GREEN. 브라우저 확인.
- [ ] Step 4: 커밋 → 커밋만 꺼낸 사본에서 확인.

---

### Task 9: 화면 기반 — 쪽 주소를 `PageId` 로, 여러 원본에서 회전해 그리기, 큰 그림 상한

화면 코드에서 "쪽 번호 = 원본 쪽 번호"를 전제한 곳을 모두 고친다. 이 과제가 끝나면 상태의 순서·회전·끼워 넣은 쪽·빈 쪽이 화면에 그대로 보인다(편집 버튼은 과제 10부터).

먼저 읽는다(전부): `src/core/render-plan.ts`, `thumb-plan.ts`, `page-layout.ts`, `text-layer-plan.ts`, `src/viewer/render-slots.ts`, `page-renderer.ts`, `thumbnail-renderer.ts`, `render-page.ts`, `text-layer.ts`, `page-text-cache.ts`, `find-search.ts`, `load-document.ts`, `pdfjs-setup.ts`, `src/ui/DocumentWorkspace.tsx`, `DocumentPane.tsx`, `PageView.tsx`, `ThumbnailPanel.tsx`, `ThumbnailItem.tsx`, `usePageGeometries.ts`, `usePageRenderer.ts`, `useThumbnailRenderer.ts`, `useFindSearch.ts`, `useTextLayer.ts`, `usePageFinds.ts`, `useFindHighlights.ts`, `useSelectionPages.ts`, `src/viewer/text-copy.ts`, `src/app/diagnosis-messages.ts`. 설치본에서 확인한다: `node_modules/pdfjs-dist/types/src/display/api.d.ts` 의 `GetViewportParameters`(`rotation` 의 뜻과 기본값), `PDFPageProxy.rotate`, `DocumentInitParameters.maxImageSize`, `getTextContent` 가 viewport 를 받지 않는다는 것.

**고칠 곳 목록(이 계획을 쓰며 찾은 것 — 구현자는 `grep` 으로 빠진 곳이 없는지 다시 찾는다: `getPage(`, `pageIndex`, `data-page-index`, `renderer.view(`, `geo.pages[`, `.numPages`):**
- `src/ui/DocumentWorkspace.tsx`: `thumbEntries`(`pages[id].sourceIndex` 를 쪽 번호로 씀), `usePageGeometries(pdf, pages, pagesEstimated)`, `useFindSearch({ pdf, pageCount, … })`.
- `src/ui/DocumentPane.tsx`: `PageView` 의 `key={i}`·`index={i}`, 번호로 주소를 잡는 그리기 요청, `geo.pages[i]`.
- `src/ui/PageView.tsx`: `renderer.view(index)`, `useTextLayer({ pdf, index, … })`, `useFindHighlights(index, …)`, `data-page-index`.
- `src/ui/ThumbnailPanel.tsx`·`ThumbnailItem.tsx`: `geo.pages[entry.page]`, `renderer.view(page)`, 쪽 번호 → 자리 지도.
- `src/ui/usePageGeometries.ts`, `src/ui/useFindSearch.ts`, `src/viewer/find-search.ts`, `src/viewer/page-text-cache.ts`(`pdf.getPage(page + 1)`), `src/viewer/text-layer.ts`(`openPage`), `src/viewer/render-page.ts`(`getPage`·`getViewport({ scale })` — 회전 없음), `src/viewer/load-document.ts`(`pageGeometry`).
- `src/viewer/render-slots.ts`·`page-renderer.ts`·`thumbnail-renderer.ts`: PDF.js 문서 하나, 수로 된 쪽 키.
- `src/core/render-plan.ts`·`thumb-plan.ts`: 수로 된 쪽 키(`planThumbnails` 는 슬롯을 `a[0] - b[0]` 로 정렬한다).
- `src/ui/useSelectionPages.ts`·`src/viewer/text-copy.ts`: `[data-page-index]` — 이것은 **자리**로 유지한다(글자 선택은 화면 순서를 따른다).
- 찾기 상태의 `Match.page`: **자리**로 유지한다(편집하면 찾기를 다시 하므로 — 과제 8).

**Files:**
- Create: `src/core/view-pages.ts`, `src/ui/BlankPageView.tsx`, `src/ui/LargeImageNote.tsx`, `src/ui/useViewPages.ts`
- Modify: 위 목록의 파일들, `src/core/limits.ts`(이미 `MAX_IMAGE_PIXELS` 가 있다 — 과제 5), `src/app/diagnosis-messages.ts`
- Test: `src/core/view-pages.test.ts`, `src/core/render-plan.test.ts`, `src/core/thumb-plan.test.ts`, `src/viewer/` 의 기존 테스트들(가짜 `RenderDeps` 로 도는 것)에 사례를 더한다

**Interfaces:**
- Consumes: `DocState`·`PageId`·`SourceId`(`doc-state.ts`), `PageGeometry`·`Rotation`·`normalizeRotation`(`coords.ts`), `LoadedSource`·`OpenDocument`·`EditScroll`(`app-store.ts`, 과제 8), `baseSource`(`doc-access.ts`), `scrollKeepingAnchor`·`scrollTopForPage`·`layoutPages`(`page-layout.ts`), `MAX_IMAGE_PIXELS`(`limits.ts`), `SlotState`·`renderKey`·`planRenders`(`render-plan.ts`), `planThumbnails`·`pagesToEvict`(`thumb-plan.ts`), `RenderDeps`·`createRenderSlots`·`createPageRenderer`·`createThumbnailRenderer`·`renderPage`·`renderPageTextLayer`·`createPageTextCache`·`runSearch`·`SearchDeps`.
- Produces (새로 만들거나 바꾼다):
```ts
// core/view-pages.ts
export interface ViewPage {
  readonly id: PageId;
  readonly kind: "source" | "blank";
  readonly source: SourceId | null;      // 빈 쪽은 null
  readonly sourceIndex: number;          // 빈 쪽은 -1
  /** getViewport 에 넘길 절대 회전: (원본 회전 + 더한 회전) mod 360. 빈 쪽은 더한 회전 */
  readonly drawRotation: Rotation;
  /** 화면에 놓을 크기: box·userUnit 은 원본 것, rotation 은 drawRotation */
  readonly geometry: PageGeometry;
}
export function viewPages(state: DocState, geometryOf: (source: SourceId, index: number) => PageGeometry | undefined): ViewPage[];
/** 이 쪽의 보이는 크기(pt, userUnit 과 회전 반영) — 빈 쪽을 같은 크기로 만들 때 쓴다 */
export function visibleSizePt(page: ViewPage): { width: number; height: number };
/** 쪽 글자 캐시의 키(회전 없음) */
export function textKey(page: ViewPage): string | null;   // 빈 쪽은 null

// core/render-plan.ts
export function renderKey(scale: number, dpr: number, rotation: Rotation): string;   // `${scale}@${dpr}@${rotation}`
// planRenders·ThumbPlanInput·EvictInput 의 쪽 주소 타입: number → PageId

// viewer
export interface DrawSource { readonly pdf: PDFDocumentProxy; readonly pageIndex: number; readonly rotation: Rotation }
// RenderDeps.render(src: DrawSource, canvas, scale, dpr)
// createRenderSlots(resolve: (id: PageId) => DrawSource | null, deps, hooks) — 그 쪽을 그릴 수 없으면(빈 쪽·놓인 원본) null
// createPageRenderer(resolve, deps, options), createThumbnailRenderer(resolve, deps, options)
// PageRenderer·ThumbnailRenderer 에 forget(ids: readonly PageId[]): void 추가 — 그 쪽들의 그림·진행 중인 그리기를 버린다
// renderPage(src: DrawSource, canvas, scale, dpr), renderPageTextLayer(src: DrawSource, container, scale, signal?)
// createPageTextCache(resolve: (source: SourceId) => PDFDocumentProxy | null, options) → get(source, index)
```
찾을 수 없는 지도 조회를 줄이기 위해 `useViewPages(doc)`(새 훅)가 `history.present` 가 같으면 같은 `ViewPage[]` 를 돌려준다(상태 객체로 기억).

**동작 규칙:**
1. (스펙 4.2) 각 쪽은 자기 원본의 PDF.js 문서에서 "원본 회전 + 더한 회전"으로 그린다. `page.getViewport({ scale, rotation: drawRotation })`. 글자층도 같은 viewport 를 쓴다(회전한 쪽에서 글자 선택·찾기 강조가 글자 위에 놓인다).
2. (스펙 4.2 캐시 키) 그림·썸네일 슬롯의 주소는 `PageId`, 슬롯의 그림 키는 `renderKey(scale, dpr, drawRotation)`. 순서만 바뀐 쪽은 슬롯·그림을 그대로 쓴다(다시 그리지 않는다). 회전이 바뀐 쪽은 **옛 그림을 바로 버리고**(늘려 보여 주지 않는다) 스켈레톤으로 돌아가 다시 그린다. 배율이 바뀔 때의 기존 동작(옛 그림을 새 그림이 올 때까지 보여 줌)은 그대로다.
3. 그리기 도구(`PageRenderer`·`ThumbnailRenderer`)는 **문서가 바뀔 때만** 새로 만든다. 편집으로 순서·쪽 수가 바뀌어도 그대로 두고 요청(`wanted`·`visible`)만 새 `PageId` 목록으로 보낸다.
4. 상태에서 사라진 쪽(삭제, 실행 취소된 끼워 넣기)의 슬롯은 다음 요청에서 `wanted` 에 없으므로 기존 규칙대로 버려진다. 원본을 놓을 때(과제 8의 `watchSourceRelease` 가 PDF.js 문서를 닫기 **전에**) 그 원본의 쪽 전부를 `forget` 한다 — 닫힌 문서에 그리기 요청이 가지 않게. 이를 위해 놓기 순서를 "화면에 알림(`sources-released`) → 그리기 도구가 `forget` → 문서 닫기"로 맞춘다(구현 방법: `ReleaseDeps.closePdf` 를 다음 매크로태스크로 미루거나, 화면이 `sources` 에서 빠진 원본을 보고 `forget` 한 뒤 닫기를 부른다 — 어느 쪽이든 "닫힌 문서에 `getPage` 를 부르지 않는다"를 가짜 문서로 시험한다).
5. 쪽 크기: 원본 쪽은 그 원본의 `LoadedSource.pages[sourceIndex]`(바탕 문서가 보기 전용이라 어림 크기일 때는 기존 `usePageGeometries` 의 "실제 크기로 바뀜" 길을 그대로 쓴다 — 보기 전용 문서는 편집할 수 없어 순서가 늘 원본 그대로다)에 `rotation = drawRotation`. 빈 쪽은 `box [0, 0, width, height]`·`userUnit 1`·`rotation = 더한 회전`. 크기를 알 수 없으면 기존 `FALLBACK_GEOMETRY` 규칙.
6. 빈 쪽은 그리기 도구에 요청하지 않는다. 문서 영역에서는 흰 쪽 상자(`BlankPageView`: 다른 쪽과 같은 그림자·테두리, 이름표 `"7쪽, 빈 쪽"`), 썸네일에서도 흰 상자다. 글자층·찾기 대상이 아니다.
7. 화면의 반복 키: `PageView`·썸네일 항목의 React `key` 는 `PageId`. `data-page-index` 와 찾기의 `Match.page` 는 **지금 자리**(0부터).
8. (스펙 4.2 찾기) 쪽 글자 캐시의 키는 원본 + 원본 쪽 번호(`textKey`). 편집 뒤 다시 찾을 때 이미 읽은 쪽은 캐시에서 나온다. 검색은 자리 순서(`searchOrder`)로 돌고, 자리 → `ViewPage` → 그 원본 문서의 `getPage(sourceIndex + 1)`. 빈 쪽은 "글자 없음"으로 바로 답한다. 캐시 한도(`MAX_CACHE_CHARS`)는 원본을 합쳐 하나로 센다. 놓인 원본의 캐시 항목은 지운다.
9. (스펙 4.2 스크롤) `AppState.editScroll` 의 `seq` 가 바뀌면 `DocumentPane` 이 배치를 새로 계산한 **같은 레이아웃 단계(useLayoutEffect)** 에서 스크롤을 맞춘다: `keep` 이 있으면 `scrollKeepingAnchor({ before: 이전 배치, after: 새 배치, scrollTop, fromIndex: 이전 순서에서 keep 의 자리, toIndex: 새 순서에서의 자리 })`, 없으면 `scrollTopForPage(새 배치, goTo)`. 이 스크롤은 사용자가 움직인 것이 아니다(찾기의 `find-user-scroll` 을 내지 않는다). 기존 `keepScrollOnRelayout`(쪽 수가 같을 때의 어림 → 실제 크기 보정)과 겹치지 않게, 편집으로 인한 배치 변화에서는 이 규칙만 쓴다.
10. (스펙 4.2) 편집이 반영될 때(`editScroll.seq` 변화) 문서의 글자 선택을 푼다(`getSelection().removeAllRanges()` — 문서 영역 안의 선택일 때만).
11. 썸네일 패널: 현재 쪽 따라가기·보이는 범위·버리기 거리(`positionOf`)는 자리 기준으로 유지한다. 3,000쪽에서 편집 한 번에 썸네일 항목 전체를 다시 만들지 않도록 항목 컴포넌트는 `PageId` 키와 얕은 props 비교(`memo`)를 쓴다.
12. (스펙 5.5, F16) `loadForDisplay` 의 `getDocument` 에 `maxImageSize: MAX_IMAGE_PIXELS` 를 넘긴다. 그 원본의 `largeImagePages` 에 든 쪽에는 쪽 상자 위쪽에 작은 알림(`LargeImageNote`)을 붙인다: `"이 쪽의 아주 큰 그림은 화면에 그리지 않았습니다. 파일에는 그대로 있습니다."` 쪽 크기·배치를 바꾸지 않는다(쪽 위에 겹쳐 놓는다). `largeImagePages === null`(세지 못함)인 바탕 문서에는 문서 안내(`noticesFor`)에 정보 한 줄: `"아주 큰 그림이 있으면 화면에서 그 자리가 비어 보일 수 있습니다(이 문서는 확인하지 못했습니다)."`. 엔진이 열지 못한 보기 전용 문서는 알 수 없다 — 안내를 붙이지 않고 과제 16 문서의 한계에 적는다.

**시험 사례:**
- `viewPages`: 원본 `a`(쪽0: 300×400·회전 0, 쪽1: 400×300·회전 90)에서 순서 `[a:1, a:0]`, `a:0` 더한 회전 90 → `[{ id: "a:1", drawRotation: 90, geometry.rotation: 90 }, { id: "a:0", drawRotation: 90 }]`. 쪽1 을 +270 → `drawRotation 0`.
- `viewPages`: 빈 쪽(300×400, 더한 회전 90) → `kind "blank"`, `source null`, `geometry.box [0,0,300,400]`·`rotation 90`. `geometryOf` 가 undefined → `FALLBACK_GEOMETRY` 의 box 에 `drawRotation` = 더한 회전.
- `visibleSizePt`: 300×400·userUnit 2·회전 90 → `{ width: 800, height: 600 }`. 회전 0 → `{ 600, 800 }`.
- `textKey`: 원본 쪽 → `"a:1"`(회전이 달라도 같다). 빈 쪽 → null.
- `renderKey(1.5, 2, 90)` → `"1.5@2@90"`. 회전만 다르면 다른 키.
- `planRenders`·`planThumbnails`·`pagesToEvict`: 기존 사례를 `PageId` 문자열 주소로 옮겨 같은 결과. `planThumbnails` 가 진행 중인 슬롯을 볼 때 주소의 글자 순서가 아니라 넘겨받은 순서에 기대지 않는다(취소 목록이 입력 순서와 무관하게 같은 집합).
- 그리기 도구(가짜 `RenderDeps`): 쪽 `x`·`y` 를 그린 뒤 `wanted` 순서를 `[y, x]` 로 바꿔 요청 → `render` 가 더 불리지 않는다. `x` 의 회전을 바꿔 요청(키가 달라짐) → `x` 만 다시 `render`, 그 사이 `view("x")` 는 그림 없음(스켈레톤 상태). `resolve` 가 null 인 쪽 → `render` 가 불리지 않고 실패로 세지 않는다.
- `forget(["x"])` → `x` 의 캔버스가 `releaseCanvas` 로 돌아가고 진행 중이면 취소. 그 뒤 `resolve("x")` 가 가리키던 문서에 `getPage` 가 불리지 않는다.
- `render` 에 넘어온 `DrawSource.rotation` 이 `ViewPage.drawRotation` 과 같다(가짜로 인자 확인).
- 쪽 글자 캐시: `get("a", 1)` 두 번 → 문서에서 한 번만 읽는다. 원본 `a`·`b` 가 따로 읽힌다. 놓인 원본의 항목이 지워진다.
- 찾기(가짜 `SearchDeps`): 순서 `[a:2, blank-1, b:0]` 에서 자리 1(빈 쪽)은 `hasText: false`·일치 없음, 자리 2 는 원본 `b` 쪽0 의 글자에서 찾는다. 결과의 `Match.page` 는 자리.

**브라우저에서 확인할 것** (개발 서버 5183. 아직 편집 버튼이 없으므로 여기서는 되돌아감만 본다 — 순서·회전이 바뀐 화면은 과제 10에서 본다):
- fixture 와 `samples/public/` 의 큰 문서 하나(777쪽)를 열어 스크롤·확대·썸네일·쪽 이동·찾기·글자 선택·복사가 1단계와 같다. 콘솔 오류 0.
- 회전이 있는 문서(원본 `/Rotate 90` 쪽이 있는 표본이나 과제 6의 `richDoc` 결과를 임시 폴더에 써서)를 열면 쪽이 바르게 서 있고 글자 선택이 글자 위에 놓인다.
- 사전 검증 ⑦에서 상한을 넘는 표본이 있었다면 그 문서의 그 쪽에 알림이 보인다(없었다면 "해당 표본 없음"으로 적는다).

**로딩 상태:** 회전이 바뀐 쪽 → 스켈레톤(기존 `PageSkeleton`. 자리가 비고 골격을 안다 — 같은 크기의 쪽 상자). 순서만 바뀐 쪽 → 표시 없음(이미 그림이 있다). 빈 쪽 → 기다림 없음(즉시 흰 상자). 그 밖의 기존 표시는 그대로.

- [ ] Step 1: `view-pages.test.ts` 와 `render-plan`·`thumb-plan`·그리기 도구·글자 캐시·찾기의 새 사례를 쓴다 → RED 확인.
- [ ] Step 2: `core` → `viewer` → `ui` 순으로 고친다. 고친 곳마다 위 "고칠 곳 목록"에 표시하고, `grep` 으로 남은 전제가 없는지 확인한 결과를 보고에 적는다.
- [ ] Step 3: `npm test`·typecheck·build GREEN. 브라우저 확인.
- [ ] Step 4: 커밋 → 커밋만 꺼낸 사본에서 확인.

---

### Task 10: 썸네일 선택, 작업 줄(회전·삭제), 편집 알림, 단축키

먼저 읽는다(전부): `src/ui/ThumbnailPanel.tsx`, `ThumbnailItem.tsx`, `useThumbKeys.ts`, `Toolbar.tsx`, `toolbar-button.ts`, `useRovingToolbar.ts`, `Editor.tsx`, `edit-actions.ts`, `useEditActions.ts`, `edit-icons.tsx`, `useShortcuts.ts`, `text-entry.ts`, `src/app/shortcuts.ts`, `src/core/page-nav.ts`(`thumbKeyTarget`), 과제 4의 `src/core/selection.ts`·`src/app/edit-text.ts`, 과제 8의 `src/app/app-store.ts`·`doc-access.ts`. 그리고 썸네일·도구 모음의 CSS 와 `src/styles/tokens.css`.

**Files:**
- Create: `src/app/page-edit.ts`, `src/ui/PageActionBar.tsx`(+ CSS), `src/ui/EditToast.tsx`(+ CSS), `src/ui/usePageEdit.ts`
- Modify: `src/ui/ThumbnailPanel.tsx`, `ThumbnailItem.tsx`, `useThumbKeys.ts`, `Editor.tsx`, `DocumentWorkspace.tsx`, `edit-icons.tsx`, `src/app/shortcuts.ts`, `src/ui/useShortcuts.ts`(또는 단축키를 동작에 잇는 곳), `src/app/wire-app.ts`
- Test: `src/app/page-edit.test.ts`, `src/app/shortcuts.test.ts`, `src/core/page-nav.test.ts`(키 규칙을 순수 함수로 뺀 경우)

**Interfaces:**
- Consumes: `AppStore`·`AppState`(`app-store.ts`), `currentPageId`·`pageCountOf`(`doc-access.ts`), `rotatePages`·`deletePages`(`src/core/page-ops.ts`), `actionTargets`·`orderedSelection`(`selection.ts`), `actionLabel`·`VIEW_ONLY_EDIT_REASON`·`DELETE_ALL_REASON`(`edit-text.ts`), `toolbarButtonProps({ disabled, onPress })`, `useRovingToolbar`, `ShortcutAction`·`SHORTCUTS`·`matchShortcut`·`shortcutHint`·`worksInTextEntry`(`shortcuts.ts`), `EditNotice`(`app-store.ts`).
- Produces (새로 만든다):
```ts
// app/page-edit.ts
export interface PageActionState { readonly label: string; readonly blocked: string | null }   // blocked = 막힌 이유(없으면 null)
export interface PageEdit {
  /** 작업 줄 버튼의 이름표와 막힘 */
  describe(kind: PageActionKind): PageActionState;
  rotate(by: 90 | -90, targets?: readonly PageId[]): void;
  remove(targets?: readonly PageId[]): void;
}
export function createPageEdit(store: AppStore): PageEdit;
/** 썸네일 패널의 키 동작 대상: 선택이 있으면 선택, 없으면 포커스가 놓인 쪽 */
export function panelTargets(state: AppState, focusedId: PageId | undefined): PageId[];

// app/shortcuts.ts — ShortcutAction 에 "rotate-left" | "rotate-right" 추가
// ui
export const EDIT_TOAST_MS = 6000;
```

**동작 규칙:**
1. (스펙 4.1 선택 — 마우스) 썸네일 클릭 = 그 쪽만 선택 + 그 쪽으로 이동(1단계의 이동 유지). Ctrl+클릭(macOS 는 ⌘+클릭) = 선택에 더하거나 빼기(이동하지 않는다). Shift+클릭 = 범위 선택(anchor 가 없으면 지금 쪽부터, 이동하지 않는다). 오른쪽 클릭은 가로채지 않는다(스펙 2.2).
2. (스펙 4.1 선택 — 키보드, 패널에 포커스가 있을 때) ↑↓·PageUp/Down·Home/End = 포커스만 이동(1단계. 선택은 바뀌지 않는다). Space = 포커스 쪽 선택 켜고 끄기(페이지 스크롤을 막는다). Shift+↑/↓ = 포커스를 옮기고 anchor 부터 새 포커스까지 범위 선택(anchor 가 없으면 옮기기 전 포커스가 anchor). Ctrl/⌘+A = 전부 선택(브라우저의 전체 선택을 막는다 — 패널에 포커스가 있을 때만). Enter = 1단계의 활성화(= 클릭과 같다).
3. (스펙 4.1 표시) 선택된 썸네일은 테두리 + 바탕색 + **체크 표시**(색이 아닌 표시, `aria-hidden` 인 장식. 선택 여부는 `aria-selected` 로 전한다). "지금 쪽" 표시(1단계)와 선택 표시는 함께 보여도 구분된다. 색은 `tokens.css` 의 토큰만 쓰고 글자·경계 대비는 WCAG 2.x(글자 4.5:1, 경계 3:1)를 지킨다.
4. (스펙 4.1 접근성) 목록은 `role="listbox"` + `aria-multiselectable="true"` + 이름표(`"쪽 목록"`), 항목은 `role="option"` + `aria-selected`(참/거짓 모두 적는다). 목록과 항목 사이에 낀 요소는 `role="presentation"`. 탭 멈춤은 지금처럼 하나(roving). 지금 쪽 표시(`aria-current="page"`)는 유지한다. 항목의 이름표는 `"3쪽"`(빈 쪽은 `"3쪽, 빈 쪽"`).
5. (스펙 4.1 작업 줄) 패널 **위**에 `role="toolbar"`(이름표 `"쪽 편집"`)를 둔다. 이 과제는 [왼쪽으로 회전] [오른쪽으로 회전] [삭제] 셋을 넣고, 과제 12·13·15가 뒤에 버튼을 더할 자리(구분선 포함: 회전·삭제 | 빈 쪽·끼워 넣기 | 추출·나누기)를 정해 둔다. 버튼은 아이콘 + `aria-label` + `title`(둘 다 `describe(kind).label`, 막혔으면 `"<이름표> — <이유>"`). `toolbarButtonProps` 와 `useRovingToolbar` 를 쓴다(`disabled` 속성 금지).
6. (스펙 4.1) 대상: 선택이 있으면 선택한 쪽 전부, 없으면 지금 보는 쪽. 이름표는 `actionLabel` 그대로("3쪽 삭제", "선택한 4쪽 삭제").
7. 막힘: 보기 전용 문서 → 셋 다 `VIEW_ONLY_EDIT_REASON`(스펙 4.2). 대상이 문서의 모든 쪽 → [삭제]만 `DELETE_ALL_REASON`(스펙 2.1). 막힌 버튼을 눌러도 아무 일도 일어나지 않고 포커스는 그대로다.
8. 회전·삭제는 `commit` 한 번이다(여러 장도 이력 한 칸 — 스펙 3). 연산이 같은 상태를 돌려주면 dispatch 하지 않는다.
9. (스펙 4.1 단축키) Delete·Backspace = 삭제 — **패널에 포커스가 있을 때만**. 대상은 `panelTargets`(선택이 있으면 선택, 없으면 포커스가 놓인 썸네일의 쪽 — 이 계획의 "스펙에 대한 질문" 3번). Ctrl/⌘+`[` = 왼쪽 회전, Ctrl/⌘+`]` = 오른쪽 회전: Shift·Alt 없이, 문서 어디에 포커스가 있든(입력란 안에서는 동작하지 않는다 — `worksInTextEntry` 거짓), 대화상자가 떠 있으면 동작하지 않는다(기존 `swallowsInDialog` 규칙). 대상은 6번. 패널에 포커스가 있으면 대상은 `panelTargets`. 실행 취소·다시 실행은 1단계 표 그대로.
10. (스펙 4.2 알림) `EditToast`: `AppState.editNotice` 가 있으면 화면 아래쪽(썸네일 패널과 문서 영역을 가리지 않는 자리, 쪽 배치를 밀지 않는다)에 한 줄 — 문구 + (`undoable` 이면) [실행 취소] 버튼. 다음 편집이 오면 새 알림으로 바뀌고, `EDIT_TOAST_MS`(6초) 뒤 `edit-notice-dismiss` 로 사라진다. 포인터가 올라가 있거나 포커스가 안에 있는 동안에는 시간을 세지 않는다. 사라져도 Ctrl/⌘+Z 는 된다. 읽어 주기는 과제 8의 상태 알림이 하므로 이 요소 자체는 라이브 영역이 아니다(두 번 읽지 않는다). `prefers-reduced-motion: reduce` 에서는 나타나고 사라지는 움직임을 끈다.
11. 포커스: 포커스가 놓인 썸네일을 지우면 편집 뒤 지금 쪽의 썸네일로 포커스를 옮긴다(포커스를 잃지 않는다). 작업 줄 버튼으로 지웠으면 포커스는 그 버튼에 남는다.
12. 보기 전용 문서에서도 선택은 된다(읽기 동작). 편집만 막힌다.

**시험 사례** (`page-edit.ts` — 가짜 스토어, 원본 5쪽·지금 쪽 자리 2):
- 선택 없음: `describe("delete")` → `{ label: "3쪽 삭제", blocked: null }`. `remove()` → `commit` 한 번, 순서에서 `a:2` 빠짐.
- 선택 `{a:0,a:4}`: `describe("rotate-right").label === "선택한 2쪽 오른쪽으로 회전"`. `rotate(90)` → 두 쪽 `rotation 90`, `commit` 한 번.
- 선택이 모든 쪽: `describe("delete").blocked === DELETE_ALL_REASON`, `remove()` → dispatch 없음. `describe("rotate-left").blocked === null`.
- 쪽이 하나뿐인 문서·선택 없음: `describe("delete").blocked === DELETE_ALL_REASON`.
- 보기 전용: 세 동작 모두 `blocked === VIEW_ONLY_EDIT_REASON`, `rotate`·`remove` → dispatch 없음.
- `panelTargets`: 선택 없음·포커스 `a:4` → `["a:4"]`. 선택 `{a:1}`·포커스 `a:4` → `["a:1"]`. 포커스 undefined·선택 없음 → `[]`.
- `matchShortcut`: `{ key: "[", ctrlKey: true }`(Windows/Linux)·`{ key: "[", metaKey: true }`(macOS) → `"rotate-left"`, `"]"` → `"rotate-right"`. Shift 가 눌리면 null. Alt 가 눌리면 null. `worksInTextEntry("rotate-left")` 거짓.
- 기존 단축키 사례는 그대로 통과한다.

**브라우저에서 확인할 것** (개발 서버 5183, Playwright 격리 컨텍스트. fixture 와 10쪽 이상 문서):
- 클릭·Ctrl/⌘+클릭·Shift+클릭으로 선택이 규칙대로 바뀌고 체크 표시가 보인다. 접근성 트리에 listbox·option·`aria-selected` 가 있다.
- 키보드만으로: Tab 으로 패널에 들어가 ↑↓, Space, Shift+↓ 세 번, Ctrl/⌘+A, Delete 가 규칙대로 된다. Tab 한 번으로 패널을 빠져나간다.
- [오른쪽으로 회전] → 그 쪽만 스켈레톤을 거쳐 돌아간 그림이 되고 다른 쪽은 깜빡이지 않는다. 썸네일도 돈다. 글자 선택이 돌아간 글자 위에 놓인다. Ctrl/⌘+`]` 도 같다. 찾기 입력란 안에서는 Ctrl/⌘+`]` 가 회전하지 않는다.
- [삭제] → 쪽이 사라지고 보던 쪽이 제자리에 있다. 보던 쪽을 지우면 다음 쪽이 보인다. 알림 "…삭제했습니다" + [실행 취소] 가 보이고 6초 뒤 사라진다. [실행 취소] → 쪽이 같은 자리에 돌아오고 선택된다.
- 모든 쪽을 선택하면 [삭제] 가 막히고 이름표에 이유가 있다. 마지막 한 장을 지울 수 없다.
- 찾기를 열어 둔 채 쪽을 지우면 결과 개수가 다시 계산된다.
- 편집 → 내려받기 → 결과 파일을 `pdfinfo`·`pdftotext` 로 확인해 화면의 쪽 차례·회전과 같다(엔진은 과제 6·7에서 끝났다).
- 보기 전용 문서(과제 2의 재현 입력)를 열면 세 버튼이 막히고 이유가 이름표에 있다.
- 화면 낭독(상태 알림): 편집 뒤 알림 문구가 라이브 영역에 한 번 들어간다(DOM 으로 확인).
- 3,000쪽 합성 문서에서 쪽 하나 삭제·회전이 눈에 띄는 멈춤 없이 된다(정식 측정은 과제 16).

**로딩 상태:** 회전 → 돌린 쪽·썸네일만 스켈레톤(자리가 비고 골격을 안다). 삭제·선택 → 기다림 없음(동기). 알림 줄은 로딩 표시가 아니다.

- [ ] Step 1: `page-edit.test.ts`·`shortcuts.test.ts` 사례를 쓴다 → RED 확인.
- [ ] Step 2: `page-edit.ts`·`shortcuts.ts` → `ThumbnailItem`·`ThumbnailPanel`·`useThumbKeys` → `PageActionBar` → `EditToast` → `Editor`/`DocumentWorkspace` 연결 순으로 구현.
- [ ] Step 3: `npm test`·typecheck·build GREEN. 브라우저 확인 목록을 모두 실행하고 결과(못 본 것 포함)를 보고에 적는다.
- [ ] Step 4: 커밋 → 커밋만 꺼낸 사본에서 확인.

---

### Task 11: 끌어 옮기기와 키보드로 옮기기

먼저 읽는다(전부): 과제 10이 고친 `src/ui/ThumbnailPanel.tsx`(썸네일의 자리·높이를 어떻게 계산하는지 — `useThumbVisibility`·`useStagedMount`·`RestSpacer`)·`ThumbnailItem.tsx`·`useThumbKeys.ts`, `src/app/page-edit.ts`, `src/core/page-ops.ts`(`movePages`), `src/core/selection.ts`, `src/app/edit-text.ts`, `src/ui/useFileDrop.ts`.

**Files:**
- Create: `src/core/drag-plan.ts`, `src/ui/useThumbDrag.ts`, `src/ui/DropLine.tsx`(+ CSS)
- Modify: `src/ui/ThumbnailPanel.tsx`, `ThumbnailItem.tsx`, `useThumbKeys.ts`, `src/app/page-edit.ts`
- Test: `src/core/drag-plan.test.ts`, `src/app/page-edit.test.ts`

**Interfaces:**
- Consumes: `movePages`(`page-ops.ts`), `Selection`·`orderedSelection`(`selection.ts`), `PageEdit`·`panelTargets`(`page-edit.ts`), `AppStore`.
- Produces (새로 만든다):
```ts
// core/drag-plan.ts
export const DRAG_START_PX = 4;                 // 이만큼 움직여야 끌기가 시작된다
export const AUTO_SCROLL_EDGE_PX = 48;          // 패널 위아래 끝에서 이 안쪽이면 저절로 스크롤
export const AUTO_SCROLL_MAX_PX = 24;           // 한 프레임에 스크롤하는 최대 px
export interface Span { readonly top: number; readonly height: number }
/** 끌 쪽: 누른 쪽이 선택 안에 있으면 선택 전부(문서 순서), 아니면 누른 쪽 하나 */
export function draggedPages(sel: Selection, order: readonly PageId[], pressed: PageId): PageId[];
/** 놓일 틈(0 = 맨 앞 … n = 맨 뒤). y 는 목록 내용 좌표. 항목의 가운데보다 위면 그 앞 틈 */
export function dropSlot(spans: readonly Span[], y: number): number;
/** 틈 → movePages 의 before (맨 뒤는 null) */
export function slotBefore(order: readonly PageId[], slot: number): PageId | null;
/** 그 틈에 놓아도 순서가 그대로인가 */
export function isNoopDrop(order: readonly PageId[], dragged: readonly PageId[], slot: number): boolean;
/** 한 프레임에 스크롤할 px(위는 음수, 필요 없으면 0). 끝에 가까울수록 빠르다 */
export function autoScrollStep(pointerY: number, viewTop: number, viewBottom: number): number;
export type KeyMove = "up" | "down" | "start" | "end";
/** 키보드 옮기기의 before. 옮길 수 없으면 undefined */
export function keyMoveBefore(order: readonly PageId[], ids: readonly PageId[], move: KeyMove): PageId | null | undefined;

// app/page-edit.ts — PageEdit 에 추가
move(ids: readonly PageId[], before: PageId | null): void;
moveByKey(move: KeyMove, targets: readonly PageId[]): void;
```

**동작 규칙:**
1. (스펙 4.1 끌어 옮기기) 썸네일 위에서 주 버튼을 누른 채 `DRAG_START_PX` 넘게 움직이면 끌기가 시작된다. 끄는 것은 `draggedPages` — 선택한 쪽 전부, 선택 밖의 쪽을 끌면 그 쪽만. Ctrl/⌘·Shift 를 누른 채 누르면 끌기가 아니라 선택 동작이다.
2. 끄는 동안: 놓일 자리에 **줄 표시**(`DropLine`)가 나온다. 끄는 쪽의 썸네일은 흐리게 하고, 포인터 옆에 끄는 장수(`"쪽 3개"`, 한 장이면 `"7쪽"`)를 보인다. 포인터가 패널 보이는 영역의 위·아래 끝 `AUTO_SCROLL_EDGE_PX` 안(또는 밖)에 있으면 프레임마다 `autoScrollStep` 만큼 스크롤한다. **문서 영역은 바뀌지 않는다**(상태를 건드리지 않는다).
3. 놓으면 `movePages(present, dragged, slotBefore(order, slot))` 를 `commit` 한 번(이력 한 칸). `isNoopDrop` 이면 아무것도 하지 않는다(알림도 없다).
4. 취소: Esc, `pointercancel`, 포인터 캡처를 잃음, 창이 포커스를 잃음 → 아무것도 바뀌지 않고 표시가 사라진다. 끌기가 끝난 직후의 `click` 은 선택을 바꾸지 않는다(끌고 나서 선택이 풀리지 않게).
5. 끌기가 시작되지 않는 경우(스펙 4.2): 보기 전용 문서, 끼워 넣는 중. 누르고 뗀 것은 과제 10의 클릭 선택이다.
6. 끄는 동안 프레임이 끊기지 않게(스펙 6.3): `pointermove` 에서 React 상태를 바꾸지 않는다. 줄 표시·장수 표시는 ref 로 `transform` 만 바꾸고, 놓일 틈은 썸네일 자리 배열에서 이분 탐색으로 찾는다(3,000쪽에서 DOM 을 훑지 않는다). 저절로 스크롤은 `requestAnimationFrame` 한 줄기로만 돈다.
7. 썸네일 그림·패널의 글자가 브라우저 기본 끌기·선택에 걸리지 않게 한다(`draggable={false}`, 패널에 `user-select: none`). 포인터 캡처를 쓴다.
8. (스펙 4.1 키보드로 옮기기 — 패널에 포커스가 있을 때) Alt+↑ / Alt+↓ = 대상(`panelTargets`: 선택이 있으면 선택, 없으면 포커스 쪽)을 한 칸 위·아래로. 여러 장이면 **묶음째**: 떨어져 있던 선택은 한 덩어리로 모인다. Alt+Home / Alt+End = 맨 앞·맨 뒤로. `keyMoveBefore`:
   - `up`: 대상 가운데 첫 쪽보다 앞에 있는 "대상이 아닌 쪽" 가운데 가장 가까운 것의 **앞**. 그런 쪽이 없으면 맨 앞으로 모은다(= `start`).
   - `down`: 대상 가운데 마지막 쪽보다 뒤에 있는 "대상이 아닌 쪽" 가운데 가장 가까운 것의 **뒤**. 그런 쪽이 없으면 맨 뒤로 모은다(= `end`).
   - `start`: 문서의 "대상이 아닌 첫 쪽"의 앞. `end`: null(맨 뒤).
   - 대상이 비었거나 모든 쪽이 대상이면 undefined.
   결과 순서가 그대로면(`movePages` 가 같은 객체) 아무 일도 없다.
9. 옮긴 뒤 상태 알림으로 `"3쪽을 5번째 자리로 옮겼습니다"` 를 읽는다(과제 8의 `editNotice` 길 — 문구는 `editToastText`). 포커스는 **옮긴 그 쪽**을 따라간다(같은 썸네일에 남는다). 패널은 그 쪽이 보이게 스크롤한다.
10. Alt+방향키·Alt+Home/End 는 브라우저 기본 동작(뒤로 가기·홈)을 막는다(`preventDefault`). 막을 수 없는 브라우저 조합이 있으면 그 사실을 보고하고 과제 16 문서에 적는다.
11. 끌기는 마우스 전용 동작이고 8번이 그 대안이다(끌기 없이 같은 일을 할 수 있다).

**시험 사례** (`O = ["p0","p1","p2","p3","p4"]`, 항목 높이 100·간격 0 → `spans[i] = { top: 100*i, height: 100 }`):
- `draggedPages({p1,p3}, O, "p3")` → `["p1","p3"]`. `draggedPages({p1,p3}, O, "p0")` → `["p0"]`. 빈 선택·누른 쪽 `p2` → `["p2"]`.
- `dropSlot(spans, -5)` → 0. `(spans, 49)` → 0. `(spans, 50)` → 1. `(spans, 249)` → 2. `(spans, 9999)` → 5. 빈 배열 → 0.
- `slotBefore(O, 0)` → `"p0"`. `(O, 5)` → null. `(O, 2)` → `"p2"`.
- `isNoopDrop(O, ["p1"], 1)` 참, `(O, ["p1"], 2)` 참, `(O, ["p1"], 3)` 거짓, `(O, ["p1","p2"], 1|2|3)` 참, `(O, ["p1","p3"], 2)` 거짓(모인다).
- `autoScrollStep(100, 0, 600)` → 0(가운데). `(10, 0, 600)` → 음수. `(590, 0, 600)` → 양수. `(-50, 0, 600)` → `-AUTO_SCROLL_MAX_PX`. `(700, 0, 600)` → `AUTO_SCROLL_MAX_PX`. 끝에 가까울수록 절댓값이 크거나 같다(단조).
- `keyMoveBefore(O, ["p2"], "up")` → `"p1"`. `(O, ["p0"], "up")` → `"p1"`(`p0` 앞에 대상 아닌 쪽이 없어 맨 앞으로 모으기 = 대상 아닌 첫 쪽 `p1` 의 앞. `movePages` 결과가 그대로라 실제로는 아무 일도 없다 — `moveByKey` 시험에서 "dispatch 없음"으로 확인한다).
- `keyMoveBefore(O, ["p2"], "down")` → `"p4"`(p3 의 뒤 = p4 의 앞). `(O, ["p3"], "down")` → null. `(O, ["p1","p3"], "up")` → `"p0"`(결과 `p1,p3,p0,p2,p4`). `(O, ["p1","p3"], "down")` → null(결과 `p0,p2,p4,p1,p3`). `(O, ["p2","p4"], "start")` → `"p0"`. `(O, ["p0","p2"], "start")` → `"p1"`. `(O, ["p1"], "end")` → null. `(O, [], "up")` → undefined. `(O, O, "up")` → undefined.
- `moveByKey("up", ["p2"])` → `commit` 한 번, 순서 `p0,p2,p1,p3,p4`, `editNotice.text === "3쪽을 2번째 자리로 옮겼습니다"`. `moveByKey("up", ["p0"])` → dispatch 없음. 보기 전용 → dispatch 없음.
- `move(["p0"], "p3")` → `commit` 한 번. `move(["p0"], "p1")`(그대로) → dispatch 없음.

**브라우저에서 확인할 것** (Playwright 의 포인터 동작으로. 합성 이벤트이므로 실제 마우스 확인은 과제 16의 사람이 할 목록에 넣는다):
- 한 장 끌기·여러 장 끌기(선택 3장)·선택 밖의 쪽 끌기가 규칙대로 놓인다. 줄 표시가 놓일 자리에 있다.
- 끄는 동안 문서 영역이 그대로이고, 놓는 순간 한 번에 바뀐다. Ctrl/⌘+Z 한 번으로 되돌아간다.
- 100쪽 문서에서 끈 채 패널 아래 끝으로 가면 저절로 스크롤되어 뒤쪽에 놓을 수 있다.
- 끄다가 Esc → 아무것도 바뀌지 않는다. 제자리에 놓기 → 이력이 늘지 않는다(실행 취소 버튼 상태 그대로).
- 끌고 난 뒤 선택이 옮긴 쪽으로 남는다(클릭으로 풀리지 않는다).
- Alt+↑/↓/Home/End 가 규칙대로 되고 포커스가 옮긴 쪽에 남으며 상태 알림에 문구가 들어간다.
- 보기 전용 문서에서는 끌기가 시작되지 않는다.
- 바깥에서 파일을 끌어 올 때의 표시(과제 12)와 섞이지 않는다 — 썸네일을 끄는 동안 "파일 놓기" 표시가 뜨지 않는다.

**로딩 상태:** 기다림 없음(동기 편집). 줄 표시·장수 표시는 로딩 표시가 아니다.

- [ ] Step 1: `drag-plan.test.ts` 와 `page-edit` 의 옮기기 사례를 쓴다 → RED 확인.
- [ ] Step 2: `drag-plan.ts` → `page-edit.ts` → `useThumbDrag.ts`·`DropLine.tsx` → 패널·키 연결 순으로 구현.
- [ ] Step 3: `npm test`·typecheck·build GREEN. 브라우저 확인.
- [ ] Step 4: 커밋 → 커밋만 꺼낸 사본에서 확인.

---

### Task 12: 끼워 넣기(합치기)와 빈 쪽

먼저 읽는다(전부): `src/app/file-intake.ts`, `file-inspect.ts`, `read-file.ts`, `read-run.ts`, `drop-files.ts`, `open-flow.ts`, `open-finish.ts`, `diagnosis-messages.ts`, `download-text.ts`(`REASON_BY_CODE`), `src/app/encryption-cross-check.ts`(과제 2), `src/viewer/load-document.ts`, `src/ui/useFileDrop.ts`, `DropOverlay.tsx`, `PasswordDialog.tsx`, `LargeFileConfirm.tsx`, `FilePickerButton.tsx`, `Skeleton.tsx`, `DismissibleNotice.tsx`, `src/App.tsx`(파일 놓기·붙여넣기 연결), 과제 8의 `app-store.ts`·`edit-reduce.ts`, 과제 9의 `src/core/view-pages.ts`, 과제 10·11의 `page-edit.ts`·`PageActionBar.tsx`·`drag-plan.ts`.

**Files:**
- Create: `src/app/insert-flow.ts`, `src/app/insert-text.ts`, `src/ui/InsertRow.tsx`(+ CSS), `src/ui/InsertButton.tsx`, `src/ui/InsertReport.tsx`
- Modify: `src/app/app-store.ts`·`app-reduce.ts`·`edit-reduce.ts`(끼워 넣는 중 상태와 막기), `src/app/page-edit.ts`(빈 쪽), `src/app/wire-app.ts`, `src/core/limits.ts`, `src/ui/PageActionBar.tsx`, `ThumbnailPanel.tsx`, `useFileDrop.ts`, `DropOverlay.tsx`, `src/App.tsx`, `src/app/status-text.ts`
- Test: `src/app/insert-flow.test.ts`, `src/app/insert-text.test.ts`, `src/app/page-edit.test.ts`, `src/core/limits.test.ts`, 리듀서 테스트

**Interfaces:**
- Consumes: `inspectFiles`(`file-inspect.ts`), `readBlob`·`runRead`, `loadForDisplay`·`closeDocument`(`load-document.ts`), `EngineClient.addSource`·`dropSource`(과제 5), `encryptionAgrees`(과제 2), `insertSource`·`insertBlank`(`page-ops.ts`), `visibleSizePt`·`viewPages`(`view-pages.ts`), `MAX_COMFORT_BYTES`·`MAX_COMFORT_PAGES`·`exceedsComfort`(`limits.ts`), `noticesFor`(`diagnosis-messages.ts` — 쪽 수 인자가 이미 있다), `LoadedSource`·`AppStore`(`app-store.ts`), `insertPointLabel`·`blankPointLabel`·`INSERTING_EDIT_REASON`·`VIEW_ONLY_EDIT_REASON`(`edit-text.ts`), `dropSlot`(`drag-plan.ts`), `PasswordDialog`(`{ name, wrong, onSubmit, onCancel, returnFocusId }`), `LargeFileConfirmModal`.
- Produces (새로 만든다):
```ts
// app-store.ts
export interface InsertState {
  readonly name: string;                 // 지금 넣는 파일 이름
  readonly index: number;                // 1부터
  readonly total: number;
  /** 이 쪽 뒤에 넣는다. null 은 맨 앞 */
  readonly afterId: PageId | null;
  readonly phase: "confirm-large" | "reading" | "checking" | "password";
  readonly wrongPassword: boolean;
}
export interface InsertReport { readonly seq: number; readonly failures: readonly { name: string; reason: string }[]; readonly warnings: readonly string[] }
// AppState 에 추가: insert: InsertState | null; insertReport: InsertReport | null
// AppAction 에 추가: { type: "insert-state"; insert: InsertState | null }
//                   { type: "insert-commit"; source: LoadedSource; next: DocState }   // 원본을 sources 에 더하고 commit 을 한 번에
//                   { type: "insert-report"; failures; warnings } | { type: "insert-report-dismiss"; seq: number }

// core/limits.ts
/** 지금 든 원본들과 새로 넣을 파일들의 바이트 합이 큰 파일 기준을 넘는가 */
export function exceedsComfortTotal(existingBytes: readonly number[], addedBytes: readonly number[]): boolean;

// app/insert-flow.ts
export interface InsertFlow {
  start(files: readonly File[], at: { afterId: PageId | null }): void;
  continueLarge(): void;
  declineLarge(): void;
  submitPassword(password: string): void;
  /** 암호 창에서 취소: 이 파일만 건너뛴다 */
  skipPassword(): void;
  /** 넣기를 멈춘다: 지금 파일과 남은 파일을 버린다(이미 넣은 것은 남는다) */
  cancel(): void;
}
export function createInsertFlow(deps: InsertDeps): InsertFlow;   // InsertDeps: store, engine(addSource·dropSource), load(= loadForDisplay), close(= closeDocument), read(= 파일 읽기), nextSourceId()

// app/insert-text.ts
export function insertingText(name: string, index: number, total: number, phase: InsertState["phase"]): string;
export function insertRefusalText(name: string, reason: ViewOnlyReason | "not-pdf" | "empty" | "password-skipped" | "read-failed"): string;
export const VIEW_ONLY_INSERT_REASON: string;

// app/page-edit.ts — PageEdit 에 추가
addBlank(): void;
insertPoint(): { afterId: PageId; label: string };       // 버튼으로 넣을 자리와 이름표
```
`nextSourceId` 는 `open-flow.ts` 가 바탕 문서에 쓰는 것과 **같은 카운터**를 쓴다(`doc-${++seq}` — 세션 안에서 겹치지 않게. `open-flow.ts` 에서 내보내 함께 쓴다).

**동작 규칙:**
1. (스펙 4.3-1) 받는 길 둘: 작업 줄의 [PDF 끼워 넣기] 버튼(파일 선택 창, `multiple`, `accept` 는 1단계 파일 선택과 같다) 또는 썸네일 패널에 끌어다 놓기. 여러 개면 **고른 순서대로** 이어 넣는다 — 둘째 파일은 첫째 파일의 마지막 쪽 뒤에.
2. 버튼으로 넣을 자리: 선택한 쪽 가운데 문서 순서로 마지막 쪽의 뒤, 선택이 없으면 지금 보는 쪽의 뒤. 버튼의 이름표·`title` 은 `"PDF 끼워 넣기 — 7쪽 뒤에 넣기"`. 패널에 놓으면 줄 표시 자리(맨 앞 틈이면 `afterId: null`).
3. (스펙 4.2·9장) 보기 전용 문서: 버튼은 `VIEW_ONLY_EDIT_REASON` 으로 막히고, 패널에 PDF 를 놓으면 끼워 넣지도 **바꿔 열지도 않고** `VIEW_ONLY_INSERT_REASON`(`"보기 전용 문서에는 다른 PDF 를 끼워 넣을 수 없습니다"`)을 알린다.
4. (스펙 4.3-6 한도, 이 계획의 설계 결정 15) 시작할 때 한 번: `exceedsComfortTotal(지금 상태의 sources 의 byteLength 들, 이번에 넣을 파일들의 크기)` 면 1단계의 큰 파일 확인 창을 **한 번** 묻는다(`phase: "confirm-large"`, 문구는 합계를 말한다: `"열어 둔 파일까지 합쳐 ○○MB 입니다. …"` — 1단계 창의 문구 틀을 따른다). 거절하면 아무것도 넣지 않는다. 쪽 수는 막지 않는다 — 넣은 뒤 전체 쪽 수가 `MAX_COMFORT_PAGES` 를 넘으면 1단계의 쪽 수 안내(`noticesFor` 의 `oversize-pages`)가 **지금 쪽 수 기준으로** 뜬다(문서 안내를 계산하는 곳에 `pageCountOf(doc)` 를 넘긴다).
5. (스펙 4.3-2) 파일마다 1단계와 같은 검사·진단: PDF 인가(`inspectFiles` — 아니면 `not-pdf`, 빈 파일이면 `empty`), 읽기, PDF.js 로드(암호가 필요하면 같은 암호 창 — 제목에 **그 파일 이름**, 틀리면 다시 묻는다), 엔진 `addSource`.
6. (스펙 4.3-3) 넣지 않는 문서 — 열린 문서는 그대로 두고 이유를 알린다: 엔진이 오류로 거절(암호를 풀 수 없음·판정 불가·손상 등 `EngineErrorCode` 전부), PDF.js 와 엔진의 쪽 수가 다름(`page-count-mismatch`), 암호 판정이 어긋남(`encryption-mismatch` — `encryptionAgrees` 거짓, 스펙 5.3), PDF.js 가 열지 못함, 읽기 실패, 암호 창에서 취소(`password-skipped`). 이유 문구는 `insertRefusalText` — 1단계의 보기 전용·오류 문구(`REASON_BY_CODE`·`noticesFor`)에서 이유 부분을 가져와 `"보고서.pdf 는 넣지 않았습니다: <이유>"` 꼴로 만든다.
7. (스펙 4.3-4) 편집 제한이 걸린 문서·열기 암호를 맞게 넣은 문서는 넣는다. 넣은 뒤 경고 한 줄: `"끼워 넣은 보고서.pdf 의 암호는 결과 파일에 걸리지 않습니다"`(과제 7의 `noticeText("inserted-encryption-dropped", …)` 와 같은 문장).
8. (스펙 4.3-5) 넣기가 성공하면 `LoadedSource` 를 만들어 `insert-commit` 한 번으로 원본 등록과 `insertSource(present, { id, name, byteLength, pageCount }, at)` 커밋을 함께 한다(파일마다 이력 한 칸). `at` 은 **그 순간의** `present.order` 에서 `afterId` 의 다음 자리(`afterId` 가 null 이면 0). 실패한 파일은 PDF.js 문서를 닫고 엔진에 올렸으면 `dropSource` 한다. 하나가 실패해도 앞의 것은 남고 다음 파일로 넘어간다.
9. 끝나면(성공·실패·취소 모두) `insert-state` 를 null 로 하고, 실패나 경고가 있으면 `insert-report` 로 모아 알린다(닫을 수 있는 안내 — `DismissibleNotice`. 실패한 파일 이름과 이유를 줄마다). 전부 성공하고 경고가 없으면 안내 없이 편집 알림(과제 8)만 남는다.
10. (설계 결정 14) 끼워 넣는 동안(`insert !== null`): `commit`·`undo`·`redo` 는 리듀서가 거절하고(`insert-commit` 만 받는다), 작업 줄의 편집 버튼·끌어 옮기기·키보드 옮기기·삭제 키는 `INSERTING_EDIT_REASON` 으로 막힌다. 보기·확대·찾기·선택은 된다. 끼워 넣는 중에 다른 파일을 바꿔 열거나 문서를 닫으면 먼저 `cancel()` 한다. 끼워 넣는 중에 [PDF 끼워 넣기] 를 또 누를 수 없다(막힘).
11. `cancel()`: 진행 중인 읽기·로드를 `AbortSignal` 로 끊고, 연 PDF.js 문서를 닫고, 엔진에 올린 원본을 내리고, 남은 파일을 버린다. 이미 커밋된 파일은 남는다(실행 취소로 되돌릴 수 있다). 취소 뒤 늦게 끝난 비동기 결과가 커밋되지 않는다(세대 번호로 막는다).
12. (스펙 4.1 파일 놓기) 문서가 열려 있을 때 파일을 끌고 오면 두 영역에 각각 문구를 보인다: 썸네일 패널 위 `"여기에 놓으면 끼워 넣기"`, 그 밖 `"여기에 놓으면 이 파일로 바꿔 열기"`(1단계의 `"여기에 놓으면 지금 문서를 닫고 새 파일을 엽니다"` 를 이 문구로 바꾼다). 패널 위에서는 놓일 틈에 줄 표시(과제 11의 `DropLine`·`dropSlot`). 놓인 자리는 패널 요소(`data-drop-zone="insert"`) 안인지로 가른다. 패널 밖에 놓으면 1단계 동작 그대로(바꿔 열기, 여러 파일 안내 등). 폴더·PDF 가 아닌 것이 섞였을 때의 1단계 규칙은 패널에도 같다.
13. (스펙 4.3-5 넣는 동안의 표시) 패널의 넣을 자리에 **스켈레톤 줄 하나**(`InsertRow`: 썸네일 크기의 스켈레톤 상자 + `"보고서.pdf 넣는 중"` — 여러 파일이면 `"보고서.pdf 넣는 중 (2/3)"` — + [취소] 버튼). 줄은 자리를 차지해 아래 썸네일을 밀고, 끝나면 그 자리에 새 쪽들이 들어온다. 패널은 그 줄이 보이게 스크롤한다. 10초를 넘길 수 있으므로 문구에 단계가 드러난다(`insertingText`: 읽는 중 `"보고서.pdf 읽는 중"`, 확인 중 `"보고서.pdf 넣는 중"`).
14. (스펙 4.4 빈 쪽) [빈 쪽 추가]: 지금 쪽(선택이 있으면 선택의 마지막 쪽) 뒤에 한 장. 크기는 그 쪽의 **보이는 크기**(`visibleSizePt` — 회전·userUnit 반영). 번호는 `blank-${n}`(앱이 사는 동안 늘기만 하는 카운터). `commit` 한 번. 이름표 `blankPointLabel`. 보기 전용·끼워 넣는 중이면 막힌다.
15. 붙여넣기로 받은 파일(1단계 `usePasteFiles`)은 지금처럼 바꿔 열기다(바꾸지 않는다).

**시험 사례** (`insert-flow.ts` — 가짜 엔진·가짜 로드·가짜 읽기. 바탕 `a` 5쪽, 지금 쪽 자리 2):
- 파일 하나(3쪽) 성공, `at: { afterId: "a:2" }` → `insert-commit` 한 번, 순서 `a:0,a:1,a:2,doc-N:0,doc-N:1,doc-N:2,a:3,a:4`, `sources` 에 새 원본, 끝나고 `insert === null`, 보고 없음.
- `afterId: null` → 맨 앞에 들어간다.
- 파일 둘 성공 → `insert-commit` 두 번(이력 두 칸), 둘째가 첫째의 마지막 쪽 바로 뒤. 진행 상태가 `index 1/2` → `2/2`.
- 첫 파일이 엔진에서 `damaged` → 순서 그대로, PDF.js 문서 닫힘, `dropSource` 는 불리지 않음(올리지 못했으므로), 둘째 파일은 원래 `afterId` 뒤에 들어감, 보고의 `failures` 에 첫 파일 이름과 이유.
- 쪽 수 불일치(PDF.js 4쪽·엔진 3쪽) → 넣지 않음, `dropSource` 1번, PDF.js 문서 닫힘.
- 암호 판정 어긋남(PDF.js 암호·엔진 암호 없음) → 넣지 않음, 이유가 `encryption-mismatch` 문구, `dropSource` 1번.
- PDF 가 아닌 파일 → 읽지 않고 실패 목록에. 빈 파일 → 같다.
- 암호 문서: `phase "password"` 가 되고 `submitPassword("틀림")` → `wrongPassword` 참으로 다시 묻는다. 맞는 암호 → 들어가고 `addSource` 에 그 암호가 넘어갔다. `skipPassword()` → 그 파일만 실패 목록(`password-skipped`)에, 다음 파일 계속.
- 편집 제한 문서(엔진 `encryption` 있음) → 들어가고 보고의 `warnings` 에 `"끼워 넣은 … 의 암호는 결과 파일에 걸리지 않습니다"`.
- 한도: 지금 원본 30MB + 넣을 파일 25MB(기준 50MB) → `phase "confirm-large"`, 아직 아무것도 읽지 않음. `continueLarge()` → 진행. `declineLarge()` → 아무것도 넣지 않고 `insert === null`. 합이 기준 이하 → 묻지 않는다. 파일 둘을 넣을 때 확인은 한 번만.
- `exceedsComfortTotal([30MB], [25MB])` 참, `([30MB], [20MB])` 거짓(정확히 50MB 는 넘지 않음 — `exceedsComfort` 와 같은 경계).
- 넣은 뒤 전체 106쪽 → 문서 안내에 쪽 수 안내가 있다(`noticesFor(…, pageCount 106)`).
- `cancel()`: 읽는 중 → 신호가 끊기고 커밋 없음, `insert === null`. 첫 파일 커밋 뒤 둘째를 확인하는 중에 취소 → 첫 파일은 남고 둘째는 `dropSource`·닫힘. 취소 뒤 늦게 끝난 로드 → 커밋되지 않고 그 문서가 닫힌다.
- 보기 전용 문서에서 `start` → 아무것도 하지 않고 `VIEW_ONLY_INSERT_REASON` 보고.
- 끼워 넣는 중 `commit`·`undo`·`redo` → 상태 그대로. `insert-commit` → 받아들여짐.
- 끼워 넣는 중 `start` 를 또 부름 → 무시.
- 넣은 파일을 실행 취소 → 쪽이 빠지고(원본은 future 가 가리켜 아직 놓지 않음), 다시 실행 → 같은 쪽 번호로 돌아온다.
- `addBlank()`: 지금 쪽이 300×400·회전 90 으로 보이는 쪽 → 빈 쪽 `{ width: 400, height: 300 }` 이 바로 뒤에, `commit` 한 번. 선택 `{a:0,a:3}` → `a:3` 뒤. 두 번 부르면 번호가 다르다. 실행 취소 뒤 다시 부르면 **새 번호**다.
- `insertPoint()`: 선택 없음·지금 쪽 자리 2 → `{ afterId: "a:2", label: "3쪽 뒤에 넣기" }`. 선택 `{a:0,a:4}` → `a:4`·`"5쪽 뒤에 넣기"`.
- `insertingText("보고서.pdf", 2, 3, "checking")` → `"보고서.pdf 넣는 중 (2/3)"`. `(…, 1, 1, "reading")` → `"보고서.pdf 읽는 중"`.

**브라우저에서 확인할 것:**
- 버튼으로 PDF 하나·둘을 넣는다: 넣을 자리에 스켈레톤 줄과 문구·[취소] 가 보이고, 끝나면 쪽이 들어오며 첫 새 쪽으로 간다. 알림 "…넣었습니다" + [실행 취소].
- 파일을 끌고 오면 두 영역에 각각 문구가 보이고, 패널에서는 줄 표시가 따라온다. 패널에 놓으면 그 자리에 들어가고, 문서 영역에 놓으면 바꿔 열기(변경이 있으면 1단계의 버리기 확인)다.
- 암호 걸린 fixture(`ko-nanumgothic-open.pdf`, 암호 `test1234`)를 넣는다: 암호 창 제목에 파일 이름, 틀린 암호 → 다시, 맞는 암호 → 들어가고 경고 한 줄.
- 과제 2의 재현 입력(`U-XSA`)을 넣으려 하면 들어가지 않고 이유가 보인다. 열린 문서는 그대로다.
- PDF 가 아닌 파일·손상된 파일 → 이유가 보이고 문서는 그대로.
- 끼워 넣는 중 편집 버튼이 막히고 이름표에 이유가 있다. [취소] → 줄이 사라지고 문서는 그대로.
- 끼워 넣은 쪽이 섞인 문서를 내려받아 `pdfinfo`·`pdftotext` 로 쪽 차례가 화면과 같은지 본다. 암호가 걸려 있던 문서를 넣었으면 내려받기 전 안내 창에 알림이 있다.
- [빈 쪽 추가] → 지금 쪽 뒤에 같은 크기의 흰 쪽. 가로로 돌린 쪽 뒤에서는 가로 크기.
- 넣은 뒤 실행 취소·다시 실행이 된다. 넣고 → 실행 취소 → 다른 편집을 하면 개발자 도구의 메모리에서 그 PDF.js 문서가 닫힌다(워커에 그 문서가 남지 않는다 — 확인이 어렵다면 "확인하지 못함"으로 적는다).
- 키보드만으로: 작업 줄 → [PDF 끼워 넣기] → 파일 선택 → 넣는 중 [취소] 에 닿을 수 있다. 끝난 뒤 포커스가 사라지지 않는다.

**로딩 상태:** 끼워 넣기 → 넣을 자리의 **스켈레톤 줄**(빈 자리이고 들어올 것이 썸네일 줄이라 골격을 안다. 파일 수가 진행률이 되지만 한 파일 안의 진행을 알 수 없고 스펙 4.3-5 가 줄 하나로 정했다. 문구에 n/N 을 적는다) + [취소], 즉시 표시. 기존 썸네일은 지우지 않는다. 암호 창·큰 파일 확인은 1단계 표시 그대로. 빈 쪽 → 기다림 없음. 오류 → 보고 안내(다시 하려면 버튼을 다시 누른다), 빈 결과 → 해당 없음.

- [ ] Step 1: `insert-flow.test.ts`·`insert-text.test.ts`·`limits`·`page-edit`·리듀서 사례를 쓴다 → RED 확인.
- [ ] Step 2: 상태·리듀서 → `insert-flow.ts`·`insert-text.ts` → `page-edit.ts`(빈 쪽·넣을 자리) → `InsertButton`·`InsertRow`·`InsertReport` → 파일 놓기 자리 가르기(`useFileDrop`·`DropOverlay`·`App.tsx`) 순으로 구현.
- [ ] Step 3: `npm test`·typecheck·build GREEN. 브라우저 확인.
- [ ] Step 4: 커밋 → 커밋만 꺼낸 사본에서 확인.

---

### Task 13: 내려받기 연결(새 알림·실제 취소)과 추출

먼저 읽는다(전부): `src/app/download.ts`, `download-text.ts`, `save-file.ts`, `src/core/download-name.ts`, `src/ui/EditDialogs.tsx`(`DownloadNoticesConfirm`), `DownloadNotice.tsx`, `edit-actions.ts`, `useEditActions.ts`, `Toolbar.tsx`, 과제 5의 `EngineClient.cancelBuild`, 과제 7의 `BuildDetail`·`noticeText`, 과제 10의 `PageActionBar.tsx`·`page-edit.ts`.

**Files:**
- Create: `src/app/extract.ts`, `src/app/export-busy.ts`
- Modify: `src/app/download.ts`, `download-text.ts`, `app-store.ts`·`app-reduce.ts`/`edit-reduce.ts`(추출 상태), `wire-app.ts`, `src/core/download-name.ts`, `src/ui/EditDialogs.tsx`, `DownloadNotice.tsx`, `PageActionBar.tsx`, `edit-actions.ts`, `useEditActions.ts`
- Test: `src/app/download.test.ts`, `src/app/extract.test.ts`, `src/core/download-name.test.ts`

**Interfaces:**
- Consumes: `Downloader`·`createDownloader({ store, engine, save? })`·`downloadDocument`(`download.ts`), `DownloadState`(`app-store.ts`), `BuildOutput`(`protocol.ts` — `notices`·`detail`), `noticeText`(`download-text.ts`), `downloadName`·`MAX_NAME_BYTES`(`download-name.ts`), `subsetState`(`page-ops.ts`), `actionTargets`(`selection.ts`), `actionLabel`(`edit-text.ts`), `SaveFile`·`browserSave`(`save-file.ts`), `isEngineError`(`errors.ts`).
- Produces (새로 만들거나 바꾼다):
```ts
// core/download-name.ts
export function extractName(originalName: string): string;                       // "원래이름-추출.pdf"
export function splitZipName(originalName: string): string;                      // "원래이름-나누기.zip"
export function splitEntryName(originalName: string, index: number, total: number): string;  // index 는 1부터. "원래이름-01.pdf"

// app-store.ts — DownloadState 에 detail: BuildDetail | null 추가. AppState 에 extract: DownloadState 추가
// app/export-busy.ts
/** 지금 결과 파일을 만드는 중인 일(없으면 null). 한 번에 하나만 만든다 */
export function exportBusy(state: AppState): "download" | "extract" | "split" | null;
export const EXPORT_BUSY_REASON: string;   // "다른 결과 파일을 만드는 중입니다"

// app/extract.ts
export interface Extractor { start(): void; cancel(): void; answer(save: boolean): void; dismissError(): void }
export function createExtractor(deps: { store: AppStore; engine: Pick<EngineClient, "build" | "cancelBuild">; save?: SaveFile }): Extractor;
```
(`exportBusy` 의 `"split"` 은 과제 15가 상태를 더할 때 채운다. 이 과제에서는 `"download"`·`"extract"` 만 돌려준다.)

**동작 규칙:**
1. (스펙 5.1) 내려받기: 이력에 손댄 적이 없으면 지금처럼 화면이 든 원본 Blob 을 그대로 준다. 그 밖에는 `engine.build(present)` — 상태가 원본 그대로면 엔진이 원본 바이트를 준다(편집했다가 손으로 되돌린 경우). 이름은 결과가 원본 그대로일 때 원래 이름, 아니면 기존 `downloadName` 규칙(“-편집”).
2. (스펙 5.4) 결과에 알림이 있으면 1단계의 결과 안내 창(만든 뒤, 저장 전 확인)에 `noticeText(notice, detail, 원본 이름 찾기)` 로 줄마다 보인다. 알림이 없으면 창 없이 바로 저장한다. 창의 버튼·포커스 규칙은 1단계 그대로.
3. (스펙 5.5) 기다림은 1단계 그대로: 버튼 안 스피너(200ms 뒤·최소 300ms, 버튼 폭 유지, 누르는 즉시 중복 실행 막기), 2초(`DOWNLOAD_SLOW_MS`)를 넘으면 진행 문구 + [취소].
4. (스펙 5.5, F17) [취소] 는 `engine.cancelBuild()` 를 부른다 — 엔진 일이 실제로 멈춘다. 취소로 끝난 `build` 의 오류(`code === "cancelled"`)는 실패로 보이지 않는다(오류 안내 없음, 버튼이 처음 상태로). 취소한 뒤 다시 누르면 처음부터 만든다(엔진이 원본들을 다시 연다 — 그동안의 기다림도 같은 표시 안에 든다). 편집 기록·선택·화면은 그대로다.
5. 저장 지점: 내려받기가 저장까지 끝났을 때 1단계 규칙대로 기억한다(만들기를 시작한 상태 기준). 취소·실패·안내 창에서 그만두면 기억하지 않는다.
6. (스펙 4.5 추출) 작업 줄의 [추출]: 대상(선택이 있으면 선택, 없으면 지금 쪽 — 이름표 `actionLabel("extract", …)`)만 **지금 순서·지금 회전대로** 담은 PDF 하나. `engine.build(subsetState(present, targets))`. 이름은 `extractName(원래 이름)`. 열린 문서·이력·저장 지점·선택은 바뀌지 않는다.
7. (스펙 4.5) 추출 결과에도 5장의 저장 규칙이 그대로 적용된다(빠진 쪽 = 지운 쪽: 책갈피·링크·양식·구조 정보 정리, 암호 다시 걸기, 알림). 알림이 있으면 같은 안내 창을 거친다. 대상이 문서 전체이고 상태가 원본 그대로면 원본 바이트가 `-추출` 이름으로 나온다.
8. 추출의 기다림은 내려받기와 같은 표시: [추출] 버튼 안 스피너, 2초 넘으면 진행 문구 + [취소](같은 컴포넌트를 쓴다 — 두 벌 만들지 않는다).
9. (스펙 4.2·9장 9) 보기 전용 문서에서는 [추출] 이 막힌다(`VIEW_ONLY_EDIT_REASON`).
10. 한 번에 하나만 만든다: 내려받기·추출(·과제 15의 나누기) 가운데 하나가 진행 중이면 나머지 버튼은 `EXPORT_BUSY_REASON` 으로 막힌다. 진행 중에도 쪽 편집은 된다(만드는 것은 시작할 때의 상태다).
11. 문서를 닫거나 다른 문서를 열면 진행 중인 만들기를 취소한다.
12. 이름 규칙: `extractName`·`splitZipName`·`splitEntryName` 은 `downloadName` 과 같은 방식으로 확장자를 떼고 붙이며 `MAX_NAME_BYTES` 를 넘지 않게 **원래 이름 쪽**을 자른다(접미사와 번호는 지킨다). `splitEntryName` 의 번호는 `total` 의 자릿수만큼 0 으로 채운다.

**시험 사례:**
- 내려받기: 손대지 않은 문서 → 엔진을 부르지 않고 원본 Blob(기존 사례 유지). 쪽을 돌린 문서 → `build(present)` 1번, 저장 이름에 "-편집". 편집했다가 되돌린 상태(엔진이 `identity: true` 를 준다) → 원래 이름.
- 알림: `notices: ["bookmarks-removed"]`·`detail.removedBookmarks 3` → 안내 창 상태에 `"대상 쪽이 없어진 책갈피 3개를 지웠습니다"`. 저장을 고르면 저장되고 저장 지점이 바뀐다. 그만두면 저장하지 않고 저장 지점 그대로.
- 취소: 만드는 중 `cancel()` → `cancelBuild` 1번, `build` 가 `cancelled` 로 거절돼도 `download.error === null`·`busy` 거짓. 이어서 `start()` → `build` 가 다시 불린다.
- 다른 오류(`internal`) → 기존 실패 문구·다시 시도.
- 추출: 선택 `{a:3,a:1}` → `build` 에 넘어간 상태의 순서가 `a:1,a:3`. 저장 이름 `extractName`. 이력·`saved`·`selection` 이 그대로(객체 동일).
- 추출: 선택 없음·지금 쪽 자리 2 → 순서 `a:2`. 돌려 둔 쪽은 그 회전이 상태에 그대로 들어 있다.
- 추출: 보기 전용 → `build` 불리지 않음. 내려받는 중에 `start()` → 불리지 않음(`exportBusy` 가 `"download"`).
- 추출 취소 → `cancelBuild` 1번, 오류 없음.
- `exportBusy`: 아무것도 안 함 → null. 내려받는 중 → `"download"`. 추출 중 → `"extract"`.
- `extractName("보고서.pdf")` → `"보고서-추출.pdf"`. `("보고서")` → `"보고서-추출.pdf"`. `("a.PDF")` → `"a-추출.pdf"`. `splitZipName("보고서.pdf")` → `"보고서-나누기.zip"`. `splitEntryName("보고서.pdf", 1, 4)` → `"보고서-1.pdf"`. `(…, 3, 12)` → `"보고서-03.pdf"`. `(…, 7, 500)` → `"보고서-007.pdf"`. 250바이트짜리 이름 → 결과가 255바이트 이하이고 접미사·번호·확장자가 온전하다.

**브라우저에서 확인할 것:**
- 쪽을 지운 문서를 내려받는다: 책갈피가 있는 문서(과제 6의 `richDoc` 결과를 임시 폴더에 써서 연다)에서 안내 창에 "책갈피 n개" 가 보이고, 저장한 파일의 쪽 차례가 화면과 같다.
- 큰 문서(777쪽 표본)에서 쪽 하나를 지우고 내려받기 → 2초 뒤 진행 문구와 [취소] 가 보인다. [취소] → 곧바로 처음 상태. 다시 내려받기 → 끝까지 된다. 그 사이 편집 기록이 그대로다.
- [추출]: 쪽 셋을 선택해 추출 → `…-추출.pdf` 가 3쪽이고 열린 문서·실행 취소 상태가 그대로다.
- 암호 fixture 를 편집해 내려받은 결과가 같은 암호로만 열린다.
- 내려받는 중 [추출] 이 막히고 이유가 이름표에 있다.

**로딩 상태:** 내려받기·추출 → 버튼 안 스피너(행위 확인 — 컨트롤 안, 결과 구조 없음. 200ms 뒤 등장·최소 300ms, 버튼 크기 유지, 즉시 중복 막기), 2초 넘으면 진행 문구 + [취소](10초 넘을 수 있는 일의 취소 수단). 오류 → 문구 + 다시 시도. 화면의 다른 부분은 그대로.

- [ ] Step 1: 사례를 쓴다 → RED 확인.
- [ ] Step 2: `download-name.ts` → `download.ts`·`download-text.ts` → `extract.ts`·`export-busy.ts` → 화면 연결 순으로 구현.
- [ ] Step 3: `npm test`·typecheck·build GREEN. 브라우저 확인.
- [ ] Step 4: 커밋 → 커밋만 꺼낸 사본에서 확인.

---

### Task 14: 압축 없는 ZIP 쓰기 (`src/core/zip-store.ts`)

다른 과제에 기대지 않는 순수 함수다. ZIP 규격(APPNOTE)의 "stored" 방식만 만든다. 새 라이브러리를 들이지 않는다(스펙 4.5).

**Files:**
- Create: `src/core/zip-store.ts`
- Test: `src/core/zip-store.test.ts`

**Interfaces:**
- Consumes: 없음(언어 내장 기능만. `TextEncoder`).
- Produces (새로 만든다):
```ts
export const ZIP_MAX_ENTRIES = 65_535;
export const ZIP_MAX_BYTES = 0xffff_ffff;
export function crc32(bytes: Uint8Array): number;      // 부호 없는 32비트
export class ZipLimitError extends RangeError { readonly reason: "too-many" | "too-large" | "bad-name"; }
export interface ZipWriter {
  /** 항목 하나를 더하고 그 항목의 로컬 머리 바이트를 돌려준다. 호출한 쪽은 머리 뒤에 내용 바이트를 그대로 잇는다 */
  add(name: string, content: Uint8Array | { readonly byteLength: number; readonly crc: number }): Uint8Array;
  /** 중앙 목록과 끝 기록 */
  finish(): Uint8Array;
}
export function createZipWriter(opts?: { date?: Date }): ZipWriter;
/** 작은 묶음·시험용: 전부 이어 붙인 바이트 */
export function zipStored(entries: readonly { name: string; bytes: Uint8Array }[], opts?: { date?: Date }): Uint8Array;
```

**동작 규칙:**
1. CRC-32: 다항식 0xEDB88320(반사), 처음 값·마지막 XOR 0xFFFFFFFF. 결과는 `>>> 0`. 표는 모듈에서 한 번만 만든다.
2. 로컬 파일 머리(30바이트 + 이름): 서명 `0x04034b50`, 풀 때 필요한 판 20, 깃발 `0x0800`(이름이 UTF-8), 방식 0(stored), 시각·날짜(DOS 형식), CRC-32, 압축 크기 = 원래 크기 = 내용 길이, 이름 길이, 덧붙임 길이 0. 모든 수는 리틀 엔디언. 데이터 서술자(깃발 3번 비트)는 쓰지 않는다 — 크기와 CRC 를 머리에 바로 적는다.
3. 중앙 목록 항목(46바이트 + 이름): 서명 `0x02014b50`, 만든 판 20, 필요한 판 20, 깃발 `0x0800`, 방식 0, 시각·날짜, CRC, 크기 둘, 이름 길이, 덧붙임·설명 길이 0, 디스크 번호 0, 안쪽 속성 0, 바깥 속성 0, 로컬 머리의 위치.
4. 끝 기록(22바이트): 서명 `0x06054b50`, 디스크 번호 0·0, 항목 수 둘(같은 값), 중앙 목록 크기, 중앙 목록 시작 위치, 설명 길이 0.
5. 시각: `opts.date`(없으면 지금)의 **지역 시각**을 DOS 형식으로 — 시각 = `시<<11 | 분<<5 | 초/2(내림)`, 날짜 = `(연-1980)<<9 | 월<<5 | 일`. 1980년 앞은 1980-01-01 00:00:00, 2107년 뒤는 2107-12-31 23:59:58 로 자른다. 모든 항목이 같은 시각을 쓴다(쓰개를 만들 때 한 번 정한다).
6. 이름: UTF-8 로 적는다(NFC 로 정규화한 뒤). 빈 이름, `/`·`\`·NUL 이 든 이름, `.`·`..`, 65,535바이트를 넘는 이름, 이미 더한 이름(대소문자 구분 없이 비교)은 `ZipLimitError("bad-name")`.
7. (스펙 4.5 한도) ZIP64 를 쓰지 않는다: 항목이 `ZIP_MAX_ENTRIES` 를 넘으면 `ZipLimitError("too-many")`. 항목 하나의 크기, 어떤 로컬 머리의 위치, 중앙 목록의 크기·시작 위치, **전체 길이** 가운데 하나라도 `ZIP_MAX_BYTES` 를 넘게 되면 `ZipLimitError("too-large")` — `add` 는 그 항목을 더한 뒤의 전체 길이(로컬 머리 + 내용 + 지금까지의 중앙 목록 + 끝 기록)를 미리 계산해 넘으면 **더하지 않고** 던진다(던진 뒤에도 쓰개의 상태는 그대로다).
8. `add` 에 `{ byteLength, crc }` 를 넘기면 내용을 읽지 않고 그 값으로 머리를 만든다(큰 내용을 한 번 더 훑지 않게, 그리고 한도 시험용).
9. `finish` 는 한 번만 부를 수 있다(두 번째는 `Error`). `finish` 뒤 `add` 도 `Error`. 항목이 0개여도 유효한 빈 ZIP(끝 기록만)을 만든다.
10. `zipStored` = 쓰개로 차례로 더해 `[머리, 내용]…, 끝` 을 한 `Uint8Array` 로 이어 붙인 것.

**시험 사례:**
- `crc32`: 빈 입력 → `0x00000000`. `"a"` → `0xe8b7be43`. `"123456789"` → `0xcbf43926`. `"The quick brown fox jumps over the lazy dog"` → `0x414fa339`.(이 계획을 쓰며 `node:zlib` 의 `crc32` 로 확인한 값. 테스트에서도 `node:zlib` 의 `crc32` 와 무작위 입력 100개를 맞대 본다 — 본 코드는 `node:zlib` 을 쓰지 않는다.)
- 머리 바이트: `zipStored([{ name: "a.txt", bytes: "hello" }], { date: 지역 시각 2026-12-07 13:45:10 })` → 0~3 `50 4b 03 04`, 4~5 `14 00`, 6~7 `00 08`, 8~9 `00 00`, 10~11 `a5 6d`(시각 0x6DA5), 12~13 `87 5d`(날짜 0x5D87), 14~17 = `crc32("hello")` 리틀 엔디언(`0x3610a686`), 18~21·22~25 `05 00 00 00`, 26~27 `05 00`, 28~29 `00 00`, 이어서 `a.txt`, `hello`.
- 중앙 목록: 서명 `50 4b 01 02`, 로컬 머리 위치 0. 끝 기록: 서명 `50 4b 05 06`, 항목 수 1·1, 중앙 목록 크기 = 46 + 5, 시작 위치 = 30 + 5 + 5. 전체 길이 = 40 + 51 + 22.
- 항목 둘: 둘째 로컬 머리 위치가 첫 항목의 (30 + 이름 + 내용) 과 같다.
- 한글 이름 `"보고서-1.pdf"` → 이름 길이가 UTF-8 바이트 수, 깃발 `0x0800`. NFD 로 넘긴 이름도 NFC 바이트로 적힌다.
- 시각: 1975년 → 날짜 `0x0021`·시각 0. 초 59 → 29.
- 이름 오류: `""`, `"a/b.pdf"`, `"a\\b.pdf"`, `".."`, 같은 이름 두 번, `"A.pdf"` 뒤 `"a.pdf"` → 모두 `ZipLimitError`·`reason "bad-name"`.
- 한도: `add("big", { byteLength: 0x1_0000_0000, crc: 0 })` → `too-large`. `{ byteLength: 0xffff_ffff - 10, crc: 0 }` → `too-large`(머리와 목록을 더하면 넘는다). 2GB 짜리 둘 → 첫째 성공, 둘째 `too-large`, 그 뒤 작은 항목은 더해진다(상태 그대로). 빈 내용 항목 65,535개 → 성공, 65,536번째 → `too-many`(이 사례는 `{ byteLength: 0, crc: 0 }` 로 만든다).
- `finish` 두 번 → `Error`. 항목 없이 `finish` → 22바이트.
- **실제 도구로 풀기**(테스트 안에서 임시 폴더에 쓰고 `node:child_process` 로 부른다. 도구가 없으면 건너뛰지 않고 원인이 분명한 문구로 실패시킨다 — `/usr/bin/unzip`·`/usr/bin/zipinfo` 는 이 PC 에 있다): 항목 넷(영문 이름·한글 이름·빈 파일·무작위 70,000바이트)으로 만든 ZIP 을 ① `unzip -t` → 종료 코드 0, ② `unzip -q -d <폴더>` 로 풀어 파일 넷의 바이트가 넣은 것과 같고 이름이 같다(이름은 NFC 로 맞춰 비교), ③ `zipinfo -v` 출력에 방식이 stored 로 나온다, ④ macOS 에서는 `ditto -x -k <zip> <폴더>`(= macOS 압축 풀기 엔진)로 풀어 같은 확인(`process.platform !== "darwin"` 이면 이 단계만 건너뛰고 건너뛴 사실을 테스트 이름에 적는다).

**로딩 상태:** 해당 없음(순수 로직).

- [ ] Step 1: 사례를 쓴다 → RED 확인.
- [ ] Step 2: 구현 → GREEN. typecheck·build.
- [ ] Step 3: 커밋 → 커밋만 꺼낸 사본에서 확인.

---

### Task 15: 나누기 — 방식 고르기, 진행률, ZIP 내려받기

먼저 읽는다(전부): 과제 13의 `src/app/extract.ts`·`export-busy.ts`·`download.ts`·`download-text.ts`, 과제 14의 `src/core/zip-store.ts`, `src/core/download-name.ts`(`splitZipName`·`splitEntryName`), `src/ui/ConfirmDialog.tsx`·`EditDialogs.tsx`(대화상자의 포커스 규칙), `ProgressBar.tsx`(`{ label, value, max, detail }`), `PageActionBar.tsx`, `src/app/save-file.ts`.

**Files:**
- Create: `src/core/split-plan.ts`, `src/app/split-run.ts`, `src/ui/SplitDialog.tsx`(+ CSS), `src/ui/SplitProgress.tsx`
- Modify: `src/app/app-store.ts`·리듀서(나누기 상태), `src/app/export-busy.ts`, `wire-app.ts`, `src/ui/PageActionBar.tsx`, `src/App.tsx`(대화상자 자리 — `DocumentDialogs`·`hasDialog`)
- Test: `src/core/split-plan.test.ts`, `src/app/split-run.test.ts`

**Interfaces:**
- Consumes: `subsetState`(`page-ops.ts`), `createZipWriter`·`ZipLimitError`(`zip-store.ts`), `splitZipName`·`splitEntryName`(`download-name.ts`), `EngineClient.build`·`cancelBuild`, `BuildDetail`·`BuildNotice`·`noticeText`, `SaveFile`, `orderedSelection`(`selection.ts`), `exportBusy`(`export-busy.ts`), `ProgressBar`.
- Produces (새로 만든다):
```ts
// core/split-plan.ts
export const MAX_SPLIT_FILES = 500;
export type SplitMode =
  | { readonly kind: "each" }
  | { readonly kind: "every"; readonly n: number }
  | { readonly kind: "before"; readonly starts: readonly number[] };   // 새 파일이 시작되는 자리(0부터)
export interface SplitRange { readonly from: number; readonly to: number }   // 0부터, 양 끝 포함
export function splitRanges(pageCount: number, mode: SplitMode): SplitRange[];
/** 나눌 수 없는 이유(없으면 null) */
export function splitBlocked(pageCount: number, mode: SplitMode): string | null;
export function splitPreview(ranges: readonly SplitRange[]): string;

// app-store.ts
export interface SplitState {
  readonly open: boolean;                                   // 대화상자가 떠 있다
  readonly progress: { readonly done: number; readonly total: number } | null;   // 만드는 중
  readonly error: string | null;
  readonly notices: readonly string[] | null;               // 저장 전 확인할 알림(없으면 null)
}
// AppState 에 split: SplitState 추가

// app/split-run.ts
export interface Splitter { open(): void; close(): void; start(mode: SplitMode): void; cancel(): void; answer(save: boolean): void }
export function createSplitter(deps: { store: AppStore; engine: Pick<EngineClient, "build" | "cancelBuild">; save?: SaveFile }): Splitter;
/** 파일마다의 알림을 하나로 모은다: 종류는 합집합, 개수는 더하고, 원본 목록은 합친다 */
export function mergeNotices(results: readonly { notices: readonly BuildNotice[]; detail: BuildDetail }[]): { notices: BuildNotice[]; detail: BuildDetail };
```

**동작 규칙:**
1. (스펙 4.5) 작업 줄의 [나누기] → 작은 대화상자. 방식 셋(라디오): (가) **쪽마다 한 파일**, (나) **N쪽씩**(숫자 입력, 기본 2), (다) **선택한 쪽 앞에서 나누기** — 선택한 쪽마다 새 파일이 시작된다(선택이 없으면 이 방식은 고를 수 없고 이유를 적는다: `"썸네일에서 새 파일이 시작될 쪽을 먼저 선택하세요"`).
2. `splitRanges`: `each` → 쪽마다 하나. `every` → 앞에서부터 n쪽씩, 마지막은 남은 만큼. `before` → `starts` 를 정리(범위 밖·중복 버림, 오름차순)하고 자리 0 을 늘 시작으로 더해, 시작마다 다음 시작 앞까지.
3. 미리보기 한 줄(`splitPreview`): `"파일 4개: 1–3쪽, 4–6쪽, 7–9쪽, 10쪽"`(쪽 번호는 1부터, 구간은 엔 대시 `–`, 한 쪽짜리는 `"10쪽"`). 구간이 6개를 넘으면 앞 3개 + `"…"` + 마지막 1개: `"파일 120개: 1쪽, 2쪽, 3쪽, …, 120쪽"`. 방식·숫자·선택이 바뀔 때마다 바로 다시 계산한다.
4. 막는 이유(`splitBlocked`) — [나누기] 실행 버튼을 `aria-disabled` 로 막고 미리보기 자리에 이유를 보인다: 결과가 한 개 → `"파일이 하나만 나옵니다. 둘 이상으로 나뉠 때만 나눌 수 있습니다"`. 결과가 `MAX_SPLIT_FILES` 초과 → `"한 번에 500개까지 만들 수 있습니다(지금 1,200개)"`. `n` 이 1 이상의 정수가 아님 → `"쪽 수는 1 이상의 정수로 적어 주세요"`. `before` 인데 `starts` 가 비어 있음 → 1번의 문구.
5. (스펙 4.2·9장 9) 보기 전용 문서에서는 [나누기] 가 막힌다(`VIEW_ONLY_EDIT_REASON`). 다른 만들기가 진행 중이면 `EXPORT_BUSY_REASON`.
6. 실행: 시작할 때의 `present` 를 붙잡아 구간마다 차례로 `engine.build(subsetState(state, 그 구간의 쪽들))` 한다(한 번에 하나). 결과 PDF 를 `splitEntryName(원래 이름, i, 전체 수)` 로 ZIP 에 더한다(`createZipWriter` — 머리와 내용을 조각 목록에 쌓아 `Blob` 하나로 만든다. 내용을 한 번 더 복사하지 않는다). 하나 끝날 때마다 `progress.done` 을 올린다.
7. (스펙 5.5) 진행 표시는 **진행률 바**: 이름표 `"12개 가운데 5개 만드는 중"`, `value = done`, `max = total`, 옆에 [취소]. 시작하자마자 0 으로 보이고, 값은 뒤로 가지 않으며, 다 차면 그 상태로 머무르지 않고 곧바로 다음 단계(알림 확인 또는 저장)로 넘어간다. 만드는 동안 대화상자의 방식 고르기는 막힌다(즉시).
8. [취소] → `engine.cancelBuild()`, 그때까지 만든 것을 버리고 대화상자는 방식 고르기로 돌아간다(오류 표시 없음). 대화상자를 닫는 것(Esc·닫기)도 만드는 중이면 취소다.
9. (스펙 4.5) 결과에도 5장의 저장 규칙이 파일마다 그대로 적용된다. 알림은 `mergeNotices` 로 모아 저장 전에 **한 번** 확인받는다(내려받기와 같은 안내 창 문구. 개수는 파일 전체의 합).
10. 저장: `Blob`(`type: "application/zip"`)을 `splitZipName(원래 이름)` 으로 저장한다. 열린 문서·이력·저장 지점은 바뀌지 않는다. 저장이 끝나면 대화상자를 닫고 포커스를 [나누기] 버튼으로 돌린다.
11. (스펙 4.5) `ZipLimitError("too-large")` → 만들기를 멈추고(`cancelBuild` 는 필요 없다 — 그 파일은 이미 끝났다) `"결과가 4GB 를 넘어 ZIP 하나로 묶을 수 없습니다. 이 편집기는 4GB 를 넘는 ZIP 을 만들지 않습니다."` 를 대화상자에 보인다. 그 밖의 `build` 실패 → 몇 번째 파일에서 실패했는지와 기존 실패 문구 + [다시 시도](처음부터).
12. 대화상자: 1단계 대화상자의 포커스 규칙(열릴 때 안으로, 닫힐 때 연 버튼으로, 안에서 Tab 이 돈다, Esc 로 닫기)을 따른다. 라디오 묶음은 `fieldset` + `legend`, 숫자 입력에는 이름표, 미리보기·이유는 `aria-live="polite"`. 대화상자가 떠 있는 동안 문서 단축키는 기존 `swallowsInDialog` 규칙을 따른다.

**시험 사례:**
- `splitRanges(10, { kind: "every", n: 3 })` → `[0–2, 3–5, 6–8, 9–9]`. `(10, each)` → 10개. `(10, { kind: "every", n: 10 })` → `[0–9]`. `(10, { kind: "every", n: 99 })` → `[0–9]`.
- `splitRanges(10, { kind: "before", starts: [3, 7] })` → `[0–2, 3–6, 7–9]`. `starts: [0]` → `[0–9]`. `starts: [7, 3, 3, 42, -1]` → `[0–2, 3–6, 7–9]`. `starts: [0, 5]` → `[0–4, 5–9]`.
- `splitPreview([0–2, 3–5, 6–8, 9–9])` → `"파일 4개: 1–3쪽, 4–6쪽, 7–9쪽, 10쪽"`(스펙의 문구 그대로). 120개의 한 쪽짜리 → `"파일 120개: 1쪽, 2쪽, 3쪽, …, 120쪽"`. 6개는 줄이지 않는다.
- `splitBlocked(10, { kind: "every", n: 10 })` → 한 개 문구. `(10, { kind: "every", n: 0 })`·`n: 1.5`·`n: NaN` → 정수 문구. `(600, each)` → `"한 번에 500개까지 만들 수 있습니다(지금 600개)"`. `(500, each)` → null. `(10, { kind: "before", starts: [] })` → 선택 문구. `(10, { kind: "before", starts: [0] })` → 한 개 문구. `(1, each)` → 한 개 문구.
- `mergeNotices`: `[{ notices: ["bookmarks-removed"], removedBookmarks 2 }, { notices: ["bookmarks-removed","tags-removed"], removedBookmarks 1 }]` → 종류 둘, `removedBookmarks 3`. 빈 입력 → 빈 알림.
- `split-run`(가짜 엔진): 10쪽·`every 3` → `build` 4번(차례로, 앞 것이 끝난 뒤 다음), 넘어간 상태의 순서가 구간과 같다. `progress` 가 `0/4 → 1/4 → … → 4/4` 로만 움직인다. 저장된 Blob 을 `zipStored` 와 같은 규칙으로 읽으면(테스트에서 끝 기록·중앙 목록을 풀어) 이름이 `문서-1.pdf`…`문서-4.pdf`, 내용이 가짜 엔진이 준 바이트. 저장 이름 `문서-나누기.zip`. 이력·`saved` 그대로.
- 12개로 나누면 이름이 `-01`…`-12`.
- 둘째 파일을 만드는 중 `cancel()` → `cancelBuild` 1번, 저장 없음, `progress === null`, `error === null`, 그 뒤 `build` 가 더 불리지 않는다.
- 셋째 `build` 가 `internal` 로 실패 → `error` 에 `"3번째"` 가 들어 있고 저장 없음. `start` 를 다시 부르면 처음부터.
- 알림이 있는 결과 → `notices` 가 채워지고 저장은 `answer(true)` 뒤에. `answer(false)` → 저장 없음.
- 가짜 엔진이 준 결과의 크기 합이 한도를 넘게 꾸민 경우(쓰개를 가짜로 바꿔 `ZipLimitError("too-large")` 를 던지게) → 4GB 문구, 저장 없음.
- 보기 전용·다른 만들기 진행 중 → `start` 가 아무것도 하지 않는다.

**브라우저에서 확인할 것:**
- 10쪽 문서: 방식마다 미리보기가 스펙의 문구 꼴로 바뀐다. N 을 10 으로 하면 실행 버튼이 막히고 이유가 보인다. 선택 없이 (다)는 고를 수 없다.
- 3쪽씩 나누기 → 진행률 바가 0 에서 차오르고 `…-나누기.zip` 이 내려온다. 내려받은 파일을 `unzip -t` 로 확인하고, 풀어서 PDF 넷의 쪽 수(3·3·3·1)와 글자를 `pdfinfo`·`pdftotext` 로 본다. Finder 에서 두 번 눌러 푸는 확인은 사람이 할 목록에 넣는다.
- 100쪽 문서를 쪽마다 나누기 → 진행률 바와 [취소] 가 보이고, 도중 [취소] → 방식 고르기로 돌아간다. 다시 실행하면 끝까지 된다.
- 선택한 쪽 앞에서 나누기: 4쪽·8쪽을 선택 → `1–3쪽, 4–7쪽, 8–10쪽`.
- 키보드만으로 대화상자를 열고 방식을 고르고 실행·취소할 수 있다. 닫으면 포커스가 [나누기] 버튼에 있다. 접근성 트리에 `progressbar` 와 값이 있다.
- 나눈 뒤 열린 문서와 실행 취소 상태가 그대로다.

**로딩 상태:** 나누기 → **진행률 바**(사용자가 시작했고 파일 수를 알며 하나 끝날 때마다 진행을 받는다) + [취소], 즉시 표시, 단조 증가, 100% 에서 바로 다음 단계. 한 파일 안의 진행은 알 수 없어 따로 표시하지 않는다(전체 진행만). 오류 → 문구 + 다시 시도. 미리보기는 동기 계산이라 기다림 없음.

- [ ] Step 1: `split-plan.test.ts`·`split-run.test.ts` 를 쓴다 → RED 확인.
- [ ] Step 2: `split-plan.ts` → 상태·리듀서 → `split-run.ts` → `SplitDialog`·`SplitProgress` → 작업 줄 연결 순으로 구현.
- [ ] Step 3: `npm test`·typecheck·build GREEN. 브라우저 확인.
- [ ] Step 4: 커밋 → 커밋만 꺼낸 사본에서 확인.

---

### Task 16: 검증 스크립트, 성능 재기, 접근성 점검, 문서

먼저 읽는다(전부): `scripts/verify-roundtrip.mjs`, `scripts/verify/` 의 모든 파일(`chrome-path.mjs`·`chrome-stage.mjs`·`compare-page.mjs`·`judge.mjs`·`poppler.mjs`·`proc.mjs`·`raster.mjs`·`report.mjs`·`retry.mjs`·`rewrite-child.mjs`)과 그 테스트, `docs/verification/stage1.md`(형식·보안 정책 확인·접근성 점검 방법), `README.md`, `docs/stage2-notes.md`, 스펙 6.2·6.3, 사전 검증 보고서(결정 P3 의 `rotate-check`, P8), 이 계획의 "스펙에 대한 질문과 내가 정한 답".

**Files:**
- Create: `scripts/verify-edits.mjs`, `scripts/verify/edit-sequence.mjs`, `scripts/verify/edit-sequence.test.mjs`, `scripts/verify/edit-child.mjs`, `scripts/verify/leak-check.mjs`, `scripts/verify/leak-check.test.mjs`, `scripts/perf-stage2.mjs`, `docs/verification/stage2.md`, `docs/stage3-notes.md`
- Modify: `package.json`(`scripts` 만: `verify` 가 다시 쓰기 검증 뒤 편집 열 검증을 잇고, `verify:edits` 를 더한다. 의존성은 건드리지 않는다), `scripts/verify/chrome-stage.mjs`·`compare-page.mjs`(쪽 짝을 받아 비교하게), `README.md`, `docs/stage2-notes.md`
- 산출물(커밋하지 않는다): `verification-out/edits-<날짜>.md`·`.json`, `verification-out/manual/`

**Interfaces:**
- Consumes: `openDocument`(`src/engine/open.ts`), `buildDocument`(`src/engine/build.ts`), `createDocState`·`isPristine`, `movePages`·`deletePages`·`rotatePages`·`insertSource`·`insertBlank`·`subsetState`(`src/core/page-ops.ts`), `createHistory`·`commit`·`undo`·`redo`(`src/core/history.ts`), `splitRanges`(`src/core/split-plan.ts`), `zipStored`(`src/core/zip-store.ts`), `appearsAnywhere`(`src/engine/test-support/leak-search.ts`), `runWatched`(`proc.mjs`), `popplerRender`·`popplerPageCount`·`POPPLER_DPI`(`poppler.mjs`), `diffPixels`·`inkPixels`·`readPpm`(`raster.mjs`), `isBlankPage`·`judgeDoc`(`judge.mjs`), `PDFJS_RETRIES`·`pagesToRetry`·`applyRetry`(`retry.mjs`), `startCompareServer`·`comparePdfjs`(`chrome-stage.mjs`), `summarize`·`decideExitCode`·`toMarkdown`(`report.mjs`).
- Produces (새로 만든다):
```js
// scripts/verify/edit-sequence.mjs
export function mulberry32(seed);                       // () => [0,1) 난수
/** 씨앗으로 정해지는 편집 열을 실제 core 함수로 적용한다 */
export function runEditSequence({ seed, base, insertables, steps });
// → { state, history, log: [{ op, args }], blanks: [{ id, width, height }] }
//   base: SourceInfo, insertables: SourceInfo[] (쪽 수를 아는 끼워 넣을 문서들)

// scripts/verify/leak-check.mjs
/** 원본 쪽마다 "그 쪽에만 있는" 글자 줄(12자 이상)을 고른다 */
export function uniqueLines(pageTexts);                 // string[][] → string[][]
/** 지운 쪽의 고유 줄 가운데 결과에서 나온 것 */
export async function leakedLines({ resultBytes, resultText, deletedLines, password });
```

**동작 규칙:**
1. (스펙 6.2 보이는 것 = 저장되는 것) `runEditSequence`: 씨앗 고정 난수로 `steps` 번(기본 30) — 옮기기·삭제·회전·끼워 넣기·빈 쪽을 섞고, 사이사이 실행 취소·다시 실행을 넣는다(확률은 스크립트 상수로 두고 보고서에 적는다. 한 열에 다섯 편집 종류가 모두 한 번 이상 나오게 한다 — 안 나왔으면 끝에 그 종류를 덧붙인다). 모든 편집은 `src/core` 의 실제 함수와 `History` 로 한다(화면과 같은 길). 같은 씨앗은 같은 열을 낸다.
2. 대상: 1단계 `verify` 와 같은 목록(fixture 의 암호 없는 것·암호 있는 것, `samples/public/*.pdf`)과 같은 한도(50MB·시간 제한). 끼워 넣을 문서는 fixture 둘(`en-times.pdf`, `ko-pretendard.pdf`). 문서마다 **자식 프로세스 하나**(`edit-child.mjs`)로 돌려 끝날 때 메모리를 돌려준다. 한 번에 문서 하나.
3. 문서마다 확인하는 것:
   - (가) 쪽 수·순서: 결과의 쪽 수 = `state.order.length`(poppler 와 PDF.js 둘 다).
   - (나) 화소: 결과의 쪽 가운데 표본(첫 쪽, 마지막 쪽, 회전이 더해진 쪽 최대 3장, 끼워 넣은 쪽 최대 2장, 그 밖에 씨앗으로 고른 쪽 — 합쳐 최대 8장)을 그려, "화면이 그 자리에 보여 주는 쪽"과 **화소 단위로 같은지** 본다. poppler: 결정 P3 `rotate-check` 가 `raster-rotate` 면 원본 쪽 그림을 90° 단위로 돌린 것과 비교, `unrotate-compare` 면 결과 쪽의 `/Rotate` 를 원본 값으로 되돌린 사본을 그려 원본 쪽 그림과 비교하고 `/Rotate` 값(원본 + 더한 회전)은 따로 대조한다. PDF.js: 원본 문서의 그 쪽을 `getViewport({ rotation: 절대 회전 })` 으로 그린 것과 결과 쪽을 기본 회전으로 그린 것을 비교한다(화면과 같은 길). 다시 그리기 규칙은 1단계 그대로(`PDFJS_RETRIES`·`pagesToRetry`·`applyRetry`).
   - (다) 빈 쪽: 결과의 그 자리가 빈 쪽이고(`isBlankPage`) 크기가 맞다.
   - (라) 지운 내용 없음(스펙 6.2): 지운 원본 쪽의 고유 줄(`uniqueLines`)이 결과의 `pdftotext` 전체와 `appearsAnywhere`(모든 스트림을 푼 것 + 날바이트)에서 나오지 않는다. 그리고 결과의 간접 객체 수가 "아무것도 지우지 않고 다시 쓴 것"보다 적거나 같다(쪽을 지웠으면 적다). 고유 줄이 하나도 없는 쪽(그림만 있는 쪽)은 "글자로 확인 못 함"으로 세어 보고서에 수를 적는다.
   - (마) 실행 취소(스펙 6.2): 편집 열을 끝까지 `undo` 하면 `isPristine` 이고 `buildDocument` 결과가 원본 바이트와 같다.
   - (바) 암호(스펙 6.2): 암호 fixture 의 결과는 암호 없이 열리지 않고(`pdftotext` 실패) 같은 암호로 열린다.
   - (사) ZIP(스펙 6.2): fixture 하나를 `splitRanges(쪽 수, { kind: "every", n: 2 })` 로 나눠 `zipStored` 로 묶은 것이 `unzip -t` 를 통과하고, 풀어 낸 PDF 각각의 쪽 수와 글자가 그 구간과 같다.
4. 보고서: `verification-out/edits-<날짜>.md`·`.json` — 문서별 씨앗·편집 열 요약·각 기준의 통과/실패/건너뜀과 이유, 합계. 실패가 하나라도 있으면 종료 코드가 0 이 아니다(1단계 `decideExitCode` 의 원칙: 건너뜀은 실패가 아니지만 수를 적는다). 깨지는 문서는 원인을 고치거나, 못 고치면 **그 문서에서 저장을 막는 길**이 있는지 확인하고 사실대로 적는다(스펙 7장 — 조용히 깨진 파일을 주지 않는다).
5. `npm run verify` = 1단계 다시 쓰기 검증 → 편집 열 검증(차례로). `npm run verify:edits` = 편집 열 검증만.
6. (스펙 6.2) "바탕 문서의 것이 남음"의 자동 확인은 과제 7의 fixture 시험이 맡는다(이 과제는 그 시험 이름을 문서에 적는다). 사람이 Acrobat·미리보기에서 볼 파일을 `verification-out/manual/` 에 만든다: `richDoc` 에서 쪽3·8 을 지운 결과, 양식 문서를 끼워 넣은 결과, 암호 문서를 편집한 결과, 나누기 ZIP 하나.
7. (스펙 6.3 성능 — 재서 기록한다. 넘으면 고치거나 사실대로 적는다) `scripts/perf-stage2.mjs` 는 재는 데 쓸 3,000쪽·100쪽 합성 문서를 `verification-out/perf/` 에 만들고 엔진 쪽 수치(100쪽 문서 쪽 하나 삭제 뒤 저장 시간 3회)를 낸다. 화면 쪽은 `npm run build` 뒤 `npm run preview` 에 Playwright(격리 컨텍스트)로 붙어 잰다:
   - 편집 반영: 3,000쪽 문서에서 삭제(Delete 키)·회전(버튼)·옮기기(Alt+↓) 각 5회, 입력부터 다음 그리기까지를 Event Timing(`PerformanceObserver` `type: "event"`)으로 — 기준 100ms 안.
   - 끌기: 3,000쪽 문서에서 썸네일을 5초 동안 끌며(저절로 스크롤 포함) `PerformanceObserver` `type: "longtask"` 로 50ms 넘는 멈춤 수 — 기준 0.
   - 저장: 100쪽 문서 내려받기의 누름부터 저장 직전까지 — 기준 2초 안. 넘으면 진행 문구와 [취소] 가 보이는지 확인.
   브라우저가 이 관측 종류를 지원하지 않으면 그 사실과 대신 쓴 방법을 적는다. 합성 이벤트로 잰 것임을 적고, 실제 마우스 확인은 사람이 할 목록에 넣는다.
8. 접근성 점검(1단계 `docs/verification/stage1.md` 5절과 같은 방법으로): 새 화면 전부 — 쪽 목록(listbox·option·`aria-selected`), 작업 줄(toolbar·roving·`aria-disabled` 와 이유), 편집 알림, 끼워 넣는 줄(status), 나누기 대화상자(포커스 가두기·라디오·진행률 바 속성), 파일 놓기 문구. 키보드만으로 2단계 기능 전부를 한 번씩 해 본다. 새로 쓴 색 토큰의 대비(글자 4.5:1, 경계·표시 3:1)를 계산해 적는다. `prefers-reduced-motion: reduce` 에서 새 움직임이 꺼지는지 본다.
9. 1단계 통과 기준 유지(스펙 6.2 마지막 줄): 다시 쓰기 화소 검증(5번의 `verify`), 보안 정책(`stage1.md` 3절의 확인을 preview 에서 다시 — 같은 출처 밖 요청 0), 접근성 점검.
10. 문서:
    - `README.md`: "2단계에서 되는 것 / 안 되는 것"(스펙 2.1·2.2), 단축키 표(새 것 포함), 알려진 한계, 검증 명령(`verify:edits`).
    - `docs/verification/stage2.md`: `stage1.md` 와 같은 짜임 — 실행한 명령과 결과, 편집 열 검증 요약, 지운 내용 검사, 성능 수치, 접근성, 수동 확인용 파일, **사람이 해야 하는 확인**(Acrobat·미리보기에서 책갈피·양식·링크, Finder 로 ZIP 풀기, 실제 마우스로 끌어 옮기기, macOS Chromium 밖의 브라우저), **확인하지 못한 것**.
    - `docs/stage3-notes.md`(새로): 3단계에 넘길 것 — 2단계가 남긴 확장 지점(쪽 내용이 바뀌면 캐시 키에 내용 판을 더할 자리, `ViewPage`, `settleDependents`, `BuildDetail`), 남은 결정(F15 찾기 표시 등 `stage2-notes.md` 2절에서 아직 열려 있는 것), 알려진 한계(엔진이 못 여는 문서의 큰 그림 쪽을 모름, 나누기는 파일마다 바탕 문서를 새로 읽음 — 수치, 구조 정보를 통째로 뺌 등 실제로 남은 것만).
    - `docs/stage2-notes.md`: 맨 위에 "2단계에서 처리한 항목"(R3-1·F16·F17 등 실제로 끝낸 것과 커밋)과 `docs/stage3-notes.md` 로 이어진다는 한 줄을 더한다. 본문은 지우지 않는다.

**시험 사례** (`scripts/**/*.test.mjs` — `npm test` 가 돌린다):
- `mulberry32(1)` 의 첫 값 다섯 개가 실행마다 같다. 씨앗이 다르면 다르다. 값이 `[0, 1)`.
- `runEditSequence({ seed: 7, base: 10쪽, insertables: [3쪽, 2쪽], steps: 30 })` 를 두 번 → `log` 와 `state.order` 가 같다. `log` 에 `move`·`delete`·`rotate`·`insert`·`blank`·`undo`·`redo` 가 모두 한 번 이상 있다. 결과 `state.order.length >= 1`. `history` 를 끝까지 `undo` 하면 `isPristine`.
- 씨앗 1~50 을 돌려도 예외가 없다(쪽이 하나 남았을 때의 삭제, 같은 문서를 두 번 끼워 넣으려는 경우 등은 열 생성기가 피하거나 새 원본 번호를 쓴다).
- `uniqueLines([["공통 머리말입니다 길게", "첫 쪽에만 있는 긴 문장"], ["공통 머리말입니다 길게", "둘째 쪽에만 있는 문장"]])` → `[["첫 쪽에만 있는 긴 문장"], ["둘째 쪽에만 있는 문장"]]`. 12자 미만 줄은 빠진다. 앞뒤 공백을 떼고 비교한다.
- `leakedLines`: 결과 글자에 지운 줄이 들어 있으면 그 줄을 돌려주고, 없으면 빈 배열.

**실행해서 확인할 것:**
- `npm run verify:edits` 를 한 번 돌린다(다른 무거운 일과 겹치지 않게). 요약(대상 수, 통과·실패·건너뜀, 실패 원인)을 `docs/verification/stage2.md` 에 옮긴다.
- 일부러 깨뜨려 검증이 잡는지 본다(1단계의 양성·음성 대조와 같은 뜻): ① `hollowStrayPages`·`sweepUnreachable` 호출을 잠시 빼면 (라)가 실패한다, ② 회전을 적용하지 않게 하면 (나)가 실패한다. 확인한 뒤 되돌리고, 되돌린 것을 `git diff` 로 확인한다. 결과를 문서에 적는다.
- `npm run verify`(전체)를 한 번 돌려 1단계 기준이 유지되는지 본다.
- 성능·접근성·보안 정책 확인을 하고 수치를 적는다.

**로딩 상태:** 해당 없음(스크립트·문서). 스크립트는 문서마다 한 줄씩 진행을 표준 출력에 적는다(`n/N 문서 이름 … 결과`).

- [ ] Step 1: `edit-sequence.test.mjs`·`leak-check.test.mjs` 를 쓴다 → RED 확인.
- [ ] Step 2: `edit-sequence.mjs`·`leak-check.mjs` 구현 → GREEN.
- [ ] Step 3: `edit-child.mjs`·`verify-edits.mjs`·`chrome-stage.mjs`/`compare-page.mjs` 확장·`package.json` 스크립트를 쓴다. fixture 둘로 먼저 돌려 본 뒤 전체를 돌린다.
- [ ] Step 4: 양성·음성 대조(일부러 깨뜨리기)를 하고 되돌린다.
- [ ] Step 5: `perf-stage2.mjs` 와 화면 성능 재기, 접근성 점검, 보안 정책 재확인.
- [ ] Step 6: `README.md`·`docs/verification/stage2.md`·`docs/stage3-notes.md`·`docs/stage2-notes.md` 를 쓴다. 적은 수치·결과는 모두 이 과제에서 실제로 돌린 출력에서 옮긴다(돌리지 못한 것은 "확인하지 못한 것"에).
- [ ] Step 7: `npm test`·typecheck·build GREEN. 커밋 → 커밋만 꺼낸 사본에서 확인.

---

## 스펙 요구사항 대조표

### 2.1 넣는 것

| 스펙 2.1 의 줄 | 과제 |
|---|---|
| 쪽 선택(한 장·여러 장·범위) | 4(모델), 8(상태), 10(화면) |
| 순서 바꾸기(끌기, 키보드) | 3(`movePages`), 11 |
| 삭제(마지막 한 장은 못 지움) | 3(`deletePages`), 10 |
| 회전(왼쪽·오른쪽 90°) | 3(`rotatePages`), 9(그리기), 10 |
| 끼워 넣기·합치기 | 3(`insertSource`), 5(엔진 원본), 6·7(저장), 12 |
| 빈 쪽 추가 | 3(`insertBlank`), 6, 9(`BlankPageView`), 12 |
| 추출 | 3(`subsetState`), 13 |
| 나누기(ZIP) | 14, 15 |
| 실행 취소·다시 실행 | 3, 4(`afterEdit`), 8 |
| 암호 판정 맞대기(R3-1) | 1-⑥, 2, 12(끼워 넣기 거절) |
| 엔진 작업 취소(F17) | 5, 13, 15 |
| PDF.js 큰 그림 상한(F16) | 1-⑦, 5(`largeImagePages`), 9 |

### 3장 쪽 상태와 편집 기록

| 규칙 | 과제 |
|---|---|
| 원본 여러 개, `DocState.base` | 3 |
| `PageState.rotation`, 빈 쪽 `kind: "blank"` | 3 |
| 쪽 고유 번호를 다시 쓰지 않음 | 3(규칙 11), 12(빈 쪽 번호·원본 번호 카운터) |
| 편집 하나 = 이력 한 칸(여러 장도) | 3, 10, 11, 12 |
| 선택은 이력에 넣지 않음, 실행 취소 뒤 건드린 쪽 선택·이동 | 4, 8 |
| `isPristine` 이 새 필드까지 판정, 되돌리면 원본 그대로 내려받기 | 3, 6, 13 |
| 이력 상한·저장 지점 규칙 유지 | 8(기존 `history.ts` 그대로), 13 |
| 끼워 넣은 원본 바이트 놓기 | 3(`sourcesInHistory`), 8(`watchSourceRelease`), 5(`dropSource`) |
| 순수 연산 다섯, 바뀐 것 없으면 같은 객체 | 3 |

### 4장 화면

| 규칙 | 과제 |
|---|---|
| 4.1 선택(마우스·키보드·표시·접근성) | 4, 10 |
| 4.1 작업 줄(버튼 일곱, 대상 이름표, `aria-disabled`, roving) | 10(회전·삭제), 12(빈 쪽·끼워 넣기), 13(추출), 15(나누기) |
| 4.1 끌어 옮기기(줄 표시, 저절로 스크롤, Esc, 놓는 순간 반영) | 11 |
| 4.1 키보드로 옮기기와 상태 알림 | 11 |
| 4.1 다른 PDF 끌어다 놓기(자리에 따라 뜻이 갈림, 두 문구) | 12 |
| 4.1 단축키(Delete·Backspace, Ctrl/⌘+[ ]) | 10 |
| 4.2 엔진 없이 바로 반영, 원본 회전 + 더한 회전 | 9 |
| 4.2 캐시 키, 순서만 바뀐 쪽은 다시 그리지 않음 | 9 |
| 4.2 편집 뒤 스크롤 | 4(`afterEdit`·`scrollKeepingAnchor`), 8, 9 |
| 4.2 찾기 다시 하기, 글자 선택 풀기 | 8, 9 |
| 4.2 한 줄 알림 + [실행 취소] | 4(문구), 8, 10(`EditToast`) |
| 4.2 보기 전용에서 모두 막힘 | 10, 11, 12, 13, 15 |
| 4.3-1 받는 길·넣을 자리·이름표 | 12 |
| 4.3-2 같은 검사·진단·암호 창 | 12 |
| 4.3-3 넣을 수 없는 문서 | 12, 2 |
| 4.3-4 제한 문서는 경고하고 넣음 | 12 |
| 4.3-5 스켈레톤 줄·[취소]·파일마다 한 칸·실패 알림 | 12 |
| 4.3-6 한도 | 12(쪽 수는 "스펙에 대한 질문" 1번) |
| 4.4 빈 쪽의 자리와 크기 | 9(`visibleSizePt`), 12 |
| 4.5 추출(이름, 문서 불변) | 13 |
| 4.5 나누기(방식 셋, 미리보기, 이름·자릿수, 한 개면 막기, 500개) | 15, 13(이름) |
| 4.5 ZIP(stored, 직접 구현, 4GB, `unzip -t`·macOS) | 14, 15, 16 |
| 4.5 추출·나누기에도 5장 규칙 | 13, 15(같은 `buildDocument`) |

### 5장 저장

| 규칙 | 과제 |
|---|---|
| 5.1 원본 그대로면 원본 바이트, 아니면 전체 다시 쓰기 | 6 |
| 5.1 바탕 문서의 틀 유지 | 6 |
| 5.1 새로 읽은 사본에 저장(세션 문서 불변) | 6, 1-⑧ |
| 5.1 여러 원본(`addSource`·`dropSource`), 암호를 함께 기억·버림 | 5 |
| 5.2 순서·삭제(한 층 쪽 트리, 상속 속성 내려 적기) | 6, 1-① |
| 5.2 회전 | 6 |
| 5.2 끼워 넣은 쪽(자원 한 벌) | 6, 1-② |
| 5.2 빈 쪽 | 6 |
| 5.2 지운 쪽의 내용 | 6(빈 껍데기·닿는 객체만·나눠 쓰는 자원 정리), 7(붙드는 것 정리), 1-③, 16 |
| 5.2 책갈피 | 7 |
| 5.2 링크 | 7, 1-② |
| 5.2 이름 있는 목적지 | 7 |
| 5.2 양식(바탕) | 7 |
| 5.2 양식(끼워 넣은 문서) | 7, 1-④ |
| 5.2 주석 | 7(시험으로 확인) |
| 5.2 구조 정보·글 흐름·쪽 이름표 | 7, 1-⑤ |
| 5.2 문서 정보 | 6 |
| 5.2 첨부·스크립트 | 6(바탕 카탈로그를 그대로 두고, 끼워 넣는 문서는 쪽만 복사) |
| 5.3 암호는 바탕 문서 규칙만 | 6 |
| 5.3 끼워 넣은 문서의 암호·제한 안 걸림(알림) | 7, 12 |
| 5.3 서명 무효(알림) | 7 |
| 5.3 암호 판정 맞대기 | 2, 12 |
| 5.4 새 알림 다섯 | 7(만들기·문구), 13(안내 창) |
| 5.5 저장의 기다림·실제 취소 | 5, 13 |
| 5.5 나누기 진행률 바 | 15 |
| 5.5 끼워 넣기 스켈레톤 줄, 추출 표시 | 12, 13 |
| 5.5 `maxImageSize` 와 걸린 쪽 알림 | 5, 9, 1-⑦ |

### 6장 검증

| 규칙 | 과제 |
|---|---|
| 6.1 ①~⑧ | 1 |
| 6.2 보이는 것 = 저장되는 것 | 16 |
| 6.2 지운 내용 없음 | 6·7(단위 시험), 16(표본 전체) |
| 6.2 바탕 문서의 것이 남음 | 7(자동), 16(사람이 볼 파일) |
| 6.2 암호, R3-1 재현 입력 | 2, 6, 16 |
| 6.2 실행 취소 | 6, 16 |
| 6.2 ZIP | 14, 16 |
| 6.2 1단계 기준 유지 | 6·7(`npm run verify`), 16 |
| 6.3 성능 셋 | 16(재기), 9·11(끊기지 않게 만드는 규칙), 1-⑧ |
| 7장 위험 대응 | 6(저장 실패로 알림), 12(합계 한도·원본 놓기), 16(기록·사람이 할 확인) |
| 8장 1단계에서 바뀌는 것 | 3, 5, 6, 9, 10, 12, 2, 16 |

## 과제 사이 이름 일관성 점검

이 계획을 다 쓴 뒤 과제끼리 주고받는 이름을 맞대어 보았다.

- `PageState`(`SourcePage | BlankPage`)·`DocState.base`·`sameSequenceAsBase`: 과제 3이 만들고 6·7·9가 쓴다.
- `EditRecord`·`attachEditRecord`·`editRecordOf`: 과제 3 → 4(`afterEdit`·`editToastText`) → 8.
- `subsetState`: 과제 3 → 13·15·16. `sourcesInHistory`: 과제 3 → 8.
- `Selection`·`selectOnly`·`toggleSelection`·`selectRange`·`selectAll`·`pruneSelection`·`orderedSelection`·`actionTargets`: 과제 4 → 8·10·11·13·15.
- `afterEdit`·`AfterEdit`·`scrollKeepingAnchor`: 과제 4 → 8(`EditScroll` 을 채움)·9(스크롤 적용).
- `editToastText`·`actionLabel`·`insertPointLabel`·`blankPointLabel`·`VIEW_ONLY_EDIT_REASON`·`DELETE_ALL_REASON`·`INSERTING_EDIT_REASON`: 과제 4 → 8·10·12·13·15.
- `EngineClient.addSource`·`dropSource`·`cancelBuild`, `EngineErrorCode` 의 `"cancelled"`, `OpenResult.largeImagePages`, `MAX_IMAGE_PIXELS`: 과제 5 → 8·9·12·13·15.
- `buildDocument(sources, state, opts)`: 과제 5가 부르는 모양을 정하고 6이 구현, 16이 쓴다. `PageRebuild`·`rebuildPages`·`hollowStrayPages`·`pruneSharedResources`·`sweepUnreachable`·`richDoc`·`appearsAnywhere`: 과제 6 → 7·16.
- `BuildNotice`(여섯 추가)·`BuildDetail`·`noticeText(notice, detail, nameOf)`: 과제 7 → 12(경고 문장)·13·15(`mergeNotices`).
- `LoadedSource`·`OpenDocument.sources`·`EditNotice`·`EditScroll`·`baseSource`·`pageCountOf`·`currentPageId`·`watchSourceRelease`: 과제 8 → 9·10·12.
- `insert-commit` 동작: 과제 8의 Interfaces 에는 넣지 않았고 과제 12가 만든다(과제 8의 `watchSourceRelease` 는 "이력에 없는 원본이 `sources` 에 있는 순간"이 생기지 않는다는 전제에 기대며, 그 전제를 지키는 것이 `insert-commit` 이다).
- `ViewPage`·`viewPages`·`visibleSizePt`·`textKey`·`DrawSource`·`renderKey(scale, dpr, rotation)`·`forget`: 과제 9 → 10·12.
- `PageEdit`(`describe`·`rotate`·`remove` → 11이 `move`·`moveByKey`, 12가 `addBlank`·`insertPoint` 를 더함)·`panelTargets`·`PageActionKind`: 과제 10 → 11·12·13.
- `dropSlot`·`slotBefore`·`DropLine`: 과제 11 → 12(파일을 패널에 놓을 때).
- `encryptionAgrees`·`"encryption-mismatch"`: 과제 2 → 12.
- `extractName`·`splitZipName`·`splitEntryName`·`exportBusy`·`EXPORT_BUSY_REASON`: 과제 13 → 15.
- `createZipWriter`·`zipStored`·`ZipLimitError`: 과제 14 → 15·16. `splitRanges`: 과제 15 → 16.

## 스펙에 대한 질문과 내가 정한 답

스펙 문서는 고치지 않았다. 조정자가 확인해 스펙을 개정하거나 사용자에게 보고할 것들이다.

1. **4.3-6 "전체 쪽 수가 1단계의 쪽 수 상한을 넘게 되면 넣지 않고 알린다"** — 1단계에는 넘으면 막는 쪽 수 상한이 없다(`MAX_COMFORT_PAGES = 100` 은 안내만 띄우는 기준이고, 큰 파일 확인은 바이트에만 있다). 문장 그대로면 60쪽 문서 둘을 합칠 수 없고, 전체 설계 2.1("넘으면 경고 후 진행. 여러 PDF 를 합칠 때는 합친 결과 기준")·스펙 6.3 의 3,000쪽 성능 기준과 맞지 않는다. **답:** 쪽 수는 막지 않고 합친 결과 기준으로 1단계의 쪽 수 안내를 띄운다. 바이트 합은 1단계의 큰 파일 확인을 한 번 묻는다(과제 12). 막는 쪽이 맞다면 상한 값을 정해 주어야 한다.
2. **8장 "엔진 요청 종류(`addSource`·`dropSource`·`extract`, 취소)"** — `extract` 요청을 따로 두지 않았다. 고른 쪽만 남긴 상태를 `build` 에 넘기면 5장의 규칙이 한 곳에만 있고 추출·나누기·내려받기가 같은 길을 탄다(과제 13·15). 취소도 요청이 아니라 워커를 끝내는 것이다(9장 12번과 같다).
3. **4.1 "선택이 없으면 지금 보는 쪽에 적용"** 과 키보드 — 썸네일 패널 안에서 Delete·Alt+방향키를 눌렀을 때 선택이 없으면 "지금 보는 쪽"이 아니라 **포커스가 놓인 썸네일의 쪽**에 적용한다(7쪽에 포커스를 두고 Delete 를 눌렀는데 화면 가운데의 3쪽이 지워지면 안 된다). 작업 줄 버튼과 Ctrl/⌘+[ ] (패널 밖)는 스펙대로 지금 보는 쪽이다(과제 10·11).
4. **끼워 넣는 동안의 편집** — 스펙에 없다. 넣을 자리의 기준 쪽이 도중에 사라지지 않게, 끼워 넣는 동안 쪽 편집·실행 취소·다시 실행을 막았다(과제 12, 설계 결정 14).
5. **4.2 캐시 키 "원본 + 원본 쪽 번호 + 회전"** — 쪽 글자(찾기) 캐시는 회전을 키에 넣지 않았다. 글자열은 회전으로 달라지지 않아 돌린 쪽도 다시 읽지 않아도 된다(그림·썸네일·글자층은 회전이 키에 든다 — 과제 9).
6. **5.2 "쪽이 바뀌면 … 쪽 이름표는 지우고"** — "쪽이 바뀌면"을 "결과의 쪽 차례가 바탕 문서와 달라지면"으로 읽었다. 회전만 한 편집에서는 쪽 이름표·구조 정보를 그대로 둔다. 구조 정보는 바탕 문서의 쪽이 지워졌을 때만 뺀다(옮기기·끼워 넣기만으로는 지운 쪽을 가리키는 부분이 생기지 않는다 — 과제 7, 설계 결정 17).
7. **5.4 "책갈피·링크 몇 개가 지워짐(개수)"** — 지운 쪽을 가리키던 것뿐 아니라, 끼워 넣은 쪽의 링크 가운데 대상이 함께 들어오지 않아 지운 것도 같은 수에 센다. 문구를 "대상 쪽이 없어진 … n개를 지웠습니다"로 했다(과제 7).
8. **4.2 "몇 초 뒤 사라지고"** — 6초로 정했다. 포인터가 올라가 있거나 포커스가 안에 있으면 시간을 세지 않는다. 실행 취소·다시 실행 뒤에는 버튼 없는 알림("실행 취소했습니다")을 같은 자리에 보인다(과제 8·10).
9. **5.5 "상한에 걸린 그림 … 걸린 쪽에 알림"** — PDF.js 가 어느 쪽에서 그림을 뺐는지 알려 주지 않아 엔진이 그림 크기를 세어 알린다. 엔진이 열지 못하는(보기 전용) 문서에서는 걸린 쪽을 알 수 없다(과제 5·9, 문서의 한계에 적는다).
10. **5.2 "지운 쪽의 내용"과 나눠 쓰는 자원 사전** — 여러 쪽이 `/Resources` 사전 하나를 나눠 쓰는 문서에서는 지운 쪽만 쓰던 그림이 그 사전에 이름으로 남아 "닿는 객체"가 된다. 스펙의 "도달 가능한 객체만 쓴다"만으로는 6.2 의 "지운 쪽에만 있던 그림이 나오지 않는다"를 지킬 수 없다. **답:** 남은 쪽의 내용 스트림을 읽어 쓰는 이름을 모으고, 쓰지 않는 항목을 자원 사전에서 뺀다. 읽지 못해 확신할 수 없으면 스펙 7장대로 저장을 실패로 알린다(과제 6 규칙 7-1, 사전 검증 ③에서 표본 전체의 성공률을 잰다). 실패하는 표본이 많으면 조정자에게 보고한다.
11. **4.5 나누기와 5.1 "새로 읽은 사본에 저장"** — 나누기는 파일마다 바탕 문서를 새로 읽으므로 큰 문서를 쪽마다 나누면 오래 걸릴 수 있다. 규칙(정확)을 지키고 진행률 바와 취소로 대응했으며, 사전 검증 ⑧이 파일 하나에 걸리는 시간을 잰다. 수치가 나쁘면 사용자 보고 대상이다.
12. **스펙 머리의 바탕 절 번호** — 머리는 전체 설계 "2.3"을, 5.3 은 "전체 설계 2.2"를 암호 규칙의 출처로 든다. 이 계획은 스펙 5.3 에 적힌 규칙 자체(바탕 문서를 열기 암호로 열었으면 같은 암호를 다시 건다, 편집 제한은 다시 걸 수 없다)를 따랐고 1단계의 `planReencryption` 을 그대로 쓴다.
13. **F15(찾기의 기다림 표시)** — `docs/stage2-notes.md` 2절에 사용자 결정으로 남아 있고 스펙이 다루지 않는다. 이 계획은 건드리지 않고 과제 16이 `docs/stage3-notes.md` 로 넘긴다.

## 의존 관계

| 과제 | 먼저 끝나야 하는 과제 | 같이 진행할 수 있는 과제 |
|---|---|---|
| 1 사전 검증 | 없음 | 3, 4, 14 |
| 2 암호 판정 맞대기 | 1(결정 P6) | 3, 4, 14 |
| 3 쪽 상태·순수 연산 | 없음 | 1, 2, 14 |
| 4 선택·편집 뒤 대상·문구 | 3 | 1, 2, 5, 14 |
| 5 엔진 여러 원본·취소·큰 그림 | 1(결정 P7), 3 | 2, 4, 14 |
| 6 엔진 쪽 다시 짜기·지운 내용 | 1(P1·P2·P3·P8), 2, 5 | 4, 8, 14 |
| 7 엔진 딸린 것·알림 | 6, 1(P2·P4·P5) | 8, 9, 14 |
| 8 앱 상태 | 3, 4, 5 | 6, 7, 14 |
| 9 화면 기반 | 8 | 7, 14 |
| 10 선택·작업 줄·알림·단축키 | 9, 6(편집 결과를 내려받아 확인) | 14 |
| 11 끌어 옮기기·키보드 옮기기 | 10 | 14, 13 |
| 12 끼워 넣기·빈 쪽 | 11(`DropLine`·`dropSlot`), 7, 2 | 13, 14 |
| 13 내려받기 연결·추출 | 7, 10 | 11, 12, 14 |
| 14 ZIP | 없음 | 모든 과제 |
| 15 나누기 | 13, 14 | 12 |
| 16 검증·성능·문서 | 1~15 전부 | 없음 |

같은 파일을 고치는 과제(8·10·12·13·15 가 `src/app/app-store.ts` 와 리듀서를, 10·11·12 가 `ThumbnailPanel.tsx` 와 `page-edit.ts` 를, 10·12·13·15 가 `PageActionBar.tsx` 를 고친다)는 표에서 같이 진행할 수 있다고 한 경우에도 한 사람이 차례로 하거나, 뒤 과제가 앞 과제의 커밋 위에서 시작한다. 구현자를 하나씩 차례로 쓰면 번호 순서가 그대로 안전한 순서다.
