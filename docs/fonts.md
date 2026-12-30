# 보유 글꼴

3단계 "새로 넣기"의 텍스트 상자·글자 서명이 쓰는 글꼴 다섯 개다(스펙 `docs/superpowers/specs/2026-12-13-stage3-insert-new-design.md` 6장).
파일은 `public/fonts/` 에 커밋해 같은 출처로 배포한다(계획 설계 결정 24). 이름 규칙: `<이름>.<sha256 앞 8자리>.<실제 형식의 확장자>`.
받은 날: 2026-12-13. 확인 근거: `docs/superpowers/spike/2026-12-13-stage3-precheck-results.md` 의 (b).

## 목록

| 열쇠 | 파일 이름 | 출처 | 판(`name` 표 version) | 형식 | 라이선스 | 바이트 | sha256 |
|---|---|---|---|---|---|---:|---|
| `sans-400` | `noto-sans-kr-400.69975a0a.otf` | `https://github.com/notofonts/noto-cjk/blob/main/Sans/SubsetOTF/KR/NotoSansKR-Regular.otf`(파일 마지막 변경 커밋 `165c01b46ea533872e002e0785ff17e44f6d97d8`) | Version 2.004;hotconv 1.0.118;makeotfexe 2.5.65603 | OpenType/CFF(CID) | SIL OFL 1.1 | 4,644,748 | `69975a0ac8472717870aefeab0a4d52739308d90856b9955313b2ad5e0148d68` |
| `sans-700` | `noto-sans-kr-700.5a6ceb28.otf` | `https://github.com/notofonts/noto-cjk/blob/main/Sans/SubsetOTF/KR/NotoSansKR-Bold.otf`(같은 커밋) | Version 2.004;hotconv 1.0.118;makeotfexe 2.5.65603 | OpenType/CFF(CID) | SIL OFL 1.1 | 4,816,044 | `5a6ceb287ed2fc6cfc6213144ebea68cbd94b20fc9eb873d8486493bf02d9bda` |
| `serif-400` | `noto-serif-kr-400.5ea012e1.otf` | `https://github.com/notofonts/noto-cjk/blob/main/Serif/SubsetOTF/KR/NotoSerifKR-Regular.otf`(파일 마지막 변경 커밋 `9b0f1436e455d902de067a2501422e5dc71ad16b`) | Version 2.003;hotconv 1.1.1;makeotfexe 2.6.0 | OpenType/CFF(CID) | SIL OFL 1.1 | 7,669,020 | `5ea012e15cb7eacc1f680aee1703f3b164791b1443ea3e52b65080cca5d179cf` |
| `serif-700` | `noto-serif-kr-700.26340860.otf` | `https://github.com/notofonts/noto-cjk/blob/main/Serif/SubsetOTF/KR/NotoSerifKR-Bold.otf`(같은 커밋) | Version 2.003;hotconv 1.1.1;makeotfexe 2.6.0 | OpenType/CFF(CID) | SIL OFL 1.1 | 7,910,236 | `263408609ef416d597718ea91055379867d3e7086fa32f049996995d4e715e55` |
| `pen-400` | `nanum-pen-script-400.6f0d1ab2.ttf` | `https://github.com/google/fonts/blob/main/ofl/nanumpenscript/NanumPenScript-Regular.ttf`(파일 마지막 변경 커밋 `16680f8688ffcd467d2eb2146a9ce0343404581d`) | Version 1.10 | TrueType | SIL OFL 1.1 | 3,201,664 | `6f0d1ab29c7894010dc88831fb7a0a51edb79136e450344183de5b1a8b52bd43` |

합계 28,241,712 바이트(약 26.9MiB).

