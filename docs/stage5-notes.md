# 5단계 노트

5단계(고급 편집 — 기존 그림·가리기·양식·문단)를 묶음마다 마치며 다음 묶음에 넘길 것을 적는다. 스펙은 `docs/superpowers/specs/2026-12-27-stage5-advanced-edit-design.md`
(구현하며 스펙과 다르게 간 것은 11장 개정 기록), 4단계까지 넘어온 것은 `docs/stage4-notes.md` 끝 절.

## 5단계 A 를 마치며 — B 에 넘길 것

5단계 A(기존 그림 고르기·옮기기·크기·돌리기·지우기·갈아 끼우기, 4단계가 넘긴 정리 넷)를 마치며 B(가리기)가 이어받을 자리를 적는다.
검증 수치와 사람 확인 절차는 `docs/verification/stage5a.md`, 계획은 `docs/superpowers/plans/2026-12-27-stage5a-existing-images.md`(「계획이 정한 것」 D1~D27 과 「개정 1」).

### 그림 길의 자리 — B 가 다시 쓸 것

| 무엇 | 자리 | B 가 쓸 곳 |
|---|---|---|
| 그림 그리기 목록 | `src/engine/image-draws.ts` `listImageDraws`(쪽 내용 + 자원 → `ImageDrawInfo[]`), 쪽 하나 읽기 `src/engine/image-draw-page.ts`(`readImagePage`·`pageImageDraws` — 선반 문서 `lines.doc` 에서, 글 모형에 기대지 않음), 요청 `image-draws`(`src/engine/image-requests.ts`). 타입은 `src/core/image-draw-info.ts` | 가리기 영역에 걸린 그림 그리기 찾기(B1 ⑤·B2). 목록의 `ctm`·`clip`·`mask`·`filter`·`ref` 를 그대로 쓴다 |
| 그리기 순번과 바이트 자리 | 같은 파일 `drawSpans` — 목록과 **한 반복자**를 공유한다(순번 규칙이 둘이면 패치가 엉뚱한 그림에 간다). 이름 자리 = `Do` 의 마지막 피연산자 바이트 | 그리기 지우기 패치. 순번 규칙을 따로 만들지 않는다 |
| 그림 지문 | `src/engine/line-print.ts` `imagePrint`(이름 · 그림 객체 `N G` · CTM 0.01 격자, FNV-1a 두 번) | 가리기는 열쇠가 쪽 + 생성 순번이라 지문이 필요 없지만, 그리기를 가리키는 값을 저장하면 같은 지문으로 거른다 |
| 클립·소프트 마스크 추적기 | `src/engine/image-draw-clip.ts` `ClipTracker`(사각 클립 상자 / 복잡, `q`/`Q`, `W`·`W*`, 글 클립 Tr 4~7, `gs` 의 `/SMask`. q 깊이 초과는 `ClipDepthError` → `unreadable`) | B1 ⑦(클립 경로를 지우지 않음)·B2 의 일부 자르기 판단 |
| 다른 곳의 그리기 | `src/engine/image-draw-uses.ts` `isDrawnElsewhere`(쪽 수준 + 폼 + 자기 자원 없는 폼·Type3, 편집이 지운 그리기는 빼고) | B1 ⑤ "다른 그리기가 없을 때 원래 스트림이 결과에 없음"의 알림 판단 |
| 이름 정리 | 쪽마다 `src/engine/image-edit-write.ts` `attachImages`(그 쪽 자원 사본에서 더 그리지 않는 원래 이름 빼기 — D14′ (a), 폼·Type3 안 이름은 `src/engine/image-edit-names.ts` `nestedDrawNames`), 문서 전체 `src/engine/image-edit-cleanup.ts` `dropGoneImages`(공유 `/XObject` 사전 사본에서 빼기 — D14′ (b)), 남음 셈 `keptCount`·`copyKeptCount` | 가리기가 그림을 통째로 지울 때 같은 두 걸음을 부른다. 걷기는 `build-resource-walk.ts`·`build-name-use.ts` 를 다시 쓴다 |
| 쓰기 자리 | `src/engine/page-edit-write.ts`(저장·subset 미리보기 — `rewritePipeline` 의 새로 읽기 뒤·쪽 다시 짜기 앞), copy 미리보기는 `src/engine/page-preview.ts`. 글 패치와 그림 패치는 모두 원본 바이트 기준이고 `src/engine/image-edit-overlap.ts` 로 겹침을 본 뒤 이어 붙여 한 번에 쓴다 | 스펙 3.2 대로 가리기는 이 걸음 **뒤의 쪽**에 적용한다 — 이 자리 다음에 둔다 |
| 즉시 만드는 그림 객체 | `src/engine/draw-images.ts` `ImageShelf.refNow`(JPEG 은 `JpegEmbedder.for(bytes)` → `embedIntoContext(context)`, PNG 는 지금처럼 즉시. 자기 맵, shelf 는 문서마다 하나) | 스펙 3.2 "3단계 그림은 가리기 걸음 앞에서 실제 객체로 만든다" — 이 함수로 만든다 |
| 행렬 셈 | `src/core/image-matrix.ts`(`mulM`·`conjugate`·`fitMatrix`·`fitOf`·`effectiveMatrix`·`quadOf`·`placeInPage`·`classifyMatrix`, 행 벡터 규칙). `effectiveMatrix(ctm, edit)` 는 쪽 회전을 받지 않는다 — 갈기 맞춤은 편집의 `replacement.fitRotation`(갈 때의 보이는 회전)으로 고정한다. 그래서 그림 패치·결과 행렬은 쪽 회전과 상관없이 같다 | 가리기 영역(쪽 공간) ↔ 그림 공간 바꾸기. 가리기가 갈아 낀 그림에 걸리면 이 결과 행렬(사용자 공간)을 그대로 쓴다 — 지금 회전으로 다시 맞추지 않는다 |
| 수치 | `src/core/image-edit-limits.ts` 한 곳(90%, 클립 여유 0.01pt, 지문 격자, 목록 상한 2000, 편집 상한 2000, 모서리 표시 10px) | B 의 수치도 같은 꼴로 한 곳에 |

### 편집 값에 필드를 더할 때 고칠 곳

A 는 `DocState` 에 `imageEdits` 를 더했다(과제 1·4·5). B 가 `redactions` 를 더할 때 같은 자리를 고친다(4단계 B 절 「편집 값에 필드를 더할 때 고칠 곳」의 목록과 함께).

- 상태와 꼴: `src/core/doc-state.ts`(필드·`DOC_STATE_KEYS`·`createDocState`·`isPristine` — 빠뜨리면 편집이 있어도 원본 바이트를 내보낸다), 값 모듈
  (`src/core/image-edits.ts` 꼴 — 정규화·`isImageEdit`·쪽별 연산·`imageEditsKept`). `imageEdits` 의 갈기 값은 `{ asset, width, height, fitRotation }` 이다 — 화면 흐름
  (`src/app/image-edit-flow.ts`)이 갈 때의 보이는 회전으로 `fitRotation` 을 정하고, 그 뒤 옮겨도 그대로 둔다. 상태는 세션 메모리에만 있어 값 꼴을 바꿔도 마이그레이션이 없다.
- 쪽 연산: `src/core/page-ops.ts`(`deletePages`·`subsetState` 가 지운·뺀 쪽의 편집을 거름).
- 상태를 읽는 곳: `src/core/content-key.ts`(미리보기 판 열쇠), `src/core/asset-usage.ts`(자산 세기 — 갈기가 자산을 붙잡음), `src/ui/sketchable.ts`(덧그리기 판단),
  `src/app/line-info-store.ts`, `src/app/wire-app.ts`, `src/App.tsx`.
- 리듀서와 흐름: `src/app/app-reduce.ts`·`src/app/image-reduce.ts`(새 사건), `src/app/image-edit-inputs.ts`(엔진 요청 꼴로), 가리기는 `src/app/redact-inputs.ts`
  (줄 정보·바꾸기·그림 목록 요청에 싣는 적용 영역). B3 의 `scrubs` 는 싣지 않는다 — 지우기(altText 의 쪽 내용 `BDC` 사본 포함)는 `rewritePipeline` 에서
  줄·그림 편집과 가리기를 쓴 **뒤** `discardRemoved` 자리에서 돌아(`build.ts` — D15) 편집 요청의 판정과 저장이 같은 "지우기 전" 내용을 보기 때문이다.
  줄 읽기는 `/ActualText` 를 쓰므로(`line-glyph-ops.ts`) 이 차례가 바뀌면 `redact-inputs.ts`·`lineVersion` 도 고친다.
- 엔진: 상태 겉모양 검사(`src/engine/session.ts` `checkTarget` — `redactionsOk`·`isScrubs` 처럼 새 필드의 꼴을 거른다), 저장·미리보기 앞 꼴 검사(`src/engine/image-edit-page.ts` `checkImageEdits`), 선반 없는 다시 쓰기의 막음(`src/engine/image-edit-write.ts` `requireNoImageEdits` —
  `src/engine/build.ts`), 쓰기 대상 쪽(`src/engine/text-edit-write.ts` `pageEditTargets`), 저장 보고(`src/engine/build-notices.ts` + 내려받기 요약 `src/app/download-text.ts`).
- 시험: 상태 키를 세는 기존 시험 다섯 곳(`core/doc-state.test.ts`·`core/edit-record.test.ts`·`core/object-record.test.ts`·`core/view-pages.test.ts`·`ui/sketchable.test.ts`).
- 검증 스크립트: `scripts/verify/object-session.mjs`(새 요청의 세션 메서드), 새 기준 스크립트.
- B3 과제 3 의 `scrubs`(지우기 선택)는 이 목록을 따라 고쳤다: 필드·`DOC_STATE_KEYS`·`createDocState`(`isPristine` 은 보지 않는다 — D13), `subsetState`·`previewState`
  (효력 옮기기 — D25 ④), `content-key.ts`(다섯째 꼴), `sketchable.ts`(건드리는 쪽은 판 바꿈 없음), 리듀서(`redact-apply-commit` — `src/app/redact-scrub-commit.ts`),
  `checkTarget`(`isScrubs`), 상태 키 시험 다섯, 시험 도우미 `src/ui/test-support/redact-harness.ts`(손으로 짓는 상태). 자산·줄 정보 판·`wire-app`·`App.tsx`·저장 보고·`object-session.mjs` 는 `scrubs` 가 닿지 않아 고치지 않았다
  (저장 보고의 지우기 셈은 과제 10~13).

### 남은 위험(알고 둔 것)

- **그림 목록 첫 요청이 원본 전체 파싱을 한 번 진다**: 선반 열기(`linesOf` → `reopenForRewrite` — 원본 전체를 pdf-lib 로 다시 파싱)가 문서마다 한 번 들고, 앱에서는 줄 정보·판정·그림 목록
  가운데 먼저 온 요청이 진다(kostat-lib-000000011832 첫 요청 276ms 가운데 226ms. 66문서 첫 요청 중앙값 8.4 · 최대 275.4ms, 7/66 이 50ms 넘음 — `stage5a.md` 4절).
  줄이려면 파싱을 열기·정규화와 겹치거나 쪽 단위로 늦게 읽어야 한다(메모리·구조 변경이라 하지 않음). 중복 쪽 판정은 이제 글 모형 없이 선반의 쪽 트리 자리 표로 본다
  (`src/engine/line-shelf.ts` `SourceLines.duplicate` — `7444efb`, 그림 목록과 글 편집 없는 판정이 씀). B 의 판정도 쪽 글 모형이 필요 없으면 이것을 쓴다.
- **첫 미리보기는 원본마다 정규화본 파싱을 한 번 진다**: 앱은 열 때 정규화본을 만들어 세션에 남기고(검증 자식도 `2a24821` 부터 같은 차례), 첫 미리보기가 그것을 pdf-lib 로 읽는다
  (kostat 약 214ms, 첫 미리보기 290.3ms — 300ms 목표 안이지만 여유가 적다).
- **지우기·갈기 판정은 문서 전체를 걷는다**: `sharedElsewhere`(`isDrawnElsewhere`)가 상태의 쪽 차례에 있는 모든 쪽의 그리기·폼을 본다. 55쪽 문서(inha-2013-07)에서 판정 약 1초
  (`stage5a.md` 4절). B 가 같은 함수를 영역마다 부르면 곱으로 늘어난다 — 문서 단위로 한 번 세어 두는 표가 필요할 수 있다.
- **해시로 "지운 자료가 없음"을 볼 때의 함정**: 쪽마다 같은 머리 그림을 따로 넣은 파일(ecma-404-2nd·icbc)에서 `verify:images` ③ 이 "해시가 어디에든 있으면 남음"으로 보아 거짓 FAIL 2 가
  났고, `b9e5bee` 가 같은 해시 스트림 수로 판정하게 고쳤다(`stage5a.md` 2.2 — 제품은 맞았다). B1 ⑤ 도 해시 유무가 아니라 스트림 수나 객체 단위로 본다.
