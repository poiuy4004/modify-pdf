# 2단계 검증 기록 (2026-12-07)

2단계(쪽 편집)의 마무리 검증(계획 과제 16)이다. 모든 경로는 저장소 기준 상대 경로다. 스크린샷과 검증 산출물은 `verification-out/`(git 제외)에
있다. 확인 환경: macOS, Node v26.7.0, Chrome 158(Playwright 격리 컨텍스트 — 창 1200×724, 화면 갱신 약 40Hz), poppler 26.08.0, 메모리 24GiB.
확인한 브라우저는 Chromium 하나뿐이다. 1단계 기록은 `docs/verification/stage1.md`.

## 1. 실행한 명령과 결과

| 명령 | 결과 |
|---|---|
| `npm test` | 시험 1,705개 가운데 1,705개 통과, 실패 0(커밋 75356aa 에서 다시 돌림) |
| `npm run typecheck` | 오류 0 |
| `npm run build` | 성공(청크 500kB 초과 경고 — 1단계부터 있던 것) |
| `npm run verify` (새 기준 전체 실행 — 커밋 75356aa 를 담은 사본, 다시 쓰기 검증 + 편집 열 검증) | 종료 코드 0, 613초, 최대 RSS 0.86GB. 다시 쓰기: 통과 66 · 실패 0 · SKIP 0. 편집 열: 통과 66 · 실패 0 · SKIP 0(허용되지 않은 SKIP 0), (사) ZIP PASS·PASS. 이 실행에서 다시 쓰기와 편집 열의 소요 시간은 따로 적어 두지 않았다 |
| `node scripts/perf-stage2.mjs <표본 3개>` | 엔진 수치(3절). 합성 문서 `verification-out/perf/perf-3000.pdf`·`perf-100.pdf` 를 만든다 |

`npm run verify` 는 이제 두 단계다: `scripts/verify-roundtrip.mjs`(1단계 그대로 — 고치지 않은 전체 다시 쓰기의 화소 비교)를 마치고
`scripts/verify-edits.mjs`(2단계 — 편집 열 검증)를 돈다. 편집 열만 돌리려면 `npm run verify:edits`(`-- --only=a.pdf,b.pdf`·`--fixtures-only`).
결과 파일: `verification-out/edits-<날짜>.md`·`.json`(같은 날 다시 돌리면 덮어쓴다).

## 2. 편집 열 검증 (`npm run verify:edits`, 스펙 6.2)

**방법.** 표본마다(fixture 8 + `samples/public` 58 = 66) 파일 이름의 FNV-1a 를 씨앗으로 30걸음의 편집 열을 만든다(`scripts/verify/edit-sequence.mjs`).
걸음마다 실행 취소 0.12·다시 실행 0.08, 나머지는 지우기·돌리기·옮기기·끼워 넣기·빈 쪽(A4·Letter) 다섯 종류를 같은 확률로 고르고, 빠진 종류가
있으면 끝에 채운다. 끼워 넣을 문서는 다섯이다(최종 검토 I3 로 늘림): fixture `en-times`·`ko-pretendard`, 열기 암호 fixture `ko-nanumgothic-open`
(끼워 넣으면 암호가 빠진다), 실행마다 만드는 꾸민 풍부한 문서 `stage2-rich.pdf`(값이 보이는 양식 위젯·책갈피·링크·구조 정보 — 위젯을 굳혀
들어온다. 3단계 과제 6 재검토 M-G 부터 고정 시드로 실행마다 같은 문서를 실행별 임시 폴더에 만들어 그 실행만 읽고, 끝에 `manual/` 로 옮긴다 —
같은 작업 트리에서 두 실행이 겹치면 서로의 rich 를 원본으로 읽던 경쟁을 없앴다), 공개 표본 `irs-fw9`(양식·XFA·구조 정보, `samples/` 가 없으면 뺀다). 같은 원본을 여러 번 넣으면 사본 id 이고, 열의 끝에서 마지막
상태에 쪽이 없는 끼워 넣을 문서를 하나씩 더 넣어 **문서마다 다섯을 모두 끼워 넣은 저장**을 본다. 그 상태를 엔진의 실제 저장 길(`buildDocument`)로
저장하고 문서마다 자식 프로세스 하나에서(동시에 돌리지 않음) 아래를 본다. 저장이 `EngineError` 로 거절되면 그 문서는 **FAIL** 이다
(`scripts/verify/edit-child.mjs` 의 `SAVE_REFUSALS` 에 이유와 함께 적은 문서만 SKIP — 지금 비어 있다).

