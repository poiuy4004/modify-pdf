# 5단계 B2 검증 기록 (2026-12-28)

5단계 묶음 B2(넓힌 가리기 — 영역이 일부만 걸친 그림·폼·인라인 그림을 다시 쓰거나 통째로 지운다)의 검증 기록이다
(계획 `docs/superpowers/plans/2026-12-28-stage5b2-wide-redaction.md`). 모든 경로는 저장소 기준 상대 경로다. 검증 산출물은 `verification-out/stage5b2/`(git 제외)에 있다.
확인 환경: macOS, Node v26.7.0, poppler 26.08.0, pdfjs-dist 6.5.438(Node legacy 빌드 + JS 대체 풀개), Chrome 159(Playwright 자동화), 메모리 24GiB.

**읽는 법.** "확인"은 자동화나 명령이 실제로 본 것이다. **가정·추정은 그렇다고 밝혀 적었다.**

## 1. 그림 풀개 확인(과제 1b — 계획 D1·D2·D7)

그림 표본을 엔진 워커 안에서 PDF.js `image_decoders` 로 풀어(과제 1a 의 `src/engine/image-decode.ts`) 그대로 다시 쓸 수 있는지를 코퍼스와 Chrome 에서 재고,
갈래마다 문턱(D2)으로 다시 쓰기를 허락할지 정했다. 첫 측정 뒤 조정자 결정(추가 1)으로 손실 문턱을 다듬고, 추정이던 원인 셋을 실측으로 확인했다. 1.1~1.3 의 수치는 추가 1 의 다시 실행 결과다.
그 뒤 중간 verify 조사(통째로 지운 그리기 15개가 모두 DCT RGB·4성분 정책 탓)에 따라 **정책 개정**(조정자 결정)으로 손실 문턱에서 큰 차 비율을 빼고 DCT RGB·4성분을 켰다 — 1.6.

### 1.1 무엇을 어떻게 쟀나

- **대상**: (a) B1 보고서 `verification-out/stage5b1/redact-2026-12-28.json` 의 막힌 영역(까닭 무관)이 **일부만 걸친** 쪽 수준 그림(겹치되 그림 바깥 상자를 다 덮지 않음) —
  고유 스트림 77개, (b) 코퍼스 전체(문서 66 = 시험 문서 8 + `samples/public` 58)에서 형식마다 앞의 서른 그림(문서 차례·객체 번호 차례, 고유 스트림). 합해 221개.
  판정 갈래 = 마지막 필터로 정한 형식(Flate 는 필터 없음·일반 필터 포함). DCT 는 회색(1성분)·RGB(3성분)·4성분(`dct-cmyk`)으로 나눴다.
- **방법**(`scripts/verify/decode-record.mjs` → 문서마다 자식 `decode-record-child.mjs`, `CHILD_LIMITS`): 그림 사전 → `imageFactsOf` → `decodeImageForRecord(NODE_DECODER_ENV, …)`
  (문턱과 상관없이 모든 형식을 푸는 기록용 길 — JBIG2 는 재지 않음) → 표본 SHA-256. 풀린 것은 한 쪽 PDF 두 개를 만든다:
  A = 원래 그림 객체를 그대로 옮겨 쪽 전체에 그림, B = 풀린 표본을 `/Filter` 없이 Flate 로 다시 쓴 그림(D7 — 사전 사본에서 `Filter`·`DecodeParms`·`Length` 등을 빼고
  깊이 = 출력 깊이, `/Decode`·색 공간·마스크는 그대로). 쪽 크기는 그림 화소 수(pt)라 72dpi 에서 표본 하나가 화소 하나다(긴 변이 3,000 을 넘으면 줄임).
  A↔B 를 PDF.js(node, `rasterPage` — wasmUrl 을 주어 JPX·CCITT 원본도 그림)와 poppler(`pdftoppm -r 72`)로 각각 그려 다음을 잰다(`scripts/verify/decode-verdict.mjs` `pixelStats`):
  다른 화소 수, 성분 차 최대, 성분 차 평균(모든 화소·모든 성분 값에 대한 평균), **성분 차 > 16 인 화소의 수와 비율**(전체 화소 수 대비).
  poppler 에서 그런 화소가 있으면 그것이 **색 경계**(A 에서 4-이웃과의 성분 차 > 32)와 **그림 가장자리**(바깥 8화소 띠)에 있는 비율도 센다.
- **node PDF.js 의 JPX 착시 바로잡기**: node 에는 `OffscreenCanvas` 가 없어 설치본 `pdf.worker.mjs` 의 `ImageResizer._areGoodDims` 가 늘 거짓이다. 그래서 `MAX_DIM` 이
  `MIN_IMAGE_DIM`(2048)에 머물고, 한 변이 2048 을 넘는 JPX 원본은 `getReducePowerForJPX` 로 줄여 풀린다(legacy `pdf.worker.mjs` 8990–9090·39101행).
  이런 그림은 PDF.js 대조를 **같은 reducePower 로 우리 풀개가 푼 표본으로 다시 쓴 B** 와 하고, 전체 해상도 대조는 `pdfjsFull` 로 함께 남긴다(1.3 의 jpx 항목).
- **Chrome**: 개발 서버(`npm run dev -- --port 5183 --strictPort`)가 내주는 모듈 워커 `scripts/verify/decode-probe-worker.ts`(앱 번들에 들지 않는다)를 Playwright 의 새 탭에서
  `new Worker("/scripts/verify/decode-probe-worker.ts", { type: "module" })` 로 띄웠다. 이 워커는 `tsconfig.json` 의 include 에 넣어 `npm run typecheck` 가 본다(고침 1 M3). 워커는 node 가 미리 쓴 A 문서(`verification-out/stage5b2/decode-input/`, 형식마다 앞의 열 개 — 50개)를
  같은 `decodeImage` 로 풀고(환경 = 엔진이 쓸 것과 같은 `{ wasmUrl: new URL(PDFJS_ASSET_URLS.wasmUrl, location.href), useWasm: true }`), 그 표본 SHA-256 을 node(JS 대체) 기록과 견줬다.
- **문턱**(D2 — 추가 1 에서 손실 문턱을 다듬음, `decodeVerdict`):
  - 무손실(Flate·CCITT·무손실 JPX): PDF.js·poppler 모두 다른 화소 0.
  - 손실(DCT·손실 JPX): PDF.js 다른 화소 0, poppler 성분 차 평균 ≤ 2, 그림마다 성분 차 > 16 인 화소 비율 ≤ 0.1%. 최대 차는 판정에 쓰지 않는다 — 서로 다른 JPEG 풀개의 국소 차이는 피할 수 없고, 반전·색 변환 오류·행 어긋남은 평균·비율이 크게 벌어져 그대로 잡힌다.
    **정책 개정 뒤(1.6)**: PDF.js 다른 화소 0 이고 poppler 평균 ≤ 2 면 PASS. 큰 차 비율은 계속 재어 기록하지만(참고 선 0.1% 를 넘는 그림은 `decode-summary.json` 의 `overLineRows`) 문턱이 아니다.
  - Chrome 해시가 다르면 FAIL. 재지 못한 것은 판정에 넣지 않는다.
  - 갈래는 그림 하나라도 FAIL 이면 FAIL, 잰 표본이 0 이면 꺼 둔다.

### 1.2 명령과 시간

| 명령 | 결과 | 시간 · 최대 RSS |
|---|---|---|
| `caffeinate -i node scripts/verify/decode-record.mjs`(시작 전 `pgrep -fl "perf-stage4\|verify-\|decode-record"` 빈 것 확인, 혼자) | 문서 66 · 그림 221 · 자식 실패 0 | 74.9초 · 837MiB(`/usr/bin/time -l`), 자식 포함 902MiB(스크립트 `maxRss`) |
| Chrome 워커(같은 50개 — 커밋하는 코드로) | 50/50 풀림 | 전체 421ms |
| `node scripts/verify/decode-record.mjs --summarize` | 기록 + `chrome-hashes.json` → `decode-summary.json` | — |

코퍼스 전체의 그림 XObject 수(형식별): CCITT 1,080 · DCT 656 · Flate 304 · JPX 167 · DCT 4성분 105 · JBIG2 0.
(첫 측정은 116.6초·858MiB. 같은 대상, 같은 풀린 표본 해시였다.)

### 1.3 갈래별 결과

| 갈래 | 대상(그중 a) | 풀림 | 성분 · 깊이 | 손실 | 풀기 node 중앙/최대 ms | Chrome 중앙/최대 ms | PDF.js 다른 화소 최대 | poppler 성분 차 최대 / 평균 최대 / 큰 차 비율 최대 | Chrome 해시 같음 | 판정 |
|---|---|---|---|---|---|---|---|---|---|---|
| flate | 40(11) | 40/40 | Indexed 1성분 36 · RGB 3 4 · 8비트 | 0 | 2.4 / 14.6 | 3.3 / 10.9 | 0 | 0 / 0 / 0 | 10/10 | **PASS** |
| ccitt | 48(18) | 48/48 | 1성분(스텐실 30·회색 18) · 1비트 | 0 | 0.1 / 20.0 | 0.9 / 4.2 | 0 | 0 / 0 / 0 | 10/10 | **PASS** |
| dct-gray | 33(5) | 33/33 | 1성분 · 8비트 | 33 | 2.0 / 11.6 | 3.0 / 5.6 | 0 | 1 / 0.073 / 0 | 8/8 | **PASS** |
| dct-rgb | 34(32) | 34/34 | 3성분 · 8비트 | 34 | 23.1 / 689.7 | 10.4 / 16.5 | 0 | 75 / 1.007 / **1.25%** | 2/2 | **FAIL** → 정책 개정 뒤 **PASS**(1.6) |
| dct-cmyk | 36(7) | 36/36 | 4성분 · 8비트 | 36 | 8.1 / 161.4 | 5.8 / 32.4 | **1,537,956** | 255 / 247.3 / 100% | 10/10 | **FAIL** → `isSourcePDF: true` 와 정책 개정 뒤 **PASS**(1.6) |
| jpx | 30(4) | 30/30 | 회색 8 · RGB 22 · 8비트 | 8 | 17.6 / 1,512.5 | 6.6 / 35.1 | 0(바로잡기 전 4,160,167) | 1 / 0.0001 / 0 | 10/10 | **PASS** |
| jbig2 | 0 | — | — | — | — | — | — | — | — | 처음부터 뺌(D2) |

- **풀림**: 221개 모두 풀렸다(실패 까닭 0 — too-large·decode-failed·unsupported 없음). 과제 1a 가 걱정한 "표본 뒤 바이트가 too-large 로 셈됨"은 고침 1 뒤 코퍼스에서 0건이다.
- **dct-rgb** — 성분 차 > 16 화소를 그림마다 셌다:
  - PDF.js 는 34개 모두 다른 화소 0 이다.
  - poppler 최대 차가 16 을 넘은 24개 가운데 큰 차 비율 0.1% 를 넘는 것은 4개다: `samsungfire-ca_d54.pdf` 495(1.25%), `kebhana-notice_1526221.pdf` 552(0.80%), `kiri-trend20250929_6.pdf` 71(0.67%), `canonical-libreoffice-odf-2025.pdf` 54(0.145%). 나머지 20개는 0.0000~0.0963% 다.
  - 큰 차 화소는 거의 모두 색 경계에 있다. 4개에서는 91~99%, 24개 전체에서는 57~100%(중앙 약 92%)다. 그림 가장자리 띠에 있는 비율은 24개 중 14개가 0, 9개가 0.2~30%다. 나머지 하나는 100% 인데, 큰 차 화소가 하나뿐이고 그것이 띠 안에 있다.
  - 평균은 모두 ≤ 1.01 로, 반전·색 변환 오류에서 보이는 큰 평균이 아니다. 서로 다른 JPEG 풀개(poppler 의 libjpeg 와 PDF.js)의 색차 보간·IDCT 차이가 경계에 몰린 것이다. 다만 4개가 비율 문턱을 넘으므로 이 갈래는 끈다(조정자 결정대로).
