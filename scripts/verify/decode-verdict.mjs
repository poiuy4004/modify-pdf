// 5단계 B2 과제 1b: 그림 풀개 기록의 판정(계획 D2 — 지원 형식 문턱). 기록 스크립트(decode-record.mjs)와 시험이 함께 쓴다.
// 무손실 형식(Flate·CCITT·무손실 JPX)은 그대로 다시 쓴 그림이 PDF.js·poppler 모두 원래 그림과 다른 화소 0,
// 손실 형식(DCT·손실 JPX)은 PDF.js 다른 화소 0 이고 poppler 성분 차 평균 ≤ 2(정책 개정 — 조정자 결정: 서로 다른 JPEG 풀개의 국소 차이
// (색차 보간·IDCT)는 피할 수 없고 색 경계에 몰린다. 성분 차 > 16 인 화소의 비율은 재어 기록하되 문턱에 쓰지 않는다. PDF.js 차는 node PDF.js
// (JpegImage 길) 기준이다 — Chrome 앱은 1·3성분 DCT 원본을 브라우저 JPEG 풀개로 그려(isImageDecoderSupported, 계획 D27) 다시 쓴 그림의 색 경계가
// poppler 와 비슷한 크기로 다를 수 있고, 그 차이는 과제 11 이 Chrome 앱 길에서 잰다. 반전·색 변환 오류·행 어긋남은 PDF.js 차와 poppler 평균이
// 크게 벌어져 그대로 잡힌다).
// Chrome(wasm) 표본 해시가 node(JS 대체)와 다르면(false) 어느 쪽이든 FAIL, 재지 못한 것(null)은 판정에 넣지 않고 기록만 한다.

/** 국소 차이로 셈하는 성분 차(이보다 크면 "큰 차" 화소) */
export const LOSSY_LOCAL_DIFF = 16;
/** 손실 형식의 poppler 성분 차 평균(모든 화소·모든 성분 값에 대한 평균) */
export const LOSSY_POPPLER_MEAN = 2;
/** 성분 차 > LOSSY_LOCAL_DIFF 인 화소 비율의 참고 선(정책 개정 뒤 문턱이 아니다 — 기록에서 이 선을 넘는 그림을 드러내는 데만 쓴다) */
export const LOSSY_OVER_RATIO = 0.001;

/** 그림 하나의 판정 */
export function decodeVerdict({ pdfjsDiff, popplerMax, popplerMean, hashSame, lossless }) {
  if (hashSame === false) return "fail";
  if (pdfjsDiff !== 0) return "fail";
  if (lossless) return popplerMax === 0 ? "pass" : "fail";
  return popplerMean <= LOSSY_POPPLER_MEAN ? "pass" : "fail";
}

/**
 * 같은 크기 두 그림({ width, height, channels, data })의 다른 화소 수·성분 차 최대·성분 차 평균(모든 성분 값에 대한 평균)·
 * 성분 차가 LOSSY_LOCAL_DIFF 를 넘는 화소 수(over)와 그 비율(overRatio — 전체 화소 수 대비). 크기가 다르면 어떤 문턱도 넘는 값.
 */
export function pixelStats(a, b) {
  if (a.width !== b.width || a.height !== b.height || a.channels !== b.channels) {
    return { diff: Number.POSITIVE_INFINITY, max: 255, mean: 255, over: Number.POSITIVE_INFINITY, overRatio: 1 };
  }
  const ch = a.channels;
  let diff = 0, max = 0, sum = 0, over = 0;
  for (let i = 0; i < a.data.length; i += ch) {
    let worst = 0;
    for (let c = 0; c < ch; c++) {
      const d = Math.abs(a.data[i + c] - b.data[i + c]);
      sum += d;
      if (d > worst) worst = d;
    }
    if (worst !== 0) diff++;
    if (worst > LOSSY_LOCAL_DIFF) over++;
    if (worst > max) max = worst;
  }
  const pixels = a.data.length / ch;
  return { diff, max, mean: a.data.length === 0 ? 0 : sum / a.data.length, over, overRatio: pixels === 0 ? 0 : over / pixels };
}

/** 판정 갈래: DCT 는 성분 수로 회색(1)·RGB(3) 를 나눈다(추가 1 — 조정자 결정), 나머지는 형식 그대로(DCT 4성분은 이미 dct-cmyk) */
export function branchOf(row) {
  if (row.format === "dct") return row.comps === 1 ? "dct-gray" : "dct-rgb";
  return row.format;
}

/** 기록 줄 하나의 판정 입력(풀렸고 두 그리개로 모두 잰 것만 — 아니면 null) */
export function rowStats(row) {
  if (!row.ok || row.pdfjs == null || row.poppler == null) return null;
  return {
    pdfjsDiff: row.pdfjs.diff, popplerMax: row.poppler.max, popplerMean: row.poppler.mean, popplerOverRatio: row.poppler.overRatio,
    hashSame: row.hashSame ?? null, lossless: !row.lossy,
  };
}

/**
 * 갈래(branchOf — DCT 는 회색·RGB·4성분)마다: 잰 표본 수와 판정. 표본이 0 이면 FAIL(꺼 둠 — D2). 풀지 못한 그림은 화소 판정에 들지 않는다
 * (그 그림은 decodeImage 가 까닭을 내어 통째로 지움으로 간다 — 풀림 비율은 따로 기록한다).
 */
export function formatVerdicts(rows, formats) {
  const out = {};
  for (const f of formats) {
    const measured = rows.filter((r) => branchOf(r) === f).map(rowStats).filter((s) => s !== null);
    const failed = measured.filter((s) => decodeVerdict(s) === "fail").length;
    out[f] = { samples: measured.length, failed, verdict: measured.length > 0 && failed === 0 ? "pass" : "fail" };
  }
  return out;
}
