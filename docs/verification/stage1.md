# 1단계 검증 기록 (2026-12-06, 수정 1차·최종 수정·수정 2차 2026-12-07)

1단계 편집기 뼈대의 마무리 검증(계획 과제 15)이다. 모든 경로는 저장소 기준 상대 경로다. 스크린샷과 검증 산출물은
`verification-out/`(git 제외)에 있다. 확인 환경: macOS, Node v26.7.0, Chrome 158.0.8127.108, poppler 26.08.0,
메모리 24GiB. 확인한 브라우저는 Chromium(Chrome 158) 하나뿐이다.

## 1. 실행한 명령과 결과

| 명령 | 결과 |
|---|---|
| `npm test` | 시험 756개 통과, 실패 0 (최종 수정 2차 뒤. 최종 수정 때 748개, 과제 15 수정 1차 때 730개) |
| `npm run typecheck` | 오류 0 |
| `npm run build` | 성공. 청크 500kB 초과 경고(PDF.js·엔진 번들 — 앞 과제부터 있던 것) |
| 꾸민 암호 문서(최종 수정 2차) | 17종(V0~V9·V3r·W1~W5·X0·X1, `src/engine/encrypt-safety.test.ts`): 암호 사전을 찾는 5종은 암호 문서로, 나머지 12종은 모두 거절(보기 전용). 표본 259개(fixture 4폴더 + `samples/public`)의 열기 판정은 수정 전과 같음(바뀐 문서 0) |
| `npm run verify` (최종 수정 뒤 1회) | 통과 66 · 실패 0 · SKIP 0, 종료 코드 0, 103초, PDF.js 다시 그려서 통과한 쪽 0 |
| `npm run verify` (연속 3회) | 3회 모두 통과 66 · 실패 0 · SKIP 0, 종료 코드 0, 110·147·127초(`/usr/bin/time`), 쪽 254개 비교, **PDF.js 다시 그려서 통과한 쪽 0·0·0** |

`npm run verify` 3회의 최대 RSS: 엔진·poppler 자식 프로세스 464·465·491 MiB, 헤드리스 Chrome 프로세스 전체 1,387·1,294·1,449 MiB.
결과 파일: `verification-out/roundtrip-<날짜>.md`·`.json`(같은 날 다시 돌리면 덮어쓴다).

## 2. 다시 쓰기 화소 검증 (`npm run verify`, 스펙 4.6 첫 기준)

방법: 문서마다 엔진의 `openDocument` → `buildDocument(…, { forceRewrite: true })`(변경이 없어도 전체 다시 쓰기 경로,
암호 문서는 같은 암호를 다시 건다) 결과를 원본과 쪽마다 그려 화소를 비교한다. 한 채널이라도 1 다르면 그 쪽은 다르다.

- poppler: `pdftoppm -r 100`. 그림은 PNG 대신 PPM(pdftoppm 기본 출력)으로 받아 디코더 없이 읽는다 — brief 의 `-png` 와 다른 점.
- PDF.js: 헤드리스 Chrome(`--disable-gpu`, 문서마다 새 임시 프로필)에서 저장소의 `pdfjs-dist` 6.5.438 을 앱과 같은 열기 옵션
  (`src/viewer/load-document.ts`)·같은 그리기 방식(`src/viewer/render-page.ts`, 출력 배율 1, 100/72 배율)으로 그리고
  브라우저 안에서 RGBA 를 비교한다. puppeteer·playwright 패키지를 쓰지 않고, 페이지가 결과를 로컬 서버로 POST 한다.
  Chrome 은 `CHROME_BIN` 을 먼저, 없으면 macOS·Linux·Windows 의 흔한 경로를 차례로 찾고, 못 찾으면 종료 코드 2.
- 대상: `spike/fixtures/pdf/` 일반 6종(en-times, ko-nanumgothic, ko-nanummyeongjo, ko-pretendard, ko-chrome-nanumgothic,
  ko-chrome-pretendard), 암호 2종(ko-nanumgothic-open 암호 `test1234`, ko-nanumgothic-restricted 암호 없이),
  `samples/public/*.pdf` 58개(문서당 앞 5쪽). 50MB 초과 없음(가장 큰 것 22.9MB).
