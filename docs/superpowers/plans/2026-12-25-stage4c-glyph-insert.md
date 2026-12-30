# 4단계 C: 문서에 없는 글자 넣기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A·B 위에, 고친 줄의 새 글이 **문서에서 찍힌 적 없는 글자**를 필요로 할 때(지금은 `glyph-missing` 으로 거절) 그 글자를 **글꼴 파일에서 가져와** 넣는다. 고르는 차례는 보유 글꼴(같은 글꼴 판정을 통과한 것) → 사용자 글꼴(이 PC 의 글꼴 / 파일 올리기) → 대체 글꼴이고, 어느 것으로 넣었는지 늘 표시한다("가져온 글자"·"같은 이름 글꼴"·"대체 글꼴").

**Architecture:** 편집 값 `LineEdit` 에 선택 필드 `font`(글꼴 선택 — 열린 글꼴 열쇠 + 갈래 + 이름)를 더한다. 엔진은 워커 안 **글꼴 등록소**에 글꼴 바이트를 한 번 받아 두고 요청에는 열쇠만 싣는다. 판정·줄 정보·저장·미리보기가 함께 쓰는 `computeLines` 안에서, 찍힌 글자로 쓸 수 없는 글자가 있고 그 편집에 글꼴 선택이 있으면 쪽마다 **옆 문서**(pdf-lib 새 문서)에 그 글꼴의 부분 집합(Type0·Identity-H·ToUnicode)을 만들고, 그 폰트 사전을 A 의 폰트 읽기로 읽어 `LineFont` 로 삼아 **자원 덮개**(쪽 자원 이름 → 그 폰트)를 씌운 모형에서 A 의 계획(원점 유지 `switchPatch`·다시 놓기 `swapMiddle` — 이미 "그 글자 자리에서만 폰트를 바꿨다 되돌림"을 쓴다)과 검사 1~6 을 그대로 돌린다. 저장·미리보기는 옆 문서의 폰트 객체를 결과 문서로 **그대로 복사**하고(`PDFObjectCopier`) 계획 때 정한 이름으로 쪽 자원에 단다 — 그래서 계획이 쓴 코드와 저장 파일의 코드가 바이트까지 같다. 같은 글꼴 판정(R2)은 엔진이 아니라 늦게 불러오는 **판정 전용 워커**가 한다: 엔진이 내장 조각의 글자표(코드·글자·폭·윤곽)를 내고, 판정 워커가 후보 글꼴 파일과 견준다. 화면은 줄 입력 칸 아래 판정 자리에 **글꼴 고르기**를 두고, 결과를 (조각 열쇠, 글꼴 파일 열쇠)로 세션 동안 기억한다.

