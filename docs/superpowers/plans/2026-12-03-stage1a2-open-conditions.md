# 1A-2단계: 남은 조건 닫기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 1A단계 결과 보고서가 "조건부 유지"의 조건으로 남긴 것(결정 B~G)을 실험으로 닫아, 1B(편집기 뼈대) 계획을 쓰기 전에 "같은 폰트로 고친다"가 실제로 성립하는 범위를 확정한다.

**Architecture:** 1A단계의 실험 코드(`spike/lib`, `spike/exp`)를 이어서 쓴다. 먼저 "눈에 보이는 차이"를 재는 지표와 스크립트로 돌릴 수 있는 PDF.js 그리기를 만들고(Task 1), 그 지표로 나머지 실험을 판정한다. 실험 코드는 여전히 버리는 코드이며 제품에 넣지 않는다.

**Tech Stack:** Node(설치된 판), `@cantoo/pdf-lib` 2.11.1, `@cantoo/fontkit` 2.0.12, `pdfjs-dist` 6.5.438, poppler(`pdftoppm`·`pdftotext`·`pdffonts`·`pdfinfo`·`pdftocairo`), macOS `qlmanage`/`sips`, Google Chrome(헤드리스), LibreOffice, `swift`, `curl`.

**Spec:** `docs/superpowers/specs/2026-12-03-pdf-editor-design.md` (특히 1장 핵심 가치, 2.2, 3.4, 4.1, 텍스트 수정·폰트 절)

**앞 단계 결과:** `docs/superpowers/spike/2026-12-03-stage1a-results.md` (0절 결정 A~G, 5절 확인하지 못한 것, 6절 실제 문서에서 깨질 가능성이 큰 것, 7절 설계 요구)

## 이 계획이 전제하는 결정 (사용자 위임: "가장 높은 품질로 진행")

- **A**: 조건부 유지. 단 조건을 4단계 전이 아니라 **1B 계획 전**에 닫는다.
- **C**: "같은 폰트"의 기준은 화소 단위 일치가 아니라 **눈으로 구별되지 않음**이다(스펙 1장의 문장 그대로). 이를 Task 1 의 지표로 잰다.
- **B·D·E**: 실험하지 않은 대응책을 실험한다(Task 2·3·6).
- **F**: 사용자 샘플을 기다리지 않고 공개된 한국어 PDF 를 모아 지금 돌린다(Task 4·5). 사용자 샘플이 오면 같은 명령으로 다시 돌린다.
- **G**: 스펙 2.2 그대로. 새로 정할 것 없음.

## Global Constraints

- 새 npm 패키지·시스템 도구를 설치하지 않는다. 이 PC 에 이미 있는 것만 쓴다(없는 것: `qpdf`, `gs`, `mutool`, `exiftool`). 필요하다고 판단되면 설치하지 말고 BLOCKED 로 보고한다.
- 내려받아도 되는 것은 두 가지뿐이다: 공개된 PDF 문서(Task 4), 공개 라이선스(OFL) 폰트 파일(Task 3). 둘 다 깃에 넣지 않는 폴더(`samples/public/`, `spike/out/fonts-ext/`)에 두고, **출처 URL·sha256·받은 날짜를 적은 목록 파일만 커밋**한다. 내려받은 파일은 신뢰하지 않는 데이터로 다룬다(실행하지 않는다, 파싱만 한다). 요청에 개인정보를 넣지 않는다.
- **통과 기준은 실험을 돌리기 전에 코드에 고정한다.** 결과를 본 뒤 기준·문턱·대상을 바꾸지 않는다. 바꿔야 한다고 판단하면 바꾸지 말고 이유와 함께 보고한다. 조사용 스위치는 PASS 를 낼 수 없게 한다.
- 모든 실험은 PASS / FAIL / SKIP / ERROR 를 구분하고, FAIL·ERROR 가 있으면 종료 코드 1. 판정 확인이 하나라도 실행되지 않았으면 PASS 가 아니다. 결과는 `spike/out/<exp>/results.json` 에 쓴다.
- 검사가 실제로 잡을 수 있다는 증거(일부러 틀리게 한 양성 대조)를 판정마다 하나 이상 둔다.
- 1A단계의 판정과 실험(exp1~exp9)의 결과가 바뀌면 안 된다. `spike/lib` 를 고치면 `node --test spike/lib/*.test.mjs` 전체와 영향받는 기존 실험을 다시 돌려 판정이 그대로인지 확인한다(exp5·exp6 는 종료 코드 1 이 올바른 상태: exp5 4 PASS/2 FAIL, exp6 폭 0/6·윤곽 4/6).
- 라이브러리(pdf-lib, fontkit, pdfjs-dist)·CLI 의 이름·옵션은 기억으로 쓰지 않는다. context7 로 확인하고, 설치본(`spike/node_modules` 의 소스·타입 정의)과 다르면 설치본이 기준이다. 무엇을 확인했는지 보고서에 적는다.
- 측정한 것과 가정한 것을 구분해 보고한다. 실행하지 않은 것은 "확인하지 못함". 원인을 확정하지 못했으면 "미확정".
- 서버·브라우저 프로세스를 띄웠으면 끝내기 전에 끈다. 포트 8081 의 기존 프로세스는 건드리지 않는다.
- 코드 주석·문서·커밋 메시지는 한국어, 식별자는 영어. 함수·상수는 50줄을 넘거나 두 파일 이상에서 쓰이면 `spike/lib` 로 분리한다.
- 브랜치 `spike/stage1a` 에서 이어서 작업한다. 푸시·머지는 하지 않는다. 스펙 파일은 고치지 않는다.
- 화면 확인은 이 Mac 한 대에서만 가능하다. Windows 는 이 계획으로 닫을 수 없으며 "확인하지 못함"으로 남긴다.