- **dct-gray**: 33개 모두 poppler 최대 1·큰 차 0, PDF.js 0, Chrome 8/8 같음 → 켠다.
- **jpx** — 원인을 실측으로 확인했다:
  - 첫 측정에서 PDF.js 다른 화소 4,160,167(최대 195·평균 6.04)이 나온 하나는 `samsungsdi-sr-2025-kr.pdf` 202(2738×1858 RGB, ICCBased, 손실)다.
  - 우리 풀기는 전체 해상도다. 표본이 15,261,612B = 2738·1858·3 이다.
  - 같은 그림을 `reducePower: 1` 로 풀어(1369×929) 다시 쓴 B 를 node PDF.js 가 그린 것이 A 와 **다른 화소 0** 이다. 즉 node PDF.js 는 원본 A 를 반 해상도로 풀어 그린다. 전체 해상도 B 와의 차이는 그 착시이고, `canvasMaxAreaInBytes` 를 주어도 바뀌지 않았다(`MAX_DIM` 경로).
  - Chrome 에는 `OffscreenCanvas` 가 있어 2738×1858 이 "좋은 크기"로 판정된다(같은 검사를 Chrome 에서 돌려 확인. 32767×1·16384² 도 됨). 그래서 이 크기에서는 브라우저 PDF.js 가 원본을 줄이지 않는다.
  - poppler 는 전체 해상도 대조에서 최대 1 이다. 바로잡은 뒤 30개 모두 문턱 안이고 Chrome 10/10 같음 → 켠다.
- **dct-cmyk** — 반전이 아니라 **풀개가 다른 것**이 원인이다:
  - `image_decoders` 의 `JpegImage.getData` 는 `isSourcePDF` 가 없으면 4성분에 반전 변환(`[-256, 255, …]`)을 건다(설치본 `pdf.image_decoders.mjs` 4583–4586·4680행).
  - 설치본 `pdf.worker.mjs` 에 든 `JpegImage`(4826행~)에는 그 단계가 아예 없다(`decodeTransform`·`isSourcePDF` 없음). 그리기 길의 `JpegStream.decodeImage`(5354–5366행)는 그대로 그 값을 쓴다. 계획 D1 의 "4성분은 `JpegImage` 가 반전한다"는 그리기 길에는 맞지 않는다.
  - 코퍼스 36개(모두 Adobe transform 2 = YCCK)로 확인했다:
    - 표본을 단순히 255 − x 로 뒤집은 B 는 PDF.js 차가 남는다(YCCK 변환 앞에서 반전되기 때문).
    - `getData({ …, isSourcePDF: true })` 로 푼 표본의 B 는 **36개 모두 PDF.js 다른 화소 0** 이고, poppler 평균 ≤ 1.10 이다.
    - 다만 2개가 큰 차 비율 0.1% 를 넘는다(`archives-palgan-20100507.pdf` 92: 0.23%, 93: 1.64%).
  - 그래서 고칠 길은 DCT 의 `getData` 에 `isSourcePDF: true` 를 넘기는 것이다(3성분·1성분 결과는 바뀌지 않는다 — 그 변환은 4성분에만 걸린다). 이 과제에서는 코드를 고치지 않고 끈 채로 둔다.
- **Chrome**: 워커가 `pdfjs/wasm/openjpeg.wasm`·`pdfjs/wasm/jbig2.wasm` 을 실제로 받았다(워커의 `performance.getEntriesByType("resource")`). `*_nowasm_fallback.js` 는 받지 않았다 —
  Chrome 은 wasm 길, node 는 JS 대체 길이고 두 길의 표본 해시가 50/50 같다. 개발 서버는 CSP 를 넣지 않으므로(vite.config.ts) **CSP 아래의 wasm 받기는 이 측정이 보지 않았다**.
- PDF.js 가 A 를 흰색만으로 그린 것 2개(JPX) — 그림 자체가 흰색인지 그리지 못한 것인지는 보지 않았다(poppler 차는 0).

### 1.4 문턱 결과 — `REWRITE_SUPPORT`

`src/engine/image-decode.ts`(과제 1b 때 값 — 지금 값은 1.6):

```
REWRITE_SUPPORT = { flate: true, dct: true, "dct-cmyk": false, jpx: true, ccitt: true, jbig2: false }
REWRITE_COMPS   = { dct: [1], "dct-cmyk": [4], jpx: [1, 3], ccitt: [1] }   // Flate 는 제한 없음, JBIG2 는 jbig2() 가 1성분만 받음
```

- 꺼진 갈래(과제 1b 때 DCT RGB·DCT 4성분·JBIG2, 정책 개정 뒤 JBIG2 만)의 그림은 다시 쓰지 않고 **통째로 지움(unsupported)** 으로 간다(D2). DCT 회색은 켠다.
- **성분 수 제한은 코덱 고유 풀개에만 건다**(조정자 결정): 표본 0 인 (형식·성분) 갈래는 꺼 둔다.
  Flate·필터 없음은 성분 수·깊이와 상관없이 풀기가 같고 다시 쓴 영역 밖 표본이 바이트까지 같으므로 4성분·16비트 Flate 도 연다.
  4성분 Flate 는 그대로 다시 쓰기 화소 동등 시험(`src/engine/image-decode.test.ts` 「Flate CMYK 4×4」)이, 16비트는 과제 1a 의 시험이 지킨다.
- 문턱과 상관없이 재는 길은 기록 전용 진입점 `decodeImageForRecord`(검증 기록과 풀기 길 시험만 쓴다). 앱 진입점 `decodeImage` 는 네 인자만 받아 문턱을 건너뛸 수 없다(고침 1 M2).
- **Indexed JPX 는 앱 길에서 unsupported**(고침 1 I2): 풀개에 다른 매개(`isIndexedColormap: true`)를 넘기는 길인데 코퍼스 JPX 30개는 회색·RGB 뿐이고 합성 시험도 없다.
- 4성분 DCT 는 판정 형식이 `dct-cmyk` 로 갈려(고침 1 M1) `REWRITE_SUPPORT["dct-cmyk"]` 와 `REWRITE_COMPS["dct-cmyk"]` 가 실제로 읽힌다(과제 1b 때는 풀개를 부르기 전에 unsupported).

### 1.5 확인하지 못한 것

- **JBIG2**: 코퍼스 0개·이 PC 에 부호기가 없어 재지 않았다(D2 대로 꺼 둠).
- **Indexed JPX**: 코퍼스 표본 0·합성 시험 0 — 앱 길에서 unsupported 로 막았다(고침 1 I2). 열려면 픽스처와 조정자 결정이 필요하다.
- **줄여 그린 12개는 표본 단위 대조가 아니다**(고침 1 M4): 긴 변이 3,000 을 넘는 그림(DCT 6·CCITT 6 — 예: CCITT 2195×3039)은 쪽을 줄여 그렸으므로 화소 하나가 표본 하나가 아니다. 표본 하나의 차이는 놓칠 수 있다.
- **흰색으로 그려진 JPX 2개**(고침 1 M5): `drawn` 은 A(원래 그림)만 본다. PDF.js 차가 0 이라 B 도 흰색이지만, "그리지 못함"과 "흰 그림"을 이 기록으로는 가를 수 없다.
  과제 11 에서 기록 자식이 B 쪽도 `drawnB` 로 남기게 고쳤다(`scripts/verify/decode-record-child.mjs`). 기록을 다시 돌리지는 않아 지금 `decode-record.json` 에는 아직 없다.
- JPX 의 색 공간 없는 그림, Flate 의 회색·스텐실·4성분·16비트는 코퍼스 표본이 0 이다(합성 시험만 있음).
- 대상 (a) 는 77개로, 계획 작성 때의 조사(스트림 78개)보다 하나 적다. `clik-nia-gdx-2024.pdf` 의 8×8 스텐실(한 쪽에서 15,808번 그림)은 쪽 그림 목록이 상한(`too-many`)에 걸려
  이 기록이 고르지 못한 것으로 보인다(추정).
- Chrome 대조는 형식마다 앞의 열 개(대부분 작은 그림)뿐이다. 가장 큰 JPX·DCT 는 Chrome 에서 풀지 않았다. 브라우저 PDF.js 도 아주 큰 JPX(그 브라우저의 캔버스 상한을 넘는 것)는 원본을 줄여 풀 것이다.
  그런 그림을 다시 쓰면 원본보다 선명하게 보인다(코드로 읽은 판단 — 재지 않음).
- CSP(`script-src 'self' 'wasm-unsafe-eval'`) 아래의 빌드 결과에서 엔진 워커가 wasm 을 받는지는 B2 의 뒤 과제(빌드 확인) 몫이다.

### 1.6 정책 개정 — DCT RGB·4성분을 켬

- **까닭**: 중간 verify(과제 6b 뒤)의 ④ 실패 조사(`.superpowers/` 아래 조사 기록)에서 통째로 지운 그리기 15개가 모두 형식 정책 탓이었다(DCT RGB 10·4성분 5).
  쪽 바탕·표지 사진 같은 큰 그림이 50pt 영역 하나로 통째로 사라졌다.
- **조정자 결정**: 손실 문턱 = PDF.js 다른 화소 0 **이고** poppler 성분 차 평균 ≤ 2. 성분 차 > 16 인 화소 비율은 재어 기록하되 판정에 쓰지 않는다(`scripts/verify/decode-verdict.mjs`).
  "PDF.js 차 0" 은 node PDF.js(`JpegImage` 길) 기준이다. **Chrome 앱에서는 1·3성분 DCT 원본을 브라우저 JPEG 풀개로 그린다**(`getDocument` 의 `isImageDecoderSupported` 기본값 참,
  `pdf.worker.mjs` 의 `JpegStream.getTransferableImage` — 계획 D27). 그래서 Chrome 앱 미리보기에서는 다시 쓴 JPEG(`JpegImage` 표본)의 영역 밖 색 경계가 poppler 와 비슷한 크기로 원래와 다를 수 있다.
  4성분은 브라우저 풀개를 쓰지 않아 `JpegImage` 와 같은 길이다(코드로 읽은 판단). 이 차이는 **과제 11 이 Chrome 앱 길에서 잰다**.
  대안 — 엔진 워커에서 브라우저 ImageDecoder 로 풀어 표본을 Chrome 과 맞추기, 또는 앱의 `isImageDecoderSupported: false` — 는 과제 11 측정 뒤 판단한다(정책은 켠 채로 둔다 — 조정자 결정).
  반전·색 변환 오류·행 어긋남은 PDF.js 차와 poppler 평균이 크게 벌어져 여전히 잡힌다.
- **4성분 DCT 의 풀개 매개**: `dct()` 가 4성분이면 `getData` 에 `isSourcePDF: true` 를 넘긴다(1·3성분은 그대로). 설치본에서 다시 확인했다 —
  `pdf.image_decoders.mjs` 의 `getData` 는 `arguments[0]?.isSourcePDF === true` 를 읽고(4680행), 그것이 거짓이고 4성분이면 `[-256, 255, …]` 반전을 건다(4583–4586행).
  `pdf.worker.mjs` 의 `JpegImage.getData`(5255행~)에는 `isSourcePDF`·`decodeTransform` 이 없고, `JpegStream.decodeImage`(5354–5366행)가 그 결과를 그대로 쓴다.
  시험: 4성분 기준선 JPEG 픽스처(`CMYK_JPEG_16PX` — Adobe transform 0, `scripts/fixtures/make-codec-fixtures.mjs` 로 한 번 만듦)를 그대로 다시 쓴 그림이 PDF.js 에서 원래와 다른 화소 0(`/Decode [1 0 1 0 1 0 1 0]` 판 포함),
  풀린 표본이 `isSourcePDF: true` 결과와 같고 반전 결과와 다름(`src/engine/image-decode.test.ts`). YCCK 는 같은 픽스처의 Adobe transform 바이트를 2 로 고친 사본으로, Adobe 구획이 없는 4성분은
  그 구획을 뺀 사본으로 같은 다시 쓰기 화소 시험에 넣었다(검토 M1). 코퍼스 36개(모두 YCCK)도 그 갈래를 잰다.

**다시 잰 결과**(이 코드로, 시작 전 `pgrep -fl "perf-stage4\|verify-\|decode-record"` 빈 것 확인, 혼자):

| 실행 | 대상 | 결과 | 시간 · 최대 RSS |
|---|---|---|---|
| `caffeinate -i node scripts/verify/decode-record.mjs` | 문서 66 · 그림 157 | 자식 실패 0 | 76.2초 · 963MiB(스크립트), 900MiB(`/usr/bin/time -l`) |
| 같은 측정을 과제 1b 의 그림 221개 그대로에(저장소 밖 보조 스크립트 — 아래) | 그림 221 | 자식 실패 0 | — |

- 기록 스크립트의 대상 (a) 는 B1 보고서 `verification-out/stage5b1/redact-2026-12-28.json` 을 읽는데, 그 파일은 중간 verify(B2)가 같은 이름으로 덮어써 B1 의 막힌 영역이 아니다.
  그래서 스크립트 실행은 대상이 157개로 줄었다(dct-rgb 6개뿐). 과제 1b 와 같은 221개를 재려고, 앞 기록의 (문서, 객체) 목록을 그대로 넘기는 보조 스크립트(자식의 대상 고르기만 바꾼 사본)로 한 번 더 쟀다
  — 결과 `verification-out/stage5b2/decode-record-same221.json`. 아래 표는 그 221개 결과다.