- 대조(매번 먼저, 틀리면 종료 코드 2): 양성 3종 — en-times.pdf 1쪽에 50pt 검은 사각형(poppler 4,761 · PDF.js 5,039화소),
  0.1pt 검은 사각형(100dpi 에서 화소 하나보다 작다: 두 엔진 모두 1화소), 같은 자리 50pt 사각형의 불투명도 0.5 대 0.52
  (4,761 · 4,968화소) — 모두 다르다고 나와야 맞다. 음성 — 같은 파일 두 번: 두 엔진 0화소.
- 원본 그림이 빈(잉크 0) 쪽: 정말 빈 쪽일 수 있어 그 자체로는 실패로 하지 않고 수를 따로 센다(이번 3회 0쪽). 문서의 비교한 쪽이
  **모두** 비어 있으면 "같다" 가 아무것도 보여 주지 않으므로 SKIP("그려진 내용 없음").
- 메모리 보호: 문서마다 새 Node 자식 프로세스와 새 Chrome, 단계마다 120초 제한, RSS 상한 엔진 4GiB·Chrome 6GiB(넘으면 끄고 SKIP).

### PDF.js 그리기 흔들림과 처리

1. **GPU 경로**: 첫 실행에서 표본 10개가 PDF.js 로만 달랐다(poppler 는 모두 같음). 원본을 원본과 비교해도 7개 문서에서 6~4,243화소가
   달랐다 → 다시 쓰기가 아니라 GPU 캔버스가 같은 입력에도 다른 그림을 내는 것. `--disable-gpu` 로 소프트웨어 그리기를 쓴다.
2. **소프트웨어 경로에도 남는 흔들림**(검토에서 발견): `--disable-gpu` 로 원본 대 원본 58개 묶음을 세 번 돌리면 세 번 모두 문서 하나가
   달랐다(gimhae-p02552-202601 1쪽 3,248화소, samsungfire-ca_d54 2쪽 126화소). 그래서 "결정적으로 만들었다" 는 말은 틀렸다.
3. **원인 조사(2026-12-07)** — 한 Chrome 안에서 같은 PDF 를 두 번 열어 같은 쪽을 반복해 그리고 비교하는 하네스:
   - 차이 화소는 언제나 **안티에일리어싱 가장자리의 채널 값 ±1** 이다(gimhae: 표 가로선 5줄, samsungfire: 글자 윤곽). 최대 차이 1.
   - 한 쪽이 정확히 두 가지 그림 사이를 오간다(늘 3,248 또는 126화소). 같은 Chrome 안에서 반복하면 12번 중 5~8번 바뀐다.
   - PDF.js 가 캔버스에 보내는 호출 열(메서드·인자·속성 설정)을 기록해 해시했더니 그릴 때마다 같았다 — 그림만 달랐다.
   - 바꿔 봐도 그대로였던 것: PDF.js 의 15ms 나눠 그리기 시점(`Date.now` 고정으로 한 번에 그리기), 조각마다 작업 경계 넣기
     (`onContinue` + `setTimeout`), 그리기 전에 연산자 목록 미리 받기(`getOperatorList`), Chrome 플래그
     `--disable-skia-runtime-opts`·`--disable-features=CanvasOopRasterization`·`--disable-accelerated-2d-canvas`.
   - 결론: PDF.js 아래, Chrome 의 2D 캔버스 래스터에서 생기는 것으로 보고 이 저장소 코드로는 없애지 못했다(Chrome 내부 원인은 확인하지 못함).
4. **처리** — 기준(화소 하나)은 그대로 두고 판정에 다시 그리기를 넣었다(`scripts/verify/retry.mjs`): PDF.js 에서 다른 쪽은 새 Chrome 에서
   원본과 결과를 각각 새로 그려 최대 3번 더 비교한다. **한 번이라도 화소가 완전히 같으면 같다**(다시 그린 횟수를 보고서에 남긴다),
   **모두 다르면 다르다**. 통과는 결과 그림이 원본이 실제로 낸 그림 하나와 화소까지 같다는 뜻이다. 한계: 그리기 흔들림과 같은
   자리(안티에일리어싱 가장자리)·같은 크기(채널 ±1)의 차이는 원리상 구별하지 못한다. 반대로 "원본끼리도 다르면
   비결정으로 빼기" 는 그보다 큰 진짜 차이까지 숨길 수 있어 쓰지 않았다. 보고서 요약에 "PDF.js 다시 그려서 통과한 쪽" 수를 따로 적고 0 이 아니면 굵게 표시한다.
   - 실측: samsungfire-ca_d54 를 원본 대 원본으로 20번 돌리면 첫 비교가 3번 달랐고(126화소), 3번 모두 다시 그려 같아졌다(1회·2회·1회).
     gimhae 는 새 Chrome 마다 20번 중 0번. 양성 대조 3종은 매번 3번 다시 그려도 그대로 달랐다(0.1pt 의 1화소 포함).
