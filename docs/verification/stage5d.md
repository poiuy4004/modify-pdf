# 5단계 D 검증 기록 (2026-12-30)

묶음 D(문단 편집 — 계획 `docs/superpowers/plans/2026-12-30-stage5d-paragraph-edit.md`)의 마무리 검증(과제 17)이다.
실행 커밋은 `3171d25`(과제 16 고침 3 — 과제 17 은 문서만 고친다). 첫 `npm run verify` 가 기계가 잠든 탓에 종료 코드 2 로 멈췄고(1.1 — 제품 결함 아님) 깨운 뒤 다시 돌려 통과했다. 그 밖에 실패한 것이 없어 고침 커밋은 없다.
보고 파일은 모두 `verification-out/stage5d/` 아래에 있고 커밋하지 않는다. 문단 글은 이 기록 어디에도 적지 않는다(GC20 — 쪽·줄 번호·까닭 코드·셈만).

## 1. 돌린 것과 결과

### 1.1 실행 방법

- 무거운 명령은 하나씩 혼자, `caffeinate -i /usr/bin/time -l` 아래에서 차례로 돌렸다. 각 명령 앞에서 `pgrep -fl "perf-stage4|verify-|decode-record|redact-mutations|form-mutations|paragraph-mutations|paragraph-measure"` 가 비고
  `memory_pressure` 의 남은 메모리를 보았다(저장소 밖 임시 폴더의 작은 셸 실행기 — 커밋하지 않음. 표의 명령을 같은 차례로 손으로 돌리는 것과 같다). 각 명령의 출력은 `verification-out/stage5d/final-logs/` 에 남겼다.
- 시간은 `/usr/bin/time -l` 의 real(표는 초 단위로 반올림한 벽시계), 최대 RSS 는 같은 명령의 `maximum resident set size`(가장 큰 자식 하나).
- **첫 `npm run verify` 는 실패했고(종료 코드 2), 다시 돌렸다.** 기록(`final-logs/04-verify.log`): 다시 쓰기 단계(`verify-roundtrip`)는 통과 66 · 실패 0 · SKIP 0 · FLAKY 0 이었으나, 편집 열 단계(`verify-edits`)에서 표본 넷(`nps-2024-sr-kor`·`nyc-I-Speak-card-Korean`·`postech-reg3089` — PDF.js 단계, `rfc9110` — 엔진 단계)이 "시간 제한 초과" SKIP 이 된 뒤
  문서 하나의 임시 폴더를 지우는 `rmSync`(`scripts/verify-edits.mjs` `verifyOne` 의 `finally`)가 `ENOTEMPTY` 로 던져 전체가 멈췄다. 벽시계 4,140초 · 사용자 CPU 359초 · 최대 RSS 651MiB.
  - **원인 — 기계가 잠들었다**: 전원 기록(`pmset -g log`)에 21:09 "Clamshell Sleep"(배터리 전원, 덮개 닫힘)과 그 뒤 22:32 까지 Deep Idle·DarkWake 만 있다. `caffeinate -i` 는 덮개를 닫은 잠자기를 막지 못한다. 잠든 동안 자식이 멈춰 깨어날 때마다 제한 시간이 지나 있었다(실행 20:59~22:08 의 벽시계가 CPU 시간의 11배 남짓).
    부하(평균 10~16 — 저장소 밖 다른 프로세스·Spotlight)는 느리게는 했겠지만, 같은 부하에서 다시 쓰기 단계 66개는 모두 통과했으므로 시간 초과의 주된 까닭으로 보지 않는다(가정 — 잠자기와 부하를 따로 떼어 재지는 않았다).
  - **`ENOTEMPTY` — 정리의 경합**: 남은 임시 폴더 안에는 `px/u-NN.ppm`(poppler 가 쪽을 그린 화소 파일)이 계속 늘어나 있었다. 시간 초과로 자식을 끊은 뒤에도 그 자식이 띄운 그리기 프로세스가 파일을 쓰는 사이에 `rmSync(recursive)` 가 돌아 지우는 중에 새 파일이 생긴 것으로 본다. 제품 코드의 결함이 아니라
    검증 스크립트가 시간 초과 경로에서 손자 프로세스를 기다리지 않는 약점이다(정상 실행에서는 드러나지 않는다 — 고치지 않았다, 후속 후보). 남은 임시 폴더 셋은 지웠다.
  - 같은 잠자기 동안 시작한 `verify:edits`(22:09)도 SKIP 2 가 난 채 돌고 있어 끊었다(`final-logs/05-verify-edits-aborted.log` — 결과로 쓰지 않는다).
  - 다시 돌림: 전원을 연결하고 덮개를 연 뒤(22:32 깨어남, 22:35 부하 평균 4.3) 실행기를 `caffeinate -i -s`(전원 연결 중 잠자기도 막음)로 바꿔 `npm run verify` 부터 차례를 처음부터 다시 돌렸다. 검사는 하나도 느슨하게 하지 않았다. 아래 표의 4 가 다시 돌린 결과, 4′ 가 실패한 첫 실행이다.
- 부하: 명령 시작 때 1분 부하 평균 약 2.4~18(다른 프로젝트의 headless Chrome·Spotlight 등 저장소 밖 프로세스 — 무엇이 얼마를 냈는지는 나누지 않았다). 다시 돌린 차례(4~13)는 모두 전원 연결·덮개 연 상태였고 잠자기 기록이 없다(`pmset -g log` — 22:32 깨어난 뒤).
- **저장소 밖 임시 복제(clone)에서 돌린 것 — `stage5c.md` 의 임시 작업 트리 절차와 다르다.** 이번에는 조정자 판정으로 `git worktree`·`git stash` 를 쓰지 않았다(과제 12 의 측정 작업 트리에서 `git stash` 가 쓰인 일이 있어서 — 6절 뒤 「일탈」).
  대신 저장소를 저장소 밖 임시 폴더에 `git clone` 하고, 대상 커밋을 꺼낸 뒤 `node_modules` 를 저장소의 것에 기호 연결했다(`stage5c.md` 1절과 같은 연결 방식 — `npm ci` 없음). `samples/`·`public/pdfjs/` 도 연결하고, 가리기 기준 보고 셋
  (`stage5b1/redact-b1-baseline.json`·`stage5b2/redact-2026-12-29.json`·`stage5b3/redact-b3-baseline.json`)은 복제 안의 `verification-out/` 에 사본으로 두었다. 나온 보고는 저장소의 `verification-out/stage5d/` 에 다른 이름으로 베끼고, 복제는 끝나고 지웠다.
  - `verify:redact` 는 보고를 `verification-out/stage5b3/` 에만 쓴다(`scripts/verify-redact.mjs` 의 `REPORT_DIR` — 바꿀 인자가 없다).
  - `verify:forms` 는 보고를 `verification-out/stage5c/` 에만 쓴다(`scripts/verify-forms.mjs` 의 `REPORT_DIR`). 브리프는 저장소에서 `--name=stage5d` 로 돌리라 했으나, C 보고 폴더에 쓰지 않으려고 같은 복제에서 돌렸다.
  - 첫 화면 JS 의 두 커밋(`5db9742`·`3171d25`)도 저마다 복제에서 `npx vite build` 로 빌드해 쟀다(5절).
  저장소의 `stage5b1/`·`stage5b2/`·`stage5b3/`·`stage5c/` 에는 아무것도 쓰지 않았다.
- `verify`·`verify:edits`·`verify:objects` 는 `verification-out/` 바로 아래의 날짜 이름(`-2026-12-30`)을, `verify:lines`·`perf:stage4` 는 `verification-out/stage4c/report.*`·`perf.json` 을, `verify:images` 는 `verification-out/stage5a/images-2026-12-30.*` 를 덮는다.
  C 가 같은 날 남긴 것을 돌리기 전에 `-pre-d` 이름으로 베껴 두었고, 이번 결과는 `stage5d/` 에 `-final` 이름으로 한 벌 더 베꼈다.

### 1.2 실행한 명령과 결과

