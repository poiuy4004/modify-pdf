// 판정 워커의 메시지 처리(4단계 C D18·D3′ — judge-worker.ts 가 self 에 잇는다. Node 시험이 따로 부른다).
// 한 번에 일 하나. 후보 얼굴은 요청마다 열고 끝나면 버린다(큰 CJK 후보 하나가 0.7~1GB RSS — 과제 2 측정. 쥐고 있지 않는다).
// 무거운 모듈(fontkit·PDF.js)은 deps 로 늦게 불러온다 — 워커가 뜰 때 싣지 않는다. 처리 중 던진 것은 error 답(화면이 [다시 시도]).
// 신뢰하지 않는 바이트는 풀기만 하고 실행하지 않는다(PDF.js 는 disableFontFace·isEvalSupported 기본 — pdf-glyph-table.ts).
import { inspectFont } from "./font-inspect.ts";
import { judgeFaceOf, openFace } from "./judge-face.ts";
import type { JudgeReply, JudgeRequest, PdfSampleResult } from "./judge-protocol.ts";
import { sampleFromPdf } from "./pdf-font-match.ts";
import { readPdfGlyphTable } from "./pdf-glyph-table.ts";
import type { Pdfjs } from "./pdfjs-float32.ts";
import { judgeSameFont, type JudgeResult } from "./same-font.ts";

export interface JudgeDeps {
  readonly fontkit: () => Promise<typeof import("@cantoo/fontkit")>;
  readonly pdfjs: () => Promise<Pdfjs>;
}
type Post = (m: JudgeReply) => void;

const UNOPENED: JudgeResult = { verdict: "unknown", why: "글꼴을 열지 못함", compared: 0, missing: 0, unreadable: 0, rescued: 0, widthMax: 0, outlineMax: 0 };

async function pdfSample(req: Extract<JudgeRequest, { type: "pdf-sample" }>, deps: JudgeDeps): Promise<PdfSampleResult> {
  const table = await readPdfGlyphTable(await deps.pdfjs(), req.pdf, {
    pages: req.pages, assets: req.assets, ...(req.password === undefined ? {} : { password: req.password }),
  });
  return { sample: sampleFromPdf(table, req.side), counts: { float16: table.float16, float32: table.float32 } };
}

async function judge(req: Extract<JudgeRequest, { type: "judge" }>, deps: JudgeDeps, post: Post): Promise<JudgeResult> {
  const font = openFace(await deps.fontkit(), req.font.bytes, req.font.face);
  if (font === null) return UNOPENED;
  return judgeSameFont(req.sample, judgeFaceOf(font), (step) => post({ id: req.id, type: "step", step }));
}

export async function handleJudgeRequest(req: JudgeRequest, post: Post, deps: JudgeDeps): Promise<void> {
  try {
    if (req.type === "inspect-font") post({ id: req.id, type: "inspect-font", result: inspectFont(await deps.fontkit(), req.bytes) });
    else if (req.type === "pdf-sample") post({ id: req.id, type: "pdf-sample", result: await pdfSample(req, deps) });
    else if (req.type === "judge") post({ id: req.id, type: "judge", result: await judge(req, deps, post) });
    else post({ id: (req as { id: number }).id, type: "error", message: `모르는 요청: ${String((req as { type?: unknown }).type)}` });
  } catch (e) {
    post({ id: req.id, type: "error", message: e instanceof Error ? e.message : String(e) });
  }
}
