// 구조 트리 OBJR 바꾸기의 사본 /StructParent 정리(5단계 B2 과제 6c 고침 1 M1): /ParentTree 의 열쇠가 아주 많아도 새 열쇠를 셈한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFObject } from "@cantoo/pdf-lib";
import { settleCopyParents } from "./build-structure-swaps.ts";

test("(고침 1 M1) /Nums 한 잎에 열쇠 30만 개 — 펼침 인자 한도 없이 새 열쇠 = 가장 큰 열쇠 + 1, /Nums 끝에 붙고 NextKey 가 오른다", async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const elem = ctx.register(ctx.obj({ Type: "StructElem", S: "Figure" }));
  const count = 300_000;
  const nums: PDFObject[] = [];
  for (let i = 0; i < count; i++) nums.push(PDFNumber.of(i), elem);
  const root = ctx.obj({ Type: "StructTreeRoot", ParentTree: ctx.obj({ Nums: ctx.obj(nums) }), ParentTreeNextKey: 10 }) as PDFDict;
  const original = ctx.register(ctx.stream("x", { StructParent: 0 }));
  const copy = ctx.register(ctx.stream("y", { StructParent: 0 }));
  settleCopyParents(ctx, root, [copy], [{ from: original, to: copy, elem }], () => true);
  const sp = ctx.lookup(copy) as unknown as { dict: PDFDict };
  assert.equal((sp.dict.get(PDFName.of("StructParent")) as PDFNumber).asNumber(), count);
  const tree = root.get(PDFName.of("ParentTree")) as PDFDict;
  const arr = tree.get(PDFName.of("Nums")) as PDFArray;
  assert.deepEqual([(arr.get(arr.size() - 2) as PDFNumber).asNumber(), arr.get(arr.size() - 1)], [count, elem]);
  assert.equal((root.get(PDFName.of("ParentTreeNextKey")) as PDFNumber).asNumber(), count + 1);
});
