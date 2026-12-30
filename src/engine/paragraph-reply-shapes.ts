// 워커 경계의 문단 응답 꼴 검사(5단계 D 과제 10 — 계획 개정 2 F14): engine-connection.ts 가 paragraph-candidate·paragraph-judge 결과와 줄 정보(line-info·preview)의
// 문단 칸(과제 15)을 받기 전에 거른다
// (닫힌 실패 — 어긋나면 internal). 까닭은 손으로 쓴 목록이 아니라 isParagraphRefusal(core/paragraph-info.ts 의 PARAGRAPH_REFUSALS), 줄 까닭은 LINE_BLOCKS.
// 첫 화면 번들에 드는 파일이라 core 의 값 꼴(타입 가드·상수)만 쓴다.
import { LINE_BLOCKS } from "../core/line-info.ts";
import { isParagraphRefusal } from "../core/paragraph-info.ts";
import type { EngineResponse } from "./protocol.ts";

type Loose = Record<string, unknown>;
const isObj = (v: unknown): v is Loose => typeof v === "object" && v !== null && !Array.isArray(v);
const isIndex = (v: unknown): boolean => Number.isInteger(v) && (v as number) >= 0;
const isBox = (v: unknown): boolean => Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === "number" && Number.isFinite(n));
const isBlock = (v: unknown): boolean => (LINE_BLOCKS as readonly unknown[]).includes(v);
/** 선택 칸: 없거나 ok 를 만족한다 */
const opt = (o: Loose, k: string, ok: (v: unknown) => boolean): boolean => !Object.hasOwn(o, k) || ok(o[k]);

/** 문단 판정(ParagraphVerdict — 그대로인 문단은 lines 0) */
function verdictOk(v: unknown): boolean {
  if (!isObj(v) || !isIndex(v["lines"]) || !isIndex(v["grown"]) || typeof v["overlap"] !== "boolean") return false;
  return opt(v, "added", (n) => isIndex(n) && (n as number) > 0) && opt(v, "fontName", (s) => typeof s === "string");
}

/** 없는 글자의 조각과 글자(GlyphNeed — 문단 입력 칸의 글꼴 고르기가 읽는다, 과제 14): 열쇠·이름·글자는 글, 내장·판정 가능은 참거짓, 세리프·굵기는 참거짓·null, 종류는 넷 가운데 */
const needOk = (n: unknown): boolean => {
  const s = isObj(n) ? n["slot"] : null, chars = isObj(n) ? n["chars"] : null;
  return isObj(s) && Array.isArray(chars) && [s["key"], s["baseName"], ...chars].every((v) => typeof v === "string") && [s["embedded"], s["judgeable"]].every((v) => typeof v === "boolean")
    && [s["serif"], s["bold"]].every((v) => v === null || typeof v === "boolean") && ["type0", "truetype", "type1", "type3"].includes(s["kind"] as string);
};

const flowOk = (v: unknown): boolean => Array.isArray(v) && v.every((l) => isObj(l) && typeof l["text"] === "string" && isBox(l["box"]));

/** paragraph-judge 결과의 꼴 */
export function paragraphJudgementOk(r: unknown): boolean {
  if (!isObj(r)) return false;
  if (r["ok"] === true) {
    if (!verdictOk(r["verdict"]) || typeof r["unchanged"] !== "boolean" || !flowOk(r["flow"]) || !isBox(r["box"])) return false;
    return Array.isArray(r["overlaps"]) && r["overlaps"].every(isBox) && opt(r, "addedSlots", Array.isArray);
  }
  if (r["ok"] !== false || !isParagraphRefusal(r["reason"])) return false;
  return opt(r, "line", isIndex) && opt(r, "lineReason", (s) => typeof s === "string") && opt(r, "block", isBlock)
    && opt(r, "char", (s) => typeof s === "string") && opt(r, "needs", (v) => Array.isArray(v) && v.every(needOk));
}

/** paragraph-candidate 결과의 꼴: 사슬(0 이상 정수), 까닭(null 이거나 아는 까닭), 줄 까닭(선택) */
export function paragraphCandidateOk(r: unknown): boolean {
  if (!isObj(r) || !Array.isArray(r["chain"]) || !r["chain"].every(isIndex)) return false;
  return (r["refusal"] === null || isParagraphRefusal(r["refusal"])) && opt(r, "block", isBlock);
}

/**
 * 줄 정보의 문단 칸(과제 15 — 화면의 표시·다시 열기가 읽는다, 과제 10 m3): paragraphs 는 없거나 비지 않은 문단 정보 목록이고, 줄의 paragraph 는
 * 없거나 어느 문단의 첫 줄 번호이며 그 줄이 그 문단에 든다. 문단에 든 줄은 모두 paragraph 를 단다(withParagraphInfo 의 꼴)
 */
export function lineInfoParagraphsOk(r: unknown): boolean {
  if (!isObj(r)) return false;
  const ps = r["paragraphs"], owner = new Map<unknown, unknown>(), lines = r["lines"];
  if (!Array.isArray(lines)) return ps === undefined; // 줄 목록의 꼴은 이 검사의 몫이 아니다 — 문단 칸이 없을 때만 지난다
  if (ps !== undefined) {
    if (!Array.isArray(ps) || ps.length === 0) return false;
    for (const p of ps) {
      if (!isObj(p) || !Array.isArray(p["lines"]) || p["lines"].length === 0 || !p["lines"].every(isIndex) || !isBox(p["box"]) || !flowOk(p["flow"]) || !verdictOk(p["verdict"])) return false;
      for (const n of p["lines"]) { if (owner.has(n)) return false; owner.set(n, p["lines"][0]); } // 한 줄은 한 문단에만
    }
  }
  return lines.every((l) => isObj(l) && l["paragraph"] === owner.get(l["line"]) && opt(l, "paragraph", isIndex));
}

/** 성공 응답의 문단 결과가 꼴에 맞는가(그 밖의 응답은 맞음). 줄 정보(line-info, 미리보기의 lines)는 문단 칸만 본다 */
export function paragraphReplyOk(res: Extract<EngineResponse, { ok: true }>): boolean {
  if (res.type === "paragraph-judge") return paragraphJudgementOk(res.result);
  if (res.type === "paragraph-candidate") return paragraphCandidateOk(res.result);
  if (res.type === "line-info") return lineInfoParagraphsOk(res.result);
  if (res.type === "preview") return res.result.lines === undefined || lineInfoParagraphsOk(res.result.lines);
  return true;
}