| 기준 | 내용 |
|---|---|
| (가) count | 결과 쪽 수 = 상태의 쪽 수(poppler `pdfinfo`, PDF.js `numPages`) |
| (나) pixels | 결과의 쪽마다 원래 쪽(원본 파일의 그 쪽)과 화소 비교 — poppler 100dpi·PDF.js 같은 배율. 빈 쪽은 잉크 0. 돌린 쪽은 결정 P3 대로 결과의 `/Rotate` 를 원래 값으로 되돌린 사본을 원래 쪽과 견준다(poppler). PDF.js 는 원래 쪽을 결과의 절대 회전으로 그려 견주고, 다르면 되돌린 사본으로 한 번 더 견준다(아래) |
| rotate | 쪽마다 `/Rotate` = (원래 회전 + 더한 회전) mod 360, 빈 쪽 MediaBox = 고른 크기 |
| (라) leak | 원본마다(바탕·끼워 넣은 것, 같은 파일의 사본은 하나로) ① 지운 쪽의 글 줄(12자 이상) 가운데 **남는 쪽 어디에도 없는 것**이 결과의 글자 추출에도, 파일 안(풀어 낸 스트림·문자열)에도 없을 것 — 파일 안에서만 나온 줄은 결과의 문서 수준 객체(문서 정보·XMP·첨부·글꼴 프로그램) **안에만** 있거나 원본의 남는 쪽 내용에도 있으면 세지 않는다 ② **지운 쪽에서만 닿는 스트림의 내용 해시와 문자열**(남는 쪽은 내용이 부르는 자원 이름만 따라감 — 나눠 쓰는 자원 사전의 지운 쪽 전용 그림·글꼴도 봄)이 결과의 어느 간접 객체에도 없을 것 ③ 쪽 나무 밖 쪽 객체가 빈 껍데기이고 구조 요소 `/Pg` 가 결과의 쪽만 가리킬 것 (`scripts/verify/leak-objects.mjs`·`leak-check.mjs` — 최종 검토 I2·m6, 예전의 객체 수 비교를 대신함) |
| targets | 바탕의 책갈피(펼친 차례의 제목·대상)와 이름 있는 목적지 가운데 지운 쪽을 가리키지 않는 것이 결과와 같고, 결과의 쪽마다 링크 대상이 "원본 그 쪽의 링크 가운데 남은 쪽을 가리키던 것을 결과 자리로 옮긴 것"과 같을 것(끼워 넣은 쪽끼리는 같은 사본 안에서) (`scripts/verify/edit-targets.mjs` — 최종 검토 I3) |
| (마) undo | 이력을 처음까지 되돌린 상태가 원본 그대로(`isPristine`)이고 그 저장이 원본 바이트와 같을 것 |
| (바) crypt | 열기 암호 문서: 암호 없이 열리지 않고, poppler 가 읽은 문서 정보 칸(제목·만든 프로그램·만든 날 등)과 PDF.js 가 읽은 카탈로그 `/Lang`·문서 정보가 원본과 같고, 결과의 책갈피 제목이 원본 책갈피 제목 가운데 있을 것(문자열을 다시 암호화하지 않으면 뷰어가 엉뚱한 글로 읽는다 — 최종 검토 I3). 고치지 않은 다시 쓰기도 같은 비교 + 책갈피 같음 + poppler 오류 줄 0. 편집 제한 문서: `restrictions-removed` 알림 |
| popplerErrors | 결과의 poppler 오류 줄 수 ≤ 원본 |
| (사) ZIP | 나누기(2쪽씩)의 ZIP 이 `unzip -t` 통과, 파일마다 쪽 수·글이 그 범위와 같고 **다른 조각의 쪽에서만 닿는 내용(글 줄·스트림 해시·문자열)이 없음**(최종 검토 m6) — 꾸민 풍부한 문서(10쪽)와 첫 6~60쪽 표본 |

**종료 코드**(최종 검토 I1): 실패한 문서, **허용되지 않은 SKIP**(시간·메모리 한도, 엔진이 열지 못함, PDF.js 단계가 끝나지 못함 — 크기 한도와
`SAVE_REFUSALS` 만 허용), PASS 가 아닌 (사) 가운데 하나라도 있으면 1. 보고서 머리에 SKIP 내역을 적는다. 전에는 저장 거절이 SKIP·종료 코드 0 이라
"정상 문서의 저장이 거절되는 회귀"를 보고서를 사람이 읽어야만 알 수 있었다.

**FLAKY**(3단계 과제 6 재검토 M-G): PDF.js 에서 다시 그리기(5번)를 다 써도 다른 쪽은 새 Chrome 에서 원본·결과를 4번씩 그려 대조한다. 그림이
그릴 때마다 갈리고 결과 그림 하나가 원본 그림 하나와 화소까지 같으면 그 쪽을 그리기 흔들림으로 보고, 다른 실패가 없는 문서는 FLAKY 로 따로 센다
(종료 코드에 넣지 않고 보고서 머리·끝줄에 수를 적는다). 결과 그림이 원본의 어느 그림과도 다르면(1화소라도 — 변이로 확인) 실패 그대로다.
poppler 비교와 저장 바이트 검사(지운 내용·되돌리기·암호 등)는 그대로 엄격하다. 보고서의 화소 실패 문구는 "다른 쪽 n개(쪽 번호 …)" 다
(전에는 "다른 쪽 1: 25" 처럼 개수와 쪽 번호가 헷갈렸다).

### 결과

**새 기준 실행(1절의 `npm run verify`, 커밋 75356aa)**: 종료 코드 0, 613초. 다시 쓰기 통과 66 · 실패 0 · SKIP 0, 편집 열 통과 66 · 실패 0 · SKIP 0
(허용되지 않은 SKIP 0), (사) ZIP PASS·PASS. 지운 바탕 쪽 374개, 고유 줄 11,283개, 지운 쪽에서만 닿는 스트림 2,145개를 결과 전체에서 내용 해시로 찾았다
(없음을 확인). 다른 점: PDF.js 를 다시 그려서 통과한 쪽 1, 지운 링크 테두리만 다른 쪽 4, PDF.js 회전 그리기 차이 1. 첫 전체 실행(0868c81)은 종료 코드 1 이었다 —
`ko-nanumgothic-restricted` 의 leak 판정이 "암호를 풀 수 없는 문서"로 실패했고, 원인은 엔진이 아니라 검사 쪽이 편집 제한 문서의 원본을 암호 없이 읽으려 한 것이라
엔진과 같은 규칙(제한만 걸린 문서는 빈 암호)으로 읽게 고쳤다(f2ad74c). 이 실행에서 따로 세지 않은 것: 기준별 쪽 수(count·pixels·rotate 등)·비교한 쪽 수·leak SKIP 수·
글자로 확인하지 못한 쪽 수·기준별 RSS.

