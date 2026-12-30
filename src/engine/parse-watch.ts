// pdf-lib 가 문서를 읽는 동안 「어느 번호 객체를 파일 어디에서 몇 번 읽어 들였는가」를 기록한다(과제 2 검토 C1).
//
// pdf-lib 2.11.1 의 선택 규칙(설치본 소스로 확인 — src/core/parser/PDFParser.ts, PDFObjectStreamParser.ts, PDFContext.ts):
//  - PDFParser.parseDocument 는 파일을 앞에서 뒤로 한 번 읽는다. 교차 참조 표(maybeParseCrossRefSection)·교차 참조 스트림
//    (PDFXRefStreamParser)의 항목은 읽기만 하고 쓰지 않는다(free 항목으로 지우는 줄도 주석 처리돼 있다).
//  - 객체를 읽을 때마다 context.assign(ref, object) 를 부르고, assign 은 Map.set 이라 같은 (번호, 세대)는 뒤의 것이 이긴다.
//    세대가 다르면 다른 열쇠라 둘 다 남는다.
//  - 객체 스트림(/Type /ObjStm)은 그 객체를 다 읽은 직후 안의 객체들을 머리 목록 순서대로 assign 하고(세대 0),
//    그다음에 객체 스트림 자신을 assign 한다. 그래서 객체 스트림 안 객체의 「파일에서의 자리」는 그 객체 스트림의 자리다.
//    안을 읽다 실패하면 이미 assign 한 안쪽 객체는 남고, 객체 스트림 자신은 tryToParseInvalidIndirectObject 가 다시 읽는다.
//  - 트레일러: 표의 trailer 사전과 교차 참조 스트림 사전을 만날 때마다 context.trailerInfo 를 새로 만든다. 키마다
//    「새 사전에 있으면 새 값, 없으면 앞 값」이라 파일 뒤쪽 사전이 이긴다(startxref 와 무관).
//  - 암호 문서는 PDFDocument.load 가 한 번 더(풀면서) 읽는다. 돌려주는 문서는 두 번째 읽기의 context 다.
//
// 기록 방법: PDFDocument.load 가 부르는 PDFParser.forBytesWithOptions(공개 정적 속성)를 감싸, 지켜보는 바이트로 만든 파서에만
// 갈고리를 건다 — context.assign, 객체 머리 읽기(parseIndirectObjectHeader), 깨진 객체 읽기(tryToParseInvalidIndirectObject),
// context.trailerInfo 대입, parseDocument 끝. 앞의 둘은 설치본의 private 메서드라 모양이 바뀌면 broken 으로 알리고,
// 확인하는 쪽(structure-check.ts)은 그때 막는다. 읽기가 끝나면 갈고리를 모두 걷는다(그 뒤의 register 등은 기록하지 않는다).
import { PDFParser } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject, PDFRef } from "@cantoo/pdf-lib";

/** pdf-lib 가 한 (번호, 세대)에 대해 마지막으로 읽어 들인 정의의 자리 */
export interface Pick {
  /** 파일에 그대로 놓인 객체면 그 머리("N G obj")의 첫 바이트 위치, 객체 스트림 안이면 그 객체 스트림 머리의 위치 */
  readonly at: number;
  /** 객체 스트림 안이면 그 객체 스트림의 번호. 파일에 그대로 놓였으면 -1, 자리를 알 수 없으면 -2 */
  readonly stream: number;
  /** 객체 스트림 안을 끝까지 읽었는가(파일에 그대로 놓인 객체는 늘 참) */
  readonly complete: boolean;
}

export interface ObjectLog {
  /** 이 번호로 읽어 들인 정의의 수(세대 무관) */
  count: number;
  /** 세대별 마지막 정의 */
  readonly picks: Map<number, Pick>;
}