- **copy 미리보기에는 지운 그림 자료가 남는다**: copy 미리보기 길에는 쓸기가 없어 지우거나 간 그림의 바이트가 미리보기 바이트에 남는다(화소는 같다). 내려받는 파일은
  쓸기가 없앤다. **B 의 가리기 미리보기가 같은 길을 쓰면 가린 자료가 미리보기 바이트에 남는다** — 화면 표시용이라 밖으로 나가지 않지만, B 가 미리보기 바이트를
  어디에 쓰는지 볼 것.
- **개체와 갈기가 같은 자산을 쓰면 그림이 두 번 들어간다**: 3단계 개체의 지연 생성 ref 와 갈기의 `refNow` 맵이 따로라서다(크기 손해).
- **글 안(`BT…ET`)에서 그리는 그림은 옮기지도 갈지도 못한다**(지우기만): 맞춤 행렬을 글 객체 안에 끼우면 규격 밖이다(스펙 11장 D6′).
- **`verify:images` 의 지우기 기대는 부분적으로만 독립이다**: remove-only(다른 그리기가 없는 그림)를 고를 때 검증기가 따로 센 그리기 수는 쪽 수준 + 폼 자원만 보고
  패턴·Type3·SMask 참조는 세지 않는다. 그런 데서 그림에 닿으면 같은 해시 스트림 수가 줄지 않아 FAIL 로 드러나지만(거짓 통과 쪽이 아님), 거꾸로 검증기와 엔진이 같은 걸
  놓치면 잡지 못한다.
- **글꼴 상한 미리 셈(D24)은 지금 상태에서 센다**: 이력 전체가 아니라 present 의 열쇠 ∪ 새 열쇠다. 되돌린 편집의 열쇠는 다시 하기 목록에 남아도 세지 않으므로,
  다시 하기로 되살리면 엔진 등록소가 그 열쇠를 다시 등록한다(상한 근처에서는 엔진 font-limit 이 드물게 남는다). [모두 바꾸기] 정책은 미리 세지 않는다.
- **[모두 바꾸기] 요약 닫기는 화면 지켜보기다**(`src/ui/replace-jobs.ts` `watchSummaryDocument`): `doc.history.present` 가 요약의 기준과 참조로 달라지면 닫는다.
  우리 [바꾸기 적용]은 깃발(`summaryWatchGuard`)로 거른다. B 가 문서를 바꾸는 새 길을 더하면 이 지켜보기가 그것도 "문서가 바뀜"으로 본다.
- **판정 중에는 다른 그림 끌기·키를 받지 않는다**(D18′). 개체 끌기는 받는다 — 그 사이 문서가 바뀌면 그림 판정 결과가 stale 로 버려진다(다시 하면 됨).
- **CTM 을 모르는 그리기**(0 행렬)는 화면에서 누르거나 Tab 으로 고를 수 없고 「이 쪽의 그림」 목록에만 있다.

### 사람 확인이 남은 것

`stage5a.md` 6절(결과 칸 비어 있음): 다른 뷰어(Acrobat·미리보기)에서 옮긴·갈아 끼운 그림, 실제 스캔 문서에서 고르기(90% 규칙), 키보드·VoiceOver 로 그림 고르기,
그리고 실제 Chrome 에서 확인하지 못한 것. 4단계까지의 사람 확인(`stage4a.md`·`stage4b.md`·`stage4c.md` 6절)도 아직 비어 있다.

## 5단계 B1 을 마치며 — B2 에 넘길 것

5단계 B1(안전한 가리기 — 지우지 못하는 것은 막는 길)을 마치며 B2(폼 묶음·그림 일부·인라인 그림)와 B3(남은 곳 찾기)가 이어받을 자리를 적는다.
검증 수치와 사람 확인 절차는 `docs/verification/stage5b1.md`, 계획은 `docs/superpowers/plans/2026-12-27-stage5b1-safe-redaction.md`(「계획이 정한 것」 D1~D29 와 「개정 1」),
스펙과 다르게 간 것은 스펙 11장 2026-12-28 묶음 B1 항목.

### 가리기 길의 자리 — B2·B3 가 다시 쓸 것

| 무엇 | 자리 | B2·B3 가 쓸 곳 |
|---|---|---|
| 영역 값 | `src/core/redactions.ts`(`Redaction = { id, rect, applied, origin }`, 쪽별 목록, `pendingCount`·적용 표시), 수치 한 곳 `src/core/redact-limits.ts`, 기하 `src/core/redact-geometry.ts`(닫힌 구간 겹침 — 변만 닿아도 겹침) | B3 의 [그곳도 가리기 표시]는 `origin` 을 넓혀 같은 목록에 영역을 더한다 |
| 계산 결과의 꼴 | `src/core/redact-report.ts`(`RedactBlockReason` 12개·`RedactCounts` 아홉 셈·`RedactPageReport`·`RedactPlanResult.imageObjectsKept`), 문구 `src/app/redact-text.ts` 한 곳 | B2 는 "일부 지움·통째로 지움" 셈을 `RedactCounts` 에 더하고, 지금 막는 까닭(`image-partial`·`form`·`inline-image`·`glyph-in-form`)을 푼다 |
| 글자 판정 | `src/engine/redact-glyphs.ts`(`judgeOf`·`pickGlyphs` — 판정 상자 = 4단계 상자 ∪ FontBBox ∪ 잉크, 쪽 전체 막음 `pageBlockOf`) | B2 의 폼 묶음 안 글자도 같은 판정. B3 의 찾아서 가리기 영역(6.5)도 이 판정 상자로 만든다 |
| 찍기 다시 쓰기 | `src/engine/redact-show.ts`(찍기 연산자 통째로 `[<hex> n …] TJ`, `'`·`"` 풀기, 보정 숫자는 늘 유한) | 폼 묶음 사본 안에서도 같은 함수 |
| 쪽 훑기 | `src/engine/redact-scan.ts`·`redact-scan-ops.ts`·`redact-scan-state.ts`·`redact-scan-res.ts`(칠하기 경계 상자·`W`·`sh`·그림·폼 `Do`·인라인 그림·`BDC` 묶음·무늬), 경로 `redact-path.ts` | B2 의 인라인 그림·폼 안 그림은 이 훑기가 이미 자리를 낸다(지금은 막음 판단에만 씀) |
| 한 쪽의 계획 | `src/engine/redact-page.ts`(`planPageRedaction` — 동기, 입력 `ResourceView`), 영역 하나의 판정 `redact-page-judge.ts`, 대체 글 `redact-marked.ts`, 주석 `redact-annots.ts` | 확인 창과 내려받기가 같은 함수(스펙 6.3)라는 성질을 지킨다 — B2 의 풀기·다시 쓰기도 이 계획에서 셈을 낸다 |
| 쓰기 | `src/engine/redact-write.ts`(`writeRedactions` — 저장·subset 미리보기), copy 미리보기 `src/engine/page-preview.ts`, 정리 `redact-cleanup.ts`(주석·그림 이름·`/Thumb` 등·`/Properties` 복제), 차례 `src/engine/build.ts`(`objectsThenRedact` — 개체 쓰기 → `flush` → 가리기 → 딸린 것 정리 → 쓸기) | B2 의 다시 쓴 그림도 이 걸음 안에서 그 그리기만의 사본으로 |
| 딸린 것 정리 | `src/engine/build-dependents.ts`(가리기가 지운 것이 있으면 쪽 지우기 없이도 주석 짝·칸·동작·XFA·구조 정리), `build-structure.ts`·`build-structure-walk.ts`(OBJR·`/K` 로 닿는 StructElem 대체 글, 순환이면 통째로 빼기)·`build-structure-parents.ts`(`/ParentTree` 로 닿는 StructElem 과 `/P` 조상의 대체 글) | B2 가 폼 안에서 지운 것도 같은 정리를 부른다 |
| 계획 요청 | `src/engine/redact-requests.ts`(`redact-plan` — 상태의 전체 쪽 차례로 만들기 길, 진행 묻기·`EngineCancel`), 앱 흐름 `src/app/redact-flow.ts`·`redact-apply-reduce.ts` | B2 의 그림 풀기는 진행률 단위를 그림 수로 넓힌다(스펙 5.5) |
| 화면 쪽 | 늦게 불러오는 덩어리 `src/ui/redact-chunk.ts`(`loadRedactUi`)·`redact-ui.ts`, 영역 층 `RedactLayer.tsx`, 확인 창 `RedactApplyDialog.tsx`(보기 함수 `redact-apply-view.ts`), 목록·속성 칸 `RedactList.tsx`·`RedactPanel.tsx`, 가린 쪽 실패 `RedactPreviewError.tsx` | B3 의 남은 곳 찾기 확인 창은 같은 덩어리에 넣는다 |
| 가린 줄·그림 | `src/engine/redact-lines.ts`(줄 정보 글 비움 `block: "redacted"`), `src/engine/redact-draws.ts`(가린 그림 A 편집 막음), 요청에 싣는 영역 `redact-areas.ts` | — |

### 편집 값에 필드를 더할 때 — B1 이 고친 곳

B1 은 `DocState` 에 `redactions` 를 더했다. A 절의 목록 그대로 고쳤고, 더한 곳은 다음이다(상태는 세션 메모리에만 있어 마이그레이션이 없다).

- `isPristine`: 적용된 영역이 하나라도 있으면 pristine 아님. 적용하지 않은 영역만 있으면 참(파일에 영향이 없으므로 — D3).
- `content-key`: 적용된 영역만 미리보기 판 열쇠에 든다(`_r…` 는 `_i` 뒤, 적용 영역이 없으면 붙지 않음 — 기존 열쇠 불변). 줄 정보 캐시 열쇠도 같다(`appliedKey`).
- 선반 없는 다시 쓰기 길의 막음 `requireNoRedactions`, 내려받기 요약의 적용하지 않은 영역 경고(앱이 상태에서 셈 — I9), 적용 때 셈 기억 `redactUi.appliedCounts`(I10).

C 과제 3 은 `fieldValues`(양식 칸 값 — `src/core/form-values.ts`)를 같은 목록으로 더했다(상태는 세션 메모리에만 있어 마이그레이션 없음): 필드·`DOC_STATE_KEYS`·`createDocState`·
`isPristine`(채운 값이 있거나 표가 빠지면 거짓), `content-key.ts` 여섯째 꼴 `_f<해시>`(`src/core/form-key.ts` `formKeyOn` — 채움만 있는 쪽은 `redactPartOf` 가 떼고 가린 쪽이 아니라 읽음),
`sketchable.ts`(채운 쪽은 덧그리기 판 바꿈 없음), `checkTarget`(`isFieldValues`), 상태 키 시험 다섯. `subsetState`·`previewState` 는 `...state` 라 따라간다(시험으로 고정).
자산·줄 정보 판·`wire-app`·`App.tsx`·`redact-inputs` 는 `fieldValues` 가 닿지 않아 고치지 않았다.

### 남은 위험(알고 둔 것)

- **넣지 않은 표준 14 글꼴 쪽은 가리기가 막힌다**: `/Widths` 가 없는 표준 14 글꼴(예: pdf-lib 가 만든 Helvetica)은 4단계 읽기가 폭을 몰라 `bad` 로 내므로, 그런 글자가 하나라도 있는 쪽은
  모든 적용 영역이 `glyph-width` 로 막힌다(D6′ 대로 — 누출은 없고 사용성만 떨어진다). 흔한 문서에서 막힐 수 있다. **후속 후보: 표준 14 글꼴 폭 표**(pdf.js·pdf-lib 가 가진 AFM 폭)를
  읽기에 넣으면 풀린다. 같은 갈래로 세로 글꼴 글자·`FontBBox` 없는 Type 3 글꼴이 있는 쪽도 쪽 전체가 막힌다.
  이 막힘은 과제 11b 의 합성 문서(pdf-lib Helvetica)에서 관찰한 것이고, 코퍼스의 `glyph-width` 5건(`stage5b1.md` 3절)의 원인 글꼴은 확인하지 않았다.
- **막힘 비율이 높다**: 전체 코퍼스에서 고른 영역의 약 4분의 1이 막혔다(까닭은 `image-partial`·`glyph-in-form` 이 대부분 — `stage5b1.md` 3절). 이 둘은 B2 가 푸는 몫이다.
- **copy 미리보기 바이트에는 가린 옛 자료가 남는다(M9)**: copy 미리보기 길(원본 쪽·빈 쪽)에는 쓸기가 없어, 가린 옛 내용 스트림이 미리보기 바이트에 남는다(시험으로 확인).
  지운 그림 자료도 같은 이치로 남을 수 있다(추정 — 시험은 그림 이름이 빠진 것까지만 본다).
  미리보기 바이트는 화면 표시용이라 앱 밖으로 나가지 않는다(내려받는 파일은 쓸기가 없앤다). 시험 `src/engine/preview-redact.test.ts`
  「copy 길(원본 쪽): 글자 A·3단계 글상자가 영역에 걸치면 미리보기에서 빠지고 검은 상자」가 이 사실(`(XAB)` 가 남음)을 **고정 단언**으로 지킨다 — copy 길에 쓸기를 넣으면 그 단언을 뒤집는다.
  B 가 미리보기 바이트를 화면 밖(복사·공유)에 쓰기 시작하면 다시 볼 것.