**옛 기준(커밋 57311ef)의 마무리 실행**: 522초, 통과 66 · 실패 0 · SKIP 0. 기준별 count 66 / pixels 66 / rotate 66 / leak 52·SKIP 14 / undo 66 / crypt 2·SKIP 64 /
popplerErrors 66. 비교한 쪽 2,650, PDF.js 다시 그려서 통과한 쪽 2, 지운 링크 테두리만 다른 쪽 1, PDF.js 되돌린 사본 재비교로 같아진 쪽 0, 지운 바탕 쪽 338·
찾은 고유 줄 8,641·글자로 확인하지 못한 쪽 40. 이 수치는 새 기준(targets·지운 쪽 전용 스트림 해시·끼워 넣을 문서 다섯)이 아니라 옛 기준의 것이다.
아래 1차·2차 실행도 옛 기준에서 본 것과 고친 것이다.

- 1차 전체 실행(386초): 통과 41 · 실패 25. 실패는 (라) 24건·(나) 2건이었고, 모두 검사 쪽의 거짓 양성이었다 — 엔진은 고치지 않았다.
  - (라) 글자 추출: "그 쪽에만 있는 줄" 판정이 줄 단위로만 같은지 봐서, 다른 쪽의 더 긴 줄 안에 든 줄(`(개정 2015.12.31)`)·쪽 끝과 다음 쪽 머리가
    우연히 이어진 글(`2025 SAMSUNG SDI 지속가능경영보고서`)을 지운 내용으로 셌다 → 다른 쪽 글 어디에든(줄 바뀜을 건너서도) 들어 있으면 빼고,
    결과 글은 쪽(`\f`)마다 따로 견준다(`scripts/verify/leak-check.mjs`, 시험 `leak-check.test.mjs`).
  - (라) 파일 안: 바탕 문서가 쪽 밖에 들고 있어 결과에 그대로 남는 글 — 문서 정보(`Request for Taxpayer`), XMP, 글꼴 프로그램 안의 저작권 글
    (`(c) 2011 Olivier Hallot`) — 에서 나온 줄이었다 → 그 글(당시 `documentLevelText`, 지금은 `scripts/verify/doc-level.mjs` 의 `docLevelObjects`·`docLevelOf`)에 든
    줄은 파일 안 검사에서만 빼고, 글자 추출에서 나오면 여전히 센다. 한계: 지운 쪽만 쓰던 글꼴이 남았는지는 이 줄 검사가 아니라 (그때는) 객체 수 비교와 엔진 시험이 봤다.
    객체 수 비교는 최종 검토 I2 로 없앴고, 지금은 `scripts/verify/leak-objects.mjs`(지운 쪽 전용 스트림의 내용 해시·문자열)가 맡는다.
  - (나) arxiv-1706.03762 2쪽(poppler 984화소): 지운 쪽을 가리키던 녹색 테두리 링크를 지운 자리(스펙 5.2 로 받아들인 한계, 과제 7 검토 Minor 5).
    링크를 지운 저장(`links-removed`)에서 처음 비교가 다른 쪽만 주석을 숨겨(`pdftoppm -hide-annotations`) 다시 견주고, 같으면 같음으로 두되
    보고서에 「지운 링크의 테두리만 다른 쪽」으로 따로 센다(`scripts/verify/edit-pixels.mjs`).
  - (나) gimhae-p02552-202601 1쪽(PDF.js 1화소, 180° 돌린 쪽): 엔진을 거치지 않은 원본에 pdf-lib 로 `/Rotate 180` 만 적은 파일도 PDF.js 의
    보기 회전 그림과 1화소가 다르고, 같은 비교를 되풀이하면 같을 때도 다를 때도 있었다(실험 3회). PDF.js 의 회전 그리기 차이로 보고, 돌린 쪽이
    다르면 회전을 되돌린 사본(원래 `/Rotate`)으로 한 번 더 견준다(`scripts/verify-edits.mjs` `recheckRotatedPdfjs`). 회전 값은 rotate 기준이 따로 본다.
- 고친 뒤 2차 전체 실행(408초): 통과 65 · 실패 1(gimhae PDF.js 1화소 — 되돌린 사본 재비교를 넣기 전). 기준별: count 66 / pixels 65·1 / rotate 66 /
  leak 52·0·SKIP 14 / undo 66 / crypt 2·SKIP 64 / popplerErrors 66. 비교한 쪽 2,650, 지운 바탕 쪽 338, 찾은 고유 줄 8,641,
  글자로 확인하지 못한 쪽(고유 줄 없음) 40, 지운 링크 테두리만 다른 쪽 1, (사) ZIP PASS·PASS, 최대 RSS 자식 715 MiB·Chrome 1,715 MiB.
- leak SKIP 14 는 지운 바탕 쪽이 없거나(편집 열이 지운 쪽을 모두 되돌림) 지운 쪽에 고유 줄이 없는 문서다. crypt SKIP 64 는 암호 문서가 아닌 문서.

### 대조군(검사가 실제로 실패를 잡는지)