| 차례 | 명령 | 결과 | 종료 코드 | 시간 · 최대 RSS |
|---|---|---|---|---|
| 1 | `npm test` | 6,889 통과 · 실패 0(C 끝 6,530 → +359) | 0 | 39초 · 1,698MiB |
| 2 | `npm run typecheck` | 오류 0 | 0 | 약 1초 · 915MiB |
| 3 | `npm run build` | 성공. 첫 화면 `index-BrXBWfKK.js` 하나, 조각 `paragraph-ui-2MjNFLq5.js`·`paragraph-ui-BodO2X41.css` 따로(5.2) | 0 | 약 1초 · 559MiB |
| 4′ | `npm run verify`(첫 실행 — **실패**, 1.1) | 다시 쓰기 통과 66 · 실패 0 · SKIP 0 · FLAKY 0, 편집 열 단계에서 시간 초과 SKIP 4 뒤 임시 폴더 정리 `ENOTEMPTY` 로 멈춤(덮개 닫힘 잠자기) | **2** | 4,140초 · 651MiB |
| 4 | `npm run verify`(다시 돌림) | 다시 쓰기 통과 66 · 실패 0 · SKIP 0 · FLAKY 0, 편집 열 통과 66 · 실패 0 · SKIP 0 · ZIP PASS/PASS · FLAKY 0(C 와 같은 합) | 0 | 819초 · 803MiB |
| 5′ | `npm run verify:edits`(잠자기 동안 시작 — 끊음) | SKIP 2 가 난 채 24/66 에서 끊음. 결과로 쓰지 않음 | — | — |
| 5 | `npm run verify:edits` | 통과 66 · 실패 0 · SKIP 0 · ZIP PASS/PASS · FLAKY 0 | 0 | 614초 · 841MiB |
| 6 | `npm run verify:objects` | 통과 66 · 실패 0 · SKIP 0. 좌표 PASS(최대 오차 0.0354), 대조 변형 모두 잡음(C 와 같음) | 0 | 726초 · 1,450MiB |
| 7 | `npm run verify:lines` | 통과 71 · 실패 0 · SKIP 0(C 와 같은 합) | 0 | 1,465초 · 2,630MiB |
| 8 | `npm run perf:stage4`(3 의 빌드 뒤) | 목표 8/8(`perf.json` `verdict` 모두 참). 첫 정보 p95 29.2ms · 판정 중앙 5.4ms · 결과 사본 중앙 11.8ms | 0 | 303초 · 1,589MiB |
| 9 | `npm run verify:images` | 통과 39 · 실패 0 · INVALID 0 · SKIP 27(C 와 같은 합) | 0 | 142초 · 1,170MiB |
| 10 | `npm run verify:paragraphs -- --name=final` | 문서 61(빠짐 0) · 편집 337 · ① 337/0 · ② 337/0 · ③ 337/0 · ④ 53/0 · ⑤ 53/0 · ⑦ 337/0 · 던짐 0 · 공허 없음(2절) | 0 | 185초 · 923MiB |
| 11 | `npm run verify:paragraphs -- --mutations --name=final` | 변이 P-a~P-ar **44/44 잡힘**(모두 이름 붙은 시험), 끝난 뒤 `src/` 깨끗(4절) | 0 | 68초 · 283MiB |
| 12 | `npm run verify:redact -- --name=stage5d-final`(임시 복제 — 1.1) | 문서 68 · PASS 68 · FAIL·INVALID·SKIP 0 · 영역 813(막힘 10 · 판정 803) · 열지 못함 0 · B1 에서 열렸는데 막힘 0 · B2 회귀 0 · **B3 기준선 문제 0** · 새 internal 0 · 보고의 심은 말 0 · 자식이 가린 말 0 · r2 면제 0 · unreadPages 0. 판정 수 r1 1,580 · r2 201 · r3 6,901 · r4 138,933(C 끝과 같음). remnantMs 중앙 78.3 · 최대 2,395.2ms, redact-plan 쪽마다 중앙 193.1 · 최대 4,275.5ms, 가린 쪽 미리보기 중앙 18.4 · 최대 274.1ms | 0 | 492초 · 2,241MiB |
| 13 | `npm run verify:forms -- --name=stage5d`(임시 복제 — 1.1) | 판정 문서 6 · PASS 6 · FAIL 0 · SKIP 56(열지 못함 0) · 공허 없음 · 보고의 심은 값 0 | 0 | 40초 · 775MiB |

결과 파일(`verification-out/stage5d/`): `roundtrip-2026-12-30-final.*`·`edits-2026-12-30-final.*`(4), `edits-2026-12-30-verify-edits-final.*`(5), `objects-2026-12-30-final.*`(6), `lines-report-final.*`(7), `perf-final.json`(8), `images-2026-12-30-final.*`(9),
`paragraphs-2026-12-30-final.*`(10), `paragraph-mutations-final.*`(11), `redact-2026-12-30-stage5d-final.*`(12), `forms-2026-12-30-stage5d.*`(13), 명령 출력 `final-logs/`(첫 실행 4′ 은 `04-verify.log`, 다시 돌린 4 는 `04b-verify.log`, 끊은 5′ 은 `05-verify-edits-aborted.log`).
원래 자리의 결과: `verification-out/roundtrip-2026-12-30.*`·`edits-2026-12-30.*`(5 의 것)·`objects-2026-12-30.*`, `verification-out/stage4c/report.*`·`perf.json`, `verification-out/stage5a/images-2026-12-30.*`. C 가 같은 날 남긴 것은 `-pre-d` 이름으로 남아 있다.
C 는 `redact-mutations`(가리기 변이)도 돌렸으나 D 는 가리기 파이프라인을 고치지 않아 이번 브리프에 없고 돌리지 않았다 — 다만 과제 16 이 가리기와 나눠 쓰는 `redact-scan`·`PathBounds.close` 를 고쳤으므로, 가리기 쪽은 12 의 `verify:redact` 와 `npm test` 의 가리기 시험이 본다.

## 2. 9.1 D 기준별 결과

### 2.1 ① 의 선행 측정(과제 1·2 — 스펙 8.4)

- **도장(새 줄 쓰기) 확인**: 과제 1 의 시험이 합성 문서 넷(Td 줄바꿈·`T*` 줄바꿈·줄마다 BT·`cm` 안)과 고침 1 의 보탬(돌리고 기울인 CTM·Tm·rise, `BDC … EMC` 로 싼 블록, 내용 스트림 둘)에서 도장을 ET 뒤에 끼워 다시 읽은 원점·상태·글이 맞음을 고정한다.
  과제 2 는 표본 쪽 다섯에서 같은 확인을 했다(저장소 밖 스크래치 스크립트 — 결과는 `paragraph-measure-2026-12-30-task2*.md` 의 「도장 확인」 표): 첫 측정 4/5 — `arxiv-1706.03762` 는 줄마다 Tm 가로 배율이 달라(1.016 대 1.02) 원점이 줄 끝에서 1.707pt 어긋났다.
  조정자 판정으로 Tm·CTM 의 선형 부분이 다른 줄을 `mixed` 로 막고(꼴 검사 `stateKey`) 다시 재니 **5/5**(`lo-GS5204-writer`·`nabo-fid1345`·`govinfo-FR-1936-03-14`·`gimhae-p02552-202601`·`nps-2024-sr-kor` — 원점 차 최대 1.71e-13pt, arxiv 는 이제 꼴에서 거절).
- **후보 일치율**(`paragraph-measure-2026-12-30-task2-fix2.md` — 문서 58·쪽 2,586, 엔진이 읽지 못한 쪽 0): 여러 줄 후보 16,433 가운데 씨앗 `20261230` 무작위 200 이 pdftotext 빈 줄 문단과 **26/200(13.0%)** 일치. 거절 까닭이 없는 후보만 12/125(9.6%).
  pdftotext 가 블록 안에 빈 줄을 두지 않고 줄 끝 하이픈을 지우는 등 기준 쪽 한계가 있어 아래쪽 경계로 읽는다. 후보끼리 줄을 나눈 후보가 8,903/16,433(54.2%) — 후보 수는 서로 다른 문단 수가 아니다.