| 갈래 | 표본 | PDF.js 다른 화소 최대 | poppler 성분 차 최대 / 평균 최대 / 큰 차 비율 최대 | 큰 차 비율 0.1% 초과(기록만) | Chrome 해시 | 판정(개정 문턱) |
|---|---|---|---|---|---|---|
| dct-gray | 33 | 0 | 1 / 0.0725 / 0 | 0 | 8/8 같음 | **PASS** |
| dct-rgb | 34 | 0 | 75 / 1.007 / 1.25% | 4(`samsungfire-ca_d54` 1.249%, `kebhana-notice_1526221` 0.795%, `kiri-trend20250929_6` 0.670%, `canonical-libreoffice-odf-2025` 0.145%) | 2/2 같음 | **PASS** |
| dct-cmyk | 36 | 0 | 49 / 1.096 / 1.64% | 2(`archives-palgan-20100507` 93: 1.640%, 92: 0.235%) | 다시 재지 않음 | **PASS** |
| flate · ccitt · jpx | 40 · 48 · 30 | 0 | 과제 1b 와 같음 | 0 | 10/10 같음 | PASS |

- DCT 1·3성분 표본 해시는 67/67 이 과제 1b 기록과 같다(매개가 바뀌지 않음). 4성분 36개는 모두 바뀌었다(반전하지 않은 표본).
- **4성분의 Chrome 해시**: `chrome-hashes.json` 은 앞 매개(반전)로 잰 것이라 지금 표본과 10/10 달랐다(그래서 `--summarize` 의 dct-cmyk 가 FAIL 로 찍혔다 — 낡은 값).
  **과제 11 에서 다시 쟀다**(2절 2.6): 같은 `decode-probe-worker.ts` 로 지금 매개의 Chrome 표본 해시가 node 기록과 **10/10 같다**. `chrome-hashes.json` 의 그 10개를 바꿨고
  `node scripts/verify/decode-record.mjs --summarize` 의 dct-cmyk 는 이제 `10/10 · pass` 다.
- 스크립트 실행(157개)에서도 dct-rgb 6·dct-cmyk 31 모두 PDF.js 0, poppler 평균 최대 0.142·1.096 이다.

지금 값:

```
REWRITE_SUPPORT = { flate: true, dct: true, "dct-cmyk": true, jpx: true, ccitt: true, jbig2: false }
REWRITE_COMPS   = { dct: [1, 3], "dct-cmyk": [4], jpx: [1, 3], ccitt: [1] }
```

**사람 확인(8절에 넘김)**: 다시 쓴 JPEG 은 PDF.js(`JpegImage` 길)와 표본이 같고, poppler 계열 뷰어에서는 색 경계에서 화소 일부(최대 1.25%)가 다르게 보일 수 있음.
4성분은 최대 1.64%(`archives-palgan-20100507` 93). 사람이 볼 것:
- **Chrome 앱 미리보기에서 다시 쓴 JPEG 의 영역 밖** — 1·3성분 원본은 브라우저 풀개로 그려져 색 경계가 다르게 보일 수 있다(과제 11 이 같은 지표로 잰다).
- 다른 뷰어(Acrobat·미리보기)에서 다시 쓴 그림이 원래와 같아 보이는지.

## 2. verify:redact 를 B2 로 넓힘(과제 11 — 스펙 9.1 B2)

### 2.1 무엇을 더했나

`npm run verify:redact` 가 B1 기준(①~⑤·⑧)을 그대로 돌리면서 B2 영역을 더 고르고 B2 기준을 판정한다. 보고는 `verification-out/stage5b2/redact-<날짜>[-only].{md,json}` 에 쓴다
(B1 보고 `verification-out/stage5b1/` 는 더 덮지 않는다).

- **고르기**(`scripts/verify/redact-pick.mjs`): 쪽 고르기와 B1 영역(줄·그림·가운데)은 B1 과 같다. 고른 쪽마다 원본의 PDF.js 연산 목록(`scripts/verify/pdfjs-image-paints.mjs`)과
  검증기가 읽은 폼 안 글자로 B2 영역을 뒤에 붙인다 — `image-half`(쪽 넓이 1% 이상인 첫 그림의 왼쪽 절반 + 1pt), `form-line`(같은 폼 실행에서 이어 찍힌 첫 세 글자의
  원점·전진 상자를 글자 크기만큼 위아래로), `inline-half`(첫 인라인의 왼쪽 절반), `inline-full`(둘째 인라인을 다 덮음), `form-image-half`(폼 안 그림의 왼쪽 절반).
  - 쪽당 영역 상한 `MAX_AREAS_PER_PAGE = 6` 은 **B1 셋을 포함한 합계**로 읽었다(스펙 "B1 셋에 더해 여섯까지").
  - **B1 영역에 다 든 그리기는 B2 그림 영역의 대상에서 뺀다**. 엔진은 다 든 그리기를 통째로 지우므로(D10), 빼지 않으면 B1 그림 영역의 그림 절반을 덮어 다시 쓰기 길을 밟지 못한다
    (처음 작은 실행에서 실제로 그랬다 — `archives-palgan-20100507` 1쪽).
  - ExtGState `/SMask` 의 묶음 폼 안 그림(PDF.js 가 `beginGroup(smask)`~`endGroup` 사이에 펼침)은 보이는 그리기가 아니라 뺀다(`inSoftMask`). 빼지 않았을 때
    `deloitte-kr-ap-sust-01` 3쪽에서 엔진이 손대지 않는 마스크 재료를 "다시 쓰지 않음"으로 잘못 잡았다.
- **그리기 짝짓기**(`scripts/verify/redact-image-page.mjs`): 가리기 없는 저장과 결과의 연산 목록을 `transform` 이 같은 그리기끼리 차례로 짝짓는다. 객체 번호·형식·SMask 는 같은 쪽의
  `pdfimages -list` 줄을 그리기 차례로(크기가 같은 첫 줄) 붙여 얻는다. 열린 영역과의 관계(다 듦 / 걸침)는 엔진 D10 과 같은 스펙을 core 기하로 따로 셈한다.
- **기준**(`scripts/verify/redact-b2-judge.mjs`, 판정 함수 `redact-image-checks.mjs`·`redact-form-checks.mjs`):
  - **B2② 폼 사본**: 사본을 뜬 원래 폼을 그리는 다른 쪽(문서마다 앞에서 셋까지)을 두 그리개로 그려 가리기 없는 저장과 화소 0 차, pdftotext 글 같음. 같은 쪽의 나머지는 ④ 화소가 본다.
  - **B2③ 다시 쓴 그림**: 걸친 그리기의 짝마다 검증기가 따로 셈한 칸(영역 네 꼭짓점을 `transform` 역행렬로, 닫힌 구간) 안이 한 값, 칸 밖이 원래 표본. 무손실 원본은 `pdfimages` 로 푼
    원본·결과(16비트는 위 바이트), 손실 원본(DCT·JPX)은 PDF.js 그리기 길(`page.objs`)의 원본·결과 그림 자료(아래 2.2 문턱). SMask 는 `pdfimages` 로 따로(손실 SMask 는 기록만).
  - **B2④ 옛 스트림**: 다시 쓰거나 지운 원본 그리기의 객체와 SMask·Mask 객체마다, 이 실행이 손댄 그리기 수가 문서 전체 그리기 수(`pdfimages -list` 문서 전체) 이상이면 사라져야 한다 —
    해시마다 (가리기 없는 저장 수 − 결과 수) = 사라질 객체 수. **폼 줄**은 객체 단위(같은 바이트의 다른 폼 객체는 남는다 — `nps-2024-sr-kor` 에 같은 바이트 폼 6개)이고
    남는 원래 폼 수가 보고 `formObjectsKept` 와 같아야 한다.
  - **B2⑤ 통째로 지운 그림**: 보고 `whole` 합 = 걸쳤는데 결과에 짝이 없는 그리기 수. 둘 다 0 이면 SKIP 이다(고침 1 I2 — 0 = 0 을 PASS 로 세지 않는다).
  - **B2⑥ 인라인**: `inline-half` 의 칸 단언(위와 같다), `inline-full` 영역에 다 든 인라인이 결과에 없음.
  - **B2⑦ 폼 안 글자**: 검증기의 글자 읽기(`redact-checks.mjs glyphBook`)가 폼 안 글자에 D38 상자(원점·전진을 위 1.0em·아래 0.25em 넓힌 상자 ∪ 글꼴 사전에서 직접 읽은
    `FontBBox`)를 준다 — 그래서 B1 ①~④ 가 폼 안 글자까지 본다. 따로 form-line 영역이 열렸으면 양성 대조(걸친 폼 안 글자 > 0)와 결과의 남은 수 0 을 본다.
  - **④ 화소(D24)**: 뺄 상자는 통째로 지운 그리기 상자와 채운 칸을 한 칸 넓힌 상자(여기에 B1 과 같은 2pt 여유 — 100dpi 에서 2화소 이상)뿐이다.
  - **⑧** 막힘은 첫 까닭(`byReason` — B1 과 같은 셈)과 까닭 모두(`byReasonAll`)를 함께 센다. B1 기준 보고(`verification-out/stage5b1/redact-b1-baseline.json`)와
    (문서, 쪽, 종류)로 견주어 B1 에서 열렸는데 B2 에서 막힌 영역을 적는다.
- **길 단위 공허 검사**: 길마다 "고른 쪽 원본에 있음(기록)", "대상"(검증기가 따로 셈 — 열린 영역에 **걸친** 원본 그리기의 분류, `inline.full` 은 다 든 인라인, `formCopy` 는 원본에서
  열린 영역에 걸친 폼 안 글자(D38 상자)나 폼 안 그림 그리기가 있는 폼 실행, 그 가운데 깊이 > 1 이 `formCopy.nested` — 고침 1 I1), "밟음"(칸 단언까지 간 다시 쓰기·결과에서 사라진 다 든 인라인·엔진 `whole` 셈·결과의 사본 수)을 낸다. 대상이 있는데 밟음이 0 이면 FAIL(종료 코드 1),
  대상 0 은 "대상 없음"(PASS 가 아님 — 2.9 사람 확인). `whole.decode-failed`·`whole.copy-limit` 은 대상을 따로 셀 수 없어 기록만. 밟음이 대상보다 적으면 "모자람"으로 적는다(판정은 그대로 — 고침 1 M10).
  - 풀기 실패·사본 상한은 풀어 봐야 아는 결과라, 그 쪽의 엔진 셈만큼 "지원 형식인데 통째로 지운 걸친 그리기"를 `rewrite.*` 대상에서 뺀다(고침 1 — 합성 문서의 깨진 DCT 가 `rewrite.dct` 공허로 잡혔다).
  - 처음에는 `formCopy` 대상을 결과와 짝지어 셌다. 그러면 엔진이 사본을 하나도 뜨지 않을 때 대상도 0 이 되어 공허를 잡지 못했다(검토 I1). 같은 폼 실행에 글자와 그림이 함께 걸리면 둘로 센다
    (글자의 실행 번호와 PDF.js 그리기의 실행 번호가 같은 차례라는 보장이 없다 — 판정은 "밟음 > 0" 이라 바뀌지 않는다).
  - 대상을 "고른 쪽에 있음"이 아니라 "열린 영역에 걸침"으로 잡았다. 고른 쪽에 있어도 B1 영역이 통째로 지우는 그림(예: `kostat-lib-000000001921` 의 쪽 전체 CCITT)은
    다시 쓰기 길을 탈 수 없어서, 있음으로 잡으면 고르기의 한계가 엔진의 공허로 보인다. 있음은 열로 함께 남긴다.
- **성능**: 쪽마다 `redact-plan` 시간을 그림 다시 쓰기가 있는 쪽과 없는 쪽으로 나누고, 같은 쪽 두 번째 미리보기를 잰다.
- **PDF.js 그리개에 `wasmUrl`**: ④ 화소·② 다른 쪽·③ 의 PDF.js 는 `NODE_DECODER_ENV.wasmUrl` 을 넘겨 JPX·JBIG2·CCITT 를 그린다(`scripts/verify/redact-paint.mjs` `WASM`).
  B1 보고는 이것 없이 그려 그런 그림이 두 저장 모두 빈 자리였다. 다른 검증의 `rasterPdfjs` 는 그대로다(새 매개 `extra` 를 넘기지 않는다).
