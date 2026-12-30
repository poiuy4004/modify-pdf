// 여러 줄 글 칸의 줄바꿈(5단계 C D9, 검토 M9): pdf-lib 은 공백이 없는 긴 글(한글 등)을 칸 너비에서 나누지 않으므로
// 그리는 동안만 글자 단위로 나눈 글을 공급자에 준다(/V 는 쓰기 단계에서 원래 글로 쓴다). 크기 0(자동)은 4~12 에서 높이에 맞는 가장 큰 크기로 정한다.
import type { PDFFont, PDFWidgetAnnotation } from "@cantoo/pdf-lib";

export interface WrapPlan { readonly text: string; /** 그리는 동안 DA 에 둘 크기(고정 크기면 null) */ readonly size: number | null }
const AUTO_MIN = 4, AUTO_MAX = 12, PADDING = 1;

/** 위젯 안쪽 글 영역(pdf-lib 공급자와 같은 여백: 테두리 + 1) */
function innerBounds(widget: PDFWidgetAnnotation): { width: number; height: number } {
  const r = widget.getRectangle();
  const rot = ((Math.round((widget.getAppearanceCharacteristics()?.getRotation() ?? 0) / 90) * 90) % 360 + 360) % 360;
  const [w, h] = rot === 90 || rot === 270 ? [r.height, r.width] : [r.width, r.height];
  const pad = 2 * ((widget.getBorderStyle()?.getWidth() ?? 0) + PADDING);
  return { width: w - pad, height: h - pad };
}

/** 한 문단을 너비 안으로: 공백이 있으면 거기서, 없으면 글자 사이에서 끊는다. 결합 문자는 앞 글자에 붙인다(M3) */
function wrapParagraph(par: string, fits: (s: string) => boolean): string[] {
  const out: string[] = [];
  let line = "";
  for (const ch of par) {
    if (line === "" || /^\p{M}$/u.test(ch) || fits(line + ch)) { line += ch; continue; }
    const sp = line.lastIndexOf(" ");
    if (sp > 0 && ch !== " ") {
      out.push(line.slice(0, sp));
      line = line.slice(sp + 1);
      if (line === "" || fits(line + ch)) { line += ch; continue; } // 남은 부분에 이어 붙여도 들어가야 한다
    }
    out.push(line);
    line = ch === " " ? "" : ch;
  }
  out.push(line);
  return out;
}

function wrapAt(text: string, font: PDFFont, width: number, size: number): string[] {
  const fits = (s: string): boolean => font.widthOfTextAtSize(s, size) < width; // pdf-lib splitOutLines 와 같은 기준(M4)
  return text.split(/\r\n|\r|\n/).flatMap((p) => wrapParagraph(p, fits));
}

export function wrapMultiline(text: string, font: PDFFont, widget: PDFWidgetAnnotation, daSize: number | null): WrapPlan {
  const { width, height } = innerBounds(widget);
  if (daSize !== null && daSize > 0) return { text: wrapAt(text, font, width, daSize).join("\n"), size: null };
  for (let s = AUTO_MAX; s > AUTO_MIN; s--) {
    const lines = wrapAt(text, font, width, s);
    if (lines.length * font.heightAtSize(s) * 1.2 <= height) return { text: lines.join("\n"), size: s };
  }
  return { text: wrapAt(text, font, width, AUTO_MIN).join("\n"), size: AUTO_MIN };
}