- **위젯 하나만 가린 칸의 값(`/V`)은 남는다**: 칸의 위젯이 다른 자리에 남아 있으면 칸은 지우지 않으므로 그 칸의 `/V` 가 파일에 남는다. 지운 위젯의 값이 아니라 **남은 칸의 값**이라
  누출은 아니지만, 사용자는 "가린 칸"의 값이 남았다고 여길 수 있다. 엔진이 "위젯을 잃었지만 남은 칸" 수를 세지 않아 알림이 없다 — B3 의 양식 값 찾기(6.5)가 맡을 자리다.
- **가린 줄의 지문(`print`)은 남는다**: 줄 정보의 글은 비우지만 편집 열쇠인 `print`(글과 자리로 만든 16진 해시)는 그대로다. 화면에 보이지 않지만 짧은 글이면 이론상 추측 대조가 된다.
- **폼·Type 3 가 쪽 자원을 물려받는 쪽에서는 지운 그림의 자료가 남는다**: 그 쪽의 폼 묶음·Type 3 글자가 자기 `/Resources` 없이 쪽 자원을 쓰거나 읽지 못하면(`nestedDrawNames` null) 영역 밖 화소를
  지키려고 그림 이름을 빼지 않는다(`src/engine/redact-page.ts` `imageNames`). 그리기는 지워지지만 자료는 파일에 남고 "다른 곳에도 그려져 남는 그림" 셈이 는다(확인 창·요약에 보인다). B3 가 그 자리를 보일 몫이다.
- **[가리기 적용] 진행률이 굵다**: 계산 안의 문서 열기·쓸기 걸음에는 중간 신호가 없어, 큰 문서에서는 한 칸이 오래 머문다(쪽 n/N 은 실제 끝난 걸음으로만 오른다). 계산이 문서 전체 다시 쓰기라(D19′) 쪽 하나의 계산도 500ms 를 넘는 문서가 있다 — `verify:redact` 296건 가운데 4건(bccard-user_sound_1703 634·645ms, kostat-lib-000000011832 532·526ms — `stage5b1.md` 4절).
- **D17 개체 알림은 엔진 판정과 가장자리에서 다르다**: 화면의 "가린 영역 안이라 내려받은 파일에서는 지워집니다" 알림은 도형의 선 굵기를 넣지 않고 글상자는 틀 상자로 본다(엔진은 획 여유·글자
  판정 상자). 알림이 틀리는 것은 가장자리뿐이고 파일은 엔진이 정한다. 이미 영역 안에 있는 글상자의 크기가 바뀌면 알림이 다시 뜬다.
- **같은 원본 쪽을 복제한 쪽에는 적용되지 않는다(M16)**: 확인 창이 알린다. 복제 쪽의 대체 글도 그 쪽 몫으로만 다룬다.
- **약속 밖(스펙 6.4)**: 폰트 조각의 글자 모양·ToUnicode, 영역에 걸친 선·도형(남기고 셈), 같은 글·그림이 문서의 다른 곳에 있는 것(B3), 첨부·JavaScript.

### 고치지 않고 넘긴 작은 것(검토 Minor — 후속 후보)

| 출처 | 내용 |
|---|---|
| 과제 1 | `pendingCount` 가 깨진 목록에서 던짐, `-0` 키 시험 없음 |
| 과제 2 | `unknownForms` 를 반복마다 다시 셈(성능만) |
| 과제 7 | 계획 진행 묻기가 문서 요청 줄에 섬 |
| 과제 11b | D17 알림의 가장자리 차이·글상자 크기 바꿈 때 알림 반복(위) |
| 과제 13 | ⑧ 이 보는 범위가 좁음(모두 막힌 쪽은 `/Contents` 만, 일부 막힌 쪽은 글자 수만), 성능 기록이 첫 계획의 데우기를 섞음 |

처리된 것(원장): 나누기 요약의 남는 그림 수를 파일마다 더하던 것은 과제 9 수정(`7e13bc6`)이 "파일 k개에 다른 곳에도 그려져 남는 그림이 있습니다"로 바꿨다.
끼워 넣는 중(commitBlocked) [적용]이 무반응이던 것은 과제 12 가 단추를 까닭과 함께 막는 것으로 고쳤다.
최종 검토 고침: 이름 속성(`/Properties`)의 원래 사전이 그 쪽 자원에 남아 대체 글이 결과 파일에 남던 누출(C-1 — 이제 그 쪽 자원 사본의 원래 이름 항목도
대체 글을 뺀 복제로 바꾼다), `/ParentTree` 로만 닿는 구조 요소의 대체 글(I-1), 순환 구조 트리(I-2 — 통째로 뺀다), 과제 7·8·14 의 작은 것을 고쳤다.
C-1 고침 때문에 같은 쪽에서 같은 이름 속성을 쓰는 **손대지 않은** BDC 의 대체 글도 빠질 수 있다(더 지우는 쪽). 확인 창·요약의 "대체 글 N개" 셈은 그 몫을 세지 않는다(손댄 묶음만 센다).
바꿀 이름 속성을 같은 쪽의 `/OC` 묶음도 쓰면(최종 재검토 N-1 — 원래 이름 항목을 바꾸면 층이 등록된 OCG 를 잃는다) 그 영역을 `content-unreadable` 로 막는다(계획·내려받기가 같은 판정 `ocAltConflict`).
세 고침은 `verify:redact` 변이 R16~R18 이 지킨다. 결과 파일 전체(날바이트·풀린 스트림·객체 값)를 찾는 시험은 `src/engine/test-support/leak-search.ts`(`appearsAnywhere`).

### 사람 확인이 남은 것

`stage5b1.md` 6절(결과 칸 비어 있음): 다른 뷰어·다른 추출기에서 영역의 글·그림이 없는지, 확인 창 문구를 사람이 읽고 오해가 없는지, Type 3 글자를 뺀 자리가 뷰어마다 같은지,
키보드·VoiceOver 로 영역 그리기·적용, 10초 문구. 실제 개인정보 문서로 남은 곳 찾기는 B3 에서 한다. A·4단계의 사람 확인도 아직 비어 있다.

## 5단계 B2 를 마치며 — B3 에 넘길 것

5단계 B2(넓힌 가리기 — 영역이 일부만 걸친 그림은 풀어 다시 쓰거나 통째로 지우고, 폼 묶음 안 글자·그림은 그 그리기의 사본에서 지우고, 인라인 그림은 지우거나 다시 쓴다)를 마치며
B3(남은 곳 찾기)가 이어받을 자리를 적는다. 검증 수치와 사람 확인 절차는 `docs/verification/stage5b2.md`, 계획은 `docs/superpowers/plans/2026-12-28-stage5b2-wide-redaction.md`
(「계획이 정한 것」 D1~D39 와 「개정 1」), 스펙과 다르게 간 것은 스펙 11장 2026-12-28 묶음 B2 항목.

아래 표의 "남은 곳"은 B3 의 [남은 곳 찾기](스펙 6.5)가 사용자에게 보일 자리 — 가리기가 지우지 않고 남긴 원래 자료가 어디서 생기는지 — 를 뜻한다.

### 가리기 길의 자리 — B3 가 다시 쓸 것

| 무엇 | 자리 | B3 가 "남은 곳"으로 쓸 곳 |
|---|---|---|
| 그림 풀기·다시 쓰기 기억 | `src/engine/redact-image-store.ts`(`RedactImageStore` — 세션 `Held` 에 하나, 결과 기억·다시 쓴 결과 기억·풀개 불러오기 실패는 기억하지 않음), 풀기 `src/engine/image-decode.ts`(`decodeImage`·`REWRITE_SUPPORT`·`REWRITE_COMPS`), 사실 `image-facts.ts`·`image-prefilter.ts`·`image-codecs.ts`, 출처마다 풀기 `redact-image-decode.ts` | 통째로 지운 그림의 까닭(unsupported·too-large·decode-failed·copy-limit)과 "다른 곳에도 그려져 남는 그림"은 이 기억의 결과와 쓰기 셈에서 나온다. B3 가 같은 그림이 남은 쪽을 보일 때 다시 풀지 않고 기억을 쓴다 |
| 쪽 훑기(첫 걸음) | `src/engine/redact-survey.ts`(`surveyPage`·`redactNeeds` — 일부 걸친 원래 그림·폼 안 그림·인라인 목록, D3), 계획 `redact-image-plan.ts`(관계 `drawRelation`·칸) | 훑기가 낸 "일부 걸친 그림"과 폼 실행 목록이 곧 B3 가 영역의 같은 그림이 다른 곳에도 있는지 볼 입력이다 |
| 폼 안 글자 읽기 | `src/engine/redact-form-read.ts`(`readFormCalls` — 폼에 들어가는 상태를 잡아 따로 읽기, 맞춤 확인 `checkRunMatch`), 계획 `redact-form-plan.ts`(`planFormCalls`·상한 물러섬 `form-limit`), 판정 `redact-form-glyphs.ts`·`redact-page-forms.ts`, 닿는 폼 `redact-form-reach.ts` | 폼 안 글은 B3 의 글 찾기(줄·낱말)가 쪽 글과 같이 봐야 하는 출처다 — 같은 폼을 다른 쪽이 그리면 그 쪽의 글로 남는다 |
| 폼 사본 쓰기 | `src/engine/redact-form-write.ts`(`writeFormCopies` — 안쪽부터 사본, 자원 얕은 복제·이름 정리, 사본 실패는 그 쪽 전체 막음), 둘째 걸음 `redact-form-cleanup.ts`(`dropGoneForms`), 구조 `build-structure-swaps.ts`(MCR `/Stm`·OBJR `/Obj` 바꾸기, 사본 `/StructParents`) | 사본을 뜬 원래 폼이 남는 쪽이 B3 의 "같은 글이 다른 곳에" 자리다 |
| 남는 원래 폼 셈 | `formObjectsKept`(`src/core/redact-report.ts` 결과, 셈은 `src/engine/redact-write.ts`, 문구 `src/app/redact-text.ts` `formsKeptText`) — `imageObjectsKept` 와 같은 쓸기 닿음 셈 | B3 는 이 수가 0 이 아닐 때 그 폼을 그리는 쪽·그 폼을 가리키는 곳(공유 자원 사전·읽지 못한 내용)을 찾아 보인다. 지금은 수만 알린다 |
| 다른 곳에서 그리는지 | `src/engine/image-draw-uses.ts`(`drawnElsewhereSet` — 지운 그림 여럿을 한 번에 훑기, `drawnSetDetail` — 구조 정리용 "확실히 그려짐"), `image-edit-cleanup.ts`(`dropGoneImages`) | B3 가 "그 그림이 어느 쪽에 남는가"를 셀 때 같은 걸음을 쓴다 |
| 딸린 그림 | `src/engine/image-edit-masks.ts`(`dependentsOf`·`goneDependentNames`·`withDependents` — 가리기와 5A 가 함께 씀, 깊이 `DEPENDENT_DEPTH` 8) | 지운 그림의 마스크·대체 그림이 남는 자리도 B3 의 "남은 곳"이다 |
| 인라인 그림 | `src/engine/redact-inline.ts`(다 들면 지움, 일부면 AHx 로 다시 씀 — D11), 토크나이저의 끝 찾기(PDF.js 와 같게 — D32) | — |
| 칸·채움(core) | `src/core/redact-image-cells.ts`(영역 → 표본 칸, 닫힌 구간), `src/core/redact-image-fill.ts`(채움 값 — D5), 수치 한 곳 `src/core/redact-limits.ts` | B3 의 찾아서 가리기 영역이 그림을 걸치면 같은 칸 셈을 탄다 |
| 셈·까닭·문구 | `src/core/redact-report.ts`(`imagesPartial`·`imagesWhole`, 쪽 `rewrite`·`whole`·`loaderFailed`, 영역 `reasons` — 까닭 모두), 문구 `src/app/redact-text.ts`(셈 줄·쪽 사실 줄 `redactFactLines`·확인 창 머리 줄) | B3 확인 창도 같은 문구 함수를 쓴다 |

### 남은 위험(알고 둔 것)

- **다시 쓴 JPEG 은 뷰어마다 영역 밖이 미세하게 다를 수 있다**: 다시 쓴 DCT 그림은 PDF.js(`JpegImage`)가 푼 표본이라 node PDF.js 에서는 원래와 같지만, poppler 계열 뷰어에서는 색 경계의 화소 일부(코퍼스 최대 1.25%, 4성분 1.64%)가,
  Chrome 앱 미리보기(1·3성분 원본은 브라우저 JPEG 풀개로 그림)에서는 화소의 약 6~17% 가 성분 1 만큼 다르다(검증 기록 1.6·2.6·7절 — 큰 ICC RGB+SMask 그림은 Chrome 에서 0). 정책은 켠 채로 둔다(조정자 결정 — 쪽 바탕·표지 사진을 통째로 지우는 것보다 낫다).
  확인 창은 "손실 압축 그림 N개를 다시 써 영역 밖도 미세하게 달라질 수 있습니다"로 알린다. 후보: 엔진 워커에서 브라우저 `ImageDecoder` 로 풀어 Chrome 과 맞추기, 또는 앱의 `isImageDecoderSupported: false`(값 같음 ↔ 큰 JPEG 그리기 성능).
