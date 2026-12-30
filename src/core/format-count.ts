// 화면 문구의 수: 한국어 자리 구분(1,234). 내려받기 요약(download-text)과 그림 요약(image-edit-text)이 함께 쓴다(파일 분리 규칙 — 5단계 A 최종 검토 앱 M5).
// 같은 한 줄이 이 작업 밖의 문구 모듈 여럿에도 따로 있다(손대지 않음 — 보고만).
export const formatCount = (n: number): string => n.toLocaleString("ko-KR");
