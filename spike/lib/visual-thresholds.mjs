// 눈에 보이는 차이 판정 상수. `node spike/exp/exp10-visual-metric.mjs calibrate` 가 계산한 후보와 같아야 한다
// (다르면 calibrate 가 종료 코드 1). 이후 작업은 바꾸지 않고 쓴다. 채우는 규칙은 visual-calibration.mjs 의 머리 주석,
// 지표 정의는 span-measure.mjs 의 머리 주석.
// 보정 자료: spike/fixtures/pdf2 (P·N 계열 × 12pt 전체·9·16pt 축소 + M·T 계열 × 12pt 전체, 설정마다 비교 3032개:
//   낱말 + 한글 한 글자). 2026-12-03 수정 3차 보정 실행 값(규칙·지표는 수정 2차와 같고, 자료가 늘어 값이 바뀜).
// 각 지표: threshold = 문턱, negMax = neg 최댓값, covers = 여유 10% 이상으로 가르는 pos 범주.
//
// VISIBLE_THRESHOLDS: 설정(엔진@원래 해상도; 높은 해상도는 visual-judge.mjs 의 HI_RES) → 채택 지표. null = 여유 없음("약함").
export const VISIBLE_THRESHOLDS = {
  "poppler@150": {
    "metrics": {
      "hiInkRatio": {
        "kind": "ratio",
        "threshold": 1.04919,
        "negMax": 1.00007,
        "covers": [
          "weight",
          "size5"
        ]
      },
      "hiStrokeRatio": {
        "kind": "ratio",
        "threshold": 1.06453,
        "negMax": 1.00013,
        "covers": [
          "weight",
          "myeongjo"
        ]
      },
      "hiResidual": {
        "kind": "abs",
        "threshold": 0.0518847,
        "negMax": 0.0486057,
        "covers": [
          "weight",
          "size5",
          "myeongjo",
          "serif"
        ]
      },
      "dsStrokeRatio": null,
      "dsResidual": {
        "kind": "abs",
        "threshold": 0.0662389,
        "negMax": 0.0483228,
        "covers": [
          "weight",
          "size5",
          "myeongjo"
        ]
      },
      "natInkRatio": {
        "kind": "ratio",
        "threshold": 1.1111,
        "negMax": 1.04726,
        "covers": [
          "weight"
        ]
      }
    }
  },
  "mac@1600": {
    "metrics": {
      "hiInkRatio": {
        "kind": "ratio",
        "threshold": 1.08744,
        "negMax": 1.00346,
        "covers": [
          "weight"
        ]
      },
      "hiStrokeRatio": {
        "kind": "ratio",
        "threshold": 1.06637,
        "negMax": 1.004,
        "covers": [
          "weight",
          "myeongjo"
        ]
      },
      "hiResidual": {
        "kind": "abs",
        "threshold": 0.0794747,
        "negMax": 0.0742943,
        "covers": [
          "weight",
          "myeongjo"
        ]
      },
      "dsStrokeRatio": null,
      "dsResidual": {
        "kind": "abs",
        "threshold": 0.0783617,
        "negMax": 0.0734515,
        "covers": [
          "weight",
          "myeongjo"
        ]
      },
      "natInkRatio": null
    }
  },
  "pdfjs@150": {
    "metrics": {
      "hiInkRatio": {
        "kind": "ratio",
        "threshold": 1.07445,
        "negMax": 1.00096,
        "covers": [
          "weight"
        ]
      },
      "hiStrokeRatio": {
        "kind": "ratio",
        "threshold": 1.05333,
        "negMax": 1.00086,
        "covers": [
          "weight",
          "myeongjo"
        ]
      },
      "hiResidual": {
        "kind": "abs",
        "threshold": 0.0441613,
        "negMax": 0.0369557,
        "covers": [
          "weight",
          "size5",
          "myeongjo",
          "serif"
        ]
      },
      "dsStrokeRatio": null,
      "dsResidual": {
        "kind": "abs",
        "threshold": 0.0425775,
        "negMax": 0.0365352,
        "covers": [
          "weight",
          "size5",
          "myeongjo",
          "serif"
        ]
      },
      "natInkRatio": null
    }
  },
  "pdfjs@300": {
    "metrics": {
      "hiInkRatio": {
        "kind": "ratio",
        "threshold": 1.07445,
        "negMax": 1.00096,
        "covers": [
          "weight"
        ]
      },
      "hiStrokeRatio": {
        "kind": "ratio",
        "threshold": 1.05333,
        "negMax": 1.00086,
        "covers": [
          "weight",
          "myeongjo"
        ]
      },
      "hiResidual": {
        "kind": "abs",
        "threshold": 0.0441613,
        "negMax": 0.0369557,
        "covers": [
          "weight",
          "size5",
          "myeongjo",
          "serif"
        ]
      },
      "dsStrokeRatio": null,
      "dsResidual": {
        "kind": "abs",
        "threshold": 0.0425775,
        "negMax": 0.0365352,
        "covers": [
          "weight",
          "size5",
          "myeongjo",
          "serif"
        ]
      },
      "natInkRatio": {
        "kind": "ratio",
        "threshold": 1.07448,
        "negMax": 1.00887,
        "covers": [
          "weight"
        ]
      }
    }
  },
  "pdfjs-ff1@150": {
    "metrics": {
      "hiInkRatio": {
        "kind": "ratio",
        "threshold": 1.09236,
        "negMax": 1.02007,
        "covers": [
          "weight"
        ]
      },
      "hiStrokeRatio": {
        "kind": "ratio",
        "threshold": 1.07233,
        "negMax": 1.01686,
        "covers": [
          "weight",
          "myeongjo"
        ]
      },
      "hiResidual": {
        "kind": "abs",
        "threshold": 0.0493568,
        "negMax": 0.0433364,
        "covers": [
          "weight",
          "size5",
          "myeongjo",
          "serif"
        ]
      },
      "dsStrokeRatio": null,
      "dsResidual": {
        "kind": "abs",
        "threshold": 0.0476191,
        "negMax": 0.0429501,
        "covers": [
          "weight",
          "size5",
          "myeongjo",
          "serif"
        ]
      },
      "natInkRatio": null
    }
  },
  "pdfjs-ff1@300": {
    "metrics": {
      "hiInkRatio": {
        "kind": "ratio",
        "threshold": 1.09236,
        "negMax": 1.02007,
        "covers": [
          "weight"
        ]
      },
      "hiStrokeRatio": {
        "kind": "ratio",
        "threshold": 1.07233,
        "negMax": 1.01686,
        "covers": [
          "weight",
          "myeongjo"
        ]
      },
      "hiResidual": {
        "kind": "abs",
        "threshold": 0.0493568,
        "negMax": 0.0433364,
        "covers": [
          "weight",
          "size5",
          "myeongjo",
          "serif"
        ]
      },
      "dsStrokeRatio": null,
      "dsResidual": {
        "kind": "abs",
        "threshold": 0.0476191,
        "negMax": 0.0429501,
        "covers": [
          "weight",
          "size5",
          "myeongjo",
          "serif"
        ]
      },
      "natInkRatio": {
        "kind": "ratio",
        "threshold": 1.08394,
        "negMax": 1.03204,
        "covers": [
          "weight"
        ]
      }
    }
  }
};

