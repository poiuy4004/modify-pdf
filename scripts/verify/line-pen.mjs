// 4단계 A 검증(과제 15, 스펙 8.1-1 "자기 비교 금지"): 편집 엔진과 따로 짠 글자 원점 읽기. PDF.js 가 화면에 그릴 때 쓰는 펜 위치를
// 연산자 목록(getOperatorList)을 걸으며 이 파일 안에서 따로 셈한다 — 엔진의 CMap·폭·내용 해석(src/engine 의 줄 모듈)을 쓰지 않는다.
// 확인한 곳(설치본 pdfjs-dist 6.5.438, legacy/build/pdf.mjs): 연산자 번호표 OPS(save 10·restore 11·transform 12·setGState 9·beginText 31·
// setCharSpacing 33·setWordSpacing 34·setHScale 35·setLeading 36·setFont 37·setTextRise 39·moveText 40·setLeadingMoveText 41·setTextMatrix 42·
// nextLine 43·showText 44·showSpacedText 45·nextLineShowText 46·nextLineSetSpacingShowText 47·paintFormXObjectBegin 74·End 75),
// CanvasGraphics 의 save(current.clone)·transform·beginText·setTextMatrix(행렬 하나, x·y 0)·moveText·setLeadingMoveText(setLeading(−y) 뒤
// moveText)·setLeading(leading = −인자)·nextLine(moveText(0, leading))·setHScale(÷100)·setFont(commonObjs.get(이름), 크기 음수면 방향 −1)·
// setGState 의 "Font"·paintFormXObjectBegin(save + transform(행렬))·showText(TJ 숫자 x += −n·크기/1000, 글자 전진 = width·크기·fontMatrix[0]
// + (isSpace ? Tw : 0) + Tc 에 방향을 곱함, 끝에 current.x += x·Th). 워커(legacy/build/pdf.worker.mjs)가 showSpacedText·nextLineShowText·
// nextLineSetSpacingShowText 를 nextLine·setWordSpacing·setCharSpacing + showText 로 바꿔 보낸다(그래도 넷을 모두 받는다).
// 글리프 객체 필드(pdf.worker.mjs fonts_Glyph): fontChar·unicode·width·isSpace, fontExtraProperties 일 때 originalCharCode.
// 4단계 B(과제 12): 채움 색을 함께 걷는다(line-pen-color.mjs 가 쓴다). 워커(pdf.worker.mjs 의 연산자 목록 만들기)는 g·rg·k·sc·scn 을 모두
// setFillRGBColor(인자 하나 — getRgbHex 의 "#rrggbb")로 바꿔 보내고, 색 공간 없는 scn 은 setFillTransparent, 무늬 scn 은 setFillColorN(무늬 IR)으로
// 보낸다. setFillColorSpace(cs)는 워커가 삼켜 목록에 없다(OPS 번호: setFillColorN 55·setFillRGBColor 59·setFillTransparent 93). 처음 채움은 검정.
// 글자마다 op(그 글자를 찍은 연산자의 목록 색인 — 같은 찍기 명령인지 가르는 데 쓴다)도 싣는다.
// 과제 12 수정 1: 획 색도 걷는다 — 워커는 G·RG·K·SC·SCN 을 setStrokeRGBColor("#rrggbb"), 색 공간 없는 SCN 을 setStrokeTransparent, 무늬를
// setStrokeColorN 으로 보낸다(OPS 58·92·53, 설치본 pdf.worker.mjs 41460~41565). 처음 획은 검정. 쪽 목록에는 view(PDF.js 쪽 상자 — CropBox ∩ MediaBox,
// 기본 사용자 공간: getTextContent 가 글자를 버리는 viewBox 와 같은 값, pdf.worker.mjs 65896)를 붙인다.
// 한계(따라 하지 않는 PDF.js 길): 세로 폰트는 PDF.js 가 -vmetric[0] 으로 y 를 나아가지만 펜은 width 로 셈한다. font.isInvalidPDFjsFont 길
// (PDF.js 가 글 전체를 한 번에 찍고 Tc·Tw·TJ 를 무시)도 따라 하지 않는다. 세로 줄은 엔진이 막고, 기준 1 은 원본·결과를 같은 펜으로 읽어 영향이 작다.
import { resolve, join } from "node:path";
import { AnnotationMode, OPS, getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const PDFJS = resolve(import.meta.dirname, "../../node_modules/pdfjs-dist");
const PATHS = { cMapUrl: `${join(PDFJS, "cmaps")}/`, cMapPacked: true, standardFontDataUrl: `${join(PDFJS, "standard_fonts")}/` };
const ID = [1, 0, 0, 1, 0, 0];
const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const fresh = () => ({ fill: "#000000", stroke: "#000000", op: -1, ctm: ID, tm: null, x: 0, y: 0, lineX: 0, lineY: 0, leading: 0, tc: 0, tw: 0, th: 1, rise: 0, font: null, fontName: null, size: 0, dir: 1, fm: [0.001, 0, 0, 0.001, 0, 0] });

/** 찍기 하나: 글자마다 원점(기본 사용자 공간)·글자 폭(pt, 간격 뺌)을 out 에 더하고 펜을 옮긴다 */
function show(st, glyphs, out) {
  if (st.font === null || st.size === 0) return;
  const T = mul(st.tm ?? ID, st.ctm);
  const th = st.th * st.dir;
  const vertical = !!st.font.vertical;
  const scale = Math.hypot(T[0], T[1]);
  let pen = 0;
  for (const g of glyphs) {
    if (typeof g === "number") { pen += (vertical ? 1 : -1) * g * st.size / 1000; continue; }
    const adv = g.width * st.size * st.fm[0];
    const [x, y] = apply(T, st.x + pen * th, st.y + st.rise);
    pen += vertical ? adv - ((g.isSpace ? st.tw : 0) + st.tc) * st.dir : adv + ((g.isSpace ? st.tw : 0) + st.tc) * st.dir;
    // 끝(ex, ey) = 원점 + 전진(글리프 폭·크기·장평 + Tc, 단일 바이트 공백이면 + Tw — TJ 숫자는 넣지 않는다). em = 크기 × 세로 배율(Type 3 의 FontMatrix 포함)
    const [ex, ey] = vertical ? [x, y] : apply(T, st.x + pen * th, st.y + st.rise);
    const em = st.size * Math.abs(st.fm[3]) * 1000 * Math.hypot(T[2], T[3]);
    out.push({ k: out.length, text: g.unicode ?? "", x, y, ex, ey, em, isSpace: !!g.isSpace, fontName: st.fontName, w: Math.abs(adv * th) * scale, code: g.originalCharCode ?? null, vertical, fill: st.fill, stroke: st.stroke, op: st.op });
  }
  if (vertical) st.y -= pen; else st.x += pen * th;
}

/** 연산자 하나로 상태를 옮긴다(찍기는 show). 새 상태를 돌려준다(save·restore 가 상태를 바꿔 끼운다) */
function step(fn, a, st, stack, objs, out) {
  const move = (x, y) => { st.x = st.lineX += x; st.y = st.lineY += y; };
  const font = (name, size) => {
    const f = objs.get(name);
    st.font = f; st.fontName = name; st.fm = f?.fontMatrix ?? [0.001, 0, 0, 0.001, 0, 0];
    st.dir = size < 0 ? -1 : 1; st.size = Math.abs(size);
  };
  switch (fn) {
    case OPS.save: stack.push(st); return { ...st };
    case OPS.restore: return stack.length ? stack.pop() : st;
    case OPS.transform: st.ctm = mul(a, st.ctm); break;
    case OPS.paintFormXObjectBegin: stack.push(st); st = { ...st }; if (a[0]) st.ctm = mul([...a[0]], st.ctm); return st;
    case OPS.paintFormXObjectEnd: return stack.length ? stack.pop() : st;
    case OPS.beginText: st.tm = null; st.x = st.lineX = 0; st.y = st.lineY = 0; break;
    case OPS.setTextMatrix: st.tm = a.length === 1 ? [...a[0]] : [...a]; st.x = st.lineX = 0; st.y = st.lineY = 0; break;
    case OPS.moveText: move(a[0], a[1]); break;
    case OPS.setLeadingMoveText: st.leading = a[1]; move(a[0], a[1]); break;
    case OPS.setLeading: st.leading = -a[0]; break;
    case OPS.nextLine: move(0, st.leading); break;
    case OPS.setCharSpacing: st.tc = a[0]; break;
    case OPS.setWordSpacing: st.tw = a[0]; break;
    case OPS.setHScale: st.th = a[0] / 100; break;
    case OPS.setTextRise: st.rise = a[0]; break;
    case OPS.setFont: font(a[0], a[1]); break;
    case OPS.setGState: for (const [k, v] of a[0]) if (k === "Font") font(v[0], v[1]); break;
    case OPS.setFillRGBColor: st.fill = a[0]; break;
    case OPS.setFillTransparent: st.fill = "transparent"; break;
    case OPS.setFillColorN: st.fill = "pattern"; break;
    case OPS.setStrokeRGBColor: st.stroke = a[0]; break;
    case OPS.setStrokeTransparent: st.stroke = "transparent"; break;
    case OPS.setStrokeColorN: st.stroke = "pattern"; break;
    case OPS.showText: case OPS.showSpacedText: show(st, a[0], out); break;
    case OPS.nextLineShowText: move(0, st.leading); show(st, a[0], out); break;
    case OPS.nextLineSetSpacingShowText: move(0, st.leading); st.tw = a[0]; st.tc = a[1]; show(st, a[2], out); break;
    default: break;
  }
  return st;
}

/** 쪽 하나(PDFPageProxy)의 글자 원점 목록 */
async function pageOrigins(page) {
  const list = await page.getOperatorList({ annotationMode: AnnotationMode.DISABLE });
  const out = [];
  const stack = [];
  let st = fresh();
  for (let i = 0; i < list.fnArray.length; i++) st = (st.op = i, step(list.fnArray[i], list.argsArray[i], st, stack, page.commonObjs, out));
  return out;
}

/** 여러 쪽(0부터)의 원점 목록: Map(쪽 → [{ k, text, x, y, ex, ey, em, isSpace, fontName, w, code, vertical, fill, stroke, op }] — 목록의 view 는 쪽 상자). 문서는 한 번만 연다 */
export async function penPages(pdfBytes, pageIndices, password = null) {
  const task = getDocument({ data: pdfBytes.slice(), verbosity: 0, fontExtraProperties: true, ...PATHS, ...(password ? { password } : {}) });
  try {
    const pdf = await task.promise;
    const out = new Map();
    for (const i of pageIndices) {
      const page = await pdf.getPage(i + 1);
      const list = await pageOrigins(page);
      list.view = [...page.view];
      out.set(i, list);
      page.cleanup();
    }
    return out;
  } finally {
    await task.destroy();
  }
}

/** PDF.js 의 연산자 목록과 PDF.js 가 읽은 글리프 폭으로 그 쪽의 글자마다 펜 원점을 낸다(엔진의 CMap·폭·내용 해석을 쓰지 않는다) */
export async function penOrigins(pdfBytes, pageIndex, password = null) {
  return (await penPages(pdfBytes, [pageIndex], password)).get(pageIndex);
}

/**
 * 두 원점 목록을 차례대로 견준다. map(앞 색인) → 뒤 색인(null 이면 견주지 않는다 — 지운 글자). tol(pt) 넘게 다르면 다름.
 * 뒤 목록에서 짝이 없는 색인이 있으면(map 이 범위 밖을 가리킴) 그 자리를 firstDiff 로, worst 를 Infinity 로
 */
export function compareOrigins(before, after, { map, tol }) {
  let worst = 0;
  let firstDiff = null;
  for (const g of before) {
    const j = map(g.k);
    if (j === null) continue;
    const h = after[j];
    const d = h === undefined ? Infinity : Math.max(Math.abs(h.x - g.x), Math.abs(h.y - g.y));
    if (d > worst) worst = d;
    if (d > tol && firstDiff === null) firstDiff = g.k;
  }
  return { same: firstDiff === null, worst, firstDiff };
}
