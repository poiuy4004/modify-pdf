// 넣기 도구 처리기 시험의 가짜 틀(3단계 과제 16 — 글자 표시·메모). tool-pointer.test.ts 의 가짜와 같은 모양에 addAcross·change·메모 창고를 더했다.
import type { PageGeometry } from "../../core/coords.ts";
import type { PageObject } from "../../core/objects.ts";
import { createDraftStore } from "../draft-store.ts";
import { createNoteSessionStore } from "../note-session.ts";
import type { GestureCtx } from "../object-gesture.ts";
import { resetToolDefaults } from "../tool-defaults.ts";
import type { ToolEnv } from "../tool-pointer.ts";

export function fakeTarget() {
  const on = new Map<string, Set<EventListener>>();
  return {
    on,
    count: () => [...on.values()].reduce((n, s) => n + s.size, 0),
    addEventListener(t: string, f: EventListener) {
      if (!on.has(t)) on.set(t, new Set());
      on.get(t)!.add(f);
    },
    removeEventListener(t: string, f: EventListener) {
      on.get(t)?.delete(f);
    },
    fire(t: string, e: unknown) {
      for (const f of [...(on.get(t) ?? [])]) f(e as Event);
    },
  };
}

export const GEO: PageGeometry = { box: [0, 0, 600, 800], rotation: 0, userUnit: 1 };

export interface HarnessOptions {
  readonly blocked?: string;
  readonly geometry?: PageGeometry;
  /** addAcross·add 가 거절한다 */
  readonly reject?: boolean;
}

export function toolHarness(tool: string, opts: HarnessOptions = {}) {
  resetToolDefaults();
  const win = fakeTarget();
  const outside = new Set<unknown>();
  const pane = Object.assign(fakeTarget(), {
    contains: (n: unknown) => !outside.has(n), focus: () => {}, scrollTop: 0, getBoundingClientRect: () => ({ left: -1e6, right: 1e6, top: -1e6, bottom: 1e6 }),
  });
  let captured = false;
  const host = Object.assign(fakeTarget(), {
    closest: (sel: string) => (sel === "[inert]" ? null : pane),
    setPointerCapture: () => void (captured = true),
    hasPointerCapture: () => captured,
    releasePointerCapture: () => void (captured = false),
  });
  const subs = new Set<() => void>();
  const objectsById: Record<string, PageObject> = {};
  const state = { tool, doc: { history: { present: { objects: objectsById, order: ["p", "q"] } as object } } };
  const added: { page: string; obj: PageObject }[] = [];
  const across: { page: string; obj: PageObject }[][] = [];
  const changes: Record<string, PageObject>[] = [];
  const selects: unknown[] = [];
  const reports: string[] = [];
  const said: string[] = [];
  const draft = createDraftStore();
  const notes = createNoteSessionStore();
  const notify = () => subs.forEach((f) => f());
  const commit = () => {
    state.doc = { history: { present: { objects: objectsById, order: ["p", "q"] } } };
    notify();
  };
  const objects = {
    blockReason: () => opts.blocked ?? null,
    add: (page: string, obj: PageObject) => {
      if (opts.reject === true) return null;
      added.push({ page, obj });
      const id = `obj-${added.length}`;
      objectsById[id] = obj;
      commit();
      return id;
    },
    addAcross: (items: { page: string; obj: PageObject }[]) => {
      if (opts.reject === true) return [];
      across.push(items);
      commit();
      return items.map((_, i) => `obj-a${across.length}-${i}`);
    },
    change: (c: Record<string, PageObject>) => {
      if (opts.reject === true) return false;
      changes.push(c);
      Object.assign(objectsById, c);
      commit();
      return true;
    },
    select: (page: unknown, ids: unknown) => void selects.push([page, ids]),
  };
  const ctx = {
    page: "p", geometry: opts.geometry ?? GEO, scale: 1, items: [], selected: [],
    layer: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
    host: {
      store: { subscribe: (f: () => void) => (subs.add(f), () => subs.delete(f)), getState: () => state },
      objects, draft, notes, report: (t: string) => void reports.push(t), status: (t: string) => void said.push(t),
    },
  } as unknown as GestureCtx;
  const frames: ((now: number) => void)[] = [];
  const env: ToolEnv = {
    win: win as unknown as ToolEnv["win"],
    raf: (f) => frames.push(f),
    caf: (id) => void (frames[id - 1] = () => {}),
    activeElement: () => null,
    clearSelection: () => {},
  };
  const flush = () => {
    while (frames.length > 0) frames.shift()!(0);
  };
  return { win, pane, host, subs, state, objectsById, added, across, changes, selects, reports, said, draft, notes, ctx, env, flush, notify, outside };
}

const noTarget = { closest: () => null };
export const down = (x: number, y: number, extra: object = {}) => ({
  button: 0, pointerType: "mouse", pointerId: 1, clientX: x, clientY: y, shiftKey: false, ctrlKey: false, target: noTarget, defaultPrevented: false,
  preventDefault() { (this as { defaultPrevented: boolean }).defaultPrevented = true; }, ...extra,
});
export const move = (x: number, y: number, extra: object = {}) => ({ pointerId: 1, clientX: x, clientY: y, shiftKey: false, ...extra });
