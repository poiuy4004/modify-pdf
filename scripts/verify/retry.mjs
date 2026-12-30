// PDF.js 비교의 다시 그리기 판정(순수 함수).
//
// 왜: 헤드리스 Chrome(--disable-gpu)의 2D 캔버스는 같은 PDF.js 그리기 호출에도 가끔 다른 그림을 낸다. 2026-12-07 조사
// (scratch 하네스, 원본 대 원본): 차이는 언제나 안티에일리어싱 가장자리 화소의 채널 값 ±1(글자 윤곽·가는 선)이고, 한 쪽에서
// 정확히 두 가지 그림(예: 3,248화소 차이) 사이를 오간다. PDF.js 가 캔버스에 보내는 호출 열(메서드·인자·속성)은 그릴 때마다
// 같았고, 나눠 그리기 시점(15ms 조각)·작업 경계·연산자 목록 미리 받기와 상관없이 흔들렸다 — PDF.js 아래(Chrome 의 캔버스
// 래스터)에서 생기는 것으로 보고, 이 저장소 코드로는 없애지 못했다.
//
// 판정(기준은 그대로 "화소 하나라도 다르면 다름"): PDF.js 에서 다른 쪽은 원본과 결과를 새 Chrome 에서 각각 새로 그려 최대
// PDFJS_RETRIES 번 다시 비교한다. 한 번이라도 완전히 같으면 같다(다시 그린 횟수를 남긴다), 모두 다르면 다르다.
// 뜻: 통과는 결과 그림이 원본이 실제로 낸 그림 하나와 화소까지 같다는 것이다. 한계: 그리기 흔들림과 같은 자리(안티에일리어싱
// 가장자리)·같은 크기(채널 ±1)의 차이는 원리상 구별하지 못한다. 반대로 "원본끼리도 다르면 비결정으로 빼기"는 그보다 큰
// 진짜 차이까지 숨길 수 있어 쓰지 않는다.
// poppler 는 같은 입력에 같은 그림을 내므로 다시 그리지 않는다.
//
// 자체 대조(과제 6 재검토 M-G): 다시 그리기를 다 써도 다른 쪽은 새 Chrome 하나에서 원본 쪽과 결과 쪽을 각각 SELF_CHECK_DRAWS 번 그려
// 그림마다 해시를 낸다. (1) 원본끼리나 결과끼리 그림이 갈리고(그리기 흔들림이 드러남) (2) 결과 그림 하나가 원본 그림 하나와 화소까지
// 같으면 FLAKY 로 따로 센다(종료 코드에 넣지 않고 보고서·끝줄에 수를 적는다). 그 밖에는 다르다(FAIL) 그대로다. (2) 를 함께 요구하므로
// 흔들리는 쪽이라도 결과에 진짜 차이(1화소라도)가 있으면 결과 그림이 원본의 어느 그림과도 같지 않아 FAIL 이다 — 위에서 쓰지 않는다고 한
// "원본끼리도 다르면 빼기"와 다르다. 부하 아래에서 같은 쪽이 예산 끝까지 가는 일이 있어(재검토 4번 재현) 횟수도 3 → 5 로 늘렸다.

export const PDFJS_RETRIES = 5;
export const SELF_CHECK_DRAWS = 4;

const attemptsOf = (r) => r.attempts ?? [r.count ?? null];
const retryable = (r) => r != null && r.same === false && !r.error && !r.sizeMismatch;

/** 다시 그려 볼 쪽 번호: PDF.js 화소 차이가 있고(그리기 오류·그림 크기 다름 제외 — 흔들림으로 생길 수 없다) 횟수가 남은 쪽 */
export function pagesToRetry(pages) {
  return pages.filter((p) => retryable(p.pdfjs) && attemptsOf(p.pdfjs).length - 1 < PDFJS_RETRIES).map((p) => p.page);
}

/** 다시 그린 결과(retryPages: [{ page, pdfjs }])를 쪽 결과에 합친다. attempts 는 차례대로 차이 화소 수(오류는 null) */
export function applyRetry(pages, retryPages) {
  const byPage = new Map(retryPages.map((p) => [p.page, p.pdfjs]));
  return pages.map((p) => {
    const again = byPage.get(p.page);
    if (!again || !retryable(p.pdfjs)) return p;
    const ok = again.same === true;
    const attempts = [...attemptsOf(p.pdfjs), ok ? 0 : again.error || again.sizeMismatch ? null : again.count];
    const first = { firstCount: p.pdfjs.firstCount ?? p.pdfjs.count, firstBbox: p.pdfjs.firstBbox ?? p.pdfjs.bbox };
    const merged = ok ? { ...again, ...first } : { ...p.pdfjs, ...first };
    return { ...p, pdfjs: { ...merged, same: ok, attempts, retries: attempts.length - 1 } };
  });
}

/** 자체 대조할 쪽: 다시 그리기를 다 쓰고도 화소가 다른 쪽 */
export function pagesToSelfCheck(pages) {
  return pages.filter((p) => retryable(p.pdfjs) && attemptsOf(p.pdfjs).length - 1 >= PDFJS_RETRIES).map((p) => p.page);
}

/** 자체 대조 결과(checks: [{ page, self: { orig, result, origDiffs } | { error } }])를 합친다. same 은 바꾸지 않고 flaky·selfCheck 를 단다 */
export function applySelfCheck(pages, checks) {
  const byPage = new Map(checks.map((c) => [c.page, c.self]));
  return pages.map((p) => {
    const self = byPage.get(p.page);
    if (self === undefined || !retryable(p.pdfjs)) return p;
    if (self.error || !Array.isArray(self.orig) || !Array.isArray(self.result)) return { ...p, pdfjs: { ...p.pdfjs, flaky: false, selfCheck: { error: self.error ?? "결과 없음" } } };
    const orig = new Set(self.orig), result = new Set(self.result);
    const crossMatch = self.result.some((h) => orig.has(h));
    const selfCheck = { origVariants: orig.size, resultVariants: result.size, crossMatch, origMaxDiff: Math.max(0, ...(self.origDiffs ?? [])) };
    return { ...p, pdfjs: { ...p.pdfjs, flaky: (orig.size > 1 || result.size > 1) && crossMatch, selfCheck } };
  });
}
