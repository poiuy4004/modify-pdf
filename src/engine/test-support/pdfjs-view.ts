// 시험 전용: 화면과 같은 해석기(PDF.js legacy 빌드)가 문서를 어떻게 읽는지(Node 전용, 본 코드에서 가져오지 않는다).
import { OPS, getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export interface PdfjsPage {
  /** 쪽 글자(글자 조각을 이은 것) */
  readonly text: string;
  /** 그리기 연산 가운데 그림·글자·양식에 관한 것(이름) */
  readonly ops: readonly string[];
  /** 보이는 크기(회전 반영, 1배) */
  readonly width: number;
  readonly height: number;
  readonly annotations: number;
}

const OP_NAMES = new Map<number, string>(Object.entries(OPS).map(([name, code]) => [code as number, name]));
const DRAWING = /paintImage|showText|paintFormXObjectBegin|paintType3/;

/** 연산 목록(fnArray·argsArray)과 그 인자 안에 든 연산 목록(무늬 IR 등)의 연산 이름을 차례로 모은다 */
function collectOps(x: unknown, out: string[], depth: number): void {
  if (depth > 8 || x === null || typeof x !== "object") return;
  const list = x as { fnArray?: unknown; argsArray?: unknown };
  if (Array.isArray(list.fnArray)) {
    for (const f of list.fnArray) out.push(OP_NAMES.get(f as number) ?? String(f));
    collectOps(list.argsArray, out, depth + 1);
  } else if (Array.isArray(x)) for (const y of x) collectOps(y, out, depth + 1);
}

/** 쪽 하나(1부터)의 그림·글자·양식 연산 이름 — 무늬(tiling pattern)처럼 인자 안에 든 연산 목록까지 들어가 모은다 */
export async function pdfjsDeepOps(bytes: Uint8Array, page: number): Promise<string[]> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  try {
    const list = await (await (await task.promise).getPage(page)).getOperatorList();
    const out: string[] = [];
    collectOps(list, out, 0);
    return out.filter((n) => DRAWING.test(n));
  } finally {
    await task.destroy();
  }
}

/** PDF.js 가 읽은 쪽들. 열지 못하면 던진다 */
export async function pdfjsPages(bytes: Uint8Array, password?: string): Promise<PdfjsPage[]> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0, ...(password !== undefined ? { password } : {}) });
  try {
    const pdf = await task.promise;
    const out: PdfjsPage[] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const list = await page.getOperatorList();
      const viewport = page.getViewport({ scale: 1 });
      out.push({
        text: content.items.map((i) => ("str" in i ? i.str : "")).join(""),
        ops: list.fnArray.map((f) => OP_NAMES.get(f) ?? String(f)).filter((n) => DRAWING.test(n)),
        width: Math.round(viewport.width),
        height: Math.round(viewport.height),
        annotations: (await page.getAnnotations()).length,
      });
    }
    return out;
  } finally {
    await task.destroy();
  }
}
