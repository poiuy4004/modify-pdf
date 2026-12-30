# 5단계 B2: 넓힌 가리기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** B1 이 막던 네 경우를 푼다 — ① 영역이 그림의 **일부**에만 걸치면 그 그림의 표본을 풀어 영역 안 표본을 정보 없는 고정 값으로 바꾸고 Flate 로 다시 쓴다(풀지 못하면 그 그리기를 **통째로** 지우고 셈한다), ② **폼 묶음(Form XObject) 안**의 글자·그림·칠한 도형·인라인 그림을 **그 그리기만의 사본**에서 지운다, ③ **인라인 그림**(`BI … EI`)을 다 덮으면 지우고 일부면 다시 쓴다. 확인 창의 셈과 내려받기의 셈은 여전히 같은 함수가 낸다.

**Architecture:** B1 의 가리기 길(`redact-write.ts writePage` → 동기 `planPageRedaction` → 패치·검은 상자·정리)을 세 걸음으로 넓힌다: **훑기(동기, `redactNeeds`) → 그림 풀기(비동기, 세션 기억) → 계획(동기, `planPageRedaction(input, book)`) → 쓰기**. 훑기와 계획은 같은 판정 코드(`surveyPage`)를 쓰고, 계획은 훑기가 낸 "풀 그림" 각각의 결과(성공 = 다시 씀 / 실패 = 통째로 지움, 까닭)를 담은 `DecodeBook` 만 읽으므로 셈이 결정적이다. 그림 풀개는 설치본 `pdfjs-dist` 의 `image_decoders`(DCT·JPX·CCITT — 엔진 워커에서 처음 쓸 때 `import()`)와 pdf-lib 의 일반 필터 풀기(Flate·LZW·RunLength·ASCII85·ASCIIHex)다. 폼은 쪽 글자 읽기가 폼에 들어가는 순간의 상태를 잡아 두고 그 상태로 폼 내용을 **따로** 읽어(글자·훑기) 영역마다 판정하며, 지울 것이 있는 그리기만 폼 스트림·자원 사본을 만들고 `Do` 의 이름 피연산자를 새 이름으로 바꾼다.

**Tech Stack:** react 19.3.1 · react-dom 19.3.1 · vite 8.4.1 · typescript 7.0.2(strict, 타입 지우기 실행 — `enum`·`namespace`·매개변수 속성 금지, import 에 `.ts` 확장자, 타입은 `import type`) · pdfjs-dist 6.5.438(`image_decoders/pdf.image_decoders.mjs` 를 엔진 워커가 새로 쓴다) · @cantoo/pdf-lib 2.11.1 · @cantoo/fontkit 2.0.12 · Node 내장 테스트 러너(`node --test`). **새 의존성 없음.**

**Spec:** `docs/superpowers/specs/2026-12-27-stage5-advanced-edit-design.md` (묶음 B2 — 2.1 의 B2 줄, 2.2 의 인라인·폼 줄, 2.3 B2, 3.2 공유는 사본, 5.2 확인 창의 "일부 지움 / 통째로 지움", 5.5 의 [가리기 적용] 줄, 6.1-1·2, 6.2 의 B2 열, 6.3 다시 쓴 그림, 6.4 B2 몫, 9.1 B2 ①~⑦, 9.2 가리기, 9.3 B, 10-9, 11장 묶음 B1 항목 전체). 계획 작성 근거: 코드 사실 `.superpowers/sdd/stage5-survey/code-facts-B2.md`(git 밖 작업 폴더 — 구현자에게는 이 계획의 「먼저 읽는다」가 가리키는 코드가 기준), B1 넘김 `docs/stage5-notes.md` 「5단계 B1 을 마치며 — B2 에 넘길 것」, B1 계획 `docs/superpowers/plans/2026-12-27-stage5b1-safe-redaction.md`(꼴과 「개정 1」 교훈).

**조정자에게 한 줄:** 과제는 번호 순서로 돌린다(1a → 1b → 2 → 3 → 4 → 5 → 6a → 6b → 6c → 7 → 8a → 8b → 8c → 9 → 10 → 11 → 12, 모두 17개. 과제 1a·1b 는 앞의 판단이 뒤 과제의 지원 형식을 정하는 문턱이다). 실행 전 검토(`.superpowers/sdd/2026-12-28-stage5b2-wide-redaction/preflight-review.md`)의 반영은 아래 「개정 1」 절에 있고, 본문은 이미 고친 글이다. 과제 4~6c 는 그림 길, 7~8c 는 폼 길로 같은 `redact-page.ts`·`redact-write.ts` 를 키우므로 병렬로 돌리지 않는다. 이 계획이 적은 기존 이름·시그니처는 2026-12-28 main `981e140` 기준이고, 계획 작성자가 직접 읽지 못한 곳은 **「확인하고 쓴다」**로 표시했다. 과제마다 「먼저 읽는다」의 파일을 읽지 않고 쓰기 시작하지 않는다.

## Global Constraints

모든 과제에 적용한다. 과제 본문과 어긋나면 이 절이 이긴다.

1. **언어**: 코드 주석·커밋 메시지·문서·UI 문구는 한국어. 식별자·파일 이름·브랜치 이름은 영어.
2. **처리 위치**: 모든 처리는 브라우저 안(엔진 워커 포함)에서 한다. 문서를 서버로 보내지 않는다(CSP `connect-src 'self'` — `src/config/security-headers.ts`). 그림 풀개의 wasm·대체 JS 는 같은 출처 `public/pdfjs/wasm/`(`scripts/copy-pdfjs-assets.mjs` 가 이미 복사)에서만 받는다. 데스크톱 브라우저만 대상.
3. **새 라이브러리 금지**: `package.json` 을 고치지 않는다. 설치본: react 19.3.1, react-dom 19.3.1, vite 8.4.1, typescript 7.0.2, pdfjs-dist 6.5.438, @cantoo/pdf-lib 2.11.1, @cantoo/fontkit 2.0.12, @vitejs/plugin-react 6.3.1, @types/node 26.6.11. **pdf-lib 의 간접 의존(`fflate` 등)을 `src/` 에서 직접 import 하지 않는다** — Flate 쓰기는 `PDFContext.flateStream`, 풀기는 `decodePDFRawStream` 으로 한다. 어떤 풀개·부호기가 설치본으로 안 되어 새 의존성이 필요해 보이면 **그 자리에서 멈추고 조정자에게 묻는다**(추가하지 않는다 — 그 형식은 "통째로 지움"으로 두는 것이 기본안이다). 픽스처를 만들 때 이 PC 의 명령(`opj_compress`·`tiffcp`·`tiff2pdf`)을 **한 번** 쓰고 결과 바이트만 시험 파일에 싣는 것은 허용한다(선례 `src/engine/test-support/jpeg-fixtures.ts`) — 시험·빌드는 그 명령에 기대지 않는다.
4. **라이브러리 API 확인**: pdf-lib·pdfjs-dist·react·vite 의 API 를 **새로** 쓰는 과제는 쓰기 전에 설치본 소스·타입 정의(`node_modules/@cantoo/pdf-lib/src`·`node_modules/@cantoo/pdf-lib/es`·`node_modules/pdfjs-dist/image_decoders/pdf.image_decoders.mjs`·`node_modules/pdfjs-dist/types`)로 이름·시그니처를 확인하고 context7 로도 확인한다(조회 실패·할당량 초과면 설치본만으로 하고 보고에 적는다). 보고에 한 줄: 무엇을 어디서 확인했는지(또는 "내부 코드만 고쳐 조회 없음").
5. **파일 분리**: 함수·컴포넌트·데이터 상수가 50줄을 넘거나 서로 다른 파일 2곳 이상에서 쓰이면 그 즉시 별도 파일로. 아래 「파일 구조」의 경계를 지킨다. 손대는 범위 밖의 기존 위반은 고치지 않고 보고만 한다.
6. **TDD**: 과제의 단계 순서(실패 시험 → 실패 확인 → 구현 → 통과 → 커밋)를 지킨다. 시험은 `src/**/*.test.ts`·`scripts/**/*.test.mjs`(`import { test } from "node:test"`·`import assert from "node:assert/strict"`). 시험용 PDF 는 시험 안에서 만든다 — `src/engine/test-support/` 의 `redact-docs.ts`(`redactDoc`·`withArea`·`addForm`·`imageDoc`·`redactSession`·`reopen`), `synthetic-pdf.ts`, `raw-pdf.ts`(`rawPdf`), `line-docs.ts`, `struct-docs.ts`, `pdfjs-raster.ts`(`rasterPage`·`diffPixels`·`near`), `leak-search.ts`(`appearsAnywhere`·`inflatedStreams`), `jpeg-fixtures.ts`(**모두 확인하고 쓴다**). `samples/` 는 과제 1b·11·12 의 스크립트에서만 읽는다.
7. **로딩 상태(스펙 5.5·전역 규칙)** — B2 의 지점:

   | 지점 | 표시 | 까닭 |
   |---|---|---|
   | [가리기 적용]의 계산(확인 창) | B1 의 진행률 바를 그대로 쓰되 **단위 = 1(문서 열기) + 영역이 있는 쪽 수 + 풀 그림 수**. 총량은 훑기가 끝나야 알므로 그 전에는 값 0·최대 1·이름 "문서를 여는 중"(값이 되돌아가지 않는다 — 처음이 0), 훑기 뒤 `가리기 계산 n/N`. 실제 끝난 걸음으로만, 단조 증가, 100% 에서 바로 결과. [취소] 그대로. 10초가 넘으면 풀 그림이 있으면 "그림을 풀고 다시 쓰느라 시간이 걸립니다", 없으면 B1 문구 | 사용자가 시작한 다단계 처리, 총량을 안다(훑기 뒤) |
   | 그림 풀개 덩어리를 처음 불러옴 | 따로 표시하지 않는다 — 엔진 워커 안의 일이고 위 진행률의 "그림" 단위 안에 든다(한 데이터 경계에 표시 하나) | 같은 작업 |
   | 가린 쪽 미리보기 | B1 그대로(원본을 그리지 않음 — 쪽 자리 스켈레톤·얇은 막대·실패 문구). 그림 다시 쓰기로 느려져도 같은 표시 | 6.3 |
   | 내려받기 | B1 그대로(단추 안 스피너 — D18 of B1) | 기존 |

   지연·유지 로직은 새로 짓지 않는다 — `src/ui/useDelayGate.ts`, `src/core/delay-gate.ts`, `src/ui/ProgressBar.tsx`, `src/ui/LiveStatus.tsx`(**확인하고 쓴다**). 로딩 상태를 바꾼 과제는 보고에 "어느 지점에 무엇을 왜"를 한 줄로.
8. **경로·계정명**: 문서·코드·주석·스크립트·커밋 메시지·픽스처 출처 주석에 절대 경로·계정 이름·이메일을 쓰지 않는다.
9. **커밋 금지 폴더**: `samples/`·`spike/out/`·`verification-out/`·`dist/`·`public/pdfjs/`·`.playwright-mcp/`. `spike/out/exp26/answer-key/` 는 열지 않는다. `spike/` 를 import 하지 않는다.
10. **git**: `git add` 는 자기가 만들거나 고친 파일만 **이름으로**(`-A`·`.` 금지). push·배포 금지. 커밋 메시지 끝 줄 `Co-Authored-By: <구현자 자신의 모델 이름> <noreply@anthropic.com>`. 브랜치 `feat/stage5b2-wide-redaction`(main 에서).
11. **이름**: core 는 `redact*`(`redact-image-cells.ts`·`redact-image-fill.ts`·기존 `redact-limits.ts`·`redact-report.ts`), 엔진 그림 풀기는 `image-*`(`image-facts.ts`·`image-prefilter.ts`·`image-codecs.ts`·`image-decode.ts` — 가리기 논리를 넣지 않는 일반 부품), 엔진 가리기는 `redact-*`. 4단계 `line-*` 파일은 필요한 export·선택 인자(폼 들어감 고리)만 더하고 가리기 논리를 넣지 않는다.
12. **수치는 한 곳**: 이 계획의 수치(풀기 바이트 상한, 사본 상한, 기억 상한, 폼 호출 상한, 인라인 상한, 칸 여유)는 `src/core/redact-limits.ts` 한 곳에. 기존 상한(`MAX_IMAGE_DECODE_PIXELS`·`FORM_DEPTH_LIMIT`·`PRUNE_STREAM_BYTE_LIMIT`)은 가져다 쓰고 값을 베끼지 않는다.
13. **운영 규칙**: 개발 서버 `npm run dev -- --port 5183 --strictPort`, 빌드 확인 `npm run build && npm run preview -- --port 5184 --strictPort`. 포트 8081·8082 와 `server.cjs --brainstorm-server-id` 프로세스는 건드리지 않는다. Playwright 는 **자기 새 탭**을 `about:blank` 에서 시작하고 닫지 않는다(끝나면 `about:blank`). 띄운 서버는 끝나면 끈다. `samples/` 문서는 신뢰하지 않는 데이터 — 자식 프로세스는 `scripts/verify/common.mjs` 의 `CHILD_LIMITS` 로, Python 은 `-I`. 무거운 검증(`verify`·`verify:objects`·`verify:lines`·`perf:stage4`·`verify:images`·`verify:redact`·과제 1b 의 풀개 기록)은 **한 번에 하나**, `caffeinate -i` 아래에서(먼저 `pgrep -fl "perf-stage4|verify-|decode-record"` 가 비었는지 본다).
14. **현재 상태 확인**: 과제 시작과 커밋 직전에 `npm test` 와 `npm run typecheck`. 기대: 실패 0, 타입 오류 0. main `981e140` 의 시험 수는 5,348(`docs/verification/stage5b1.md` 1절 — 과제 1a 시작 때 실제 수를 원장에 적는다).
15. **마이그레이션**: 저장된 데이터가 없다(상태는 세션 메모리, `DocState` 꼴은 바꾸지 않는다 — 바뀌는 것은 엔진 보고 꼴·세션 기억뿐). 과제 2 보고에 한 줄: "보고 꼴(`RedactCounts` 등)만 넓혔고 저장소·DB 가 없어 마이그레이션 없음."
16. **앞 단계 약속을 깨지 않는다**: ① 적용된 영역이 없는 상태의 저장·미리보기 바이트는 지금과 같다(B1 약속 16-① — 시험이 지킨다). ② 원본 스트림·자원 사전·그림·폼 객체는 그 쪽(그 그리기)만의 사본을 고친다(전체 설계 3.5). ③ 적용된 영역이 있어도 **폼·그림·인라인이 영역과 무관한 쪽**의 결과는 B1 과 바이트가 같다(과제 6b·8b 의 동등 시험). ④ 암호 문서는 같은 암호로 다시 잠근다(다시 쓴 그림·폼 사본도 평문 ctx 객체로 만들고 다시 잠그기가 암호화한다).
17. **가리기의 약속(스펙 6.4)을 줄이지 않는다**: 다 지울 수 없는 영역은 막는다(그 영역의 어떤 것도 지우지 않고 검은 상자도 없다). B2 가 새로 여는 길은 둘뿐이다 — 다시 쓰기(영역 안 표본 = 고정 값, 원래 표본을 되살릴 자료가 파일에 없음)와 통째로 지움(그리기 자체를 지우고 셈·까닭을 보임). 셋째 길(조용히 일부만 지움)은 없다.
18. **신뢰하지 않는 표본**: 그림 바이트·인라인 헤더는 공격자가 만든 것으로 본다. 풀기 **전에** 사전의 `Width`·`Height`·**입력** `BitsPerComponent`(16비트면 2바이트)·성분 수로 풀린 크기를 셈해 상한(`MAX_IMAGE_DECODE_PIXELS`·`REDACT_DECODE_MAX_BYTES`)을 넘으면 풀지 않고 "통째로 지움(too-large)". 사전만 믿지 않는다 — DCT 는 SOF 표지, JPX 는 `JpxImage.parseImageProperties` 로 코드스트림 머리의 크기·성분 수를 먼저 읽어 사전과 다르면 풀지 않고 decode-failed, 상한을 넘으면 too-large(D39). 일반 필터는 끝까지 풀지 않고 기대 바이트 + 1 까지만 읽는다(`scan-decode.ts` 의 상한 읽기 — D39). 풀개가 낸 결과의 길이·성분 수가 사전과 다르면 "통째로 지움(decode-failed)". 풀개 오류는 잡아 까닭으로 바꾸고 워커를 죽이지 않는다. 무거운 풀기는 엔진 요청 줄에서 한 번에 하나(엔진 차례 — 새 병렬 없음).

## 계획이 정한 것

스펙이 정하지 않아 이 계획이 정한 세부다. D1 부터 센다. 구현 중 바꿔야 하면 조정자에게 알리고 이 절을 고친다. "틀리면" = 이 결정이 틀렸을 때 드는 비용.

