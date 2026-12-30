# 2단계 사전 검증 결과 (과제 1, 스펙 6.1 ①~⑧)

날짜 2026-12-07. 실험 스크립트는 `spike/exp2/`, 산출물은 `spike/out/exp2/preN/`(커밋하지 않음)에 있다. 모든 수치는 이 PC(macOS, Node v26.7.0,
Google Chrome 158.0.8127.108 헤드리스·`--disable-gpu`, poppler `pdfinfo`·`pdftoppm`·`pdftotext`)에서 실제로 돌린 출력에서 옮겼다.
`@cantoo/pdf-lib` 2.11.1·`pdfjs-dist` 6.5.438. 실험은 한 번에 하나씩, 문서마다 자식 프로세스 하나로 돌렸다.

## 결정 표

| 번호 | 값 | 근거 한 줄 | 영향받는 과제 |
|---|---|---|---|
| P1 | `flat-rewrite` | (A) 저수준 한 층 다시 쓰기가 대상 31개 전부에서 쪽 수·차례·크기·회전·글자·목적지가 맞음. (B) 고수준은 rich(2층 트리·상속 속성)에서 4쪽 모두 크기 612×792·자원 없음으로 깨짐 | 6 |
| P2 | `one-call` 예 / `link-remap`: **제3의 결과 `source-remap`**(아래) — 브리프 갈래로는 `drop` / `source-mutated` 아니오 / 1,000쪽 복사 9~10ms·저장 30ms·최대 RSS 147MiB | 한 번 호출: 글꼴 1개(쪽마다 부르면 3·10개). 복사된 링크 대상은 끼워 넣은 쪽과 ref 도 객체(===)도 다름 — 링크가 끌고 온 쪽 사본(고아 쪽 객체)을 가리킴. 복사 전 원본에서 대상 쪽 번호를 읽어 두었다가 복사 뒤 그 번호의 새 ref 로 바꾸면 3경우 모두 맞음 | 6, 12 |
| P3 | `sweep` 통과 / `resource-prune` 통과 4·달라짐 0·읽지 못함 0 / `rotate-check`: `unrotate-compare` | 82개 문서에서 버린 뒤 세 뷰어 그림이 버리기 전과 화소까지 같고(앞 3쪽), 지운 쪽 흔적 132개 가운데 정리까지 한 결과에 남은 것 0. 나눠 쓰는 자원 사전은 표본에서 lo-GS5204 1개뿐. 원본 그림을 돌린 것과 `/Rotate` 를 더한 결과는 15/15 다름(4,079~6,231화소), `/Rotate` 를 되돌린 사본은 15/15 같음 | 6, 16 |
| P4 | **제3의 결과: `flatten-source`(조건부)** — 브리프 갈래 중 가장 가까운 것은 `flatten-source` | (A) flatten 은 던지지 않고 위젯 하나가 실패하면 `console.error` 만 남기고 그 칸을 지운다(9개 중 5개 문서에서 1~54건). (B) 칸 정보를 뗀 위젯은 macOS(PDFKit·CG 모두)에서 그려지지 않아 대안이 못 됨. `/Stamp` 로 바꾼 (C)는 체크 상자 문서에서 원본과 크게 다름 | 12 |
| P5 | `prune-partial` | 구조 트리 있는 표본 37개 가운데 지울 쪽이 있는 18개(rich + public 17개)에서 예외 0, 지운 쪽이 구조 트리에서 닿지 않음 18/18, poppler 쪽 수 맞음 18/18. 1쪽 문서 19개는 건너뜀(지울 쪽 없음) | 6 (설계 결정 17 갱신) |
| P6 | `pdfjs-metadata` | 브라우저 빌드에서 재현 입력 3/3 어긋남, 그 밖 84개 어긋남 0. 대안(`engine-plain-stream`)도 재현 입력 3/3 막고 오탐 0 — 예비로 쓸 수 있음 | 2, 12 |
| P7 | `MAX_IMAGE_PIXELS = 67108864` (2²⁶, RGBA 256MiB) | 표본 78개·그림 2,312개의 최대가 2677×3786 = 10,135,122화소. 1,600만을 넘는 그림 0개. 최댓값의 약 6.6배이고 512MB 상한의 절반 | 8 등 큰 그림 과제 |
| P8 | 수치는 8절. "2초를 넘으면 진행 문구 + 취소"로 충분 | Node 에서 22.9MB·777쪽 문서 쪽 하나 삭제 + 버리기 + 저장 200~205ms, 3,000쪽 합성 430~435ms, 100쪽 합성 9ms(2초 기준 아래). 나누기 파일 하나 2~113ms. **웹 워커·브라우저에서는 재지 않았다** | 6, 9, 16 |

---

## 1. ① 쪽 목록 다시 짜기 (P1)

