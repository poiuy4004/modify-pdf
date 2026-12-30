// 쪽 내용을 해석해 글자 목록을 낸다(4단계 A 부품 2, 과제 4): 글자마다 원점·전진(기본 사용자 공간)·글자 상태·원문 바이트 자리와
// 믿을 수 없음 표시, 그리고 찍기 명령·자리 명령 목록. 뒤 과제(줄 묶기·찍힌 글자 집합·편집 계획)가 모두 이 목록 위에 선다.
// 원칙: 틀리게 읽느니 믿을 수 없다고 한다. 연산자별 전이는 line-glyph-ops.ts, 행렬·전진 식은 line-glyph-state.ts.
// 붙어 적힌 연산자(`(A)TjET`)는 PDF.js 렉서처럼 가른다(pdfjs-command-split.ts — content-balance.ts 와 같은 쓰임).
// 처리량 상한(line-limits.ts)을 넘으면 그 쪽은 읽지 못함(null).
// 실험 spike/lib/text-run.mjs 의 해석을 참고해 다시 짰다(import 하지 않는다).
import type { Matrix } from "../core/coords.ts";
import { ContentSyntaxError, iterateContentOps, type ContentOp } from "./content-tokens.ts";
import { splitLikePdfjs } from "./pdfjs-command-split.ts";
import type { CodeUnit } from "./line-cmap.ts";
import type { LineFont } from "./line-font.ts";
import { formSource, type FormView, type ResourceView } from "./line-resources.ts";
import type { ShowGuard, ShowPiece } from "./text-show.ts";
import { IDENTITY, mul, TEXT_START, type TextState } from "./line-glyph-state.ts";
import { initialGfx, STATE_OPS, type Cmd, type Gfx, type OpHost } from "./line-glyph-ops.ts";
import type { Paint } from "./line-paint.ts";
import { COMMAND_LIMIT, CONTENT_WORK_LIMIT, FORM_CALL_WORK, MAX_CODE_BYTES, PIECE_LIMIT, FORM_DEPTH_LIMIT, GLYPH_LIMIT, MARKED_DEPTH_LIMIT, Q_DEPTH_LIMIT } from "./line-limits.ts";
import { runShow, showKind, type ShowKind } from "./line-glyph-show.ts";
import type { ShowRecord } from "./line-show-record.ts";

/**
 * 글자에 붙는 믿을 수 없음(수정 1, 조정자 판정): 목록에 든 글자는 모두 폰트와 코드가 확실하다 — 폰트를 모르거나(Tf 없음·gs 폰트) 코드를 나누지
 * 못하면(codespace·깨진 폰트) 그 명령의 글자는 내지 않고 PageRead.skipped 에 센다. 그래서 요약의 "font-missing"·"gs-font"·"font-broken"·
 * "codespace" 는 글자에 붙을 일이 없어 뺐다. type3-matrix 는 코드·폰트는 확실하고 폭만 모른다.
 */