PostScript 이름(fontkit `postscriptName`, 계획 결정 8 의 `/BaseFont` 에 쓴다): `NotoSansKR-Regular`, `NotoSansKR-Bold`, `NotoSerifKR-Regular`, `NotoSerifKR-Bold`, `NanumPen-Regular`.
모두 `unitsPerEm` 1000. ascent/descent: Sans 1160/−288, Serif 1151/−286, 나눔펜 800/−200.
다섯 모두 `OS/2` `fsType` 의 `noEmbedding`·`viewOnly`·`editable`·`noSubsetting`·`bitmapOnly` 가 거짓이다(= 설치 가능 삽입. fontkit 으로 읽음) — 문서에 넣기·부분 글꼴을 막지 않는다.
실험 (b) 가 찍은 2,449자(KS X 1001 한글 2,350자·라틴 62자·기호 37자) 가운데 나눔펜글씨에 없는 글자는 `–—…·€` 5자, Noto 네 개는 0자다. 그 밖의 글자는 아래 "덮는 범위".

## 덮는 범위

세는 법: `spike/exp3/g-coverage.mjs`(`cd spike && node exp3/g-coverage.mjs`). 글꼴마다 fontkit 으로 열어 범위 안의 **배정된** 코드 포인트(유니코드 일반 범주 `Cn` 이 아닌 것)마다 `hasGlyphForCodePoint` 를 부른다 — cmap 에 그 글자가 있는지만 보고, 글리프 모양이 비었는지는 보지 않는다.
KS X 1001 은 EUC-KR 두 바이트(행·열 0xA1–0xFE)를 `TextDecoder("euc-kr")` 로 풀어 U+FFFD 를 뺀 글자로 센다: 한글 = 행 0xB0–0xC8, 한자 = 행 0xCA–0xFD, 기호 = 행 0xA1–0xAF(호환 자모·가나·그리스·키릴·로마 숫자·괘선·단위를 함께 담는다). 사용자 정의 행 0xC9·0xFE 는 뺀다(디코더가 사용자 영역 글자로 풀어 준다).
"흔한 기호"와 "그림 글자"는 손으로 고른 목록이다(스크립트의 `COMMON`·`EMOJI`).

| 묶음 | 전체 | Noto Sans KR(400·700 같음) | Noto Serif KR(400·700 같음) | 나눔펜글씨 |
|---|---:|---:|---:|---:|
| KS X 1001 한글 | 2,350 | 2,350 | 2,350 | 2,350 |
| 현대 한글 음절 U+AC00–D7A3 | 11,172 | 11,172 | 11,172 | 11,172 |
| 한글 호환 자모 U+3130–318F | 94 | 94 | 94 | 93 |
| 한글 자모 U+1100–11FF | 256 | 256 | 256 | 0 |
| 기본 라틴 U+0020–007E | 95 | 95 | 95 | 95 |
| 라틴-1 보충 U+00A0–00FF | 96 | 96 | 96 | 10 |
| 라틴 확장-A U+0100–017F | 128 | 30 | 30 | 0 |
| 그리스 U+0370–03FF | 135 | 49 | 49 | 0 |
| 키릴 U+0400–04FF | 256 | 66 | 66 | 0 |
| KS X 1001 기호(행 0xA1–0xAF) | 986 | 952 | 952 | 470 |
| KS X 1001 한자 | 4,888 | 4,885 | 4,883 | 0 |
| CJK 통합 한자 U+4E00–9FFF | 20,992 | 8,138 | 8,138 | 0 |
| 히라가나 U+3040–309F | 93 | 93 | 93 | 0 |
| 가타카나 U+30A0–30FF | 96 | 96 | 96 | 0 |
| 흔한 기호(손으로 고른 87자) | 87 | 79 | 79 | 29 |
| 그림 글자(손으로 고른 12자) | 12 | 0 | 0 | 0 |
| 이모티콘 U+1F600–1F64F | 80 | 0 | 0 | 0 |

