# 5단계 C 검증 기록 (2026-12-30)

묶음 C(양식 채우기·굳히기 — 계획 `docs/superpowers/plans/2026-12-29-stage5c-form-fill.md`)의 마무리 검증(과제 18)이다.
실행 커밋은 `50a4f95`(최종 고침 물결 `5665a03`·`efc32e1`·`50a4f95` 의 끝 — 과제 18 은 문서만 고친다). 검증 중 실패한 것이 없어 고침 커밋은 없다.
보고 파일은 모두 `verification-out/stage5c/` 아래에 있고 커밋하지 않는다. 칸 값은 이 기록 어디에도 적지 않는다(GC21 — 셈·해시만).

## 1. 실행 방법

- 무거운 명령은 하나씩 혼자, `caffeinate -i /usr/bin/time -l` 아래에서 차례로 돌렸다. 각 명령 앞에서 `pgrep -fl "perf-stage4|verify-|decode-record|redact-mutations|form-mutations"` 가 비고
  `memory_pressure` 의 남은 메모리가 25% 이상인지 보았다(저장소 밖 임시 폴더의 작은 셸 실행기 — 커밋하지 않음. 표의 명령을 같은 차례로 손으로 돌리는 것과 같다). 각 명령의 출력은 `verification-out/stage5c/final-logs/` 에 남겼다.
- 시간은 `/usr/bin/time -l` 의 real(표는 초 단위로 반올림한 벽시계), 최대 RSS 는 같은 명령의 `maximum resident set size`(가장 큰 자식 하나).
- 부하 평균은 대부분 약 2~3 이었다. 양식 변이 실행이 끝날 무렵부터 다른 작업이 붙어 약 17~21 로 올랐다(11·12 의 시간은 그 영향을 받았을 수 있다).
- **가리기 검증 두 개(`verify:redact`·`redact-mutations`)는 보고를 `verification-out/stage5b3/` 에만 쓴다**(`scripts/verify-redact.mjs` 의 `REPORT_DIR`, `scripts/verify/redact-mutations.mjs` 의 `outPath` — 바꿀 인자가 없다).
  B3 보고 폴더를 건드리지 않으려고 같은 커밋 `50a4f95` 를 저장소 밖 임시 작업 트리에 꺼내(의존 모듈·`samples/`·`public/pdfjs/` 는 연결, B1·B2·B3 기준 보고 셋은 사본) 그 안에서 돌리고,
  나온 보고를 `verification-out/stage5c/` 로 옮겼다. 작업 트리는 끝나고 지웠다. 저장소의 `stage5b1/`·`stage5b2/`·`stage5b3/` 에는 아무것도 쓰지 않았다.
- `verify:lines`·`perf:stage4` 는 `verification-out/stage4c/report.*`·`perf.json` 을 덮으므로 돌리기 전에 B3 결과를 `report-pre-c.*`·`perf-pre-c.json`·`perf-glyph-replace-pre-c.json` 으로 베껴 두었다.
  `verify`·`verify:objects`·`verify:images` 는 날짜 이름(`-2026-12-30`)으로 새로 썼다. 모든 결과는 `stage5c/` 에 `-final` 이름으로 한 벌 더 베꼈다.

## 2. 마무리 검증 — 실행한 명령과 결과