**잰 것.** `spike/exp2/pre1-page-tree.mjs`. 대상 31개: rich(`spike/exp2/lib/rich-pdf.mjs` — 브리프 사양 그대로, 10쪽·2층 트리·상속 속성은 중간 노드에만), `spike/fixtures/pdf/` 20개(모두 1쪽), `samples/public/` 에서 쪽 수 2 이상 이름 순 앞 10개
(apple-app-iphone-korean-v5.4 … ccb-kr-2025052815543079387). 순서는 10쪽 이상이면 `[7,0,3,9]`, 그보다 짧으면 각 번호를 쪽 수로 나눈 나머지에서 겹친 것을 뺀 것(8쪽 → `[7,0,3,1]`, 2쪽 → `[1,0]`, 1쪽 → `[0]`).
`ko-nanumgothic-open.pdf` 는 `test1234`, `ko-nanumgothic-restricted.pdf` 는 빈 암호 `""` 로 읽었다(첫 실행에서 restricted 를 암호 없이 읽어 `undecryptable` 이 났고, 엔진 `open.ts` 와 같이 `""` 를 주도록 고쳐 다시 돌렸다).
저장 옵션은 엔진 `build.ts` 와 같다(`rewrite: true, objectsPerTick: Infinity, updateFieldAppearances: false, addDefaultPage: false`).
판정: pdfinfo 쪽 수, 쪽마다 `pdftotext` 글자(공백 정규화)가 원본 해당 쪽과 같음, `pdfinfo -f -l` 의 크기·회전이 원본 쪽과 같음, 책갈피·이동 링크·이름 있는 목적지가 "남긴 쪽을 가리키던 것은 그 쪽의 새 자리"를 가리킴(`lib/dest-survey.mjs`), rich 는 MARK 차례·책갈피 A·B2·`dest7`·칸 `f0`·`f38`.

**결과**(마지막 실행 `node exp2/pre1-page-tree.mjs` 출력 끝줄): `대상 31개: A 맞음 31, B 맞음 30`.

- rich (A): MARK 차례 `[7,0,3,9]`, 책갈피 A → 결과 자리 1, B2 → 2, `dest7` → 0, 칸 `f0`·`f3`·`f38` 남음, 남긴 쪽을 가리키던 목적지 7/7 맞음. 지운 쪽을 가리키던 목적지 2개는 "쪽 목록에 없는 객체(orphan)"를 가리킨다(과제 6의 책갈피·링크 규칙이 지울 대상). 저장한 결과에 쪽 목록 밖 `/Type /Page` 객체 6개가 남는다(③의 버리기가 없앤다).
- rich (B): 4쪽 모두 크기 `612 x 792`·회전 0(원본은 400×300 회전 90 / 300×400), 글자 0쪽 — poppler 출력 `XObject 'Im7' is unknown`·`Unknown font tag 'F1'`. 원인: `insertPage` 가 `catalog.insertLeafNode` 로 기존 트리 노드에 끼우는데(`node_modules/@cantoo/pdf-lib/src/api/PDFDocument.ts:1029`), 상속 속성을 쪽에 내려 적지 않는다. 또 순서를 바꾸려면 "지우고 다시 넣기"인데 `removePage` 가 쪽 객체를 context 에서 지워서(`:945` `this.context.delete(page.ref)`) 고수준 API 만으로는 되돌릴 수 없어 `context.assign` 으로 되살려야 했다. 지운 쪽을 가리키던 목적지는 (B)에서 "없는 객체(missing)"를 가리킨다(arxiv 에서 116개) — 매달린 ref.
- 표본 10개·fixture 20개는 (A)(B) 모두 맞음(이 문서들은 상속 속성 문제가 드러나지 않았다). arxiv 는 남긴 쪽을 가리키던 목적지 39/39 맞음.

**설치본 근거.** 상속 속성 목록 `src/core/structures/PDFPageLeaf.ts:12-17`, `getInheritableAttribute` `:107-113`.

**구현에서 실제로 난 함정 둘(과제 6이 알아야 함).**
1. 새 `/Pages` 노드를 `ctx.obj({...})`(평범한 `PDFDict`)로 만들면, 그 아래 쪽에서 `getInheritableAttribute`·`Resources()` 를 부를 때 `Parent.ascend is not a function` 으로 죽는다(`PDFPageLeaf.ts:198-202` 의 `ascend` 가 부모의 `ascend` 를 부른다). `PDFPageTree.withContext(ctx)` 로 만들어야 한다.
2. 다시 쓴 뒤 `doc.getPages()` 는 옛 쪽 목록을 그대로 준다(`PDFDocument` 의 private `pageCache`·`pageCount`, `PDFDocument.ts:292-293·322`). 실험에서는 `doc.pageCache.invalidate(); doc.pageCount = undefined` 로 비웠다. TypeScript 에서는 private 이므로 과제 6은 다시 쓴 뒤 `getPages()` 를 쓰지 말고 자기가 만든 쪽 ref 목록만 쓰거나, 캐스팅으로 비우는 것을 명시적으로 결정해야 한다. 이것을 모르면 ③의 버리기가 아무것도 지우지 못한다(실제로 첫 실행에서 rich 의 객체 수가 66→66 이었다).

**결정 P1 = `flat-rewrite`.**

## 2. ② 쪽 복사 (P2)