- **조정자 판정**: 90% 문턱에 크게 못 미쳐 **`PARAGRAPH_AUTO_SUGGEST = false`**(`src/core/paragraph-limits.ts` — 누른 줄과 다음 줄 둘로 시작하고 사용자가 줄을 더하고 뺀다). 사람 확인 40개(6절 ㉠)가 들어오면 다시 판정한다.
  R1 의 쓰기 방식은 그대로, 양쪽 맞춤 문턱(D20)은 스펙 8.2 그대로(안전 쪽 — 3절), 잇기 규칙(D16)은 그대로(줄 경계 477 가운데 한글↔한글 182 — 38.2%, 줄 끝 하이픈 0).

### 2.2 `verify:paragraphs`(②~⑦ — 1.2 의 10)

보고 `verification-out/stage5d/paragraphs-2026-12-30-final.md`·`.json`(커밋 `3171d25`). 문서 61(합성 셋 `synthetic-paragraph-grow`·`-overlap`·`-clip` + 표본 58, 빠진 문서 0), 문서마다 앞 30쪽에서 후보를 6개까지 골라(`PARAGRAPH_VERIFY_PAGES`·`PARAGRAPH_VERIFY_PER_DOC`) 늘림·줄임·낱말 바꿈으로 시도 698, 받아진 편집 337, 던진 후보 0, 공허 기준 없음.

| 스펙 9.1 D | 단위 시험(대표) | `verify:paragraphs` 의 판정 | 결과 |
|---|---|---|---|
| ① 새 줄 쓰기 확인과 후보 측정 기록 + 다시 연 문단 글 = 입력 글 | `paragraph-stamp*.test.ts`(D1·D2·D33), 2.1 의 측정 | 저장본을 다시 열어 엔진과 독립인 PDF.js 펜(`line-pen.mjs`)이 읽은 문단 글을 입력 글(`cleanParagraphText`)과 견줌 | PASS 337 · FAIL 0 |
| ② 다시 흘린 줄이 문단 상자 폭 안 | `paragraph-flow*.test.ts`(F2 — 넘치는 줄 거절) | 원본 줄 폭 기준. 줄 머리 금지 문자를 둘까지 매단 끝은 뺌(`core/text-wrap.ts` 규칙 4 — 매달아서만 폭을 넘은 줄 2) | PASS 337 · FAIL 0 |
| ③ 문단 밖 글자 원점 0pt·화소 불변 | `paragraph-plan*.test.ts`·`paragraph-write.test.ts` | 옛 ∪ 새 문단 상자 밖 글자 원점(float32 경계 때문에 상자를 `PARAGRAPH_STAMP_TOL_PT` 0.01pt 넓힘)과 화소(poppler·PDF.js 두 렌더러) | PASS 337 · FAIL 0 |
| ④ 늘어난 줄의 기준선 간격이 원래와 0.1pt 안 | `paragraph-grow.test.ts` | 줄이 늘어난 편집만(53 — 표본 49·합성 4) | PASS 53 · FAIL 0 |
| ⑤ 겹침 알림 = 실제 겹침 | `paragraph-grow.test.ts`·`paragraph-backdrop.test.ts` | **독립 계산 = 원본 쪽의 poppler 렌더 화소**(늘어난 줄 상자 안에 바탕이 아닌 화소 — 엔진의 `scanPage` 와 다른 출처). 한 방향: 잉크가 있으면 알림도 참. 53건 가운데 원본 렌더에 잉크 42 · 알림 참 43 · **`boxOnlyOverlap` 1**(알림만 참 — 상자는 겹치나 화소가 없음) | PASS 53 · FAIL 0 |
| ⑥ 거절 비율 기록 | — | 3절 | 기록 |
| ⑦(개정 1) 찍은 줄 상자마다 저장본 렌더에 잉크 — 클립에 잘리지 않았다 | `paragraph-clip.test.ts`(D34 — 일부만 걸친 줄) | 저장본 poppler 렌더에서 찍은 줄 상자마다 잉크 화소 `PARAGRAPH_INK_MIN_PIXELS`(4) 이상 | PASS 337 · FAIL 0 |
| 모든 묶음 공통(회귀 없음) | 1.2 의 1~9 | — | 1.2 표 |

- 과제 16 의 첫 전체 실행(`f3078b0` — `paragraphs-2026-12-30-task16.md`)은 FAIL 9(① 4 — 줄 끝 무른 하이픈이 사라짐, ② 2 — 아주 좁은 문단의 넘침, ⑤ 3 — 문단을 덮는 지도·구분선 경로가 바탕으로 빠짐)로 종료 코드 1 이었다. 검증을 느슨하게 하지 않고 엔진을 고쳤고(과제 16 고침 1 — 노트 「계획과 달라진 것」), 고침 1 뒤 실행(`paragraphs-2026-12-30-task16-fix1.md`)과 이번 실행이 FAIL 0 이다.
  고침 2·3(모양 모르는 경로를 쪽 상자로 자름·사각형 판별) 뒤의 전체 실행은 이번이 처음이고 합은 고침 1 과 같다.

## 3. 거절 비율과 까닭(8.3 · 9.1 D ⑥)

세 측정이 서로 다른 것을 센다 — 분모를 섞어 읽지 않는다.

### 3.1 `verify:paragraphs` 의 거절(이번 실행 — 고른 후보의 시도)

- 시도 698 · 거절 **361(51.7%)** · 그대로 0 · 새 글자가 필요해 뺀 것 0.
- 까닭별: `justified` 147 · `collides` 77 · `clipped` 66 · `overprint` 48 · `erase-refused:ligature` 12 · `no-anchor` 4 · `unpaintable` 3 · `too-long` 2 · `verify`(도장 확인) 1 · `page-end` 1.
- **같은 기준선 충돌(`collides`)**: 77/698(**11.0%**) — 늘린 줄이 아래 글과 같은 기준선에 놓여 막힌 것(M5 — 따로 한 줄).
- 이 비율은 문서마다 고른 몇 후보에 편집 몇 가지를 시도한 것의 비율이고, 표본 문단 전체의 거절 비율이 아니다 — 표본 전체는 3.2.

### 3.2 받아짐 측정(과제 9 · D39 — 표본의 모든 후보)

`scripts/verify/paragraph-accept.mjs`. 문서 58(문서마다 앞 30쪽), 후보 4,750 · 서로 다른 줄 12,162, 꼴에서 막힌 것 `justified` 1,378(줄 4,247). 늘림 = 첫 낱말을 한 번 더, 줄임 = 마지막 낱말을 뺌.

| | 과제 9(`paragraph-accept-2026-12-30-task9.md`) | 과제 16 고침 1(`…-task16-fix1.md`) |
|---|---|---|
| 늘림 받아짐(후보) | 2,363/3,222(73.3%) | 2,361/3,222(73.3%) |
| 늘림 받아짐(줄) | 5,900/7,872(74.9%) | 5,894/7,872(74.9%) |
| 늘림 — 줄이 늘어난 것 · 겹침 알림 | 366 · 272 | 366 · 288 |
| 늘림 거절 | overprint 354 · collides 317 · clipped 105 · no-anchor 61 · erase-refused:ligature 10 · unpaintable 5 · verify 5 · page-end 2 | overprint 345 · collides 316 · clipped 105 · no-anchor 61 · too-long 12 · erase-refused:ligature 10 · unpaintable 5 · verify 5 · page-end 2 |
| 줄임 받아짐(후보) | 2,718/3,222(84.4%) | 2,719/3,222(84.4%) |
| 줄임 받아짐(줄) | 6,583/7,872(83.6%) | 6,595/7,872(83.8%) |
| 줄임 거절 | overprint 346 · no-anchor 105 · collides 27 · erase-refused:ligature 10 · unpaintable 10 · clipped 6 | overprint 345 · no-anchor 105 · collides 27 · erase-refused:ligature 10 · unpaintable 10 · clipped 6 |
| **같은 기준선 충돌(`collides`)** | 344/6,444(5.3%) | 343/6,444(5.3%) |
| `unpaintable` 가운데 칠 상태 모름 · `clipped` · `overprint` | 0 · 111 · 700 | 0 · 111 · 690 |
| 던진 것 | 0 | 0 |

