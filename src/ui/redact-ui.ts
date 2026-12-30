// 가리기 화면 덩어리의 입구(5단계 B1 과제 11a — 계획 D23). redact-chunk.ts 의 동적 import 만 이 파일을 가져온다 —
// 다른 곳에서 정적으로 가져오면 덩어리가 첫 화면 번들로 합쳐지므로 가져오지 않는다(타입만 가져오는 것은 괜찮다).
// 과제 11b: 영역 층(RedactLayer)·도구 포인터 처리기(redactTool)·속성 패널(RedactPanel — 「이 쪽의 가리기」 목록 포함). 과제 12: [가리기 적용] 확인 창(RedactApplyDialog — 첫 화면 번들의 RedactApplySlot 이 그린다).
export { RedactLayer, type RedactLayerProps } from "./RedactLayer.tsx";
export { RedactPanel, type RedactPanelProps } from "./RedactPanel.tsx";
export { redactTool } from "./redact-gesture.ts";
export { RedactApplyDialog } from "./RedactApplyDialog.tsx";