export type GlyphTrouble = "width-unknown" | "after-unknown" | "type3-matrix";
export interface GlyphState {
  /** 채움색의 지문: 마지막 채움색 명령과 피연산자(색 공간 포함)를 한 줄로 */
  readonly fill: string;
  /** Tf 의 크기 */
  readonly size: number;
  readonly hScale: number;     // Tz / 100
  readonly rise: number;       // Ts
  readonly tc: number; readonly tw: number;
  readonly mode: number;       // Tr
  /** 잘라내기 세대(W·W* 또는 Tr 4~7 로 바뀌면 달라진다) */
  readonly clip: number;
  /** 폰트 사전의 신원(LineFont.id) */
  readonly font: string;
}
export interface Glyph {
  readonly k: number;                       // 쪽에서 찍힌 차례
  readonly unit: CodeUnit;
  readonly text: string | null;             // 대응표가 없으면 null
  readonly font: LineFont;
  /** 쪽 자원의 폰트 이름(Tf 의 이름). gs 로 고른 폰트·폼 안이면 null */
  readonly fontName: string | null;
  /** 원점(기본 사용자 공간 — CTM·글자 올림 포함) */
  readonly x: number; readonly y: number;
  /** 전진 벡터(기본 사용자 공간 — 폭·Tc·Tw·Tz 포함. 뒤의 TJ 조정값은 들지 않는다) */
  readonly ax: number; readonly ay: number;
  /** 1/1000 글자 공간 1 단위의 길이(pt, 진행 방향) = |size × hScale × 행렬 배율| / 1000 */
  readonly unitPt: number;
  /** 유효 글자 크기(pt) = size × 세로 배율 */
  readonly sizePt: number;
  readonly state: GlyphState;
  /**
   * 글자가 찍힐 때의 획 상태(4단계 B 과제 2 — Gfx.paint 객체 그대로). GlyphState 와 따로 둔다: 획 명령은 글자 상태 캐시를 버리지 않으므로
   * A 의 상태 비교(mixedState·sameState)는 획 상태를 보지 않는다
   */
  readonly paint: Paint;
  /** 찍은 명령(PageRead.shows 의 색인). 폼 안이면 -1 */
  readonly show: number;
  /** 그 명령의 조각 색인과 조각 data 안의 바이트 자리 */
  readonly piece: number; readonly offset: number;
  readonly bad: GlyphTrouble | null;
  readonly inForm: boolean;
  /** 폼 실행 번호: 쪽 수준이면 0, 폼을 펼칠 때마다(같은 폼을 다시 불러도) 새 번호 — 중첩이면 가장 안쪽 실행의 번호(과제 5 — 줄 끊기) */
  readonly formRun: number;
  /** /ActualText·/Alt·/E 가 걸린 표시 내용 안 */
  readonly marked: boolean;
}
export interface ShowOp {
  readonly op: "Tj" | "TJ" | "'" | "\"";
  /** 명령 전체(첫 피연산자~연산자 낱말 끝)와 문자열·배열 피연산자의 자리 */
  readonly start: number; readonly end: number;
  readonly operand: readonly [number, number];
  readonly pieces: readonly ShowPiece[];
  /** 이 명령이 찍은 글자 범위 [first, first + count) */
  readonly first: number; readonly count: number;
  /** 글자 묶음(BT…ET) 번호 */
  readonly block: number;
  /** 이 명령을 실행하기 직전의 글자 행렬(Tm)과 줄 행렬(Tlm), CTM */
  readonly tm: Matrix; readonly tlm: Matrix; readonly ctm: Matrix;
}
/**
 * 자리를 정하는 명령(쪽 수준만, BT 안 — BT 자체 포함): 다시 놓기가 고치거나 그 앞에 끼워 넣는다.
 * `'`·`"` 는 줄을 옮기므로 여기에도 있고 shows 에도 있다(같은 start·end). 피연산자가 모자란 `'`·`"` 는 여기에만 있다(글자를 내지 않으므로 shows 에 없다).
 */
export interface MoveOp {
  readonly op: "Td" | "TD" | "Tm" | "T*" | "'" | "\"" | "BT" | "ET";
  readonly start: number; readonly end: number;
  readonly at: readonly (readonly [number, number])[];
  /** 이 명령 뒤에 처음 찍히는 글자의 k(없으면 glyphs.length) */
  readonly next: number;
}
export interface PageRead {
  readonly glyphs: readonly Glyph[];
  readonly shows: readonly ShowOp[];
  readonly moves: readonly MoveOp[];
  /** 글자를 내지 못한 찍기 명령 수(폰트 없음·gs 폰트·코드를 나누지 못함·피연산자를 읽지 못함, 피연산자가 틀린 Do — 폼 안 포함). 0 이 아니면 그 쪽은 글자가 빠졌다 */
  readonly skipped: number;
}

/**
 * 폼을 따로 읽을 때의 시작 상태(5단계 B2 과제 7 — 계획 D13): 부른 자리에서 폼 /Matrix 를 곱한 그래픽 상태(글자 상태 Tf·Tc 등 포함 — 폼은 부른 자리의
 * 상태를 물려받는다, ISO 32000-1 8.4·8.10)와 글자 행렬. 나머지는 따로 읽어도 한 번에 펼친 읽기와 같게 하는 몫이다(없으면 빈 것·거짓)
 */
export interface GlyphEntry {
  readonly gfx: Gfx;
  readonly text: TextState;
  /** 부른 자리에서 이미 펼치고 있던 폼들과 이 폼(고리 끊기·깊이 상한 — formSource 값) */
  readonly forms?: readonly object[];
  /** 부른 자리가 /ActualText·/Alt·/E 가 걸린 표시 내용 안이었다 */
  readonly marked?: boolean;
  /** 부른 자리 앞에서 폼 안의 짝 없는 Q 를 만났다(그 뒤 글자를 믿지 않는다) */
  readonly lost?: boolean;
}
/** 뿌리 내용이 폼을 직접 부르는 순간(5단계 B2 과제 7 — 계획 D13). 바이트 자리는 뿌리 내용 기준, formRun 은 이 읽기에서 그 실행의 번호 */
export interface FormEnter {
  readonly name: string;
  readonly doStart: number; readonly doEnd: number;
  readonly nameAt: readonly [number, number];
  readonly view: FormView;
  readonly entry: GlyphEntry;
  readonly formRun: number;
}