- `verify`(도장 확인) 가 난 문서: `nabo-fid1345`(쪽 19), `samsung-sr-2025-kr`(쪽 28·30) — 늘어난 줄이 다른 기준선의 표 숫자 위로 가 다시 묶이며 확인이 거절한 것(안전한 거절).
- 고침 1 의 차이: `too-long` 12 는 F2(문단 폭을 넘는 줄 거절)가 자리 판정보다 먼저 거절해 `overprint`·`collides` 에서 옮겨 간 것으로 보이고, 겹침 알림 +16 은 F3(바탕은 칠한 사각형만)의 몫이다(후보를 하나씩 맞춰 보지는 않았다 — 가정). 그 사이 다른 과제의 커밋도 들어왔다.
- **줄 기준 비율은 낙관적이다**(과제 9 검토 m8): 분모가 "서로 다른 줄" 이라 여러 후보가 나눠 가진 줄은 한 번만 센다(선행 측정에서 후보의 54.2% 가 다른 후보와 줄을 나눴다 — 2.1).
- 고침 2·3 뒤에는 받아짐을 다시 재지 않았다(바뀐 것이 장애물 목록의 자르기·경로 판별뿐 — 겹침 알림만 늘 수 있다).

### 3.3 선행 측정의 막힘(과제 2 — 2.1)

- 양쪽 맞춤으로 막히는 후보 6,594/16,433(**40.1%**): 한글 과반 후보 2,276/6,445(35.3% — 오른쪽 끝 모임 509, 줄마다 Tc·Tw 다름 1,767; 끝 모임이면서 Tc=Tw=0 309개), 그 밖 4,318/9,988(43.2%).
- 줄 지우기 계획 거절(8.3): 255/98,673(0.3% — `bad-layout` 138, `ligature` 117).
- **후보가 0 인 문서(M4)** 10개: `apple-applecareplus-ko-231017`, `apple-service-terms-korean`, `archives-palgan-20100507`, `citibank-kr-deposit-terms-diff`, `foreigninvestment-au-kor`, `hanabank-pdf_230411_1`, `koreascience-JAKO197511919886101`, `koreascience-JAKO197611919473683`, `kostat-lib-000000001921`, `mygov-get-started-korean`.

## 4. 변이 결과

`npm run verify:paragraphs -- --mutations --name=final`(1.2 의 11) — 보고 `verification-out/stage5d/paragraph-mutations-final.md`·`.json`. 변이마다 소스 한 곳을 잠깐 바꾸고 시험 파일 43개(`src/{engine,app,core,ui}/paragraph-*.test.ts` 42개 + `src/engine/path-rect.test.ts`)를 돌려, 그 변이를 겨눈 **이름 붙은 시험**이 실패하는지 본다.

**44/44 잡힘**(모두 이름 붙은 시험이 잡음 · 살아남은 것 0 · 끝난 뒤 `src/` 깨끗함 · 오류 없음). 과제 16 의 첫 실행 37 → 고침 1 42 → 고침 2 43 → 고침 3 44 로 늘었다(F1·F2·F3·I1·m1 의 변이). 자리의 줄 번호는 `3171d25` 기준이다.

| 변이 | 무엇 | 자리 | 실패한 시험 수 |
|---|---|---|---|
| P-a | 도장 글자의 원점 확인 생략(D4) | `src/engine/paragraph-verify.ts:50` | 4 |
| P-b | 도장 줄의 다시 묶기 확인 생략(D4) | `src/engine/paragraph-verify.ts:66` | 2 |
| P-c | 뒤 글자 색인에 도장 수를 더하지 않음(D5) | `src/engine/line-shift.ts:10` | 33 |
| P-d | 글자 수 확인에 도장을 넣지 않음(D5) | `src/engine/line-verify.ts:74` | 48 |
| P-e | 채움이 아닌 렌더 모드에도 찍기(D6) | `src/engine/paragraph-stamp.ts:82` | 1 |
| P-f | 글이 같은 줄도 지우고 다시 찍기(D1) | `src/engine/paragraph-plan.ts:55` | 7 |
| P-g | 지문 확인 생략 | `src/engine/paragraph-plan.ts:85` | 2 |
| P-h | 쪽 끝 거절 생략(8.2) | `src/engine/paragraph-room.ts:36` | 1 |
| P-i | 겹침을 늘 없다고 알림(8.2) | `src/engine/paragraph-plan.ts:107` | 9 |
| P-j | 원래 문단을 덮던 바탕도 장애물로(D18) | `src/engine/paragraph-grow.ts:61` | 5 |
| P-k | 지우기가 거절된 문단을 빼지 않음(D7) | `src/engine/paragraph-apply.ts:97` | 8 |
| P-l | 줄 편집이 쓴 줄을 문단이 함께 씀(D9) | `src/engine/paragraph-apply.ts:57` | 6 |
| P-m | 양쪽 맞춤 판별 생략(8.2) | `src/engine/paragraph-shape.ts:106` | 2 |
| P-n | CJK 사이에 공백을 넣어 잇기(D16) | `src/core/paragraph-join.ts:13` | 3 |
| P-o | 문단을 넣을 때 그 줄의 줄 편집을 남김(D10) | `src/core/paragraph-edit-ops.ts:32` | 3 |
| P-p | 저장 검사 6 생략(GC19) | `src/engine/text-edit-write.ts:164` | 9 |
| P-q | 도장의 Tm 수치를 깎아 적음(D33) | `src/engine/paragraph-stamp.ts:100` | 1 |
| P-r | 클립 상자 확인 생략(D34) | `src/engine/paragraph-room.ts:44` | 6 |
| P-s | 사각형이 아닌 클립에서도 늘리기를 받음(D34) | `src/engine/paragraph-room.ts:26` | 2 |
| P-t | 찍는 줄의 같은 기준선 충돌 확인 생략(D37) | `src/engine/paragraph-room.ts:39` | 1 |
| P-u | 가린 줄이 낀 문단을 받음(D35) | `src/engine/paragraph-plan.ts:82` | 5 |
| P-v | 새 줄 상자가 가리기 영역에 닿아도 받음(D35) | `src/engine/paragraph-apply.ts:62` | 2 |
| P-w | 빈 글을 거절하지 않음(D36) | `src/engine/paragraph-plan.ts:78` | 3 |
| P-x | 도장 확인 실패를 지우기 거절로 알림(D37) | `src/engine/paragraph-apply.ts:78` | 6 |
| P-y | 정리하지 않은 글을 그대로 보냄(D36) | `src/app/paragraph-flow.ts:57` | 1 |
| P-z | 문단 편집에 든 줄을 새 문단으로 엶(D40) | `src/app/paragraph-flow.ts:64` | 7 |
| P-aa | 다른 문단 편집의 줄을 처음 상자에 넣음(D40) | `src/app/paragraph-flow.ts:78` | 1 |
| P-ab | 조합 ref 를 보지 않음(D22) | `src/ui/paragraph-editor-keys.ts:8` | 1 |
| P-ac | 줄을 더할 때 고친 글을 버림(D40) | `src/ui/paragraph-select.ts:48` | 1 |
| P-ad | 다른 문단 편집의 줄을 더함(D40) | `src/ui/paragraph-select.ts:46` | 1 |
| P-ae | 가린 줄이 낀 문단 편집을 다시 엶(D35 — F3) | `src/app/paragraph-flow.ts:69` | 1 |
| P-af | 그대로가 된 문단을 초안의 첫 줄로 찾아 없앰(F11) | `src/app/paragraph-flow.ts:94` | 1 |
| P-ag | 클립 판정을 가로만 봄(D34 — F1) | `src/engine/paragraph-clip.ts:44` | 4 |
| P-ah | 조합 중에도 판정을 물음(D22 — F12) | `src/ui/paragraph-judge-run.ts:23` | 1 |
| P-ai | 줄 패치가 도장 자리를 품거나 같은 자리에 끼워도 받음(D5 — stampClash, 검토 M9) | `src/engine/paragraph-verify.ts:34` | 1 |
| P-aj | dropRedacted 가 가려서 거절된 문단만이 아니라 모든 거절 문단을 뺌(과제 15 고침 2 R-m1) | `src/engine/text-edit-write.ts:186` | 1 |
| P-ak | 저장(build)에도 dropRedacted 를 켬 — 가린 문단을 말없이 빼고 저장(D35) | `src/engine/build.ts:208` | 3 |
| P-al | 줄 나눔 동안 폭 0 분류 글자를 지키지 않음 — 줄 끝 무른 하이픈이 사라짐(F1) | `src/engine/paragraph-flow.ts:55` | 2 |
| P-am | 문단 폭을 넘는 줄을 거절하지 않음(F2) | `src/engine/paragraph-flow.ts:78` | 2 |
| P-an | 칠한 경로면 모양을 보지 않고 바탕으로(지도 조각도 빠짐 — F3) | `src/engine/paragraph-grow.ts:44` | 4 |
| P-ao | 획만 그은 사각형도 바탕으로(F3) | `src/engine/paragraph-grow.ts:44` | 2 |
| P-ap | 사각형 판정이 변의 방향을 보지 않음 — 돌린 사각형·네 점 다각형도 사각형(F3) | `src/engine/path-rect.ts:59` | 3 |
| P-aq | 장애물 상자를 쪽 상자로 자르지 않음 — 모양 모르는 경로의 ±Infinity 가 판정 응답에 실려 internal(I1) | `src/engine/paragraph-grow.ts:62` | 2 |
| P-ar | h 로 닫아도 사각형 판별에 알리지 않음 — 닫힌 삼각형 + 가시가 사각형(바탕)으로(검토 m1) | `src/engine/redact-path.ts:67` | 1 |