**잰 것.** `spike/exp2/pre2-copy-pages.mjs`(출력 `spike/out/exp2/pre2/results.json`).

(가) 한 번 호출 vs 쪽마다 호출(빈 문서에 복사 → `addPage` → 저장):

| 원본 | 방법 | 결과 바이트 | 글꼴 객체 | 그림 객체 | 간접 객체 |
|---|---|---|---|---|---|
| ko-nanumgothic(쪽0 을 세 번 `[0,0,0]`) | 한 번 | 10,828 | 1 | 0 | 14 |
| 〃 | 쪽마다 | 30,131 | 3 | 0 | 32 |
| rich(10쪽) | 한 번 | 7,168 | 1 | 10 | 56 |
| 〃 | 쪽마다 | 19,107 | 10 | 65 | 154 |

→ `one-call` 예. 근거(설치본): `copyPages` 가 호출 하나에 `PDFObjectCopier` 하나(`PDFDocument.ts:1062`), 복사기는 `traversedObjects` 로 같은 객체를 한 번만 복사(`src/core/PDFObjectCopier.ts:74-90·125-140`).

(나) rich 쪽5→쪽6 링크(`/A /GoTo /D [쪽6 /Fit]`):

| 복사한 쪽 | 링크 대상 ref | 끼워 넣은 쪽6 ref | 같은 ref | 같은 객체(===) | 쪽 목록 밖 쪽 객체 |
|---|---|---|---|---|---|
| `[5,6]` | 5 0 R | 15 0 R | 아니오 | 아니오 | 1 |
| `[6,5]` | 13 0 R | 14 0 R | 아니오 | 아니오 | 1 |
| `[5,6,7,8,9]` | 5 0 R | 34 0 R | 아니오 | 아니오 | 3 |

원인(설치본): `copyPDFPage` 는 쪽을 **clone 한 뒤** 그 clone 을 열쇠로 복사하므로(`PDFObjectCopier.ts:54-72`) 같은 쪽이 ref 를 따라 한 번(`copyPDFIndirectObject`, `:125-140`), `copyPages` 의 목록으로 또 한 번 — 두 벌로 복사된다. 링크는 앞의 사본(쪽 목록에 없는 고아 쪽)을 가리킨다.
그래서 브리프의 `same-ref`·`identity` 는 둘 다 성립하지 않는다. **대안을 재 봤다(`source-remap`)**: 복사 전에 원본에서 링크 대상 ref 가 원본의 몇 번째 쪽인지 읽고, 복사 뒤 그 번호의 새 ref(`copyPages` 결과)로 `D[0]` 을 바꿔 쓴다 → 저장·다시 읽기 뒤 링크가 끼워 넣은 쪽6 자리로 풀림(3경우 `resolvedAfterSave` = `expected`). 이 방법은 라이브러리 내부 동작에 기대지 않는다(원본 ref ↔ 원본 쪽 번호 ↔ 복사 결과 차례만 쓴다).

(다) 고아 쪽 객체: 위 표대로 1·1·3개가 생기고 저장 뒤에도 남는다(`orphanPageObjectsAfterSave` 1·1·3). **추가 관찰**: rich 의 쪽5 **하나만** 복사해도 결과 파일에 쪽6 의 글자(`MARK-6`, Flate 를 풀어서 찾음)와 그림 `Im5`~`Im9` 바이트가 들어 있다 — 링크 대상(쪽6)이 통째로 끌려오고, 중간 노드의 묶음 자원 사전(Im5~Im9)이 상속 속성으로 쪽에 붙어 함께 온다. 끼워 넣기도 ③의 빈 껍데기·자원 사전 정리·버리기를 반드시 거쳐야 한다.

(라) 원본 변경: rich·ko-nanumgothic 모두 대조(복사 없이 두 번 save) 같음, 복사 뒤 save 도 같음(6,741·16,132바이트) → `source-mutated` 아니오.

(마) `ko-nanumgothic-open.pdf` 를 `test1234` 로 읽어(`isDecrypted` 참) 빈 문서에 복사한 결과의 `pdftotext`: "계약 기간은 3일 이내로 한다. 갑과 을은 본 계약을 성실히 이행한다. Contract No. 2026-001" — 원본(`-upw test1234`)과 같다.

(바) 합성 문서(`src/engine/test-support/synthetic-pdf.ts` 의 `syntheticBytes`, 쪽마다 1×1 그림 하나), 크기마다 자식 프로세스로 3번:

| 쪽 수 | load ms | copyPages ms | addPage ms | save ms | 최대 RSS |
|---|---|---|---|---|---|
| 100 | 3.5~3.6 | 1.7~1.8 | 0.3~0.7 | 2.8~3.3 | 108MiB |
| 1,000 | 19.4~20.9 | 9.1~10.3 | 5.1~5.3 | 29.8~30.6 | 146~147MiB |

