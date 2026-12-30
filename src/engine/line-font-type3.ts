// Type 3 글리프 절차가 바깥(글자) 색으로 그려지는가(4단계 B 과제 4 — 과제 3 검토 Minor 2): 줄 색 서식이 그 글자에 닿는지 판정한다.
// 설치본 PDF.js 6.5.438(pdf.worker.mjs 의 Type 3 읽기 — CharProcs 마다 연산자 목록을 만든 뒤 fnArray[0] 을 본다):
// 첫 명령이 setCharWidthAndBounds(d1)면 절차 안의 색·색 공간·음영 명령을 지우고 바깥 색을 쓴다. setCharWidth(d0)면 색 명령을 두고
// 불투명도만 1 로 정한다 — 절차가 스스로 색을 정할 수 있어 바깥 색이 닿는다고 말할 수 없다.
// 그래서 첫 명령이 꼭 `d1`(수 6개)일 때만 참. 절차를 찾지 못함·풀지 못함·문법 오류·다른 첫 명령은 거짓(틀리게 고칠 바에는 거절한다).
// 4단계 B 과제 12b: 같은 첫 명령으로 글리프 윤곽 경계도 낸다(type3Glyphs 의 ink).
import { PDFArray, PDFDict, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import type { CodeUnit } from "./line-cmap.ts";
import { ContentSyntaxError, iterateContentOps } from "./content-tokens.ts";
import { get, numbersOf, streamBytes, type FontLoaders } from "./line-font-dict.ts";
import { saneInk, type InkAnswer, type InkBox, type InkOf } from "./line-font-ink.ts";

/** 절차의 첫 명령: d1(수 6개 — 그 상자 [llx lly urx ury]), 그 밖의 명령·d0, 절차를 찾지 못함·풀지 못함·문법 오류(null) */
type FirstOp = { readonly d1: InkBox | null } | null;

/** 절차 바이트의 첫 명령. 문법 오류면 null */
function firstOp(bytes: Uint8Array): FirstOp {
  try {
    for (const op of iterateContentOps(bytes)) {
      const nums = op.operands.map((o) => (o.kind === "number" && Number.isFinite(o.value) ? o.value : NaN));
      const d1 = op.op === "d1" && nums.length === 6 && nums.every((v) => !Number.isNaN(v));
      return { d1: d1 ? [nums[2]!, nums[3]!, nums[4]!, nums[5]!] : null };
    }
    return { d1: null };
  } catch (e) {
    if (!(e instanceof ContentSyntaxError)) throw e;
  }
  return null;
}

/** Type 3 글자 하나의 사실: 바깥 색으로 그려지는가(4단계 B 과제 4), 글리프 윤곽 경계(과제 12b) */
export interface Type3Glyphs {
  readonly usesTextColor: (unit: CodeUnit) => boolean;
  readonly ink: InkOf;
}

/**
 * Type 3 폰트 사전 dict 의 코드별 사실. names 는 코드 → 글리프 이름(인코딩 + Differences, 모르면 ""). scale 은 FontMatrix 의 가로·세로 배율 ÷ 0.001
 * (대각 꼴이 아니면 null — 윤곽 모름). 코드마다 절차를 한 번만 풀고(폰트 읽기의 바이트 예산 loaders.work.bytes 안에서) 첫 명령을 본다.
 * 윤곽(PDF.js 의 setCharWidthAndBounds 는 d1 상자로 잘라 그린다): d1 이면 그 상자, d0·다른 첫 명령이면 /FontBBox(없거나 꼴이 틀리면 모름),
 * 절차를 찾지 못함·풀지 못함이면 모름 — 모두 FontMatrix 배율을 곱한 1/1000 글자 공간
 */
export function type3Glyphs(ctx: PDFContext, dict: PDFDict, names: readonly string[], loaders: FontLoaders, scale: { readonly x: number; readonly y: number } | null): Type3Glyphs {
  const memo = new Map<number, FirstOp>();
  let procs: Map<string, PDFObject> | null = null;
  const procOf = (name: string): PDFObject | undefined => {
    if (procs === null) {
      const d = get(ctx, dict, "CharProcs");
      procs = new Map(d instanceof PDFDict ? d.entries().map(([k, v]) => [k.decodeText(), v] as const) : []);
    }
    return procs.get(name);
  };
  const opOf = (u: CodeUnit): FirstOp => {
    if (u.bytes !== 1 || !Number.isInteger(u.code) || u.code < 0 || u.code > 255) return null;
    if (memo.has(u.code)) return memo.get(u.code)!;
    const name = names[u.code] ?? "";
    const s = name === "" ? undefined : ctx.lookup(procOf(name));
    const bytes = s instanceof PDFStream ? streamBytes(s, loaders.work.bytes) : null;
    const op = bytes === null ? null : firstOp(bytes);
    memo.set(u.code, op);
    return op;
  };
  const bboxRaw = get(ctx, dict, "FontBBox");
  const fontBBox = bboxRaw instanceof PDFArray && bboxRaw.size() === 4 ? numbersOf(ctx, bboxRaw) : null;
  // 넓이가 없는 FontBBox(흔한 [0 0 0 0] — 상자를 적지 않은 것)는 잉크를 말하지 않는다: 모름(수정 1)
  const fontBox: InkBox | null = fontBBox !== null && fontBBox.every((v) => v !== null) && fontBBox[0] !== fontBBox[2] && fontBBox[1] !== fontBBox[3]
    ? [Math.min(fontBBox[0]!, fontBBox[2]!), Math.min(fontBBox[1]!, fontBBox[3]!), Math.max(fontBBox[0]!, fontBBox[2]!), Math.max(fontBBox[1]!, fontBBox[3]!)] : null;
  const scaled = (b: InkBox, k: { readonly x: number; readonly y: number }): InkAnswer => {
    const xs = [b[0] * k.x, b[2] * k.x], ys = [b[1] * k.y, b[3] * k.y];
    return saneInk([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
  };
  return {
    usesTextColor: (u) => opOf(u)?.d1 != null,
    ink(u) {
      const op = opOf(u);
      if (op === null || scale === null) return null;
      const b = op.d1 ?? fontBox;
      return b === null ? null : scaled(b, scale);
    },
  };
}