대표적인 **없는 글자**(전체 목록은 스크립트 출력·`spike/out/exp3/g/coverage.json`):
- Noto 네 개 공통:
  - 라틴 확장-A 98자 없음 — 동유럽 글자 `Ą ą Ć ć Č č Ę ę Ğ ğ İ ı Ł ł Ő ő Ř ř Ś ś Š š Ž ž` 등. 있는 30자는 `Ā ā Ă ă Đ đ Ē ē Ě ě Ĩ ĩ Ī ī Ń ń Ň ň Ō ō Ŏ ŏ Œ œ Ũ ũ Ū ū Ŭ ŭ`(KR 부분집합 — 병음·베트남어 쪽 글자). 라틴-1 의 `é ß ñ ü ç` 는 있다.
  - KS X 1001 기호 34자 없음: `∼ ≒ ˘ ˝ ˚ ˛ ː ◈ Ħ Ĳ Ŀ Ł Ŧ Ŋ ⅓ ⅔ ⅛ ⅜ ⅝ ⅞ ħ ı ĳ ĸ ŀ ł ŧ ŋ ŉ ⁿ ₁ ₂ ₃ ₄`.
  - 흔한 기호 가운데 `✔ ✗ ✘ ☐ ☑ ☒ ≒ ∼` 없음(`✓` 는 있다). `€ – — … · • ※ → ○ ● □ ■ ☆ ★ ♥ © ® ™ ① ⑳ ㈜ ㉠ 「」『』《》〈〉【】` 은 있다.
  - 그림 글자(이모지) 없음. 그리스·키릴은 KS X 1001 에 든 기본 글자만 있다.
- KS X 1001 한자: Sans 3자 없음(U+9699 `隙`, 호환 한자 U+F95F·U+F9AA `寧`), Serif 5자 없음(호환 한자 U+F901 `更`·U+F95F·U+F965 `便`·U+F9AA·U+F9DE `吏`). 호환 한자는 KS X 1001 의 같은 모양 다른 독음 자리를 유니코드 호환 영역으로 옮긴 것이다. CJK 통합 한자는 20,992자 가운데 8,138자만 있다(KR 부분집합 — 중국 간체자 등은 없다).
- 나눔펜글씨(`pen-400`):
  - 한글은 완성형 11,172자와 호환 자모가 다 있다(채움 문자 U+3164 하나만 없음). 한글 자모(U+1100 옛한글 포함)·한자·가나·라틴 확장·그리스·키릴은 없다.
  - 라틴-1 보충은 10자만 있다(`¢ £ ¥ § © ° ± ¶ × ÷`). U+00A0 줄바꿈 없는 공백·`é`·`ü`·`®` 등은 없다.
  - KS X 1001 기호 516자 없음(`、 。 · … 〈〉《》「」『』【】 ≤ ≥ ※ ☆ ★ ○ ● ◎ □ ■ △ ▲ → ← ↑ ↓` 등).
  - 흔한 기호 87자 가운데 58자 없음(`€ – — … · • ※ → ○ ● ① 「」` 등).

앱에서: 고른 글꼴에 없는 글자는 `sans-400` 으로 찍고, `sans-400` 에도 없는 글자는 찍지 못한 글자(`.notdef`)로 남아 "찍지 못한 글자" 알림 대상이 된다(계획 결정 7, 스펙 5.4). 위 표에서 그런 글자는 Noto Sans KR 의 없는 글자 — 특히 체크 상자 `☐ ☑ ✔`, 동유럽 라틴, 물결 `∼`(U+223C, KS X 1001 의 물결표. 전각 `～` U+FF5E 는 있다), 이모지다. 과제 7·15 의 시험 글자는 이 목록에서 고른다.

## 형식과 넣는 방법의 제약