**결정 P2**: `one-call` 예 · `link-remap` = **제3의 결과 `source-remap`**(브리프 갈래로 고르라면 `drop`) · `source-mutated` 아니오 · 시간·메모리는 위 표.
과제 12 권고: 링크·위젯 `/P` 등 쪽을 가리키는 것은 복사 결과의 ref 를 믿지 말고 "원본에서 가리키던 쪽 번호 → 이번에 함께 들어온 그 쪽의 새 ref" 로 다시 적는다. 함께 들어오지 않은 쪽을 가리키면 스펙 5.2 대로 지운다. 고아 쪽 사본은 ③이 껍데기로 만든다.

## 3. ③ 닿지 않는 객체 버리기·자원 사전 정리·회전 (P3)

**잰 것.** `spike/exp2/pre3-sweep.mjs`, `lib/sweep.mjs`·`lib/prune.mjs`·`lib/residue.mjs`. 문서마다 ①(A) 뒤 세 파일: X(다시 쓰기만), S(X + 쪽 목록 밖 쪽을 `{ /Type /Page }` 껍데기로 + 트레일러 `Root`·`Info`·`Encrypt` 에서 닿는 것만 남기고 `context.delete`), P(X + 자원 사전 정리 + S 의 둘).
지울 쪽: 원본에 나눠 쓰는 자원 사전이 있으면 그 무리의 첫 쪽, 없으면 쪽0(1쪽 문서는 지우지 않고 다시 쓰기만). 대상 82개 = rich 두 가지(`[7,0,3,9]`, 쪽3 만 지움) + 객체 스트림으로 저장한 rich(쪽3 지움)·ko-nanumgothic + fixture 20 + `samples/public` 58. **건너뛴 문서 0**(시간 제한 600초·RSS 4GiB 안에서 모두 끝남). 그림 비교는 문서마다 앞 3쪽.

**결과**(`spike/out/exp2/pre3/results.json`):
- **세 뷰어**: X↔S 를 poppler(100dpi RGB)·macOS(CoreGraphics `drawPDFPage`, 2배 회색)·PDF.js(브라우저, 앱과 같은 열기 옵션, `scripts/verify/chrome-stage.mjs`) 로 비교 → **82/82 모두 화소까지 같음**(PDF.js 다시 그려서 같아진 쪽 0). S 는 poppler·macOS 쪽 수도 맞음.
- 객체 수(버리기 전→후): rich[7,0,3,9] 66→48(P 는 →42), rich 쪽3 지움 66→62(P →61), 객체 스트림 rich 68→62(P →61), 객체 스트림 ko-nanumgothic 26→21, kostat-lib-000000001921 8,688→6,936, 그 밖은 콘솔 출력(`spike/out/exp2/pre3/console.txt`)에 문서마다.
- **지운 내용이 남는가.** 바늘: rich 는 지운 쪽의 `MARK-i-…`(글자)와 `Im<i>` 12바이트, 그 밖 문서는 지운 쪽 내용 스트림에서 남은 쪽 어느 내용에도 없는 200바이트 조각과 "지운 쪽만 그리던 XObject" 날바이트 256바이트. 찾는 곳: 날바이트·파일의 모든 Flate 스트림을 풀어 본 것(객체 스트림 포함)·pdf-lib 로 다시 읽어 모든 스트림을 푼 것, rich 는 `pdftotext` 전체도. 바늘 132개(지운 쪽이 있는 문서 56개).
  - S(정리 없음)에 남은 문서 4개: rich 세 가지 — 지운 쪽의 `Im<i>` 가 남음(묶음 자원 사전에 이름으로 남아 닿는 객체가 됨, 설계 결정 10 ②가 예상한 그대로), lo-GS5204-writer — 지운 쪽만 그리던 그림이 남음. 글자(MARK)는 S 에서도 0.
  - **P(정리 있음)에 남은 문서 0.** rich `pdftotext` 에서 지운 쪽 MARK 0.
  - 중간에 바로잡은 것: 첫 실행에서 archives-palgan-20060628 과 canonical-libreoffice-odf-2025 가 "남음"으로 나왔다. 앞의 것은 바늘(지운 쪽 내용 앞 4,096바이트)이 다른 쪽 내용과 같은 머리말이었고, 뒤의 것은 같은 그림 바이트를 가진 **다른 객체(25 0 R)를 남은 쪽 54~56이 쓰고** 있었다(지운 쪽의 12 0 R 은 사라졌음). 바늘 고르는 규칙을 고친 뒤(남은 쪽 내용에 없는 조각, 남은 쪽이 그리는 객체와 바이트가 같으면 제외 — canonical 에서 1개 제외) 다시 돌린 것이 위 결과다.