## 파일 구조

- `spike/lib/visual-metric.mjs` (+ `.test.mjs`) — 두 그림의 "눈에 보이는 차이" 지표
- `spike/lib/pdfjs-render.mjs` — 헤드리스 Chrome 으로 PDF.js 그림을 얻는 함수
- `spike/lib/type3-font.mjs` (+ `.test.mjs`) — 폰트 윤곽으로 Type 3 폰트 사전 만들기
- `spike/lib/pdf-outline.mjs` (+ `.test.mjs`) — PDF 안 폰트의 글자 윤곽을 형식에 상관없이 얻기
- `spike/lib/text-run.mjs`, `font-info.mjs`, `edit.mjs` — 보강(Task 5·6)
- `spike/exp/exp10-visual-metric.mjs` … `exp17-browser-cost.mjs` — 작업별 실험
- `spike/fixtures/make-fixtures2.mjs`, `spike/fixtures/pdf2/` — 추가 fixture
- `spike/fixtures/public-samples.json`, `spike/fixtures/fonts-ext.json` — 내려받은 것의 출처 목록
- `docs/superpowers/spike/2026-12-03-stage1a2-results.md` — 결과 보고서

기존 모듈의 공개 함수(이 계획의 작업들이 쓰는 것): `loadPdf(path, options)`, `savePdf(doc, path)`, `readPageContent(page)`, `writePageContent(page, bytes, {deleteOld})`, `parseContent(bytes)`, `serializeContent({ops, source})`, `pageFonts(page)`, `extractRuns(ops, fonts)`, `findSpan(runs, find)`, `replaceSpan(parsed, runs, fonts, span, newText, opts)`, `lineBand`, `diffOutsideBand`, `diffInsideBand`, `renderPage(pdfPath, pageNo, outPrefix, {dpi, password})`, `readPpm`, `diffImages`, `fontkitPath`, `type3Path`, `samplePath`, `compareOutlines`, `FIXTURES`, `findFontFile(family, style)`, `listTargets()`, `OUT_DIR`, `FIXTURE_DIR`, `SAMPLE_DIR`. 시그니처는 쓰기 전에 파일에서 확인한다.

---

### Task 1: 눈에 보이는 차이 지표와 스크립트로 돌리는 PDF.js 그리기

1A단계의 자동 판정(화소 일치)은 눈에 보이는지를 재지 못했고, 유일하게 눈에 보인 결함은 사람이 찾았다. 이 작업은 나머지 작업이 쓸 판정 도구를 만든다.

**Files:**
- Create: `spike/lib/visual-metric.mjs`, `spike/lib/visual-metric.test.mjs`, `spike/lib/pdfjs-render.mjs`, `spike/exp/exp10-visual-metric.mjs`
- Modify: `spike/exp/pdfjs-view.html` (필요하면)

**Interfaces:**
- Produces: `renderPdfjs(pdfPath, {dpi, disableFontFace = false, password}) → {width, height, gray: Uint8Array}` (쪽 1, 흰 바탕 회색조). `renderPoppler(pdfPath, {dpi})`, `renderMac(pdfPath)` 도 같은 모양으로 돌려주는 얇은 포장을 둔다.
- Produces: `compareRegion(a, b, box) → {inkRatio, strokeRatio, centroidShiftPx, bboxDiffPx, diffPixels}` — `a`,`b` 는 위 모양의 그림, `box` 는 화소 사각형. `inkRatio` = 어두운 정도 합의 비, `strokeRatio` = 획 굵기 추정값(잉크 넓이 ÷ 윤곽 길이 같은, 굵기에 단조인 값)의 비.
- Produces: `VISIBLE_THRESHOLDS` (고정 상수)와 `isVisiblyDifferent(metrics) → {visible: boolean, reasons: string[]}`.

