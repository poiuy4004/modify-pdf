// 여러 원본·취소를 섞은 무작위 시험(고정 시드, 결정적. 시간은 틱 수로만 센다). client-fuzz.test.ts 의 확장.
// 순서를 섞는 것: open/close/addSource/dropSource/build/워커 죽음/cancelBuild/reload 지연, 그리고 읽기 실패(reload 거절) 판.
// 불변식: ① 끝나지 않는 요청 0 ② 성공한 build 의 바이트는 그 build 가 노린 문서의 것 ③ 취소로 끝난 것은 build 뿐
//   ④ 정지 상태에서 마지막 build 를 보낸 워커가 쥔 원본(바탕 + 끼워 넣은 것) = 화면이 믿는 원본
//   (죽음이 거듭돼 포기한 요청이 끼지 않은 판만 ④를 본다 — 포기한 열기·끼워 넣기는 믿음에서 빠지기 때문이다)
//   ⑤ 읽기 실패로 원본이 조용히 빠지지 않는다: 부른 뒤 믿음이 그대로인 원본을 가리킨 build 가 source-missing(세션에 없는 원본)으로 끝나지 않는다
//   ⑥ (3단계 지적 1) 부른 뒤 워커가 한 번도 죽지 않고(cancelBuild 가 끝낸 것도 죽음으로 센다) 열기·닫기도 부르지 않은 build 는, 그 뒤에 부른 dropSource 가 있어도
//      source-missing 으로 끝나지 않는다(뒤의 놓기는 줄에서 build 뒤에 간다). 죽어서 다시 보내는 build 는 줄 밖에서 재열기를 기다리므로
//      (engine-connection.ts 머리 주석의 한계), 뒤의 close 는 부르는 즉시 기억을 지우므로(암호를 바로 지우는 설계) 보지 않는다.
// 미리보기 판(3단계 과제 6): build 자리의 일부를 preview 로 바꾸고 그 일부는 제 신호로 끊는다(따로 둔 난수열로 고르므로 미리보기 없는 판의
//   시드와 일정은 그대로다). 더 보는 것: ③' preview 는 제 신호를 끊었을 때만 cancelled(cancelBuild 로 끝나지 않는다), ②·⑤·⑥ 은 build 와 같이,
//   ④ 정지 상태에서 preview 도 믿는 문서의 것이다.
// 미리보기 + 배치 판(과제 6 검토 I1): 위에 더해 단계마다 layoutText 를 섞는다(원본이 필요 없어 재열기를 기다리지 않고, 보낼 때 줄을 넘긴다).
//   layoutText 는 cancelled 로 끝나지 않는다.
// 판 수는 환경 변수 CLIENT_FUZZ_SCALE(기본 1)배로 늘릴 수 있다. 시드 범위는 시작점과 판 수를 함께 같은 배수로 넓혀(seedStart)
// 배수가 커도 시험끼리 겹치지 않는다(기본 배수에서는 예전 시드 그대로 — 과제 0 검토 M5).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState } from "../core/doc-state.ts";
import { createEngineClient } from "./client.ts";
import type { EngineTransport } from "./client.ts";
import { isEngineError } from "./errors.ts";
import { EMPTY_ASSETS } from "./protocol.ts";
import type { EngineRequest, EngineResponse, WorkerMessage } from "./protocol.ts";
import { OPEN_RESULT } from "./test-support/fake-transport.ts";
import type { DocState } from "../core/doc-state.ts";
import { EMPTY_DETAIL } from "./build-notices.ts";

const STATE = createDocState({ id: "s", name: "a.pdf", byteLength: 10, pageCount: 2 });
/** 세션에 없는 원본을 가리킨 요청의 거절 — 진짜 워커(session.ts·build.ts)와 같은 코드(과제 6 수정 3회차) */
const missing = (e: unknown): boolean => isEngineError(e) && e.code === "source-missing";

/** 바탕 base 와 끼워 넣은 원본 refs 를 가리키는 상태 */
function stateFor(base: string, refs: readonly string[]): DocState {
  const sources: Record<string, DocState["sources"][string]> = {};
  for (const id of [base, ...refs]) sources[id] = { id, name: `${id}.pdf`, byteLength: 10, pageCount: 1 };
  return { ...STATE, base, sources };
}
const size = (sid: string) => (sid === "A" ? 1 : 2);
async function ticks(n: number): Promise<void> {
  for (let i = 0; i < n; i++) await new Promise<void>((r) => setImmediate(r));
}

