// 쪽의 그림 그리기 목록(5단계 A 과제 2 — 계획 D2·D6·D9, 개정 1 D2′·D6′·D9′). 원본 쪽 내용(이은 바이트)과 쪽 자원에서 셈한다 — 글 모형에 기대지 않는다.
// draw = 쪽 수준에서 만난 그림 XObject `Do` 의 0 부터 센 순번(폼 Do·인라인 BI 는 세지 않고 폼 안으로 들어가지 않는다).
// 이름 = `Do` 의 마지막 피연산자(그 바이트 자리 op.at[op.at.length - 1] 을 패치가 쓴다). 이름이 아니거나 그림이 아니면 목록에 넣지 않는다.
// CTM: q/Q/cm 을 따른다. cm 피연산자가 여섯 유한수가 아니거나 곱한 결과가 넘치면(유한하지 않음) 그 상태(Q 로 되돌아갈 때까지)의 CTM 은 모름 — 그 뒤 그림의 ctm 은 0 행렬
// (classifyMatrix 가 퇴화로 본다). 문법이 깨지면 ContentSyntaxError, q 중첩이 너무 깊으면 ClipDepthError 를 그대로 던진다(모은 것을 내지 않는다).
import { PDFArray, PDFBool, PDFDict, PDFName, PDFNumber, PDFRef, PDFStream, type PDFContext } from "@cantoo/pdf-lib";
import type { Matrix } from "../core/coords.ts";
import type { ImageAbilities, ImageBlockReason, ImageClip, ImageDrawInfo } from "../core/image-draw-info.ts";
import { IMAGE_CLIP_SLACK, IMAGE_DRAWS_LIMIT } from "../core/image-edit-limits.ts";
import { classifyMatrix, mulM, quadOf } from "../core/image-matrix.ts";
import { subdict } from "./build-resource-graph.ts";
import { iterateContentOps, type ContentOp, type ContentOperand } from "./content-tokens.ts";
import { ClipTracker, type ClipState, type GsLookup } from "./image-draw-clip.ts";
import { numbers } from "./line-cmd.ts";
import { imagePrint } from "./line-print.ts";
import { N } from "./pdf-name.ts";

/** 모르는 CTM 대신 싣는 행렬(퇴화) */
const UNKNOWN_CTM: Matrix = [0, 0, 0, 0, 0, 0];

/** ExtGState 이름 → 소프트 마스크 켬·끔·그대로(D8). /SMask 가 사전도 /None 도 아닌 값이면 켬(안전 쪽) */
function gsLookup(ctx: PDFContext, resources: PDFDict | undefined): GsLookup {
  const states = subdict(ctx, resources, "ExtGState");
  return (name) => {
    const gs = ctx.lookup(states?.get(PDFName.of(name)));
    if (!(gs instanceof PDFDict)) return "keep";
    const smask = gs.get(N("SMask"));
    if (smask === undefined) return "keep";
    return ctx.lookup(smask) === N("None") ? "off" : "on";
  };
}

/** 그림 스트림 사전의 값들: 픽셀 크기, 마스크 갈래(D9′), 필터(배열이면 첫 이름, 없으면 null) */
function imageFacts(ctx: PDFContext, dict: PDFDict): Pick<ImageDrawInfo, "width" | "height" | "mask" | "filter"> {
  const num = (key: string): number => {
    const v = ctx.lookup(dict.get(N(key)));
    return v instanceof PDFNumber ? v.asNumber() : 0;
  };
  const imageMask = ctx.lookup(dict.get(N("ImageMask")));
  const mask = imageMask instanceof PDFBool && imageMask.asBoolean() ? "image-mask" : dict.has(N("SMask")) ? "smask" : dict.has(N("Mask")) ? "mask" : "none";
  let f = ctx.lookup(dict.get(N("Filter")));
  if (f instanceof PDFArray) f = f.size() > 0 ? ctx.lookup(f.get(0)) : undefined;
  return { width: num("Width"), height: num("Height"), mask, filter: f instanceof PDFName ? f.decodeText() : null };
}

