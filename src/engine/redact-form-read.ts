// 폼 호출 나무 읽기(5단계 B2 과제 7 — 계획 D12·D13·D14·D16, 개정 1 I7~I10). 가리기가 적용된 쪽이 그리는 모든 /Subtype /Form 호출을 펼쳐,
// 호출마다 부른 자리의 상태로 폼 내용을 **따로** 읽는다(글자 — readGlyphsFrom, 훑기 — scanContent). 결과는 그 폼 바이트 기준이라 뒤 과제(8a~8c)가
// 폼 사본을 고칠 자리로 쓴다. 이 파일은 읽기만 한다(출력은 바뀌지 않는다).
// 짝 맞추기: 글자 읽기의 폼 들어감(FormEnter)과 훑기의 폼 Do 항목을 이름 피연산자 시작 자리(nameAt[0])로 짝짓는다(I8). /Subtype 없는 XObject 는
// 글자 읽기가 폼으로 보지 않으므로 빼고(겹친 영역만 막는 것은 판정 쪽 — D16), 풀지 못한 /Form 이 하나라도 있으면 쪽 전체 form, 그 밖에 어긋나면 content-unreadable.
// 맞춤 확인(D13·I7): 한 번에 펼친 읽기의 그 실행 글자와 따로 읽은 글자가 코드·원점·전진으로 같아야 한다 — 상태를 잘못 넘기면 위치가 틀리므로.
import { PDFName, PDFStream, type PDFContext, type PDFDict, type PDFRef } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import { REDACT_BBOX_ABOVE_EM, REDACT_FORM_CALLS_PER_PAGE, REDACT_FORM_COPY_BYTES_PER_PAGE } from "../core/redact-limits.ts";
import { EVERYWHERE } from "../core/redact-geometry.ts";
import { ownResources, subdict } from "./build-resource-graph.ts";
import { readGlyphsFrom, type FormEnter, type Glyph, type PageRead } from "./line-glyphs.ts";
import { formsAllDecodable } from "./redact-form-reach.ts";
import { FORM_DEPTH_LIMIT } from "./line-limits.ts";
import type { FormView, ResourceView } from "./line-resources.ts";
import { scanContent, type ScanItem } from "./redact-scan.ts";

export interface FormCall {
  /** 쪽 안 호출 번호(1 부터 — 0 은 쪽 자신) */
  readonly id: number;
  /** 부른 호출(쪽이면 0) */
  readonly parent: number;
  /** 부른 쪽 읽기(parent 의 read — 쪽이면 쪽 읽기)에서 이 실행의 formRun(5단계 B3 과제 4 — 뺀 글자를 쪽 읽기 글자 번호로 옮긴다) */
  readonly formRun: number;
  /** Do 명령·이름 피연산자 자리(부른 쪽 내용 기준) */
  readonly doStart: number; readonly doEnd: number; readonly nameAt: readonly [number, number];
  readonly name: string;
  /** 자원 사전 값이 간접 참조면 그것(직접 스트림이면 null) */
  readonly ref: PDFRef | null;
  readonly stream: PDFStream;
  /** 풀린 폼 내용 */
  readonly content: Uint8Array;
  /** 폼이 쓰는 자원(자기 것 또는 부른 쪽에서 물려받음) */
  readonly resources: PDFDict | undefined;
  readonly ownResources: boolean;
  readonly res: ResourceView;
  /** 이 호출 내용의 글자 읽기(부른 자리의 상태로 — 좌표는 기본 사용자 공간) */
  readonly read: PageRead;
  /** 이 호출 내용의 훑기(부른 자리의 상태로) */
  readonly items: readonly ScanItem[];
  /** 폼 상자(사용자 공간 — 모르면 모든 곳) */
  readonly box: Box;
}

/**
 * calls = 쪽의 모든 폼 호출(앞 차례 — 부모가 아이보다 앞). blocked: content-unreadable(짝·맞춤이 어긋나거나 폼 안을 읽지 못함)·form(풀지 못한 /Form — D16)은
 * 쪽 전체, form-limit(호출 수·풀린 바이트 상한 — D12·I9)은 boxes(쪽의 폼 상자들 ∪ 쪽 읽기의 폼 안 글자 대체 상자들)와 겹치는 영역만 막으라는 뜻
 */
export type FormTree =
  | { readonly calls: readonly FormCall[] }
  | { readonly blocked: "content-unreadable" | "form"; readonly box: null }
  | { readonly blocked: "form-limit"; readonly boxes: readonly Box[] };

type FormItem = Extract<ScanItem, { kind: "form" }>;

/** 펼침 상한(D12·I9) — 기본값은 redact-limits.ts 의 상수(시험이 작은 값으로 바꾼다) */
export interface FormLimits { readonly calls: number; readonly bytes: number }
const DEFAULT_LIMITS: FormLimits = { calls: REDACT_FORM_CALLS_PER_PAGE, bytes: REDACT_FORM_COPY_BYTES_PER_PAGE };