- **Noto 네 개는 OpenType/CFF(`.otf`)다.** 계획은 "정적 TrueType"을 가정했으나 Noto Sans KR·Noto Serif KR 의 정적 TrueType 판은 공식 배포처에 없다(`google/fonts` 는 가변 `[wght].ttf` 만, `notofonts/noto-cjk` 는 정적 OTF/OTC·가변만 — 2026-12-13 확인).
- **가변 판은 쓰지 않았다.** 가변 `NotoSansKR[wght].ttf`·`NotoSerifKR[wght].ttf` 의 기본 인스턴스는 가장 가는 굵기(Thin·ExtraLight)이고, `embedFont` 에 이름 붙은 인스턴스(`postscriptName: "Regular"/"Bold"`)를 주면 부분 글꼴은 fontkit 오류(`First argument to DataView constructor must be an ArrayBuffer`)로 실패하며, 통째 넣기는 가변 파일을 그대로 넣어 뷰어가 Thin 으로 그린다(PDF.js 잉크: 가변 "Regular" 134,565 / 정적 Regular OTF 177,478 / 정적 Bold OTF 218,076). 그래서 보통·굵게를 맞게 넣지 못한다.
- **다섯 모두 `embedFont(바이트, { subset: true, customName })` 로만 넣는다.** 정적 OTF 의 부분 글꼴은 `FontFile3` `/CIDFontType0C` 로 맞게 들어가고, 부분/통째 사이 화소(PDF.js 1·2배, poppler 72·144dpi)와 `pdftotext` 글이 같았다.
  통째 넣기(`subset: false`)는 **쓰지 않는다**: `@cantoo/fontkit` 의 글꼴 객체에 `cff` 속성이 없어 `@cantoo/pdf-lib` 의 `CustomFontEmbedder.isCFF()` 가 거짓이 되고, OTF 파일 전체가 `FontFile2`(`/CIDFontType2`)에 들어간다 — TrueType 자리에 CFF 가 든 규격 밖 PDF 다.
- 가변 글꼴이 아니므로 `embedFont` 에 `postscriptName` 을 주지 않는다(단일 글꼴에서는 가변 인스턴스 이름으로 해석된다).
- **`/BaseFont` 태그는 부분 글꼴의 글리프 차례에서 뽑는다**(`src/engine/subset-font.ts`). 저장한 파일을 다시 열어 글을 더하면 같은 글꼴의 다른 부분 글꼴이 한 파일에 들어가므로 고정 태그를 쓰지 않는다.
- **되읽기 한계**: PDF 는 글리프 하나에 ToUnicode 를 하나만 줄 수 있어서, 한 글리프를 여러 글자가 나눠 쓰면(Noto Sans 699·Serif 691 글리프, 대표 아닌 글자 Sans 723·Serif 716자, 나눔펜 0) 찾기·복사는 대표 글자로 된다(고르는 규칙은 `src/engine/glyph-canon.ts`). 되읽기는 앞서 쓴 글과 무관하다.
  - 호환 한자 → 통합 한자: 찍을 때는 호환 한자 그대로 찍지만(`printable`) 같은 글리프의 통합 한자로 되읽힌다. KS X 1001 의 호환 한자 268자 가운데 266자가 그렇다(나머지 2자는 Noto Sans 에 없어 .notdef, Serif 에 없는 3자는 Sans 로 찍혀 마찬가지로 바뀐다) — 대응 통합 한자도 KS X 1001 에 있어 "EUC-KR 글자 우선" 규칙보다 앞선 "NFC 로 안 바뀌는 글자" 규칙이 통합 한자를 고른다. 한국어 입력기로 독음을 골라 넣은 한자(樂 → U+F914 등)도 여기에 든다.
  - EUC-KR(KS X 1001) 글자 우선은 NFC 규칙 다음에 갈린다: `～`·`／`·`晩`(Sans) 은 그대로, `〜`→`～`, `∕`→`／`, `➀`→`①`, U+2011→U+002D. KS X 1001 안에서 그대로 되읽히지 않는 것은 위 호환 한자 266자와 Å U+212B·Ω U+2126(찍을 때 NFC 로 U+00C5·U+03A9), SHY U+00AD(폭 0 이라 찍지 않음)다.
  - 합자: 여러 글자를 찍어 cmap 글리프 하나가 나오면 그 글자열로 되읽힌다(글꼴의 합자 표와 NFKC 에서 후보를 얻어 찍어 확인). Sans·Serif 넷에서 129글리프 — ff·fi·fl·ffi·ffl, `——`·`———`(⸺·⸻ 글리프), `〳〵`·`〴〵`(〱·〲), 옛한글 자모 조합 120(ᄀᄃ → ᅚ 등). 그래서 직접 친 ﬁ·⸺·〱·ᅚ 는 낱자(fi·——·〳〵·ᄀᄃ)로 되읽힌다.
  - `/ActualText` 는 pdftotext 만 따르고 PDF.js `getTextContent` 가 따르지 않아 넣지 않았다. 글꼴에 없는 글자(.notdef)는 U+FFFD 로 되읽힌다.