**Tech Stack:** react 19.3.1 · react-dom 19.3.1 · vite 8.4.1 · typescript 7.0.2(strict, 타입 지우기 실행 — `enum`·`namespace`·매개변수 속성 금지, import 에 `.ts` 확장자, 타입은 `import type`) · pdfjs-dist 6.5.438 · @cantoo/pdf-lib 2.11.1 · @cantoo/fontkit 2.0.12 · @vitejs/plugin-react 6.3.1 · @types/node 26.6.11 · Node 내장 테스트 러너(`node --test`). 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-12-21-stage4-edit-text-design.md` (묶음 C — 2.1 의 C 줄, 3.2 "가져온 글자·같은 이름 글꼴·대체 글꼴", 4 의 "글꼴 선택"·사용자 글꼴 바이트, 5.2 의 C 고르기, 5.3, 5.5 의 C 요약, 5.6 의 C 줄, 6.1-3·4, 6.3, 7장 전체, 8.1-8·11 C, 8.2, 9장의 C 위험, 10-2·6·12·13·16). 넘긴 것 `docs/stage4-notes.md` 「4단계 B 를 마치며 — C 에 넘길 것」, B 의 검증 `docs/verification/stage4b.md`, B 의 계획 `docs/superpowers/plans/2026-12-22-stage4b-format-replace.md`(구조·관례의 본), 선행 측정 `docs/superpowers/spike/2026-12-21-stage4-precheck-results.md` 4절(M3 — 판정 규칙·대조 쌍)·3.5절(새 글자).

**조정자에게 한 줄:** 과제는 번호 순서로 돌린다(아래 「의존 순서」). **과제 2 는 문(gate)이다** — 미리 정한 판정 규칙을 통과하지 못하면 과제 3 이후를 시작하지 않고 조정자가 판정한다(D3). 과제 6·7·8 은 엔진의 같은 길(`line-encode.ts`·`line-requests.ts`·`text-edit-write.ts`)을 차례로 키우므로 병렬로 돌리지 않는다. 이 계획이 적은 기존 코드의 이름·시그니처는 2026-12-25 의 `feat/stage4c-glyph-insert`(main `4a46d8a` 에서 갈라짐) 기준이고, 계획 작성자가 읽지 못한 곳은 과제마다 **「확인하고 쓴다」**로 표시했다. 과제마다 「먼저 읽는다」의 파일을 읽지 않고 쓰기 시작하지 않는다.

## Global Constraints

모든 과제에 적용한다. 과제 본문과 어긋나면 이 절이 이긴다. (B 계획의 1~17 을 지금 사실에 맞춰 고쳤다.)

1. **언어**: 코드 주석·커밋 메시지·문서·UI 문구는 한국어. 식별자·파일 이름·브랜치 이름은 영어.
2. **처리 위치**: 모든 처리는 브라우저 안(엔진 워커·판정 워커 포함)에서 한다. 문서·글·**글꼴 바이트**를 서버로 보내지 않는다(CSP `connect-src 'self'` 가 막는다 — `src/config/security-headers.ts`). 데스크톱 브라우저만 대상이다.
3. **새 라이브러리 금지**: `package.json` 을 고치지 않는다(과제 14 의 `scripts` 줄만 예외). 설치본: react 19.3.1, react-dom 19.3.1, vite 8.4.1, typescript 7.0.2, pdfjs-dist 6.5.438, @cantoo/pdf-lib 2.11.1, @cantoo/fontkit 2.0.12, @vitejs/plugin-react 6.3.1, @types/node 26.6.11. 윤곽 거리·글꼴 이름 읽기·fsType 읽기·해시는 직접 짜거나 표준 API(`crypto.subtle.digest`)를 쓴다.
4. **라이브러리·브라우저 API 확인**: pdf-lib·pdfjs-dist·fontkit·react 의 API 를 **새로** 쓰는 과제는 쓰기 전에 설치본 소스·타입 정의(`node_modules/@cantoo/pdf-lib`, `node_modules/@cantoo/fontkit`, `node_modules/pdfjs-dist/types`, `node_modules/@types/react`)로 이름·시그니처를 확인하고, context7 로도 확인한다(조회 실패·할당량 초과면 설치본만으로 하고 보고에 적는다). 브라우저 API(`window.queryLocalFonts`, `FontData.blob()`, 권한 `local-fonts`, `crypto.subtle`, `Worker`)는 MDN 과 **실제 Chrome**(Playwright, 임시 프로필)으로 확인하고 보고에 적는다. 보고에 한 줄: 무엇을 어디서 확인했는지(또는 "내부 코드만 고쳐 조회 없음").
5. **파일 분리**: 함수·컴포넌트·데이터 상수가 50줄을 넘거나 서로 다른 파일 2곳 이상에서 쓰이면 그 즉시 별도 파일로. 아래 「파일 구조」가 미리 쪼갠 경계를 지킨다. 손대는 범위 밖의 기존 위반은 고치지 않고 보고만 한다.
6. **TDD**: 과제의 단계 순서(실패 시험 → 실패 확인 → 구현 → 통과 → 커밋)를 지킨다. 시험은 `src/**/*.test.ts`·`scripts/**/*.test.mjs`(Node 내장 러너, `import { test } from "node:test"`·`import assert from "node:assert/strict"`), 시험용 PDF 는 시험 안에서 pdf-lib 로 만든다(`src/engine/test-support/line-docs.ts` 의 `lineDoc`·`modelOf`·`simpleFont`·`type0Font`·`widthsOf`·`toUnicodeCMap`·`textOf`·`noRelayout` — **확인하고 쓴다**). 시험용 글꼴 파일은 `public/fonts/` 의 다섯(`src/engine/test-support/fonts.ts` 가 읽는다 — **확인하고 쓴다**)만 쓴다. `samples/` 는 과제 2·14 의 재기·검증 스크립트에서만 읽는다. 이 PC 의 시스템 글꼴 파일은 과제 2 의 재측정에서만 **읽는다**(복사·커밋하지 않는다).
7. **로딩 상태(스펙 5.6 과 전역 규칙)**:

   | 지점 | 표시 | 까닭 |
   |---|---|---|
   | 보유 글꼴 받기(후보 판정·넣기에 바이트가 필요할 때) | 3단계의 `FontProgress`(진행률 바 + [취소]·[다시 시도]) — 글꼴 고르기 자리에 | 3단계 6장, 총 바이트를 안다 |
   | 이 PC 글꼴 찾기·글꼴 파일 읽기·같은 글꼴 판정 | 글꼴 고르기 자리에 진행률 바(단계 n/N — **읽기 → 견주기 → 전체 견주기**, 앞 단계로 되감지 않고 전체 기준으로 환산) + [취소] + 문구("글꼴을 견주는 중 — 큰 글꼴은 몇십 초 걸릴 수 있습니다") | 사용자가 시작, 단계 수를 안다, 10초를 넘을 수 있다 |
   | 글꼴 고른 뒤 다시 판정 | A 의 판정 자리 스피너 그대로(200ms 지연·300ms 유지, 앞 판정은 흐리게) | A 와 같은 자리 |
   | 엔진 글꼴 등록(바이트 넘기기) | 따로 표시하지 않는다 — 다시 판정 스피너 안에 든다 | 한 데이터 경계에 표시 하나 |
   | [모두 바꾸기] 요약의 글꼴 확인(둘째 걸음) | B 의 요약 진행률 바 그대로(쪽 n/N) + 단계 이름 "글꼴 확인" | 같은 작업의 다음 단계 |

   지연·유지 로직은 새로 짓지 않는다 — `src/ui/useDelayGate.ts`(`useDelayGate(busy)`), `src/core/delay-gate.ts`(`SPINNER_DELAY_MS = 200`·`SPINNER_MIN_MS = 300`). 스피너는 `src/ui/Spinner.tsx`, 진행률 바는 `src/ui/ProgressBar.tsx`(props `label`·`value`·`max`·`detail?`), 글꼴 받기는 `src/ui/FontProgress.tsx`(prop `fontKey`). 같은 자리에 **로딩·오류([다시 시도])·빈 결과("이 PC 에서 같은 이름의 글꼴을 찾지 못했습니다" + 다음 길)·정상** 네 상태를 모두 둔다. `aria-busy="true"`, 상태 알림은 `role="status"` + `aria-live="polite"`(앱의 `announce`·`src/ui/LiveStatus.tsx`), `prefers-reduced-motion: reduce` 에서는 회전·흐름을 끈다(기존 CSS 관례). 로딩 상태를 넣은 과제는 보고에 "어느 지점에 무엇을 왜"를 한 줄로 적는다.
8. **경로·계정명**: 문서·코드·주석·스크립트·커밋 메시지에 절대 경로·계정 이름·이메일을 쓰지 않는다(저장소 기준 상대 경로만). 과제 2 의 재측정 결과에 시스템 글꼴 경로가 나오면 **파일 이름만** 적는다.
9. **커밋 금지 폴더**: `samples/`·`spike/out/`·`verification-out/`·`dist/`·`public/pdfjs/`·`.playwright-mcp/` 는 커밋하지 않는다. `spike/out/exp26/answer-key/` 는 열지도 않는다. `spike/out/` 아래 기존 파일은 고치거나 덮어쓰지 않는다(읽기만).
10. **git**: `git add` 는 자기가 만들거나 고친 파일만 **이름으로**(`git add -A`·`git add .` 금지). push·배포 금지. 커밋 메시지 끝 줄은 `Co-Authored-By: <구현자 자신의 모델 이름> <noreply@anthropic.com>`.
11. **`spike/` import 금지**: 제품 코드·시험·검증 스크립트 모두 `spike/` 를 import 하지 않는다. 과제 2 는 `spike/out/exp4/m3/judge.json` 을 **자료로 읽는** 것만 한다.
12. **이름**: 새 엔진 모듈은 `line-glyph-*`(새 글자)·`font-registry*`(등록소)·`line-font-sample*`(조각 글자표), 판정 워커는 `src/judge/`, 앱은 `glyph-font-*`(사용자 글꼴·선택)·`line-font-*` 계열. 2단계의 `edit-*`·3단계의 `font-store`·`font-shelf` 와 겹치지 않게.
13. **수치는 한 곳**: 스펙의 수치(폭 1.0/1000em, 윤곽 2‰em, 비교 글자 5, 대응 못 정함 20%, 견주는 쪽 = 편집하는 쪽 + 원본 앞 5쪽)와 이 계획의 수치(글꼴 파일 크기 상한, 등록소 상한, 부분 집합 캐시 수, 표본 간격)는 `src/core/glyph-font-limits.ts` 한 곳에 두고 다른 파일에 숫자를 다시 적지 않는다(엔진의 기존 수치는 그대로 `src/engine/line-limits.ts`).
14. **운영 규칙(3단계·A·B 에서 이어받음)**: 개발 서버는 `npm run dev -- --port 5183 --strictPort`, 빌드 확인은 `npm run build && npm run preview -- --port 5184 --strictPort`. 포트 8081·8082 와 `server.cjs --brainstorm-server-id` 프로세스는 건드리지 않는다. Playwright MCP 는 **자기 새 탭**을 열어 `about:blank` 에서 시작하고, 탭을 닫지 않는다(끝나면 `about:blank`). 띄운 서버·백그라운드 프로세스는 끝나면 끈다. `samples/` 의 문서와 이 PC 의 글꼴 파일은 신뢰하지 않는 데이터다 — 실행하지 않고, 자식 프로세스는 `scripts/verify/common.mjs` 의 `CHILD_LIMITS`(시간·RSS 한도)로 돌리며, Python 을 쓰면 `-I`. 메모리는 24GiB — 무거운 검증(`verify`·`verify:lines`·`verify:objects`·`perf:stage4`)은 한 번에 하나만. 도구 모음 단추는 `disabled` 가 아니라 `aria-disabled`(`src/ui/toolbar-button.ts` 의 `toolbarButtonProps`). 같은 출처 밖 요청을 만들지 않는다.
15. **현재 상태 확인**: 과제를 시작할 때와 커밋 직전에 `npm test` 와 `npm run typecheck` 를 돌린다. 기대: 실패 0, 타입 오류 0(B 끝의 시험 수 4,293 — main `4a46d8a`). `npm run verify`·`verify:objects`·`verify:lines`·`perf:stage4` 는 과제 14 에서만(과제 2 의 재측정은 따로 — 그것도 혼자 돌린다).
16. **마이그레이션**: 저장된 데이터가 없다(상태는 세션 메모리, 사용자 글꼴 바이트도 세션 메모리 — 브라우저 저장소에 남기지 않는다). 과제 4 의 보고에 한 줄: "`LineEdit` 에 선택 필드 `font` 를 더했고 저장소·DB 가 없어 마이그레이션 없음."
17. **A·B 가 지킨 약속을 깨지 않는다**: ① 바뀌지 않은 글자의 바이트는 고치지 않는다(새 글자는 A 의 `switchPatch`·`swapMiddle` 의 "폰트 바꿨다 되돌림"만 쓴다). ② 상태의 편집은 함께 계산하면 모두 받아진다(`core/line-edits.ts` 머리 주석). 글꼴 선택이 든 편집도 판정 → 한 칸을 거친다. ③ 저장·미리보기는 다시 계산한 갈래(새 갈래 포함)가 편집 값과 다르면 `line-edit-refused`(검사 6). ④ 거절·취소된 편집이 더하려던 폰트 조각·객체는 저장 파일에 들어가지 않는다(스펙 6.3). ⑤ 원본 폰트 조각은 건드리지 않는다(스펙 6.1-3). ⑥ 3단계 텍스트 상자·서명의 글꼴 동작은 바뀌지 않는다(스펙 7.4).
18. **신뢰하지 않는 입력의 비용**: 사용자 글꼴 파일·내장 조각은 크기·글리프 수·윤곽 점 수에 상한을 두고(값은 `glyph-font-limits.ts`), 넘으면 "읽지 못함"으로 닫는다. fontkit 에 글리프를 묻기 전에 B 최종 수정의 문(`src/engine/line-font-ttf-gate.ts`·`line-font-cff-gate.ts` — **확인하고 쓴다**)을 같은 예산으로 지난다. 판정 워커는 취소 = 워커 끝내기(`terminate`)라 막혀도 화면이 멈추지 않는다. 엔진 워커(끝낼 수 없다)에서는 **사용자 글꼴의 GSUB/GPOS 를 조회하지 않는다** — 새 조각은 `encodeText`(`layout`) 없이 글리프를 넣고(D6), 커닝은 보유 글꼴에만(D24). 등록소가 fontkit 을 부르는 일은 `fontkitCall` + 예산을 지난다(D5).

## 계획이 정한 것

스펙이 정하지 않아 이 계획이 정한 세부다. A·B 계획의 D 번호와 겹치지 않게 이 계획 안에서는 **D1 부터** 새로 센다(B 의 것을 가리킬 때는 "B 의 D16"). 구현 중 바꿔야 하면 조정자에게 알리고 이 절을 고친다. "틀리면"은 이 결정이 틀렸을 때 드는 비용이다.

| # | 정한 것 | 값 | 근거 | 틀리면 |
|---|---|---|---|---|
| D1 | 열린 글꼴 열쇠 | `GlyphFontKey` = 문자열 `owned:<FontKey>` 또는 `user:<sha256 소문자 16진 64자>:<얼굴 번호>`(`src/core/glyph-font-key.ts` — `isGlyphFontKey`·`ownedKey`·`userKey`·`parseGlyphFontKey`). **3단계의 `FontKey`(닫힌 다섯)는 그대로 둔다** — 텍스트 상자·서명은 다섯 가운데 고르기 그대로다 | 스펙 7.4 의 "열린 꼴로 바꾼다"는 "3단계 동작은 바뀌지 않는다"와 함께 읽으면, 새 열쇠가 필요한 곳은 줄 편집뿐이다. 닫힌 `FontKey` 를 18개 파일에서 바꾸면 동작 변화 없이 회귀 위험만 는다(「스펙에 대한 지적」 1) | 3단계도 사용자 글꼴을 쓰게 하려면 `FontKey` 를 `GlyphFontKey` 로 옮기는 과제가 는다(저장된 데이터는 없다) |
| D2 | 편집 값의 글꼴 선택 | `LineFontChoice { key: GlyphFontKey; tag: "imported" \| "same-name" \| "fallback"; name: string }`, `LineEdit.font?: LineFontChoice`. **새 글자를 실제로 넣는 편집에만** 둔다(정규형 — 판정이 `added > 0` 일 때만 흐름이 담는다). `name` = 글꼴 파일의 표시 이름(가족 이름 + 하위 가족, 보유 글꼴은 `FONT_FILES[key].label`) | 스펙 4 "글꼴 선택", 7.1 끝 "편집 값의 글꼴 선택은 늘 채운다 — 화면이 엔진에 묻지 않고 요청에 실을 글꼴을 정할 수 있게". 갈래는 판정 워커의 결과라 엔진이 다시 셀 수 없다 — 화면이 정한 갈래를 편집 값에 담고, 엔진은 그 값을 갈래로 쓴다 | 갈래를 엔진이 다시 셀 수 있게 하려면 판정을 엔진으로 옮겨야 한다(스펙 7.2 가 막는다) |
| D3 | 조각 쪽 윤곽을 읽는 길 — **과제 2 의 문** (**「개정 1」의 D3′ 로 대체 — 아래는 첫 판의 기록**) | 엔진이 내장 조각의 글리프 윤곽을 **B 의 내장 프로그램 읽기(`line-font-program.ts`, fontkit)** 로 읽어 글자표를 낸다(`line-font-sample.ts`). 스펙 6.1-4·10-16 의 "PDF.js 경로"를 쓰지 않는 조건: 과제 2 가 미리 정한 규칙(조정자가 수치를 고정했다) — 대상은 선행 측정 M3 의 대조 쌍(`spike/out/exp4/m3/judge.json` 의 `docs[].rows[]`) 가운데 **후보 파일을 이 PC 에서 다시 열 수 있고, 연 얼굴의 글리프 수가 행의 `faceGlyphs` 와 같은 행**(시스템 글꼴이 그 사이 바뀐 행을 빼는 약한 신원 확인; 모음은 행의 `label` 과 같은 PS 이름의 얼굴). ⓪ 표본: 그런 행이 same+same-assumed ≥ 10, neighbor ≥ 15, other ≥ 30 이어야 문을 판정한다(사전 검토 때 다시 열 수 있던 수 17·23·53). 모자라면 판정하지 않고 조정자에게. ⓐ same·same-assumed 행의 R2 가 선행 측정 값과 **모두 같다**. neighbor·other 행의 reject 가 **하나도 accept 로 바뀌지 않는다**(unknown ↔ reject 변화는 기록). othername·diffver·repack 은 기록만. ⓑ 같은 행들의 조각 글자마다 두 길(이 길 / PDF.js Node·Float32)의 윤곽 거리 최댓값 ≤ 0.5‰em 인 글자가 99% 이상이다. 이 셋을 모두 통과해야 한다. 통과하지 못하면 과제 3 을 시작하지 않고 조정자가 판정한다(PDF.js 길로 돌아가면 브라우저의 Float16 문제를 함께 푼다) | **PDF.js 6.5.438 은 브라우저에 `Float16Array` 가 있으면 글리프 경로를 Float16 으로 넘긴다**(`node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs` 의 `isFloat16ArraySupported` 분기 — 계획 작성자가 확인). 선행 측정은 이를 꺼(`--no-js-float16array`) 약 0.5‰ 오차를 피했다 — 브라우저에서 "같은 경로"는 측정 때와 다른 값을 낸다. 엔진 길은 워커 안에서 바로 돌고(판정용으로 PDF.js 문서를 한 번 더 열지 않는다), 조각과 엔진의 폰트 사전이 이름이 아니라 같은 객체로 이어진다 | 규칙이 느슨하면 R2 가 측정 때와 다르게 판정한다 — ⓐ 가 판정 단위로 지킨다. Type1(FontFile) 조각은 이 길이 읽지 못해 "판정 불가"가 된다(대체 글꼴로 표시 — 약속은 깨지지 않는다) |
| D4 | 조각 열쇠 | `FontSlot.key` = `${sourceId}:${폰트 사전 참조 "N G"}`(간접 객체가 아니면 `direct:` + 쪽·자원 이름 — 그런 사전은 판정 불가). 판정 결과 기억·사용자가 고른 글꼴 기억의 열쇠는 (조각 열쇠, `GlyphFontKey`) | 스펙 7.2 "(조각 지문, 글꼴 파일 해시)"의 지문을 세션 안에서 정확한 신원(같은 원본의 같은 사전)으로 대신한다. 기억은 세션 메모리뿐이라 문서를 다시 열면 다시 판정한다 | 다른 문서의 같은 조각을 다시 판정하는 비용뿐 |
| D5 | 엔진 글꼴 등록소 | 워커 모듈 전역 `FontRegistry`: 요청 `font-register { key, bytes }`(바이트는 **transfer** 하지 않고 복사 — 화면이 원본을 든다)·`font-forget { keys }`. 줄 요청(`line-info`·`line-judge`·`line-replace`)·`build`·`preview` 는 편집의 `font.key` 만 싣는다. 모르는 열쇠면 `EngineError("font-unknown", …, { font: key })`. **다시 등록은 요청마다 흩지 않고 엔진 클라이언트 한 곳**(`glyph-font-registry-client.ts` 가 `EngineClient` 의 보내기를 감싼다)에서 한다: 응답이 `font-unknown` 이면 `FontBytesSource` 로 그 열쇠를 **한 번** 등록하고 같은 요청을 다시 보낸다(워커가 다시 뜬 뒤, `line-info`·`preview`·`build`·`line-replace` 모두 — 사전 검토 I5). 등록소가 푼 얼굴은 `canonicalize`(`glyph-canon.ts`)를 거치고(보유·사용자 모두 — I1), fontkit 을 부르는 일은 `fontkitCall` + B 의 예산을 지난다. 상한: 열쇠 16개·합 256MB. 넘으면 가장 오래 안 쓴 것을 잊되, **지금 처리 중인 요청이 가리키는 열쇠는 잊지 않는다**(요청 동안 고정). 고정된 것만으로 상한을 넘으면 `EngineError("font-limit")` — 화면 문구 "넣은 글꼴이 너무 많아 처리하지 못했습니다"(I6) | 스펙 7.1 "사용자 글꼴은 엔진에 한 번 등록하고 뒤 요청은 열쇠만 싣는다 … 모르는 열쇠라고 답하면 한 번 다시 등록한다". 지금 3단계는 요청마다 바이트를 싣는다(`AssetPayload.fonts`) — 그 길은 그대로 둔다 | 상한이 작으면 다시 등록이 잦다(시간만 는다) |
| D6 | 새 조각 만들기 | 쪽 하나·글꼴 열쇠 하나마다 부분 집합 하나. **옆 문서**(`PDFDocument.create({ updateMetadata: false })` + `registerFontkit(등록소 꾸러미)` — 꾸러미는 `FontShelf.fontkit()` 꼴로 등록소가 푼 얼굴(모음이면 고른 얼굴)을 그대로 돌려준다, 그래서 요청마다 글꼴을 다시 풀지 않고 얼굴 고르기에 `postscriptName` 이 필요 없다 — I1·I2)에 `embedFont(bytes, { subset: true, customName: "<꼬리표>+<PS 이름>" })` 로 넣는다. 글리프는 **`encodeText`(글 → `layout` → GSUB)를 쓰지 않고** `includeNotdef` 와 같은 꼴로 embedder 내부(`subset.includeGlyph(font.getGlyph(id))`·`glyphs`·`glyphIdMap`)에 **글리프 번호 오름차순으로 한 번씩** 넣는다 — 신뢰하지 않는 GSUB/GPOS 조회를 엔진 워커에서 하지 않고, cmap 이 고른 번호가 곧 든 번호다(I1·I11). `codeOf` 는 계획한 번호가 아니라 `glyphIdMap` 에서 만든다. 내부 자리가 없으면(꼴 확인 실패) `object-unwritable` 로 닫는다. 그 뒤 `flush()`. 꼬리표는 `subsetTag` 를 일반화한 `glyphSubsetTag(seed, ids)` — 씨앗은 보유 글꼴이면 `FONT_TAGS[key]`, 사용자 글꼴이면 파일 해시 앞 16자(스펙 6.1-3). `.notdef` 를 넣는 B 의 `includeNotdef` 를 그대로 부른다. 캐시: 워커 안 (열쇠, 글리프 번호 목록) → 옆 문서 LRU 32개 | fontkit 부분 집합은 `includeGlyph` 를 처음 부른 차례로 부분 집합 번호를 준다(0 = .notdef — `CustomFontSubsetEmbedder.js` 의 `glyphIdMap`, 계획 작성자·사전 검토 확인). 차례를 고정해야 결정적이다. `customName` 을 주면 무작위 꼬리표가 붙지 않는다 | 꼴이 다른 부분 집합이 나오면 계획의 코드와 저장의 코드가 갈린다 — D7 의 복사가 막는다 |
| D7 | 저장의 새 조각 | 저장·미리보기도 `computeLines` 로 다시 계획하므로 같은 옆 문서를 얻는다. `writeLineEdits` 가 그 옆 문서의 Type0 사전을 `PDFObjectCopier`(설치본 `@cantoo/pdf-lib` 에 있다 — **확인하고 쓴다**)로 결과 문서에 복사하고, 쪽 자원을 B·3단계 규칙대로 **복제한 뒤**(`PageNames` 와 같은 얕은 복제 — 공유 자원을 고치지 않는다) 계획이 정한 이름으로 단다 | 계획이 쓴 코드·폭·ToUnicode 가 그대로 저장된다(검사 2·3 이 본 바이트 = 저장 바이트) | 복사기가 옆 문서의 다른 객체까지 끌고 오면 고아가 생긴다 — 과제 8 의 도달성 시험이 지킨다 |
| D8 | 새 폰트의 자원 이름 | `MPFg` + **1 부터** 센 가장 작은 k(3단계 `PageNames.add` 는 0 부터라 다르다 — 이름 집합은 `SourceLines.doc` 의 쪽 자원을 상속 포함으로(`pageResources` — `build-resource-graph.ts`) `decodeText` 해 읽는다)(그 쪽의 지금 `/Font` 자원 이름과 겹치지 않게, 같은 쪽의 새 조각이 여럿이면 글꼴 열쇠 문자열 오름차순으로 k 를 차례로). 계획(선반 모형의 자원)과 저장(결과 문서 쪽 자원 — 원본 자원의 복제)이 같은 이름 집합을 보므로 같은 이름이 나온다. 3단계 개체는 뒤에 쓰이며 `PageNames` 가 겹치지 않는 이름을 고른다 | 계획이 쓴 이름이 저장에서도 그 폰트를 가리켜야 한다 | 이름이 갈리면 저장이 다른 폰트를 가리킨다 — 과제 8 의 "계획 이름 = 저장 이름" 확인이 저장을 거절한다 |
| D9 | 자원 덮개 | 계획용 쪽 모형(`PageModel.deps.res` — `ResourceView` 는 `src/engine/line-resources.ts`)에 덮개를 씌운다: 새 이름이면 옆 문서의 폰트 사전을 **옆 문서 전용 리더**(`createFontReader(옆 문서 context, …)` — 리더는 문서에 묶여 있다)로 읽은 `LineFont`, 아니면 원래 자원. **그 `LineFont` 는 원본·다른 덮개와 겹치지 않는 id 를 갖는다**: 옆 문서마다 참조 번호가 같은 차례로 나므로("3 0 R" 꼴, 원본 폰트와도 겹칠 수 있다) 덮개가 `id = "glyph:<GlyphFontKey>:<꼬리표>"` 인 감싸는 객체(메서드는 원래 객체에 위임)를 낸다. 검사 3(`line-verify.ts`)·상태 같음(`line-relayout-checks.ts`)·간격 이어받기(`line-spacing.ts`)가 `state.font` 문자열로 견주기 때문이다(사전 검토 C1). 감싼 객체는 원본 문서 출처가 아니므로 `GlyphSet.owns` 가 거짓이다(셋째 걸음은 그 길을 쓰지 않는다). 다시 읽기(`readGlyphs`)·검사 3(`verifyOrigins`)·줄 잉크(B 12b)가 이 덮개로 새 폰트를 읽는다 | 검사 2(되읽기)·3(원점·폰트 신원)이 저장될 그 사전으로 돈다 — 스펙의 "넣은 뒤 확인"을 저장 바이트로 한다 | — |
| D10 | 새 글자를 쓰는 차례(`encodeChar` 의 셋째 걸음) | A 의 두 걸음(찍힌 글자 → 같은 줄 같은 이름 사전)이 모두 실패하고, 그 편집에 `font` 가 있고, 이어받을 글자(`base`)의 사전이 ⓐ Type 3 이 아니고 ⓑ 이름 없는 폰트가 아닐 때만, 고른 글꼴의 cmap 으로 그 글자의 글리프를 찾는다. 없거나(글리프 0), 공백류가 아닌데 윤곽이 비었으면 `font-lacks`. **넣은 뒤 확인 ⓐ(스펙 7.1)는 저장될 새 조각으로 다시 한다**: 덮개 `LineFont` 의 `ink(unit)`(B 12b — 옆 문서의 내장 프로그램을 다시 읽는다)이 `"empty"` 또는 `null` 이면(공백류 제외) `font-lacks`(사전 검토 I10). Type 3 바탕은 `glyph-type3`. 새 글자의 Tf 크기 = 바탕 글자의 Tf 크기(Type 3 이 아니면 `emScale` 이 1 — `line-font.ts` 주석, 계획 작성자 확인). 장평·자간·낱말 간격·올림·렌더 모드·색은 바탕 그대로(같은 BT 안에서 폰트만 바꾼다) | 스펙 6.2 "새 글자는 왼쪽 이웃의 … 이어받는다 … 없으면 C 는 7.1 의 2~4", 2.2 "Type 3 폰트 줄에 새 글자 넣기 — 거절", 7.1 끝 "ⓐ 새 조각에 넣은 글리프마다 윤곽이 비어 있지 않다(공백류 제외)" | — |
| D11 | 두 걸음 계획(쪽 하나) | ① 살피기: **계획 경로와 분리한 함수**(`collectGlyphNeeds` — `line-glyph-plan.ts`)가 편집마다 `precheck` → `diffUnits` → 구간의 새 글자마다 A 의 두 걸음만 묻고, 실패한 (바탕 사전, 글자)를 **끝까지** 모은다(`classify` 는 첫 실패에서 멈추므로 그 길로 모으지 않는다 — 사전 검토 I3). 이 결과로 `needs`(D20)와 열쇠마다의 글리프 합집합을 만든다. ② 새 조각(D6)·이름(D8)·덮개(D9)를 만든 뒤 **`computeLines` 의 한 줄을 고정한다**: `살피기 → 부분 집합·이름 → 덮개 모형 → applyLineFormats(덮개 모형, 편집, relayoutLine)` — 서식 단계와 그 재시도(글 단계부터 다시)가 모두 덮개 모형으로 돈다. 셋째 걸음은 `EditInput.font` 로 `classify` 안의 `encodeChar` 가 안다. `computeLines` 의 반환에 `added: ReadonlyMap<이름, GlyphSubset>` 를 싣고(과제 8 의 `attachSubsets` 가 받는 꼴), 판정의 `added`·`fontName` 은 `LinePlan` 의 새 필드로 `commitPlans` 가 판정에 옮긴다(I4). 받아지지 않은 편집이 넣으려던 글리프는 저장 때는 생기지 않는다(저장의 편집은 모두 받아진 것 — Global Constraints 17 ②) | 부분 집합 번호(= 코드)는 그 쪽의 새 글리프 합집합이 정한다. 그 쪽의 다른 편집이 바뀌면 코드가 바뀌어도 매번 다시 계산하므로 문제없다 | 판정 길에서는 거절된 편집의 글리프가 옆 문서에 남는다 — 저장되지 않으므로 해가 없다(과제 8 시험이 저장 쪽을 지킨다) |
| D12 | 갈래와 문구 | `LINE_TAGS = ["erased", "shifted", "bold", "imported", "same-name", "fallback"]`. 새 글자가 하나라도 들어간 편집은 `font.tag` 를 갈래로 더한다(새 글자는 늘 표시 — 폭이 같아도). `LineVerdict` 에 `added?: number`(넣은 새 글자 수)·`fontName?: string`(그 글꼴 이름) — 둘 다 `added > 0` 일 때만 있다(정규형). 문구: imported "○자를 ‘이름’ 글꼴 파일에서 넣었습니다", same-name "○자를 같은 이름의 글꼴 파일(‘이름’)로 넣었습니다", fallback "○자를 다른 글꼴(‘이름’)로 넣었습니다"(스펙 3.2 그대로). 짧은 이름표: "가져온 글자"·"같은 이름 글꼴"·"대체 글꼴". `SUMMARY_ORDER = ["fallback", "imported", "same-name", "shifted", "erased", "bold"]`(스펙 5.3 예시 차례) | 스펙 3.2·5.3. `added` 가 없으면 "○자"를 셀 수 없다. 검사 6 이 `added`·`fontName` 도 견준다 | 갈래 표는 `satisfies` 로 묶여 있어 빠진 곳을 컴파일러가 알린다 |
| D13 | 표시선 | 줄 상자 쪽에서 바깥으로: 파선(자리 달라짐) → 점선(지움) → 실선(굵게) → **이중선**(가져온 글자) → **점-파선**(같은 이름 글꼴) → **물결**(대체 글꼴). 새 셋은 SVG 로 그린다(`stroke-dasharray`·두 줄·경로) — CSS 테두리로는 2px 이중선이 보이지 않고 물결을 낼 수 없다. 기존 셋은 지금 CSS 그대로 | 스펙 5.3 "갈래마다 선 모양을 달리한다(색만으로 가르지 않는다)", B 의 D23 "이중선·물결은 C 의 갈래에" | — |
| D14 | 조각 글자표(판정 입력) (**「개정 1」: 엔진은 `path` 를 내지 않고 조각·identity·폭 표만, 코드·글자·경로는 판정 워커의 PDF.js 글자표가 낸다** — 공백류 null·코드 상한·보이지 않는 모드 제외는 판정 워커 쪽에 그대로) | 엔진 요청 `line-font-sample { sourceId, index, font: FontSlot["key"] }` → `{ slot, glyphs: SampleGlyph[], identity, unreadable }`. 글자는 **편집하는 쪽(index)과 그 원본의 앞 5쪽(0~4)** 에서 그 사전으로 찍힌 코드(보이지 않는 모드 3·7 제외 — A 의 `INVISIBLE_MODES`)를 코드마다 한 번. `SampleGlyph { code, bytes, text: string \| null, width: number \| null (폭 표 — /W·/Widths·/DW), path: EmPath \| null (em 단위·y 위, 그리는 것이 없으면 []), cid?: number }`. 폭은 PDF.js 가 아니라 **폭 표**(선행 측정과 같다 — Type1 FontMatrix 문제). **`text` 가 공백류(trim 뒤 빈 글)면 null 로 본다**(선행 측정 입력이 `unicode.trim() !== ''` 일 때만 글자를 썼다 — 사전 검토 I7). 코드 수 상한 `SAMPLE_MAX_CODES = 2000`(엔진 요청을 오래 막지 않게 — 넘으면 쪽 차례로 앞에서 자른다, 과제 14 ⓓ 가 시간을 잰다). `INVISIBLE_MODES`(`line-glyph-set.ts`, 지금 내보내지 않음)는 내보낸다 | 스펙 7.2 "견주는 글자는 편집하는 쪽과 그 원본의 앞 5쪽에서 모은다", 선행 측정 4절의 입력 | — |
| D15 | 같은 글꼴 판정 | `src/judge/same-font.ts` 의 `judgeSameFont(sample, face, onStep, signal)` → `{ verdict: "accept" \| "reject" \| "unknown", why, compared, missing, unreadable, rescued, widthMax, outlineMax }`. 규칙은 선행 측정의 R2 와 같은 차례: 글자마다 대응(① `text` 가 한 코드포인트면 후보 cmap, 글리프 0 이면 없음 ② 아니면 Identity 일 때만 CID = 글리프 번호 ③ 아니면 대응 못 정함) → 대응 못 정함 비율 > 20% 면 unknown → 없는 글자가 하나라도 있으면 reject → 비교 < 5 면 unknown → 폭 > 1.0/1000em 또는 윤곽 > 2‰em(양쪽 다 잉크 없으면 0, 한쪽만이면 ∞)이 있으면 reject 하되, **윤곽이 어긋났고 PDF 글자에 잉크가 있는 글자만** R2 구제(같은 파일의 다른 글리프 가운데 윤곽 2‰·폭 1.0 안 — 구제되면 그 글자는 폭·윤곽 모두 맞은 것으로)를 먼저 시도한다. **폭만 어긋난 글자는 구제하지 않는다**(선행 측정 `same-file-judge.mjs` 그대로 — 사전 검토 I7) → accept. 윤곽 거리 = 두 경로를 ‰em 으로 키워 0.5‰ 간격 점으로 뽑은 뒤 양방향 최근접 거리의 최댓값(격자 5‰ 해시), 50‰ 을 넘으면 일찍 멈춘다. 구제는 윤곽이 어긋난 글자가 있을 때만 후보 전체 글리프의 상자 색인을 만든다(단계 3 "전체 견주기") | 스펙 7.2·선행 측정 4.1·4.3 의 R2(구제 뒤 폭 면제 포함 — 선행 측정이 결과를 본 뒤 고친 구현이라는 검토 지적 I-5 를 알고 그대로 따른다: 그 값으로 FAR·FRR 이 재졌다) | 규칙을 바꾸면 과제 2 의 ⓐ 를 다시 돈다. 선행 측정과 남는 차이 — 폭 null 이면 대응 못 정함, 보이지 않는 모드(3·7) 제외, PDF.js `unicode` 대신 엔진 ToUnicode `text` — 는 과제 2 에서 바뀐 행이 나오면 원인 분석에 먼저 본다 |
| D16 | 후보 거르기와 대체 고르기 | 보유 글꼴 후보(7.1-2): 조각의 `baseName`(꼬리표 제외, `#xx` 풀기)을 접은 값(공백·하이픈·밑줄 빼고 소문자)이 보유 글꼴의 PostScript·전체·가족 이름 접은 값과 같거나, 앞부분이 가족 이름 접은 값과 같고 **나머지가 굵기·기울기 낱말뿐인** 것(예 `NotoSansKR-Bold` → `notosanskr` + `bold`; `BatangChe`→`Batang`·`ArialNarrow`→`Arial` 은 같은 이름이 아니다 — 과제 3 검토 I2 로 좁힘)만. 사용자 글꼴의 "같은 이름"(7.1-3)도 같은 접기. 대체(7.1-4): 조각의 꼴 정보 — `FontDescriptor /Flags` 의 Serif(2번째 비트), `/FontWeight ≥ 600` 또는 이름에 `Bold`·`Heavy`·`Black`·`ExtraBold`·`SemiBold`, 이름에 `Myeongjo`·`Batang`·`Serif`·`Mincho`·`Song`(명조) / `Gothic`·`Dotum`·`Gulim`·`Sans`·`Malgun`(고딕) — 로 명조·고딕 × 보통·굵게 가운데 하나(보유 넷: sans-400·sans-700·serif-400·serif-700). 모르면 sans-400. 나눔펜글씨는 후보도 대체도 아니다 | 스펙 7.1 의 2·3·4 | 이름 규칙이 좁으면 보유 글꼴 후보가 거의 없다(정상 — 판정이 받쳐야 넣는다). 실제 문서에 흔한 `NotoSansCJKkr-*`·`SourceHanSansKR-*` 는 접은 값이 `notosanskr` 로 시작하지 않아 후보에서 빠진다 — 결과는 안전 쪽(대체 글꼴 표시)이다 |
| D17 | 글꼴 파일 살피기 | 판정 워커의 `inspect-font { bytes, name }` → `{ faces: FaceInfo[] } \| { refused: FontFileRefusal }`. `FaceInfo { index, postscriptName, fullName, family, subfamily, embed: "editable" \| "installable" \| FontEmbedRefusal, variable: boolean, glyphs: number }`. 거절: 크기 > 64MB `too-large`, 시작 꼬리표가 `true`·`OTTO`·`0x00010000`·`ttcf` 가 아님(woff·woff2 포함) `format`, 읽기 실패 `broken`, 얼굴이 모두 쓸 수 없음. `OTTO` 인데 `CFF ` 표가 없고 `CFF2` 만 있으면 `format`(fontkit 부분 집합이 `CFF ` 표만 본다). 얼굴의 쓸 수 없음: OS/2 표 없음 `no-os2`, fsType(**fontkit 은 fsType 을 객체로 내므로 OS/2 표의 두 바이트를 표 디렉터리로 직접 읽는다**, 예약 비트 0x0001 은 무시. 가장 덜 막는 것: 8 이 있으면 editable, 아니면 4 면 `preview-print`, 아니면 2 면 `restricted`, 아니면 installable) 뒤 `0x0100` 있으면 `no-subset`, `0x0200` 있으면 `bitmap-only`, `fvar` 표 있으면 `variable`. 모음(`ttcf`)은 얼굴 번호로 고르고 열쇠의 얼굴 번호가 된다(엔진은 등록소 꾸러미로 그 얼굴을 넘기므로 PS 이름이 같은 얼굴이 둘인 모음도 된다 — D6) | 스펙 7.3·7.1 끝(가변 글꼴·woff 받지 않음). OpenType 명세의 fsType 은 "가장 덜 막는 것"을 따른다(MDN·OpenType 명세 — 과제 3 이 확인해 보고) | — |
| D18 | 판정 전용 워커 | `src/judge/judge-worker.ts` — 늦게 불러온다(`new Worker(new URL(…), { type: "module" })` 을 처음 고를 때). 메시지: `inspect-font`·`judge`(+ 진행 `step { at: 1..3, of: 3, done, total }`). 취소 = `terminate()` 후 다음 일에서 새로 띄운다. 한 번에 하나(앞 일이 돌면 그 일을 끝내고 새로) | 스펙 7.2 "엔진 워커가 아니라 판정 전용 워커 … 취소는 워커를 끝내는 것으로", 8.2 "첫 화면 JS 가 늘지 않는다(늦게 불러온다)" | — |
| D19 | 글꼴 고르는 흐름(입력 칸) | 미리 판정이 `glyph-missing` 이고 `needs`(D20)가 있으면 판정 자리에 **글꼴 고르기**: ① 이 조각(들)에 세션 기억(D4)이 있으면 그 선택으로 곧바로 다시 판정(표시: "‘이름’ 글꼴로 넣습니다" + [글꼴 바꾸기]) ② 없으면 보유 글꼴 후보(D16)를 받아(3단계 받기) 판정 워커로 판정 — 통과하면 그 선택으로 다시 판정 ③ 아니면 단추 셋: [이 PC 의 글꼴에서 찾기](`'queryLocalFonts' in window` 일 때만), [글꼴 파일 올리기](.ttf·.otf·.ttc), [다른 글꼴로 넣기(‘대체 이름’)]. 사용자 글꼴은 살피기(D17) → 판정 → 갈래 imported(통과) / fallback(불가·거절) / same-name(내장되지 않은 조각 + 같은 이름). 여러 조각이 필요하면 고른 글꼴 하나로 모두 넣고, 갈래는 **가장 약한 것**(fallback < same-name < imported). 앱 쪽 방어: imported 는 판정 기억(D4)에 그 (조각, 글꼴 해시)의 accept 가 모든 조각에 있을 때만, same-name 은 모든 조각이 내장되지 않았고 이름이 같을 때만 편집 값에 담는다(엔진은 갈래를 다시 셀 수 없다 — 「스펙에 대한 지적」 9) | 스펙 5.2 "그 자리에서 고를 수 있다: 보유 글꼴 판정(자동) / [이 PC …] / [글꼴 파일 올리기] / [다른 글꼴로 넣기]", 7.1 의 차례 | 기억을 곧바로 쓰는 것이 싫으면 ① 을 "제안"으로 바꾼다(문구만) |
| D20 | `glyph-missing` 의 쓸 거리 | 거절 판정에 `needs?: readonly GlyphNeed[]` — `GlyphNeed { slot: FontSlot; chars: readonly string[] }`, `FontSlot { key, baseName, embedded, kind: "type0" \| "truetype" \| "type1" \| "type3", serif: boolean \| null, bold: boolean \| null, judgeable: boolean }`(judgeable = 내장 + TrueType·CFF 프로그램 + 간접 사전). `glyph-type3` 은 needs 를 싣지 않는다. 고른 글꼴에도 없는 글자는 `font-lacks` + `char` | 화면이 어느 조각을 판정할지·대체를 무엇으로 할지 엔진에 다시 묻지 않고 정한다 | — |
| D21 | 사용자 글꼴 창고 | `src/app/glyph-font-store.ts` — `put(key, bytes, info)`·`bytes(key)`·`info(key)`·`release(keep)`·`subscribe`. 세션 메모리, 같은 열쇠는 한 벌. 이력(`past`·`present`·`future`·저장 기준) 어디서도 그 열쇠를 가리키지 않게 되면 놓고 엔진에 `font-forget`(`glyph-font-release.ts` — 3단계 `asset-release.ts` 의 꼴). 바이트를 놓을 때 지우는 것은 **그 열쇠를 고른 글꼴 기억**(D19 ①·D23 ① — 바이트가 있어야 쓸 수 있는 것)뿐이고, (조각, 글꼴 해시) → 판정 결과 기억은 남긴다(같은 파일을 다시 올리면 다시 판정하지 않는다). 문서가 바뀌면(`onDocumentChange`) 모두 비운다 | 스펙 4 "이력의 어느 칸도 가리키지 않게 되면 놓는다. 브라우저 저장소에 남기지 않는다" | — |
| D22 | 이 PC 의 글꼴 | 버튼을 누른 그 처리기 안(사용자 활성화)에서 `window.queryLocalFonts()` 를 **거르기 없이** 불러 메타데이터(`postscriptName`·`fullName`·`family`·`style`)만 받고, D16 의 접기로 이름이 맞는 얼굴만 `blob()` 으로 읽는다. 결과 셋: 찾음(하나면 곧바로 살피기·판정, 여럿이면 목록에서 고르기) / 없음("이 PC 에서 같은 이름의 글꼴을 찾지 못했습니다" + [글꼴 파일 올리기]·[다른 글꼴로 넣기]) / 권한 거절·API 없음(파일 올리기 안내). `blob()` 이 모음 전체를 주면 PS 이름으로 얼굴을 고른다(과제 10 의 첫 단계가 실제 Chrome 에서 확인) | 스펙 7.1-3 "사용자가 누른 그때 창 쪽에서 권한을 묻고, 같은 이름의 글꼴만 읽는다 … 실제 Chrome 확인부터 한다" | `postscriptNames` 거르기로 바꾸면 같은 이름이라도 표기가 다른 글꼴을 놓친다 |
| D23a | [모두 바꾸기] 진행률 | 요약 진행을 **두 단계 고정 가중**으로 센다: 단계 1/2 "쪽 판정"(가중 0.7 — 쪽 n/N), 단계 2/2 "글꼴 확인"(가중 0.3 — 조각 판정 n/M 다음 쪽 다시 묻기 n/K, 그 안의 글꼴 받기·판정 워커 진행도 같은 막대에 환산). 둘째 단계가 없으면 그 몫을 건너뛰어 곧바로 끝. 값은 단조 증가하고, 100% 면 곧바로 완료(사전 검토 I12) | 전역 규칙의 진행률 막대 기준 — 첫 걸음이 끝난 뒤 N 을 늘리면 값이 되돌아간다 | 가중이 실제 시간과 다르면 막대가 고르게 차지 않는다(되돌아가지는 않는다) |
| D23 | [모두 바꾸기]와 글꼴 | B 의 요약 첫 걸음 뒤, `glyph-missing` 곳이 있으면 **둘째 걸음**: 그 곳의 `needs` 조각마다 자동 선택 = ① 세션 기억(D4) ② 보유 글꼴 후보 판정 통과 ③ (요약의 칸 "글꼴이 없는 곳은 다른 글꼴로 넣기"가 켜졌을 때만) 대체 — 를 정해, 그런 곳이 있는 쪽만 `line-replace` 를 `fonts`(조각 열쇠 → `LineFontChoice`)와 함께 다시 묻는다. 한 줄의 조각들이 서로 다른 선택이면 그 곳은 "글꼴 필요"로 남는다. 칸의 기본값은 **꺼짐**. 요약 셈에 `imported`·`same-name`·`fallback` 을 더한다(스펙 5.5 "C: 가져온 글자·대체 글꼴 n곳") | 사용자 글꼴은 한 곳씩 고르는 흐름에서 정한 기억으로만 쓰인다 — [모두 바꾸기]가 사용자에게 글꼴을 묻지 않는다. 대체 글꼴을 묻지 않고 넣지 않는다 | 둘째 걸음만큼 요약이 늦다 — 과제 14 가 잰다 |
| D24 | 새 글자 사이 커닝 | A 의 간격 규칙(`SpacingRule` — `src/engine/line-spacing.ts`)에 규칙 하나: 다시 놓기에서 **같은 새 조각의 새 글자 둘이 맞닿을 때만**, 그리고 **보유 글꼴(저장소에 든 신뢰하는 파일)일 때만** 그 글꼴의 GPOS/kern 값(fontkit `layout(두 글자)` 의 `xAdvance − advanceWidth`, 1/1000em — 보유 sans-400 "AV" 는 −15)을 틈에 더한다. 사용자 글꼴은 커닝하지 않는다 — 신뢰하지 않는 GPOS 조회를 끝낼 수 없는 엔진 워커에서 하지 않는다(사전 검토 I11). 원래 글자와 맞닿는 틈은 B·A 대로 원래 틈. 오른 글자를 글로만 받는 지금 `SpacingRule.gap(left, right: string, line)` 은 오른 글자의 `Encoded`(폰트 신원·글리프)를 함께 받도록 넓힌다 | 스펙 6.1-2 "다시 놓기의 간격 규칙(… 폰트 커닝)", A 가 넘긴 것 「간격 규칙」 | 사용자 글꼴의 새 낱말은 글자 사이가 조금 벌어질 수 있다(자리 달라짐 표시가 이미 붙는다) — 과제 15 의 한계에 적는다 |
| D25 | 거절 까닭 | `LineRefusal` 에 둘: `"font-lacks"`(고른 글꼴에 그 글자가 없거나 윤곽이 빔 — `char`), `"glyph-type3"`(이 줄의 글꼴에는 새 글자를 넣을 수 없음). 글꼴 파일 살피기 거절은 엔진이 내지 않으므로 `LineRefusal` 에 넣지 않고 화면 쪽 `FontFileRefusal`·`FontEmbedRefusal`(D17)과 그 문구 표로 둔다(사전 검토 Minor 12). 문구는 `REFUSAL_TEXT`(`src/app/line-text.ts`) 에. 갈래가 늘면 `tagsLabelOrder`(`core/line-info.ts`)도 고친다 | 까닭 → 문구는 A 의 방식(`satisfies Record<LineRefusal, …>`) | — |
| D26 | 저장 보고·내려받기 | `LineWriteReport`·`LineEditCounts`·`EMPTY_DETAIL`·`NO_LINE_EDITS`(`src/app/download-text.ts`)에 `imported`·`sameName`·`fallback`. `summaryLines` 가 `SUMMARY_ORDER` 차례로 "대체 글꼴 n곳, 가져온 글자 n곳, …" | 스펙 5.3 "내려받기 요약 … 대체 글꼴 2곳, 가져온 글자 5곳" | — |
| D27 | 입력 중 모습 | 바꾸지 않는다 — 입력 칸은 가까운 보유 글꼴로 보이고(A), 사용자 글꼴을 화면에 등록하지 않는다 | 스펙 5.2·10-8 | — |