- [ ] **Step 1: 헤드리스 Chrome 으로 PDF.js 그림 얻기.** Playwright 없이 `node` 한 줄로 PDF.js 그림을 얻는다. 방법은 구현자가 정하되(예: 임시 정적 서버 + `--headless --dump-dom` 으로 화소 데이터를 DOM 에 실어 받기) 새 패키지를 쓰지 않고, 끝나면 서버를 끈다. Chrome 플래그는 `--help`/공식 문서로 확인한다.
- [ ] **Step 2: 회귀 확인.** 1A단계 Task 10 의 수치를 다시 낸다: exp5 `ko-chrome-pretendard` 결과-정답 150dpi 334화소(문턱 8)·잉크 +20.4%, `disableFontFace` 에서 55화소. 다르면 고치려 하지 말고 "헤드리스와 창 있는 브라우저의 차이"로 수치와 함께 보고한다(그 경우 이후 판정은 헤드리스 수치를 기준으로 한다).
- [ ] **Step 3: 지표 구현과 단위 테스트(TDD).** 합성 그림(직사각형 획)으로: 획을 1화소 굵게 하면 `strokeRatio` 가 오르고, 0.5화소 옮기면 `centroidShiftPx` 만 변하고, 같은 그림이면 모두 1/0 임을 시험한다.
- [ ] **Step 4: 보정용 fixture.** 같은 문장을 (a) 같은 폰트로 다시 만든 것, (b) 위치만 0.25·0.5 화소 옮긴 것, (c) 한 단계 다른 굵기(Pretendard Regular↔Medium, NanumGothic↔Bold), (d) 크기 2%·5% 다른 것, (e) 전혀 다른 글꼴로 만든다(LibreOffice 로, `make-fixtures2.mjs`). 세 엔진(poppler 150dpi, macOS, PDF.js 150dpi)에서 낱말 단위로 지표를 잰다.
- [ ] **Step 5: 문턱 고정.** 규칙(미리 정함): (a)(b)는 "구별되지 않음", (c)(e)와 (d) 5%는 "구별됨"이어야 한다. (d) 2%는 기록만 한다. 각 지표에서 (a)(b)의 최댓값과 (c)(d5%)(e)의 최솟값 사이에 틈이 있으면 그 기하평균을 문턱으로 삼아 `VISIBLE_THRESHOLDS` 에 적는다. 엔진마다 틈이 다르면 엔진별 문턱을 둔다. **틈이 없는 지표는 판정에 쓰지 않고 그렇게 보고한다.** 어느 지표에도 틈이 없으면 이 작업은 FAIL 이고, 이후 작업은 사람이 그림을 여는 방식으로 돌아간다고 보고한다.
- [ ] **Step 6: 지표가 1A의 결함을 잡는지.** exp4·exp5 의 결과 12개 × 세 엔진에 `isVisiblyDifferent` 를 적용한다. 기대(미리 적음): PDF.js 기본의 exp5 `ko-chrome-pretendard` 는 `visible: true`. 나머지 35칸의 결과는 기록하고, 1A에서 사람이 "구별되지 않음"으로 본 칸이 `true` 로 나오면 그 그림을 직접 열어 어느 쪽이 맞는지 적는다.
- [ ] **Step 7: 커밋** — `눈에 보이는 차이 지표와 헤드리스 PDF.js 그리기 추가`

**통과 기준:** Step 2 회귀 수치 기록, Step 3 테스트 통과, Step 5 에서 판정에 쓸 지표가 하나 이상 엔진마다 정해짐, Step 6 의 기대 칸이 `true`.

---

### Task 2: Type 3 문서의 굵은 새 글자 — 원인과 대응 (결정 B)

**Files:**
- Create: `spike/lib/type3-font.mjs`, `spike/lib/type3-font.test.mjs`, `spike/exp/exp11-type3-insert.mjs`

**Interfaces:**
- Consumes: Task 1 의 `renderPdfjs`, `renderPoppler`, `renderMac`, `compareRegion`, `isVisiblyDifferent`.
- Produces: `buildType3Font(doc, fontkitFont, chars, {fontMatrix}) → {ref, codeOf(char)}` — 글자 윤곽을 `CharProcs` 그리기 명령으로 담은 Type 3 폰트 사전(FontBBox, FontMatrix, Encoding/Differences, Widths, ToUnicode 포함)을 문서에 넣는다.