function makeRandom(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return Math.floor((s / 2 ** 32) * n);
  };
}

/** 세션처럼 바탕 하나와 끼워 넣은 원본들을 쥐는 가짜 워커 */
class ScriptedWorker implements EngineTransport {
  base: string | null = null;
  readonly sources = new Set<string>();
  dead = false;
  private queue: Promise<void> = Promise.resolve();
  private messageCb: (res: EngineResponse) => void = () => undefined;
  private crashCb: (reason: string) => void = () => undefined;
  private readonly rnd: (n: number) => number;
  private readonly poison: () => boolean;
  private readonly onDeath: () => void;
  constructor(rnd: (n: number) => number, poison: () => boolean, onDeath: () => void) {
    this.rnd = rnd;
    this.poison = poison;
    this.onDeath = onDeath;
  }
  private handle(req: EngineRequest): EngineResponse {
    const err = (message: string, code: "internal" | "source-missing" = "internal"): EngineResponse => ({ id: req.id, ok: false, error: { code, message } });
    switch (req.type) {
      case "open":
        this.base = req.sourceId;
        this.sources.clear();
        return { id: req.id, ok: true, type: "open", result: { ...OPEN_RESULT, sourceId: req.sourceId } };
      case "add-source":
        if (this.base === null || req.sourceId === this.base || this.sources.has(req.sourceId)) return err("add");
        this.sources.add(req.sourceId);
        return { id: req.id, ok: true, type: "add-source", result: { ...OPEN_RESULT, sourceId: req.sourceId } };
      case "drop-source":
        if (req.sourceId === this.base) return err("drop base");
        this.sources.delete(req.sourceId);
        return { id: req.id, ok: true, type: "drop-source" };
      case "close":
        this.base = null;
        this.sources.clear();
        return { id: req.id, ok: true, type: "close" };
      case "build":
      case "preview": {
        if (this.base === null || this.base !== req.sourceId) return err("다른 문서");
        for (const id of Object.keys(req.state.sources)) if (id !== this.base && !this.sources.has(id)) return err("세션에 없는 원본을 가리킵니다", "source-missing");
        const bytes = new ArrayBuffer(size(this.base));
        if (req.type === "preview") return { id: req.id, ok: true, type: "preview", result: { bytes, fallbackChars: 0, missingChars: 0 } };
        return { id: req.id, ok: true, type: "build", result: { bytes, identity: true, notices: [], detail: { ...EMPTY_DETAIL, unprotectedSources: [] } } };
      }
      case "normalize": // 이 퍼즈는 정규화를 보내지 않는다(client-normalize.test.ts 가 따로 본다)
        return err("normalize");
      case "layout-text": // 배치 판에서만 보낸다. 원본과 무관하게 답한다
        return { id: req.id, ok: true, type: "layout-text", result: { height: 1, width: 1, lineCount: 1, fallbackChars: 0, missingChars: 0 } };
      case "line-info": // 이 퍼즈는 줄 요청을 보내지 않는다(client.test.ts 가 따로 본다)
      case "line-glyphs":
      case "line-judge":
      case "line-replace":
      case "line-font-sample":
      case "image-draws": // 그림 목록·판정(5단계 A)도 줄 요청과 같은 길이라 보내지 않는다
      case "image-judge":
      case "paragraph-candidate": // 문단 후보·판정(5단계 D 과제 10)도 줄 요청과 같은 길이라 보내지 않는다
      case "paragraph-judge":
      case "redact-plan": // 가리기 계획(5단계 B1 과제 7)·그 진행 묻기도 보내지 않는다(client.test.ts 가 따로 본다)
      case "redact-plan-progress":
      case "redact-find": // 찾기 창 요청(5단계 B3 과제 14)·그 진행 묻기도 보내지 않는다(client-redact-find.test.ts 가 따로 본다)
      case "redact-find-progress":
      case "font-register": // 이 퍼즈는 글꼴 등록소 요청을 보내지 않는다(app/glyph-font-registry-client.test.ts 가 따로 본다)
      case "font-forget":
        return err("line");
    }
  }
  post(req: WorkerMessage): void {
    if (req.type === "cancel") return; // 그만두기 알림(최종 검토 I1)은 답이 없다 — 이 퍼즈는 줄 요청을 보내지 않는다
    const delay = this.rnd(4);
    this.queue = this.queue.then(async () => {
      await ticks(delay);
      if (this.dead) return;
      if (this.poison()) return this.crash();
      this.messageCb(this.handle(req));
    });
  }
  onMessage(cb: (res: EngineResponse) => void): void {
    this.messageCb = cb;
  }
  onCrash(cb: (reason: string) => void): void {
    this.crashCb = cb;
  }
  /** 클라이언트가 끝냄(cancelBuild 등). 죽음과 같이 센다 — 끝낸 워커에 보냈던 요청도 새 워커로 다시 가고, 줄 밖에서 재열기를 기다린다(재검토 M-D) */
  terminate(): void {
    if (this.dead) return;
    this.dead = true;
    this.onDeath();
  }
  crash(): void {
    if (this.dead) return;
    this.dead = true;
    this.onDeath();
    this.crashCb("fuzz");
  }
}

