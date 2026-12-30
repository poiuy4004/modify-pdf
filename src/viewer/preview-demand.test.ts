import { test } from "node:test";
import assert from "node:assert/strict";
import type { Rotation } from "../core/coords.ts";
import type { ViewPage } from "../core/view-pages.ts";
import { requestPageDemand, requestWantedPreviews } from "./preview-demand.ts";

const page = (id: string, rotation: Rotation, content: string): ViewPage => ({
  id,
  kind: "source",
  source: "s",
  sourceIndex: 0,
  drawRotation: rotation,
  rotation,
  geometry: { box: [0, 0, 100, 200], rotation, userUnit: 1 },
  content,
});

type Call = [string, Rotation, string];
const recorder = () => {
  const calls: Call[] = [];
  return { calls, request: (id: string, rotation: Rotation, content: string) => void calls.push([id, rotation, content]) };
};

// 과제 9 수정 2회차(m3): 돌린 쪽은 그 더한 회전으로 요청한다 — 회전 0 으로 요청하면 그 판을 만들 수 없어 스켈레톤에 멈춘다
test("requestWantedPreviews: 원하는 쪽 순서대로, 개체 있는 쪽만, 그 쪽의 더한 회전·내용 판으로 요청", () => {
  const pages = [page("a", 90, "1"), page("b", 0, ""), page("c", 270, "2")];
  const r = recorder();
  requestWantedPreviews(pages, new Set(["c", "b", "a", "missing"]), r.request);
  assert.deepEqual(r.calls, [
    ["c", 270, "2"],
    ["a", 90, "1"],
  ]);
});

test("requestPageDemand: 찾기 기다림도 그 쪽의 더한 회전으로 요청", () => {
  const r = recorder();
  requestPageDemand(page("a", 180, "3"), r.request);
  assert.deepEqual(r.calls, [["a", 180, "3"]]);
});

// 과제 12: 끄는 동안의 중간 판을 먼저, 그다음 지금 판(놓은 뒤 목표 판)도 요청한다 — 중간 판만 요청하면 목표 판이 오지 않아 중간 판을 걷지 못한다
test("requestWantedPreviews: override 가 있는 쪽은 중간 판을 먼저, 지금 판도 함께(같거나 빈 판이면 한 번)", () => {
  const pages = [page("a", 90, "1.2"), page("b", 0, "3"), page("c", 0, "4")];
  const r = recorder();
  requestWantedPreviews(pages, new Set(["a", "b", "c"]), r.request, new Map([["a", "1"], ["b", ""], ["c", "4"]]));
  assert.deepEqual(r.calls, [
    ["a", 90, "1"],
    ["a", 90, "1.2"],
    ["b", 0, "3"],
    ["c", 0, "4"],
  ]);
});