- [ ] **Step 1: 원인 대조 실험.** 같은 폰트 파일(Pretendard Regular)의 같은 문장을 한 쪽에 두 번 찍은 PDF 를 만든다: 한 번은 폰트로 넣고(pdf-lib `embedFont`), 한 번은 `buildType3Font` 로. 미리 적는 가설: "PDF.js 기본 설정은 폰트로 넣은 글자를 브라우저 글자 그리기로, Type 3 을 도형 채우기로 그려서 굵기가 달라진다." 판정: PDF.js 기본에서 두 줄의 `inkRatio` 가 1A에서 본 +20% 와 같은 방향·비슷한 크기(±5%p)이고 `disableFontFace` 에서는 Task 1 문턱 안이면 가설 지지, 아니면 기각으로 적는다. 나눔고딕(TrueType)으로도 반복한다. poppler·macOS 수치도 기록한다.
- [ ] **Step 2: Type 3 폰트 만들기(TDD).** 단위 테스트: 만든 사전의 필수 키, `pdftotext` 가 글자를 읽음(ToUnicode), 폭이 원 폰트 전진폭과 1/1000 em 안에서 같음, `type3Path` 로 다시 읽은 윤곽이 원 윤곽과 `compareOutlines` 2‰ 이하.
- [ ] **Step 3: 대응 ② 실험.** exp5 와 같은 편집("기간"→"해지")을 `ko-chrome-pretendard` 에 하되 새 글자를 Type 3 으로 넣는다. 원본 Type 3 사전의 FontMatrix·크기 관례에 맞춘다. 확인(모두 미리 고정): ① `pdftotext` 가 새 낱말을 읽음 ② 줄 밖 화소가 원본과 같음(poppler 150dpi) ③ 세 엔진 모두에서 바꾼 낱말 상자의 `isVisiblyDifferent`(결과 대 정답)가 false ④ PDF.js 기본에서 `inkRatio` 가 Task 1 문턱 안 ⑤ 원래 폰트 사전 불변 ⑥ 낱말 횟수. 양성 대조: exp5 의 기존 결과(폰트로 넣은 것)는 ③④에서 걸려야 한다.
- [ ] **Step 4: 다른 문서 종류에 대한 부작용.** Type 3 이 아닌 5종에는 이 방법을 쓰지 않는다는 규칙("이웃 글자가 Type 3 일 때만")을 확인하기 위해, 5종의 exp5 결과에 `isVisiblyDifferent` 를 세 엔진에서 다시 적용해 표로 낸다(Task 1 Step 6 의 수치 재사용 가능).
- [ ] **Step 5: 대응 ①(`disableFontFace`) 정리.** 6종 × 결과/정답에서 기본 대비 지표 변화를 표로 낸다. 편집기 화면이 원본 PDF 의 다른 뷰어 모습과 달라지는 정도(전체 글자 `inkRatio`)를 수치로 적는다.
- [ ] **Step 6: 비용 기록.** Type 3 으로 넣을 때의 파일 증가, 글자 선택·검색 가능 여부(`pdftotext`), 힌팅이 없어 작은 크기에서 흐려지는지(8pt·10pt·12pt 로 Step 1 PDF 를 만들어 세 엔진 지표).
- [ ] **Step 7: 커밋** — `Type 3 문서에 새 글자를 Type 3 으로 넣는 실험 추가`

**통과 기준:** Step 3 의 ①~⑥ 과 양성 대조. 실패하면 어느 엔진·어느 확인인지와 수치를 적는다.

---

### Task 3: 다른 폰트 파일로 하는 같은 폰트 판정 (결정 D)

**Files:**
- Create: `spike/lib/pdf-outline.mjs`, `spike/lib/pdf-outline.test.mjs`, `spike/exp/exp12-font-variants.mjs`, `spike/fixtures/fonts-ext.json`

**Interfaces:**
- Produces: `pdfGlyphOutlines(pdfPath, {page = 1}) → Map<fontRefOrName, Map<unicode, path>>` — PDF 안에 든 폰트의 글자 윤곽을 Type 1·CFF·TrueType·Type 3 모두에서 em 단위 경로로 돌려준다.
- Consumes: `compareOutlines`, `samplePath`, Task 1 의 지표.