5. **뜻**: PDF.js 검증은 GPU 를 끈 소프트웨어 그리기 경로 기준이다. 사용자 화면은 보통 GPU 로 그리며, 그 경로의 그림은 이 스크립트로 확인하지 않았다.

### 엔진

`buildDocument` 의 `forceRewrite` 옵션은 과제 4 에서 이미 있었고(`src/engine/build.ts`, 시험 `src/engine/build.test.ts`),
기존 다시 쓰기 경로를 그대로 탄다. 엔진은 고치지 않았다.

## 3. 보안 정책

정의는 `src/config/security-headers.ts` 한 곳. 빌드 meta CSP, `vite preview` 응답 헤더(`preview.headers`), `vercel.json`
(`node scripts/write-vercel-json.mjs` 로 생성)이 모두 여기서 나오고, `npm test` 가 `vercel.json` 이 정의와 글자 그대로 같은지 본다.

```
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; connect-src 'self';
object-src 'none'; base-uri 'self'; form-action 'none'
```

수정 1차에서 뺀 것(검토자가 하나씩 빼 본 결과 + 아래 흐름으로 다시 확인): `style-src 'unsafe-inline'`(React 의 style 속성과 PDF.js
글자층의 `element.style` 은 CSSOM 이라 CSP 가 막지 않는다 — 앱에 `<style>` 요소·HTML style 속성 없음), `worker-src 'self' blob:`
(두 워커 모두 같은 출처 파일. PDF.js 의 blob: 워커는 workerSrc 가 다른 출처일 때만), `img-src blob:`, `font-src 'self' blob: data:`
(PDF.js 는 FontFace API 에 글꼴 바이트를 직접 준다. data: @font-face 는 FontFace API 가 없을 때만). 남긴 것과 이유:
`'wasm-unsafe-eval'`(PDF.js wasm 디코더 — 빼면 위반 없이 JS 대체 디코더로 조용히 내려간다), `img-src data:`(index.html 의 빈 파비콘 `data:,`).

응답 헤더에는 위 정책 + `frame-ancestors 'none'`(meta 로는 걸 수 없음), `X-Content-Type-Options: nosniff`,
`Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`,
`Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`, `X-Frame-Options: DENY`.
캐시: `/assets/*`(해시 이름) `public, max-age=31536000, immutable`, `/`·`/index.html`·`/pdfjs/*`(해시 없음) `no-cache`.
단일 페이지라 rewrites 는 두지 않았다. **배포는 하지 않았다** — Vercel 에서 헤더가 실제로 붙는지는 배포 뒤 확인할 일이다.

### preview 에서 확인한 것(Playwright, 격리 컨텍스트)

| 확인 | 결과 |
|---|---|
| (가) 줄인 정책으로 en-times·ko-nanumgothic-open(암호)·ko-chrome-pretendard(Type 3)·ko-pretendard(Type 1)·koreascience-JAKO197511919886101(스캔, CCITT 그림)·nia-newsletter-b705261f(JPX 그림)·samsungfire-ca_d54 를 열고 찾기·세 번 눌러 선택·썸네일 끝까지 굴리기·내려받기 | 7문서 모두 동작(찾기 1/2·1/18·1/26, 선택 글 맞음, 내려받기 완료), 화면 CSP 위반 0, 콘솔 오류·경고 0(워커 포함) |
| wasm 디코더가 실제로 쓰이는가 | 스캔 문서에서 `/pdfjs/wasm/jbig2.wasm`, JPX 문서에서 `/pdfjs/wasm/openjpeg.wasm`·`qcms_bg.wasm` 을 받음. `*_nowasm_fallback.js` 요청 0 |
| 첫 화면부터 위반 듣기(`addInitScript`) | 첫 화면·JPX 문서 화면 위반 0, 스타일 정상 적용(배경색·썸네일 틀 크기·문서 틀 높이) |
| (나) 네트워크 요청 | 모든 흐름에서 다른 출처 요청 0 |
| (다) 화면·엔진 워커·PDF.js 워커 안에서 `fetch('https://example.com')` | 셋 다 막힘(줄인 정책에서 다시 확인) |
| 두 워커 안에서 `new WebSocket('wss://example.com')` | 둘 다 error, securitypolicyviolation `connect-src`(처음 확인) |
| 대조: 응답 헤더 CSP 만 지우고(meta 는 그대로) 워커 안 `fetch` | **두 워커 모두 외부 요청 성공**(opaque 응답). 화면 스레드는 meta 로 막힘 |

