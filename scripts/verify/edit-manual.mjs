// 사람이 Acrobat·미리보기에서 열어 볼 파일(스펙 6.2 "바탕 문서의 것이 남음" — 자동 확인은 엔진 시험 build-dependents·build-forms 등).
// verify-edits 가 실행마다 만든 임시 폴더에 만들고 끝에 verification-out/manual/ 로 옮긴다(커밋하지 않는다). 나누기 ZIP 은 verify-edits 의 (사)가 같은 곳에 둔다.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createDocState } from "../../src/core/doc-state.ts";
import { deletePages, insertSource, rotatePages } from "../../src/core/page-ops.ts";
import { buildDocument } from "../../src/engine/build.ts";
import { openDocument } from "../../src/engine/open.ts";
import { richDoc } from "../../src/engine/test-support/rich-pdf.ts";
import { FIXTURES } from "./common.mjs";

const info = (id, doc) => ({ id, name: `${id}.pdf`, byteLength: doc.original.length, pageCount: doc.pages.length });

/** rich 의 시드 — 실행마다 같은 문서(과제 6 재검토 M-G (가): 무작위면 겹친 실행끼리 다른 rich 를 읽었다) */
export const RICH_SEED = 20261213;

export async function makeManualFiles(dir) {
  const rich = (await richDoc({ seed: RICH_SEED })).bytes;
  writeFileSync(join(dir, "stage2-rich.pdf"), rich);
  const richOpened = await openDocument(rich);
  // ① richDoc 에서 쪽 3·8 을 지운 결과(책갈피·링크·양식·구조 정보가 남은 쪽 기준으로 정리되는지)
  const richState = createDocState(info("rich", richOpened));
  const deleted = deletePages(richState, ["rich:2", "rich:7"]);
  writeFileSync(join(dir, "stage2-rich-deleted-3-8.pdf"), (await buildDocument(new Map([["rich", richOpened]]), deleted)).bytes);
  // ② 양식 문서(richDoc)를 en-times 1쪽 뒤에 끼워 넣은 결과(끼워 넣은 양식은 모양을 굳혀 들어온다 — 결정 P4)
  const en = await openDocument(new Uint8Array(readFileSync(join(FIXTURES, "en-times.pdf"))));
  const withForm = insertSource(createDocState(info("en", en)), info("rich", richOpened), 1);
  writeFileSync(join(dir, "stage2-form-inserted.pdf"), (await buildDocument(new Map([["en", en], ["rich", richOpened]]), withForm)).bytes);
  // ③ 열기 암호 문서(암호 test1234)를 편집한 결과: en-times 를 끝에 넣고 1쪽을 오른쪽으로 돌림 — 같은 암호로 열려야 한다
  const enc = await openDocument(new Uint8Array(readFileSync(join(FIXTURES, "ko-nanumgothic-open.pdf"))), "test1234");
  const encState = rotatePages(insertSource(createDocState(info("enc", enc)), info("en", en), 1), ["enc:0"], 90);
  writeFileSync(join(dir, "stage2-encrypted-edited.pdf"), (await buildDocument(new Map([["enc", enc], ["en", en]]), encState)).bytes);
}