/** 처리량 상한을 넘음 — 그 쪽은 읽지 못함 */
export class GlyphLimitError extends Error {}

/** q 가 저장하는 것: 그래픽 상태와, 규격·PDF.js 의 갈림을 알아보기 위한 글자 위치 기록 */
interface Saved {
  readonly gfx: Gfx;
  readonly inText: boolean;
  /** q 때의 글자 위치 바뀜 차례(textSerial) */
  readonly serial: number;
  readonly pen: boolean;
  readonly line: boolean;
}

/** 펼치고 있는 폼 하나(쪽이면 form = null) */
interface Frame {
  readonly bytes: Uint8Array;
  readonly res: ResourceView;
  readonly form: object | null;
  readonly qs: Saved[];
  readonly markBase: number;
  /** 폼 실행 번호(Glyph.formRun) */
  readonly run: number;
  /** 짝 없는 Q 를 만났다(폼 안이면 PDF.js 는 바깥 상태를 꺼낸다) */
  excessQ: boolean;
}

/** 해석기: 쪽 하나를 읽는 동안의 모든 상태 */
export class GlyphReader implements OpHost {
  readonly glyphs: Glyph[] = [];
  readonly shows: ShowRecord[] = [];
  readonly moves: (MoveOp & { next: number })[] = [];
  private movesWaiting = 0;
  gfx: Gfx = initialGfx(IDENTITY);
  private textValue: TextState = TEXT_START;
  /** 글자 위치(Tm·Tlm)를 바꾼 횟수 — 찍기·Td·TD·T*·Tm·'·"·BT 가 모두 센다(같은 값으로 바꿔도) */
  private textSerial = 0;
  get text(): TextState { return this.textValue; }
  set text(t: TextState) {
    this.textValue = t;
    this.textSerial++;
  }
  inText = false;
  penUnknown = false;
  lineUnknown = false;
  /** 폼 안의 짝 없는 Q 뒤: 그 쪽의 남은 글자는 모두 믿지 않는다 */
  lost = false;
  block = 0;
  private clips = 0;
  private work = 0;
  /** 지금까지 해석하며 훑은 양(CONTENT_WORK_LIMIT 이 재는 것 — 쪽 내용 + 폼을 부를 때마다 그 내용과 FORM_CALL_WORK) */
  get scanned(): number { return this.work; }
  /** 지금까지 펼친 폼 실행 수 */
  private formRuns = 0;
  /** 찍기·자리 명령 수와 푼 조각 수 — 쪽과 폼 안의 누계(메모리 상한 — 시험이 일한 양으로 읽는다) */
  commandCount = 0;
  pieceCount = 0;
  /** 찍기 피연산자에서 풀어 담은 데이터 바이트의 합(시험이 일한 양으로 읽는다) */
  decodedBytes = 0;
  /** 글자를 내지 못한 찍기 명령 수 */
  skipped = 0;
  private stateCache: GlyphState | null = null;
  private readonly marks: boolean[] = [];
  private markedCount = 0;
  private readonly frames: Frame[] = [];
  /** 따로 읽는 폼의 조상 폼들(시작 상태가 준 것 — 쪽 읽기면 빈 것) */
  private ancestors: readonly object[] = [];
  /** 뿌리 내용이 폼을 직접 부를 때 부르는 고리(5단계 B2 과제 7). 읽기 결과에는 닿지 않는다 */
  onFormEnter: ((e: FormEnter) => void) | null = null;

  /**
   * 시작 상태를 심는다(run 전에). gfx 는 해석 중 그 자리에서 바뀌므로 사본을 쓴다. 물려받은 글꼴의 자원 이름(fontName)은 부른 쪽 자원의 이름이라
   * 이 내용의 자원에서는 다른 것을 가리킬 수 있어 비운다(과제 7 고침 1 — 이 내용 안의 Tf 가 다시 정한다)
   */
  seed(entry: GlyphEntry): void {
    this.gfx = { ...entry.gfx, fontName: null };
    this.textValue = entry.text;
    this.clips = entry.gfx.clip; // 새 잘라내기 세대가 물려받은 세대와 겹치지 않게
    this.ancestors = entry.forms ?? [];
    this.lost = entry.lost ?? false;
    if (entry.marked === true) this.pushMarked(true); // 뿌리 frame 의 markBase 아래라 폼 안 EMC 가 꺼내지 못한다
  }