### 개정 1 — 과제 2 의 문이 막힌 뒤(조정자 판정, 2026-12-25)

과제 2 의 첫 재측정(`1e5d0e6`)은 **문: 막힘**이었다: ⓐ same·same-assumed 25행이 accept → unknown, ⓑ 0.5‰ 안 6.73%. 원인은 수치가 아니라 **범위**다 — 엔진 윤곽 읽기는 26문서 가운데 Type0 CIDFontType2 Identity 한 문서만 덮었다(그 문서의 35자는 모두 0.25‰ 안, 8행 모두 R2 같음). 못 덮은 것: 단순 TrueType(Symbolic·Encoding 없음, MacRoman 인데 (3,1) cmap 없음 — B 가 일부러 받지 않는 꼴) 12문서, Type1 `/FontFile` 9문서, fontkit 이 CFF 를 풀지 못하는 Quartz CIDFontType0C 3문서. 그래서 **D3 의 엔진 길을 버리고 스펙 6.1-4·10-16 의 PDF.js 길로 돌아간다**. Float16 문제는 판정 워커 안에서 끈다:

- **D3′ 판정 입력 = PDF.js 길(선행 측정과 같은 길)**. 판정 워커가 원본 바이트(암호면 암호)를 받아 PDF.js 를 **판정 워커 안에서 함께 돌린다**(`globalThis.pdfjsWorker` 에 `pdfjs-dist/legacy/build/pdf.worker.mjs` 를 싣는 가짜 워커 — PDF.js 6.5.438 의 `PDFWorker.#mainThreadWorkerMessageHandler`, 조정자 확인). 두 모듈을 불러오기 **전에** `delete globalThis.Float16Array` — PDF.js 는 `typeof Float16Array !== "undefined"` 로 Float16 을 고르므로(`FeatureTest.isFloat16ArraySupported`, 조정자 확인) 경로가 Float32 로 나온다. 판정 워커만의 전역이라 앱의 다른 곳은 바뀌지 않는다. **닫힌 쪽으로 실패**: 경로 배열이 `Float16Array` 로 오면 그 판정은 unknown("경로 정밀도").
- 글자표는 선행 측정 `spike/lib/pdf-glyph-table.mjs` 를 옮긴다(import 하지 않고 제품 코드로 다시 쓴다): `getDocument({ disableFontFace: true, fontExtraProperties: true, cMapUrl, standardFontDataUrl })` → 편집하는 쪽과 앞 5쪽의 `getOperatorList` → `setFont` 의 `commonObjs` 폰트, `showText` 글자의 `originalCharCode`·`unicode`(한 코드포인트이고 trim 뒤 비지 않을 때만)·`commonObjs` 의 `${loadedName}_path_${fontChar}` 경로(`isInFont` 일 때). cMap·표준 글꼴 자료는 같은 출처 URL(앱이 이미 PDF.js 를 위해 내놓는 자리 — **확인하고 쓴다**).
- **엔진이 내는 것은 조각 정보와 폭 표뿐**: `line-font-sample` 의 결과에서 `path` 를 빼고, 조각(D20 의 `FontSlot`)·`identity`·**폭 표**(코드 → 폭, `/W`·`/Widths`·`/DW` 만 읽는 사전 읽기 — 폰트 프로그램을 읽을 수 있는지와 무관)를 낸다. 판정 워커가 PDF.js 폰트를 조각에 잇는 규칙은 선행 측정 그대로: BaseFont 이름이 같은 PDF.js 폰트들 가운데 폭 표가 PDF.js 폭과 가장 많이 맞는 것, 같은 이름 폰트가 하나면 폭과 무관하게 잇고, 여럿일 때만 폭이 가장 많이 맞는 것을 고른다. 같은 이름이 없으면 unknown(선행 측정 그대로 — 첫 재측정에서 절반 문턱이 FontMatrix 가 1/1000 이 아닌 Type1 을 끊어 고침). 폭은 폭 표 값을 쓴다(없을 때만 PDF.js 값). `judgeable` = 간접 사전 + 내장 + Type 3 아님(프로그램 꼴은 묻지 않는다 — PDF.js 가 읽는다).
- B 의 `Outlines.path` 더하기와 엔진 쪽 경로 내기는 **빼낸다**(쓰는 곳이 없어진다).
- **새 문(과제 2 개정)**: 재측정 스크립트의 "이 길" = 제품 판정 길(엔진 조각·폭 표 + 판정 워커의 PDF.js 글자표 모듈을 Node 에서 `--no-js-float16array` 없이, 모듈이 스스로 `Float16Array` 를 지운 채로). ⓪ 표본 하한 그대로, ⓐ 그대로(same·same-assumed 모두 같음, neighbor·other reject → accept 0), ⓑ "두 길" = 제품 길 / 선행 측정 꼴(자식 프로세스 `--no-js-float16array`) — 0.5‰ 안 ≥ 99%, 그리고 제품 길에서 경로 배열이 Float32 였는지 센다(Float16 이 하나라도 나오면 막힘). 판정 가능(unknown 이 아님) 행 수가 선행 측정의 판정 가능 행 수의 95% 이상이어야 한다(범위가 다시 줄지 않았는지).
- 실제 Chrome 확인(과제 10 Step 0 에 더함): 판정 워커에서 PDF.js 경로 배열이 `Float32Array` 인지.
- 비용: 판정 워커가 PDF.js 를 처음 고를 때 늦게 불러오고(첫 화면 JS 불변), 문서를 한 번 더 연다(앞 6쪽만 연산 목록). 과제 14 ⓓ 가 시간·메모리를 잰다.

## 파일 구조

### 새로 만드는 파일

