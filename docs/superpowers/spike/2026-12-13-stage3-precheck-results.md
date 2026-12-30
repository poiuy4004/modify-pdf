# 3단계 사전 실험 결과 (과제 1)

- 날짜: 2026-12-13, 브랜치 `feat/stage3-insert-new`(실험은 커밋 `b7ae730` 의 고정 사본에서 돌렸다 — 같은 작업 트리에서 과제 2 가 `src/core` 를 고치는 중이라).
- 실험 스크립트: `spike/exp3/`(`a-preview-path.mjs`, `b-font-subset.mjs`, `c-wrap.mjs`, `d-highlight.mjs`, `e-concat-balance.mjs`(c 보충), `f-catalog-deps.mjs`(a 보충 — 검토 뒤), `g-coverage.mjs`(글꼴이 덮는 범위 — 검토 뒤), `lib/`). `f`·`g` 는 커밋 `9e04b4d` 의 고정 사본에서 돌렸다. 결과물: `spike/out/exp3/`(커밋하지 않음).
- 앱 코드는 import 해 쓰기만 했다(`src/engine/open.ts`·`rewrite.ts`·`build.ts`·`build-flatten-geom.ts`·`build-resource-graph.ts`, `src/core/doc-state.ts`·`page-ops.ts`). 고치지 않았다.
- 문서 하나(글꼴 후보 하나) = 자식 프로세스 하나(`spike/exp2/lib/child.mjs`, RSS 상한 4GiB), 한 번에 하나씩. 가장 큰 자식 RSS 958MiB.
- 그림: PDF.js 는 Node 의 legacy 빌드 + `@napi-rs/canvas`(앱 `render-page.ts` 와 같은 viewport·transform 규칙, 1배 = 72dpi), poppler 는 `pdftoppm -r 72 -cropbox`.
  `-cropbox` 를 준 까닭: pdftoppm 은 기본으로 MediaBox 를 그려 CropBox 가 다른 쪽(nabo-fid1345 3쪽~: MediaBox 595×842, CropBox 28.35 42.52 566.65 799.48)에서
  화소 자리가 PDF.js 와 어긋났다. 실험 (c) 첫 실행이 그 때문에 18쪽을 "영역 밖 다름"으로 잘못 셌고(다른 화소 441개 = 사각형 21×21 그 자체), `-cropbox` 로 고쳐 전부 다시 돌렸다.
- 화소 비교는 `scripts/verify/raster.mjs` 의 `diffPixels`(채널 하나라도 1 이상 다르면 다름, 문턱 없음), (c) 는 같은 규칙에 영역 마스크를 더한 `lib/region.mjs` 의 `diffOutside`.
- 표본 수(실행 때 셈): `spike/fixtures/pdf/` 20개 + `samples/public/` 58개 = 78개.

## (a) 미리보기 길 — S1

**한 일.** 표본 20개(아래 표 — 쪽 수 1~777, 크기 12KB~22.9MB, 암호 문서 둘 포함)마다 첫 쪽·가운데 쪽에 쪽 가운데 사각형(보이는 영역의 30%·40% 자리, 40%×20%, 채움 + 선, `/ca /CA 0.5` 그래픽 상태 `MPGs0`)을 `q … Q` 로 감싸 덧붙였다(`lib/append.mjs` — `build-flatten.ts appendDraws` 와 같은 규칙: 짝 없는 Q 사본, 열린 BT 닫기, Q 수 맞추기, 쪽 `/Resources` 얕은 사본).
- `copy`: 정규화본(`normalizeDocument`)을 `loadPdf` 로 한 번 파싱해 두고 `PDFDocument.create()` + `copyPages(정규화본, [i])` → 써넣기 → `saveRewrite`.
- `subset`: `subsetState(상태, [그 쪽])` → `rewritePipeline` → 써넣기(`report.rebuilt.kept[0]`) → `saveRewrite`.
- `full`: 전체 상태로 `rewritePipeline` → 두 쪽에 같은 써넣기 → `saveRewrite`. `buildDocument` 에는 써넣기를 끼울 자리가 없어 그 몸통을 직접 불렀다(써넣기 자리는 계획 결정 10 과 같이 다시 짜기 뒤). 암호 다시 걸기는 그림과 무관해 하지 않았다.
- 주의: `rewritePipeline` 뒤에는 `pdf.getPages()` 가 옛 쪽 목록을 준다(`build-pages.ts` 머리 주석) — 써넣기는 `report.rebuilt.kept` 로 쪽을 찾아야 한다(과제 5·6 이 같은 함정을 만난다).
- 시간은 길마다 3번 재어 가운데 값/가장 짧은 값. `copy` 의 시간에는 정규화본 파싱이 들어 있지 않다(워커가 원본마다 한 번 — "정규화본 파싱" 열). 정규화 자체는 화면 표시를 위해 이미 하는 일이다("정규화" 열).
- 20개에 `/Rotate` 가 있는 쪽이 없어서 보충으로 `archives-palgan-20100507.pdf`(144쪽 모두 270°)를 같은 방식으로 돌렸다.

**수치.**