- **B1 ⑤ 의 셈**: "그 객체를 더는 그리지 않는 그리기"를 다 든 것에서 **열린 영역과 겹치는 것**으로 넓혔다(일부 걸친 그리기도 사본으로 바뀌거나 지워진다). 넓히지 않았을 때
  `nia-newsletter-b705261f` 의 다른 쪽 그림이 B2 영역으로 다시 쓰여 ⑤ 가 FAIL 로 잘못 나왔다.
- **스펙과 다르게 한 것**: ⑥ 의 인라인 표본은 검증기가 AHx 를 손으로 풀지 않고 `pdfimages`(poppler)로 푼다 — 엔진과 따로라는 목적은 같다.
- **합성 문서**(고침 1 I4, `scripts/verify/redact-synthetic.mjs`): `verify-redact.mjs` 가 실행 때마다 임시 폴더에 `synthetic-b2-paths.pdf`(group `synthetic`)를 지어 대상에 더한다
  (`--only=synthetic-b2-paths.pdf` 로 그것만 돌릴 수 있다). 바이트는 엔진 시험 도움 `src/engine/test-support/image-codec-fixtures.ts` 의 `CCITT_G4_16X8`·`BROKEN_JPEG` 를 쓴다.
  쪽마다 B1 그림 영역이 다 덮을 4×4 첫 그림과, B2 image-half 가 왼쪽 절반을 덮을 둘째 그림을 둔다. 둘째 그림:
  CCITT G4 1비트 → `rewrite.ccitt`·`rewrite.bpc1` / Flate 1비트 → `rewrite.flate`·`rewrite.bpc1` / JBIG2(G4 표본을 MMR 일반 영역으로 감싼 16×8 내장 스트림 — 꺼 둔 형식) → `whole.unsupported` /
  8193×8193 Flate 스텐실(스트림 16바이트) → `whole.too-large` / 깨진 DCT → `whole.decode-failed` / `/Mask` 명시 마스크가 있는 Flate 회색 → 마스크 칸 단언(고침 1 M4).
  글은 두지 않는다 — `/Widths` 없는 Type1 글꼴로 글을 넣었더니 엔진이 쪽 전체를 `glyph-width` 로 막았다.
- **고침 1 의 나머지**: ③ 은 SMask 처럼 `/Mask` 명시 마스크도 마스크 크기의 칸으로 판정한다(M4). 짝짓기는 transform 과 크기(pdfimages 줄 크기)가 같아야 한다(M3).
  ④ 그림 줄은 SMask·Mask 객체를 그림 사전에서 직접 읽는다 — `pdfimages -list` 의 smask·mask 줄은 마스크가 아니라 **부모 그림의 객체 번호**를 낸다(poppler 26.08 에서 확인).
  그래서 과제 11 첫 판은 마스크 객체가 사라지는지를 실제로는 보지 않았다(부모 ref 를 두 번 셌다). 합성 문서의 `/Mask` 쪽에서 같은 바이트의 다른 객체 때문에 드러났다.
  ④ 폼 줄 가운데 어느 객체인지 몰라 범위로만 본 줄(ambiguous) 수(M5)와 쪽당 상한에 잘린 B2 영역(M9)을 보고에 적는다. 보고 JSON 에 실행 커밋(`commit`)을 적는다(M7).

### 2.2 손실 원본의 문턱(조정자 결정 — 스펙 9.1 B2 ③·④ 개정)

스펙 9.1 B2 ④ 는 "손실 원본이면 성분 최대 ≤ 16·평균 ≤ 2" 였다. 1.6 의 정책 개정과 맞춰 **③ 과 화소 ④ 모두**
**node PDF.js 칸 밖 다른 화소 0 이고 poppler 성분 차 평균 ≤ 2** 로 바꿨다. 최대와 성분 차 > 16 인 화소의 비율은 재어 기록하되 판정에 쓰지 않는다
(`redact-image-checks.mjs checkCells`, `redact-criteria.mjs checkPaint` 의 `lossy`). 화소 ④ 에서 poppler 는 손실 원본을 다시 쓴 그리기 상자를 문턱 0 에서 빼고
그 상자 안(채운 칸 밖)을 평균으로 판정한다. PDF.js 는 그 상자도 문턱 0 이다. 상자 안이 모두 뺀 칸이라 잰 화소가 0 이면 PASS 로 세지 않고 `lossySkipped` 로 적는다(고침 1 M1).

- **JPX 를 node PDF.js 가 줄여 푼 갈래**(한 변 > 2048 — 조정자 결정, 고침 1 I3): "PDF.js 칸 밖 0" 을 대신할 근거가 없으므로 PASS 로 세지 않는다. poppler 로 볼 수 있는 결함
  (값을 얻지 못함·칸 안 값 둘 이상·칸 밖 평균 > 2)은 FAIL, 그 밖은 **기록 — 사람 확인**(SKIP + `humanCheck`, poppler 칸 밖 다른 표본 수·최대·평균을 그대로 남김)이고 보고의
  「사람 확인」 목록에 자동으로 오른다. 첫 판은 이 갈래에서 PDF.js 값을 poppler 값으로 갈아 끼우며 칸 밖 수와 최대를 0 으로 덮어써, 판정이 poppler 평균 하나로 줄었다.
  작은 실행에서는 0건이다. 다만 `alignRows` 는 PDF.js 그리기 크기로 pdfimages 줄을 짝지으므로, PDF.js 가 그리기 크기도 줄여 내면 그 그리기는 줄을 얻지 못해 형식 없는 그리기가 된다
  — 그 경우 이 갈래에 닿는지는 재지 않았다(코드로 읽은 판단, 큰 JPX 가 있는 전체 실행에서 확인할 일).
- **독립의 남은 틈**(검토 M2 — 받아들임): 다 듦·걸침은 엔진의 `boxInside`·`boxesOverlap`(엔진 ε 포함)을, 폼 자원 상속은 엔진의 `pageResources` 를, 칸 역행렬은 core 의
  `invertMatrix`·`applyMatrix` 를 쓴다. 엔진의 ε 나 자원 상속이 틀리면 검증기도 같이 틀린다. 손실 원본의 "PDF.js 0" 길도 엔진과 같은 `JpegImage` 코드를 거친다(조정자 결정이 받아들인 것).

### 2.3 작은 실행

시작 전 `pgrep -fl "perf-stage4|verify-|decode-record"` 가 빈 것을 확인하고 혼자 돌렸다. 아래는 **고침 1 뒤 다시 돌린 결과**다(첫 판의 8문서 결과 파일은 합성 문서만 돌린 실행이
같은 이름 `redact-<날짜>-only` 로 덮어 남아 있지 않다 — 첫 판의 수는 과제 11 보고에 있다). 결과 사본 `verification-out/stage5b2/redact-2026-12-28-fix1.{md,json}`.
`caffeinate -i npm run verify:redact -- --only=archives-palgan-20060628.pdf,koreascience-JAKO200145940696219.pdf,deloitte-kr-ap-sust-01.pdf,kostat-lib-000000001921.pdf,samsungsdi-sr-2025-kr.pdf,nia-newsletter-b705261f.pdf,archives-palgan-20100507.pdf,nps-2024-sr-kor.pdf,synthetic-b2-paths.pdf`

- 더한 두 문서(과제 1b 기록 `verification-out/stage5b2/decode-record.json` 에서 고름): **DCT 일부 걸침 `archives-palgan-20100507.pdf`**(대상 (b) 에 DCT 회색·RGB·4성분·CCITT),
  **SMask 일부 걸침 `nps-2024-sr-kor.pdf`**(대상 (a) 에 SMask 가 있는 DCT 2개). 그리고 합성 문서 `synthetic-b2-paths.pdf`(2.1).
  - `archives-palgan-20100507` 은 고른 쪽의 큰 그림이 모두 B1 그림 영역에 다 들어 B2 그림 영역이 생기지 않았다(쪽 5·6 의 CCITT 스텐실은 쪽 넓이 1% 아래). 그래서 이 문서는
    B2 에서 B1 종류 영역만 판정했다. DCT 길은 다른 문서 넷이 밟았다(아래 표).
- 결과: **문서 9 · PASS 9 · FAIL 0 · INVALID 0 · SKIP 0**, 영역 185(막힘 6 — 모두 `glyph-width`, 판정 179), 공허 검사 PASS, 종료 코드 0, 74.5초(`/usr/bin/time` 74.92 real), 최대 RSS 1,656MiB
  (`/usr/bin/time -l` 1,726,611,456 B). 실행 커밋 칸은 `063e687`(고침 1 을 커밋하기 전 작업 트리).

| 문서 | 판정 | ① | ② | ③ | ④ | ⑤ | ⑧ | B2② | B2③ | B2④ | B2⑤ | B2⑥ | B2⑦ | 영역(막힘) | 시간(s) | RSS(MiB) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| archives-palgan-20060628 | PASS | PASS | PASS | PASS | PASS | PASS | SKIP | SKIP | PASS | PASS | SKIP | PASS | SKIP | 26(0) | 4.3 | 644 |
| archives-palgan-20100507 | PASS | PASS | PASS | PASS | PASS | PASS | SKIP | SKIP | SKIP | PASS | SKIP | SKIP | SKIP | 16(0) | 7.7 | 1056 |
| deloitte-kr-ap-sust-01 | PASS | PASS | PASS | PASS | PASS | PASS | SKIP | PASS | PASS | PASS | SKIP | SKIP | PASS | 24(0) | 8.0 | 862 |
| koreascience-JAKO200145940696219 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | SKIP | PASS | PASS | SKIP | PASS | SKIP | 22(6) | 2.7 | 553 |
| kostat-lib-000000001921 | PASS | PASS | PASS | PASS | PASS | PASS | SKIP | SKIP | SKIP | PASS | SKIP | SKIP | SKIP | 12(0) | 4.5 | 1267 |
| nia-newsletter-b705261f | PASS | PASS | PASS | PASS | PASS | PASS | SKIP | SKIP | PASS | PASS | SKIP | SKIP | PASS | 26(0) | 8.2 | 778 |
| nps-2024-sr-kor | PASS | PASS | PASS | PASS | PASS | PASS | SKIP | PASS | PASS | PASS | SKIP | SKIP | PASS | 20(0) | 13.2 | 1656 |
| samsungsdi-sr-2025-kr | PASS | PASS | PASS | PASS | PASS | PASS | SKIP | PASS | PASS | PASS | SKIP | SKIP | PASS | 21(0) | 24.6 | 1482 |
| synthetic-b2-paths | PASS | PASS | PASS | PASS | PASS | PASS | SKIP | SKIP | PASS | PASS | PASS | SKIP | SKIP | 18(0) | 1.3 | 1145 |

- **B2⑤ 는 합성 문서에서만 판정됐다**(통째로 지움 3 = 3). 코퍼스 8문서는 모두 0 = 0 이라 SKIP 이다 — DCT RGB·4성분을 켠 뒤 코퍼스에서 통째로 지울 자리가 거의 없다.
- 다시 쓴 그리기 29개(마스크 칸 단언 SMask 3·`/Mask` 1). 손실 원본 18개(DCT 1·3성분 8, DCT 4성분 5, JPX 5 — 그 가운데 폼 안 3: DCT 2·JPX 1): PDF.js 칸 밖 다른 화소 모두 0,
  poppler 평균 최대 0.809(`nps-2024-sr-kor` 1쪽 2315×1732 DCT, 최대 81)·그 밖 ≤ 0.137, JPX 는 poppler 도 0. 줄여 푼 JPX(사람 확인) 0.
- ④ 폼 줄 13 가운데 ambiguous 0, 쪽당 상한에 잘린 B2 영역 0. 폼 사본 24개 가운데 한 쪽에서 같은 내용의 사본이 두 번 생긴 묶음 2(`nps-2024-sr-kor` — 과제 8a 검토 M6 기록).

### 2.4 길 단위 공허 검사(작은 실행 — 고침 1 뒤)

| 길 | 고른 쪽에 있음(기록) | 대상 | 밟음 | 모자람 | 판정 |
|---|---|---|---|---|---|
| rewrite.flate | 32 | 4 | 4 | 0 | PASS |
| rewrite.dct | 28 | 13 | 13 | 0 | PASS |
| rewrite.jpx | 24 | 5 | 5 | 0 | PASS |
| rewrite.ccitt | 118 | 1 | 1 | 0 | PASS(합성) |
| rewrite.indexed | 19 | 2 | 2 | 0 | PASS |
| rewrite.bpc1 | 119 | 2 | 2 | 0 | PASS(합성) |
| rewrite.smask | 8 | 3 | 3 | 0 | PASS |
| rewrite.inForm | 3 | 3 | 3 | 0 | PASS |
| formCopy | 77 | 21 | 24 | 0 | PASS |
| formCopy.nested | 4 | 2 | 2 | 0 | PASS |
| whole.decode-failed | 0 | 셀 수 없음 | 1 | 0 | 기록만(합성이 밟음) |
| whole.unsupported | 1 | 1 | 1 | 0 | PASS(합성) |
| whole.too-large | 1 | 1 | 1 | 0 | PASS(합성) |
| whole.copy-limit | 0 | 셀 수 없음 | 0 | 0 | 기록만 |
| inline.half | 870 | 6 | 6 | 0 | PASS |
| inline.full | 870 | 12 | 12 | 0 | PASS |