/** 원점 한 축이 허용 오차 1e-6·max(1, |값|) 안에서 같은가 */
const close = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));

/**
 * 맞춤 확인(D13·I7): 부른 쪽 읽기에서 그 호출 실행의 글자들(parent — formRun 으로 고른 것)과 따로 읽은 글자들(child — 폼 안 폼 제외)을 차례대로 짝지어
 * 수가 같고, 짝마다 코드(unit)가 같고, 원점이 허용 오차 안이고, 전진(ax·ay)이 같아야 참. 고침 1(I1): 믿을 수 없음 여부(bad 가 null 인지)와 표시 내용(marked)도
 * 같아야 한다 — 둘은 찍기를 고쳐도 되는지·대체 글을 빼야 하는지를 정하므로, 따로 읽기가 더 믿게 되면 안 된다
 */
export function checkRunMatch(parent: readonly Glyph[], child: readonly Glyph[]): boolean {
  if (parent.length !== child.length) return false;
  return parent.every((p, i) => {
    const c = child[i]!;
    return p.unit.code === c.unit.code && p.unit.bytes === c.unit.bytes && close(p.x, c.x) && close(p.y, c.y) && p.ax === c.ax && p.ay === c.ay &&
      (p.bad === null) === (c.bad === null) && p.marked === c.marked;
  });
}

/**
 * 폼 안 글자의 대체 판정 상자(D12 — 상한을 넘어 따로 읽지 못할 때): 원점·원점 + 전진을 감싼 상자를 사방으로 REDACT_BBOX_ABOVE_EM·유효 크기만큼 넓힌다
 * (글자 행렬을 모르므로 방향을 가리지 않는 넓은 쪽 — 아래 여유 REDACT_BBOX_BELOW_EM 보다 크다). 수가 아니면 모든 곳
 */
export function fallbackGlyphBox(g: Glyph): Box {
  const pad = REDACT_BBOX_ABOVE_EM * Math.abs(g.sizePt);
  const box: Box = [Math.min(g.x, g.x + g.ax) - pad, Math.min(g.y, g.y + g.ay) - pad, Math.max(g.x, g.x + g.ax) + pad, Math.max(g.y, g.y + g.ay) + pad];
  return box.some(Number.isNaN) ? EVERYWHERE : box;
}

/** 상한으로 물러설 때 막을 상자들: 쪽의 폼 상자들 ∪ 쪽 읽기의 폼 안 글자 대체 상자들 */
export function formLimitBoxes(pageRead: PageRead, pageItems: readonly ScanItem[]): Box[] {
  const boxes = pageItems.filter((i): i is FormItem => i.kind === "form").map((i) => i.box);
  for (const g of pageRead.glyphs) if (g.inForm) boxes.push(fallbackGlyphBox(g));
  return boxes;
}

/** 자원의 XObject 이름이 가리키는 스트림(훑기·글자 읽기와 같은 찾기) */
function xobjectStream(ctx: PDFContext, resources: PDFDict | undefined, name: string): PDFStream | undefined {
  const s = ctx.lookup(subdict(ctx, resources, "XObject")?.get(PDFName.of(name)));
  return s instanceof PDFStream ? s : undefined;
}

/** 펼칠 내용 하나(쪽 또는 호출) — 그 내용의 읽기·훑기와 그 읽기가 잡은 폼 들어감 */
interface Level {
  readonly id: number;
  readonly resources: PDFDict | undefined;
  readonly res: ResourceView;
  readonly read: PageRead;
  readonly items: readonly ScanItem[];
  readonly enters: readonly FormEnter[];
  /** 이 내용까지 펼친 폼 스트림들(고리 끊기 — 글자 읽기와 같은 규칙) */
  readonly ancestors: readonly PDFStream[];
}
interface Pair { readonly item: FormItem; readonly enter: FormEnter; readonly stream: PDFStream; readonly view: FormView }
type Outcome = "form" | "mismatch";

class FormWalker {
  readonly calls: FormCall[] = [];
  private readonly counted = new Set<PDFStream>();
  private bytes = 0;
  mismatch = false;
  limit = false;
  private readonly ctx: PDFContext;
  private readonly limits: FormLimits;
  constructor(ctx: PDFContext, limits: FormLimits) {
    this.ctx = ctx;
    this.limits = limits;
  }