- **읽지 못한 내용이 원래 그림·폼을 그릴 수 있으면 원래 자료를 남긴다**(과제 8c P11): 그 쪽이나 다른 쪽에 읽지 못한 내용·폼이 있어 원래 그림·폼을 그리는지 알 수 없으면, 영역 밖 화소를 지키려고 원래 객체를 남긴다.
  파일에 남은 수는 "다른 곳에도 그려져 남는 그림"·"묶음 그림 N개는 … 원래 내용이 파일에 남습니다"로 알린다. B3 가 그 자리를 보일 몫이다.
- **구조 안전판이 태그를 통째로 뺄 수 있다**(과제 8c): 결과의 구조 트리에서 닿는 OBJR·MCR 이 지운 그림·사본을 뜬 원래 폼을 붙잡으면(쓸기가 그 객체를 없앨 수 없으면) 구조 트리 전체를 빼고
  "접근성 태그(문서 구조 정보)를 모두 뺐습니다"를 알린다. 과제 8c 검토의 코퍼스 탐침 10문서에서 0 — 드물지만 낭독기 사용자에게는 큰 손실이다.
- **대체 글을 넓게 뺀다**: 지우거나 다시 쓴 그림·폼 안에서 뺀 글자를 감싼 구조 경로(OBJR·MCR·`/ParentTree`)의 요소와 그 조상의 `/Alt`·`/ActualText`·`/E` 를 뺀다(글자·그림 표시만 — 칠하기만 고친 폼 호출은 손댄 것으로 보지 않는다, 과제 8a 고침 1). 지운 내용을 설명하는 글이 새지 않는 쪽으로 기울였고, 그만큼 조상의 접근성 글이 줄어든다.
- **폼 사본은 쪽 내용 전체만큼 크다**: 막힌 폼의 48/65 가 쪽 넓이 90% 이상이다. 원래 폼을 다른 쪽이 그리면 파일이 그만큼 커진다(`formObjectsKept` 가 알린다).
- **기울인 그림의 칸은 넓다**(D6): 영역보다 넓은 띠가 채워진다(다시 쓴 그림 상자 안이라 약속에 어긋나지 않지만 검은 상자 둘레에 어두운 띠로 보인다).
- **JBIG2·Indexed JPX 는 통째로 지운다**: 코퍼스에 없고 이 PC 에 부호기가 없어 다시 쓰기 길을 재지 못했다(D2). 스캔 문서에 흔한 형식이라, 픽스처를 얻으면 문턱을 다시 잰다.
- **딸린 그림(마스크·대체 그림)의 규칙이 5A 길도 바꿨다**(과제 12 앞 고침): B1 부터 있던 틈 — 지운 그림의 `/SMask`·`/Mask` 스트림이 자기 이름으로 쪽 `/XObject` 에 올라 있으면 결과에 남음 — 을
  가리기와 5A 그림 지우기·갈기가 함께 쓰는 `src/engine/image-edit-masks.ts` 로 닫았다. 그래서 5A 에서도 지운 그림의 마스크·대체 그림이 이제 지워지고, 남은 그림과 나눠 쓰는 마스크는 남은 수 1 로 센다.
  깊이 8 을 넘는 사슬은 상한 다음 한 층만 남은 수에 넣으므로 셈이 하한이다(알림은 간다). B3 가 "남은 곳"을 보일 때 딸린 그림도 그림과 같은 자리로 다뤄야 한다.
- **copy 미리보기 바이트에 원래 그림·폼 스트림이 남는다**(D26 — B1 M9 와 같은 갈래, 화면 표시용).
- **무늬·Type 3 글자 절차·주석 모양 안의 그림·폼은 여전히 판정하지 않는다**(B1 그대로 — 무늬는 막고 주석은 통째로 뺀다). 그 안의 그리기는 "다른 그리기"로 원래 그림을 붙잡을 수 있다(`isDrawnElsewhere` 가 무늬 참조를 세지 않는다 — 셈이 늘 뿐 누출 쪽이 아니다).
- **풀개 불러오기 실패는 기억하지 않는다**(D4 — 개정 1 M8): 확인 창과 내려받기 사이에 결과가 달라질 수 있고, 그때 내려받기가 "그림을 여는 기능을 불러오는 결과가 달라져 지운 것이 달라졌을 수 있습니다"를 알린다. 어느 쪽에서도 원래 자료는 남지 않는다.
- **진행률의 큰 칸**: 큰 JPX 하나(코퍼스 최대 node 1.5초)나 큰 그림의 Flate 쓰기(동기)는 한 칸 안에서 끊기지 않는다 — [취소]는 그 칸이 끝난 뒤에 듣는다.
- **성능 목표를 넘는 쪽이 있다**: 그림을 다시 쓰지 않는 쪽의 계산 500ms 를 넘는 쪽이 코퍼스에 있다(검증 기록 6절 — 257쪽 가운데 11 — 까닭은 문서 전체 걷기·폼 읽기 두 번 등, 아래 표). 계산은 [가리기 적용] 한 번에 문서 전체로 돌고 진행률·[취소]가 있다.

### 고치지 않고 넘긴 작은 것(검토 Minor — 후속 후보)

"최종 고침 단계에서 다룰 수 있음"은 B2 의 마지막 검토 고침에서 고칠 수도 있는 것이다(고치면 그 고침의 기록이 이 표를 앞선다).

| 출처(원장) | 내용 | 비고 |
|---|---|---|
| 과제 1b N2 | I2 시험의 기록 길 확인(`Indexed` 까닭으로 막히지 않음만 봄)이 약하다 — 앱 길의 unsupported·호출 0 확인이 핵심이라 문제는 없다 | 최종 고침 단계에서 다룰 수 있음 |
| 과제 3 N1 | 토크나이저 시간 시험의 500ms 단언이 느린 기계·부하에서 흔들릴 수 있다(과제 6b 때 한 번 흔들림, 실측 50~136ms) — 흔들리면 "던진다 + 걸음 수"로 | 최종 고침 단계에서 다룰 수 있음 |
| 과제 4 M4 | 일반 부품 `image-decode.ts` 가 `core/redact-image-fill.ts`(16→8 `to8bit`)를 import 한다 — 가리기 모듈을 거꾸로 가져오는 방향(전역 제약 11). `to8bit` 를 중립 core 파일로 옮길 정리 | 최종 고침 단계에서 다룰 수 있음 |
| 과제 4 Minor 1~3 | 칸 "겹치지 않음" 판정에 ε 가 없음(닿기만 한 넓이 0 경우 — 누출 아님), 한 축만 끝없는 영역도 그림 전체(지금은 생기지 않음), `fillCells` 가 짧은 표본을 조용히 넘김(정상 길로는 오지 않음) | 최종 고침 단계에서 다룰 수 있음 |
| 과제 6b M3 | 돌린 그림의 축 정렬 상자 모서리에만 걸친 영역을 "일부 지움"으로 세고 같은 표본의 사본을 만들었다 | **고침**(과제 12 앞 고침 — 평행사변형과 만나지 않으면 관계 없음, 칸 표본이 이미 채움 값이면 다시 쓰지 않음. 스펙 11장 B2 항목) |
| 과제 12 앞 고침 재검토 2 N7 | 다시 쓰기를 건너뛴(바뀌는 표본 없음) 그리기의 마스크가 자기 `/SMask`·`/Mask` 를 가지면 그 마스크의 마스크가 남고 남은 수 0 으로 센다(건너뛸 때만 생김 — 고칠 길: 마스크 부분 사전에 `/SMask`·`/Mask` 스트림이 있으면 `probeable` 을 거짓으로) | **고침**(최종 고침 — 그런 마스크가 있으면 건너뛰지 않고 다시 쓰기·통째로 지움, 변이 R56) |
| 과제 12 앞 고침 재검토 N2(고침 2) | `/Name`(PDF 1.0 의 이름 문자열) 같은 무해한 열쇠도 건너뛰기를 막는다 — 원래와 같은 바이트의 사본이 생기고 셈이 하나 는다(누출 아님, `clik-nia-gdx-2024` 3쪽 스텐실) | 받아들임(조정자 결정 — 엄격하게 둠) |
| 과제 12 앞 고침 1 M4 | 검증기 ③ 은 칸 안이 "한 값"인지만 보고 채움 값과 견주지 않는다(갈래마다 `/Decode`·색 변환을 다시 구현해야 해 엔진 D5 를 옮겨 적게 됨). 바뀌는 표본이 없으면 그대로 두는 규칙이 생겨, 엔진이 채움 값이 아닌 한 색 칸을 잘못 그대로 두어도 ③ 이 PASS 하는 사각이 넓어졌다 | 받아들임(그런 칸은 정보가 없어 누출이 아님) |
| 과제 6b M4 · 과제 8a M4 | 훑기를 두 번 한다 — `writeRedactions` 의 훑기와 쪽 쓰기가 대상 쪽마다 `pageInput`·`surveyPage` 를, copy 모드는 `redactNeeds` 와 `planPageRedaction` 이 `readFormCalls` 를 쪽마다 두 번 한다. 사본 상한으로 물러선 폼의 그림도 풀 목록에 내 풀고 버린다(진행률 단위가 실제보다 큼). 결정적이라 셈은 같다 | 성능(검증 기록 6절), 최종 고침 단계에서 다룰 수 있음 |
| 과제 6b M7 | `store.decode` 의 부분 열쇠 기억과 결과 열쇠 기억이 출처 하나에 기억 칸을 2~3개 쓴다(결과에는 영향 없음) | — |
| 과제 6c N1 · 과제 8c N1 | `drawnSetDetail` 이 첫 읽지 못한 쪽에서 멈춰, 그 뒤 쪽에서 확실히 그려지는 그림·폼의 OBJR·대체 글까지 뺀다(누출 아님 — 태그 손실, 쪽 차례에 따라 갈림) | **고침**(최종 고침 — 쪽마다 따로 잡아 읽지 못한 쪽은 모름으로 두고 뒤 쪽을 계속 걷는다, 변이 R57) |
| 과제 8c N2 | 같은 쪽에서 원래 이름의 그리기가 남아도(같은 그림을 두 번 그리고 하나만 지움) 그 쪽 OBJR·MCR 을 뺀다(B1 동작 그대로 — 누출 아님) | 받아들임 |
| 과제 7 M6 | `samsungsdi-sr-2025-kr` 7쪽 `readFormCalls` 482ms(풀린 폼 8.8MB 를 글자·훑기로 두 번 더 토큰화, `runGlyphs` 거르기가 호출마다 부모 글자 전체를 돎) — `formRun` 으로 한 번 묶으면 거르기 몫이 없어진다 | 성능, 최종 고침 단계에서 다룰 수 있음 |
| 성능 넘는 쪽 | `samsungsdi-sr-2025-kr` 4쪽(다시 쓰기 없음) 약 1.8초, `inha-2013-07` 1쪽(다시 쓰기) 약 3.6초(그 가운데 `ResourceWalk` 약 2.6초 — 묶기 뒤 남은 몫, 원장 정책·성능 항목), 그 밖은 검증 기록 6절(500ms 넘는 다시 쓰기 없는 쪽 11, 다시 쓰는 쪽 3초 넘음 1) | 최종 고침 단계에서 다룰 수 있음 |
| 과제 10 M7 | [가리기 적용] 진행률이 100% 에 닿은 뒤 마무리 걸음(이름 정리·닿음 쓸기)이 돌아 결과까지 약 125ms 머문다 — 총량에 마지막 걸음을 더해 100% 가 곧 끝이게 할 것(진행률 규칙 「100% 에서 바로 완료」) | **고침**(최종 고침 — 총량 = 1 + 쪽 수 + 풀 그림 수 + 마무리 1, 엔진은 마무리를 세지 않고 결과가 나올 때 클라이언트가 채운다, 변이 R58) |
| 과제 10 | 시험 고리 `failFormCopyForTest` 가 제품 모듈에 남아 있다(주입으로 바꾸면 시험 인자가 제품 길을 지나야 해 남김) | — |
| 과제 6c(결정 3) | 인라인 그림의 `bytesBefore`/`bytesAfter` 는 서로 다른 범위(원래 `BI`~`EI` 전체 대 새 데이터)를 센다 — 확인 창 문구는 "그림 데이터"로 단위를 밝힌다 | — |
| 과제 11 | 검증기의 독립 틈(다 듦·걸침 ε·자원 상속·칸 역행렬은 엔진·core 코드를 씀 — 검토 M2 받아들임), `boxDiffStats` 는 고침 1 에서 시험을 더함 | — |
| 최종 검토 I1 | 날바이트·요약이 같은 **서로 다른** 그림 객체가 다시 쓴 사본 하나(첫 객체의 사전)를 나눠 써, 둘째 원본의 팔레트·`/OC`·`/StructParent` 가 첫째 것으로 바뀌었다(문서 손상 — 누출 아님) | **고침**(최종 고침 — 사본을 나눠 쓰는 열쇠에 원래 객체를 넣음, 같은 객체·같은 칸만 나눠 씀. 변이 R53) |
| 최종 검토 I2 | 폼 사본이 빼는 목록을 써서 원래 폼의 `/AF`(연관 파일)가 사본에 남아, 가린 폼의 원래 데이터가 셈·알림 없이 결과에 남았다(B2 가 새로 연 길) | **고침**(최종 고침 — 폼 사본 사전을 허용 목록으로: Type·Subtype·FormType·BBox·Matrix·Resources·Group·OC·StructParents, 부호화 열쇠는 새로 적음. 변이 R54·R55) |
| 최종 고침 재검토 N1 | OBJR 이 사본을 뜬 원래 폼을 가리키면 처리하지 않아(그림만 봄) 원래 폼이 남고 Figure `/Alt` 가 알림 없이 남았다, 안전판도 타지 않았다 | **고침**(최종 고침 2 — MCR 과 같은 규칙: 그 쪽 OBJR·대체 글을 빼고, 붙잡으면 안전판. 변이 R59) |
| 최종 고침 재검토 M-a | 같은 영역을 다시 계산하면 진행이 「가리기 준비 중 0%」에 1.5~5초 머문 채 결과로 넘어간다 — 세션 기억으로 풀기·쪽 걸음이 폴링 사이에 끝나고, 이어지는 마무리(쓸기·`ResourceWalk`)가 양보 없이 돌아 진행 묻기에 답하지 못하는 것으로 보인다(원인은 추정). 값이 줄거나 100% 에 먼저 닿지는 않는다 | B3 성능 항목(`inha-2013-07` 1쪽 `ResourceWalk`)과 같은 뿌리 — 마무리 앞 양보 한 번 또는 work 진입 직후 진행 밀기 |
| 최종 검토 M2 | 가리기를 적용한 쪽 잎의 `/AF`, 그림 사본 밖 길의 `/AF` 는 B1 부터 그대로 둔다(스펙 12항 "첨부 파일은 약속 밖") | **B3 에서 일부 닫음**: [첨부 파일 모두 빼기]를 켜면 닿는 모든 사전의 `/AF` 와 `/EF`·`/RF` 를 가진 모든 파일 명세가 빠진다(B3 D20·과제 13). 끄면 B1 부터의 동작 그대로다 — 확인 창 「남을 곳」 절이 첨부 수를 보인다 |
| 최종 검토 M3 | `stripImageExtras` 가 다른 쪽에서 그대로 그려지는 원본(일부만 다시 쓴 그림·남은 그림과 나눠 쓰는 마스크)의 `/Alternates`·`/Metadata` 도 지운다 — 가리지 않은 쪽의 그 그림도 인쇄용 대체 판을 잃는다(그리기 결과는 같다) | 받아들임(M8·N6 방침) |
| 과제 12 앞 고침 2(`0bdfdbb`) | 검증기 ④ 의 사본 줄에 "바뀐 것 없음" 자리도 넣어, 바이트가 같은 **서로 다른 그림 객체 둘**이 있으면 남은 원래 객체를 그 해시 줄에서 가릴 수 있다(드문 꼴 — 사람 확인) | 받아들임 |