- `formCopy` 대상 21 은 이제 원본에서 센 폼 실행 수다(첫 판의 22 는 결과와 짝지은 수). 밟음(결과에만 있는 폼 그리기 24)이 더 많은 것은 사본 폼 안의 사본(안쪽 폼)도 결과에만 있기 때문이다.
- CCITT·1비트·whole.* 는 코퍼스 8문서에서는 여전히 대상 0 이다(쪽 전체 CCITT 는 B1 그림 영역이 통째로 지우고, CCITT 스텐실은 작다). 합성 문서가 그 길을 밟는다.
- 합성 문서만 따로(`--only=synthetic-b2-paths.pdf`) 돌린 실행에서도 다섯 길(CCITT·Flate 1비트·JBIG2 unsupported·too-large·decode-failed)이 모두 밟혔다(PASS, 종료 코드 0, 1.4초).

### 2.5 B1 기준 보고와 견줌

- B1 기준 보고는 `981e140` 의 임시 작업 트리에서 다시 만들었다(`verification-out/stage5b1/redact-b1-baseline.{md,json}` — 66문서 PASS 64·FAIL 0·INVALID 0·SKIP 2, 영역 710, 막힘 173,
  `docs/verification/stage5b1.md` 의 수와 같음을 확인).
- **B1 에서 열렸는데 B2 에서 막힌 영역: 0**(작은 실행 8문서). 같은 종류(줄·그림·가운데) 영역 120 개 가운데 B1 은 38 개가 열렸고 B2 는 117 개가 열렸다
  (B2 에서도 막힌 3 은 `koreascience-JAKO200145940696219` 의 `glyph-width` — B1 에서도 막혔다).

### 2.6 Chrome 앱 길(조정자 결정 2 — 재기만 함)

- 방법: 개발 서버(`npm run dev -- --port 5183 --strictPort`)를 띄우고, **임시 프로필**(`--user-data-dir` 새 폴더)의 headless Chrome 을 DevTools 프로토콜로 몰아
  `scripts/verify/redact-chrome-probe.mjs` 를 앱의 PDF.js 길(`src/viewer/load-document.ts` 와 같은 `getDocument` 매개 — 같은 출처 워커·자원·`disableWorkerRendering`·`maxImageSize`)로 불렀다.
  짝마다 A(원래 DCT 그림 하나를 쪽 전체에 — 과제 1b `decode-input`)와 B(엔진 풀개 표본을 Flate 로 — 다시 쓴 그림의 칸 밖과 같은 표본)를 같은 배율로 그려 견줬다. 끝에 탭을 `about:blank` 로 두고
  그 Chrome 과 개발 서버를 끝냈다. 짝 만들기와 몰기는 저장소 밖 보조 스크립트로 했다(결과 `verification-out/stage5b2/chrome-redact/chrome-pixels.json`).
- 결과(HeadlessChrome 159, 그림 전체 = 칸 밖):

| 짝 | 갈래 | 화소 | 다른 화소 | 성분 차 최대 | 평균 | > 16 비율 |
|---|---|---|---|---|---|---|
| archives-palgan-20100507 248 | DCT 회색 705×652 | 459,660 | 32,146 | 1 | 0.070 | 0 |
| archives-palgan-20100507 255 | DCT 회색 476×397 | 188,972 | 13,069 | 1 | 0.069 | 0 |
| archives-palgan-20100507 340 | DCT 회색 414×352 | 145,728 | 8,516 | 1 | 0.058 | 0 |
| archives-palgan-20060628 45 | DCT RGB 227×271(×1.48) | 134,000 | 22,327 | 1 | 0.060 | 0 |
| archives-palgan-20060628 49 | DCT RGB 227×271(×1.48) | 134,000 | 22,105 | 1 | 0.058 | 0 |
| archives-palgan-20100507 39 | DCT 4성분 480×306 | 146,880 | 0 | 0 | 0 | 0 |
| `CMYK_JPEG_16PX` 픽스처 | DCT 4성분 16×16(×25) | 160,000 | 0 | 0 | 0 | 0 |

- 읽기: Chrome 앱에서 1·3성분 원본은 브라우저 풀개로 그려져 다시 쓴 그림의 칸 밖이 화소의 약 6~17% 에서 성분 1 만큼 다르다(최대 1, 평균 ≤ 0.07, 큰 차 0). 4성분은 0 이다(1.6 의 코드 판단과 같다).
  정책은 바꾸지 않았다(조정자 결정).
- **4성분 Chrome 해시 다시 재기**(같은 세션): `decode-probe-worker.ts` 에 dct-cmyk 10개 → 10/10 풀림, 표본 해시가 node 기록과 10/10 같음(1.6 고침). 이 워커는 이번에 wasm 을 받지 않았다(4성분 DCT 는 wasm 이 없는 길).

### 2.7 변이

`caffeinate -i node scripts/verify/redact-mutations.mjs`(혼자, 실행 앞뒤 `git status --porcelain -- src` 같음): **R1~R40 40/40 잡힘**, 작업 트리 깨끗, 41.7초.
R19~R40 은 각각 적어 둔 엔진 시험 파일이 먼저 잡았다(`notByNamed` 0 — `verification-out/stage5b2/mutations.json`).
고침 1 에서 R39 의 설명만 실제 변이에 맞췄다("줄 정보가 폼 안 글자를 판정하지 않음" — 바꿀 글은 그대로라 다시 돌리지 않았다, 검토 M6).
R27 은 처음 `judgeDraws` 를 바꾸는 변이라 적은 시험(`build-redact-image.test.ts` 8)이 잡지 못해(저장 길은 `pickImages` 의 관계로 지운다) `drawRelation` 에서 다 든 인라인을 "만나지 않음"으로 보는 변이로 바꿨다.

### 2.8 성능(스펙 9.2 — 기록, 고침 1 뒤 작은 실행)

| 항목 | 표본 | 중앙값 | 최대 | 목표 |
|---|---|---|---|---|
| redact-plan 쪽마다 — 그림 다시 쓰기 없는 쪽 | 34 | 76.5ms | 1,865.4ms(`samsungsdi-sr-2025-kr` 4쪽) | 500ms |
| redact-plan 쪽마다 — 그림을 다시 쓰는 쪽 | 19 | 39.3ms | 1,314.4ms(`samsungsdi-sr-2025-kr` 5쪽) | 기록 |
| 가린 쪽 미리보기(첫 번째) | 52 | 19.6ms | 127.8ms | 300ms |
| 같은 쪽 두 번째 미리보기 | 52 | 19.3ms | 90.9ms | 300ms |

- 첫 판(8문서): 다시 쓰기 없는 쪽 최대 2,097.9ms, 다시 쓰는 쪽 최대 1,442.4ms. 같은 쪽이 가장 느리다.
- 다시 쓴 가장 큰 그림(`nps-2024-sr-kor` 1쪽 2315×1732 DCT 둘)의 그 쪽 계획은 첫 판에서 734.7ms(목표 3초 — 풀기+다시 쓰기만 따로 재지는 않았다).
- `samsungsdi-sr-2025-kr` 4쪽(다시 쓰기 없음) 약 2초는 목표 500ms 를 넘는다. 까닭은 조사하지 않았다(과제 12).

### 2.9 사람 확인·확인하지 못한 것

- **전체 66문서 verify 는 돌리지 않았다**(조정자 지시 — 작은 실행만). 위 수는 8문서 + 합성 문서다.
- 코퍼스에서 대상이 없는 길(`rewrite.ccitt`·`rewrite.bpc1`·`whole.*`)과 B2⑤ 는 합성 문서 하나가 밟는다 — 실제 문서의 그런 그림은 확인하지 못했다. `whole.copy-limit` 은 합성 문서에도 없다(밟음 0).
- `/Mask` 명시 마스크의 칸 단언은 합성 문서의 한 쪽에서만 판정됐다(코퍼스 8문서에 `/Mask` 다시 쓰기 0).
- Chrome 앱 미리보기에서 다시 쓴 1·3성분 JPEG 의 칸 밖 성분 1 차(2.6)가 눈에 띄는지, 다른 뷰어(Acrobat·미리보기)에서 다시 쓴 그림·폼 사본이 원래와 같아 보이는지.
- 같은 쪽에서 같은 내용의 폼 사본이 두 번 생기는 경우(`nps-2024-sr-kor` 2묶음)는 판정하지 않고 기록만 했다.
- `samsungsdi-sr-2025-kr` 4쪽 계획 약 2초.
- Chrome 측정의 재현(짝 만들기·CDP 몰기가 저장소 밖)과 큰 그림·배율 1 측정은 과제 12 로 넘겼다(검토 M8).

## 3. 마무리 검증(과제 12) — 실행한 명령과 결과

- **커밋**: 모두 `0bdfdbb`(과제 12 앞 고침 2 끝 — 그 뒤 `src/` 는 바뀌지 않았다. 과제 12 는 문서만). 하나씩 혼자, `caffeinate -i` 아래에서 차례로 돌렸고,
  각 명령 시작 전에 `pgrep -fl "perf-stage4|verify-|decode-record"` 가 비어 있을 때까지 기다렸다(실행기 스크립트 — 커밋하지 않음).
  재현: 실행기는 저장소 밖 임시 폴더에 둔 작은 셸 스크립트다. 아래 표의 명령을 표의 차례대로 하나씩 `caffeinate -i /usr/bin/time -l` 아래에서 부르고,
  각 명령 앞에서 위 `pgrep` 이 빌 때까지 기다리며, 명령마다 표준 출력·오류를 로그 파일로 남기는 일만 한다. 같은 결과를 보려면 저장소 뿌리에서
  표의 명령을 같은 차례로 손으로 돌리면 된다(스크립트가 더하는 동작은 없다). 보고 파일은 각 명령이 `verification-out/` 아래에 스스로 쓴다.
- **표본**: `verify:redact` 는 문서 67(시험 문서 8 + `samples/public` 58 + 합성 문서 `synthetic-b2-paths.pdf` 1), `verify:images`·`verify`·`verify:objects` 는 B1 과 같은 66, `verify:lines` 는 71.
- 시간은 `/usr/bin/time -l` 의 real, 최대 RSS 는 같은 명령의 `maximum resident set size`(가장 큰 자식 프로세스 하나 — 스크립트가 따로 잰 값은 괄호).

| 차례 | 명령 | 결과 | 시간 · 최대 RSS |
|---|---|---|---|
| 1 | `npm test` | 5,782 통과 · 실패 0 | 34초 · 1,706MiB |
| 2 | `npm run typecheck` | 오류 0 | 0.9초 · 770MiB |
| 3 | `npm run build` | 성공. 첫 화면 JS `index-*.js` 1,324,912B(gzip 412,639B), 가리기 화면 덩어리 `redact-ui-*.js` 20,364B + CSS 3,091B, 그림 풀개 덩어리 `pdf.image_decoders-*.js` 52,622B 가 **따로** 나온다 — 6절 | 0.9초 · 521MiB |
| 4 | `npm run verify:redact` | 통과 67 · 실패 0 · INVALID 0 · SKIP 0 · 엔진이 열지 못함 0 · 영역 811(막힘 10 · 판정 801) · 공허 검사 PASS · B1 에서 열렸는데 막힘 0 · 종료 코드 0 — 4·5절 | 332초 · 1,671MiB(보고서 `maxRss` 1,687MiB) |
| 5 | `npm run verify:images` | 통과 39 · 실패 0 · INVALID 0 · SKIP 27 · 종료 코드 0(A·B1 과 같은 합). image-draws 쪽 중앙 0.4 · 최대 184.1ms, 미리보기 중앙 10.4 · 최대 175.6ms | 190초 · 1,179MiB |
| 6 | `npm run verify` | 다시 쓰기 통과 66 · 실패 0 · SKIP 0 · FLAKY 0, 편집 열 통과 66 · 실패 0 · SKIP 0 · ZIP PASS/PASS · FLAKY 0 · 종료 코드 0 | 683초 · 821MiB |
| 7 | `npm run verify:objects` | 통과 66 · 실패 0 · SKIP 0 · 종료 코드 0. 좌표 PASS(최대 오차 0.0354), 대조 변형 6 모두 잡음 | 816초 · 1,508MiB |
| 8 | `npm run verify:lines` | 통과 71 · 실패 0 · SKIP 0 · 종료 코드 0 | 1,590초 · 2,493MiB |
| 9 | `npm run perf:stage4`(3 의 빌드 뒤) | 목표 8/8(`perf.json` `verdict` 모두 참), 첫 화면 JS 1,324,912B(gzip 412,621B) | 339초 · 1,738MiB(`perf.json` 의 `maxRssMiB` 202 는 어미 프로세스) |