결론: meta CSP 는 워커를 보호하지 않는다. 배포에서 응답 헤더(`vercel.json`)가 빠지면 워커 안의 코드가 외부로 보낼 수 있다.
JBIG2 그림이 든 PDF 는 이 PC 의 표본에 없어 따로 확인하지 못했다(같은 wasm 경로 — jbig2.wasm 은 CCITT 스캔 문서에서 받았다).

개발 서버(`npm run dev`)의 `index.html` 에는 CSP 가 없다(HMR 과 충돌, 확인: 응답에 CSP 0건).

## 4. 라이선스 고지

- 번들은 원래 머리 주석을 지운다(PDF.js 의 `@licstart` 는 rolldown 의 legal comment 표지가 아니라 `output.comments.legal` 로도 남지 않고,
  엔진 워커에는 Photopea·Niklas·Andrew Dillon 같은 저작권 문자열이 0건). PDF.js 워커 파일(`assets/pdf.worker.min-*.mjs`)은 번들하지 않고
  복사하므로 머리 주석이 남는다.
- 대신: Vite `build.license` 로 `dist/THIRD-PARTY-LICENSES.md`(화면 번들만), 그리고 설치본에서 만드는 `public/THIRD-PARTY-NOTICES.md`
  (→ `dist/THIRD-PARTY-NOTICES.md`):
  - 10개 패키지(react·react-dom·scheduler·pdfjs-dist·@cantoo/pdf-lib·fflate·tslib·culori·node-html-better-parser·html-entities)의
    버전·라이선스·전문, `/pdfjs/` 자산 폴더의 라이선스 파일 목록, 옮겨 쓴 PDF.js 코드(`src/viewer/text-selection.ts`, `src/ui/TextLayer.css`).
  - **수정 1차에서 더한 "라이브러리 안에 품은 제3자 코드·자료"**(설치본 파일의 글을 그대로 옮김): UPNG.js(Photopea, MIT 전문 —
    `@cantoo/pdf-lib/src/packages/upng/LICENSE`), @pdf-lib/standard-fonts(Andrew Dillon 2018, MIT 전문), Adobe Core 14 AFM(ReadMe 와
    AFM 파일의 Copyright·Notice 줄), base64-arraybuffer(Niklas von Hertzen), pdf.js(Mozilla)·Xpdf(Glyph & Cog)에서 옮긴 스트림·암호 코드의
    머리 주석, pdfkit(Devon Govett)에서 옮긴 SVG 경로 코드, culori 안의 Björn Ottosson Okhsl·Okhsv 코드(MIT 전문), PDF.js 번들 머리 고지.
- **번들 대조 시험**(`scripts/third-party-notices.test.mjs`, 도우미 `scripts/bundled-sources.mjs`): 시험이 임시 폴더에
  `vite build --sourcemap` 으로 빌드해 소스맵의 sources 에서 번들에 실제로 들어간 node_modules 파일 312개(10개 패키지)를 뽑고,
  ① 고지 목록에 없는 패키지가 있거나 ② 들어간 파일의 저작권 줄("Copyright 2012 …", "Copyright (c) …")이 고지에 없으면 실패한다.
  확인: 품은 코드 항목 하나(Ottosson 또는 pdfkit)를 빼면 실패한다.
- `public/pdfjs/` 복사: cmaps(`LICENSE`), standard_fonts(`LICENSE_FOXIT`, `LICENSE_LIBERATION`), wasm(`LICENSE_*` 8개), iccs(`LICENSE`)가
  폴더째 복사되고, pdfjs-dist 의 `LICENSE`(Apache-2.0)도 `pdfjs/LICENSE` 로 복사한다(dist 에서 확인).