## 5. 성능(9.2 — 판정 없이 기록)

### 5.1 문단 판정 시간

- `paragraph-judge`(다시 흘린 판정 — 이번 `verify:paragraphs`): 중앙 **4.7ms** · 최대 **432.8ms**(n 698). 9.2 의 "다시 흘리기 미리보기 300ms" 는 중앙값으로 넘지 않았고, 최대값은 넘었다(가장 느린 한 번 — 어느 문서인지는 보고가 나누지 않는다).
  Node 에서 엔진 세션을 부른 값이라 브라우저 워커·쪽 다시 그리기는 들지 않는다. 과제 16 의 실행은 중앙 5.3 · 최대 466.9ms, 고침 1 의 실행(부하 평균 10~16)은 중앙 11.3 · 최대 1,930.5ms 였다.
- `perf:stage4`(1.2 의 8): 목표 8/8 — 첫 정보 p95 29.2ms · 줄 판정 중앙 5.4ms · 결과 사본 중앙 11.8ms(C 끝 28.1 · 4.9 · 10.9ms).
- `verify:images`(1.2 의 9): image-draws 쪽 중앙 0.4 · 최대 185.8ms, 그림 편집 미리보기 중앙 10.0 · 최대 182.4ms.

### 5.2 첫 화면 JS(D38)

`scripts/verify/first-screen.mjs` `firstScreenJs` 합계(gzip 은 그 스크립트의 `gzipSync` 값 — vite 의 gzip 표시와는 재는 방법이 달라 다르다). 두 커밋 모두 저장소 밖 임시 복제에서 `npx vite build` 로 빌드해 쟀다(1.1). 저장소에서 다시 빌드한 HEAD 도 같은 값이었다.
이 표의 수치는 그 스크립트의 측정값이다. `npm run build` 로그가 보이는 vite 의 gzip 표시(같은 `3171d25` 빌드에서 434.37kB)는 다른 압축 설정으로 잰 값이라 이 표와 견주지 않는다(최종 검토 고침의 빌드는 434.43kB 로 보였다 — 8절).

| 커밋 | 첫 화면 파일 | 바이트 | gzip |
|---|---|---|---|
| main `5db9742`(C 합침 — D 시작 전) | `index-WLUVnJh2.js` 하나 | 1,363,266B | 425,522B |
| 지금 `3171d25` | `index-BrXBWfKK.js` 하나 | 1,374,326B | 429,050B |
| 늘어남 | | **+11,060B** | **+3,528B** |

- **D38 의 목표 1.5 KB(gzip)를 넘었다** — 2,000B 남짓 넘음. 조정자가 과제 13 뒤 알려진 한계로 받아들였다(첫 화면의 약 0.8%).
- 과제마다 잰 값(gzip, 같은 스크립트): 과제 11 이 잰 기준 `9437ea9`(문단 코드가 앱·화면에 없을 때) **425,538B** → 과제 11 426,472 → 과제 13 **427,701**(고침 1 뒤) → 과제 14 **427,961** → 고침들 뒤 **428,341** → 과제 15 **429,051** → 과제 16 **429,050**. 과제 10 은 제 몫 +654B 만, 과제 12 는 +276B 를 쟀다.
- 까닭(두 빌드를 `--sourcemap` 으로 다시 빌드해 출처 파일별 생성 글자 수를 견줌 — 압축 전, 대략 10,332B 를 출처에 나눔): 응답 꼴 검사 `engine/paragraph-reply-shapes.ts` 1,947B(줄 정보 응답의 `paragraphs`·`lineReason`·`needs`·`addedSlots` 를 앱이 읽기 전에 거름 — `client.ts` +467B 와 함께),
  단추와 문구 `ParagraphToggle.tsx` 1,179B·열기 단계 `paragraph-toggle-steps.ts` 401B, 상태 연산 `core/paragraph-edits.ts` 746B·`core/paragraph-info.ts` 335B, 줄 층 걸이 `LineLayer.tsx` +569B, 초안 저장소 `paragraph-session.ts` 424B,
  다시 열기 길 `paragraph-reopen.ts` 325B·`useParagraphReopen.ts` 285B·`useLineDoubleClick.ts` +162B, 쓰기 문의 held 상태 `writing-gate.ts` +231B·`useWritingGate.ts` +161B·`note-gate.ts` +84B, 리듀서 `paragraph-reduce.ts` 239B, 내려받기 요약·문단 전용 거절 문구 `download-text.ts` +240B·`line-text.ts` +83B, 요약 `paragraph-summary.ts` 195B,
  자리 `ParagraphSlot.tsx` 156B·조각 불러오기 `paragraph-chunk.ts` 137B, 줄 요청에 문단 싣기 `paragraph-inputs.ts` 117B·`line-flow.ts`·`line-info-request.ts`·`image-edit-inputs.ts`·`replace-flow.ts` 걸이, 그 밖의 작은 걸이.
- 계획은 "토글과 덩어리 불러오기만" 첫 화면에 두라는 판정보다 넓게 남겼다(D38): 문단 편집이 든 상태의 실행 취소·저장·줄 판정은 조각을 받지 않은 때에도 맞아야 해서 상태·줄 요청 배선을 옮기지 않았고, 그 위에 과제 14~15 의 검토가 응답 꼴 검사(워커 경계), 열린 세션 동안의 쓰기 문(held)과 쪽 바꾸기 단추 표지, 다시 열기 길, 문단 전용 거절 문구를 더했다 — 모두 바이트보다 정확성을 고른 판정이다.
- 번들 확인: main `index-*.js` 의 `PDFDict` **0**(pdf-lib 가 첫 화면에 들지 않았다 — R13), 조각 `paragraph-ui-2MjNFLq5.js`(24.48 kB, vite gzip 9.06 kB)·`paragraph-ui-BodO2X41.css` 가 따로 있다, 문단 거절 문구("다시 흘릴 수 없습니다")가 든 JS 는 `paragraph-ui-*.js` 하나뿐이다(`grep -l`).

## 6. 사람 확인 목록(9.3 D — 결과 칸 비어 있음)

자동으로 확인하지 못하는 것이다. 모두 **확인하지 않음** 상태로 사용자에게 넘긴다(자동으로 확인한 척하지 않는다). ㉠~㉤ 은 계획 과제 17 이 정한 것, 7~17 은 과제 12~16 의 검토·보고가 남긴 것이다(그 과제의 브라우저 확인에서 보지 못한 것 포함). 18·19 는 브랜치 최종 검토가 남긴 것이다(8절).