### 사람 확인이 남은 것

`stage5b2.md` 8절(결과 칸 비어 있음): poppler 계열 뷰어·Acrobat·macOS 미리보기·Chrome 앱 미리보기에서 다시 쓴 그림과 그 둘레, 다른 추출기에서 폼 안 글이 없는지,
확인 창의 "일부 지움·통째로 지움"·머리 줄·풀개 불러오기 실패 문구, 합성 문서로만 덮은 길(CCITT·1비트·JBIG2·too-large·decode-failed)과 덮지 못한 길(copy-limit), 줄여 푼 JPX, YCCK,
남긴 원래 자료(P11), 안전판이 뺀 태그, 손실 원본이 뽑기 상한을 넘은 쪽(`clik-nia-gdx-2024` 3쪽 DCT 1787×2527), 검증기의 사각(바이트가 같은 서로 다른 그림 둘),
깊이 8 을 넘는 딸린 그림 사슬(셈이 하한). B1·A·4단계의 사람 확인도 아직 비어 있다.

## 5단계 B3 를 마치며 — C 에 넘길 것

5단계 B3(남은 곳 찾기 — 가리기 계산 안에서 가린 글이 문서의 다른 곳에 남는지 찾아 셈·쪽으로 보이고, 지우기 단추 넷과 [그곳도 가리기 표시]·찾기 창 [찾은 곳 가리기 표시]를 더함)를 마치며
C(양식 채우기)가 이어받을 자리를 적는다. 검증 수치와 사람 확인 절차는 `docs/verification/stage5b3.md`, 계획은 `docs/superpowers/plans/2026-12-29-stage5b3-remaining-search.md`
(「계획이 정한 것」 D1~D29 와 개정 1~3), 스펙과 다르게 간 것은 스펙 11장 2026-12-29 묶음 B3 항목.

### 남은 곳 찾기의 자리 — C 가 다시 쓸 것

| 무엇 | 자리 | C 가 쓸 곳 |
|---|---|---|
| **양식 값 출처** | `src/engine/remnant-annots.ts`(주석·양식 출처의 훑기 — 필드 나무의 `/V`·`/DV`·`/RV`·`/Opt`·`/TU`, 위젯 `/Contents`, 위젯 사슬로만 닿는 칸 포함), 지우기 `src/engine/scrub-fields.ts` 계열(값·위젯 `/AP`·XFA) | **C 가 칸에 채운 값을 이 출처에 더하는 자리다**(스펙 2.3 "C 가 field 에 채운 값을 더한다"). C 의 채운 값은 저장 때 `/V`·`/AP` 로 쓰이므로, C 가 값을 쓰는 걸음이 쓸기(`discardRemoved`) **앞**이면 지금 훑기가 그대로 찾는다. 뒤라면 이 파일의 훑기를 그 뒤에서 다시 부르게 고친다. 값을 지운 칸의 위젯 `/AP` 를 빼는 지금 규칙은 C 의 `NeedAppearances`·칸 모양 정책(7.4)과 맞춰 다시 볼 것 |
| 말·정규화·일치(core) | `src/core/remnant-text.ts`(`foldRemnant`·말 만들기)·`remnant-match.ts`(두 글자 색인)·`remnant-report.ts`(보고 꼴·`ScrubCounts`)·수치 `src/core/redact-limits.ts` | 칸 값의 정규화도 같은 함수 |
| 출처 걸음 | `src/engine/remnant-search.ts`(쪽 걸음 + 출처 걸음 4), `remnant-plan.ts`(계획 요청 안의 한 번 훑기), 쪽 글 `remnant-page-glyphs.ts` | — |
| 지우기 | `src/engine/build-scrub-hook.ts`(쓸기 뒤 걸이 — `scrubsInEffect` 가 거짓이면 아무것도 하지 않음), `scrub-targets.ts`(`collectTargets` — 셈과 지우기가 같은 모은 대상), `scrub-apply.ts`, 정리 사슬은 B1 의 `settleRedacted` | C 가 칸 값을 쓰는 길과 같은 저장 안에서 돈다 — 차례(`build.ts`)를 바꾸면 확인 창 셈 = 저장 셈(D15) 시험이 잡는다 |
| 상태 | `DocState.scrubs`(`src/core/scrubs.ts` — 토글 넷·말·쪽·`known`·`scope`. 효력은 `scrubsInEffect = anyScrub(scrubs)` 하나 — 최종 고침 판정 1. 마지막 적용 영역을 지우면 같은 이력 칸에서 `NO_SCRUBS` — 적용 뒤 쪽 삭제가 없었을 때만), `Redaction.origin` 셋 | C 가 `DocState` 에 필드를 더할 때 「편집 값에 필드를 더할 때 고칠 곳」(A 절) 목록 그대로 |
| 화면 | 확인 창 「남을 곳」 절 `src/ui/RedactRemnants.tsx`(보기 `redact-remnants-view.ts`, 문구 `src/app/redact-remnant-text.ts`·`redact-remnant-if-text.ts`), 찾기 창 `src/ui/FindMarkButton.tsx`(흐름 `src/app/redact-find-flow.ts`) | — |

### 남은 위험(알고 둔 것)

- **흔한 말이 많이 걸릴 수 있다**: 낱말 단위(두 글자 이상)라 "주소"·"성명" 같은 말이 문서 전체에서 걸린다. 결과는 보고이고 영역은 사용자가 누를 때만 더한다. [찾은 것 지우기]는 걸린 값·열쇠만 지우지만 `/Contents` 가 걸린 주석은 통째로 빠진다(사람 확인 ①).
- **9.2 의 10초**: 코퍼스 남은 곳 구간 최대 8.5초(`samsungsdi-sr-2025-kr`, 부하 평균 약 25), 10초 넘음 0. 쪽 하나의 걸음이 양보 없이 2.5초까지 걸린 쪽이 있다(같은 문서). 계획 요청 전체는 B2 보다 길어졌다(쪽 하나 계산도 문서 전체를 찾음 — 검증 기록 3.2).
- **[취소]가 늦게 들리는 자리**: 영역 없는 찾기 창 요청은 결과 문서를 만드는 동안 양보하지 않는다(과제 14 M3 — 표본에서 늦음 최대 약 0.8초). 계획 요청의 마무리(쓸기·`ResourceWalk`)도 양보 없이 돈다(B2 M-a — `inha-2013-07` 에서 취소가 약 7.8초 늦게 들림, 부하 약 18).
- **판정 상자 합집합이 이웃 글자를 뺀다**(D7·D21): 사람 확인 ⑤.
- **일부 적용 영역만 지우면 앞 말이 남는다**(최종 고침 판정 3): 지우기(`redact-remove`)로 **마지막** 적용 영역이 사라질 때만 `scrubs` 를 `NO_SCRUBS` 로 돌린다(그것도 [적용] 때의 쪽이 모두 남아 있을 때만 — 적용 뒤 쪽 삭제가 있었으면 내리지 않는다, 재검토 N-I2). 일부만 지우면 `scrubs.terms` 에 지운 영역의 말이 남아 저장 때 그 말로도 지운다 — 더 지우는 쪽이라 받아들였다. 적용 영역이 있던 **쪽을 지운** 경우도 효력은 이어진다(가린 글이 다른 곳에 남지 않게).
- **요청당 일 예산**(최종 고침 I2): 남은 곳 일치는 요청마다 `REMNANT_MATCH_WORK_MAX` 단위까지만 센다. 넘으면 그 뒤 쪽은 `unreadPages`, 출처는 `limited` 로 보인다(숨기지 않음). 적대적 입력(`aa aaa …` × `a` 4만 자)에서 객체 15,880,200 → 39,999, 7.9초 → 36ms(검증 기록).
- **`/OCProperties /OCGs`·`/Order` 밖의 OCG 이름은 찾지 않는다**(과제 7 M7): 쪽 `/Properties` 나 OCMD `/OCGs` 로만 닿는 OCG 의 `/Name` 은 세지 않는다(`src/engine/remnant-layers.ts`). D10 의 "OCG `/Name`" 범위 해석.
- **벗기지 못하는 PDF/A 꼴은 편집 저장에서 그대로 넘어간다**(과제 15 N4): `build-pdfa.ts` `stripPdfaIdentification(pdf, false)` 는 식별을 빼고도 pdf-lib 판정이 여전히 PDF/A 이거나 `pdfaid:part` 가 남으면 아무것도 바꾸지 않고 거짓을 낸다(암호를 걸 때만 오류). [문서 정보 지우기]는 카탈로그 `/Metadata` 를 통째로 떼므로 이 꼴도 표지가 남지 않고, 알림은 `catalogClaimsPdfa` 로 따로 낸다(`scrub-meta.ts` — 과제 10 N6).
- **위젯·주석 모양 스트림 안의 글은 찾지 않는다**: FreeText `/AP` 등(코퍼스 0). 값을 지운 칸은 위젯 `/AP` 가 빠져 뷰어마다 다르게 보일 수 있다(사람 확인 ⑥).
- **XFA 스크립트는 D20(문서 JavaScript "있음" 셈) 밖이다**: XFA 안의 스크립트는 세지 않는다. 칸 곳을 지우면 XFA 자체는 빠진다.
- **직접 쓴 메모는 지우지 않는다**: 적용 뒤 쓴 메모는 다음 계획에서야 보인다(사람 확인 ⑦, 위험 16).
- **목적지 이름 바꾸기는 파일 밖 참조를 깬다**(D19): 확인 창이 알린다. 사람 확인 ③.
- **말이 상태에 든다**: `scrubs.terms` 는 가린 글을 접은 말이고 이력·워커 요청에 들며, 미리보기 열쇠에는 동기 FNV-1a 해시만 든다(짧은 말은 대어 보면 되짚을 수 있다 — 세션 메모리 안에서만 쓴다). 상태를 통째로 찍는 디버그 출력을 더하면 샌다.
- **엔진 `catch`**: `src/engine/remnant-page-glyphs.ts` `readPageGlyphs` 의 잡기는 버그도 "읽지 못한 쪽"(`unreadPages` 셈)으로 바꾼다. 최종 고침에서 두기로 했다(근거 넷을 주석에 — 코퍼스 0회, 셈으로 드러남, 계획 전체를 깨지 않음, 쪽 글 읽기만 감쌈). 코퍼스 전체 실행에서 잡은 쪽 0.
- **검증기 XMP**: 쪽·그림·폼 `/Metadata` XMP 는 값이 아니라 **스트림 해시**로 본다(최종 고침 — `scripts/verify/redact-b3-xmp-hash.mjs`: 꼬리표를 거칠게 걷은 글에 말이 걸린 스트림의 푼 바이트가 지운 저장에 남으면 남음). 엔티티로 쓴 글·직접 사전에 달린 `/Metadata` 는 놓칠 수 있다(느슨한 쪽).
- **찾기 창 길의 첫 화면 바이트**: `redact-find-text.ts` 가 `redact-remnant-text.ts` 를 가져와 첫 화면 JS 에 든다(과제 16 M2 받아들임).