| 대조군 | 바꾼 것(검사 뒤 되돌림) | 결과 |
|---|---|---|
| ① 지운 쪽 버리기를 끔(옛 기준 — 객체 수 비교가 있던 때) | `src/engine/build.ts` 의 `hollowStrayPages` 호출을 주석으로, `sweepWithReach` 대신 버리지 않는 `reachableFromTrailer` | 4문서(wsu-rules·irs-fw9·nabo·rfc9110) 모두 **(라) FAIL**: 객체 수가 줄지 않음 4/4, 파일 안 글 1/4(irs-fw9). 나머지는 글꼴이 글자를 코드로만 들고 있어 글 줄 검사로는 보이지 않고 객체 수가 잡았다 |
| ② 회전을 적용하지 않음 | `src/engine/build-pages.ts` 에서 상태의 회전을 더하지 않음 | 3문서(gimhae·irs-fw9·wsu-rules) 모두 **rotate FAIL**(쪽마다 기대 값), **(나) FAIL**은 90°·270° 쪽(크기가 달라 PDF.js 가 잡음). 180° 쪽은 결정 P3(되돌려 견주기)라 화소로는 잡지 않고 rotate 기준이 잡는다 |

두 대조군 모두 끝난 뒤 백업으로 되돌렸고 `git diff src/engine/build.ts src/engine/build-pages.ts` 가 비어 있음을 확인했다.

**최종 검토 대조군(2026-12-13)**: 최종 검토(엔진·검증)가 "verify 가 초록인데 엔진 회귀를 놓친다"고 짚은 변이를 검증용 임시 사본(worktree)에만
넣고 6 문서(`arxiv-1706.03762`·`irs-fw9`·`lo-GS5204-writer`·`ko-nanumgothic-open`·`foreigninvestment-au-kor`·`nyc-hipaa-ko`)로
`node scripts/verify-edits.mjs --only=…` 를 돌렸다. 고치기 전 = `afa9c96`(이 수정 전 검증), 고친 뒤 = `0868c81`. 변이마다 엔진 파일만
`git checkout` 으로 되돌렸다(커밋에 들어가지 않음).

| 변이 | 넣은 것(`src/engine/`) | 고치기 전 | 고친 뒤 |
|---|---|---|---|
| (변이 없음) | — | 6 PASS, 종료 0 | 6 PASS, 종료 0 |
| M2b 자원 정리·확인 끔 | `build.ts` 의 `pruneSharedResources(…)`·`assertTargetsGone(…)` 를 끔 | 6 PASS, **종료 0(놓침)** | lo FAIL(leak — 지운 쪽에서만 닿던 그림 스트림 11개), 종료 1 |
| M6 문자열 다시 암호화 끔 | `rewrite-io.ts` `saveRewrite` 에서 `withStringEncryption` 을 거치지 않음 | 6 PASS, **종료 0(놓침)** | ko-nanumgothic-open FAIL(crypt — PDF.js 가 읽은 `/Lang` 이 깨진 글), 종료 1 |
| M7 굳힌 위젯 위치 +3 | `build-flatten-geom.ts` `placement` 의 e + 3 | 6 PASS, **종료 0(놓침)** | 6/6 FAIL(pixels), 종료 1 |
| M8 책갈피 경유 누출 | `build-dependents.ts` `pruneOutline` → 0, `build.ts` 의 `hollowStrayPages`·`assertTargetsGone`·`assertRemovedStreamsGone` 끔 | 2/6 FAIL(leak — 글 1줄씩), 종료 1 | 4/6 FAIL(ko-open leak, arxiv targets, foreigninvestment targets+leak, lo targets+leak), 종료 1 |
| M9 지운 쪽 링크 남김 | `build-dependents.ts` `pruneLinks` → 0 | 6 PASS, **종료 0(놓침)** | 2/6 FAIL(arxiv·lo targets), 종료 1 |
| M10 구조 정보 정리 끔 | `build-dependents.ts` `settleStructure` → `{ tagsRemoved: false, whole: false }` | 5 PASS + irs-fw9 SKIP(`unsafe-remnant`), **종료 0(놓침)** | 3/6 FAIL(irs-fw9 저장 거절 `unsafe-remnant`, foreigninvestment·lo leak), 종료 1 |

M7 은 끼워 넣은 쪽의 위젯 굳히기만 바꾸므로(바탕 쪽 위젯은 굳히지 않는다) 다른 쪽은 끼워 넣은 rich 의 위젯 쪽이다 — 고치기 전에는 끼워 넣을
문서에 위젯이 없었다(`irs-fw9` 만으로는 빈 칸의 모양이 보이지 않아 잡지 못했다 — 그래서 값이 보이는 `stage2-rich.pdf` 를 더했다).
M6 은 열기 암호 바탕 문서에서만 드러난다(6 문서 가운데 하나). pdf-lib 는 객체 스트림 안 문자열(문서 정보)은 스트림째 암호화하므로 poppler 의
문서 정보 비교로는 같고, 객체 스트림 밖의 카탈로그 `/Lang` 을 PDF.js 로 읽어야 드러난다.

## 3. 성능 (스펙 6.3)

### 엔진(Node, `node scripts/perf-stage2.mjs`)

| 문서 | 쪽 | 크기 | 열기 | 정규화본 | 쪽 하나 지운 저장(3회) |
|---|---|---|---|---|---|
| perf-3000.pdf(합성) | 3,000 | 3.0MB | 84ms | 125ms | 173·112·104ms |
| perf-100.pdf(합성) | 100 | 0.1MB | 4ms | 3ms | 3·3·4ms |
| nabo-fid1345.pdf | 120 | 1.1MB | 9ms | 7ms | 7·6·6ms |
| samsung-sr-2025-kr.pdf | 87 | 10.3MB | 70ms | 75ms | 87·81·89ms |
| kostat-lib-000000001921.pdf | 777 | 21.8MB | 116ms | 128ms | 111·93·87ms |

최대 RSS 728 MiB. 한 프로세스에서 차례로 쟀으므로 뒤 문서는 JIT 가 데워진 수치다.