  /** 한 내용의 폼 Do 항목과 폼 들어감을 짝짓는다. 풀지 못한 /Form 이 있으면 "form"(바로 끝), 어긋나면 "mismatch" */
  pair(level: Level): Pair[] | Outcome {
    const byAt = new Map(level.enters.map((e) => [e.nameAt[0], e]));
    const pairs: Pair[] = [];
    let bad = false;
    for (const item of level.items) {
      if (item.kind !== "form") continue;
      const stream = xobjectStream(this.ctx, level.resources, item.name);
      if (stream === undefined || stream.dict.lookup(PDFName.of("Subtype")) !== PDFName.of("Form")) continue; // /Subtype 없음 — D16 은 판정 쪽
      const view = level.res.form(item.name);
      if (view === null) return "form"; // 풀지 못한 /Form — 쪽 전체(D16)
      if (level.ancestors.includes(stream)) continue; // 고리 — 글자 읽기도 건너뛰었다
      const enter = byAt.get(item.nameAt[0]);
      if (enter === undefined || enter.view !== view) bad = true;
      else {
        byAt.delete(item.nameAt[0]);
        pairs.push({ item, enter, stream, view });
      }
    }
    return bad || byAt.size > 0 ? "mismatch" : pairs;
  }

  /** 한 내용 아래를 앞 차례로 펼친다. 풀지 못한 /Form 을 만나면 "form" — 어긋남은 기록하고 다른 갈래를 계속 본다(form 을 놓치지 않게) */
  expand(level: Level): "form" | null {
    const pairs = this.pair(level);
    if (pairs === "form") return "form";
    if (pairs === "mismatch") return (this.mismatch = true), null;
    for (const p of pairs) {
      if (this.limit) return null;
      const child = this.open(level, p);
      if (child === null) continue;
      if (this.expand(child) === "form") return "form";
    }
    return null;
  }

  /** 호출 하나를 따로 읽어 calls 에 더하고 그 내용의 Level 을 낸다. 상한·어긋남이면 null(기록만) */
  private open(level: Level, p: Pair): Level | null {
    if (level.ancestors.length >= FORM_DEPTH_LIMIT) return (this.mismatch = true), null; // 쪽 읽기가 이미 끊었을 깊이 — 방어
    if (this.calls.length + 1 > this.limits.calls || !this.countBytes(p)) return (this.limit = true), null;
    const own = ownResources(this.ctx, p.stream);
    const resources = own ?? level.resources;
    const enters: FormEnter[] = [];
    const read = readGlyphsFrom(p.view.bytes, p.view.res, p.enter.entry, (e) => enters.push(e));
    const items = scanContent(this.ctx, p.view.bytes, resources, p.item.entry);
    const runGlyphs = level.read.glyphs.filter((g) => g.formRun === p.enter.formRun);
    if (read === null || items === "unreadable" || !checkRunMatch(runGlyphs, read.glyphs.filter((g) => !g.inForm))) return (this.mismatch = true), null;
    const id = this.calls.length + 1;
    this.calls.push({
      id, parent: level.id, formRun: p.enter.formRun, doStart: p.enter.doStart, doEnd: p.enter.doEnd, nameAt: p.enter.nameAt, name: p.enter.name, ref: p.item.ref, stream: p.stream,
      content: p.view.bytes, resources, ownResources: own !== undefined, res: p.view.res, read, items, box: p.item.box,
    });
    return { id, resources, res: p.view.res, read, items, enters, ancestors: [...level.ancestors, p.stream] };
  }

  /** 풀린 폼 바이트 합(같은 스트림은 한 번만 — I9)이 상한 안인가 */
  private countBytes(p: Pair): boolean {
    if (!this.counted.has(p.stream)) {
      this.counted.add(p.stream);
      this.bytes += p.view.bytes.length;
    }
    return this.bytes <= this.limits.bytes;
  }
}

/**
 * 쪽의 폼 호출 나무를 읽는다. content·resources·res 는 쪽 글자 읽기·훑기에 쓴 것과 같아야 하고 pageItems 는 그 훑기 결과다.
 * 차례: 풀지 못한 /Form → form(쪽 전체), 어긋남 → content-unreadable(쪽 전체), 상한 → form-limit(겹친 영역만). 상한에 닿아 펼치기를 멈췄으면
 * form-limit 을 내기 전에 쪽에서 닿는 /Form 을 모두 풀리는지만 확인해, 하나라도 안 풀리면 form(D16 이 D12 보다 앞선다 — 과제 7 고침 1, M2)
 */
export function readFormCalls(
  ctx: PDFContext, content: Uint8Array, resources: PDFDict | undefined, res: ResourceView, pageItems: readonly ScanItem[], limits: FormLimits = DEFAULT_LIMITS,
): FormTree {
  const enters: FormEnter[] = [];
  const read = readGlyphsFrom(content, res, null, (e) => enters.push(e));
  if (read === null) return { blocked: "content-unreadable", box: null };
  const w = new FormWalker(ctx, limits);
  if (w.expand({ id: 0, resources, res, read, items: pageItems, enters, ancestors: [] }) === "form") return { blocked: "form", box: null };
  if (w.mismatch) return { blocked: "content-unreadable", box: null };
  if (w.limit) return formsAllDecodable(ctx, resources, res) ? { blocked: "form-limit", boxes: formLimitBoxes(read, pageItems) } : { blocked: "form", box: null };
  return { calls: w.calls };
}