### 고치지 않고 넘긴 작은 것(원장의 「최종 단계로」 — 후속 후보)

| 출처 | 내용 | 최종 고침 |
|---|---|---|
| 과제 1 | `remnant-text.ts` 119줄 — 다시 손대면 `capTerms` 를 나눔 | 나눔(`remnant-term-cap.ts`) |
| 과제 2 M1~M3 | `isRemnantReport` 의 남는 열쇠, `termList` 글 길이 상한, `pageHitsOk` 의 rects·hits 일관 | 고침 |
| 과제 4 M4 | 회전·폼·중첩·Type3·여러 영역에서 "뺀 글자 = removedLines" 탐침 | 시험 더함(`redact-removed-count.test.ts`) |
| 과제 6 m1~m3 | 위젯 `/AP` 이름이 AcroForm `/DR` 에만 있을 때 +1(보수), 공유 모양 스트림 하한, 시험 파일 121줄 | m1 고침, m2 주석으로 하한임을 적음, m3 나눔 |
| 과제 7 m11 | 주석이 엔티티 일부를 이어 붙여 하나 더 걸림(셈만 늚) | 그대로(과대 셈만 — 놓치지 않음) |
| 과제 9 | `planTermList` 이중 셈(셈만 늚) | 고침 |
| 과제 10 M6·M7 | 렉서가 읽지 못한 사전을 걸림 없이도 셈(과대 보고), 이름 속성 사전 셈이 문자열 상한을 지나감(성능) | 고침 |
| 과제 12 m8·m9 | `limited` 갈래 끝까지 시험, NUL 열쇠 꼴 바뀜 | 시험 더함(`scrub-dest-limited.test.ts`) |
| 과제 13 R-1·R-2 | 첨부를 켜면 트리 조건 없이 `/Collection` 빼기, `/EF` 만 가진 명세가 빈 `/Filespec` 로 남음 | 고침 |
| 과제 15 N1~N4 | 오류 → 다시 시도 때 선택 유지, 'full' 상한 줄에 쪽 번호, 새 시작은 planning·review 에서만 선택 받음, PDF/A 벗기기가 이미 맞는 꼴이면 건너뜀(build-pdfa.ts) | N1~N3 고침, N4 위험 절에 적음 |
| 과제 16 R-M1 | "이미 있던 같은 영역 0개" 꼬리를 0 일 때 뺌, 쪽당 자리 셈의 같은 사각형 | 고침(`redact-fresh-rects.ts`) |
| 과제 17 m1~m5 | 두 글자 말의 검증 감시, 열거 열쇠별 허용 값, 변이마다 기대 실패 기준 고정, 어긋남 분류, 공유 간접 배열·사전 안의 직접 글 | 고침 |
| 성능(과제 9·12) | 폼 없는 쪽에서도 도는 `scanPage`+`readFormCalls`(쪽 걸음의 약 18%), 트레일러 걷기 두 번(계획·저장), 목적지가 걸린 문서의 모든 객체 걷기(계획·저장 각 한 번) — 검증 기록 3.6 의 수치 | 그대로(후속 후보). 제곱 길 여섯 곳은 고침(I3) |

### 사람 확인이 남은 것

`stage5b3.md` 7절(결과 칸 비어 있음): 실제 개인정보 문서로 남은 곳 찾기, 확인 창 남을 곳 문구와 과제 15·16 의 새 문구, PDF/UA 문구, 다른 뷰어에서 바꾼 목적지 이름의 링크,
[문서 정보 지우기] 뒤 문서 속성, 찾기 창 영역의 이웃 글자, 값을 지운 칸의 모양, 직접 쓴 메모 줄, 쪽당 상한 셈, 최종 고침의 새 문구, 적용 영역을 지운 뒤 토글이 풀리는지, 쪽 삭제 뒤에도 지우기가 저장에 반영되는지. B2·B1·A·4단계의 사람 확인도 아직 비어 있다.

## 5단계 C 를 마치며 — D 에 넘길 것

5단계 C(양식 채우기·굳히기 — 열 때 칸을 읽어 알림 줄을 보이고, [양식 채우기]로 켠 양식 층에서 글·체크·라디오·고르기 칸을 채우며, 내려받을 때 굳히기를 고름)를 마치며
D(문단 편집)가 이어받을 자리를 적는다. 검증 수치와 사람 확인 절차는 `docs/verification/stage5c.md`, 계획은 `docs/superpowers/plans/2026-12-29-stage5c-form-fill.md`
(「계획이 정한 것」 D1~D32 와 개정 1·2), 스펙과 다르게 간 것은 스펙 11장 2026-12-30 묶음 C 항목.

### 양식 길의 자리 — D 가 다시 쓸 것

| 무엇 | 자리 | D 가 볼 것 |
|---|---|---|
| **파이프라인 차례** | `src/engine/build.ts` `rewritePipeline`: 줄·그림 편집 쓰기 → 쪽 다시 짜기(`rebuildPages`) → **채우기**(`fillForms` — `src/engine/form-fill.ts`, D8) → 가리기(`objectsThenRedact`, 적용 영역이 있을 때) → 정리·쓸기(`discardRemoved`) → B3 지우기(`scrubAfterSweep`) → 새 개체(`writeObjects`, 가리기 갈래는 이미 씀) → **`finishForms`**(`src/engine/form-finish.ts` — 지우기 뒤 셈 `judgeFilled`(D31) → 이 저장이 넣은 글꼴이 있거나 굳히기면 `pdf.flush()` → **굳히기** `flattenBaseForms`(D15) → **남는 채우기 글꼴 빼기** `pruneFillFonts`(D29) → 뺀 것이 있으면 `sweepWithReach`) → `touchModDate` → 마지막 쓸기·저장 | 문단 다시 흘리기는 줄 편집 자리(채우기 앞)에서 돈다. 채우기는 쪽 다시 짜기 **뒤**·가리기 **앞**이라 가리기·남은 곳 찾기·저장·미리보기가 모두 채운 뒤의 같은 문서를 본다. 차례를 바꾸면 아래 「깨지기 쉬운 시험」이 잡는다. report 모드(가리기 계획 요청)에서는 채우기는 돌고 `finishForms` 는 돌지 않는다(D15 셈 같음) |
| 열 때 칸 읽기 | `src/engine/form-read.ts` `readForms`(걸음 `form-walk.ts` — 방문 집합·`FORM_MAX_DEPTH`·`FORM_MAX_NODES`, 칸 하나 `form-read-field.ts`·값 `form-value-read.ts`, DA `form-da.ts`). `OpenResult.forms`(바탕 문서만 — D6). 수치는 `src/core/form-limits.ts` 한 곳(`FORM_READ_TIME_LIMIT_MS` 1000·`FORM_TEXT_MAX`·`FORM_DA_MAX`·`FORM_OPT_MAX`·`FORM_VALUE_BYTES_MAX`) | 끼워 넣은 문서의 칸은 채우지 않고 지금처럼 굳혀 들어온다 |
| 칸 채우기 | `src/engine/form-fill-one.ts`(칸마다 다시 읽어 검사 → `skipped`), 글·고르기 모양 `form-fill-text.ts`(pdf-lib 기본 공급자를 정한 글꼴로 직접 부름 — D9), 체크·라디오 `form-fill-buttons.ts`(D12), 쓰기 `form-fill-write.ts`, 글꼴 `form-fonts.ts`·`form-dr.ts`(D10·D29) | — |
| 굳히기 | `src/engine/form-flatten.ts`(바탕 문서), 그리기 부품 `build-flatten-draw.ts`(끼워 넣은 문서의 `build-flatten.ts` 와 나눔) | — |
| 알림·요약 | `src/engine/form-notices.ts` → 내려받기 요약 `src/app/form-download-text.ts`(D22) | — |
| 화면 | 첫 화면: 알림 줄 `src/ui/FormBar.tsx`(셈 `src/app/form-bar-count.ts`), 창고 `src/app/form-store.ts`·`form-reduce.ts`, 덩어리 불러오기 `src/ui/form-chunk.ts`, 글꼴 기다리기 `src/ui/form-font-gate.ts`. 늦게 불러오는 덩어리 `src/ui/form-ui.ts`(양식 층 `FormLayer.tsx`·입력 `FormTextInput.tsx`·`FormToggle.tsx`·`FormChoice.tsx`) | 양식 모드는 도구(`ToolId`)가 아니라 창고의 켬·끔이다(D17). 문단 편집 도구가 켜질 때 양식 층과 누름을 다투지 않는지 볼 것 |

### 편집 값에 필드를 더할 때 — C 가 고친 곳

`DocState.fieldValues`(칸 전체 이름 → `{ value, pages, sans }` — `src/core/form-values.ts`)를 A 절 「편집 값에 필드를 더할 때 고칠 곳」 목록에 더했다(상태는 세션 메모리에만 있어 마이그레이션 없음 — B1 절 끝 단락에 과제 3 이 고친 곳).
그 뒤 과제들이 더 닿은 곳: 글꼴 짐 `src/core/asset-usage.ts`(`fontsOf`·`pageFonts` — `sans` 항목이 남은 쪽에 위젯이 있으면 `sans-400`, D24, 규칙은 `src/core/form-assets.ts` `needsSansFont`),
엔진 채우기 `src/engine/form-fill.ts`(상태에서 값을 읽음), 앱 리듀서 `src/app/form-reduce.ts`(`form-set` — 지금 문서의 `sourceId` 가 아니면 버림, 최종 A1), 화면 `src/ui/Form*.tsx`·`form-nav.ts`. **`fieldValues` 는 `deletePages`·`subsetState`(`src/core/page-ops.ts`)가 거르지 않는다** — 지운 쪽에만 위젯이 있는 칸의 항목은
상태에 남고, 엔진이 결과 쪽에 위젯이 없는 칸을 세지 않고 지나간다(D25). D 가 상태에 문단 필드를 더하면 이 목록과 함께 `fieldValues` 의 자리(내용 판 여섯째 꼴 아래)를 본다.

### 내용 판 여섯째 꼴

`src/core/content-key.ts` 의 쪽 미리보기 열쇠는 `<objs>_<edits>_i<images>_r<redacted>_<scrub>_f<해시16>` 이 되었다(D5 — `src/core/form-key.ts` `formKeyOn`). `_f…` 는 그 쪽에 위젯이 있는 채운 칸이 있을 때만 붙고,
해시는 `fnv1aHex16(JSON.stringify([[이름, 값], …]))`(이름 차례 — 값이 아니라 해시만, GC21). 채움이 없는 쪽은 B3 의 다섯 꼴 그대로다(GC16 ①). `redactPartOf`(`src/core/redact-part.ts`)는 `_f…` 를 떼고 앞 꼴 규칙을 따른다 —
채움만 있는 쪽은 가린 쪽이 아니다. D 가 문단 꼴을 더하면 **일곱째 구간을 `_f` 뒤에 두거나**, 앞에 두면 `redactPartOf`·`withoutFormPart` 를 함께 고친다.

### `getForm` 금지와 `preserveXFA`

