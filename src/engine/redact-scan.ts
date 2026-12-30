// 가리기 쪽 훑기(5단계 B1 과제 4 — 계획 D8·D9·D10·D11, 개정 1 I16/D29·M6·M12). 지금 쪽 내용(이은 바이트)을 한 번 걸으며 가리기 판정에 쓸 것을 낸다:
// 경로 칠하기의 경계 상자, sh 와 그 시점 클립 상자, 쪽 수준 그림·폼 Do, 인라인 그림, 표시된 내용 묶음. 폼 안으로는 들어가지 않는다(폼은 상자로 막음을 판정 — D11).
// 폼 내용은 scanContent 에 부른 자리의 시작 상태(ScanEntry — 폼 Do 항목이 싣는다)를 주어 따로 훑는다(5단계 B2 과제 7 — 계획 D14, 개정 1 I10).
// 붙어 적힌 연산자(`fQ`)는 PDF.js 렉서처럼 가른다(line-glyphs.ts commands — 그림·글자 읽기와 같은 가르기). 모든 좌표는 기본 사용자 공간이다.
// 문법 오류·나눌 수 없는 붙은 연산자·q 중첩 초과(ClipTracker)·표시 중첩 초과·경로 점 상한 초과·깨진 BDC/BMC 는 "unreadable"(부르는 쪽이 그 쪽을 막는다).
import type { PDFContext, PDFDict, PDFRef } from "@cantoo/pdf-lib";
import type { Box, Matrix, Point } from "../core/coords.ts";
import { ContentSyntaxError, iterateContentOps } from "./content-tokens.ts";
import { ClipDepthError } from "./image-draw-clip.ts";
import { commands } from "./line-glyphs.ts";
import { SCAN_OPS } from "./redact-scan-ops.ts";
import { scanResources } from "./redact-scan-res.ts";
import { ScanLimitError, ScanState } from "./redact-scan-state.ts";

/** 표시된 내용의 속성: 인라인 사전(맨 위 이름들 — 열쇠의 보수적 상위 집합), 이름(/Properties 자원), 없음(BMC) */
export type MarkedProps = { readonly kind: "inline"; readonly keys: readonly string[] } | { readonly kind: "named"; readonly name: string } | { readonly kind: "none" };

type Quad = readonly [Point, Point, Point, Point];

/**
 * 폼 내용을 따로 훑을 때의 시작 상태(5단계 B2 과제 7 — 계획 D14, 개정 1 I10): 폼 /Matrix 를 곱한 CTM, 선 굵기·미터(gs 로 바뀐 값 포함 — 폼 안 획 여유),
 * 시작 클립(바깥 클립 ∩ 폼 상자 — 사각이 아니면 "complex", 없으면 null), 칠·획 무늬 갈래. 모르는 값은 null.
 * 불변식(과제 7 고침 1 — M1): clip 은 실제로 칠해지는 영역을 늘 덮는다. 물려받은 렌더 모드(Tr 4~7)의 글자 클립은 넣지 않으므로 한 번에 펼친 훑기보다
 * 좁을 수 있으나(사각 대 복잡) 실제 칠 영역(바깥 클립 ∩ 폼 상자 ∩ 글자 윤곽)보다는 넓다. 클립을 "이 밖은 안 보인다"로 쓰는 판정(sh 가 영역에 다 듦)과
 * 겹침 판정(넓을수록 막는 쪽)이 이 성질에 기댄다 — 클립을 더 좁히는 칸을 더할 때는 이 성질을 지켜야 한다
 */
export interface ScanEntry {
  readonly ctm: Matrix | null;
  readonly lw: number | null;
  readonly ml: number | null;
  readonly clip: Box | "complex" | null;
  readonly fillPattern: "tiling" | "shading" | null;
  readonly strokePattern: "tiling" | "shading" | null;
}