- **기울어진 상자의 글 확인은 `pdftotext -raw` 로 한다** — 보통·`-layout` 모드는 기울어진 줄의 차례를 섞는다(poppler 의 배치 추정, 상자 30°·300° 에서 확인). 곧은 상자는 세 모드 모두 맞다.

## 라이선스

다섯 모두 SIL Open Font License 1.1. 원문을 `public/fonts/` 에 글꼴 집안별로 둔다(OFL 조건 2 — 배포물에 저작권 표시와 라이선스를 함께).

| 파일 | 원문 출처 | 원문 첫 줄(저작권·예약 이름) |
|---|---|---|
| `OFL-noto-sans-kr.txt` | `google/fonts` `ofl/notosanskr/OFL.txt` | "Copyright 2014-2021 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'" |
| `OFL-noto-serif-kr.txt` | `google/fonts` `ofl/notoserifkr/OFL.txt` | "Copyright 2012 Google Inc. All Rights Reserved." (예약 이름 선언 없음) |
| `OFL-nanum-pen-script.txt` | `google/fonts` `ofl/nanumpenscript/OFL.txt` | "Copyright (c) 2010, NHN Corporation (http://www.nhncorp.com), with Reserved Font Name Nanum, Naver Nanum, NanumGothic, Naver NanumGothic, NanumMyeongjo, Naver NanumMyeongjo, NanumBrush, Naver NanumBrush, NanumPen, Naver NanumPen." |

글꼴 파일 자체의 `name` 표(fontkit `getName` 으로 읽음):

| 글꼴 | copyright | license | trademark |
|---|---|---|---|
| Noto Sans KR Regular·Bold | "© 2014-2021 Adobe (http://www.adobe.com/)." | "This Font Software is licensed under the SIL Open Font License, Version 1.1. …" | "Noto is a trademark of Google Inc." |
| Noto Serif KR Regular·Bold | "© 2017-2024 Adobe (http://www.adobe.com/)." | 같음 | 같음 |
| Nanum Pen Regular | "Copyright © 2010 NHN Corporation. All rights reserved. Font designed by Sandoll Communications Inc." | "This Font Software is licensed under the SIL Open Font License, Version 1.1. This license is available with a FAQ at: http://scripts.sil.org/OFL" | 없음 |

- 글꼴을 받은 `notofonts/noto-cjk` 의 `Sans/LICENSE`·`Serif/LICENSE` 는 OFL 1.1 본문만 있고 저작권 줄·예약 이름 선언이 없다(두 파일 같은 내용, sha256 `6a73f954…`). 같은 저장소의 `README.md`·`Sans/README.md`·`Serif/README.md` 에도 저작권·예약 이름 언급이 없다. 그래서 저작권 줄이 있는 `google/fonts` 의 같은 집안 `OFL.txt` 를 둔다.
- 서로 맞지 않는 점(사실만): Noto Serif KR 의 `google/fonts` `OFL.txt` 저작권 줄("2012 Google Inc.")은 글꼴 `name` 표("2017-2024 Adobe")와 다르다. 예약 이름 'Source' 는 `google/fonts` 의 Noto Sans KR `OFL.txt` 에만 있고 글꼴 `name` 표·noto-cjk `LICENSE` 에는 없다.
- 예약 이름과 `/BaseFont`: 부분 글꼴의 `/BaseFont` 는 `${TAG}+${원래 PostScript 이름}`(계획 결정 8)이다. 원래 PostScript 이름(`NotoSansKR-…`, `NotoSerifKR-…`, `NanumPen-Regular`)에는 'Source' 가 없고, `NanumPen-Regular` 는 예약 이름 "NanumPen" 을 담는다. 문서에 글꼴을 넣는 것은 OFL 이 허용하는 쓰임이고, 부분 글꼴의 `/BaseFont` 에 원래 이름을 두는 것은 조정자 판정(2026-12-13)으로 유지한다. 법률 판단은 아니다 — 공개 배포 전에 사용자가 확인할 항목이다.
- 고지(`public/THIRD-PARTY-NOTICES.md`)의 「글꼴」 절은 `scripts/font-notices.mjs` 가 글꼴 파일의 `name` 표와 위 `OFL-*.txt` 원문에서 만든다(`node scripts/third-party-notices.mjs`). 글꼴을 바꾸면 다시 만든다.

