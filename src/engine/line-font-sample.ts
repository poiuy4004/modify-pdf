// 조각 폭 표(4단계 C 과제 2 — 계획 개정 1 의 D3′·D14): 판정 워커가 PDF.js 글자표를 조각에 잇고 폭을 정할 때 쓰는 엔진 쪽 입력.
// 엔진은 조각 정보(FontSlot)·identity·폭 표만 낸다 — 윤곽은 판정 워커의 PDF.js 가 읽는다(엔진의 내장 윤곽 읽기는 범위가 좁아 첫 재측정이 막혔다).
// 폭 표: 편집하는 쪽(index)과 원본 앞 5쪽(samplePages)에서 그 사전으로 보이게 찍힌 코드(Tr 3·7 제외)를 쪽 차례로 코드마다 한 번 모아
// LineFont.tableWidth(/W·/DW·/Widths 만 읽는 사전 읽기 — 폰트 프로그램을 읽을 수 있는지와 무관)를 붙인다. 코드가 SAMPLE_MAX_CODES 를 넘으면 앞에서 자른다.
// 사전 찾기는 열쇠의 참조로(D4) — 이름이 아니라 같은 객체로 잇는다. 판정할 수 없는 조각(judgeable false)은 폭 표를 모으지 않는다.
// 잇기 입력: 조각의 이름들(꼬리표 그대로 — rawNames)과, 같은 쪽들에 찍힌 내장되지 않은 다른 사전의 이름들(판정 워커가 대체 글꼴로 잇지 않게).
// identity 는 Type0 + Identity-H/V 만 본다(선행 측정과 같은 규칙 — CIDToGIDMap 이 Identity 가 아니어도 코드 = CID 로 두고, CID ≠ GID 이면
// 판정이 엉뚱한 글리프와 견주어 reject·unknown 쪽으로 간다: 거짓 accept 는 아니다).
import { PDFDict, PDFRef } from "@cantoo/pdf-lib";
import type { SourceId } from "../core/doc-state.ts";
import { SAMPLE_MAX_CODES } from "../core/glyph-font-limits.ts";
import { INVISIBLE_MODES, samplePages } from "../core/glyph-sample.ts";
import type { SlotWidth } from "../core/glyph-sample.ts";
import type { CodeUnit } from "./line-cmap.ts";
import { get, nameText } from "./line-font-dict.ts";
import type { LineFont } from "./line-font.ts";
import { EngineError, MALFORMED_REQUEST_TEXT } from "./errors.ts";
import type { SourceLines } from "./line-shelf.ts";
import { rawNames, refTail, slotFromDict, slotOf, type FontSlot } from "./line-font-sample-slot.ts";

export { slotOf, type FontSlot } from "./line-font-sample-slot.ts";

/** 모양이 깨진 요청(line-requests.ts 의 malformed 와 같은 오류 — 그 모듈이 이 모듈을 부르므로 고리를 만들지 않게 여기서 짓는다) */
const malformed = (): EngineError => new EngineError("internal", MALFORMED_REQUEST_TEXT);

/**
 * names: 조각 이름들(꼬리표 그대로). nonEmbeddedNames: 모을 쪽에 찍힌 내장되지 않은 다른 사전의 이름들(core/glyph-sample.ts 의 SlotSide).
 * identity: Identity-H/V 합성 폰트인가(코드 = CID). widths: 코드 → 폭 표 값(1/1000em, 표에 없으면 null).
 * unreadable: 모을 쪽 가운데 읽지 못한 쪽 수(모형이 없음). 0 이 아니면 폭 표에 빠진 코드가 있을 수 있다(판정 워커는 그 코드에 PDF.js 폭을 쓴다)
 */
export interface LineFontSampleResult {
  readonly slot: FontSlot;
  readonly names: readonly string[];
  readonly nonEmbeddedNames: readonly string[];
  readonly identity: boolean;
  readonly widths: readonly SlotWidth[];
  readonly unreadable: number;
}

/** 열쇠가 가리켜도 되는 폰트 사전의 /Subtype(위 사전 다섯 — 자손 CIDFont·주석 사전 등은 받지 않는다) */
const FONT_SUBTYPES: ReadonlySet<string> = new Set(["Type0", "Type1", "MMType1", "TrueType", "Type3"]);
/** 시험용 상한 */
export interface SampleLimits { readonly maxCodes?: number }