| 차례 | 명령 | 결과 | 종료 코드 | 시간 · 최대 RSS |
|---|---|---|---|---|
| 1 | `npm test` | 6,530 통과 · 실패 0(B3 끝 6,283 → +247) | 0 | 35초 · 1,699MiB |
| 2 | `npm run typecheck` | 오류 0 | 0 | 약 1초 · 838MiB |
| 3 | `npm run build` | 성공. 첫 화면 `index-WLUVnJh2.js` 1,363,266B(gzip 425,522B — `first-screen.mjs` 의 gzipSync 값, 3.3. build 로그의 vite gzip 표시 430.75 kB 와는 재는 방법이 달라 다르다), 양식 화면 덩어리 `form-ui-*.js` 따로 | 0 | 약 1초 · 528MiB |
| 4 | `npm run verify` | 다시 쓰기 통과 66 · 실패 0 · SKIP 0 · FLAKY 0, 편집 열 통과 66 · 실패 0 · SKIP 0 · ZIP PASS/PASS · FLAKY 0(B3 와 같은 합) | 0 | 582초 · 831MiB |
| 5 | `npm run verify:objects` | 통과 66 · 실패 0 · SKIP 0. 좌표 PASS(최대 오차 0.0354), 대조 변형 모두 잡음(B3 와 같음) | 0 | 594초 · 1,438MiB |
| 6 | `npm run verify:lines` | 통과 71 · 실패 0 · SKIP 0(B3 와 같은 합) | 0 | 1,093초 · 2,481MiB |
| 7 | `npm run perf:stage4`(3 의 빌드 뒤) | 목표 8/8(`perf.json` `verdict` 모두 참). 첫 정보 p95 28.1ms · 판정 중앙 4.9ms · 결과 사본 중앙 10.9ms | 0 | 259초 · 2,096MiB |
| 8 | `npm run verify:images` | 통과 39 · 실패 0 · INVALID 0 · SKIP 27(B3 와 같은 합). image-draws 쪽 중앙 0.4 · 최대 181.7ms, 그림 편집 미리보기 중앙 8.3 · 최대 186.0ms | 0 | 132초 · 1,175MiB |
| 9 | `npm run verify:redact -- --name=stage5c-final`(임시 작업 트리 — 1절) | 문서 68 · PASS 68 · FAIL·INVALID·SKIP 0 · 영역 813(막힘 10 · 판정 803) · 열지 못함 0 · B1 에서 열렸는데 막힘 0 · B2 회귀 0 · **B3 기준선 문제 0** · 새 internal 0 · 보고의 심은 말 0 · 자식이 가린 말 0 · r2 면제 0 · unreadPages 0. 판정 수 r1 1,580 · r2 201 · r3 6,901 · r4 138,933(B3 최종 고침과 같음). remnantMs 중앙 77.3 · 최대 2,274.1ms, redact-plan 쪽마다 중앙 190.9 · 최대 4,253.2ms, 가린 쪽 미리보기 중앙 18.3 · 최대 274.1ms | 0 | 486초 · 2,241MiB |
| 10 | `npm run verify:forms -- --name=final` | 대상 6(합성 넷 + `irs-fw9`·`uscourts-ao240`) 모두 PASS, c1~c9 FAIL 0, SKIP 56(채울 칸 없음 — 엔진이 열지 못함 0), 공허 기준 없음, 보고의 심은 값 0 | 0 | 50초 · 869MiB |
| 11 | `npm run verify:forms -- --mutations --name=final-mut` | 변이 F-a~F-r **18/18 잡힘**, 끝난 뒤 `src/` 깨끗(`clean: true`) | 0 | 102초 · 453MiB |
| 12 | `node scripts/verify/redact-mutations.mjs --out=stage5c-final-redact-mut`(임시 작업 트리 — 1절) | 변이 R1~R78 **78/78 잡힘**, 끝난 뒤 `src/` 깨끗(C 가 가리기 파이프라인에 채우기·`finishForms` 를 넣었으므로 한 번 더 돌림) | 0 | 180초 · 413MiB |

결과 파일(`verification-out/stage5c/`): `roundtrip-2026-12-30-final.*`·`edits-2026-12-30-final.*`(4), `objects-2026-12-30-final.*`(5), `lines-report-final.*`(6), `perf-final.json`(7),
`images-2026-12-30-final.*`(8), `redact-2026-12-30-stage5c-final.*`(9), `forms-2026-12-30-final.*`(10), `mutations-final-mut.json`(11), `mutations-stage5c-final-redact-mut.json`(12), 명령 출력 `final-logs/`.
원래 자리의 결과: `verification-out/roundtrip-2026-12-30.*`·`edits-2026-12-30.*`·`objects-2026-12-30.*`, `verification-out/stage4c/report.*`·`perf.json`, `verification-out/stage5a/images-2026-12-30.*`.