- **나눠 쓰는 자원 사전**: 원본에서 쪽 둘 이상이 같은 `/Resources` 사전(직접 또는 상속)을 쓰는 문서는 fixture·public 78개 가운데 **1개(public/lo-GS5204-writer, 34쪽이 사전 하나)**, rich 를 더해 4개 실행. 정리(Do·Tf·gs·sh·scn/SCN 이름, 자기 자원 없거나 자기 자원이 그 사전인 양식 XObject 안, 그 사전을 쓰는 주석 모양 스트림 안까지 모음): 통과(P↔S 세 뷰어 화소 같음) **4개**(rich[7,0,3,9] 6개 이름 뺌, rich 쪽3 1개, 객체 스트림 rich 1개, lo-GS5204 `XObject/Im10` 1개), 그림이 달라진 문서 **0**, 읽지 못해 적용 못 한 문서 **0**.
  - 정리 구현에서 넣은 보수적 규칙(과제 6 참고): 하위 사전(`/XObject` 등)이 간접 객체면 복사본으로 바꿔 뺀다(다른 사전과 나눠 쓸 수 있으므로). 자원 없는 Type3 글꼴을 쓰거나, 쪽·읽은 양식·모양 스트림 밖의 객체가 그 사전을 `/Resources` 로 가리키면 "읽지 못함"으로 손대지 않는다(이번 표본에서는 걸린 문서 0).
  - **브리프 범위 밖에서 본 것**: 범주 하위 사전(`/XObject` 등) 하나를 간접 객체로 여러 쪽이 나눠 쓰는 문서도 lo-GS5204 1개뿐이었다(`sharedSubdicts`). 이런 문서에서 사전 통째가 아니라 하위 사전만 나눠 쓰면 지금 정리 규칙(쪽 `/Resources` 사전 단위)이 놓친다 — 이번 표본에서는 해당 사례가 없어 확인하지 못했다(과제 6이 규칙에 넣을지 판단).
- **회전**(fixture 5개 × 90·180·270, poppler 100dpi): 원본 그림을 시계 방향으로 돌린 것 ↔ `/Rotate` 를 더한 결과 → **15/15 다름**(4,079~6,231화소, 크기는 같음 — 글자 가장자리 안티에일리어싱이 돌린 좌표계에서 다르게 떨어진다). 결과의 `/Rotate` 를 원본 값으로 되돌린 사본 ↔ 원본 → **15/15 같음(0화소)**.

**결정 P3**: `sweep` 통과 · `resource-prune` 통과 4 / 그림 달라진 문서 0 / 읽지 못한 문서 0 · `rotate-check` = `unrotate-compare`.

## 4. ④ 끼워 넣은 문서의 양식 모양 (P4)

**잰 것.** `spike/exp2/pre4-inserted-forms.mjs`. 끼워 넣는 문서: rich, rich 에서 `f3` 위젯의 `/AP` 를 뺀 것(모양 없는 칸), rich signed(값 있는 `/FT /Sig`), fixture·public 가운데 칸이나 위젯이 있는 6개(govinfo-FR-1936-03-14, irs-fw9, nps-2024-sr-kor, samsung-sr-2025-kr, samsungsdi-sr-2025-kr, uscourts-ao240 — 나머지 72개는 칸·위젯이 없어 건너뜀).
방법: (A) 새로 읽은 사본에 `getForm().flatten({ updateFieldAppearances: false })` → `copyPages`, (B) 그대로 복사 뒤 위젯에서 `/Parent·/FT·/T·/TU·/TM·/V·/DV·/Ff·/DA·/Q·/MaxLen·/Opt·/Kids·/AA·/I·/TI·/SV·/Lock` 를 뗌, (C, 더해 본 것) B + `/Subtype /Stamp`.
칸 목록: 따로 만든 rich(칸 `f0/f3/f38`)를 바탕으로 끼워 넣은 결과의 `/AcroForm /Fields`. 그림: 끼워 넣은 쪽만 담은 문서를 위젯을 아예 뺀 대조 문서와 비교(다르면 "보임"), 그리고 원본 문서의 같은 쪽과 비교. macOS 는 CoreGraphics 경로와 PDFKit 경로(`mac-render ... kit`, `PDFPage.draw(with:to:)`) 둘 다.

**결과.**
- 칸 목록: 모든 문서·모든 방법에서 바탕 결과의 `/Fields` 는 3개, 이름 `f0/f3/f38`(바탕 것만) — `copyPages` 는 `/AcroForm` 을 가져오지 않는다.
- (A) **던진 경우 0**. 대신 `console.error` 로 삼킨 실패: rich 0, rich-noap-f3 1(`Unexpected N type: undefined`), rich-signed 0, govinfo 0, irs-fw9 23(`Unexpected N type: undefined` 15, `Failed to extract appearance ref for: …` 8), nps 12(`Could not find page for PDFRef …`), samsung-sr 54(같은 문구), samsungsdi 0, uscourts 29(`Unexpected N type` 17, 체크 상자 `Failed to extract appearance ref` 12). 근거(설치본): `src/api/form/PDFForm.ts:782-809` — 위젯마다 `try … catch (err) { console.error(err) }` 뒤 `removeField(field)` 를 부른다. 그리고 flatten 뒤에도 위젯이 남은 문서: nps 6개, samsung-sr 27개(쪽을 못 찾은 위젯).
- 보임(대조와 다름, 위젯이 있는 쪽): (A) 는 poppler·macOS(CG·PDFKit)·PDF.js 모두 보임(rich 쪽1·4·9, govinfo, nps, uscourts). irs-fw9 1쪽·samsung·samsungsdi 는 방법과 상관없이 대조와 같음(그 쪽의 위젯이 원래 눈에 보이는 모양이 없다 — 원본과 비교해도 같음).
- (B) 는 poppler·PDF.js 에서는 보이지만 **macOS 에서는 CG·PDFKit 모두 안 보임**(rich 3쪽, govinfo, nps, uscourts 전부).
- (C) 는 PDFKit·poppler·PDF.js 에서 보이지만 체크 상자가 있는 irs-fw9(poppler 55,708화소)·uscourts(111,025·175,848화소)에서 원본과 크게 다르고, rich-noap-f3 도 2,294화소 다름.
- 원본과 같은가(poppler): (A) rich·signed·govinfo·irs-fw9·samsung·samsungsdi·uscourts 같음, rich-noap-f3 쪽4 290화소 다름(`f3` 모양 없음 → flatten 이 칸을 지움, 원본에서는 poppler 가 `/V` 로 모양을 만들어 그림), nps 쪽2 1화소 다름. PDFKit 으로는 원본(살아 있는 칸)과 (A) 결과가 rich 에서 709~1,897화소 다르다(PDFKit 이 원본의 글자 칸을 `/V` 로 다시 그리기 때문으로 보인다 — 원인은 확인하지 못함).