export interface ParseLog {
  /** 이 읽기가 만든 context(PDFDocument.context 와 견주어 어느 읽기인지 고른다) */
  readonly context: PDFContext;
  readonly objects: Map<number, ObjectLog>;
  /** context.trailerInfo 를 새로 만든 횟수(표 트레일러·교차 참조 스트림 사전마다 하나) */
  readonly trailers: number;
  /** 갈고리를 걸지 못했다(설치본 모양이 다름). 기록을 믿을 수 없다 */
  readonly broken: boolean;
  /**
   * 읽기가 끝난 순간의 트레일러 /Root·/Encrypt·/ID(toString, 없으면 ""). PDFDocument 생성자가 푼 문서에서 /Encrypt 를
   * 지우므로(설치본 api/PDFDocument.ts) 문서를 만든 뒤의 context.trailerInfo 가 아니라 이 값을 견준다. 읽기가 끝나지 않았으면 null
   */
  readonly trailer: { readonly Root: string; readonly Encrypt: string; readonly ID: string } | null;
}

/** 트레일러 값을 견주는 글 꼴(없으면 "") */
export const showObject = (o: PDFObject | undefined): string => (o === undefined ? "" : o.toString());

interface ParserInternals {
  context: PDFContext;
  bytes: { offset(): number };
  skipWhitespaceAndComments(): void;
  parseIndirectObjectHeader(): PDFRef;
  tryToParseInvalidIndirectObject(): unknown;
  parseDocument(): Promise<PDFContext>;
}

class Recorder implements ParseLog {
  readonly context: PDFContext;
  readonly objects = new Map<number, ObjectLog>();
  trailers = 0;
  broken = false;
  trailer: ParseLog["trailer"] = null;
  private header: { ref: PDFRef; at: number } | null = null;
  private pending: PDFRef[] = [];
  private restore: (() => void) | null = null;

  constructor(parser: PDFParser) {
    const p = parser as unknown as ParserInternals;
    this.context = p.context;
    const ok =
      typeof p.parseIndirectObjectHeader === "function" &&
      typeof p.tryToParseInvalidIndirectObject === "function" &&
      typeof p.skipWhitespaceAndComments === "function" &&
      typeof p.bytes?.offset === "function" &&
      typeof p.context?.assign === "function";
    if (!ok) {
      this.broken = true;
      return;
    }
    this.hook(p);
  }

  private hook(p: ParserInternals): void {
    const self = this;
    const ctx = p.context;
    const { parseIndirectObjectHeader, tryToParseInvalidIndirectObject, parseDocument } = p;
    const assign = ctx.assign;
    let trailerInfo = ctx.trailerInfo;
    p.parseIndirectObjectHeader = function (this: ParserInternals) {
      self.close(false);
      this.skipWhitespaceAndComments(); // 원래 메서드도 맨 먼저 하는 일이라 동작은 같다
      const at = this.bytes.offset();
      const ref = parseIndirectObjectHeader.call(this);
      self.header = { ref, at };
      return ref;
    };
    p.tryToParseInvalidIndirectObject = function (this: ParserInternals) {
      self.close(true); // 앞 시도는 바깥 객체를 assign 하지 못했다 — 남은 것은 모두 객체 스트림 안쪽이다
      return tryToParseInvalidIndirectObject.call(this);
    };
    p.parseDocument = async function (this: ParserInternals) {
      try {
        const done = await parseDocument.call(this);
        const t = ctx.trailerInfo;
        self.trailer = { Root: showObject(t.Root), Encrypt: showObject(t.Encrypt), ID: showObject(t.ID) };
        return done;
      } finally {
        self.finish();
      }
    };
    ctx.assign = (ref: PDFRef, object: PDFObject) => {
      this.pending.push(ref);
      assign.call(ctx, ref, object);
    };
    Object.defineProperty(ctx, "trailerInfo", {
      configurable: true,
      enumerable: true,
      get: () => trailerInfo,
      set: (v: PDFContext["trailerInfo"]) => {
        trailerInfo = v;
        this.trailers++;
      },
    });
    this.restore = () => {
      delete (ctx as { assign?: unknown }).assign; // 인스턴스 속성을 지우면 원래 메서드(프로토타입)로 돌아간다
      delete (ctx as { trailerInfo?: unknown }).trailerInfo;
      ctx.trailerInfo = trailerInfo;
    };
  }

