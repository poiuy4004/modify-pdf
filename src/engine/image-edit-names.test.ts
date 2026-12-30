// 폼·Type3 안에서 쪽 자원으로 되짚는 그림 이름(5단계 A — 개정 1 D14′ (a)): 한 번 읽기를 (스트림, 부른 자리 자원)으로 센다(최종 검토 엔진 M3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, type PDFDict, type PDFRef } from "@cantoo/pdf-lib";
import { nestedDrawNames } from "./image-edit-names.ts";

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

test("자기 자원 없는 폼을 다른 폼 안에서 먼저 만나도, 쪽에서 다시 부르면 쪽 자원으로 다시 읽어 그 안의 그림 이름을 센다(M3)", async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const form = (content: string, resources?: PDFDict): PDFRef =>
    ctx.register(ctx.stream(enc(content), { Type: "XObject", Subtype: "Form", BBox: [0, 0, 10, 10], ...(resources !== undefined ? { Resources: resources } : {}) }));
  const image = ctx.register(ctx.stream(Uint8Array.of(0), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
  const a = form("/X Do"); // 자기 자원이 없다 — X 는 부른 자리에서 찾는다
  const xInB = form(""); // B 의 자원에서 풀리는 X(아무것도 그리지 않는다)
  const xOnPage = form("/Im0 Do"); // 쪽 자원에서 풀리는 X′ — 쪽의 Im0 을 그린다
  const b = form("/A Do", ctx.obj({ XObject: { A: a, X: xInB } }));
  const pageRes = ctx.obj({ XObject: { A: a, B: b, X: xOnPage, Im0: image } }) as PDFDict;
  const names = nestedDrawNames(ctx, enc("/B Do /A Do"), pageRes);
  assert.ok(names !== null);
  assert.equal(names.has("Im0"), true, JSON.stringify([...names]));
  // 같은 (스트림, 부른 자리) 는 한 번만 읽는다 — 같은 폼을 쪽에서 두 번 불러도 끝난다
  assert.deepEqual(nestedDrawNames(ctx, enc("/A Do /A Do"), pageRes), new Set(["X", "Im0"]));
});