| # | 결정 | 까닭·스펙 | 틀리면 |
|---|---|---|---|
| D1 | **풀개 = 설치본 pdfjs-dist `image_decoders`**(`JpegImage` 동기, `JpxImage`·`Jbig2Image`(CCITT 도 맡음) 비동기 wasm). 엔진 워커가 **처음 풀 때** `import("pdfjs-dist/image_decoders/pdf.image_decoders.mjs")` 하고 `JpxImage.setOptions({ useWasm: true, useWorkerFetch: true, wasmUrl })` 를 한 번 부른다(`wasmUrl = new URL(PDFJS_ASSET_URLS.wasmUrl, location.href)`). node 시험은 `useWasm: false`·`wasmUrl` = 설치본 `node_modules/pdfjs-dist/wasm/` 의 file URL(JS 대체 경로). 일반 필터는 pdf-lib `decodePDFRawStream` 을 상한 읽기로 감싸고(D39) 엔진 `undoPredictor`. **풀개에 넘기는 매개는 설치본 PDF.js 그리기 길과 똑같이**(개정 1 I1 — `pdf.worker.mjs` 에서 확인): DCT = `new JpegImage({ colorTransform })`(`ColorTransform` 이 정수일 때만, 아니면 `undefined` — `JpegStream.jpegOptions` 5330–5341행)·`getData({ width, height, forceRGBA: false, forceRGB: false })`(`isSourcePDF` 를 넘기지 않는다 — `JpegStream.decodeImage` 5354–5366행. **과제 1b 추가 1 정정**: 설치본 `pdf.worker.mjs` 의 `JpegImage`(4826행~)에는 반전 단계가 없고, `image_decoders` 판만 `isSourcePDF` 없이 4성분을 반전한다(4583–4586·4680행). 그리기 길과 맞추려면 4성분 DCT 의 `getData` 에 `isSourcePDF: true` 를 넘겨야 한다 — 1b 실측: 코퍼스 4성분 DCT 36개 모두 PDF.js 다른 화소 0, poppler 평균 ≤ 1.10, 그중 2개는 성분 차 > 16 화소 비율 0.1% 초과(0.23%·1.64%). `dct-cmyk` 는 꺼 둔 채다. **정책 개정**: 4성분 DCT 는 `getData` 에 `isSourcePDF: true` 를 넘겨 그리기 길과 같은 표본을 낸다 — 검증 기록 1.6); CCITT = `Jbig2Image.instance.decode(bytes, W, H, null, { K: K‖0, EndOfLine: !!, EncodedByteAlign: !!, Columns: Columns‖1728, Rows: Rows‖0, EndOfBlock: !!(EndOfBlock ?? true), BlackIs1: !! })`(`CCITTFaxStream` 8884–8896·8911행); JPX = `JpxImage.instance.decode(bytes, { numComponents, isIndexedColormap, smaskInData })`, `numComponents` 는 색 공간이 있으면 그 색 공간의 성분 수, 없으면 0(PDF.js 는 `DeviceRGBA` 로 본다 — 33290–33293·33319–33322행) | 스펙 2.3 "엔진 워커에서 PDF.js 그림 풀개로". 새 의존성 없음 | 워커에서 불러오지 못하면 → 과제 1b 가 멈추고 묻는다(GC3) |
| D2 | **지원 형식 문턱(과제 1b)**: 형식(DCT·JPX·CCITT·Flate 계열)마다 (a) 코퍼스 풀림 비율, (b) 그대로 다시 쓰기(풀어서 같은 표본을 Flate 로) 뒤 화소 차이 — PDF.js(node)·poppler 둘, (c) Chrome wasm ↔ node JS 대체 표본 해시 같음을 잰다. 무손실 형식(Flate·CCITT·무손실 JPX)은 (b) 두 그리개 모두 다른 화소 0, 손실 형식(DCT·손실 JPX)은 PDF.js 다른 화소 0 이고 poppler 성분 차 평균 ≤ 2 이며 그림마다 성분 차 > 16 인 화소 비율 ≤ 0.1% 이고 (c) 같음(과제 1b 추가 1 — 서로 다른 JPEG 풀개의 국소 차이 때문에 최대 차 ≤ 16 대신 비율로. DCT 는 회색·RGB 갈래를 따로 판정) — 넘지 못한 형식(또는 DCT 의 Adobe CMYK 처럼 갈래)은 `image-decode.ts` 의 `REWRITE_SUPPORT` 에서 빼 **통째로 지움(unsupported)** 으로 간다. 표본 수가 0 인 갈래(형식·성분)는 PASS 가 아니라 꺼 둔다 — 성분 수 제한은 코덱 고유 풀개(DCT·JPX·CCITT·JBIG2)에만 건다(과제 1b 추가 1: Flate·필터 없음은 성분 수·깊이와 상관없이 풀기가 같아 열고, 4성분 Flate 는 화소 동등 시험이 지킨다). `dct-cmyk` 는 처음부터 꺼 두고 1b 의 PASS 로만 켠다(개정 1 I1). **JBIG2 는 처음부터 뺀다**(코퍼스 0개·시험 픽스처를 만들 부호기가 이 PC 에 없음 — 확인하지 못한 풀기 길을 가리기에 믿지 않는다). **정책 개정(조정자 결정)**: 손실 문턱 = PDF.js 다른 화소 0·poppler 평균 ≤ 2 로 바꾸고 큰 차 비율은 기록만 한다 — DCT RGB·`dct-cmyk` 를 켰다(검증 기록 1.6). PDF.js 0 은 node(`JpegImage` 길) 기준이라 Chrome 앱(1·3성분은 브라우저 풀개, D27)의 영역 밖 색 경계 차는 과제 11 이 재고, 엔진 ImageDecoder 로 맞추기·`isImageDecoderSupported: false` 는 그 뒤 판단 | 스펙 9.1 B2 ①, 10-9 "풀지 못하는 그림은 통째로 지운다" | 문턱이 느슨하면 다시 쓴 그림이 뷰어마다 달라짐 → (b)(c) 기록이 드러낸다 |
| D3 | **두 걸음 판정**: `redactNeeds(input)`(동기)가 판정 코드(`surveyPage`)로 "영역이 일부만 걸친 원래 그림" 목록(`ImageNeed[]` — 출처 열쇠·마스크 ref)을 내고, `writeRedactions` 가 **모든 대상 쪽의 훑기를 먼저** 마친 뒤 필요한 그림을 차례로 풀어 `DecodeBook`(출처 열쇠 → `ImageOutcome` = 성공(사실·손실 여부·깊이 바뀜·원래 바이트) / 실패(까닭))을 만든다. 그다음 쪽마다 `planPageRedaction(input, book)`(동기 — B1 I5 유지)이 그 결과만 보고 "일부 지움 / 통째로 지움"을 정한다. 책에 없는 출처를 만나면 `EngineError("internal")`(조용히 바꾸지 않는다). 확인 창(`redact-plan`, report)과 내려받기·미리보기(apply)는 같은 `writeRedactions` 를 지나므로 셈이 같다(스펙 6.3) | B1 의 동기 규칙(I5)과 비동기 풀개를 함께 지킨다 | 훑기·계획이 어긋나면 internal 오류로 드러남(조용한 누출 없음) |
| D4 | **세션 기억** `RedactImageStore`(세션 `Held` 에 하나, 문서를 닫으면 비움): ① 결과 기억 — 열쇠 = SHA-256(원래 스트림 날바이트 ‖ 풀기 매개 요약: Filter·DecodeParms(+JBIG2Globals 바이트)·W·H·BPC·색 공간 요약·ImageMask·SMaskInData)를 그림 열쇠로 셈하고, **결과 열쇠 = SHA-256(그림 열쇠 ‖ SMask 열쇠 ‖ Mask 열쇠)**(마스크 열쇠도 같은 규칙, 없으면 빈 글 — 개정 1 I5), 값 = `ImageOutcome`(데이터 실패도 기억 — 같은 세션 안에서 셈이 흔들리지 않게. 다만 **풀개 불러오기 실패**(모듈·wasm·대체 JS)는 그 요청에서 decode-failed 로 셈하되 기억하지 않고 다음 요청에서 다시 시도한다, 확인 창에 "그림 풀개를 불러오지 못했습니다" 한 줄 — 개정 1 M8), 항목 상한 `REDACT_DECODE_MEMO_ENTRIES`; ② 다시 쓴 결과 기억 — 열쇠 = 결과 기억 열쇠 + 칸 열쇠(`cellsKey`) + 채움 갈래, 값 = Flate 바이트·출력 사전 값, 바이트 상한 `REDACT_REWRITE_CACHE_BYTES`(LRU). 풀린 표본은 세션에 두지 않고 **한 번의 쓰기 안에서만** `SampleCache`(바이트 상한 `REDACT_DECODE_RUN_BYTES` = 128MiB, LRU, 밀려나면 다시 풀기 — 결과가 같다)에 둔다. 채움은 캐시 표본의 사본 하나에 하고 Flate 를 만든 직후 그 사본을 놓는다(동시에 사는 것: 캐시 ≤ 128MiB + 풀기 한 번 ≤ 128MiB + 채움 사본 하나 — 개정 1 M13) | 스펙 6.3 "(그림, 영역들) 열쇠로 기억해 미리보기마다 되풀이하지 않는다", 9.2 다음 미리보기 300ms | 메모리 과다 → 상한, 기억이 틀리면 → 열쇠에 매개 전부를 넣어 막음 |
| D5 | **채움 값**(스펙 6.3 "색 공간마다 정한 값, `/Decode` 반영"): 바라는 **풀린 값**을 갈래마다 정하고 `/Decode` 로 날값에 거꾸로 옮긴다 — `r = round((d − Dmin)/(Dmax − Dmin)·(2^bpc − 1))`(Dmax = Dmin 이면 0), [0, 2^bpc−1] 로 자름. 바라는 값: 회색·CalGray·ICC(N=1) 0, RGB·CalRGB·ICC(N=3) (0,0,0), CMYK·ICC(N=4) (0,0,0,1), Lab (0, 0, 0)을 각 범위로 자름, Separation·DeviceN 성분마다 1(가득 칠함), Indexed 색인 0, 스텐실(`/ImageMask`·명시적 `/Mask` 스트림) **칠하지 않음** = 풀린 값 1(ISO 32000-1 8.9.6.2 — 명시적 마스크도 같은 뜻인지 표준 원문 8.9.6.3 과 과제 4 의 그리기 시험으로 확인한다), `/SMask` 불투명 = 풀린 값 1 | 위에 검은 상자를 그리므로 값은 정보만 없으면 된다. 어두운 값이라 칸 가장자리가 검은 상자와 어울린다 | 스텐실 뜻이 반대면 영역 안이 칠해짐 → 과제 4 의 그리기 시험이 잡는다 |
| D6 | **영역 → 표본 칸**: 그 그리기의 CTM 역행렬로 영역(사용자 공간)의 네 꼭짓점을 그림 공간으로 옮겨 경계 상자 [u0,u1]×[v0,v1] 를 잡고 [0,1] 로 자른다. 칸 (열 i, 행 j)는 u ∈ [i/W, (i+1)/W], v ∈ [1−(j+1)/H, 1−j/H](표본 첫 행이 그림 공간 위 — ISO 32000-1 8.9.5). **닫힌 구간**으로 겹치는 칸은 모두 채운다(`i0 = floor(u0·W − ε)`, `i1 = ceil(u1·W + ε) − 1`, 행도 같게, ε = `REDACT_CELL_EPS`). 셈한 열·행 색인은 [0, W−1]·[0, H−1] 로 자른다(개정 1 보충 N3 — u0 = 0 이면 −1, u1 = 1 이면 W 가 나온다). 기울인·돌린 그림은 경계 상자가 실제보다 넓다 — 더 지우는 쪽(안전). 역행렬이 없으면(넓이 0) 그 그리기는 통째로 지움(unsupported) | 스펙 6.4 "영역 안 표본은 고정 값" — 일부 걸친 칸도 채운다 | 칸 하나 덜 채우면 누출 → 과제 4 시험·변이 R22 |
| D7 | **출력 그림**: 원래 사전에서 **허용 목록의 열쇠만** 옮긴 사본(과제 5 고침 1 — 빼는 목록이면 `/AF`·`/PieceInfo` 등이 남았다. `/OC`·`/StructParent` 는 보이기·OBJR 고리 때문에 남긴다; 색 공간 없는 JPX 는 PDF.js `PDFImage` 처럼 `/Decode` 를 무시하므로 사본에서 뺀다, 8비트가 아닌 JPX 에 기본 아닌 `/Decode` 는 unsupported), 색 공간은 늘 명시(색 공간 없는 JPX 는 풀린 성분 수가 1·3 일 때만 다시 쓴다 — `DeviceGray`·`DeviceRGB`. 이때 PDF.js 길(`numComponents: 0` → RGBA)로도 풀어 알파가 모두 255 이고 색 성분이 같음을 확인하고, 아니면 unsupported. 2성분·4성분 이상은 unsupported — PDF.js 는 4성분을 CMYK 가 아니라 RGBA 로 그린다, 개정 1 I1), 깊이는 1·2·4·8 이면 **그대로**(무손실 원본은 영역 밖 표본이 같다), 16 이면 8(위 바이트 — `/Decode` 는 정규화 값이라 그대로), DCT·JPX 는 8. `/Decode` 는 원래 것을 둔다(PDF.js 는 풀개 출력에 `/Decode` 를 일반 길 `PDFImage` 에서 적용하므로 DCT·JPX 도 같다 — 과제 1a Step 5 의 화소 동등이 확인한다). 다시 쓴 그림은 `ctx.flateStream` 으로 새 객체 | 스펙 6.3·10-9 | 깊이 바뀜은 요약에 셈(D20) |
| D8 | **마스크**: 그림이 `/SMask`(스트림) 또는 명시적 `/Mask`(스트림)를 가지면 그것도 같은 영역으로 풀어 채워(SMask = 불투명, Mask = 칠하지 않음) 새 객체로 쓰고 새 그림 사전이 그 사본을 가리킨다 — 마스크 자체가 지운 내용의 모양을 담을 수 있다. 마스크 하나라도 풀지 못하면 그 그리기는 통째로 지움. 색 키 `/Mask` 배열·`/Matte` 는 그대로(다만 깊이가 바뀌는 그림 — 16→8, 8비트가 아닌 JPX→8 — 의 색 키 배열은 원래 깊이 값이라 unsupported, 과제 5 검토 I5). `SMaskInData` ≠ 0 인 JPX 는 unsupported | 스펙 6.3 "`/SMask` = 1, 스텐실은 칠하지 않는 쪽" | 마스크를 빠뜨리면 모양 누출 → 변이 R21 |
| D9 | **그리기마다 사본**: 같은 그림을 그리는 다른 그리기(같은 쪽의 다른 `Do`, 다른 쪽, 폼 안)는 원래 그림을 그대로 쓴다. 일부만 걸친 그리기는 그 그리기의 `Do` 이름 피연산자를 새 이름(`PageNames` — 쪽 자원 사본)으로 바꿔 다시 쓴 객체를 그린다. 같은 (결과 열쇠 — 마스크 포함, 칸 열쇠, 채움 갈래)는 한 번의 쓰기 안에서 객체 하나를 나눠 쓴다. 마스크의 칸은 **마스크 자신의 크기**로 따로 셈한다(SMask 해상도가 그림과 다를 수 있다 — 개정 1 I5). 쪽당 다시 쓴 그리기 수 `REDACT_IMAGE_COPIES_PER_PAGE`(1,024)·채움에 드는 표본 바이트 합 `REDACT_COPY_SAMPLE_BYTES_PER_PAGE` 를 넘는 그리기(내용 차례로 뒤의 것)는 **통째로 지움(copy-limit)** | 스펙 3.2·6.1-2 "같은 그림을 다른 그리기가 쓰면 이 그리기만의 사본". clik-nia-gdx 처럼 8×8 무늬 그림을 15,808 번 그리는 쪽이 있다(코드 사실 3.5) | 사본 폭증 → 상한·셈 |
| D10 | 3단계에서 넣은 새 그림(`ownStart` 뒤)이 일부만 걸치면 B1 D10 그대로 통째로 지우고 `newImages` 로 센다(풀지 않는다) | 사용자 자기 그림, B1 과 같은 셈 | — |
| D11 | **인라인 그림**: 다 덮으면 `BI`~`EI` 바이트를 통째로 지운다. 일부면 같은 자리에 **새 인라인 그림**으로 다시 쓴다 — 헤더는 **허용 목록으로 새로 쓴다**(개정 1 M6): `/W`·`/H`·`/CS`(원문 토큰 그대로)·`/D`·`/IM`·`/I`·`/Intent` 만 원문에서 옮기고(줄임말·전체 이름 모두), `/BPC` 는 출력 깊이, `/F /AHx` 를 붙인다. 그 밖의 열쇠는 옮기지 않는다. 데이터는 채운 날표본의 16진 글자 + `>`. 16진 글자(0-9A-F)·공백·`>` 만 쓰므로 데이터 안에 `EI`+공백이 생길 수 없다(가짜 끝 표지 없음 — 우리 토크나이저·PDF.js 모두 `AHx` 는 `>` 뒤에서 끝을 찾는다). 16진 데이터가 `REDACT_INLINE_HEX_MAX_BYTES` 를 넘으면 통째로 지움(too-large). XObject 로 바꾸는 길은 쓰지 않는다(자원 사전·사본·폼 안 자원까지 건드려야 하고 그리기 차례·q 상태를 옮겨야 한다) | 스펙 6.2 "다 덮으면 지우고 일부면 다시 쓴다". 코퍼스 인라인 2,308개는 모두 필터 없는 작은 조각 | 큰 인라인은 통째로 지움 → 셈에 보임 |
| D12 | **폼은 가리기가 적용된 쪽의 모든 `/Subtype /Form` 호출을 펼친다**(폼 상자와 영역의 겹침으로 고르지 않는다 — 폼 `/BBox` 밖에 찍힌 글자의 판정 상자가 영역에 걸치는 B1 의 틈을 닫는다: B1 은 폼 상자가 영역과 안 겹치면 그 글자를 빼지도 막지도 않았다). 깊이는 `FORM_DEPTH_LIMIT`, 쪽당 펼침 `REDACT_FORM_CALLS_PER_PAGE`(256), 펼침 바이트 합 `REDACT_FORM_COPY_BYTES_PER_PAGE`(같은 스트림은 한 번만 센다), 사본 수 `REDACT_FORM_COPIES_PER_PAGE`(64). 넘으면 **B1 길로 물러선다**: 부른 쪽 읽기의 폼 안 글자(`inForm`, 사용자 공간 원점)의 대체 판정 상자(`REDACT_BBOX_BELOW_EM`·`REDACT_BBOX_ABOVE_EM`) 또는 폼 상자와 겹치는 영역만 `form-limit` 으로 막고 나머지 영역은 그대로 적용한다(개정 1 I9 — B1 이 허용하던 영역을 B2 가 막지 않게) | 스펙 6.1-1 "B2: 그 쪽이 그리는 폼 묶음", 6.4 | 막힘 → ⑧ 기록("B1 에서 안 막혔는데 B2 에서 막힌 영역" 수) |
| D13 | **폼 안 글자 읽기**: 쪽 글자 읽기(`readGlyphs`)에 선택 고리 `onFormEnter` 를 더해 폼에 들어가는 순간의 상태(폼 `/Matrix` 를 곱한 `Gfx`, `TextState`, 폼 보기, `Do` 바이트 자리, 이름 자리, 그 실행의 `formRun`)를 잡는다(뿌리 실행의 직접 호출만). 그 상태로 폼 내용을 **따로** 읽는 `readGlyphsFrom(content, res, entry, onFormEnter?)` 가 그 폼 바이트 기준의 찍기 기록·글자 판정 행렬을 낸다(그 폼 안의 폼은 다시 같은 길로). **맞춤 확인**(`checkRunMatch` — 개정 1 I7): 부른 쪽 읽기에서 그 `formRun` 의 글자들과 따로 읽은 글자들(폼 안 폼 제외)을 차례대로 짝지어 수가 같고, 짝마다 코드(`unit`)가 같고, 원점 x·y 가 `1e-6·max(1, |값|)` 안이고, 전진(`ax`·`ay`)이 같아야 한다. 과제 7 고침 1(검토 I1)로 짝마다 믿을 수 없음 여부(`bad` 가 null 인지)와 표시 내용(`marked`)도 같아야 한다(찍기를 고칠지·대체 글을 뺄지가 여기에 걸린다). 하나라도 어긋나면 그 쪽을 `content-unreadable` 로 막는다 | 폼은 부른 자리의 그래픽 상태(글자 상태 포함 — ISO 32000-1 8.4)를 물려받는다. 4단계 읽기의 `show = -1` 뜻을 바꾸지 않는다 | 상태를 잘못 넘기면 위치가 틀림 → 맞춤 확인과 ③ 0pt 시험 |
| D14 | **폼 안 훑기**: `scanContent(ctx, content, resources, entry?)` — `ScanEntry { ctm; lw; ml; clip: Box \| "complex" \| null; fillPattern; strokePattern }` 로 시작 상태를 받는다(`lw`·`ml` 은 개정 1 I10 — 폼 안 획 경로의 여유를 바깥 선 굵기로 셈한다). 쪽 훑기가 폼 `Do` 를 만날 때 그때의 CTM·선 굵기·미터(ExtGState `/LW`·`/ML` 로 바뀐 값 포함)·사각 클립 상자·칠 무늬 갈래를 그 항목에 싣고, 폼 `/BBox` 를 `/Matrix`·CTM 으로 옮긴 상자와 바깥 클립을 겹친 것을 시작 클립으로 준다(사각이 아니면 `"complex"`) | `sh` 판정(B1 D9)과 무늬 막음(D29)이 폼 안에서도 같아야 한다 | — |
| D15 | **폼 사본**: 그 호출(또는 그 안의 폼)에서 지울 것이 하나라도 있으면 폼 스트림을 풀어(`decodeContentStream`, 64MiB 상한) 패치하고 `ctx.flateStream` 으로 새 객체를 만든다. 사전은 원래 것의 사본에서 `Length`·`Filter`·`DecodeParms`·`PieceInfo`·`Metadata`·`OPI` 를 빼고 나머지(`BBox`·`Matrix`·`Group`·`OC`·`StructParents`·`Resources` 등)는 둔다. 자원 사전은 ① 새 이름을 걸 때, ② `removedNames` 를 뺄 때, ③ 사본의 자원이 이번 쓰기에서 사본을 뜬 원래 폼·다시 쓴/지운 원래 그림을 이름으로 가질 때 **늘** 얕게 복제하고(자기 `/Resources` 가 없으면 물려받는 사전의 복제를 자기 것으로), 사본(과 자원을 물려받는 안쪽 폼 — `nestedDrawNames`)이 그리지 않는 그 이름은 뺀다(개정 1 C1-a). 이름 속성 바꿈이 있으면 `/Properties` 도 복제해 B1 `addPropertyCopies` 처럼 **새 이름과 원래 이름 둘 다**에 대체 글을 뺀 복제를 건다(그 함수를 `(ctx, resources, renames)` 꼴로 나눠 쪽·폼이 함께 쓴다 — 개정 1 I11). 그리고 부른 쪽(쪽 또는 바깥 폼 사본)의 `Do` 이름을 새 이름으로 바꾼다. 안쪽부터 만들고 바깥에 건다 | 스펙 6.1-1·3.2 | 사본이 원본을 고치면 다른 쪽이 바뀜 → ② 시험·변이 R19 |
| D16 | **막음 유지**(개정 1 I8): `/Subtype` 이 없는 XObject `Do` 가 영역과 겹치면 B1 처럼 **겹치는 영역만** `form`(글자 읽기는 이것을 폼으로 보지 않는다 — `line-resources.ts` 191–194행). `/Subtype /Form` 인데 풀지 못했거나 안을 읽지 못한 폼이 그 쪽(또는 펼친 폼 안)에 있으면 **그 쪽의 모든 영역**을 `form` 으로 막는다(스펙 6.2 4행, D12 와 같은 까닭. 글자 읽기는 풀지 못한 폼을 `skipped` 로도 세지 않는다 — `line-glyphs.ts` 302행). 폼이 직접 사전 스트림이라 ref 가 없으면(이름을 바꿔 걸 수는 있으나 원본을 쓸기로 없앨 수 없다) 그대로 펼쳐 사본을 만든다 — 원본은 쪽 자원에서 이름을 빼면 닿지 않는다 | B1 과 같은 안전 쪽 | 막힘 비율 → ⑧ 기록 |
| D17 | **이름 정리**: 그 쪽(또는 그 폼 사본)에서 더 그리지 않는 원래 그림·폼 이름은 자원 사본에서 뺀다(B1 의 `imageNames` 규칙을 XObject 이름 전체로 넓힘 — 남은 `Do`·`nestedDrawNames` 가 그리는 이름은 남김). 쓸기가 닿지 않는 원본 스트림을 없앤다. **사본을 뜬 원래 폼도 둘째 걸음을 탄다**(개정 1 C1): 모든 쪽을 쓴 뒤 `dropGoneForms`(새 `redact-form-cleanup.ts`)가 원래 폼마다 결과에 들 쪽들(+ 그 쪽들의 폼·Type3)에서 남은 그리기를 찾고(`isDrawnElsewhere` 의 걸음을 폼 대상도 받게 일반화한 `isXObjectDrawnElsewhere`, 읽지 못하면 남았다고 봄), 없으면 `ResourceWalk`·`replacePruned` 로 닿는 모든 `/XObject` 사전에서 그 이름을 뺀다(`dropGoneImages` — `image-edit-cleanup.ts` 27–35행과 같은 꼴). 공유 자원 사전(코퍼스 폼 42/65)이 원래 폼을 붙잡지 않게 한다 | 스펙 6.4 "옛 스트림·사본이 없다", 4.4 | 이름을 남기면 옛 스트림이 남음 → ④·변이 R23 |
| D18 | **구조 트리**: ① 폼 사본 — 구조 트리의 MCR(`/Type /MCR`) 가운데 `/Stm` 이 바꾼 원래 폼이고 그 쪽(MCR 의 `/Pg`, 없으면 가장 가까운 조상 `/Pg`)이 이 쪽이면, 이 쪽에 그 폼의 사본이 하나뿐이고 원래 이름 그리기가 이 쪽에 남지 않으면 `/Stm` 을 사본으로 바꾸고, 아니면 그 MCR 을 뺀다. ② 다시 쓴 그림 — OBJR 의 `/Obj` 가 원래 그림이면 같은 규칙. ③ 폼 안에서 뺀 글자·지운 그림을 감싼 MCID 는 폼의 `/StructParents` 열쇠로 `/ParentTree` 를 찾아 그 StructElem 과 조상의 `/Alt`·`/ActualText`·`/E` 를 뺀다(B1 I13 과 같은 규칙, 열쇠만 폼의 것). 여기에 더해 구조 트리를 걸으며 `/Stm` 이 바꾼 원래 폼(또는 그 사본)이고 `/MCID` 가 그 호출에서 손댄 MCID 인 MCR 을 가진 요소와 조상의 대체 글도 뺀다(`/ParentTree` 와 합집합 — 폼에 `/StructParents` 가 없는 파일, 개정 1 I12). 걷기는 B1 `build-structure-walk.ts` 의 깊이·순환 처리를 그대로 쓴다. 사본은 `/StructParents` 를 그대로 둔다(원본이 다른 곳에 남으면 열쇠가 둘 — 읽기 프로그램은 MCID → 부모 찾기로만 쓴다) | 남은 MCR·OBJR 이 원래 폼·그림을 **닿게** 붙잡아 쓸기를 막는다(B1 D12 의 그림 OBJR 과 같은 누출 갈래) | 구조 손상 → 구조 시험 |
| D19 | **남는 원본 셈**: 사본을 만든 원래 폼 가운데 쓸기 뒤에도 결과에서 닿는 것의 수 `formObjectsKept`(`imageObjectsKept` 와 같은 셈 — 다른 쪽이 그 폼을 그리면 남는다). 셈은 D17 의 둘째 걸음 **뒤** 쓸기의 닿음으로 한다. 확인 창·요약에 "묶음 그림 N개는 다른 곳에도 그려지거나 다른 곳이 가리켜 원래 내용이 파일에 남습니다"(개정 1 C1) | 스펙 6.4 약속 밖 "같은 글이 다른 곳" — 사실을 숨기지 않는다. B3 가 찾아 보일 자리 | — |
| D20 | **셈 더함**: `RedactCounts` 에 `imagesPartial`(일부 지움 — XObject·인라인)·`imagesWhole`(통째로 지움)을 더한다(영역마다 — 같은 그리기에 걸친 영역은 저마다 센다, B1 의 글자 셈과 같은 규칙). 쪽 보고에 `rewrite: { images; lossy; depthChanged; bytesBefore; bytesAfter; formCopies }`(그리기 단위, 중복 없음)와 `whole: Record<RedactWholeReason, number>`(통째로 지운 그리기의 까닭별 수). 결과에 `formObjectsKept`. I10 의 영역 셈 비교에 새 두 칸을 더한다 | 스펙 5.2 "그림 — 그리기 지움 / 일부 지움 / 통째로 지움", 6.3 "늘어난 크기를 요약에" | — |
| D21 | **막힘 까닭 모두**: `RedactAreaReport` 에 `reasons: readonly RedactBlockReason[]`(판정 차례대로 모든 까닭, 중복 없음, 막히지 않으면 빈 목록)을 더한다. `blocked` 는 첫 까닭 그대로(화면의 고칠 길 안내·기존 소비처). 영역 판정은 첫 까닭에서 멈추지 않고 모든 검사를 돈다(지울 것은 막히지 않은 영역만 모은다 — 약속 17 그대로) | B1 코퍼스 셈이 첫 까닭만 세어 뒤섞였다(코드 사실 1.2·6) | — |
| D22 | **까닭 목록**: `"form-limit"` 을 더하고, B2 가 더는 내지 않는 `"image-partial"`·`"inline-image"`·`"glyph-in-form"` 은 엔진이 내지 않게 된 뒤(과제 10) 목록·문구·고칠 길 안내에서 뺀다. `"form"` 의 뜻은 D16 으로 좁아진다(문구를 고친다) | 죽은 값을 남기지 않는다 | — |
| D23 | **진행 단위**: `RedactOptions` 에 `onTotal?: (total: number) => void` 를 더한다. `writeRedactions` 는 모든 대상 쪽을 훑은 뒤 `total = 1 + 쪽 수 + 풀 그림 수` 를 알리고, 그림 하나 풀 때마다·쪽 하나 쓸 때마다 `onProgress(끝낸 단위 수)` 를 부른다. `redact-plan` 은 처음 `{ next: 0, total: 0, phase: "open" }`(화면 "문서를 여는 중") → 열기 뒤 훑기 동안 `{ next: 0, total: 0, phase: "survey" }`(화면 "가리기 준비 중", 값 0·최대 1) → 훑기 뒤 total 확정과 함께 `next = 1`. 쪽 하나 훑을 때마다·그림 하나 풀 때마다 `turn.check`(취소 — 개정 1 M7) | 스펙 5.5 "그림 풀기·다시 쓰기는 그림 단위로 환산" | 큰 JPX 하나가 1.5초 걸려도 칸이 오른다 |
| D24 | **화소 약속과 검사**: 스펙 6.4 대로 다시 쓴 그림의 영역 밖은 **표본으로** 약속한다(③). 화소 검사 ④ 의 제외는 (개정 1 I15 로 좁힘) 통째로 지운 그리기의 상자와, 다시 쓴 그림에서 **채운 칸을 표본 1칸 + 2화소 넓힌 곳**뿐이다. 다시 쓴 그림 상자 안의 그 밖은 무손실 원본이면 화소 불변(두 그리개), 손실 원본이면 성분 최대 ≤ 16·평균 ≤ 2(사전의 색 공간·`/Decode`·깊이 오류를 잡는다). 양성 대조: 다시 쓴 그림 상자 밖 화소가 가리기 없는 저장과 같음, 일부러 `/Decode` 를 뺀 결과는 FAIL(변이 R40) | 그리개가 그림을 줄여 그릴 때 이웃 표본이 섞여 칸 밖 화소도 바뀐다 — 화소로는 칸 단위 약속을 볼 수 없다 | — |
| D25 | **검증의 독립**: 무손실 원본의 영역 밖 표본은 poppler `pdfimages`(PPM/PGM/PBM 출력 — 이 PC 에 있다)로 원본·결과를 **둘 다** 풀어 견주고, 손실 원본(DCT·JPX)은 엔진이 고른 풀개 매개와 독립이게 PDF.js 의 **그리기 길**로 견준다 — `getOperatorList` 뒤 `page.objs.get(objId)` 의 그림 자료(PDF.js 가 `PDFImage` 로 만든 RGB/RGBA)를 원본·결과 둘 다에서 얻어 칸 밖이 같은지(node 길 0, 그 밖은 차 기록) 본다(개정 1 I15). poppler 와의 차는 기록만. 칸 셈은 검증기가 PDF.js 연산 목록(`getOperatorList` 의 `paintImageXObject`·`paintInlineImageXObject` 와 그때 변환)으로 **따로** 한다 | B1 교훈 — 엔진과 같은 코드로 검사하면 같이 틀린다 | — |
| D26 | **미리보기 두 길**: subset 길(`rewritePipeline`)과 copy 길(`page-preview.ts redactCopy`) 모두 `writeRedactions` 에 같은 `RedactImageStore`·풀개 환경을 넘긴다. copy 미리보기 바이트에는 쓸기가 없어 원래 그림·폼 스트림이 남는다(B1 M9 와 같은 알고 둔 위험 — 화면 표시용) | 스펙 6.3 화면 = 가린 결과 | — |
| D27 | Chrome 의 PDF.js 는 DCT 를 브라우저 `ImageDecoder` 로 그릴 수 있다(설치본 `pdf.worker.mjs` `JpegStream.getTransferableImage`) — 화면에서 원래 DCT 그림과 다시 쓴 그림(JpegImage 값)이 미세하게 다를 수 있다. 확인 창·요약의 "손실 압축 그림은 영역 밖도 미세하게 달라질 수 있다"가 이것을 덮는다 | 스펙 6.3 | — |
| D28 | **풀개 환경**은 `SessionOptions.decoders: DecoderEnv` 로 받는다(워커 진입점 `worker.ts` 가 CMap 주소처럼 `location` 으로 푼다). 시험 세션은 `src/engine/test-support/decoder-env.ts` 의 `NODE_DECODER_ENV` | B1 의 CMap 로더와 같은 길 | — |
| D29 | **막힘 판정 차례**(D21 과 함께): 글자(쪽 + 폼 호출) → 그림(쪽·폼 안·인라인 — 이제 막지 않음, 3단계 새 그림 제외) → 불투명(`/Subtype` 없는 XObject·읽지 못한 폼) → 칠하기·`sh`(쪽 + 폼 호출, 무늬) → 주석 → `/OC` 대체 글 | B1 차례를 폼까지 | — |
| D30 | **폼 안 3단계 개체 없음**: 3단계 개체는 쪽 꼬리에만 붙으므로(`ownStart`) 폼 안의 것은 모두 원래 내용이다 | B1 D10′ | — |
| D31 | **인라인 출처 열쇠에 쓰기 대상**(개정 1 I4): `ImageSource` 인라인 = `{ kind: "inline"; target; call; start }`, `sourceKey` = `i{target}.{call}.{start}`(target = 쓰기 대상 차례). XObject 는 ref 로 충분하다 | 다른 쪽의 같은 자리 인라인이 한 책 항목을 나눠 쓰지 않게 | — |
| D32 | **인라인 끝 찾기를 PDF.js 와 같게**(개정 1 I6): `skipInlineImage` 는 필터 배열이면 **첫** 원소로 끝 찾기를 고르고(설치본 `pdf.worker.mjs` 10358행), `DCT`/`DCTDecode` 는 설치본 `findDCTDecodeInlineStreamEnd`(10221행~)를 옮긴 `findDctEnd` 로 찾는다. 다시 쓰기·지우기는 이 범위로만 | 두 해석기가 다른 `EI` 를 고르면 원래 표본 꼬리가 남거나 글자 찍기를 놓친다 | 옮긴 함수가 틀리면 → 과제 3 시험(데이터 안 `EI ` 가 든 DCT 인라인) |
| D33 | **줄 정보(낭독기 글)의 폼 안 글자 판정을 엔진과 같게**(개정 1 I13): `redact-lines.ts` 는 폼 안 글자의 걸침을 계획이 낸 "뺀 글자 집합"(쪽·호출 읽기의 판정 상자)으로 한다. 판정을 얻지 못하면 폼 안 글자가 든 줄은 영역과 쪽이 겹치기만 해도 막는다 | B1 개정 1 C2 와 같은 갈래 — `FontBBox` 가 줄 잉크보다 높으면 엔진은 지우는데 줄 정보가 그 글을 낸다 | — |
| D34 | **중간 상태의 스위치**(개정 1 I14): `RedactPageInput` 에 `mode: { images: "b1" \| "rewrite-xobject" \| "rewrite"; forms: "b1" \| "copy" }` 를 둔다. 6a·8a 는 계획 함수를 새 모드로 시험하되 `writeRedactions` 는 `"b1"` 을 넘겨 B1 동작(일부 걸친 원래 그림 → `image-partial`, 인라인 → `inline-image`, 폼·폼 안 글자 → `form`·`glyph-in-form`)을 그대로 낸다 — 기존 시험이 늘 초록이다. 6b 가 `images: "rewrite-xobject"`(인라인은 아직 막음), 6c 가 `"rewrite"`, 8b 가 `forms: "copy"` 로 켜고 그때 그 길을 막힘으로 기대하던 기존 시험을 고친다. 과제 10 이 `"b1"` 갈래와 스위치를 지운다 | internal 을 던지는 중간 상태를 두지 않는다 | — |
| D35 | **CTM 을 모르는 그리기**(개정 1 M10): 훑기가 CTM 을 모르는(`ctm: null`) 그림 그리기가 영역에 걸치면 whole(unsupported) | 칸을 셈할 수 없다 | — |
| D36 | **예측 필터**(개정 1 M12): `undoPredictor` 는 TIFF 2 를 8비트만 다루므로, `Predictor 2` 이고 BPC ≠ 8 인 그림은 unsupported | 틀린 표본으로 다시 쓰지 않는다 | — |
| D37 | **16비트 원본의 화소 동등**(개정 1 M11): 과제 1a Step 5 에 16비트 Flate 픽스처를 넣어 PDF.js 의 16→8 과 위 바이트의 차를 잰다. 허용 차는 성분 ≤ 1 이고 기록한다 | PDF.js 는 16비트를 따로 줄인다 | 차가 크면 → 16비트를 unsupported 로 |
| D38 | **검증기의 폼 안 글자 상자**(개정 1 M9): 검증기는 글꼴 사전의 `FontBBox` 를 직접 읽어 원점·전진 상자(위 1.0em·아래 0.25em)와 합치고, 없으면 그 상자만 | 엔진 판정과 넓이를 맞춘다 | — |
| D39 | **풀기 전 머리 확인·상한 읽기**(개정 1 I2): 일반 필터는 `scan-decode.ts` 의 한 겹 상한 읽기 `readCapped(source, cap)` → `{ bytes, stopped }`(많아야 cap + 1 바이트, 멈춤 장치에 걸리면 `stopped`)로 겹마다 푼다 — 마지막 겹의 cap 은 기대 바이트 `ceil(width·comps·inBpc/8)·height`(넘는 뒤 바이트는 PDF.js 처럼 잘라 쓴다), 가운데 겹은 `REDACT_DECODE_MAX_BYTES`(넘으면 too-large), `stopped` 는 늘 too-large. `decodePDFRawStream(...).decode()` 를 바로 부르지 않는다(`decodeCapped` 는 `streamTrusted` 로 예측 스트림을 거르므로 그림에는 `readLayer` 겹만 쓴다). DCT 는 SOF0~SOF15 표지, JPX 는 `JpxImage.parseImageProperties`(image_decoders 5113행)로 크기·성분 수를 먼저 읽어 사전과 다르면 decode-failed, 상한을 넘으면 too-large | Flate 폭탄·SOF/SIZ 속임이 워커 메모리를 터뜨리지 않게 | — |