## 3. 9.2 성능(판정 없이 기록 — D32)

### 3.1 열 때 칸 읽기와 칸 하나 바꾼 뒤 미리보기(`verify:forms` 10)

| 문서 | 칸 | 열 때 읽기 ms | 미리보기 ms 중앙 · 최대 |
|---|---|---|---|
| `synthetic-form-plain` | 19 | 0.4 | 2.3 · 6.2 |
| `synthetic-form-xfa` | 19 | 0.4 | 2.6 · 7.5 |
| `synthetic-form-signature` | 20 | 0.4 | 2.7 · 6.9 |
| `synthetic-form-500`(500칸) | 500 | 3.0 | 13.7 · 18.3 |
| `irs-fw9` | 23 | 0.4 | 7.6 · 13.3 |
| `uscourts-ao240` | 28 | 0.5 | 8.2 · 9.7 |

- 여섯 문서 열 때 읽기 중앙 0.4 · 최대 3.0ms, 미리보기(500칸 문서 뺌) 문서별 중앙값의 중앙 2.7 · 최대 8.2ms. 500칸 문서: 열 때 3.0ms, 미리보기 중앙 13.7 · 최대 18.3ms.
- 목표(열 때 읽기 500칸 100ms · 미리보기 300ms)를 모두 넘지 않았다. 열 때 읽기는 자식 안에서 `readForms` 만 잰 값이고, 미리보기는 Node 에서 엔진 세션을 부른 값이다(브라우저 워커·화면 그리기는 들지 않음).
- 과제 17 끝(`bf5d155`)의 같은 보고는 열 때 0.6 · 5.4ms, 500칸 미리보기 15.2 · 18.8ms 였다 — 최종 고침(E2 의 선형 `/DA` 읽기 등) 뒤에도 늘지 않았다.

### 3.2 한글 칸마다 부분 글꼴의 비용(D29)

글 칸 다섯 개(`manyFieldsDoc(5, 1)` — 원래 2,138B)를 시험 도우미 `saveFilled` 로 저장해 잰 크기다(저장소 밖 측정 스크립트 — 결과 파일을 남기지 않았다. **이 표가 유일한 원본이다**). 값은 지어낸 이름(GC8)이다.

| 채운 것 | 저장 크기 | 영문 같은 수 대비 |
|---|---|---|
| 영문 칸 1개 | 1,866B | — |
| 영문 칸 5개 | 2,718B | — |
| 한글 칸 1개(세 글자) | 29,118B | +27,252B |
| 한글 칸 1개(긴 주소 23자) | 31,451B | +29,585B |
| 한글 칸 5개(같은 세 글자) | 138,191B | +135,473B(칸당 약 27.1KB) |
| 한글 칸 5개(서로 다른 세 글자) | 137,906B | +135,188B(칸당 약 27.0KB) |

- 한글 칸 하나가 약 27KB 를 더하고, 글자 수보다 부분 글꼴 하나의 고정 몫이 크다(세 글자 → 23자에 +2.3KB). 같은 글을 다섯 칸에 넣어도 나눠 쓰지 않아 다섯 배다(D10 — 가린 값이 다른 칸 글꼴로 새지 않게 하려는 값).
  한글 칸이 수십 개인 양식은 1MB 가까이 커질 수 있다(계획 위험 14 그대로).

### 3.3 첫 화면 JS(D26)

`scripts/verify/first-screen.mjs` `firstScreenJs` 합계. main 은 `eb8e14b` 를 저장소 밖 임시 작업 트리에 꺼내 같은 방식(`npx vite build`)으로 빌드해 잰 값이다(작업 트리는 지움).

| 커밋 | 첫 화면 파일 | 바이트 | gzip |
|---|---|---|---|
| main `eb8e14b` | `index-*.js` 하나 | 1,349,298B | 420,787B |
| 지금 `50a4f95` | `index-WLUVnJh2.js` 하나 | 1,363,266B | 425,522B |
| 늘어남 | | **+13,968B** | **+4,735B** |

