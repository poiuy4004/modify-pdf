// 3단계 검증(과제 19): 워커가 도는 엔진 세션(src/engine/session.ts createSession — 워커 처리기가 부르는 것 그대로)에 앱과 같은 요청을
// 보낸다. 쪽 미리보기는 앱의 미리보기 흐름(src/app/preview-flow.ts)과 같이 screenPreviewState + payloadForPage, 저장·추출·나누기는
// payloadForState(src/app/engine-payload.ts). 자산 창고·글꼴 창고는 get·bytes 만 있는 작은 꼴로 채운다.
// 4단계 A(과제 15): 세션에 미리 정의된 CMap 로더(node_modules/pdfjs-dist/cmaps — 워커는 같은 출처 fetch)를 넘기고, 줄 요청 셋(line-info·
// line-glyphs·line-judge)을 더했다. 4단계 C(과제 14): 보유 글꼴 등록(font-register)·조각 폭 표(line-font-sample)를 더했다. 5단계 B3(과제 17): 계획 번호·찾기 창 요청. 5단계 D(과제 10): 문단 후보·판정. 로더는 시험 보조(src/engine/test-support/line-docs.ts nodeCMaps)와 같은 일을 하지만 그것을 import 하지 않는다.
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { FONT_FILES } from "../../src/app/font-manifest.ts";
import { payloadForPage, payloadForState } from "../../src/app/engine-payload.ts";
import { previewState, screenPreviewState } from "../../src/core/preview-state.ts";
import { createSession } from "../../src/engine/session.ts";
import { NODE_DECODER_ENV } from "../../src/engine/test-support/decoder-env.ts";

// 글꼴 파일은 앱의 목록(font-manifest.ts FONT_FILES — 같은 출처 경로 "/fonts/…")대로 public/ 에서 읽는다
const PUBLIC = resolve(import.meta.dirname, "../../public");
const CMAPS = resolve(import.meta.dirname, "../../node_modules/pdfjs-dist/cmaps");

/** 미리 정의된 CMap 로더(이름 → bcmap 바이트, 없으면 null). 이름에 경로 글자가 있으면 읽지 않는다 */
export const nodeCMapLoader = async (name) => {
  if (!/^[A-Za-z0-9_.-]+$/.test(name)) return null;
  try { return new Uint8Array(await readFile(join(CMAPS, `${name}.bcmap`))); } catch { return null; }
};

/**
 * 시계를 고정한 세션(같은 입력 → 같은 저장 바이트). 실패 응답은 code(엔진 오류 코드)를 단 Error 로 던진다.
 * 그림 풀개 환경(5단계 B2 과제 6b 고침 1): 워커(src/engine/worker.ts)처럼 늘 넘긴다 — node 는 설치본 pdfjs-dist 의 JS 대체 풀개(test-support/decoder-env.ts,
 * decode-record-child.mjs 와 같은 상수). 넘기지 않으면 일부만 걸친 그림을 만난 가리기가 internal 을 던진다
 */