**결정 P4 = 제3의 결과: `flatten-source`(조건부).** 브리프의 `flatten-then-annot` 는 (A) 가 예외를 내지 않으므로 갈래가 작동하지 않고, (B) 는 macOS 에서 보이지 않아 대안이 되지 못한다. 과제 12 권고: (A) 를 쓰되 ① flatten 전에 위젯마다 `/AP /N` 이 스트림이거나 `/AS` 로 고를 수 있는 사전인지, 위젯의 쪽을 찾을 수 있는지 스스로 검사해 실패할 위젯을 센다(pdf-lib 가 삼키므로 `console.error` 에 기대지 말 것), ② flatten 뒤에도 남은 위젯은 칸 정보를 떼거나 지운다(칸으로 가져오지 않는다는 규칙), ③ ①에서 하나라도 걸리면 "끼워 넣은 ○○.pdf 의 양식 일부는 모양이 남지 않을 수 있습니다" 같은 알림을 붙인다(문구는 과제 12가 정한다).

## 5. ⑤ 구조 정보·쪽 이름표 (P5)

**잰 것.** `spike/exp2/pre5-structure.mjs`, `lib/struct-prune.mjs`. rich 에서 쪽3 을 지운 뒤(①(A)) (A) `/StructTreeRoot`·`/MarkInfo` 통째로 빼기, (B) 지운 쪽을 가리키는 MCID·MCR·OBJR 와 `/Pg` 가 지운 쪽이고 남은 아이가 없는 요소를 빼고, `/ParentTree` 에서 지운 쪽의 `/StructParents`(와 그 쪽 주석의 `/StructParent`) 열쇠를 빼기. 둘 다 `/PageLabels` 를 지우고 ③의 껍데기·버리기까지.
표본: fixture·public 가운데 카탈로그에 `/StructTreeRoot` 가 있는 것에 (B) 를 쪽0 을 지워 적용.

**결과.**
- rich: (A)(B) 모두 poppler 9쪽, macOS 9쪽, PDF.js 9쪽, A↔B 그림 세 뷰어에서 9쪽 모두 같음. (B): 요소 1개·아이 2개 뺌, ParentTree 항목 1개 뺌, **지운 쪽이 구조 트리에서 닿는 수 0**(구조 트리 뿌리에서 ref 를 따라감). 지운 쪽 껍데기는 책갈피 B 등 다른 길로는 여전히 닿는다(`deletedReachableAtAll` 1 — 껍데기라 내용 없음).
- 구조 트리 있는 표본: **37개**(fixture 18개 — 1쪽 fixture 20개 가운데 18개가 태그 있음, public 18개, rich). 1쪽이라 지울 쪽이 없어 건너뜀 19개(fixture 18, citibank-kr-deposit-terms-diff). 적용한 18개(rich + public 17개): **예외 0, 지운 쪽이 구조 트리에서 닿음 0, poppler 쪽 수 맞음 18/18**. 시간은 kostat-lib-000000011832(312쪽, 구조 노드 39,256개 방문) 318ms 가 가장 길었다.
- 확인하지 못한 것: (B) 결과의 접근성 트리가 화면 읽기 프로그램에서 올바르게 읽히는지(쪽 내용의 MCID 와 남은 요소의 짝)는 재지 않았다.

**결정 P5 = `prune-partial`.** 설계 결정 17("지워졌을 때 통째로 뺀다")은 과제 6에서 "지운 쪽 부분만 뺀다"로 바뀐다. 쪽 이름표는 그대로 지운다.

## 6. ⑥ PDF.js 의 암호 여부 (P6)

