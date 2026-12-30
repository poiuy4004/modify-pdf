// 판정 워커(4단계 C D18·D3′)와 화면 사이의 메시지. 바이트는 복사로 간다(transfer 하지 않는다 — 화면이 원본을 든다).
//  - inspect-font: 글꼴 파일 살피기(D17) → 얼굴 목록 또는 거절.
//  - pdf-sample: 원본 PDF 를 판정 워커의 PDF.js(Float16 끔 — pdfjs-float32.ts)로 열어 조각(엔진이 준 SlotSide)의 판정 입력을 짓는다(D3′).
//    counts 는 경로 배열 꼴을 센 수(닫힌 쪽 확인 — Float16 이 하나라도 있으면 sample 은 ok:false "경로 정밀도").
//  - judge: 판정 입력 + 후보 글꼴(바이트·얼굴 번호) → 같은 글꼴 판정(D15). 진행은 step 메시지로.
import type { SlotSide } from "../core/glyph-sample.ts";
import type { FaceInfo, FontFileRefusal } from "./font-inspect.ts";
import type { SampleFromPdf } from "./pdf-font-match.ts";
import type { PdfAssets } from "./pdf-glyph-table.ts";
import type { FontSample, JudgeResult, JudgeStep } from "./same-font.ts";

export type InspectResult = { readonly faces: readonly FaceInfo[] } | { readonly refused: FontFileRefusal };
export interface PdfSampleInput {
  readonly pdf: Uint8Array;
  readonly password?: string;
  readonly pages: readonly number[];
  readonly side: SlotSide;
  readonly assets: PdfAssets;
}
export interface PdfSampleResult { readonly sample: SampleFromPdf; readonly counts: { readonly float16: number; readonly float32: number } }

export type JudgeRequest =
  | { readonly id: number; readonly type: "inspect-font"; readonly bytes: Uint8Array }
  | ({ readonly id: number; readonly type: "pdf-sample" } & PdfSampleInput)
  | { readonly id: number; readonly type: "judge"; readonly sample: FontSample; readonly font: { readonly bytes: Uint8Array; readonly face: number } };

export type JudgeReply =
  | { readonly id: number; readonly type: "step"; readonly step: JudgeStep }
  | { readonly id: number; readonly type: "inspect-font"; readonly result: InspectResult }
  | { readonly id: number; readonly type: "pdf-sample"; readonly result: PdfSampleResult }
  | { readonly id: number; readonly type: "judge"; readonly result: JudgeResult }
  | { readonly id: number; readonly type: "error"; readonly message: string };