| 파일 | 맡는 일 | 과제 |
|---|---|---|
| `src/core/glyph-font-limits.ts` | C 의 수치 한 곳(판정 문턱·비교 수·대응 비율·견주는 쪽 수·파일 크기 상한·등록소 상한·캐시 수·표본 간격) | 1 |
| `src/judge/outline-distance.ts` | em 경로 → ‰ 점 표본, 격자 최근접, 양방향 최댓값(`emDistance`), 상자(`pathBox`) | 1 |
| `src/judge/same-font.ts` | `judgeSameFont`(D15) — 대응·R1·구제·판정 차례 | 1 |
| `src/judge/face-index.ts` | 후보 글리프 상자 색인(구제용 — 한 번만, 진행·취소) | 1 |
| `src/core/em-path.ts` | `EmPath`(M·L·C·Q·Z 명령 배열) 타입·꼴 검사·퇴화 부분 경로 빼기 — 엔진·판정이 함께 쓴다 | 1 |
| `src/engine/line-font-sample.ts` | 조각 글자표(D14) — 쪽 모형들에서 그 사전의 찍힌 코드 모으기, 폭 표, 윤곽 | 2 |
| `scripts/measure/judge-reader.mjs` (+ 시험) | 과제 2 의 문: M3 쌍 재판정·두 길 윤곽 대조 | 2 |
| `src/core/glyph-font-key.ts` | `GlyphFontKey`(D1)·`LineFontChoice`(D2)·꼴 검사·정규형 | 4 |
| `src/core/font-name-fold.ts` | 이름 접기·같은 이름 판정·보유 후보 거르기·대체 고르기(D16) | 3 |
| `src/judge/font-inspect.ts` | 글꼴 파일 살피기(D17) — name·OS/2·fvar·모음 | 3 |
| `src/core/font-embed-rule.ts` | fsType → 허용/거절(D17) 순수 함수 | 3 |
| `src/engine/font-registry.ts` | 워커 글꼴 등록소(D5) — 열쇠 → 바이트·fontkit 얼굴, LRU | 5 |
| `src/app/glyph-font-registry-client.ts` | 등록 한 번·`font-unknown` 이면 한 번 다시 등록하고 다시 보내기 | 5 |
| `src/engine/line-glyph-subset.ts` | 옆 문서의 새 조각(D6) — 만들기·캐시·이름(D8) | 6 |
| `src/engine/line-glyph-overlay.ts` | 자원 덮개(D9) | 6 |
| `src/engine/line-glyph-plan.ts` | 두 걸음 계획(D11)의 살피기·모으기와 덮개 모형으로 다시 돌기 | 7 |
| `src/engine/line-glyph-kern.ts` | 새 글자 사이 커닝 규칙(D24) | 7 |
| `src/engine/line-glyph-write.ts` | 저장의 새 조각 복사·자원 달기(D7·D8) | 8 |
| `src/judge/judge-worker.ts` | 판정 워커 본체(D18) | 10 |
| `src/judge/judge-protocol.ts` | 판정 워커 메시지 타입 | 10 |
| `src/app/judge-client.ts` | 판정 워커 띄우기·일 하나·취소 | 10 |
| `src/app/glyph-font-store.ts` | 사용자 글꼴 창고(D21) | 10 |
| `src/app/glyph-font-release.ts` | 이력에서 안 가리키는 사용자 글꼴 놓기 + 엔진 잊기 | 10 |
| `src/app/line-font-flow.ts` | 글꼴 고르는 흐름(D19) — 기억·후보 판정·사용자 글꼴·대체·다시 판정 | 10 |
| `src/app/line-font-memory.ts` | 판정 기억·조각 기억(D4) | 10 |
| `src/app/local-fonts.ts` | 이 PC 의 글꼴(D22) — 기능 탐지·조회·이름 맞추기·읽기 | 10 |
| `src/ui/LineFontChooser.tsx` (+ `.css`) | 입력 칸 아래 글꼴 고르기 자리(네 상태·진행·취소·단추 셋·목록) | 11 |
| `src/ui/line-font-view.ts` | 고르기 자리의 표시 값(순수 함수) | 11 |
| `src/ui/useLineFontChoice.ts` | 고르기 자리와 흐름을 잇는 훅 | 11 |
| `src/ui/LineMarkSvg.tsx` | 새 표시선 셋(SVG) | 12 |
| `scripts/verify/line-criteria-c.mjs` (+ 시험) | C 검증 기준(새 글자 묶음 G) | 14 |
| `scripts/verify/glyph-fixtures.mjs` (+ 시험) | 기준 8 의 시험 문서(보유 글꼴 부분 집합 문서·정답 문서) 만들기 | 14 |
| `docs/verification/stage4c.md` | C 검증 문서 | 15 |

### 고치는 파일

| 파일 | 고치는 것 | 과제 |
|---|---|---|
| `src/engine/line-font-program.ts` | `Outlines.path(gid)` 더하기(같은 문·예산) | 2 |
| `src/engine/protocol.ts` | `line-font-sample`·`font-register`·`font-forget` 요청, `LineEditInput.font?`, `line-replace` 의 `fonts?`, `EngineErrorCode` 의 `font-unknown` | 2·4·5·9 |
| `src/engine/session.ts` | 새 요청 처리 | 2·5 |
| `src/engine/client.ts`·`src/engine/engine-connection.ts` | 새 요청 메서드 | 2·5 |
| `src/core/line-edits.ts` | `LineEdit.font?`, `LineTag` 셋, `LineVerdict.added?`·`fontName?`, `isLineEdit`·`sameLineEdit`·`sameVerdict`·`toLineInput`·`tagCounts` | 4 |
| `src/core/line-info.ts` | `LineRefusal` 셋, `LineJudgement` 의 `needs?` | 4 |
| `src/engine/line-requests.ts` | `isEdit` 의 `font`, `computeLines` 에 두 걸음 계획 | 4·7 |
| `src/engine/line-plan.ts`·`src/engine/line-encode.ts` | `EditInput.font?`, `encodeChar` 셋째 걸음 | 4·7 |
| `src/engine/line-keep.ts`·`src/engine/line-relayout-bytes.ts` | 새 폰트의 Tf 크기 | 7 |
| `src/engine/line-spacing.ts` | 커닝 규칙 자리 | 7 |
| `src/engine/text-edit-write.ts` | 새 조각 복사·자원 달기, 검사 6 의 새 갈래, 보고 셈 | 8 |
| `src/engine/build-notices.ts`·`src/app/download-text.ts` | 셈(D26) | 4·8 |
| `src/engine/line-replace.ts` | `fonts` 지도, 새 갈래 셈 | 9 |
| `src/core/line-replace-summary.ts`·`src/app/replace-flow.ts`·`src/app/replace-text.ts` | 둘째 걸음·새 버킷 | 9 |
| `src/app/line-text.ts` | 문구 표(D12·D25) | 4 |
| `src/app/line-flow.ts`·`src/app/line-parts.ts` | 글꼴 흐름 잇기, 등록 클라이언트 | 10 |
| `src/app/font-manifest.ts` | 보유 글꼴의 PS·전체·가족 이름(시험이 실제 파일과 대조) | 3 |
| `src/ui/LineEditor.tsx`·`src/ui/LineVerdictNote.tsx`·`src/ui/line-verdict-view.ts` | 고르기 자리 넣기 | 11 |
| `src/ui/line-marks.ts`·`src/ui/LineMarkTip.tsx`·`src/ui/LineLayer.css` | 표시선 셋 | 12 |
| `src/ui/ReplaceSummary.tsx` | "다른 글꼴로 넣기" 칸, 새 버킷 | 12 |
| `scripts/verify-line-edits.mjs`·`scripts/perf-stage4.mjs` | C 묶음·성능 | 14 |
| `README.md`·`docs/stage4-notes.md`·스펙 11장 | 문서 | 15 |

### 여러 과제가 함께 만지는 파일

`protocol.ts`(2·4·5·9), `line-requests.ts`(4·7), `line-encode.ts`(4·7), `text-edit-write.ts`(8), `line-flow.ts`(10), `line-text.ts`(4·11·12). 차례로 돌린다.

### 의존 순서

1 → 2(문) → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 12 → 13 → 14 → 15. 과제 3 은 2 와 독립이지만 문을 지난 뒤에 돈다(문이 막히면 3 의 판정 입력 모양이 바뀔 수 있다).

## 안전 검사 ↔ 과제·시험

스펙 8.1-9: 검사마다 **그 검사만 잡을 수 있는 입력**의 단위 시험. 과제 14 에서 검토자가 하나씩 지워 시험이 실패하는지 확인한다.

| 검사 | 어디 | 그것만 잡는 시험 | 과제 |
|---|---|---|---|
| G1 새 글리프 윤곽 비어 있지 않음(공백류 제외) | `line-encode.ts` 셋째 걸음 + 덮개 `ink` 확인(D10) | 시험 글꼴은 만들 수 없으므로 이음매 둘: ⓐ "글리프 찾기" 이음매가 `{ inked: false }` 를 돌려줌 ⓑ 덮개 `LineFont.ink` 가 `"empty"` 를 돌려줌(저장될 새 조각 쪽) — 각각 `font-lacks` | 7 |
| G2 고른 글꼴에 글자 없음 | 같은 곳 | 보유 글꼴에 없는 글자(예: 나눔펜글씨의 한자) → `font-lacks` + `char` | 7 |
| G3 Type 3 바탕 | 같은 곳 | Type 3 줄에 새 글자 → `glyph-type3` | 7 |
| G4 새 폰트 되읽기(검사 2) | A 의 `readsBack` | 이음매로 옆 문서 ToUnicode 를 다른 글자로 바꾼 가짜 → `readback` | 7 |
| G5 새 폰트 원점·신원(검사 3) | A 의 `verifyOrigins` + 덮개 id(D9) | 이음매로 저장 이름 `MPFg1` 을 **같은 참조 번호를 가진 다른 옆 문서의 폰트**(다른 열쇠)로 풀게 한 가짜 → `verify`. 덮개 폰트 id 가 원본 폰트 id 와 겹치지 않음도 시험 | 7 |
| G6 계획 이름 = 저장 이름 | `line-glyph-write.ts` | 결과 문서 자원에 같은 이름이 이미 있게 만든 쪽 → `line-edit-refused` | 8 |
| G7 거절된 편집의 조각 없음 | `line-glyph-write.ts`·`dropUnreached` | 판정에서 거절된 편집이 있던 상태로 저장 → 결과 파일에 그 글리프·옆 문서 객체 없음(도달성 걷기) | 8 |
| G8 갈래 재계산(검사 6) | `text-edit-write.ts` | `font.tag` 또는 `verdict.added` 를 바꾼 편집 값 → `line-edit-refused` | 8 |
| G9 삽입 허용 | `font-embed-rule.ts`·엔진 `font-registry.ts` | fsType 2·4·0x0100·0x0200·OS/2 없음·fvar 각각 거절(화면 살피기와 엔진 등록 둘 다) | 3·5 |
| G10 판정 규칙 | `same-font.ts` | 폭 1.01·윤곽 2.01‰·비교 4·대응 못 정함 21%·없는 글자 1 각각 경계 시험 + 구제 양성 대조(선행 측정 Minor 6 이 없다고 한 것) | 1 |
| G11 등록소 모르는 열쇠 | `font-registry.ts`·`glyph-font-registry-client.ts` | 잊힌 열쇠로 요청 → `font-unknown` → 한 번 등록 → 성공, 두 번째도 모르면 오류. 요청이 가리키는 열쇠는 그 요청 동안 잊히지 않음 | 5 |

## 과제 1: 같은 글꼴 판정 — 윤곽 거리와 R2 규칙(순수 모듈)

**먼저 읽는다:** 스펙 7.2, 선행 측정 4.1·4.3, `src/engine/line-font-ink.ts`(B 의 상자 단위), `src/engine/fontkit-call.ts`.

**Files:**
- Create: `src/core/glyph-font-limits.ts`, `src/core/em-path.ts`, `src/judge/outline-distance.ts`, `src/judge/same-font.ts`, `src/judge/face-index.ts`
- Test: `src/core/em-path.test.ts`, `src/judge/outline-distance.test.ts`, `src/judge/same-font.test.ts`, `src/judge/face-index.test.ts`

**Interfaces:**
- Produces:
```ts
// src/core/glyph-font-limits.ts
export const JUDGE_WIDTH_TOL = 1;          // 1/1000 em
export const JUDGE_OUTLINE_TOL = 2;        // ‰ em
export const JUDGE_MIN_COMPARED = 5;
export const JUDGE_MAX_UNREADABLE = 0.2;
export const JUDGE_PAGES_BEFORE = 5;       // 원본 앞 5쪽
export const OUTLINE_STEP = 0.5;           // ‰ 표본 간격
export const OUTLINE_CELL = 5;             // ‰ 격자
export const OUTLINE_STOP = 50;            // ‰ 일찍 멈춤
export const RESCUE_BOX_SLACK = 2.5;       // ‰
export const RESCUE_COARSE_STEP = 4;       // ‰
// (과제 3·5·6 이 아래에 더한다)

// src/core/em-path.ts
export type EmCmd = readonly ["M", number, number] | readonly ["L", number, number]
  | readonly ["C", number, number, number, number, number, number] | readonly ["Q", number, number, number, number] | readonly ["Z"];
export type EmPath = readonly EmCmd[];        // em 단위, y 위
export function isEmPath(v: unknown): v is EmPath;
export function dropDegenerate(p: EmPath): EmPath;  // 모든 점이 시작점과 같은 부분 경로를 뺀다
export function hasInk(p: EmPath): boolean;

// src/judge/outline-distance.ts
export function emDistance(a: EmPath, b: EmPath, stopAbove?: number): number;  // ‰, 비면 Infinity
export function pathBox(p: EmPath, step: number): readonly [number, number, number, number] | null; // ‰

// src/judge/same-font.ts
export interface SampleGlyph { readonly code: number; readonly bytes: number; readonly text: string | null; readonly width: number | null; readonly path: EmPath | null; readonly cid?: number }
export interface FontSample { readonly glyphs: readonly SampleGlyph[]; readonly identity: boolean }
export interface JudgeFace { readonly unitsPerEm: number; readonly numGlyphs: number; glyphForCodePoint(cp: number): { id: number } | null; advance(id: number): number; path(id: number): EmPath | null }
export type JudgeVerdict = "accept" | "reject" | "unknown";
export interface JudgeResult { readonly verdict: JudgeVerdict; readonly why: string; readonly compared: number; readonly missing: number; readonly unreadable: number; readonly rescued: number; readonly widthMax: number; readonly outlineMax: number }
export interface JudgeStep { readonly at: 1 | 2 | 3; readonly done: number; readonly total: number }
export function judgeSameFont(sample: FontSample, face: JudgeFace, onStep: (s: JudgeStep) => void, signal?: { readonly aborted: boolean }): JudgeResult;
```
- Consumes: 없음(fontkit 은 과제 10 의 워커가 `JudgeFace` 로 감싼다 — 이 과제는 가짜 얼굴로 시험한다).

- [ ] **Step 1: 실패 시험 — em-path·거리.** `dropDegenerate` 가 `M 0 0 L 0 0` 부분 경로를 빼고 나머지를 지킨다. `emDistance`: 같은 경로 0, 한쪽을 x 로 0.003em 옮기면 3±0.25‰, 빈 경로 Infinity, `stopAbove` 를 넘으면 그 값보다 큰 수를 돌려준다(정확값 아님). 곡선(C·Q)은 조절점 다각형 길이 ÷ 간격 개수로 나눠 뽑는다(Q 는 3차로 올림) — 원 근사 경로와 그것을 0.001em 옮긴 것의 거리가 1±0.25‰.
- [ ] **Step 2: 실패 확인.** `node --test src/core/em-path.test.ts src/judge/outline-distance.test.ts` → 모듈 없음.
- [ ] **Step 3: 구현.** ‰ 로 키운(×1000) 점 표본 → 격자(`OUTLINE_CELL`) 해시 → 점마다 고리를 넓혀 최근접 → 양방향 최댓값. 일찍 멈춤은 한 방향 최댓값이 `stopAbove` 를 넘는 순간.
- [ ] **Step 4: 실패 시험 — 판정 규칙(G10).** 가짜 `JudgeFace`(글리프 표를 들고 있는 객체)로:
  1. 같은 글자 6개, 폭·윤곽 같음 → accept, compared 6.
  2. 한 글자 폭 차 1.01 → reject("폭"), 1.00 → accept.
  3. 한 글자 윤곽 차 2.01‰(점 하나를 0.00201em 옮김) → reject("윤곽"), 1.99 → accept.
  4. 비교 4 → unknown("비교 글자 5 미만").
  5. 글자 10 가운데 대응 못 정함 3(text null·identity 거짓) → unknown(30% > 20%), 2 → 판정 계속.
  6. 후보 cmap 에 없는 글자 1(글리프 0) → reject("없는 글자"), 같은 입력에 대응 못 정함 30% 가 함께 있으면 unknown 이 먼저(차례 — 스펙·선행 측정).
  7. 양쪽 모두 잉크 없음(공백) → 거리 0, 한쪽만 → 불일치.
  8. **구제 양성 대조**: 글자 `.` 의 cmap 글리프 윤곽은 다르지만 같은 얼굴의 다른 글리프(id 99)가 윤곽 1‰·폭 0.5 안 → accept, rescued 1. 그 다른 글리프의 폭이 1.5 다르면 reject.
  8b. **폭만 어긋난 글자는 구제하지 않는다**: cmap 글리프의 윤곽은 같고 폭만 1.5 다르며, 같은 윤곽·맞는 폭의 다른 글리프가 있어도 → reject, rescued 0.
  8c. **공백**: `text` 가 공백류인 글자는 `runLineFontSample` 이 null 로 넘긴다 — 판정에서 Identity 가 아니면 대응 못 정함으로 센다(입력 쪽 시험은 과제 2).
  9. 구제 단계(3)는 윤곽이 어긋난 글자가 있을 때만 돈다 — 모두 맞으면 `onStep` 에 at 3 이 오지 않는다.
  10. identity 참이고 text null 인 글자는 CID 를 글리프 번호로 견준다(0 < cid < numGlyphs), 범위 밖이면 대응 못 정함.
  11. `signal.aborted` 가 참이 되면 다음 글자에서 `{ verdict: "unknown", why: "취소" }` 를 돌려준다.
- [ ] **Step 5: 실패 확인.**
- [ ] **Step 6: 구현.** 차례는 D15 그대로. 폭 비교는 `|g.width − advance(id) × 1000/unitsPerEm|`(g.width null 이면 그 글자는 대응 못 정함으로 센다 — 폭 근거 없음). 단계: 1 읽기(대응 정하기, done/total = 글자 수), 2 견주기, 3 전체 견주기(`face-index.ts` 의 상자 색인 — 글리프 1..numGlyphs−1 의 `pathBox`, 상자 네 변 차 최댓값 ≤ 문턱 + `RESCUE_BOX_SLACK` 인 것만 차 순으로, 거친 표본(`RESCUE_COARSE_STEP`)으로 거른 뒤 정밀 `emDistance`). 색인은 얼굴 하나에 한 번(같은 판정 안에서 다시 쓰기).
- [ ] **Step 7: 통과 확인·`npm test`·`npm run typecheck`.**
- [ ] **Step 8: 커밋** — `판정: 같은 글꼴 판정(R2)의 윤곽 거리·규칙·구제 색인 (4단계 C 과제 1)`.

## 과제 2: 조각 글자표 — 엔진의 내장 윤곽 읽기와 경로 문(D3)

**먼저 읽는다:** `src/engine/line-font-program.ts`·`line-font-ink.ts`·`line-font-ttf-gate.ts`·`line-font-cff-gate.ts`(B 최종 수정의 문), `src/engine/line-glyph-set.ts`(`INVISIBLE_MODES` — 지금 내보내지 않음, 내보낸다), `src/engine/line-shelf.ts`(`SourceLines.page`), `src/engine/line-requests.ts`(요청 처리 꼴), 선행 측정 4절, `spike/lib/same-file-judge.mjs`·`pdf-glyph-table.mjs`(**자료로 읽기만** — import 금지, 바뀐 행의 원인 분석용), `spike/out/exp4/m3/judge.json` 의 꼴(`docs[].pdf`·`pdfFont`·`rows[].group`·`rows[].file`·`rows[].label`·`rows[].faceGlyphs`·`rows[].R2.verdict`·`outlineMax` — 그룹은 same·same-assumed·diffver·repack·othername·neighbor·other, `file` 은 절대 경로이고 `.ttc` 행이 있다).

**Files:**
- Modify: `src/engine/line-font-program.ts`(`Outlines.path`), `src/engine/protocol.ts`, `src/engine/session.ts`, `src/engine/client.ts`
- Create: `src/engine/line-font-sample.ts`, `scripts/measure/judge-reader.mjs`, `scripts/measure/judge-reader.test.mjs`
- Test: `src/engine/line-font-sample.test.ts`, `src/engine/line-font-program.test.ts`(있으면 더하고, 없으면 새로 — **확인하고 쓴다**)

