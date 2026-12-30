// 5단계 B3 재검토 N-M1: 세지 않는 열쇠(/ModDate)의 대조가 요청 일 예산을 다 써도 문서 정보 출처를 limited 로 올린다(조용한 0 이 아니게)
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName, PDFString } from "@cantoo/pdf-lib";
import { buildTermIndex, indexSpent } from "../core/remnant-match.ts";
import { scanMeta } from "./remnant-meta.ts";
import { remnantDoc } from "./test-support/remnant-docs.ts";

test("N-M1: /Info 가 공유 간접 /ModDate 하나뿐이고 그 대조에서 예산이 다 차면 info 는 limited", async () => {
  const doc = await remnantDoc([["plain"]]);
  const c = doc.context;
  const mod = c.register(PDFString.of("D:2025 KIM7731 KIM7731 KIM7731"));
  c.trailerInfo.Info = c.register(c.obj({ ModDate: mod }));
  doc.catalog.set(PDFName.of("ModAlias"), mod);
  const index = buildTermIndex(["kim7731"], 1);
  const m = scanMeta(doc, index);
  assert.equal(indexSpent(index), true, "대조 — 예산이 다 찼다");
  assert.equal(m.info.limited, true);
  const roomy = scanMeta(doc, buildTermIndex(["kim7731"]));
  assert.deepEqual([roomy.info.limited, roomy.infoHitRefs.length], [false, 1], "예산이 넉넉하면 limited 아님, 비울 글 하나");
});