엔진은 `PDFDocument.getForm()` 을 부르지 않는다(D1 — getForm 은 AcroForm 을 만들고, `preserveXFA` 가 아니면 XFA 를 지우며, 저장 때 모든 칸을 다시 그리는 길을 연다). `setText`·`select` 같은 pdf-lib 칸 API 도
getForm 을 거치므로 쓰지 않는다. `src/engine/load.ts` 는 늘 `preserveXFA: true` 로 연다(안전망 — 그 옵션은 getForm 안에서만 읽힌다, 설치본 2.11.1 `PDFDocument.ts`). 공급자(`defaultTextFieldAppearanceProvider` 등)·
`createPDFAcroField` 는 공개 내보내기지만 getForm 을 부르지 않는다는 사실은 설치본을 읽어 확인한 것이다 — pdf-lib 판이 바뀌면 GC16 ② 해시 시험과 D1 시험을 다시 본다.

### D 가 건드릴 때 깨지기 쉬운 시험

- **D15 셈 같음**: `src/engine/form-redact.test.ts` 의 「B3: 다른 곳에서 가린 말이 채운 값에 있으면 … 계획 셈 = 저장 셈(D15), 요약 셈(D31)」 — 채우기를 report·apply 두 모드에서 같은 자리에서 돌리지 않으면 깨진다.
  파이프라인 앞쪽(채우기 앞)에 새 걸음을 넣으면 두 모드에 같게 넣는다.
- **GC16 ② 기준 해시**: `src/engine/form-open.test.ts` 「GC16 ②: preserveXFA 를 더해도 양식 문서의 다시 쓰기 바이트가 같다(기준 해시)」 — 다시 쓰기 길의 바이트를 바꾸는 변경(새 정리·새 쓰기)은 의도한 것이어도 이 해시를 깬다.
  그때는 바뀐 까닭을 확인하고 해시를 새로 뽑는다(옛 해시를 맞추려 코드를 비틀지 않는다).
- **④ 스냅숏**: `src/engine/form-fill.test.ts` 와 `verify:forms` c4 — 바꾸지 않은 칸의 `/AP`·`/DA`·`/V` 가 그대로인지 사전 스냅숏으로 본다. 쪽 내용을 다시 흘리면서 위젯 사전을 고치면 깨진다.
- 그 밖에 `verify:forms` 의 c5(위젯 밖 화소 0 변화)는 채운 쪽 전체를 그려 견주므로, 같은 쪽에 문단 편집이 함께 있는 표본을 더하면 그 영역을 빼고 봐야 한다.

### 남은 위험(알고 둔 것)

계획 「알고 가는 위험」 1~16 가운데 고치지 않고 남은 것과 최종 검토 뒤 미뤄 둔 것이다(수치는 `stage5c.md`).

- **찾아 지우기가 사용자가 채운 값을 지운다**(위험 1·D23): 다른 곳에서 가린 말이 채운 값에 있으면 B3 의 필드 출처로 세어지고 [찾은 것 지우기]가 값과 위젯 `/AP` 를 뺀다. 칸 값이라는 사실은 저장 뒤 요약 "채운 칸 N개의 값이 [찾은 것 지우기]로 지워졌습니다"(D31)로만 드러난다.
- **pdf-lib 공급자의 모양 한계**(위험 2): 정렬·자동 크기·여러 줄·comb 는 pdf-lib 배치를 따른다 — Acrobat 의 모양과 몇 pt 다를 수 있다. 회전된 위젯(`/MK /R`)의 배치는 글이 읽히는지만 시험한다(사람 확인).
- **콤보 `/V` 잠시 바꾸기**(위험 3·D13): 공급자가 `/V` 글을 그리는 동작에 기댄다. pdf-lib 가 바뀌면 깨진다(「라벨을 그린다」 시험이 잡는다).
- **Noto 두 번 풀기**(위험 4): 채우기의 `FontShelf.create` 와 새 개체의 `makeObjectAssets` 가 같은 글꼴을 따로 푼다. 9.2 측정에서는 따로 드러나지 않았다(재지 않음 — 가정).
- **열 때 읽기 한도**(위험 5): 칸이 아주 많거나 큰 `/V` 스트림이 많으면 `FORM_READ_TIME_LIMIT_MS`(1000)에 걸려 채우기를 열지 않는다(「칸을 다 읽지 못했습니다」). 마감은 칸 사이에서만 보고(미뤄 둔 T5), 칸당 `/V` 상한은 `FORM_VALUE_BYTES_MAX`(256 KiB — 최종 고침 E7).
- **막는 칸**(위험 6·7): 겹친 이름·직접 객체·깨진 사슬·서식 있는 글·비밀번호 칸은 막고 셈으로 보인다. 편집 가능 콤보에 자유 글을 넣지 못한다. 막힌 까닭별 문구는 없다(셈 하나 — 최종 A-M5).
- **NeedAppearances 참인 문서**(위험 8): 바꾼 칸은 이 앱의 모양이 들어간다. 뷰어가 다시 그리면 `/DR` 에 등록한 우리 글꼴로 그린다(사람 확인 2·3).
- **서명된 문서**(위험 9): 채우면 서명이 깨진다(알림). 증분 저장은 범위 밖.
- **보이는 값은 미리보기에 기댄다**(위험 10·16·D21·D30): 미리보기가 돌아오기 전에는 쪽 그림이 옛 값이고(얇은 막대), "채우지 못함" 꼬리표도 그 뒤에 붙는다.
- **칸 이름은 화면·보고에 낸다**(위험 11·GC21) — 값만 숨긴다.
- **B1 위젯 판정**(위험 12): 위젯 일부만 가리면 칸 `/V` 가 남는 B1 규칙을 채운 값도 따른다.
- **한글 칸마다 부분 글꼴**(위험 14·D10·D29): 칸끼리 부분 글꼴을 나누지 않아 한글 칸 수만큼 파일이 커진다(합성 문서 측정 — `stage5c.md` 3.2). 남는 채우기 글꼴 빼기는 이 저장이 넣은 글꼴만 보고 flush 뒤에만 성립한다(위험 15 — 변이 F-q).
- **선택을 지운 콤보·목록의 기본값**(최종 고침 E8·R1): 선택을 비우면 `/I` 를 지우고, 사슬에 `/DV` 나 조상 `/V` 가 있으면 `/V []`, 없으면 `/V` 를 지운다. pdf.js 는 `/V []` 를 고른 것 없음으로 읽지만 다른 뷰어가 `/DV` 를 보일 수 있다(사람 확인 11). 문서의 `/DV`·부모 `/V`·`/RV` 의 옛 값은 남는다(E4 — 글 칸 `/RV` 는 지움).
- **입력 상자는 쪽 회전을 따르지 않는다**(최종 A3): 돌린 쪽에서 포커스 칸의 입력 상자는 돌지 않는다(글자 크기는 칸 크기로 정함 — 사람 확인 10).
- **입력 중인 초안**(최종 A2): 아직 commit 하지 않은 글은 다른 문서를 열 때의 변경 경고에 들지 않는다(창 닫기 경고는 그대로). 창고가 다른 까닭으로 받지 않은 값은 unsent 로 남아 [다시 시도]가 계속 실패할 수 있다(보류 T15 M4 — 훅 수준 시험 없음).
- **굳히기 알림의 빈칸**(T11·E-M8): 굳히기로 구조 태그가 통째로 빠지거나 위젯 동작이 빠져도 알림이 없다. `/Fields` 밖의 고아 서명 위젯은 굳어진다. NoRotate 회전 경로는 시험이 없다.
- **첫 화면 JS**(D26): main `eb8e14b` 대비 gzip +4,735B 로 3 KB 를 넘었다(까닭은 `stage5c.md` 3.3).
- **고치지 않은 작은 것**(`final-parked`): 겹친 잎의 둘째 자리 미리보기 열쇠(E-M5), 암호 시험의 보조 `/DA`(E-M7), `/Fields` 가 배열이 아닐 때 굳히기 오류의 출처(E-M10 — 확인하지 못함), 닫힌 콤보 화살표마다 이력 한 칸·조합 중 Tab·쪽 복제 때 포커스 다툼·그리기 도구와 함께 켜질 때의 capture 단계 전역 키(T15),
  글꼴 기다리는 동안 시작한 끼워 넣기는 막지 않음(T15 M4), 결합 문자 시험의 판별력(T8), 마감 주입 시험 없음(T5), `streamText` 가 두 읽기를 내면 첫째만 씀(T5 — 안전 쪽).

### 사람 확인이 남은 것

`stage5c.md` 5절(결과 칸 비어 있음): 한글 실제 양식 문서 채우기, Acrobat·미리보기에서 값·모양과 다시 고치기, 실제 한글 입력기, 굳힌 문서 모양, 혼합 XFA(irs-fw9) 를 Acrobat 에서,
B3 ⑥ 을 채운 값으로 다시, 한컴·Word 양식, 투명 누름 자리의 포커스 테두리와 입력 중 Cmd+S, 돌린 쪽의 입력 상자, 미리보기의 채운 값(NeedAppearances·/DV 콤보), 글꼴 받기 취소 뒤 [다시 시도].
B3·B2·B1·A·4단계의 사람 확인도 아직 비어 있다.

## 5단계 D 를 마치며 — 5단계를 닫으며

5단계 D(문단 편집 — 원본 쪽의 이어진 여러 줄을 문단 하나로 묶어 한 입력란에서 고치고, 고친 글을 원래 문단 폭으로 다시 줄 나눔해 원래 줄 자리(늘면 아래로)에 찍음)를 마치며
5단계 전체를 닫는다. 검증 수치와 사람 확인 절차는 `docs/verification/stage5d.md`, 계획은 `docs/superpowers/plans/2026-12-30-stage5d-paragraph-edit.md`
(「계획이 정한 것」 D1~D40 과 개정 1·2), 스펙과 다르게 간 것은 스펙 11장 2026-12-30 묶음 D 항목.

### D 가 만든 것

상태는 `DocState.paragraphEdits`(쪽 → `ParagraphEdit[]` — `{ lines, prints, text, verdict, font? }`, 원본 줄 번호 위 → 아래, 두 줄 이상, `src/core/paragraph-edits.ts`·꼴 검사 `paragraph-edit-shape.ts`·연산 `paragraph-edit-ops.ts`) 하나가 늘었다.
엔진(`src/engine/paragraph-*.ts`)은 후보 사슬(`paragraph-chain.ts`)·꼴과 양쪽 맞춤 판별(`paragraph-shape.ts`)·폭 재기와 다시 줄 나눔(`paragraph-flow.ts` — `core/text-wrap.ts` 의 `wrapText`·`fitText`)·도장(`paragraph-stamp.ts`)·도장 확인(`paragraph-verify.ts`)·편집 하나의 계획(`paragraph-plan.ts`)·늘어난 줄 자리·쪽 끝·클립·겹침(`paragraph-room.ts`·`paragraph-clip.ts`·`paragraph-grow.ts`·`path-rect.ts`)·쪽의 줄 편집과 함께 계산(`paragraph-apply.ts` `applyWithParagraphs` — `line-requests.ts` 의 `computeLines` 가 부름)을 맡는다.
새 요청은 `paragraph-candidate`·`paragraph-judge` 둘이고, 줄 요청 넷(`line-judge`·`line-info`·`line-replace`·`image-judge`)에 선택 필드 `paragraphs`(와 가리기 영역 `redactions`)가 붙었다(D31·F4).
쓰기는 `text-edit-write.ts` 의 `writeAllPageEdits` 안(줄 편집과 같은 걸음 — `rebuildPages`·`fillForms` 앞, report·apply·미리보기가 같은 길 — D13)에서 한다. 화면은 줄 입력 칸 아래 [문단으로 편집] 단추(`ParagraphToggle.tsx`)·초안 저장소(`paragraph-session.ts`)·조각 불러오기(`paragraph-chunk.ts`)·자리(`ParagraphSlot.tsx`)만 첫 화면에 두고,
입력 칸·표시·문구·흐름은 늦게 받는 조각 `paragraph-ui`(`src/ui/paragraph-ui.ts` 입구)다. 검증은 `npm run verify:paragraphs`(①~⑦·변이), 측정은 `scripts/verify/paragraph-measure.mjs`(과제 2)·`paragraph-accept.mjs`(과제 9).

### 계획과 달라진 것(개정·판정의 요약)

계획 머리의 개정 1(사전 검토 C1·C2·I1~I10·M1~M10 → D33~D40)·개정 2(재검토 F1~F16)와, 과제를 하며 조정자가 내린 판정이다. 스펙과 다른 것은 스펙 11장 D 항목에 다시 적었다.