## 개정 1 (2026-12-28 실행 전 검토 반영)

검토: `.superpowers/sdd/2026-12-28-stage5b2-wide-redaction/preflight-review.md`(판정 Execute after amendments — Critical 1 · Important 17 · Minor 13). 반영하기 전에 설치본으로 다시 확인했다. C1 은 `image-edit-cleanup.ts` 1–35행과 `image-draw-uses.ts` 55–90행(`drawSpans` 는 그림만, 폼은 `nested` 걷기)·`build.ts` `objectsThenRedact` 로, I1 은 `pdf.worker.mjs` 5330–5366행(JpegStream)·8884–8911행(CCITTFaxStream)·33290–33322행(JPX 색 공간·`numComponents`)과 `pdf.image_decoders.mjs` 4583–4586행으로, I3 은 검토 탐침 `cells.mjs` 를 다시 돌려 확인했다. 결과는 1 사분면 `{0,4,5,9}`, 뒤집힘·90° `{0,0,5,5}` 이다. 본문은 모두 고친 글이다.

| # | 고친 곳 | 무엇을 |
|---|---|---|
| C1 | D15·D17·D19, 파일 구조(`redact-form-cleanup.ts`), 과제 8b(시험 13·14, `addSharedForms`), 과제 11 ④·변이 R35 | 사본을 뜬 원래 폼도 둘째 걸음 `dropGoneForms` 로 공유 `/XObject` 사전에서 뺀다. 폼 사본 자원은 원래 폼·지운 그림 이름이 있으면 늘 복제해 뺀다. 화면 문구는 "그려지거나 다른 곳이 가리켜"로 바꾼다. ④ 는 폼 옛 스트림 수도 센다 |
| I1 | D1·D2·D7, 과제 1a(구현·Step 5 픽스처), 1b Step 7 | 풀개 매개를 설치본 그리기 길과 똑같이 맞춘다. DCT 는 `isSourcePDF` 를 넘기지 않고, CCITT 에는 `EndOfBlock` 기본 true 를 더하고, 색 공간 없는 JPX 는 `numComponents: 0` 을 쓰며 1·3성분만 다시 쓴다. `dct-cmyk` 는 꺼 두고 시작한다. 표본 0 인 갈래는 꺼 둔다 |
| I2 | GC18, D39, 과제 1a(`image-prefilter.ts`·시험 둘) | 상한 읽기, SOF/SIZ 머리 확인, 입력 깊이로 크기 셈 |
| I3 | 과제 4 Step 1 | 칸 시험 1·4·5 의 기대를 D6 식 값으로 고치고, 시험 2 는 ε 를 가르는 짝(150.000001 → c1 5, 149.99 → c1 4)으로 바꾼다 |
| I4 | D31, 과제 6a(인터페이스·시험 9), 과제 6c 시험 12 | 인라인 출처 열쇠에 쓰기 대상 차례 |
| I5 | D4·D9, 과제 6b 시험 5(SMask 2배 해상도)·16, 변이 R36 | 결과 열쇠에 마스크 열쇠, 마스크 칸은 마스크 크기로 |
| I6 | D32, 과제 3 | 인라인 끝 찾기를 PDF.js 와 같게(필터 배열 첫 원소, DCT 끝 찾기 옮김) |
| I7 | D13, 과제 7(`checkRunMatch`·시험 11), 변이 R33 | 맞춤 확인을 글자마다 코드·원점·전진으로 |
| I8 | D16, 과제 7(짝 맞추기 규칙·시험 12) | 읽지 못한 `/Form` 은 쪽 전체 `form`, Subtype 없는 XObject 는 겹친 영역만. 짝 맞추기는 `/Subtype /Form` 항목만 `nameAt[0]` 열쇠로 |
| I9 | D12, 과제 8a 시험 11, 과제 11 ⑧ | 상한을 넘으면 B1 길로 물러서 겹치는 영역만 `form-limit`. 같은 스트림은 한 번만 센다 |
| I10 | D14, 과제 7(`ScanEntry`·시험 13) | 폼 안 훑기 시작 상태에 선 굵기·미터 |
| I11 | D15, 과제 8b(`addPropertyCopies` 나눔·시험 15), 변이 R37 | 폼 사본 `/Properties` 에 새·원래 이름 모두 대체 글 뺀 복제 |
| I12 | D18, 과제 8c 시험 3·4, 변이 R38 | MCR 로만 닿는 요소의 대체 글도 뺀다. 순환 트리는 B1 걷기 그대로 |
| I13 | D33, 과제 8a(`redact-lines.ts`·시험 12), 변이 R39 | 줄 정보의 폼 안 글자 판정을 엔진과 같게 |
| I14 | D34, 과제 5(세션 `decoders` 선택 인자), 6a·6b·8a·8b(스위치와 기존 시험 고침) | 중간 상태에서 기존 시험이 깨지지 않게 모드 스위치를 둔다. 검토가 낸 "임시 실패 책"은 받아들이지 않았다(아래) |
| I15 | D24·D25, 과제 11 ③④, 변이 R40, 과제 6b 시험 14 | 화소 제외를 칸 둘레로 좁히고, 손실 원본은 PDF.js 그리기 길로 견준다 |
| I16 | 과제 11(길 단위 공허 검사·`form-image-half`·작은 실행 문서) | `rewrite.{flate,dct,jpx,ccitt}`·`rewrite.indexed`·`rewrite.bpc1`·`rewrite.smask`·`rewrite.inForm`·`formCopy.nested`·`whole.<까닭>`·`inline.{half,full}` 마다 밟은 수를 센다 |
| I17 | 과제 6b → 6b·6c, 8b → 8b·8c, 의존 순서, 변이 표 | 큰 과제를 나눈다 |
| M1 | 과제 2 | `REDACT_FORM_COPIES_PER_PAGE = 64` |
| M2 | 과제 1a Step 1 | `opj_compress … -n 2`. CCITT 는 처음부터 node 로 1비트 TIFF 를 쓴다 |
| M3 | 과제 6b(`ImageResolve`·`ImageWriteDeps` 정의) | 자리표시를 없앴다 |
| M4 | 과제 11 | 변이를 R19~R40 으로 맞췄다 |
| M5 | 과제 1a 픽스처 이름 `JPX_GRAY_16PX`·`JPX_RGB_8PX`, 과제 6b 시험 15(16비트 Flate) | `depthChanged` 가 공허하지 않게 |
| M6 | D11, 과제 5 | 인라인 헤더는 허용 목록으로 쓴다 |
| M7 | D23, 과제 6b·9·10 | 훑기 동안 "가리기 준비 중", 쪽마다 `turn.check` |
| M8 | D4, 과제 5 | 풀개 불러오기 실패는 기억하지 않는다 |
| M9 | D38, 과제 11 ⑦ | 검증기가 `FontBBox` 를 읽는다 |
| M10 | D35, 과제 6a 시험 16 | CTM 을 모르면 whole |
| M11 | D37, 과제 1a Step 5 | 16비트 화소 동등을 잰다 |
| M12 | D36, 과제 1a(`image-facts`) | 8비트가 아닌 TIFF 예측은 unsupported |
| M13 | D4, 과제 2(`REDACT_DECODE_RUN_BYTES` 128MiB), 과제 6b | 채움 사본은 쓰기 직후 놓는다 |

**받아들이지 않은 것**: I14 의 "6a 가 임시로 '모든 필요 → 실패' 책을 넘긴다"는 쓰지 않았다. 그 길이면 6a 와 6b 사이 커밋에서 반만 걸친 영역이 B1 의 막힘 대신 통째로 지움으로 바뀌어, 사용자에게 보일 수 있는 동작이 중간에 한 번 더 바뀐다. 대신 D34 의 모드 스위치로 6b 전까지 B1 동작을 그대로 둔다. 검토가 바란 "시험은 늘 초록, internal 중간 상태 없음"은 그대로 지킨다. 나머지 항목은 모두 받아들였다. M8 은 검토의 두 안 가운데 "기억하지 않고 다시 시도 + 확인 창 한 줄"을 골랐다.

**개정 1 보충(N1~N9)** — 재확인(`.superpowers/sdd/2026-12-28-stage5b2-wide-redaction/preflight-recheck.md`, Execute: yes)의 Minor 반영:
- N1: B1 모드는 책이 아니라 `RedactPageInput.mode`(선택 인자, 기본 `{ images: "b1", forms: "b1" }`, `modeOf(input)`)로만 정한다. `planPageRedaction(input, book: DecodeBook)`, `judgeDraws(…, book, images: RedactImageMode, budget)`, `planFormCalls(…, images, …)`. 6a 는 빈 책으로 부르고, 6b Files 를 `"rewrite-xobject"` 로 통일했다(`"rewrite"` 는 6c). 6a 시험 (10)~(12) 는 새 시험이라고 밝히고 (19) 를 더했다.
- N2: `prefilter` 의 `last` 가 그림 필터면 모든 겹의 상한이 `REDACT_DECODE_MAX_BYTES` 이고, `expected + 1` 은 일반 필터로만 끝날 때의 마지막 겹에만 쓴다.
- N3: D6 에 열·행 색인을 [0, W−1]·[0, H−1] 로 자르는 규칙을 더했다.
- N4: `Codecs` 꼴에 `forceRGBA?` 와 `JpxImage.parseImageProperties` 를 더하고, 과제 1a 「먼저 읽는다」의 `getData` 인자를 설치본(4671–4676행)대로 고쳤다.
- N5: `RedactImageStore` 의 `env` 를 `DecoderEnv | null` 로 했다.
- N6: `prefilter` 꼴에 넷째 인자 `expected: number` 를 적었다.
- N7: 개정 표 M5 의 픽스처 이름 오타를 고쳤다.
- N8: 과제 10 Files 에 스위치·옛 까닭을 지울 때 고칠 시험 파일·행을 적었다.
- N9: 과제 7 규칙 글의 `form-limit` 을 `boxes` 로 꼴과 맞췄다.

## 파일 구조

| 파일 | 책임 |
|---|---|
| `src/core/redact-limits.ts`(고침) | B2 수치(D4·D9·D11·D12·D6 의 ε) |
| `src/core/redact-report.ts`(고침) | `RedactWholeReason`·새 셈·`reasons`·`rewrite`·`whole`·`formObjectsKept`·`form-limit` |
| `src/core/redact-image-cells.ts` | 영역 → 표본 칸(D6), `cellsKey` |
| `src/core/redact-image-fill.ts` | 채움 값(D5)·칸 채우기(1·2·4·8 비트 묶음)·16→8 |
| `src/engine/image-facts.ts` | 그림 사전(인라인 줄임말 펼친 것 포함) → `ImageFacts`(크기·깊이·성분·갈래·Decode·필터 사슬·마스크 ref), 지원하지 않는 꼴의 까닭 |
| `src/engine/image-prefilter.ts` | 앞의 일반 필터(Flate·LZW·RunLength·ASCII85·ASCIIHex·Identity Crypt)와 Predictor 풀기 |
| `src/engine/image-codecs.ts` | pdfjs `image_decoders` 늦게 불러오기·wasm 설정 한 번(D1) |
| `src/engine/image-decode.ts` | `decodeImage(env, facts, raw, globals)` → `DecodeOutcome`(형식별 풀기·길이 확인·출력 깊이), `REWRITE_SUPPORT`(D2) |
| `src/engine/redact-image-store.ts` | 세션 기억(결과·다시 쓴 결과 — D4), 내용 열쇠 셈, 한 번의 쓰기용 `SampleCache` |
| `src/engine/redact-inline.ts` | 인라인 헤더 읽기(줄임말 펼침), 다시 쓴 인라인 그림 바이트(D11) |
| `src/engine/redact-image-plan.ts` | 그림 그리기 판정(다 덮음 / 일부 → 다시 씀 / 통째로)·`ImageNeed`·`DecodeBook`·사본 상한(D3·D9·D10) |
| `src/engine/redact-image-write.ts` | 다시 쓴 그림·마스크 객체 만들기, 이름 걸기·`Do` 이름 패치, 인라인 패치 |
| `src/engine/redact-image-decode.ts` | 쓰기 앞의 풀기 걸음(필요 목록 → 책, 진행) |
| `src/engine/redact-survey.ts` | `surveyPage`·`redactNeeds` — 계획과 훑기가 함께 쓰는 판정 재료 모으기 |
| `src/engine/redact-form-read.ts` | 폼 호출 나무 읽기(D12·D13·D14 — 호출마다 글자 읽기·훑기·맞춤 확인) |
| `src/engine/redact-form-plan.ts` | 호출마다 지울 것·안쪽 사본·대체 글·MCID(D15) |
| `src/engine/redact-form-write.ts` | 폼 사본 만들기(안쪽부터), 자원 복제·이름 걸기(D15·D17) |
| `src/engine/build-structure-swaps.ts` | MCR `/Stm`·OBJR `/Obj` 바꾸기·빼기(D18) |
| `src/engine/redact-form-cleanup.ts` | 원래 폼 이름 둘째 걸음 `dropGoneForms`·`formKeptCount`(D17·D19) |
| `src/engine/image-draw-uses.ts`(고침) | `isXObjectDrawnElsewhere` — 대상이 그림이든 폼이든 남은 그리기 찾기(`isDrawnElsewhere` 는 그것을 부르는 얇은 판으로 남김) |
| `src/engine/scan-decode.ts`(고침) | 상한 읽기 `readCapped` export(D39) |
| `src/engine/redact-lines.ts`(고침) | 폼 안 글자 판정을 계획의 뺀 글자 집합으로(D33) |
| `src/engine/content-tokens.ts`(고침) | `BI` 의 바이트 자리(`start`·`end`·`inline` 헤더·데이터 범위) |
| `src/engine/line-glyphs.ts`(고침) | `onFormEnter` 고리·`readGlyphsFrom`(가리기 논리 없음) |
| `src/engine/redact-scan*.ts`(고침) | 항목에 CTM·이름 자리·ref·폼 시작 상태, 인라인 범위, `scanContent` 시작 상태 |
| `src/engine/image-draw-clip.ts`(고침) | `ClipTracker` 시작 클립(선택 인자) |
| `scripts/verify/decode-record.mjs`, `scripts/verify/decode-probe-worker.ts` | 과제 1b 풀개 기록(node·Chrome) |
| `scripts/verify/redact-image-checks.mjs`, `scripts/verify/redact-form-checks.mjs`, `scripts/verify/redact-decode.mjs`, `scripts/verify/pdfjs-image-paints.mjs` | 과제 11 의 B2 기준 |

---

### Task 1a: 그림 풀개 부품과 시험 픽스처(풀개 확인 1/2)

**먼저 읽는다:** `node_modules/pdfjs-dist/image_decoders/pdf.image_decoders.mjs`(`JpegImage` 4229–4700행 부근 — `parse`·`getData({ width, height, forceRGBA, forceRGB, isSourcePDF })` 4671–4676행 — 우리는 `isSourcePDF` 를 넘기지 않는다(D1 — 4성분에서는 그리기 길과 다르다, D1 의 과제 1b 추가 1 정정 참조)·`numComponents`·`adobe`·`_isColorConversionNeeded`; `JpxImage.parseImageProperties` 5113행(static, TypedArray 를 받음); `WasmImage.setOptions` 2040–2050; `JBig2CCITTFaxImage.decode(bytes, w, h, globals, CCITTOptions)` 2134–2171; `JpxImage.decode(bytes, { numComponents, isIndexedColormap, smaskInData, reducePower })` 5068–5112; 끝의 export), `node_modules/pdfjs-dist/build/pdf.worker.mjs`(`JpegStream` 5307–5380 — PDF.js 가 DCT 에 넘기는 `colorTransform`; CCITT·JPX 스트림이 풀개에 넘기는 값은 같은 파일에서 `CCITTFaxStream`·`JpxStream` 을 찾아 확인하고 쓴다), `node_modules/@cantoo/pdf-lib/es/core/streams/decode.js`(`decodePDFRawStream` — 다루는 필터), `src/engine/predictor.ts`(`undoPredictor`), `src/engine/line-resources.ts`(`spaceKind` 106–117), `src/core/limits.ts`(`MAX_IMAGE_DECODE_PIXELS`), `src/engine/test-support/jpeg-fixtures.ts`(픽스처 선례), `src/engine/test-support/pdfjs-raster.ts`.

**Files:**
- Create: `src/engine/image-facts.ts`, `src/engine/image-prefilter.ts`, `src/engine/image-codecs.ts`, `src/engine/image-decode.ts`, `src/engine/test-support/decoder-env.ts`, `src/engine/test-support/image-codec-fixtures.ts`, `scripts/fixtures/make-codec-fixtures.mjs`(픽스처를 다시 만드는 법 — 시험은 부르지 않는다)
- Modify: `src/core/redact-limits.ts`(이 과제가 쓰는 `REDACT_DECODE_MAX_BYTES` 만 먼저 더함), `src/engine/scan-decode.ts`(상한 읽기 `readCapped` export — D39, 기존 호출자 동작 그대로)
- Test: `src/engine/image-facts.test.ts`, `src/engine/image-decode.test.ts`

**Interfaces:**
- Produces:
  - `image-facts.ts`:
    ```ts
    export type ImageFamily = "gray" | "rgb" | "cmyk" | "lab" | "indexed" | "separation" | "devicen" | "stencil";
    export interface ImageFacts {
      readonly width: number; readonly height: number;
      readonly bpc: 1 | 2 | 4 | 8 | 16;
      readonly comps: number;                 // 스텐실 1, Indexed 1
      readonly family: ImageFamily;
      readonly decode: readonly number[];     // 길이 2·comps, 없으면 갈래 기본값으로 채움
      readonly filters: readonly string[];    // 줄임말을 펼친 전체 이름, 차례대로
      readonly parms: readonly (PDFDict | undefined)[];
      readonly hival: number | null;          // Indexed
      readonly hasColorSpace: boolean;        // JPX 는 없을 수 있다
      readonly smask: PDFRef | null; readonly mask: PDFRef | null; // 스트림인 것만(색 키 배열은 null)
      readonly smaskInData: number;
    }
    export type FactsResult = { readonly ok: true; readonly facts: ImageFacts } | { readonly ok: false; readonly reason: "unsupported" | "too-large" };
    export function imageFactsOf(ctx: PDFContext, dict: PDFDict, colorSpaces?: PDFDict): FactsResult;
    ```
    (`colorSpaces` = 그리는 쪽·폼의 `/ColorSpace` 자원 — 인라인의 이름 색 공간을 푼다. 성분 수: Gray 1·RGB 3·CMYK 4·Cal 같은 수·ICCBased `/N`(없거나 1·3·4 가 아니면 unsupported)·Lab 3·Indexed 1(바탕 무엇이든)·Separation 1·DeviceN 이름 배열 길이·Pattern 은 unsupported. 풀린 바이트 = `ceil(width·comps·inBpc/8)·height`(입력 깊이 — 16비트는 2바이트, 개정 1 I2)가 `REDACT_DECODE_MAX_BYTES` 를, `width·height` 가 `MAX_IMAGE_DECODE_PIXELS` 를 넘으면 `too-large`.)
  - `image-prefilter.ts`: `prefilter(raw: Uint8Array, filters: readonly string[], parms: readonly (PDFDict | undefined)[], expected: number): { readonly bytes: Uint8Array; readonly last: string | null }` — 마지막 그림 필터(`DCTDecode`·`JPXDecode`·`CCITTFaxDecode`·`JBIG2Decode`) **앞**의 일반 필터를 차례로 푼다(마지막이 일반 필터면 모두 풀고 `last: null`). 모르는 필터·그림 필터가 중간에 있음은 `ImageFormatError`. Predictor 는 `undoPredictor`(`Predictor 2` 이고 BPC ≠ 8 이면 `ImageFormatError` → unsupported — D36). 겹마다 `readCapped` 로 읽고 넘으면 `ImageTooLarge` → too-large(D39). 상한: 일반 필터로만 끝나면(`last: null`) 마지막 겹은 `expected`(풀린 표본 바이트) + 1, 그 밖의 겹은 `REDACT_DECODE_MAX_BYTES`. `last` 가 그림 필터(DCT·JPX·CCITT·JBIG2)면 그 앞 겹이 내는 것은 압축 코드스트림이라 **모든 겹**의 상한이 `REDACT_DECODE_MAX_BYTES` 다(개정 1 보충 N2 — 작은 그림의 코드스트림이 표본보다 클 수 있다).
  - `image-codecs.ts`: `interface DecoderEnv { readonly wasmUrl: string; readonly useWasm: boolean }`, `loadCodecs(env: DecoderEnv): Promise<Codecs>`(모듈을 한 번만 불러오고 `setOptions` 를 한 번 부름; `Codecs` 는 `JpegImage`·`JpxImage`·`Jbig2Image` 를 담는다).
  - `image-decode.ts`:
    ```ts
    export interface DecodedImage {
      readonly facts: ImageFacts;
      readonly outBpc: 1 | 2 | 4 | 8;
      readonly comps: number;                 // 출력 성분(JPX 는 풀린 수)
      readonly samples: Uint8Array;           // 행마다 ceil(width·comps·outBpc/8) 바이트, 위 행부터 — PDF 필터 출력과 같은 뜻
      readonly lossy: boolean;                // DCT·손실 JPX
      readonly depthChanged: boolean;         // 16→8, JPX 가 원래 깊이와 다름
    }
    export type DecodeOutcome = { readonly ok: true; readonly image: DecodedImage } | { readonly ok: false; readonly reason: RedactWholeReason; readonly detail: string };
    export const REWRITE_SUPPORT: Readonly<Record<"flate" | "dct" | "dct-cmyk" | "jpx" | "ccitt" | "jbig2", boolean>>;
    export async function decodeImage(env: DecoderEnv, facts: ImageFacts, raw: Uint8Array, globals: Uint8Array | null): Promise<DecodeOutcome>;
    ```
    (`RedactWholeReason` 은 과제 2 가 core 에 둔다 — 이 과제에서는 `image-decode.ts` 안에 같은 글자 합집합 `"decode-failed" | "unsupported" | "too-large"` 를 임시로 두고 과제 2 가 core 의 것으로 바꾼다.) 처음 값은 `{ flate: true, dct: true, "dct-cmyk": false, jpx: true, ccitt: true, jbig2: false }` 이고(`dct-cmyk` 는 1b 의 PASS 로만 켠다 — 개정 1 I1) 과제 1b 가 문턱(D2)으로 고친다.
  - `test-support/decoder-env.ts`: `NODE_DECODER_ENV: DecoderEnv = { wasmUrl: new URL("../../../node_modules/pdfjs-dist/wasm/", import.meta.url).href, useWasm: false }`(상대 URL — 절대 경로 없음).
  - `test-support/image-codec-fixtures.ts`: `JPX_GRAY_16PX`(16×16 8비트 무손실 회색 — 표본 `(x + 16·y) % 256`), `JPX_RGB_8PX`(8×8 무손실, 표본 `[x·32, y·32, 128]`), `CCITT_G4_16X8`(16×8 G4 `/K -1 /Columns 16 /Rows 8`, 무늬: 짝수 행은 왼쪽 8화소 검정, 홀수 행은 오른쪽 8화소 검정), 각각의 기대 표본 `*_SAMPLES` 와 깨진 판 `BROKEN_JPEG`(`PROGRESSIVE_JPEG` 의 앞 40바이트)·`BROKEN_JPX`(`JPX_GRAY_16PX` 의 앞 30바이트).

- [ ] **Step 1: 픽스처 만들기(한 번 — 이 PC 의 명령)**

`scripts/fixtures/make-codec-fixtures.mjs` 를 쓴다: 위 무늬로 PGM(`P5`)·PPM(`P6`)·PBM(`P4`) 을 스크래치 폴더에 쓰고, `opj_compress -i g16.pgm -o g16.jp2 -n 2`, `opj_compress -i rgb8.ppm -o rgb8.jp2 -n 2`(기본 6단 해상도는 16×16·8×8 에서 실패한다 — 검토 탐침 확인. 가역 5/3 무손실은 기본값 그대로), CCITT 는 `tiffcp` 가 PBM 을 읽지 못하므로 node 로 1비트 무압축 TIFF(`c16.tif`)를 직접 쓰고 `tiffcp -c g4 c16.tif c16g4.tif` → `tiff2pdf -o c16.pdf c16g4.tif` 후 pdf-lib 으로 그 PDF 의 `/Filter /CCITTFaxDecode` 스트림 날바이트와 `DecodeParms` 를 꺼낸다. 결과를 base64 로 찍는다. 그 출력을 `image-codec-fixtures.ts` 에 붙이고 머리말에 "만든 법: `node scripts/fixtures/make-codec-fixtures.mjs`(opj_compress·tiffcp·tiff2pdf 필요 — 시험은 이 명령에 기대지 않는다)"를 적는다. 명령이 없으면 멈추고 조정자에게 묻는다(GC3).

Run: `node scripts/fixtures/make-codec-fixtures.mjs`
Expected: 세 base64 문자열과 CCITT `DecodeParms` 값이 찍힌다.

- [ ] **Step 2: 실패 시험**