- **D26 의 3 KB(gzip)를 넘었다.** 최종 검토가 잰 +4,557B 보다 178B 많다(그 뒤 최종 고침 R1~R5 몫 — 고침 보고의 빌드 비교 +356B·+103B 와 같은 방향).
- 까닭(소스 맵으로 나눈 압축 전 바이트 — 두 빌드를 `--sourcemap` 으로 다시 빌드해 출처 파일별로 견줌): 알림 줄 `FormBar.tsx` 2,500B, 내려받기 요약 문구 `form-download-text.ts` 1,519B, 창고 `form-store.ts` 1,060B, 문구 `form-text.ts` 1,054B,
  `FormSlot.tsx` 722B, 값 모듈 `form-values.ts` 714B, `redact-part.ts`(내용 판 꼴 나누기) 642B, 나누기 셈 합치기 `split-forms.ts` 555B, 글꼴 판단 `form-font.ts` 523B, 리듀서 `form-reduce.ts` 473B, `form-assets.ts` 393B,
  미리보기의 채우지 못한 칸 `preview-unfilled.ts` 357B, `form-key.ts` 337B, `win-ansi.ts` 291B, 셈 `form-bar-count.ts` 239B, 글꼴 기다리기 `form-font-gate.ts` 228B, 덩어리 불러오기 `form-chunk.ts` 110B, 그리고 기존 흐름의 걸이
  (`export-run.ts` +437B·`split-run.ts` +339B·`wire-app.ts` +261B·`preview-flow.ts` +246B 등). 계획은 "FormBar·창고·덩어리 불러오기만"을 셌지만, 내려받기 요약 문구·글꼴 기다리기·입력 중 값 확정(`flushDraft`)·미리보기의 채우지 못한 칸이
  첫 화면의 내려받기·미리보기 흐름에 걸려 함께 들어왔다. 입력 층·칸 입력·칸 키 처리는 `form-ui-*.js` 로 늦게 불러온다.
- 고치지 않았다(기록 — D26 은 넘으면 보고). 줄이려면 내려받기 요약 문구를 결과가 올 때 불러오는 길이 있다(후속 후보).

## 4. 9.1 C 기준과 검사의 짝

| 스펙 9.1 C | 단위 시험 | `verify:forms` 기준 | 결과 |
|---|---|---|---|
| ① 채운 값을 다시 읽으면 같음(pdf-lib·PDF.js) | `form-fill-buttons.test.ts`(PDF.js `getFieldObjects` ①), `form-fill-text.test.ts`, `form-fill-final.test.ts`(E8·R1 pdf.js 값) | c1(사전·PDF.js 값) | PASS(6/6) |
| ② 칸 모양이 값과 같게 보임(한글 — ToUnicode, `?` 없음) | `form-fill-text.test.ts`(한글 값 ②·I3), `form-fonts.test.ts` | c2(모양 글·한글 칸마다 글꼴) | PASS(6/6) |
| ③ 모든 갈래에서 `/DA` 글꼴 이름이 `/DR` 에 있음 | `form-fill-text.test.ts`(③·M3), `form-dr.test.ts`, `form-redact.test.ts`(DA 되돌림) | c3 | PASS(6/6) |
| ④ 바꾸지 않은 칸의 모양·`/DA` 그대로 | `form-fill.test.ts`(④ 스냅숏) | c4(바꾸지 않은 칸 해시) | PASS(4) · N/A 2(모든 칸을 바꾼 문서) |
| ⑤ 칸 밖 화소 불변 | `form-fill.test.ts`(⑤) | c5(위젯 밖 화소 0 — PDF.js Node 그리기만) | PASS(6/6) |
| ⑥ 굳히기 뒤 칸이 없고 같은 모양, 서명 칸은 남음 | `form-flatten.test.ts`·`form-flatten-tree.test.ts` | c6(칸 없음·화소 ≤ 4) | PASS(6/6) |
| ⑦ XFA(혼합형에서 채우면 빠짐, 안 채우면 남음) | `form-fill.test.ts`(⑦), `form-flatten.test.ts`(I7), `form-read.test.ts`(순수 XFA) | c7 | PASS(2) · N/A 4(혼합 XFA 아님) |
| ⑧ 라디오 내보내기 값·`/Opt`·물려받은 칸 | `form-fill-buttons.test.ts`(/Opt 겹친 값·I14·I1) | c8 | PASS(3) · N/A 3 |
| 계획 판정 ⑨(D29 — 가린 값이 ToUnicode 에 없음) | `form-redact.test.ts`(D29·N1·M4), `form-finish-pages.test.ts`(E1) | c9 | PASS(1) · N/A 5 |
| 모든 묶음 공통(회귀 없음) | 2절 1~9 | — | 2절 표 |
| 9.2 양식 | — | 열 때 읽기·미리보기 기록 | 3.1(목표 안) |

