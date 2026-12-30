// 엔진 글꼴 등록소의 요청(4단계 C D5): font-register(묶음)·font-forget 처리와, 요청이 가리키는 글꼴 열쇠 모으기(세션이 그 열쇠들을 요청 동안 고정한다).
// 고정은 요청 처리기보다 앞이라, 열쇠 꼴만 맞으면 모르는 열쇠의 font-unknown 이 모양 검사(MALFORMED)·source-missing·열린 문서 없음보다 먼저 나온다
// (화면이 등록한 뒤 다시 보내면 그 오류가 그대로 나온다 — 비용은 등록 왕복 한 번).
import { isGlyphFontKey, type GlyphFontKey } from "../core/glyph-font-key.ts";
import { EngineError, MALFORMED_REQUEST_TEXT } from "./errors.ts";
import { loadFontkit, type FontkitModule } from "./font-shelf.ts";
import { forgetFonts, registerFonts } from "./font-registry.ts";
import type { EngineRequest, EngineResponse, FontRegistration } from "./protocol.ts";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** 편집 목록(모양을 믿지 않는다)에서 font.key 들 — 꼴이 맞는 열쇠만(편집 모양 검사는 각 요청 처리기가 한다) */
function keysOf(edits: unknown): GlyphFontKey[] {
  if (!Array.isArray(edits)) return [];
  const out: GlyphFontKey[] = [];
  for (const e of edits as unknown[]) {
    const font = isRecord(e) ? e["font"] : undefined;
    const key = isRecord(font) ? font["key"] : undefined;
    if (isGlyphFontKey(key)) out.push(key);
  }
  return out;
}

/** 상태의 모든 쪽 줄 편집과 문단 편집(5단계 D — 문단 편집도 font 를 싣는다) */
function stateEdits(state: unknown): unknown[] {
  const tables = isRecord(state) ? [state["lineEdits"], state["paragraphEdits"]] : [];
  return tables.flatMap((t) => (isRecord(t) ? Object.values(t).flatMap((v) => (Array.isArray(v) ? (v as unknown[]) : [])) : []));
}

/** 요청이 가리키는 새 글자 글꼴 열쇠(줄 요청·그림 판정·build·preview·redact-plan). 그 밖의 요청은 빈 목록 */
export function referencedFontKeys(req: EngineRequest): GlyphFontKey[] {
  if (!isRecord(req)) return [];
  switch (req.type) {
    // 5단계 D 과제 10: 줄 요청 넷이 싣는 문단 편집(paragraphs)과 문단 판정의 편집도 font 를 싣는다 — 함께 계산하므로 같이 고정한다
    case "line-info":
      return [...keysOf(req.edits), ...keysOf(req.paragraphs)];
    case "line-replace":
      // 과제 9: fonts 지도(조각 열쇠 → 글꼴 선택)의 값도 편집의 font 와 같은 꼴이라 같이 모은다(배열이 아닌 객체만 — 모양 검사는 처리기가 한다)
      return [...keysOf(req.edits), ...keysOf(isRecord(req.fonts) && !Array.isArray(req.fonts) ? Object.values(req.fonts).map((font) => ({ font })) : []), ...keysOf(req.paragraphs)];
    case "line-judge":
      return [...keysOf([req.edit, ...(Array.isArray(req.others) ? req.others : [])]), ...keysOf(req.paragraphs)];
    case "paragraph-judge":
      return keysOf([req.edit, ...(Array.isArray(req.others) ? req.others : []), ...(Array.isArray(req.lines) ? req.lines : [])]);
    case "image-judge":
      // 5단계 A: 그림 판정도 그 쪽의 글 편집을 계산한다(글 패치와의 겹침) — 사용자 글꼴 편집이 있으면 그 열쇠를 고정해야 계산이 된다
      return [...keysOf(req.lines), ...keysOf(req.paragraphs)];
    case "build":
    case "preview":
    case "redact-plan": // 가리기 계획(5단계 B1 과제 7)도 저장과 같은 다시 쓰기라 상태의 글 편집을 계산한다
    case "redact-find": // 찾기 창 요청(5단계 B3 과제 14)도 같은 다시 쓰기
      return keysOf(stateEdits(req.state));
    default:
      return [];
  }
}

async function fontkitModule(): Promise<FontkitModule> {
  try {
    return await loadFontkit();
  } catch {
    throw new EngineError("font-unavailable", "글꼴 해석기를 불러오지 못했습니다");
  }
}

const isRegistration = (v: unknown): v is FontRegistration => isRecord(v) && isGlyphFontKey(v["key"]) && v["bytes"] instanceof Uint8Array;

/** font-register: 묶음의 열쇠·바이트와 keep(있으면 열쇠 배열) 모양을 모두 본 뒤 한 번에 등록한다(묶음·keep 고정 — font-registry.ts registerFonts) */
export async function runFontRegister(req: Extract<EngineRequest, { type: "font-register" }>): Promise<EngineResponse> {
  const fonts: unknown = req.fonts;
  const keep: unknown = req.keep ?? [];
  if (!Array.isArray(fonts) || !(fonts as unknown[]).every(isRegistration)) throw new EngineError("internal", MALFORMED_REQUEST_TEXT);
  if (!Array.isArray(keep) || !(keep as unknown[]).every(isGlyphFontKey)) throw new EngineError("internal", MALFORMED_REQUEST_TEXT);
  await registerFonts(fonts as readonly FontRegistration[], await fontkitModule(), keep as readonly GlyphFontKey[]);
  return { id: req.id, ok: true, type: "font-register" };
}

/** font-forget: 꼴이 맞는 열쇠만 잊는다(꼴이 틀린 열쇠는 등록될 수 없으므로 건너뛴다) */
export function runFontForget(req: Extract<EngineRequest, { type: "font-forget" }>): EngineResponse {
  if (!Array.isArray(req.keys)) throw new EngineError("internal", MALFORMED_REQUEST_TEXT);
  forgetFonts((req.keys as readonly unknown[]).filter(isGlyphFontKey));
  return { id: req.id, ok: true, type: "font-forget" };
}
