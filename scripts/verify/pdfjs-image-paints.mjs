// 5단계 B2 과제 11(계획 D25 — 검증의 독립): PDF.js 연산 목록(getOperatorList)으로 본 쪽의 그림 그리기. 엔진의 훑기와 따로 — save·restore·transform 과
// 폼(paintFormXObjectBegin~End — 그 행렬)을 따라 CTM 을 셈한다. getOperatorList 는 OPLIST 의도라 PDF.js 가 되풀이 그리기를 묶지 않는다(NullOptimizer —
// 설치본 pdf.worker.mjs 11497행). 주석 모양은 보지 않는다(annotationMode DISABLE — B2 의 대상이 아니다).
// 그리기: { index(그리기 차례), op(연산 색인), kind: "xobject" | "inline" | "mask" | "solid-mask", objId(xobject·mask — 아니면 null), inlineData(인라인 — PDF.js 가 푼 그림),
//          transform(단위 정사각형 → 사용자 공간), width, height, inForm(폼 안), formDepth, formRun(그 그리기가 든 폼 실행 번호 — 쪽 수준 0, 폼에 들 때마다 1 씩 — 고침 1 I1), inSoftMask }.
// inSoftMask: ExtGState /SMask 의 묶음 폼 안 그림 — PDF.js 는 그 폼의 연산을 beginGroup(smask)~endGroup 사이에 펼친다(설치본 pdf.worker.mjs handleSMask).
// 보이는 그리기가 아니라 마스크의 재료라 가리기 대상이 아니다(pdfimages 는 이것도 줄로 내므로 짝짓기에는 남기고 그 뒤에 뺀다).
// 인라인이라도 크거나 마스크가 있으면 PDF.js 는 paintImageXObject 로 낸다(설치본 40585행) — 인라인인지는 pdfimages 짝(redact-decode.mjs)이 정한다.
import { AnnotationMode, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";

/** 행렬 곱: 점에 m 을 먼저, 그다음 c 를 적용하는 행렬(PDF 의 m × c — `cm` 이 CTM 에 얹히는 꼴) */
export const concat = (c, m) => [
  m[0] * c[0] + m[1] * c[2], m[0] * c[1] + m[1] * c[3],
  m[2] * c[0] + m[3] * c[2], m[2] * c[1] + m[3] * c[3],
  m[4] * c[0] + m[5] * c[2] + c[4], m[4] * c[1] + m[5] * c[3] + c[5],
];
const IDENTITY = [1, 0, 0, 1, 0, 0];

/** 그리기 연산 → 그리기의 꼴과 크기(그림 그리기가 아니면 null) */
function paintOf(fn, args) {
  if (fn === OPS.paintImageXObject) return { kind: "xobject", objId: args[0], inlineData: null, width: args[1], height: args[2] };
  if (fn === OPS.paintInlineImageXObject) return { kind: "inline", objId: null, inlineData: args[0], width: args[0].width, height: args[0].height };
  if (fn === OPS.paintImageMaskXObject) return { kind: "mask", objId: typeof args[0].data === "string" ? args[0].data : null, inlineData: typeof args[0].data === "string" ? null : args[0], width: args[0].width, height: args[0].height };
  if (fn === OPS.paintSolidColorImageMask) return { kind: "solid-mask", objId: null, inlineData: null, width: 1, height: 1 };
  return null;
}

/** 연산 목록(fnArray·argsArray) → 그림 그리기들(순수 함수 — 시험이 직접 부른다) */
export function paintsFromOps(fnArray, argsArray) {
  const out = [], stack = [], groups = [], runs = [0];
  let ctm = IDENTITY, depth = 0, run = 0;
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i], args = argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = concat(ctm, args);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(ctm);
      depth++;
      runs.push(++run);
      if (Array.isArray(args[0]) || ArrayBuffer.isView(args[0])) ctm = concat(ctm, [...args[0]]);
    } else if (fn === OPS.beginGroup) groups.push(Boolean(args[0]?.smask));
    else if (fn === OPS.endGroup) groups.pop();
    else if (fn === OPS.paintFormXObjectEnd) {
      ctm = stack.pop() ?? ctm;
      depth = Math.max(0, depth - 1);
      if (runs.length > 1) runs.pop();
    } else {
      const p = paintOf(fn, args);
      if (p !== null) out.push({ index: out.length, op: i, ...p, transform: ctm, inForm: depth > 0, formDepth: depth, formRun: runs.at(-1), inSoftMask: groups.includes(true) });
    }
  }
  return out;
}

/** 쪽(PDF.js PDFPageProxy)의 그림 그리기 */
export async function imagePaints(page) {
  const ops = await page.getOperatorList({ annotationMode: AnnotationMode.DISABLE });
  return paintsFromOps(ops.fnArray, ops.argsArray);
}

/** 그리기의 그림 자료(PDF.js 가 그리기 길에서 만든 것 — { width, height, kind?, data } 또는 마스크 { width, height, data }). 얻지 못하면 null */
export function paintData(page, paint) {
  if (paint.inlineData !== null) return Promise.resolve(paint.inlineData);
  if (paint.objId === null) return Promise.resolve(null);
  const store = paint.objId.startsWith("g_") ? page.commonObjs : page.objs;
  return new Promise((resolve) => {
    try { store.get(paint.objId, (data) => resolve(data ?? null)); } catch { resolve(null); }
  });
}