| # | 확인할 것 | 어떻게 | 결과 |
|---|---|---|---|
| ㉠ | 40 후보 확인 장 — 후보가 눈으로 본 문단 하나와 같은가(1차 기준 — 스펙 8.4), 원래 줄 끝이 낱말 중간이었던 경계 수 | `verification-out/stage5d/paragraph-sheet-2026-12-30-task2-fix2.md`(과제 2 고침 2 — 쪽 그림 `paragraph-sheet-2026-12-30-task2-fix2/NN.png`·후보 상자를 그린 `NN.svg`)의 판정·낱말 중간 칸을 채움. 결과가 들어오면 `PARAGRAPH_AUTO_SUGGEST` 판정을 다시 하고 스펙 11장에 개정으로 남긴다 | 확인하지 않음 |
| ㉡ | 다시 흘린 문단의 눈 확인 — 줄 나눔·줄 간격·글꼴이 자연스러운가 | 문서 5개(한글 본문·영문 본문·좁은 단·첫 줄 들여쓰기·대체 글꼴이 필요한 글) × 편집 3종(늘림 — 줄이 늘게, 줄임 — 줄이 줄게, 낱말 바꿈 — 줄 수 그대로)을 앱에서 고쳐 내려받아 봄. 내려받은 문서를 다시 열어 찍은 줄이 다시 문단 후보로 묶이는지도 봄(계획 위험 12) | 확인하지 않음 |
| ㉢ | 다른 뷰어(macOS 미리보기·Acrobat·Chrome 내장)에서 같은 모습, 글 선택·복사 차례 | ㉡ 의 결과를 세 뷰어에서 엶. 고친 문단을 끌어 골라 복사해 차례·낱말 사이 공백을 봄(공백 글자가 없는 조각은 TJ 숫자로 띄운다 — D3·계획 위험 9) | 확인하지 않음 |
| ㉣ | 실제 한글 입력기 — 조합 중 Enter(끝내기가 아니라 확정만), 붙여 넣기(줄바꿈·탭 → 공백), 문단 입력란에서 자모가 갈리지 않는지 | macOS 한글 입력기로 문단 입력란에 치며 조합 중 Enter·붙여 넣기. 과제 14 는 CDP `Input.imeSetComposition` 으로 흉내만 냈고, 그때는 조합 중 Enter 가 줄바꿈을 넣어 공백 하나가 되었다(실제 입력기는 확정만 한다) | 확인하지 않음 |
| ㉤ | 양식 모드와의 누름 — 양식 모드에서 [문단으로 편집] 이 막히고 까닭 문구("양식 채우기를 끄면 문단으로 고칠 수 있습니다")가 보이는지, 문단 입력 칸(z-index 3)과 양식 칸이 누름을 다투지 않는지 | 양식이 있는 문서(irs-fw9 등)에서 양식 모드를 켜고 줄 층·문단을 열려 함. 과제 13·14 는 양식 모드가 켜지면 [글 고치기] 층이 열리지 않아 그 상태를 만들지 못했다 | 확인하지 않음 |
| 7 | 겹침 알림 — "아래 내용과 겹칩니다" 와 [적용]·[취소], [적용] 에 포커스가 가는지 | 늘어난 줄이 표 선·그림·칠한 도형 위로 가는 문단을 늘림. 과제 14 의 표본(irs-fw9)에서는 `collides`·`grows` 가 먼저 나와 보지 못했다 | 확인하지 않음 |
| 8 | 다시 연 문단의 [원래대로] | 저장된 문단 편집의 줄을 눌러 다시 열고 입력 칸의 [원래대로] 를 누름(과제 15 는 처음 연 문단에서만 확인) | 확인하지 않음 |
| 9 | 받아지지 않는 문단의 판 — 쪽 맨 위 문단에서 판이 막대 **아래**에 놓이는지, 판이 다음 줄을 일부 덮는 것이 거슬리지 않는지 | 쪽 위 32px 안에 있는 문단을 고친 뒤 그 줄을 가림. 과제 15 는 표본에서 그 자리를 만들지 못해 클래스를 DOM 에서 강제로 붙여 보았다 | 확인하지 않음 |
| 10 | 가린 뒤의 흐름이 막다른 길로 느껴지는지(D35 — 계획 위험 21), 내려받기 거절 문구("문단 편집" 전용)가 그 표시를 가리키는지 | 문단을 고친 뒤 그 줄에 가리기를 적용하고 내려받기를 눌러 봄 → [원래대로] 로 치운 뒤 다시 내려받기 | 확인하지 않음 |
| 11 | 쪽이 바뀌어 문단 입력 칸이 닫힐 때의 알림 띠("쪽이 바뀌어 고치던 문단을 닫았습니다") — 썸네일 키 Delete 말고 끌어 옮기기·서식 숫자 키 길 | 문단 입력 칸을 연 채 썸네일 끌기, 서식 숫자 키 | 확인하지 않음 |
| 12 | 두 번 누름의 막음 — 문단 세션이 열린 쪽에서 글을 두 번 눌러도 줄 입력 칸이 열리지 않고 까닭이 알려지는지 | 문단을 연 채 같은 쪽 다른 줄을 두 번 누름(과제 14 검토가 보지 못한 것으로 남김) | 확인하지 않음 |
| 13 | 글꼴을 고른 뒤 낡은 거절이 지워지는지 | 끝내기가 `glyph-missing` 을 돌려준 뒤 [다른 글꼴로 넣기] 로 글꼴을 고름 — 판정 자리의 앞 거절이 사라지는지 | 확인하지 않음 |
| 14 | 조각을 받은 뒤 다른 쪽의 문단 표시 | 여러 쪽에 문단 편집이 있는 상태에서 조각을 처음 받는 경우(실행 취소로 편집을 되살린 뒤 새로 고친 쪽 말고 다른 쪽에도 세로줄이 그려지는지) | 확인하지 않음 |
| 15 | 누른 직후 Escape — 조각·후보를 기다리는 사이에 Esc 로 끊으면 세션이 열리지 않는지 | 느린 문서·처음 받는 조각에서 [문단으로 편집] 을 누르고 곧바로 Esc(과제 13 은 답이 빨라 끼어들지 못했다 — 단위 시험만) | 확인하지 않음 |
| 16 | 돌린 쪽의 문단 입력 칸 — 칸이 쪽과 함께 돌지 않는다. 쓸 만한지 | 90°·270° 돌린 쪽의 문단을 엶 | 확인하지 않음 |
| 17 | 줄마다 밑줄·형광펜이 있는 문단을 늘렸을 때의 겹침 알림, 획만 그은 쪽 테두리 안 문단의 겹침 알림이 잦아 거슬리지 않는지 | 그런 문서의 문단을 늘림(알림은 거절이 아니라 [적용] 으로 받을 수 있다) | 확인하지 않음 |
| 18 | held 막힘 문구에 쪽 번호가 없다(최종 검토 m3) — 다른 쪽으로 멀리 스크롤한 뒤 쪽 동작이 막히면 "고치던 문단을 끝내거나 취소한 뒤 다시 눌러 주세요." 만 보여 문단을 찾으러 가야 한다. 견딜 만한지 | 1쪽 문단을 연 채 먼 쪽으로 스크롤해 [쪽 지우기]·[나누기] 를 누름 | 확인하지 않음 |
| 19 | 다른 쪽 텍스트 상자·줄 칸을 쓰는 중 + 문단 세션(최종 검토 I1·권고 3) — 쓰는 중 누른 보기 단추는 상자·줄이 끝나면 바로 돌고, 쪽 바꾸기 단추는 끝난 뒤 막힘 알림을 내며, 내려받기는 끝난 뒤 바로 거절 문구를 내는지. 문단을 [끝내기] 할 때 뒤늦게 아무것도 돌지 않는지 | 1쪽 문단을 연 채 3쪽에 텍스트 상자를 쓰다가 배율·[쪽 지우기]·내려받기를 각각 누름, 3쪽 줄 칸으로도 같게. 그 뒤 1쪽 문단을 끝냄 | 확인하지 않음 |

B3·B2·B1·A·C·4단계의 사람 확인도 아직 비어 있다.

### 일탈(이번 묶음을 하며 정해진 절차에서 벗어난 것)