- [ ] **Step 1: PDF 쪽 윤곽을 형식에 상관없이 얻기.** 1순위: 설치된 pdfjs-dist 가 글자 윤곽(경로 명령)을 내주는지 설치본 소스에서 확인하고(예: `disableFontFace`/`fontExtraProperties` 와 `commonObjs`), 되면 그것을 쓴다. 2순위: Type 1 만 직접 해석한다(eexec 복호화 + charstring 해석, 표준 알고리즘). 어느 쪽이든 단위 테스트로: 이미 fontkit 으로 읽을 수 있는 fixture(TrueType·Type0)에서 새 경로와 기존 `fontkitPath` 경로가 2‰ 안에서 같음을 보인다(새 수단의 검증).
- [ ] **Step 2: Type 1 판정.** `ko-pretendard`(Type 1)에 exp6 과 같은 후보 집합·같은 규칙(맞는 후보 ≥ 0.99, 틀린 후보 < 0.5)을 적용한다. 1A에서 "불가"였던 칸이 채워지는지 본다.
- [ ] **Step 3: 변형 폰트 모으기.** 같은 디자인의 다른 파일을 공식 배포처에서 받는다(OFL 확인): Pretendard 의 TTF 정적판·가변판(wght 400 인스턴스)·한 단계 이전 배포판, 나눔고딕의 다른 배포본(예: Google Fonts 판), Noto Sans KR 과 Source Han Sans K(같은 디자인의 다른 포장), 가능하면 Noto Sans KR 정적판·가변판. 받지 못한 것은 "받지 못함"으로 적는다. 목록을 `fonts-ext.json` 에 적는다.
- [ ] **Step 4: 거리 분포 측정.** PDF 쪽 윤곽(6종 fixture + Noto/Source Han 으로 만든 fixture 1종) 대 후보 윤곽의 글자별 최대 거리(‰ em)를 네 집단으로 잰다: 같은 파일 / 같은 디자인 다른 파일 / 같은 집안 이웃 굵기 / 다른 글꼴. 집단별 분포(최소·중앙·95%·최대)와, 허용 오차 2·5·10·20‰ 에서의 윤곽 점수를 표로 낸다.
- [ ] **Step 5: 판정 규칙(미리 고정).** "어떤 허용 오차 하나에서, 같은 디자인 다른 파일 쌍이 모두 ≥ 0.95 이고 이웃 굵기·다른 글꼴이 모두 < 0.5" 이면 PASS, 그런 허용 오차가 없으면 FAIL. 문맥 대체 글리프는 "후보 폰트의 모든 글리프 중 가장 가까운 것"으로 찾는 방식을 정식으로 쓰고, 틀린 후보 점수가 그 때문에 오르는지 함께 본다.
- [ ] **Step 6: 다른 파일로 넣은 글자가 눈에 보이게 다른가.** "같은 디자인 다른 파일" 각각으로 exp5 편집을 하고(Type 3 문서는 Task 2 방식), 세 엔진에서 `isVisiblyDifferent`(결과 대 정답)를 잰다. 폭이 다르면 뒤 글자 위치 차이(pt)도 적는다. 이것이 "윤곽 판정이 같다고 한 폰트로 고치면 정말 구별되지 않는가"의 직접 증거다.
- [ ] **Step 7: 커밋** — `다른 폰트 파일로 하는 같은 폰트 판정 실험 추가`

**통과 기준:** Step 1 테스트, Step 2 판정, Step 5 판정을 각각 PASS/FAIL 로. Step 6 은 표(판정 없음, 단 Step 5 가 "같다"고 한 쌍 중 눈에 보이게 다른 것이 있으면 강조해 보고).

---

### Task 4: 공개 문서 모으기와 문서 조사 (결정 F, 전반)

**Files:**
- Create: `spike/fixtures/public-samples.json`, `spike/exp/exp13-survey.mjs`
- Modify: `spike/exp/exp1-inventory.mjs` 또는 새 조사 코드(폼 묶음 안 폰트 포함)

- [ ] **Step 1: 모으기.** 누구나 받을 수 있게 공개된 한국어 PDF 를 30개 이상, 만든 프로그램이 다양하도록 받는다(`pdfinfo` 의 Producer/Creator 기준): 한컴(한글) 계열, MS Word, Acrobat/PDFMaker, macOS Quartz, Chrome/Skia, LibreOffice, 그 밖(리포팅 도구, 인쇄 드라이버, 스캔+OCR), 편집 제한·암호 문서가 있으면 포함. 출처는 정부·공공기관·대학·공개 표준 문서처럼 공개 배포가 분명한 곳으로 한다. `samples/public/` 에 두고 URL·sha256·Producer·Creator·쪽수·크기를 `public-samples.json` 에 적는다. 한 프로그램에 치우치면(같은 Producer 가 40% 초과) 더 찾는다. 로그인·동의가 필요한 자료, 개인정보가 담긴 자료는 받지 않는다. 추가로 이 PC 에서 macOS Quartz PDF 를 직접 하나 만든다(`swift` 또는 `cupsfilter`).
- [ ] **Step 2: 조사 항목(문서별·전체 집계).** 폰트 사전 수와 종류(Type 1 / TrueType / Type0+CIDFontType0·2 / Type 3 / MMType1), 내장 여부(FontFile·FontFile2·FontFile3 과 그 Subtype), Type0 의 Encoding(Identity-H/V, 미리 정의된 CMap 이름, 내장 CMap), ToUnicode 유무, 단순 폰트의 Encoding/Differences, 폼 묶음 유무와 그 안의 글자 유무, 쪽당 내용 스트림 수, `Tc`·`Tw`·`Tz`·`Ts`·`Tr`(특히 3=보이지 않음) 사용, 세로쓰기, 쪽 회전·CropBox 원점, 암호화 방식(V/R, 알고리즘)과 권한, 증분 저장 여부, 태그·`ActualText`·`ReversedChars`. 쪽이 많은 문서는 앞 20쪽만 본다(그렇게 했다고 적는다).
- [ ] **Step 3: 조사 코드 검증.** fixture 20개에서 1A의 `inventory.json` 과 같은 수치(폰트 사전 69개, TrueType 9·Type 1 3·Type0 3·Type 3 54)가 나오는지 확인한다. 폼 묶음·`Tc`·미리 정의된 CMap 을 일부러 넣은 합성 PDF 3개(pdf-lib 로 직접 내용 스트림을 써서 만든다)로 각 항목이 잡히는지 양성 대조를 한다.
- [ ] **Step 4: 집계 표.** "1A 엔진이 그대로 다룰 수 있는 문서"의 비율을 조건별로 낸다: (가) 글자가 있는 쪽이 모두 지원 형식(내장 폰트 + ToUnicode + Identity-H 또는 단순 폰트), (나) Type 3 포함, (다) Type 1 포함, (라) 미리 정의된/내장 CMap, (마) 비내장 폰트, (바) 폼 묶음 안 글자, (사) 스캔(글자 없음/보이지 않는 글자). Producer 별로도 나눈다. 표본이 30여 개의 편의 표본임을 명시한다.
- [ ] **Step 5: 왕복.** exp2(읽고 그대로 쓰기)를 표본에 돌려, 화소가 달라지는 문서를 원인별로 분류한다. 분류하지 못한 것은 "원인 모름"으로 개수와 파일명을 적는다.
- [ ] **Step 6: 커밋** — `공개 문서 표본 조사 실험 추가` (목록·코드만. PDF 는 커밋하지 않음)