**잰 것.** `spike/exp2/pre6-pdfjs-encryption.mjs`. 브라우저 빌드(`node_modules/pdfjs-dist/build/pdf.mjs`, 임시 프로필 헤드리스 Chrome 하나, 문서마다 열고 `destroy`)에서 `(await pdf.getMetadata()).info.EncryptFilterName` 과 `await pdf.getPermissions()`. 엔진은 문서마다 자식 프로세스에서 `src/engine/open.ts` 의 `openDocument(bytes, 암호)`.
재현 입력은 과제 2 글 "재현 입력 만드는 법" 그대로 이 스크립트 안의 `xrefStreamEncryptDoc` 으로 만들었다. 판정: PDF.js 가 암호로 봄 = `EncryptFilterName != null` 또는 `getPermissions() !== null` 또는 둘 중 하나가 거절.
대안 `engine-plain-stream` 도 함께: 엔진이 암호 없다고 본 문서의 앞 `CONTENT_PROBE_PAGES`(8) 쪽에서 필터 없는 내용 스트림을 `src/engine/content-tokens.ts` 의 `iterateContentOps` 로 읽어 문법 오류이거나 ISO 32000-1 표 A.1 연산자가 아닌 낱말이 나오면 막음.

**결과**(`spike/out/exp2/pre6/console.txt`):

| 무리 | 수 | PDF.js | 엔진 | 어긋남 |
|---|---|---|---|---|
| 암호 없는 fixture | 6 | EFN null, perm null | 암호 없음 | 0 |
| open(test1234)·restricted | 2 | EFN `Standard`, perm Set(7)·Set(4) | 암호 | 0 |
| XS0(기준) | 1 | `Standard`, Set(0) | 암호 | 0 |
| **U-XSA·U-XSV·Upw-XSA** | 3 | `Standard`, Set(0) | **암호 없음** | **3** |
| ADVERSARIAL 17 | 17 | 모두 `Standard`, Set(0) | 암호 5(V0·V6·V8·X0·X1), `encryption-unverified` 로 거절 12 | 0 |
| samples/public | 58 | 모두 null·null | 모두 암호 없음 | 0 |

- 출력 끝: `재현 입력 어긋남: 3/3`, `그 밖 어긋남: 0/84`, `대안이 막은 재현 입력: 3/3, 그 밖에서 막은 것(오탐): 없음`.
- 주의: 권한 플래그가 하나도 없는 암호 문서는 `getPermissions()` 가 `null` 이 아니라 **빈 `Set`(크기 0)** 이다 — 판정은 `!== null` 이어야 하고 `.size` 로 보면 안 된다.
- 대안은 public 58개 가운데 필터 없는 내용 스트림이 있는 문서가 1개(nabo-fid1345, 2개)뿐이라 오탐 0 의 근거가 얇다.
- 근거(설치본): `node_modules/pdfjs-dist/build/pdf.worker.mjs:60342` `EncryptFilterName: xref.encrypt?.filterName ?? null`, `:40940-40965` `permissions` — 트레일러 `/Encrypt` 가 사전이고 `/P` 가 숫자일 때만 `Set`, 아니면 `null`. 타입 `types/src/display/api.d.ts:1080`(`getPermissions(): Promise<Set<number> | null>`), `:1088`(`getMetadata`).

**결정 P6 = `pdfjs-metadata`.** (대안도 재현 입력을 막는다는 사실은 과제 2가 이중 안전망으로 쓸지 판단할 거리로 남긴다.)

## 7. ⑦ 가장 큰 그림 (P7)

**잰 것.** `spike/exp2/pre7-image-sizes.mjs`. fixture 20 + public 58 = 78개, 문서마다 자식 프로세스에서 pdf-lib 로 읽고 `/Subtype /Image` 스트림의 `/Width`·`/Height` 만 읽음(풀지 않음). 인라인 그림(BI)은 세지 않음.

**결과**: 그림 2,312개, 크기를 못 읽은 것 0, 오류 0. 최대 `public/mois-2024report.pdf` 438 0 R 2677×3786 = **10,135,122화소**(DCT). 상위 10: mois-2024report 3개(10,135,122), clik-nia-gdx-2024 9,554,290(Flate·DCT 각 1), kiri-trend20250929_6 8,995,677, nps-2024-sr-kor 8,759,820·8,753,813×2, clik-nia-gdx-2024 8,618,568. 1,600만·2,500만·5,000만·1억 화소를 넘는 그림: **0·0·0·0**.

**결정 P7 = `MAX_IMAGE_PIXELS = 67108864`**(2²⁶). 표본 최댓값보다 크고(약 6.6배) 134,217,728 이하라는 조건 안에서, RGBA 로 풀면 256MiB 로 512MB 상한의 절반이다. 한 탭에서 그림 하나가 풀린 버퍼와 캔버스 사본을 함께 가질 수 있어 상한보다 낮게 잡았다(이 판단은 측정이 아니라 선택이다 — 134,217,728 로 정해도 표본에서 걸리는 그림은 없다).

## 8. ⑧ 새로 읽어 저장하는 시간 (P8)

**잰 것.** `spike/exp2/pre8-save-time.mjs`. Node(워커 아님)에서 `loadPdf` → 쪽0 삭제(①(A) + ③ 정리·껍데기·버리기) → `save`(엔진 옵션), 3번씩 자식 프로세스로. 나누기: 같은 문서에서 앞 5쪽 각각을 원본 바이트에서 새로 읽어 쪽 하나짜리로 저장한 시간.