const EXTRA = ["C", "D", "E"];

/** 한 판: 화면이 믿는 것(모형)을 들고 무작위 작업을 클라이언트에 건다. 기억을 바꾸는 호출마다 세대를 올려 늦은 끼워 넣기를 가린다 */
class Run {
  readonly rnd: (n: number) => number;
  /** 미리보기 판의 고르기(build 자리를 preview 로 바꿀지·신호를 끊을지) — 주 난수열을 건드리지 않게 따로 */
  readonly rnd2: ((n: number) => number) | null;
  readonly seed: number;
  quiet = false;
  readonly workers: ScriptedWorker[] = [];
  readonly client: ReturnType<typeof createEngineClient>;
  readonly pending: Array<{ settled: boolean }> = [];
  intended: string | null = null;
  readonly believed = new Set<string>();
  readonly dropGen = new Map<string, number>();
  docGen = 0;
  allOk = true;
  wrong = 0;
  badCancel = 0;
  silentDrops = 0;
  earlyDrops = 0;
  /** 워커가 죽거나 클라이언트가 끝낸(cancelBuild) 횟수 */
  deaths = 0;
  /** 배치 판: 단계마다 rnd2 로 layoutText 를 섞는다(원본이 필요 없어 재열기를 기다리지 않고 보낼 때 줄을 넘긴다 — 과제 7) */
  readonly withLayout: boolean;

  constructor(seed: number, unreadable: boolean, withPreview = false, withLayout = false) {
    this.seed = seed;
    this.withLayout = withLayout;
    this.rnd = makeRandom(seed);
    this.rnd2 = withPreview ? makeRandom(seed ^ 0x5bd1e995) : null;
    this.client = createEngineClient(
      () => {
        const w = new ScriptedWorker(this.rnd, () => !this.quiet && this.rnd(25) === 0, () => void this.deaths++);
        this.workers.push(w);
        return w;
      },
      async () => {
        await ticks(this.rnd(5));
        if (unreadable && !this.quiet && this.rnd(3) === 0) throw new Error("NotReadableError"); // 쥔 파일을 읽지 못함
        return new ArrayBuffer(10);
      },
    );
  }

  track(p: Promise<unknown>): void {
    const o = { settled: false };
    this.pending.push(o);
    p.then(() => (o.settled = true), () => (o.settled = true));
  }

  open(): void {
    const sid = this.rnd(2) === 0 ? "A" : "B";
    this.intended = sid;
    this.believed.clear();
    this.docGen++;
    this.track(this.client.open(sid, new ArrayBuffer(10), "pw").catch(() => void (this.allOk = false)));
  }

  close(): void {
    this.intended = null;
    this.believed.clear();
    this.docGen++;
    this.track(this.client.close().catch(() => void (this.allOk = false)));
  }

