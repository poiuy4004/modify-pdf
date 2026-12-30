// 글꼴 고르는 흐름의 화면 문구(4단계 C 과제 10 — D17·D22·D25: 살피기 거절은 엔진이 내지 않으므로 LineRefusal 이 아니라 여기에 둔다).
import type { FontEmbedRefusal } from "../core/font-embed-rule.ts";
import type { FontFileRefusal } from "../core/font-file-check.ts";

const NOT_ALLOWED = "이 글꼴은 문서에 넣는 것을 허락하지 않습니다";

export const FONT_REFUSAL_TEXT = {
  "too-large": "글꼴 파일이 너무 큽니다(64MB 까지)",
  format: "받는 형식은 .ttf·.otf·.ttc 입니다",
  broken: "글꼴 파일을 읽지 못했습니다",
  "no-usable-face": "글꼴 파일을 읽지 못했습니다",
  "no-os2": "이 글꼴 파일에는 문서에 넣어도 되는지 표시가 없어 넣지 않습니다",
  restricted: NOT_ALLOWED,
  "preview-print": NOT_ALLOWED,
  "no-subset": NOT_ALLOWED,
  "bitmap-only": NOT_ALLOWED,
  variable: "가변 글꼴은 넣을 수 없습니다",
} as const satisfies Record<FontFileRefusal | FontEmbedRefusal, string>;

export const FONT_FLOW_TEXT = {
  localNone: "이 PC 에서 같은 이름의 글꼴을 찾지 못했습니다",
  localDenied: "이 PC 의 글꼴을 읽을 권한이 없습니다 — 글꼴 파일을 올려 주세요",
  localUnsupported: "이 브라우저는 이 PC 의 글꼴을 읽지 못합니다 — 글꼴 파일을 올려 주세요",
  failed: "글꼴을 견주지 못했습니다",
  /** 보유 글꼴 후보를 받지 못했다(과제 11 수정 1 Minor 1 — [다시 시도]는 처음부터) */
  ownedFailed: "글꼴을 받지 못했습니다",
  localName: "이 PC 의 글꼴",
  /** 엔진 글꼴 등록소 상한(열쇠 수·바이트 합)을 넘는다 — 고르기 전에 미리 셈한다(5단계 A 과제 8 — D24) */
  registryFull: "넣은 글꼴이 너무 많아 더 넣을 수 없습니다 — 쓰지 않는 글꼴 편집을 되돌린 뒤 다시 고르세요",
} as const;