**통과 기준:** 조사이므로 비율에 대한 통과 기준은 없다. Step 3 의 일치와 양성 대조가 통과 기준이다.

---

### Task 5: 추출기 보강과 실제 문서의 글자·위치 (결정 F, 1A 보고서 6절 R1·R3)

**Files:**
- Modify: `spike/lib/text-run.mjs`, `spike/lib/font-info.mjs`, 해당 `.test.mjs`
- Create: `spike/exp/exp14-real-positions.mjs`

**Interfaces:**
- Produces: `extractRuns` 가 조각마다 `unsupported?: string`(읽을 수 없는 이유)를 달고, 조용히 버리지 않는다. `extractPageRuns(page) → {runs, dropped: [{reason, count}]}` — 폼 묶음을 따라 들어가고(행렬 적용, 순환 방지), 여러 내용 스트림을 이어 읽는다.

- [ ] **Step 1 (TDD): 조용히 버리지 않기.** 폰트를 찾지 못한 글자 명령, 해석하지 못한 코드를 버리지 말고 이유와 개수를 돌려준다.
- [ ] **Step 2 (TDD): Type0 인코딩.** Identity-H/V 는 그대로. 내장 CMap 은 `codespacerange`·`cidrange`·`cidchar` 를 읽어 가변 길이 코드를 CID 로 바꾼다. 미리 정의된 CMap(KSC-EUC-H, KSCms-UHC-H, UniKS-UCS2-H, UniKS-UTF16-H 등)은 pdfjs-dist 에 들어 있는 CMap 자료(`cmaps/`)를 읽을 수 있으면 쓰고, 못 쓰면 `unsupported` 로 표시한다(틀리게 읽는 것보다 못 읽는다고 하는 것이 맞다). W 폭은 코드가 아니라 CID 로 찾는다.
- [ ] **Step 3 (TDD): 간격과 배율.** `Tc`·`Tw`·`Tz` 를 전진폭에 반영한다(`Tw` 는 1바이트 코드 32 에만). exp3 의 폭 비교도 PDF.js 의 폭 정의에 맞춘다(설치본 소스에서 확인).
- [ ] **Step 4 (TDD): 폼 묶음·여러 스트림·쪽 회전·CropBox 원점.**
- [ ] **Step 5 (TDD): 단순 폰트에서 ToUnicode 가 없을 때** Encoding/Differences 와 표준 인코딩으로 글자를 얻고, 그것도 안 되면 `unsupported`.
- [ ] **Step 6: 회귀.** 단위 테스트 전체, exp1·exp3·exp4·exp5·exp7 을 다시 돌려 1A 판정이 그대로인지 확인한다.
- [ ] **Step 7: 실제 문서의 글자·위치.** 표본 전체(앞 20쪽)에서 우리 글자·위치·폭을 PDF.js 와 비교한다(exp3 방식, 허용 오차도 exp3 그대로). 쪽마다 일치율을 내고, 99% 미만인 쪽을 원인별로 분류한다(지원 안 함으로 표시된 것 / 표시 없이 틀린 것). **"표시 없이 틀린 것"이 이 실험의 핵심 수치다**: 엔진이 틀린 줄 모르고 틀리는 경우이기 때문이다. 통과 기준(미리 고정): 표시 없이 틀린 쪽이 전체 쪽의 1% 이하. 넘으면 FAIL 이고 원인 상위 3개를 적는다. 원인을 고쳐 다시 돌리는 것은 허용하되(실제 문서로 추출기를 고치는 것이 이 작업의 목적), 고친 것과 고친 뒤 수치를 모두 적고, 표본을 빼서 맞추지 않는다.
- [ ] **Step 8: 커밋** — `추출기 보강과 실제 문서 글자·위치 실험 추가`

**통과 기준:** Step 6 회귀, Step 7 의 1% 기준.

---

### Task 6: 폭이 달라지는 수정과 낱말 일부 수정 (결정 E)