`src/engine/image-decode.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFContext, PDFDict } from "@cantoo/pdf-lib";
import { decodeImage } from "./image-decode.ts";
import { imageFactsOf } from "./image-facts.ts";
import { NODE_DECODER_ENV } from "./test-support/decoder-env.ts";
import { PROGRESSIVE_JPEG } from "./test-support/jpeg-fixtures.ts";
import {
  BROKEN_JPEG, BROKEN_JPX, CCITT_G4_16X8, CCITT_G4_16X8_PARMS, CCITT_G4_16X8_SAMPLES, JPX_GRAY_16PX, JPX_GRAY_16PX_SAMPLES, JPX_RGB_8PX, JPX_RGB_8PX_SAMPLES,
} from "./test-support/image-codec-fixtures.ts";

const ctx = PDFContext.create();
const dictOf = (o: Record<string, unknown>): PDFDict => ctx.obj({ Type: "XObject", Subtype: "Image", ...o } as never) as PDFDict;
async function decode(o: Record<string, unknown>, raw: Uint8Array) {
  const f = imageFactsOf(ctx, dictOf(o));
  assert.equal(f.ok, true);
  return decodeImage(NODE_DECODER_ENV, (f as { facts: never }).facts, raw, null);
}

test("JPX 무손실 회색 16×16 은 원래 표본 그대로", async () => {
  const r = await decode({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "JPXDecode" }, JPX_GRAY_16PX);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.image.outBpc, 8);
  assert.deepEqual([...r.image.samples], [...JPX_GRAY_16PX_SAMPLES]);
});

test("JPX 색 공간이 없으면 풀린 성분 수(3)로 RGB", async () => {
  const r = await decode({ Width: 8, Height: 8, BitsPerComponent: 8, Filter: "JPXDecode" }, JPX_RGB_8PX);
  assert.equal(r.ok && r.image.comps, 3);
  assert.deepEqual(r.ok ? [...r.image.samples] : [], [...JPX_RGB_8PX_SAMPLES]);
});

test("CCITT G4 는 PDF 필터 출력과 같은 1비트 행(BlackIs1 없음 — 0 이 검정)", async () => {
  const r = await decode({ Width: 16, Height: 8, BitsPerComponent: 1, ColorSpace: "DeviceGray", Filter: "CCITTFaxDecode", DecodeParms: CCITT_G4_16X8_PARMS }, CCITT_G4_16X8);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.image.outBpc, 1);
  assert.equal(r.image.samples.length, 2 * 8);
  assert.deepEqual([...r.image.samples], [...CCITT_G4_16X8_SAMPLES]);
});

test("DCT 16×16 RGB 는 3성분 8비트 768바이트, 손실 표시", async () => {
  const r = await decode({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "DCTDecode" }, PROGRESSIVE_JPEG);
  assert.equal(r.ok && r.image.samples.length, 768);
  assert.equal(r.ok && r.image.lossy, true);
});

test("깨진 JPEG·JPX 는 decode-failed 로 끝나고 던지지 않는다", async () => {
  const a = await decode({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "DCTDecode" }, BROKEN_JPEG);
  const b = await decode({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "JPXDecode" }, BROKEN_JPX);
  assert.deepEqual([a.ok, !a.ok && a.reason, b.ok, !b.ok && b.reason], [false, "decode-failed", false, "decode-failed"]);
});

test("사전 크기와 풀린 크기가 다르면 decode-failed(JPX 를 32×32 라고 속임)", async () => {
  const r = await decode({ Width: 32, Height: 32, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "JPXDecode" }, JPX_GRAY_16PX);
  assert.equal(!r.ok && r.reason, "decode-failed");
});

test("Flate 16비트 2×1 RGB 는 위 바이트로 8비트, depthChanged", async () => {
  const raw = Uint8Array.from([0x12, 0x34, 0xab, 0xcd, 0xff, 0x00, 0x01, 0x02, 0x80, 0x7f, 0x00, 0x10]);
  const r = await decode({ Width: 2, Height: 1, BitsPerComponent: 16, ColorSpace: "DeviceRGB" }, raw);
  assert.deepEqual(r.ok ? [...r.image.samples] : [], [0x12, 0xab, 0xff, 0x01, 0x80, 0x00]);
  assert.equal(r.ok && r.image.depthChanged, true);
});

test("JBIG2 는 REWRITE_SUPPORT 가 꺼 두어 unsupported", async () => {
  const r = await decode({ Width: 8, Height: 8, BitsPerComponent: 1, ColorSpace: "DeviceGray", Filter: "JBIG2Decode" }, new Uint8Array(4));
  assert.equal(!r.ok && r.reason, "unsupported");
});
```

`src/engine/image-facts.test.ts`: (1) Indexed `[/Indexed /DeviceRGB 3 <...>]` → family indexed·comps 1·hival 3·decode 기본 `[0, 2^bpc−1]`; (2) ICCBased `/N 4` → cmyk 꼴 4성분, `/N` 없음 → unsupported; (3) DeviceN 이름 셋 → comps 3; (4) `/ImageMask true` → stencil·bpc 1·decode `[0,1]`; (5) `/Decode [1 0]` 를 그대로; (6) 인라인 줄임말을 펼친 사전(`/F [/AHx /Fl]` → `["ASCIIHexDecode", "FlateDecode"]`)은 과제 3 의 `expandInline` 이 하므로 여기서는 전체 이름만; (7) 16384×16384 RGB → too-large; (8) `/ColorSpace /CS0` 이름을 `colorSpaces` 사전으로 푼다; (9) `/SMask` 스트림 ref·`/Mask` 배열(→ mask null)·`/SMaskInData 1`.

- [ ] **Step 3: 실패 확인** — `node --test src/engine/image-decode.test.ts src/engine/image-facts.test.ts` → 모듈 없음으로 FAIL.

- [ ] **Step 4: 구현** — `image-codecs.ts`:

```ts
// 그림 풀개 늦게 불러오기(5단계 B2 과제 1a — 계획 D1). 설치본 pdfjs-dist 의 image_decoders 를 처음 풀 때만 불러온다(엔진 워커 번들에 따로 갈라진다).
// wasm 설정은 정적이라 문서·요청과 상관없이 한 번만 한다. 브라우저는 같은 출처 wasm(실패하면 PDF.js 가 JS 대체로 내려감), node 시험은 JS 대체.
export interface DecoderEnv { readonly wasmUrl: string; readonly useWasm: boolean }
export interface Codecs {
  readonly JpegImage: new (o?: { colorTransform?: number; decodeTransform?: Int16Array | null }) => {
    parse(data: Uint8Array): void; getData(o: { width: number; height: number; forceRGBA?: boolean; forceRGB?: boolean; isSourcePDF?: boolean }): Uint8ClampedArray | Uint8Array;
    readonly numComponents: number; readonly adobe: unknown;
  };
  readonly JpxImage: { readonly instance: { decode(b: Uint8Array, o?: { numComponents?: number; isIndexedColormap?: boolean; smaskInData?: boolean }): Promise<Uint8Array> }; setOptions(o: object): void; parseImageProperties(b: Uint8Array): { width: number; height: number; componentsCount: number } };
  readonly Jbig2Image: { readonly instance: { decode(b: Uint8Array, w: number, h: number, g: Uint8Array | null, ccitt?: object): Promise<Uint8Array> } };
}
let loaded: Promise<Codecs> | null = null;
export function loadCodecs(env: DecoderEnv): Promise<Codecs> {
  loaded ??= import("pdfjs-dist/image_decoders/pdf.image_decoders.mjs").then((m) => {
    m.JpxImage.setOptions({ useWasm: env.useWasm, useWorkerFetch: true, wasmUrl: env.wasmUrl });
    return m as unknown as Codecs;
  }).catch((e: unknown) => { loaded = null; throw e; }); // 실패하면 다음 부름에서 다시 시도
  return loaded;
}
```

(모듈 경로·타입은 `node_modules/pdfjs-dist/package.json` 의 `exports` 와 `types` 로 확인하고 쓴다 — 타입이 없으면 `// @ts-expect-error` 대신 `declare module` 한 줄을 `src/engine/pdfjs-image-decoders.d.ts` 에 둔다.) `image-decode.ts`(매개는 D1 — 설치본 그리기 길과 똑같이): `prefilter` → 마지막 필터별: 없음/일반 → 날표본(16비트면 위 바이트로); DCT → 머리 확인(SOF 크기·성분 수, D39) → `new JpegImage({ colorTransform: Number.isInteger(ct) ? ct : undefined })` · `parse` · `getData({ width, height, forceRGBA: false, forceRGB: false })`(`isSourcePDF` 를 넘기지 않는다 — 4성분이면 `image_decoders` 판이 반전해 그리기 길과 달라진다(D1 의 과제 1b 추가 1 정정 — 켜려면 `isSourcePDF: true`), 4성분이면 `dct-cmyk` 갈래); JPX → 머리 확인(`JpxImage.parseImageProperties`) → `smaskInData` ≠ 0 이면 unsupported → 색 공간이 있으면 `decode(bytes, { numComponents: 색 공간 성분 수, isIndexedColormap: family === "indexed", smaskInData: false })`, 없으면 `decode(bytes, {})` 로 풀어 성분 수가 1·3 이 아니면 unsupported, 1·3 이면 `decode(bytes, { numComponents: 0 })`(PDF.js 길, RGBA)도 풀어 알파가 모두 255 이고 색 성분이 같은지 확인(D7); CCITT → `Jbig2Image.instance.decode(bytes, width, height, null, { K: K || 0, EndOfLine: !!EndOfLine, EncodedByteAlign: !!EncodedByteAlign, Columns: Columns || 1728, Rows: Rows || 0, EndOfBlock: !!(EndOfBlock ?? true), BlackIs1: !!BlackIs1 })`(설치본 `CCITTFaxStream` 8884–8896행과 같은 식). 결과 길이를 `ceil(width·comps·outBpc/8)·height` 와 견주고 다르면 decode-failed. 모든 예외는 잡아 `{ ok: false, reason: "decode-failed", detail }`. 형식이 `REWRITE_SUPPORT` 에서 꺼져 있으면 풀지 않고 unsupported. 50줄 넘는 형식 분기는 형식 → 함수 표로 나눈다.

- [ ] **Step 5: 그대로 다시 쓰기 시험 더하기(화소 동등 — node PDF.js)**

`image-decode.test.ts` 에 시험 하나를 더한다: 픽스처 넷(JPX 회색·JPX RGB·CCITT·DCT)마다 한 쪽 PDF 두 개를 `rawPdf` 로 만든다 — 원래 그림을 `q 200 0 0 200 0 0 cm /Im0 Do Q` 로 그린 것과, 풀린 표본을 `/Filter` 없이(원래 사전에서 `Filter`·`DecodeParms` 를 빼고 `BitsPerComponent` = `outBpc`, 색 공간 명시) 같은 자리에 그린 것. `rasterPage` 로 둘을 그려 `diffPixels(a, b) === 0` 을 단언한다(PDF.js 는 node 에서 DCT 를 JpegImage 로 그리므로 DCT 도 0 이어야 한다). 0 이 아니면 그 형식의 풀기 매개(`colorTransform`·`BlackIs1`·`/Decode`)를 설치본 `pdf.worker.mjs` 가 넘기는 값과 맞출 때까지 고친다 — 맞출 수 없으면 그 형식을 `REWRITE_SUPPORT` 에서 끄고 보고한다. 같은 시험에 픽스처 둘을 더한다: (가) 색 공간 없는 3성분 JPX(`JPX_RGB_8PX` 를 `ColorSpace` 없이 — PDF.js 는 RGBA 로 그린다), (나) 16비트 Flate 4×4 RGB(표본 `0x1234 + 0x0101·i`) — 이것만 허용 차를 성분 ≤ 1 로 하고 실제 최대 차를 시험 이름이 아닌 `t.diagnostic` 으로 남긴다(D37). 4성분 DCT 는 이 PC 의 `cjpeg` 로 만들 수 없으므로 픽스처를 두지 않고 `dct-cmyk` 는 꺼 둔 채 1b 로 넘긴다.

머리 확인 시험 둘을 더한다(D39): `PROGRESSIVE_JPEG` 의 SOF 크기 바이트를 60000×60000 으로 고친 판, `JPX_GRAY_16PX` 의 SIZ 크기를 고친 판 → 둘 다 `decode-failed`(사전 16×16 과 다름)이고 풀개를 부르지 않는다(`image-codecs.ts` 에 시험용 부른 횟수 셈 `codecCalls()` 를 두고 0 을 단언). 사전도 60000×60000 이면 too-large. Flate 폭탄(1 MiB 0 바이트를 압축한 스트림, 사전 4×4 회색) → too-large, 풀린 바이트가 `expected + 1` 을 넘지 않는다.

- [ ] **Step 6: 통과 확인** — `node --test src/engine/image-decode.test.ts src/engine/image-facts.test.ts` PASS, `npm test`·`npm run typecheck` 통과.

- [ ] **Step 7: 커밋** — `git add` 이름으로, 메시지 「엔진: 그림 풀개 부품과 코덱 픽스처 — 5단계 B2 과제 1a」.

---

### Task 1b: 코퍼스·Chrome 풀개 기록과 지원 형식 문턱(풀개 확인 2/2)

**먼저 읽는다:** 과제 1a 의 산출, `scripts/verify/common.mjs`(`CHILD_LIMITS`·`runWatched`·`listTargets`), `scripts/verify/poppler.mjs`(poppler 부르는 법), `verification-out/stage5b1/redact-2026-12-28.json` 의 꼴(`summary`·쪽 보고·`picks` — 읽기만), `scripts/verify/redact-child.mjs`(문서 열기·세션 선례), `src/engine/worker-transport.ts`(모듈 워커), `vite.config.ts`.

**Files:**
- Create: `scripts/verify/decode-record.mjs`(node — 코퍼스 그림 풀기·그대로 다시 쓰기·poppler 대조), `scripts/verify/decode-record-child.mjs`(문서 하나), `scripts/verify/decode-probe-worker.ts`(개발 서버가 내주는 모듈 워커 — `src/engine/image-decode.ts` 를 import 해 받은 그림들을 풀고 표본 SHA-256 을 돌려준다. 앱 번들에 들지 않는다), `docs/verification/stage5b2.md`(1절 「그림 풀개 확인」만 이 과제에서 쓴다)
- Modify: `src/engine/image-decode.ts`(`REWRITE_SUPPORT` 를 문턱 결과로)
- Test: `scripts/verify/decode-record.test.mjs`(판정 함수 — 화소 차 요약·문턱)

**Interfaces:**
- Produces: `decodeVerdict(stats: { pdfjsDiff: number; popplerMax: number; popplerMean: number; hashSame: boolean | null; lossless: boolean }): "pass" | "fail"`(D2 의 문턱 — 무손실은 둘 다 0, 손실은 PDF.js 0·poppler 최대 ≤ 16·평균 ≤ 2, `hashSame === false` 면 fail, `null`(Chrome 에서 못 잼)은 문턱에 넣지 않고 기록).

- [ ] **Step 1: 실패 시험** — `decode-record.test.mjs`: 무손실 PASS(0·0·0), 무손실 FAIL(poppler 1), 손실 PASS(0·12·1.5), 손실 FAIL(평균 2.5), 해시 다름 FAIL, 해시 `null` 은 판정에 안 들어감.
- [ ] **Step 2: 실패 확인** — `node --test scripts/verify/decode-record.test.mjs` FAIL.
- [ ] **Step 3: 구현** — `decode-record.mjs`: 대상 = (a) B1 보고서의 막힌 영역이 일부 걸친 쪽 수준 그림(코드 사실 3.5 의 고유 81개 — 보고서 `picks`·쪽 보고에서 문서·쪽을 얻고 세션 `imageDraws` 로 그림을 찾는다) + (b) 형식마다 표본을 넓히려 코퍼스 전체에서 형식별 앞의 서른 그림(문서 차례, 고유 스트림). 문서마다 자식(`CHILD_LIMITS`)에서: 그림 사전 → `imageFactsOf` → `decodeImage(NODE_DECODER_ENV)` → 기록 `{ doc, ref, filter, family, comps, bpc, width, height, ok, reason, ms, sampleSha256 }`; 성공한 것은 그대로 다시 쓰기 한 쪽 PDF 두 개(과제 1a Step 5 와 같은 꼴)를 만들어 PDF.js(`rasterPage`)와 poppler(`pdftoppm -r 72`)로 그려 화소 차(다른 화소 수·성분 최대·평균)를 잰다. 결과 `verification-out/stage5b2/decode-record.json`.
- [ ] **Step 4: 통과 확인(시험)** — `node --test scripts/verify/decode-record.test.mjs` PASS.
- [ ] **Step 5: 코퍼스 실행(혼자)** — `pgrep -fl "perf-stage4|verify-|decode-record"` 가 비었는지 보고 `caffeinate -i node scripts/verify/decode-record.mjs`. 형식별 풀림 비율·성분·깊이·표본 수·시간(중앙값·최대)·화소 차 요약을 표로 찍는다.
- [ ] **Step 6: Chrome 실측** — `npm run dev -- --port 5183 --strictPort` 를 띄우고 Playwright 의 자기 새 탭에서 `http://localhost:5183/` 를 연 뒤 `browser_evaluate` 로 `new Worker("/scripts/verify/decode-probe-worker.ts", { type: "module" })` 를 만들어(개발 서버가 TS 를 바꿔 준다 — 안 되면 그 사실과 오류를 기록하고 `src/engine/` 아래의 개발 전용 경로를 조정자와 정한다), 5단계 결과 JSON 에서 고른 그림들(형식마다 앞의 열 개 — 그림 바이트는 `verification-out/stage5b2/decode-input/` 에 node 가 미리 쓰고 개발 서버가 `/verification-out/…` 로 내줄 수 없으면 `browser_evaluate` 의 인자로 base64 를 넘긴다)을 풀게 하고 돌아온 표본 SHA-256 을 node 결과와 견준다(wasm ↔ JS 대체). wasm 을 받았는지(워커 안 `performance.getEntriesByType("resource")` 에 `openjpeg.wasm`·`jbig2.wasm`)도 적는다. 끝나면 탭을 `about:blank` 로, 서버를 끈다.
- [ ] **Step 7: 문턱 적용** — 형식(그리고 DCT 의 4성분 Adobe 갈래 `dct-cmyk`)마다 `decodeVerdict` 로 정하고 `REWRITE_SUPPORT` 를 고친다. 표본 수가 0 인 갈래(형식·성분)는 PASS 가 아니다 — 꺼 둔다. `dct-cmyk` 는 코퍼스 4성분 DCT 가 문턱을 넘을 때만 켠다. 코퍼스 바이트는 시험 픽스처로 싣지 않는다(`samples/` 는 커밋 금지 — GC9). 켰다면 그 길은 과제 11 의 `rewrite.dct` 공허 검사와 ③ 이 지킨다. **엔진 워커에서 풀개를 불러오지 못했다**(CSP·번들·wasm 모두 실패)면 멈추고 조정자에게 묻는다(GC3 — 기본안: 그 경우 B2 의 그림 다시 쓰기는 모두 통째로 지움으로 가고 폼·인라인(필터 없음)만 연다). `npm test` 가 그대로 통과하는지 본다(꺼진 형식이 과제 1a 시험의 기대를 바꾸면 그 시험의 기대를 unsupported 로 고치고 까닭을 주석에).
- [ ] **Step 8: 기록** — `docs/verification/stage5b2.md` 1절: 명령·시간·최대 RSS, 형식별 표(대상 수·풀림·실패 까닭·성분·깊이·표본 수·시간·PDF.js/poppler 화소 차·Chrome 해시 같음), 문턱 결과와 `REWRITE_SUPPORT`, 확인하지 못한 것(JBIG2 — 코퍼스 0·부호기 없음).
- [ ] **Step 9: 커밋** — 「검증: 그림 풀개 확인 기록과 지원 형식 문턱 — 5단계 B2 과제 1b」.

---

### Task 2: core — 보고 꼴·수치 넓히기

**먼저 읽는다:** `src/core/redact-report.ts` 전체, `src/core/redact-limits.ts`, `src/app/redact-state.ts`(`COUNT_KEYS`·`sameCounts` 78–95행), `src/engine/engine-connection.ts`(41·142–150행 — 워커 경계 거르기), `src/engine/build-notices.ts`, `src/app/redact-text.ts`(`countsLines` — 확인하고 쓴다).

**Files:**
- Modify: `src/core/redact-report.ts`, `src/core/redact-limits.ts`, `src/app/redact-state.ts`, `src/engine/engine-connection.ts`, `src/engine/image-decode.ts`(임시 까닭 합집합을 core 의 것으로), 셈을 만드는 엔진 자리(`src/engine/redact-page.ts` `countsOf`·`blockedPlan`, `src/engine/redact-write.ts` `blockedReport` — 새 칸을 0·빈 목록으로)
- Test: `src/core/redact-report.test.ts`(없으면 만든다), `src/app/redact-state.test.ts`·`src/engine/engine-connection.test.ts`(있는 시험에 더함 — 확인하고 쓴다)

**Interfaces:**
- Produces:
  - `redact-limits.ts` 에 더함: `REDACT_DECODE_MAX_BYTES = 128 * 1024 * 1024`(과제 1a 가 이미 넣었으면 그대로), `REDACT_DECODE_RUN_BYTES = 128 * 1024 * 1024`(개정 1 M13), `REDACT_REWRITE_CACHE_BYTES = 64 * 1024 * 1024`, `REDACT_DECODE_MEMO_ENTRIES = 1024`, `REDACT_IMAGE_COPIES_PER_PAGE = 1024`, `REDACT_COPY_SAMPLE_BYTES_PER_PAGE = 256 * 1024 * 1024`, `REDACT_FORM_CALLS_PER_PAGE = 256`, `REDACT_FORM_COPY_BYTES_PER_PAGE = 64 * 1024 * 1024`(같은 스트림은 한 번만 센다), `REDACT_FORM_COPIES_PER_PAGE = 64`(개정 1 M1), `REDACT_INLINE_HEX_MAX_BYTES = 256 * 1024`, `REDACT_CELL_EPS = 1e-6`(주석에 까닭 한 줄씩).
  - `redact-report.ts`:
    ```ts
    export const REDACT_WHOLE_REASONS = ["decode-failed", "unsupported", "too-large", "copy-limit"] as const;
    export type RedactWholeReason = (typeof REDACT_WHOLE_REASONS)[number];
    export const isRedactWholeReason: (v: unknown) => v is RedactWholeReason;
    // RedactCounts 에 더함
    readonly imagesPartial: number;  // 일부 지움(다시 씀 — XObject·인라인)
    readonly imagesWhole: number;    // 통째로 지움(일부만 걸쳤지만 다시 쓸 수 없어 그리기를 지움)
    export interface RedactRewriteFacts { readonly images: number; readonly lossy: number; readonly depthChanged: number; readonly bytesBefore: number; readonly bytesAfter: number; readonly formCopies: number }
    // RedactAreaReport 에 더함
    readonly reasons: readonly RedactBlockReason[];
    // RedactPageReport 에 더함
    readonly rewrite: RedactRewriteFacts;
    readonly whole: Readonly<Record<RedactWholeReason, number>>;
    readonly loaderFailed: boolean; // 이 쪽의 풀기 가운데 풀개 불러오기 실패가 있었다(기억하지 않음 — D4·M8)
    // RedactPlanResult 에 더함
    readonly formObjectsKept: number;
    export function emptyRewrite(): RedactRewriteFacts;
    export function emptyWhole(): Record<RedactWholeReason, number>;
    export function addRewrite(a: RedactRewriteFacts, b: RedactRewriteFacts): RedactRewriteFacts;
    ```
    `REDACT_BLOCK_REASONS` 에 `"form-limit"` 을 더한다(옛 셋은 과제 10 이 뺀다).
  - `redact-state.ts` `COUNT_KEYS` 에 `"imagesPartial"`·`"imagesWhole"`(I10 비교 — D20).
  - `engine-connection.ts`: 보고를 받을 때 `reasons` 의 값마다 `isRedactBlockReason`, `whole` 의 열쇠가 `REDACT_WHOLE_REASONS` 안이고 값이 0 이상 정수, `rewrite`·셈의 값이 0 이상 유한 수인지 거른다(어긋나면 기존 거르기와 같은 오류).

- [ ] **Step 1: 실패 시험** — (1) `emptyCounts()` 에 새 두 칸이 0, `addCounts` 가 더함; (2) `emptyWhole()` 은 네 까닭 모두 0, `addRewrite` 항목별 합; (3) `sameCounts` 가 `imagesPartial` 만 다른 두 셈을 다르다고 봄; (4) 워커 경계: `reasons: ["nope"]`·`whole: { x: 1 }`·`rewrite.bytesAfter: -1` 이 든 응답은 거절, 바른 것은 통과; (5) `isRedactBlockReason("form-limit")` 참.
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현** — 위 꼴. 엔진의 기존 보고 자리(`blockedPlan`·`blockedReport`·`countsOf`·쪽 보고 조립)에 새 칸 기본값(`reasons` 는 `blocked === null ? [] : [blocked]`, `rewrite: emptyRewrite()`, `whole: emptyWhole()`, `formObjectsKept: 0`)을 넣어 B1 동작을 그대로 둔다.
- [ ] **Step 4: 통과 확인** — 시험 + `npm test`·typecheck.
- [ ] **Step 5: 커밋** — 「core: 가리기 보고 꼴과 B2 수치 — 5단계 B2 과제 2」.

---

### Task 3: 엔진 — 인라인 그림의 바이트 자리와 헤더

**먼저 읽는다:** `src/engine/content-tokens.ts` 전체(150–171 `skipInlineImage`, 194–227 `iterateContentOps` — BI 에 자리가 없음), `src/engine/inline-image.ts`(`findEnd` — 반환은 EI 다음 자리), `src/engine/content-lexer.ts`, `src/engine/redact-scan.ts`(43–46 BI), `src/engine/redact-scan-state.ts`(`quad`), `src/engine/redact-scan-res.ts`(`inlineDictNames`), `node_modules/@cantoo/pdf-lib/es/core/parser/PDFObjectParser.js`(`forBytes(bytes, context)`·`parseObject` — 확인하고 쓴다). 그리고 `iterateContentOps(…, { spans: true })` 를 쓰는 모든 곳: `grep -rn "spans: true" src --include=*.ts` — BI 에 새로 실리는 `end`·`start` 를 읽어 동작이 바뀌는 곳이 없는지 하나씩 본다.

**Files:**
- Modify: `src/engine/content-tokens.ts`, `src/engine/redact-scan.ts`, `src/engine/redact-scan-state.ts`(필요하면)
- Create: `src/engine/redact-inline.ts`(이 과제는 헤더 읽기·줄임말 펼침만 — 다시 쓰기 바이트는 과제 5)
- Test: `src/engine/content-tokens.test.ts`(있는 시험에 더함), `src/engine/redact-inline.test.ts`, `src/engine/redact-scan.test.ts`(더함)

**Interfaces:**
- Produces:
  - `ContentOp` 에 `inline?: { readonly headerStart: number; readonly headerEnd: number; readonly dataStart: number; readonly dataEnd: number }`. spans 가 켜지면 BI 는 `start` = `BI` 낱말의 시작, `end` = `EI` 다음, `at = []`, `inline` 을 싣는다(`headerStart` = `BI` 낱말 끝, `headerEnd` = `ID` 낱말 시작, `dataStart` = `ID` 뒤 공백 한 바이트 다음, `dataEnd` = `EI` 낱말 시작). spans 가 꺼지면 지금과 같다.
  - `redact-inline.ts`: `parseInlineHeader(ctx: PDFContext, content: Uint8Array, headerStart: number, headerEnd: number): PDFDict | null`(`<<` + 헤더 + `>>` 를 `PDFObjectParser` 로 읽고 `expandInline` 을 적용, 실패하면 null), `expandInline(ctx: PDFContext, d: PDFDict): PDFDict`(열쇠 `BPC→BitsPerComponent`·`CS→ColorSpace`·`D→Decode`·`DP→DecodeParms`·`F→Filter`·`H→Height`·`IM→ImageMask`·`I→Interpolate`·`W→Width`·`L→Length`; 값 이름 `G→DeviceGray`·`RGB→DeviceRGB`·`CMYK→DeviceCMYK`·`I→Indexed`(배열 첫 원소일 때)·`AHx→ASCIIHexDecode`·`A85→ASCII85Decode`·`LZW→LZWDecode`·`Fl→FlateDecode`·`RL→RunLengthDecode`·`CCF→CCITTFaxDecode`·`DCT→DCTDecode`).
  - `ScanItem` 의 `inline` 갈래를 `{ kind: "inline"; start: number; end: number; header: readonly [number, number]; data: readonly [number, number]; quad: Quad; ctm: Matrix | null }` 로 바꾼다(`at` 은 지움 — 쓰는 곳을 함께 고친다).

- [ ] **Step 1: 실패 시험** — `content-tokens.test.ts` 에:

```ts
test("spans 일 때 BI 는 BI~EI 자리와 헤더·데이터 범위를 싣는다", () => {
  const src = "q BI /W 2 /H 1 /BPC 8 /CS /G ID \x01\x02 EI Q";
  const bytes = new TextEncoder().encode(src);
  const ops = [...iterateContentOps(bytes, { spans: true })];
  const bi = ops.find((o) => o.op === "BI")!;
  assert.equal(src.slice(bi.start!, bi.end!), "BI /W 2 /H 1 /BPC 8 /CS /G ID \x01\x02 EI");
  assert.equal(src.slice(bi.inline!.headerStart, bi.inline!.headerEnd).trim(), "/W 2 /H 1 /BPC 8 /CS /G");
  assert.equal(src.slice(bi.inline!.dataStart, bi.inline!.dataEnd), "\x01\x02 ");
  assert.equal(ops.at(-1)!.op, "Q");
});

test("spans 가 꺼지면 BI 는 지금처럼 자리 없이", () => {
  const ops = [...iterateContentOps(new TextEncoder().encode("BI /W 1 /H 1 /BPC 8 /CS /G ID \x00 EI"))];
  assert.deepEqual(ops[0], { op: "BI", operands: [] });
});
```

`redact-inline.test.ts`: (1) `/W 4 /H 2 /BPC 1 /IM true /D [1 0] /F [/AHx /Fl] /DP << /Predictor 1 >>` → 펼친 사전(`ImageMask true`·`Decode [1 0]`·`Filter [/ASCIIHexDecode /FlateDecode]`); (2) `/CS [/I /RGB 1 <ff000000ff00>]` → `[/Indexed /DeviceRGB 1 <…>]`; (3) `/CS /CS0` 은 이름 그대로; (4) 깨진 헤더(`/W [`) → null. `redact-scan.test.ts`: 연달은 `BI … EI BI … EI` 두 항목의 `start`·`end` 가 서로 다르고 그 범위를 빈 바이트로 바꾸면 둘이 다 사라진다(`iterateContentOps` 로 다시 읽어 BI 0).
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현** — (개정 1 I6, D32) `skipInlineImage` 의 필터 기억을 PDF.js 와 같게 한다: `/F`·`/Filter` 값이 배열이면 **첫** 원소 이름(설치본 `pdf.worker.mjs` 10358행), 줄임말 `DCT`·`DCTDecode` 면 새 `findDctEnd`(설치본 `findDCTDecodeInlineStreamEnd` 10221행~ 을 `src/engine/inline-image-dct.ts` 로 옮기고 머리말에 출처 행을 적는다)로 끝을 찾는다. 시험 더함: 데이터 안에 `EI ` 가 든 DCT 인라인(SOI·APP0·가짜 `EI `·EOI) → BI 범위가 EOI 뒤의 `EI` 까지, `/F [/DCT]` 배열도 같음. 그다음 `skipInlineImage` 가 `{ headerEnd, dataStart, end }` 를 돌려주게 하고(`ID` 를 읽은 직후 `s.tokenStart`·`s.pos`, `findEnd` 반환), 호출 자리에서 BI 낱말 시작(`scanner.tokenStart` — BI 를 읽은 직후 값을 미리 잡아 둔다)과 함께 싣는다. 인터페이스 주석(20–24행)을 실제와 맞게 고친다. `scanPage` 의 인라인 항목을 새 꼴로.
- [ ] **Step 4: 통과 확인** — 시험 + `npm test`(B1 가리기 시험이 인라인 `at` 을 쓰던 곳을 고쳤는지 포함)·typecheck.
- [ ] **Step 5: 커밋** — 「엔진: 인라인 그림의 바이트 자리와 헤더 읽기 — 5단계 B2 과제 3」.

---

### Task 4: core — 영역 → 표본 칸과 채우기

**먼저 읽는다:** `src/core/image-matrix.ts`(`mulM`·행 벡터 규칙·역행렬이 있으면 그 이름 — 없으면 이 과제에서 `invertM` 을 `redact-image-cells.ts` 안에 둔다), `src/core/coords.ts`(`Box`·`Matrix`·`Point`), `src/core/redact-geometry.ts`.

**Files:**
- Create: `src/core/redact-image-cells.ts`, `src/core/redact-image-fill.ts`
- Test: `src/core/redact-image-cells.test.ts`, `src/core/redact-image-fill.test.ts`, `src/engine/redact-image-fill-render.test.ts`(채운 그림을 PDF.js 로 그려 뜻을 확인 — 엔진 시험 폴더에 둔다)

**Interfaces:**
- Produces:
  - `redact-image-cells.ts`: `interface CellRect { readonly c0: number; readonly r0: number; readonly c1: number; readonly r1: number }`(닫힌 열·행 범위), `areaCells(ctm: Matrix, width: number, height: number, area: Box): CellRect | null | "degenerate"`(D6), `cellsKey(cells: readonly CellRect[]): string`(정렬한 `c0.r0.c1.r1` 를 `_` 로 이음).
  - `redact-image-fill.ts`: `type FillTarget = "dark" | "unpainted" | "opaque"`, `fillValue(family: ImageFamily, comps: number, bpc: 1 | 2 | 4 | 8, decode: readonly number[], target: FillTarget): readonly number[]`(D5 — `ImageFamily` 는 이 파일이 core 에 같은 글자 합집합으로 두고 `image-facts.ts` 가 가져다 쓴다), `fillCells(samples: Uint8Array, width: number, comps: number, bpc: 1 | 2 | 4 | 8, cells: readonly CellRect[], value: readonly number[]): void`(제자리), `to8bit(samples16: Uint8Array): Uint8Array`(과제 1a 의 16→8 을 이것으로 바꾼다).

- [ ] **Step 1: 실패 시험** — `redact-image-cells.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { areaCells, cellsKey } from "./redact-image-cells.ts";

// 10×10 표본 그림을 (100,100)~(200,200) 에 그림: cm [100 0 0 100 100 100]
const M = [100, 0, 0, 100, 100, 100] as const;

// 기대값은 D6 식(닫힌 구간)으로 셈한 값이다 — 개정 1 I3, 검토 탐침 cells.mjs 로 확인
test("왼쪽 아래 사분면 영역 → 경계 x=150·y=150 에 닿는 칸까지: 열 0~5, 행 4~9(첫 행이 위)", () => {
  assert.deepEqual(areaCells(M, 10, 10, [100, 100, 150, 150]), { c0: 0, r0: 4, c1: 5, r1: 9 });
});

test("ε 의 뜻: 경계를 넘으면 그 칸까지, 경계 안이면 거기까지", () => {
  assert.deepEqual(areaCells(M, 10, 10, [100, 100, 150.000001, 150]), { c0: 0, r0: 4, c1: 5, r1: 9 });
  assert.deepEqual(areaCells(M, 10, 10, [100, 100, 149.99, 150]), { c0: 0, r0: 4, c1: 4, r1: 9 });
});

test("칸 안쪽에서 시작한 영역도 그 칸부터(floor — round 면 1 이 된다, 변이 R22)", () => {
  assert.deepEqual(areaCells(M, 10, 10, [105.6, 100, 149.99, 150]), { c0: 0, r0: 4, c1: 4, r1: 9 });
});

test("그림 밖으로 넘친 영역은 그림 안으로 자르고, 겹치지 않으면 null", () => {
  assert.deepEqual(areaCells(M, 10, 10, [0, 0, 120, 120]), { c0: 0, r0: 7, c1: 2, r1: 9 });
  assert.equal(areaCells(M, 10, 10, [300, 300, 310, 310]), null);
});

test("뒤집힌 그림(cm [100 0 0 -100 100 200])은 행이 거꾸로", () => {
  assert.deepEqual(areaCells([100, 0, 0, -100, 100, 200], 10, 10, [100, 100, 150, 150]), { c0: 0, r0: 0, c1: 5, r1: 5 });
});

test("90° 돌린 그림(cm [0 100 -100 0 200 100])", () => {
  // 그림 공간 u 축이 사용자 +y, v 축이 사용자 −x. 경계에 닿는 칸까지(닫힌 구간)
  assert.deepEqual(areaCells([0, 100, -100, 0, 200, 100], 10, 10, [100, 100, 150, 150]), { c0: 0, r0: 0, c1: 5, r1: 5 });
});

test("넓이 0 행렬은 degenerate, 칸 열쇠는 차례와 무관", () => {
  assert.equal(areaCells([0, 0, 0, 0, 5, 5], 10, 10, [0, 0, 10, 10]), "degenerate");
  assert.equal(cellsKey([{ c0: 5, r0: 0, c1: 6, r1: 1 }, { c0: 0, r0: 0, c1: 1, r1: 1 }]), cellsKey([{ c0: 0, r0: 0, c1: 1, r1: 1 }, { c0: 5, r0: 0, c1: 6, r1: 1 }]));
});
```

(모든 기대값은 D6 식을 그대로 옮긴 탐침으로 셈했다 — 2026-12-28 계획 개정 때 실행 확인.)

`redact-image-fill.test.ts`: (1) `fillValue("gray", 1, 8, [0, 1], "dark")` → `[0]`, `[1, 0]` 이면 `[255]`; (2) cmyk dark → `[0, 0, 0, 255]`; (3) indexed 4비트 decode `[0, 15]` → `[0]`; (4) separation dark → `[255]`; (5) stencil unpainted decode `[0, 1]` → `[1]`, `[1, 0]` → `[0]`; (6) opaque(SMask) 8비트 → `[255]`; (7) lab dark decode `[0, 100, -128, 127, -128, 127]` → `[0, 128, 128]`(a·b 0 을 범위 안 날값으로 — 반올림 규칙을 주석에); (8) `fillCells` 1비트 10×2 그림 열 3~5 행 1 → 둘째 행의 비트 3·4·5 만 바뀌고 행 끝 채움 비트·다른 비트 그대로; (9) 4비트 3성분·2비트 1성분에서도 같은 단언; (10) `to8bit` 위 바이트.

`redact-image-fill-render.test.ts`(PDF.js 로 뜻 확인 — D5 의 스텐실 확인): 흰 쪽에 빨강 채움색으로 4×4 `/ImageMask` 그림(모두 칠함 = 날값 0)을 그리되 `fillCells` 로 왼쪽 두 열을 `unpainted` 값으로 채운 것 → 왼쪽 절반 화소가 흰색, 오른쪽이 빨강. `/Decode [1 0]` 판도 같은 결과. 명시적 `/Mask` 스트림(4×4 1비트) 아래 파랑 RGB 그림에서 마스크 왼쪽 두 열을 `unpainted` 로 → 왼쪽 흰색. `/SMask`(4×4 회색 0 = 투명)를 `opaque` 로 채운 칸 → 그 칸이 그림 색.
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현** — `areaCells`: 역행렬(넓이 0 이면 `"degenerate"`) → 영역 네 꼭짓점을 그림 공간으로 → 경계 상자 → [0,1] 와 겹치지 않으면 null → D6 식. `fillCells`: 행마다 바이트 너비 `ceil(width·comps·bpc/8)`, 칸 범위의 각 화소·성분 비트 자리를 셈해 값으로 덮는다(8비트는 바로 대입). 명시적 마스크의 뜻이 시험과 다르면 표준 8.9.6.3 을 다시 읽고 D5 를 고치도록 조정자에게 알린다.
- [ ] **Step 4: 통과 확인** — 세 시험 + `npm test`·typecheck.
- [ ] **Step 5: 커밋** — 「core: 영역의 표본 칸과 채움 값 — 5단계 B2 과제 4」.

---

### Task 5: 엔진 — 다시 쓴 그림 만들기·인라인 다시 쓰기·세션 기억

**먼저 읽는다:** 과제 1a·3·4 의 산출, `node_modules/@cantoo/pdf-lib/es/core/PDFContext.js`(`flateStream` 194행·`register`·`obj`), `src/engine/image-prep.ts`(`ImagePrepCache` — LRU·바이트 상한 꼴), `src/engine/session.ts`(`Held`·`newHeld`·`clear`·`SessionOptions`), `src/engine/worker.ts`.

**Files:**
- Create: `src/engine/redact-image-store.ts`, `src/engine/redact-image-rewrite.ts`(XObject 사본 만들기 — 50줄 넘으면 마스크 부분을 `redact-image-masks.ts` 로)
- Modify: `src/engine/redact-inline.ts`(다시 쓴 인라인 바이트), `src/engine/session.ts`(`Held.redactImages`·`SessionOptions.decoders`·`clear`), `src/engine/worker.ts`(`decoders: { wasmUrl: new URL(PDFJS_ASSET_URLS.wasmUrl, ctx.location.href).href, useWasm: true }`), 세션을 만드는 시험 도움(`redact-docs.ts` `redactSession` 등 — 기본 `NODE_DECODER_ENV`)
- Test: `src/engine/redact-image-rewrite.test.ts`, `src/engine/redact-image-store.test.ts`, `src/engine/redact-inline.test.ts`(더함)

**Interfaces:**
- Produces:
  - `redact-image-store.ts`:
    ```ts
    export type ImageOutcome =
      | { readonly ok: true; readonly lossy: boolean; readonly depthChanged: boolean; readonly bytesBefore: number }
      | { readonly ok: false; readonly reason: RedactWholeReason };
    export interface RewrittenBytes { readonly flate: Uint8Array; readonly bpc: 1 | 2 | 4 | 8; readonly comps: number; readonly colorSpaceNeeded: "DeviceGray" | "DeviceRGB" | "DeviceCMYK" | null }
    export class RedactImageStore {
      constructor(env: DecoderEnv | null);        // null = 세션에 풀개 환경이 없음(시험 세션) — 풀기가 필요해지면 internal(개정 1 보충 N5)
      readonly env: DecoderEnv | null;
      outcome(key: string): ImageOutcome | undefined;
      remember(key: string, o: ImageOutcome): void;          // 항목 상한 REDACT_DECODE_MEMO_ENTRIES(오래된 것부터 버림)
      rewritten(key: string): RewrittenBytes | undefined;
      keep(key: string, r: RewrittenBytes): void;            // REDACT_REWRITE_CACHE_BYTES LRU(하나가 상한보다 크면 넣지 않음)
      clear(): void;
    }
    export async function contentKey(raw: Uint8Array, facts: ImageFacts, globals: Uint8Array | null): Promise<string>; // crypto.subtle SHA-256
    export class SampleCache { constructor(limit: number); get(key: string): DecodedImage | undefined; put(key: string, d: DecodedImage): void }
    ```
  - `redact-image-rewrite.ts`: `rewriteSamples(d: DecodedImage, cells: readonly CellRect[], target: FillTarget): Uint8Array`(표본 사본에 채움 — 원래 것은 건드리지 않음), `writeRewrittenImage(ctx: PDFContext, original: PDFDict, bytes: RewrittenBytes, masks: { readonly smask: PDFRef | null; readonly mask: PDFRef | null }): PDFRef`(D7 — 사전 사본에서 빼는 열쇠, 색 공간 명시, 이미 압축된 `bytes.flate` 를 다시 압축하지 않고 새 객체로 싣는다(아래); 마스크 자리는 넘긴 사본 ref).
    - Flate: 기억에 담는 것이 이미 압축된 바이트이므로 `ctx.stream(flate, { Filter: "FlateDecode" })` 로 싣고(이미 압축된 바이트를 싣는 선례 `image-prep.ts` 54행), 압축은 `ctx.flateStream` 으로 한 번 만든 스트림의 `contents` 를 꺼내 기억한다(`fflate` 직접 import 금지 — GC3).
  - `redact-inline.ts` 에 더함: `inlineRewriteBytes(content: Uint8Array, item: Extract<ScanItem, { kind: "inline" }>, d: DecodedImage, filled: Uint8Array): Uint8Array | "too-large"`(D11 — 헤더는 허용 목록으로 새로 쓴다: 원문 헤더를 낱말로 읽어 `/W`·`/Width`·`/H`·`/Height`·`/CS`·`/ColorSpace`·`/D`·`/Decode`·`/IM`·`/ImageMask`·`/I`·`/Interpolate`·`/Intent` 열쇠와 그 값 토큰만 원문 그대로 옮기고, `/BPC <출력 깊이>` 와 `/F /AHx` 를 붙인 `BI … ID ` + 16진(대문자, 64자마다 줄바꿈) + `>` + `\nEI`).

- [ ] **Step 1: 실패 시험** — `redact-image-rewrite.test.ts`: (1) 4×4 8비트 회색 Flate 그림(표본 0..15)을 칸 `{0,0,1,1}` 로 dark 채움 → 새 객체를 `decodePDFRawStream` 으로 풀면 그 네 칸만 0, 나머지 원래 값; 사전에 `Filter /FlateDecode`·`ColorSpace /DeviceGray`·`BitsPerComponent 8`, `Alternates`·`Metadata`·`OPI`·`DecodeParms` 없음; (2) 원래 사전에 `/SMask` 가 있으면 넘긴 사본 ref 를 가리키고 원래 ref 를 가리키지 않음; (3) JPX 에서 온 `colorSpaceNeeded: "DeviceRGB"` 이면 색 공간을 그것으로; (4) 원래 사전 객체는 바뀌지 않음(같은 키·값). `redact-inline.test.ts`: (5) 2×1 8비트 RGB 인라인 `BI /W 2 /H 1 /BPC 8 /CS /RGB ID <6바이트> EI` 를 왼쪽 칸 dark 채움 → `BI /W 2 /H 1 /BPC 8 /CS /RGB /F /AHx ID 000000…>\nEI`; 그 결과를 `iterateContentOps` 로 다시 읽으면 BI 하나와 그 뒤 연산자가 그대로; PDF.js `rasterPage` 로 그려 왼쪽 화소 검정; (6) **가짜 끝 표지 없음** — 표본 바이트가 `0x45 0x49 0x20`("EI ")을 여럿 담은 인라인을 다시 쓰면 결과 데이터 범위에 `EI` 가 없다(16진만); (7) 16진이 상한을 넘으면 `"too-large"`. `redact-image-store.test.ts`: (8) 같은 날바이트·다른 `Decode` 는 다른 열쇠; (9) `keep` 의 LRU — 상한을 넘기면 가장 오래 안 쓴 것부터; (10) `remember` 는 실패 결과도 담고 `clear` 가 비움; (11) 세션 `clear(held)` 가 기억을 비움.
시험 더함(개정 1 M6·M8): (12) 헤더에 모르는 열쇠 `/Foo (비밀)` 이 든 인라인을 다시 쓰면 결과 헤더에 `Foo`·`비밀` 이 없다; (13) 풀개 불러오기 실패(시험용으로 `loadCodecs` 가 던지게 한 환경)는 그 요청에서 `decode-failed` 로 셈되지만 `outcome()` 에 남지 않고, 다음 요청에서 다시 불러온다.
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현.** 세션: `Held` 에 `redactImages: RedactImageStore`. `SessionOptions.decoders?: DecoderEnv` 는 **선택 인자**다(개정 1 I14 — `createSession(` 을 직접 부르는 시험 파일 15개를 모두 고치지 않게). 워커(`worker.ts`)는 늘 넘기고, 가리기 시험 도움(`redact-docs.ts` `redactSession`)과 풀기 길을 밟는 `src/engine/redact-requests.test.ts` 는 `NODE_DECODER_ENV` 를 넘긴다(`grep -rn "createSession(" src --include=*.test.ts` 로 목록을 보고, 그림 다시 쓰기 길을 밟는 파일만 고친다). `decoders` 가 없는 세션에서 풀기가 필요해지면 `EngineError("internal", "그림 풀개 환경이 없습니다")` — 조용히 통째로 지우지 않는다. 풀개 불러오기 실패는 `ImageOutcome` 으로 기억하지 않는다(D4).
- [ ] **Step 4: 통과 확인** — 시험 + `npm test`·typecheck.
- [ ] **Step 5: 커밋** — 「엔진: 다시 쓴 그림·인라인 그림 만들기와 세션 기억 — 5단계 B2 과제 5」.

---

### Task 6a: 엔진 — 그림 판정의 두 걸음(훑기 → 책 → 계획)

**먼저 읽는다:** `src/engine/redact-page.ts` 전체, `src/engine/redact-page-judge.ts` 전체(`pickImages` 51–62·`checkOpaque` 65–68·`judgeArea`), `src/engine/redact-scan-ops.ts`(`drawXObject` 62–68), `src/engine/redact-scan-res.ts`(`xobject(name)` — ref 를 싣게 고침), `src/engine/redact-scan-state.ts`(`gfx.ctm`·`quad`).

**Files:**
- Create: `src/engine/redact-survey.ts`, `src/engine/redact-image-plan.ts`
- Modify: `src/engine/redact-page.ts`(시그니처 `planPageRedaction(input, book)`·`redactNeeds`), `src/engine/redact-page-judge.ts`(그림은 막지 않고 갈래만 — D21 의 모든 까닭 모으기도 여기서), `src/engine/redact-scan-ops.ts`·`redact-scan-res.ts`·`redact-scan.ts`(`image` 항목에 `ctm`·`nameAt`·`ref`)
- Test: `src/engine/redact-image-plan.test.ts`, `src/engine/redact-page.test.ts`(B1 시험은 `mode` 기본 `"b1"` 으로 그대로 두고, 새 모드 시험을 더함 — D34)

**Interfaces:**
- Consumes: `areaCells`(과제 4), `ImageOutcome`(과제 5), 인라인 항목(과제 3).
- Produces:
  - `ScanItem` `image` 갈래: `{ kind: "image"; start; end; name; nameAt: readonly [number, number]; ref: PDFRef | null; quad; ctm: Matrix | null }`.
  - `redact-image-plan.ts`:
    ```ts
    export type ImageSource = { readonly kind: "xobject"; readonly ref: PDFRef } | { readonly kind: "inline"; readonly target: number; readonly call: number; readonly start: number };
    export const sourceKey: (s: ImageSource) => string; // "x12.0" / "i{target}.{call}.{start}" — 개정 1 I4(D31)
    export interface ImageNeed { readonly source: ImageSource }
    export type DecodeBook = ReadonlyMap<string, ImageOutcome>;
    export type DrawVerdict =
      | { readonly kind: "remove" }                                       // 다 덮음, 또는 3단계 새 그림
      | { readonly kind: "rewrite"; readonly source: ImageSource; readonly areas: readonly Box[] } // 일부 — 다시 씀(영역들은 막히지 않은 것만)
      | { readonly kind: "whole"; readonly reason: RedactWholeReason };   // 일부지만 다시 쓸 수 없음
    export interface DrawPlace { readonly target: number; readonly call: number; readonly ownStart: number }
    export function imageNeedsOf(items: readonly ScanItem[], areas: readonly Box[], place: DrawPlace): ImageNeed[];
    export function judgeDraws(items: readonly ScanItem[], open: readonly { id: number; rect: Box }[], place: DrawPlace, book: DecodeBook, images: RedactImageMode, budget: CopyBudget): ReadonlyMap<number /* 항목 색인 */, DrawVerdict>;
    export type RedactImageMode = "b1" | "rewrite-xobject" | "rewrite"; // D34 — B1 모드는 책이 아니라 이 값으로만 정한다(개정 1 보충 N1)
    export class CopyBudget { constructor(copies: number, sampleBytes: number); take(bytes: number): boolean } // D9 — 내용 차례로 부른다
    ```
    `judgeDraws` 규칙: 그리기마다 막히지 않은 영역들과 견줘 — 어느 하나가 다 덮으면 remove; 걸치기만 하면 3단계 새 그림은 remove(`newImages`), 원래 그림은 출처의 책 결과(없으면 `EngineError("internal")`)가 실패면 whole(까닭), 성공이면 `areaCells` 가 `"degenerate"` 면 whole(unsupported), 예산이 모자라면 whole(copy-limit), 아니면 rewrite. ref 없는 XObject(직접 스트림)는 whole(unsupported). CTM 을 모르는(`ctm: null`) 그리기는 whole(unsupported)(D35). 인라인은 rewrite 를 정하기 전에 헤더의 W·H·출력 깊이로 16진 크기를 셈해 `REDACT_INLINE_HEX_MAX_BYTES` 를 넘으면 whole(too-large) — 셈이 계획에서 정해지게. `images === "b1"`(D34 의 B1 모드)이면 일부 걸친 원래 그림(XObject·인라인)은 책을 보지 않고 그 영역에 `image-partial`(인라인은 `inline-image`)을 돌려준다 — B1 과 같은 동작. `images === "rewrite-xobject"` 면 XObject 는 위 규칙대로, 인라인 일부는 아직 `inline-image` 로 막는다. `"rewrite"` 면 둘 다 위 규칙대로.
  - `RedactPageInput` 에 `mode?: { readonly images: RedactImageMode; readonly forms: "b1" | "copy" }`(D34 — **선택 인자**, 없으면 `{ images: "b1", forms: "b1" }`. 읽는 곳은 모두 `modeOf(input)` 를 거친다 — `redact-page.ts` 의 export 함수)와 `target: number`(쓰기 대상 차례 — 인라인 출처 열쇠)를 더한다.
  - `redact-survey.ts`: `surveyPage(input: RedactPageInput): PageSurvey | { blocked: RedactBlockReason }`(B1 `planPageRedaction` 앞부분 — 글자 읽기·훑기·글자 고르기·쪽 막음), `redactNeeds(input: RedactPageInput): readonly ImageNeed[]`(쪽이 막히면 빈 목록 — 계획도 막으므로 풀 필요가 없다; 영역 막힘과 상관없이 일부 걸친 원래 그림을 모두 낸다 — D3).
  - `redact-page.ts`: `planPageRedaction(input: RedactPageInput, book: DecodeBook): RedactPagePlan`. `RedactPagePlan` 에 더함: `rewrites: readonly ImageRewrite[]` where `ImageRewrite = { readonly item: number; readonly source: ImageSource; readonly nameAt: readonly [number, number] | null /* XObject */; readonly inline: readonly [number, number] | null /* BI~EI */; readonly ctm: Matrix; readonly areas: readonly Box[] }`, `whole: Readonly<Record<RedactWholeReason, number>>`. 통째로 지움은 B1 의 그리기 지움과 같은 빈 바이트 패치(인라인은 BI~EI 를 빈 바이트로). 셈: `images`(다 덮어 지움 — 인라인 포함), `imagesPartial`(rewrite), `imagesWhole`(whole), `newImages`. 대체 글(`touchedRanges`)은 다시 쓴·통째로 지운 그리기의 바이트도 넣는다(그림을 감싼 `/Alt` 도 지운다 — 고친 그림, 스펙 6.1-5).
  - 영역 판정(D21): `judgeArea` 를 "모든 까닭 모으기"로 바꿔 `{ reasons: RedactBlockReason[]; work: AreaWork | null }` 을 낸다(`reasons` 가 비면 work). 보고의 `blocked = reasons[0] ?? null`, `reasons`.