변이(2절 11)는 각 기준을 지키는 시험이 실제로 깨지는지 본다 — F-a(DA 되돌리기 ③)·F-b(②)·F-c(⑧)·F-d(⑦)·F-e(⑥)·F-f(④)·F-g(채우기를 가리기 뒤로)·F-h~F-r(③·C1·C2·I6·I7·D29·D10·D31·I18·N1·N3) 모두 잡혔다.
최종 고침이 더한 약속(E1 쪽 목록·E3 `daString`·E4 `/RV`·E8 `valueless`)을 겨누는 새 변이는 더하지 않았다(그 약속은 `form-fill-final.test.ts`·`form-finish-pages.test.ts` 가 지키며, 고침 보고에서 옛 소스로 RED 를 확인했다).

## 5. 사람 확인 목록(9.3 C — 결과 칸 비어 있음)

자동으로 확인하지 못하는 것이다. 모두 **확인하지 않음** 상태로 사용자에게 넘긴다(자동으로 확인한 척하지 않는다).

| # | 확인할 것 | 어떻게 | 결과 |
|---|---|---|---|
| 1 | 한글 실제 양식 문서(관공서·은행 서식 — 코퍼스에 없음)를 열어 채우기 | 사용자가 가진 서식을 열어 알림 줄 셈·칸 자리·입력·내려받기 요약을 봄 | 확인하지 않음 |
| 2 | 채운 결과를 Acrobat·미리보기(macOS)로 열어 값·모양 확인 | 1 의 결과와 합성 문서 결과를 두 뷰어에서 엶(한글·정렬·크기 0·여러 줄·comb·콤보 라벨) | 확인하지 않음 |
| 3 | 그 프로그램에서 다시 고쳐 보기(재편집 — `NeedAppearances` 를 건드리지 않았으므로 그쪽이 다시 그릴 수 있음) | 2 의 파일을 Acrobat 에서 칸 값을 바꿔 저장·다시 엶 | 확인하지 않음 |
| 4 | 실제 한글 IME(조합 중 Enter·Tab, 자모 분리 없음) | macOS 한글 입력기로 한 줄·여러 줄 칸에 입력하며 조합 중 Enter·Tab | 확인하지 않음 |
| 5 | 굳힌 문서의 모양(인쇄 미리보기 포함) | 굳히기를 골라 내려받아 여러 뷰어·인쇄 미리보기로 엶 | 확인하지 않음 |
| 6 | 혼합 XFA 문서(irs-fw9)를 채워 Acrobat 에서 값이 보이는지 | 채워 내려받아(XFA 가 빠짐) Acrobat 으로 엶 | 확인하지 않음 |
| 7 | B3 넘김의 사람 확인 ⑥(값이 지워진 위젯의 모양)을 채운 값으로 다시 | 채운 칸을 [찾은 것 지우기]로 지운 저장을 여러 뷰어에서 엶 | 확인하지 않음 |
| 8 | 한컴·Word 에서 만든 PDF 양식(스펙 10-20 — 표본에 없음) | 그 프로그램으로 만든 양식을 열어 채우기 | 확인하지 않음 |
| 9 | 투명 누름 자리의 키보드 포커스 테두리가 보이는지(Tab 만으로 칸을 돌며 — M14), 입력 중 Cmd+S 로 내려받아도 입력한 글이 저장되는지 | 양식 모드에서 Tab 만으로 칸을 돌고, 글 칸에 입력한 채 Cmd+S | 확인하지 않음 |
| 10 | 돌린 쪽 — 입력 상자가 쪽과 함께 돌지 않는다(글자 크기는 칸 크기로 고정). 쓸 만한지 | 쪽을 90°·270° 돌린 뒤 그 쪽 글 칸에 입력 | 확인하지 않음 |
| 11 | 채운 값이 쪽 미리보기에 맞게 보이는지(NeedAppearances 참인 문서, `/DV` 가 있는 콤보를 비운 경우 포함) | 값을 넣고 포커스를 뗀 뒤 쪽 그림을 봄. `/DV` 콤보는 선택을 비운 뒤 미리보기·내려받은 파일 | 확인하지 않음 |
| 12 | 글꼴 받기 취소 → "입력 중인 칸 값을 아직 넣지 못했습니다" + [다시 시도] 흐름 | 글꼴 캐시를 비운 뒤 한글을 넣고 진행률 바에서 취소 → [다시 시도] → 값이 들어가는지. 그 상태에서 내려받기를 누르면 "대체 글꼴을 받지 못해 …" 로 실패하는지 | 확인하지 않음 |