**Files:**
- Modify: `spike/lib/edit.mjs`, `spike/lib/edit.test.mjs`
- Create: `spike/exp/exp15-width-change.mjs`, `spike/fixtures/make-fixtures2.mjs`(추가), `spike/fixtures/pdf2/*-wide.pdf`, `*-narrow.pdf`

**Interfaces:**
- Produces: `replaceSpan` 이 (a) 구간이 조각의 일부만 덮는 경우, (b) 새 글자 수·폭이 원래와 다른 경우를 다루고, 같은 줄의 뒤따르는 글자를 폭 차이만큼 민다(Chrome 식 `Td`/`Tm` 문서와 `TJ` 문서 모두). `findSpan` 은 줄을 넘는 일치를 기본으로 하지 않는다(줄 구분은 기준선 차이로 판단).

- [ ] **Step 1: 정답 fixture.** 6종 각각에 대해 원문과 한 낱말만 다른 정답을 같은 프로그램으로 만든다: 넓어지는 것("3일"→"30일", "three"→"thirteen")과 좁아지는 것("이내로"→"내로", "contract"→"deal"), 모두 그 문서 폰트에 이미 있는 글자만으로(없는 글자가 필요하면 그 fixture 의 낱말을 바꿔 조건을 맞춘다). 왼쪽 정렬 한 줄 안에서 끝나는 문장으로 한다.
- [ ] **Step 2 (TDD): 일부 덮기와 밀기.** 단위 테스트를 먼저 쓴다: 조각 가운데 일부만 바꾸기, 글자 수가 늘고 줄 때 뒤 조각의 위치, 편집 구간 밖 TJ 조정값 보존, 구간 안 조정값은 버리지 않고 "남은 글자 쌍에 해당하는 값만 유지"(규칙을 테스트 이름에 적는다), 줄을 넘는 낱말은 찾지 않음, 같은 줄에 다른 폰트 조각이 있을 때 새 글자의 폰트는 **바뀌는 낱말의 원래 폰트**에서만 찾음(1A 6절 R2).
- [ ] **Step 3: 실험.** 6종 × 2방향. 확인(미리 고정): ① `pdftotext -raw` 가 정답과 같은 글 ② 줄 밖 화소가 원본과 같음 ③ 같은 줄 뒤 글자들의 위치가 정답과 0.05pt 이내(우리 추출기로 정답 PDF 를 읽어 비교) ④ 세 엔진에서 그 줄 전체의 `isVisiblyDifferent`(결과 대 정답) false ⑤ 폰트 수 그대로 ⑥ 낱말 횟수. poppler 화소 차이는 기록만 한다. 양성 대조: 밀기를 끈 결과는 ③에서 걸려야 한다.
- [ ] **Step 4: 한 낱말 안에서 원래 폰트 글자와 새 폰트 글자가 섞이는 Chrome 식 구간**("기간"→"기한": "기"는 있고 "한"은 없을 때처럼, fixture 에 맞는 낱말을 고른다)을 Chrome 2종에서 한다(Type 3 문서는 Task 2 방식). 확인은 Step 3 과 같다.
- [ ] **Step 5: 회귀.** exp4·exp5 판정 그대로.
- [ ] **Step 6: 커밋** — `폭이 달라지는 수정과 낱말 일부 수정 실험 추가`

**통과 기준:** Step 3·4 의 확인 전부와 양성 대조.

---

### Task 7: 다른 프로그램이 만든 암호 문서

**Files:**
- Create: `spike/exp/exp16-encryption-variants.mjs`

- [ ] **Step 1: 대상 만들기·모으기.** (a) macOS Quartz 로 열기 암호·권한 암호 문서를 만든다(`swift` 로 `CGPDFContext` 의 암호 옵션, 키 이름은 SDK 헤더에서 확인). (b) LibreOffice 로 만들 수 있는 암호화 방식을 모두 만든다(명령줄 필터 옵션을 문서로 확인. 1A의 RC4 외에 AES 를 낼 수 있는지). (c) Task 4 표본 중 암호화된 것. (d) 1A exp8 이 pdf-lib 로 다시 건 AES-256 파일. 각 파일의 방식(V/R/알고리즘)을 `pdfinfo` 와 Encrypt 사전에서 읽어 표로 낸다. 만들 수 없던 방식(예: 다른 프로그램의 AES-256 R6)은 "대상을 구하지 못함"으로 적는다.
- [ ] **Step 2: 열기.** 각 파일을 pdf-lib 로(맞는 암호 / 빈 암호 / 틀린 암호), pdfjs-dist 로(Node) 연다. 통과(미리 고정): 맞는 암호(편집 제한만 걸린 문서는 빈 암호)로 열리고 `pdftotext` 기준 글자와 같으며, 틀린 암호는 거부된다. 암호를 모르는 공개 표본의 열기 암호 문서는 SKIP.
- [ ] **Step 3: 권한 보존.** 원본의 권한 플래그를 읽어 같은 권한으로 다시 거는 것이 pdf-lib 로 되는지 본다(설치본 API 확인). 결과의 `pdfinfo` 권한이 원본과 같은지 비교한다. 안 되면 무엇이 안 되는지 적는다.
- [ ] **Step 4: 우리가 다시 건 AES-256 파일을 macOS 미리보기 엔진과 PDF.js 가 여는지.** PDF.js 는 `renderPdfjs(..., {password})`, macOS 는 `swift` 로 `CGPDFDocument` 의 암호 해제 함수를 써서 확인한다.
- [ ] **Step 5: 커밋** — `다른 프로그램이 만든 암호 문서 실험 추가`