- [ ] **Step 1: 실패 시험** — `redact-image-plan.test.ts`(훑은 항목을 손으로 만들어): (1) 다 덮음 → remove; (2) 일부·책 성공 → rewrite(영역 그대로); (3) 일부·책 실패 decode-failed → whole; (4) 일부·책에 없음 → `EngineError` internal; (5) 영역 A 는 다 덮고 B 는 일부 → remove; (6) 3단계 새 그림 일부 → remove; (7) 예산 2 에 일부 그리기 셋 → 앞의 둘 rewrite, 셋째 whole(copy-limit); (8) ref null → whole(unsupported); (9) `imageNeedsOf` 가 같은 ref 를 두 번 그려도 한 번, 인라인은 `target`·`call`·`start` 로 — 다른 쪽(target 0·1)의 같은 자리(start 345) 인라인 둘은 열쇠 둘; (16) `ctm: null` 그리기 일부 → whole(unsupported); (17) 16진이 상한을 넘는 인라인 일부 → whole(too-large); (18) `images: "b1"` 이면 일부 걸친 원래 그림 → 영역 `image-partial`, 인라인 → `inline-image`(B1 과 같음 — 책은 비어 있어도 internal 아님); (19) `images: "rewrite-xobject"` 면 XObject 일부는 rewrite, 인라인 일부는 `inline-image`. `redact-page.test.ts`(합성 쪽): (10)~(12) 는 **새 시험**이다(B1 시험은 고치지 않는다 — `mode.images: "rewrite"` 를 넘겨 부른다): (10) 그림에 반만 걸친 영역 + 책 성공 → 막히지 않고 `imagesPartial: 1`·`rewrites` 하나, 그 영역의 글자도 빠짐; (11) 같은 쪽·책 실패 → `imagesWhole: 1`·`whole["decode-failed"]: 1`·그 `Do` 가 빈 바이트 패치; (12) 인라인 다 덮음 → BI~EI 빈 패치·`images: 1`, 인라인 일부 → `rewrites[0].inline` 이 그 범위; (13) 영역 하나가 `pattern`·`glyph-zero-size` 둘에 걸림 → `reasons` 가 둘 다, `blocked` 는 판정 차례의 첫 것; (14) **같은 함수** — `redactNeeds` 가 낸 출처를 모두 넣은 책으로 계획하면 internal 없이 끝남; (15) `/Subtype` 없는 XObject 는 여전히 `form`.
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현** — `planPageRedaction` 앞부분을 `surveyPage` 로 옮겨 두 함수가 같은 코드를 부르게 한다. `pickImages` 는 그림 갈래를 정하지 않고 "이 영역이 다 덮음/걸침" 색인만 내고, 갈래는 영역들을 다 판정한 뒤 `judgeDraws` 가 막히지 않은 영역의 합으로 정한다. `checkOpaque` 의 인라인 막음은 지운다. 50줄 넘는 곳은 나눈다.
- [ ] **Step 4: 통과 확인** — 시험 + `npm test`·typecheck. (개정 1 I14 — D34: 이 과제의 `writeRedactions` 는 `mode` 를 넘기지 않고(기본 `{ images: "b1", forms: "b1" }`) 빈 책(`new Map()`)으로 부른다 — 훑기·풀기 걸음은 6b 가 넣는다. 그래서 `rewrites` 가 나올 수 없고, 일부 걸친 그림을 `image-partial` 로 기대하는 기존 시험 — `src/engine/redact-requests.test.ts` 19·64행, `redact-page.test.ts` 의 B1 시험 — 이 고치지 않고 그대로 통과해야 한다. (10)~(12) 의 새 시험만 `mode.images: "rewrite"` 와 손으로 만든 책으로 계획 함수를 직접 부른다.)
- [ ] **Step 5: 커밋** — 「엔진: 그림 판정의 두 걸음 — 일부 지움·통째로 지움 판정 — 5단계 B2 과제 6a」.

---

### Task 6b: 엔진 — 풀기 걸음·XObject 다시 쓰기·진행 단위(그림 모드 켜기)

**먼저 읽는다:** `src/engine/redact-write.ts` 전체, `src/engine/redact-cleanup.ts`(그림 이름 첫 걸음·대체 판 빼기), `src/engine/image-edit-write.ts`(`attachImages` 102–115 — 쪽 자원 사본에 이름 걸기), `src/engine/page-append.ts`(`PageNames`), `src/engine/build.ts`(`objectsThenRedact`·`RedactOptions`·`rewritePipeline`), `src/engine/redact-requests.ts`, `src/engine/redact-requests.test.ts`(19·64행 — 이 과제가 기대를 바꾼다), `src/engine/image-edit-cleanup.ts`(`dropGoneImages`·`keptCount`), `src/engine/session.ts`(`turn.check`).

**Files:**
- Create: `src/engine/redact-image-decode.ts`, `src/engine/redact-image-write.ts`
- Modify: `src/engine/redact-write.ts`(쪽 훑기 먼저 → 풀기 → 계획 → 쓰기, `deps` 에 `images: RedactImageStore`, `mode.images: "rewrite-xobject"` 로 켬 — D34, `"rewrite"` 는 6c), `src/engine/build.ts`(`RedactOptions.onTotal`·`onPhase`, `objectsThenRedact` 가 `held.redactImages` 를 넘김 — `rewritePipeline` 인자에 `images?: RedactImageStore` 더함), `src/engine/redact-requests.ts`(진행 단위 — D23), `src/engine/redact-cleanup.ts`(다시 쓴 원래 그림도 `removedImageNames`·대체 판 빼기 대상 — M8 of B1), `src/engine/redact-requests.test.ts`(시험 (1) 의 반 걸친 영역 기대를 `image-partial` 막힘에서 `imagesPartial: 1`·막힘 없음으로 — 같은 상태의 내려받기 셈과 같음은 그대로 단언)
- Test: `src/engine/build-redact-image.test.ts`(새), `src/engine/redact-requests.test.ts`(고침·더함)

**Interfaces:**
- Consumes: 과제 5 `RedactImageStore`·`writeRewrittenImage`·`inlineRewriteBytes`·`rewriteSamples`, 과제 6a `redactNeeds`·`planPageRedaction(input, book)`.
- Produces:
  - `redact-image-decode.ts`:
    ```ts
    export interface ResolvedImage { readonly raw: Uint8Array; readonly dict: PDFDict; readonly colorSpaces?: PDFDict; readonly globals: Uint8Array | null }
    export type ImageResolve = (s: ImageSource) => ResolvedImage | null; // 마스크 ref 도 받는다: (ref: PDFRef) 판은 resolveRef
    export function decodeNeeds(ctx: PDFContext, needs: readonly ImageNeed[], resolve: ImageResolve, store: RedactImageStore, samples: SampleCache, step: () => Promise<void>): Promise<DecodeBook>;
    ```
    출처마다: 사실 → 그림 열쇠·마스크 열쇠 → 결과 열쇠(D4) → 기억에 있으면 그것, 없으면 그림과 마스크를 `decodeImage` 로 풀어(하나라도 실패면 그 출처의 결과를 실패로) 결과를 기억하고 표본은 `samples` 에. 출처 하나 끝날 때 `step()`(그 안에서 `turn.check` — 취소).
  - `redact-image-write.ts`:
    ```ts
    export interface ImageWriteDeps { readonly store: RedactImageStore; readonly samples: SampleCache; readonly resolve: ImageResolve }
    export function writeImageRewrites(ctx: PDFContext, owner: { readonly resources: PDFDict /* 쪽(또는 폼) 자원 사본 */ }, rewrites: readonly ImageRewrite[], deps: ImageWriteDeps): Promise<{ readonly patches: readonly Patch[]; readonly facts: RedactRewriteFacts; readonly swaps: readonly { from: PDFRef; to: PDFRef }[] }>;
    ```
    그리기마다 칸 셈(그림은 그림 크기, 마스크는 **마스크 크기**로 — I5) → 다시 쓴 결과 열쇠 → 없으면 표본(밀려났으면 다시 풀기) 사본 채우기·Flate·기억, 사본은 바로 놓음(M13) → 같은 열쇠는 한 객체 → XObject 는 `PageNames` 새 이름(앞 글자 `RdI`)을 자원 사본 `/XObject` 에 걸고 `nameAt` 을 `/새이름` 으로 패치. 인라인 갈래는 과제 6c 가 더한다(이 과제에서 인라인 rewrite 가 오면 internal — 이 과제의 `writeRedactions` 가 넘기는 `mode.images: "rewrite-xobject"` 에서 `judgeDraws` 는 인라인 일부를 `inline-image` 로 막으므로 인라인 rewrite 가 오지 않는다. 6c 가 `"rewrite"` 로 켠다).
  - `RedactOptions.onTotal?: (total: number) => void | Promise<void>`, `RedactOptions.onPhase?: (phase: "survey") => void | Promise<void>`. `writeRedactions(pdf, targets, mode, deps: { loadCMap; images: RedactImageStore }, progress?, onTotal?, onPhase?)` — `onPhase("survey")` 뒤 모든 대상의 `redactNeeds` 를 먼저 모아(출처 열쇠로 중복 없이, 쪽마다 `turn.check`) `onTotal(1 + targets.length + needs.length)` 를 부르고, 풀기 단위·쪽 단위가 끝날 때마다 `progress(끝낸 단위 수)`.
  - `redact-plan` 진행: 시작 `{ next: 0, total: 0, phase: "open" }`, `onPhase` 에서 `{ next: 0, total: 0, phase: "survey" }`, `onTotal` 에서 `{ next: 1, total, phase: "work" }`, 그 뒤 `next = 1 + done`(D23).

- [ ] **Step 1: 실패 시험** — `build-redact-image.test.ts`(합성 문서로 `buildDocument` 끝까지 — 그림은 Flate 8비트 회색 8×8 표본 `x+8y` 와 과제 1a 의 JPX·CCITT·DCT 픽스처):
  1. 그림 왼쪽 절반 영역 적용 → 결과 쪽 자원의 새 이름 그림을 풀면 영역 칸 = 채움 값, 나머지 = 원래 표본(Flate 는 같은 값); 원래 그림 스트림이 결과에 **없다**(`appearsAnywhere` 로 원래 날바이트 — 양성 대조: 가리기 없는 저장에는 있다); 그 쪽 내용의 `Do` 가 새 이름; 화소: 영역 안 검정, 그림 상자 밖 화소 불변(`rasterPage`·`diffPixels` — 그림 상자를 뺀 곳).
  2. 다른 쪽도 같은 그림을 그림 → 그 쪽은 원래 이름·원래 그림 그대로(화소 불변), 원래 스트림은 결과에 **남고** `imageObjectsKept: 1`.
  3. 같은 쪽에서 같은 그림을 두 번 그리고 하나만 일부 걸침 → 다른 하나는 원래 이름, 원래 그림 남음.
  4. JPX·CCITT·DCT 그림의 일부 → 다시 쓴 그림이 Flate·8비트(CCITT 는 1비트)이고 영역 칸이 채움 값, 보고 `rewrite.lossy`(DCT·JPX 1)·`depthChanged`(JPX 원래 깊이가 8 이 아니면)·`bytesBefore`·`bytesAfter` 가 실제 스트림 길이 합.
  5. `/SMask` 가 있는 8×8 그림, SMask 는 **16×16**(해상도 2배 — I5) → 새 그림의 `/SMask` 가 새 객체이고 SMask 자신의 크기로 셈한 영역 칸이 255(그림 크기로 셈하면 절반만 채워져 FAIL — 변이 R36), 원래 SMask 스트림은 다른 그리기가 없으면 결과에 없음.
  6. 깨진 DCT(`BROKEN_JPEG`) 그림의 일부 → 그리기가 통째로 없어지고 `imagesWhole: 1`·`whole["decode-failed"]: 1`, 원래 스트림이 결과에 없음.
  7. **확인 창 셈 = 내려받기 셈**: 1·4·6 의 상태로 `redact-plan`(report) 결과의 영역 셈·쪽 `rewrite`·`whole` 이 `buildDocument` 알림의 것과 같다.
  12. 적용된 영역이 있지만 그림과 무관한 쪽 → 결과 바이트가 B1 과 같은 길(이 과제 전과 후의 결과를 견줌 — GC16-③: 같은 상태로 과제 6a 커밋의 결과 바이트를 시험 픽스처로 남겨 두지 말고, 그림이 없는 쪽의 내용 스트림·자원 사전이 B1 시험의 기대와 같음을 단언).
  13. 같은 세션에서 두 번째 계획은 풀개를 부르지 않는다(`RedactImageStore` 기억 — `codecCalls()` 로 본다).
  14. `/Decode [1 0]` 인 회색 그림의 일부 → 다시 쓴 사전에 `/Decode [1 0]` 이 그대로 있고, 영역 밖 화소가 가리기 없는 저장과 같다(변이 R40).
  15. 16비트 Flate RGB 그림의 일부 → 다시 쓴 그림이 8비트(위 바이트), `rewrite.depthChanged: 1`(M5 — JPX 픽스처는 모두 8비트라 4 만으로는 공허하다).
  16. 같은 날바이트 그림 둘이 서로 다른 SMask 를 가지고 하나의 SMask 는 깨짐 → 하나는 rewrite(`imagesPartial`), 하나는 whole(`decode-failed`) — 결과 열쇠에 마스크가 들어 결과를 나눠 쓰지 않는다(I5).
  `redact-requests.test.ts`: (1) 의 기대를 바꿈(막힘 없음·`imagesPartial: 1`·셈이 내려받기 셈과 같음); 진행이 `phase` open → survey → work 차례이고 `next` 가 줄지 않고 0 → 1 → … → N, N = 1 + 쪽 수 + 풀 그림 수; 풀기 걸음 사이 그만두기가 `cancelled` 로 끝나고 다음 요청 정상.
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현** — `writeRedactions`: (1) 대상마다 내용·자원 보기를 읽어 `redactNeeds`(막히면 빈) → 모든 필요를 출처 열쇠로 모음 → `onTotal`; (2) `decodeNeeds`(출처마다 `progress`); (3) 쪽마다 `planPageRedaction(input, book)`(`mode.images: "rewrite-xobject"`) → `writeImageRewrites`(쪽 자원 사본은 `attachImages` 가 만드는 사본과 같은 규칙 — 쪽 `/Resources` 가 공유면 사본) → 패치 합쳐 `paint` → 정리; (4) 모든 쪽 뒤 `dropGoneImages`(다시 쓴 원래 이름도 gone 후보). 쪽 하나 쓰기는 `redact-write-page.ts` 로 나눈다(50줄). 풀개 불러오기 실패로 decode-failed 가 된 출처를 그리는 쪽은 보고의 `loaderFailed: true`(M8 — 시험 하나: 불러오기가 던지는 환경에서 `loaderFailed`·`whole["decode-failed"]`).
- [ ] **Step 4: 통과 확인** — 시험 + `npm test`·typecheck. 미리보기 두 길은 아직 이 과제의 길을 같은 `deps` 로 타지만(`rewritePipeline`·`redactCopy` 가 `held.redactImages` 를 넘기는 것은 이 과제에서 한다 — 넘기지 않으면 internal), 미리보기 시험은 6c 가 더한다.
- [ ] **Step 5: 커밋** — 「엔진: 그림 풀기 걸음과 XObject 다시 쓰기·진행 단위 — 5단계 B2 과제 6b」.

---

### Task 6c: 엔진 — 인라인 다시 쓰기·OBJR·미리보기 두 길·암호

**먼저 읽는다:** 과제 6b 산출, `src/engine/page-preview.ts`(`redactCopy` 105–111), `src/engine/build-structure-walk.ts`(OBJR 처리 — B1 I4), `src/engine/build-dependents.ts`, `src/engine/preview-redact.test.ts`, `src/engine/test-support/struct-docs.ts`(OBJR 을 만드는 도움이 있는지 — 확인하고 쓴다).

**Files:**
- Create: `src/engine/build-structure-swaps.ts`(이 과제는 OBJR `/Obj` 만 — MCR 은 과제 8c)
- Modify: `src/engine/redact-image-write.ts`(인라인 갈래 — BI~EI 를 `inlineRewriteBytes` 로 패치), `src/engine/redact-page.ts`·`redact-image-plan.ts`(고칠 것이 없으면 그대로 — `"rewrite"` 갈래는 6a 가 이미 판정한다. `RedactImageMode` 의 세 값은 과제 10 이 스위치와 함께 지운다), `src/engine/redact-write.ts`(`"rewrite"` 로 켬), `src/engine/page-preview.ts`(copy 길 deps 확인), `src/engine/build-structure-walk.ts`·`build-dependents.ts`(OBJR 바꾸기 연결)
- Test: `src/engine/build-redact-image.test.ts`(더함), `src/engine/preview-redact.test.ts`(더함)

**Interfaces:**
- Produces: `build-structure-swaps.ts`: `swapObjRefs(ctx: PDFContext, root: PDFDict, swaps: readonly { page: PDFRef; from: PDFRef; to: PDFRef | null }[]): number`(OBJR — D18 ②; 바꾼·뺀 수. 걷기는 B1 `build-structure-walk.ts` 의 깊이·순환 처리를 그대로 쓴다).

- [ ] **Step 1: 실패 시험** — `build-redact-image.test.ts` 에 더함:
  8. 인라인 그림 일부 → 그 자리에 AHx 인라인, 영역 칸 채움, 다시 읽어 연산자 차례 그대로; 다 덮음 → BI~EI 없음(변이 R26·R27).
  9. 그림을 감싼 `/Figure <</Alt (비밀)>> BDC … EMC` → 다시 쓴 그리기의 대체 글이 빠짐(`altTexts: 1`).
  10. OBJR 이 원래 그림을 가리키는 구조 트리 → OBJR 의 `/Obj` 가 새 그림으로 바뀌고 원래 그림이 결과에 없다(변이 R29). 같은 쪽에 그 그림의 사본이 둘이면 OBJR 을 뺀다.
  11. 암호 문서 → 같은 암호로 열리고 시험 1 의 단언 성립.
  12. 두 쪽의 같은 바이트 자리에 인라인 그림이 있고 쪽 2 의 것은 데이터가 짧다(깨짐) → 쪽 1 은 rewrite, 쪽 2 는 whole — 열쇠가 쪽마다 다르다(I4).
  `preview-redact.test.ts`: subset 길과 copy 길 모두 시험 1 의 미리보기 화소(영역 검정)와 미리보기 바이트의 쪽 내용이 새 이름을 그림, 인라인 일부 영역도 두 길에서 검정.
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: 통과 확인** — 시험 + `npm test`·typecheck.
- [ ] **Step 5: 커밋** — 「엔진: 인라인 그림 다시 쓰기·OBJR·미리보기 두 길 — 5단계 B2 과제 6c」.

---

### Task 7: 엔진 — 폼 호출 나무 읽기(글자·훑기)

**먼저 읽는다:** `src/engine/line-glyphs.ts` 전체(`GlyphReader`·`paintForm` 295–316·`run`·`frames`·`formRun`·`readGlyphs`·`readGlyphsCounted`), `src/engine/line-glyph-ops.ts`(`initialGfx`·`Gfx` — 객체가 바뀌지 않는 값인지, `TextState` 가 어디서 새로 만들어지는지 **확인하고 쓴다**: 고리가 잡은 상태가 그 뒤 연산으로 바뀌면 안 된다), `src/engine/line-resources.ts`(`FormView`·`formSource`·`form(name)`·`formResources`), `src/engine/redact-scan.ts`·`redact-scan-state.ts`·`redact-scan-ops.ts`(`formBox`·`drawXObject`), `src/engine/image-draw-clip.ts`(`ClipTracker`), `src/engine/line-limits.ts`(`FORM_DEPTH_LIMIT`).

**Files:**
- Create: `src/engine/redact-form-read.ts`
- Modify: `src/engine/line-glyphs.ts`(`onFormEnter` 고리·`readGlyphsFrom`·`GlyphEntry`), `src/engine/redact-scan.ts`(`scanContent(ctx, content, resources, entry?)`, `scanPage` 는 그것을 시작 상태 없이 부름), `src/engine/redact-scan-state.ts`(시작 상태), `src/engine/redact-scan-ops.ts`(폼 항목에 `ctm`·`nameAt`·`ref`·`entry`), `src/engine/image-draw-clip.ts`(`constructor(gs, initial?: { clip: ImageClip; softMask: boolean })` — 확인하고 쓴다)
- Test: `src/engine/redact-form-read.test.ts`, `src/engine/line-glyphs.test.ts`(더함 — 고리가 4단계 결과를 바꾸지 않음)

**Interfaces:**
- Produces:
  - `line-glyphs.ts`:
    ```ts
    export interface GlyphEntry { readonly gfx: Gfx; readonly text: TextState }
    export interface FormEnter {
      readonly name: string; readonly doStart: number; readonly doEnd: number; readonly nameAt: readonly [number, number];
      readonly view: FormView; readonly entry: GlyphEntry; readonly formRun: number;
    }
    export function readGlyphsFrom(content: Uint8Array, res: ResourceView, entry: GlyphEntry | null, onFormEnter?: (e: FormEnter) => void): PageRead | null;
    // readGlyphs(content, res) === readGlyphsFrom(content, res, null)
    ```
    고리는 **이 읽기의 뿌리 내용에서 직접 부른 폼**에만 불린다(폼 안의 폼은 그 폼을 따로 읽을 때 잡힌다). 고리를 주지 않으면 동작·결과가 지금과 같다.
  - `ScanItem` `form` 갈래: `{ kind: "form"; start; end; name; nameAt; ref: PDFRef | null; box: Box; ctm: Matrix | null; entry: ScanEntry }`, `ScanEntry { readonly ctm: Matrix | null; readonly lw: number | null; readonly ml: number | null; readonly clip: Box | "complex" | null; readonly fillPattern: "tiling" | "shading" | null; readonly strokePattern: "tiling" | "shading" | null }`(폼 `/Matrix` 를 곱한 CTM, 바깥 클립 ∩ 폼 상자).
  - `redact-form-read.ts`:
    ```ts
    export interface FormCall {
      readonly id: number;                 // 쪽 안 호출 번호(0 은 쪽 자신)
      readonly parent: number;             // 부른 호출(쪽이면 0)
      readonly doStart: number; readonly doEnd: number; readonly nameAt: readonly [number, number]; // 부른 쪽 내용 기준
      readonly name: string; readonly ref: PDFRef | null; readonly stream: PDFStream;
      readonly content: Uint8Array;        // 풀린 폼 내용
      readonly resources: PDFDict | undefined; // 폼이 쓰는 자원(자기 것 또는 물려받음)
      readonly ownResources: boolean;
      readonly res: ResourceView;
      readonly read: PageRead;             // 이 호출 내용의 글자 읽기(시작 상태 적용)
      readonly items: readonly ScanItem[]; // 이 호출 내용의 훑기(시작 상태 적용)
      readonly box: Box;                   // 폼 상자(사용자 공간)
    }
    export type FormTree = { readonly calls: readonly FormCall[] } | { readonly blocked: "content-unreadable" | "form"; readonly box: null } | { readonly blocked: "form-limit"; readonly boxes: readonly Box[] };
    export function readFormCalls(ctx: PDFContext, content: Uint8Array, resources: PDFDict | undefined, res: ResourceView, pageItems: readonly ScanItem[]): FormTree;
    ```
    규칙: 쪽 글자 읽기를 고리와 함께 다시 돌려 `FormEnter` 를 모으고, 훑기의 `form` 항목 가운데 **`/Subtype /Form` 으로 풀린 것만**을 `Do` 이름 피연산자의 시작 자리(`nameAt[0]`)를 열쇠로 짝짓는다(개정 1 I8). `/Subtype` 없는 XObject 항목은 짝 맞추기에서 빼고 D16 대로 겹치는 영역만 `form`. 풀지 못한 `/Form`(글자 읽기는 조용히 건너뜀)·순환·깊이로 건너뛴 호출은 양쪽에서 같은 규칙으로 빼고, 풀지 못한 `/Form` 이 하나라도 있으면 `{ blocked: "form", box: null }`(쪽 전체 — D16). 그 밖에 짝이 안 맞으면 `content-unreadable`. 호출마다 `readGlyphsFrom(view.bytes, view.res, entry, 고리)`·`scanContent(ctx, view.bytes, 폼 자원, scanEntry)` 를 돌리고 그 안의 폼 호출로 내려간다(깊이 `FORM_DEPTH_LIMIT`, 같은 스트림이 조상에 있으면 건너뜀 — 글자 읽기와 같은 고리 끊기). **맞춤 확인(D13 — `checkRunMatch(parentGlyphs, childGlyphs): boolean`)**: 부른 쪽 읽기에서 `formRun` 이 그 호출의 것인 글자들과 이 호출 읽기에서 `inForm` 이 아닌 글자들을 차례대로 짝지어 수가 같고, 짝마다 `unit` 이 같고, 원점 x·y 가 `1e-6·max(1, |값|)` 안이고, `ax`·`ay` 가 같아야 한다. 아니면 `content-unreadable`. 호출 수가 `REDACT_FORM_CALLS_PER_PAGE` 를, 풀린 폼 바이트 합(같은 스트림은 한 번만 — 개정 1 I9)이 `REDACT_FORM_COPY_BYTES_PER_PAGE` 를 넘으면 `{ blocked: "form-limit", boxes }` 를 내되, 판정 쪽(과제 8a)은 쪽 전체가 아니라 B1 길로 물러서 폼 안 글자의 대체 판정 상자 또는 폼 상자와 겹치는 영역만 막는다(D12). 이를 위해 `FormTree` 의 `form-limit` 갈래는 `boxes: readonly Box[]`(폼 상자들 ∪ 부른 쪽 읽기의 폼 안 글자 대체 상자들)를 싣는다. 폼 스트림을 풀지 못하면 `form`(그 폼 상자).

- [ ] **Step 1: 실패 시험** — `redact-form-read.test.ts`(`redactDoc`·`addForm` 으로): (1) 쪽이 `q 2 0 0 2 50 50 cm /Fm0 Do Q`, 폼이 `BT /F1 10 Tf 0 0 Td (AB) Tj ET`(폼 자원에 F1) → 호출 하나, 그 읽기의 글자 A 원점 = (50, 50)(사용자 공간)·`show` 0 이상·판정 행렬 있음; (2) **물려받은 글자 상태** — 쪽이 `BT /F1 12 Tf 3 Tc ET q /Fm0 Do Q` 이고 폼이 `BT 0 0 Td (A) Tj ET`(Tf 없음) → 폼 읽기 글자의 크기 12·Tc 3(폼은 부른 자리의 글자 상태를 물려받는다), 쪽 읽기의 같은 글자와 원점이 같음; (3) 같은 폼을 두 번 부름 → 호출 둘, CTM 다름; (4) 폼 안 폼 → 호출 둘(부모 관계), 안쪽 글자 원점 = 두 행렬 곱; (5) 자기 `/Resources` 없는 폼 → `ownResources: false`, 쪽 글꼴로 읽음; (6) 폼이 자기를 부름(고리) → 한 번만; (7) 폼 안 `/Im0 Do`·`BI … EI`·`10 10 20 20 re f` → 그 호출 `items` 에 사용자 공간 꼴로; (8) 바깥 클립 `0 0 100 100 re W n` 아래 폼 → 그 호출 훑기의 `sh` 클립이 바깥 ∩ 폼 상자; (9) 호출 257개 → `form-limit`; (10) 폼 스트림 필터가 깨짐 → `{ blocked: "form", box: null }`(쪽 전체 — D16); (11) `checkRunMatch` 단위 시험(개정 1 I7 — 변이 R33): 같은 글자 목록 → 참, 수가 다름 → 거짓, 원점 하나만 0.01 다름 → 거짓, `unit` 하나 다름 → 거짓, `ax` 다름 → 거짓; (12) `/Subtype` 없는 XObject 가 영역과 먼 쪽 → 짝 맞추기가 깨지지 않고(`content-unreadable` 아님) 그 XObject 와 안 겹치는 영역은 막히지 않음, 풀지 못한 `/Form` 이 있는 쪽 → `{ blocked: "form", box: null }`(I8); (13) 바깥 `20 w` + 폼 안 `10 10 m 20 10 l S` → 그 호출 훑기의 칠하기 항목 상자가 선 굵기 20 의 여유를 가짐(가는 선 상자만 덮는 영역은 "걸친 도형" — I10). `line-glyphs.test.ts`: 고리를 준 읽기와 안 준 읽기의 `PageRead` 가 깊게 같다(4단계 시험 픽스처 셋으로).
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현** — `paintForm` 에서 상태를 시드한 직후(`this.gfx = { …, ctm: mul(view.matrix, …) }` 다음) 뿌리 실행이면 고리를 부른다. 이름 자리는 `c.at[0]`. 시드 상태는 얕은 복사로 넘기고 `TextState` 가 바뀌는 값이면 복사본을 넘긴다(먼저 읽은 결과로). `scanContent` 의 시작 상태(`ScanState.gfx` 의 `ctm`·`lw`·`ml` 과 클립·무늬 — `redact-scan-state.ts` 45행의 기본값을 시작 상태로 덮는다)는 `ScanState` 생성자 인자.
- [ ] **Step 4: 통과 확인** — 시험 + `npm test`(4단계 시험 전부)·typecheck.
- [ ] **Step 5: 커밋** — 「엔진: 폼 호출 나무 읽기 — 부른 자리의 상태로 폼 안 글자·훑기 — 5단계 B2 과제 7」.

---

### Task 8a: 엔진 — 폼 안 판정과 계획(사본에 쓸 패치)