| 표본 | 크기(B) | 쪽 수 | 쪽 | copy 화소 | subset 화소 | copy 가운데/최소(ms) | subset 가운데/최소(ms) | 정규화(ms) | 정규화본 파싱(ms) | 전체 저장(ms) |
|---|---:|---:|---:|---|---|---:|---:|---:|---:|---:|
| en-times.pdf | 31,401 | 1 | 1 | 같음 | 같음 | 0.6 / 0.5 | 2.2 / 1.2 | 7.4 | 0.9 | 3 |
| ko-chrome-pretendard.pdf | 44,101 | 1 | 1 | 같음 | 같음 | 3.2 / 3.1 | 4.4 / 4.3 | 14 | 4.1 | 7.9 |
| ko-nanumgothic-open.pdf | 16,405 | 1 | 1 | 같음 | 같음 | 0.7 / 0.6 | 2.7 / 2.2 | 8.9 | 0.6 | 5.5 |
| ko-nanumgothic-restricted.pdf | 16,404 | 1 | 1 | 같음 | 같음 | 0.6 / 0.5 | 2.9 / 2.3 | 7.3 | 0.7 | 4.1 |
| local-quartz-ko.pdf | 24,843 | 1 | 1 | 같음 | 같음 | 1.2 / 1 | 1.8 / 1.4 | 7 | 1.5 | 3.3 |
| irs-fw9.pdf | 140,815 | 6 | 1 | 같음 | 같음 | 3.3 / 2.9 | 14.3 / 11 | 36.9 | 7 | 22 |
| irs-fw9.pdf | 140,815 | 6 | 4 | 같음 | 같음 | 0.8 / 0.7 | 7.5 / 7.3 | 36.9 | 7 | 22 |
| postech-reg3089.pdf | 219,676 | 36 | 1 | 같음 | 같음 | 3.9 / 3.6 | 12.3 / 12.3 | 18.8 | 4.5 | 17.5 |
| postech-reg3089.pdf | 219,676 | 36 | 19 | 같음 | 같음 | 1.5 / 1.2 | 9.3 / 9.1 | 18.8 | 4.5 | 17.5 |
| cau-grad-2025.pdf | 438,434 | 84 | 1 | 같음 | 같음 | 4 / 2.3 | 18.7 / 18.1 | 27.3 | 3.2 | 28.6 |
| cau-grad-2025.pdf | 438,434 | 84 | 43 | 같음 | 같음 | 1.9 / 1.8 | 13.2 / 11.9 | 27.3 | 3.2 | 28.6 |
| ecma-404-2nd.pdf | 639,695 | 16 | 1 | 같음 | 같음 | 0.7 / 0.7 | 4.7 / 4.5 | 17.4 | 3.4 | 14.1 |
| ecma-404-2nd.pdf | 639,695 | 16 | 9 | 같음 | 같음 | 1.4 / 1.3 | 5.4 / 4 | 17.4 | 3.4 | 14.1 |
| kebhana-notice_1526221.pdf | 1,000,599 | 8 | 1 | 같음 | 같음 | 6.2 / 4.6 | 32.4 / 30.8 | 23.1 | 7.2 | 15.3 |
| kebhana-notice_1526221.pdf | 1,000,599 | 8 | 5 | 같음 | 같음 | 1.4 / 1.3 | 4.8 / 4.1 | 23.1 | 7.2 | 15.3 |
| nabo-fid1345.pdf | 1,129,993 | 120 | 1 | 같음 | 같음 | 0.5 / 0.4 | 4.3 / 4 | 22 | 6 | 11.6 |
| nabo-fid1345.pdf | 1,129,993 | 120 | 61 | 같음 | 같음 | 1.2 / 1.1 | 6.9 / 6.1 | 22 | 6 | 11.6 |
| inha-2013-07.pdf | 1,144,609 | 55 | 1 | 같음 | 같음 | 2.7 / 1.5 | 33.6 / 32.1 | 39.9 | 8.2 | 44.2 |
| inha-2013-07.pdf | 1,144,609 | 55 | 28 | 같음 | 같음 | 8.2 / 6.7 | 78.1 / 77 | 39.9 | 8.2 | 44.2 |
| arxiv-1706.03762.pdf | 2,215,244 | 15 | 1 | 같음 | 같음 | 1.9 / 1.3 | 50.1 / 44.9 | 180.8 | 36.6 | 140.5 |
| arxiv-1706.03762.pdf | 2,215,244 | 15 | 8 | 같음 | 같음 | 2 / 1.5 | 53.8 / 50.2 | 180.8 | 36.6 | 140.5 |
| rfc9110.pdf | 2,858,365 | 194 | 1 | 같음 | 같음 | 1.7 / 1.2 | 113.6 / 98.8 | 338.9 | 90.3 | 284.1 |
| rfc9110.pdf | 2,858,365 | 194 | 98 | 같음 | 같음 | 1 / 0.9 | 86.9 / 75.3 | 338.9 | 90.3 | 284.1 |
| govinfo-FR-1936-03-14.pdf | 3,256,897 | 16 | 1 | 같음 | 같음 | 9.7 / 8.2 | 7.3 / 5.9 | 24.9 | 10.3 | 18 |
| govinfo-FR-1936-03-14.pdf | 3,256,897 | 16 | 9 | 같음 | 같음 | 1.4 / 1.4 | 6.6 / 5.4 | 24.9 | 10.3 | 18 |
| canonical-libreoffice-odf-2025.pdf | 5,364,653 | 57 | 1 | 같음 | 같음 | 2.1 / 1.8 | 111.5 / 110 | 140.7 | 8.7 | 150.3 |
| canonical-libreoffice-odf-2025.pdf | 5,364,653 | 57 | 29 | 같음 | 같음 | 2.2 / 2 | 124.6 / 118.4 | 140.7 | 8.7 | 150.3 |
| samsung-sr-2025-kr.pdf | 10,768,644 | 87 | 1 | 같음 | 같음 | 2 / 0.9 | 41.6 / 39.2 | 136.9 | 42.1 | 100.8 |
| samsung-sr-2025-kr.pdf | 10,768,644 | 87 | 44 | 같음 | 같음 | 14.4 / 12.6 | 37.4 / 36.8 | 136.9 | 42.1 | 100.8 |
| nps-2024-sr-kor.pdf | 13,321,150 | 86 | 1 | 같음 | 같음 | 2.5 / 2.4 | 28.6 / 26.9 | 92.5 | 25.2 | 86.6 |
| nps-2024-sr-kor.pdf | 13,321,150 | 86 | 44 | 같음 | 같음 | 12.3 / 12.2 | 31.1 / 25.3 | 92.5 | 25.2 | 86.6 |
| kostat-lib-000000011832.pdf | 17,794,786 | 312 | 1 | 같음 | 같음 | 1 / 0.9 | 259.3 / 244.2 | 1346.9 | 213.3 | 1048.1 |
| kostat-lib-000000011832.pdf | 17,794,786 | 312 | 157 | 같음 | 같음 | 1.4 / 1.3 | 244.5 / 234.1 | 1346.9 | 213.3 | 1048.1 |
| kostat-lib-000000001921.pdf | 22,889,810 | 777 | 1 | 같음 | 같음 | 0.4 / 0.3 | 54.4 / 53 | 212.3 | 38.7 | 196.9 |
| kostat-lib-000000001921.pdf | 22,889,810 | 777 | 389 | 같음 | 같음 | 0.4 / 0.3 | 48.6 / 42.9 | 212.3 | 38.7 | 196.9 |

보충(회전 270°):

| 표본 | 크기(B) | 쪽 수 | 쪽 | copy 화소 | subset 화소 | copy 가운데/최소(ms) | subset 가운데/최소(ms) | 정규화(ms) | 정규화본 파싱(ms) | 전체 저장(ms) |
|---|---:|---:|---:|---|---|---:|---:|---:|---:|---:|
| archives-palgan-20100507.pdf | 14,727,920 | 144 | 1 | 같음 | 같음 | 1.4 / 1.1 | 11.9 / 11.4 | 45.9 | 12.6 | 36.8 |
| archives-palgan-20100507.pdf | 14,727,920 | 144 | 73 | 같음 | 같음 | 1.2 / 1.1 | 13 / 12 | 45.9 | 12.6 | 36.8 |

- 35쪽 모두 두 길 다 전체 저장의 그 쪽과 PDF.js 화소까지 같다(다른 화소 0).
- 한 번 만드는 시간(가운데 값의 최대): `copy` 14.4ms(samsung-sr 44쪽), `subset` 259.3ms(kostat-lib-000000011832 1쪽, 17.8MB·312쪽).
- 정규화본 준비를 포함하면: `copy` 의 첫 미리보기 = 정규화본 파싱(최대 213.3ms, kostat-lib-000000011832) + 1.4ms. 1MB 안팎 6.0~8.2ms + 0.5~8.2ms, 10MB 안팎 25.2~42.1ms + 2~14.4ms, 23MB(kostat-lib-000000001921) 38.7ms + 0.4ms.
- 300ms 를 넘은 크기: 없음(미리보기 한 번 기준). 가장 가까운 것은 `subset` 의 kostat-lib-000000011832 259.3ms. 정규화 자체(화면 표시용으로 이미 하는 일)는 같은 문서에서 1,346.9ms.

**표본에 없던 것.** 표본 78개를 파싱만 해서 셌다(`node exp3/f-catalog-deps.mjs scan`, 결과 `spike/out/exp3/f/scan.json`):
- 카탈로그 `/OCProperties` 가 있는 문서 0개(꺼진 층 없음). `/AcroForm /NeedAppearances true` 0개. 쪽 `/UserUnit` 0개.
- `/AcroForm` 이 있는 문서는 10개다: archives-palgan-20100507, gimhae-p02552-202601, govinfo-FR-1936-03-14, irs-fw9, kdi-leaflet-kr-2026, nabo-fid1345, nps-2024-sr-kor, samsung-sr-2025-kr, samsungsdi-sr-2025-kr, uscourts-ao240.
- 쪽 `/Annots` 에 위젯이 있는 문서는 6개다(검토자는 7개로 셌다 — 세는 자리가 달랐을 수 있다, 확인하지 못했다). 그 가운데 `/AP` 없는 위젯은 irs-fw9 15개·uscourts-ao240 17개다.
- 그래서 실험 (a) 는 꺼진 층·`/UserUnit`·NeedAppearances 를 한 번도 보지 않았다.

검토자가 보충으로 본 것(검토자가 잰 것 — `task-1-review.md` M1, 나는 다시 돌리지 않았다): (a) 스크립트로 uscourts-ao240 1·2쪽(`/AP` 없는 위젯 17개, AcroForm `/DA`·`/DR`), archives-palgan-20060628 1·9쪽(부모 `/Pages` 에서 `/MediaBox` 를 물려받음), irs-fw9 1·4쪽을 돌렸고, copy·subset 모두 전체 저장과 PDF.js 화소가 같았다. `/UserUnit` 합성 문서도 같았다(아래 (a-2) 에서 직접 다시 잼).