  add(): void {
    const sid = EXTRA[this.rnd(EXTRA.length)]!;
    const g = this.docGen;
    const d = this.dropGen.get(sid) ?? 0;
    const had = this.intended !== null;
    const onFail = (e: unknown) => {
      // 이미 든 번호를 또 더하면 워커가 거절한다(정상). 그 밖의 실패는 믿음이 어긋날 수 있는 판
      if (had && !this.believed.has(sid)) this.allOk = false;
      if (isEngineError(e) && e.code === "cancelled") this.badCancel++;
    };
    const onOk = () => {
      if (g === this.docGen && (this.dropGen.get(sid) ?? 0) === d) this.believed.add(sid);
    };
    this.track(this.client.addSource(sid, new ArrayBuffer(10)).then(onOk, onFail));
  }

  drop(): void {
    const sid = EXTRA[this.rnd(EXTRA.length)]!;
    this.believed.delete(sid);
    this.dropGen.set(sid, (this.dropGen.get(sid) ?? 0) + 1);
    const onFail = (e: unknown) => {
      this.allOk = false;
      if (isEngineError(e) && e.code === "cancelled") this.badCancel++;
    };
    this.track(this.client.dropSource(sid).catch(onFail));
  }

  build(): void {
    if (this.rnd2 !== null && this.rnd2(3) === 0) return this.preview(this.rnd2);
    const target = this.intended;
    const refs = [...this.believed].filter(() => this.rnd(2) === 0);
    const g = this.docGen;
    const marks = refs.map((r) => this.dropGen.get(r) ?? 0);
    const unchanged = () => g === this.docGen && refs.every((r, i) => (this.dropGen.get(r) ?? 0) === marks[i]);
    const deaths = this.deaths;
    const onOk = (r: { bytes: ArrayBuffer }) => {
      if (target === null || r.bytes.byteLength !== size(target)) this.wrong++;
    };
    const onFail = (e: unknown) => {
      if (missing(e) && unchanged()) this.silentDrops++;
      if (missing(e) && deaths === this.deaths && g === this.docGen) this.earlyDrops++;
    };
    this.track(this.client.build(stateFor(target ?? "A", refs)).then(onOk, onFail));
  }

  /** build 와 같은 검사에 더해, 제 신호를 끊지 않은 preview 가 cancelled 로 끝나면 badCancel */
  preview(rnd2: (n: number) => number): void {
    const target = this.intended;
    const refs = [...this.believed].filter(() => this.rnd(2) === 0);
    const g = this.docGen;
    const marks = refs.map((r) => this.dropGen.get(r) ?? 0);
    const unchanged = () => g === this.docGen && refs.every((r, i) => (this.dropGen.get(r) ?? 0) === marks[i]);
    const deaths = this.deaths;
    const ctrl = new AbortController();
    if (rnd2(3) === 0) {
      const wait = rnd2(5);
      void ticks(wait).then(() => ctrl.abort());
    }
    const onOk = (r: { bytes: ArrayBuffer }) => {
      if (target === null || r.bytes.byteLength !== size(target)) this.wrong++;
    };
    const onFail = (e: unknown) => {
      if (isEngineError(e) && e.code === "cancelled" && !ctrl.signal.aborted) this.badCancel++;
      if (missing(e) && unchanged()) this.silentDrops++;
      if (missing(e) && deaths === this.deaths && g === this.docGen) this.earlyDrops++;
    };
    this.track(this.client.preview(stateFor(target ?? "A", refs), EMPTY_ASSETS, ctrl.signal).then(onOk, onFail));
  }

  /** 배치 재기는 cancelled 로 끝나지 않는다(cancelBuild·preview 의 신호와 무관). 거듭된 죽음으로 포기하는 것만 허용 */
  layout(): void {
    const onFail = (e: unknown) => {
      if (isEngineError(e) && e.code === "cancelled") this.badCancel++;
    };
    const input = { text: "가", font: "sans-400", size: 12, lineHeight: 1.2, align: "left", width: 100 } as const;
    this.track(this.client.layoutText(input, {}).then(() => undefined, onFail));
  }