- **과제 12 의 `git stash`**: 과제 12 의 구현자가 첫 화면 측정용 작업 트리 안에서 `git stash` 를 썼다(뒤에 버림). 조정자가 확인했다 — `git stash list`·작업 트리 목록이 비어 있었고, 남은 매달린 stash 커밋은 모두 에이전트가 만든 것(브랜치 이름 stage4b~5d)이며 사용자의 것은 없었다. 해가 없었다. 그 뒤 과제에서는 `git stash` 를 금지했고, 과제 17 은 작업 트리도 쓰지 않고 임시 복제로 바꿨다(1.1).
- **남은 기다림 고리**: 한 검토자가 기다림 고리(셸의 대기 루프)를 남긴 채 끝났고, 조정자가 그 프로세스를 끝냈다. 저장소·보고에는 영향이 없다.

## 7. 알려진 한계

계획 「알고 가는 위험」 1~21 가운데 고치지 않고 남은 것과, 과제 1~16 의 검토에서 조정자가 받아들인 것이다. `docs/stage5-notes.md` 「5단계 D 를 마치며」 에 요점을 옮겼다.

**판별·받아짐의 한계**

- **양쪽 맞춤 판별이 넓다**(위험 1·D20): 고정폭·전각 한글 본문은 Tc=Tw=0 이어도 줄 끝이 모여 막힌다 — 한글 과반 후보의 35.3%(2,276/6,445), 그 가운데 끝 모임이면서 Tc=Tw=0 인 후보 309개(3절). 반대로 두 줄 문단(안쪽 줄 하나)은 판별하지 못해 받으며, 양쪽 맞춤 두 줄 문단은 왼쪽 맞춤으로 다시 찍혀 오른쪽 끝이 들쭉날쭉해진다.
- **같은 기준선 충돌**(위험 5·D32): 줄 간격과 문단 사이 간격이 같은 문서에서는 문단이 아래로 늘 수 없다(`collides`). 사용자는 글을 줄이거나 줄 단위로 고쳐야 한다.
- **후보가 0 인 문서**(위험 18·M4): 줄마다 `q … re W n BT … ET Q` 로 싸인 문서(줄마다 클립이 달라 사슬이 한 줄), 사용자 공간에서 세로로 나아가는 글. 표본 58개 가운데 10개(3절).
- **후보 사슬**(위험 11): 사용자는 엔진 후보 안에서만 줄을 더할 수 있고, 간격이 0.5pt 넘게 다른 곳에서 끊긴 두 사슬은 한 문단으로 묶지 못한다. 두 줄 문단은 위·아래 어느 사슬에 붙는지 모호할 수 있다(`chainAt` 은 긴 쪽).
- **공백 글자가 없는 조각**(위험 9): 공백을 TJ 숫자로 띄우고, 다시 읽은 줄에 공백이 없으면 `stampTextMiss` 가 거절한다 — 공백 글자가 없는 부분집합 글꼴의 문단은 낱말이 둘 이상이면 다시 흘릴 수 없다.
- **같은 글의 줄만 그대로**(위험 8): 원본 줄에 공백이 둘 이상 이어지거나 줄 끝 공백이 있으면 글이 달라져 그 줄도 지우고 다시 찍는다(모습은 같고 바이트가 바뀐다).
- **접으면서 버리는 것**(위험 10·D10): 문단에 접힌 줄 편집의 글꼴 선택은 버려진다. 서식이 걸린 줄은 접지 않고 `formatted` 로 거절.
- **폭 0 분류 글자를 모두 지킨다**(과제 16 F1·검토 m4): 무른 하이픈만이 아니라 Default_Ignorable 전체를 줄 나눔 동안 보통 글자로 다룬다. ZWJ·이체자 선택자 사이에서 나눌 자리가 사라져, 좁은 문단에서는 `too-long` 거절 쪽으로 기운다(안전 방향).
- **`too-long` 문구**(과제 16 F2): 좁은 문단에서 글자 하나가 폭보다 넓거나 줄 머리 금지 문자만 이어져 넘치는 경우에도 "문단 글이 너무 깁니다" 가 나온다(첫 화면 문구를 늘리지 않으려고 기존 까닭을 썼다 — 문구가 정확하지 않을 수 있다).
- **받아짐 측정의 분모**(과제 9 검토 m8): 줄 기준 비율(3절)의 분모는 후보끼리 겹치는 줄을 한 번만 센 "서로 다른 줄" 이라, 후보 기준보다 낙관적으로 읽힐 수 있다.

**겹침·클립·그리기 상태**

- **겹침의 범위**(위험 4·D18 — 과제 8·16 에서 좁힘): 원래 문단 상자를 **덮는 칠한 축 정렬 사각형**만 바탕으로 빠진다. 그래서 줄마다 깐 밑줄·형광펜 주석, 획만 그은 쪽 테두리·구분선, 모양을 모르는 경로(쪽 상자 전체로 봄)는 늘린 줄과 만나면 **겹침 알림**을 낸다(거절이 아니라 [적용] 으로 받을 수 있다 — 알림이 잦을 수 있음). 덮는 사각형 바탕 위의 표 선이 사각형으로 그려졌으면 바탕으로 빠져 알리지 않는다.
- **3단계 개체는 겹침에서 뺀다**(위험 6·R8), **겹침 장애물은 원본 쪽 기준**(위험 20·M8): 같은 저장에서 옮기거나 지운 그림·새로 넣은 개체는 반영되지 않는다(판정과 저장이 같은 값이라 어긋나지는 않는다).
- **사각형이 아닌 클립**(위험 15·D34): 줄 수가 늘지 않는 편집은 받는데, 다시 나눈 줄이 원래보다 길어져 클립에 잘릴 수 있다 — 엔진은 못 잡고 검증 ⑦ 이 표본에서만 본다. ⑦ 은 "상자에 잉크가 있다" 까지라 줄의 일부만 잘린 것은 못 잡는다.
- **`GlyphState` 밖의 그리기 상태**(위험 19·M7·과제 6): 도장 확인은 채움 투명도(`ca`)와 칠 상태 모름(`unknown` → `unpaintable`)까지 본다. ExtGState 의 혼합 방식(BM)·소프트 마스크(SMask)는 줄 엔진 전체의 `Paint` 에 없어 보지 않는다 — 블록 안에서 바꿨다 되돌린 문서에서는 찍은 줄의 모습이 본뜬 글자와 다를 수 있다.

**쓰기 자리와 결과 문서**

- **쪽 전체가 BT 하나인 문서**(위험 16·M2): 도장이 쪽 글의 끝에 놓여, 모습은 맞지만 글 추출·읽는 차례에서 고친 문단의 줄이 쪽 끝으로 간다.
- **BT 안의 `BDC … EMC`**(위험 17·M3): 블록 안에서 열리고 닫히는 표시 내용이 있는 태그 문서에서는 도장이 표시 내용 밖에 놓여 접근성 구조(태그)에서 그 줄이 빠진다.
- **다시 연 문서**(위험 12·D3): 찍은 줄은 블록 뒤 새 블록에 있어 줄 번호·읽는 차례가 바뀐다. 다시 문단 후보로 묶이는지는 사람 확인 ㉡.

**화면**

- **가린 뒤의 막다른 길**(위험 21·D35): 고친 문단의 줄을 가리면 저장이 거절되고, 사용자가 [원래대로] 로 치워야 저장된다(가리기 적용이 문단 편집을 저절로 지우지 않는다). 화면 미리보기는 그 문단을 빼고 그리므로 화면과 저장 결과가 그 동안 다르다 — 거절 표시가 그 차이를 알린다.
- **돌린 쪽에서 입력 칸이 돌지 않는다**(과제 14): 상자는 층 화소의 바로 선 사각형이다.
- **키로 쪽이 바뀌면 세션을 닫는다**(과제 14 고침 3): 썸네일 Delete·끌어 옮기기·서식 숫자 키처럼 표지(`data-paragraph-block`)가 없는 길로 같은 쪽이 바뀌면 문단 입력 칸을 닫고 친 글을 버린 뒤 알림 띠를 띄운다(막지 않는다).
- **`coverChoice` 를 옮기지 않았다**(과제 14 검토 m2 — 받아들임): 줄 입력 칸에는 "견준 적 없는 조각에 새 글자를 넣을 때 대체 글꼴로 낮추는" 지킴이 있는데 문단에는 없다. 문단은 모든 줄이 같은 상태 열쇠이고 새 글자는 첫 줄의 조각에만 찍혀 지금은 닿지 않는다. 확인하지 않은 경계: 같은 자원 이름이 폼과 쪽에서 다른 글꼴을 가리키며 줄 더하기로 첫 줄이 바뀌는 경우.