**Interfaces:**
- Consumes: 과제 1 의 `EmPath`·`SampleGlyph`·`FontSample`·`judgeSameFont`.
- Produces:
```ts
// protocol.ts
export interface LineFontSampleRequest { readonly type: "line-font-sample"; readonly id: number; readonly sourceId: SourceId; readonly index: number; readonly font: string /* FontSlot["key"] */ }
export interface LineFontSampleResult { readonly slot: FontSlot; readonly sample: FontSample; readonly unreadable: number }
// line-font-sample.ts
export async function runLineFontSample(lines: SourceLines, sourceId: SourceId, index: number, slotKey: string): Promise<LineFontSampleResult>;
export function slotOf(sourceId: SourceId, font: LineFont, pageIndex: number, resName: string): FontSlot; // D4·D20 — 과제 4 가 FontSlot 타입을 core 로 옮긴다
// Outlines
path(gid: number): EmPath | null;   // em 단위(FontMatrix·unitsPerEm 반영), 그리는 것이 없으면 [], 모르면 null
```

- [ ] **Step 1: 실패 시험 — `Outlines.path`.** `public/fonts/` 의 noto-sans-kr-400(CFF)·nanum-pen-script-400(TrueType)으로 만든 시험 문서(3단계 `embedSubset` 으로 "가" 한 글자) — 엔진이 읽은 내장 프로그램의 "가" 경로가 원본 파일을 fontkit 으로 직접 읽은 "가" 경로(× 1/unitsPerEm)와 `emDistance` 0.01‰ 안. 문(gate)이 거절하는 글리프(B 최종 수정 시험의 사슬 글꼴 — **확인하고 쓴다**)는 null.
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현.** `box(gid)` 가 쓰는 같은 문·같은 `FontWork` 예산을 지난 뒤 fontkit `glyph.path.commands` → `EmPath`(행렬 — TrueType 은 1/unitsPerEm, CFF 는 `cidMatrix`/FontMatrix — `box` 와 같은 변환). 점 수 상한(`glyph-font-limits.ts` 에 `SAMPLE_PATH_POINTS = 20000`)을 넘으면 null.
- [ ] **Step 4: 실패 시험 — `runLineFontSample`.** 시험 문서(4쪽 — 0·1쪽과 3쪽에 같은 사전으로 "가나다 라마"(공백 포함), 2쪽에 다른 사전) → index 3 이면 0~3쪽(앞 5쪽 + 편집 쪽)에서 그 사전의 코드만, 코드마다 한 번, 렌더 모드 3 으로 찍힌 코드는 빠짐, `width` 는 폭 표 값, `text` 는 ToUnicode(공백 코드는 `text: null` — D14), `path` 는 위 경로. 코드가 `SAMPLE_MAX_CODES` 를 넘으면 쪽 차례로 앞에서 자른다. 원본 앞 5쪽보다 뒤의 쪽(index 9)은 0~4쪽 + 9쪽. 내장되지 않은 사전·Type1 FontFile·Type3 은 `slot.judgeable = false` 이고 `glyphs` 는 비어도 된다. Identity-H Type0 + CIDToGIDMap Identity 면 `identity: true` 와 `cid`.
- [ ] **Step 5: 실패 확인 → 구현.** 쪽 모형(`lines.page(i)`)의 `read` 글자들에서 `state.font === 그 사전의 LineFont.id` 인 것. 사전 찾기는 `slotKey` 의 참조로(D4).
- [ ] **Step 6: 요청 잇기.** `line-font-sample` 을 세션·클라이언트에 더하고 요청 꼴 검사 시험.
- [ ] **Step 7: 문 — 재측정 스크립트.** `scripts/measure/judge-reader.mjs [--out verification-out/judge-reader]`:
  1. `spike/out/exp4/m3/judge.json` 을 읽어 `docs[]` 마다 `pdf`(저장소 상대 — `spike/fixtures/` 또는 `samples/`)와 `rows[]` 의 후보 파일(`file`)을 찾는다. 파일이 없으면 "다시 열 수 없음", 열었는데 얼굴(모음이면 `label` 과 같은 PS 이름)의 글리프 수가 `faceGlyphs` 와 다르면 "파일이 바뀜"으로 센다 — 둘 다 ⓐ 대상에서 빠진다(D3).
  2. 문서마다 자식 프로세스(`CHILD_LIMITS`)로: 엔진 길(이 과제의 `runLineFontSample` — 앞 5쪽, `pdfFont.name` 과 같은 이름의 사전, 같은 이름이 여럿이면 글자 수가 가장 많은 것)로 글자표 → 후보마다 `judgeSameFont`(fontkit 얼굴을 `JudgeFace` 로 감싸는 작은 어댑터 — 과제 10 의 것과 같은 꼴을 이 스크립트 안에 둔다).
  3. 같은 문서를 PDF.js(Node, `pdfjs-dist/legacy/build/pdf.mjs`, `disableFontFace: true`·`fontExtraProperties: true`, 자식 프로세스를 `--no-js-float16array` 로)로 열어 같은 글자의 경로(`page.commonObjs` 의 `${loadedName}_path_${fontChar}` — 선행 측정과 같은 내부 자리, **확인하고 쓴다**)를 얻고, 글자마다 두 길의 `emDistance`.
  4. 출력 `summary.json`·`summary.md`: 행마다 (그룹, 선행 측정 R2, 이번 R2, 같음?), 그룹별 표, 두 길 거리 분포(≤0.1·0.25·0.5·1·2‰ 비율, 최댓값), 다시 열 수 없음 수. 경로는 파일 이름만.
  5. 시험(`judge-reader.test.mjs`): 판정 비교·분포 셈 순수 함수만(파일을 읽지 않는다).
- [ ] **Step 8: 문 돌리기와 판정.** 스크립트를 혼자 돌린다. **D3 의 규칙** ⓪ 표본 수(same+same-assumed ≥ 10·neighbor ≥ 15·other ≥ 30) ⓐ same·same-assumed 의 R2 가 모두 같고 neighbor·other 의 reject 가 accept 로 바뀐 행 0 ⓑ 두 길 거리 ≤ 0.5‰ 인 글자 ≥ 99%. 스크립트가 이 셋을 기계적으로 판정해 `summary.md` 첫 줄에 "문: 통과/막힘/판정 불가(표본 부족)"를 적는다. 보고서에 표를 붙인다. 통과하지 못하면 **여기서 멈추고** 결과와 원인(바뀐 행의 글자·거리)을 보고한다 — 조정자가 판정한다. 통과하면 다음.
- [ ] **Step 9: `npm test`·`npm run typecheck` → 커밋** — `엔진: 조각 글자표(line-font-sample)와 내장 윤곽 경로, 판정 경로 재측정 스크립트 (4단계 C 과제 2)`. 재측정 결과 파일은 `verification-out/`(커밋 금지)에 두고 수치는 보고서와 과제 15 의 검증 문서로 옮긴다.

## 과제 3: 글꼴 파일 살피기·삽입 허용·이름 접기·대체 고르기

**먼저 읽는다:** 스펙 7.1·7.3, OpenType 명세의 OS/2 `fsType`·name 표(MDN·Microsoft 문서 — 보고에 출처), `src/app/font-manifest.ts`, `src/engine/line-font-dict.ts`(`stripTag`), fontkit 의 모음·name 읽기(설치본 `node_modules/@cantoo/fontkit` — `create`·`fonts`·`postscriptName`·`familyName`·`subfamilyName`·`fullName`·`fvar` 접근 — **확인하고 쓴다**; `'OS/2'.fsType` 은 숫자가 아니라 객체로 나오므로 쓰지 않고 표 디렉터리로 두 바이트를 읽는다 — 사전 검토 확인). 보유 글꼴 이름은 사전 검토가 확인한 꼴이다: `NotoSansKR-Regular`/가족 `Noto Sans KR`/전체 `Noto Sans KR`(Regular 의 전체 이름에 "Regular" 가 없다), `NotoSerifKR-Bold`/`Noto Serif KR`/`Noto Serif KR Bold`, fsType 모두 0 — 시험은 실제 파일을 읽어 대조한다.

**Files:**
- Create: `src/core/font-embed-rule.ts`, `src/core/font-name-fold.ts`, `src/judge/font-inspect.ts`
- Modify: `src/app/font-manifest.ts`(보유 글꼴 이름 — `psName`·`fullName`·`familyNames`), `src/core/glyph-font-limits.ts`(`FONT_FILE_MAX_BYTES = 64 * 1024 * 1024`)
- Test: 각 `.test.ts`, `src/app/font-manifest.test.ts`(이름 대조 더하기)

**Interfaces:**
- Produces:
```ts
// font-embed-rule.ts
export type FontEmbedRefusal = "no-os2" | "restricted" | "preview-print" | "no-subset" | "bitmap-only" | "variable";
export function embedRule(fsType: number | null, hasFvar: boolean): "editable" | "installable" | FontEmbedRefusal;
// font-name-fold.ts
export function foldName(name: string): string;               // #xx 풀기, 꼬리표 빼기, 공백·하이픈·밑줄 빼기, 소문자
export function sameFontName(slotBaseName: string, names: readonly string[]): boolean;
export function ownedCandidates(slotBaseName: string): readonly FontKey[];   // sans/serif 400·700 가운데 이름이 맞는 것
export function fallbackFor(slot: Pick<FontSlot, "baseName" | "serif" | "bold">): FontKey;  // D16
// font-inspect.ts (판정 워커 안에서만 — fontkit)
export type FontFileRefusal = "too-large" | "format" | "broken" | "no-usable-face";
export interface FaceInfo { readonly index: number; readonly postscriptName: string; readonly fullName: string; readonly family: string; readonly subfamily: string; readonly embed: "editable" | "installable" | FontEmbedRefusal; readonly variable: boolean; readonly glyphs: number }
export function inspectFont(fk: FontkitModule, bytes: Uint8Array): { readonly faces: readonly FaceInfo[] } | { readonly refused: FontFileRefusal };
```

- [ ] **Step 1: 실패 시험 — `embedRule`(G9).** null → `no-os2`; 0 → installable; 8 → editable; 4 → preview-print; 2 → restricted; 4|8 → editable(가장 덜 막는 것); 2|4 → preview-print; 8|0x0100 → no-subset; 0|0x0200 → bitmap-only; hasFvar → variable(다른 값보다 먼저).
- [ ] **Step 2: 실패 시험 — 이름.** `foldName("ABCDEF+Malgun#20Gothic-Bold")` = `"malgungothicbold"`; `sameFontName("NotoSansKR-Regular", ["Noto Sans KR"])` 참(앞부분이 가족 이름); `ownedCandidates("BAAAAA+NotoSerifKR-Bold")` = `["serif-700", "serif-400"]` 처럼 가족이 맞는 것(굵기가 맞는 것 먼저); `fallbackFor({ baseName: "HYGothic-Medium", serif: null, bold: null })` = sans-400, `{ baseName: "Batang", serif: true, bold: false }` = serif-400, `{ baseName: "MalgunGothicBold", serif: false, bold: null }` = sans-700(이름의 Bold), `/FontWeight 700` → bold.
- [ ] **Step 3: 실패 시험 — `inspectFont`.** 보유 글꼴 다섯: 얼굴 1개, 이름이 `font-manifest.ts` 에 적은 값과 같다(이 대조가 매니페스트 이름의 근거), embed 가 거절이 아니다. 64MB 를 넘는 가짜 바이트 → too-large, 앞 4바이트 `wOFF` → format, `OTTO` + 표 디렉터리에 `CFF2` 만 → format, 잘린 바이트 → broken, OS/2 의 fsType 두 바이트만 2 로 고친 보유 TrueType → 얼굴 embed `restricted`. 모음은 시험 글꼴이 없으므로 **바이트를 손으로 이어 만든 ttcf 머리 + 보유 TrueType 두 벌**(오프셋 표를 고친 것)로 얼굴 2개를 읽는다 — 만들기 어렵다면 그 사실을 보고하고 모음 경로는 과제 10 의 실제 Chrome 확인에서 이 PC 글꼴로 본다.
- [ ] **Step 4: 실패 확인 → 구현.** OS/2·fvar 는 fontkit 의 표 접근으로 읽되, 없으면 직접 표 디렉터리를 읽는 작은 함수(16바이트 꼬리표 목록)로 확인한다.
- [ ] **Step 5: `npm test`·typecheck → 커밋** — `글꼴: 파일 살피기·삽입 허용·이름 접기·대체 고르기 (4단계 C 과제 3)`.

## 과제 4: 편집 값의 글꼴 선택과 새 갈래 — 상태·프로토콜·문구의 타입

**먼저 읽는다:** `src/core/line-edits.ts`(`LineEdit`·`isLineEdit`·`hasExactKeys`·`sameLineEdit`·`sameVerdict`·`toLineInput`·`tagCounts`·`LINE_TAGS`), `src/core/line-info.ts`(`LineRefusal`·`LineJudgement`·`tagsLabelOrder`), `src/app/line-text.ts`(`LINE_TAG_TEXT`·`VERDICT_TEXT`·`REFUSAL_TEXT`·`SUMMARY_ORDER` — 문구 표는 모두 여기), `src/engine/protocol.ts`(`LineEditInput`), `src/engine/line-requests.ts`(`isEdit`), `src/engine/line-plan.ts`(`EditInput`), `src/app/line-text.ts`(`REFUSAL_TEXT`·`VERDICT_TEXT`·`SUMMARY_ORDER`·`summaryLines`), `src/engine/build-notices.ts`, `src/app/download-text.ts`, `src/core/line-replace-summary.ts`, B 가 넘긴 「편집 값에 필드를 더할 때 고칠 곳」.

**Files:**
- Create: `src/core/glyph-font-key.ts`
- Modify: 위 「먼저 읽는다」의 파일들
- Test: 각 시험 파일에 더하기

**Interfaces:**
- Produces:
```ts
// glyph-font-key.ts
export type GlyphFontKey = `owned:${FontKey}` | `user:${string}:${number}`;
export function ownedKey(k: FontKey): GlyphFontKey;
export function userKey(sha256Hex: string, face: number): GlyphFontKey;
export function parseGlyphFontKey(v: string): { kind: "owned"; font: FontKey } | { kind: "user"; hash: string; face: number } | null;
export function isGlyphFontKey(v: unknown): v is GlyphFontKey;
export type FontTag = "imported" | "same-name" | "fallback";
export interface LineFontChoice { readonly key: GlyphFontKey; readonly tag: FontTag; readonly name: string }
export function isLineFontChoice(v: unknown): v is LineFontChoice;
export const weakerTag: (a: FontTag, b: FontTag) => FontTag;   // fallback < same-name < imported
// FontSlot·GlyphNeed (D20) — core/line-info.ts 로
export interface FontSlot { readonly key: string; readonly baseName: string; readonly embedded: boolean; readonly kind: "type0" | "truetype" | "type1" | "type3"; readonly serif: boolean | null; readonly bold: boolean | null; readonly judgeable: boolean }
export interface GlyphNeed { readonly slot: FontSlot; readonly chars: readonly string[] }
// line-edits.ts
export type LineTag = "erased" | "shifted" | "bold" | "imported" | "same-name" | "fallback";
export interface LineVerdict { readonly tags: readonly LineTag[]; readonly erased: number; readonly overflow: boolean; readonly added?: number; readonly fontName?: string }
export interface LineEdit { …; readonly font?: LineFontChoice }
// line-info.ts
LineRefusal 에 "font-lacks" | "glyph-type3"   // 글꼴 파일 거절은 화면 쪽 타입(D25)
LineJudgement 거절 갈래에 readonly needs?: readonly GlyphNeed[]
```

- [ ] **Step 1: 실패 시험 — 열쇠·선택.** `ownedKey("sans-400")` = `"owned:sans-400"`; `parseGlyphFontKey("user:" + "a".repeat(64) + ":0")` 성공, 63자·대문자·음수 얼굴·`owned:sans-500` 은 null; `isLineFontChoice` 가 빈 이름·모르는 tag·남는 키를 거절; `weakerTag` 표.
- [ ] **Step 2: 실패 시험 — 편집 값.** `isLineEdit` 가 `font` 를 선택 키로 받고(`hasExactKeys`), `verdict.added`·`fontName` 은 둘 다 있거나 둘 다 없어야 하고 `added > 0` 정수, `font` 가 있으면 `verdict.added > 0` 이고 `verdict.tags` 에 `font.tag` 가 있어야 한다(정규형 — D2·D12). `sameLineEdit`·`sameVerdict` 가 `font`·`added`·`fontName` 을 견준다. `toLineInput` 은 `font` 가 있을 때만 조건부 펼치기. 엔진 `isEdit` 같은 규칙(엔진 쪽은 `added` 를 보지 않는다 — 입력에는 판정 결과가 없다). `tagCounts` 가 새 셋을 센다.
- [ ] **Step 3: 실패 시험 — 문구.** `VERDICT_TEXT` 새 셋(D12 문구 — `"3자를 ‘본고딕 보통’ 글꼴 파일에서 넣었습니다"`), `REFUSAL_TEXT` 새 둘: font-lacks `"‘${char}’ 글자가 고른 글꼴에도 없어 넣을 수 없습니다"`(char 없으면 "고른 글꼴에 없는 글자가 있어 넣을 수 없습니다"), glyph-type3 "이 줄의 글꼴에는 새 글자를 넣을 수 없습니다(Type 3 글꼴)". `tagsLabelOrder` 가 새 갈래 셋을 다룬다. glyph-missing 문구는 그대로(글꼴 고르기 자리가 따로 다음 길을 보인다). `summaryLines` 가 D12 의 차례로 "그 가운데 대체 글꼴 1곳, 가져온 글자 2곳, …". 내려받기 셈(D26) — `LineEditCounts`·`EMPTY_DETAIL`·`NO_LINE_EDITS`·`buildNotices` 의 새 칸, 화면 시험들의 글자 그대로 적은 `detail` 은 없는 칸을 0 으로 읽는 기존 규칙(`?? NO_LINE_EDITS`)이 지킨다(**확인하고 쓴다**). `REFUSAL_BUCKET`(`line-replace-summary.ts`)에 font-lacks·glyph-type3 → `"font"`.
- [ ] **Step 4: 실패 확인 → 구현.** `satisfies` 표가 빠진 곳을 알려 주면 모두 채운다. 엔진 계획은 아직 `font` 를 쓰지 않는다(과제 7) — 받아서 무시하는 것이 이 과제의 끝.
- [ ] **Step 5: `npm test`·typecheck → 커밋** — `상태: 편집 값의 글꼴 선택·새 갈래 셋·거절 까닭 셋 (4단계 C 과제 4)`. 보고에 마이그레이션 한 줄(Global Constraints 16).

## 과제 5: 엔진 글꼴 등록소와 등록 클라이언트

**먼저 읽는다:** `src/engine/font-shelf.ts`(파싱·`sameBytes`·`EngineError("font-unavailable")`), `src/engine/session.ts`·`engine-connection.ts`(`onRespawn`)·`client.ts`, `src/engine/errors.ts`, `src/app/font-store.ts`(보유 글꼴 바이트), `src/app/line-parts.ts`.

**Files:**
- Create: `src/engine/font-registry.ts`, `src/app/glyph-font-registry-client.ts`
- Modify: `protocol.ts`(`font-register`·`font-forget`, `EngineErrorCode` 에 `font-unknown`·`font-limit`), `session.ts`, `client.ts`·`engine-connection.ts`(보내기 감싸기 한 곳), `src/core/glyph-font-limits.ts`(`REGISTRY_MAX_FONTS = 16`, `REGISTRY_MAX_BYTES = 256 * 1024 * 1024` — 근거: 엔진 워커 하나가 원본·선반과 함께 들 몫으로, 24GiB 기기에서 B 의 검증 RSS 최댓값 1.27GB 에 더해도 여유가 있는 값)
- Test: `src/engine/font-registry.test.ts`, `src/app/glyph-font-registry-client.test.ts`