## 5. 접근성·키보드

| 항목 | 결과 | 근거 |
|---|---|---|
| 접근 가능한 이름 | 첫 화면·문서 화면(찾기 막대 열림)의 접근성 트리에서 이름 없는 대화형 요소 0 | Playwright ariaSnapshot |
| 탭 순서 | 도구 모음(한 칸, 안은 화살표) → 썸네일 → 문서 → (페이지 끝) → 도구 모음. 속성 칸은 1단계에서 포커스 받을 것이 없다. 찾기 막대가 열리면 입력란 → 이전 → 다음 → 닫기 → 문서 | 키보드 Tab 30회 기록(과제 14 수정 전) |
| 포커스 표시 | 모든 탭 정지점·도구 모음 버튼(aria-disabled 포함)에 2px 실선 `#1f5fd1`. 찾기 입력란은 감싼 칸이 표시 | `verification-out/task15/focus-1.png`~`focus-3.png`, `focus-findbar.png`, `focus-toolbar-disabled.png` |
| `prefers-reduced-motion` | 스피너 `spinner-turn 0.9s` → `none`, 스켈레톤 `skeleton-shimmer 1.4s` → `none`. 큰 문서를 여는 중 실제 썸네일 스켈레톤도 `none` | getComputedStyle |
| 쪽 `aria-busy` | **고침**: 보이는 쪽 가운데 아직 그림·실패가 없는 쪽만(`src/core/page-busy.ts`). 86쪽 표본: 여는 중 2개, 다 그린 뒤 0개(전에는 그리지 않은 쪽 전부) | 브라우저 계수 |
| 좁은 창 1000×630 | 넘침·겹침 0 | `narrow-1000x630-*.png` |
| 쪽 크기가 섞인 문서(최종 수정 F2) | 쪽 폭 625.5~634.15pt 16쪽 문서(`govinfo-FR-1936-03-14.pdf`)를 1000·900·861·860px 로 열면 처음부터 가로 막대 0(`scrollWidth = clientWidth`), 30프레임 동안 배율 한 값(진동 없음). 처음 맞춤은 가장 넓은 쪽 기준. [폭 맞춤]은 지금 보는 쪽 기준이라 1쪽에서 누르면 가장 넓은 11쪽 때문에 2px 막대가 생기고(의도, 547 = 가장 넓은 쪽 + 여백), 11쪽에서 누르면 막대 0. 처음 맞춤은 열 때 한 번이라 연 뒤 창을 줄이면 배율은 그대로다. 수정 2차: 가장 넓은 쪽 기준 배율이 첫 쪽 기준의 75% 아래면 첫 쪽 기준 — A4 5쪽 + 3370pt 도면 1쪽 문서를 1400px 로 열면 100%(최종 수정 때 25%) | `verification-out/final-fix-f2-1000.png`, `final-fix-r2-3-*.png` |
| 200% 확대(700px 등) | 1차 고침: 860px 이하에서 속성 칸 접기, 내려받기 이름은 화면에서만 숨김, 도구 모음이 이름 위로 넘치지 않게. **수정 1차**: [다른 파일 열기] 버튼이 더해진(73139e8) 머리줄에서 문서 이름이 700px 61px·640px 1px·배지 있는 문서 861px 9px 로 사라지던 것을, 이름이 8em 보다 좁아져야 하면 도구 모음이 아랫줄로 꺾이게 고침. 고친 뒤 1400·1000·900·861·860·800·700·640px(배지 있는 문서·없는 문서, 찾기 막대 열림) 모두 이름 125px 이상, 창 밖 단추 0, 쪽 맞춤 정상 | `fix1-header-*.png` |
| 휴대폰 안내(MobileNotice) | 조건은 `(pointer: coarse)` 이면서 폭 1024px 미만. 터치 390×844·1023×768 → 안내(파일 입력 없음), 터치 1100×800 → 일반 화면, 마우스 700px → 일반 화면. 마우스 창에는 최소 폭이 없어 640px(1280px 노트북 200%)도 지원 범위로 봤다 | `mobile-notice.png` |
| "보기 전용" 문구 | 사실 확인: 보기 전용으로 연 문서에서 찾기(1/2)·복사(클립보드에 글)·내려받기(원본과 바이트 같음) 모두 됨. 최종 수정(F1·F6·F14)에서 안내는 「이 문서는 보기 전용입니다. (이유) 보기·찾기·복사와 원본 파일 내려받기는 할 수 있고, 내용은 고칠 수 없습니다.」, 한국어 낱말 단위 줄바꿈(`keep-all`) | `view-only.png`, `verification-out/final-fix-f6-viewonly-1000.png` |