**통과 기준:** Step 2 의 기준을 구한 대상 전부에서. Step 3·4 는 됨/안 됨을 사실대로.

---

### Task 8: 브라우저 안에서의 비용

스펙 3.4 는 편집할 때마다 쪽을 다시 만든다. 지금까지 모든 엔진 코드는 Node 에서만 돌았다.

**Files:**
- Create: `spike/exp/exp17-browser-cost.mjs`, `spike/exp/browser-cost.html`, `spike/exp/browser-cost.worker.js`

- [ ] **Step 1: 번들러 없이 브라우저에서 불러올 수 있는지.** 설치된 `@cantoo/pdf-lib`·`@cantoo/fontkit` 패키지에 브라우저에서 바로 불러올 수 있는 배포 파일(ESM/UMD)이 있는지 `package.json` 의 `exports`·`dist` 에서 확인한다. 없으면 새 도구를 설치하지 말고 "번들러 없이 측정 불가"로 보고하고 Step 2 를 Node 에서의 시간·메모리 측정으로 대신한다(그렇게 했다고 명시).
- [ ] **Step 2: 측정(헤드리스 Chrome, Web Worker 안).** (a) 폰트 열기: 나눔고딕 TTF, Pretendard OTF, 가장 큰 한글 폰트(Task 3 에서 받은 Noto/Source Han, 약 10MB 이상) (b) 글자 2개·50개·500개 조각 만들어 넣기 (c) 1쪽 문서 저장, 100쪽 문서(fixture 를 100번 복사해 만든 것) 열기·한 쪽 고치기·전체 저장 (d) 50MB 에 가까운 문서(큰 그림을 넣어 만든 것) 열기·저장. 각각 5번 재서 중앙값·최댓값(ms)과 가능하면 메모리(`performance.memory` 는 Chrome 전용임을 명시)를 적는다.
- [ ] **Step 3: 기록.** 통과 기준은 두지 않는다(스펙에 수치 요구가 없음을 스펙에서 확인하고 그렇게 적는다. 있으면 그 수치를 기준으로 쓴다). 대신 "편집 한 번에 사용자가 기다리는 시간"으로 읽을 수 있게 표를 만든다.
- [ ] **Step 4: 커밋** — `브라우저 안 비용 측정 실험 추가`

---

### Task 9: 결과 보고서 2판과 판정

**Files:**
- Create: `docs/superpowers/spike/2026-12-03-stage1a2-results.md`

- [ ] **Step 1: 전체 재실행.** 단위 테스트와 exp1~exp17 을 하나씩 따로 돌려 종료 코드와 요약 줄을 기록한다(`&&` 로 잇지 않는다).
- [ ] **Step 2: 보고서.** 1A 보고서와 같은 원칙으로 쓴다(맨 앞 한 화면에 결론·되는 것·안 되는 것·결정할 것, 수치에는 단위, 측정과 가정 구분, 다시 재지 않은 수치 표시). 구성: 0 먼저 읽을 것 / 1 결정 B~G 별 결과(무엇을 물었고, 기준이 무엇이었고, 무엇이 나왔나) / 2 실제 문서 조사(표본의 한계 명시) / 3 "같은 폰트로 고친다"가 성립하는 범위 — 문서 종류(만든 프로그램·폰트 형식) × 폰트를 어디서 구했나(같은 파일 / 같은 디자인 다른 파일 / 없음) 의 표로, 칸마다 "구별되지 않음 확인 / 구별됨 / 확인하지 못함" / 4 여전히 확인하지 못한 것(Windows 포함) / 5 본 개발에 넘기는 설계 요구(1A의 요구에서 바뀌는 것과 새로 생긴 것) / 6 스펙에 반영할 것의 제안(스펙은 고치지 않고 목록만) / 7 계획과 달라진 것 / 8 다시 실행한 기록 / 9 결론: 1B 로 가도 되는가 — 예 / 조건부(조건 명시) / 아니오 중 하나를 근거와 함께.
- [ ] **Step 3: 1A 보고서와의 관계.** 1A 보고서는 고치지 않는다. 2판 보고서 맨 위에 "1A 보고서의 어느 판정·조건이 이 문서로 갱신되는지"를 표로 둔다.
- [ ] **Step 4: 커밋** — `1A-2단계 결과 보고서 추가`
- [ ] **Step 5: 사용자 보고.** (통제자가 한다.)