### (a-2) 검토에서 드러난 것 — 카탈로그에 기대는 그림

`copy` 길(`PDFDocument.create()` + `copyPages`)은 쪽 사전과 거기서 닿는 객체만 옮기고 정규화본 **카탈로그**를 옮기지 않는다. 그래서 그림이 카탈로그에 기대는 문서에서 미리보기가 전체 저장과 갈린다. 검토자가 합성 문서로 처음 찾았고(꺼진 층 PDF.js 6,400화소, NeedAppearances 위젯 PDF.js 1,365화소, subset 0), 같은 경우를 `spike/exp3/f-catalog-deps.mjs` 로 직접 다시 쟀다.
합성 문서는 스크립트가 만들어 `spike/out/exp3/f/` 에만 둔다. 200×200 쪽 하나에 검정 60×60 은 늘 보인다. 길 셋은 (a) 와 같고 덧붙이는 써넣기만 뺐다.

| 합성 문서 | 원본 ↔ full | copy ↔ full: PDF.js / poppler | subset ↔ full: PDF.js / poppler | copy 결과 카탈로그 |
|---|---|---|---|---|
| `ocg-off` — `/OC /oc1 BDC` 빨강 80×80 `EMC`, 카탈로그 `/OCProperties /D /OFF [oc1]` | 같음 / 같음 | **6,400 / 6,400**(꺼진 층이 보임, 잉크 3,600 → 10,000) | 0 / 0 | `/Type /Pages` 뿐 |
| `ocg-on` — 같은 층을 켠 상태(대조군) | 같음 / 같음 | 0 / 0 | 0 / 0 | 같음 |
| `ocg-off-userunit2` — `ocg-off` + 쪽 `/UserUnit 2` | 같음 / 같음 | **25,600 / 6,400**(PDF.js 는 400×400 으로 그림, poppler 는 UserUnit 을 보지 않음) | 0 / 0 | 같음 |
| `userunit2` — 층 없이 `/UserUnit 2` | 같음 / 같음 | 0 / 0 | 0 / 0 | 같음 |
| `widget-noap` — `/AP` 없는 글 칸 위젯(값 "Hello 123"), `/DA`·`/DR` 은 카탈로그 `/AcroForm` 에만, NeedAppearances 없음 | 같음 / 같음 | 0 / **349** | 0 / 0 | 같음 |
| `widget-noap-need` — 위 + `/AcroForm /NeedAppearances true` | 같음 / 같음 | **341 / 349** | 0 / 0 | 같음 |
| `widget-local-need` — `/DA`·`/DR` 을 위젯(필드) 자체에, `/AcroForm` 에는 `/Fields`·`/NeedAppearances` 만 | 같음 / 같음 | **341** / 0 | 0 / 0 | 같음 |

- 정규화본 카탈로그에는 `/OCProperties`·`/AcroForm` 이 남아 있고 copy 결과 카탈로그에는 없다(위 표 마지막 열).
- 검토자 수치와의 차이: 꺼진 층 6,400·25,600 은 같다. NeedAppearances 위젯은 검토자 1,365화소, 나는 341화소다. 합성 문서의 글·글자 크기·칸 크기가 달라서다(내 것은 14pt "Hello 123"). 둘 다 "copy 만 값을 못 그린다"는 같은 결론이다.
- 검토에 없던 것:
  - poppler 는 NeedAppearances 가 없어도 `/AP` 없는 위젯의 값을 카탈로그 `/DA`·`/DR` 로 그린다(`widget-noap` 349화소).
  - 반대로 위젯 자체에 `/DA`·`/DR` 이 있으면 poppler 는 copy 에서도 그린다. PDF.js 는 카탈로그의 NeedAppearances 깃발 하나로 갈린다(`widget-local-need`).
  - 표본의 irs-fw9·uscourts-ao240 은 `/AcroForm` 과 `/AP` 없는 위젯을 함께 가진다. 이 두 문서에서 copy 와 전체 저장의 poppler 그림이 갈리는지는 **재지 않았다**(앱 미리보기는 PDF.js 로 그린다 — (a) 의 PDF.js 비교는 irs-fw9 에서 같았다).

**결정 S1 = `copy`, 단 정규화본 카탈로그에 `/OCProperties` 또는 `/AcroForm` 이 있는 원본은 `subset`(저장 경로 그대로)으로 만든다**(2026-12-13 조정자 판정).
- 근거 하나: 결정 규칙 "둘 다 화소가 같으면 시간이 짧은 길" — 표본 35쪽 모두 두 길이 같고, 34쪽에서 `copy` 가 더 짧다(govinfo-FR-1936-03-14 1쪽만 가운데 값 9.7 대 7.3ms 로 `subset` 이 짧았다. 가장 큰 차이 kostat-lib-000000011832 1.4 대 244.5ms).
- 근거 둘: 결정 규칙 "한쪽만 같으면 그 길" — 위 (a-2) 의 합성 문서에서는 `subset` 만 전체 저장과 같다.
- 표본에서 `/AcroForm` 이 있는 10개 가운데 (a) 에서 잰 6개의 `subset` 시간(가운데 값)은 최대 41.6ms 다(samsung-sr 1쪽). 300ms 안이다.

**바꾸는 뒤 과제.** 과제 6 의 `src/engine/page-preview.ts`:
- 기본: 워커가 원본마다 정규화본을 한 번 파싱해(`loadPdf`) 들고 있다가 `PDFDocument.create()` + `copyPages(정규화본, [쪽])` 에 개체를 써넣고 `saveRewrite`.
- 정규화본 카탈로그에 `/OCProperties` 또는 `/AcroForm` 이 있으면 그 원본의 미리보기는 `subsetState` → `rewritePipeline` → 써넣기 → `saveRewrite`(아래 "뒤 과제에 미치는 영향" (나)). 더한 회전은 0(쪽의 원래 `/Rotate` 는 복사된 쪽에 남는다 — 보충 표본에서 확인). 끼워 넣은 쪽·빈 쪽의 미리보기는 이 실험에 없다(정규화본이 없는 원본·빈 쪽은 과제 6 이 정할 일 — 확인하지 못했다). 과제 19 가 성능을 다시 잰다.

## (b) 부분 글꼴 — S2

**한 일.** 글꼴 후보마다 같은 글 — KS X 1001 한글 2,350자(EUC-KR 0xB0A1–0xC8FE 를 `TextDecoder("euc-kr")` 로 풀어 만든다, 한 줄 50자 47줄), 라틴 `A–Z`·`a–z`·`0–9` 세 줄, 기호 `.,;:!?'"()[]{}<>-–—…·“”‘’%&@#*/\+=~₩€` 한 줄 — 을 12pt 로 `embedFont(바이트, { subset: true, customName })` 와 `subset: false` 로 넣은 한 쪽 PDF 를 만들었다.
`customName` 은 계획 결정 8 의 `${TAG}+${PostScript 이름}`. 글꼴에 없는 글자는 찍지 않고 따로 셌다(앱은 그 글자를 `sans-400` 으로 찍는다 — 결정 7. 처음 실행에서 없는 글자를 함께 찍었더니 나눔펜글씨의 기호 줄에서만 부분/통째가 갈렸다: `.notdef` 처리 차이로 PDF.js 411화소, `pdftotext` 가 부분에서는 그 글자를 빼고 통째에서는 다른 글자로 냈다. 없는 글자를 뺀 실행이 아래 수치다).
잰 것: PDF.js 1배·2배와 poppler 72·144dpi 그림이 부분/통째 사이에 화소까지 같은가, `pdftotext -enc UTF-8` 글이 넣은 글과 같은가(공백·줄바꿈을 한 칸으로 정리한 뒤 비교), 파일 크기, 넣은 글꼴 프로그램(다시 풀어 fontkit 으로 PostScript 이름·`gvar` 확인), 글꼴 정보.
실험용 fontkit 은 `spike/node_modules/@cantoo/fontkit` 2.0.12(이미 설치돼 있었다 — 제품 `package.json` 에는 넣지 않았다).