/** 내장되지 않은 폰트의 이름들(간접 사전이면 꼬리표 그대로, 직접 사전이면 LineFont 의 이름) */
function namesOf(lines: SourceLines, font: LineFont): string[] {
  const tail = refTail(font.id);
  if (tail === null) return font.baseName === "" ? [] : [font.baseName];
  const [n, g] = tail.split(" ").map(Number) as [number, number];
  const dict = lines.doc.context.lookup(PDFRef.of(n, g));
  return dict instanceof PDFDict ? rawNames(lines.doc.context, dict) : [];
}

/** 쪽들에서 그 id 의 폰트로 보이게 찍힌 코드(쪽 차례, 코드마다 한 번, 상한에서 자름)와 그 폰트, 다른 내장되지 않은 폰트의 이름들 */
async function collect(lines: SourceLines, pages: readonly number[], fontId: string, max: number) {
  const seen = new Set<number>();
  const units: CodeUnit[] = [];
  const others = new Map<string, LineFont>(); // 내장되지 않은 다른 폰트(id → 폰트)
  let font: LineFont | null = null, unreadable = 0;
  for (const i of pages) {
    const view = await lines.page(i);
    if (view.model === null) {
      unreadable++;
      continue;
    }
    for (const g of view.model.read.glyphs) {
      if (g.state.font !== fontId && !g.font.embedded) others.set(g.font.id, g.font);
      if (g.state.font !== fontId || INVISIBLE_MODES.has(g.state.mode)) continue;
      font ??= g.font;
      const k = g.unit.code * 8 + g.unit.bytes;
      if (seen.has(k) || seen.size >= max) continue;
      seen.add(k);
      units.push(g.unit);
    }
  }
  const nonEmbeddedNames = [...new Set([...others.values()].flatMap((f) => namesOf(lines, f)))];
  return { units, font, unreadable, nonEmbeddedNames };
}

/** 직접 사전의 열쇠(`direct:쪽:이름`): 그 쪽에서 그 이름으로 찍힌 직접 사전 폰트의 조각(폭 표 없음) */
async function directSlot(lines: SourceLines, sourceId: SourceId, rest: string): Promise<LineFontSampleResult> {
  const m = /^direct:(\d+):(.*)$/s.exec(rest);
  const page = m === null ? NaN : Number(m[1]);
  if (m === null || !(page < lines.builder.total)) throw malformed();
  const g = (await lines.page(page)).model?.read.glyphs.find((x) => x.fontName === m[2] && refTail(x.font.id) === null);
  if (g === undefined) throw malformed();
  const slot = slotOf(sourceId, g.font, page, m[2]!);
  return { slot, names: g.font.baseName === "" ? [] : [g.font.baseName], nonEmbeddedNames: [], identity: false, widths: [], unreadable: 0 };
}

/** 열쇠의 폰트 사전(간접). 꼴이 틀리거나 폰트 사전이 아니면 MALFORMED */
function slotDict(lines: SourceLines, tail: string): PDFDict {
  const [n, g] = tail.split(" ").map(Number) as [number, number];
  const ctx = lines.doc.context;
  const dict = ctx.lookup(PDFRef.of(n, g));
  const sub = dict instanceof PDFDict ? nameText(get(ctx, dict, "Subtype")) : undefined;
  if (!(dict instanceof PDFDict) || sub === undefined || !FONT_SUBTYPES.has(sub)) throw malformed();
  return dict;
}

export async function runLineFontSample(lines: SourceLines, sourceId: SourceId, index: number, slotKey: string, limits: SampleLimits = {}): Promise<LineFontSampleResult> {
  if (typeof slotKey !== "string" || !slotKey.startsWith(`${sourceId}:`)) throw malformed();
  const rest = slotKey.slice(sourceId.length + 1);
  if (rest.startsWith("direct:")) return directSlot(lines, sourceId, rest);
  if (!/^\d+ \d+$/.test(rest)) throw malformed();
  const dict = slotDict(lines, rest);
  const ctx = lines.doc.context;
  const slot = slotFromDict(slotKey, ctx, dict);
  const enc = nameText(get(ctx, dict, "Encoding"));
  const identity = slot.kind === "type0" && (enc === "Identity-H" || enc === "Identity-V");
  const pages = samplePages(index, lines.builder.total);
  const names = rawNames(ctx, dict);
  if (!slot.judgeable) return { slot, names, nonEmbeddedNames: [], identity, widths: [], unreadable: 0 };
  const { units, font, unreadable, nonEmbeddedNames } = await collect(lines, pages, `${rest} R`, limits.maxCodes ?? SAMPLE_MAX_CODES);
  const widths = font === null ? [] : units.map((u) => ({ code: u.code, bytes: u.bytes, width: font.tableWidth(u) }));
  return { slot, names, nonEmbeddedNames, identity, widths, unreadable };
}
