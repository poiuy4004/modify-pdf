// 시험 전용: 화면과 같은 해석기(PDF.js legacy)가 문서의 문자열들을 어떻게 읽는지와, 읽는 동안 낸 경고 수(Node 전용).
// 문자열: 카탈로그 /Lang·문서 정보 /Title·쪽 이름표·링크 주석의 URL·주석 /Contents. 경고: PDF.js 의 warn()(console.warn "Warning:").
import { join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

// 표준 14 글꼴 자료(없으면 PDF.js 가 Helvetica 등에서 경고를 낸다 — 화면은 앱이 같은 자료를 준다)
const STANDARD_FONTS = join(import.meta.dirname, "../../../node_modules/pdfjs-dist/standard_fonts/");

export interface PdfjsStrings {
  readonly warnings: string[];
  readonly language: unknown;
  readonly title: unknown;
  readonly labels: readonly string[] | null;
  /** 쪽마다 링크 URL·주석 내용·글자 */
  readonly pages: readonly { urls: unknown[]; contents: unknown[]; text: string }[];
}

/** 쪽마다 주석과 글자를 읽어 그리기 연산까지 만든다(글꼴 읽기 실패도 경고로 드러나게) */
export async function pdfjsStrings(bytes: Uint8Array, password?: string): Promise<PdfjsStrings> {
  const warnings: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => void warnings.push(args.map(String).join(" "));
  const task = getDocument({ data: bytes.slice(), verbosity: 1, standardFontDataUrl: STANDARD_FONTS, ...(password !== undefined ? { password } : {}) });
  try {
    const pdf = await task.promise;
    const meta = (await pdf.getMetadata()).info as Record<string, unknown>;
    const pages: PdfjsStrings["pages"][number][] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const annots = await page.getAnnotations();
      const text = (await page.getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join("");
      await page.getOperatorList();
      pages.push({ urls: annots.map((a) => a.unsafeUrl ?? a.url), contents: annots.map((a) => a.contentsObj?.str), text });
    }
    return { warnings, language: meta.Language, title: meta.Title, labels: await pdf.getPageLabels(), pages };
  } finally {
    await task.destroy();
    console.warn = original;
  }
}