**받은 파일과 출처(받은 날 2026-12-13, curl 기본 User-Agent, 저장소 밖 빈 임시 폴더).**

| 파일 | 출처(공식 배포처) | 바이트 | sha256 |
|---|---|---:|---|
| `NotoSansKR[wght].ttf`(가변) | `github.com/google/fonts` `ofl/notosanskr/` (main) | 10,414,588 | `194018e6b2b293a7964f037b25c0249ce1418bc9ab3c971060a03aa57861e252` |
| `NotoSerifKR[wght].ttf`(가변) | `github.com/google/fonts` `ofl/notoserifkr/` (main) | 23,795,420 | `11f8d5de6f1b79195efba3828aaa2ec95c1178f5ae976fb23c8d53250a9938f3` |
| `NanumPenScript-Regular.ttf`(정적 TrueType) | `github.com/google/fonts` `ofl/nanumpenscript/` (main, 파일 마지막 변경 커밋 `16680f8688`) | 3,201,664 | `6f0d1ab29c7894010dc88831fb7a0a51edb79136e450344183de5b1a8b52bd43` |
| `NotoSansKR-Regular.otf`(정적 OTF/CFF) | `github.com/notofonts/noto-cjk` `Sans/SubsetOTF/KR/` (main, 마지막 변경 `165c01b46e`) | 4,644,748 | `69975a0ac8472717870aefeab0a4d52739308d90856b9955313b2ad5e0148d68` |
| `NotoSansKR-Bold.otf`(정적 OTF/CFF) | 같은 곳 | 4,816,044 | `5a6ceb287ed2fc6cfc6213144ebea68cbd94b20fc9eb873d8486493bf02d9bda` |
| `NotoSerifKR-Regular.otf`(정적 OTF/CFF) | `github.com/notofonts/noto-cjk` `Serif/SubsetOTF/KR/` (main, 마지막 변경 `9b0f1436e4`) | 7,669,020 | `5ea012e15cb7eacc1f680aee1703f3b164791b1443ea3e52b65080cca5d179cf` |
| `NotoSerifKR-Bold.otf`(정적 OTF/CFF) | 같은 곳 | 7,910,236 | `263408609ef416d597718ea91055379867d3e7086fa32f049996995d4e715e55` |

**정적 TrueType 판이 공식 배포처에 없다(Noto Sans KR·Noto Serif KR).** 확인한 곳(GitHub API 목록): `google/fonts` `ofl/notosanskr`·`ofl/notoserifkr`(가변 `[wght].ttf` 하나씩뿐, 2022 년 전의 판은 정적 **OTF** 였다 — 커밋 `e69986d378` 의 `ofl/notosanskr`), `notofonts/noto-cjk`(옛 `googlefonts/noto-cjk` 가 옮겨 간 곳)의 `Sans`·`Serif` 아래 `OTF`·`SubsetOTF`(정적 OTF/CFF), `OTC`, `Variable/TTF`·`Variable/OTF`(가변), `google-fonts/`(가변 `[wght].ttf`), 릴리스 자산(Sans2.004·Serif2.001~2.003 — OTF·OTC·가변 zip). 나눔펜글씨만 정적 TrueType 이 있다.
그래서 지시대로 가변 글꼴을 시험했다.

**수치.**

| 후보 | 파일 | postscriptName | 판(version) | unitsPerEm | ascent | descent | 없는 글자 | create(ms) | 첫 쓰임(ms) |
|---|---|---|---|---:|---:|---:|---|---:|---:|
| gf-sans-vf-default | gf-NotoSansKR-wght.ttf | NotoSansKR-Thin | Version 2.004-H2;hotconv 1.0.118;makeotfexe 2.5.65603 | 1000 | 1160 | -288 | 0  | 0.1 | 6 |
| gf-sans-vf-Regular | gf-NotoSansKR-wght.ttf | NotoSansKR-Thin | Version 2.004-H2;hotconv 1.0.118;makeotfexe 2.5.65603 | 1000 | 1160 | -288 | 0  | 0.1 | 6.1 |
| gf-sans-vf-Bold | gf-NotoSansKR-wght.ttf | NotoSansKR-Thin | Version 2.004-H2;hotconv 1.0.118;makeotfexe 2.5.65603 | 1000 | 1160 | -288 | 0  | 0.1 | 5.8 |
| gf-serif-vf-default | gf-NotoSerifKR-wght.ttf | NotoSerifKR-ExtraLight | Version 2.003-H1;hotconv 1.1.1;makeotfexe 2.6.0 | 1000 | 1151 | -286 | 0  | 0.1 | 7 |
| gf-serif-vf-Regular | gf-NotoSerifKR-wght.ttf | NotoSerifKR-ExtraLight | Version 2.003-H1;hotconv 1.1.1;makeotfexe 2.6.0 | 1000 | 1151 | -286 | 0  | 0.1 | 7 |
| gf-serif-vf-Bold | gf-NotoSerifKR-wght.ttf | NotoSerifKR-ExtraLight | Version 2.003-H1;hotconv 1.1.1;makeotfexe 2.6.0 | 1000 | 1151 | -286 | 0  | 0.1 | 7.6 |
| gf-pen-400 | gf-NanumPenScript-Regular.ttf | NanumPen-Regular | Version 1.10 | 1000 | 800 | -200 | 5 –—…·€ | 0.1 | 1.2 |
| nc-sans-400-otf | nc-Sans_SubsetOTF_KR_NotoSansKR-Regular.otf | NotoSansKR-Regular | Version 2.004;hotconv 1.0.118;makeotfexe 2.5.65603 | 1000 | 1160 | -288 | 0  | 0.1 | 16.1 |
| nc-sans-700-otf | nc-Sans_SubsetOTF_KR_NotoSansKR-Bold.otf | NotoSansKR-Bold | Version 2.004;hotconv 1.0.118;makeotfexe 2.5.65603 | 1000 | 1160 | -288 | 0  | 0.1 | 16.1 |
| nc-serif-400-otf | nc-Serif_SubsetOTF_KR_NotoSerifKR-Regular.otf | NotoSerifKR-Regular | Version 2.003;hotconv 1.1.1;makeotfexe 2.6.0 | 1000 | 1151 | -286 | 0  | 0.1 | 67.2 |
| nc-serif-700-otf | nc-Serif_SubsetOTF_KR_NotoSerifKR-Bold.otf | NotoSerifKR-Bold | Version 2.003;hotconv 1.1.1;makeotfexe 2.6.0 | 1000 | 1151 | -286 | 0  | 0.1 | 24.9 |

| 후보 | 부분: PDF 바이트 / 글꼴 프로그램(키) | 통째: PDF 바이트 / 글꼴 프로그램(키) | 넣은 프로그램의 PS 이름(통째) | 글(pdftotext) 부분/통째 | PDF.js 1배·2배 | poppler 72·144 | 잉크 PDF.js 1배(통째) |
|---|---|---|---|---|---|---|---:|
| gf-sans-vf-default | 195,701 / 411,236 (FontFile2) | 5,591,402 / 10,414,588 (FontFile2) | NotoSansKR-Thin | 같음 / 같음 | 같음 · 같음 | 같음 · 같음 | 134,575 |
| gf-sans-vf-Regular | 실패: First argument to DataView constructor must be an ArrayBuffer | 5,598,219 / 10,414,588 (FontFile2) | NotoSansKR-Thin | - / 같음 | - | - | 134,565 |
| gf-sans-vf-Bold | 실패: First argument to DataView constructor must be an ArrayBuffer | 5,597,997 / 10,414,588 (FontFile2) | NotoSansKR-Thin | - / 같음 | - | - | 134,560 |
| gf-serif-vf-default | 411,021 / 1,364,889 (FontFile2) | 9,855,522 / 23,795,420 (FontFile2) | NotoSerifKR-ExtraLight | 같음 / 같음 | 같음 · 같음 | 같음 · 같음 | 161,518 |
| gf-serif-vf-Regular | 실패: First argument to DataView constructor must be an ArrayBuffer | 9,862,301 / 23,795,420 (FontFile2) | NotoSerifKR-ExtraLight | - / 같음 | - | - | 161,526 |
| gf-serif-vf-Bold | 실패: First argument to DataView constructor must be an ArrayBuffer | 9,862,252 / 23,795,420 (FontFile2) | NotoSerifKR-ExtraLight | - / 같음 | - | - | 161,520 |
| gf-pen-400 | 881,872 / 1,725,014 (FontFile2) | 1,416,428 / 3,201,664 (FontFile2) | NanumPen-Regular | 같음 / 같음 | 같음 · 같음 | 같음 · 같음 | 110,818 |
| nc-sans-400-otf | 308,642 / 359,389 (FontFile3) | 3,953,882 / 4,644,748 (FontFile2) | NotoSansKR-Regular | 같음 / 같음 | 같음 · 같음 | 같음 · 같음 | 177,478 |
| nc-sans-700-otf | 319,551 / 372,192 (FontFile3) | 4,104,895 / 4,816,044 (FontFile2) | NotoSansKR-Bold | 같음 / 같음 | 같음 · 같음 | 같음 · 같음 | 218,076 |
| nc-serif-400-otf | 658,603 / 864,809 (FontFile3) | 6,082,289 / 7,669,020 (FontFile2) | NotoSerifKR-Regular | 같음 / 같음 | 같음 · 같음 | 같음 · 같음 | 175,109 |
| nc-serif-700-otf | 669,773 / 868,636 (FontFile3) | 6,365,378 / 7,910,236 (FontFile2) | NotoSerifKR-Bold | 같음 / 같음 | 같음 · 같음 | 같음 · 같음 | 202,491 |