  async step(): Promise<void> {
    if (this.withLayout && this.rnd2 !== null && this.rnd2(3) === 0) this.layout();
    const op = this.rnd(14);
    if (op < 2) this.open();
    else if (op < 3) this.close();
    else if (op < 5) this.add();
    else if (op < 6) this.drop();
    else if (op < 10) this.build();
    else if (op < 12) this.client.cancelBuild();
    else this.workers.at(-1)?.crash();
    await ticks(this.rnd(3));
  }

  /** 모두 끝나기를 기다려 ①②③⑤를 보고, 죽이지도 읽기 실패를 내지도 않는 정지 상태에서 ④를 본다. ④를 봤으면 true */
  async finish(): Promise<boolean> {
    const { seed } = this;
    for (let i = 0; i < 600 && this.pending.some((o) => !o.settled); i++) await ticks(1);
    assert.equal(this.pending.filter((o) => !o.settled).length, 0, `seed ${seed}: 끝나지 않는 요청`);
    assert.equal(this.wrong, 0, `seed ${seed}: 엉뚱한 문서의 build 성공`);
    assert.equal(this.badCancel, 0, `seed ${seed}: build 가 아닌 요청이 cancelled 로 끝남`);
    assert.equal(this.silentDrops, 0, `seed ${seed}: 믿는 원본이 조용히 빠짐`);
    assert.equal(this.earlyDrops, 0, `seed ${seed}: 뒤에 부른 놓기가 앞선 build 의 원본을 빼앗음`);
    this.quiet = true;
    let checked = false;
    if (this.allOk && this.intended !== null) {
      const r = await this.client.build(stateFor(this.intended, [...this.believed]));
      assert.equal(r.bytes.byteLength, size(this.intended), `seed ${seed}: 워커 문서 ≠ 믿는 문서`);
      // build 를 처리한 워커 = 마지막 워커. 그 워커가 쥔 끼워 넣은 원본 = 믿는 원본
      const w = this.workers.at(-1)!;
      assert.equal(w.base, this.intended);
      assert.deepEqual([...w.sources].sort(), [...this.believed].sort(), `seed ${seed}: 워커 원본 ≠ 믿는 원본`);
      if (this.rnd2 !== null) {
        const p = await this.client.preview(stateFor(this.intended, [...this.believed]), EMPTY_ASSETS);
        assert.equal(p.bytes.byteLength, size(this.intended), `seed ${seed}: 미리보기 문서 ≠ 믿는 문서`);
      }
      checked = true;
    }
    this.client.dispose();
    return checked;
  }

  /** 죽음·읽기 실패 없이 바탕 A 와 끼워 넣은 C·D 를 든 상태로 시작한다(읽기 실패 판이 끼워 넣은 원본을 자주 가리키게) */
  async prelude(): Promise<void> {
    this.quiet = true;
    this.intended = "A";
    await this.client.open("A", new ArrayBuffer(10), "pw");
    for (const sid of ["C", "D"]) {
      await this.client.addSource(sid, new ArrayBuffer(10));
      this.believed.add(sid);
    }
    this.quiet = false;
  }
}

async function runOne(seed: number, unreadable = false, withPreview = false, withLayout = false): Promise<{ checked: boolean }> {
  const run = new Run(seed, unreadable, withPreview, withLayout);
  if (unreadable) await run.prelude();
  const count = 8 + run.rnd(8);
  for (let i = 0; i < count; i++) await run.step();
  return { checked: await run.finish() };
}

const SCALE = Math.max(1, Number(process.env.CLIENT_FUZZ_SCALE ?? "1") || 1);
/** 시험마다 시드 범위의 시작. 기본 범위들(50,000·70,000·90,000·95,000·97,000 에서 400판 이하)이 서로 떨어져 있으므로 같은 배수로 늘려도 떨어진다 */
const seedStart = (base: number): number => base * SCALE;

/** 시드 first 부터 runs 판을 돌려 정지 상태를 비교한 판 수를 센다. 깨진 판은 모아서 한꺼번에 알린다(재현 시드를 다 보이려고) */
async function runMany(first: number, runs: number, unreadable: boolean, withPreview = false, withLayout = false): Promise<number> {
  let checked = 0;
  const failures: string[] = [];
  for (let i = 0; i < runs; i++) {
    try {
      if ((await runOne(first + i, unreadable, withPreview, withLayout)).checked) checked++;
    } catch (e) {
      const message = e instanceof Error ? e.message.split("\n")[0]! : String(e);
      failures.push(message.startsWith("seed ") ? message : `seed ${first + i}: ${message}`);
    }
  }
  assert.deepEqual(failures, [], `깨진 판 ${failures.length}/${runs}`);
  return checked;
}