  /**
   * 머리 하나를 읽은 뒤 쌓인 assign 을 정리한다. 바깥 객체는 늘 마지막이고 머리와 같은 참조다. 그 앞은 객체 스트림 안쪽.
   * allInner: 바깥 객체를 읽다 실패한 시도(뒤에 tryToParseInvalidIndirectObject 가 이어진다).
   */
  private close(allInner: boolean): void {
    const { header, pending } = this;
    this.pending = [];
    if (pending.length === 0) return;
    if (header === null) {
      for (const ref of pending) this.record(ref, { at: -1, stream: -2, complete: false });
      return;
    }
    const last = pending[pending.length - 1];
    const outer = !allInner && last !== undefined && sameRef(last, header.ref) ? pending.length - 1 : -1;
    // 객체 스트림은 세대 0 으로만 찾는다(PDF.js fetchCompressed). 다른 세대면 자리를 모르는 것으로 둔다
    const stream = header.ref.generationNumber === 0 ? header.ref.objectNumber : -2;
    pending.forEach((ref, i) => {
      this.record(ref, i === outer ? { at: header.at, stream: -1, complete: true } : { at: header.at, stream, complete: outer >= 0 });
    });
  }

  private record(ref: PDFRef, pick: Pick): void {
    let log = this.objects.get(ref.objectNumber);
    if (log === undefined) {
      log = { count: 0, picks: new Map() };
      this.objects.set(ref.objectNumber, log);
    }
    log.count++;
    log.picks.set(ref.generationNumber, pick);
  }

  /** 읽기가 끝났다(또는 실패했다): 남은 것을 정리하고 갈고리를 걷는다. 여러 번 불러도 된다 */
  finish(): void {
    this.close(false);
    this.header = null;
    this.restore?.();
    this.restore = null;
  }
}

const sameRef = (a: PDFRef, b: PDFRef) => a.objectNumber === b.objectNumber && a.generationNumber === b.generationNumber;

const watched = new Map<Uint8Array, Recorder[]>();
let installed: boolean | null = null;

/** PDFParser.forBytesWithOptions 를 한 번만 감싼다. 감싸지 못하면 false */
function install(): boolean {
  if (installed !== null) return installed;
  const original = PDFParser.forBytesWithOptions;
  if (typeof original !== "function") return (installed = false);
  PDFParser.forBytesWithOptions = (pdfBytes, ...rest) => {
    const parser = original(pdfBytes, ...rest);
    watched.get(pdfBytes)?.push(new Recorder(parser));
    return parser;
  };
  return (installed = true);
}

export interface ParseWatch {
  /** 지켜보는 동안 이 바이트로 시작한 읽기마다 하나. 감쌀 수 없었으면 비어 있다(확인하는 쪽이 막는다) */
  readonly logs: readonly ParseLog[];
  /** 지켜보기를 끝낸다. 아직 끝나지 않은 읽기의 갈고리도 걷는다 */
  stop(): void;
}

/**
 * bytes(같은 Uint8Array 객체)로 시작하는 pdf-lib 읽기를 지켜본다. PDFDocument.load 는 받은 Uint8Array 를 복사하지 않고
 * 파서에 넘긴다(설치본 utils/arrays.ts toUint8Array). 같은 바이트를 동시에 둘이 지켜보지 않는다(엔진 워커는 요청을 하나씩 처리한다).
 */
export function watchParses(bytes: Uint8Array): ParseWatch {
  const logs: Recorder[] = [];
  const ok = install();
  if (ok) watched.set(bytes, logs);
  return {
    logs,
    stop() {
      if (watched.get(bytes) === logs) watched.delete(bytes);
      for (const r of logs) r.finish();
    },
  };
}