- 가변 글꼴의 **기본 인스턴스는 가장 가는 굵기**다: fvar `wght` 기본값 Sans 100(PostScript 이름 `NotoSansKR-Thin`), Serif 200(`NotoSerifKR-ExtraLight`). 이름 붙은 인스턴스는 Thin…Black(Serif 는 ExtraLight…Black).
- `subset: true` + 기본 인스턴스: 부분/통째 화소·글이 같지만 넣은 것은 Thin/ExtraLight 다(잉크 134,575 — 정적 Regular OTF 177,478, Bold 218,076).
- 보통·굵게를 고를 수단은 `embedFont` 의 `postscriptName` 하나뿐이고(설치본 `api/PDFDocument.ts` — `subset`·`customName`·`features`·`postscriptName`), 단일 글꼴에서는 fontkit `getVariation(namedVariations[이름])` 이 된다(1단계 결과의 오류와 같은 길). 이름 붙은 인스턴스 `"Regular"`·`"Bold"` 를 주면:
  - `subset: true` → fontkit 부분 글꼴 만들기가 `First argument to DataView constructor must be an ArrayBuffer` 로 실패(Sans·Serif 모두).
  - `subset: false` → pdf-lib 가 **원래 가변 파일 바이트 그대로**를 `FontFile2` 에 넣는다(10.4MB/23.8MB, `gvar` 그대로, 넣은 프로그램의 PostScript 이름 Thin/ExtraLight). PDF.js·poppler 는 기본 인스턴스로 그려 잉크가 기본과 같다(Regular 134,565·Bold 134,560 대 기본 134,575). 보통·굵게가 되지 않는다.
- **판정: 가변 글꼴로는 보통·굵게를 맞게 넣지 못한다** → 지시대로 멈추고 대안을 보고했고, 조정자가 대안 A 로 확정했다(아래).
- 대안 A(공식 배포처의 정적 OTF/CFF, `notofonts/noto-cjk` `SubsetOTF/KR`) 네 개는 모두 부분/통째 화소(PDF.js 1·2배, poppler 72·144dpi)와 `pdftotext` 글이 같다. 부분 글꼴은 `FontFile3`(`/CIDFontType0C`)로 맞게 들어간다.
  단 `subset: false`(통째)는 OTF 파일 전체를 `FontFile2`(`/CIDFontType2`)에 넣는다 — `@cantoo/fontkit` 의 글꼴 객체에 `cff` 속성이 없어(설치본 `dist/index.d.ts` 의 `Font` 에 없음, 실행으로 `font.cff` 가 거짓) pdf-lib `CustomFontEmbedder.isCFF()` 가 거짓이 되기 때문이다. PDF 규격상 `FontFile2` 는 TrueType 이어야 하므로 이 조합의 통째 넣기는 규격 밖이다(PDF.js·poppler 는 그려 주었다). 부분 글꼴만 쓰면 문제없다.
  **OTF 의 통째 넣기는 규격 밖이라 기준이 될 수 없다.** 위 "부분 = 통째"는 같은 pdf-lib 길의 두 결과끼리 맞춰 본 것이라, OTF 네 개에서는 부분 글꼴이 맞다는 독립 근거가 되지 못한다. 그 독립 근거는 검토자가 더한 대조다(검토자가 잰 것 — `task-1-review.md` M2, 나는 다시 돌리지 않았다):
  - 부분 PDF 넷(sans-400·sans-700·serif-400·serif-700)의 `/W` 2,449 항목 전부가 원래 글꼴의 advanceWidth(×1000/unitsPerEm)와 ±1 안에서 같다.
  - `/ToUnicode` 2,449 항목이 서로 다른 글자 2,449개로 빠짐없이 대응한다. 나눔펜은 2,444 항목(없는 5자 제외)으로 같다.
  - 글꼴 프로그램은 `FontFile3 /Subtype /CIDFontType0C`, 자손 글꼴은 `/CIDFontType0` 이다.
  - `pdftotext` 출력은 줄 안 공백 없이 2,449자이고, KS X 1001 한글 순서 그대로다(공백 정리가 차이를 가리지 않았다).
  - 덧붙여 OTF 부분 글꼴의 자손 사전에는 쓸모없는 `/CIDToGIDMap /Identity` 가 있다. CIDFontType2 전용 키라 CIDFontType0 에서는 무시되어 해는 없지만, 과제 7 시험이 이 키를 기대값으로 굳히지 않게 한다.
- 위 표의 "없는 글자" 열은 이 실험이 찍은 2,449자 기준이다. 글꼴이 덮는 범위 전체(라틴 확장·KS X 1001 기호·한자·이모지 등)는 `docs/fonts.md` 의 "덮는 범위"(`spike/exp3/g-coverage.mjs`)에 있다.
- 나눔펜글씨(정적 TrueType): 부분/통째 화소·글이 같다. 없는 글자 5자 `–—…·€`(앱에서는 `sans-400` 으로 찍힌다). PDF 크기 부분 881,872B / 통째 1,416,428B.
- 글꼴 정보(fontkit 실행으로 확인, `dist/index.d.ts` 의 `Font` 에도 있음): `postscriptName`·`unitsPerEm`(모두 1000)·`ascent`·`descent`·`hasGlyphForCodePoint`(함수) 모두 있다. `version` 은 `name` 표 판 문자열(위 표). `fontkit.create` 는 표를 늦게 읽어 0.1ms 안팎이고, 새로 연 글꼴로 한글 50자 `layout` 까지 하는 첫 쓰임은 1.2~67.2ms(세 번의 가운데 값; Serif OTF Regular 67.2ms 는 한 번만 튄 값일 수 있다 — 같은 크기의 Bold 24.9ms).
- 라이선스: 세 배포물 모두 SIL OFL 1.1 원문을 읽어 확인했다. google/fonts 의 `OFL.txt` 는 저작권 줄을 담는다(Noto Sans KR: "Copyright 2014-2021 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'", 나눔: "Copyright (c) 2010, NHN Corporation … with Reserved Font Name Nanum, … NanumPen, Naver NanumPen."). noto-cjk 의 `LICENSE` 는 OFL 본문만 있고 저작권 줄이 없다(저작권은 글꼴 `name` 표에 있다 — OFL 조건 2 의 "copyright notice" 를 함께 두려면 google/fonts 의 `OFL.txt` 를 쓰는 편이 낫다). 예약 이름('Source'·'Nanum…' — `NanumPen-Regular` 는 "NanumPen" 을 담는다): 문서에 글꼴을 넣는 것은 OFL 이 허용하는 쓰임이고, 부분 글꼴의 `/BaseFont` 에 원래 이름을 두는 것은 조정자 판정(2026-12-13)으로 유지한다. 법률 판단은 아니다 — 공개 배포 전에 사용자가 확인할 항목이다(`docs/fonts.md` 와 같은 문장).