## 캐시와 글꼴을 바꿀 때의 절차

배포 설정(`vercel.json` ← `src/config/security-headers.ts`)은 `/fonts/(.*)` 에 `Cache-Control: public, max-age=31536000, immutable`(1년)을 건다. 안전한 까닭: 파일 이름에 sha256 앞 8자리가 있어 내용이 바뀌면 이름이 바뀌고, 앱은 받은 바이트의 크기·sha256 을 목록(`src/app/font-manifest.ts`)과 견주며(`src/app/font-io.ts`), 브라우저 Cache API 의 캐시 이름(`FONT_CACHE_NAME` = `modifypdf-fonts-v1`)에도 판 번호가 있다. 그래서 **같은 파일 이름에 다른 내용을 올리면 안 된다** — 이미 받은 브라우저·CDN 이 1년 동안 옛 파일을 내주고, 앱의 해시 검사에 걸려 글꼴을 쓸 수 없게 된다. 글꼴을 바꿀 때는 반드시 새 파일 이름(새 sha256 앞 8자리)으로 올리고 목록의 이름·해시·바이트를 함께 고친다. 파일 이름 규칙이나 캐시 항목의 형식 자체를 바꾸면 `FONT_CACHE_NAME` 의 판 번호를 올린다.

## 새 판으로 바꾸는 법

1. 위 출처에서 새 파일을 받는다(저장소 밖 빈 임시 폴더. 받은 파일은 믿지 않는 데이터 — fontkit·pdf-lib 로 파싱만 한다). 정적 판이어야 한다(가변 판은 위 까닭으로 쓰지 않는다).
2. `shasum -a 256` 으로 해시를 재고 `public/fonts/<이름>.<sha256 앞 8자리>.<확장자>` 로 둔다. 옛 파일은 지운다(이름에 해시가 있어 캐시가 갈린다).
3. `src/app/font-manifest.ts`(과제 15)의 파일 이름·해시·바이트 수를 고친다.
4. 이 문서의 표(판·바이트·sha256·출처 커밋)와 라이선스 원문을 고친다.
5. 실험 (b) 를 다시 돌린다: `cd spike && node exp3/b-font-subset.mjs <글꼴 폴더>` — 후보 목록(`CANDIDATES`)의 파일 이름을 새 파일로 맞춘 뒤, 부분/통째 화소·글이 같은지 확인한다. 다르면 결과 문서의 결정 규칙(스펙 8장 대응)을 따른다. OTF 의 통째 넣기는 규격 밖(`FontFile2` 에 CFF)이라 "부분 = 통째"만으로는 부분 글꼴이 맞다는 독립 근거가 되지 않는다 — 부분 PDF 의 `/W` 너비가 원래 글꼴의 advanceWidth(×1000/unitsPerEm)와 같은지, `/ToUnicode` 가 찍은 글자와 빠짐없이 대응하는지도 본다(결과 문서 (b)).
6. 덮는 범위를 다시 센다: `cd spike && node exp3/g-coverage.mjs` — 스크립트의 `FONTS` 파일 이름을 맞추고, 위 "덮는 범위" 표를 고친다.