/** 결과 사각형(단위 정사각형의 상)이 클립 상자 안인가(여유 IMAGE_CLIP_SLACK). 목록의 일부 잘림 판정과 계획(image-edit-plan.ts)의 클립 밖 판정이 함께 쓴다 */
export function insideBox(m: Matrix, box: readonly [number, number, number, number]): boolean {
  return quadOf(m).every((p) => p.x >= box[0] - IMAGE_CLIP_SLACK && p.x <= box[2] + IMAGE_CLIP_SLACK && p.y >= box[1] - IMAGE_CLIP_SLACK && p.y <= box[3] + IMAGE_CLIP_SLACK);
}

interface DrawContext { readonly ctm: Matrix; readonly clip: ImageClip; readonly softMask: boolean; readonly inText: boolean; readonly imageMask: boolean }

/**
 * 할 수 있는 일(D6·D6′). 까닭이 여럿이면 차례: degenerate > in-text > complex-clip > soft-mask > partial-clip > skew > image-mask.
 * 변환: 퇴화·글 안·복잡 클립·소프트 마스크·일부 잘림 → none / 기울임 → move-only(사각 클립 안이어도 — 클립 제약은 판정이 따로 본다) /
 * 사각 클립 안 → inside-clip / 그 밖 free. 갈기: 퇴화·`/ImageMask`·글 안(`BT…ET` — 맞춤 F 가 글 객체 안에 q/cm/Q 를 끼우게 되므로, 과제 3 조정자 판정)이면
 * 안 됨(image-mask 는 변환이 자유여도 why 에 싣는다). 지우기는 늘 됨
 */
export function abilitiesOf(c: DrawContext): ImageAbilities {
  const kind = classifyMatrix(c.ctm);
  const partial = c.clip.kind === "rect" && !insideBox(c.ctm, c.clip.box);
  const reasons: [boolean, ImageBlockReason][] = [
    [kind === "degenerate", "degenerate"], [c.inText, "in-text"], [c.clip.kind === "complex", "complex-clip"],
    [c.softMask, "soft-mask"], [partial, "partial-clip"], [kind === "skew", "skew"], [c.imageMask, "image-mask"],
  ];
  const why = reasons.find(([hit]) => hit)?.[1];
  const blocked = why !== undefined && why !== "skew" && why !== "image-mask";
  const transform = blocked ? "none" : kind === "skew" ? "move-only" : c.clip.kind === "rect" ? "inside-clip" : "free";
  const replace = kind !== "degenerate" && !c.imageMask && !c.inText;
  return why === undefined ? { transform, remove: true, replace } : { transform, remove: true, replace, why };
}

interface ImageTarget { readonly name: string; readonly ref: string | null; readonly stream: PDFStream }

/** Do 의 마지막 피연산자가 이름이고 그것이 쪽 자원의 그림 XObject 면 그 이름·참조·사전 */
function imageTarget(ctx: PDFContext, xobjects: PDFDict | undefined, operands: readonly ContentOperand[]): ImageTarget | null {
  const last = operands[operands.length - 1];
  if (last?.kind !== "name") return null;
  const raw = xobjects?.get(PDFName.of(last.value));
  const s = ctx.lookup(raw);
  if (!(s instanceof PDFStream) || s.dict.lookup(N("Subtype")) !== N("Image")) return null;
  return { name: last.value, ref: raw instanceof PDFRef ? `${raw.objectNumber} ${raw.generationNumber}` : null, stream: s };
}

/** 그림 그리기 하나를 만난 자리: 연산자(바이트 자리 포함), 가리킨 그림, 그때의 CTM(모르면 null)·클립·소프트 마스크·글 안 여부 */
interface ImageDo { readonly op: ContentOp; readonly target: ImageTarget; readonly ctm: Matrix | null; readonly state: ClipState; readonly inText: boolean }

/**
 * 그림 그리기를 세는 **하나뿐인** 걸음(목록·바이트 자리·패치 뒤 다시 훑기가 모두 이것을 쓴다 — 순번 규칙이 한 곳). 쪽 수준의 `Do` 가운데 마지막 피연산자가
 * 쪽 자원 /XObject 의 /Subtype /Image 로 풀리는 것만 차례로 낸다(폼·없는 이름·인라인 BI 는 세지 않고 폼 안으로 들어가지 않는다).
 * 문법 오류(ContentSyntaxError)·q 중첩 초과(ClipDepthError)는 그대로 던진다
 */