/**
 * 훑은 것 하나. 바이트 자리는 모두 이은 쪽 내용 기준 [시작, 끝).
 * - paint: pathStart = 경로 첫 연산자(첫 피연산자) 시작, [opStart, opEnd) = 칠하기 연산자 낱말만(M12 — `n` 패치 자리). box 는 획이면 넓힌 상자(D8),
 *   모르면 모든 곳. clipping = 이 경로에 W/W* 가 걸렸다. pattern = 이 연산자가 쓰는 채움(칠하면)·획(그으면) 무늬 — 하나라도 타일링이면 "tiling"(D29)
 * - shading: [start, end) = 이름 피연산자부터 sh 까지. clip = 사각 클립 상자(없거나 복잡하면 null). pattern 은 늘 null(sh 는 무늬를 쓰지 않는다 — 형을 칠하기와 맞춘 자리)
 * - image·form: [start, end) = Do 의 첫 피연산자부터 Do 까지. image.quad = CTM 아래 단위 정사각형(모르면 무한 점), form.box = /BBox·/Matrix·CTM 경계 상자(모르면 모든 곳).
 *   nameAt = 이름 피연산자 자리, ref = 자원 사전의 간접 참조(직접 스트림이면 null), ctm = 그 시점 CTM(모르면 null) — 5단계 B2 과제 6a(그림)·7(폼).
 *   form.entry = 그 폼 내용을 따로 훑을 시작 상태(과제 7)
 * - inline: [start, end) = `BI` 낱말 시작부터 `EI` 낱말 끝까지(5단계 B2 과제 3), header = 헤더 사전 내용 자리(`BI` 끝 ~ `ID` 시작),
 *   data = 그림 바이트 자리(`ID` 뒤 공백 한 바이트 다음 ~ `EI` 시작), quad = 그 시점 CTM 의 단위 정사각형, ctm = 그 시점 CTM(모르면 null)
 * - marked: [start, end) = BDC/BMC 의 첫 피연산자부터 짝 EMC 끝까지(닫히지 않았으면 내용 끝), [opStart, opEnd) = BDC/BMC 연산자(피연산자 포함), tag = 태그 이름(M6 — `OC` 를 가린다)
 */
export type ScanItem =
  | { readonly kind: "paint"; readonly op: string; readonly pathStart: number; readonly opStart: number; readonly opEnd: number; readonly box: Box; readonly stroke: boolean; readonly clipping: boolean; readonly pattern: "tiling" | "shading" | null; readonly rect: boolean }
  | { readonly kind: "shading"; readonly start: number; readonly end: number; readonly clip: Box | null; readonly pattern: "tiling" | "shading" | null }
  | { readonly kind: "image"; readonly start: number; readonly end: number; readonly name: string; readonly nameAt: readonly [number, number]; readonly ref: PDFRef | null; readonly quad: Quad; readonly ctm: Matrix | null }
  | { readonly kind: "form"; readonly start: number; readonly end: number; readonly name: string; readonly nameAt: readonly [number, number]; readonly ref: PDFRef | null; readonly box: Box; readonly ctm: Matrix | null; readonly entry: ScanEntry }
  | { readonly kind: "inline"; readonly start: number; readonly end: number; readonly header: readonly [number, number]; readonly data: readonly [number, number]; readonly quad: Quad; readonly ctm: Matrix | null }
  | { readonly kind: "marked"; readonly tag: string; readonly start: number; readonly end: number; readonly opStart: number; readonly opEnd: number; readonly props: MarkedProps };

/** 쪽 내용을 한 번 걸어 훑은 것들을 내용 차례(표시 묶음은 여는 자리 차례)로 낸다. 읽지 못하면 "unreadable" */
export function scanPage(ctx: PDFContext, content: Uint8Array, resources: PDFDict | undefined): readonly ScanItem[] | "unreadable" {
  return scanContent(ctx, content, resources);
}

/** scanPage 와 같되 시작 상태를 받는다(폼 내용 — 좌표는 entry.ctm 으로 기본 사용자 공간. 없으면 쪽 처음 상태) */
export function scanContent(ctx: PDFContext, content: Uint8Array, resources: PDFDict | undefined, entry?: ScanEntry): readonly ScanItem[] | "unreadable" {
  const s = new ScanState(content, scanResources(ctx, resources), entry);
  try {
    for (const op of iterateContentOps(content, { spans: true })) {
      if (op.op === "BI") {
        const il = op.inline!; // spans: true 라 BI 에 자리가 있다
        s.items.push({ kind: "inline", start: op.start!, end: op.end!, header: [il.headerStart, il.headerEnd], data: [il.dataStart, il.dataEnd], quad: s.quad(), ctm: s.gfx.ctm });
        continue;
      }
      for (const c of commands(op)) {
        s.clip.op(c.op, c.operands, s.gfx.ctm); // 그 연산자 때의 CTM 으로 클립을 셈한다(q 중첩 상한도 여기서)
        SCAN_OPS.get(c.op)?.(s, c);
      }
    }
  } catch (e) {
    if (e instanceof ContentSyntaxError || e instanceof ClipDepthError || e instanceof ScanLimitError) return "unreadable";
    throw e;
  }
  return s.items;
}