// VERDICT_CONFIG: 엔진 → 판정에 쓰는 설정. 규칙: 100% 검출 범주가 많은 쪽 → 최소 검출률이 큰 쪽 → 낮은 해상도.
export const VERDICT_CONFIG = {
  "poppler": "poppler@150",
  "mac": "mac@1600",
  "pdfjs": "pdfjs@150",
  "pdfjs-ff1": "pdfjs-ff1@150"
};

// INSTRUMENT_LIMITS: 설정 → "이 도구로 판정 불가" 범주. 검출률은 그 범주를 가르는(covers) 지표로만 센다(수정 3차);
// 100% 미만이면 여기 든다. 이 범주의 차이는 NOT_VISIBLE 이어도 보증하지 않는다.
// weight = 이웃 굵기, size5 = 크기 5%, myeongjo = 글꼴 부류 바뀜(명조·serif ↔ 고딕·sans), gothic = 같은 굵기 다른 고딕,
// serif = 같은 명조·serif 부류 다른 글꼴, oneglyph = 낱말 안 한 글자만 다름,
// latin1-uncalibrated = 라틴 글자·숫자 한 개짜리 단위는 보정하지 않았다(그런 단위를 판정하지 않는다).
export const INSTRUMENT_LIMITS = {
  "poppler@150": [
    "gothic",
    "oneglyph",
    "latin1-uncalibrated"
  ],
  "mac@1600": [
    "size5",
    "gothic",
    "serif",
    "oneglyph",
    "latin1-uncalibrated"
  ],
  "pdfjs@150": [
    "gothic",
    "oneglyph",
    "latin1-uncalibrated"
  ],
  "pdfjs@300": [
    "gothic",
    "oneglyph",
    "latin1-uncalibrated"
  ],
  "pdfjs-ff1@150": [
    "gothic",
    "oneglyph",
    "latin1-uncalibrated"
  ],
  "pdfjs-ff1@300": [
    "gothic",
    "oneglyph",
    "latin1-uncalibrated"
  ]
};

// CALIBRATED_FONTS: 보정한 기준 글꼴 이름(서브셋 접두·pdf-lib 꼬리를 뗀 이름) → 보정한 글자 크기 [최소, 최대] pt.
// 판정 구간의 정답 글꼴이 여기 없으면 font-uncalibrated, 크기가 범위 밖이면 size-uncalibrated(visual-judge.mjs spanLimits).
export const CALIBRATED_FONTS = {
  "NanumGothic": [
    9,
    16
  ],
  "NanumMyeongjo": [
    12,
    12
  ],
  "Pretendard-Regular": [
    9,
    16
  ],
  "TimesNewRomanPSMT": [
    12,
    12
  ]
};

// VALLEY_LIMIT: 설정 → 보정 neg(OK) 행의 valleyInk 최댓값. 판정 구간이 이 값을 넘으면 no-valley.
// (이번 보정에서는 모든 설정이 0: neg 행의 구간 경계 열에는 잉크가 전혀 없었다. 그래서 경계 열에 잉크가 조금이라도 있으면 표시된다.)
export const VALLEY_LIMIT = {
  "poppler@150": 0,
  "mac@1600": 0,
  "pdfjs@150": 0,
  "pdfjs@300": 0,
  "pdfjs-ff1@150": 0,
  "pdfjs-ff1@300": 0
};