**검증 쪽**

- **⑤ 는 한 방향**(D26·F16): 원본 렌더에 잉크가 있으면 알림도 참인지만 본다. 알림만 참(상자만 겹침)은 `boxOnlyOverlap` 로 센다.
- **① 의 `matchedGlyphs`**(과제 16 검토 m5): 원래 줄 글자를 욕심 맞추기로 고르므로 같은 자리에 두 번 찍힌 글자(가짜 굵게)의 둘째 것을 "문단 밖" 으로 칠 수 있다 — 그 자리에 지워지지 않은 글자가 남아도 ① 에서 빠질 수 있고 상자 안이라 ③·⑦ 도 못 본다(위험은 낮음).

- **세션 쪽 줄 정보 칸이 다시 읽힐 때 문단 입력 칸이 잠깐 내려간다**(최종 검토 m2 — 알려진 한계): 문단 세션이 열린 쪽의 줄 정보가 LRU(64)에서 밀려나거나 워커가 다시 떠 `clear()` 되면, 다시 읽는 동안 `ParagraphEditor` 가 내려갔다 다시 붙는다. 친 글은 세션 저장소에 남지만 포커스·한글 조합·겹침 확인 알림([적용]·[취소])·끝내기 거절 표시가 사라진다. 드물어서 고치지 않았다(고친다면 세션 쪽을 LRU 에서 빼거나 다시 읽는 동안 직전 `ready` 정보를 붙잡는다).

**첫 화면 JS**

- D38 의 목표 1.5 KB(gzip)를 넘었다 — `5db9742` 대비 +3,528B(5절). 조정자가 알려진 한계로 받아들였다.

**확인하지 못한 것**

- 실제 Chrome 에서 이번 커밋(`3171d25`)의 화면 흐름 — 과제 17 은 브라우저를 띄우지 않았다(마지막 브라우저 확인은 과제 15 고침 1·과제 14 고침 3). 과제 16 고침 2·3 은 엔진의 장애물 목록과 경로 판별만 바꿨다.
- 9.2 의 "다시 흘리기 미리보기 300ms" 를 브라우저 워커에서 — 5절의 수치는 Node 에서 엔진 세션을 부른 판정 시간이다.

## 8. 최종 검토 고침(브랜치 최종 검토 I1·m1)

브랜치 최종 검토(`d12ebae` 까지)가 Important 1(I1)과 Minor 3(m1~m3)을 냈다. I1·m1 을 고쳤고(`a46bb89`), m2·m3 은 넘겼다.

**I1 — 다른 쓰기 세션이 끝나 held 로 넘어갈 때**: 텍스트 상자나 다른 쪽 줄 초안이 문단 세션과 함께 열려 있으면, 그것이 끝나도(commit) 쓰기 문은 null 이 아니라 held 를 돌려준다. 전에는 그것을 끝으로 보지 않아, 쓰는 중 먹은 누르기·내려받기가 문단이 닫힐 때까지 매달렸다가 엉뚱하게 돌거나(표지 단추가 문단 [끝내기] 순간 눌림) 말없이 사라졌다.

- `src/ui/writing-gate.ts` `whenEnded`: 기다리기 시작할 때 held 가 아니었으면 held 로 넘어감도 끝으로 본다(`endedOk` 가 참이면 run, 아니면 dropped). held 에서 시작한 기다림(지금 경로상 생기지 않는다)은 기존대로 null·failed 만 끝으로 본다.
- 다시 누르기는 그대로 run 이다 — 다시 누른 click 이 held 갈래로 들어가 보기 단추는 지나가고, `data-paragraph-block` 단추는 먹히고 막힘 알림이 뜬다.
- `afterWriting`: 끝난 뒤 다시 판단한다(null 이면 run, held 면 dropped — held 에서 내려받기를 거절하는 것과 같은 결과). 다시 판단은 `whenEnded` 가 null·held 를 본 그 알림 안에서 돌아 상태가 그대로이므로 기다림을 다시 걸지 않는다(되풀이 없음).
- `src/ui/note-gate.ts` `writingSession`: 문단이 아닌 마지막 쓰는 중(`writer`)을 따로 기억하고 held 를 돌려줄 때는 바꾸지 않는다. `endedOk` 는 그것을 본다(방금 끝난 것이 텍스트 상자면 늘 참, 줄이면 `ended() === "done"`). 버림 문구를 고르는 `source()` 는 held 에서 그대로 "line"(줄·문단 문구).

**m1 — held 동안 [추출]·[나누기]**: `src/ui/PageActionBar.tsx` 의 출력 묶음에 `data-paragraph-block` 을 달았다. 열린 문단 초안이 빠진 파일을 말없이 만들지 않는다(내려받기 거절과 같은 규칙). `src/ui/paragraph-block-marks.test.ts` 의 표지 표에 더했다.

**더한 시험**(먼저 실패를 확인한 뒤 고침):

- `src/ui/note-gate.test.ts` — 「최종 검토 I1 ①」(텍스트 상자 + 문단: 보기 단추는 commit 직후 다시 눌림, 문단을 닫아도 더 눌리지 않음), 「②」(표지 단추: commit 뒤 held 알림 1번, 눌리지 않음), 「③」(내려받기: commit 직후 줄·문단 버림 문구, 문단을 닫을 때 다시 뜨지 않음), 「④」(다른 쪽 줄 초안 + 문단: 끝내기로 닫으면 다시 눌림, Esc 면 누르지 않음).
- `src/ui/writing-gate.test.ts` — 「최종 검토 I1: 쓰는 중 → held 로 넘어가면…」(문 단위: 다시 누르기 한 번·기다림이 풀림, `afterWriting` 은 바로 버림).
- `src/ui/paragraph-block-marks.test.ts` — 표지 표에 `PAGE_ACTION_GROUP_NAME.output`.
- 변이 그물: `scripts/verify/paragraph-mutation-list.mjs` 에 P-as(held 로 넘어감을 끝으로 보지 않음)를 더하고, 그 변이를 잡을 시험이 문단 시험 파일 밖에 있어 `writing-gate.test.ts`·`note-gate.test.ts` 를 그물(`paragraphTests`)에 넣었다(held 갈래는 문단 편집의 일부다).

**넘긴 것**: m2(세션 쪽 줄 정보 칸이 다시 읽힐 때 입력 칸이 잠깐 내려감)는 7절 알려진 한계, m3(held 막힘 문구에 쪽 번호 없음)은 6절 사람 확인 18. 검토 권고 3(다른 쪽 텍스트 상자·줄 칸 + 문단 세션의 브라우저 확인)은 6절 사람 확인 19.

**검증**(모두 실제 실행):

| 명령 | 결과 |
|---|---|
| `node --test --test-reporter=tap "src/**/*.test.ts" "scripts/**/*.test.mjs"` | 통과 **6,894** · 실패 0(고치기 전 6,889 → +5) |
| `npm run typecheck` | 오류 없음 |
| `npm run build` | 성공(main `index-EswmbGob.js` 1,374.44 kB, vite gzip 434.43 kB) |
| 첫 화면 JS(`firstScreenJs` — 5.2 와 같은 스크립트, 저장소에서 빌드한 `dist`) | 1,374,444B · gzip **429,096B** — 5.2 의 429,050B 대비 **+46B**(바이트 +118B) |
| `caffeinate -i /usr/bin/time -l npm run verify:paragraphs -- --mutations --name=final-fix` | 변이 **45/45 잡힘**, named 45, src 깨끗함, 오류 없음(벽시계 95초 · 최대 RSS 291MiB). P-as 는 시험 5개가 잡음. 보고 `verification-out/stage5d/paragraph-mutations-final-fix.md` |

무거운 verify(`verify`·`verify:paragraphs` 표본 실행·`perf:stage4` 등)는 돌리지 않았다 — 쓰기 문은 화면(UI) 코드라 verify 스크립트가 거치지 않는다. 브라우저 확인도 하지 않았다(사람 확인 19).