test("무작위 시험(고정 시드): 여러 원본·취소가 섞여도 끝나지 않는 요청·엉뚱한 문서·원본 목록 불일치가 없다", async () => {
  const checked = await runMany(seedStart(50_000), 400 * SCALE, false);
  // 정지 상태 비교(④)를 실제로 한 판이 충분히 있어야 시험이 뜻을 가진다
  assert.ok(checked >= 100 * SCALE, `정지 상태를 비교한 판 ${checked}`);
});

test("무작위 시험(고정 시드): 원본 읽기 실패가 섞여도 원본이 조용히 빠지지 않고, 읽기가 되면 워커 원본 = 믿는 원본", async () => {
  const checked = await runMany(seedStart(70_000), 300 * SCALE, true);
  assert.ok(checked >= 50 * SCALE, `정지 상태를 비교한 판 ${checked}`);
});

test("무작위 시험(고정 시드, 미리보기 판): preview 가 섞여도 끝나지 않는 요청·엉뚱한 문서·제 신호 밖의 취소·원본 목록 불일치가 없다", async () => {
  const checked = await runMany(seedStart(90_000), 400 * SCALE, false, true);
  assert.ok(checked >= 100 * SCALE, `정지 상태를 비교한 판 ${checked}`);
});

test("무작위 시험(고정 시드, 미리보기 판): 원본 읽기 실패가 섞여도 같다", async () => {
  const checked = await runMany(seedStart(95_000), 300 * SCALE, true, true);
  assert.ok(checked >= 50 * SCALE, `정지 상태를 비교한 판 ${checked}`);
});

test("무작위 시험(고정 시드, 미리보기 + 배치 판): layoutText(보낼 때 줄을 넘기되 재열기를 기다리지 않음)가 preview·재열기와 엇갈려도 같다", async () => {
  const checked = await runMany(seedStart(97_000), 300 * SCALE, true, true, true);
  assert.ok(checked >= 50 * SCALE, `정지 상태를 비교한 판 ${checked}`);
});

test("무작위 시험 재현 시드(3단계 지적 1): 옛 코드(놓기가 부르는 즉시 기억을 지움)에서 ⑥이 깨지던 판이 지금은 통과한다", async () => {
  // 53153 은 일반 판, 70393 은 읽기 실패 판. 둘 다 재열기가 필요한 때 build 직후 같은 원본의 dropSource 를 부른다
  await runOne(53_153);
  await runOne(70_393, true);
});

test("무작위 시험 재현 시드(죽은 세대의 늦은 읽기 실패): 옛 코드에서 마지막 재열기가 이미 쥔 원본을 또 끼워 넣다 거절되던 판", async () => {
  await runOne(101_374, true);
  await runOne(111_019, true);
});

test("무작위 시험 재현 시드(과제 6 검토 I1): 칸 안 재열기 중 그만둔 미리보기가 칸을 일찍 내놓아 워커가 엉뚱한 문서를 쥐던 판", async () => {
  // 모두 미리보기 + 읽기 실패 판. 99901 "워커 원본 ≠ 믿는 원본", 100247·106121 "다른 문서", 105290 "add" 로 깨졌다
  for (const seed of [99_901, 100_247, 105_290, 106_121]) await runOne(seed, true, true);
});

test("무작위 시험 재현 시드(과제 6 재검토 M-D): cancelBuild 가 워커를 끝낸 뒤 다시 보낸 미리보기가 놓은 원본을 가리키던 판 — 끝낸 것도 죽음으로 센다", async () => {
  // SCALE=100 에서 ⑥ 으로 깨졌다(모형이 cancelBuild 의 terminate 를 죽음으로 세지 않았다). 9513216 은 미리보기 + 읽기 실패, 9707584 는 + 배치 판
  await runOne(9_513_216, true, true);
  await runOne(9_707_584, true, true, true);
});