B3·B2·B1·A·4단계의 사람 확인도 아직 비어 있다.

## 6. 한계·알고 둔 것

`docs/stage5-notes.md` 「5단계 C 를 마치며 — D 에 넘길 것」의 「남은 위험」에 모아 적었다. 요점:

- 찾아 지우기가 사용자가 채운 값을 지운다(D23·D31 — 요약의 셈으로만 드러남). pdf-lib 공급자의 모양 한계(정렬·자동 크기·여러 줄·comb, 회전 위젯 배치는 사람 확인), 콤보 `/V` 잠시 바꾸기, Noto 두 번 풀기(재지 않음).
- 열 때 읽기 1초 한도(넘으면 채우기를 열지 않음 — 마감은 칸 사이에서만), 막는 칸(겹친 이름·직접 객체·깨진 사슬·서식 있는 글·비밀번호, 까닭별 문구 없음), 편집 가능 콤보의 자유 글 없음.
- NeedAppearances 참인 문서와 다른 뷰어의 다시 그리기, 서명된 문서(채우면 깨짐), 보이는 값은 미리보기에 기댐(얇은 막대·늦게 붙는 "채우지 못함").
- 한글 칸마다 약 27KB(3.2), 첫 화면 JS gzip +4,735B(3.3 — D26 초과).
- 선택을 지운 콤보·목록: 사슬에 `/DV`·조상 `/V` 가 있으면 `/V []` — 다른 뷰어가 `/DV` 를 보일 수 있다. `/DV`·부모 `/V` 의 옛 값은 남는다.
- 입력 상자는 쪽 회전을 따르지 않는다. commit 전 초안은 다른 문서를 열 때의 변경 경고에 들지 않는다. 창고가 받지 않은 값의 [다시 시도]는 훅 수준 시험이 없다.
- 굳히기로 태그·위젯 동작이 빠져도 알림이 없고, `/Fields` 밖 고아 서명 위젯은 굳어진다.
- 확인하지 못한 것: 실제 Chrome 에서의 이번 커밋 화면 흐름(과제 18 은 브라우저를 띄우지 않았다 — 최종 고침의 브라우저 확인은 `efc32e1` 앞 A1·A2·A4 까지, R1~R5 는 브라우저로 보지 않음), 3.2 의 크기를 실제 한글 양식에서, Noto 두 번 풀기의 시간.