  get frame(): Frame { return this.frames[this.frames.length - 1]!; }
  get bytes(): Uint8Array { return this.frame.bytes; }
  get res(): ResourceView { return this.frame.res; }
  get inForm(): boolean { return this.frames.length > 1; }
  get marked(): boolean { return this.markedCount > 0; }

  touched(): void { this.stateCache = null; }
  nextClip(): number { return ++this.clips; }

  pushQ(): void {
    const f = this.frame;
    if (f.qs.length >= Q_DEPTH_LIMIT) throw new GlyphLimitError("q 중첩이 너무 깊음");
    f.qs.push({ gfx: { ...this.gfx }, inText: this.inText, serial: this.textSerial, pen: this.penUnknown, line: this.lineUnknown });
  }
  popQ(): void {
    const saved = this.frame.qs.pop();
    if (saved === undefined) {
      this.frame.excessQ = true; // 쪽 수준이면 PDF.js 도 무시한다
      return;
    }
    this.gfx = saved.gfx;
    this.touched();
    // 규격은 글자 행렬을 q 에 저장하지 않지만 PDF.js 는 되돌린다(textMatrix·x·lineX 까지). 글자 위치가 걸린 자리(BT 안)에서
    // q 와 Q 사이에 글자 위치를 바꾼 명령이 하나라도 있었으면 두 해석이 갈리므로 다음 Tm·BT 까지 모른다. 값이 우연히 같아도 그렇다 —
    // q 때 이미 "모름"이었으면 계산값은 PDF.js 가 되돌릴 실제 값이 아니다. 그래서 q 때의 모름도 되살린다(검토 I1).
    if (saved.inText || this.inText) {
      if (saved.serial !== this.textSerial) {
        this.penUnknown = true;
        this.lineUnknown = true;
      }
      this.penUnknown ||= saved.pen;
      this.lineUnknown ||= saved.line;
    }
  }
  pushMarked(m: boolean): void {
    if (this.marks.length >= MARKED_DEPTH_LIMIT) throw new GlyphLimitError("표시 내용 중첩이 너무 깊음");
    this.marks.push(m);
    if (m) this.markedCount++;
  }
  popMarked(): void {
    if (this.marks.length <= this.frame.markBase) return;
    if (this.marks.pop()) this.markedCount--;
  }
  beginText(): void {
    this.inText = true;
    if (!this.inForm) this.block++;
  }
  move(c: Cmd): void {
    if (this.inForm) return;
    this.moves.push({ op: c.op as MoveOp["op"], start: c.start, end: c.end, at: c.at, next: -1 });
  }

  /** 찍기·자리 명령 하나를 센다 — 쪽과 폼 안이 한 누계, 싣지 않는 명령도 센다(해석에 드는 일) */
  private countCommand(): void {
    if (++this.commandCount > COMMAND_LIMIT) throw new GlyphLimitError("찍기·자리 명령이 너무 많음");
  }
  /** 앞으로 더 낼 수 있는 글자 수(쪽과 폼 안의 누계) */
  glyphRoom(): number {
    return GLYPH_LIMIT - this.glyphs.length;
  }
  /**
   * 찍기 피연산자 하나를 푸는 동안의 감시(parseShow 의 ShowGuard): 조각 수를 쪽·폼 누계로 세고, 그 피연산자에서 풀린 데이터 바이트의 합이
   * MAX_CODE_BYTES × 남은 글자 몫을 넘으면 — 어느 폰트로 나눠도 글자 수가 상한을 넘으므로 — 그 바이트를 담기 전에 끊는다(재검토 2 R3).
   * 원문(풀기 전) 길이로 미리 끊지 않는 까닭: 풀린 바이트 하나는 원문 1바이트 이상을 쓰므로 원문 길이는 풀린 길이의 **위** 한계일 뿐이다.
   * 미리 끊으려면 아래 한계가 있어야 하는데, 줄 이음·8진 이스케이프·16진 공백 때문에 원문이 길어도 풀린 것은 짧을 수 있다(재검토 3 m1 —
   * 과제 16 에서 까닭 문구를 바로잡음)
   */
  showGuard(): ShowGuard {
    let used = 0;
    return {
      piece: () => {
        if (++this.pieceCount > PIECE_LIMIT) throw new GlyphLimitError("찍기 조각이 너무 많음");
        return MAX_CODE_BYTES * this.glyphRoom() - used;
      },
      decoded: (bytes) => {
        used += bytes;
        this.decodedBytes += bytes;
      },
      overflow: () => {
        throw new GlyphLimitError("찍기 문자열이 남은 글자 몫보다 김");
      },
    };
  }