**먼저 읽는다:** 과제 6a·7 의 산출, `src/engine/redact-glyphs.ts`(`pickGlyphs` 의 폼 막음 115–120), `src/engine/redact-show.ts`(`rewriteShows`), `src/engine/redact-marked.ts`(`altTextPatches`·`markedMcids`·`ocAltConflict`), `src/engine/redact-lines.ts`(20–35행 — 폼 안 글자를 프레임 없이 판정하고 줄 잉크 상자로 막는 곳), 그것을 부르는 줄 정보 요청(`grep -rn "redact-lines" src/engine --include=*.ts`).

**개정 1 반영:** I9(상한 → B1 길 물러서기), I13(줄 정보), I14(모드 스위치 — 이 과제의 `writeRedactions` 는 여전히 `forms: "b1"`), 검토 「지침 확인」(호출 판정은 `redact-form-plan.ts` 에서 하고 쪽 판정 `redact-page-judge.ts` 는 그 결과를 합치기만 — 한 함수가 커지지 않게).

**Files:**
- Create: `src/engine/redact-form-plan.ts`
- Modify: `src/engine/redact-glyphs.ts`(`pickGlyphs(read, areas, opts?: { formGlyphs: "skip" | "block" })` — 기본 `"block"` 은 B1 그대로, B2 계획은 `"skip"`: 폼 안 글자는 호출 읽기가 다룬다. 쪽 막음 `pageBlockOf` 는 폼 안 글자도 그대로 본다), `src/engine/redact-survey.ts`(호출 나무를 함께 모음, 폼 안 그림 필요를 `redactNeeds` 에 — 출처 `call` 은 호출 번호), `src/engine/redact-page.ts`(계획에 `forms: readonly FormCallPlan[]`), `src/engine/redact-page-judge.ts`(영역 판정이 호출들의 글자·그림·칠하기·주석 없음을 함께 — D29 차례, `glyph-in-form`·`form`(겹침만으로)의 막음을 지움, `/Subtype` 없는 XObject 와 `FormTree.blocked` 는 막음 — `mode.forms: "copy"` 일 때만, `"b1"` 이면 B1 그대로), `src/engine/redact-lines.ts`(D33 — 폼 안 글자의 걸침을 계획의 뺀 글자 집합으로. 줄 정보 요청이 그 쪽의 `surveyPage`·`readFormCalls` 결과에서 폼 안 글자마다 판정 상자를 얻어 쓰고, 얻지 못하면(쪽 막힘·`form-limit`) 폼 안 글자가 든 줄은 영역과 쪽이 겹치기만 해도 막는다)
- Test: `src/engine/redact-form-plan.test.ts`, `src/engine/redact-page.test.ts`(B1 시험은 `mode.forms` 기본 `"b1"` 으로 그대로, 새 모드 시험을 더함), `src/engine/redact-lines.test.ts`(더함)

**Interfaces:**
- Produces:
  ```ts
  export interface FormCallPlan {
    readonly call: number;                         // FormCall.id
    readonly patches: readonly Patch[];            // 이 호출 내용(풀린 폼 바이트) 기준 — 찍기 다시 쓰기·그림 Do 지움·칠하기 n·sh 지움·대체 글·인라인
    readonly rewrites: readonly ImageRewrite[];    // 이 폼 안의 다시 쓸 그림(이름은 이 폼 사본의 자원에)
    readonly children: readonly FormCallPlan[];    // 사본이 필요한 안쪽 호출
    readonly propertyRenames: readonly PropertyRename[];
    readonly touchedMcids: readonly number[];      // 이 폼 내용의 MCID(폼 /StructParents 열쇠로 찾는다)
    readonly removedNames: readonly string[];      // 이 폼 자원에서 더 그리지 않을 그림·폼 이름
  }
  export function planFormCalls(tree: { calls: readonly FormCall[] }, open: readonly { id: number; rect: Box }[], target: number, book: DecodeBook, images: RedactImageMode, budget: CopyBudget): { readonly plans: readonly FormCallPlan[]; readonly counts: ReadonlyMap<number /* 영역 id */, Partial<RedactCounts>>; readonly reasons: ReadonlyMap<number /* 영역 id */, readonly RedactBlockReason[]>; readonly removedGlyphs: readonly { call: number; glyph: number; box: Box }[] } | { readonly limit: readonly Box[] };
  ```
  (`removedGlyphs` 는 줄 정보가 쓰는 뺀 글자와 그 판정 상자 — D33. `{ limit }` 는 사본 수 상한을 넘었을 때 — 판정 쪽이 그 상자들과 겹치는 영역만 `form-limit` 으로 막고 나머지 영역은 폼 사본 없이 쪽 수준만 적용한다.)
  호출마다 영역 판정은 쪽과 같은 함수(글자 `pickGlyphs(call.read, …, { formGlyphs: "skip" })` → 그림 `judgeDraws(call.items, open, { target, call: call.id, ownStart: Infinity }, book, images, budget)` → 칠하기·`sh`·무늬)로 하고, 막는 까닭은 쪽 영역의 `reasons` 에 합친다(어느 호출에서 막히든 그 영역은 막힌다 — 약속 17). 지울 것은 막히지 않은 영역들의 합집합으로 `collect` 와 같은 규칙. 사본이 필요한 호출 = 자기 패치·다시 쓰기·이름 바꿈이 있거나 사본이 필요한 아이가 있는 호출. 사본 수가 `REDACT_FORM_COPIES_PER_PAGE` 를 넘으면 `{ limit: 폼 상자들 ∪ 폼 안 글자 대체 상자들 }`(D12 — 쪽 전체가 아니다). `FormTree` 의 `form-limit`(과제 7)도 같은 길로 다룬다.

- [ ] **Step 1: 실패 시험** — `redact-form-plan.test.ts`(합성): (1) 폼 안 글자 B 에 걸친 영역 → 그 호출 패치 하나(B 를 뺀 `TJ`), 쪽 계획에 `forms[0].call` 1, 영역 셈 `glyphs: 1`, 막힘 없음; (2) 같은 폼 두 호출 가운데 하나만 영역 → 사본 계획 하나; (3) 폼 안 폼의 글자 → 바깥 호출 계획의 `children` 에 안쪽 계획; (4) 폼 안 그림 일부 → 그 호출 `rewrites` 하나, 필요 목록에 `call` 이 그 호출인 출처; (5) 폼 안 `0 Tf` 글자에 걸침 → 그 영역 `reasons` 에 `glyph-zero-size`, 아무 패치 없음; (6) 폼 안 타일링 무늬 칠하기와 겹침 → `pattern`; (7) **B1 의 틈** — 폼 `/BBox [0 0 10 10]` 밖(폼 공간 (50,50))에 찍힌 글자에 걸친 영역(폼 상자와는 안 겹침) → 그 글자를 뺀다; (8) `/Subtype` 없는 XObject 겹침 → `form`; (9) 폼 안 `/Span <</ActualText (비밀)>> BDC (비밀) Tj EMC` → 그 호출 패치에 대체 글 뺌, `/Properties` 이름이면 `propertyRenames`; (10) 폼 안 `/P <</MCID 3>> BDC (X) Tj EMC` 의 X 를 빼면 `touchedMcids: [3]`; (11) 서로 다른 폼 65개를 그리는 쪽에서 모두 지울 것이 있음 → `{ limit }`, 폼 상자와 안 겹치는 영역(쪽 수준 글자)은 막히지 않고 적용, 폼 상자와 겹치는 영역만 `form-limit`(I9); (12) `redact-lines.test.ts`: `FontBBox` 가 줄 잉크보다 높은 글꼴로 폼 안에 찍은 글자, 영역이 그 글자의 잉크 위 `FontBBox` 띠에만 걸침 → 계획이 그 글자를 빼고, 줄 정보 `text` 에 그 글자가 없다(I13 — 변이 R39). 판정을 얻지 못하는 쪽(`form-limit`)에서는 폼 안 글자가 든 줄이 막힌다.
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현.** 호출 판정은 `redact-form-plan.ts` 에, 쪽 판정은 그 결과(`reasons`·`counts`)를 합치기만 한다. `redact-lines.ts` 의 새 판정도 `mode.forms: "copy"` 일 때만 쓰고, `"b1"` 이면 지금 동작(줄 잉크 상자로 막음) 그대로 — 기존 `redact-lines.test.ts` 가 그대로 통과한다.
- [ ] **Step 4: 통과 확인** — 시험 + `npm test`·typecheck. (D34: 이 과제의 `writeRedactions` 는 `mode.forms: "b1"` 로 부르므로 `forms` 계획이 나올 수 없고, `build-redact.test.ts` 시험 9·`preview-redact.test.ts` D17 은 고치지 않고 통과해야 한다. 새 시험만 `"copy"` 로 계획 함수를 직접 부른다.)
- [ ] **Step 5: 커밋** — 「엔진: 폼 안 판정과 사본 계획 — 5단계 B2 과제 8a」.

---

### Task 8b: 엔진 — 폼 사본 쓰기·이름 정리·둘째 걸음(폼 모드 켜기)

**먼저 읽는다:** 과제 8a 산출, `src/engine/content-balance.ts`(`decodeContentStream` 75–79), `src/engine/line-patch.ts`(`applyPatches`), `node_modules/@cantoo/pdf-lib/es/core/objects/PDFDict.js`(`clone` — 얕은 복제), `src/engine/redact-cleanup.ts`(`addPropertyCopies` 32–44), `src/engine/image-edit-names.ts`(`nestedDrawNames`), `src/engine/image-edit-cleanup.ts`(`dropGoneImages`·`keptCount` — 둘째 걸음의 본), `src/engine/image-draw-uses.ts`(`nested`·`onPage`·`isDrawnElsewhere` 55–90 — 쪽 수준은 `drawSpans` 가 그림만 본다), `src/engine/build-resource-walk.ts`·`build-resources.ts`(`ResourceWalk`·`replacePruned`), `src/engine/build.ts`(`objectsThenRedact`), `src/engine/build-redact.test.ts`(시험 9 — 100–106행)·`src/engine/preview-redact.test.ts`(D17 — 143–153행), `src/engine/test-support/redact-docs.ts`(`addForm` 36–41행).

**개정 1 반영:** C1(둘째 걸음·자원 복제·문구·시험 13·14), I11(`/Properties` 복제·시험 15), I14(`forms: "copy"` 로 켜고, 폼 겹침만으로 막히던 기존 시험 둘의 픽스처를 여전히 막히는 것으로 바꿈), I17(구조 트리는 8c 로 나눔).

**Files:**
- Create: `src/engine/redact-form-write.ts`, `src/engine/redact-form-cleanup.ts`
- Modify: `src/engine/redact-write.ts`(쪽 쓰기에서 폼 사본 → 쪽 `Do` 이름 패치, `mode.forms: "copy"` 로 켬 — D34), `src/engine/redact-cleanup.ts`(`addPropertyCopies` 를 `addPropertyCopiesTo(ctx, resources, renames): PDFDict` 로 나눠 쪽·폼이 함께 씀 — 쪽 동작 그대로), `src/engine/image-draw-uses.ts`(`isXObjectDrawnElsewhere(ctx, target, pages)` — 대상이 폼이면 쪽 수준에서도 이름 걷기로 `Do` 를 찾는다. `isDrawnElsewhere` 는 그것을 부름), `src/engine/build.ts`(`objectsThenRedact` 가 `dropGoneImages` 다음에 `dropGoneForms`, `formObjectsKept` = 쓸기 뒤 닿는 원래 폼 수), `src/engine/redact-requests.ts`(결과에 `formObjectsKept`), `src/engine/build-notices.ts`, `src/engine/test-support/redact-docs.ts`(`addSharedForms` 도움 — 쪽 셋이 자원 사전 하나를 나눠 쓰고 쪽마다 자기 폼을 그림; `addRawXObject` — `/Subtype` 없는 XObject), `src/engine/build-redact.test.ts`(시험 9)·`src/engine/preview-redact.test.ts`(D17)
- Test: `src/engine/build-redact-form.test.ts`(새), `src/engine/redact-form-cleanup.test.ts`(새), `src/engine/preview-redact.test.ts`(더함)

**Interfaces:**
- Produces:
  - `redact-form-write.ts`: `writeFormCopies(ctx: PDFContext, tree: { calls: readonly FormCall[] }, plans: readonly FormCallPlan[], parentResources: PDFDict, images: ImageWriteDeps, gone: ReadonlySet<PDFRef>): Promise<{ readonly namePatches: readonly Patch[] /* 부른 쪽 내용 기준 */; readonly swaps: readonly { page: PDFRef; from: PDFRef; to: PDFRef }[]; readonly formMcids: readonly { structParents: number | null; stream: PDFRef | null; copy: PDFRef; mcids: readonly number[] }[]; readonly copies: number }>`(D15 — 안쪽부터 재귀: 아이 사본 → 이 폼 패치 + 아이 이름 패치 + 다시 쓴 그림 이름 패치를 합쳐 `applyPatches` → `ctx.flateStream` 새 스트림, 원래 사전 사본에서 D15 의 열쇠 빼기, 자원 복제 규칙 ①②③(`gone` = 이번 쓰기에서 사본을 뜬 원래 폼·다시 쓴/지운 원래 그림 ref)·이름 걸기(앞 글자 `RdF`·`RdI`)·`removedNames` 빼기·`/Properties` 복제(`addPropertyCopiesTo`) → 새 ref; 부른 쪽 `nameAt` 을 새 이름으로 바꾸는 패치를 돌려줌). `formMcids` 는 과제 8c 가 쓴다 — 이 과제에서는 만들어 넘기기만 한다.
  - `redact-form-cleanup.ts`: `dropGoneForms(ctx: PDFContext, leaves: readonly PDFDict[], gone: readonly { stream: PDFStream; ref: PDFRef | null }[]): number`(D17 — `dropGoneImages` 와 같은 꼴, 판정은 `isXObjectDrawnElsewhere`), `formKeptCount(objects: ReadonlySet<PDFObject>, gone): number`.

- [ ] **Step 1: 실패 시험** — `build-redact-form.test.ts`(합성 문서로 `buildDocument` 끝까지):
  1. 쪽 1 이 폼 F(글 "XAB")를 그리고 영역이 A 에 걸침 → 결과 쪽 1 의 `Do` 가 새 이름, 그 폼 사본의 풀린 내용에 A 코드 없음·X·B 원점 불변(`readGlyphs` 로 쪽을 다시 읽어 폼 안까지 — 0pt), PDF.js·pdftotext(쓸 수 있으면 `pdfjs-strings.ts`) 추출에 그 쪽 A 없음, 원래 F 스트림이 결과에 **없다**(다른 그리기 없음 — `appearsAnywhere` 로 원래 F 의 풀린 내용 조각, 양성 대조 있음).
  2. 쪽 2 도 F 를 그림 → 쪽 2 는 원래 F 그대로(화소·추출 불변), 원래 F 는 결과에 남고 `formObjectsKept: 1`.
  3. 쪽 1 이 F 를 두 번(다른 자리) 그리고 하나만 영역 → 다른 그리기는 원래 이름, 그 자리 화소 불변.
  4. 폼 안 폼 G 의 글자 → 바깥 사본이 안쪽 사본을 새 이름으로 가리키고 원래 F·G 모두 결과에 없음(다른 그리기 없음).
  5. 폼 안 그림 일부 → 폼 사본 자원에 다시 쓴 그림, 영역 칸 채움.
  6. 자기 `/Resources` 없는 폼에 다시 쓴 그림 → 사본이 자기 `/Resources`(물려받던 쪽 자원의 복제 + 새 이름)를 가짐, 쪽 자원 원본은 그대로.
  7. 폼 사본 사전에 `/PieceInfo`·`/Metadata` 없음, `/BBox`·`/Matrix`·`/Group` 은 같음(변이 R30).
  9. 적용된 영역이 폼 F 의 `0 Tf` 글자에 걸침 → `redact-blocked`(apply), report 에서는 막힘과 `reasons`.
  10. 확인 창 셈 = 내려받기 셈(1·4·5 의 상태로 `redact-plan` 과 `buildDocument` 알림 견줌, `formObjectsKept` 포함).
  11. 암호 문서에서 1 성립.
  12. 폼이 있어도 영역과 무관한(지울 것 없음) 쪽 → 폼 사본을 만들지 않고 쪽 `Do` 이름 그대로(사본 0 — 쓸데없는 복제 없음).
  13. **공유 자원 사전**(`addSharedForms`): 쪽 셋이 자원 사전 하나를 나눠 쓰고 쪽마다 자기 폼(F1·F2·F3)을 그림, 쪽 1 의 F1 글자 A 를 가림 → 결과에 F1 원래 내용 조각 없음(`appearsAnywhere`, 양성 대조 = 가리기 없는 저장에는 있음), 쪽 2·3 화소 불변, `formObjectsKept: 0`(C1 — 변이 R35).
  14. 폼 사본이 원래 자원을 나눠 쓰는데 그 자원이 F1 자신을 이름으로 가짐 → 사본 자원이 복제되어 그 이름이 빠지고 F1 이 결과에 없음(C1-a).
  15. 폼 안 `/Span /P0 BDC (비밀) Tj EMC` + 폼 자원 `/Properties << /P0 << /ActualText (비밀) >> >>` 의 글자를 뺌 → 결과에 `비밀` 없음(`appearsAnywhere` — 원래 폼이 다른 곳에 없을 때), 사본 `/Properties` 의 원래 이름 `/P0` 도 대체 글 없는 복제(I11 — 변이 R37).
  기존 시험 고침(D34 — 이 과제가 폼 모드를 켜므로): `build-redact.test.ts` 시험 9 와 `preview-redact.test.ts` D17 의 픽스처를 "폼 그리기에 걸침"(이제 막히지 않음)에서 **`/Subtype` 없는 XObject 겹침**(`addRawXObject`)으로 바꾼다. 기대(`redact-blocked`, 쪽·영역 id, 까닭 `form`)와 두 미리보기 길 확인은 그대로 둔다 — D17(막히면 거절)의 빌드·미리보기 시험이 사라지지 않게.
  `redact-form-cleanup.test.ts`: `isXObjectDrawnElsewhere` 가 쪽 수준 폼 `Do`·폼 안 폼 `Do`·읽지 못한 내용(참)을 바르게 보고, 그림 대상에서는 지금 `isDrawnElsewhere` 와 같은 답(기존 `image-draw-uses` 시험 통과).
  `preview-redact.test.ts`: subset·copy 두 길에서 1 의 미리보기 추출에 A 없음.
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현.** 화면 문구 "다른 곳에도 그려지거나 다른 곳이 가리켜"는 과제 10.
- [ ] **Step 4: 통과 확인** — 시험 + `npm test`·typecheck.
- [ ] **Step 5: 커밋** — 「엔진: 폼 사본 쓰기와 이름 정리·둘째 걸음 — 5단계 B2 과제 8b」.

---

### Task 8c: 엔진 — 폼 사본의 구조 트리(MCR·ParentTree·대체 글)

**먼저 읽는다:** 과제 6c·8b 산출, `src/engine/build-structure.ts`·`build-structure-walk.ts`(깊이·순환 처리 `STRUCT_MAX_DEPTH`·`pruneElement`)·`build-structure-parents.ts`(B1 I13 — 쪽 `/StructParents` 열쇠만 본다), `src/engine/build-dependents.ts`, `src/engine/test-support/struct-docs.ts`.

**Files:**
- Modify: `src/engine/build-structure-swaps.ts`(MCR `/Stm` — D18 ①), `src/engine/build-structure-parents.ts`(폼 `/StructParents` 열쇠와 MCID, 그리고 MCR 로만 닿는 요소 — D18 ③), `src/engine/build-dependents.ts`(가리기 결과의 폼 바꿈·`formMcids` 를 넘김)
- Test: `src/engine/build-redact-form-struct.test.ts`(새), `src/engine/preview-redact.test.ts`(더함)

**Interfaces:**
- Produces:
  - `build-structure-swaps.ts` 에 더함: `swapStreamRefs(ctx: PDFContext, root: PDFDict, swaps: readonly { page: PDFRef; from: PDFRef; to: PDFRef | null }[]): number`(MCR `/Stm`). 사본이 그 쪽에 둘 이상이거나 원래 이름 그리기가 그 쪽에 남으면 `to: null`(빼기).
  - `build-structure-parents.ts`: `dropFormAltTexts(ctx: PDFContext, root: PDFDict, forms: readonly { structParents: number | null; stream: PDFRef | null; copy: PDFRef; mcids: readonly number[] }[]): number` — `/ParentTree` 의 폼 열쇠로 찾은 요소 ∪ 구조 트리를 걸으며 `/Stm` 이 원래 폼(또는 사본)이고 `/MCID` 가 목록에 든 MCR 을 가진 요소, 그리고 그 조상의 `/Alt`·`/ActualText`·`/E` 를 뺀다. 걷기는 B1 의 깊이·순환 처리를 그대로.

- [ ] **Step 1: 실패 시험** — `build-redact-form-struct.test.ts`(합성 문서로 `buildDocument` 끝까지):
  1. 폼 안 `MCID 0` 글자를 뺌, 구조 트리에 `/Stm` = F 인 MCR(그 쪽) + 폼 `/StructParents 5` 와 `/ParentTree` 5 → [StructElem(`/Alt (비밀)`)] → 결과에서 MCR 의 `/Stm` 이 사본, 그 StructElem 의 `/Alt` 없음, 원래 F 가 결과에 없음(MCR 이 붙잡지 않음 — 변이 R28).
  2. 같은 쪽에 F 사본 둘 → 그 MCR 이 빠짐.
  3. 폼에 `/StructParents` 가 없고 요소가 `/K` 의 MCR(`/Stm` F, `/MCID 0`)로만 닿음, 그 요소에 `/ActualText (비밀)` → 결과에 `비밀` 없음(I12 — 변이 R38).
  4. 순환 구조 트리(요소가 자기 조상을 `/K` 로 가리킴) → B1 과 같이 처리되고 빌드가 끝남, 가린 글 없음.
  `preview-redact.test.ts`: 1 의 상태로 두 미리보기 길이 끝남(구조 트리 정리가 미리보기를 막지 않음).
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: 통과 확인** — 시험 + `npm test`·typecheck.
- [ ] **Step 5: 커밋** — 「엔진: 폼 사본의 구조 트리 정리 — 5단계 B2 과제 8c」.

---

### Task 9: 엔진 — 계획 요청·알림 꼴 마무리와 쓰기 동등 시험

**먼저 읽는다:** `src/engine/redact-requests.ts`, `src/engine/protocol.ts`(`RedactPlanProgress`·결과 꼴), `src/engine/client.ts`(`redactPlan`), `src/engine/build-notices.ts`(`RedactTotals`), `src/engine/engine-connection.ts`, `src/engine/build-redacted.ts`(`redactedOf`), 시험 가짜 셋(`grep -rn "redact-plan" src --include=*.test.ts`).

**Files:**
- Modify: `src/engine/protocol.ts`, `src/engine/client.ts`, `src/engine/build-notices.ts`(`RedactTotals` 에 쪽 `rewrite` 합·`whole` 합·`formObjectsKept`), `src/engine/engine-connection.ts`(새 알림 값 거르기), 시험 가짜들
- Test: `src/engine/redact-requests.test.ts`·`src/engine/build-notices.test.ts`(더함)

- [ ] **Step 1: 실패 시험** — (1) `redact-plan` 결과의 `formObjectsKept`·쪽 `rewrite`·`whole`·영역 `reasons` 가 클라이언트까지 그대로(가짜 전송); (2) 저장 알림 `RedactTotals` 가 쪽 `rewrite`·`whole` 을 더한 값이고 계획 결과의 합과 같음; (3) 진행 묻기가 총량 0 일 때 `{ next: 0, total: 0, phase }`(`phase` 는 `"open"`·`"survey"`·`"work"` — 워커 경계 거르기가 다른 값을 거절, D23); (4) 그만두기가 풀기 걸음 사이에서 `cancelled` 로 끝나고 다음 요청 정상(큰 그림 둘을 푸는 사이 — 풀기 단위마다 `turn.check`); (5) B1 의 "적용된 영역이 없는 상태는 바이트가 같다" 시험이 그대로 통과(전체 `npm test`).
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: 통과 확인** — 시험 + `npm test`·typecheck.
- [ ] **Step 5: 커밋** — 「엔진: 가리기 계획 결과·저장 알림에 B2 셈 — 5단계 B2 과제 9」.

---

### Task 10: 앱·화면 — 문구·확인 창·요약·까닭 목록 정리

**먼저 읽는다:** `src/app/redact-text.ts` 전체(`BLOCK_REASON_TEXT`·`countsLines`·`redactBlockedText`·`FIX_IMAGE`), `src/ui/redact-apply-view.ts`·`RedactApplyDialog.tsx`(진행률 이름·10초 문구·막힌 영역 목록), `src/app/redact-flow.ts`·`redact-apply-reduce.ts`(진행 꼴), `src/app/download-text.ts`(`redactDownloadLines`), `src/app/redact-state.ts`, `src/core/format-bytes.ts`(`formatBytes`), 까닭을 글로 쓰는 모든 곳(`grep -rn "image-partial\|inline-image\|glyph-in-form" src scripts`).

**Files:**
- Modify: `src/core/redact-report.ts`(`REDACT_BLOCK_REASONS` 에서 `"image-partial"`·`"inline-image"`·`"glyph-in-form"` 을 뺌 — D22), `src/app/redact-text.ts`, `src/ui/redact-apply-view.ts`, `src/ui/RedactApplyDialog.tsx`(필요하면), `src/app/download-text.ts`, `src/app/redact-flow.ts`(`phase` "open" → "문서를 여는 중", "survey" → "가리기 준비 중"), 엔진의 D34 모드 스위치 지우기(`RedactPageInput.mode`·`judgeDraws` 의 `"b1"` 갈래·`pickGlyphs` 의 `formGlyphs: "block"`·`redact-lines.ts` 의 B1 갈래 — 쓰는 곳이 없어진다), 까닭 이름을 쓰던 시험·검증 스크립트(개정 1 보충 N8 — 판정이 필요한 엔진 시험: `src/engine/redact-page.test.ts` 의 B1 모드 시험 (2)·(4)·139행 부근(지우거나 rewrite 기대로 바꿈), `src/engine/redact-glyphs.test.ts` 98–102행(`glyph-in-form` — `formGlyphs: "block"` 이 사라짐). `REDACT_BLOCK_REASONS` 에서 옛 셋이 빠져 타입 오류가 나는 곳: `src/app/redact-flow.test.ts` 41·65행, `src/ui/redact-area-view.test.ts` 15–23행, `src/app/redact-text.test.ts` 71행, `src/app/download-text.test.ts` 302–306행, `src/ui/redact-apply-view.test.ts` 95–99행, `scripts/verify/redact-criteria.test.mjs` 153–156행. 그 밖은 `grep -rn "image-partial\|inline-image\|glyph-in-form" src scripts` 로 찾는다 — 행 번호는 재확인 때의 값이라 시작 때 다시 본다)
- Test: `src/app/redact-text.test.ts`, `src/ui/redact-apply-view.test.ts`, `src/app/download-text.test.ts`(더함)