### 화면(preview, `vite build` 결과 — 2단계 5282, 1단계 병합 7745595 의 worktree 빌드 5283)

**여는 비용(1단계 대비).** 파일을 넣고부터 첫 쪽 그림이 붙고 `aria-busy` 가 풀릴 때까지(페이지 안 rAF 로 잼, 3회), 열고 2.5초 뒤 GC 한 주 스레드 힙 증가.

| 문서 | 1단계 첫 쪽 | 2단계 첫 쪽 | 1단계 힙 | 2단계 힙 |
|---|---|---|---|---|
| nabo-fid1345.pdf(1.1MB, 120쪽) | 112~130ms | 132~137ms | +1.5~2.0MB | +2.3~2.5MB |
| samsung-sr-2025-kr.pdf(10.3MB, 87쪽) | 267~290ms | 358~361ms | +2.3~2.5MB | +2.5~2.7MB |
| kostat-lib-000000001921.pdf(21.8MB, 777쪽) | 265~271ms | 453~469ms | +6.5~6.7MB | +7.1~7.3MB |
| perf-3000.pdf(3.0MB, 3,000쪽) | 284~290ms | 544~621ms | +21.7~21.8MB | +23.9~24.0MB |

- 늘어난 시간의 원인(dev 서버에 임시 표시를 넣어 잰 것, 뒤에 지움): 엔진 열기(samsung 약 200ms, perf-3000 약 120ms) → 정규화본 만들기
  (약 85·125ms) → PDF.js 로 정규화본 다시 열기(약 5·25ms) → 쪽 크기 맞대기(약 2·125ms — 3,000쪽은 `getPage` 3,000번). 모두 과제 2b 규칙
  (보이는 것 = 저장되는 것, 정규화본의 쪽 맞대기)이 요구하는 단계라 줄이지 않았다. 정규화본 그림은 원본보다 느리지 않다(1단계 앱에 정규화본을
  넣어 열면 311~350ms, 원본 308~311ms).
- 낭비로 본 것은 없었다. 다만 처음 재던 방식(Playwright `waitForSelector`)은 기다림의 폴링 간격 때문에 2단계를 약 786ms 로 크게 잡았다 —
  페이지 안에서 잰 값이 위 표다.
- 워커(PDF.js·엔진)의 메모리는 재지 못했다(CDP 의 워커 세션 연결이 이 환경에서 되지 않음). 엔진 쪽 메모리는 Node 수치(RSS 728 MiB)로 갈음한다.
  2단계는 PDF.js 워커가 원본 대신 정규화본을 들고, 엔진 워커가 파싱한 원본을 든다.

**썸네일 스크롤(3,000쪽).** 휠 40번(900px)과 먼 자리로 30번 건너뛰기 동안 rAF 간격 50ms 초과 0(1단계·2단계 모두, 최대 33ms),
`longtask` 0, `long-animation-frame` 0. 과제 11 의 53~73ms 긴 프레임은 이 환경에서 재현되지 않았다(원인을 따로 찾지 못함 — 화면 갱신이 약 40Hz
라 그때와 조건이 다를 수 있다).

**편집 반응(Event Timing `duration` = 입력부터 다음 그리기까지, 8ms 단위).**

| 동작 | 777쪽(kostat) | 3,000쪽(perf-3000) |
|---|---|---|
| 쪽 하나 지우기(Delete) | 48ms | **104ms**(긴 작업 70ms) |
| 돌리기(⌘]) | 32ms | 96ms |
| 한 칸 옮기기(Alt+↓) | 32ms | 72ms |
| 실행 취소 / 다시 실행 | 32 / 32ms | 88 / 72ms |
| 모두 선택(⌘A) | 24ms | 64ms |
| 모두 돌리기 / 그 실행 취소 | 40 / 40ms | **120 / 128ms**(긴 작업 77·79ms) |
| 맨 뒤로 옮기기(Alt+End) | 40ms | **136ms**(긴 작업 75ms) |

3,000쪽의 네 동작이 기준(100ms)을 넘었다(위 표는 과제 16 의 수치).

**원인(최종 검토 I-3 으로 고침).** 처음 이 자리에 적은 「편집 반영의 레이아웃 효과 두 곳(`useRelayoutScroll`·썸네일 `focus()`)이 큰 레이아웃을
한 편집에 두 번 치른다」는 재현되지 않았다. 최종 검토의 추적(CDP `devtools.timeline`, preview, perf-3000.pdf)에서 지우기·실행 취소·맨 뒤로
옮기기·그 취소 모두 keydown 안의 **큰 스타일 계산 1번(약 3,000요소, 약 40ms) + 큰 레이아웃 1번(약 15,000객체, 약 30ms)** 뿐이고, 두 번째 큰
레이아웃은 없었다. 비용의 뿌리는 **편집 한 번이 약 6,000개 요소를 모두 고쳐 쓰는 것**이다 — 지우기 한 번에 썸네일 약 3,000개의 번호 글자·
`aria-label`·`data-thumb-pos`, 문서 쪽 자리 약 3,000개의 인라인 `style`(top)·`aria-label`(「n쪽 / 전체 N쪽」)이 바뀐다. 그 위에 React 의
비교·커밋 시간이 더해진다. 그래서 효과 순서를 바꾸는 고침은 하지 않는다(줄일 두 번째 레이아웃이 없다).

