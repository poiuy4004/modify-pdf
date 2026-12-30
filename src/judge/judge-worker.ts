// 판정 전용 워커(4단계 C D18·D3′): 글꼴 파일 살피기·PDF.js 글자표·같은 글꼴 판정. 화면이 처음 고를 때 띄우고(judge-client.ts),
// 취소는 terminate 다. 메시지 처리는 judge-handler.ts(Node 시험이 따로 부른다). fontkit·PDF.js 는 처음 쓸 때 늦게 불러온다 —
// PDF.js 는 Float16Array 를 지운 뒤에 싣는다(pdfjs-float32.ts — 이 워커만의 전역이라 화면·엔진 워커는 바뀌지 않는다).
import { handleJudgeRequest, type JudgeDeps } from "./judge-handler.ts";
import type { JudgeRequest } from "./judge-protocol.ts";
import { loadPdfjsFloat32 } from "./pdfjs-float32.ts";

const ctx = self as unknown as DedicatedWorkerGlobalScope;
const deps: JudgeDeps = { fontkit: () => import("@cantoo/fontkit"), pdfjs: loadPdfjsFloat32 };

ctx.onmessage = (event: MessageEvent<JudgeRequest>) => {
  void handleJudgeRequest(event.data, (m) => ctx.postMessage(m), deps);
};