  /** 지금 상태의 글자 상태(바뀌지 않는 동안 같은 객체를 나눠 쓴다) */
  glyphState(font: LineFont): GlyphState {
    const g = this.gfx;
    if (this.stateCache === null || this.stateCache.font !== font.id) {
      this.stateCache = { fill: g.fill, size: g.size, hScale: g.hScale, rise: g.rise, tc: g.tc, tw: g.tw, mode: g.mode, clip: g.clip, font: font.id };
    }
    return this.stateCache;
  }

  /** 글자 하나를 목록에 더한다(상한 확인, 기다리는 자리 명령의 next 를 채운다) */
  addGlyph(g: Omit<Glyph, "k" | "inForm" | "marked" | "formRun" | "paint">): void {
    const k = this.glyphs.length;
    if (k >= GLYPH_LIMIT) throw new GlyphLimitError("글자가 너무 많음");
    this.glyphs.push({ ...g, k, inForm: this.inForm, marked: this.marked, formRun: this.frame.run, paint: this.gfx.paint });
    for (; this.movesWaiting < this.moves.length; this.movesWaiting++) this.moves[this.movesWaiting]!.next = k;
  }

  /** 쪽(또는 폼)의 내용을 해석한다 */
  run(bytes: Uint8Array, res: ResourceView, form: object | null): void {
    this.work += bytes.length + (form === null ? 0 : FORM_CALL_WORK);
    if (this.work > CONTENT_WORK_LIMIT) throw new GlyphLimitError("펼친 내용이 너무 큼");
    this.frames.push({ bytes, res, form, qs: [], markBase: this.marks.length, run: form === null ? 0 : ++this.formRuns, excessQ: false });
    try {
      for (const op of iterateContentOps(bytes, { spans: true })) for (const c of commands(op)) this.dispatch(c);
    } finally {
      const f = this.frames.pop()!;
      // 폼 안에서 열고 닫지 않은 표시 내용은 폼 밖으로 새지 않는다
      while (this.marks.length > f.markBase) if (this.marks.pop()) this.markedCount--;
      if (f.excessQ && f.form !== null) this.lost = true;
    }
  }

  private dispatch(c: Cmd): void {
    const kind = showKind(c.op);
    if (kind !== null || MOVE_OPS.has(c.op)) this.countCommand();
    if (kind !== null) return runShow(this, c, kind as ShowKind);
    if (c.op === "Do") return this.paintForm(c);
    STATE_OPS.get(c.op)?.(this, c);
  }

  /** Do: 폼이면 [Matrix] · CTM 과 폼 자원으로 안을 해석한다(q…Q 처럼 상태를 되돌린다). 고리는 건너뛴다 */
  private paintForm(c: Cmd): void {
    const name = c.operands.length === 1 && c.operands[0]!.kind === "name" ? c.operands[0]!.value : null;
    if (name === null) {
      this.skipped++; // PDF.js 는 남는 피연산자를 넘기거나 빌려 그린다 — 무엇을 그렸는지 모른다(검토 m1)
      return;
    }
    const view = this.res.form(name);
    if (view === null) return;
    const src = formSource(view) ?? view;
    if (this.ancestors.includes(src) || this.frames.some((f) => f.form !== null && f.form === src)) return;
    if (this.frames.length + this.ancestors.length > FORM_DEPTH_LIMIT) throw new GlyphLimitError("폼이 너무 깊음");
    const saved = { gfx: this.gfx, text: this.text, serial: this.textSerial, inText: this.inText, pen: this.penUnknown, line: this.lineUnknown };
    this.gfx = { ...this.gfx, ctm: mul(view.matrix, this.gfx.ctm) };
    this.touched();
    this.inText = false;
    if (this.onFormEnter !== null && this.frames.length === 1) this.enterHook(c, name, view, src);
    this.run(view.bytes, view.res, src);
    this.gfx = saved.gfx;
    this.text = saved.text;
    this.textSerial = saved.serial;
    this.inText = saved.inText;
    this.penUnknown = saved.pen;
    this.lineUnknown = saved.line;
    this.touched();
  }