**최종 수정: 썸네일 항목의 `content-visibility: auto`.** 화면 밖 썸네일 항목은 안을 레이아웃·칠하기 하지 않게 했다
(`src/ui/ThumbnailPanel.css` `.thumbs__item`). 항목 높이는 안을 재지 않고 식으로 정한다(그림 높이를 항목마다 인라인 `--thumb-h` 로 주고 항목
꼴을 더함 — `.thumbs__rest` 와 같은 식). `contain-intrinsic-block-size` 를 쓰지 않은 까닭: Chrome 은 `content-visibility: auto` 에 기억된 크기를
함께 써서, 건너뛰는 동안 모두 돌리기로 그림 높이가 바뀌면 화면 밖 항목에 옛 높이가 남았다(섞인 크기 30쪽에서 19개 항목, 예: 122.6px 이어야 할
항목이 216.6px). `height` 로 정하면 기억된 크기를 쓰지 않는다. 칠하기 가둠이 포커스 고리를 위아래에서 잘라 `overflow-clip-margin` 으로 넓혔다.

확인(preview·dev, 설치된 Chrome):
- 높이: 섞인 크기 30쪽에서 끝까지 굴려 크기를 기억시킨 뒤 모두 돌리기·실행 취소 — 식과 다른 항목 0.
- 끌어 놓을 자리: 끄는 동안의 줄 자리와 실제 항목 틈 가운데의 차이 — 섞인 크기 30쪽 0.003~0.004px, 3,000쪽(저절로 스크롤로 약 29,000px 내려간
  130~134번째 틈) 0.013~0.037px. 바꾸기 전 빌드(afa9c96)도 같은 자리에서 0.025~0.037px 이라 레이아웃 단위(1/64px) 반올림이 쌓인 것이고 이번
  변경과 무관하다. 놓으면 그 틈으로 옮겨진다(「1쪽을 132번째 자리로 옮겼습니다」).
- 패널 키보드(End·PageUp·↑)로 화면 밖 항목에 포커스 → 보이는 자리로 스크롤되고 그림이 붙는다(IntersectionObserver). 문서에서 2,200쪽으로
  이동 → 패널이 따라가 그 항목이 보이고 그려진다. 포커스 고리가 잘리지 않는다(`verification-out/stage2/final-fix/cv-04-focus-ring.png`).
- 확인하지 못한 것: 브라우저 찾기(Ctrl+F)로 화면 밖 썸네일 번호를 찾는 동작(Playwright 로 브라우저 찾기 막대를 다룰 수 없다 — 사양상
  `content-visibility: auto` 의 내용은 찾기 대상이다). 앱의 찾기는 문서 글자를 찾으므로 영향이 없다.

**앞뒤 비교(같은 부하, preview, perf-3000.pdf, Event Timing `duration` — 8ms 단위, 동작마다 5번의 가운데값).** 바꾸기 전(afa9c96)과 후(4cc516c)를
같은 시간대에 번갈아 쟀다(후 → 전 → 후 → 전). load average 10.5~11.3(조용해지지 않아 조용한 때의 수치는 없다 — 절대값은 과제 16 표보다 크다).

| 동작 | 전 1회차 | 후 1회차 | 후 2회차 | 전 2회차 |
|---|---|---|---|---|
| 쪽 하나 지우기(Delete) | 120ms | 96ms | 96ms | 120ms |
| 그 실행 취소 | 136ms | 120ms | 112ms | 136ms |
| 모두 돌리기(⌘A, ⌘]) | 136ms | 128ms | 120ms | 128ms |
| 모두 돌리기의 실행 취소 | 136ms | 120ms | 120ms | 128ms |
| 맨 뒤로 옮기기(Alt+End) | 144ms | 112ms | 112ms | 144ms |
| 맨 뒤로 옮기기의 실행 취소 | 200ms | 152ms | 152ms | 176ms |

편집 한 번에 8~48ms 줄었다(레이아웃 몫). 이 부하에서 지우기만 100ms 안이고 나머지는 여전히 넘는다. 남은 몫은 약 6,000요소의 스타일 다시
계산과 React 커밋이다. 다음 단계의 고침 후보(시험하지 않음): ① 문서 쪽 자리 가상화(보이는 범위 밖은 자리만 두기), ② 쪽 자리 `aria-label` 에서
전체 쪽 수를 빼 편집마다 모든 이름표가 바뀌지 않게, ③ 썸네일 번호를 CSS counter 로 그려 글자 변경을 없애기. 777쪽은 모두 48ms 이하(과제 16).

**끌기(3,000쪽).** 썸네일을 눌러 끄는 동안과 놓은 뒤 `longtask` 0·`long-animation-frame` 0, 누름 이벤트 32ms. 과제 13 의 끌기 시작
67·83ms 는 재현되지 않았다. (Playwright 마우스로 끌었다 — 실제 마우스는 7절.)

**저장(앱의 내려받기 길 = 엔진 웹 워커, ⌘S 부터 내려받기 시작까지, 쪽 하나 지운 상태).**

| 문서 | 시간 | 비고 |
|---|---|---|
| perf-100.pdf(100쪽) | 11ms | 기준 2초 안 |
| nabo-fid1345.pdf(120쪽) | 15ms | |
| samsung-sr-2025-kr.pdf(87쪽, 10MB) | 93ms | |
| kostat-lib-000000001921.pdf(777쪽, 22MB) | 223ms(만들기 181ms + 확인 창) | 내려받기 전 확인 창(태그·책갈피 알림) |
| rfc9110.pdf | 345ms(만들기 282ms + 확인 창) | 확인 창 |
| irs-fw9.pdf | 61ms(만들기 33ms + 확인 창) | 확인 창 |
| perf-3000.pdf(3,000쪽) | 129ms | |

**끼워 넣기.** 3,000쪽 문서에 samsung-sr-2025-kr.pdf(10MB, 87쪽)를 넣기: 파일을 고르고 썸네일이 3,087개가 될 때까지 620ms.