### 글자 대비(토큰, WCAG 2.x)

| 쓰임 | 색 | 대비 | 기준 | 판정 |
|---|---|---|---|---|
| 본문 글자 | text / surface | 16.52 | 4.5 | 충족 |
| 본문 글자(바탕) | text / bg | 15.15 | 4.5 | 충족 |
| 보조 글 | text-muted / surface | 6.15 | 4.5 | 충족 |
| 보조 글(바탕) | text-muted / bg | 5.64 | 4.5 | 충족 |
| 비활성 버튼(불투명도 0.55) | text×0.55 / surface | 3.75 | 예외(비활성) | - |
| 만드는 중 버튼(0.75) | text×0.75 / surface | 7.24 | 4.5 | 충족 |
| 오류 글 | danger / surface | 6.54 | 4.5 | 충족 |
| 오류 글(바탕) | danger / bg | 5.99 | 4.5 | 충족 |
| 배지·경고 안내 | warn-text / warn-bg | 7.36 | 4.5 | 충족 |
| 정보 안내 | info-text / info-bg | 9.10 | 4.5 | 충족 |
| 주 버튼 글자 | on-accent / accent | 5.81 | 4.5 | 충족 |
| 눌린 도구 버튼 그림 | accent / info-bg | 5.22 | 3 | 충족 |
| 포커스 링 | accent / surface · bg · warn-bg | 5.81 · 5.32 · 5.30 | 3 | 충족 |
| 입력란 테두리(**고침**) | control-border #868d98 / surface · bg | 3.35 · 3.07 | 3 | 충족(전에는 border 1.37) |
| 나눔선·패널 테두리 | border / surface | 1.37 | 장식 | - |
| 스켈레톤 | skeleton / surface | 1.23 | 장식 | - |

## 6. 수동 확인용 파일 (`verification-out/manual/`)

`npm run verify` 가 fixture 8종의 전체 다시 쓴 결과를 `<이름>.rewritten.pdf` 로 둔다(원본은 `spike/fixtures/pdf/<이름>.pdf`).

| 파일 | 암호 | 볼 점 |
|---|---|---|
| en-times.rewritten.pdf | 없음 | 영문 세 줄, Times 글꼴 모양 |
| ko-nanumgothic.rewritten.pdf | 없음 | 한글 세 줄(나눔고딕) |
| ko-nanummyeongjo.rewritten.pdf | 없음 | 한글 명조 |
| ko-pretendard.rewritten.pdf | 없음 | Pretendard(Type 1) 글자 |
| ko-chrome-nanumgothic.rewritten.pdf | 없음 | Chrome 이 만든 CID 글꼴 |
| ko-chrome-pretendard.rewritten.pdf | 없음 | Chrome 이 만든 Type 3 글꼴 |
| ko-nanumgothic-open.rewritten.pdf | 열기 암호 `test1234` | 암호를 묻는가, 같은 암호로 열리는가 |
| ko-nanumgothic-restricted.rewritten.pdf | 없음(원본은 편집 제한) | 결과에는 편집 제한이 없다(알려진 동작) |

macOS Quick Look 자동 확인(`qlmanage -t -s 800` → `sips` BMP): 원본과 결과 16개 그림이 모두 만들어졌고, 7종은 원본·결과의 비트맵이
바이트까지 같고 글자(흰색 아닌 화소 1,058~1,560개)가 보인다. ko-nanumgothic-open 은 원본·결과 모두 빈 그림 — Quick Look 이 암호를
물을 수 없어서이며, 미리보기 앱에서 암호를 넣어 여는 것은 확인하지 못했다(사람이 할 일).

## 7. 사람이 해야 하는 확인

한 줄에 하나씩: 무엇을 열고 무엇을 보면 되는지. 앱은 `npm run build && npm run preview` 뒤 http://localhost:5184 .