  /** 고리에 시작 상태를 넘긴다 — gfx 는 사본(뒤 연산이 그 자리에서 바꾼다), TextState·Paint·행렬은 바뀌지 않는 값이라 그대로 */
  private enterHook(c: Cmd, name: string, view: FormView, src: object): void {
    const entry: GlyphEntry = { gfx: { ...this.gfx }, text: this.text, forms: [...this.ancestors, src], marked: this.marked, lost: this.lost };
    this.onFormEnter!({ name, doStart: c.start, doEnd: c.end, nameAt: c.at[0]!, view, entry, formRun: this.formRuns + 1 });
  }

  result(): PageRead {
    for (const m of this.moves) if (m.next < 0) m.next = this.glyphs.length;
    return { glyphs: this.glyphs, shows: this.shows, moves: this.moves, skipped: this.skipped };
  }
}

/** 자리 명령(MoveOp.op 가운데 '·" 를 뺀 것 — 그 둘은 찍기로 센다) */
const MOVE_OPS: ReadonlySet<string> = new Set(["Td", "TD", "Tm", "T*", "BT", "ET"]);

/**
 * 토크나이저의 연산자 낱말을 PDF.js 처럼 가른 명령들(피연산자는 첫 조각만). 그렇게 가를 수 없으면 문법 오류로 본다.
 * op 는 spans 를 켜고 읽은 것이어야 한다. 서식 단계의 줄 안 명령 훑기(line-format-span.ts)도 같은 가르기를 쓴다(4단계 B 과제 3)
 */
export function commands(op: ContentOp): Cmd[] {
  if (op.op === "BI") return [];
  const pieces = splitLikePdfjs(op.op);
  if (pieces === null) throw new ContentSyntaxError(`PDF.js 와 같게 나눌 수 없는 붙은 연산자: ${op.op}`);
  const wordStart = op.end! - op.op.length;
  return pieces.map((p, i) => ({
    op: p.op,
    operands: i === 0 ? op.operands : [],
    at: i === 0 ? op.at! : [],
    start: i === 0 ? op.start! : wordStart + p.at,
    end: wordStart + p.at + p.op.length,
  }));
}

/** 쪽 내용을 해석한다. 문법이 깨졌거나 처리량 상한을 넘으면 null(그 쪽은 "unreadable") */
export function readGlyphs(content: Uint8Array, res: ResourceView): PageRead | null {
  return readGlyphsFrom(content, res, null);
}

/**
 * readGlyphs 와 같되 시작 상태(entry — 폼을 따로 읽을 때 부른 자리의 상태, null 이면 쪽 처음 상태)와 폼 들어감 고리를 받는다(5단계 B2 과제 7 — 계획 D13).
 * 고리는 이 읽기의 뿌리 내용이 직접 부른 폼에만 불린다(폼 안의 폼은 그 폼을 따로 읽을 때 잡힌다). 고리를 주든 말든 결과는 같다
 */
export function readGlyphsFrom(content: Uint8Array, res: ResourceView, entry: GlyphEntry | null, onFormEnter?: (e: FormEnter) => void): PageRead | null {
  const r = new GlyphReader();
  if (entry !== null) r.seed(entry);
  if (onFormEnter !== undefined) r.onFormEnter = onFormEnter;
  return runReader(r, content, res).read;
}

/**
 * readGlyphs 와 같고, 해석하며 훑은 양(GlyphReader.scanned — 끊겼으면 끊길 때까지)을 함께 준다. 문서 전체를 훑는 찍힌 글자 집합(과제 6)이
 * 쪽 상한과 따로 문서 단위의 일을 묶는 데 쓴다
 */
export function readGlyphsCounted(content: Uint8Array, res: ResourceView): { readonly read: PageRead | null; readonly work: number } {
  return runReader(new GlyphReader(), content, res);
}

function runReader(r: GlyphReader, content: Uint8Array, res: ResourceView): { readonly read: PageRead | null; readonly work: number } {
  try {
    r.run(content, res, null);
  } catch (e) {
    if (e instanceof ContentSyntaxError || e instanceof GlyphLimitError) return { read: null, work: r.scanned };
    throw e;
  }
  return { read: r.result(), work: r.scanned };
}