**나누기 500개.** 3,000쪽을 6쪽씩(미리보기 「파일 500개: 1–6쪽, …, 2,995–3,000쪽」): 누르고 ZIP 내려받기 시작까지 23.0초, ZIP 3.5MB·파일 500개
(`unzip -l`). 진행 막대와 취소가 보이는 작업이다(스펙 5.5).

## 4. 보안 정책

preview(5282)와 dev(5281)에서 마무리 흐름(4절 끝) 동안 앱 출처 밖으로 나간 요청 0(`blob:`·`data:` 제외, Playwright `request` 사건).
preview 응답의 CSP: `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; connect-src 'self'; …`
(1단계와 같음, `src/config/`). dev 서버는 CSP 헤더를 붙이지 않는다(1단계와 같음).

**마무리 흐름**(apple-app-iphone-korean-v5.4.pdf, 10쪽): 열기 → 2쪽 지우기 → 돌리기 → 옮기기 → 끼워 넣기(ko-pretendard) → 빈 쪽 → 실행 취소 →
다시 실행 → 내려받기(11쪽) → 추출(1쪽) → 나누기(5쪽씩, ZIP 3개). dev·preview 모두 끝까지 됐고 콘솔 오류 0, 페이지 오류 0
(경고는 PDF.js 의 「Bad value, for custom key "AAPL:Keywords"」 — 표본의 문서 정보). 스크린샷 `verification-out/stage2/task16/flow-dev.png`·`flow-preview.png`.

## 5. 접근성·키보드

| 항목 | 결과 | 근거 |
|---|---|---|
| 탭 순서(편집 화면) | 도구 모음(문서 도구, 한 칸) → 쪽 편집 작업 줄(한 칸) → 쪽 목록(listbox) → 안내 닫기 단추들 → 문서 영역 | Tab 기록 |
| 작업 줄 안 | → 로 왼쪽 회전 → 오른쪽 회전 → 삭제 → 빈 쪽 추가 → PDF 끼워 넣기 → 추출 → 나누기 → (처음으로), Home 은 처음. 이름은 대상이 드러남(「선택한 1쪽 삭제」「120쪽 뒤에 빈 쪽 추가」「PDF 끼워 넣기 — 120쪽 뒤에 넣기」) | 키 기록 |
| 키보드만으로 모든 2단계 기능 | 목록에서 ↓·Space·Shift+↓ 선택, ⌘] 돌리기, Alt+↓·Alt+End 옮기기, ⌘Z·⌘⇧Z, Esc, Delete. 작업 줄 Enter 로 빈 쪽·추출(내려받기)·나누기(대화상자 — 라디오·숫자 입력·나누기·닫기를 Tab 이 돌고 Esc 로 닫힘, 포커스는 [나누기]로 돌아옴), [PDF 끼워 넣기] Enter 는 파일 선택 창을 연다(Playwright 가 파일 선택 창 사건을 받음 — 실제 OS 창은 7절), ⌘S 내려받기. 모두 됨 | `.playwright-mcp` 아래 임시 스크립트로 기록(커밋 안 함) |
| 편집 뒤 포커스 | 옮기기 뒤 옮긴 쪽을 따라감(3쪽→4쪽→120쪽), 지우기 뒤 이웃 쪽(120→119), 빈 쪽·끼워 넣기 뒤 작업 줄의 같은 단추(이름이 새 대상으로 바뀜) — body 로 떨어진 적 0 | 키 기록 |
| 알림(`role=status`, polite) | 「쪽 2개를 오른쪽으로 돌렸습니다」「쪽 2개를 3번째 자리부터 옮겼습니다」「120쪽을 삭제했습니다」「실행 취소했습니다」「빈 쪽을 121번째 자리에 넣었습니다」「en-times.pdf 의 쪽 1개를 121번째 자리에 넣었습니다」「…-추출.pdf를 저장했습니다.」「…-나누기.zip를 저장했습니다.」 | 상태 영역 글 |
| 역할·이름·상태 | 쪽 목록 `listbox`(「쪽 목록」, `aria-multiselectable=true`), 항목 `option`(「n쪽」, `aria-selected`), 도구 모음 2개(「문서 도구」「쪽 편집」), 막힌 단추 `aria-disabled`(작업 줄은 이름에 이유), 진행 막대 `role=progressbar`+`aria-valuenow`(`src/ui/ProgressBar.tsx`), 내려받기 전 확인은 `alertdialog` | DOM 조회·코드 |
| 포커스 표시 | 탭 정지점 모두 2px 실선 accent. 목록 항목은 포커스 링 + 선택 표시(체크 동그라미·굵은 테두리)가 따로 | 계산된 스타일, `verification-out/stage2/task16/a11y-selected.png` |
| 새 색의 대비(2단계에서 더한 쓰임, 토큰 계산) | 흰 글자/accent(끌기 배지) 5.81, accent 선/bg(놓을 자리) 5.32, accent 선/surface 5.81, text/선택 바탕(accent 16%) 13.04, accent 테두리/선택 바탕 4.58, warn-text/warn-bg 7.36, warn-text 테두리/warn-bg 80% 7.48, accent 점선/surface 5.81 — 모두 기준(글 4.5, 선·도형 3) 충족. 브라우저의 계산값(선택 항목 바탕 `rgb(238,243,252)`, 포커스 `2px solid rgb(31,95,209)`)이 토큰과 같다 | 계산 |
| 200% 확대 | 창 폭 절반으로 흉내: 700px·640px(1400·1280px 창의 200%) 넘침 0. 600px(1200px 창의 200%)에서는 도구 모음의 [내려받기]가 35px 밖으로 나간다 — 1단계 빌드도 똑같고(같은 머리줄), 1단계가 지원 범위로 둔 640px 밖이라 고치지 않았다(실제 브라우저 확대는 확인하지 못함) | `a11y-zoom200.png`, `zoom200-stage1.png`·`zoom200-stage2.png` |
| `prefers-reduced-motion` | 줄이는 규칙이 있는 곳: `.edit-toast`, `.spinner`, `.skeleton`, 전역 `*`. 흉내 켠 뒤 움직이는(애니메이션·전환 0.01초 넘는) 요소 0 | CSSOM·계산된 스타일 |
| 강제 색(forced-colors 흉내) | 선택한 쪽은 체크 동그라미와 굵은 테두리로, 포커스는 시스템 색 2px 실선으로 구분됨 | `a11y-forced-colors.png` |