결과 파일: `verification-out/stage5b2/redact-2026-12-28.*`(같은 내용의 사본 `redact-2026-12-28-t12-final.*`), `verification-out/stage5a/images-2026-12-28.*`(사본 `-b2`),
`verification-out/roundtrip-2026-12-28.*`·`edits-2026-12-28.*`·`objects-2026-12-28.*`(사본 `-b2`), `verification-out/stage4c/report.*`·`perf.json`(사본 `-b2`).
B1 마무리 때의 같은 이름 파일은 덮기 전에 `-b1` 사본을 떠 두었다.

부하: 같은 PC 에서 다른 작업이 돌고 있어 부하 평균이 약 4~11 이었다(`uptime` — 실행 중 확인). 7절의 실제 Chrome 확인은 6(`verify`)이 도는 동안 했다(시간을 판정하지 않는 검증이라 겹쳤다 — 4·9 는 혼자).

### 3.1 지나온 실행(최종 결과가 아닌 것)

| 실행 | 결과 | 처리 |
|---|---|---|
| 과제 12 첫 전체 `verify:redact`(`aa17ee6`) — 보고 사본 `redact-2026-12-28-t12-run1.*` | 67문서 · PASS 64 · **FAIL 3**, 영역 811 · 막힘 10, 351초 | 과제 12 를 멈추고 조사·고침(과제 12 앞 고침 — 아래). `npm test`·typecheck·build 는 같은 날 통과(5,723 통과) |
| ① `mois-2025plan-coop` B2④ | 지운 그림의 `/Mask` 스트림이 자기 이름으로도 쪽 `/XObject` 에 올라 결과에 남음, `imageObjectsKept` 0 | **엔진 결함 — B1 부터 있던 틈**(5A 지우기·갈기에도 같은 틈). 딸린 그림(마스크·대체 그림, 재귀) 정리로 고침 — 스펙 11장 B2 항목 |
| ② `clik-nia-gdx-2024` B2④·③ | 같은 마스크 꼴 + 돌린 8×8 스텐실의 모서리에만 걸친 쓸모없는 사본(6b M3) + 그리기 15,808 쪽에서 "표본을 견주지 못함" | 마스크는 ① 과 같이 고침. 모서리는 엔진(평행사변형과 만나지 않으면 관계 없음, 바뀌는 표본이 없으면 다시 쓰지 않음). ③ 은 **검증기의 뽑기 상한** — 무손실은 PDF.js 길로, 그것도 안 되면 SKIP + 사람 확인 |
| ③ `samsung-sr-2025-kr` ①③ | form-line 영역에서 엔진이 쪽마다 2글자 더 뺌 | **검증기 D38 상자의 잘못**(전진이 음수인 공백 글자의 상자를 뒤집음) — 엔진 판정이 맞다 |
| 과제 12 앞 고침의 작은 실행(3문서 + 합성, `fcd3e79`·`48799fa`·`0bdfdbb`) | 고침 2 첫 돌리기에서 clik FAIL 1 번(같은 바이트 사본의 셈 — 검증기 `0bdfdbb` 로 고침), 마지막 4/4 PASS | 보고 `redact-2026-12-28-t12pre-*-only.*`. 변이 52/52 잡힘(`0bdfdbb`, 과제 12 앞 고침 2 보고 — 과제 12 에서는 다시 돌리지 않았다) |

### 3.2 최종 고침 뒤

최종 전체 검토의 I1(사본 정체)·I2(폼 사본 허용 목록)와 넘겨 둔 N7(마스크의 마스크)·과제 10 M7(진행 마무리 칸)·8c N1(읽지 못한 쪽 뒤 걷기)을 고친 뒤(스펙 11장 「최종 고침」),
같은 날 아래를 다시 돌렸다. 무거운 셋은 하나씩 혼자 `caffeinate -i /usr/bin/time -l` 아래에서, 시작 전 `pgrep` 이 빈 것을 보고 돌렸다. 부하 평균 약 8~13(다른 작업이 돎).

| 명령 | 결과 | 시간 · 최대 RSS |
|---|---|---|
| `npm test` | 5,788 통과 · 실패 0 | — |
| `npm run typecheck` | 오류 0 | — |
| `node --test scripts/verify/*.test.mjs` | 335 통과 · 실패 0 | — |
| `node scripts/verify/redact-mutations.mjs` | 변이 58 · 잡힘 58(R53~R58 새로 — 모두 적은 시험 파일이 잡음), 앞뒤 `src/` 깨끗함 | 52초 · 417MiB |
| `npm run verify:redact` | 문서 67 · PASS 67 · FAIL 0 · INVALID 0 · SKIP 0 · 영역 811(막힘 10 — glyph-width 8 · glyph-vertical 2) · 공허 검사 PASS · B1 에서 열렸는데 막힘 0 · 종료 코드 0. 기준별 PASS·SKIP 수와 공허 검사 표는 과제 12 와 같다 | 379초 · 1,553MiB(보고서 `maxRss` 1,577MiB) |
| `npm run verify:objects`(5A 길 `image-draw-uses.ts` 를 고쳐서) | 통과 66 · 실패 0 · SKIP 0 · 좌표 PASS(최대 오차 0.0354) · 대조 변형 모두 잡음 · 종료 코드 0 | 709초 · 1,433MiB |

- 결과 파일 사본: `verification-out/stage5b2/redact-2026-12-28-final-fix.*`(과제 12 의 `-t12-final.*` 는 그대로 둠), `verification-out/stage5b2/mutations-final-fix.json`, `verification-out/objects-2026-12-28-final-fix.*`.
- 성능 칸은 부하 탓에 과제 12 보다 느리다(그림을 다시 쓰는 쪽 계획 최대 4,543ms, 다시 쓰기 없는 쪽 최대 1,858ms, 미리보기 최대 291ms) — 판정하지 않는 기록이다(6절은 과제 12 수치 그대로).

**최종 고침 2(재검토 N1 — OBJR → 원래 폼) 뒤**, 다음 날 같은 방법으로 다시 돌렸다.

| 명령 | 결과 | 시간 · 최대 RSS |
|---|---|---|
| `npm test` | 5,791 통과 · 실패 0 | — |
| `npm run typecheck` | 오류 0 | — |
| `node --test scripts/verify/*.test.mjs` | 335 통과 · 실패 0 | — |
| `node scripts/verify/redact-mutations.mjs` | 변이 59 · 잡힘 59(R59 새로 — 적은 시험 파일이 잡음), 앞뒤 `src/` 깨끗함 | 58초 · 412MiB |
| `npm run verify:redact` | 문서 67 · PASS 67 · FAIL 0 · INVALID 0 · SKIP 0 · 영역 811(막힘 10 — glyph-width 8 · glyph-vertical 2) · 공허 검사 PASS · B1 에서 열렸는데 막힘 0 · 종료 코드 0. 기준별 표는 위와 같다 | 444초 · 1,401MiB(보고서 `maxRss` 1,485MiB) |

- 결과 파일 사본: `verification-out/stage5b2/redact-2026-12-29-final-fix2.*`, `mutations-final-fix2.json`.
- 그 앞의 한 번(`redact-2026-12-29-final-fix2-loadrun.*`)은 다른 작업이 부하 평균 약 17 로 돌던 때라 7문서가 **시간 한도**로 FAIL 했다(5,039초 — 판정 FAIL 은 0, 기준별 FAIL 0). 엔진 결과가 아니라 실행 환경 탓으로 보고,
  부하가 6 아래로 내려온 뒤 다시 돌린 위 결과를 최종으로 한다. `verify:objects` 는 이번 고침이 5A 길을 건드리지 않아(`build-structure-walk.ts` 는 가리기 구조 정리) 다시 돌리지 않았다.

## 4. 기준 결과(`verify:redact` — `redact-2026-12-28.md`)

문서 67 · PASS 67 · FAIL 0 · INVALID 0 · SKIP 0 · 영역 811(막힘 10 = 1.2%, 판정 801) · 종료 코드 0 · 실행 커밋 `0bdfdbb`.

| 기준 | PASS · FAIL · INVALID · SKIP | 비고 |
|---|---|---|
| ① 뺀 글자 | 67 · 0 · 0 · 0 | 폼 안 글자까지(D38 상자) |
| ② 추출 | 67 · 0 · 0 · 0 | |
| ③ 남은 원점 | 67 · 0 · 0 · 0 | |
| ④ 화소 | 67 · 0 · 0 · 0 | 손실 원본 다시 쓰기 상자 안은 node PDF.js 0 + poppler 평균 ≤ 2(2.2) |
| ⑤ 지운 그림 해시 | 40 · 0 · 0 · 27 | SKIP = 다 덮은 그림 영역 없음 |
| ⑧ 막힌 쪽 내용 | 3 · 0 · 0 · 64 | |
| B2② 폼 사본 | 4 · 0 · 0 · 63 | 사본 36개(한 쪽에서 같은 내용 두 번 2묶음 — `nps-2024-sr-kor`, 기록) |
| B2③ 다시 쓴 그림 | 22 · 0 · 0 · 45 | 다시 쓴 그리기 줄 308(PASS 306 · "바뀐 것 없음" 1 · SKIP 1 — 아래) |
| B2④ 옛 스트림 | 40 · 0 · 0 · 27 | 폼 줄 19 가운데 ambiguous 0 |
| B2⑤ 통째로 지움 | 1 · 0 · 0 · 66 | 합성 문서만(통째로 지움 3 = 3). 코퍼스는 0 = 0 |
| B2⑥ 인라인 | 2 · 0 · 0 · 65 | |
| B2⑦ 폼 안 글자 | 6 · 0 · 0 · 61 | form-line 영역 28 모두 열림 |

- **다시 쓴 그리기 308**: 그 가운데 248 은 `clik-nia-gdx-2024` 3쪽의 8×8 스텐실(1비트 Flate)이다. "바뀐 것 없음" 1 은 그 쪽의 한 스텐실 — 사전에 `/Name` 이 있어
  엔진이 건너뛰지 않고 원래와 같은 바이트의 사본을 썼다(과제 12 앞 고침 2 결정 — 누출 아님). 엔진의 "바뀌는 표본이 없으면 다시 쓰지 않음"은 이번 표본에서 한 번도 일어나지 않았다(검증기가 짝지은 결과로 봄 — 엔진 내부 셈은 따로 보지 않았다).
- **손실 원본 42줄**(DCT 31 · DCT 4성분 6 · JPX 5, 폼 안 3): node PDF.js 칸 밖 다른 화소 **모두 0**. poppler 성분 차 평균 최대 1.135(`bccard-user_sound_1703` 2쪽 296×246 DCT, 최대 25),
  그다음 1.034(`canonical-libreoffice-odf-2025` 4쪽), 0.809(`nps-2024-sr-kor` 1쪽 2315×1732 둘 — 최대 81, > 16 비율 2.2%). 엔진 셈의 `rewrite.lossy` 합은 38(쪽 사실 줄 — 그림 수, 검증기 줄은 그리기 수).
- **SKIP 1(사람 확인)**: `clik-nia-gdx-2024` 3쪽 DCT 1787×2527 — 쪽 그림 줄 15,811 이 `pdfimages` 뽑기 상한(400)을 넘어 poppler 표본을 뽑지 않았다. PDF.js 칸 밖은 0 이지만
  손실 원본의 poppler 평균을 볼 수 없어 PASS 로 세지 않았다. 쪽 판정은 PASS 로 보인다(SKIP 은 쪽 셈에서 PASS 보다 낮게 친다 — 보고의 「사람 확인」 목록에 오름).