**Interfaces:**
- Produces(`redact-text.ts` — 모두 사실만, 가린 글·그림 이름·객체 번호를 넣지 않는다):
  - 셈 줄(`countsLines` 에 더함): `imagesPartial` → "그림 일부 지움 N개 — 그림을 풀어 영역 안 화소를 지우고 다시 씁니다", `imagesWhole` → "그림 통째로 지움 N개 — 다시 쓸 수 없어 그 그리기를 통째로 지웁니다".
  - 쪽 사실 줄 `rewriteLines(rewrite: RedactRewriteFacts, whole: Record<RedactWholeReason, number>, formObjectsKept: number): readonly string[]`: 통째로 지운 까닭(0 이 아닌 것만) "까닭: 풀지 못함 a개 · 지원하지 않는 형식 b개 · 너무 큼 c개 · 사본 한도 d개", `lossy > 0` → "손실 압축 그림 N개를 다시 써 영역 밖도 미세하게 달라질 수 있습니다", `depthChanged > 0` → "그림 N개의 색 깊이가 8비트로 바뀝니다", `bytesAfter > bytesBefore` → "다시 쓴 그림으로 파일이 약 {formatBytes(차)} 늘어납니다", `formObjectsKept > 0` → "묶음 그림 N개는 다른 곳에도 그려지거나 다른 곳이 가리켜 원래 내용이 파일에 남습니다"(C1).
  - 까닭 문구: `form` → "영역에 읽을 수 없는 묶음 그림(폼)이 걸쳐 있습니다", `"form-limit"` → "이 쪽에서 고쳐야 할 묶음 그림(폼)이 너무 많습니다". 막힌 영역 줄은 `reasons` 를 모두 "; " 로 이어 보인다(D21). `FIX_IMAGE` 와 그 갈래를 지운다.
  - 진행: `phase` "open" 이면 이름 "문서를 여는 중", "survey" 면 "가리기 준비 중"(둘 다 값 0·최대 1), "work" 면 "가리기 계산" + 자세히 `n/N`(M7).
  - 풀개 불러오기 실패 줄(M8): 쪽 보고에 `loaderFailed: boolean` 이 있으면 "그림 풀개를 불러오지 못해 일부 그림을 통째로 지웁니다. 다시 시도하면 달라질 수 있습니다"(`loaderFailed` 는 과제 2 가 쪽 보고 꼴에 두고 과제 6b 의 풀기 걸음이 채운다).
  - 10초 문구: 풀 그림이 있었으면(총량 > 1 + 쪽 수 — 흐름이 쪽 수를 안다) "그림을 풀고 다시 쓰느라 시간이 걸립니다", 아니면 B1 문구.
- [ ] **Step 1: 실패 시험** — (1) 새 셈 줄·쪽 사실 줄(0 인 줄은 없음, 바이트 차는 `formatBytes`); (2) `reasons` 둘인 막힌 영역의 줄에 두 문구; (3) `BLOCK_REASON_TEXT` 가 `REDACT_BLOCK_REASONS` 모두를 덮고(기존 `satisfies` 가 잡음) 옛 셋이 없음; (4) 보기 함수: 총량 0 → "문서를 여는 중"·값 0, 총량 N → 값이 줄지 않음(이전 값보다 작은 진행이 오면 그대로 — 흐름이 이미 막지만 보기도 방어); (5) 내려받기 요약에 같은 줄들과 I10 비교(새 두 칸이 다르면 "적용 뒤 편집으로 지운 것이 달라졌습니다"); (6) 어떤 문구에도 영역의 글이 없다 — 시험이 셈·까닭 입력에 글 조각을 넣지 못하는 꼴임을 타입으로 보이고, 문구 함수의 출력에 숫자·고정 문구 말고 다른 것이 없음을 정규식으로 단언.
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현.**
- [ ] **Step 4: 통과 확인** — 시험 + `npm test`·typecheck. 로딩 상태 한 줄(GC7 첫 줄의 바뀐 단위·이름).
- [ ] **Step 5: 커밋** — 「앱·화면: 일부 지움·통째로 지움 문구와 확인 창·요약, 까닭 목록 정리 — 5단계 B2 과제 10」.

---

### Task 11: 검증 스크립트 — `verify:redact` 를 B2 로 넓히기

**먼저 읽는다:** `scripts/verify-redact.mjs`, `scripts/verify/redact-child.mjs`·`redact-pick.mjs`(41–53 `pickAreas` — 영역 종류 `line`·`image`·`center`)·`redact-criteria.mjs`(`CRITERIA`·`checkImageGone`·`checkPaint`)·`redact-checks.mjs`(`glyphBook` — 폼 안 글자 `judge: null`, `hashTable`)·`redact-judge.mjs`·`redact-paint.mjs`·`redact-report.mjs`(`SYNTHETIC`)·`redact-mutation-list.mjs`(R1~R18)·`redact-mutations.mjs`, `scripts/verify/poppler.mjs`, `src/engine/test-support/pdfjs-ops.ts`(연산 목록 선례), `docs/verification/stage5b1.md` 2~3절(지금 기준과 막힘 셈).

**Files:**
- Create: `scripts/verify/pdfjs-image-paints.mjs`(PDF.js `getOperatorList` 로 그림 그리기마다 `{ kind: "xobject" | "inline", objId, transform, width, height }` — `save`·`restore`·`transform` 을 따라 CTM 을 셈), `scripts/verify/redact-decode.mjs`(D25 — 결과 Flate 표본 node `zlib`, 원본 무손실은 `pdfimages` PPM/PGM/PBM, 원본 손실은 PDF.js 그리기 길 `page.objs.get(objId)` 의 그림 자료 — 풀개를 직접 부르지 않는다, 개정 1 I15), `scripts/verify/redact-image-checks.mjs`(③④⑤⑥), `scripts/verify/redact-form-checks.mjs`(②⑦), 시험 `scripts/verify/redact-image-checks.test.mjs`
- Modify: `scripts/verify/redact-pick.mjs`(영역 종류 더함), `scripts/verify/redact-criteria.mjs`(`CRITERIA` 에 `b2`·`b3`·`b4`·`b5`·`b6`·`b7`, ④ 제외를 D24 대로 좁힘), `scripts/verify/redact-checks.mjs`(폼 안 글자 판정 상자 — `FontBBox` 포함, D38), `scripts/verify/redact-report.mjs`(B2 기준 표·까닭 모두 셈·길 단위 공허 검사·"B1 에서 안 막혔는데 B2 에서 막힌 영역" 수), `scripts/verify/redact-mutation-list.mjs`(R19~R40), `scripts/verify-redact.mjs`(`REPORT_DIR = verification-out/stage5b2`)

**기준(스펙 9.1 B2) — 문서마다(B1 기준 ①~⑤·⑧ 은 그대로 돈다):**
- **고르기 더함**(결정적, A·B1 과 같은 상한): PDF.js 연산 목록의 그림 그리기 가운데 쪽 넓이 1% 이상인 것 하나의 **왼쪽 절반**을 덮는 영역(`image-half` — 쪽 수준·폼 안 구분 없이, 연산 목록 차례로 첫 것), 폼 안 글자 셋을 덮는 영역(`form-line` — 검증기의 글자 읽기에서 `inForm` 인 연달은 세 글자의 원점·전진 선분의 경계 상자를 글자 크기만큼 위아래로 넓힘), 인라인 그림 하나의 절반(`inline-half`)과 하나를 다 덮는 영역(`inline-full`), 폼 안 그림 하나의 왼쪽 절반(`form-image-half` — 개정 1 I16, 연산 목록에서 폼 `paintFormXObjectBegin`~`End` 사이의 그림). 쪽당 영역 상한은 B1 셋에 더해 여섯까지(`MAX_AREAS_PER_PAGE` 를 그 값으로 — 확인하고 쓴다).
- **② 폼 사본**: 같은 원래 폼을 그리는 **다른 쪽**의 화소(두 그리개)·추출 글이 가리기 없는 저장과 같음, 같은 쪽의 영역과 무관한 폼 그리기 자리(그 그리기 상자 − 제외 상자) 화소 불변.
- **③ 다시 쓴 그림**: 결과와 원본의 연산 목록을 `transform` 이 같은 그리기끼리 짝지어(지운 그리기는 원본 쪽에만 남는다) 그림 객체가 바뀐 짝마다 — 검증기가 따로 셈한 영역 칸(영역 네 꼭짓점을 `transform` 역행렬로, 닫힌 구간) 안 표본 = 한 값(모든 칸이 같은 값), 칸 밖 표본 = 원래 풀린 표본(무손실 원본: `pdfimages` 로 푼 원본·결과의 화소 값이 같음; 손실 원본: PDF.js 그리기 길(`page.objs.get(objId)`)의 원본·결과 그림 자료가 칸 밖에서 같음 — node 길 0, 그 밖은 차 기록 + poppler 차 기록 — 엔진이 고른 풀개 매개와 독립, 개정 1 I15). 16비트 원본은 위 바이트와 견줌.
- **④ 옛 스트림 없음**: 다시 쓴 그림의 원래 날바이트 해시 스트림 수가 (원본 수 − 그 그림을 다시 쓴 그리기만 있던 수)만큼 — B1 ⑤ 와 같은 **수** 판정(A 넘김 교훈), 양성 대조 = 가리기 없는 저장의 수. 원래 SMask·Mask 도 같다. **폼 줄(개정 1 C1)**: 사본을 뜬 원래 폼의 풀린 내용 해시 스트림 수가 (원본 수 − 그 폼을 사본으로만 그리던 수)만큼(다른 쪽이 그 폼을 그리면 남는다 — 보고 `formObjectsKept` 와 같은 수). 원래 폼의 판별은 검증기가 원본 연산 목록의 `paintFormXObjectBegin` 과 결과의 짝으로 따로 한다. **화소 ④(D24 로 좁힘)**: 제외는 통째로 지운 그리기 상자와 다시 쓴 그림의 채운 칸을 표본 1칸 + 2화소 넓힌 곳뿐, 다시 쓴 그림 상자 안의 그 밖은 무손실 원본이면 두 그리개 화소 불변, 손실 원본이면 성분 최대 ≤ 16·평균 ≤ 2.
- **⑤ 통째로 지운 그림**: 보고의 `imagesWhole` 합 = 원본 연산 목록에서 일부만 걸쳤던 그리기 가운데 결과에 짝이 없는 수, `whole` 까닭별 수를 기록.
- **⑥ 인라인**: `inline-half` 결과의 그 자리 인라인을 검증기가 따로 읽어(AHx 를 직접 풀어) ③ 과 같은 칸 단언, `inline-full` 은 그 그리기가 결과 연산 목록에 없음.
- **⑦ B1 ①~④ 를 폼·인라인 영역에서도**: ① 검증기의 글자 읽기가 폼 안 글자의 판정 상자를 **엔진의 프레임 없이** 만든다 — 원점·전진 선분을 `sizePt` 로 위 `1.0em`·아래 `0.25em` 넓힌 상자와 글꼴 사전 `FontBBox`(글자 공간 → 사용자 공간, 있으면)의 합(D38) — 그 상자가 적용 영역에 걸친 폼 안 글자 0, 그 쪽 글자 수가 보고 `glyphs` 만큼 줄어듦; ② 추출(PDF.js·pdftotext)은 B1 그대로(폼 안 글도 이미 낸다); ③ 남은 글자 원점 0pt(폼 안 포함); ④ 화소는 D24 의 제외 상자로.
- **공허 검사(B1 교훈 — 양성 대조, 개정 1 I16 로 길 단위)**: 길마다 "코퍼스에 그 대상이 있는 수"(검증기가 원본 연산 목록·그림 사전으로 따로 셈)와 "실제로 밟은 수"를 보고한다. 길: `rewrite.flate`·`rewrite.dct`·`rewrite.jpx`·`rewrite.ccitt`·`rewrite.indexed`·`rewrite.bpc1`·`rewrite.smask`·`rewrite.inForm`·`formCopy`·`formCopy.nested`·`whole.decode-failed`·`whole.unsupported`·`whole.too-large`·`whole.copy-limit`·`inline.half`·`inline.full`. 대상이 있는데 밟은 수가 0 이면 **FAIL("공허")**, 대상이 0 이면 "대상 없음"으로 적는다(PASS 아님 — 6절 사람 확인 목록에 올린다). `REWRITE_SUPPORT` 로 꺼 둔 형식의 `rewrite.*` 는 대신 `whole.unsupported` 로 밟혀야 한다. ⑧ 막힘 셈은 `reasons` 모두로 세고, B1 보고(`verification-out/stage5b1/`)에서 막히지 않았는데 B2 에서 막힌 영역의 수와 목록을 기록한다(0 이 아니면 까닭별로 — I9).
- **변이(⑨ 넓힘)** — `redact-mutation-list.mjs` 에 더하고 각각 그 변이를 잡을 엔진 시험 파일을 적는다: R19 폼 사본 대신 원래 폼 스트림을 고침(`build-redact-form` 2) · R20 쪽 `Do` 이름 패치 생략(`build-redact-form` 1) · R21 SMask 채움 생략(`build-redact-image` 5) · R22 칸 셈 `floor`→`round`(`redact-image-cells` 「칸 안쪽에서 시작한 영역」) · R23 다시 쓴 원래 이름을 쪽 자원에 남김(`build-redact-image` 1) · R24 다시 쓴 사본에 `/Alternates` 남김(`redact-image-rewrite` 1) · R25 풀기 실패 때 그리기를 지우지 않고 원래대로(`build-redact-image` 6) · R26 인라인 다시 쓰기에서 채움 생략(`build-redact-image` 8 — 과제 6c) · R27 인라인 다 덮음을 지우지 않음(`build-redact-image` 8 — 과제 6c) · R28 MCR `/Stm` 바꾸기 생략(`build-redact-form-struct` 1) · R29 OBJR `/Obj` 바꾸기 생략(`build-redact-image` 10 — 과제 6c) · R30 폼 사본에 `/PieceInfo` 남김(`build-redact-form` 7) · R31 책에 없는 출처를 성공으로 봄(`redact-image-plan` 4) · R32 16→8 에서 아래 바이트(`image-decode` 「Flate 16비트 2×1 RGB」) · R33 폼 호출 맞춤 확인(`checkRunMatch`) 생략(`redact-form-read` 11) · R34 폼 펼침을 폼 상자 겹침으로만 고름(`redact-form-plan` 7) · R35 폼 둘째 걸음(`dropGoneForms`) 생략(`build-redact-form` 13) · R36 마스크 칸을 그림 크기로 셈(`build-redact-image` 5) · R37 폼 사본 `/Properties` 의 원래 이름을 원래 사전 그대로 둠(`build-redact-form` 15) · R38 MCR 로만 닿는 요소의 대체 글을 빼지 않음(`build-redact-form-struct` 3) · R39 줄 정보가 폼 안 글자를 줄 잉크 상자로만 판정(`redact-lines` 「FontBBox 띠」 — 과제 8a 12) · R40 다시 쓴 사전에서 `/Decode` 를 뺌(`build-redact-image` 14).
- **성능(9.2 — 기록)**: 쪽마다 `redact-plan` 시간(그림 다시 쓰기 없는 쪽 500ms 목표, 있는 쪽은 따로), 코퍼스에서 가장 큰 일부 걸친 그림 하나의 풀기+다시 쓰기(3초 목표), 같은 쪽 두 번째 미리보기(기억 — 300ms 목표).

- [ ] **Step 1: 실패 시험** — `redact-image-checks.test.mjs`: 칸 단언 PASS(칸 안 한 값·밖 같음)와 FAIL 셋(칸 안 값 둘, 칸 밖 하나 다름, 칸 경계 한 줄 덜 채움), `pdfjs-image-paints` 의 CTM 셈(합성 PDF 하나 — `q 2 0 0 2 0 0 cm q 50 0 0 50 10 10 cm /Im0 Do Q Q` → transform `[100,0,0,100,20,20]`), 공허 검사(검사 0 → FAIL), 변이 목록의 새 항목마다 시험 파일이 있는지.
- [ ] **Step 2~4**: 실패 확인 → 구현 → 통과(`node --test scripts/verify/*.test.mjs`). 작은 실행(혼자, `caffeinate -i`): `npm run verify:redact -- --only=archives-palgan-20060628.pdf,koreascience-JAKO200145940696219.pdf,deloitte-kr-ap-sust-01.pdf,kostat-lib-000000001921.pdf,samsungsdi-sr-2025-kr.pdf,nia-newsletter-b705261f.pdf` 에 과제 1b 기록(`verification-out/stage5b2/decode-record.json`)에서 고른 DCT 일부 걸침 문서 하나와 SMask 일부 걸침 문서 하나를 더한다(개정 1 I16 — 이름은 그 기록을 보고 정해 검증 기록에 적는다). 인라인·폼·CCITT·JPX·DCT·SMask 길이 실제로 밟히는지(공허 아님) 본다. 변이: `node scripts/verify/redact-mutations.mjs` 혼자 — R1~R40 모두 잡힘, 실행 앞뒤 `git status --porcelain -- src` 같음.
- [ ] **Step 5: 커밋** — 「검증: verify:redact 를 그림 일부·폼 안·인라인으로 넓힘 — 5단계 B2 과제 11」.

---

### Task 12: 전체 검증·사람 확인 목록·문서

**Files:**
- Modify: `docs/verification/stage5b2.md`(1절은 과제 1b 가 씀 — 2절부터: 명령 기록·기준 표·막힘 셈(까닭 모두)·성능·실제 Chrome·6절 사람 확인), `docs/stage5-notes.md`(「5단계 B2 를 마치며 — B3 에 넘길 것」), `README.md`(기능 목록 한 줄), 스펙 11장(묶음 B2 항목)

- [ ] **Step 1** — 한 번에 하나씩 `caffeinate -i` 아래(먼저 `pgrep` 확인), 명령·시간·최대 RSS(`/usr/bin/time -l`)·결과 기록: `npm test`, `npm run typecheck`, `npm run build`(첫 화면 JS 바이트 — B1 1,318,891B 와 비교, 그림 풀개가 **엔진 워커와 따로 갈라진 덩어리**로 나왔는지·첫 화면에 안 드는지), `npm run verify:redact`, `npm run verify:images`, `npm run verify`, `npm run verify:objects`, `npm run verify:lines`, `npm run perf:stage4`. 실제 FAIL 이 나오면 멈추고 보고(제품 코드를 이 과제에서 고치지 않는다).
- [ ] **Step 2** — 실제 Chrome(자기 탭, 포트 5183): (a) 스캔 CCITT 문서(kostat-lib-000000001921)의 쪽 가운데 영역 → [가리기 적용] → 진행률이 "문서를 여는 중" → `가리기 계산 n/N` 으로 줄지 않고 오름 → 확인 창의 "그림 일부 지움"·손실·크기 줄 → 적용 → 검은 상자와 그 둘레의 다시 쓴 그림이 원래와 같아 보임 → 내려받기; (b) 쪽 전체 폼 문서(deloitte-kr-ap-sust-01)의 줄 영역 → 막히지 않고 적용 → 글자층에서 그 글을 고를 수 없음·찾기에 안 잡힘; (c) 인라인 문서(archives-palgan-20060628). 엔진 워커가 `openjpeg.wasm`/`jbig2.wasm` 을 받았는지(네트워크 기록), 그림 풀개 덩어리가 처음 계산 때만 받아지는지. 스크린샷 `verification-out/stage5b2/`. 끝나면 `about:blank`, 서버 끔.
- [ ] **Step 3** — 문서: 검증 기록(6절 사람 확인 — 스펙 9.3 B 의 남은 것 + B2 몫: 다른 뷰어(Acrobat·미리보기)에서 다시 쓴 그림과 그 둘레가 같아 보이는지, 다른 추출기에서 폼 안 글이 없는지, 확인 창의 "일부 지움·통째로 지움" 문구를 사람이 읽고 오해가 없는지, 결과 칸 비움), 노트 「5단계 B2 를 마치며 — B3 에 넘길 것」(자리 표 — `RedactImageStore`·`surveyPage`·`readFormCalls`·`writeFormCopies`·`formObjectsKept` 를 B3 가 "남은 곳"으로 쓸 자리, 남은 위험, 고치지 않고 넘긴 작은 것, 사람 확인), README 한 줄, 스펙 11장 2026-12-28(또는 그 날) 묶음 B2 항목 — 이 계획의 D 가운데 스펙 글과 다르게 가거나 스펙이 정하지 않은 것: D2(JBIG2·문턱으로 뺀 형식은 통째로 지움), D3(두 걸음·책), D5(채움 값), D6(칸 — 기울인 그림은 넓게), D9(사본 상한 → 통째로 지움), D11(인라인을 AHx 로 다시 씀), D12(적용 쪽의 모든 폼을 펼침 — B1 의 틈), D13(맞춤 확인), D16(Subtype 없는 XObject 는 겹친 영역만 막고, 읽지 못한 `/Form` 은 쪽 전체 — 스펙 6.2 4행을 폼에 적용), D17(원래 폼의 둘째 걸음), D18(MCR·OBJR 바꾸기, 사본의 `/StructParents` 유지, MCR 로만 닿는 요소), D19(`formObjectsKept` 와 그 문구), D21(까닭 모두), D22(까닭 목록), D23(진행 단위와 "문서를 여는 중"·"가리기 준비 중"), D24(화소 검사의 제외 — 채운 칸 둘레로 좁힘, 스펙 6.4 의 "손실 압축 그림 상자" 제외보다 좁다), D33(줄 정보의 폼 안 글자 판정), D39(풀기 전 머리 확인·상한 읽기).
- [ ] **Step 4** — `npm test`·typecheck → 커밋 「문서: 5단계 B2 검증 기록과 넘길 것 — 5단계 B2 과제 12」.

## 의존 순서

1a → 1b → 2 → 3 → 4 → 5 → 6a → 6b → 6c → 7 → 8a → 8b → 8c → 9 → 10 → 11 → 12(17개). 모드 스위치(D34): 6a·8a 는 B1 동작 그대로 커밋되고, 6b(XObject)·6c(인라인)·8b(폼)가 차례로 켜며, 10 이 스위치를 지운다. (과제 1b 의 문턱이 `REWRITE_SUPPORT` 를 정하므로 6b 의 형식 시험은 그 결과를 따른다 — 꺼진 형식의 시험은 "통째로 지움"을 단언한다.)

## 알고 가는 위험

- **node 와 브라우저가 다른 풀개 길을 탄다**(JS 대체 vs wasm — 코드 사실 3.3). 과제 1b 의 Chrome 해시 대조가 형식마다 같음을 보이기 전까지는 "같은 표본"을 가정할 수 없다. 다르면 그 형식은 D2 로 꺼진다.
- **Chrome 화면의 DCT 는 브라우저 풀개로 그려질 수 있다**(D27) — 원래 그림과 다시 쓴 그림이 화면에서 미세하게 다를 수 있다. 문구가 알린다.
- **세션 기억이 첫 결과를 굳힌다**(D4): 데이터 실패는 그 세션 동안 굳는다. 풀개 **불러오기** 실패는 기억하지 않아(개정 1 M8) 다음 요청에서 결과가 달라질 수 있다 — 확인 창 셈과 내려받기 셈이 어긋나면 I10 비교가 "달라졌습니다"를 알리고, 확인 창에 "그림 풀개를 불러오지 못했습니다" 줄이 뜬다.
- **모드 스위치 중간 상태**(D34): 6a~8b 사이 커밋은 그림·폼 길의 일부만 켜져 있다. 브랜치 안에서만의 상태이고, 스위치는 과제 10 이 지운다 — 과제 10 이 빠지면 죽은 갈래가 남는다.
- **폼 사본이 쪽 내용 전체만큼 크다**: 막힌 폼의 48/65 가 쪽 넓이 90% 이상(코드 사실 2.4) — 사본은 사실상 쪽 내용 전체의 사본이다. 원래 폼을 다른 쪽이 그리면 파일이 그만큼 커진다(`formObjectsKept` 가 알린다).
- **무늬(Pattern)·Type3 글자 절차·주석 모양 안의 그림·폼**은 여전히 판정하지 않는다(B1 그대로 — 무늬는 막고, 주석은 통째로 뺀다). 그 안의 그림 그리기는 "다른 그리기"로 원래 그림을 붙잡을 수 있다(A 넘김: `isDrawnElsewhere` 가 무늬 참조를 세지 않는다) — 이때 ④ 의 수 판정이 FAIL 로 드러낸다(거짓 통과 쪽이 아님).
- **기울인 그림의 칸은 넓게 잡힌다**(D6) — 영역보다 넓은 띠가 채워진다. 그 띠는 다시 쓴 그림 상자 안이라 약속(6.4)에 어긋나지 않지만 눈에 보인다(검은 상자 둘레의 어두운 띠).
- **스텐실 뜻(D5)**: 명시적 `/Mask` 의 "칠하지 않음" 값은 과제 4 의 그리기 시험(PDF.js)으로만 확인한다 — poppler 대조는 과제 11 의 화소 검사가 한다.
- **JBIG2 는 통째로 지운다**(D2) — 코퍼스에 없어 사용자에게 보일 일은 드물지만, 스캔 문서에 흔한 형식이다. 후속 후보: JBIG2 픽스처를 얻으면 문턱을 다시 잰다.
- **copy 미리보기 바이트에 원래 그림·폼 스트림이 남는다**(D26 — B1 M9 와 같은 갈래).
- **진행률의 큰 칸**: 큰 JPX 하나(코퍼스 최대 node 1.5초)나 큰 그림의 `flateStream`(동기)은 한 칸 안에서 끊기지 않는다 — [취소]는 그 칸이 끝난 뒤에 듣는다.

## 스펙 덮개 확인(계획 작성자)

- 2.1 B2 줄: 폼 안 글자·그림을 그 그리기 사본에서(과제 7·8a·8b·8c), 일부 걸친 그림 풀어 다시 씀(4·5·6a·6b)·풀지 못하면 통째로(1a·6a·6b), 인라인(3·5·6a·6c). 2.2 인라인·폼 안 그림 편집은 여전히 넣지 않음(가리기에서만 지움).
- 2.3 B2: 첫 과제가 풀개 확인(1a·1b — 형식별 풀림 비율·표본 수·성분·깊이·실패 비율, Chrome 포함), 폼 복제·패치(7·8a·8b·8c), 그림 일부 다시 쓰기(4~6c), 인라인은 토크나이저의 `BI` 바이트 범위부터(3).
- 3.2 공유는 사본(D9·D15 — 6b·8b, 공유 자원 사전의 원래 폼 — D17 둘째 걸음 8b), 가리기는 마지막 걸음(B1 차례 그대로).
- 5.2 확인 창 셈 "그리기 지움 / 일부 지움 / 통째로 지움"(2·10), 막힘 까닭(10 — 모두).
- 5.5 [가리기 적용] 진행률 그림 단위·[취소]·10초 문구(6b·9·10 — D23), 늦게 불러오는 풀개(1a — 엔진 워커 덩어리, 12 가 잰다).
- 6.1-1(폼 안 글자 — 8a·8b), 6.1-2(일부 걸친 그림·인라인·사본 — 6a·6b, `/Alternates`·`/OPI`·`/Metadata` — 5·6b), 6.1-5(폼 안 대체 글·MCID — 8a·8b·8c, 줄 정보 — 8a D33), 6.2 B2 열(6a·8a — 풀지 못하면 통째로, 폼은 사본, 인라인 지움·다시 씀; 해석 못한 글자·`Tfs 0` 등은 그대로 막음).
- 6.3 같은 함수(D3 — 6a·6b·8b 의 셈 = 내려받기 셈 시험), 기억(D4 — 5·6b), 다시 쓴 그림의 채움·SMask·스텐실·DCT·CCITT·JPX·16비트·손실·크기(D5·D7·D8 — 1a·4·5·6b·10).
- 6.4 B2 몫: 폼 묶음 포함 글자 코드 없음(8b·11 ⑦, 공유 자원 사전으로 남는 원래 폼 — 8b 시험 13·11 ④), 일부 걸친 그림 표본 고정·옛 자료 없음(6b·11 ③④), 화소 제외 상자(D24 — 11).
- 9.1 B2 ①(1b·12) ②(8b·11) ③(6b·11 — 손실 원본은 PDF.js 그리기 길로 독립) ④(6b·8b·11 — 그림·마스크·폼 옛 스트림 수) ⑤(6b·11) ⑥(6c·11) ⑦(8a·11). 9.2 가리기(11·12). 9.3 B(12).
- 10-9(풀어서 Flate·통째로·알림 — 1a~6c·10). 11장 B1 항목(D6′ 쪽 막음 — 유지, D10 새 그림 — D10, D29 무늬 — 유지, `content-unreadable`·`/Subtype` 없는 XObject — D16, I10 — D20, D17 막히면 거절 — 유지, 5.5 진행 — D23).