**Interfaces:**
- Produces:
```ts
// font-registry.ts (워커 모듈 전역 하나)
export interface RegisteredFont { readonly key: GlyphFontKey; readonly bytes: Uint8Array; readonly face: FontkitFont /* canonicalize 거친 얼굴 */; readonly canon: GlyphCanon; readonly hash16: string /* 꼬리표 씨앗 */; readonly trusted: boolean /* 보유 글꼴 — 커닝 허용(D24) */ }
export function registerFont(key: GlyphFontKey, bytes: Uint8Array, fk: FontkitModule): Promise<void>;  // 같은 열쇠·같은 바이트면 다시 풀지 않음
export function forgetFonts(keys: readonly GlyphFontKey[]): void;
export function registeredFont(key: GlyphFontKey): RegisteredFont;   // 없으면 EngineError("font-unknown", …, { font: key })
export function pinFonts<T>(keys: readonly GlyphFontKey[], work: () => Promise<T>): Promise<T>;   // 요청 동안 잊지 않음(I6)
export function registryFontkit(): Fontkit;   // pdf.registerFontkit 에 줄 꾸러미 — 등록소 바이트면 푼 얼굴을 그대로(FontShelf.fontkit() 꼴)
export function resetRegistry(): void;   // 시험용
// glyph-font-registry-client.ts
export interface FontBytesSource { bytes(key: GlyphFontKey): Uint8Array | null }   // 보유 = font-store, 사용자 = glyph-font-store
export function withFontRetry(send: <T>(req: EngineRequest) => Promise<T>, register: (key: GlyphFontKey, bytes: Uint8Array) => Promise<void>, source: FontBytesSource): <T>(req: EngineRequest) => Promise<T>;  // 엔진 클라이언트의 보내기를 한 곳에서 감싼다(I5)
```

- [ ] **Step 1: 실패 시험 — 등록소(G9·G11).** 보유 글꼴 바이트 등록 → `registeredFont` 성공. 사용자 열쇠의 해시가 바이트의 sha-256 과 다르면 거절(`font-unavailable` — 화면이 열쇠를 바이트에서 만든다는 약속을 엔진이 다시 확인). 모음의 얼굴 번호가 범위 밖이면 거절. `embedRule` 거절 얼굴(fsType 2 — 시험은 OS/2 표의 fsType 두 바이트만 고친 보유 TrueType 바이트)·fvar 는 사용자 열쇠면 거절, 보유 열쇠는 검사하지 않는다(D17·스펙 7.3 — 사용자 파일만). 17번째 등록이면 가장 오래 안 쓴 것을 잊는다. 합 256MB 를 넘으면 같다. 단 `pinFonts` 안에서 가리키는 열쇠는 잊지 않고, 고정된 것만으로 상한을 넘으면 `font-limit`. `forgetFonts` 뒤 `registeredFont` → `font-unknown`. `registryFontkit().create(등록소 바이트)` 가 등록소의 얼굴과 같은 객체.
- [ ] **Step 2: 실패 시험 — 클라이언트.** 가짜 엔진: 첫 요청이 `font-unknown`(열쇠 k) → 등록 한 번 → 같은 요청 다시 → 성공. 다시 보낸 요청도 `font-unknown` 이면 그 오류를 던진다(무한 되풀이 없음). 바이트가 없으면(`source.bytes` null) `MissingAssetError` 꼴의 오류. 워커가 다시 뜬 뒤(`onRespawn` 흉내 — 등록소 비움) `line-info`·`preview`·`build`·`line-replace` 각각이 한 번 다시 등록 후 성공한다 — 감싸기가 엔진 클라이언트 한 곳에 있어서다.
- [ ] **Step 3: 실패 확인 → 구현.** 바이트는 복사(D5 — transfer 아님). 해시는 워커의 `crypto.subtle.digest("SHA-256", …)`(Node 시험에서도 `globalThis.crypto.subtle` 이 있다 — **확인하고 쓴다**).
- [ ] **Step 4: 요청 잇기·꼴 검사 시험 → `npm test`·typecheck → 커밋** — `엔진: 글꼴 등록소(한 번 등록·열쇠로 가리키기)와 다시 등록 클라이언트 (4단계 C 과제 5)`.

## 과제 6: 새 조각과 자원 덮개 — 옆 문서

**먼저 읽는다:** `src/engine/subset-font.ts`(`subsetTag`·`embedSubset`·`includeNotdef` — 내부 자리 꼴 확인의 본), `src/engine/font-shelf.ts`(`fontkit()` — 꾸러미의 본), `src/engine/glyph-canon.ts`, `node_modules/@cantoo/pdf-lib/cjs/core/embedders/CustomFontSubsetEmbedder.js`(`encodeText` 가 `layout` 을 부른다 — 쓰지 않는다; `subset.includeGlyph`·`glyphs`·`glyphIdMap`)·`CustomFontEmbedder.js`(CFF 면 `CIDFontType0`+`FontFile3`, TrueType 면 `CIDFontType2`; `/W` 는 반올림 없이 `advanceWidth * scale`)·`PDFObjectCopier`(`core/index.d.ts` 로 내보냄), `src/engine/line-resources.ts`(`ResourceView`·`resourceView`), `src/engine/line-font.ts`(`LineFont` 인터페이스·`createFontReader(ctx, …)`·`fontContext`), `src/engine/page-append.ts`(`PageNames.add` 의 이름 고르기 — 0 부터, D8 은 1 부터).

**Files:**
- Create: `src/engine/line-glyph-subset.ts`, `src/engine/line-glyph-overlay.ts`
- Modify: `src/engine/subset-font.ts`(꼬리표 일반화 `glyphSubsetTag(seed, ids)` — 기존 `subsetTag(key, ids)` 는 그것을 부른다, 동작 그대로), `src/core/glyph-font-limits.ts`(`SUBSET_CACHE = 32`)
- Test: `src/engine/line-glyph-subset.test.ts`, `src/engine/line-glyph-overlay.test.ts`, `src/engine/subset-font.test.ts`(꼬리표 회귀)

**Interfaces:**
- Produces:
```ts
// line-glyph-subset.ts
export interface GlyphSubset {
  readonly key: GlyphFontKey;
  readonly doc: PDFDocument;          // 옆 문서(고치지 않는다 — 만든 뒤 읽기만)
  readonly fontRef: PDFRef;           // 옆 문서 안의 Type0 사전
  readonly ids: readonly number[];    // 원래 글리프 번호 오름차순
  readonly codeOf: ReadonlyMap<number, number>;  // 원래 글리프 번호 → 부분 집합 코드(2바이트)
}
export async function glyphSubset(font: RegisteredFont, ids: readonly number[]): Promise<GlyphSubset>;  // LRU 캐시, encodeText 없이 includeGlyph(D6)
export function glyphFontId(subset: GlyphSubset): string;   // "glyph:<GlyphFontKey>:<꼬리표>" — 덮개 LineFont 의 id(D9)
export function newFontNames(existing: ReadonlySet<string>, keys: readonly GlyphFontKey[]): ReadonlyMap<GlyphFontKey, string>;  // D8
// line-glyph-overlay.ts
export function overlayResources(base: ResourceView, added: ReadonlyMap<string /*이름*/, GlyphSubset>, read: FontReader): ResourceView;  // D9
```

- [ ] **Step 1: 실패 시험 — 결정성.** 같은 (보유 sans-400, [ㄱ의 글리프, 가의 글리프]) 를 두 번(캐시를 비우고) 만들면 옆 문서(`updateMetadata: false`)의 **폰트 객체들만** 직렬화한 바이트가 같다(메타데이터 날짜가 끼지 않게). 글리프 목록 차례를 섞어 넣어도 같다(오름차순으로 고정). 꼬리표: 보유는 기존 `subsetTag` 와 같은 값(회귀), 사용자는 해시 앞 16자를 씨앗으로. `codeOf` 가 `glyphIdMap` 과 같다. GSUB 가 바꿀 수 있는 글자여도(`layout` 을 부르지 않으므로) 든 글리프 번호 = 요청한 번호.
- [ ] **Step 2: 실패 시험 — 읽기.** 옆 문서의 Type0 사전을 옆 문서 전용 리더로 읽은 `LineFont`: `kind` type0, `embedded` 참, `codesFor("가")` 가 `codeOf` 의 코드, `text(그 코드)` = "가", `width` = 옆 문서 `/W` 를 직접 읽은 값(반올림 없이 `advanceWidth × 1000/unitsPerEm`). 하위 종류는 CFF 글꼴(sans·serif)이면 `CIDFontType0`, TrueType(pen)이면 `CIDFontType2` 를 모두 받는다. `.notdef` 가 들어 있다.
- [ ] **Step 3: 실패 시험 — 이름(D8).** 기존 `{F1, MPFg1}` 에 열쇠 둘(`owned:serif-400`, `owned:sans-400` — 문자열 차례로 sans 가 먼저) → `MPFg2`·`MPFg3`.
- [ ] **Step 4: 실패 시험 — 덮개(C1).** `overlayResources(base, {MPFg2 → subset})` 의 `font("MPFg2")` 가 그 폰트를 감싼 `LineFont` 로 `id` 가 `glyphFontId(subset)`, `font("F1")` 은 base 그대로, 같은 이름을 두 번 물으면 같은 객체. 서로 다른 열쇠의 두 옆 문서 폰트는 옆 문서 안 참조 번호가 같아도 id 가 다르고, 원본 폰트(같은 참조 번호를 갖게 만든 시험 문서)의 id 와도 다르다. 감싼 객체의 `ink`·`codesFor`·`width`·`text` 가 원래 객체와 같은 값.
- [ ] **Step 5: 실패 확인 → 구현.** 모음 글꼴은 등록소 꾸러미(`registryFontkit()`)가 고른 얼굴을 넘기므로 `embedFont` 에 얼굴 옵션이 필요 없다(설치본에는 `fontIndex` 가 없고 `postscriptName` 이 있다 — 꾸러미를 쓰므로 둘 다 쓰지 않는다). 모음 시험은 과제 3 의 손으로 만든 ttcf(얼굴 2)로 얼굴 1 의 부분 집합을 만든다(만들지 못했으면 과제 10 의 실제 Chrome 확인에서 이 PC 의 모음으로 본다).
- [ ] **Step 6: `npm test`·typecheck → 커밋** — `엔진: 새 글자 조각(옆 문서)·자원 이름·자원 덮개 (4단계 C 과제 6)`.

## 과제 7: 계획에 새 글자 잇기 — 셋째 걸음·두 걸음 계획·커닝

**먼저 읽는다:** `src/engine/line-encode.ts`(`encodeChar`·`candidates`·`readsBack`·`widthDiff`), `src/engine/line-plan.ts`(`planLineEdit`·`classify`·`insertBase`·`refusalOf`), `src/engine/line-keep.ts`(`switchPatch`·`itemOf`·`runsOf`), `src/engine/line-relayout-bytes.ts`(`swapMiddle`·`sameDict`), `src/engine/line-apply.ts`(`applyLineEdits`·`planAll`·`commitPlans`·`PageDeps`), `src/engine/line-format-apply.ts`, `src/engine/line-requests.ts`(`computeLines`), `src/engine/line-spacing.ts`(`SpacingRule`), `src/engine/line-relayout-place.ts` 머리말.

**Files:**
- Create: `src/engine/line-glyph-plan.ts`, `src/engine/line-glyph-kern.ts`
- Modify: `line-encode.ts`, `line-plan.ts`, `line-keep.ts`, `line-relayout-bytes.ts`, `line-spacing.ts`, `line-requests.ts`
- Test: `src/engine/line-glyph-plan.test.ts`, `src/engine/line-glyph-kern.test.ts`, `line-encode.test.ts`·`line-keep.test.ts` 더하기

**Interfaces:**
- Consumes: 과제 4·5·6.
- Produces:
```ts
// line-encode.ts
export interface GlyphSource { readonly key: GlyphFontKey; glyphFor(char: string): { readonly id: number; readonly inked: boolean; readonly space: boolean } | null }
export interface NewGlyphNeed { readonly edit: number /*줄*/; readonly base: Glyph; readonly char: string }
export function encodeChar(char: string, base: Glyph, lineGlyphs: readonly Glyph[], set: GlyphSet, third?: ThirdStep): EncodeResult;
export type ThirdStep = { readonly mode: "collect"; readonly need: (n: NewGlyphNeed) => void; readonly source: GlyphSource } | { readonly mode: "use"; readonly fonts: ReadonlyMap<GlyphFontKey, { font: LineFont; name: string; codeOf: ReadonlyMap<number, number> }>; readonly source: GlyphSource };
// EncodeResult 거절에 "font-lacks" | "glyph-type3"
// line-glyph-plan.ts
export function collectGlyphNeeds(model: PageModel, edits: readonly EditInput[]): { readonly needs: ReadonlyMap<number /*편집 줄*/, readonly GlyphNeed[]>; readonly ids: ReadonlyMap<GlyphFontKey, readonly number[]> };  // D11 ① — 끝까지 모은다
export async function glyphModel(model: PageModel, edits: readonly EditInput[]): Promise<{ readonly model: PageModel /*덮개 씌운 것 — 새 글자가 없으면 같은 객체*/; readonly added: ReadonlyMap<string /*자원 이름*/, GlyphSubset>; readonly needs: ReadonlyMap<number, readonly GlyphNeed[]> }>;
// computeLines (line-requests.ts) — 한 줄 고정(D11 ②):
//   const g = await glyphModel(view.model, edits); const r = await applyLineFormats(g.model, edits, relayoutLine); return { ...r, added: g.added };
// LinePlan 에 added?: number·fontName?: string — commitPlans 가 판정(verdict)에 옮긴다
// line-spacing.ts — SpacingRule.gap(left: Glyph, right: { char: string; enc: Encoded }, line)  (D24 — 오른 글자의 폰트 신원)
```

- [ ] **Step 1: 실패 시험 — 셋째 걸음(G1·G2·G3).** 시험 문서: sans-400 부분 집합으로 "가나다" 를 찍은 줄(3단계 `embedSubset`). 편집 "가나라"(라는 찍힌 적 없음):
  1. `font` 없음 → `glyph-missing` + `needs`(슬롯 하나 — 이 사전, chars ["라"]). 한 편집에 새 글자 셋이 두 조각에 걸치면(시험 문서에 둘째 사전으로 찍은 낱말을 함께 고침) `needs` 둘·chars 모두(I3).
  2. `font: { key: owned:sans-400, tag: imported, name: 본고딕 보통 }` + 등록됨 → 받아짐, 갈래 `imported`(+ 폭이 같으므로 shifted 없음 — 같은 글꼴 파일이라 폭이 같다), `added` 1, `fontName` "본고딕 보통". 저장 패치에 `/MPFg1 <크기> Tf [<라의 코드>] TJ /<원래 이름> <크기> Tf`.
  3. 같은 편집, 바탕을 Type 3 줄로 → `glyph-type3`.
  4. `font: owned:pen-400` 로 한자 "漢" → `font-lacks` + char "漢"(나눔펜글씨에 없다 — **확인하고 쓴다**, 없으면 그 글꼴에 없는 다른 글자).
  5. G1: `GlyphSource.glyphFor` 이음매가 `{ inked: false, space: false }` 를 돌려주면 `font-lacks`. 덮개 `LineFont.ink` 이음매가 `"empty"` 를 돌려줘도 `font-lacks`(넣은 뒤 확인 — D10).
  6. 폭이 다른 글꼴(`owned:serif-400` 로 "라") → 다시 놓기, 갈래 `[shifted, fallback]`(tag 가 fallback 이면) — 원점 유지 길로 가지 않는다(검사 1).
  7. 공백 " " 은 셋째 걸음으로 가지 않는다(A 의 `gap` 규칙 그대로).
- [ ] **Step 2: 실패 시험 — 두 걸음(D11).** 같은 쪽의 두 편집이 같은 열쇠로 새 글자 셋을 넣으면 조각 하나, 코드는 원래 글리프 번호 오름차순으로 정해진 부분 집합 코드. 한 편집이 conflict 로 빠지면 그 결과의 `added` 조각에는 여전히 합집합이 있다(판정 길 — 해 없음 — 시험은 저장 길 쪽이 과제 8 임을 주석으로).
- [ ] **Step 3: 실패 시험 — 검사 2·3 이 새 폰트로 돈다(G4·G5).** 덮개 이음매로 옆 문서 ToUnicode 의 "라" 를 "마" 로 바꾼 사전을 쓰면 `readback`. 덮개가 저장 이름 `MPFg1` 을 **같은 참조 번호를 가진 다른 열쇠의 옆 문서 폰트**로 풀면 검사 3 `verify`(id 가 다르므로 — C1).
- [ ] **Step 4: 실패 시험 — 서식과 함께.** 굵게·색·크기 서식이 걸린 줄에 새 글자 → B 의 서식 단계가 새 글자까지 덮는다(서식 범위 안의 `Tf` 가 하나 더 있을 뿐 — 굵게면 그 `Tf` 뒤에 `w` 를 다시 적고, 크기면 그 `Tf` 크기에도 배율). 합성 대조 ⑦ 통과.
- [ ] **Step 5: 실패 시험 — 커닝(D24).** 보유 sans-400 의 라틴 "AV"(xAdvance 593 대 advance 608 — 커닝 −15, 사전 검토 확인)를 새 글자로 넣는 다시 놓기에서 두 글자 사이 틈 = −15/1000em × 크기. 원래 글자와 새 글자 사이 틈은 원래대로. 같은 입력을 사용자 열쇠(같은 바이트를 `user:` 열쇠로 등록 — `trusted` 거짓)로 넣으면 커닝 0.
- [ ] **Step 6: 실패 확인 → 구현.** `computeLines` 를 Interfaces 의 한 줄 그대로 고친다(새 글자가 없으면 `glyphModel` 이 같은 모형을 돌려주고 `added` 는 비어 지금 길과 같다 — B 의 시험이 모두 그대로 통과해야 한다). 새 폰트의 Tf 크기는 바탕 글자 크기(D10 — `switchPatch` 는 `head.state.size`, `swapMiddle` 은 `head.site.at.state.size` 를 이미 쓴다, 사전 검토 확인). 서식 단계가 거절로 글 단계부터 다시 돌 때도 같은 덮개 모형을 쓴다.
- [ ] **Step 7: `npm test`·typecheck → 커밋** — `엔진: 새 글자를 글꼴 파일에서 — 셋째 걸음·두 걸음 계획·새 글자 커닝 (4단계 C 과제 7)`.

## 과제 8: 저장·미리보기에 새 조각 쓰기

**먼저 읽는다:** `src/engine/text-edit-write.ts`(`writeAllLineEdits`·`writeLineEdits`·`planTarget`·`checkOutcomes`·`dropUnreached`), `src/engine/page-content.ts`(`writePageContent`), `src/engine/build.ts`(`rewritePipeline` 의 차례), `src/engine/page-preview.ts`(copy·subset 두 길), `src/engine/page-append.ts`(`PageNames` 의 얕은 복제), `scripts/verify/object-criteria.mjs` 의 도달성 걷기(**확인하고 쓴다**).

**Files:**
- Create: `src/engine/line-glyph-write.ts`
- Modify: `text-edit-write.ts`, `build-notices.ts`
- Test: `src/engine/line-glyph-write.test.ts`, `text-edit-write.test.ts`·`page-preview.test.ts` 더하기

**Interfaces:**
- Produces:
```ts
export function attachSubsets(ctx: PDFContext, leaf: PDFDict, added: ReadonlyMap<string /*이름*/, GlyphSubset>): "attached" | "name-taken";  // D7·D8
```

- [ ] **Step 1: 실패 시험 — 저장(G6·G7·G8).** 과제 7 의 시험 문서와 편집(새 글자 "라", owned:sans-400)으로 `build`:
  1. 결과 파일을 다시 열어 그 쪽 `/Resources /Font /MPFg1` 이 Type0·Identity-H·ToUnicode 를 가진 사전(하위 종류 `CIDFontType0`·`CIDFontType2` 모두 받음), 내용 스트림의 코드가 계획과 같고, PDF.js(Node)로 다시 읽은 글이 "가나라"(기준 4 의 엔진 쪽 확인).
  2. 원본 폰트 조각의 바이트가 그대로(스펙 6.1-3).
  3. 공유 자원(두 쪽이 같은 `/Resources`)이면 편집하지 않은 쪽의 자원에 `MPFg1` 이 없다.
  4. G6: 결과 문서 쪽 자원에 `MPFg1` 이 이미 다른 값으로 있게 만든 입력(시험이 저장 직전 상태를 꾸민다) → `line-edit-refused`(조용히 다른 이름을 쓰지 않는다).
  5. G7: 판정에서 conflict 로 거절된 편집이 상태에 없도록(상태는 늘 받아진 편집뿐) 하되, **같은 쪽 다른 편집이 같은 열쇠의 다른 글자를 쓰던 상태에서 그 편집을 지운 뒤** 저장 → 결과 파일의 부분 집합에 지운 편집의 글리프가 없다(ToUnicode·`/W` 로 확인), 옆 문서의 다른 객체가 결과 파일에 닿지 않는다(도달성 걷기 — 트레일러에서 닿지 않는 객체 0).
  6. G8: 편집 값의 `font.tag` 를 imported → fallback 으로 바꾸거나 `verdict.added` 를 2 로 바꾸면 `line-edit-refused`.
  7. 암호 문서 fixture(A 의 것 — **확인하고 쓴다**)에서 새 글자 저장 뒤 암호가 다시 걸리고 다시 열어 글이 맞다(기준 10).
