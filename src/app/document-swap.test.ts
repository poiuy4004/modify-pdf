// 과제 17 수정 1회차(검토 변이 S12): 문서가 바뀌면 앞 문서의 것을 비우되 최근 서명의 그림 자산은 남긴다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAssetStore } from "./asset-store.ts";
import { clearForNewDocument } from "./document-swap.ts";
import { createRecentSignatures } from "./recent-signatures.ts";

function bitmap(): ImageBitmap & { closed: number } {
  const b = { width: 1, height: 1, closed: 0, close() { b.closed++; } };
  return b as unknown as ImageBitmap & { closed: number };
}

test("문서 바뀜: 넣는 중 그림 멈춤·미리보기·중간 상태·클립보드·줄 정보 창고·다 만든 글자 집합 기억을 비우고, 자산은 최근 서명의 그림만 남긴다", () => {
  const assets = createAssetStore();
  const kept = bitmap(), dropped = bitmap();
  assets.put("img-1", { payload: { format: "png", bytes: new Uint8Array([1]), width: 1, height: 1 }, bitmap: kept, downscaledFrom: null });
  assets.put("img-2", { payload: { format: "png", bytes: new Uint8Array([2]), width: 1, height: 1 }, bitmap: dropped, downscaledFrom: null });
  const signatures = createRecentSignatures();
  signatures.push({ kind: "image", asset: "img-1", aspect: 1 });
  const log: string[] = [];
  const interimPages = new Map([["a:0", "k"], ["a:1", "k"]]);
  clearForNewDocument({
    images: { cancel: (quiet) => void log.push(`cancel ${quiet}`) },
    previews: { clear: () => void log.push("previews") },
    interim: { contents: () => interimPages, set: (page) => void (interimPages.delete(page), log.push(`interim ${page}`)) },
    clipboard: { set: (items) => void log.push(`clipboard ${items.length}`) },
    assets,
    signatures,
    lineInfos: { clear: () => void log.push("line-infos") },
    lines: { reset: () => void log.push("lines") },
  });
  assert.deepEqual(log, ["cancel true", "previews", "interim a:0", "interim a:1", "clipboard 0", "line-infos", "lines"]);
  assert.ok(assets.get("img-1") !== undefined, "최근 서명의 그림은 남는다");
  assert.equal(kept.closed, 0);
  assert.equal(assets.get("img-2"), undefined, "그 밖의 그림은 놓는다");
  assert.equal(dropped.closed, 1);
});