- **줄여 푼 JPX 갈래(2.2)는 닿지 않았다**(`reduced` 0). 그 갈래의 poppler 통계는 기록할 것이 없다 — 8절 사람 확인.
- 마스크: SMask 칸 단언 PASS 4 · 손실 SMask 기록 4, `/Mask` 명시 마스크 PASS 1(합성 문서).
- 쪽 사실(엔진 셈의 합): 다시 쓴 그림 308 · 손실 38 · 깊이 바뀜 0 · 원래 6,382,084B → 다시 쓴 15,724,497B. 통째로 지움 decode-failed 1 · unsupported 1 · too-large 1(모두 합성 문서) · copy-limit 0.
- 남는 원래 그림·폼 셈(`imageObjectsKept`·`formObjectsKept` 가 0 이 아닌 문서): 그림은 `archives-palgan-20100507` 34 를 비롯해 15문서(그 밖은 1~4), 폼은 `deloitte-kr-ap-sust-01` 1 · `samsung-sr-2025-kr` 2 · `samsungsdi-sr-2025-kr` 2.
  B2④ 는 이 수가 남는 원래 객체 수와 같은지를 판정했다(PASS).

### 4.1 길 단위 공허 검사

판정 **PASS**. 대상이 있는데 밟음이 0 인 길은 없고 모자람도 0 이다.

| 길 | 고른 쪽에 있음(기록) | 대상 | 밟음 | 판정 |
|---|---|---|---|---|
| rewrite.flate | 15,912 | 259 | 259 | PASS |
| rewrite.dct | 150 | 37 | 37 | PASS |
| rewrite.jpx | 24 | 5 | 5 | PASS |
| rewrite.ccitt | 130 | 1 | 1 | PASS(합성) |
| rewrite.indexed | 32 | 5 | 5 | PASS |
| rewrite.bpc1 | 15,940 | 250 | 250 | PASS |
| rewrite.smask | 42 | 8 | 8 | PASS |
| rewrite.inForm | 4 | 4 | 4 | PASS |
| formCopy | 104 | 32 | 36 | PASS |
| formCopy.nested | 8 | 2 | 2 | PASS |
| whole.decode-failed | 0 | 셀 수 없음 | 1 | 기록만(합성) |
| whole.unsupported | 1 | 1 | 1 | PASS(합성) |
| whole.too-large | 1 | 1 | 1 | PASS(합성) |
| whole.copy-limit | 0 | 셀 수 없음 | **0** | 기록만 — 아무 실행도 밟지 않음(8절 사람 확인) |
| inline.half | 870 | 6 | 6 | PASS |
| inline.full | 870 | 12 | 12 | PASS |

- `rewrite.bpc1`·`rewrite.flate` 대상이 2.4절(작은 실행)보다 크게 는 것은 `clik-nia-gdx-2024` 3쪽 스텐실 248 때문이다. 쪽 전체 CCITT(스캔 문서)는 B1 그림 영역이 통째로 지워 `rewrite.ccitt` 의 코퍼스 대상은 여전히 0 이다.

## 5. 막힘(⑧)과 B1 견줌

영역 811 가운데 막힘 **10(1.2%)** — B1 마무리의 173/710(24.4%) 에서 줄었다. 막힌 영역이 있는 문서 3, 모든 영역이 막힌 문서 0.

| 까닭(첫 까닭 = 까닭 모두) | 영역 | 어디 |
|---|---|---|
| `glyph-width` | 8 | `koreascience-JAKO200145940696219` 1쪽 6(줄·그림·가운데·image-half·inline-half·inline-full), `arxiv-1706.03762` 1쪽 2(줄·가운데) — 쪽에 폭을 모르는 글자 |
| `glyph-vertical` | 2 | `nars-20210126-fsguu` 1쪽 2(줄·가운데) — 쪽에 세로 글꼴 글자 |
| 그 밖(`form-limit`·`content-unreadable`·`form`·`pattern` 등) | 0 | 표본에서 나오지 않음 |

- 까닭 모두(`byReasonAll`)도 같다 — 막힌 영역마다 까닭이 하나뿐이었다.
- **B1 에서 열렸는데 B2 에서 막힌 영역: 0**(`verification-out/stage5b1/redact-b1-baseline.json` 과 (문서, 쪽, 종류)로 견줌). B1 과 같은 종류(줄·가운데·그림) 영역 710(합성 문서 뺌) 가운데
  B1 은 537 이 열렸고 B2 는 703 이 열렸다. B2 에서도 막힌 7 은 위 `glyph-width`·`glyph-vertical` 쪽이고 B1 에서도 막혔다.
- B2 종류 영역(image-half 42 · form-line 28 · inline-half 8 · inline-full 8 · form-image-half 3)은 막힘 3(모두 `koreascience-JAKO200145940696219` 1쪽의 `glyph-width`).

## 6. 성능(스펙 9.2 — 기록)

`verify:redact`(Node 엔진 세션)와 빌드. 스펙 9.2 는 근거 측정이 없는 목표라 재서 적고, 넘은 곳은 사실대로 적는다. **넘은 곳은 고치지 않았다**(과제 12 는 문서만).

| 목표 | 잰 값 | 결과 |
|---|---|---|
| 그림을 다시 쓰지 않는 쪽의 계산 500ms | `redact-plan` 257쪽: 중앙값 43.8 · 최대 1,826.7ms, **500ms 넘는 것 11** | 중앙값 통과, 넘음 11 — 아래 |
| 그림 하나 풀기+다시 쓰기 3초 | 다시 쓰는 쪽의 계산 45쪽: 중앙값 152.9 · 최대 3,603.3ms, **3초 넘는 것 1**(`inha-2013-07` 1쪽), 500ms 넘는 것 10 | 쪽 계산으로 잼(그림 하나만 따로 재지 않음) — 아래 |
| 같은 쪽의 다음 미리보기 300ms | 첫 미리보기 299건: 중앙값 21.3 · 최대 278.8ms. 두 번째 299건: 중앙값 20.4 · 최대 278.8ms(`clik-nia-gdx-2024` 3쪽), **300ms 넘는 것 0** | 통과 |
| 첫 화면 JS | `index-*.js` **1,324,912B**(gzip 412,639B). B1 의 1,318,891B 보다 **+6,021B(+0.46%)**. `pdf.image_decoders-*.js` 52,622B 는 엔진 워커 덩어리(`worker-*.js`)만 `import()` 로 부르고 `index-*.js`·`index.html` 은 가리키지 않는다(빌드 산출물에서 확인). `redact-ui-*.js` 20,364B(B1 20,180B) | 기록 |

**500ms 를 넘은 다시 쓰기 없는 쪽(11)**: `samsungsdi-sr-2025-kr` 4쪽 1,826.7 · 1쪽 644.5, `nps-2024-sr-kor` 5쪽 622.6, `bccard-user_sound_1703` 5쪽 614.8, `samsung-sr-2025-kr` 4쪽 608.8 · 1쪽 598.6 · 2쪽 594.0,
`kostat-lib-000000011832` 7쪽 567.4 · 2쪽 564.0 · 3쪽 561.6, `mois-2024report` 4쪽 517.9.
**500ms 를 넘은 다시 쓰는 쪽(10)**: `inha-2013-07` 1쪽 3,603.3, `mois-2024report` 1쪽 1,415.5, `samsungsdi-sr-2025-kr` 5쪽 1,272.6, `bccard-user_sound_1703` 1쪽 744.8 · 2쪽 604.0,
`samsung-sr-2025-kr` 19쪽 680.9 · 29쪽 643.9, `clik-nia-gdx-2024` 3쪽 575.7, `nps-2024-sr-kor` 1쪽 519.9, `deloitte-kr-ap-sust-01` 1쪽 514.1.

까닭(값싸게 알 수 있는 것만 — 새로 조사하지 않고 원장·과제 보고의 측정을 옮김):
- **계산은 문서 단위다**(B1 D19′ 그대로): 쪽 하나의 계산도 상태의 전체 쪽 차례로 만들기 길을 돈다. 쪽이 많거나(`kostat-lib-000000011832` 312쪽 — B1 에서도 531.8ms) 객체가 많은 문서에서 커진다.
- `inha-2013-07` 1쪽 약 3.6초: 그 가운데 `ResourceWalk` 약 2.6초(원장 정책·성능 항목 — 묶기 뒤 남은 몫). 과제 12 첫 실행(`aa17ee6`)에서도 3,654ms.
- `samsungsdi-sr-2025-kr` 4쪽 약 1.8초(다시 쓰기 없음): 폼 읽기가 쪽마다 두 번(과제 8a M4)이고 7쪽 `readFormCalls` 482ms(과제 7 M6 — 풀린 폼 8.8MB 를 두 번 더 토큰화)와 같은 문서다. 4쪽만의 몫은 나눠 재지 않았다.
- 그 밖 500~750ms 쪽은 문서 단위 걷기와 폼 읽기 두 번으로 **추정**한다(쪽마다 나눠 재지 않음).
- 과제 12 첫 실행(`aa17ee6`)과 견주면 다시 쓰기 없는 쪽 최대 1,940 → 1,826.7ms, 넘는 쪽 9 → 11(부하 차이 안), 미리보기 최대 357 → 278.8ms. 과제 12 앞 고침의 탐침(바뀌는 표본 확인)이 눈에 띄는 비용을 더하지는 않았다(**추정** — 같은 PC 부하가 실행마다 다르다).
- 앞 단계 목표: 4단계 목표 8개 모두 통과(`perf.json`): 줄 정보 처음 읽기 457쪽 중앙값 4.3 · p95 31.0 · 최대 135.7ms, 미리 판정 391건 중앙값 5.4ms, 결과(copy) 319건 중앙값 11.9ms(B1: 4.0 · 28.4 · 67.3, 5.8, 12.4). A 의 그림 목록·미리보기 목표는 5 의 `verify:images` 값으로 A·B1 과 같은 판정(중앙값 통과 · 미리보기 300ms 넘음 0).

## 7. 실제 Chrome 확인

개발 서버(`npm run dev -- --port 5183 --strictPort`), Playwright 의 자기 새 탭(`about:blank` 에서 시작, 끝에 `about:blank`, 탭은 닫지 않음, 서버 끔). Chrome 159.
문서는 브라우저로만 열었다(사용자 파일로). 스크린샷 `verification-out/stage5b2/t12-*.png`. 내려받은 파일은 저장소 밖 임시 폴더에서 `pdfimages`·`pdftoppm`·`pdftotext` 로 봤다.