function* imageDos(ctx: PDFContext, content: Uint8Array, resources: PDFDict | undefined): Generator<ImageDo> {
  const xobjects = subdict(ctx, resources, "XObject");
  const tracker = new ClipTracker(gsLookup(ctx, resources));
  const ctms: (Matrix | null)[] = [];
  let ctm: Matrix | null = [1, 0, 0, 1, 0, 0];
  let inText = false;
  for (const op of iterateContentOps(content, { spans: true })) {
    if (op.op === "Do") {
      const target = imageTarget(ctx, xobjects, op.operands);
      if (target !== null) yield { op, target, ctm, state: tracker.current(), inText };
      continue;
    }
    tracker.op(op.op, op.operands, ctm); // q 중첩 상한은 추적기가 지킨다(CTM 더미도 같은 깊이)
    if (op.op === "q") ctms.push(ctm);
    else if (op.op === "Q") ctm = ctms.length > 0 ? ctms.pop()! : ctm;
    else if (op.op === "cm") {
      const m = numbers(op, 6) as Matrix | null;
      const next: Matrix | null = m === null || ctm === null ? null : mulM(m, ctm);
      // 유한한 수끼리 곱해도 넘칠 수 있다(Infinity·NaN — 최종 검토 M2). 그런 CTM 은 모름으로 본다(능력 none·갈기 막음)
      ctm = next !== null && next.every(Number.isFinite) ? next : null;
    } else if (op.op === "BT") inText = true;
    else if (op.op === "ET") inText = false;
  }
}

/**
 * 원본 쪽 내용·자원에서 그림 그리기 목록. 그리기가 IMAGE_DRAWS_LIMIT 를 넘으면 "too-many".
 * 문법 오류(ContentSyntaxError)·q 중첩 초과(ClipDepthError)는 던진다 — 요청 처리기가 unreadable 로 바꾼다
 */
export function listImageDraws(ctx: PDFContext, content: Uint8Array, resources: PDFDict | undefined): ImageDrawInfo[] | "too-many" {
  const out: ImageDrawInfo[] = [];
  for (const { target, ctm, state, inText } of imageDos(ctx, content, resources)) {
    if (out.length >= IMAGE_DRAWS_LIMIT) return "too-many";
    const at = ctm ?? UNKNOWN_CTM;
    const facts = imageFacts(ctx, target.stream.dict);
    const abilities = abilitiesOf({ ctm: at, clip: state.clip, softMask: state.softMask, inText, imageMask: facts.mask === "image-mask" });
    out.push({ draw: out.length, name: target.name, print: imagePrint(target.name, target.ref ?? "direct", at), ctm: at, clip: state.clip, abilities, ref: target.ref, ...facts });
  }
  return out;
}

/**
 * 그림 그리기 하나의 바이트 자리(계획·쓰임 걷기가 쓴다): start = `Do` 의 첫 피연산자 시작, end = `Do` 바로 뒤, [nameStart, nameEnd) = 마지막 피연산자(이름 —
 * `#xx` 가 든 이름도 원문 바이트 그대로의 자리). stream = 가리킨 그림 객체
 */
export interface DrawSpan {
  readonly draw: number;
  readonly name: string;
  readonly start: number;
  readonly end: number;
  readonly nameStart: number;
  readonly nameEnd: number;
  readonly stream: PDFStream;
}

/** 그림 그리기들의 바이트 자리(목록과 같은 걸음·같은 순번 — 상한은 두지 않는다). 던지는 예외는 listImageDraws 와 같다 */
export function drawSpans(ctx: PDFContext, content: Uint8Array, resources: PDFDict | undefined): DrawSpan[] {
  const out: DrawSpan[] = [];
  for (const { op, target } of imageDos(ctx, content, resources)) {
    const at = op.at!, name = at[at.length - 1]!; // spans: true 라 at·start·end 가 있다
    out.push({ draw: out.length, name: target.name, start: op.start!, end: op.end!, nameStart: name[0], nameEnd: name[1], stream: target.stream });
  }
  return out;
}