1. **다른 뷰어**: `verification-out/manual/` 8개 파일을 Chrome 내장 뷰어·macOS 미리보기·Adobe Acrobat Reader 로 열어 같은 이름의 원본
   (`spike/fixtures/pdf/`)과 나란히 놓고 글자·위치가 같은지 본다. ko-nanumgothic-open 은 암호 `test1234` 를 묻고 그 암호로 열리는지.
2. **한글 입력기**: 문서를 열고 ⌘/Ctrl+F → 찾기 칸에 "계약" 을 한글 입력기로 치다가 조합 중(받침 전)에 Esc 를 눌러 찾기 막대가 닫히지 않고
   조합만 끝나는지, 조합 중 Enter 가 다음 일치로 두 번 넘어가지 않는지.
3. **트랙패드**: 문서 영역에서 두 손가락 핀치로 확대·축소가 되고 화면 전체(브라우저 확대)가 아니라 문서만 커지는지, 빠르게 튕겨 굴린 뒤 관성
   스크롤 중 썸네일 선택·쪽 번호가 따라오는지, macOS 의 오버레이 스크롤 막대가 쪽 맞춤 크기를 가리지 않는지.
4. **Retina(dpr 2)**: Retina 화면에서 글자가 흐리지 않은지, 회전된 쪽이 있는 PDF 에서 찾기 밑줄·선택 강조가 글자에 맞는지.
5. **클립보드 붙여넣기로 열기**: Finder 에서 PDF 파일을 복사(⌘C)한 뒤 첫 화면에서 ⌘V — 그 파일이 열리는지.
6. **폴더·끌어 놓기**: Finder 에서 PDF 하나를 마우스로 끌어 첫 화면·편집 화면에 놓으면 열리는지, 폴더를 놓으면 알맞은 거절 안내가 뜨는지.
7. **백그라운드 탭**: 큰 문서(수백 쪽)를 열자마자 다른 탭으로 옮겼다가 돌아와 썸네일이 빠짐없이 붙어 있는지.
8. **암호 저장 제안**: 암호 문서를 열 때 Chrome 이 "비밀번호를 저장할까요" 를 띄우지 않는지.
9. **쪽 수가 어긋나는 실제 파일**: 엔진과 PDF.js 가 쪽 수를 다르게 세는 실제 PDF 가 있으면 열어 "보기 전용" 안내가 뜨는지(합성 파일로만 확인됨).
10. **스크린리더**: VoiceOver(macOS)·NVDA(Windows)로 첫 화면 → 파일 열기 → 도구 모음 → 찾기 → 안내 문구가 읽히는지.
11. **다른 브라우저·OS**: Safari·Firefox·Edge, Windows 에서 열기·찾기·복사·내려받기·확대(Windows 의 Ctrl+휠·Ctrl+O)·좁은 창.
12. **큰 실문서**: 3,000쪽 안팎의 실제 PDF 를 열어 스크롤·썸네일·찾기가 멈추지 않는지(합성 문서로만 확인됨).
13. **느린 PC**: 느린 PC 에서 큰 문서를 열 때 "확인하지 못했습니다"(진단 1.5초 마감) 안내가 얼마나 자주 뜨는지.
14. **배포한다면**: 배포 뒤 응답 헤더(CSP·nosniff 등)가 `vercel.json` 대로 붙는지, 워커 스크립트(`/assets/*.js`·`*.mjs`) 응답에도 CSP 가 있는지
    (`curl -sI <주소>/assets/<워커 파일>`).
15. **이 프로젝트의 라이선스** — 정해지지 않음(LICENSE 파일 없음).
16. **fixture PDF 에 든 글꼴 부분집합**(판단·삭제하지 않고 목록만): `BAAAAA+TimesNewRomanPSMT`(TrueType), `BAAAAA+NanumGothic`(TrueType),
    `AAAAAA+NanumGothic`(CID TrueType), `BAAAAA+NanumMyeongjo`(TrueType), `BAAAAA+Pretendard-Regular`(Type 1),
    `AAAAAA+Pretendard-Regular`(Type 3). 저장소에 올린 fixture 에 이 글꼴 조각이 들어 있어도 되는지 사람이 판단한다.
17. PDF.js 표준 글꼴 중 Liberation 글꼴(`pdfjs/standard_fonts/LICENSE_LIBERATION` — GPLv2 + 예외 조항의 옛 Liberation 라이선스)을
    그대로 배포해도 되는지 법적 검토가 필요하면 사람이 한다.