- **선행 측정의 판정(과제 2)**: pdftotext 문단 일치 26/200(13.0%)로 90% 문턱에 크게 못 미쳐 `PARAGRAPH_AUTO_SUGGEST = false`(사용자가 줄을 고른다 — 사람 확인 40개가 들어오면 다시 판정). R1 의 쓰기 방식(지우기 + 마지막 줄 블록 ET 뒤 도장 하나)은 그대로 — 표본 도장 5/5. 다만 줄마다 Tm·CTM 의 선형 부분(가로 배율)이 다른 줄은 `mixed` 로 막는다(arxiv 의 1.016 대 1.02 배율로 도장 원점이 1.7pt 어긋난 사례 — `stateKey`). 양쪽 맞춤 규칙(D20)은 스펙 8.2 그대로 둔다(한글 후보의 35.3% 를 막는다 — 안전 쪽, 알려진 한계). 잇기 규칙(D16)도 그대로.
- **D6 좁힘**: Tr ≠ 0·무늬 채움·칠 상태를 모르는 바탕(`paint.unknown`)은 `unpaintable` 로 막는다(획 색·투명도를 되살릴 수 없어서 — 과제 6).
- **D12 내용 판**: 글 구간에 줄 편집 키 뒤로 **`..`** 와 `p<일련번호>` 를 잇는다(계획은 `.` — 36진 줄 일련번호가 `p` 로 시작할 수 있어 줄만 있는 쪽 `_p1` 과 문단만 있는 쪽이 같아지던 충돌, 과제 4).
- **D18 바탕 빼기를 두 번 좁힘**: 계획은 "원래 문단 상자와 겹치던 것은 장애물에서 뺀다" 였다. 과제 8 에서 "원래 문단 상자를 **덮는** 것만"으로(`PARAGRAPH_BACKDROP_TOL_PT` 0.5), 과제 16 에서 다시 "**칠한 축 정렬 사각형**(`re` 또는 닫힌 네 점) 가운데 덮는 것만"으로 좁혔다. 획·곡선·다각형·돌린 사각형 경로는 늘 장애물이고, 모양을 모르는 경로(모든 곳 상자)는 쪽 상자로 잘라 장애물에 넣는다(겹침 알림 — 안전 쪽).
- **D8 은 빼지 않았다**: 과제 8(줄 늘리기·겹침·쪽 끝)을 그대로 넣었다(스펙 8.2 가 늘리기를 원함). `grows` 까닭은 남았지만 엔진은 내지 않는다.
- **과제 9**: 같은 쪽의 줄 편집 결과를 바꾸는 문단을 찾는 규칙(그 문단 하나만 넣어 판정이 바뀌는지 — I1), 문단이 줄 편집과 줄을 나누면 문단을 `taken` 으로 거절(엔진 쪽 지킴), 도장이 든 계획은 통째로 받거나 통째로 버린다(일부만 받지 않는다).
- **과제 12~15(화면)**: 다시 열 때 가린 영역이 있는 쪽은 저장된 편집을 먼저 판정하고 가린 줄이 닿으면 열지 않는다(F3 의 새는 길), 열린 문단 세션은 쓰기 문(`writing-gate`)에서 **held** 상태 — 보기 동작은 지나가고 실행 취소·다시 실행은 막고, 쪽 바꾸기 단추(`data-paragraph-block`)는 까닭을 알리며 삼키고, 내려받기·열기는 알림과 함께 거절한다. 같은 쪽에 문단 세션이 열려 있으면 줄 입력 칸을 열지 않는다. 키로 쪽이 바뀌면 세션을 닫고 알림을 띄운다(`host.report`). 가리기 계획·미리보기는 가려서 거절된 문단을 빼고 계산하고(`dropRedacted` — 저장은 그대로 거절, D35), 거절된 문단 표시는 편집 표시 끄기와 상관없이 그린다.
- **최종 검토 고침**: 다른 쓰기 세션(텍스트 상자·다른 쪽 줄 초안)이 문단 세션과 함께 열려 있을 때, 그것이 끝나 held 로 넘어가면 끝난 것으로 친다 — 미룬 누르기는 바로 다시 눌러 held 갈래를 거치고, 미룬 내려받기는 바로 거절 문구를 낸다(전에는 문단이 닫힐 때까지 매달렸다가 엉뚱하게 돌거나 사라졌다 — I1). [추출]·[나누기] 도 held 에서 막는다(m1). 검증 기록 8절.
- **과제 16**: 무른 하이픈(U+00AD)이 줄 끝에서 사라지던 결함 — 문단 흐름이 폭 0 분류 글자를 줄 나눔 동안 지킨다(`shield`). 문단 폭을 넘는 줄(글자 하나가 폭보다 넓거나 줄 머리 금지 문자만 이어짐)은 `too-long` 으로 거절.
- **첫 화면 JS(D38)**: 목표 1.5 KB(gzip)를 넘었고 알려진 한계로 받아들였다 — 5db9742 대비 gzip +3,528B(검증 기록 5절).

### 다음 사람이 알아야 할 것

- **편집 값에 필드를 더할 때 고칠 곳**(A 절 목록)에 `paragraphEdits` 가 더해졌다. D 가 고친 곳: `src/core/doc-state.ts`(필드·`DOC_STATE_KEYS`·`createDocState`·`isPristine`), `src/core/page-ops.ts`(`deletePages`·`subsetState` — `paragraphEditsKept`), `src/core/content-key.ts`(D12 `..`), `src/core/asset-usage.ts`(문단의 `font` 도 글꼴을 붙잡음), `src/ui/sketchable.ts`(문단 편집이 있는 쪽은 바꾸지 않음), `src/app/line-info-store.ts`(줄 정보 판 끝에 `#p…`), 엔진 `session.ts` `checkTarget`(`paragraphEditsOk`)·`font-requests.ts`(줄 요청·문단 판정의 `font` 를 고정)·`build-notices.ts`(셈 `paragraphEdits` → 내려받기 요약 `src/app/download-text.ts`), `scripts/verify/object-session.mjs`, 상태 키를 세는 시험 다섯. 상태는 세션 메모리에만 있어 마이그레이션이 없다.
- **도장의 색인 규칙(D5)**: 도장(`LinePlan.stamp` — `patches` 와 따로)은 문단 마지막 원본 줄의 마지막 글자가 든 찍기 명령 뒤 첫 `ET` 의 끝 바이트에 `q BT … ET Q` 를 끼운다. 도장 글자는 그 `ET` 의 `next` 색인 자리에 `count` 개 들어오고 그 뒤 색인을 민다(`line-shift.ts` — `{ end: at - 1, delta: count }`). 한 쪽에 BT 블록이 하나뿐이면 여러 도장이 같은 자리에 오며, 실은 줄 번호 차례로 끼우고 색인도 그 차례로 센다. 줄 패치가 도장 자리를 품거나 같은 자리에 끼우면 `verify` 로 거절(`stampClash`). 글자 수 확인(`line-verify.ts`)은 원본 + Σdelta + Σ도장이다.
- **불변식**: 한 줄은 줄 편집과 문단 편집에 동시에 들지 않고 두 문단 편집에도 들지 않는다(`src/core/doc-state.ts` 의 `paragraphEdits` 주석 — 계획 D9 가 `src/core/line-edits.ts` 머리의 "한 쪽의 편집은 함께 계산하면 모두 받아진다" 불변식에 이어 정함). 문단을 넣는 커밋은 그 줄들의 줄 편집을 같은 이력 한 칸에서 없앤다(D10 — 서식이 걸린 줄은 접지 않고 `formatted`). 엔진도 줄을 나누는 문단을 `taken` 으로 거절한다.
- **결과 문서의 줄 번호는 원본과 다르다(D3)**: 찍은 줄은 블록 뒤 번호를 받는다. 세션은 늘 원본 모형 위에서 계산하고, 다시 연 문서는 새 원본이다.
- **화면 = 저장(GC19)**: 판정·미리보기·저장은 모두 `computeLines`(`src/engine/line-requests.ts` — 문단이 있으면 `paragraph-apply.ts` 의 `applyWithParagraphs`)를 지나고, 저장 때 다시 계산한 판정이 화면이 받은 것과 다르면 `line-edit-refused`(줄 = 문단 첫 줄, 까닭 `verify` — D25)로 거절한다.
- **깨지기 쉬운 시험**: 문단 편집이 없으면 저장·미리보기 바이트·`contentKey`·`lineVersion` 이 D 앞과 같다(GC16 — 과제 4·9 의 시험). 원천 훑기 시험 `src/ui/paragraph-block-marks.test.ts` 가 `data-paragraph-block` 붙은 단추를 고정한다 — 쪽을 바꾸는 새 단추를 첫 화면에 더하면 그 표지를 붙인다. `PathBounds.close`·`redact-scan` 의 `rect` 는 가리기(B)와 나눠 쓴다(과제 16 F3) — 고치면 가리기 시험과 문단 바탕 시험을 함께 본다.

### 남은 위험(알고 둔 것)

`stage5d.md` 7절에 모두 적었다. 요점: 양쪽 맞춤 판별이 고정폭·전각 한글 본문을 넓게 막음(한글 후보 35.3%), 두 줄 양쪽 맞춤 문단은 받아져 왼쪽 맞춤이 됨, 같은 기준선 충돌(`collides`), 사각형이 아닌 클립 안에서 같은 줄 수로 길어진 줄, `GlyphState` 밖의 그리기 상태(BM·SMask·ExtGState), 쪽 전체가 BT 하나인 문서의 읽는 차례, 블록 안 `BDC … EMC` 의 태그 빠짐, 후보가 0 인 문서 10개, 3단계 개체는 겹침에서 뺌, 줄마다 밑줄·형광펜은 늘리면 겹침 알림, 획만 그은 쪽 테두리도 겹침 알림, 돌린 쪽에서 입력 칸이 돌지 않음, 폭 0 분류 글자를 모두 지킴(ZWJ·이체 선택자 사이에서 나뉘면 거절), 세션 쪽 줄 정보 칸이 LRU·`clear()` 로 다시 읽힐 때 문단 입력 칸이 잠깐 내려감(포커스·조합·겹침 확인 알림을 잃음, 글은 남음 — 최종 검토 m2), 첫 화면 JS 초과.

### 5단계 전체 마무리 — 검증 문서

| 묶음 | 검증 기록 | 노트 절 |
|---|---|---|
| A 기존 그림 + 4단계 넘김 넷 | `docs/verification/stage5a.md` | 「5단계 A 를 마치며」 |
| B1 안전한 가리기 | `docs/verification/stage5b1.md` | 「5단계 B1 을 마치며」 |
| B2 넓힌 가리기 | `docs/verification/stage5b2.md` | 「5단계 B2 를 마치며」 |
| B3 남은 곳 찾기 | `docs/verification/stage5b3.md` | 「5단계 B3 를 마치며」 |
| C 양식 채우기·굳히기 | `docs/verification/stage5c.md` | 「5단계 C 를 마치며」 |
| D 문단 편집 | `docs/verification/stage5d.md` | 이 절 |

모든 묶음의 사람 확인(검증 기록마다의 사람 확인 절)과 4단계까지의 사람 확인은 결과 칸이 비어 있다 — 한꺼번에 사용자에게 넘긴다.

### 공개 전 정리로 넘기는 것(5단계 뒤의 일 — 여기서 하지 않았다)

- **계정 이름이 든 경로**: 추적 중인 문서에 남은 것 — `docs/superpowers/spike/2026-12-03-stage1a-results.md` 한 곳에서 찾았다(`grep` — 계획 문서의 다른 일치는 경로를 찾는 grep 패턴이다). 커밋 기록·`verification-out/` 보고서·`.superpowers/` 안은 훑지 않았다.
- **비자유 글꼴이 들었을 수 있는 파일**: 추적 중인 `spike/fixtures/pdf/` 의 시험 PDF(영문 Times 계열 등을 넣은 것)와 `samples/`(추적하지 않음). `public/fonts/` 의 다섯 글꼴은 OFL 고지가 함께 있다. 시험 PDF 에 든 글꼴의 사용 허락은 확인하지 않았다.
- **LICENSE**: 저장소 뿌리에 LICENSE 파일이 없다. `public/THIRD-PARTY-NOTICES.md` 와 함께 공개 범위를 정한다.
- **`verification-out/`·`samples/` 의 공개 범위**: 둘 다 `.gitignore` 로 빠져 있다. 공개하려면 보고서 안 경로·문서 이름·표본 출처를 다시 본다.
- 끝난 브랜치와 작업 폴더(`.superpowers/sdd/…`) 정리, 병합 뒤 push·공개는 사용자 결정대로 5단계를 모두 마친 뒤에 한다.

### 사람 확인이 남은 것

`stage5d.md` 6절(결과 칸 비어 있음): 40 후보 확인 장, 다시 흘린 문단 눈 확인(문서 5개 × 편집 3종), 다른 뷰어의 모습·글 선택·복사 차례, 실제 한글 입력기, 양식 모드와의 누름, 겹침 알림 화면, 다시 연 문단의 [원래대로], 받아지지 않는 문단의 판(아래 자리)·알림 줄, 두 번 누름 막음, 글꼴 고른 뒤 낡은 거절 지움, 조각 받은 뒤 다른 쪽 표시, 가린 뒤 막다른 길로 느껴지는지, 다시 연 문서에서 찍은 줄이 다시 문단 후보로 묶이는지, held 막힘 문구에 쪽 번호가 없는 것이 견딜 만한지(최종 검토 m3), 다른 쪽 텍스트 상자·줄 칸 + 문단 세션의 미룬 누르기·내려받기(최종 검토 I1).
A~C·4단계의 사람 확인도 아직 비어 있다.