export function engineSession(now = new Date(Date.UTC(2026, 11, 20))) {
  const session = createSession({ now: () => now, loadCMap: nodeCMapLoader, decoders: NODE_DECODER_ENV, onInternalError: (e) => process.stderr.write(`[engine internal] ${e?.stack ?? e}\n`) });
  let id = 0;
  const unwrap = ({ response }) => {
    if (!response.ok) throw Object.assign(new Error(`${response.error.code}: ${response.error.message}`), { code: response.error.code });
    return response.result;
  };
  const call = async (req) => unwrap(await session.handle({ id: ++id, ...req }));
  /** 요청 번호와 답(약속)을 함께 — 진행 묻기를 그 요청과 나란히 보낸다(5단계 B3 과제 17) */
  const send = (req) => { const n = ++id; return { id: n, reply: session.handle({ id: n, ...req }).then(unwrap) }; };
  const fonts = new Map();
  const fontSource = { bytes: (k) => (fonts.has(k) ? fonts.get(k) : (fonts.set(k, new Uint8Array(readFileSync(join(PUBLIC, FONT_FILES[k].path)))), fonts.get(k))) };
  const images = new Map();
  const assetStore = { get: (id) => (images.has(id) ? { payload: images.get(id), bitmap: null, downscaledFrom: null } : undefined) };
  return {
    putImage: (assetId, payload) => images.set(assetId, payload),
    close: () => call({ type: "close" }),
    open: (sourceId, bytes, password) => call({ type: "open", sourceId, bytes: bytes.slice().buffer, ...(password ? { password } : {}) }),
    /** 화면용 정규화본(앱은 원본을 연 직후 늘 보낸다 — editable-source.ts. 세션이 그 사본을 남겨 첫 미리보기가 정규화를 다시 돌지 않는다) */
    normalize: async (sourceId) => new Uint8Array((await call({ type: "normalize", sourceId })).bytes),
    addSource: (sourceId, bytes, password) => call({ type: "add-source", sourceId, bytes: bytes.slice().buffer, ...(password ? { password } : {}) }),
    /** 화면이 보내는 미리보기(메모 뺌) — full 이면 메모를 넣은 previewState(저장과 같은 개체) */
    preview: async (state, page, full = false) => {
      const one = full ? previewState(state, page) : screenPreviewState(state, page);
      const out = await call({ type: "preview", sourceId: state.base, state: one, assets: payloadForPage(one, page, assetStore, fontSource) });
      return { ...out, bytes: new Uint8Array(out.bytes) };
    },
    /** 저장(내려받기·추출·나누기와 같은 요청). force: 상태가 원본 그대로여도 다시 쓴다(개체 없는 저장 — 검사 2 의 기준) */
    build: async (state, force = false) => {
      const out = await call({ type: "build", sourceId: state.base, state, assets: payloadForState(state, assetStore, fontSource), ...(force ? { forceRewrite: true } : {}) });
      return { ...out, bytes: new Uint8Array(out.bytes) };
    },
    /** 줄 정보(편집 edits 를 더한 지금 모습)·찍힌 글자 집합 한 묶음·판정(엔진 요청 그대로 — 화면의 line-flow 와 같은 길) */
    lineInfo: (sourceId, index, edits = [], rotation = 0) => call({ type: "line-info", sourceId, index, rotation, edits }),
    lineGlyphs: (sourceId) => call({ type: "line-glyphs", sourceId }),
    lineJudge: (sourceId, index, edit, others = []) => call({ type: "line-judge", sourceId, index, edit, others }),
    /** 5단계 D(과제 10): 문단 후보·판정(앱의 문단 흐름이 보내는 요청 그대로 — redactions 는 그 쪽의 적용된 가리기 사각형, 주지 않으면 싣지 않는다) */
    paragraphCandidate: (sourceId, index, line, redactions) => call({ type: "paragraph-candidate", sourceId, index, line, ...(redactions ? { redactions } : {}) }),
    paragraphJudge: (sourceId, index, edit, others = [], lines = [], redactions) =>
      call({ type: "paragraph-judge", sourceId, index, edit, others, lines, ...(redactions ? { redactions } : {}) }),
    /** 쪽 하나의 찾아 바꾸기(4단계 B — 앱의 replace-flow 와 같은 요청). body: { query, replacement, judge, edits?, only? } */
    lineReplace: (sourceId, index, body, rotation = 0) => call({ type: "line-replace", sourceId, index, rotation, edits: [], ...body }),
    layoutText: (input) => call({ type: "layout-text", input, fonts: { [input.font]: fontSource.bytes(input.font), "sans-400": fontSource.bytes("sans-400") } }),
    /** 4단계 C(과제 14): 보유 글꼴(FontKey 목록)을 엔진 등록소에 한 묶음으로 넣는다(앱의 glyph-font-registry-client 가 보내는 font-register 와 같은 요청) */
    registerOwned: (keys) => call({ type: "font-register", fonts: keys.map((k) => ({ key: `owned:${k}`, bytes: fontSource.bytes(k) })) }),
    /** 4단계 C: 조각 폭 표(line-font-sample — 판정 입력의 엔진 쪽) */
    lineFontSample: (sourceId, index, font) => call({ type: "line-font-sample", sourceId, index, font }),
    /** 5단계 A(과제 12): 쪽 하나의 그림 그리기 목록과 그림 편집 판정(앱의 image-draw-store·image-edit-flow 가 보내는 요청 그대로 — body 는 imageJudgeBody) */
    imageDraws: (sourceId, index) => call({ type: "image-draws", sourceId, index }),
    imageJudge: (body) => call({ type: "image-judge", ...body }),
    /** 5단계 B1(과제 13): 가리기 계산(앱의 redact-flow 가 보내는 요청 그대로 — candidates 는 쪽 → 적용하지 않은 영역 id, 짐은 저장과 같은 payloadForState) */
    redactPlan: (state, candidates) => call({ type: "redact-plan", sourceId: state.base, state, candidates, assets: payloadForState(state, assetStore, fontSource) }),
    /** 5단계 B3 과제 17: 가리기 계획을 번호와 함께 보낸다(redact-plan-progress 로 남은 곳 구간 시간을 잰다)·찾기 창 요청(redact-find)·진행 묻기 */
    redactPlanJob: (state, candidates) => send({ type: "redact-plan", sourceId: state.base, state, candidates, assets: payloadForState(state, assetStore, fontSource) }),
    redactFind: (state, query) => call({ type: "redact-find", sourceId: state.base, state, query, assets: payloadForState(state, assetStore, fontSource) }),
    ask: (req) => call(req),
    /** 보유 글꼴 바이트(판정 워커 후보 — 앱은 3단계 받기로 받는다) */
    ownedBytes: (k) => fontSource.bytes(k),
  };
}