- [ ] **Step 2: 실패 시험 — 미리보기.** copy 길·subset 길 모두 같은 줄 번호·같은 자원 이름·화면 = 저장(한 쪽 PDF 의 그 쪽 내용 바이트와 저장 파일의 그 쪽 내용 바이트가 같다).
- [ ] **Step 3: 실패 확인 → 구현.** `writeLineEdits` 가 `computeLines` 결과의 `added` 를 받아 `attachSubsets` → `writePageContent`. 복사는 `PDFObjectCopier.for(옆 문서, 결과 문서).copy(Type0 사전)`. 같은 열쇠·같은 글리프 집합이 여러 쪽에 있어도 쪽마다 따로 복사한다(쪽마다 집합이 다르다 — 파일이 조금 커진다, 과제 14 가 잰다). 보고 셈(D26).
- [ ] **Step 4: `npm test`·typecheck → 커밋** — `엔진: 저장·미리보기에 새 글자 조각 복사·자원 달기·갈래 재계산 (4단계 C 과제 8)`.

## 과제 9: 찾아 바꾸기와 새 글자 — 엔진 지도·둘째 걸음·요약 셈

**먼저 읽는다:** `src/engine/line-replace.ts`(`intrinsic`·받아들이기 덩어리·`replace-limit`), `src/core/line-replace-summary.ts`(`ReplaceBucket`·`summarizeReplace`·`REFUSAL_BUCKET`), `src/app/replace-flow.ts`(`createReplaceFlow`·`pagesToAsk`·진행·취소), `src/app/replace-text.ts`(`KEPT_ORDER`·`UNABLE_ORDER`), B 의 D15·D16, `docs/verification/stage4b.md` 5절.

**Files:**
- Modify: `protocol.ts`(`line-replace` 의 `fonts?: Readonly<Record<string /*조각 열쇠*/, LineFontChoice>>`), `line-replace.ts`, `line-replace-summary.ts`, `replace-flow.ts`, `replace-text.ts`
- Test: 각 시험 더하기

**Interfaces:**
- Produces:
```ts
export type ReplaceBucket = … | "imported" | "same-name" | "fallback";
export interface ReplaceFontPolicy { choose(needs: readonly GlyphNeed[], signal: AbortSignal, onProgress?: (ratio: number) => void): Promise<LineFontChoice | null>; readonly allowFallback: boolean }  // D23 — 과제 10 이 구현
```

- [ ] **Step 1: 실패 시험 — 엔진.** `line-replace` 에 `fonts` 가 있으면 그 곳 줄의 새 글자 조각들이 모두 같은 선택으로 풀릴 때만 편집에 `font` 를 담고(갈래 = 가장 약한 것), 조각마다 선택이 다르면 그 곳은 `glyph-missing` 그대로. `glyph-missing` 은 여전히 다른 편집과 무관한 거절(`intrinsic`)이다 — 그러나 `fonts` 로 받아진 곳은 다른 편집과 함께 계산된다(덩어리 받아들이기 그대로). 받아진 곳의 `changes` 에 `font` 가 실린다.
- [ ] **Step 2: 실패 시험 — 요약 둘째 걸음.** 가짜 엔진·가짜 정책: 첫 걸음에서 `font` 버킷 3곳(두 쪽) → 정책이 쪽1의 조각만 고름 → 쪽1만 다시 묻고 → 요약 `imported` 2·`font` 1. `allowFallback` 이 꺼져 있으면 정책은 대체를 고르지 않는다. 취소하면 둘째 걸음 중간이어도 아무것도 넣지 않는다. 진행률은 D23a 의 두 단계 고정 가중(0.7·0.3): 첫 걸음 10/10 = 0.7, 둘째 걸음이 생겨도 값이 줄지 않고(단조), 둘째 걸음이 없으면 0.7 에서 곧바로 완료. 둘째 단계 이름 "글꼴 확인"·`n/N`.
- [ ] **Step 3: 실패 시험 — 문구.** `KEPT_ORDER` 에 가져온 글자·같은 이름 글꼴·대체 글꼴(스펙 5.5 "C: 가져온 글자·대체 글꼴 n곳").
- [ ] **Step 4: 실패 확인 → 구현 → `npm test`·typecheck → 커밋** — `찾아 바꾸기: 새 글자 곳의 글꼴 지도·요약 둘째 걸음·새 버킷 (4단계 C 과제 9)`.

## 과제 10: 판정 워커·사용자 글꼴 창고·이 PC 의 글꼴·글꼴 흐름(앱)

**먼저 읽는다:** 과제 1·3 의 모듈, `src/app/line-flow.ts`(`judge`·`finish`·`prepare(onProgress, signal)` 꼴), `src/app/line-parts.ts`, `src/app/asset-store.ts`·`asset-release.ts`(`watchAssetRelease`·`onDocumentChange`), `src/core/asset-usage.ts`(`assetsInHistory`), `src/app/font-store.ts`(`ensure`·`state`), `src/app/wire-app.ts`, 기존 워커 띄우기(`src/app/image-client.ts` — **확인하고 쓴다**), MDN `Window.queryLocalFonts`·`FontData`.

**Files:**
- Create: `src/judge/judge-worker.ts`, `src/judge/judge-protocol.ts`, `src/app/judge-client.ts`, `src/app/glyph-font-store.ts`, `src/app/glyph-font-release.ts`, `src/app/line-font-flow.ts`, `src/app/line-font-memory.ts`, `src/app/local-fonts.ts`
- Modify: `src/app/line-flow.ts`, `src/app/line-parts.ts`, `src/app/wire-app.ts`, `src/core/asset-usage.ts`(`glyphFontsInHistory`)
- Test: 각 `.test.ts`

**Interfaces:**
- Produces:
```ts
// judge-client.ts
export interface JudgeClient {
  inspect(bytes: Uint8Array, signal?: AbortSignal): Promise<{ faces: readonly FaceInfo[] } | { refused: FontFileRefusal }>;
  judge(sample: FontSample, font: { bytes: Uint8Array; face: number }, onStep: (s: JudgeStep) => void, signal?: AbortSignal): Promise<JudgeResult>;
  dispose(): void;
}
export function createJudgeClient(spawn?: () => Worker): JudgeClient;   // 처음 부를 때 띄운다, 취소 = terminate
// local-fonts.ts
export type LocalFontsResult = { kind: "found"; fonts: readonly LocalFace[] } | { kind: "none" } | { kind: "denied" } | { kind: "unsupported" };
export interface LocalFace { readonly postscriptName: string; readonly fullName: string; readonly family: string; readonly style: string; read(): Promise<Uint8Array> }
export function localFontsAvailable(): boolean;
export function findLocalFonts(baseName: string): Promise<LocalFontsResult>;   // 반드시 사용자 활성화 안에서 부른다
// line-font-flow.ts
export type FontChoiceState =
  | { step: "idle" } | { step: "loading-owned"; key: FontKey } | { step: "judging"; at: 1 | 2 | 3; done: number; total: number; name: string }
  | { step: "ask"; fallback: { key: GlyphFontKey; name: string }; localAvailable: boolean; note?: string }
  | { step: "pick-local"; faces: readonly LocalFace[] } | { step: "chosen"; choice: LineFontChoice } | { step: "failed"; text: string; retry: () => void };
export interface LineFontFlow {
  start(page: PageId, needs: readonly GlyphNeed[], onState: (s: FontChoiceState) => void, signal: AbortSignal): Promise<LineFontChoice | null>; // ① 기억 ② 보유 후보
  fromLocal(needs: readonly GlyphNeed[], onState: …, signal: AbortSignal): Promise<LineFontChoice | null>;
  fromFile(file: File, needs: readonly GlyphNeed[], onState: …, signal: AbortSignal): Promise<LineFontChoice | null>;
  fallback(needs: readonly GlyphNeed[]): LineFontChoice;
  replacePolicy(allowFallback: boolean): ReplaceFontPolicy;   // 과제 9
}
```

- [ ] **Step 0: 실제 Chrome 확인(스펙 7.1-3 "실제 Chrome 확인부터").** Playwright(임시 프로필, 자기 새 탭)로 5183 의 빈 쪽에서: ⓐ `'queryLocalFonts' in window` ⓑ 권한 `local-fonts` 를 준 문맥(`browserContext.grantPermissions(["local-fonts"])` — Playwright 가 이 이름을 받는지 **확인하고 쓴다**)에서 사용자 활성화 안(클릭 처리기)에서 `queryLocalFonts()` 결과 수·한 항목의 메타데이터 키 ⓒ 이 PC 의 모음 글꼴(예: 결과 가운데 `postscriptName` 이 모음 파일의 얼굴인 것)에서 `blob()` 크기와 앞 4바이트(`ttcf` 면 모음 전체를 준다) ⓓ 활성화 없이 부르면 무엇이 나는지 ⓔ 권한을 주지 않으면(헤드리스의 기본) 무엇이 나는지. 결과를 보고서에 적고, D22 와 어긋나면 조정자에게 알린다. 탭은 `about:blank` 로.
- [ ] **Step 1: 실패 시험 — 판정 클라이언트.** 가짜 `Worker`(메시지를 기록하고 돌려주는 객체): 처음 부를 때만 띄움, `step` 메시지를 `onStep` 으로, 취소하면 `terminate` 가 불리고 약속은 `AbortError` 로, 다음 일은 새 워커. 워커 본체(`judge-worker.ts`)는 Node 에서 메시지 처리 함수만 따로 시험(fontkit 얼굴을 `JudgeFace` 로 감싸는 어댑터 — 보유 글꼴로 `glyphForCodePoint`·`advance`·`path`).
- [ ] **Step 2: 실패 시험 — 사용자 글꼴 창고·놓기.** `put` 두 번 같은 열쇠 → 한 벌. 이력에서 그 열쇠를 가리키는 편집이 모두 사라지고(되돌리기 끝까지 포함 — `past`·`future` 에도 없을 때) 나서야 `release` 가 놓고 `engine.fontForget([key])` 를 부른다. 문서가 바뀌면 모두 비우고 기억(D4)도 비운다.
- [ ] **Step 3: 실패 시험 — 흐름(D19·D16).** 가짜 엔진·판정 클라이언트·보유 글꼴 창고·로컬 글꼴:
  1. 기억이 있으면 판정 없이 그 선택.
  2. 보유 후보가 이름으로 맞고 판정 accept → `{ key: owned:…, tag: imported }`, 기억에 남김. reject/unknown → `ask`(대체 = `fallbackFor`).
  3. 판정 전에 보유 글꼴이 아직 없으면 `loading-owned`(3단계 `ensure` — 취소하면 `ask`).
  4. 파일 올리기: 살피기 거절 → `failed`(문구는 거절별 — `too-large` "글꼴 파일이 너무 큽니다(64MB 까지)", `format` "받는 형식은 .ttf·.otf·.ttc 입니다", `broken` "글꼴 파일을 읽지 못했습니다", 얼굴 거절 `no-os2` "이 글꼴 파일에는 문서에 넣어도 되는지 표시가 없어 넣지 않습니다", `restricted`·`preview-print`·`no-subset`·`bitmap-only` "이 글꼴은 문서에 넣는 것을 허락하지 않습니다", `variable` "가변 글꼴은 넣을 수 없습니다") + 다음 길. 얼굴이 여럿이면 조각 이름과 같은 얼굴, 없으면 목록에서 고르기. 판정 accept → imported, 그 밖 → fallback(사용자 파일로 넣되 대체로 표시 — 스펙 3.2). 내장되지 않은 조각 + 같은 이름 → same-name, 이름이 다르면 fallback.
  5. 여러 조각이면 조각마다 판정하고 갈래는 가장 약한 것.
  6. 열쇠는 바이트의 sha-256(`crypto.subtle`)으로 만들고, 창고에 넣는다. 엔진 등록은 엔진 클라이언트의 `withFontRetry`(과제 5)가 모르는 열쇠일 때 한다 — 흐름은 등록을 부르지 않는다.
  7. `replacePolicy` 는 사용자에게 묻지 않는다(D23).
  8. 앱 쪽 방어(D19): 판정 기억에 accept 가 없는 조각이 하나라도 있으면 imported 를 담지 않는다(그 경우 fallback 또는 same-name). 판정 기억은 바이트를 놓아도 남고, 고른 글꼴 기억만 지워진다(D21).
- [ ] **Step 4: 실패 시험 — 이 PC 의 글꼴.** (`window.queryLocalFonts`·`FontData` 는 TS 기본 DOM 타입에 없으므로 `local-fonts.ts` 에 좁은 선언을 둔다.) `window.queryLocalFonts` 가짜: 없음 → unsupported, `NotAllowedError` → denied, 결과 가운데 이름이 접기로 맞는 것만 found, 하나도 없으면 none. `read()` 가 모음이면(앞 4바이트 `ttcf`) 살피기가 얼굴을 고른다.
- [ ] **Step 5: 실패 확인 → 구현.** 판정 입력은 엔진 `lineFontSample`(과제 2)로 얻는다 — 조각마다 한 번, 기억에 둔다.
- [ ] **Step 6: `line-flow` 잇기.** `judge`·`finish` 가 편집의 `font` 를 실어 보내고(다시 등록은 엔진 클라이언트가 한다), 판정이 받아지고 `added` 가 0 이면 `font` 를 떼고 저장한다(정규형 D2). `wire-app.ts` 에서 엔진 클라이언트의 `FontBytesSource` 를 보유 글꼴 창고 + 사용자 글꼴 창고로 잇는다.
- [ ] **Step 7: `npm test`·typecheck → 커밋** — `앱: 판정 워커·사용자 글꼴 창고·이 PC 의 글꼴·글꼴 고르는 흐름 (4단계 C 과제 10)`.

## 과제 11: 글꼴 고르기 화면 — 입력 칸 아래 자리

**먼저 읽는다:** `src/ui/LineEditor.tsx`(`useLineOutside(rootRef, canFinish, finish)`·`.line-editor__notes`), `src/ui/LineVerdictNote.tsx`, `src/ui/line-verdict-view.ts`(`verdictView`), `src/ui/useLineJudge.ts`, `src/ui/line-session.ts`(`LineDraft`), `src/ui/SignatureUpload.tsx`(숨은 파일 칸·취소 뒤 포커스), `src/ui/FontProgress.tsx`, `src/ui/toolbar-button.ts`, B 의 D22(입력 중 패널 누르기), 스펙 5.2·5.6.

**Files:**
- Create: `src/ui/LineFontChooser.tsx`, `src/ui/LineFontChooser.css`, `src/ui/line-font-view.ts`, `src/ui/useLineFontChoice.ts`
- Modify: `LineEditor.tsx`, `LineVerdictNote.tsx`, `line-verdict-view.ts`, `line-session.ts`(`LineDraft.font?: LineFontChoice`), `useLineJudge.ts`(초안의 `font` 를 미리 판정에 싣기)
- Test: `src/ui/line-font-view.test.ts`, 관련 순수 함수 시험

**Interfaces:**
- Consumes: 과제 10 의 `LineFontFlow`·`FontChoiceState`.
- Produces: `LineFontChooser({ state, onLocal, onFile, onFallback, onCancel, onChange })`, `fontChoiceView(state): ChooserView`(순수).

- [ ] **Step 1: 실패 시험 — 표시 값.** `fontChoiceView`: judging → 진행률 `value = ((at − 1) + done/total) / 3`(단조 — 단계마다 되감지 않는다), label "글꼴을 견주는 중", detail "단계 a/3 — 읽기·견주기·전체 견주기 가운데 그 이름"; ask → 단추 셋(로컬은 `localAvailable` 일 때만), 문구 "이 문서에 없는 글자를 넣을 글꼴을 고르세요"; chosen → "‘이름’ 글꼴로 넣습니다(가져온 글자)" + [글꼴 바꾸기]; failed → 문구 + [다시 시도]; pick-local → 목록(이름·하위 가족); none → "이 PC 에서 같은 이름의 글꼴을 찾지 못했습니다". 파일 올리기 단추 옆 작은 글: "글꼴의 사용 조건은 사용자가 확인해야 합니다"(스펙 7.3).
- [ ] **Step 2: 실패 확인 → 구현.** 자리는 `.line-editor__notes` 안(입력 칸 뿌리 안 — `useLineOutside` 가 안쪽으로 본다). 단추는 `type="button"`, 누르기에서 입력 중 포커스를 지키는 규칙은 B 의 `pressKeepsInput` 과 같은 꼴(파일 칸·목록은 포커스를 받는다 — 닫히면 입력 칸으로 돌려보낸다). 키보드: 입력 칸에서 **Tab 이면 고르기 자리로 간다** — `useLineOutside` 의 `focusout` 은 포커스가 뿌리 안(`.line-editor__notes` 포함)으로 가면 끝내지 않는다(`src/ui/useLineEditorEvents.ts`, 지금도 Tab 으로 [다시 시도]·[원래대로]에 간다). 새 키는 두지 않는다. 고르고 나면 다시 판정이 돌고 `editing` 이 되면 Enter 로 끝낸다. 자리 안 `Esc` = 입력 칸으로 — 이때 `preventDefault`·`stopPropagation` 해서 `LineLayer` 의 Esc 처리(줄 층 닫기 — `src/ui/LineLayer.tsx`)로 새지 않게 한다. 진행 중 [취소]. 로딩 표시는 Global Constraints 7. `aria-busy`·`role="status"` 알림(고른 결과·거절·찾지 못함).
- [ ] **Step 3: 브라우저 확인.** 5183, 자기 새 탭: 시험 문서(보유 글꼴 부분 집합으로 만든 것 — 과제 14 의 `glyph-fixtures.mjs` 가 아직 없으면 같은 방법으로 임시 문서를 scratchpad 에)를 열어 줄 고치기 → 없는 글자 입력 → 자동 판정 진행률 → "가져온 글자" → Enter → 표시선(과제 12 전이면 갈래 문구만). [글꼴 파일 올리기]로 보유 글꼴 파일을 올려 판정, [다른 글꼴로 넣기]. 키보드만으로 같은 흐름. 콘솔 오류 0, 같은 출처 밖 요청 0. 탭 `about:blank`, 서버 끄기.
- [ ] **Step 4: `npm test`·typecheck → 커밋** — `화면: 입력 칸 아래 글꼴 고르기(자동 판정·이 PC·파일·대체) (4단계 C 과제 11)`.

## 과제 12: 표시선·요약·내려받기·[모두 바꾸기] 칸

**먼저 읽는다:** `src/ui/line-marks.ts`(`MarkStyle`·`lineMarks`·`markStrokes`·`STROKE_PX`·`STROKE_GAP_PX`), `src/ui/LineMarkTip.tsx`, `src/ui/LineLayer.css`, `src/ui/ReplaceSummary.tsx`, `src/app/download-text.ts`, 스펙 5.3.

**Files:**
- Create: `src/ui/LineMarkSvg.tsx`
- Modify: `line-marks.ts`, `LineMarkTip.tsx`, `LineLayer.css`, `ReplaceSummary.tsx`, `replace-state.ts`·`useReplace.ts`(칸 상태 — **확인하고 쓴다**)
- Test: `line-marks.test.ts`·`replace-state.test.ts` 더하기