**결정 S2 = 대안 A 로 확정(2026-12-13 조정자 판정): 다섯 모두 부분 글꼴(`subset: true`).** Noto 네 개는 `notofonts/noto-cjk` `SubsetOTF/KR` 의 정적 OTF/CFF, 나눔펜글씨는 `google/fonts` 의 정적 TrueType. 결정 규칙 "화소·글이 같은 글꼴은 부분 글꼴" — 다섯 모두 부분/통째 화소·글이 같다. 통째 넣기는 OTF 에서 규격 밖이므로 쓰지 않는다. 보유 파일·라이선스는 `docs/fonts.md`. 판정 전에 보고한 선택지(기록으로 남긴다):
- **A. 정적 OTF/CFF(`notofonts/noto-cjk` `SubsetOTF/KR`)를 쓴다** — 시험한 결과 부분 글꼴 화소·글 같음. 다섯 개 합계 28,241,712B(4,644,748 + 4,816,044 + 7,669,020 + 7,910,236 + 3,201,664). 이름은 `.otf` 가 된다(계획 결정 24·과제 15 의 `.ttf` 가정 변경). `subset` 은 다섯 모두 `true`(통째 넣기는 위 FontFile2 문제 때문에 쓰지 않는다). 판은 Sans 2.004, Serif 2.003.
- **B. 가변 TrueType 을 쓴다** — 보통·굵게를 넣지 못하므로(위) 쓸 수 없다. 받은 파일 크기 10.4MB/23.8MB 이고 굵게 판도 같은 파일이다.
- **C. 공식이지만 지시 목록 밖의 배포처** — Google Fonts 웹(fonts.google.com 의 내려받기 zip 의 `static/`, 또는 Google Fonts API 가 주는 정적 인스턴스)은 정적 TrueType 을 준다고 알려져 있으나, 지시한 출처(`google/fonts` 저장소·notofonts·네이버)가 아니어서 **받지도 시험하지도 않았다**.

**바꾸는 뒤 과제.** 과제 7 의 `embedFont` 선택지(`subset: true` 만, `customName` 결정 8 그대로 — 실행마다 같은 `/BaseFont` 를 확인: `/MPSNSR+NotoSansKR-Regular` 등), `src/app/font-manifest.ts` 의 `subset` 값(다섯 모두 `true`)과 파일 이름·확장자(아래 "뒤 과제에 미치는 영향"). 가변 글꼴에 `postscriptName` 을 주지 않는다(1단계 결과 7 과 같다).

## (c) 감싸기 — S3

**한 일.** 표본 78개의 모든 쪽(20쪽을 넘으면 처음 20쪽 — 651쪽)에 쪽 오른쪽 아래 구석(보이는 영역 기준, 돌리기 전) 20×20 사각형(빨강 채움·파랑 선 1pt)을 감싸 덧붙이고(전체 상태 `rewritePipeline` → 쪽마다 `appendWrapped` → `saveRewrite`), 같은 문서의 고치지 않은 저장(정규화본)과 비교했다. 영역 = 사각형을 PDF.js viewport 로 옮긴 화소 상자 + 여백 2px(poppler 는 그림 크기 비율로 옮기고 여백 1px 더).

**수치.**

| 항목 | 값 |
|---|---:|
| 표본 / 본 쪽 | 78 / 651 |
| 감싼 쪽(`contentBalance` 가 null 이 아닌 쪽) | 649 |
| `contentBalance` 가 null 인 쪽 | 2 (foreigninvestment-au-kor.pdf 1쪽, nyc-tlc-covid-testing-korean.pdf 1쪽) |
| 영역 밖 화소가 다른 쪽 — PDF.js | 0 |
| 영역 밖 화소가 다른 쪽 — poppler | 0 |
| 그림 크기가 달라진 쪽 / 그리기 오류 | 0 / 0 |
| 감싼 쪽 가운데 영역 안이 달라진 쪽(사각형이 보임, 두 뷰어 모두) | 649 |
| 짝 없는 `Q` 사본을 만든 스트림 | 0 |
| 내용 스트림이 여럿인 쪽 | 20 |
| 쪽 회전 | 0°, 270°(archives-palgan-20100507) |

- null 인 두 쪽의 원인(조사함): 두 쪽 모두 내용 스트림 8개로 나뉜 Microsoft Word 계열 태그 문서인데, **스트림 경계가 토큰 한가운데**에 있다(foreigninvestment 5번째 스트림이 `/Span <</MCID ` 로 끝나고 6번째가 `181 >>BDC` 로 시작, nyc-tlc 3번째 스트림도 같은 꼴). `contentBalance` 가 스트림을 하나씩 읽어 `닫히지 않은 사전` 문법 오류 → null. ISO 32000 은 스트림 경계를 토큰 경계로 제한하므로 규격 밖 파일이지만, 뷰어는 스트림을 이어 붙여 읽어 정상으로 보인다.
- 짝 없는 `Q` 경로는 표본에서 한 번도 걸리지 않았다(그 경로는 2단계 굳히기의 기존 시험이 지킨다 — 이 실험으로는 확인하지 못했다).
- 표본에 없던 것(검토자가 원본 쪽 651쪽을 훑어 센 것 — `task-1-review.md` M5, 나는 다시 세지 않았다): 깊이 0 에서 자르기(`W n`)를 남기는 쪽 0, 끝에 열린 `BT` 가 남는 쪽 0. 그래서 감싸기가 이 두 상태를 막는 경로는 표본으로 보이지 않았다(2단계 시험이 지키는 경로).
- 표본에 있던 것(같은 검토자 훑기): 깊이 0 에 `cm` 을 남기는 쪽 31, 색 344, `gs` 166. 감싸기가 이 상태를 막았다는 것은 영역 **안** 차이 화소 수로 확인된다. 649쪽 모두 PDF.js 440/441, poppler 400/420/441 로 21×21 사각형 넓이 그 자체였다. 엉뚱한 자리나 크기였다면 다른 수가 나온다(검토자가 `spike/out/exp3/c/results.json` 에서 셈).

**결정 S3 = 감싸기 규칙 그대로.** 결정 규칙 "영역 밖 화소가 다른 쪽이 0 이면 그대로" — 649쪽 모두 0.
함께 적는다: null 두 쪽은 계획 결정 12 에 따라 그 쪽에 개체를 넣으면 `content-unwrappable` 로 멈춘다(78개 중 2개 문서의 첫 쪽). 과제 5 가 고려할 수 있는 개선(규칙 변경은 아님 — 조정자 판단): 균형을 셀 때 스트림을 공백으로 이어 붙인 한 내용으로 읽으면(뷰어와 같은 해석) 이 두 쪽도 감쌀 수 있다. 그때 짝 없는 `Q` 의 자리를 스트림별로 되돌려 매기는 일이 더 필요하다.

**바꾸는 뒤 과제.** 과제 5 의 감싸기 규칙(`page-append.ts` 로 옮기는 `appendDraws` 의 규칙): 바꿀 필요 없음. `rewritePipeline` 뒤 쪽 찾기는 `report.rebuilt.kept`(위 (a) 주의).

## (d) 형광펜 모양 — S4

**한 일.** `fixture/ko-nanumgothic.pdf` 1쪽(다시 쓰기 상태)의 첫 글자 줄("계약 기간은 3일 이내로 한다.", PDF.js 글자 조각의 자리에서 아래 0.25h·위 1.0h)에 `/Highlight` 주석(`/QuadPoints`, `/C [1 1 0]`, `/F 4`, `/AP /N`)을 넣었다. 모양 스트림 = `/MPAg0 gs 1 1 0 rg … re f`, 그래픽 상태 `/BM /Multiply`, `/ca`·`/CA` 0.3·0.5·1.0. 대조군 `/BM /Normal` 0.5·1.0(곱하기를 따르지 않는 뷰어의 모습 — 판정 방법 확인용).
잰 것(주석 영역 화소 상자를 1px 줄인 안쪽): 주석 없는 그림에서 밝기((R+G+B)/3) < 64 인 글자 화소(PDF.js 55개, poppler 42개)의 주석 있는 그림에서의 밝기 평균·최댓값, 밝기 ≥ 250 인 바탕 화소의 RGB 평균. 두 뷰어 모두 주석을 `Highlight` 로 읽었다.

