// 기준 A (Task 5 수정 1차, Step 5b): PDF.js 가 화면에 그릴 때 쓰는 글자별 원점.
// PDF.js 의 그리기 경로(getOperatorList → canvas.js showText/showType3Text)를 그대로 따라가 펜 위치를 계산한다.
// 텍스트 항목 경로(getTextContent)와는 다른 구현이다(작업자 쪽 handleText 로 만든 글리프 배열과 표시 쪽 canvas 상태).
// 옮긴 곳: pdfjs-dist 6.5.438 legacy/build/pdf.mjs
//   CanvasGraphics.save/restore(현재 상태 전체를 복제·복원: 글자 행렬·x·y 포함), transform, beginText, setTextMatrix,
//   moveText, setLeadingMoveText, setLeading(leading = −인자), nextLine, setCharSpacing, setWordSpacing, setHScale(÷100),
//   setTextRise, setFont(크기 음수면 fontDirection −1), setGState 의 "Font", paintFormXObjectBegin(save + transform)/End(restore),
//   showText: TJ 숫자 x += −n·크기/1000, 글자 전진 = width·크기·fontMatrix[0] + (isSpace ? Tw : 0) + Tc, 끝에 current.x += x·Th.
//   showType3Text: 같은 식(width·fontMatrix[0]·크기 + 간격)을 글자마다 current.x 에 더한다.
// 원점 = textMatrix × CTM 로 옮긴 (current.x + 펜·Th, current.y + Ts). canvas 가 그릴 때 하는 글자 폭 보정(remeasure 의 가운데 맞춤)은
// 펜 위치가 아니라 그림 위치라서 넣지 않는다. 세로쓰기 글꼴은 따로 표시(vertical)만 하고 계산하지 않는다.
import { OPS, AnnotationMode } from 'pdfjs-dist/legacy/build/pdf.mjs';

const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const IDENTITY = [1, 0, 0, 1, 0, 0];

// pageProxy: getDocument({ fontExtraProperties: true }) 로 연 문서의 PDFPageProxy.
// 결과: [{ code, unicode, origin:[x,y], width(사용자 좌표 pt, 글리프 폭만), dir:[ux,uy], vertical }]
export async function pdfjsPenGlyphs(pageProxy) {
  const ol = await pageProxy.getOperatorList({ annotationMode: AnnotationMode.DISABLE });
  const out = [];
  let st = {
    ctm: IDENTITY, textMatrix: null, x: 0, y: 0, lineX: 0, lineY: 0, leading: 0, charSpacing: 0, wordSpacing: 0,
    textHScale: 1, textRise: 0, font: null, fontSize: 0, fontDirection: 1, fontMatrix: [0.001, 0, 0, 0.001, 0, 0],
  };
  const stack = [];
  const moveText = (x, y) => { st.x = st.lineX += x; st.y = st.lineY += y; };
  const setFont = (name, size) => {
    const f = pageProxy.commonObjs.get(name);
    st.font = f;
    st.fontMatrix = f?.fontMatrix ?? [0.001, 0, 0, 0.001, 0, 0];
    if (size < 0) { size = -size; st.fontDirection = -1; } else st.fontDirection = 1;
    st.fontSize = size;
  };
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i];
    const a = ol.argsArray[i];
    switch (fn) {
      case OPS.save: stack.push(st); st = { ...st }; break;
      case OPS.restore: if (stack.length) st = stack.pop(); break;
      case OPS.transform: st.ctm = mul(a, st.ctm); break;
      case OPS.paintFormXObjectBegin: stack.push(st); st = { ...st }; if (a[0]) st.ctm = mul(a[0], st.ctm); break;
      case OPS.paintFormXObjectEnd: if (stack.length) st = stack.pop(); break;
      case OPS.beginText: st.textMatrix = null; st.x = st.lineX = 0; st.y = st.lineY = 0; break;
      case OPS.setTextMatrix: st.textMatrix = Array.isArray(a[0]) || ArrayBuffer.isView(a[0]) ? [...a[0]] : [...a]; st.x = st.lineX = 0; st.y = st.lineY = 0; break;
      case OPS.moveText: moveText(a[0], a[1]); break;
      case OPS.setLeadingMoveText: st.leading = a[1]; moveText(a[0], a[1]); break; // setLeading(−y): leading = −(−y) = y
      case OPS.setLeading: st.leading = -a[0]; break;
      case OPS.nextLine: moveText(0, st.leading); break;
      case OPS.setCharSpacing: st.charSpacing = a[0]; break;
      case OPS.setWordSpacing: st.wordSpacing = a[0]; break;
      case OPS.setHScale: st.textHScale = a[0] / 100; break;
      case OPS.setTextRise: st.textRise = a[0]; break;
      case OPS.setFont: setFont(a[0], a[1]); break;
      case OPS.setGState: for (const [k, v] of a[0]) if (k === 'Font') setFont(v[0], v[1]); break;
      case OPS.showText: {
        if (!st.font || st.fontSize === 0) break;
        const glyphs = a[0];
        const T = mul(st.textMatrix ?? IDENTITY, st.ctm);
        const th = st.textHScale * st.fontDirection;
        const vertical = !!st.font.vertical;
        const len = Math.hypot(T[0], T[1]) || 1;
        const dir = [T[0] / len * Math.sign(th || 1), T[1] / len * Math.sign(th || 1)];
        const sx = Math.hypot(T[0], T[1]);
        const type3 = !!st.font.isType3Font;
        let pen = 0; // canvas showText 의 x (Th 를 곱하기 전)
        for (const g of glyphs) {
          if (typeof g === 'number') { pen += (vertical ? 1 : -1) * g * st.fontSize / 1000; continue; }
          const spacing = (g.isSpace ? st.wordSpacing : 0) + st.charSpacing;
          const origin = apply(T, st.x + pen * th, st.y + st.textRise);
          const adv = type3 ? g.width * st.fontMatrix[0] * st.fontSize : g.width * st.fontSize * st.fontMatrix[0];
          out.push({ code: g.originalCharCode, unicode: g.unicode, origin, width: Math.abs(adv * th) * sx, dir, vertical });
          pen += adv + spacing * st.fontDirection;
        }
        if (vertical) st.y -= pen; else st.x += pen * th;
        break;
      }
      default: break;
    }
  }
  return out;
}
