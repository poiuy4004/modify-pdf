// 5단계 B3 최종 고침(엔진 I3): 문서 정보 값 아래 간접 글이 많아도 hitRefs 모으기가 제곱이 되지 않고(Set), 같은 글을 두 번 찾지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFString } from "@cantoo/pdf-lib";
import { buildTermIndex } from "../core/remnant-match.ts";
import { scanMeta } from "./remnant-meta.ts";

test("간접 글 5천 개가 걸려도 모두 hitRefs 에, 두 열쇠가 같은 글을 가리켜도 한 번(시간은 묶음 실행에서 흔들려 재지 않는다 — 단독 10만 개 1.57초 → 0.57초)", async () => {
  const doc = await PDFDocument.create();
  const c = doc.context;
  const refs = Array.from({ length: 5_000 }, (_, i) => c.register(PDFString.of(`kim7731 ${i}`)));
  const info = c.obj({ Keywords: refs, Subject: refs[0]! } as never);
  c.trailerInfo.Info = c.register(info);
  const m = scanMeta(doc, buildTermIndex(["kim7731"]));
  assert.equal(m.infoHitRefs.length, 5_000);
  assert.equal(m.info.hits, 5_001);
});