## 6. 수동 확인용 파일 (`verification-out/manual/`)

`npm run verify` 가 만든다(`scripts/verify/edit-manual.mjs`, 편집 열 결과는 `verify-edits.mjs`).

| 파일 | 암호 | 볼 점 |
|---|---|---|
| `<fixture 이름>.edited.pdf`(8개) | ko-nanumgothic-open 만 `test1234` | 편집 열 결과. 보고서(`edits-<날짜>.md`)의 그 문서 편집 열과 쪽 수·순서가 맞는지 |
| stage2-rich.pdf | 없음 | 꾸민 풍부한 문서(10쪽 — 책갈피·링크·양식·구조 정보) 원본 |
| stage2-rich-deleted-3-8.pdf | 없음 | 위에서 3·8쪽을 지운 결과: 지운 쪽을 가리키던 책갈피·링크가 빠지고 나머지는 남은 쪽으로 가는지, 양식 칸이 남은 쪽에서 채워지는지 |
| stage2-form-inserted.pdf | 없음 | 양식 문서를 en-times 1쪽 뒤에 끼워 넣은 결과: 끼워 넣은 양식은 모양이 굳어(결정 P4) 칸으로 고칠 수 없다 |
| stage2-encrypted-edited.pdf | `test1234` | 열기 암호 문서를 편집(끼워 넣기·돌리기)한 결과: 같은 암호를 묻고 그 암호로 열리는지 |
| stage2-rich-split.zip | 없음 | 나누기(2쪽씩) ZIP: 압축을 풀고 파일 이름·쪽 범위 |

## 7. 사람이 해야 하는 확인

앱은 `npm run build && npm run preview`.

1. **Acrobat·미리보기**: 6절 파일을 Adobe Acrobat Reader 와 macOS 미리보기로 열어 책갈피(이동하는 쪽), 링크(누르면 가는 쪽), 양식(칸 값·끼워 넣은 양식이 굳었는지), 암호(`test1234`)를 본다.
2. **Finder 로 ZIP 풀기**: `stage2-rich-split.zip` 과 앱에서 받은 나누기 ZIP 을 Finder(아카이브 유틸리티)에서 더블클릭 — 한글 파일 이름이 깨지지 않는지.
3. **Windows 탐색기로 ZIP 풀기**: 같은 ZIP 을 Windows 탐색기의 「압축 풀기」로 — 한글 파일 이름.
4. **실제 마우스 끌기**: 썸네일을 마우스로 끌어 옮기기, 패널 끝에서 저절로 스크롤(오래 머물면 빨라짐), 여러 쪽 선택 끌기, 끄는 중 Esc.
5. **Chromium(macOS) 밖의 브라우저·OS**: Safari·Firefox·Edge, Windows·Linux 에서 2단계 기능 전부와 단축키(특히 Alt+Home/End — README 의 주의).
6. **스크린리더**: VoiceOver·NVDA 로 쪽 목록(선택 상태), 작업 줄 단추 이름(막힌 이유), 편집 알림·저장 알림의 낭독 순서.
7. **실제 브라우저 확대 200%**: 브라우저 확대(⌘+)로 200% 에서 작업 줄·대화상자·끼워 넣기 줄.
8. **파일 선택 창**: [PDF 끼워 넣기]를 Enter 로 눌러 OS 파일 선택 창이 열리고, 고른 뒤 포커스가 단추로 돌아오는지.

## 8. 확인하지 못한 것

| 항목 | 비고 |
|---|---|
| 실제 스크린리더 낭독 | 역할·이름·상태와 상태 영역 글만 확인 |
| Windows·Linux, Chromium 밖 브라우저 | macOS Chrome 158 만 |
| 실제 브라우저 확대 | 창 폭을 줄여 흉내 |
| 실제 마우스·트랙패드 끌기 | Playwright 마우스만 |
| 워커(PDF.js·엔진) 메모리 | 주 스레드 힙과 Node RSS 만 |
| 과제 11·13 의 긴 프레임(53~73ms·67·83ms) | 이 환경에서 재현되지 않음 — 원인을 찾았다고 할 수 없다 |
| 3,000쪽 편집 반응 100ms 초과 4동작의 고침 | 원인만 기록(3절) |
| Acrobat·미리보기에서 책갈피·양식·링크·암호 | 7절 1 |
| (라) 의 글 줄 검사로 보이지 않는 내용(글자를 코드로만 든 글꼴·그림) | 지운 쪽에서만 닿는 스트림의 내용 해시·문자열 검사(`leak-objects.mjs`, 대조군 M2b 가 잡음)와 엔진 시험(`build-sweep`·`build-remnant`)이 맡는다. 글꼴 프로그램이 지운 쪽 글자만 코드로 들고 있는 경우 등 내용 해시도 닿지 못하는 것은 남는 한계다 |