**수치.**

| 경우 | PDF.js 글자 밝기 평균(최대) | PDF.js 바탕 RGB | poppler 글자 밝기 평균(최대) | poppler 바탕 RGB |
|---|---|---|---|---|
| 주석 없음(기준) | 55.5 | — | 48.3 | — |
| Multiply 0.3 | 49.9 (56.7) | 254.9, 254.9, 182.6 | 43.2 (56) | 254.9, 254.9, 180.4 |
| Multiply 0.5 | 46.1 (52.3) | 254.9, 254.9, 134.7 | 39.6 (52.3) | 254.9, 254.9, 131 |
| Multiply 1.0 | 37 (42) | 254.9, 254.9, 15.4 | 32.2 (42) | 254.9, 254.9, 7.9 |
| Normal 0.5(대조) | 112.7 (116.3) | 255, 255, 134.7 | 108.8 (115.7) | 255, 255, 131 |
| Normal 1.0(대조) | 170 (170) | 255, 255, 15.4 | 170 (170) | 255, 255, 7.9 |

- 두 뷰어 모두 곱하기 섞기를 따른다: Multiply 1.0 에서 글자 화소가 기준보다 어둡게 남고(37/32.2 — 회색 가장자리 화소의 파랑 성분이 곱해져 줄어든 것), Normal 1.0 에서는 글자가 노랑에 덮인다(170 = (255+255+0)/3).
- 바탕은 `/ca` 대로 노랑이 칠해진다(파랑 성분 255×(1−α) 근처).

**결정 S4 = `HIGHLIGHT_ALPHA` 0.5.** 결정 규칙: 두 뷰어 모두 곱하기 섞기를 따르므로 `/ca` 0.5(섞기를 모르는 뷰어를 위한 값). 0.5 에서 글자 화소 밝기 46.1(PDF.js)·39.6(poppler) ≤ 96 이라 0.4 로 낮추지 않는다.
참고: 섞기를 모르는 뷰어의 모습(대조 Normal 0.5)에서는 글자 밝기가 112.7/108.8 로 96 을 넘는다 — 그런 뷰어에서는 글자가 흐려 보일 수 있다. Chrome 내장 뷰어·macOS 미리보기·Acrobat 은 이 실험에서 보지 않았다(사람 확인 — 스펙 7.1-3).

**바꾸는 뒤 과제.** 과제 8 의 `HIGHLIGHT_ALPHA = 0.5`, 모양 스트림 그래픽 상태 `/BM /Multiply /ca 0.5 /CA 0.5`(이름 `MPAg…`).

## 결정 요약

| 결정 | 값 | 근거 수치 | 바꾸는 과제 |
|---|---|---|---|
| S1 미리보기 길 | `copy`, 단 정규화본 카탈로그에 `/OCProperties` 또는 `/AcroForm` 이 있는 원본은 `subset` | 표본 35쪽(+회전 보충 2쪽)은 모두 두 길 화소 같음, 가운데 값 최대 `copy` 14.4ms 대 `subset` 259.3ms. 정규화본 파싱(원본마다 한 번) 최대 213.3ms. 합성 문서(a-2): 꺼진 층 copy 6,400화소·NeedAppearances 위젯 copy 341화소(PDF.js) 다름, subset 0 | 과제 6 `page-preview.ts` |
| S2 부분 글꼴 | 다섯 모두 부분 글꼴(`subset: true` 만). Noto 네 개는 정적 OTF/CFF(대안 A, 조정자 확정), 나눔펜글씨는 TTF. 합계 28,241,712B | 다섯 모두 부분/통째 화소(PDF.js 1·2배, poppler 72·144dpi)·글 같음. 가변 판은 보통·굵게 불가(잉크 134,565 대 정적 Regular 177,478) | 과제 7 `embedFont`, `font-manifest.ts` 의 `subset`·확장자 |
| S3 감싸기 | 그대로 | 649쪽 영역 밖 다름 0(PDF.js·poppler), null 2쪽(스트림 경계가 토큰 중간), 짝 없는 Q 사본 0 | 과제 5 감싸기 규칙(바꿀 것 없음) |
| S4 형광펜 | `HIGHLIGHT_ALPHA` 0.5 | 두 뷰어 모두 Multiply 를 따름, 0.5 에서 글자 밝기 46.1·39.6 ≤ 96 | 과제 8 |

## 뒤 과제에 미치는 영향

**(가) 글꼴 형식.** 과제 7·15·18 의 파일 이름·확장자·형식 가정이 바뀐다: Noto 네 개는 `.otf`(OpenType/CFF, CID 글꼴), 나눔펜글씨만 `.ttf`. 최종 파일 이름: `noto-sans-kr-400.69975a0a.otf`, `noto-sans-kr-700.5a6ceb28.otf`, `noto-serif-kr-400.5ea012e1.otf`, `noto-serif-kr-700.26340860.otf`, `nanum-pen-script-400.6f0d1ab2.ttf`. 엔진은 `embedFont(…, { subset: true, customName })` 만 쓴다(`subset: false` 는 OTF 를 `FontFile2` 에 넣는 규격 밖 결과). 화면의 `FontFace` 등록을 OTF 바이트로 하는 것은 **확인하지 못했다**(이 과제는 브라우저를 쓰지 않았다 — 과제 15 가 확인한다). 과제 18 의 고지에는 `public/fonts/OFL-*.txt` 셋과 `docs/fonts.md` 의 저작권 표를 쓴다. 과제 18 의 `/fonts/*` 캐시 헤더는 확장자와 무관하다.

**(나) 미리보기 길.** S1 = `copy`, 단 정규화본 카탈로그에 `/OCProperties` 또는 `/AcroForm` 이 있는 원본은 `subset`. 카탈로그 수준 상태(층·양식)는 copy 가 옮기지 않는다((a-2)).
- 과제 6 은 (a-2) 의 두 합성 문서를 시험에 넣어 "미리보기 쪽 그림 = 전체 저장 그 쪽 그림"을 확인한다:
  - 꺼진 층: `ocg-off` — `/OCProperties /D /OFF`.
  - NeedAppearances 위젯: `widget-noap-need` — `/AP` 없는 글 칸, `/AcroForm /DA·/DR·/NeedAppearances true`.
  - 만드는 법은 `spike/exp3/f-catalog-deps.mjs` 의 `makeDoc`.