18. **고지 원문 확인**(설치본에 원문이 다 없음): base64-arraybuffer 와 pdfkit 의 MIT 전문(패키지에는 저작권 줄과 라이선스 이름만) —
    각 원 저장소의 LICENSE 를 확인해 고지에 보탤지 판단. (Adobe Core 14 AFM ReadMe 는 패키지의 MustRead.html 에 고지 문단이 끝까지 있다.
    끝의 "Col" 은 흰 글자로 숨긴 찌꺼기라 고지에서 뺐다.)

## 8. 확인하지 못한 것

과제마다 "미확인" 으로 남긴 것(`.superpowers/sdd/2026-12-06-stage1-editor-skeleton/progress.md`)을 모았다. 사람이 할 수 있는 것은 7절에 절차가 있다.

| 항목 | 과제 | 비고 |
|---|---|---|
| Chromium 외 브라우저(Safari·Firefox·Edge), Windows(Ctrl 키·Ctrl+O·Ctrl+휠) | 7·10·12·13·14 | 확인한 것은 macOS Chrome 158 뿐 |
| 실제 한글 입력기 조합 중 Esc·Enter | 13 | |
| 실제 트랙패드 핀치·관성 스크롤·터치, 오버레이 스크롤 막대 화면 | 10·13 | |
| Retina(dpr 2) 실기, 회전 쪽의 찾기 밑줄 | 13 | 과제 13 검토의 재현 비교는 dpr 1·2 흉내로 함 |
| 실제 클립보드 붙여넣기로 열기 | 7·8 | |
| 실제 OS 폴더 놓기·실제 마우스 끌어 놓기, 실제 OS 파일 선택 창 | 7·8·12·14 | |
| 백그라운드 탭에서 썸네일 붙이기 | 11 | |
| Chromium 암호 저장 제안 | 8 | |
| 쪽 수 불일치 실파일 | 8 | |
| 스크린리더 낭독 | 7·8·11·12 | 이 과제에서는 접근성 트리(이름·역할)만 확인 |
| 3,000쪽 실문서 | 9·11 | 실문서는 777쪽까지 |
| 저장 창에서 취소 | 14 | 브라우저가 알려 주지 않아 내려받기 시작을 저장으로 본다(한계) |
| 느린 PC 에서 진단 시간 마감(1.5초) | 5 | 이 PC 에서만 |
| HISTORY_LIMIT 으로 저장 지점이 잘리는 화면 경로 | 14 | 단위 시험만 |
| 실제 Vercel 배포의 헤더 | 15 | `vite preview` 의 같은 헤더로만 |
| PDF.js 의 GPU 그리기 경로에서 다시 쓰기 결과가 같게 보이는지 | 15 | 소프트웨어 그리기(`--disable-gpu`)로만 |
| 흔들림의 Chrome 내부 원인 | 15 | PDF.js 아래(캔버스 래스터)라는 데까지 |
| JBIG2 그림이 든 PDF 의 CSP·wasm 경로 | 15 | 표본 없음(CCITT 스캔에서 jbig2.wasm 사용은 확인) |
| 다시 쓴 암호 문서를 macOS 미리보기에서 암호로 열기 | 15 | Quick Look 은 암호 문서를 그리지 못함 |
| `npm run verify` 의 SKIP 경로(크기·엔진이 열지 못함·시간·메모리 초과·그려진 내용 없음) | 15 | 표본에서 나오지 않아 단위 시험(`scripts/verify/judge.test.mjs`)으로만 |
| 고침 전 700px 화면 스크린샷 | 15 | 덮어씀 — 측정값만 있음 |
| userUnit ≠ 1 인 쪽의 화면 표시 | 9 | 단위 시험(`page-layout`·`zoom`)만. 표본에 userUnit 이 1 이 아닌 문서가 없다 |
| 과제 9 검토 M4(한 변 32,767px 상한)의 화면 경로 | 9 | 계산은 단위 시험·검토 실측. 그런 크기의 실제 쪽을 앱에서 열어 보지는 않았다 |
| 쓸 수 없는 쪽 크기(1e300 등)가 화면에 있을 때 문서 영역 `aria-busy` | 9 | 그런 문서를 만들지 못해 코드 읽기로만(과제 9 검토 N2 — 최종 검토에서 해소 확인) |