| 문서 | load | rewrite | prune | sweep | save | 합계 ms | 최대 RSS |
|---|---|---|---|---|---|---|---|
| kostat-lib-000000001921(22,889,810B, 777쪽) #1~3 | 41.7~42.9 | 5.0~5.1 | 0.2 | 8.4~8.6 | 145.0~148.8 | 200.4~204.7 | 213~214MiB |
| 합성 3,000쪽 #1~3 | 56.1~58.6 | 11.2~12.4 | 0.4 | 12.3~12.4 | 347.6~355.2 | 430.2~435.2 | 212~216MiB |
| 합성 100쪽 #1~3 | 3.5~4.0 | 0.6~0.7 | 0.1 | 0.7~0.8 | 3.7~4.4 | 9.1~9.5 | 108~111MiB |

나누기 파일 하나(앞 5쪽): kostat 112.9·88.5·98.9·92.8·97.5ms(최대 RSS 327MiB), 합성 3,000쪽 63.9·42.8·39.4·36.1·37.2ms, 합성 100쪽 5.5·2.9·2.0·1.7·2.0ms.
kostat 쪽0 하나를 지우자 객체 8,688→6,936(1,752개 버림), 결과 22,306,471바이트.

**판단 P8**: 100쪽 문서는 2초 기준의 1/200 수준이라 넘지 않는다. 가장 오래 걸리는 단계는 `save` 다(kostat 약 72%, 합성 3,000쪽 약 81%, 합성 100쪽은 load 와 비슷한 약 42%). 777쪽 나누기는 파일 하나 약 0.1초 × 777 ≈ 75초로 추정되어 진행률 바 + 취소가 필요한 규모다(추정 — 전체 나누기는 돌리지 않았다). "2초를 넘으면 진행 문구 + 취소"는 저장에 충분하다고 본다. 단 **이 수치는 Node 기준**이고 브라우저 웹 워커에서는 재지 않았다(1단계 기록상 워커에서 느려진 적이 있다 — 과제 16이 워커에서 다시 잰다).

---

## 확인하지 못한 것

- ⑧의 시간은 Node 에서만 쟀다. 브라우저 웹 워커·사용자 PC 에서의 시간과 메모리는 재지 않았다.
- ③의 그림 비교는 문서마다 앞 3쪽만, ⑤의 그림 비교는 rich 만 했다. 표본의 3쪽 뒤에서 버리기가 그림을 바꾸는지는 확인하지 못했다.
- ③의 "나눠 쓰는 자원 사전" 사례가 표본에 사실상 1개(lo-GS5204)뿐이라 정리 규칙의 일반성은 rich 와 그 1개로만 확인됐다. 하위 사전만 나눠 쓰는 경우는 표본에 없어 재지 못했다.
- ④에서 PDFKit 이 원본의 살아 있는 칸을 어떻게 다시 그리는지(원본 ↔ (A) 709~1,897화소 차이의 원인)는 확인하지 못했다. macOS 비교는 미리보기 앱 자체가 아니라 같은 틀(CoreGraphics·PDFKit)로 그린 것이다.
- ⑤ (B) 결과의 접근성 트리를 화면 읽기 프로그램으로 확인하지 않았다.
- ⑥ 브라우저 Chrome 의 최대 RSS 는 재지 않았다(③·④·⑤의 PDF.js 비교 Chrome 은 `chrome-stage.mjs` 가 재서 최대 1,205MiB).
- ⑥의 대안(`engine-plain-stream`) 오탐 0 은 필터 없는 내용 스트림이 있는 표본이 1개뿐이라 근거가 얇다.
- 문서 확인: context7(`/cantoo-scribe/pdf-lib`, 2.11.1 색인이 없어 2.11.0 이 나옴)로 `copyPages`·`flatten` 사용법을 봤고, 판단 근거는 모두 설치본 소스(위에 파일:줄)다. pdfjs-dist 는 설치본 타입·워커 소스만 봤다(context7 조회 안 함).

## 실험 파일

`spike/exp2/lib/`: `pdflib.mjs`(저장소 루트의 pdf-lib 를 가리킴 — src 엔진과 모듈 인스턴스를 맞추려고), `rich-pdf.mjs`, `tools.mjs`, `child.mjs`, `page-tree.mjs`, `dest-survey.mjs`, `sweep.mjs`, `prune.mjs`, `residue.mjs`, `struct-prune.mjs`, `pdfjs-stage.mjs`, `mac-render.swift`(`swiftc -O spike/exp2/lib/mac-render.swift -o spike/out/exp2/bin/mac-render` 로 빌드해 쓴다).
`spike/exp2/pre1-page-tree.mjs` … `pre8-save-time.mjs`. 모두 `spike/` 에서 `node exp2/preN-*.mjs` 로 돌린다. 최대 RSS: Node 자식 675MiB(③, kostat-lib-000000011832), Chrome 1,205MiB(③의 PDF.js 비교).