- **카탈로그의 그 밖의 항목 가운데 그림에 영향을 줄 수 있는 것.** 확인한 것과 추정을 나눈다.
  - 확인한 것 — `copyPages` 가 옮기는 범위. 설치본 `@cantoo/pdf-lib` 2.11.1 `src/core/PDFObjectCopier.ts` 와 `src/api/PDFDocument.ts` `copyPages` 를 읽었다.
    - 쪽 사전을 복제하고, 상속 항목(`PDFPageLeaf.InheritableEntries`: `/Resources`·`/MediaBox`·`/CropBox`·`/Rotate`)을 쪽에 채운 뒤 `/Parent` 만 지운다.
    - 쪽에서 닿는 간접 객체는 모두 재귀로 옮긴다. 위젯의 `/Parent` 필드 사슬(필드의 `/DA`·`/DR`·`/V`·`/FT`)도 따라온다 — `widget-local-need` 에서 poppler 가 copy 로도 그린 것이 이 때문이다.
    - 주석 `/P` 가 가리키는 원래 쪽도 따라오는데, 그 쪽은 쪽 트리에 없는 사본으로 남는다(그림과는 무관 — 크기만 늘 수 있다).
    - 카탈로그와 트레일러는 옮기지 않는다. 새 문서 카탈로그는 `/Type`·`/Pages` 뿐이다(f 실행으로 확인).
  - 확인한 것 — PDF.js 6.5.438(설치본 `legacy/build/pdf.worker.mjs` 검색)이 그림에 쓰는 카탈로그 항목:
    - `/OCProperties`: `/OCGs`, `/D` 의 `/BaseState`·`/ON`·`/OFF`·`/Order`·`/RBGroups`, 층의 `/Usage /View /ViewState`·`/Print`·`/Intent`(`optionalContentConfig`).
    - `/AcroForm`: `/NeedAppearances`(모양 다시 만들기), `/DA`·`/DR`·`/Q`(필드 사슬에 없을 때 쓰는 기본값), `/XFA` 의 datasets(`/V` 가 없는 필드의 값을 XFA 에서 읽는다).
    - `/NeedsRendering`(동적 XFA)은 `enableXfa` 일 때만 쓰인다. 앱의 `getDocument`(`src/viewer/load-document.ts`)에는 `enableXfa` 지정이 없고, 설치본 `pdf.mjs` 는 `src.enableXfa === true` 일 때만 켠다.
    - `/OutputIntents` 는 worker 에 문자열 자체가 없다 — PDF.js 그림에 쓰이지 않는다.
  - 확인한 것 — poppler: 위 합성 문서로 `/OCProperties` 와 `/AcroForm`(`/DA`·`/DR`, NeedAppearances 없어도)에 기대는 것을 확인했다. 그 밖의 항목은 보지 않았다.
  - 표본 78개의 카탈로그 키(문서 수, `scan.json`): `/Pages`·`/Type` 78, `/Metadata` 61, `/Lang` 56, `/MarkInfo` 53, `/StructTreeRoot` 36, `/PageLayout` 24, `/ViewerPreferences` 21, `/OutputIntents` 21, `/Outlines` 16, `/PageMode` 14, `/AcroForm` 10, `/Names` 9, `/PageLabels` 5, `/OpenAction` 4, `/Version`·`/Perms`·`/Extensions` 2, `/DefaultGray`·`/DefaultRGB`·`/JT`·`/PieceInfo`·`/Legal`·`/AF` 1.
  - 추정(PDF 규격 지식, 실행으로 확인하지 않음):
    - `/OutputIntents`(PDF/X·PDF/A 출력 의도 ICC): 출력 미리보기 같은 색 관리를 하는 뷰어(Acrobat 등)에서 Device 색의 그림이 달라질 수 있다. PDF.js 미리보기에는 영향이 없다(위 확인). poppler 는 확인하지 못했다.
    - `/Names /JavaScript`·`/OpenAction`·`/AA`: 스크립트를 돌리는 뷰어에서는 열 때 필드 값·보이기가 바뀔 수 있다. 앱 미리보기는 PDF.js 로 그리기만 하고 스크립트를 돌리지 않으므로 영향이 없다고 본다.
    - `/AcroForm /XFA`(동적 양식): Acrobat 은 XFA 로 그린다. `/AcroForm` 조건에 이미 들어간다.
    - `/Collection`(포트폴리오): 뷰어가 쪽 대신 첨부 목록을 보일 수 있다(쪽 그림 자체는 아니다).
    - 카탈로그의 `/DefaultGray`·`/DefaultRGB`(표본 1개): 규격상 기본 색공간은 쪽 자원 `/ColorSpace` 의 항목이지 카탈로그 키가 아니라 그림에 쓰이지 않을 것이다.
    - 그림에 영향이 없다고 본다: `/Metadata`, `/Lang`, `/MarkInfo`, `/StructTreeRoot`, `/PageLayout`, `/PageMode`, `/ViewerPreferences`, `/Outlines`, `/PageLabels`, `/Names /Dests`, `/Version`, `/Perms`, `/Extensions`, `/Legal`, `/AF`, `/PieceInfo`, `/JT`.
  - 그래서 앱 미리보기(PDF.js)에 대해서는 조정자 조건(`/OCProperties` 또는 `/AcroForm` → `subset`)이 확인한 범위를 덮는다.

워커가 원본마다 정규화본 파싱본(`PDFDocument`)을 드는 데 드는 메모리는 **재지 않았다**(자식 프로세스 최대 RSS 793MiB 는 정규화·전체 저장·미리보기를 모두 한 프로세스의 값이라 파싱본만의 몫이 아니다). 과제 6·19 가 잰다.

**(다) 감쌀 수 없는 두 쪽.** S3 의 `contentBalance` null 쪽은 `public/foreigninvestment-au-kor.pdf` 1쪽과 `public/nyc-tlc-covid-testing-korean.pdf` 1쪽(둘 다 내용 스트림 8개, 스트림 경계가 토큰 한가운데). 보충 실험 `spike/exp3/e-concat-balance.mjs` 로 스트림을 풀어 `\n` 으로 이어 붙인 한 내용으로 균형을 세고, 원래 스트림 객체는 그대로 둔 채 `[q, …원래 8개, 닫기 + 구석 20×20 사각형]` 으로 감싸 고치지 않은 저장과 비교했다(커밋 `b7ae730` 고정 사본):

| 쪽 | 스트림 | 하나씩(앱 `contentBalance`) | 이어 붙임: 연산자 / 바이트 | q 깊이 | 열린 BT | 짝 없는 Q | 영역 밖 다른 화소 PDF.js / poppler | 영역 안 다른 화소 PDF.js / poppler |
|---|---:|---|---|---:|---|---:|---|---|
| foreigninvestment-au-kor.pdf 1쪽 | 8 | null | 1,621 / 21,385 | 0 | 아니오 | 0 | 0 / 0 | 441 / 441 |
| nyc-tlc-covid-testing-korean.pdf 1쪽 | 8 | null | 2,337 / 26,736 | 0 | 아니오 | 0 | 0 / 0 | 440 / 400 |

이어 붙여 세면 두 쪽 모두 읽히고 균형이 맞으며(깊이 0·짝 없는 Q 0), 감싼 뒤 영역 밖 화소가 두 뷰어 모두 같고 사각형이 보인다. 과제 5 가 "하나씩 읽다 실패하면 이어 붙여 다시 센다"는 길을 넣으면 이 두 쪽에도 개체를 넣을 수 있다. 단 이어 붙인 내용에 짝 없는 Q 가 있으면 그 Q 의 자리를 스트림별로 되돌려 매겨야 하는데, 이 두 쪽에는 없어 그 경우는 확인하지 못했다.

**(라) 확인하지 못한 것.**
- 끼워 넣은 쪽·빈 쪽의 미리보기 길(S1 실험 범위 밖).
- 정규화본 파싱본의 메모리(위 (나)).
- 짝 없는 `Q` 사본 경로 — 표본 78개(그리고 (다)의 이어 붙임)에서 한 번도 걸리지 않았다.
- 화면 `FontFace` 의 OTF 등록(위 (가)).
- Chrome 내장 뷰어·macOS 미리보기·Acrobat 의 형광펜 곱하기 섞기(PDF.js·poppler 만 봄).
- fonts.google.com 의 정적 TrueType(선택지 C) — 받지 않았다.
- OFL 예약 이름과 부분 글꼴 `/BaseFont`: 문서에 글꼴을 넣는 것은 OFL 이 허용하는 쓰임이고, 부분 글꼴의 `/BaseFont` 에 원래 이름을 두는 것은 조정자 판정으로 유지한다(법률 판단은 아니다 — 공개 배포 전에 사용자가 확인할 항목. `docs/fonts.md`).
- 감싸기의 깊이 0 자르기(`W n`)·끝에 열린 `BT` 경로 — 표본 651쪽에 0쪽((c)).
- `/AcroForm` 과 `/AP` 없는 위젯이 함께 있는 표본(irs-fw9·uscourts-ao240)에서 copy 와 전체 저장의 poppler 그림 비교((a-2)). 앱 미리보기에는 S1 조건이 subset 을 고르므로 영향이 없다.
- 카탈로그 항목 가운데 (나) 의 "추정" 묶음 — 실행으로 확인하지 않았다.