| 걸음 | 본 것 | 결과 |
|---|---|---|
| (a) 스캔 문서 `kostat-lib-000000001921`(777쪽, 쪽 전체 CCITT 2195×3039 1비트) 1쪽 가운데에 「영역 넣기」 가로 200 · 세로 330 · 너비 120 · 높이 40pt → [가리기 적용 (1)] | 확인 창 "적용할 수 있는 영역 1개", 지울 것 "그림 일부 지움 1개 — 그림을 풀어 영역 안 화소를 지우고 다시 씁니다", 머리 줄 「내려받을 파일 전체 기준(이미 적용한 영역 포함)」, 사실 줄 "다시 쓴 그림 데이터가 원래보다 약 11KB 큽니다". CCITT 는 무손실이라 손실 줄은 없다(맞음) | 확인(`t12-01-kostat-dialog.png`) |
| (a) [적용] → 내려받기 | 1쪽에 검은 상자, 둘레의 다시 쓴 그림은 원래와 같아 보임(`t12-02`). 내려받기 확인 "가린 영역의 내용을 파일에서 지웠습니다(그림 일부 지움 1개). 다시 쓴 그림 데이터가 원래보다 약 11KB 큽니다."(`t12-03`). 받은 파일: 777쪽, 1쪽 그림이 같은 크기 1비트의 새 객체(Flate)로 바뀜. 원본과 50dpi 회색 `pdftoppm` 비교에서 영역(+3화소) 밖 다른 화소 **0**, 영역 안쪽은 검정 | 확인 |
| (b) 폼 묶음 문서 `deloitte-kr-ap-sust-01` 2쪽(쪽 내용이 폼 안 — B1 은 `glyph-in-form` 으로 막던 꼴) "거버넌스에" 위(가로 376 · 세로 128 · 너비 39 · 높이 14pt) | **막히지 않고** 확인 창 "글자 8자 · 그림 일부 지움 1개", 사실 줄 "손실 압축 그림 1개를 다시 써 영역 밖도 미세하게 달라질 수 있습니다"·"약 1.9MB 큽니다"(쪽 바탕 사진 DCT) | 확인(`t12-04`) |
| (b) [적용] 뒤 글자층·찾기 | 2쪽 글자층에 "거버넌스에" 없음, 이웃 "영향력과" 있음. 찾기 "거버넌스에" 적용 전 2건 → 적용 뒤 1건(다른 쪽의 것), "영향력과" 1건. 뒤의 쉼표도 빠짐(판정 상자가 넓어 — D5, 더 지우는 쪽). 바탕 사진은 이어져 보임 | 확인(`t12-05`·`t12-06`) |
| (b) 내려받기 | 받은 파일의 `pdftotext`: "거버넌스에" 2 → 1, 2쪽 그 줄은 "…영향력과 리스크" 에서 끊김 | 확인 |
| (c) 인라인 문서 `archives-palgan-20060628` 1쪽 — 인라인 그림 하나의 왼쪽 절반, 다른 인라인 하나를 다 덮는 영역(과제 11 고르기의 자리) | 확인 창 "글자 2자 · 그림 그리기 1개 · 그림 일부 지움 1개", "약 13바이트 큽니다". 받은 파일 1쪽 그림 그리기 102 → 101 | 확인(`t12-07`·`t12-08`) |
| 진행률 이름 | `nps-2024-sr-kor` 1쪽(2315×1732 DCT 둘 위 영역): 화면 프레임마다 읽은 진행률 0% "문서를 여는 중" → 66% "가리기 계산 2/3" → 100% "가리기 계산 3/3" → 결과(468ms). `deloitte` 에서는 "문서를 여는 중" → "가리기 준비 중" → 결과(278ms). **값이 줄지 않음**. 100% 에서 결과까지 약 170ms 머묾(과제 10 M7 — 노트) | 확인(`t12-09`·`t12-10`) |
| 네트워크 | 첫 계산 전에는 그림 풀개 덩어리를 받지 않았고, kostat 의 첫 [가리기 적용] 뒤에 받음(개발 서버라 `pdfjs-dist_image___decoders…` 사전 번들 모듈 — 빌드에서는 `pdf.image_decoders-*.js`). 그 뒤 `jbig2.wasm`(CCITT 풀기). `openjpeg.wasm` 은 이번 계산에 JPX 가 없어 받지 않았다(풀개는 형식마다 늦게 부른다) | 확인(JPX 의 wasm 받기는 이번에 보지 않음) |
| 큰 다시 쓴 DCT 의 앱 길(과제 11 검토 M8) | `scripts/verify/redact-chrome-probe.mjs` 로 `nps-2024-sr-kor` 2626 0(ICCBased RGB DCT 2315×1732 + SMask) A(원래)·B(엔진 표본 Flate)를 **배율 1**(4,009,580화소)로: 다른 화소 **0**, 360ms. 양성 대조로 과제 11 의 `archives-palgan-20100507` 248 을 같은 세션에서 다시 재니 32,146화소 · 최대 1 · 평균 0.070(과제 11 값과 같음) | 확인(`chrome-redact/chrome-pixels-t12.json`). 0 인 까닭(이 그림이 브라우저 풀개 길을 타지 않는지 — ICC·SMask)은 확인하지 못했다 |
| 콘솔 | 오류 0, 경고 20(모두 `archives-palgan-20060628` 의 글꼴 이름 대체 경고 "Cannot substitute the font because of its name") | 확인 |

- 짝 PDF 는 `decode-record-child.mjs` 의 `pair` 와 같은 규칙으로 저장소 밖 보조 스크립트가 만들었다(`verification-out/stage5b2/chrome-redact/nps-2024-sr-kor.pdf-2626-0-{a,b}.pdf` — 쪽 크기 = 그림 화소).
- 확인하지 못함: 10초 문구·[취소](계산이 1초 안에 끝남 — 시험으로만), 풀개 불러오기 실패 문구(시험으로만), 낭독기(8절).

## 8. 사람 확인(스펙 9.3 B2, 그리고 B1·A·4단계의 남은 것)

**결과 칸이 비어 있으면 아직 하지 않은 것이다.** 자동화가 볼 수 없는 것만이다.

준비: `npm run dev -- --port 5183 --strictPort` 로 앱을 띄우고 7절의 문서(스캔 `kostat-lib-000000001921`, 폼 `deloitte-kr-ap-sust-01`, 사진 `nps-2024-sr-kor` 1쪽, 인라인 `archives-palgan-20060628`)에
영역을 그리고 [가리기 적용] → 확인 창 → [적용] 뒤 내려받는다. 사용자가 가진 실제 스캔 문서·폼 문서가 있으면 그것으로도 한 번 한다(그 파일은 저장소에 넣지 않는다).

| # | 할 일 | 볼 점 | 결과 |
|---|---|---|---|
| 1 | 다시 쓴 JPEG(DCT 1·3·4성분)이 있는 받은 파일을 **poppler 계열 뷰어**(예: Okular·Evince 등 poppler 를 쓰는 뷰어, 또는 `pdftoppm`)로 연다 | 검은 상자 둘레·그림의 색 경계에 원래와 다른 색 화소가 눈에 띄는가(코퍼스 측정: 색 경계 화소 최대 1.25%, 4성분 1.64% — 1.6절) | |
| 2 | 같은 파일을 **앱 화면(Chrome)** 에서 본다 | 다시 쓴 1·3성분 JPEG 의 영역 밖이 화소의 약 6~17% 에서 성분 ±1 다르다(2.6절 측정 — 큰 ICC RGB+SMask 그림은 0, 7절). 눈에 띄는가 | |
| 3 | 받은 파일을 **Adobe Acrobat Reader·macOS 미리보기**로 연다 | 다시 쓴 그림(스캔 CCITT·사진 DCT·스텐실·인라인)과 폼 사본이 원래와 같아 보이는가, 검은 상자 자리가 앱과 같은가, 오류·복구 안내 없음 | |
| 4 | **다른 추출기**로 폼 안 글을 찾는다 — Acrobat 「텍스트로 저장」, macOS 미리보기 복사, 가능하면 다른 PDF 라이브러리 | 폼 묶음 안에서 가린 글(예: deloitte 2쪽 "거버넌스에")이 어디에도 없음. 같은 폼을 그리는 다른 쪽의 글은 그대로 | |
| 5 | 확인 창과 내려받기 요약의 **문구**를 사람이 읽는다 — "그림 일부 지움 N개 — 그림을 풀어 영역 안 화소를 지우고 다시 씁니다"·"그림 통째로 지움 N개", 머리 줄 「내려받을 파일 전체 기준(이미 적용한 영역 포함)」, 쪽 사실 줄(통째로 지운 까닭·손실·깊이·커진 데이터·남는 폼), 풀개 불러오기 실패 "그림을 여는 기능을 불러오지 못해 일부 그림을 통째로 지웁니다. 다시 시도하면 달라질 수 있습니다" | 오해가 없는가(특히 "일부 지움"을 그림 전체가 지워졌다고, 머리 줄을 이번 영역만이라고 여기지 않는지) | |
| 6 | **합성 문서로만 덮은 길**: CCITT 다시 쓰기, 1비트 다시 쓰기, JBIG2(unsupported), 너무 큰 그림(too-large), 풀지 못하는 그림(decode-failed) — 실제 문서(스캔 JBIG2 문서 등)로 같은 영역을 그려 본다 | 다시 쓰기면 둘레가 원래와 같고, 통째로 지움이면 확인 창이 까닭을 보이고 그 그림이 받은 파일에 없음 | |
| 7 | **덮지 못한 길 copy-limit**(쪽당 다시 쓴 그리기 1,024 또는 채움 바이트 상한을 넘음) — 작은 그림을 아주 많이 그리는 쪽(예: `clik-nia-gdx-2024` 3쪽, 스텐실 약 15,800)을 넓은 영역으로 가린다 | 상한을 넘은 그리기가 통째로 지워지고 확인 창·요약이 copy-limit 까닭을 보이는가 | |
| 8 | **줄여 푼 JPX**(한 변 > 2048 인 JPX 를 일부 가림 — 표본에서 닿지 않음) | 다시 쓴 그림의 둘레가 원래와 같은가(poppler·Acrobat) | |
| 9 | **YCCK(4성분 Adobe 변환) DCT** — 코퍼스로만 덮음(합성 픽스처 없음) | 다시 쓴 그림의 색이 원래와 같은가(Acrobat·미리보기·앱) | |
| 10 | **손실 원본이 뽑기 상한을 넘은 쪽**: `clik-nia-gdx-2024` 3쪽 DCT 1787×2527(4절 SKIP) | 영역 밖이 원래와 같아 보이는가(poppler 뷰어·Acrobat) | |
| 11 | **남긴 원래 자료**(과제 8c P11): 읽지 못한 내용·폼이 원래 그림·폼을 그릴 수 있는 문서에서 가린다 | 확인 창의 "다른 곳에도 그려져 남는 그림"·"묶음 그림 N개는 … 원래 내용이 파일에 남습니다"가 실제로 남은 것과 맞는가 | |
| 12 | **구조 안전판이 뺀 태그**: 태그 있는 문서에서 가린 뒤 "접근성 태그(문서 구조 정보)를 모두 뺐습니다"가 나오는 경우 | Acrobat 「태그」 창에서 구조 트리가 없어졌는가, 그 알림이 나올 만한 경우였는가(코퍼스 탐침 10문서 0 — 드묾) | |
| 13 | **검증기 사각 — 바이트가 같은 서로 다른 그림 둘**(과제 12 앞 고침 2 `0bdfdbb`): 같은 바이트의 그림 객체 둘을 가진 문서에서 하나만 가린다 | 남은 원래 객체가 받은 파일에 실제로 있는지·없어야 할 것이 없는지(Acrobat 「이미지 내보내기」 등) | |
| 14 | **깊이 8 을 넘는 딸린 그림 사슬**(마스크의 마스크 …) | 남은 수 알림이 나오는가. 셈은 하한이다(상한 다음 한 층만 셈) | |
| 15 | 키보드·VoiceOver 로 확인 창을 지난다 | 진행률 "문서를 여는 중 → 가리기 준비 중 → 가리기 계산 n/N" 을 읽고, 결과 셈 줄·사실 줄을 한 번씩 읽음 | |
| 16 | (B1 의 남은 것) `stage5b1.md` 6절 1~8 | 그 표의 볼 점 | |
| 17 | (A·4단계의 남은 것) `stage5a.md`·`stage4a.md`·`stage4b.md`·`stage4c.md` 6절 | 그 표의 볼 점 | |

## 9. 한계와 알려진 것

**B2 의 설계 한계**(자세한 것과 B3 에 넘길 것은 `docs/stage5-notes.md` 「5단계 B2 를 마치며」, 스펙과 다르게 간 것은 스펙 11장 2026-12-28 묶음 B2 항목).

- **여전히 막는 영역**: 폭을 모르는 글자·세로 글꼴이 있는 쪽 전체(표본 1.2%), 폼 상한(`form-limit`), 읽지 못한 폼·내용, 무늬.
- **통째로 지우는 그림**: JBIG2·Indexed JPX(풀개를 켜지 않음), 너무 큰 그림, 풀지 못한 그림, 쪽당 사본 상한을 넘은 그리기.
- **다시 쓴 JPEG 의 영역 밖은 뷰어에 따라 미세하게 다르다**(node PDF.js 0 · poppler 평균 ≤ 2 · Chrome 앱 ±1 — 1.6·2.6·7절).
- **남기고 셈하는 것**: 다른 곳에서 그려지는 원래 그림·폼, 읽지 못한 내용이 그릴 수 있는 원래 객체(P11), 남은 그림과 나눠 쓰는 마스크(남은 수 1), 깊이 상한 밖 딸린 그림(하한).
- **copy 미리보기 바이트에는 원래 그림·폼 스트림이 남는다**(화면 표시용 — 내려받는 파일에는 없음).

**검증이 다 보지 못한 것.**

| 항목 | 비고 |
|---|---|
| copy-limit 길 | 아무 실행도 밟지 않음(8절 7) |
| CCITT·1비트·JBIG2·too-large·decode-failed | 합성 문서 하나로만(8절 6) |
| 줄여 푼 JPX | 표본에서 닿지 않음(8절 8) |
| 손실 원본의 poppler 칸 밖(뽑기 상한을 넘은 쪽) | `clik-nia-gdx-2024` 3쪽 하나 — SKIP + 사람 확인 |
| ③ 의 채움 값 | 칸 안이 "한 값"인지만 보고 채움 값과 견주지 않는다(갈래마다 색 변환을 다시 구현하면 엔진 D5 를 옮겨 적게 됨 — 노트) |
| ④ 의 같은 바이트 다른 객체 | 사본 줄이 그런 원래 객체를 가릴 수 있다(8절 13) |
| 검증기의 독립 | 다 듦·걸침 ε·자원 상속·칸 역행렬은 엔진·core 코드를 쓴다(2.2) |
| 다른 뷰어·다른 추출기·낭독기 | 8절 |
| 성능 목표 | 넘은 쪽을 기록만(6절) |