- [ ] **Step 1: 실패 시험.** `lineMarks`: 갈래 `[shifted, imported]` → styles `["dashed", "double"]`(D13 차례), same-name → `"dash-dot"`, fallback → `"wavy"`. `markStrokes` 가 새 셋의 두께(이중선 = 1px 두 줄 + 1px 틈 = 3px, 물결 = 높이 4px, 점-파선 = 2px)를 바깥으로 쌓는다. 팁 문구에 새 갈래 문구(D12). 요약·내려받기 문구 차례(D12·D26). `ReplaceSummary` 상태: "글꼴이 없는 곳은 다른 글꼴로 넣기" 칸이 바뀌면 요약을 다시 계산(진행률·취소 그대로), 기본 꺼짐.
- [ ] **Step 2: 실패 확인 → 구현.** 새 셋은 SVG(`aria-hidden="true"`), 색은 기존 `--accent`. `prefers-reduced-motion` 과 무관(움직이지 않는다).
- [ ] **Step 3: 브라우저 확인**(5183 — 새 갈래 셋의 표시선이 서로 다르게 보이는지 스크린숏, 줄 상자·회전 쪽 포함) → `npm test`·typecheck → 커밋 — `화면: 새 글자 표시선(이중선·점-파선·물결)·요약·내려받기·바꾸기 칸 (4단계 C 과제 12)`.

## 과제 13: 키보드·접근성·네 상태 마무리와 첫 화면 JS

**먼저 읽는다:** 스펙 8.1-11(C: 글꼴 고르기), 5.6 의 네 상태, `src/ui/LiveStatus.tsx`, B 의 과제 10·11 의 키보드 흐름, `scripts/perf-stage4.mjs` 의 `firstScreenJs` 재기(**확인하고 쓴다**).

**Files:** 과제 11·12 의 화면 파일(고칠 곳만), `src/app/wire-app.ts`(판정 워커가 첫 화면에 실리지 않는지)

- [ ] **Step 1: 빌드 확인.** `npm run build` 의 청크 목록에서 판정 워커·`font-inspect`·`same-font` 가 첫 화면 청크에 없다(별도 워커 청크). 첫 화면 JS 크기가 B 의 값(1,196,051B — `docs/verification/stage4b.md`, **확인하고 쓴다**)보다 늘었으면 늘어난 만큼과 까닭을 적는다 — 글꼴 판정·색인 코드 때문이면 늦게 불러오도록 고친다(스펙 8.2).
- [ ] **Step 2: 키보드만으로**(5184 빌드본, 자기 새 탭): 줄 층 → 줄 → Enter → 없는 글자 → Tab → 단추 고르기(파일 올리기는 파일 고르기 창이 OS 창이라 Playwright 의 `setInputFiles` 로 대신 — 그 사실을 적는다) → 다시 판정 → Enter → 표시선 팁(포커스) → [원래대로]. [모두 바꾸기] 칸 토글. 상태 알림 문구를 기록한다. 콘솔 오류 0, 같은 출처 밖 요청 0.
- [ ] **Step 3: 네 상태.** 판정 워커 실패(워커 띄우기 실패를 흉내 — 개발 빌드에서만 이음매), 찾지 못함, 권한 거절, 큰 글꼴 진행·취소(보유 serif-400 7.6MB 로 전체 견주기까지 가는 입력 — 윤곽이 어긋난 글자가 있게 만든 조각) — 각각 문구·[다시 시도]·포커스 자리.
- [ ] **Step 4: 고친 것이 있으면 `npm test`·typecheck → 커밋** — `화면: 글꼴 고르기 키보드·네 상태 마무리 (4단계 C 과제 13)`.

## 과제 14: C 검증 — 기준 8·안전 검사 변이·성능·2·3단계와 함께

**먼저 읽는다:** 스펙 8.1·8.2, `docs/verification/stage4b.md`(B 의 검증 꼴), `scripts/verify-line-edits.mjs`·`scripts/verify/line-criteria-b.mjs`·`line-picks-b.mjs`, `scripts/perf-stage4.mjs`, `scripts/verify/common.mjs`(`CHILD_LIMITS`).

**Files:**
- Create: `scripts/verify/glyph-fixtures.mjs`(+ 시험), `scripts/verify/line-criteria-c.mjs`(+ 시험)
- Modify: `scripts/verify-line-edits.mjs`(묶음 G), `scripts/perf-stage4.mjs`(C 몫), `package.json`(`scripts` 줄만 — 필요할 때)

- [ ] **Step 1: 기준 8 의 시험 문서(`glyph-fixtures.mjs`).** 보유 글꼴 넷(sans·serif × 400·700)마다 결정적으로: 원본 = 그 글꼴 부분 집합으로 문장 A(한글·라틴 섞음, 3줄)를 찍은 PDF(3단계 `embedSubset` 길 — 실제 "그 글꼴로 만든 문서"를 흉내), 정답 = 같은 자리·같은 크기로 문장 B(A 에서 찍힌 적 없는 글자 2~4개로 바꾼 것)를 그 글꼴 전체에서 찍은 PDF. 결과는 `verification-out/`.
- [ ] **Step 2: 묶음 G 기준(`line-criteria-c.mjs`).**
  - G-a(기준 8): 원본에서 A → B 편집을 그 글꼴(owned)로 넣고 판정 accept → imported. 새 글자의 원점이 정답 문서의 같은 글자 원점과 0.1pt 안(따로 짠 읽기 — B 의 line-pen, PDF.js 펜 원점), 다른 글자 원점 0pt(원점 유지 길이면) 또는 밀기 0.1pt 안(다시 놓기면).
  - G-b(음성 대조 — 스펙 8.1-8 "선행 측정 0/53·0/74 를 본 구현에서 다시"): 보유 넷의 조각마다 나머지 셋 + pen-400 후보, 모든 조합 → 모두 reject. 과제 2 의 재측정에서 **다시 연 n/53(이웃 굵기)·m/74(다른 글꼴)** 행을 본 구현 판정으로 다시 센 값을 함께 적는다(53·74 를 모두 다시 열 수는 없다 — 사전 검토 때 23·53. 과제 2 이후 판정 코드가 바뀌었으면 다시 돌린다).
  - G-b2(스펙 8.1-8 "판이 다른 글꼴은 받아들인 비율을 재서 기록"): M3 의 diffver 11행은 후보 파일을 다시 열 수 없어 **재지 못함**으로 적고, 과제 15 의 사람 확인(상용 글꼴 재실행)에 넣는다.
  - G-c(기준 1·3·4·5·6): 표본(검증 70문서)에서 B 가 센 `glyph-missing` 곳 가운데 결정적으로 고른 N곳(문서마다 최대 5 — `line-picks-b.mjs` 의 고르기 규칙을 이어서)을 **대체 글꼴**(D16 `fallbackFor`)로 넣는다: 받아들임 비율(까닭별 거절), 편집 줄 밖 글자 원점 0pt, 지운·바꾼 코드 횟수(기준 3 ⓐ)와 닿지 않는 스트림 0(ⓑ), PDF.js 글자층·앱 찾기가 새 글을 냄(기준 4 — `line-readable-b.mjs` 꼴), 화면 = 저장(기준 5), 다른 쪽 불변(기준 6). 내장되지 않은 폰트 줄은 같은 이름 글꼴 길을 흉내 낼 사용자 글꼴이 없으므로 대체 길로만 재고 그 사실을 적는다.
  - G-d(기준 4 의 pdftotext): 원본에서 그 줄을 이어진 글로 내던 곳에 한해 새 글.
  - 재서 기록(통과 기준 아님): 새 조각이 더한 파일 크기(쪽마다 복사 — D7), 표본의 `glyph-missing` 7,684곳 가운데 대체로 넣으면 받아지는 비율(B 4.4 의 몫이 얼마나 줄었는지).
- [ ] **Step 3: 안전 검사 변이(스펙 8.1-9).** G1~G11 의 검사를 하나씩 지운 사본에서 그 시험이 실패하는지(검토자가 다시 확인할 표 — 변이마다 실패한 시험 이름). 결과는 과제 15 의 검증 문서로.
- [ ] **Step 4: 성능(8.2).** `perf:stage4` 에 C 몫: ⓐ 새 조각 만들기(보유 sans-400·serif-400, 글리프 1·10·100개) 시간과 등록(`canonicalize` 포함 — 65k 글리프 글꼴이면 그 비용) 시간, `line-font-sample`(앞 6쪽, 코드 상한까지) 시간 ⓑ 새 글자가 든 편집의 미리 판정 중앙값(목표 150ms — 첫 조각 만들기 포함/제외 둘 다) ⓒ 끝낸 뒤 결과 300ms ⓓ 판정 워커: 보유 글꼴 조각(앞 6쪽) 판정 시간·메모리 — R1 만 / 전체 견주기까지(serif-400 7.6MB 와 sans-400 — 브라우저 빌드본에서, Playwright 로 `performance.now()` 와 `performance.measureUserAgentSpecificMemory` 가 없으면 시간만) ⓔ [모두 바꾸기] 100곳 요약(B 의 표본 + 둘째 걸음이 도는 문서) 3초 ⓕ 첫 화면 JS. 결과는 검증 문서로. 넘으면 고치거나 사실대로 적는다.
- [ ] **Step 5: 2·3단계와 함께(기준 10).** 새 글자 편집 + 쪽 편집 + 개체가 함께 든 문서로 `npm run verify`·`npm run verify:objects` 통과(B 의 묶음 꼴에 새 글자 편집을 더한다 — **확인하고 쓴다**). 암호 문서 한 건 이상에서 G-c 의 기준 1·3.
- [ ] **Step 6: 무거운 검증을 하나씩 돌린다.** `npm run verify:lines`(묶음 G 포함) → `npm run perf:stage4` → `npm run verify:objects` → `npm run verify`. 시간·RSS 를 적는다.
- [ ] **Step 7: `npm test`·typecheck → 커밋** — `검증: 4단계 C — 기준 8·새 글자 기준·안전 검사 변이·성능 (4단계 C 과제 14)`.

## 과제 15: 문서 — C 검증 문서·README·넘길 것·스펙 개정 기록

**Files:**
- Create: `docs/verification/stage4c.md`
- Modify: `README.md`(새 글자 넣기 — 무엇이 되고 무엇을 표시하는지, 사용자 글꼴은 이 기기에서만, 삽입 허용, 브라우저별 이 PC 의 글꼴), `docs/stage4-notes.md`(「4단계 C 를 마치며 — 5단계에 넘길 것」), 스펙 11장(개정 기록 — D1·D3·D4·D14 의 해석과 과제 2 의 결과)

- [ ] **Step 1: `stage4c.md`.** B 의 7절 꼴: 1 실행 결과(명령·시간·RSS·통과 수), 2 기준 8(G-a·G-b 표), 3 새 글자 기준(G-c·G-d), 4 과제 2 의 판정 경로 재측정 표, 5 성능(8.2), 6 사람 확인(절차와 빈 결과 칸 — 다른 뷰어에서 새 글자 모양·ToUnicode 복사, 실제 Chrome 의 이 PC 글꼴 권한 창, Windows·Safari·Firefox 의 파일 올리기, 한컴·Word 문서 × 상용 글꼴 재실행 — 선행 조건 3(`spike/exp4/M3-README.md`) — 과 그때 함께 할 판이 다른 글꼴(diffver)의 받아들인 비율 재기), 7 진행 중 받아들인 것·한계(Type1 조각 판정 불가, 쪽마다 복사, 사용자 글꼴로 [모두 바꾸기]는 기억으로만, 사용자 글꼴 새 글자 사이 커닝 없음, `NotoSansCJKkr`·`SourceHanSans` 이름 조각은 보유 후보에서 빠짐, 판정 기억은 쪽과 무관해 같은 조각을 다른 쪽에서 고칠 때 앞 판정을 씀).
- [ ] **Step 2: README·넘길 것·스펙 개정 기록.** 수치는 검증 문서에서 옮긴다(다시 적는 곳은 수치를 하나만 쓰고 출처를 적는다).
- [ ] **Step 3: 커밋** — `문서: 4단계 C 검증·README·넘길 것·스펙 개정 기록 (4단계 C 과제 15)`.

## 스펙 요구 ↔ 과제

| 스펙 | 과제 |
|---|---|
| 2.1 폰트 처리(보유 → 사용자 → 대체, 늘 표시) | 7·10·11·12 |
| 3.2 가져온 글자·같은 이름 글꼴·대체 글꼴, "그대로 말고는 모두 표시" | 4·7·12 |
| 4 글꼴 선택·사용자 글꼴 바이트(창고·놓기·저장소에 남기지 않음) | 4·10 |
| 5.2 그 자리에서 고르기 | 10·11 |
| 5.3 표시선·요약·내려받기 | 12 |
| 5.5 [모두 바꾸기]의 C 셈 | 9·12 |
| 5.6 C 의 기다림 표시 | 10·11·13 |
| 6.1-3 새 조각(결정적·꼬리표 씨앗·ToUnicode) | 6·8 |
| 6.1-4 내장 글꼴 읽기(판정 불가 포함) | 2(D3) |
| 6.2 이어받기·검사 1~6 | 7 |
| 6.3 거절된 편집의 조각이 저장되지 않음·공유 자원 복제 | 8 |
| 7.1 0~4·가변·woff·넣은 뒤 확인 ⓐⓑ·한 번 등록·글꼴 선택 늘 채움 | 3·5·7·10 |
| 7.2 같은 글꼴 판정·판정 워커·취소·기억 | 1·2·10 |
| 7.3 삽입 허용 | 3·5·10·11 |
| 7.4 열린 열쇠 | 4(D1) |
| 8.1-1·3·4·5·6·9·10·11 C | 14·13 |
| 8.1-8 새 글자 | 14 |
| 8.2 성능 | 14 |
| 9장 C 위험(상용 글꼴 재실행·판 차이·큰 글꼴 색인) | 2·14·15 |

## 스펙에 대한 지적

스펙은 고치지 않는다 — 조정자가 판단한다(과제 15 가 개정 기록에 적는다). 이 계획은 아래처럼 읽고 진행한다.

1. **7.4 "닫힌 글꼴 열쇠를 열린 꼴로 바꾼다"**: 같은 절의 "3단계 텍스트 상자·서명의 동작은 바뀌지 않는다"와 함께 읽어, 새 열린 열쇠(`GlyphFontKey`)를 줄 편집에만 쓰고 3단계의 `FontKey` 는 그대로 둔다(D1). 쓰는 곳 18개 파일을 바꾸는 일은 동작 변화 없이 위험만 더한다.
2. **6.1-4·10-16 "PDF.js 경로로 조각 윤곽을 읽는다"**: 설치본 PDF.js 는 브라우저에서 글리프 경로를 Float16 으로 넘긴다(계획 작성자가 소스로 확인). 선행 측정은 Node 에서 Float16 을 꺼 쟀으므로, 브라우저의 "같은 경로"는 문턱을 잰 경로가 아니다. 처음에는 엔진 길(fontkit)로 바꾸려 했으나 과제 2 의 문이 범위 부족으로 막혀(「개정 1」), **스펙대로 PDF.js 길을 쓰고 판정 워커 안에서만 Float16 을 꺼 선행 측정과 같은 Float32 경로를 얻는다**. 스펙과 다른 점은 "Float16 끄기"라는 구현 세부뿐이다.
3. **7.2 "(조각 지문, 글꼴 파일 해시)"**: 지문을 세션 안의 정확한 신원(원본 + 폰트 사전 참조)으로 대신한다(D4). 판정 기억은 세션 메모리뿐이라 차이가 드러나는 곳은 같은 조각을 다른 문서에서 다시 판정하는 비용뿐이다.
4. **5.5 "[모두 바꾸기] 요약 — C: 가져온 글자·대체 글꼴 n곳"**: 스펙은 곳마다 글꼴을 어떻게 정할지 말하지 않는다. 사용자에게 곳마다 묻지 않고, 세션 기억·보유 글꼴 판정 통과·(사용자가 켰을 때만) 대체로 정한다(D23). 사용자 글꼴은 한 곳씩 고르는 흐름에서 정한 기억으로만 쓰인다.
5. **새 조각의 단위**: 스펙은 쪽마다인지 문서마다인지 말하지 않는다. 쪽마다 만든다(D6·D7) — 판정·미리보기·저장이 쪽 단위로 같은 것을 써야 화면 = 저장이 선다. 같은 글꼴로 여러 쪽을 고치면 파일이 조금 커진다(과제 14 가 잰다).
6. **같은 이름 글꼴의 판정(7.1-3)**: 내장되지 않은 조각은 견줄 것이 없어 판정 불가다. 이름이 같으면 "같은 이름 글꼴", 다르면 "대체 글꼴"(사용자 파일로 넣는다) — 스펙 7.2 끝 그대로다.
7. **6.1-2 "폰트 커닝"**: 새 글자 사이 커닝은 보유 글꼴에만 적용한다. 사용자 글꼴의 GPOS 조회는 끝낼 수 없는 엔진 워커에서 하지 않는다(D24).
8. **스펙 8.1-8 "판이 다른 글꼴은 받아들인 비율을 재서 기록"**: M3 의 diffver 11행은 후보 파일을 이 PC 에서 하나도 다시 열 수 없어 C 안에서 잴 수 없다. 과제 14 가 "재지 못함"으로 적고, 과제 15 의 사람 확인(상용 글꼴 재실행)에 넣는다.
9. **3.2 "갈래는 엔진이 정한다"·7.1 끝 "글꼴 선택은 늘 채운다"**: 글꼴 출처 갈래(가져온 글자·같은 이름·대체)는 판정 워커(7.2)의 결과라 엔진이 다시 셀 수 없다. 엔진은 편집 값의 `font.tag` 를 갈래로 옮기고, 엔진이 셀 수 있는 것(새 글자 수 `added`, 자리 달라짐·지움·굵게)은 다시 세어 검사 6 으로 견준다. 앱이 판정 기억이 받치는 갈래만 담는다(D19). "늘 채운다"는 "새 글자를 넣는 편집에는 늘"로 읽는다(D2 — 새 글자가 없는 편집에 글꼴 선택을 남기면 같은 편집이 두 꼴이 된다).

## 자체 점검

1. **스펙 덮기**: 「스펙 요구 ↔ 과제」 표에서 C 의 모든 줄(2.1·3.2·4·5.2·5.3·5.5·5.6·6.1-3·6.1-4·6.2·6.3·7.1~7.4·8.1-8·8.1 C·8.2·9 C)을 과제에 걸었다. 넘긴 것(`docs/stage4-notes.md` B → C): 편집 값 필드 더할 곳(과제 4), 패치 합성 차례(새 글자는 글 단계 안에서 넣으므로 합성은 두 단계 그대로 — 과제 7 Step 4 가 서식과 함께를 지킨다), 바꿀 수 없음(글꼴 필요) 몫(과제 14 G-c 가 다시 잰다), 표시선 이중선·물결(과제 12), D16 요약 시간 다시 재기(과제 14 ⓔ), 윤곽 모르는 줄(C 가 글꼴 파일을 읽게 되면 넓힐 자리 — 새 조각의 줄 잉크는 과제 6 의 덮개로 B 12b 가 읽는다. 원래 Type1·Symbolic 조각의 잉크 모름은 범위 밖으로 남긴다).
2. **자리표시 훑기**: "TBD"·"나중에"·"적절히" 없이 썼다. 계획 작성자가 코드로 확인하지 못한 이름·자리는 **「확인하고 쓴다」**로 표시했다. 수치는 모두 값을 적었다(판정 문턱은 스펙 값, 상한은 이 계획의 값).
3. **타입 일관성**: `GlyphFontKey`(4) → `LineFontChoice.key`(4) → 등록소(5) → `glyphSubset`(6) → `ThirdStep`(7) → `attachSubsets`(8) → `line-replace.fonts`(9) → 흐름(10). `FontTag`(4) → `LineTag` 셋(4) → `VERDICT_TEXT`(4) → 표시선(12). `FontSlot`·`GlyphNeed`(4) → `needs`(7) → 흐름·정책(9·10). `FontSample`·`SampleGlyph`(1) → `runLineFontSample`(2) → 판정 워커(10). `FaceInfo`·`embedRule`(3) → 등록소 검사(5)·흐름 문구(10).
4. **A·B 의 약속**: 새 글자는 A 의 폰트 바꿨다 되돌림 바이트만 쓴다(Global Constraints 17 ①), 판정 → 한 칸(②), 검사 6 이 새 갈래까지(③ — 과제 8 G8), 거절된 편집의 조각 없음(④ — G7), 원본 조각 불변(⑤ — 과제 8 Step 1-2), 3단계 글꼴 동작 불변(⑥ — D1).
5. **로딩·접근성**: 새 기다림 지점(보유 글꼴 받기, 찾기·읽기·판정, 다시 판정, [모두 바꾸기] 둘째 걸음)을 Global Constraints 7 에 걸고 과제 10·11·13 에 네 상태·알림·`aria-busy` 를 적었다.
